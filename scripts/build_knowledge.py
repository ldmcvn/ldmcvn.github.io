#!/usr/bin/env python3
"""Combine knowledge_part1.json and knowledge_part2.json into data/knowledge.json and data/knowledge.js."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRATCH = Path(
    r"C:\Users\Giang\.gemini\antigravity\brain\b9d9789c-b2ff-4a75-b4c1-ca2c105cd19f\scratch"
)
OUT_JSON = ROOT / "data" / "knowledge.json"
OUT_JS = ROOT / "data" / "knowledge.js"


def main() -> None:
    part1 = json.loads((SCRATCH / "knowledge_part1.json").read_text(encoding="utf-8"))
    part2 = json.loads((SCRATCH / "knowledge_part2.json").read_text(encoding="utf-8"))
    topics = part1 + part2

    seen_ids = set()
    for t in topics:
        assert t["id"] not in seen_ids, f"Duplicate topic id: {t['id']}"
        seen_ids.add(t["id"])
        assert t.get("sections"), f"Empty sections in {t['id']}"
        for s in t["sections"]:
            assert s.get("heading") and s.get("bullets"), f"Invalid section in {t['id']}"

    payload = {
        "bookTitle": "Calisthenics For Dummies (2023)",
        "authors": "Mark Lauren & Joshua Clark",
        "topics": topics,
    }
    OUT_JSON.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    OUT_JS.write_text(
        "window.KNOWLEDGE_DATA = " + json.dumps(payload, ensure_ascii=False) + ";\n",
        encoding="utf-8",
    )
    total_sec = sum(len(t["sections"]) for t in topics)
    total_bul = sum(len(s["bullets"]) for t in topics for s in t["sections"])
    print(f"Built data/knowledge.json & data/knowledge.js: {len(topics)} topics, {total_sec} sections, {total_bul} bullets")


if __name__ == "__main__":
    main()
