import io
import json
from pathlib import Path
import tempfile
import time
import unittest
from contextlib import redirect_stderr, redirect_stdout
from unittest.mock import patch
from urllib import error

import github
from test_github import IDENTITY, REPO, SECRETS, TOKEN, FakeHTTP, args, client, issue, pull


class SafetyTests(unittest.TestCase):
    def test_abbreviated_apply_is_not_authorization(self):
        commands = [["comment", "1", "--input", "fixture.local.json"],
                    ["update", "1", "--input", "fixture.local.json"],
                    ["create", "--kind", "issue", "--input", "fixture.local.json"],
                    ["update-branch", "1", "--expected-sha", "a" * 40],
                    ["merge", "1", "--sha", "a" * 40]]
        for command in commands:
            for flag in ("--a", "--app", "--apply=true"):
                parser = github.parser()
                with self.subTest(command=command[0], flag=flag), self.assertRaises(github.Failure):
                    parser.parse_args([*command, flag])
            self.assertFalse(github.parser().parse_args(command).apply)
            self.assertTrue(github.parser().parse_args([*command, "--apply"]).apply)

    def test_merge_timeout_is_bounded(self):
        command = ["merge", "1", "--sha", "a" * 40]
        self.assertEqual(github.parser().parse_args(command).timeout_minutes, 60)
        for value in ("1", "120"):
            self.assertEqual(github.parser().parse_args([*command, "--timeout-minutes", value]).timeout_minutes,
                             int(value))
        for value in ("0", "121", "x"):
            with self.subTest(value=value), self.assertRaises(github.Failure):
                github.parser().parse_args([*command, "--timeout-minutes", value])

    def test_invalid_arguments_do_not_echo_secrets_or_read_credentials(self):
        output, errors = io.StringIO(), io.StringIO()
        with patch.object(github.sys, "argv", ["github.py", "check", "--token", TOKEN]), \
                patch.object(github, "credential") as read, redirect_stdout(output), redirect_stderr(errors):
            self.assertEqual(github.main(), 1)
        read.assert_not_called()
        self.assertNotIn(TOKEN, errors.getvalue())
        self.assertNotIn("Traceback", errors.getvalue())

    def test_transport_denies_mutations_without_explicit_boolean_authorization(self):
        for enabled in (False, None, 1, "true"):
            http = FakeHTTP([])
            api = github.GitHub(TOKEN, REPO, http=http, allow_writes=enabled)
            for method in ("POST", "PUT", "PATCH", "DELETE"):
                with self.subTest(enabled=enabled, method=method), self.assertRaises(github.Failure):
                    api.call(method, "/repos/" + REPO + "/issues", {})
            self.assertEqual(http.calls, [])
        api, http = client([(200, {}, {"full_name": REPO})], allow_writes=False)
        api.call("GET", "/repos/" + REPO)
        self.assertEqual(len(http.calls), 1)

    def test_previews_send_no_mutations_and_invalid_inputs_stop_before_one(self):
        with tempfile.TemporaryDirectory() as directory, \
                patch.object(github, "INPUT_DIR", Path(directory).resolve()):
            file = Path(directory) / "fixture.local.json"
            previews = [
                ("create", {"kind": "issue", "input": str(file), "apply": False},
                 [(201, {}, {"number": 1})]),
                ("update", {"kind": "issue", "number": "1", "input": str(file), "apply": False},
                 [(200, {}, issue(1))]),
                ("comment", {"kind": "pr", "number": "1", "input": str(file), "apply": False},
                 [(200, {}, pull())]),
            ]
            for command, kwargs, extra in previews:
                file.write_text(json.dumps({"title": "Fixture", "body": "Text", "labels": ["p1"]}
                                           if command in ("create", "update") else {"body": "Text"}), encoding="utf-8")
                api, http = client([IDENTITY, *extra])
                result = github.execute(args(command, **kwargs), api, REPO)
                self.assertTrue(result["preview"])
                self.assertTrue(all(call[0] == "GET" for call in http.calls), command)
            for command, kwargs, extra in previews:
                file.write_text(json.dumps({"title": "Fixture", "body": "Text", "labels": ["p1"],
                                            "unexpected": True}), encoding="utf-8")
                api, http = client([IDENTITY, *extra])
                with self.subTest(command=command), self.assertRaises(github.Failure):
                    github.execute(args(command, **kwargs), api, REPO)
                self.assertTrue(all(call[0] == "GET" for call in http.calls), command)
            api, http = client([IDENTITY, (200, {}, pull(1)), (200, {}, {"behind_by": 3})])
            result = github.execute(args("update-branch", number="1", expected_sha="a" * 40, apply=False),
                                    api, REPO)
            self.assertTrue(result["preview"])
            self.assertTrue(all(call[0] == "GET" for call in http.calls))
            file.write_text(json.dumps({"body": "Text"}), encoding="utf-8")
            api, http = client([IDENTITY])
            with self.assertRaises(github.Failure):
                github.execute(args("comment", kind="pr", number="0", input=str(file), apply=False), api, REPO)
            self.assertTrue(all(call[0] == "GET" for call in http.calls))

    def test_unknown_write_outcomes_are_not_reported_as_safe_to_retry(self):
        for status in (500, 502, 503):
            api, http = client([(status, {}, {})])
            with self.subTest(status=status), self.assertRaises(github.WriteOutcomeUnknown):
                api.call("POST", "/repos/" + REPO + "/issues", {"title": "x"})
            self.assertEqual(len(http.calls), 1)
        api, http = client([RuntimeError(TOKEN)])
        with self.assertRaises(github.WriteOutcomeUnknown):
            api.call("PATCH", "/repos/" + REPO + "/issues/1", {"title": "x"})
        self.assertEqual(len(http.calls), 1)

    def test_rate_limit_headers_are_sanitized_and_not_automatically_retried(self):
        for header, expected in [("45", 45), (TOKEN, None), ("999999999", None), ("١٢", None), ("１２", None)]:
            api = github.HTTP()
            failure = error.HTTPError(github.API, 429, "rate limited", {"Retry-After": header},
                                      io.BytesIO(TOKEN.encode()))
            with patch.object(api.opener, "open", side_effect=failure) as call:
                with self.assertRaises(github.RateLimited) as caught:
                    api.call("POST", github.API, "secret", {})
                self.assertEqual(caught.exception.retry_after, expected)
                self.assertNotIn(TOKEN, str(caught.exception))
                self.assertEqual(call.call_count, 1)
        failure = error.HTTPError(github.API, 403, "limited", {"X-RateLimit-Remaining": "0",
                                                              "X-RateLimit-Reset": "1100"}, io.BytesIO(b""))
        api = github.HTTP()
        with patch.object(github.time, "time", return_value=1000), \
                patch.object(api.opener, "open", side_effect=failure):
            with self.assertRaises(github.RateLimited) as caught:
                api.call("GET", github.API)
            self.assertEqual(caught.exception.retry_after, 100)

    def test_main_never_prints_tracebacks_or_unexpected_secret_exceptions(self):
        out, err = io.StringIO(), io.StringIO()
        with patch.object(github.sys, "argv", ["github.py", "check"]), \
                patch.object(github, "credential", side_effect=RuntimeError(TOKEN)), \
                redirect_stdout(out), redirect_stderr(err):
            self.assertEqual(github.main(), 1)
        self.assertNotIn(TOKEN, err.getvalue())
        self.assertNotIn("Traceback", err.getvalue())
        self.assertEqual(out.getvalue(), "")


if __name__ == "__main__":
    unittest.main()
