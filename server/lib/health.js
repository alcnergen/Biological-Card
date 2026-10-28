"use strict";

// Kullanıcı başına kalıcı sağlık verisi. Her kaynak (saat senkronu, yüklenen dosya,
// elle giriş) kendi günlük kayıtlarını tutar; analizde tarih bazında birleştirilir.
// Öncelik: dosya < cihaz senkronu (en yeni en üstte) < elle giriş.

const fs = require("node:fs");
const path = require("node:path");

const MAX_DAYS = 730;
const METRICS = ["hr", "hrMin", "rhr", "hrv", "vo2", "steps", "energy", "spo2", "spo2Min", "resp", "sbp", "dbp"];
const KIND_RANK = { file: 0, sample: 0, device: 1 };

class HealthStore {
  constructor(dir) {
    this.dir = path.join(dir, "health");
    fs.mkdirSync(this.dir, { recursive: true });
    this.cache = new Map();
  }

  file(userId) {
    if (!/^[\w-]+$/.test(userId)) throw new Error("Geçersiz kullanıcı");
    return path.join(this.dir, `${userId}.json`);
  }

  load(userId) {
    if (this.cache.has(userId)) return this.cache.get(userId);
    let data = { profile: {}, sources: {}, manual: {}, labs: {} };
    try { data = { ...data, ...JSON.parse(fs.readFileSync(this.file(userId), "utf8")) }; } catch { /* ilk kez */ }
    this.cache.set(userId, data);
    return data;
  }

  persist(userId) {
    const f = this.file(userId);
    fs.writeFileSync(`${f}.tmp`, JSON.stringify(this.load(userId)));
    fs.renameSync(`${f}.tmp`, f);
  }

  /** Bir kaynağın veri setini birleştir (aynı tarihler yenisiyle değişir). */
  merge(userId, { key, label, kind }, ds) {
    const h = this.load(userId);
    const src = h.sources[key] || { label, kind, days: {}, records: 0, createdAt: new Date().toISOString() };
    src.label = label;
    src.kind = kind;
    for (const d of ds.days) {
      const { date, ...rest } = d;
      src.days[date] = rest;
    }
    const dates = Object.keys(src.days).sort();
    for (const old of dates.slice(0, Math.max(0, dates.length - MAX_DAYS))) delete src.days[old];
    // Saatlik veri yalnızca son 7 gün için saklanır
    const hourlyFrom = dates.length ? new Date(Date.parse(dates[dates.length - 1]) - 6 * 86400000).toISOString().slice(0, 10) : null;
    for (const date of dates) if (date < hourlyFrom && src.days[date]?.hours) delete src.days[date].hours;
    src.records = Object.values(src.days).reduce((a, d) => a + (d.n || 0), 0);
    src.updatedAt = new Date().toISOString();
    h.sources[key] = src;
    for (const [k, v] of Object.entries(ds.profile || {})) if (v != null) h.profile[k] = v;
    this.persist(userId);
    return { days: ds.days.length, records: ds.records };
  }

  removeSource(userId, key) {
    const h = this.load(userId);
    if (!h.sources[key]) return false;
    delete h.sources[key];
    this.persist(userId);
    return true;
  }

  setManual(userId, date, entry) {
    const h = this.load(userId);
    // Aynı güne yeni ölçüm eklenirse önceki alanlar korunur
    h.manual[date] = { ...h.manual[date], ...entry, updatedAt: new Date().toISOString() };
    this.persist(userId);
  }

  deleteManual(userId, date) {
    const h = this.load(userId);
    if (!h.manual[date]) return false;
    delete h.manual[date];
    this.persist(userId);
    return true;
  }

