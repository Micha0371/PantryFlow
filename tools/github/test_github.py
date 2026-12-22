import argparse
from contextlib import redirect_stderr, redirect_stdout
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from urllib import error, request

import github

# Inputs must live under github.INPUT_DIR (tools/github); fixtures write to the temp directory.
_inputs = patch.object(github, "INPUT_DIR", Path(tempfile.gettempdir()).resolve())


def setUpModule():
    _inputs.start()


def tearDownModule():
    _inputs.stop()


TOKEN = "fixture-secret-token-with-special+characters"
REPO = "Micha0371/PantryFlow"
SECRETS = {"token": TOKEN, "repo": REPO}

IDENTITY = (200, {}, {"full_name": REPO, "default_branch": "main", "private": True,
                      "archived": False, "secret": "hidden",
                      "permissions": {"admin": False, "maintain": False, "push": True,
                                      "triage": False, "pull": True}})

LINK = '<https://api.github.com/repos/' + REPO + '/pulls?page=2>; rel="next"'


class FakeHTTP:
    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = []

    def call(self, method, url, auth=None, body=None):
        self.calls.append((method, url, auth, body))
        response = self.responses.pop(0)
        if isinstance(response, Exception):
            raise response
        return response


def client(responses, allow_writes=True):
    transport = FakeHTTP(responses)
    api = github.GitHub(TOKEN, REPO, http=transport, allow_writes=allow_writes)
    return api, transport


def args(command, **kwargs):
    return argparse.Namespace(command=command, **kwargs)


def pull(number=1, title="A pull request"):
    return {"number": number, "title": title, "state": "open", "html_url": "https://github.com/" + REPO + "/pull/" + str(number),
            "user": {"login": "Micha0371"}, "labels": [{"name": "p2"}], "body": "Body",
            "created_at": "2026-12-05T00:00:00Z", "updated_at": "2026-12-05T00:00:00Z",
            "draft": False, "merged_at": None, "head": {"ref": "topic", "sha": "a" * 40},
            "base": {"ref": "main", "sha": "b" * 40}}


def issue(number=2, title="An issue", pull_request=False):
    value = {"number": number, "title": title, "state": "open",
             "html_url": "https://github.com/" + REPO + "/issues/" + str(number),
             "user": {"login": "Micha0371"}, "labels": [], "body": None,
             "created_at": "2026-12-05T00:00:00Z", "updated_at": "2026-12-05T00:00:00Z"}
    if pull_request:
        value["pull_request"] = {"url": "https://api.github.com/repos/" + REPO + "/pulls/" + str(number)}
    return value


