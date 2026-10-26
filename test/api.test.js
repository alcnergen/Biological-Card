"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DEMO } = require("../server/server");
const { setup } = require("./helpers");

const SAMPLE = fs.readFileSync(path.join(__dirname, "..", "samples", "ornek-apple-health.xml"));

async function waitJob(call, id) {
  for (let i = 0; i < 200; i++) {
    const { data } = await call(`/api/jobs/${id}`);
    if (data.status !== "running") return data;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("iş bitmedi");
}

test("Giriş: demo hesabı, yanlış şifre, yeni hesap ve korumalı sayfalar", async (t) => {
  const { call } = await setup(t);
  assert.equal((await call("/panel")).status, 302);
  assert.equal((await call("/api/dashboard")).status, 401);
  assert.equal((await call("/api/login", { method: "POST", json: { email: DEMO.email, password: "yanlis" } })).status, 401);
  const ok = await call("/api/login", { method: "POST", json: { email: DEMO.email, password: DEMO.password } });
  assert.equal(ok.status, 200);
  const dash = await call("/api/dashboard");
  assert.equal(dash.data.cards.length, 4, "demo hesabı örnek kartlarla gelir");
  assert.equal((await call("/panel")).status, 200);
  assert.equal((await call("/giris")).status, 302);

  const fresh = await call("/api/login", { method: "POST", json: { email: "yeni@ornek.com", password: "123456" } });
  assert.equal(fresh.data.user.name, "Yeni");
  assert.equal((await call("/api/dashboard")).data.cards.length, 0);
});

test("CSRF başlığı olmayan değişiklik istekleri reddedilir", async (t) => {
  const { call } = await setup(t);
  const res = await call("/api/login", { method: "POST", json: { email: DEMO.email, password: DEMO.password }, headers: { "X-Biyokart": "" } });
  assert.equal(res.status, 403);
});

test("Dosya yükle → üret → kaydet → istatistik güncellenir → yeniden üret", async (t) => {
  const { call } = await setup(t);
  await call("/api/login", { method: "POST", json: { email: "a@b.co", password: "x" } });
  const started = await call("/api/jobs?type=heart&filename=export.xml", { method: "POST", body: SAMPLE, headers: { "Content-Type": "application/octet-stream" } });
  assert.equal(started.status, 202);
  assert.ok(["running", "done"].includes(started.data.status));
  const done = await waitJob(call, started.data.id);
  assert.equal(done.status, "done");
  assert.match(done.result.svg, /^<svg/);
  assert.equal(done.result.analysis.source, "Apple Watch");

  const saved = await call(`/api/jobs/${done.id}/save`, { method: "POST" });
  assert.equal(saved.status, 201);
  assert.equal(saved.data.stats.cards.total, 1);
  assert.equal(saved.data.stats.records, done.result.analysis.records);
  // Aynı iş iki kez kaydedilmez
  assert.equal((await call(`/api/jobs/${done.id}/save`, { method: "POST" })).data.stats.cards.total, 1);

  const svg = await call(`/api/cards/${saved.data.card.id}/svg`);
  assert.equal(svg.headers.get("content-type"), "image/svg+xml");

  const regen = await call(`/api/jobs/${done.id}/regenerate`, { method: "POST", json: {} });
  const again = await waitJob(call, regen.data.id);
  assert.equal(again.result.variant, 1);
  assert.notEqual(again.result.svg, done.result.svg);

  const del = await call(`/api/cards/${saved.data.card.id}`, { method: "DELETE" });
  assert.equal(del.data.stats.cards.total, 0);
});

test("Örnek veri, elle giriş ve hatalı girdiler", async (t) => {
  const { call } = await setup(t);
  await call("/api/login", { method: "POST", json: { email: "a@b.co", password: "x" } });
  const sample = await waitJob(call, (await call("/api/jobs?type=sleep", { method: "POST", json: { sample: true } })).data.id);
  assert.equal(sample.status, "done");
  const manual = await waitJob(call, (await call("/api/jobs?type=age&age=40&sex=f", { method: "POST", json: { manual: { rhr: 62, hrv: 45 } } })).data.id);
  assert.equal(manual.result.analysis.profile.age, 40);
  const bad = await call("/api/jobs?type=age", { method: "POST", body: "foo,bar\n1,2\n", headers: { "Content-Type": "application/octet-stream" } });
  assert.equal(bad.status, 400);
  assert.match(bad.data.error, /tarih/);
  const empty = await waitJob(call, (await call("/api/jobs?type=age", { method: "POST", body: "<HealthData></HealthData>", headers: { "Content-Type": "application/octet-stream" } })).data.id);
  assert.equal(empty.status, "error");
  assert.equal((await call("/api/jobs?type=yok", { method: "POST", json: { sample: true } })).status, 400);
});

test("Başka kullanıcının işine ve kartına erişilemez; dizin dışına çıkılamaz", async (t) => {
  const { call, base } = await setup(t);
  await call("/api/login", { method: "POST", json: { email: "a@b.co", password: "x" } });
  const job = await waitJob(call, (await call("/api/jobs?type=age", { method: "POST", json: { sample: true } })).data.id);
  const card = (await call(`/api/jobs/${job.id}/save`, { method: "POST" })).data.card;
  await call("/api/login", { method: "POST", json: { email: "c@d.co", password: "y" } });
  assert.equal((await call(`/api/jobs/${job.id}`)).status, 404);
  assert.equal((await call(`/api/cards/${card.id}/svg`)).status, 404);
  for (const p of ["/server/server.js", "/data/db.json", "/app/../server/server.js", "/package.json"]) {
    const res = await fetch(base + p, { redirect: "manual" });
    assert.notEqual(res.status, 200, p);
  }
});

test("Üretim aşamalı ilerler: önce 'running', ilerleme artar, sonra 'done'", async () => {
  const { Jobs } = require("../server/lib/jobs");
  const { createIngestor } = require("../server/lib/ingest");
  const jobs = new Jobs({ pace: 0.01 }); // toplam ~270 ms
  const ing = createIngestor();
  ing.write(SAMPLE);
  const info = ing.end();
  const job = jobs.start("u1", { collector: ing.collector, ...info, filename: "x.xml" }, { type: "age" });
  const first = jobs.view(job);
  assert.equal(first.status, "running");
  assert.ok(first.etaMs > 0);
  await new Promise((r) => setTimeout(r, 120));
  const mid = jobs.view(job);
  assert.ok(mid.progress > first.progress && mid.progress < 100, `ilerleme ${mid.progress}`);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(jobs.view(job).status, "done");
});

// --- cihaz senkronu, manuel ölçüm, zip --------------------------------------------

function haePayload(days = 180) {
  const metrics = { resting_heart_rate: [], heart_rate_variability: [], step_count: [], sleep_analysis: [] };
  for (let i = days; i >= 1; i--) {
    const d = new Date(Date.UTC(2026, 9, 24) - i * 864e5).toISOString().slice(0, 10);
    metrics.resting_heart_rate.push({ date: `${d} 00:00:00 +0300`, qty: 60 - (days - i) / 60, source: "Apple Watch" });
    metrics.heart_rate_variability.push({ date: `${d} 00:00:00 +0300`, qty: 50, source: "Apple Watch" });
    metrics.step_count.push({ date: `${d} 00:00:00 +0300`, qty: 9000, source: "Apple Watch" });
    metrics.sleep_analysis.push({ date: `${d} 00:00:00 +0300`, totalSleep: 7.2, deep: 1.2, rem: 1.5, core: 4.5, sleepEnd: `${d} 07:00:00 +0300`, source: "Apple Watch" });
  }
  return JSON.stringify({ data: { metrics: Object.entries(metrics).map(([name, data]) => ({ name, units: "", data })) } });
}

// Bağımlılıksız küçük bir ZIP (deflate) üret
function makeZip(name, content) {
  const zlib = require("node:zlib");
  const data = zlib.deflateRawSync(content);
  const crc = (buf) => { let c, crc = 0xffffffff; for (const b of buf) { c = (crc ^ b) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return (crc ^ 0xffffffff) >>> 0; };
  const n = Buffer.from(name);
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
  local.writeUInt32LE(crc(content), 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(content.length, 22); local.writeUInt16LE(n.length, 26);
  const cen = Buffer.alloc(46); cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(8, 10);
  cen.writeUInt32LE(crc(content), 16); cen.writeUInt32LE(data.length, 20); cen.writeUInt32LE(content.length, 24); cen.writeUInt16LE(n.length, 28); cen.writeUInt32LE(0, 42);
  const cdOffset = 30 + n.length + data.length;
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
  end.writeUInt32LE(46 + n.length, 12); end.writeUInt32LE(cdOffset, 16);
  return Buffer.concat([local, n, data, cen, n, end]);
}

test("Cihaz bağlantısı: anahtarla 6 aylık veri gönderilir, hesapta birleşir, karta dönüşür", async (t) => {
  const { call, base } = await setup(t);
  await call("/api/login", { method: "POST", json: { email: "a@b.co", password: "x" } });
  const { data: conn } = await call("/api/connections", { method: "POST", json: { kind: "ios" } });
  assert.match(conn.token, /^bk_/);
  assert.ok(conn.endpoint.endsWith("/api/ingest"));

  const bad = await fetch(`${base}/api/ingest`, { method: "POST", headers: { Authorization: "Bearer bk_yanlis" }, body: "{}" });
  assert.equal(bad.status, 401);

  const push = await fetch(`${base}/api/ingest`, { method: "POST", headers: { Authorization: `Bearer ${conn.token}`, "Content-Type": "application/json" }, body: haePayload() });
  const pushed = await push.json();
  assert.equal(push.status, 200);
  assert.equal(pushed.days, 180);

  let h = (await call("/api/health")).data;
  assert.equal(h.totalDays, 180);
  assert.equal(h.sourceName, "Apple Watch");
  assert.ok(h.connections[0].lastSyncAt);

  // Manuel ölçüm aynı günün cihaz değerini ezer; aynı güne ikinci giriş alanları birleştirir
  await call("/api/health/manual", { method: "POST", json: { date: "2026-10-23", rhr: 49 } });
  h = (await call("/api/health/manual", { method: "POST", json: { date: "2026-10-23", sleepHours: "8,5" } })).data;
  assert.deepEqual([h.manual[0].rhr, h.manual[0].sleepHours], [49, 8.5]);
  assert.equal((await call("/api/health/manual", { method: "POST", json: { date: "2999-01-01", rhr: 50 } })).status, 400);
  assert.equal((await call("/api/health/manual", { method: "POST", json: { date: "2026-10-01", rhr: 300 } })).status, 400);

  const job = await waitJob(call, (await call("/api/jobs?type=heart", { method: "POST", json: { account: true } })).data.id);
  assert.equal(job.status, "done");
  assert.equal(job.result.analysis.period.days, 180);
  assert.ok(job.result.analysis.insights.some((s) => /son 5 ayda/.test(s)), job.result.analysis.insights.join(" | "));

  // Bağlantı kaldırılınca anahtar geçersizleşir
  await call(`/api/connections/${conn.connection.id}?veri=sil`, { method: "DELETE" });
  const after = await fetch(`${base}/api/ingest`, { method: "POST", headers: { Authorization: `Bearer ${conn.token}` }, body: haePayload(2) });
  assert.equal(after.status, 401);
  assert.equal((await call("/api/health")).data.totalDays, 1, "yalnızca manuel gün kalır");
});

test("Apple Sağlık export.zip hesaba aktarılır; başka kullanıcı göremez", async (t) => {
  const { call } = await setup(t);
  await call("/api/login", { method: "POST", json: { email: "a@b.co", password: "x" } });
  const zip = makeZip("apple_health_export/export.xml", SAMPLE);
  const res = await call("/api/health/import?filename=export.zip", { method: "POST", body: zip, headers: { "Content-Type": "application/octet-stream" } });
  assert.equal(res.status, 201);
  assert.equal(res.data.imported.days, 120);
  assert.deepEqual(res.data.sources.map((s) => s.kind), ["file"]);

  const job = await waitJob(call, (await call("/api/jobs?type=age&filename=export.zip", { method: "POST", body: zip, headers: { "Content-Type": "application/octet-stream" } })).data.id);
  assert.equal(job.result.format, "apple-xml+zip");
  assert.equal(job.result.analysis.profile.age, 36);

  await call("/api/login", { method: "POST", json: { email: "c@d.co", password: "y" } });
  assert.equal((await call("/api/health")).data.totalDays, 0);
  assert.equal((await call("/api/jobs?type=age", { method: "POST", json: { account: true } })).status, 400);
});

test("Telefon uygulaması: kodla eşleşme, izin bildirimi, senkron ve uygulamadan bağlantıyı kesme", async (t) => {
  const { call, base } = await setup(t);
  await call("/api/login", { method: "POST", json: { email: "a@b.co", password: "x" } });
  const pair = (await call("/api/connections/pair", { method: "POST" })).data;
  assert.match(pair.code, /^\d{6}$/);
  assert.equal((await call(`/api/connections/pair/${pair.code}`)).data.status, "waiting");

  const dev = (path, body, token, method = "POST") => fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }).then(async (r) => ({ status: r.status, data: await r.json() }));

  assert.equal((await dev("/api/device/pair", { code: "000000", platform: "ios" })).status, 400);
  const paired = await dev("/api/device/pair", { code: pair.code, platform: "ios", deviceName: "Ayşe'nin iPhone'u", appVersion: "1.0" });
  assert.equal(paired.status, 201);
  assert.equal(paired.data.user.email, "a@b.co");
  // Kod tek kullanımlık
  assert.equal((await dev("/api/device/pair", { code: pair.code, platform: "ios" })).status, 400);
  assert.equal((await call(`/api/connections/pair/${pair.code}`)).data.status, "paired");

  // İzin bildirimi (veri olmadan) ve günlük özet gönderimi
  const token = paired.data.token;
  assert.equal((await dev("/api/ingest", { permissions: ["rhr", "sleep", "uydurma"], device: { name: "iPhone 16" } }, token)).data.days, 0);
  const days = [];
  for (let i = 1; i <= 180; i++) {
    days.push({ date: new Date(Date.UTC(2026, 9, 24) - i * 864e5).toISOString().slice(0, 10), resting_hr: 58, hrv: 55, steps: 9000, sleep_min: 430, deep_min: 70, rem_min: 95 });
  }
  const body = { source: "Apple Watch", profile: { birthDate: "1990-03-12", sex: "f" }, permissions: ["rhr", "hrv", "steps", "sleep"], days };
  assert.equal((await dev("/api/ingest", body, token)).data.days, 180);
  // Aynı günleri tekrar göndermek kayıt sayısını şişirmez
  await dev("/api/ingest", body, token);
  const h = (await call("/api/health")).data;
  assert.equal(h.totalDays, 180);
  assert.equal(h.records, 180);
  assert.deepEqual(h.connections[0].permissions, ["rhr", "hrv", "steps", "sleep"]);
  assert.equal(h.connections[0].deviceName, "iPhone 16");

  const me = await dev("/api/device/me", null, token, "GET");
  assert.equal(me.data.health.totalDays, 180);
  assert.equal((await dev("/api/device/me", null, token, "DELETE")).status, 200);
  assert.equal((await dev("/api/device/me", null, token, "GET")).status, 401);
  assert.equal((await call("/api/health")).data.totalDays, 180, "uygulamadan kesince veri kalır");
});

test("Telefon uygulaması: e-posta ve şifreyle giriş", async (t) => {
  const { call, base } = await setup(t);
  await call("/api/login", { method: "POST", json: { email: "a@b.co", password: "dogru" } });
  const login = (password) => fetch(`${base}/api/device/login`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "a@b.co", password, platform: "android", deviceName: "Pixel 9" }),
  });
  assert.equal((await login("yanlis")).status, 401);
  const ok = await login("dogru");
  assert.equal(ok.status, 201);
  const data = await ok.json();
  assert.equal(data.connection.kind, "android");
  assert.equal((await call("/api/health")).data.connections[0].deviceName, "Pixel 9");
});

