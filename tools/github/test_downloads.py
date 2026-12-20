from email.message import Message
import hashlib
import http.client
import io
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from urllib import error

import github
from test_github import TOKEN, REPO

BLOB = "https://productionresultssa3.blob.core.windows.net/actions-results/x?sig=SECRETSIG"
SECRETSIG = "SECRETSIG"


def headers(*pairs):
    message = Message()
    for name, value in pairs:
        message.add_header(name, value)
    return message


def http_error(code, *pairs):
    return error.HTTPError("https://example.invalid/x", code, "msg", headers(*pairs), io.BytesIO(b""))


class FakeResponse:
    def __init__(self, body=b"", status=200, *pairs):
        self.body, self.status, self.headers = io.BytesIO(body), status, headers(*pairs)
        self.closed = False

    def read(self, size=-1):
        return self.body.read(size)

    def read1(self, size=-1):
        return self.body.read(size)

    def close(self):
        self.closed = True

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


class TrickleResponse(FakeResponse):
    """read() would block until the buffer fills on a trickling host; only read1() is allowed."""

    def __init__(self, body=b"", piece=2, status=200, *pairs):
        super().__init__(body, status, *pairs)
        self.piece = piece

    def read(self, size=-1):
        raise AssertionError("read() blocks until the buffer is full; use read1()")

    def read1(self, size=-1):
        return self.body.read(min(self.piece, size) if size > 0 else self.piece)


class FakeOpener:
    def __init__(self, outcome):
        self.outcome, self.requests, self.timeouts = outcome, [], []

    def __call__(self, req, timeout=None):
        self.requests.append(req)
        self.timeouts.append(timeout)
        if isinstance(self.outcome, Exception):
            raise self.outcome
        return self.outcome


def real_http(outcome):
    http = github.HTTP()
    opener = FakeOpener(outcome)
    return http, opener, patch.object(http.opener, "open", opener)


class FakeDownloadHTTP:
    def __init__(self, located, chunks=(b"hello",)):
        self.located, self.chunks = located, list(chunks)
        self.locate_calls, self.stream_calls = [], []

    def locate(self, url, auth):
        self.locate_calls.append((url, auth))
        if isinstance(self.located, Exception):
            raise self.located
        return self.located

    def stream(self, url, cap, seconds):
        self.stream_calls.append((url, cap, seconds))
        yield from self.chunks


class TempCase(unittest.TestCase):
    def setUp(self):
        holder = tempfile.TemporaryDirectory()
        self.addCleanup(holder.cleanup)
        self.tmp = Path(holder.name).resolve()


class StorageUrlTests(unittest.TestCase):
    def test_accepts_allowed_hosts(self):
        for host in ("productionresultssa0.blob.core.windows.net", "productionresultssa19.blob.core.windows.net",
                     "productionresultssa30.blob.core.windows.net", "productionresultssa199.blob.core.windows.net",
                     "pipelines.actions.githubusercontent.com", "A.B.actions.githubusercontent.com"):
            url, got = github.storage_url("https://" + host + "/p?sig=1")
            self.assertEqual(got, host.lower())
            self.assertTrue(url.startswith("https://"))

    def test_accepts_trailing_dot_and_port_443(self):
        self.assertEqual(github.storage_url("https://pipelines.actions.githubusercontent.com./p")[1],
                         "pipelines.actions.githubusercontent.com")
        self.assertEqual(github.storage_url("https://pipelines.actions.githubusercontent.com:443/p")[1],
                         "pipelines.actions.githubusercontent.com")

    def test_refuses_bad_locations_without_leaking(self):
        bad = ["http://pipelines.actions.githubusercontent.com/x",
               "https://user:pw@pipelines.actions.githubusercontent.com/x",
               "https://pipelines.actions.githubusercontent.com:8443/x",
               "https://productionresultssa25.blob.core.windows.net/x",
               "https://productionresultssa200.blob.core.windows.net/x",
               "https://productionresultssa20.blob.core.windows.net/x",
               "https://evil.blob.core.windows.net/x",
               "https://actions.githubusercontent.com/x",
               "https://x.actions.githubusercontent.com.evil.com/x",
               "https://evilactions.githubusercontent.com/x",
               "", None, 5, "https://pipelines.actions.githubusercontent.com/x\ny"]
        for location in bad:
            for value in (location, location + "?sig=SECRETSIG" if isinstance(location, str) and location else location):
                with self.subTest(location=repr(value)):
                    with self.assertRaises(github.Failure) as caught:
                        github.storage_url(value)
                    self.assertNotIn(SECRETSIG, str(caught.exception))
                    self.assertNotIn("/x", str(caught.exception))

    def test_refusal_names_only_host(self):
        with self.assertRaises(github.Failure) as caught:
            github.storage_url("https://evil.example.com/path?sig=SECRETSIG")
        self.assertEqual(str(caught.exception), "Download redirect refused: host not allowed: evil.example.com")
        with self.assertRaises(github.Failure) as caught:
            github.storage_url("")
        self.assertEqual(str(caught.exception), "Download redirect refused")

    def test_non_host_refusals_do_not_name_an_allowed_host(self):
        for location in ("https://evil\\@pipelines.actions.githubusercontent.com/x",
                         "https://user:pw@pipelines.actions.githubusercontent.com/x",
                         "https://pipelines.actions.githubusercontent.com:8443/x",
                         "http://pipelines.actions.githubusercontent.com/x"):
            with self.subTest(location=location):
                with self.assertRaises(github.Failure) as caught:
                    github.storage_url(location)
                self.assertEqual(str(caught.exception), "Download redirect refused")


