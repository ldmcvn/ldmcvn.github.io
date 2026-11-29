#!/usr/bin/env python3
"""Fetch verified short YouTube single-exercise demo videos (<=100s) for all 79 new CFD2023 exercises."""

import json
import re
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

SCRATCH = Path(
    r"C:\Users\Giang\.gemini\antigravity\brain\b9d9789c-b2ff-4a75-b4c1-ca2c105cd19f\scratch"
)
IN_PATH = SCRATCH / "cfd_extracted_79.json"
OUT_PATH = SCRATCH / "cfd_youtube_refs.json"

STOPWORDS = {"with", "and", "the", "for", "your", "from", "into", "one", "two", "ups", "up", "in", "on", "of", "to"}


def parse_duration_sec(dur_str: str) -> int | None:
    if not dur_str:
        return None
    parts = [int(x) for x in re.findall(r"\d+", dur_str)]
    if len(parts) == 2:
        return parts[0] * 60 + parts[1]
    if len(parts) == 3:
        return parts[0] * 3600 + parts[1] * 60 + parts[2]
    return None


def tokens_from_name(name_en: str) -> list[str]:
    clean = re.sub(r"[^a-z0-9\s]", " ", name_en.lower())
    return [t for t in clean.split() if len(t) >= 3 and t not in STOPWORDS]


def search_yt(query: str) -> list[dict]:
    url = f"https://www.youtube.com/results?search_query={urllib.parse.quote(query)}"
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
            "Accept-Language": "en-US,en;q=0.9",
        },
    )
    html = urllib.request.urlopen(req, timeout=12).read().decode("utf-8", errors="ignore")
    m = re.search(r"var ytInitialData = (\{.*?\});</script>", html)
    if not m:
        return []
    data = json.loads(m.group(1))
    results = []

    def walk(obj):
        if isinstance(obj, dict):
            if "videoRenderer" in obj:
                v = obj["videoRenderer"]
                vid = v.get("videoId")
                title = "".join(r.get("text", "") for r in v.get("title", {}).get("runs", []))
                dur = v.get("lengthText", {}).get("simpleText", "")
                chan = "".join(r.get("text", "") for r in v.get("ownerText", {}).get("runs", []))
                if vid and len(vid) == 11:
                    results.append({"id": vid, "title": title, "duration": dur, "channel": chan})
            for val in obj.values():
                walk(val)
        elif isinstance(obj, list):
            for it in obj:
                walk(it)

    walk(data)
    return results


def score_candidate(cand: dict, clean_name: str, toks: list[str]) -> float:
    sec = parse_duration_sec(cand["duration"])
    if sec is None or sec < 4 or sec > 100:
        return -1.0
    tl = cand["title"].lower()
    cl = cand["channel"].lower()
    bad = [
        "official music", "lyric", "trailer", "movie", "song", "album", "remix",
        "podcast", "full workout", "20 minute", "10 minute", "follow along", "asmr",
    ]
    if any(b in tl for b in bad):
        return -1.0

    matched_toks = sum(1 for t in toks if t in tl or t.rstrip("s") in tl)
    if toks and matched_toks == 0:
        return -1.0

    score = matched_toks * 3.0
    if "mark lauren" in cl or "mark lauren" in tl:
        score += 5.5
    if 6 <= sec <= 55:
        score += 2.0
    if any(k in tl for k in ["exercise", "how to", "demo", "form", "bodyweight", "mobility", "stretch", "squat", "lunge", "push", "plank", "crunch"]):
        score += 1.0
    return score


def clean_search_name(name_en: str) -> str:
    # Strip parenthetical notes or prefixes if too specific
    s = re.sub(r"\([^)]*\)", "", name_en).strip()
    return s


def fetch_for_exercise(ex: dict) -> tuple[str, list[dict]]:
    name = clean_search_name(ex["nameEn"])
    short_core = name.split(":")[-1].strip() if ":" in name else name
    toks = tokens_from_name(name)
    short_toks = tokens_from_name(short_core)

    candidates = []
    seen_ids = set()

    queries = [
        f'"Mark Lauren" "{short_core}"',
        f'"{name.replace(":", "")}" exercise form',
        f'"{short_core}" calisthenics exercise demo',
        f'{short_core} mobility exercise short',
    ]
    for q in queries:
        try:
            hits = search_yt(q)
            for h in hits[:15]:
                if h["id"] not in seen_ids:
                    seen_ids.add(h["id"])
                    sc = score_candidate(h, name, toks if len(toks) <= 3 else short_toks)
                    if sc > 0:
                        candidates.append((sc, h))
            if len(candidates) >= 2 and candidates[0][0] >= 6.0:
                break
        except Exception:
            time.sleep(0.3)

    candidates.sort(key=lambda x: x[0], reverse=True)
    best = []
    for _, h in candidates[:2]:
        best.append(
            {
                "title": h["title"],
                "url": f"https://www.youtube.com/watch?v={h['id']}",
                "duration": h["duration"],
                "channel": h["channel"],
            }
        )
    return ex["id"], best


def main():
    ex_list = json.loads(IN_PATH.read_text(encoding="utf-8"))
    out = {}
    with ThreadPoolExecutor(max_workers=8) as pool:
        futs = [pool.submit(fetch_for_exercise, ex) for ex in ex_list]
        for f in as_completed(futs):
            eid, vids = f.result()
            out[eid] = vids
    OUT_PATH.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    with_vids = sum(1 for v in out.values() if v)
    print(f"Fetched short YouTube demos for {with_vids}/{len(ex_list)} CFD exercises -> {OUT_PATH}")
    missing = [k for k, v in out.items() if not v]
    if missing:
        print("Missing YT:", missing)


if __name__ == "__main__":
    main()
