// Sağlık (biyolojik yaş, bulgular, grafikler, kan tahlilleri), beslenme koçu ve diyetisyen randevuları.
// panel.js'in yardımcılarını window.Biyokart üzerinden kullanır.
(() => {
  "use strict";

  const B = window.Biyokart;
  if (!B) return;
  const { api, toast, esc, icon, nf } = B;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  // Saatler kullanıcının kendi saat diliminde gösterilir (randevular dahil)
  const TZ = undefined;
  const fmtDay = (iso) => new Date(iso).toLocaleDateString(I18N.locale, { day: "numeric", month: "long", weekday: "long", timeZone: TZ });
  const fmtShortDay = (iso) => new Date(iso).toLocaleDateString(I18N.locale, { day: "numeric", month: "short", timeZone: TZ });
  const fmtTime = (iso) => new Date(iso).toLocaleTimeString(I18N.locale, { hour: "2-digit", minute: "2-digit", timeZone: TZ });
  const fmtDateOnly = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString(I18N.locale, { day: "numeric", month: "long", year: "numeric" });
  const localKey = (iso) => new Date(iso).toLocaleDateString("en-CA");
  const signed = (v, d = 1) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${nf(Math.abs(v), d)}`;
  const tl = (v) => (v == null ? "Ücret görüşmede" : `${nf(v)} ₺`);

  // "Bu nedir?" düğmesi: Ask Biyokart'ta kavramın kaynaklı açıklamasını açar (ask.js)
  const info = (topic, label) => `<button class="info-btn" type="button" data-ask-topic="${topic}" aria-label="${esc(label)} nedir?">?</button>`;
  const care = { summary: null, labs: null, nutrition: null, experts: null, appointments: null, conv: null, loaded: {} };

  // =========================================================================================
  // SAĞLIK
  // =========================================================================================
  const SEVERITY = {
    urgent: { label: "Acil", icon: "alert" },
    consult: { label: "Hekime danış", icon: "alert" },
    watch: { label: "İzle", icon: "eye" },
    info: { label: "Bilgi", icon: "info" },
  };

  async function loadHealth(force = false) {
    if (care.loaded.health && !force) return;
    care.loaded.health = true;
    try {
      const [summary, labs] = await Promise.all([api("/api/summary"), api("/api/labs")]);
      care.summary = summary;
      care.labs = labs;
      B.state.summary = summary;
      B.renderStats();
      renderHealth();
      renderEnergy();
    } catch (err) {
      care.loaded.health = false;
      $("#health-body").innerHTML = `<div class="empty"><h3>Yüklenemedi</h3><p>${esc(err.message)}</p></div>`;
    }
  }

  function renderHealth() {
    const s = care.summary;
    const body = $("#health-body");
    if (!s || s.empty) {
      body.innerHTML = `<div class="empty care-empty">
        <h3>Henüz sağlık verin yok</h3>
        <p>Telefon uygulamasıyla saatini bağla ya da Cihazlar sekmesinden veri ekle. Kan tahlilini şimdiden girebilirsin.</p>
        <div class="row-actions"><button class="btn btn--primary" type="button" data-goto="devices">${icon("watch")}Cihaz bağla</button><button class="btn btn--ghost" type="button" data-open-labs>${icon("flask")}Kan tahlili ekle</button></div>
      </div>${labsSectionHtml()}`;
      return;
    }
    body.innerHTML = [bioHeroHtml(s), factorsHtml(s), findingsHtml(s), rhythmEntryHtml(s), bpEntryHtml(s), trendsHtml(s), labsSectionHtml(), sourcesHtml(s)].join("");
    wireCharts(body);
  }

  function bioHeroHtml(s) {
    const b = s.bioAge;
    const age = s.profile.age;
    const younger = b.delta < 0;
    const missing = b.phenoMissing || [];
    const catalog = Object.fromEntries((care.labs?.catalog || []).map((m) => [m.key, m]));
    const pheno = b.phenoAge
      ? `<div class="bio-alt">
          <span class="bio-alt__label">Kan biyolojik yaşı (PhenoAge)</span>
          <strong>${nf(b.phenoAge.value, 1)} <small>yaş</small></strong>
          <span>${signed(b.phenoAge.delta)} yıl · 10 yıllık risk %${nf(b.phenoAge.mortality10y, 2)} · ${esc(fmtDateOnly(b.phenoAge.date))} tahlili</span>
        </div>`
      : `<div class="bio-alt bio-alt--cta">
          <span class="bio-alt__label">Kan biyolojik yaşı (PhenoAge)</span>
          <span>${missing.length === 9 ? "9 rutin kan değeriyle hesaplanır" : `${missing.length} değer eksik: ${missing.map((k) => esc(catalog[k]?.label || k)).join(", ")}`}</span>
          <button class="btn btn--ghost btn--sm" type="button" data-open-labs>${icon("flask")}Tahlil gir</button>
        </div>`;
    const life = b.lifestyle
      ? `<div class="bio-alt">
          <span class="bio-alt__label">Saat verisiyle tahmin</span>
          <strong>${nf(b.lifestyle.value, 1)} <small>yaş</small></strong>
          <span>${signed(b.lifestyle.delta)} yıl · ${b.factors.length} ölçüm, meta-analiz risk oranları</span>
        </div>`
      : "";
    return `<article class="bio-hero">
      <div class="bio-hero__main">
        <span class="tag">${esc(b.methodLabel)}</span> ${info("biologicalAge", "Biyolojik yaş")}
        <div class="bio-hero__value">${nf(b.value, 1)}<small>yaş</small></div>
        <p class="bio-hero__delta"><span class="${younger ? "up" : b.delta > 0 ? "down" : ""}">${b.delta === 0 ? "Takvim yaşınla aynı" : `${younger ? "▼" : "▲"} ${nf(Math.abs(b.delta), 1)} yıl ${younger ? "genç" : "yaşlı"}`}</span> · takvim yaşın ${nf(age)}${s.profile.ageKnown ? "" : " (varsayılan)"}</p>
        <p class="bio-hero__note">${b.method === "phenoage"
          ? "Son 12 aydaki tam kan paneliyle, Levine ve ark. (Aging, 2018) PhenoAge yöntemiyle hesaplandı. Bu yöntem 10 yıllık ölüm ve yaşa bağlı hastalık riskini takvim yaşından daha iyi öngörür."
          : "Saatinden gelen kondisyon, nabız, adım, uyku ve tansiyon verisinin büyük meta-analizlerdeki ölüm riskine etkisi yaş farkına çevrildi. Kan tahlili eklersen klinik olarak doğrulanmış PhenoAge'e geçer."}</p>
      </div>
      <div class="bio-hero__side">${pheno}${life}</div>
    </article>`;
  }

  const FACTOR_TOPIC = { vo2: "vo2", rhr: "rhr", sleep: "sleepDuration" };
  function factorsHtml(s) {
    const f = s.bioAge.factors;
    if (!f.length) return "";
    const max = Math.max(2, ...f.map((x) => Math.abs(x.years)));
    const rows = f.map((x) => {
      const w = (Math.abs(x.years) / max) * 50;
      const dir = x.years < 0 ? "neg" : "pos";
      return `<li class="factor">
        <div class="factor__head"><strong>${esc(x.label)}${FACTOR_TOPIC[x.key] ? ` ${info(FACTOR_TOPIC[x.key], x.label)}` : ""}</strong><span class="factor__val">${x.years === 0 ? "etkisiz" : `${signed(x.years)} yıl`}</span></div>
        <div class="factor__track" role="img" aria-label="${esc(x.label)}: ${x.years === 0 ? "etkisiz" : `${signed(x.years)} yıl`}">
          <span class="factor__zero"></span>
          ${x.years === 0 ? "" : `<span class="factor__bar factor__bar--${dir}" style="${dir === "neg" ? `right:50%` : `left:50%`};width:${w}%"></span>`}
        </div>
        <p class="factor__detail">${esc(x.detail)} <cite>${esc(x.source)}</cite></p>
      </li>`;
    }).join("");
    return `<section class="care-section">
      <div class="section-head"><h2>Seni gençleştiren ve yaşlandıran etkenler</h2></div>
      <div class="factor-legend"><span><i class="sw sw--neg"></i>Gençleştiriyor</span><span><i class="sw sw--pos"></i>Yaşlandırıyor</span><span class="muted-note">Yıl karşılığı = ln(risk oranı) ÷ 0,090 (Gompertz)</span></div>
      <ul class="factors">${rows}</ul>
    </section>`;
  }

  function findingsHtml(s) {
    const list = s.findings || [];
    const items = list.map((f) => {
      const sev = SEVERITY[f.severity] || SEVERITY.info;
      return `<details class="finding finding--${esc(f.severity)}"${f.severity === "urgent" || f.severity === "consult" ? " open" : ""}>
        <summary>
          <span class="sev sev--${esc(f.severity)}">${icon(sev.icon)}${sev.label}</span>
          <span class="finding__title"><strong>${esc(f.title)}</strong><small>${esc(f.area)}</small></span>
        </summary>
        <div class="finding__body">
          <p>${esc(f.detail)}</p>
          <p class="finding__meaning">${esc(f.meaning)}</p>
          <ul>${f.actions.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>
          ${f.id === "bradycardia" ? `<button class="btn btn--ghost btn--sm" type="button" data-rhythm-open>${icon("pulse")}Ritim takibini aç</button>` : ""}
          ${["hypertension", "bp-elevated", "bp-crisis"].includes(f.id) ? `<button class="btn btn--ghost btn--sm" type="button" data-bp-open>${icon("heart")}7 günlük ev ölçümünü aç</button>` : ""}
          <p class="finding__source">Kaynak: ${esc(f.source)}</p>
        </div>
      </details>`;
    }).join("");
    return `<section class="care-section">
      <div class="section-head"><h2>Klinik bulgular</h2><span class="muted-note">${list.length ? `${list.length} bulgu` : ""}</span></div>
      ${list.length ? `<div class="findings">${items}</div>` : `<div class="finding-ok">${icon("check")}<div><strong>Kılavuz eşiklerini aşan bir bulgu yok</strong><span>Nabız, ritim, tansiyon, oksijen, uyku ve kan değerlerin izlenen aralıklarda.</span></div></div>`}
      <p class="disclaimer">${icon("info")}<span>Biyokart tıbbi tanı koymaz. Bulgular yayımlanmış kılavuz eşiklerine göre otomatik üretilir ve bir hekimin değerlendirmesinin yerine geçmez. Göğüs ağrısı, bayılma, ani nefes darlığı ya da konuşma bozukluğu gibi belirtilerde <strong>112</strong>'yi ara.</span></p>
    </section>`;
  }

  // Ritim takibine giriş: kullanılıyorsa durumu, değilse kısa bir davet
  function rhythmEntryHtml(s) {
    const r = s.rhythm;
    if (!r) {
      return `<button class="rhythm-entry rhythm-entry--quiet" type="button" data-rhythm-open>
        <span class="method__icon">${icon("pulse")}</span>
        <span class="rhythm-entry__text"><strong>Ritim takibi</strong><span>Düşük nabız ya da bradikardi için belirti günlüğü, kılavuzlara dayalı uyarılar ve kardiyolog raporu.</span></span>
        <span class="rhythm-entry__go">Aç →</span>
      </button>`;
    }
    const sev = SEVERITY[r.level] || { label: r.status, icon: "check" };
    return `<button class="rhythm-entry rhythm-entry--${esc(r.level)}" type="button" data-rhythm-open>
      <span class="sev sev--${esc(r.level === "ok" ? "info" : r.level)}">${icon(r.level === "ok" ? "check" : sev.icon)}${esc(r.status)}</span>
      <span class="rhythm-entry__text"><strong>Ritim takibi</strong><span>${esc(r.top ? r.top.title : I18N.t("Dinlenik nabız {n} bpm · belirti kaydı {m}", { n: r.rhr30 ?? "—", m: r.symptoms90 }))}</span></span>
      <span class="rhythm-entry__go">Aç →</span>
    </button>`;
  }

  // Tansiyon ekranına giriş: program, son ölçüm ya da ölçüm çağrısı
  function bpEntryHtml(s) {
    const b = s.bp;
    const quiet = !b || (b.level === "ok" && !b.program && !b.last);
    const text = b?.top ? b.top.title
      : b?.program ? (b.program.complete ? I18N.t("7 günlük ölçüm tamamlandı") : I18N.t("7 günlük ölçüm · gün {d}/{n}", { d: b.program.day, n: b.program.days }))
        : b?.last ? I18N.t("Son ölçüm {v} mmHg", { v: `${b.last.sys}/${b.last.dia}` })
          : I18N.t("Saat tansiyon ölçmez. Manşetli aletle 7 günlük ev ölçümü, ortostatik test ve hekim raporu.");
    const sev = b && SEVERITY[b.level];
    return `<button class="rhythm-entry${quiet ? " rhythm-entry--quiet" : ` rhythm-entry--${esc(b.level)}`}" type="button" data-bp-open>
      ${quiet || !sev ? `<span class="method__icon">${icon("heart")}</span>` : `<span class="sev sev--${esc(b.level)}">${icon(sev.icon)}${esc(b.status)}</span>`}
      <span class="rhythm-entry__text"><strong>Tansiyon</strong><span>${esc(text)}</span></span>
      <span class="rhythm-entry__go">Aç →</span>
    </button>`;
  }

  // ---------- Grafikler ----------
  // Tek seri: mavi; tansiyon (iki seri): mavi + turuncu, açıklama ve uç etiketleriyle.
  const CHARTS = [
    { id: "rhr", topic: "rhr", title: "Dinlenik nabız", unit: "bpm", d: 0, band: [50, 70], bandLabel: "50–70 olağan", lowerBetter: true },
    { id: "hrv", topic: "hrv", title: "Kalp hızı değişkenliği (HRV)", unit: "ms", d: 0 },
    { id: "vo2", topic: "vo2", title: "VO₂ maks", unit: "ml/kg/dk", d: 1, refKey: "vo2Median" },
    { id: "steps", title: "Günlük adım", unit: "adım", d: 0, band: [7000, 12000], bandLabel: "7–12 bin fayda bölgesi" },
    { id: "sleep", topic: "sleepDuration", title: "Uyku süresi", unit: "saat", d: 1, band: [7, 9], bandLabel: "7–9 saat" },
    { id: "spo2", topic: "spo2", title: "Gece oksijen (SpO₂)", unit: "%", d: 1, band: [95, 100], bandLabel: "≥%95 olağan" },
    { id: "bp", title: "Tansiyon", unit: "mmHg", d: 0, multi: [["sbp", "Büyük (sistolik)", "s1"], ["dbp", "Küçük (diastolik)", "s2"]], refLines: [[130, "130"], [80, "80"]] },
  ];

  function trendsHtml(s) {
    const se = s.series;
    if (!se || !se.weeks?.length) return "";
    const charts = CHARTS.map((c) => {
      const series = c.multi ? c.multi.map(([k, label, cls]) => ({ key: k, label, cls, values: se[k] || [] })) : [{ key: c.id, label: c.title, cls: "s1", values: se[c.id] || [] }];
      if (!series.some((x) => x.values.some((v) => v != null))) return "";
      const last = series.map((x) => [...x.values].reverse().find((v) => v != null));
      const headline = c.multi ? `${nf(last[0])}/${nf(last[1])}` : nf(last[0], c.d);
      const ref = c.refKey && s.heart?.[c.refKey] != null ? { value: s.heart[c.refKey], label: `yaş ortancası ${nf(s.heart[c.refKey], 1)}` } : null;
      return `<figure class="chart" data-chart="${c.id}">
        <figcaption class="chart__head">
          <span class="chart__title">${esc(c.title)}${c.topic ? ` ${info(c.topic, c.title)}` : ""}</span>
          <span class="chart__value">${headline}<small>${esc(c.unit)} · son hafta</small></span>
        </figcaption>
        ${c.multi ? `<div class="chart__legend">${series.map((x) => `<span><i class="sw sw--${x.cls}"></i>${esc(x.label)}</span>`).join("")}</div>` : ""}
        ${chartSvg(se.weeks, series, c, ref)}
        <div class="chart__tip" hidden></div>
        <details class="chart__table"><summary>Tablo olarak gör</summary>${chartTable(se.weeks, series, c)}</details>
        ${c.bandLabel || ref ? `<p class="chart__note">${c.bandLabel ? `<i class="sw sw--band"></i>${esc(c.bandLabel)}` : ""}${ref ? ` <i class="sw sw--ref"></i>${esc(ref.label)}` : ""}</p>` : ""}
      </figure>`;
    }).join("");
    return `<section class="care-section">
      <div class="section-head"><h2>Eğilimler</h2><span class="muted-note">Haftalık ortalamalar · son ${se.weeks.length} hafta</span></div>
      <div class="charts">${charts}</div>
    </section>`;
  }

  const W = 320, H = 150, PAD = { l: 34, r: 12, t: 12, b: 22 };

  function niceDomain(vals, extra = []) {
    let lo = Math.min(...vals, ...extra);
    let hi = Math.max(...vals, ...extra);
    if (lo === hi) { lo -= 1; hi += 1; }
    const span = hi - lo;
    lo -= span * 0.12; hi += span * 0.12;
    const step = niceStep((hi - lo) / 3);
    return { lo: Math.floor(lo / step) * step, hi: Math.ceil(hi / step) * step, step };
  }
  function niceStep(raw) {
    const p = 10 ** Math.floor(Math.log10(raw));
    const n = raw / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
  }

  function chartSvg(weeks, series, c, ref) {
    const vals = series.flatMap((x) => x.values.filter((v) => v != null));
    const extra = [];
    if (ref) extra.push(ref.value);
    const dom = niceDomain(vals, extra);
    const x = (i) => PAD.l + (i / Math.max(1, weeks.length - 1)) * (W - PAD.l - PAD.r);
    const y = (v) => PAD.t + (1 - (v - dom.lo) / (dom.hi - dom.lo)) * (H - PAD.t - PAD.b);
    const clampY = (v) => y(Math.min(dom.hi, Math.max(dom.lo, v)));
    const grid = [];
    for (let v = dom.lo; v <= dom.hi + 1e-9; v += dom.step) {
      grid.push(`<line class="grid" x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${PAD.l - 6}" y="${y(v) + 3.5}" text-anchor="end">${compactNum(v)}</text>`);
    }
    const band = c.band ? `<rect class="band" x="${PAD.l}" width="${W - PAD.l - PAD.r}" y="${clampY(c.band[1])}" height="${Math.max(0, clampY(c.band[0]) - clampY(c.band[1]))}"/>` : "";
    const refs = [
      ...(ref ? [[ref.value]] : []),
      ...((c.refLines || []).filter(([v]) => v >= dom.lo && v <= dom.hi)),
    ].map(([v]) => `<line class="ref" x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(v)}" y2="${y(v)}"/>`).join("");
    const ticks = [0, Math.floor((weeks.length - 1) / 2), weeks.length - 1]
      .filter((v, i, a) => a.indexOf(v) === i)
      .map((i) => `<text class="axis" x="${x(i)}" y="${H - 6}" text-anchor="${i === 0 ? "start" : i === weeks.length - 1 ? "end" : "middle"}">${esc(fmtShortDay(`${weeks[i]}T12:00:00Z`))}</text>`).join("");
    const lines = series.map((s) => {
      let d = "";
      let pen = false;
      s.values.forEach((v, i) => {
        if (v == null) { pen = false; return; }
        d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
        pen = true;
      });
      const lastI = s.values.map((v, i) => (v != null ? i : -1)).filter((i) => i >= 0).pop();
      return `<path class="line line--${s.cls}" d="${d}"/>${lastI != null ? `<circle class="dot dot--${s.cls}" cx="${x(lastI)}" cy="${y(s.values[lastI])}" r="4"/>` : ""}`;
    }).join("");
    return `<svg class="chart__svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(c.title)} haftalık eğilim grafiği" data-weeks="${weeks.length}" data-pad-l="${PAD.l}" data-pad-r="${PAD.r}">
      ${band}${grid.join("")}${refs}${ticks}${lines}
      <line class="crosshair" x1="0" x2="0" y1="${PAD.t}" y2="${H - PAD.b}" style="display:none"/>
      <rect class="hit" x="${PAD.l}" y="0" width="${W - PAD.l - PAD.r}" height="${H}" tabindex="0" aria-label="Değerleri incelemek için ok tuşlarını kullan"/>
    </svg>`;
  }

  function compactNum(v) {
    if (Math.abs(v) >= 1000) return `${nf(v / 1000, v % 1000 ? 1 : 0)}b`;
    return nf(v, Number.isInteger(v) ? 0 : 1);
  }

  function chartTable(weeks, series, c) {
    return `<table><thead><tr><th>Hafta</th>${series.map((s) => `<th>${esc(s.label)}</th>`).join("")}</tr></thead><tbody>${
      weeks.map((w, i) => `<tr><td>${esc(fmtShortDay(`${w}T12:00:00Z`))}</td>${series.map((s) => `<td>${s.values[i] == null ? "—" : nf(s.values[i], c.d)}</td>`).join("")}</tr>`).reverse().join("")
    }</tbody></table>`;
  }

  function wireCharts(root) {
    $$(".chart", root).forEach((fig) => {
      const c = CHARTS.find((x) => x.id === fig.dataset.chart);
      const se = care.summary.series;
      const series = c.multi ? c.multi.map(([k, label, cls]) => ({ label, cls, values: se[k] })) : [{ label: c.title, cls: "s1", values: se[c.id] }];
      const svg = $("svg", fig);
      const hit = $(".hit", svg);
      const cross = $(".crosshair", svg);
      const tip = $(".chart__tip", fig);
      const n = se.weeks.length;
      let idx = n - 1;
      const xOf = (i) => PAD.l + (i / Math.max(1, n - 1)) * (W - PAD.l - PAD.r);
      const show = (i) => {
        idx = Math.max(0, Math.min(n - 1, i));
        cross.setAttribute("x1", xOf(idx));
        cross.setAttribute("x2", xOf(idx));
        cross.style.display = "";
        tip.replaceChildren();
        const head = document.createElement("div");
        head.className = "chart__tip-head";
        head.textContent = `${fmtShortDay(`${se.weeks[idx]}T12:00:00Z`)} haftası`;
        tip.append(head);
        series.forEach((s) => {
          const row = document.createElement("div");
          const sw = document.createElement("i");
          sw.className = `sw sw--${s.cls}`;
          const val = document.createElement("strong");
          val.textContent = s.values[idx] == null ? "veri yok" : `${nf(s.values[idx], c.d)} ${c.unit}`;
          const lab = document.createElement("span");
          lab.textContent = series.length > 1 ? s.label : "";
          row.append(sw, val, lab);
          tip.append(row);
        });
        tip.hidden = false;
        const box = svg.getBoundingClientRect();
        const figBox = fig.getBoundingClientRect();
        const px = box.left - figBox.left + (xOf(idx) / W) * box.width;
        // İpucu imlecin yanında durur, çizgiyi ve noktayı örtmez
        const right = px + 14 + tip.offsetWidth < figBox.width - 8;
        tip.style.left = `${right ? px + 14 : Math.max(8, px - 14 - tip.offsetWidth)}px`;
        tip.style.top = `${box.top - figBox.top + 4}px`;
      };
      const hide = () => { cross.style.display = "none"; tip.hidden = true; };
      hit.addEventListener("pointermove", (e) => {
        const box = svg.getBoundingClientRect();
        const xv = ((e.clientX - box.left) / box.width) * W;
        show(Math.round(((xv - PAD.l) / (W - PAD.l - PAD.r)) * (n - 1)));
      });
      hit.addEventListener("pointerleave", hide);
      hit.addEventListener("focus", () => show(idx));
      hit.addEventListener("blur", hide);
      hit.addEventListener("keydown", (e) => {
        const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (d) { e.preventDefault(); show(idx + d); }
      });
    });
  }

  // ---------- Enerji bankası ----------
  // Gece uykuyla dolan, gün içinde hareket ve stresle harcanan 0-100 arası enerji düzeyi.
  // Telefonda dar bir çizim alanı kullanılır ki yazılar okunur boyutta kalsın
  let ENERGY_W = 640;
  const ENERGY_H = 170, EP = { l: 30, r: 12, t: 10, b: 22 };
  const clock = (t) => { const m = ((Math.round(t) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };

  function renderEnergy() {
    const el = $("#energy-card");
    const e = care.summary && !care.summary.empty ? care.summary.energy : null;
    if (!e) { el.hidden = true; return; }
    ENERGY_W = window.innerWidth < 720 ? 360 : 640;
    const signedPts = (v, sign) => `${sign}${nf(Math.abs(v))}`;
    const items = [
      ["moon", "Uyku şarjı", e.charge.sleep, "+"],
      ["leaf", "Sakin anlar", e.charge.rest, "+"],
      ["age", "Uyanık kalmak", e.drain.base, "−"],
      ["bolt", "Hareket", e.drain.activity, "−"],
      ["pulse", "Stres yükü", e.drain.stress, "−"],
    ].filter(([, , v], i) => i < 3 || v >= 1);
    el.hidden = false;
    el.innerHTML = `
      <div class="energy__main">
        <div class="energy__head">
          <h2 id="energy-title">Enerji bankası ${info("energyBank", "Enerji bankası")}</h2>
          <span class="muted-note">${e.isToday ? `Bugün ${esc(e.until)} itibarıyla` : `${esc(new Date(`${e.date}T12:00:00Z`).toLocaleDateString(I18N.locale, { day: "numeric", month: "long" }))} · gün sonu`}</span>
        </div>
        <div class="energy__gauge">
          <div class="battery battery--${esc(e.status.key)}" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${e.level}" aria-label="Enerji düzeyi">
            <span class="battery__fill" style="width:${e.level}%"></span>
          </div>
          <div class="energy__value"><strong>%${nf(e.level)}</strong><span class="energy__status">${esc(e.status.label)}</span></div>
        </div>
        <p class="energy__sub">${I18N.lang === "en"
          ? `Woke up at ${esc(e.wakeAt)} with <strong>${nf(e.start)}%</strong>${e.forecast != null ? ` · <strong>${nf(e.forecast)}%</strong> by 22:00 at this pace` : ""}`
          : `${esc(e.wakeAt)}'de <strong>%${nf(e.start)}</strong> ile uyandın${e.forecast != null ? ` · bu tempoda 22:00'de <strong>%${nf(e.forecast)}</strong>` : ""}`}</p>
        <p class="energy__advice">${esc(e.advice)}</p>
        <ul class="energy__items">${items.map(([ic, label, v, sign]) => `<li><span class="energy__ic energy__ic--${sign === "+" ? "in" : "out"}">${icon(ic)}</span><span>${label}</span><strong>${signedPts(v, sign)}</strong></li>`).join("")}</ul>
      </div>
      <figure class="energy__chart chart" data-energy>
        ${energyChartSvg(e)}
        <div class="chart__tip" hidden></div>
        <figcaption class="chart__note"><i class="sw sw--s1"></i>Enerji düzeyi${e.forecast != null ? ' <i class="sw sw--ref"></i>tahmin' : ""}${e.mode === "daily" ? " · saatlik veri olmadığı için günlük toplamlardan yaklaşık" : ""}</figcaption>
        ${energyHistoryHtml(e.history)}
      </figure>`;
    wireEnergyChart(el, e);
  }

  function energyDomain(e) {
    const t0 = e.timeline[0].t;
    const tEnd = Math.max(e.timeline[e.timeline.length - 1].t, e.forecast != null ? 22 * 60 : 0);
    return { t0, t1: Math.max(tEnd, t0 + 60) };
  }

  function energyChartSvg(e) {
    const { t0, t1 } = energyDomain(e);
    const x = (t) => EP.l + ((t - t0) / (t1 - t0)) * (ENERGY_W - EP.l - EP.r);
    const y = (v) => EP.t + (1 - v / 100) * (ENERGY_H - EP.t - EP.b);
    const pts = e.timeline.map((p) => `${x(p.t).toFixed(1)},${y(p.level).toFixed(1)}`);
    const last = e.timeline[e.timeline.length - 1];
    const grid = [0, 25, 50, 75, 100].map((v) => `<line class="grid" x1="${EP.l}" x2="${ENERGY_W - EP.r}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${EP.l - 6}" y="${y(v) + 3.5}" text-anchor="end">${v}</text>`).join("");
    const ticks = [];
    const every = ENERGY_W < 500 ? 360 : 180;
    for (let t = Math.ceil(t0 / every) * every; t <= t1; t += every) ticks.push(`<text class="axis" x="${x(t)}" y="${ENERGY_H - 6}" text-anchor="middle">${clock(t)}</text>`);
    const fc = e.forecast != null ? `<line class="ref" x1="${x(last.t)}" y1="${y(last.level)}" x2="${x(22 * 60)}" y2="${y(e.forecast)}"/>` : "";
    return `<svg class="chart__svg" viewBox="0 0 ${ENERGY_W} ${ENERGY_H}" role="img" aria-label="Gün içindeki enerji düzeyi: ${esc(e.wakeAt)}'de %${e.start}, şu an %${e.level}">
      ${grid}${ticks.join("")}
      <path class="area" d="M${x(e.timeline[0].t)},${y(0)}L${pts.join("L")}L${x(last.t)},${y(0)}Z"/>
      <path class="line line--s1" d="M${pts.join("L")}"/>
      ${fc}
      <circle class="dot dot--s1" cx="${x(last.t)}" cy="${y(last.level)}" r="5"/>
      <line class="crosshair" x1="0" x2="0" y1="${EP.t}" y2="${ENERGY_H - EP.b}" style="display:none"/>
      <rect class="hit" x="${EP.l}" y="0" width="${ENERGY_W - EP.l - EP.r}" height="${ENERGY_H}" tabindex="0" aria-label="Saatleri incelemek için ok tuşlarını kullan"/>
    </svg>`;
  }

  function wireEnergyChart(root, e) {
    const fig = $("[data-energy]", root);
    const svg = $("svg", fig);
    const hit = $(".hit", svg);
    const cross = $(".crosshair", svg);
    const tip = $(".chart__tip", fig);
    const { t0, t1 } = energyDomain(e);
    const tl = e.timeline;
    let idx = tl.length - 1;
    const xOf = (t) => EP.l + ((t - t0) / (t1 - t0)) * (ENERGY_W - EP.l - EP.r);
    const show = (i) => {
      idx = Math.max(0, Math.min(tl.length - 1, i));
      const p = tl[idx];
      cross.setAttribute("x1", xOf(p.t));
      cross.setAttribute("x2", xOf(p.t));
      cross.style.display = "";
      tip.replaceChildren();
      const head = document.createElement("div");
      head.className = "chart__tip-head";
      head.textContent = p.time;
      const row = document.createElement("div");
      const sw = document.createElement("i");
      sw.className = "sw sw--s1";
      const val = document.createElement("strong");
      val.textContent = `%${p.level}`;
      row.append(sw, val);
      tip.append(head, row);
      tip.hidden = false;
      const box = svg.getBoundingClientRect();
      const figBox = fig.getBoundingClientRect();
      const px = box.left - figBox.left + (xOf(p.t) / ENERGY_W) * box.width;
      tip.style.left = `${px + 14 + tip.offsetWidth < figBox.width - 8 ? px + 14 : Math.max(8, px - 14 - tip.offsetWidth)}px`;
      tip.style.top = `${box.top - figBox.top + 4}px`;
    };
    const hide = () => { cross.style.display = "none"; tip.hidden = true; };
    hit.addEventListener("pointermove", (ev) => {
      const box = svg.getBoundingClientRect();
      const t = t0 + ((((ev.clientX - box.left) / box.width) * ENERGY_W - EP.l) / (ENERGY_W - EP.l - EP.r)) * (t1 - t0);
      let best = 0;
      tl.forEach((p, i) => { if (Math.abs(p.t - t) < Math.abs(tl[best].t - t)) best = i; });
      show(best);
    });
    hit.addEventListener("pointerleave", hide);
    hit.addEventListener("focus", () => show(idx));
    hit.addEventListener("blur", hide);
    hit.addEventListener("keydown", (ev) => {
      const d = { ArrowRight: 1, ArrowLeft: -1 }[ev.key];
      if (d) { ev.preventDefault(); show(idx + d); }
    });
  }

  // Son 15 gün: sabah dolumu → gün sonu (dambıl çizimi)
  function energyHistoryHtml(history) {
    if (!history || history.length < 3) return "";
    const W = ENERGY_W, H = ENERGY_W < 500 ? 110 : 92, L = 30, R = 12, T = 8, Bm = 18;
    const labelEvery = W < 500 ? 5 : 3;
    const step = (W - L - R) / history.length;
    const y = (v) => T + (1 - v / 100) * (H - T - Bm);
    const marks = history.map((d, i) => {
      const cx = L + step * (i + 0.5);
      const day = new Date(`${d.date}T12:00:00Z`).toLocaleDateString(I18N.locale, { day: "numeric", month: "short" });
      return `<g class="dumbbell"><title>${esc(day)}: sabah %${d.start} → gün sonu %${d.end}</title>
        <line x1="${cx}" x2="${cx}" y1="${y(d.start)}" y2="${y(d.end)}"/>
        <circle class="dumbbell__start" cx="${cx}" cy="${y(d.start)}" r="4"/>
        <circle class="dumbbell__end" cx="${cx}" cy="${y(d.end)}" r="4"/>
        ${(history.length - 1 - i) % labelEvery === 0 ? `<text class="axis" x="${cx}" y="${H - 4}" text-anchor="middle">${esc(day)}</text>` : ""}
      </g>`;
    }).join("");
    const grid = [0, 50, 100].map((v) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${L - 6}" y="${y(v) + 3.5}" text-anchor="end">${v}</text>`).join("");
    return `<div class="energy__history">
      <div class="chart__legend"><span><i class="sw sw--s1"></i>Sabah (uyanınca)</span><span><i class="sw sw--hollow"></i>Gün sonu</span></div>
      <svg class="chart__svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Son ${history.length} günün sabah ve gün sonu enerji düzeyleri">${grid}${marks}</svg>
      <details class="chart__table"><summary>Tablo olarak gör</summary><table><thead><tr><th>Gün</th><th>Sabah</th><th>Gün sonu</th></tr></thead><tbody>${
        [...history].reverse().map((d) => `<tr><td>${esc(new Date(`${d.date}T12:00:00Z`).toLocaleDateString(I18N.locale, { day: "numeric", month: "short" }))}</td><td>%${d.start}</td><td>%${d.end}</td></tr>`).join("")
      }</tbody></table></details>
    </div>`;
  }

  // ---------- Kan tahlilleri ----------
  function labsSectionHtml() {
    const labs = care.labs?.labs || [];
    const catalog = Object.fromEntries((care.labs?.catalog || []).map((m) => [m.key, m]));
    const FLAG = { high: "Yüksek", low: "Düşük", normal: "Normal" };
    const items = labs.map((l) => `<article class="lab">
      <header class="lab__head">
        <div><strong>${esc(fmtDateOnly(l.date))}</strong>${l.note ? `<small>${esc(l.note)}</small>` : ""}</div>
        <button class="icon-btn" type="button" data-del-lab="${esc(l.id)}" aria-label="Bu tahlili sil">${icon("trash")}</button>
      </header>
      <table class="lab__table"><tbody>${Object.entries(l.values).map(([k, v]) => {
        const m = catalog[k];
        const f = l.flags[k];
        return `<tr><th>${esc(m?.label || k)}</th><td>${nf(v, v < 10 ? 2 : v < 100 ? 1 : 0)} <small>${esc(m?.unit || "")}</small></td><td>${f && f !== "normal" ? `<span class="flag flag--${f}">${f === "high" ? "▲" : "▼"} ${I18N.t(FLAG[f])}</span>` : `<span class="flag">Normal</span>`}</td><td class="lab__range">${m ? `${nf(m.range[0], m.range[0] < 10 ? 1 : 0)}–${nf(m.range[1], m.range[1] < 10 ? 1 : 0)}` : ""}</td></tr>`;
      }).join("")}</tbody></table>
    </article>`).join("");
    return `<section class="care-section" id="labs-section">
      <div class="section-head"><h2>Kan tahlillerin</h2><button class="link-btn" type="button" data-open-labs>+ Yeni tahlil</button></div>
      ${labs.length ? `<div class="labs">${items}</div><p class="muted-note">Aralıklar genel erişkin referanslarıdır; raporundaki laboratuvar aralığı esas alınır.</p>`
        : `<div class="empty"><h3>Henüz tahlil yok</h3><p>Son kan tahlilinden albümin, kreatinin, açlık şekeri, CRP, lenfosit %, MCV, RDW, ALP ve lökosit değerlerini girersen biyolojik yaşın kan değerlerinden hesaplanır.</p></div>`}
    </section>`;
  }

  function sourcesHtml(s) {
    const list = Object.values(s.sources || {});
    if (!list.length) return "";
    return `<section class="care-section">
      <details class="sources"><summary>Bilimsel kaynaklar (${list.length})</summary>
        <ol>${list.map((x) => `<li><strong>${esc(x.short)}</strong> — ${esc(x.title)}. <a href="https://doi.org/${esc(x.doi)}" target="_blank" rel="noopener">doi:${esc(x.doi)}</a></li>`).join("")}</ol>
        <p class="muted-note">Klinik bulgu eşikleri her bulgunun altında adıyla belirtilen güncel kılavuzlardan alınmıştır.</p>
      </details>
    </section>`;
  }

  // Tahlil girişi
  const labsDialog = $("#labs-dialog");
  async function openLabs() {
    if (!care.labs) {
      try { care.labs = await api("/api/labs"); } catch (err) { toast(err.message, "error"); return; }
    }
    const groups = {};
    for (const m of care.labs.catalog) (groups[m.group] ||= []).push(m);
    const phenoGroup = care.labs.catalog.find((m) => m.groupKey === "PhenoAge paneli")?.group;
    $("#labs-fields").innerHTML = Object.entries(groups).map(([g, items], gi) => `<fieldset class="lab-group"${gi > 0 ? "" : ' data-primary'}>
      <legend>${esc(g)}${g === phenoGroup ? ' <span class="tag">Biyolojik yaş</span>' : ""}</legend>
      <div class="lab-grid">${items.map((m) => `<div class="field">
        <label for="lab-${m.key}">${esc(m.label)}</label>
        <div class="unit-input unit-input--select">
          <input class="input" id="lab-${m.key}" data-lab="${m.key}" type="text" inputmode="decimal" autocomplete="off" placeholder="${esc(`${nf(m.range[0], m.range[0] < 10 ? 1 : 0)}–${nf(m.range[1], m.range[1] < 10 ? 1 : 0)}`)}">
          ${Object.keys(m.units).length > 1
            ? `<select data-unit="${m.key}" aria-label="${esc(m.label)} birimi">${Object.keys(m.units).map((u) => `<option${u === m.unit ? " selected" : ""}>${esc(u)}</option>`).join("")}</select>`
            : `<span>${esc(m.unit)}</span>`}
        </div>
      </div>`).join("")}</div>
    </fieldset>`).join("");
    $("#lab-date").value = new Date().toLocaleDateString("en-CA");
    $("#lab-date").max = $("#lab-date").value;
    $("#lab-note").value = "";
    $("#labs-error").hidden = true;
    $("#lab-reader").hidden = !care.labs.reader;
    $("#lab-drop").hidden = false;
    $("#lab-reading").hidden = true;
    $("#lab-result").hidden = true;
    $("#lab-file").value = "";
    labDraft = null;
    updateLabCount();
    labsDialog.showModal();
  }

  // ---------- Yapay zekâ ile rapor okuma ----------
  // Sunucu raporu okuyup bir taslak döner; değerler forma doldurulur, kullanıcı kontrol edip kaydeder.
  let labDraft = null;
  async function readLabReport(file) {
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) { toast("Dosya 15 MB'tan büyük.", "error"); return; }
    $("#lab-drop").hidden = true;
    $("#lab-result").hidden = true;
    $("#lab-reading").hidden = false;
    $("#labs-submit").disabled = true;
    const started = Date.now();
    const tick = setInterval(() => {
      const s = Math.round((Date.now() - started) / 1000);
      $("#lab-reading-sub").textContent = s < 8 ? "Rapor sayfaları okunuyor…" : s < 20 ? "Değerler kataloğa eşleniyor ve birimler kontrol ediliyor…" : `Neredeyse bitti… (${s} sn)`;
    }, 1000);
    try {
      const res = await fetch("/api/labs/read", { method: "POST", headers: { "X-Biyokart": "1", ...I18N.headers(), "Content-Type": file.type || "application/octet-stream" }, body: file, credentials: "same-origin" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Rapor okunamadı.");
      labDraft = data.draft;
      applyLabDraft(labDraft);
    } catch (err) {
      $("#lab-drop").hidden = false;
      $("#lab-result").hidden = false;
      $("#lab-result").className = "lab-result lab-result--error";
      $("#lab-result").innerHTML = `${icon("alert")}<div><strong>Okunamadı</strong><span>${esc(err.message)}</span></div>`;
    } finally {
      clearInterval(tick);
      $("#lab-reading").hidden = true;
      $("#labs-submit").disabled = false;
      $("#lab-file").value = "";
    }
  }

  const fmtInput = (v) => String(v).replace(".", ",");
  function applyLabDraft(d) {
    $$(".lab-grid .field").forEach((f) => f.classList.remove("is-ai", "is-warn"));
    $$(".lab-grid .field-note").forEach((n) => n.remove());
    $$("[data-unit] option[value='']").forEach((o) => o.remove());
    let filled = 0;
    const warn = [];
    for (const item of d.items) {
      const input = $(`[data-lab="${item.key}"]`);
      if (!input) continue;
      input.value = fmtInput(item.value);
      const sel = $(`[data-unit="${item.key}"]`);
      if (sel && item.unit) sel.value = item.unit;
      // Birimi tanınmadıysa varsayılan birimle sessizce kaydedilmesin: kullanıcı seçmeli
      if (sel && item.status === "unit") {
        sel.insertAdjacentHTML("afterbegin", '<option value="" disabled>Birim?</option>');
        sel.value = "";
      }
      if (!sel && item.status === "unit") input.value = "";
      const field = input.closest(".field");
      field.classList.add("is-ai");
      const notes = [];
      if (item.qualifier) notes.push(`Raporda "${item.qualifier}${fmtInput(item.value)}" yazıyor`);
      if (item.status === "unit") {
        notes.push(sel ? `Birimi tanınmadı (raporda: ${item.unitInReport || "yok"}); doğru birimi seç` : `Raporda ${fmtInput(item.value)} ${item.unitInReport || ""} yazıyor; ${$(`[data-lab="${item.key}"]`).closest(".unit-input").querySelector("span")?.textContent || "bu birime"} çevirip gir`);
        warn.push(item.label);
      }
      if (item.status === "implausible") { notes.push("Değer bu birimle olağandışı; raporla karşılaştır"); warn.push(item.label); }
      if (notes.length) {
        if (item.status !== "ok") field.classList.add("is-warn");
        field.insertAdjacentHTML("beforeend", `<small class="field-note">${esc(notes.join(" · "))}</small>`);
      }
      filled++;
    }
    if (d.date) $("#lab-date").value = d.date;
    if (d.laboratory && !$("#lab-note").value) $("#lab-note").value = d.laboratory;
    // Klinikteki nabız dinlenik nabız sayılmaz; rapordan yalnızca tansiyon alınır
    const v = d.vitals.find((x) => x.sbp && x.dbp);
    $("#lab-result").className = "lab-result";
    $("#lab-result").innerHTML = `${icon("check")}<div>
      <strong>${filled} değer dolduruldu${warn.length ? ` · ${warn.length} değeri kontrol et` : ""}</strong>
      <span>${esc(d.summary)}${d.date ? ` Tarih: ${esc(fmtDateOnly(d.date))}.` : " Raporda tarih bulunamadı; tarihi kontrol et."} Kaydetmeden önce değerleri raporla karşılaştır.</span>
      ${v ? `<label class="check"><input type="checkbox" id="lab-vitals" checked> Rapordaki tansiyonu (${v.sbp}/${v.dbp} mmHg) ölçümlerime de ekle</label>` : ""}
      ${d.other.length ? `<details><summary>Biyokart'ın şimdilik kullanmadığı ${d.other.length} sonuç</summary><ul>${d.other.map((o) => `<li>${esc(o.name)}: ${esc(o.value)} ${esc(o.unit || "")}</li>`).join("")}</ul></details>` : ""}
      <button class="link-btn" type="button" id="lab-reupload">Başka rapor yükle</button>
    </div>`;
    $("#lab-result").hidden = false;
    $("#lab-drop").hidden = true;
    updateLabCount();
    $(".lab-grid .field.is-warn input, .lab-grid .field.is-ai input")?.closest(".lab-group")?.scrollIntoView({ block: "nearest" });
  }

  $("#lab-file").addEventListener("change", (e) => readLabReport(e.target.files[0]));
  const drop = $("#lab-drop");
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("is-over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("is-over"));
  drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("is-over"); readLabReport(e.dataTransfer.files[0]); });
  $("#lab-result").addEventListener("click", (e) => {
    if (e.target.closest("#lab-reupload")) { $("#lab-drop").hidden = false; $("#lab-file").click(); }
  });
  function updateLabCount() {
    const n = $$("[data-lab]").filter((i) => i.value.trim()).length;
    const pheno = care.labs.catalog.filter((m) => m.groupKey === "PhenoAge paneli").map((m) => m.key);
    const pn = pheno.filter((k) => $(`[data-lab="${k}"]`)?.value.trim()).length;
    $("#labs-count").textContent = `${n} değer · PhenoAge ${pn}/9`;
  }
  $("#labs-fields").addEventListener("input", updateLabCount);
  $("#labs-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const values = {};
    for (const input of $$("[data-lab]")) {
      const v = input.value.trim();
      if (!v) continue;
      const unitSel = $(`[data-unit="${input.dataset.lab}"]`);
      if (unitSel && !unitSel.value) {
        $("#labs-error").textContent = `${input.closest(".field").querySelector("label").textContent}: birimi seç.`;
        $("#labs-error").hidden = false;
        unitSel.focus();
        return;
      }
      values[input.dataset.lab] = { value: v, unit: unitSel ? unitSel.value : undefined };
    }
    const btn = $("#labs-submit");
    btn.disabled = true;
    const vitals = labDraft && $("#lab-vitals")?.checked ? labDraft.vitals.find((x) => x.sbp && x.dbp) : null;
    try {
      if (Object.keys(values).length || !vitals) {
        await api("/api/labs", { method: "POST", body: { date: $("#lab-date").value, note: $("#lab-note").value, values } });
      }
      if (vitals) {
        await api("/api/health/manual", { method: "POST", body: { date: vitals.date || $("#lab-date").value, sbp: vitals.sbp, dbp: vitals.dbp } });
      }
      labsDialog.close();
      toast(vitals ? "Tahlil ve ölçümler kaydedildi." : "Tahlil kaydedildi.");
      await loadHealth(true);
      // Ritim takibinden açıldıysa orada kal (TSH ve potasyum oraya da yansır)
      if (B.state.view === "rhythm") window.BiyokartRhythm?.reload();
      else B.showView("health");
    } catch (err) {
      $("#labs-error").textContent = err.message;
      $("#labs-error").hidden = false;
    } finally { btn.disabled = false; }
  });

  // =========================================================================================
  // BESLENME (danışan)
  // =========================================================================================
  async function loadNutrition(force = false) {
    if (care.loaded.nutrition && !force) return;
    care.loaded.nutrition = true;
    try {
      if (B.state.user?.role === "dietitian") return await loadExpert();
      const [nutrition, experts, appts, billing] = await Promise.all([api("/api/nutrition"), api("/api/experts"), api("/api/appointments"), api("/api/billing")]);
      Object.assign(care, { nutrition, experts: experts.experts, appointments: appts.appointments, billing });
      renderNutrition();
    } catch (err) {
      care.loaded.nutrition = false;
      $("#nutrition-body").innerHTML = `<div class="empty"><h3>Yüklenemedi</h3><p>${esc(err.message)}</p></div>`;
    }
  }

  function renderNutrition() {
    $("#nutrition-body").innerHTML = `<div class="page-head">
        <div><h1>Beslenme</h1><p>Verilerini bilen beslenme koçu ve diyetisyen randevuların.</p></div>
      </div>
      <div class="nutri">
        <section class="coach" id="coach">${coachHtml()}</section>
        <aside class="nutri__side">
          <section class="care-card"><h2>${icon("calendar")}Diyetisyen</h2><div id="experts">${expertsHtml()}</div></section>
          <section class="care-card"><h2>Randevularım</h2><div id="my-appts">${myApptsHtml()}</div></section>
        </aside>
      </div>`;
    if (care.conv) renderMessages();
  }

  function coachHtml() {
    const n = care.nutrition;
    if (!n.pro) {
      return `<div class="paywall">
        <span class="tag">Biyokart Pro</span>
        <h2>Kişisel beslenme koçun</h2>
        <p>Biyolojik yaşını, kan tahlillerini, tansiyonunu ve uykunu bilen bir koç: ne yemen gerektiğini senin verilerine göre anlatır, haftalık menü ve alışveriş listesi hazırlar, gerektiğinde diyetisyenle randevu önerir.</p>
        <ul class="paywall__list">
          <li>${icon("check")}Kan değerlerine göre (LDL, şeker, D vitamini, demir…) öneriler</li>
          <li>${icon("check")}Saat verinle uyumlu protein ve enerji hedefleri</li>
          <li>${icon("check")}Türk mutfağından pratik menüler ve alışveriş listesi</li>
          <li>${icon("check")}Diyetisyen randevusuna tek dokunuşla geçiş</li>
        </ul>
        <div class="paywall__buy"><strong>${nf(care.billing.priceTRY)} ₺<small>/ay</small></strong><button class="btn btn--primary" type="button" id="buy-pro">Pro'ya geç</button></div>
        <p class="muted-note">${care.billing.testMode ? "Test modu: ödeme alınmaz, 30 günlük Pro açılır." : "Uygulama içi satın alma yakında."}</p>
      </div>`;
    }
    if (!n.enabled) {
      return `<div class="empty"><h3>Koç bu sunucuda kapalı</h3><p>Beslenme koçunun çalışması için sunucu yöneticisinin <code>ANTHROPIC_API_KEY</code> ortam değişkenini tanımlaması gerekiyor.</p></div>`;
    }
    const convs = n.conversations || [];
    return `<div class="coach__bar">
        <select id="conv-select" aria-label="Sohbet seç"><option value="">Yeni sohbet</option>${convs.map((c) => `<option value="${esc(c.id)}"${care.conv?.id === c.id ? " selected" : ""}>${esc(c.title)}</option>`).join("")}</select>
        <button class="icon-btn" type="button" id="conv-delete" aria-label="Sohbeti sil"${care.conv?.id ? "" : " hidden"}>${icon("trash")}</button>
      </div>
      <div class="coach__log" id="coach-log" aria-live="polite">${care.conv ? "" : welcomeHtml()}</div>
      <form class="coach__form" id="coach-form">
        <textarea id="coach-input" rows="1" maxlength="4000" placeholder="Örn. LDL'im yüksek, kahvaltıda ne yemeliyim?" aria-label="Koça mesaj"></textarea>
        <button class="btn btn--primary" type="submit" id="coach-send" aria-label="Gönder">${icon("send")}</button>
      </form>
      <p class="coach__fine">Koç tıbbi tanı koymaz, ilaç önermez. Bir hastalığın varsa planını diyetisyen ya da hekiminle yap.</p>`;
  }

  const SUGGEST = [
    "Kan tahlilime göre neleri değiştirmeliyim?",
    "Bana 3 günlük Akdeniz tipi menü hazırla",
    "Tansiyonum için tuzu nasıl azaltırım?",
    "Antrenman günleri ne kadar protein almalıyım?",
  ];
  const welcomeHtml = () => `<div class="coach__welcome">
      <span class="coach__avatar">${icon("leaf")}</span>
      <h3>Merhaba! Verilerine baktım ve hazırım.</h3>
      <p>Saat verin, kan tahlillerin ve bulgularınla sana uygun bir beslenme planı konuşabiliriz.</p>
      <div class="suggest">${SUGGEST.map((q) => `<button class="chip" type="button" data-suggest="${esc(q)}">${esc(q)}</button>`).join("")}</div>
    </div>`;

  // Basit ve güvenli markdown: önce kaçış, sonra kalın/liste/başlık
  B.md = (text) => md(text);
  function md(text) {
    const lines = esc(text).split(/\n/);
    let html = "";
    let list = null;
    const inline = (s) => s.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, "$1<em>$2</em>");
    const close = () => { if (list) { html += `</${list}>`; list = null; } };
    for (const raw of lines) {
      const line = raw.trimEnd();
      let m;
      if ((m = line.match(/^\s*[-•*]\s+(.*)/))) { if (list !== "ul") { close(); html += "<ul>"; list = "ul"; } html += `<li>${inline(m[1])}</li>`; }
      else if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) { if (list !== "ol") { close(); html += "<ol>"; list = "ol"; } html += `<li>${inline(m[1])}</li>`; }
      else if ((m = line.match(/^#{1,4}\s+(.*)/))) { close(); html += `<h4>${inline(m[1])}</h4>`; }
      else if (!line.trim()) close();
      else if (/^\|.*\|$/.test(line.trim())) { close(); if (!/^\|[\s:|-]+\|$/.test(line.trim())) html += `<p class="md-row">${inline(line.trim().slice(1, -1).split("|").map((c) => c.trim()).join(" · "))}</p>`; }
      else { close(); html += `<p>${inline(line)}</p>`; }
    }
    close();
    return html;
  }

  function messageHtml(m) {
    if (m.role === "user") return `<div class="msg msg--user"><p>${esc(m.text)}</p></div>`;
    const props = (m.proposals || []).map(proposalHtml).join("");
    return `<div class="msg msg--bot"><span class="coach__avatar">${icon("leaf")}</span><div class="msg__body">${md(m.text)}${props}</div></div>`;
  }

  function proposalHtml(p) {
    const booked = (care.appointments || []).some((a) => a.status === "confirmed" && a.expertId === p.expertId && a.start === p.start);
    return `<div class="proposal">
      <div class="proposal__info">${icon("calendar")}<div><strong>${esc(p.expertName)}</strong><span>${esc(fmtDay(p.start))} · ${esc(fmtTime(p.start))} · ${p.sessionMinutes} dk · ${tl(p.priceTRY)}</span><small>${esc(p.reason)}</small></div></div>
      ${booked ? `<span class="proposal__done">${icon("check")}Randevu alındı</span>` : `<button class="btn btn--primary btn--sm" type="button" data-accept-proposal='${esc(JSON.stringify({ expertId: p.expertId, start: p.start, reason: p.reason }))}'>Onayla</button>`}
    </div>`;
  }

  function renderMessages() {
    const log = $("#coach-log");
    if (!log) return;
    log.innerHTML = care.conv.display.map(messageHtml).join("");
    log.scrollTop = log.scrollHeight;
  }

  async function sendCoach(text) {
    const input = $("#coach-input");
    const log = $("#coach-log");
    if (!text.trim()) return;
    if (!care.conv) { care.conv = { id: null, display: [] }; log.innerHTML = ""; }
    care.conv.display.push({ role: "user", text });
    log.insertAdjacentHTML("beforeend", `${messageHtml({ role: "user", text })}<div class="msg msg--bot msg--typing"><span class="coach__avatar">${icon("leaf")}</span><div class="msg__body"><span class="typing"><i></i><i></i><i></i></span><small>Verilerine bakıyor…</small></div></div>`);
    log.scrollTop = log.scrollHeight;
    input.value = "";
    autoGrow(input);
    $("#coach-send").disabled = true;
    try {
      const r = await api("/api/nutrition/chat", { method: "POST", body: { conversationId: care.conv.id, text } });
      care.conv.id = r.conversationId;
      care.conv.display.push({ role: "assistant", text: r.reply, proposals: r.proposals });
      if (!care.nutrition.conversations.some((c) => c.id === r.conversationId)) {
        care.nutrition.conversations.unshift({ id: r.conversationId, title: text.slice(0, 60) });
        $("#coach").innerHTML = coachHtml();
      }
      renderMessages();
    } catch (err) {
      care.conv.display.pop();
      $(".msg--typing", log)?.remove();
      $$(".msg--user", log).pop()?.remove();
      input.value = text;
      toast(err.message, "error");
    } finally {
      const send = $("#coach-send");
      if (send) send.disabled = false;
      $("#coach-input")?.focus();
    }
  }

  function autoGrow(t) { t.style.height = "auto"; t.style.height = `${Math.min(160, t.scrollHeight)}px`; }

  function expertsHtml() {
    if (!care.experts.length) return `<p class="muted-note">Şu an randevu veren diyetisyen yok.</p>`;
    return care.experts.map((e) => `<div class="expert">
      <div class="expert__avatar" aria-hidden="true">${esc(e.name.replace(/^Dyt\.\s*/, "").split(/\s+/).map((p) => p[0]).join("").slice(0, 2))}</div>
      <div class="expert__info"><strong>${esc(e.name)}</strong><span>${esc(e.title || "Diyetisyen")}</span>${e.bio ? `<p>${esc(e.bio)}</p>` : ""}<small>${e.sessionMinutes} dk görüşme · ${tl(e.priceTRY)}</small></div>
      <button class="btn btn--primary btn--sm" type="button" data-book="${esc(e.id)}">Randevu al</button>
    </div>`).join("");
  }

  function myApptsHtml() {
    const list = care.appointments || [];
    if (!list.length) return `<p class="muted-note">Henüz randevun yok.</p>`;
    const now = Date.now();
    return `<ul class="appts">${list.map((a) => {
      const past = Date.parse(a.end) < now;
      const status = a.status === "cancelled" ? "İptal edildi" : past ? "Tamamlandı" : "Onaylandı";
      return `<li class="appt${a.status === "cancelled" ? " is-cancelled" : ""}">
        <div class="appt__when"><strong>${esc(fmtShortDay(a.start))}</strong><span>${esc(fmtTime(a.start))}</span></div>
        <div class="appt__info"><strong>${esc(a.expert?.name || "Diyetisyen")}</strong><span>${status}${a.shareData ? " · verilerin paylaşıldı" : ""}</span>
          ${a.status === "confirmed" && !past ? `<div class="appt__actions">${a.meetingUrl ? `<a class="link-btn" href="${esc(a.meetingUrl)}" target="_blank" rel="noopener">Görüşmeye katıl</a>` : ""}<a class="link-btn" href="/api/appointments/${esc(a.id)}/ics" download>Takvime ekle</a><button class="link-btn link-btn--danger" type="button" data-cancel-appt="${esc(a.id)}">İptal et</button></div>` : ""}
        </div>
      </li>`;
    }).join("")}</ul>`;
  }

  // Randevu penceresi
  const bookDialog = $("#book-dialog");
  const booking = { expert: null, slots: [], day: null, start: null };
  async function openBooking(expertId, preset = {}) {
    const e = care.experts.find((x) => x.id === expertId);
    if (!e) return;
    try {
      const { slots } = await api(`/api/experts/${encodeURIComponent(expertId)}/slots`);
      Object.assign(booking, { expert: e, slots, start: preset.start && slots.includes(preset.start) ? preset.start : null });
      booking.day = booking.start ? localKey(booking.start) : slots.length ? localKey(slots[0]) : null;
      renderBooking(preset.note || "");
      bookDialog.showModal();
    } catch (err) { toast(err.message, "error"); }
  }
  function renderBooking(note) {
    const days = [...new Set(booking.slots.map(localKey))].slice(0, 21);
    const daySlots = booking.slots.filter((s) => localKey(s) === booking.day);
    $("#book-title").textContent = `${booking.expert.name} · randevu`;
    $("#book-body").innerHTML = booking.slots.length ? `
      <p class="step-lead">${esc(I18N.t("{n} dakikalık online görüşme · {p}.", { n: booking.expert.sessionMinutes, p: tl(booking.expert.priceTRY) }))} ${esc(I18N.t("Saatler senin saat diliminde gösterilir."))}</p>
      <div class="day-strip" role="radiogroup" aria-label="Gün seç">${days.map((d) => {
        const dt = new Date(`${d}T12:00:00+03:00`);
        return `<button type="button" class="day" role="radio" aria-checked="${d === booking.day}" data-day="${d}"><small>${esc(dt.toLocaleDateString(I18N.locale, { weekday: "short", timeZone: TZ }))}</small><strong>${dt.toLocaleDateString(I18N.locale, { day: "numeric", timeZone: TZ })}</strong><small>${esc(dt.toLocaleDateString(I18N.locale, { month: "short", timeZone: TZ }))}</small></button>`;
      }).join("")}</div>
      <div class="slot-grid" role="radiogroup" aria-label="Saat seç">${daySlots.map((s) => `<button type="button" class="slot" role="radio" aria-checked="${s === booking.start}" data-slot="${esc(s)}">${esc(fmtTime(s))}</button>`).join("")}</div>
      <div class="field"><label for="book-note">Görüşmek istediğin konu (isteğe bağlı)</label><textarea class="input" id="book-note" rows="3" maxlength="1000" placeholder="Ör. kolesterolüm yüksek, kilo vermek istiyorum">${esc(note)}</textarea></div>
      <label class="consent"><input type="checkbox" id="book-share" checked>
        <span><strong>Sağlık özetimi diyetisyenle paylaş</strong><small>Biyolojik yaşın, saat verilerinin özeti, klinik bulgular ve kan tahlillerin yalnızca bu diyetisyene, randevun iptal edilmediği sürece gösterilir. İstediğin zaman randevuyu iptal ederek erişimi kapatabilirsin.</small></span>
      </label>` : `<div class="empty"><h3>Boş saat yok</h3><p>Önümüzdeki 4 haftada uygun saat kalmadı.</p></div>`;
    updateBookFoot();
  }
  function updateBookFoot() {
    $("#book-submit").disabled = !booking.start;
    $("#book-summary").textContent = booking.start ? `${fmtDay(booking.start)} · ${fmtTime(booking.start)}` : "Bir saat seç";
  }
  $("#book-body").addEventListener("click", (e) => {
    const d = e.target.closest("[data-day]");
    if (d) { booking.day = d.dataset.day; booking.start = null; renderBooking($("#book-note")?.value || ""); return; }
    const s = e.target.closest("[data-slot]");
    if (s) {
      booking.start = s.dataset.slot;
      $$("[data-slot]").forEach((b) => b.setAttribute("aria-checked", String(b === s)));
      updateBookFoot();
    }
  });
  $("#book-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!booking.start) return;
    const btn = $("#book-submit");
    btn.disabled = true;
    try {
      await api("/api/appointments", { method: "POST", body: { expertId: booking.expert.id, start: booking.start, note: $("#book-note").value, shareData: $("#book-share").checked } });
      bookDialog.close();
      toast("Randevun oluşturuldu.");
      care.appointments = (await api("/api/appointments")).appointments;
      $("#my-appts").innerHTML = myApptsHtml();
      if (care.conv) renderMessages();
    } catch (err) {
      toast(err.message, "error");
      btn.disabled = false;
    }
  });

  // =========================================================================================
  // DİYETİSYEN PANELİ
  // =========================================================================================
  const WEEKDAYS = [[1, "Pzt"], [2, "Sal"], [3, "Çar"], [4, "Per"], [5, "Cum"], [6, "Cmt"], [7, "Paz"]];
  async function loadExpert() {
    const [me, appts] = await Promise.all([api("/api/expert/me"), api("/api/expert/appointments")]);
    care.expert = me.expert;
    care.expertAppts = appts.appointments;
    renderExpert();
  }

  function renderExpert() {
    const e = care.expert || {};
    const now = Date.now();
    const upcoming = care.expertAppts.filter((a) => a.status === "confirmed" && Date.parse(a.end) >= now);
    const past = care.expertAppts.filter((a) => !(a.status === "confirmed" && Date.parse(a.end) >= now)).reverse();
    $("#nutrition-body").innerHTML = `<div class="page-head">
        <div><h1>Danışanlar</h1><p>Randevuların, danışanlarının paylaştığı sağlık özetleri ve çalışma saatlerin.</p></div>
      </div>
      <div class="nutri">
        <section>
          <div class="section-head"><h2>Yaklaşan randevular</h2><span class="muted-note">${upcoming.length}</span></div>
          ${upcoming.length ? `<div class="x-appts">${upcoming.map(expertApptHtml).join("")}</div>` : `<div class="empty"><h3>Yaklaşan randevu yok</h3><p>Danışanlar Beslenme sekmesinden ya da koçun önerisiyle randevu aldığında burada görünür.</p></div>`}
          ${past.length ? `<details class="sources"><summary>Geçmiş ve iptal edilen (${past.length})</summary><div class="x-appts">${past.map(expertApptHtml).join("")}</div></details>` : ""}
        </section>
        <aside class="nutri__side">
          <form class="care-card" id="expert-form">
            <h2>Profilin</h2>
            <div class="field"><label for="ex-name">Ad soyad</label><input class="input" id="ex-name" value="${esc(e.name || "")}" maxlength="80" required></div>
            <div class="field"><label for="ex-title">Unvan</label><input class="input" id="ex-title" value="${esc(e.title || "")}" maxlength="80"></div>
            <div class="field"><label for="ex-bio">Kısa tanıtım</label><textarea class="input" id="ex-bio" rows="3" maxlength="1200">${esc(e.bio || "")}</textarea></div>
            <div class="field"><label for="ex-meet">Görüşme bağlantısı</label><input class="input" id="ex-meet" type="url" placeholder="https://meet.google.com/…" value="${esc(e.meetingUrl || "")}"></div>
            <div class="ex-row">
              <div class="field"><label for="ex-min">Seans</label><select class="input" id="ex-min">${[30, 45, 60].map((m) => `<option value="${m}"${e.sessionMinutes === m ? " selected" : ""}>${m} dk</option>`).join("")}</select></div>
              <div class="field"><label for="ex-price">Ücret (₺)</label><input class="input" id="ex-price" inputmode="numeric" value="${e.priceTRY ?? ""}"></div>
            </div>
            <fieldset class="hours"><legend>Çalışma saatleri</legend>${WEEKDAYS.map(([d, l]) => {
              const r = (e.weekly?.[d] || [])[0];
              const r2 = (e.weekly?.[d] || []).slice(-1)[0];
              return `<div class="hours__row"><label class="check"><input type="checkbox" data-day-on="${d}"${r ? " checked" : ""}> ${l}</label><input class="input" type="time" step="900" data-from="${d}" value="${r ? r[0] : "10:00"}" aria-label="${l} başlangıç"><span>–</span><input class="input" type="time" step="900" data-to="${d}" value="${r2 ? r2[1] : "18:00"}" aria-label="${l} bitiş"></div>`;
            }).join("")}<p class="muted-note">Öğle arası için 13:00–14:00 otomatik boş bırakılır.</p></fieldset>
            <button class="btn btn--primary" type="submit">Kaydet</button>
          </form>
        </aside>
      </div>`;
  }

  function expertApptHtml(a) {
    return `<article class="x-appt${a.status === "cancelled" ? " is-cancelled" : ""}" data-appt="${esc(a.id)}">
      <header>
        <div class="appt__when"><strong>${esc(fmtShortDay(a.start))}</strong><span>${esc(fmtTime(a.start))}</span></div>
        <div class="appt__info"><strong>${esc(a.client?.name || "Danışan")}</strong><span>${esc(a.client?.email || "")}${a.status === "cancelled" ? ` · ${a.cancelledBy === "expert" ? "sen iptal ettin" : "danışan iptal etti"}` : ""}</span></div>
        ${a.shareData ? `<span class="pill-ok">${icon("eye")}Veri paylaşıldı</span>` : `<span class="pill-muted">Veri paylaşılmadı</span>`}
      </header>
      ${a.note ? `<p class="x-appt__note">“${esc(a.note)}”</p>` : ""}
      <div class="x-appt__actions">
        ${a.shareData && a.status === "confirmed" ? `<button class="btn btn--ghost btn--sm" type="button" data-view-client="${esc(a.userId)}">${icon("pulse")}Sağlık özeti</button>` : ""}
        <a class="btn btn--ghost btn--sm" href="/api/appointments/${esc(a.id)}/ics" download>${icon("calendar")}Takvime ekle</a>
        ${a.status === "confirmed" ? `<button class="link-btn link-btn--danger" type="button" data-cancel-appt="${esc(a.id)}">İptal et</button>` : ""}
      </div>
      <div class="client-view" data-client-view hidden></div>
      <label class="field x-appt__notes"><span>Özel notların (danışan görmez)</span><textarea class="input" rows="2" data-notes="${esc(a.id)}" maxlength="5000">${esc(a.expertNotes || "")}</textarea></label>
    </article>`;
  }

  async function showClient(btn) {
    const box = $("[data-client-view]", btn.closest(".x-appt"));
    if (!box.hidden) { box.hidden = true; return; }
    try {
      const r = await api(`/api/expert/clients/${encodeURIComponent(btn.dataset.viewClient)}`);
      const s = r.summary;
      const catalog = Object.fromEntries((care.labs?.catalog || (await api("/api/labs")).catalog).map((m) => [m.key, m]));
      const latest = r.labs[0];
      box.innerHTML = s.empty ? `<p class="muted-note">Danışanın henüz saat verisi yok.</p>` : `
        <div class="cv-grid">
          <div><span>Biyolojik yaş</span><strong>${nf(s.bioAge.value, 1)}</strong><small>${signed(s.bioAge.delta)} yıl · ${esc(s.bioAge.methodLabel)}</small></div>
          <div><span>Takvim yaşı</span><strong>${nf(s.profile.age)}</strong><small>${esc(s.profile.sexLabel || "")}</small></div>
          <div><span>Dinlenik nabız</span><strong>${nf(s.metrics.rhr)}</strong><small>bpm</small></div>
          <div><span>Tansiyon</span><strong>${s.metrics.sbp ? `${nf(s.metrics.sbp)}/${nf(s.metrics.dbp)}` : "—"}</strong><small>mmHg</small></div>
          <div><span>Uyku</span><strong>${nf(s.metrics.sleepH, 1)}</strong><small>saat</small></div>
          <div><span>Adım</span><strong>${nf(s.metrics.steps)}</strong><small>günlük</small></div>
        </div>
        ${s.findings.length ? `<ul class="cv-findings">${s.findings.map((f) => `<li><span class="sev sev--${esc(f.severity)}">${icon(SEVERITY[f.severity].icon)}${SEVERITY[f.severity].label}</span>${esc(f.title)} — <small>${esc(f.detail)}</small></li>`).join("")}</ul>` : `<p class="muted-note">Kılavuz eşiğini aşan bulgu yok.</p>`}
        ${latest ? `<h4>Son tahlil · ${esc(fmtDateOnly(latest.date))}</h4><div class="cv-labs">${Object.entries(latest.values).map(([k, v]) => `<span class="${latest.flags[k] !== "normal" ? `flag flag--${latest.flags[k]}` : ""}">${esc(catalog[k]?.label || k)}: <strong>${nf(v, v < 10 ? 2 : 1)}</strong> ${esc(catalog[k]?.unit || "")}</span>`).join("")}</div>` : `<p class="muted-note">Kan tahlili girilmemiş.</p>`}`;
      box.hidden = false;
    } catch (err) { toast(err.message, "error"); }
  }

  document.addEventListener("submit", async (e) => {
    if (e.target.id === "expert-form") {
      e.preventDefault();
      const weekly = {};
      for (const [d] of WEEKDAYS) {
        if (!$(`[data-day-on="${d}"]`).checked) continue;
        const from = $(`[data-from="${d}"]`).value;
        const to = $(`[data-to="${d}"]`).value;
        // Öğle arası: aralık 13-14'ü kapsıyorsa ikiye böl
        weekly[d] = from < "13:00" && to > "14:00" ? [[from, "13:00"], ["14:00", to]] : [[from, to]];
      }
      try {
        const r = await api("/api/expert/me", { method: "PUT", body: {
          name: $("#ex-name").value, title: $("#ex-title").value, bio: $("#ex-bio").value, meetingUrl: $("#ex-meet").value || null,
          sessionMinutes: Number($("#ex-min").value), priceTRY: $("#ex-price").value.trim() === "" ? null : Number($("#ex-price").value.replace(/\D/g, "")), weekly,
        } });
        care.expert = r.expert;
        toast("Profilin kaydedildi.");
      } catch (err) { toast(err.message, "error"); }
    }
    if (e.target.id === "coach-form") {
      e.preventDefault();
      sendCoach($("#coach-input").value);
    }
  });

  // Not alanları: yazmayı bırakınca kaydet
  const noteTimers = {};
  document.addEventListener("input", (e) => {
    const t = e.target;
    if (t.id === "coach-input") autoGrow(t);
    if (t.dataset?.notes) {
      clearTimeout(noteTimers[t.dataset.notes]);
      noteTimers[t.dataset.notes] = setTimeout(async () => {
        try { await api(`/api/expert/appointments/${encodeURIComponent(t.dataset.notes)}/notes`, { method: "PUT", body: { notes: t.value } }); } catch (err) { toast(err.message, "error"); }
      }, 700);
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.target.id === "coach-input" && e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      sendCoach(e.target.value);
    }
  });

  document.addEventListener("change", async (e) => {
    if (e.target.id !== "conv-select") return;
    const id = e.target.value;
    if (!id) { care.conv = null; $("#coach").innerHTML = coachHtml(); return; }
    try {
      const { conversation } = await api(`/api/nutrition/${encodeURIComponent(id)}`);
      care.conv = conversation;
      $("#conv-delete").hidden = false;
      renderMessages();
    } catch (err) { toast(err.message, "error"); }
  });

  // =========================================================================================
  // Ortak tıklamalar
  // =========================================================================================
  document.addEventListener("click", async (e) => {
    const t = e.target;
    if (t.closest("[data-open-labs]")) { openLabs(); return; }
    const del = t.closest("[data-del-lab]");
    if (del) {
      if (!confirm(I18N.t("Bu tahlil silinsin mi?"))) return;
      try { await api(`/api/labs/${encodeURIComponent(del.dataset.delLab)}`, { method: "DELETE" }); toast("Tahlil silindi."); loadHealth(true); } catch (err) { toast(err.message, "error"); }
      return;
    }
    const book = t.closest("[data-book]");
    if (book) { openBooking(book.dataset.book); return; }
    const acc = t.closest("[data-accept-proposal]");
    if (acc) { const p = JSON.parse(acc.dataset.acceptProposal); openBooking(p.expertId, { start: p.start, note: p.reason }); return; }
    const cancel = t.closest("[data-cancel-appt]");
    if (cancel) {
      if (!confirm(I18N.t("Randevu iptal edilsin mi?"))) return;
      try {
        await api(`/api/appointments/${encodeURIComponent(cancel.dataset.cancelAppt)}/cancel`, { method: "POST" });
        toast("Randevu iptal edildi.");
        care.loaded.nutrition = false;
        loadNutrition();
      } catch (err) { toast(err.message, "error"); }
      return;
    }
    const sug = t.closest("[data-suggest]");
    if (sug) { sendCoach(I18N.t(sug.dataset.suggest)); return; }
    if (t.closest("#buy-pro")) {
      try {
        const r = await api("/api/billing/checkout", { method: "POST" });
        B.state.user = r.user;
        toast("Biyokart Pro açıldı.");
        care.loaded.nutrition = false;
        loadNutrition();
      } catch (err) { toast(err.message, "error"); }
      return;
    }
    if (t.closest("#conv-delete")) {
      if (!care.conv?.id || !confirm(I18N.t("Bu sohbet silinsin mi?"))) return;
      try {
        await api(`/api/nutrition/${encodeURIComponent(care.conv.id)}`, { method: "DELETE" });
        care.nutrition.conversations = care.nutrition.conversations.filter((c) => c.id !== care.conv.id);
        care.conv = null;
        $("#coach").innerHTML = coachHtml();
      } catch (err) { toast(err.message, "error"); }
      return;
    }
    const vc = t.closest("[data-view-client]");
    if (vc) showClient(vc);
  });

  [labsDialog, bookDialog].forEach((d) => d.addEventListener("click", (e) => { if (e.target === d) d.close(); }));

  // Görünüm değişince ilgili ekranı yükle
  const onView = (view) => {
    if (view === "health") loadHealth();
    // Rol (danışan/diyetisyen) bilinmeden beslenme ekranı yüklenmez; bk:user gelince tekrar denenir
    if (view === "nutrition" && B.state.user) loadNutrition();
  };
  document.addEventListener("bk:view", (e) => onView(e.detail));
  document.addEventListener("bk:user", (e) => {
    if (e.detail.role === "dietitian") $$("[data-role-label]").forEach((el) => { el.textContent = "Danışanlar"; });
    // Genel bakıştaki biyolojik yaş kutusu da canlı özetten beslensin
    loadHealth();
    // Uygulamadaki "Kan tahlili ekle" kısayolu: /panel#tahlil doğrudan tahlil penceresini açar
    if (location.hash === "#tahlil") { history.replaceState(null, "", "/panel#saglik"); openLabs(); }
    onView(B.state.view);
  });
})();
