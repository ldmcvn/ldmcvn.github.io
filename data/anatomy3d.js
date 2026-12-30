(function () {
  function escHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderRichDescription(rawText, altText) {
    const text = String(rawText || "");
    const imgRe = /<img\s+[^>]*src\s*=\s*(?:"([^"]+)"|'([^']+)')[^>]*>/gi;
    const parts = [];
    let lastIdx = 0;
    let match;
    while ((match = imgRe.exec(text)) !== null) {
      if (match.index > lastIdx) {
        parts.push({ type: "text", val: text.slice(lastIdx, match.index) });
      }
      const src = (match[1] || match[2] || "").trim();
      if (src && !/^(javascript|vbscript|data:text)/i.test(src)) {
        parts.push({ type: "img", val: src });
      }
      lastIdx = imgRe.lastIndex;
    }
    if (lastIdx < text.length) {
      parts.push({ type: "text", val: text.slice(lastIdx) });
    }

    const htmlChunks = [];
    for (const part of parts) {
      if (part.type === "img") {
        htmlChunks.push(
          `<img class="inline-ex-img" src="${escHtml(part.val)}" alt="${escHtml(altText || "Minh họa")}" loading="lazy" />`
        );
      } else {
        const blocks = part.val.split(/\n\n+/);
        for (const blk of blocks) {
          const t = blk.trim();
          if (t) {
            htmlChunks.push(`<p>${escHtml(t).replace(/\n/g, "<br>")}</p>`);
          }
        }
      }
    }
    return htmlChunks.join("");
  }

  const SPLIT_STORAGE_KEY = "yoyg_anatomy_split_v1";

  const MUSCLE_COLORS = {
    chest: 0xf85149,
    shoulders: 0xf97316,
    traps: 0xd29922,
    triceps: 0xef4444,
    biceps: 0x4493f8,
    forearms: 0x39c5cf,
    lats: 0x2563eb,
    abs: 0xe3b341,
    obliques: 0xd97706,
    lower_back: 0xb45309,
    neck: 0xdb61a2,
    glutes: 0x3fb950,
    quads: 0x2ea043,
    hamstrings: 0x14b8a6,
    calves: 0x56d364,
  };

  const BASE_MUSCLE_HEX = 0xa83232;

  function computeExerciseMeshHex(catColorHex, mode) {
    if (!window.THREE) return catColorHex;
    const baseHsl = {};
    new THREE.Color(BASE_MUSCLE_HEX).getHSL(baseHsl);
    const c = new THREE.Color(catColorHex);
    const hsl = {};
    c.getHSL(hsl);
    if (mode === "hover") {
      const targetL = Math.max(0, baseHsl.l - 0.15);
      const targetS = Math.max(0, hsl.s - 0.15);
      c.setHSL(hsl.h, targetS, targetL);
    } else {
      const targetL = Math.max(0, baseHsl.l - 0.10);
      const targetS = Math.max(0, hsl.s - 0.10);
      c.setHSL(hsl.h, targetS, targetL);
    }
    return c.getHex();
  }

  function base64ToArrayBuffer(base64) {
    const bin = atob(base64);
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes.buffer;
  }

  const AnatomyUI = {
    selectedMuscle: null,
    selectedExerciseId: null,
    selectedVarIdx: null,
    filteredExerciseIds: null,
    filteredDayInfo: null,
    hoveredExerciseMuscles: null,
    hoveredExerciseColor: null,
    isEditingDetail: false,
    activeReaderUrl: null,
    activeReaderTitle: "",
    activeCategories: new Set(["push", "pull", "legs", "core", "fullbody"]),
    searchQuery: "",
    mobilePage: "list",
    scene: null,
    camera: null,
    renderer: null,
    controls: null,
    muscleMeshes: [],
    hoveredMuscle: null,
    _initialized3D: false,

    isMobile() {
      return window.YOYGApp
        ? window.YOYGApp.isMobilePortrait()
        : window.innerHeight > window.innerWidth * 1.2;
    },

    updateSubtitle() {
      const subEl = document.getElementById("anatomy-panel-subtitle");
      if (!subEl) return;
      const count = this.getExercises().filter((e) => !e.hideInPanel2).length;
      subEl.textContent = this.isMobile()
        ? `Chọn nhóm cơ để lọc ${count} bài tập, bấm vào bài tập để xem chi tiết`
        : `Bấm vào nhóm cơ trên mô hình 3D để lọc ${count} bài tập & biến thể từ sách`;
    },

    countPendingEdits() {
      const Store = window.YOYGStore;
      if (!Store || !Store.data) return 0;
      let count = 0;
      const notes = Store.data.exerciseNotes || {};
      for (const k of Object.keys(notes)) {
        if (typeof notes[k] === "string" && notes[k].trim() !== "") count++;
      }
      const delRefs = Store.data.deletedRefs || {};
      for (const k of Object.keys(delRefs)) {
        const d = delRefs[k];
        if (!d) continue;
        if (Array.isArray(d.youtube)) count += d.youtube.length;
        if (Array.isArray(d.resources)) count += d.resources.length;
      }
      const resEdits = Store.data.resourceEdits || {};
      for (const url of Object.keys(resEdits)) {
        const e = resEdits[url];
        if (!e) continue;
        if (Array.isArray(e.summary)) count++;
        if (typeof e.fullTranslation === "string") count++;
      }
      return count;
    },

    updateApplyEditButton() {
      const btn = document.getElementById("btn-apply-exercise-edits");
      if (!btn) return;
      const Store = window.YOYGStore;
      const isPythonLocal = Boolean(Store && Store.mode === "backend" && Store.apiBase);
      btn.style.display = isPythonLocal ? "inline-flex" : "none";
      if (!isPythonLocal) return;
      const pending = this.countPendingEdits();
      btn.classList.toggle("has-edits", pending > 0);
      if (!btn.disabled) {
        btn.innerHTML = pending > 0
          ? `<i class="fas fa-check-double"></i> Apply Edit (${pending})`
          : `<i class="fas fa-check-double"></i> Apply Edit`;
      }
    },

    async handleApplyEdits() {
      const btn = document.getElementById("btn-apply-exercise-edits");
      const Store = window.YOYGStore;
      if (!btn || !Store || Store.mode !== "backend" || !Store.apiBase) return;
      const pending = this.countPendingEdits();
      if (pending === 0) {
        btn.innerHTML = '<i class="fas fa-info-circle"></i> Chưa có chỉnh sửa';
        setTimeout(() => this.updateApplyEditButton(), 1500);
        return;
      }
      const ok = window.confirm(
        `Áp dụng ${pending} chỉnh sửa chi tiết bài tập vào database thật (data/exercises.json & data/exercises.js)?\n\nSau khi áp dụng, bạn chỉ cần re-upload file data/exercises.json và data/exercises.js để đồng bộ giữa Userbase và Python local server.`
      );
      if (!ok) return;

      btn.disabled = true;
      btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Đang lưu...';
      try {
        await Store.applyExerciseEditsToBackend();
        this.isEditingDetail = false;
        if (this.selectedExerciseId) {
          const ex = this.getExercises().find((e) => e.id === this.selectedExerciseId);
          if (ex) this.renderDetail(ex, this.selectedVarIdx);
        }
        this.renderList();
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-check"></i> Đã Apply!';
        setTimeout(() => this.updateApplyEditButton(), 1800);
      } catch (err) {
        btn.disabled = false;
        this.updateApplyEditButton();
        alert(err.message || "Lỗi khi áp dụng chỉnh sửa vào database.");
      }
    },

    setMobilePage(page) {
      this.mobilePage = page === "detail" ? "detail" : "list";
      const panel = document.getElementById("panel-anatomy");
      if (panel) panel.setAttribute("data-mobile-page", this.mobilePage);
    },

    openMobileDetail() {
      if (!this.isMobile()) return;
      const wasList = this.mobilePage !== "detail";
      this.setMobilePage("detail");
      const detailEl = document.getElementById("exercise-detail");
      if (detailEl) detailEl.scrollTop = 0;
      window.scrollTo(0, 0);
      if (wasList && window.YOYGApp) {
        window.YOYGApp.pushMobileHistory("anatomy-detail");
      }
    },

    closeMobileDetail(opts) {
      const wasDetail = this.mobilePage === "detail";
      this.setMobilePage("list");
      window.scrollTo(0, 0);
      if (wasDetail && !(opts && opts.fromPopState) && window.YOYGApp) {
        window.YOYGApp.popMobileHistorySilently();
      }
    },

    onViewportModeChange(isMobile) {
      this.updateSubtitle();
      if (!isMobile) {
        const panel = document.getElementById("panel-anatomy");
        if (panel && panel.classList.contains("active")) {
          this.onShow();
        }
      } else if (!this.selectedExerciseId) {
        this.setMobilePage("list");
      }
    },

    init() {
      document.querySelectorAll("#category-filters .cat-toggle").forEach((btn) => {
        btn.addEventListener("click", () => {
          const cat = btn.dataset.cat;
          if (this.activeCategories.has(cat)) {
            this.activeCategories.delete(cat);
            btn.classList.remove("active");
          } else {
            this.activeCategories.add(cat);
            btn.classList.add("active");
          }
          this.renderList();
        });
      });

      document.getElementById("exercise-search").addEventListener("input", (e) => {
        this.searchQuery = e.target.value.trim().toLowerCase();
        this.renderList();
      });

      document.getElementById("btn-all-muscles").addEventListener("click", () => {
        this.filteredExerciseIds = null;
        this.filteredDayInfo = null;
        this.selectMuscle(null);
      });

      const exListEl = document.getElementById("exercise-list");
      if (exListEl) {
        exListEl.addEventListener("mouseleave", () => {
          if (this.hoveredExerciseMuscles || this.hoveredExerciseColor != null) {
            this.hoveredExerciseMuscles = null;
            this.hoveredExerciseColor = null;
            this.update3DHighlight();
          }
        });
      }

      this.updateSubtitle();
      this.setMobilePage("list");

      const detailEl = document.getElementById("exercise-detail");
      if (detailEl && window.YOYGApp && window.YOYGApp.bindSwipeGesture) {
        window.YOYGApp.bindSwipeGesture(detailEl, {
          onSwipeRight: () => {
            if (this.isMobile() && this.mobilePage === "detail") {
              this.closeMobileDetail();
            }
          },
        });
      }

      this.initSplitResizers();
      this.initDetailHeightObserver();
      this.renderMuscleChips();
      this.renderList();
      this.bindResourceReaderModal();

      const applyBtn = document.getElementById("btn-apply-exercise-edits");
      if (applyBtn) {
        applyBtn.addEventListener("click", () => this.handleApplyEdits());
      }
      this.updateApplyEditButton();
    },

    initDetailHeightObserver() {
      const detail = document.getElementById("exercise-detail");
      if (!detail) return;
      const updateMaxImgH = () => {
        const h = detail.clientHeight;
        if (h > 80) {
          detail.style.setProperty("--detail-img-max-h", `${Math.max(110, Math.round(h * 0.25))}px`);
        }
      };
      updateMaxImgH();
      if (window.ResizeObserver) {
        new ResizeObserver(updateMaxImgH).observe(detail);
      } else {
        window.addEventListener("resize", updateMaxImgH);
      }
    },

    initSplitResizers() {
      const wrap = document.getElementById("anatomy-workspace");
      const pane1 = document.getElementById("anatomy-pane-1");
      const pane2 = document.getElementById("anatomy-pane-2");
      const pane3 = document.getElementById("exercise-detail");
      const r1 = document.getElementById("anatomy-resizer-1");
      const r2 = document.getElementById("anatomy-resizer-2");
      if (!wrap || !pane1 || !pane2 || !pane3 || !r1 || !r2) return;

      const applyWidths = (w1, w2, w3) => {
        const sum = w1 + w2 + w3;
        if (sum <= 0) return;
        const p1 = (w1 / sum) * 100;
        const p2 = (w2 / sum) * 100;
        const p3 = (w3 / sum) * 100;
        pane1.style.flex = `0 0 calc(${p1.toFixed(2)}% - 8px)`;
        pane2.style.flex = `0 0 calc(${p2.toFixed(2)}% - 8px)`;
        pane3.style.flex = `0 0 calc(${p3.toFixed(2)}% - 8px)`;
      };

      try {
        const saved = JSON.parse(localStorage.getItem(SPLIT_STORAGE_KEY) || "null");
        if (Array.isArray(saved) && saved.length === 3 && saved.every((n) => typeof n === "number" && n >= 15)) {
          applyWidths(saved[0], saved[1], saved[2]);
        }
      } catch (_) {}

      const setupDrag = (handle, leftPane, rightPane) => {
        handle.addEventListener("pointerdown", (ev) => {
          if (this.isMobile()) return;
          ev.preventDefault();
          handle.classList.add("dragging");
          document.body.classList.add("is-resizing");

          const startX = ev.clientX;
          const totalW = wrap.clientWidth - 24;
          const wLeft0 = leftPane.getBoundingClientRect().width;
          const wRight0 = rightPane.getBoundingClientRect().width;
          const otherPane = leftPane === pane1 ? pane3 : pane1;
          const wOther = otherPane.getBoundingClientRect().width;
          const minW = 220;

          const onMove = (moveEv) => {
            const dx = moveEv.clientX - startX;
            const pairTotal = wLeft0 + wRight0;
            let nextLeft = Math.max(minW, Math.min(pairTotal - minW, wLeft0 + dx));
            let nextRight = pairTotal - nextLeft;
            if (leftPane === pane1) {
              applyWidths(nextLeft, nextRight, wOther);
            } else {
              applyWidths(wOther, nextLeft, nextRight);
            }
            requestAnimationFrame(() => this.handleResize());
          };

          const onUp = () => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            handle.classList.remove("dragging");
            document.body.classList.remove("is-resizing");
            this.handleResize();
            try {
              const cur = [
                pane1.getBoundingClientRect().width,
                pane2.getBoundingClientRect().width,
                pane3.getBoundingClientRect().width,
              ];
              const s = cur[0] + cur[1] + cur[2];
              if (s > 0) {
                localStorage.setItem(SPLIT_STORAGE_KEY, JSON.stringify(cur.map((v) => Math.round((v / s) * 1000) / 10)));
              }
            } catch (_) {}
          };

          window.addEventListener("pointermove", onMove);
          window.addEventListener("pointerup", onUp);
        });
      };

      setupDrag(r1, pane1, pane2);
      setupDrag(r2, pane2, pane3);
    },

    onShow() {
      this.updateSubtitle();
      this.updateApplyEditButton();
      if (this.isMobile()) return;
      if (!this._initialized3D) {
        this.initThree();
        this._initialized3D = true;
      } else {
        this.handleResize();
      }
    },

    getMusclesMeta() {
      return (window.EXERCISES_DATA && window.EXERCISES_DATA.muscles) || [];
    },

    getMuscleLabel(muscleId) {
      const found = this.getMusclesMeta().find((m) => m.id === muscleId);
      return found ? found.name : muscleId;
    },

    getExercises() {
      return (window.EXERCISES_DATA && window.EXERCISES_DATA.exercises) || [];
    },

    getCategoriesMap() {
      const m = {};
      ((window.EXERCISES_DATA && window.EXERCISES_DATA.categories) || []).forEach((c) => {
        m[c.id] = c;
      });
      return m;
    },

    selectMuscle(muscleId) {
      this.selectedMuscle = muscleId;
      this.renderMuscleChips();
      this.update3DHighlight();
      this.renderList();
    },

    resolveMainExerciseId(exerciseId) {
      if (!exerciseId) return null;
      const allEx = this.getExercises();
      const byId = new Map(allEx.map((e) => [e.id, e]));
      let cur = byId.get(exerciseId);
      if (!cur) return exerciseId;
      const visited = new Set();
      while (cur && cur.hideInPanel2) {
        visited.add(cur.id);
        const nextId = cur.mainExerciseId || cur.parentId;
        if (!nextId || visited.has(nextId) || !byId.has(nextId)) break;
        cur = byId.get(nextId);
      }
      return cur ? cur.id : exerciseId;
    },

    filterByExercises(exerciseIds, dateStr, dayLabel) {
      const resolvedIds = [];
      const seenIds = new Set();
      for (const rawId of exerciseIds || []) {
        if (!rawId) continue;
        const targetId = this.resolveMainExerciseId(rawId);
        if (targetId && !seenIds.has(targetId)) {
          seenIds.add(targetId);
          resolvedIds.push(targetId);
        }
      }
      this.filteredExerciseIds = resolvedIds.length ? new Set(resolvedIds) : null;
      this.filteredDayInfo = resolvedIds.length ? { dateStr: dateStr || "", label: dayLabel || "" } : null;
      this.selectedMuscle = null;
      this.hoveredExerciseMuscles = null;
      this.hoveredExerciseColor = null;
      this.searchQuery = "";
      const searchEl = document.getElementById("exercise-search");
      if (searchEl) searchEl.value = "";

      this.activeCategories = new Set(["push", "pull", "legs", "core", "fullbody"]);
      document.querySelectorAll("#category-filters .cat-toggle").forEach((btn) => {
        btn.classList.add("active");
      });

      const firstEx = this.getExercises().find((e) => !e.hideInPanel2 && this.filteredExerciseIds && this.filteredExerciseIds.has(e.id));
      if (firstEx) {
        this.selectedExerciseId = firstEx.id;
        this.selectedVarIdx = null;
        this.isEditingDetail = false;
        this.renderDetail(firstEx, null);
      }

      this.setMobilePage("list");
      this.renderMuscleChips();
      this.renderList();
      this.update3DHighlight();
    },

    clearExerciseFilter() {
      this.filteredExerciseIds = null;
      this.filteredDayInfo = null;
      this.setMobilePage("list");
      this.renderMuscleChips();
      this.renderList();
      this.update3DHighlight();
    },

    renderMuscleChips() {
      const bar = document.getElementById("muscle-chips-bar");
      const allBtn = document.getElementById("btn-all-muscles");
      allBtn.classList.toggle("active", this.selectedMuscle === null);

      const muscles = this.getMusclesMeta();
      bar.innerHTML = muscles.map((m) => {
        const active = this.selectedMuscle === m.id ? "active" : "";
        return `<button class="muscle-chip ${active}" data-muscle="${m.id}">${escHtml(m.name)}</button>`;
      }).join("");

      bar.querySelectorAll(".muscle-chip").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.dataset.muscle;
          this.selectMuscle(this.selectedMuscle === id ? null : id);
        });
      });
    },

    renderList() {
      const allEx = this.getExercises();
      const cats = this.getCategoriesMap();
      const musclesMeta = this.getMusclesMeta();

      const mObj = musclesMeta.find((m) => m.id === this.selectedMuscle);
      const titleEl = document.getElementById("selected-muscle-title");
      if (this.filteredExerciseIds && this.filteredDayInfo) {
        const dayTag = this.filteredDayInfo.label
          ? `${this.filteredDayInfo.dateStr} · ${this.filteredDayInfo.label}`
          : this.filteredDayInfo.dateStr;
        const baseTitle = mObj ? `${mObj.name} (${dayTag})` : `Bài tập ngày ${dayTag}`;
        titleEl.innerHTML = `${escHtml(baseTitle)} <button type="button" class="mini-btn clear-day-filter-btn" id="btn-clear-day-filter" title="Bỏ lọc theo ngày"><i class="fas fa-times"></i></button>`;
        const clrBtn = document.getElementById("btn-clear-day-filter");
        if (clrBtn) {
          clrBtn.addEventListener("click", () => this.clearExerciseFilter());
        }
      } else {
        titleEl.textContent = mObj ? mObj.name : "Tất cả nhóm cơ";
      }

      const matchesFilter = (ex) => {
        if (ex.hideInPanel2) return false;
        if (this.filteredExerciseIds && !this.filteredExerciseIds.has(ex.id)) return false;
        if (!this.activeCategories.has(ex.category)) return false;
        if (this.selectedMuscle && !(ex.muscles || []).includes(this.selectedMuscle)) return false;
        if (this.searchQuery) {
          const hay = `${ex.nameEn} ${ex.nameVi} ${ex.muscleText || ""}`.toLowerCase();
          if (!hay.includes(this.searchQuery)) return false;
        }
        return true;
      };

      const filtered = allEx.filter(matchesFilter);
      const filteredSet = new Set(filtered.map((e) => e.id));

      const childrenMap = new Map();
      const roots = [];

      for (const ex of filtered) {
        if (ex.parentId && filteredSet.has(ex.parentId)) {
          if (!childrenMap.has(ex.parentId)) childrenMap.set(ex.parentId, []);
          childrenMap.get(ex.parentId).push(ex);
        } else {
          roots.push(ex);
        }
      }

      document.getElementById("exercise-list-count").textContent = `${filtered.length} bài tập`;

      const listEl = document.getElementById("exercise-list");
      listEl.innerHTML = "";

      if (filtered.length === 0) {
        listEl.innerHTML = `<div style="color:var(--text-muted);text-align:center;padding:24px 8px;">Không tìm thấy bài tập phù hợp với bộ lọc hiện tại.</div>`;
        return;
      }

      const appendCard = (ex, isChild, varIdx, varItem) => {
        const cat = cats[ex.category] || { color: "#4493f8", name: ex.category };
        const el = document.createElement("div");
        const isActive = this.selectedExerciseId === ex.id && this.selectedVarIdx === varIdx;
        el.className = "ex-item" + (isChild ? " ex-item-sub" : "") + (isActive ? " active" : "");
        el.style.setProperty("--cat-color", cat.color);

        if (varItem) {
          el.innerHTML = `
            <div class="ex-row-line">
              <div class="ex-row-main"><span class="ex-branch"></span><span class="ex-var-text">${escHtml(varItem.title)}: ${escHtml(varItem.description)}</span></div>
            </div>
          `;
        } else {
          const prefix = isChild ? '<span class="ex-branch"></span>' : "";
          const viPart = ex.nameVi && ex.nameVi !== ex.nameEn
            ? ` <span class="ex-name-vi">(${escHtml(ex.nameVi)})</span>`
            : "";
          el.innerHTML = `
            <div class="ex-row-line">
              <div class="ex-row-main">${prefix}<span class="ex-name-en">${escHtml(ex.nameEn)}</span>${viPart}</div>
              <span class="diff-badge">Mức ${escHtml(ex.difficulty)}</span>
            </div>
          `;
        }

        el.addEventListener("mouseenter", () => {
          this.hoveredExerciseMuscles = new Set(ex.muscles || []);
          this.hoveredExerciseColor = parseInt(String(cat.color || "#4493f8").replace("#", ""), 16);
          this.update3DHighlight();
        });
        el.addEventListener("click", () => {
          if (this.isMobile()) {
            if (this.selectedExerciseId !== ex.id) {
              this.isEditingDetail = false;
            }
            this.selectedExerciseId = ex.id;
            this.selectedVarIdx = varIdx;
            this.renderList();
            this.renderDetail(ex, varIdx);
            this.openMobileDetail();
            return;
          }
          const isSame = this.selectedExerciseId === ex.id && this.selectedVarIdx === varIdx;
          if (isSame) {
            this.selectedExerciseId = null;
            this.selectedVarIdx = null;
            this.isEditingDetail = false;
            this.renderList();
            this.update3DHighlight();
            return;
          }
          if (this.selectedExerciseId !== ex.id) {
            this.isEditingDetail = false;
          }
          this.selectedExerciseId = ex.id;
          this.selectedVarIdx = varIdx;
          this.renderList();
          this.renderDetail(ex, varIdx);
          this.update3DHighlight();
        });
        listEl.appendChild(el);
      };

      for (const root of roots) {
        appendCard(root, Boolean(root.parentId && !filteredSet.has(root.parentId)), null, null);
        (root.variations || []).forEach((v, vi) => {
          if (v && v.hideInPanel2) return;
          appendCard(root, true, vi, v);
        });
        const kids = childrenMap.get(root.id) || [];
        for (const kid of kids) {
          appendCard(kid, true, null, null);
        }
      }
    },

    renderDetail(ex, varIdx) {
      const box = document.getElementById("exercise-detail");
      if (!ex) return;
      const cats = this.getCategoriesMap();
      const cat = cats[ex.category] || { color: "#4493f8", name: ex.category };
      const musclesMeta = this.getMusclesMeta();

      const muscleChips = (ex.muscles || []).map((mid, i) => {
        const mObj = musclesMeta.find((m) => m.id === mid);
        const label = mObj ? mObj.name : mid;
        return `<button class="muscle-chip ${i === 0 ? "active" : ""}" data-detail-muscle="${mid}" title="Bấm để lọc nhóm cơ này">${escHtml(label)}</button>`;
      }).join("");

      const Store = window.YOYGStore;
      const notesMap = (Store && Store.data && Store.data.exerciseNotes) || {};
      const hasCustomDesc = Object.prototype.hasOwnProperty.call(notesMap, ex.id) && notesMap[ex.id] !== "";
      const activeDesc = hasCustomDesc ? notesMap[ex.id] : (ex.description || "");
      const editing = this.isEditingDetail;

      const delMap = (Store && Store.data && Store.data.deletedRefs && Store.data.deletedRefs[ex.id]) || {};
      const delYtSet = new Set(delMap.youtube || []);
      const delResSet = new Set(delMap.resources || []);
      const hasDeletedLinks = delYtSet.size > 0 || delResSet.size > 0;

      const descHtml = renderRichDescription(activeDesc, `${ex.nameEn} (${ex.nameVi})`);

      const varsHtml = (ex.variations || []).length
        ? `<div class="detail-section-title"><i class="fas fa-random"></i> Biến thể &amp; Nâng cấp độ khó</div>` +
          ex.variations.map((v, i) => `
            <div class="var-card ${varIdx === i ? "highlight" : ""}">
              <div class="var-card-title">${v.type === "upgrade" ? '<i class="fas fa-rocket"></i> Nâng cấp độ khó' : '<i class="fas fa-angle-right"></i> Biến thể'}</div>
              <div>${escHtml(v.description)}</div>
            </div>
          `).join("")
        : "";

      const refs = ex.refs || (window.EXERCISE_REFS && window.EXERCISE_REFS[ex.id]) || null;
      let refsHtml = "";
      if (refs) {
        const ytList = (refs.youtube || []).filter((v) => !delYtSet.has(v.url));
        if (ytList.length) {
          refsHtml += `<div class="detail-section-title"><i class="fab fa-youtube" style="color:#f85149"></i> Video ngắn minh họa động tác</div>
            <div class="ref-link-list">
              ${ytList.map((v) => `
                <div class="ref-row-wrap">
                  <a class="ref-link-item" href="${escHtml(v.url)}" target="_blank" rel="noopener noreferrer">
                    <span><i class="fas fa-play" style="font-size:10px;margin-right:4px;"></i> ${escHtml(v.title)} <small style="color:var(--text-muted)">(${escHtml(v.channel)})</small></span>
                    <span class="ref-dur">${escHtml(v.duration)}</span>
                  </a>
                  ${editing ? `<button type="button" class="ref-trash-btn" data-del-yt="${escHtml(v.url)}" title="Xóa link YouTube này" aria-label="Xóa link YouTube"><i class="far fa-trash-alt"></i></button>` : ""}
                </div>
              `).join("")}
            </div>`;
        }
        const mistakes = refs.mistakes || [];
        const extraTips = refs.extraTips || [];
        if (mistakes.length || extraTips.length) {
          refsHtml += `<div class="detail-section-title"><i class="fas fa-exclamation-triangle" style="color:var(--amber)"></i> Lỗi hay sai &amp; Lưu ý ngoài sách</div>
            <div class="ref-box">
              ${mistakes.length ? `<strong>Lỗi thường gặp:</strong><ul>${mistakes.map((m) => `<li>${escHtml(m)}</li>`).join("")}</ul>` : ""}
              ${extraTips.length ? `<div style="margin-top:6px;"><strong>Lưu ý kỹ thuật thêm:</strong><ul>${extraTips.map((t) => `<li>${escHtml(t)}</li>`).join("")}</ul></div>` : ""}
            </div>`;
        }
        const resList = (refs.resources || []).filter((r) => !delResSet.has(r.url));
        if (resList.length) {
          refsHtml += `<div class="detail-section-title"><i class="fas fa-book"></i> Tài liệu &amp; Thảo luận (Reddit / Guides)</div>
            <div class="ref-link-list">
              ${resList.map((r) => `
                <div class="ref-row-wrap">
                  <a class="ref-link-item" href="${escHtml(r.url)}" target="_blank" rel="noopener noreferrer">
                    <span><i class="fas fa-link" style="font-size:11px;margin-right:4px;"></i> ${escHtml(r.title)}</span>
                    <span class="ref-dur">Mở</span>
                  </a>
                  <button type="button" class="ref-summary-btn" data-open-summary="${escHtml(r.url)}" data-res-title="${escHtml(r.title)}" title="Mở tóm tắt &amp; bản dịch tiếng Việt"><i class="far fa-file-alt"></i> Tóm tắt</button>
                  ${editing ? `<button type="button" class="ref-trash-btn" data-del-res="${escHtml(r.url)}" title="Xóa link tài liệu này" aria-label="Xóa link tài liệu"><i class="far fa-trash-alt"></i></button>` : ""}
                </div>
              `).join("")}
            </div>`;
        }
        if (editing && hasDeletedLinks) {
          refsHtml += `<div style="margin-top:8px;"><button type="button" class="btn btn-secondary btn-sm" id="btn-restore-deleted-refs"><i class="fas fa-undo"></i> Khôi phục link đã xóa</button></div>`;
        }
      }

      const descBodyHtml = editing
        ? `<textarea class="detail-desc-editor" id="detail-desc-textarea" style="min-height:220px;"></textarea>
           <div class="edit-img-hint"><i class="far fa-image"></i> Gợi ý: Ảnh được mã hóa gọn dạng <code>&lt;img src="..."&gt;</code> xen kẽ với chữ, bấm Lưu để hiển thị lại thành ảnh bình thường.</div>
           <div class="detail-desc-actions">
             <button type="button" class="btn btn-primary btn-sm" id="btn-save-ex-desc"><i class="fas fa-save"></i> Lưu</button>
             ${hasCustomDesc ? '<button type="button" class="btn btn-secondary btn-sm" id="btn-reset-ex-desc"><i class="fas fa-undo"></i> Khôi phục gốc</button>' : ""}
             <button type="button" class="btn btn-secondary btn-sm" id="btn-cancel-ex-desc">Hủy</button>
           </div>`
        : descHtml;

      const muscleTextDisplay = ex.muscleText || "";
      const guessedBadge = ex.isGuessed && !/phỏng đoán/i.test(muscleTextDisplay)
        ? '<span class="badge badge-guessed">phỏng đoán</span>'
        : "";

      box.innerHTML = `
        <div class="mobile-page-back-bar">
          <button type="button" class="btn btn-secondary btn-sm mobile-back-btn" id="btn-anatomy-mobile-back">
            <i class="fas fa-arrow-left"></i> Quay lại danh sách bài tập
          </button>
        </div>
        <div class="detail-header">
          <h2>${escHtml(ex.nameEn)}</h2>
          <div class="detail-vi">${escHtml(ex.nameVi)}</div>
          <div class="detail-badges">
            <span class="cat-pill" style="background:${cat.color}">${escHtml(cat.name)}</span>
            <span class="diff-badge">Độ khó: ${escHtml(ex.difficulty)} / 4</span>
            <span class="diff-badge">~${ex.kcalPerUnit} kcal / ${ex.unitType === "sec" ? "giây" : "rep"} (70kg)</span>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
            <button class="btn btn-primary btn-emoji" id="btn-detail-add-calo" title="Thêm vào Calo Out hôm nay" aria-label="Thêm vào Calo Out hôm nay"><i class="fas fa-plus"></i></button>
          </div>
        </div>
        <div class="detail-section-title"><i class="fas fa-dumbbell"></i> Nhóm cơ tác động (${escHtml(muscleTextDisplay)})${guessedBadge}</div>
        <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:8px;">${muscleChips}</div>
        <div class="detail-section-head">
          <div class="detail-section-title"><i class="fas fa-book-open"></i> Hướng dẫn &amp; Hình ảnh minh họa ${hasCustomDesc ? '<span class="badge badge-blue" style="margin-left:6px;">Đã sửa</span>' : ""}</div>
          <button type="button" class="inline-pen-btn ${editing ? "active" : ""}" id="btn-edit-ex-desc" title="${editing ? "Đóng chế độ sửa" : "Sửa hướng dẫn & quản lý link"}" aria-label="Sửa hướng dẫn"><i class="fas fa-pen"></i></button>
        </div>
        <div class="detail-desc" id="detail-desc-wrap">${descBodyHtml}</div>
        ${varsHtml}
        ${refsHtml}
      `;

      const backBtn = document.getElementById("btn-anatomy-mobile-back");
      if (backBtn) {
        backBtn.addEventListener("click", () => this.closeMobileDetail());
      }

      document.getElementById("btn-edit-ex-desc").addEventListener("click", () => {
        this.isEditingDetail = !this.isEditingDetail;
        this.renderDetail(ex, varIdx);
      });

      if (editing) {
        const ta = document.getElementById("detail-desc-textarea");
        ta.value = activeDesc;

        document.getElementById("btn-save-ex-desc").addEventListener("click", () => {
          if (!Store.data.exerciseNotes) Store.data.exerciseNotes = {};
          const val = ta.value.trim();
          if (!val || val === (ex.description || "").trim()) {
            delete Store.data.exerciseNotes[ex.id];
          } else {
            Store.data.exerciseNotes[ex.id] = val;
          }
          Store.save();
          this.isEditingDetail = false;
          this.renderDetail(ex, varIdx);
        });
        const resetBtn = document.getElementById("btn-reset-ex-desc");
        if (resetBtn) {
          resetBtn.addEventListener("click", () => {
            if (Store.data.exerciseNotes) delete Store.data.exerciseNotes[ex.id];
            Store.save();
            this.renderDetail(ex, varIdx);
          });
        }
        document.getElementById("btn-cancel-ex-desc").addEventListener("click", () => {
          this.isEditingDetail = false;
          this.renderDetail(ex, varIdx);
        });

        box.querySelectorAll("[data-del-yt]").forEach((btn) => {
          btn.addEventListener("click", () => {
            if (!Store.data.deletedRefs) Store.data.deletedRefs = {};
            if (!Store.data.deletedRefs[ex.id]) Store.data.deletedRefs[ex.id] = { youtube: [], resources: [] };
            if (!Store.data.deletedRefs[ex.id].youtube.includes(btn.dataset.delYt)) {
              Store.data.deletedRefs[ex.id].youtube.push(btn.dataset.delYt);
            }
            Store.save();
            this.renderDetail(ex, varIdx);
          });
        });

        box.querySelectorAll("[data-del-res]").forEach((btn) => {
          btn.addEventListener("click", () => {
            if (!Store.data.deletedRefs) Store.data.deletedRefs = {};
            if (!Store.data.deletedRefs[ex.id]) Store.data.deletedRefs[ex.id] = { youtube: [], resources: [] };
            if (!Store.data.deletedRefs[ex.id].resources.includes(btn.dataset.delRes)) {
              Store.data.deletedRefs[ex.id].resources.push(btn.dataset.delRes);
            }
            Store.save();
            this.renderDetail(ex, varIdx);
          });
        });

        const restoreBtn = document.getElementById("btn-restore-deleted-refs");
        if (restoreBtn) {
          restoreBtn.addEventListener("click", () => {
            if (Store.data.deletedRefs) delete Store.data.deletedRefs[ex.id];
            Store.save();
            this.renderDetail(ex, varIdx);
          });
        }
      }

      box.querySelectorAll("[data-open-summary]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.openResourceReader(btn.dataset.openSummary, btn.dataset.resTitle);
        });
      });

      document.getElementById("btn-detail-add-calo").addEventListener("click", () => {
        window.YOYGCalo.addExerciseToday(ex.id);
        const btn = document.getElementById("btn-detail-add-calo");
        btn.innerHTML = '<i class="fas fa-check"></i>';
        setTimeout(() => {
          btn.innerHTML = '<i class="fas fa-plus"></i>';
        }, 1200);
      });

      box.querySelectorAll("[data-detail-muscle]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.selectMuscle(btn.dataset.detailMuscle);
          if (this.isMobile()) {
            this.closeMobileDetail();
          }
        });
      });

      box.querySelectorAll(".detail-desc .inline-ex-img").forEach((img) => {
        img.addEventListener("click", () => {
          document.getElementById("lightbox-img").src = img.src;
          document.getElementById("lightbox-caption").textContent = `${ex.nameEn} (${ex.nameVi})`;
          document.getElementById("modal-lightbox").style.display = "flex";
        });
      });
    },

    bindResourceReaderModal() {
      const btnReadMore = document.getElementById("btn-read-more");
      const btnBackSum = document.getElementById("btn-back-summary");
      const btnToggleSum = document.getElementById("btn-toggle-summary");
      const btnToggleFull = document.getElementById("btn-toggle-full");
      const btnEditSum = document.getElementById("btn-edit-summary");
      const btnEditFull = document.getElementById("btn-edit-full");

      btnReadMore.addEventListener("click", () => {
        document.getElementById("res-summary-section").style.display = "none";
        document.getElementById("res-full-section").style.display = "block";
      });

      btnBackSum.addEventListener("click", () => {
        document.getElementById("res-full-section").style.display = "none";
        document.getElementById("res-summary-section").style.display = "block";
      });

      const toggleSectionBody = (btn, bodyEl) => {
        const isHidden = bodyEl.style.display === "none";
        bodyEl.style.display = isHidden ? "block" : "none";
        btn.innerHTML = isHidden ? '<i class="fas fa-chevron-down"></i>' : '<i class="fas fa-chevron-right"></i>';
      };

      btnToggleSum.addEventListener("click", () => {
        toggleSectionBody(btnToggleSum, document.getElementById("res-summary-body"));
      });

      btnToggleFull.addEventListener("click", () => {
        toggleSectionBody(btnToggleFull, document.getElementById("res-full-body"));
      });

      btnEditSum.addEventListener("click", () => {
        const body = document.getElementById("res-summary-body");
        body.style.display = "block";
        btnToggleSum.innerHTML = '<i class="fas fa-chevron-down"></i>';
        this.renderReaderSummaryEditor();
      });

      btnEditFull.addEventListener("click", () => {
        const body = document.getElementById("res-full-body");
        body.style.display = "block";
        btnToggleFull.innerHTML = '<i class="fas fa-chevron-down"></i>';
        this.renderReaderFullEditor();
      });
    },

    getArticleData(url) {
      const articlesMap = (window.EXERCISES_DATA && window.EXERCISES_DATA.resourceArticles) || window.RESOURCE_ARTICLES || {};
      const base = articlesMap[url] || {
        summary: ["Chưa có dữ liệu tóm tắt cho trang này."],
        fullTranslation: "Chưa có bản dịch đầy đủ cho trang này.",
      };
      const Store = window.YOYGStore;
      const edit = (Store && Store.data && Store.data.resourceEdits && Store.data.resourceEdits[url]) || {};
      return {
        summary: Array.isArray(edit.summary) ? edit.summary : (base.summary || []),
        hasCustomSummary: Array.isArray(edit.summary),
        origSummary: base.summary || [],
        fullTranslation: typeof edit.fullTranslation === "string" ? edit.fullTranslation : (base.fullTranslation || ""),
        hasCustomFull: typeof edit.fullTranslation === "string",
        origFull: base.fullTranslation || "",
      };
    },

    openResourceReader(url, title) {
      this.activeReaderUrl = url;
      this.activeReaderTitle = title || url;

      document.getElementById("res-reader-title").innerHTML = `<i class="far fa-file-alt"></i> ${escHtml(this.activeReaderTitle)}`;
      document.getElementById("res-reader-ext").href = url;

      document.getElementById("res-summary-section").style.display = "block";
      document.getElementById("res-full-section").style.display = "none";
      document.getElementById("res-summary-body").style.display = "block";
      document.getElementById("res-full-body").style.display = "block";
      document.getElementById("btn-toggle-summary").innerHTML = '<i class="fas fa-chevron-down"></i>';
      document.getElementById("btn-toggle-full").innerHTML = '<i class="fas fa-chevron-down"></i>';

      this.renderReaderSummary();
      this.renderReaderFull();
      document.getElementById("modal-resource-reader").style.display = "flex";
    },

    renderReaderSummary() {
      const art = this.getArticleData(this.activeReaderUrl);
      document.getElementById("res-summary-custom-badge").style.display = art.hasCustomSummary ? "inline-block" : "none";
      const body = document.getElementById("res-summary-body");
      body.innerHTML = `<ul class="reader-summary-list">${art.summary.map((item) => `<li>${escHtml(item)}</li>`).join("")}</ul>`;
    },

    renderReaderFull() {
      const art = this.getArticleData(this.activeReaderUrl);
      document.getElementById("res-full-custom-badge").style.display = art.hasCustomFull ? "inline-block" : "none";
      const body = document.getElementById("res-full-body");
      const blocks = (art.fullTranslation || "").split(/\n\n+/).map((blk) => {
        const t = blk.trim();
        if (!t) return "";
        if (t.startsWith("## ") || t.startsWith("### ")) {
          return `<h4>${escHtml(t.replace(/^#+\s*/, ""))}</h4>`;
        }
        return `<p>${escHtml(t).replace(/\n/g, "<br>")}</p>`;
      }).join("");
      body.innerHTML = `<div class="reader-full-content">${blocks}</div>`;
    },

    renderReaderSummaryEditor() {
      const Store = window.YOYGStore;
      const url = this.activeReaderUrl;
      const art = this.getArticleData(url);
      const body = document.getElementById("res-summary-body");
      body.innerHTML = `
        <textarea class="reader-editor-ta" id="reader-sum-ta" placeholder="Mỗi ý tóm tắt một dòng..."></textarea>
        <div class="detail-desc-actions">
          <button type="button" class="btn btn-primary btn-sm" id="btn-save-res-sum"><i class="fas fa-save"></i> Lưu</button>
          ${art.hasCustomSummary ? '<button type="button" class="btn btn-secondary btn-sm" id="btn-reset-res-sum"><i class="fas fa-undo"></i> Khôi phục gốc</button>' : ""}
          <button type="button" class="btn btn-secondary btn-sm" id="btn-cancel-res-sum">Hủy</button>
        </div>
      `;
      const ta = document.getElementById("reader-sum-ta");
      ta.value = art.summary.join("\n");
      ta.focus();

      document.getElementById("btn-save-res-sum").addEventListener("click", () => {
        const lines = ta.value.split(/\r?\n/).map((l) => l.replace(/^[-•*]\s*/, "").trim()).filter(Boolean);
        if (!Store.data.resourceEdits) Store.data.resourceEdits = {};
        if (!Store.data.resourceEdits[url]) Store.data.resourceEdits[url] = {};
        if (lines.length) {
          Store.data.resourceEdits[url].summary = lines;
        } else {
          delete Store.data.resourceEdits[url].summary;
        }
        Store.save();
        this.renderReaderSummary();
      });

      const rst = document.getElementById("btn-reset-res-sum");
      if (rst) {
        rst.addEventListener("click", () => {
          if (Store.data.resourceEdits && Store.data.resourceEdits[url]) {
            delete Store.data.resourceEdits[url].summary;
          }
          Store.save();
          this.renderReaderSummary();
        });
      }

      document.getElementById("btn-cancel-res-sum").addEventListener("click", () => {
        this.renderReaderSummary();
      });
    },

    renderReaderFullEditor() {
      const Store = window.YOYGStore;
      const url = this.activeReaderUrl;
      const art = this.getArticleData(url);
      const body = document.getElementById("res-full-body");
      body.innerHTML = `
        <textarea class="reader-editor-ta" id="reader-full-ta" style="min-height:280px;"></textarea>
        <div class="detail-desc-actions">
          <button type="button" class="btn btn-primary btn-sm" id="btn-save-res-full"><i class="fas fa-save"></i> Lưu</button>
          ${art.hasCustomFull ? '<button type="button" class="btn btn-secondary btn-sm" id="btn-reset-res-full"><i class="fas fa-undo"></i> Khôi phục gốc</button>' : ""}
          <button type="button" class="btn btn-secondary btn-sm" id="btn-cancel-res-full">Hủy</button>
        </div>
      `;
      const ta = document.getElementById("reader-full-ta");
      ta.value = art.fullTranslation;
      ta.focus();

      document.getElementById("btn-save-res-full").addEventListener("click", () => {
        const val = ta.value.trim();
        if (!Store.data.resourceEdits) Store.data.resourceEdits = {};
        if (!Store.data.resourceEdits[url]) Store.data.resourceEdits[url] = {};
        if (val && val !== art.origFull.trim()) {
          Store.data.resourceEdits[url].fullTranslation = val;
        } else {
          delete Store.data.resourceEdits[url].fullTranslation;
        }
        Store.save();
        this.renderReaderFull();
      });

      const rst = document.getElementById("btn-reset-res-full");
      if (rst) {
        rst.addEventListener("click", () => {
          if (Store.data.resourceEdits && Store.data.resourceEdits[url]) {
            delete Store.data.resourceEdits[url].fullTranslation;
          }
          Store.save();
          this.renderReaderFull();
        });
      }

      document.getElementById("btn-cancel-res-full").addEventListener("click", () => {
        this.renderReaderFull();
      });
    },

    initThree() {
      const container = document.getElementById("three-container");
      const tooltip = document.getElementById("three-tooltip");
      if (!window.THREE || !THREE.GLTFLoader) {
        container.innerHTML = '<div style="padding:20px;color:#f85149;">Không tải được Three.js / GLTFLoader.</div>';
        return;
      }

      const w = container.clientWidth || 380;
      const h = container.clientHeight || 420;

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(36, w / h, 0.05, 50);
      camera.position.set(0, 1.05, 3.15);

      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h);
      renderer.outputEncoding = THREE.sRGBEncoding;
      container.appendChild(renderer.domElement);

      const controls = new THREE.OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.target.set(0, 0.92, 0);
      controls.minDistance = 1.2;
      controls.maxDistance = 6.0;

      // Studio 3-point lighting for realistic muscle fibers
      scene.add(new THREE.HemisphereLight(0xf0f6fc, 0x1e293b, 0.65));
      const keyLight = new THREE.DirectionalLight(0xffffff, 1.0);
      keyLight.position.set(2.2, 3.2, 3.0);
      scene.add(keyLight);
      const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.45);
      fillLight.position.set(-2.5, 1.5, 2.0);
      scene.add(fillLight);
      const rimLight = new THREE.DirectionalLight(0x4493f8, 0.55);
      rimLight.position.set(0, 2.4, -3.2);
      scene.add(rimLight);

      // Subtle floor ring at Y = 0
      const ringGeo = new THREE.RingGeometry(0.45, 0.5, 48);
      const ringMat = new THREE.MeshBasicMaterial({ color: 0x4493f8, side: THREE.DoubleSide, transparent: true, opacity: 0.35 });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.0;
      scene.add(ring);

      this.scene = scene;
      this.camera = camera;
      this.renderer = renderer;
      this.controls = controls;
      this.muscleMeshes = [];

      const onModelLoaded = (gltf) => {
        const root = gltf.scene;
        const skeletonMat = new THREE.MeshStandardMaterial({ color: 0xd6cfc2, roughness: 0.58, metalness: 0.08 });
        const tractMat = new THREE.MeshStandardMaterial({ color: 0xbcb2a6, roughness: 0.52, metalness: 0.06 });
        const otherMat = new THREE.MeshStandardMaterial({ color: 0x6b3a3e, roughness: 0.62, metalness: 0.08 });

        root.traverse((obj) => {
          if (!obj.isMesh) return;
          const name = obj.name || "";
          if (name.startsWith("muscle_")) {
            const muscleId = name.slice("muscle_".length);
            const highlightColor = MUSCLE_COLORS[muscleId] || 0x4493f8;
            obj.material = new THREE.MeshStandardMaterial({
              color: 0xa83232,
              roughness: 0.46,
              metalness: 0.1,
              emissive: highlightColor,
              emissiveIntensity: 0.05,
              side: THREE.DoubleSide,
            });
            obj.userData = {
              muscleId,
              label: this.getMuscleLabel(muscleId),
              highlightColor,
            };
            this.muscleMeshes.push(obj);
          } else if (name === "base_skeleton") {
            obj.material = skeletonMat;
          } else if (name === "base_tracts") {
            obj.material = tractMat;
          } else {
            obj.material = otherMat;
          }
        });

        scene.add(root);
        this.update3DHighlight();
      };

      const loader = new THREE.GLTFLoader();
      if (window.ANATOMY_GLB_BASE64) {
        const buf = base64ToArrayBuffer(window.ANATOMY_GLB_BASE64);
        loader.parse(buf, "", onModelLoaded, (err) => {
          console.error("GLB parse error:", err);
        });
      } else {
        loader.load("data/anatomy_labeled.glb", onModelLoaded, undefined, (err) => {
          console.error("GLB load error:", err);
        });
      }

      const raycaster = new THREE.Raycaster();
      const pointer = new THREE.Vector2();
      let downPos = null;

      const updatePointer = (ev) => {
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
        return rect;
      };

      renderer.domElement.addEventListener("pointermove", (ev) => {
        if (!this.muscleMeshes.length) return;
        const rect = updatePointer(ev);
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(this.muscleMeshes, false);
        if (hits.length > 0) {
          const hit = hits[0].object;
          this.hoveredMuscle = hit.userData.muscleId;
          renderer.domElement.style.cursor = "pointer";
          tooltip.textContent = hit.userData.label;
          tooltip.style.display = "block";
          tooltip.style.left = `${ev.clientX - rect.left + 12}px`;
          tooltip.style.top = `${ev.clientY - rect.top - 10}px`;
        } else {
          this.hoveredMuscle = null;
          renderer.domElement.style.cursor = "grab";
          tooltip.style.display = "none";
        }
        this.update3DHighlight();
      });

      renderer.domElement.addEventListener("pointerdown", (ev) => {
        downPos = { x: ev.clientX, y: ev.clientY };
      });
      renderer.domElement.addEventListener("pointerup", (ev) => {
        if (!downPos || !this.muscleMeshes.length) return;
        const dist = Math.hypot(ev.clientX - downPos.x, ev.clientY - downPos.y);
        downPos = null;
        if (dist > 6) return;
        updatePointer(ev);
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(this.muscleMeshes, false);
        if (hits.length > 0) {
          const mid = hits[0].object.userData.muscleId;
          this.selectMuscle(this.selectedMuscle === mid ? null : mid);
        }
      });

      document.getElementById("cam-front").addEventListener("click", () => {
        camera.position.set(0, 1.05, 3.15);
        controls.target.set(0, 0.92, 0);
        controls.update();
      });
      document.getElementById("cam-back").addEventListener("click", () => {
        camera.position.set(0, 1.05, -3.15);
        controls.target.set(0, 0.92, 0);
        controls.update();
      });
      document.getElementById("cam-reset").addEventListener("click", () => {
        camera.position.set(1.15, 1.15, 2.95);
        controls.target.set(0, 0.92, 0);
        controls.update();
      });

      if (window.ResizeObserver) {
        new ResizeObserver(() => this.handleResize()).observe(container);
      } else {
        window.addEventListener("resize", () => this.handleResize());
      }

      const animate = () => {
        requestAnimationFrame(animate);
        controls.update();
        renderer.render(scene, camera);
      };
      animate();
    },

    handleResize() {
      if (!this.renderer || !this.camera) return;
      const container = document.getElementById("three-container");
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    },

    update3DHighlight() {
      const hasHoveredEx = Boolean(this.hoveredExerciseMuscles && this.hoveredExerciseMuscles.size > 0);
      const cats = this.getCategoriesMap();
      const selectedExObj = !hasHoveredEx && !this.selectedMuscle && this.selectedExerciseId
        ? this.getExercises().find((e) => e.id === this.selectedExerciseId)
        : null;
      const selectedExMuscles = selectedExObj && (selectedExObj.muscles || []).length
        ? new Set(selectedExObj.muscles)
        : null;
      const selectedExCat = selectedExObj ? cats[selectedExObj.category] : null;
      const selectedExColor = selectedExCat && selectedExCat.color
        ? parseInt(String(selectedExCat.color).replace("#", ""), 16)
        : 0x4493f8;

      for (const mesh of this.muscleMeshes) {
        const mid = mesh.userData.muscleId;
        const hc = mesh.userData.highlightColor || 0x4493f8;
        const isHovMesh = this.hoveredMuscle === mid;
        const isHovEx = hasHoveredEx && this.hoveredExerciseMuscles.has(mid);
        const isSelMuscle = !hasHoveredEx && this.selectedMuscle === mid;
        const isSelEx = Boolean(selectedExMuscles && selectedExMuscles.has(mid));

        if (isHovEx) {
          const hovHex = computeExerciseMeshHex(
            this.hoveredExerciseColor != null ? this.hoveredExerciseColor : hc,
            "hover"
          );
          mesh.material.color.setHex(hovHex);
          mesh.material.emissive.setHex(hovHex);
          mesh.material.emissiveIntensity = 0.12;
          mesh.material.opacity = 1.0;
          mesh.material.transparent = false;
        } else if (isSelEx) {
          const selHex = computeExerciseMeshHex(selectedExColor, "selected");
          mesh.material.color.setHex(selHex);
          mesh.material.emissive.setHex(selHex);
          mesh.material.emissiveIntensity = 0.18;
          mesh.material.opacity = 1.0;
          mesh.material.transparent = false;
        } else if (isSelMuscle) {
          mesh.material.color.setHex(hc);
          mesh.material.emissive.setHex(hc);
          mesh.material.emissiveIntensity = 0.55;
          mesh.material.opacity = 1.0;
          mesh.material.transparent = false;
        } else if (isHovMesh) {
          mesh.material.color.setHex(0xe05252);
          mesh.material.emissive.setHex(hc);
          mesh.material.emissiveIntensity = 0.42;
          mesh.material.opacity = 1.0;
          mesh.material.transparent = false;
        } else if (hasHoveredEx || this.selectedMuscle || selectedExMuscles) {
          mesh.material.color.setHex(0x6e2525);
          mesh.material.emissive.setHex(0x000000);
          mesh.material.emissiveIntensity = 0.0;
          mesh.material.opacity = 1.0;
          mesh.material.transparent = false;
        } else {
          mesh.material.color.setHex(BASE_MUSCLE_HEX);
          mesh.material.emissive.setHex(hc);
          mesh.material.emissiveIntensity = 0.06;
          mesh.material.opacity = 1.0;
          mesh.material.transparent = false;
        }
      }
    },
  };

  window.YOYGAnatomy = AnatomyUI;
})();
