"""Local GitHub CLI. Credentials never cross the process boundary."""
import argparse
import ctypes
from ctypes import wintypes
import json
from pathlib import Path
import re
import sys
import time
from urllib import error, parse, request

HOME = Path(__file__).resolve().parent
CONFIG = HOME / "config.local.json"
# Agents write inputs as git-ignored tools/github/*.local.json files; nothing else is read.
INPUT_DIR = HOME
API = "https://api.github.com"
# The only generic credential this tool may read. Its Password field holds the API token.
CREDENTIAL_TARGET = "GitHub - https://api.github.com/Micha0371"
POLL_SECONDS = 60
HEAD_POLL_SECONDS = 10
HEAD_WAIT_SECONDS = 180
MAX_UPDATES = 3
MAX_REPOS = 10
MAX_READ_FAILURES = 5
CHECK_PAGES = 5
COMMENT_PAGES = 10
NUMBER = r"[1-9][0-9]{0,9}"
BRANCH = re.compile(r"[A-Za-z0-9._/-]{1,200}", flags=re.ASCII)


class Failure(Exception):
    """Only fixed, safe messages belong in this exception."""


class TransientFailure(Failure):
    """A read failed in a way that may succeed on retry (network, TLS, timeout)."""


class WriteOutcomeUnknown(Failure):
    def __init__(self):
        super().__init__("Write outcome is unknown; inspect GitHub before retrying. No automatic retry was made")


class HttpStatusFailure(Failure):
    """A non-success HTTP status; carries the status so callers can tell 404/403 apart."""

    def __init__(self, message, status):
        super().__init__(message)
        self.status = status


class RepoNotAllowed(Failure):
    def __init__(self):
        super().__init__("Repository is not in the configured allowlist")


class RateLimited(Failure):
    def __init__(self, retry_after=None):
        super().__init__("GitHub rate limit reached; retry later")
        self.retry_after = retry_after


class SafeParser(argparse.ArgumentParser):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **{**kwargs, "allow_abbrev": False})

    def error(self, message):
        # argparse's default errors echo user values before credentials/redaction exist.
        raise Failure("Invalid command-line arguments; use --help")


def credential_value(raw, target=CREDENTIAL_TARGET):
    """Accept a token stored as cmdkey does (UTF-16LE) or as raw ASCII bytes.

    GitHub token formats use only letters, digits, `_`, `.` and `-`. Keeping the
    charset closed means a corrupt blob (for example a JSON credential) is
    rejected before it can become an invalid HTTP header, without echoing it.
    """
    candidates = []
    direct = raw.rstrip(b"\0").lstrip(b"\xef\xbb\xbf")
    try:
        candidates.append(direct.decode("ascii"))
    except UnicodeDecodeError:
        pass
    try:
        candidates.append(raw.decode("utf-16-le").lstrip("\ufeff").rstrip("\0"))
    except UnicodeDecodeError:
        pass
    for value in candidates:
        if re.fullmatch(r"[A-Za-z0-9_.-]{20,255}", value, flags=re.ASCII):
            return value
    raise Failure("Generic credential does not contain a supported GitHub token: " + target)


def credential(target):
    if target != CREDENTIAL_TARGET:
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
        return credential_value(raw, target)
    finally:
        api.CredFree(pointer)


def repo_slug(value):
    """OWNER/NAME only; no query, path escape or cross-repository reference."""
    if not isinstance(value, str) or not re.fullmatch(
            r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})/[A-Za-z0-9._-]{1,100}", value):
        raise Failure("Repository must be OWNER/NAME")
    owner, name = value.split("/", 1)
    if name in (".", "..") or ".." in name:
        raise Failure("Repository must be OWNER/NAME")
    return value


def item_number(value):
    value = str(value)
    if not re.fullmatch(NUMBER, value, flags=re.ASCII):
        raise Failure("Number must be a positive integer")
    return value


def branch_name(value, field):
    if not isinstance(value, str) or not BRANCH.fullmatch(value) or ".." in value \
            or value.startswith("/") or value.endswith("/") or "//" in value:
        raise Failure(field + " must be a simple branch name in this repository")
    return value


def workflow_file(value):
    if not re.fullmatch(r"[A-Za-z0-9._-]{1,200}", value, flags=re.ASCII):
        raise Failure("Workflow must be a file name such as tests.yml")
    return value


class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class HTTP:
    def __init__(self):
        # Do not inherit proxies or forward credentials through redirects.
        self.opener = request.build_opener(request.ProxyHandler({}), NoRedirect())

    def call(self, method, url, auth=None, body=None):
        headers = {"Accept": "application/vnd.github+json", "User-Agent": "PantryFlow-GitHub/1",
                   "X-GitHub-Api-Version": "2022-11-28"}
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
                    raise Failure("GitHub response exceeded the size limit")
                return response.status, response.headers, json.loads(payload) if payload else {}
        except error.HTTPError as exc:
            status = exc.code
            retry = exc.headers.get("Retry-After", "") if exc.headers else ""
            remaining = exc.headers.get("X-RateLimit-Remaining", "") if exc.headers else ""
            reset = exc.headers.get("X-RateLimit-Reset", "") if exc.headers else ""
            exc.close()
            if status == 429 or (status == 403 and retry):
                # Only emit a bounded integer, never the raw header or error body.
                seconds = int(retry) if re.fullmatch(r"\d{1,5}", retry, flags=re.ASCII) else None
                raise RateLimited(seconds) from None
            if status == 403 and remaining == "0":
                seconds = None
                if re.fullmatch(r"\d{1,12}", reset, flags=re.ASCII):
                    delta = int(reset) - int(time.time())
                    seconds = max(0, min(delta, 3600))
                raise RateLimited(seconds) from None
            # Never echo a server error body, request headers or arbitrary exception.
            return status, exc.headers, {}
        except RecursionError:
            raise Failure("GitHub response was nested too deeply to read") from None
        except (error.URLError, TimeoutError, OSError):
            raise TransientFailure("GitHub request failed; check network, TLS and configuration") from None
        except ValueError:
            raise Failure("GitHub request failed; check network, TLS and configuration") from None


