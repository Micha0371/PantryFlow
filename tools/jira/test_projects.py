"""KAN-227: more than one Jira project, chosen per command from the local allowlist."""
import argparse
from contextlib import redirect_stderr, redirect_stdout
import io
import json
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch
import uuid

import jira
import jira_ledger

_inputs = patch.object(jira, "INPUT_DIR", Path(tempfile.gettempdir()).resolve())


def _forbidden_default_root():
    raise AssertionError("fixture touched the owner's host ledger: inject a temporary state root")


_resolver = patch.object(jira_ledger, "default_state_root", _forbidden_default_root)


def setUpModule():
    _inputs.start()
    _resolver.start()


def tearDownModule():
    _resolver.stop()
    _inputs.stop()


SECRETS = {"site": "https://pantry-test.atlassian.net", "email": "fixture@example.test",
           "token": "fixture-secret-with-special+characters"}
ACCOUNT = "fixture-account-id-1"
TWO = {"project": "PF", "projects": ["PF", "RES"], "auth_mode": "scoped"}
NO_DEFAULT = {"projects": ["PF", "RES"]}
PROJECT_COMMANDS = ("check", "metadata", "list", "get", "edit-metadata", "comments", "transitions",
                    "create", "update", "comment", "transition", "reconcile", "ops")


class FakeHTTP:
    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = []

    def call(self, *args):
        self.calls.append(args)
        item = self.responses.pop(0)
        if isinstance(item, BaseException):
            raise item
        return item


def client(responses, root=None):
    transport = FakeHTTP(responses)
    api = jira.Jira(SECRETS, http=transport, allow_writes=True)
    api.base = SECRETS["site"] + "/rest/api/3"
    if root is None:
        root = Path(tempfile.mkdtemp(prefix="pf-jira-state-"))
        unittest.addModuleCleanup(shutil.rmtree, root, True)
    api.state_root = root
    api.account_id = ACCOUNT
    return api, transport


def args(command, **kwargs):
    kwargs.setdefault("operation_id", str(uuid.uuid4()))
    kwargs.setdefault("retry_of", None)
    return argparse.Namespace(command=command, **kwargs)


def identity(key, project):
    return (200, {"key": key, "fields": {"project": {"key": project}}})


class TempConfig:
    """Points jira.CONFIG at a temporary file for one test."""

    def __init__(self, test, content=None):
        directory = Path(tempfile.mkdtemp(prefix="pf-jira-config-"))
        test.addCleanup(shutil.rmtree, directory, True)
        self.path = directory / "config.local.json"
        if content is not None:
            self.path.write_text(content if isinstance(content, str) else json.dumps(content), encoding="utf-8")
        patcher = patch.object(jira, "CONFIG", self.path)
        patcher.start()
        test.addCleanup(patcher.stop)


class ConfigTests(unittest.TestCase):
    def test_the_single_project_shape_is_unchanged(self):
        TempConfig(self, {"project": "KAN", "auth_mode": "scoped"})
        settings = jira.config()
        self.assertEqual(settings, {"project": "KAN", "auth_mode": "scoped"})
        self.assertEqual(jira.allowed_projects(settings), ["KAN"])

    def test_an_allowlist_with_and_without_a_default_is_accepted(self):
        TempConfig(self, TWO)
        self.assertEqual(jira.allowed_projects(jira.config()), ["PF", "RES"])
        TempConfig(self, NO_DEFAULT)
        settings = jira.config()
        self.assertEqual(jira.allowed_projects(settings), ["PF", "RES"])
        self.assertIsNone(jira.select_project(settings))

    def test_malformed_allowlists_are_refused(self):
        for bad in ({"projects": []}, {"projects": "PF"}, {"projects": ["PF", "PF"]},
                    {"projects": ["PF", "res"]}, {"projects": ["PF", 7]},
                    {"projects": ["P%02d" % i for i in range(11)]},
                    {"project": "KAN", "projects": ["PF", "RES"]}, {"project": "PF", "extra": True}):
            with self.subTest(bad=bad):
                TempConfig(self, bad)
                with self.assertRaises(jira.Failure):
                    jira.config()

    def test_ten_projects_are_the_limit(self):
        TempConfig(self, {"projects": ["P%02d" % i for i in range(10)]})
        self.assertEqual(len(jira.allowed_projects(jira.config())), 10)


