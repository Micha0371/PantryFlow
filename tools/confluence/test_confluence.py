import argparse
from contextlib import redirect_stderr, redirect_stdout
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import confluence

SECRETS = {"site": "https://pantry-test.atlassian.net", "email": "fixture@example.test",
           "token": "fixture-secret-with-special+characters"}
CLOUD = "11111111-2222-3333-4444-555555555555"
SCOPED = "https://api.atlassian.com/ex/confluence/" + CLOUD + "/wiki/api/v2"
CLASSIC = SECRETS["site"] + "/wiki/api/v2"
SPACE = "777"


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

    @property
    def writes(self):
        return [c for c in self.calls if c[0] != "GET"]


def client(responses, writes=True):
    transport = FakeHTTP(responses)
    api = confluence.Confluence(SECRETS, http=transport, allow_writes=writes)
    api.base = CLASSIC
    return api, transport


def args(command, **kwargs):
    kwargs.setdefault("apply", False)
    return argparse.Namespace(command=command, **kwargs)


def page(ident="42", title="Runbook", version=3, space=SPACE, status="current", body=None, parent=None):
    item = {"id": ident, "status": status, "title": title, "spaceId": space, "parentId": parent,
            "version": {"number": version}}
    if body is not None:
        item["body"] = {"storage": {"representation": "storage", "value": body}}
    return item


class TempCase(unittest.TestCase):
    """Every test gets its own input directory and config path."""

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.root = Path(self.dir.name).resolve()
        for target, value in (("INPUT_DIR", self.root), ("CONFIG", self.root / "config.local.json")):
            patcher = patch.object(confluence, target, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def write(self, value, name="in.local.json", raw=None):
        path = self.root / name
        path.write_bytes(raw if raw is not None else json.dumps(value).encode("utf-8"))
        return str(path)


class RoutingTests(unittest.TestCase):
    def connect(self, responses, mode="auto"):
        transport = FakeHTTP(responses)
        api = confluence.Confluence(SECRETS, mode, http=transport)
        return api, transport

    def test_scoped_routes_use_api_gateway_and_unauthenticated_discovery(self):
        api, http = self.connect([(200, {"cloudId": CLOUD}), (200, {"results": []})])
        api.connect()
        self.assertEqual(api.mode, "scoped")
        self.assertEqual(http.calls[0], ("GET", SECRETS["site"] + "/_edge/tenant_info"))
        self.assertEqual(http.calls[1], ("GET", SCOPED + "/spaces?limit=1", api.auth))

    def test_classic_mode_skips_discovery(self):
        api, http = self.connect([(200, {"results": []})], "classic")
        api.connect()
        self.assertEqual(http.calls, [("GET", CLASSIC + "/spaces?limit=1", api.auth)])

    def test_auto_falls_back_only_on_401_and_403(self):
        for status in (401, 403):
            with self.subTest(status=status):
                api, http = self.connect([(200, {"cloudId": CLOUD}), (status, {}), (200, {"results": []})])
                api.connect()
                self.assertEqual((api.mode, api.base), ("classic", CLASSIC))
                self.assertEqual(len(http.calls), 3)

    def test_auto_never_falls_back_on_other_errors(self):
        for status in (404, 429, 500, 503):
            with self.subTest(status=status):
                api, http = self.connect([(200, {"cloudId": CLOUD}), (status, {})])
                with self.assertRaises(confluence.Failure):
                    api.connect()
                self.assertEqual(len(http.calls), 2)

    def test_explicit_scoped_never_falls_back(self):
        api, http = self.connect([(200, {"cloudId": CLOUD}), (401, {})], "scoped")
        with self.assertRaises(confluence.Failure):
            api.connect()
        self.assertEqual(len(http.calls), 2)

    def test_malformed_tenant_discovery_and_probe_are_rejected(self):
        for tenant in ({}, {"cloudId": "not-a-uuid"}, {"cloudId": 5}, []):
            with self.subTest(tenant=tenant):
                api, _ = self.connect([(200, tenant)])
                with self.assertRaises(confluence.Failure):
                    api.connect()
        for probe in ({}, {"results": "x"}, []):
            with self.subTest(probe=probe):
                api, _ = self.connect([(200, probe)], "classic")
                with self.assertRaises(confluence.Failure):
                    api.connect()

    def test_credential_targets_are_the_jira_targets(self):
        self.assertEqual(confluence.TARGETS, {"email": "OWN/PANTRYJIRA_EMAIL", "token": "OWN/PANTRYJIRA_API",
                                              "site": "OWN/PANTRYJIRA_BASEURL"})
        with self.assertRaises(confluence.Failure):
            confluence.credential("OWN/OTHER")

    def test_invalid_site_is_rejected(self):
        for site in ("http://x.atlassian.net", "https://evil.example/", "https://x.atlassian.net/wiki"):
            with self.subTest(site=site), self.assertRaises(confluence.Failure):
                confluence.Confluence({**SECRETS, "site": site}, http=FakeHTTP([]))


class WriteGuardTests(unittest.TestCase):
    def test_transport_denies_mutations_without_explicit_boolean_authorization(self):
        for enabled in (False, None, 1, "true"):
            api, http = client([], writes=enabled)
            for method, route in [("POST", "/pages"), ("PUT", "/pages/1"), ("DELETE", "/pages/1")]:
                with self.subTest(enabled=enabled, method=method), self.assertRaises(confluence.Failure):
                    api.call(method, route, {})
            self.assertEqual(http.calls, [])

    def test_unknown_methods_and_foreign_routes_are_rejected(self):
        api, http = client([])
        for method, route in [("PATCH", "/pages/1"), ("GET", "https://evil.example/x"), ("GET", "pages")]:
            with self.subTest(method=method, route=route), self.assertRaises(confluence.Failure):
                api.call(method, route)
        self.assertEqual(http.calls, [])

    def test_handlers_cannot_write_without_apply_flag_in_main(self):
        # main() derives write permission only from the exact --apply flag.
        path = None
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp).resolve() / "d.local.json"
            seen = []

            class Spy(confluence.Confluence):
                def __init__(self, secrets, mode="auto", http=None, allow_writes=False):
                    seen.append(allow_writes)
                    super().__init__(secrets, mode, FakeHTTP([]), allow_writes)

                def connect(self):
                    raise confluence.Failure("stop")

            for argv, expected in ((["delete", "5", "--version", "1"], False),
                                   (["delete", "5", "--version", "1", "--apply"], True),
                                   (["check"], False)):
                with patch.object(confluence, "Confluence", Spy), \
                        patch.object(confluence, "credential", lambda target: SECRETS["site"] if "BASE" in target else "a@b.c" if "EMAIL" in target else "tok"), \
                        patch.object(confluence, "config", lambda: {"space_id": SPACE}), \
                        patch.object(confluence.sys, "argv", ["confluence.py", *argv]), \
                        redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
                    confluence.main()
                self.assertIs(seen[-1], expected)
        self.assertIsNotNone(path)


