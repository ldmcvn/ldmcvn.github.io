(function () {
  const Store = window.YOYGStore;

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function escHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  const SAMPLE_SCHEDULE_JSON = [
    {
      date: "2026-11-26",
      label: "Đẩy",
      manualNet: -350,
      workouts: [
        { exercise: "Classic Push Ups", reps: 15, sets: 4 },
        { exercise: "Dips", reps: 12, sets: 3 },
        { exercise: "Military Press", reps: 10, sets: 3 }
      ]
    },
    {
      date: "2026-11-27",
      label: "Tập chân",
      workouts: [
        { exercise: "Squats", reps: 20, sets: 4 },
        { exercise: "Lunges", reps: 12, sets: 3 },
        { exercise: "Calf Raises", reps: 25, sets: 3 }
      ]
    },
    {
      date: "2026-11-28",
      label: "Giãn cơ & Nghỉ ngơi",
      workouts: [
        { exercise: "Giãn cơ toàn thân", reps: 300, sets: 1 }
      ]
    }
  ];

  function resolveExerciseMatch(rawName) {
    const query = String(rawName || "").trim();
    if (!query) return { exerciseId: "", customName: "" };
    const list = (window.EXERCISES_DATA && window.EXERCISES_DATA.exercises) || [];
    const qLower = query.toLowerCase();
    let hit = list.find((e) => e.id === qLower || e.nameEn.toLowerCase() === qLower || e.nameVi.toLowerCase() === qLower);
    if (!hit) {
      hit = list.find((e) => e.nameEn.toLowerCase().includes(qLower) || e.nameVi.toLowerCase().includes(qLower));
    }
    if (hit) return { exerciseId: hit.id, customName: "" };
    return { exerciseId: "", customName: query };
  }

  function csvCell(val) {
    const s = String(val == null ? "" : val);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function buildExercisesCsv() {
    const exData = window.EXERCISES_DATA || { categories: [], muscles: [], exercises: [] };
    const catMap = {};
    (exData.categories || []).forEach((c) => { catMap[c.id] = c.name; });
    const muscleMap = {};
    (exData.muscles || []).forEach((m) => { muscleMap[m.id] = m.name; });

    const lines = ["nameEn,nameVi,category,difficulty,unit,kcal_per_unit,muscles"];
    for (const ex of exData.exercises || []) {
      const catName = catMap[ex.category] || ex.category;
      const unit = ex.unitType === "sec" ? "giây" : "rep";
      const muscleNames = (ex.muscles || []).map((mid) => muscleMap[mid] || mid).join("; ");
      lines.push([
        csvCell(ex.nameEn),
        csvCell(ex.nameVi),
        csvCell(catName),
        csvCell(ex.difficulty),
        csvCell(unit),
        csvCell(ex.kcalPerUnit),
        csvCell(muscleNames),
      ].join(","));
    }
    return lines.join("\n");
  }

  function buildAiPromptTemplate() {
    const p = (Store && Store.data && Store.data.profile) || {};
    const goalMap = { cut: "Giảm mỡ", maintain: "Duy trì", bulk: "Tăng cơ / Tăng cân" };
    const profileLine = `Thông số người tập: ${p.gender === "female" ? "Nữ" : "Nam"}, ${p.weightKg || 70}kg, ${p.heightCm || 170}cm, ${p.age || 28} tuổi, RMR nền ≈ ${p.baseOut || p.rmr || 1954} kcal/ngày, Mục tiêu: ${goalMap[p.goal] || "Giảm mỡ"}.`;
    const csv = buildExercisesCsv();

    // Collect full history of tracked body metrics and exercises across all logged dates
    const daysMap = (Store && Store.data && Store.data.days) || {};
    const exList = (window.EXERCISES_DATA && window.EXERCISES_DATA.exercises) || [];
    const cardioList = (window.YOYGCalo && window.YOYGCalo.CARDIO_CATALOG) || [];
    const sortedDates = Object.keys(daysMap).sort();

    const metricLines = [];
    const historyWorkoutLines = [];
    for (const dStr of sortedDates) {
      const dObj = daysMap[dStr];
      if (!dObj) continue;
      if (dObj.metrics && typeof dObj.metrics === "object") {
        const keys = Object.keys(dObj.metrics);
        if (keys.length) {
          const mStr = keys.map((k) => {
            const item = dObj.metrics[k];
            const val = item && typeof item === "object" ? item.value : item;
            const unit = item && typeof item === "object" && item.unit ? ` ${item.unit}` : "";
            return `${k}: ${val}${unit}`;
          }).join(", ");
          metricLines.push(`- ${dStr}: ${mStr}`);
        }
      }
      const wItems = [];
      for (const w of dObj.workouts || []) {
        const ex = exList.find((e) => e.id === w.exerciseId);
        const nm = ex ? ex.nameEn : (w.customName || "");
        if (!nm) continue;
        const unitLbl = ex && ex.unitType === "sec" ? "s" : "rep";
        const s = Number(w.sets) || 1;
        const r = Number(w.reps) || 0;
        wItems.push(s > 1 ? `${nm} (${s}×${r}${unitLbl})` : `${nm} (${r}${unitLbl})`);
      }
      for (const c of dObj.cardios || []) {
        const cat = cardioList.find((x) => x.id === c.cardioId);
        const cname = cat ? cat.name : (c.cardioId || "Cardio");
        if (c.inputMode === "distance") {
          wItems.push(`${cname} (${c.distanceKm || 0}km @ ${c.speedKph || 0}km/h)`);
        } else {
          wItems.push(`${cname} (${c.minutes || 0} phút)`);
        }
      }
      if (wItems.length || dObj.label) {
        const tag = dObj.label ? ` [${dObj.label}]` : "";
        historyWorkoutLines.push(`- ${dStr}${tag}: ${wItems.length ? wItems.join(", ") : "(Không có bài tập)"}`);
      }
    }

    const metricsSection = "\n\nLịch sử số đo cơ thể theo ngày:\n" +
      (metricLines.length ? metricLines.join("\n") : "- Chưa ghi nhận số đo nào.");
    const workoutsHistorySection = "\n\nLịch sử các bài tập đã tập theo từng ngày:\n" +
      (historyWorkoutLines.length ? historyWorkoutLines.join("\n") : "- Chưa ghi nhận buổi tập nào.");

    const exCount = exList.length;
    return (
      "Hãy thiết kế lịch tập bodyweight theo phương pháp Mark Lauren (You Are Your Own Gym & Calisthenics For Dummies) và trả về DUY NHẤT một JSON array (không thêm giải thích thừa).\n" +
      profileLine +
      metricsSection +
      workoutsHistorySection +
      "\n\nQuy tắc JSON:\n" +
      "- date: YYYY-MM-DD\n" +
      "- label: nội dung chính trong ngày (ví dụ: Đẩy, Kéo, Chân và Mông, Tập tay, Cơ lõi, Toàn thân, Giãn cơ, Nghỉ ngơi)\n" +
      "- manualNet (tuỳ chọn): số calo net âm/dương mục tiêu trong ngày (bỏ trống nếu để app tự tính)\n" +
      "- workouts: mảng [{ exercise, reps, sets }]\n" +
      "  + BẮT BUỘC dùng chính xác tên cột `nameEn` trong bảng CSV bên dưới cho các bài tập (trừ ngày nghỉ/giãn cơ có thể ghi tên tiếng Việt như \"Giãn cơ toàn thân\").\n" +
      "  + Nếu `unit` là \"giây\" (bài giữ tĩnh), điền số giây vào trường `reps`.\n\n" +
      "Mẫu JSON chuẩn:\n```json\n" +
      JSON.stringify(SAMPLE_SCHEDULE_JSON, null, 2) +
      "\n```\n\n" +
      `Danh sách toàn bộ bài tập trong hệ thống (${exCount} bài):\n\`\`\`csv\n` +
      csv +
      "\n```"
    );
  }

  function copyTextFallback(text) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
  }

  function buildQuickExerciseOptions() {
    const exData = window.EXERCISES_DATA || { categories: [], exercises: [] };
    let html = '<option value="">-- Chọn bài tập --</option>';
    for (const cat of exData.categories) {
      const items = exData.exercises.filter((e) => e.category === cat.id);
      if (!items.length) continue;
      html += `<optgroup label="${escHtml(cat.name)}">`;
      for (const ex of items) {
        html += `<option value="${escHtml(ex.id)}">${escHtml(ex.nameEn)} (${escHtml(ex.nameVi)})</option>`;
      }
      html += "</optgroup>";
    }
    return html;
  }

  const CalendarUI = {
    year: new Date().getFullYear(),
    month: new Date().getMonth(),
    editingDate: null,

    init() {
      document.getElementById("cal-prev-month").addEventListener("click", () => {
        this.editingDate = null;
        this.month--;
        if (this.month < 0) {
          this.month = 11;
          this.year--;
        }
        this.render();
      });

      document.getElementById("cal-next-month").addEventListener("click", () => {
        this.editingDate = null;
        this.month++;
        if (this.month > 11) {
          this.month = 0;
          this.year++;
        }
        this.render();
      });

      document.getElementById("cal-today-btn").addEventListener("click", () => {
        this.editingDate = null;
        const now = new Date();
        this.year = now.getFullYear();
        this.month = now.getMonth();
        this.render();
      });

      // Click outside active editing day cell disables editing mode
      document.addEventListener("mousedown", (e) => {
        if (!this.editingDate) return;
        const activeCell = document.querySelector(".cal-cell.editing");
        if (!activeCell) return;
        if (activeCell.contains(e.target)) return;
        if (e.target.closest(".modal-backdrop")) return;
        this.editingDate = null;
        this.render();
      });

      // Import Schedule Modal
      const updateSamplePreview = () => {
        const csvLines = buildExercisesCsv().split("\n");
        const previewCsv = csvLines.slice(0, 6).join("\n") + `\n... (${csvLines.length - 1} bài tập — bấm "Copy mẫu cho AI" để copy đầy đủ JSON + lịch sử đo + CSV ${csvLines.length - 1} bài)`;
        document.getElementById("import-sample-pre").textContent =
          JSON.stringify(SAMPLE_SCHEDULE_JSON, null, 2) + "\n\n// Bảng CSV đính kèm khi copy cho AI:\n" + previewCsv;
      };
      updateSamplePreview();

      document.getElementById("cal-import-btn").addEventListener("click", () => {
        updateSamplePreview();
        document.getElementById("import-schedule-msg").textContent = "";
        document.getElementById("modal-import-schedule").style.display = "flex";
      });

      document.getElementById("btn-copy-schedule-sample").addEventListener("click", async () => {
        const promptText = buildAiPromptTemplate();
        const btn = document.getElementById("btn-copy-schedule-sample");
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(promptText);
          } else {
            copyTextFallback(promptText);
          }
          btn.innerHTML = `<i class="fas fa-check"></i> Đã copy mẫu + Lịch sử + CSV`;
          setTimeout(() => (btn.innerHTML = '<i class="far fa-clipboard"></i> Copy mẫu cho AI'), 1800);
        } catch (err) {
          try {
            copyTextFallback(promptText);
            btn.innerHTML = '<i class="fas fa-check"></i> Đã copy mẫu + CSV';
            setTimeout(() => (btn.innerHTML = '<i class="far fa-clipboard"></i> Copy mẫu cho AI'), 1800);
          } catch (e2) {
            document.getElementById("import-schedule-textarea").value = promptText;
          }
        }
      });

      document.getElementById("btn-do-import-schedule").addEventListener("click", () => this.handleImportSchedule());
      this.bindTrackMetricsModal();
    },

    trackDraft: [],
    trackDateStr: null,

    getSeedMetricsForDate(dateStr) {
      const days = Store.data.days || {};
      const dayObj = days[dateStr];
      if (dayObj && dayObj.metrics && typeof dayObj.metrics === "object" && Object.keys(dayObj.metrics).length > 0) {
        return Object.keys(dayObj.metrics).map((k) => ({
          name: k,
          value: dayObj.metrics[k] && typeof dayObj.metrics[k] === "object" ? dayObj.metrics[k].value : dayObj.metrics[k],
          unit: (dayObj.metrics[k] && typeof dayObj.metrics[k] === "object" && dayObj.metrics[k].unit) || "",
        }));
      }
      // Find latest day <= dateStr with metrics, fallback to latest day overall
      const withMetrics = Object.keys(days)
        .filter((d) => days[d] && days[d].metrics && typeof days[d].metrics === "object" && Object.keys(days[d].metrics).length > 0)
        .sort();
      const prior = withMetrics.filter((d) => d <= dateStr);
      const srcDate = prior.length ? prior[prior.length - 1] : (withMetrics.length ? withMetrics[withMetrics.length - 1] : null);
      if (srcDate) {
        const m = days[srcDate].metrics;
        return Object.keys(m).map((k) => ({
          name: k,
          value: m[k] && typeof m[k] === "object" ? m[k].value : m[k],
          unit: (m[k] && typeof m[k] === "object" && m[k].unit) || "",
        }));
      }
      const p = Store.data.profile || {};
      return [
        { name: "Cân nặng", value: p.weightKg || 70, unit: "kg" },
        { name: "Chiều cao", value: p.heightCm || 170, unit: "cm" },
        { name: "% Mỡ", value: p.bodyFatPct || 18, unit: "%" },
        { name: "LBM", value: p.lbmKg || 57.4, unit: "kg" },
      ];
    },

    openTrackMetricsModal(dateStr) {
      this.trackDateStr = dateStr;
      this.trackDraft = this.getSeedMetricsForDate(dateStr).map((r) => ({ ...r }));
      document.getElementById("track-metrics-title").innerHTML =
        `<i class="fas fa-ruler-combined"></i> Track Thông Số Cơ Thể — ${escHtml(dateStr)}`;
      this.renderTrackMetricsTable();
      document.getElementById("modal-body-metrics").style.display = "flex";
    },

    renderTrackMetricsTable() {
      const tbody = document.getElementById("track-metrics-tbody");
      tbody.innerHTML = "";
      if (!this.trackDraft.length) {
        tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;color:var(--text-muted);padding:12px;">Không có thông số nào cho ngày này. Bấm <strong>+ Thêm</strong> hoặc Save để xác nhận không đo.</td></tr>`;
        return;
      }
      this.trackDraft.forEach((row, idx) => {
        const tr = document.createElement("tr");
        tr.innerHTML = `
          <td><input type="text" class="tm-name" data-idx="${idx}" value="${escHtml(row.name)}" placeholder="VD: Cân nặng, Vòng eo..." style="width:100%;" /></td>
          <td><input type="number" class="tm-val" data-idx="${idx}" step="any" value="${row.value === "" || row.value == null ? "" : escHtml(row.value)}" placeholder="0" style="width:100%;text-align:right;" /></td>
          <td><input type="text" class="tm-unit" data-idx="${idx}" value="${escHtml(row.unit)}" placeholder="kg, cm, %" style="width:100%;" /></td>
          <td style="text-align:center;"><button type="button" class="del-row-btn" data-tm-del="${idx}" title="Hôm nay không đo thông số này" aria-label="Xóa thông số"><i class="far fa-trash-alt"></i></button></td>
        `;
        tbody.appendChild(tr);
      });

      tbody.querySelectorAll(".tm-name").forEach((inp) => {
        inp.addEventListener("input", (e) => {
          this.trackDraft[Number(e.target.dataset.idx)].name = e.target.value;
        });
      });
      tbody.querySelectorAll(".tm-val").forEach((inp) => {
        inp.addEventListener("input", (e) => {
          this.trackDraft[Number(e.target.dataset.idx)].value = e.target.value;
        });
      });
      tbody.querySelectorAll(".tm-unit").forEach((inp) => {
        inp.addEventListener("input", (e) => {
          this.trackDraft[Number(e.target.dataset.idx)].unit = e.target.value;
        });
      });
      tbody.querySelectorAll("[data-tm-del]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          const i = Number(e.currentTarget.dataset.tmDel);
          this.trackDraft.splice(i, 1);
          this.renderTrackMetricsTable();
        });
      });
    },

    bindTrackMetricsModal() {
      document.getElementById("btn-tm-add").addEventListener("click", () => {
        this.trackDraft.push({ name: "", value: "", unit: "" });
        this.renderTrackMetricsTable();
      });
      document.getElementById("btn-tm-save").addEventListener("click", () => {
        if (!this.trackDateStr) return;
        const day = Store.getDay(this.trackDateStr);
        const obj = {};
        for (const row of this.trackDraft) {
          const name = String(row.name || "").trim();
          const numStr = String(row.value === 0 ? "0" : (row.value || "")).trim();
          if (!name || numStr === "") continue;
          const num = Number(numStr);
          if (!Number.isFinite(num)) continue;
          obj[name] = { value: num, unit: String(row.unit || "").trim() };
        }
        day.metrics = Object.keys(obj).length ? obj : null;
        Store.save();
        document.getElementById("modal-body-metrics").style.display = "none";
        this.render();
        if (window.YOYGAnalytics) window.YOYGAnalytics.renderAll();
      });
    },

    handleImportSchedule() {
      const raw = document.getElementById("import-schedule-textarea").value.trim();
      const msgEl = document.getElementById("import-schedule-msg");
      msgEl.style.color = "var(--red)";
      if (!raw) {
        msgEl.textContent = "Vui lòng dán nội dung JSON.";
        return;
      }

      let parsed;
      try {
        // Strip accidental ```json fences if pasted straight from AI
        const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
        parsed = JSON.parse(cleaned);
      } catch (e) {
        msgEl.textContent = "JSON không hợp lệ: " + e.message;
        return;
      }

      const items = Array.isArray(parsed) ? parsed : Array.isArray(parsed.days) ? parsed.days : [parsed];
      const mode = document.getElementById("import-schedule-mode").value;
      let count = 0;
      let firstDate = null;

      for (const item of items) {
        if (!item || !/^\d{4}-\d{2}-\d{2}$/.test(String(item.date || ""))) continue;
        const dateStr = item.date;
        if (!firstDate) firstDate = dateStr;

        const day = Store.getDay(dateStr);
        if (mode === "overwrite") {
          day.workouts = [];
        }
        if (typeof item.label === "string") {
          day.label = item.label.trim();
        }
        if (item.manualNet !== undefined && item.manualNet !== null && item.manualNet !== "") {
          const n = Number(item.manualNet);
          if (!Number.isNaN(n)) day.manualNet = Math.round(n);
        } else if (mode === "overwrite") {
          day.manualNet = null;
        }

        const wList = Array.isArray(item.workouts) ? item.workouts : [];
        for (const w of wList) {
          const resolved = resolveExerciseMatch(w.exercise || w.name || w.exerciseId);
          if (!resolved.exerciseId && !resolved.customName) continue;
          day.workouts.push({
            exerciseId: resolved.exerciseId,
            customName: resolved.customName,
            reps: Math.max(0, Number(w.reps) || 12),
            sets: Math.max(1, Number(w.sets) || 1),
            customKcal: resolved.exerciseId ? null : 0,
          });
        }
        count++;
      }

      if (count === 0) {
        msgEl.textContent = "Không tìm thấy ngày hợp lệ (định dạng YYYY-MM-DD).";
        return;
      }

      Store.save();
      if (firstDate) {
        const [y, m] = firstDate.split("-").map(Number);
        this.year = y;
        this.month = m - 1;
      }
      this.editingDate = null;
      msgEl.style.color = "var(--green)";
      msgEl.innerHTML = `<i class="fas fa-check-circle"></i> Đã import ${count} ngày vào lịch!`;
      this.render();
      setTimeout(() => {
        document.getElementById("modal-import-schedule").style.display = "none";
      }, 650);
    },

    render() {
      const mLabel = `Tháng ${pad2(this.month + 1)} / ${this.year}`;
      document.getElementById("cal-month-label").textContent = mLabel;

      const firstDay = new Date(this.year, this.month, 1);
      const daysInMonth = new Date(this.year, this.month + 1, 0).getDate();
      const startOffset = (firstDay.getDay() + 6) % 7;
      const today = window.YOYGCalo.todayStr();

      const grid = document.getElementById("cal-grid");
      grid.innerHTML = "";

      for (let i = 0; i < startOffset; i++) {
        const empty = document.createElement("div");
        empty.className = "cal-cell empty";
        grid.appendChild(empty);
      }

      let loggedDays = 0;
      let workoutDays = 0;
      let sumNet = 0;
      let negDays = 0;
      let posDays = 0;

      for (let d = 1; d <= daysInMonth; d++) {
        const dateStr = `${this.year}-${pad2(this.month + 1)}-${pad2(d)}`;
        const sum = window.YOYGCalo.computeDaySummary(dateStr);
        const dayObj = Store.data.days[dateStr] || { foods: [], workouts: [] };
        const isEditing = this.editingDate === dateStr;

        const cell = document.createElement("div");
        cell.className = "cal-cell";
        if (dateStr === today) cell.classList.add("today");
        if (isEditing) cell.classList.add("editing");

        if (sum.hasData) {
          loggedDays++;
          sumNet += sum.net;
          if (sum.net <= 0) negDays++;
          else posDays++;
        }
        if (sum.workoutNames.length > 0) workoutDays++;

        if (isEditing) {
          this.renderEditingCell(cell, dateStr, d, dayObj, sum);
        } else {
          this.renderReadonlyCell(cell, dateStr, d, dayObj, sum);
          cell.addEventListener("click", (e) => {
            e.stopPropagation();
            this.editingDate = dateStr;
            this.render();
          });
        }
        grid.appendChild(cell);
      }

      document.getElementById("cal-summary-bar").innerHTML = `
        <div class="cal-stat-pill"><i class="fas fa-clipboard-list"></i> Ngày có dữ liệu: <strong>${loggedDays}</strong></div>
        <div class="cal-stat-pill"><i class="fas fa-dumbbell"></i> Ngày có tập: <strong>${workoutDays}</strong></div>
        <div class="cal-stat-pill"><i class="fas fa-arrow-down" style="color:#3fb950"></i> Ngày âm calo: <strong style="color:#3fb950">${negDays}</strong> · <i class="fas fa-arrow-up" style="color:#d29922"></i> Ngày dương: <strong style="color:#d29922">${posDays}</strong></div>
        <div class="cal-stat-pill"><i class="fas fa-balance-scale"></i> Tổng Net tháng: <strong>${sumNet > 0 ? "+" : ""}${sumNet} kcal</strong></div>
      `;
    },

    renderReadonlyCell(cell, dateStr, dayNum, dayObj, sum) {
      let netHtml = "";
      if (sum.hasData) {
        const sign = sum.net > 0 ? "+" : "";
        const cls = sum.net <= 0 ? "cal-net-neg" : "cal-net-pos";
        netHtml = `<span class="cal-net-badge ${cls}">${sign}${sum.net}</span>`;
      }
      const mCount = dayObj.metrics && typeof dayObj.metrics === "object" ? Object.keys(dayObj.metrics).length : 0;
      const metricBadge = mCount > 0
        ? `<span class="cal-metric-dot" title="Có ${mCount} thông số cơ thể"><i class="fas fa-ruler-combined"></i> ${mCount}</span>`
        : "";

      const labelHtml = dayObj.label
        ? `<div class="cal-day-label">${escHtml(dayObj.label)}</div>`
        : "";

      const shownEx = sum.workoutNames.slice(0, 4);
      const extra = sum.workoutNames.length - shownEx.length;
      const exHtml = shownEx.map((w) => `<div class="cal-ex-item">• ${escHtml(w.summary)}</div>`).join("") +
        (extra > 0 ? `<div class="cal-ex-item" style="color:var(--accent)">+${extra} bài nữa</div>` : "");

      const mappedExIds = [...new Set((dayObj.workouts || []).map((w) => w.exerciseId).filter(Boolean))];
      const detailBtnHtml = mappedExIds.length > 0
        ? `<button type="button" class="cal-detail-btn" data-cal-detail="${dateStr}" title="Xem chi tiết ${mappedExIds.length} bài tập trên Mô hình 3D" aria-label="Xem chi tiết bài tập"><i class="fas fa-eye"></i></button>`
        : "";

      cell.innerHTML = `
        <div class="cal-cell-top">
          <div class="cal-day-left">
            <span class="cal-day-num">${dayNum}</span>
            ${detailBtnHtml}
          </div>
          <div style="display:flex;align-items:center;gap:4px;">${metricBadge}${netHtml}</div>
        </div>
        ${labelHtml}
        <div class="cal-ex-list">${exHtml}</div>
      `;

      const detailBtn = cell.querySelector("[data-cal-detail]");
      if (detailBtn) {
        detailBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          if (window.YOYGAnatomy && window.YOYGAnatomy.filterByExercises) {
            window.YOYGAnatomy.filterByExercises(mappedExIds, dateStr, dayObj.label || "");
          }
          if (window.YOYGApp) {
            window.YOYGApp.switchTab("anatomy");
          }
        });
      }
    },

    renderEditingCell(cell, dateStr, dayNum, dayObj, sum) {
      const day = Store.getDay(dateStr);
      const netVal = day.manualNet !== null && day.manualNet !== undefined && day.manualNet !== ""
        ? day.manualNet
        : (sum.hasData ? sum.net : "");

      const workouts = day.workouts || [];
      const exList = (window.EXERCISES_DATA && window.EXERCISES_DATA.exercises) || [];
      const rowsHtml = workouts.map((w, idx) => {
        const ex = exList.find((e) => e.id === w.exerciseId);
        const title = ex ? ex.nameEn : (w.customName || "Bài tập");
        return `
          <div class="cal-edit-wrow" data-widx="${idx}">
            <span class="cal-edit-wname" title="${escHtml(title)}">${escHtml(title)}</span>
            <input type="number" class="cal-edit-num cal-w-sets" data-idx="${idx}" min="1" value="${w.sets || 1}" title="Hiệp" />
            <span class="cal-x">×</span>
            <input type="number" class="cal-edit-num cal-w-reps" data-idx="${idx}" min="0" value="${w.reps || 0}" title="Rep/giây" />
            <button type="button" class="cal-del-btn" data-del-idx="${idx}" title="Xóa" aria-label="Xóa"><i class="far fa-trash-alt"></i></button>
          </div>
        `;
      }).join("");

      cell.innerHTML = `
        <div class="cal-cell-top">
          <span class="cal-day-num">${dayNum} <small style="color:var(--accent);font-weight:500;">(đang sửa)</small></span>
          <div class="cal-edit-net-wrap" title="Sửa trực tiếp Net Calo (để trống để tự tính)">
            <input type="number" class="cal-edit-net" id="cal-edit-net-inp" placeholder="Net" value="${escHtml(netVal)}" />
          </div>
        </div>
        <input type="text" class="cal-edit-label" id="cal-edit-label-inp" placeholder="Nội dung (Tập chân, Nghỉ...)" value="${escHtml(day.label || "")}" />
        <div class="cal-edit-list">${rowsHtml}</div>
        <div class="cal-edit-add">
          <select class="cal-add-select" id="cal-add-ex-sel">${buildQuickExerciseOptions()}</select>
          <input type="number" class="cal-edit-num" id="cal-add-sets" min="1" value="3" title="Hiệp" />
          <span class="cal-x">×</span>
          <input type="number" class="cal-edit-num" id="cal-add-reps" min="1" value="12" title="Rep" />
          <button type="button" class="cal-add-btn btn-emoji-sm" id="cal-add-ex-btn" title="Thêm bài tập" aria-label="Thêm bài tập"><i class="fas fa-plus"></i></button>
        </div>
        <div class="cal-edit-foot">
          <button type="button" class="mini-btn" id="cal-track-btn" title="Ghi nhận thông số cơ thể hôm nay"><i class="fas fa-ruler-combined"></i> Track</button>
          <button type="button" class="mini-btn" id="cal-open-calo-btn"><i class="fas fa-external-link-alt"></i> Bảng Calo</button>
          <button type="button" class="mini-btn cal-btn-warn" id="cal-clear-workouts-btn" title="Xóa dữ liệu tập của ngày này"><i class="fas fa-eraser"></i> Xóa tập</button>
          <button type="button" class="mini-btn cal-btn-danger" id="cal-clear-all-btn" title="Xóa toàn bộ dữ liệu tập, calo và thông số đo của ngày này"><i class="far fa-trash-alt"></i> Xóa tất</button>
        </div>
      `;

      // Auto-save Net Calo on input
      const netInp = cell.querySelector("#cal-edit-net-inp");
      netInp.addEventListener("input", () => {
        const v = netInp.value.trim();
        day.manualNet = v === "" ? null : Math.round(Number(v) || 0);
        Store.save();
        this.updateSummaryBarOnly();
      });

      // Auto-save Label on input
      const lblInp = cell.querySelector("#cal-edit-label-inp");
      lblInp.addEventListener("input", () => {
        day.label = lblInp.value;
        Store.save();
      });

      // Auto-save reps / sets
      cell.querySelectorAll(".cal-w-sets").forEach((inp) => {
        inp.addEventListener("input", () => {
          const idx = Number(inp.dataset.idx);
          day.workouts[idx].sets = Math.max(1, Number(inp.value) || 1);
          day.workouts[idx].customKcal = null;
          Store.save();
          this.updateSummaryBarOnly();
        });
      });
      cell.querySelectorAll(".cal-w-reps").forEach((inp) => {
        inp.addEventListener("input", () => {
          const idx = Number(inp.dataset.idx);
          day.workouts[idx].reps = Math.max(0, Number(inp.value) || 0);
          day.workouts[idx].customKcal = null;
          Store.save();
          this.updateSummaryBarOnly();
        });
      });

      // Delete workout
      cell.querySelectorAll("[data-del-idx]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const idx = Number(btn.dataset.delIdx);
          day.workouts.splice(idx, 1);
          Store.save();
          this.render();
        });
      });

      // Add workout
      cell.querySelector("#cal-add-ex-btn").addEventListener("click", (e) => {
        e.stopPropagation();
        const selVal = cell.querySelector("#cal-add-ex-sel").value;
        if (!selVal) return;
        const sets = Math.max(1, Number(cell.querySelector("#cal-add-sets").value) || 3);
        const reps = Math.max(1, Number(cell.querySelector("#cal-add-reps").value) || 12);
        day.workouts.push({ exerciseId: selVal, reps, sets, customKcal: null });
        Store.save();
        this.render();
      });

      // Track metrics dialog
      cell.querySelector("#cal-track-btn").addEventListener("click", (e) => {
        e.stopPropagation();
        this.openTrackMetricsModal(dateStr);
      });

      // Jump to Calo Tab
      cell.querySelector("#cal-open-calo-btn").addEventListener("click", (e) => {
        e.stopPropagation();
        this.editingDate = null;
        window.YOYGCalo.setDate(dateStr);
        window.YOYGApp.switchTab("calo");
      });

      // Clear workout data only (strength + cardio)
      cell.querySelector("#cal-clear-workouts-btn").addEventListener("click", (e) => {
        e.stopPropagation();
        day.workouts = [];
        day.cardios = [];
        day.workoutMinutes = null;
        Store.save();
        this.render();
        if (window.YOYGCalo) window.YOYGCalo.render();
      });

      // Clear all day data (workouts + cardio + foods + manualNet + label + metrics)
      cell.querySelector("#cal-clear-all-btn").addEventListener("click", (e) => {
        e.stopPropagation();
        day.workouts = [];
        day.cardios = [];
        day.workoutMinutes = null;
        day.foods = [];
        day.manualNet = null;
        day.label = "";
        day.metrics = null;
        Store.save();
        this.render();
        if (window.YOYGCalo) window.YOYGCalo.render();
        if (window.YOYGAnalytics) window.YOYGAnalytics.renderAll();
      });
    },

    updateSummaryBarOnly() {
      const daysInMonth = new Date(this.year, this.month + 1, 0).getDate();
      let loggedDays = 0, workoutDays = 0, sumNet = 0, negDays = 0, posDays = 0;
      for (let d = 1; d <= daysInMonth; d++) {
        const dateStr = `${this.year}-${pad2(this.month + 1)}-${pad2(d)}`;
        const sum = window.YOYGCalo.computeDaySummary(dateStr);
        if (sum.hasData) {
          loggedDays++;
          sumNet += sum.net;
          if (sum.net <= 0) negDays++;
          else posDays++;
        }
        if (sum.workoutNames.length > 0) workoutDays++;
      }
      document.getElementById("cal-summary-bar").innerHTML = `
        <div class="cal-stat-pill"><i class="fas fa-clipboard-list"></i> Ngày có dữ liệu: <strong>${loggedDays}</strong></div>
        <div class="cal-stat-pill"><i class="fas fa-dumbbell"></i> Ngày có tập: <strong>${workoutDays}</strong></div>
        <div class="cal-stat-pill"><i class="fas fa-arrow-down" style="color:#3fb950"></i> Ngày âm calo: <strong style="color:#3fb950">${negDays}</strong> · <i class="fas fa-arrow-up" style="color:#d29922"></i> Ngày dương: <strong style="color:#d29922">${posDays}</strong></div>
        <div class="cal-stat-pill"><i class="fas fa-balance-scale"></i> Tổng Net tháng: <strong>${sumNet > 0 ? "+" : ""}${sumNet} kcal</strong></div>
      `;
    },
  };

  window.YOYGCalendar = CalendarUI;
})();
