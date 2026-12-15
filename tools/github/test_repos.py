"""TOOL-03 (KAN-299): more than one GitHub repository, chosen per command from the local allowlist."""
from contextlib import redirect_stderr, redirect_stdout
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import MagicMock, patch

import github
import test_merge
from test_github import REPO, TOKEN

A = "Micha0371/PantryFlow"
B = "Micha0371/MWSoftworks"
OTHER = "Micha0371/Unlisted"
TWO = {"repo": A, "repos": [A, B]}
NO_DEFAULT = {"repos": [A, B]}
PREVIEW_KEYS = ("preview", "created", "commented")

_inputs = patch.object(github, "INPUT_DIR", Path(tempfile.gettempdir()).resolve())


def setUpModule():
    _inputs.start()


def tearDownModule():
    _inputs.stop()


def identity(name, **changes):
    return (200, {}, {"full_name": name, "default_branch": "main", "private": True, "archived": False,
                      "permissions": {"push": True, "pull": True}, **changes})


class RoutedHTTP:
    def __init__(self, routes):
        self.routes = routes
        self.calls = []

    def call(self, method, url, auth=None, body=None):
        path = url.replace(github.API, "").split("?")[0]
        self.calls.append((method, path, body))
        if (method, path) not in self.routes:
            raise AssertionError("unrouted request: " + method + " " + path)
        response = self.routes[(method, path)]
        if isinstance(response, Exception):
            raise response
        return response

    def paths(self):
        return [call[1] for call in self.calls]


def run_main(settings, argv, routes=None, files=None):
    """Runs main() with patched config, credential and HTTP; returns (code, out, err, credential, http)."""
    http = RoutedHTTP(routes or {})
    credential = MagicMock(return_value=TOKEN)
    out, err = io.StringIO(), io.StringIO()
    with tempfile.TemporaryDirectory() as directory:
        config = Path(directory) / "config.local.json"
        if settings is not None:
            config.write_text(json.dumps(settings), encoding="utf-8")
        with patch.object(github, "CONFIG", config), patch.object(github, "credential", credential), \
                patch.object(github, "HTTP", return_value=http), \
                patch.object(github.sys, "argv", ["github.py"] + argv), \
                redirect_stdout(out), redirect_stderr(err):
            code = github.main()
    return code, out.getvalue(), err.getvalue(), credential, http


def write_input(value):
    handle = tempfile.NamedTemporaryFile("w", suffix=".local.json", delete=False, encoding="utf-8")
    with handle:
        json.dump(value, handle)
    return handle.name


class ConfigTests(unittest.TestCase):
    def load(self, value):
        with tempfile.TemporaryDirectory() as directory:
            config = Path(directory) / "config.local.json"
            config.write_text(json.dumps(value), encoding="utf-8")
            with patch.object(github, "CONFIG", config):
                return github.config()

    def test_old_and_new_shapes_are_accepted(self):
        self.assertEqual(self.load({"repo": A}), {"repo": A})
        self.assertEqual(github.allowed_repos({"repo": A}), [A])
        self.assertEqual(self.load(TWO), TWO)
        self.assertEqual(github.allowed_repos(TWO), [A, B])
        self.assertEqual(self.load(NO_DEFAULT), NO_DEFAULT)
        self.assertEqual(github.allowed_repos({}), [])

    def test_invalid_shapes_are_refused_without_echo(self):
        secret = "Zed/secret-name"
        invalid = [{"repo": OTHER, "repos": [A, B]},
                   {"repo": A.lower(), "repos": [B]},
                   {"repos": [A, A]},
                   {"repos": [A, A.upper()]},
                   {"repos": []},
                   {"repos": ["o/n" + str(i) for i in range(11)]},
                   {"repos": [A, "a/b/c"]},
                   {"repos": [A, 5]},
                   {"repos": A},
                   {"repos": [A], "token": secret},
                   {"repos": [secret + "?x=1"]}]
        for value in invalid:
            with self.subTest(value=value), self.assertRaises(github.Failure) as caught:
                self.load(value)
            self.assertNotIn("secret", str(caught.exception))
            self.assertIn("repos", str(caught.exception))

    def test_ten_entries_are_accepted_and_default_matches_ignoring_case(self):
        ten = ["o/n" + str(i) for i in range(10)]
        self.assertEqual(self.load({"repos": ten})["repos"], ten)
        self.assertEqual(self.load({"repo": A.upper(), "repos": [A, B]})["repo"], A.upper())

    def test_select_repo(self):
        self.assertEqual(github.select_repo(TWO), A)
        self.assertEqual(github.select_repo(NO_DEFAULT), None)
        self.assertEqual(github.select_repo(TWO, B), B)
        self.assertEqual(github.select_repo(TWO, B.upper()), B)  # canonical spelling of the entry
        self.assertEqual(github.select_repo({"repo": A}, A.lower()), A)
        for settings in (TWO, {"repo": A}, {}):
            with self.assertRaises(github.RepoNotAllowed):
                github.select_repo(settings, OTHER)