class LocateTests(unittest.TestCase):
    def test_redirect_returns_single_location(self):
        http, opener, patcher = real_http(http_error(302, ("Location", BLOB)))
        with patcher:
            status, hdrs, location = http.locate(github.API + "/x", "Bearer t")
        self.assertEqual((status, location), (302, BLOB))
        self.assertEqual(opener.requests[0].get_header("Authorization"), "Bearer t")
        self.assertEqual(opener.requests[0].get_method(), "GET")

    def test_two_locations_give_none(self):
        http, _, patcher = real_http(http_error(302, ("Location", BLOB), ("Location", BLOB)))
        with patcher:
            self.assertEqual(http.locate(github.API + "/x", "Bearer t")[2], None)

    def test_success_gives_none_and_closes(self):
        response = FakeResponse(b"{}", 200)
        http, _, patcher = real_http(response)
        with patcher:
            status, _, location = http.locate(github.API + "/x", "Bearer t")
        self.assertEqual((status, location), (200, None))
        self.assertTrue(response.closed)

    def test_error_status_gives_none(self):
        http, _, patcher = real_http(http_error(404))
        with patcher:
            self.assertEqual(http.locate(github.API + "/x", "Bearer t")[::2], (404, None))

    def test_rate_limit_raises(self):
        http, _, patcher = real_http(http_error(429, ("Retry-After", "7")))
        with patcher, self.assertRaises(github.RateLimited) as caught:
            http.locate(github.API + "/x", "Bearer t")
        self.assertEqual(caught.exception.retry_after, 7)

    def test_protocol_error_is_transient(self):
        client_, _, patcher = real_http(http.client.BadStatusLine("x"))
        with patcher, self.assertRaises(github.TransientFailure):
            client_.locate(github.API + "/x", "Bearer t")

    def test_network_error_is_transient(self):
        http, _, patcher = real_http(error.URLError("boom"))
        with patcher, self.assertRaises(github.TransientFailure):
            http.locate(github.API + "/x", "Bearer t")


class StreamTests(unittest.TestCase):
    def run_stream(self, outcome, cap=1000, seconds=300):
        http, opener, patcher = real_http(outcome)
        with patcher:
            return b"".join(http.stream("https://pipelines.actions.githubusercontent.com/p", cap, seconds)), opener

    def test_request_has_no_authorization(self):
        data, opener = self.run_stream(FakeResponse(b"abc"))
        self.assertEqual(data, b"abc")
        request = opener.requests[0]
        names = {name.lower() for name, _ in request.header_items()}
        self.assertEqual(names, {"accept", "user-agent"})
        self.assertEqual(opener.timeouts, [25])
        self.assertEqual(request.get_method(), "GET")

    def test_reads_with_read1_only(self):
        data, _ = self.run_stream(TrickleResponse(b"abcdefg", 2, 200, ("Content-Length", "7")))
        self.assertEqual(data, b"abcdefg")

    def test_trickle_hits_the_deadline_between_pieces(self):
        ticks = iter([0, 10, 400, 800])
        with patch.object(github.time, "monotonic", lambda: next(ticks)):
            with self.assertRaises(github.Failure) as caught:
                self.run_stream(TrickleResponse(b"abcdefg", 1), seconds=300)
        self.assertEqual(str(caught.exception), "Download exceeded the time limit")

    def test_second_redirect_refused(self):
        with self.assertRaises(github.Failure) as caught:
            self.run_stream(http_error(302, ("Location", BLOB)))
        self.assertEqual(str(caught.exception), "Download redirect refused: second redirect")

    def test_error_status_refused(self):
        with self.assertRaises(github.Failure) as caught:
            self.run_stream(http_error(403))
        self.assertEqual(str(caught.exception), "Storage host refused the download (HTTP 403)")

    def test_declared_length_over_cap(self):
        with self.assertRaises(github.Failure) as caught:
            self.run_stream(FakeResponse(b"abc", 200, ("Content-Length", "5000")), cap=1000)
        self.assertEqual(str(caught.exception), "Download exceeds the size limit")

    def test_body_over_cap_with_lying_length(self):
        with self.assertRaises(github.Failure) as caught:
            self.run_stream(FakeResponse(b"x" * 2000, 200, ("Content-Length", "10")), cap=1000)
        self.assertEqual(str(caught.exception), "Download exceeds the size limit")

    def test_deadline(self):
        ticks = iter([0, 1000, 2000, 3000])
        with patch.object(github.time, "monotonic", lambda: next(ticks)):
            with self.assertRaises(github.Failure) as caught:
                self.run_stream(FakeResponse(b"abc"), seconds=300)
        self.assertEqual(str(caught.exception), "Download exceeded the time limit")

    def test_network_error_is_transient(self):
        with self.assertRaises(github.TransientFailure) as caught:
            self.run_stream(error.URLError("boom"))
        self.assertEqual(str(caught.exception), "Download failed; check network and TLS")

    def test_protocol_error_is_transient(self):
        with self.assertRaises(github.TransientFailure) as caught:
            self.run_stream(http.client.IncompleteRead(b"ab"))
        self.assertEqual(str(caught.exception), "Download failed; check network and TLS")

    def test_early_end_is_a_failure(self):
        with self.assertRaises(github.Failure) as caught:
            self.run_stream(FakeResponse(b"abc", 200, ("Content-Length", "10")))
        self.assertEqual(str(caught.exception), "Download ended early; nothing was saved")

    def test_early_end_saves_nothing(self):
        http_, _, patcher = real_http(FakeResponse(b"abc", 200, ("Content-Length", "10")))
        with tempfile.TemporaryDirectory() as name, patcher:
            with self.assertRaises(github.Failure):
                github.save_stream(http_.stream("https://pipelines.actions.githubusercontent.com/p", 1000, 300),
                                   Path(name) / "a.log", 1000)
            self.assertEqual(list(Path(name).iterdir()), [])


class SaveStreamTests(TempCase):
    def listing(self):
        return sorted(p.name for p in self.tmp.iterdir())

    def test_success(self):
        final = self.tmp / "a.txt"
        result = github.save_stream([b"he", b"llo"], final, 100, 5, hashlib.sha256(b"hello").hexdigest())
        self.assertEqual(result, {"path": str(final), "bytes": 5, "sha256": hashlib.sha256(b"hello").hexdigest()})
        self.assertEqual(final.read_bytes(), b"hello")
        self.assertEqual(self.listing(), ["a.txt"])

    def test_failures_leave_nothing(self):
        def boom():
            yield b"abc"
            raise github.Failure("Download exceeded the time limit")
        cases = [([b"x" * 11], 10, None, None, "Download exceeds the size limit"),
                 ([b"abc"], 100, 4, None, "Download size did not match GitHub's record"),
                 ([b"abc"], 100, None, "0" * 64, "Download digest did not match GitHub's record"),
                 (boom(), 100, None, None, "Download exceeded the time limit")]
        for chunks, cap, size, digest, message in cases:
            with self.subTest(message=message):
                with self.assertRaises(github.Failure) as caught:
                    github.save_stream(chunks, self.tmp / "a.txt", cap, size, digest)
                self.assertEqual(str(caught.exception), message)
                self.assertEqual(self.listing(), [])

    def test_preexisting_part_survives(self):
        part = self.tmp / "a.txt.part"
        part.write_bytes(b"theirs")
        with self.assertRaises(FileExistsError):
            github.save_stream([b"new"], self.tmp / "a.txt", 100)
        self.assertEqual(part.read_bytes(), b"theirs")

    def test_existing_final_is_untouched(self):
        final = self.tmp / "a.txt"
        final.write_bytes(b"old")
        with self.assertRaises(github.Failure) as caught:
            github.save_stream([b"new"], final, 100)
        self.assertEqual(str(caught.exception), "Output file already exists")
        self.assertEqual(final.read_bytes(), b"old")
        self.assertEqual(self.listing(), ["a.txt"])


