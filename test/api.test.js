"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createServer, DEMO } = require("../server/server");

const SAMPLE = fs.readFileSync(path.join(__dirname, "..", "samples", "ornek-apple-health.xml"));

async function setup(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "biyokart-"));
  const server = createServer({ dataDir, pace: 0 });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(() => { server.close(); server.store.flush(); fs.rmSync(dataDir, { recursive: true, force: true }); });
  let cookie = "";
  const call = async (p, { method = "GET", json, body, headers = {} } = {}) => {
    const res = await fetch(base + p, {
      method,
      redirect: "manual",
      headers: { "X-Biyokart": "1", ...(json ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: json ? JSON.stringify(json) : body,
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const type = res.headers.get("content-type") || "";
    return { status: res.status, headers: res.headers, data: type.includes("json") ? await res.json() : await res.text() };
  };
  return { call, base };
}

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
