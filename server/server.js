"use strict";

// Biyokart sunucusu: statik site + uygulama API'si. Harici bağımlılık yoktur.

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const os = require("node:os");
const { Store } = require("./lib/store");
const { HealthStore } = require("./lib/health");
const { listEntries, pickHealthEntry, openEntry } = require("./lib/zip");
const { Jobs } = require("./lib/jobs");
const { createIngestor, ingestManual, UserError, toNumber } = require("./lib/ingest");
const { analyze } = require("./lib/analyze");
const { render, TYPES, THEMES } = require("./lib/render");
const { labCatalog, normalizeLabValues, flag } = require("./lib/labs");
const { SOURCES, localizedSources } = require("./lib/science");
const { Appointments } = require("./lib/appointments");
const { NutritionCoach } = require("./lib/nutrition");
const { LabReader } = require("./lib/labreader");
const { energyBank } = require("./lib/energy");
const { rhythmReport, newSymptom, cleanSettings, settingsOf } = require("./lib/rhythm");
const { rhythmReportHtml } = require("./lib/rhythm-report");
const { bpReport, newReading, newOrthostatic } = require("./lib/bp");
const { bpReportHtml } = require("./lib/bp-report");
const { localParts } = require("./lib/i18n");
const { AskBiyokart } = require("./lib/ask");
const { publicGlossary } = require("./lib/glossary");
const { t, normalizeLang, fromAcceptLanguage, validTimeZone, DEFAULT_LANG } = require("./lib/i18n");

/** İsteğin dili: açık başlık (uygulama, panel) → dil çerezi (site) → tarayıcı dili */
function requestLang(req) {
  return normalizeLang(req.headers["x-biyokart-lang"]) || normalizeLang(parseCookies(req).bk_lang) || fromAcceptLanguage(req.headers["accept-language"]) || DEFAULT_LANG;
}

/** Oturum açmış kullanıcıda: başlık açıkça dil/saat dilimi söylüyorsa kaydet, söylemiyorsa kayıtlı tercihi kullan */
function applyUserLocale(req, res, user) {
  const headerLang = normalizeLang(req.headers["x-biyokart-lang"]);
  const tz = validTimeZone(req.headers["x-biyokart-tz"]);
  let changed = false;
  if (headerLang && user.locale !== headerLang) { user.locale = headerLang; changed = true; }
  if (tz && user.tz !== tz) { user.tz = tz; changed = true; }
  res.lang = headerLang || user.locale || res.lang;
  return changed;
}

const ROOT = path.resolve(__dirname, "..");
const SAMPLE_FILE = path.join(ROOT, "samples", "ornek-apple-health.xml");
const SESSION_COOKIE = "bk_session";
const SESSION_TTL = 30 * 24 * 60 * 60 * 1000;
const MAX_UPLOAD = 1024 * 1024 * 1024; // 1 GB
const DEMO = { email: "demo@biyokart.app", password: "biyokart123", name: "Demo Kullanıcı" };
const DEMO_DIETITIAN = { email: "diyetisyen@biyokart.app", password: "biyokart123", name: "Dyt. Elif Demir" };
const PRO_PRICE_TRY = 149;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".xml": "application/xml; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};
const STATIC_DIRS = ["css", "js", "img", "app", "samples"];
const STATIC_FILES = ["index.html", "manifest.webmanifest", "sw.js", "robots.txt"];
const PAGES = { "/giris": "app/giris.html", "/panel": "app/panel.html", "/saat": "app/saat.html", "/bagla": "app/bagla.html" };
// Uygulama bağlantılarının (Universal Links / App Links) doğrulanması için
const APPLE_APP_ID = process.env.APPLE_TEAM_ID ? `${process.env.APPLE_TEAM_ID}.app.biyokart.ios` : null;
const ANDROID_CERT_SHA256 = process.env.ANDROID_CERT_SHA256 || null;

// --- yardımcılar ------------------------------------------------------------------

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  return { salt, hash: crypto.scryptSync(password, salt, 64).toString("hex") };
}
function checkPassword(password, user) {
  const { hash } = hashPassword(password, user.salt);
  return crypto.timingSafeEqual(Buffer.from(hash, "hex"), Buffer.from(user.hash, "hex"));
}

function parseCookies(req) {
  const out = {};
  (req.headers.cookie || "").split(";").forEach((p) => {
    const i = p.indexOf("=");
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}

function send(res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  const payload = isBuf || typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": isBuf || typeof body === "string" ? "text/plain; charset=utf-8" : "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers,
  });
  res.end(payload);
}
// Hata mesajları kaynak dilde (Türkçe) yazılır, isteğin diline çevrilerek gönderilir
const fail = (res, status, message, params) => send(res, status, { error: t(res.lang, message, params) });
const failWith = (res, status, err) => fail(res, status, err.template || err.message, err.params);

/** Ham gövdeyi belleğe okur (yalnızca küçük dosyalar: tahlil PDF'i, fotoğraf) */
function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) { reject(new UserError("Dosya 15 MB'tan büyük.")); req.resume(); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function readJson(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) { reject(new UserError("İstek çok büyük.")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); } catch { reject(new UserError("Geçersiz JSON.")); }
    });
    req.on("error", reject);
  });
}

/**
 * İstek gövdesini (ya da dosya akışını) okuyup sağlık verisine çevirir.
 * ZIP arşivleri (Apple Sağlık export.zip) geçici dosyaya alınıp içinden okunur.
 */
function receiveBody(source, limit, { drain = false } = {}) {
  return new Promise((resolve, reject) => {
    let mode = null;
    let ing = null;
    let out = null;
    let tmp = null;
    let bytes = 0;
    let done = false;
    const cleanup = () => { if (tmp) fs.rm(tmp, { force: true }, () => {}); };
    // Hata olursa soketi kapatmadan kalan veriyi boşalt ki yanıt istemciye ulaşsın
    const stop = (err) => {
      if (done) return;
      done = true;
      if (out) out.destroy();
      cleanup();
      if (drain) source.resume(); else source.destroy();
      reject(err);
    };
    source.on("data", (chunk) => {
      if (done) return;
      bytes += chunk.length;
      if (bytes > limit) return stop(new UserError("Dosya 1 GB sınırını aşıyor."));
      try {
        if (!mode) {
          if (chunk.length >= 4 && chunk.readUInt32LE(0) === 0x04034b50) {
            mode = "zip";
            tmp = path.join(os.tmpdir(), `biyokart-${crypto.randomUUID()}.zip`);
            out = fs.createWriteStream(tmp);
            out.on("error", stop);
          } else {
            mode = "stream";
            ing = createIngestor();
          }
        }
        if (mode === "zip") {
          if (!out.write(chunk)) { source.pause(); out.once("drain", () => source.resume()); }
        } else ing.write(chunk);
      } catch (err) { stop(err); }
    });
    source.on("end", async () => {
      if (done) return;
      done = true;
      try {
        if (mode === "zip") {
          await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
          resolve(await ingestZip(tmp, bytes));
        } else {
          if (!ing) throw new UserError("Dosya boş görünüyor.");
          resolve({ collector: ing.collector, ...ing.end() });
        }
      } catch (err) { reject(err); } finally { cleanup(); }
    });
    source.on("error", stop);
  });
}

async function ingestZip(file, bytes) {
  const entry = pickHealthEntry(listEntries(file));
  if (!entry) throw new UserError("ZIP arşivinde export.xml, CSV ya da JSON dosyası bulunamadı.");
  const info = await receiveBody(openEntry(file, entry), 20 * MAX_UPLOAD);
  return { ...info, bytes, entryName: entry.name, format: `${info.format}+zip` };
}

const todayKey = () => new Date().toISOString().slice(0, 10);
function validDate(v) {
  const s = String(v || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) return null;
  return s > todayKey() ? null : s;
}