MESSAGE = "Output directory must be new or empty, not a link, and outside the tool's repository"


class OutDirTests(TempCase):
    def setUp(self):
        super().setUp()
        self.root = self.tmp / "repo"
        self.root.mkdir()
        self.work = self.tmp / "work"
        self.work.mkdir()
        patcher = patch.object(github, "REPO_ROOT", self.root)
        patcher.start()
        self.addCleanup(patcher.stop)

    def refused(self, path):
        with self.assertRaises(github.Failure) as caught:
            github.prepare_out(str(path))
        self.assertEqual(str(caught.exception), MESSAGE)

    def test_accepts_new_nested_and_empty(self):
        nested = self.work / "a" / "b"
        self.assertEqual(github.prepare_out(str(nested)), nested.resolve())
        self.assertFalse(nested.exists())
        github.ensure_out(nested)
        self.assertTrue(nested.is_dir())
        self.assertEqual(github.prepare_out(str(nested)), nested.resolve())

    def test_refuses_non_empty_directory(self):
        (self.work / "f").write_bytes(b"x")
        self.refused(self.work)

    def test_refuses_file(self):
        file = self.work / "f"
        file.write_bytes(b"x")
        self.refused(file)

    def test_refuses_inside_repo_root(self):
        self.refused(self.root)
        self.refused(self.root / "sub" / "dir")

    def test_refuses_symlink(self):
        target = self.work / "target"
        target.mkdir()
        link = self.work / "link"
        try:
            os.symlink(target, link, target_is_directory=True)
        except (OSError, NotImplementedError):
            self.skipTest("symlinks unavailable")
        self.refused(link)

    def test_ensure_out_rechecks(self):
        (self.work / "f").write_bytes(b"x")
        with self.assertRaises(github.Failure) as caught:
            github.ensure_out(self.work)
        self.assertEqual(str(caught.exception), MESSAGE)


class DownloadTests(TempCase):
    def make(self, fake):
        return github.GitHub(TOKEN, REPO, http=fake)

    def test_first_hop_has_auth_and_stream_gets_storage_url(self):
        fake = FakeDownloadHTTP((302, {}, BLOB))
        result = self.make(fake).download("/repos/" + REPO + "/actions/jobs/1/logs", 1000, self.tmp / "1.log")
        self.assertEqual(fake.locate_calls[0][1], "Bearer " + TOKEN)
        self.assertEqual(fake.stream_calls, [(BLOB, 1000, github.DOWNLOAD_SECONDS)])
        self.assertEqual(result["redirectHost"], "productionresultssa3.blob.core.windows.net")
        self.assertEqual(result["bytes"], 5)
        self.assertEqual(set(result), {"path", "bytes", "sha256", "redirectHost"})

    def test_redirect_without_usable_location(self):
        for status in (301, 302, 308):
            with self.subTest(status=status):
                gh = self.make(FakeDownloadHTTP((status, {}, None)))
                with self.assertRaises(github.Failure) as caught:
                    gh.download("/x", 10, self.tmp / "a")
                self.assertEqual(str(caught.exception), "GitHub answered with an unusable download redirect")

    def test_stream_closed_on_every_failure(self):
        closed = []

        class Chunks:
            """Like a generator, but not closed by garbage collection: only an explicit close() counts."""

            def __init__(self):
                self.items = iter([b"hello", b"world"])

            def __iter__(self):
                return self

            def __next__(self):
                return next(self.items)

            def close(self):
                closed.append(True)

        class Closing(FakeDownloadHTTP):
            def stream(self, url, cap, seconds):
                return Chunks()

        gh = self.make(Closing((302, {}, BLOB)))
        for cap, size, digest in ((5, None, None), (100, 99, None), (100, None, "0" * 64)):
            with self.subTest(cap=cap, size=size, digest=digest):
                closed.clear()
                with self.assertRaises(github.Failure) as caught:
                    gh.download("/x", cap, self.tmp / "a", expected_size=size, expected_sha256=digest)
                self.assertEqual(closed, [True], str(caught.exception))
                self.assertEqual(list(self.tmp.iterdir()), [])

    def test_ok_without_redirect(self):
        gh = self.make(FakeDownloadHTTP((200, {}, None)))
        with self.assertRaises(github.Failure) as caught:
            gh.download("/x", 10, self.tmp / "a")
        self.assertEqual(str(caught.exception), "GitHub answered without a download redirect")

    def test_404(self):
        gh = self.make(FakeDownloadHTTP((404, {}, None)))
        with self.assertRaises(github.HttpStatusFailure) as caught:
            gh.download("/x", 10, self.tmp / "a")
        self.assertEqual(caught.exception.status, 404)

    def test_disallowed_redirect_leaves_nothing_and_does_not_leak(self):
        bad = "https://evil.example.com/p?sig=SECRETSIG"
        fake = FakeDownloadHTTP((302, {}, bad))
        gh = self.make(fake)
        with self.assertRaises(github.Failure) as caught:
            gh.download("/x", 10, self.tmp / "a")
        self.assertNotIn(SECRETSIG, str(caught.exception))
        self.assertNotIn(TOKEN, str(caught.exception))
        self.assertEqual(list(self.tmp.iterdir()), [])
        self.assertEqual(fake.stream_calls, [])
        self.assertIn(bad, gh.sensitive)

    def test_rate_limit_propagates(self):
        gh = self.make(FakeDownloadHTTP(github.RateLimited(3)))
        with self.assertRaises(github.RateLimited):
            gh.download("/x", 10, self.tmp / "a")

    def test_route_checks(self):
        gh = self.make(FakeDownloadHTTP((302, {}, BLOB)))
        for route in ("x", "/a://b"):
            with self.assertRaises(github.Failure):
                gh.download(route, 10, self.tmp / "a")


