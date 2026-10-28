(() => {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const TYPE_LABELS = { age: "Biyolojik yaş", heart: "Kalp sağlığı", sleep: "Uyku", recovery: "Toparlanma" };
  const nf = (v, d = 0) => (v == null ? "—" : Number(v).toLocaleString(I18N.locale, { minimumFractionDigits: d, maximumFractionDigits: d }));
  const compact = (v) => (v >= 1e6 ? `${nf(v / 1e6, 1)} Mn` : v >= 1e4 ? `${nf(v / 1e3, 1)} bin` : nf(v));
  const fmtDate = (iso) => new Date(iso).toLocaleDateString(I18N.locale, { day: "numeric", month: "short", year: "numeric" });
  const rtf = new Intl.RelativeTimeFormat(I18N.locale, { numeric: "auto" });
  const relDate = (iso) => {
    const days = Math.round((new Date(iso).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000);
    return days > -7 ? rtf.format(days, "day").replace(/^./, (c) => c.toLocaleUpperCase(I18N.locale)) : fmtDate(iso);
  };
  const fmtBytes = (b) => (b > 1e9 ? `${nf(b / 1e9, 1)} GB` : b > 1e6 ? `${nf(b / 1e6, 1)} MB` : `${nf(Math.max(1, b / 1e3))} KB`);
  const fmtH = (h) => { const hh = Math.floor(h); const mm = Math.round((h - hh) * 60); return `${hh} sa ${String(mm).padStart(2, "0")} dk`; };
  const icon = (id) => `<svg aria-hidden="true"><use href="#i-${id}"/></svg>`;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // ---------- API ----------
  async function api(path, { method = "GET", body, headers = {} } = {}) {
    const res = await fetch(path, {
      method,
      headers: { ...(body ? { "Content-Type": "application/json" } : {}), "X-Biyokart": "1", ...I18N.headers(), ...headers },
      body: body ? JSON.stringify(body) : undefined,
      credentials: "same-origin",
    });
    if (res.status === 401) { location.replace("/giris"); throw new Error("Oturum sona erdi."); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || "Bir şeyler ters gitti."), { status: res.status });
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
  const state = { user: null, stats: null, cards: [], health: null, filter: "all", view: "overview", newIds: new Set() };

  async function load() {
    renderSkeletons();
    try {
      const [data, health] = await Promise.all([api("/api/dashboard"), api("/api/health")]);
      Object.assign(state, { user: data.user, stats: data.stats, cards: data.cards, health });
      renderUser();
      document.dispatchEvent(new CustomEvent("bk:user", { detail: data.user }));
      renderStats();
      renderGrids();
      renderHealth();
    } catch (err) {
      toast(err.message, "error");
    }
  }

  async function refreshHealth() {
    try { state.health = await api("/api/health"); renderHealth(); } catch { /* sessizce geç */ }
  }

  function renderUser() {
    const u = state.user;
    $("#claim").hidden = !u.anonymous;
    const initials = u.name.split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toLocaleUpperCase(I18N.locale);
    $("#avatar-btn").textContent = initials;
    $("#menu-name").textContent = u.name;
    $("#menu-email").textContent = u.email || "E-posta eklenmedi";
    const hour = new Date().getHours();
    const hello = hour < 6 ? "İyi geceler" : hour < 12 ? "Günaydın" : hour < 18 ? "Merhaba" : "İyi akşamlar";
    $("#greeting").innerHTML = `${esc(I18N.t(hello))}, <em>${esc(u.name)}</em>`;
  }

  function setStat(key, value, meta) {
    const el = $(`[data-stat="${key}"]`);
    $(".stat__value", el).innerHTML = value;
    $(".stat__meta", el).innerHTML = meta;
  }

  function renderStats(bump = false) {
    const s = state.stats;
    if (!s) return;
    // Canlı özet (care.js) geldiyse biyolojik yaş kartlardan değil hesaptaki güncel veriden gösterilir
    const bio = state.summary && !state.summary.empty ? state.summary.bioAge : s.bioAge;
    if (bio) {
      const d = Math.round(bio.delta);
      setStat("bioAge", `${nf(bio.value, Number.isInteger(bio.value) ? 0 : 1)}<small>yaş</small>`,
        `${d === 0 ? "Takvim yaşınla aynı" : `<span class="${d < 0 ? "up" : "down"}">${d < 0 ? "▼" : "▲"} ${Math.abs(d)} yıl</span> takvim yaşına göre`}${bio.method ? ` · ${bio.method === "phenoage" ? "kan (PhenoAge)" : "saat verisi"}` : ""}`);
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
      <div class="work__thumb"><img src="/api/cards/${encodeURIComponent(c.id)}/svg" alt="${esc(I18N.t("{name} kartı", { name: c.title }))}" loading="lazy" width="600" height="750"></div>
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

  // ---------- Sağlık verisi ve cihazlar ----------
  const COVER_DAYS = 182;
  const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const relTime = (iso) => {
    const mins = Math.round((Date.now() - new Date(iso)) / 60000);
    if (mins < 1) return I18N.t("az önce");
    if (mins < 60) return I18N.t("{n} dk önce", { n: mins });
    if (mins < 60 * 24) return I18N.t("{n} sa önce", { n: Math.round(mins / 60) });
    return relDate(iso).toLocaleLowerCase(I18N.locale);
  };

  function coverageHtml(h) {
    const have = new Set(h.dates);
    const manual = new Set(h.manual.map((m) => m.date));
    const end = new Date();
    const start = new Date(end);
    start.setDate(start.getDate() - (COVER_DAYS - 1));
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7)); // pazartesiye hizala
    const cells = [];
    const months = [];
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const k = dayKey(d);
      cells.push(`<i class="${manual.has(k) ? "manual" : have.has(k) ? "on" : ""}" title="${k}"></i>`);
      if (d.getDate() === 1) months.push(d.toLocaleDateString(I18N.locale, { month: "short" }));
    }
    return { grid: cells.join(""), axis: months.map((m) => `<span>${esc(m)}</span>`).join("") };
  }

  function lastSync(h) {
    return h.connections.map((c) => c.lastSyncAt).filter(Boolean).sort().pop() || null;
  }

  function renderHealth() {
    const h = state.health;
    if (!h) return;
    // Özet
    $("#ds-days").textContent = nf(h.totalDays);
    $("#ds-records").textContent = h.records ? compact(h.records) : "0";
    $("#ds-range").textContent = h.from ? `${fmtDate(h.from)} – ${fmtDate(h.to)}` : "—";
    const cov = coverageHtml(h);
    $("#coverage").innerHTML = cov.grid;
    $("#coverage-axis").innerHTML = cov.axis;
    $("#ds-note").textContent = "Son 6 ay · her kare bir gün · turuncu: cihaz ya da dosya, yeşil: manuel ölçüm";

    // Bağlantılar ve içe aktarılan dosyalar
    const rows = h.connections.map((c) => {
      const src = h.sources.find((x) => x.key === `device:${c.id}`);
      const status = c.permissions && !c.permissions.length ? '<span class="status status--wait">İzin geri alındı</span>'
        : c.lastSyncAt ? `<span class="status">Eşitlendi ${esc(relTime(c.lastSyncAt))}</span>` : '<span class="status status--wait">İlk eşitleme bekleniyor</span>';
      return `<div class="device">
        <span class="device__icon">${icon(c.kind === "ios" ? "watch" : "phone")}</span>
        <div><strong>${esc([c.deviceName, c.lastSource && c.lastSource !== c.deviceName ? c.lastSource : null].filter(Boolean).join(" · ") || c.label)}</strong><br>
          <small>${src ? `${nf(src.days)} gün · ${nf(c.records)} kayıt · ${esc(fmtDate(src.from))} – ${esc(fmtDate(src.to))}` : `${esc(c.label)} · ${esc(fmtDate(c.createdAt))} tarihinde bağlandı`}</small>
          ${c.permissions ? `<div class="perm-chips">${c.permissions.length ? c.permissions.map((k) => `<span>${esc(PERMISSION_LABELS[k] || k)}</span>`).join("") : '<span class="perm-chips__off">Sağlık izni verilmemiş</span>'}</div>` : ""}</div>
        <div class="device__actions">${status}<button class="icon-btn" type="button" data-remove-connection="${esc(c.id)}" aria-label="Bağlantıyı kaldır">${icon("trash")}</button></div>
      </div>`;
    }).concat(h.sources.filter((x) => x.kind === "file").map((x) => `<div class="device">
        <span class="device__icon">${icon("file")}</span>
        <div><strong>${esc(x.label)} · dosyadan</strong><br><small>${nf(x.days)} gün · ${nf(x.records)} kayıt · ${esc(fmtDate(x.from))} – ${esc(fmtDate(x.to))}</small></div>
        <div class="device__actions"><span class="status">İçe aktarıldı ${esc(relTime(x.updatedAt))}</span><button class="icon-btn" type="button" data-remove-source="${esc(x.key)}" aria-label="Bu dosyanın verisini sil">${icon("trash")}</button></div>
      </div>`));
    $("#devices").innerHTML = rows.length ? rows.join("") : `<div class="device"><span class="device__icon">${icon("watch")}</span><div><strong>Henüz bağlı cihaz yok</strong><br><small>Saatini bağla ya da bir dışa aktarma dosyası yükle.</small></div><button class="btn btn--primary btn--sm" type="button" data-connect>Cihaz bağla</button></div>`;

    // Manuel ölçümler
    const fmtEntry = (m) => [
      m.rhr != null && `${nf(m.rhr)} bpm`, m.hrv != null && `HRV ${nf(m.hrv)} ms`, m.vo2 != null && `VO₂ ${nf(m.vo2, 1)}`,
      m.sleepHours != null && `uyku ${fmtH(m.sleepHours)}`, m.steps != null && `${nf(m.steps)} adım`,
    ].filter(Boolean).join(" · ");
    $("#manual-list").innerHTML = h.manual.slice(0, 30).map((m) => `<div class="manual-row">
        <time datetime="${esc(m.date)}">${esc(fmtDate(m.date))}</time><span>${esc(fmtEntry(m))}</span>
        <button class="icon-btn" type="button" data-remove-manual="${esc(m.date)}" aria-label="${esc(fmtDate(m.date))} ölçümünü sil">${icon("trash")}</button>
      </div>`).join("");

    // Genel bakıştaki durum satırı
    const pill = $("#sync-pill");
    const ls = lastSync(h);
    pill.hidden = false;
    pill.classList.toggle("is-off", !h.totalDays);
    pill.textContent = h.totalDays
      ? `${h.sourceName} · ${I18N.t("{n} günlük veri", { n: nf(h.totalDays) })}${ls ? ` · ${I18N.t("son senkron {t}", { t: relTime(ls) })}` : ""}`
      : "Henüz saat verisi yok · cihaz bağla";

    // Araçtaki "Saatimdeki veri" kutusu
    $("#account-tab-sub").textContent = h.totalDays ? `${nf(h.totalDays)} gün · ${h.sourceName}` : "Henüz veri yok";
    $("#account-box").innerHTML = h.totalDays
      ? `<div class="account-box__head"><span class="method__icon">${icon("watch")}</span><div><strong>${esc(I18N.t("{n} günlük veri", { n: nf(h.totalDays) }))} · ${esc(h.sourceName)}</strong>
           <small>${esc(fmtDate(h.from))} – ${esc(fmtDate(h.to))}${ls ? ` · ${esc(I18N.t("son senkron {t}", { t: relTime(ls) }))}` : ""} · ${esc(I18N.t("{n} kayıt", { n: nf(h.records) }))}</small></div></div>
         <div class="coverage"><div class="coverage__grid">${cov.grid}</div><div class="coverage__axis">${cov.axis}</div></div>
         <div class="account-box__actions"><button class="btn btn--ghost btn--sm" type="button" data-goto-devices>${icon("sync")}Cihazları yönet</button></div>`
      : `<div class="account-box__head"><span class="method__icon">${icon("watch")}</span><div><strong>Hesabında henüz saat verisi yok</strong>
           <small>Saatini bağladığında ya da dosya yüklediğinde veri burada birikir ve kartlar ondan üretilir.</small></div></div>
         <div class="account-box__actions"><button class="btn btn--primary btn--sm" type="button" data-goto-devices data-then-connect>Cihaz bağla</button><button class="btn btn--ghost btn--sm" type="button" data-pick-source="file">Dosya yükle</button></div>`;
    if (tool.open && T.step === "input") updateFoot();
  }

  // Dosyayı doğrudan hesaba aktar
  $("#import-input").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    toast(`${f.name} içe aktarılıyor…`);
    try {
      const res = await fetch(`/api/health/import?filename=${encodeURIComponent(f.name)}`, {
        method: "POST", body: f, headers: { "Content-Type": "application/octet-stream", "X-Biyokart": "1", ...I18N.headers() },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Dosya içe aktarılamadı.");
      state.health = data;
      renderHealth();
      toast(I18N.t("{n} günlük veri eklendi ({s}).", { n: nf(data.imported.days), s: data.imported.source }));
    } catch (err) { toast(err.message, "error"); }
  });

  // Manuel ölçüm ekle
  const meForm = $("#manual-entry");
  $("#me-date").max = dayKey(new Date());
  $("#me-date").value = dayKey(new Date());
  meForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = { date: $("#me-date").value };
    let ok = true;
    $$("input[data-min]", meForm).forEach((i) => {
      const valid = fieldOk(i);
      i.setAttribute("aria-invalid", String(!valid));
      if (!valid) ok = false;
      const v = parseNum(i.value);
      if (v != null && valid) body[i.name] = v;
    });
    if (!ok) return toast("Aralık dışındaki değerleri düzelt.", "error");
    if (Object.keys(body).length < 2) return toast("En az bir ölçüm gir.", "error");
    try {
      state.health = await api("/api/health/manual", { method: "POST", body });
      renderHealth();
      $$("input[data-min]", meForm).forEach((i) => { i.value = ""; });
      toast("Ölçüm kaydedildi.");
    } catch (err) { toast(err.message, "error"); }
  });

  document.addEventListener("click", async (e) => {
    const rm = e.target.closest("[data-remove-manual]");
    const rs = e.target.closest("[data-remove-source]");
    const rc = e.target.closest("[data-remove-connection]");
    try {
      if (rm) {
        state.health = await api(`/api/health/manual/${encodeURIComponent(rm.dataset.removeManual)}`, { method: "DELETE" });
        toast("Ölçüm silindi.");
      } else if (rs) {
        if (!confirm(I18N.t("Bu dosyadan aktarılan tüm veriler silinsin mi?"))) return;
        state.health = await api(`/api/health/sources/${encodeURIComponent(rs.dataset.removeSource)}`, { method: "DELETE" });
        toast("Veri silindi.");
      } else if (rc) {
        if (!confirm(I18N.t("Bağlantı kaldırılsın mı? Anahtar geçersiz olur; cihaz artık veri gönderemez."))) return;
        const alsoData = confirm(I18N.t("Bu cihazdan gelen veriler de silinsin mi?\n\nTamam: verileri sil · İptal: verileri sakla"));
        state.health = await api(`/api/connections/${encodeURIComponent(rc.dataset.removeConnection)}${alsoData ? "?veri=sil" : ""}`, { method: "DELETE" });
        toast("Bağlantı kaldırıldı.");
      } else return;
      renderHealth();
    } catch (err) { toast(err.message, "error"); }
  });

  // ---------- Cihaz bağlama ----------
  const connectDlg = $("#connect");
  const connectBody = $("#connect-body");
  let connectPoll = null;
  const KIND_INFO = {
    ios: { title: "iPhone ve Apple Watch", icon: "watch", sub: "Biyokart iOS uygulaması · Apple Sağlık" },
    android: { title: "Android ve Wear OS", icon: "phone", sub: "Biyokart Android uygulaması · Health Connect" },
    webhook: { title: "Geliştiriciler için", icon: "sync", sub: "Kendi aracından JSON gönder" },
  };
  const PERMISSION_LABELS = {
    rhr: "Dinlenik nabız", hrv: "HRV", vo2: "VO₂ maks", hr: "Nabız", steps: "Adım", energy: "Aktif enerji",
    sleep: "Uyku", spo2: "Kan oksijeni", resp: "Solunum", bp: "Tansiyon", rhythm: "Ritim bildirimleri",
    profile: "Yaş ve cinsiyet", history: "Geçmiş veri", background: "Arka planda eşitleme",
  };
  let pairTimer = null;

  const copyField = (label, value) => `<div class="copy-field"><code>${esc(value)}</code><button class="btn btn--ghost btn--sm" type="button" data-copy="${esc(value)}" aria-label="${esc(label)} kopyala">${icon("copy")}Kopyala</button></div>`;
  const JSON_EXAMPLE = `{
  "source": "Galaxy Watch",
  "days": [
    { "date": "2026-10-24", "resting_hr": 57, "hrv": 62,
      "vo2max": 45.1, "sleep_hours": 7.3, "deep_sleep_min": 80,
      "rem_sleep_min": 95, "steps": 10234 }
  ]
}`;

  function openConnect(kind) {
    stopConnectPoll();
    clearInterval(pairTimer);
    $("#sync-wait").hidden = true;
    $("#sync-wait").lastChild.textContent = "İlk veri bekleniyor…";
    $("#connect-done").hidden = true;
    if (!kind) {
      $("#connect-title").textContent = "Cihaz bağla";
      connectBody.innerHTML = `<h3 class="step-title">Hangi cihazı kullanıyorsun?</h3>
        <p class="step-lead">Bağlantı kurulunca saatinin verisi her gün kendiliğinden hesabına gelir.</p>
        <div class="connect-kinds">${Object.entries(KIND_INFO).map(([k, v]) => `<button class="source-tab" type="button" data-connect-kind="${k}">${icon(v.icon)}<strong>${esc(v.title)}</strong><small>${esc(v.sub)}</small></button>`).join("")}</div>
        <div class="callout">Uygulama kurmak istemiyor musun? iPhone'da <b>Sağlık › profil › Tüm Sağlık Verilerini Dışa Aktar</b> ile oluşan <code>export.zip</code> dosyasını <b>Dosyadan içe aktar</b> ile yükleyebilirsin.</div>`;
    } else if (kind === "webhook") createConnection(kind);
    else startPairing(kind);
    if (!connectDlg.open) connectDlg.showModal();
  }

  async function createConnection(kind) {
    const info = KIND_INFO[kind];
    $("#connect-title").textContent = info.title;
    connectBody.innerHTML = '<div class="error-state"><span class="spinner" aria-hidden="true"></span><p>Kişisel senkron anahtarın oluşturuluyor…</p></div>';
    try {
      const { connection, token, endpoint } = await api("/api/connections", { method: "POST", body: { kind } });
      await refreshHealth();
      connectBody.innerHTML = connectGuide(kind, endpoint, token);
      $("#sync-wait").hidden = false;
      $("#connect-done").hidden = false;
      $("#connect-done").textContent = "Daha sonra bitireceğim";
      waitForFirstSync(connection.id);
    } catch (err) {
      connectBody.innerHTML = `<div class="error-state"><span class="error-state__icon">${icon("alert")}</span><p>${esc(err.message)}</p></div>`;
    }
  }

  function connectGuide(kind, endpoint, token) {
    const li = (html) => `<li><div>${html}</div></li>`;
    const target = (urlLabel) => [
      li(`${urlLabel}:${copyField("Adresi", endpoint)}`),
      li(`İstek başlığı (header) ekle: anahtar <code>Authorization</code>, değer:${copyField("Anahtarı", `Bearer ${token}`)}
        <small>Bu anahtar yalnızca şimdi gösterilir. Kaybedersen bağlantıyı kaldırıp yenisini oluştur.</small>`),
    ].join("");
    const jsonBody = li(`Gövde JSON olsun. Desteklenen biçim:<pre>${esc(JSON_EXAMPLE)}</pre><small>Health Auto Export biçimi ve Apple Sağlık export.xml de kabul edilir.</small>`);

    if (kind === "ios") {
      return `<h3 class="step-title">iPhone'unu bağla</h3>
        <p class="step-lead">Apple, Sağlık verisini web uygulamalarıyla doğrudan paylaşmaz. Bu yüzden verini iPhone'dan otomatik gönderen <b>Health Auto Export</b> uygulamasını kullanıyoruz; Apple Watch'un topladığı her şey iPhone'daki Sağlık uygulamasından okunur.</p>
        <ol class="connect-steps">
          ${li("App Store'dan <b>Health Auto Export – JSON+CSV</b> uygulamasını kur ve Sağlık verilerine okuma izni ver.")}
          ${li("Uygulamada <b>Automations</b> bölümünde yeni bir otomasyon oluştur, tür olarak <b>REST API</b> seç.")}
          ${target("Adres (URL)")}
          ${li("Biçim <b>JSON</b>, veri türü <b>Health Metrics</b>. Şu metrikleri seç: Resting Heart Rate, Heart Rate Variability, VO2 Max, Heart Rate, Step Count, Sleep Analysis.<small>İlk gönderimde tarih aralığını <b>son 6 ay</b> yap; böylece geçmiş verin de gelir.</small>")}
          ${li("Otomasyonu kaydet ve bir kez elle çalıştır. Sonrasında veri arka planda düzenli olarak gelir.")}
        </ol>
        <div class="callout">Menü adları uygulamanın sürümüne göre biraz farklı olabilir. Uygulama kurmadan da <code>export.zip</code> dosyasını <b>Dosyadan içe aktar</b> ile yükleyebilirsin.</div>`;
    }
    if (kind === "android") {
      return `<h3 class="step-title">Android telefonunu bağla</h3>
        <p class="step-lead">Galaxy Watch, Pixel Watch, Garmin ve Fitbit verisini telefonundaki <b>Health Connect</b> toplar. Bu veriyi düzenli olarak dışarı gönderebilen bir otomasyon uygulamasıyla Biyokart'a iletebilirsin.</p>
        <ol class="connect-steps">
          ${li("Saatinin uygulamasında (Samsung Health, Fitbit, Garmin Connect, Pixel Watch) <b>Health Connect</b> eşitlemesini aç.")}
          ${li("Health Connect verisini okuyup HTTP isteği (webhook) gönderebilen bir otomasyon uygulaması kur ve günlük bir görev oluştur.")}
          ${target("POST isteğinin adresi")}
          ${jsonBody}
        </ol>
        <div class="callout">Otomasyon kurmak istemezsen: Samsung Health, Garmin Connect ya da Fitbit'ten dışa aktardığın CSV dosyasını <b>Dosyadan içe aktar</b> ile yükleyebilirsin.</div>`;
    }
    return `<h3 class="step-title">Kendi aracından veri gönder</h3>
      <p class="step-lead">JSON gönderebilen her cihaz ya da uygulama bu adrese veri yollayabilir.</p>
      <ol class="connect-steps">
        ${target("POST isteğinin adresi")}
        ${jsonBody}
        ${li(`Deneme için:<pre>curl -X POST ${esc(endpoint)} \\
  -H "Authorization: Bearer ${esc(token)}" \\
  -H "Content-Type: application/json" \\
  -d '{"days":[{"date":"${dayKey(new Date())}","resting_hr":58,"steps":9000}]}'</pre>`)}
      </ol>`;
  }

  function stopConnectPoll() { clearTimeout(connectPoll); connectPoll = null; }

  function waitForFirstSync(id) {
    const tick = async () => {
      try {
        const { connection } = await api(`/api/connections/${encodeURIComponent(id)}`);
        if (connection.lastSyncAt) {
          await refreshHealth();
          const src = state.health.sources.find((x) => x.key === `device:${id}`);
          $("#sync-wait").hidden = true;
          $("#connect-done").textContent = "Tamam";
          connectBody.insertAdjacentHTML("afterbegin", `<div class="callout callout--ok" style="margin:0 0 18px">${icon("check")} ${esc(I18N.t("Bağlantı çalışıyor: {name} üzerinden {n} günlük veri alındı ({r} kayıt). Artık kart üretebilirsin.", { name: connection.lastSource || I18N.t("Cihaz"), n: nf(src ? src.days : 0), r: nf(connection.records) }))}</div>`);
          connectBody.scrollTop = 0;
          return;
        }
      } catch { /* bir sonraki denemede */ }
      if (connectDlg.open) connectPoll = setTimeout(tick, 3000);
    };
    connectPoll = setTimeout(tick, 3000);
  }

  // Telefon uygulamasını 6 haneli kodla eşleştir
  async function startPairing(kind) {
    const info = KIND_INFO[kind];
    $("#connect-title").textContent = info.title;
    connectBody.innerHTML = '<div class="error-state"><span class="spinner" aria-hidden="true"></span><p>Eşleştirme kodu hazırlanıyor…</p></div>';
    try {
      const { code, expiresAt, server, link, appLink } = await api("/api/connections/pair", { method: "POST" });
      const ios = kind === "ios";
      const onPhone = /iPhone|iPad|iPod|Android/.test(navigator.userAgent);
      const qr = !onPhone && window.qrcode ? (() => { const q = window.qrcode(0, "M"); q.addData(link); q.make(); return q.createSvgTag({ cellSize: 6, margin: 2, scalable: true }); })() : "";
      connectBody.innerHTML = `<div class="pair${qr ? "" : " pair--phone"}">
        ${qr ? `<div class="pair__qr" role="img" aria-label="Telefon kamerasıyla okutulacak QR kod">${qr}</div>` : ""}
        <div class="pair__text">
          <h3 class="step-title">${onPhone ? "Telefonunda aç" : "Telefonunla okut"}</h3>
          <p class="step-lead">${onPhone
            ? "Butona dokun; Biyokart uygulaması açılır ve tek bir onayla verilerin paylaşılır."
            : "Telefonunun kamerasını QR koda tut. Biyokart uygulaması açılır ve tek bir onayla verilerin paylaşılır."}</p>
          ${onPhone ? `<a class="btn btn--primary" href="${esc(appLink)}">${icon("phone")}Telefonumda aç</a>` : ""}
          <ol class="connect-steps">
            <li><div>${ios ? "iPhone" : "Telefon"} sana <b>${ios ? "“Sağlık verilerini Biyokart ile paylaş”" : "“Health Connect verilerini Biyokart ile paylaş”"}</b> onayını gösterir. Hangi verilerin paylaşılacağını orada sen seçersin.</div></li>
            <li><div>Hepsi bu. Veriler arka planda kendiliğinden eşitlenir; geçmiş 6 ay da ilk seferde gelir.
              <small>${ios ? "İzni istediğin an iPhone Ayarlar › Sağlık › Veri Erişimi ve Aygıtlar › Biyokart'tan kapatabilirsin." : "İzni istediğin an Ayarlar › Health Connect › Uygulama izinleri › Biyokart'tan kapatabilirsin."}</small></div></li>
          </ol>
          <small id="pair-expiry" class="pair__expiry"></small>
        </div>
      </div>
      <details class="pair__fallback">
        <summary>QR okutamıyor musun? Kodla bağlan</summary>
        <p class="step-lead">Uygulamada <b>Zaten hesabım var › Kodla bağlan</b>'a dokun ve şunları gir:</p>
        ${copyField("Sunucu adresini", server)}
        <div class="pair-code" aria-label="Eşleştirme kodu ${code.split("").join(" ")}">${code.slice(0, 3)}<span></span>${code.slice(3)}</div>
      </details>
      <p class="dev-note">Uygulama henüz yüklü değilse ${ios ? "App Store" : "Google Play"}'den <b>Biyokart</b>'ı yükle; QR kodu yükledikten sonra okutman yeterli.</p>`;
      const exp = Date.parse(expiresAt);
      const tickExpiry = () => {
        const left = Math.max(0, Math.round((exp - Date.now()) / 1000));
        const el = $("#pair-expiry");
        if (el) el.textContent = left ? `QR kod ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} içinde geçerli` : "QR kodun süresi doldu.";
      };
      tickExpiry();
      pairTimer = setInterval(tickExpiry, 1000);
      $("#sync-wait").hidden = false;
      $("#sync-wait").lastChild.textContent = "Telefon bekleniyor…";
      $("#connect-done").hidden = false;
      $("#connect-done").textContent = "Daha sonra bitireceğim";
      waitForPair(code, kind);
    } catch (err) {
      connectBody.innerHTML = `<div class="error-state"><span class="error-state__icon">${icon("alert")}</span><p>${esc(err.message)}</p></div>`;
    }
  }

  function waitForPair(code, kind) {
    const tick = async () => {
      try {
        const { status, connection } = await api(`/api/connections/pair/${code}`);
        if (status === "paired") {
          clearInterval(pairTimer);
          $("#sync-wait").lastChild.textContent = "İlk eşitleme bekleniyor…";
          connectBody.insertAdjacentHTML("afterbegin", `<div class="callout callout--ok" style="margin:0 0 18px">${icon("check")} ${esc(connection.deviceName || "Telefonun")} bağlandı. Telefonda paylaşımı onayladığında veriler gelmeye başlar.</div>`);
          connectBody.scrollTop = 0;
          await refreshHealth();
          waitForFirstSync(connection.id);
          return;
        }
        if (status === "expired") {
          clearInterval(pairTimer);
          $("#sync-wait").hidden = true;
          connectBody.insertAdjacentHTML("afterbegin", `<div class="callout" style="margin:0 0 18px">QR kodun süresi doldu. <button class="link-btn" type="button" data-new-code="${kind}">Yeni QR kod al</button></div>`);
          return;
        }
      } catch (err) {
        // Başka bir pencerede yeni kod alındıysa bu kod geçersizleşir
        if (err.status === 404) {
          clearInterval(pairTimer);
          $("#sync-wait").hidden = true;
          connectBody.insertAdjacentHTML("afterbegin", `<div class="callout" style="margin:0 0 18px">Bu QR kod başka bir pencerede yenilendiği için geçersiz. <button class="link-btn" type="button" data-new-code="${kind}">Yeni QR kod al</button></div>`);
          return;
        }
      }
      if (connectDlg.open) connectPoll = setTimeout(tick, 2500);
    };
    connectPoll = setTimeout(tick, 2500);
  }

  connectDlg.addEventListener("close", () => { stopConnectPoll(); clearInterval(pairTimer); refreshHealth(); });
  $("#connect-done").addEventListener("click", () => connectDlg.close());
  connectBody.addEventListener("click", async (e) => {
    const k = e.target.closest("[data-connect-kind]");
    if (k) openConnect(k.dataset.connectKind);
    const nc = e.target.closest("[data-new-code]");
    if (nc) { stopConnectPoll(); startPairing(nc.dataset.newCode); }
    const c = e.target.closest("[data-copy]");
    if (c) {
      try { await navigator.clipboard.writeText(c.dataset.copy); }
      catch {
        const ta = document.createElement("textarea");
        ta.value = c.dataset.copy;
        document.body.append(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      }
      c.innerHTML = `${icon("check")}Kopyalandı`;
      setTimeout(() => { c.innerHTML = `${icon("copy")}Kopyala`; }, 1800);
    }
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-connect]");
    if (b) openConnect(b.dataset.connect || null);
    const g = e.target.closest("[data-goto-devices]");
    if (g) {
      if (tool.open) tool.close();
      showView("devices");
      if (g.hasAttribute("data-then-connect")) openConnect(null);
    }
    const ps = e.target.closest("[data-pick-source]");
    if (ps) $(`.source-tab[data-source="${ps.dataset.pickSource}"]`).click();
  });

  // Uygulamanın kendiliğinden oluşturduğu hesaba e-posta ekle (isteğe bağlı)
  $("#claim-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const { user } = await api("/api/account/claim", { method: "POST", body: { email: $("#claim-email").value.trim(), password: $("#claim-password").value } });
      state.user = user;
      renderUser();
      toast("Hesabın korundu. Artık bu e-postayla her yerden giriş yapabilirsin.");
    } catch (err) { toast(err.message, "error"); }
  });

  // ---------- Sekmeler ----------
  const VIEWS = ["overview", "health", "nutrition", "cards", "devices", "rhythm", "bp"];
  // Ritim takibi ve tansiyon sekme çubuğunda yer almaz; Sağlık'ın alt ekranlarıdır
  const SUB_VIEWS = { rhythm: "health", bp: "health" };
  const TAB_VIEWS = VIEWS.filter((v) => !SUB_VIEWS[v]);
  const HASH = { overview: "", health: "#saglik", nutrition: "#beslenme", cards: "#kartlar", devices: "#cihazlar", rhythm: "#ritim", bp: "#tansiyon" };
  function showView(view, { push = true } = {}) {
    state.view = view;
    VIEWS.forEach((v) => { $(`#view-${v}`).hidden = v !== view; });
    $$("[data-view]").forEach((b) => {
      const on = b.dataset.view === (SUB_VIEWS[view] || view);
      b.setAttribute("aria-selected", String(on));
      if (b.classList.contains("tab")) b.tabIndex = on ? 0 : -1;
    });
    if (push) history.replaceState(null, "", `/panel${HASH[view]}`);
    window.scrollTo({ top: 0, behavior: "instant" });
    document.dispatchEvent(new CustomEvent("bk:view", { detail: view }));
  }
  $$("[data-view]").forEach((b) => b.addEventListener("click", () => showView(b.dataset.view)));
  $(".tabs").addEventListener("keydown", (e) => {
    const dir = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!dir) return;
    const i = TAB_VIEWS.indexOf(SUB_VIEWS[state.view] || state.view);
    const next = TAB_VIEWS[(i + dir + TAB_VIEWS.length) % TAB_VIEWS.length];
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
    $("#detail-img").alt = I18N.t("{name} kartı", { name: c.title });
    $("#detail-tag").className = `tag tag--${c.type}`;
    $("#detail-tag").textContent = TYPE_LABELS[c.type];
    $("#detail-heading").textContent = c.title;
    const p = c.period;
    $("#detail-meta").textContent = `${fmtDate(c.createdAt)} · ${c.source}${p ? ` · ${p.days > 1 ? I18N.t("{n} günlük veri", { n: p.days }) : I18N.t("tek günlük ölçüm")}` : ""}`;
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
    if (!confirm(I18N.t("Bu kartı silmek istediğine emin misin? Bu işlem geri alınamaz."))) return;
    try {
      const { stats } = await api(`/api/cards/${encodeURIComponent(detailCard.id)}`, { method: "DELETE" });
      state.cards = state.cards.filter((c) => c.id !== detailCard.id);
      state.stats = stats;
      detail.close();
      renderStats(true);
      renderGrids();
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
    $$("#manual-form input[data-min]").forEach((i) => {
      const v = parseNum(i.value);
      if (v != null && fieldOk(i)) out[i.name] = v;
    });
    return out;
  }

  function inputValid() {
    if (T.source === "account") return Boolean(state.health && state.health.totalDays);
    if (T.source === "file") return Boolean(T.file);
    if (T.source === "manual") {
      const inputs = $$("#manual-form input[data-min]");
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
    // Her açılışta temiz bir akış: hesapta veri varsa onu, yoksa dosya yüklemeyi öner
    const hasData = Boolean(state.health && state.health.totalDays);
    $(`.source-tab[data-source="${hasData ? "account" : "file"}"]`).click();
    setFile(null);
    $("#manual-form").reset();
    $("#m-date").max = dayKey(new Date());
    $("#m-date").value = dayKey(new Date());
    $('[data-type="age"]').click();
    $('[data-theme="auto"]').click();
    $('[data-sex=""]').click();
    $("#opt-age").value = "";
    setStep("input");
  }

  function isBusy() { return T.step === "generating"; }

  tool.addEventListener("cancel", (e) => {
    if (isBusy() && !confirm(I18N.t("Üretim sürüyor. Kapatırsan sonucu göremezsin. Kapatılsın mı?"))) e.preventDefault();
  });
  tool.addEventListener("close", () => {
    stopPolling();
    if (T.xhr) { T.xhr.abort(); T.xhr = null; }
    if (location.hash === "#yeni") history.replaceState(null, "", `/panel${HASH[state.view]}`);
  });
  $("[data-close]", tool).addEventListener("click", (e) => {
    if (isBusy() && !confirm(I18N.t("Üretim sürüyor. Kapatırsan sonucu göremezsin. Kapatılsın mı?"))) e.stopImmediatePropagation();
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
    if (f && !/\.(zip|xml|csv|json|txt)$/i.test(f.name)) { toast("Desteklenen biçimler: .zip, .xml, .csv, .json", "error"); return; }
    T.file = f || null;
    T.inputDirty = true;
    dropzone.hidden = Boolean(f);
    $("#file-pill").hidden = !f;
    if (f) {
      $("#file-name").textContent = f.name;
      $("#file-size").textContent = `${fmtBytes(f.size)} · ${/\.zip$/i.test(f.name) ? "ZIP arşivi (Apple Sağlık export.zip)" : /\.xml$/i.test(f.name) ? "Apple Sağlık dışa aktarımı" : /\.json$/i.test(f.name) ? "JSON" : "CSV"}`;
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
      if (confirm(I18N.t("Üretimi iptal etmek istiyor musun?"))) { stopPolling(); if (T.xhr) T.xhr.abort(); setStep("options"); }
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
      for (const [k, v] of Object.entries(I18N.headers())) xhr.setRequestHeader(k, v);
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
      let body;
      if (T.source === "file") {
        if ($("#file-store").checked) q.set("store", "1");
        v = await uploadFile(T.file, q);
      } else {
        if (T.source === "account") body = { account: true };
        else if (T.source === "sample") body = { sample: true };
        else body = { manual: { ...manualValues(), date: $("#m-date").value }, store: $("#manual-store").checked };
        v = await api(`/api/jobs?${q}`, { method: "POST", body });
      }
      if ((T.source === "file" && $("#file-store").checked) || (T.source === "manual" && body.store)) refreshHealth();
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
    $("#result-img").alt = I18N.t("{name} kartı", { name: r.title });
    const header = r.format === "manual" ? "// elle girilen ölçümler"
      : r.format === "account" ? `// hesabındaki birleşik veri · ${nf(a.records)} kayıt · son 30 gün`
      : `// ${r.filename} · ${fmtBytes(r.bytes)} · ${nf(a.records)} kayıt`;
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
      toast("Kart panele eklendi.");
      updateFoot();
    } catch (err) {
      toast(err.message, "error");
      updateFoot();
    }
  }

  // Sağlık / beslenme ekranları (care.js) aynı yardımcıları kullanır
  window.Biyokart = { api, toast, esc, icon, nf, fmtDate, state, showView, renderStats };

  // ---------- Başlat ----------
  const viewFromHash = () => ({ "#saglik": "health", "#tahlil": "health", "#beslenme": "nutrition", "#kartlar": "cards", "#cihazlar": "devices", "#ritim": "rhythm", "#tansiyon": "bp" }[location.hash] || "overview");
  showView(viewFromHash(), { push: false });
  window.addEventListener("hashchange", () => {
    if (location.hash === "#yeni") openTool();
    else showView(viewFromHash(), { push: false });
  });
  load().then(() => { if (location.hash === "#yeni") openTool(); });
})();
