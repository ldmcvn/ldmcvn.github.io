#!/usr/bin/env python3
"""Extract the 79 new exercises from Otherbooks/Calisthenics/Calisthenics_For_Dummies_2023.md
with interleaved <img src="..."> tags and prepare initial structure + 5 subagent shards.
"""

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MD_PATH = ROOT / "Otherbooks" / "Calisthenics" / "Calisthenics_For_Dummies_2023.md"
EXISTING_EX_PATH = ROOT / "data" / "exercises.json"
SCRATCH = Path(
    r"C:\Users\Giang\.gemini\antigravity\brain\b9d9789c-b2ff-4a75-b4c1-ca2c105cd19f\scratch"
)
OUT_PATH = SCRATCH / "cfd_extracted_79.json"

# Exact ordered catalog of the 79 new exercises requested from Calisthenics For Dummies (2023):
# (heading_substring, id, nameEn, nameVi, category, subGroup, parentId, defaultMuscles, defaultMuscleText)
TARGET_EXERCISES = [
    # Chương 4 — Bài tập trên sàn (15 bài mới)
    ("Bọ chết (Dead bugs)", "dead-bugs", "Dead Bugs", "Bọ chết", "core", "Bài tập trên sàn", None, ["abs", "obliques", "lower_back"], "cơ bụng, cơ liên sườn, cơ lõi"),
    ("Nâng hông siết mông (Glute hip-ups)", "glute-hip-ups", "Glute Hip-Ups", "Nâng hông siết mông", "legs", "Bài tập trên sàn", None, ["glutes", "hamstrings", "lower_back"], "cơ mông, cơ đùi sau, lưng dưới"),
    ("Co gối vươn tay chéo (Up and overs)", "up-and-overs", "Up and Overs", "Co gối vươn tay chéo", "core", "Bài tập trên sàn", None, ["abs", "obliques", "glutes"], "cơ bụng, cơ liên sườn, cơ gập hông"),
    ("Gạt nước kính chắn gió (Windshield wipers)", "windshield-wipers", "Windshield Wipers", "Gạt nước kính chắn gió", "core", "Bài tập trên sàn", None, ["obliques", "abs", "lower_back"], "cơ liên sườn, cơ bụng, lưng dưới"),
    ("Xoay tròn khớp hông (Hip circles)", "hip-circles", "Hip Circles", "Xoay tròn khớp hông", "legs", "Bài tập trên sàn", "dirty-dogs", ["glutes", "abs"], "cơ mông, cơ gập hông"),
    ("Duỗi tay chân đối xứng (Pointers)", "pointers", "Pointers (Bird-Dog)", "Duỗi tay chân đối xứng", "core", "Bài tập trên sàn", None, ["lower_back", "glutes", "abs", "shoulders"], "lưng dưới, cơ mông, cơ lõi, cơ vai"),
    ("Đá ngang chân thẳng (Straight wide legs)", "straight-wide-legs", "Straight Wide Legs", "Đá ngang chân thẳng", "legs", "Bài tập trên sàn", None, ["glutes", "abs"], "cơ mông nhỡ, cơ mông, cơ lõi"),
    ("Xoay hông tư thế plank (Hip twists)", "hip-twists", "Hip Twists", "Xoay hông tư thế plank", "core", "Bài tập trên sàn", None, ["obliques", "abs", "shoulders"], "cơ liên sườn, cơ bụng, cơ vai"),
    ("Sừng nai (Moose antlers)", "moose-antlers", "Moose Antlers", "Sừng nai", "pull", "Bài tập trên sàn", None, ["traps", "lats", "shoulders", "lower_back"], "cơ cầu vai, lưng trên, cơ vai sau, lưng dưới"),
    ("Xoay người vươn tay (Twists and reaches)", "twists-and-reaches", "Twists and Reaches", "Xoay người vươn tay", "core", "Bài tập trên sàn", None, ["lower_back", "obliques", "shoulders", "lats"], "lưng dưới, cơ liên sườn, cơ vai, lưng trên"),
    ("Xoay vai chữ Y (Y cuffs)", "y-cuffs", "Y Cuffs", "Xoay vai chữ Y", "pull", "Bài tập trên sàn", None, ["shoulders", "traps", "lats", "lower_back"], "cơ vai sau, cơ cầu vai, lưng trên"),
    ("Hạ hông nghiêng (Hip drops)", "hip-drops", "Hip Drops", "Hạ hông nghiêng", "core", "Bài tập trên sàn", None, ["obliques", "abs", "shoulders"], "cơ liên sườn, cơ bụng, cơ vai"),
    ("Bước đi mặt trăng (Moon walks)", "moon-walks", "Moon Walks", "Bước đi mặt trăng", "legs", "Bài tập trên sàn", None, ["glutes", "obliques", "quads", "hamstrings"], "cơ mông, cơ liên sườn, cơ đùi"),
    ("Gập bụng nghiêng (Side crunches)", "side-crunches", "Side Crunches", "Gập bụng nghiêng", "core", "Bài tập trên sàn", "crunches", ["obliques", "abs"], "cơ liên sườn, cơ bụng"),
    ("Nâng chân nằm nghiêng (Side leg lifts)", "side-leg-lifts", "Side Leg Lifts", "Nâng chân nằm nghiêng", "legs", "Bài tập trên sàn", None, ["glutes", "obliques"], "cơ mông nhỡ, cơ dạng hông, cơ liên sườn"),

    # Chương 5 — Chuyển đổi từ nằm sang đứng (4 bài)
    ("Bài tập lăn người (Rolling)", "rolling", "Rolling", "Lăn người", "fullbody", "Chuyển đổi nằm sang đứng", None, ["abs", "obliques", "shoulders", "lower_back"], "cơ lõi, cơ liên sườn, cơ vai, lưng dưới"),
    ("Bài tập chuyển từ nằm sang quỳ (Lying to kneeling)", "lying-to-kneeling", "Lying to Kneeling", "Chuyển từ nằm sang quỳ", "fullbody", "Chuyển đổi nằm sang đứng", None, ["abs", "obliques", "glutes", "shoulders"], "cơ lõi, cơ mông, cơ vai, cơ hông"),
    ("Bài tập chuyển từ quỳ sang đứng (Kneeling to standing)", "kneeling-to-standing", "Kneeling to Standing", "Chuyển từ quỳ sang đứng", "fullbody", "Chuyển đổi nằm sang đứng", None, ["quads", "glutes", "abs"], "cơ đùi trước, cơ mông, cơ lõi"),
    ("Bài tập chuyển từ nằm sang tư thế đứng một chân (From lying to the stork stance)", "lying-to-stork-stance", "From Lying to the Stork Stance", "Nằm sang đứng một chân", "fullbody", "Chuyển đổi nằm sang đứng", None, ["abs", "glutes", "quads", "shoulders"], "toàn thân, cơ lõi, cơ mông, cơ đùi trước"),

    # Chương 6 — Cơ lõi (16 bài mới)
    ("Đung đưa thân trên cẳng tay (Bodyrocks)", "bodyrocks", "Bodyrocks", "Đung đưa thân trên cẳng tay", "core", "Cơ lõi", "core-stabilization", ["abs", "shoulders", "lower_back"], "cơ bụng, cơ lõi, cơ vai"),
    ("Đung đưa vươn tay trước (Reaching bodyrocks)", "reaching-bodyrocks", "Reaching Bodyrocks", "Đung đưa vươn tay trước", "core", "Cơ lõi", "bodyrocks", ["abs", "shoulders", "obliques"], "cơ bụng, cơ vai, cơ lõi"),
    ("Đung đưa vươn tay ngang (Side reaching bodyrocks)", "side-reaching-bodyrocks", "Side Reaching Bodyrocks", "Đung đưa vươn tay ngang", "core", "Cơ lõi", "bodyrocks", ["obliques", "abs", "shoulders"], "cơ liên sườn, cơ bụng, cơ vai"),
    ("Xoay ngực vươn tay trên cẳng tay (Pillar reaches)", "pillar-reaches", "Pillar Reaches", "Xoay ngực vươn tay trên cẳng tay", "core", "Cơ lõi", None, ["obliques", "abs", "shoulders"], "cơ liên sườn, cơ bụng, cơ vai"),
    ("Đá kéo ba điểm tựa (Tripod scissor kicks)", "tripod-scissor-kicks", "Tripod Scissor Kicks", "Đá kéo ba điểm tựa", "core", "Cơ lõi", None, ["abs", "obliques", "shoulders", "glutes"], "cơ bụng, cơ liên sườn, cơ vai, cơ mông"),
    ("Leo núi chéo gối (Mountain climbers across)", "mountain-climbers-across", "Mountain Climbers Across", "Leo núi chéo gối", "core", "Cơ lõi", "mountain-climbers", ["abs", "obliques", "shoulders", "quads"], "cơ bụng, cơ liên sườn, cơ vai, cơ gập hông"),
    ("Leo núi vòng ngoài (Mountain climbers around)", "mountain-climbers-around", "Mountain Climbers Around", "Leo núi vòng ngoài", "core", "Cơ lõi", "mountain-climbers", ["obliques", "abs", "glutes", "shoulders"], "cơ liên sườn, cơ bụng, cơ hông, cơ vai"),
    ("Trượt duỗi bụng (Rollouts)", "rollouts", "Rollouts", "Trượt duỗi bụng", "core", "Cơ lõi", None, ["abs", "lats", "shoulders", "lower_back"], "cơ bụng, cơ xô, cơ vai, cơ lõi"),
    ("Đá bọ cạp (Scorpion kicks)", "scorpion-kicks", "Scorpion Kicks", "Đá bọ cạp", "core", "Cơ lõi", None, ["obliques", "glutes", "lower_back", "abs"], "cơ liên sườn, cơ mông, lưng dưới, cơ bụng"),
    ("Gập bụng chân song song (Parallel leg crunches)", "parallel-leg-crunches", "Parallel Leg Crunches", "Gập bụng chân song song", "core", "Cơ lõi", "crunches", ["abs"], "cơ bụng trên, cơ bụng"),
    ("Gập bụng sao biển (Starfish crunches)", "starfish-crunches", "Starfish Crunches", "Gập bụng sao biển", "core", "Cơ lõi", "crunches", ["abs", "obliques"], "cơ bụng, cơ liên sườn"),
    ("Gập bụng ngồi dậy (Sit-ups)", "sit-ups", "Sit-Ups", "Gập bụng ngồi dậy", "core", "Cơ lõi", None, ["abs", "glutes"], "cơ bụng, cơ gập hông"),
    ("Nâng chân dải chậu chày (ITB leg lifts)", "itb-leg-lifts", "ITB Leg Lifts", "Nâng chân dải chậu chày", "core", "Cơ lõi & Ổn định ngang", None, ["glutes", "obliques", "abs"], "cơ mông nhỡ, cơ liên sườn, cơ lõi"),
    ("Đá ngang dải chậu chày (ITB kickouts)", "itb-kickouts", "ITB Kickouts", "Đá ngang dải chậu chày", "core", "Cơ lõi & Ổn định ngang", "itb-leg-lifts", ["glutes", "obliques", "abs"], "cơ mông nhỡ, cơ liên sườn, cơ lõi"),
    ("Nâng chân ngược tập lưng dưới (Reverse hypers)", "reverse-hypers", "Reverse Hypers", "Nâng chân ngược tập lưng dưới", "core", "Lưng dưới", None, ["lower_back", "glutes", "hamstrings"], "lưng dưới, cơ mông, cơ đùi sau"),
    ("Nhảy dù (Skydivers)", "skydivers", "Skydivers", "Nhảy dù", "core", "Lưng dưới", None, ["lower_back", "glutes", "traps"], "lưng dưới, cơ mông, lưng trên"),

    # Chương 7 — Chân & Hông (24 bài mới)
    ("Gập hông Deadlift không tạ (Deadlifts)", "bodyweight-deadlifts", "Deadlifts (Bodyweight)", "Gập hông Deadlift không tạ", "legs", "Chân và Mông", None, ["hamstrings", "glutes", "lower_back"], "cơ đùi sau, cơ mông, lưng dưới"),
    ("Deadlift một chân (One-legged deadlifts)", "one-legged-deadlifts", "One-Legged Deadlifts", "Deadlift một chân", "legs", "Chân và Mông", "bodyweight-deadlifts", ["hamstrings", "glutes", "lower_back", "abs"], "cơ đùi sau, cơ mông, lưng dưới, cơ lõi"),
    ("Romanian Deadlift (RDL) không tạ", "romanian-deadlifts", "Romanian Deadlifts", "Romanian Deadlift không tạ", "legs", "Chân và Mông", "bodyweight-deadlifts", ["hamstrings", "glutes", "lower_back"], "cơ đùi sau, cơ mông, lưng dưới"),
    ("Squat chân hẹp (Narrow squats)", "narrow-squats", "Narrow Squats", "Squat chân hẹp", "legs", "Ngồi xổm", "squats", ["quads", "glutes"], "cơ đùi trước, cơ mông"),
    ("Squat chân rộng (Wide squats)", "wide-squats", "Wide Squats", "Squat chân rộng", "legs", "Ngồi xổm", "squats", ["quads", "glutes", "hamstrings"], "cơ đùi trước, cơ mông, cơ đùi trong"),
    ("Squat tay chữ T (T-arm squats)", "t-arm-squats", "T-Arm Squats", "Squat tay chữ T", "legs", "Ngồi xổm", "squats", ["quads", "glutes", "traps", "shoulders"], "cơ đùi trước, cơ mông, lưng trên, cơ vai"),
    ("Chuyển đổi Squat sang Deadlift (Squats to deadlifts)", "squats-to-deadlifts", "Squats to Deadlifts", "Chuyển đổi Squat sang Deadlift", "legs", "Ngồi xổm", None, ["quads", "hamstrings", "glutes", "lower_back"], "cơ đùi trước, cơ đùi sau, cơ mông, lưng dưới"),
    ("Chuyển đổi Deadlift sang Squat (Deadlifts to squats)", "deadlifts-to-squats", "Deadlifts to Squats", "Chuyển đổi Deadlift sang Squat", "legs", "Ngồi xổm", None, ["hamstrings", "glutes", "quads", "lower_back"], "cơ đùi sau, cơ mông, cơ đùi trước, lưng dưới"),
    ("Squat bật nhảy (Dynamic squats)", "dynamic-squats", "Dynamic Squats", "Squat bật nhảy", "legs", "Ngồi xổm", "squats", ["quads", "glutes", "calves", "hamstrings"], "cơ đùi trước, cơ mông, cơ bắp chân"),
    ("Chùng chân nghiêng Saxon (Saxon lunges)", "saxon-lunges", "Saxon Lunges", "Chùng chân nghiêng Saxon", "legs", "Chùng chân", "lunges", ["quads", "glutes", "obliques", "abs"], "cơ đùi trước, cơ mông, cơ liên sườn, cơ lõi"),
    ("Chùng chân xoay thân (Twisting lunges)", "twisting-lunges", "Twisting Lunges", "Chùng chân xoay thân", "legs", "Chùng chân", "lunges", ["quads", "glutes", "obliques", "abs"], "cơ đùi trước, cơ mông, cơ liên sườn"),
    ("Chuyển đổi Squat sang Chùng chân (Squats to lunges)", "squats-to-lunges", "Squats to Lunges", "Chuyển đổi Squat sang Chùng chân", "legs", "Chùng chân", "lunges", ["quads", "glutes", "hamstrings"], "cơ đùi trước, cơ mông, cơ đùi sau"),
    ("Chuyển đổi Chùng chân sang Squat (Lunges to squats)", "lunges-to-squats", "Lunges to Squats", "Chuyển đổi Chùng chân sang Squat", "legs", "Chùng chân", "lunges", ["quads", "glutes", "hamstrings"], "cơ đùi trước, cơ mông, cơ đùi sau"),
    ("Chuyển đổi quỳ–đứng bước dài (Long kneeling transitions)", "long-kneeling-transitions", "Long Kneeling Transitions", "Chuyển đổi quỳ–đứng bước dài", "legs", "Chuyển đổi quỳ–đứng", None, ["quads", "glutes", "hamstrings", "abs"], "cơ đùi trước, cơ mông, cơ đùi sau, cơ lõi"),
    ("Chuyển đổi quỳ–đứng bước ngắn (Short kneeling transitions)", "short-kneeling-transitions", "Short Kneeling Transitions", "Chuyển đổi quỳ–đứng bước ngắn", "legs", "Chuyển đổi quỳ–đứng", None, ["quads", "glutes", "abs"], "cơ đùi trước, cơ mông, cơ lõi"),
    ("Chuyển đổi quỳ–đứng bước ngang (Side kneeling transitions)", "side-kneeling-transitions", "Side Kneeling Transitions", "Chuyển đổi quỳ–đứng bước ngang", "legs", "Chuyển đổi quỳ–đứng", None, ["glutes", "quads", "obliques"], "cơ mông, cơ đùi trước, cơ hông"),
    ("Chuyển đổi quỳ sang đáy Squat (Bottom squats)", "bottom-squats", "Bottom Squats", "Chuyển đổi quỳ sang đáy Squat", "legs", "Chuyển đổi quỳ–đứng", "squats", ["quads", "glutes", "calves"], "cơ đùi trước, cơ mông, cổ chân"),
    ("Squat kiểu Cossack (Cossack squats)", "cossack-squats", "Cossack Squats", "Squat kiểu Cossack", "legs", "Chuyển đổi quỳ–đứng", "squats", ["quads", "glutes", "hamstrings", "calves"], "cơ đùi trước, cơ mông, cơ đùi sau, cơ khép hông"),
    ("Tư thế đứng một chân (Stork stances)", "stork-stances", "Stork Stances", "Tư thế đứng một chân", "legs", "Bước nâng gối", None, ["glutes", "quads", "calves", "abs"], "cơ mông, cơ đùi trước, cơ bắp chân, cơ lõi"),
    ("Xoay mở hông đứng một chân (Gate swings)", "gate-swings", "Gate Swings", "Xoay mở hông đứng một chân", "legs", "Bước nâng gối", None, ["glutes", "abs", "quads"], "cơ mông, cơ hông, cơ đùi trước, cơ lõi"),
    ("Bước chéo chân (Cross steps)", "cross-steps", "Cross Steps", "Bước chéo chân", "legs", "Bước nâng gối", None, ["glutes", "quads", "calves", "obliques"], "cơ mông, cơ đùi, cơ bắp chân, cơ liên sườn"),
    ("Giậm chân nâng cao gối (High-knee marches)", "high-knee-marches", "High-Knee Marches", "Giậm chân nâng cao gối", "legs", "Bước nâng gối", None, ["quads", "glutes", "abs", "calves"], "cơ gập hông, cơ đùi trước, cơ bụng, cơ bắp chân"),
    ("Chạy nâng cao gối (High-knee runs)", "high-knee-runs", "High-Knee Runs", "Chạy nâng cao gối", "legs", "Bước nâng gối", "high-knee-marches", ["quads", "glutes", "calves", "abs"], "cơ đùi trước, cơ gập hông, cơ bắp chân, cơ lõi"),
    ("Nhảy sáo nâng cao gối (High-knee skips)", "high-knee-skips", "High-Knee Skips", "Nhảy sáo nâng cao gối", "legs", "Bước nâng gối", "high-knee-marches", ["quads", "glutes", "calves", "abs"], "cơ đùi trước, cơ bắp chân, cơ mông, cơ lõi"),

    # Chương 8 — Đẩy (4 bài mới)
    ("Chống đẩy cung thủ (Archer push-ups)", "archer-push-ups", "Archer Push-Ups", "Chống đẩy cung thủ", "push", "Đẩy & Ngực", "classic-push-ups", ["chest", "triceps", "shoulders", "abs"], "cơ ngực, cơ tay sau, cơ vai, cơ lõi"),
    ("Chống đẩy một tay gác đùi (Contra presses)", "contra-presses", "Contra Presses", "Chống đẩy một tay gác đùi", "push", "Đẩy & Ngực", "classic-push-ups", ["chest", "triceps", "shoulders", "obliques", "abs"], "cơ ngực, cơ tay sau, cơ vai, cơ lõi"),
    ("Chống đẩy ba điểm tựa (Tripod push-ups)", "tripod-push-ups", "Tripod Push-Ups", "Chống đẩy ba điểm tựa", "push", "Đẩy & Ngực", "classic-push-ups", ["chest", "triceps", "shoulders", "abs"], "cơ ngực, cơ tay sau, cơ vai, cơ lõi"),
    ("Chống đẩy trượt gập mu (DF glides)", "df-glides", "DF Glides", "Chống đẩy trượt gập mu", "push", "Đẩy dọc trục thân", "dive-bombers", ["shoulders", "triceps", "chest", "abs", "calves"], "cơ vai, cơ tay sau, cơ ngực, cơ lõi"),

    # Chương 10 — Chuỗi linh hoạt khớp (16 bài mới)
    ("Xoay tròn hông tư thế Người Nhện (Hip swirls)", "spiderman-hip-swirls", "Spiderman: Hip Swirls", "Người Nhện: Xoay tròn hông", "fullbody", "Chuỗi Người Nhện", None, ["glutes", "shoulders", "abs", "hamstrings"], "cơ hông, cơ mông, cơ vai, cơ lõi"),
    ("Xoay tròn cánh tay (Arm circles)", "spiderman-arm-circles", "Spiderman: Arm Circles", "Người Nhện: Xoay tròn cánh tay", "fullbody", "Chuỗi Người Nhện", None, ["shoulders", "lats", "obliques", "glutes"], "cơ vai, lưng trên, cơ liên sườn, cơ hông"),
    ("Chữ A giãn đùi sau (A frames)", "spiderman-a-frames", "Spiderman: A Frames", "Người Nhện: Chữ A giãn đùi sau", "fullbody", "Chuỗi Người Nhện", None, ["hamstrings", "calves", "shoulders", "glutes"], "cơ đùi sau, cơ bắp chân, cơ vai, cơ hông"),
    ("Nghiêng lườn Saxon (Saxon tilts)", "spiderman-saxon-tilts", "Spiderman: Saxon Tilts", "Người Nhện: Nghiêng lườn Saxon", "fullbody", "Chuỗi Người Nhện", None, ["obliques", "shoulders", "glutes", "quads"], "cơ liên sườn, cơ vai, cơ hông, cơ đùi"),

    ("Cuộn lưng vươn người (Bloomers)", "inchworm-bloomers", "Inch Worm: Bloomers", "Sâu đo: Cuộn lưng vươn người", "fullbody", "Chuỗi Sâu đo", None, ["hamstrings", "shoulders", "lower_back", "abs"], "cơ đùi sau, cơ vai, cột sống, cơ lõi"),
    ("Squat sâu từ tư thế chống đẩy (Deep squats)", "inchworm-deep-squats", "Inch Worm: Deep Squats", "Sâu đo: Squat sâu", "fullbody", "Chuỗi Sâu đo", None, ["quads", "glutes", "hamstrings", "shoulders"], "cơ đùi trước, cơ mông, cơ đùi sau, cơ vai"),
    ("Xoay thân thẳng đứng (Vertical twists)", "inchworm-vertical-twists", "Inch Worm: Vertical Twists", "Sâu đo: Xoay thân thẳng đứng", "fullbody", "Chuỗi Sâu đo", None, ["obliques", "shoulders", "quads", "glutes"], "cơ liên sườn, cơ vai, cơ hông, cơ đùi"),
    ("Chuyển đổi quỳ–squat (Kneeling switches)", "inchworm-kneeling-switches", "Inch Worm: Kneeling Switches", "Sâu đo: Chuyển đổi quỳ–squat", "fullbody", "Chuỗi Sâu đo", None, ["quads", "glutes", "abs"], "cơ đùi trước, cơ mông, cơ hông, cơ lõi"),

    ("Đá ngang luồn chân (Kickouts)", "quadruped-kickouts", "Quadruped: Kickouts", "Bốn điểm: Đá ngang luồn chân", "fullbody", "Chuỗi Bốn điểm", None, ["shoulders", "obliques", "abs", "glutes"], "cơ vai, cơ liên sườn, cơ bụng, cơ mông"),
    ("Đá cao chân (High kicks)", "quadruped-high-kicks", "Quadruped: High Kicks", "Bốn điểm: Đá cao chân", "fullbody", "Chuỗi Bốn điểm", None, ["glutes", "hamstrings", "shoulders", "abs"], "cơ mông, cơ đùi sau, cơ vai, cơ lõi"),
    ("Đá nghiêng mở hông (Side kicks)", "quadruped-side-kicks", "Quadruped: Side Kicks", "Bốn điểm: Đá nghiêng mở hông", "fullbody", "Chuỗi Bốn điểm", None, ["glutes", "obliques", "shoulders", "abs"], "cơ mông, cơ hông, cơ liên sườn, cơ vai"),
    ("Tư thế mặt bàn (Table tops)", "quadruped-table-tops", "Quadruped: Table Tops", "Bốn điểm: Tư thế mặt bàn", "fullbody", "Chuỗi Bốn điểm", None, ["shoulders", "glutes", "triceps", "lower_back"], "cơ vai, cơ mông, cơ tay sau, lưng dưới"),

    ("Xoay hông Sao biển (Starfish twists)", "starfish-twists", "Starfish: Starfish Twists", "Sao biển: Xoay hông Sao biển", "fullbody", "Chuỗi Sao biển", None, ["obliques", "shoulders", "abs", "glutes"], "cơ liên sườn, cơ vai, cơ bụng, cơ hông"),
    ("Hạ hông Sao biển (Starfish hip drops)", "starfish-hip-drops", "Starfish: Starfish Hip Drops", "Sao biển: Hạ hông Sao biển", "fullbody", "Chuỗi Sao biển", None, ["obliques", "shoulders", "glutes", "abs"], "cơ liên sườn, cơ vai, cơ mông, cơ lõi"),
    ("Chống đẩy Sao biển (Starfish push-ups)", "starfish-push-ups", "Starfish: Starfish Push-ups", "Sao biển: Chống đẩy Sao biển", "fullbody", "Chuỗi Sao biển", None, ["chest", "shoulders", "triceps", "obliques", "abs"], "cơ ngực, cơ vai, cơ tay sau, cơ lõi"),
    ("Bổ nhào Sao biển (Starfish dive bombers)", "starfish-dive-bombers", "Starfish: Starfish Dive Bombers", "Sao biển: Bổ nhào Sao biển", "fullbody", "Chuỗi Sao biển", None, ["shoulders", "chest", "triceps", "abs", "hamstrings"], "cơ vai, cơ ngực, cơ tay sau, cơ lõi, cơ đùi sau"),
]