class IdentityTests(unittest.TestCase):
    def test_noncanonical_ids_are_rejected(self):
        for value in ("0", "01", "-1", "1.5", "abc", "", " 1", "1 ", "٣", "1" * 21, 5, None, "1/../2", "1?x=1"):
            with self.subTest(value=value), self.assertRaises(confluence.Failure):
                confluence.numeric_id(value)
        self.assertEqual(confluence.numeric_id("12345"), "12345")

    def test_response_identity_must_match_request(self):
        api, _ = client([(200, page(ident="43", body="x"))])
        with self.assertRaises(confluence.Failure):
            confluence.fetch_page(api, SPACE, "42", with_body=True)

    def test_cross_space_pages_are_rejected_everywhere(self):
        api, _ = client([(200, page(space="999", body="x"))])
        with self.assertRaises(confluence.Failure):
            confluence.get_page(args("get", page_id="42"), api, SPACE)
        api, _ = client([(200, {"results": [page(), page(ident="9", space="999")]})])
        with self.assertRaises(confluence.Failure):
            confluence.list_pages(args("list", title=None, limit=5, cursor=None), api, SPACE)

    def test_only_current_pages_are_supported(self):
        for status in ("draft", "trashed", "archived", "deleted", None):
            with self.subTest(status=status):
                api, _ = client([(200, page(status=status))])
                with self.assertRaises(confluence.Failure):
                    confluence.fetch_page(api, SPACE, "42")

    def test_malformed_page_shapes_are_rejected(self):
        bad = [page(version=0), {**page(), "version": None}, {**page(), "version": {"number": "3"}},
               {**page(), "title": None}, {**page(), "parentId": "x"}, {**page(), "spaceId": 777}, []]
        for item in bad:
            with self.subTest(item=item):
                api, _ = client([(200, item)])
                with self.assertRaises(confluence.Failure):
                    confluence.fetch_page(api, SPACE, "42")

    def test_get_requires_storage_body(self):
        for body in (None, {"storage": {"representation": "atlas_doc_format", "value": "x"}},
                     {"storage": {"representation": "storage", "value": 5}}, {"storage": None}):
            with self.subTest(body=body):
                item = page()
                if body is not None:
                    item["body"] = body
                api, _ = client([(200, item)])
                with self.assertRaises(confluence.Failure):
                    confluence.fetch_page(api, SPACE, "42", with_body=True)


