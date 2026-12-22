"""KAN-328 (TOOL-16): fixture tests for the read-only SonarCloud CLI."""
from contextlib import redirect_stderr, redirect_stdout
import io
import json
import unittest
from unittest.mock import patch
from urllib import error

import sonarcloud

PROJECT = sonarcloud.DEFAULT_PROJECT
SHA = "e" * 40
OLD = "d" * 40


def pull(key="329", sha=SHA, gate="OK"):
    return {"key": key, "title": "ci: x", "branch": "topic", "base": "main",
            "status": {"qualityGateStatus": gate, "bugs": 0, "vulnerabilities": 1, "codeSmells": 2},
            "analysisDate": "2026-12-22T08:16:18+0000", "commit": {"sha": sha, "message": "m"}}


def listing(*pulls):
    return {"pullRequests": list(pulls)}


GATE = {"projectStatus": {"status": "ERROR", "conditions": [
    {"status": "ERROR", "metricKey": "new_reliability_rating", "comparator": "GT", "errorThreshold": "1",
     "actualValue": "3"},
    {"status": "OK", "metricKey": "new_duplicated_lines_density", "comparator": "GT", "errorThreshold": "3",
     "actualValue": "0.0"}]}}


class FakeHTTP:
    """Answers by path; the last answer of a path repeats. Records (path, params)."""

    def __init__(self, routes):
        self.routes = {path: list(answers) for path, answers in routes.items()}
        self.calls = []

    def get(self, path, params):
        self.calls.append((path, dict(params)))
        answers = self.routes[path]
        answer = answers.pop(0) if len(answers) > 1 else answers[0]
        if isinstance(answer, Exception):
            raise answer
        return answer


class FakeClock:
    def __enter__(self):
        self.now, self.sleeps = 0.0, []
        self.patches = [patch.object(sonarcloud.time, "monotonic", side_effect=lambda: self.now),
                        patch.object(sonarcloud.time, "sleep", side_effect=self.sleep)]
        for item in self.patches:
            item.start()
        return self

    def __exit__(self, *exc):
        for item in self.patches:
            item.stop()

    def sleep(self, seconds):
        self.sleeps.append(seconds)
        self.now += seconds


def run_main(argv, http):
    out, err = io.StringIO(), io.StringIO()
    with redirect_stdout(out), redirect_stderr(err):
        code = sonarcloud.main(argv, http)
    return code, out.getvalue(), err.getvalue()


