import unittest

import jira
from test_jira import args, client, setUpModule, tearDownModule  # noqa: F401 (module fixtures)

DIAGNOSTIC = "Summary filter must be 1-255 printable characters"
BASE = 'project = "PF" ORDER BY updated DESC'


def issue(key, summary):
    return {"key": key, "fields": {"summary": summary}}


def run(summary, issues=(), status=None, page=None, token=None, last=True):
    api, http = client([(200, {"issues": list(issues), "nextPageToken": token, "isLast": last})])
    result = jira.execute(args("list", status=status, limit=5, page=page, summary=summary), api, {"project": "PF"})
    return result, http.calls[0][3]


def decode_one_literal(text):
    if not text.startswith('"'):
        raise AssertionError("not a string literal")
    out, i = [], 1
    while i < len(text):
        ch = text[i]
        if ch == "\\":
            out.append(text[i + 1])
            i += 2
        elif ch == '"':
            if i != len(text) - 1:
                raise AssertionError("literal ends before the clause does")
            return "".join(out)
        else:
            out.append(ch)
            i += 1
    raise AssertionError("unterminated literal")


class ListSummaryQueryTests(unittest.TestCase):
    def test_list_without_summary_sends_todays_exact_query(self):
        for command in (args("list", status=None, limit=5, page=None),
                        args("list", status=None, limit=5, page=None, summary=None)):
            with self.subTest(command=command):
                api, http = client([(200, {"issues": [issue("PF-1", "A")]})])
                result = jira.execute(command, api, {"project": "PF"})
                self.assertEqual(http.calls[0][3]["jql"], BASE)
                self.assertNotIn("filteredOut", result)
                self.assertEqual([i["key"] for i in result["issues"]], ["PF-1"])

    def test_summary_adds_one_quoted_phrase_clause(self):
        _, body = run("ASSESS-02")
        self.assertEqual(body["jql"], r'project = "PF" AND summary ~ "\"ASSESS-02\"" ORDER BY updated DESC')

    def test_summary_combines_with_status_and_page(self):
        result, body = run("TOOL-12", [issue("PF-2", "TOOL-12: x")], status="Backlog", page="tok", token="next", last=False)
        self.assertEqual(body["jql"],
                         r'project = "PF" AND status = "Backlog" AND summary ~ "\"TOOL-12\"" ORDER BY updated DESC')
        self.assertEqual(body["nextPageToken"], "tok")
        self.assertEqual(body["maxResults"], 5)
        self.assertEqual(result["nextPage"], "next")
        self.assertFalse(result["isLast"])

    def test_quotes_backslashes_and_operators_stay_inside_one_jql_string(self):
        _, body = run('x" OR project = "OTHER')
        self.assertEqual(body["jql"],
                         r'project = "PF" AND summary ~ "\"x\" OR project = \"OTHER\"" ORDER BY updated DESC')
        _, body = run('a\\" OR summary ~ "b')
        self.assertEqual(body["jql"],
                         r'project = "PF" AND summary ~ "\"a\\\" OR summary ~ \"b\"" ORDER BY updated DESC')
        # The summary clause is exactly one JQL string literal that decodes back to the quoted phrase.
        clause = body["jql"].split(" AND summary ~ ", 1)[1].rsplit(" ORDER BY", 1)[0]
        self.assertEqual(decode_one_literal(clause), '"a\\" OR summary ~ "b"')

    def test_cross_project_result_is_still_refused(self):
        with self.assertRaises(jira.Failure):
            run("TOOL", [issue("OTHER-1", "TOOL")])


class ListSummaryFilterTests(unittest.TestCase):
    def test_only_literal_case_insensitive_substring_matches_are_returned(self):
        result, _ = run("assess-02", [issue("PF-3", "ASSESS-02: Pre-AAB review"),
                                      issue("PF-4", "ARCH: assess recovery cohesion"),  # stemming hit
                                      issue("PF-5", None)])
        self.assertEqual([i["key"] for i in result["issues"]], ["PF-3"])
        self.assertEqual(result["filteredOut"], 2)

    def test_match_is_case_folded_including_non_ascii(self):
        result, _ = run("STRASSE", [issue("PF-9", "Straße prices"), issue("PF-10", "Strasse")])
        self.assertEqual([i["key"] for i in result["issues"]], ["PF-9", "PF-10"])
        result, _ = run("ÄPFEL", [issue("PF-11", "Äpfel und Birnen"), issue("PF-12", "äpfel")])
        self.assertEqual(result["filteredOut"], 0)

    def test_phrase_breakout_hits_are_dropped(self):
        result, _ = run('TOOL-12" OR "ASSESS-02', [issue("PF-6", "TOOL-12: x"), issue("PF-7", "ASSESS-02: y")],
                        token="next", last=False)
        self.assertEqual(result["issues"], [])
        self.assertEqual(result["filteredOut"], 2)
        self.assertEqual(result["nextPage"], "next")
        self.assertFalse(result["isLast"])

    def test_surrounding_whitespace_is_ignored(self):
        result, body = run("  TOOL-12 ", [issue("PF-8", "TOOL-12: x")])
        self.assertIn(r'summary ~ "\"TOOL-12\""', body["jql"])
        self.assertEqual(result["filteredOut"], 0)


class ListSummaryValidationTests(unittest.TestCase):
    BAD = ("", "   ", "x" * 256, "a\nb", "tab\there", "nul\x00", "\x7f", "line\u2028sep")

    def test_invalid_text_is_refused_before_any_request_without_echo(self):
        for value in self.BAD:
            with self.subTest(value=value):
                api, http = client([])
                with self.assertRaises(jira.Failure) as caught:
                    jira.execute(args("list", status=None, limit=5, page=None, summary=value), api, {"project": "PF"})
                self.assertEqual(str(caught.exception), DIAGNOSTIC)
                self.assertEqual(http.calls, [])

    def test_parser_refuses_invalid_text_with_the_fixed_diagnostic(self):
        secret_like = "x" * 300
        for argv in (["list", "--summary", ""], ["list", "--summary", secret_like], ["list", "--summary", "a\rb"]):
            with self.subTest(argv=argv[:2]), self.assertRaises(jira.Failure) as caught:
                jira.parser().parse_args(argv)
            self.assertEqual(str(caught.exception), DIAGNOSTIC)
            self.assertNotIn(secret_like, str(caught.exception))

    def test_parser_wiring(self):
        self.assertEqual(jira.parser().parse_args(["list", "--summary", "ASSESS-02"]).summary, "ASSESS-02")
        self.assertIsNone(jira.parser().parse_args(["list"]).summary)
        self.assertEqual(jira.parser().parse_args(["list", "--summary", "x" * 255]).summary, "x" * 255)
        for argv in (["get", "KAN-1", "--summary", "x"], ["comments", "KAN-1", "--summary", "x"], ["list", "--summ", "x"]):
            with self.subTest(argv=argv), self.assertRaises(jira.Failure):
                jira.parser().parse_args(argv)


if __name__ == "__main__":
    unittest.main()
