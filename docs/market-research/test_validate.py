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
        totals = self.register_totals()
        validate.validate_gaps(gaps, totals)
        for gid, status, message in [("GAP-04", "open", "inconsistent gap"),
                                     ("GAP-05", "open", "inconsistent gap"),
                                     ("GAP-08", "resolved_by_disposition", "sampling limit must remain"),
                                     ("GAP-01", "ambiguous", "gap disposition")]:
            with self.subTest(gap=gid):
                invalid = copy.deepcopy(gaps)
                invalid[gid]["status"] = status
                with self.assertRaisesRegex(ValueError, message):
                    validate.validate_gaps(invalid, totals)

    def test_gap_closure_rules(self):
        gaps = validate.index(validate.read("gaps.json"), "gap_id")
        totals = self.register_totals()
        closed = copy.deepcopy(gaps)
        closed["GAP-08"].update(status="closed_with_evidence", assessment_evidence=["UE-020"])
        validate.validate_gaps(closed, totals)
        below = dict(totals, competitor_reviews=validate.D1_REVIEWS - 1)
        thin = dict(totals, community_discussions=validate.D1_DISCUSSIONS - 1)
        cases = [
            ("reviews below D1", closed, below, "below the D1 floor"),
            ("discussions below D1", closed, thin, "below the D1 floor"),
            ("no totals", closed, None, "below the D1 floor"),
        ]
        no_evidence = copy.deepcopy(gaps)
        no_evidence["GAP-02"].update(status="closed_with_evidence")
        no_evidence["GAP-02"].pop("assessment_evidence", None)
        cases.append(("closed without evidence", no_evidence, totals, "closed gap needs evidence: GAP-02"))
        ids = set(validate.index(validate.read("sources.json"), "source_id")) | set(
            validate.index(validate.read("user-evidence.json"), "evidence_id"))
        validate.validate_gaps(gaps, totals, ids)
        dangling = copy.deepcopy(gaps)
        dangling["GAP-10"]["assessment_evidence"] = ["S-999"]
        with self.subTest(configuration="evidence names unknown record"):
            with self.assertRaisesRegex(ValueError, "unknown record: GAP-10/S-999"):
                validate.validate_gaps(dangling, totals, ids)
        lost_history = copy.deepcopy(gaps)
        lost_history["GAP-03"]["previous_assessments"] = [{"assessed_on": "2026-12-07", "status": "open"}]
        cases.append(("history without disposition", lost_history, totals, "incomplete assessment history: GAP-03"))
        for label, data, numbers, message in cases:
            with self.subTest(configuration=label):
                with self.assertRaisesRegex(ValueError, message):
                    validate.validate_gaps(data, numbers)

    def test_source_dates_and_refreshes(self):
        sources = validate.index(validate.read("sources.json"), "source_id")
        validate.validate_sources(sources)
        first = next(iter(sources))
        refresh = next(s for s, v in sources.items() if v.get("refreshes"))
        earlier = sources[refresh]["refreshes"][0]
        cases = [
            ("future retrieval", lambda d: d[first].update(retrieved_on="2999-01-01"), "outside audit window"),
            ("before the audit", lambda d: d[first].update(retrieved_on="2026-12-06"), "outside audit window"),
            ("malformed date", lambda d: d[first].update(retrieved_on="13.12.2026"), "bad date"),
            ("impossible date", lambda d: d[first].update(retrieved_on="2026-02-30"), "bad date"),
            ("unknown access", lambda d: d[first].update(access="summary"), "bad access"),
            ("refresh of missing ID", lambda d: d[refresh].update(refreshes=["S-000"]), "refresh of unknown source"),
            ("refresh of other URL", lambda d: d[earlier].update(url="https://example.org/other"), "refresh URL differs"),
            ("refresh not later", lambda d: d[refresh].update(retrieved_on=d[earlier]["retrieved_on"]), "not later than original"),
        ]
        for label, mutate, message in cases:
            with self.subTest(configuration=label):
                data = copy.deepcopy(sources)
                mutate(data)
                with self.assertRaisesRegex(ValueError, message):
                    validate.validate_sources(data)

    def test_evidence_metadata_rules(self):
        users = validate.index(validate.read("user-evidence.json"), "evidence_id")
        sources = validate.index(validate.read("sources.json"), "source_id")
        validate.validate_evidence_metadata(users, sources)
        failed = next(s for s, v in sources.items() if v["access"] == "access_failed")
        coded = next(u for u, v in users.items() if v["problem_ids"])
        uncoded = next(u for u, v in users.items() if not v["problem_ids"])
        cases = [
            ("cites failed access", lambda d: d[uncoded].update(source_id=failed), "cites failed access"),
            ("rating note dropped", lambda d: d[coded].pop("rating_note"), "date/rating note missing"),
            ("date note dropped", lambda d: d[uncoded].pop("publication_date_note"), "date/rating note missing"),
            ("guessed rating", lambda d: d[uncoded].update(rating=5), "rating without stated source"),
            ("invented date format", lambda d: d[uncoded].update(publication_date="Jun 26"), "bad date"),
            ("silent uncoded record", lambda d: d[uncoded].pop("problem_coding"), "needs problem_coding"),
        ]
        for label, mutate, message in cases:
            with self.subTest(configuration=label):
                data = copy.deepcopy(users)
                mutate(data)
                with self.assertRaisesRegex(ValueError, message):
                    validate.validate_evidence_metadata(data, sources)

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

    def readme(self):
        return (validate.ROOT / validate.TOTALS_FILE).read_text(encoding="utf-8")

    def register_totals(self):
        names = {a["name"] for a in validate.read("competitors.json") if a["relationship"] != "adjacent_purchase_data"}
        return validate.compute_totals(
            *(validate.index(validate.read(f), k) for f, k in [
                ("sources.json", "source_id"), ("competitors.json", "app_id"),
                ("user-evidence.json", "evidence_id"), ("user-problems.json", "problem_id"),
                ("competitive-excellence.json", "ce_id"), ("gaps.json", "gap_id")]),
            validate.read("benchmark-results.json"), names)

    def test_prose_totals_match_registers(self):
        validate.validate_prose_totals(self.readme(), self.register_totals())

    def test_prose_totals_drift_rejected(self):
        text, totals = self.readme(), self.register_totals()
        count = totals["sources"]
        row = f"| `sources` | {count} |"
        self.assertIn(row, text)
        start, end = validate.TOTALS_START, validate.TOTALS_END
        cases = [
            ("stale prose count", text.replace(row, f"| `sources` | {count + 1} |"), "prose total differs: sources"),
            ("row removed", text.replace(row + " Source records (S IDs), not independent studies |\n", ""),
             "rows differ: missing \\['sources'\\]"),
            ("unknown row", text.replace(row, "| `sightings` | 1 |\n" + row), "rows differ: .*extra \\['sightings'\\]"),
            ("repeated row", text.replace(row, row + " x |\n" + row), "row repeated: sources"),
            ("non-integer count", text.replace(row, f"| `sources` | about {count} |"), "not an integer: sources"),
            ("decimal count", text.replace(row, f"| `sources` | {count}.0 |"), "not an integer: sources"),
            ("non-ASCII digits", text.replace(row, "| `sources` | ٤٣ |"), "not an integer: sources"),
            ("missing start marker", text.replace(start, ""), "block missing"),
            ("repeated end marker", text.replace(end, end + "\n" + end), "block missing"),
            ("markers reversed", text.replace(start, "@@").replace(end, start).replace("@@", end), "block missing"),
        ]
        for label, altered, message in cases:
            with self.subTest(configuration=label):
                self.assertNotEqual(altered, text)
                with self.assertRaisesRegex(ValueError, message):
                    validate.validate_prose_totals(altered, totals)

    def test_register_change_without_prose_update_rejected(self):
        original_read = validate.read
        count = len(original_read("sources.json"))

        def altered_read(filename):
            data = original_read(filename)
            if filename == "sources.json":
                extra = copy.deepcopy(data[0])
                extra["source_id"] = "S-TEST-EXTRA"
                data.append(extra)
            return data

        with patch.object(validate, "read", side_effect=altered_read):
            with self.assertRaisesRegex(ValueError, f"prose total differs: sources states {count}, registers {count + 1}"):
                validate.main()

    def test_monetization_rules(self):
        sources = validate.index(validate.read("sources.json"), "source_id")
        apps = validate.index(validate.read("competitors.json"), "app_id")
        validate.validate_monetization(apps, sources)
        failed = next(s for s, v in sources.items() if v["access"] == "access_failed")

        def first_obs(d):
            return d["APP-01"]["monetization"]["price_observations"][0]

        def no_currency(d):
            first_obs(d).update(currency_code=None, currency_basis="")

        def failed_source(d):
            first_obs(d)["source_id"] = failed
            d["APP-01"]["monetization"]["source_ids"].append(failed)

        cases = [
            ("no storefront", lambda d: first_obs(d).pop("storefront"), "storefront or region missing"),
            ("no region", lambda d: first_obs(d).update(region=""), "storefront or region missing"),
            ("no currency and no basis", no_currency, "currency missing"),
            ("wrong storefront currency", lambda d: first_obs(d).update(currency_code="EUR"), "storefront currency differs"),
            ("unmapped storefront", lambda d: first_obs(d).update(region="CH"), "storefront currency differs"),
            ("date not the retrieval date", lambda d: first_obs(d).update(observed_on="2026-12-07"), "date differs"),
            ("failed access cited", failed_source, "not a page read"),
            ("source not listed", lambda d: d["APP-01"]["monetization"]["source_ids"].remove(first_obs(d)["source_id"]), "source not listed"),
            ("comma amount", lambda d: first_obs(d)["items"][0].update(amount="1,99"), "bad amount"),
            ("amount differs from display", lambda d: first_obs(d)["items"][0].update(amount="9.99"), "bad amount"),
            ("item without interval", lambda d: first_obs(d)["items"][0].update(interval=""), "item incomplete"),
            ("unknown price without reason", lambda d: d["APP-01"]["monetization"]["unknown_prices"][0].update(reason=""), "without reason"),
            ("no ads statement", lambda d: d["APP-01"]["monetization"].update(ads_in_free_tier="maybe"), "ads statement"),
            ("no price and no reason", lambda d: d["APP-12"]["monetization"].update(unknown_prices=[]), "no price record"),
            ("monetization removed", lambda d: d["APP-02"].pop("monetization"), "monetization missing: APP-02"),
        ]
        for label, mutate, message in cases:
            with self.subTest(configuration=label):
                data = copy.deepcopy(apps)
                mutate(data)
                with self.assertRaisesRegex(ValueError, message):
                    validate.validate_monetization(data, sources)

    def test_ce_disposition_rules(self):
        objectives = validate.index(validate.read("competitive-excellence.json"), "ce_id")
        ids = set(validate.index(validate.read("sources.json"), "source_id")) | set(
            validate.index(validate.read("user-evidence.json"), "evidence_id"))
        validate.validate_ce_dispositions(objectives, ids)
        merged = next(c for c, o in objectives.items() if o["mr07a_disposition"]["status"] == "merge")
        other_merged = next(c for c, o in objectives.items()
                            if o["mr07a_disposition"]["status"] == "merge" and c != merged)
        kept = next(c for c, o in objectives.items() if o["mr07a_disposition"]["status"] == "keep")
        cases = [
            ("missing disposition", lambda d: d[kept].pop("mr07a_disposition"), f"CE disposition missing: {kept}"),
            ("unknown status", lambda d: d[kept]["mr07a_disposition"].update(status="park"), "CE disposition missing"),
            ("no reasons", lambda d: d[kept]["mr07a_disposition"].update(reasons=""), "CE disposition missing"),
            ("bad date", lambda d: d[kept]["mr07a_disposition"].update(assessed_on="13.12.2026"), "bad date"),
            ("no evidence", lambda d: d[kept]["mr07a_disposition"].update(evidence_ids=[]), "without evidence"),
            ("unknown evidence", lambda d: d[kept]["mr07a_disposition"].update(evidence_ids=["UE-999"]), "broken references"),
            ("merge into itself", lambda d: d[merged]["mr07a_disposition"].update(merge_into=merged), "bad merge target"),
            ("merge chain", lambda d: d[merged]["mr07a_disposition"].update(merge_into=other_merged), "bad merge target"),
            ("merge into unknown", lambda d: d[merged]["mr07a_disposition"].update(merge_into="CE-99"), "bad merge target"),
            ("target on keep", lambda d: d[kept]["mr07a_disposition"].update(merge_into=merged), "merge target on unmerged"),
            ("keep without user evidence", lambda d: d[kept]["mr07a_disposition"].update(evidence_ids=["S-003"]), "needs user evidence"),
        ]
        for label, mutate, message in cases:
            with self.subTest(configuration=label):
                data = copy.deepcopy(objectives)
                mutate(data)
                with self.assertRaisesRegex(ValueError, message):
                    validate.validate_ce_dispositions(data, ids)

    def test_up_grading_rules(self):
        users = validate.index(validate.read("user-evidence.json"), "evidence_id")
        problems = validate.index(validate.read("user-problems.json"), "problem_id")
        ids = set(validate.index(validate.read("sources.json"), "source_id")) | set(users)
        validate.validate_up_grading(problems, users, ids)

        def g(d, pid="UP-01"):
            return d[pid]["mr02b_grading"]

        def freq(d, pid="UP-01"):
            return g(d, pid)["observed_frequency"]

        def move_to_counter(d):
            g(d)["counterevidence_ids"].append(g(d)["supporting_evidence_ids"].pop())

        weak = next(p for p, v in problems.items() if v["mr02b_grading"]["strength"] == "weak")
        cases = [
            ("missing grading", lambda d: d["UP-01"].pop("mr02b_grading"), "UP grading missing"),
            ("bad date", lambda d: g(d).update(assessed_on="13.12.2026"), "bad date"),
            ("unlinked supporting id", lambda d: g(d)["supporting_evidence_ids"].append("UE-088"), "partition"),
            ("linked id without role", lambda d: g(d)["supporting_evidence_ids"].pop(), "partition"),
            ("id in both roles", lambda d: g(d)["counterevidence_ids"].append(g(d)["supporting_evidence_ids"][0]), "partition"),
            ("duplicate id", lambda d: g(d)["supporting_evidence_ids"].append(g(d)["supporting_evidence_ids"][0]), "partition"),
            ("role moved, counts kept", move_to_counter, "frequency differs"),
            ("typed record count", lambda d: freq(d).update(supporting_records=40), "frequency differs"),
            ("typed region", lambda d: freq(d)["region_signals"].update(DE=5), "frequency differs"),
            ("typed date span", lambda d: freq(d).update(earliest_dated="2015-01-01"), "frequency differs"),
            ("prevalence caveat dropped", lambda d: freq(d).update(note="Counts in this sample."), "prevalence caveat"),
            ("strong rating", lambda d: g(d).update(strength="strong"), "bad UP strength"),
            ("weak cluster rated moderate", lambda d: g(d, weak).update(strength="moderate"), "exceeds its evidence"),
            ("none with support", lambda d: g(d).update(strength="none"), "exceeds its evidence"),
            ("bad impact", lambda d: g(d).update(impact="severe"), "bad UP impact"),
            ("empty reason", lambda d: g(d).update(strength_reason=""), "text missing"),
            ("no questions", lambda d: g(d).update(open_questions=[]), "open questions missing"),
            ("question for unknown target", lambda d: g(d)["open_questions"][0].update(**{"for": "MR-99"}), "open questions missing"),
            ("unknown record in text", lambda d: g(d).update(region="See UE-999."), "unknown record"),
        ]
        for label, mutate, message in cases:
            with self.subTest(configuration=label):
                data = copy.deepcopy(problems)
                mutate(data)
                with self.assertRaisesRegex(ValueError, message):
                    validate.validate_up_grading(data, users, ids)

    def test_region_signal(self):
        for location, expected in (
            ("GB storefront (apps.apple.com/gb); reviewer residence unknown", "UK"),
            ("UK forum; posters' residence not stated", "UK"),
            ("German-language forum; residence not stated", "DE"),
            ("GB URL; reviewer reports Germany", "unknown"),
            ("unknown", "unknown"),
        ):
            with self.subTest(location=location):
                self.assertEqual(validate.region_signal({"storefront_or_region": location}), expected)

    def test_up_strength_ceiling(self):
        base = {"supporting_records": 6, "distinct_apps_or_threads": 4, "store_reviews": 1, "community_discussions": 1,
                "region_signals": {"UK": 1, "DE": 1}}
        self.assertEqual(validate.up_strength_ceiling(base), "moderate")
        for label, change, expected in (
            ("five records", {"supporting_records": 5}, "limited"),
            ("three sources", {"distinct_apps_or_threads": 3}, "limited"),
            ("no discussion", {"community_discussions": 0}, "limited"),
            ("no store review", {"store_reviews": 0}, "limited"),
            ("no German signal", {"region_signals": {"UK": 6}}, "limited"),
            ("one source", {"supporting_records": 3, "distinct_apps_or_threads": 1}, "weak"),
            ("two records", {"supporting_records": 2, "distinct_apps_or_threads": 2}, "weak"),
            ("no records", {"supporting_records": 0, "distinct_apps_or_threads": 0}, "none"),
        ):
            with self.subTest(case=label):
                self.assertEqual(validate.up_strength_ceiling({**base, **change}), expected)

    def test_main_runs_monetization_and_ce_checks(self):
        original_read = validate.read
        for filename, mutate, message in (
            ("competitors.json", lambda rows: rows[1].pop("monetization"), "monetization missing"),
            ("competitive-excellence.json", lambda rows: rows[0].pop("mr07a_disposition"), "CE disposition missing"),
            ("user-problems.json", lambda rows: rows[0].pop("mr02b_grading"), "UP grading missing"),
        ):
            def altered_read(name, filename=filename, mutate=mutate):
                data = original_read(name)
                if name == filename:
                    mutate(data)
                return data

            with self.subTest(file=filename):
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