class ReadTests(unittest.TestCase):
    def test_get_returns_storage_body_with_own_url(self):
        api, http = client([(200, {**page(body="<p>hi</p>", parent="7"), "_links": {"webui": "https://evil.example/"}})])
        result = confluence.get_page(args("get", page_id="42"), api, SPACE)
        self.assertEqual(http.calls[0][1], CLASSIC + "/pages/42?body-format=storage")
        self.assertEqual(result["body"], "<p>hi</p>")
        self.assertEqual((result["version"], result["parentId"]), (3, "7"))
        self.assertTrue(result["url"].startswith(SECRETS["site"] + "/wiki/"))
        self.assertNotIn("evil", json.dumps(result))

    def test_list_builds_scoped_query_with_exact_title_and_cursor(self):
        api, http = client([(200, {"results": [page(title="A & B"), page(ident="43", title="a & b")],
                                   "_links": {"next": "https://evil.example/x?cursor=abc_-%3D&limit=2"}})])
        result = confluence.list_pages(args("list", title="A & B", limit=2, cursor="in-cur_1="), api, SPACE)
        url = http.calls[0][1]
        self.assertTrue(url.startswith(CLASSIC + "/pages?"))
        for part in ("space-id=777", "status=current", "limit=2", "title=A+%26+B", "cursor=in-cur_1%3D"):
            self.assertIn(part, url)
        self.assertEqual([p["id"] for p in result["pages"]], ["42"])
        self.assertEqual(result["omittedInexactTitles"], 1)
        self.assertEqual(result["nextCursor"], "abc_-=")
        self.assertEqual(len(http.calls), 1)

    def test_pagination_extracts_only_a_valid_cursor_and_never_follows(self):
        good = {"_links": {"next": "/wiki/api/v2/pages?cursor=ABC123&limit=5"}}
        self.assertEqual(confluence.next_cursor(good), "ABC123")
        self.assertIsNone(confluence.next_cursor({}))
        self.assertIsNone(confluence.next_cursor({"_links": {}}))
        for bad in ({"_links": []}, {"_links": {"next": 5}}, {"_links": {"next": "/x?limit=1"}},
                    {"_links": {"next": "/x?cursor=a&cursor=b"}}, {"_links": {"next": "/x?cursor=a%20b"}},
                    {"_links": {"next": "/x?cursor="}}, {"_links": {"next": "/x?cursor=" + "a" * 1001}},
                    {"_links": {"next": "/x?cursor=" + "a" * 5000}}):
            with self.subTest(bad=bad), self.assertRaises(confluence.Failure):
                confluence.next_cursor(bad)

    def test_invalid_cursor_and_title_arguments_never_reach_the_network(self):
        # Cursors are opaque: only whitespace, query delimiters, control characters,
        # empty and oversized values are refused.
        for cursor in ("a b", "a&b", "a#b", "a%20b", "", "a" * 1001, "a\nb"):
            with self.subTest(cursor=cursor), self.assertRaises(confluence.Failure):
                confluence.parser().parse_args(["list", "--cursor", cursor])
        api, http = client([])
        with self.assertRaises(confluence.Failure):
            confluence.list_pages(args("list", title="  ", limit=5, cursor=None), api, SPACE)
        self.assertEqual(http.calls, [])

    def test_opaque_cursor_with_path_like_characters_is_encoded_not_interpreted(self):
        # "../x" is a legitimate opaque value; it must only ever travel percent-encoded in the query.
        self.assertEqual(confluence.parser().parse_args(["list", "--cursor", "../x"]).cursor, "../x")
        api, http = client([(200, {"results": []}), (200, {"results": []})])
        confluence.list_pages(args("list", title=None, limit=5, cursor="../x+/="), api, SPACE)
        confluence.list_spaces(args("spaces", limit=5, cursor="../x+/="), api)
        for call in http.calls:
            self.assertTrue(call[1].endswith("cursor=..%2Fx%2B%2F%3D"), call[1])
            self.assertEqual(call[1].count("/pages/") + call[1].count("/spaces/"), 0)

    def test_spaces_listing_and_check(self):
        api, http = client([(200, {"results": [{"id": "5", "key": "ENG", "name": "Eng", "type": "global",
                                               "status": "current", "secret": "x"}],
                                   "_links": {"next": "/wiki/api/v2/spaces?cursor=nx"}})])
        result = confluence.list_spaces(args("spaces", limit=10, cursor="c1"), api)
        self.assertEqual(http.calls[0][1], CLASSIC + "/spaces?limit=10&cursor=c1")
        self.assertEqual(result["nextCursor"], "nx")
        self.assertNotIn("secret", json.dumps(result))
        api, _ = client([(200, {"id": "999", "key": "X"})])
        with self.assertRaises(confluence.Failure):
            confluence.check_connection(api, "5")
        api, _ = client([(200, {"results": [{"id": "5", "key": "ENG"}]})])
        self.assertFalse(confluence.check_connection(api, None)["spaceConfigured"])


