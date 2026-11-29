#!/usr/bin/env python3
"""Extract all exercises from you_are_your_own_gym_vn.md into data/exercises.json and data/exercises.js."""

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MD_PATH = ROOT / "you_are_your_own_gym_vn.md"
OUT_JSON = ROOT / "data" / "exercises.json"
OUT_JS = ROOT / "data" / "exercises.js"

NON_EXERCISE_TITLES = {
    "HÍT ĐẤT (PUSH UPS)",
    "TRICEPS (CƠ TAY SAU)",
    "SHOULDERS (CƠ VAI)",
    "Đôi tay khỏe như đôi chân...",
    "SQUATS (NHÓM BÀI TẬP NGỒI XỔM)",
    "HIP POWER MOVEMENTS (NHÓM ĐỘNG TÁC PHÁT LỰC HÔNG BÙNG NỔ)",
    "PHẦN THƯỞNG THÊM (EXTRA, EXTRA):",
    'Những bài tập toàn thân cực "khủng" (All Around Butt Kickers)!',
}

EDGE_CASES = {
    "Basketball Push Ups": {
        "difficulty": "3",
        "muscles": ["chest", "triceps", "shoulders", "abs"],
        "muscleText": "cơ ngực, cơ tay sau, cơ vai, cơ lõi",
    },
    "Planche Push Up": {
        "difficulty": "4",
        "muscles": ["chest", "shoulders", "triceps", "traps", "abs", "glutes"],
        "muscleText": "cơ cầu vai đến cơ mông, trọng tâm cơ ngực, cơ vai và cơ lõi",
    },
    "Handstand Push Ups": {
        "difficulty": "4",
        "muscles": ["shoulders", "triceps", "traps", "abs"],
        "muscleText": "cơ vai, cơ tay sau, cơ cầu vai, cơ lõi",
    },
    "Handstand Training": {
        "difficulty": "2-4",
        "muscles": ["shoulders", "triceps", "forearms", "abs"],
        "muscleText": "cơ vai, cơ tay sau, cơ cẳng tay, cơ lõi",
    },
    "Isometric Curls": {
        "difficulty": "1-4",
        "muscles": ["biceps", "forearms"],
        "muscleText": "cơ tay trước, cơ cẳng tay, cơ tay sau",
    },
    "Spidermans": {
        "difficulty": "4",
        "muscles": ["chest", "shoulders", "triceps", "lats", "abs", "obliques", "quads", "glutes"],
        "muscleText": "toàn bộ cơ thể, đặc biệt cơ lõi, lưng và cơ ngực",
    },
}

HIP_POWER_EXERCISES = {
    "Box Jumps",
    "Full Squat Jumps",
    "Half Squat Jumps",
    "Quarter Squat Jumps",
    "Depth Jumps",
    "One-Legged Squat with Jump",
    "One-Legged Romanian Dead Lift with Jump",
}

TIMED_EXERCISES = {
    "Invisible Chair",
    "Wall Squat",
    "Core Stabilization",
    "The Cliffhanger",
    "Farmer's Walk",
    "Handstand Training",
}

PARENT_MAP = {
    "Wide Grip Push Ups": "Classic Push Ups",
    "Shoulder Drop Push Ups": "Classic Push Ups",
    "Deep Push Ups": "Classic Push Ups",
    "Staggered Hands Push Ups": "Classic Push Ups",
    "Shove Offs": "Classic Push Ups",
    "Bouncing Push Ups": "Classic Push Ups",
    "Basketball Push Ups": "Classic Push Ups",
    "Half Dive Bomber": "Classic Push Ups",
    "Dive Bombers": "Classic Push Ups",
    "Semi-Planche Push Up": "Classic Push Ups",
    "Planche Push Up": "Classic Push Ups",
    "One-Arm Push Ups": "Classic Push Ups",
    "Close Grip Push Ups": "Classic Push Ups",
    "Chinese Push Ups": "Classic Push Ups",
    "Get In Line": "Classic Push Ups",
    "Handstand Training": "Handstand Push Ups",
    "Towel Curls": "Curls",
    "Ledge Curls": "Curls",
    "Isometric Curls": "Curls",
    "Invisible Chair": "Squats",
    "Wall Squat": "Squats",
    "Beat Your Boots": "Squats",
    "Sumo Squat": "Squats",
    "Advanced Sumo Squat": "Squats",
    "Overhead Squats": "Squats",
    "Squat Thrusts": "Squats",
    "Bulgarian Split Squat": "Squats",
    "One-Legged Squats": "Squats",
    "Sissy Squats": "Squats",
    "Side Lunges": "Lunges",
    "Iron Mikes": "Lunges",
    "Full Squat Jumps": "Box Jumps",
    "Half Squat Jumps": "Box Jumps",
    "Quarter Squat Jumps": "Box Jumps",
    "Depth Jumps": "Box Jumps",
    "One-Legged Squat with Jump": "Box Jumps",
    "One-Legged Romanian Dead Lift with Jump": "Box Jumps",
    "The Cliffhanger": "Calf Raises",
    "Pogo Jump": "Calf Raises",
    "Hop Around": "Calf Raises",
    "Crunch It Ups": "Crunches",
    "Flutter Kicks": "Leg Lifts",
    "Hello Darlings": "Leg Lifts",
    "Hanging Leg Lifts": "Leg Lifts",
    "Side V-Ups": "V-Ups",
    "Burpees": "4-Count Bodybuilders",
    "8-Count Bodybuilders": "4-Count Bodybuilders",
}