test("Tek dokunuş: uygulama hesabı kendisi oluşturur, panele şifresiz geçer, e-posta sonradan eklenir", async (t) => {
  const { call, base } = await setup(t);
  const post = (path, body, token) => fetch(base + path, {
    method: "POST", redirect: "manual",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body || {}),
  }).then(async (r) => ({ status: r.status, data: await r.json() }));

  const reg = await post("/api/device/register", { platform: "ios", deviceName: "iPhone 16" });
  assert.equal(reg.status, 201);
  assert.equal(reg.data.user.email, null);
  const sync = await post("/api/ingest", { permissions: ["rhr"], days: [{ date: "2026-10-20", resting_hr: 57 }] }, reg.data.token);
  assert.equal(sync.data.days, 1);

  // Uygulamadaki "Kartlarını panelde gör": tek kullanımlık giriş bağlantısı
  const { data: { url } } = await post("/api/device/web-login", {}, reg.data.token);
  const path = new URL(url).pathname + new URL(url).search;
  const first = await fetch(base + path, { redirect: "manual" });
  assert.equal(first.status, 302);
  assert.equal(first.headers.get("location"), "/panel");
  const cookie = first.headers.get("set-cookie").split(";")[0];
  const again = await fetch(base + path, { redirect: "manual" });
  assert.equal(again.headers.get("location"), "/giris?hata=baglanti", "bağlantı tek kullanımlık");
  // Uygulamadaki kısayollar panelde ilgili sekmeyi açar; bilinmeyen hedef yok sayılır
  const toHealth = new URL((await post("/api/device/web-login", { to: "saglik" }, reg.data.token)).data.url);
  assert.equal((await fetch(base + toHealth.pathname + toHealth.search, { redirect: "manual" })).headers.get("location"), "/panel#saglik");
  const toLab = new URL((await post("/api/device/web-login", { to: "tahlil" }, reg.data.token)).data.url);
  assert.equal((await fetch(base + toLab.pathname + toLab.search, { redirect: "manual" })).headers.get("location"), "/panel#tahlil");
  const toAsk = new URL((await post("/api/device/web-login", { to: "sor" }, reg.data.token)).data.url);
  assert.equal((await fetch(base + toAsk.pathname + toAsk.search, { redirect: "manual" })).headers.get("location"), "/panel#sor");
  const toBad = new URL((await post("/api/device/web-login", { to: "//kotu.site" }, reg.data.token)).data.url);
  assert.equal((await fetch(base + toBad.pathname + toBad.search, { redirect: "manual" })).headers.get("location"), "/panel");

  const dash = await fetch(`${base}/api/dashboard`, { headers: { Cookie: cookie } }).then((r) => r.json());
  assert.equal(dash.user.anonymous, true);
  const health = await fetch(`${base}/api/health`, { headers: { Cookie: cookie } }).then((r) => r.json());
  assert.equal(health.totalDays, 1);

  // İsteğe bağlı: e-posta ekle; sonra normal girişle de açılır
  await call("/api/login", { method: "POST", json: { email: "dolu@ornek.com", password: "x" } });
  const claim = (email) => fetch(`${base}/api/account/claim`, {
    method: "POST", headers: { Cookie: cookie, "X-Biyokart": "1", "Content-Type": "application/json" }, body: JSON.stringify({ email, password: "gizli12" }),
  });
  assert.equal((await claim("dolu@ornek.com")).status, 409);
  const ok = await (await claim("selin@ornek.com")).json();
  assert.equal(ok.user.anonymous, false);
  assert.equal(ok.user.name, "Selin");
  const login = await call("/api/login", { method: "POST", json: { email: "selin@ornek.com", password: "gizli12" } });
  assert.equal(login.status, 200);
  assert.equal((await call("/api/health")).data.totalDays, 1);
});

