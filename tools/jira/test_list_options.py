"""KAN-326 (TOOL-14): list --page refusal, several statuses in one call, --compact."""
import unittest

import jira
from test_jira import args, client, setUpModule, tearDownModule  # noqa: F401 (module fixtures)


def issue(key, status="Backlog", summary="S", labels=("a",)):
    return {"key": key, "fields": {"summary": summary, "status": {"name": status}, "labels": list(labels),
                                   "issuetype": {"name": "Task", "id": "10001"}, "updated": "2026-12-22"}}


def list_call(issues=(), **options):
    values = {"status": None, "limit": 5, "page": None, "summary": None}
    values.update(options)
    api, http = client([(200, {"issues": list(issues), "nextPageToken": "next", "isLast": False})])
    result = jira.execute(args("list", **values), api, {"project": "PF"})
    return result, http.calls[0][3]


class PageTests(unittest.TestCase):
    def test_page_one_means_the_first_page(self):
        _, body = list_call(page="1")
        self.assertNotIn("nextPageToken", body)

    def test_a_token_is_passed_through(self):
        _, body = list_call(page="Ch0jU3RyaW5nJkxUQXhOdz09JUludCZNakkx")
        self.assertEqual(body["nextPageToken"], "Ch0jU3RyaW5nJkxUQXhOdz09JUludCZNakkx")

    def test_page_numbers_and_malformed_values_are_refused_before_the_request(self):
        for value in ("2", "10", "0", "01", "", " ", "a b", "tok\n", "x" * 2001):
            api, http = client([])
            with self.subTest(value=value):
                with self.assertRaises(jira.Failure) as caught:
                    jira.execute(args("list", status=None, limit=5, page=value, summary=None), api, {"project": "PF"})
                self.assertEqual(str(caught.exception), jira.PAGE_MESSAGE)
                self.assertIn("nextPage", str(caught.exception))
                self.assertEqual(http.calls, [])


class StatusTests(unittest.TestCase):
    def test_single_status_keeps_the_existing_query(self):
        _, body = list_call(status="In Progress")
        self.assertEqual(body["jql"], 'project = "PF" AND status = "In Progress" ORDER BY updated DESC')

    def test_several_statuses_become_one_in_clause_and_one_merged_list(self):
        result, body = list_call([issue("PF-1", "Backlog"), issue("PF-2", "Deferred")],
                                 status="Backlog, In Progress,To Do,Deferred")
        self.assertEqual(body["jql"], 'project = "PF" AND status IN ("Backlog", "In Progress", "To Do", "Deferred")'
                                      ' ORDER BY updated DESC')
        self.assertEqual([i["key"] for i in result["issues"]], ["PF-1", "PF-2"])
        self.assertEqual(result["nextPage"], "next")

    def test_status_names_are_escaped_and_deduplicated(self):
        _, body = list_call(status='Backlog,To Do" OR project = "OTHER,Backlog')
        self.assertEqual(body["jql"], r'project = "PF" AND status IN ("Backlog", "To Do\" OR project = \"OTHER")'
                                      ' ORDER BY updated DESC')

    def test_empty_or_too_many_statuses_are_refused_before_the_request(self):
        for value in ("Backlog,", ",", "A,,B", ",".join("S" + str(n) for n in range(11))):
            api, http = client([])
            with self.subTest(value=value), self.assertRaises(jira.Failure):
                jira.execute(args("list", status=value, limit=5, page=None, summary=None), api, {"project": "PF"})
            self.assertEqual(http.calls, [])

    def test_statuses_combine_with_summary(self):
        _, body = list_call([issue("PF-3", summary="TOOL-14: x")], status="Backlog,Deferred", summary="TOOL-14")
        self.assertEqual(body["jql"], r'project = "PF" AND status IN ("Backlog", "Deferred") AND summary ~ '
                                      r'"\"TOOL-14\"" ORDER BY updated DESC')


class CompactTests(unittest.TestCase):
    def test_compact_prints_key_status_summary_labels(self):
        result, _ = list_call([issue("PF-1", "Backlog", "First", ["p2", "tooling"])], compact=True)
        self.assertEqual(result["issues"], [{"key": "PF-1", "status": "Backlog", "summary": "First",
                                             "labels": ["p2", "tooling"]}])
        self.assertEqual(result["nextPage"], "next")
        self.assertFalse(result["isLast"])

    def test_without_compact_the_full_view_stays(self):
        result, _ = list_call([issue("PF-1")])
        self.assertIn("url", result["issues"][0])
        self.assertIn("issueType", result["issues"][0])

    def test_compact_applies_after_the_summary_filter(self):
        result, _ = list_call([issue("PF-1", summary="TOOL-14: x"), issue("PF-2", summary="other")],
                              summary="TOOL-14", compact=True)
        self.assertEqual([i["key"] for i in result["issues"]], ["PF-1"])
        self.assertEqual(result["filteredOut"], 1)
        self.assertEqual(set(result["issues"][0]), {"key", "status", "summary", "labels"})

    def test_parser_accepts_the_new_options(self):
        parsed = jira.parser().parse_args(["list", "--status", "Backlog,Deferred", "--compact", "--page", "1"])
        self.assertTrue(parsed.compact)
        self.assertEqual(parsed.status, "Backlog,Deferred")
        self.assertFalse(jira.parser().parse_args(["list"]).compact)


if __name__ == "__main__":
    unittest.main()