class JobsLogsHTTP:
    """Fake with both the JSON call path and the download path."""

    def __init__(self, routes, located=None, chunks=(b"log line\n",)):
        self.routes, self.calls = routes, []
        self.located = located or (302, {}, BLOB)
        self.chunks = list(chunks)
        self.locate_calls, self.stream_calls = [], []

    def call(self, method, url, auth=None, body=None):
        path = url.replace(github.API, "")
        self.calls.append((method, path))
        response = self.routes[path.split("?")[0] if path.split("?")[0] in self.routes else path]
        if isinstance(response, list):
            return response.pop(0)
        return response

    def locate(self, url, auth):
        self.locate_calls.append((url, auth))
        return self.located

    def stream(self, url, cap, seconds):
        self.stream_calls.append((url, cap, seconds))
        yield from self.chunks


RUN_ID = "424242"
JOBS_ROUTE = "/repos/" + REPO + "/actions/runs/" + RUN_ID + "/jobs"
ARTIFACTS_ROUTE = "/repos/" + REPO + "/actions/runs/" + RUN_ID + "/artifacts"
JOB_LOG_ROUTE = "/repos/" + REPO + "/actions/jobs/777/logs"
SETTINGS = {"repo": REPO}


def jobs_payload():
    return {"total_count": 2, "jobs": [
        {"id": 777, "name": "unit secretname", "status": "completed", "conclusion": "failure",
         "started_at": "2026-12-20T10:00:00Z", "completed_at": "2026-12-20T10:05:00Z",
         "steps": [{"name": "Checkout", "conclusion": "success"}, {"name": "Run tests", "conclusion": "failure"},
                   {"name": "Skipped", "conclusion": "skipped"}]},
        {"id": 778, "name": "lint", "status": "in_progress", "conclusion": None,
         "started_at": "2026-12-20T10:00:00Z", "completed_at": None, "steps": []}]}


def artifacts_payload():
    return {"total_count": 2, "artifacts": [
        {"id": 5, "name": "report", "size_in_bytes": 1234, "expired": False, "expires_at": "2027-01-01T00:00:00Z"},
        {"id": 6, "name": "old", "size_in_bytes": 9, "expired": True, "expires_at": "2026-01-01T00:00:00Z"}]}


def run_cli(argv, http, identity=True):
    import json
    from contextlib import redirect_stderr, redirect_stdout
    from unittest.mock import MagicMock
    from test_github import IDENTITY
    if identity:
        http.routes["/repos/" + REPO] = IDENTITY
    credential = MagicMock(return_value=TOKEN)
    out, err = io.StringIO(), io.StringIO()
    with tempfile.TemporaryDirectory() as directory:
        config = Path(directory) / "config.local.json"
        config.write_text(json.dumps(SETTINGS), encoding="utf-8")
        with patch.object(github, "CONFIG", config), patch.object(github, "credential", credential), \
                patch.object(github, "HTTP", return_value=http), \
                patch.object(github.sys, "argv", ["github.py"] + argv), \
                redirect_stdout(out), redirect_stderr(err):
            code = github.main()
    return code, out.getvalue(), err.getvalue(), credential


class ActionIdTests(unittest.TestCase):
    def test_parser_refuses_bad_ids(self):
        for value in ("0", "-1", "abc", "1" * 21, "01", "", "1.5"):
            for command in (["jobs", value], ["logs", value, "--out", "x"]):
                with self.subTest(command=command[0], value=value):
                    with self.assertRaises(github.Failure):
                        github.parser().parse_args(command)

    def test_parser_accepts_ids(self):
        self.assertEqual(github.parser().parse_args(["jobs", "1" * 20]).run_id, "1" * 20)
        parsed = github.parser().parse_args(["logs", "9", "--out", "x", "--repo", REPO])
        self.assertEqual((parsed.job_id, parsed.out), ("9", "x"))
        self.assertFalse(hasattr(parsed, "apply"))
        with self.assertRaises(github.Failure):
            github.parser().parse_args(["logs", "9"])


