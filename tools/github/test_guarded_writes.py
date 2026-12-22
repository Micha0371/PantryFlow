"""KAN-327 (TOOL-15): merge with a named check exception, closing an issue, workflow dispatch."""
import base64
from contextlib import redirect_stderr
import io
import json
from pathlib import Path
import tempfile
import unittest

import github
from test_github import IDENTITY, REPO, TOKEN, args, client, issue, setUpModule, tearDownModule  # noqa: F401
from test_merge import FakeClock, RoutedHTTP, ok, routes, run, S, PR, MERGE_SHA, INFO

PROTECTION = "/repos/" + REPO + "/branches/main/protection"
RULES = "/repos/" + REPO + "/rules/branches/main"
REQUIRED = {"required_status_checks": {"strict": True,
                                       "checks": [{"context": "fast", "app_id": 15368},
                                                  {"context": "android", "app_id": 15368}]}}


def merge_args(**changes):
    values = {"number": "1", "sha": S, "timeout_minutes": 60, "apply": True,
              "ignore_check": ["alert-drill"], "reason": "drill check fails on purpose"}
    values.update(changes)
    return args("merge", **values)


def table_with(runs, statuses=None, combined="success", protection=REQUIRED):
    table = routes(S, runs=[runs])
    base = "/repos/" + REPO + "/commits/" + S
    table[("GET", base + "/status")] = [ok({"state": combined, "statuses": statuses or [],
                                            "total_count": len(statuses or [])})]
    table[("GET", PROTECTION)] = [protection if isinstance(protection, tuple) else ok(protection)]
    table[("GET", RULES)] = [ok([])]
    return table


def merge(table, **changes):
    http = RoutedHTTP(table)
    api = github.GitHub(TOKEN, REPO, http=http, allow_writes=changes.get("apply", True))
    with FakeClock(), redirect_stderr(io.StringIO()) as errors:
        try:
            result = github.merge_pull(merge_args(**changes), api, INFO)
        except github.Failure as exc:
            result = exc
    return result, http, errors.getvalue()