class SelectionTests(unittest.TestCase):
    def test_the_default_or_an_allowed_project_is_selected(self):
        self.assertEqual(jira.select_project(TWO), "PF")
        self.assertEqual(jira.select_project(TWO, "RES"), "RES")
        self.assertEqual(jira.select_project({"project": "KAN"}, "KAN"), "KAN")

    def test_a_project_outside_the_allowlist_is_refused_without_echoing_it(self):
        for settings, requested in ((TWO, "OTHER"), ({"project": "KAN"}, "RES"), ({}, "KAN")):
            with self.subTest(requested=requested), self.assertRaises(jira.Failure) as caught:
                jira.select_project(settings, requested)
            self.assertNotIn(requested, str(caught.exception))

    def test_list_and_issue_keys_use_the_selected_project(self):
        api, http = client([(200, {"issues": [{"key": "RES-1", "fields": {}}], "isLast": True})])
        jira.execute(args("list", project="RES", status=None, limit=5, page=None), api, TWO)
        self.assertEqual(http.calls[0][3]["jql"], 'project = "RES" ORDER BY updated DESC')
        api, http = client([identity("RES-5", "RES"), (200, {"key": "RES-5", "fields": {}})])
        self.assertEqual(jira.execute(args("get", project="RES", key="RES-5"), api, TWO)["key"], "RES-5")
        self.assertEqual(http.calls[0][1], api.base + "/issue/RES-5?fields=project")

    def test_execute_itself_refuses_a_project_outside_the_allowlist_before_any_request(self):
        for command in (args("check", project="OTHER"), args("list", project="OTHER", status=None, limit=5, page=None),
                        args("get", project="OTHER", key="OTHER-1"),
                        args("comment", project="OTHER", key="OTHER-1", input="unused", apply=True)):
            with self.subTest(command=command.command):
                api, http = client([])
                with self.assertRaises(jira.Failure):
                    jira.execute(command, api, TWO)
                self.assertEqual(http.calls, [])

    def test_the_project_is_never_inferred_from_an_issue_key(self):
        api, http = client([])
        with self.assertRaises(jira.Failure):
            jira.execute(args("get", key="RES-5"), api, TWO)
        self.assertEqual(http.calls, [])

    def test_an_allowlist_without_a_default_needs_an_explicit_project(self):
        api, http = client([])
        with self.assertRaises(jira.Failure) as caught:
            jira.execute(args("list", status=None, limit=5, page=None), api, NO_DEFAULT)
        self.assertIn("--project", str(caught.exception))
        self.assertEqual(http.calls, [])

    def test_check_reports_the_allowlist_and_checks_the_selected_project(self):
        api, http = client([(200, {"key": "RES", "name": "Research", "issueTypes": []})])
        result = jira.execute(args("check", project="RES"), api, TWO)
        self.assertEqual((result["project"], result["allowedProjects"]), ("RES", ["PF", "RES"]))
        self.assertEqual(http.calls[0][1], api.base + "/project/RES")
        api, _ = client([(200, {"key": "KAN", "name": "PantryFlow", "issueTypes": []})])
        self.assertNotIn("allowedProjects", jira.execute(args("check"), api, {"project": "KAN"}))


class LedgerScopeTests(unittest.TestCase):
    def comment(self, api, project, key, text):
        directory = Path(tempfile.mkdtemp(dir=jira.INPUT_DIR, prefix="pf-jira-input-"))
        self.addCleanup(shutil.rmtree, directory, True)
        file = directory / "comment.local.json"
        file.write_text(json.dumps({"body": text}), encoding="utf-8")
        return jira.execute(args("comment", project=project, key=key, input=str(file), apply=True), api, TWO)

    def test_each_project_has_its_own_ledger_and_an_unknown_write_fences_only_its_project(self):
        root = Path(tempfile.mkdtemp(prefix="pf-jira-state-"))
        self.addCleanup(shutil.rmtree, root, True)
        api, _ = client([identity("RES-1", "RES"), (500, {})], root)
        with self.assertRaises(jira.WriteOutcomeUnknown):
            self.comment(api, "RES", "RES-1", "First")
        self.assertTrue(jira_ledger.has_ledger(root, jira_ledger.scope_id(api.site, "RES")))
        self.assertFalse(jira_ledger.has_ledger(root, jira_ledger.scope_id(api.site, "PF")))
        api, http = client([identity("PF-1", "PF"), (201, {"id": "7"})], root)
        self.assertEqual(self.comment(api, "PF", "PF-1", "Second")["commentId"], "7")
        api, http = client([], root)
        with self.assertRaises(jira.Refused) as caught:
            self.comment(api, "RES", "RES-2", "Third")
        self.assertEqual(caught.exception.code, "write_fenced")
        self.assertEqual(http.calls, [])


