(() => {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const TYPE_LABELS = { age: "Biyolojik yaş", heart: "Kalp sağlığı", sleep: "Uyku", recovery: "Toparlanma" };
  const nf = (v, d = 0) => (v == null ? "—" : Number(v).toLocaleString("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const compact = (v) => (v >= 1e6 ? `${nf(v / 1e6, 1)} Mn` : v >= 1e4 ? `${nf(v / 1e3, 1)} bin` : nf(v));
  const fmtDate = (iso) => new Date(iso).toLocaleDateString("tr-TR", { day: "numeric", month: "short", year: "numeric" });
  const rtf = new Intl.RelativeTimeFormat("tr", { numeric: "auto" });
  const relDate = (iso) => {
    const days = Math.round((new Date(iso).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000);
    return days > -7 ? rtf.format(days, "day").replace(/^./, (c) => c.toLocaleUpperCase("tr")) : fmtDate(iso);
  };
  const fmtBytes = (b) => (b > 1e9 ? `${nf(b / 1e9, 1)} GB` : b > 1e6 ? `${nf(b / 1e6, 1)} MB` : `${nf(Math.max(1, b / 1e3))} KB`);
  const fmtH = (h) => { const hh = Math.floor(h); const mm = Math.round((h - hh) * 60); return `${hh} sa ${String(mm).padStart(2, "0")} dk`; };
  const icon = (id) => `<svg aria-hidden="true"><use href="#i-${id}"/></svg>`;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // ---------- API ----------
  async function api(path, { method = "GET", body, headers = {} } = {}) {
    const res = await fetch(path, {
      method,
      headers: { ...(body ? { "Content-Type": "application/json" } : {}), "X-Biyokart": "1", ...headers },
      body: body ? JSON.stringify(body) : undefined,
      credentials: "same-origin",
    });
    if (res.status === 401) { location.replace("/giris"); throw new Error("Oturum sona erdi."); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Bir şeyler ters gitti.");
    return data;
  }

  function toast(msg, type = "ok") {
    const el = document.createElement("div");
    el.className = `toast${type === "error" ? " toast--error" : ""}`;
    el.innerHTML = `${icon(type === "error" ? "alert" : "check")}<span>${esc(msg)}</span>`;
    $("#toasts").append(el);
    setTimeout(() => { el.classList.add("is-out"); setTimeout(() => el.remove(), 300); }, 3200);
  }

  // ---------- Durum ----------
  const state = { user: null, stats: null, cards: [], filter: "all", view: "overview", newIds: new Set() };

  async function load() {
    renderSkeletons();
    try {
      const data = await api("/api/dashboard");
      Object.assign(state, { user: data.user, stats: data.stats, cards: data.cards });
      renderUser();
      renderStats();
      renderGrids();
      renderDevices();
    } catch (err) {
      toast(err.message, "error");
    }
  }

  function renderUser() {
    const u = state.user;
    const initials = u.name.split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toLocaleUpperCase("tr");
    $("#avatar-btn").textContent = initials;
    $("#menu-name").textContent = u.name;
    $("#menu-email").textContent = u.email;
    const hour = new Date().getHours();
    const hello = hour < 6 ? "İyi geceler" : hour < 12 ? "Günaydın" : hour < 18 ? "Merhaba" : "İyi akşamlar";
    $("#greeting").innerHTML = `${hello}, <em>${esc(u.name)}</em>`;
  }

  function setStat(key, value, meta) {
    const el = $(`[data-stat="${key}"]`);
    $(".stat__value", el).innerHTML = value;
    $(".stat__meta", el).innerHTML = meta;
  }

  function renderStats(bump = false) {
    const s = state.stats;
    if (s.bioAge) {
      const d = Math.round(s.bioAge.delta);
      setStat("bioAge", `${nf(Math.round(s.bioAge.value))}<small>yaş</small>`,
        d === 0 ? "Takvim yaşınla aynı" : `<span class="${d < 0 ? "up" : "down"}">${d < 0 ? "▼" : "▲"} ${Math.abs(d)} yıl</span> takvim yaşına göre`);
    } else setStat("bioAge", "—", "İlk kartınla hesaplanır");
    if (s.rhr) {
      const c = s.rhr.change;
      setStat("rhr", `${nf(s.rhr.value)}<small>bpm</small>`,
        c == null || c === 0 ? "Son 30 günün ortalaması" : `<span class="${c < 0 ? "up" : "down"}">${c < 0 ? "▼" : "▲"} ${nf(Math.abs(c))} bpm</span> önceki karta göre`);
    } else setStat("rhr", "—", "Henüz veri yok");
    setStat("cards", nf(s.cards.total), s.cards.thisMonth ? `<span class="up">+${s.cards.thisMonth}</span> bu ay` : "Bu ay henüz yok");
    setStat("records", s.records ? compact(s.records) : "0", s.records ? `${nf(s.records)} sağlık kaydı` : "Veri yükleyince sayılır");
    if (bump) $$(".stat").forEach((el) => { el.classList.remove("is-bump"); void el.offsetWidth; el.classList.add("is-bump"); });
  }

  function renderSkeletons() {
    const sk = '<div class="skeleton" style="aspect-ratio:4/5.9"></div>'.repeat(4);
    $("#recent-grid").innerHTML = sk;
    $("#all-grid").innerHTML = sk;
  }

  const addCardHtml = () => `<button class="add-card" type="button" data-open-tool>
      <span class="add-card__plus">${icon("plus")}</span>
      <span>Yeni kart ekle<small>Dosya, örnek veri ya da elle giriş</small></span>
    </button>`;

  function cardHtml(c) {
    return `<button class="work${state.newIds.has(c.id) ? " is-new" : ""}" type="button" data-card="${esc(c.id)}">
      <div class="work__thumb"><img src="/api/cards/${encodeURIComponent(c.id)}/svg" alt="${esc(c.title)} kartı" loading="lazy" width="600" height="750"></div>
      <div class="work__body">
        <div class="work__title">${esc(c.title)}</div>
        <div class="work__meta"><span class="tag tag--${esc(c.type)}">${esc(TYPE_LABELS[c.type] || c.typeLabel)}</span><time datetime="${esc(c.createdAt)}">${esc(relDate(c.createdAt))}</time></div>
      </div>
    </button>`;
  }

  function renderGrids() {
    const recent = state.cards.slice(0, 7);
    $("#recent-grid").innerHTML = recent.map(cardHtml).join("") + addCardHtml();
    const filtered = state.filter === "all" ? state.cards : state.cards.filter((c) => c.type === state.filter);
    $("#all-grid").innerHTML = filtered.length
      ? filtered.map(cardHtml).join("") + addCardHtml()
      : `<div class="empty"><h3>Bu türde kart yok</h3><p>Yeni bir kart üreterek başla.</p></div>${addCardHtml()}`;
    $("#cards-count").textContent = state.cards.length ? `${state.cards.length} kart, en yeniden eskiye.` : "Henüz kart yok — ilkini üret.";
  }

  function renderDevices() {
    const bySource = new Map();
    for (const c of state.cards) {
      const s = bySource.get(c.source) || { count: 0, last: c.createdAt, records: 0 };
      s.count += 1;
      s.records += c.records || 0;
      if (c.createdAt > s.last) s.last = c.createdAt;
      bySource.set(c.source, s);
    }
    const rows = [...bySource.entries()].map(([name, s]) => `<div class="device">
        <span class="device__icon">${icon(/iphone|telefon/i.test(name) ? "phone" : "watch")}</span>
        <div><strong>${esc(name)}</strong><br><small>${s.count} kart · ${nf(s.records)} kayıt · son kullanım ${esc(relDate(s.last).toLocaleLowerCase("tr"))}</small></div>
        <span class="status">Veri alındı</span>
      </div>`);
    $("#devices").innerHTML = rows.length ? rows.join("") : `<div class="device"><span class="device__icon">${icon("watch")}</span><div><strong>Henüz bir kaynak yok</strong><br><small>İlk dosyanı yüklediğinde saatin burada görünür.</small></div><span class="status status--off">Bekliyor</span></div>`;
  }

  // ---------- Sekmeler ----------
  const VIEWS = ["overview", "cards", "devices"];
  const HASH = { overview: "", cards: "#kartlar", devices: "#cihazlar" };
  function showView(view, { push = true } = {}) {
    state.view = view;
    VIEWS.forEach((v) => { $(`#view-${v}`).hidden = v !== view; });
    $$("[data-view]").forEach((b) => {
      const on = b.dataset.view === view;
      b.setAttribute("aria-selected", String(on));
      if (b.classList.contains("tab")) b.tabIndex = on ? 0 : -1;
    });
    if (push) history.replaceState(null, "", `/panel${HASH[view]}`);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  $$("[data-view]").forEach((b) => b.addEventListener("click", () => showView(b.dataset.view)));
  $(".tabs").addEventListener("keydown", (e) => {
    const dir = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!dir) return;
    const i = VIEWS.indexOf(state.view);
    const next = VIEWS[(i + dir + VIEWS.length) % VIEWS.length];
    showView(next);
    $(`#tab-${next}`).focus();
  });
  document.addEventListener("click", (e) => {
    const go = e.target.closest("[data-goto]");
    if (go) showView(go.dataset.goto);
  });
  $("#filters").addEventListener("click", (e) => {
    const chip = e.target.closest("[data-filter]");
    if (!chip) return;
    state.filter = chip.dataset.filter;
    $$("#filters .chip").forEach((c) => c.setAttribute("aria-pressed", String(c === chip)));
    renderGrids();
  });

  // ---------- Kullanıcı menüsü ----------
  const avatarBtn = $("#avatar-btn");
  const menu = $("#user-menu");
  const setMenu = (open) => { menu.hidden = !open; avatarBtn.setAttribute("aria-expanded", String(open)); if (open) $("a,button", menu).focus(); };
  avatarBtn.addEventListener("click", () => setMenu(menu.hidden));
  document.addEventListener("click", (e) => { if (!menu.hidden && !e.target.closest(".user-menu")) setMenu(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !menu.hidden) { setMenu(false); avatarBtn.focus(); } });
  $("#logout-btn").addEventListener("click", async () => {
    try { await api("/api/logout", { method: "POST" }); } finally { location.replace("/giris"); }
  });

  // PWA kurulumu
  let installEvent = null;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvent = e; $("#install-btn").hidden = false; });
  $("#install-btn").addEventListener("click", async () => {
    setMenu(false);
    if (!installEvent) return;
    installEvent.prompt();
    await installEvent.userChoice;
    installEvent = null;
    $("#install-btn").hidden = true;
  });
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

  // ---------- Kart detayı ----------
  const detail = $("#detail");
  let detailCard = null;

  function kvHtml(c) {
    const m = c.metrics || {};
    const rows = [
      ["Biyolojik yaş", m.bioAge != null ? `${nf(Math.round(m.bioAge))} <small>yaş</small>` : null],
      ["Dinlenik nabız", m.rhr != null ? `${nf(m.rhr)} <small>bpm</small>` : null],
      ["HRV", m.hrv != null ? `${nf(m.hrv)} <small>ms</small>` : null],
      ["VO₂ maks", m.vo2 != null ? `${nf(m.vo2, 1)}` : null],
      ["Uyku", m.sleepH != null ? fmtH(m.sleepH) : null],
      ["Toparlanma", m.recovery != null ? `%${m.recovery}` : null],
    ].filter((r) => r[1] != null).slice(0, 4);
    return rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");
  }

  function openDetail(id) {
    const c = state.cards.find((x) => x.id === id);
    if (!c) return;
    detailCard = c;
    $("#detail-title").textContent = TYPE_LABELS[c.type];
    $("#detail-img").src = `/api/cards/${encodeURIComponent(c.id)}/svg`;
    $("#detail-img").alt = `${c.title} kartı`;
    $("#detail-tag").className = `tag tag--${c.type}`;
    $("#detail-tag").textContent = TYPE_LABELS[c.type];
    $("#detail-heading").textContent = c.title;
    const p = c.period;
    $("#detail-meta").textContent = `${fmtDate(c.createdAt)} · ${c.source}${p ? ` · ${p.days > 1 ? `${p.days} günlük veri` : "tek günlük ölçüm"}` : ""}`;
    $("#detail-kv").innerHTML = kvHtml(c);
    $("#detail-download").href = `/api/cards/${encodeURIComponent(c.id)}/svg?indir=1`;
    $("#detail-share").hidden = !(navigator.canShare && navigator.share);
    detail.showModal();
  }

  $("#detail-share").addEventListener("click", async () => {
    try {
      const svg = await (await fetch(`/api/cards/${encodeURIComponent(detailCard.id)}/svg`)).blob();
      const file = new File([svg], `biyokart-${detailCard.type}.svg`, { type: "image/svg+xml" });
      if (navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: detailCard.title });
      else await navigator.share({ title: detailCard.title, text: `${detailCard.title} · Biyokart` });
    } catch (err) { if (err.name !== "AbortError") toast("Paylaşılamadı.", "error"); }
  });

  $("#detail-delete").addEventListener("click", async () => {
    if (!confirm("Bu kartı silmek istediğine emin misin? Bu işlem geri alınamaz.")) return;
    try {
      const { stats } = await api(`/api/cards/${encodeURIComponent(detailCard.id)}`, { method: "DELETE" });
      state.cards = state.cards.filter((c) => c.id !== detailCard.id);
      state.stats = stats;
      detail.close();
      renderStats(true);
      renderGrids();
      renderDevices();
      toast("Kart silindi.");
    } catch (err) { toast(err.message, "error"); }
  });

  document.addEventListener("click", (e) => {
    const card = e.target.closest("[data-card]");
    if (card) openDetail(card.dataset.card);
    if (e.target.closest("[data-open-tool]")) openTool();
    const close = e.target.closest("[data-close]");
    if (close) close.closest("dialog").close();
  });
  // Dışına tıklayınca kapat
  [detail].forEach((d) => d.addEventListener("click", (e) => { if (e.target === d) d.close(); }));

  // ==========================================================================
  // ÜRETİM ARACI
  // ==========================================================================
  const tool = $("#tool");
  const T = {
    step: "input",
    source: "file",
    file: null,
    type: "age",
    theme: "auto",
    sex: "",
    job: null,           // son tamamlanan iş
    inputDirty: true,     // girdi değişti mi (yeniden yükleme gerekir mi)
    polling: null,
    clock: null,
    startedAt: 0,
    xhr: null,
    savedCardId: null,
    blobUrl: null,
  };

  const btnBack = $("#btn-back");
  const btnNext = $("#btn-next");
  const btnRegen = $("#btn-regen");
  const savedNote = $("#saved-note");
  const STEP_ORDER = ["input", "options", "generating", "result"];

  function setStep(step) {
    T.step = step;
    tool.dataset.step = step;
    $$("[data-pane]", tool).forEach((p) => { p.hidden = p.dataset.pane !== step; });
    const idx = STEP_ORDER.indexOf(step === "error" ? "generating" : step);
    $$("#steps-ind li").forEach((li, i) => {
      li.classList.toggle("is-current", i === idx);
      li.classList.toggle("is-done", i < idx);
    });
    $(".sheet__body", tool).scrollTop = 0;
    updateFoot();
  }

  function updateFoot() {
    const s = T.step;
    btnBack.hidden = false;
    btnRegen.hidden = s !== "result";
    savedNote.hidden = !(s === "result" && T.savedCardId);
    btnNext.hidden = s === "generating";
    btnNext.disabled = false;
    if (s === "input") {
      btnBack.textContent = "Vazgeç";
      btnNext.innerHTML = "Devam et";
      btnNext.disabled = !inputValid();
    } else if (s === "options") {
      btnBack.textContent = "Geri";
      btnNext.innerHTML = "Kartı üret";
    } else if (s === "generating") {
      btnBack.textContent = "İptal";
    } else if (s === "result") {
      btnBack.textContent = "Seçenekleri değiştir";
      btnNext.innerHTML = T.savedCardId ? "Panele dön" : `${icon("check")}Kaydet`;
    } else if (s === "error") {
      btnBack.textContent = "Geri";
      btnNext.innerHTML = "Tekrar dene";
    }
  }

  // Türkçe ondalık virgülü de kabul et ("6,9")
  const parseNum = (s) => { const v = s.trim().replace(",", "."); return v === "" ? null : Number(v); };
  const fieldOk = (i) => {
    const v = parseNum(i.value);
    return v == null || (Number.isFinite(v) && v >= Number(i.dataset.min) && v <= Number(i.dataset.max));
  };

  function manualValues() {
    const out = {};
    $$("#manual-form input").forEach((i) => {
      const v = parseNum(i.value);
      if (v != null && fieldOk(i)) out[i.name] = v;
    });
    return out;
  }

  function inputValid() {
    if (T.source === "file") return Boolean(T.file);
    if (T.source === "manual") {
      const inputs = $$("#manual-form input");
      inputs.forEach((i) => i.setAttribute("aria-invalid", String(!fieldOk(i))));
      return Object.keys(manualValues()).length > 0 && inputs.every(fieldOk);
    }
    return true;
  }

  function openTool() {
    if (tool.open) return;
    resetTool();
    tool.showModal();
  }

  function resetTool() {
    stopPolling();
    T.job = null;
    T.inputDirty = true;
    T.profileDirty = false;
    T.savedCardId = null;
    // Her açılışta temiz bir akış: varsayılan kaynak ve seçenekler
    $('.source-tab[data-source="file"]').click();
    setFile(null);
    $("#manual-form").reset();
    $('[data-type="age"]').click();
    $('[data-theme="auto"]').click();
    $('[data-sex=""]').click();
    $("#opt-age").value = "";
    setStep("input");
  }

  function isBusy() { return T.step === "generating"; }

  tool.addEventListener("cancel", (e) => {
    if (isBusy() && !confirm("Üretim sürüyor. Kapatırsan sonucu göremezsin. Kapatılsın mı?")) e.preventDefault();
  });
  tool.addEventListener("close", () => {
    stopPolling();
    if (T.xhr) { T.xhr.abort(); T.xhr = null; }
    if (location.hash === "#yeni") history.replaceState(null, "", `/panel${HASH[state.view]}`);
  });
  $("[data-close]", tool).addEventListener("click", (e) => {
    if (isBusy() && !confirm("Üretim sürüyor. Kapatırsan sonucu göremezsin. Kapatılsın mı?")) e.stopImmediatePropagation();
  }, true);

  // Kaynak seçimi
  $$(".source-tab").forEach((tab) => tab.addEventListener("click", () => {
    T.source = tab.dataset.source;
    T.inputDirty = true;
    $$(".source-tab").forEach((t) => t.setAttribute("aria-checked", String(t === tab)));
    $$("[data-source-panel]").forEach((p) => { p.hidden = p.dataset.sourcePanel !== T.source; });
    updateFoot();
  }));
  radioKeys($(".source-tabs"), ".source-tab");

  // Dosya
  const fileInput = $("#file-input");
  const dropzone = $("#dropzone");
  function setFile(f) {
    if (f && f.size > 1024 ** 3) { toast("Dosya 1 GB sınırını aşıyor.", "error"); return; }
    if (f && !/\.(xml|csv|json|txt)$/i.test(f.name)) { toast("Desteklenen biçimler: .xml, .csv, .json", "error"); return; }
    T.file = f || null;
    T.inputDirty = true;
    dropzone.hidden = Boolean(f);
    $("#file-pill").hidden = !f;
    if (f) {
      $("#file-name").textContent = f.name;
      $("#file-size").textContent = `${fmtBytes(f.size)} · ${/\.xml$/i.test(f.name) ? "Apple Sağlık dışa aktarımı" : /\.json$/i.test(f.name) ? "JSON" : "CSV"}`;
    } else fileInput.value = "";
    updateFoot();
  }
  fileInput.addEventListener("change", () => setFile(fileInput.files[0]));
  $("#file-clear").addEventListener("click", () => setFile(null));
  ["dragenter", "dragover"].forEach((ev) => dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.add("is-over"); }));
  ["dragleave", "drop"].forEach((ev) => dropzone.addEventListener(ev, () => dropzone.classList.remove("is-over")));
  dropzone.addEventListener("drop", (e) => { e.preventDefault(); if (e.dataTransfer.files[0]) setFile(e.dataTransfer.files[0]); });
  $("#manual-form").addEventListener("input", () => { T.inputDirty = true; updateFoot(); });
  $("#manual-form").addEventListener("submit", (e) => e.preventDefault());

  // Seçenekler
  function bindRadios(container, attr, onPick) {
    $$(`[${attr}]`, container).forEach((b) => b.addEventListener("click", () => {
      $$(`[${attr}]`, container).forEach((x) => x.setAttribute("aria-checked", String(x === b)));
      onPick(b.getAttribute(attr));
    }));
    radioKeys(container, `[${attr}]`);
  }
  function radioKeys(container, sel) {
    container.addEventListener("keydown", (e) => {
      const dir = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!dir) return;
      const items = $$(sel, container);
      const i = items.indexOf(document.activeElement);
      if (i === -1) return;
      e.preventDefault();
      const next = items[(i + dir + items.length) % items.length];
      next.focus();
      next.click();
    });
  }
  bindRadios($("#type-grid"), "data-type", (v) => { T.type = v; });
  bindRadios($("#swatches"), "data-theme", (v) => { T.theme = v; });
  bindRadios($("#sex-seg"), "data-sex", (v) => { T.sex = v; T.profileDirty = true; });
  $("#opt-age").addEventListener("input", () => { T.profileDirty = true; });

  // Alt butonlar
  btnBack.addEventListener("click", () => {
    if (T.step === "input") tool.close();
    else if (T.step === "options") setStep("input");
    else if (T.step === "generating") {
      if (confirm("Üretimi iptal etmek istiyor musun?")) { stopPolling(); if (T.xhr) T.xhr.abort(); setStep("options"); }
    } else if (T.step === "result") setStep("options");
    else if (T.step === "error") setStep(T.job ? "result" : "options");
  });

  btnNext.addEventListener("click", () => {
    if (T.step === "input") { if (inputValid()) setStep("options"); }
    else if (T.step === "options") generate();
    else if (T.step === "result") { if (T.savedCardId) tool.close(); else save(); }
    else if (T.step === "error") generate();
  });

  btnRegen.addEventListener("click", () => regenerate());

  function optionsQuery() {
    const q = new URLSearchParams({ type: T.type, theme: T.theme });
    const age = $("#opt-age").value.trim();
    if (age) q.set("age", age);
    if (T.sex) q.set("sex", T.sex);
    return q;
  }

  function validateOptions() {
    const ageEl = $("#opt-age");
    if (ageEl.value && !ageEl.checkValidity()) {
      ageEl.setAttribute("aria-invalid", "true");
      ageEl.focus();
      toast("Yaş 18 ile 95 arasında olmalı.", "error");
      return false;
    }
    ageEl.removeAttribute("aria-invalid");
    return true;
  }

  // Üretim ekranı
  function showGenerating({ uploading = false, regen = false } = {}) {
    T.savedCardId = null;
    setStep("generating");
    T.startedAt = Date.now();
    $("#gen-title").textContent = regen ? "Kart yeniden üretiliyor" : "Kartın üretiliyor";
    $("#gen-lead").textContent = regen
      ? "Aynı verinle yeni bir tasarım hazırlanıyor. Bu birkaç saniye sürecek."
      : "Verin sunucuda işleniyor. Bu işlem genellikle 20–40 saniye sürer; pencereyi kapatma.";
    setRing(0);
    $("#gen-pct").textContent = "0%";
    $("#gen-sub").textContent = uploading ? "Yükleniyor" : "Başlatılıyor";
    $("#gen-eta").textContent = "—";
    $("#upload-bar").hidden = !uploading;
    $("#upload-bar span").style.width = "0%";
    renderStages(uploading
      ? [{ label: "Dosya sunucuya yükleniyor", state: "active" }, { label: "Kayıtlar ayrıştırılıyor ve doğrulanıyor", state: "pending" }]
      : [{ label: "Veri sunucuya gönderiliyor", state: "active" }]);
    clearInterval(T.clock);
    T.clock = setInterval(() => {
      const s = Math.floor((Date.now() - T.startedAt) / 1000);
      $("#gen-elapsed").textContent = s < 60 ? `${s} sn` : `${Math.floor(s / 60)} dk ${s % 60} sn`;
    }, 250);
  }

  function setRing(pct) {
    const c = 477.5;
    $("#gen-ring").style.strokeDashoffset = String(c - (c * pct) / 100);
  }

  function renderStages(stages) {
    $("#gen-list").innerHTML = stages.map((s) => `<li data-state="${s.state}"><span class="dot">${s.state === "done" ? icon("check") : ""}</span>${esc(s.label)}</li>`).join("");
  }

  function applyJobView(v) {
    renderStages(v.stages);
    setRing(v.progress);
    $("#gen-pct").textContent = `${v.progress}%`;
    const activeIdx = v.stages.findIndex((s) => s.state === "active");
    $("#gen-sub").textContent = activeIdx === -1 ? "Tamamlanıyor" : `Aşama ${activeIdx + 1} / ${v.stages.length}`;
    $("#gen-eta").textContent = v.etaMs > 0 ? `~${Math.ceil(v.etaMs / 1000)} sn` : "birazdan";
  }

  function stopPolling() {
    clearTimeout(T.polling);
    clearInterval(T.clock);
    T.polling = null;
  }

  function poll(jobId) {
    stopPolling();
    T.clock = setInterval(() => {
      const s = Math.floor((Date.now() - T.startedAt) / 1000);
      $("#gen-elapsed").textContent = s < 60 ? `${s} sn` : `${Math.floor(s / 60)} dk ${s % 60} sn`;
    }, 250);
    const tick = async () => {
      try {
        const v = await api(`/api/jobs/${encodeURIComponent(jobId)}`);
        if (T.step !== "generating") return;
        applyJobView(v);
        if (v.status === "done") { stopPolling(); setTimeout(() => showResult(v), 500); return; }
        if (v.status === "error") { stopPolling(); showError(v.error); return; }
      } catch (err) {
        if (T.step !== "generating") return;
        stopPolling();
        showError(err.message);
        return;
      }
      T.polling = setTimeout(tick, 800);
    };
    T.polling = setTimeout(tick, 400);
  }

  function showError(msg) {
    clearInterval(T.clock);
    $("#error-msg").textContent = msg || "Bilinmeyen bir hata oluştu.";
    setStep("error");
  }

  function uploadFile(file, q) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      T.xhr = xhr;
      q.set("filename", file.name);
      xhr.open("POST", `/api/jobs?${q}`);
      xhr.setRequestHeader("Content-Type", "application/octet-stream");
      xhr.setRequestHeader("X-Biyokart", "1");
      xhr.upload.addEventListener("progress", (e) => {
        if (!e.lengthComputable) return;
        const p = Math.round((e.loaded / e.total) * 100);
        $("#upload-bar span").style.width = `${p}%`;
        $("#gen-sub").textContent = `Yükleniyor %${p}`;
        if (p === 100) {
          $("#gen-sub").textContent = "Ayrıştırılıyor";
          renderStages([{ label: "Dosya sunucuya yükleniyor", state: "done" }, { label: "Kayıtlar ayrıştırılıyor ve doğrulanıyor", state: "active" }]);
        }
      });
      xhr.addEventListener("load", () => {
        T.xhr = null;
        let data = {};
        try { data = JSON.parse(xhr.responseText); } catch { /* boş yanıt */ }
        if (xhr.status === 401) { location.replace("/giris"); return; }
        if (xhr.status >= 400) reject(new Error(data.error || "Dosya yüklenemedi."));
        else resolve(data);
      });
      xhr.addEventListener("error", () => { T.xhr = null; reject(new Error("Bağlantı koptu. Dosya yüklenemedi.")); });
      xhr.addEventListener("abort", () => { T.xhr = null; reject(new Error("İptal edildi.")); });
      xhr.send(file);
    });
  }

  async function generate() {
    if (!validateOptions()) return;
    // Veri aynıysa yeniden yüklemeden yeni seçeneklerle üret
    if (T.job && !T.inputDirty) return regenerate({ withOptions: true });
    const q = optionsQuery();
    showGenerating({ uploading: T.source === "file" });
    try {
      let v;
      if (T.source === "file") v = await uploadFile(T.file, q);
      else v = await api(`/api/jobs?${q}`, { method: "POST", body: T.source === "sample" ? { sample: true } : { manual: manualValues() } });
      T.inputDirty = false;
      T.profileDirty = false;
      $("#upload-bar").hidden = true;
      applyJobView(v);
      poll(v.id);
    } catch (err) {
      if (err.message !== "İptal edildi.") showError(err.message);
    }
  }

  async function regenerate({ withOptions = false } = {}) {
    if (!T.job) return;
    const body = { type: T.type, theme: T.theme };
    if (T.profileDirty) {
      body.age = $("#opt-age").value.trim() || null;
      body.sex = T.sex || null;
    }
    showGenerating({ regen: !withOptions || T.type === T.job.result.type });
    try {
      const v = await api(`/api/jobs/${encodeURIComponent(T.job.id)}/regenerate`, { method: "POST", body });
      T.profileDirty = false;
      applyJobView(v);
      poll(v.id);
    } catch (err) {
      showError(err.message);
    }
  }

  // Sonuç
  const compare = $("#result-compare");
  const range = $(".compare__range", compare);
  const setPos = (v) => compare.style.setProperty("--pos", `${v}%`);
  range.addEventListener("input", () => setPos(range.value));

  function showResult(v) {
    T.job = v;
    T.savedCardId = v.savedCardId;
    const r = v.result;
    const a = r.analysis;
    if (T.blobUrl) URL.revokeObjectURL(T.blobUrl);
    T.blobUrl = URL.createObjectURL(new Blob([r.svg], { type: "image/svg+xml" }));
    $("#result-img").src = T.blobUrl;
    $("#result-img").alt = `${r.title} kartı`;
    const header = r.format === "manual" ? "// elle girilen ölçümler" : `// ${r.filename} · ${fmtBytes(r.bytes)} · ${nf(a.records)} kayıt`;
    $("#result-raw").textContent = `${header}\n\n${r.preview}`;
    $("#result-tag").className = `tag tag--${r.type}`;
    $("#result-tag").textContent = r.typeLabel;
    $("#result-title").textContent = r.title;
    const p = a.period;
    $("#result-source").textContent = `${a.source} · ${p.days > 1 ? `${fmtDate(p.from)} – ${fmtDate(p.to)} (${p.days} gün)` : "tek günlük ölçüm"} · ${a.profile.sexLabel}, ${a.profile.age} yaş`;
    const m = a.metrics;
    $("#result-kv").innerHTML = [
      ["Biyolojik yaş", `${nf(Math.round(a.bioAge.value))} <small>(${a.bioAge.delta > 0 ? "+" : ""}${nf(Math.round(a.bioAge.delta))})</small>`],
      ["Dinlenik nabız", m.rhr != null ? `${nf(m.rhr)} <small>bpm</small>` : "—"],
      ["HRV", m.hrv != null ? `${nf(m.hrv)} <small>ms</small>` : "—"],
      [a.recovery ? "Toparlanma" : "VO₂ maks", a.recovery ? `%${a.recovery.score}` : nf(m.vo2, 1)],
    ].map(([k, val]) => `<div><dt>${k}</dt><dd>${val}</dd></div>`).join("");
    $("#result-insights").innerHTML = a.insights.map((t) => `<li>${esc(t)}</li>`).join("");
    range.value = 18;
    setPos(18);
    setStep("result");
  }

  async function save() {
    btnNext.disabled = true;
    btnNext.innerHTML = '<span class="spinner" aria-hidden="true"></span> Kaydediliyor';
    try {
      const { card, stats } = await api(`/api/jobs/${encodeURIComponent(T.job.id)}/save`, { method: "POST" });
      T.savedCardId = card.id;
      if (!state.cards.some((c) => c.id === card.id)) state.cards.unshift(card);
      state.stats = stats;
      state.newIds.add(card.id);
      renderStats(true);
      renderGrids();
      renderDevices();
      toast("Kart panele eklendi.");
      updateFoot();
    } catch (err) {
      toast(err.message, "error");
      updateFoot();
    }
  }

  // ---------- Başlat ----------
  const initial = { "#kartlar": "cards", "#cihazlar": "devices" }[location.hash] || "overview";
  showView(initial, { push: false });
  load().then(() => { if (location.hash === "#yeni") openTool(); });
})();
