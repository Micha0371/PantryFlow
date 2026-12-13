import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import jira
from test_jira import FRESH, IDENTITY, SECRETS, FakeHTTP, args, client, setUpModule, tearDownModule
from test_hierarchy import metadata

SETTINGS = {"project": "PF"}
EDIT = {"fields": {"priority": {"operations": ["set"], "name": "Priority",
                                "allowedValues": [{"id": "2", "name": "High", "iconUrl": "x"},
                                                  {"id": "3", "name": "Medium"}]}}}


def write_input(directory, **fields):
    path = Path(directory) / "change.local.json"
    path.write_text(json.dumps(fields), encoding="utf-8")
    return str(path)


def run(command, responses, **kwargs):
    api, http = client(responses)
    return api, http, lambda: jira.execute(args(command, key="PF-1", **kwargs), api, SETTINGS)


def writes(http):
    return [c for c in http.calls if c[0] != "GET"]


class PriorityUpdateTests(unittest.TestCase):
    def test_discovery_returns_only_priority_editing_info_read_only(self):
        edit = json.loads(json.dumps(EDIT))
        edit["fields"]["assignee"] = {"operations": ["set"], "secret": "never-output"}
        api, http, call = run("edit-metadata", [(200, IDENTITY), (200, edit)])
        result = call()
        self.assertEqual(result, {"key": "PF-1", "priority": {"editable": True, "allowedValues": [
            {"id": "2", "name": "High"}, {"id": "3", "name": "Medium"}]}})
        self.assertNotIn("never-output", json.dumps(result))
        self.assertTrue(http.calls[1][1].endswith("/issue/PF-1/editmeta"))
        self.assertEqual(writes(http), [])

    def test_discovery_reports_unavailable_priority_and_rejects_malformed(self):
        for edit in ({"fields": {}}, {"fields": {"priority": {"operations": ["add"]}}},
                     {"fields": {"priority": {"operations": []}}}):
            _, _, call = run("edit-metadata", [(200, IDENTITY), (200, edit)])
            with self.subTest(edit=edit):
                self.assertEqual(call()["priority"], {"editable": False, "allowedValues": []})
        malformed = [[], {}, {"fields": []}, {"fields": {"priority": []}},
                     {"fields": {"priority": {}}}, {"fields": {"priority": {"operations": "set"}}},
                     {"fields": {"priority": {"operations": [1]}}},
                     {"fields": {"priority": {"operations": ["set"]}}},
                     {"fields": {"priority": {"operations": ["set"], "allowedValues": []}}},
                     {"fields": {"priority": {"operations": ["set"], "allowedValues": ["2"]}}},
                     {"fields": {"priority": {"operations": ["set"], "allowedValues": [{"id": 2, "name": "High"}]}}},
                     {"fields": {"priority": {"operations": ["set"], "allowedValues": [{"id": "2?x=1", "name": "High"}]}}},
                     {"fields": {"priority": {"operations": ["set"], "allowedValues": [{"id": "2"}]}}}]
        for edit in malformed:
            _, http, call = run("edit-metadata", [(200, IDENTITY), (200, edit)])
            text = json.dumps(edit)
            expected = ("Invalid edit metadata response" if edit in ([], {}, {"fields": []})
                        else "Metadata IDs must be numeric strings" if "2?x=1" in text or '"id": 2,' in text
                        else "Invalid priority edit metadata")
            with self.subTest(edit=edit), self.assertRaisesRegex(jira.Failure, expected):
                call()
            self.assertEqual(writes(http), [])

    def test_valid_preview_and_apply_send_only_priority(self):
        with tempfile.TemporaryDirectory() as directory:
            file = write_input(directory, priorityId="3")
            for apply in (False, True):
                responses = [(200, IDENTITY), (200, EDIT), (200, FRESH)] + ([(204, {})] if apply else [])
                _, http, call = run("update", responses, input=file, apply=apply)
                result = call()
                self.assertEqual(len(writes(http)), int(apply))
                if apply:
                    self.assertEqual(writes(http)[0][:2], ("PUT", "https://pantry-test.atlassian.net/rest/api/3/issue/PF-1"))
                    self.assertEqual(writes(http)[0][3], {"fields": {"priority": {"id": "3"}}})
                    self.assertEqual(result["updated"], "PF-1")
                else:
                    self.assertEqual(result["fields"], {"priority": {"id": "3"}})

    def test_priority_can_combine_with_ordinary_fields(self):
        with tempfile.TemporaryDirectory() as directory:
            file = write_input(directory, summary="New", priorityId="2")
            _, http, call = run("update", [(200, IDENTITY), (200, EDIT), (200, FRESH), (204, {})], input=file, apply=True)
            call()
            self.assertEqual(writes(http)[0][3], {"fields": {"summary": "New", "priority": {"id": "2"}}})

    def test_unavailable_non_settable_or_malformed_metadata_never_previews_or_writes(self):
        allowed = EDIT["fields"]["priority"]["allowedValues"]
        cases = {"id outside allowed": (EDIT, "99", "Priority is not available for this issue"),
                 "no priority field": ({"fields": {}}, "2", "Priority cannot be set on this issue"),
                 "non-settable": ({"fields": {"priority": {"operations": ["add"], "allowedValues": allowed}}}, "2",
                                  "Priority cannot be set on this issue"),
                 "malformed": ({"fields": {"priority": {"operations": ["set"], "allowedValues": "2"}}}, "2",
                               "Invalid priority edit metadata"),
                 "not an object": ([], "2", "Invalid edit metadata response")}
        with tempfile.TemporaryDirectory() as directory:
            for name, (edit, priority, message) in cases.items():
                file = write_input(directory, priorityId=priority)
                for apply in (False, True):
                    _, http, call = run("update", [(200, IDENTITY), (200, edit)], input=file, apply=apply)
                    with self.subTest(case=name, apply=apply), self.assertRaisesRegex(jira.Failure, message):
                        call()
                    self.assertEqual(writes(http), [])

    def test_metadata_get_failures_cause_no_put(self):
        with tempfile.TemporaryDirectory() as directory:
            file = write_input(directory, priorityId="2")
            for status in (403, 404, 429, 500):
                _, http, call = run("update", [(200, IDENTITY), (status, {})], input=file, apply=True)
                with self.subTest(status=status), self.assertRaises(jira.Failure):
                    call()
                self.assertEqual(writes(http), [])
                self.assertEqual(len(http.calls), 2)

    def test_apply_rereads_metadata_without_retry_or_fallback(self):
        with tempfile.TemporaryDirectory() as directory:
            file = write_input(directory, priorityId="2")
            _, preview_http, preview = run("update", [(200, IDENTITY), (200, EDIT), (200, FRESH)], input=file, apply=False)
            preview()
            changed = {"fields": {"priority": {"operations": ["set"], "allowedValues": [{"id": "3", "name": "Medium"}]}}}
            _, http, call = run("update", [(200, IDENTITY), (200, changed), (200, FRESH)], input=file, apply=True)
            with self.assertRaisesRegex(jira.Failure, "Priority is not available for this issue"):
                call()
            self.assertEqual(len(http.calls), 2)
            self.assertEqual(writes(http), [])

    def test_metadata_transport_rate_limit_stops_without_put(self):
        with tempfile.TemporaryDirectory() as directory:
            file = write_input(directory, priorityId="2")
            for command, apply in (("edit-metadata", False), ("update", False), ("update", True)):
                _, http, call = run(command, [], input=file, apply=apply)
                with patch.object(http, "call", side_effect=[(200, IDENTITY), jira.RateLimited(45)]) as transport, \
                        self.subTest(command=command, apply=apply), self.assertRaises(jira.RateLimited) as caught:
                    call()
                self.assertEqual(caught.exception.retry_after, 45)
                self.assertEqual([c.args[0] for c in transport.call_args_list], ["GET", "GET"])

    def test_discovery_and_preview_work_with_writes_disabled_and_apply_is_guarded(self):
        with tempfile.TemporaryDirectory() as directory:
            file = write_input(directory, priorityId="3")

            def readonly():
                http = FakeHTTP([(200, IDENTITY), (200, EDIT), (200, FRESH)])
                api = jira.Jira(SECRETS, http=http, allow_writes=False)
                api.base = "https://pantry-test.atlassian.net/rest/api/3"
                return api, http

            api, http = readonly()
            self.assertTrue(jira.execute(args("edit-metadata", key="PF-1"), api, SETTINGS)["priority"]["editable"])
            self.assertEqual([c[0] for c in http.calls], ["GET", "GET"])
            api, http = readonly()
            result = jira.execute(args("update", key="PF-1", input=file, apply=False), api, SETTINGS)
            self.assertEqual(result["fields"], {"priority": {"id": "3"}})
            self.assertEqual([c[0] for c in http.calls], ["GET", "GET", "GET"])
            api, http = readonly()
            with self.assertRaisesRegex(jira.Failure, "Writes require explicit --apply authorization"):
                jira.execute(args("update", key="PF-1", input=file, apply=True), api, SETTINGS)
            self.assertEqual(writes(http), [])
            self.assertEqual([c[0] for c in http.calls], ["GET", "GET"])

    def test_identity_refusal_happens_before_editmeta(self):
        with tempfile.TemporaryDirectory() as directory:
            file = write_input(directory, priorityId="2")
            for identity in ({"key": "PF-9", "fields": {"project": {"key": "PF"}}},
                             {"key": "PF-1", "fields": {"project": {"key": "OTHER"}}}):
                for command in ("update", "edit-metadata"):
                    _, http, call = run(command, [(200, identity)], input=file, apply=True)
                    with self.subTest(identity=identity, command=command), self.assertRaises(jira.Failure):
                        call()
                    self.assertEqual(len(http.calls), 1)
        api, http = client([])
        with self.assertRaises(jira.Failure):
            jira.execute(args("edit-metadata", key="OTHER-1"), api, SETTINGS)
        self.assertEqual(http.calls, [])

    def test_priority_id_validation_and_unsupported_fields(self):
        with tempfile.TemporaryDirectory() as directory:
            for invalid in ({"priorityId": 2}, {"priorityId": "2?x=1"}, {"priorityId": "١"}, {"priorityId": ""},
                            {"priorityId": None}, {"priority": {"id": "2"}}, {"parentKey": "PF-2"},
                            {"parent": {"key": "PF-2"}}, {"priorityId": "2", "customfield_1": "x"}):
                file = write_input(directory, **invalid)
                _, http, call = run("update", [(200, IDENTITY)], input=file, apply=True)
                with self.subTest(invalid=invalid), self.assertRaises(jira.Failure):
                    call()
                self.assertEqual(writes(http), [])
                self.assertEqual(len(http.calls), 0)

    def test_ordinary_updates_do_not_read_editmeta(self):
        with tempfile.TemporaryDirectory() as directory:
            file = write_input(directory, summary="New", labels=["a"])
            for apply in (False, True):
                responses = [(200, IDENTITY), (200, FRESH)] + ([(204, {})] if apply else [])
                _, http, call = run("update", responses, input=file, apply=apply)
                call()
                self.assertFalse(any("editmeta" in c[1] for c in http.calls))
                self.assertEqual(len(writes(http)), int(apply))
                if apply:
                    self.assertEqual(writes(http)[0][3], {"fields": {"summary": "New", "labels": ["a"]}})

    def test_create_priority_is_unchanged(self):
        with tempfile.TemporaryDirectory() as directory:
            file = write_input(directory, summary="S", issueTypeId="20")
            api, http = client(metadata() + [(201, {"key": "PF-2"})])
            result = jira.execute(args("create", input=file, apply=True), api, SETTINGS)
            self.assertEqual(result["created"], "PF-2")
            self.assertNotIn("priority", writes(http)[0][3]["fields"])
            self.assertFalse(any("editmeta" in c[1] for c in http.calls))
            file = write_input(directory, summary="S", issueTypeId="20", priorityId="2")
            api, http = client(metadata() + [(201, {"key": "PF-2"})])
            jira.execute(args("create", input=file, apply=True), api, SETTINGS)
            self.assertEqual(writes(http)[0][3]["fields"]["priority"], {"id": "2"})
            self.assertFalse(any("editmeta" in c[1] for c in http.calls))

    def test_edit_metadata_command_accepts_no_apply_flag(self):
        with self.assertRaises(jira.Failure):
            jira.parser().parse_args(["edit-metadata", "PF-1", "--apply"])
        self.assertEqual(jira.parser().parse_args(["edit-metadata", "PF-1"]).command, "edit-metadata")


if __name__ == "__main__":
    unittest.main()