class PullTests(unittest.TestCase):
    def test_pr_reports_gate_conditions_commit_and_time(self):
        http = FakeHTTP({"/api/project_pull_requests/list": [listing(pull("328", OLD), pull())],
                         "/api/qualitygates/project_status": [GATE]})
        code, out, _ = run_main(["pr", "329"], http)
        self.assertEqual(code, 0)
        result = json.loads(out)
        self.assertEqual(result["analysedCommit"], SHA)
        self.assertEqual(result["analysisDate"], "2026-12-22T08:16:18+0000")
        self.assertEqual(result["gate"], "ERROR")
        self.assertEqual(result["conditions"][0], {"status": "ERROR", "metric": "new_reliability_rating",
                                                   "comparator": "GT", "threshold": "1", "actual": "3"})
        self.assertEqual((result["bugs"], result["vulnerabilities"], result["codeSmells"]), (0, 1, 2))
        self.assertEqual(http.calls, [("/api/project_pull_requests/list", {"project": PROJECT}),
                                      ("/api/qualitygates/project_status",
                                       {"projectKey": PROJECT, "pullRequest": "329"})])

    def test_unknown_pull_request_fails_with_a_fixed_message(self):
        http = FakeHTTP({"/api/project_pull_requests/list": [listing(pull("1"))]})
        code, out, err = run_main(["pr", "329"], http)
        self.assertEqual(code, 1)
        self.assertEqual(out, "")
        self.assertEqual(json.loads(err), {"error": "SonarCloud has no analysis of that pull request"})

    def test_malformed_commit_is_reported_as_null(self):
        http = FakeHTTP({"/api/project_pull_requests/list": [listing(pull(sha="ABC"))],
                         "/api/qualitygates/project_status": [GATE]})
        _, out, _ = run_main(["pr", "329"], http)
        self.assertIsNone(json.loads(out)["analysedCommit"])

    def test_unexpected_shapes_fail(self):
        for routes in ({"/api/project_pull_requests/list": [{"pullRequests": "x"}]},
                       {"/api/project_pull_requests/list": [listing(pull(), pull())]},
                       {"/api/project_pull_requests/list": [listing(pull())],
                        "/api/qualitygates/project_status": [{"projectStatus": None}]}):
            with self.subTest(routes=list(routes)):
                code, _, err = run_main(["pr", "329"], FakeHTTP(routes))
                self.assertEqual(code, 1)
                self.assertIn("SonarCloud", json.loads(err)["error"])

    def test_project_override_and_validation(self):
        http = FakeHTTP({"/api/project_pull_requests/list": [listing(pull())],
                         "/api/qualitygates/project_status": [GATE]})
        run_main(["pr", "329", "--project", "Other_Key"], http)
        self.assertEqual(http.calls[0][1], {"project": "Other_Key"})
        for argv in (["pr", "329", "--project", "a b"], ["pr", "0"], ["pr", "x"], ["pr", "329", "--proj", "x"]):
            http = FakeHTTP({})
            with self.subTest(argv=argv):
                code, _, err = run_main(argv, http)
                self.assertEqual(code, 1)
                self.assertEqual(http.calls, [])
                self.assertNotIn("a b", err)


class IssueTests(unittest.TestCase):
    def issue(self, n):
        return {"key": "K" + str(n), "type": "BUG", "severity": "MAJOR", "rule": "python:S1", "component": "c",
                "line": n, "message": "m" + str(n), "author": "ignored"}

    def http(self, *answers):
        return FakeHTTP({"/api/project_pull_requests/list": [listing(pull("1", OLD), pull())],
                         "/api/issues/search": list(answers)})

    def search_calls(self, http):
        return [c for c in http.calls if c[0] == "/api/issues/search"]

    def test_issues_default_types_and_view(self):
        http = FakeHTTP({"/api/project_pull_requests/list": [listing(pull())],
                         "/api/issues/search": [{"total": 1, "paging": {"total": 1}, "issues": [self.issue(7)]}]})
        code, out, _ = run_main(["issues", "--pr", "329"], http)
        self.assertEqual(code, 0)
        result = json.loads(out)
        self.assertEqual(result["types"], ["BUG", "VULNERABILITY"])
        self.assertEqual(result["issues"], [{"key": "K7", "type": "BUG", "severity": "MAJOR", "rule": "python:S1",
                                             "component": "c", "line": 7, "message": "m7"}])
        self.assertFalse(result["truncated"])
        self.assertEqual(result["analysedCommit"], SHA)
        self.assertEqual(result["analysisDate"], "2026-12-22T08:16:18+0000")
        self.assertEqual(http.calls[1][1], {"componentKeys": PROJECT, "pullRequest": "329",
                                            "types": "BUG,VULNERABILITY", "resolved": "false",
                                            "ps": "100", "p": "1"})

    def test_types_are_normalised_and_validated_before_any_request(self):
        http = self.http({"paging": {"total": 0}, "issues": []})
        run_main(["issues", "--pr", "1", "--types", "vulnerability, bug,BUG"], http)
        self.assertEqual(self.search_calls(http)[0][1]["types"], "VULNERABILITY,BUG")
        for value in ("SECURITY_HOTSPOT", "", "BUG,", "BUG;x"):
            http = FakeHTTP({})
            with self.subTest(value=value):
                code, _, err = run_main(["issues", "--pr", "1", "--types", value], http)
                self.assertEqual(code, 1)
                self.assertEqual(http.calls, [])
                self.assertIn("--types", json.loads(err)["error"])

    def test_pages_are_followed_and_truncation_is_reported(self):
        size = sonarcloud.ISSUE_PAGE_SIZE
        page = {"paging": {"total": size + 5}, "issues": [self.issue(n) for n in range(size)]}
        rest = {"paging": {"total": size + 5}, "issues": [self.issue(n) for n in range(5)]}
        http = self.http(page, rest)
        result = json.loads(run_main(["issues", "--pr", "1"], http)[1])
        self.assertEqual(len(result["issues"]), size + 5)
        self.assertFalse(result["truncated"])
        self.assertEqual([c[1]["p"] for c in self.search_calls(http)], ["1", "2"])
        huge = {"paging": {"total": 10_000}, "issues": [self.issue(n) for n in range(size)]}
        http = self.http(huge)
        result = json.loads(run_main(["issues", "--pr", "1"], http)[1])
        self.assertTrue(result["truncated"])
        self.assertEqual(len(self.search_calls(http)), sonarcloud.ISSUE_PAGES)

    def test_missing_total_fails(self):
        code, _, err = run_main(["issues", "--pr", "1"], self.http({"issues": []}))
        self.assertEqual(code, 1)
        self.assertEqual(json.loads(err), {"error": "Unexpected SonarCloud issue response"})

    def test_issues_without_an_analysis_fail_instead_of_reporting_none(self):
        http = FakeHTTP({"/api/project_pull_requests/list": [listing(pull("1"))]})
        code, out, err = run_main(["issues", "--pr", "329"], http)
        self.assertEqual(code, 1)
        self.assertEqual(out, "")
        self.assertEqual(json.loads(err), {"error": "SonarCloud has no analysis of that pull request"})
        self.assertEqual([c[0] for c in http.calls], ["/api/project_pull_requests/list"])