def require_success(status):
    if not 200 <= status < 300:
        messages = {400: "GitHub rejected the request",
                    401: "Authentication rejected; check the GitHub token",
                    403: "Access denied; check GitHub permissions and token scopes",
                    404: "GitHub resource unavailable or inaccessible",
                    405: "GitHub refused the operation: not mergeable, required checks missing "
                         "or branch protection",
                    409: "GitHub reported a conflict; re-read before retrying",
                    422: "GitHub rejected the field values; re-read before retrying"}
        raise HttpStatusFailure(messages.get(status, "GitHub request rejected") + " (HTTP " + str(status) + ")",
                                status)


def next_page(headers):
    # Only a Link relation matters; the next page number is read from the API's own URL.
    link = headers.get("Link", "") if headers else ""
    for part in link.split(","):
        if re.search(r'rel="next"', part):
            match = re.search(r'[?&]page=(\d{1,9})', part)
            return match.group(1) if match else None
    return None


class GitHub:
    def __init__(self, token, repo=None, http=None, allow_writes=False):
        if not token or any(c in token for c in "\r\n\0"):
            raise Failure("Invalid GitHub API credential")
        self.repo = repo_slug(repo) if repo else None
        self.auth = "Bearer " + token
        self.sensitive = [token, self.auth, parse.quote(token, safe="")]
        self.http = http or HTTP()
        self.allow_writes = allow_writes is True

    def call(self, method, route, body=None):
        if not route.startswith("/") or "://" in route:
            raise Failure("Invalid internal GitHub route")
        mutation = method != "GET"
        if mutation and not self.allow_writes:
            raise Failure("Writes require explicit --apply authorization")
        try:
            status, headers, result = self.http.call(method, API + route, self.auth, body)
        except RateLimited:
            raise
        except Exception:
            if mutation:
                raise WriteOutcomeUnknown() from None
            raise
        if mutation and status >= 500:
            raise WriteOutcomeUnknown()
        require_success(status)
        return result, headers

    def safe(self, result):
        # ASCII-only JSON (non-ASCII as \u escapes) reads correctly in any console code page.
        encoded = json.dumps(result)
        for value in sorted(set(self.sensitive), key=len, reverse=True):
            encoded = encoded.replace(json.dumps(value)[1:-1], "[REDACTED]")
        return encoded

    def progress(self, message, **fields):
        print(self.safe({"progress": message, **fields}), file=sys.stderr)


def repo_list(value):
    """The allowlist: 1-MAX_REPOS valid OWNER/NAME entries, distinct ignoring case."""
    if not isinstance(value, list) or not 0 < len(value) <= MAX_REPOS:
        raise ValueError()
    for entry in value:
        repo_slug(entry)
    if len({entry.lower() for entry in value}) != len(value):
        raise ValueError()
    return value


def config():
    if not CONFIG.exists():
        return {}
    try:
        value = json.loads(CONFIG.read_text(encoding="utf-8"))
        if not isinstance(value, dict) or set(value) - {"repo", "repos"}:
            raise ValueError()
        if "repo" in value:
            repo_slug(value["repo"])
        if "repos" in value:
            repo_list(value["repos"])
            if "repo" in value and value["repo"].lower() not in {r.lower() for r in value["repos"]}:
                raise ValueError()
        return value
    except (ValueError, OSError, Failure):
        raise Failure("Invalid config.local.json; use only repo and repos "
                      "(1-10 distinct OWNER/NAME entries, repo among them)") from None


def allowed_repos(settings):
    """The configured allowlist; the single-repo shape allows only its repo."""
    if "repos" in settings:
        return list(settings["repos"])
    return [settings["repo"]] if settings.get("repo") else []


def select_repo(settings, requested=None):
    """--repo must be on the allowlist (matched ignoring case); otherwise the configured default."""
    if requested is None:
        return settings.get("repo")
    for entry in allowed_repos(settings):
        if entry.lower() == repo_slug(requested).lower():
            return entry  # the allowlist's spelling, so identity checks stay exact
    # Fixed diagnostic: the requested value is never echoed.
    raise RepoNotAllowed()


def read_input(filename):
    # Resolve symlinks and ".." first, so the containment check sees the real target.
    file = Path(filename).resolve()
    if not file.is_relative_to(INPUT_DIR.resolve()) or not file.name.endswith(".local.json"):
        raise Failure("Input must be a tools/github/*.local.json file")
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


def title_field(title):
    if not isinstance(title, str) or not title.strip() or len(title) > 256:
        raise Failure("Title must contain 1-256 characters")
    return title.strip()


