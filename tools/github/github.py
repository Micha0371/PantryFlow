"""Local GitHub CLI. Credentials never cross the process boundary."""
import argparse
import base64
import contextlib
import ctypes
from ctypes import wintypes
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import shutil
import sys
import time
from urllib import error, parse, request
import zipfile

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
WAIT_TIMEOUT_EXIT = 3
CHECK_PAGES = 5
COMMENT_PAGES = 10
LOG_CAP = 25_000_000
ZIP_CAP = 100_000_000
EXTRACT_CAP = 300_000_000
EXTRACT_MAX_ENTRIES = 2000
EXTRACT_MAX_RATIO = 100
RATIO_MIN_BYTES = 1_000_000
DOWNLOAD_SECONDS = 300
CHUNK = 65536
REPO_ROOT = HOME.parent.parent
# Storage hosts GitHub redirects log and artifact downloads to: the GitHub meta endpoint,
# `domains.actions`, read 2026-12-20 (https://api.github.com/meta).
STORAGE_HOSTS = frozenset("productionresultssa" + str(n) + ".blob.core.windows.net"
                          for n in (*range(0, 20), *range(30, 50), *range(100, 200)))
STORAGE_SUFFIX = ".actions.githubusercontent.com"
STORAGE_PATTERN = re.compile(r"[a-z0-9-]+(\.[a-z0-9-]+)*" + re.escape(STORAGE_SUFFIX), flags=re.ASCII)
OUT_MESSAGE = "Output directory must be new or empty, not a link, and outside the tool's repository"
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


class WaitTimeout(Failure):
    """A --wait ran out of time; carries the names still pending (GitHub data, printed through redaction)."""

    def __init__(self, message, pending):
        super().__init__(message)
        self.pending = pending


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


def rate_limit_check(status, headers):
    """Raise RateLimited for a rate-limit response; return None otherwise."""
    retry = headers.get("Retry-After", "") if headers else ""
    remaining = headers.get("X-RateLimit-Remaining", "") if headers else ""
    reset = headers.get("X-RateLimit-Reset", "") if headers else ""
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
            rate_headers = exc.headers
            exc.close()
            rate_limit_check(status, rate_headers)
            # Never echo a server error body, request headers or arbitrary exception.
            return status, exc.headers, {}
        except RecursionError:
            raise Failure("GitHub response was nested too deeply to read") from None
        except (error.URLError, TimeoutError, OSError):
            raise TransientFailure("GitHub request failed; check network, TLS and configuration") from None
        except ValueError:
            raise Failure("GitHub request failed; check network, TLS and configuration") from None

    def locate(self, url, auth):
        """One authenticated GET to the API; returns (status, headers, location) without following."""
        headers = {"Accept": "application/vnd.github+json", "User-Agent": "PantryFlow-GitHub/1",
                   "X-GitHub-Api-Version": "2022-11-28"}
        if auth:
            headers["Authorization"] = auth
        try:
            with self.opener.open(request.Request(url, headers=headers, method="GET"), timeout=25) as response:
                return response.status, response.headers, None
        except error.HTTPError as exc:
            status, received = exc.code, exc.headers
            exc.close()
            rate_limit_check(status, received)
            if status in (301, 302, 303, 307, 308):
                values = received.get_all("Location") if received else None
                return status, received, values[0] if values and len(values) == 1 else None
            return status, received, None
        except (error.URLError, TimeoutError, OSError, http.client.HTTPException):
            raise TransientFailure("GitHub request failed; check network, TLS and configuration") from None
        except ValueError:
            raise Failure("GitHub request failed; check network, TLS and configuration") from None

    def stream(self, url, cap, seconds):
        """Yield the body of an unauthenticated GET in chunks, bounded by size and wall-clock time."""
        req = request.Request(url, headers={"Accept": "*/*", "User-Agent": "PantryFlow-GitHub/1"}, method="GET")
        started = time.monotonic()
        try:
            with self.opener.open(req, timeout=25) as response:
                declared = response.headers.get("Content-Length", "") if response.headers else ""
                expected = int(declared) if re.fullmatch(r"\d{1,15}", declared, flags=re.ASCII) else None
                if expected is not None and expected > cap:
                    raise Failure("Download exceeds the size limit")
                total = 0
                while True:
                    # read1: one receive per call, so the wall clock is checked between receives.
                    chunk = response.read1(CHUNK)
                    if not chunk:
                        # http.client returns b"" (no error) when a sized body ends early.
                        if expected is not None and total != expected:
                            raise Failure("Download ended early; nothing was saved")
                        return
                    total += len(chunk)
                    if total > cap:
                        raise Failure("Download exceeds the size limit")
                    if time.monotonic() > started + seconds:
                        raise Failure("Download exceeded the time limit")
                    yield chunk
        except error.HTTPError as exc:
            status = exc.code
            exc.close()
            if 300 <= status < 400:
                raise Failure("Download redirect refused: second redirect") from None
            raise Failure("Storage host refused the download (HTTP " + str(status) + ")") from None
        except (error.URLError, TimeoutError, OSError, ValueError, http.client.HTTPException):
            raise TransientFailure("Download failed; check network and TLS") from None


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


def storage_url(location):
    """Validate a redirect target; returns (url, host). Messages never carry the path or query."""
    host = ""
    host_refused = False
    try:
        if not isinstance(location, str) or not location or re.search(r"[\x00-\x20\x7f]", location):
            raise ValueError()
        parts = parse.urlsplit(location)
        host = (parts.hostname or "").lower()
        if host.endswith("."):
            host = host[:-1]
        if parts.scheme != "https" or parts.username is not None or parts.password is not None \
                or parts.port not in (None, 443):
            raise ValueError()
        if host not in STORAGE_HOSTS and not STORAGE_PATTERN.fullmatch(host):
            host_refused = True
            raise ValueError()
    except ValueError:
        # Name the host only when the host test itself failed.
        if host_refused and re.fullmatch(r"[a-z0-9.-]{1,253}", host, flags=re.ASCII):
            raise Failure("Download redirect refused: host not allowed: " + host) from None
        raise Failure("Download redirect refused") from None
    return location, host