class CreateTests(TempCase):
    def test_preview_sends_no_mutation_and_shows_payload(self):
        path = self.write({"title": " New page ", "body": "<p>x</p>"})
        api, http = client([])
        result = confluence.create_page(args("create", input=path), api, SPACE)
        self.assertEqual(result, {"preview": True, "operation": "create", "payload": {
            "spaceId": SPACE, "status": "current", "title": "New page",
            "body": {"representation": "storage", "value": "<p>x</p>"}}})
        self.assertEqual(http.calls, [])

    def test_apply_posts_exact_payload_with_parent(self):
        path = self.write({"title": "Child", "body": "<p>x</p>", "parentId": "7"})
        api, http = client([(200, page(ident="7", title="Parent")),
                            (200, page(ident="50", title="Child", version=1, parent="7"))])
        result = confluence.create_page(args("create", input=path, apply=True), api, SPACE)
        self.assertEqual(http.calls[0][:2], ("GET", CLASSIC + "/pages/7"))
        method, url, _, body = http.calls[1]
        self.assertEqual((method, url), ("POST", CLASSIC + "/pages"))
        self.assertEqual(body, {"spaceId": SPACE, "status": "current", "title": "Child", "parentId": "7",
                                "body": {"representation": "storage", "value": "<p>x</p>"}})
        self.assertEqual((result["created"], result["version"]), ("50", 1))

    def test_parent_in_other_space_or_not_current_is_rejected_before_write(self):
        path = self.write({"title": "Child", "body": "", "parentId": "7"})
        for parent in (page(ident="7", space="9"), page(ident="7", status="draft"), page(ident="8")):
            with self.subTest(parent=parent):
                api, http = client([(200, parent)])
                with self.assertRaises(confluence.Failure):
                    confluence.create_page(args("create", input=path, apply=True), api, SPACE)
                self.assertEqual(http.writes, [])

    def test_malformed_or_mismatched_success_is_an_unknown_outcome(self):
        path = self.write({"title": "T", "body": "b"})
        for response in ((200, {}), (200, page(ident="05", title="T", version=1)),
                         (200, page(title="Other", version=1)), (200, page(title="T", version=2)),
                         (200, page(title="T", version=1, space="9")), (200, []), (200, page(title="T", version=1, status="draft"))):
            with self.subTest(response=response):
                api, _ = client([response])
                with self.assertRaises(confluence.WriteOutcomeUnknown):
                    confluence.create_page(args("create", input=path, apply=True), api, SPACE)

    def test_server_error_timeout_and_crash_after_request_are_unknown(self):
        path = self.write({"title": "T", "body": "b"})
        for response in ((500, {}), (503, {}), (408, {}), confluence.Failure("net"), OSError("x"), RuntimeError("x")):
            with self.subTest(response=response):
                api, http = client([response])
                with self.assertRaises(confluence.WriteOutcomeUnknown):
                    confluence.create_page(args("create", input=path, apply=True), api, SPACE)
                self.assertEqual(len(http.calls), 1)

    def test_definite_rejections_are_not_unknown(self):
        path = self.write({"title": "T", "body": "b"})
        for status in (400, 401, 403, 404, 409):
            with self.subTest(status=status):
                api, _ = client([(status, {})])
                with self.assertRaises(confluence.Failure) as ctx:
                    confluence.create_page(args("create", input=path, apply=True), api, SPACE)
                self.assertNotIsInstance(ctx.exception, confluence.WriteOutcomeUnknown)
                self.assertIn(str(status), str(ctx.exception))

    def test_rate_limit_is_classified_with_bounded_retry_after(self):
        path = self.write({"title": "T", "body": "b"})
        api, _ = client([confluence.core.RateLimited(30)])
        with self.assertRaises(confluence.RateLimited) as ctx:
            confluence.create_page(args("create", input=path, apply=True), api, SPACE)
        self.assertEqual(ctx.exception.retry_after, 30)
        self.assertIn("Confluence", str(ctx.exception))

    def test_invalid_inputs(self):
        cases = [{"title": "T"}, {"body": "b"}, {"title": "T", "body": "b", "spaceId": "9"},
                 {"title": "T", "body": "b", "status": "draft"}, {"title": "T", "body": "b", "expectedVersion": 1},
                 {"title": "", "body": "b"}, {"title": "a\nb", "body": "b"}, {"title": "x" * 256, "body": "b"},
                 {"title": "T", "body": 5}, {"title": "T", "body": "x" * 90001}, {"title": "T", "body": "b", "parentId": "07"},
                 {"title": 1, "body": "b"}, [], "text"]
        for value in cases:
            with self.subTest(value=str(value)[:40]):
                path = self.write(value)
                with self.assertRaises(confluence.Failure):
                    confluence.page_input(path, create=True)


