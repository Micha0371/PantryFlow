"""Local Jira Cloud CLI. Credentials never cross the process boundary."""
import argparse
import base64
import ctypes
from ctypes import wintypes
import hmac
import json
from pathlib import Path
import re
import sys
import time
from urllib import error, parse, request
import uuid

import jira_ledger
from jira_ledger import DispatchToken, Failure, Refused

HOME = Path(__file__).resolve().parent
CONFIG = HOME / "config.local.json"
# Agents write inputs as git-ignored tools/jira/*.local.json files; nothing else is read.
INPUT_DIR = HOME
NUMERIC_ID = r"\d{1,20}"
TARGETS = {"email": "OWN/PANTRYJIRA_EMAIL", "token": "OWN/PANTRYJIRA_API",
           "site": "OWN/PANTRYJIRA_BASEURL"}


class WriteOutcomeUnknown(Failure):
    code = "write_outcome_unknown"

    def __init__(self, reason="unspecified", http_status=None):
        super().__init__("Write outcome is unknown; inspect Jira before retrying. No automatic retry was made")
        self.reason, self.http_status = reason, http_status


class RateLimited(Failure):
    code = "rate_limited"

    def __init__(self, retry_after=None):
        super().__init__("Jira rate limit reached (HTTP 429); retry later", retryAfterSeconds=retry_after)
        self.retry_after = retry_after


class HttpRejected(Failure):
    """Jira answered with a non-success status; only the numeric status is kept."""

    def __init__(self, status):
        messages = {401: "Authentication rejected; check token, email and authentication mode",
                    403: "Access denied; check Jira permissions and token scopes",
                    404: "Jira resource unavailable or inaccessible",
                    429: "Jira rate limit reached; retry later"}
        super().__init__(messages.get(status, "Jira request rejected") + " (HTTP " + str(status) + ")")
        self.status = status


# Statuses after which a mutation is known NOT to have been applied (429 is handled separately).
DEFINITIVE_REJECTIONS = frozenset({400, 401, 403, 404, 409, 422})


class SafeParser(argparse.ArgumentParser):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **{**kwargs, "allow_abbrev": False})

    def error(self, message):
        # argparse's default errors echo user values before credentials/redaction exist.
        raise Failure("Invalid command-line arguments; use --help")


def credential(target):
    if target not in TARGETS.values():
        raise Failure("Credential target is not allowed")
    if sys.platform != "win32":
        raise Failure("Live credentials require Windows; fixture tests are cross-platform")

    class Credential(ctypes.Structure):
        _fields_ = [("Flags", wintypes.DWORD), ("Type", wintypes.DWORD),
                    ("TargetName", wintypes.LPWSTR), ("Comment", wintypes.LPWSTR),
                    ("LastWritten", wintypes.FILETIME), ("CredentialBlobSize", wintypes.DWORD),
                    ("CredentialBlob", ctypes.POINTER(ctypes.c_ubyte)),
                    ("Persist", wintypes.DWORD), ("AttributeCount", wintypes.DWORD),
                    ("Attributes", ctypes.c_void_p), ("TargetAlias", wintypes.LPWSTR),
                    ("UserName", wintypes.LPWSTR)]

    api = ctypes.WinDLL("Advapi32.dll", use_last_error=True)
    pointer = ctypes.POINTER(Credential)()
    api.CredReadW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD,
                             ctypes.POINTER(ctypes.POINTER(Credential))]
    api.CredReadW.restype = wintypes.BOOL
    api.CredFree.argtypes = [ctypes.c_void_p]
    api.CredFree.restype = None
    if not api.CredReadW(target, 1, 0, ctypes.byref(pointer)):
        raise Failure("Required generic credential is unavailable: " + target)
    try:
        raw = ctypes.string_at(pointer.contents.CredentialBlob,
                               pointer.contents.CredentialBlobSize)
        value = raw.decode("utf-16-le").rstrip("\0")
        if not value or any(c in value for c in "\r\n\0"):
            raise Failure("Credential contains an empty or invalid value: " + target)
        return value
    except UnicodeError:
        raise Failure("Generic credential must contain a Windows text value: " + target) from None
    finally:
        api.CredFree(pointer)


def site_url(value):
    if not re.fullmatch(r"https://[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?\.atlassian\.net/?", value):
        raise Failure("BASEURL must be only https://YOUR-SITE.atlassian.net, without a path or query")
    return value.rstrip("/").lower()


def project_key(value):
    if not isinstance(value, str) or not re.fullmatch(r"[A-Z][A-Z0-9_]{1,29}", value):
        raise Failure("Invalid Jira project key")
    return value


def issue_key(value, project):
    if not re.fullmatch(re.escape(project) + r"-[1-9][0-9]*", value):
        raise Failure("Issue key must belong to the configured project")
    return value


class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class HTTP:
    def __init__(self):
        # Do not inherit proxies or forward credentials through redirects.
        self.opener = request.build_opener(request.ProxyHandler({}), NoRedirect())

    def call(self, method, url, auth=None, body=None):
        headers = {"Accept": "application/json", "User-Agent": "PantryFlow-Jira/1"}
        if auth:
            headers["Authorization"] = auth
        data = None
        if body is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(body).encode("utf-8")
        try:
            with self.opener.open(request.Request(url, data=data, headers=headers, method=method), timeout=25) as response:
                payload = response.read(2_000_001)
                if len(payload) > 2_000_000:
                    raise Failure("Jira response exceeded the size limit")
                return response.status, json.loads(payload) if payload else {}
        except error.HTTPError as exc:
            status = exc.code
            retry = exc.headers.get("Retry-After", "") if exc.headers else ""
            exc.close()
            if status == 429:
                # Only emit a bounded integer, never the raw header or error body.
                seconds = int(retry) if re.fullmatch(r"\d{1,5}", retry, flags=re.ASCII) else None
                raise RateLimited(seconds) from None
            # Never echo a server error body, request headers or arbitrary exception.
            return status, {}
        except RecursionError:
            raise Failure("Jira response was nested too deeply to read") from None
        except (error.URLError, TimeoutError, OSError, ValueError):
            raise Failure("Jira request failed; check network, TLS and configuration") from None


def require_success(status):
    if not 200 <= status < 300:
        raise HttpRejected(status)


def is_email_shape(value):
    """One '@' with no ':' before it, no whitespace, and a dot inside the domain
    with text on both sides. A scan instead of a backtracking regex (KAN-27)."""
    local, separator, domain = value.partition("@")
    if not local or not separator or "@" in domain or ":" in local or any(ch.isspace() for ch in value):
        return False
    dot = domain.find(".", 1)
    return 0 < dot < len(domain) - 1


class Jira:
    def __init__(self, secrets, mode="auto", http=None, allow_writes=False):
        self.site = site_url(secrets["site"])
        email, token = secrets["email"], secrets["token"]
        if not is_email_shape(email) or not token or any(c in token for c in "\r\n\0"):
            raise Failure("Invalid email or API credential")
        self.auth = "Basic " + base64.b64encode((email + ":" + token).encode()).decode()
        self.sensitive = [token, parse.quote(token, safe=""), self.auth,
                          self.auth.removeprefix("Basic "), email]
        self.http = http or HTTP()
        self.mode = mode
        self.base = None
        self.allow_writes = allow_writes is True
        self.state_root = None      # None = the per-OS-user host default; tests inject a temporary root
        self.clock = time.time
        self.account_id = None      # from /myself at connect; only its keyed hash is ever stored
        self.last_status = None

    def connect(self):
        # Tenant discovery is unauthenticated and only uses the validated site.
        if self.mode != "classic":
            status, tenant = self.http.call("GET", self.site + "/_edge/tenant_info")
            require_success(status)
            cloud = tenant.get("cloudId")
            if not isinstance(cloud, str) or not re.fullmatch(r"[0-9a-fA-F-]{36}", cloud):
                raise Failure("Jira tenant discovery returned an invalid cloud ID")
            self.base = "https://api.atlassian.com/ex/jira/" + cloud + "/rest/api/3"
            status, me = self.http.call("GET", self.base + "/myself", self.auth)
            if 200 <= status < 300:
                self.mode = "scoped"
                self.remember_account(me)
                return
            if self.mode != "auto" or status not in (401, 403):
                require_success(status)
        self.base = self.site + "/rest/api/3"
        status, me = self.http.call("GET", self.base + "/myself", self.auth)
        require_success(status)
        self.mode = "classic"
        self.remember_account(me)

    def remember_account(self, me):
        account = me.get("accountId") if isinstance(me, dict) else None
        self.account_id = account if isinstance(account, str) and 0 < len(account) <= 128 else None

    def call(self, method, route, body=None, token=None, expect=None):
        """expect = (status, has_body) is the ONE documented success shape of a mutation."""
        if not self.base or not route.startswith("/") or "://" in route:
            raise Failure("Invalid internal Jira route")
        mutation = method != "GET" and not (method == "POST" and route == "/search/jql")
        if mutation:
            if not self.allow_writes:
                raise Failure("Writes require explicit --apply authorization")
            # One durable-intent token per request: no ledger record, no write.
            if not isinstance(token, DispatchToken) or not token.consume():
                raise Failure("Write was not authorized by the operation ledger")
        try:
            status, result = self.http.call(method, self.base + route, self.auth, body)
        except RateLimited:
            raise
        except Exception:
            if mutation:
                raise WriteOutcomeUnknown("transport_failure") from None
            raise
        self.last_status = status
        if status == 429:
            raise RateLimited(None)
        if mutation:
            if 200 <= status < 300:
                if expect is not None:
                    if status != expect[0]:
                        # e.g. 200/202 for a request documented to answer 201/204: not proof of the change
                        raise WriteOutcomeUnknown("unexpected_status", status)
                    if expect[1] != bool(result):
                        raise WriteOutcomeUnknown("malformed_response", status)
                return result
            if status in DEFINITIVE_REJECTIONS:
                raise HttpRejected(status)
            raise WriteOutcomeUnknown("server_error" if status >= 500 else "unexpected_status", status)
        require_success(status)
        return result

    def safe(self, result):
        # ASCII-only JSON (non-ASCII as \u escapes) reads correctly in any console code page.
        encoded = json.dumps(result)
        for value in sorted(set(self.sensitive), key=len, reverse=True):
            encoded = encoded.replace(json.dumps(value)[1:-1], "[REDACTED]")
        return encoded