def body_field(body):
    if not isinstance(body, str) or len(body) > 30000:
        raise Failure("Body must be plain text of at most 30000 characters")
    return body


def comment_body(body):
    value = body_field(body)
    if not value.strip():
        raise Failure("Comment body must be plain text of 1-30000 characters")
    return value


def labels_field(labels):
    if not isinstance(labels, list) or len(labels) > 50 or any(
            not isinstance(label, str) or not label.strip() or len(label) > 100
            or any(c in label for c in "\r\n\0") for label in labels):
        raise Failure("Labels must be up to 50 single-line names of at most 100 characters")
    return [label.strip() for label in labels]


def issue_author(item):
    return (item.get("user") or {}).get("login") if isinstance(item.get("user"), dict) else None


def labels_of(item):
    values = item.get("labels")
    if not isinstance(values, list):
        return []
    return [v["name"] for v in values if isinstance(v, dict) and isinstance(v.get("name"), str)]


def issue_view(item, repository):
    return {"number": item.get("number"), "title": item.get("title"), "state": item.get("state"),
            "url": item.get("html_url"), "author": issue_author(item), "labels": labels_of(item),
            "body": item.get("body") if isinstance(item.get("body"), str) else None,
            "created": item.get("created_at"), "updated": item.get("updated_at"),
            "repository": repository}


def pull_view(item, repository):
    head = item.get("head") if isinstance(item.get("head"), dict) else {}
    base = item.get("base") if isinstance(item.get("base"), dict) else {}
    return {**issue_view(item, repository), "kind": "pull_request", "draft": item.get("draft") is True,
            "merged": item.get("merged_at") is not None,
            "head": {"ref": head.get("ref"), "sha": head.get("sha")},
            "base": {"ref": base.get("ref"), "sha": base.get("sha")}}


def identity(gh):
    info, _ = gh.call("GET", "/repos/" + gh.repo)
    if not isinstance(info, dict) or not isinstance(info.get("full_name"), str) \
            or info["full_name"].lower() != gh.repo.lower():
        raise Failure("GitHub repository identity did not match configuration")
    return info


def commit_sha(value):
    if not isinstance(value, str) or not re.fullmatch(r"[0-9a-f]{40}", value, flags=re.ASCII):
        raise Failure("Commit must be a full 40-character lowercase SHA")
    return value


def text_or_none(value):
    return value if isinstance(value, str) else None


def commit_checks(gh, sha):
    """Check runs and commit statuses of one commit, with a pending/failed/passed verdict."""
    base = "/repos/" + gh.repo + "/commits/" + sha
    runs, raw_runs, route = [], 0, base + "/check-runs?per_page=100"
    for read in range(CHECK_PAGES):
        result, headers = gh.call("GET", route)
        if not isinstance(result, dict) or not isinstance(result.get("check_runs"), list):
            raise Failure("Unexpected GitHub check response")
        raw_runs += len(result["check_runs"])
        runs.extend(r for r in result["check_runs"] if isinstance(r, dict))
        page = next_page(headers)
        if page is None:
            break
        if read == CHECK_PAGES - 1:
            raise Failure("Too many check runs to judge; inspect them in GitHub")
        route = base + "/check-runs?per_page=100&page=" + page
    total = result.get("total_count")
    if isinstance(total, int) and total > raw_runs:
        raise Failure("Unexpected GitHub check response")
    result, _ = gh.call("GET", base + "/status?per_page=100")
    if not isinstance(result, dict) or not isinstance(result.get("statuses"), list):
        raise Failure("Unexpected GitHub check response")
    total = result.get("total_count")
    if isinstance(total, int) and total > len(result["statuses"]):
        raise Failure("Too many statuses to judge; inspect them in GitHub")
    check_runs = [{"name": text_or_none(r.get("name")), "status": text_or_none(r.get("status")),
                   "conclusion": text_or_none(r.get("conclusion")),
                   "app": text_or_none(r["app"].get("slug")) if isinstance(r.get("app"), dict) else None,
                   "url": text_or_none(r.get("html_url"))} for r in runs]
    statuses = [{"context": text_or_none(s.get("context")), "state": text_or_none(s.get("state")),
                 "url": text_or_none(s.get("target_url"))} for s in result["statuses"] if isinstance(s, dict)]
    outcomes = []
    for run in check_runs:
        if run["status"] != "completed":
            outcomes.append("pending")
        else:
            outcomes.append("passed" if run["conclusion"] in ("success", "skipped", "neutral") else "failed")
    for status in statuses:
        outcomes.append("failed" if status["state"] in ("failure", "error")
                        else "passed" if status["state"] == "success" else "pending")
    counts = {"total": len(outcomes), **{name: outcomes.count(name) for name in ("pending", "failed", "passed")}}
    # The combined state is a second signal; a failing combined state is never overridden.
    verdict = "failed" if counts["failed"] or result.get("state") in ("failure", "error") else "pending" if counts["pending"] or not outcomes else "passed"
    return {"sha": sha, "verdict": verdict, "counts": counts, "checkRuns": check_runs, "statuses": statuses}


def stability_key(checks):
    # Name, status and conclusion catch a re-run that keeps the same number of checks.
    return (checks["sha"],
            tuple(sorted(((r["name"], r["status"], r["conclusion"]) for r in checks["checkRuns"]), key=repr)),
            tuple(sorted(((s["context"], s["state"]) for s in checks["statuses"]), key=repr)))


