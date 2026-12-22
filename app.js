/* -*- coding: utf-8 -*- */
/* IELTS 8.0+ Mastery Studio — Cross-Platform Vanilla JS Controller */
(function () {
  "use strict";

  const DATA = window.IELTS_DATA || {};
  const STORAGE_KEY = "ielts8_au_studio_v1";

  const TAB_TITLES = {
    dashboard: "Tổng quan & Du học Úc",
    listening: "Listening 8.0+ (Anh-Úc & Bẫy)",
    reading: "Reading 8.0+ (Định vị dẫn chứng)",
    writing: "Writing Studio (Biểu đồ & Phân tích)",
    speaking: "Speaking Studio (Parts 1–2–3 & Ghi âm)",
    vocabulary: "Từ vựng & SRS (120 mục C1–C2)",
    grammar: "Ngữ pháp 8.0+ (8 chuyên đề)",
    mocktest: "Thi thử & Biểu đồ tiến bộ",
    devices: "Đa thiết bị, QR & Cài đặt App",
  };

  const CLICHES_65 = [
    "nowadays",
    "every coin has two sides",
    "in a nutshell",
    "more and more",
    "a lot of",
    "lots of",
    "very important",
    "very popular",
    "very good",
    "very bad",
    "big problem",
    "now a days",
    "with the development of",
    "in my own perspective",
    "last but not least",
  ];

  const DEFAULT_STATE = {
    theme: "light",
    font: "md",
    studentName: "Học viên IELTS AU",
    currentBand: { l: 6.5, r: 6.5, w: 6.5, s: 6.5 },
    targetBand: 8.0,
    roadmapDone: {},
    listeningAnswers: {},
    listeningChecked: {},
    readingAnswers: {},
    readingChecked: {},
    writingDrafts: {},
    savedEssays: [],
    vocabSRS: {}, // id -> { level: 0..5, nextDue: ts, mastered: bool }
    grammarAnswers: {},
    mockHistory: [
      { date: "2026-10-01", l: 6.5, r: 6.5, w: 6.0, s: 6.5, note: "Điểm xuất phát (Mẫu tham chiếu)" },
      { date: "2026-11-01", l: 7.0, r: 7.0, w: 6.5, s: 6.5, note: "Sau 4 tuần nắm chắc cấu trúc (Mẫu)" },
    ],
  };

  const runtime = {
    tab: "dashboard",
    lTestIdx: 0,
    rPassIdx: 0,
    rMobileView: "passage",
    rHighlightedEid: null,
    wMode: "task1", // task1 | task2
    wTask1Idx: 0,
    wTask2Idx: 0,
    wSampleView: "compare", // compare | b65 | b85
    sPart: "part1", // part1 | part2 | part3
    sPart1TopicIdx: 0,
    sPart2Idx: 0,
    sPart3Idx: 0,
    vMode: "browse", // browse | flashcard | quiz
    vTopic: "ALL",
    vSearch: "",
    vCardIdx: 0,
    vCardFlipped: false,
    vQuizIdx: 0,
    vQuizPicked: null,
    vQuizScore: 0,
    vQuizTotal: 0,
    vQuizOptions: [],
    gIdx: 0,
    timerSec: 0,
    timerRunning: false,
    timerId: null,
    timerLabel: "",
    speechActive: false,
    speechRate: 1.0,
    speechQueue: [],
    mediaRecorder: null,
    mediaStream: null,
    audioChunks: [],
    recUrl: null,
    recMime: "",
    recActive: false,
    audioCtx: null,
    analyser: null,
    meterRaf: null,
    deferredInstallPrompt: null,
    serverInfo: null,
  };

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function loadState() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return deepClone(DEFAULT_STATE);
      const parsed = JSON.parse(raw);
      return Object.assign(deepClone(DEFAULT_STATE), parsed, {
        currentBand: Object.assign({}, DEFAULT_STATE.currentBand, parsed.currentBand || {}),
      });
    } catch (_e) {
      return deepClone(DEFAULT_STATE);
    }
  }

  let state = loadState();

  function saveState() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_e) {
      // Ignore quota / privacy mode errors gracefully
    }
  }

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showToast(msg, ms) {
    const el = document.getElementById("appToast");
    if (!el) return;
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add("hidden"), ms || 2800);
  }

  /* IELTS Official Rounding Rule */
  function calcOverallBand(l, r, w, s) {
    const avg = (Number(l) + Number(r) + Number(w) + Number(s)) / 4;
    const base = Math.floor(avg);
    const frac = avg - base;
    if (frac >= 0.75) return Math.min(9.0, base + 1.0);
    if (frac >= 0.25) return base + 0.5;
    return base;
  }

  function formatBand(v) {
    const n = Number(v);
    if (Number.isNaN(n)) return "0.0";
    return n.toFixed(1);
  }

  function countWords(text) {
    const t = String(text || "").trim();
    if (!t) return 0;
    return t.split(/\s+/).filter(Boolean).length;
  }

  function formatMMSS(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return String(m).padStart(2, "0") + ":" + String(r).padStart(2, "0");
  }

  function calcRoadmapStats() {
    const weeks = DATA.ROADMAP_12_WEEKS || [];
    let total = 0;
    let done = 0;
    weeks.forEach((w) => {
      w.tasks.forEach((_, ti) => {
        total++;
        if (state.roadmapDone[`W${w.week}_${ti}`]) done++;
      });
    });
    const pct = total ? Math.round((done / total) * 100) : 0;
    return { total, done, pct };
  }

  function updateChromeStats() {
    const { pct } = calcRoadmapStats();
    const fill = document.getElementById("sidebarProgressFill");
    const meta = document.getElementById("sidebarProgressMeta");
    const gs = document.getElementById("sidebarGoalScore");
    const overall = calcOverallBand(
      state.currentBand.l,
      state.currentBand.r,
      state.currentBand.w,
      state.currentBand.s
    );
    if (fill) fill.style.width = pct + "%";
    if (meta) meta.textContent = pct + "% lộ trình 12 tuần";
    if (gs) gs.textContent = `${formatBand(overall)} → ${formatBand(state.targetBand)}+`;
  }

  function applyThemeAndFont() {
    document.documentElement.setAttribute("data-theme", state.theme || "light");
    document.documentElement.setAttribute("data-font", state.font || "md");
    document.querySelectorAll("[data-theme-set]").forEach((b) => {
      b.classList.toggle("active", b.getAttribute("data-theme-set") === state.theme);
    });
    document.querySelectorAll("[data-font-set]").forEach((b) => {
      b.classList.toggle("active", b.getAttribute("data-font-set") === state.font);
    });
  }

  /* Gentle Web Audio chime for timers */
  function playChime() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.18);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.46);
    } catch (_e) { /* Ignore */ }
  }

  function stopTimer() {
    clearInterval(runtime.timerId);
    runtime.timerId = null;
    runtime.timerRunning = false;
  }

  function startCountdown(seconds, label) {
    stopTimer();
    runtime.timerSec = seconds;
    runtime.timerLabel = label || "Đồng hồ";
    runtime.timerRunning = true;
    updateTimerDisplay();
    runtime.timerId = setInterval(() => {
      runtime.timerSec -= 1;
      updateTimerDisplay();
      if (runtime.timerSec <= 0) {
        stopTimer();
        playChime();
        showToast("Đã hết giờ: " + runtime.timerLabel + "!");
      }
    }, 1000);
  }

  function updateTimerDisplay() {
    document.querySelectorAll("[data-timer-display]").forEach((el) => {
      el.textContent = formatMMSS(runtime.timerSec);
    });
  }

  /* Web Speech API (prefer en-AU -> en-GB -> en-US) */
  function pickEnglishVoice() {
    if (!("speechSynthesis" in window)) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    return (
      voices.find((v) => /en[-_]AU/i.test(v.lang)) ||
      voices.find((v) => /en[-_]GB/i.test(v.lang)) ||
      voices.find((v) => /en[-_]US/i.test(v.lang)) ||
      voices.find((v) => /^en/i.test(v.lang)) ||
      null
    );
  }

  function stopSpeech() {
    runtime.speechQueue = [];
    runtime.speechActive = false;
    try {
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    } catch (_e) { /* Ignore */ }
  }

  function speakText(text, rate) {
    if (!("speechSynthesis" in window)) {
      showToast("Trình duyệt này chưa hỗ trợ đọc giọng nói tự động.");
      return;
    }
    stopSpeech();
    const utter = new SpeechSynthesisUtterance(String(text || "").replace(/\*\*/g, "").replace(/\/\//g, ". "));
    const v = pickEnglishVoice();
    if (v) utter.voice = v;
    utter.lang = v ? v.lang : "en-AU";
    utter.rate = rate || runtime.speechRate || 1.0;
    runtime.speechActive = true;
    utter.onend = () => { runtime.speechActive = false; };
    utter.onerror = () => { runtime.speechActive = false; };
    window.speechSynthesis.speak(utter);
  }

  function speakSequence(lines, rate) {
    if (!("speechSynthesis" in window)) {
      showToast("Trình duyệt này chưa hỗ trợ đọc giọng nói tự động.");
      return;
    }
    stopSpeech();
    runtime.speechQueue = lines.slice();
    runtime.speechActive = true;
    const next = () => {
      if (!runtime.speechActive || runtime.speechQueue.length === 0) {
        runtime.speechActive = false;
        return;
      }
      const line = runtime.speechQueue.shift();
      const utter = new SpeechSynthesisUtterance(line);
      const v = pickEnglishVoice();
      if (v) utter.voice = v;
      utter.lang = v ? v.lang : "en-AU";
      utter.rate = rate || runtime.speechRate || 1.0;
      utter.onend = () => setTimeout(next, 240);
      utter.onerror = () => { runtime.speechActive = false; };
      window.speechSynthesis.speak(utter);
    };
    next();
  }

  /* Navigation */
  function switchTab(tab) {
    if (!TAB_TITLES[tab]) tab = "dashboard";
    runtime.tab = tab;
    stopSpeech();
    document.querySelectorAll(".nav-btn, .m-tab").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-tab") === tab);
    });
    const heading = document.getElementById("pageHeading");
    if (heading) heading.textContent = TAB_TITLES[tab];
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  /* Fetch LAN server info only when running under local server.py */
  async function loadServerInfo() {
    if (window.__STANDALONE_MODE__ || location.protocol === "file:") return;
    const isLocalHost =
      location.hostname === "localhost" ||
      location.hostname === "127.0.0.1" ||
      /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(location.hostname);
    if (!isLocalHost) return;
    try {
      const res = await fetch("./api/server-info", { cache: "no-store" });
      if (res.ok) {
        const info = await res.json();
        if (info && info.lan) runtime.serverInfo = info;
      }
    } catch (_e) {
      // Static hosting has no /api/server-info
    }
  }

  function getShareUrl() {
    if (runtime.serverInfo && runtime.serverInfo.lan) return runtime.serverInfo.lan;
    if (location.protocol === "http:" || location.protocol === "https:") return location.href.split("#")[0];
    return "https://dothibichngan1403-netizen.github.io/ielts-8-mastery-studio/";
  }

  function buildQrHtmlBlock(sizePx) {
    const shareUrl = getShareUrl();
    const isFile = location.protocol === "file:" || window.__STANDALONE_MODE__;
    const isLanHttp = !!(runtime.serverInfo && runtime.serverInfo.lan);
    const svg = typeof window.renderQRCodeSVG === "function"
      ? window.renderQRCodeSVG(shareUrl, sizePx || 210)
      : "<p>Bộ sinh QR chưa sẵn sàng.</p>";

    return `
      ${isFile ? `<div class="notice notice-warn">Bạn đang mở bản 1 file ngoại tuyến (<code>file://</code>). Để quét QR mở ngay trên iPhone/Android qua Wi-Fi, hãy chạy <b>Mo_IELTS_8_Studio.bat</b> trên Windows hoặc tải thư mục <b>exports/Web_Deploy_PWA</b> lên GitHub Pages/Netlify (HTTPS).</div>` : ""}
      ${isLanHttp ? `<div class="notice notice-success">Đã phát hiện máy chủ Wi-Fi LAN: các thiết bị cùng mạng Wi-Fi quét mã QR bên dưới là học được ngay!</div>` : ""}
      <div class="qr-frame">${svg}</div>
      <div style="text-align:center;margin-bottom:12px;">
        <div style="font-size:0.84rem;color:var(--text-muted);">Đường dẫn truy cập:</div>
        <div style="font-weight:700;word-break:break-all;margin:4px 0;">${esc(shareUrl)}</div>
        <button type="button" class="btn btn-primary btn-sm" data-copy-url="${esc(shareUrl)}">📋 Sao chép đường dẫn</button>
      </div>
      <div class="notice" style="margin-bottom:0;">
        <b>Cài ra màn hình chính như ứng dụng thật:</b><br>
        • <b>iPhone / iPad (Safari):</b> Mở link → bấm nút <b>Chia sẻ</b> → chọn <b>Thêm vào MH chính</b>.<br>
        • <b>Android (Chrome):</b> Mở link → bấm dấu <b>⋮</b> → chọn <b>Cài đặt ứng dụng / Thêm vào MH chính</b>.<br>
        • <b>Lưu ý Micro trên iPhone:</b> Safari iOS yêu cầu kết nối <b>HTTPS</b> (GitHub Pages/Netlify) hoặc <b>localhost</b> để bật ghi âm Speaking ổn định.
      </div>
    `;
  }

  function openQrModal() {
    const modal = document.getElementById("qrModal");
    const body = document.getElementById("qrModalBody");
    if (!modal || !body) return;
    body.innerHTML = buildQrHtmlBlock(210);
    modal.classList.remove("hidden");
  }

  function closeQrModal() {
    const modal = document.getElementById("qrModal");
    if (modal) modal.classList.add("hidden");
  }

  /* ================= RENDERERS ================= */

  function renderDashboard() {
    const overall = calcOverallBand(state.currentBand.l, state.currentBand.r, state.currentBand.w, state.currentBand.s);
    const { total, done, pct } = calcRoadmapStats();
    const weakest = [
      { k: "listening", name: "Listening", val: Number(state.currentBand.l) },
      { k: "reading", name: "Reading", val: Number(state.currentBand.r) },
      { k: "writing", name: "Writing", val: Number(state.currentBand.w) },
      { k: "speaking", name: "Speaking", val: Number(state.currentBand.s) },
    ].sort((a, b) => a.val - b.val)[0];

    const bench = DATA.AUSTRALIA_BENCHMARKS || { officialDisclaimer: "", universities: [], pathways: [] };
    const diag = DATA.BAND_GAP_DIAGNOSTICS || [];
    const weeks = DATA.ROADMAP_12_WEEKS || [];

    const dueCount = (DATA.VOCAB_ITEMS || []).filter((v) => {
      const rec = state.vocabSRS[v.id];
      return !rec || (!rec.mastered && rec.nextDue <= Date.now());
    }).length;

    return `
      <section class="hero-card">
        <h1>IELTS 8.0+ Mastery Studio — Australia Edition</h1>
        <p>Hệ thống tự học thực chiến từ <b>Band 6.5 bứt phá lên Band 8.0+</b> chuẩn bị du học Úc (mặc định IELTS Academic). Chạy mượt trên Windows, MacBook, iPad, iPhone &amp; Android — không cần Internet.</p>
        <div class="hero-pills">
          <span class="pill">🎯 Mục tiêu: ${formatBand(state.targetBand)}+</span>
          <span class="pill">🇦🇺 Bối cảnh Đại học &amp; Go8 Úc</span>
          <span class="pill">🧠 120 từ vựng SRS • 4 Listening • 3 Reading • 10 Writing</span>
          <span class="pill">📱 Cài PWA đa thiết bị</span>
        </div>
      </section>

      <div class="grid-4" style="margin-bottom:16px;">
        <div class="stat-tile">
          <div class="stat-label">Band hiện tại (Làm tròn chuẩn)</div>
          <div class="stat-val" id="dashOverallBand">${formatBand(overall)}</div>
        </div>
        <div class="stat-tile">
          <div class="stat-label">Khoảng cách tới 8.0+</div>
          <div class="stat-val">${formatBand(Math.max(0, state.targetBand - overall))}</div>
        </div>
        <div class="stat-tile">
          <div class="stat-label">Tiến độ lộ trình 12 tuần</div>
          <div class="stat-val">${pct}% <small style="font-size:0.85rem;font-family:var(--font-sans);color:var(--text-muted);">(${done}/${total})</small></div>
        </div>
        <div class="stat-tile">
          <div class="stat-label">Từ vựng cần ôn hôm nay</div>
          <div class="stat-val">${dueCount}</div>
        </div>
      </div>

      <section class="card">
        <h2>Bộ tính điểm IELTS chuẩn Quốc tế &amp; Chẩn đoán ưu tiên</h2>
        <p style="margin-top:-6px;color:var(--text-muted);font-size:0.92rem;">Tự động áp dụng quy tắc làm tròn chính thức của IELTS (0.25 → .5; 0.75 → +1.0).</p>
        <div class="grid-4" style="margin-bottom:12px;">
          ${["l", "r", "w", "s"].map((k) => {
            const labels = { l: "Listening", r: "Reading", w: "Writing", s: "Speaking" };
            return `<div>
              <label class="field-label" for="band_${k}">${labels[k]}</label>
              <select id="band_${k}" data-band-select="${k}">
                ${[5.0,5.5,6.0,6.5,7.0,7.5,8.0,8.5,9.0].map((v) =>
                  `<option value="${v}" ${Number(state.currentBand[k]) === v ? "selected" : ""}>${v.toFixed(1)}</option>`
                ).join("")}
              </select>
            </div>`;
          }).join("")}
        </div>
        <div class="notice">
          <b>Chẩn đoán ngay:</b> Kỹ năng đang kéo điểm trung bình thấp nhất là <b>${weakest.name} (${formatBand(weakest.val)})</b>.
          <button type="button" class="btn btn-primary btn-sm" style="margin-left:8px;" data-goto-tab="${weakest.k}">Mở ${weakest.name} luyện ngay →</button>
        </div>
      </section>

      <section class="card">
        <h2>Khoảng cách Band 6.5 → 8.0+ theo từng kỹ năng</h2>
        <div class="grid-2">
          ${diag.map((d) => `
            <div class="stat-tile">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
                <strong>${esc(d.title)}</strong>
                <span class="badge badge-gold">${esc(d.targetScore)}</span>
              </div>
              <div style="font-size:0.9rem;margin-bottom:6px;"><b>Trần 6.5:</b> ${esc(d.plateau65)}</div>
              <div style="font-size:0.9rem;margin-bottom:10px;"><b>Hướng 8.0+:</b> ${esc(d.action80)}</div>
              <button type="button" class="btn btn-primary btn-sm" data-goto-tab="${d.skill}">${esc(d.cta)}</button>
            </div>
          `).join("")}
        </div>
      </section>

      <section class="card">
        <h2>Chuẩn tham chiếu Du học Úc (Go8 &amp; Thị thực)</h2>
        <div class="notice notice-warn">${esc(bench.officialDisclaimer)}</div>
        <h3 style="margin-bottom:8px;">Nhóm 8 trường Đại học hàng đầu Úc (Go8)</h3>
        <div class="table-wrap" style="margin-bottom:16px;">
          <table>
            <thead><tr><th>Trường Đại học</th><th>Thành phố</th><th>Cử nhân</th><th>Sau Đại học</th><th>Ngành cạnh tranh cao</th></tr></thead>
            <tbody>
              ${bench.universities.map((u) => `
                <tr><td><b>${esc(u.name)}</b></td><td>${esc(u.city)}</td><td>${esc(u.undergrad)}</td><td>${esc(u.postgrad)}</td><td>${esc(u.competitive)}</td></tr>
              `).join("")}
            </tbody>
          </table>
        </div>
        <h3 style="margin-bottom:8px;">Bậc học &amp; Lộ trình Thị thực / Điểm cộng</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Mục tiêu / Diện hồ sơ</th><th>Mốc điểm tham chiếu</th><th>Lợi thế vượt trội khi đạt Band 8.0+</th></tr></thead>
            <tbody>
              ${bench.pathways.map((p) => `
                <tr><td><b>${esc(p.label)}</b></td><td>${esc(p.typical)}</td><td>${esc(p.advantage80)}</td></tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </section>

      <section class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
          <h2 style="margin:0;">Lộ trình 12 tuần bứt phá (Có tích chọn lưu tự động)</h2>
          <span class="badge badge-ok">${done}/${total} nhiệm vụ (${pct}%)</span>
        </div>
        ${weeks.map((w) => `
          <div class="week-item">
            <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;margin-bottom:6px;">
              <div>
                <span class="badge badge-gold">Tuần ${w.week}</span>
                <strong style="margin-left:6px;">${esc(w.title)}</strong>
              </div>
              <span style="font-size:0.84rem;color:var(--text-muted);">⏱ ~${w.hours} giờ/tuần • ${esc(w.phase)}</span>
            </div>
            ${w.tasks.map((t, ti) => {
              const key = `W${w.week}_${ti}`;
              const checked = !!state.roadmapDone[key];
              return `<label class="task-check ${checked ? "done" : ""}">
                <input type="checkbox" data-roadmap-key="${key}" ${checked ? "checked" : ""}>
                <span>${esc(t)}</span>
              </label>`;
            }).join("")}
          </div>
        `).join("")}
      </section>
    `;
  }

  function renderListening() {
    const tests = DATA.LISTENING_TESTS || [];
    const test = tests[runtime.lTestIdx] || tests[0];
    if (!test) return "<div class='card'>Chưa có dữ liệu Listening.</div>";
    const ansMap = state.listeningAnswers[test.id] || {};
    const checked = !!state.listeningChecked[test.id];
    const accent = DATA.AUSSIE_ACCENT_GUIDE || { phonetics: [], campusGlossary: [] };

    let score = 0;
    if (checked) {
      test.questions.forEach((q) => {
        const userVal = String(ansMap[q.id] || "").trim().toLowerCase();
        if (q.type === "mcq") {
          if (userVal === String(q.answer).toLowerCase()) score++;
        } else if (q.acceptedAnswers.some((a) => a.toLowerCase() === userVal)) {
          score++;
        }
      });
    }

    return `
      <section class="card">
        <div class="subtabs">
          ${tests.map((t, idx) => `<button type="button" class="subtab ${idx === runtime.lTestIdx ? "active" : ""}" data-l-idx="${idx}">${esc(t.part)}: ${esc(t.title.split(":")[0].slice(0, 28))}</button>`).join("")}
        </div>
        <h2>${esc(test.part)} — ${esc(test.title)}</h2>
        <p style="color:var(--text-muted);margin-top:-6px;">${esc(test.contextVi)}</p>
        <div class="btn-row" style="margin-bottom:12px;">
          <button type="button" class="btn btn-primary" id="btnListenPlayAll">▶ Nghe toàn bài (Giọng Anh-Úc ưu tiên)</button>
          <button type="button" class="btn" id="btnListenStop">⏹ Dừng</button>
          <div class="seg-group" role="group" aria-label="Tốc độ nghe">
            ${[0.85, 1.0, 1.15].map((r) => `<button type="button" class="tool-btn ${runtime.speechRate === r ? "active" : ""}" data-speech-rate="${r}">${r}x</button>`).join("")}
          </div>
          <span class="badge badge-gold">${esc(test.difficulty)}</span>
        </div>
        <div class="notice">${esc(test.instruction)}</div>

        ${checked ? `<div class="notice ${score >= 5 ? "notice-success" : "notice-warn"}"><b>Kết quả: ${score}/${test.questions.length} câu đúng</b> — ${score >= 5 ? "Tốc độ & độ chính xác tiệm cận Band 8.0–8.5!" : "Mở transcript chữa bẫy bên dưới để khoanh lỗi số ít/nhiều hoặc paraphrase."}</div>` : ""}

        <div id="listeningQuestions">
          ${test.questions.map((q) => {
            const val = ansMap[q.id] || "";
            let statusCls = "";
            let isCorrect = false;
            if (checked) {
              const uv = String(val).trim().toLowerCase();
              isCorrect = q.type === "mcq"
                ? uv === String(q.answer).toLowerCase()
                : q.acceptedAnswers.some((a) => a.toLowerCase() === uv);
              statusCls = isCorrect ? "correct" : "wrong";
            }
            return `
              <div class="q-item ${statusCls}">
                <div class="q-prompt">${esc(q.prompt)}</div>
                ${q.type === "mcq" ? `
                  <div class="q-options">
                    ${q.options.map((opt) => {
                      const letter = opt.charAt(0);
                      return `<label class="q-opt">
                        <input type="radio" name="${q.id}" value="${letter}" data-lq-id="${q.id}" ${val === letter ? "checked" : ""}>
                        <span>${esc(opt)}</span>
                      </label>`;
                    }).join("")}
                  </div>
                ` : `<input type="text" data-lq-id="${q.id}" value="${esc(val)}" placeholder="Gõ đáp án chính xác...">`}
                ${checked ? `<div class="q-feedback"><b>${isCorrect ? "✓ Chính xác!" : "✗ Đáp án chuẩn: " + esc(q.type === "mcq" ? q.answer : q.acceptedAnswers.join(" / "))}</b><br>${esc(q.explanationVi)}</div>` : ""}
              </div>
            `;
          }).join("")}
        </div>

        <div class="btn-row" style="margin-top:12px;">
          <button type="button" class="btn btn-accent" id="btnCheckListening">✅ Chấm điểm &amp; Hiện Transcript chữa bẫy</button>
          <button type="button" class="btn" id="btnResetListening">🔄 Làm lại bài này</button>
        </div>
      </section>

      ${checked ? `
        <section class="card">
          <h3>Transcript phân tích từng câu &amp; Bẫy Listening</h3>
          ${test.transcript.map((line, i) => `
            <div class="transcript-line ${line.trapNote ? "is-trap" : ""}">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
                <strong>${esc(line.speaker)}:</strong>
                <button type="button" class="btn btn-sm" data-speak-line="${esc(line.text)}">🔊 Nghe câu ${i + 1}</button>
              </div>
              <div>${esc(line.text)}</div>
              ${line.accentHint ? `<div style="font-size:0.84rem;color:var(--text-muted);margin-top:3px;">🎧 ${esc(line.accentHint)}</div>` : ""}
              ${line.trapNote ? `<div class="trap-note">⚠ ${esc(line.trapNote)}</div>` : ""}
            </div>
          `).join("")}
        </section>
      ` : ""}

      <section class="card">
        <h3>Cẩm nang Giải mã Giọng Anh-Úc &amp; Từ vựng Đại học Úc</h3>
        <div class="grid-2">
          <div>
            <h4>Đặc trưng phát âm Úc hay bẫy trong phòng thi</h4>
            ${accent.phonetics.map((p) => `
              <div class="stat-tile" style="margin-bottom:8px;">
                <b>${esc(p.feature)}</b><br>
                <span class="badge">${esc(p.example)}</span>
                <div style="font-size:0.88rem;margin-top:4px;">${esc(p.tip)}</div>
              </div>
            `).join("")}
          </div>
          <div>
            <h4>Từ vựng khuôn viên đại học Úc thực chiến</h4>
            ${accent.campusGlossary.map((g) => `
              <div class="stat-tile" style="margin-bottom:8px;">
                <b>${esc(g.term)}</b> — <span>${esc(g.meaning)}</span>
                <div style="font-size:0.86rem;color:var(--text-muted);margin-top:2px;">${esc(g.note)}</div>
              </div>
            `).join("")}
          </div>
        </div>
      </section>
    `;
  }

  function renderReading() {
    const passages = DATA.READING_PASSAGES || [];
    const p = passages[runtime.rPassIdx] || passages[0];
    if (!p) return "<div class='card'>Chưa có dữ liệu Reading.</div>";
    const ansMap = state.readingAnswers[p.id] || {};
    const checked = !!state.readingChecked[p.id];

    let score = 0;
    if (checked) {
      p.questions.forEach((q) => {
        const uv = String(ansMap[q.id] || "").trim().toLowerCase();
        if (q.type === "mcq") {
          const target = String(q.answer).toLowerCase();
          if (uv === target || uv === target.charAt(0)) score++;
        } else if (q.acceptedAnswers.some((a) => a.toLowerCase() === uv)) {
          score++;
        }
      });
    }

    return `
      <section class="card" style="padding:14px 18px;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
          <div class="subtabs" style="margin:0;">
            ${passages.map((ps, idx) => `<button type="button" class="subtab ${idx === runtime.rPassIdx ? "active" : ""}" data-r-idx="${idx}">Passage ${idx + 1}</button>`).join("")}
          </div>
          <div class="btn-row">
            <span class="timer-pill">⏱ <span data-timer-display>${formatMMSS(runtime.timerSec || 1200)}</span></span>
            <button type="button" class="btn btn-primary btn-sm" id="btnStartReadingTimer">Bắt đầu 20 phút</button>
          </div>
        </div>
      </section>

      <div class="mobile-reading-switch">
        <button type="button" class="btn ${runtime.rMobileView === "passage" ? "btn-primary" : ""}" data-r-mview="passage" style="flex:1;">📄 Bài đọc</button>
        <button type="button" class="btn ${runtime.rMobileView === "questions" ? "btn-primary" : ""}" data-r-mview="questions" style="flex:1;">❓ Câu hỏi (${p.questions.length})</button>
      </div>

      <div class="reading-split ${runtime.rMobileView === "passage" ? "show-passage" : "show-questions"}">
        <section class="card reading-p-col">
          <span class="badge badge-gold">${esc(p.topic)} • ${esc(p.wordCount)}</span>
          <h2 style="margin:8px 0 12px;">${esc(p.title)}</h2>
          <div class="passage-box" id="readingPassageBox">
            ${p.paragraphs.map((para) => `
              <div class="para-block">
                <div class="para-head">Paragraph ${esc(para.id)} — ${esc(para.heading)}</div>
                <p style="margin:0;">
                  ${para.sentences.map((s) => `<span class="sent-span ${runtime.rHighlightedEid === s.eid ? "highlighted" : ""}" id="sent_${s.eid}">${esc(s.text)}</span> `).join("")}
                </p>
              </div>
            `).join("")}
          </div>
        </section>

        <section class="card reading-q-col">
          <h3 style="margin-bottom:8px;">Câu hỏi luyện tư duy Band 8.0+</h3>
          ${checked ? `<div class="notice ${score >= 5 ? "notice-success" : "notice-warn"}"><b>Điểm bài đọc: ${score}/${p.questions.length}</b> — Bấm nút <b>"📍 Xem dẫn chứng"</b> ở từng câu để tô sáng chính xác đoạn chứa đáp án.</div>` : ""}
          ${p.questions.map((q) => {
            const val = ansMap[q.id] || "";
            let isCorrect = false;
            let statusCls = "";
            if (checked) {
              const uv = String(val).trim().toLowerCase();
              isCorrect = q.type === "mcq"
                ? uv === String(q.answer).toLowerCase() || uv === String(q.answer).toLowerCase().charAt(0)
                : q.acceptedAnswers.some((a) => a.toLowerCase() === uv);
              statusCls = isCorrect ? "correct" : "wrong";
            }
            return `
              <div class="q-item ${statusCls}">
                <div class="q-prompt">${esc(q.prompt)}</div>
                ${q.type === "mcq" ? `
                  <div class="q-options">
                    ${q.options.map((opt) => {
                      const code = opt.includes(". ") ? opt.charAt(0) : opt;
                      return `<label class="q-opt">
                        <input type="radio" name="${q.id}" value="${esc(code)}" data-rq-id="${q.id}" ${val === code ? "checked" : ""}>
                        <span>${esc(opt)}</span>
                      </label>`;
                    }).join("")}
                  </div>
                ` : `<input type="text" data-rq-id="${q.id}" value="${esc(val)}" placeholder="Nhập đáp án...">`}
                ${checked ? `
                  <div class="q-feedback">
                    <b>${isCorrect ? "✓ Đúng!" : "✗ Đáp án chuẩn: " + esc(q.type === "mcq" ? q.answer : q.acceptedAnswers.join(" / "))}</b>
                    <div style="margin:4px 0;">${esc(q.explanationVi)}</div>
                    ${q.evidenceRef ? `<button type="button" class="btn btn-sm btn-accent" data-highlight-eid="${q.evidenceRef}">📍 Xem dẫn chứng trong bài</button>` : ""}
                  </div>
                ` : ""}
              </div>
            `;
          }).join("")}
          <div class="btn-row" style="margin-top:12px;">
            <button type="button" class="btn btn-accent" id="btnCheckReading">✅ Chấm điểm &amp; Mở khóa dẫn chứng</button>
            <button type="button" class="btn" id="btnResetReading">🔄 Làm lại</button>
          </div>
        </section>
      </div>
    `;
  }

  /* Pure inline SVG charts for Task 1 (zero external image files) */
  function renderTask1Visual(item) {
    const d = item.chartData;
    if (item.chartType === "line") {
      const W = 640, H = 260, pL = 48, pR = 24, pT = 24, pB = 40;
      const gW = W - pL - pR, gH = H - pT - pB;
      const maxY = 32;
      const xPos = (i) => pL + (i / (d.years.length - 1)) * gW;
      const yPos = (v) => pT + gH - (v / maxY) * gH;
      const gridLines = [0, 8, 16, 24, 32].map((gv) => `
        <line x1="${pL}" y1="${yPos(gv)}" x2="${W - pR}" y2="${yPos(gv)}" stroke="#E2E8F0" stroke-width="1"/>
        <text x="${pL - 8}" y="${yPos(gv) + 4}" font-size="11" fill="#475569" text-anchor="end">${gv}%</text>
      `).join("");
      const xLabels = d.years.map((yr, i) => `
        <text x="${xPos(i)}" y="${H - 14}" font-size="11" fill="#0B2239" text-anchor="middle" font-weight="600">${yr}</text>
      `).join("");
      const paths = d.series.map((s) => {
        const pts = s.values.map((v, i) => `${xPos(i)},${yPos(v)}`).join(" ");
        const dots = s.values.map((v, i) => `<circle cx="${xPos(i)}" cy="${yPos(v)}" r="4" fill="${s.color}"/><text x="${xPos(i)}" y="${yPos(v) - 8}" font-size="10" fill="${s.color}" text-anchor="middle" font-weight="700">${v}%</text>`).join("");
        return `<polyline fill="none" stroke="${s.color}" stroke-width="3" points="${pts}"/>${dots}`;
      }).join("");
      const legend = d.series.map((s, idx) => `<span style="display:inline-flex;align-items:center;gap:6px;margin-right:16px;font-size:0.86rem;font-weight:700;"><span style="width:14px;height:4px;background:${s.color};display:inline-block;border-radius:2px;"></span>${esc(s.name)}</span>`).join("");
      return `<div class="chart-wrap"><svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;" role="img" aria-label="Line chart renewables Australia">${gridLines}${xLabels}${paths}</svg><div style="text-align:center;margin-top:6px;">${legend}</div></div>`;
    }

    if (item.chartType === "bar") {
      const W = 640, H = 260, pL = 48, pR = 20, pT = 22, pB = 46;
      const gW = W - pL - pR, gH = H - pT - pB;
      const maxY = 240;
      const yPos = (v) => pT + gH - (v / maxY) * gH;
      const slot = gW / d.categories.length;
      const bw = slot * 0.30;
      const grids = [0, 60, 120, 180, 240].map((gv) => `
        <line x1="${pL}" y1="${yPos(gv)}" x2="${W - pR}" y2="${yPos(gv)}" stroke="#E2E8F0"/>
        <text x="${pL - 8}" y="${yPos(gv) + 4}" font-size="11" fill="#475569" text-anchor="end">${gv}k</text>
      `).join("");
      const bars = d.categories.map((cat, i) => {
        const cx = pL + slot * i + slot / 2;
        const b1 = d.series[0], b2 = d.series[1];
        const v1 = b1.values[i], v2 = b2.values[i];
        return `
          <rect x="${cx - bw - 3}" y="${yPos(v1)}" width="${bw}" height="${pT + gH - yPos(v1)}" fill="${b1.color}" rx="3"/>
          <text x="${cx - bw / 2 - 3}" y="${yPos(v1) - 5}" font-size="10" fill="${b1.color}" text-anchor="middle" font-weight="700">${v1}</text>
          <rect x="${cx + 3}" y="${yPos(v2)}" width="${bw}" height="${pT + gH - yPos(v2)}" fill="${b2.color}" rx="3"/>
          <text x="${cx + bw / 2 + 3}" y="${yPos(v2) - 5}" font-size="10" fill="#9A6F0F" text-anchor="middle" font-weight="700">${v2}</text>
          <text x="${cx}" y="${H - 16}" font-size="11" fill="#0B2239" text-anchor="middle" font-weight="600">${esc(cat)}</text>
        `;
      }).join("");
      const legend = d.series.map((s) => `<span style="display:inline-flex;align-items:center;gap:6px;margin-right:16px;font-size:0.86rem;font-weight:700;"><span style="width:12px;height:12px;background:${s.color};display:inline-block;border-radius:3px;"></span>${esc(s.name)}</span>`).join("");
      return `<div class="chart-wrap"><svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;" role="img" aria-label="Bar chart student enrolments">${grids}${bars}</svg><div style="text-align:center;margin-top:6px;">${legend}</div></div>`;
    }

    if (item.chartType === "process") {
      return `<div class="chart-wrap">
        <div class="process-grid">
          ${d.steps.map((s) => `<div class="process-step"><span class="process-num">${esc(s.num)}</span><div style="font-weight:700;margin-bottom:2px;">${esc(s.title)}</div><div style="font-size:0.84rem;color:#334155;">${esc(s.desc)}</div></div>`).join("")}
        </div>
        <div style="margin-top:10px;padding:8px 10px;border-radius:8px;background:#FEF3C7;color:#78350F;font-size:0.86rem;font-weight:600;">↪ Nhánh phụ (By-product): ${esc(d.byproduct)}</div>
      </div>`;
    }

    return `<div class="chart-wrap">
      <div class="map-grid">
        <div class="map-panel"><h4 style="margin:0 0 8px;">📍 Campus Map — 2005</h4>${d.before.map((c) => `<div class="map-cell"><b>${esc(c.label)}:</b> ${esc(c.text)}</div>`).join("")}</div>
        <div class="map-panel" style="border-color:#D4A63A;"><h4 style="margin:0 0 8px;">📍 Campus Map — Present Day</h4>${d.after.map((c) => `<div class="map-cell" style="background:#FFFBEB;border-color:#E5C25C;"><b>${esc(c.label)}:</b> ${esc(c.text)}</div>`).join("")}</div>
      </div>
    </div>`;
  }

  function analyzeEssayOffline(text, mode) {
    const raw = String(text || "").trim();
    const words = countWords(raw);
    const minW = mode === "task1" ? 150 : 250;
    const paras = raw.split(/\n\s*\n/).filter((x) => x.trim().length > 0).length;
    const sents = raw.split(/[.!?]+/).filter((x) => x.trim().split(/\s+/).length >= 3);
    const sentLens = sents.map((s) => countWords(s));
    const avgSent = sentLens.length ? (sentLens.reduce((a, b) => a + b, 0) / sentLens.length) : 0;
    const tokens = (raw.toLowerCase().match(/[a-z'-]+/g) || []);
    const unique = new Set(tokens).size;
    const ttr = tokens.length ? Math.round((unique / tokens.length) * 100) : 0;

    const lower = raw.toLowerCase();
    const foundCliches = CLICHES_65.filter((c) => lower.includes(c));
    const foundC1 = (DATA.VOCAB_ITEMS || [])
      .map((v) => v.upgrade80.split(" / ")[0].toLowerCase())
      .filter((phrase) => phrase.length >= 6 && lower.includes(phrase));
    const hedgingWords = ["may", "might", "tend to", "appears to", "arguably", "likely", "substantially", "largely", "predominantly", "albeit", "provided that", "whereas", "conversely"];
    const foundHedge = hedgingWords.filter((h) => new RegExp("\\b" + h.replace(/\s+/g, "\\s+") + "\\b", "i").test(raw));

    return { words, minW, paras, sents: sents.length, avgSent: avgSent.toFixed(1), ttr, foundCliches, foundC1, foundHedge };
  }

  function renderWriting() {
    const list = runtime.wMode === "task1" ? (DATA.WRITING_TASK1 || []) : (DATA.WRITING_TASK2 || []);
    const idx = runtime.wMode === "task1" ? runtime.wTask1Idx : runtime.wTask2Idx;
    const item = list[idx] || list[0];
    if (!item) return "<div class='card'>Chưa có đề Writing.</div>";
    const draft = state.writingDrafts[item.id] || "";
    const wc = countWords(draft);
    const targetLabel = runtime.wMode === "task1" ? "165–210 từ" : "270–330 từ";

    return `
      <section class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
          <div class="subtabs" style="margin:0;">
            <button type="button" class="subtab ${runtime.wMode === "task1" ? "active" : ""}" data-w-mode="task1">Task 1 Academic (4 biểu đồ)</button>
            <button type="button" class="subtab ${runtime.wMode === "task2" ? "active" : ""}" data-w-mode="task2">Task 2 Academic (6 đề)</button>
          </div>
          <div class="btn-row">
            <span class="timer-pill">⏱ <span data-timer-display>${formatMMSS(runtime.timerSec || (runtime.wMode === "task1" ? 1200 : 2400))}</span></span>
            <button type="button" class="btn btn-primary btn-sm" id="btnStartWritingTimer">Bấm giờ ${runtime.wMode === "task1" ? "20 phút" : "40 phút"}</button>
          </div>
        </div>

        <label class="field-label" for="wSelect">Chọn đề luyện tập:</label>
        <select id="wSelect" style="margin-bottom:12px;">
          ${list.map((x, i) => `<option value="${i}" ${i === idx ? "selected" : ""}>${esc(x.title)}</option>`).join("")}
        </select>

        ${item.essayType ? `<span class="badge badge-gold">${esc(item.essayType)}</span>` : `<span class="badge badge-gold">Academic Task 1</span>`}
        <h2 style="margin:8px 0;">${esc(item.title)}</h2>
        <div class="notice">${esc(item.prompt)}</div>

        ${runtime.wMode === "task1" ? renderTask1Visual(item) : ""}
        ${item.keyFeatures ? `<div class="stat-tile" style="margin-bottom:12px;"><b>Điểm cốt lõi cần đưa vào bài:</b><ul style="margin:6px 0 0;padding-left:20px;">${item.keyFeatures.map((f) => `<li>${esc(f)}</li>`).join("")}</ul></div>` : ""}
        ${item.outline80 ? `<div class="stat-tile" style="margin-bottom:12px;"><b>Dàn ý chuẩn Band 8.0+:</b><ul style="margin:6px 0 0;padding-left:20px;">${item.outline80.map((f) => `<li>${esc(f)}</li>`).join("")}</ul></div>` : ""}
      </section>

      <section class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
          <h3 style="margin:0;">Trình soạn thảo &amp; Phân tích Offline thông minh</h3>
          <span class="badge ${wc >= (runtime.wMode === "task1" ? 150 : 250) ? "badge-ok" : "badge-gold"}" id="wWordCount">Số từ: ${wc} (Mục tiêu ${targetLabel})</span>
        </div>
        <textarea id="wDraftInput" placeholder="Gõ bài viết của bạn tại đây (tự động lưu sau mỗi lần gõ)...">${esc(draft)}</textarea>
        <div class="btn-row" style="margin-top:10px;">
          <button type="button" class="btn btn-accent" id="btnAnalyzeEssay">🔍 Phân tích bài viết Offline</button>
          <button type="button" class="btn btn-primary" id="btnSaveEssay">💾 Lưu vào lịch sử</button>
          <button type="button" class="btn" id="btnExportEssayDoc">📄 Xuất file Word (.doc)</button>
        </div>
        <div id="wAnalysisResult" style="margin-top:12px;"></div>
      </section>

      <section class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
          <h3 style="margin:0;">Giải phẫu Bài mẫu: Band 6.5 vs Band 8.5</h3>
          <div class="subtabs" style="margin:0;">
            <button type="button" class="subtab ${runtime.wSampleView === "compare" ? "active" : ""}" data-ws-view="compare">Song song</button>
            <button type="button" class="subtab ${runtime.wSampleView === "b65" ? "active" : ""}" data-ws-view="b65">Chỉ 6.5</button>
            <button type="button" class="subtab ${runtime.wSampleView === "b85" ? "active" : ""}" data-ws-view="b85">Chỉ 8.5</button>
          </div>
        </div>
        <div class="${runtime.wSampleView === "compare" ? "grid-2" : ""}">
          ${runtime.wSampleView !== "b85" ? `
            <div>
              <h4 style="margin-top:0;color:var(--danger);">Bài mẫu Band 6.5 (Vạch lỗi kẹt điểm)</h4>
              <div class="sample-box">${esc(item.band65Sample)}</div>
              <ul style="font-size:0.9rem;color:var(--danger);padding-left:18px;">
                ${(item.band65Issues || []).map((iss) => `<li>${esc(iss)}</li>`).join("")}
              </ul>
            </div>
          ` : ""}
          ${runtime.wSampleView !== "b65" ? `
            <div>
              <h4 style="margin-top:0;color:var(--success);">Bài mẫu Band 8.5 (${countWords(item.band85Sample)} từ)</h4>
              <div class="sample-box gold-box">${esc(item.band85Sample)}</div>
              <div style="margin-top:8px;font-size:0.9rem;"><b>Phân tích Việt ngữ:</b> ${esc(item.vietnameseBreakdown)}</div>
              <div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:6px;">
                ${(item.lexicalHighlights || []).map((lh) => `<span class="badge badge-gold">${esc(lh)}</span>`).join("")}
              </div>
            </div>
          ` : ""}
        </div>
      </section>

      ${state.savedEssays.length ? `
        <section class="card">
          <h3>Bài viết đã lưu (${state.savedEssays.length})</h3>
          ${state.savedEssays.slice().reverse().slice(0, 6).map((se) => `
            <div class="stat-tile" style="margin-bottom:8px;">
              <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;">
                <b>${esc(se.title)}</b>
                <span class="badge">${esc(se.date)} • ${se.words} từ</span>
              </div>
              <div style="font-size:0.88rem;color:var(--text-muted);margin-top:4px;">${esc(se.text.slice(0, 180))}${se.text.length > 180 ? "..." : ""}</div>
            </div>
          `).join("")}
        </section>
      ` : ""}
    `;
  }

  function renderSpeaking() {
    const bank = DATA.SPEAKING_BANK || { part1: [], part2: [], part3: [] };
    let body = "";

    if (runtime.sPart === "part1") {
      const topicObj = bank.part1[runtime.sPart1TopicIdx] || bank.part1[0];
      body = `
        <div class="subtabs">
          ${bank.part1.map((t, i) => `<button type="button" class="subtab ${i === runtime.sPart1TopicIdx ? "active" : ""}" data-sp1-idx="${i}">${esc(t.topic)}</button>`).join("")}
        </div>
        ${(topicObj ? topicObj.items : []).map((it) => `
          <div class="card">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
              <h3 style="margin:0;">${esc(it.q)}</h3>
              <button type="button" class="btn btn-sm btn-primary" data-speak-line="${esc(it.band85)}">🔊 Nghe mẫu 8.5</button>
            </div>
            <div class="grid-2" style="margin-top:10px;">
              <div class="sample-box"><span class="badge">Band 6.5 (Ngắn/cứng)</span><div style="margin-top:6px;">${esc(it.band65)}</div></div>
              <div class="sample-box gold-box"><span class="badge badge-ok">Band 8.5 (Tự nhiên)</span><div style="margin-top:6px;">${esc(it.band85)}</div></div>
            </div>
            <div style="font-size:0.88rem;margin-top:8px;color:var(--text-muted);">💡 ${esc(it.tipVi)}</div>
          </div>
        `).join("")}
      `;
    } else if (runtime.sPart === "part2") {
      const card = bank.part2[runtime.sPart2Idx] || bank.part2[0];
      const formattedShadow = esc(card.sample85).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
      body = `
        <label class="field-label" for="sp2Select">Chọn Cue Card (8 chủ đề đầy đủ):</label>
        <select id="sp2Select" style="margin-bottom:12px;">
          ${bank.part2.map((c, i) => `<option value="${i}" ${i === runtime.sPart2Idx ? "selected" : ""}>Cue Card ${i + 1}: ${esc(c.title)}</option>`).join("")}
        </select>
        <div class="card">
          <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;align-items:center;">
            <h3 style="margin:0;">${esc(card.title)}</h3>
            <span class="timer-pill">⏱ <span data-timer-display>${formatMMSS(runtime.timerSec || 60)}</span></span>
          </div>
          <ul>${card.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>
          <div class="btn-row" style="margin-bottom:10px;">
            <button type="button" class="btn btn-primary btn-sm" id="btnPrep1Min">⏳ Chuẩn bị 1:00</button>
            <button type="button" class="btn btn-accent btn-sm" id="btnSpeak2Min">🎤 Nói 2:00</button>
            <button type="button" class="btn btn-sm" data-speak-line="${esc(card.sample85)}">🔊 Nghe mẫu Shadowing</button>
          </div>
          <div class="notice"><b>Gợi ý dàn ý 1 phút:</b> ${esc(card.outline1Min)}</div>
          <h4>Bài mẫu Band 8.5 (Chế độ Shadowing — đánh dấu trọng âm &amp; ngắt nhịp //)</h4>
          <div class="sample-box gold-box shadow-text">${formattedShadow}</div>
          <div style="font-size:0.88rem;color:var(--text-muted);margin-top:6px;">🎧 ${esc(card.shadowingNote)}</div>
        </div>
      `;
    } else {
      const grp = bank.part3[runtime.sPart3Idx] || bank.part3[0];
      body = `
        <label class="field-label" for="sp3Select">Chọn bộ thảo luận trừu tượng Part 3 (8 bộ × 4 câu):</label>
        <select id="sp3Select" style="margin-bottom:12px;">
          ${bank.part3.map((g, i) => `<option value="${i}" ${i === runtime.sPart3Idx ? "selected" : ""}>${esc(g.topicRef)}</option>`).join("")}
        </select>
        <div class="notice"><b>Công thức PEEL + Nuance chuẩn Band 8.0+:</b> <b>P</b>oint (khẳng định khéo) → <b>E</b>xplain (giải thích cơ chế) → <b>E</b>xample (xu hướng xã hội) → <b>N</b>uance (phản biện nhẹ 'though/provided that').</div>
        ${(grp ? grp.questions : []).map((q) => `
          <div class="card">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
              <h3 style="margin:0;">${esc(q.q)}</h3>
              <button type="button" class="btn btn-sm btn-primary" data-speak-line="${esc(q.sample85)}">🔊 Nghe mẫu</button>
            </div>
            <div class="sample-box gold-box" style="margin-top:8px;">${esc(q.sample85)}</div>
          </div>
        `).join("")}
      `;
    }

    return `
      <section class="card">
        <div class="subtabs">
          <button type="button" class="subtab ${runtime.sPart === "part1" ? "active" : ""}" data-sp-part="part1">Part 1 (24 câu)</button>
          <button type="button" class="subtab ${runtime.sPart === "part2" ? "active" : ""}" data-sp-part="part2">Part 2 (8 Cue Cards)</button>
          <button type="button" class="subtab ${runtime.sPart === "part3" ? "active" : ""}" data-sp-part="part3">Part 3 (32 câu phản biện)</button>
        </div>
        <h3 style="margin-top:0;">Trình Ghi âm Tự nghe lại (Tương thích Windows / MacBook / iPhone Safari / Android)</h3>
        <div class="btn-row">
          <button type="button" class="btn ${runtime.recActive ? "btn-danger" : "btn-accent"}" id="btnToggleRecord">${runtime.recActive ? "⏹ Dừng ghi âm" : "🎙️ Bắt đầu ghi âm"}</button>
          <button type="button" class="btn" id="btnStopSpeakAudio">⏹ Tắt giọng mẫu</button>
          ${runtime.recMime ? `<span class="badge">Định dạng: ${esc(runtime.recMime)}</span>` : ""}
        </div>
        <div class="rec-meter-track"><div class="rec-meter-bar" id="recMeterBar"></div></div>
        <div id="recPlaybackBox">
          ${runtime.recUrl ? `<audio controls src="${runtime.recUrl}" style="width:100%;margin-top:6px;"></audio><div style="margin-top:6px;"><a class="btn btn-sm btn-primary" href="${runtime.recUrl}" download="IELTS_Speaking_Practice.${runtime.recMime.includes("mp4") ? "m4a" : "webm"}">⬇ Tải bản ghi về máy</a></div>` : `<div style="font-size:0.86rem;color:var(--text-muted);">Ghi âm xong sẽ hiện trình phát lại ngay tại đây. Nếu dùng iPhone/iPad Safari, vui lòng mở qua <b>HTTPS</b> (GitHub Pages/Netlify) hoặc <b>localhost</b> để Safari cấp quyền Micro.</div>`}
        </div>
      </section>
      ${body}
    `;
  }

  function getFilteredVocab() {
    const q = runtime.vSearch.trim().toLowerCase();
    return (DATA.VOCAB_ITEMS || []).filter((v) => {
      const okTopic = runtime.vTopic === "ALL" || v.topic === runtime.vTopic;
      if (!okTopic) return false;
      if (!q) return true;
      return (
        v.upgrade80.toLowerCase().includes(q) ||
        v.band65.toLowerCase().includes(q) ||
        v.meaningVi.toLowerCase().includes(q) ||
        v.example.toLowerCase().includes(q)
      );
    });
  }

  function prepareQuizQuestion() {
    const list = DATA.VOCAB_ITEMS || [];
    const target = list[runtime.vQuizIdx % list.length];
    if (!target) return;
    const pool = list.filter((x) => x.id !== target.id && x.topic === target.topic);
    const shuffled = pool.slice().sort(() => Math.random() - 0.5).slice(0, 3);
    const opts = [target.upgrade80, ...shuffled.map((x) => x.upgrade80)].sort(() => Math.random() - 0.5);
    runtime.vQuizOptions = opts;
    runtime.vQuizPicked = null;
  }

  function renderVocabulary() {
    const all = DATA.VOCAB_ITEMS || [];
    const topics = ["ALL", ...Array.from(new Set(all.map((x) => x.topic)))];
    const filtered = getFilteredVocab();
    const masteredCount = all.filter((v) => state.vocabSRS[v.id] && state.vocabSRS[v.id].mastered).length;
    const dueCount = all.filter((v) => {
      const r = state.vocabSRS[v.id];
      return !r || (!r.mastered && r.nextDue <= Date.now());
    }).length;

    let content = "";
    if (runtime.vMode === "browse") {
      content = `
        <div class="grid-2" style="margin-bottom:12px;">
          <div>
            <label class="field-label" for="vTopicSel">Lọc theo 8 chủ đề học thuật:</label>
            <select id="vTopicSel">
              ${topics.map((t) => `<option value="${esc(t)}" ${runtime.vTopic === t ? "selected" : ""}>${t === "ALL" ? "Tất cả (" + all.length + " mục)" : esc(t)}</option>`).join("")}
            </select>
          </div>
          <div>
            <label class="field-label" for="vSearchInp">Tìm kiếm nhanh (Anh/Việt):</label>
            <input type="search" id="vSearchInp" value="${esc(runtime.vSearch)}" placeholder="vd: resilience, grid, nhà ở...">
          </div>
        </div>
        <div style="margin-bottom:8px;font-size:0.88rem;color:var(--text-muted);">Hiển thị <b>${filtered.length}</b> mục.</div>
        <div class="grid-2">
          ${filtered.map((v) => {
            const srs = state.vocabSRS[v.id];
            return `
              <div class="stat-tile">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                  <span class="badge badge-gold">${esc(v.topic)}</span>
                  ${srs && srs.mastered ? `<span class="badge badge-ok">Đã thuộc</span>` : ""}
                </div>
                <div style="margin-top:6px;font-size:0.86rem;color:var(--danger);text-decoration:line-through;">6.5: ${esc(v.band65)}</div>
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:2px;">
                  <strong style="font-size:1.05rem;color:var(--navy);">${esc(v.upgrade80)}</strong>
                  <button type="button" class="btn btn-sm" data-speak-line="${esc(v.upgrade80 + ". " + v.example)}">🔊</button>
                </div>
                <div style="font-size:0.82rem;color:var(--text-muted);">${esc(v.ipa)} • <i>${esc(v.pos)}</i></div>
                <div style="margin-top:4px;"><b>Nghĩa:</b> ${esc(v.meaningVi)}</div>
                <div style="font-size:0.88rem;margin-top:3px;"><i>"${esc(v.example)}"</i></div>
                <div style="font-size:0.82rem;color:var(--text-muted);margin-top:3px;">⚠ ${esc(v.usageNoteVi)}</div>
              </div>
            `;
          }).join("")}
        </div>
      `;
    } else if (runtime.vMode === "flashcard") {
      const card = filtered[runtime.vCardIdx % Math.max(1, filtered.length)] || all[0];
      content = `
        <div style="text-align:center;margin-bottom:8px;color:var(--text-muted);font-size:0.9rem;">
          Thẻ ${(runtime.vCardIdx % filtered.length) + 1} / ${filtered.length} • Chạm vào thẻ để lật xem nghĩa &amp; ví dụ
        </div>
        <div class="flashcard-stage">
          <div class="flashcard-inner ${runtime.vCardFlipped ? "flipped" : ""}" id="flashcardToggle">
            <div class="fc-face fc-front">
              <span class="badge badge-gold">${esc(card.topic)}</span>
              <div style="font-size:0.88rem;color:#CBD5E1;margin-top:10px;">Thay vì nói Band 6.5: "${esc(card.band65)}"</div>
              <div class="fc-term">${esc(card.upgrade80)}</div>
              <div style="font-size:0.9rem;color:#E2E8F0;">${esc(card.ipa)}</div>
            </div>
            <div class="fc-face fc-back">
              <div class="fc-term">${esc(card.meaningVi)}</div>
              <div style="margin:6px 0;font-style:italic;">"${esc(card.example)}"</div>
              <div style="font-size:0.86rem;color:var(--text-muted);margin-top:6px;">⚠ ${esc(card.usageNoteVi)}</div>
            </div>
          </div>
        </div>
        <div class="btn-row" style="justify-content:center;">
          <button type="button" class="btn btn-sm" id="btnCardSpeak">🔊 Phát âm</button>
          <button type="button" class="btn btn-danger btn-sm" data-srs-rate="1" data-srs-id="${card.id}">Quên (Ôn 1 ngày)</button>
          <button type="button" class="btn btn-accent btn-sm" data-srs-rate="3" data-srs-id="${card.id}">Tạm nhớ (3 ngày)</button>
          <button type="button" class="btn btn-primary btn-sm" data-srs-rate="7" data-srs-id="${card.id}">Nhớ rõ (7+ ngày)</button>
          <button type="button" class="btn btn-sm" data-srs-rate="30" data-srs-id="${card.id}">✅ Thuộc hẳn</button>
        </div>
      `;
    } else {
      if (!runtime.vQuizOptions.length) prepareQuizQuestion();
      const target = all[runtime.vQuizIdx % all.length];
      content = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <span class="badge badge-gold">Điểm phiên: ${runtime.vQuizScore} / ${runtime.vQuizTotal}</span>
          <span class="badge">${esc(target.topic)}</span>
        </div>
        <div class="notice">Hãy chọn cách nâng cấp <b>Band 8.0+</b> chính xác nhất cho cụm diễn đạt Band 6.5:<br><b style="font-size:1.15rem;">"${esc(target.band65)}"</b> (${esc(target.meaningVi)})</div>
        <div class="q-options">
          ${runtime.vQuizOptions.map((opt) => {
            const isCorrectOpt = opt === target.upgrade80;
            let cls = "";
            if (runtime.vQuizPicked) {
              if (isCorrectOpt) cls = "background:var(--success-bg);border-color:var(--success);font-weight:700;";
              else if (opt === runtime.vQuizPicked) cls = "background:var(--danger-bg);border-color:var(--danger);";
            }
            return `<button type="button" class="btn" style="justify-content:flex-start;${cls}" data-vquiz-pick="${esc(opt)}" ${runtime.vQuizPicked ? "disabled" : ""}>${esc(opt)}</button>`;
          }).join("")}
        </div>
        ${runtime.vQuizPicked ? `
          <div class="notice ${runtime.vQuizPicked === target.upgrade80 ? "notice-success" : "notice-warn"}" style="margin-top:10px;">
            ${runtime.vQuizPicked === target.upgrade80 ? "✓ Chính xác!" : "✗ Chưa đúng."} Đáp án chuẩn: <b>${esc(target.upgrade80)}</b><br><i>"${esc(target.example)}"</i>
          </div>
          <button type="button" class="btn btn-primary" id="btnNextVQuiz">Câu tiếp theo →</button>
        ` : ""}
      `;
    }

    return `
      <section class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:12px;">
          <div class="subtabs" style="margin:0;">
            <button type="button" class="subtab ${runtime.vMode === "browse" ? "active" : ""}" data-v-mode="browse">Tra cứu (${all.length})</button>
            <button type="button" class="subtab ${runtime.vMode === "flashcard" ? "active" : ""}" data-v-mode="flashcard">Flashcard SRS</button>
            <button type="button" class="subtab ${runtime.vMode === "quiz" ? "active" : ""}" data-v-mode="quiz">Trắc nghiệm nâng cấp</button>
          </div>
          <span class="badge badge-ok">Đã thuộc: ${masteredCount}/${all.length} • Đến hạn ôn: ${dueCount}</span>
        </div>
        ${content}
      </section>
    `;
  }

  function renderGrammar() {
    const list = DATA.GRAMMAR_BLUEPRINTS || [];
    const g = list[runtime.gIdx] || list[0];
    if (!g) return "<div class='card'>Chưa có dữ liệu Ngữ pháp.</div>";

    return `
      <section class="card">
        <label class="field-label" for="gSelect">Chọn chuyên đề ngữ pháp 6.5 → 8.0+ (8 chuyên đề):</label>
        <select id="gSelect" style="margin-bottom:12px;">
          ${list.map((x, i) => `<option value="${i}" ${i === runtime.gIdx ? "selected" : ""}>${esc(x.title)}</option>`).join("")}
        </select>
        <h2>${esc(g.title)}</h2>
        <div class="notice">${esc(g.ruleVi)}</div>
        <h3>Biến đổi trực tiếp: Band 6.5 → Band 8.0+</h3>
        <div class="table-wrap" style="margin-bottom:16px;">
          <table>
            <thead><tr><th>Câu điển hình Band 6.5</th><th>Nâng cấp chuẩn Band 8.0–8.5</th></tr></thead>
            <tbody>
              ${g.pairs.map((p) => `<tr><td style="color:var(--text-muted);">${esc(p.b65)}</td><td><b>${esc(p.b80)}</b></td></tr>`).join("")}
            </tbody>
          </table>
        </div>
        <h3>Bài tập thực hành nhanh (Tự chấm &amp; giải thích)</h3>
        ${g.drills.map((d, di) => {
          const key = `${g.id}_${di}`;
          const picked = state.grammarAnswers[key];
          const answered = picked !== undefined;
          const ok = answered && Number(picked) === d.answer;
          return `
            <div class="q-item ${answered ? (ok ? "correct" : "wrong") : ""}">
              <div class="q-prompt">${di + 1}. ${esc(d.prompt)}</div>
              <div class="q-options">
                ${d.options.map((opt, oi) => `<label class="q-opt">
                  <input type="radio" name="${key}" value="${oi}" data-gq-key="${key}" ${answered && Number(picked) === oi ? "checked" : ""}>
                  <span>${esc(opt)}</span>
                </label>`).join("")}
              </div>
              ${answered ? `<div class="q-feedback"><b>${ok ? "✓ Chuẩn xác!" : "✗ Chưa đúng — Đáp án: " + esc(d.options[d.answer])}</b><br>${esc(d.explainVi)}</div>` : ""}
            </div>
          `;
        }).join("")}
      </section>
    `;
  }

  function renderProgressChartSVG(history) {
    if (!history || history.length < 1) return "<p>Chưa có lịch sử điểm.</p>";
    const W = 620, H = 220, pL = 44, pR = 24, pT = 20, pB = 34;
    const gW = W - pL - pR, gH = H - pT - pB;
    const minB = 5.0, maxB = 9.0;
    const yPos = (b) => pT + gH - ((b - minB) / (maxB - minB)) * gH;
    const xPos = (i) => history.length === 1 ? pL + gW / 2 : pL + (i / (history.length - 1)) * gW;

    const grids = [5.0, 6.0, 7.0, 8.0, 9.0].map((v) => `
      <line x1="${pL}" y1="${yPos(v)}" x2="${W - pR}" y2="${yPos(v)}" stroke="${v === 8.0 ? "#D4A63A" : "#E2E8F0"}" stroke-dasharray="${v === 8.0 ? "6,4" : ""}"/>
      <text x="${pL - 8}" y="${yPos(v) + 4}" font-size="11" fill="#475569" text-anchor="end">${v.toFixed(1)}</text>
    `).join("");

    const pts = history.map((h, i) => {
      const ov = calcOverallBand(h.l, h.r, h.w, h.s);
      return { x: xPos(i), y: yPos(ov), ov, label: h.date.slice(5) };
    });
    const line = pts.length > 1 ? `<polyline fill="none" stroke="#0B2239" stroke-width="3" points="${pts.map((p) => `${p.x},${p.y}`).join(" ")}"/>` : "";
    const dots = pts.map((p) => `<circle cx="${p.x}" cy="${p.y}" r="5" fill="#D4A63A" stroke="#0B2239" stroke-width="2"/><text x="${p.x}" y="${p.y - 10}" font-size="11" fill="#0B2239" text-anchor="middle" font-weight="700">${p.ov.toFixed(1)}</text><text x="${p.x}" y="${H - 10}" font-size="10" fill="#475569" text-anchor="middle">${esc(p.label)}</text>`).join("");

    return `<div class="chart-wrap"><svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;" role="img" aria-label="Biểu đồ tiến bộ Band">${grids}${line}${dots}</svg><div style="text-align:center;font-size:0.84rem;color:#475569;">Đường đứt nét vàng kim = Mục tiêu Band 8.0 (Superior English)</div></div>`;
  }

  function renderMockTest() {
    const history = state.mockHistory || [];
    return `
      <section class="card">
        <h2>Biểu đồ tiến bộ Overall Band theo thời gian</h2>
        ${renderProgressChartSVG(history)}
        <h3>Ghi nhận lượt Thi thử mới</h3>
        <div class="grid-4" style="margin-bottom:10px;">
          ${["l", "r", "w", "s"].map((k) => {
            const labels = { l: "Listening", r: "Reading", w: "Writing", s: "Speaking" };
            return `<div><label class="field-label" for="mock_${k}">${labels[k]}</label><select id="mock_${k}">${[5.0,5.5,6.0,6.5,7.0,7.5,8.0,8.5,9.0].map((v) => `<option value="${v}" ${v === Number(state.currentBand[k]) ? "selected" : ""}>${v.toFixed(1)}</option>`).join("")}</select></div>`;
          }).join("")}
        </div>
        <div style="margin-bottom:10px;">
          <label class="field-label" for="mockNote">Ghi chú điểm mạnh / lỗi cần sửa:</label>
          <input type="text" id="mockNote" placeholder="vd: Reading còn nhầm 2 câu NG, Writing đã đạt 285 từ...">
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-accent" id="btnAddMock">➕ Lưu kết quả thi thử</button>
          <button type="button" class="btn" onclick="window.print()">🖨 In báo cáo PDF</button>
        </div>
      </section>

      <section class="card">
        <h3>Lịch sử thi thử (${history.length} lượt)</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Ngày</th><th>L</th><th>R</th><th>W</th><th>S</th><th>Overall</th><th>Ghi chú</th></tr></thead>
            <tbody>
              ${history.slice().reverse().map((h) => `
                <tr>
                  <td>${esc(h.date)}</td>
                  <td>${formatBand(h.l)}</td><td>${formatBand(h.r)}</td><td>${formatBand(h.w)}</td><td>${formatBand(h.s)}</td>
                  <td><span class="badge badge-gold">${formatBand(calcOverallBand(h.l, h.r, h.w, h.s))}</span></td>
                  <td>${esc(h.note || "")}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  function renderDevices() {
    return `
      <section class="card">
        <h2>Kết nối Đa thiết bị &amp; Mã QR nhanh</h2>
        <p style="color:var(--text-muted);margin-top:-6px;">Tương thích đồng bộ Windows PC, Laptop, MacBook (Safari/Chrome), iPad, iPhone (iOS/Safari) và Android.</p>
        ${buildQrHtmlBlock(220)}
      </section>

      <section class="card">
        <h2>4 Chế độ vận hành đã đóng gói sẵn</h2>
        <div class="grid-2">
          <div class="stat-tile"><b>1. Windows PC &amp; Laptop</b><div style="font-size:0.9rem;margin-top:4px;">Bấm lối tắt <b>IELTS 8.0+ Mastery Studio</b> trên Desktop hoặc chạy <code>Mo_IELTS_8_Studio.bat</code>. Tự dò cổng trống và phát Wi-Fi LAN cho điện thoại.</div></div>
          <div class="stat-tile"><b>2. MacBook / macOS</b><div style="font-size:0.9rem;margin-top:4px;">Nhấp đúp <code>Mo_Tren_MacBook.command</code> (chuẩn LF, gọi <code>python3</code> có sẵn trên macOS và mở trực tiếp Safari/Chrome).</div></div>
          <div class="stat-tile"><b>3. Gói Web PWA (iPhone/Android)</b><div style="font-size:0.9rem;margin-top:4px;">Thư mục <code>exports/Web_Deploy_PWA/</code> sẵn sàng đẩy lên GitHub Pages, Netlify hoặc Vercel (HTTPS) để bật Micro ghi âm iPhone &amp; cài ra Màn hình chính.</div></div>
          <div class="stat-tile"><b>4. Bản 1 file độc lập</b><div style="font-size:0.9rem;margin-top:4px;">File <code>exports/IELTS_8_Standalone.html</code> tự chạy ngoại tuyến không cần server — gửi gọn qua Zalo, AirDrop hoặc mở trực tiếp trong app Tệp (Files) của iPhone.</div></div>
        </div>
      </section>

      <section class="card">
        <h2>Sao lưu &amp; Khôi phục Tiến độ học tập</h2>
        <p style="color:var(--text-muted);margin-top:-6px;">Dữ liệu được lưu cục bộ trên từng thiết bị bằng <code>localStorage</code>. Xuất file JSON khi chuyển từ máy tính sang iPhone/iPad.</p>
        <div class="btn-row">
          <button type="button" class="btn btn-primary" id="btnExportJson">⬇ Xuất sao lưu (.json)</button>
          <label class="btn" style="cursor:pointer;">
            ⬆ Nhập file sao lưu
            <input type="file" id="inpImportJson" accept=".json,application/json" style="display:none;">
          </label>
          <button type="button" class="btn btn-danger" id="btnResetAllData">🗑 Đặt lại dữ liệu gốc</button>
        </div>
      </section>
    `;
  }

  function render() {
    const main = document.getElementById("appMain");
    if (!main) return;
    let html = "";
    switch (runtime.tab) {
      case "dashboard": html = renderDashboard(); break;
      case "listening": html = renderListening(); break;
      case "reading": html = renderReading(); break;
      case "writing": html = renderWriting(); break;
      case "speaking": html = renderSpeaking(); break;
      case "vocabulary": html = renderVocabulary(); break;
      case "grammar": html = renderGrammar(); break;
      case "mocktest": html = renderMockTest(); break;
      case "devices": html = renderDevices(); break;
      default: html = renderDashboard();
    }
    main.innerHTML = html;
    updateChromeStats();
    bindViewEvents();
  }

  /* ================= RECORDING (Safari iOS mp4 + Chrome webm) ================= */
  async function toggleRecording() {
    if (runtime.recActive) {
      stopRecording();
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showToast("Trình duyệt chưa hỗ trợ ghi âm hoặc cần mở qua HTTPS / localhost.");
      const box = document.getElementById("recPlaybackBox");
      if (box) {
        box.innerHTML = `<div class="notice notice-warn">Trên <b>iPhone/iPad Safari</b> và một số trình duyệt di động, quyền Micro chỉ hoạt động qua kết nối <b>HTTPS</b> (GitHub Pages/Netlify) hoặc <b>localhost</b>. Bạn vẫn có thể luyện nói bằng đồng hồ bấm giờ &amp; nghe mẫu Shadowing ngay tại đây!</div>`;
      }
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      runtime.mediaStream = stream;
      runtime.audioChunks = [];
      const mimes = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"];
      let pickedMime = "";
      if (typeof MediaRecorder !== "undefined") {
        for (const m of mimes) {
          if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) {
            pickedMime = m;
            break;
          }
        }
      }
      const recorder = pickedMime ? new MediaRecorder(stream, { mimeType: pickedMime }) : new MediaRecorder(stream);
      runtime.recMime = recorder.mimeType || pickedMime || "audio/webm";
      runtime.mediaRecorder = recorder;
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) runtime.audioChunks.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(runtime.audioChunks, { type: runtime.recMime });
        if (runtime.recUrl) URL.revokeObjectURL(runtime.recUrl);
        runtime.recUrl = URL.createObjectURL(blob);
        runtime.recActive = false;
        cleanupAudioMeter();
        render();
      };
      recorder.start();
      runtime.recActive = true;
      startAudioMeter(stream);
      const btn = document.getElementById("btnToggleRecord");
      if (btn) { btn.textContent = "⏹ Dừng ghi âm"; btn.className = "btn btn-danger"; }
    } catch (err) {
      showToast("Không thể truy cập Micro: vui lòng cấp quyền ghi âm.");
    }
  }

  function startAudioMeter(stream) {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      runtime.audioCtx = new Ctx();
      const src = runtime.audioCtx.createMediaStreamSource(stream);
      const an = runtime.audioCtx.createAnalyser();
      an.fftSize = 128;
      src.connect(an);
      const buf = new Uint8Array(an.frequencyBinCount);
      const draw = () => {
        if (!runtime.recActive) return;
        an.getByteFrequencyData(buf);
        const avg = buf.reduce((a, b) => a + b, 0) / buf.length;
        const bar = document.getElementById("recMeterBar");
        if (bar) bar.style.width = Math.min(100, Math.round(avg * 1.6)) + "%";
        runtime.meterRaf = requestAnimationFrame(draw);
      };
      draw();
    } catch (_e) { /* Ignore */ }
  }

  function cleanupAudioMeter() {
    cancelAnimationFrame(runtime.meterRaf);
    if (runtime.mediaStream) {
      runtime.mediaStream.getTracks().forEach((t) => t.stop());
      runtime.mediaStream = null;
    }
    if (runtime.audioCtx) {
      try { runtime.audioCtx.close(); } catch (_e) { /* Ignore */ }
      runtime.audioCtx = null;
    }
  }

  function stopRecording() {
    try {
      if (runtime.mediaRecorder && runtime.mediaRecorder.state !== "inactive") {
        runtime.mediaRecorder.stop();
      }
    } catch (_e) {
      runtime.recActive = false;
      cleanupAudioMeter();
      render();
    }
  }

  /* ================= EVENTS ================= */
  function bindViewEvents() {
    const main = document.getElementById("appMain");
    if (!main) return;

    main.querySelectorAll("[data-goto-tab]").forEach((b) => {
      b.addEventListener("click", () => switchTab(b.getAttribute("data-goto-tab")));
    });

    main.querySelectorAll("[data-band-select]").forEach((sel) => {
      sel.addEventListener("change", () => {
        state.currentBand[sel.getAttribute("data-band-select")] = Number(sel.value);
        saveState();
        render();
      });
    });

    main.querySelectorAll("[data-roadmap-key]").forEach((cb) => {
      cb.addEventListener("change", () => {
        state.roadmapDone[cb.getAttribute("data-roadmap-key")] = cb.checked;
        saveState();
        cb.closest(".task-check").classList.toggle("done", cb.checked);
        updateChromeStats();
      });
    });

    // Listening
    main.querySelectorAll("[data-l-idx]").forEach((b) => {
      b.addEventListener("click", () => { runtime.lTestIdx = Number(b.getAttribute("data-l-idx")); render(); });
    });
    main.querySelectorAll("[data-speech-rate]").forEach((b) => {
      b.addEventListener("click", () => { runtime.speechRate = Number(b.getAttribute("data-speech-rate")); render(); });
    });
    const btnPlayAll = document.getElementById("btnListenPlayAll");
    if (btnPlayAll) {
      btnPlayAll.addEventListener("click", () => {
        const test = (DATA.LISTENING_TESTS || [])[runtime.lTestIdx];
        if (test) speakSequence(test.transcript.map((l) => l.text), runtime.speechRate);
      });
    }
    const btnStopL = document.getElementById("btnListenStop");
    if (btnStopL) btnStopL.addEventListener("click", stopSpeech);

    main.querySelectorAll("[data-lq-id]").forEach((inp) => {
      const evName = inp.type === "text" ? "input" : "change";
      inp.addEventListener(evName, () => {
        const test = (DATA.LISTENING_TESTS || [])[runtime.lTestIdx];
        if (!test) return;
        state.listeningAnswers[test.id] = state.listeningAnswers[test.id] || {};
        state.listeningAnswers[test.id][inp.getAttribute("data-lq-id")] = inp.value;
        saveState();
      });
    });
    const btnChkL = document.getElementById("btnCheckListening");
    if (btnChkL) {
      btnChkL.addEventListener("click", () => {
        const test = (DATA.LISTENING_TESTS || [])[runtime.lTestIdx];
        if (!test) return;
        state.listeningChecked[test.id] = true;
        saveState();
        render();
      });
    }
    const btnRstL = document.getElementById("btnResetListening");
    if (btnRstL) {
      btnRstL.addEventListener("click", () => {
        const test = (DATA.LISTENING_TESTS || [])[runtime.lTestIdx];
        if (!test) return;
        state.listeningAnswers[test.id] = {};
        state.listeningChecked[test.id] = false;
        saveState();
        render();
      });
    }

    // Generic single-line TTS buttons
    main.querySelectorAll("[data-speak-line]").forEach((b) => {
      b.addEventListener("click", () => speakText(b.getAttribute("data-speak-line"), runtime.speechRate));
    });

    // Reading
    main.querySelectorAll("[data-r-idx]").forEach((b) => {
      b.addEventListener("click", () => {
        runtime.rPassIdx = Number(b.getAttribute("data-r-idx"));
        runtime.rHighlightedEid = null;
        render();
      });
    });
    main.querySelectorAll("[data-r-mview]").forEach((b) => {
      b.addEventListener("click", () => {
        runtime.rMobileView = b.getAttribute("data-r-mview");
        render();
      });
    });
    const btnRTimer = document.getElementById("btnStartReadingTimer");
    if (btnRTimer) btnRTimer.addEventListener("click", () => startCountdown(1200, "Reading 20 phút"));

    main.querySelectorAll("[data-rq-id]").forEach((inp) => {
      const evName = inp.type === "text" ? "input" : "change";
      inp.addEventListener(evName, () => {
        const p = (DATA.READING_PASSAGES || [])[runtime.rPassIdx];
        if (!p) return;
        state.readingAnswers[p.id] = state.readingAnswers[p.id] || {};
        state.readingAnswers[p.id][inp.getAttribute("data-rq-id")] = inp.value;
        saveState();
      });
    });
    const btnChkR = document.getElementById("btnCheckReading");
    if (btnChkR) {
      btnChkR.addEventListener("click", () => {
        const p = (DATA.READING_PASSAGES || [])[runtime.rPassIdx];
        if (!p) return;
        state.readingChecked[p.id] = true;
        saveState();
        render();
      });
    }
    const btnRstR = document.getElementById("btnResetReading");
    if (btnRstR) {
      btnRstR.addEventListener("click", () => {
        const p = (DATA.READING_PASSAGES || [])[runtime.rPassIdx];
        if (!p) return;
        state.readingAnswers[p.id] = {};
        state.readingChecked[p.id] = false;
        runtime.rHighlightedEid = null;
        saveState();
        render();
      });
    }
    main.querySelectorAll("[data-highlight-eid]").forEach((b) => {
      b.addEventListener("click", () => {
        const eid = b.getAttribute("data-highlight-eid");
        runtime.rHighlightedEid = eid;
        runtime.rMobileView = "passage";
        render();
        setTimeout(() => {
          const el = document.getElementById("sent_" + eid);
          if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 60);
      });
    });

    // Writing
    main.querySelectorAll("[data-w-mode]").forEach((b) => {
      b.addEventListener("click", () => { runtime.wMode = b.getAttribute("data-w-mode"); render(); });
    });
    main.querySelectorAll("[data-ws-view]").forEach((b) => {
      b.addEventListener("click", () => { runtime.wSampleView = b.getAttribute("data-ws-view"); render(); });
    });
    const wSel = document.getElementById("wSelect");
    if (wSel) {
      wSel.addEventListener("change", () => {
        if (runtime.wMode === "task1") runtime.wTask1Idx = Number(wSel.value);
        else runtime.wTask2Idx = Number(wSel.value);
        render();
      });
    }
    const btnWTimer = document.getElementById("btnStartWritingTimer");
    if (btnWTimer) {
      btnWTimer.addEventListener("click", () => {
        const secs = runtime.wMode === "task1" ? 1200 : 2400;
        startCountdown(secs, runtime.wMode === "task1" ? "Writing Task 1 (20p)" : "Writing Task 2 (40p)");
      });
    }
    const wDraft = document.getElementById("wDraftInput");
    if (wDraft) {
      wDraft.addEventListener("input", () => {
        const list = runtime.wMode === "task1" ? DATA.WRITING_TASK1 : DATA.WRITING_TASK2;
        const item = list[runtime.wMode === "task1" ? runtime.wTask1Idx : runtime.wTask2Idx];
        if (!item) return;
        state.writingDrafts[item.id] = wDraft.value;
        saveState();
        const wcEl = document.getElementById("wWordCount");
        const wc = countWords(wDraft.value);
        if (wcEl) wcEl.textContent = `Số từ: ${wc} (Mục tiêu ${runtime.wMode === "task1" ? "165–210 từ" : "270–330 từ"})`;
      });
    }
    const btnAnz = document.getElementById("btnAnalyzeEssay");
    if (btnAnz) {
      btnAnz.addEventListener("click", () => {
        const text = (document.getElementById("wDraftInput") || {}).value || "";
        const res = analyzeEssayOffline(text, runtime.wMode);
        const box = document.getElementById("wAnalysisResult");
        if (!box) return;
        box.innerHTML = `
          <div class="stat-tile">
            <h4 style="margin:0 0 8px;">Báo cáo Phân tích Tự động (Offline)</h4>
            <div class="grid-4" style="margin-bottom:10px;">
              <div><small>Số từ</small><div style="font-weight:700;color:${res.words >= res.minW ? "var(--success)" : "var(--danger)"};">${res.words} / ≥${res.minW}</div></div>
              <div><small>Số đoạn</small><div style="font-weight:700;">${res.paras} đoạn</div></div>
              <div><small>TB từ/câu</small><div style="font-weight:700;">${res.avgSent} từ (${res.sents} câu)</div></div>
              <div><small>Đa dạng từ (TTR)</small><div style="font-weight:700;">${res.ttr}%</div></div>
            </div>
            <div style="margin-bottom:6px;"><b>Cụm từ sáo rỗng 6.5 phát hiện (${res.foundCliches.length}):</b> ${res.foundCliches.length ? `<span style="color:var(--danger);">${res.foundCliches.map(esc).join(", ")}</span>` : `<span style="color:var(--success);">Tuyệt vời! Không dính từ sáo rỗng phổ biến.</span>`}</div>
            <div style="margin-bottom:6px;"><b>Từ vựng C1–C2 đạt chuẩn trong kho (${res.foundC1.length}):</b> ${res.foundC1.length ? res.foundC1.map(esc).join(", ") : "Hãy thử chèn 3–5 collocation từ tab Từ vựng & SRS."}</div>
            <div><b>Hedging &amp; liên kết sắc thái (${res.foundHedge.length}):</b> ${res.foundHedge.length ? res.foundHedge.map(esc).join(", ") : "Chưa thấy từ rào đón học thuật (may, tend to, albeit, whereas...)."}</div>
          </div>
        `;
      });
    }
    const btnSaveE = document.getElementById("btnSaveEssay");
    if (btnSaveE) {
      btnSaveE.addEventListener("click", () => {
        const list = runtime.wMode === "task1" ? DATA.WRITING_TASK1 : DATA.WRITING_TASK2;
        const item = list[runtime.wMode === "task1" ? runtime.wTask1Idx : runtime.wTask2Idx];
        const text = (document.getElementById("wDraftInput") || {}).value.trim() || "";
        if (!text) { showToast("Hãy viết nội dung trước khi lưu."); return; }
        state.savedEssays.push({
          title: item.title,
          date: new Date().toISOString().slice(0, 10),
          words: countWords(text),
          text,
        });
        saveState();
        showToast("Đã lưu bài viết vào lịch sử!");
        render();
      });
    }
    const btnExpDoc = document.getElementById("btnExportEssayDoc");
    if (btnExpDoc) {
      btnExpDoc.addEventListener("click", () => {
        const list = runtime.wMode === "task1" ? DATA.WRITING_TASK1 : DATA.WRITING_TASK2;
        const item = list[runtime.wMode === "task1" ? runtime.wTask1Idx : runtime.wTask2Idx];
        const text = (document.getElementById("wDraftInput") || {}).value || item.band85Sample;
        const docHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="font-family:Calibri,Arial,sans-serif;line-height:1.6;"><h2>${esc(item.title)}</h2><p><i>${esc(item.prompt)}</i></p><hr><div style="white-space:pre-line;">${esc(text)}</div><hr><p><b>Ngân Đỗ - 0902.65.2225</b></p></body></html>`;
        const blob = new Blob(["\ufeff" + docHtml], { type: "application/msword" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `IELTS_Writing_${item.id}.doc`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      });
    }

    // Speaking
    main.querySelectorAll("[data-sp-part]").forEach((b) => {
      b.addEventListener("click", () => { runtime.sPart = b.getAttribute("data-sp-part"); render(); });
    });
    main.querySelectorAll("[data-sp1-idx]").forEach((b) => {
      b.addEventListener("click", () => { runtime.sPart1TopicIdx = Number(b.getAttribute("data-sp1-idx")); render(); });
    });
    const sp2Sel = document.getElementById("sp2Select");
    if (sp2Sel) sp2Sel.addEventListener("change", () => { runtime.sPart2Idx = Number(sp2Sel.value); render(); });
    const sp3Sel = document.getElementById("sp3Select");
    if (sp3Sel) sp3Sel.addEventListener("change", () => { runtime.sPart3Idx = Number(sp3Sel.value); render(); });
    const btnP1m = document.getElementById("btnPrep1Min");
    if (btnP1m) btnP1m.addEventListener("click", () => startCountdown(60, "Chuẩn bị Part 2 (1 phút)"));
    const btnS2m = document.getElementById("btnSpeak2Min");
    if (btnS2m) btnS2m.addEventListener("click", () => startCountdown(120, "Nói Part 2 (2 phút)"));
    const btnRec = document.getElementById("btnToggleRecord");
    if (btnRec) btnRec.addEventListener("click", toggleRecording);
    const btnStopSA = document.getElementById("btnStopSpeakAudio");
    if (btnStopSA) btnStopSA.addEventListener("click", stopSpeech);

    // Vocabulary
    main.querySelectorAll("[data-v-mode]").forEach((b) => {
      b.addEventListener("click", () => {
        runtime.vMode = b.getAttribute("data-v-mode");
        runtime.vCardFlipped = false;
        if (runtime.vMode === "quiz" && !runtime.vQuizOptions.length) prepareQuizQuestion();
        render();
      });
    });
    const vTopic = document.getElementById("vTopicSel");
    if (vTopic) vTopic.addEventListener("change", () => { runtime.vTopic = vTopic.value; runtime.vCardIdx = 0; render(); });
    const vSearch = document.getElementById("vSearchInp");
    if (vSearch) {
      vSearch.addEventListener("input", () => {
        runtime.vSearch = vSearch.value;
        const pos = vSearch.selectionStart;
        render();
        const el = document.getElementById("vSearchInp");
        if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (_e) {} }
      });
    }
    const fcToggle = document.getElementById("flashcardToggle");
    if (fcToggle) fcToggle.addEventListener("click", () => { runtime.vCardFlipped = !runtime.vCardFlipped; fcToggle.classList.toggle("flipped", runtime.vCardFlipped); });
    const btnCS = document.getElementById("btnCardSpeak");
    if (btnCS) {
      btnCS.addEventListener("click", () => {
        const list = getFilteredVocab();
        const card = list[runtime.vCardIdx % Math.max(1, list.length)];
        if (card) speakText(card.upgrade80 + ". " + card.example);
      });
    }
    main.querySelectorAll("[data-srs-rate]").forEach((b) => {
      b.addEventListener("click", () => {
        const id = b.getAttribute("data-srs-id");
        const days = Number(b.getAttribute("data-srs-rate"));
        state.vocabSRS[id] = {
          level: days,
          nextDue: Date.now() + days * 86400000,
          mastered: days >= 30,
        };
        saveState();
        runtime.vCardIdx++;
        runtime.vCardFlipped = false;
        showToast(days >= 30 ? "Đã đánh dấu thuộc hẳn!" : `Đã hẹn ôn lại sau ${days} ngày!`);
        render();
      });
    });
    main.querySelectorAll("[data-vquiz-pick]").forEach((b) => {
      b.addEventListener("click", () => {
        const pick = b.getAttribute("data-vquiz-pick");
        const target = (DATA.VOCAB_ITEMS || [])[runtime.vQuizIdx % DATA.VOCAB_ITEMS.length];
        runtime.vQuizPicked = pick;
        runtime.vQuizTotal++;
        if (pick === target.upgrade80) runtime.vQuizScore++;
        render();
      });
    });
    const btnNextVQ = document.getElementById("btnNextVQuiz");
    if (btnNextVQ) {
      btnNextVQ.addEventListener("click", () => {
        runtime.vQuizIdx++;
        prepareQuizQuestion();
        render();
      });
    }

    // Grammar
    const gSel = document.getElementById("gSelect");
    if (gSel) gSel.addEventListener("change", () => { runtime.gIdx = Number(gSel.value); render(); });
    main.querySelectorAll("[data-gq-key]").forEach((inp) => {
      inp.addEventListener("change", () => {
        state.grammarAnswers[inp.getAttribute("data-gq-key")] = Number(inp.value);
        saveState();
        render();
      });
    });

    // Mock Test
    const btnAddMock = document.getElementById("btnAddMock");
    if (btnAddMock) {
      btnAddMock.addEventListener("click", () => {
        const l = Number(document.getElementById("mock_l").value);
        const r = Number(document.getElementById("mock_r").value);
        const w = Number(document.getElementById("mock_w").value);
        const s = Number(document.getElementById("mock_s").value);
        const note = (document.getElementById("mockNote").value || "").trim();
        state.mockHistory.push({ date: new Date().toISOString().slice(0, 10), l, r, w, s, note });
        state.currentBand = { l, r, w, s };
        saveState();
        showToast("Đã cập nhật kết quả thi thử mới!");
        render();
      });
    }

    // Backup & Copy URL
    main.querySelectorAll("[data-copy-url]").forEach(bindCopyBtn);
    const btnExpJson = document.getElementById("btnExportJson");
    if (btnExpJson) {
      btnExpJson.addEventListener("click", () => {
        const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `IELTS8_Backup_${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      });
    }
    const inpImp = document.getElementById("inpImportJson");
    if (inpImp) {
      inpImp.addEventListener("change", (ev) => {
        const file = ev.target.files && ev.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const obj = JSON.parse(String(reader.result));
            state = Object.assign(deepClone(DEFAULT_STATE), obj);
            saveState();
            applyThemeAndFont();
            showToast("Đã khôi phục tiến độ học tập!");
            render();
          } catch (_e) {
            showToast("File JSON không hợp lệ.");
          }
        };
        reader.readAsText(file, "utf-8");
      });
    }
    const btnResetAll = document.getElementById("btnResetAllData");
    if (btnResetAll) {
      btnResetAll.addEventListener("click", () => {
        if (!window.confirm("Bạn có chắc muốn đặt lại toàn bộ tiến độ về mặc định?")) return;
        state = deepClone(DEFAULT_STATE);
        saveState();
        applyThemeAndFont();
        showToast("Đã đặt lại dữ liệu về mặc định.");
        render();
      });
    }
  }

  function bindCopyBtn(btn) {
    btn.addEventListener("click", async () => {
      const url = btn.getAttribute("data-copy-url");
      try {
        await navigator.clipboard.writeText(url);
        showToast("Đã sao chép đường dẫn!");
      } catch (_e) {
        showToast("Hãy bôi đen và sao chép: " + url);
      }
    });
  }

  /* ================= INIT ================= */
  function init() {
    applyThemeAndFont();

    // Navigation bindings
    document.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.getAttribute("data-tab")));
    });
    document.querySelectorAll("[data-theme-set]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.theme = btn.getAttribute("data-theme-set");
        saveState();
        applyThemeAndFont();
      });
    });
    document.querySelectorAll("[data-font-set]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.font = btn.getAttribute("data-font-set");
        saveState();
        applyThemeAndFont();
      });
    });

    // QR Modal
    const openQr = document.getElementById("btnOpenQrModal");
    if (openQr) openQr.addEventListener("click", openQrModal);
    const closeQr = document.getElementById("btnCloseQrModal");
    if (closeQr) closeQr.addEventListener("click", closeQrModal);
    const modal = document.getElementById("qrModal");
    if (modal) {
      modal.addEventListener("click", (e) => {
        if (e.target === modal) closeQrModal();
        const copyBtn = e.target.closest && e.target.closest("[data-copy-url]");
        if (copyBtn) {
          const url = copyBtn.getAttribute("data-copy-url");
          if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => showToast("Đã sao chép đường dẫn!")).catch(() => showToast(url));
          else showToast(url);
        }
      });
    }

    // PWA Install Prompt
    const btnInst = document.getElementById("btnInstallPwa");
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      runtime.deferredInstallPrompt = e;
      if (btnInst) btnInst.classList.remove("hidden");
    });
    if (btnInst) {
      btnInst.addEventListener("click", async () => {
        if (!runtime.deferredInstallPrompt) return;
        runtime.deferredInstallPrompt.prompt();
        await runtime.deferredInstallPrompt.userChoice;
        runtime.deferredInstallPrompt = null;
        btnInst.classList.add("hidden");
      });
    }

    // Register Service Worker only on HTTP(S) localhost or HTTPS host (never on file:// or standalone)
    if (
      !window.__STANDALONE_MODE__ &&
      "serviceWorker" in navigator &&
      (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")
    ) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }

    // Load voices warm-up
    if ("speechSynthesis" in window) {
      window.speechSynthesis.getVoices();
      window.speechSynthesis.onvoiceschanged = () => window.speechSynthesis.getVoices();
    }

    render();
    loadServerInfo().then(() => {
      if (runtime.tab === "devices") render();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
