"use strict";

// Hekim için yazdırılabilir tansiyon raporu (tarayıcıda "PDF olarak kaydet"):
// 7 günlük ev ölçümü sonucu ve gün gün tablo, son 90 günün ölçümleri, ortostatik testler.

const { pick } = require("./i18n");

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clock = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

function chart(series, L) {
  if (series.length < 2) return "";
  const W = 720, H = 200, PL = 34, PR = 8, PT = 10, PB = 22, LO = 50, HI = 190;
  const t0 = Date.parse(series[0].date);
  const t1 = Date.parse(series[series.length - 1].date);
  const x = (d) => PL + ((Date.parse(d) - t0) / Math.max(1, t1 - t0)) * (W - PL - PR);
  const y = (v) => PT + (1 - (Math.min(HI, Math.max(LO, v)) - LO) / (HI - LO)) * (H - PT - PB);
  const grid = [60, 80, 100, 120, 140, 160, 180].map((v) => `<line x1="${PL}" x2="${W - PR}" y1="${y(v)}" y2="${y(v)}" stroke="#eeeef2"/><text x="${PL - 6}" y="${y(v) + 4}" text-anchor="end" font-size="10" fill="#6b6b76">${v}</text>`).join("");
  const line = (k) => series.map((s, i) => `${i ? "L" : "M"}${x(s.date).toFixed(1)},${y(s[k]).toFixed(1)}`).join("");
  const dots = (k, c) => series.map((s) => `<circle cx="${x(s.date).toFixed(1)}" cy="${y(s[k]).toFixed(1)}" r="2.5" fill="${c}"/>`).join("");
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(L("Günlük tansiyon ortalamaları", "Daily blood pressure averages"))}">
    ${grid}
    <line x1="${PL}" x2="${W - PR}" y1="${y(135)}" y2="${y(135)}" stroke="#c62828" stroke-dasharray="4 3"/>
    <line x1="${PL}" x2="${W - PR}" y1="${y(85)}" y2="${y(85)}" stroke="#c62828" stroke-dasharray="4 3"/>
    <path d="${line("sys")}" fill="none" stroke="#3987e5" stroke-width="2"/>${dots("sys", "#3987e5")}
    <path d="${line("dia")}" fill="none" stroke="#d95926" stroke-width="2"/>${dots("dia", "#d95926")}
    <text x="${PL}" y="${H - 6}" font-size="10" fill="#6b6b76">${esc(series[0].date)}</text>
    <text x="${W - PR}" y="${H - 6}" font-size="10" fill="#6b6b76" text-anchor="end">${esc(series[series.length - 1].date)}</text>
  </svg>
  <p class="legend"><span style="color:#3987e5">━</span> ${esc(L("Büyük (sistolik)", "Systolic"))} &nbsp; <span style="color:#d95926">━</span> ${esc(L("Küçük (diastolik)", "Diastolic"))} &nbsp; <span style="color:#c62828">┅</span> ${esc(L("Ev eşiği 135/85", "Home threshold 135/85"))}</p>`;
}

function bpReportHtml(r, { name, lang = "tr", tz = "Europe/Istanbul" } = {}) {
  const L = pick(lang);
  const loc = lang === "en" ? "en-US" : "tr-TR";
  const now = new Date().toLocaleString(loc, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: tz });
  const classText = { hypertension: L("Yüksek tansiyon aralığı (evde ≥135/85)", "High blood pressure range (home ≥135/85)"), elevated: L("Yükselmiş (evde 120-134 / 70-84)", "Elevated (home 120–134 / 70–84)"), normal: L("Yükselmemiş (evde <120/70)", "Not elevated (home <120/70)"), low: L("Düşük (büyük tansiyon <90)", "Low (systolic <90)") };
  const sessionText = { morning: L("Sabah", "Morning"), evening: L("Akşam", "Evening"), other: L("Diğer", "Other") };
  const levelText = { urgent: L("Acil", "Urgent"), consult: L("Hekime danış", "See a doctor"), watch: L("İzle", "Monitor"), info: L("Bilgi", "Info") };
  const p = r.program;

  const programHtml = p ? `
    <p>${esc(L(`Başlangıç ${p.startDate}, bitiş ${p.endDate}`, `Started ${p.startDate}, ends ${p.endDate}`))} · ${esc(p.complete ? L("Tamamlandı", "Completed") : L(`Gün ${p.day}/${p.days}`, `Day ${p.day}/${p.days}`))}</p>
    ${p.result ? `<div class="result"><b>${p.result.sys}/${p.result.dia} mmHg</b><span>${esc(classText[p.result.class])}</span><span>${esc(L(`${p.result.days} gün, ${p.result.n} ölçüm, ilk gün hariç`, `${p.result.days} days, ${p.result.n} readings, first day excluded`))}${p.result.final ? "" : esc(L(" · ön sonuç", " · provisional"))}</span></div>` : `<p>${esc(L("Sonuç için ilk gün hariç en az 3 gün ve 12 ölçüm gerekir.", "A result needs at least 3 days and 12 readings, excluding the first day."))}</p>`}
    <table><thead><tr><th>${esc(L("Gün", "Day"))}</th><th>${esc(L("Tarih", "Date"))}</th><th>${esc(L("Sabah", "Morning"))}</th><th>${esc(L("Akşam", "Evening"))}</th><th>${esc(L("Diğer", "Other"))}</th></tr></thead><tbody>${p.grid.map((g) => `<tr><td>${g.day}${g.day === 1 ? esc(L(" (sayılmaz)", " (not counted)")) : ""}</td><td>${esc(g.date)}</td><td>${g.morning}</td><td>${g.evening}</td><td>${g.other}</td></tr>`).join("")}</tbody></table>` : `<p>${esc(L("Etkin bir 7 günlük ölçüm yok.", "No active 7-day measurement."))}</p>`;

  const past = r.programs.length ? `<table><thead><tr><th>${esc(L("Dönem", "Period"))}</th><th>${esc(L("Ortalama", "Average"))}</th><th>${esc(L("Ölçüm", "Readings"))}</th><th>${esc(L("Sınıf", "Class"))}</th></tr></thead><tbody>${r.programs.map((x) => `<tr><td>${esc(x.startDate)} – ${esc(x.endDate)}</td><td>${x.sys}/${x.dia}</td><td>${x.n}</td><td>${esc(classText[x.class])}</td></tr>`).join("")}</tbody></table>` : "";

  const readings = r.readings.slice(0, 80).map((x) => `<tr><td>${esc(x.date)} ${clock(x.minute)}</td><td>${esc(sessionText[x.session])}</td><td class="${x.sys >= 135 || x.dia >= 85 ? "high" : ""}">${x.sys}/${x.dia}</td><td>${x.pulse ?? "—"}</td><td>${esc(x.source === "manual" ? L("Elle", "Manual") : L("Cihaz", "Device"))}</td></tr>`).join("");

  const ortho = r.ortho.slice(0, 10).map((t) => {
    const f = (s) => (s ? `${s.sys}/${s.dia}${s.pulse != null ? ` · ${s.pulse}` : ""}` : "—");
    return `<tr><td>${esc(new Date(t.at).toLocaleString(loc, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: tz }))}</td><td>${f(t.lying)}</td><td>${f(t.stand1)}</td><td>${f(t.stand3)}</td><td class="${t.result.positive ? "high" : ""}">−${t.result.sysDrop}/−${t.result.diaDrop}${t.result.positive ? esc(L(" · pozitif", " · positive")) : ""}</td></tr>`;
  }).join("");

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(L("Tansiyon raporu", "Blood pressure report"))} — ${esc(name)}</title>
<style>
  :root { color-scheme: light; }
  body { font: 14px/1.5 -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #1c1c22; background: #fff; margin: 0; }
  main { max-width: 760px; margin: 0 auto; padding: 32px 20px 48px; }
  h1 { font-size: 22px; margin: 0 0 4px; }
  h2 { font-size: 15px; margin: 28px 0 8px; padding-bottom: 4px; border-bottom: 1px solid #e3e3e8; }
  .meta { color: #6b6b76; margin: 0; }
  .note { background: #f6f6f8; border-radius: 8px; padding: 10px 12px; color: #45454f; font-size: 13px; margin-top: 24px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 8px; }
  th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid #eeeef2; vertical-align: top; }
  th { color: #6b6b76; font-weight: 600; }
  .result { display: grid; gap: 2px; border: 1px solid #e3e3e8; border-radius: 8px; padding: 10px 12px; margin: 8px 0; }
  .result b { font-size: 22px; }
  .result span { color: #45454f; font-size: 13px; }
  .lvl { font-weight: 700; font-size: 12px; text-transform: uppercase; letter-spacing: .03em; }
  .lvl--urgent { color: #b71c1c; } .lvl--consult { color: #c4561c; } .lvl--watch { color: #8a6d00; } .lvl--info { color: #6b6b76; }
  .alert { margin: 0 0 12px; } .alert p { margin: 2px 0; }
  .legend { font-size: 12px; color: #45454f; margin: 4px 0 0; }
  .high { color: #b71c1c; font-weight: 600; }
  .toolbar { display: flex; justify-content: flex-end; margin-bottom: 16px; }
  button { font: inherit; padding: 8px 14px; border-radius: 8px; border: 1px solid #c9c9d1; background: #fff; cursor: pointer; }
  footer { margin-top: 32px; color: #6b6b76; font-size: 12px; }
  @media print { .toolbar { display: none; } main { padding: 0; } h2 { break-after: avoid; } tr, .alert { break-inside: avoid; } }
</style>
</head>
<body>
<main>
  <div class="toolbar"><button type="button" onclick="window.print()">${esc(L("Yazdır / PDF olarak kaydet", "Print / Save as PDF"))}</button></div>
  <h1>${esc(L("Tansiyon raporu", "Blood pressure report"))}</h1>
  <p class="meta">${esc(name)} · ${esc(L("Hazırlandı", "Prepared"))} ${esc(now)}${r.htnEvents ? ` · ${esc(L(`Apple Watch tansiyon bildirimi (90 gün): ${r.htnEvents}`, `Apple Watch hypertension notifications (90 days): ${r.htnEvents}`))}` : ""}</p>

  <h2>${esc(L("7 günlük ev ölçümü", "7-day home measurement"))}</h2>
  ${programHtml}
  ${past ? `<h2>${esc(L("Önceki ölçüm dönemleri", "Previous measurement periods"))}</h2>${past}` : ""}

  <h2>${esc(L("Değerlendirme", "Assessment"))}</h2>
  ${r.alerts.length ? r.alerts.map((a) => `<div class="alert"><span class="lvl lvl--${a.level}">${esc(levelText[a.level])}</span> <b>${esc(a.title)}</b><p>${esc(a.detail)}</p></div>`).join("") : `<p>${esc(L("Dikkat gerektiren bir bulgu yok.", "Nothing needs attention."))}</p>`}

  ${r.series.length >= 2 ? `<h2>${esc(L("Günlük ortalamalar (son 90 gün)", "Daily averages (last 90 days)"))}</h2>${chart(r.series, L)}` : ""}

  <h2>${esc(L("Ölçümler (son 90 gün)", "Readings (last 90 days)"))}</h2>
  ${readings ? `<table><thead><tr><th>${esc(L("Zaman", "Time"))}</th><th>${esc(L("Oturum", "Session"))}</th><th>mmHg</th><th>${esc(L("Nabız", "Pulse"))}</th><th>${esc(L("Kaynak", "Source"))}</th></tr></thead><tbody>${readings}</tbody></table>` : `<p>${esc(L("Ölçüm yok.", "No readings."))}</p>`}

  ${ortho ? `<h2>${esc(L("Ortostatik testler", "Orthostatic tests"))}</h2><table><thead><tr><th>${esc(L("Zaman", "Time"))}</th><th>${esc(L("Yatarken", "Lying"))}</th><th>${esc(L("Ayakta 1. dk", "Standing 1 min"))}</th><th>${esc(L("Ayakta 3. dk", "Standing 3 min"))}</th><th>${esc(L("En büyük düşüş", "Largest drop"))}</th></tr></thead><tbody>${ortho}</tbody></table><p class="legend">${esc(L("Değerler: büyük/küçük tansiyon · nabız. Pozitif: 3 dakika içinde büyükte ≥20 (yatarken ≥140 ise ≥30) ya da küçükte ≥10 mmHg düşüş.", "Values: systolic/diastolic · pulse. Positive: a drop of ≥20 systolic (≥30 if ≥140 lying) or ≥10 mmHg diastolic within 3 minutes."))}</p>` : ""}

  <p class="note">${esc(r.limits)}</p>
  <footer>${esc(L("Kaynaklar", "Sources"))}: ${r.sources.map((x) => `${esc(x.short)} (doi:${esc(x.doi)})`).join("; ")}.<br>${esc(L("Biyokart tıbbi bir cihaz değildir ve tanı koymaz.", "Biyokart is not a medical device and does not diagnose."))}</footer>
</main>
</body>
</html>`;
}

module.exports = { bpReportHtml };