class WaitTests(unittest.TestCase):
    def test_wait_returns_once_the_analysed_commit_matches(self):
        http = FakeHTTP({"/api/project_pull_requests/list": [listing(pull(sha=OLD)), listing(),
                                                             listing(pull(sha=SHA))],
                         "/api/qualitygates/project_status": [GATE]})
        with FakeClock() as clock:
            code, out, err = run_main(["wait", "--pr", "329", "--sha", SHA], http)
        self.assertEqual(code, 0)
        result = json.loads(out)
        self.assertTrue(result["waited"])
        self.assertEqual(result["gate"], "ERROR")
        self.assertEqual(clock.sleeps, [sonarcloud.POLL_SECONDS] * 2)
        self.assertIn('"analysed": "ddddddd"', err)
        self.assertIn('"analysed": null', err)

    def test_a_one_minute_wait_reads_again_at_the_deadline(self):
        http = FakeHTTP({"/api/project_pull_requests/list": [listing(pull(sha=OLD)), listing(pull())],
                         "/api/qualitygates/project_status": [GATE]})
        with FakeClock() as clock:
            code, _, _ = run_main(["wait", "--pr", "329", "--sha", SHA, "--timeout-minutes", "1"], http)
        self.assertEqual(code, 0)
        self.assertEqual(clock.sleeps, [sonarcloud.POLL_SECONDS])

    def test_wait_timeout_exits_3_with_the_analysed_commit(self):
        http = FakeHTTP({"/api/project_pull_requests/list": [listing(pull(sha=OLD))]})
        with FakeClock() as clock:
            code, out, err = run_main(["wait", "--pr", "329", "--sha", SHA, "--timeout-minutes", "2"], http)
        self.assertEqual(code, sonarcloud.WAIT_TIMEOUT_EXIT)
        self.assertEqual(code, 3)
        self.assertEqual(out, "")
        report = json.loads(err.strip().splitlines()[-1])
        self.assertEqual(report["code"], "wait_timeout")
        self.assertEqual(report["analysedCommit"], OLD)
        self.assertEqual(sum(clock.sleeps), 2 * sonarcloud.POLL_SECONDS)

    def test_transient_failures_are_retried_then_raised(self):
        flaky = sonarcloud.TransientFailure("SonarCloud request failed; check network and TLS")
        http = FakeHTTP({"/api/project_pull_requests/list": [flaky, listing(pull())],
                         "/api/qualitygates/project_status": [GATE]})
        with FakeClock():
            self.assertEqual(run_main(["wait", "--pr", "329", "--sha", SHA], http)[0], 0)
        http = FakeHTTP({"/api/project_pull_requests/list": [flaky]})
        with FakeClock():
            code, _, err = run_main(["wait", "--pr", "329", "--sha", SHA], http)
        self.assertEqual(code, 1)
        self.assertEqual(len(http.calls), sonarcloud.MAX_READ_FAILURES)

    def test_sha_is_validated_before_any_request(self):
        for value in ("E" * 40, "e" * 39, "x"):
            http = FakeHTTP({})
            with self.subTest(value=value):
                self.assertEqual(run_main(["wait", "--pr", "1", "--sha", value], http)[0], 1)
                self.assertEqual(http.calls, [])


