"""KAN-5: ledger-backed write pipeline, reconciliation and retries (fixture-only; no network)."""
from contextlib import redirect_stderr, redirect_stdout
import http.server
import io
import json
import sqlite3
import threading
import unittest
from unittest.mock import patch
import uuid

import jira
import jira_ledger
from test_jira import (ACCOUNT, FRESH, IDENTITY, SECRETS, UPDATED, FakeHTTP, args, client,
                       setUpModule, tearDownModule, standard_creation_metadata)
from test_ledger import NOW, SCOPE, SETTINGS, Base

LATER = "2026-11-12T02:00:00.000+0100"


def fresh(updated, key="PF-1"):
    return {"key": key, "fields": {"updated": updated}}


def marker_comment(op, author=ACCOUNT, comment_id="501", text="Done"):
    return {"id": comment_id, "author": {"accountId": author}, "body": jira.plain_adf(text + "\npf-op:" + op)}


def comments_page(*comments, start=0, total=None):
    return (200, {"comments": list(comments), "startAt": start,
                  "total": start + len(comments) if total is None else total})


ID = (200, IDENTITY)  # the canonical identity read that now precedes every comment read


def search_hit(op, key="PF-2", creator=ACCOUNT, project="PF"):
    return (200, {"issues": [{"key": key, "fields": {"labels": ["x", jira.marker_label(op)],
                                                     "project": {"key": project},
                                                     "creator": {"accountId": creator}}}], "isLast": True})


NO_HIT = (200, {"issues": [], "isLast": True})


class WriteBase(Base):
    def setUp(self):
        super().setUp()
        self.now = [NOW]
        self.clock = lambda: self.now[0]

    def write_input(self, name, value):
        path = self.inputs / (name + ".local.json")
        path.write_text(json.dumps(value), encoding="utf-8")
        return str(path)

    def create_input(self, summary="Task"):
        return self.write_input("create", {"summary": summary, "issueTypeId": "10"})

    def update_input(self, summary="Changed"):
        return self.write_input("update", {"summary": summary})

    def run_command(self, command, responses):
        api, http = self.api(responses)
        self.http = http
        return jira.execute(command, api, SETTINGS)

    def comment(self, responses, text="Done", key="PF-1", **extra):
        command = args("comment", key=key, input=self.comment_input(text), apply=True, **extra)
        return command, self.run_command(command, responses)

    def unknown_comment(self, text="Done", key="PF-1"):
        command = args("comment", key=key, input=self.comment_input(text), apply=True)
        with self.assertRaises(jira.WriteOutcomeUnknown):
            self.run_command(command, [(200, {"key": key, "fields": {"project": {"key": "PF"}}}), (500, {})])
        return command.operation_id

    def reconcile(self, op, outcome, responses, apply=False, attest=False, issue=None, comment_id=None, writes=False):
        api, http = self.api(responses)
        api.allow_writes = writes
        self.http = http
        command = args("reconcile", operation=op, outcome=outcome, apply=apply, attest_not_applied=attest,
                       issue=issue, comment_id=comment_id)
        return jira.execute(command, api, SETTINGS)

    def status(self, op):
        return next(r["status"] for r in self.rows() if r["op_id"] == op)

    def run_main(self, argv, responses=()):
        """The real main(), with fixture credentials, transport, an injected host-state root and the
        fixture clock (each call is a fresh process; only the ledger carries state across calls)."""
        http = FakeHTTP(list(responses))
        self.connects = 0

        def connect(api):
            self.connects += 1
            api.base, api.account_id = SECRETS["site"] + "/rest/api/3", ACCOUNT

        out, err = io.StringIO(), io.StringIO()
        with patch.object(jira.sys, "argv", ["jira.py", *argv]), patch.object(jira, "config", return_value=SETTINGS), \
                patch.object(jira, "credential", side_effect=lambda t: SECRETS[next(k for k, v in jira.TARGETS.items() if v == t)]), \
                patch.object(jira, "HTTP", lambda: http), patch.object(jira.Jira, "connect", connect), \
                patch.object(jira_ledger, "default_state_root", lambda: self.root), \
                patch.object(jira.time, "time", self.clock), \
                redirect_stdout(out), redirect_stderr(err):
            code = jira.main()
        self.http = http
        return code, out.getvalue(), err.getvalue(), http

    def assertRefused(self, code, call):
        with self.assertRaises(jira.Refused) as caught:
            call()
        self.assertEqual(caught.exception.code, code)
        return caught.exception

    def methods(self):
        return [c[0] for c in self.http.calls]