MAX_PROJECTS = 10


def project_list(value):
    """The allowlist: 1-10 distinct, valid project keys."""
    if not isinstance(value, list) or not 0 < len(value) <= MAX_PROJECTS or len(set(map(str, value))) != len(value):
        raise ValueError()
    for key in value:
        project_key(key)
    return value


def config():
    if not CONFIG.exists():
        return {"auth_mode": "auto"}
    try:
        value = json.loads(CONFIG.read_text(encoding="utf-8"))
        if not isinstance(value, dict) or set(value) - {"project", "projects", "auth_mode"}:
            raise ValueError()
        if value.get("auth_mode", "auto") not in ("auto", "classic", "scoped"):
            raise ValueError()
        if "project" in value:
            project_key(value["project"])
        if "projects" in value:
            project_list(value["projects"])
            if "project" in value and value["project"] not in value["projects"]:
                raise ValueError()
        return value
    except (ValueError, OSError, Failure):
        raise Failure("Invalid config.local.json; use only project, projects and auth_mode") from None


def allowed_projects(settings):
    """The configured allowlist; the single-project shape allows only its project."""
    if "projects" in settings:
        return list(settings["projects"])
    return [settings["project"]] if settings.get("project") else []


def select_project(settings, requested=None):
    """--project KEY must be on the allowlist; otherwise the configured default (or None)."""
    if requested is None:
        return settings.get("project")
    if project_key(requested) not in allowed_projects(settings):
        # Fixed text: the requested key is not echoed.
        raise Failure("Project is not in the configured allowlist; see tools/jira/README.md")
    return requested


def require_project(settings, requested=None):
    project = select_project(settings, requested)
    if project:
        return project_key(project)
    if allowed_projects(settings):
        raise Failure("No default project is configured; choose one with --project KEY from the allowlist")
    raise Failure("Configure a project first: jira.py configure --project KEY")


def jql_string(value):
    return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'


def issue_view(item, site):
    fields = item.get("fields", {})
    key = item.get("key", "")
    return {"key": key, "url": browse_url(site, parse.quote(key, safe="")),
            "summary": fields.get("summary"), "description": fields.get("description"),
            "status": (fields.get("status") or {}).get("name"),
            "issueType": (fields.get("issuetype") or {}).get("name"),
            "issueTypeId": (fields.get("issuetype") or {}).get("id"),
            "parent": {"key": fields["parent"].get("key")} if fields.get("parent") else None,
            "priority": {"id": fields["priority"].get("id"), "name": fields["priority"].get("name")} if fields.get("priority") else None,
            "labels": fields.get("labels", []), "updated": fields.get("updated")}


def numeric_id(value):
    if not isinstance(value, str) or not re.fullmatch(NUMERIC_ID, value, flags=re.ASCII):
        raise Failure("Metadata IDs must be numeric strings")
    return value


def metadata_pages(jira, route, field):
    results = []
    start = 0
    for _ in range(100):
        page = jira.call("GET", route + "?maxResults=50&startAt=" + str(start))
        entries = page.get(field)
        if not isinstance(entries, list):
            raise Failure("Invalid creation metadata response")
        results.extend(entries)
        total = page.get("total")
        if page.get("isLast") is True or (isinstance(total, int) and len(results) >= total):
            return results
        if not entries or not isinstance(total, int):
            raise Failure("Incomplete creation metadata; refusing to guess")
        start += len(entries)
    raise Failure("Creation metadata exceeded pagination limit")


def creation_metadata(jira, project, type_id=None):
    types = metadata_pages(jira, "/issue/createmeta/" + project + "/issuetypes", "issueTypes")
    selected = [{"id": t["id"], "name": t["name"], "subtask": t.get("subtask", False)} for t in types]
    if type_id is None:
        return {"project": project, "issueTypes": selected}
    numeric_id(type_id)
    if type_id not in {t["id"] for t in types}:
        raise Failure("Issue type is not creatable in the configured project")
    detail = jira.call("GET", "/issuetype/" + type_id)
    if detail.get("id") != type_id or type(detail.get("hierarchyLevel")) is not int:
        raise Failure("Issue hierarchy level is unavailable; refusing to guess")
    fields = metadata_pages(jira, "/issue/createmeta/" + project + "/issuetypes/" + type_id, "fields")
    output = []
    for field in fields:
        identifier = field.get("fieldId", field.get("key"))
        entry = {"id": identifier, "name": field.get("name"), "required": field.get("required", False),
                 "hasDefaultValue": field.get("hasDefaultValue", False)}
        if identifier == "priority":
            entry["allowedValues"] = [{"id": v["id"], "name": v["name"]} for v in field.get("allowedValues", [])]
        output.append(entry)
    return {"project": project, "issueTypes": selected,
            "selectedType": {"id": type_id, "name": detail.get("name"), "hierarchyLevel": detail["hierarchyLevel"]},
            "fields": output}


def validate_creation_relationships(jira, project, fields):
    # Missing optional input fields must not bypass a type's required parent.
    # Run the same read-only preflight for previews and applied creations.
    metadata = creation_metadata(jira, project, fields["issuetype"]["id"])
    available = {f["id"]: f for f in metadata["fields"]}
    for name in ("parent", "priority"):
        if name in fields and name not in available:
            raise Failure("Requested relationship or priority is not supported by the creation metadata")
    if "priority" in fields and fields["priority"]["id"] not in {
            v["id"] for v in available["priority"].get("allowedValues", [])}:
        raise Failure("Priority is not available for the selected project and issue type")
    level = metadata["selectedType"]["hierarchyLevel"]
    if "parent" not in fields:
        if level < 0:
            raise Failure("Subtask creation requires a parent")
        return
    parent_key = issue_key(fields["parent"]["key"], project)
    parent = jira.call("GET", "/issue/" + parent_key + "?fields=project,issuetype")
    parent_fields = parent.get("fields", {})
    if parent.get("key") != parent_key or parent_fields.get("project", {}).get("key") != project:
        raise Failure("Parent moved or belongs to another project")
    parent_type = numeric_id(parent_fields.get("issuetype", {}).get("id"))
    detail = jira.call("GET", "/issuetype/" + parent_type)
    if detail.get("id") != parent_type or type(detail.get("hierarchyLevel")) is not int:
        raise Failure("Parent hierarchy level is unavailable; refusing to guess")
    # Limit v1 hierarchy support to the approved Epic -> standard issue -> subtask shape.
    if (level, detail["hierarchyLevel"]) not in ((0, 1), (-1, 0)):
        raise Failure("Parent must be an Epic for a standard issue, or a standard issue for a subtask")


def read_input(filename):
    # Resolve symlinks and ".." first, so the containment check sees the real target.
    file = Path(filename).resolve()
    if not file.is_relative_to(INPUT_DIR.resolve()) or not file.name.endswith(".local.json"):
        raise Failure("Input must be a tools/jira/*.local.json file")
    try:
        size = file.stat().st_size if file.is_file() else None
    except OSError:
        size = None
    if size is None:
        raise Failure("Input file not found or not readable")
    if size > 100_000:
        raise Failure("Input file exceeds 100 KB")
    try:
        # utf-8-sig also accepts the byte-order mark Windows PowerShell 5.1 writes.
        return json.loads(file.read_text(encoding="utf-8-sig"))
    except OSError:
        raise Failure("Input file not found or not readable") from None
    except (ValueError, RecursionError):
        raise Failure("Input must be a UTF-8 JSON object") from None