def save_stream(chunks, final, cap, expected_size=None, expected_sha256=None):
    """Write chunks to <final>.part, verify, then rename; the final name only ever holds a complete file."""
    if final.exists() or final.is_symlink():
        raise Failure("Output file already exists")
    part = final.with_name(final.name + ".part")
    digest, total = hashlib.sha256(), 0
    created = False
    try:
        with open(part, "xb") as handle:
            created = True
            for chunk in chunks:
                total += len(chunk)
                if total > cap:
                    raise Failure("Download exceeds the size limit")
                digest.update(chunk)
                handle.write(chunk)
        if expected_size is not None and total != expected_size:
            raise Failure("Download size did not match GitHub's record")
        if expected_sha256 is not None and digest.hexdigest() != expected_sha256.lower():
            raise Failure("Download digest did not match GitHub's record")
        os.replace(part, final)
    except BaseException:
        # Remove only a .part this call created; a pre-existing one is not ours.
        if created:
            try:
                part.unlink()
            except FileNotFoundError:
                pass
        raise
    return {"path": str(final), "bytes": total, "sha256": digest.hexdigest()}


def link_or_junction(path):
    return path.is_symlink() or os.path.isjunction(path)


def prepare_out(value):
    """Validate --out without creating it: new or empty, no link, outside the tool's repository."""
    try:
        path = Path(value)
        if link_or_junction(path) or (path.exists() and (not path.is_dir() or any(path.iterdir()))):
            raise Failure(OUT_MESSAGE)
        resolved = path.resolve()
        if resolved.is_relative_to(REPO_ROOT.resolve()):
            raise Failure(OUT_MESSAGE)
    except (OSError, ValueError, TypeError):
        raise Failure(OUT_MESSAGE) from None
    return resolved


def ensure_out(path):
    try:
        path.mkdir(parents=True, exist_ok=True)
        if link_or_junction(path) or not path.is_dir() or any(path.iterdir()):
            raise Failure(OUT_MESSAGE)
    except OSError:
        raise Failure(OUT_MESSAGE) from None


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

    def download(self, route, cap, final, expected_size=None, expected_sha256=None):
        """GET an API route that redirects to storage; the token goes to the API only."""
        if not route.startswith("/") or "://" in route:
            raise Failure("Invalid internal GitHub route")
        status, headers, location = self.http.locate(API + route, self.auth)
        if location is None:
            if 300 <= status < 400:
                raise Failure("GitHub answered with an unusable download redirect")
            require_success(status)
            raise Failure("GitHub answered without a download redirect")
        self.sensitive.append(location)
        url, host = storage_url(location)
        with contextlib.closing(self.http.stream(url, cap, DOWNLOAD_SECONDS)) as chunks:
            result = save_stream(chunks, final, cap, expected_size, expected_sha256)
        return {**result, "redirectHost": host}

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
                   "appId": int_or_none(r["app"].get("id")) if isinstance(r.get("app"), dict) else None,
                   "started": text_or_none(r.get("started_at")),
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
    return {"sha": sha, "verdict": verdict, "counts": counts, "combinedState": text_or_none(result.get("state")),
            "checkRuns": check_runs, "statuses": statuses}


def run_outcome(run):
    if run["status"] != "completed":
        return "pending"
    return "passed" if run["conclusion"] in ("success", "skipped", "neutral") else "failed"


def status_outcome(status):
    return "failed" if status["state"] in ("failure", "error") else "passed" if status["state"] == "success" else "pending"


def current_runs(runs):
    """The check runs that still count on a commit.

    A re-run supersedes an older run: per check name and app, only the runs that started last count
    (several with that start time all count, so the worst wins). A run without a start time always
    counts, so a queued re-run is never hidden behind an older result.
    """
    newest = {}
    for run in runs:
        if run["started"]:
            key = (run["name"], run["appId"])
            newest[key] = max(newest.get(key, ""), run["started"])
    return [r for r in runs if not r["started"] or r["started"] == newest[(r["name"], r["appId"])]]


def pending_names(checks):
    names = [r["name"] for r in checks["checkRuns"] if run_outcome(r) == "pending"]
    return names + [s["context"] for s in checks["statuses"] if status_outcome(s) == "pending"]


def wait_checks(gh, sha, minutes):
    """Poll until no check is pending and two consecutive reads agree; WaitTimeout after `minutes`.

    A check that has not been created yet (a late app such as SonarCloud) cannot be waited for here;
    the stability read only narrows that window.
    """
    deadline = time.monotonic() + minutes * 60
    previous, last, failures = None, None, 0
    while True:
        try:
            checks = commit_checks(gh, sha)
            failures = 0
        except TransientFailure:
            failures += 1
            if failures >= MAX_READ_FAILURES:
                raise
            checks = None
        if checks is not None:
            last = checks
            if checks["counts"]["total"] and not checks["counts"]["pending"]:
                key = stability_key(checks)
                if key == previous:
                    return {**checks, "waited": True}
                previous = key
                gh.progress("checks completed; confirming they stay stable", sha=sha[:7])
            else:
                previous = None
                gh.progress("waiting for checks", sha=sha[:7], pending=pending_names(checks))
        # The last read happens at the deadline, so even a 1-minute wait gets its confirming read.
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise WaitTimeout("Timed out waiting for checks on " + sha[:7] + " after " + str(minutes)
                              + " minutes", pending_names(last) if last else None)
        time.sleep(min(POLL_SECONDS, remaining))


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


def pull_item(gh, number):
    item, _ = gh.call("GET", "/repos/" + gh.repo + "/pulls/" + number)
    if not isinstance(item, dict) or str(item.get("number")) != number:
        raise Failure("GitHub pull request identity did not match request")
    return item


def read_pull(gh, number):
    return pull_view(pull_item(gh, number), gh.repo)


PROTECTION_SHAPE = "Unexpected GitHub protection response"


def enabled_flag(value):
    return value["enabled"] if isinstance(value, dict) and isinstance(value.get("enabled"), bool) else None


def required_checks_of(section):
    """Required status checks of a protection section; a malformed entry fails closed, never dropped."""
    if section is None:
        return []
    if not isinstance(section, dict):
        raise Failure(PROTECTION_SHAPE)
    checks, contexts = section.get("checks"), section.get("contexts")
    if isinstance(checks, list) and checks:
        if any(not isinstance(c, dict) or not isinstance(c.get("context"), str) for c in checks):
            raise Failure(PROTECTION_SHAPE)
        return [{"context": c["context"], "appId": int_or_none(c.get("app_id"))} for c in checks]
    if contexts is None:
        return []
    if not isinstance(contexts, list) or any(not isinstance(c, str) for c in contexts):
        raise Failure(PROTECTION_SHAPE)
    return [{"context": c, "appId": None} for c in contexts]