class PipelineTests(WriteBase):
    def test_intent_is_durable_before_the_single_send_and_the_result_is_stored_before_success(self):
        api, http = self.api([(200, IDENTITY), (201, {"id": "10042"})])
        command = args("comment", key="PF-1", input=self.comment_input(), apply=True)
        seen, original = [], http.call

        def spy(method, url, auth=None, body=None):
            if method == "POST":
                with jira_ledger.open_reader(self.root, SCOPE, self.clock) as reader:
                    row = reader.get(command.operation_id)
                    seen.append((row["status"], row["kind"], row["target"], row["result"]))
            return original(method, url, auth, body)

        http.call = spy
        result = jira.execute(command, api, SETTINGS)
        self.assertEqual(seen, [("dispatching", "comment", "PF-1", None)])
        row = self.rows()[0]
        self.assertEqual((row["status"], row["http_status"]), ("confirmed", 201))
        self.assertEqual(json.loads(row["result"])["commentId"], "10042")
        self.assertEqual(result["operationId"], command.operation_id)

    def test_same_id_replays_the_stored_result_with_no_request_even_after_the_guard_and_issue_moved_on(self):
        command = args("update", key="PF-1", input=self.update_input(), apply=True)
        first = self.run_command(command, [(200, IDENTITY), (200, FRESH), (204, {})])
        again = args("update", key="PF-1", input=self.update_input(), apply=True,
                     operation_id=command.operation_id, expected_updated="2030-01-01T00:00:00.000+0000")
        second = self.run_command(again, [])
        self.assertEqual(second, {**first, "replayed": True})
        self.assertEqual(self.http.calls, [], "a replay sends nothing, not even a read")
        self.assertEqual(len(self.rows()), 1)

    def test_same_id_with_a_different_intent_is_refused_and_closed_ids_stay_closed(self):
        command = args("update", key="PF-1", input=self.update_input("One"), apply=True)
        self.run_command(command, [(200, IDENTITY), (200, FRESH), (204, {})])
        changed = args("update", key="PF-1", input=self.update_input("Two"), apply=True,
                       operation_id=command.operation_id)
        self.assertRefused("operation_id_conflict", lambda: self.run_command(changed, []))
        other_target = args("update", key="PF-2", input=self.update_input("One"), apply=True,
                            operation_id=command.operation_id)
        self.assertRefused("operation_id_conflict", lambda: self.run_command(other_target, []))
        self.assertEqual(self.http.calls, [])
        for status, code in ((400, "operation_closed"), (429, "operation_closed")):
            self.root = self.base / ("closed%d" % status)
            rejected = args("comment", key="PF-1", input=self.comment_input(), apply=True)
            with self.assertRaises(jira.Failure):
                self.run_command(rejected, [(200, IDENTITY), (status, {})])
            self.now[0] += 120
            self.assertRefused(code, lambda: self.run_command(rejected, []))
            self.assertEqual(self.http.calls, [])

    def test_a_new_id_for_an_identical_confirmed_create_or_comment_is_refused_with_the_previous_reference(self):
        create = args("create", input=self.create_input(), apply=True)
        first = self.run_command(create, standard_creation_metadata() + [(201, {"key": "PF-2"})])
        duplicate = args("create", input=self.create_input(), apply=True)
        refused = self.assertRefused("duplicate_intent", lambda: self.run_command(duplicate, []))
        self.assertEqual(refused.detail["previousOperationId"], create.operation_id)
        self.assertEqual(refused.detail["previous"]["created"], first["created"])
        self.assertEqual(self.http.calls, [])
        # a deliberately distinct create is fine
        distinct = args("create", input=self.create_input("Another task"), apply=True)
        self.run_command(distinct, standard_creation_metadata() + [(201, {"key": "PF-3"})])
        # comments: the same text twice is refused, other text or another issue is not
        self.comment([(200, IDENTITY), (201, {"id": "1"})])
        refused = self.assertRefused("duplicate_intent", lambda: self.comment([]))
        self.assertEqual(self.http.calls, [])
        self.assertEqual(refused.detail["previous"]["commentId"], "1")
        self.comment([(200, IDENTITY), (201, {"id": "2"})], text="Different")
        self.comment([(200, {"key": "PF-2", "fields": {"project": {"key": "PF"}}}), (201, {"id": "3"})], key="PF-2")

    def test_a_repeated_update_with_a_fresh_guard_and_new_id_is_a_deliberate_new_operation(self):
        for _ in range(2):
            command = args("update", key="PF-1", input=self.update_input(), apply=True)
            self.run_command(command, [(200, IDENTITY), (200, FRESH), (204, {})])
        self.assertEqual([r["status"] for r in self.rows()], ["confirmed", "confirmed"])

    def test_an_unknown_outcome_fences_every_new_id_and_target_while_reads_stay_available(self):
        op = self.unknown_comment()
        row = self.rows()[0]
        self.assertEqual((row["status"], row["reason"], row["http_status"]), ("unknown", "server_error", 500))
        for command, responses in (
                (args("comment", key="PF-2", input=self.comment_input("Other"), apply=True), []),
                (args("create", input=self.create_input(), apply=True), []),
                (args("update", key="PF-3", input=self.update_input(), apply=True), []),
                (args("transition", key="PF-1", to="Done", apply=True), [])):
            refused = self.assertRefused("write_fenced", lambda: self.run_command(command, responses))
            self.assertEqual(refused.detail["operationId"], op)
            self.assertEqual(self.http.calls, [])
        self.assertEqual(self.run_command(args("get", key="PF-1"), [(200, IDENTITY), (200, {"key": "PF-1", "fields": {}})])["key"],
                         "PF-1")
        self.assertEqual(self.run_command(args("comments", key="PF-1", limit=5),
                                          [(200, IDENTITY), (200, {"comments": [], "total": 0})])["comments"], [])

    def test_stale_edits_send_nothing_and_timezone_formats_are_compared_as_instants(self):
        update = args("update", key="PF-1", input=self.update_input(), apply=True)
        refused = self.assertRefused("stale_edit", lambda: self.run_command(update, [(200, IDENTITY), (200, fresh(LATER))]))
        self.assertEqual(refused.detail["currentUpdated"], LATER)
        self.assertEqual(self.methods(), ["GET", "GET"])
        self.assertEqual(self.rows(), [], "a stale refusal leaves no intent behind")
        transition = args("transition", key="PF-1", to="31", apply=True)
        self.assertRefused("stale_edit", lambda: self.run_command(
            transition, [(200, IDENTITY), (200, {"transitions": [{"id": "31", "name": "Done"}]}), (200, fresh(LATER))]))
        self.assertEqual(self.methods(), ["GET", "GET", "GET"])
        # 01:00 at +01:00 is 00:00Z: the same instant in another format is NOT stale
        same_instant = args("update", key="PF-1", input=self.update_input(), apply=True,
                            expected_updated="2026-11-12T00:00:00.000Z")
        self.run_command(same_instant, [(200, IDENTITY), (200, FRESH), (204, {})])
        self.assertEqual(self.methods(), ["GET", "GET", "PUT"])

    def test_the_final_freshness_read_is_the_last_request_before_the_write(self):
        # Documented residual window: nothing between this GET and the PUT can be atomic with it,
        # so another host, the web UI or an older checkout may still change the issue in between.
        command = args("update", key="PF-1", input=self.update_input(), apply=True)
        self.run_command(command, [(200, IDENTITY), (200, FRESH), (204, {})])
        self.assertEqual(self.methods(), ["GET", "GET", "PUT"])
        self.assertTrue(self.http.calls[1][1].endswith("/issue/PF-1?fields=updated"))
        self.assertTrue(self.http.calls[2][1].endswith("/issue/PF-1"))

    def test_status_table_classifies_every_outcome_and_never_retries(self):
        table = {400: "rejected", 401: "rejected", 403: "rejected", 404: "rejected", 409: "rejected",
                 422: "rejected", 429: "rejected_rate_limited", 408: "unknown", 301: "unknown",
                 302: "unknown", 307: "unknown", 405: "unknown", 413: "unknown", 500: "unknown",
                 502: "unknown", 503: "unknown"}
        for status, expected in table.items():
            self.root = self.base / ("case%d" % status)
            command = args("comment", key="PF-1", input=self.comment_input(), apply=True)
            with self.subTest(status=status), self.assertRaises(jira.Failure) as caught:
                self.run_command(command, [(200, IDENTITY), (status, {})])
            self.assertEqual(self.methods(), ["GET", "POST"], "exactly one mutation, no retry")
            self.assertEqual(caught.exception.detail["operationId"], command.operation_id)
            self.assertEqual(self.status(command.operation_id), expected)
            if expected == "unknown":
                self.assertEqual(caught.exception.code, "write_outcome_unknown")
                self.assertRefused("write_fenced", lambda: self.comment([], text="Other"))

    def test_transport_failures_and_malformed_successes_are_unknown(self):
        cases = {"transport_failure": [jira.Failure("Network failed"), RuntimeError(SECRETS["token"]), OSError("x"),
                                       jira.Failure("Jira response exceeded the size limit")],
                 "malformed_response": [(201, {}), (201, {"id": "../x"}), (201, {"id": 5}),
                                        (201, {"id": SECRETS["token"]})],
                 "unexpected_status": [(200, {"id": "10042"}), (202, {"id": "10042"}), (204, {})]}
        for reason, outcomes in cases.items():
            for index, outcome in enumerate(outcomes):
                self.root = self.base / ("t%s%d" % (reason[:3], index))
                command = args("comment", key="PF-1", input=self.comment_input(), apply=True)
                with self.subTest(reason=reason, index=index), self.assertRaises(jira.WriteOutcomeUnknown):
                    self.run_command(command, [(200, IDENTITY), outcome])
                row = self.rows()[0]
                self.assertEqual((row["status"], row["reason"]), ("unknown", reason))
        create = args("create", input=self.create_input(), apply=True)
        self.root = self.base / "malformed-create"
        with self.assertRaises(jira.WriteOutcomeUnknown):
            self.run_command(create, standard_creation_metadata() + [(201, {"unexpected": SECRETS["token"]})])
        self.assertEqual(self.rows()[0]["reason"], "malformed_response")

    def test_an_actual_rate_limit_from_the_transport_records_a_cooldown_bounded_by_retry_after(self):
        for retry_after, seconds in ((30, 30), (99999, 3600), (None, 60)):
            self.root = self.base / ("rl%s" % retry_after)
            self.now[0] = NOW
            command = args("comment", key="PF-1", input=self.comment_input(), apply=True)
            with self.subTest(retry_after=retry_after), self.assertRaises(jira.RateLimited) as caught:
                self.run_command(command, [(200, IDENTITY), jira.RateLimited(retry_after)])
            self.assertEqual(caught.exception.detail["operationId"], command.operation_id)
            self.assertEqual(self.status(command.operation_id), "rejected_rate_limited")
            other = args("comment", key="PF-1", input=self.comment_input("Other"), apply=True)
            refused = self.assertRefused("rate_limit_cooldown", lambda: self.run_command(other, []))
            self.assertEqual((refused.detail["retryAfterSeconds"], self.http.calls), (seconds, []))
            self.now[0] = NOW + seconds - 1
            self.assertRefused("rate_limit_cooldown", lambda: self.run_command(other, []))
            self.now[0] = NOW + seconds
            self.run_command(other, [(200, IDENTITY), (201, {"id": "9"})])  # expiry: writes work again

    def test_a_429_status_without_header_uses_the_default_and_reads_work_during_the_cooldown(self):
        command = args("comment", key="PF-1", input=self.comment_input(), apply=True)
        with self.assertRaises(jira.RateLimited):
            self.run_command(command, [(200, IDENTITY), (429, {})])
        other = args("comment", key="PF-1", input=self.comment_input("Other"), apply=True)
        refused = self.assertRefused("rate_limit_cooldown", lambda: self.run_command(other, []))
        self.assertEqual(refused.detail["retryAfterSeconds"], 60)
        self.assertEqual(self.run_command(args("get", key="PF-1"), [(200, IDENTITY), (200, {"key": "PF-1", "fields": {}})])["key"], "PF-1")

    def test_a_preflight_rate_limit_stores_a_cooldown_without_an_operation_row_but_a_preview_stores_nothing(self):
        preview = args("update", key="PF-1", input=self.update_input(), apply=False)
        with self.assertRaises(jira.RateLimited):
            self.run_command(preview, [jira.RateLimited(7)])
        self.assertFalse(self.root.exists(), "previews never initialize state")
        for outcome, seconds in ((jira.RateLimited(7), 7), ((429, {}), 60)):
            self.root = self.base / ("pre%d" % seconds)
            command = args("update", key="PF-1", input=self.update_input(), apply=True)
            with self.assertRaises(jira.RateLimited):
                self.run_command(command, [(200, IDENTITY), outcome])
            self.assertEqual(self.methods().count("PUT"), 0)
            self.assertEqual(self.rows(), [])
            with jira_ledger.open_reader(self.root, SCOPE, self.clock) as reader:
                self.assertEqual(reader.cooldown_remaining(), seconds)
            self.assertRefused("rate_limit_cooldown", lambda: self.run_command(command, []))

    def test_ledger_failure_before_dispatch_sends_no_write(self):
        original, calls = jira_ledger.Ledger._transaction, []

        def flaky(ledger):
            calls.append(1)
            if len(calls) > 1:  # the first transaction is the orphan sweep at lock acquisition
                raise sqlite3.OperationalError("disk I/O error")
            return original(ledger)

        command = args("comment", key="PF-1", input=self.comment_input(), apply=True)
        with patch.object(jira_ledger.Ledger, "_transaction", flaky):
            self.assertRefused("ledger_unavailable", lambda: self.run_command(command, [(200, IDENTITY)]))
        self.assertEqual(self.methods(), ["GET"])
        self.assertEqual(self.rows(), [])

    def test_a_result_that_cannot_be_stored_is_a_nonzero_unknown_outcome_that_keeps_the_fence(self):
        original = jira_ledger.Ledger.finish

        def failing(ledger, op, status, *rest, **named):
            if status == "confirmed":
                raise sqlite3.OperationalError("disk I/O error")
            return original(ledger, op, status, *rest, **named)

        command = args("comment", key="PF-1", input=self.comment_input(), apply=True)
        with patch.object(jira_ledger.Ledger, "finish", failing), self.assertRaises(jira.WriteOutcomeUnknown) as caught:
            self.run_command(command, [(200, IDENTITY), (201, {"id": "10042"})])
        self.assertEqual(caught.exception.detail["operationId"], command.operation_id)
        self.assertEqual(caught.exception.detail["observed"]["commentId"], "10042")
        self.assertEqual(self.methods().count("POST"), 1)
        self.assertRefused("write_fenced", lambda: self.comment([], text="Other"))
        self.assertEqual(self.status(command.operation_id), "unknown")

    def test_main_exits_nonzero_with_the_operation_id_when_the_result_cannot_be_stored(self):
        original = jira_ledger.Ledger.finish

        def failing(ledger, op, status, *rest, **named):
            if status == "confirmed":
                raise sqlite3.OperationalError("disk I/O error")
            return original(ledger, op, status, *rest, **named)

        op = str(uuid.uuid4())
        with patch.object(jira_ledger.Ledger, "finish", failing):
            code, out, err, _ = self.run_main(["comment", "PF-1", "--input", self.comment_input(), "--apply",
                                               "--operation-id", op], [(200, IDENTITY), (201, {"id": "10042"})])
        failure = json.loads(err)
        self.assertEqual((code, out), (1, ""))
        self.assertEqual((failure["code"], failure["operationId"]), ("write_outcome_unknown", op))
        self.assertEqual(failure["observed"]["commentId"], "10042")
        self.assertNotIn(SECRETS["token"], err)

    def test_main_gives_only_applied_write_commands_a_writing_client(self):
        seen = []
        operation = ["--operation-id", str(uuid.uuid4())]
        for argv in (["create", "--input", "x.local.json"], ["create", "--input", "x.local.json", "--apply", *operation],
                     ["comment", "PF-1", "--input", "x.local.json", "--apply", *operation],
                     ["reconcile", str(uuid.uuid4()), "--outcome", "applied"],
                     ["reconcile", str(uuid.uuid4()), "--outcome", "applied", "--apply"],
                     ["get", "PF-1"]):
            with patch.object(jira, "execute", lambda a, api, s: seen.append(api.allow_writes) or {}):
                self.assertEqual(self.run_main(argv)[0], 0)
        self.assertEqual(seen, [False, True, True, False, False, False])

    def test_a_302_to_a_mutation_is_one_request_and_an_unknown_outcome_never_forwarded(self):
        hits = []

        class Redirector(http.server.BaseHTTPRequestHandler):
            def do_POST(self):
                self.rfile.read(int(self.headers.get("Content-Length", 0)))
                hits.append((self.path, self.headers.get("Authorization")))
                self.send_response(302)
                self.send_header("Location", "/second")
                self.end_headers()

            def log_message(self, *_):
                pass

        server = http.server.HTTPServer(("127.0.0.1", 0), Redirector)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(thread.join, 10)
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        real = jira.HTTP()
        self.assertEqual(real.call("POST", "http://127.0.0.1:%d/x" % server.server_port, "Basic secret", {"a": 1}),
                         (302, {}))
        api = jira.Jira(SECRETS, http=real, allow_writes=True)
        api.base = "http://127.0.0.1:%d/rest/api/3" % server.server_port
        with self.assertRaises(jira.WriteOutcomeUnknown) as caught:
            api.call("POST", "/issue", {"fields": {}}, token=jira.DispatchToken("op"))
        self.assertEqual((caught.exception.reason, caught.exception.http_status), ("unexpected_status", 302))
        self.assertEqual([path for path, _ in hits], ["/x", "/rest/api/3/issue"])
        self.assertNotIn("/second", [path for path, _ in hits])

    def test_applied_writes_require_a_valid_operation_id_and_a_freshness_guard(self):
        missing = args("comment", key="PF-1", input=self.comment_input(), apply=True, operation_id=None)
        with self.assertRaises(jira.Failure):
            self.run_command(missing, [])
        for kind, extra in (("update", {"input": self.update_input()}), ("transition", {"to": "Done"})):
            with self.subTest(kind=kind), self.assertRaises(jira.Failure):
                self.run_command(args(kind, key="PF-1", apply=True, expected_updated=None, **extra), [])
        self.assertEqual(self.http.calls, [])
        self.assertFalse(self.root.exists(), "validation failures happen before any state is created")
        parse = jira.parser().parse_args
        good = str(uuid.uuid4())
        parsed = parse(["update", "PF-1", "--input", "x", "--apply", "--operation-id", good,
                        "--expected-updated", UPDATED, "--retry-of", good])
        self.assertEqual((parsed.operation_id, parsed.expected_updated), (good, UPDATED))
        for bad in (["--operation-id", good.upper()], ["--operation-id", str(uuid.uuid1())],
                    ["--operation-id", "nope"], ["--retry-of", "nope"], ["--expected-updated", "yesterday"],
                    ["--expected-updated", "2026-11-12"]):
            with self.subTest(bad=bad), self.assertRaises(jira.Failure):
                parse(["update", "PF-1", "--input", "x", *bad])
        with self.assertRaises(jira.Failure):
            parse(["create", "--input", "x", "--expected-updated", UPDATED])
        with self.assertRaises(jira.Failure):
            parse(["comment", "PF-1", "--input", "x", "--expected-updated", UPDATED])

    def test_reserved_marker_prefixes_and_caps_are_refused_locally(self):
        for payload in ({"summary": "see pf-op:abc"}, {"summary": "PFOP-1"}, {"summary": "ok", "description": "x PF-OP:y"},
                        {"summary": "ok", "labels": ["pfop-123"]}, {"summary": "ok", "labels": ["PfOp-1"]}):
            with self.subTest(payload=payload), self.assertRaises(jira.Failure):
                jira.input_fields(self.write_input("reserved", payload))
        for body in ("pf-op:" + str(uuid.uuid4()), "quoted PF-OP:x", "pfop-abc"):
            with self.subTest(body=body), self.assertRaises(jira.Failure):
                jira.comment_text(self.write_input("c", {"body": body}))
        too_many = self.write_input("many", {"summary": "ok", "issueTypeId": "10", "labels": ["l%d" % i for i in range(20)]})
        with self.assertRaises(jira.Failure):
            jira.local_spec(args("create", input=too_many), "PF")
        nineteen = self.write_input("nineteen", {"summary": "ok", "issueTypeId": "10", "labels": ["l%d" % i for i in range(19)]})
        command = args("create", input=nineteen, apply=True)
        self.run_command(command, standard_creation_metadata() + [(201, {"key": "PF-2"})])
        self.assertEqual(len(self.http.calls[-1][3]["fields"]["labels"]), 20)
        limit = jira.COMMENT_LIMIT - len("\npf-op:") - 36
        jira.comment_adf("x" * limit, str(uuid.uuid4()))
        with self.assertRaises(jira.Failure):
            jira.comment_adf("x" * (limit + 1), str(uuid.uuid4()))
        with self.assertRaises(jira.Failure):
            jira.local_spec(args("comment", key="PF-1", input=self.comment_input("x" * (limit + 1))), "PF")

    def test_previews_suggest_an_operation_id_and_guard_and_never_create_state(self):
        mine = str(uuid.uuid4())
        first = self.run_command(args("comment", key="PF-1", input=self.comment_input(), apply=False, operation_id=None),
                                 [(200, IDENTITY)])
        second = self.run_command(args("comment", key="PF-1", input=self.comment_input(), apply=False, operation_id=None),
                                  [(200, IDENTITY)])
        self.assertNotEqual(first["operationId"], second["operationId"])
        jira.operation_id(first["operationId"])
        supplied = self.run_command(args("comment", key="PF-1", input=self.comment_input(), apply=False, operation_id=mine),
                                    [(200, IDENTITY)])
        self.assertEqual(supplied["operationId"], mine)
        self.assertEqual(jira.final_paragraph(supplied["body"]), "pf-op:" + mine)
        created = self.run_command(args("create", input=self.create_input(), apply=False, operation_id=mine),
                                   standard_creation_metadata())
        self.assertEqual(created["fields"]["labels"], [jira.marker_label(mine)])
        updated = self.run_command(args("update", key="PF-1", input=self.update_input(), apply=False),
                                   [(200, IDENTITY), (200, FRESH)])
        self.assertEqual(updated["expectedUpdated"], UPDATED)
        with self.assertRaises(jira.Failure):
            self.run_command(args("comment", key="PF-1", input=self.comment_input(), apply=False, operation_id="bad"), [])
        self.assertFalse(self.root.exists())
        # the previewed operation ID and guard make the applied payload identical
        applied = self.run_command(args("comment", key="PF-1", input=self.comment_input(), apply=True, operation_id=mine),
                                   [(200, IDENTITY), (201, {"id": "5"})])
        self.assertEqual(self.http.calls[-1][3]["body"], supplied["body"])
        self.assertEqual(applied["operationId"], mine)

    def test_ledger_bytes_never_contain_credentials_input_text_or_the_actor(self):
        text = "Highly specific body sentence"
        self.run_command(args("create", input=self.write_input("secret", {
            "summary": "Highly specific summary", "issueTypeId": "10", "description": "Highly specific description",
            "labels": ["highly-specific-label"]}), apply=True), standard_creation_metadata() + [(201, {"key": "PF-2"})])
        self.comment([(200, IDENTITY), (201, {"id": "1"})], text=text)
        self.run_command(args("update", key="PF-1", input=self.update_input("Highly specific update"), apply=True),
                         [(200, IDENTITY), (200, FRESH), (204, {})])
        self.unknown_comment("Another highly specific body", key="PF-1")
        raw = b"".join(path.read_bytes() for path in (self.root / SCOPE[:32]).iterdir())
        for secret in (SECRETS["token"], SECRETS["email"], ACCOUNT, "Highly specific", "highly-specific",
                       "fixture", SECRETS["site"], "atlassian", "Authorization"):
            self.assertNotIn(secret.encode(), raw, secret)
        listing = jira.ops_command(args("ops", limit=20), SECRETS["site"], "PF", self.root, self.clock)
        self.assertNotIn(str(self.base), json.dumps(listing))


