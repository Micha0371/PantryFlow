"""Host-local write coordination for the Jira CLI (KAN-5).

One OS user on one host: a non-blocking write lock plus a small SQLite ledger of
operation IDs, keyed intent fingerprints and outcomes. It is NOT a distributed lock
and NOT a security boundary against the same OS user. It never stores raw input,
payloads, text, credentials or e-mail addresses, and every diagnostic is a fixed
message: no local path is ever emitted.
"""
from contextlib import contextmanager
import ctypes
from ctypes import wintypes
import datetime
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import sys

SCHEMA_VERSION = 1
UNRESOLVED = ("dispatching", "unknown")
SUCCESS = ("confirmed", "reconciled_applied")
# Operator-quarantined unknown: the outcome is STILL UNKNOWN. It never fences unrelated intents, but
# it fences its own operation ID and every other ID with the same intent, permanently.
RETIRED = "retired_unknown"
# After these a new operation ID is a retry of the same intent (rechecked before sending).
LINEAGE = ("rejected_rate_limited", "reconciled_not_applied")
COOLDOWN_DEFAULT = 60
COOLDOWN_CAP = 3600
QUIESCENCE_SECONDS = 15 * 60
LEDGER_MESSAGE = "Operation ledger is unavailable or inconsistent; no write was sent"


class Failure(Exception):
    """Only fixed, safe messages belong in this exception; detail holds safe JSON values."""
    code = None

    def __init__(self, message="", **detail):
        super().__init__(message)
        self.detail = detail


class Refused(Failure):
    """A deliberate local refusal with a stable machine-readable code."""

    def __init__(self, code, message, **detail):
        super().__init__(message, **detail)
        self.code = code


class DispatchToken:
    """Single-use permission for exactly one mutation request, issued only after the
    operation's intent was committed durably."""

    def __init__(self, operation_id):
        self.operation_id = operation_id
        self._used = False

    def consume(self):
        if self._used:
            return False
        self._used = True
        return True


# --- time ---------------------------------------------------------------------------

_INSTANT = re.compile(r"(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:?\d{2})",
                      re.ASCII)


def parse_instant(text):
    """Parse an ISO-8601 timestamp (Jira's +0100 style included) to an aware UTC instant."""
    match = _INSTANT.fullmatch(text) if isinstance(text, str) else None
    if not match:
        raise Failure("Timestamp must look like 2026-11-12T01:00:00.000+0100")
    year, month, day, hour, minute, second, fraction, zone = match.groups()
    try:
        if zone == "Z":
            offset = datetime.timedelta(0)
        else:
            digits = zone[1:].replace(":", "")
            if int(digits[:2]) > 23 or int(digits[2:]) > 59:
                raise ValueError("offset out of range")
            offset = datetime.timedelta(hours=int(digits[:2]), minutes=int(digits[2:]))
            offset = -offset if zone[0] == "-" else offset
        local = datetime.datetime(int(year), int(month), int(day), int(hour), int(minute), int(second),
                                  int(((fraction or "") + "000000")[:6]), tzinfo=datetime.timezone(offset))
    except (ValueError, OverflowError):
        raise Failure("Timestamp must look like 2026-11-12T01:00:00.000+0100") from None
    return local.astimezone(datetime.timezone.utc)


def instant_text(instant):
    return instant.isoformat(timespec="microseconds")


def utc_text(seconds):
    return datetime.datetime.fromtimestamp(seconds, datetime.timezone.utc).isoformat(timespec="seconds")


# --- host-local state location --------------------------------------------------------

def _local_app_data():
    class GUID(ctypes.Structure):
        _fields_ = [("Data1", wintypes.DWORD), ("Data2", wintypes.WORD), ("Data3", wintypes.WORD),
                    ("Data4", ctypes.c_ubyte * 8)]

    # FOLDERID_LocalAppData; deliberately not derived from environment variables or Roaming.
    folder = GUID(0xF1B32785, 0x6FBA, 0x4FCF, (ctypes.c_ubyte * 8)(0x9D, 0x55, 0x7B, 0x8E, 0x7F, 0x15, 0x70, 0x91))
    shell, ole = ctypes.WinDLL("shell32.dll"), ctypes.WinDLL("ole32.dll")
    shell.SHGetKnownFolderPath.argtypes = [ctypes.POINTER(GUID), wintypes.DWORD, wintypes.HANDLE,
                                           ctypes.POINTER(ctypes.c_void_p)]
    shell.SHGetKnownFolderPath.restype = ctypes.c_long
    ole.CoTaskMemFree.argtypes = [ctypes.c_void_p]
    ole.CoTaskMemFree.restype = None
    pointer = ctypes.c_void_p()
    try:
        if shell.SHGetKnownFolderPath(ctypes.byref(folder), 0, None, ctypes.byref(pointer)) != 0 or not pointer.value:
            raise Refused("ledger_unavailable", LEDGER_MESSAGE)
        return Path(ctypes.wstring_at(pointer.value))
    finally:
        if pointer.value:
            ole.CoTaskMemFree(pointer)


