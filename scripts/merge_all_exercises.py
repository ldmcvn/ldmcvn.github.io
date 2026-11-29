#!/usr/bin/env python3
"""Merge migrated 116 YOYG exercises + 79 CFD2023 exercises + YT shorts + 5 research shards
into unified data/exercises.json and data/exercises.js.
"""

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRATCH = Path(
    r"C:\Users\Giang\.gemini\antigravity\brain\b9d9789c-b2ff-4a75-b4c1-ca2c105cd19f\scratch"
)
OUT_JSON = ROOT / "data" / "exercises.json"
OUT_JS = ROOT / "data" / "exercises.js"

VALID_CATEGORIES = {"push", "pull", "legs", "core", "fullbody"}
VALID_MUSCLES = {
    "chest", "shoulders", "traps", "triceps", "biceps", "forearms",
    "lats", "abs", "obliques", "lower_back", "neck", "glutes",
    "quads", "hamstrings", "calves",
}
EMOJI_RE = re.compile("[\U0001F300-\U0001FAFF\u2600-\u27BF\u23E9-\u23FA\u2B05-\u2B55\uFE0F\u200D]")


def strip_emojis(text: str) -> str:
    return re.sub(r"\s+", " ", EMOJI_RE.sub("", text or "")).strip()


def main() -> None:
    yoyg_data = json.loads((SCRATCH / "yoyg_migrated_116.json").read_text(encoding="utf-8"))
    cfd_base = json.loads((SCRATCH / "cfd_extracted_79.json").read_text(encoding="utf-8"))
    yt_map = json.loads((SCRATCH / "cfd_youtube_refs.json").read_text(encoding="utf-8"))

    shard_meta: dict[str, dict] = {}
    new_articles: dict[str, dict] = {}
    for snum in range(1, 6):
        sm_path = SCRATCH / f"cfd_shard_{snum}.json"
        ar_path = SCRATCH / f"cfd_articles_{snum}.json"
        shard_meta.update(json.loads(sm_path.read_text(encoding="utf-8")))
        new_articles.update(json.loads(ar_path.read_text(encoding="utf-8")))

    merged_articles = dict(yoyg_data.get("resourceArticles", {}))
    merged_articles.update(new_articles)

    all_exercises = list(yoyg_data["exercises"])
    existing_ids = {ex["id"] for ex in all_exercises}

    for ex in cfd_base:
        eid = ex["id"]
        assert eid not in existing_ids, f"Duplicate ID: {eid}"
        existing_ids.add(eid)

        meta = shard_meta.get(eid)
        if meta:
            if meta.get("category") in VALID_CATEGORIES:
                ex["category"] = meta["category"]
            muscles = [m for m in meta.get("muscles", []) if m in VALID_MUSCLES]
            if muscles:
                ex["muscles"] = muscles
            if meta.get("muscleText"):
                ex["muscleText"] = meta["muscleText"]
            is_guessed = bool(meta.get("isGuessed", False))
            if is_guessed and "phỏng đoán" not in ex["muscleText"].lower():
                ex["muscleText"] = ex["muscleText"].rstrip() + " (phỏng đoán)"
            ex["isGuessed"] = is_guessed
            if meta.get("difficulty"):
                ex["difficulty"] = str(meta["difficulty"])
            if meta.get("difficultyNum") is not None:
                ex["difficultyNum"] = float(meta["difficultyNum"])
            if meta.get("unitType") in ("rep", "sec"):
                ex["unitType"] = meta["unitType"]
            if meta.get("kcalPerUnit") is not None:
                ex["kcalPerUnit"] = float(meta["kcalPerUnit"])

            ex["refs"] = {
                "youtube": yt_map.get(eid, []),
                "mistakes": meta.get("mistakes", []),
                "extraTips": meta.get("extraTips", []),
                "resources": meta.get("resources", []),
            }
        else:
            raise KeyError(f"Missing shard metadata for CFD exercise: {eid}")

        all_exercises.append(ex)

    # Clean emojis from scraped YouTube video titles/channels
    for ex in all_exercises:
        refs = ex.get("refs")
        if refs and isinstance(refs.get("youtube"), list):
            for yt in refs["youtube"]:
                yt["title"] = strip_emojis(yt.get("title", ""))
                yt["channel"] = strip_emojis(yt.get("channel", ""))

    # Full validation
    missing_imgs = []
    missing_articles = []
    guessed_count = 0
    yt_count = 0
    for ex in all_exercises:
        assert ex["category"] in VALID_CATEGORIES, f"Bad category on {ex['id']}: {ex['category']}"
        assert ex["muscles"] and all(m in VALID_MUSCLES for m in ex["muscles"]), f"Bad muscles on {ex['id']}: {ex['muscles']}"
        assert ex["description"].strip(), f"Empty description on {ex['id']}"
        for src in re.findall(r'<img\s+[^>]*src="([^"]+)"', ex["description"]):
            if not (ROOT / src).exists():
                missing_imgs.append((ex["id"], src))
        refs = ex.get("refs", {})
        if refs.get("youtube"):
            yt_count += 1
        for r in refs.get("resources", []):
            u = r.get("url")
            if u not in merged_articles:
                missing_articles.append((ex["id"], u))
        if ex.get("source") == "CFD2023" and ex.get("isGuessed"):
            guessed_count += 1

    assert not missing_imgs, f"Missing image files: {missing_imgs[:10]}"
    assert not missing_articles, f"Missing resourceArticles: {missing_articles[:10]}"

    payload = {
        "categories": yoyg_data["categories"],
        "muscles": yoyg_data["muscles"],
        "exercises": all_exercises,
        "resourceArticles": merged_articles,
    }
    OUT_JSON.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    OUT_JS.write_text(
        "window.EXERCISES_DATA = " + json.dumps(payload, ensure_ascii=False) + ";\n",
        encoding="utf-8",
    )
    print(
        f"Merged {len(all_exercises)} total exercises (YOYG=116, CFD={len(all_exercises)-116}, "
        f"CFD guessed={guessed_count}, with_YT={yt_count}/{len(all_exercises)}, articles={len(merged_articles)})"
    )


if __name__ == "__main__":
    main()