class UpdateTests(TempCase):
    def test_preview_shows_next_version_and_does_not_write(self):
        path = self.write({"title": "Renamed", "expectedVersion": 3})
        api, http = client([(200, page(body="<p>old</p>"))])
        result = confluence.update_page(args("update", page_id="42", input=path), api, SPACE)
        self.assertEqual((result["currentVersion"], result["newVersion"]), (3, 4))
        self.assertEqual(http.writes, [])
        self.assertEqual(result["payload"]["body"]["value"], "<p>old</p>")

    def test_apply_puts_required_fields_and_increments_version(self):
        path = self.write({"body": "<p>new</p>", "expectedVersion": 3})
        api, http = client([(200, page(body="<p>old</p>")), (200, page(version=4))])
        result = confluence.update_page(args("update", page_id="42", input=path, apply=True), api, SPACE)
        method, url, _, body = http.calls[1]
        self.assertEqual((method, url), ("PUT", CLASSIC + "/pages/42"))
        self.assertEqual(body, {"id": "42", "status": "current", "title": "Runbook",
                                "body": {"representation": "storage", "value": "<p>new</p>"},
                                "version": {"number": 4}})
        self.assertNotIn("parentId", body)
        self.assertEqual((result["updated"], result["version"]), ("42", 4))

    def test_apply_rereads_state_and_rejects_stale_version_without_writing(self):
        path = self.write({"title": "Renamed", "expectedVersion": 3})
        api, http = client([(200, page(version=4, body="b"))])
        with self.assertRaises(confluence.StaleVersion):
            confluence.update_page(args("update", page_id="42", input=path, apply=True), api, SPACE)
        self.assertEqual(http.writes, [])
        self.assertEqual(len(http.calls), 1)

    def test_parent_moves_and_other_fields_are_rejected(self):
        for extra in ({"parentId": "9"}, {"spaceId": "9"}, {"status": "trashed"}, {"id": "42"}, {"version": 4}):
            with self.subTest(extra=extra):
                path = self.write({"title": "T", "expectedVersion": 1, **extra})
                with self.assertRaises(confluence.Failure):
                    confluence.page_input(path, create=False)

    def test_expected_version_is_required_and_strict(self):
        for value in ({"title": "T"}, {"title": "T", "expectedVersion": "3"}, {"title": "T", "expectedVersion": 0},
                      {"title": "T", "expectedVersion": True}, {"title": "T", "expectedVersion": 1.0},
                      {"expectedVersion": 3}):
            with self.subTest(value=value), self.assertRaises(confluence.Failure):
                confluence.page_input(self.write(value), create=False)

    def test_noop_update_is_rejected(self):
        path = self.write({"title": "Runbook", "body": "same", "expectedVersion": 3})
        api, http = client([(200, page(body="same"))])
        with self.assertRaises(confluence.Failure):
            confluence.update_page(args("update", page_id="42", input=path, apply=True), api, SPACE)
        self.assertEqual(http.writes, [])

    def test_cross_space_target_is_rejected_before_write(self):
        path = self.write({"title": "T", "expectedVersion": 3})
        api, http = client([(200, page(space="9", body="b"))])
        with self.assertRaises(confluence.Failure):
            confluence.update_page(args("update", page_id="42", input=path, apply=True), api, SPACE)
        self.assertEqual(http.writes, [])

    def test_wrong_version_in_success_response_is_unknown(self):
        path = self.write({"title": "T", "expectedVersion": 3})
        for response in ((200, page(version=3, title="T")), (200, page(version=4, title="Other")), (200, {}), (200, [])):
            with self.subTest(response=response):
                api, _ = client([(200, page(body="b")), response])
                with self.assertRaises(confluence.WriteOutcomeUnknown):
                    confluence.update_page(args("update", page_id="42", input=path, apply=True), api, SPACE)

    def test_409_conflict_is_a_definite_rejection(self):
        path = self.write({"title": "T", "expectedVersion": 3})
        api, _ = client([(200, page(body="b")), (409, {})])
        with self.assertRaises(confluence.Failure) as ctx:
            confluence.update_page(args("update", page_id="42", input=path, apply=True), api, SPACE)
        self.assertNotIsInstance(ctx.exception, confluence.WriteOutcomeUnknown)


class DeleteTests(unittest.TestCase):
    def test_preview_does_not_delete(self):
        api, http = client([(200, page())])
        result = confluence.delete_page(args("delete", page_id="42", version=3), api, SPACE)
        self.assertEqual((result["preview"], result["destination"]), (True, "trash"))
        self.assertEqual(http.writes, [])

    def test_apply_deletes_without_purge_or_draft_parameters(self):
        api, http = client([(200, page()), (204, {})])
        result = confluence.delete_page(args("delete", page_id="42", version=3, apply=True), api, SPACE)
        self.assertEqual(http.calls[1][:2], ("DELETE", CLASSIC + "/pages/42"))
        self.assertNotIn("?", http.calls[1][1])
        self.assertEqual(result, {"trashed": "42", "version": 3})

    def test_stale_version_blocks_delete(self):
        api, http = client([(200, page(version=5))])
        with self.assertRaises(confluence.StaleVersion):
            confluence.delete_page(args("delete", page_id="42", version=3, apply=True), api, SPACE)
        self.assertEqual(http.writes, [])

    def test_drafts_trashed_and_cross_space_pages_are_never_deleted(self):
        for item in (page(status="draft"), page(status="trashed"), page(space="9")):
            with self.subTest(item=item):
                api, http = client([(200, item)])
                with self.assertRaises(confluence.Failure):
                    confluence.delete_page(args("delete", page_id="42", version=3, apply=True), api, SPACE)
                self.assertEqual(http.writes, [])

    def test_delete_requires_version_and_ids_are_validated(self):
        for argv in (["delete", "42"], ["delete", "42", "--version", "0"], ["delete", "42", "--version", "x"],
                     ["delete", "042", "--version", "1"], ["delete", "42", "--version", "1", "--purge"],
                     ["delete", "42", "--version", "1", "--draft"]):
            with self.subTest(argv=argv), self.assertRaises(confluence.Failure):
                confluence.parser().parse_args(argv)

    def test_delete_failures_are_classified(self):
        for response, unknown in ((500, True), (404, False), (403, False)):
            with self.subTest(response=response):
                api, _ = client([(200, page()), (response, {})])
                expected = confluence.WriteOutcomeUnknown if unknown else confluence.Failure
                with self.assertRaises(expected) as ctx:
                    confluence.delete_page(args("delete", page_id="42", version=3, apply=True), api, SPACE)
                self.assertEqual(isinstance(ctx.exception, confluence.WriteOutcomeUnknown), unknown)