class ReconcileTests(WriteBase):
    def test_applied_comment_needs_the_exact_final_paragraph_marker_by_the_same_actor(self):
        op = self.unknown_comment()
        embedded = {"id": "7", "author": {"accountId": ACCOUNT},
                    "body": jira.plain_adf("pf-op:" + op + "\nand more text after")}
        inline = {"id": "8", "author": {"accountId": ACCOUNT}, "body": jira.plain_adf("see pf-op:" + op)}
        quote = {"type": "paragraph", "content": [{"type": "text", "text": "pf-op:" + op}]}
        quoted = {"id": "9", "author": {"accountId": ACCOUNT},
                  "body": {"type": "doc", "version": 1, "content": [{"type": "blockquote", "content": [quote]}]}}
        for page in (comments_page(), comments_page(embedded, inline, quoted)):
            self.assertRefused("marker_not_found", lambda: self.reconcile(op, "applied", [ID, page]))
            self.assertEqual(self.status(op), "unknown")
        self.assertRefused("marker_unverified", lambda: self.reconcile(
            op, "applied", [ID, comments_page(marker_comment(op, author="somebody-else"))]))
        self.assertEqual(self.status(op), "unknown")
        self.assertTrue(all(m == "GET" for m in self.methods()))

    def test_positive_comment_reconciliation_is_local_only_and_never_replays(self):
        op = self.unknown_comment()
        page = comments_page(marker_comment(op))
        preview = self.reconcile(op, "applied", [ID, page])
        self.assertEqual((preview["preview"], preview["wouldRecord"]), (True, "reconciled_applied"))
        self.assertEqual(self.status(op), "unknown", "a preview changes nothing")
        done = self.reconcile(op, "applied", [ID, page], apply=True)
        self.assertEqual((done["status"], done["result"]["commentId"]), ("reconciled_applied", "501"))
        self.assertEqual(self.methods(), ["GET", "GET"], "reconciliation never mutates Jira")
        self.assertEqual(self.status(op), "reconciled_applied")
        # the original ID now replays the stored result (still sends nothing) and the fence is gone
        same = args("comment", key="PF-1", input=self.comment_input(), apply=True, operation_id=op)
        replay = self.run_command(same, [])
        self.assertEqual((replay["commentId"], replay["replayed"], self.http.calls), ("501", True, []))
        self.assertRefused("duplicate_intent", lambda: self.comment([]))
        self.comment([(200, IDENTITY), (201, {"id": "9"})], text="Different")

    def test_a_direct_comment_id_check_reads_identity_then_a_single_comment(self):
        op = self.unknown_comment()
        self.reconcile(op, "applied", [ID, (200, marker_comment(op, comment_id="777"))], apply=True, comment_id="777")
        self.assertEqual(len(self.http.calls), 2, "identity read, then the single comment read")
        self.assertTrue(self.http.calls[1][1].endswith("/issue/PF-1/comment/777"))
        self.assertEqual(self.status(op), "reconciled_applied")

    def test_reconciliation_refuses_a_writing_client_and_mismatched_hints(self):
        op = self.unknown_comment()
        with self.assertRaises(jira.Failure):
            self.reconcile(op, "applied", [], apply=True, writes=True)
        with self.assertRaises(jira.Failure):
            self.reconcile(op, "applied", [], issue="PF-2")
        self.assertEqual(self.http.calls, [])

    def test_comment_scans_are_bounded_and_fail_closed(self):
        op = self.unknown_comment()
        other = {"id": "1", "body": jira.plain_adf("not ours")}
        endless = [ID] + [comments_page(other, start=i, total=1_000_000) for i in range(jira.COMMENT_PAGE_LIMIT)]
        with self.assertRaises(jira.Failure):
            self.reconcile(op, "applied", endless, apply=True)
        self.assertEqual(len(self.http.calls), jira.COMMENT_PAGE_LIMIT + 1)
        with self.assertRaises(jira.Failure):
            self.reconcile(op, "applied", [ID, (200, {"comments": [], "startAt": 0, "total": 5})])
        with self.assertRaises(jira.Failure):
            self.reconcile(op, "applied", [ID, (200, {"comments": [], "startAt": 0, "total": "many"})])
        self.assertEqual(self.status(op), "unknown")

    def test_not_applied_needs_attestation_quiescence_fresh_readback_and_no_marker(self):
        op = self.unknown_comment()
        self.assertRefused("attestation_required", lambda: self.reconcile(op, "not-applied", []))
        self.assertEqual(self.http.calls, [])
        refused = self.assertRefused("too_soon", lambda: self.reconcile(op, "not-applied", [], attest=True, apply=True))
        self.assertEqual((refused.detail["retryAfterSeconds"], self.http.calls), (900, []))
        self.now[0] = NOW + 899
        self.assertRefused("too_soon", lambda: self.reconcile(op, "not-applied", [], attest=True, apply=True))
        self.now[0] = NOW + 900
        self.assertRefused("marker_present", lambda: self.reconcile(
            op, "not-applied", [ID, comments_page(marker_comment(op))], attest=True, apply=True))
        self.assertEqual(self.status(op), "unknown")
        self.assertRefused("write_fenced", lambda: self.comment([], text="Other"))
        preview = self.reconcile(op, "not-applied", [ID, comments_page()], attest=True)
        self.assertEqual((preview["wouldRecord"], self.status(op)), ("reconciled_not_applied", "unknown"))
        self.reconcile(op, "not-applied", [ID, comments_page()], attest=True, apply=True)
        self.assertEqual(self.status(op), "reconciled_not_applied")
        self.assertTrue(all(m == "GET" for m in self.methods()))
        with self.assertRaises(jira.Failure):
            self.reconcile(op, "applied", [], attest=True)  # the flag only fits not-applied

    def test_a_not_applied_id_stays_closed_and_a_retry_rechecks_the_prior_marker(self):
        op = self.unknown_comment()
        self.now[0] = NOW + 900
        self.reconcile(op, "not-applied", [ID, comments_page()], attest=True, apply=True)
        same = args("comment", key="PF-1", input=self.comment_input(), apply=True, operation_id=op)
        self.assertRefused("operation_closed", lambda: self.run_command(same, []))
        self.assertEqual(self.http.calls, [])
        # a new ID for the same change must first look for the old marker: found -> refuse, no POST
        retry = args("comment", key="PF-1", input=self.comment_input(), apply=True)
        refused = self.assertRefused("prior_marker_found", lambda: self.run_command(
            retry, [ID, ID, comments_page(marker_comment(op))]))
        self.assertEqual((refused.detail["previousOperationId"], self.methods()), (op, ["GET", "GET", "GET"]))
        # none found -> the retry proceeds with its own, new marker
        done = self.run_command(retry, [ID, ID, comments_page(), (201, {"id": "55"})])
        self.assertEqual(self.methods(), ["GET", "GET", "GET", "POST"])
        self.assertEqual(jira.final_paragraph(self.http.calls[-1][3]["body"]), "pf-op:" + retry.operation_id)
        self.assertEqual(done["commentId"], "55")

    def test_only_unknown_operations_can_be_recorded_as_not_applied(self):
        command, _ = self.comment([(200, IDENTITY), (201, {"id": "1"})])
        self.assertRefused("operation_not_reconcilable", lambda: self.reconcile(
            command.operation_id, "not-applied", [], attest=True))
        self.assertRefused("operation_not_reconcilable", lambda: self.reconcile(command.operation_id, "applied", []))
        self.assertRefused("operation_not_found", lambda: self.reconcile(str(uuid.uuid4()), "applied", []))
        rejected = args("comment", key="PF-1", input=self.comment_input("Rejected"), apply=True)
        with self.assertRaises(jira.Failure):
            self.run_command(rejected, [(200, IDENTITY), (403, {})])
        self.assertRefused("operation_not_reconcilable", lambda: self.reconcile(rejected.operation_id, "applied", []))
        self.assertEqual(self.http.calls, [])

    def test_reconcile_and_ops_without_any_ledger_create_nothing(self):
        for apply in (False, True):
            self.assertRefused("operation_not_found", lambda: self.reconcile(str(uuid.uuid4()), "applied", [], apply=apply))
        self.assertFalse(self.root.exists(), "reconcile --apply must not create a ledger")
        listing = jira.ops_command(args("ops", limit=20), SECRETS["site"], "PF", self.root, self.clock)
        self.assertEqual((listing["ledger"], listing["fenced"], listing["unresolved"]), ("absent", False, []))
        self.assertFalse(self.root.exists())

    def test_ops_runs_offline_through_main_and_lists_the_unknown_operations(self):
        absent = self.run_main(["ops"])
        self.assertEqual((absent[0], json.loads(absent[1])["ledger"], self.connects), (0, "absent", 0))
        self.assertFalse(self.root.exists(), "listing never creates state")
        op = self.unknown_comment()
        code, out, err, http = self.run_main(["ops", "--limit", "1"])
        listing = json.loads(out)
        self.assertEqual((code, err, http.calls, self.connects), (0, "", [], 0), "ops is offline: no connect")
        self.assertEqual((listing["fenced"], listing["unresolvedTotal"], listing["unresolved"][0]["operationId"]),
                         (True, 1, op))
        self.assertNotIn(str(self.base), out)
        self.assertEqual(self.status(op), "unknown")

    def test_create_reconciliation_verifies_label_project_and_creator_and_pages_fully(self):
        create = args("create", input=self.create_input(), apply=True)
        with self.assertRaises(jira.WriteOutcomeUnknown):
            self.run_command(create, standard_creation_metadata() + [(502, {})])
        op = create.operation_id
        self.assertRefused("marker_not_found", lambda: self.reconcile(op, "applied", [NO_HIT]))
        body = self.http.calls[0][3]
        self.assertEqual(body["jql"], 'project = "PF" AND labels = "%s"' % jira.marker_label(op))
        self.assertRefused("marker_unverified", lambda: self.reconcile(op, "applied", [search_hit(op, creator="other")]))
        self.assertRefused("marker_unverified", lambda: self.reconcile(op, "applied", [search_hit(op, project="OTHER")]))
        # a hit on a second page counts; truncation without isLast fails closed
        paged = [(200, {"issues": [], "isLast": False, "nextPageToken": "t1"}), search_hit(op, key="PF-9")]
        done = self.reconcile(op, "applied", paged, apply=True)
        self.assertEqual(done["result"]["created"], "PF-9")
        self.assertEqual(self.http.calls[1][3]["nextPageToken"], "t1")
        self.assertEqual(self.status(op), "reconciled_applied")
        self.assertTrue(all(c[0] == "GET" or c[1].endswith("/search/jql") for c in self.http.calls))

    def test_create_search_truncation_and_errors_fail_closed(self):
        create = args("create", input=self.create_input(), apply=True)
        with self.assertRaises(jira.WriteOutcomeUnknown):
            self.run_command(create, standard_creation_metadata() + [(502, {})])
        op = create.operation_id
        never_last = [(200, {"issues": [], "isLast": False, "nextPageToken": "t%d" % i})
                      for i in range(jira.MAX_PAGES)]
        for responses in (never_last, [(200, {"issues": []})], [(200, {"issues": "x", "isLast": True})],
                          [(200, {"issues": [], "isLast": False})], [(500, {})], [(403, {})]):
            with self.assertRaises(jira.Failure):
                self.reconcile(op, "applied", responses, apply=True)
            self.assertEqual(self.status(op), "unknown")
        self.assertRefused("marker_ambiguous", lambda: self.reconcile(op, "applied", [
            (200, {"issues": [search_hit(op, key="PF-2")[1]["issues"][0], search_hit(op, key="PF-3")[1]["issues"][0]],
                   "isLast": True})]))

    def test_create_not_applied_refuses_a_present_marker_and_accepts_an_issue_hint(self):
        create = args("create", input=self.create_input(), apply=True)
        with self.assertRaises(jira.WriteOutcomeUnknown):
            self.run_command(create, standard_creation_metadata() + [(502, {})])
        op = create.operation_id
        self.now[0] = NOW + 900
        self.assertRefused("marker_present", lambda: self.reconcile(op, "not-applied", [search_hit(op)], attest=True,
                                                                    apply=True))
        hint = (200, {"key": "PF-2", "fields": {"labels": [jira.marker_label(op)], "project": {"key": "PF"},
                                               "creator": {"accountId": ACCOUNT}}})
        done = self.reconcile(op, "applied", [hint], apply=True, issue="PF-2")
        self.assertTrue(self.http.calls[0][1].endswith("/issue/PF-2?fields=labels,project,creator"))
        self.assertEqual(done["result"]["created"], "PF-2")

    def test_update_and_transition_reconciliation_is_attested_by_the_outcome_flag_and_reads_only(self):
        update = args("update", key="PF-1", input=self.update_input(), apply=True)
        with self.assertRaises(jira.WriteOutcomeUnknown):
            self.run_command(update, [(200, IDENTITY), (200, FRESH), (500, {})])
        op = update.operation_id
        done = self.reconcile(op, "applied", [(200, IDENTITY), (200, fresh(LATER))], apply=True)
        self.assertEqual((done["status"], done["result"]["updated"]), ("reconciled_applied", "PF-1"))
        self.assertEqual(self.methods(), ["GET", "GET"])
        transition = args("transition", key="PF-1", to="Done", apply=True)
        with self.assertRaises(jira.WriteOutcomeUnknown):
            self.run_command(transition, [(200, IDENTITY), (200, {"transitions": [{"id": "31", "name": "Done"}]}),
                                          (200, FRESH), (504, {})])
        self.now[0] += 900
        moved = self.reconcile(transition.operation_id, "not-applied", [(200, IDENTITY), (200, fresh(LATER))],
                               attest=True, apply=True)
        self.assertEqual((moved["status"], moved["guardChanged"]), ("reconciled_not_applied", True))
        self.assertTrue(all(m == "GET" for m in self.methods()))

    def test_prior_create_marker_is_rechecked_before_a_new_id_retry_and_can_be_reconciled_as_applied(self):
        first = args("create", input=self.create_input(), apply=True)
        with self.assertRaises(jira.RateLimited):
            self.run_command(first, standard_creation_metadata() + [(429, {})])
        self.now[0] += 61
        retry = args("create", input=self.create_input(), apply=True)
        refused = self.assertRefused("prior_marker_found", lambda: self.run_command(
            retry, standard_creation_metadata() + [search_hit(first.operation_id)]))
        self.assertEqual(refused.detail["previousOperationId"], first.operation_id)
        self.assertNotIn("POST", [c[0] for c in self.http.calls if not c[1].endswith("/search/jql")])
        # the safe way out of the dead end: record the old attempt as applied, from the marker
        self.reconcile(first.operation_id, "applied", [search_hit(first.operation_id)], apply=True)
        self.assertRefused("duplicate_intent", lambda: self.run_command(retry, []))
        self.assertEqual(self.status(first.operation_id), "reconciled_applied")

    def test_prior_create_without_a_marker_lets_the_retry_proceed_with_its_own_marker(self):
        first = args("create", input=self.create_input(), apply=True)
        with self.assertRaises(jira.RateLimited):
            self.run_command(first, standard_creation_metadata() + [(429, {})])
        self.now[0] += 61
        retry = args("create", input=self.create_input(), apply=True)
        self.run_command(retry, standard_creation_metadata() + [NO_HIT, (201, {"key": "PF-4"})])
        labels = self.http.calls[-1][3]["fields"]["labels"]
        self.assertEqual(labels, [jira.marker_label(retry.operation_id)])

    def test_update_retry_surfaces_a_changed_guard_unless_explicitly_referenced(self):
        first = args("update", key="PF-1", input=self.update_input(), apply=True)
        with self.assertRaises(jira.RateLimited):
            self.run_command(first, [(200, IDENTITY), (200, FRESH), (429, {})])
        self.now[0] += 61
        newer = {"expected_updated": LATER}
        retry = args("update", key="PF-1", input=self.update_input(), apply=True, **newer)
        refused = self.assertRefused("prior_attempt_guard_changed", lambda: self.run_command(retry, []))
        self.assertEqual(refused.detail["previousOperationId"], first.operation_id)
        self.assertEqual(self.http.calls, [], "refused before any request")
        bogus = args("update", key="PF-1", input=self.update_input(), apply=True, retry_of=str(uuid.uuid4()), **newer)
        self.assertRefused("retry_reference_invalid", lambda: self.run_command(bogus, []))
        explicit = args("update", key="PF-1", input=self.update_input(), apply=True, retry_of=first.operation_id, **newer)
        self.run_command(explicit, [(200, IDENTITY), (200, fresh(LATER)), (204, {})])
        self.assertEqual(self.methods(), ["GET", "GET", "PUT"])
        # the lineage is closed by the confirmed retry: a later, unrelated edit needs no reference
        later = args("update", key="PF-1", input=self.update_input(), apply=True,
                     expected_updated="2026-11-13T00:00:00.000+0100")
        self.run_command(later, [(200, IDENTITY), (200, fresh("2026-11-13T00:00:00.000+0100")), (204, {})])

    def test_update_retry_with_the_unchanged_guard_needs_no_reference(self):
        first = args("update", key="PF-1", input=self.update_input(), apply=True)
        with self.assertRaises(jira.RateLimited):
            self.run_command(first, [(200, IDENTITY), (200, FRESH), (429, {})])
        self.now[0] += 61
        retry = args("update", key="PF-1", input=self.update_input(), apply=True)
        self.run_command(retry, [(200, IDENTITY), (200, FRESH), (204, {})])
        self.assertEqual(self.methods(), ["GET", "GET", "PUT"])