class Response:
    def __init__(self, body):
        self.body = body

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def read(self, limit):
        return self.body[:limit]


class TransportTests(unittest.TestCase):
    def opened(self, outcome):
        http = sonarcloud.HTTP()
        seen = []

        def fake_open(req, timeout):
            seen.append(req)
            if isinstance(outcome, Exception):
                raise outcome
            return Response(outcome)

        with patch.object(http.opener, "open", side_effect=fake_open):
            try:
                return http.get("/api/x", {"a": "b c"}), seen
            except sonarcloud.Failure as exc:
                return exc, seen

    def test_requests_go_to_the_fixed_host_without_credentials(self):
        result, seen = self.opened(b'{"ok": true}')
        self.assertEqual(result, {"ok": True})
        self.assertEqual(seen[0].full_url, "https://sonarcloud.io/api/x?a=b+c")
        self.assertNotIn("Authorization", seen[0].headers)
        self.assertEqual({k.lower() for k in seen[0].headers}, {"accept", "user-agent"})

    def test_http_errors_map_to_fixed_messages(self):
        for status, kind, words in ((404, sonarcloud.Failure, "HTTP 404"), (429, sonarcloud.Failure, "rate limit"),
                                    (503, sonarcloud.TransientFailure, "HTTP 503"),
                                    (400, sonarcloud.Failure, "HTTP 400")):
            exc = error.HTTPError("https://sonarcloud.io/x", status, "secret body", {}, io.BytesIO(b"secret"))
            with self.subTest(status=status):
                result, _ = self.opened(exc)
                self.assertIsInstance(result, kind)
                self.assertIn(words, str(result))
                self.assertNotIn("secret", str(result))

    def test_network_errors_are_transient(self):
        result, _ = self.opened(error.URLError("boom"))
        self.assertIsInstance(result, sonarcloud.TransientFailure)

    def test_size_limit_and_non_json(self):
        with patch.object(sonarcloud, "MAX_BYTES", 10):
            result, _ = self.opened(b'{"a": "' + b"x" * 20 + b'"}')
        self.assertIn("size limit", str(result))
        for body in (b"<html>", b"[1]"):
            with self.subTest(body=body):
                result, _ = self.opened(body)
                self.assertIsInstance(result, sonarcloud.Failure)

    def test_redirects_are_not_followed(self):
        handler = sonarcloud.NoRedirect()
        self.assertIsNone(handler.redirect_request(None, None, 302, "Found", {}, "https://evil.test/"))


if __name__ == "__main__":
    unittest.main()
