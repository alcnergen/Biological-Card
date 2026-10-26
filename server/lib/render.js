"use strict";

// Analiz sonucunu paylaşılabilir 600×750 SVG karta dönüştürür.

const { fmtH } = require("./analyze");

const W = 600;
const H = 750;
const FONT = "Plus Jakarta Sans, Inter, Segoe UI, Roboto, Helvetica, Arial, sans-serif";

const THEMES = {
  amber: { c1: "#1A0F0A", glow: "#FF8A3D", alt: "#FFC266" },
  coral: { c1: "#1C0B0E", glow: "#FF5E57", alt: "#FF9A8B" },
  violet: { c1: "#0F0D1F", glow: "#8C7CFF", alt: "#B9A8FF" },
  mint: { c1: "#0A1712", glow: "#3DDC97", alt: "#9BF0C9" },
};
const DEFAULT_THEME = { age: "amber", heart: "coral", sleep: "violet", recovery: "mint" };
const THEME_ORDER = ["amber", "coral", "violet", "mint"];

const { t } = require("./i18n");

// Kart dili: render() çağrısı süresince ayarlanır (eşzamanlı çizim)
let LANG = "tr";
const L = (tr, en) => (LANG === "en" ? en : tr);

const TYPES = {
  age: { label: "Biyolojik yaş", tag: "BİYOLOJİK YAŞ", labelEn: "Biological age", tagEn: "BIOLOGICAL AGE" },
  heart: { label: "Kalp sağlığı", tag: "KALP SAĞLIĞI", labelEn: "Heart health", tagEn: "HEART HEALTH" },
  sleep: { label: "Uyku", tag: "UYKU", labelEn: "Sleep", tagEn: "SLEEP" },
  recovery: { label: "Toparlanma", tag: "TOPARLANMA", labelEn: "Recovery", tagEn: "RECOVERY" },
};

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nf = (v, d = 0) => (v == null ? "—" : Number(v).toLocaleString(LANG === "en" ? "en-US" : "tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d }));
const tagOf = (type) => L(TYPES[type].tag, TYPES[type].tagEn);
const pct = (v) => (LANG === "en" ? `${v}%` : `%${v}`);
const mins = (v) => `${v} ${L("dk", "min")}`;
const signed = (v, d = 0) => (v == null ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : "±"}${nf(Math.abs(v), d)}`);
const MONTHS = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmtDate = (iso) => { const [y, m, d] = iso.split("-").map(Number); return LANG === "en" ? `${MONTHS_EN[m - 1]} ${d}, ${y}` : `${d} ${MONTHS[m - 1]} ${y}`; };

function frame(t, { tag, title, sub, body }) {
  const tagW = tag.length * 8.6 + 40;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(title)}">
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${t.c1}"/><stop offset="1" stop-color="#0B0B10"/></linearGradient>
<radialGradient id="glow" cx="0.85" cy="0.1" r="0.75"><stop offset="0" stop-color="${t.glow}" stop-opacity="0.5"/><stop offset="1" stop-color="${t.glow}" stop-opacity="0"/></radialGradient>
<linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${t.glow}" stop-opacity="0.42"/><stop offset="1" stop-color="${t.glow}" stop-opacity="0"/></linearGradient>
<pattern id="grid" width="30" height="30" patternUnits="userSpaceOnUse"><path d="M30 0H0V30" fill="none" stroke="#fff" stroke-opacity="0.04"/></pattern>
</defs>
<rect width="${W}" height="${H}" fill="url(#bg)"/><rect width="${W}" height="${H}" fill="url(#grid)"/><rect width="${W}" height="${H}" fill="url(#glow)"/>
<g font-family="${FONT}">
<rect x="40" y="40" width="${tagW.toFixed(0)}" height="34" rx="17" fill="#fff" fill-opacity="0.08" stroke="#fff" stroke-opacity="0.14"/>
<circle cx="58" cy="57" r="4" fill="${t.glow}"/>
<text x="70" y="62" font-size="14" font-weight="700" fill="#fff" fill-opacity="0.85" letter-spacing="0.5">${esc(tag)}</text>
<text x="40" y="128" font-size="33" font-weight="800" fill="#fff" letter-spacing="-1">${esc(title)}</text>
<text x="40" y="158" font-size="16" fill="#fff" fill-opacity="0.6">${esc(sub)}</text>
${body}
<line x1="40" y1="680" x2="560" y2="680" stroke="#fff" stroke-opacity="0.1"/>
<text x="40" y="712" font-size="14" font-weight="800" fill="#fff" fill-opacity="0.9">Biyokart</text>
<text x="560" y="712" font-size="12" fill="#fff" fill-opacity="0.4" text-anchor="end">${L("Tahmini değerlerdir · tıbbi teşhis değildir", "Estimates · not a medical diagnosis")}</text>
</g>
</svg>`;
}

function stats(items, color) {
  return items.map(([label, value, unit], i) => {
    const x = 40 + i * 190;
    return `<text x="${x}" y="580" font-size="13" fill="#fff" fill-opacity="0.55">${esc(label)}</text>`
      + `<text x="${x}" y="612" font-size="26" font-weight="800" fill="${i === 0 ? color : "#fff"}">${esc(value)}`
      + (unit ? `<tspan font-size="14" font-weight="600" fill="#fff" fill-opacity="0.55"> ${esc(unit)}</tspan>` : "")
      + "</text>";
  }).join("");
}

function smoothPath(pts) {
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const mx = ((x0 + x1) / 2).toFixed(1);
    d += ` C${mx} ${y0.toFixed(1)} ${mx} ${y1.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }
  return d;
}

function lineChart(series, { x, y, w, h, color, label }) {
  const vals = series.map((v, i) => [i, v]).filter(([, v]) => v != null);
  if (vals.length < 3) return null;
  let lo = Math.min(...vals.map((p) => p[1]));
  let hi = Math.max(...vals.map((p) => p[1]));
  if (hi - lo < 1) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.15;
  lo -= pad; hi += pad;
  const n = series.length - 1;
  const pts = vals.map(([i, v]) => [x + (i / n) * w, y + h - ((v - lo) / (hi - lo)) * h]);
  const d = smoothPath(pts);
  const [ex, ey] = pts[pts.length - 1];
  const [sx] = pts[0];
  return `<text x="${x}" y="${y - 18}" font-size="13" fill="#fff" fill-opacity="0.55">${esc(label)}</text>`
    + [0, 0.5, 1].map((f) => `<line x1="${x}" x2="${x + w}" y1="${(y + h * f).toFixed(1)}" y2="${(y + h * f).toFixed(1)}" stroke="#fff" stroke-opacity="0.06"/>`).join("")
    + `<path d="${d} L${ex.toFixed(1)} ${y + h} L${sx.toFixed(1)} ${y + h} Z" fill="url(#fade)"/>`
    + `<path d="${d}" fill="none" stroke="${color}" stroke-width="3.5" stroke-linecap="round"/>`
    + `<circle cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" r="14" fill="${color}" fill-opacity="0.25"/><circle cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" r="7" fill="${color}"/>`
    + `<text x="${x}" y="${y + h + 24}" font-size="11" fill="#fff" fill-opacity="0.35">${series.length} hafta önce</text>`
    + `<text x="${x + w}" y="${y + h + 24}" font-size="11" fill="#fff" fill-opacity="0.35" text-anchor="end">bu hafta</text>`;
}

function ring(cx, cy, r, frac, color, width = 16) {
  const c = 2 * Math.PI * r;
  const f = Math.max(0.001, Math.min(1, frac));
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#fff" stroke-opacity="0.08" stroke-width="${width}"/>`
    + `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-dasharray="${(c * f).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 ${cx} ${cy})"/>`;
}

// Seri yoksa (örn. elle tek gün girildiyse) göstergeleri norm çubuklarıyla anlat
function normBars(rows, t, { y = 220, label = L("Yaşına göre karşılaştırma", "Compared with your age") } = {}) {
  const usable = rows.filter((r) => r.value != null).slice(0, 4);
  if (!usable.length) return "";
  return `<text x="40" y="${y}" font-size="13" fill="#fff" fill-opacity="0.55">${esc(label)}</text>`
    + usable.map((r, i) => {
      const yy = y + 30 + i * 62;
      const frac = Math.max(0.04, Math.min(1, r.frac));
      return `<text x="40" y="${yy + 14}" font-size="15" font-weight="700" fill="#fff">${esc(r.label)}</text>`
        + `<text x="560" y="${yy + 14}" font-size="15" font-weight="800" fill="${t.glow}" text-anchor="end">${esc(r.text)}</text>`
        + `<rect x="40" y="${yy + 26}" width="520" height="10" rx="5" fill="#fff" fill-opacity="0.08"/>`
        + `<rect x="40" y="${yy + 26}" width="${(520 * frac).toFixed(0)}" height="10" rx="5" fill="${t.glow}"/>`;
    }).join("");
}

function sub(a) {
  const span = a.period.days > 1 ? L(`son ${a.period.days} gün`, `last ${a.period.days} days`) : fmtDate(a.period.to);
  return `${t(LANG, a.source)} · ${span}`;
}

// --- Kart türleri -----------------------------------------------------------------

function ageCard(a, t, variant) {
  const b = a.bioAge;
  const age = a.profile.age;
  const title = b.delta <= -1 ? L("Bedenin, takviminden genç", "Younger than the calendar says") : b.delta >= 1 ? L("Toparlanma payın var", "Room to recover") : L("Takvimle aynı ritimde", "In step with the calendar");
  const deltaTxt = L(`takvim yaşı ${age} · ${signed(Math.round(b.delta))}`, `calendar age ${age} · ${signed(Math.round(b.delta))}`);
  const deltaColor = b.delta <= 0 ? "#3DDC97" : "#FFC266";
  let body;
  if (variant % 2 === 0) {
    const frac = Math.max(0.15, Math.min(0.95, b.value / (age + 15)));
    body = ring(300, 370, 140, frac, t.glow, 22) + ring(300, 370, 108, Math.min(0.95, age / (age + 15)), t.alt, 12)
      + `<text x="300" y="368" font-size="92" font-weight="800" fill="#fff" text-anchor="middle" letter-spacing="-4">${Math.round(b.value)}</text>`
      + `<text x="300" y="404" font-size="16" fill="#fff" fill-opacity="0.6" text-anchor="middle">${L("biyolojik yaş", "biological age")}</text>`
      + `<rect x="${300 - deltaTxt.length * 4.4 - 14}" y="422" width="${deltaTxt.length * 8.8 + 28}" height="30" rx="15" fill="${deltaColor}" fill-opacity="0.15"/>`
      + `<text x="300" y="442" font-size="14" font-weight="700" fill="${deltaColor}" text-anchor="middle">${esc(deltaTxt)}</text>`;
  } else {
    body = `<text x="40" y="270" font-size="112" font-weight="800" fill="#fff" letter-spacing="-5">${Math.round(b.value)}</text>`
      + `<text x="${40 + String(Math.round(b.value)).length * 62 + 12}" y="270" font-size="18" fill="#fff" fill-opacity="0.6">${L("biyolojik yaş", "biological age")}</text>`
      + `<text x="40" y="304" font-size="15" font-weight="700" fill="${deltaColor}">${esc(deltaTxt)}</text>`
      + `<text x="40" y="350" font-size="13" fill="#fff" fill-opacity="0.55">${L("Neler etkiliyor (yıl)", "What's driving it (years)")}</text>`
      + `<line x1="300" x2="300" y1="364" y2="${364 + b.factors.length * 34}" stroke="#fff" stroke-opacity="0.18"/>`
      + b.factors.slice(0, 5).map((f, i) => {
        const yy = 370 + i * 34;
        const w = Math.min(130, Math.abs(f.years) * 40);
        const good = f.years <= 0;
        return `<text x="40" y="${yy + 15}" font-size="14" fill="#fff" fill-opacity="0.8">${esc(f.label)}</text>`
          + `<rect x="${good ? 300 - w : 300}" y="${yy + 3}" width="${Math.max(3, w).toFixed(0)}" height="16" rx="5" fill="${good ? "#3DDC97" : "#FFC266"}" fill-opacity="0.85"/>`
          + `<text x="560" y="${yy + 15}" font-size="14" font-weight="700" fill="${good ? "#3DDC97" : "#FFC266"}" text-anchor="end">${signed(f.years, 1)}</text>`;
      }).join("");
  }
  const m = a.metrics;
  body += stats([[L("VO₂ maks", "VO₂ max"), nf(m.vo2, 1), "ml/kg"], [L("Dinlenik nabız", "Resting HR"), nf(m.rhr), "bpm"], ["HRV", nf(m.hrv), "ms"]], t.glow);
  const tag = b.method === "phenoage" ? L("BİYOLOJİK YAŞ · KAN (PHENOAGE)", "BIOLOGICAL AGE · BLOOD (PHENOAGE)") : L("BİYOLOJİK YAŞ · SAAT VERİSİ", "BIOLOGICAL AGE · WATCH DATA");
  return frame(t, { tag, title, sub: sub(a), body });
}

function heartCard(a, t, variant) {
  const h = a.heart;
  const tr = a.trend.rhr;
  const title = tr != null && tr <= -1 ? L(`Kalbin ${nf(Math.abs(tr))} atım daha sakin`, `Your heart is ${nf(Math.abs(tr))} beats calmer`)
    : tr != null && tr >= 1 ? L("Kalbin biraz yorgun", "Your heart is a little tired") : h.level ? L(`Kardiyo kapasite: ${h.level}`, `Cardio capacity: ${h.level}`) : L("Kalbinin ritmi", "Your heart's rhythm");
  let body = variant % 2 === 0
    ? lineChart(h.rhrSeries, { x: 40, y: 240, w: 520, h: 220, color: t.glow, label: L("Dinlenik nabız · haftalık ortalama (bpm)", "Resting heart rate · weekly average (bpm)") })
    : lineChart(h.hrvSeries, { x: 40, y: 330, w: 520, h: 150, color: t.glow, label: L("HRV · haftalık ortalama (ms)", "HRV · weekly average (ms)") });
  if (variant % 2 === 1 && body) {
    body = `<text x="40" y="262" font-size="96" font-weight="800" fill="#fff" letter-spacing="-4">${nf(h.rhr)}</text>`
      + `<text x="${40 + String(h.rhr ?? "—").length * 54 + 12}" y="262" font-size="18" fill="#fff" fill-opacity="0.6">${L("bpm dinlenik", "bpm resting")}</text>` + body;
  }
  if (!body) {
    const age = a.profile.age;
    const m = a.metrics;
    body = normBars([
      { label: L("Dinlenik nabız", "Resting heart rate"), value: m.rhr, text: `${nf(m.rhr)} bpm`, frac: m.rhr ? (90 - m.rhr) / 45 : 0 },
      { label: "HRV", value: m.hrv, text: `${nf(m.hrv)} ms`, frac: m.hrv ? m.hrv / (Math.max(20, 72 - 0.8 * age) * 1.6) : 0 },
      { label: L("VO₂ maks", "VO₂ max"), value: m.vo2, text: `${nf(m.vo2, 1)}`, frac: m.vo2 ? m.vo2 / 60 : 0 },
    ], t, { label: L("Yaş ortalamasına göre (çubuk ne kadar uzunsa o kadar iyi)", "Against your age average (longer bar is better)") });
  }
  body += stats([[L("Dinlenik nabız", "Resting HR"), nf(h.rhr), "bpm"], [L("Değişim", "Change"), signed(tr), "bpm"], [L("Kardiyo", "Cardio"), h.level || "—", ""]], t.glow);
  return frame(t, { tag: tagOf("heart"), title, sub: sub(a), body });
}

function sleepCard(a, t, variant) {
  const s = a.sleep;
  if (!s) {
    return frame(t, {
      tag: tagOf("sleep"), title: L("Uyku verisi bulunamadı", "No sleep data found"), sub: sub(a),
      body: `<text x="40" y="320" font-size="18" fill="#fff" fill-opacity="0.7">${L("Saatini gece takıp tekrar dene ya da", "Wear your watch overnight and try again,")}</text><text x="40" y="348" font-size="18" fill="#fff" fill-opacity="0.7">${L("uyku içeren bir dışa aktarma yükle.", "or upload an export that includes sleep.")}</text>`,
    });
  }
  const n = s.lastNight;
  const title = n.score >= 85 ? L("Harika bir gece", "A great night") : n.score >= 70 ? L("Dinlendirici bir gece", "A restful night") : L("Kısa kalan bir gece", "A short night");
  let body = "";
  if (variant % 2 === 0 && n.staged) {
    // Son gecenin evre dağılımı
    const parts = [[L("Derin", "Deep"), n.deep, t.glow], ["REM", n.rem, t.alt], [L("Hafif", "Light"), n.core, "#5B8CFF"], [L("Uyanık", "Awake"), n.awake, "#FFC266"]].filter((p) => p[1] > 0);
    const total = parts.reduce((x, p) => x + p[1], 0);
    let x = 40;
    body += `<text x="40" y="220" font-size="13" fill="#fff" fill-opacity="0.55">${L("Son gece", "Last night")} · ${esc(fmtDate(n.date))}</text>`;
    body += `<text x="40" y="290" font-size="64" font-weight="800" fill="#fff" letter-spacing="-2">${esc(fmtH(n.total / 60, LANG))}</text>`;
    parts.forEach(([, v, c], i) => {
      const w = (v / total) * 520;
      body += `<rect x="${x.toFixed(1)}" y="316" width="${Math.max(2, w - 4).toFixed(1)}" height="22" rx="7" fill="${c}"/>`;
      x += w;
      void i;
    });
    body += parts.map(([l, v, c], i) => `<circle cx="${48 + i * 130}" cy="364" r="6" fill="${c}"/><text x="${60 + i * 130}" y="369" font-size="13" fill="#fff" fill-opacity="0.75">${l} ${mins(Math.round(v))}</text>`).join("");
    body += nightBars(s.series, t, 410, 120);
  } else {
    body += `<text x="40" y="220" font-size="13" fill="#fff" fill-opacity="0.55">${L("7 gecelik ortalama", "7-night average")}</text>`;
    body += `<text x="40" y="300" font-size="72" font-weight="800" fill="#fff" letter-spacing="-3">${esc(fmtH(s.avgH, LANG))}</text>`;
    body += nightBars(s.series, t, 340, 190);
  }
  body += stats([[L("Uyku skoru", "Sleep score"), nf(s.score), "/100"], [L("Derin uyku", "Deep sleep"), n.staged ? mins(n.deep) : "—", ""], ["REM", n.staged ? mins(n.rem) : "—", ""]], t.glow);
  return frame(t, { tag: tagOf("sleep"), title, sub: sub(a), body });
}

function nightBars(series, t, y, h) {
  if (!series.length) return "";
  const max = Math.max(9, ...series.map((s) => s.h));
  const bw = 520 / 14;
  return `<text x="40" y="${y}" font-size="13" fill="#fff" fill-opacity="0.55">${L(`Son ${series.length} gece (saat)`, `Last ${series.length} nights (hours)`)}</text>`
    + `<line x1="40" x2="560" y1="${(y + 16 + h - (7 / max) * h).toFixed(1)}" y2="${(y + 16 + h - (7 / max) * h).toFixed(1)}" stroke="#fff" stroke-opacity="0.25" stroke-dasharray="4 6"/>`
    + `<text x="560" y="${(y + 10 + h - (7 / max) * h).toFixed(1)}" font-size="11" fill="#fff" fill-opacity="0.45" text-anchor="end">${L("7 sa", "7 h")}</text>`
    + series.map((s, i) => {
      const bh = (s.h / max) * h;
      const x = 40 + i * bw + 4;
      return `<rect x="${x.toFixed(1)}" y="${(y + 16 + h - bh).toFixed(1)}" width="${(bw - 8).toFixed(1)}" height="${bh.toFixed(1)}" rx="6" fill="${t.glow}" fill-opacity="${i === series.length - 1 ? 1 : 0.4}"/>`;
    }).join("");
}

function recoveryCard(a, t, variant) {
  const r = a.recovery;
  if (!r) {
    return frame(t, { tag: tagOf("recovery"), title: L("Toparlanma hesaplanamadı", "Recovery couldn't be calculated"), sub: sub(a), body: `<text x="40" y="320" font-size="18" fill="#fff" fill-opacity="0.7">${L("HRV, nabız ya da uyku verisi gerekli.", "HRV, heart rate or sleep data is needed.")}</text>` });
  }
  const col = (s) => (s == null ? "#555" : s >= 70 ? "#3DDC97" : s >= 45 ? "#FFC266" : "#FF5E57");
  const dayName = (iso) => (LANG === "en" ? ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] : ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"])[new Date(`${iso}T12:00:00`).getDay()];
  let body = "";
  if (variant % 2 === 0) {
    const step = r.week.length > 1 ? 420 / (r.week.length - 1) : 0;
    body += r.week.map((d, i) => {
      const cx = Math.round((r.week.length > 1 ? 90 + i * step : 300));
      return ring(cx, 290, 26, (d.score ?? 0) / 100, col(d.score), 8)
        + `<text x="${cx}" y="295" font-size="13" font-weight="700" fill="#fff" text-anchor="middle">${d.score ?? "—"}</text>`
        + `<text x="${cx}" y="342" font-size="12" fill="#fff" fill-opacity="0.55" text-anchor="middle">${dayName(d.date)}</text>`;
    }).join("");
    body += `<rect x="40" y="390" width="520" height="92" rx="18" fill="#fff" fill-opacity="0.05" stroke="#fff" stroke-opacity="0.08"/>`
      + `<text x="64" y="428" font-size="17" font-weight="800" fill="${col(r.score)}">${esc(r.label)}</text>`
      + `<text x="64" y="456" font-size="14" fill="#fff" fill-opacity="0.6">${esc(recoveryNote(r))}</text>`;
  } else {
    body += ring(300, 350, 130, r.score / 100, col(r.score), 24)
      + `<text x="300" y="360" font-size="86" font-weight="800" fill="#fff" text-anchor="middle" letter-spacing="-3">${pct(r.score)}</text>`
      + `<text x="300" y="398" font-size="16" fill="${col(r.score)}" font-weight="700" text-anchor="middle">${esc(r.label)}</text>`;
  }
  body += stats([[L("Toparlanma", "Recovery"), pct(r.score), ""], ["HRV", nf(a.metrics.hrv), "ms"], [L("Uyku borcu", "Sleep debt"), r.sleepDebt == null ? "—" : nf(r.sleepDebt), r.sleepDebt == null ? "" : L("dk", "min")]], col(r.score));
  return frame(t, { tag: tagOf("recovery"), title: L("Haftanın ritmi", "Your week's rhythm"), sub: sub(a), body });
}

function recoveryNote(r) {
  const bits = [];
  if (r.hrvVsBase != null) bits.push(L(`HRV ortalamanın %${Math.abs(r.hrvVsBase)} ${r.hrvVsBase >= 0 ? "üzerinde" : "altında"}`, `HRV ${Math.abs(r.hrvVsBase)}% ${r.hrvVsBase >= 0 ? "above" : "below"} average`));
  if (r.sleepDebt != null) bits.push(r.sleepDebt < 30 ? L("uyku borcun yok", "no sleep debt") : L(`uyku borcun ${r.sleepDebt} dk`, `sleep debt ${r.sleepDebt} min`));
  return bits.length ? `${bits.join(", ")}.` : L("Son günlerin verisine göre hesaplandı.", "Calculated from recent days' data.");
}

const RENDERERS = { age: ageCard, heart: heartCard, sleep: sleepCard, recovery: recoveryCard };

function render(analysis, { type, theme = "auto", variant = 0, lang = analysis.lang || "tr" }) {
  if (!RENDERERS[type]) throw new Error(`Bilinmeyen kart türü: ${type}`);
  LANG = lang === "en" ? "en" : "tr";
  let key = THEMES[theme] ? theme : DEFAULT_THEME[type];
  // "Otomatik" temada yeniden üretim renk paletini de değiştirir
  if (!THEMES[theme] && variant >= 2) key = THEME_ORDER[(THEME_ORDER.indexOf(key) + Math.floor(variant / 2)) % THEME_ORDER.length];
  const svg = RENDERERS[type](analysis, THEMES[key], variant);
  return { svg, theme: key, ...summary(analysis, type) };
}

// Panel kartı için başlık ve öne çıkan değer
function summary(a, type) {
  switch (type) {
    case "age": return { title: L(`Biyolojik yaş ${Math.round(a.bioAge.value)}`, `Biological age ${Math.round(a.bioAge.value)}`), headline: L(`${signed(Math.round(a.bioAge.delta))} yıl`, `${signed(Math.round(a.bioAge.delta))} years`) };
    case "heart": return { title: L(`Dinlenik nabız ${nf(a.heart.rhr)} bpm`, `Resting HR ${nf(a.heart.rhr)} bpm`), headline: a.heart.level || L("Kalp", "Heart") };
    case "sleep": return { title: a.sleep ? L(`Uyku ${fmtH(a.sleep.avgH)}`, `Sleep ${fmtH(a.sleep.avgH, "en")}`) : L("Uyku", "Sleep"), headline: a.sleep ? L(`Skor ${a.sleep.score}`, `Score ${a.sleep.score}`) : "—" };
    default: return { title: a.recovery ? L(`Toparlanma %${a.recovery.score}`, `Recovery ${a.recovery.score}%`) : L("Toparlanma", "Recovery"), headline: a.recovery ? a.recovery.label : "—" };
  }
}

module.exports = { render, TYPES, THEMES };