def reviews_view(value):
    if value is None:
        return {"required": False}
    if not isinstance(value, dict):
        raise Failure(PROTECTION_SHAPE)
    flag = lambda name: value[name] if isinstance(value.get(name), bool) else None  # noqa: E731
    return {"required": True, "approvals": int_or_none(value.get("required_approving_review_count")),
            "dismissStale": flag("dismiss_stale_reviews"), "codeOwners": flag("require_code_owner_reviews"),
            "lastPushApproval": flag("require_last_push_approval")}


def branch_protection_fallback(gh, branch):
    """Read with pull rights: the branch endpoint shows protection and required checks, not the details."""
    result, _ = gh.call("GET", "/repos/" + gh.repo + "/branches/" + parse.quote(branch, safe="/"))
    if not isinstance(result, dict) or result.get("name") != branch or not isinstance(result.get("protected"), bool):
        raise Failure("Unexpected GitHub branch response")
    view = {"branch": branch, "protected": result["protected"], "source": "branch", "adminRead": False,
            "requiredChecks": [], "enforcement": None, "strict": None, "enforceAdmins": None,
            "requiredReviews": None, "conversationResolution": None, "linearHistory": None,
            "forcePushes": None, "deletions": None}
    if not result["protected"]:
        return view
    protection = result.get("protection")
    if not isinstance(protection, dict):
        raise Failure(PROTECTION_SHAPE)
    section = protection.get("required_status_checks")
    level = section.get("enforcement_level") if isinstance(section, dict) else None
    if section is not None and level not in ("off", "non_admins", "everyone"):
        raise Failure(PROTECTION_SHAPE)
    view["enforcement"] = level
    view["requiredChecks"] = [] if level == "off" else required_checks_of(section)
    # "everyone" includes administrators; "non_admins" exempts them.
    view["enforceAdmins"] = {"everyone": True, "non_admins": False}.get(level)
    return view


def read_protection(gh, branch):
    """Branch protection; falls back to the branch endpoint when the token lacks administration read."""
    try:
        result, _ = gh.call("GET", "/repos/" + gh.repo + "/branches/" + parse.quote(branch, safe="/") + "/protection")
    except HttpStatusFailure as exc:
        # 403: no administration read. 404: not protected, unknown branch, or hidden without admin rights.
        if exc.status not in (403, 404):
            raise
        return branch_protection_fallback(gh, branch)
    if not isinstance(result, dict):
        raise Failure(PROTECTION_SHAPE)
    section = result.get("required_status_checks")
    strict = section.get("strict") if isinstance(section, dict) else None
    return {"branch": branch, "protected": True, "source": "protection", "adminRead": True,
            "requiredChecks": required_checks_of(section), "enforcement": None,
            "strict": strict if isinstance(strict, bool) else None,
            "enforceAdmins": enabled_flag(result.get("enforce_admins")),
            "requiredReviews": reviews_view(result.get("required_pull_request_reviews")),
            "conversationResolution": enabled_flag(result.get("required_conversation_resolution")),
            "linearHistory": enabled_flag(result.get("required_linear_history")),
            "forcePushes": enabled_flag(result.get("allow_force_pushes")),
            "deletions": enabled_flag(result.get("allow_deletions"))}


def required_state(required, checks):
    """(state, matches) of one required check on a commit.

    Several runs of one name (a second workflow run on the same commit) are judged by current_runs:
    per app the run that started last decides, a run without a start time always counts, and the
    worst counted outcome wins. Commit statuses carry no app id, so they match by context only when the
    protection names no app (GitHub's status list already holds the newest status per context).
    """
    app = required["appId"]
    runs = [r for r in checks["checkRuns"]
            if r["name"] == required["context"] and (app in (None, -1) or r["appId"] == app)]
    outcomes = [run_outcome(r) for r in current_runs(runs)]
    statuses = [s for s in checks["statuses"]
                if s["context"] == required["context"] and app in (None, -1)]
    outcomes += [status_outcome(s) for s in statuses]
    for state in ("failed", "pending", "passed"):
        if state in outcomes:
            return state, len(runs) + len(statuses)
    return "missing", 0


def required_view(required, checks):
    state, matches = required_state(required, checks)
    return {**required, "state": state, "matches": matches}


def pull_merge_state(gh, item):
    """mergeable, mergeable_state (as GitHub reports them to this token) and required checks on the head."""
    view = pull_view(item, gh.repo)
    head, base = view["head"]["sha"], view["base"]["ref"]
    if not is_hex_sha(head) or not isinstance(base, str) or not base:
        raise Failure("Unexpected GitHub pull request response")
    protection = read_protection(gh, base)
    checks = commit_checks(gh, head)
    mergeable = item.get("mergeable")
    return {**view, "mergeable": mergeable if isinstance(mergeable, bool) else None,
            "mergeableState": text_or_none(item.get("mergeable_state")),
            "requiredChecksSource": protection["source"],
            "requiredChecks": [required_view(r, checks) for r in protection["requiredChecks"]]}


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


def check_name(value):
    # Never echoed in errors: names come from the caller.
    if not isinstance(value, str) or not 1 <= len(value) <= 200 or not value.isprintable() or value != value.strip():
        raise Failure("--ignore-check takes a check name of 1-200 printable characters")
    return value


def reason_text(value):
    if not isinstance(value, str) or not 1 <= len(value.strip()) <= 500 or not value.isprintable():
        raise Failure("--reason takes 1-500 printable characters on one line")
    return value.strip()


def ignore_options(args):
    """(names, reason) from --ignore-check/--reason; both or neither, checked before any request."""
    names, reason = list(dict.fromkeys(getattr(args, "ignore_check", None) or [])), getattr(args, "reason", None)
    if bool(names) != (reason is not None):
        raise Failure("--ignore-check and --reason must be given together")
    return names, reason