MOVED = (200, {"key": "OTHER-5", "fields": {"project": {"key": "OTHER"}}})
FOREIGN_PROJECT = (200, {"key": "PF-1", "fields": {"project": {"key": "OTHER"}}})


def not_a_comment_read(calls):
    return not any("/comment" in call[1] for call in calls)


class HardeningTests(WriteBase):
    """KAN-5 fix round 2: identity before comment reads, full-search absence, malformed readbacks,
    status by mutation kind, persistence failures and the retry limit."""

    def unknown_create(self):
        create = args("create", input=self.create_input(), apply=True)
        with self.assertRaises(jira.WriteOutcomeUnknown):
            self.run_command(create, standard_creation_metadata() + [(502, {})])
        return create.operation_id

    # 1. canonical identity before any comment GET
    def test_a_moved_or_foreign_issue_is_refused_before_any_comment_read_on_every_path(self):
        op = self.unknown_comment()
        self.now[0] = NOW + 900
        for identity in (MOVED, FOREIGN_PROJECT):
            for outcome, extra in (("applied", {}), ("applied", {"comment_id": "501"}),
                                   ("not-applied", {"attest": True})):
                with self.subTest(outcome=outcome, extra=extra, identity=identity[1]["key"]), \
                        self.assertRaises(jira.Failure):
                    self.reconcile(op, outcome, [identity], **extra)
                self.assertEqual(len(self.http.calls), 1)
                self.assertTrue(not_a_comment_read(self.http.calls))
                self.assertEqual(self.status(op), "unknown")
        # the prior-marker recheck of a new-ID retry reads identity first too
        self.reconcile(op, "not-applied", [ID, comments_page()], attest=True, apply=True)
        retry = args("comment", key="PF-1", input=self.comment_input(), apply=True)
        with self.assertRaises(jira.Failure):
            self.run_command(retry, [ID, MOVED])
        self.assertTrue(not_a_comment_read(self.http.calls))
        self.assertNotIn("POST", self.methods())

    # 2. not-applied never narrows its evidence
    def test_not_applied_rejects_hints_and_a_wrong_hint_cannot_hide_the_real_marker(self):
        op = self.unknown_comment()
        self.now[0] = NOW + 900
        with self.assertRaises(jira.Failure):
            self.reconcile(op, "not-applied", [], attest=True, apply=True, comment_id="999")
        self.assertEqual((self.http.calls, self.status(op)), ([], "unknown"))
        # without a hint the full scan finds the marker on a later page and refuses
        first = comments_page(*[{"id": str(i), "body": jira.plain_adf("x")} for i in range(1, 101)], total=101)
        second = comments_page(marker_comment(op), start=100, total=101)
        self.assertRefused("marker_present", lambda: self.reconcile(
            op, "not-applied", [ID, first, second], attest=True, apply=True))
        self.assertEqual(self.status(op), "unknown")
        # the same for creates (own state root: the unknown comment above fences this one)
        self.root = self.base / "creates"
        create = self.unknown_create()
        self.now[0] += 900
        with self.assertRaises(jira.Failure):
            self.reconcile(create, "not-applied", [], attest=True, apply=True, issue="PF-3")
        self.assertEqual((self.http.calls, self.status(create)), ([], "unknown"))
        self.assertRefused("marker_present", lambda: self.reconcile(
            create, "not-applied", [search_hit(create)], attest=True, apply=True))
        self.assertEqual(self.status(create), "unknown")
        # the absence search stays bounded
        never_last = [(200, {"issues": [], "isLast": False, "nextPageToken": "t%d" % i})
                      for i in range(jira.MAX_PAGES)]
        with self.assertRaises(jira.Failure):
            self.reconcile(create, "not-applied", never_last, attest=True, apply=True)
        self.assertEqual((len(self.http.calls), self.status(create)), (jira.MAX_PAGES, "unknown"))

    # 4. malformed negative readback never becomes absence
    def test_malformed_comment_readbacks_never_record_not_applied(self):
        op = self.unknown_comment()
        self.now[0] = NOW + 900
        good = {"id": "7", "body": jira.plain_adf("not ours")}
        hidden = marker_comment(op)
        base = {"comments": [good], "startAt": 0, "total": 1}
        cases = {
            "non-dict entry": (200, {**base, "comments": [good, "junk"], "total": 2}),
            "marker entry malformed": (200, {**base, "comments": [good, {"id": "8", "body": "x"}], "total": 2}),
            "body missing": (200, {**base, "comments": [{"id": "8"}]}),
            "body not a document": (200, {**base, "comments": [{"id": "8", "body": {"type": "paragraph"}}]}),
            "document content not a list": (200, {**base, "comments": [{"id": "8", "body": {"type": "doc", "content": 5}}]}),
            "id missing": (200, {**base, "comments": [{"body": jira.plain_adf("x")}]}),
            "id not numeric": (200, {**base, "comments": [{"id": "../x", "body": jira.plain_adf("x")}]}),
            "startAt missing": (200, {"comments": [good], "total": 1}),
            "startAt wrong": (200, {**base, "startAt": 5}),
            "total smaller than entries": (200, {**base, "total": 0}),
            "total missing": (200, {"comments": [good], "startAt": 0}),
            "total negative": (200, {**base, "total": -1}),
            "page is a list": (200, [good]),
            "more entries than asked": (200, {**base, "comments": [{"id": str(i), "body": jira.plain_adf("x")}
                                                                   for i in range(101)], "total": 101}),
        }
        for name, page in cases.items():
            with self.subTest(name), self.assertRaises(jira.Failure):
                self.reconcile(op, "not-applied", [ID, page], attest=True, apply=True)
            self.assertEqual(self.status(op), "unknown", name)
        # a total that moves between pages and an early-empty page also fail closed
        first = comments_page(good, start=0, total=3)
        for second in ((200, {"comments": [good], "startAt": 1, "total": 4}), comments_page(start=1, total=3)):
            with self.assertRaises(jira.Failure):
                self.reconcile(op, "not-applied", [ID, first, second], attest=True, apply=True)
            self.assertEqual(self.status(op), "unknown")
        # valid non-marker documents are fine and a hidden marker beside them is still found
        self.assertRefused("marker_present", lambda: self.reconcile(
            op, "not-applied", [ID, comments_page(good, hidden)], attest=True, apply=True))
        self.reconcile(op, "not-applied", [ID, comments_page(good, {"id": "9", "body": {"type": "doc", "content": []}})],
                       attest=True, apply=True)
        self.assertEqual(self.status(op), "reconciled_not_applied")

    def test_malformed_create_search_results_never_record_not_applied(self):
        op = self.unknown_create()
        self.now[0] = NOW + 900
        label = jira.marker_label(op)
        ok = {"key": "PF-8", "fields": {"labels": ["x"]}}
        cases = {
            "non-dict issue": [{"issues": [ok, "junk"], "isLast": True}],
            "labels missing": [{"issues": [{"key": "PF-2", "fields": {}}], "isLast": True}],
            "labels a string": [{"issues": [{"key": "PF-2", "fields": {"labels": label}}], "isLast": True}],
            "label not text": [{"issues": [{"key": "PF-2", "fields": {"labels": [5]}}], "isLast": True}],
            "fields missing": [{"issues": [{"key": "PF-2"}], "isLast": True}],
            "key missing": [{"issues": [{"fields": {"labels": [label]}}], "isLast": True}],
            "issues missing": [{"isLast": True}],
        }
        for name, pages in cases.items():
            with self.subTest(name), self.assertRaises(jira.Failure):
                self.reconcile(op, "not-applied", [(200, p) for p in pages], attest=True, apply=True)
            self.assertEqual(self.status(op), "unknown", name)
        self.reconcile(op, "not-applied", [(200, {"issues": [ok], "isLast": True})], attest=True, apply=True)
        self.assertEqual(self.status(op), "reconciled_not_applied")

    # 6. nothing but safe references is persisted
    def test_a_transition_name_never_reaches_the_ledger_or_the_output(self):
        name = "Highly specific workflow " + SECRETS["token"]
        command = args("transition", key="PF-1", to="31", apply=True)
        first = self.run_command(command, [ID, (200, {"transitions": [{"id": "31", "name": name}]}), (200, FRESH), (204, {})])
        self.assertEqual(first["transition"], {"id": "31"})
        self.assertNotIn("Highly specific", jira.Jira(SECRETS).safe(first))
        raw = b"".join(path.read_bytes() for path in (self.root / SCOPE[:32]).iterdir())
        for secret in (name, "Highly specific", SECRETS["token"]):
            self.assertNotIn(secret.encode(), raw)
        self.assertEqual(json.loads(self.rows()[0]["result"]), {"transition": {"id": "31"}, "transitioned": "PF-1"})
        again = args("transition", key="PF-1", to="31", apply=True, operation_id=command.operation_id)
        self.assertEqual(self.run_command(again, []), {**first, "replayed": True})

    def test_stored_form_keeps_only_strict_references(self):
        stored = jira.stored_form({"commented": "PF-1", "commentId": "5", "url": "https://x", "note": "free text",
                                   "transition": {"id": "31", "name": "Done"}, "reconciled": "yes", "extra": {"a": 1}})
        self.assertEqual(stored, {"commented": "PF-1", "commentId": "5", "transition": {"id": "31"}})
        for bad in ({"created": "not a key"}, {"commentId": "5/../x"}, {"transition": {"id": "Done"}},
                    {"transition": "31"}, {"updated": 5}):
            with self.subTest(bad=bad), self.assertRaises(jira.Failure):
                jira.stored_form(bad)

    # 7. the documented success status per mutation kind
    def test_each_mutation_kind_accepts_only_its_documented_success_shape(self):
        transitions = (200, {"transitions": [{"id": "31", "name": "Done"}]})
        cases = (
            ("update", lambda: args("update", key="PF-1", input=self.update_input(), apply=True), [ID, (200, FRESH)], "PUT"),
            ("transition", lambda: args("transition", key="PF-1", to="31", apply=True), [ID, transitions, (200, FRESH)], "POST"),
            ("comment", lambda: args("comment", key="PF-1", input=self.comment_input(), apply=True), [ID], "POST"),
            ("create", lambda: args("create", input=self.create_input(), apply=True), standard_creation_metadata(), "POST"),
        )
        wrong = {"update": [(200, {}), (202, {}), (201, {}), (204, {"x": 1})],
                 "transition": [(200, {}), (202, {}), (201, {"id": "1"}), (204, {"x": 1})],
                 "comment": [(200, {"id": "5"}), (202, {"id": "5"}), (204, {}), (204, {"id": "5"})],
                 "create": [(200, {"key": "PF-2"}), (202, {"key": "PF-2"}), (204, {}), (204, {"key": "PF-2"})]}
        for kind, make, preflight, verb in cases:
            for index, outcome in enumerate(wrong[kind]):
                self.root = self.base / ("%s%d" % (kind, index))
                command = make()
                with self.subTest(kind=kind, outcome=outcome), self.assertRaises(jira.WriteOutcomeUnknown) as caught:
                    self.run_command(command, [*preflight, outcome])
                self.assertEqual(self.methods().count(verb), 1, "exactly one mutation, never retried")
                self.assertEqual(self.status(command.operation_id), "unknown")
                self.assertEqual(caught.exception.detail["operationId"], command.operation_id)
                self.assertRefused("write_fenced", lambda: self.comment([], text="Other"))

    # 9. local pre-validation and honest diagnostics
    def test_missing_apply_flags_fail_before_credentials_connection_or_state(self):
        for argv in (["comment", "PF-1", "--input", "x.local.json", "--apply"],
                     ["update", "PF-1", "--input", "x.local.json", "--apply", "--operation-id", str(uuid.uuid4())],
                     ["transition", "PF-1", "--to", "Done", "--apply", "--operation-id", str(uuid.uuid4())]):
            code, out, err, http = self.run_main(argv)
            self.assertEqual((code, out, self.connects, http.calls), (1, "", 0, []), argv)
            self.assertIn("--", json.loads(err)["error"])
        self.assertFalse(self.root.exists())

    def test_busy_and_cooldown_diagnostics_do_not_claim_that_nothing_was_sent(self):
        with self.writer():
            busy = self.assertRefused("writer_busy", self.writer)
        self.assertIn("no mutation request", str(busy))
        self.assertNotIn("no request was sent", str(busy))
        with self.writer() as ledger:
            ledger.set_cooldown(30)
        refused = self.assertRefused("rate_limit_cooldown", lambda: self.run_command(
            args("comment", key="PF-1", input=self.comment_input(), apply=True), []))
        self.assertIn("no mutation request", str(refused))

    # 10. cooldown persistence
    def test_a_preflight_cooldown_that_cannot_be_stored_is_a_clear_local_ledger_error(self):
        command = args("update", key="PF-1", input=self.update_input(), apply=True)
        with patch.object(jira_ledger.Ledger, "set_cooldown", side_effect=sqlite3.OperationalError("disk I/O error")):
            self.assertRefused("ledger_unavailable", lambda: self.run_command(command, [ID, jira.RateLimited(7)]))
        self.assertEqual((self.rows(), self.methods().count("PUT")), ([], 0))
        with jira_ledger.open_reader(self.root, SCOPE, self.clock) as reader:
            self.assertEqual(reader.cooldown_remaining(), 0)

    def test_a_mutation_rate_limit_settles_status_and_cooldown_in_one_transaction(self):
        command = args("comment", key="PF-1", input=self.comment_input(), apply=True)
        with patch.object(jira_ledger.Ledger, "_store_cooldown", side_effect=sqlite3.OperationalError("disk I/O error")), \
                self.assertRaises(jira.WriteOutcomeUnknown) as caught:
            self.run_command(command, [ID, jira.RateLimited(7)])
        self.assertEqual(caught.exception.detail["operationId"], command.operation_id)
        self.assertEqual(self.status(command.operation_id), "dispatching", "the status was rolled back with the cooldown")
        self.assertEqual(self.methods().count("POST"), 1, "never retried")
        self.assertRefused("write_fenced", lambda: self.comment([], text="Other"))
        self.assertEqual(self.status(command.operation_id), "unknown")

    def test_main_reports_a_nonzero_unknown_with_the_operation_id_when_the_rate_limit_cannot_be_stored(self):
        op = str(uuid.uuid4())
        with patch.object(jira_ledger.Ledger, "reject_rate_limited", side_effect=sqlite3.OperationalError("x")):
            code, out, err, _ = self.run_main(["comment", "PF-1", "--input", self.comment_input(), "--apply",
                                               "--operation-id", op], [ID, jira.RateLimited(5)])
        failure = json.loads(err)
        self.assertEqual((code, out, failure["code"], failure["operationId"]), (1, "", "write_outcome_unknown", op))

    # 11. bounded retry lineage
    def test_more_prior_attempts_than_the_limit_is_an_explained_bounded_refusal_not_a_silent_dead_end(self):
        for attempt in range(jira.MAX_PRIOR_ATTEMPTS + 1):
            self.now[0] += 3601
            command = args("comment", key="PF-1", input=self.comment_input(), apply=True)
            rechecks = [response for _ in range(attempt) for response in (ID, comments_page())]
            with self.assertRaises(jira.RateLimited):
                self.run_command(command, [ID, *rechecks, (429, {})])
        self.now[0] += 3601
        refused = self.assertRefused("too_many_prior_attempts", lambda: self.run_command(
            args("comment", key="PF-1", input=self.comment_input(), apply=True), [ID]))
        self.assertEqual((refused.detail["priorAttempts"], refused.detail["limit"]),
                         (jira.MAX_PRIOR_ATTEMPTS + 1, jira.MAX_PRIOR_ATTEMPTS))
        self.assertNotIn("reconcile", str(refused).lower())
        self.assertIn("different input", str(refused))
        self.assertEqual(self.methods().count("POST"), 0, "refused before any mutation, after one identity read")
        # a deliberately different change has its own empty lineage and proceeds
        self.run_command(args("comment", key="PF-1", input=self.comment_input("Different"), apply=True),
                         [ID, (201, {"id": "77"})])


