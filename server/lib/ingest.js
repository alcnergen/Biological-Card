"use strict";

// Sağlık verisini (Apple Health export.xml, CSV, JSON ya da elle girilen değerler)
// akış halinde okuyup günlük özetlere indirger.

const { StringDecoder } = require("node:string_decoder");

class UserError extends Error {}

const APPLE_TYPES = {
  HKQuantityTypeIdentifierHeartRate: "hr",
  HKQuantityTypeIdentifierRestingHeartRate: "rhr",
  HKQuantityTypeIdentifierHeartRateVariabilitySDNN: "hrv",
  HKQuantityTypeIdentifierVO2Max: "vo2",
  HKQuantityTypeIdentifierStepCount: "steps",
  HKQuantityTypeIdentifierActiveEnergyBurned: "energy",
  HKCategoryTypeIdentifierSleepAnalysis: "sleep",
  HKQuantityTypeIdentifierOxygenSaturation: "spo2",
  HKQuantityTypeIdentifierRespiratoryRate: "resp",
  HKQuantityTypeIdentifierBloodPressureSystolic: "sbp",
  HKQuantityTypeIdentifierBloodPressureDiastolic: "dbp",
  HKCategoryTypeIdentifierIrregularHeartRhythmEvent: "afib",
  HKCategoryTypeIdentifierLowHeartRateEvent: "lowHr",
  HKCategoryTypeIdentifierHighHeartRateEvent: "highHr",
};
const EVENT_METRICS = ["afib", "lowHr", "highHr"];
const AVG_METRICS = ["rhr", "hrv", "vo2", "hr", "spo2", "resp", "sbp", "dbp"];

const SLEEP_STAGES = {
  HKCategoryValueSleepAnalysisAsleepDeep: "deep",
  HKCategoryValueSleepAnalysisAsleepREM: "rem",
  HKCategoryValueSleepAnalysisAsleepCore: "core",
  HKCategoryValueSleepAnalysisAsleepUnspecified: "core",
  HKCategoryValueSleepAnalysisAsleep: "core",
  HKCategoryValueSleepAnalysisAwake: "awake",
  HKCategoryValueSleepAnalysisInBed: "inBed",
};

// CSV / JSON sütun adlarının kanonik karşılıkları
const COLUMN_ALIASES = {
  rhr: ["rhr", "resting_hr", "resting_heart_rate", "restingheartrate", "dinlenik_nabiz", "dinlenik_nabız"],
  hrv: ["hrv", "hrv_ms", "hrv_sdnn", "heart_rate_variability", "hrv_rmssd"],
  vo2: ["vo2", "vo2max", "vo2_max", "vo₂_maks", "vo2_maks"],
  hr: ["hr", "heart_rate", "avg_hr", "average_heart_rate", "nabiz", "nabız"],
  steps: ["steps", "step_count", "adim", "adım", "adimlar"],
  energy: ["energy", "active_energy", "active_calories", "kcal", "aktif_kalori"],
  sleepHours: ["sleep_hours", "sleep", "uyku", "uyku_saat", "sleephours"],
  sleepMin: ["sleep_minutes", "sleep_min", "uyku_dk", "total_sleep_min"],
  deepMin: ["deep_sleep_min", "deep_min", "deep", "derin_uyku_dk", "deepmin"],
  remMin: ["rem_sleep_min", "rem_min", "rem", "rem_dk", "remmin"],
  awakeMin: ["awake_min", "awake", "uyanik_dk"],
  spo2: ["spo2", "oxygen_saturation", "blood_oxygen", "spo2_avg", "oksijen"],
  spo2Min: ["spo2_min", "min_spo2"],
  resp: ["respiratory_rate", "resp_rate", "resp", "solunum"],
  sbp: ["systolic", "sbp", "sistolik", "bp_systolic", "buyuk_tansiyon"],
  dbp: ["diastolic", "dbp", "diyastolik", "bp_diastolic", "kucuk_tansiyon"],
  afib: ["afib_events", "irregular_rhythm_events", "afib"],
  lowHr: ["low_hr_events", "low_heart_rate_events"],
  highHr: ["high_hr_events", "high_heart_rate_events"],
};
const ALIAS_LOOKUP = new Map();
for (const [key, names] of Object.entries(COLUMN_ALIASES)) names.forEach((n) => ALIAS_LOOKUP.set(n, key));