def ruleset_checks(gh, branch):
    """Required status check names from the rulesets that apply to branch (read access suffices).

    Any error or unexpected shape fails the caller: an unread ruleset must not let a check be ignored.
    """
    rules, _ = gh.call("GET", "/repos/" + gh.repo + "/rules/branches/" + parse.quote(branch, safe="/")
                       + "?per_page=100")
    if not isinstance(rules, list) or len(rules) >= 100:
        raise Failure("Unexpected GitHub rules response")
    names = []
    for rule in rules:
        if not isinstance(rule, dict):
            raise Failure("Unexpected GitHub rules response")
        if rule.get("type") != "required_status_checks":
            continue
        parameters = rule.get("parameters")
        checks = parameters.get("required_status_checks") if isinstance(parameters, dict) else None
        if not isinstance(checks, list) or any(not isinstance(c, dict) or not isinstance(c.get("context"), str)
                                               for c in checks):
            raise Failure("Unexpected GitHub rules response")
        names.extend(c["context"] for c in checks)
    return names


def refuse_required(gh, info, names):
    """A required check of the default branch (protection or ruleset) is never ignored.

    Fails closed when either source is unreadable.
    """
    branch = info.get("default_branch") if isinstance(info, dict) else None
    if not isinstance(branch, str) or not branch:
        raise Failure("Unexpected GitHub repository response")
    required = {r["context"].casefold() for r in read_protection(gh, branch)["requiredChecks"]}
    required |= {name.casefold() for name in ruleset_checks(gh, branch)}
    if any(name.casefold() in required for name in names):
        raise Failure("--ignore-check names a required check of " + branch + "; required checks are never "
                      "ignored and nothing was merged")


def effective_checks(checks, names):
    """(verdict, tolerated): the merge verdict, with failures of the named checks tolerated.

    Only current_runs count, so a run superseded by a newer run of the same check and app no longer
    fails the merge. A pending ignored check is still waited for. A failing combined status is
    overridden only when every failed status is an ignored one.
    """
    ignored = set(names or ())
    tolerated, outcomes = [], []
    for item, name, outcome in ([(r, r["name"], run_outcome(r)) for r in current_runs(checks["checkRuns"])]
                                + [(s, s["context"], status_outcome(s)) for s in checks["statuses"]]):
        if outcome == "failed" and name in ignored:
            tolerated.append(name)
            outcome = "passed"
        outcomes.append(outcome)
    failed_statuses = [s["context"] for s in checks["statuses"] if status_outcome(s) == "failed"]
    combined_failed = checks.get("combinedState") in ("failure", "error") and not (
        failed_statuses and all(name in ignored for name in failed_statuses))
    if "failed" in outcomes or combined_failed:
        verdict = "failed"
    elif "pending" in outcomes or not outcomes:
        verdict = "pending"
    else:
        verdict = "passed"
    return verdict, sorted(set(tolerated))


def ignore_report(names, reason, tolerated):
    return {"requested": names, "tolerated": tolerated, "reason": reason} if names else None


def failing_checks(checks):
    names = [r["name"] for r in current_runs(checks["checkRuns"]) if run_outcome(r) == "failed"]
    return names + [s["context"] for s in checks["statuses"] if status_outcome(s) == "failed"]


def current_pending(checks):
    return len([r for r in current_runs(checks["checkRuns"]) if run_outcome(r) == "pending"]) + len(
        [s for s in checks["statuses"] if status_outcome(s) == "pending"])


class MergeRun:
    """One apply-mode merge: state shared by the loop and its steps."""

    def __init__(self, args, gh, info):
        self.args, self.gh, self.info = args, gh, info
        self.accepted = args.sha
        self.ignore, self.reason = ignore_options(args)
        self.tolerated = []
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
        verdict, self.tolerated = effective_checks(checks, self.ignore)
        if self.tolerated:
            self.gh.progress("ignoring failed checks", head=short, ignored=self.tolerated, reason=self.reason)
        if verdict == "failed":
            failing = [name for name in failing_checks(checks) if name not in self.tolerated]
            self.gh.progress("checks failed", head=short, failing=failing)
            raise Failure("Checks failed on " + short + " (" + str(len(failing) or 1)
                          + " failing); nothing was merged")
        if verdict == "pending":
            # Stable means two consecutive identical passed reads.
            self.stable = None
            self.gh.progress("waiting for checks", head=short, pending=current_pending(checks))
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
        done = {"merged": int(self.args.number), "sha": result["sha"], "head": self.accepted,
                "updates": self.updates}
        report = ignore_report(self.ignore, self.reason, self.tolerated)
        return {**done, "ignoredChecks": report} if report else done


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
    names, reason = ignore_options(args)
    verdict, tolerated = effective_checks(commit_checks(gh, head), names)
    step = "update-branch" if behind else {"failed": "refuse", "pending": "wait-for-checks",
                                           "passed": "merge"}[verdict]
    result = {**preview, "behindBy": behind, "verdict": verdict, "next": step}
    report = ignore_report(names, reason, tolerated)
    return {**result, "ignoredChecks": report} if report else result


def merge_pull(args, gh, info):
    names, _ = ignore_options(args)
    if names:
        refuse_required(gh, info, names)
    if not args.apply:
        return merge_preview(args, gh, info)
    return MergeRun(args, gh, info).run()


def get_item(args, gh):
    if args.kind == "pr":
        return pull_merge_state(gh, pull_item(gh, args.number))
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


STATE_REASONS = ("completed", "not_planned")


def update_fields(kind, filename):
    value = read_input(filename)
    if not isinstance(value, dict) or not value:
        raise Failure("Update input must be a non-empty JSON object")
    allowed = {"title", "body"} | ({"labels", "state", "stateReason"} if kind == "issue" else set())
    if set(value) - allowed:
        raise Failure("Unsupported input fields; see tools/github/README.md")
    result = {}
    if "title" in value:
        result["title"] = title_field(value["title"])
    if "body" in value:
        result["body"] = body_field(value["body"])
    if "labels" in value:
        result["labels"] = labels_field(value["labels"])
    if "state" in value or "stateReason" in value:
        # Closing only: reopening is not offered.
        if value.get("state") != "closed" or value.get("stateReason") not in STATE_REASONS:
            raise Failure("Closing an issue needs state \"closed\" and stateReason \"completed\" or \"not_planned\"")
        result["state"], result["state_reason"] = "closed", value["stateReason"]
    return result