class IgnoreCheckTests(unittest.TestCase):
    def test_failed_ignored_check_is_tolerated_and_reported(self):
        result, http, errors = merge(table_with([run("fast"), run("android"),
                                                 run("alert-drill", conclusion="failure")]))
        self.assertEqual(result["merged"], 1)
        self.assertEqual(result["sha"], MERGE_SHA)
        self.assertEqual(result["ignoredChecks"], {"requested": ["alert-drill"], "tolerated": ["alert-drill"],
                                                   "reason": "drill check fails on purpose"})
        self.assertEqual(len(http.puts("/merge")), 1)
        self.assertIn('"progress": "ignoring failed checks"', errors)
        self.assertIn('"reason": "drill check fails on purpose"', errors)

    def test_required_check_is_refused_before_any_write(self):
        for name in ("android", "ANDROID", "fast"):
            for apply in (True, False):
                with self.subTest(name=name, apply=apply):
                    result, http, _ = merge(table_with([run("android", conclusion="failure")]),
                                            ignore_check=[name], apply=apply)
                    self.assertIsInstance(result, github.Failure)
                    self.assertIn("required checks are never ignored", str(result))
                    self.assertEqual([c for c in http.calls if c[0] != "GET"], [])
                    self.assertEqual([c[1] for c in http.calls], [PROTECTION, RULES])

    def test_required_check_from_the_branch_fallback_is_refused(self):
        table = table_with([run("android", conclusion="failure")], protection=(403, {}, {}))
        table[("GET", "/repos/" + REPO + "/branches/main")] = [ok({
            "name": "main", "protected": True,
            "protection": {"required_status_checks": {"enforcement_level": "everyone", "contexts": ["android"]}}})]
        result, http, _ = merge(table, ignore_check=["android"])
        self.assertIsInstance(result, github.Failure)
        self.assertEqual(http.puts(), [])

    def test_a_check_required_only_by_a_ruleset_is_refused(self):
        table = table_with([run("fast"), run("sonar", conclusion="failure")])
        table[("GET", RULES)] = [ok([{"type": "deletion"},
                                     {"type": "required_status_checks",
                                      "parameters": {"required_status_checks": [{"context": "Sonar"}]}}])]
        result, http, _ = merge(table, ignore_check=["sonar"])
        self.assertIsInstance(result, github.Failure)
        self.assertIn("required checks are never ignored", str(result))
        self.assertEqual([c for c in http.calls if c[0] != "GET"], [])

    def test_unreadable_rulesets_fail_closed(self):
        for answer in ((403, {}, {}), ok({"rules": []}), ok([{"type": "required_status_checks"}]),
                       ok([{"type": "required_status_checks",
                            "parameters": {"required_status_checks": [{"context": 1}]}}])):
            table = table_with([run("fast"), run("alert-drill", conclusion="failure")])
            table[("GET", RULES)] = [answer]
            with self.subTest(answer=answer[2]):
                result, http, _ = merge(table)
                self.assertIsInstance(result, github.Failure)
                self.assertEqual(http.puts(), [])

    def test_unreadable_protection_fails_closed(self):
        for answer in ((401, {}, {}), ok({"required_status_checks": {"contexts": "android"}})):
            with self.subTest(answer=answer[0]):
                result, http, _ = merge(table_with([run("alert-drill", conclusion="failure")], protection=answer))
                self.assertIsInstance(result, github.Failure)
                self.assertEqual(http.puts(), [])

    def test_other_failures_still_refuse(self):
        result, http, errors = merge(table_with([run("fast", conclusion="failure"),
                                                 run("alert-drill", conclusion="failure")]))
        self.assertIsInstance(result, github.Failure)
        self.assertIn("(1 failing)", str(result))
        self.assertIn('"failing": ["fast"]', errors)
        self.assertEqual(http.puts("/merge"), [])

    def test_pending_ignored_check_is_still_waited_for(self):
        table = table_with([])
        base = "/repos/" + REPO + "/commits/" + S
        table[("GET", base + "/check-runs")] = [
            ok({"check_runs": [run("fast"), run("alert-drill", "in_progress", None)], "total_count": 2}),
            ok({"check_runs": [run("fast"), run("alert-drill", conclusion="failure")], "total_count": 2})]
        result, http, errors = merge(table)
        self.assertEqual(result["merged"], 1)
        self.assertIn('"progress": "waiting for checks"', errors)

    def test_combined_status_failure_is_overridden_only_by_ignored_statuses(self):
        ignored = [{"context": "alert-drill", "state": "failure"}]
        result, _, _ = merge(table_with([run("fast")], ignored, combined="failure"))
        self.assertEqual(result["merged"], 1)
        other = ignored + [{"context": "legacy", "state": "error"}]
        result, _, _ = merge(table_with([run("fast")], other, combined="failure"))
        self.assertIsInstance(result, github.Failure)
        result, _, _ = merge(table_with([run("fast")], [], combined="failure"))
        self.assertIsInstance(result, github.Failure)

    def test_preview_applies_the_exception_and_writes_nothing(self):
        result, http, _ = merge(table_with([run("fast"), run("alert-drill", conclusion="failure")]), apply=False)
        self.assertEqual(result["next"], "merge")
        self.assertEqual(result["verdict"], "passed")
        self.assertEqual(result["ignoredChecks"]["tolerated"], ["alert-drill"])
        self.assertEqual([c for c in http.calls if c[0] != "GET"], [])

    def test_without_ignore_nothing_changes(self):
        result, http, _ = merge(table_with([run("alert-drill", conclusion="failure")]), ignore_check=None,
                                reason=None)
        self.assertIsInstance(result, github.Failure)
        self.assertNotIn(("GET", PROTECTION, None), http.calls)

    def test_check_and_reason_must_come_together_before_any_request(self):
        for changes in ({"reason": None}, {"ignore_check": None}):
            api, http = client([])
            with self.subTest(changes=changes), self.assertRaises(github.Failure) as caught:
                github.execute(merge_args(**changes), api, REPO)
            self.assertIn("together", str(caught.exception))
            self.assertEqual(http.calls, [])

    def test_parser_validates_names_and_reasons(self):
        parsed = github.parser().parse_args(["merge", "1", "--sha", S, "--ignore-check", "alert-drill",
                                             "--ignore-check", "x", "--reason", " why "])
        self.assertEqual(parsed.ignore_check, ["alert-drill", "x"])
        self.assertEqual(parsed.reason, "why")
        for extra in (["--ignore-check", ""], ["--ignore-check", "a\nb"], ["--reason", "a\nb"],
                      ["--reason", "x" * 501], ["--ignore-check", " lead"]):
            with self.subTest(extra=extra), self.assertRaises(github.Failure):
                github.parser().parse_args(["merge", "1", "--sha", S] + extra)