class IntegrationTests(unittest.TestCase):
    def test_credential_refuses_unapproved_target_before_access(self):
        with self.assertRaises(github.Failure):
            github.credential("OTHER/SECRET")

    def test_credential_value_accepts_raw_and_utf16_tokens_and_rejects_junk(self):
        token = "ghp_" + "a" * 36
        for raw in (token.encode("ascii"), token.encode("utf-16-le") + b"\0\0",
                    b"\xef\xbb\xbf" + token.encode("ascii")):
            with self.subTest(raw_len=len(raw)):
                self.assertEqual(github.credential_value(raw), token)
        for raw in (b"", token.encode("utf-16-le")[:-1], ("ghp_" + "a" * 10).encode(),
                    b'{"access_token":"' + token.encode() + b'"}',
                    ("ghp_" + "a" * 36 + "\n").encode("ascii")):
            with self.subTest(raw_len=len(raw)), self.assertRaises(github.Failure):
                github.credential_value(raw)

    def test_repo_slug_rejects_external_or_ambiguous_values(self):
        for value in ["", "a", "a/b/c", "a/..", "a/.", "-a/b", "a b/c", "https://github.com/a/b",
                      "a/b?x=1", "a/b#frag", "a/ b", "/b", "a/"]:
            with self.subTest(value=value), self.assertRaises(github.Failure):
                github.repo_slug(value)
        self.assertEqual(github.repo_slug(REPO), REPO)

    def test_config_is_repo_only_and_fail_closed(self):
        with tempfile.TemporaryDirectory() as directory:
            config = Path(directory) / "config.local.json"
            with patch.object(github, "CONFIG", config):
                self.assertEqual(github.config(), {})
                config.write_text(json.dumps({"repo": REPO}), encoding="utf-8")
                self.assertEqual(github.config(), {"repo": REPO})
                for invalid in ({"repo": REPO, "token": TOKEN}, {"repo": "a/b/c"}, []):
                    config.write_text(json.dumps(invalid), encoding="utf-8")
                    with self.subTest(invalid=invalid), self.assertRaises(github.Failure):
                        github.config()

    def test_redirects_never_forward_authentication(self):
        self.assertIsNone(github.NoRedirect().redirect_request(
            request.Request(github.API, headers={"Authorization": "secret"}),
            None, 302, "Found", {}, "https://evil.test"))

    def test_check_without_repo_lists_only_selected_fields(self):
        api, http = client([(200, {}, {"login": "Micha0371", "secret": TOKEN}),
                            (200, {}, [{"full_name": REPO, "secret": TOKEN}, {"full_name": "Micha0371/Other"}])])
        result = github.execute(args("check"), api, None)
        self.assertEqual(result["login"], "Micha0371")
        self.assertFalse(result["repoConfigured"])
        self.assertEqual(result["repos"], [REPO, "Micha0371/Other"])
        self.assertNotIn("secret", result)
        self.assertEqual(http.calls[0][:2], ("GET", github.API + "/user"))
        self.assertEqual(http.calls[1][:2], ("GET", github.API + "/user/repos?per_page=50&sort=updated"))

    def test_check_with_repo_verifies_identity_and_returns_permissions(self):
        api, http = client([(200, {}, {"login": "Micha0371"}), IDENTITY])
        result = github.execute(args("check"), api, REPO)
        self.assertEqual(result["repo"], REPO)
        self.assertEqual(result["defaultBranch"], "main")
        self.assertTrue(result["permissions"]["push"])
        self.assertFalse(result["permissions"]["admin"])
        self.assertNotIn("secret", result)
        self.assertEqual(http.calls[1][:2], ("GET", github.API + "/repos/" + REPO))

    def test_identity_mismatch_stops_before_other_reads(self):
        api, http = client([(200, {}, {"full_name": "Micha0371/Other"})])
        with self.assertRaises(github.Failure):
            github.execute(args("list", kind="pr", state="open", label=None, limit=5, page=None), api, REPO)
        self.assertEqual(len(http.calls), 1)

    def test_list_is_repo_scoped_and_paginates(self):
        api, http = client([IDENTITY, (200, {"Link": LINK}, [pull()])])
        result = github.execute(args("list", kind="pr", state="open", label=None, limit=5, page=None), api, REPO)
        self.assertEqual(result["nextPage"], "2")
        self.assertFalse(result["isLast"])
        self.assertEqual(result["items"][0]["number"], 1)
        self.assertEqual(http.calls[1][1], github.API + "/repos/" + REPO + "/pulls?state=open&per_page=5&sort=updated&direction=desc")

    def test_issue_list_drops_pull_requests_and_quotes_labels(self):
        api, http = client([IDENTITY, (200, {}, [issue(2), issue(3, pull_request=True)])])
        result = github.execute(args("list", kind="issue", state="all", label='needs"review', limit=5, page="2"), api, REPO)
        self.assertEqual([item["number"] for item in result["items"]], [2])
        self.assertIn("labels=needs%22review", http.calls[1][1])
        self.assertIn("page=2", http.calls[1][1])
        api, _ = client([IDENTITY])
        with self.assertRaises(github.Failure):
            github.execute(args("list", kind="pr", state="open", label="x", limit=5, page=None), api, REPO)

    def test_get_rejects_wrong_number_and_pull_request_for_issue_kind(self):
        api, _ = client([IDENTITY, (200, {}, pull(number=9))])
        with self.assertRaises(github.Failure):
            github.execute(args("get", kind="pr", number="1"), api, REPO)
        api, _ = client([IDENTITY, (200, {}, issue(2, pull_request=True))])
        with self.assertRaises(github.Failure):
            github.execute(args("get", kind="issue", number="2"), api, REPO)

    def test_create_pr_preview_checks_both_branches_and_apply_payload(self):
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / "pr.local.json"
            file.write_text(json.dumps({"title": " Package J ", "body": "Plan", "head": "topic",
                                        "base": "main", "draft": True}), encoding="utf-8")
            api, http = client([IDENTITY, (200, {}, {"name": "topic"}), (200, {}, {"name": "main"})])
            result = github.execute(args("create", kind="pr", input=str(file), apply=False), api, REPO)
            self.assertTrue(result["preview"])
            self.assertEqual(result["fields"]["title"], "Package J")
            self.assertTrue(all(call[0] == "GET" for call in http.calls))
            api, http = client([IDENTITY, (200, {}, {"name": "topic"}), (200, {}, {"name": "main"}),
                                (201, {}, {"number": 7, "html_url": "https://github.com/" + REPO + "/pull/7"})])
            result = github.execute(args("create", kind="pr", input=str(file), apply=True), api, REPO)
            self.assertEqual(result["created"], 7)
            self.assertEqual(http.calls[-1][3]["head"], "topic")
            self.assertTrue(http.calls[-1][3]["draft"])

    def test_create_issue_apply_and_malformed_success_is_unknown(self):
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / "issue.local.json"
            file.write_text(json.dumps({"title": "Bug", "labels": ["p1"]}), encoding="utf-8")
            api, http = client([IDENTITY, (201, {}, {"number": 8, "html_url": "https://github.com/x"})])
            self.assertEqual(github.execute(args("create", kind="issue", input=str(file), apply=True), api, REPO)["created"], 8)
            self.assertEqual(http.calls[-1][3], {"title": "Bug", "body": "", "labels": ["p1"]})
            api, _ = client([IDENTITY, (201, {}, {"unexpected": TOKEN})])
            with self.assertRaises(github.WriteOutcomeUnknown):
                github.execute(args("create", kind="issue", input=str(file), apply=True), api, REPO)

    def test_update_issue_labels_and_pr_labels_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / "change.local.json"
            file.write_text(json.dumps({"labels": ["p2"]}), encoding="utf-8")
            api, http = client([IDENTITY, (200, {}, issue(2)), (200, {}, issue(2))])
            result = github.execute(args("update", kind="issue", number="2", input=str(file), apply=True), api, REPO)
            self.assertEqual(result["updated"], 2)
            self.assertEqual(http.calls[-1][3], {"labels": ["p2"]})
            api, _ = client([IDENTITY])
            with self.assertRaises(github.Failure):
                github.execute(args("update", kind="pr", number="1", input=str(file), apply=True), api, REPO)

    def test_comment_preview_apply_and_empty_body_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / "comment.local.json"
            file.write_text(json.dumps({"body": "Review note"}), encoding="utf-8")
            api, http = client([IDENTITY, (200, {}, pull())])
            result = github.execute(args("comment", kind="pr", number="1", input=str(file), apply=False), api, REPO)
            self.assertTrue(result["preview"])
            self.assertTrue(all(call[0] == "GET" for call in http.calls))
            api, http = client([IDENTITY, (200, {}, pull()), (201, {}, {"id": 99, "html_url": "https://github.com/c"})])
            result = github.execute(args("comment", kind="pr", number="1", input=str(file), apply=True), api, REPO)
            self.assertEqual(result["commentId"], 99)
            self.assertEqual(http.calls[-1][3], {"body": "Review note"})
            file.write_text(json.dumps({"body": "   "}), encoding="utf-8")
            api, _ = client([IDENTITY, (200, {}, pull())])
            with self.assertRaises(github.Failure):
                github.execute(args("comment", kind="pr", number="1", input=str(file), apply=True), api, REPO)

    def test_close_and_reopen_are_not_commands(self):
        for command in ("close", "reopen"):
            with self.subTest(command=command), self.assertRaises(github.Failure):
                github.parser().parse_args([command, "1"])

    def test_comments_follow_pages_and_report_truncation(self):
        def comment(i):
            return {"id": i, "user": {"login": "Micha0371"}, "created_at": "2026-12-05T00:00:00Z", "body": "c"}
        link = lambda n: {"Link": '<https://api.github.com/x?page=' + str(n) + '>; rel="next"'}
        api, http = client([IDENTITY, (200, link(2), [comment(i) for i in range(100)]),
                            (200, {}, [comment(i) for i in range(100, 103)])])
        result = github.execute(args("comments", kind="pr", number="1", limit=2), api, REPO)
        self.assertEqual([c["id"] for c in result["comments"]], [101, 102])
        self.assertEqual(result["count"], 103)
        self.assertIs(result["truncated"], False)
        self.assertEqual(len(http.calls), 3)
        self.assertIn("page=2", http.calls[2][1])
        pages = [(200, link(n + 2), [comment(n)]) for n in range(github.COMMENT_PAGES)]
        api, http = client([IDENTITY, *pages])
        result = github.execute(args("comments", kind="pr", number="1", limit=2), api, REPO)
        self.assertEqual(len(http.calls) - 1, github.COMMENT_PAGES)
        self.assertIs(result["truncated"], True)

    def test_runs_are_read_only_and_validate_filters(self):
        run = {"id": 5, "name": "android", "workflow": {"name": "Android"}, "workflow_id": 12,
               "path": ".github/workflows/android.yml",
               "status": "completed", "conclusion": "failure", "event": "schedule", "head_branch": "main", "head_sha": "c" * 40,
               "created_at": "2026-12-05T00:00:00Z", "updated_at": "2026-12-05T00:00:00Z",
               "html_url": "https://github.com/run"}
        api, http = client([IDENTITY, (200, {}, {"total_count": 1, "workflow_runs": [run]})])
        result = github.execute(args("runs", workflow=None, branch="main", status="failure", limit=5, page=None), api, REPO)
        self.assertEqual(result["totalCount"], 1)
        self.assertEqual(result["runs"][0]["conclusion"], "failure")
        self.assertEqual(result["runs"][0]["workflowId"], 12)
        self.assertEqual(result["runs"][0]["path"], ".github/workflows/android.yml")
        self.assertIn("branch=main", http.calls[1][1])
        self.assertEqual(len([call for call in http.calls if call[0] != "GET"]), 0)
        api, _ = client([IDENTITY])
        for value in ("../evil", "a/b", ""):
            with self.subTest(value=value), self.assertRaises(github.Failure):
                github.execute(args("runs", workflow=value, branch=None, status=None, limit=5, page=None), api, REPO)
        api, _ = client([IDENTITY])
        with self.assertRaises(github.Failure):
            github.execute(args("runs", workflow=None, branch="bad branch", status=None, limit=5, page=None), api, REPO)

    def test_runs_next_page_read_once(self):
        api, _ = client([IDENTITY, (200, {}, {"total_count": 0, "workflow_runs": []})])
        with patch.object(github, "next_page", wraps=github.next_page) as counter:
            github.execute(args("runs", workflow=None, branch=None, status=None, limit=5, page=None), api, REPO)
        self.assertEqual(counter.call_count, 1)

    def check_run(self, name="build", status="completed", conclusion="success"):
        return {"name": name, "status": status, "conclusion": conclusion,
                "app": {"slug": "github-actions"}, "html_url": "https://github.com/run/" + name}

    def verdict(self, runs, statuses=()):
        sha = "a" * 40
        api, _ = client([(200, {}, {"total_count": len(runs), "check_runs": runs}),
                         (200, {}, {"state": "pending", "statuses": list(statuses)})])
        return github.commit_checks(api, sha)

    def test_commit_sha_rejects_short_uppercase_and_junk(self):
        for value in ("a" * 7, "A" * 40, "g" * 40, "a" * 41, ""):
            with self.subTest(value=value), self.assertRaises(github.Failure):
                github.commit_sha(value)
        self.assertEqual(github.commit_sha("a" * 40), "a" * 40)
        api, http = client([])
        with self.assertRaises(github.Failure):
            github.execute(args("checks", sha="ABC"), api, REPO)
        self.assertEqual(http.calls, [])

    def test_checks_command_runs_identity_then_checks(self):
        api, http = client([IDENTITY, (200, {}, {"total_count": 1, "check_runs": [self.check_run()]}),
                            (200, {}, {"state": "success", "statuses": []})])
        result = github.execute(args("checks", sha="a" * 40), api, REPO)
        self.assertEqual(result["verdict"], "passed")
        self.assertEqual(result["checkRuns"][0], {"name": "build", "status": "completed",
                                                  "conclusion": "success", "app": "github-actions", "appId": None, "started": None,
                                                  "url": "https://github.com/run/build"})
        self.assertEqual([call[1] for call in http.calls[1:]],
                         [github.API + "/repos/" + REPO + "/commits/" + "a" * 40 + "/check-runs?per_page=100",
                          github.API + "/repos/" + REPO + "/commits/" + "a" * 40 + "/status?per_page=100"])

    def test_checks_verdicts(self):
        ok = [self.check_run(str(n)) for n in range(3)]
        self.assertEqual(self.verdict(ok)["verdict"], "passed")
        self.assertEqual(self.verdict(ok)["counts"], {"total": 3, "pending": 0, "failed": 0, "passed": 3})
        pending = self.verdict(ok + [self.check_run("p", "in_progress", None)])
        self.assertEqual(pending["verdict"], "pending")
        self.assertEqual(pending["counts"], {"total": 4, "pending": 1, "failed": 0, "passed": 3})
        self.assertEqual(self.verdict([])["verdict"], "pending")
        self.assertEqual(self.verdict(ok, [{"context": "ci", "state": "pending", "target_url": None}])["verdict"],
                         "pending")
        for conclusion in ("failure", "cancelled", "timed_out", "action_required", "stale", None):
            with self.subTest(conclusion=conclusion):
                self.assertEqual(self.verdict(ok + [self.check_run("x", "completed", conclusion)])["verdict"],
                                 "failed")
        self.assertEqual(self.verdict(ok, [{"context": "ci", "state": "error", "target_url": None}])["verdict"],
                         "failed")
        mixed = self.verdict([self.check_run("p", "queued", None), self.check_run("f", "completed", "failure")])
        self.assertEqual(mixed["verdict"], "failed")
        self.assertEqual(self.verdict([self.check_run("a", conclusion="skipped"),
                                       self.check_run("b", conclusion="neutral")],
                                      [{"context": "ci", "state": "success", "target_url": "u"}])["verdict"],
                         "passed")

    def test_checks_tolerate_malformed_entries_and_shapes(self):
        result = self.verdict([self.check_run(), "junk", {"name": 5, "status": "completed", "conclusion": "success",
                                                         "app": None, "html_url": 7}],
                              ["junk"])
        self.assertEqual(result["counts"]["total"], 2)
        self.assertEqual(result["checkRuns"][1], {"name": None, "status": "completed", "conclusion": "success",
                                                  "app": None, "appId": None, "started": None, "url": None})
        for responses in ([(200, {}, {"check_runs": "x"})],
                          [(200, {}, {"check_runs": []}), (200, {}, {"statuses": None})]):
            api, _ = client(responses)
            with self.assertRaises(github.Failure) as caught:
                github.commit_checks(api, "a" * 40)
            self.assertEqual(str(caught.exception), "Unexpected GitHub check response")

    def test_checks_follow_pages_and_refuse_beyond_cap(self):
        sha = "a" * 40
        base = "/repos/" + REPO + "/commits/" + sha
        link = lambda n: {"Link": '<https://api.github.com' + base + '/check-runs?per_page=100&page=' + str(n)
                                  + '>; rel="next"'}
        api, http = client([(200, link(2), {"check_runs": [self.check_run("a")]}),
                            (200, {}, {"check_runs": [self.check_run("b")]}),
                            (200, {}, {"statuses": []})])
        result = github.commit_checks(api, sha)
        self.assertEqual(result["counts"]["total"], 2)
        self.assertEqual([call[1] for call in http.calls],
                         [github.API + base + "/check-runs?per_page=100",
                          github.API + base + "/check-runs?per_page=100&page=2",
                          github.API + base + "/status?per_page=100"])
        api, http = client([(200, link(n + 2), {"check_runs": [self.check_run(str(n))]})
                            for n in range(github.CHECK_PAGES)])
        with self.assertRaises(github.Failure) as caught:
            github.commit_checks(api, sha)
        self.assertEqual(str(caught.exception), "Too many check runs to judge; inspect them in GitHub")
        self.assertEqual(len(http.calls), github.CHECK_PAGES)

    def test_checks_refuse_incomplete_reads_and_honour_combined_state(self):
        sha = "a" * 40
        status = {"context": "ci", "state": "success", "target_url": "u"}
        api, _ = client([(200, {}, {"total_count": 1, "check_runs": []}),
                         (200, {}, {"statuses": []})])
        with self.assertRaises(github.Failure) as caught:
            github.commit_checks(api, sha)
        self.assertEqual(str(caught.exception), "Unexpected GitHub check response")
        api, _ = client([(200, {}, {"total_count": 2, "check_runs": [self.check_run(), "junk"]}),
                         (200, {}, {"total_count": 1, "state": "success", "statuses": [status]})])
        self.assertEqual(github.commit_checks(api, sha)["counts"]["total"], 2)
        api, _ = client([(200, {}, {"check_runs": []}),
                         (200, {}, {"total_count": 3, "state": "success", "statuses": [status]})])
        with self.assertRaises(github.Failure) as caught:
            github.commit_checks(api, sha)
        self.assertEqual(str(caught.exception), "Too many statuses to judge; inspect them in GitHub")
        for state in ("failure", "error"):
            with self.subTest(state=state):
                api, _ = client([(200, {}, {"check_runs": [self.check_run()]}),
                                 (200, {}, {"state": state, "statuses": []})])
                self.assertEqual(github.commit_checks(api, sha)["verdict"], "failed")

    def test_status_state_unknown_is_pending_and_target_url_maps_to_url(self):
        statuses = [{"context": "a", "state": None, "target_url": "https://x/a"},
                    {"context": "b", "state": "weird", "target_url": None}]
        result = self.verdict([self.check_run()], statuses)
        self.assertEqual(result["verdict"], "pending")
        self.assertEqual(result["counts"]["pending"], 2)
        self.assertEqual(result["statuses"][0], {"context": "a", "state": None, "url": "https://x/a"})

    def test_stability_key_changes_on_rerun_with_same_count(self):
        first = self.verdict([self.check_run("a"), self.check_run("b")])
        second = self.verdict([self.check_run("a"), self.check_run("b", conclusion="skipped")])
        self.assertEqual(len(first["checkRuns"]), len(second["checkRuns"]))
        self.assertNotEqual(github.stability_key(first), github.stability_key(second))
        self.assertEqual(github.stability_key(first), github.stability_key(self.verdict(
            [self.check_run("b"), self.check_run("a")])))

    def test_http_network_errors_are_transient(self):
        api = github.HTTP()
        for failure in (error.URLError("x"), TimeoutError(), OSError("x")):
            with self.subTest(failure=failure), patch.object(api.opener, "open", side_effect=failure):
                with self.assertRaises(github.TransientFailure) as caught:
                    api.call("GET", github.API)
                self.assertEqual(str(caught.exception), "GitHub request failed; check network, TLS and configuration")
        with patch.object(api.opener, "open", side_effect=ValueError("x")):
            with self.assertRaises(github.Failure) as caught:
                api.call("GET", github.API)
            self.assertNotIsInstance(caught.exception, github.TransientFailure)

    def test_response_and_error_redaction(self):
        api, _ = client([])
        value = api.safe({"note": TOKEN, "auth": api.auth, "normal": "1"})
        self.assertNotIn(TOKEN, value)
        self.assertNotIn("Bearer", value)
        self.assertEqual(json.loads(value)["normal"], "1")

    def test_http_errors_discard_sensitive_bodies(self):
        api = github.HTTP()
        failure = error.HTTPError(github.API, 401, TOKEN, {}, io.BytesIO(TOKEN.encode()))
        with patch.object(api.opener, "open", side_effect=failure):
            self.assertEqual(api.call("GET", github.API, "secret")[:3], (401, failure.headers, {}))


    def update_branch(self, responses, number="5", apply=True, expected=None, served=5, **overrides):
        item = {**pull(served), **overrides}
        api, http = client([IDENTITY, (200, {}, item), *responses])
        command = args("update-branch", number=number, expected_sha=expected or "a" * 40, apply=apply)
        return api, http, command

    def writes(self, http):
        return [call for call in http.calls if call[0] != "GET"]

    def test_update_branch_preview_and_apply(self):
        sha = "a" * 40
        compare = (200, {}, {"behind_by": 2})
        api, http, command = self.update_branch([compare], apply=False)
        self.assertEqual(github.execute(command, api, REPO),
                         {"preview": True, "operation": "update-branch", "number": "5",
                          "head": sha, "behindBy": 2})
        self.assertEqual(self.writes(http), [])
        self.assertEqual(http.calls[2][1], github.API + "/repos/" + REPO + "/compare/main..." + sha)
        api, http, command = self.update_branch([compare, (202, {}, {"message": "Updating pull request branch."})])
        self.assertEqual(github.execute(command, api, REPO), {"updateRequested": 5, "fromSha": sha})
        self.assertEqual([call[:2] + call[3:] for call in self.writes(http)],
                         [("PUT", github.API + "/repos/" + REPO + "/pulls/5/update-branch",
                           {"expected_head_sha": sha})])

    def test_update_branch_up_to_date_makes_no_write(self):
        api, http, command = self.update_branch([(200, {}, {"behind_by": 0})])
        self.assertEqual(github.execute(command, api, REPO),
                         {"upToDate": True, "number": "5", "head": "a" * 40, "behindBy": 0})
        self.assertEqual(self.writes(http), [])

    def test_update_branch_refusals(self):
        cases = [("head differs", {"expected": "c" * 40}, {}),
                 ("merged", {}, {"merged_at": "2026-12-05T00:00:00Z", "state": "closed"}),
                 ("closed", {}, {"state": "closed"}),
                 ("draft", {}, {"draft": True}),
                 ("base not default", {}, {"base": {"ref": "release", "sha": "b" * 40}}),
                 ("wrong number", {"served": 6}, {})]
        for name, options, overrides in cases:
            with self.subTest(name):
                api, http, command = self.update_branch([(200, {}, {"behind_by": 1})], **options, **overrides)
                with self.assertRaises(github.Failure):
                    github.execute(command, api, REPO)
                self.assertEqual(self.writes(http), [])
        for body in ({"behind_by": -1}, {"behind_by": "1"}, {"behind_by": True}, {}, []):
            with self.subTest(body=body):
                api, http, command = self.update_branch([(200, {}, body)])
                with self.assertRaises(github.Failure):
                    github.execute(command, api, REPO)
                self.assertEqual(self.writes(http), [])

    def test_update_branch_ambiguous_outcome(self):
        for response in ((502, {}, {}), (202, {}, {}), (202, {}, {"message": 1}), (200, {}, [])):
            with self.subTest(response=response[0]):
                api, http, command = self.update_branch([(200, {}, {"behind_by": 1}), response])
                with self.assertRaises(github.WriteOutcomeUnknown):
                    github.execute(command, api, REPO)
                self.assertEqual(len(self.writes(http)), 1)

    def test_update_branch_405_message(self):
        api, http, command = self.update_branch([(200, {}, {"behind_by": 1}), (405, {}, {})])
        with self.assertRaisesRegex(github.Failure, "not mergeable, required checks missing"):
            github.execute(command, api, REPO)

    UPDATE_HEAD = "28b396f" + "0" * 33
    UPDATE_FIRST = "e38fc60" + "0" * 33
    UPDATE_SECOND = "8f1fe6c" + "0" * 33

    def update_commit(self, **overrides):
        commit = {"sha": self.UPDATE_HEAD,
                  "parents": [{"sha": self.UPDATE_FIRST}, {"sha": self.UPDATE_SECOND}],
                  "committer": {"login": "web-flow"},
                  "commit": {"verification": {"verified": True, "reason": "valid"}}}
        commit.update(overrides)
        return commit

    def check_update_commit(self, commit, status="behind", head=None):
        api, http = client([(200, {}, commit), (200, {}, {"status": status})])
        result = github.is_update_commit(api, head or self.UPDATE_HEAD, self.UPDATE_FIRST, "main")
        return result, http

    def test_update_commit_accepted(self):
        for status in ("behind", "identical"):
            with self.subTest(status):
                result, http = self.check_update_commit(self.update_commit(), status)
                self.assertIs(result, True)
                self.assertEqual([call[1] for call in http.calls],
                                 [github.API + "/repos/" + REPO + "/commits/" + self.UPDATE_HEAD,
                                  github.API + "/repos/" + REPO + "/compare/main..." + self.UPDATE_SECOND])

    def test_update_commit_rejections(self):
        p0, p1 = {"sha": self.UPDATE_FIRST}, {"sha": self.UPDATE_SECOND}
        commit = self.update_commit()
        no_committer = {k: v for k, v in commit.items() if k != "committer"}
        cases = [("one parent", {**commit, "parents": [p0]}, "behind"),
                 ("three parents", {**commit, "parents": [p0, p1, p1]}, "behind"),
                 ("first parent differs", {**commit, "parents": [p1, p0]}, "behind"),
                 ("committer", {**commit, "committer": {"login": "Micha0371"}}, "behind"),
                 ("not verified", {**commit, "commit": {"verification": {"verified": False}}}, "behind"),
                 ("verified string", {**commit, "commit": {"verification": {"verified": "true"}}}, "behind"),
                 ("ahead", commit, "ahead"),
                 ("diverged", commit, "diverged"),
                 ("missing committer", no_committer, "behind"),
                 ("null committer", {**commit, "committer": None}, "behind"),
                 ("not an object", [], "behind"),
                 ("head sha mismatch", {**commit, "sha": "f" * 40}, "behind")]
        for name, body, status in cases:
            with self.subTest(name):
                result, _ = self.check_update_commit(body, status)
                self.assertIs(result, False)
        with self.subTest("non-hex second parent"):
            api, http = client([(200, {}, {**commit, "parents": [p0, {"sha": "main"}]})])
            self.assertIs(github.is_update_commit(api, self.UPDATE_HEAD, self.UPDATE_FIRST, "main"), False)
            self.assertEqual(len(http.calls), 1)
        with self.subTest("non-hex head"):
            api, http = client([])
            self.assertIs(github.is_update_commit(api, "../x", self.UPDATE_FIRST, "main"), False)
            self.assertEqual(http.calls, [])

    def test_update_commit_propagates_request_failures(self):
        api, _ = client([(404, {}, {})])
        with self.assertRaises(github.Failure):
            github.is_update_commit(api, self.UPDATE_HEAD, self.UPDATE_FIRST, "main")