def update_item(args, gh, fields, current=None):
    route = "/repos/" + gh.repo + ("/pulls/" if args.kind == "pr" else "/issues/") + args.number
    if not args.apply:
        preview = {"preview": True, "operation": "update", "kind": args.kind,
                   "number": args.number, "fields": fields}
        if "state" in fields:
            preview["currentState"] = text_or_none((current or {}).get("state"))
        return preview
    result, _ = gh.call("PATCH", route, fields)
    if not isinstance(result, dict) or str(result.get("number")) != args.number:
        raise WriteOutcomeUnknown()
    if "state" in fields and result.get("state") != "closed":
        raise WriteOutcomeUnknown()
    done = {"updated": int(args.number), "kind": args.kind,
            "url": result.get("html_url") if isinstance(result.get("html_url"), str) else None}
    if "state" in fields:
        done.update(state="closed", stateReason=text_or_none(result.get("state_reason")))
    return done


def verify_kind(args, gh):
    """A mutation must address the object kind the caller named, not the other kind. Returns the item."""
    if args.kind == "pr":
        item, _ = gh.call("GET", "/repos/" + gh.repo + "/pulls/" + args.number)
        if not isinstance(item, dict) or str(item.get("number")) != args.number:
            raise Failure("GitHub pull request identity did not match request")
        return item
    item, _ = gh.call("GET", "/repos/" + gh.repo + "/issues/" + args.number)
    if not isinstance(item, dict) or str(item.get("number")) != args.number:
        raise Failure("GitHub issue identity did not match request")
    if "pull_request" in item:
        raise Failure("That number is a pull request; use --kind pr")
    return item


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


def action_id(value):
    value = str(value)
    if not re.fullmatch(r"[1-9][0-9]{0,19}", value, flags=re.ASCII):
        raise Failure("ID must be a positive integer")
    return value


def int_or_none(value):
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def failed_steps(job):
    steps = job.get("steps")
    return [s["name"] for s in steps if isinstance(s, dict) and s.get("conclusion") == "failure"
            and isinstance(s.get("name"), str)] if isinstance(steps, list) else []


def list_jobs(args, gh):
    """Jobs and artifacts of one workflow run: metadata only, read-only."""
    run = action_id(args.run_id)
    base = "/repos/" + gh.repo + "/actions/runs/" + run
    jobs, route = [], base + "/jobs?per_page=100"
    for read in range(CHECK_PAGES):
        result, headers = gh.call("GET", route)
        if not isinstance(result, dict) or not isinstance(result.get("jobs"), list):
            raise Failure("Unexpected GitHub jobs response")
        jobs.extend(j for j in result["jobs"] if isinstance(j, dict))
        page = next_page(headers)
        if page is None:
            break
        if read == CHECK_PAGES - 1:
            raise Failure("Too many jobs to list; inspect them in GitHub")
        route = base + "/jobs?per_page=100&page=" + page
    result, _ = gh.call("GET", base + "/artifacts?per_page=100")
    if not isinstance(result, dict) or not isinstance(result.get("artifacts"), list):
        raise Failure("Unexpected GitHub artifacts response")
    artifacts = [a for a in result["artifacts"] if isinstance(a, dict)]
    total = int_or_none(result.get("total_count"))
    return {"run": int(run),
            "jobs": [{"id": int_or_none(j.get("id")), "name": text_or_none(j.get("name")),
                      "status": text_or_none(j.get("status")), "conclusion": text_or_none(j.get("conclusion")),
                      "started": text_or_none(j.get("started_at")), "completed": text_or_none(j.get("completed_at")),
                      "failedSteps": failed_steps(j)} for j in jobs],
            "artifacts": [{"id": int_or_none(a.get("id")), "name": text_or_none(a.get("name")),
                           "sizeInBytes": int_or_none(a.get("size_in_bytes")),
                           "expired": a["expired"] if isinstance(a.get("expired"), bool) else None,
                           "expires": text_or_none(a.get("expires_at"))} for a in artifacts],
            "artifactsTruncated": total is not None and total > len(result["artifacts"])}


def save_log(args, gh):
    """Download one job log into a new --out directory as job-<id>.log; prints metadata only."""
    job = action_id(args.job_id)
    out = prepare_out(args.out)
    ensure_out(out)
    saved = gh.download("/repos/" + gh.repo + "/actions/jobs/" + job + "/logs", LOG_CAP,
                        out / ("job-" + job + ".log"))
    return {"job": int(job), "files": [{"path": str(saved["path"]), "bytes": saved["bytes"],
                                        "sha256": saved["sha256"]}],
            "redirectHost": saved["redirectHost"]}


def artifact_name(value):
    # The value is never echoed: names are caller-supplied and may be sensitive.
    if not isinstance(value, str) or not 1 <= len(value) <= 256 or any(ord(c) < 0x20 or ord(c) == 0x7f for c in value):
        raise Failure("Artifact name must be 1-256 printable characters")
    return value


ARCHIVE_REFUSED = "Archive refused: unsafe or oversized entry"
ARCHIVE_UNREADABLE = "Archive could not be read"
FORBIDDEN_NAME_CHARS = frozenset(':<>"|?*')
RESERVED_NAMES = frozenset(["CON", "PRN", "AUX", "NUL"] + ["COM" + str(n) for n in range(1, 10)]
                           + ["LPT" + str(n) for n in range(1, 10)])


def entry_segments(name):
    """Path segments of a safe archive entry name, or None when the name is unsafe on any platform."""
    if name[:1] in ("/", "\\") or "\\" in name or re.match(r"[A-Za-z]:", name):
        return None
    if any(ord(c) < 0x20 or ord(c) == 0x7f or c in FORBIDDEN_NAME_CHARS for c in name):
        return None
    segments = (name[:-1] if name.endswith("/") else name).split("/")
    for segment in segments:
        if segment in ("", ".", "..") or segment[-1] in ". " or segment.split(".")[0].upper() in RESERVED_NAMES:
            return None
    return segments