// Elle girilen ölçümleri doğrula ve aralık dışını reddet
const MANUAL_FIELDS = {
  rhr: [30, 120, "Dinlenik nabız"], hrv: [5, 250, "HRV"], vo2: [10, 90, "VO₂ maks"],
  sleepHours: [0, 16, "Uyku"], deepMin: [0, 600, "Derin uyku"], remMin: [0, 600, "REM"], steps: [0, 100000, "Adım"],
  sbp: [60, 260, "Büyük tansiyon"], dbp: [30, 160, "Küçük tansiyon"], spo2: [70, 100, "Kan oksijeni"],
};
function cleanManual(m) {
  const out = {};
  for (const [k, [lo, hi, label]] of Object.entries(MANUAL_FIELDS)) {
    const v = toNumber(m[k]);
    if (v == null) continue;
    if (v < lo || v > hi) throw new UserError("{label} {lo} ile {hi} arasında olmalı.", { label, lo, hi });
    out[k] = v;
  }
  if (!Object.keys(out).length) throw new UserError("En az bir ölçüm gir: dinlenik nabız, HRV, VO₂ maks, uyku ya da adım.");
  return out;
}

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
const CONNECTION_KINDS = {
  ios: "iPhone ve Apple Watch",
  android: "Android ve Wear OS",
  webhook: "Diğer cihaz / uygulama",
};

const firstName = (email) => {
  const local = email.split("@")[0].split(/[._\-+0-9]/).filter(Boolean)[0] || "Kullanıcı";
  return local.charAt(0).toLocaleUpperCase("tr") + local.slice(1);
};
// Kaynak adı dosyada yoksa dosya adından tahmin et
function sourceFromName(name, format) {
  const n = name.toLowerCase();
  if (/garmin/.test(n)) return "Garmin";
  if (/fitbit/.test(n)) return "Fitbit";
  if (/samsung|galaxy/.test(n)) return "Galaxy Watch";
  if (/pixel|google/.test(n)) return "Pixel Watch";
  if (/oura/.test(n)) return "Oura";
  if (format === "apple-xml") return "Apple Sağlık";
  return format === "json" ? "JSON verisi" : "CSV verisi";
}

const isPro = (u) => u.plan === "pro" && (!u.proUntil || Date.parse(u.proUntil) > Date.now());
const publicUser = (u) => ({
  id: u.id, email: u.email || null, name: u.name, createdAt: u.createdAt, anonymous: Boolean(u.anonymous),
  role: u.role || "client", pro: isPro(u), proUntil: u.proUntil || null, locale: u.locale || null, tz: u.tz || null,
});
const publicConnection = (c) => ({
  id: c.id, kind: c.kind, label: c.label, createdAt: c.createdAt, lastSyncAt: c.lastSyncAt || null, records: c.records || 0,
  lastSource: c.lastSource || null, tokenHint: c.tokenHint, deviceName: c.deviceName || null, appVersion: c.appVersion || null,
  permissions: c.permissions || null, lastSeenAt: c.lastSeenAt || null,
});
const originOf = (req) => `${req.headers["x-forwarded-proto"] || (req.socket.encrypted ? "https" : "http")}://${req.headers.host}`;
const cleanText = (v, max = 60) => (typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, "").trim().slice(0, max) : "") || null;
const PERMISSION_KEYS = ["rhr", "hrv", "vo2", "hr", "steps", "energy", "sleep", "spo2", "resp", "bp", "rhythm", "profile", "history", "background"];

function cardMeta(result) {
  const a = result.analysis;
  return {
    type: result.type,
    typeLabel: result.typeLabel,
    title: result.title,
    headline: result.headline,
    theme: result.theme,
    source: a.source,
    records: a.records,
    period: a.period,
    age: a.profile.age,
    metrics: {
      bioAge: a.bioAge.value,
      bioDelta: a.bioAge.delta,
      rhr: a.metrics.rhr,
      hrv: a.metrics.hrv,
      vo2: a.metrics.vo2,
      sleepH: a.metrics.sleepH,
      steps: a.metrics.steps,
      recovery: a.recovery ? a.recovery.score : null,
      sleepScore: a.sleep ? a.sleep.score : null,
    },
  };
}

function dashboardStats(cards) {
  const latest = (key) => cards.find((c) => c.metrics && c.metrics[key] != null);
  const bio = latest("bioAge");
  const withRhr = cards.filter((c) => c.metrics && c.metrics.rhr != null);
  const month = new Date().toISOString().slice(0, 7);
  return {
    bioAge: bio ? { value: bio.metrics.bioAge, delta: bio.metrics.bioDelta } : null,
    rhr: withRhr.length ? { value: withRhr[0].metrics.rhr, change: withRhr[1] ? withRhr[0].metrics.rhr - withRhr[1].metrics.rhr : null } : null,
    cards: { total: cards.length, thisMonth: cards.filter((c) => c.createdAt.startsWith(month)).length },
    records: cards.reduce((a, c) => a + (c.records || 0), 0),
    recovery: latest("recovery") ? latest("recovery").metrics.recovery : null,
  };
}

// --- uygulama ------------------------------------------------------------------------