def adf(*blocks):
    return {"type": "doc", "version": 1, "content": list(blocks)}


def para(*nodes):
    return {"type": "paragraph", "content": list(nodes)}


def text_node(value, marks=None):
    return {"type": "text", "text": value, **({"marks": marks} if marks else {})}


def possible_marker_shapes(op):
    """Documents that are NOT the exact final-paragraph marker but may well be (or quote) it."""
    plain = lambda value, author=ACCOUNT: {"id": "7", "author": {"accountId": author}, "body": jira.plain_adf(value)}
    return {
        "quoted": {"id": "7", "author": {"accountId": ACCOUNT},
                   "body": adf({"type": "blockquote", "content": [para(text_node("pf-op:" + op))]})},
        "embedded then more paragraphs": plain("pf-op:" + op + "\nand more text after"),
        "inline": plain("see pf-op:" + op),
        "trailing text in the final paragraph": plain("pf-op:" + op + " thanks"),
        "bare uuid": plain("ref " + op),
        "dashless uuid": plain("ref " + op.replace("-", "")),
        "upper case": plain("PF-OP:" + op.upper()),
        "other author, edited": plain("pf-op:" + op + " (edited)", author="somebody-else"),
        "inline card url": {"id": "7", "author": {"accountId": ACCOUNT}, "body": adf(
            para(text_node("see")), para({"type": "inlineCard", "attrs": {"url": "https://x.example/c?id=" + op}}))},
        "split formatted text nodes with trailing text": {"id": "7", "author": {"accountId": ACCOUNT}, "body": adf(
            para(text_node("pf-op:" + op[:10]), text_node(op[10:], [{"type": "strong"}]), text_node(" trailing")))},
        "mention-like attribute": {"id": "7", "author": {"accountId": ACCOUNT}, "body": adf(
            para({"type": "mention", "attrs": {"id": "x", "text": "pf-op:" + op}}), para(text_node("end")))},
    }