def plain_adf(text):
    return {"type": "doc", "version": 1, "content": [
        {"type": "paragraph", "content": [{"type": "text", "text": line}] if line else []}
        for line in text.split("\n")]}


# Containers whose children are blocks; their children are read back on separate lines.
ADF_BLOCK_CONTAINERS = {"doc", "bulletList", "orderedList", "listItem", "blockquote", "panel", "table",
                        "tableRow", "tableCell", "tableHeader", "expand", "nestedExpand",
                        "layoutSection", "layoutColumn"}


def adf_text(document, depth=0):
    # Comment bodies are untrusted, possibly malformed Jira content read back as plain
    # text. Unknown or malformed nodes and anything nested past 50 levels read as "".
    if depth > 50 or not isinstance(document, dict):
        return ""
    kind = document.get("type")
    if kind == "text":
        return document["text"] if isinstance(document.get("text"), str) else ""
    if kind == "hardBreak":
        return "\n"
    if kind in ("mention", "emoji"):
        attrs = document.get("attrs")
        value = attrs.get("text") if isinstance(attrs, dict) else None
        return value if isinstance(value, str) else ""
    children = document.get("content")
    if not isinstance(children, list):
        return ""
    joiner = "\n" if kind in ADF_BLOCK_CONTAINERS else ""
    return joiner.join(adf_text(child, depth + 1) for child in children)


RESERVED_MARKERS = ("pf-op:", "pfop-")
MARKER_COMMENT_PREFIX = "pf-op:"
MARKER_LABEL_PREFIX = "pfop-"
COMMENT_LIMIT = 30000


def no_reserved_marker(text):
    # Operation markers are how reconciliation recognises our own write; users may not forge them.
    if any(marker in text.lower() for marker in RESERVED_MARKERS):
        raise Failure("Text uses a reserved operation-marker prefix (pf-op: / pfop-)")
    return text


def marker_label(op_id):
    return MARKER_LABEL_PREFIX + op_id.replace("-", "")


def marker_paragraph(op_id):
    return MARKER_COMMENT_PREFIX + op_id


def comment_text(filename):
    value = read_input(filename)
    if not isinstance(value, dict) or set(value) != {"body"}:
        raise Failure("Comment input must contain only a body; see tools/jira/README.md")
    body = value["body"]
    if not isinstance(body, str) or not body.strip() or len(body) > COMMENT_LIMIT:
        raise Failure("Comment body must be plain text of 1-30000 characters")
    return no_reserved_marker(body)


def comment_adf(text, op_id):
    """The comment body plus the operation marker as its exact FINAL paragraph."""
    full = text + "\n" + marker_paragraph(op_id)
    if len(full) > COMMENT_LIMIT:
        raise Failure("Comment body plus the operation marker exceeds 30000 characters")
    return plain_adf(full)


def comment_input(filename):
    return plain_adf(comment_text(filename))


def summary_field(summary):
    if not isinstance(summary, str) or not summary.strip() or len(summary) > 255:
        raise Failure("Summary must contain 1–255 characters")
    return no_reserved_marker(summary.strip())


def description_field(description):
    if not isinstance(description, str) or len(description) > 30000:
        raise Failure("Description must be plain text of at most 30000 characters")
    return plain_adf(no_reserved_marker(description))


def labels_field(labels):
    if not isinstance(labels, list) or len(labels) > 20 or any(
            not isinstance(label, str) or not re.fullmatch(r"[\w-]{1,100}", label) for label in labels):
        raise Failure("Labels must be up to 20 simple names without spaces")
    for label in labels:
        no_reserved_marker(label)
    return labels


def creation_fields(value):
    if not isinstance(value["issueTypeId"], str) or not re.fullmatch(r"\d+", value["issueTypeId"], flags=re.ASCII):
        raise Failure("issueTypeId must be a numeric string from check")
    result = {"issuetype": {"id": value["issueTypeId"]}}
    if "parentKey" in value:
        if not isinstance(value["parentKey"], str) or not re.fullmatch(r"[A-Z][A-Z0-9_]{1,29}-[1-9]\d*", value["parentKey"], flags=re.ASCII):
            raise Failure("Invalid parent issue key")
        result["parent"] = {"key": value["parentKey"]}
    if "priorityId" in value:
        result["priority"] = {"id": numeric_id(value["priorityId"])}
    return result


# Each field has its own validator; the checks and their order are unchanged (KAN-27).
FIELD_VALIDATORS = (("summary", summary_field), ("description", description_field), ("labels", labels_field))


def input_fields(filename, create=False):
    value = read_input(filename)
    allowed = {"summary", "description", "labels", "priorityId"} | ({"issueTypeId", "parentKey"} if create else set())
    if not isinstance(value, dict) or not value or set(value) - allowed:
        raise Failure("Unsupported input fields; see tools/jira/README.md")
    if create and not {"summary", "issueTypeId"} <= set(value):
        raise Failure("Creation requires summary and issueTypeId")
    result = {name: validate(value[name]) for name, validate in FIELD_VALIDATORS if name in value}
    if create:
        result.update(creation_fields(value))
    elif "priorityId" in value:
        result["priority"] = {"id": numeric_id(value["priorityId"])}
    return result


def browse_url(site, key):
    return site + "/browse/" + key


def validate_project_key(jira, key):
    key = project_key(key)
    result = jira.call("GET", "/projectvalidate/key?" + parse.urlencode({"key": key}))
    # Fail closed: HTTP 200 can contain validation errors. Never emit server text.
    if not isinstance(result, dict):
        raise Failure("Unexpected Jira project-key validation response")
    errors, messages = result.get("errors"), result.get("errorMessages")
    if (not isinstance(errors, dict) or not isinstance(messages, list)
            or any(not isinstance(k, str) or not isinstance(v, str) for k, v in errors.items())
            or any(not isinstance(v, str) for v in messages)):
        raise Failure("Unexpected Jira project-key validation response")
    return {"key": key, "available": not errors and not messages,
            "reserved": False, "validationErrors": bool(errors or messages)}


def check_connection(jira, project, allowlist=None):
    extra = {"allowedProjects": allowlist} if allowlist else {}
    if not project:
        result = jira.call("GET", "/project/search?maxResults=50")
        return {"connected": True, "authMode": jira.mode, "projectConfigured": False,
                "projects": [{"key": p["key"], "name": p["name"]} for p in result.get("values", [])],
                "moreProjects": not result.get("isLast", True), **extra}
    info = jira.call("GET", "/project/" + project)
    if info.get("key") != project:
        raise Failure("Jira project identity did not match configuration")
    return {"connected": True, "authMode": jira.mode, "project": project, "name": info.get("name"),
            "issueTypes": [{"id": t["id"], "name": t["name"]} for t in info.get("issueTypes", [])], **extra}


def summary_filter(value):
    # Fixed diagnostic: the refused text is never echoed.
    text = value.strip() if isinstance(value, str) else ""
    if not 1 <= len(text) <= 255 or not text.isprintable():
        raise Failure("Summary filter must be 1-255 printable characters")
    return text


PAGE_MESSAGE = ("--page takes the nextPage token printed by the previous list call (or 1 for the "
                "first page); page numbers are not supported")
MAX_STATUSES = 10


def page_token(value):
    """None for the first page; the token otherwise. Refused before any request, never echoed."""
    if value is None or value == "1":
        return None
    if not isinstance(value, str) or not value or not value.isprintable() or value.isdigit() \
            or any(c.isspace() for c in value) or len(value) > 2000:
        raise Failure(PAGE_MESSAGE)
    return value


def status_clause(value):
    """One status, or a comma-separated list merged into one IN clause (one result, one page token)."""
    names = []
    for part in value.split(","):
        name = part.strip()
        if not name or not name.isprintable() or len(name) > 255:
            raise Failure("--status takes 1-" + str(MAX_STATUSES) + " comma-separated status names")
        if name not in names:
            names.append(name)
    if len(names) > MAX_STATUSES:
        raise Failure("--status takes 1-" + str(MAX_STATUSES) + " comma-separated status names")
    if len(names) == 1 and "," not in value:
        return " AND status = " + jql_string(value)
    return " AND status IN (" + ", ".join(jql_string(name) for name in names) + ")"


def compact_view(issue):
    return {"key": issue["key"], "status": issue["status"], "summary": issue["summary"], "labels": issue["labels"]}


