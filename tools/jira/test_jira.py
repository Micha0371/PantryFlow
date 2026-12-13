import argparse
import base64
from contextlib import redirect_stderr, redirect_stdout
import io
import json
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch
from urllib import error, request
import uuid

import jira
import jira_ledger

# Inputs must live under jira.INPUT_DIR (tools/jira); fixtures write to the temp directory.
_inputs = patch.object(jira, "INPUT_DIR", Path(tempfile.gettempdir()).resolve())


def _forbidden_default_root():
    raise AssertionError("fixture touched the owner's host ledger: inject a temporary state root")


# Under fixtures the default host state resolver must raise, so a forgotten injection can
# never reach the owner's real ledger. (No runtime test-only bypass exists in the tool.)
_resolver = patch.object(jira_ledger, "default_state_root", _forbidden_default_root)


def setUpModule():
    _inputs.start()
    _resolver.start()


def tearDownModule():
    _resolver.stop()
    _inputs.stop()

SECRETS = {"site": "https://pantry-test.atlassian.net", "email": "fixture@example.test",
           "token": "fixture-secret-with-special+characters"}
CLOUD = "11111111-2222-3333-4444-555555555555"
ACCOUNT = "fixture-account-id-1"
UPDATED = "2026-11-12T01:00:00.000+0100"


class FakeHTTP:
    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = []

    def call(self, *args):
        self.calls.append(args)
        item = self.responses.pop(0)
        if isinstance(item, BaseException):
            raise item  # scripted transport failure
        return item


def fresh_state_root():
    """A unique temporary host-state root per client; removed when its module's tests finish."""
    root = tempfile.mkdtemp(prefix="pf-jira-state-")
    unittest.addModuleCleanup(shutil.rmtree, root, True)
    return Path(root)


def client(responses):
    transport = FakeHTTP(responses)
    api = jira.Jira(SECRETS, http=transport, allow_writes=True)
    api.base = "https://pantry-test.atlassian.net/rest/api/3"
    api.state_root = fresh_state_root()
    api.account_id = ACCOUNT
    return api, transport


def args(command, **kwargs):
    # Applied writes need a unique operation ID and, for update/transition, a freshness guard.
    kwargs.setdefault("operation_id", str(uuid.uuid4()))
    kwargs.setdefault("expected_updated", UPDATED)
    kwargs.setdefault("retry_of", None)
    return argparse.Namespace(command=command, **kwargs)


IDENTITY = {"key": "PF-1", "fields": {"project": {"key": "PF"}}}
FRESH = {"key": "PF-1", "fields": {"updated": UPDATED}}


def standard_creation_metadata():
    return [(200, {"issueTypes": [{"id": "10", "name": "Task"}], "total": 1}),
            (200, {"id": "10", "name": "Task", "hierarchyLevel": 0}),
            (200, {"fields": [], "total": 0})]