class AllowlistTests(unittest.TestCase):
    def test_unlisted_repo_is_refused_before_credential_and_requests(self):
        for settings in (TWO, {"repo": A}, None):
            code, out, err, credential, http = run_main(settings, ["list", "--repo", OTHER])
            self.assertEqual(code, 1)
            credential.assert_not_called()
            self.assertEqual(http.calls, [])
            self.assertEqual(json.loads(err), {"error": "Repository is not in the configured allowlist",
                                               "code": "repo_not_allowed"})
            self.assertNotIn("Unlisted", out + err)

    def test_every_command_checks_the_allowlist_first(self):
        sha = "a" * 40
        commands = [["check"], ["list"], ["get", "1"], ["comments", "1"], ["comment", "1", "--input", "x.local.json"],
                    ["update", "1", "--input", "x.local.json"], ["create", "--kind", "issue", "--input", "x.local.json"],
                    ["runs"], ["checks", sha], ["update-branch", "1", "--expected-sha", sha],
                    ["merge", "1", "--sha", sha]]
        for command in commands:
            code, out, err, credential, http = run_main(TWO, command + ["--repo", OTHER])
            with self.subTest(command=command[0]):
                self.assertEqual(code, 1)
                credential.assert_not_called()
                self.assertEqual(http.calls, [])
                self.assertEqual(json.loads(err)["code"], "repo_not_allowed")

    def test_malformed_repo_is_refused_at_parsing_without_echo(self):
        for value in ["a/b/c", "../x", "owner/name?x=1", "https://github.com/a/b", "secretvalue"]:
            code, out, err, credential, http = run_main(TWO, ["get", "1", "--repo", value])
            with self.subTest(value=value):
                self.assertEqual(code, 1)
                credential.assert_not_called()
                self.assertEqual(http.calls, [])
                self.assertEqual(json.loads(err), {"error": "Repository must be OWNER/NAME"})
                self.assertNotIn(value, out + err)

    def test_no_default_requires_repo(self):
        code, out, err, credential, http = run_main(NO_DEFAULT, ["list"])
        self.assertEqual(code, 1)
        self.assertEqual(http.calls, [])
        credential.assert_not_called()
        self.assertIn("--repo", json.loads(err)["error"])

    def test_no_config_without_repo_keeps_old_behaviour(self):
        code, out, err, credential, http = run_main(None, ["list"])
        self.assertEqual(code, 1)
        self.assertIn("Configure a repository first", json.loads(err)["error"])
        routes = {("GET", "/user"): (200, {}, {"login": "me"}),
                  ("GET", "/user/repos"): (200, {}, [{"full_name": A}])}
        code, out, err, credential, http = run_main(None, ["check"], routes)
        self.assertEqual(code, 0)
        self.assertFalse(json.loads(out)["repoConfigured"])

    def test_default_path_uses_default_repo_routes(self):
        routes = {("GET", "/repos/" + A): identity(A), ("GET", "/repos/" + A + "/pulls"): (200, {}, [])}
        code, out, err, credential, http = run_main(TWO, ["list"], routes)
        self.assertEqual(code, 0, err)
        self.assertEqual(http.paths(), ["/repos/" + A, "/repos/" + A + "/pulls"])
        credential.assert_called_once()

    def test_non_default_repo_uses_its_routes_and_canonical_spelling(self):
        routes = {("GET", "/repos/" + B): identity(B), ("GET", "/repos/" + B + "/pulls"): (200, {}, [])}
        code, out, err, credential, http = run_main(TWO, ["list", "--repo", B.lower()], routes)
        self.assertEqual(code, 0, err)
        self.assertEqual(http.paths(), ["/repos/" + B, "/repos/" + B + "/pulls"])
        self.assertEqual(json.loads(out)["kind"], "pr")

    def test_no_default_with_repo_works(self):
        routes = {("GET", "/repos/" + B): identity(B), ("GET", "/repos/" + B + "/pulls"): (200, {}, [])}
        code, out, err, credential, http = run_main(NO_DEFAULT, ["list", "--repo", B], routes)
        self.assertEqual(code, 0, err)

    def test_identity_mismatch_for_non_default_repo_stops(self):
        routes = {("GET", "/repos/" + B): identity("Micha0371/Renamed")}
        code, out, err, credential, http = run_main(TWO, ["list", "--repo", B], routes)
        self.assertEqual(code, 1)
        self.assertEqual(http.paths(), ["/repos/" + B])

    def test_comment_preview_and_apply_on_non_default_repo(self):
        path = write_input({"body": "hello"})
        self.addCleanup(Path(path).unlink)
        base = "/repos/" + B
        routes = {("GET", base): identity(B), ("GET", base + "/issues/5"): (200, {}, {"number": 5}),
                  ("POST", base + "/issues/5/comments"): (201, {}, {"id": 99, "html_url": "https://x.test/c"})}
        code, out, err, credential, http = run_main(
            TWO, ["comment", "5", "--kind", "issue", "--input", path, "--repo", B], routes)
        self.assertEqual(code, 0, err)
        self.assertTrue(json.loads(out)["preview"])
        self.assertEqual(http.paths(), [base, base + "/issues/5"])
        code, out, err, credential, http = run_main(
            TWO, ["comment", "5", "--kind", "issue", "--input", path, "--repo", B, "--apply"], routes)
        self.assertEqual(code, 0, err)
        self.assertEqual(json.loads(out)["commentId"], 99)
        self.assertEqual(http.paths(), [base, base + "/issues/5", base + "/issues/5/comments"])
        self.assertEqual(http.calls[-1][0], "POST")

    def test_create_pr_branches_stay_in_the_selected_repo(self):
        path = write_input({"title": "T", "head": "topic", "base": "main"})
        self.addCleanup(Path(path).unlink)
        base = "/repos/" + B
        routes = {("GET", base): identity(B), ("GET", base + "/branches/topic"): (200, {}, {"name": "topic"}),
                  ("GET", base + "/branches/main"): (200, {}, {"name": "main"}),
                  ("POST", base + "/pulls"): (201, {}, {"number": 7, "html_url": "https://x.test/p"})}
        code, out, err, credential, http = run_main(TWO, ["create", "--kind", "pr", "--input", path, "--repo", B,
                                                           "--apply"], routes)
        self.assertEqual(code, 0, err)
        self.assertEqual(json.loads(out)["created"], 7)
        self.assertTrue(all(p.startswith(base) for p in http.paths()))

    def test_merge_preview_with_non_default_repo_uses_its_routes(self):
        sha = "a" * 40
        base = "/repos/" + B
        pull = {"number": 1, "title": "t", "state": "open", "draft": False, "merged_at": None,
                "head": {"ref": "topic", "sha": sha}, "base": {"ref": "main", "sha": "b" * 40}}
        routes = {("GET", base): identity(B), ("GET", base + "/pulls/1"): (200, {}, pull),
                  ("GET", base + "/compare/main..." + sha): (200, {}, {"behind_by": 0}),
                  ("GET", base + "/commits/" + sha + "/check-runs"): (200, {}, {"check_runs": [], "total_count": 0}),
                  ("GET", base + "/commits/" + sha + "/status"): (200, {}, {"state": "success", "statuses": []})}
        code, out, err, credential, http = run_main(TWO, ["merge", "1", "--sha", sha, "--repo", B], routes)
        self.assertEqual(code, 0, err)
        self.assertTrue(json.loads(out)["preview"])
        self.assertTrue(all(p.startswith(base) for p in http.paths()))
        self.assertFalse([c for c in http.calls if c[0] != "GET"])


