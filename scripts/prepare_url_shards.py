#!/usr/bin/env python3
"""Shard all 111 unique resource URLs into 6 batches and directly fetch non-Reddit article text."""

import html
import json
import re
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REFS_PATH = ROOT / "data" / "exercise_refs.json"
SCRATCH = Path(r"C:\Users\Giang\.gemini\antigravity\brain\b9d9789c-b2ff-4a75-b4c1-ca2c105cd19f\scratch")


def html_to_text(raw_html: str) -> str:
    # Strip script/style/nav/footer blocks
    cleaned = re.sub(r"<(script|style|noscript|svg|header|footer|nav)[^>]*>.*?</\1>", " ", raw_html, flags=re.S | re.I)
    # Extract main or article if present
    m_main = re.search(r"<article[^>]*>(.*?)</article>", cleaned, flags=re.S | re.I)
    if not m_main:
        m_main = re.search(r"<main[^>]*>(.*?)</main>", cleaned, flags=re.S | re.I)
    if m_main:
        cleaned = m_main.group(1)
    cleaned = re.sub(r"</(p|div|h1|h2|h3|h4|li|tr|section)>", "\n", cleaned, flags=re.I)
    cleaned = re.sub(r"<br\s*/?>", "\n", cleaned, flags=re.I)
    text = re.sub(r"<[^>]+>", " ", cleaned)
    text = html.unescape(text)
    lines = [re.sub(r"\s+", " ", ln).strip() for ln in text.splitlines()]
    lines = [ln for ln in lines if len(ln) > 2]
    return "\n".join(lines)[:25000]


def main():
    SCRATCH.mkdir(parents=True, exist_ok=True)
    refs = json.loads(REFS_PATH.read_text(encoding="utf-8"))
    uniq = {}
    for eid, r in refs.items():
        for res in r.get("resources", []):
            u = res["url"]
            if u not in uniq:
                uniq[u] = {"url": u, "title": res["title"], "exercises": []}
            if eid not in uniq[u]["exercises"]:
                uniq[u]["exercises"].append(eid)

    items = list(uniq.values())
    print(f"Total unique URLs: {len(items)}")

    # Fetch direct non-Reddit HTML articles
    raw_articles = {}
    for it in items:
        u = it["url"]
        if "reddit.com" in u:
            continue
        try:
            req = urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"})
            with urllib.request.urlopen(req, timeout=15) as resp:
                raw_html = resp.read().decode("utf-8", errors="ignore")
            txt = html_to_text(raw_html)
            raw_articles[u] = txt
            print(f"Fetched {len(txt)} chars from {u}")
        except Exception as e:
            print(f"Failed direct fetch {u}: {e}")

    (SCRATCH / "raw_articles.json").write_text(json.dumps(raw_articles, ensure_ascii=False, indent=2), encoding="utf-8")

    # Split into 6 shards
    n_shards = 6
    shards = [[] for _ in range(n_shards)]
    for i, it in enumerate(items):
        shards[i % n_shards].append(it)

    for k, sh in enumerate(shards, 1):
        out_fp = SCRATCH / f"url_shard_{k}.json"
        out_fp.write_text(json.dumps(sh, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"Wrote shard {k}: {len(sh)} URLs -> {out_fp.name}")


if __name__ == "__main__":
    main()
