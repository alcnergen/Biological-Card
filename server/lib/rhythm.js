"use strict";

// Ritim takibi: sinüs bradikardisi olanlar için kılavuzlara dayalı izlem.
// Teşhis koymaz. Kılavuzlarda kalp pili için kesin bir nabız ya da duraklama sınırı yoktur;
// belirleyici olan belirtinin düşük nabızla aynı anda olmasıdır (ACC/AHA/HRS 2018, ESC 2021).
// Bu yüzden modül nabzı belirti günlüğüyle eşler, geri döndürülebilir nedenleri tarar ve
// ne zaman hekime ya da acile başvurulacağını söyler. Saatin optik sensörü duraklamaları
// (pause) güvenilir ölçemez; Holter ya da olay kaydedicinin yerine geçmez.
// Şiddet: info < watch (izle) < consult (hekime danış) < urgent (acil)

const crypto = require("node:crypto");
const { pick, localParts } = require("./i18n");
const { UserError } = require("./ingest");

const SOURCES = {
  acc2018: {
    tr: "Kusumoto ve ark., 2018 ACC/AHA/HRS bradikardi ve ileti gecikmesi kılavuzu, Circulation 2019",
    en: "Kusumoto et al., 2018 ACC/AHA/HRS guideline on bradycardia and cardiac conduction delay, Circulation 2019",
    doi: "10.1161/CIR.0000000000000628",
  },
  esc2021: {
    tr: "Glikson ve ark., 2021 ESC kalp pili ve CRT kılavuzu, Eur Heart J 2021",
    en: "Glikson et al., 2021 ESC guidelines on cardiac pacing and CRT, Eur Heart J 2021",
    doi: "10.1093/eurheartj/ehab364",
  },
  af2023: {
    tr: "Joglar ve ark., 2023 ACC/AHA/ACCP/HRS atriyal fibrilasyon kılavuzu, Circulation 2024",
    en: "Joglar et al., 2023 ACC/AHA/ACCP/HRS atrial fibrillation guideline, Circulation 2024",
    doi: "10.1161/CIR.0000000000001193",
  },
};

/** Belirti türleri: "now" olanlar hemen acil yönlendirmesi gerektirir */
const SYMPTOMS = {
  syncope: { tr: "Bayılma", en: "Fainting", urgentDays: 7 },
  presyncope: { tr: "Bayılacak gibi olma", en: "Nearly fainting" },
  dizziness: { tr: "Baş dönmesi", en: "Dizziness" },
  fatigue: { tr: "Açıklanamayan yorgunluk", en: "Unexplained tiredness" },
  dyspnea: { tr: "Eforla nefes darlığı", en: "Shortness of breath on exertion" },
  exercise: { tr: "Eforda hızlı yorulma", en: "Tiring quickly with exercise" },
  palpitations: { tr: "Çarpıntı", en: "Palpitations" },
  confusion: { tr: "Dalgınlık, bulanık düşünme", en: "Confusion or foggy thinking" },
  chestPain: { tr: "Göğüs ağrısı", en: "Chest pain", urgentDays: 1 },
};

/** Nabzı yavaşlatabilen ilaçlar (ACC/AHA/HRS 2018, geri döndürülebilir nedenler) */
const MEDS = {
  betaBlocker: { tr: "Beta bloker (metoprolol, bisoprolol, atenolol, nebivolol, propranolol, karvedilol)", en: "Beta blocker (metoprolol, bisoprolol, atenolol, nebivolol, propranolol, carvedilol)" },
  eyeDrops: { tr: "Beta bloker göz damlası (timolol)", en: "Beta-blocker eye drops (timolol)" },
  ccb: { tr: "Verapamil ya da diltiazem", en: "Verapamil or diltiazem" },
  digoxin: { tr: "Digoksin", en: "Digoxin" },
  antiarrhythmic: { tr: "Amiodaron, dronedaron, sotalol, flekainid ya da propafenon", en: "Amiodarone, dronedarone, sotalol, flecainide or propafenone" },
  ivabradine: { tr: "İvabradin", en: "Ivabradine" },
  clonidine: { tr: "Klonidin", en: "Clonidine" },
  cholinesterase: { tr: "Donepezil, rivastigmin ya da galantamin", en: "Donepezil, rivastigmine or galantamine" },
  lithium: { tr: "Lityum", en: "Lithium" },
};

