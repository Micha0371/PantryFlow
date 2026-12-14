"""KAN-5: host-local lock, ledger integrity and real multi-process behaviour (fixture-only)."""
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch
import uuid

import jira
import jira_ledger
from test_jira import IDENTITY, SECRETS, args, client, setUpModule, tearDownModule

# Captured at import time, before the fixture harness replaces the default resolver.
REAL_RESOLVER = jira_ledger.default_state_root
SCOPE = jira_ledger.scope_id(SECRETS["site"], "PF")
TOOLS = str(Path(jira.__file__).resolve().parent)
SETTINGS = {"project": "PF"}
NOW = 1_800_000_000

# Runs in a separate interpreter (another process, another working directory).
CHILD = r"""
import argparse, json, os, sys, time
from pathlib import Path
tools, root, inputs, mode, input_file, op = sys.argv[1:7]
sys.path.insert(0, tools)
import jira, jira_ledger
jira.INPUT_DIR = Path(inputs).resolve()
SITE = "https://pantry-test.atlassian.net"
def forbidden_default_root():
    raise AssertionError("child touched the owner's host ledger: inject a temporary state root")
# Same guard as the parent harness: a forgotten injection in this child cannot reach host state.
jira_ledger.default_state_root = forbidden_default_root
if mode == "hold":
    ledger = jira_ledger.open_writer(Path(root), jira_ledger.scope_id(SITE, "PF"), time.time)
    print("LOCKED", flush=True)
    sys.stdin.readline()
    ledger.close()
    sys.exit(0)
class Http:
    sent = 0
    def call(self, method, url, auth=None, body=None):
        Http.sent += 1
        if mode == "crash_preflight":
            os._exit(7)
        if method == "GET":
            return 200, {"key": "PF-1", "fields": {"project": {"key": "PF"}}}
        if mode == "crash_dispatch":
            print("INTENT_DURABLE", flush=True)
            os._exit(7)
        return 201, {"id": "10042"}
api = jira.Jira({"site": SITE, "email": "fixture@example.test", "token": "fixture-secret"}, http=Http(), allow_writes=True)
api.base = SITE + "/rest/api/3"
api.state_root = None if mode == "forgotten_injection" else Path(root)
api.account_id = "child-account"
a = argparse.Namespace(command="comment", key="PF-1", input=input_file, apply=True, operation_id=op,
                       expected_updated=None, retry_of=None)
try:
    print(json.dumps({"result": jira.execute(a, api, {"project": "PF"}), "sent": Http.sent}), flush=True)
except jira.Failure as exc:
    print(json.dumps({"code": exc.code, "sent": Http.sent}), flush=True)
except AssertionError:
    print(json.dumps({"guard": "raised", "sent": Http.sent}), flush=True)
"""


class Base(unittest.TestCase):
    def setUp(self):
        self.base = Path(tempfile.mkdtemp(prefix="pf-ledger-unit-")).resolve()
        self.addCleanup(shutil.rmtree, self.base, True)
        self.root, self.inputs = self.base / "state", self.base / "inputs"
        self.inputs.mkdir()
        self.clock = lambda: NOW

    def writer(self):
        return jira_ledger.open_writer(self.root, SCOPE, self.clock)

    def comment_input(self, text="Done"):
        path = self.inputs / "comment.local.json"
        path.write_text(json.dumps({"body": text}), encoding="utf-8")
        return str(path)

    def api(self, responses):
        api, http = client(responses)
        api.state_root, api.clock = self.root, self.clock
        return api, http

    def rows(self):
        reader = jira_ledger.open_reader(self.root, SCOPE, self.clock)
        if reader is None:
            return []
        with reader:
            return [dict(r) for r in reader.conn.execute("SELECT * FROM ops ORDER BY seq")]

    def db(self):
        return self.root / SCOPE[:32] / "ledger.sqlite3"