def login_of(gh):
    user, _ = gh.call("GET", "/user")
    login = user.get("login") if isinstance(user, dict) else None
    if not isinstance(login, str) or not login:
        raise Failure("Unexpected GitHub user response")
    return login


def check_allowlist(gh, repos, default):
    """Per-repository readability; a 403/404 for one repository does not abort the check."""
    login = login_of(gh)
    entries = []
    for name in repos:
        gh.repo = repo_slug(name)
        try:
            info, _ = gh.call("GET", "/repos/" + gh.repo)
        except HttpStatusFailure as exc:
            if exc.status not in (301, 403, 404):
                raise
            info = None
        if not isinstance(info, dict):
            entries.append({"repo": name, "readable": False, "defaultBranch": None, "fullNameMatches": False})
            continue
        full = info.get("full_name")
        branch = info.get("default_branch")
        entries.append({"repo": name, "readable": True,
                        "defaultBranch": branch if isinstance(branch, str) else None,
                        "fullNameMatches": isinstance(full, str) and full.lower() == name.lower()})
    return {"connected": True, "login": login, "repoConfigured": True, "default": default, "repos": entries}


def check_connection(gh, repo):
    login = login_of(gh)
    if repo:
        info = identity(gh)
        permissions = info.get("permissions") if isinstance(info.get("permissions"), dict) else {}
        return {"connected": True, "login": login, "repoConfigured": True,
                "repo": info.get("full_name"), "defaultBranch": info.get("default_branch"),
                "private": info.get("private") is True, "archived": info.get("archived") is True,
                "permissions": {name: permissions.get(name) is True
                                for name in ("admin", "maintain", "push", "triage", "pull")}}
    repos, _ = gh.call("GET", "/user/repos?per_page=50&sort=updated")
    if not isinstance(repos, list):
        raise Failure("Unexpected GitHub repository list response")
    return {"connected": True, "login": login, "repoConfigured": False,
            "repos": [r["full_name"] for r in repos if isinstance(r, dict) and isinstance(r.get("full_name"), str)],
            "moreRepos": len(repos) == 50}


def list_items(args, gh):
    params = {"state": args.state, "per_page": str(args.limit), "sort": "updated", "direction": "desc"}
    if args.page:
        params["page"] = str(args.page)
    if args.kind == "pr":
        if args.label:
            raise Failure("Label filtering is only available for issues; pull requests are not filtered here")
        items, headers = gh.call("GET", "/repos/" + gh.repo + "/pulls?" + parse.urlencode(params))
        if not isinstance(items, list):
            raise Failure("Unexpected GitHub pull request list response")
        selected = [pull_view(item, gh.repo) for item in items if isinstance(item, dict)]
    else:
        if args.label:
            params["labels"] = args.label
        items, headers = gh.call("GET", "/repos/" + gh.repo + "/issues?" + parse.urlencode(params))
        if not isinstance(items, list):
            raise Failure("Unexpected GitHub issue list response")
        selected = [issue_view(item, gh.repo) for item in items
                    if isinstance(item, dict) and "pull_request" not in item]
    following = next_page(headers)
    return {"kind": "pr" if args.kind == "pr" else "issue", "items": selected,
            "nextPage": following, "isLast": following is None}


def read_pull(gh, number):
    item, _ = gh.call("GET", "/repos/" + gh.repo + "/pulls/" + number)
    if not isinstance(item, dict) or str(item.get("number")) != number:
        raise Failure("GitHub pull request identity did not match request")
    return pull_view(item, gh.repo)


def require_open_default_pull(pull, info):
    if pull["merged"]:
        raise Failure("Pull request is already merged")
    if pull["state"] != "open":
        raise Failure("Pull request is not open")
    if pull["draft"]:
        raise Failure("Pull request is a draft")
    default = info.get("default_branch") if isinstance(info, dict) else None
    if not isinstance(default, str) or pull["base"]["ref"] != default:
        raise Failure("Pull request base is not the default branch")


def behind_by(gh, base_ref, head_sha):
    result, _ = gh.call("GET", "/repos/" + gh.repo + "/compare/" + parse.quote(base_ref, safe="/")
                        + "..." + head_sha)
    count = result.get("behind_by") if isinstance(result, dict) else None
    if not isinstance(count, int) or isinstance(count, bool) or count < 0:
        raise Failure("Unexpected GitHub compare response")
    return count


def is_hex_sha(value):
    return isinstance(value, str) and re.fullmatch(r"[0-9a-f]{40}", value, flags=re.ASCII) is not None


def is_update_commit(gh, head_sha, accepted_sha, base_ref):
    """True only for a verified web-flow merge of the base into the accepted commit.

    A wrong True would let unreviewed code be merged, so any doubt returns False.
    Request failures are not swallowed.
    """
    if not is_hex_sha(head_sha) or not is_hex_sha(accepted_sha):
        return False
    commit, _ = gh.call("GET", "/repos/" + gh.repo + "/commits/" + head_sha)
    if not isinstance(commit, dict) or commit.get("sha") != head_sha:
        return False
    parents = commit.get("parents")
    if not isinstance(parents, list) or len(parents) != 2 \
            or not all(isinstance(p, dict) for p in parents):
        return False
    if parents[0].get("sha") != accepted_sha or not is_hex_sha(parents[1].get("sha")):
        return False
    committer = commit.get("committer")
    if not isinstance(committer, dict) or committer.get("login") != "web-flow":
        return False
    detail = commit.get("commit")
    verification = detail.get("verification") if isinstance(detail, dict) else None
    if not isinstance(verification, dict) or verification.get("verified") is not True:
        return False
    result, _ = gh.call("GET", "/repos/" + gh.repo + "/compare/" + parse.quote(base_ref, safe="/")
                        + "..." + parents[1]["sha"])
    return isinstance(result, dict) and result.get("status") in ("identical", "behind")