function createServer({ dataDir = path.join(ROOT, "data"), pace = 1, anthropic = null } = {}) {
  const store = new Store(dataDir);
  const health = new HealthStore(dataDir);
  const appointments = new Appointments(store);
  const coach = new NutritionCoach({ dataDir, client: anthropic });
  const labReader = new LabReader({ client: anthropic });
  const ask = new AskBiyokart({ dataDir, client: anthropic });
  const jobs = new Jobs({ pace });
  const loginAttempts = new Map();

  seedDemo(store, health);
  seedDietitian(store, appointments);

  // Hesaptaki birleşik veriden canlı özet (uygulamanın "Bugün" ekranı, panel ve beslenme koçu)
  // Kullanıcının dilinde ve saat diliminde enerji bankası
  const energyFor = (user, lang, days = health.combined(user.id).days) => energyBank(days, { tz: user.tz || "Europe/Istanbul", lang });
  // Ritim takibi: belirti günlüğü ve ayarlarla birlikte, kullanıcının saat diliminde
  const rhythmFor = (user, lang, ds = health.combined(user.id)) => rhythmReport(ds, health.rhythm(user.id), { tz: user.tz || "Europe/Istanbul", lang });
  // Tansiyon: cihaz ve elle ölçümler, 7 günlük program, ortostatik test; ritim günlüğündeki baş dönmeleri de kullanılır
  const ageOf = (ds) => {
    if (ds.profile?.age) return Number(ds.profile.age);
    if (ds.profile?.birthDate) return Math.floor((Date.now() - Date.parse(ds.profile.birthDate)) / (365.25 * 86400000));
    return null;
  };
  const bpFor = (user, lang, ds = health.combined(user.id)) => bpReport(ds, health.bp(user.id), {
    tz: user.tz || "Europe/Istanbul", lang, symptoms: health.rhythm(user.id).symptoms, age: ageOf(ds),
  });
  // Özet ekranlarında tansiyon kartı: program, son ölçüm ve en önemli uyarı
  const bpBrief = (user, lang, ds) => {
    const r = bpFor(user, lang, ds);
    const p = r.program;
    return {
      level: r.level, status: r.status,
      top: r.alerts[0] ? { title: r.alerts[0].title, level: r.alerts[0].level } : null,
      last: r.last ? { sys: r.last.sys, dia: r.last.dia, date: r.last.date } : null,
      program: p ? {
        day: p.day, days: p.days, complete: p.complete, startDate: p.startDate, endDate: p.endDate,
        today: p.grid.find((g) => g.date === localParts(new Date(), user.tz || "Europe/Istanbul").date) || null,
        result: p.result,
      } : null,
      htnEvents: r.htnEvents,
    };
  };
  // Özet ekranlarında ritim kartı: kullanıcı modülü kullanıyorsa ya da dikkat gerektiren bir şey varsa
  const rhythmBrief = (user, lang, ds) => {
    const stored = health.rhythm(user.id);
    const r = rhythmFor(user, lang, ds);
    const used = stored.symptoms.length > 0 || Object.keys(stored.settings || {}).length > 0;
    if (!used && !["consult", "urgent"].includes(r.level) && !(r.summary.rhr30 != null && r.summary.rhr30 < 50)) return null;
    return { level: r.level, status: r.status, threshold: r.threshold, top: r.alerts[0] ? { title: r.alerts[0].title, level: r.alerts[0].level } : null, rhr30: r.summary.rhr30, awakeMin14: r.summary.awakeMin14, symptoms90: r.summary.symptoms90, symptomTypes: r.catalog.symptoms };
  };

  function buildSummary(user, lang = user.locale || DEFAULT_LANG) {
    const ds = health.combined(user.id);
    if (!ds.days.length) return { empty: true };
    const energy = energyFor(user, lang, ds.days);
    let a;
    try { a = analyze(ds, { lang }); } catch (err) {
      if (err instanceof UserError) return { empty: true, message: t(lang, err.template, err.params) };
      throw err;
    }
    return {
      empty: false,
      source: t(lang, a.source),
      period: a.period,
      profile: { age: a.profile.age, sex: a.profile.sex, sexLabel: a.profile.sexLabel, ageKnown: a.profile.ageKnown },
      bioAge: {
        value: a.bioAge.value, delta: a.bioAge.delta, method: a.bioAge.method, methodLabel: a.bioAge.methodLabel,
        factors: a.bioAge.factors, phenoAge: a.bioAge.phenoAge, lifestyle: a.bioAge.lifestyle, phenoMissing: a.bioAge.phenoMissing,
      },
      metrics: a.metrics,
      trend: a.trend,
      heart: { level: a.heart.level, vo2Median: a.heart.vo2Median },
      recovery: a.recovery ? { score: a.recovery.score, label: a.recovery.label } : null,
      sleep: a.sleep ? { score: a.sleep.score, avgH: a.sleep.avgH, lastNightMin: a.sleep.lastNight.total } : null,
      findings: a.findings,
      energy,
      rhythm: rhythmBrief(user, lang, ds),
      bp: bpBrief(user, lang, ds),
      series: a.series,
      insights: a.insights,
      sources: localizedSources(lang),
    };
  }

  function labsView(user) {
    return health.listLabs(user.id).map((l) => ({
      ...l, flags: Object.fromEntries(Object.entries(l.values).map(([k, v]) => [k, flag(k, v)])),
    }));
  }

  // Beslenme koçunun araçları: yalnızca bu kullanıcının verisine erişir
  function coachTools(user, lang = user.locale || DEFAULT_LANG) {
    return {
      summary: () => {
        const s = buildSummary(user, lang);
        if (s.empty) return { empty: true, message: "Kullanıcının henüz saat verisi yok." };
        const { sources, findings, ...rest } = s;
        return rest;
      },
      labs: () => {
        const catalog = Object.fromEntries(labCatalog(lang).map((m) => [m.key, m]));
        const latest = {};
        for (const lab of health.listLabs(user.id)) {
          for (const [k, v] of Object.entries(lab.values)) {
            if (!latest[k]) latest[k] = { label: catalog[k]?.label || k, value: v, unit: catalog[k]?.unit, referenceRange: catalog[k]?.range, status: flag(k, v), date: lab.date };
          }
        }
        return Object.keys(latest).length ? { results: latest } : { empty: true, message: "Kullanıcı henüz kan tahlili girmedi." };
      },
      findings: () => {
        const s = buildSummary(user, lang);
        return s.empty ? { findings: [] } : { findings: s.findings.map(({ id, severity, area, title, detail, source }) => ({ id, severity, area, title, detail, source })) };
      },
      slots: (daysAhead) => ({
        now: new Date().toISOString(),
        timezone: "Europe/Istanbul (UTC+3)",
        experts: appointments.listExperts().map((e) => ({ ...e, slots: appointments.slots(e.id, { days: daysAhead }).slice(0, 16) })),
      }),
      propose: (expertId, start, reason) => {
        const e = appointments.getExpert(expertId);
        if (!e) throw new UserError("Uzman bulunamadı.");
        const iso = new Date(start).toISOString();
        if (!appointments.slots(expertId).includes(iso)) throw new UserError("Bu saat uygun değil; list_dietitian_slots'tan güncel bir saat seç.");
        return {
          ok: true,
          message: "Öneri kullanıcıya onay butonuyla gösterildi. Kullanıcı onaylarsa randevu kesinleşir.",
          proposal: { id: crypto.randomUUID(), expertId, expertName: e.name, start: iso, sessionMinutes: e.sessionMinutes, priceTRY: e.priceTRY, reason: reason.slice(0, 300) },
        };
      },
    };
  }

  const healthView = (user) => ({
    ...health.summary(user.id),
    connections: (user.connections || []).map(publicConnection),
  });

  const pairCodes = new Map(); // 6 haneli kod → eşleşme
  const pairLinks = new Map(); // QR/bağlantıdaki uzun anahtar → aynı eşleşme
  const pairAttempts = new Map();
  const magicLinks = new Map(); // uygulamadan panele şifresiz geçiş
  const registerAttempts = new Map();

  function rateLimited(map, key, max, windowMs) {
    const now = Date.now();
    const list = (map.get(key) || []).filter((t) => now - t < windowMs);
    map.set(key, [...list, now]);
    return list.length >= max;
  }

  function createConnection(user, kind, meta = {}) {
    if ((user.connections || []).length >= 10) throw new UserError("En fazla 10 cihaz bağlayabilirsin. Panelden kullanmadığın bir bağlantıyı kaldır.");
    const token = `bk_${crypto.randomBytes(24).toString("base64url")}`;
    const connection = {
      id: crypto.randomUUID(), kind, label: CONNECTION_KINDS[kind],
      tokenHash: sha256(token), tokenHint: token.slice(-4), createdAt: new Date().toISOString(), records: 0,
      deviceName: cleanText(meta.deviceName), appVersion: cleanText(meta.appVersion, 20),
    };
    (user.connections ||= []).push(connection);
    store.save();
    return { connection, token };
  }

  function bearer(req, url) {
    const auth = req.headers.authorization || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : url.searchParams.get("anahtar") || "";
    return token ? store.findConnection(sha256(token)) : null;
  }

  function applyDeviceMeta(connection, body) {
    if (!body || typeof body !== "object") return;
    if (Array.isArray(body.permissions)) {
      connection.permissions = body.permissions.filter((p) => PERMISSION_KEYS.includes(p));
      connection.permissionsUpdatedAt = new Date().toISOString();
    }
    const d = body.device || {};
    if (cleanText(d.name)) connection.deviceName = cleanText(d.name);
    if (cleanText(d.appVersion, 20)) connection.appVersion = cleanText(d.appVersion, 20);
    connection.lastSeenAt = new Date().toISOString();
  }

  // Telefon uygulamalarının (iOS HealthKit, Android Health Connect) ve webhook'ların kullandığı uçlar.
  // Oturum çerezi yerine cihaza özel anahtar kullanılır; bu yüzden CSRF başlığı gerekmez.
  async function deviceApi(req, res, url) {
    const m = req.method;
    const p = url.pathname;
    const ip = req.socket.remoteAddress;

    if (m === "POST" && p === "/api/device/login") {
      if (rateLimited(loginAttempts, ip, 30, 10 * 60 * 1000)) return fail(res, 429, "Çok fazla deneme yaptın. Birkaç dakika sonra tekrar dene.");
      const body = await readJson(req);
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      const kind = body.platform === "android" ? "android" : "ios";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password) return fail(res, 400, "E-posta ve şifreni gir.");
      let u = store.findUser(email);
      if (u && !checkPassword(password, u)) return fail(res, 401, "E-posta ya da şifre hatalı.");
      if (!u) u = store.createUser({ email, name: firstName(email), locale: res.lang, ...hashPassword(password) });
      const { connection, token } = createConnection(u, kind, body);
      return send(res, 201, { token, user: { name: u.name, email: u.email }, connection: publicConnection(connection) });
    }

    // Hiçbir şey sormadan hesap oluştur: kullanıcı yalnızca sağlık verisi paylaşım onayını verir
    if (m === "POST" && p === "/api/device/register") {
      if (rateLimited(registerAttempts, ip, 20, 60 * 60 * 1000)) return fail(res, 429, "Çok fazla deneme yaptın. Biraz sonra tekrar dene.");
      const body = await readJson(req);
      const u = store.createUser({ email: null, name: t(res.lang, "Biyokart kullanıcısı"), anonymous: true, locale: res.lang });
      const { connection, token } = createConnection(u, body.platform === "android" ? "android" : "ios", body);
      return send(res, 201, { token, user: { name: u.name, email: null }, connection: publicConnection(connection) });
    }

    if (m === "POST" && p === "/api/device/pair") {
      if (rateLimited(pairAttempts, ip, 10, 10 * 60 * 1000)) return fail(res, 429, "Çok fazla deneme yaptın. Birkaç dakika sonra tekrar dene.");
      const body = await readJson(req);
      const code = String(body.code || "").replace(/\D/g, "");
      const entry = body.token ? pairLinks.get(String(body.token)) : pairCodes.get(code);
      if (!entry || entry.expires < Date.now() || entry.connectionId) return fail(res, 400, "Kod geçersiz ya da süresi dolmuş. Panelden yeni kod al.");
      const u = store.getUser(entry.userId);
      if (!u) return fail(res, 400, "Kod geçersiz.");
      const { connection, token } = createConnection(u, body.platform === "android" ? "android" : "ios", body);
      entry.connectionId = connection.id;
      return send(res, 201, { token, user: { name: u.name, email: u.email }, connection: publicConnection(connection) });
    }

    // Bundan sonrası anahtar ister
    const found = bearer(req, url);
    if (!found) return fail(res, 401, "Geçersiz ya da iptal edilmiş cihaz anahtarı.");
    const { user, connection } = found;
    if (applyUserLocale(req, res, user)) store.save();

    // Uygulamadan panele şifresiz geçiş: 5 dakikalık, tek kullanımlık giriş bağlantısı
    if (m === "POST" && p === "/api/device/web-login") {
      const t = crypto.randomBytes(24).toString("base64url");
      // İsteğe bağlı hedef sekme (uygulamadaki "Kan tahlili ekle", "Beslenme koçu" gibi kısayollar)
      const body = await readJson(req).catch(() => ({}));
      const to = ["saglik", "tahlil", "sor", "beslenme", "kartlar", "cihazlar", "ritim", "tansiyon"].includes(body.to) ? body.to : null;
      magicLinks.set(t, { userId: user.id, to, expires: Date.now() + 5 * 60 * 1000 });
      return send(res, 201, { url: `${originOf(req)}/giris/tek?t=${t}` });
    }

    if (p === "/api/device/me") {
      if (m === "GET") {
        connection.lastSeenAt = new Date().toISOString();
        store.save();
        const h = health.summary(user.id);
        return send(res, 200, {
          user: { name: user.name, email: user.email || null, anonymous: Boolean(user.anonymous) }, connection: publicConnection(connection),
          health: { totalDays: h.totalDays, from: h.from, to: h.to }, panel: `${originOf(req)}/panel`,
        });
      }
      if (m === "DELETE") {
        // Uygulamadan bağlantıyı kes: anahtar geçersizleşir, toplanan veri hesapta kalır
        user.connections = user.connections.filter((c) => c.id !== connection.id);
        store.save();
        return send(res, 200, { ok: true });
      }
    }

    // Uygulama içindeki "Bugün" ve "Kartlar" ekranları: panelin uçları cihaz anahtarıyla kullanılır
    const shared = p.match(/^\/api\/device\/((summary|dashboard|cards|jobs|labs|experts|appointments|nutrition|billing|ask|glossary|rhythm|bp)(\/.*)?)$/);
    if (shared) {
      const inner = new URL(url);
      inner.pathname = `/api/${shared[1]}`;
      connection.lastSeenAt = new Date().toISOString();
      return api(req, res, inner, user);
    }

    if (p === "/api/ingest" && m === "POST") {
      const ctype = (req.headers["content-type"] || "").split(";")[0].trim();
      let info;
      if (ctype === "application/json") {
        const body = await readJson(req, 50 * 1024 * 1024);
        applyDeviceMeta(connection, body);
        const hasDays = Array.isArray(body.days) ? body.days.length > 0 : Boolean(body.data);
        if (!hasDays) {
          // Yalnızca durum/izin bildirimi
          store.save();
          return send(res, 200, { ok: true, days: 0, records: 0 });
        }
        const ing = createIngestor();
        ing.write(Buffer.from(JSON.stringify(body)));
        info = { collector: ing.collector, ...ing.end() };
      } else {
        info = await receiveBody(req, MAX_UPLOAD, { drain: true });
        connection.lastSeenAt = new Date().toISOString();
      }
      const ds = info.collector.finalize(connection.deviceName || CONNECTION_KINDS[connection.kind] || "Cihaz");
      if (!ds.days.length) { store.save(); return fail(res, 422, "Gönderilen veride tanınan bir sağlık kaydı yok."); }
      health.merge(user.id, { key: `device:${connection.id}`, label: ds.sourceName, kind: "device" }, ds);
      connection.lastSyncAt = new Date().toISOString();
      connection.records = health.summary(user.id).sources.find((x) => x.key === `device:${connection.id}`)?.records || ds.records;
      connection.lastSource = ds.sourceName;
      store.save();
      return send(res, 200, { ok: true, days: ds.days.length, records: ds.records, from: ds.days[0].date, to: ds.days[ds.days.length - 1].date });
    }

    return fail(res, 404, "Bulunamadı.");
  }

  const userFrom = (req) => {
    const s = store.getSession(parseCookies(req)[SESSION_COOKIE]);
    return s ? store.getUser(s.userId) : null;
  };

  const sessionCookie = (req, token, maxAge) => {
    const secure = process.env.COOKIE_SECURE === "1" || req.headers["x-forwarded-proto"] === "https";
    return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
  };

  async function api(req, res, url, user) {
    const parts = url.pathname.split("/").filter(Boolean).slice(1); // "api" sonrası
    const m = req.method;

    if (m === "POST" && parts[0] === "login") {
      const ip = req.socket.remoteAddress;
      const now = Date.now();
      const tries = (loginAttempts.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
      if (tries.length >= 30) return fail(res, 429, "Çok fazla deneme yaptın. Birkaç dakika sonra tekrar dene.");
      loginAttempts.set(ip, [...tries, now]);
      const body = await readJson(req);
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(res, 400, "Geçerli bir e-posta adresi gir.");
      if (!password) return fail(res, 400, "Şifreni gir.");
      let u = store.findUser(email);
      if (u) {
        if (!checkPassword(password, u)) return fail(res, 401, "Şifre bu e-posta için kayıtlı olanla eşleşmiyor.");
      } else {
        // Bu aşamada ilk giriş hesabı da oluşturur
        u = store.createUser({ email, name: firstName(email), locale: res.lang, ...hashPassword(password) });
      }
      const token = store.createSession(u.id, SESSION_TTL);
      return send(res, 200, { user: publicUser(u) }, { "Set-Cookie": sessionCookie(req, token, SESSION_TTL / 1000) });
    }

    if (!user) return fail(res, 401, "Oturum açman gerekiyor.");
    if (applyUserLocale(req, res, user)) store.save();

    if (m === "POST" && parts[0] === "logout") {
      store.deleteSession(parseCookies(req)[SESSION_COOKIE]);
      return send(res, 200, { ok: true }, { "Set-Cookie": sessionCookie(req, "", 0) });
    }
    if (m === "GET" && parts[0] === "me") return send(res, 200, { user: publicUser(user) });
    // Dil ve saat dilimi tercihi (panel dil seçicisi, uygulama ayarı)
    if (m === "PUT" && parts[0] === "me") {
      const body = await readJson(req);
      if (body.locale !== undefined) {
        const l = normalizeLang(body.locale);
        if (!l) return fail(res, 400, "Desteklenmeyen dil.");
        user.locale = l;
        res.lang = l;
      }
      if (body.tz !== undefined && validTimeZone(body.tz)) user.tz = body.tz;
      store.save();
      return send(res, 200, { user: publicUser(user) });
    }

    // Uygulamanın kendiliğinden oluşturduğu hesaba e-posta ve şifre ekle
    if (m === "POST" && parts[0] === "account" && parts[1] === "claim") {
      const body = await readJson(req);
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(res, 400, "Geçerli bir e-posta adresi gir.");
      if (password.length < 6) return fail(res, 400, "Şifre en az 6 karakter olmalı.");
      const other = store.findUser(email);
      if (other && other.id !== user.id) return fail(res, 409, "Bu e-posta başka bir hesapta kayıtlı.");
      Object.assign(user, { email, name: user.anonymous ? firstName(email) : user.name, anonymous: false, ...hashPassword(password) });
      store.save();
      return send(res, 200, { user: publicUser(user) });
    }

    if (m === "GET" && parts[0] === "dashboard") {
      const cards = store.listCards(user.id);
      return send(res, 200, { user: publicUser(user), stats: dashboardStats(cards), cards });
    }

    // Hesaptaki birleşik veriden canlı özet
    if (m === "GET" && parts[0] === "summary") return send(res, 200, buildSummary(user, res.lang));

    // --- Kan testleri ---
    if (parts[0] === "labs") {
      if (m === "GET" && !parts[1]) return send(res, 200, { catalog: labCatalog(res.lang), labs: labsView(user), reader: labReader.enabled });
      // Yapay zekâ ile rapor okuma: taslak döner, hiçbir şey kaydetmez; kullanıcı kontrol edip POST /api/labs ile kaydeder
      if (m === "POST" && parts[1] === "read") {
        const buf = await readRaw(req, 15 * 1024 * 1024 + 1);
        try {
          return send(res, 200, { draft: await labReader.read(user.id, buf, res.lang) });
        } catch (err) {
          if (err instanceof UserError) throw err;
          console.error("Rapor okuma hatası:", err);
          return fail(res, err && err.status === 429 ? 429 : 502, "Rapor şu an okunamadı, biraz sonra tekrar dene ya da değerleri elle gir.");
        }
      }
      if (m === "POST" && !parts[1]) {
        const body = await readJson(req);
        const date = validDate(body.date);
        if (!date) return fail(res, 400, "Tahlil tarihini seç (bugün ya da geçmiş).");
        const lab = health.addLab(user.id, { date, values: normalizeLabValues(body.values), note: cleanText(body.note, 200) });
        return send(res, 201, { lab });
      }
      if (m === "DELETE" && parts[1]) {
        if (!health.deleteLab(user.id, parts[1])) return fail(res, 404, "Tahlil bulunamadı.");
        return send(res, 200, { ok: true });
      }
    }

    // --- Tansiyon: herkese açık, Pro gerekmez ---
    if (parts[0] === "bp") {
      if (m === "GET" && !parts[1]) return send(res, 200, bpFor(user, res.lang));
      if (m === "GET" && parts[1] === "report") {
        const html = bpReportHtml(bpFor(user, res.lang), { name: user.name, lang: res.lang, tz: user.tz || "Europe/Istanbul" });
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'" });
        return res.end(html);
      }
      const stored = health.bp(user.id);
      const tz = user.tz || "Europe/Istanbul";
      if (m === "POST" && parts[1] === "readings") {
        const reading = newReading(await readJson(req));
        stored.readings = [...stored.readings, reading];
        health.saveBp(user.id, stored);
        return send(res, 201, { reading, report: bpFor(user, res.lang) });
      }
      if (m === "DELETE" && parts[1] === "readings" && parts[2]) {
        const before = stored.readings.length;
        stored.readings = stored.readings.filter((r) => r.id !== parts[2]);
        if (stored.readings.length === before) return fail(res, 404, "Ölçüm bulunamadı.");
        health.saveBp(user.id, stored);
        return send(res, 200, bpFor(user, res.lang));
      }
      if (parts[1] === "program") {
        // Biten programın sonucu geçmişe alınır
        const archive = () => {
          const cur = bpFor(user, res.lang).program;
          if (cur?.result) stored.programs = [...(stored.programs || []), { startDate: cur.startDate, endDate: cur.endDate, ...cur.result }];
        };
        if (m === "POST") {
          if (stored.program) archive();
          stored.program = { id: crypto.randomUUID(), startDate: localParts(new Date(), tz).date, startedAt: new Date().toISOString() };
          health.saveBp(user.id, stored);
          return send(res, 201, bpFor(user, res.lang));
        }
        if (m === "DELETE") {
          if (!stored.program) return fail(res, 404, "Ölçüm programı yok.");
          archive();
          stored.program = null;
          health.saveBp(user.id, stored);
          return send(res, 200, bpFor(user, res.lang));
        }
      }
      if (m === "POST" && parts[1] === "orthostatic") {
        const test = newOrthostatic(await readJson(req));
        stored.ortho = [...(stored.ortho || []), test];
        health.saveBp(user.id, stored);
        const r = bpFor(user, res.lang);
        return send(res, 201, { test: r.ortho.find((x) => x.id === test.id), report: r });
      }
      if (m === "DELETE" && parts[1] === "orthostatic" && parts[2]) {
        const before = (stored.ortho || []).length;
        stored.ortho = (stored.ortho || []).filter((x) => x.id !== parts[2]);
        if (stored.ortho.length === before) return fail(res, 404, "Test bulunamadı.");
        health.saveBp(user.id, stored);
        return send(res, 200, bpFor(user, res.lang));
      }
    }

    // --- Ritim takibi (bradikardi): herkese açık, Pro gerekmez ---
    if (parts[0] === "rhythm") {
      if (m === "GET" && !parts[1]) return send(res, 200, rhythmFor(user, res.lang));
      if (m === "GET" && parts[1] === "report") {
        const html = rhythmReportHtml(rhythmFor(user, res.lang), { name: user.name, lang: res.lang, tz: user.tz || "Europe/Istanbul", labs: labsView(user) });
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'" });
        return res.end(html);
      }
      const stored = health.rhythm(user.id);
      if (m === "PUT" && parts[1] === "settings") {
        const body = await readJson(req);
        stored.settings = cleanSettings(body, settingsOf(stored));
        health.saveRhythm(user.id, stored);
        return send(res, 200, rhythmFor(user, res.lang));
      }
      if (m === "POST" && parts[1] === "symptoms") {
        const body = await readJson(req);
        const symptom = newSymptom(body);
        stored.symptoms = [...stored.symptoms, symptom];
        health.saveRhythm(user.id, stored);
        const r = rhythmFor(user, res.lang);
        return send(res, 201, { symptom: r.symptoms.find((s) => s.id === symptom.id), report: r });
      }
      if (m === "DELETE" && parts[1] === "symptoms" && parts[2]) {
        const before = stored.symptoms.length;
        stored.symptoms = stored.symptoms.filter((s) => s.id !== parts[2]);
        if (stored.symptoms.length === before) return fail(res, 404, "Belirti bulunamadı.");
        health.saveRhythm(user.id, stored);
        return send(res, 200, rhythmFor(user, res.lang));
      }
    }

    // --- Üyelik (Pro) ---
    if (parts[0] === "billing") {
      if (m === "GET") return send(res, 200, { pro: isPro(user), proUntil: user.proUntil || null, priceTRY: PRO_PRICE_TRY, testMode: process.env.BILLING_TEST_MODE === "1" });
      if (m === "POST" && parts[1] === "checkout") {
        // Gerçek ödeme sağlayıcısı (iyzico/Stripe, mobilde App Store/Google Play) bağlanana kadar
        // yalnızca test modunda 30 günlük deneme verilir
        if (process.env.BILLING_TEST_MODE !== "1") return fail(res, 501, "Ödeme altyapısı henüz bağlanmadı.");
        user.plan = "pro";
        user.proUntil = new Date(Date.now() + 30 * 86400000).toISOString();
        store.save();
        return send(res, 200, { user: publicUser(user) });
      }
    }

    // --- Diyetisyen randevuları (danışan) ---
    if (parts[0] === "experts") {
      if (m === "GET" && !parts[1]) return send(res, 200, { experts: appointments.listExperts() });
      if (m === "GET" && parts[2] === "slots") return send(res, 200, { slots: appointments.slots(parts[1]) });
    }
    if (parts[0] === "appointments") {
      if (m === "GET" && !parts[1]) return send(res, 200, { appointments: appointments.forUser(user.id) });
      if (m === "POST" && !parts[1]) {
        const body = await readJson(req);
        const a = appointments.book(user, { expertId: String(body.expertId || ""), start: String(body.start || ""), note: body.note, shareData: body.shareData === true });
        return send(res, 201, { appointment: a });
      }
      if (m === "POST" && parts[2] === "cancel") return send(res, 200, { appointment: appointments.cancel(user.id, parts[1]) });
      if (m === "GET" && parts[2] === "ics") {
        const a = appointments.forUser(user.id).find((x) => x.id === parts[1]) || (user.role === "dietitian" ? appointments.forExpert(user.id).find((x) => x.id === parts[1]) : null);
        if (!a) return fail(res, 404, "Randevu bulunamadı.");
        return send(res, 200, appointments.ics(a, res.lang), { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `attachment; filename="biyokart-randevu.ics"` });
      }
    }

    // --- Diyetisyen paneli ---
    if (parts[0] === "expert") {
      if (user.role !== "dietitian") return fail(res, 403, "Bu alan yalnızca diyetisyenler içindir.");
      if (parts[1] === "me") {
        if (m === "GET") return send(res, 200, { expert: appointments.getExpert(user.id) });
        if (m === "PUT") return send(res, 200, { expert: appointments.upsertExpert(user.id, await readJson(req)) });
      }
      if (m === "GET" && parts[1] === "appointments") return send(res, 200, { appointments: appointments.forExpert(user.id) });
      if (m === "PUT" && parts[1] === "appointments" && parts[3] === "notes") {
        const body = await readJson(req);
        return send(res, 200, { appointment: appointments.setExpertNotes(user.id, parts[2], body.notes) });
      }
      if (m === "GET" && parts[1] === "clients" && parts[2]) {
        // Yalnızca danışan randevu alırken veri paylaşımına açıkça onay verdiyse
        if (!appointments.canView(user.id, parts[2])) return fail(res, 403, "Bu danışan verisini paylaşmaya onay vermedi.");
        const client = store.getUser(parts[2]);
        if (!client) return fail(res, 404, "Danışan bulunamadı.");
        return send(res, 200, { client: { id: client.id, name: client.name, email: client.email || null }, summary: buildSummary(client, res.lang), labs: labsView(client) });
      }
    }

    // --- Kavram sözlüğü (herkese açık) ---
    if (m === "GET" && parts[0] === "glossary") return send(res, 200, { glossary: publicGlossary(res.lang) });

    // --- Ask Biyokart (Pro) ---
    if (parts[0] === "ask") {
      if (m === "GET" && !parts[1]) {
        return send(res, 200, { enabled: ask.enabled, pro: isPro(user), conversations: isPro(user) ? ask.list(user.id) : [] });
      }
      if (!isPro(user)) return fail(res, 402, "Ask Biyokart, Biyokart Pro üyeliğine dahildir.");
      if (m === "GET" && parts[1]) return send(res, 200, { conversation: ask.get(user.id, parts[1]) });
      if (m === "DELETE" && parts[1]) return send(res, 200, { ok: ask.remove(user.id, parts[1]) });
      if (m === "POST" && parts[1] === "chat") {
        const body = await readJson(req, 32 * 1024);
        const tools = coachTools(user, res.lang);
        const ctx = {
          lang: res.lang,
          days: () => health.combined(user.id).days,
          summary: tools.summary,
          labs: tools.labs,
          findings: tools.findings,
          energy: () => energyFor(user, res.lang),
          rhythm: () => rhythmFor(user, res.lang),
          bp: () => bpFor(user, res.lang),
        };
        try {
          return send(res, 200, await ask.chat(user.id, { conversationId: body.conversationId || null, text: body.text, lang: res.lang }, ctx));
        } catch (err) {
          if (err instanceof UserError) throw err;
          console.error("Ask Biyokart hatası:", err);
          const status = err && err.status;
          return fail(res, status === 429 ? 429 : 502, status === 429 ? "Şu an çok yoğun, biraz sonra tekrar dene." : "Şu an yanıt verilemiyor, biraz sonra tekrar dene.");
        }
      }
    }

    // --- Beslenme koçu (Pro) ---
    if (parts[0] === "nutrition") {
      if (m === "GET" && !parts[1]) {
        return send(res, 200, { enabled: coach.enabled, pro: isPro(user), conversations: isPro(user) ? coach.list(user.id) : [] });
      }
      if (!isPro(user)) return fail(res, 402, "Beslenme koçu Biyokart Pro üyeliğine dahildir.");
      if (m === "GET" && parts[1]) return send(res, 200, { conversation: coach.get(user.id, parts[1]) });
      if (m === "DELETE" && parts[1]) return send(res, 200, { ok: coach.remove(user.id, parts[1]) });
      if (m === "POST" && parts[1] === "chat") {
        const body = await readJson(req, 32 * 1024);
        try {
          return send(res, 200, await coach.chat(user.id, { conversationId: body.conversationId || null, text: body.text, lang: res.lang }, coachTools(user, res.lang)));
        } catch (err) {
          if (err instanceof UserError) throw err;
          console.error("Beslenme koçu hatası:", err);
          const status = err && err.status;
          return fail(res, status === 429 ? 429 : 502, status === 429 ? "Koç şu an çok yoğun, biraz sonra tekrar dene." : "Koça şu an ulaşılamıyor, biraz sonra tekrar dene.");
        }
      }
    }

    if (m === "GET" && parts[0] === "glance") {
      const cards = store.listCards(user.id);
      const latest = cards[0] || null;
      const e = energyFor(user, res.lang);
      return send(res, 200, { name: user.name, stats: dashboardStats(cards), latest, energy: e && { level: e.level, label: e.status.label, isToday: e.isToday, forecast: e.forecast } });
    }

    if (parts[0] === "cards" && parts[1]) {
      const card = store.getCard(user.id, parts[1]);
      if (!card) return fail(res, 404, "Kart bulunamadı.");
      if (m === "GET" && parts[2] === "svg") {
        const svg = fs.readFileSync(store.cardSvgPath(card.id));
        const download = url.searchParams.get("indir") === "1";
        return send(res, 200, svg, {
          "Content-Type": "image/svg+xml",
          "Cache-Control": "private, max-age=31536000, immutable",
          "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
          ...(download ? { "Content-Disposition": `attachment; filename="biyokart-${card.type}-${card.createdAt.slice(0, 10)}.svg"` } : {}),
        });
      }
      if (m === "DELETE" && !parts[2]) {
        store.deleteCard(user.id, card.id);
        return send(res, 200, { stats: dashboardStats(store.listCards(user.id)) });
      }
    }

    // --- sağlık verisi, manuel ölçümler ve cihaz bağlantıları ---
    if (parts[0] === "health") {
      if (m === "GET" && !parts[1]) return send(res, 200, healthView(user));
      if (m === "POST" && parts[1] === "import") {
        const info = await receiveBody(req, MAX_UPLOAD, { drain: true });
        const filename = String(url.searchParams.get("filename") || "veri").slice(0, 120);
        const ds = info.collector.finalize(sourceFromName(filename, info.format.replace("+zip", "")));
        if (!ds.days.length) return fail(res, 422, "Dosyada tanınan bir sağlık kaydı bulunamadı.");
        health.merge(user.id, { key: `file:${sha256(ds.sourceName).slice(0, 12)}`, label: ds.sourceName, kind: "file" }, ds);
        return send(res, 201, { ...healthView(user), imported: { days: ds.days.length, records: ds.records, source: ds.sourceName } });
      }
      if (m === "POST" && parts[1] === "manual") {
        const body = await readJson(req);
        const date = validDate(body.date);
        if (!date) return fail(res, 400, "Geçerli bir tarih seç (bugün ya da geçmiş).");
        health.setManual(user.id, date, cleanManual(body));
        return send(res, 201, healthView(user));
      }
      if (m === "DELETE" && parts[1] === "manual" && parts[2]) {
        if (!health.deleteManual(user.id, decodeURIComponent(parts[2]))) return fail(res, 404, "Ölçüm bulunamadı.");
        return send(res, 200, healthView(user));
      }
      if (m === "DELETE" && parts[1] === "sources" && parts[2]) {
        if (!health.removeSource(user.id, decodeURIComponent(parts[2]))) return fail(res, 404, "Kaynak bulunamadı.");
        return send(res, 200, healthView(user));
      }
    }

    if (parts[0] === "connections") {
      if (m === "POST" && !parts[1]) {
        const body = await readJson(req);
        if (!CONNECTION_KINDS[body.kind]) return fail(res, 400, "Geçersiz bağlantı türü.");
        const { connection, token } = createConnection(user, body.kind);
        return send(res, 201, { connection: publicConnection(connection), token, endpoint: `${originOf(req)}/api/ingest` });
      }
      // Telefon uygulamasını eşleştirmek için 10 dakikalık 6 haneli kod
      if (m === "POST" && parts[1] === "pair") {
        for (const [c, e] of pairCodes) {
          if (e.expires < Date.now() || e.userId === user.id) { pairCodes.delete(c); pairLinks.delete(e.linkToken); }
        }
        let code;
        do { code = String(crypto.randomInt(0, 1e6)).padStart(6, "0"); } while (pairCodes.has(code));
        const expires = Date.now() + 10 * 60 * 1000;
        const linkToken = crypto.randomBytes(16).toString("base64url");
        const entry = { userId: user.id, expires, connectionId: null, linkToken };
        pairCodes.set(code, entry);
        pairLinks.set(linkToken, entry);
        const origin = originOf(req);
        return send(res, 201, {
          code, expiresAt: new Date(expires).toISOString(), server: origin,
          // Telefon kamerasıyla okutulan bağlantı; uygulama yüklüyse doğrudan uygulamada açılır
          link: `${origin}/bagla?t=${linkToken}`,
          appLink: `biyokart://bagla?t=${linkToken}&s=${encodeURIComponent(origin)}`,
        });
      }
      if (m === "GET" && parts[1] === "pair" && parts[2]) {
        const e = pairCodes.get(parts[2]);
        if (!e || e.userId !== user.id) return fail(res, 404, "Kod bulunamadı.");
        const c = e.connectionId ? (user.connections || []).find((x) => x.id === e.connectionId) : null;
        return send(res, 200, { status: c ? "paired" : e.expires < Date.now() ? "expired" : "waiting", connection: c ? publicConnection(c) : null });
      }
      if (parts[1]) {
        const i = (user.connections || []).findIndex((c) => c.id === parts[1]);
        if (i === -1) return fail(res, 404, "Bağlantı bulunamadı.");
        if (m === "GET") return send(res, 200, { connection: publicConnection(user.connections[i]) });
        if (m === "DELETE") {
          const [c] = user.connections.splice(i, 1);
          if (url.searchParams.get("veri") === "sil") health.removeSource(user.id, `device:${c.id}`);
          store.save();
          return send(res, 200, healthView(user));
        }
      }
    }

    if (m === "POST" && parts[0] === "jobs" && !parts[1]) {
      jobs.assertCapacity(user.id);
      const q = url.searchParams;
      const options = {
        type: q.get("type") || "age",
        theme: THEMES[q.get("theme")] ? q.get("theme") : "auto",
        age: toNumber(q.get("age")) || undefined,
        sex: ["m", "f"].includes(q.get("sex")) ? q.get("sex") : undefined,
        lang: res.lang,
      };
      if (!TYPES[options.type]) return fail(res, 400, "Geçersiz kart türü.");
      if (options.age != null && (options.age < 18 || options.age > 95)) return fail(res, 400, "Yaş 18 ile 95 arasında olmalı.");
      const ctype = (req.headers["content-type"] || "").split(";")[0].trim();
      let input;
      if (ctype === "application/json") {
        const body = await readJson(req);
        if (body.account) {
          const ds = health.combined(user.id);
          if (!ds.days.length) return fail(res, 400, "Hesabında henüz sağlık verisi yok. Cihazını bağla, dosya yükle ya da ölçüm ekle.");
          const preview = health.preview(user.id);
          input = { dataset: ds, preview, format: "account", bytes: Buffer.byteLength(preview), filename: "Hesabındaki veri" };
        } else if (body.sample) {
          const info = await receiveBody(fs.createReadStream(SAMPLE_FILE), MAX_UPLOAD);
          input = { dataset: info.collector.finalize("Apple Watch"), preview: info.preview, format: info.format, bytes: info.bytes, filename: "ornek-apple-health.xml" };
        } else if (body.manual) {
          const date = validDate(body.manual.date) || todayKey();
          const values = cleanManual(body.manual);
          if (body.store) health.setManual(user.id, date, values);
          const { ds, preview, format } = ingestManual(values, date);
          input = { dataset: ds, preview, format, bytes: Buffer.byteLength(preview), filename: "Elle giriş" };
        } else return fail(res, 400, "Bir dosya, örnek veri ya da elle ölçüm gönder.");
      } else {
        const len = Number(req.headers["content-length"] || 0);
        if (len > MAX_UPLOAD) return fail(res, 413, "Dosya 1 GB sınırını aşıyor.");
        const info = await receiveBody(req, MAX_UPLOAD, { drain: true });
        const filename = String(q.get("filename") || "veri").slice(0, 120);
        const ds = info.collector.finalize(sourceFromName(filename, info.format.replace("+zip", "")));
        // İstenirse dosyayı hesaptaki kalıcı veriye de ekle
        if (q.get("store") === "1" && ds.days.length) {
          health.merge(user.id, { key: `file:${sha256(ds.sourceName).slice(0, 12)}`, label: ds.sourceName, kind: "file" }, ds);
        }
        input = { dataset: ds, preview: info.preview, format: info.format, bytes: info.bytes, filename: info.entryName ? `${filename} › ${info.entryName}` : filename };
      }
      const job = jobs.start(user.id, input, options);
      return send(res, 202, jobs.view(job, res.lang));
    }

    if (parts[0] === "jobs" && parts[1]) {
      const job = jobs.get(user.id, parts[1]);
      if (!job) return fail(res, 404, "Üretim bulunamadı ya da süresi doldu. Yeniden başlat.");
      if (m === "GET" && !parts[2]) return send(res, 200, jobs.view(job, res.lang));
      if (m === "POST" && parts[2] === "regenerate") {
        if (job.status !== "done") return fail(res, 409, "Önce mevcut üretimin bitmesini bekle.");
        const body = await readJson(req);
        const overrides = {};
        if (TYPES[body.type]) overrides.type = body.type;
        if (body.theme && (THEMES[body.theme] || body.theme === "auto")) overrides.theme = body.theme;
        if ("age" in body) {
          const age = toNumber(body.age);
          if (age != null && (age < 18 || age > 95)) return fail(res, 400, "Yaş 18 ile 95 arasında olmalı.");
          overrides.age = age || undefined;
        }
        if ("sex" in body) overrides.sex = ["m", "f"].includes(body.sex) ? body.sex : undefined;
        overrides.lang = res.lang;
        return send(res, 202, jobs.view(jobs.regenerate(user.id, job, overrides), res.lang));
      }
      if (m === "POST" && parts[2] === "save") {
        if (job.status !== "done") return fail(res, 409, "Kart henüz hazır değil.");
        let card = job.savedCardId ? store.getCard(user.id, job.savedCardId) : null;
        if (!card) {
          card = store.addCard(user.id, cardMeta(job.result), job.result.svg);
          job.savedCardId = card.id;
        }
        return send(res, 201, { card, stats: dashboardStats(store.listCards(user.id)) });
      }
    }

    return fail(res, 404, "Bulunamadı.");
  }

  function serveStatic(req, res, pathname) {
    let rel = pathname === "/" ? "index.html" : decodeURIComponent(pathname.slice(1));
    if (PAGES[pathname]) rel = PAGES[pathname];
    const top = rel.split("/")[0];
    if (!(STATIC_FILES.includes(rel) || STATIC_DIRS.includes(top))) return false;
    const file = path.resolve(ROOT, rel);
    if (!file.startsWith(ROOT + path.sep)) return false;
    let stat;
    try { stat = fs.statSync(file); } catch { return false; }
    if (!stat.isFile()) return false;
    const ext = path.extname(file);
    const etag = `"${stat.size.toString(16)}-${stat.mtimeMs.toString(16)}"`;
    if (req.headers["if-none-match"] === etag) { res.writeHead(304); res.end(); return true; }
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Content-Length": stat.size,
      ETag: etag,
      // Sayfa, stil ve betikler her açılışta ETag ile doğrulanır (güncelleme hemen gelir, değişmediyse 304)
      "Cache-Control": [".html", ".css", ".js", ".webmanifest"].includes(ext) ? "no-cache" : "public, max-age=3600",
      ...(rel.startsWith("samples/") ? { "Content-Disposition": `attachment; filename="${path.basename(file)}"` } : {}),
    });
    if (req.method === "HEAD") { res.end(); return true; }
    fs.createReadStream(file).pipe(res);
    return true;
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("X-Frame-Options", "DENY");
    const url = new URL(req.url, "http://localhost");
    res.lang = requestLang(req);
    try {
      if (url.pathname === "/api/ingest" || url.pathname.startsWith("/api/device/")) return await deviceApi(req, res, url);
      if (url.pathname.startsWith("/api/")) {
        // Basit CSRF koruması: değişiklik yapan istekler özel başlık taşımalı
        if (req.method !== "GET" && req.headers["x-biyokart"] !== "1") return fail(res, 403, "İstek reddedildi.");
        return await api(req, res, url, userFrom(req));
      }
      if (req.method !== "GET" && req.method !== "HEAD") return fail(res, 405, "İzin verilmeyen yöntem.");
      if (url.pathname === "/giris/tek") {
        const t = url.searchParams.get("t") || "";
        const entry = magicLinks.get(t);
        magicLinks.delete(t);
        if (!entry || entry.expires < Date.now() || !store.getUser(entry.userId)) {
          res.writeHead(302, { Location: "/giris?hata=baglanti" });
          return res.end();
        }
        const token = store.createSession(entry.userId, SESSION_TTL);
        res.writeHead(302, { Location: entry.to ? `/panel#${entry.to}` : "/panel", "Set-Cookie": sessionCookie(req, token, SESSION_TTL / 1000) });
        return res.end();
      }
      if (url.pathname === "/.well-known/apple-app-site-association") {
        if (!APPLE_APP_ID) return fail(res, 404, "Yapılandırılmadı.");
        return send(res, 200, { applinks: { details: [{ appIDs: [APPLE_APP_ID], components: [{ "/": "/bagla*" }] }] } });
      }
      if (url.pathname === "/.well-known/assetlinks.json") {
        if (!ANDROID_CERT_SHA256) return fail(res, 404, "Yapılandırılmadı.");
        return send(res, 200, [{ relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: "app.biyokart.android", sha256_cert_fingerprints: [ANDROID_CERT_SHA256] } }]);
      }
      const user = userFrom(req);
      if ((url.pathname === "/panel" || url.pathname === "/saat") && !user) {
        res.writeHead(302, { Location: "/giris" }); return res.end();
      }
      if (url.pathname === "/giris" && user) { res.writeHead(302, { Location: "/panel" }); return res.end(); }
      if (serveStatic(req, res, url.pathname)) return;
      res.writeHead(302, { Location: "/" });
      res.end();
    } catch (err) {
      if (err instanceof UserError) return failWith(res, 400, err);
      console.error(err);
      if (!res.headersSent) fail(res, 500, "Sunucuda bir hata oluştu.");
    }
  });

  server.store = store;
  server.health = health;
  server.jobs = jobs;
  return server;
}