MUSCLE_PATTERNS = [
    (r"cơ ngực", ["chest"]),
    (r"cơ vai sau", ["shoulders"]),
    (r"cơ vai giữa", ["shoulders"]),
    (r"cơ vai trước", ["shoulders"]),
    (r"cơ vai", ["shoulders"]),
    (r"cơ cầu vai", ["traps"]),
    (r"cơ tay sau", ["triceps"]),
    (r"cơ tay trước", ["biceps"]),
    (r"cơ cẳng tay|bàn tay", ["forearms"]),
    (r"cơ xô|lưng trên", ["lats"]),
    (r"cơ liên sườn|cơ gian sườn", ["obliques"]),
    (r"cơ bụng dưới|cơ bụng trên|cơ bụng", ["abs"]),
    (r"lưng dưới|cơ dựng sống", ["lower_back"]),
    (r"cơ lõi", ["abs", "lower_back"]),
    (r"cơ cổ|cơ sau cổ", ["neck"]),
    (r"cơ mông|cơ gập hông", ["glutes"]),
    (r"cơ đùi trước", ["quads"]),
    (r"cơ đùi sau", ["hamstrings"]),
    (r"cơ bắp chân|cơ cẳng chân trước", ["calves"]),
]


def slugify(text: str) -> str:
    s = text.lower().strip()
    s = re.sub(r"[^a-z0-9]+", "-", s)
    return s.strip("-")


def map_muscles(muscle_text: str) -> list[str]:
    lower = muscle_text.lower()
    found: list[str] = []

    def add(m: str) -> None:
        if m not in found:
            found.append(m)

    if "mọi nhóm cơ" in lower or "toàn thân" in lower:
        for m in ["chest", "shoulders", "triceps", "lats", "abs", "quads", "glutes", "hamstrings"]:
            add(m)
    if "toàn bộ thân trên" in lower:
        for m in ["chest", "shoulders", "triceps", "lats", "abs"]:
            add(m)
    if "mặt sau cơ thể" in lower:
        for m in ["triceps", "shoulders", "lower_back", "glutes", "hamstrings"]:
            add(m)

    matches: list[tuple[int, list[str]]] = []
    for pat, ids in MUSCLE_PATTERNS:
        for m in re.finditer(pat, lower):
            matches.append((m.start(), ids))
    matches.sort(key=lambda x: x[0])
    for _, ids in matches:
        for mid in ids:
            add(mid)

    return found


def parse_difficulty_num(diff_str: str) -> float:
    nums = [int(x) for x in re.findall(r"\d+", diff_str)]
    if not nums:
        return 2.0
    return round(sum(nums) / len(nums), 2)


def parse_heading(raw_title: str) -> tuple[str, str, str | None]:
    diff = None
    m_diff = re.search(r"\s+\((\d(?:\s*-\s*\d)?)\)\s*$", raw_title)
    if m_diff:
        diff = re.sub(r"\s+", "", m_diff.group(1))
        raw_title = raw_title[: m_diff.start()].strip()

    m_par = re.match(r"^(.*?)\s*\(([^()]+)\)\s*$", raw_title)
    if m_par:
        return m_par.group(1).strip(), m_par.group(2).strip(), diff
    return raw_title.strip(), raw_title.strip(), diff


def clean_md_inline(text: str) -> str:
    text = re.sub(r"^\s*>\s?", "", text, flags=re.MULTILINE)
    text = re.sub(r"^\s*-\s+", "• ", text, flags=re.MULTILINE)
    text = re.sub(r"\*\*(.*?)\*\*", r"\1", text)
    text = re.sub(r"\*(.*?)\*", r"\1", text)
    text = text.replace("\\$", "$").replace("\\*", "*").replace("\\_", "_")
    text = text.replace("**", "").replace("*", "")
    return text.strip()


