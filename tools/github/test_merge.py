from contextlib import redirect_stderr
import io
import json
import unittest
from unittest.mock import patch

import github
from test_github import IDENTITY, REPO, TOKEN, args, pull

INFO = IDENTITY[2]
S = "a" * 40  # the reviewed head
U = "c" * 40  # a GitHub update commit of S
M = "d" * 40  # the base commit merged in by the update
MERGE_SHA = "e" * 40
PR = "/repos/" + REPO + "/pulls/1"
POLL = github.POLL_SECONDS
MERGED_AT = "2026-12-06T00:00:00Z"


def ok(body):
    return (200, {}, body)


class FakeClock:
    """Patches the clock and sleep; sleeping advances the clock and is recorded."""

    def __enter__(self):
        self.now, self.sleeps = 1000.0, []
        self.patches = [patch.object(github.time, "monotonic", side_effect=lambda: self.now),
                        patch.object(github.time, "sleep", side_effect=self.sleep)]
        for item in self.patches:
            item.start()
        return self

    def __exit__(self, *exc):
        for item in self.patches:
            item.stop()

    def sleep(self, seconds):
        self.sleeps.append(seconds)
        self.now += seconds


class RoutedHTTP:
    """Answers by (method, path); the last response of a route repeats."""

    def __init__(self, routes):
        self.routes = {key: list(value) for key, value in routes.items()}
        self.calls = []

    def call(self, method, url, auth=None, body=None):
        path = url.replace(github.API, "").split("?")[0]
        self.calls.append((method, path, body))
        responses = self.routes.get((method, path))
        if not responses:
            raise AssertionError("unrouted request: " + method + " " + path)
        response = responses.pop(0) if len(responses) > 1 else responses[0]
        if isinstance(response, Exception):
            raise response
        return response

    def puts(self, suffix=""):
        return [call for call in self.calls if call[0] == "PUT" and call[1].endswith(suffix)]


def pull_at(head, **changes):
    item = pull(1)
    item["head"] = {"ref": "topic", "sha": head}
    item.update(changes)
    return item


def run(name="ci", status="completed", conclusion="success"):
    return {"name": name, "status": status, "conclusion": conclusion, "html_url": "https://example.test/run"}


def update_commit(sha, first, second=M, **changes):
    commit = {"sha": sha, "parents": [{"sha": first}, {"sha": second}],
              "committer": {"login": "web-flow"},
              "commit": {"verification": {"verified": True}}}
    commit.update(changes)
    return commit


def commit_routes(sha, runs, statuses=None):
    base = "/repos/" + REPO + "/commits/" + sha
    return {("GET", base + "/check-runs"): [ok({"check_runs": r, "total_count": len(r)}) for r in runs],
            ("GET", base + "/status"): [ok({"state": "success", "statuses": statuses or [],
                                            "total_count": len(statuses or [])})]}


def compare(base_sha, behind):
    return {("GET", "/repos/" + REPO + "/compare/main..." + base_sha): [ok({"behind_by": behind})]}


def routes(head=S, behind=0, runs=None):
    table = {("GET", "/repos/" + REPO): [IDENTITY], ("GET", PR): [ok(pull_at(head))],
             ("PUT", PR + "/merge"): [ok({"merged": True, "sha": MERGE_SHA, "message": "merged"})],
             ("PUT", PR + "/update-branch"): [ok({"message": "Updating pull request branch."})]}
    table.update(compare(head, behind))
    table.update(commit_routes(head, runs or [[run()]]))
    return table


def update_routes():
    """S is behind by one; the update produces U, a verified web-flow commit that is up to date."""
    table = routes(S, behind=1)
    table[("GET", PR)] = [ok(pull_at(S)), ok(pull_at(S)), ok(pull_at(U))]
    table[("GET", "/repos/" + REPO + "/commits/" + U)] = [ok(update_commit(U, S))]
    table[("GET", "/repos/" + REPO + "/compare/main..." + M)] = [ok({"status": "behind"})]
    table.update(compare(U, 0))
    table.update(commit_routes(U, [[run()]]))
    return table


