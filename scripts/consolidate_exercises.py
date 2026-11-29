#!/usr/bin/env python3
"""Consolidate exercises.json + exercise_refs.json + resource_articles.json into 1 unified data/exercises.json (+ .js),
and add 7 standard Whey/Protein scoop items into data/foods.json (+ .js)."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"

WHEY_ITEMS = [
    {
        "id": "whey-isolate",
        "name": "Whey Protein Isolate (1 muỗng 30g)",
        "category": "Whey & Protein bổ sung",
        "unit": "muỗng (30g)",
        "unitShort": "muỗng",
        "carb": 1.0,
        "protein": 25.0,
        "lipid": 0.5,
        "kcal": 109,
        "gi": "Thấp",
        "giValue": 30,
        "isWhey": True,
        "note": "Đạm tinh khiết ít lactose & ít béo nhất, hấp thụ cực nhanh — lý tưởng khi cắt cân hoặc uống trong 45 phút sau tập."
    },
    {
        "id": "whey-blend",
        "name": "Whey Blend Isolate + Concentrate (1 muỗng 30g)",
        "category": "Whey & Protein bổ sung",
        "unit": "muỗng (30g)",
        "unitShort": "muỗng",
        "carb": 3.0,
        "protein": 24.0,
        "lipid": 1.5,
        "kcal": 122,
        "gi": "Thấp",
        "giValue": 32,
        "isWhey": True,
        "note": "Dòng phổ biến nhất (như Gold Standard, Rule 1 Blend) — cân bằng tốt giữa giá thành, mùi vị và hàm lượng đạm."
    },
    {
        "id": "whey-concentrate",
        "name": "Whey Protein Concentrate WPC80 (1 muỗng 30g)",
        "category": "Whey & Protein bổ sung",
        "unit": "muỗng (30g)",
        "unitShort": "muỗng",
        "carb": 3.5,
        "protein": 23.0,
        "lipid": 2.0,
        "kcal": 124,
        "gi": "Thấp",
        "giValue": 34,
        "isWhey": True,
        "note": "Kinh tế nhất; theo Mark Lauren hiệu quả xây cơ tương đương Isolate nếu bạn không dị ứng lactose."
    },
    {
        "id": "whey-hydrolyzed",
        "name": "Hydrolyzed Whey / Hydro Whey (1 muỗng 30g)",
        "category": "Whey & Protein bổ sung",
        "unit": "muỗng (30g)",
        "unitShort": "muỗng",
        "carb": 1.0,
        "protein": 26.0,
        "lipid": 0.5,
        "kcal": 113,
        "gi": "Thấp",
        "giValue": 30,
        "isWhey": True,
        "note": "Đạm thủy phân hấp thụ nhanh nhất, nhẹ bụng và cực ít chất béo/đường."
    },
    {
        "id": "soy-protein-isolate",
        "name": "Soy Protein Isolate — Đạm đậu nành (1 muỗng 30g)",
        "category": "Whey & Protein bổ sung",
        "unit": "muỗng (30g)",
        "unitShort": "muỗng",
        "carb": 1.0,
        "protein": 26.0,
        "lipid": 1.0,
        "kcal": 117,
        "gi": "Thấp",
        "giValue": 18,
        "isWhey": True,
        "note": "Đạm thực vật hoàn chỉnh, không lactose; được Mark Lauren đánh giá xây cơ tương đương whey mà rẻ hơn."
    },
    {
        "id": "casein-protein",
        "name": "Micellar Casein (1 muỗng 33g)",
        "category": "Whey & Protein bổ sung",
        "unit": "muỗng (33g)",
        "unitShort": "muỗng",
        "carb": 3.0,
        "protein": 24.0,
        "lipid": 1.0,
        "kcal": 117,
        "gi": "Thấp",
        "giValue": 25,
        "isWhey": True,
        "note": "Hấp thụ chậm (6–8 giờ), rất phù hợp uống trước khi ngủ để nuôi cơ xuyên đêm."
    },
    {
        "id": "mass-gainer",
        "name": "Mass / Weight Gainer (1 muỗng 100g)",
        "category": "Whey & Protein bổ sung",
        "unit": "muỗng (100g)",
        "unitShort": "muỗng",
        "carb": 72.0,
        "protein": 18.0,
        "lipid": 3.0,
        "kcal": 387,
        "gi": "Cao",
        "giValue": 85,
        "isWhey": True,
        "note": "GI cao (thường chứa maltodextrin) — chỉ dùng để xả cơ/tăng cân hoặc sau tập; sách khuyên thêm 1 thìa dầu hạt lanh để làm chậm hấp thụ."
    },
]


def main():
    ex_path = DATA_DIR / "exercises.json"
    refs_path = DATA_DIR / "exercise_refs.json"
    arts_path = DATA_DIR / "resource_articles.json"

    ex_data = json.loads(ex_path.read_text(encoding="utf-8"))
    refs_map = json.loads(refs_path.read_text(encoding="utf-8")) if refs_path.exists() else {}
    arts_map = json.loads(arts_path.read_text(encoding="utf-8")) if arts_path.exists() else ex_data.get("resourceArticles", {})

    for ex in ex_data["exercises"]:
        eid = ex["id"]
        if eid in refs_map:
            ex["refs"] = refs_map[eid]
        elif "refs" not in ex:
            ex["refs"] = {"youtube": [], "mistakes": [], "extraTips": [], "resources": []}

    ex_data["resourceArticles"] = arts_map

    ex_path.write_text(json.dumps(ex_data, ensure_ascii=False, indent=2), encoding="utf-8")
    (DATA_DIR / "exercises.js").write_text(
        "window.EXERCISES_DATA = " + json.dumps(ex_data, ensure_ascii=False) + ";\n",
        encoding="utf-8",
    )

    for obsolete in ["exercise_refs.json", "exercise_refs.js", "resource_articles.json", "resource_articles.js"]:
        fp = DATA_DIR / obsolete
        if fp.exists():
            fp.unlink()
            print("Removed:", fp.name)

    # Update foods.json with standard Whey items (preserve existing items, avoid duplicates)
    foods_path = DATA_DIR / "foods.json"
    foods = json.loads(foods_path.read_text(encoding="utf-8"))
    existing_ids = {f["id"] for f in foods}
    added = 0
    for w in WHEY_ITEMS:
        if w["id"] not in existing_ids:
            foods.append(w)
            added += 1
    foods_path.write_text(json.dumps(foods, ensure_ascii=False, indent=2), encoding="utf-8")
    (DATA_DIR / "foods.js").write_text(
        "window.FOODS_DATA = " + json.dumps(foods, ensure_ascii=False) + ";\n",
        encoding="utf-8",
    )
    print(f"Unified exercises.json: {len(ex_data['exercises'])} exercises + {len(ex_data['resourceArticles'])} resourceArticles.")
    print(f"Updated foods.json: {len(foods)} total foods (+{added} Whey items).")


if __name__ == "__main__":
    main()
