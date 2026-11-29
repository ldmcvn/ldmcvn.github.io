#!/usr/bin/env python3
"""Merge crawled_shard_1..6.json into data/resource_articles.json and data/resource_articles.js."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REFS_PATH = ROOT / "data" / "exercise_refs.json"
SCRATCH = Path(r"C:\Users\Giang\.gemini\antigravity\brain\b9d9789c-b2ff-4a75-b4c1-ca2c105cd19f\scratch")
OUT_JSON = ROOT / "data" / "resource_articles.json"
OUT_JS = ROOT / "data" / "resource_articles.js"


def main():
    refs = json.loads(REFS_PATH.read_text(encoding="utf-8"))
    expected_urls = set()
    for r in refs.values():
        for res in r.get("resources", []):
            expected_urls.add(res["url"])

    merged = {}
    for k in range(1, 7):
        fp = SCRATCH / f"crawled_shard_{k}.json"
        if not fp.exists():
            raise FileNotFoundError(f"Missing crawled shard: {fp}")
        data = json.loads(fp.read_text(encoding="utf-8"))
        for url, val in data.items():
            summary = [str(x).strip() for x in val.get("summary", []) if str(x).strip()]
            full_tr = str(val.get("fullTranslation", "")).strip()
            merged[url] = {"summary": summary, "fullTranslation": full_tr}

    missing = sorted(expected_urls - set(merged.keys()))
    short_full = [u for u in expected_urls if u in merged and len(merged[u]["fullTranslation"]) < 150]
    empty_sum = [u for u in expected_urls if u in merged and not merged[u]["summary"]]

    OUT_JSON.write_text(json.dumps(merged, ensure_ascii=False, indent=2), encoding="utf-8")
    OUT_JS.write_text(
        "window.RESOURCE_ARTICLES = " + json.dumps(merged, ensure_ascii=False) + ";\n",
        encoding="utf-8",
    )
    print(f"Merged {len(merged)}/{len(expected_urls)} resource articles.")
    print(f"Missing: {len(missing)}, Short fullTranslation (<150 chars): {len(short_full)}, Empty summary: {len(empty_sum)}")
    if missing:
        print("Missing URLs:", missing[:5])


if __name__ == "__main__":
    main()
