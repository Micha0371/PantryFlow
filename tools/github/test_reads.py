"""KAN-325 (TOOL-13): checks --wait, protection and the pull request merge state."""
from contextlib import redirect_stderr
import io
import json
import unittest
from unittest.mock import patch

import github
from test_github import IDENTITY, REPO, TOKEN, args
from test_merge import FakeClock, RoutedHTTP, ok, pull_at, run

S = "a" * 40
COMMIT = "/repos/" + REPO + "/commits/" + S
PROTECTION = "/repos/" + REPO + "/branches/main/protection"
BRANCH = "/repos/" + REPO + "/branches/main"
PR = "/repos/" + REPO + "/pulls/1"
POLL = github.POLL_SECONDS


def runs_read(*runs):
    return ok({"check_runs": list(runs), "total_count": len(runs)})


def statuses_read(*statuses, state="success"):
    return ok({"state": state, "statuses": list(statuses), "total_count": len(statuses)})


def status_route(status):
    return (status, {}, {})


FULL_PROTECTION = {
    "required_status_checks": {"strict": True, "contexts": ["fast", "android"],
                               "checks": [{"context": "fast", "app_id": 15368},
                                          {"context": "android", "app_id": 15368},
                                          {"context": "SonarCloud Code Analysis", "app_id": 57789}]},
    "enforce_admins": {"enabled": True},
    "required_pull_request_reviews": {"required_approving_review_count": 0, "dismiss_stale_reviews": False,
                                      "require_code_owner_reviews": False, "require_last_push_approval": False},
    "required_conversation_resolution": {"enabled": True},
    "required_linear_history": {"enabled": False},
    "allow_force_pushes": {"enabled": False},
    "allow_deletions": {"enabled": False},
}

BRANCH_VIEW = {"name": "main", "protected": True,
               "protection": {"enabled": True,
                              "required_status_checks": {"enforcement_level": "everyone",
                                                         "contexts": ["fast", "android"],
                                                         "checks": [{"context": "fast", "app_id": 15368},
                                                                    {"context": "android", "app_id": None}]}}}


def protected_routes(protection=None, protection_status=None, branch=None):
    table = {("GET", "/repos/" + REPO): [IDENTITY]}
    if protection_status is not None:
        table[("GET", PROTECTION)] = [status_route(protection_status)]
    else:
        table[("GET", PROTECTION)] = [ok(protection if protection is not None else FULL_PROTECTION)]
    if branch is not None:
        table[("GET", BRANCH)] = [ok(branch)]
    return table


def api_for(table):
    http = RoutedHTTP(table)
    return github.GitHub(TOKEN, REPO, http=http), http


