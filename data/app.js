(function () {
  const Store = window.YOYGStore;

  const TAB_TITLES = {
    calo: "Tính Calo (In / Out)",
    calendar: "Lịch tập & Calo",
    anatomy: "Bài tập",
    analytics: "Biểu đồ & Dự đoán",
    knowledge: "Kiến thức Gym",
  };

  const App = {
    activeTab: "calo",
    ubAuthTab: "login",
    sidebarOpen: false,
    _historyDepth: 0,
    _suppressNextPop: false,
    _wasMobilePortrait: null,
    _lastStorageStatus: "",
    _imexCopyTimer: null,

    isMobilePortrait() {
      return window.innerHeight > window.innerWidth * 1.2;
    },

    bindSwipeGesture(el, handlers) {
      if (!el || !handlers) return;
      let startX = 0;
      let startY = 0;
      let startTime = 0;
      let ignoreSwipe = false;

      el.addEventListener(
        "touchstart",
        (e) => {
          if (e.touches.length !== 1) {
            ignoreSwipe = true;
            return;
          }
          const target = e.target;
          if (target && target.closest("input, textarea, select, [data-no-swipe]")) {
            ignoreSwipe = true;
            return;
          }
          const scrollParent = target && target.closest(".table-wrap, .cal-grid-card, .muscle-chips-bar");
          if (scrollParent && scrollParent.scrollWidth > scrollParent.clientWidth + 4) {
            ignoreSwipe = true;
            return;
          }
          ignoreSwipe = false;
          startX = e.touches[0].clientX;
          startY = e.touches[0].clientY;
          startTime = Date.now();
        },
        { passive: true }
      );

      el.addEventListener(
        "touchend",
        (e) => {
          if (ignoreSwipe || !e.changedTouches || e.changedTouches.length !== 1) return;
          const dt = Date.now() - startTime;
          if (dt > 700) return;
          const dx = e.changedTouches[0].clientX - startX;
          const dy = e.changedTouches[0].clientY - startY;
          if (Math.abs(dx) < 55 || Math.abs(dy) > 80) return;
          if (Math.abs(dx) <= Math.abs(dy) * 1.35) return;
          if (dx < 0 && typeof handlers.onSwipeLeft === "function") {
            handlers.onSwipeLeft(e);
          } else if (dx > 0 && typeof handlers.onSwipeRight === "function") {
            handlers.onSwipeRight(e);
          }
        },
        { passive: true }
      );
    },

    pushMobileHistory(layerName) {
      if (!this.isMobilePortrait()) return;
      try {
        window.history.pushState({ yoygMobileLayer: layerName }, "");
        this._historyDepth += 1;
      } catch (e) {}
    },

    popMobileHistorySilently() {
      if (this._historyDepth <= 0) return;
      this._suppressNextPop = true;
      this._historyDepth -= 1;
      try {
        window.history.back();
      } catch (e) {
        this._suppressNextPop = false;
      }
    },

    setSidebarOpen(open, opts) {
      const next = Boolean(open) && this.isMobilePortrait();
      const prev = this.sidebarOpen;
      this.sidebarOpen = next;
      document.body.classList.toggle("sidebar-open", next);
      const toggleBtn = document.getElementById("btn-toggle-sidebar");
      if (toggleBtn) {
        toggleBtn.setAttribute("aria-expanded", next ? "true" : "false");
      }
      if (!prev && next) {
        this.pushMobileHistory("sidebar");
      } else if (prev && !next && !(opts && opts.fromPopState)) {
        this.popMobileHistorySilently();
      }
    },

    updateViewportMode() {
      const isMobile = this.isMobilePortrait();
      document.body.classList.toggle("mobile-portrait", isMobile);
      if (this._wasMobilePortrait === isMobile) return;
      this._wasMobilePortrait = isMobile;

      if (!isMobile) {
        this.sidebarOpen = false;
        document.body.classList.remove("sidebar-open");
        const toggleBtn = document.getElementById("btn-toggle-sidebar");
        if (toggleBtn) toggleBtn.setAttribute("aria-expanded", "false");
      }
      if (window.YOYGAnatomy && typeof window.YOYGAnatomy.onViewportModeChange === "function") {
        window.YOYGAnatomy.onViewportModeChange(isMobile);
      }
      if (window.YOYGKnowledge && typeof window.YOYGKnowledge.onViewportModeChange === "function") {
        window.YOYGKnowledge.onViewportModeChange(isMobile);
      }
    },

    bindMobileDrawerAndHistory() {
      const btnToggle = document.getElementById("btn-toggle-sidebar");
      const btnClose = document.getElementById("btn-close-sidebar");
      const backdrop = document.getElementById("sidebar-backdrop");
      const sidebar = document.getElementById("sidebar");

      if (btnToggle) {
        btnToggle.addEventListener("click", () => this.setSidebarOpen(!this.sidebarOpen));
      }
      if (btnClose) {
        btnClose.addEventListener("click", () => this.setSidebarOpen(false));
      }
      if (backdrop) {
        backdrop.addEventListener("click", () => this.setSidebarOpen(false));
        this.bindSwipeGesture(backdrop, {
          onSwipeLeft: () => {
            if (this.sidebarOpen) this.setSidebarOpen(false);
          },
        });
      }
      if (sidebar) {
        this.bindSwipeGesture(sidebar, {
          onSwipeLeft: () => {
            if (this.sidebarOpen) this.setSidebarOpen(false);
          },
        });
      }

      window.addEventListener("popstate", () => {
        if (this._suppressNextPop) {
          this._suppressNextPop = false;
          return;
        }
        this._historyDepth = Math.max(0, this._historyDepth - 1);
        if (this.sidebarOpen) {
          this.setSidebarOpen(false, { fromPopState: true });
          return;
        }
        if (
          this.activeTab === "anatomy" &&
          window.YOYGAnatomy &&
          window.YOYGAnatomy.mobilePage === "detail"
        ) {
          window.YOYGAnatomy.closeMobileDetail({ fromPopState: true });
          return;
        }
        if (
          this.activeTab === "knowledge" &&
          window.YOYGKnowledge &&
          window.YOYGKnowledge.mobilePage === "detail"
        ) {
          window.YOYGKnowledge.closeMobileDetail({ fromPopState: true });
        }
      });

      window.addEventListener("resize", () => this.updateViewportMode());
      window.addEventListener("orientationchange", () => this.updateViewportMode());
    },

    async init() {
      this.updateViewportMode();
      this.bindModals();
      this.bindMobileDrawerAndHistory();
      this.bindSidebarStorage();
      this.bindNavigation();

      Store.onChange((store, statusText) => {
        this.renderStorageWidget(store, statusText);
      });
      Store.onRemoteData(() => {
        this.refreshAllViews();
      });

      await Store.init();

      window.YOYGCalo.init();
      window.YOYGCalendar.init();
      window.YOYGAnatomy.init();
      if (window.YOYGKnowledge) window.YOYGKnowledge.init();
      if (window.YOYGAnalytics) window.YOYGAnalytics.init();

      window.YOYGCalo.render();
      window.YOYGCalendar.render();
      this.renderStorageWidget(Store, this.getDefaultStorageStatus(Store));
    },

    refreshAllViews() {
      if (window.YOYGCalo) window.YOYGCalo.render();
      if (window.YOYGCalendar) window.YOYGCalendar.render();
      if (window.YOYGAnatomy && window.YOYGAnatomy.selectedExerciseId) {
        const selectedEx = window.YOYGAnatomy
          .getExercises()
          .find((e) => e.id === window.YOYGAnatomy.selectedExerciseId);
        if (selectedEx) {
          window.YOYGAnatomy.renderDetail(selectedEx, window.YOYGAnatomy.selectedVarIdx);
        }
      }
      if (window.YOYGAnalytics) {
        window.YOYGAnalytics._bwpSeeded = false;
        window.YOYGAnalytics._initializedMetricsSet = false;
        if (this.activeTab === "analytics") {
          window.YOYGAnalytics.onShow();
        } else {
          window.YOYGAnalytics.seedFromLatestProfile();
        }
      }
      const imexModal = document.getElementById("modal-imex");
      if (imexModal && imexModal.style.display !== "none") {
        const codeEl = document.getElementById("imex-json-code");
        const srcEl = document.getElementById("imex-source-label");
        if (codeEl) codeEl.textContent = Store.exportJson();
        if (srcEl) srcEl.textContent = this.getImexSourceLabel(Store);
      }
    },

    switchTab(tabName) {
      this.activeTab = tabName;
      document.querySelectorAll(".nav-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.tab === tabName);
      });
      document.querySelectorAll(".tab-panel").forEach((panel) => {
        panel.classList.toggle("active", panel.id === `panel-${tabName}`);
      });

      const titleEl = document.getElementById("mobile-topbar-title");
      if (titleEl) {
        titleEl.textContent = TAB_TITLES[tabName] || "YOYG Tracker";
      }

      if (tabName === "calo") {
        window.YOYGCalo.render();
      } else if (tabName === "calendar") {
        window.YOYGCalendar.render();
      } else if (tabName === "anatomy") {
        window.YOYGAnatomy.onShow();
      } else if (tabName === "knowledge" && window.YOYGKnowledge) {
        window.YOYGKnowledge.onShow();
      } else if (tabName === "analytics" && window.YOYGAnalytics) {
        window.YOYGAnalytics.onShow();
      }
    },

    bindNavigation() {
      document.querySelectorAll(".nav-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.switchTab(btn.dataset.tab);
          if (this.sidebarOpen) {
            this.setSidebarOpen(false);
          }
        });
      });
    },

    closeTopmostModal() {
      const openModals = Array.from(document.querySelectorAll(".modal-backdrop")).filter((el) => {
        if (el.style.display === "none") return false;
        return window.getComputedStyle(el).display !== "none";
      });
      if (openModals.length === 0) return false;

      openModals.sort((a, b) => {
        const za = parseInt(window.getComputedStyle(a).zIndex, 10) || 100;
        const zb = parseInt(window.getComputedStyle(b).zIndex, 10) || 100;
        return za - zb;
      });
      const topModal = openModals[openModals.length - 1];
      if (document.activeElement && topModal.contains(document.activeElement) && typeof document.activeElement.blur === "function") {
        document.activeElement.blur();
      }
      topModal.style.display = "none";
      return true;
    },

    bindModals() {
      document.querySelectorAll("[data-close]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const modal = document.getElementById(btn.dataset.close);
          if (modal) modal.style.display = "none";
        });
      });
      document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
        backdrop.addEventListener("click", (e) => {
          if (e.target === backdrop) backdrop.style.display = "none";
        });
      });
      window.addEventListener(
        "keydown",
        (e) => {
          if (e.key !== "Escape") return;
          if (this.closeTopmostModal()) {
            e.preventDefault();
            e.stopPropagation();
          } else if (document.getElementById("mode-dot-wrap")?.classList.contains("is-open")) {
            e.preventDefault();
            this.closeModeDotPopup();
          } else if (this.sidebarOpen) {
            e.preventDefault();
            this.setSidebarOpen(false);
          } else if (window.YOYGCalendar && window.YOYGCalendar.editingDate) {
            e.preventDefault();
            window.YOYGCalendar.editingDate = null;
            window.YOYGCalendar.render();
          }
        },
        true
      );
    },

    closeModeDotPopup() {
      const wrap = document.getElementById("mode-dot-wrap");
      const btn = document.getElementById("mode-dot-btn");
      if (wrap) wrap.classList.remove("is-open");
      if (btn) btn.setAttribute("aria-expanded", "false");
    },

    getDefaultStorageStatus(store) {
      if (store.mode === "userbase") {
        if (store._ubSyncing) return "Đang đồng bộ Userbase...";
        if (store.getUbUsername()) {
          return store._ubDbOpen ? "Đã đồng bộ Userbase" : "Offline (dữ liệu cache)";
        }
        return "Chưa đăng nhập";
      }
      if (store.mode === "backend") {
        return store.apiBase && store.userId ? "Đã kết nối Backend" : "Chưa kết nối Backend";
      }
      return "Static Web (LocalStorage)";
    },

    getImexSourceLabel(store) {
      if (store.mode === "userbase") {
        const ubName = store.getUbUsername();
        return ubName
          ? `Nơi lưu đang chọn: Userbase (${ubName})`
          : "Nơi lưu đang chọn: Userbase (Chưa đăng nhập)";
      }
      if (store.mode === "backend") {
        return store.apiBase && store.userId
          ? `Nơi lưu đang chọn: Backend JSON (${store.userId})`
          : "Nơi lưu đang chọn: Backend JSON (Chưa kết nối)";
      }
      return "Nơi lưu đang chọn: Static Web (LocalStorage)";
    },

    openImexModal() {
      if (this.sidebarOpen) this.setSidebarOpen(false);
      this.closeModeDotPopup();
      const srcEl = document.getElementById("imex-source-label");
      const codeEl = document.getElementById("imex-json-code");
      const preEl = document.getElementById("imex-code-pre");
      const inputEl = document.getElementById("imex-import-input");
      const msgEl = document.getElementById("imex-import-msg");
      const copyBtn = document.getElementById("btn-imex-copy");
      const modal = document.getElementById("modal-imex");

      if (srcEl) srcEl.textContent = this.getImexSourceLabel(Store);
      if (codeEl) codeEl.textContent = Store.exportJson();
      if (inputEl) inputEl.value = "";
      if (msgEl) {
        msgEl.textContent = "";
        msgEl.style.color = "";
      }
      if (copyBtn) {
        clearTimeout(this._imexCopyTimer);
        copyBtn.innerHTML = '<i class="far fa-copy"></i> Copy';
      }
      if (modal) modal.style.display = "flex";
      if (preEl) preEl.scrollTop = 0;
    },

    async copyTextToClipboard(text) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        try {
          await navigator.clipboard.writeText(text);
          return true;
        } catch (e) {}
      }
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-9999px";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch (e) {
        ok = false;
      }
      document.body.removeChild(ta);
      return ok;
    },

    renderStorageWidget(store, statusText) {
      const modeSelect = document.getElementById("storage-mode-select");
      const modeDot = document.getElementById("mode-dot");
      const saveInd = document.getElementById("save-indicator");
      const backendBox = document.getElementById("backend-user-controls");
      const backendConn = document.getElementById("backend-connected-box");
      const backendOff = document.getElementById("backend-offline-box");
      const localBox = document.getElementById("local-user-controls");
      const ubBox = document.getElementById("userbase-user-controls");
      const ubGuest = document.getElementById("ub-guest-box");
      const ubLogged = document.getElementById("ub-logged-box");

      if (modeSelect && modeSelect.value !== store.mode) {
        modeSelect.value = store.mode;
      }

      if (store.mode === "backend") {
        backendBox.style.display = "flex";
        localBox.style.display = "none";
        ubBox.style.display = "none";
        const isConnected = Boolean(store.apiBase && store.userId);
        backendConn.style.display = isConnected ? "flex" : "none";
        backendOff.style.display = isConnected ? "none" : "flex";
        modeDot.className = `fas fa-circle fa-mode-dot ${isConnected ? "on" : "off"}`;
        document.getElementById("current-user-id").textContent = store.userId || "--------";
      } else if (store.mode === "userbase") {
        backendBox.style.display = "none";
        localBox.style.display = "none";
        ubBox.style.display = "flex";
        const ubName = store.getUbUsername();
        const isLoggedIn = Boolean(ubName);
        const isSynced = Boolean(ubName && store._ubDbOpen);
        ubGuest.style.display = isLoggedIn ? "none" : "block";
        ubLogged.style.display = isLoggedIn ? "flex" : "none";
        modeDot.className = `fas fa-circle fa-mode-dot ${isSynced ? "on" : "off"}`;
        document.getElementById("ub-current-user").textContent = ubName || "--------";
      } else {
        modeDot.className = "fas fa-circle fa-mode-dot off";
        backendBox.style.display = "none";
        localBox.style.display = "flex";
        ubBox.style.display = "none";
      }
      if (statusText) this._lastStorageStatus = statusText;
      saveInd.textContent = statusText || this._lastStorageStatus || this.getDefaultStorageStatus(store);

      const imexModal = document.getElementById("modal-imex");
      if (imexModal && imexModal.style.display !== "none") {
        const srcEl = document.getElementById("imex-source-label");
        if (srcEl) srcEl.textContent = this.getImexSourceLabel(store);
      }
      if (window.YOYGAnatomy && typeof window.YOYGAnatomy.updateApplyEditButton === "function") {
        window.YOYGAnatomy.updateApplyEditButton();
      }
    },

    setUserbaseAuthTab(tabName) {
      this.ubAuthTab = tabName === "register" ? "register" : "login";
      const isReg = this.ubAuthTab === "register";

      document.querySelectorAll("[data-ub-tab]").forEach((btn) => {
        const active = btn.dataset.ubTab === this.ubAuthTab;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-selected", active ? "true" : "false");
      });

      document.getElementById("ub-field-email").style.display = isReg ? "flex" : "none";
      document.getElementById("ub-field-confirm").style.display = isReg ? "flex" : "none";
      document.getElementById("ub-register-rules").style.display = isReg ? "block" : "none";
      document.getElementById("ub-auth-password").setAttribute("autocomplete", isReg ? "new-password" : "current-password");
      document.getElementById("btn-ub-submit").textContent = isReg ? "Register" : "Login";
      document.getElementById("ub-auth-error").textContent = "";
    },

    openUserbaseAuthModal(defaultTab) {
      if (this.sidebarOpen) this.setSidebarOpen(false);
      this.setUserbaseAuthTab(defaultTab || "login");
      document.getElementById("ub-auth-username").value = "";
      document.getElementById("ub-auth-email").value = "";
      document.getElementById("ub-auth-password").value = "";
      document.getElementById("ub-auth-confirm").value = "";
      document.getElementById("ub-auth-error").textContent = "";
      document.getElementById("modal-userbase-auth").style.display = "flex";
      setTimeout(() => document.getElementById("ub-auth-username").focus(), 30);
    },

    openRenameModal() {
      if (this.sidebarOpen) this.setSidebarOpen(false);
      const isUb = Store.mode === "userbase";
      const titleEl = document.getElementById("rename-modal-title");
      const descEl = document.getElementById("rename-modal-desc");
      const inp = document.getElementById("rename-user-input");

      if (isUb) {
        titleEl.innerHTML = '<i class="fas fa-pen"></i> Đổi Tên Userbase';
        descEl.innerHTML =
          "Chỉ dùng <code>a-z</code>, <code>A-Z</code>, <code>0-9</code>, <code>-</code>, <code>_</code>. Không dấu cách, dài 6–16 ký tự. Hệ thống sẽ cập nhật username trên Userbase.";
        inp.value = Store.getUbUsername() || "";
      } else {
        titleEl.innerHTML = '<i class="fas fa-pen"></i> Đổi Tên Userdata';
        descEl.innerHTML =
          "Chỉ dùng <code>a-z</code>, <code>A-Z</code>, <code>0-9</code>, <code>-</code>, <code>_</code>. Không dấu cách, dài 6–16 ký tự. Backend sẽ kiểm tra trùng lặp.";
        inp.value = Store.userId || "";
      }
      document.getElementById("rename-user-error").textContent = "";
      document.getElementById("modal-rename-user").style.display = "flex";
      setTimeout(() => inp.focus(), 30);
    },

    bindSidebarStorage() {
      const modeSelect = document.getElementById("storage-mode-select");
      modeSelect.addEventListener("change", async (e) => {
        const nextMode = e.target.value;
        this._lastStorageStatus = "";
        this.closeModeDotPopup();
        modeSelect.disabled = true;
        try {
          await Store.setMode(nextMode);
          this.refreshAllViews();
        } finally {
          modeSelect.disabled = false;
        }
      });

      const dotWrap = document.getElementById("mode-dot-wrap");
      const dotBtn = document.getElementById("mode-dot-btn");
      const dotPopup = document.getElementById("mode-dot-popup");
      if (dotBtn && dotWrap) {
        dotBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          const willOpen = !dotWrap.classList.contains("is-open");
          dotWrap.classList.toggle("is-open", willOpen);
          dotBtn.setAttribute("aria-expanded", willOpen ? "true" : "false");
        });
      }
      if (dotPopup) {
        dotPopup.addEventListener("click", (e) => e.stopPropagation());
      }
      document.addEventListener("click", () => this.closeModeDotPopup());

      // Shared Import / Export Modal (im/ex)
      document.getElementById("btn-open-imex").addEventListener("click", () => {
        this.openImexModal();
      });

      document.getElementById("btn-imex-copy").addEventListener("click", async () => {
        const btn = document.getElementById("btn-imex-copy");
        const ok = await this.copyTextToClipboard(Store.exportJson());
        clearTimeout(this._imexCopyTimer);
        if (ok) {
          btn.innerHTML = '<i class="fas fa-check"></i> Đã copy';
        } else {
          btn.innerHTML = '<i class="fas fa-times"></i> Lỗi copy';
        }
        this._imexCopyTimer = setTimeout(() => {
          btn.innerHTML = '<i class="far fa-copy"></i> Copy';
        }, 1600);
      });

      const imexInput = document.getElementById("imex-import-input");
      const imexMsg = document.getElementById("imex-import-msg");
      const doImexImport = () => {
        const raw = imexInput.value.trim();
        imexMsg.style.color = "var(--red)";
        if (!raw) {
          imexMsg.textContent = "Vui lòng dán chuỗi JSON cần import.";
          return;
        }
        if (Store.mode === "userbase" && (!Store.ubUser || (!Store._ubDbOpen && !Store._ubSyncing))) {
          imexMsg.textContent = "Vui lòng đăng nhập Userbase trước khi Import dữ liệu vào Userbase.";
          return;
        }
        if (Store.mode === "backend" && (!Store.apiBase || !Store.userId)) {
          imexMsg.textContent = "Chưa kết nối Backend JSON (server.py). Hãy kết nối trước khi Import.";
          return;
        }
        try {
          Store.importJson(raw);
          document.getElementById("imex-json-code").textContent = Store.exportJson();
          imexInput.value = "";
          this.refreshAllViews();
          imexMsg.style.color = "var(--green)";
          imexMsg.textContent = "Đã ghi đè và lưu dữ liệu thành công!";
        } catch (err) {
          imexMsg.style.color = "var(--red)";
          imexMsg.textContent =
            err instanceof SyntaxError
              ? "Chuỗi JSON không hợp lệ. Vui lòng kiểm tra cú pháp."
              : err.message || "Lỗi khi import JSON.";
        }
      };

      imexInput.addEventListener("paste", (e) => {
        const clip = e.clipboardData && e.clipboardData.getData("text");
        if (clip && /[\r\n]/.test(clip)) {
          e.preventDefault();
          const flattened = clip.replace(/[\r\n]+/g, " ").trim();
          const start = typeof imexInput.selectionStart === "number" ? imexInput.selectionStart : imexInput.value.length;
          const end = typeof imexInput.selectionEnd === "number" ? imexInput.selectionEnd : imexInput.value.length;
          imexInput.value = imexInput.value.slice(0, start) + flattened + imexInput.value.slice(end);
          const caret = start + flattened.length;
          imexInput.setSelectionRange(caret, caret);
          imexMsg.textContent = "";
        }
      });

      imexInput.addEventListener("input", () => {
        imexMsg.textContent = "";
      });

      imexInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          doImexImport();
        }
      });

      document.getElementById("btn-imex-import").addEventListener("click", doImexImport);

      const retryBackend = async () => {
        modeSelect.disabled = true;
        try {
          await Store.setMode("backend");
          this.refreshAllViews();
        } finally {
          modeSelect.disabled = false;
        }
      };

      document.getElementById("btn-retry-backend").addEventListener("click", retryBackend);
      document.getElementById("btn-ping-backend").addEventListener("click", retryBackend);

      // Switch User Modal (Backend JSON)
      document.getElementById("btn-switch-user").addEventListener("click", () => {
        if (this.sidebarOpen) this.setSidebarOpen(false);
        const inp = document.getElementById("switch-user-input");
        inp.value = "";
        document.getElementById("switch-user-error").textContent = "";
        document.getElementById("modal-switch-user").style.display = "flex";
        setTimeout(() => inp.focus(), 30);
      });

      const doSwitchUser = async () => {
        const err = document.getElementById("switch-user-error");
        err.textContent = "";
        try {
          await Store.switchBackendUser(document.getElementById("switch-user-input").value);
          document.getElementById("modal-switch-user").style.display = "none";
          this.refreshAllViews();
        } catch (e) {
          err.textContent = e.message;
        }
      };

      document.getElementById("btn-do-switch-user").addEventListener("click", doSwitchUser);
      document.getElementById("switch-user-input").addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          doSwitchUser();
        }
      });

      document.getElementById("btn-create-new-user").addEventListener("click", async () => {
        const err = document.getElementById("switch-user-error");
        err.textContent = "";
        try {
          await Store.createNewBackendUser();
          document.getElementById("modal-switch-user").style.display = "none";
          this.refreshAllViews();
        } catch (e) {
          err.textContent = e.message;
        }
      });

      // Rename User Modal (Backend JSON & Userbase)
      document.getElementById("btn-rename-user").addEventListener("click", () => this.openRenameModal());
      document.getElementById("btn-ub-rename").addEventListener("click", () => this.openRenameModal());

      document.getElementById("rename-user-input").addEventListener("input", (e) => {
        const val = e.target.value;
        const err = document.getElementById("rename-user-error");
        if (val && !Store.USER_ID_RE.test(val)) {
          err.textContent = "Chỉ dùng a-z, A-Z, 0-9, -, _, không khoảng trắng, dài 6-16 ký tự.";
        } else {
          err.textContent = "";
        }
      });

      const doRenameUser = async () => {
        const btn = document.getElementById("btn-do-rename-user");
        const err = document.getElementById("rename-user-error");
        err.textContent = "";
        btn.disabled = true;
        try {
          const val = document.getElementById("rename-user-input").value;
          if (Store.mode === "userbase") {
            await Store.renameUserbaseUser(val);
          } else {
            await Store.renameBackendUser(val);
          }
          document.getElementById("modal-rename-user").style.display = "none";
        } catch (e) {
          err.textContent = e.message;
        } finally {
          btn.disabled = false;
        }
      };

      document.getElementById("btn-do-rename-user").addEventListener("click", doRenameUser);
      document.getElementById("rename-user-input").addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          doRenameUser();
        }
      });

      // Userbase Auth Modal & Logout
      document.getElementById("btn-ub-open-auth").addEventListener("click", () => {
        this.openUserbaseAuthModal("login");
      });

      document.querySelectorAll("[data-ub-tab]").forEach((tabBtn) => {
        tabBtn.addEventListener("click", () => {
          this.setUserbaseAuthTab(tabBtn.dataset.ubTab);
        });
      });

      ["ub-auth-username", "ub-auth-email", "ub-auth-password", "ub-auth-confirm"].forEach((id) => {
        document.getElementById(id).addEventListener("input", () => {
          document.getElementById("ub-auth-error").textContent = "";
        });
      });

      document.getElementById("ub-auth-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const errEl = document.getElementById("ub-auth-error");
        const submitBtn = document.getElementById("btn-ub-submit");
        const username = document.getElementById("ub-auth-username").value;
        const email = document.getElementById("ub-auth-email").value;
        const password = document.getElementById("ub-auth-password").value;
        const confirmPassword = document.getElementById("ub-auth-confirm").value;

        errEl.textContent = "";
        submitBtn.disabled = true;
        submitBtn.textContent = "Đang xử lý...";

        try {
          if (this.ubAuthTab === "register") {
            await Store.registerUserbase({ username, email, password, confirmPassword });
          } else {
            await Store.loginUserbase({ username, password });
          }
          document.getElementById("modal-userbase-auth").style.display = "none";
          this.refreshAllViews();
        } catch (err) {
          errEl.textContent = err.message;
        } finally {
          submitBtn.disabled = false;
          submitBtn.textContent = this.ubAuthTab === "register" ? "Register" : "Login";
        }
      });

      document.getElementById("btn-ub-logout").addEventListener("click", async () => {
        const btn = document.getElementById("btn-ub-logout");
        btn.disabled = true;
        try {
          await Store.logoutUserbase();
          this.refreshAllViews();
        } catch (e) {
          alert(e.message || "Không thể đăng xuất Userbase.");
        } finally {
          btn.disabled = false;
        }
      });

      // Local Export / Import
      document.getElementById("btn-export-local").addEventListener("click", () => {
        const blob = new Blob([Store.exportJson()], { type: "application/json;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `yoyg_userdata_${window.YOYGCalo.todayStr()}.json`;
        a.click();
        URL.revokeObjectURL(url);
      });

      document.getElementById("btn-import-local").addEventListener("click", () => {
        document.getElementById("import-local-file").click();
      });

      document.getElementById("import-local-file").addEventListener("change", (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            Store.importJson(reader.result);
            this.refreshAllViews();
          } catch (err) {
            alert("File JSON không hợp lệ.");
          }
        };
        reader.readAsText(file);
        e.target.value = "";
      });
    },
  };

  window.YOYGApp = App;
  document.addEventListener("DOMContentLoaded", () => App.init());
})();
