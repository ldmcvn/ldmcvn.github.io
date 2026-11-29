(function () {
  const Store = window.YOYGStore;

  function todayStr() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function shiftDate(dateStr, deltaDays) {
    const [y, m, d] = dateStr.split("-").map(Number);
    const dt = new Date(y, m - 1, d + deltaDays);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
  }

  function escHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function round1(v) {
    return Math.round((Number(v) || 0) * 10) / 10;
  }

  function round2(v) {
    return Math.round((Number(v) || 0) * 100) / 100;
  }

  function clamp(v, min, max) {
    return Math.min(max, Math.max(min, v));
  }

  // Verified MET values & speed curves from calculator.net/calories-burned-calculator.html (ACSM formula: Time_min * MET * 3.5 * Weight_kg / 200)
  const SPEED_CURVES = {
    walk: [
      [3, 1.9],
      [5, 3.04],
      [6, 4.11],
      [8, 6.93],
      [10, 9.76],
      [12, 12.57],
    ],
    run: [
      [5, 3.65],
      [6, 5.01],
      [8, 7.74],
      [10, 10.31],
      [12, 12.13],
      [16, 15.15],
      [20, 18.18],
    ],
    cycle: [
      [10, 1.18],
      [12, 2.4],
      [16, 4.81],
      [20, 7.24],
      [25, 10.17],
    ],
  };

  function interpolateCurve(points, x) {
    const val = Number(x) || 0;
    if (val <= points[0][0]) {
      const [x0, y0] = points[0];
      return Math.max(1.2, round2((y0 * val) / Math.max(0.5, x0)));
    }
    for (let i = 1; i < points.length; i++) {
      const [x0, y0] = points[i - 1];
      const [x1, y1] = points[i];
      if (val <= x1) {
        const t = (val - x0) / (x1 - x0);
        return round2(y0 + t * (y1 - y0));
      }
    }
    const [xa, ya] = points[points.length - 2];
    const [xb, yb] = points[points.length - 1];
    const slope = (yb - ya) / (xb - xa);
    return round2(yb + slope * (val - xb));
  }

  const CARDIO_CATALOG = [
    { id: "walk-slow", group: "Đi bộ & Chạy bộ", name: "Đi bộ chậm (~3.2 km/h)", met: 2.0, curve: "walk", defaultSpeed: 3.2 },
    { id: "walk-mod", group: "Đi bộ & Chạy bộ", name: "Đi bộ vừa (~4.5 km/h)", met: 2.6, curve: "walk", defaultSpeed: 4.5 },
    { id: "walk-fast", group: "Đi bộ & Chạy bộ", name: "Đi bộ nhanh (~5.6 km/h)", met: 3.61, curve: "walk", defaultSpeed: 5.6 },
    { id: "walk-vfast", group: "Đi bộ & Chạy bộ", name: "Đi bộ rất nhanh (~6.4 km/h)", met: 4.73, curve: "walk", defaultSpeed: 6.4 },
    { id: "hiking", group: "Đi bộ & Chạy bộ", name: "Leo núi / Đi bộ đường dài (Hiking)", met: 5.85 },
    { id: "run-slow", group: "Đi bộ & Chạy bộ", name: "Chạy chậm (~8.0 km/h)", met: 7.81, curve: "run", defaultSpeed: 8.0 },
    { id: "run-mod", group: "Đi bộ & Chạy bộ", name: "Chạy vừa (~9.7 km/h)", met: 10.0, curve: "run", defaultSpeed: 9.7 },
    { id: "run-fast", group: "Đi bộ & Chạy bộ", name: "Chạy nhanh (~12.1 km/h)", met: 12.2, curve: "run", defaultSpeed: 12.1 },
    { id: "run-vfast", group: "Đi bộ & Chạy bộ", name: "Chạy nước rút (~16.0 km/h)", met: 15.22, curve: "run", defaultSpeed: 16.0 },
    { id: "run-xc", group: "Đi bộ & Chạy bộ", name: "Chạy băng đồng (Cross-country)", met: 8.56, curve: "run", defaultSpeed: 9.0 },
    { id: "cycle-slow", group: "Đạp xe & Bơi lội", name: "Đạp xe chậm (~16–19 km/h)", met: 7.81, curve: "cycle", defaultSpeed: 18.0 },
    { id: "cycle-mod", group: "Đạp xe & Bơi lội", name: "Đạp xe vừa (~19–22 km/h)", met: 9.76, curve: "cycle", defaultSpeed: 21.0 },
    { id: "cycle-fast", group: "Đạp xe & Bơi lội", name: "Đạp xe nhanh (~22–25 km/h)", met: 11.71, curve: "cycle", defaultSpeed: 24.0 },
    { id: "cycle-vfast", group: "Đạp xe & Bơi lội", name: "Đạp xe đua (>32 km/h)", met: 16.11, curve: "cycle", defaultSpeed: 32.0 },
    { id: "cycle-bmx", group: "Đạp xe & Bơi lội", name: "Đạp xe địa hình (MTB / BMX)", met: 8.3 },
    { id: "cycle-stat-mod", group: "Đạp xe & Bơi lội", name: "Đạp xe tại chỗ — Vừa", met: 6.83 },
    { id: "cycle-stat-vig", group: "Đạp xe & Bơi lội", name: "Đạp xe tại chỗ — Mạnh", met: 7.61 },
    { id: "swim-mod", group: "Đạp xe & Bơi lội", name: "Bơi lội — Trung bình", met: 5.85 },
    { id: "swim-vig", group: "Đạp xe & Bơi lội", name: "Bơi sải vòng hồ — Mạnh", met: 9.76 },
    { id: "jump-rope-slow", group: "Máy Cardio & Thể dục", name: "Nhảy dây — Chậm", met: 7.8 },
    { id: "jump-rope-fast", group: "Máy Cardio & Thể dục", name: "Nhảy dây — Nhanh (>100 nhịp/phút)", met: 11.0 },
    { id: "row-mod", group: "Máy Cardio & Thể dục", name: "Chèo thuyền máy (Rowing) — Vừa", met: 6.83 },
    { id: "row-vig", group: "Máy Cardio & Thể dục", name: "Chèo thuyền máy (Rowing) — Mạnh", met: 9.96 },
    { id: "elliptical", group: "Máy Cardio & Thể dục", name: "Máy trượt Elliptical", met: 8.79 },
    { id: "stair-step", group: "Máy Cardio & Thể dục", name: "Máy leo bậc thang (Stair Stepper)", met: 5.85 },
    { id: "aerobics-low", group: "Máy Cardio & Thể dục", name: "Aerobic cường độ nhẹ", met: 5.37 },
    { id: "aerobics-high", group: "Máy Cardio & Thể dục", name: "Aerobic cường độ cao", met: 6.83 },
    { id: "yoga", group: "Máy Cardio & Thể dục", name: "Giãn cơ / Hatha Yoga", met: 3.9 },
    { id: "boxing", group: "Thể thao & Võ thuật", name: "Boxing (Đấu tập / Đấm bao)", met: 8.8 },
    { id: "martial-arts", group: "Thể thao & Võ thuật", name: "Võ thuật (Judo, Karate, Kickboxing)", met: 9.8 },
    { id: "soccer", group: "Thể thao & Võ thuật", name: "Bóng đá", met: 7.0 },
    { id: "basketball", group: "Thể thao & Võ thuật", name: "Bóng rổ", met: 6.5 },
    { id: "badminton", group: "Thể thao & Võ thuật", name: "Cầu lông", met: 3.82 },
    { id: "tennis", group: "Thể thao & Võ thuật", name: "Tennis", met: 7.3 },
  ];

  function getExerciseMetInfo(ex) {
    if (!ex) return { met: 4.39, label: "Calisthenics vừa" };
    const sub = (ex.subGroup || "").toLowerCase();
    const d = Number(ex.difficultyNum) || 2;
    if (sub.includes("chuỗi") || d < 1.5) {
      return { met: 3.9, label: "Nhẹ / Linh hoạt" };
    }
    if (d < 3.0) {
      return { met: 4.39, label: "Calisthenics vừa" };
    }
    if (d === 3.0 && ex.category !== "fullbody") {
      return { met: 7.55, label: "Tập mạch / Nặng" };
    }
    return { met: 8.29, label: "Calisthenics mạnh" };
  }

  function estimateExerciseSec(ex, reps, sets) {
    const r = Math.max(0, Number(reps) || 0);
    const s = Math.max(1, Number(sets) || 1);
    if (ex && ex.unitType === "sec") {
      return r * s + Math.max(0, s - 1) * 25;
    }
    return r * 3.5 * s + s * 40;
  }

  function computeStrengthRowInfo(wRow, weightKg, legacyScale) {
    const ex = findExercise(wRow.exerciseId);
    const sets = Math.max(1, Number(wRow.sets) || 1);
    const reps = Math.max(0, Number(wRow.reps) || 0);
    const estSec = estimateExerciseSec(ex, reps, sets);
    const autoMinutes = round1(estSec / 60);
    const hasCustomMins = wRow.minutes !== null && wRow.minutes !== undefined && wRow.minutes !== "";
    const minutes = hasCustomMins
      ? Math.max(0, round1(Number(wRow.minutes) || 0))
      : (legacyScale != null ? round1(autoMinutes * legacyScale) : autoMinutes);
    const metInfo = getExerciseMetInfo(ex);
    const w = Number(weightKg) || 70;
    const kcal = minutes > 0 ? Math.round((minutes * metInfo.met * 3.5 * w) / 200) : 0;
    return { ex, sets, reps, estSec, autoMinutes, hasCustomMins, minutes, metInfo, kcal };
  }

  function computeCardioRowKcal(cRow, weightKg) {
    const item = CARDIO_CATALOG.find((x) => x.id === cRow.cardioId) || CARDIO_CATALOG[5];
    const w = Number(weightKg) || 70;
    let minutes = Math.max(0, Number(cRow.minutes) || 0);
    let met = item.met;
    if (cRow.inputMode === "distance" && item.curve) {
      const dist = Math.max(0, Number(cRow.distanceKm) || 0);
      const speed = Math.max(0.5, Number(cRow.speedKph) || item.defaultSpeed || 6);
      minutes = (dist / speed) * 60;
      met = interpolateCurve(SPEED_CURVES[item.curve], speed);
    }
    const kcal = Math.round((minutes * met * 3.5 * w) / 200);
    return { item, minutes: round1(minutes), met, kcal };
  }

  function getAllFoods() {
    const custom = (Store.data.customFoods || []).map((f) => Object.assign({}, f, { isCustom: true }));
    const builtin = (window.FOODS_DATA || []).map((f) => Object.assign({}, f, { isCustom: false }));
    return [...custom, ...builtin];
  }

  function findFood(id) {
    return getAllFoods().find((f) => f.id === id) || null;
  }

  function findExercise(id) {
    const list = (window.EXERCISES_DATA && window.EXERCISES_DATA.exercises) || [];
    return list.find((e) => e.id === id) || null;
  }

  // Exact RMR Equations:
  // 1) Mifflin-St Jeor (Mifflin et al., 1990): 10W + 6.25H - 5A (+5 male / -161 female)
  // 2) Katch-McArdle (McArdle et al.): 370 + 21.6 * LBM
  // 3) Cunningham (Cunningham, 1980; Jagim et al., 2018): 500 + 22 * LBM
  function computeRmr(p) {
    const w = Number(p.weightKg) || 70;
    const bf = clamp(Number(p.bodyFatPct) || 18, 3, 60);
    const rawLbm = Number(p.lbmKg);
    const lbm = rawLbm > 0 && rawLbm <= w ? rawLbm : w * (1 - bf / 100);
    if (p.rmrFormula === "katch") {
      return Math.max(800, Math.round(370 + 21.6 * lbm));
    }
    if (p.rmrFormula === "cunningham") {
      return Math.max(800, Math.round(500 + 22.0 * lbm));
    }
    const h = Number(p.heightCm) || 170;
    const age = Number(p.age) || 28;
    const base = 10 * w + 6.25 * h - 5 * age + (p.gender === "female" ? -161 : 5);
    return Math.max(800, Math.round(base));
  }

  function computeDaySummary(dateStr) {
    const day = Store.data.days[dateStr] || { foods: [], workouts: [], cardios: [], workoutMinutes: null };
    let carb = 0, pro = 0, lipid = 0, kcalIn = 0, highGiCount = 0;
    for (const row of day.foods || []) {
      const f = findFood(row.foodId);
      if (!f) continue;
      const qty = Number(row.qty) || 0;
      carb += f.carb * qty;
      pro += f.protein * qty;
      lipid += f.lipid * qty;
      kcalIn += f.kcal * qty;
      if (f.gi === "Cao" && qty > 0) highGiCount++;
    }

    const p = Store.data.profile;
    const w = Number(p.weightKg) || 70;
    const rmrFormula = ["mifflin", "katch", "cunningham"].includes(p.rmrFormula) ? p.rmrFormula : "mifflin";
    const bodyFatPct = clamp(Number(p.bodyFatPct) || 18, 3, 60);
    const lbmKg = Number(p.lbmKg) > 0 && Number(p.lbmKg) <= w ? round1(p.lbmKg) : round1(w * (1 - bodyFatPct / 100));
    const rmr = computeRmr(p);

    const validWork = [1.2, 1.375, 1.55, 1.725];
    const workFactor = validWork.includes(Number(p.workFactor)) ? Number(p.workFactor) : 1.2;
    const baseOut = Math.round(rmr * workFactor);

    const workouts = day.workouts || [];
    let totalEstSec = 0;
    let weightedMetSecSum = 0;
    for (const wRow of workouts) {
      const ex = findExercise(wRow.exerciseId);
      const s = Math.max(1, Number(wRow.sets) || 1);
      const r = Math.max(0, Number(wRow.reps) || 0);
      const sec = estimateExerciseSec(ex, r, s);
      const metInfo = getExerciseMetInfo(ex);
      totalEstSec += sec;
      weightedMetSecSum += sec * metInfo.met;
    }

    const hasLegacyCustomMins = day.workoutMinutes !== null && day.workoutMinutes !== undefined && day.workoutMinutes !== "";
    const anyRowCustomMins = workouts.some((wRow) => wRow.minutes !== null && wRow.minutes !== undefined && wRow.minutes !== "");
    const legacyScale = hasLegacyCustomMins && !anyRowCustomMins
      ? (totalEstSec > 0 ? Math.max(0, Number(day.workoutMinutes) || 0) / (totalEstSec / 60) : 1)
      : null;

    let totalStrengthMinutes = 0;
    let weightedMetMinutesSum = 0;
    let strengthOut = 0;
    const workoutNames = [];

    for (const wRow of workouts) {
      const sInfo = computeStrengthRowInfo(wRow, w, legacyScale);
      totalStrengthMinutes += sInfo.minutes;
      weightedMetMinutesSum += sInfo.minutes * sInfo.metInfo.met;
      strengthOut += sInfo.kcal;

      if (sInfo.ex) {
        const unitLabel = sInfo.ex.unitType === "sec" ? "s" : "rep";
        workoutNames.push({
          name: sInfo.ex.nameEn,
          category: sInfo.ex.category,
          summary: sInfo.sets > 1 ? `${sInfo.ex.nameEn} (${sInfo.sets}×${sInfo.reps}${unitLabel})` : `${sInfo.ex.nameEn} (${sInfo.reps}${unitLabel})`,
        });
      } else if (wRow.customName) {
        workoutNames.push({
          name: wRow.customName,
          category: "custom",
          summary: sInfo.sets > 1 ? `${wRow.customName} (${sInfo.sets}×${sInfo.reps})` : `${wRow.customName} (${sInfo.reps})`,
        });
      }
    }

    const autoWorkoutMin = round1(totalEstSec / 60);
    const hasCustomMins = Boolean(legacyScale !== null || anyRowCustomMins);
    const workoutMinutes = round1(totalStrengthMinutes);
    const avgStrengthMet = totalStrengthMinutes > 0
      ? round2(weightedMetMinutesSum / totalStrengthMinutes)
      : (workouts.length ? (totalEstSec > 0 ? round2(weightedMetSecSum / totalEstSec) : 4.39) : 0);

    let cardioOut = 0;
    for (const cRow of day.cardios || []) {
      const cInfo = computeCardioRowKcal(cRow, w);
      cardioOut += cInfo.kcal;
      const sumTxt = cRow.inputMode === "distance"
        ? `${cInfo.item.name.split("(")[0].trim()} (${cRow.distanceKm || 0}km @ ${cRow.speedKph || 0}km/h)`
        : `${cInfo.item.name.split("(")[0].trim()} (${cInfo.minutes}p)`;
      workoutNames.push({
        name: cInfo.item.name,
        category: "cardio",
        summary: sumTxt,
      });
    }

    const workoutOut = Math.round(strengthOut + cardioOut);
    const totalOut = Math.round(baseOut + workoutOut);
    const hasManualNet = day.manualNet !== null && day.manualNet !== undefined && day.manualNet !== "";
    const net = hasManualNet ? Math.round(Number(day.manualNet) || 0) : Math.round(kcalIn - totalOut);

    return {
      carb: round1(carb),
      pro: round1(pro),
      lipid: round1(lipid),
      kcalIn: Math.round(kcalIn),
      highGiCount,
      rmr,
      rmrFormula,
      bodyFatPct,
      lbmKg,
      workFactor,
      baseOut,
      autoWorkoutMin,
      hasCustomMins,
      workoutMinutes,
      avgStrengthMet,
      strengthOut,
      cardioOut,
      workoutOut,
      totalOut,
      net,
      hasManualNet,
      workoutNames,
      hasData:
        (day.foods && day.foods.length > 0) ||
        (day.workouts && day.workouts.length > 0) ||
        (day.cardios && day.cardios.length > 0) ||
        hasManualNet ||
        Boolean(day.label) ||
        (day.metrics && Object.keys(day.metrics).length > 0),
    };
  }

  function giBadgeHtml(gi) {
    if (gi === "Thấp") return '<span class="gi-tag gi-low">GI Thấp</span>';
    if (gi === "Trung bình") return '<span class="gi-tag gi-mid">GI TB</span>';
    if (gi === "Cao") return '<span class="gi-tag gi-high">GI Cao</span>';
    return '<span class="gi-tag gi-none">GI ~0</span>';
  }

  const CaloUI = {
    currentDate: todayStr(),

    init() {
      const dateInput = document.getElementById("calo-date-input");
      dateInput.value = this.currentDate;

      dateInput.addEventListener("change", () => {
        if (dateInput.value) {
          this.currentDate = dateInput.value;
          this.render();
        }
      });
      document.getElementById("calo-prev-day").addEventListener("click", () => {
        this.currentDate = shiftDate(this.currentDate, -1);
        dateInput.value = this.currentDate;
        this.render();
      });
      document.getElementById("calo-next-day").addEventListener("click", () => {
        this.currentDate = shiftDate(this.currentDate, 1);
        dateInput.value = this.currentDate;
        this.render();
      });
      document.getElementById("calo-today-btn").addEventListener("click", () => {
        this.currentDate = todayStr();
        dateInput.value = this.currentDate;
        this.render();
      });

      document.getElementById("btn-add-food").addEventListener("click", () => {
        const day = Store.getDay(this.currentDate);
        const all = getAllFoods();
        const defaultId = all.length ? all[0].id : "";
        day.foods.push({ foodId: defaultId, qty: 1 });
        Store.save();
        this.render();
      });

      document.getElementById("btn-add-workout").addEventListener("click", () => {
        const day = Store.getDay(this.currentDate);
        const exList = (window.EXERCISES_DATA && window.EXERCISES_DATA.exercises) || [];
        const defaultEx = exList[0];
        day.workouts.push({
          exerciseId: defaultEx ? defaultEx.id : "",
          reps: defaultEx && defaultEx.unitType === "sec" ? 30 : 15,
          sets: 3,
        });
        Store.save();
        this.render();
      });

      document.getElementById("btn-add-cardio").addEventListener("click", () => {
        const day = Store.getDay(this.currentDate);
        if (!Array.isArray(day.cardios)) day.cardios = [];
        day.cardios.push({
          cardioId: "run-mod",
          inputMode: "time",
          minutes: 30,
          distanceKm: 5,
          speedKph: 9.7,
        });
        Store.save();
        this.render();
      });

      // Work environment multiplier dropdown (inline)
      document.getElementById("calo-work-factor").addEventListener("change", (e) => {
        const p = Store.data.profile;
        const wf = Number(e.target.value) || 1.2;
        p.workFactor = wf;
        p.activityFactor = wf;
        p.rmr = computeRmr(p);
        p.baseOut = Math.round(p.rmr * wf);
        Store.save();
        this.render();
        if (window.YOYGCalendar) window.YOYGCalendar.render();
      });

      // RMR Modal & Left Sidebar Formula Selector
      const openRmr = () => this.openRmrModal();
      document.getElementById("btn-open-rmr").addEventListener("click", openRmr);
      document.getElementById("rmr-banner").addEventListener("click", openRmr);

      document.querySelectorAll("#rmr-formula-nav .rmr-formula-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          document.getElementById("rmr-formula").value = btn.dataset.rmrFormula;
          document.querySelectorAll("#rmr-formula-nav .rmr-formula-btn").forEach((b) => {
            b.classList.toggle("active", b === btn);
          });
          this.updateRmrPreview();
        });
      });

      ["rmr-gender", "rmr-age", "rmr-height", "rmr-work-factor", "rmr-goal"].forEach((id) => {
        document.getElementById(id).addEventListener("input", () => this.updateRmrPreview());
        document.getElementById(id).addEventListener("change", () => this.updateRmrPreview());
      });
      document.getElementById("rmr-weight").addEventListener("input", () => {
        const w = Number(document.getElementById("rmr-weight").value) || 0;
        const bf = clamp(Number(document.getElementById("rmr-bodyfat").value) || 18, 3, 60);
        if (w > 0) {
          document.getElementById("rmr-lbm").value = round1(w * (1 - bf / 100));
        }
        this.updateRmrPreview();
      });
      document.getElementById("rmr-bodyfat").addEventListener("input", () => {
        const w = Number(document.getElementById("rmr-weight").value) || 70;
        const bf = clamp(Number(document.getElementById("rmr-bodyfat").value) || 0, 3, 60);
        document.getElementById("rmr-lbm").value = round1(w * (1 - bf / 100));
        this.updateRmrPreview();
      });
      document.getElementById("rmr-lbm").addEventListener("input", () => {
        const w = Number(document.getElementById("rmr-weight").value) || 70;
        const lbm = Number(document.getElementById("rmr-lbm").value) || 0;
        if (w > 0 && lbm > 0 && lbm <= w) {
          document.getElementById("rmr-bodyfat").value = round1(clamp((1 - lbm / w) * 100, 3, 60));
        }
        this.updateRmrPreview();
      });
      document.getElementById("btn-save-rmr").addEventListener("click", () => this.saveRmrModal());

      // Custom Foods Modal
      document.getElementById("btn-custom-foods").addEventListener("click", () => this.openCustomFoodsModal());
      ["cf-carb", "cf-pro", "cf-lipid"].forEach((id) => {
        document.getElementById(id).addEventListener("input", () => {
          const c = Number(document.getElementById("cf-carb").value) || 0;
          const p = Number(document.getElementById("cf-pro").value) || 0;
          const l = Number(document.getElementById("cf-lipid").value) || 0;
          document.getElementById("cf-kcal").value = Math.round(4 * c + 4 * p + 9 * l);
        });
      });
      document.getElementById("btn-cf-save").addEventListener("click", () => this.saveCustomFood());
      document.getElementById("btn-cf-reset").addEventListener("click", () => this.resetCustomFoodForm());

      // Whey Calculator Modal
      document.getElementById("btn-calc-whey").addEventListener("click", () => this.openWheyModal());
      document.getElementById("whey-target-mode").addEventListener("change", () => this.syncWheyTargetFromMode());
      document.getElementById("whey-target-pro").addEventListener("input", () => {
        document.getElementById("whey-target-mode").value = "custom";
        this.updateWheyCalc(true);
      });
      document.getElementById("whey-type-select").addEventListener("change", (e) => {
        try { localStorage.setItem("yoyg_last_whey_id", e.target.value); } catch (err) {}
        this.updateWheyCalc(true);
      });
      document.getElementById("whey-scoops-input").addEventListener("input", () => this.updateWheyCalc(false));
      document.getElementById("btn-add-whey-to-calo").addEventListener("click", () => this.addWheyToCaloIn());
    },

    setDate(dateStr) {
      this.currentDate = dateStr;
      document.getElementById("calo-date-input").value = dateStr;
      this.render();
    },

    addExerciseToday(exerciseId) {
      const ex = findExercise(exerciseId);
      if (!ex) return;
      const day = Store.getDay(this.currentDate);
      day.workouts.push({
        exerciseId: ex.id,
        reps: ex.unitType === "sec" ? 30 : 12,
        sets: 3,
      });
      Store.save();
      this.render();
    },

    buildFoodOptionsHtml(selectedId) {
      const all = getAllFoods();
      const groups = new Map();
      for (const f of all) {
        const grp = f.isCustom ? "Đồ ăn tự tạo (Custom)" : f.category;
        if (!groups.has(grp)) groups.set(grp, []);
        groups.get(grp).push(f);
      }
      let html = "";
      for (const [grp, items] of groups.entries()) {
        html += `<optgroup label="${escHtml(grp)}">`;
        for (const it of items) {
          const unitLabel = it.unitShort || it.unit || "lạng";
          const sel = it.id === selectedId ? "selected" : "";
          html += `<option value="${escHtml(it.id)}" ${sel}>${escHtml(it.name)} (${it.kcal} kcal/${escHtml(unitLabel)})</option>`;
        }
        html += "</optgroup>";
      }
      return html;
    },

    buildExerciseOptionsHtml(selectedId, customName) {
      const exData = window.EXERCISES_DATA || { categories: [], exercises: [] };
      let html = "";
      if (!selectedId && customName) {
        html += `<option value="" selected>${escHtml(customName)} (Tùy chỉnh)</option>`;
      }
      for (const cat of exData.categories) {
        const items = exData.exercises.filter((e) => e.category === cat.id);
        if (!items.length) continue;
        html += `<optgroup label="${escHtml(cat.name)}">`;
        for (const ex of items) {
          const sel = ex.id === selectedId ? "selected" : "";
          const prefix = ex.parentId ? "  |_ " : "";
          html += `<option value="${escHtml(ex.id)}" ${sel}>${prefix}${escHtml(ex.nameEn)} — ${escHtml(ex.nameVi)} (Mức ${ex.difficulty})</option>`;
        }
        html += "</optgroup>";
      }
      return html;
    },

    buildCardioOptionsHtml(selectedId) {
      const groups = new Map();
      for (const c of CARDIO_CATALOG) {
        if (!groups.has(c.group)) groups.set(c.group, []);
        groups.get(c.group).push(c);
      }
      let html = "";
      for (const [grp, items] of groups.entries()) {
        html += `<optgroup label="${escHtml(grp)}">`;
        for (const it of items) {
          const sel = it.id === selectedId ? "selected" : "";
          html += `<option value="${escHtml(it.id)}" ${sel}>${escHtml(it.name)} (${it.met} MET)</option>`;
        }
        html += "</optgroup>";
      }
      return html;
    },

    render() {
      const day = Store.getDay(this.currentDate);
      const summary = computeDaySummary(this.currentDate);
      const prof = Store.data.profile;
      const wKg = Number(prof.weightKg) || 70;

      // Render Calo In table
      const inBody = document.getElementById("calo-in-tbody");
      inBody.innerHTML = "";
      if (day.foods.length === 0) {
        inBody.innerHTML = `<tr class="empty-row"><td colspan="8" style="text-align:center;color:var(--text-muted);padding:12px;">Chưa có món ăn cho ngày ${this.currentDate}.</td></tr>`;
      } else {
        day.foods.forEach((row, idx) => {
          const f = findFood(row.foodId) || getAllFoods()[0];
          const qty = Number(row.qty) || 0;
          const c = f ? round1(f.carb * qty) : 0;
          const p = f ? round1(f.protein * qty) : 0;
          const l = f ? round1(f.lipid * qty) : 0;
          const k = f ? Math.round(f.kcal * qty) : 0;
          const unitShort = f ? (f.unitShort || f.unit || "lạng") : "lạng";

          const tr = document.createElement("tr");
          tr.innerHTML = `
            <td class="col-name-short"><select class="food-select" data-idx="${idx}">${this.buildFoodOptionsHtml(f ? f.id : "")}</select></td>
            <td>
              <div class="qty-wrap">
                <input type="number" class="food-qty" data-idx="${idx}" min="0" step="0.1" value="${qty}" />
                <span class="unit-tag">${escHtml(unitShort)}</span>
              </div>
            </td>
            <td class="num">${c}</td>
            <td class="num">${p}</td>
            <td class="num">${l}</td>
            <td class="num"><strong>${k}</strong></td>
            <td class="note-cell">${f ? giBadgeHtml(f.gi) + escHtml(f.note) : ""}</td>
            <td style="text-align:center;"><button class="del-row-btn" data-del-food="${idx}" title="Xóa món" aria-label="Xóa món"><i class="far fa-trash-alt"></i></button></td>
          `;
          inBody.appendChild(tr);
        });
      }

      document.getElementById("sum-carb").textContent = summary.carb;
      document.getElementById("sum-pro").textContent = summary.pro;
      document.getElementById("sum-lipid").textContent = summary.lipid;
      document.getElementById("sum-calo-in").textContent = summary.kcalIn;

      const totalMacroKcal = summary.carb * 4 + summary.pro * 4 + summary.lipid * 9;
      if (totalMacroKcal > 0) {
        const pc = Math.round((summary.carb * 4 * 100) / totalMacroKcal);
        const pp = Math.round((summary.pro * 4 * 100) / totalMacroKcal);
        const pl = Math.max(0, 100 - pc - pp);
        document.getElementById("calo-in-macro-split").textContent = `(C ${pc}% · P ${pp}% · L ${pl}%)`;
      } else {
        document.getElementById("calo-in-macro-split").textContent = "";
      }
      document.getElementById("sum-in-gi-note").innerHTML = summary.highGiCount > 0
        ? `<i class="fas fa-exclamation-triangle" style="color:var(--amber)"></i> Có ${summary.highGiCount} món GI cao (hạn chế trừ ngay sau tập 45p).`
        : (day.foods.length ? '<i class="fas fa-check-circle" style="color:var(--green)"></i> Thực phẩm GI thấp/an toàn.' : "");

      inBody.querySelectorAll(".food-select").forEach((sel) => {
        sel.addEventListener("change", (e) => {
          day.foods[Number(e.target.dataset.idx)].foodId = e.target.value;
          Store.save();
          this.render();
        });
      });
      inBody.querySelectorAll(".food-qty").forEach((inp) => {
        inp.addEventListener("change", (e) => {
          day.foods[Number(e.target.dataset.idx)].qty = Math.max(0, Number(e.target.value) || 0);
          Store.save();
          this.render();
        });
      });
      inBody.querySelectorAll("[data-del-food]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          day.foods.splice(Number(e.currentTarget.dataset.delFood), 1);
          Store.save();
          this.render();
        });
      });

      // Render RMR banner & workFactor selector
      const fLabelMap = { mifflin: "Mifflin-St Jeor", katch: "Katch-McArdle", cunningham: "Cunningham" };
      const fLabel = fLabelMap[summary.rmrFormula] || "Mifflin-St Jeor";
      const extraMetric = summary.rmrFormula === "mifflin"
        ? `${prof.gender === "female" ? "Nữ" : "Nam"}, ${wKg}kg, ${prof.heightCm}cm, ${prof.age}t`
        : `LBM ${summary.lbmKg}kg (${summary.bodyFatPct}% mỡ)`;
      document.getElementById("rmr-banner").title =
        `${fLabel} (${extraMetric}) · RMR = ${summary.rmr} kcal × ${summary.workFactor} — Bấm để cấu hình RMR`;
      document.getElementById("rmr-base-kcal").textContent = `${summary.baseOut} kcal`;
      document.getElementById("calo-work-factor").value = String(summary.workFactor);

      // Render unified Strength + Cardio table
      const outBody = document.getElementById("calo-out-tbody");
      outBody.innerHTML = "";
      const workouts = day.workouts || [];
      const cardios = day.cardios || [];
      const hasLegacyCustomMins = day.workoutMinutes !== null && day.workoutMinutes !== undefined && day.workoutMinutes !== "";
      const anyRowCustomMins = workouts.some((wRow) => wRow.minutes !== null && wRow.minutes !== undefined && wRow.minutes !== "");
      let legacyScale = null;
      if (hasLegacyCustomMins && !anyRowCustomMins && workouts.length > 0) {
        let totalEstSec = 0;
        for (const wRow of workouts) {
          const ex = findExercise(wRow.exerciseId);
          totalEstSec += estimateExerciseSec(ex, Math.max(0, Number(wRow.reps) || 0), Math.max(1, Number(wRow.sets) || 1));
        }
        legacyScale = totalEstSec > 0 ? Math.max(0, Number(day.workoutMinutes) || 0) / (totalEstSec / 60) : 1;
      }

      if (workouts.length === 0 && cardios.length === 0) {
        outBody.innerHTML = `<tr class="empty-row"><td colspan="8" style="text-align:center;color:var(--text-muted);padding:12px;">Chưa có bài tập cho ngày ${this.currentDate}.</td></tr>`;
      } else {
        const catMap = {};
        ((window.EXERCISES_DATA && window.EXERCISES_DATA.categories) || []).forEach((c) => { catMap[c.id] = c; });

        workouts.forEach((wRow, idx) => {
          const sInfo = computeStrengthRowInfo(wRow, wKg, legacyScale);
          const cat = sInfo.ex ? catMap[sInfo.ex.category] : null;
          const unitLbl = sInfo.ex && sInfo.ex.unitType === "sec" ? "giây" : "rep";
          const tr = document.createElement("tr");
          tr.className = "row-strength";
          tr.innerHTML = `
            <td class="col-name-short"><select class="ex-select" data-idx="${idx}">${this.buildExerciseOptionsHtml(wRow.exerciseId, wRow.customName)}</select></td>
            <td>
              <div class="qty-wrap">
                <input type="number" class="ex-reps" data-idx="${idx}" min="0" step="1" value="${wRow.reps || 0}" />
                <span class="unit-tag">${unitLbl}</span>
              </div>
            </td>
            <td><input type="number" class="ex-sets" data-idx="${idx}" min="1" step="1" value="${wRow.sets || 1}" style="width:58px;text-align:right;" /></td>
            <td><select class="ctrl-disabled" disabled tabindex="-1" aria-label="Không áp dụng"><option>Thời gian</option></select></td>
            <td>
              <div class="qty-wrap">
                <input type="number" class="ex-mins" data-idx="${idx}" min="0" step="0.5" value="${sInfo.minutes}" style="width:64px;" title="Thời gian tập (xóa trắng để tự tính từ Rep × Hiệp)" />
                <span class="unit-tag">phút</span>
                ${sInfo.hasCustomMins ? `<button type="button" class="inline-reset-btn" data-reset-ex-mins="${idx}" title="Khôi phục tự động (${sInfo.autoMinutes}p)"><i class="fas fa-undo"></i></button>` : ""}
              </div>
            </td>
            <td class="note-cell">
              ${cat ? `<span class="gi-tag" style="background:${cat.color}22;color:${cat.color}">${escHtml(cat.name)}</span>` : ""}
              <span class="met-tag">${sInfo.metInfo.met} MET</span>
            </td>
            <td class="num"><strong>${sInfo.kcal}</strong></td>
            <td style="text-align:center;"><button class="del-row-btn" data-del-workout="${idx}" title="Xóa bài tập" aria-label="Xóa bài tập"><i class="far fa-trash-alt"></i></button></td>
          `;
          outBody.appendChild(tr);
        });

        cardios.forEach((cRow, idx) => {
          const info = computeCardioRowKcal(cRow, wKg);
          const hasCurve = Boolean(info.item.curve);
          const mode = hasCurve && cRow.inputMode === "distance" ? "distance" : "time";
          const metricCell = mode === "distance"
            ? `<div class="qty-wrap">
                 <input type="number" class="cardio-dist" data-idx="${idx}" min="0" step="0.1" value="${cRow.distanceKm || 0}" style="width:52px;" />
                 <span class="unit-tag">km @</span>
                 <input type="number" class="cardio-spd" data-idx="${idx}" min="1" step="0.1" value="${cRow.speedKph || info.item.defaultSpeed || 6}" style="width:52px;" />
                 <span class="unit-tag">km/h (${info.minutes}p)</span>
               </div>`
            : `<div class="qty-wrap">
                 <input type="number" class="cardio-mins" data-idx="${idx}" min="0" step="1" value="${cRow.minutes || 0}" style="width:64px;" />
                 <span class="unit-tag">phút</span>
               </div>`;

          const modeSel = hasCurve
            ? `<select class="cardio-mode" data-idx="${idx}">
                 <option value="time" ${mode === "time" ? "selected" : ""}>Thời gian</option>
                 <option value="distance" ${mode === "distance" ? "selected" : ""}>Quãng đường</option>
               </select>`
            : `<select class="ctrl-disabled" disabled tabindex="-1" aria-label="Không áp dụng"><option>Thời gian</option></select>`;

          const tr = document.createElement("tr");
          tr.className = "row-cardio";
          tr.innerHTML = `
            <td class="col-name-short"><select class="cardio-select" data-idx="${idx}">${this.buildCardioOptionsHtml(info.item.id)}</select></td>
            <td><input type="text" class="ctrl-disabled" value="—" disabled tabindex="-1" aria-label="Không áp dụng" /></td>
            <td><input type="text" class="ctrl-disabled" value="—" disabled tabindex="-1" aria-label="Không áp dụng" /></td>
            <td>${modeSel}</td>
            <td>${metricCell}</td>
            <td class="note-cell">
              <span class="gi-tag cardio-cat-tag">Cardio</span>
              <span class="met-tag">${info.met} MET</span>
            </td>
            <td class="num"><strong>${info.kcal}</strong></td>
            <td style="text-align:center;"><button class="del-row-btn" data-del-cardio="${idx}" title="Xóa cardio" aria-label="Xóa cardio"><i class="far fa-trash-alt"></i></button></td>
          `;
          outBody.appendChild(tr);
        });
      }

      outBody.querySelectorAll(".ex-select").forEach((sel) => {
        sel.addEventListener("change", (e) => {
          day.workouts[Number(e.target.dataset.idx)].exerciseId = e.target.value;
          Store.save();
          this.render();
        });
      });
      outBody.querySelectorAll(".ex-reps").forEach((inp) => {
        inp.addEventListener("change", (e) => {
          day.workouts[Number(e.target.dataset.idx)].reps = Math.max(0, Number(e.target.value) || 0);
          Store.save();
          this.render();
        });
      });
      outBody.querySelectorAll(".ex-sets").forEach((inp) => {
        inp.addEventListener("change", (e) => {
          day.workouts[Number(e.target.dataset.idx)].sets = Math.max(1, Number(e.target.value) || 1);
          Store.save();
          this.render();
        });
      });
      outBody.querySelectorAll(".ex-mins").forEach((inp) => {
        inp.addEventListener("change", (e) => {
          const idx = Number(e.target.dataset.idx);
          const v = e.target.value.trim();
          day.workouts[idx].minutes = v === "" ? null : Math.max(0, round1(Number(v) || 0));
          day.workoutMinutes = null;
          Store.save();
          this.render();
        });
      });
      outBody.querySelectorAll("[data-reset-ex-mins]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          const idx = Number(e.currentTarget.dataset.resetExMins);
          day.workouts[idx].minutes = null;
          day.workoutMinutes = null;
          Store.save();
          this.render();
        });
      });
      outBody.querySelectorAll("[data-del-workout]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          day.workouts.splice(Number(e.currentTarget.dataset.delWorkout), 1);
          Store.save();
          this.render();
        });
      });

      outBody.querySelectorAll(".cardio-select").forEach((sel) => {
        sel.addEventListener("change", (e) => {
          const row = day.cardios[Number(e.target.dataset.idx)];
          row.cardioId = e.target.value;
          const item = CARDIO_CATALOG.find((x) => x.id === row.cardioId);
          if (!item || !item.curve) row.inputMode = "time";
          else if (item.defaultSpeed) row.speedKph = item.defaultSpeed;
          Store.save();
          this.render();
        });
      });
      outBody.querySelectorAll(".cardio-mode").forEach((sel) => {
        sel.addEventListener("change", (e) => {
          const row = day.cardios[Number(e.target.dataset.idx)];
          row.inputMode = e.target.value;
          Store.save();
          this.render();
        });
      });
      outBody.querySelectorAll(".cardio-mins").forEach((inp) => {
        inp.addEventListener("change", (e) => {
          day.cardios[Number(e.target.dataset.idx)].minutes = Math.max(0, Number(e.target.value) || 0);
          Store.save();
          this.render();
        });
      });
      outBody.querySelectorAll(".cardio-dist").forEach((inp) => {
        inp.addEventListener("change", (e) => {
          day.cardios[Number(e.target.dataset.idx)].distanceKm = Math.max(0, Number(e.target.value) || 0);
          Store.save();
          this.render();
        });
      });
      outBody.querySelectorAll(".cardio-spd").forEach((inp) => {
        inp.addEventListener("change", (e) => {
          day.cardios[Number(e.target.dataset.idx)].speedKph = Math.max(1, Number(e.target.value) || 5);
          Store.save();
          this.render();
        });
      });
      outBody.querySelectorAll("[data-del-cardio]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          day.cardios.splice(Number(e.currentTarget.dataset.delCardio), 1);
          Store.save();
          this.render();
        });
      });

      document.getElementById("sum-out-label").textContent = "TỔNG CALO OUT";
      document.getElementById("sum-calo-out").textContent = summary.totalOut;

      this.renderVerdict(summary);
    },

    renderVerdict(s) {
      document.getElementById("kpi-in").textContent = `${s.kcalIn} kcal`;
      document.getElementById("kpi-out").textContent = `${s.totalOut} kcal`;
      const netEl = document.getElementById("kpi-net");
      const netWrap = netEl.closest(".kpi-net");
      netWrap.classList.remove("positive", "negative");
      const sign = s.net > 0 ? "+" : "";
      netEl.textContent = `${sign}${s.net} kcal`;
      netWrap.classList.add(s.net <= 0 ? "negative" : "positive");

      const tdee = Math.max(800, s.totalOut);
      const pct = Math.round((s.net / tdee) * 100);
      const pctStr = `${pct > 0 ? "+" : ""}${pct}% TDEE`;
      const cutMin = Math.round(tdee * 0.1);
      const cutMax = Math.round(tdee * 0.25);
      const bulkMin = Math.round(tdee * 0.05);
      const bulkMax = Math.round(tdee * 0.15);

      let statusTitle = "";
      let statusDesc = "";

      if (s.kcalIn === 0) {
        statusTitle = '<i class="fas fa-hourglass-half"></i> Chưa nhập Calo In';
        statusDesc = `TDEE: ${tdee} kcal · Giảm mỡ: −${cutMin}..−${cutMax} kcal (−10..−25%) · Tăng cơ: +${bulkMin}..+${bulkMax} kcal (+5..+15%).`;
      } else if (s.net < -0.25 * tdee) {
        statusTitle = `<i class="fas fa-exclamation-triangle" style="color:var(--amber)"></i> Âm ${Math.abs(s.net)} kcal (${pctStr} — Quá sâu)`;
        statusDesc = `Vượt −25% TDEE (−${cutMax} kcal). Khung giảm mỡ: −${cutMin}..−${cutMax} kcal/ngày.`;
      } else if (s.net <= -0.1 * tdee) {
        statusTitle = `<i class="fas fa-check-circle" style="color:var(--green)"></i> Âm ${Math.abs(s.net)} kcal (${pctStr} — Giảm mỡ tối ưu)`;
        statusDesc = `Đạt vùng −10%..−25% TDEE (−${cutMin}..−${cutMax} kcal/ngày).`;
      } else if (s.net < 0.05 * tdee) {
        statusTitle = `<i class="fas fa-balance-scale"></i> ${sign}${s.net} kcal (${pctStr} — Duy trì / Recomp)`;
        statusDesc = `Quanh mức TDEE (−10%..+5%: ${tdee - cutMin}–${tdee + bulkMin} kcal/ngày).`;
      } else if (s.net <= 0.15 * tdee) {
        statusTitle = `<i class="fas fa-dumbbell"></i> Dương +${s.net} kcal (${pctStr} — Tăng cơ tối ưu)`;
        statusDesc = `Đạt vùng +5%..+15% TDEE (+${bulkMin}..+${bulkMax} kcal/ngày).`;
      } else {
        statusTitle = `<i class="fas fa-exclamation-triangle" style="color:var(--amber)"></i> Dương +${s.net} kcal (${pctStr} — Thặng dư cao)`;
        statusDesc = `Vượt +15% TDEE (+${bulkMax} kcal/ngày).`;
      }

      const p = Store.data.profile;
      const wKg = Number(p.weightKg) || 70;
      const minPro = Math.min(175, Math.max(50, Math.round(wKg * 1.2)));
      const recLow = Math.min(175, Math.max(50, Math.round(wKg * 1.6)));
      const recHigh = Math.min(175, Math.max(50, Math.round(wKg * 2.0)));
      const fatPct = s.kcalIn > 0 ? Math.round(((s.lipid * 9) / s.kcalIn) * 100) : 0;

      let macroDesc = "";
      if (s.kcalIn > 0) {
        const proStatus = s.pro >= minPro
          ? `<i class="fas fa-check-circle" style="color:var(--green)"></i> Protein: ${s.pro}g / mục tiêu ${recLow}–${recHigh}g (khung 50–175g/ngày).`
          : `<i class="fas fa-exclamation-triangle" style="color:var(--amber)"></i> Thiếu Protein: ${s.pro}g / mục tiêu ${recLow}–${recHigh}g (tối thiểu ${minPro}g).`;
        const fatStatus = fatPct >= 25 && fatPct <= 35
          ? `<i class="fas fa-check-circle" style="color:var(--green)"></i> Chất béo: ${fatPct}% (chuẩn 25–35%).`
          : `<i class="fas fa-info-circle" style="color:var(--accent)"></i> Chất béo: ${fatPct}% (chuẩn 25–35%).`;
        macroDesc = `${proStatus}<br>${fatStatus}`;
      } else {
        macroDesc = `Protein mục tiêu (${wKg} kg): <strong>${recLow}–${recHigh}g/ngày</strong> (tối thiểu ${minPro}g) · Chất béo: <strong>25–35%</strong> tổng calo.`;
      }

      document.getElementById("verdict-body").innerHTML = `
        <div class="verdict-box">
          <h4>${statusTitle}</h4>
          <div>${statusDesc}</div>
        </div>
        <div class="verdict-box">
          <h4><i class="fas fa-dna"></i> Dinh dưỡng Đa lượng</h4>
          <div>${macroDesc}</div>
        </div>
      `;
    },

    openRmrModal() {
      const p = Store.data.profile;
      const w = Number(p.weightKg) || 70;
      const bf = clamp(Number(p.bodyFatPct) || 18, 3, 60);
      const lbm = Number(p.lbmKg) > 0 && Number(p.lbmKg) <= w ? round1(p.lbmKg) : round1(w * (1 - bf / 100));
      const formula = ["mifflin", "katch", "cunningham"].includes(p.rmrFormula) ? p.rmrFormula : "mifflin";

      document.getElementById("rmr-formula").value = formula;
      document.querySelectorAll("#rmr-formula-nav .rmr-formula-btn").forEach((b) => {
        b.classList.toggle("active", b.dataset.rmrFormula === formula);
      });
      document.getElementById("rmr-gender").value = p.gender || "male";
      document.getElementById("rmr-age").value = p.age || 28;
      document.getElementById("rmr-weight").value = w;
      document.getElementById("rmr-height").value = p.heightCm || 170;
      document.getElementById("rmr-bodyfat").value = bf;
      document.getElementById("rmr-lbm").value = lbm;
      document.getElementById("rmr-work-factor").value = String(p.workFactor || 1.2);
      document.getElementById("rmr-goal").value = p.goal || "cut";
      document.getElementById("rmr-target-weight").value = p.targetWeightKg || w;
      this.updateRmrPreview();
      document.getElementById("modal-rmr").style.display = "flex";
    },

    updateRmrPreview() {
      const formula = document.getElementById("rmr-formula").value || "mifflin";
      const g = document.getElementById("rmr-gender").value;
      const age = Number(document.getElementById("rmr-age").value) || 0;
      const w = Number(document.getElementById("rmr-weight").value) || 0;
      const h = Number(document.getElementById("rmr-height").value) || 0;
      const bf = clamp(Number(document.getElementById("rmr-bodyfat").value) || 18, 3, 60);
      const lbm = Number(document.getElementById("rmr-lbm").value) || round1(w * (1 - bf / 100));
      const wf = Number(document.getElementById("rmr-work-factor").value) || 1.2;

      const isLbm = formula === "katch" || formula === "cunningham";
      document.getElementById("rmr-katch-fields").style.display = isLbm ? "grid" : "none";
      document.querySelectorAll(".rmr-mifflin-field").forEach((el) => {
        el.style.display = isLbm ? "none" : "flex";
      });

      const rmr = computeRmr({ rmrFormula: formula, gender: g, age, weightKg: w, heightCm: h, bodyFatPct: bf, lbmKg: lbm });
      const baseOut = Math.round(rmr * wf);
      const nameMap = { mifflin: "Mifflin-St Jeor", katch: "Katch-McArdle", cunningham: "Cunningham" };

      document.getElementById("rmr-formula-preview").innerHTML = `
        <div class="rmr-prev-row">
          <span><strong>RMR (${nameMap[formula]}):</strong> <strong>${rmr} kcal/ngày</strong></span>
          <span><strong>Nền môi trường (× ${wf}):</strong> <strong style="color:var(--amber);">${baseOut} kcal/ngày</strong></span>
        </div>
      `;
    },

    saveRmrModal() {
      const p = Store.data.profile;
      const w = Number(document.getElementById("rmr-weight").value) || 70;
      const bf = clamp(Number(document.getElementById("rmr-bodyfat").value) || 18, 3, 60);
      const rawLbm = Number(document.getElementById("rmr-lbm").value);
      const lbm = rawLbm > 0 && rawLbm <= w ? round1(rawLbm) : round1(w * (1 - bf / 100));
      const formula = document.getElementById("rmr-formula").value;
      const wf = Number(document.getElementById("rmr-work-factor").value) || 1.2;

      p.rmrFormula = ["mifflin", "katch", "cunningham"].includes(formula) ? formula : "mifflin";
      p.gender = document.getElementById("rmr-gender").value;
      p.age = Number(document.getElementById("rmr-age").value) || 28;
      p.weightKg = w;
      p.heightCm = Number(document.getElementById("rmr-height").value) || 170;
      p.bodyFatPct = round1(bf);
      p.lbmKg = lbm;
      p.workFactor = wf;
      p.activityFactor = wf;
      p.goal = document.getElementById("rmr-goal").value;
      p.targetWeightKg = Number(document.getElementById("rmr-target-weight").value) || w;
      p.rmr = computeRmr(p);
      p.baseOut = Math.round(p.rmr * wf);
      Store.save();
      document.getElementById("modal-rmr").style.display = "none";
      this.render();
      if (window.YOYGCalendar) window.YOYGCalendar.render();
    },

    openCustomFoodsModal() {
      this.resetCustomFoodForm();
      this.renderCustomFoodsList();
      document.getElementById("modal-custom-foods").style.display = "flex";
    },

    resetCustomFoodForm() {
      document.getElementById("cf-edit-id").value = "";
      document.getElementById("cf-name").value = "";
      document.getElementById("cf-unit").value = "bát";
      document.getElementById("cf-carb").value = "0";
      document.getElementById("cf-pro").value = "0";
      document.getElementById("cf-lipid").value = "0";
      document.getElementById("cf-kcal").value = "0";
      document.getElementById("cf-gi").value = "Trung bình";
      document.getElementById("cf-note").value = "";
      document.getElementById("btn-cf-reset").style.display = "none";
    },

    saveCustomFood() {
      const name = document.getElementById("cf-name").value.trim();
      const unitShort = document.getElementById("cf-unit").value.trim() || "phần";
      if (!name) {
        alert("Vui lòng nhập tên món ăn.");
        return;
      }
      const carb = round1(document.getElementById("cf-carb").value);
      const protein = round1(document.getElementById("cf-pro").value);
      const lipid = round1(document.getElementById("cf-lipid").value);
      const kcal = Math.round(Number(document.getElementById("cf-kcal").value) || (4 * carb + 4 * protein + 9 * lipid));
      const gi = document.getElementById("cf-gi").value;
      const note = document.getElementById("cf-note").value.trim() || `Món custom (${unitShort})`;
      const editId = document.getElementById("cf-edit-id").value;

      if (!Array.isArray(Store.data.customFoods)) Store.data.customFoods = [];
      if (editId) {
        const idx = Store.data.customFoods.findIndex((x) => x.id === editId);
        if (idx >= 0) {
          Store.data.customFoods[idx] = { id: editId, name, category: "Custom", unit: unitShort, unitShort, carb, protein, lipid, kcal, gi, note };
        }
      } else {
        const id = "custom-" + Date.now().toString(36);
        Store.data.customFoods.push({ id, name, category: "Custom", unit: unitShort, unitShort, carb, protein, lipid, kcal, gi, note });
      }
      Store.save();
      this.resetCustomFoodForm();
      this.renderCustomFoodsList();
      this.render();
    },

    renderCustomFoodsList() {
      const wrap = document.getElementById("cf-list");
      const list = Store.data.customFoods || [];
      if (!list.length) {
        wrap.innerHTML = '<div style="color:var(--text-muted);font-size:12.5px;">Chưa có món ăn custom nào.</div>';
        return;
      }
      wrap.innerHTML = list.map((f) => `
        <div class="cf-row">
          <div>
            <strong>${escHtml(f.name)}</strong> <span class="badge badge-blue">1 ${escHtml(f.unitShort)} = ${f.kcal} kcal</span>
            <div style="font-size:12px;color:var(--text-muted);">C: ${f.carb}g · P: ${f.protein}g · L: ${f.lipid}g · GI: ${escHtml(f.gi)} — ${escHtml(f.note)}</div>
          </div>
          <div style="display:flex;gap:6px;">
            <button class="mini-btn btn-emoji-sm" data-cf-edit="${escHtml(f.id)}" title="Chỉnh sửa món" aria-label="Chỉnh sửa món"><i class="fas fa-pen"></i></button>
            <button class="mini-btn btn-emoji-sm" data-cf-del="${escHtml(f.id)}" title="Xóa món" aria-label="Xóa món"><i class="far fa-trash-alt"></i></button>
          </div>
        </div>
      `).join("");

      wrap.querySelectorAll("[data-cf-edit]").forEach((b) => {
        b.addEventListener("click", () => {
          const item = list.find((x) => x.id === b.dataset.cfEdit);
          if (!item) return;
          document.getElementById("cf-edit-id").value = item.id;
          document.getElementById("cf-name").value = item.name;
          document.getElementById("cf-unit").value = item.unitShort;
          document.getElementById("cf-carb").value = item.carb;
          document.getElementById("cf-pro").value = item.protein;
          document.getElementById("cf-lipid").value = item.lipid;
          document.getElementById("cf-kcal").value = item.kcal;
          document.getElementById("cf-gi").value = item.gi;
          document.getElementById("cf-note").value = item.note;
          document.getElementById("btn-cf-reset").style.display = "inline-block";
        });
      });

      wrap.querySelectorAll("[data-cf-del]").forEach((b) => {
        b.addEventListener("click", () => {
          Store.data.customFoods = list.filter((x) => x.id !== b.dataset.cfDel);
          Store.save();
          this.renderCustomFoodsList();
          this.render();
        });
      });
    },

    getWheyOptions() {
      return getAllFoods().filter(
        (f) => f.isWhey || /whey|casein|mass|gainer|soy protein/i.test(f.name || "")
      );
    },

    openWheyModal() {
      const sel = document.getElementById("whey-type-select");
      const options = this.getWheyOptions();
      sel.innerHTML = options.map((f) => {
        return `<option value="${escHtml(f.id)}">${escHtml(f.name)} — ${f.protein} / ${f.kcal}</option>`;
      }).join("");
      try {
        const lastId = localStorage.getItem("yoyg_last_whey_id");
        if (lastId && options.some((o) => o.id === lastId)) {
          sel.value = lastId;
        }
      } catch (err) {}
      document.getElementById("whey-target-mode").value = "1.6";
      this.syncWheyTargetFromMode();
      document.getElementById("modal-whey-calc").style.display = "flex";
    },

    syncWheyTargetFromMode() {
      const mode = document.getElementById("whey-target-mode").value;
      const p = Store.data.profile || {};
      const wKg = Number(p.weightKg) || 70;
      if (mode !== "custom") {
        const gPerKg = Number(mode) || 1.6;
        document.getElementById("whey-target-pro").value = Math.min(175, Math.max(50, Math.round(wKg * gPerKg)));
      }
      this.updateWheyCalc(true);
    },

    updateWheyCalc(autoFillScoops) {
      const sum = computeDaySummary(this.currentDate);
      const targetPro = Math.max(0, Number(document.getElementById("whey-target-pro").value) || 0);
      const missingPro = round1(Math.max(0, targetPro - sum.pro));
      const wheyId = document.getElementById("whey-type-select").value;
      const whey = findFood(wheyId);
      const scoopsInp = document.getElementById("whey-scoops-input");

      if (autoFillScoops && whey && whey.protein > 0) {
        const rec = missingPro > 0 ? Math.max(0.5, Math.ceil((missingPro / whey.protein) * 2) / 2) : 0;
        scoopsInp.value = rec;
      }

      const scoops = Math.max(0, Number(scoopsInp.value) || 0);
      const statusBox = document.getElementById("whey-status-box");
      if (missingPro <= 0) {
        statusBox.innerHTML = `
          <div><i class="fas fa-check-circle" style="color:var(--green)"></i> <strong>Hôm nay đã đủ Protein!</strong> Đã nạp <strong>${sum.pro}g</strong> / mục tiêu <strong>${targetPro}g</strong>.</div>
        `;
      } else {
        const exactScoops = whey && whey.protein > 0 ? round1(missingPro / whey.protein) : 0;
        statusBox.innerHTML = `
          <div>Đã nạp: <strong>${sum.pro}g</strong> · Mục tiêu: <strong>${targetPro}g</strong> · Còn thiếu: <strong style="color:var(--amber)">${missingPro}g</strong></div>
          <div style="margin-top:4px;">Gợi ý <strong>${escHtml(whey ? whey.name : "")}</strong>: <strong>${exactScoops} ${escHtml(whey ? whey.unitShort : "muỗng")}</strong> (làm tròn <strong>${scoops}</strong>).</div>
        `;
      }

      const addPreview = document.getElementById("whey-add-preview");
      if (whey && scoops > 0) {
        const addP = round1(whey.protein * scoops);
        const addC = round1(whey.carb * scoops);
        const addL = round1(whey.lipid * scoops);
        const addK = Math.round(whey.kcal * scoops);
        const newPro = round1(sum.pro + addP);
        addPreview.innerHTML = `
          <div><strong>Sẽ thêm vào Calo In:</strong> ${scoops} ${escHtml(whey.unitShort || "muỗng")} ${escHtml(whey.name)}</div>
          <div style="margin-top:4px;">+<strong>${addP}g Pro</strong> · +${addC}g Carb · +${addL}g Lipid · <strong style="color:var(--accent)">+${addK} kcal</strong> -> Tổng đạm: <strong style="color:var(--green)">${newPro}g</strong></div>
        `;
      } else {
        addPreview.innerHTML = `<div style="color:var(--text-muted);">Nhập số muỗng > 0 để xem cộng thêm.</div>`;
      }
    },

    addWheyToCaloIn() {
      const wheyId = document.getElementById("whey-type-select").value;
      const scoops = Number(document.getElementById("whey-scoops-input").value) || 0;
      if (!wheyId || scoops <= 0) {
        alert("Vui lòng chọn loại Whey và nhập số muỗng > 0.");
        return;
      }
      const day = Store.getDay(this.currentDate);
      try { localStorage.setItem("yoyg_last_whey_id", wheyId); } catch (err) {}
      day.foods.push({ foodId: wheyId, qty: scoops });
      Store.save();
      document.getElementById("modal-whey-calc").style.display = "none";
      this.render();
    },

    computeDaySummary,
    computeRmr,
    computeCardioRowKcal,
    getExerciseMetInfo,
    CARDIO_CATALOG,
    todayStr,
  };

  window.YOYGCalo = CaloUI;
})();