def list_issues(args, jira, project):
    token = page_token(getattr(args, "page", None))
    query = "project = " + jql_string(project)
    if args.status:
        query += status_clause(args.status)
    summary = getattr(args, "summary", None)
    if summary is not None:
        summary = summary_filter(summary)
        # Jira's ~ is a token/phrase search with stemming and Lucene syntax inside the string;
        # the substring check below keeps only summaries that literally contain the text.
        query += " AND summary ~ " + jql_string('"' + summary + '"')
    query += " ORDER BY updated DESC"
    body = {"jql": query, "maxResults": args.limit,
            "fields": ["summary", "status", "issuetype", "labels", "updated", "parent", "priority"]}
    if token:
        body["nextPageToken"] = token
    result = jira.call("POST", "/search/jql", body)
    for item in result.get("issues", []):
        issue_key(item.get("key", ""), project)
    issues = [issue_view(i, jira.site) for i in result.get("issues", [])]
    view = {"issues": issues, "nextPage": result.get("nextPageToken"), "isLast": result.get("isLast", True)}
    if summary is not None:
        needle = summary.casefold()
        view["issues"] = [i for i in issues if isinstance(i["summary"], str) and needle in i["summary"].casefold()]
        view["filteredOut"] = len(issues) - len(view["issues"])
    if getattr(args, "compact", False):
        view["issues"] = [compact_view(i) for i in view["issues"]]
    return view


def get_issue(args, jira, key, route):
    result = jira.call("GET", route + "?fields=summary,description,status,issuetype,labels,updated,parent,priority")
    if result.get("key") != key:
        raise Failure("Jira issue identity did not match request")
    view = issue_view(result, jira.site)
    if getattr(args, "text", False):
        view["description"] = adf_text(view["description"])
    return view


def edit_metadata(_args, jira, key, route):
    return {"key": key, "priority": edit_priority(jira, route)}


def list_comments(args, jira, key, route):
    page = jira.call("GET", route + "/comment?orderBy=-created&maxResults=" + str(args.limit))
    comments = page.get("comments")
    if not isinstance(comments, list):
        raise Failure("Invalid comments response")
    total = page.get("total")
    return {"key": key, "total": total if type(total) is int else None,
            "comments": [{"id": c["id"] if isinstance(c.get("id"), str) and re.fullmatch(NUMERIC_ID, c["id"], flags=re.ASCII) else None,
                          "created": c["created"] if isinstance(c.get("created"), str) else None,
                          "body": adf_text(c.get("body"))}
                         for c in comments if isinstance(c, dict)]}


def verify_identity(jira, key, project):
    identity = jira.call("GET", "/issue/" + key + "?fields=project")
    if identity.get("key") != key or identity.get("fields", {}).get("project", {}).get("key") != project:
        raise Failure("Issue moved or project identity did not match; refusing operation")


def available_transitions(jira, route):
    transitions = jira.call("GET", route + "/transitions").get("transitions", [])
    return [{"id": t["id"], "name": t["name"]} for t in transitions]


def resolve_transition(jira, route, to):
    matches = [t for t in available_transitions(jira, route) if to in (t["id"], t["name"])]
    if len(matches) != 1:
        raise Failure("Transition must match exactly one available ID or name; use transitions KEY")
    return matches[0]


def fresh_updated(jira, key):
    result = jira.call("GET", "/issue/" + key + "?fields=updated")
    if result.get("key") != key:
        raise Failure("Jira issue identity did not match request")
    updated = (result.get("fields") or {}).get("updated")
    jira_ledger.parse_instant(updated)
    return updated


# --- ledger-backed writes (KAN-5) -----------------------------------------------------
# Order of an applied write: validate locally -> take the host write lock -> same-ID lookup
# (replays send nothing) -> fence / cooldown / duplicate checks -> read-only preflights ->
# freshness GET -> durable intent -> exactly one mutation -> durable result. Nothing here
# retries, sleeps or replays; the final freshness GET and the mutation are NOT atomic
# (no Jira compare-and-set), so another host, the web UI or an older checkout can still
# change the issue inside that window.

WRITE_COMMANDS = ("create", "update", "comment", "transition")
PLACEHOLDER_OPERATION = "00000000-0000-4000-8000-000000000000"
MAX_PRIOR_ATTEMPTS = 10
MAX_PAGES = 10
COMMENT_PAGE = 100
COMMENT_PAGE_LIMIT = 50


def operation_id(value):
    if not isinstance(value, str) or not re.fullmatch(
            r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}", value, flags=re.ASCII):
        raise Failure("Operation ID must be a lowercase UUIDv4")
    return value


def timestamp_arg(value):
    jira_ledger.parse_instant(value)
    return value


def with_marker_label(fields, op_id):
    return {**fields, "labels": [*fields.get("labels", []), marker_label(op_id)]}


def local_spec(args, project):
    """All purely local validation. No state, no network."""
    kind = args.command
    if kind == "create":
        fields = input_fields(args.input, create=True)
        if len(fields.get("labels", [])) > 19:
            raise Failure("Creation allows at most 19 labels; one is reserved for the operation marker")
        fields["project"] = {"key": project}
        return {"kind": kind, "target": project, "fields": fields, "intent": {"fields": fields}}
    key = issue_key(args.key, project)
    if kind == "update":
        fields = input_fields(args.input)
        return {"kind": kind, "target": key, "fields": fields, "intent": {"fields": fields}}
    if kind == "comment":
        text = comment_text(args.input)
        comment_adf(text, PLACEHOLDER_OPERATION)
        return {"kind": kind, "target": key, "text": text, "intent": {"body": text}}
    return {"kind": kind, "target": key, "intent": {"to": args.to}}


def write_command(args, jira, project):
    spec = local_spec(args, project)
    if not args.apply:
        return preview_write(args, jira, project, spec)
    return apply_write(args, jira, project, spec)


def preview_write(args, jira, project, spec):
    """Reads only. Touches no ledger state; suggests an operation ID and the freshness guard."""
    kind, target = spec["kind"], spec["target"]
    given = getattr(args, "operation_id", None)
    op = operation_id(given) if given else str(uuid.uuid4())
    result = {"preview": True, "operation": kind, "operationId": op}
    if kind == "create":
        fields = with_marker_label(spec["fields"], op)
        validate_creation_relationships(jira, project, fields)
        result["fields"] = fields
        return result
    route = "/issue/" + target
    verify_identity(jira, target, project)
    result["key"] = target
    if kind == "comment":
        result["body"] = comment_adf(spec["text"], op)
    elif kind == "update":
        result["fields"] = spec["fields"]
        validate_priority_update(jira, route, spec["fields"])
        result["expectedUpdated"] = fresh_updated(jira, target)
    else:
        result["transition"] = resolve_transition(jira, route, spec["intent"]["to"])
        result["expectedUpdated"] = fresh_updated(jira, target)
    return result


def open_writer(jira, project, existing_only=False):
    return jira_ledger.open_writer(jira.state_root, jira_ledger.scope_id(jira.site, project), jira.clock,
                                   existing_only)


def open_reader(jira, project):
    return jira_ledger.open_reader(jira.state_root, jira_ledger.scope_id(jira.site, project), jira.clock)


ISSUE_KEY = r"[A-Z][A-Z0-9_]{1,29}-[1-9][0-9]*"


def stored_form(result):
    """Only strictly validated references are persisted: issue keys, numeric comment and
    transition IDs. No URL, no transition/workflow name, no other key survives; URLs are
    rebuilt from the keys when shown again."""
    stored = {}
    for name in ("created", "commented", "updated", "transitioned"):
        if name in result:
            if not isinstance(result[name], str) or not re.fullmatch(ISSUE_KEY, result[name], flags=re.ASCII):
                raise Failure("Result reference is not a safe issue key")
            stored[name] = result[name]
    if "commentId" in result:
        stored["commentId"] = numeric_id(result["commentId"])
    if "transition" in result:
        transition = result["transition"]
        stored["transition"] = {"id": numeric_id(transition.get("id") if isinstance(transition, dict) else None)}
    if result.get("reconciled") is True:
        stored["reconciled"] = True
    return stored


def public_form(jira, stored):
    view = dict(stored)
    if "created" in view:
        view["url"] = browse_url(jira.site, view["created"])
    elif "commentId" in view:
        view["url"] = browse_url(jira.site, view["commented"]) + "?focusedCommentId=" + view["commentId"]
    elif "updated" in view:
        view["url"] = browse_url(jira.site, view["updated"])
    return view


def stored_result(jira, row):
    return public_form(jira, json.loads(row["result"])) if row["result"] else None