// Demo hesabını örnek veriden üretilmiş birkaç kartla hazırla
function seedDemo(store, health) {
  let demo = store.findUser(DEMO.email);
  if (!demo) demo = store.createUser({ email: DEMO.email, name: DEMO.name, ...hashPassword(DEMO.password) });
  if (demo.seeded) return;
  const ing = createIngestor();
  ing.write(fs.readFileSync(SAMPLE_FILE));
  ing.end();
  const ds = ing.collector.finalize("Apple Watch");
  // Örnek veri sabit tarihlidir; demo hesabında son günü bugüne kaydır ki enerji bankası "bugünü" göstersin
  const lastDate = ds.days[ds.days.length - 1]?.date;
  const today = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
  const shift = lastDate ? Math.round((Date.parse(today) - Date.parse(lastDate)) / 86400000) : 0;
  if (shift > 0) for (const d of ds.days) d.date = new Date(Date.parse(`${d.date}T12:00:00Z`) + shift * 86400000).toISOString().slice(0, 10);
  // Demo hesabında bağlı bir Apple Watch ve senkronlanmış veri hazır olsun
  const connection = {
    id: crypto.randomUUID(), kind: "ios", label: CONNECTION_KINDS.ios, tokenHash: sha256(crypto.randomBytes(24).toString("hex")),
    tokenHint: "demo", createdAt: new Date(Date.now() - 120 * 86400000).toISOString(),
    lastSyncAt: new Date(Date.now() - 2 * 3600000).toISOString(), records: ds.records, lastSource: "Apple Watch",
  };
  demo.connections = [connection];
  health.merge(demo.id, { key: `device:${connection.id}`, label: "Apple Watch", kind: "device" }, ds);
  // Demo: altı hafta önce girilmiş tam kan paneli (PhenoAge + lipid, D vitamini)
  health.addLab(demo.id, {
    date: new Date(Date.now() - 42 * 86400000).toISOString().slice(0, 10),
    note: "Yıllık check-up",
    values: normalizeLabValues({
      albumin: { value: 4.4, unit: "g/dL" }, creatinine: { value: 0.95, unit: "mg/dL" }, glucose: { value: 97, unit: "mg/dL" },
      crp: { value: 1.8, unit: "mg/L" }, lymphocytePct: { value: 30 }, mcv: { value: 90 }, rdw: { value: 13.2 }, alp: { value: 64 }, wbc: { value: 5.6 },
      hba1c: { value: 5.3 }, totalChol: { value: 238 }, ldl: { value: 163 }, hdl: { value: 52 }, triglycerides: { value: 98 },
      hemoglobin: { value: 15.1 }, ferritin: { value: 96 }, vitaminD: { value: 17 }, b12: { value: 410 }, tsh: { value: 1.9 },
    }),
  });
  const analysis = analyze(health.combined(demo.id), {});
  const plan = [["sleep", 9], ["heart", 6], ["recovery", 3], ["age", 1]];
  for (const [type, daysAgo] of plan) {
    const r = render(analysis, { type, variant: 0 });
    const result = {
      type, typeLabel: TYPES[type].label, theme: r.theme, title: r.title, headline: r.headline,
      analysis: {
        ...analysis,
        bioAge: { value: analysis.bioAge.value, delta: analysis.bioAge.delta },
        recovery: analysis.recovery, sleep: analysis.sleep,
      },
    };
    const card = store.addCard(demo.id, cardMeta(result), r.svg);
    card.createdAt = new Date(Date.now() - daysAgo * 86400000).toISOString();
  }
  demo.seeded = true;
  store.save();
}

