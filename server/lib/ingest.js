"use strict";

// Sağlık verisini (Apple Health export.xml, CSV, JSON ya da elle girilen değerler)
// akış halinde okuyup günlük özetlere indirger.

const { StringDecoder } = require("node:string_decoder");

const { format } = require("./i18n");

/** Kullanıcıya gösterilecek hata. Şablon ve parametreler saklanır; yanıt verilirken kullanıcının diline çevrilir. */
class UserError extends Error {
  constructor(template, params) {
    super(format(template, params));
    this.template = template;
    this.params = params;
  }
}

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
  // Apple Watch tansiyon bildirimi (watchOS 26, Series 9+): değer taşımaz, yalnızca "örüntü görüldü"
  HKCategoryTypeIdentifierHypertensionEvent: "htn",
};
const EVENT_METRICS = ["afib", "lowHr", "highHr", "htn"];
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
  htn: ["hypertension_events", "hypertension_notifications"],
  bpReadings: ["bp_readings", "bpreadings", "blood_pressure_readings", "tansiyon_olcumleri"],
  hours: ["hours", "hourly", "saatlik"],
  wake: ["wake", "wake_time", "uyanis", "uyanış"],
  bed: ["bed", "bed_time", "sleep_start", "yatis", "yatış"],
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

// "2026-09-14 06:58:12 +0300" → yerel saat (6) ve günün dakikası (418)
const localHour = (s) => { const m = String(s || "").match(/^\d{4}-\d{2}-\d{2}[ T](\d{2}):(\d{2})/); return m ? Number(m[1]) : null; };
const localMinute = (s) => { const m = String(s || "").match(/^\d{4}-\d{2}-\d{2}[ T](\d{2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
// "07:15" ya da 435 → 435
const toMinuteOfDay = (v) => {
  if (typeof v === "number") return v >= -720 && v < 1440 ? Math.round(v) : null;
  const m = String(v || "").match(/^(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

// 18:00'den sonra biten uyku bir sonraki sabahın uykusudur
const SLEEP_DAY_CUTOFF = 18 * 60;
const nextDay = (date) => new Date(Date.parse(`${date}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);

// Saatlik veri yalnızca son günler için tutulur (enerji bankası gün içi eğrisi)
const HOURLY_DAYS = 7;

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
      d = { avg: {}, hrMin: null, mins: {}, counts: {}, sums: { steps: new Map(), energy: new Map() }, sleep: new Map(), hours: new Map(), bp: new Map(), wake: null, bed: null };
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

  /** Saatlik kova: nabız ortalaması ve en düşüğü, adım ve aktif enerji (kaynak başına toplanır, en yüksek tek kaynak alınır) */
  addHour(date, hour, metric, value, source = "veri") {
    if (hour == null || hour < 0 || hour > 23 || !Number.isFinite(value)) return;
    const d = this.day(date);
    let h = d.hours.get(hour);
    if (!h) { h = { hr: [0, 0], min: null, steps: new Map(), energy: new Map() }; d.hours.set(hour, h); }
    if (metric === "hr" || metric === "hrMin") {
      if (h.min == null || value < h.min) h.min = value;
      if (metric === "hr") { h.hr[0] += value; h.hr[1] += 1; }
    } else h[metric].set(source, (h[metric].get(source) || 0) + value);
  }

  /** Tek tansiyon ölçümü (günün dakikasıyla); büyük ve küçük tansiyon ayrı kayıtlar olarak da gelebilir */
  addBpPart(date, minute, part, value) {
    if (minute == null || !Number.isFinite(value)) return;
    const d = this.day(date);
    const r = d.bp.get(minute) || { sys: null, dia: null, pulse: null };
    r[part] = value;
    d.bp.set(minute, r);
  }

  /** Uykudan uyanış ve yatış saati (uyanılan günün gece yarısına göre dakika; yatış önceki akşamsa negatif) */
  noteSleepWindow(date, bedMin, wakeMin) {
    const d = this.day(date);
    if (wakeMin != null && (d.wake == null || wakeMin > d.wake)) d.wake = wakeMin;
    if (bedMin != null && (d.bed == null || bedMin < d.bed)) d.bed = bedMin;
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
    if (Array.isArray(row.hours)) {
      for (const h of row.hours.slice(0, 24)) {
        const hour = toNumber(h && (h.h ?? h.hour));
        if (hour == null) continue;
        const hr = toNumber(h.hr ?? h.heart_rate);
        const hrMin = toNumber(h.hrMin ?? h.hr_min);
        const st = toNumber(h.steps);
        const en = toNumber(h.energy ?? h.active_energy);
        if (hr != null && hr > 25 && hr < 230) this.addHour(date, hour, "hr", hr);
        if (hrMin != null && hrMin > 25 && hrMin < 230) this.addHour(date, hour, "hrMin", hrMin);
        if (st != null && st >= 0) this.addHour(date, hour, "steps", st);
        if (en != null && en >= 0) this.addHour(date, hour, "energy", en);
        used = true;
      }
    }
    if (Array.isArray(row.bpReadings)) {
      const hasAvg = toNumber(row.sbp) != null;
      for (const r of row.bpReadings.slice(0, 50)) {
        const minute = toMinuteOfDay(r && (r.time ?? r.t));
        const sys = toNumber(r && (r.sys ?? r.systolic));
        const dia = toNumber(r && (r.dia ?? r.diastolic));
        if (minute == null || minute < 0 || sys == null || dia == null || sys < 50 || sys > 300 || dia < 25 || dia > 200) continue;
        this.addBpPart(date, minute, "sys", sys);
        this.addBpPart(date, minute, "dia", dia);
        const pulse = toNumber(r.pulse ?? r.hr);
        if (pulse != null && pulse > 20 && pulse < 250) this.addBpPart(date, minute, "pulse", pulse);
        if (!hasAvg) { this.addAvg("sbp", date, sys); this.addAvg("dbp", date, dia); }
        used = true;
      }
    }
    const wake = toMinuteOfDay(row.wake);
    const bed = toMinuteOfDay(row.bed);
    if (wake != null || bed != null) this.noteSleepWindow(date, bed != null && wake != null && bed > wake ? bed - 1440 : bed, wake);
    if (used) this.count(date);
  }

  finalize(sourceFallback) {
    const keys = [...this.days.keys()].sort();
    const hourlyFrom = keys.length ? new Date(Date.parse(keys[keys.length - 1]) - (HOURLY_DAYS - 1) * 86400000).toISOString().slice(0, 10) : null;
    const days = keys.map((date) => {
      const d = this.days.get(date);
      const maxOf = (m) => (m.size ? Math.max(...m.values()) : null);
      const hours = date >= hourlyFrom && d.hours.size
        ? [...d.hours.entries()].sort((a, b) => a[0] - b[0]).map(([h, v]) => ({
          h, hr: v.hr[1] ? Math.round(v.hr[0] / v.hr[1]) : null, steps: maxOf(v.steps) != null ? Math.round(maxOf(v.steps)) : null, energy: maxOf(v.energy) != null ? Math.round(maxOf(v.energy)) : null,
        }))
        : null;
      // Ritim takibi için her saatin en düşük nabzı (yoksa ortalaması); 7 günle sınırlı değil
      const hrLows = [...d.hours.entries()].filter(([, v]) => v.min != null || v.hr[1])
        .sort((a, b) => a[0] - b[0]).map(([h, v]) => [h, Math.round(v.min ?? v.hr[0] / v.hr[1])]);
      const avg = (k) => (d.avg[k] ? d.avg[k][0] / d.avg[k][1] : null);
      // Telefon + saat aynı adımı iki kez sayar; en yüksek tek kaynağı al
      const maxSource = (m) => (m.size ? Math.max(...m.values()) : null);
      let sleep = null;
      for (const s of d.sleep.values()) {
        const asleep = s.deep + s.rem + s.core;
        const total = asleep || s.inBed;
        if (!sleep || total > sleep.total) sleep = { deep: s.deep, rem: s.rem, core: s.core || (asleep ? 0 : s.inBed), awake: s.awake, total, staged: s.deep + s.rem > 0 };
      }
      // Tek tek tansiyon ölçümleri: [günün dakikası, büyük, küçük, nabız]
      const bpReadings = [...d.bp.entries()].filter(([, r]) => r.sys != null && r.dia != null)
        .sort((a, b) => a[0] - b[0]).map(([m, r]) => [m, Math.round(r.sys), Math.round(r.dia), r.pulse != null ? Math.round(r.pulse) : null]);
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
        sleep: sleep && sleep.total > 0 ? { ...sleep, wake: d.wake, bed: d.bed } : null,
        ...(hours ? { hours } : {}),
        ...(hrLows.length ? { hrLows } : {}),
        ...(bpReadings.length ? { bpReadings } : {}),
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
    // Gece yarısından önce biten parçalar (ör. 23:00-23:40) uyanılan güne, yani ertesi güne aittir
    let endMin = localMinute(a.endDate);
    if (endMin != null && endMin >= SLEEP_DAY_CUTOFF) {
      date = nextDay(date);
      endMin -= 1440;
    }
    col.addSleep(date, stage, minutes, source);
    if (stage !== "awake" && stage !== "inBed" && endMin != null) col.noteSleepWindow(date, Math.round(endMin - minutes), endMin);
  } else {
    let value = toNumber(a.value);
    date = toDateKey(a.startDate);
    if (value == null || !date) return;
    if (metric === "spo2" && value <= 1) value *= 100; // Apple oranı 0-1 arasında yazar
    if (metric === "steps" || metric === "energy") {
      col.addSum(metric, date, value, source);
      spreadOverHours(col, metric, a.startDate, a.endDate, date, value, source);
    } else col.addAvg(metric, date, value);
    if (metric === "hr") col.addHour(date, localHour(a.startDate), "hr", value);
    if (metric === "sbp" || metric === "dbp") col.addBpPart(date, localMinute(a.startDate), metric === "sbp" ? "sys" : "dia", value);
  }
  col.count(date);
  col.countSource(source);
}

// Birden çok saate yayılan adım/enerji kaydını saatlere orantılı dağıt (ör. 08:00-22:00 tek enerji kaydı)
function spreadOverHours(col, metric, startStr, endStr, date, value, source) {
  const start = localMinute(startStr);
  let end = localMinute(endStr);
  if (start == null) return;
  if (end == null || toDateKey(endStr) !== date || end <= start) end = start + 1;
  for (let h = Math.floor(start / 60); h <= Math.min(23, Math.floor((end - 1) / 60)); h++) {
    const overlap = Math.min(end, (h + 1) * 60) - Math.max(start, h * 60);
    if (overlap > 0) col.addHour(date, h, metric, (value * overlap) / (end - start), source);
  }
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
        const wakeMin = localMinute(p.sleepEnd || p.inBedEnd);
        const bedMin = localMinute(p.sleepStart || p.inBedStart);
        if (wakeMin != null) col.noteSleepWindow(date, bedMin != null ? (bedMin > wakeMin ? bedMin - 1440 : bedMin) : null, wakeMin);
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
          if (sys != null && dia != null) { col.addBpPart(date, localMinute(p.date), "sys", sys); col.addBpPart(date, localMinute(p.date), "dia", dia); }
        } else if (key === "hr") {
          const avg = toNumber(p.Avg ?? p.avg ?? p.qty);
          if (avg == null) continue;
          col.addAvg("hr", date, avg);
          col.addHour(date, localHour(p.date), "hr", avg);
          const min = toNumber(p.Min ?? p.min);
          if (min != null) { col.noteHrMin(date, min); col.addHour(date, localHour(p.date), "hrMin", min); }
        } else {
          let v = toNumber(p.qty);
          if (v == null) continue;
          if (key === "energy" && kj) v /= 4.184;
          if (key === "spo2" && v <= 1) v *= 100;
          if (key === "steps" || key === "energy") {
            col.addSum(key, date, v, source);
            col.addHour(date, localHour(p.date), key, v, source);
          } else col.addAvg(key, date, v);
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