def admit(jira, ledger, op, intent):
    """Same-ID lookup comes first: a confirmed operation replays its stored result and sends
    nothing, whatever Jira looks like now. Only then do the scope-wide fence and cooldown apply."""
    row = ledger.get(op)
    if row:
        if not hmac.compare_digest(row["intent"], intent):
            raise Refused("operation_id_conflict", "This operation ID was used for a different intent; use a new "
                          "ID only for a deliberately different change", operationId=op)
        if row["status"] in jira_ledger.SUCCESS:
            return {**stored_result(jira, row), "operationId": op, "replayed": True}
        if row["status"] in jira_ledger.UNRESOLVED:
            raise Refused("operation_unresolved", "This operation's outcome is unknown; inspect Jira and run "
                          "reconcile. It is never replayed automatically", operationId=op)
        if row["status"] == jira_ledger.RETIRED:
            raise Refused("operation_retired", "This operation was retired locally and its outcome is STILL "
                          "UNKNOWN; it is permanently closed and so is every other ID for the same change. "
                          "Only verified applied reconciliation (create/comment) can close it",
                          operationId=op, status=row["status"])
        raise Refused("operation_closed", "This operation ID is closed; use a new ID for an intentional retry",
                      operationId=op, status=row["status"])
    retired = [r for r in ledger.rows_for_intent(intent) if r["status"] == jira_ledger.RETIRED]
    if retired:
        # Permanent per-intent quarantine: no new ID, --retry-of, freshness guard or duplicate flag bypasses it.
        raise Refused("intent_retired_unknown", "An earlier attempt of this exact change was retired locally "
                      "with a STILL UNKNOWN outcome; this change stays blocked for every operation ID. Other "
                      "changes are not affected", retiredOperationId=retired[-1]["op_id"])
    unresolved = ledger.unresolved()
    if unresolved:
        raise Refused("write_fenced", "An earlier write has an unknown outcome; all writes for this site and "
                      "project are blocked until it is reconciled", operationId=unresolved[0]["op_id"],
                      unresolved=len(unresolved))
    remaining = ledger.cooldown_remaining()
    if remaining:
        raise Refused("rate_limit_cooldown", "Jira rate limit cooldown is active; no mutation request was sent "
                      "(authentication reads may have been)", retryAfterSeconds=remaining)
    return None


def remember_cooldown(ledger, retry_after):
    """Preflight rate limit (no operation row exists): a cooldown that cannot be stored must
    not be silently dropped, or the next run would hammer a limited API."""
    try:
        ledger.set_cooldown(retry_after)
    except Exception:
        raise Refused("ledger_unavailable", "Jira rate limit reached but the cooldown could not be recorded in "
                      "the operation ledger; no write was sent") from None


def settle(ledger, op, status, reason, http_status=None):
    """True when the outcome was stored. On failure the row stays 'dispatching' and becomes an
    'unknown' fence at the next lock acquisition (the intent itself was already durable)."""
    try:
        ledger.finish(op, status, reason, http_status)
    except Exception:
        return False
    return True


def validate_apply_args(args):
    """Pure flag validation: no credentials, network, operation ID consumption or state.
    Returns (operation ID, freshness guard instant or None, retry-of or None)."""
    kind = args.command
    op = getattr(args, "operation_id", None)
    if not op:
        raise Failure("Applied writes require --operation-id with a lowercase UUIDv4 (the preview suggests one)")
    operation_id(op)
    expected = None
    if kind in ("update", "transition"):
        text = getattr(args, "expected_updated", None)
        if not text:
            raise Failure("Applied updates and transitions require --expected-updated from the preview")
        expected = jira_ledger.parse_instant(text)
    retry_of = getattr(args, "retry_of", None)
    if retry_of:
        operation_id(retry_of)
    return op, expected, retry_of


def apply_write(args, jira, project, spec):
    kind, target = spec["kind"], spec["target"]
    if not jira.allow_writes:
        if kind == "update":
            route = "/issue/" + target
            verify_identity(jira, target, project)
            validate_priority_update(jira, route, spec["fields"])
        raise Failure("Writes require explicit --apply authorization")
    op, expected, retry_of = validate_apply_args(args)
    if kind in ("create", "comment") and not jira.account_id:
        raise Failure("Jira did not report the acting account, so the write could not be reconciled later")
    guard = jira_ledger.instant_text(expected) if expected else None
    with open_writer(jira, project) as ledger:
        intent = ledger.intent(kind, target, spec["intent"])
        replay = admit(jira, ledger, op, intent)
        if replay is not None:
            return replay
        lineage = ledger.lineage(intent)
        if retry_of and retry_of not in {r["op_id"] for r in lineage}:
            raise Refused("retry_reference_invalid", "--retry-of must name an earlier rate-limited or "
                          "reconciled-not-applied attempt of this same change")
        if kind in ("create", "comment"):
            done = [r for r in ledger.rows_for_intent(intent) if r["status"] in jira_ledger.SUCCESS]
            if done:
                raise Refused("duplicate_intent", "An identical " + kind + " was already applied; change the "
                              "input to make a deliberately different one", previousOperationId=done[-1]["op_id"],
                              previous=stored_result(jira, done[-1]))
        if guard and lineage and lineage[-1]["guard"] != guard and retry_of != lineage[-1]["op_id"]:
            raise Refused("prior_attempt_guard_changed", "The issue changed since an earlier attempt of this "
                          "change that may have been applied; check Jira, then repeat with --retry-of",
                          previousOperationId=lineage[-1]["op_id"], previousExpectedUpdated=lineage[-1]["guard"])
        try:
            plan = build_plan(jira, project, ledger, spec, op, expected, lineage)
        except RateLimited as exc:
            remember_cooldown(ledger, exc.retry_after)
            raise
        actor = ledger.actor(jira.account_id) if kind in ("create", "comment") else None
        return dispatch(ledger, jira, op, spec, intent, plan, guard, actor, retry_of)


class Plan(dict):
    pass


def build_plan(jira, project, ledger, spec, op, expected, lineage):
    """Read-only preflights; the ledger holds no intent for this operation yet."""
    kind, target = spec["kind"], spec["target"]
    if kind == "create":
        fields = with_marker_label(spec["fields"], op)
        validate_creation_relationships(jira, project, fields)
        recheck_prior_markers(jira, ledger, project, lineage)
        return Plan(method="POST", route="/issue", body={"fields": fields}, expect=(201, True),
                    build=lambda r: created_result(jira, project, r))
    route = "/issue/" + target
    verify_identity(jira, target, project)
    if kind == "comment":
        recheck_prior_markers(jira, ledger, project, lineage)
        return Plan(method="POST", route=route + "/comment", body={"body": comment_adf(spec["text"], op)},
                    expect=(201, True), build=lambda r: comment_result(jira, target, r))
    if kind == "update":
        validate_priority_update(jira, route, spec["fields"])
        require_fresh(jira, target, expected)
        return Plan(method="PUT", route=route, body={"fields": spec["fields"]}, expect=(204, False),
                    build=lambda _r: {"updated": target, "url": browse_url(jira.site, target)})
    chosen = resolve_transition(jira, route, spec["intent"]["to"])
    transition_id = numeric_id(chosen["id"])  # before any intent exists
    require_fresh(jira, target, expected)
    # Only the numeric ID is ever shown or stored; the workflow's transition name is not.
    return Plan(method="POST", route=route + "/transitions", body={"transition": {"id": transition_id}},
                expect=(204, False), build=lambda _r: {"transitioned": target, "transition": {"id": transition_id}})


def require_fresh(jira, key, expected):
    current = fresh_updated(jira, key)
    if jira_ledger.parse_instant(current) != expected:
        raise Refused("stale_edit", "The issue changed since the preview; re-read it and preview again. "
                      "No write was sent", currentUpdated=current)


def created_result(jira, project, result):
    try:
        key = issue_key(result.get("key", ""), project)
    except (Failure, AttributeError, TypeError):
        raise WriteOutcomeUnknown("malformed_response") from None
    return {"created": key, "url": browse_url(jira.site, key)}


def comment_result(jira, key, result):
    comment_id = result.get("id") if isinstance(result, dict) else None
    if not isinstance(comment_id, str) or not re.fullmatch(NUMERIC_ID, comment_id, flags=re.ASCII):
        raise WriteOutcomeUnknown("malformed_response")
    return {"commented": key, "commentId": comment_id,
            "url": browse_url(jira.site, key) + "?focusedCommentId=" + comment_id}


def edit_priority(jira, route):
    meta = jira.call("GET", route + "/editmeta")
    fields = meta.get("fields") if isinstance(meta, dict) else None
    if not isinstance(fields, dict):
        raise Failure("Invalid edit metadata response")
    field = fields.get("priority")
    if field is None:
        return {"editable": False, "allowedValues": []}
    operations = field.get("operations") if isinstance(field, dict) else None
    if not isinstance(operations, list) or any(not isinstance(o, str) for o in operations):
        raise Failure("Invalid priority edit metadata")
    if "set" not in operations:
        return {"editable": False, "allowedValues": []}
    values = field.get("allowedValues")
    if not isinstance(values, list) or not values or any(
            not isinstance(v, dict) or not isinstance(v.get("name"), str) for v in values):
        raise Failure("Invalid priority edit metadata")
    allowed = []
    for value in values:
        priority_id = value.get("id")
        if not isinstance(priority_id, str) or not re.fullmatch(r"[0-9]+", priority_id, flags=re.ASCII):
            raise Failure("Metadata IDs must be numeric strings")
        allowed.append({"id": priority_id, "name": value["name"]})
    return {"editable": True, "allowedValues": allowed}