class CommandLineTests(unittest.TestCase):
    def test_every_project_command_takes_project_and_the_others_do_not(self):
        extra = {"get": ["PF-1"], "edit-metadata": ["PF-1"], "comments": ["PF-1"], "transitions": ["PF-1"],
                 "create": ["--input", "x"], "update": ["PF-1", "--input", "x"],
                 "comment": ["PF-1", "--input", "x"], "transition": ["PF-1", "--to", "Done"],
                 "reconcile": [str(uuid.uuid4()), "--outcome", "applied"]}
        for command in PROJECT_COMMANDS:
            with self.subTest(command=command):
                parsed = jira.parser().parse_args([command, *extra.get(command, []), "--project", "RES"])
                self.assertEqual(parsed.project, "RES")
                self.assertIsNone(jira.parser().parse_args([command, *extra.get(command, [])]).project)
                with self.assertRaises(jira.Failure):
                    jira.parser().parse_args([command, *extra.get(command, []), "--project", "res"])
        with self.assertRaises(jira.Failure):
            jira.parser().parse_args(["validate-project-key", "PF", "--project", "PF"])

    def run_main(self, argv, settings):
        out, err = io.StringIO(), io.StringIO()
        with patch.object(jira.sys, "argv", ["jira.py", *argv]), patch.object(jira, "config", return_value=settings), \
                patch.object(jira, "credential", side_effect=AssertionError("credential read")) as credential, \
                redirect_stdout(out), redirect_stderr(err):
            code = jira.main()
        return code, out.getvalue(), err.getvalue(), credential

    def test_a_refused_project_fails_before_any_credential_read(self):
        for argv, settings in ((["list", "--project", "OTHER"], TWO), (["ops", "--project", "OTHER"], TWO),
                               (["list"], NO_DEFAULT), (["ops"], NO_DEFAULT),
                               (["comment", "PF-1", "--input", "x", "--project", "OTHER"], TWO),
                               (["comment", "PF-1", "--input", "x", "--apply", "--operation-id", str(uuid.uuid4()),
                                 "--project", "OTHER"], TWO),
                               (["reconcile", str(uuid.uuid4()), "--outcome", "applied", "--project", "OTHER"], TWO),
                               (["check", "--project", "OTHER"], TWO), (["check", "--project", "RES"], {})):
            with self.subTest(argv=argv):
                code, out, err, credential = self.run_main(argv, settings)
                self.assertEqual((code, out), (1, ""))
                self.assertIn("project", json.loads(err)["error"].lower())
                credential.assert_not_called()

    def test_ops_reads_the_selected_projects_ledger(self):
        out = io.StringIO()
        with patch.object(jira.sys, "argv", ["jira.py", "ops", "--project", "RES"]), \
                patch.object(jira, "config", return_value=TWO), \
                patch.object(jira, "credential", return_value=SECRETS["site"]), \
                patch.object(jira, "ops_command", return_value={}) as ops, redirect_stdout(out):
            self.assertEqual(jira.main(), 0)
        self.assertEqual(ops.call_args.args[1:], (SECRETS["site"], "RES"))

    def configure(self, *extra):
        config = TempConfig(self)
        with patch.object(jira.sys, "argv", ["jira.py", "configure", "--project", "KAN", "--auth-mode", "scoped",
                                             *extra]), redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
            code = jira.main()
        return code, config.path

    def test_configure_without_allow_writes_todays_shape_exactly(self):
        code, path = self.configure()
        self.assertEqual(code, 0)
        self.assertEqual(path.read_text(encoding="utf-8"), '{\n  "project": "KAN",\n  "auth_mode": "scoped"\n}\n')

    def test_configure_with_allow_writes_a_valid_allowlist(self):
        code, path = self.configure("--allow", "RES", "--allow", "KAN", "--allow", "RES")
        self.assertEqual(code, 0)
        written = json.loads(path.read_text(encoding="utf-8"))
        self.assertEqual(written, {"project": "KAN", "projects": ["KAN", "RES"], "auth_mode": "scoped"})
        with patch.object(jira, "CONFIG", path):
            self.assertEqual(jira.allowed_projects(jira.config()), ["KAN", "RES"])

    def test_configure_refuses_more_than_ten_projects(self):
        extra = [part for i in range(10) for part in ("--allow", "P%02d" % i)]
        code, path = self.configure(*extra)
        self.assertEqual(code, 1)
        self.assertFalse(path.exists())


if __name__ == "__main__":
    unittest.main()
