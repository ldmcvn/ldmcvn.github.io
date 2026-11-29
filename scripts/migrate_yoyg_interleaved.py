#!/usr/bin/env python3
"""Migrate existing 116 YOYG exercises so description interleaves text and <img src="..."> tags."""

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import extract_exercises as ee  # noqa: E402

SCRATCH = Path(
    r"C:\Users\Giang\.gemini\antigravity\brain\b9d9789c-b2ff-4a75-b4c1-ca2c105cd19f\scratch"
)
EX_JSON = ROOT / "data" / "exercises.json"
OUT_PATH = SCRATCH / "yoyg_migrated_116.json"


def build_interleaved_yoyg_descriptions() -> dict[str, str]:
    lines = ee.MD_PATH.read_text(encoding="utf-8").splitlines()
    body_lines = lines[1140:3053]

    raw_sections: list[dict] = []
    current: dict | None = None

    def flush_current() -> None:
        nonlocal current
        if current is not None:
            raw_sections.append(current)
            current = None

    for line in body_lines:
        s = line.strip()
        if s.startswith("# "):
            flush_current()
            continue
        if s.startswith("## ") or s.startswith("### "):
            title = s.lstrip("#").strip()
            if "PHẦN THƯỞNG THÊM" in title or "All Around Butt Kickers" in title or title in ee.NON_EXERCISE_TITLES:
                flush_current()
                continue
            flush_current()
            current = {"raw_title": title, "lines": []}
            continue
        if current is not None:
            current["lines"].append(line)

    flush_current()

    result: dict[str, str] = {}
    for sec in raw_sections:
        name_en, _, _ = ee.parse_heading(sec["raw_title"])
        ex_id = ee.slugify(name_en)
        content_lines = ee.strip_hooya_blocks(sec["lines"])

        consumed_muscle_idx = -1
        for idx, ln in enumerate(content_lines[:6]):
            st = ln.strip()
            if not st:
                continue
            if re.match(r"^\*(.+?)\s*\((\d(?:\s*-\s*\d)?)\)\*$", st) or (
                st.startswith("*") and st.endswith("*") and re.search(r"\(\d(?:\s*-\s*\d)?\)\*$", st)
            ):
                consumed_muscle_idx = idx
                break
            break

        desc_parts: list[str] = []
        mode = "desc"
        used_imgs: list[str] = []

        for idx, ln in enumerate(content_lines):
            if idx == consumed_muscle_idx:
                continue
            st = ln.strip()
            if not st:
                continue

            if st.startswith("**Biến thể:**") or st.startswith("**Biến thể**:") or st.startswith("**Sẵn sàng nâng cấp độ khó chưa?**"):
                mode = "variation"
                # Check if variation lines have images so we still preserve them interleaved or trailing
                img_matches = re.findall(r"!\[[^\]]*\]\((images/[^)]+)\)", st)
                for im in img_matches:
                    if im not in used_imgs:
                        used_imgs.append(im)
                        desc_parts.append(f'<img src="{im}">')
                continue

            img_matches = re.findall(r"!\[[^\]]*\]\((images/[^)]+)\)", st)
            if img_matches:
                # Replace inline image markdown with <img src="..."> preserving surrounding text if any
                parts_inline = re.split(r"!\[[^\]]*\]\((images/[^)]+)\)", st)
                # parts_inline alternates text, img_path, text, ...
                buf = []
                for pi, chunk in enumerate(parts_inline):
                    if pi % 2 == 1:
                        im = chunk
                        if im not in used_imgs:
                            used_imgs.append(im)
                        if buf:
                            txt = ee.clean_md_inline(" ".join(buf))
                            if txt:
                                desc_parts.append(txt)
                            buf = []
                        desc_parts.append(f'<img src="{im}">')
                    else:
                        if chunk.strip():
                            buf.append(chunk.strip())
                if buf:
                    txt = ee.clean_md_inline(" ".join(buf))
                    if txt and mode == "desc":
                        desc_parts.append(txt)
                continue

            if mode == "desc":
                cleaned = ee.clean_md_inline(st)
                if cleaned:
                    desc_parts.append(cleaned)

        result[ex_id] = "\n\n".join(desc_parts)

    return result


def main() -> None:
    data = json.loads(EX_JSON.read_text(encoding="utf-8"))
    interleaved_map = build_interleaved_yoyg_descriptions()

    updated = 0
    missing_refs = []
    for ex in data["exercises"]:
        ex_id = ex["id"]
        ex["source"] = "YOYG"
        ex["isGuessed"] = False
        new_desc = interleaved_map.get(ex_id, ex.get("description", ""))
        # Ensure every image in ex["images"] appears in new_desc
        for im in ex.get("images", []):
            if f'<img src="{im}">' not in new_desc:
                new_desc = (new_desc + "\n\n" if new_desc else "") + f'<img src="{im}">'
        if new_desc != ex.get("description", ""):
            updated += 1
        ex["description"] = new_desc
        for im in re.findall(r'<img src="([^"]+)">', new_desc):
            if not (ROOT / im).exists():
                missing_refs.append((ex_id, im))

    SCRATCH.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Migrated {len(data['exercises'])} YOYG exercises (updated={updated}, missing_imgs={len(missing_refs)})")
    if missing_refs:
        print("MISSING:", missing_refs[:10])


if __name__ == "__main__":
    main()