def default_state_root():
    """Per-OS-user host-local state, outside every worktree. No override exists on
    purpose; tests pass an explicit temporary root instead."""
    if sys.platform == "win32":
        base = _local_app_data()
    else:
        import pwd
        base = Path(pwd.getpwuid(os.getuid()).pw_dir) / ".local" / "state"
    return base / "PantryFlow" / "jira-ledger"


def scope_id(site, project):
    return hashlib.sha256(("pantryflow-jira-scope\n" + site + "\n" + project).encode("utf-8")).hexdigest()


# --- write lock -------------------------------------------------------------------------

class WriteLock:
    """Stable, never-unlinked lock file; the OS drops the lock when the process dies."""

    def __init__(self, path):
        self.path = path
        self.fd = None

    def acquire(self):
        try:
            fd = os.open(self.path, os.O_RDWR | os.O_CREAT | getattr(os, "O_BINARY", 0), 0o600)
        except OSError:
            raise Refused("ledger_unavailable", LEDGER_MESSAGE) from None
        try:
            if sys.platform == "win32":
                import msvcrt
                os.lseek(fd, 0, os.SEEK_SET)
                msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            os.close(fd)
            raise Refused("writer_busy", "Another Jira writer is active for this site and project on this host; "
                                         "no mutation request was sent (authentication reads may have been)") from None
        self.fd = fd

    def release(self):
        if self.fd is None:
            return
        try:
            if sys.platform == "win32":
                import msvcrt
                os.lseek(self.fd, 0, os.SEEK_SET)
                msvcrt.locking(self.fd, msvcrt.LK_UNLCK, 1)
        except OSError:
            pass
        os.close(self.fd)
        self.fd = None


@contextmanager
def _storage():
    try:
        yield
    except sqlite3.Error:
        raise Refused("ledger_unavailable", LEDGER_MESSAGE) from None


# --- ledger -------------------------------------------------------------------------------

TABLES = (
    "CREATE TABLE meta(name TEXT PRIMARY KEY, value)",
    "CREATE TABLE ops(seq INTEGER PRIMARY KEY AUTOINCREMENT, op_id TEXT UNIQUE NOT NULL, kind TEXT NOT NULL,"
    " target TEXT NOT NULL, intent TEXT NOT NULL, mac TEXT NOT NULL, status TEXT NOT NULL, reason TEXT,"
    " http_status INTEGER, result TEXT, guard TEXT, actor TEXT, retry_of TEXT,"
    " created INTEGER NOT NULL, updated INTEGER NOT NULL)")


def _key_check(key):
    return hashlib.sha256(b"pantryflow-jira-ledger-key-check\0" + key).hexdigest()