def validate_priority_update(jira, route, fields):
    priority = fields.get("priority")
    if priority is None:
        return
    info = edit_priority(jira, route)
    if not info["editable"]:
        raise Failure("Priority cannot be set on this issue")
    if priority["id"] not in {value["id"] for value in info["allowedValues"]}:
        raise Failure("Priority is not available for this issue")


def dispatch(ledger, jira, op, spec, intent, plan, guard, actor, retry_of):
    """Durable intent, then exactly one mutation, then a durable result."""
    token = ledger.begin(op, spec["kind"], spec["target"], intent, guard, actor, retry_of)
    try:
        response = jira.call(plan["method"], plan["route"], plan["body"], token=token, expect=plan["expect"])
        safe = plan["build"](response)
    except RateLimited as exc:
        try:
            ledger.reject_rate_limited(op, exc.retry_after)  # status and cooldown, one transaction
        except Exception:
            # Neither was stored: the row stays 'dispatching' (an unknown fence at the next lock).
            unknown = WriteOutcomeUnknown("result_not_persisted", 429)
            unknown.detail.update(operationId=op, reason="result_not_persisted")
            raise unknown from None
        exc.detail["operationId"] = op
        raise
    except HttpRejected as exc:
        recorded = settle(ledger, op, "rejected", "definitive_rejection", exc.status)
        exc.detail.update(operationId=op, httpStatus=exc.status, outcomeRecordConfirmed=recorded)
        if not recorded:
            exc.detail["outcomeNote"] = ("The rejection could not be recorded locally; the next writer may fence "
                                         "this operation as unknown. No retry was made")
        raise
    except WriteOutcomeUnknown as exc:
        settle(ledger, op, "unknown", exc.reason, exc.http_status)
        exc.detail.update(operationId=op, reason=exc.reason)
        raise
    except Exception:
        settle(ledger, op, "unknown", "internal_error")
        error_unknown = WriteOutcomeUnknown("internal_error")
        error_unknown.detail.update(operationId=op, reason="internal_error")
        raise error_unknown from None
    try:
        ledger.finish(op, "confirmed", "ok", jira.last_status, stored_form(safe))
    except Exception:
        # Jira accepted the write but the result could not be stored: keep the fence, report nonzero.
        error_unknown = WriteOutcomeUnknown("result_not_persisted")
        error_unknown.detail.update(operationId=op, reason="result_not_persisted", observed=safe)
        raise error_unknown from None
    return {**safe, "operationId": op}


# --- markers and reconciliation ---------------------------------------------------------

def marker_issue(item):
    """A marker-search entry must have the selected shape: key text, fields, a list of label texts."""
    if not isinstance(item, dict):
        raise Failure("Invalid search response; refusing to guess")
    fields = item.get("fields")
    labels = fields.get("labels") if isinstance(fields, dict) else None
    if not isinstance(item.get("key"), str) or not isinstance(labels, list) \
            or any(not isinstance(label, str) for label in labels):
        raise Failure("Invalid search response; refusing to guess")
    return item


def search_pages(jira, body):
    items, token = [], None
    for _ in range(MAX_PAGES):
        page = {**body, **({"nextPageToken": token} if token else {})}
        result = jira.call("POST", "/search/jql", page)
        issues = result.get("issues") if isinstance(result, dict) else None
        if not isinstance(issues, list):
            raise Failure("Invalid search response")
        # A malformed entry must never be dropped: dropping it could turn a real marker into "absent".
        items.extend(marker_issue(i) for i in issues)
        if result.get("isLast") is True:
            return items
        token = result.get("nextPageToken")
        if not isinstance(token, str) or not token:
            raise Failure("Search results were truncated; refusing to guess")
    raise Failure("Search results exceeded the page limit; refusing to guess")


def actor_matches(ledger, row, account_id):
    return bool(row["actor"]) and isinstance(account_id, str) and hmac.compare_digest(
        ledger.actor(account_id), row["actor"])


def unverified():
    return Refused("marker_unverified", "An operation marker exists but its creator or author could not be verified "
                   "as this tool's account; refusing to guess")


def find_create_marker(jira, ledger, project, row, issue_hint):
    label = marker_label(row["op_id"])
    if issue_hint:
        key = issue_key(issue_hint, project)
        items = [marker_issue(jira.call("GET", "/issue/" + key + "?fields=labels,project,creator"))]
    else:
        items = search_pages(jira, {"jql": "project = " + jql_string(project) + " AND labels = " + jql_string(label),
                                    "maxResults": 50, "fields": ["labels", "project", "creator"]})
    hits = []
    for item in items:
        fields = item["fields"]
        if label not in fields["labels"]:
            continue
        key = issue_key(item["key"], project)
        if (fields.get("project") or {}).get("key") != project or not actor_matches(
                ledger, row, (fields.get("creator") or {}).get("accountId")):
            raise unverified()
        hits.append(key)
    if len(set(hits)) > 1:
        raise Refused("marker_ambiguous", "More than one issue carries this operation marker; refusing to guess")
    return hits[0] if hits else None


def final_paragraph(document):
    """Text of the LAST top-level paragraph, only if it consists of plain text nodes."""
    content = document.get("content") if isinstance(document, dict) and document.get("type") == "doc" else None
    if not isinstance(content, list) or not content or not isinstance(content[-1], dict) \
            or content[-1].get("type") != "paragraph":
        return None
    nodes = content[-1].get("content")
    if not isinstance(nodes, list) or not all(
            isinstance(n, dict) and n.get("type") == "text" and isinstance(n.get("text"), str) for n in nodes):
        return None
    return "".join(n["text"] for n in nodes)


def comment_document(comment):
    """A comment must have a numeric ID and a real ADF document body. A valid comment that is
    simply not ours is fine; a malformed one is never skipped (that could hide our marker)."""
    body = comment.get("body") if isinstance(comment, dict) else None
    comment_id = comment.get("id") if isinstance(comment, dict) else None
    if not isinstance(comment_id, str) or not re.fullmatch(NUMERIC_ID, comment_id, flags=re.ASCII) \
            or not isinstance(body, dict) or body.get("type") != "doc" \
            or not isinstance(body.get("content"), list) or any(not isinstance(n, dict) for n in body["content"]):
        raise Failure("Invalid comments response; refusing to guess")
    return comment


def scan_comments(jira, route):
    comments, start, expected_total = [], 0, None
    for _ in range(COMMENT_PAGE_LIMIT):
        page = jira.call("GET", route + "?maxResults=" + str(COMMENT_PAGE) + "&startAt=" + str(start))
        page = page if isinstance(page, dict) else {}
        entries, total, offset = page.get("comments"), page.get("total"), page.get("startAt")
        if not isinstance(entries, list) or type(total) is not int or total < 0 or type(offset) is not int \
                or offset != start or len(entries) > COMMENT_PAGE or start + len(entries) > total:
            raise Failure("Invalid comments response; refusing to guess")
        if expected_total is not None and total != expected_total:
            raise Failure("Comments changed during the scan; refusing to guess")
        expected_total = total
        comments.extend(comment_document(c) for c in entries)
        start += len(entries)
        if start == total:
            return comments
        if not entries:
            raise Failure("Comment results were truncated; refusing to guess")
    raise Failure("Comments exceeded the page limit; refusing to guess")


def marker_mentioned(document, op_id):
    """Deliberately weak, conservative evidence for NEGATIVE decisions only: the operation UUID (with
    or without dashes) occurs anywhere in a comment, in the rendered text (split text nodes joined,
    whitespace removed) or in any raw ADF string such as an inlineCard URL. It never proves that a
    write was applied; it only forbids calling the write absent."""
    needles = (op_id, op_id.replace("-", ""))
    try:
        rendered = re.sub(r"\s+", "", adf_text(document)).lower()
        raw = json.dumps(document).lower()
    except RecursionError:
        return True
    return any(needle in rendered or needle in raw for needle in needles)


def find_comment_marker(jira, ledger, project, row, comment_hint, negative=False):
    # Canonical identity first, before ANY comment read: a moved-key alias must not let us read
    # (and then reconcile against) a foreign project's comments.
    verify_identity(jira, row["target"], project)
    route = "/issue/" + row["target"] + "/comment"
    if comment_hint:
        comments = [comment_document(jira.call("GET", route + "/" + numeric_id(comment_hint)))]
        if comments[0]["id"] != comment_hint:
            raise Failure("Invalid comments response; refusing to guess")
    else:
        comments = scan_comments(jira, route)
    wanted = marker_paragraph(row["op_id"])
    hits = []
    for comment in comments:
        if final_paragraph(comment["body"]) != wanted:
            if negative and marker_mentioned(comment["body"], row["op_id"]):
                raise Refused("marker_unverified", "The operation marker or ID appears in a comment in a shape "
                              "that cannot be verified; refusing to treat the write as absent")
            continue
        if not actor_matches(ledger, row, (comment.get("author") or {}).get("accountId")):
            raise unverified()
        hits.append(comment["id"])
    if len(set(hits)) > 1:
        raise Refused("marker_ambiguous", "More than one comment carries this operation marker; refusing to guess")
    return hits[0] if hits else None