class PossibleMarkerTests(WriteBase):
    """Fix round 3 / I1: exact-final-paragraph is POSITIVE evidence only. Anything that might be the
    marker forbids calling the write absent, and never counts as applied."""

    def test_any_possible_marker_refuses_not_applied_and_never_counts_as_applied(self):
        for index, name in enumerate(possible_marker_shapes("0" * 36)):
            self.root = self.base / ("na%d" % index)
            op = self.unknown_comment()
            self.now[0] += 900
            comment = possible_marker_shapes(op)[name]
            with self.subTest(name):
                self.assertRefused("marker_unverified", lambda: self.reconcile(
                    op, "not-applied", [ID, comments_page(comment)], attest=True, apply=True))
                self.assertEqual(self.status(op), "unknown")
                self.assertTrue(all(m == "GET" for m in self.methods()))
                # the weaker evidence is never positive evidence
                self.assertRefused("marker_not_found",
                                   lambda: self.reconcile(op, "applied", [ID, comments_page(comment)], apply=True))
                self.assertEqual(self.status(op), "unknown")

    def test_any_possible_marker_of_a_prior_attempt_refuses_a_new_id_retry_with_no_post(self):
        for index, name in enumerate(possible_marker_shapes("0" * 36)):
            self.root = self.base / ("retry%d" % index)
            op = self.unknown_comment()
            self.now[0] += 900
            self.reconcile(op, "not-applied", [ID, comments_page()], attest=True, apply=True)
            retry = args("comment", key="PF-1", input=self.comment_input(), apply=True)
            comment = possible_marker_shapes(op)[name]
            with self.subTest(name):
                self.assertRefused("marker_unverified", lambda: self.run_command(retry, [ID, ID, comments_page(comment)]))
                self.assertNotIn("POST", self.methods())
                self.assertEqual([r["op_id"] for r in self.rows()], [op], "the refused retry left no row")

    def test_an_unrelated_comment_and_the_exact_verified_marker_keep_their_old_meaning(self):
        op = self.unknown_comment()
        self.now[0] += 900
        other = {"id": "7", "author": {"accountId": ACCOUNT}, "body": jira.plain_adf("unrelated\npf-op:" + str(uuid.uuid4()))}
        self.assertRefused("marker_present", lambda: self.reconcile(
            op, "not-applied", [ID, comments_page(other, marker_comment(op))], attest=True, apply=True))
        self.reconcile(op, "not-applied", [ID, comments_page(other)], attest=True, apply=True)
        self.assertEqual(self.status(op), "reconciled_not_applied")

    def test_marker_mentioned_survives_pathological_documents(self):
        op = str(uuid.uuid4())
        # adf_text reads nothing below 50 levels: only the raw scan can still see this marker
        deep = text_node("pf-op:" + op)
        for _ in range(100):
            deep = {"type": "paragraph", "content": [deep]}
        self.assertEqual(jira.adf_text(deep), "")
        self.assertTrue(jira.marker_mentioned(deep, op))
        too_deep = {"type": "paragraph"}
        for _ in range(5000):
            too_deep = {"type": "paragraph", "content": [too_deep]}
        jira.marker_mentioned(too_deep, op)  # must not raise, whatever it answers
        self.assertFalse(jira.marker_mentioned(jira.plain_adf("nothing"), str(uuid.uuid4())))