class WaitTests(unittest.TestCase):
    def wait(self, table, minutes=30):
        api, http = api_for(table)
        with FakeClock() as clock, redirect_stderr(io.StringIO()) as errors:
            result = github.execute(args("checks", sha=S, wait=True, timeout_minutes=minutes), api, REPO)
        return result, http, clock.sleeps, errors.getvalue()

    def test_wait_returns_after_two_identical_completed_reads(self):
        table = {("GET", "/repos/" + REPO): [IDENTITY],
                 ("GET", COMMIT + "/check-runs"): [runs_read(run("fast", "in_progress", None)),
                                                   runs_read(run("fast")), runs_read(run("fast"))],
                 ("GET", COMMIT + "/status"): [statuses_read()]}
        result, http, sleeps, errors = self.wait(table)
        self.assertEqual(result["verdict"], "passed")
        self.assertTrue(result["waited"])
        self.assertEqual(sleeps, [POLL, POLL])
        self.assertIn('"pending": ["fast"]', errors)
        self.assertEqual([c[0] for c in http.calls], ["GET"] * 7)

    def test_wait_reports_failed_verdict_only_when_nothing_is_pending(self):
        table = {("GET", "/repos/" + REPO): [IDENTITY],
                 ("GET", COMMIT + "/check-runs"): [runs_read(run("a", conclusion="failure"), run("b", "queued", None)),
                                                   runs_read(run("a", conclusion="failure"), run("b"))],
                 ("GET", COMMIT + "/status"): [statuses_read()]}
        result, _, sleeps, _ = self.wait(table)
        self.assertEqual(result["verdict"], "failed")
        self.assertEqual(sleeps, [POLL, POLL])

    def test_wait_keeps_polling_while_no_check_exists(self):
        table = {("GET", "/repos/" + REPO): [IDENTITY],
                 ("GET", COMMIT + "/check-runs"): [runs_read(), runs_read(run()), runs_read(run())],
                 ("GET", COMMIT + "/status"): [statuses_read(state="pending")]}
        result, _, sleeps, _ = self.wait(table)
        self.assertEqual(result["verdict"], "passed")
        self.assertEqual(len(sleeps), 2)

    def test_a_changed_read_restarts_the_stability_confirmation(self):
        table = {("GET", "/repos/" + REPO): [IDENTITY],
                 ("GET", COMMIT + "/check-runs"): [runs_read(run("a")), runs_read(run("a"), run("late")),
                                                   runs_read(run("a"), run("late"))],
                 ("GET", COMMIT + "/status"): [statuses_read()]}
        result, _, sleeps, _ = self.wait(table)
        self.assertEqual([r["name"] for r in result["checkRuns"]], ["a", "late"])
        self.assertEqual(len(sleeps), 2)

    def test_wait_timeout_raises_with_pending_names(self):
        table = {("GET", "/repos/" + REPO): [IDENTITY],
                 ("GET", COMMIT + "/check-runs"): [runs_read(run("done"), run("android", "in_progress", None))],
                 ("GET", COMMIT + "/status"): [statuses_read({"context": "ci/legacy", "state": "pending"},
                                                            state="pending")]}
        api, _ = api_for(table)
        with FakeClock() as clock, redirect_stderr(io.StringIO()):
            with self.assertRaises(github.WaitTimeout) as caught:
                github.execute(args("checks", sha=S, wait=True, timeout_minutes=3), api, REPO)
        self.assertEqual(caught.exception.pending, ["android", "ci/legacy"])
        self.assertIn("after 3 minutes", str(caught.exception))
        self.assertEqual(sum(clock.sleeps), 3 * POLL)

    def test_transient_read_failures_are_retried_then_raised(self):
        flaky = github.TransientFailure("GitHub request failed; check network, TLS and configuration")
        table = {("GET", "/repos/" + REPO): [IDENTITY],
                 ("GET", COMMIT + "/check-runs"): [flaky, runs_read(run()), runs_read(run())],
                 ("GET", COMMIT + "/status"): [statuses_read()]}
        result, _, sleeps, _ = self.wait(table)
        self.assertEqual(result["verdict"], "passed")
        self.assertEqual(len(sleeps), 2)
        table[("GET", COMMIT + "/check-runs")] = [flaky]
        api, _ = api_for(table)
        with FakeClock(), redirect_stderr(io.StringIO()):
            with self.assertRaises(github.TransientFailure):
                github.execute(args("checks", sha=S, wait=True, timeout_minutes=60), api, REPO)

    def test_a_one_minute_wait_gets_its_confirming_read(self):
        table = {("GET", "/repos/" + REPO): [IDENTITY],
                 ("GET", COMMIT + "/check-runs"): [runs_read(run("fast"))],
                 ("GET", COMMIT + "/status"): [statuses_read()]}
        result, _, sleeps, _ = self.wait(table, minutes=1)
        self.assertTrue(result["waited"])
        self.assertEqual(sleeps, [POLL])

    def test_without_wait_the_command_reads_once(self):
        table = {("GET", "/repos/" + REPO): [IDENTITY],
                 ("GET", COMMIT + "/check-runs"): [runs_read(run("p", "queued", None))],
                 ("GET", COMMIT + "/status"): [statuses_read()]}
        api, http = api_for(table)
        result = github.execute(args("checks", sha=S, wait=False, timeout_minutes=30), api, REPO)
        self.assertEqual(result["verdict"], "pending")
        self.assertNotIn("waited", result)
        self.assertEqual(len(http.calls), 3)

    def test_main_exits_with_the_timeout_code_and_redacts(self):
        timeout = github.WaitTimeout("Timed out waiting for checks on aaaaaaa after 1 minutes", [TOKEN])
        with patch.object(github, "config", return_value={"repo": REPO}), \
                patch.object(github, "credential", return_value=TOKEN), \
                patch.object(github, "execute", side_effect=timeout), \
                patch("sys.argv", ["github.py", "checks", S, "--wait", "--timeout-minutes", "1"]), \
                redirect_stderr(io.StringIO()) as errors:
            code = github.main()
        self.assertEqual(code, github.WAIT_TIMEOUT_EXIT)
        self.assertEqual(code, 3)
        report = json.loads(errors.getvalue())
        self.assertEqual(report["code"], "wait_timeout")
        self.assertEqual(report["pending"], ["[REDACTED]"])
        self.assertNotIn(TOKEN, errors.getvalue())

    def test_parser_accepts_wait_and_bounds_the_timeout(self):
        parsed = github.parser().parse_args(["checks", S, "--wait", "--timeout-minutes", "120"])
        self.assertTrue(parsed.wait)
        self.assertEqual(parsed.timeout_minutes, 120)
        self.assertEqual(github.parser().parse_args(["checks", S]).timeout_minutes, 30)
        for value in ("0", "121", "x"):
            with self.subTest(value=value), self.assertRaises(github.Failure):
                github.parser().parse_args(["checks", S, "--wait", "--timeout-minutes", value])