def retarget(table, name):
    """Move a test_merge route table from the fixture repo to `name`."""
    moved = {}
    for (method, path), responses in table.items():
        moved[(method, path.replace("/repos/" + REPO, "/repos/" + name))] = [
            identity(name) if path == "/repos/" + REPO else r for r in responses]
    return moved


def run_with_clock(argv, table, settings=TWO):
    """main() with the merge fake clock and test_merge's multi-response routes."""
    http = test_merge.RoutedHTTP(table)
    credential = MagicMock(return_value=TOKEN)
    out, err = io.StringIO(), io.StringIO()
    with tempfile.TemporaryDirectory() as directory:
        config = Path(directory) / "config.local.json"
        config.write_text(json.dumps(settings), encoding="utf-8")
        with patch.object(github, "CONFIG", config), patch.object(github, "credential", credential), \
                patch.object(github, "HTTP", return_value=http), \
                patch.object(github.sys, "argv", ["github.py"] + argv), \
                test_merge.FakeClock(), redirect_stdout(out), redirect_stderr(err):
            code = github.main()
    return code, out.getvalue(), err.getvalue(), http


class ApplyOnNonDefaultRepoTests(unittest.TestCase):
    def assert_only_b(self, http):
        self.assertTrue(http.calls)
        for _, path, _ in http.calls:
            self.assertTrue(path == "/repos/" + B or path.startswith("/repos/" + B + "/"), path)
            self.assertNotIn(A, path)

    def test_merge_apply_with_update_uses_only_the_selected_repo(self):
        s, u = test_merge.S, test_merge.U
        code, out, err, http = run_with_clock(
            ["merge", "1", "--sha", s, "--repo", B, "--apply"], retarget(test_merge.update_routes(), B))
        self.assertEqual(code, 0, err)
        self.assertEqual(json.loads(out)["merged"], 1)
        base = "/repos/" + B + "/pulls/1"
        self.assertEqual(http.puts("/update-branch"), [("PUT", base + "/update-branch", {"expected_head_sha": s})])
        self.assertEqual(http.puts("/merge"), [("PUT", base + "/merge", {"sha": u, "merge_method": "merge"})])
        self.assert_only_b(http)

    def test_update_branch_apply_uses_only_the_selected_repo(self):
        s = test_merge.S
        code, out, err, http = run_with_clock(
            ["update-branch", "1", "--expected-sha", s, "--repo", B, "--apply"],
            retarget(test_merge.routes(s, behind=2), B))
        self.assertEqual(code, 0, err)
        self.assertEqual(json.loads(out), {"updateRequested": 1, "fromSha": s})
        self.assertEqual(http.puts(), [("PUT", "/repos/" + B + "/pulls/1/update-branch", {"expected_head_sha": s})])
        self.assert_only_b(http)

    def test_update_apply_uses_only_the_selected_repo(self):
        path = write_input({"title": "New"})
        self.addCleanup(Path(path).unlink)
        base = "/repos/" + B
        table = {("GET", base): [identity(B)], ("GET", base + "/pulls/3"): [(200, {}, {"number": 3})],
                 ("PATCH", base + "/pulls/3"): [(200, {}, {"number": 3, "html_url": "https://x.test/p"})]}
        code, out, err, http = run_with_clock(["update", "3", "--input", path, "--repo", B, "--apply"], table)
        self.assertEqual(code, 0, err)
        self.assertEqual(json.loads(out)["updated"], 3)
        self.assertEqual(http.calls[-1][:2], ("PATCH", base + "/pulls/3"))
        self.assert_only_b(http)