def merge_args(**changes):
    values = {"number": "1", "sha": S, "timeout_minutes": 60, "apply": True}
    values.update(changes)
    return args("merge", **values)


def merge(table, apply=True, **changes):
    http = RoutedHTTP(table)
    api = github.GitHub(TOKEN, REPO, http=http, allow_writes=apply)
    with FakeClock() as clock:
        result = github.merge_pull(merge_args(apply=apply, **changes), api, INFO)
    return result, http, clock.sleeps


class MergeTests(unittest.TestCase):
    def fails(self, table, message=None, error=github.Failure, apply=True, **changes):
        http = RoutedHTTP(table)
        api = github.GitHub(TOKEN, REPO, http=http, allow_writes=apply)
        with FakeClock() as clock, redirect_stderr(io.StringIO()) as errors:
            with self.assertRaises(error) as caught:
                github.merge_pull(merge_args(apply=apply, **changes), api, INFO)
        if message is not None:
            self.assertEqual(str(caught.exception), message)
        return http, clock.sleeps, caught.exception, errors.getvalue()

    def test_merge_happy_path_waits_one_stable_poll(self):
        with redirect_stderr(io.StringIO()):
            result, http, sleeps = merge(routes(runs=[[run()], [run()]]))
        self.assertEqual(result, {"merged": 1, "sha": MERGE_SHA, "head": S, "updates": 0})
        self.assertEqual(http.puts(), [("PUT", PR + "/merge", {"sha": S, "merge_method": "merge"})])
        self.assertEqual(sleeps, [POLL])

    def test_merge_waits_for_pending_then_merges(self):
        pending = [run(status="in_progress", conclusion=None)]
        with redirect_stderr(io.StringIO()):
            result, http, sleeps = merge(routes(runs=[pending, pending, [run()], [run()]]))
        self.assertEqual(result["merged"], 1)
        self.assertEqual(sleeps, [POLL, POLL, POLL])
        self.assertEqual(len(http.puts("/merge")), 1)

    def test_merge_late_check_resets_stability(self):
        three = [run("a"), run("b"), run("c")]
        four = three + [run("d")]
        with redirect_stderr(io.StringIO()):
            result, _, sleeps = merge(routes(runs=[three, four, four]))
        self.assertEqual(result["merged"], 1)
        self.assertEqual(sleeps, [POLL, POLL])

    def test_merge_refuses_failed_check_and_failed_status(self):
        status_table = routes()
        status_table.update(commit_routes(S, [[run()]], [{"context": "ci/x", "state": "failure"}]))
        cases = [("check", routes(runs=[[run("lint", conclusion="failure"), run("ok")]]), "lint"),
                 ("status", status_table, "ci/x")]
        for label, table, name in cases:
            with self.subTest(label):
                http, _, _, errors = self.fails(table, "Checks failed on aaaaaaa (1 failing); nothing was merged")
                self.assertEqual(http.puts(), [])
                lines = [json.loads(line) for line in errors.splitlines()]
                self.assertIn({"progress": "checks failed", "head": "aaaaaaa", "failing": [name]}, lines)

    def test_merge_updates_behind_branch_and_accepts_update_commit(self):
        with redirect_stderr(io.StringIO()):
            result, http, sleeps = merge(update_routes())
        self.assertEqual(result, {"merged": 1, "sha": MERGE_SHA, "head": U, "updates": 1})
        self.assertEqual(http.puts("/update-branch"),
                         [("PUT", PR + "/update-branch", {"expected_head_sha": S})])
        self.assertEqual(http.puts("/merge"), [("PUT", PR + "/merge", {"sha": U, "merge_method": "merge"})])
        self.assertEqual(sleeps, [github.HEAD_POLL_SECONDS] * 2 + [POLL])

    def test_merge_refuses_unreviewed_head(self):
        other = "9" * 40
        table = routes(S)
        table[("GET", PR)] = [ok(pull_at(other))]
        table[("GET", "/repos/" + REPO + "/commits/" + other)] = [
            ok(update_commit(other, S, committer={"login": "Micha0371"}))]
        http, _, _, _ = self.fails(table, "Pull request head changed to an unreviewed commit; nothing was merged")
        self.assertEqual(http.puts(), [])

    def test_merge_refuses_non_hex_head(self):
        table = routes()
        table[("GET", PR)] = [ok(pull_at("A" * 40))]
        http, _, _, _ = self.fails(table, "Unexpected GitHub pull request response")
        self.assertEqual(http.puts(), [])

    def test_merge_refuses_after_max_updates(self):
        heads = [S] + [str(i) * 40 for i in range(1, github.MAX_UPDATES + 1)]
        table = routes(S, behind=1)
        sequence = [heads[0]]
        for head in heads[1:]:
            sequence += [head, head]
        table[("GET", PR)] = [ok(pull_at(head)) for head in sequence]
        table[("GET", "/repos/" + REPO + "/compare/main..." + M)] = [ok({"status": "behind"})]
        for before, head in zip(heads, heads[1:]):
            table[("GET", "/repos/" + REPO + "/commits/" + head)] = [ok(update_commit(head, before))]
            table.update(compare(head, 1))
        http, _, _, _ = self.fails(table)
        self.assertEqual(len(http.puts("/update-branch")), github.MAX_UPDATES)
        self.assertEqual(http.puts("/merge"), [])

    def test_merge_head_does_not_change_after_update(self):
        http, sleeps, _, _ = self.fails(
            routes(behind=1),
            "The pull request head did not change after the branch update; nothing was merged")
        self.assertEqual(len(http.puts("/update-branch")), 1)
        self.assertEqual(http.puts("/merge"), [])
        self.assertGreaterEqual(sum(sleeps), github.HEAD_WAIT_SECONDS)

    def test_merge_timeout(self):
        pending = [run(status="queued", conclusion=None)]
        http, _, _, _ = self.fails(
            routes(runs=[pending]),
            "Timed out before the pull request was ready; nothing was merged (branch updates: 0)",
            timeout_minutes=2)
        self.assertEqual(http.puts(), [])

    def test_merge_already_merged_at_accepted_head(self):
        table = routes()
        table[("GET", PR)] = [ok(pull_at(S, state="closed", merged_at=MERGED_AT))]
        result, http, sleeps = merge(table)
        self.assertEqual(result, {"alreadyMerged": 1, "head": S})
        self.assertEqual((http.puts(), sleeps), ([], []))

    def test_merge_already_merged_elsewhere(self):
        table = routes()
        table[("GET", PR)] = [ok(pull_at("9" * 40, state="closed", merged_at=MERGED_AT))]
        http, _, _, _ = self.fails(
            table, "Pull request was merged at a different head; nothing was merged by this command")
        self.assertEqual(http.puts(), [])

    def test_merge_refuses_draft_closed_and_non_default_base(self):
        cases = [(pull_at(S, draft=True), "Pull request is a draft"),
                 (pull_at(S, state="closed"), "Pull request is not open"),
                 (pull_at(S, base={"ref": "dev", "sha": "b" * 40}), "Pull request base is not the default branch")]
        for item, message in cases:
            with self.subTest(message):
                table = routes()
                table[("GET", PR)] = [ok(item)]
                http, _, _, _ = self.fails(table, message)
                self.assertEqual(http.puts(), [])

    def test_merge_put_outcomes(self):
        for status in (405, 409):
            with self.subTest(status=status):
                table = routes()
                table[("PUT", PR + "/merge")] = [(status, {}, {})]
                http, _, error, _ = self.fails(table)
                self.assertNotIsInstance(error, github.WriteOutcomeUnknown)
                self.assertIn("HTTP " + str(status), str(error))
                self.assertEqual(len(http.puts()), 1)
        unknown = [(502, {}, {}), ok({"merged": False, "sha": MERGE_SHA}), ok({"merged": True, "sha": "nope"}),
                   ok({"sha": MERGE_SHA}), ok([])]
        for response in unknown:
            with self.subTest(response=response):
                table = routes()
                table[("PUT", PR + "/merge")] = [response]
                http, _, _, _ = self.fails(table, error=github.WriteOutcomeUnknown)
                self.assertEqual(len(http.puts()), 1)

    def test_merge_ambiguous_update_ends_command(self):
        table = routes(behind=1)
        table[("PUT", PR + "/update-branch")] = [(502, {}, {})]
        http, _, _, _ = self.fails(table, error=github.WriteOutcomeUnknown)
        self.assertEqual(len(http.puts()), 1)

    def test_merge_tolerates_transient_reads(self):
        down = github.TransientFailure("down")
        key = ("GET", "/repos/" + REPO + "/commits/" + S + "/check-runs")
        table = routes()
        table[key] = [down] * 4 + [ok({"check_runs": [run()], "total_count": 1})]
        with redirect_stderr(io.StringIO()):
            result, _, sleeps = merge(table)
        self.assertEqual(result["merged"], 1)
        self.assertEqual(sleeps, [POLL] * 5)
        table[key] = [down] * 5 + [ok({"check_runs": [run()], "total_count": 1})]
        http, _, error, _ = self.fails(table)
        self.assertIsInstance(error, github.TransientFailure)
        self.assertEqual(http.puts(), [])

    def test_merge_transient_during_head_poll_never_updates_twice(self):
        down = github.TransientFailure("down")
        table = update_routes()
        table[("GET", PR)] = [ok(pull_at(S)), down, down, ok(pull_at(S)), ok(pull_at(U))]
        with redirect_stderr(io.StringIO()):
            result, http, _ = merge(table)
        self.assertEqual(result["head"], U)
        self.assertEqual(len(http.puts("/update-branch")), 1)
        table[("GET", PR)] = [ok(pull_at(S)), down]
        http, _, error, _ = self.fails(table)
        self.assertIsInstance(error, github.TransientFailure)
        self.assertEqual(len(http.puts("/update-branch")), 1)

    def test_merge_pending_interlude_resets_stability(self):
        pending = [run(status="in_progress", conclusion=None)]
        with redirect_stderr(io.StringIO()):
            result, http, sleeps = merge(routes(runs=[[run()], pending, [run()], [run()]]))
        self.assertEqual(result["merged"], 1)
        self.assertEqual(sleeps, [POLL] * 3)
        self.assertEqual(len(http.puts("/merge")), 1)

    def test_merge_refuses_non_update_head_after_update(self):
        other = "9" * 40
        table = routes(S, behind=1)
        table[("GET", PR)] = [ok(pull_at(S)), ok(pull_at(S)), ok(pull_at(other))]
        table[("GET", "/repos/" + REPO + "/commits/" + other)] = [
            ok(update_commit(other, S, committer={"login": "Micha0371"}))]
        http, _, _, _ = self.fails(table, "Pull request head changed to an unreviewed commit; nothing was merged")
        self.assertEqual(len(http.puts("/update-branch")), 1)
        self.assertEqual(http.puts("/merge"), [])

    def test_merge_stability_resets_when_head_accepted(self):
        table = update_routes()
        table[("GET", PR)] = [ok(pull_at(S))] * 3 + [ok(pull_at(U))]
        table.update(compare(S, 0))
        table[("GET", "/repos/" + REPO + "/compare/main..." + S)] = [ok({"behind_by": 0}), ok({"behind_by": 1})]
        with redirect_stderr(io.StringIO()):
            result, http, sleeps = merge(table)
        self.assertEqual(result["head"], U)
        self.assertEqual(sleeps, [POLL, github.HEAD_POLL_SECONDS, github.HEAD_POLL_SECONDS, POLL])
        self.assertEqual(http.puts("/merge"), [("PUT", PR + "/merge", {"sha": U, "merge_method": "merge"})])

    def test_merge_preview_reports_next_step_without_writes(self):
        pending = [[run(status="queued", conclusion=None)]]
        other = "9" * 40
        unreviewed = routes()
        unreviewed[("GET", PR)] = [ok(pull_at(other))]
        unreviewed[("GET", "/repos/" + REPO + "/commits/" + other)] = [
            ok(update_commit(other, S, committer={"login": "x"}))]
        merged = routes()
        merged[("GET", PR)] = [ok(pull_at(S, state="closed", merged_at=MERGED_AT))]
        cases = [("behind", routes(behind=1), S, 1, "passed", "update-branch"),
                 ("pending", routes(runs=pending), S, 0, "pending", "wait-for-checks"),
                 ("passed", routes(), S, 0, "passed", "merge"),
                 ("failed", routes(runs=[[run(conclusion="failure")]]), S, 0, "failed", "refuse"),
                 ("unreviewed", unreviewed, other, None, None, "refuse")]
        for label, table, head, behind, verdict, step in cases:
            with self.subTest(label):
                result, http, sleeps = merge(table, apply=False)
                self.assertEqual(result, {"preview": True, "operation": "merge", "number": "1", "head": head,
                                          "headAccepted": label != "unreviewed", "behindBy": behind,
                                          "verdict": verdict, "next": step})
                self.assertTrue(all(call[0] == "GET" for call in http.calls))
                self.assertEqual(sleeps, [])
        result, http, sleeps = merge(merged, apply=False)
        self.assertEqual(result, {"alreadyMerged": 1, "head": S})
        self.assertEqual(sleeps, [])

    def test_merge_preview_accepts_update_commit_head(self):
        table = update_routes()
        table[("GET", PR)] = [ok(pull_at(U))]
        result, _, _ = merge(table, apply=False)
        self.assertEqual((result["head"], result["headAccepted"], result["next"]), (U, True, "merge"))

    def test_merge_preview_refuses_unusable_pull(self):
        table = routes()
        table[("GET", PR)] = [ok(pull_at(S, draft=True))]
        http, _, _, _ = self.fails(table, "Pull request is a draft", apply=False)
        self.assertEqual(http.puts(), [])

    def test_merge_progress_is_redacted_json_lines(self):
        _, _, _, errors = self.fails(routes(runs=[[run(TOKEN, conclusion="failure")]]))
        self.assertNotIn(TOKEN, errors)
        self.assertIn("[REDACTED]", errors)
        with redirect_stderr(io.StringIO()) as captured:
            merge(update_routes())
        lines = captured.getvalue().splitlines()
        self.assertTrue(lines)
        for line in lines:
            self.assertIn("progress", json.loads(line))
        messages = {json.loads(line)["progress"] for line in lines}
        self.assertTrue({"branch update requested", "waiting for checks to stay stable", "merging"} <= messages)

    def test_merge_waiting_progress_reports_pending_count(self):
        pending = [run(status="queued", conclusion=None), run("b", status="queued", conclusion=None)]
        with redirect_stderr(io.StringIO()) as captured:
            merge(routes(runs=[pending, [run()], [run()]]))
        lines = [json.loads(line) for line in captured.getvalue().splitlines()]
        self.assertIn({"progress": "waiting for checks", "head": "aaaaaaa", "pending": 2}, lines)

    def test_merge_execute_rejects_bad_sha_before_any_request(self):
        http = RoutedHTTP({})
        api = github.GitHub(TOKEN, REPO, http=http, allow_writes=True)
        with self.assertRaises(github.Failure):
            github.execute(merge_args(sha="ABC"), api, REPO)
        self.assertEqual(http.calls, [])

    def test_merge_execute_runs_preview(self):
        api = github.GitHub(TOKEN, REPO, http=RoutedHTTP(routes()), allow_writes=False)
        result = github.execute(merge_args(apply=False), api, REPO)
        self.assertEqual(result["next"], "merge")


if __name__ == "__main__":
    unittest.main()