class ProtectionTests(unittest.TestCase):
    def protection(self, table, branch=None):
        api, http = api_for(table)
        return github.execute(args("protection", branch=branch), api, REPO), http

    def test_full_read_with_administration_rights(self):
        result, http = self.protection(protected_routes())
        self.assertEqual(result, {
            "branch": "main", "protected": True, "source": "protection", "adminRead": True,
            "requiredChecks": [{"context": "fast", "appId": 15368}, {"context": "android", "appId": 15368},
                               {"context": "SonarCloud Code Analysis", "appId": 57789}],
            "enforcement": None, "strict": True, "enforceAdmins": True,
            "requiredReviews": {"required": True, "approvals": 0, "dismissStale": False, "codeOwners": False,
                                "lastPushApproval": False},
            "conversationResolution": True, "linearHistory": False, "forcePushes": False, "deletions": False})
        self.assertEqual(http.calls[1][1], PROTECTION)

    def test_default_branch_comes_from_the_repository(self):
        table = protected_routes()
        table[("GET", "/repos/" + REPO)] = [(200, {}, {**IDENTITY[2], "default_branch": "trunk"})]
        table[("GET", "/repos/" + REPO + "/branches/trunk/protection")] = [ok(FULL_PROTECTION)]
        result, _ = self.protection(table)
        self.assertEqual(result["branch"], "trunk")

    def test_named_branch_is_validated_before_any_request(self):
        for value in ("../main", "a b", "/x", "x//y"):
            api, http = api_for({})
            with self.subTest(value=value), self.assertRaises(github.Failure):
                github.execute(args("protection", branch=value), api, REPO)
            self.assertEqual(http.calls, [])

    def test_without_administration_read_falls_back_to_the_branch_endpoint(self):
        for status in (403, 404):
            with self.subTest(status=status):
                result, http = self.protection(protected_routes(protection_status=status, branch=BRANCH_VIEW))
                self.assertEqual(result["source"], "branch")
                self.assertFalse(result["adminRead"])
                self.assertTrue(result["protected"])
                self.assertEqual(result["requiredChecks"], [{"context": "fast", "appId": 15368},
                                                            {"context": "android", "appId": None}])
                self.assertEqual(result["enforcement"], "everyone")
                self.assertTrue(result["enforceAdmins"])
                for unknown in ("strict", "requiredReviews", "conversationResolution", "linearHistory"):
                    self.assertIsNone(result[unknown])
                self.assertEqual([c[1] for c in http.calls[1:]], [PROTECTION, BRANCH])

    def test_fallback_maps_enforcement_levels(self):
        for level, admins, checks in (("non_admins", False, 2), ("off", None, 0)):
            branch = json.loads(json.dumps(BRANCH_VIEW))
            branch["protection"]["required_status_checks"]["enforcement_level"] = level
            with self.subTest(level=level):
                result, _ = self.protection(protected_routes(protection_status=403, branch=branch))
                self.assertEqual(result["enforceAdmins"], admins)
                self.assertEqual(len(result["requiredChecks"]), checks)

    def test_unprotected_branch(self):
        result, _ = self.protection(protected_routes(protection_status=404,
                                                     branch={"name": "main", "protected": False}))
        self.assertFalse(result["protected"])
        self.assertEqual(result["requiredChecks"], [])

    def test_other_errors_are_not_swallowed(self):
        api, _ = api_for(protected_routes(protection_status=401))
        with self.assertRaises(github.HttpStatusFailure) as caught:
            github.execute(args("protection", branch=None), api, REPO)
        self.assertEqual(caught.exception.status, 401)

    def test_malformed_required_checks_fail_closed(self):
        for section in ({"checks": [{"context": 5}]}, {"contexts": "fast"}, {"contexts": [None]}, "x"):
            with self.subTest(section=section):
                api, _ = api_for(protected_routes({**FULL_PROTECTION, "required_status_checks": section}))
                with self.assertRaises(github.Failure) as caught:
                    github.execute(args("protection", branch=None), api, REPO)
                self.assertEqual(str(caught.exception), github.PROTECTION_SHAPE)
        branch = json.loads(json.dumps(BRANCH_VIEW))
        branch["protection"]["required_status_checks"]["enforcement_level"] = "sometimes"
        api, _ = api_for(protected_routes(protection_status=403, branch=branch))
        with self.assertRaises(github.Failure):
            github.execute(args("protection", branch=None), api, REPO)

    def test_no_required_checks_and_no_reviews(self):
        result, _ = self.protection(protected_routes({"enforce_admins": {"enabled": False}}))
        self.assertEqual(result["requiredChecks"], [])
        self.assertEqual(result["requiredReviews"], {"required": False})
        self.assertIsNone(result["strict"])
        self.assertFalse(result["enforceAdmins"])

    def test_parser_takes_an_optional_branch(self):
        self.assertIsNone(github.parser().parse_args(["protection"]).branch)
        self.assertEqual(github.parser().parse_args(["protection", "release/1"]).branch, "release/1")