def clean_md_line(text: str) -> str:
    text = re.sub(r"^\s*>\s?", "", text, flags=re.MULTILINE)
    text = re.sub(r"^\s*-\s+", "• ", text, flags=re.MULTILINE)
    text = re.sub(r"\*\*(.*?)\*\*", r"\1", text)
    text = re.sub(r"\*(.*?)\*", r"\1", text)
    text = text.replace("\\$", "$").replace("\\*", "*").replace("\\_", "_")
    text = text.replace("**", "").replace("*", "")
    return text.strip()


def clean_exercise_block(raw_lines: list[str]) -> tuple[str, list[str]]:
    """Strip <details> blocks & photo credits, replace ![](images/...) with <img src="Otherbooks/Calisthenics/images/...">."""
    filtered: list[str] = []
    in_details = False
    for ln in raw_lines:
        st = ln.strip()
        if st.startswith("<details"):
            in_details = True
            continue
        if in_details:
            if st.startswith("</details>"):
                in_details = False
            continue
        if st.startswith("Ảnh:") or st.startswith("Ảnh do ") or st.startswith("Nguồn ảnh"):
            continue
        if st == "## TRONG CHƯƠNG NÀY" or st.startswith("## PHẦN ") or st.startswith("# Phần "):
            break
        filtered.append(ln)

    parts: list[str] = []
    imgs: list[str] = []

    def handle_text(txt: str) -> None:
        c = clean_md_line(txt)
        if c:
            if c in ("MẸO", "CẢNH BÁO", "LƯU Ý", "GHI NHỚ"):
                parts.append(f"[{c}]")
            else:
                parts.append(c)

    para_buf: list[str] = []

    def flush_para() -> None:
        nonlocal para_buf
        if para_buf:
            handle_text(" ".join(para_buf))
            para_buf = []

    for ln in filtered:
        st = ln.strip()
        if not st:
            flush_para()
            continue

        img_matches = re.findall(r"!\[[^\]]*\]\((images/[^)]+)\)", st)
        if img_matches:
            flush_para()
            tokens = re.split(r"!\[[^\]]*\]\((images/[^)]+)\)", st)
            for idx, tok in enumerate(tokens):
                if idx % 2 == 1:
                    rel_img = f"Otherbooks/Calisthenics/{tok}"
                    if not (ROOT / rel_img).exists():
                        raise FileNotFoundError(f"Missing CFD image: {rel_img}")
                    if rel_img not in imgs:
                        imgs.append(rel_img)
                    parts.append(f'<img src="{rel_img}">')
                else:
                    if tok.strip():
                        handle_text(tok.strip())
            continue

        # Treat numbered steps, HÌNH captions, and callout tags as standalone paragraphs
        if re.match(r"^\*\*\d+\.", st) or st.startswith("HÌNH ") or st in ("**MẸO**", "**CẢNH BÁO**", "**LƯU Ý**", "**GHI NHỚ**"):
            flush_para()
            para_buf.append(st)
            if st in ("**MẸO**", "**CẢNH BÁO**", "**LƯU Ý**", "**GHI NHỚ**"):
                flush_para()
            continue

        para_buf.append(st)

    flush_para()
    return "\n\n".join(parts), imgs


