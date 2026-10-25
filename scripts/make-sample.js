"use strict";

// samples/ornek-apple-health.xml dosyasını üretir: 120 günlük, gerçekçi
// Apple Sağlık dışa aktarımı (nabız, dinlenik nabız, HRV, VO₂ maks, adım, uyku evreleri,
// gece oksijen satürasyonu, solunum hızı ve haftada üç kez tansiyon ölçümü).
// Çalıştır: node scripts/make-sample.js

const fs = require("node:fs");
const path = require("node:path");

let seed = 42;
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const gauss = () => { let s = 0; for (let i = 0; i < 6; i++) s += rand(); return s - 3; };
const pad = (n) => String(n).padStart(2, "0");
const fmt = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} +0300`;

const DAYS = 120;
const END = Date.UTC(2026, 9, 20); // 20 Ekim 2026 (yerel saat gibi kullanılır)
const WATCH = 'sourceName="Apple Watch" sourceVersion="11.0" device="&lt;&lt;HKDevice&gt;, name:Apple Watch, model:Watch&gt;"';
const PHONE = 'sourceName="iPhone" sourceVersion="18.0"';

const out = [];
out.push('<?xml version="1.0" encoding="UTF-8"?>');
out.push("<!DOCTYPE HealthData>");
out.push('<HealthData locale="tr_TR">');
out.push(' <ExportDate value="2026-10-20 21:14:03 +0300"/>');
out.push(' <Me HKCharacteristicTypeIdentifierDateOfBirth="1990-03-12" HKCharacteristicTypeIdentifierBiologicalSex="HKBiologicalSexMale" HKCharacteristicTypeIdentifierBloodType="HKBloodTypeNotSet"/>');

const rec = (type, src, unit, start, end, value) =>
  out.push(` <Record type="${type}" ${src} unit="${unit}" creationDate="${fmt(end)}" startDate="${fmt(start)}" endDate="${fmt(end)}" value="${value}"/>`);

for (let i = DAYS - 1; i >= 0; i--) {
  const day = new Date(END - i * 86400000);
  const p = 1 - i / DAYS; // 0 → 1: zamanla form gelişiyor
  const weekend = [0, 6].includes(day.getUTCDay());
  const rhr = 61 - 7 * p + gauss() * 1.2;
  const hrvBase = 52 + 16 * p;

  // Saatlik nabız
  for (let h = 0; h < 24; h += 1) {
    const t = new Date(day.getTime() + h * 3600000 + Math.floor(rand() * 1800) * 1000);
    const asleep = h < 7;
    const v = asleep ? rhr - 4 + gauss() * 2 : rhr + 14 + gauss() * 8 + (h === 18 && !weekend ? 55 : 0);
    rec("HKQuantityTypeIdentifierHeartRate", WATCH, "count/min", t, t, Math.round(v));
  }
  rec("HKQuantityTypeIdentifierRestingHeartRate", WATCH, "count/min", day, new Date(day.getTime() + 86399000), Math.round(rhr));

  // HRV: günde 3 ölçüm
  for (const h of [3, 9, 15]) {
    const t = new Date(day.getTime() + h * 3600000 + 1200000);
    const v = Math.max(18, hrvBase + gauss() * 9 - (h === 15 ? 6 : 0));
    rec("HKQuantityTypeIdentifierHeartRateVariabilitySDNN", WATCH, "ms", t, new Date(t.getTime() + 60000), v.toFixed(4));
  }

  // VO2 maks: haftada bir
  if (day.getUTCDay() === 2) {
    const t = new Date(day.getTime() + 19 * 3600000);
    rec("HKQuantityTypeIdentifierVO2Max", WATCH, "mL/min·kg", t, t, (44 + 3.2 * p + gauss() * 0.4).toFixed(2));
  }

  // Gece SpO2 (oran olarak) ve solunum hızı
  for (const h of [1, 3, 5]) {
    const t = new Date(day.getTime() + h * 3600000 + 600000);
    rec("HKQuantityTypeIdentifierOxygenSaturation", WATCH, "%", t, t, Math.min(1, 0.965 + gauss() * 0.008).toFixed(3));
    rec("HKQuantityTypeIdentifierRespiratoryRate", WATCH, "count/min", t, t, (14.2 + gauss() * 0.6).toFixed(1));
  }

  // Tansiyon: Pzt/Çar/Cmt sabah, bağlı tansiyon aleti (hafif yüksek, zamanla iniyor)
  if ([1, 3, 6].includes(day.getUTCDay())) {
    const t = new Date(day.getTime() + 8 * 3600000);
    const cuff = 'sourceName="Omron Connect" sourceVersion="7.0"';
    rec("HKQuantityTypeIdentifierBloodPressureSystolic", cuff, "mmHg", t, t, Math.round(131 - 6 * p + gauss() * 4));
    rec("HKQuantityTypeIdentifierBloodPressureDiastolic", cuff, "mmHg", t, t, Math.round(83 - 3 * p + gauss() * 3));
  }

  // Adımlar: saat ve telefon ayrı ayrı (çift sayım filtrelenmeli)
  const steps = Math.round((weekend ? 7200 : 9800) + 2400 * p + gauss() * 1800);
  const blocks = [8, 10, 12, 13, 15, 17, 18, 20];
  blocks.forEach((h, k) => {
    const t = new Date(day.getTime() + h * 3600000);
    const share = Math.round(steps / blocks.length + gauss() * 120);
    rec("HKQuantityTypeIdentifierStepCount", WATCH, "count", t, new Date(t.getTime() + 1500000), share);
    if (k % 2 === 0) rec("HKQuantityTypeIdentifierStepCount", PHONE, "count", t, new Date(t.getTime() + 1500000), Math.round(share * 0.8));
  });
  rec("HKQuantityTypeIdentifierActiveEnergyBurned", WATCH, "kcal", new Date(day.getTime() + 8 * 3600000), new Date(day.getTime() + 22 * 3600000), Math.round(420 + 160 * p + gauss() * 90));

  // Uyku: önceki gece 23:00 civarı başlar
  let t = new Date(day.getTime() - 3600000 * (1 + rand() * 0.8));
  const totalMin = (weekend ? 470 : 430) + 20 * p + gauss() * 30;
  let slept = 0;
  let cycle = 0;
  while (slept < totalMin) {
    const seq = [["AsleepCore", 25 + rand() * 15], ["AsleepDeep", cycle < 2 ? 35 + rand() * 20 : 10 + rand() * 10], ["AsleepCore", 15 + rand() * 10], ["AsleepREM", 12 + cycle * 6 + rand() * 8]];
    if (rand() < 0.3) seq.push(["Awake", 2 + rand() * 4]);
    for (const [stage, mins] of seq) {
      const end = new Date(t.getTime() + mins * 60000);
      rec("HKCategoryTypeIdentifierSleepAnalysis", WATCH, "", t, end, `HKCategoryValueSleepAnalysis${stage}`);
      if (stage !== "Awake") slept += mins;
      t = end;
      if (slept >= totalMin) break;
    }
    cycle++;
  }
}

out.push("</HealthData>");
const file = path.join(__dirname, "..", "samples", "ornek-apple-health.xml");
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, `${out.join("\n")}\n`);
console.log(`${file} · ${(fs.statSync(file).size / 1e6).toFixed(1)} MB · ${out.length} satır`);