class TransportConversionTests(unittest.TestCase):
    """ConfluenceHTTP over a mocked core.HTTP.call: no socket is ever opened."""

    def call(self, effect):
        http = confluence.ConfluenceHTTP()
        with patch.object(confluence.core.HTTP, "call", side_effect=effect) as base:
            return http.call("GET", CLASSIC + "/pages/1", "auth"), base

    def test_success_passes_through_unchanged(self):
        result, base = self.call([(200, {"ok": True})])
        self.assertEqual(result, (200, {"ok": True}))
        base.assert_called_once_with("GET", CLASSIC + "/pages/1", "auth", None)

    def test_core_failure_becomes_fixed_confluence_message_without_detail(self):
        with self.assertRaises(confluence.Failure) as ctx:
            self.call(confluence.core.Failure("Jira request failed " + SECRETS["token"]))
        self.assertIn("Confluence request failed", str(ctx.exception))
        self.assertNotIn(SECRETS["token"], str(ctx.exception))
        self.assertNotIn("Jira", str(ctx.exception))
        self.assertIsNone(ctx.exception.__cause__)

    def test_core_rate_limit_becomes_confluence_rate_limit_with_retry_after(self):
        for seconds in (30, None):
            with self.subTest(seconds=seconds), self.assertRaises(confluence.RateLimited) as ctx:
                self.call(confluence.core.RateLimited(seconds))
            self.assertEqual(ctx.exception.retry_after, seconds)
            self.assertIn("Confluence", str(ctx.exception))
            self.assertNotIn("Jira", str(ctx.exception))

    def test_confluence_rate_limit_is_not_rewrapped(self):
        original = confluence.RateLimited(5)
        with self.assertRaises(confluence.RateLimited) as ctx:
            self.call(original)
        self.assertIs(ctx.exception, original)

    def test_error_statuses_are_returned_for_the_caller_to_classify(self):
        for status in (404, 429, 500):
            with self.subTest(status=status):
                result, base = self.call([(status, {})])
                self.assertEqual(result, (status, {}))
                self.assertEqual(base.call_count, 1)

    def test_rate_limit_through_the_client_is_not_retried_and_not_unknown_for_writes(self):
        http = confluence.ConfluenceHTTP()
        api = confluence.Confluence(SECRETS, http=http, allow_writes=True)
        api.base = CLASSIC
        with patch.object(confluence.core.HTTP, "call", side_effect=confluence.core.RateLimited(9)) as base:
            with self.assertRaises(confluence.RateLimited) as ctx:
                api.call("POST", "/pages", {"title": "T"})
        self.assertEqual((ctx.exception.retry_after, base.call_count), (9, 1))
        self.assertNotIsInstance(ctx.exception, confluence.WriteOutcomeUnknown)

    def test_transport_failure_on_a_write_is_unknown_and_never_retried(self):
        http = confluence.ConfluenceHTTP()
        api = confluence.Confluence(SECRETS, http=http, allow_writes=True)
        api.base = CLASSIC
        with patch.object(confluence.core.HTTP, "call", side_effect=confluence.core.Failure("x")) as base:
            with self.assertRaises(confluence.WriteOutcomeUnknown):
                api.call("DELETE", "/pages/42")
        self.assertEqual(base.call_count, 1)


class WriteRedirectTests(TempCase):
    """A redirect on a mutation is a definite rejection: never followed, never retried."""

    def assert_definite(self, ctx, http, status):
        self.assertNotIsInstance(ctx.exception, confluence.WriteOutcomeUnknown)
        self.assertIn("HTTP " + str(status), str(ctx.exception))
        self.assertEqual(len(http.writes), 1)

    def test_redirects_on_create_are_rejected_without_retry(self):
        path = self.write({"title": "T", "body": "b"})
        for status in (301, 302, 303, 307, 308):
            with self.subTest(status=status):
                api, http = client([(status, {})])
                with self.assertRaises(confluence.Failure) as ctx:
                    confluence.create_page(args("create", input=path, apply=True), api, SPACE)
                self.assert_definite(ctx, http, status)
                self.assertEqual(len(http.calls), 1)

    def test_redirects_on_update_are_rejected_without_retry(self):
        path = self.write({"title": "Renamed", "expectedVersion": 3})
        for status in (301, 302, 307, 308):
            with self.subTest(status=status):
                api, http = client([(200, page(body="b")), (status, {})])
                with self.assertRaises(confluence.Failure) as ctx:
                    confluence.update_page(args("update", page_id="42", input=path, apply=True), api, SPACE)
                self.assert_definite(ctx, http, status)
                self.assertEqual(len(http.calls), 2)

    def test_redirects_on_delete_are_rejected_without_retry(self):
        for status in (301, 302, 307, 308):
            with self.subTest(status=status):
                api, http = client([(200, page()), (status, {})])
                with self.assertRaises(confluence.Failure) as ctx:
                    confluence.delete_page(args("delete", page_id="42", version=3, apply=True), api, SPACE)
                self.assert_definite(ctx, http, status)
                self.assertEqual(len(http.calls), 2)

    def test_real_transport_never_follows_redirects(self):
        handler = [h for h in confluence.ConfluenceHTTP().opener.handlers
                   if isinstance(h, confluence.core.NoRedirect)]
        self.assertEqual(len(handler), 1)
        self.assertIsNone(handler[0].redirect_request(None, None, 307, "", {}, "https://evil.example/x"))