class Ledger:
    def __init__(self, conn, key, scope, clock, lock=None):
        self.conn, self.key, self.scope, self.clock, self.lock = conn, key, scope, clock, lock

    def __enter__(self):
        return self

    def __exit__(self, *_exc):
        self.close()

    def close(self):
        try:
            self.conn.close()
        finally:
            if self.lock:
                self.lock.release()

    def _now(self):
        return int(self.clock())

    def _mac(self, domain, parts):
        data = json.dumps([domain, self.scope, parts], separators=(",", ":"), sort_keys=True, ensure_ascii=True)
        return hmac.new(self.key, data.encode("ascii"), hashlib.sha256).hexdigest()

    def intent(self, kind, target, payload):
        """Keyed fingerprint of WHAT is being changed; excludes the operation ID and guards."""
        return self._mac("intent", [kind, target, payload])

    def actor(self, account_id):
        return self._mac("actor", [account_id])

    def row_mac(self, op_id, kind, target, intent, actor):
        return self._mac("row", [op_id, kind, target, intent, actor or ""])

    @contextmanager
    def _transaction(self):
        self.conn.execute("BEGIN IMMEDIATE")
        try:
            yield
        except BaseException:
            try:
                self.conn.execute("ROLLBACK")
            except sqlite3.Error:
                pass
            raise
        self.conn.execute("COMMIT")

    def _meta(self, name, default=None):
        row = self.conn.execute("SELECT value FROM meta WHERE name=?", (name,)).fetchone()
        return default if row is None else row[0]

    # reads
    def get(self, op_id):
        with _storage():
            row = self.conn.execute("SELECT * FROM ops WHERE op_id=?", (op_id,)).fetchone()
            return dict(row) if row else None

    def rows_for_intent(self, intent):
        with _storage():
            return [dict(r) for r in self.conn.execute("SELECT * FROM ops WHERE intent=? ORDER BY seq", (intent,))]

    def unresolved(self):
        with _storage():
            return [dict(r) for r in self.conn.execute(
                "SELECT * FROM ops WHERE status IN ('dispatching','unknown') ORDER BY seq")]

    def retired(self):
        with _storage():
            return [dict(r) for r in self.conn.execute("SELECT * FROM ops WHERE status=? ORDER BY seq", (RETIRED,))]

    def lineage(self, intent):
        """Attempts since the last CONFIRMED success that may still have been applied: the ones a
        new-ID retry must account for. A definitive rejection of a later attempt says nothing about
        an earlier 429 or not-applied attempt, so it is skipped, not a boundary."""
        run = []
        for row in reversed(self.rows_for_intent(intent)):
            if row["status"] in SUCCESS:
                break
            if row["status"] in LINEAGE:
                run.append(row)
        return list(reversed(run))

    def cooldown_remaining(self):
        with _storage():
            return max(0, int(self._meta("cooldown_until", 0)) - self._now())

    # writes
    def begin(self, op_id, kind, target, intent, guard, actor, retry_of):
        """Durably record the intent (full commit) and only then issue the single-use token."""
        now = self._now()
        with _storage(), self._transaction():
            self.conn.execute(
                "INSERT INTO ops(op_id,kind,target,intent,mac,status,guard,actor,retry_of,created,updated)"
                " VALUES (?,?,?,?,?,'dispatching',?,?,?,?,?)",
                (op_id, kind, target, intent, self.row_mac(op_id, kind, target, intent, actor), guard, actor,
                 retry_of, now, now))
        return DispatchToken(op_id)

    def finish(self, op_id, status, reason, http_status=None, result=None):
        self._settle(op_id, ("dispatching",), status, reason, http_status, result)

    def reconcile(self, op_id, allowed, status, reason, result=None):
        self._settle(op_id, allowed, status, reason, None, result)

    def _settle(self, op_id, allowed, status, reason, http_status, result):
        marks = ",".join("?" * len(allowed))
        with _storage(), self._transaction():
            cursor = self.conn.execute(
                "UPDATE ops SET status=?, reason=?, http_status=COALESCE(?, http_status),"
                " result=COALESCE(?, result), updated=? WHERE op_id=? AND status IN (" + marks + ")",
                (status, reason, http_status, None if result is None else json.dumps(result, sort_keys=True),
                 self._now(), op_id, *allowed))
            if cursor.rowcount != 1:
                raise Refused("operation_changed", "The operation record changed; nothing was recorded")

    def _store_cooldown(self, retry_after):
        seconds = COOLDOWN_DEFAULT if retry_after is None else min(max(int(retry_after), 1), COOLDOWN_CAP)
        until = max(self._now() + seconds, int(self._meta("cooldown_until", 0)))
        self.conn.execute("INSERT INTO meta(name,value) VALUES('cooldown_until',?)"
                          " ON CONFLICT(name) DO UPDATE SET value=excluded.value", (until,))
        return seconds

    def set_cooldown(self, retry_after):
        with _storage(), self._transaction():
            return self._store_cooldown(retry_after)

    def reject_rate_limited(self, op_id, retry_after):
        """Status and cooldown in ONE transaction: both are stored or neither (the row then
        stays 'dispatching', which becomes an 'unknown' fence at the next lock acquisition)."""
        with _storage(), self._transaction():
            cursor = self.conn.execute(
                "UPDATE ops SET status='rejected_rate_limited', reason='rate_limited', http_status=429,"
                " updated=? WHERE op_id=? AND status='dispatching'", (self._now(), op_id))
            if cursor.rowcount != 1:
                raise Refused("operation_changed", "The operation record changed; nothing was recorded")
            return self._store_cooldown(retry_after)


