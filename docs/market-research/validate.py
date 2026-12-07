"""Validate research structure, not source truth or device performance. Stdlib only."""

import hashlib
import json
import re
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

    for sid, source in sources.items():
        require(source["url"].startswith("https://"), f"non-HTTPS source: {sid}")
        require(source["access"] in {"page_read", "search_excerpt"}, f"bad access: {sid}")
        require(source["retrieved_on"] == "2026-12-07", f"audit date differs: {sid}")
        require(source["locator"] and source["summary"], f"missing extraction: {sid}")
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

    # Check only the new research Markdown documents; historical documents remain preserved.
    for name in ("README.md", "baseline-2026-12-07.md", "benchmark-protocol.md"):
        body = (ROOT / name).read_text(encoding="utf-8")
        for target in re.findall(r"\]\(([^)]+)\)", body):
            if target.startswith(("http:", "https:", "#")):
                continue
            target = target.split("#", 1)[0]
            require((ROOT / target).exists(), f"broken local link in {name}: {target}")

    reviews = [u for u in users.values() if u["source_class"] == "store_review"]
    core = [u for u in reviews if u["app_id"] != "ADJ-01"]
    community = [u for u in users.values() if u["source_class"] == "community_discussion"]
    summary = {
        "sources": len(sources),
        "page_reads": sum(s["access"] == "page_read" for s in sources.values()),
        "search_excerpts": sum(s["access"] == "search_excerpt" for s in sources.values()),
        "competitor_profiles": len(expected_names), "adjacent_profiles": len(apps) - len(expected_names),
        "competitor_reviews": len(core), "adjacent_reviews": len(reviews) - len(core),
        "community_discussions": len(community), "problem_clusters": len(problems),
        "ce_candidates": len(objectives), "gap_records": len(gaps), "benchmark_runs": len(results),
        "target_shortfall": {"competitor_reviews": 150 - len(core), "community_discussions": 30 - len(community)},
    }
    require((len(sources), len(core), len(community)) == (43, 15, 3), "update audit report for changed counts")
    print(json.dumps(summary, indent=2))
    print("Structural checks passed; no assertion of external truth or gate approval.")
    for path in sorted(ROOT.iterdir()):
        if path.is_file():
            print(hashlib.sha256(path.read_bytes()).hexdigest(), path.name)


if __name__ == "__main__":
    main()
