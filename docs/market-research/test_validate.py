"""Negative controls for the R1 research contracts; no device/source-truth claims."""

import copy
import unittest
from unittest.mock import patch

import validate


class ResearchContracts(unittest.TestCase):
    def test_valid_fixtures(self):
        validate.validate_benchmark(validate.read("benchmark-dataset.json"))

    def test_invalid_fixtures(self):
        def noop(d):
            n = d["network_recovery"]
            n["offline_edit"]["target"] = n["offline_edit"]["initial"]
            n["online_final_expected"]["quantity"]["value"] = n["offline_edit"]["initial"]

        cases = [
            ("offline no-op", noop, "B07 no-op"),
            ("old offline oracle", lambda d: d["network_recovery"]["online_final_expected"]["quantity"].update(value=6), "B07 edit oracle"),
            ("missing offline checkpoint", lambda d: d["network_recovery"]["checkpoints"].pop(), "B07 persistence"),
            ("unobservable label scored", lambda d: d["recommendation_diagnostic"]["scorable_ids"].append("I10"), "B04 unidentifiable"),
            ("wrong visible label", lambda d: d["recommendation_diagnostic"]["expected_positive_ids"].append("I06"), "B04 labels"),
            ("hidden truth leak", lambda d: d["recommendation_diagnostic"]["observations"][0].update(moderator_truth="low"), "B04 visible packet"),
            ("diagnostic history contamination", lambda d: d["recommendation_diagnostic"]["history"].append("H1"), "B04 cold-start"),
            ("manual history contamination", lambda d: d["repeat_preparation"]["manual_control_history"].append("H1"), "B03 clean control"),
            ("repeat control target mismatch", lambda d: d["repeat_preparation"]["end_open_ids"].pop(), "B03 arm target"),
            ("lost retained history", lambda d: d["repeat_preparation"]["retained_completed_ids"].pop(), "B03 retained history"),
            ("unchanged aisle order", lambda d: d["multi_store"]["changed_aisle_orders"].update(A=d["multi_store"]["original_aisle_orders"]["A"][:]), "B05 changed order"),
            ("incomplete aisle order", lambda d: d["multi_store"]["changed_aisle_orders"]["B"].pop(), "B05 incomplete aisle"),
            ("wrong trip subset", lambda d: d["multi_store"]["trip_sequence"][0]["purchased_ids"].append("I04"), "B05 purchased store"),
            ("lost remaining store", lambda d: d["multi_store"]["trip_sequence"][0]["expected_open_ids"].pop(), "B05 intermediate state"),
            ("missing recovery field", lambda d: d["correction_fixture"]["entries"][0].pop("note"), "B06 populated fixture"),
            ("missing preservation oracle", lambda d: d["correction_fixture"]["restore_fields"].remove("store_id"), "B06 recovery fields"),
            ("no separate variant", lambda d: d["correction_fixture"]["variant_edit"].update(preserve_other_entry_id="C-MILK"), "B06 missing separate"),
            ("no wrong quantity", lambda d: d["correction_fixture"]["quantity_edit"].update(wrong=6), "B06 nontrivial"),
        ]
        for label, mutate, message in cases:
            with self.subTest(configuration=label):
                data = copy.deepcopy(validate.read("benchmark-dataset.json"))
                mutate(data)
                with self.assertRaisesRegex(ValueError, message):
                    validate.validate_benchmark(data)

    def test_reciprocal_and_integrated_links(self):
        def rows():
            return (validate.index(validate.read("user-evidence.json"), "evidence_id"),
                    validate.index(validate.read("user-problems.json"), "problem_id"),
                    validate.index(validate.read("competitive-excellence.json"), "ce_id"))

        validate.validate_relationships(*rows())
        for direction in ("UE", "UP"):
            with self.subTest(direction=direction):
                users, problems, objectives = rows()
                if direction == "UE":
                    users["UE-005"]["problem_ids"].remove("UP-08")
                else:
                    problems["UP-08"]["evidence_ids"].remove("UE-005")
                with self.assertRaisesRegex(ValueError, "nonreciprocal"):
                    validate.validate_relationships(users, problems, objectives)
        users, problems, objectives = rows()
        objectives["CE-04"].pop("integrated_workflow_outcome")
        with self.assertRaisesRegex(ValueError, "UP-11 needs integrated"):
            validate.validate_relationships(users, problems, objectives)

    def test_gap_dispositions(self):
        gaps = validate.index(validate.read("gaps.json"), "gap_id")
        validate.validate_gaps(gaps)
        for gid, status, message in [("GAP-04", "open", "inconsistent gap"),
                                     ("GAP-05", "open", "inconsistent gap"),
                                     ("GAP-19", "resolved_by_disposition", "independent review"),
                                     ("GAP-08", "resolved_by_disposition", "sampling limit"),
                                     ("GAP-01", "ambiguous", "gap disposition")]:
            with self.subTest(gap=gid):
                invalid = copy.deepcopy(gaps)
                invalid[gid]["status"] = status
                with self.assertRaisesRegex(ValueError, message):
                    validate.validate_gaps(invalid)

    def test_fabricated_runs_and_wrong_arithmetic_rejected(self):
        original_read = validate.read
        for name, message in [("benchmark-results.json", "no executed benchmark"),
                              ("benchmark-dataset.json", "subtotal differs")]:
            with self.subTest(file=name):
                def altered_read(filename):
                    data = original_read(filename)
                    if filename == name:
                        if filename == "benchmark-results.json":
                            return [{"outcome": "invented pass"}]
                        data["financial_extension"]["eur_known_subtotal"] = 999
                    return data

                with patch.object(validate, "read", side_effect=altered_read):
                    with self.assertRaisesRegex(ValueError, message):
                        validate.main()

    def test_participant_results_rejected(self):
        original_read_text = validate.Path.read_text

        def altered_read_text(path, *args, **kwargs):
            text = original_read_text(path, *args, **kwargs)
            if path.name == "results.csv":
                return text + "invented_participant,DE\n"
            return text

        with patch.object(validate.Path, "read_text", new=altered_read_text):
            with self.assertRaisesRegex(ValueError, "cannot add participant results"):
                validate.main()


if __name__ == "__main__":
    unittest.main(verbosity=2)