def timed(name, started, status="completed", conclusion="success", app=15368):
    return {**run(name, status, conclusion), "started_at": started, "app": {"id": app, "slug": "github-actions"}}


class SupersededRunTests(unittest.TestCase):
    """The merge verdict counts only the newest run of a check (live case: PantryFlow #329)."""

    def verdict(self, runs, names=()):
        checks = {"checkRuns": [{"name": r["name"], "status": r["status"], "conclusion": r["conclusion"],
                                 "appId": r["app"]["id"], "started": r["started_at"]} for r in runs],
                  "statuses": [], "combinedState": "pending"}
        return github.effective_checks(checks, list(names))

    def test_a_cancelled_run_superseded_by_a_passed_rerun_is_merged(self):
        runs = [timed("fast", "2026-12-22T08:16:31Z"), timed("android", "2026-12-22T07:54:57Z", conclusion="cancelled"),
                timed("android", "2026-12-22T08:16:46Z")]
        result, http, _ = merge(table_with(runs), ignore_check=[], reason=None)
        self.assertEqual(result["merged"], 1)
        self.assertEqual(len(http.puts("/merge")), 1)

    def test_newer_results_decide(self):
        old, new = "2026-12-22T07:00:00Z", "2026-12-22T08:00:00Z"
        for runs, verdict in (([timed("a", old), timed("a", new, conclusion="failure")], "failed"),
                              ([timed("a", old, conclusion="failure"), timed("a", new, "in_progress", None)], "pending"),
                              ([timed("a", new), timed("a", new, conclusion="failure")], "failed"),
                              ([timed("a", new), timed("a", None, "queued", None)], "pending"),
                              ([timed("a", old, conclusion="failure"), timed("a", new, app=999)], "failed"),
                              ([timed("a", old, conclusion="failure"), timed("b", new)], "failed"),
                              ([timed("a", old, conclusion="cancelled"), timed("a", new)], "passed"),
                              ([], "pending")):
            with self.subTest(runs=[(r["name"], r["started_at"], r["conclusion"]) for r in runs]):
                self.assertEqual(self.verdict(runs), (verdict, []))

    def test_the_failure_message_names_only_current_runs(self):
        runs = [timed("fast", "2026-12-22T08:00:00Z", conclusion="failure"),
                timed("android", "2026-12-22T07:00:00Z", conclusion="cancelled"),
                timed("android", "2026-12-22T08:00:00Z")]
        result, http, errors = merge(table_with(runs), ignore_check=[], reason=None)
        self.assertIsInstance(result, github.Failure)
        self.assertIn("(1 failing)", str(result))
        self.assertIn('"failing": ["fast"]', errors)
        self.assertEqual(http.puts(), [])

    def test_a_failing_combined_status_still_fails(self):
        checks = {"checkRuns": [], "statuses": [{"context": "ci", "state": "failure"}], "combinedState": "failure"}
        self.assertEqual(github.effective_checks(checks, []), ("failed", []))
        checks = {"checkRuns": [], "statuses": [], "combinedState": "error"}
        self.assertEqual(github.effective_checks(checks, []), ("failed", []))

    def test_a_superseded_ignored_failure_is_not_reported_as_tolerated(self):
        runs = [timed("drill", "2026-12-22T07:00:00Z", conclusion="failure"), timed("drill", "2026-12-22T08:00:00Z")]
        self.assertEqual(self.verdict(runs, ["drill"]), ("passed", []))