def request_update(gh, number, expected_sha):
    result, _ = gh.call("PUT", "/repos/" + gh.repo + "/pulls/" + number + "/update-branch",
                        {"expected_head_sha": expected_sha})
    if not isinstance(result, dict) or not isinstance(result.get("message"), str):
        raise WriteOutcomeUnknown()


def update_branch(args, gh, info):
    pull = read_pull(gh, args.number)
    require_open_default_pull(pull, info)
    head = pull["head"]["sha"]
    if head != args.expected_sha:
        raise Failure("Pull request head does not match --expected-sha; re-read before updating")
    behind = behind_by(gh, pull["base"]["ref"], head)
    if behind == 0:
        return {"upToDate": True, "number": args.number, "head": head, "behindBy": 0}
    if not args.apply:
        return {"preview": True, "operation": "update-branch", "number": args.number,
                "head": head, "behindBy": behind}
    request_update(gh, args.number, head)
    return {"updateRequested": int(args.number), "fromSha": head}


def merge_head(args, gh, info, accepted):
    """Read the PR for a merge. Returns (result, pull); result is set when it is already merged."""
    pull = read_pull(gh, args.number)
    head = pull["head"]["sha"]
    if pull["merged"]:
        if head == accepted:
            return {"alreadyMerged": int(args.number), "head": accepted}, pull
        raise Failure("Pull request was merged at a different head; nothing was merged by this command")
    require_open_default_pull(pull, info)
    if not is_hex_sha(head):
        raise Failure("Unexpected GitHub pull request response")
    return None, pull


def failing_checks(checks):
    names = [r["name"] for r in checks["checkRuns"]
             if r["status"] == "completed" and r["conclusion"] not in ("success", "skipped", "neutral")]
    return names + [s["context"] for s in checks["statuses"] if s["state"] in ("failure", "error")]


class MergeRun:
    """One apply-mode merge: state shared by the loop and its steps."""

    def __init__(self, args, gh, info):
        self.args, self.gh, self.info = args, gh, info
        self.accepted = args.sha
        self.updates = 0
        self.stable = None
        self.failures = 0
        self.deadline = time.monotonic() + args.timeout_minutes * 60

    def check_deadline(self):
        if time.monotonic() >= self.deadline:
            raise Failure("Timed out before the pull request was ready; nothing was merged (branch updates: "
                          + str(self.updates) + ")")

    def read_failed(self):
        self.failures += 1
        return self.failures >= MAX_READ_FAILURES

    def run(self):
        while True:
            self.check_deadline()
            try:
                done = self.step()
            except TransientFailure:
                # Reads only: a write failure is WriteOutcomeUnknown and never lands here.
                if self.read_failed():
                    raise
                time.sleep(POLL_SECONDS)
                continue
            if done is True:
                return self.merge()
            if done:
                return done

    def step(self):
        """One pass of reads. Returns a final result, True when ready to merge, else None."""
        gh, args = self.gh, self.args
        result, pull = merge_head(args, gh, self.info, self.accepted)
        if result:
            return result
        head, base_ref = pull["head"]["sha"], pull["base"]["ref"]
        if head != self.accepted:
            if not is_update_commit(gh, head, self.accepted, base_ref):
                raise Failure("Pull request head changed to an unreviewed commit; nothing was merged")
            self.accepted, self.stable = head, None
        if behind_by(gh, base_ref, self.accepted) > 0:
            self.update()
            self.failures = 0
            return None
        checks = commit_checks(gh, self.accepted)
        self.failures = 0
        return self.judge(checks)

    def update(self):
        if self.updates == MAX_UPDATES:
            raise Failure("The branch is still behind after " + str(MAX_UPDATES) + " updates; nothing was merged")
        self.gh.progress("branch update requested", head=self.accepted[:7])
        request_update(self.gh, self.args.number, self.accepted)
        self.updates += 1
        started = time.monotonic()
        while True:
            self.check_deadline()
            if time.monotonic() - started >= HEAD_WAIT_SECONDS:
                raise Failure("The pull request head did not change after the branch update; nothing was merged")
            time.sleep(HEAD_POLL_SECONDS)
            try:
                head = read_pull(self.gh, self.args.number)["head"]["sha"]
            except TransientFailure:
                # Never restart the iteration here: that would update the same head twice.
                if self.read_failed():
                    raise
                continue
            self.failures = 0
            if head != self.accepted:
                return

    def judge(self, checks):
        short = self.accepted[:7]
        if checks["verdict"] == "failed":
            self.gh.progress("checks failed", head=short, failing=failing_checks(checks))
            raise Failure("Checks failed on " + short + " (" + str(checks["counts"]["failed"])
                          + " failing); nothing was merged")
        if checks["verdict"] == "pending":
            # Stable means two consecutive identical passed reads.
            self.stable = None
            self.gh.progress("waiting for checks", head=short, pending=checks["counts"]["pending"])
        else:
            key = stability_key(checks)
            if key == self.stable:
                return True
            self.stable = key
            self.gh.progress("waiting for checks to stay stable", head=short)
        time.sleep(POLL_SECONDS)
        return None

    def merge(self):
        self.gh.progress("merging", head=self.accepted[:7])
        result, _ = self.gh.call("PUT", "/repos/" + self.gh.repo + "/pulls/" + self.args.number + "/merge",
                                 {"sha": self.accepted, "merge_method": "merge"})
        if not isinstance(result, dict) or result.get("merged") is not True or not is_hex_sha(result.get("sha")):
            raise WriteOutcomeUnknown()
        return {"merged": int(self.args.number), "sha": result["sha"], "head": self.accepted,
                "updates": self.updates}