const normalizeKey = (k) => String(k).trim().toLowerCase().replace(/[\s\-]+/g, "_").replace(/[()]/g, "");
const canonical = (k) => ALIAS_LOOKUP.get(normalizeKey(k)) || null;

function toNumber(v) {
  if (v == null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const n = Number(String(v).trim().replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

// "2026-09-14 06:58:12 +0300", "2026-09-14", "14.09.2026" → "2026-09-14"
function toDateKey(v) {
  if (!v) return null;
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}

function parseAppleDate(s) {
  // "2026-09-14 06:58:12 +0300" → Date
  const m = String(s || "").match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) ([+-]\d{2})(\d{2})$/);
  if (!m) return new Date(s);
  return new Date(`${m[1]}T${m[2]}${m[3]}:${m[4]}`);
}

class Collector {
  constructor() {
    this.days = new Map();
    this.records = 0;
    this.sources = new Map();
    this.profile = {};
  }

  day(date) {
    let d = this.days.get(date);
    if (!d) {
      d = { avg: {}, hrMin: null, mins: {}, counts: {}, sums: { steps: new Map(), energy: new Map() }, sleep: new Map() };
      this.days.set(date, d);
    }
    return d;
  }

  // Kayıt sayısı gün bazında tutulur; aynı gün tekrar gönderilirse çift sayılmaz
  count(date) {
    this.records += 1;
    const d = this.day(date);
    d.n = (d.n || 0) + 1;
  }

  countSource(name) {
    if (!name) return;
    this.sources.set(name, (this.sources.get(name) || 0) + 1);
  }

  addAvg(metric, date, value) {
    const d = this.day(date);
    const a = d.avg[metric] || (d.avg[metric] = [0, 0]);
    a[0] += value;
    a[1] += 1;
    if (metric === "hr" && (d.hrMin == null || value < d.hrMin)) d.hrMin = value;
    if (metric === "spo2" && (d.mins.spo2 == null || value < d.mins.spo2)) d.mins.spo2 = value;
  }

  noteMin(metric, date, value) {
    const d = this.day(date);
    if (d.mins[metric] == null || value < d.mins[metric]) d.mins[metric] = value;
  }

  addEvent(metric, date, n = 1) {
    const d = this.day(date);
    d.counts[metric] = (d.counts[metric] || 0) + n;
  }

  noteHrMin(date, value) {
    const d = this.day(date);
    if (d.hrMin == null || value < d.hrMin) d.hrMin = value;
  }

  addSum(metric, date, value, source = "veri") {
    const m = this.day(date).sums[metric];
    m.set(source, (m.get(source) || 0) + value);
  }

  addSleep(date, stage, minutes, source = "veri") {
    const d = this.day(date);
    const s = d.sleep.get(source) || { deep: 0, rem: 0, core: 0, awake: 0, inBed: 0 };
    s[stage] += minutes;
    d.sleep.set(source, s);
  }

  // Tek satırlık "geniş" kayıt (CSV satırı, JSON günü, elle giriş)
  addWide(date, row) {
    if (!date) return;
    let used = false;
    for (const metric of AVG_METRICS) {
      let v = toNumber(row[metric]);
      if (metric === "spo2" && v != null && v <= 1) v *= 100;
      if (v != null && v > 0) { this.addAvg(metric, date, v); used = true; }
    }
    let spo2Min = toNumber(row.spo2Min);
    if (spo2Min != null && spo2Min > 0) {
      if (spo2Min <= 1) spo2Min *= 100;
      this.noteMin("spo2", date, spo2Min);
      used = true;
    }
    for (const metric of EVENT_METRICS) {
      const n = toNumber(row[metric]);
      if (n != null && n > 0) { this.addEvent(metric, date, n); used = true; }
    }
    for (const metric of ["steps", "energy"]) {
      const v = toNumber(row[metric]);
      if (v != null && v >= 0) { this.addSum(metric, date, v); used = true; }
    }
    const deep = toNumber(row.deepMin) || 0;
    const rem = toNumber(row.remMin) || 0;
    const awake = toNumber(row.awakeMin) || 0;
    let total = toNumber(row.sleepMin);
    if (total == null && toNumber(row.sleepHours) != null) total = toNumber(row.sleepHours) * 60;
    if (total != null && total > 0) {
      this.addSleep(date, "deep", deep);
      this.addSleep(date, "rem", rem);
      this.addSleep(date, "core", Math.max(0, total - deep - rem));
      this.addSleep(date, "awake", awake);
      used = true;
    }
    if (used) this.count(date);
  }

  finalize(sourceFallback) {
    const days = [...this.days.keys()].sort().map((date) => {
      const d = this.days.get(date);
      const avg = (k) => (d.avg[k] ? d.avg[k][0] / d.avg[k][1] : null);
      // Telefon + saat aynı adımı iki kez sayar; en yüksek tek kaynağı al
      const maxSource = (m) => (m.size ? Math.max(...m.values()) : null);
      let sleep = null;
      for (const s of d.sleep.values()) {
        const asleep = s.deep + s.rem + s.core;
        const total = asleep || s.inBed;
        if (!sleep || total > sleep.total) sleep = { deep: s.deep, rem: s.rem, core: s.core || (asleep ? 0 : s.inBed), awake: s.awake, total, staged: s.deep + s.rem > 0 };
      }
      return {
        date,
        hr: avg("hr"),
        hrMin: d.hrMin,
        n: d.n || 0,
        spo2: avg("spo2"),
        spo2Min: d.mins.spo2 ?? null,
        resp: avg("resp"),
        sbp: avg("sbp"),
        dbp: avg("dbp"),
        events: Object.keys(d.counts).length ? { ...d.counts } : null,
        rhr: avg("rhr"),
        hrv: avg("hrv"),
        vo2: avg("vo2"),
        steps: maxSource(d.sums.steps),
        energy: maxSource(d.sums.energy),
        sleep: sleep && sleep.total > 0 ? sleep : null,
      };
    });
    const sourceName = [...this.sources.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || sourceFallback;
    return { profile: this.profile, sourceName, records: this.records, days };
  }
}

// --- Apple Health export.xml ------------------------------------------------

function handleAppleTag(col, tag, attrText) {
  const a = {};
  attrText.replace(/([\w:]+)="([^"]*)"/g, (_, k, v) => { a[k] = v; return ""; });
  if (tag === "Me") {
    const dob = a.HKCharacteristicTypeIdentifierDateOfBirth;
    const sex = a.HKCharacteristicTypeIdentifierBiologicalSex;
    if (dob) col.profile.birthDate = dob;
    if (sex === "HKBiologicalSexMale") col.profile.sex = "m";
    else if (sex === "HKBiologicalSexFemale") col.profile.sex = "f";
    return;
  }
  const metric = APPLE_TYPES[a.type];
  if (!metric) return;
  const source = a.sourceName || "Apple Sağlık";
  let date;
  if (EVENT_METRICS.includes(metric)) {
    date = toDateKey(a.startDate);
    if (!date) return;
    col.addEvent(metric, date);
  } else if (metric === "sleep") {
    const stage = SLEEP_STAGES[a.value];
    if (!stage) return;
    const start = parseAppleDate(a.startDate);
    const end = parseAppleDate(a.endDate);
    const minutes = (end - start) / 60000;
    date = toDateKey(a.endDate);
    if (!date || !(minutes > 0) || minutes > 24 * 60) return;
    col.addSleep(date, stage, minutes, source);
  } else {
    let value = toNumber(a.value);
    date = toDateKey(a.startDate);
    if (value == null || !date) return;
    if (metric === "spo2" && value <= 1) value *= 100; // Apple oranı 0-1 arasında yazar
    if (metric === "steps" || metric === "energy") col.addSum(metric, date, value, source);
    else col.addAvg(metric, date, value);
  }
  col.count(date);
  col.countSource(source);
}

function appleParser(col) {
  let buf = "";
  const re = /<(Record|Me)\s([^>]*?)\/?>/g;
  const consume = (final) => {
    re.lastIndex = 0;
    let last = 0;
    let m;
    while ((m = re.exec(buf))) {
      handleAppleTag(col, m[1], m[2]);
      last = re.lastIndex;
    }
    if (final) { buf = ""; return; }
    const lt = buf.lastIndexOf("<");
    buf = lt >= last ? buf.slice(lt) : "";
    if (buf.length > 1 << 20) buf = ""; // bozuk/kapanmayan etiket
  };
  return { write(text) { buf += text; consume(false); }, end() { consume(true); } };
}

// --- CSV ----------------------------------------------------------------------

function splitCsvLine(line, delim) {
  const out = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q;
    } else if (c === delim && !q) { out.push(cur); cur = ""; } else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

function csvParser(col) {
  let buf = "";
  let header = null;
  let delim = ",";
  let mode = "wide";
  let dateIdx = -1;
  let typeIdx = -1;
  let valueIdx = -1;
  let keys = [];

  const onLine = (raw) => {
    const line = raw.replace(/\r$/, "");
    if (!line.trim()) return;
    if (!header) {
      delim = (line.match(/;/g) || []).length > (line.match(/,/g) || []).length ? ";" : line.includes("\t") ? "\t" : ",";
      header = splitCsvLine(line, delim).map(normalizeKey);
      dateIdx = header.findIndex((h) => ["date", "tarih", "day", "gun", "gün", "startdate", "start_date"].includes(h));
      typeIdx = header.findIndex((h) => ["type", "tur", "tür", "metric"].includes(h));
      valueIdx = header.findIndex((h) => ["value", "deger", "değer"].includes(h));
      if (dateIdx === -1) throw new UserError("CSV dosyasında tarih sütunu (date / tarih) bulunamadı.");
      mode = typeIdx !== -1 && valueIdx !== -1 ? "long" : "wide";
      keys = header.map(canonical);
      if (mode === "wide" && !keys.some(Boolean)) {
        throw new UserError("CSV sütunları tanınmadı. Örnek: date, resting_hr, hrv, vo2max, sleep_hours, steps");
      }
      return;
    }
    const cells = splitCsvLine(line, delim);
    const date = toDateKey(cells[dateIdx]);
    if (!date) return;
    if (mode === "long") {
      const t = cells[typeIdx];
      const key = APPLE_TYPES[t] || canonical(t);
      if (!key) return;
      col.addWide(date, { [key === "sleep" ? "sleepHours" : key]: cells[valueIdx] });
    } else {
      const row = {};
      keys.forEach((k, i) => { if (k) row[k] = cells[i]; });
      col.addWide(date, row);
    }
  };

  return {
    write(text) {
      buf += text;
      let nl;
      while ((nl = buf.indexOf("\n")) !== -1) {
        onLine(buf.slice(0, nl));
        buf = buf.slice(nl + 1);
      }
    },
    end() { if (buf) onLine(buf); buf = ""; },
  };
}

// --- JSON -----------------------------------------------------------------------

const JSON_LIMIT = 50 * 1024 * 1024;

function jsonParser(col) {
  let buf = "";
  return {
    write(text) {
      buf += text;
      if (buf.length > JSON_LIMIT) throw new UserError("JSON dosyası 50 MB sınırını aşıyor. Büyük dosyalar için CSV ya da XML kullan.");
    },
    end() {
      let data;
      try { data = JSON.parse(buf); } catch { throw new UserError("JSON dosyası okunamadı: geçerli bir JSON değil."); }
      if (data && data.data && Array.isArray(data.data.metrics)) { parseHealthAutoExport(col, data.data.metrics); return; }
      const days = Array.isArray(data) ? data : data.days || data.data || [];
      const source = !Array.isArray(data) && typeof data.source === "string" ? data.source.slice(0, 60) : null;
      if (!Array.isArray(days)) throw new UserError("JSON içinde günlük kayıt listesi (days) bulunamadı.");
      const p = data.profile || {};
      if (toNumber(p.age)) col.profile.age = toNumber(p.age);
      if (p.birthDate) col.profile.birthDate = String(p.birthDate);
      if (p.sex) col.profile.sex = /^(f|k|female|kadın|kadin)/i.test(p.sex) ? "f" : "m";
      for (const d of days) {
        const row = {};
        for (const [k, v] of Object.entries(d)) { const c = canonical(k); if (c) row[c] = v; }
        col.addWide(toDateKey(d.date || d.tarih), row);
        if (source) col.countSource(source);
      }
    },
  };
}

// --- Health Auto Export (iOS) REST/JSON biçimi ------------------------------------
// { data: { metrics: [ { name, units, data: [ { date, qty | Avg/Min/Max | sleep alanları, source } ] } ] } }

const HAE_METRICS = {
  resting_heart_rate: "rhr",
  heart_rate_variability: "hrv",
  heart_rate_variability_sdnn: "hrv",
  vo2_max: "vo2",
  step_count: "steps",
  active_energy: "energy",
  heart_rate: "hr",
  sleep_analysis: "sleep",
  blood_oxygen_saturation: "spo2",
  respiratory_rate: "resp",
  blood_pressure: "bp",
};

function parseHealthAutoExport(col, metrics) {
  for (const metric of metrics) {
    const key = HAE_METRICS[String(metric.name || "").toLowerCase()];
    if (!key || !Array.isArray(metric.data)) continue;
    const kj = /kj/i.test(metric.units || "");
    for (const p of metric.data) {
      const source = typeof p.source === "string" && p.source ? p.source.split("|")[0].trim() : "iPhone";
      let date;
      if (key === "sleep") {
        date = toDateKey(p.sleepEnd || p.inBedEnd || p.date);
        const deep = toNumber(p.deep) || 0;
        const rem = toNumber(p.rem) || 0;
        let core = toNumber(p.core) || 0;
        const asleep = toNumber(p.asleep) || 0;
        const total = toNumber(p.totalSleep) ?? deep + rem + core + asleep;
        if (!core) core = Math.max(0, total - deep - rem);
        if (!date || !(total > 0)) continue;
        col.addSleep(date, "deep", deep * 60, source);
        col.addSleep(date, "rem", rem * 60, source);
        col.addSleep(date, "core", core * 60, source);
        col.addSleep(date, "awake", (toNumber(p.awake) || 0) * 60, source);
      } else {
        date = toDateKey(p.date);
        if (!date) continue;
        if (key === "bp") {
          const sys = toNumber(p.systolic);
          const dia = toNumber(p.diastolic);
          if (sys == null && dia == null) continue;
          if (sys != null) col.addAvg("sbp", date, sys);
          if (dia != null) col.addAvg("dbp", date, dia);
        } else if (key === "hr") {
          const avg = toNumber(p.Avg ?? p.avg ?? p.qty);
          if (avg == null) continue;
          col.addAvg("hr", date, avg);
          const min = toNumber(p.Min ?? p.min);
          if (min != null) col.noteHrMin(date, min);
        } else {
          let v = toNumber(p.qty);
          if (v == null) continue;
          if (key === "energy" && kj) v /= 4.184;
          if (key === "spo2" && v <= 1) v *= 100;
          if (key === "steps" || key === "energy") col.addSum(key, date, v, source);
          else col.addAvg(key, date, v);
        }
      }
      col.count(date);
      col.countSource(source);
    }
  }
}

// --- Dışa açılan yardımcılar ----------------------------------------------------

/**
 * Akış halinde gelen ham baytları biçimini tahmin ederek ayrıştırır.
 * Ön izleme için ilk satırları da saklar.
 */
function createIngestor() {
  const col = new Collector();
  const decoder = new StringDecoder("utf8");
  let parser = null;
  let format = null;
  let bytes = 0;
  let preview = "";
  let pending = "";

  const feed = (text) => {
    if (preview.length < 3000) preview += text.slice(0, 3000 - preview.length);
    if (!parser) {
      pending += text;
      const head = pending.replace(/^﻿/, "").trimStart();
      if (!head) return;
      if (head[0] === "<") { format = "apple-xml"; parser = appleParser(col); }
      else if (head[0] === "{" || head[0] === "[") { format = "json"; parser = jsonParser(col); }
      else { format = "csv"; parser = csvParser(col); }
      text = pending.replace(/^﻿/, "");
      pending = "";
    }
    parser.write(text);
  };

  return {
    collector: col,
    get bytes() { return bytes; },
    get format() { return format; },
    write(chunk) {
      bytes += chunk.length;
      feed(decoder.write(chunk));
    },
    end() {
      feed(decoder.end());
      if (!parser) throw new UserError("Dosya boş görünüyor.");
      parser.end();
      return { preview: trimPreview(preview), format, bytes };
    },
  };
}

function trimPreview(text) {
  return text.split("\n").slice(0, 34).map((l) => (l.length > 120 ? `${l.slice(0, 117)}…` : l)).join("\n");
}

/** Elle girilen tek günlük ölçüm → veri seti */
function ingestManual(m, date = new Date().toISOString().slice(0, 10)) {
  const col = new Collector();
  col.addWide(date, {
    rhr: m.rhr, hrv: m.hrv, vo2: m.vo2, steps: m.steps,
    sleepHours: m.sleepHours, deepMin: m.deepMin, remMin: m.remMin, sbp: m.sbp, dbp: m.dbp, spo2: m.spo2,
  });
  if (!col.records) throw new UserError("En az bir ölçüm gir: dinlenik nabız, HRV, VO₂ maks, uyku ya da adım.");
  const ds = col.finalize("Elle girildi");
  return { ds, preview: JSON.stringify(m, null, 2), format: "manual" };
}

module.exports = { createIngestor, ingestManual, UserError, toNumber, toDateKey };