class IntegrationTests(unittest.TestCase):
    def test_project_key_validation_is_read_only_and_independent_of_configuration(self):
        for settings in ({}, {"project": "KAN"}):
            api, http = client([(200, {"errors": {}, "errorMessages": []})])
            api.allow_writes = False
            parsed = jira.parser().parse_args(["validate-project-key", "DPT"])
            self.assertEqual(jira.execute(parsed, api, settings),
                             {"key": "DPT", "available": True, "reserved": False,
                              "validationErrors": False})
            self.assertEqual(len(http.calls), 1)
            self.assertEqual(http.calls[0][:2],
                             ("GET", api.base + "/projectvalidate/key?key=DPT"))

    def test_project_key_validation_rejections_do_not_emit_server_text(self):
        for payload in ({"errors": {"projectKey": SECRETS["token"]}, "errorMessages": []},
                        {"errors": {}, "errorMessages": [SECRETS["token"]]}):
            api, _ = client([(200, payload)])
            result = jira.validate_project_key(api, "DPT")
            self.assertFalse(result["available"])
            self.assertTrue(result["validationErrors"])
            self.assertNotIn(SECRETS["token"], json.dumps(result))

    def test_project_key_validation_fails_closed(self):
        for payload in (None, [], {}, {"errors": {}},
                        {"errors": [], "errorMessages": []},
                        {"errors": {}, "errorMessages": "bad"},
                        {"errors": {"key": 1}, "errorMessages": []}):
            api, _ = client([(200, payload)])
            with self.subTest(payload=payload), self.assertRaises(jira.Failure):
                jira.validate_project_key(api, "DPT")
        for status in (401, 403, 404, 500):
            api, _ = client([(status, {})])
            with self.subTest(status=status), self.assertRaises(jira.Failure):
                jira.validate_project_key(api, "DPT")

    def test_project_key_validation_rejects_invalid_input_and_write_flags(self):
        for argv in (["validate-project-key", "DPT", "--apply"],
                     ["validate-project-key", "DPT&key=OTHER"],
                     ["validate-project-key", "dpt"]):
            with self.assertRaises(jira.Failure):
                jira.parser().parse_args(argv)
        api, http = client([])
        with self.assertRaises(jira.Failure):
            jira.validate_project_key(api, "DPT&key=OTHER")
        self.assertEqual(http.calls, [])

    def test_credentials_refuse_unapproved_target_before_access(self):
        with self.assertRaises(jira.Failure):
            jira.credential("OTHER/SECRET")

    def test_sites_reject_credential_exfiltration_and_insecure_urls(self):
        for url in ["http://x.atlassian.net", "https://x.atlassian.net.evil.test",
                    "https://user@x.atlassian.net", "https://x.atlassian.net:444",
                    "https://x.atlassian.net/path", "https://x.atlassian.net?next=evil",
                    "https://api.atlassian.com", "https://x.atlassian.net\n"]:
            with self.subTest(url=url), self.assertRaises(jira.Failure):
                jira.Jira({**SECRETS, "site": url})
        self.assertEqual(jira.site_url(SECRETS["site"] + "/"), SECRETS["site"])

    def test_redirects_never_forward_authentication(self):
        self.assertIsNone(jira.NoRedirect().redirect_request(
            request.Request(SECRETS["site"], headers={"Authorization": "secret"}),
            None, 302, "Found", {}, "https://evil.test"))

    def test_scoped_auth_keeps_discovery_unauthenticated(self):
        http = FakeHTTP([(200, {"cloudId": CLOUD}), (200, {"emailAddress": SECRETS["email"]})])
        api = jira.Jira(SECRETS, http=http)
        api.connect()
        self.assertEqual(api.mode, "scoped")
        self.assertEqual(len(http.calls[0]), 2)
        self.assertTrue(http.calls[1][1].startswith("https://api.atlassian.com/ex/jira/" + CLOUD))

    def test_auto_fallback_is_only_to_the_verified_site(self):
        http = FakeHTTP([(200, {"cloudId": CLOUD}), (401, {}), (200, {})])
        api = jira.Jira(SECRETS, http=http)
        api.connect()
        self.assertEqual(api.mode, "classic")
        self.assertEqual(http.calls[-1][1], SECRETS["site"] + "/rest/api/3/myself")
        for mode, status in [("scoped", 401), ("auto", 429), ("auto", 500)]:
            http = FakeHTTP([(200, {"cloudId": CLOUD}), (status, {})])
            api = jira.Jira(SECRETS, mode=mode, http=http)
            with self.assertRaises(jira.Failure):
                api.connect()
            self.assertEqual(len(http.calls), 2)

    def test_malformed_tenant_never_receives_credentials(self):
        http = FakeHTTP([(200, {"cloudId": "../../evil"})])
        api = jira.Jira(SECRETS, http=http)
        with self.assertRaises(jira.Failure):
            api.connect()
        self.assertEqual(len(http.calls), 1)

    def test_response_and_error_redaction(self):
        api, _ = client([])
        value = api.safe({"description": SECRETS["token"], "auth": api.auth,
                          "encoded": base64.b64encode((SECRETS["email"] + ":" + SECRETS["token"]).encode()).decode(),
                          "email": SECRETS["email"], "normal": "PF-1"})
        self.assertNotIn(SECRETS["token"], value)
        self.assertNotIn(SECRETS["email"], value)
        self.assertEqual(json.loads(value)["normal"], "PF-1")

    def test_http_errors_discard_sensitive_bodies(self):
        api = jira.HTTP()
        failure = error.HTTPError(SECRETS["site"], 401, SECRETS["token"], {}, io.BytesIO(SECRETS["token"].encode()))
        with patch.object(api.opener, "open", side_effect=failure):
            self.assertEqual(api.call("GET", SECRETS["site"], "secret"), (401, {}))

    def test_check_returns_only_selected_project_metadata(self):
        api, http = client([(200, {"key": "PF", "name": "PantryFlow", "secret": "hidden",
                                          "issueTypes": [{"id": "10", "name": "Task"}]})])
        result = jira.execute(args("check"), api, {"project": "PF"})
        self.assertEqual(result["name"], "PantryFlow")
        self.assertNotIn("secret", result)
        self.assertEqual(http.calls[0][1], api.base + "/project/PF")

    def test_list_is_project_scoped_and_injection_safe_with_pagination(self):
        api, http = client([(200, {"issues": [{"key": "PF-1", "fields": {"summary": "A"}}],
                                          "nextPageToken": "next", "isLast": False})])
        result = jira.execute(args("list", status='To Do" OR project = "OTHER', limit=5, page="page"), api, {"project": "PF"})
        body = http.calls[0][3]
        self.assertEqual(body["jql"], r'project = "PF" AND status = "To Do\" OR project = \"OTHER" ORDER BY updated DESC')
        self.assertEqual(body["nextPageToken"], "page")
        self.assertEqual(result["nextPage"], "next")
        api, _ = client([(200, {"issues": [{"key": "OTHER-1"}]})])
        command = args("list", status=None, limit=5, page=None)
        with self.assertRaises(jira.Failure):
            jira.execute(command, api, {"project": "PF"})

    def test_cross_project_and_moved_issue_cannot_be_updated(self):
        api, http = client([])
        command = args("update", key="OTHER-1", input="unused", apply=True)
        with self.assertRaises(jira.Failure):
            jira.execute(command, api, {"project": "PF"})
        self.assertEqual(http.calls, [])
        with tempfile.TemporaryDirectory() as directory:
            # Input is now validated locally before any request, so the moved-issue case needs real input.
            file = Path(directory) / "issue.local.json"
            file.write_text('{"summary":"Changed"}', encoding="utf-8")
            api, http = client([(200, {"key": "OTHER-1", "fields": {"project": {"key": "OTHER"}}})])
            command = args("update", key="PF-1", input=str(file), apply=True)
            with self.assertRaises(jira.Failure):
                jira.execute(command, api, {"project": "PF"})
            self.assertEqual([c[0] for c in http.calls], ["GET"])

    def test_create_update_preview_and_apply_exact_fields(self):
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / "issue.local.json"
            file.write_text(json.dumps({"summary": " Task ", "description": "First\nSecond",
                                        "issueTypeId": "10", "labels": ["pantryflow"]}), encoding="utf-8")
            api, http = client(standard_creation_metadata())
            result = jira.execute(args("create", input=str(file), apply=False), api, {"project": "PF"})
            self.assertTrue(result["preview"])
            self.assertTrue(all(c[0] == "GET" for c in http.calls))
            self.assertEqual(result["fields"]["project"], {"key": "PF"})
            self.assertEqual(result["fields"]["description"]["type"], "doc")
            create = args("create", input=str(file), apply=True)
            api, http = client(standard_creation_metadata() + [(201, {"key": "PF-2"})])
            self.assertEqual(jira.execute(create, api, {"project": "PF"})["created"], "PF-2")
            self.assertEqual(http.calls[-1][0], "POST")
            sent = http.calls[-1][3]["fields"]
            self.assertEqual(sent["labels"], ["pantryflow", jira.marker_label(create.operation_id)])
            self.assertEqual(sent["summary"], "Task")
            file.write_text('{"summary":"Changed"}', encoding="utf-8")
            # identity GET, then the final freshness GET, then the single PUT
            api, http = client([(200, IDENTITY), (200, FRESH), (204, {})])
            self.assertEqual(jira.execute(args("update", key="PF-1", input=str(file), apply=True), api, {"project": "PF"})["updated"], "PF-1")
            self.assertEqual([c[0] for c in http.calls], ["GET", "GET", "PUT"])
            self.assertEqual(http.calls[-1][3], {"fields": {"summary": "Changed"}})
            file.write_text('{"project":"OTHER","summary":"Blocked"}', encoding="utf-8")
            with self.assertRaises(jira.Failure):
                jira.input_fields(file)

    def test_transitions_require_an_available_unambiguous_transition(self):
        transitions = {"transitions": [{"id": "31", "name": "Done"}]}
        api, http = client([(200, IDENTITY), (200, transitions), (200, FRESH)])
        result = jira.execute(args("transition", key="PF-1", to="Done", apply=False), api, {"project": "PF"})
        self.assertTrue(result["preview"])
        self.assertEqual(result["expectedUpdated"], UPDATED)
        self.assertEqual([c[0] for c in http.calls], ["GET", "GET", "GET"])
        api, http = client([(200, IDENTITY), (200, transitions), (200, FRESH), (204, {})])
        jira.execute(args("transition", key="PF-1", to="31", apply=True), api, {"project": "PF"})
        self.assertEqual(http.calls[-1][3], {"transition": {"id": "31"}})
        api, http = client([(200, IDENTITY), (200, transitions)])
        command = args("transition", key="PF-1", to="unavailable", apply=True)
        with self.assertRaises(jira.Failure):
            jira.execute(command, api, {"project": "PF"})

    def test_main_never_prints_tracebacks_or_unexpected_secret_exceptions(self):
        out, err = io.StringIO(), io.StringIO()
        with patch.object(jira.sys, "argv", ["jira.py", "check"]), patch.object(jira, "credential", side_effect=RuntimeError(SECRETS["token"])), redirect_stdout(out), redirect_stderr(err):
            self.assertEqual(jira.main(), 1)
        self.assertNotIn(SECRETS["token"], err.getvalue())
        self.assertNotIn("Traceback", err.getvalue())
        self.assertEqual(out.getvalue(), "")


if __name__ == "__main__":
    unittest.main()
