"use strict";

// Biyokart sunucusu: statik site + uygulama API'si. Harici bağımlılık yoktur.

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { Store } = require("./lib/store");
const { Jobs } = require("./lib/jobs");
const { createIngestor, ingestManual, UserError, toNumber } = require("./lib/ingest");
const { analyze } = require("./lib/analyze");
const { render, TYPES, THEMES } = require("./lib/render");

const ROOT = path.resolve(__dirname, "..");
const SAMPLE_FILE = path.join(ROOT, "samples", "ornek-apple-health.xml");
const SESSION_COOKIE = "bk_session";
const SESSION_TTL = 30 * 24 * 60 * 60 * 1000;
const MAX_UPLOAD = 1024 * 1024 * 1024; // 1 GB
const DEMO = { email: "demo@biyokart.app", password: "biyokart123", name: "Demo Kullanıcı" };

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
const PAGES = { "/giris": "app/giris.html", "/panel": "app/panel.html", "/saat": "app/saat.html" };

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
const fail = (res, status, message) => send(res, status, { error: message });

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

function streamInto(source, ingestor, limit, { drain = false } = {}) {
  return new Promise((resolve, reject) => {
    let done = false;
    // İstek gövdesinde hata olursa soketi kapatmadan kalan veriyi boşalt ki yanıt istemciye ulaşsın
    const stop = (err) => {
      if (done) return;
      done = true;
      if (drain) source.resume(); else source.destroy();
      reject(err);
    };
    source.on("data", (chunk) => {
      if (done) return;
      try {
        ingestor.write(chunk);
        if (ingestor.bytes > limit) stop(new UserError("Dosya 1 GB sınırını aşıyor."));
      } catch (err) { stop(err); }
    });
    source.on("end", () => {
      if (done) return;
      done = true;
      try { resolve(ingestor.end()); } catch (err) { reject(err); }
    });
    source.on("error", (err) => stop(err));
  });
}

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

const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, createdAt: u.createdAt });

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

function createServer({ dataDir = path.join(ROOT, "data"), pace = 1 } = {}) {
  const store = new Store(dataDir);
  const jobs = new Jobs({ pace });
  const loginAttempts = new Map();

  seedDemo(store);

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
        u = store.createUser({ email, name: firstName(email), ...hashPassword(password) });
      }
      const token = store.createSession(u.id, SESSION_TTL);
      return send(res, 200, { user: publicUser(u) }, { "Set-Cookie": sessionCookie(req, token, SESSION_TTL / 1000) });
    }

    if (!user) return fail(res, 401, "Oturum açman gerekiyor.");

    if (m === "POST" && parts[0] === "logout") {
      store.deleteSession(parseCookies(req)[SESSION_COOKIE]);
      return send(res, 200, { ok: true }, { "Set-Cookie": sessionCookie(req, "", 0) });
    }
    if (m === "GET" && parts[0] === "me") return send(res, 200, { user: publicUser(user) });

    if (m === "GET" && parts[0] === "dashboard") {
      const cards = store.listCards(user.id);
      return send(res, 200, { user: publicUser(user), stats: dashboardStats(cards), cards });
    }

    if (m === "GET" && parts[0] === "glance") {
      const cards = store.listCards(user.id);
      const latest = cards[0] || null;
      return send(res, 200, { name: user.name, stats: dashboardStats(cards), latest });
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

    if (m === "POST" && parts[0] === "jobs" && !parts[1]) {
      jobs.assertCapacity(user.id);
      const q = url.searchParams;
      const options = {
        type: q.get("type") || "age",
        theme: THEMES[q.get("theme")] ? q.get("theme") : "auto",
        age: toNumber(q.get("age")) || undefined,
        sex: ["m", "f"].includes(q.get("sex")) ? q.get("sex") : undefined,
      };
      if (!TYPES[options.type]) return fail(res, 400, "Geçersiz kart türü.");
      if (options.age != null && (options.age < 18 || options.age > 95)) return fail(res, 400, "Yaş 18 ile 95 arasında olmalı.");
      const ctype = (req.headers["content-type"] || "").split(";")[0].trim();
      let input;
      if (ctype === "application/json") {
        const body = await readJson(req);
        if (body.sample) {
          const ing = createIngestor();
          const info = await streamInto(fs.createReadStream(SAMPLE_FILE), ing, MAX_UPLOAD);
          input = { collector: ing.collector, ...info, filename: "ornek-apple-health.xml", sourceHint: "Apple Watch" };
        } else if (body.manual) {
          const { ds, preview, format } = ingestManual(body.manual);
          input = { dataset: ds, preview, format, bytes: Buffer.byteLength(preview), filename: "Elle giriş" };
        } else return fail(res, 400, "Bir dosya, örnek veri ya da elle ölçüm gönder.");
      } else {
        const len = Number(req.headers["content-length"] || 0);
        if (len > MAX_UPLOAD) return fail(res, 413, "Dosya 1 GB sınırını aşıyor.");
        const ing = createIngestor();
        const info = await streamInto(req, ing, MAX_UPLOAD, { drain: true });
        const filename = String(q.get("filename") || "veri").slice(0, 120);
        input = { collector: ing.collector, ...info, filename, sourceHint: sourceFromName(filename, info.format) };
      }
      const job = jobs.start(user.id, input, options);
      return send(res, 202, jobs.view(job));
    }

    if (parts[0] === "jobs" && parts[1]) {
      const job = jobs.get(user.id, parts[1]);
      if (!job) return fail(res, 404, "Üretim bulunamadı ya da süresi doldu. Yeniden başlat.");
      if (m === "GET" && !parts[2]) return send(res, 200, jobs.view(job));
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
        return send(res, 202, jobs.view(jobs.regenerate(user.id, job, overrides)));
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
      "Cache-Control": ext === ".html" || rel === "sw.js" ? "no-cache" : "public, max-age=3600",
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
    try {
      if (url.pathname.startsWith("/api/")) {
        // Basit CSRF koruması: değişiklik yapan istekler özel başlık taşımalı
        if (req.method !== "GET" && req.headers["x-biyokart"] !== "1") return fail(res, 403, "İstek reddedildi.");
        return await api(req, res, url, userFrom(req));
      }
      if (req.method !== "GET" && req.method !== "HEAD") return fail(res, 405, "İzin verilmeyen yöntem.");
      const user = userFrom(req);
      if ((url.pathname === "/panel" || url.pathname === "/saat") && !user) {
        res.writeHead(302, { Location: "/giris" }); return res.end();
      }
      if (url.pathname === "/giris" && user) { res.writeHead(302, { Location: "/panel" }); return res.end(); }
      if (serveStatic(req, res, url.pathname)) return;
      res.writeHead(302, { Location: "/" });
      res.end();
    } catch (err) {
      if (err instanceof UserError) return fail(res, 400, err.message);
      console.error(err);
      if (!res.headersSent) fail(res, 500, "Sunucuda bir hata oluştu.");
    }
  });

  server.store = store;
  server.jobs = jobs;
  return server;
}

// Demo hesabını örnek veriden üretilmiş birkaç kartla hazırla
function seedDemo(store) {
  let demo = store.findUser(DEMO.email);
  if (!demo) demo = store.createUser({ email: DEMO.email, name: DEMO.name, ...hashPassword(DEMO.password) });
  if (demo.seeded) return;
  const ing = createIngestor();
  ing.write(fs.readFileSync(SAMPLE_FILE));
  ing.end();
  const ds = ing.collector.finalize("Apple Watch");
  const analysis = analyze(ds, {});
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

module.exports = { createServer, DEMO };