class RetireUnknownTests(WriteBase):
    """Fix round 3 / I2: explicit local quarantine of an unknown that can never be reconciled."""

    def retire(self, op, responses, apply=False, attest=True, writes=False, **extra):
        api, http = self.api(responses)
        api.allow_writes = writes
        self.http = http
        command = args("reconcile", operation=op, outcome="retired-unknown", apply=apply, attest_not_applied=False,
                       attest_retire_unknown=attest, issue=None, comment_id=None, **extra)
        return jira.execute(command, api, SETTINGS)

    def quiesce(self):
        """Ages every attempt recorded so far past the quiescence wait. Called explicitly, never inside
        retire(), so a fixture that forgets it hits too_soon instead of silently skipping the wait."""
        self.now[0] += jira_ledger.QUIESCENCE_SECONDS

    def unknown_of(self, kind):
        """An attempt with an unknown outcome, recorded at the current fixture time, for every kind."""
        if kind == "comment":
            return self.unknown_comment()
        if kind == "update":
            command, responses = args("update", key="PF-1", input=self.update_input(), apply=True), \
                [ID, (200, FRESH), (500, {})]
        elif kind == "transition":
            command, responses = args("transition", key="PF-1", to="31", apply=True), \
                [ID, (200, {"transitions": [{"id": "31", "name": "Done"}]}), (200, FRESH), (504, {})]
        else:
            command, responses = args("create", input=self.create_input(), apply=True), \
                standard_creation_metadata() + [(502, {})]
        with self.assertRaises(jira.WriteOutcomeUnknown):
            self.run_command(command, responses)
        return command.operation_id

    def test_every_retirement_kind_waits_the_full_quiescence_before_any_read_or_ledger_change(self):
        """Final review / Important: retiring releases the global fence, so a still-delayed request of
        the attempt could overwrite an unrelated later write. Retirement therefore waits exactly as long
        as not-applied does, whatever the evidence would be, and checks the wait before reading Jira."""
        evidence = {"comment": (404, {}), "update": ID, "transition": MOVED,
                    "create": (200, {"key": "PF", "name": "PF"})}
        for index, (kind, response) in enumerate(evidence.items()):
            self.root, self.now[0] = self.base / ("q%d" % index), NOW
            op = self.unknown_of(kind)
            with self.subTest(kind):
                before = self.rows()
                for elapsed, left in ((0, 900), (1, 899), (899, 1)):
                    self.now[0] = NOW + elapsed
                    for apply in (False, True):
                        # the readback a premature retirement would consume is queued, and must stay unread
                        refused = self.assertRefused("too_soon", lambda: self.retire(op, [response], apply=apply))
                        self.assertEqual((refused.detail["retryAfterSeconds"], self.http.calls), (left, []))
                        self.assertIn("heuristic", str(refused))
                        self.assertEqual(self.rows(), before, "an early retirement changes nothing in the ledger")
                self.assertRefused("write_fenced", lambda: self.comment([], text="Unrelated"))
                self.assertEqual(self.http.calls, [], "the fence still holds after the refusals")
                self.now[0] = NOW + jira_ledger.QUIESCENCE_SECONDS  # the boundary itself is enough
                done = self.retire(op, [response], apply=True)
                self.assertEqual((done["status"], len(self.http.calls)), ("retired_unknown", 1))

    def test_retirement_and_not_applied_share_the_quiescence_and_the_wait_is_checked_after_the_owner_flag(self):
        op = self.unknown_comment()
        self.assertRefused("attestation_required", lambda: self.retire(op, [], attest=False))
        retire = self.assertRefused("too_soon", lambda: self.retire(op, []))
        absent = self.assertRefused("too_soon", lambda: self.reconcile(op, "not-applied", [], attest=True))
        self.assertEqual(retire.detail, absent.detail)
        self.assertEqual((self.http.calls, self.status(op)), ([], "unknown"))

    def assertQuarantined(self, op, same_intent_call):
        """The unrelated intents run; this operation and this change do not, for any ID."""
        self.assertRefused("operation_retired", lambda: same_intent_call(op))
        self.assertEqual(self.http.calls, [])

    def test_404_403_moved_and_foreign_identity_retire_with_one_identity_read_and_no_comment_reads(self):
        cases = {"404": ((404, {}), "unavailable"), "403": ((403, {}), "unavailable"), "moved": (MOVED, "moved"),
                 "foreign": (FOREIGN_PROJECT, "moved"), "present": (ID, "present")}
        for index, (name, (response, evidence)) in enumerate(cases.items()):
            self.root = self.base / ("r%d" % index)
            op = self.unknown_comment()
            self.quiesce()
            with self.subTest(name):
                preview = self.retire(op, [response])
                self.assertEqual((preview["preview"], preview["wouldRecord"], preview["evidence"]),
                                 (True, "retired_unknown", evidence))
                self.assertEqual(self.status(op), "unknown", "a preview changes nothing")
                done = self.retire(op, [response], apply=True)
                self.assertEqual((done["status"], done["writeOutcome"], done["localLedgerOnly"]),
                                 ("retired_unknown", "STILL UNKNOWN", True))
                self.assertEqual(len(self.http.calls), 1)
                self.assertEqual((self.http.calls[0][0], self.http.calls[0][1].endswith("/issue/PF-1?fields=project")),
                                 ("GET", True))
                self.assertTrue(not_a_comment_read(self.http.calls))
                self.assertNotIn("OTHER", json.dumps(done), "no raw foreign identity is printed")
                self.assertEqual(self.status(op), "retired_unknown")

    def test_only_typed_safe_evidence_counts_everything_else_fails_and_changes_nothing(self):
        op = self.unknown_comment()
        bad = {"empty": (200, {}), "list": (200, []), "text": (200, "x"), "key not text": (200, {"key": 5, "fields": {}}),
               "key malformed": (200, {"key": "../x", "fields": {"project": {"key": "PF"}}}),
               "project missing": (200, {"key": "PF-1", "fields": {}}),
               "project not text": (200, {"key": "PF-1", "fields": {"project": {"key": 7}}}),
               "500": (500, {}), "502": (502, {}), "401": (401, {}), "400": (400, {}), "429": (429, {}),
               "rate limited": jira.RateLimited(3), "network": jira.Failure("Jira request failed")}
        self.quiesce()
        for name, response in bad.items():
            with self.subTest(name), self.assertRaises(jira.Failure):
                self.retire(op, [response], apply=True)
            self.assertEqual(self.status(op), "unknown", name)
            self.assertEqual(len(self.http.calls), 1)

    def test_the_owner_flag_is_mandatory_exclusive_and_checked_before_any_request(self):
        op = self.unknown_comment()
        self.assertRefused("attestation_required", lambda: self.retire(op, [], attest=False))
        self.assertRefused("attestation_required", lambda: self.retire(op, [], apply=True, attest=False))
        self.assertEqual(self.http.calls, [])
        api, http = self.api([])
        base = {"attest_retire_unknown": True, "attest_not_applied": False, "issue": None, "comment_id": None}
        for outcome, flags in (("applied", {}), ("not-applied", {}),
                               ("retired-unknown", {"attest_not_applied": True}),
                               ("retired-unknown", {"comment_id": "5"})):
            command = args("reconcile", operation=op, outcome=outcome, apply=True, **{**base, **flags})
            with self.subTest(outcome=outcome, flags=flags), self.assertRaises(jira.Failure):
                jira.execute(command, api, SETTINGS)
        self.assertEqual((http.calls, self.status(op)), ([], "unknown"))

    def test_retirement_is_local_only_and_a_writing_client_is_refused(self):
        op = self.unknown_comment()
        with self.assertRaises(jira.Failure):
            self.retire(op, [], apply=True, writes=True)
        self.assertEqual(self.http.calls, [])
        self.quiesce()
        self.retire(op, [(404, {})], apply=True)
        self.assertTrue(all(m == "GET" for m in self.methods()))

    def test_retirement_releases_only_unrelated_intents_and_permanently_fences_the_same_change(self):
        op = self.unknown_comment()
        self.assertRefused("write_fenced", lambda: self.comment([], text="Other"))
        self.quiesce()
        self.retire(op, [(404, {})], apply=True)
        # same ID: closed, no request, whatever Jira looks like
        same = args("comment", key="PF-1", input=self.comment_input(), apply=True, operation_id=op)
        self.assertRefused("operation_retired", lambda: self.run_command(same, []))
        self.assertEqual(self.http.calls, [])
        # new ID, identical change: fenced for every route around it
        for extra in ({}, {"retry_of": op}, {"retry_of": str(uuid.uuid4())}):
            retry = args("comment", key="PF-1", input=self.comment_input(), apply=True, **extra)
            refused = self.assertRefused("intent_retired_unknown", lambda: self.run_command(retry, []))
            self.assertEqual((refused.detail["retiredOperationId"], self.http.calls), (op, []))
        self.assertNotIn("new ID", str(refused))
        # a deliberately different change is NOT blocked
        self.comment([ID, (201, {"id": "9"})], text="Other")
        self.assertEqual(self.methods().count("POST"), 1)
        # and the quarantine is not a not-applied claim
        self.assertRefused("operation_not_reconcilable", lambda: self.reconcile(op, "not-applied", [], attest=True))
        self.assertRefused("operation_not_reconcilable", lambda: self.retire(op, [(404, {})]))
        self.assertEqual(self.status(op), "retired_unknown")

    def test_every_command_kind_keeps_its_own_change_fenced_after_retirement(self):
        update = args("update", key="PF-1", input=self.update_input(), apply=True)
        with self.assertRaises(jira.WriteOutcomeUnknown):
            self.run_command(update, [ID, (200, FRESH), (500, {})])
        self.quiesce()
        self.retire(update.operation_id, [(403, {})], apply=True)
        for extra in ({}, {"retry_of": update.operation_id}):
            again = args("update", key="PF-1", input=self.update_input(), apply=True,
                         **{"expected_updated": LATER, **extra})
            self.assertRefused("intent_retired_unknown", lambda: self.run_command(again, []))
            self.assertEqual(self.http.calls, [])
        self.run_command(args("update", key="PF-1", input=self.update_input("Other"), apply=True),
                         [ID, (200, FRESH), (204, {})])
        transition = args("transition", key="PF-1", to="31", apply=True)
        with self.assertRaises(jira.WriteOutcomeUnknown):
            self.run_command(transition, [ID, (200, {"transitions": [{"id": "31", "name": "Done"}]}), (200, FRESH), (504, {})])
        self.quiesce()
        self.retire(transition.operation_id, [MOVED], apply=True)
        again = args("transition", key="PF-1", to="31", apply=True, retry_of=transition.operation_id)
        self.assertRefused("intent_retired_unknown", lambda: self.run_command(again, []))
        self.assertEqual(self.http.calls, [])
        # a retired update cannot be closed by an applied ATTESTATION (no marker evidence exists)
        self.assertRefused("operation_not_reconcilable", lambda: self.reconcile(update.operation_id, "applied", []))

    def test_a_create_is_retired_after_a_configured_project_read_and_its_change_stays_fenced(self):
        create = args("create", input=self.create_input(), apply=True)
        with self.assertRaises(jira.WriteOutcomeUnknown):
            self.run_command(create, standard_creation_metadata() + [(502, {})])
        op = create.operation_id
        self.quiesce()
        for response in ((200, {"key": "OTHER"}), (200, {}), (404, {}), (403, {})):
            with self.assertRaises(jira.Failure):
                self.retire(op, [response], apply=True)
            self.assertEqual((self.status(op), self.http.calls[0][1].endswith("/project/PF")), ("unknown", True))
        done = self.retire(op, [(200, {"key": "PF", "name": "secret project name"})], apply=True)
        self.assertEqual((done["evidence"], done["status"]), ("project_readable", "retired_unknown"))
        self.assertNotIn("secret project name", json.dumps(done))
        again = args("create", input=self.create_input(), apply=True)
        self.assertRefused("intent_retired_unknown", lambda: self.run_command(again, []))
        self.assertEqual(self.http.calls, [])
        self.run_command(args("create", input=self.create_input("Other"), apply=True),
                         standard_creation_metadata() + [(201, {"key": "PF-4"})])

    def test_other_unknown_rows_still_fence_everything_and_ops_lists_the_retirement_separately(self):
        op = self.unknown_comment()
        with self.writer() as ledger:  # a second, independent unknown (e.g. another crashed writer)
            second = str(uuid.uuid4())
            ledger.begin(second, "comment", "PF-1", ledger.intent("comment", "PF-1", {"body": "B"}), None,
                         ledger.actor(ACCOUNT), None)
        self.quiesce()
        self.retire(op, [(404, {})], apply=True)
        self.assertRefused("write_fenced", lambda: self.comment([], text="Other"))
        listing = jira.ops_command(args("ops", limit=20), SECRETS["site"], "PF", self.root, self.clock)
        self.assertEqual((listing["fenced"], listing["unresolvedTotal"], listing["retiredUnknownTotal"]), (True, 1, 1))
        self.assertEqual([r["operationId"] for r in listing["unresolved"]], [second])
        self.assertEqual([(r["operationId"], r["status"]) for r in listing["retiredUnknown"]], [(op, "retired_unknown")])
        # only safe references: no credential, path or text
        self.assertNotIn(str(self.base), json.dumps(listing))

    def test_the_quarantine_survives_a_process_restart_and_shows_in_ops(self):
        op = self.unknown_comment()
        retire = ["reconcile", op, "--outcome", "retired-unknown", "--attest-retire-unknown", "--apply"]
        # the wait is measured from the stored attempt: a fresh process one second early is still refused
        self.now[0] = NOW + jira_ledger.QUIESCENCE_SECONDS - 1
        before = self.rows()
        code, out, err, http = self.run_main(retire, [(404, {})])
        refused = json.loads(err)
        self.assertEqual((code, out, refused["code"], refused["retryAfterSeconds"], http.calls),
                         (1, "", "too_soon", 1, []))
        self.assertEqual(self.rows(), before)
        self.now[0] = NOW + jira_ledger.QUIESCENCE_SECONDS
        code, out, err, http = self.run_main(retire, [(404, {})])
        self.assertEqual((code, err, json.loads(out)["status"], len(http.calls)), (0, "", "retired_unknown", 1))
        code, out, err, http = self.run_main(["comment", "PF-1", "--input", self.comment_input(), "--apply",
                                              "--operation-id", str(uuid.uuid4())])
        self.assertEqual((code, out, json.loads(err)["code"], http.calls), (1, "", "intent_retired_unknown", []))
        code, out, err, http = self.run_main(["ops"])
        listing = json.loads(out)
        self.assertEqual((code, self.connects, listing["fenced"], listing["retiredUnknownTotal"]), (0, 0, False, 1))
        # a missing owner flag through the real parser
        code, out, err, http = self.run_main(["reconcile", op, "--outcome", "retired-unknown", "--apply"])
        self.assertEqual((code, json.loads(err)["code"], http.calls), (1, "attestation_required", []))
        self.assertEqual(self.status(op), "retired_unknown")

    def test_a_marker_verified_applied_reconciliation_can_close_a_comment_retirement(self):
        op = self.unknown_comment()
        self.quiesce()
        self.retire(op, [(404, {})], apply=True)
        done = self.reconcile(op, "applied", [ID, comments_page(marker_comment(op))], apply=True)
        self.assertEqual(done["status"], "reconciled_applied")
        self.assertRefused("duplicate_intent", lambda: self.comment([], text="Done"))


