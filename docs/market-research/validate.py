"""Validate research structure, not source truth or device performance. Stdlib only."""

import hashlib
import csv
import json
import re
from datetime import date
from decimal import Decimal
from pathlib import Path


ROOT = Path(__file__).resolve().parent


def read(name):
    return json.loads((ROOT / name).read_text(encoding="utf-8"))


def require(condition, message):
    if not condition:
        raise ValueError(message)


def index(rows, field):
    result = {row[field]: row for row in rows}
    require(len(rows) == len(result), f"duplicate {field}")
    return result


def refs(values, targets, context):
    require(all(value in targets for value in values), f"broken references: {context}")


def validate_relationships(users, problems, objectives):
    for uid, user in users.items():
        for pid in user["problem_ids"]:
            require(pid in problems and uid in problems[pid]["evidence_ids"],
                    f"nonreciprocal UE/UP: {uid}/{pid}")
    for pid, problem in problems.items():
        for uid in problem["evidence_ids"]:
            require(uid in users and pid in users[uid]["problem_ids"],
                    f"nonreciprocal UP/UE: {pid}/{uid}")
    for cid, objective in objectives.items():
        expected = {uid for pid in objective["problem_ids"] for uid in problems[pid]["evidence_ids"]}
        require(set(objective["supporting_evidence_ids"]) == expected,
                f"CE evidence crosswalk differs: {cid}")
    integrated = [o for o in objectives.values() if "UP-11" in o["problem_ids"]]
    require(integrated and all(o.get("integrated_workflow_outcome") for o in integrated),
            "UP-11 needs integrated workflow outcome")
    for pid in ("UP-02", "UP-07", "UP-14", "UP-15"):
        problem = problems[pid]
        require(problem.get("observed_user_signal") and problem.get("inferred_design_requirement")
                and problem["status"] == "adjacent_user_signal_and_inferred_requirement",
                f"observation/inference distinction missing: {pid}")


AUDIT_START = date(2026, 12, 7)
ACCESS = {"page_read", "search_excerpt", "access_failed"}
D1_REVIEWS, D1_DISCUSSIONS = 60, 12  # owner decision D1 (2026-12-12): floor that closes GAP-08