def check_archive(infos):
    """Pass 1: return [(info, segments, is_dir)] or refuse the whole archive."""
    if len(infos) > EXTRACT_MAX_ENTRIES:
        raise Failure(ARCHIVE_REFUSED)
    plan, seen, files, folders, declared = [], set(), set(), set(), 0
    for info in infos:
        # orig_filename keeps a backslash that ZipInfo.filename turns into "/" on Windows.
        name = info.orig_filename
        segments = entry_segments(name)
        if segments is None or info.flag_bits & 0x1:
            raise Failure(ARCHIVE_REFUSED)
        mode_type = (info.external_attr >> 16) & 0o170000
        if mode_type not in (0, 0o100000, 0o040000):
            raise Failure(ARCHIVE_REFUSED)
        key = name.casefold()
        if key in seen:
            raise Failure(ARCHIVE_REFUSED)
        seen.add(key)
        is_dir = name.endswith("/")
        full = "/".join(segments).casefold()
        parents = ["/".join(segments[:n]).casefold() for n in range(1, len(segments))]
        folders.update(parents)
        if is_dir:
            folders.add(full)
        else:
            files.add(full)
        declared += info.file_size
        if info.file_size > RATIO_MIN_BYTES and info.file_size > EXTRACT_MAX_RATIO * max(info.compress_size, 1):
            raise Failure(ARCHIVE_REFUSED)
        plan.append((info, segments, is_dir))
    if files & folders or declared > EXTRACT_CAP:
        raise Failure(ARCHIVE_REFUSED)
    return plan


def write_entry(archive, info, destination):
    written = 0
    with archive.open(info) as source, open(destination, "xb") as handle:
        while True:
            chunk = source.read(CHUNK)
            if not chunk:
                break
            written += len(chunk)
            if written > info.file_size:
                raise Failure(ARCHIVE_REFUSED)
            handle.write(chunk)
    if written != info.file_size:
        raise Failure(ARCHIVE_REFUSED)
    return written


def safe_extract(zip_path, target):
    """Extract a downloaded artifact zip into the new directory target; never trusts entry names or sizes."""
    zip_path, target = Path(zip_path), Path(target)
    try:
        if zip_path.stat().st_size > ZIP_CAP:
            raise Failure(ARCHIVE_UNREADABLE)
        archive = zipfile.ZipFile(zip_path)
    except (zipfile.BadZipFile, OSError, ValueError, NotImplementedError):
        raise Failure(ARCHIVE_UNREADABLE) from None
    with archive:
        try:
            plan = check_archive(archive.infolist())
        except (zipfile.BadZipFile, OSError, ValueError, NotImplementedError):
            raise Failure(ARCHIVE_UNREADABLE) from None
        try:
            target.mkdir()
        except OSError:
            raise Failure(ARCHIVE_REFUSED) from None
        try:
            root, total, count = target.resolve(), 0, 0
            for info, segments, is_dir in plan:
                destination = root.joinpath(*segments)
                if not destination.resolve().is_relative_to(root):
                    raise Failure(ARCHIVE_REFUSED)
                if is_dir:
                    destination.mkdir(parents=True, exist_ok=True)
                    continue
                destination.parent.mkdir(parents=True, exist_ok=True)
                if not destination.parent.resolve().is_relative_to(root):
                    raise Failure(ARCHIVE_REFUSED)
                total += write_entry(archive, info, destination)
                count += 1
                if total > EXTRACT_CAP:
                    raise Failure(ARCHIVE_REFUSED)
        except BaseException as exc:
            shutil.rmtree(target, ignore_errors=True)
            if isinstance(exc, Exception):
                raise Failure(ARCHIVE_REFUSED) from None
            raise
    return {"dir": str(target), "files": count, "bytes": total}


def save_artifact(args, gh):
    """Download one run artifact zip (and optionally extract it) into a new --out directory."""
    run, name = action_id(args.run_id), artifact_name(args.name)
    out = prepare_out(args.out)
    result, _ = gh.call("GET", "/repos/" + gh.repo + "/actions/runs/" + run
                        + "/artifacts?per_page=100&name=" + parse.quote(name, safe=""))
    if not isinstance(result, dict) or not isinstance(result.get("artifacts"), list):
        raise Failure("Unexpected GitHub artifacts response")
    matches = [a for a in result["artifacts"] if isinstance(a, dict) and a.get("name") == name]
    found = matches[0] if len(matches) == 1 else {}
    workflow = found.get("workflow_run")
    identifier, size = int_or_none(found.get("id")), int_or_none(found.get("size_in_bytes"))
    if (len(matches) != 1 or found.get("expired") is True or identifier is None or size is None
            or not isinstance(workflow, dict) or int_or_none(workflow.get("id")) != int(run)):
        raise Failure("No single unexpired artifact with that name in this run")
    if size > ZIP_CAP:
        raise Failure("Artifact exceeds the size limit")
    digest, expected = found.get("digest"), None
    if digest is not None:
        if not isinstance(digest, str) or not re.fullmatch(r"sha256:[0-9a-f]{64}", digest, flags=re.ASCII):
            raise Failure("Unexpected artifact digest format")
        expected = digest[len("sha256:"):]
    aid = str(identifier)
    ensure_out(out)
    saved = gh.download("/repos/" + gh.repo + "/actions/artifacts/" + aid + "/zip", ZIP_CAP,
                        out / ("artifact-" + aid + ".zip"), expected_size=size, expected_sha256=expected)
    extracted = safe_extract(saved["path"], out / ("artifact-" + aid)) if args.extract else None
    return {"run": int(run), "artifact": identifier,
            "files": [{"path": str(saved["path"]), "bytes": saved["bytes"], "sha256": saved["sha256"]}],
            "redirectHost": saved["redirectHost"], "extracted": extracted}


WORKFLOW_CAP = 1_000_000
MAX_INPUTS = 25
INPUT_KEY = re.compile(r"[A-Za-z_][A-Za-z0-9_-]{0,99}", flags=re.ASCII)
INPUT_TYPES = ("string", "boolean", "choice", "number", "environment")
UNREADABLE = "The workflow's workflow_dispatch inputs use a form this tool cannot read; inspect the file"


def dispatch_inputs(values):
    """--input k=v pairs: valid keys, no repeats, values 1-1000 printable characters. Values are never echoed."""
    result = {}
    for item in values or []:
        key, sep, value = item.partition("=")
        if not sep or not INPUT_KEY.fullmatch(key) or len(value) > 1000 or not value.isprintable():
            raise Failure("--input takes NAME=VALUE (name: letters, digits, '_' or '-'; value: printable, "
                          "at most 1000 characters)")
        if key in result:
            raise Failure("--input names the same input twice")
        result[key] = value
    if len(result) > MAX_INPUTS:
        raise Failure("At most " + str(MAX_INPUTS) + " inputs")
    return result