const DEFAULT_SETTINGS = { awakeLow: 40, doctorSet: false, doctorNote: "", meds: [], otherMeds: "" };
const LEVELS = ["info", "watch", "consult", "urgent"];

// --- Kayıtlar ---------------------------------------------------------------------------------

function settingsOf(stored) {
  return { ...DEFAULT_SETTINGS, ...(stored?.settings || {}) };
}

function cleanSettings(input, current) {
  const next = { ...current };
  if (input.awakeLow != null) {
    const v = Number(input.awakeLow);
    if (!Number.isFinite(v) || v < 25 || v > 60) throw new UserError("Uyanıkken nabız sınırı 25 ile 60 arasında olmalı.");
    next.awakeLow = Math.round(v);
  }
  if (input.doctorSet != null) next.doctorSet = Boolean(input.doctorSet);
  if (input.doctorNote != null) next.doctorNote = String(input.doctorNote).slice(0, 500);
  if (input.otherMeds != null) next.otherMeds = String(input.otherMeds).slice(0, 300);
  if (input.meds != null) {
    if (!Array.isArray(input.meds)) throw new UserError("Geçersiz ilaç listesi.");
    next.meds = [...new Set(input.meds.filter((k) => k in MEDS))];
  }
  return next;
}

function newSymptom(input, now = new Date()) {
  const type = String(input.type || "");
  if (!(type in SYMPTOMS)) throw new UserError("Bir belirti seç.");
  const at = input.at ? new Date(input.at) : now;
  if (Number.isNaN(at.getTime())) throw new UserError("Geçersiz zaman.");
  if (at - now > 5 * 60000) throw new UserError("Belirti zamanı gelecekte olamaz.");
  if (now - at > 365 * 86400000) throw new UserError("Belirti zamanı en fazla bir yıl önce olabilir.");
  return {
    id: crypto.randomUUID(),
    type,
    at: at.toISOString(),
    note: String(input.note || "").slice(0, 500),
    ecg: Boolean(input.ecg),
    createdAt: now.toISOString(),
  };
}

// --- Gün içi nabız ----------------------------------------------------------------------------

/**
 * Bir günün saatleri uyku ve uyanıklık diye ayrılır. Uyanış (wake) o günün gece yarısına göre
 * dakikadır; yatış ertesi günün kaydında (önceki akşamsa negatif) durur. Uyku penceresi
 * bilinmiyorsa 23:00-07:00 uyku sayılır.
 */
function asleepHours(day, next) {
  const wake = day?.sleep?.wake ?? 7 * 60;
  const nextBed = next?.sleep?.bed;
  const bedTonight = nextBed != null && nextBed < 0 ? 1440 + nextBed : nextBed == null ? 23 * 60 : 1440;
  const out = new Set();
  for (let h = 0; h < 24; h++) if ((h + 1) * 60 <= wake + 30 || h * 60 >= bedTonight) out.add(h);
  return out;
}

function dayProfile(day, next, threshold) {
  if (!day.hrLows?.length) return null;
  const asleep = asleepHours(day, next);
  let awakeMin = null;
  let sleepMin = null;
  let lowHours = 0;
  const hourAvg = new Map((day.hours || []).map((x) => [x.h, x.hr]));
  let sustained = 0;
  for (const [h, v] of day.hrLows) {
    if (asleep.has(h)) { if (sleepMin == null || v < sleepMin) sleepMin = v; continue; }
    if (awakeMin == null || v < awakeMin) awakeMin = v;
    if (v < threshold) lowHours++;
    const avg = hourAvg.get(h);
    if (avg != null && avg < threshold) sustained++;
  }
  return { awakeMin, sleepMin, lowHours, sustained };
}