class LedgerTests(Base):
    def test_default_resolver_raises_under_fixtures_so_a_forgotten_injection_cannot_touch_the_owners_ledger(self):
        with self.assertRaises(AssertionError):
            jira_ledger.default_state_root()
        with self.assertRaises(AssertionError):
            jira_ledger.open_writer(None, SCOPE, self.clock)
        api, http = client([])
        api.state_root = None
        command = args("comment", key="PF-1", input=self.comment_input(), apply=True)
        with self.assertRaises(AssertionError):
            jira.execute(command, api, SETTINGS)
        self.assertEqual(http.calls, [])

    def test_real_resolver_is_per_os_user_outside_worktrees_and_ignores_the_environment(self):
        decoy = str(self.base / "decoy")
        env = {"LOCALAPPDATA": decoy, "APPDATA": decoy, "HOME": decoy, "XDG_STATE_HOME": decoy}
        with patch.dict(os.environ, env):
            path = REAL_RESOLVER()
        self.assertTrue(path.is_absolute())
        self.assertEqual(path.parts[-2:], ("PantryFlow", "jira-ledger"))
        self.assertFalse(path.is_relative_to(self.base))
        self.assertFalse(path.is_relative_to(Path(TOOLS).parents[1]), "state must live outside every worktree")
        if sys.platform == "win32":
            self.assertNotIn("Roaming", path.parts)
            self.assertIn("Local", path.parts)

    def test_scope_is_site_and_project_only(self):
        site = SECRETS["site"]
        # Fixed contract: SHA-256 of b"pantryflow-jira-scope\nhttps://pantry-test.atlassian.net\nPF",
        # precomputed once with hashlib so a change to the scope derivation cannot pass silently.
        self.assertEqual(jira_ledger.scope_id("https://pantry-test.atlassian.net", "PF"),
                         "98d2e08e63dd275cef9b4b76aa5141dd40b074ffbf2727928e68436fac9d1476")
        self.assertNotEqual(jira_ledger.scope_id(site, "PF"), jira_ledger.scope_id(site, "KAN"))
        self.assertNotEqual(jira_ledger.scope_id(site, "PF"), jira_ledger.scope_id("https://other.atlassian.net", "PF"))
        self.assertRegex(jira_ledger.scope_id(site, "PF"), r"^[0-9a-f]{64}$")

    def test_readers_never_create_state_and_writers_initialize_it_durably(self):
        self.assertIsNone(jira_ledger.open_reader(self.root, SCOPE, self.clock))
        self.assertFalse(self.root.exists(), "a read must not create state")
        with self.writer() as ledger:
            self.assertEqual(ledger.conn.execute("PRAGMA journal_mode").fetchone()[0], "delete")
            self.assertEqual(ledger.conn.execute("PRAGMA synchronous").fetchone()[0], 2)  # FULL
            self.assertEqual(ledger._meta("schema"), 1)
        with jira_ledger.open_reader(self.root, SCOPE, self.clock) as reader:
            self.assertEqual(reader.unresolved(), [])
            with self.assertRaises(sqlite3.OperationalError):
                reader.conn.execute("INSERT INTO meta(name,value) VALUES('x',1)")

    def test_lock_file_is_stable_and_a_second_writer_fails_fast(self):
        with self.writer():
            lock = self.root / SCOPE[:32] / "write.lock"
            self.assertTrue(lock.exists())
            with self.assertRaises(jira.Refused) as caught:
                self.writer()
            self.assertEqual(caught.exception.code, "writer_busy")
        self.assertTrue(lock.exists(), "the lock file is never unlinked")
        self.writer().close()
        self.writer().close()

    def test_operation_marker_and_ids_validation(self):
        good = str(uuid.uuid4())
        self.assertEqual(jira.operation_id(good), good)
        for bad in (good.upper(), good.replace("-", ""), "x", "", str(uuid.uuid1()), good[:-1] + "g",
                    "00000000-0000-4000-c000-000000000000"):
            with self.subTest(bad=bad), self.assertRaises(jira.Failure):
                jira.operation_id(bad)
        self.assertEqual(jira.marker_label(good), "pfop-" + good.replace("-", ""))

    def test_instants_compare_across_timezone_formats(self):
        parse = jira_ledger.parse_instant
        self.assertEqual(parse("2026-11-12T01:00:00.000+0100"), parse("2026-11-12T00:00:00Z"))
        self.assertEqual(parse("2026-11-12T01:00:00.000+01:00"), parse("2026-11-12T00:00:00.000+0000"))
        self.assertNotEqual(parse("2026-11-12T01:00:00.000+0100"), parse("2026-11-12T01:00:00.000+0000"))
        for bad in ("", None, "2026-11-12", "2026-13-12T01:00:00Z", "2026-11-12T01:00:00", "x" * 40, 5):
            with self.subTest(bad=bad), self.assertRaises(jira.Failure):
                parse(bad)

    def test_offsets_outside_the_iso_range_are_rejected_instead_of_normalised_into_another_offset(self):
        parse = jira_ledger.parse_instant
        for bad in ("+0060", "+00:99", "+0160", "-0060", "+2400", "-24:00", "+0075", "+99:00"):
            with self.subTest(bad=bad), self.assertRaises(jira.Failure):
                parse("2026-11-12T01:00:00.000" + bad)
        # real Jira formats and the extremes of the valid range still work
        self.assertEqual(parse("2026-11-12T01:00:00.000+0100"), parse("2026-11-12T00:00:00Z"))
        self.assertEqual(parse("2026-11-12T01:00:00+01:00"), parse("2026-11-12T00:00:00+0000"))
        self.assertEqual(parse("2026-11-12T05:45:00+0545"), parse("2026-11-12T00:00:00Z"))
        self.assertEqual(parse("2026-11-12T00:00:00-2359"), parse("2026-11-12T23:59:00Z"))

    def test_an_existing_empty_ledger_fails_closed_and_is_never_reinitialized_with_a_new_key(self):
        directory = self.root / SCOPE[:32]
        directory.mkdir(parents=True)
        zero = lambda: self.db().write_bytes(b"")

        def schema_less():
            conn = sqlite3.connect(str(self.db()), isolation_level=None)
            conn.execute("CREATE TABLE gone(x)")
            conn.execute("DROP TABLE gone")
            conn.close()

        for name, make in (("zero-byte file", zero), ("empty sqlite database", schema_less)):
            self.db().unlink(missing_ok=True)
            make()
            before = self.db().read_bytes()
            for opener in (self.writer, lambda: jira_ledger.open_reader(self.root, SCOPE, self.clock)):
                with self.subTest(name), self.assertRaises(jira.Refused) as caught:
                    opener()
                self.assertEqual(caught.exception.code, "ledger_unavailable")
            self.assertEqual(self.db().read_bytes(), before, "no schema and no key were written")
            # the whole command path: refused before a single request
            api, http = self.api([])
            api.state_root = self.root
            command = args("comment", key="PF-1", input=self.comment_input(), apply=True)
            with self.assertRaises(jira.Refused) as caught:
                jira.execute(command, api, SETTINGS)
            self.assertEqual((caught.exception.code, http.calls), ("ledger_unavailable", []))
            with self.assertRaises(jira.Refused):
                jira.ops_command(args("ops", limit=20), SECRETS["site"], "PF", self.root, self.clock)
            # the lock was released: a later writer fails the same way rather than reporting "busy"
            with self.assertRaises(jira.Refused) as caught:
                self.writer()
            self.assertEqual(caught.exception.code, "ledger_unavailable")
        # a genuinely new database still initializes
        self.db().unlink()
        self.writer().close()
        self.assertTrue(self.db().stat().st_size > 0)

    def test_missing_replaced_or_unknown_ledger_state_fails_closed_and_never_regenerates_the_key(self):
        with self.writer() as ledger:
            ledger.begin("00000000-0000-4000-8000-000000000001", "comment", "PF-1",
                         ledger.intent("comment", "PF-1", {"body": "x"}), None, ledger.actor("a"), None)
        original = sqlite3.connect(str(self.db())).execute("SELECT value FROM meta WHERE name='key'").fetchone()[0]

        def mutate(sql, *params):
            conn = sqlite3.connect(str(self.db()), isolation_level=None)
            conn.execute(sql, params)
            conn.close()

        def key_row():
            conn = sqlite3.connect(str(self.db()))
            try:
                return conn.execute("SELECT value FROM meta WHERE name='key'").fetchone()
            finally:
                conn.close()

        # replaced key with a self-consistent check: existing operation MACs no longer verify
        fresh = os.urandom(32)
        mutate("UPDATE meta SET value=? WHERE name='key'", fresh)
        mutate("UPDATE meta SET value=? WHERE name='key_check'", jira_ledger._key_check(fresh))
        with self.assertRaises(jira.Refused) as caught:
            self.writer()
        self.assertEqual(caught.exception.code, "ledger_key_invalid")
        self.assertEqual(key_row()[0], fresh, "the tampered key must not be silently replaced")
        mutate("UPDATE meta SET value=? WHERE name='key'", original)
        mutate("UPDATE meta SET value=? WHERE name='key_check'", jira_ledger._key_check(original))
        self.writer().close()  # restoring the genuine key works again

        mutate("DELETE FROM meta WHERE name='key'")
        for opener in (self.writer, lambda: jira_ledger.open_reader(self.root, SCOPE, self.clock)):
            with self.assertRaises(jira.Refused) as caught:
                opener()
            self.assertEqual(caught.exception.code, "ledger_key_invalid")
        self.assertIsNone(key_row(), "a missing key must never be regenerated")
        mutate("INSERT INTO meta(name,value) VALUES('key',?)", original)
        mutate("UPDATE meta SET value=2 WHERE name='schema'")
        with self.assertRaises(jira.Refused) as caught:
            self.writer()
        self.assertEqual(caught.exception.code, "ledger_unsupported")

    def test_key_deletion_fails_closed_even_before_any_operation_exists(self):
        self.writer().close()
        conn = sqlite3.connect(str(self.db()), isolation_level=None)
        conn.execute("DELETE FROM meta WHERE name='key'")
        conn.close()
        with self.assertRaises(jira.Refused):
            self.writer()

    def test_corrupt_files_fail_closed_without_emitting_paths(self):
        self.writer().close()
        self.db().write_bytes(b"this is not a sqlite database" * 50)
        with self.assertRaises(jira.Refused) as caught:
            self.writer()
        self.assertEqual(caught.exception.code, "ledger_unavailable")
        self.assertNotIn(str(self.base), str(caught.exception) + json.dumps(caught.exception.detail))

    def test_orphaned_dispatching_rows_become_unknown_at_the_next_lock_acquisition(self):
        with self.writer() as ledger:
            ledger.begin("00000000-0000-4000-8000-000000000002", "create", "PF",
                         ledger.intent("create", "PF", {}), None, None, None)
        self.assertEqual(self.rows()[0]["status"], "dispatching")
        with self.writer() as ledger:
            row = ledger.get("00000000-0000-4000-8000-000000000002")
            self.assertEqual((row["status"], row["reason"]), ("unknown", "crash_after_intent"))

    def test_cooldown_default_cap_floor_and_expiry_use_the_injected_clock(self):
        now = [NOW]
        with jira_ledger.open_writer(self.root, SCOPE, lambda: now[0]) as ledger:
            for given, seconds in ((None, 60), (5, 5), (0, 1), (999999, 3600), (3600, 3600)):
                now[0] = NOW
                with self.subTest(given=given):
                    self.assertEqual(ledger.set_cooldown(given), seconds)
                    self.assertEqual(ledger.cooldown_remaining(), seconds)
                    now[0] = NOW + seconds - 1
                    self.assertEqual(ledger.cooldown_remaining(), 1)
                    now[0] = NOW + seconds
                    self.assertEqual(ledger.cooldown_remaining(), 0)
                ledger.conn.execute("DELETE FROM meta WHERE name='cooldown_until'")


