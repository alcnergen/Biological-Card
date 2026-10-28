"use strict";

// Kardiyolog için yazdırılabilir ritim takibi raporu (tarayıcıda "PDF olarak kaydet").
// Son 90 günün nabız eğilimi, belirti-nabız eşleşmeleri, ilaçlar ve ilgili tahliller.

const { pick } = require("./i18n");

// Rapor yazdırılabilir kalsın: en yeni belirtiler (tamamı panelde)
const SYMPTOM_ROWS = 100;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function chart(series, threshold, symptoms, L) {
  const W = 720, H = 200, PL = 34, PR = 8, PT = 10, PB = 22;
  if (!series.length) return "";
  const lo = 30, hi = 100;
  const x = (i) => PL + (series.length === 1 ? 0 : (i / (series.length - 1)) * (W - PL - PR));
  const y = (v) => PT + (1 - (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * (H - PT - PB);
  const line = (key) => {
    let d = "";
    let pen = false;
    series.forEach((s, i) => {
      if (s[key] == null) { pen = false; return; }
      d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(s[key]).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  const grid = [40, 50, 60, 80, 100].map((v) => `<line x1="${PL}" x2="${W - PR}" y1="${y(v)}" y2="${y(v)}" stroke="#e3e3e8"/><text x="${PL - 6}" y="${y(v) + 4}" text-anchor="end" font-size="10" fill="#6b6b76">${v}</text>`).join("");
  const idx = new Map(series.map((s, i) => [s.date, i]));
  const marks = symptoms.filter((s) => idx.has(s.hr.date)).map((s) => {
    const i = idx.get(s.hr.date);
    const v = s.hr.min ?? series[i].awakeMin ?? series[i].rhr ?? 60;
    return `<path d="M${x(i) - 5},${y(v) - 14}h10l-5,8z" fill="${s.match === "low" ? "#c62828" : "#6b6b76"}"><title>${esc(s.label)}</title></path>`;
  }).join("");
  const first = series[0].date;
  const last = series[series.length - 1].date;
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(L("Son 90 günün nabız grafiği", "Heart rate chart for the last 90 days"))}">
    ${grid}
    <line x1="${PL}" x2="${W - PR}" y1="${y(threshold)}" y2="${y(threshold)}" stroke="#c62828" stroke-dasharray="4 3"/>
    <path d="${line("sleepMin")}" fill="none" stroke="#9a9aa6" stroke-width="1.5" stroke-dasharray="3 2"/>
    <path d="${line("rhr")}" fill="none" stroke="#3987e5" stroke-width="2"/>
    <path d="${line("awakeMin")}" fill="none" stroke="#d95926" stroke-width="2"/>
    ${marks}
    <text x="${PL}" y="${H - 6}" font-size="10" fill="#6b6b76">${first}</text>
    <text x="${W - PR}" y="${H - 6}" font-size="10" fill="#6b6b76" text-anchor="end">${last}</text>
  </svg>
  <p class="legend"><span style="color:#3987e5">━</span> ${esc(L("Dinlenik nabız", "Resting heart rate"))} &nbsp; <span style="color:#d95926">━</span> ${esc(L("Uyanıkken en düşük", "Lowest while awake"))} &nbsp; <span style="color:#9a9aa6">┅</span> ${esc(L("Uykuda en düşük", "Lowest asleep"))} &nbsp; <span style="color:#c62828">┅</span> ${esc(L(`Sınır ${threshold}/dk`, `Limit ${threshold}/min`))} &nbsp; <span style="color:#c62828">▼</span> ${esc(L("Belirti", "Symptom"))}</p>`;
}

function rhythmReportHtml(r, { name, lang = "tr", tz = "Europe/Istanbul", labs = [] } = {}) {
  const L = pick(lang);
  const loc = lang === "en" ? "en-US" : "tr-TR";
  const dt = (iso) => new Date(iso).toLocaleString(loc, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: tz });
  const n = (v, u = "/dk", ue = "/min") => (v == null ? "—" : `${v}${L(u, ue)}`);
  const levelText = { urgent: L("Acil", "Urgent"), consult: L("Hekime danış", "See a doctor"), watch: L("İzle", "Monitor"), info: L("Bilgi", "Info") };
  const matchText = { low: L("Düşük", "Low"), borderline: L("Sınırda", "Borderline"), normal: L("Normal", "Normal"), nodata: L("Veri yok", "No data") };
  const from = r.series[0]?.date;
  const to = r.series[r.series.length - 1]?.date;
  const s = r.summary;
  const latestLab = (key) => labs.find((l) => l.values[key] != null);
  const labRows = [["tsh", "TSH", "mIU/L"], ["potassium", L("Potasyum", "Potassium"), "mmol/L"], ["hemoglobin", L("Hemoglobin", "Hemoglobin"), "g/dL"]]
    .map(([k, label, unit]) => { const l = latestLab(k); return l ? `<tr><td>${esc(label)}</td><td>${l.values[k]} ${unit}</td><td>${esc(l.date)}</td><td>${l.flags?.[k] && l.flags[k] !== "normal" ? esc(l.flags[k] === "high" ? L("Yüksek", "High") : L("Düşük", "Low")) : ""}</td></tr>` : ""; }).join("");
  const meds = r.settings.meds.map((k) => r.catalog.meds.find((m) => m.key === k)?.label).filter(Boolean);
  if (r.settings.otherMeds) meds.push(r.settings.otherMeds);

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(L("Ritim takibi raporu", "Rhythm tracking report"))} — ${esc(name)}</title>
<style>
  :root { color-scheme: light; }
  body { font: 14px/1.5 -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #1c1c22; background: #fff; margin: 0; }
  main { max-width: 760px; margin: 0 auto; padding: 32px 20px 48px; }
  h1 { font-size: 22px; margin: 0 0 4px; }
  h2 { font-size: 15px; margin: 28px 0 8px; padding-bottom: 4px; border-bottom: 1px solid #e3e3e8; }
  .meta { color: #6b6b76; margin: 0; }
  .note { background: #f6f6f8; border-radius: 8px; padding: 10px 12px; color: #45454f; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid #eeeef2; vertical-align: top; }
  th { color: #6b6b76; font-weight: 600; }
  .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .stat { border: 1px solid #e3e3e8; border-radius: 8px; padding: 8px 10px; }
  .stat b { display: block; font-size: 18px; }
  .stat span { color: #6b6b76; font-size: 12px; }
  .lvl { font-weight: 700; font-size: 12px; text-transform: uppercase; letter-spacing: .03em; }
  .lvl--urgent { color: #b71c1c; } .lvl--consult { color: #c4561c; } .lvl--watch { color: #8a6d00; } .lvl--info { color: #6b6b76; }
  .alert { margin: 0 0 12px; } .alert p { margin: 2px 0; }
  .legend { font-size: 12px; color: #45454f; margin: 4px 0 0; }
  .low { color: #b71c1c; font-weight: 600; }
  .toolbar { display: flex; justify-content: flex-end; margin-bottom: 16px; }
  button { font: inherit; padding: 8px 14px; border-radius: 8px; border: 1px solid #c9c9d1; background: #fff; cursor: pointer; }
  footer { margin-top: 32px; color: #6b6b76; font-size: 12px; }
  @media (max-width: 560px) { .stats { grid-template-columns: repeat(2, 1fr); } table { font-size: 12px; } }
  @media print { .toolbar { display: none; } main { padding: 0; } h2 { break-after: avoid; } tr, .alert { break-inside: avoid; } }
</style>
</head>
<body>
<main>
  <div class="toolbar"><button type="button" onclick="window.print()">${esc(L("Yazdır / PDF olarak kaydet", "Print / Save as PDF"))}</button></div>
  <h1>${esc(L("Ritim takibi raporu", "Rhythm tracking report"))}</h1>
  <p class="meta">${esc(name)} · ${esc(from || "—")} – ${esc(to || "—")} · ${esc(L("Hazırlandı", "Prepared"))} ${esc(dt(new Date().toISOString()))}</p>
  <p class="meta">${esc(L(`Uyanıkken nabız sınırı: ${r.threshold}/dk`, `Awake heart rate limit: ${r.threshold}/min`))}${r.settings.doctorSet ? esc(L(" (hekim tarafından belirlendi)", " (set by doctor)")) : ""}${r.settings.doctorNote ? ` · ${esc(r.settings.doctorNote)}` : ""}</p>

  <h2>${esc(L("Özet", "Summary"))}</h2>
  <div class="stats">
    <div class="stat"><b>${n(s.rhr30)}</b><span>${esc(L("Dinlenik nabız, 30 gün ortanca", "Resting HR, 30-day median"))}</span></div>
    <div class="stat"><b>${n(s.awakeMin14)}</b><span>${esc(L("Uyanıkken en düşük, 14 gün", "Lowest awake, 14 days"))}</span></div>
    <div class="stat"><b>${n(s.sleepMin14)}</b><span>${esc(L("Uykuda en düşük, 14 gün", "Lowest asleep, 14 days"))}</span></div>
    <div class="stat"><b>${s.lowHrEvents30}</b><span>${esc(L("Düşük nabız bildirimi, 30 gün", "Low HR notifications, 30 days"))}</span></div>
    <div class="stat"><b>${s.afibEvents90}</b><span>${esc(L("Düzensiz ritim bildirimi, 90 gün", "Irregular rhythm notifications, 90 days"))}</span></div>
    <div class="stat"><b>${s.symptoms90}</b><span>${esc(L("Kaydedilen belirti, 90 gün", "Symptoms logged, 90 days"))}</span></div>
  </div>

  <h2>${esc(L("Nabız eğilimi (son 90 gün)", "Heart rate trend (last 90 days)"))}</h2>
  ${chart(r.series, r.threshold, r.symptoms, L)}
  ${r.months.length ? `<table><thead><tr><th>${esc(L("30 günlük dönem sonu", "30-day period ending"))}</th><th>${esc(L("Dinlenik nabız ortancası", "Median resting HR"))}</th></tr></thead><tbody>${r.months.map((m) => `<tr><td>${esc(m.end)}</td><td>${m.rhr}</td></tr>`).join("")}</tbody></table>` : ""}

  <h2>${esc(L("Belirti günlüğü ve o saatteki nabız", "Symptom diary and heart rate at that hour"))}</h2>
  ${r.symptoms.length ? `<table><thead><tr><th>${esc(L("Zaman", "Time"))}</th><th>${esc(L("Belirti", "Symptom"))}</th><th>${esc(L("O saatte en düşük", "Lowest that hour"))}</th><th>${esc(L("Saat ortalaması", "Hour average"))}</th><th>${esc(L("EKG", "ECG"))}</th><th>${esc(L("Not", "Note"))}</th></tr></thead><tbody>${r.symptoms.slice(0, SYMPTOM_ROWS).map((x) => `<tr><td>${esc(dt(x.at))}</td><td>${esc(x.label)}</td><td class="${x.match === "low" ? "low" : ""}">${x.hr.min != null ? `${x.hr.min}${x.hr.approximate ? "*" : ""} · ${esc(matchText[x.match])}` : esc(matchText.nodata)}</td><td>${x.hr.avg ?? "—"}</td><td>${x.ecg ? "✓" : ""}</td><td>${esc(x.note)}</td></tr>`).join("")}</tbody></table>${r.symptoms.length > SYMPTOM_ROWS ? `<p class="legend">${esc(L(`En yeni ${SYMPTOM_ROWS} kayıt gösteriliyor; toplam ${r.symptoms.length}.`, `Showing the latest ${SYMPTOM_ROWS} entries of ${r.symptoms.length}.`))}</p>` : ""}${r.symptoms.slice(0, SYMPTOM_ROWS).some((x) => x.hr.approximate) ? `<p class="legend">* ${esc(L("O saatte veri yoktu; komşu saatin değeri.", "No data that hour; value from the neighbouring hour."))}</p>` : ""}` : `<p>${esc(L("Belirti kaydı yok.", "No symptoms logged."))}</p>`}

  <h2>${esc(L("Değerlendirme", "Assessment"))}</h2>
  ${r.alerts.length ? r.alerts.map((a) => `<div class="alert"><span class="lvl lvl--${a.level}">${esc(levelText[a.level])}</span> <b>${esc(a.title)}</b><p>${esc(a.detail)}</p></div>`).join("") : `<p>${esc(L("Kılavuz ölçütlerine göre dikkat gerektiren bir bulgu yok.", "No findings needing attention by guideline criteria."))}</p>`}

  <h2>${esc(L("İlaçlar ve olası nedenler", "Medications and possible causes"))}</h2>
  <p><b>${esc(L("Nabzı yavaşlatabilen ilaçlar:", "Medications that can slow the heart rate:"))}</b> ${meds.length ? esc(meds.join("; ")) : esc(L("Belirtilmedi", "None reported"))}</p>
  ${r.causes.filter((c) => c.kind !== "med").map((c) => `<p><b>${esc(c.title)}:</b> ${esc(c.detail)}</p>`).join("")}
  ${labRows ? `<table><thead><tr><th>${esc(L("Tahlil", "Test"))}</th><th>${esc(L("Değer", "Value"))}</th><th>${esc(L("Tarih", "Date"))}</th><th></th></tr></thead><tbody>${labRows}</tbody></table>` : ""}

  <p class="note" style="margin-top:24px">${esc(r.limits)} ${esc(L("Değerler akıllı saatin optik nabız ölçümüdür; uyku ve uyanıklık saatleri saatin uyku kaydından alınmıştır. Saatlik en düşük değer, o saatteki ölçümlerin en düşüğüdür (yoksa saat ortalaması).", "Values are the smartwatch's optical heart rate readings; sleep and wake times come from the watch's sleep tracking. The hourly lowest value is the lowest reading in that hour (or the hour average if unavailable)."))}</p>

  <footer>${esc(L("Kaynaklar", "Sources"))}: ${r.sources.map((x) => `${esc(x.short)} (doi:${esc(x.doi)})`).join("; ")}.<br>${esc(L("Biyokart tıbbi bir cihaz değildir ve tanı koymaz.", "Biyokart is not a medical device and does not diagnose."))}</footer>
</main>
</body>
</html>`;
}

module.exports = { rhythmReportHtml };