class InputFileTests(TempCase):
    def test_only_local_json_inside_the_tool_directory(self):
        with tempfile.TemporaryDirectory() as outside:
            elsewhere = Path(outside).resolve() / "x.local.json"
            elsewhere.write_text("{}", encoding="utf-8")
            for path in (str(elsewhere), str(self.root / ".." / "x.local.json"), str(self.root / "plain.json"),
                         str(self.root / "sub" / ".." / ".." / elsewhere.name)):
                with self.subTest(path=path), self.assertRaises(confluence.Failure) as ctx:
                    confluence.read_input(path)
                self.assertIn("tools/confluence", str(ctx.exception))

    def test_symlink_escaping_the_directory_is_refused(self):
        with tempfile.TemporaryDirectory() as outside:
            target = Path(outside).resolve() / "secret.local.json"
            target.write_text('{"a": 1}', encoding="utf-8")
            link = self.root / "link.local.json"
            try:
                os.symlink(target, link)
            except (OSError, NotImplementedError):
                self.skipTest("symlinks unavailable")
            with self.assertRaises(confluence.Failure) as ctx:
                confluence.read_input(str(link))
            self.assertIn("tools/confluence", str(ctx.exception))

    def test_bom_oversize_missing_and_invalid_json(self):
        self.assertEqual(confluence.read_input(self.write(None, raw=b"\xef\xbb\xbf" + b'{"a": 1}')), {"a": 1})
        messages = set()
        for raw in (b"{" + b" " * 100_001 + b"}", b"not json", b"[1]", b'{"a":1,"a":2}', b"\xff\xfe\x00", b"[" * 100000):
            with self.subTest(raw=raw[:12]), self.assertRaises(confluence.Failure) as ctx:
                confluence.read_input(self.write(None, raw=raw))
            messages.add(str(ctx.exception))
        self.assertIn("Input file exceeds 100 KB", messages)
        self.assertIn("Input must be a UTF-8 JSON object", messages)
        with self.assertRaises(confluence.Failure) as ctx:
            confluence.read_input(str(self.root / "missing.local.json"))
        self.assertEqual(str(ctx.exception), "Input file not found or not readable")
        (self.root / "dir.local.json").mkdir()
        with self.assertRaises(confluence.Failure):
            confluence.read_input(str(self.root / "dir.local.json"))

    def test_error_messages_do_not_echo_input_content(self):
        path = self.write({"title": "T", "body": "b", "leak-me-SECRET": 1})
        with self.assertRaises(confluence.Failure) as ctx:
            confluence.page_input(path, create=True)
        self.assertNotIn("SECRET", str(ctx.exception))