test("QR bağlantısıyla eşleşme: kod girmeden, tek kullanımlık", async (t) => {
  const { call, base } = await setup(t);
  await call("/api/login", { method: "POST", json: { email: "a@b.co", password: "x" } });
  const pair = (await call("/api/connections/pair", { method: "POST" })).data;
  assert.match(pair.link, /\/bagla\?t=[\w-]+$/);
  assert.match(pair.appLink, /^biyokart:\/\/bagla\?t=[\w-]+&s=/);
  const token = new URL(pair.link).searchParams.get("t");
  const go = (body) => fetch(`${base}/api/device/pair`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const res = await go({ token, platform: "android", deviceName: "Galaxy S25" });
  assert.equal(res.status, 201);
  assert.equal((await res.json()).user.email, "a@b.co");
  assert.equal((await go({ token, platform: "android" })).status, 400);
  assert.equal((await call(`/api/connections/pair/${pair.code}`)).data.status, "paired");
  // QR'ın açtığı sayfa herkese açık
  assert.equal((await fetch(pair.link)).status, 200);
});

test("Uygulama bağlantısı doğrulama dosyaları yalnızca yapılandırılınca yayınlanır", async (t) => {
  const { base } = await setup(t);
  assert.equal((await fetch(`${base}/.well-known/apple-app-site-association`)).status, 404);
  assert.equal((await fetch(`${base}/.well-known/assetlinks.json`)).status, 404);
});

test("Uygulama içi ekranlar: canlı özet, kart üretme, kaydetme ve listeleme cihaz anahtarıyla çalışır", async (t) => {
  const { base } = await setup(t);
  const dev = (path, { method = "GET", body, token } = {}) => fetch(base + path, {
    method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }).then(async (r) => ({ status: r.status, type: r.headers.get("content-type"), data: r.headers.get("content-type").includes("json") ? await r.json() : await r.text() }));

  const { data: reg } = await dev("/api/device/register", { method: "POST", body: { platform: "ios" } });
  const token = reg.token;
  assert.equal((await dev("/api/device/summary", { token })).data.empty, true);
  assert.equal((await dev("/api/device/summary")).status, 401);

  const days = [];
  for (let i = 120; i >= 1; i--) {
    days.push({ date: new Date(Date.UTC(2026, 9, 24) - i * 864e5).toISOString().slice(0, 10), resting_hr: 60 - (120 - i) / 30, hrv: 50, vo2max: 44, steps: 9500, sleep_min: 440, deep_min: 80, rem_min: 100 });
  }
  await dev("/api/ingest", { method: "POST", token, body: { source: "Apple Watch", profile: { birthDate: "1991-01-01", sex: "m" }, permissions: ["rhr"], days } });

  const sum = (await dev("/api/device/summary", { token })).data;
  assert.equal(sum.empty, false);
  assert.equal(sum.source, "Apple Watch");
  assert.ok(sum.bioAge.value > 18 && sum.recovery.score >= 0 && sum.insights.length > 0);

  const started = await dev("/api/device/jobs?type=sleep&theme=violet", { method: "POST", token, body: { account: true } });
  assert.equal(started.status, 202);
  let job;
  for (let i = 0; i < 100; i++) {
    job = (await dev(`/api/device/jobs/${started.data.id}`, { token })).data;
    if (job.status !== "running") break;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.equal(job.status, "done");
  const saved = await dev(`/api/device/jobs/${job.id}/save`, { method: "POST", token });
  assert.equal(saved.status, 201);
  const list = (await dev("/api/device/dashboard", { token })).data;
  assert.equal(list.cards.length, 1);
  const svg = await dev(`/api/device/cards/${list.cards[0].id}/svg`, { token });
  assert.equal(svg.type, "image/svg+xml");
  assert.match(svg.data, /^<svg/);
  assert.equal((await dev(`/api/device/cards/${list.cards[0].id}`, { method: "DELETE", token })).data.stats.cards.total, 0);
  // Panelin diğer uçları cihaz anahtarıyla açılmaz
  assert.equal((await dev("/api/device/health", { token })).status, 404);
});