def pull_routes(runs, statuses=(), protection=None, protection_status=None, branch=None, **pull_changes):
    table = protected_routes(protection, protection_status, branch)
    item = pull_at(S, **{"mergeable": False, "mergeable_state": "blocked", **pull_changes})
    table[("GET", PR)] = [ok(item)]
    table[("GET", COMMIT + "/check-runs")] = [runs_read(*runs)]
    table[("GET", COMMIT + "/status")] = [statuses_read(*statuses)]
    return table


def app_run(name, app_id, status="completed", conclusion="success"):
    return {**run(name, status, conclusion), "app": {"slug": "app" + str(app_id), "id": app_id}}


class PullMergeStateTests(unittest.TestCase):
    def get(self, table):
        api, http = api_for(table)
        return github.execute(args("get", kind="pr", number="1"), api, REPO), http

    def test_merge_state_and_required_check_states(self):
        result, http = self.get(pull_routes([app_run("fast", 15368), app_run("android", 15368, "in_progress", None)]))
        self.assertIs(result["mergeable"], False)
        self.assertEqual(result["mergeableState"], "blocked")
        self.assertEqual(result["requiredChecksSource"], "protection")
        self.assertEqual(result["requiredChecks"], [
            {"context": "fast", "appId": 15368, "state": "passed", "matches": 1},
            {"context": "android", "appId": 15368, "state": "pending", "matches": 1},
            {"context": "SonarCloud Code Analysis", "appId": 57789, "state": "missing", "matches": 0}])
        self.assertEqual(result["number"], 1)
        self.assertEqual([c[1] for c in http.calls], ["/repos/" + REPO, PR, PROTECTION,
                                                      COMMIT + "/check-runs", COMMIT + "/status"])

    def test_a_check_from_another_app_does_not_satisfy_a_required_check(self):
        result, _ = self.get(pull_routes([app_run("fast", 999), app_run("android", 15368),
                                          app_run("SonarCloud Code Analysis", 57789, conclusion="failure")]))
        self.assertEqual([c["state"] for c in result["requiredChecks"]], ["missing", "passed", "failed"])

    def test_runs_with_the_same_start_take_the_worst_and_statuses_match_by_context(self):
        protection = {"required_status_checks": {"strict": False, "contexts": ["fast", "legacy"]}}
        result, _ = self.get(pull_routes([app_run("fast", 1), app_run("fast", 2, conclusion="failure")],
                                         [{"context": "legacy", "state": "pending"}], protection=protection))
        self.assertEqual(result["requiredChecks"],
                         [{"context": "fast", "appId": None, "state": "failed", "matches": 2},
                          {"context": "legacy", "appId": None, "state": "pending", "matches": 1}])

    def test_the_run_that_started_last_decides(self):
        old = {**app_run("android", 15368, conclusion="cancelled"), "started_at": "2026-12-22T05:00:00Z"}
        new = {**app_run("android", 15368, "in_progress", None), "started_at": "2026-12-22T07:00:00Z"}
        passed = {**app_run("android", 15368), "started_at": "2026-12-22T08:00:00Z"}
        protection = {"required_status_checks": {"checks": [{"context": "android", "app_id": 15368}]}}
        for runs, state in (([old, new], "pending"), ([new, old], "pending"), ([old, new, passed], "passed"),
                            ([passed, {**old, "started_at": None}], "failed"),
                            ([passed, {**new, "started_at": None}], "pending"), ([old], "failed"),
                            ([old, {**passed, "app": {"id": 999}}], "failed")):
            with self.subTest(runs=[r.get("started_at") for r in runs]):
                result, _ = self.get(pull_routes(runs, protection=protection))
                self.assertEqual(result["requiredChecks"][0]["state"], state)
                self.assertEqual(result["requiredChecks"][0]["matches"], len([r for r in runs if r["app"]["id"] == 15368]))

    def test_a_status_does_not_satisfy_a_check_bound_to_an_app(self):
        protection = {"required_status_checks": {"checks": [{"context": "ci", "app_id": 15368},
                                                            {"context": "legacy", "app_id": -1}]}}
        result, _ = self.get(pull_routes([], [{"context": "ci", "state": "success"},
                                              {"context": "legacy", "state": "success"}], protection=protection))
        self.assertEqual([(c["state"], c["matches"]) for c in result["requiredChecks"]],
                         [("missing", 0), ("passed", 1)])

    def test_required_checks_without_administration_read(self):
        result, _ = self.get(pull_routes([app_run("fast", 15368), app_run("android", 7)],
                                         protection_status=403, branch=BRANCH_VIEW))
        self.assertEqual(result["requiredChecksSource"], "branch")
        self.assertEqual([c["state"] for c in result["requiredChecks"]], ["passed", "passed"])

    def test_unknown_mergeable_is_null_and_unprotected_base_has_no_required_checks(self):
        result, _ = self.get(pull_routes([], protection_status=404, branch={"name": "main", "protected": False},
                                         mergeable=None, mergeable_state="unknown"))
        self.assertIsNone(result["mergeable"])
        self.assertEqual(result["mergeableState"], "unknown")
        self.assertEqual(result["requiredChecks"], [])

    def test_issue_kind_is_unchanged(self):
        table = {("GET", "/repos/" + REPO): [IDENTITY],
                 ("GET", "/repos/" + REPO + "/issues/2"): [ok({"number": 2, "title": "t", "state": "open"})]}
        result, http = self.get_issue(table)
        self.assertNotIn("requiredChecks", result)
        self.assertEqual(len(http.calls), 2)

    def get_issue(self, table):
        api, http = api_for(table)
        return github.execute(args("get", kind="issue", number="2"), api, REPO), http


if __name__ == "__main__":
    unittest.main()