def merge_preview(args, gh, info):
    result, pull = merge_head(args, gh, info, args.sha)
    if result:
        return result
    head, base_ref = pull["head"]["sha"], pull["base"]["ref"]
    preview = {"preview": True, "operation": "merge", "number": args.number, "head": head,
               "headAccepted": head == args.sha or is_update_commit(gh, head, args.sha, base_ref)}
    if not preview["headAccepted"]:
        return {**preview, "behindBy": None, "verdict": None, "next": "refuse"}
    behind = behind_by(gh, base_ref, head)
    verdict = commit_checks(gh, head)["verdict"]
    step = "update-branch" if behind else {"failed": "refuse", "pending": "wait-for-checks",
                                           "passed": "merge"}[verdict]
    return {**preview, "behindBy": behind, "verdict": verdict, "next": step}


def merge_pull(args, gh, info):
    if not args.apply:
        return merge_preview(args, gh, info)
    return MergeRun(args, gh, info).run()


def get_item(args, gh):
    if args.kind == "pr":
        return read_pull(gh, args.number)
    item, _ = gh.call("GET", "/repos/" + gh.repo + "/issues/" + args.number)
    if not isinstance(item, dict) or str(item.get("number")) != args.number:
        raise Failure("GitHub issue identity did not match request")
    if "pull_request" in item:
        raise Failure("That number is a pull request; use --kind pr")
    return issue_view(item, gh.repo)


def list_comments(args, gh):
    # GitHub returns issue comments in creation order; pages are followed up to COMMENT_PAGES
    # and the newest `limit` of the comments read are shown.
    items, page, truncated = [], "1", False
    for read in range(COMMENT_PAGES):
        batch, headers = gh.call("GET", "/repos/" + gh.repo + "/issues/" + args.number
                                 + "/comments?per_page=100&page=" + page)
        if not isinstance(batch, list):
            raise Failure("Unexpected GitHub comment list response")
        items.extend(batch)
        page = next_page(headers)
        if page is None:
            break
        truncated = read == COMMENT_PAGES - 1
    selected = items[-args.limit:] if args.limit else items
    return {"number": args.number, "count": len(items), "truncated": truncated,
            "comments": [{"id": c.get("id") if isinstance(c.get("id"), int) else None,
                          "author": issue_author(c),
                          "created": c.get("created_at") if isinstance(c.get("created_at"), str) else None,
                          "body": c.get("body") if isinstance(c.get("body"), str) else ""}
                         for c in selected if isinstance(c, dict)]}


def comment_input(filename):
    value = read_input(filename)
    if not isinstance(value, dict) or set(value) != {"body"}:
        raise Failure("Comment input must contain only a body; see tools/github/README.md")
    return comment_body(value["body"])


def add_comment(args, gh, body):
    if not args.apply:
        return {"preview": True, "operation": "comment", "number": args.number, "body": body}
    result, _ = gh.call("POST", "/repos/" + gh.repo + "/issues/" + args.number + "/comments", {"body": body})
    comment_id = result.get("id") if isinstance(result, dict) else None
    if not isinstance(comment_id, int) or not 1 <= comment_id <= 10**18:
        raise WriteOutcomeUnknown()
    return {"commented": int(args.number), "commentId": comment_id,
            "url": result.get("html_url") if isinstance(result.get("html_url"), str) else None}


def create_fields(kind, filename):
    value = read_input(filename)
    if not isinstance(value, dict):
        raise Failure("Creation input must be a JSON object")
    if kind == "pr":
        allowed = {"title", "body", "head", "base", "draft"}
        if not {"title", "head", "base"} <= set(value):
            raise Failure("Pull request creation requires title, head and base")
        result = {"title": title_field(value["title"]),
                  "body": body_field(value.get("body", "")),
                  "head": branch_name(value["head"], "head"),
                  "base": branch_name(value["base"], "base")}
        if "draft" in value:
            if not isinstance(value["draft"], bool):
                raise Failure("draft must be true or false")
            result["draft"] = value["draft"]
    else:
        allowed = {"title", "body", "labels"}
        if "title" not in value:
            raise Failure("Issue creation requires title")
        result = {"title": title_field(value["title"]),
                  "body": body_field(value.get("body", ""))}
        if "labels" in value:
            result["labels"] = labels_field(value["labels"])
    if set(value) - allowed:
        raise Failure("Unsupported input fields; see tools/github/README.md")
    return result