class CheckTests(unittest.TestCase):
    def test_check_reports_each_allowed_repo_and_survives_a_404(self):
        routes = {("GET", "/user"): (200, {}, {"login": "me", "secret": TOKEN}),
                  ("GET", "/repos/" + A): identity(A), ("GET", "/repos/" + B): (404, {}, {})}
        code, out, err, credential, http = run_main(TWO, ["check"], routes)
        self.assertEqual(code, 0, err)
        result = json.loads(out)
        self.assertEqual(result, {"connected": True, "login": "me", "repoConfigured": True, "default": A,
                                  "repos": [{"repo": A, "readable": True, "defaultBranch": "main",
                                             "fullNameMatches": True},
                                            {"repo": B, "readable": False, "defaultBranch": None,
                                             "fullNameMatches": False}]})
        self.assertNotIn(TOKEN, out + err)

    def test_check_403_is_unreadable_but_other_failures_abort(self):
        routes = {("GET", "/user"): (200, {}, {"login": "me"}), ("GET", "/repos/" + A): (403, {}, {}),
                  ("GET", "/repos/" + B): identity("Micha0371/Renamed")}
        code, out, err, *_ = run_main(NO_DEFAULT, ["check"], routes)
        result = json.loads(out)
        self.assertIsNone(result["default"])
        self.assertFalse(result["repos"][0]["readable"])
        self.assertTrue(result["repos"][1]["readable"])
        self.assertFalse(result["repos"][1]["fullNameMatches"])
        # A renamed or transferred repository answers 301; it is unreadable, never followed.
        routes[("GET", "/repos/" + A)] = (301, {}, {})
        code, out, err, *_ = run_main(NO_DEFAULT, ["check"], routes)
        self.assertEqual(code, 0, err)
        self.assertFalse(json.loads(out)["repos"][0]["readable"])
        routes[("GET", "/repos/" + A)] = (500, {}, {})
        code, out, err, *_ = run_main(NO_DEFAULT, ["check"], routes)
        self.assertEqual(code, 1)

    def test_check_with_repo_or_single_repo_behaves_as_before(self):
        routes = {("GET", "/user"): (200, {}, {"login": "me"}), ("GET", "/repos/" + B): identity(B)}
        code, out, err, *_ = run_main(TWO, ["check", "--repo", B], routes)
        result = json.loads(out)
        self.assertEqual(result["repo"], B)
        self.assertIn("permissions", result)
        routes = {("GET", "/user"): (200, {}, {"login": "me"}), ("GET", "/repos/" + A): identity(A)}
        code, out, err, *_ = run_main({"repo": A}, ["check"], routes)
        self.assertEqual(json.loads(out)["repo"], A)