  /** Tüm kaynakları tek bir analiz veri setinde birleştir. */
  combined(userId) {
    const h = this.load(userId);
    const sources = Object.values(h.sources)
      .sort((a, b) => (KIND_RANK[a.kind] ?? 0) - (KIND_RANK[b.kind] ?? 0) || String(a.updatedAt).localeCompare(String(b.updatedAt)));
    const merged = new Map();
    const dayCount = new Map();
    const put = (date, d, label) => {
      const cur = merged.get(date) || { date, ...Object.fromEntries(METRICS.map((k) => [k, null])), sleep: null, events: null };
      for (const m of METRICS) if (d[m] != null) cur[m] = d[m];
      if (d.sleep) cur.sleep = d.sleep;
      if (d.hours) cur.hours = d.hours;
      if (d.hrLows) cur.hrLows = d.hrLows;
      // Tansiyon ölçümleri kaynaklar arasında birleşir (aynı dakika tek sayılır)
      if (d.bpReadings) {
        const byMin = new Map((cur.bpReadings || []).map((r) => [r[0], r]));
        for (const r of d.bpReadings) byMin.set(r[0], r);
        cur.bpReadings = [...byMin.values()].sort((a, b) => a[0] - b[0]);
      }
      if (d.events) {
        cur.events = { ...(cur.events || {}) };
        for (const [k, n] of Object.entries(d.events)) cur.events[k] = Math.max(cur.events[k] || 0, n);
      }
      merged.set(date, cur);
      if (label) dayCount.set(label, (dayCount.get(label) || 0) + 1);
    };
    for (const s of sources) for (const [date, d] of Object.entries(s.days)) put(date, d, s.label);
    for (const [date, m] of Object.entries(h.manual)) put(date, manualToDay(m), null);
    const sourceName = [...dayCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || (Object.keys(h.manual).length ? "Elle girildi" : "Hesabındaki veri");
    return {
      profile: { ...h.profile },
      labs: Object.values(h.labs || {}),
      sourceName,
      records: sources.reduce((a, s) => a + s.records, 0) + Object.keys(h.manual).length,
      days: [...merged.values()].sort((a, b) => a.date.localeCompare(b.date)),
    };
  }

  summary(userId) {
    const h = this.load(userId);
    const ds = this.combined(userId);
    return {
      totalDays: ds.days.length,
      records: ds.records,
      from: ds.days[0]?.date || null,
      to: ds.days[ds.days.length - 1]?.date || null,
      sourceName: ds.sourceName,
      dates: ds.days.map((d) => d.date),
      sources: Object.entries(h.sources).map(([key, s]) => {
        const dates = Object.keys(s.days).sort();
        return { key, label: s.label, kind: s.kind, days: dates.length, from: dates[0] || null, to: dates[dates.length - 1] || null, records: s.records, updatedAt: s.updatedAt };
      }).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))),
      manual: Object.entries(h.manual).map(([date, m]) => ({ date, ...m })).sort((a, b) => b.date.localeCompare(a.date)),
    };
  }

  // --- Ritim takibi (belirti günlüğü ve ayarlar) ------------------------------------------
  rhythm(userId) {
    const h = this.load(userId);
    return h.rhythm || { settings: {}, symptoms: [] };
  }

  saveRhythm(userId, rhythm) {
    const h = this.load(userId);
    h.rhythm = { settings: rhythm.settings || {}, symptoms: (rhythm.symptoms || []).slice(-500) };
    this.persist(userId);
    return h.rhythm;
  }

  // --- Tansiyon (elle ölçümler, 7 günlük program, ortostatik testler) ----------------------
  bp(userId) {
    const h = this.load(userId);
    return h.bp || { readings: [], program: null, programs: [], ortho: [] };
  }

  saveBp(userId, bp) {
    const h = this.load(userId);
    h.bp = { readings: (bp.readings || []).slice(-1000), program: bp.program || null, programs: (bp.programs || []).slice(-20), ortho: (bp.ortho || []).slice(-50) };
    this.persist(userId);
    return h.bp;
  }

  // --- Kan testleri ---------------------------------------------------------------------
  addLab(userId, { date, values, note }) {
    const h = this.load(userId);
    h.labs ||= {};
    const id = require("node:crypto").randomUUID();
    h.labs[id] = { id, date, values, note: note || null, createdAt: new Date().toISOString() };
    this.persist(userId);
    return h.labs[id];
  }

  deleteLab(userId, id) {
    const h = this.load(userId);
    if (!h.labs || !h.labs[id]) return false;
    delete h.labs[id];
    this.persist(userId);
    return true;
  }

  listLabs(userId) {
    return Object.values(this.load(userId).labs || {}).sort((a, b) => b.date.localeCompare(a.date));
  }

  /** Ham veri görünümü için son günlerin tablo halinde metni */
  preview(userId, n = 30) {
    const ds = this.combined(userId);
    const f = (v, d = 0) => (v == null ? "—" : Number(v).toFixed(d));
    const rows = ds.days.slice(-n).reverse().map((d) =>
      `${d.date}  ${f(d.rhr).padStart(4)}  ${f(d.hrv).padStart(4)}  ${f(d.vo2, 1).padStart(5)}  ${d.sleep ? f(d.sleep.total / 60, 1).padStart(4) : "   —"}  ${f(d.steps).padStart(6)}`);
    return ["tarih       nabız   hrv    vo2  uyku    adım", ...rows].join("\n");
  }
}

function manualToDay(m) {
  const day = { rhr: m.rhr ?? null, hrv: m.hrv ?? null, vo2: m.vo2 ?? null, steps: m.steps ?? null, sbp: m.sbp ?? null, dbp: m.dbp ?? null, spo2: m.spo2 ?? null };
  if (m.sleepHours != null) {
    const total = m.sleepHours * 60;
    const deep = m.deepMin || 0;
    const rem = m.remMin || 0;
    day.sleep = { deep, rem, core: Math.max(0, total - deep - rem), awake: 0, total, staged: deep + rem > 0 };
  }
  return day;
}

module.exports = { HealthStore };