def create_item(args, gh):
    fields = create_fields(args.kind, args.input)
    if args.kind == "pr":
        # Both branches must already exist in this repository; forks are not supported.
        for field in ("head", "base"):
            branch, _ = gh.call("GET", "/repos/" + gh.repo + "/branches/" + parse.quote(fields[field], safe="/"))
            if not isinstance(branch, dict) or branch.get("name") != fields[field]:
                raise Failure(field + " branch does not exist in this repository")
        route = "/repos/" + gh.repo + "/pulls"
    else:
        route = "/repos/" + gh.repo + "/issues"
    if not args.apply:
        return {"preview": True, "operation": "create", "kind": args.kind,
                "repository": gh.repo, "fields": fields}
    result, _ = gh.call("POST", route, fields)
    number = result.get("number") if isinstance(result, dict) else None
    if not isinstance(number, int) or not 1 <= number <= 10**9:
        raise WriteOutcomeUnknown()
    return {"created": number, "kind": args.kind,
            "url": result.get("html_url") if isinstance(result.get("html_url"), str) else None}


def update_fields(kind, filename):
    value = read_input(filename)
    if not isinstance(value, dict) or not value:
        raise Failure("Update input must be a non-empty JSON object")
    allowed = {"title", "body"} | ({"labels"} if kind == "issue" else set())
    if set(value) - allowed:
        raise Failure("Unsupported input fields; see tools/github/README.md")
    result = {}
    if "title" in value:
        result["title"] = title_field(value["title"])
    if "body" in value:
        result["body"] = body_field(value["body"])
    if "labels" in value:
        result["labels"] = labels_field(value["labels"])
    return result


def update_item(args, gh, fields):
    route = "/repos/" + gh.repo + ("/pulls/" if args.kind == "pr" else "/issues/") + args.number
    if not args.apply:
        return {"preview": True, "operation": "update", "kind": args.kind,
                "number": args.number, "fields": fields}
    result, _ = gh.call("PATCH", route, fields)
    if not isinstance(result, dict) or str(result.get("number")) != args.number:
        raise WriteOutcomeUnknown()
    return {"updated": int(args.number), "kind": args.kind,
            "url": result.get("html_url") if isinstance(result.get("html_url"), str) else None}


def verify_kind(args, gh):
    """A mutation must address the object kind the caller named, not the other kind."""
    if args.kind == "pr":
        item, _ = gh.call("GET", "/repos/" + gh.repo + "/pulls/" + args.number)
        if not isinstance(item, dict) or str(item.get("number")) != args.number:
            raise Failure("GitHub pull request identity did not match request")
        return
    item, _ = gh.call("GET", "/repos/" + gh.repo + "/issues/" + args.number)
    if not isinstance(item, dict) or str(item.get("number")) != args.number:
        raise Failure("GitHub issue identity did not match request")
    if "pull_request" in item:
        raise Failure("That number is a pull request; use --kind pr")


def run_filters(args):
    if args.workflow is not None:
        workflow_file(args.workflow)
    if args.branch is not None:
        branch_name(args.branch, "branch")
    if args.status is not None and not re.fullmatch(r"[a-z_]{1,30}", args.status, flags=re.ASCII):
        raise Failure("Status must be a GitHub run status such as completed or failure")


def list_runs(args, gh):
    run_filters(args)
    params = {"per_page": str(args.limit)}
    if args.page:
        params["page"] = str(args.page)
    if args.branch:
        params["branch"] = args.branch
    if args.status:
        params["status"] = args.status
    if args.workflow:
        route = "/repos/" + gh.repo + "/actions/workflows/" + args.workflow + "/runs"
    else:
        route = "/repos/" + gh.repo + "/actions/runs"
    result, headers = gh.call("GET", route + "?" + parse.urlencode(params))
    if not isinstance(result, dict) or not isinstance(result.get("workflow_runs"), list):
        raise Failure("Unexpected GitHub workflow run response")
    runs = [{"id": r.get("id"), "name": r.get("name"), "workflow": (r.get("workflow") or {}).get("name")
             if isinstance(r.get("workflow"), dict) else None,
             "workflowId": r.get("workflow_id"), "path": r.get("path"),
             "status": r.get("status"), "conclusion": r.get("conclusion"),
             "event": r.get("event"), "branch": r.get("head_branch"), "sha": r.get("head_sha"),
             "created": r.get("created_at"), "updated": r.get("updated_at"), "url": r.get("html_url")}
            for r in result["workflow_runs"] if isinstance(r, dict)]
    following = next_page(headers)
    return {"totalCount": result.get("total_count"), "runs": runs,
            "nextPage": following, "isLast": following is None}


# Commands that read one item with no local payload after the kind check.
READ_COMMANDS = {"get": get_item, "comments": list_comments}


def execute(args, gh, repo, repos=None):
    if args.command == "check":
        if repos and (len(repos) > 1 or not repo) and getattr(args, "repo", None) is None:
            return check_allowlist(gh, repos, repo)
        return check_connection(gh, repo)
    if not repo:
        if repos:
            raise Failure("No default repository is configured; choose one with --repo OWNER/NAME from the allowlist")
        raise Failure("Configure a repository first: github.py configure --repo OWNER/NAME")
    gh.repo = repo_slug(repo)
    if args.command == "runs":
        # Filter syntax errors must fail before any network read.
        run_filters(args)
        identity(gh)
        return list_runs(args, gh)
    if args.command == "checks":
        # A malformed SHA must fail before any network read.
        sha = commit_sha(args.sha)
        identity(gh)
        return commit_checks(gh, sha)
    if args.command == "merge":
        commit_sha(args.sha)
    info = identity(gh)
    if args.command == "list":
        return list_items(args, gh)
    if args.command == "create":
        return create_item(args, gh)
    item_number(args.number)
    if args.command == "merge":
        return merge_pull(args, gh, info)
    if args.command == "update-branch":
        return update_branch(args, gh, info)
    # Local input errors must not spend a request; parse the payload before the kind check.
    payload = None
    if args.command == "comment":
        payload = comment_input(args.input)
    elif args.command == "update":
        payload = update_fields(args.kind, args.input)
    if args.command in ("comment", "update"):
        verify_kind(args, gh)
    if args.command == "comment":
        return add_comment(args, gh, payload)
    if args.command == "update":
        return update_item(args, gh, payload)
    return READ_COMMANDS[args.command](args, gh)