def find_marker(jira, ledger, project, row, hint=None, negative=False):
    """negative=True is for absence/retry decisions: anything that might be the marker refuses."""
    if row["kind"] == "create":
        return find_create_marker(jira, ledger, project, row, hint)
    return find_comment_marker(jira, ledger, project, row, hint, negative)


def recheck_prior_markers(jira, ledger, project, lineage):
    if len(lineage) > MAX_PRIOR_ATTEMPTS:
        # Rate-limited attempts cannot be recorded as "not applied", so there is nothing to reconcile.
        # Rechecking more than the limit would make every retry unbounded; the honest way out is a
        # deliberately different input (a different intent starts a new, empty lineage).
        raise Refused("too_many_prior_attempts", "More than %d earlier attempts of this identical change had no "
                      "result; each retry would have to recheck all of them. Inspect Jira for the change, and if "
                      "it is still wanted make a deliberately different input" % MAX_PRIOR_ATTEMPTS,
                      priorAttempts=len(lineage), limit=MAX_PRIOR_ATTEMPTS)
    for row in lineage:
        if find_marker(jira, ledger, project, row, negative=True) is not None:
            raise Refused("prior_marker_found", "An earlier attempt of this change appears to have been applied; "
                          "reconcile it as applied instead of retrying", previousOperationId=row["op_id"])


def reconcile_command(args, jira, project):
    """Changes the LOCAL ledger only. The client is never allowed to write to Jira here."""
    if jira.allow_writes:
        raise Failure("Reconciliation never writes to Jira")
    op, outcome = args.operation, args.outcome
    if outcome == "not-applied" and not args.attest_not_applied:
        raise Refused("attestation_required", "Recording a write as not applied requires --attest-not-applied "
                      "and an explicit decision by the owner")
    retire = outcome == "retired-unknown"
    attest_retire = getattr(args, "attest_retire_unknown", False)
    if retire and not attest_retire:
        raise Refused("attestation_required", "Retiring an unknown write requires --attest-retire-unknown and a "
                      "separate explicit owner decision for this operation; it is never inferred from task "
                      "permission. The outcome stays STILL UNKNOWN and the same change stays blocked")
    if attest_retire and not retire:
        raise Failure("--attest-retire-unknown only goes with --outcome retired-unknown")
    if outcome != "not-applied" and args.attest_not_applied:
        raise Failure("--attest-not-applied only goes with --outcome not-applied")
    if outcome != "applied" and (args.issue or args.comment_id):
        # A hint narrows the search; absence must never rest on a narrowed search.
        raise Failure("--issue and --comment-id only go with --outcome applied; not-applied always searches fully")
    if args.apply:
        # Existing state only, and straight to the writer: a read-only open cannot recover a hot journal.
        if not jira_ledger.has_ledger(jira.state_root, jira_ledger.scope_id(jira.site, project)):
            raise Refused("operation_not_found", "No such operation for this site and project")
        ledger = open_writer(jira, project, existing_only=True)
    else:
        ledger = open_reader(jira, project)
    if ledger is None:
        raise Refused("operation_not_found", "No such operation for this site and project")
    with ledger:
        row = ledger.get(op)
        if row is None:
            raise Refused("operation_not_found", "No such operation for this site and project")
        kind, target, status = row["kind"], row["target"], row["status"]
        if (args.issue and kind != "create") or (args.comment_id and kind != "comment"):
            raise Failure("--issue only fits a create and --comment-id only a comment")
        hint = args.issue or args.comment_id
        if outcome == "applied":
            allowed = ["unknown", "dispatching", "rejected_rate_limited"]
            if kind in ("create", "comment"):
                # Marker-verified evidence may also close a retirement; update/transition applied
                # evidence is only an attestation and must never lift a permanent quarantine.
                allowed += ["reconciled_not_applied", jira_ledger.RETIRED]
            if status not in allowed:
                raise Refused("operation_not_reconcilable", "This operation cannot be recorded as applied",
                              operationId=op, status=status)
            new, result = "reconciled_applied", applied_evidence(jira, ledger, project, row, hint)
        elif retire:
            if status not in ("unknown", "dispatching"):
                raise Refused("operation_not_reconcilable", "Only an operation with an unknown outcome can be "
                              "retired", operationId=op, status=status)
            require_quiescence(jira, row)
            new, result = jira_ledger.RETIRED, {"evidence": retire_evidence(jira, project, row),
                                                "writeOutcome": "STILL UNKNOWN", "sameChangeBlocked": True}
        else:
            if status not in ("unknown", "dispatching"):
                raise Refused("operation_not_reconcilable", "Only an operation with an unknown outcome can be "
                              "recorded as not applied", operationId=op, status=status)
            require_quiescence(jira, row)
            new, result = "reconciled_not_applied", absent_evidence(jira, ledger, project, row)
        extra = {"outcome": outcome, "operationId": op, "kind": kind, "localLedgerOnly": True}
        shown = {"result": result} if outcome == "applied" else (result or {})
        if not args.apply:
            return {"preview": True, "operation": "reconcile", "wouldRecord": new, **extra, **shown}
        ledger.reconcile(op, (status,), new, "operator_" + outcome.replace("-", "_"),
                         stored_form(result) if outcome == "applied" else None)
        return {"reconciled": True, "status": new, **extra, **shown}