def main() -> None:
    lines = MD_PATH.read_text(encoding="utf-8").splitlines()
    existing_data = json.loads(EXISTING_EX_PATH.read_text(encoding="utf-8"))
    existing_ids = {ex["id"] for ex in existing_data["exercises"]}

    # Build index of all headings between Ch 4 (L1715) and Ch 11 (L5064)
    heading_indices: list[tuple[int, int, str]] = []
    for i in range(1714, 5063):
        st = lines[i].strip()
        m = re.match(r"^(#{1,4})\s+(.+)$", st)
        if m:
            heading_indices.append((i, len(m.group(1)), m.group(2).strip()))

    extracted: list[dict] = []
    matched_headings = []

    for entry in TARGET_EXERCISES:
        (h_sub, ex_id, name_en, name_vi, cat, sub_group, parent_id, def_muscles, def_muscle_text) = entry
        if ex_id in existing_ids:
            raise ValueError(f"ID collision with existing YOYG: {ex_id}")

        # Locate exact heading index
        pos_in_list = None
        for idx, (line_idx, level, h_text) in enumerate(heading_indices):
            if h_sub == h_text or h_sub in h_text:
                pos_in_list = idx
                break
        if pos_in_list is None:
            raise RuntimeError(f"Heading not found for {h_sub}")

        start_line = heading_indices[pos_in_list][0] + 1
        # End at next heading (any level <= current level or any exercise/section heading)
        if pos_in_list + 1 < len(heading_indices):
            end_line = heading_indices[pos_in_list + 1][0]
        else:
            end_line = 5047

        matched_headings.append((ex_id, start_line + 1, end_line))
        desc, imgs = clean_exercise_block(lines[start_line:end_line])

        unit_type = "sec" if ex_id in ("stork-stances", "quadruped-table-tops") else "rep"
        diff = "2"
        diff_num = 2.0
        kcal = 0.1 if unit_type == "sec" else (0.75 if cat == "fullbody" else 0.55)

        extracted.append(
            {
                "id": ex_id,
                "nameEn": name_en,
                "nameVi": name_vi,
                "category": cat,
                "subGroup": sub_group,
                "parentId": parent_id,
                "muscles": def_muscles,
                "muscleText": def_muscle_text,
                "isGuessed": False,
                "difficulty": diff,
                "difficultyNum": diff_num,
                "description": desc,
                "variations": [],
                "images": imgs,
                "unitType": unit_type,
                "kcalPerUnit": kcal,
                "source": "CFD2023",
            }
        )

    assert len(extracted) == 79, f"Expected 79 exercises, got {len(extracted)}"
    assert len({e["id"] for e in extracted}) == 79, "Duplicate IDs in extracted"

    SCRATCH.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(extracted, ensure_ascii=False, indent=2), encoding="utf-8")

    # Write 5 compact shard input files for subagents (exclude long descriptions only when redundant, include desc snippet so subagent can read step 3 if needed)
    shards = [
        (1, extracted[0:15]),    # Ch 4 (15)
        (2, extracted[15:19] + extracted[75:79] + extracted[19:27] if False else extracted[15:19] + extracted[59:63] + extracted[19:27]),  # wait let's keep Ch5(4)+Ch8(4)+Ch6 first 8
    ]
    # Exact indices:
    # 0..15: Ch 4 (15)
    # 15..19: Ch 5 (4)
    # 19..35: Ch 6 (16)
    # 35..59: Ch 7 (24)
    # 59..63: Ch 8 (4)
    # 63..79: Ch 10 (16)
    shard_slices = [
        (1, extracted[0:15]),                              # 15: Ch 4
        (2, extracted[15:19] + extracted[59:63] + extracted[19:27]),  # 16: Ch 5 + Ch 8 + Ch 6[0:8]
        (3, extracted[27:35] + extracted[35:43]),          # 16: Ch 6[8:16] + Ch 7[0:8]
        (4, extracted[43:59]),                             # 16: Ch 7[8:24]
        (5, extracted[63:79]),                             # 16: Ch 10 (16)
    ]
    total_sharded = 0
    for snum, items in shard_slices:
        total_sharded += len(items)
        sp = SCRATCH / f"cfd_shard_input_{snum}.json"
        sp.write_text(json.dumps(items, ensure_ascii=False, indent=2), encoding="utf-8")
    assert total_sharded == 79, f"Shard mismatch: {total_sharded}"

    total_imgs = sum(len(e["images"]) for e in extracted)
    zero_imgs = [e["id"] for e in extracted if not e["images"]]
    print(f"Extracted {len(extracted)} CFD2023 exercises cleanly! Total inline images: {total_imgs}")
    if zero_imgs:
        print(f"Exercises with 0 images ({len(zero_imgs)}): {zero_imgs}")


if __name__ == "__main__":
    main()