class ProcessTests(TempCase):
    CREDS = {"OWN/PANTRYJIRA_EMAIL": SECRETS["email"], "OWN/PANTRYJIRA_API": SECRETS["token"],
             "OWN/PANTRYJIRA_BASEURL": SECRETS["site"]}

    def run_main(self, argv, http):
        class Fixture(confluence.Confluence):
            def __init__(self, secrets, mode="auto", _http=None, allow_writes=False):
                super().__init__(secrets, mode, http, allow_writes)

        out, err = io.StringIO(), io.StringIO()
        with patch.object(confluence, "Confluence", Fixture), \
                patch.object(confluence, "credential", lambda target: self.CREDS[target]), \
                patch.object(confluence.sys, "argv", ["confluence.py", *argv]), \
                redirect_stdout(out), redirect_stderr(err):
            code = confluence.main()
        return code, out.getvalue(), err.getvalue()

    def test_invalid_arguments_do_not_echo_secrets_or_read_credentials(self):
        err, out = io.StringIO(), io.StringIO()
        with patch.object(confluence.sys, "argv", ["confluence.py", "check", "--token", SECRETS["token"]]), \
                patch.object(confluence, "credential") as read, redirect_stdout(out), redirect_stderr(err):
            self.assertEqual(confluence.main(), 1)
        read.assert_not_called()
        self.assertNotIn(SECRETS["token"], err.getvalue())
        self.assertNotIn("Traceback", err.getvalue())

    def test_abbreviated_apply_is_not_authorization(self):
        for command in (["create", "--input", "f.local.json"], ["update", "1", "--input", "f.local.json"],
                        ["delete", "1", "--version", "1"]):
            for flag in ("--a", "--app", "--apply=true"):
                with self.subTest(command=command[0], flag=flag), self.assertRaises(confluence.Failure):
                    confluence.parser().parse_args([*command, flag])
            self.assertFalse(confluence.parser().parse_args(command).apply)
            self.assertTrue(confluence.parser().parse_args([*command, "--apply"]).apply)

    def test_end_to_end_list_redacts_secrets_and_is_ascii(self):
        (self.root / "config.local.json").write_text(json.dumps({"space_id": SPACE, "auth_mode": "classic"}))
        leaky = page(title="Tok " + SECRETS["token"] + " ä")
        http = FakeHTTP([(200, {"results": []}), (200, {"results": [leaky]})])
        code, out, err = self.run_main(["list"], http)
        self.assertEqual((code, err), (0, ""))
        self.assertNotIn(SECRETS["token"], out)
        self.assertIn("[REDACTED]", out)
        self.assertTrue(out.isascii())
        self.assertEqual(http.writes, [])

    def test_failures_are_fixed_json_without_tracebacks_or_raw_http(self):
        (self.root / "config.local.json").write_text(json.dumps({"space_id": SPACE, "auth_mode": "classic"}))
        for responses, code_name in (([(200, {"results": []}), RuntimeError("boom " + SECRETS["token"])], None),
                                     ([(200, {"results": []}), confluence.core.RateLimited(7)], "rate_limited"),
                                     ([(401, {"message": SECRETS["token"]})], None)):
            with self.subTest(code=code_name):
                code, out, err = self.run_main(["list"], FakeHTTP(responses))
                self.assertEqual((code, out), (1, ""))
                self.assertNotIn(SECRETS["token"], err)
                self.assertNotIn("Traceback", err)
                payload = json.loads(err)
                self.assertEqual(payload.get("code"), code_name)
                if code_name:
                    self.assertEqual(payload["retryAfterSeconds"], 7)

    def test_write_outcome_unknown_and_stale_codes_reach_the_user(self):
        (self.root / "config.local.json").write_text(json.dumps({"space_id": SPACE, "auth_mode": "classic"}))
        _, _, err = self.run_main(["delete", "42", "--version", "3", "--apply"],
                                  FakeHTTP([(200, {"results": []}), (200, page()), (500, {})]))
        self.assertEqual(json.loads(err)["code"], "write_outcome_unknown")
        _, _, err = self.run_main(["delete", "42", "--version", "2", "--apply"],
                                  FakeHTTP([(200, {"results": []}), (200, page())]))
        self.assertEqual(json.loads(err)["code"], "stale_version")

    def test_preview_via_main_performs_no_write_even_with_hostile_server(self):
        (self.root / "config.local.json").write_text(json.dumps({"space_id": SPACE, "auth_mode": "classic"}))
        http = FakeHTTP([(200, {"results": []}), (200, page())])
        code, out, _ = self.run_main(["delete", "42", "--version", "3"], http)
        self.assertEqual(code, 0)
        self.assertTrue(json.loads(out)["preview"])
        self.assertEqual(http.writes, [])

    def test_space_must_be_configured_for_page_commands(self):
        code, _, err = self.run_main(["list"], FakeHTTP([(200, {"results": []})]))
        self.assertEqual(code, 1)
        self.assertIn("Configure a space", err)

    def test_missing_space_rejects_every_page_command_before_credentials_or_network(self):
        for argv in (["list"], ["get", "42"], ["create", "--input", "x.local.json", "--apply"],
                     ["update", "42", "--input", "x.local.json", "--apply"],
                     ["delete", "42", "--version", "1", "--apply"]):
            with self.subTest(command=argv[0]):
                http = FakeHTTP([])
                err, out = io.StringIO(), io.StringIO()
                original = confluence.Confluence
                Fixture = type("Fixture", (original,), {
                    "__init__": lambda s, secrets, mode="auto", _h=None, allow_writes=False:
                        original.__init__(s, secrets, mode, http, allow_writes)})
                with patch.object(confluence, "Confluence", Fixture), \
                        patch.object(confluence, "credential") as read, \
                        patch.object(confluence.sys, "argv", ["confluence.py", *argv]), \
                        redirect_stdout(out), redirect_stderr(err):
                    code = confluence.main()
                self.assertEqual((code, out.getvalue()), (1, ""))
                self.assertIn("Configure a space first", err.getvalue())
                read.assert_not_called()
                self.assertEqual(http.calls, [])

    def test_configure_writes_only_nonsecret_settings_without_network(self):
        out = io.StringIO()
        with patch.object(confluence.sys, "argv", ["confluence.py", "configure", "--space-id", "123", "--auth-mode", "scoped"]), \
                patch.object(confluence, "credential") as read, redirect_stdout(out):
            self.assertEqual(confluence.main(), 0)
        read.assert_not_called()
        self.assertEqual(json.loads((self.root / "config.local.json").read_text()),
                         {"space_id": "123", "auth_mode": "scoped"})
        for bad in ("abc", "0", "012", "1.5", "-3"):
            with self.subTest(bad=bad), self.assertRaises(confluence.Failure):
                confluence.parser().parse_args(["configure", "--space-id", bad])

    def test_config_validation(self):
        cfg = self.root / "config.local.json"
        self.assertEqual(confluence.config(), {"auth_mode": "auto"})
        for bad in ('{"space_id": 5}', '{"space_id": "ENG"}', '{"auth_mode": "x"}', '{"token": "t"}', "[]", "nope"):
            with self.subTest(bad=bad):
                cfg.write_text(bad)
                with self.assertRaises(confluence.Failure) as ctx:
                    confluence.config()
                self.assertEqual(str(ctx.exception), "Invalid config.local.json; use only space_id and auth_mode")
        cfg.write_text('{"space_id": "9", "auth_mode": "scoped"}')
        self.assertEqual(confluence.config()["space_id"], "9")


class DocumentationTests(unittest.TestCase):
    def test_example_config_is_valid_and_gitignored(self):
        home = Path(confluence.__file__).resolve().parent
        example = json.loads((home / "config.example.json").read_text())
        self.assertEqual(set(example), {"space_id", "auth_mode"})
        confluence.numeric_id(example["space_id"])
        ignored = (home / ".gitignore").read_text().split()
        self.assertTrue({"config.local.json", "*.local.json"} <= set(ignored))


if __name__ == "__main__":
    unittest.main()
