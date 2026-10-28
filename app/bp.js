// Tansiyon: saat tansiyon ölçmez; bu ekran manşetli aletle yapılan ölçümleri toplar.
// 7 günlük ev ölçümü programı, ölçüm ekleme, günlük ortalama grafiği, ortostatik test
// (adım adım, süreli), ölçüm gerekçeleri ve hekim raporu.
// panel.js'in yardımcılarını window.Biyokart üzerinden kullanır.
(() => {
  "use strict";

  const B = window.Biyokart;
  if (!B) return;
  const { api, toast, esc, icon, nf } = B;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const T = (s, p) => I18N.t(s, p);

  const state = { report: null, loading: false, formOpen: false, ortho: null, timer: null };
  const LEVEL = {
    urgent: { label: "Acil", icon: "alert" },
    consult: { label: "Hekime danış", icon: "alert" },
    watch: { label: "İzle", icon: "eye" },
    info: { label: "Bilgi", icon: "info" },
    ok: { label: "Takipte", icon: "check" },
  };
  const CLASS = {
    hypertension: "Yüksek tansiyon aralığı (evde ≥135/85)",
    elevated: "Yükselmiş (evde 120-134 / 70-84)",
    normal: "Yükselmemiş (evde <120/70)",
    low: "Düşük (büyük tansiyon <90)",
  };
  const SESSION = { morning: "Sabah", evening: "Akşam", other: "Diğer" };
  const clock = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const fmtDay = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString(I18N.locale, { day: "numeric", month: "short" });
  const fmtWeekday = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString(I18N.locale, { weekday: "short" });
  const localInput = (date = new Date()) => {
    const p = (n) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}T${p(date.getHours())}:${p(date.getMinutes())}`;
  };

  async function load(force = false) {
    if (state.loading || (state.report && !force)) { if (state.report) render(); return; }
    state.loading = true;
    try {
      state.report = await api("/api/bp");
      render();
    } catch (err) {
      $("#bp-body").innerHTML = `<div class="empty"><h3>Yüklenemedi</h3><p>${esc(err.message)}</p></div>`;
    } finally { state.loading = false; }
  }

  function render() {
    const r = state.report;
    if (!r) return;
    $("#bp-body").innerHTML = [statusHtml(r), programHtml(r), formHtml(), chartHtml(r), readingsHtml(r), orthoHtml(r), alertsHtml(r), setupHtml(r)].join("");
  }

  // ---------- Durum ----------
  function statusHtml(r) {
    const lv = LEVEL[r.level] || LEVEL.ok;
    const top = r.alerts[0];
    const last = r.last ? T("Son ölçüm {v} mmHg · {d}", { v: `${r.last.sys}/${r.last.dia}`, d: fmtDay(r.last.date) }) : T("Henüz ölçüm yok");
    return `<article class="rhythm-status rhythm-status--${esc(r.level)}">
      <span class="sev sev--${esc(r.level === "ok" ? "info" : r.level)}">${icon(lv.icon)}${esc(r.status)}</span>
      <div class="rhythm-status__text">
        <strong>${esc(top ? top.title : last)}</strong>
        <span>${esc(top ? top.action : "Saat tansiyon ölçmez. Manşetli aletle yaptığın ölçümler burada toplanır.")}</span>
      </div>
      ${r.level === "urgent" && I18N.lang === "tr" ? `<a class="btn btn--primary" href="tel:112">${icon("phone")}112</a>` : ""}
    </article>`;
  }

  // ---------- 7 günlük ev ölçümü ----------
  function programHtml(r) {
    const p = r.program;
    if (!p) {
      return `<section class="care-section">
        <div class="section-head"><h2>7 günlük ev ölçümü</h2></div>
        <div class="bp-program bp-program--intro">
          <p class="rhythm-lead">Tek bir ölçüm yanıltıcı olabilir. ESC 2024 kılavuzu tansiyonu evde 7 gün boyunca ölçüp ortalamasına bakmayı önerir. Evde 135/85 ve üstü yüksek tansiyon sayılır.</p>
          <ol class="bp-steps">
            <li>Her gün <strong>sabah</strong> (ilaçtan ve kahvaltıdan önce) ve <strong>akşam</strong> (yemekten önce) ölç.</li>
            <li>Her seferinde bir dakika arayla <strong>iki ölçüm</strong> yap.</li>
            <li>Ölçümden önce 5 dakika sırtın destekli otur; ayakların yerde, kolun kalp hizasında olsun; konuşma.</li>
            <li>Kahve, sigara ve egzersizden sonra en az 30 dakika bekle.</li>
            <li>İlk günün ölçümleri sayılmaz; kalan günlerin ortalaması alınır.</li>
          </ol>
          <button class="btn btn--primary" type="button" data-bp-start>${icon("calendar")}7 günlük ölçümü başlat</button>
        </div>
      </section>`;
    }
    const cell = (n) => `<span class="bp-cell${n >= 2 ? " bp-cell--done" : n === 1 ? " bp-cell--half" : ""}" aria-label="${esc(T("{n} ölçüm", { n }))}">${n >= 2 ? icon("check") : n}</span>`;
    const grid = `<div class="bp-grid" role="table" aria-label="${esc(T("Gün gün ölçümler"))}">
      <div class="bp-grid__row bp-grid__row--head" role="row"><span role="columnheader"></span>${p.grid.map((g) => `<span role="columnheader" class="${g.date === todayKey() ? "is-today" : ""}${g.day === 1 ? " is-skipped" : ""}">${esc(fmtWeekday(g.date))}<small>${esc(new Date(`${g.date}T12:00:00Z`).getUTCDate())}</small></span>`).join("")}</div>
      <div class="bp-grid__row" role="row"><span role="rowheader">Sabah</span>${p.grid.map((g) => cell(g.morning)).join("")}</div>
      <div class="bp-grid__row" role="row"><span role="rowheader">Akşam</span>${p.grid.map((g) => cell(g.evening)).join("")}</div>
    </div>
    <p class="muted-note">İlk günün ölçümleri ortalamaya katılmaz. Her oturumda iki ölçüm yapınca kutu yeşile döner.</p>`;
    const res = p.result
      ? `<div class="bp-result bp-result--${esc(p.result.class)}">
          <strong>${p.result.sys}/${p.result.dia}<small>mmHg</small></strong>
          <span>${esc(T(CLASS[p.result.class]))}</span>
          <span class="muted-note">${esc(T("{d} gün, {n} ölçüm, ilk gün hariç", { d: p.result.days, n: p.result.n }))}${p.result.final ? "" : ` · ${esc(T("ön sonuç"))}`}</span>
        </div>`
      : `<p class="muted-note">${esc(T("Sonuç için ilk gün hariç en az 3 gün ve 12 ölçüm gerekir. Şu an: {d} gün, {n} ölçüm.", { d: p.validDays, n: p.readingsUsed }))}</p>`;
    return `<section class="care-section">
      <div class="section-head"><h2>7 günlük ev ölçümü</h2><span class="muted-note">${esc(p.complete ? T("Tamamlandı") : T("Gün {d}/{n}", { d: p.day, n: p.days }))}</span></div>
      <div class="bp-program">
        ${grid}
        ${res}
        <div class="rhythm-form__actions">
          ${p.complete ? `<button class="btn btn--ghost" type="button" data-bp-start>${icon("refresh")}Yeniden başlat</button>` : `<button class="btn btn--ghost" type="button" data-bp-stop>Programı bitir</button>`}
          <button class="btn btn--primary" type="button" data-bp-new>${icon("plus")}Ölçüm ekle</button>
        </div>
      </div>
    </section>`;
  }
  const todayKey = () => new Date().toLocaleDateString("en-CA");

  // ---------- Ölçüm ekleme ----------
  function formHtml() {
    return `<form class="rhythm-form bp-form" id="bp-form"${state.formOpen ? "" : " hidden"}>
      <h3>Ölçüm ekle</h3>
      <p class="muted-note">Bluetooth'lu aletler ölçümü Sağlık uygulamasına kendiliğinden yazar; o zaman burada yeniden girmen gerekmez.</p>
      <div class="bp-form__row">
        <div class="field"><label for="bp-sys">Büyük (sistolik)</label><input class="input" type="number" inputmode="numeric" id="bp-sys" min="50" max="300" required placeholder="120"></div>
        <div class="field"><label for="bp-dia">Küçük (diastolik)</label><input class="input" type="number" inputmode="numeric" id="bp-dia" min="25" max="200" required placeholder="80"></div>
        <div class="field"><label for="bp-pulse">Nabız (isteğe bağlı)</label><input class="input" type="number" inputmode="numeric" id="bp-pulse" min="20" max="250" placeholder="70"></div>
        <div class="field"><label for="bp-at">Ne zaman?</label><input class="input" type="datetime-local" id="bp-at" value="${localInput()}" max="${localInput()}"></div>
      </div>
      <div class="rhythm-form__actions"><button class="btn btn--ghost" type="button" data-bp-cancel>Vazgeç</button><button class="btn btn--primary" type="submit">Kaydet</button></div>
    </form>`;
  }

  // ---------- Grafik: günlük ortalamalar ----------
  function chartHtml(r) {
    const se = r.series;
    if (se.length < 2) return "";
    const W = window.innerWidth < 720 ? 380 : 720, H = 220, P = { l: 34, r: 12, t: 12, b: 24 }, LO = 50, HI = 190;
    const t0 = Date.parse(se[0].date), t1 = Date.parse(se[se.length - 1].date);
    const x = (d) => P.l + ((Date.parse(d) - t0) / Math.max(1, t1 - t0)) * (W - P.l - P.r);
    const y = (v) => P.t + (1 - (Math.min(HI, Math.max(LO, v)) - LO) / (HI - LO)) * (H - P.t - P.b);
    const grid = [60, 80, 100, 120, 140, 160, 180].map((v) => `<line class="grid" x1="${P.l}" x2="${W - P.r}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${P.l - 6}" y="${y(v) + 3.5}" text-anchor="end">${v}</text>`).join("");
    const line = (k, cls) => `<path class="line line--${cls}" d="${se.map((s, i) => `${i ? "L" : "M"}${x(s.date).toFixed(1)},${y(s[k]).toFixed(1)}`).join("")}"/>${se.map((s) => `<circle class="dot dot--${cls}" cx="${x(s.date).toFixed(1)}" cy="${y(s[k]).toFixed(1)}" r="3"><title>${esc(fmtDay(s.date))}: ${s.sys}/${s.dia}</title></circle>`).join("")}`;
    return `<section class="care-section">
      <div class="section-head"><h2>Günlük ortalamalar</h2><span class="muted-note">${esc(T("Son 90 gün · {n} gün", { n: se.length }))}</span></div>
      <figure class="chart">
        <div class="chart__legend"><span><i class="sw sw--s1"></i>Büyük (sistolik)</span><span><i class="sw sw--s2"></i>Küçük (diastolik)</span><span><i class="sw sw--limit"></i>Ev eşiği 135/85</span></div>
        <svg class="chart__svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(T("Günlük tansiyon ortalamaları"))}">
          ${grid}
          <line class="limit" x1="${P.l}" x2="${W - P.r}" y1="${y(135)}" y2="${y(135)}"/>
          <line class="limit" x1="${P.l}" x2="${W - P.r}" y1="${y(85)}" y2="${y(85)}"/>
          ${line("sys", "s1")}${line("dia", "s2")}
          <text class="axis" x="${P.l}" y="${H - 6}">${esc(fmtDay(se[0].date))}</text>
          <text class="axis" x="${W - P.r}" y="${H - 6}" text-anchor="end">${esc(fmtDay(se[se.length - 1].date))}</text>
        </svg>
        <details class="chart__table"><summary>Tablo olarak gör</summary><table><thead><tr><th>Tarih</th><th>Büyük (sistolik)</th><th>Küçük (diastolik)</th><th>Ölçüm</th></tr></thead><tbody>${
          [...se].reverse().map((s) => `<tr><td>${esc(fmtDay(s.date))}</td><td>${s.sys}</td><td>${s.dia}</td><td>${s.n}</td></tr>`).join("")
        }</tbody></table></details>
      </figure>
    </section>`;
  }

  function readingsHtml(r) {
    const item = (x) => `<li class="symptom bp-reading bp-reading--${esc(x.class)}">
      <div class="symptom__main">
        <strong>${x.sys}/${x.dia} <small>mmHg</small></strong>
        <span>${esc(fmtDay(x.date))} ${clock(x.minute)} · ${esc(T(SESSION[x.session]))}${x.pulse != null ? ` · ${esc(T("nabız {n}", { n: x.pulse }))}` : ""} · ${esc(x.source === "manual" ? T("Elle girildi") : T("Cihazdan"))}</span>
      </div>
      ${x.id ? `<button class="icon-btn" type="button" data-del-bp="${esc(x.id)}" aria-label="Bu ölçümü sil">${icon("trash")}</button>` : ""}
    </li>`;
    // İlk 6 ölçüm görünür, kalanı açılır listede
    const first = r.readings.slice(0, 6).map(item).join("");
    const rest = r.readings.slice(6, 60).map(item).join("");
    const list = first + (rest ? `</ul><details class="bp-more"><summary>${esc(T("Tüm ölçümler ({n})", { n: Math.min(60, r.readings.length) }))}</summary><ul class="symptoms">${rest}</ul></details><ul class="symptoms">` : "");
    return `<section class="care-section">
      <div class="section-head"><h2>Ölçümler</h2><button class="btn btn--ghost btn--sm" type="button" data-bp-new>${icon("plus")}Ölçüm ekle</button></div>
      ${list ? `<ul class="symptoms">${list}</ul>` : `<div class="empty empty--inline"><p>Son 90 günde ölçüm yok.</p></div>`}
    </section>`;
  }

  // ---------- Ortostatik test ----------
  const ORTHO_STEPS = [
    { key: "lying", title: "1. Uzan ve dinlen", text: "Sırt üstü uzan ve 5 dakika dinlen. Süre bitince yatarken ölç.", wait: 300 },
    { key: "stand1", title: "2. Ayağa kalk", text: "Ayağa kalk ve kıpırdamadan dur. 1. dakikada ölç. Başın dönerse otur, testi bırak.", wait: 60 },
    { key: "stand3", title: "3. Ayakta bekle", text: "Ayakta beklemeye devam et ve 3. dakikada tekrar ölç.", wait: 120 },
  ];
  function orthoHtml(r) {
    const o = state.ortho;
    let body;
    if (!o) {
      body = `<p class="rhythm-lead">Ayağa kalkınca baş dönmesi oluyorsa bu test tansiyonun düşüp düşmediğini gösterir. Yanında manşetli aletin olsun; yaklaşık 10 dakika sürer. 3 dakika içinde büyük tansiyonda 20, küçükte 10 mmHg ve üstü düşüş ortostatik hipotansiyon sayılır.</p>
        <button class="btn btn--ghost" type="button" data-ortho-start>${icon("arrows")}Testi başlat</button>`;
    } else {
      const s = ORTHO_STEPS[o.step];
      const left = Math.max(0, o.until - Date.now());
      body = `<div class="ortho">
        <ol class="ortho__progress">${ORTHO_STEPS.map((x, i) => `<li class="${i < o.step ? "done" : i === o.step ? "current" : ""}">${esc(T(x.title))}</li>`).join("")}</ol>
        <h3>${esc(T(s.title))}</h3>
        <p>${esc(T(s.text))}</p>
        <div class="ortho__timer" id="ortho-timer" aria-live="polite">${left > 0 ? fmtLeft(left) : esc(T("Şimdi ölç"))}</div>
        <form class="bp-form__row" id="ortho-form">
          <div class="field"><label for="o-sys">Büyük</label><input class="input" type="number" inputmode="numeric" id="o-sys" min="50" max="300" required></div>
          <div class="field"><label for="o-dia">Küçük</label><input class="input" type="number" inputmode="numeric" id="o-dia" min="25" max="200" required></div>
          <div class="field"><label for="o-pulse">Nabız</label><input class="input" type="number" inputmode="numeric" id="o-pulse" min="20" max="250"></div>
          <div class="rhythm-form__actions ortho__actions">
            <button class="btn btn--ghost" type="button" data-ortho-cancel>Vazgeç</button>
            ${o.step === 2 ? `<button class="btn btn--ghost" type="button" data-ortho-skip>3. dakikayı atla</button>` : ""}
            <button class="btn btn--primary" type="submit">${o.step === 2 ? "Bitir" : "Sonraki adım"}</button>
          </div>
        </form>
      </div>`;
    }
    const past = r.ortho.slice(0, 5).map((t) => `<li class="symptom ${t.result.positive ? "symptom--low" : "symptom--normal"}">
      <div class="symptom__main">
        <strong>${esc(t.result.positive ? T("Pozitif: ayağa kalkınca düşüş") : T("Belirgin düşüş yok"))}</strong>
        <span>${esc(new Date(t.at).toLocaleString(I18N.locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))} · ${esc(T("Yatarken {a}, ayakta {b}", { a: `${t.lying.sys}/${t.lying.dia}`, b: `${t.stand1.sys}/${t.stand1.dia}${t.stand3 ? `, ${t.stand3.sys}/${t.stand3.dia}` : ""}` }))}</span>
      </div>
      <div class="symptom__hr"><strong>−${t.result.sysDrop}<small>/−${t.result.diaDrop}</small></strong><span>mmHg</span></div>
      <button class="icon-btn" type="button" data-del-ortho="${esc(t.id)}" aria-label="Bu testi sil">${icon("trash")}</button>
    </li>`).join("");
    return `<section class="care-section" id="ortho">
      <div class="section-head"><h2>Ortostatik test</h2></div>
      <div class="rhythm-form">${body}</div>
      ${past ? `<ul class="symptoms">${past}</ul>` : ""}
    </section>`;
  }
  const fmtLeft = (ms) => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  function tick() {
    clearInterval(state.timer);
    state.timer = setInterval(() => {
      const el = $("#ortho-timer");
      if (!el || !state.ortho) { clearInterval(state.timer); return; }
      const left = state.ortho.until - Date.now();
      el.textContent = left > 0 ? fmtLeft(left) : T("Şimdi ölç");
      el.classList.toggle("is-due", left <= 0);
      if (left <= 0) clearInterval(state.timer);
    }, 500);
  }

  // ---------- Değerlendirme ve hazırlık ----------
  function alertsHtml(r) {
    const items = r.alerts.map((a) => `<details class="finding finding--${esc(a.level)}"${a.level === "urgent" || a.level === "consult" ? " open" : ""}>
      <summary><span class="sev sev--${esc(a.level)}">${icon(LEVEL[a.level].icon)}${esc(T(LEVEL[a.level].label))}</span><span class="finding__title"><strong>${esc(a.title)}</strong></span></summary>
      <div class="finding__body">
        <p>${esc(a.detail)}</p>
        <p class="finding__meaning">${esc(a.action)}</p>
        ${a.id === "screening" && r.screening.reasons.length ? `<ul>${r.screening.reasons.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
        <p class="finding__source">${esc(T("Kaynak:"))} ${esc(a.source.short)} · <a href="https://doi.org/${esc(a.source.doi)}" target="_blank" rel="noopener">doi:${esc(a.source.doi)}</a></p>
      </div>
    </details>`).join("");
    return `<section class="care-section">
      <div class="section-head"><h2>Değerlendirme</h2></div>
      ${items ? `<div class="findings">${items}</div>` : `<div class="finding-ok">${icon("check")}<div><strong>Dikkat gerektiren bir bulgu yok</strong><span>Yılda en az bir kez ölçmeye devam et.</span></div></div>`}
    </section>`;
  }

  function setupHtml(r) {
    return `<section class="care-section">
      <div class="section-head"><h2>Hazırlık</h2></div>
      <ul class="rhythm-tips">
        <li><strong>Doğrulanmış alet:</strong> Üst koldan ölçen, doğruluğu bağımsız olarak test edilmiş bir alet kullan. Listeler: <a href="https://www.validatebp.org" target="_blank" rel="noopener">validatebp.org</a> ve <a href="https://www.stridebp.org" target="_blank" rel="noopener">stridebp.org</a>. Manşet koluna uygun boyda olmalı.</li>
        <li><strong>Bluetooth:</strong> Omron, Withings gibi aletlerin uygulamasında Apple Sağlık ya da Health Connect paylaşımını aç; ölçümler buraya kendiliğinden gelir.</li>
        <li><strong>Apple Watch tansiyon bildirimi:</strong> Series 9 ve sonrası ile Ultra 2'de, iPhone'da Sağlık uygulaması › Kalp › Tansiyon Bildirimleri'ni aç. Bu bildirim bir ölçüm değildir; geldiğinde 7 günlük ölçümü başlat.</li>
      </ul>
      <p class="disclaimer">${icon("info")}<span>${esc(r.limits)} ${esc(T("Kaynaklar:"))} ${r.sources.map((s) => `<a href="https://doi.org/${esc(s.doi)}" target="_blank" rel="noopener">${esc(s.short)}</a>`).join("; ")}.</span></p>
    </section>`;
  }

  // ---------- Etkileşim ----------
  const reportOf = (res) => res.report || res;
  document.addEventListener("click", async (e) => {
    const t = e.target;
    if (!(t instanceof Element) || !t.closest("#view-bp, [data-bp-open]")) return;
    if (t.closest("[data-bp-open]")) { B.showView("bp"); return; }
    if (t.closest("[data-bp-report]")) { window.open("/api/bp/report", "_blank", "noopener"); return; }
    if (t.closest("[data-bp-new]")) {
      state.formOpen = true;
      const f = $("#bp-form");
      if (!f) return;
      f.hidden = false;
      $("#bp-at").value = localInput();
      f.scrollIntoView({ behavior: "smooth", block: "center" });
      $("#bp-sys").focus();
      return;
    }
    if (t.closest("[data-bp-cancel]")) { state.formOpen = false; $("#bp-form").hidden = true; return; }
    try {
      if (t.closest("[data-bp-start]")) {
        state.report = await api("/api/bp/program", { method: "POST" });
        render();
        toast(T("7 günlük ölçüm başladı. Bugün sabah ya da akşam ilk ölçümünü yap."));
        return;
      }
      if (t.closest("[data-bp-stop]")) {
        if (!confirm(T("Program bitirilsin mi? Yeterli ölçüm varsa sonuç geçmişe kaydedilir."))) return;
        state.report = await api("/api/bp/program", { method: "DELETE" });
        render();
        return;
      }
      const del = t.closest("[data-del-bp]");
      if (del) {
        if (!confirm(T("Bu ölçüm silinsin mi?"))) return;
        state.report = await api(`/api/bp/readings/${encodeURIComponent(del.dataset.delBp)}`, { method: "DELETE" });
        render();
        return;
      }
      const delO = t.closest("[data-del-ortho]");
      if (delO) {
        if (!confirm(T("Bu test silinsin mi?"))) return;
        state.report = await api(`/api/bp/orthostatic/${encodeURIComponent(delO.dataset.delOrtho)}`, { method: "DELETE" });
        render();
        return;
      }
    } catch (err) { toast(err.message, "error"); return; }
    if (t.closest("[data-ortho-start]")) {
      state.ortho = { step: 0, values: {}, until: Date.now() + ORTHO_STEPS[0].wait * 1000 };
      render();
      tick();
      $("#ortho").scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (t.closest("[data-ortho-cancel]")) { state.ortho = null; clearInterval(state.timer); render(); return; }
    if (t.closest("[data-ortho-skip]")) { await finishOrtho(); }
  });

  async function finishOrtho() {
    const o = state.ortho;
    try {
      const res = await api("/api/bp/orthostatic", { method: "POST", body: { ...o.values, at: new Date(o.startedAt || Date.now()).toISOString() } });
      state.ortho = null;
      clearInterval(state.timer);
      state.report = res.report;
      render();
      toast(res.test.result.positive ? T("Test pozitif: ayağa kalkınca tansiyon düştü. Sonucu hekiminle paylaş.") : T("Belirgin düşüş yok."));
      $("#ortho")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (err) { toast(err.message, "error"); }
  }

  document.addEventListener("submit", async (e) => {
    if (e.target.id === "bp-form") {
      e.preventDefault();
      try {
        const res = await api("/api/bp/readings", { method: "POST", body: {
          sys: Number($("#bp-sys").value), dia: Number($("#bp-dia").value),
          pulse: $("#bp-pulse").value ? Number($("#bp-pulse").value) : null,
          at: $("#bp-at").value ? new Date($("#bp-at").value).toISOString() : new Date().toISOString(),
        } });
        state.report = reportOf(res);
        state.formOpen = false;
        render();
        toast(T("Ölçüm kaydedildi."));
      } catch (err) { toast(err.message, "error"); }
    }
    if (e.target.id === "ortho-form") {
      e.preventDefault();
      const o = state.ortho;
      const step = ORTHO_STEPS[o.step];
      o.values[step.key] = { sys: Number($("#o-sys").value), dia: Number($("#o-dia").value), pulse: $("#o-pulse").value ? Number($("#o-pulse").value) : null };
      if (o.step === 0) o.startedAt = Date.now();
      if (o.step === 2) { await finishOrtho(); return; }
      o.step += 1;
      o.until = Date.now() + ORTHO_STEPS[o.step].wait * 1000;
      render();
      tick();
      $("#ortho").scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });

  document.addEventListener("bk:view", (e) => { if (e.detail === "bp") load(true); });
  if (B.state.view === "bp") load(true);
})();
