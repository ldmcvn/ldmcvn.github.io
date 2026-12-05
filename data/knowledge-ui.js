(function () {
  function escHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatBulletHtml(raw) {
    // Allow concise **bold**, *italic*, and `code` emphasis while escaping HTML safely
    const escaped = escHtml(raw);
    return escaped
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\*([^*]+)\*/g, "<em>$1</em>");
  }

  const KnowledgeUI = {
    selectedTopicId: null,
    searchQuery: "",
    mobilePage: "list",

    isMobile() {
      return window.YOYGApp
        ? window.YOYGApp.isMobilePortrait()
        : window.innerHeight > window.innerWidth * 1.2;
    },

    setMobilePage(page) {
      this.mobilePage = page === "detail" ? "detail" : "list";
      const panel = document.getElementById("panel-knowledge");
      if (panel) panel.setAttribute("data-mobile-page", this.mobilePage);
    },

    openMobileDetail() {
      if (!this.isMobile()) return;
      const wasList = this.mobilePage !== "detail";
      this.setMobilePage("detail");
      const pane = document.getElementById("knowledge-article-pane");
      if (pane) pane.scrollTop = 0;
      window.scrollTo(0, 0);
      if (wasList && window.YOYGApp) {
        window.YOYGApp.pushMobileHistory("knowledge-detail");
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
      if (!isMobile) {
        const topics = this.getTopics();
        if (!this.selectedTopicId && topics.length) {
          this.selectedTopicId = topics[0].id;
        }
        this.renderTopicList();
        if (this.selectedTopicId) {
          this.renderArticle(this.selectedTopicId);
        }
      }
    },

    init() {
      const data = window.KNOWLEDGE_DATA || { topics: [] };
      const topics = data.topics || [];
      if (topics.length && !this.selectedTopicId) {
        this.selectedTopicId = topics[0].id;
      }

      const searchEl = document.getElementById("knowledge-search");
      if (searchEl) {
        searchEl.addEventListener("input", (e) => {
          this.searchQuery = e.target.value.trim().toLowerCase();
          this.renderTopicList();
        });
      }

      this.setMobilePage("list");
      const paneEl = document.getElementById("knowledge-article-pane");
      if (paneEl && window.YOYGApp && window.YOYGApp.bindSwipeGesture) {
        window.YOYGApp.bindSwipeGesture(paneEl, {
          onSwipeRight: () => {
            if (this.isMobile() && this.mobilePage === "detail") {
              this.closeMobileDetail();
            }
          },
        });
      }

      this.renderTopicList();
      if (this.selectedTopicId) {
        this.renderArticle(this.selectedTopicId);
      }
    },

    onShow() {
      const data = window.KNOWLEDGE_DATA || { topics: [] };
      const topics = data.topics || [];
      if (!this.selectedTopicId && topics.length) {
        this.selectedTopicId = topics[0].id;
      }
      this.renderTopicList();
      if (this.selectedTopicId) {
        this.renderArticle(this.selectedTopicId);
      }
    },

    getTopics() {
      return (window.KNOWLEDGE_DATA && window.KNOWLEDGE_DATA.topics) || [];
    },

    renderTopicList() {
      const listEl = document.getElementById("knowledge-topic-list");
      const countEl = document.getElementById("knowledge-topic-count");
      if (!listEl) return;

      const allTopics = this.getTopics();
      const q = this.searchQuery;
      const filtered = q
        ? allTopics.filter((t) => {
            const hay = `${t.title} ${t.shortTitle || ""} ${t.chapter || ""} ${t.summary || ""} ${(t.sections || [])
              .map((s) => `${s.heading} ${(s.bullets || []).join(" ")}`)
              .join(" ")}`.toLowerCase();
            return hay.includes(q);
          })
        : allTopics;

      if (countEl) {
        countEl.textContent = `${filtered.length} chuyên đề`;
      }

      if (!filtered.length) {
        listEl.innerHTML = '<div class="knowledge-empty-nav">Không tìm thấy chuyên đề phù hợp.</div>';
        return;
      }

      listEl.innerHTML = filtered
        .map((t) => {
          const isActive = t.id === this.selectedTopicId;
          const iconClass = t.icon && /^(fa|fas|far|fab)\s+fa-[a-z0-9-]+$/.test(t.icon) ? t.icon : "fas fa-book-open";
          return `
            <button type="button" class="knowledge-topic-btn ${isActive ? "active" : ""}" data-topic-id="${escHtml(t.id)}">
              <div class="knowledge-topic-icon"><i class="${escHtml(iconClass)}"></i></div>
              <div class="knowledge-topic-meta">
                <div class="knowledge-topic-title">${escHtml(t.shortTitle || t.title)}</div>
                <div class="knowledge-topic-chap">${escHtml(t.chapter || "")}</div>
              </div>
            </button>
          `;
        })
        .join("");

      listEl.querySelectorAll(".knowledge-topic-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.selectedTopicId = btn.dataset.topicId;
          this.renderTopicList();
          this.renderArticle(this.selectedTopicId);
          if (this.isMobile()) {
            this.openMobileDetail();
          }
        });
      });
    },

    renderArticle(topicId) {
      const pane = document.getElementById("knowledge-article-pane");
      if (!pane) return;

      const topics = this.getTopics();
      const topic = topics.find((t) => t.id === topicId) || topics[0];
      if (!topic) {
        pane.innerHTML = '<div class="detail-empty">Chưa có dữ liệu kiến thức gym. Vui lòng chạy script tổng hợp.</div>';
        return;
      }

      const iconClass = topic.icon && /^(fa|fas|far|fab)\s+fa-[a-z0-9-]+$/.test(topic.icon) ? topic.icon : "fas fa-book-open";
      const sectionsHtml = (topic.sections || [])
        .map(
          (sec) => `
          <div class="knowledge-section">
            <h3><i class="fas fa-chevron-right knowledge-sec-caret"></i> ${escHtml(sec.heading)}</h3>
            <ul class="knowledge-bullets">
              ${(sec.bullets || []).map((b) => `<li>${formatBulletHtml(b)}</li>`).join("")}
            </ul>
          </div>
        `
        )
        .join("");

      pane.innerHTML = `
        <article class="knowledge-article">
          <div class="mobile-page-back-bar">
            <button type="button" class="btn btn-secondary btn-sm mobile-back-btn" id="btn-knowledge-mobile-back">
              <i class="fas fa-arrow-left"></i> Quay lại danh sách chuyên đề
            </button>
          </div>
          <div class="knowledge-article-head">
            <div class="knowledge-article-badges">
              <span class="badge badge-blue"><i class="fas fa-book"></i> ${escHtml(topic.chapter || "Calisthenics 2023")}</span>
              <span class="badge badge-green"><i class="fas fa-layer-group"></i> ${(topic.sections || []).length} đề mục</span>
            </div>
            <h2><i class="${escHtml(iconClass)}" style="color:var(--accent);margin-right:8px;"></i>${escHtml(topic.title)}</h2>
            ${topic.summary ? `<div class="knowledge-summary-box">${formatBulletHtml(topic.summary)}</div>` : ""}
          </div>
          <div class="knowledge-sections-wrap">
            ${sectionsHtml}
          </div>
        </article>
      `;
      const backBtn = document.getElementById("btn-knowledge-mobile-back");
      if (backBtn) {
        backBtn.addEventListener("click", () => this.closeMobileDetail());
      }
      pane.scrollTop = 0;
    },
  };

  window.YOYGKnowledge = KnowledgeUI;
})();
