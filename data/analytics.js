(function () {
  const Store = window.YOYGStore;
  const Hall = window.HallBWP;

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

  const SERIES_COLORS = [
    "#4493f8", "#3fb950", "#f85149", "#d29922", "#a371f7",
    "#39c5cf", "#f97316", "#db61a2", "#56d364", "#e3b341",
  ];

  const AnalyticsUI = {
    checkedMetrics: new Set(),
    _initializedMetricsSet: false,
    bwpTab: "weight",         // "weight" | "lifestyle"
    bwpChartTab: "Weight",    // "Weight" | "BFP" | "Energy" | "Tabular"
    bwpUnits: "kcal",         // "kcal" | "kj"
    bwpAdvOpen: true,
    bwpPage: 1,
    bwpPageSize: 15,
    bwpLastResult: null,
    _bwpSeeded: false,
    _lastMetricsPoints: [],
    _lastBwpHoverPts: [],
    bwpActTargetId: null,
    bwpActDraftRows: [],
    bwpActMemory: {},

    numVal(id, fallback) {
      const el = document.getElementById(id);
      return Hall.numOr(el ? el.value : undefined, fallback);
    },

    formatIsoDateOffset(days) {
      const dt = new Date();
      dt.setHours(0, 0, 0, 0);
      dt.setDate(dt.getDate() + (Number(days) || 0));
      const y = dt.getFullYear();
      const m = String(dt.getMonth() + 1).padStart(2, "0");
      const d = String(dt.getDate()).padStart(2, "0");
      return `${y}-${m}-${d}`;
    },

    syncGoalDateFromDays() {
      const dateEl = document.getElementById("bwp-goal-date");
      if (!dateEl) return;
      const days = Math.max(1, Math.round(this.numVal("bwp-goal-days", 180)));
      dateEl.value = this.formatIsoDateOffset(days);
    },

    init() {
      this.bindFormula2And3();
      this.bindHallBWP();
      this.renderAll();

      const metricsCanvas = document.getElementById("body-metrics-canvas");
      if (metricsCanvas) {
        metricsCanvas.addEventListener("mousemove", (e) => this.handleMetricsHover(e));
        metricsCanvas.addEventListener("mouseleave", () => {
          const tt = document.getElementById("metrics-chart-tooltip");
          if (tt) tt.style.display = "none";
        });
      }
      window.addEventListener("resize", () => {
        if (document.getElementById("panel-analytics")?.classList.contains("active")) {
          this.renderMetricsChart();
          this.renderBwpChart();
        }
      });
    },

    onShow() {
      this.seedFromLatestProfile();
      this.renderAll();
    },

    renderAll() {
      this.renderMetricsSection();
      this.updateFormula2();
      this.updateFormula3();
      this.runBwp();
    },

    // =========================================================================
    // 1. MULTI-LINE BODY METRICS TRACKING CHART
    // =========================================================================
    collectMetricsSeries() {
      const days = (Store && Store.data && Store.data.days) || {};
      const dates = Object.keys(days)
        .filter((d) => days[d] && days[d].metrics && typeof days[d].metrics === "object" && Object.keys(days[d].metrics).length > 0)
        .sort();

      const metricMeta = new Map();
      for (const d of dates) {
        const mObj = days[d].metrics;
        for (const name of Object.keys(mObj)) {
          const entry = mObj[name];
          const val = entry && typeof entry === "object" ? Number(entry.value) : Number(entry);
          const unit = (entry && typeof entry === "object" && entry.unit) || "";
          if (!Number.isFinite(val)) continue;
          if (!metricMeta.has(name)) {
            metricMeta.set(name, { name, unit, points: [] });
          }
          metricMeta.get(name).points.push({ date: d, value: val, unit });
        }
      }
      return { dates, seriesList: Array.from(metricMeta.values()) };
    },

    renderMetricsSection() {
      const { dates, seriesList } = this.collectMetricsSeries();
      const box = document.getElementById("body-metrics-checkboxes");
      if (!box) return;

      if (!this._initializedMetricsSet && seriesList.length) {
        seriesList.forEach((s) => this.checkedMetrics.add(s.name));
        this._initializedMetricsSet = true;
      } else {
        // Auto-include newly discovered metric names on first appearance
        for (const s of seriesList) {
          if (!this._knownMetricsSeen) this._knownMetricsSeen = new Set();
          if (!this._knownMetricsSeen.has(s.name)) {
            this.checkedMetrics.add(s.name);
            this._knownMetricsSeen.add(s.name);
          }
        }
      }

      if (!seriesList.length) {
        box.innerHTML = '<span style="color:var(--text-muted);font-size:12px;">Chưa có dữ liệu đo cơ thể từ Lịch (vào Tab Lịch tập -> bấm ngày -> Track để ghi thông số).</span>';
      } else {
        box.innerHTML = seriesList.map((s, idx) => {
          const color = SERIES_COLORS[idx % SERIES_COLORS.length];
          const checked = this.checkedMetrics.has(s.name) ? "checked" : "";
          const latest = s.points[s.points.length - 1];
          return `
            <label class="metric-chk-pill" style="--mc:${color}">
              <input type="checkbox" value="${escHtml(s.name)}" ${checked} />
              <span class="metric-swatch" style="background:${color}"></span>
              <span>${escHtml(s.name)}</span>
              <small style="color:var(--text-muted)">(${latest.value}${latest.unit ? " " + escHtml(latest.unit) : ""})</small>
            </label>
          `;
        }).join("");

        box.querySelectorAll("input[type='checkbox']").forEach((cb) => {
          cb.addEventListener("change", () => {
            if (cb.checked) this.checkedMetrics.add(cb.value);
            else this.checkedMetrics.delete(cb.value);
            this.renderMetricsChart();
          });
        });
      }
      this.renderMetricsChart(dates, seriesList);
    },

    renderMetricsChart(preDates, preSeries) {
      const canvas = document.getElementById("body-metrics-canvas");
      if (!canvas) return;
      const data = preDates && preSeries ? { dates: preDates, seriesList: preSeries } : this.collectMetricsSeries();
      const { dates, seriesList } = data;
      const activeSeries = seriesList.filter((s) => this.checkedMetrics.has(s.name));

      const rect = canvas.parentElement.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(320, Math.floor(rect.width - 2));
      const h = 250;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = w + "px";
      canvas.style.height = h + "px";
      const ctx = canvas.getContext("2d");
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);
      this._lastMetricsPoints = [];

      if (!dates.length || !activeSeries.length) {
        ctx.fillStyle = "#8d96a0";
        ctx.font = "12.5px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(
          !dates.length
            ? "Chưa có dữ liệu đo theo ngày để vẽ biểu đồ."
            : "Hãy tích chọn ít nhất 1 thông số bên dưới để vẽ đường biểu diễn.",
          w / 2,
          h / 2
        );
        return;
      }

      const pad = { l: 48, r: 18, t: 16, b: 28 };
      const plotW = w - pad.l - pad.r;
      const plotH = h - pad.t - pad.b;

      let yMin = Infinity;
      let yMax = -Infinity;
      for (const s of activeSeries) {
        for (const pt of s.points) {
          if (pt.value < yMin) yMin = pt.value;
          if (pt.value > yMax) yMax = pt.value;
        }
      }
      if (yMin === yMax) {
        yMin -= 2;
        yMax += 2;
      } else {
        const margin = (yMax - yMin) * 0.1;
        yMin -= margin;
        yMax += margin;
      }

      // Grid lines
      ctx.strokeStyle = "#21262d";
      ctx.lineWidth = 1;
      ctx.font = "11px ui-monospace, Consolas, monospace";
      ctx.fillStyle = "#8d96a0";
      ctx.textAlign = "right";
      const ySteps = 5;
      for (let i = 0; i <= ySteps; i++) {
        const y = pad.t + (plotH * i) / ySteps;
        const val = yMax - ((yMax - yMin) * i) / ySteps;
        ctx.beginPath();
        ctx.moveTo(pad.l, y);
        ctx.lineTo(w - pad.r, y);
        ctx.stroke();
        ctx.fillText(round1(val), pad.l - 6, y + 4);
      }

      const xForDate = (d) => {
        if (dates.length === 1) return pad.l + plotW / 2;
        const idx = dates.indexOf(d);
        return pad.l + (idx / (dates.length - 1)) * plotW;
      };
      const yForVal = (v) => pad.t + ((yMax - v) / (yMax - yMin)) * plotH;

      // X-axis labels (up to 7 evenly spaced)
      ctx.textAlign = "center";
      const step = Math.max(1, Math.ceil(dates.length / 7));
      for (let i = 0; i < dates.length; i += step) {
        const x = xForDate(dates[i]);
        ctx.fillText(dates[i].slice(5), x, h - 8);
      }
      if (dates.length > 1 && (dates.length - 1) % step !== 0) {
        ctx.fillText(dates[dates.length - 1].slice(5), xForDate(dates[dates.length - 1]), h - 8);
      }

      // Lines & markers
      seriesList.forEach((s, sIdx) => {
        if (!this.checkedMetrics.has(s.name)) return;
        const color = SERIES_COLORS[sIdx % SERIES_COLORS.length];
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        s.points.forEach((pt, pi) => {
          const x = xForDate(pt.date);
          const y = yForVal(pt.value);
          if (pi === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
          this._lastMetricsPoints.push({ x, y, name: s.name, date: pt.date, value: pt.value, unit: pt.unit, color });
        });
        ctx.stroke();

        ctx.fillStyle = color;
        for (const pt of s.points) {
          const x = xForDate(pt.date);
          const y = yForVal(pt.value);
          ctx.beginPath();
          ctx.arc(x, y, 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
      });
    },

    handleMetricsHover(e) {
      const canvas = document.getElementById("body-metrics-canvas");
      const tt = document.getElementById("metrics-chart-tooltip");
      if (!canvas || !tt || !this._lastMetricsPoints.length) return;
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;

      let best = null;
      let bestDist = 24;
      for (const p of this._lastMetricsPoints) {
        const d = Math.hypot(p.x - mx, p.y - my);
        if (d < bestDist) {
          bestDist = d;
          best = p;
        }
      }
      if (!best) {
        tt.style.display = "none";
        return;
      }
      tt.innerHTML = `<span style="color:${best.color};font-weight:700;">${escHtml(best.name)}</span>: <strong>${best.value} ${escHtml(best.unit)}</strong> <span style="color:var(--text-muted)">(${best.date})</span>`;
      tt.style.left = Math.min(rect.width - 170, Math.max(8, best.x + 10)) + "px";
      tt.style.top = Math.max(6, best.y - 26) + "px";
      tt.style.display = "block";
    },

    // =========================================================================
    // 2. FORMULA 2 (5-10% TIMEFRAME) & FORMULA 3 (% BODY FAT TARGET)
    // =========================================================================
    seedFromLatestProfile() {
      const p = (Store && Store.data && Store.data.profile) || {};
      const { seriesList } = this.collectMetricsSeries();
      const latestMetric = (key) => {
        const found = seriesList.find((s) => s.name.toLowerCase() === key.toLowerCase());
        return found ? found.points[found.points.length - 1].value : null;
      };
      const curW = latestMetric("Cân nặng") || p.weightKg || 70;
      const curBf = latestMetric("% Mỡ") || p.bodyFatPct || 20;

      const f2W = document.getElementById("f2-weight");
      const f3W = document.getElementById("f3-weight");
      const f3Bf = document.getElementById("f3-bf-cur");
      if (f2W && !f2W.dataset.userEdited) f2W.value = curW;
      if (f3W && !f3W.dataset.userEdited) f3W.value = curW;
      if (f3Bf && !f3Bf.dataset.userEdited) f3Bf.value = curBf;

      if (!this._bwpSeeded) {
        this._bwpSeeded = true;
        this.applyProfileToBwp(false);
      }
    },

    applyProfileToBwp(includeCustomBodyComp) {
      const p = (Store && Store.data && Store.data.profile) || {};
      const { seriesList } = this.collectMetricsSeries();
      const latestMetric = (key) => {
        const found = seriesList.find((s) => s.name.toLowerCase() === key.toLowerCase());
        return found ? found.points[found.points.length - 1].value : null;
      };
      const curW = latestMetric("Cân nặng") || p.weightKg || 70;
      const curBf = latestMetric("% Mỡ") || p.bodyFatPct;
      const curH = latestMetric("Chiều cao") || p.heightCm || 165;

      document.getElementById("bwp-weight").value = curW;
      document.getElementById("bwp-sex").value = p.gender === "female" ? "Female" : "Male";
      document.getElementById("bwp-age").value = p.age || 26;
      document.getElementById("bwp-height").value = curH;
      document.getElementById("bwp-goal-weight").value = p.targetWeightKg || Math.max(40, round1(curW - 5));
      this.syncGoalDateFromDays();

      if (includeCustomBodyComp) {
        if (Number.isFinite(Number(curBf)) && Number(curBf) > 0) {
          document.getElementById("bwp-bfp-mode").value = "Custom";
          document.getElementById("bwp-bfp").value = round1(curBf);
        }
        if (Number.isFinite(Number(p.rmr)) && Number(p.rmr) >= 500) {
          document.getElementById("bwp-rmr-mode").value = "Custom";
          document.getElementById("bwp-rmr").value = Math.round(p.rmr);
        }
      }
      this.syncBwpDerivedInputs();
    },

    bindFormula2And3() {
      ["f2-weight", "f2-loss-pct", "f2-rate-pct"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
          el.addEventListener("input", () => {
            el.dataset.userEdited = "1";
            this.updateFormula2();
          });
        }
      });
      document.querySelectorAll("[data-f2-preset]").forEach((btn) => {
        btn.addEventListener("click", () => {
          document.getElementById("f2-loss-pct").value = btn.dataset.f2Preset;
          this.updateFormula2();
        });
      });

      ["f3-weight", "f3-bf-cur", "f3-bf-goal"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
          el.addEventListener("input", () => {
            el.dataset.userEdited = "1";
            if (id === "f3-bf-goal") {
              const presetEl = document.getElementById("f3-bf-preset");
              if (presetEl) presetEl.value = "";
            }
            this.updateFormula3();
          });
        }
      });
      const f3Preset = document.getElementById("f3-bf-preset");
      if (f3Preset) {
        f3Preset.addEventListener("change", () => {
          if (!f3Preset.value) return;
          const goalEl = document.getElementById("f3-bf-goal");
          if (goalEl) {
            goalEl.value = f3Preset.value;
            goalEl.dataset.userEdited = "1";
          }
          this.updateFormula3();
        });
      }
      const applyBtn = document.getElementById("btn-f3-apply-hall");
      if (applyBtn) {
        applyBtn.addEventListener("click", () => {
          const w0 = Number(document.getElementById("f3-weight").value) || 70;
          const bf0 = Number(document.getElementById("f3-bf-cur").value) || 20;
          const bfGoal = Number(document.getElementById("f3-bf-goal").value) || 15;
          const lbm = w0 * (1 - bf0 / 100);
          const targetW = round1(lbm / (1 - bfGoal / 100));
          document.getElementById("bwp-weight").value = w0;
          document.getElementById("bwp-bfp-mode").value = "Custom";
          document.getElementById("bwp-bfp").value = bf0;
          document.getElementById("bwp-bfp").readOnly = false;
          document.getElementById("bwp-goal-weight").value = targetW;
          this.bwpTab = "weight";
          this.syncBwpModeTabs();
          this.runBwp();
        });
      }
    },

    updateFormula2() {
      const w0 = Math.max(20, Number(document.getElementById("f2-weight").value) || 70);
      const lossPct = Math.max(0.5, Math.min(50, Number(document.getElementById("f2-loss-pct").value) || 10));
      const ratePct = Math.max(0.1, Math.min(3, Number(document.getElementById("f2-rate-pct").value) || 0.75));

      const calcRow = (pct) => {
        const lossKg = round1(w0 * (pct / 100));
        const targetW = round1(w0 - lossKg);
        const wkRateKg = w0 * (ratePct / 100);
        const weeksLin = round1(lossKg / wkRateKg);
        const weeksComp = round1(Math.log(targetW / w0) / Math.log(1 - ratePct / 100));
        const daysEst = Math.round(weeksLin * 7);
        return { pct, lossKg, targetW, weeksLin, weeksComp, daysEst };
      };

      const rows = [calcRow(5), calcRow(10)];
      if (lossPct !== 5 && lossPct !== 10) rows.push(calcRow(lossPct));

      document.getElementById("f2-result-tbody").innerHTML = rows.map((r) => `
        <tr class="${r.pct === lossPct ? "row-highlight" : ""}">
          <td><strong>${r.pct}%</strong></td>
          <td class="num">${r.lossKg} kg</td>
          <td class="num">${r.targetW} kg</td>
          <td class="num"><strong>${r.weeksLin}</strong> (lũy tiến: ${r.weeksComp})</td>
          <td class="num">${r.daysEst} ngày</td>
        </tr>
      `).join("");
    },

    updateFormula3() {
      const w0 = Math.max(20, Number(document.getElementById("f3-weight").value) || 70);
      const bf0 = Math.max(3, Math.min(60, Number(document.getElementById("f3-bf-cur").value) || 20));
      const bfGoal = Math.max(3, Math.min(50, Number(document.getElementById("f3-bf-goal").value) || 15));

      const fatCur = round1((w0 * bf0) / 100);
      const lbm = round1(w0 - fatCur);
      const targetW = round1(lbm / (1 - bfGoal / 100));
      const diffKg = round1(w0 - targetW);
      const diffLabel = diffKg >= 0 ? `Cần giảm <strong>${diffKg} kg</strong>` : `Cần tăng <strong>${Math.abs(diffKg)} kg</strong>`;

      document.getElementById("f3-result-box").innerHTML = `
        <table class="data-table compact-grid-table">
          <tbody>
            <tr><td>Khối mỡ hiện tại</td><td class="num"><strong>${fatCur} kg</strong></td></tr>
            <tr><td>Khối cơ nạc (LBM)</td><td class="num"><strong>${lbm} kg</strong></td></tr>
            <tr><td>Cân nặng mục tiêu (@ ${bfGoal}% mỡ)</td><td class="num" style="color:var(--accent);"><strong>${targetW} kg</strong></td></tr>
            <tr><td>Chênh lệch cân nặng</td><td class="num" style="color:var(--green);">${diffLabel}</td></tr>
          </tbody>
        </table>
      `;
    },

    // =========================================================================
    // 3. ORIGINAL KEVIN HALL / NIDDK BODY WEIGHT PLANNER
    // =========================================================================
    bindHallBWP() {
      const rerunIds = [
        "bwp-weight", "bwp-sex", "bwp-age", "bwp-height", "bwp-pal",
        "bwp-uncertainty", "bwp-carb-pct", "bwp-sodium", "bwp-bfp", "bwp-rmr",
        "bwp-goal-weight", "bwp-goal-days", "bwp-act-chg-goal", "bwp-act-chg-maint",
        "bwp-sim-days",
        "bwp-c1-on", "bwp-c1-ramp", "bwp-c1-day", "bwp-c1-cals", "bwp-c1-act", "bwp-c1-carb", "bwp-c1-sodium",
        "bwp-c2-on", "bwp-c2-ramp", "bwp-c2-day", "bwp-c2-cals", "bwp-c2-act", "bwp-c2-carb", "bwp-c2-sodium",
      ];
      rerunIds.forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener("change", () => {
          if (id === "bwp-goal-days") {
            this.syncGoalDateFromDays();
          }
          this.syncBwpDerivedInputs();
          this.runBwp();
        });
      });

      const goalDateEl = document.getElementById("bwp-goal-date");
      if (goalDateEl) {
        this.syncGoalDateFromDays();
        goalDateEl.addEventListener("change", () => {
          if (!goalDateEl.value) return;
          const parts = goalDateEl.value.split("-").map(Number);
          if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return;
          const targetDt = new Date(parts[0], parts[1] - 1, parts[2]);
          const todayDt = new Date();
          todayDt.setHours(0, 0, 0, 0);
          const diffDays = Math.max(1, Math.min(1825, Math.round((targetDt.getTime() - todayDt.getTime()) / 86400000)));
          document.getElementById("bwp-goal-days").value = diffDays;
          this.runBwp();
        });
      }

      const syncProfileBtn = document.getElementById("btn-bwp-sync-profile");
      if (syncProfileBtn) {
        syncProfileBtn.addEventListener("click", () => {
          this.applyProfileToBwp(true);
          this.runBwp();
        });
      }

      ["bwp-bfp-mode", "bwp-rmr-mode", "bwp-c1-sodium-mode", "bwp-c2-sodium-mode"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
          el.addEventListener("change", () => {
            this.syncBwpDerivedInputs();
            this.runBwp();
          });
        }
      });

      document.getElementById("bwp-adv-toggle").addEventListener("click", () => {
        this.bwpAdvOpen = !this.bwpAdvOpen;
        document.getElementById("bwp-adv-toggle").textContent = `Advanced Controls: ${this.bwpAdvOpen ? "ON" : "OFF"}`;
        document.getElementById("bwp-adv-fields").style.display = this.bwpAdvOpen ? "block" : "none";
      });

      document.querySelectorAll("[data-bwp-mode-tab]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.bwpTab = btn.dataset.bwpModeTab;
          this.syncBwpModeTabs();
          this.runBwp();
        });
      });

      document.querySelectorAll("[data-bwp-unit]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.bwpUnits = btn.dataset.bwpUnit;
          document.querySelectorAll("[data-bwp-unit]").forEach((b) => b.classList.toggle("active", b === btn));
          this.renderBwpOutputs();
        });
      });

      document.querySelectorAll("[data-bwp-chart-tab]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.bwpChartTab = btn.dataset.bwpChartTab;
          document.querySelectorAll("[data-bwp-chart-tab]").forEach((b) => b.classList.toggle("active", b === btn));
          this.renderBwpChartOrTable();
        });
      });

      document.getElementById("btn-bwp-pal-est").addEventListener("click", () => {
        document.getElementById("modal-bwp-pal").style.display = "flex";
        this.updatePalPreview();
      });
      ["bwp-pal-work", "bwp-pal-leisure"].forEach((id) => {
        document.getElementById(id).addEventListener("change", () => this.updatePalPreview());
      });
      document.getElementById("btn-bwp-pal-apply").addEventListener("click", () => {
        const w = document.getElementById("bwp-pal-work").value;
        const l = document.getElementById("bwp-pal-leisure").value;
        const val = Hall.PAL_MATRIX[`${l}|${w}`] || 1.6;
        document.getElementById("bwp-pal").value = val;
        document.getElementById("modal-bwp-pal").style.display = "none";
        this.syncBwpDerivedInputs();
        this.runBwp();
      });

      document.getElementById("btn-bwp-export-csv").addEventListener("click", () => {
        if (!this.bwpLastResult || !this.bwpLastResult.csv) return;
        const blob = new Blob([this.bwpLastResult.csv], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "hall_body_weight_planner.csv";
        a.click();
        URL.revokeObjectURL(url);
      });

      document.getElementById("bwp-tbl-prev").addEventListener("click", () => {
        if (this.bwpPage > 1) {
          this.bwpPage--;
          this.renderBwpTable();
        }
      });
      document.getElementById("bwp-tbl-next").addEventListener("click", () => {
        if (!this.bwpLastResult) return;
        const maxP = Math.ceil(this.bwpLastResult.rows.length / this.bwpPageSize);
        if (this.bwpPage < maxP) {
          this.bwpPage++;
          this.renderBwpTable();
        }
      });

      const bwpCanvas = document.getElementById("bwp-chart-canvas");
      if (bwpCanvas) {
        bwpCanvas.addEventListener("mousemove", (e) => this.handleBwpChartHover(e));
        bwpCanvas.addEventListener("mouseleave", () => {
          const tt = document.getElementById("bwp-chart-tooltip");
          if (tt) tt.style.display = "none";
        });
      }

      this.bindActChangeModal();
    },

    bindActChangeModal() {
      document.querySelectorAll("[data-bwp-act-est]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.openActChangeModal(btn.dataset.bwpActEst);
        });
      });

      const addBtn = document.getElementById("btn-bwp-act-add");
      if (addBtn) {
        addBtn.addEventListener("click", () => {
          this.bwpActDraftRows.push({ sign: 1, met: 4.3, durationMin: 30, frequency: 3, perDays: 7 });
          this.renderActChangeRows();
        });
      }

      const applyBtn = document.getElementById("btn-bwp-act-apply");
      if (applyBtn) {
        applyBtn.addEventListener("click", () => {
          if (!this.bwpActTargetId) return;
          const pct = Hall.computeActivityChangePct(this.readBwpBaseline(), this.bwpActDraftRows);
          this.bwpActMemory[this.bwpActTargetId] = this.bwpActDraftRows.map((r) => Object.assign({}, r));
          const targetEl = document.getElementById(this.bwpActTargetId);
          if (targetEl) targetEl.value = pct;
          document.getElementById("modal-bwp-act-change").style.display = "none";
          this.runBwp();
        });
      }
    },

    openActChangeModal(targetInputId) {
      this.bwpActTargetId = targetInputId;
      const saved = this.bwpActMemory[targetInputId];
      this.bwpActDraftRows =
        Array.isArray(saved) && saved.length
          ? saved.map((r) => Object.assign({}, r))
          : [{ sign: 1, met: 4.3, durationMin: 30, frequency: 5, perDays: 7 }];
      this.renderActChangeRows();
      document.getElementById("modal-bwp-act-change").style.display = "flex";
    },

    renderActChangeRows() {
      const container = document.getElementById("bwp-act-rows");
      if (!container) return;
      const actOpts = Hall.ACTIVITY_METS || [];
      const durations = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 75, 90, 120];
      const freqs = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

      container.innerHTML = this.bwpActDraftRows
        .map((row, idx) => {
          const actHtml = actOpts
            .map((a) => `<option value="${a.met}" ${Number(row.met) === a.met ? "selected" : ""}>${escHtml(a.name)} (${a.met} MET)</option>`)
            .join("");
          const durHtml = durations
            .map((d) => `<option value="${d}" ${Number(row.durationMin) === d ? "selected" : ""}>${d}</option>`)
            .join("");
          const freqHtml = freqs
            .map((f) => `<option value="${f}" ${Number(row.frequency) === f ? "selected" : ""}>${f}</option>`)
            .join("");
          return `
            <div class="bwp-act-row" data-act-row="${idx}">
              <select data-act-field="sign">
                <option value="1" ${Number(row.sign) >= 0 ? "selected" : ""}>Thêm (+)</option>
                <option value="-1" ${Number(row.sign) < 0 ? "selected" : ""}>Bớt (−)</option>
              </select>
              <select data-act-field="met">${actHtml}</select>
              <span>trong</span>
              <select data-act-field="durationMin">${durHtml}</select>
              <span>phút,</span>
              <select data-act-field="frequency">${freqHtml}</select>
              <span>lần /</span>
              <select data-act-field="perDays">
                <option value="1" ${Number(row.perDays) === 1 ? "selected" : ""}>ngày</option>
                <option value="7" ${Number(row.perDays) !== 1 ? "selected" : ""}>tuần</option>
              </select>
              <button type="button" class="del-row-btn" data-act-del="${idx}" title="Xóa dòng"><i class="far fa-trash-alt"></i></button>
            </div>
          `;
        })
        .join("");

      container.querySelectorAll(".bwp-act-row").forEach((rowEl) => {
        const idx = Number(rowEl.dataset.actRow);
        rowEl.querySelectorAll("[data-act-field]").forEach((sel) => {
          sel.addEventListener("change", () => {
            this.bwpActDraftRows[idx][sel.dataset.actField] = Number(sel.value);
            this.updateActChangePreview();
          });
        });
      });

      container.querySelectorAll("[data-act-del]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = Number(btn.dataset.actDel);
          this.bwpActDraftRows.splice(idx, 1);
          this.renderActChangeRows();
        });
      });

      this.updateActChangePreview();
    },

    updateActChangePreview() {
      const previewEl = document.getElementById("bwp-act-preview");
      if (!previewEl) return;
      const pct = Hall.computeActivityChangePct(this.readBwpBaseline(), this.bwpActDraftRows);
      const signStr = pct > 0 ? `+${pct}%` : `${pct}%`;
      previewEl.innerHTML = `Thay đổi tương đương: <strong>${signStr}</strong> so với vận động nền`;
    },

    updatePalPreview() {
      const w = document.getElementById("bwp-pal-work").value;
      const l = document.getElementById("bwp-pal-leisure").value;
      const val = Hall.PAL_MATRIX[`${l}|${w}`] || 1.6;
      document.getElementById("bwp-pal-preview").textContent = `PAL ước tính = ${val}`;
    },

    syncBwpModeTabs() {
      document.querySelectorAll("[data-bwp-mode-tab]").forEach((b) => {
        b.classList.toggle("active", b.dataset.bwpModeTab === this.bwpTab);
      });
      document.getElementById("bwp-panel-goal").style.display = this.bwpTab === "weight" ? "grid" : "none";
      document.getElementById("bwp-panel-lifestyle").style.display = this.bwpTab === "lifestyle" ? "grid" : "none";
    },

    syncBwpDerivedInputs() {
      const base = this.readBwpBaseline();
      const bfpAuto = document.getElementById("bwp-bfp-mode").value === "Estimated";
      const bfpInp = document.getElementById("bwp-bfp");
      bfpInp.readOnly = bfpAuto;
      if (bfpAuto) bfpInp.value = round1(base.getBFP());

      const rmrAuto = document.getElementById("bwp-rmr-mode").value === "Estimated";
      const rmrInp = document.getElementById("bwp-rmr");
      rmrInp.readOnly = rmrAuto;
      if (rmrAuto) rmrInp.value = Math.round(base.getRMR());

      const c1Auto = document.getElementById("bwp-c1-sodium-mode").value === "Estimated";
      const c1Na = document.getElementById("bwp-c1-sodium");
      c1Na.readOnly = c1Auto;
      if (c1Auto) {
        c1Na.value = Math.round(base.proportionalSodium(this.numVal("bwp-c1-cals", 2000)));
      }

      const c2Auto = document.getElementById("bwp-c2-sodium-mode").value === "Estimated";
      const c2Na = document.getElementById("bwp-c2-sodium");
      c2Na.readOnly = c2Auto;
      if (c2Auto) {
        c2Na.value = Math.round(base.proportionalSodium(this.numVal("bwp-c2-cals", 2500)));
      }
    },

    readBwpBaseline() {
      const bfpCalc = document.getElementById("bwp-bfp-mode").value === "Estimated";
      const rmrCalc = document.getElementById("bwp-rmr-mode").value === "Estimated";
      return new Hall.Baseline({
        isMale: document.getElementById("bwp-sex").value === "Male",
        age: this.numVal("bwp-age", 26),
        height: this.numVal("bwp-height", 160),
        weight: this.numVal("bwp-weight", 70),
        pal: this.numVal("bwp-pal", 1.6),
        carbIntakePct: this.numVal("bwp-carb-pct", 50),
        sodium: this.numVal("bwp-sodium", 4000),
        bfpCalc,
        bfp: this.numVal("bwp-bfp", 23.1),
        rmrCalc,
        rmr: this.numVal("bwp-rmr", 1576),
      });
    },

    runBwp() {
      if (!Hall) return;
      const errEl = document.getElementById("bwp-error-msg");
      errEl.textContent = "";
      this.syncBwpDerivedInputs();

      const base = this.readBwpBaseline();
      const baseOpts = {
        isMale: base.isMale,
        age: base.age,
        height: base.height,
        weight: base.weight,
        pal: base.pal,
        carbIntakePct: base.carbIntakePct,
        sodium: base.sodium,
        bfpCalc: base.bfpCalc,
        bfp: base.bfp,
        rmrCalc: base.rmrCalc,
        rmr: base.rmr,
      };
      const simLength = Math.max(14, Math.min(1825, parseInt(document.getElementById("bwp-sim-days").value, 10) || 365));
      const uncertaintyPct = this.numVal("bwp-uncertainty", 0);

      try {
        if (this.bwpTab === "weight") {
          const goalTime = Math.max(1, parseInt(document.getElementById("bwp-goal-days").value, 10) || 180);
          if (goalTime >= simLength) {
            document.getElementById("bwp-sim-days").value = goalTime + 14;
          }
          this.bwpLastResult = Hall.simulateGoalWeight({
            baseline: baseOpts,
            goalWeight: this.numVal("bwp-goal-weight", 60),
            goalTime,
            goalActChangePct: this.numVal("bwp-act-chg-goal", 0),
            maintActChangePct: this.numVal("bwp-act-chg-maint", 0),
            simLength: Math.max(goalTime + 1, simLength),
            uncertaintyPct,
          });
        } else {
          this.bwpLastResult = Hall.simulateLifestyle({
            baseline: baseOpts,
            change1: {
              on: document.getElementById("bwp-c1-on").checked,
              rampon: document.getElementById("bwp-c1-ramp").checked,
              day: parseInt(document.getElementById("bwp-c1-day").value, 10) || 90,
              calories: this.numVal("bwp-c1-cals", 2000),
              actChangePct: this.numVal("bwp-c1-act", 0),
              carbPct: this.numVal("bwp-c1-carb", 50),
              sodiumAuto: document.getElementById("bwp-c1-sodium-mode").value === "Estimated",
              sodium: this.numVal("bwp-c1-sodium", 4000),
            },
            change2: {
              on: document.getElementById("bwp-c2-on").checked,
              rampon: document.getElementById("bwp-c2-ramp").checked,
              day: parseInt(document.getElementById("bwp-c2-day").value, 10) || 180,
              calories: this.numVal("bwp-c2-cals", 2500),
              actChangePct: this.numVal("bwp-c2-act", 0),
              carbPct: this.numVal("bwp-c2-carb", 50),
              sodiumAuto: document.getElementById("bwp-c2-sodium-mode").value === "Estimated",
              sodium: this.numVal("bwp-c2-sodium", 4000),
            },
            simLength,
            uncertaintyPct,
          });
        }
        this.bwpPage = 1;
        this.renderBwpOutputs();
      } catch (e) {
        errEl.textContent = e && e.message ? e.message : "Mục tiêu không hợp lệ.";
      }
    },

    renderBwpOutputs() {
      const res = this.bwpLastResult;
      if (!res) return;
      const mult = this.bwpUnits === "kj" ? 4.184 : 1;
      const unitLbl = this.bwpUnits === "kj" ? "kJ/ngày" : "kcal/ngày";

      document.getElementById("bwp-res-maint").textContent = `${Math.round(res.maintCals * mult).toLocaleString()} ${unitLbl}`;
      if (this.bwpTab === "weight") {
        document.getElementById("bwp-res-goal").textContent = `${Math.round((res.goalCals || 0) * mult).toLocaleString()} ${unitLbl}`;
        document.getElementById("bwp-res-goal-maint").textContent = `${Math.round((res.goalMaintCals || 0) * mult).toLocaleString()} ${unitLbl}`;
      }

      const hwEl = document.getElementById("bwp-healthy-range-hint");
      if (hwEl && res.healthyWeightRange) {
        hwEl.textContent = `BMI chuẩn (18.5–25): ${res.healthyWeightRange.low}–${res.healthyWeightRange.high} kg`;
      }

      const warnBox = document.getElementById("bwp-warning-box");
      if (warnBox) {
        if (Array.isArray(res.warnings) && res.warnings.length) {
          warnBox.innerHTML = res.warnings.map((w) => `<div><i class="fas fa-exclamation-triangle"></i> ${escHtml(w)}</div>`).join("");
          warnBox.style.display = "block";
        } else {
          warnBox.innerHTML = "";
          warnBox.style.display = "none";
        }
      }

      document.getElementById("bwp-init-w").textContent = res.initial.weight;
      document.getElementById("bwp-init-bf").textContent = res.initial.bfp;
      document.getElementById("bwp-init-bmi").textContent = res.initial.bmi;
      document.getElementById("bwp-fin-w").textContent = res.final.weight;
      document.getElementById("bwp-fin-bf").textContent = res.final.bfp;
      document.getElementById("bwp-fin-bmi").textContent = res.final.bmi;

      this.renderBwpChartOrTable();
    },

    renderBwpChartOrTable() {
      const chartWrap = document.getElementById("bwp-chart-wrap");
      const tableWrap = document.getElementById("bwp-table-wrap");
      if (this.bwpChartTab === "Tabular") {
        chartWrap.style.display = "none";
        tableWrap.style.display = "block";
        this.renderBwpTable();
      } else {
        chartWrap.style.display = "block";
        tableWrap.style.display = "none";
        this.renderBwpChart();
      }
    },

    renderBwpTable() {
      const res = this.bwpLastResult;
      if (!res) return;
      const total = res.rows.length;
      const maxP = Math.max(1, Math.ceil(total / this.bwpPageSize));
      this.bwpPage = Math.min(this.bwpPage, maxP);
      const start = (this.bwpPage - 1) * this.bwpPageSize;
      const slice = res.rows.slice(start, start + this.bwpPageSize);
      const mult = this.bwpUnits === "kj" ? 4.184 : 1;

      document.getElementById("bwp-tbl-body").innerHTML = slice.map((r) => `
        <tr>
          <td class="num">${r.day}</td>
          <td>${r.dateStr}</td>
          <td class="num"><strong>${r.weight}</strong></td>
          <td class="num">${r.lowWeight}–${r.highWeight}</td>
          <td class="num">${r.bfp}%</td>
          <td class="num">${r.bmi}</td>
          <td class="num">${r.fat}</td>
          <td class="num">${r.ffm}</td>
          <td class="num">${Math.round(r.intake * mult)}</td>
          <td class="num">${Math.round(r.expenditure * mult)}</td>
        </tr>
      `).join("");
      document.getElementById("bwp-tbl-page-info").textContent = `Trang ${this.bwpPage} / ${maxP}`;
    },

    handleBwpChartHover(e) {
      const tt = document.getElementById("bwp-chart-tooltip");
      const canvas = document.getElementById("bwp-chart-canvas");
      if (!tt || !canvas || !this._lastBwpHoverPts.length) return;
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      let best = null;
      let bestDist = Infinity;
      for (const pt of this._lastBwpHoverPts) {
        const d = Math.abs(pt.x - mx);
        if (d < bestDist) {
          bestDist = d;
          best = pt;
        }
      }
      if (!best || bestDist > 24) {
        tt.style.display = "none";
        return;
      }
      const mult = this.bwpUnits === "kj" ? 4.184 : 1;
      const unitLbl = this.bwpUnits === "kj" ? "kJ" : "kcal";
      const r = best.row;
      tt.innerHTML =
        `<strong>Ngày ${r.day} (${r.dateStr})</strong><br>` +
        `Cân nặng: ${r.weight} kg (${r.lowWeight}–${r.highWeight}) · Mỡ: ${r.bfp}%<br>` +
        `In: ${Math.round(r.intake * mult)} ${unitLbl} · TEE: ${Math.round(r.expenditure * mult)} ${unitLbl}`;
      tt.style.left = Math.min(Math.max(8, best.x + 12), Math.max(8, rect.width - 235)) + "px";
      tt.style.top = Math.max(6, best.y - 44) + "px";
      tt.style.display = "block";
    },

    renderBwpChart() {
      const canvas = document.getElementById("bwp-chart-canvas");
      const res = this.bwpLastResult;
      if (!canvas || !res || !res.rows.length) return;

      const rect = canvas.parentElement.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(320, Math.floor(rect.width - 4));
      const h = 250;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = w + "px";
      canvas.style.height = h + "px";
      const ctx = canvas.getContext("2d");
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      const rows = res.rows;
      const pad = { l: 50, r: 16, t: 18, b: 28 };
      const plotW = w - pad.l - pad.r;
      const plotH = h - pad.t - pad.b;

      const xForDay = (day) => pad.l + (day / Math.max(1, rows.length - 1)) * plotW;
      this._lastBwpHoverPts = [];

      let minY = Infinity, maxY = -Infinity;
      const mult = this.bwpUnits === "kj" ? 4.184 : 1;
      for (const r of rows) {
        if (this.bwpChartTab === "Weight") {
          minY = Math.min(minY, r.lowWeight);
          maxY = Math.max(maxY, r.highWeight);
        } else if (this.bwpChartTab === "BFP") {
          minY = Math.min(minY, r.lowBfp);
          maxY = Math.max(maxY, r.highBfp);
        } else {
          minY = Math.min(minY, r.intake * mult, r.expenditure * mult);
          maxY = Math.max(maxY, r.intake * mult, r.expenditure * mult);
        }
      }
      if (minY === maxY) { minY -= 2; maxY += 2; }
      else { const m = (maxY - minY) * 0.08; minY -= m; maxY += m; }
      const yFor = (v) => pad.t + ((maxY - v) / (maxY - minY)) * plotH;

      // Grid & axes
      ctx.strokeStyle = "#21262d";
      ctx.lineWidth = 1;
      ctx.font = "11px ui-monospace, Consolas, monospace";
      ctx.fillStyle = "#8d96a0";
      ctx.textAlign = "right";
      for (let i = 0; i <= 5; i++) {
        const y = pad.t + (plotH * i) / 5;
        const val = maxY - ((maxY - minY) * i) / 5;
        ctx.beginPath();
        ctx.moveTo(pad.l, y);
        ctx.lineTo(w - pad.r, y);
        ctx.stroke();
        ctx.fillText(this.bwpChartTab === "Energy" ? Math.round(val) : round1(val), pad.l - 6, y + 4);
      }

      ctx.textAlign = "center";
      const xTicks = 5;
      for (let i = 0; i <= xTicks; i++) {
        const d = Math.round(((rows.length - 1) * i) / xTicks);
        ctx.fillText(d, xForDay(d), h - 8);
      }

      if (this.bwpChartTab === "Energy") {
        // Two lines: Intake (amber) & Expenditure (accent blue)
        const drawLine = (key, color) => {
          ctx.strokeStyle = color;
          ctx.lineWidth = 2;
          ctx.beginPath();
          rows.forEach((r, i) => {
            const x = xForDay(r.day);
            const y = yFor(r[key] * mult);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          });
          ctx.stroke();
        };
        drawLine("intake", "#d29922");
        drawLine("expenditure", "#4493f8");
        this._lastBwpHoverPts = rows.map((r) => ({
          x: xForDay(r.day),
          y: yFor(r.expenditure * mult),
          row: r,
        }));
      } else {
        const mainKey = this.bwpChartTab === "BFP" ? "bfp" : "weight";
        const highKey = this.bwpChartTab === "BFP" ? "highBfp" : "highWeight";
        const lowKey = this.bwpChartTab === "BFP" ? "lowBfp" : "lowWeight";

        // Shaded Uncertainty Band
        ctx.fillStyle = "rgba(68, 147, 248, 0.22)";
        ctx.beginPath();
        rows.forEach((r, i) => {
          const x = xForDay(r.day);
          const y = yFor(r[highKey]);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        for (let i = rows.length - 1; i >= 0; i--) {
          ctx.lineTo(xForDay(rows[i].day), yFor(rows[i][lowKey]));
        }
        ctx.closePath();
        ctx.fill();

        // Main trajectory line
        ctx.strokeStyle = "#4493f8";
        ctx.lineWidth = 2;
        ctx.beginPath();
        rows.forEach((r, i) => {
          const x = xForDay(r.day);
          const y = yFor(r[mainKey]);
          this._lastBwpHoverPts.push({ x, y, row: r });
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();

        // Phase markers matching NIDDK screenshots
        const markers = [];
        if (this.bwpTab === "weight") {
          const gDay = Math.min(rows.length - 1, Math.max(1, parseInt(document.getElementById("bwp-goal-days").value, 10) || 180));
          markers.push({ day: gDay, label: "Target Goal Day" });
        } else {
          if (document.getElementById("bwp-c1-on").checked) {
            const d1 = Math.min(rows.length - 1, Math.max(1, parseInt(document.getElementById("bwp-c1-day").value, 10) || 90));
            markers.push({ day: d1, label: "Change 1" });
          }
          if (document.getElementById("bwp-c2-on").checked) {
            const d2 = Math.min(rows.length - 1, Math.max(1, parseInt(document.getElementById("bwp-c2-day").value, 10) || 180));
            markers.push({ day: d2, label: "Change 2" });
          }
        }
        ctx.font = "11px sans-serif";
        for (const mk of markers) {
          const r = rows[mk.day];
          if (!r) continue;
          const x = xForDay(r.day);
          const y = yFor(r[mainKey]);
          ctx.fillStyle = "#f0f6fc";
          ctx.beginPath();
          ctx.arc(x, y, 3.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillText(mk.label, Math.min(w - 50, Math.max(45, x)), Math.max(pad.t + 12, y - 8));
        }
      }
    },
  };

  window.YOYGAnalytics = AnalyticsUI;
})();
