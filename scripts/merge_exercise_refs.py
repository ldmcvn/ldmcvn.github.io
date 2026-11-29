#!/usr/bin/env python3
"""Merge youtube_refs.json and 5 category subagent JSONs into data/exercise_refs.json and data/exercise_refs.js."""

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EX_PATH = ROOT / "data" / "exercises.json"
SCRATCH = Path(r"C:\Users\Giang\.gemini\antigravity\brain\b9d9789c-b2ff-4a75-b4c1-ca2c105cd19f\scratch")
OUT_JSON = ROOT / "data" / "exercise_refs.json"
OUT_JS = ROOT / "data" / "exercise_refs.js"

CATS = ["push", "pull", "legs", "core", "fullbody"]


def main():
    exercises = json.loads(EX_PATH.read_text(encoding="utf-8"))["exercises"]
    yt_map = json.loads((SCRATCH / "youtube_refs.json").read_text(encoding="utf-8"))

    cat_merged = {}
    for c in CATS:
        fp = SCRATCH / f"refs_{c}.json"
        if not fp.exists():
            raise FileNotFoundError(f"Missing subagent output: {fp}")
        data = json.loads(fp.read_text(encoding="utf-8"))
        cat_merged.update(data)

    final_refs = {}
    missing_ids = []
    yt_count = 0

    for ex in exercises:
        eid = ex["id"]
        sub = cat_merged.get(eid)
        if not sub:
            missing_ids.append(eid)
            sub = {"mistakes": [], "extraTips": [], "resources": []}

        vids = yt_map.get(eid, [])
        valid_vids = [v for v in vids if re.match(r"^https://www\.youtube\.com/watch\?v=[A-Za-z0-9_-]{11}$", v.get("url", ""))]
        if valid_vids:
            yt_count += 1

        final_refs[eid] = {
            "youtube": valid_vids,
            "mistakes": sub.get("mistakes", []),
            "extraTips": sub.get("extraTips", []),
            "resources": sub.get("resources", []),
        }

    OUT_JSON.write_text(json.dumps(final_refs, ensure_ascii=False, indent=2), encoding="utf-8")
    OUT_JS.write_text(
        "window.EXERCISE_REFS = " + json.dumps(final_refs, ensure_ascii=False) + ";\n",
        encoding="utf-8",
    )
    print(f"Merged refs for {len(final_refs)} exercises (YT short clips: {yt_count}/116, missing subagent IDs: {len(missing_ids)} {missing_ids})")


if __name__ == "__main__":
    main()