class ProcessTests(Base):
    def setUp(self):
        super().setUp()
        self.elsewhere = Path(tempfile.mkdtemp(prefix="pf-ledger-cwd-")).resolve()
        self.addCleanup(shutil.rmtree, self.elsewhere, True)

    def spawn(self, mode, op=""):
        # A different process AND working directory: state must not depend on the worktree.
        proc = subprocess.Popen([sys.executable, "-I", "-c", CHILD, TOOLS, str(self.root), str(self.inputs), mode,
                                 self.comment_input(), op], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                stderr=subprocess.PIPE, text=True, cwd=str(self.elsewhere))
        timer = threading.Timer(60, proc.kill)  # failure guard only; never part of the synchronisation
        timer.start()
        self.addCleanup(self.reap, proc, timer)
        return proc

    @staticmethod
    def reap(proc, timer):
        timer.cancel()
        if proc.poll() is None:
            proc.kill()
        proc.wait()
        for stream in (proc.stdin, proc.stdout, proc.stderr):
            if stream:
                stream.close()

    def finish(self, proc):
        out, err = proc.communicate(timeout=60)
        return out, err

    def test_a_writer_in_another_process_blocks_this_one_with_zero_http(self):
        holder = self.spawn("hold")
        self.assertEqual(holder.stdout.readline().strip(), "LOCKED")  # synchronised on the pipe
        api, http = self.api([])
        command = args("comment", key="PF-1", input=self.comment_input(), apply=True)
        with self.assertRaises(jira.Refused) as caught:
            jira.execute(command, api, SETTINGS)
        self.assertEqual(caught.exception.code, "writer_busy")
        self.assertEqual(http.calls, [])
        holder.stdin.write("\n")
        holder.stdin.flush()
        self.finish(holder)
        self.assertEqual(holder.returncode, 0)
        # once released, the very same write is possible
        api, http = self.api([(200, IDENTITY), (201, {"id": "1"})])
        self.assertEqual(jira.execute(command, api, SETTINGS)["commentId"], "1")

    def test_this_process_holding_the_lock_blocks_a_child_writer_with_zero_http(self):
        with self.writer():
            child = self.spawn("comment", str(uuid.uuid4()))
            out, _ = self.finish(child)
        self.assertEqual(json.loads(out.splitlines()[-1]), {"code": "writer_busy", "sent": 0})

    def test_crash_after_durable_intent_leaves_an_unknown_fence_for_every_later_write(self):
        op = str(uuid.uuid4())
        child = self.spawn("crash_dispatch", op)
        out, _ = self.finish(child)
        self.assertEqual(child.returncode, 7)
        self.assertIn("INTENT_DURABLE", out)
        # The OS released the lock with the process; the intent is on disk, visible read-only.
        with jira_ledger.open_reader(self.root, SCOPE, self.clock) as reader:
            self.assertEqual([r["op_id"] for r in reader.unresolved()], [op])
        listing = jira.ops_command(args("ops", limit=20), SECRETS["site"], "PF", self.root, self.clock)
        self.assertTrue(listing["fenced"])
        self.assertEqual(listing["unresolved"][0]["operationId"], op)
        # A different target with a new ID is fenced too, with zero requests.
        api, http = self.api([])
        other = args("comment", key="PF-2", input=self.comment_input("Different"), apply=True)
        with self.assertRaises(jira.Refused) as caught:
            jira.execute(other, api, SETTINGS)
        self.assertEqual(caught.exception.code, "write_fenced")
        self.assertEqual(caught.exception.detail["operationId"], op)
        self.assertEqual(http.calls, [])
        self.assertEqual(self.rows()[0]["status"], "unknown")
        self.assertEqual(self.rows()[0]["reason"], "crash_after_intent")
        # The same ID is never replayed automatically either.
        again = args("comment", key="PF-1", input=self.comment_input(), apply=True, operation_id=op)
        with self.assertRaises(jira.Refused) as caught:
            jira.execute(again, api, SETTINGS)
        self.assertEqual(caught.exception.code, "operation_unresolved")
        self.assertEqual(http.calls, [])
        # Reads stay available during the fence.
        api, http = self.api([(200, IDENTITY), (200, {"key": "PF-1", "fields": {"summary": "S"}})])
        self.assertEqual(jira.execute(args("get", key="PF-1"), api, SETTINGS)["key"], "PF-1")

    def test_the_child_interpreter_also_refuses_the_default_host_state_resolver(self):
        # The child is told NOT to inject a root; its own guard must stop it before any state or request.
        child = self.spawn("forgotten_injection", str(uuid.uuid4()))
        out, _ = self.finish(child)
        self.assertEqual(json.loads(out.splitlines()[-1]), {"guard": "raised", "sent": 0})
        self.assertFalse(self.root.exists())

    def test_a_crash_during_preflight_leaves_no_intent_and_no_fence(self):
        child = self.spawn("crash_preflight", str(uuid.uuid4()))
        self.finish(child)
        self.assertEqual(child.returncode, 7)
        self.assertEqual(self.rows(), [])
        api, http = self.api([(200, IDENTITY), (201, {"id": "7"})])
        command = args("comment", key="PF-1", input=self.comment_input(), apply=True)
        self.assertEqual(jira.execute(command, api, SETTINGS)["commentId"], "7")


if __name__ == "__main__":
    unittest.main()
