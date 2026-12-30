(function () {
  const LOCAL_DATA_KEY = "yoyg_local_data_v1";
  const BACKEND_UID_KEY = "yoyg_backend_user_id";
  const LAST_USER_MODE_KEY = "yoyg_last_user_mode";
  const UB_LAST_USER_KEY = "yoyg_ub_last_user_v1";
  const UB_CACHE_PREFIX = "yoyg_ub_cache_v1:";
  const UB_STORAGE_PREFIX = "yoyg_";
  const VALID_MODES = ["local", "backend", "userbase"];
  const USERBASE_APP_ID = "3524161b-599a-4758-a7a5-b39b763cbb91";
  const USERBASE_DB_NAME = "yoyg_userdata_v1";
  const USER_ID_RE = /^[a-zA-Z0-9_-]{6,16}$/;
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const UB_MAX_ITEM_BYTES = 8000;
  const UB_MAX_TX_OPS = 10;
  const UB_SESSION_LENGTH_HOURS = 8760; // 365 ngày

  // Isolate Userbase SDK session & seed keys per app so fitness_tracker and todolist can use different usernames on the same origin
  function installUserbaseStorageNamespace(prefix) {
    if (!prefix || typeof Storage === "undefined" || !Storage.prototype) return;
    if (Storage.prototype.__ubNamespacedPrefix === prefix) return;
    const origGet = Storage.prototype.getItem;
    const origSet = Storage.prototype.setItem;
    const origRemove = Storage.prototype.removeItem;

    function mapUbKey(key) {
      if (key === "userbaseCurrentSession") return prefix + key;
      if (typeof key === "string" && key.startsWith("userbaseSeed.")) return prefix + key;
      return key;
    }

    Storage.prototype.getItem = function (key) {
      return origGet.call(this, mapUbKey(key));
    };
    Storage.prototype.setItem = function (key, value) {
      return origSet.call(this, mapUbKey(key), value);
    };
    Storage.prototype.removeItem = function (key) {
      return origRemove.call(this, mapUbKey(key));
    };
    Storage.prototype.__ubNamespacedPrefix = prefix;
  }

  installUserbaseStorageNamespace(UB_STORAGE_PREFIX);

  function isValidPassword(pw) {
    return (
      typeof pw === "string" &&
      pw.length >= 6 &&
      /[a-z]/.test(pw) &&
      /[A-Z]/.test(pw) &&
      /[0-9]/.test(pw)
    );
  }

  function defaultData() {
    return {
      profile: {
        gender: "male",
        weightKg: 70,
        heightCm: 170,
        age: 28,
        rmrFormula: "mifflin",
        bodyFatPct: 18,
        lbmKg: 57.4,
        workFactor: 1.2,
        activityFactor: 1.2,
        goal: "cut",
        targetWeightKg: 65,
        rmr: 1628,
        baseOut: 1954,
      },
      customFoods: [],
      days: {},
      exerciseNotes: {},
      deletedRefs: {},
      resourceEdits: {},
    };
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function snapWorkFactor(raw) {
    const allowed = [1.2, 1.375, 1.55, 1.725];
    const num = Number(raw);
    if (!Number.isFinite(num)) return 1.2;
    let best = 1.2;
    let bestDiff = Infinity;
    for (const a of allowed) {
      const d = Math.abs(num - a);
      if (d < bestDiff) {
        bestDiff = d;
        best = a;
      }
    }
    return best;
  }

  function ensureDayShape(day) {
    const out = day && typeof day === "object" ? day : {};
    if (!Array.isArray(out.foods)) out.foods = [];
    if (!Array.isArray(out.workouts)) out.workouts = [];
    out.workouts = out.workouts.map((w) => {
      if (!w || typeof w !== "object") return w;
      if (w.minutes !== null && w.minutes !== undefined && w.minutes !== "") {
        const wm = Number(w.minutes);
        w.minutes = Number.isFinite(wm) && wm >= 0 ? wm : null;
      } else {
        w.minutes = null;
      }
      return w;
    });
    if (!Array.isArray(out.cardios)) out.cardios = [];
    if (out.workoutMinutes !== null && out.workoutMinutes !== undefined && out.workoutMinutes !== "") {
      const m = Number(out.workoutMinutes);
      out.workoutMinutes = Number.isFinite(m) && m >= 0 ? m : null;
    } else {
      out.workoutMinutes = null;
    }
    if (!out.metrics || typeof out.metrics !== "object" || Array.isArray(out.metrics)) {
      out.metrics = null;
    }
    return out;
  }

  function ensureShape(data) {
    const base = defaultData();
    const out = Object.assign(base, data || {});
    const rawProfile = (data && data.profile) || {};
    out.profile = Object.assign(defaultData().profile, rawProfile);

    if (!["mifflin", "katch", "cunningham"].includes(out.profile.rmrFormula)) {
      out.profile.rmrFormula = "mifflin";
    }
    const w = Number(out.profile.weightKg) || 70;
    let bf = Number(out.profile.bodyFatPct);
    if (!Number.isFinite(bf) || bf < 3 || bf > 60) bf = 18;
    out.profile.bodyFatPct = Math.round(bf * 10) / 10;

    let lbm = Number(out.profile.lbmKg);
    if (!Number.isFinite(lbm) || lbm <= 0 || lbm > w) {
      lbm = Math.round(w * (1 - out.profile.bodyFatPct / 100) * 10) / 10;
    }
    out.profile.lbmKg = lbm;

    const wf = snapWorkFactor(
      rawProfile.workFactor != null
        ? rawProfile.workFactor
        : rawProfile.allInFactor != null
          ? rawProfile.allInFactor
          : rawProfile.activityFactor
    );
    out.profile.workFactor = wf;
    out.profile.activityFactor = wf;

    if (!Array.isArray(out.customFoods)) out.customFoods = [];
    if (!out.days || typeof out.days !== "object") out.days = {};
    Object.keys(out.days).forEach((k) => {
      out.days[k] = ensureDayShape(out.days[k]);
    });
    if (!out.exerciseNotes || typeof out.exerciseNotes !== "object") out.exerciseNotes = {};
    if (!out.deletedRefs || typeof out.deletedRefs !== "object") out.deletedRefs = {};
    if (!out.resourceEdits || typeof out.resourceEdits !== "object") out.resourceEdits = {};
    return out;
  }

  function getApiBases() {
    const bases = [];
    if (window.location.protocol === "http:" || window.location.protocol === "https:") {
      bases.push(window.location.origin);
    }
    if (!bases.includes("http://127.0.0.1:8765")) bases.push("http://127.0.0.1:8765");
    if (!bases.includes("http://localhost:8765")) bases.push("http://localhost:8765");
    return bases;
  }

  async function fetchWithTimeout(url, options, timeoutMs) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs || 1200);
    try {
      return await fetch(url, Object.assign({}, options || {}, { signal: ctrl.signal }));
    } finally {
      clearTimeout(timer);
    }
  }

  function utf8ByteLength(str) {
    if (window.TextEncoder) {
      return new TextEncoder().encode(str).length;
    }
    return unescape(encodeURIComponent(str)).length;
  }

  function buildUbChunks(jsonStr, rev) {
    const chunks = [];
    let pos = 0;
    let idx = 0;
    while (pos < jsonStr.length || idx === 0) {
      let step = Math.min(3200, jsonStr.length - pos);
      let slice = jsonStr.slice(pos, pos + step);
      while (step > 200 && utf8ByteLength(JSON.stringify({ rev, idx, d: slice })) > UB_MAX_ITEM_BYTES) {
        step = Math.floor(step * 0.7);
        slice = jsonStr.slice(pos, pos + step);
      }
      chunks.push({ rev, idx, d: slice });
      pos += step;
      idx += 1;
      if (pos >= jsonStr.length) break;
    }
    return chunks;
  }

  function formatUbError(err, attemptedUsername) {
    if (!err) return "Có lỗi xảy ra với Userbase.";
    const name = err.name || "";
    switch (name) {
      case "UsernameAlreadyExists":
        return `Username '${attemptedUsername || ""}' đã tồn tại, vui lòng chọn tên khác.`;
      case "UsernameOrPasswordMismatch":
        return "Sai username hoặc mật khẩu.";
      case "UserNotFound":
        return "Không tìm thấy tài khoản này.";
      case "EmailNotValid":
        return "Địa chỉ email không hợp lệ.";
      case "PasswordTooShort":
        return "Mật khẩu tối thiểu 6 ký tự.";
      case "PasswordAttemptLimitExceeded":
        return "Thử sai quá nhiều lần. Vui lòng đợi giây lát rồi thử lại.";
      case "DomainNotWhitelisted":
        return `Tên miền (${window.location.origin}) chưa được whitelist trong Userbase Dashboard.`;
      case "AppIdNotValid":
        return "Mã App ID Userbase không hợp lệ.";
      case "Timeout":
        return "Kết nối Userbase bị quá thời gian (Timeout).";
      case "Reconnecting":
        return "Userbase đang kết nối lại, vui lòng thử lại sau giây lát.";
      case "UserNotSignedIn":
        return "Bạn chưa đăng nhập Userbase.";
      default:
        return err.message || "Lỗi kết nối Userbase.";
    }
  }

  const Store = {
    mode: "local", // "local" | "backend" | "userbase"
    apiBase: null,
    userId: null,
    ubUser: null,
    _ubInitialized: false,
    _ubDbOpen: false,
    _ubDbReady: false,
    _ubSyncing: false,
    _ubSyncPromise: null,
    _dirtyWhileSyncing: false,
    _ubItems: new Map(),
    _ubWriteQueue: Promise.resolve(),
    _lastSavedUbRev: null,
    _pendingMode: null,
    data: defaultData(),
    _saveTimer: null,
    _listeners: [],
    _remoteListeners: [],

    onChange(fn) {
      this._listeners.push(fn);
    },

    onRemoteData(fn) {
      this._remoteListeners.push(fn);
    },

    _notify(statusText) {
      this._listeners.forEach((fn) => fn(this, statusText));
    },

    _notifyRemoteData() {
      this._remoteListeners.forEach((fn) => fn(this));
    },

    getUbUsername() {
      if (!this.ubUser) return null;
      const profileName = this.ubUser.profile && this.ubUser.profile.displayName;
      return profileName || this.ubUser.username || null;
    },

    loadLocalData() {
      try {
        const raw = localStorage.getItem(LOCAL_DATA_KEY);
        if (raw) return ensureShape(JSON.parse(raw));
      } catch (e) {}
      return defaultData();
    },

    saveLocalData() {
      try {
        localStorage.setItem(LOCAL_DATA_KEY, JSON.stringify(this.data));
      } catch (e) {}
    },

    getLastUserMode() {
      try {
        const mode = localStorage.getItem(LAST_USER_MODE_KEY);
        return VALID_MODES.includes(mode) ? mode : null;
      } catch (e) {
        return null;
      }
    },

    saveLastUserMode(mode) {
      if (!VALID_MODES.includes(mode)) return;
      try {
        localStorage.setItem(LAST_USER_MODE_KEY, mode);
      } catch (e) {}
    },

    clearLastUserMode() {
      try {
        localStorage.removeItem(LAST_USER_MODE_KEY);
      } catch (e) {}
    },

    getUbCacheKey(username) {
      const norm = String(username || "").trim().toLowerCase();
      return norm ? `${UB_CACHE_PREFIX}${norm}` : null;
    },

    getLastUbUser() {
      try {
        const raw = localStorage.getItem(UB_LAST_USER_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        const norm = String((parsed && parsed.username) || "").trim().toLowerCase();
        if (!norm) return null;
        return {
          username: norm,
          displayName: String((parsed && parsed.displayName) || norm),
        };
      } catch (e) {
        return null;
      }
    },

    saveLastUbUser(user) {
      if (!user || !user.username) return;
      const norm = String(user.username).trim().toLowerCase();
      const displayName = (user.profile && user.profile.displayName) || user.username;
      try {
        localStorage.setItem(UB_LAST_USER_KEY, JSON.stringify({ username: norm, displayName }));
      } catch (e) {}
    },

    clearLastUbUser() {
      try {
        localStorage.removeItem(UB_LAST_USER_KEY);
      } catch (e) {}
    },

    loadUbCache(username) {
      const key = this.getUbCacheKey(username);
      if (!key) return null;
      try {
        const raw = localStorage.getItem(key);
        if (raw) return ensureShape(JSON.parse(raw));
      } catch (e) {}
      return null;
    },

    saveUbCache(username, dataObj) {
      const key = this.getUbCacheKey(username);
      if (!key) return;
      try {
        localStorage.setItem(key, JSON.stringify(dataObj || this.data));
      } catch (e) {}
    },

    removeUbCache(username) {
      const key = this.getUbCacheKey(username);
      if (!key) return;
      try {
        localStorage.removeItem(key);
      } catch (e) {}
    },

    async findBackendBase() {
      for (const base of getApiBases()) {
        try {
          const res = await fetchWithTimeout(`${base}/api/ping`, { method: "GET" }, 900);
          if (res.ok) {
            const json = await res.json();
            if (json && json.ok) return base;
          }
        } catch (e) {}
      }
      return null;
    },

    async detectBackend() {
      const base = await this.findBackendBase();
      if (base) {
        this.apiBase = base;
        this.mode = "backend";
        return true;
      }
      this.apiBase = null;
      this.mode = "local";
      return false;
    },

    async _loadOrCreateBackendUser() {
      const savedId = localStorage.getItem(BACKEND_UID_KEY);
      if (savedId && USER_ID_RE.test(savedId)) {
        try {
          const r = await fetchWithTimeout(`${this.apiBase}/api/user/${encodeURIComponent(savedId)}`, {}, 2000);
          if (r.ok) {
            const j = await r.json();
            this.userId = j.id;
            this.data = ensureShape(j.data);
            this._notify("Đã đồng bộ Backend");
            return;
          }
        } catch (e) {}
      }
      await this.createNewBackendUser(this.loadLocalData());
    },

    async _tryInitBackend() {
      const base = await this.findBackendBase();
      if (!base) return false;
      try {
        this.apiBase = base;
        this.mode = "backend";
        await this._loadOrCreateBackendUser();
        return true;
      } catch (e) {
        this.apiBase = null;
        this.userId = null;
        return false;
      }
    },

    async _tryInitUserbase() {
      try {
        const session = await this.ensureUserbaseInit();
        if (session && session.user) {
          this.ubUser = session.user;
          this.mode = "userbase";
          this.saveLastUbUser(session.user);
          await this.openUserbaseDb(this.loadLocalData());
          this._notify("Đã đồng bộ Userbase");
          return true;
        }
      } catch (e) {}
      this.ubUser = null;
      this._ubDbOpen = false;
      this._ubDbReady = false;
      this._ubSyncing = false;
      this._dirtyWhileSyncing = false;
      this._ubItems.clear();
      return false;
    },

    async _syncUserbaseInBackground(cachedUsernameLower) {
      const expectedLower = String(cachedUsernameLower || "").trim().toLowerCase();
      try {
        const session = await this.ensureUserbaseInit();
        if (this.mode !== "userbase") {
          this._ubSyncing = false;
          this._dirtyWhileSyncing = false;
          return false;
        }
        if (session && session.user) {
          const liveLower = String(session.user.username || "").trim().toLowerCase();
          const sameUser = Boolean(expectedLower && liveLower === expectedLower);
          const preserveLocal = Boolean(this._dirtyWhileSyncing && sameUser);
          const beforeJson = JSON.stringify(this.data);

          this.ubUser = session.user;
          this.saveLastUbUser(session.user);
          await this.openUserbaseDb(this.loadLocalData(), { preserveLocalData: preserveLocal });
          if (this.mode !== "userbase") return false;

          this._ubSyncing = false;
          this._dirtyWhileSyncing = false;
          this.saveLastUserMode("userbase");
          this._notify("Đã đồng bộ Userbase");
          if (!preserveLocal && JSON.stringify(this.data) !== beforeJson) {
            this._notifyRemoteData();
          }
          return true;
        }
        // Session explicitly expired on server
        this.clearLastUbUser();
        this.ubUser = null;
        this._ubDbOpen = false;
        this._ubDbReady = false;
        this._ubSyncing = false;
        this._dirtyWhileSyncing = false;
        this._ubItems.clear();
        await this._initBackendOrLocal();
        this._notifyRemoteData();
        return false;
      } catch (e) {
        this._ubSyncing = false;
        if (this.mode === "userbase") {
          this._notify("Offline (dữ liệu cache)");
        }
        return false;
      }
    },

    _initLocal() {
      this.apiBase = null;
      this.userId = null;
      this.mode = "local";
      this._ubSyncing = false;
      this._dirtyWhileSyncing = false;
      this.data = this.loadLocalData();
      this._notify("Static Web");
    },

    async _initBackendOrLocal() {
      const ok = await this._tryInitBackend();
      if (ok) return;
      this._initLocal();
    },

    async init() {
      const lastMode = this.getLastUserMode();

      if (lastMode === "userbase") {
        const cachedUser = this.getLastUbUser();
        const cachedData = cachedUser ? this.loadUbCache(cachedUser.username) : null;
        if (cachedUser && cachedData) {
          this.mode = "userbase";
          this.ubUser = {
            username: cachedUser.username,
            profile: { displayName: cachedUser.displayName || cachedUser.username },
            _fromCache: true,
          };
          this.data = cachedData;
          this._ubDbOpen = false;
          this._ubDbReady = false;
          this._ubSyncing = true;
          this._dirtyWhileSyncing = false;
          this._notify("Đang đồng bộ Userbase...");
          this._ubSyncPromise = this._syncUserbaseInBackground(cachedUser.username);
          return;
        }
        this.mode = "userbase";
        this._notify("Đang kết nối Userbase...");
        const ok = await this._tryInitUserbase();
        if (ok) return;
        await this._initBackendOrLocal();
        return;
      }

      if (lastMode === "backend") {
        const ok = await this._tryInitBackend();
        if (ok) return;
        this._initLocal();
        return;
      }

      if (lastMode === "local") {
        this._initLocal();
        return;
      }

      await this._initBackendOrLocal();
      this.saveLastUserMode(this.mode);
    },

    async flushPendingSave() {
      if (!this._saveTimer) return;
      clearTimeout(this._saveTimer);
      this._saveTimer = null;
      const modeToFlush = this._pendingMode || this.mode;
      this._pendingMode = null;
      if (modeToFlush === "backend" && this.apiBase && this.userId) {
        await this._pushToBackend();
      } else if (modeToFlush === "userbase" && this.ubUser && this._ubDbOpen) {
        await this._pushToUserbase();
      }
    },

    async setMode(targetMode) {
      if (!VALID_MODES.includes(targetMode)) return;
      await this.flushPendingSave();

      if (targetMode === "local") {
        this.mode = "local";
        this.data = this.loadLocalData();
        this.saveLastUserMode("local");
        this._notify("LocalStorage");
        return;
      }

      if (targetMode === "backend") {
        this.mode = "backend";
        this._notify("Đang kết nối...");
        const base = await this.findBackendBase();
        if (base) {
          try {
            this.apiBase = base;
            await this._loadOrCreateBackendUser();
            this.saveLastUserMode("backend");
          } catch (e) {
            this.apiBase = null;
            this.userId = null;
            this.data = this.loadLocalData();
            this._notify("Lỗi kết nối Backend");
          }
        } else {
          this.apiBase = null;
          this.userId = null;
          this.data = this.loadLocalData();
          this._notify("Chưa bật Backend");
        }
        return;
      }

      // targetMode === "userbase"
      this.mode = "userbase";
      const cachedUser = this.getLastUbUser();
      const cachedData = cachedUser ? this.loadUbCache(cachedUser.username) : null;
      if (cachedUser && cachedData) {
        this.ubUser = {
          username: cachedUser.username,
          profile: { displayName: cachedUser.displayName || cachedUser.username },
          _fromCache: true,
        };
        this.data = cachedData;
        this._ubDbOpen = false;
        this._ubDbReady = false;
        this._ubSyncing = true;
        this._dirtyWhileSyncing = false;
        this._notify("Đang đồng bộ Userbase...");
        this._ubSyncPromise = this._syncUserbaseInBackground(cachedUser.username);
        return;
      }

      this._notify("Đang kiểm tra...");
      try {
        const session = await this.ensureUserbaseInit();
        if (session && session.user) {
          this.ubUser = session.user;
          this.saveLastUbUser(session.user);
          await this.openUserbaseDb(this.loadLocalData());
          this.saveLastUserMode("userbase");
          this._notify("Đã đồng bộ Userbase");
        } else {
          this.ubUser = null;
          this._ubDbOpen = false;
          this._ubDbReady = false;
          this._ubItems.clear();
          this.data = this.loadLocalData();
          this._notify("Chưa đăng nhập");
        }
      } catch (e) {
        this.ubUser = null;
        this._ubDbOpen = false;
        this._ubDbReady = false;
        this._notify(e.message || "Lỗi Userbase");
      }
    },

    async ensureUserbaseInit() {
      if (!window.userbase) {
        throw new Error("Không tải được thư viện Userbase SDK.");
      }
      if (!window.crypto || !window.crypto.subtle) {
        throw new Error("Trình duyệt không hỗ trợ WebCrypto (cần HTTPS hoặc localhost để dùng Userbase).");
      }
      const session = await window.userbase.init({
        appId: USERBASE_APP_ID,
		sessionLength: UB_SESSION_LENGTH_HOURS,
        updateUserHandler: (payload) => {
          if (payload && payload.user) {
            this.ubUser = payload.user;
            if (this.mode === "userbase") {
              this._notify("Đã cập nhật User");
            }
          }
        },
      });
      this._ubInitialized = true;
      return session;
    },

    _assembleFromUbItems(map) {
      const meta = map.get("meta");
      if (!meta || !Number.isInteger(meta.totalChunks) || meta.totalChunks <= 0) {
        return null;
      }
      const parts = [];
      for (let i = 0; i < meta.totalChunks; i++) {
        const chunk = map.get(`chunk_${i}`);
        if (!chunk || chunk.rev !== meta.rev || typeof chunk.d !== "string") {
          return null;
        }
        parts.push(chunk.d);
      }
      try {
        return ensureShape(JSON.parse(parts.join("")));
      } catch (e) {
        return null;
      }
    },

    async openUserbaseDb(seedData, opts) {
      this._ubDbOpen = false;
      this._ubDbReady = false;
      this._ubItems = new Map();

      await window.userbase.openDatabase({
        databaseName: USERBASE_DB_NAME,
        changeHandler: (items) => {
          const nextMap = new Map();
          for (const entry of items || []) {
            nextMap.set(entry.itemId, entry.item);
          }
          this._ubItems = nextMap;

          if (this._ubDbReady && this.mode === "userbase") {
            const meta = nextMap.get("meta");
            if (meta && meta.rev === this._lastSavedUbRev) return;
            const assembled = this._assembleFromUbItems(nextMap);
            if (assembled) {
              this.data = assembled;
              if (this.ubUser && this.ubUser.username) {
                this.saveUbCache(this.ubUser.username, this.data);
              }
              this._notify("Đồng bộ Userbase");
              this._notifyRemoteData();
            }
          }
        },
      });

      this._ubDbOpen = true;
      this._ubDbReady = true;

      if (opts && opts.preserveLocalData) {
        this.data = ensureShape(this.data);
        await this._pushToUserbase();
        if (this.ubUser && this.ubUser.username) {
          this.saveUbCache(this.ubUser.username, this.data);
        }
        return;
      }

      const existing = this._assembleFromUbItems(this._ubItems);
      if (existing) {
        this.data = existing;
        if (this.ubUser && this.ubUser.username) {
          this.saveUbCache(this.ubUser.username, this.data);
        }
      } else if (this._ubItems.size === 0) {
        this.data = ensureShape(seedData || defaultData());
        await this._pushToUserbase();
        if (this.ubUser && this.ubUser.username) {
          this.saveUbCache(this.ubUser.username, this.data);
        }
      }
    },

    async _pushToUserbase() {
      const payloadData = clone(this.data);
      this._ubWriteQueue = this._ubWriteQueue
        .catch(() => {})
        .then(async () => {
          if (!this.ubUser || !this._ubDbOpen) return;
          const rev = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          this._lastSavedUbRev = rev;

          const jsonStr = JSON.stringify(payloadData);
          const chunks = buildUbChunks(jsonStr, rev);
          const existingKeys = new Set(this._ubItems.keys());
          const ops = [];

          for (let i = 0; i < chunks.length; i++) {
            const itemId = `chunk_${i}`;
            ops.push({
              command: existingKeys.has(itemId) ? "Update" : "Insert",
              itemId,
              item: chunks[i],
            });
          }

          for (const key of existingKeys) {
            if (key.startsWith("chunk_")) {
              const idx = Number(key.slice(6));
              if (Number.isInteger(idx) && idx >= chunks.length) {
                ops.push({ command: "Delete", itemId: key });
              }
            }
          }

          const metaItem = {
            v: 1,
            rev,
            totalChunks: chunks.length,
            updatedAt: new Date().toISOString(),
          };
          ops.push({
            command: existingKeys.has("meta") ? "Update" : "Insert",
            itemId: "meta",
            item: metaItem,
          });

          for (let i = 0; i < ops.length; i += UB_MAX_TX_OPS) {
            const batch = ops.slice(i, i + UB_MAX_TX_OPS);
            await window.userbase.putTransaction({
              databaseName: USERBASE_DB_NAME,
              operations: batch,
            });
            for (const op of batch) {
              if (op.command === "Delete") {
                this._ubItems.delete(op.itemId);
              } else {
                this._ubItems.set(op.itemId, op.item);
              }
            }
          }
        });

      return this._ubWriteQueue;
    },

    async registerUserbase({ username, email, password, confirmPassword }) {
      const cleanUser = String(username || "").trim();
      const cleanEmail = String(email || "").trim();
      const pw = String(password || "");
      const confirmPw = String(confirmPassword || "");

      if (!USER_ID_RE.test(cleanUser)) {
        throw new Error("Username phải dài 6-16 ký tự, chỉ gồm a-z, A-Z, 0-9, -, _ (không khoảng trắng).");
      }
      if (!EMAIL_RE.test(cleanEmail)) {
        throw new Error("Vui lòng nhập địa chỉ email hợp lệ.");
      }
      if (!isValidPassword(pw)) {
        throw new Error("Mật khẩu tối thiểu 6 ký tự, phải có chữ hoa, chữ thường và số.");
      }
      if (pw !== confirmPw) {
        throw new Error("Mật khẩu xác nhận không khớp.");
      }

      await this.ensureUserbaseInit();
      if (this.ubUser) {
        try {
          await window.userbase.signOut();
        } catch (e) {}
      }

      try {
        const user = await window.userbase.signUp({
          username: cleanUser,
          password: pw,
          email: cleanEmail,
          profile: { displayName: cleanUser },
          rememberMe: "local",
		  sessionLength: UB_SESSION_LENGTH_HOURS,
        });
        this.ubUser = user;
        this.mode = "userbase";
        this._ubSyncing = false;
        this._dirtyWhileSyncing = false;
        this.saveLastUbUser(user);
        await this.openUserbaseDb(this.data);
        this.saveLastUserMode("userbase");
        this._notify("Đã đăng ký Userbase");
        return user;
      } catch (err) {
        throw new Error(formatUbError(err, cleanUser));
      }
    },

    async loginUserbase({ username, password }) {
      const cleanUser = String(username || "").trim();
      const pw = String(password || "");

      if (!USER_ID_RE.test(cleanUser)) {
        throw new Error("Username phải dài 6-16 ký tự, chỉ gồm a-z, A-Z, 0-9, -, _.");
      }
      if (!pw) {
        throw new Error("Vui lòng nhập mật khẩu.");
      }

      await this.ensureUserbaseInit();
      if (this.ubUser) {
        try {
          await window.userbase.signOut();
        } catch (e) {}
      }

      try {
        const user = await window.userbase.signIn({
          username: cleanUser,
          password: pw,
          rememberMe: "local",
		  sessionLength: UB_SESSION_LENGTH_HOURS,
        });
        this.ubUser = user;
        this.mode = "userbase";
        this._ubSyncing = false;
        this._dirtyWhileSyncing = false;
        this.saveLastUbUser(user);
        await this.openUserbaseDb(this.loadLocalData());
        this.saveLastUserMode("userbase");
        this._notify("Đã đăng nhập Userbase");
        return user;
      } catch (err) {
        throw new Error(formatUbError(err, cleanUser));
      }
    },

    async renameUserbaseUser(newUsername) {
      const clean = String(newUsername || "").trim();
      if (!USER_ID_RE.test(clean)) {
        throw new Error("Chỉ dùng a-z, A-Z, 0-9, -, _, không khoảng trắng, dài 6-16 ký tự.");
      }
      if (this._ubSyncing && this._ubSyncPromise) {
        await this._ubSyncPromise;
      }
      if (!this.ubUser) {
        throw new Error("Bạn chưa đăng nhập Userbase.");
      }
      const oldLower = String(this.ubUser.username || "").trim().toLowerCase();
      const nextProfile = Object.assign({}, this.ubUser.profile || {}, { displayName: clean });
      const sameLower = clean.toLowerCase() === oldLower;
      try {
        if (sameLower) {
          await window.userbase.updateUser({ profile: nextProfile });
        } else {
          await window.userbase.updateUser({ username: clean, profile: nextProfile });
        }
        this.ubUser = Object.assign({}, this.ubUser, {
          username: clean.toLowerCase(),
          profile: nextProfile,
        });
        this.saveLastUbUser(this.ubUser);
        this.saveUbCache(this.ubUser.username, this.data);
        if (oldLower && !sameLower) {
          this.removeUbCache(oldLower);
        }
        this._notify("Đã đổi tên User");
        return clean;
      } catch (err) {
        throw new Error(formatUbError(err, clean));
      }
    },

    async logoutUserbase() {
      if (this._ubSyncing && this._ubSyncPromise) {
        await this._ubSyncPromise;
      }
      await this.flushPendingSave();
      try {
        await window.userbase.signOut();
      } catch (e) {
        if (!e || e.name !== "UserNotSignedIn") {
          throw new Error(formatUbError(e));
        }
      }
      this.ubUser = null;
      this._ubDbOpen = false;
      this._ubDbReady = false;
      this._ubSyncing = false;
      this._dirtyWhileSyncing = false;
      this._ubItems = new Map();
      this._lastSavedUbRev = null;
      this.clearLastUbUser();
      this.data = this.loadLocalData();
      this.clearLastUserMode();
      this._notify("Đã đăng xuất");
    },

    async createNewBackendUser(seedData) {
      const r = await fetchWithTimeout(
        `${this.apiBase}/api/user/create`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ data: ensureShape(seedData || defaultData()) }),
        },
        2500
      );
      const j = await r.json();
      if (!r.ok || !j.ok) throw new Error(j.error || "Không tạo được userdata mới");
      this.userId = j.id;
      this.data = ensureShape(j.data);
      localStorage.setItem(BACKEND_UID_KEY, this.userId);
      this._notify("Đã tạo User mới");
      return this.userId;
    },

    async switchBackendUser(targetId) {
      const clean = String(targetId || "").trim();
      if (!USER_ID_RE.test(clean)) {
        throw new Error("Mã phải dài 6-16 ký tự, chỉ gồm a-z, A-Z, 0-9, -, _.");
      }
      if (!this.apiBase) {
        throw new Error("Chưa kết nối tới Python backend.");
      }
      const r = await fetchWithTimeout(`${this.apiBase}/api/user/${encodeURIComponent(clean)}`, {}, 2500);
      const j = await r.json();
      if (!r.ok || !j.ok) {
        throw new Error(j.error || "Không tìm thấy userdata này.");
      }
      this.userId = j.id;
      this.data = ensureShape(j.data);
      localStorage.setItem(BACKEND_UID_KEY, this.userId);
      this._notify("Đã đổi User");
      return this.userId;
    },

    async renameBackendUser(newId) {
      const clean = String(newId || "").trim();
      if (!USER_ID_RE.test(clean)) {
        throw new Error("Chỉ dùng a-z, A-Z, 0-9, -, _, không khoảng trắng, dài 6-16 ký tự.");
      }
      if (!this.apiBase || !this.userId) {
        throw new Error("Chưa kết nối tới Python backend.");
      }
      const r = await fetchWithTimeout(
        `${this.apiBase}/api/user/${encodeURIComponent(this.userId)}/rename`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ newId: clean }),
        },
        2500
      );
      const j = await r.json();
      if (!r.ok || !j.ok) {
        throw new Error(j.error || "Không thể đổi tên userdata.");
      }
      this.userId = j.id;
      localStorage.setItem(BACKEND_UID_KEY, this.userId);
      this._notify("Đã đổi tên User");
      return this.userId;
    },

    async _pushToBackend() {
      if (!this.apiBase || !this.userId) return;
      try {
        const r = await fetchWithTimeout(
          `${this.apiBase}/api/user/${encodeURIComponent(this.userId)}`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ data: this.data }),
          },
          3000
        );
        if (r.ok) {
          this._notify("Đã lưu JSON");
        } else {
          this._notify("Lỗi lưu Backend");
        }
      } catch (e) {
        this._notify("Mất kết nối Backend");
      }
    },

    async applyExerciseEditsToBackend() {
      if (this.mode !== "backend" || !this.apiBase) {
        throw new Error("Chỉ dùng được khi đang kết nối Python local server (Backend JSON).");
      }
      const exerciseNotes = (this.data && this.data.exerciseNotes) || {};
      const deletedRefs = (this.data && this.data.deletedRefs) || {};
      const resourceEdits = (this.data && this.data.resourceEdits) || {};

      const r = await fetchWithTimeout(
        `${this.apiBase}/api/exercises/apply-edits`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ exerciseNotes, deletedRefs, resourceEdits }),
        },
        15000
      );
      if (r.status === 404) {
        throw new Error("server.py hiện tại chưa có endpoint /api/exercises/apply-edits. Hãy chạy file server.py mới nhất trong thư mục dự án.");
      }
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) {
        throw new Error(j.error || "Không thể ghi các chỉnh sửa vào database bài tập.");
      }

      // Sync in-memory window.EXERCISES_DATA so UI reflects baked changes immediately
      const exData = window.EXERCISES_DATA;
      if (exData && Array.isArray(exData.exercises)) {
        for (const ex of exData.exercises) {
          if (Object.prototype.hasOwnProperty.call(exerciseNotes, ex.id) && typeof exerciseNotes[ex.id] === "string" && exerciseNotes[ex.id].trim() !== "") {
            ex.description = exerciseNotes[ex.id];
          }
          const del = deletedRefs[ex.id];
          if (del && ex.refs) {
            if (Array.isArray(del.youtube) && del.youtube.length && Array.isArray(ex.refs.youtube)) {
              const delYt = new Set(del.youtube);
              ex.refs.youtube = ex.refs.youtube.filter((v) => !delYt.has(v.url));
            }
            if (Array.isArray(del.resources) && del.resources.length && Array.isArray(ex.refs.resources)) {
              const delRes = new Set(del.resources);
              ex.refs.resources = ex.refs.resources.filter((item) => !delRes.has(item.url));
            }
          }
        }
      }
      if (exData && resourceEdits && typeof resourceEdits === "object") {
        if (!exData.resourceArticles || typeof exData.resourceArticles !== "object") {
          exData.resourceArticles = {};
        }
        for (const url of Object.keys(resourceEdits)) {
          const edit = resourceEdits[url];
          if (!edit || typeof edit !== "object") continue;
          if (!exData.resourceArticles[url]) {
            exData.resourceArticles[url] = { summary: [], fullTranslation: "" };
          }
          if (Array.isArray(edit.summary)) {
            exData.resourceArticles[url].summary = edit.summary.slice();
          }
          if (typeof edit.fullTranslation === "string") {
            exData.resourceArticles[url].fullTranslation = edit.fullTranslation;
          }
        }
      }

      // Clear user-level overrides now that they are baked into exercises.json & exercises.js
      this.data.exerciseNotes = {};
      this.data.deletedRefs = {};
      this.data.resourceEdits = {};
      this.save();
      await this.flushPendingSave();
      return j;
    },

    save() {
      if (this.mode === "local") {
        this.saveLocalData();
        this._notify("Đã lưu Local");
        return;
      }

      if (this.mode === "backend") {
        this.saveLocalData();
        if (!this.apiBase || !this.userId) {
          this._notify("Chưa kết nối Backend");
          return;
        }
        this._notify("Đang lưu...");
        this._pendingMode = "backend";
        clearTimeout(this._saveTimer);
        this._saveTimer = setTimeout(async () => {
          this._saveTimer = null;
          this._pendingMode = null;
          await this._pushToBackend();
        }, 300);
        return;
      }

      if (this.mode === "userbase") {
        if (!this.ubUser) {
          this._notify("Chưa đăng nhập");
          return;
        }
        if (this.ubUser.username) {
          this.saveUbCache(this.ubUser.username, this.data);
        }
        if (!this._ubDbOpen) {
          if (this._ubSyncing) {
            this._dirtyWhileSyncing = true;
            this._notify("Đã lưu cache (đang đồng bộ...)");
          } else {
            this._notify("Đã lưu cache (Offline)");
          }
          return;
        }
        this._notify("Đang lưu...");
        this._pendingMode = "userbase";
        clearTimeout(this._saveTimer);
        this._saveTimer = setTimeout(async () => {
          this._saveTimer = null;
          this._pendingMode = null;
          try {
            await this._pushToUserbase();
            if (this.mode === "userbase" && this.ubUser) {
              this._notify("Đã lưu Userbase");
            }
          } catch (e) {
            if (this.mode === "userbase") {
              this._notify("Lỗi lưu Userbase");
            }
          }
        }, 400);
      }
    },

    getDay(dateStr) {
      if (!this.data.days[dateStr]) {
        this.data.days[dateStr] = ensureDayShape({});
      } else {
        this.data.days[dateStr] = ensureDayShape(this.data.days[dateStr]);
      }
      return this.data.days[dateStr];
    },

    exportJson() {
      return JSON.stringify(this.data, null, 2);
    },

    importJson(rawText) {
      if (typeof rawText !== "string" || !rawText.trim()) {
        throw new Error("Vui lòng nhập nội dung JSON.");
      }
      const parsed = JSON.parse(rawText);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Dữ liệu phải là một JSON Object ({ ... }).");
      }
      const payload =
        parsed.data &&
        typeof parsed.data === "object" &&
        !Array.isArray(parsed.data) &&
        !parsed.profile &&
        !parsed.days
          ? parsed.data
          : parsed;
      this.data = ensureShape(payload);
      this.save();
    },

    USER_ID_RE,
    EMAIL_RE,
    isValidPassword,
    USERBASE_APP_ID,
    LAST_USER_MODE_KEY,
    UB_LAST_USER_KEY,
    UB_CACHE_PREFIX,
    LOCAL_DATA_KEY,
    clone,
  };

  window.YOYGStore = Store;
})();
