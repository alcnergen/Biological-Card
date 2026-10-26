"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { setup } = require("./helpers");
const { DEMO } = require("../server/server");
const { t, fromAcceptLanguage, localParts, EN } = require("../server/lib/i18n");
const { clinicalFindings } = require("../server/lib/findings");
const { GLOSSARY_EN, GLOSSARY_KEYS } = require("../server/lib/glossary");
const { labCatalog } = require("../server/lib/labs");

const EN_HEADERS = { "Accept-Language": "en-US,en;q=0.9" };
const TURKISH_CHARS = /[çğışöüÇĞİŞÖÜ]/;

test("Dil seçimi ve çeviri yardımcıları", () => {
  assert.equal(fromAcceptLanguage("de-DE,en;q=0.8"), "en");
  assert.equal(fromAcceptLanguage("tr-TR,tr;q=0.9"), "tr");
  assert.equal(fromAcceptLanguage("de-DE"), null);
  assert.equal(t("en", "{label} {lo} ile {hi} arasında olmalı.", { label: "Dinlenik nabız", lo: 30, hi: 120 }), "Resting heart rate must be between 30 and 120.");
  assert.equal(t("tr", "Kart bulunamadı."), "Kart bulunamadı.");
  // Saat dilimi: aynı an İstanbul'da ve Los Angeles'ta farklı gün
  const at = new Date("2026-10-26T02:30:00Z");
  assert.deepEqual(localParts(at, "Europe/Istanbul"), { date: "2026-10-26", minutes: 330 });
  assert.equal(localParts(at, "America/Los_Angeles").date, "2026-10-25");
  // Çeviri kataloğundaki her İngilizce metin aynı yer tutucuları taşır
  for (const [tr, en] of Object.entries(EN)) {
    const ph = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
    assert.equal(ph(en), ph(tr), `yer tutucu uyuşmazlığı: ${tr}`);
  }
});

test("İçerik modüllerinin İngilizcesi eksiksiz ve Türkçe karakter içermiyor", () => {
  for (const k of GLOSSARY_KEYS) {
    for (const f of ["title", "short", "body", "measured", "read"]) {
      assert.ok(GLOSSARY_EN[k][f], `${k}.${f}`);
      assert.ok(!TURKISH_CHARS.test(GLOSSARY_EN[k][f]), `${k}.${f} Türkçe karakter içeriyor`);
    }
  }
  for (const m of labCatalog("en")) assert.ok(!TURKISH_CHARS.test(`${m.label} ${m.group}`), m.key);
  const f = clinicalFindings({
    age: 50, sex: "f", rhrAvg: 44, rhrMin: 38, events: { afib: 1, lowHr: 2 }, bp: { sbp: 150, dbp: 95, n: 2 }, spo2Avg: 92, spo2LowNights: 4,
    respAvg: 22, sleepH: 5.5, vo2: 24, steps: 3000, hrvChangePct: -30,
    labs: { glucose: { value: 7.5 }, ldl: { value: 200 }, crp: { value: 12 }, hemoglobin: { value: 10 }, ferritin: { value: 8 }, vitaminD: { value: 12 }, tsh: { value: 6 } },
  }, "en");
  assert.ok(f.length >= 14);
  for (const x of f) {
    const text = [x.area, x.title, x.detail, x.meaning, x.source, ...x.actions].join(" ");
    assert.ok(!TURKISH_CHARS.test(text), `${x.id}: ${text.match(/.{0,20}[çğışöüÇĞİŞÖÜ].{0,20}/)}`);
  }
});

test("İngilizce tarayıcıyla: hata mesajları, özet, bulgular, sözlük, katalog, kart ve enerji İngilizce", async (t) => {
  const { call } = await setup(t);
  const bad = await call("/api/login", { method: "POST", json: { email: DEMO.email, password: "yanlis" }, headers: EN_HEADERS });
  assert.equal(bad.data.error, "The password doesn't match the one registered for this email.");
  await call("/api/login", { method: "POST", json: { email: DEMO.email, password: DEMO.password }, headers: EN_HEADERS });

  const s = (await call("/api/summary", { headers: EN_HEADERS })).data;
  assert.equal(s.bioAge.methodLabel, "Blood biological age (PhenoAge)");
  assert.ok(s.bioAge.factors.every((f) => !TURKISH_CHARS.test(f.label + f.detail + f.source)), "etkenler İngilizce");
  assert.ok(s.findings.every((f) => !TURKISH_CHARS.test(f.title + f.detail)), "bulgular İngilizce");
  assert.ok(s.insights.every((x) => !TURKISH_CHARS.test(x)), s.insights.join(" | "));
  assert.ok(["Full", "Good", "Low", "Drained"].includes(s.energy.status.label));
  assert.ok(!TURKISH_CHARS.test(s.energy.advice));
  assert.match(s.sources.kodama.short, /et al\./);
  assert.equal(s.profile.sexLabel, "Male");

  assert.equal((await call("/api/glossary", { headers: EN_HEADERS })).data.glossary.hrv.title, "HRV (heart rate variability)");
  const labs = (await call("/api/labs", { headers: EN_HEADERS })).data;
  assert.equal(labs.catalog.find((m) => m.key === "glucose").label, "Fasting glucose");
  const labErr = await call("/api/labs", { method: "POST", json: { date: "2026-09-01", values: { glucose: { value: 99, unit: "mmol/L" } } }, headers: EN_HEADERS });
  assert.equal(labErr.data.error, "Fasting glucose: 99 mmol/L looks unusual. Check the unit.");

  // Kart İngilizce üretilir
  const job = await call("/api/jobs?type=sleep", { method: "POST", json: { account: true }, headers: EN_HEADERS });
  let view = job.data;
  for (let i = 0; i < 100 && view.status === "running"; i++) { await new Promise((r) => setTimeout(r, 20)); view = (await call(`/api/jobs/${view.id}`, { headers: EN_HEADERS })).data; }
  assert.equal(view.status, "done");
  assert.match(view.result.svg, /Not a medical diagnosis|not a medical diagnosis/);
  assert.equal(view.result.typeLabel, "Sleep");
  assert.ok(view.stages.every((st) => !TURKISH_CHARS.test(st.label)));
});

test("Dil tercihi hesapta saklanır; uygulama başlığı ve saat dilimi uygulanır", async (t) => {
  const { call } = await setup(t);
  await call("/api/login", { method: "POST", json: { email: "dil@ornek.com", password: "x" }, headers: EN_HEADERS });
  assert.equal((await call("/api/me")).data.user.locale, "en", "yeni hesap tarayıcı dilini alır");
  const put = await call("/api/me", { method: "PUT", json: { locale: "tr", tz: "America/New_York" } });
  assert.equal(put.data.user.locale, "tr");
  assert.equal(put.data.user.tz, "America/New_York");
  // Kayıtlı tercih, tarayıcı dilinden önce gelir
  const err = await call("/api/labs/xyz", { method: "DELETE", headers: EN_HEADERS });
  assert.equal(err.data.error, "Tahlil bulunamadı.");
  // Açık uygulama başlığı tercihi günceller
  const viaHeader = await call("/api/labs/xyz", { method: "DELETE", headers: { "X-Biyokart-Lang": "en" } });
  assert.equal(viaHeader.data.error, "Lab result not found.");
  assert.equal((await call("/api/me")).data.user.locale, "en");
  assert.equal((await call("/api/me", { method: "PUT", json: { locale: "fr" } })).status, 400);
});