class ConfigureTests(unittest.TestCase):
    def configure(self, *argv):
        with tempfile.TemporaryDirectory() as directory:
            config = Path(directory) / "config.local.json"
            out, err = io.StringIO(), io.StringIO()
            with patch.object(github, "CONFIG", config), patch.object(github, "credential") as read, \
                    patch.object(github.sys, "argv", ["github.py", "configure"] + list(argv)), \
                    redirect_stdout(out), redirect_stderr(err):
                code = github.main()
            read.assert_not_called()
            content = config.read_bytes() if config.exists() else None
        return code, content, out.getvalue(), err.getvalue()

    def test_without_allow_writes_identical_old_bytes(self):
        code, content, out, err = self.configure("--repo", A)
        self.assertEqual(code, 0)
        with tempfile.TemporaryDirectory() as directory:
            # The old code path, verbatim; write_text applies the platform newline.
            reference = Path(directory) / "reference.json"
            reference.write_text(json.dumps({"repo": A}, indent=2) + "\n", encoding="utf-8")
            self.assertEqual(content, reference.read_bytes())
        self.assertEqual(json.loads(out), {"configured": True, "repo": A})

    def test_allow_writes_new_shape_deduplicated_in_order(self):
        code, content, out, err = self.configure("--repo", A, "--allow", B, "--allow", A.lower(), "--allow", B.upper())
        self.assertEqual(code, 0, err)
        self.assertEqual(json.loads(content), {"repo": A, "repos": [A, B]})
        self.assertEqual(json.loads(out), {"configured": True, "repo": A, "repos": [A, B]})

    def test_allow_beyond_ten_is_refused_and_writes_nothing(self):
        extra = []
        for i in range(10):
            extra += ["--allow", "o/n" + str(i)]
        code, content, out, err = self.configure("--repo", A, *extra)
        self.assertEqual(code, 1)
        self.assertIsNone(content)
        extra = extra[:-2]
        code, content, out, err = self.configure("--repo", A, *extra)
        self.assertEqual(code, 0)
        self.assertEqual(len(json.loads(content)["repos"]), 10)

    def test_malformed_allow_is_refused_without_echo(self):
        code, content, out, err = self.configure("--repo", A, "--allow", "bad/../secretvalue")
        self.assertEqual(code, 1)
        self.assertIsNone(content)
        self.assertNotIn("secretvalue", err)

    def test_configure_has_no_per_command_repo_switch(self):
        code, content, out, err = self.configure("--repo", A, "--repo", B)
        self.assertEqual(json.loads(content), {"repo": B})


if __name__ == "__main__":
    unittest.main()