// Demo diyetisyen hesabı (gerçek uzmanlar scripts/add-expert.js ile eklenir)
function seedDietitian(store, appointments) {
  const demo = store.findUser(DEMO.email);
  if (demo && !demo.plan) { demo.plan = "pro"; store.save(); }
  let u = store.findUser(DEMO_DIETITIAN.email);
  // Gerçek bir diyetisyen eklendiyse demo uzman yeniden oluşturulmaz
  if (!u && Object.keys(store.db.experts || {}).length) return;
  if (!u) u = store.createUser({ email: DEMO_DIETITIAN.email, name: DEMO_DIETITIAN.name, role: "dietitian", ...hashPassword(DEMO_DIETITIAN.password) });
  if (!appointments.getExpert(u.id)) {
    appointments.upsertExpert(u.id, {
      name: DEMO_DIETITIAN.name, title: "Diyetisyen · Klinik beslenme",
      bio: "Kan şekeri, kolesterol ve kilo yönetiminde kişiye özel beslenme planları. Biyokart verilerinle hazırlanmış görüşme.",
      sessionMinutes: 45, priceTRY: 1200,
    });
  }
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const pace = process.env.GEN_PACE == null ? 1 : Number(process.env.GEN_PACE);
  const server = createServer({ pace, dataDir: process.env.DATA_DIR || undefined });
  server.listen(port, () => {
    console.log(`Biyokart çalışıyor → http://localhost:${port}`);
    console.log(`Demo hesabı: ${DEMO.email} / ${DEMO.password}`);
  });
  const shutdown = () => { server.store.flush(); process.exit(0); };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

module.exports = { createServer, DEMO, DEMO_DIETITIAN, hashPassword };