def parse_day(value, context):
    require(isinstance(value, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", value), f"bad date: {context}")
    try:
        return date.fromisoformat(value)
    except ValueError:
        raise ValueError(f"bad date: {context}") from None


def validate_sources(sources, today=None):
    """Dated, append-only source records: a refresh is a new ID pointing at the earlier one."""
    today = today or date.today()
    for sid, source in sources.items():
        require(source["url"].startswith("https://"), f"non-HTTPS source: {sid}")
        require(source["access"] in ACCESS, f"bad access: {sid}")
        retrieved = parse_day(source["retrieved_on"], sid)
        require(AUDIT_START <= retrieved <= today, f"retrieval date outside audit window: {sid}")
        require(source["locator"] and source["summary"], f"missing extraction: {sid}")
        for earlier in source.get("refreshes", []):
            require(earlier in sources, f"refresh of unknown source: {sid}/{earlier}")
            require(sources[earlier]["url"] == source["url"], f"refresh URL differs: {sid}/{earlier}")
            require(parse_day(sources[earlier]["retrieved_on"], earlier) < retrieved,
                    f"refresh not later than original: {sid}/{earlier}")


def validate_evidence_metadata(users, sources):
    """GAP-17 per record: dates and ratings are explained, never guessed; access failures are not evidence."""
    for uid, user in users.items():
        require(sources[user["source_id"]]["access"] != "access_failed", f"evidence cites failed access: {uid}")
        require(user.get("rating_note") and user.get("publication_date_note"), f"date/rating note missing: {uid}")
        require(user["rating"] is None or user.get("rating_source"), f"rating without stated source: {uid}")
        if user["publication_date"] is not None:
            parse_day(user["publication_date"], uid)
        require(user["problem_ids"] or user.get("problem_coding"), f"uncoded evidence needs problem_coding: {uid}")


def validate_gaps(gaps, totals=None, known_ids=None):
    allowed = {"open", "resolved_by_disposition", "superseded", "accepted_limitation", "closed_with_evidence"}
    for gid, gap in gaps.items():
        require(gap["status"] in allowed and gap.get("disposition"), f"gap disposition missing: {gid}")
        require(gap["status"] == {"duplicate": "resolved_by_disposition", "superseded": "superseded"}.get(
            gap["type"], gap["status"]), f"inconsistent gap type/status: {gid}")
        require(gap["status"] != "closed_with_evidence" or gap.get("assessment_evidence"),
                f"closed gap needs evidence: {gid}")
        if known_ids is not None:
            for entry in gap.get("assessment_evidence", []):
                for ref in re.findall(r"\b(?:S|UE)-\d{3}\b", entry):
                    require(ref in known_ids, f"gap evidence names unknown record: {gid}/{ref}")
        for old in gap.get("previous_assessments", []):
            require(old.get("assessed_on") and old.get("status") in allowed and old.get("disposition"),
                    f"incomplete assessment history: {gid}")
    sampling = gaps["GAP-08"]["status"]
    if sampling == "closed_with_evidence":
        require(totals is not None and totals["competitor_reviews"] >= D1_REVIEWS
                and totals["community_discussions"] >= D1_DISCUSSIONS, "sampling limit closed below the D1 floor")
    else:
        require(sampling == "accepted_limitation", "sampling limit must remain explicit")
    require(set(gaps) == {f"GAP-{i:02}" for i in range(1, 22)}, "preserve historical gap IDs/count")


MODEL_CLASSES = {"subscription_freemium", "ad_supported_paid_removal", "ad_supported_paid_tier", "voluntary_support",
                 "trial_then_subscription", "free_no_paid_offer_seen", "not_consumer_pricing"}
ADS_STATES = {"yes", "no", "unknown"}
STOREFRONT_CURRENCY = {"US": "USD", "GB": "GBP", "DE": "EUR", "FI": "EUR"}  # Apple App Store storefronts read so far


def validate_monetization(apps, sources):
    """MR-06A / GAP-09: every price names its page read, storefront, region, currency (or why not) and date."""
    for aid, app in apps.items():
        mon = app.get("monetization")
        require(isinstance(mon, dict), f"monetization missing: {aid}")
        parse_day(mon.get("assessed_on"), f"monetization {aid}")
        require(mon.get("model_class") in MODEL_CLASSES and mon.get("model"), f"monetization model missing: {aid}")
        require(mon.get("ads_in_free_tier") in ADS_STATES and mon.get("ads_basis"), f"ads statement missing: {aid}")
        refs(mon.get("source_ids", []), sources, f"monetization {aid}")
        require(mon.get("price_observations") or mon.get("unknown_prices"), f"no price record and no unknown reason: {aid}")
        for obs in mon.get("price_observations", []):
            sid = obs.get("source_id")
            ctx = f"price observation {aid}/{sid}"
            require(sid in sources and sources[sid]["access"] == "page_read", f"{ctx}: not a page read")
            require(sid in mon["source_ids"], f"{ctx}: source not listed")
            require(obs.get("storefront") and obs.get("region"), f"{ctx}: storefront or region missing")
            code = obs.get("currency_code")
            require(obs.get("currency_basis") and (code is None or re.fullmatch(r"[A-Z]{3}", str(code))),
                    f"{ctx}: currency missing")
            if obs["storefront"] == "Apple App Store":
                require(STOREFRONT_CURRENCY.get(obs["region"]) == code, f"{ctx}: storefront currency differs")
            require(obs.get("observed_on") == sources[sid]["retrieved_on"], f"{ctx}: date differs from retrieval")
            require(obs.get("items"), f"{ctx}: no items")
            for item in obs["items"]:
                require(item.get("label") and item.get("displayed") and item.get("interval"), f"{ctx}: item incomplete")
                amount = item.get("amount")
                require(isinstance(amount, str) and re.fullmatch(r"[0-9]+\.[0-9]{2}", amount)
                        and re.sub(r"[^0-9]", "", item["displayed"]) == amount.replace(".", ""), f"{ctx}: bad amount")
        for entry in mon.get("unknown_prices", []):
            require(entry.get("storefront") and entry.get("region") and entry.get("reason"),
                    f"unknown price without reason: {aid}")


CE_STATUSES = {"keep", "merge", "drop", "needs_evidence"}


def validate_ce_dispositions(objectives, known_ids):
    """MR-07A: each CE has a dated keep/merge/drop/needs_evidence status with reasons and existing evidence IDs."""
    for cid, objective in objectives.items():
        disp = objective.get("mr07a_disposition")
        require(isinstance(disp, dict) and disp.get("status") in CE_STATUSES and disp.get("reasons"),
                f"CE disposition missing: {cid}")
        parse_day(disp.get("assessed_on"), f"CE disposition {cid}")
        require(disp.get("evidence_ids"), f"CE disposition without evidence: {cid}")
        refs(disp["evidence_ids"], known_ids, f"CE disposition {cid}")
        require(disp["status"] != "keep" or any(e.startswith("UE-") for e in disp["evidence_ids"]),
                f"kept CE needs user evidence: {cid}")
        target = disp.get("merge_into")
        if disp["status"] == "merge":
            target_status = objectives.get(target, {}).get("mr07a_disposition", {}).get("status")
            require(target != cid and target_status not in (None, "merge", "drop"), f"bad merge target: {cid}")
        else:
            require(target is None, f"merge target on unmerged CE: {cid}")


UP_STRENGTHS = ("none", "weak", "limited", "moderate")  # "strong" needs evidence beyond this convenience corpus
UP_IMPACTS = {"low", "medium", "high"}
UP_QUESTION_TARGETS = {"MR-05", "BR-01"}
REGION_PREFIXES = (("US", "US"), ("GB", "UK"), ("UK forum", "UK"), ("DE", "DE"), ("German-language", "DE"), ("FI", "FI"))


def region_signal(user):
    """Storefront or forum location of a UE record (not the author's residence); a conflicting reported location is unknown."""
    location = user["storefront_or_region"]
    if "reviewer reports" in location:
        return "unknown"
    return next((r for prefix, r in REGION_PREFIXES if location.startswith(prefix)), "unknown")


def up_frequency(sup_users, counter_count):
    regions = {}
    for user in sup_users:
        regions[region_signal(user)] = regions.get(region_signal(user), 0) + 1
    dated = sorted(u["publication_date"] for u in sup_users if u["publication_date"])
    return {
        "supporting_records": len(sup_users),
        "distinct_apps_or_threads": len({u["app_id"] or u["source_id"] for u in sup_users}),
        "store_reviews": sum(u["source_class"] == "store_review" for u in sup_users),
        "community_discussions": sum(u["source_class"] == "community_discussion" for u in sup_users),
        "counter_records": counter_count,
        "region_signals": dict(sorted(regions.items())),
        "earliest_dated": dated[0] if dated else None,
        "latest_dated": dated[-1] if dated else None,
        "undated": sum(1 for u in sup_users if not u["publication_date"]),
    }


def up_strength_ceiling(freq):
    """Highest strength the counts allow; a rating may be lower, never higher."""
    s, d = freq["supporting_records"], freq["distinct_apps_or_threads"]
    if s == 0:
        return "none"
    if (s >= 6 and d >= 4 and freq["community_discussions"] >= 1 and freq["store_reviews"] >= 1
            and {"UK", "DE"} <= set(freq["region_signals"])):
        return "moderate"
    return "limited" if s >= 3 and d >= 2 else "weak"


def validate_up_grading(problems, users, known_ids):
    """MR-02B: each UP has a dated grading whose counts are recomputed from its links, never typed."""
    for pid, problem in problems.items():
        grading = problem.get("mr02b_grading")
        require(isinstance(grading, dict), f"UP grading missing: {pid}")
        parse_day(grading.get("assessed_on"), f"UP grading {pid}")
        sup, ctr = grading.get("supporting_evidence_ids", []), grading.get("counterevidence_ids", [])
        require(len(set(sup)) == len(sup) and len(set(ctr)) == len(ctr) and not set(sup) & set(ctr)
                and set(sup) | set(ctr) == set(problem["evidence_ids"]),
                f"UP grading roles must partition evidence_ids: {pid}")
        freq = dict(grading.get("observed_frequency", {}))
        require("not prevalence" in freq.pop("note", ""), f"UP frequency needs the prevalence caveat: {pid}")
        require(freq == up_frequency([users[e] for e in sup], len(ctr)), f"UP frequency differs from links: {pid}")
        strength = grading.get("strength")
        require(strength in UP_STRENGTHS, f"bad UP strength: {pid}")
        ceiling = up_strength_ceiling(freq)
        require(UP_STRENGTHS.index(strength) <= UP_STRENGTHS.index(ceiling) and (strength == "none") == (ceiling == "none"),
                f"UP strength exceeds its evidence: {pid} {strength} > {ceiling}")
        require(grading.get("impact") in UP_IMPACTS, f"bad UP impact: {pid}")
        texts = [grading.get(k) for k in ("strength_reason", "impact_reason", "competing_solutions", "counterevidence",
                                          "region", "pantryflow_opportunity_hypothesis")]
        require(all(texts), f"UP grading text missing: {pid}")
        questions = grading.get("open_questions") or []
        require(questions and all(q.get("for") in UP_QUESTION_TARGETS and q.get("question") for q in questions),
                f"UP open questions missing: {pid}")
        for ref in re.findall(r"\b(?:S|UE)-\d{3}\b", " ".join(texts)):
            require(ref in known_ids, f"UP grading names unknown record: {pid}/{ref}")


TOTALS_FILE = "README.md"
TOTALS_START = "<!-- register-totals:start -->"
TOTALS_END = "<!-- register-totals:end -->"
GAP_STATUSES = ("open", "resolved_by_disposition", "superseded", "accepted_limitation", "closed_with_evidence")
REVIEW_TARGET, DISCUSSION_TARGET = 150, 30


def compute_totals(sources, apps, users, problems, objectives, gaps, results, competitor_names):
    """Totals derived from the registers; the README table must state exactly these."""
    adjacent = {aid for aid, app in apps.items() if app["relationship"] == "adjacent_purchase_data"}
    reviews = [u for u in users.values() if u["source_class"] == "store_review"]
    core = [u for u in reviews if u["app_id"] not in adjacent]
    community = [u for u in users.values() if u["source_class"] == "community_discussion"]
    totals = {
        "sources": len(sources),
        "page_reads": sum(s["access"] == "page_read" for s in sources.values()),
        "search_excerpts": sum(s["access"] == "search_excerpt" for s in sources.values()),
        "access_failures": sum(s["access"] == "access_failed" for s in sources.values()),
        "competitor_profiles": len(competitor_names),
        "adjacent_profiles": len(apps) - len(competitor_names),
        "competitor_reviews": len(core),
        "adjacent_reviews": len(reviews) - len(core),
        "community_discussions": len(community),
        "problem_clusters": len(problems),
        "ce_candidates": len(objectives),
        "gap_records": len(gaps),
    }
    for status in GAP_STATUSES:
        totals[f"gaps_{status}"] = sum(g["status"] == status for g in gaps.values())
    totals["benchmark_runs"] = len(results)
    totals["review_target_remaining"] = max(0, REVIEW_TARGET - len(core))
    totals["discussion_target_remaining"] = max(0, DISCUSSION_TARGET - len(community))
    return totals


def validate_prose_totals(markdown, totals):
    """Compare the README totals table with the register-derived totals, row by row."""
    require(markdown.count(TOTALS_START) == 1 and markdown.count(TOTALS_END) == 1,
            "prose totals block missing or repeated")
    start, end = markdown.index(TOTALS_START), markdown.index(TOTALS_END)
    require(start < end, "prose totals block missing or repeated")
    stated = {}
    for line in markdown[start + len(TOTALS_START):end].splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if not line.strip().startswith("|") or not cells[0].startswith("`"):
            continue  # header, separator or blank line
        require(len(cells) >= 2, f"prose totals row malformed: {line.strip()}")
        key = cells[0].strip("`")
        require(key not in stated, f"prose totals row repeated: {key}")
        require(re.fullmatch(r"[0-9]+", cells[1]), f"prose total not an integer: {key}")
        stated[key] = int(cells[1])
    missing, extra = sorted(set(totals) - set(stated)), sorted(set(stated) - set(totals))
    require(not missing and not extra, f"prose totals rows differ: missing {missing}, extra {extra}")
    for key, value in totals.items():
        require(stated[key] == value, f"prose total differs: {key} states {stated[key]}, registers {value}")


def validate_benchmark(data):
    """Check state-change oracles, disjoint arms and complete synthetic fixtures."""
    items = index(data["items"], "item_id")
    ids = set(items)
    require(data["version"] == 2, "expected R1 dataset v2")
    for item in items.values():
        require(item["quantity"] > 0 and item["unit"], "nonpositive/missing item amount")
        require(item["stock_card"] in {"low", "out", "in_stock", "unknown"}, "invalid stock state")
        require((item["stock_card_age_days"] is None) == (item["stock_card"] == "unknown"),
                "known/unknown observation age mismatch")
    repeat = data["repeat_preparation"]
    target = repeat["target_ids"]
    require(len(target) == len(set(target)) == 6 and set(target) <= ids,
            "B03 needs six distinct known targets")
    require(target == data["repeated_target"] == repeat["end_open_ids"], "B03 arm target mismatch")
    require(repeat["manual_control_history"] == repeat["start_open_ids"] == repeat["start_pantry_ids"] == [],
            "B03 clean control/start required")
    history = index(data["history"], "trip_id")
    require(repeat["reuse_history_trip_ids"] == list(history), "B03 history order mismatch")
    require(set(repeat["retained_completed_ids"]) == {i for h in history.values() for i in h["item_ids"]},
            "B03 retained history mismatch")
    require(repeat["control_order"] == ["manual", "reuse"]
            and repeat["next_block_order"] == ["reuse", "manual"], "B03 counterbalance missing")

    diag = data["recommendation_diagnostic"]
    require(diag["history"] == diag["open_list_ids"] == [], "B04 cold-start contamination")
    obs = index(diag["observations"], "item_id")
    require(set(obs) == ids, "B04 observation coverage differs")
    for iid, row in obs.items():
        require(set(row) == {"item_id", "state", "age_days"}, "B04 visible packet leaks scoring truth")
        require((row["state"], row["age_days"]) == (items[iid]["stock_card"], items[iid]["stock_card_age_days"]),
                f"B04 observation mismatch: {iid}")
    fresh = {i for i, o in obs.items() if o["age_days"] is not None
             and o["age_days"] <= diag["fresh_max_age_days"] and o["state"] != "unknown"}
    require(diag["fresh_max_age_days"] == 1 and len(fresh) == 5, "B04 freshness contract differs")
    require(set(diag["scorable_ids"]) == fresh, "B04 unidentifiable case scored")
    require(set(diag["expected_positive_ids"]) == {i for i in fresh if obs[i]["state"] in {"low", "out"}},
            "B04 labels not derived from visible observations")
    require(set(diag["unscorable_ids"]) == ids - fresh, "B04 unscorable partition differs")
    for key in ("scorable_ids", "expected_positive_ids", "unscorable_ids", "manual_target_ids"):
        require(len(diag[key]) == len(set(diag[key])), f"B04 duplicate scoring IDs: {key}")
    require(diag["manual_target_ids"] == data["incomplete_stock"]["ground_truth_needs"],
            "B04 manual need card differs")
    require(diag["invocations"] == 1 and diag["observation_window_seconds"] == 60,
            "B04 observation window differs")

    multi = data["multi_store"]
    stores = index(data["stores"], "store_id")
    for key in ("original_aisle_orders", "changed_aisle_orders"):
        require(set(multi[key]) == set(stores), "B05 store coverage differs")
        for sid, order in multi[key].items():
            categories = {i["category"] for i in items.values() if i["store_id"] == sid}
            require(len(order) == len(set(order)) and set(order) == categories,
                    f"B05 incomplete aisle order: {key}/{sid}")
    for sid, store in stores.items():
        require(multi["original_aisle_orders"][sid] == store["aisle_order"], "B05 original order differs")
        require(multi["changed_aisle_orders"][sid] != store["aisle_order"], "B05 changed order is unchanged")
    trips = multi["trip_sequence"]
    require([t["store_id"] for t in trips] == ["A", "B"], "B05 trip sequence differs")
    purchased = []
    for trip in trips:
        require(set(trip["purchased_ids"]) == {i for i in ids if items[i]["store_id"] == trip["store_id"]},
                "B05 purchased store subset differs")
        purchased.extend(trip["purchased_ids"])
        require(set(trip["expected_completed_ids"]) == set(purchased)
                and set(trip["expected_open_ids"]) == ids - set(purchased),
                "B05 intermediate state oracle differs")
    require(len(purchased) == len(set(purchased)) == len(ids), "B05 duplicate/missing purchase")
    require(multi["changed_order_routes_per_store"] == 3, "B05 adaptation window differs")

    correction = data["correction_fixture"]
    entries = index(correction["entries"], "entry_id")
    fields = {"name", "quantity", "unit", "store_id", "category", "note"}
    require(set(correction["restore_fields"]) == fields, "B06 recovery fields incomplete")
    require(set(entries) == set(correction["end_entry_ids"]) and len(entries) == 4,
            "B06 four-entry baseline/end mismatch")
    for entry in entries.values():
        require(all(entry.get(f) not in (None, "") for f in fields), "B06 populated fixture incomplete")
        require(entry["store_id"] in stores, "B06 unknown store")
    require(correction["restore_entry_id"] in entries, "B06 missing restore target")
    require(data["corrections"] == [
        {"operation": "delete_restore", "entry_id": correction["restore_entry_id"]},
        {"operation": "wrong_quantity_then_correct", "entry_id": correction["quantity_edit"]["entry_id"]},
        {"operation": "wrong_variant_then_correct", "entry_id": correction["variant_edit"]["entry_id"]},
    ], "B06 correction sequence differs")
    for key, field in (("quantity_edit", "quantity"), ("variant_edit", "name")):
        edit = correction[key]
        require(edit["initial"] == edit["target"] == entries[edit["entry_id"]][field]
                and edit["wrong"] != edit["target"], f"B06 nontrivial correction required: {key}")
    variant = correction["variant_edit"]
    require(variant["preserve_other_entry_id"] != variant["entry_id"]
            and entries[variant["preserve_other_entry_id"]]["name"] == variant["wrong"],
            "B06 missing separate wrong-variant entry")

    network = data["network_recovery"]
    edit = network["offline_edit"]
    require(edit["initial"] == items[edit["item_id"]][edit["field"]], "B07 initial state mismatch")
    require(edit["initial"] != edit["target"], "B07 no-op mutation")
    require(network["online_final_expected"]["quantity"] == {"item_id": edit["item_id"], "value": edit["target"]},
            "B07 edit oracle differs from target")
    refs([network["offline_check"], edit["item_id"], network["offline_delete"]], items, "B07 operations")
    require(len({network["offline_check"], edit["item_id"], network["offline_delete"]}) == 3,
            "B07 mutations must target distinct baseline entries")
    require(set(network["initial_open_ids"]) == ids and network["offline_add"]["item_id"] not in ids,
            "B07 baseline/add identity differs")
    require(network["online_final_expected"]["present_once"] == network["offline_add"]["item_id"]
            and network["online_final_expected"]["checked"] == network["offline_check"]
            and network["online_final_expected"]["absent"] == network["offline_delete"], "B07 operation oracle mismatch")
    require(network["checkpoints"] == ["offline_immediate", "offline_relaunch",
            "online_reconnected_60_seconds", "online_second_restart"], "B07 persistence checkpoints incomplete")
    require(set(network["operation_outcomes"]) == {"persisted_queued", "rejected_truthfully", "pending",
            "lost_acknowledged", "duplicated", "not_run"}, "B07 operation classifications incomplete")


def main():
    sources = index(read("sources.json"), "source_id")
    apps = index(read("competitors.json"), "app_id")
    users = index(read("user-evidence.json"), "evidence_id")
    problems = index(read("user-problems.json"), "problem_id")
    objectives = index(read("competitive-excellence.json"), "ce_id")
    gaps = index(read("gaps.json"), "gap_id")
    data = read("benchmark-dataset.json")
    results = read("benchmark-results.json")

    expected_names = {
        "Pantrist", "pon", "Listonic", "KitchenPal", "Pantry Check", "Bring!",
        "AnyList", "NoWaste", "Out of Milk", "OurGroceries", "Fango",
        "Running Low", "SeePantry", "Google Keep", "Apple Reminders",
    }
    require({a["name"] for a in apps.values() if a["relationship"] != "adjacent_purchase_data"}
            == expected_names, "requested application coverage differs")
    require(set(objectives) == {f"CE-{i:02}" for i in range(1, 21)}, "CE IDs differ")
    require(len(problems) == 15, "initial UP baseline should have 15 provisional clusters")

    validate_sources(sources)
    for aid, app in apps.items():
        refs(app["source_ids"], sources, aid)
        for field in ("developer", "identifiers", "platforms", "free_paid_boundary",
                      "pricing", "release_evidence", "data_requirements",
                      "privacy_characteristics", "user_strengths", "user_weaknesses", "limitations"):
            require(field in app, f"missing {field}: {aid}")
        require(app["measured_performance"] == "not_run", f"unexpected measurement: {aid}")
    user_fields = {
        "source_url", "publication_date", "retrieved_on", "platform", "storefront_or_region",
        "rating", "observation", "problem_ids", "reported_consequences", "workarounds",
        "counterevidence", "developer_response", "confidence", "duplication", "historical_relevance",
    }
    for uid, user in users.items():
        require(user_fields <= user.keys(), f"missing evidence metadata: {uid}")
        require(user["source_id"] in sources, f"missing source: {uid}")
        require(user["source_url"] == sources[user["source_id"]]["url"], f"URL mismatch: {uid}")
        require(user["app_id"] is None or user["app_id"] in apps, f"unknown application: {uid}")
        refs(user["problem_ids"], problems, uid)
    validate_evidence_metadata(users, sources)
    for pid, problem in problems.items():
        refs(problem["evidence_ids"], users, pid)
        refs(problem["source_ids"], sources, pid)
        require(problem["counterevidence"], f"missing qualification: {pid}")
    for cid, objective in objectives.items():
        refs(objective["problem_ids"], problems, cid)
        refs(objective["supporting_evidence_ids"], users, cid)
        require(objective["competitor_reference"]["source_id"] in sources, f"missing comparator: {cid}")
        for field in ("underlying_user_problem", "contradictory_or_limiting_evidence", "opportunity",
                      "proposed_comparative_metric", "technical_dependencies",
                      "commercial_relevance_hypothesis", "validation_status"):
            require(objective[field], f"missing {field}: {cid}")

    validate_relationships(users, problems, objectives)
    validate_up_grading(problems, users, set(sources) | set(users))
    validate_monetization(apps, sources)
    validate_ce_dispositions(objectives, set(sources) | set(users))
    totals = compute_totals(sources, apps, users, problems, objectives, gaps, results, expected_names)
    validate_gaps(gaps, totals, set(sources) | set(users))
    validate_benchmark(data)

    items = index(data["items"], "item_id")
    require(data["synthetic"] and len(items) == 15, "dataset must contain 15 synthetic items")
    groups = data["incomplete_stock"]
    partitions = [set(groups[k]) for k in ("fresh_known", "stale", "untracked")]
    require([len(p) for p in partitions] == [5, 3, 7], "partial stock sizes differ")
    require(set.union(*partitions) == set(items), "partial stock coverage differs")
    require(sum(len(p) for p in partitions) == len(set.union(*partitions)), "stock partitions overlap")
    require(set(groups["ground_truth_needs"]) == {i for i, v in items.items() if v["replenishment_needed"]},
            "ground-truth need mismatch")
    require(len(groups["ground_truth_needs"]) == 8, "expected eight synthetic replenishment needs")
    refs(data["repeated_target"], items, "repeat target")
    for trip in data["history"]:
        refs(trip["item_ids"], items, trip["trip_id"])
    for currency in ("eur", "gbp"):
        known = [Decimal(str(i[f"price_{currency}"])) for i in items.values() if i[f"price_{currency}"] is not None]
        require(len(known) == 8, "expected eight known prices")
        require(sum(known) == Decimal(str(data["financial_extension"][f"{currency}_known_subtotal"])),
                f"subtotal differs: {currency}")
    require(results == [], "initial audit has no executed benchmark results; update report if adding runs")
    require(list(csv.DictReader((ROOT / "r-geo-001/results.csv").read_text(encoding="utf-8").splitlines())) == [],
            "R1 cannot add participant results")

    # Include the dated assessments and preserved study-kit navigation.
    for path in ROOT.rglob("*.md"):
        body = path.read_text(encoding="utf-8")
        for target in re.findall(r"\]\((<[^>]+>|[^)]+)\)", body):
            target = target.strip("<>")
            if target.startswith(("http:", "https:", "#")):
                continue
            target = target.split("#", 1)[0]
            require((path.parent / target).exists(), f"broken local link in {path.name}: {target}")

    validate_prose_totals((ROOT / TOTALS_FILE).read_text(encoding="utf-8"), totals)
    print(json.dumps(totals, indent=2))
    print("Structural checks passed; no assertion of external truth or gate approval.")
    for path in sorted(ROOT.iterdir()):
        if path.is_file():
            print(hashlib.sha256(path.read_bytes()).hexdigest(), path.name)


if __name__ == "__main__":
    main()
