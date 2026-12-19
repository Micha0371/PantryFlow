import unittest

import jira
from test_jira import IDENTITY, args, client, setUpModule, tearDownModule


def para(*parts):
    return {"type": "paragraph", "content": list(parts)}


def text(value):
    return {"type": "text", "text": value}


ADF = {"type": "doc", "version": 1, "content": [
    para(text("First paragraph")),
    para(text("Second"), {"type": "hardBreak"}, text("line")),
    {"type": "bulletList", "content": [
        {"type": "listItem", "content": [para(text("one"))]},
        {"type": "listItem", "content": [para(text("two"))]}]}]}
EXPECTED = "First paragraph\nSecond\nline\none\ntwo"


def issue(**fields):
    base = {"summary": "S", "status": {"name": "Backlog"}, "labels": ["a", "b"], "updated": "2026-12-20T10:00:00.000+0000"}
    base.update(fields)
    return {"key": "PF-1", "fields": base}


def get(response, **extra):
    api, _http = client([(200, IDENTITY), (200, response)])
    return jira.execute(args("get", key="PF-1", **extra), api, {"project": "PF"})


class GetTextTests(unittest.TestCase):
    def test_text_flattens_the_adf_description(self):
        self.assertEqual(get(issue(description=ADF), text=True)["description"], EXPECTED)

    def test_text_turns_a_null_or_absent_description_into_an_empty_string(self):
        self.assertEqual(get(issue(description=None), text=True)["description"], "")
        self.assertEqual(get(issue(), text=True)["description"], "")

    def test_text_changes_only_the_description(self):
        raw = get(issue(description=ADF))
        flat = get(issue(description=ADF), text=True)
        self.assertEqual({k: v for k, v in flat.items() if k != "description"},
                         {k: v for k, v in raw.items() if k != "description"})

    def test_without_text_the_description_stays_raw_adf(self):
        self.assertEqual(get(issue(description=ADF))["description"], ADF)
        self.assertEqual(get(issue(description=ADF), text=False)["description"], ADF)
        self.assertIsNone(get(issue(description=None))["description"])

    def test_only_get_accepts_the_text_flag(self):
        self.assertTrue(jira.parser().parse_args(["get", "KAN-1", "--text"]).text)
        self.assertFalse(jira.parser().parse_args(["get", "KAN-1"]).text)
        for argv in (["comments", "KAN-1", "--text"], ["list", "--text"], ["transitions", "KAN-1", "--text"]):
            with self.subTest(argv=argv), self.assertRaises(jira.Failure):
                jira.parser().parse_args(argv)


if __name__ == "__main__":
    unittest.main()