def strip_comment(line):
    """The line without a YAML comment (a # at the start or after whitespace, outside quotes).

    A quote opens only where a value starts (after ':', '-', '[', ',' or at the line start), so an
    apostrophe inside a plain value does not hide a comment.
    """
    quote = None
    for index, char in enumerate(line):
        if quote:
            if char == quote:
                quote = None
        elif char in "'\"" and line[:index].rstrip()[-1:] in ("", ":", "-", "[", ","):
            quote = char
        elif char == "#" and (index == 0 or line[index - 1] in " \t"):
            return line[:index].rstrip()
    return line.rstrip()


def yaml_scalar(text):
    text = text.strip()
    if len(text) >= 2 and text[0] == text[-1] == "'":
        return text[1:-1].replace("''", "'")
    if len(text) >= 2 and text[0] == text[-1] == '"':
        if "\\" in text:
            raise Failure(UNREADABLE)
        return text[1:-1]
    if text[:1] in ("'", '"', "{", "[", "&", "*", "!", "|", ">") or text in ("null", "Null", "NULL", "~"):
        raise Failure(UNREADABLE)
    return text


def yaml_lines(content):
    """(indent, text) of every non-blank, non-comment line; tabs in indentation are refused."""
    lines = []
    for raw in content.splitlines():
        text = strip_comment(raw)
        if not text.strip():
            continue
        body = text.lstrip(" ")
        if body.startswith("\t"):
            raise Failure(UNREADABLE)
        lines.append((len(text) - len(body), body))
    return lines


def is_item(text):
    return text == "-" or text.startswith("- ")


def block(lines, start, indent):
    """Lines after `start` indented deeper than `indent`, plus list items at `indent` (YAML allows both)."""
    end = start + 1
    while end < len(lines) and (lines[end][0] > indent or (lines[end][0] == indent and is_item(lines[end][1]))):
        end += 1
    return lines[start + 1:end]


def key_value(text):
    match = re.fullmatch(r"""(?:'([^']+)'|"([^"]+)"|([A-Za-z0-9_-]+))\s*:(?:\s+(.*))?""", text)
    if not match:
        return None, None
    return match.group(1) or match.group(2) or match.group(3), (match.group(4) or "").strip()


def children(lines):
    """Mapping entries at the first line's indent: [(key, value, sub-lines)]."""
    if not lines:
        return []
    indent, entries = lines[0][0], []
    for index, (level, text) in enumerate(lines):
        if level < indent:
            raise Failure(UNREADABLE)
        if level > indent or (entries and is_item(text)):
            continue
        key, value = key_value(text)
        if key is None:
            raise Failure(UNREADABLE)
        entries.append((key, value, block(lines, index, indent)))
    return entries


def input_spec(value, sub):
    if value not in ("", "{}"):
        raise Failure(UNREADABLE)
    spec = {"type": "string", "required": False, "default": None, "options": None}
    for key, text, deeper in children(sub):
        # A scalar continued on deeper lines (a multi-line plain value) is not read: refuse.
        if key in ("type", "required", "default") and deeper:
            raise Failure(UNREADABLE)
        if key == "type":
            spec["type"] = yaml_scalar(text)
        elif key == "required":
            if text not in ("true", "false"):
                raise Failure(UNREADABLE)
            spec["required"] = text == "true"
        elif key == "default":
            spec["default"] = yaml_scalar(text) if text else None
        elif key == "options":
            if text.startswith("[") and text.endswith("]"):
                spec["options"] = [yaml_scalar(o) for o in text[1:-1].split(",") if o.strip()]
            elif not text:
                items = [t for _, t in deeper]
                if any(not is_item(t) or t == "-" for t in items):
                    raise Failure(UNREADABLE)
                spec["options"] = [yaml_scalar(t[2:]) for t in items]
            else:
                raise Failure(UNREADABLE)
    if spec["type"] not in INPUT_TYPES:
        raise Failure(UNREADABLE)
    return spec


def workflow_dispatch_spec(content):
    """Inputs declared under on.workflow_dispatch, or None when the workflow has no such trigger."""
    lines = yaml_lines(content)
    for index, (indent, text) in enumerate(lines):
        key, value = key_value(text) if indent == 0 else (None, None)
        if key != "on":
            continue
        if value:
            names = [yaml_scalar(n) for n in value.strip("[]").split(",")] if value.startswith("[") \
                else [yaml_scalar(value)]
            return {} if "workflow_dispatch" in names else None
        for trigger, trigger_value, sub in children(block(lines, index, 0)):
            if trigger != "workflow_dispatch":
                continue
            if trigger_value not in ("", "{}", "null", "~") or (trigger_value and sub):
                raise Failure(UNREADABLE)
            inputs = {}
            for section, section_value, deeper in children(sub):
                if section != "inputs":
                    continue
                if section_value not in ("", "{}"):
                    raise Failure(UNREADABLE)
                for name, spec_value, spec_lines in children(deeper):
                    inputs[name] = input_spec(spec_value, spec_lines)
            return inputs
        return None
    return None


def resolve_inputs(spec, given):
    """Every declared input with its value and source; refuses unknown, missing and mistyped values."""
    unknown = sorted(set(given) - set(spec))
    if unknown:
        raise Failure("Unknown workflow input; the workflow at that ref defines: "
                      + (", ".join(sorted(spec)) if spec else "no inputs"))
    resolved = {}
    for name, item in spec.items():
        value, source = (given[name], "given") if name in given else (item["default"], "default")
        if value is None and item["required"]:
            raise Failure("Required workflow input has no value: " + name)
        if value is not None:
            if item["type"] == "boolean" and value not in ("true", "false"):
                raise Failure("Workflow input " + name + " takes true or false")
            if item["type"] == "number" and not re.fullmatch(r"-?[0-9]+(\.[0-9]+)?", value, flags=re.ASCII):
                raise Failure("Workflow input " + name + " takes a number")
            if item["type"] == "choice" and value not in (item["options"] or []):
                raise Failure("Workflow input " + name + " takes one of its options")
        resolved[name] = {"value": value, "source": source, "type": item["type"]}
    return resolved