class JournalAndLineageTests(WriteBase):
    """Fix round 3 / M1-M3."""

    def hot_journal(self):
        """Leave a crash-style hot journal beside the ledger: a spilled, uncommitted transaction."""
        conn = sqlite3.connect(str(self.db()), isolation_level=None)
        conn.execute("PRAGMA cache_size=10")
        conn.execute("BEGIN IMMEDIATE")
        for index in range(60):
            conn.execute("INSERT INTO meta(name,value) VALUES(?,zeroblob(8192))", ("pad%d" % index,))
        journal = self.db().with_name("ledger.sqlite3-journal")
        self.assertGreater(journal.stat().st_size, 0, "the transaction spilled and journaled")
        snapshot = self.base / "snapshot"
        snapshot.mkdir()
        for path in (self.db(), journal):
            (snapshot / path.name).write_bytes(path.read_bytes())
        conn.execute("ROLLBACK")
        conn.close()
        for path in (self.db(), journal):
            path.unlink(missing_ok=True)
        for path in snapshot.iterdir():
            (self.db().parent / path.name).write_bytes(path.read_bytes())

    def test_reconcile_apply_recovers_a_hot_journal_locally_where_read_only_opens_cannot(self):
        op = self.unknown_comment()
        self.hot_journal()
        with self.assertRaises(jira.Refused):
            jira_ledger.open_reader(self.root, SCOPE, self.clock)
        with self.assertRaises(jira.Refused):
            jira.ops_command(args("ops", limit=20), SECRETS["site"], "PF", self.root, self.clock)
        self.assertRefused("ledger_unavailable", lambda: self.reconcile(op, "applied", [ID, comments_page(marker_comment(op))]))
        self.assertEqual(self.http.calls, [])
        done = self.reconcile(op, "applied", [ID, comments_page(marker_comment(op))], apply=True)
        self.assertEqual(done["status"], "reconciled_applied")
        self.assertTrue(all(m == "GET" for m in self.methods()), "recovery never replays the remote write")
        self.assertFalse(self.db().with_name("ledger.sqlite3-journal").exists())
        self.assertEqual(jira.ops_command(args("ops", limit=20), SECRETS["site"], "PF", self.root, self.clock)["ledger"],
                         "present")
        with jira_ledger.open_reader(self.root, SCOPE, self.clock) as reader:
            self.assertIsNone(reader.conn.execute("SELECT 1 FROM meta WHERE name LIKE 'pad%'").fetchone())

    def test_an_empty_database_still_fails_closed_for_apply_and_never_initializes(self):
        directory = self.root / SCOPE[:32]
        directory.mkdir(parents=True)
        self.db().write_bytes(b"")
        self.assertRefused("ledger_unavailable", lambda: self.reconcile(str(uuid.uuid4()), "applied", [], apply=True))
        self.assertEqual(self.db().stat().st_size, 0)

    def test_a_rejection_between_two_attempts_does_not_hide_the_earlier_pending_marker(self):
        first = args("comment", key="PF-1", input=self.comment_input(), apply=True)
        with self.assertRaises(jira.RateLimited):
            self.run_command(first, [ID, (429, {})])
        self.now[0] += 61
        second = args("comment", key="PF-1", input=self.comment_input(), apply=True)
        with self.assertRaises(jira.HttpRejected):
            self.run_command(second, [ID, ID, comments_page(), (403, {})])
        self.assertEqual(self.status(second.operation_id), "rejected")
        late = args("comment", key="PF-1", input=self.comment_input(), apply=True)
        refused = self.assertRefused("prior_marker_found", lambda: self.run_command(
            late, [ID, ID, comments_page(marker_comment(first.operation_id))]))
        self.assertEqual(refused.detail["previousOperationId"], first.operation_id)
        self.assertNotIn("POST", self.methods())
        with self.writer() as ledger:
            intent = ledger.intent("comment", "PF-1", {"body": "Done"})
            self.assertEqual([r["op_id"] for r in ledger.lineage(intent)], [first.operation_id])
            self.assertEqual(ledger.retired(), [])

    def test_a_rejection_that_cannot_be_recorded_says_so_without_claiming_it_was_applied(self):
        command = args("comment", key="PF-1", input=self.comment_input(), apply=True)
        with patch.object(jira_ledger.Ledger, "finish", side_effect=sqlite3.OperationalError("disk I/O error")), \
                self.assertRaises(jira.HttpRejected) as caught:
            self.run_command(command, [ID, (403, {})])
        detail = caught.exception.detail
        self.assertEqual((detail["outcomeRecordConfirmed"], detail["operationId"], detail["httpStatus"]),
                         (False, command.operation_id, 403))
        self.assertIn("may fence", detail["outcomeNote"])
        self.assertNotIn("applied", detail["outcomeNote"])
        self.assertEqual(self.methods().count("POST"), 1, "never retried")
        self.assertRefused("write_fenced", lambda: self.comment([], text="Other"))
        # the normal path reports the confirmed record
        self.root = self.base / "normal"
        normal = args("comment", key="PF-1", input=self.comment_input(), apply=True)
        with self.assertRaises(jira.HttpRejected) as caught:
            self.run_command(normal, [ID, (403, {})])
        self.assertEqual((caught.exception.detail["outcomeRecordConfirmed"], "outcomeNote" in caught.exception.detail),
                         (True, False))


if __name__ == "__main__":
    unittest.main()
