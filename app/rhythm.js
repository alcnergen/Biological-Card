// Ritim takibi (sinüs bradikardisi): durum, 90 günlük nabız grafiği, belirti günlüğü,
// ilaç ve sınır ayarları, olası nedenler ve kardiyolog raporu.
// panel.js'in yardımcılarını window.Biyokart üzerinden kullanır.
(() => {
  "use strict";

  const B = window.Biyokart;
  if (!B) return;
  const { api, toast, esc, icon, nf } = B;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const T = (s, p) => I18N.t(s, p);

  const state = { report: null, loading: false, formOpen: false };
  const LEVEL = {
    urgent: { label: "Acil", icon: "alert" },
    consult: { label: "Hekime danış", icon: "alert" },
    watch: { label: "İzle", icon: "eye" },
    info: { label: "Bilgi", icon: "info" },
    ok: { label: "Takipte", icon: "check" },
  };
  const MATCH = {
    low: "Düşük nabızla aynı anda",
    borderline: "Sınırda nabız",
    normal: "O saatte nabız normaldi",
    nodata: "O saatte nabız verisi yok",
  };
  const bpm = (v) => (v == null ? "—" : `${nf(v)}`);
  const fmtDateTime = (iso) => new Date(iso).toLocaleString(I18N.locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const fmtDay = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString(I18N.locale, { day: "numeric", month: "short" });
  // datetime-local alanı için yerel saat
  const localInput = (date = new Date()) => {
    const p = (n) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}T${p(date.getHours())}:${p(date.getMinutes())}`;
  };

  async function load(force = false) {
    if (state.loading || (state.report && !force)) { if (state.report) render(); return; }
    state.loading = true;
    try {
      state.report = await api("/api/rhythm");
      render();
    } catch (err) {
      $("#rhythm-body").innerHTML = `<div class="empty"><h3>Yüklenemedi</h3><p>${esc(err.message)}</p></div>`;
    } finally { state.loading = false; }
  }

  function render() {
    const r = state.report;
    const body = $("#rhythm-body");
    if (!r) return;
    body.innerHTML = [statusHtml(r), statsHtml(r), chartHtml(r), alertsHtml(r), diaryHtml(r), causesHtml(r), settingsHtml(r), aboutHtml(r)].join("");
    wireChart();
  }

  // ---------- Durum ----------
  function statusHtml(r) {
    const lv = LEVEL[r.level] || LEVEL.ok;
    const top = r.alerts[0];
    return `<article class="rhythm-status rhythm-status--${esc(r.level)}">
      <span class="sev sev--${esc(r.level === "ok" ? "info" : r.level)}">${icon(lv.icon)}${esc(r.status)}</span>
      <div class="rhythm-status__text">
        <strong>${esc(top ? top.title : "Kılavuz ölçütlerine göre dikkat gerektiren bir bulgu yok")}</strong>
        <span>${esc(top ? top.action : "Belirti olursa kaydet; nabzın o saatteki değeriyle eşleştirilir.")}</span>
      </div>
      ${r.level === "urgent" && I18N.lang === "tr" ? `<a class="btn btn--primary" href="tel:112">${icon("phone")}112</a>` : ""}
    </article>`;
  }

  function statsHtml(r) {
    const s = r.summary;
    const tile = (label, value, unit, meta) => `<div class="stat"><div class="stat__label">${esc(label)}</div><div class="stat__value">${value}${unit ? `<small>${esc(unit)}</small>` : ""}</div><div class="stat__meta">${esc(meta)}</div></div>`;
    return `<div class="stats rhythm-stats">
      ${tile("Dinlenik nabız", bpm(s.rhr30), "bpm", "30 gün ortancası")}
      ${tile("Uyanıkken en düşük", bpm(s.awakeMin14), "bpm", "Son 14 gün")}
      ${tile("Uykuda en düşük", bpm(s.sleepMin14), "bpm", "Son 14 gün")}
      ${tile("Düşük nabız bildirimi", nf(s.lowHrEvents30), "", "Saatten, son 30 gün")}
    </div>`;
  }

  // ---------- Grafik: son 90 gün ----------
  // Telefonda dar bir çizim alanı kullanılır ki yazılar okunur boyutta kalsın
  let W = 720;
  const H = 220, P = { l: 34, r: 12, t: 12, b: 24 }, LO = 30, HI = 100;
  const LINES = [["rhr", "Dinlenik nabız", "s1"], ["awakeMin", "Uyanıkken en düşük", "s2"], ["sleepMin", "Uykuda en düşük", "s3"]];
  function chartHtml(r) {
    const se = r.series;
    if (!se.length) return "";
    W = window.innerWidth < 720 ? 380 : 720;
    const x = (i) => P.l + (i / Math.max(1, se.length - 1)) * (W - P.l - P.r);
    const y = (v) => P.t + (1 - (Math.min(HI, Math.max(LO, v)) - LO) / (HI - LO)) * (H - P.t - P.b);
    const grid = [40, 50, 60, 80, 100].map((v) => `<line class="grid" x1="${P.l}" x2="${W - P.r}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${P.l - 6}" y="${y(v) + 3.5}" text-anchor="end">${v}</text>`).join("");
    const lines = LINES.map(([k, , cls]) => {
      let d = "";
      let pen = false;
      se.forEach((s, i) => {
        if (s[k] == null) { pen = false; return; }
        d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(s[k]).toFixed(1)}`;
        pen = true;
      });
      return `<path class="line line--${cls}" d="${d}"/>`;
    }).join("");
    const idx = new Map(se.map((s, i) => [s.date, i]));
    const marks = r.symptoms.filter((s) => idx.has(s.hr.date)).map((s) => {
      const i = idx.get(s.hr.date);
      const v = s.hr.min ?? se[i].awakeMin ?? se[i].rhr ?? 60;
      return `<path class="rhythm-mark${s.match === "low" ? " rhythm-mark--low" : ""}" d="M${(x(i) - 5).toFixed(1)},${(y(v) - 15).toFixed(1)}h10l-5,8z"/>`;
    }).join("");
    const ticks = [0, Math.floor((se.length - 1) / 2), se.length - 1].filter((v, i, a) => a.indexOf(v) === i)
      .map((i) => `<text class="axis" x="${x(i)}" y="${H - 6}" text-anchor="${i === 0 ? "start" : i === se.length - 1 ? "end" : "middle"}">${esc(fmtDay(se[i].date))}</text>`).join("");
    return `<section class="care-section">
      <div class="section-head"><h2>Son 90 gün</h2><span class="muted-note">${esc(r.summary.hourlyDays ? T("Saatlik veri: {n} gün", { n: r.summary.hourlyDays }) : "Saatlik veri yok; yalnızca günlük değerler")}</span></div>
      <figure class="chart rhythm-chart">
        <div class="chart__legend">${LINES.map(([, label, cls]) => `<span><i class="sw sw--${cls}"></i>${esc(label)}</span>`).join("")}<span><i class="sw sw--limit"></i>${esc(T("Sınır {n}/dk", { n: r.threshold }))}</span><span><i class="sw sw--mark"></i>Belirti</span></div>
        <svg class="chart__svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(T("Son 90 günün nabız grafiği"))}" data-n="${se.length}">
          ${grid}
          <line class="limit" x1="${P.l}" x2="${W - P.r}" y1="${y(r.threshold)}" y2="${y(r.threshold)}"/>
          ${lines}${marks}${ticks}
          <line class="crosshair" x1="0" x2="0" y1="${P.t}" y2="${H - P.b}" style="display:none"/>
          <rect class="hit" x="${P.l}" y="0" width="${W - P.l - P.r}" height="${H}" tabindex="0" aria-label="Değerleri incelemek için ok tuşlarını kullan"/>
        </svg>
        <div class="chart__tip" hidden></div>
        <details class="chart__table"><summary>Tablo olarak gör</summary><table><thead><tr><th>Tarih</th>${LINES.map(([, l]) => `<th>${esc(l)}</th>`).join("")}<th>Bildirim</th></tr></thead><tbody>${
          [...se].reverse().map((s) => `<tr><td>${esc(fmtDay(s.date))}</td>${LINES.map(([k]) => `<td>${bpm(s[k])}</td>`).join("")}<td>${s.lowHrEvents || ""}</td></tr>`).join("")
        }</tbody></table></details>
        <p class="chart__note">Uyku ve uyanıklık saatleri saatin uyku kaydından alınır. Saatlik en düşük değer o saatteki ölçümlerin en düşüğüdür.</p>
      </figure>
    </section>`;
  }

  function wireChart() {
    const fig = $(".rhythm-chart");
    if (!fig) return;
    const se = state.report.series;
    const svg = $("svg", fig);
    const hit = $(".hit", svg);
    const cross = $(".crosshair", svg);
    const tip = $(".chart__tip", fig);
    const n = se.length;
    let idx = n - 1;
    const xOf = (i) => P.l + (i / Math.max(1, n - 1)) * (W - P.l - P.r);
    const show = (i) => {
      idx = Math.max(0, Math.min(n - 1, i));
      cross.setAttribute("x1", xOf(idx));
      cross.setAttribute("x2", xOf(idx));
      cross.style.display = "";
      const s = se[idx];
      tip.replaceChildren();
      const head = document.createElement("div");
      head.className = "chart__tip-head";
      head.textContent = fmtDay(s.date);
      tip.append(head);
      LINES.forEach(([k, label, cls]) => {
        const row = document.createElement("div");
        const sw = document.createElement("i");
        sw.className = `sw sw--${cls}`;
        const val = document.createElement("strong");
        val.textContent = s[k] == null ? T("veri yok") : `${nf(s[k])} bpm`;
        const lab = document.createElement("span");
        lab.textContent = T(label);
        row.append(sw, val, lab);
        tip.append(row);
      });
      const syms = state.report.symptoms.filter((x) => x.hr.date === s.date);
      if (syms.length) {
        const row = document.createElement("div");
        row.textContent = syms.map((x) => x.label).join(", ");
        tip.append(row);
      }
      tip.hidden = false;
      const box = svg.getBoundingClientRect();
      const figBox = fig.getBoundingClientRect();
      const px = box.left - figBox.left + (xOf(idx) / W) * box.width;
      const right = px + 14 + tip.offsetWidth < figBox.width - 8;
      tip.style.left = `${right ? px + 14 : Math.max(8, px - 14 - tip.offsetWidth)}px`;
      tip.style.top = `${box.top - figBox.top + 4}px`;
    };
    const hide = () => { cross.style.display = "none"; tip.hidden = true; };
    hit.addEventListener("pointermove", (e) => {
      const box = svg.getBoundingClientRect();
      const xv = ((e.clientX - box.left) / box.width) * W;
      show(Math.round(((xv - P.l) / (W - P.l - P.r)) * (n - 1)));
    });
    hit.addEventListener("pointerleave", hide);
    hit.addEventListener("focus", () => show(idx));
    hit.addEventListener("blur", hide);
    hit.addEventListener("keydown", (e) => {
      const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (d) { e.preventDefault(); show(idx + d); }
    });
  }

  // ---------- Değerlendirme ----------
  function alertsHtml(r) {
    const items = r.alerts.map((a) => `<details class="finding finding--${esc(a.level)}"${a.level === "urgent" || a.level === "consult" ? " open" : ""}>
      <summary>
        <span class="sev sev--${esc(a.level)}">${icon(LEVEL[a.level].icon)}${esc(T(LEVEL[a.level].label))}</span>
        <span class="finding__title"><strong>${esc(a.title)}</strong></span>
      </summary>
      <div class="finding__body">
        <p>${esc(a.detail)}</p>
        <p class="finding__meaning">${esc(a.action)}</p>
        ${a.source ? `<p class="finding__source">${esc(T("Kaynak:"))} ${esc(a.source.short)} · <a href="https://doi.org/${esc(a.source.doi)}" target="_blank" rel="noopener">doi:${esc(a.source.doi)}</a></p>` : ""}
      </div>
    </details>`).join("");
    return `<section class="care-section">
      <div class="section-head"><h2>Değerlendirme</h2></div>
      ${items ? `<div class="findings">${items}</div>` : `<div class="finding-ok">${icon("check")}<div><strong>Kılavuz ölçütlerine göre dikkat gerektiren bir bulgu yok</strong><span>Kılavuzlara göre belirtisiz sinüs bradikardisi tedavi gerektirmez. Belirti olursa kaydet.</span></div></div>`}
    </section>`;
  }

  // ---------- Belirti günlüğü ----------
  function diaryHtml(r) {
    const types = r.catalog.symptoms;
    const form = `<form class="rhythm-form" id="symptom-form"${state.formOpen ? "" : " hidden"}>
      <fieldset class="field">
        <legend class="label">Ne hissettin?</legend>
        <div class="filters" role="radiogroup">${types.map((t) => `<button class="chip" type="button" role="radio" aria-checked="false" data-symptom-type="${esc(t.key)}">${esc(t.label)}</button>`).join("")}</div>
      </fieldset>
      <div class="rhythm-form__row">
        <div class="field"><label for="symptom-at">Ne zaman?</label><input class="input" type="datetime-local" id="symptom-at" value="${localInput()}" max="${localInput()}"></div>
        <label class="check"><input type="checkbox" id="symptom-ecg"> Saatimde EKG kaydı aldım</label>
      </div>
      <div class="field"><label for="symptom-note">Not (isteğe bağlı)</label><input class="input" id="symptom-note" maxlength="500" placeholder="Ör. merdiven çıkarken, ayağa kalkınca"></div>
      <p class="rhythm-urgent" id="symptom-urgent" hidden>${icon("alert")}<span>Şu an bayıldıysan, bayılacak gibiysen ya da göğüs ağrın varsa önce <strong>112</strong>'yi ara.</span></p>
      <div class="rhythm-form__actions"><button class="btn btn--ghost" type="button" data-symptom-cancel>Vazgeç</button><button class="btn btn--primary" type="submit">Kaydet</button></div>
    </form>`;
    const item = (s) => `<li class="symptom symptom--${esc(s.match)}">
      <div class="symptom__main">
        <strong>${esc(s.label)}</strong>
        <span>${esc(fmtDateTime(s.at))}${s.ecg ? ` · ${esc(T("EKG kaydı var"))}` : ""}</span>
        ${s.note ? `<span class="symptom__note" title="${esc(s.note)}">${esc(s.note)}</span>` : ""}
      </div>
      <div class="symptom__hr">
        <strong>${s.hr.min != null ? `${nf(s.hr.min)}<small>bpm</small>` : "—"}</strong>
        <span>${esc(T(MATCH[s.match]))}</span>
      </div>
      <button class="icon-btn" type="button" data-del-symptom="${esc(s.id)}" aria-label="Bu belirtiyi sil">${icon("trash")}</button>
    </li>`;
    // En yeni 10 kayıt görünür; kalanı (en çok 100) açılır listede, tamamı kardiyolog raporunda
    const first = r.symptoms.slice(0, 10).map(item).join("");
    const rest = r.symptoms.slice(10, 110);
    const list = first + (rest.length ? `</ul><details class="bp-more"><summary>${esc(T("Önceki kayıtlar ({n})", { n: r.symptoms.length - 10 }))}</summary><ul class="symptoms">${rest.map(item).join("")}</ul>${r.symptoms.length > 110 ? `<p class="muted-note">${esc(T("En yeni 110 kayıt gösteriliyor; tamamı kardiyolog raporunda."))}</p>` : ""}</details><ul class="symptoms">` : "");
    return `<section class="care-section" id="symptoms">
      <div class="section-head"><h2>Belirti günlüğü</h2><button class="btn btn--primary btn--sm" type="button" data-symptom-new>${icon("plus")}Belirti kaydet</button></div>
      <p class="rhythm-lead">Kılavuzlarda tedavi kararını belirleyen şey, belirtinin düşük nabızla aynı anda olmasıdır. Belirti olduğunda kaydet; o saatteki nabzın otomatik eşleşir. Mümkünse saatinde EKG kaydı da al.</p>
      ${form}
      ${list ? `<ul class="symptoms">${list}</ul>` : `<div class="empty empty--inline"><p>Henüz belirti kaydı yok.</p></div>`}
    </section>`;
  }

  // ---------- Olası nedenler ----------
  function causesHtml(r) {
    if (!r.causes.length) return "";
    const items = r.causes.map((c) => `<li class="cause cause--${esc(c.kind)}">
      <strong>${esc(c.title)}</strong><span>${esc(c.detail)}</span>
      ${c.kind === "missing" ? `<button class="btn btn--ghost btn--sm" type="button" data-open-labs>${icon("flask")}Tahlil gir</button>` : ""}
    </li>`).join("");
    return `<section class="care-section">
      <div class="section-head"><h2>Olası nedenler</h2></div>
      <p class="rhythm-lead">Kılavuzlar, nabzı yavaşlatan ve tedavi edilebilen nedenlerin önce araştırılmasını ister: ilaçlar, tiroit, potasyum ve uyku apnesi.</p>
      <ul class="causes">${items}</ul>
    </section>`;
  }

  // ---------- Ayarlar: ilaçlar ve hekimin belirlediği sınır ----------
  function settingsHtml(r) {
    const st = r.settings;
    return `<section class="care-section">
      <div class="section-head"><h2>İlaçların ve sınırın</h2></div>
      <form class="rhythm-settings" id="rhythm-settings">
        <fieldset class="field">
          <legend class="label">Kullandığın, nabzı yavaşlatabilen ilaçlar</legend>
          <div class="med-list">${r.catalog.meds.map((m) => `<label class="check"><input type="checkbox" name="med" value="${esc(m.key)}"${st.meds.includes(m.key) ? " checked" : ""}> ${esc(m.label)}</label>`).join("")}</div>
        </fieldset>
        <div class="field"><label for="other-meds">Diğer ilaçlar (isteğe bağlı)</label><textarea class="input" id="other-meds" maxlength="300" rows="2">${esc(st.otherMeds)}</textarea></div>
        <div class="rhythm-form__row">
          <div class="field"><label for="awake-low">Uyanıkken nabız sınırı (bpm)</label><input class="input" type="number" id="awake-low" min="25" max="60" step="1" value="${st.awakeLow}"><small>Varsayılan 40. Kardiyoloğun başka bir sınır söylediyse onu yaz.</small></div>
          <label class="check"><input type="checkbox" id="doctor-set"${st.doctorSet ? " checked" : ""}> Bu sınırı hekimim belirledi</label>
        </div>
        <div class="field"><label for="doctor-note">Hekimimin önerisi (isteğe bağlı)</label><textarea class="input" id="doctor-note" maxlength="500" rows="3" placeholder="Ör. baş dönmesiyle birlikte 40'ın altındaysa ara">${esc(st.doctorNote)}</textarea></div>
        <p class="muted-note">Bu bilgiler yalnızca senin hesabında ve kardiyolog raporunda görünür. İlacının dozunu kendin değiştirme.</p>
        <div class="rhythm-form__actions"><button class="btn btn--primary" type="submit">Kaydet</button></div>
      </form>
    </section>`;
  }

  function aboutHtml(r) {
    return `<section class="care-section">
      <div class="section-head"><h2>Saatini hazırla</h2></div>
      <ul class="rhythm-tips">
        <li><strong>Apple Watch:</strong> iPhone'da Watch uygulaması › Kalp › Düşük Nabız bildirimini aç (40 ya da 50). Düzensiz Ritim bildirimlerini de aç.</li>
        <li><strong>Android saatler:</strong> Samsung Health, Fitbit ya da Pixel Watch uygulamasında düşük nabız ve düzensiz ritim bildirimlerini aç.</li>
        <li>Saati uykuda da tak; uyku ve uyanıklık ayrımı buna bağlı.</li>
        <li>Belirti olduğunda saatin EKG uygulamasıyla 30 saniyelik kayıt al ve kardiyoloğuna göster.</li>
      </ul>
      <p class="disclaimer">${icon("info")}<span>${esc(r.limits)} ${esc(T("Kaynaklar:"))} ${r.sources.map((s) => `<a href="https://doi.org/${esc(s.doi)}" target="_blank" rel="noopener">${esc(s.short)}</a>`).join("; ")}.</span></p>
    </section>`;
  }

  // ---------- Etkileşim ----------
  document.addEventListener("click", async (e) => {
    const t = e.target;
    if (!(t instanceof Element) || !t.closest("#view-rhythm, [data-rhythm-open]")) return;
    if (t.closest("[data-rhythm-open]")) { B.showView("rhythm"); return; }
    if (t.closest("[data-rhythm-report]")) { window.open("/api/rhythm/report", "_blank", "noopener"); return; }
    if (t.closest("[data-symptom-new]")) {
      state.formOpen = true;
      const f = $("#symptom-form");
      if (!f) return;
      f.hidden = false;
      $("#symptom-at").value = localInput();
      f.scrollIntoView({ behavior: "smooth", block: "center" });
      $("[data-symptom-type]", f)?.focus();
      return;
    }
    if (t.closest("[data-symptom-cancel]")) { state.formOpen = false; $("#symptom-form").hidden = true; return; }
    const type = t.closest("[data-symptom-type]");
    if (type) {
      $$("[data-symptom-type]").forEach((b) => b.setAttribute("aria-checked", String(b === type)));
      $("#symptom-urgent").hidden = !["syncope", "presyncope", "chestPain"].includes(type.dataset.symptomType);
      return;
    }
    const del = t.closest("[data-del-symptom]");
    if (del) {
      if (!confirm(T("Bu belirti kaydı silinsin mi?"))) return;
      try {
        state.report = await api(`/api/rhythm/symptoms/${encodeURIComponent(del.dataset.delSymptom)}`, { method: "DELETE" });
        render();
        toast(T("Belirti silindi."));
      } catch (err) { toast(err.message, "error"); }
    }
  });

  document.addEventListener("submit", async (e) => {
    if (e.target.id === "symptom-form") {
      e.preventDefault();
      const type = $("[data-symptom-type][aria-checked='true']")?.dataset.symptomType;
      if (!type) { toast(T("Bir belirti seç."), "error"); return; }
      const at = $("#symptom-at").value ? new Date($("#symptom-at").value).toISOString() : new Date().toISOString();
      try {
        const res = await api("/api/rhythm/symptoms", { method: "POST", body: { type, at, note: $("#symptom-note").value.trim(), ecg: $("#symptom-ecg").checked } });
        state.report = res.report;
        state.formOpen = false;
        render();
        const s = res.symptom;
        toast(s.hr.min != null ? T("Belirti kaydedildi · o saatte en düşük nabız {n} bpm", { n: s.hr.min }) : T("Belirti kaydedildi. Nabız verisi eşitlenince eşleşecek."));
      } catch (err) { toast(err.message, "error"); }
    }
    if (e.target.id === "rhythm-settings") {
      e.preventDefault();
      try {
        state.report = await api("/api/rhythm/settings", { method: "PUT", body: {
          meds: $$("input[name=med]:checked").map((i) => i.value),
          otherMeds: $("#other-meds").value.trim(),
          awakeLow: Number($("#awake-low").value),
          doctorSet: $("#doctor-set").checked,
          doctorNote: $("#doctor-note").value.trim(),
        } });
        render();
        toast(T("Kaydedildi."));
      } catch (err) { toast(err.message, "error"); }
    }
  });

  document.addEventListener("bk:view", (e) => { if (e.detail === "rhythm") load(true); });
  // Sağlık ekranı ve diğer modüller güncel raporu yeniden çizebilsin
  window.BiyokartRhythm = { reload: () => load(true) };
  if (B.state.view === "rhythm") load(true);
})();
