"""Read-only SonarCloud CLI for pull request quality gates. Public API only: no credential is read or sent."""
import argparse
import json
import re
import sys
import time
from urllib import error, parse, request

HOST = "https://sonarcloud.io"
# PantryFlow's project key, kept after the repository rename (VSCode-Environment -> PantryFlow).
DEFAULT_PROJECT = "Micha0371_VSCode-Environment"
POLL_SECONDS = 60
MAX_BYTES = 5_000_000
MAX_READ_FAILURES = 5
ISSUE_PAGE_SIZE = 100
ISSUE_PAGES = 5
ISSUE_TYPES = ("BUG", "VULNERABILITY", "CODE_SMELL")
WAIT_TIMEOUT_EXIT = 3
NUMBER = re.compile(r"[1-9][0-9]{0,9}", flags=re.ASCII)
SHA = re.compile(r"[0-9a-f]{40}", flags=re.ASCII)
PROJECT = re.compile(r"[A-Za-z0-9_.:-]{1,400}", flags=re.ASCII)


class Failure(Exception):
    """Only fixed, safe messages belong in this exception."""


class TransientFailure(Failure):
    """A read failed in a way that may succeed on retry (network, TLS, timeout)."""


class WaitTimeout(Failure):
    def __init__(self, message, analysed):
        super().__init__(message)
        self.analysed = analysed


class SafeParser(argparse.ArgumentParser):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **{**kwargs, "allow_abbrev": False})

    def error(self, message):
        # argparse's default errors echo the refused value.
        raise Failure("Invalid command-line arguments; use --help")


def pr_number(value):
    if not isinstance(value, str) or not NUMBER.fullmatch(value):
        raise Failure("Pull request must be a positive integer")
    return value


def commit_sha(value):
    if not isinstance(value, str) or not SHA.fullmatch(value):
        raise Failure("Commit must be a full 40-character lowercase SHA")
    return value


def project_key(value):
    if not isinstance(value, str) or not PROJECT.fullmatch(value):
        raise Failure("Project key must be letters, digits, '_', '.', ':' or '-'")
    return value


def issue_types(value):
    names = []
    for part in value.split(",") if isinstance(value, str) else [None]:
        name = part.strip().upper() if isinstance(part, str) else ""
        if name not in ISSUE_TYPES:
            raise Failure("--types takes a comma-separated list of " + ", ".join(ISSUE_TYPES))
        if name not in names:
            names.append(name)
    return names


def types_argument(value):
    return ",".join(issue_types(value))


class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class HTTP:
    def __init__(self):
        # No environment proxies, no redirects: every request goes to HOST and nowhere else.
        self.opener = request.build_opener(request.ProxyHandler({}), NoRedirect())

    def get(self, path, params):
        url = HOST + path + "?" + parse.urlencode(params)
        req = request.Request(url, headers={"Accept": "application/json", "User-Agent": "PantryFlow-SonarCloud/1"},
                              method="GET")
        try:
            with self.opener.open(req, timeout=25) as response:
                payload = response.read(MAX_BYTES + 1)
        except error.HTTPError as exc:
            status = exc.code
            exc.close()
            if status == 404:
                raise Failure("SonarCloud has no such project or pull request (HTTP 404)") from None
            if status == 429:
                raise Failure("SonarCloud rate limit reached; retry later (HTTP 429)") from None
            if status >= 500:
                raise TransientFailure("SonarCloud is unavailable (HTTP " + str(status) + ")") from None
            raise Failure("SonarCloud rejected the request (HTTP " + str(status) + ")") from None
        except (error.URLError, TimeoutError, OSError):
            raise TransientFailure("SonarCloud request failed; check network and TLS") from None
        if len(payload) > MAX_BYTES:
            raise Failure("SonarCloud response exceeded the size limit")
        try:
            result = json.loads(payload)
        except (ValueError, RecursionError):
            raise Failure("SonarCloud answered with something other than JSON") from None
        if not isinstance(result, dict):
            raise Failure("Unexpected SonarCloud response")
        return result


def text(value):
    return value if isinstance(value, str) else None


def integer(value):
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def find_pull(http, project, number):
    """The pull request's last analysis from api/project_pull_requests/list, or None when SonarCloud has none."""
    result = http.get("/api/project_pull_requests/list", {"project": project})
    pulls = result.get("pullRequests")
    if not isinstance(pulls, list):
        raise Failure("Unexpected SonarCloud pull request list")
    matches = [p for p in pulls if isinstance(p, dict) and p.get("key") == number]
    if not matches:
        return None
    if len(matches) > 1:
        raise Failure("SonarCloud listed the pull request twice; inspect it in SonarCloud")
    item = matches[0]
    commit = item.get("commit") if isinstance(item.get("commit"), dict) else {}
    status = item.get("status") if isinstance(item.get("status"), dict) else {}
    sha = commit.get("sha")
    return {"pr": int(number), "project": project, "title": text(item.get("title")),
            "branch": text(item.get("branch")), "base": text(item.get("base")),
            "analysedCommit": sha if isinstance(sha, str) and SHA.fullmatch(sha) else None,
            "analysisDate": text(item.get("analysisDate")),
            "qualityGateStatus": text(status.get("qualityGateStatus")),
            "bugs": integer(status.get("bugs")), "vulnerabilities": integer(status.get("vulnerabilities")),
            "codeSmells": integer(status.get("codeSmells"))}