def require_quiescence(jira, row):
    """Both not-applied and every retirement kind release this attempt's global fence, after which
    unrelated writes run again. A delayed request of this attempt could still land on Jira and overwrite
    such a later write, so both wait the same QUIESCENCE_SECONDS after the attempt was recorded, before any
    fresh readback. Measured from the stored row, so a restart does not reset it. Elapsed time is a
    heuristic: it is not proof that nothing was, or will be, committed."""
    remaining = jira_ledger.QUIESCENCE_SECONDS - (int(jira.clock()) - row["created"])
    if remaining > 0:
        raise Refused("too_soon", "Too little time has passed since the attempt; a delayed request could still "
                      "reach Jira. Waiting %d minutes is a heuristic, not proof that nothing was or will be "
                      "committed" % (jira_ledger.QUIESCENCE_SECONDS // 60), retryAfterSeconds=remaining)


def retire_evidence(jira, project, row):
    """Fresh, identity-only readback recorded beside the owner's decision (target gone, moved,
    inaccessible or still present; for a create, the configured project readable). It is not proof that
    the operation cannot be reconciled; retiring stays the owner's judgment. Never reads comments or
    foreign data and never parses error text: only a typed HTTP status 403/404 or a well-formed identity
    counts."""
    if row["kind"] == "create":
        info = jira.call("GET", "/project/" + project)
        if not isinstance(info, dict) or info.get("key") != project:
            raise Failure("Jira project identity did not match configuration; refusing to retire")
        return "project_readable"
    try:
        identity = jira.call("GET", "/issue/" + row["target"] + "?fields=project")
    except HttpRejected as exc:
        if exc.status in (403, 404):
            return "unavailable"
        raise
    key = identity.get("key") if isinstance(identity, dict) else None
    fields = identity.get("fields") if isinstance(identity, dict) else None
    found = fields.get("project") if isinstance(fields, dict) else None
    found = found.get("key") if isinstance(found, dict) else None
    if not (isinstance(key, str) and re.fullmatch(ISSUE_KEY, key, flags=re.ASCII)
            and isinstance(found, str) and re.fullmatch(r"[A-Z][A-Z0-9_]{1,29}", found, flags=re.ASCII)):
        raise Failure("Invalid issue identity response; refusing to guess")
    return "present" if key == row["target"] and found == project else "moved"


def applied_evidence(jira, ledger, project, row, hint):
    kind, target = row["kind"], row["target"]
    if kind in ("create", "comment"):
        found = find_marker(jira, ledger, project, row, hint)
        if found is None:
            raise Refused("marker_not_found", "No verified operation marker was found; the search index can lag. "
                          "Try --issue KEY or --comment-id ID, or inspect Jira", operationId=row["op_id"])
        if kind == "create":
            return {"created": found, "url": browse_url(jira.site, found)}
        return {"commented": target, "commentId": found,
                "url": browse_url(jira.site, target) + "?focusedCommentId=" + found}
    # Updates and transitions carry no marker: the operator's explicit outcome IS the attestation.
    verify_identity(jira, target, project)
    fresh_updated(jira, target)
    return {("updated" if kind == "update" else "transitioned"): target, "reconciled": True}


def absent_evidence(jira, ledger, project, row):
    kind, target = row["kind"], row["target"]
    if kind in ("create", "comment"):
        found = find_marker(jira, ledger, project, row, negative=True)  # never a hint: full, bounded search
        if found is not None:
            raise Refused("marker_present", "The operation marker is present, so the write WAS applied; record it "
                          "as applied instead", operationId=row["op_id"])
        return None
    verify_identity(jira, target, project)
    current = fresh_updated(jira, target)
    if row["guard"] and jira_ledger.parse_instant(current) != jira_ledger.parse_instant(row["guard"]):
        return {"guardChanged": True}
    return None


def ops_command(args, site, project, state_root=None, clock=time.time):
    """Offline and read-only: lists operations whose outcome is unresolved (active global fences) and,
    separately, retired-unknown operations (permanent per-change quarantine; no global fence).
    Needs a readable ledger: a hot SQLite journal fails here until a writer (reconcile --apply or an
    applied write) has recovered it."""
    ledger = jira_ledger.open_reader(state_root, jira_ledger.scope_id(site, project), clock)
    if ledger is None:
        return {"ledger": "absent", "fenced": False, "cooldownSeconds": 0, "unresolvedTotal": 0, "unresolved": [],
                "retiredUnknownTotal": 0, "retiredUnknown": []}

    def listed(rows):
        return [{"operationId": r["op_id"], "kind": r["kind"], "target": r["target"],
                 "status": r["status"], "reason": r["reason"], "httpStatus": r["http_status"],
                 "recordedAt": jira_ledger.utc_text(r["created"])} for r in rows[:args.limit]]

    with ledger:
        rows, retired = ledger.unresolved(), ledger.retired()
        return {"ledger": "present", "fenced": bool(rows), "cooldownSeconds": ledger.cooldown_remaining(),
                "unresolvedTotal": len(rows), "unresolved": listed(rows),
                "retiredUnknownTotal": len(retired), "retiredUnknown": listed(retired)}


# Commands on one existing issue run after its identity check.
ISSUE_COMMANDS = {"get": get_issue, "comments": list_comments, "edit-metadata": edit_metadata}


def execute(args, jira, settings):
    if args.command == "validate-project-key":
        return validate_project_key(jira, args.key)
    requested = getattr(args, "project", None)
    if args.command == "check":
        return check_connection(jira, select_project(settings, requested),
                                settings["projects"] if "projects" in settings else None)
    project = require_project(settings, requested)
    if args.command == "metadata":
        return creation_metadata(jira, project, args.issue_type)
    if args.command == "list":
        return list_issues(args, jira, project)
    if args.command == "reconcile":
        return reconcile_command(args, jira, project)
    if args.command in WRITE_COMMANDS:
        return write_command(args, jira, project)
    key = issue_key(args.key, project)
    route = "/issue/" + key
    verify_identity(jira, key, project)
    if args.command == "transitions":
        return {"key": key, "transitions": available_transitions(jira, route)}
    return ISSUE_COMMANDS[args.command](args, jira, key, route)


PROJECT_HELP = "Project key from the configured allowlist (default: the configured project)"


def parser():
    p = SafeParser(description=__doc__)
    # Every command that works in a project takes --project; it is checked against the allowlist.
    scoped = SafeParser(add_help=False)
    scoped.add_argument("--project", type=project_key, help=PROJECT_HELP)
    sub = p.add_subparsers(dest="command", required=True)
    sub.add_parser("check", parents=[scoped])
    validation = sub.add_parser("validate-project-key", help="Read-only key syntax/availability check; does not reserve it")
    validation.add_argument("key", type=project_key)
    meta = sub.add_parser("metadata", parents=[scoped])
    meta.add_argument("--issue-type", type=numeric_id)
    cfg = sub.add_parser("configure")
    cfg.add_argument("--project", required=True, type=project_key, help="The default project")
    cfg.add_argument("--allow", action="append", type=project_key, default=[],
                     help="A further allowlisted project (repeatable)")
    cfg.add_argument("--auth-mode", choices=["auto", "classic", "scoped"], default="auto")
    listing = sub.add_parser("list", parents=[scoped])
    listing.add_argument("--status", help="A status name, or several separated by commas (one merged list)")
    listing.add_argument("--limit", type=int, choices=range(1, 51), default=20)
    listing.add_argument("--page")
    listing.add_argument("--summary", type=summary_filter,
                         help="Issues whose summary contains this text (Jira phrase search, then a literal check)")
    listing.add_argument("--compact", action="store_true", help="Print key, status, summary and labels only")
    for name in ["get", "edit-metadata", "create", "update", "transitions", "transition", "comment", "comments"]:
        command = sub.add_parser(name, parents=[scoped])
        if name != "create":
            command.add_argument("key")
        if name in ("create", "update", "comment"):
            command.add_argument("--input", required=True)
        if name == "transition":
            command.add_argument("--to", required=True)
        if name == "get":
            command.add_argument("--text", action="store_true", help="Return the description as plain text")
        if name == "comments":
            command.add_argument("--limit", type=int, choices=range(1, 51), default=10)
        if name in ("create", "update", "transition", "comment"):
            command.add_argument("--apply", action="store_true", help="Perform the previewed mutation")
            command.add_argument("--operation-id", type=operation_id,
                                 help="Lowercase UUIDv4 naming this write (required with --apply)")
            command.add_argument("--retry-of", type=operation_id,
                                 help="Earlier rate-limited or reconciled-not-applied attempt of this same change")
        if name in ("update", "transition"):
            command.add_argument("--expected-updated", type=timestamp_arg,
                                 help="The issue's 'updated' timestamp from the preview (required with --apply)")
    reconcile = sub.add_parser("reconcile", parents=[scoped],
                               help="Record the true outcome of an unknown write in the LOCAL ledger")
    reconcile.add_argument("operation", type=operation_id)
    reconcile.add_argument("--outcome", required=True, choices=["applied", "not-applied", "retired-unknown"])
    reconcile.add_argument("--apply", action="store_true", help="Record the outcome locally; never writes to Jira")
    reconcile.add_argument("--attest-not-applied", action="store_true")
    reconcile.add_argument("--attest-retire-unknown", action="store_true",
                           help="Separate owner decision: quarantine the unknown write locally (outcome stays unknown)")
    reconcile.add_argument("--issue", help="Created issue key to check directly (create only)")
    reconcile.add_argument("--comment-id", help="Comment ID to check directly (comment only)")
    operations = sub.add_parser("ops", parents=[scoped],
                                help="Offline, read-only list of operations with an unknown outcome")
    operations.add_argument("--limit", type=int, choices=range(1, 101), default=20)
    return p


def configure_command(args):
    """Writes only the local config; without --allow exactly the single-project shape."""
    written = {"project": args.project, "auth_mode": args.auth_mode}
    if args.allow:
        # The default first, then each further key once; the same limit config() enforces.
        projects = list(dict.fromkeys([args.project, *args.allow]))
        if len(projects) > MAX_PROJECTS:
            raise Failure("The allowlist holds at most %d projects" % MAX_PROJECTS)
        written = {"project": args.project, "projects": projects, "auth_mode": args.auth_mode}
    CONFIG.write_text(json.dumps(written, indent=2) + "\n", encoding="utf-8")
    return {"configured": True, "project": args.project,
            **({"projects": written["projects"]} if "projects" in written else {})}


def main():
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    jira = None
    try:
        args = parser().parse_args()
        if args.command == "configure":
            print(json.dumps(configure_command(args)))
            return 0
        settings = config()
        if args.command not in ("check", "validate-project-key"):
            # A project outside the allowlist fails before any credential read or request.
            project = require_project(settings, getattr(args, "project", None))
        elif args.command == "check":
            select_project(settings, args.project)
        if args.command == "ops":
            # Offline: needs only the site (for the scope), never connects or reads the token.
            print(json.dumps(ops_command(args, site_url(credential(TARGETS["site"])), project)))
            return 0
        if args.command in WRITE_COMMANDS and getattr(args, "apply", False) is True:
            validate_apply_args(args)  # missing flags fail before any credential read or request
        # reconcile --apply changes only the local ledger, so its client can never write to Jira.
        jira = Jira({name: credential(target) for name, target in TARGETS.items()}, settings.get("auth_mode", "auto"),
                    allow_writes=args.command in WRITE_COMMANDS and getattr(args, "apply", False) is True)
        jira.connect()
        print(jira.safe(execute(args, jira, settings)))
        return 0
    except Failure as exc:
        result = {"error": str(exc)}
        if exc.code:
            result["code"] = exc.code
        result.update(exc.detail)
    except Exception:
        # No tracebacks: third-party/network errors can contain headers or secrets.
        result = {"error": "Unexpected Jira integration failure; no diagnostic secrets were emitted"}
    print(jira.safe(result) if jira else json.dumps(result), file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