class JobsTests(unittest.TestCase):
    def jobs(self, routes):
        fake = JobsLogsHTTP(routes)
        gh = github.GitHub(TOKEN, REPO, http=fake)
        return github.list_jobs(github.argparse.Namespace(command="jobs", run_id=RUN_ID), gh), fake

    def test_happy_path(self):
        result, fake = self.jobs({JOBS_ROUTE: (200, {}, jobs_payload()), ARTIFACTS_ROUTE: (200, {}, artifacts_payload())})
        self.assertEqual(result["run"], 424242)
        self.assertEqual(result["jobs"][0], {"id": 777, "name": "unit secretname", "status": "completed",
                                             "conclusion": "failure", "started": "2026-12-20T10:00:00Z",
                                             "completed": "2026-12-20T10:05:00Z", "failedSteps": ["Run tests"]})
        self.assertEqual(result["jobs"][1]["failedSteps"], [])
        self.assertIsNone(result["jobs"][1]["completed"])
        self.assertEqual(result["artifacts"], [
            {"id": 5, "name": "report", "sizeInBytes": 1234, "expired": False, "expires": "2027-01-01T00:00:00Z"},
            {"id": 6, "name": "old", "sizeInBytes": 9, "expired": True, "expires": "2026-01-01T00:00:00Z"}])
        self.assertFalse(result["artifactsTruncated"])
        self.assertTrue(all(call[0] == "GET" for call in fake.calls))
        self.assertEqual(fake.calls[0][1], JOBS_ROUTE + "?per_page=100")

    def test_pagination_and_truncated_artifacts(self):
        link = {"Link": '<https://api.github.com/x?page=2>; rel="next"'}
        first = {"jobs": [jobs_payload()["jobs"][0]]}
        second = {"jobs": [jobs_payload()["jobs"][1]]}
        artifacts = artifacts_payload()
        artifacts["total_count"] = 150
        result, fake = self.jobs({JOBS_ROUTE: [(200, link, first), (200, {}, second)],
                                  ARTIFACTS_ROUTE: (200, {}, artifacts)})
        self.assertEqual([j["id"] for j in result["jobs"]], [777, 778])
        self.assertTrue(result["artifactsTruncated"])
        self.assertIn("page=2", fake.calls[1][1])

    def test_too_many_pages(self):
        link = {"Link": '<https://api.github.com/x?page=2>; rel="next"'}
        pages = [(200, link, {"jobs": []}) for _ in range(github.CHECK_PAGES)]
        with self.assertRaises(github.Failure) as caught:
            self.jobs({JOBS_ROUTE: pages})
        self.assertEqual(str(caught.exception), "Too many jobs to list; inspect them in GitHub")

    def test_malformed_responses(self):
        for routes, message in (({JOBS_ROUTE: (200, {}, {"jobs": "x"})}, "Unexpected GitHub jobs response"),
                                ({JOBS_ROUTE: (200, {}, [])}, "Unexpected GitHub jobs response"),
                                ({JOBS_ROUTE: (200, {}, jobs_payload()), ARTIFACTS_ROUTE: (200, {}, {"artifacts": 1})},
                                 "Unexpected GitHub artifacts response")):
            with self.subTest(message=message):
                with self.assertRaises(github.Failure) as caught:
                    self.jobs(routes)
                self.assertEqual(str(caught.exception), message)

    def test_untrusted_types_become_none(self):
        payload = {"jobs": [{"id": "7", "name": 5, "status": None, "conclusion": ["x"], "started_at": 1,
                             "steps": [{"name": "ok", "conclusion": "failure"}, {"name": 3, "conclusion": "failure"}, "x"]}]}
        art = {"artifacts": [{"id": True, "name": None, "size_in_bytes": "9", "expired": "yes", "expires_at": 3}]}
        result, _ = self.jobs({JOBS_ROUTE: (200, {}, payload), ARTIFACTS_ROUTE: (200, {}, art)})
        job = result["jobs"][0]
        self.assertIsNone(job["id"])
        self.assertIsNone(job["name"])
        self.assertEqual(job["failedSteps"], ["ok"])
        artifact = result["artifacts"][0]
        self.assertEqual((artifact["id"], artifact["sizeInBytes"], artifact["expires"]), (None, None, None))

    def test_main_prints_jobs(self):
        http = JobsLogsHTTP({JOBS_ROUTE: (200, {}, jobs_payload()), ARTIFACTS_ROUTE: (200, {}, artifacts_payload())})
        code, out, err, _ = run_cli(["jobs", RUN_ID], http)
        self.assertEqual(code, 0, err)
        self.assertEqual(github.json.loads(out)["run"], 424242)


class LogsTests(TempCase):
    def test_non_empty_out_fails_before_any_request(self):
        (self.tmp / "keep").write_text("x")
        http = JobsLogsHTTP({})
        code, out, err, credential = run_cli(["logs", "777", "--out", str(self.tmp)], http)
        self.assertEqual(code, 1)
        credential.assert_not_called()
        self.assertEqual(http.calls, [])
        self.assertEqual(http.locate_calls, [])
        self.assertEqual(http.stream_calls, [])
        self.assertEqual(github.json.loads(err)["error"], github.OUT_MESSAGE)

    def test_repo_inside_tool_repository_refused_before_request(self):
        http = JobsLogsHTTP({})
        code, _, err, credential = run_cli(["logs", "777", "--out", str(github.REPO_ROOT / "newlogs")], http)
        self.assertEqual(code, 1)
        credential.assert_not_called()
        self.assertEqual(github.json.loads(err)["error"], github.OUT_MESSAGE)
        self.assertEqual(http.calls, [])

    def test_happy_path_writes_log_and_prints_metadata_only(self):
        target = self.tmp / "logs"
        http = JobsLogsHTTP({}, chunks=(b"secret log ", b"content\n"))
        code, out, err, _ = run_cli(["logs", "777", "--out", str(target)], http)
        self.assertEqual(code, 0, err)
        written = target / "job-777.log"
        self.assertEqual(written.read_bytes(), b"secret log content\n")
        result = github.json.loads(out)
        self.assertEqual(result, {"job": 777, "files": [{"path": str(written), "bytes": 19,
                                                          "sha256": hashlib.sha256(b"secret log content\n").hexdigest()}],
                                  "redirectHost": "productionresultssa3.blob.core.windows.net"})
        for text in (out, err):
            self.assertNotIn("secret log", text)
            self.assertNotIn(SECRETSIG, text)
            self.assertNotIn("actions-results", text)
        self.assertEqual(http.locate_calls[0][0], github.API + JOB_LOG_ROUTE)
        self.assertEqual(http.stream_calls[0][1], github.LOG_CAP)
        self.assertEqual([c[0] for c in http.calls], ["GET"])

    def test_allowlist_refusal_before_credential(self):
        for argv in (["jobs", RUN_ID], ["logs", "777", "--out", "unused"]):
            http = JobsLogsHTTP({})
            code, out, err, credential = run_cli(argv + ["--repo", "Micha0371/Unlisted"], http, identity=False)
            with self.subTest(command=argv[0]):
                self.assertEqual(code, 1)
                credential.assert_not_called()
                self.assertEqual(http.calls, [])
                self.assertEqual(github.json.loads(err)["code"], "repo_not_allowed")


def make_zip(path, entries, patch_names=None):
    """entries: list of (name_or_ZipInfo, data). patch_names: {old: new} same-length byte swaps."""
    import zipfile
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, data in entries:
            archive.writestr(name, data)
    raw = buffer.getvalue()
    for old, new in (patch_names or {}).items():
        raw = raw.replace(old, new)
    Path(path).write_bytes(raw)
    return Path(path)


def zip_info(name, mode=None, flags=0):
    import zipfile
    info = zipfile.ZipInfo(name)
    if mode is not None:
        info.external_attr = mode << 16
    info.flag_bits |= flags
    return info