def _verify(conn, scope, clock, lock):
    """Fail closed on anything unexpected; never regenerate a missing or replaced key."""
    try:
        meta = dict(conn.execute("SELECT name, value FROM meta").fetchall())
    except sqlite3.Error:
        raise Refused("ledger_unavailable", LEDGER_MESSAGE) from None
    if meta.get("schema") != SCHEMA_VERSION:
        raise Refused("ledger_unsupported", "Operation ledger has an unknown schema version; no write was sent")
    key = meta.get("key")
    if not isinstance(key, bytes) or len(key) != 32 or meta.get("key_check") != _key_check(key) \
            or meta.get("scope") != scope:
        raise Refused("ledger_key_invalid", "Operation ledger key is missing or replaced; refusing to continue. "
                                            "Existing operations cannot be trusted; no write was sent")
    ledger = Ledger(conn, key, scope, clock, lock)
    try:
        for row in conn.execute("SELECT op_id,kind,target,intent,actor,mac FROM ops"):
            if not hmac.compare_digest(ledger.row_mac(*row[:5]), row[5]):
                raise Refused("ledger_key_invalid", "Operation ledger key is missing or replaced; refusing to "
                                                    "continue. Existing operations cannot be trusted; no write was sent")
    except sqlite3.Error:
        raise Refused("ledger_unavailable", LEDGER_MESSAGE) from None
    return ledger


def _connect(path, readonly):
    if readonly:
        conn = sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=5, isolation_level=None)
        conn.execute("PRAGMA query_only=ON")
    else:
        conn = sqlite3.connect(str(path), timeout=5, isolation_level=None)
        conn.execute("PRAGMA journal_mode=DELETE")
        conn.execute("PRAGMA synchronous=FULL")
    conn.row_factory = sqlite3.Row
    return conn


def _is_empty(conn):
    return conn.execute("SELECT count(*) FROM sqlite_master").fetchone()[0] == 0


def _initialize(conn, scope):
    """First applied use only: schema, random HMAC key and its check in ONE durable transaction."""
    key = secrets.token_bytes(32)
    conn.execute("BEGIN IMMEDIATE")
    try:
        if not _is_empty(conn):
            raise Refused("ledger_unavailable", LEDGER_MESSAGE)
        for statement in TABLES:
            conn.execute(statement)
        conn.executemany("INSERT INTO meta(name,value) VALUES(?,?)",
                         [("schema", SCHEMA_VERSION), ("scope", scope), ("key", key), ("key_check", _key_check(key))])
    except BaseException:
        conn.execute("ROLLBACK")
        raise
    conn.execute("COMMIT")


def has_ledger(root, scope):
    root = default_state_root() if root is None else Path(root)
    return (root / scope[:32] / "ledger.sqlite3").is_file()


def open_writer(root, scope, clock, existing_only=False):
    """Take the scope's write lock (fail fast), open or initialize the ledger, and turn any
    intent a crashed writer left in 'dispatching' into 'unknown'. Creates state, unless
    existing_only: then a missing ledger file is 'operation_not_found' and nothing is created.
    Opening as the writer also performs SQLite's hot-journal rollback (local state only; the
    remote write is never replayed), which a read-only open cannot."""
    root = default_state_root() if root is None else Path(root)
    directory = root / scope[:32]
    try:
        os.makedirs(directory, mode=0o700, exist_ok=True)
    except OSError:
        raise Refused("ledger_unavailable", LEDGER_MESSAGE) from None
    lock = WriteLock(directory / "write.lock")
    lock.acquire()
    conn = None
    try:
        database = directory / "ledger.sqlite3"
        existed = database.exists()  # decided under the lock, before sqlite creates anything
        if existing_only and not existed:
            raise Refused("operation_not_found", "No such operation for this site and project")
        conn = _connect(database, readonly=False)
        if _is_empty(conn):
            if existed:
                # An existing zero-byte or schema-less ledger may once have held operations and
                # a key: never mint a new key over it.
                raise Refused("ledger_unavailable", LEDGER_MESSAGE)
            _initialize(conn, scope)
        ledger = _verify(conn, scope, clock, lock)
        with ledger._transaction():
            conn.execute("UPDATE ops SET status='unknown', reason='crash_after_intent', updated=?"
                         " WHERE status='dispatching'", (ledger._now(),))
        return ledger
    except sqlite3.Error:
        error = Refused("ledger_unavailable", LEDGER_MESSAGE)
    except BaseException:
        if conn:
            conn.close()
        lock.release()
        raise
    if conn:
        conn.close()
    lock.release()
    raise error


def open_reader(root, scope, clock):
    """Read-only view of existing state; never creates, migrates or converts anything.
    Returns None when this scope has no ledger yet."""
    root = default_state_root() if root is None else Path(root)
    path = root / scope[:32] / "ledger.sqlite3"
    if not path.is_file():
        return None
    try:
        conn = _connect(path, readonly=True)
        try:
            if _is_empty(conn):
                raise Refused("ledger_unavailable", LEDGER_MESSAGE)  # the file exists: not "absent"
            return _verify(conn, scope, clock, None)
        except BaseException:
            conn.close()
            raise
    except sqlite3.Error:
        raise Refused("ledger_unavailable", LEDGER_MESSAGE) from None