def gate(http, project, number):
    result = http.get("/api/qualitygates/project_status", {"projectKey": project, "pullRequest": number})
    status = result.get("projectStatus")
    if not isinstance(status, dict) or not isinstance(status.get("conditions", []), list):
        raise Failure("Unexpected SonarCloud quality gate response")
    return {"gate": text(status.get("status")),
            "conditions": [{"status": text(c.get("status")), "metric": text(c.get("metricKey")),
                            "comparator": text(c.get("comparator")), "threshold": text(c.get("errorThreshold")),
                            "actual": text(c.get("actualValue"))}
                           for c in status.get("conditions", []) if isinstance(c, dict)]}


def pull_report(http, project, number):
    pull = find_pull(http, project, number)
    if pull is None:
        raise Failure("SonarCloud has no analysis of that pull request")
    return {**pull, **gate(http, project, number)}


def list_issues(http, project, number, types):
    """Open issues of the given types on the pull request, up to ISSUE_PAGES pages.

    The analysed commit is reported with them: an empty list from an analysis of an older commit
    says nothing about the head.
    """
    pull = find_pull(http, project, number)
    if pull is None:
        raise Failure("SonarCloud has no analysis of that pull request")
    issues, total = [], None
    for page in range(1, ISSUE_PAGES + 1):
        result = http.get("/api/issues/search", {"componentKeys": project, "pullRequest": number,
                                                 "types": ",".join(types), "resolved": "false",
                                                 "ps": str(ISSUE_PAGE_SIZE), "p": str(page)})
        batch = result.get("issues")
        paging = result.get("paging") if isinstance(result.get("paging"), dict) else {}
        total = integer(paging.get("total"))
        if total is None:
            total = integer(result.get("total"))
        if not isinstance(batch, list) or total is None:
            raise Failure("Unexpected SonarCloud issue response")
        issues.extend(i for i in batch if isinstance(i, dict))
        if not batch or len(issues) >= total:
            break
    return {"pr": int(number), "project": project, "analysedCommit": pull["analysedCommit"],
            "analysisDate": pull["analysisDate"], "types": types, "total": total,
            "truncated": total > len(issues),
            "issues": [{"key": text(i.get("key")), "type": text(i.get("type")), "severity": text(i.get("severity")),
                        "rule": text(i.get("rule")), "component": text(i.get("component")),
                        "line": integer(i.get("line")), "message": text(i.get("message"))} for i in issues]}


def progress(message, **fields):
    print(json.dumps({"progress": message, **fields}), file=sys.stderr)


def wait_for(http, project, number, sha, minutes):
    """Poll until SonarCloud's last analysis of the pull request is commit sha; WaitTimeout after minutes."""
    deadline = time.monotonic() + minutes * 60
    analysed, failures = None, 0
    while True:
        try:
            pull = find_pull(http, project, number)
            failures = 0
            analysed = pull["analysedCommit"] if pull else None
            if analysed == sha:
                return {**pull, **gate(http, project, number), "waited": True}
            progress("waiting for the analysis", pr=int(number), want=sha[:7],
                     analysed=analysed[:7] if analysed else None)
        except TransientFailure:
            failures += 1
            if failures >= MAX_READ_FAILURES:
                raise
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise WaitTimeout("Timed out after " + str(minutes) + " minutes; SonarCloud has not analysed "
                              + sha[:7], analysed)
        time.sleep(min(POLL_SECONDS, remaining))


def execute(args, http):
    project = project_key(args.project)
    number = pr_number(args.pr)
    if args.command == "pr":
        return pull_report(http, project, number)
    if args.command == "issues":
        return list_issues(http, project, number, issue_types(args.types))
    return wait_for(http, project, number, commit_sha(args.sha), args.timeout_minutes)


def parser():
    p = SafeParser(description=__doc__)
    sub = p.add_subparsers(dest="command", required=True)
    report = sub.add_parser("pr", help="Quality gate, conditions, analysed commit and analysis time")
    report.add_argument("pr", type=pr_number)
    issues = sub.add_parser("issues", help="Open issues of a pull request")
    issues.add_argument("--pr", required=True, type=pr_number)
    issues.add_argument("--types", default="BUG,VULNERABILITY", type=types_argument)
    waiting = sub.add_parser("wait", help="Wait until the pull request's analysed commit is --sha")
    waiting.add_argument("--pr", required=True, type=pr_number)
    waiting.add_argument("--sha", required=True, type=commit_sha)
    waiting.add_argument("--timeout-minutes", type=int, choices=range(1, 121), default=45)
    for command in sub.choices.values():
        command.add_argument("--project", default=DEFAULT_PROJECT, type=project_key)
    return p


def main(argv=None, http=None):
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    try:
        args = parser().parse_args(argv)
        print(json.dumps(execute(args, http or HTTP())))
        return 0
    except WaitTimeout as exc:
        print(json.dumps({"error": str(exc), "code": "wait_timeout", "analysedCommit": exc.analysed}),
              file=sys.stderr)
        return WAIT_TIMEOUT_EXIT
    except Failure as exc:
        result = {"error": str(exc)}
    except Exception:
        result = {"error": "Unexpected SonarCloud CLI failure"}
    print(json.dumps(result), file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
