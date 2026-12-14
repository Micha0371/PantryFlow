"""Local Confluence Cloud page-administration CLI. Credentials never cross the process boundary."""
import argparse
import importlib.util
import json
from pathlib import Path
import re
import sys
from urllib import parse

HOME = Path(__file__).resolve().parent
CONFIG = HOME / "config.local.json"
# Agents write inputs as git-ignored tools/confluence/*.local.json files; nothing else is read.
INPUT_DIR = HOME
INPUT_LIMIT = 100_000
PAGE_ID = r"[1-9][0-9]{0,19}"
CURSOR = r"[A-Za-z0-9_\-=.~+/:]{1,1000}"
MAX_BODY = 90_000


def _load_core():
    # Reuse the Jira credential reader, safe HTTP layer and redaction (same credential targets).
    path = HOME.parent / "jira" / "jira.py"
    # jira.py imports its sibling jira_ledger, which is only importable from its own folder.
    if str(path.parent) not in sys.path:
        sys.path.insert(0, str(path.parent))
    spec = importlib.util.spec_from_file_location("pantryflow_jira_core", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


core = _load_core()
Failure = core.Failure
SafeParser = core.SafeParser
TARGETS = core.TARGETS
credential = core.credential


class WriteOutcomeUnknown(core.WriteOutcomeUnknown):
    def __init__(self):
        super().__init__()
        self.args = ("Write outcome is unknown; inspect Confluence before retrying. No automatic retry was made",)


class RateLimited(core.RateLimited):
    def __init__(self, retry_after=None):
        super().__init__(retry_after)
        self.args = ("Confluence rate limit reached (HTTP 429); retry later",)


class StaleVersion(Failure):
    def __init__(self):
        super().__init__("Page version does not match the expected version; re-read the page and retry deliberately")


class ConfluenceHTTP(core.HTTP):
    """Jira's bounded, no-redirect, no-proxy transport with Confluence diagnostics."""

    def call(self, method, url, auth=None, body=None):
        try:
            return super().call(method, url, auth, body)
        except RateLimited:
            raise
        except core.RateLimited as exc:
            raise RateLimited(exc.retry_after) from None
        except core.Failure:
            raise Failure("Confluence request failed or its response was unusable; "
                          "check network, TLS and configuration") from None


def require_success(status):
    if not 200 <= status < 300:
        messages = {401: "Authentication rejected; check token, email and authentication mode",
                    403: "Access denied; check Confluence permissions and token scopes",
                    404: "Confluence resource unavailable or inaccessible",
                    409: "Confluence reported a conflict",
                    429: "Confluence rate limit reached; retry later"}
        raise Failure(messages.get(status, "Confluence request rejected") + " (HTTP " + str(status) + ")")


# ---------------------------------------------------------------- validators

def numeric_id(value):
    if not isinstance(value, str) or not re.fullmatch(PAGE_ID, value, flags=re.ASCII):
        raise Failure("IDs must be canonical positive numeric strings")
    return value


def cursor_value(value):
    if not isinstance(value, str) or not re.fullmatch(CURSOR, value, flags=re.ASCII):
        raise Failure("Invalid pagination cursor")
    return value


def title_value(value):
    if (not isinstance(value, str) or not value.strip() or len(value.strip()) > 255
            or any(ord(c) < 32 or ord(c) == 127 for c in value)):
        raise Failure("Title must contain 1-255 characters without control characters")
    return value.strip()


def body_value(value):
    if not isinstance(value, str) or len(value) > MAX_BODY or "\0" in value:
        raise Failure("Body must be storage-format text of at most 90000 characters")
    return value


def version_value(value):
    if type(value) is not int or not 1 <= value < 10**9:
        raise Failure("Version must be a positive integer")
    return value


def version_arg(value):
    if not re.fullmatch(r"[1-9][0-9]{0,8}", value, flags=re.ASCII):
        raise Failure("Version must be a positive integer")
    return int(value)


# ------------------------------------------------------------- input and config

def read_input(filename):
    # Resolve symlinks and ".." first, so the containment check sees the real target.
    file = Path(filename).resolve()
    if not file.is_relative_to(INPUT_DIR.resolve()) or not file.name.endswith(".local.json"):
        raise Failure("Input must be a tools/confluence/*.local.json file")
    try:
        if not file.is_file():
            raise Failure("Input file not found or not readable")
        if file.stat().st_size > INPUT_LIMIT:
            raise Failure("Input file exceeds 100 KB")
        with file.open("rb") as handle:
            raw = handle.read(INPUT_LIMIT + 1)
    except OSError:
        raise Failure("Input file not found or not readable") from None
    if len(raw) > INPUT_LIMIT:
        raise Failure("Input file exceeds 100 KB")

    def unique(pairs):
        keys = [k for k, _ in pairs]
        if len(keys) != len(set(keys)):
            raise ValueError()
        return dict(pairs)

    try:
        # utf-8-sig also accepts the byte-order mark Windows PowerShell 5.1 writes.
        value = json.loads(raw.decode("utf-8-sig"), object_pairs_hook=unique)
    except (ValueError, RecursionError):
        raise Failure("Input must be a UTF-8 JSON object") from None
    if not isinstance(value, dict):
        raise Failure("Input must be a UTF-8 JSON object")
    return value


def page_input(filename, create):
    value = read_input(filename)
    allowed = {"title", "body", "parentId"} if create else {"title", "body", "expectedVersion"}
    required = {"title", "body"} if create else {"expectedVersion"}
    if set(value) - allowed or not required <= set(value):
        raise Failure("Unsupported or missing input fields; see tools/confluence/README.md")
    result = {}
    if "title" in value:
        result["title"] = title_value(value["title"])
    if "body" in value:
        result["body"] = body_value(value["body"])
    if "parentId" in value:
        result["parentId"] = numeric_id(value["parentId"])
    if "expectedVersion" in value:
        result["expectedVersion"] = version_value(value["expectedVersion"])
    if not create and not {"title", "body"} & set(result):
        raise Failure("Update requires a title or body change")
    return result


def config():
    if not CONFIG.exists():
        return {"auth_mode": "auto"}
    try:
        value = json.loads(CONFIG.read_text(encoding="utf-8"))
        if not isinstance(value, dict) or set(value) - {"space_id", "auth_mode"}:
            raise ValueError()
        if value.get("auth_mode", "auto") not in ("auto", "classic", "scoped"):
            raise ValueError()
        if "space_id" in value:
            numeric_id(value["space_id"])
        return value
    except (ValueError, OSError, Failure):
        raise Failure("Invalid config.local.json; use only space_id and auth_mode") from None


# ------------------------------------------------------------------- client

class Confluence(core.Jira):
    """Reuses Jira's credential validation, auth header and redaction; own routing and guard."""

    def __init__(self, secrets, mode="auto", http=None, allow_writes=False):
        super().__init__(secrets, mode, http or ConfluenceHTTP(), allow_writes)

    def connect(self):
        # Tenant discovery is unauthenticated and only uses the validated site.
        if self.mode != "classic":
            status, tenant = self.http.call("GET", self.site + "/_edge/tenant_info")
            require_success(status)
            cloud = tenant.get("cloudId") if isinstance(tenant, dict) else None
            if not isinstance(cloud, str) or not re.fullmatch(r"[0-9a-fA-F-]{36}", cloud):
                raise Failure("Confluence tenant discovery returned an invalid cloud ID")
            self.base = "https://api.atlassian.com/ex/confluence/" + cloud + "/wiki/api/v2"
            status, result = self.http.call("GET", self.base + "/spaces?limit=1", self.auth)
            if 200 <= status < 300:
                self.check_probe(result)
                self.mode = "scoped"
                return
            if self.mode != "auto" or status not in (401, 403):
                require_success(status)
        self.base = self.site + "/wiki/api/v2"
        status, result = self.http.call("GET", self.base + "/spaces?limit=1", self.auth)
        require_success(status)
        self.check_probe(result)
        self.mode = "classic"

    @staticmethod
    def check_probe(result):
        if not isinstance(result, dict) or not isinstance(result.get("results"), list):
            raise Failure("Unexpected Confluence space probe response")

    def call(self, method, route, body=None):
        if not self.base or not route.startswith("/") or "://" in route or method not in ("GET", "POST", "PUT", "DELETE"):
            raise Failure("Invalid internal Confluence route")
        mutation = method != "GET"
        # Independent of the CLI flag: the transport denies every mutation unless enabled.
        if mutation and self.allow_writes is not True:
            raise Failure("Writes require explicit --apply authorization")
        try:
            status, result = self.http.call(method, self.base + route, self.auth, body)
        except core.RateLimited as exc:
            raise (exc if isinstance(exc, RateLimited) else RateLimited(exc.retry_after)) from None
        except Exception:
            if mutation:
                raise WriteOutcomeUnknown() from None
            raise
        if mutation and (status >= 500 or status == 408):
            raise WriteOutcomeUnknown()
        require_success(status)
        if not isinstance(result, dict):
            if mutation:
                raise WriteOutcomeUnknown()
            raise Failure("Unexpected Confluence response shape")
        return result


# ------------------------------------------------------------------- views

def next_cursor(result):
    """Extract only the cursor from the server's next link; never follow the link itself."""
    links = result.get("_links")
    if links is None:
        return None
    if not isinstance(links, dict):
        raise Failure("Invalid pagination response")
    link = links.get("next")
    if link is None:
        return None
    if not isinstance(link, str) or len(link) > 4000:
        raise Failure("Invalid pagination response")
    try:
        values = parse.parse_qs(parse.urlsplit(link).query, keep_blank_values=True).get("cursor", [])
    except ValueError:
        raise Failure("Invalid pagination response") from None
    if len(values) != 1:
        raise Failure("Invalid pagination response")
    return cursor_value(values[0])


def results_list(result):
    entries = result.get("results")
    if not isinstance(entries, list):
        raise Failure("Invalid Confluence list response")
    return entries


def space_view(item):
    if not isinstance(item, dict):
        raise Failure("Invalid Confluence space response")
    ident = numeric_id(item.get("id"))
    return {"id": ident, "key": item["key"] if isinstance(item.get("key"), str) else None,
            "name": item["name"] if isinstance(item.get("name"), str) else None,
            "type": item["type"] if isinstance(item.get("type"), str) else None,
            "status": item["status"] if isinstance(item.get("status"), str) else None}


def page_url(site, page):
    return site + "/wiki/pages/viewpage.action?pageId=" + page


def page_view(item, space, site, expect_id=None, with_body=False):
    """Validate a page record: canonical ID, configured space, published (current) state."""
    if not isinstance(item, dict):
        raise Failure("Invalid Confluence page response")
    ident = numeric_id(item.get("id"))
    if expect_id is not None and ident != expect_id:
        raise Failure("Confluence page identity did not match request")
    if item.get("spaceId") != space:
        raise Failure("Page belongs to another space; refusing operation")
    if item.get("status") != "current":
        raise Failure("Only published (current) pages are supported")
    if not isinstance(item.get("title"), str):
        raise Failure("Invalid Confluence page response")
    version = item.get("version")
    if not isinstance(version, dict) or type(version.get("number")) is not int or version["number"] < 1:
        raise Failure("Invalid Confluence page version")
    parent = item.get("parentId")
    if parent is not None:
        numeric_id(parent)
    view = {"id": ident, "title": item["title"], "spaceId": space, "parentId": parent,
            "version": version["number"], "url": page_url(site, ident)}
    if with_body:
        storage = (item.get("body") or {}).get("storage") if isinstance(item.get("body"), dict) else None
        if (not isinstance(storage, dict) or storage.get("representation") != "storage"
                or not isinstance(storage.get("value"), str)):
            raise Failure("Page body in storage format is unavailable")
        view["body"] = storage["value"]
    return view


def fetch_page(confluence, space, page, with_body=False):
    route = "/pages/" + page + ("?body-format=storage" if with_body else "")
    return page_view(confluence.call("GET", route), space, confluence.site, page, with_body)


# ----------------------------------------------------------------- commands

def check_connection(confluence, space):
    if not space:
        result = confluence.call("GET", "/spaces?limit=50")
        return {"connected": True, "authMode": confluence.mode, "spaceConfigured": False,
                "spaces": [space_view(s) for s in results_list(result)],
                "moreSpaces": next_cursor(result) is not None}
    info = space_view(confluence.call("GET", "/spaces/" + space))
    if info["id"] != space:
        raise Failure("Confluence space identity did not match configuration")
    return {"connected": True, "authMode": confluence.mode, "space": info}


def list_spaces(args, confluence):
    route = "/spaces?limit=" + str(args.limit)
    if args.cursor:
        route += "&cursor=" + parse.quote(args.cursor, safe="")
    result = confluence.call("GET", route)
    return {"spaces": [space_view(s) for s in results_list(result)], "nextCursor": next_cursor(result)}


def list_pages(args, confluence, space):
    query = {"space-id": space, "status": "current", "limit": str(args.limit)}
    if args.title is not None:
        query["title"] = title_value(args.title)
    if args.cursor:
        query["cursor"] = args.cursor
    result = confluence.call("GET", "/pages?" + parse.urlencode(query))
    pages = [page_view(p, space, confluence.site) for p in results_list(result)]
    omitted = 0
    if args.title is not None:
        # Server-side title filters may match loosely; keep only the exact title.
        kept = [p for p in pages if p["title"] == query["title"]]
        omitted, pages = len(pages) - len(kept), kept
    return {"pages": pages, "nextCursor": next_cursor(result), "omittedInexactTitles": omitted}


def get_page(args, confluence, space):
    return fetch_page(confluence, space, args.page_id, with_body=True)


def verify_created(result, space, expected, confluence_site):
    try:
        view = page_view(result, space, confluence_site, expect_id=None)
        ok = (view["title"] == expected["title"] and view["version"] == 1
              and view["parentId"] == expected.get("parentId", view["parentId"]))
    except Failure:
        ok = False
    if not ok:
        raise WriteOutcomeUnknown()
    return view


def create_page(args, confluence, space):
    fields = page_input(args.input, create=True)
    if "parentId" in fields:
        fetch_page(confluence, space, fields["parentId"])
    payload = {"spaceId": space, "status": "current", "title": fields["title"],
               "body": {"representation": "storage", "value": fields["body"]}}
    if "parentId" in fields:
        payload["parentId"] = fields["parentId"]
    if not args.apply:
        return {"preview": True, "operation": "create", "payload": payload}
    view = verify_created(confluence.call("POST", "/pages", payload), space, fields, confluence.site)
    return {"created": view["id"], "version": view["version"], "url": view["url"]}


def update_payload(current, fields):
    title = fields.get("title", current["title"])
    body = fields.get("body", current["body"])
    if title == current["title"] and body == current["body"]:
        raise Failure("Update does not change the page")
    # No parentId is ever sent: parent moves are unsupported, so no cycle is possible.
    return {"id": current["id"], "status": "current", "title": title,
            "body": {"representation": "storage", "value": body},
            "version": {"number": fields["expectedVersion"] + 1}}


def update_page(args, confluence, space):
    fields = page_input(args.input, create=False)
    # Applying re-reads the live page; a stale expectedVersion is rejected before the PUT.
    current = fetch_page(confluence, space, args.page_id, with_body=True)
    if current["version"] != fields["expectedVersion"]:
        raise StaleVersion()
    payload = update_payload(current, fields)
    if not args.apply:
        return {"preview": True, "operation": "update", "pageId": current["id"],
                "currentVersion": current["version"], "newVersion": payload["version"]["number"],
                "payload": payload}
    result = confluence.call("PUT", "/pages/" + current["id"], payload)
    try:
        view = page_view(result, space, confluence.site, current["id"])
        ok = view["version"] == payload["version"]["number"] and view["title"] == payload["title"]
    except Failure:
        ok = False
    if not ok:
        raise WriteOutcomeUnknown()
    return {"updated": view["id"], "version": view["version"], "url": view["url"]}


def delete_page(args, confluence, space):
    # Preflight only: DELETE carries no version precondition, so an edit between this
    # read and the request can still be trashed. The page goes to the trash, never purged.
    current = fetch_page(confluence, space, args.page_id)
    if current["version"] != args.version:
        raise StaleVersion()
    if not args.apply:
        return {"preview": True, "operation": "delete", "pageId": current["id"], "title": current["title"],
                "version": current["version"], "destination": "trash"}
    confluence.call("DELETE", "/pages/" + current["id"])
    return {"trashed": current["id"], "version": current["version"]}


COMMANDS = {"list": list_pages, "get": get_page, "create": create_page, "update": update_page,
            "delete": delete_page}


def execute(args, confluence, settings):
    space = settings.get("space_id")
    if args.command == "check":
        return check_connection(confluence, space)
    if args.command == "spaces":
        return list_spaces(args, confluence)
    if not space:
        raise Failure("Configure a space first: confluence.py configure --space-id ID")
    numeric_id(space)
    return COMMANDS[args.command](args, confluence, space)


def parser():
    p = SafeParser(description=__doc__)
    sub = p.add_subparsers(dest="command", required=True)
    sub.add_parser("check")
    cfg = sub.add_parser("configure")
    cfg.add_argument("--space-id", required=True, type=numeric_id)
    cfg.add_argument("--auth-mode", choices=["auto", "classic", "scoped"], default="auto")
    spaces = sub.add_parser("spaces")
    spaces.add_argument("--limit", type=int, choices=range(1, 101), default=25)
    spaces.add_argument("--cursor", type=cursor_value)
    listing = sub.add_parser("list")
    listing.add_argument("--title")
    listing.add_argument("--limit", type=int, choices=range(1, 101), default=25)
    listing.add_argument("--cursor", type=cursor_value)
    for name in ("get", "create", "update", "delete"):
        command = sub.add_parser(name)
        if name != "create":
            command.add_argument("page_id", type=numeric_id)
        if name in ("create", "update"):
            command.add_argument("--input", required=True)
        if name == "delete":
            command.add_argument("--version", required=True, type=version_arg)
        if name in ("create", "update", "delete"):
            command.add_argument("--apply", action="store_true", help="Perform the previewed mutation")
    return p


def main():
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    confluence = None
    try:
        args = parser().parse_args()
        if args.command == "configure":
            CONFIG.write_text(json.dumps({"space_id": args.space_id, "auth_mode": args.auth_mode}, indent=2) + "\n",
                              encoding="utf-8")
            print(json.dumps({"configured": True, "space_id": args.space_id}))
            return 0
        settings = config()
        if args.command not in ("check", "spaces"):
            # Fail before reading credentials or touching the network.
            if not settings.get("space_id"):
                raise Failure("Configure a space first: confluence.py configure --space-id ID")
            numeric_id(settings["space_id"])
        confluence = Confluence({name: credential(target) for name, target in TARGETS.items()},
                                settings.get("auth_mode", "auto"),
                                allow_writes=getattr(args, "apply", False) is True)
        confluence.connect()
        print(confluence.safe(execute(args, confluence, settings)))
        return 0
    except RateLimited as exc:
        result = {"error": str(exc), "code": "rate_limited", "retryAfterSeconds": exc.retry_after}
    except WriteOutcomeUnknown as exc:
        result = {"error": str(exc), "code": "write_outcome_unknown"}
    except StaleVersion as exc:
        result = {"error": str(exc), "code": "stale_version"}
    except Failure as exc:
        result = {"error": str(exc)}
    except Exception:
        # No tracebacks: third-party/network errors can contain headers or secrets.
        result = {"error": "Unexpected Confluence integration failure; no diagnostic secrets were emitted"}
    print(confluence.safe(result) if confluence else json.dumps(result), file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