class SafeExtractTests(TempCase):
    def extract(self, entries, patch_names=None):
        archive = make_zip(self.tmp / "a.zip", entries, patch_names)
        target = self.tmp / "out"
        return github.safe_extract(archive, target), target

    def refuse(self, entries, patch_names=None):
        archive = make_zip(self.tmp / "a.zip", entries, patch_names)
        target = self.tmp / "out"
        with self.assertRaises(github.Failure) as caught:
            github.safe_extract(archive, target)
        self.assertEqual(str(caught.exception), "Archive refused: unsafe or oversized entry")
        self.assertFalse(target.exists())

    def test_happy_path_with_nested_directories(self):
        result, target = self.extract([("top.txt", b"one"), ("dir/", b""), ("dir/sub/deep.txt", b"three!"),
                                       ("implicit/file.bin", b"\x00\x01")])
        self.assertEqual(result, {"dir": str(target), "files": 3, "bytes": 11})
        self.assertEqual((target / "top.txt").read_bytes(), b"one")
        self.assertEqual((target / "dir" / "sub" / "deep.txt").read_bytes(), b"three!")
        self.assertTrue((target / "dir").is_dir())
        self.assertEqual((target / "implicit" / "file.bin").read_bytes(), b"\x00\x01")

    def test_refuses_unsafe_names(self):
        for name in ("/abs.txt", "../up.txt", "a/../b.txt", "a/./b.txt", "a//b.txt", "C:/x.txt", "c:x.txt",
                     "NUL.txt", "a/con", "com1.log", "Lpt9", "trail.", "a/space ", "a:b.txt", "a<b", "a>b",
                     'a"b', "a|b", "a?b", "a*b", "ctl\x01.txt", "del\x7f.txt"):
            with self.subTest(name=repr(name)):
                self.refuse([(name, b"x")])

    def test_refuses_backslash_names(self):
        self.refuse([("a_b.txt", b"x")], {b"a_b.txt": b"a\\b.txt"})
        self.refuse([("..Ax.txt", b"x")], {b"..Ax.txt": b"..\\x.txt"})
        self.refuse([("_abs.txt", b"x")], {b"_abs.txt": b"\\abs.txt"})

    def test_refuses_link_and_device_entries(self):
        for mode in (0o120777, 0o020666, 0o060660, 0o010644, 0o140755):
            with self.subTest(mode=oct(mode)):
                self.refuse([(zip_info("link", mode), b"target")])

    def test_allows_regular_files_dirs_and_missing_mode(self):
        result, target = self.extract([(zip_info("f.txt", 0o100644), b"x"), (zip_info("d/", 0o040755), b""),
                                       (zip_info("g.txt"), b"yy")])
        self.assertEqual(result["files"], 2)

    def test_refuses_encrypted_flag(self):
        # writestr resets flag_bits, so set the encrypted bit in the central directory afterwards.
        archive = make_zip(self.tmp / "a.zip", [("secret.txt", b"x")])
        raw = bytearray(archive.read_bytes())
        raw[raw.index(b"PK\x01\x02") + 8] |= 0x1
        archive.write_bytes(bytes(raw))
        with self.assertRaises(github.Failure) as caught:
            github.safe_extract(archive, self.tmp / "out")
        self.assertEqual(str(caught.exception), "Archive refused: unsafe or oversized entry")
        self.assertFalse((self.tmp / "out").exists())

    def test_refuses_duplicates_case_insensitively(self):
        import warnings
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            self.refuse([("A.txt", b"1"), ("a.txt", b"2")])
            self.refuse([("same.txt", b"1"), ("same.txt", b"2")])

    def test_refuses_file_that_is_a_directory_prefix(self):
        self.refuse([("a", b"1"), ("a/b.txt", b"2")])
        self.refuse([("a/b.txt", b"2"), ("A", b"1")])
        self.refuse([("a", b"1"), ("a/", b"")])

    def test_refuses_too_many_entries(self):
        with patch.object(github, "EXTRACT_MAX_ENTRIES", 2):
            self.refuse([("a", b"1"), ("b", b"2"), ("c", b"3")])

    def test_refuses_ratio_bomb(self):
        with patch.object(github, "RATIO_MIN_BYTES", 1000):
            self.refuse([("bomb.bin", b"\x00" * 200_000)])

    def test_small_highly_compressible_entry_is_allowed(self):
        with patch.object(github, "RATIO_MIN_BYTES", 1_000_000):
            result, _ = self.extract([("zeros.bin", b"\x00" * 200_000)])
        self.assertEqual(result["bytes"], 200_000)

    def test_refuses_declared_total_over_cap(self):
        with patch.object(github, "EXTRACT_CAP", 10), patch.object(github, "EXTRACT_MAX_RATIO", 10**9):
            self.refuse([("a", b"123456"), ("b", b"123456")])

    def test_unreadable_archive_and_oversized_zip(self):
        bad = self.tmp / "bad.zip"
        bad.write_bytes(b"not a zip at all")
        with self.assertRaises(github.Failure) as caught:
            github.safe_extract(bad, self.tmp / "out")
        self.assertEqual(str(caught.exception), "Archive could not be read")
        good = make_zip(self.tmp / "g.zip", [("a", b"1")])
        with patch.object(github, "ZIP_CAP", 5):
            with self.assertRaises(github.Failure) as caught:
                github.safe_extract(good, self.tmp / "out2")
        self.assertEqual(str(caught.exception), "Archive could not be read")
        self.assertFalse((self.tmp / "out").exists() or (self.tmp / "out2").exists())

    def test_actual_bytes_over_declared_size_stop_and_clean_up(self):
        archive = make_zip(self.tmp / "a.zip", [("a.txt", b"hello world"), ("b.txt", b"x")])
        target = self.tmp / "out"

        def lying(self_zip, info, *args, **kwargs):
            return io.BytesIO(b"x" * 50)  # more bytes than the entry declares

        with patch.object(github.zipfile.ZipFile, "open", lying):
            with self.assertRaises(github.Failure) as caught:
                github.safe_extract(archive, target)
        self.assertEqual(str(caught.exception), "Archive refused: unsafe or oversized entry")
        self.assertFalse(target.exists())

    def test_existing_target_is_refused_and_left_alone(self):
        archive = make_zip(self.tmp / "a.zip", [("a", b"1")])
        target = self.tmp / "out"
        target.mkdir()
        (target / "keep").write_text("x")
        with self.assertRaises(github.Failure):
            github.safe_extract(archive, target)
        self.assertEqual((target / "keep").read_text(), "x")

    def test_refusal_never_echoes_entry_names(self):
        archive = make_zip(self.tmp / "a.zip", [("../SECRETNAME.txt", b"x")])
        with self.assertRaises(github.Failure) as caught:
            github.safe_extract(archive, self.tmp / "out")
        self.assertNotIn("SECRETNAME", str(caught.exception))