class CommandLineTests(unittest.TestCase):
    def test_configure_writes_only_repo(self):
        with tempfile.TemporaryDirectory() as directory:
            config = Path(directory) / "config.local.json"
            output = io.StringIO()
            with patch.object(github, "CONFIG", config), patch.object(github.sys, "argv",
                                                                      ["github.py", "configure", "--repo", REPO]), \
                    redirect_stdout(output):
                self.assertEqual(github.main(), 0)
            self.assertEqual(json.loads(config.read_text(encoding="utf-8")), {"repo": REPO})
            self.assertEqual(json.loads(output.getvalue()), {"configured": True, "repo": REPO})

    def test_invalid_arguments_do_not_echo_secrets_or_read_credentials(self):
        output, errors = io.StringIO(), io.StringIO()
        with patch.object(github.sys, "argv", ["github.py", "check", "--token", TOKEN]), \
                patch.object(github, "credential") as read, redirect_stdout(output), redirect_stderr(errors):
            self.assertEqual(github.main(), 1)
        read.assert_not_called()
        self.assertNotIn(TOKEN, errors.getvalue())
        self.assertNotIn("Traceback", errors.getvalue())

    def test_main_failure_json_is_redacted_for_known_and_unknown_write_outcomes(self):
        for failure, expected_code in [(github.RateLimited(45), "rate_limited"),
                                       (github.WriteOutcomeUnknown(), "write_outcome_unknown"),
                                       (github.Failure(TOKEN), None),
                                       (RuntimeError(TOKEN), None)]:
            output, errors = io.StringIO(), io.StringIO()
            with patch.object(github.sys, "argv", ["github.py", "check"]), \
                    patch.object(github, "config", return_value={"repo": REPO}), \
                    patch.object(github, "credential", return_value=TOKEN), \
                    patch.object(github, "execute", side_effect=failure), \
                    redirect_stdout(output), redirect_stderr(errors):
                self.assertEqual(github.main(), 1)
            result = json.loads(errors.getvalue())
            self.assertEqual(result.get("code"), expected_code)
            self.assertNotIn(TOKEN, errors.getvalue())
            self.assertNotIn("Traceback", errors.getvalue())


if __name__ == "__main__":
    unittest.main()