def write_input(directory, value):
    path = Path(directory) / "close.local.json"
    path.write_text(json.dumps(value), encoding="utf-8")
    return str(path)


class CloseIssueTests(unittest.TestCase):
    def test_preview_shows_current_state_and_fields(self):
        with tempfile.TemporaryDirectory() as directory:
            file = write_input(directory, {"state": "closed", "stateReason": "not_planned"})
            api, http = client([IDENTITY, (200, {}, issue(330))], allow_writes=False)
            result = github.execute(args("update", kind="issue", number="330", input=file, apply=False), api, REPO)
        self.assertEqual(result["fields"], {"state": "closed", "state_reason": "not_planned"})
        self.assertEqual(result["currentState"], "open")
        self.assertEqual([c[0] for c in http.calls], ["GET", "GET"])

    def test_apply_patches_state_and_reason(self):
        closed = {**issue(330), "state": "closed", "state_reason": "completed"}
        with tempfile.TemporaryDirectory() as directory:
            file = write_input(directory, {"state": "closed", "stateReason": "completed"})
            api, http = client([IDENTITY, (200, {}, issue(330)), (200, {}, closed)])
            result = github.execute(args("update", kind="issue", number="330", input=file, apply=True), api, REPO)
        self.assertEqual(http.calls[2][0], "PATCH")
        self.assertEqual(http.calls[2][3], {"state": "closed", "state_reason": "completed"})
        self.assertEqual((result["state"], result["stateReason"]), ("closed", "completed"))

    def test_unconfirmed_close_is_an_unknown_outcome(self):
        with tempfile.TemporaryDirectory() as directory:
            file = write_input(directory, {"state": "closed", "stateReason": "completed"})
            api, _ = client([IDENTITY, (200, {}, issue(330)), (200, {}, issue(330))])
            with self.assertRaises(github.WriteOutcomeUnknown):
                github.execute(args("update", kind="issue", number="330", input=file, apply=True), api, REPO)

    def test_invalid_state_inputs_are_refused_before_the_item_is_read(self):
        bad = [{"state": "open", "stateReason": "completed"}, {"state": "closed"}, {"stateReason": "completed"},
               {"state": "closed", "stateReason": "not planned"}, {"state": "closed", "stateReason": "reopened"}]
        for value in bad:
            with tempfile.TemporaryDirectory() as directory, self.subTest(value=value):
                file = write_input(directory, value)
                api, http = client([IDENTITY])
                with self.assertRaises(github.Failure) as caught:
                    github.execute(args("update", kind="issue", number="330", input=file, apply=True), api, REPO)
                self.assertIn("Closing an issue needs", str(caught.exception))
                self.assertEqual(len(http.calls), 1)

    def test_pull_requests_cannot_be_closed(self):
        with tempfile.TemporaryDirectory() as directory:
            file = write_input(directory, {"state": "closed", "stateReason": "completed"})
            api, http = client([IDENTITY])
            with self.assertRaises(github.Failure) as caught:
                github.execute(args("update", kind="pr", number="1", input=file, apply=True), api, REPO)
            self.assertIn("Unsupported input fields", str(caught.exception))
            self.assertEqual(len(http.calls), 1)


WORKFLOW = """name: PantryFlow behavioral regression
on:
  pull_request:
  push:
    branches: [main]
  workflow_dispatch:
    inputs:
      alert_drill:
        description: 'KAN-108 drill: fail on purpose # not a comment'
        type: boolean
        default: false
      target:   # a comment
        type: choice
        required: true
        options:
        - fast
        - "full"
      count:
        type: number
        default: '3'
      note:
        description: >
          folded text: with a colon
        required: false
  schedule:
  - cron: '23 4 * * 1'
jobs:
  android:
    runs-on: ubuntu-latest
"""


def contents(text):
    raw = text.encode("utf-8")
    return (200, {}, {"type": "file", "encoding": "base64", "size": len(raw),
                      "content": base64.b64encode(raw).decode("ascii")})