def workflow_at(gh, workflow, ref):
    route = ("/repos/" + gh.repo + "/contents/.github/workflows/" + workflow + "?ref="
             + parse.quote(ref, safe=""))
    result, _ = gh.call("GET", route)
    if not isinstance(result, dict) or result.get("type") != "file" or result.get("encoding") != "base64" \
            or not isinstance(result.get("content"), str):
        raise Failure("Unexpected GitHub workflow file response")
    size = int_or_none(result.get("size"))
    if size is None or size > WORKFLOW_CAP:
        raise Failure("Workflow file exceeds the size limit")
    try:
        return base64.b64decode(result["content"], validate=False).decode("utf-8")
    except (ValueError, UnicodeDecodeError):
        raise Failure("Workflow file is not readable UTF-8") from None


def dispatch_workflow(args, gh):
    """Preview (default) or perform a workflow_dispatch of WORKFLOW on --ref with the inputs resolved
    from that ref's copy of the workflow file."""
    workflow, ref = workflow_file(args.workflow), branch_name(args.ref, "--ref")
    given = dispatch_inputs(args.input)
    content = workflow_at(gh, workflow, ref)
    spec = workflow_dispatch_spec(content)
    if spec is None:
        raise Failure("The workflow at that ref has no workflow_dispatch trigger")
    resolved = resolve_inputs(spec, given)
    macos = re.search(r"macos", "\n".join(strip_comment(line) for line in content.splitlines()),
                      flags=re.IGNORECASE) is not None
    summary = {"workflow": workflow, "ref": ref, "inputs": resolved, "mentionsMacos": macos}
    if not args.apply:
        return {"preview": True, "operation": "dispatch", **summary}
    result, _ = gh.call("POST", "/repos/" + gh.repo + "/actions/workflows/" + workflow + "/dispatches",
                        {"ref": ref, "inputs": given, "return_run_details": True})
    if not isinstance(result, dict):
        raise WriteOutcomeUnknown()
    run_id = int_or_none(result.get("workflow_run_id"))
    return {"dispatched": True, **summary, "runId": run_id,
            "url": text_or_none(result.get("html_url")) or text_or_none(result.get("run_url"))}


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
        if getattr(args, "wait", False):
            return wait_checks(gh, sha, args.timeout_minutes)
        return commit_checks(gh, sha)
    if args.command == "protection":
        if args.branch is not None:
            branch_name(args.branch, "branch")
        info = identity(gh)
        branch = args.branch or info.get("default_branch")
        if not isinstance(branch, str) or not branch:
            raise Failure("Unexpected GitHub repository response")
        return read_protection(gh, branch)
    if args.command == "jobs":
        action_id(args.run_id)
        identity(gh)
        return list_jobs(args, gh)
    if args.command == "logs":
        # Bad IDs and a bad --out must fail before any network read.
        action_id(args.job_id)
        prepare_out(args.out)
        identity(gh)
        return save_log(args, gh)
    if args.command == "artifact":
        # Bad IDs, a bad name and a bad --out must fail before any network read.
        action_id(args.run_id)
        artifact_name(args.name)
        prepare_out(args.out)
        identity(gh)
        return save_artifact(args, gh)
    if args.command == "dispatch":
        # Bad names, refs and inputs must fail before any network read.
        workflow_file(args.workflow)
        branch_name(args.ref, "--ref")
        dispatch_inputs(args.input)
        identity(gh)
        return dispatch_workflow(args, gh)
    if args.command == "merge":
        commit_sha(args.sha)
        ignore_options(args)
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
    current = verify_kind(args, gh) if args.command in ("comment", "update") else None
    if args.command == "comment":
        return add_comment(args, gh, payload)
    if args.command == "update":
        return update_item(args, gh, payload, current)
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
    checks.add_argument("--wait", action="store_true", help="Block until no check is pending")
    checks.add_argument("--timeout-minutes", type=int, choices=range(1, 121), default=30)
    protection = sub.add_parser("protection")
    protection.add_argument("branch", nargs="?", help="Branch (default: the repository's default branch)")
    jobs = sub.add_parser("jobs")
    jobs.add_argument("run_id", type=action_id)
    logs = sub.add_parser("logs")
    logs.add_argument("job_id", type=action_id)
    logs.add_argument("--out", required=True)
    artifact = sub.add_parser("artifact")
    artifact.add_argument("run_id", type=action_id)
    artifact.add_argument("--name", required=True, type=artifact_name)
    artifact.add_argument("--out", required=True)
    artifact.add_argument("--extract", action="store_true", help="Also extract the zip safely")
    updating = sub.add_parser("update-branch")
    updating.add_argument("number", type=item_number)
    updating.add_argument("--expected-sha", required=True, type=commit_sha)
    updating.add_argument("--apply", action="store_true", help="Perform the previewed mutation")
    merging = sub.add_parser("merge")
    merging.add_argument("number", type=item_number)
    merging.add_argument("--sha", required=True, type=commit_sha)
    merging.add_argument("--timeout-minutes", type=int, choices=range(1, 121), default=60)
    merging.add_argument("--ignore-check", action="append", type=check_name,
                         help="A non-required check whose failure may be tolerated (repeatable; needs --reason)")
    merging.add_argument("--reason", type=reason_text, help="Why the named checks may fail")
    merging.add_argument("--apply", action="store_true", help="Perform the previewed mutation")
    dispatching = sub.add_parser("dispatch")
    dispatching.add_argument("workflow", type=workflow_file)
    dispatching.add_argument("--ref", required=True)
    dispatching.add_argument("--input", action="append", help="NAME=VALUE (repeatable)")
    dispatching.add_argument("--apply", action="store_true", help="Perform the previewed dispatch")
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
        # A bad --out must fail before the token is read.
        if getattr(args, "out", None) is not None:
            prepare_out(args.out)
        gh = GitHub(credential(CREDENTIAL_TARGET), repo,
                    allow_writes=getattr(args, "apply", False) is True)
        print(gh.safe(execute(args, gh, repo, allowlist)))
        return 0
    except RepoNotAllowed as exc:
        result = {"error": str(exc), "code": "repo_not_allowed"}
    except RateLimited as exc:
        result = {"error": str(exc), "code": "rate_limited", "retryAfterSeconds": exc.retry_after}
    except WaitTimeout as exc:
        print(gh.safe({"error": str(exc), "code": "wait_timeout", "pending": exc.pending}), file=sys.stderr)
        return WAIT_TIMEOUT_EXIT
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