def artifact_entry(**changes):
    entry = {"id": 55, "name": "report", "size_in_bytes": 11, "expired": False,
             "workflow_run": {"id": int(RUN_ID)}}
    entry.update(changes)
    return entry


def artifact_listing(*entries):
    return {"total_count": len(entries), "artifacts": list(entries)}


class ArtifactNameTests(unittest.TestCase):
    def test_parser_accepts_and_refuses(self):
        parsed = github.parser().parse_args(["artifact", "9", "--name", "my report-1", "--out", "x"])
        self.assertEqual((parsed.run_id, parsed.name, parsed.extract), ("9", "my report-1", False))
        self.assertFalse(hasattr(parsed, "apply"))
        self.assertTrue(github.parser().parse_args(["artifact", "9", "--name", "n", "--out", "x", "--extract"]).extract)
        for argv in (["artifact", "9", "--out", "x"], ["artifact", "9", "--name", "n"],
                     ["artifact", "0", "--name", "n", "--out", "x"]):
            with self.subTest(argv=argv):
                with self.assertRaises(github.Failure):
                    github.parser().parse_args(argv)

    def test_name_validation_never_echoes_value(self):
        for value in ("", "x" * 257, "a\x01b", "a\x7fb", "a\nb", "SECRETNAME\x00"):
            with self.subTest(value=repr(value)):
                with self.assertRaises(github.Failure) as caught:
                    github.artifact_name(value)
                self.assertEqual(str(caught.exception), "Artifact name must be 1-256 printable characters")
                self.assertNotIn("SECRET", str(caught.exception))
        self.assertEqual(github.artifact_name("x" * 256), "x" * 256)
        self.assertEqual(github.artifact_name("Rapport \u00e4 \u4e2d"), "Rapport \u00e4 \u4e2d")


class ArtifactTests(TempCase):
    ZIP_BYTES = None

    def zip_bytes(self, entries=(("a.txt", b"hello"), ("d/b.txt", b"world!")), **kw):
        return make_zip(self.tmp / "src.zip", list(entries), **kw).read_bytes()

    def run_artifact(self, listing, data=None, extract=False, extra=None, http=None):
        data = data if data is not None else self.zip_bytes()
        http = http or JobsLogsHTTP({ARTIFACTS_ROUTE: (200, {}, listing)}, chunks=(data[:20], data[20:]))
        target = self.tmp / "dest"
        gh = github.GitHub(TOKEN, REPO, http=http)
        args = github.argparse.Namespace(command="artifact", run_id=RUN_ID, name="report", out=str(target),
                                         extract=extract)
        return github.save_artifact(args, gh), http, target

    def refuse_artifact(self, listing, message, **kw):
        with self.assertRaises(github.Failure) as caught:
            self.run_artifact(listing, **kw)
        self.assertEqual(str(caught.exception), message)
        self.assertNotIn("report", str(caught.exception))
        return caught

    def test_no_match_two_matches_expired_wrong_run(self):
        none_message = "No single unexpired artifact with that name in this run"
        for listing in (artifact_listing(), artifact_listing(artifact_entry(name="other")),
                        artifact_listing(artifact_entry(), artifact_entry(id=56)),
                        artifact_listing(artifact_entry(expired=True)),
                        artifact_listing(artifact_entry(workflow_run={"id": 1})),
                        artifact_listing(artifact_entry(workflow_run=None)),
                        artifact_listing(artifact_entry(workflow_run={"id": True})),
                        artifact_listing(artifact_entry(id="55")), artifact_listing(artifact_entry(id=True)),
                        artifact_listing(artifact_entry(size_in_bytes="11")),
                        artifact_listing(artifact_entry(size_in_bytes=True)),
                        artifact_listing(artifact_entry(name="Report"))):
            with self.subTest(listing=listing):
                http = JobsLogsHTTP({ARTIFACTS_ROUTE: (200, {}, listing)})
                self.refuse_artifact(listing, none_message, http=http)
                self.assertEqual(http.locate_calls, [])
                self.assertEqual(http.stream_calls, [])
                self.assertFalse((self.tmp / "dest").exists())

    def test_malformed_listing(self):
        for listing in ([], {"artifacts": "x"}):
            with self.subTest(listing=listing):
                self.refuse_artifact(listing, "Unexpected GitHub artifacts response")

    def test_oversize_metadata_makes_no_download_call(self):
        http = JobsLogsHTTP({ARTIFACTS_ROUTE: (200, {}, artifact_listing(artifact_entry(size_in_bytes=github.ZIP_CAP + 1)))})
        self.refuse_artifact(None, "Artifact exceeds the size limit", http=http)
        self.assertEqual(http.locate_calls, [])
        self.assertFalse((self.tmp / "dest").exists())

    def test_malformed_digest_refused_before_download(self):
        for digest in ("sha256:" + "A" * 64, "sha256:abc", "md5:" + "a" * 32, "a" * 64, 5, "", ["x"]):
            with self.subTest(digest=repr(digest)):
                http = JobsLogsHTTP({ARTIFACTS_ROUTE: (200, {}, artifact_listing(artifact_entry(digest=digest)))})
                self.refuse_artifact(None, "Unexpected artifact digest format", http=http)
                self.assertEqual(http.locate_calls, [])

    def test_digest_mismatch_leaves_no_zip_and_no_part(self):
        data = self.zip_bytes()
        listing = artifact_listing(artifact_entry(size_in_bytes=len(data), digest="sha256:" + "0" * 64))
        self.refuse_artifact(listing, "Download digest did not match GitHub's record", data=data)
        target = self.tmp / "dest"
        self.assertEqual(list(target.iterdir()), [])

    def test_size_mismatch_leaves_nothing(self):
        data = self.zip_bytes()
        self.refuse_artifact(artifact_listing(artifact_entry(size_in_bytes=len(data) + 1)),
                  "Download size did not match GitHub's record", data=data)
        self.assertEqual(list((self.tmp / "dest").iterdir()), [])

    def test_happy_path_without_extract(self):
        data = self.zip_bytes()
        digest = hashlib.sha256(data).hexdigest()
        listing = artifact_listing(artifact_entry(size_in_bytes=len(data), digest="sha256:" + digest))
        result, http, target = self.run_artifact(listing, data=data)
        self.assertEqual(result, {"run": 424242, "artifact": 55,
                                  "files": [{"path": str(target / "artifact-55.zip"), "bytes": len(data), "sha256": digest}],
                                  "redirectHost": "productionresultssa3.blob.core.windows.net", "extracted": None})
        self.assertEqual((target / "artifact-55.zip").read_bytes(), data)
        self.assertEqual(sorted(p.name for p in target.iterdir()), ["artifact-55.zip"])
        self.assertEqual(http.calls, [("GET", ARTIFACTS_ROUTE + "?per_page=100&name=report")])
        self.assertEqual(http.locate_calls[0][0], github.API + "/repos/" + REPO + "/actions/artifacts/55/zip")
        self.assertEqual(http.stream_calls[0][1], github.ZIP_CAP)

    def test_happy_path_with_extract_and_odd_name_is_quoted(self):
        data = self.zip_bytes()
        listing = artifact_listing(artifact_entry(name="a b/c&d", size_in_bytes=len(data)))
        http = JobsLogsHTTP({ARTIFACTS_ROUTE: (200, {}, listing)}, chunks=(data,))
        target = self.tmp / "dest"
        gh = github.GitHub(TOKEN, REPO, http=http)
        args = github.argparse.Namespace(command="artifact", run_id=RUN_ID, name="a b/c&d", out=str(target), extract=True)
        result = github.save_artifact(args, gh)
        self.assertEqual(http.calls[0][1], ARTIFACTS_ROUTE + "?per_page=100&name=a%20b%2Fc%26d")
        self.assertEqual(result["extracted"], {"dir": str(target / "artifact-55"), "files": 2, "bytes": 11})
        self.assertEqual((target / "artifact-55" / "d" / "b.txt").read_bytes(), b"world!")
        self.assertTrue((target / "artifact-55.zip").is_file())

    def test_unsafe_archive_keeps_zip_but_no_extraction_folder(self):
        data = self.zip_bytes(entries=[("../evil.txt", b"x")])
        listing = artifact_listing(artifact_entry(size_in_bytes=len(data)))
        with self.assertRaises(github.Failure) as caught:
            self.run_artifact(listing, data=data, extract=True)
        self.assertEqual(str(caught.exception), "Archive refused: unsafe or oversized entry")
        target = self.tmp / "dest"
        self.assertEqual(sorted(p.name for p in target.iterdir()), ["artifact-55.zip"])

    def test_main_validates_before_credential_and_never_echoes_name(self):
        for argv in (["artifact", "9", "--name", "SECRETNAME\x01", "--out", str(self.tmp / "o")],
                     ["artifact", "9", "--name", "SECRETNAME", "--out", str(github.REPO_ROOT / "o")]):
            http = JobsLogsHTTP({})
            code, out, err, credential = run_cli(argv, http)
            with self.subTest(argv=argv[3]):
                self.assertEqual(code, 1)
                credential.assert_not_called()
                self.assertEqual(http.calls, [])
                self.assertNotIn("SECRETNAME", out + err)

    def test_main_happy_path_prints_metadata_only(self):
        data = self.zip_bytes()
        listing = artifact_listing(artifact_entry(name="SECRETNAME", size_in_bytes=len(data)))
        http = JobsLogsHTTP({ARTIFACTS_ROUTE: (200, {}, listing)}, chunks=(data,))
        target = self.tmp / "dest"
        code, out, err, _ = run_cli(["artifact", RUN_ID, "--name", "SECRETNAME", "--out", str(target), "--extract"], http)
        self.assertEqual(code, 0, err)
        self.assertEqual(github.json.loads(out)["extracted"]["files"], 2)
        for text in (out, err):
            self.assertNotIn("hello", text)
            self.assertNotIn(SECRETSIG, text)
        self.assertTrue(all(call[0] == "GET" for call in http.calls))

    def test_main_unmatched_name_error_has_no_name(self):
        http = JobsLogsHTTP({ARTIFACTS_ROUTE: (200, {}, artifact_listing())})
        code, out, err, _ = run_cli(["artifact", RUN_ID, "--name", "SECRETNAME", "--out", str(self.tmp / "d")], http)
        self.assertEqual(code, 1)
        self.assertNotIn("SECRETNAME", out + err)