def parser():
    p = SafeParser(description=__doc__)
    sub = p.add_subparsers(dest="command", required=True)
    sub.add_parser("check")
    cfg = sub.add_parser("configure")
    cfg.add_argument("--repo", required=True, type=repo_slug)
    cfg.add_argument("--allow", action="append", type=repo_slug, help="Also allow this repository (repeatable)")
    listing = sub.add_parser("list")
    listing.add_argument("--kind", choices=["pr", "issue"], default="pr")
    listing.add_argument("--state", choices=["open", "closed", "all"], default="open")
    listing.add_argument("--label")
    listing.add_argument("--limit", type=int, choices=range(1, 51), default=20)
    listing.add_argument("--page", type=int, choices=range(1, 1001))
    for name in ["get", "comments", "comment", "update"]:
        command = sub.add_parser(name)
        command.add_argument("number", type=item_number)
        command.add_argument("--kind", choices=["pr", "issue"], default="pr")
        if name in ("comment", "update"):
            command.add_argument("--input", required=True)
        if name in ("comment", "update"):
            command.add_argument("--apply", action="store_true", help="Perform the previewed mutation")
        if name == "comments":
            command.add_argument("--limit", type=int, choices=range(1, 51), default=10)
    creation = sub.add_parser("create")
    creation.add_argument("--kind", choices=["pr", "issue"], required=True)
    creation.add_argument("--input", required=True)
    creation.add_argument("--apply", action="store_true", help="Perform the previewed mutation")
    runs = sub.add_parser("runs")
    runs.add_argument("--workflow", type=workflow_file)
    runs.add_argument("--branch")
    runs.add_argument("--status")
    runs.add_argument("--limit", type=int, choices=range(1, 51), default=20)
    runs.add_argument("--page", type=int, choices=range(1, 1001))
    checks = sub.add_parser("checks")
    checks.add_argument("sha", type=commit_sha)
    updating = sub.add_parser("update-branch")
    updating.add_argument("number", type=item_number)
    updating.add_argument("--expected-sha", required=True, type=commit_sha)
    updating.add_argument("--apply", action="store_true", help="Perform the previewed mutation")
    merging = sub.add_parser("merge")
    merging.add_argument("number", type=item_number)
    merging.add_argument("--sha", required=True, type=commit_sha)
    merging.add_argument("--timeout-minutes", type=int, choices=range(1, 121), default=60)
    merging.add_argument("--apply", action="store_true", help="Perform the previewed mutation")
    for name, command in sub.choices.items():
        if name != "configure":
            command.add_argument("--repo", type=repo_slug, help="Allowlisted repository; default is the configured repo")
    return p


def main():
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    gh = None
    try:
        args = parser().parse_args()
        if args.command == "configure":
            if not args.allow:
                CONFIG.write_text(json.dumps({"repo": args.repo}, indent=2) + "\n", encoding="utf-8")
                print(json.dumps({"configured": True, "repo": args.repo}))
                return 0
            repos = []
            for entry in [args.repo] + args.allow:
                if entry.lower() not in {r.lower() for r in repos}:
                    repos.append(entry)
            try:
                repo_list(repos)
            except ValueError:
                raise Failure("Allowlist must contain 1-10 repositories") from None
            CONFIG.write_text(json.dumps({"repo": args.repo, "repos": repos}, indent=2) + "\n", encoding="utf-8")
            print(json.dumps({"configured": True, "repo": args.repo, "repos": repos}))
            return 0
        settings = config()
        # The allowlist is enforced here, before any credential read or request.
        repo = select_repo(settings, args.repo)
        allowlist = allowed_repos(settings)
        if repo is None and allowlist and args.command != "check":
            raise Failure("No default repository is configured; choose one with --repo OWNER/NAME from the allowlist")
        gh = GitHub(credential(CREDENTIAL_TARGET), repo,
                    allow_writes=getattr(args, "apply", False) is True)
        print(gh.safe(execute(args, gh, repo, allowlist)))
        return 0
    except RepoNotAllowed as exc:
        result = {"error": str(exc), "code": "repo_not_allowed"}
    except RateLimited as exc:
        result = {"error": str(exc), "code": "rate_limited", "retryAfterSeconds": exc.retry_after}
    except WriteOutcomeUnknown as exc:
        result = {"error": str(exc), "code": "write_outcome_unknown"}
    except Failure as exc:
        result = {"error": str(exc)}
    except Exception:
        # No tracebacks: third-party/network errors can contain headers or secrets.
        result = {"error": "Unexpected GitHub integration failure; no diagnostic secrets were emitted"}
    print(gh.safe(result) if gh else json.dumps(result), file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