const median = (xs) => {
  const s = xs.filter((x) => x != null).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** Belirtinin olduğu saatteki nabız (saatin en düşüğü ve ortalaması) */
function hrAt(byDate, iso, tz) {
  const { date, minutes } = localParts(new Date(iso), tz);
  const h = Math.floor(minutes / 60);
  const day = byDate.get(date);
  if (!day) return { date, hour: h, min: null, avg: null };
  const low = day.hrLows?.find((x) => x[0] === h)?.[1] ?? null;
  const avg = day.hours?.find((x) => x.h === h)?.hr ?? null;
  // Aynı saatte veri yoksa bir önceki ve sonraki saate bak
  let near = null;
  if (low == null && day.hrLows) {
    const around = day.hrLows.filter((x) => Math.abs(x[0] - h) === 1).map((x) => x[1]);
    if (around.length) near = Math.min(...around);
  }
  return { date, hour: h, min: low ?? near, avg, approximate: low == null && near != null };
}

// --- Değerlendirme ----------------------------------------------------------------------------

/**
 * @param ds    birleşik sağlık verisi (days, labs)
 * @param store { settings, symptoms }
 * @returns değerlendirme: seviye, uyarılar, günlük seri, belirtiler, nedenler
 */
function rhythmReport(ds, store = {}, { now = new Date(), tz = "Europe/Istanbul", lang = "tr" } = {}) {
  const L = pick(lang);
  const settings = settingsOf(store);
  const threshold = settings.awakeLow;
  const today = localParts(now, tz).date;
  const days = (ds.days || []).filter((d) => d.date <= today);
  const byDate = new Map(days.map((d) => [d.date, d]));
  const from90 = addDays(today, -89);
  const recent = days.filter((d) => d.date >= from90);

  // Günlük seri (son 90 gün)
  const series = recent.map((d) => {
    const p = dayProfile(d, byDate.get(addDays(d.date, 1)), threshold);
    return {
      date: d.date,
      rhr: d.rhr != null ? Math.round(d.rhr) : null,
      awakeMin: p?.awakeMin ?? null,
      sleepMin: p?.sleepMin ?? (p ? null : d.hrMin != null ? Math.round(d.hrMin) : null),
      lowHours: p?.lowHours ?? 0,
      sustained: p?.sustained ?? 0,
      lowHrEvents: d.events?.lowHr || 0,
      afibEvents: d.events?.afib || 0,
      spo2Min: d.spo2Min != null ? Math.round(d.spo2Min) : null,
      hourly: Boolean(p),
    };
  });
  const last = (n) => series.filter((s) => s.date > addDays(today, -n));
  const sum = (xs, k) => xs.reduce((a, s) => a + (s[k] || 0), 0);
  const l30 = last(30);
  const l14 = last(14);
  const prev30 = series.filter((s) => s.date <= addDays(today, -30) && s.date > addDays(today, -60));

  const rhr30 = median(l30.map((s) => s.rhr));
  // Aylık ortancalar (son 6 ay) — yavaş ve sürekli düşüş aranır
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const end = addDays(today, -30 * i);
    const start = addDays(end, -29);
    const vals = days.filter((d) => d.date >= start && d.date <= end).map((d) => d.rhr);
    const m = median(vals);
    if (m != null && vals.filter((v) => v != null).length >= 7) months.push({ end, rhr: Math.round(m * 10) / 10 });
  }

  // Belirtiler: o saatteki nabızla eşleşir
  const symptoms = (store.symptoms || []).slice().sort((a, b) => b.at.localeCompare(a.at)).map((s) => {
    const hr = hrAt(byDate, s.at, tz);
    const match = hr.min == null ? "nodata" : hr.min < threshold ? "low" : hr.min < 50 ? "borderline" : "normal";
    return { ...s, label: L(SYMPTOMS[s.type].tr, SYMPTOMS[s.type].en), hr, match };
  });

  const alerts = [];
  const add = (a) => alerts.push(a);
  const fmtDate = (iso) => new Date(iso).toLocaleDateString(lang === "en" ? "en-US" : "tr-TR", { day: "numeric", month: "long", timeZone: tz });

  // 1) Acil: yakın zamanda bayılma ya da göğüs ağrısı (tür başına tek uyarı; birden çok kayıt sayıyla gösterilir)
  for (const type of Object.keys(SYMPTOMS).filter((k) => SYMPTOMS[k].urgentDays)) {
    const recentOfType = symptoms.filter((s) => s.type === type && now - new Date(s.at) <= SYMPTOMS[type].urgentDays * 86400000);
    if (!recentOfType.length) continue;
    const s = recentOfType[0];
    const n = recentOfType.length;
    add({
      id: `urgent-${s.type}`, level: "urgent",
      title: s.type === "syncope" ? L("Yakın zamanda bayılma", "Recent fainting") : L("Göğüs ağrısı kaydettin", "You logged chest pain"),
      detail: n === 1
        ? L(`${fmtDate(s.at)} tarihinde "${s.label}" kaydettin.`, `You logged "${s.label}" on ${fmtDate(s.at)}.`)
        : L(`Son ${SYMPTOMS[type].urgentDays === 1 ? "24 saatte" : `${SYMPTOMS[type].urgentDays} günde`} ${n} kez "${s.label}" kaydettin; sonuncusu ${fmtDate(s.at)}.`,
          `You logged "${s.label}" ${n} times in the last ${SYMPTOMS[type].urgentDays === 1 ? "24 hours" : `${SYMPTOMS[type].urgentDays} days`}; the latest on ${fmtDate(s.at)}.`),
      action: s.type === "syncope"
        ? L("Bradikardisi olan birinde bayılma, kılavuzlara göre hemen değerlendirilmesi gereken bir belirtidir. Bugün acil servise başvur; yeniden bayılırsan ya da bayılma hissi sürüyorsa 112'yi ara.",
          "In someone with bradycardia, fainting needs prompt evaluation according to the guidelines. Go to an emergency department today; if you faint again or still feel faint, call your local emergency number.")
        : L("Göğüs ağrısı sürüyorsa ya da nefes darlığı, terleme veya bayılma hissi eşlik ediyorsa hemen 112'yi ara.",
          "If chest pain continues, or comes with shortness of breath, sweating or feeling faint, call your local emergency number now."),
      source: "acc2018",
    });
  }

  // 2) Belirti ile düşük nabız aynı anda (kılavuzların en önemli ölçütü)
  const matched = symptoms.filter((s) => s.match === "low" && now - new Date(s.at) <= 90 * 86400000 && !SYMPTOMS[s.type].urgentDays);
  if (matched.length) {
    add({
      id: "symptom-low", level: "consult",
      title: L("Belirti düşük nabızla aynı anda", "Symptoms at the same time as a low heart rate"),
      detail: L(`Son 90 günde ${matched.length} belirti, nabzın ${threshold}/dk'nın altında olduğu saatte kaydedildi: ${matched.slice(0, 3).map((s) => `${s.label} (${s.hr.min}/dk)`).join(", ")}.`,
        `In the last 90 days, ${matched.length} symptom${matched.length === 1 ? " was" : "s were"} logged in an hour when your heart rate was below ${threshold}/min: ${matched.slice(0, 3).map((s) => `${s.label} (${s.hr.min}/min)`).join(", ")}.`),
      action: L("Kılavuzlarda tedavi kararını belirleyen şey belirtinin düşük nabızla aynı anda olmasıdır. Bu eşleşmeleri kardiyoloğuna göster; Holter ya da olay kaydedici isteyebilir. Belirti tekrar olursa saatinde EKG kaydı al.",
        "In the guidelines, what drives treatment decisions is whether symptoms happen together with a low heart rate. Show these matches to your cardiologist; they may ask for a Holter or event monitor. If a symptom happens again, record an ECG on your watch."),
      source: "acc2018",
    });
  }

  // 3) Uyanıkken süren düşük nabız ve saatin düşük nabız bildirimleri
  const sustained14 = sum(l14, "sustained");
  const lowEvents30 = sum(l30, "lowHrEvents");
  const lowEventsPrev = sum(prev30, "lowHrEvents");
  if (sustained14 > 0 || lowEvents30 >= 3) {
    add({
      id: "awake-low", level: "consult",
      title: L("Uyanıkken süren düşük nabız", "Sustained low heart rate while awake"),
      detail: [
        sustained14 ? L(`Son 14 günde uyanıkken ${sustained14} saat boyunca ortalama nabız ${threshold}/dk'nın altında kaldı.`, `In the last 14 days, your average heart rate stayed below ${threshold}/min for ${sustained14} hour${sustained14 === 1 ? "" : "s"} while awake.`) : null,
        lowEvents30 ? L(`Saatin son 30 günde ${lowEvents30} kez düşük nabız bildirdi${lowEventsPrev ? ` (önceki 30 günde ${lowEventsPrev})` : ""}.`, `Your watch reported a low heart rate ${lowEvents30} time${lowEvents30 === 1 ? "" : "s"} in the last 30 days${lowEventsPrev ? ` (${lowEventsPrev} in the previous 30)` : ""}.`) : null,
      ].filter(Boolean).join(" "),
      action: L("Belirtin olmasa da uyanıkken nabzın uzun süre bu düzeyde kalması bir sonraki kontrolde konuşulmalı. Baş dönmesi, bayılacak gibi olma ya da halsizlik eşlik ederse daha erken başvur.",
        "Even without symptoms, a heart rate staying this low for long periods while awake should be discussed at your next check-up. If dizziness, nearly fainting or weakness comes with it, go sooner."),
      source: "acc2018",
    });
  } else {
    const dips14 = sum(l14, "lowHours");
    if (dips14 > 0) {
      add({
        id: "awake-dips", level: "watch",
        title: L("Uyanıkken kısa düşüşler", "Brief dips while awake"),
        detail: L(`Son 14 günde uyanıkken ${dips14} saatte en az bir ölçüm ${threshold}/dk'nın altına indi; saatlik ortalamalar sınırın üstünde kaldı.`,
          `In the last 14 days, at least one reading dropped below ${threshold}/min in ${dips14} awake hour${dips14 === 1 ? "" : "s"}; hourly averages stayed above the limit.`),
        action: L("Belirtisiz kısa düşüşler genellikle zararsızdır ve sensör hatası da olabilir. Bu sırada bir belirti fark edersen günlüğe kaydet.",
          "Brief dips without symptoms are usually harmless and can also be sensor errors. If you notice a symptom at such a time, log it."),
        source: "acc2018",
      });
    }
  }

  // 4) Hızlı-yavaş birlikteliği (atriyal fibrilasyon + bradikardi)
  const afib90 = sum(series, "afibEvents");
  const brady = (rhr30 != null && rhr30 < 50) || lowEvents30 > 0 || sustained14 > 0;
  if (afib90 > 0 && brady) {
    add({
      id: "tachy-brady", level: "consult",
      title: L("Düzensiz ritim bildirimi ve düşük nabız birlikte", "Irregular rhythm notifications together with a low heart rate"),
      detail: L(`Son 90 günde saatin ${afib90} kez düzensiz ritim (olası atriyal fibrilasyon) bildirdi; aynı dönemde nabzın da düşük.`,
        `In the last 90 days your watch sent ${afib90} irregular rhythm (possible atrial fibrillation) notification${afib90 === 1 ? "" : "s"}; your heart rate has also been low in the same period.`),
      action: L("Hızlı ve yavaş ritmin birlikte görülmesi (taşi-bradi sendromu) sinüs düğümü hastalığının bir biçimi olabilir ve tedavisi farklıdır. Kardiyoloğuna bu iki bulguyu birlikte göster; saatteki EKG kayıtlarını da götür.",
        "Fast and slow rhythms occurring together (tachy-brady syndrome) can be a form of sinus node disease, and it's treated differently. Show your cardiologist both findings together and bring the ECG recordings from your watch."),
      source: "af2023",
    });
  }

  // 5) Yavaş ve sürekli düşüş
  if (months.length >= 3) {
    const first = months[0].rhr;
    const lastM = months[months.length - 1].rhr;
    const steady = months.every((m, i) => i === 0 || m.rhr <= months[i - 1].rhr + 1);
    if (first - lastM >= 4 && lastM < 55 && steady) {
      add({
        id: "trend", level: "consult",
        title: L("Dinlenik nabız aylardır düşüyor", "Resting heart rate has been falling for months"),
        detail: L(`Aylık ortanca dinlenik nabzın ${months.length} ayda ${first}'den ${lastM}/dk'ya indi.`, `Your monthly median resting heart rate fell from ${first} to ${lastM}/min over ${months.length} months.`),
        action: L("Antrenmanını artırdıysan bu beklenen bir uyumdur. Antrenmanın değişmediyse ya da belirti eşlik ediyorsa bu değişikliği hekiminle konuş.",
          "If you've increased your training, this is an expected adaptation. If your training hasn't changed, or symptoms come with it, discuss this change with your doctor."),
        source: "acc2018",
      });
    }
  }

  // 6) Geri döndürülebilir nedenler: ilaçlar, tiroit, potasyum, gece oksijeni
  const causes = [];
  for (const k of settings.meds) {
    causes.push({ id: `med-${k}`, kind: "med", title: L(MEDS[k].tr, MEDS[k].en),
      detail: L("Nabzı yavaşlatabilir. Dozunu kendin değiştirme ya da bırakma; nabzın düşükse hekimine sor.", "Can slow the heart rate. Don't change the dose or stop it on your own; ask your doctor if your heart rate is low.") });
  }
  const labs = [...(ds.labs || [])].sort((a, b) => b.date.localeCompare(a.date));
  const latest = (key) => { const lab = labs.find((x) => x.values?.[key] != null); return lab ? { value: lab.values[key], date: lab.date } : null; };
  const tsh = latest("tsh");
  const k = latest("potassium");
  if (tsh && tsh.value > 4.0) causes.push({ id: "tsh", kind: "lab", level: "consult", title: L("TSH yüksek", "High TSH"),
    detail: L(`TSH ${tsh.value} mIU/L (${tsh.date}). Tiroit hormonunun azalması (hipotiroidi) nabzı yavaşlatır ve tedavi edilebilir bir nedendir.`, `TSH ${tsh.value} mIU/L (${tsh.date}). An underactive thyroid (hypothyroidism) slows the heart rate and is a treatable cause.`) });
  if (k && k.value > 5.1) causes.push({ id: "potassium", kind: "lab", level: k.value >= 6 ? "urgent" : "consult", title: L("Potasyum yüksek", "High potassium"),
    detail: L(`Potasyum ${k.value} mmol/L (${k.date}). Yüksek potasyum kalp ritmini yavaşlatabilir; ${k.value >= 6 ? "bu düzey acil değerlendirme gerektirir." : "hekimine danış."}`, `Potassium ${k.value} mmol/L (${k.date}). High potassium can slow the heart rhythm; ${k.value >= 6 ? "this level needs urgent evaluation." : "talk to your doctor."}`) });
  const lowO2Nights = l30.filter((s) => s.spo2Min != null && s.spo2Min < 90).length;
  if (lowO2Nights >= 3) causes.push({ id: "apnea", kind: "sleep", level: "consult", title: L("Gece oksijen düşüşleri", "Night-time oxygen drops"),
    detail: L(`Son 30 günde ${lowO2Nights} gece oksijenin %90'ın altına indi. Uyku apnesi gece bradikardisinin sık bir nedenidir; kılavuz uyku testi önerir.`, `In the last 30 days your oxygen dropped below 90% on ${lowO2Nights} nights. Sleep apnea is a common cause of night-time bradycardia; the guideline recommends a sleep study.`) });
  if (!tsh) causes.push({ id: "tsh-missing", kind: "missing", title: L("TSH değeri yok", "No TSH value"),
    detail: L("Kılavuz bradikardide tiroit fonksiyonunun kontrol edilmesini önerir. Son tahlilinde TSH varsa Kan tahlilleri bölümüne ekle.", "The guideline recommends checking thyroid function in bradycardia. If your latest blood test includes TSH, add it in the blood tests section.") });
  const labCauses = causes.filter((c) => c.level === "consult" || c.level === "urgent");
  if (labCauses.length) {
    add({
      id: "reversible", level: labCauses.some((c) => c.level === "urgent") ? "urgent" : "consult",
      title: L("Tedavi edilebilir olası nedenler", "Possible treatable causes"),
      detail: labCauses.map((c) => c.title).join(", "),
      action: L("Kılavuzlar kalp pili düşünülmeden önce geri döndürülebilir nedenlerin araştırılmasını ister. Bu bulguları hekiminle konuş.", "The guidelines call for reversible causes to be looked for before a pacemaker is considered. Discuss these findings with your doctor."),
      source: "acc2018",
    });
  }

  // 7) Belirtisiz düşük dinlenik nabız: izle
  if (!alerts.length && rhr30 != null && rhr30 < 50) {
    add({
      id: "asymptomatic", level: "watch",
      title: L("Belirtisiz sinüs bradikardisi", "Sinus bradycardia without symptoms"),
      detail: L(`30 günlük ortanca dinlenik nabzın ${Math.round(rhr30)}/dk; belirti ya da uyanıkken süren düşük nabız kaydı yok.`, `Your 30-day median resting heart rate is ${Math.round(rhr30)}/min, with no symptoms or sustained low heart rate while awake logged.`),
      action: L("Kılavuzlara göre belirtisiz sinüs bradikardisi tedavi gerektirmez. İzlemeye devam et; belirti olursa günlüğe kaydet.", "According to the guidelines, sinus bradycardia without symptoms doesn't need treatment. Keep monitoring; log any symptoms."),
      source: "acc2018",
    });
  }

  alerts.sort((a, b) => LEVELS.indexOf(b.level) - LEVELS.indexOf(a.level));
  const level = alerts[0]?.level || "ok";
  const hourlyDays = series.filter((s) => s.hourly).length;

  return {
    level,
    status: {
      ok: L("Takipte", "Monitoring"),
      watch: L("İzle", "Monitor"),
      consult: L("Hekimine danış", "Talk to your doctor"),
      urgent: L("Acil", "Urgent"),
    }[level],
    threshold,
    settings,
    summary: {
      rhr30: rhr30 != null ? Math.round(rhr30) : null,
      awakeMin14: Math.min(...l14.map((s) => s.awakeMin ?? Infinity)) === Infinity ? null : Math.min(...l14.map((s) => s.awakeMin ?? Infinity)),
      sleepMin14: Math.min(...l14.map((s) => s.sleepMin ?? Infinity)) === Infinity ? null : Math.min(...l14.map((s) => s.sleepMin ?? Infinity)),
      lowHrEvents30: lowEvents30,
      afibEvents90: afib90,
      symptoms90: symptoms.filter((s) => now - new Date(s.at) <= 90 * 86400000).length,
      hourlyDays,
    },
    alerts: alerts.map((a) => ({ ...a, source: a.source ? { short: L(SOURCES[a.source].tr, SOURCES[a.source].en), doi: SOURCES[a.source].doi } : null })),
    causes,
    months,
    series,
    symptoms,
    catalog: {
      symptoms: Object.entries(SYMPTOMS).map(([key, v]) => ({ key, label: L(v.tr, v.en) })),
      meds: Object.entries(MEDS).map(([key, v]) => ({ key, label: L(v.tr, v.en) })),
    },
    limits: L("Saatin optik sensörü kalpteki duraklamaları güvenilir ölçemez ve çok düşük nabızda yanılabilir. Bu sayfa Holter ya da olay kaydedicinin yerine geçmez ve tanı koymaz.",
      "Your watch's optical sensor can't reliably measure pauses in the heartbeat and can be wrong at very low heart rates. This page doesn't replace a Holter or event monitor and doesn't diagnose."),
    sources: Object.values(SOURCES).map((s) => ({ short: L(s.tr, s.en), doi: s.doi })),
  };
}

module.exports = { rhythmReport, newSymptom, cleanSettings, settingsOf, SYMPTOMS, MEDS, asleepHours };