def strip_hooya_blocks(lines: list[str]) -> list[str]:
    """Remove Hooya! anecdote callout blockquotes while unwrapping regular tip blockquotes."""
    out: list[str] = []
    in_hooya = False
    for ln in lines:
        s = ln.lstrip()
        if s.startswith(">"):
            inner = s[1:].strip()
            if "Hooya!" in inner:
                in_hooya = True
                continue
            if in_hooya:
                continue
            if inner:
                out.append(inner)
        else:
            in_hooya = False
            out.append(ln)
    return out


def extract() -> dict:
    lines = MD_PATH.read_text(encoding="utf-8").splitlines()
    body_lines = lines[1140:3053]

    category = "push"
    sub_group = "Đẩy"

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
            h1 = s[2:].strip()
            if "BÀI TẬP ĐẨY" in h1:
                category = "push"
                sub_group = "Đẩy & Ngực"
            elif "TRICEPS" in h1:
                category = "push"
                sub_group = "Cơ tay sau"
            elif "SHOULDERS" in h1:
                category = "push"
                sub_group = "Cơ vai"
            elif "BÀI TẬP KÉO" in h1:
                category = "pull"
                sub_group = "Kéo"
            elif "BÀI TẬP CHÂN" in h1:
                category = "legs"
                sub_group = "Chân và Mông"
            elif "SQUATS" in h1:
                category = "legs"
                sub_group = "Ngồi xổm"
            elif "HIP POWER MOVEMENTS" in h1:
                category = "legs"
                sub_group = "Phát lực hông"
            elif "BÀI TẬP CƠ LÕI" in h1:
                category = "core"
                sub_group = "Cơ lõi"
            continue

        if s.startswith("## ") or s.startswith("### "):
            title = s.lstrip("#").strip()
            if "PHẦN THƯỞNG THÊM" in title or "All Around Butt Kickers" in title:
                flush_current()
                category = "fullbody"
                sub_group = "Toàn thân"
                continue
            if title in NON_EXERCISE_TITLES:
                flush_current()
                if "HÍT ĐẤT" in title:
                    sub_group = "Hít đất"
                continue

            flush_current()
            current = {
                "raw_title": title,
                "category": category,
                "subGroup": sub_group,
                "lines": [],
            }
            continue

        if current is not None:
            current["lines"].append(line)

    flush_current()

    exercises: list[dict] = []
    name_to_id: dict[str, str] = {}
    missing_images: list[str] = []

    for sec in raw_sections:
        name_en, name_vi, inline_diff = parse_heading(sec["raw_title"])
        ex_id = slugify(name_en)
        name_to_id[name_en] = ex_id

        content_lines = strip_hooya_blocks(sec["lines"])
        muscle_text = ""
        difficulty = inline_diff or ""

        consumed_muscle_idx = -1
        for idx, ln in enumerate(content_lines[:6]):
            st = ln.strip()
            if not st:
                continue
            m = re.match(r"^\*(.+?)\s*\((\d(?:\s*-\s*\d)?)\)\*$", st)
            if m:
                muscle_text = m.group(1).strip()
                difficulty = re.sub(r"\s+", "", m.group(2))
                consumed_muscle_idx = idx
                break
            if st.startswith("*") and st.endswith("*") and re.search(r"\(\d(?:\s*-\s*\d)?\)\*$", st):
                m3 = re.match(r"^\*(.+)\((\d(?:\s*-\s*\d)?)\)\*$", st)
                if m3:
                    muscle_text = m3.group(1).strip()
                    difficulty = re.sub(r"\s+", "", m3.group(2))
                    consumed_muscle_idx = idx
                    break
            break

        if name_en in EDGE_CASES:
            ec = EDGE_CASES[name_en]
            difficulty = difficulty or ec["difficulty"]
            muscle_text = muscle_text or ec["muscleText"]
            muscles = list(ec["muscles"])
        elif name_en in HIP_POWER_EXERCISES and not muscle_text:
            muscle_text = "cơ đùi trước, cơ đùi sau, cơ mông, cơ gập hông, lưng dưới, cơ bắp chân"
            difficulty = difficulty or "1-4"
            muscles = map_muscles(muscle_text)
        else:
            muscles = map_muscles(muscle_text)
            if not difficulty:
                difficulty = "2"

        if not muscles:
            fallback_by_cat = {
                "push": ["chest", "shoulders", "triceps"],
                "pull": ["lats", "biceps", "forearms"],
                "legs": ["quads", "glutes", "hamstrings"],
                "core": ["abs", "lower_back"],
                "fullbody": ["chest", "quads", "abs", "lats"],
            }
            muscles = fallback_by_cat[sec["category"]]

        images: list[str] = []
        desc_parts: list[str] = []
        variations: list[dict] = []
        mode = "desc"
        var_buf: list[str] = []
        var_title = ""

        def flush_var() -> None:
            nonlocal var_buf, var_title
            if var_buf:
                variations.append(
                    {
                        "title": var_title,
                        "type": "upgrade" if mode == "upgrade" else "variation",
                        "description": clean_md_inline("\n\n".join(var_buf)),
                    }
                )
                var_buf = []

        for idx, ln in enumerate(content_lines):
            if idx == consumed_muscle_idx:
                continue
            st = ln.strip()
            if not st:
                continue

            img_matches = re.findall(r"!\[[^\]]*\]\((images/[^)]+)\)", st)
            if img_matches:
                for im in img_matches:
                    if im not in images:
                        images.append(im)
                        if not (ROOT / im).exists():
                            missing_images.append(im)
                rem = re.sub(r"!\[[^\]]*\]\([^)]+\)", "", st).strip()
                if not rem:
                    continue
                st = rem

            if st.startswith("**Biến thể:**") or st.startswith("**Biến thể**:"):
                flush_var()
                mode = "variation"
                var_title = "Biến thể"
                rest = re.sub(r"^\*\*Biến thể:?\*\*:?\s*", "", st).strip()
                if rest:
                    var_buf.append(clean_md_inline(rest))
                continue

            if st.startswith("**Sẵn sàng nâng cấp độ khó chưa?**"):
                flush_var()
                mode = "upgrade"
                var_title = "Nâng cấp độ khó"
                rest = st.replace("**Sẵn sàng nâng cấp độ khó chưa?**", "").strip()
                if rest:
                    var_buf.append(clean_md_inline(rest))
                continue

            if mode == "desc":
                desc_parts.append(clean_md_inline(st))
            else:
                var_buf.append(clean_md_inline(st))

        flush_var()

        diff_num = parse_difficulty_num(difficulty)
        unit_type = "sec" if name_en in TIMED_EXERCISES else "rep"
        if unit_type == "sec":
            kcal_per_unit = round(0.08 + 0.025 * diff_num + 0.008 * len(muscles), 3)
        else:
            kcal_per_unit = round(0.28 + 0.14 * diff_num + 0.04 * min(len(muscles), 6), 2)
            if sec["category"] == "fullbody":
                kcal_per_unit = round(max(kcal_per_unit, 1.15), 2)

        exercises.append(
            {
                "id": ex_id,
                "nameEn": name_en,
                "nameVi": name_vi,
                "category": sec["category"],
                "subGroup": sec["subGroup"],
                "parentName": PARENT_MAP.get(name_en),
                "parentId": None,
                "muscles": muscles,
                "muscleText": muscle_text,
                "difficulty": difficulty,
                "difficultyNum": diff_num,
                "description": "\n\n".join(desc_parts),
                "variations": variations,
                "images": images,
                "unitType": unit_type,
                "kcalPerUnit": kcal_per_unit,
            }
        )

    for ex in exercises:
        pname = ex.pop("parentName")
        if pname and pname in name_to_id:
            ex["parentId"] = name_to_id[pname]

    payload = {
        "categories": [
            {"id": "push", "name": "Đẩy", "color": "#f85149"},
            {"id": "pull", "name": "Kéo", "color": "#4493f8"},
            {"id": "legs", "name": "Chân và Mông", "color": "#3fb950"},
            {"id": "core", "name": "Cơ lõi", "color": "#d29922"},
            {"id": "fullbody", "name": "Toàn thân", "color": "#a371f7"},
        ],
        "muscles": [
            {"id": "chest", "name": "Cơ ngực"},
            {"id": "shoulders", "name": "Cơ vai"},
            {"id": "traps", "name": "Cơ cầu vai"},
            {"id": "triceps", "name": "Cơ tay sau"},
            {"id": "biceps", "name": "Cơ tay trước"},
            {"id": "forearms", "name": "Cơ cẳng tay"},
            {"id": "lats", "name": "Cơ xô & Lưng trên"},
            {"id": "abs", "name": "Cơ bụng"},
            {"id": "obliques", "name": "Cơ liên sườn"},
            {"id": "lower_back", "name": "Lưng dưới"},
            {"id": "neck", "name": "Cơ cổ"},
            {"id": "glutes", "name": "Cơ mông & Gập hông"},
            {"id": "quads", "name": "Cơ đùi trước"},
            {"id": "hamstrings", "name": "Cơ đùi sau"},
            {"id": "calves", "name": "Cơ bắp chân"},
        ],
        "exercises": exercises,
    }

    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    OUT_JS.write_text(
        "window.EXERCISES_DATA = " + json.dumps(payload, ensure_ascii=False) + ";\n",
        encoding="utf-8",
    )
    print(f"Extracted {len(exercises)} exercises; missing images: {len(missing_images)}")
    return payload


if __name__ == "__main__":
    extract()