def dispatch(text, inputs=(), apply=False, answer=None):
    responses = [IDENTITY, contents(text)] + ([answer] if answer else [])
    api, http = client(responses, allow_writes=apply)
    result = github.execute(args("dispatch", workflow="tests.yml", ref="ci/topic", input=list(inputs),
                                 apply=apply), api, REPO)
    return result, http


class DispatchTests(unittest.TestCase):
    def test_preview_resolves_given_and_default_inputs(self):
        result, http = dispatch(WORKFLOW, ["alert_drill=true", "target=full"])
        self.assertTrue(result["preview"])
        self.assertEqual(result["inputs"], {
            "alert_drill": {"value": "true", "source": "given", "type": "boolean"},
            "target": {"value": "full", "source": "given", "type": "choice"},
            "count": {"value": "3", "source": "default", "type": "number"},
            "note": {"value": None, "source": "default", "type": "string"}})
        self.assertEqual((result["workflow"], result["ref"]), ("tests.yml", "ci/topic"))
        self.assertFalse(result["mentionsMacos"])
        self.assertEqual(http.calls[1][1], github.API + "/repos/" + REPO
                         + "/contents/.github/workflows/tests.yml?ref=ci%2Ftopic")
        self.assertEqual([c[0] for c in http.calls], ["GET", "GET"])

    def test_unknown_input_is_refused_and_names_the_defined_ones(self):
        with self.assertRaises(github.Failure) as caught:
            dispatch(WORKFLOW, ["alert_dril=true", "target=fast"])
        self.assertEqual(str(caught.exception),
                         "Unknown workflow input; the workflow at that ref defines: alert_drill, count, note, target")

    def test_missing_required_and_mistyped_values_are_refused(self):
        cases = ([], ["target=fast", "alert_drill=yes"], ["target=other"], ["target=fast", "count=x"])
        for inputs in cases:
            with self.subTest(inputs=inputs), self.assertRaises(github.Failure):
                dispatch(WORKFLOW, inputs)

    def test_workflow_without_dispatch_trigger_is_refused(self):
        with self.assertRaises(github.Failure) as caught:
            dispatch("on:\n  push:\n  pull_request:\njobs: {}\n")
        self.assertIn("no workflow_dispatch", str(caught.exception))
        for text in ("on: push\n", "on: [push, pull_request]\n", "name: x\n"):
            with self.subTest(text=text), self.assertRaises(github.Failure):
                dispatch(text)

    def test_short_trigger_forms_have_no_inputs(self):
        for text in ("on: workflow_dispatch\n", "on: [push, workflow_dispatch]\n",
                     "on:\n  workflow_dispatch:\n  push:\n", "'on':\n  workflow_dispatch: {}\n"):
            with self.subTest(text=text):
                self.assertEqual(dispatch(text)[0]["inputs"], {})
        with self.assertRaises(github.Failure):
            dispatch("on: workflow_dispatch\n", ["x=1"])

    def test_forms_the_reader_does_not_understand_fail_closed(self):
        for text in ("on:\n  workflow_dispatch:\n    inputs: {a: {type: string}}\n",
                     "on:\n  workflow_dispatch:\n    inputs:\n      a:\n        type: secret\n",
                     "on:\n  workflow_dispatch:\n    inputs:\n      a:\n        required: maybe\n",
                     "on:\n  workflow_dispatch:\n    inputs:\n      a: &x\n",
                     "on:\n\tworkflow_dispatch:\n",
                     "on:\n  workflow_dispatch: {inputs: {a: {required: true}}}\n",
                     "on:\n  workflow_dispatch:\n    inputs:\n      a:\n        default: |\n          x\n",
                     "on:\n  workflow_dispatch:\n    inputs:\n      a:\n        default: >-\n          x\n",
                     "on:\n  workflow_dispatch:\n    inputs:\n      a:\n        default: *anchor\n",
                     "on:\n  workflow_dispatch:\n    inputs:\n      a:\n        default: null\n",
                     "on:\n  workflow_dispatch:\n    inputs:\n      a:\n        default: ~\n",
                     "on:\n  workflow_dispatch:\n    inputs:\n      a:\n        default: foo\n          bar\n"):
            with self.subTest(text=text), self.assertRaises(github.Failure) as caught:
                dispatch(text)
            self.assertEqual(str(caught.exception), github.UNREADABLE)

    def test_an_apostrophe_inside_a_plain_value_does_not_hide_a_comment(self):
        text = "on:\n  workflow_dispatch:\n    inputs:\n      a:\n        default: it's # note\n"
        self.assertEqual(dispatch(text)[0]["inputs"]["a"]["value"], "it's")

    def test_macos_mentions_are_flagged(self):
        text = "on: workflow_dispatch\njobs:\n  ios:\n    runs-on: macos-15  # costly\n"
        self.assertTrue(dispatch(text)[0]["mentionsMacos"])
        self.assertFalse(dispatch("on: workflow_dispatch\n# macos later\n")[0]["mentionsMacos"])

    def test_apply_posts_the_given_inputs_and_returns_the_run_id(self):
        answer = (200, {}, {"workflow_run_id": 51008652657, "run_url": "https://api.github.com/x",
                            "html_url": "https://github.com/" + REPO + "/actions/runs/51008652657"})
        result, http = dispatch(WORKFLOW, ["alert_drill=true", "target=fast"], apply=True, answer=answer)
        method, url, _, body = http.calls[2]
        self.assertEqual((method, url), ("POST", github.API + "/repos/" + REPO
                                         + "/actions/workflows/tests.yml/dispatches"))
        self.assertEqual(body, {"ref": "ci/topic", "inputs": {"alert_drill": "true", "target": "fast"},
                                "return_run_details": True})
        self.assertEqual(result["runId"], 51008652657)
        self.assertTrue(result["dispatched"])

    def test_apply_without_run_details_returns_null_run_id(self):
        result, _ = dispatch("on: workflow_dispatch\n", apply=True, answer=(204, {}, {}))
        self.assertIsNone(result["runId"])

    def test_server_error_on_dispatch_is_an_unknown_outcome(self):
        with self.assertRaises(github.WriteOutcomeUnknown):
            dispatch("on: workflow_dispatch\n", apply=True, answer=(502, {}, {}))

    def test_no_write_without_apply(self):
        api = github.GitHub(TOKEN, REPO, http=RoutedHTTP({}), allow_writes=False)
        with self.assertRaises(github.Failure) as caught:
            api.call("POST", "/repos/" + REPO + "/actions/workflows/tests.yml/dispatches", {"ref": "main"})
        self.assertIn("--apply", str(caught.exception))

    def test_bad_arguments_fail_before_any_request(self):
        for workflow, ref, inputs in (("../x.yml", "main", []), ("tests.yml", "../main", []),
                                      ("tests.yml", "main", ["noequals"]), ("tests.yml", "main", ["1x=a"]),
                                      ("tests.yml", "main", ["a=1", "a=2"]), ("tests.yml", "main", ["a=b\nc"])):
            api, http = client([])
            with self.subTest(workflow=workflow, ref=ref, inputs=inputs), self.assertRaises(github.Failure):
                github.execute(args("dispatch", workflow=workflow, ref=ref, input=inputs, apply=False), api, REPO)
            self.assertEqual(http.calls, [])

    def test_oversized_or_odd_file_responses_are_refused(self):
        for answer in ((200, {}, {"type": "dir"}), (200, {}, {"type": "file", "encoding": "base64",
                                                               "content": "", "size": 2_000_000})):
            api, _ = client([IDENTITY, answer])
            with self.subTest(answer=answer[2]), self.assertRaises(github.Failure):
                github.execute(args("dispatch", workflow="tests.yml", ref="main", input=[], apply=False), api, REPO)

    def test_parser(self):
        parsed = github.parser().parse_args(["dispatch", "tests.yml", "--ref", "main", "--input", "a=1",
                                             "--input", "b=x=y"])
        self.assertEqual((parsed.workflow, parsed.ref, parsed.input, parsed.apply),
                         ("tests.yml", "main", ["a=1", "b=x=y"], False))
        with self.assertRaises(github.Failure):
            github.parser().parse_args(["dispatch", "tests.yml"])


if __name__ == "__main__":
    unittest.main()