class ReadOnlyGuardTests(TempCase):
    """KAN-315: jobs, logs and artifact never write; the transport guard stays in force."""

    def test_parsers_reject_apply(self):
        for argv in (["jobs", RUN_ID, "--apply"], ["logs", "777", "--out", "x", "--apply"],
                     ["artifact", RUN_ID, "--name", "n", "--out", "x", "--apply"]):
            with self.subTest(command=argv[0]):
                with self.assertRaises(github.Failure):
                    github.parser().parse_args(argv)

    def test_each_command_sends_only_get_requests(self):
        data = make_zip(self.tmp / "src.zip", [("a.txt", b"x")]).read_bytes()
        listing = artifact_listing(artifact_entry(name="report", size_in_bytes=len(data)))
        cases = (
            (["jobs", RUN_ID], {JOBS_ROUTE: (200, {}, jobs_payload()), ARTIFACTS_ROUTE: (200, {}, artifacts_payload())}, ()),
            (["logs", "777", "--out", str(self.tmp / "l")], {}, (b"line\n",)),
            (["artifact", RUN_ID, "--name", "report", "--out", str(self.tmp / "a"), "--extract"],
             {ARTIFACTS_ROUTE: (200, {}, listing)}, (data,)),
        )
        for argv, routes, chunks in cases:
            http = JobsLogsHTTP(routes, chunks=chunks) if chunks else JobsLogsHTTP(routes)
            with self.subTest(command=argv[0]):
                code, out, err, _ = run_cli(argv, http)
                self.assertEqual(code, 0, err)
                self.assertTrue(http.calls)
                self.assertEqual({method for method, _ in http.calls}, {"GET"})

    def test_transport_guard_still_denies_writes(self):
        gh = github.GitHub(TOKEN, REPO, http=JobsLogsHTTP({}))
        with self.assertRaises(github.Failure):
            gh.call("POST", "/repos/" + REPO + "/actions/runs/1/cancel")
        self.assertEqual(gh.http.calls, [])


if __name__ == "__main__":
    unittest.main()
