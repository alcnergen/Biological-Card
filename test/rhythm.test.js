"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { rhythmReport, newSymptom, cleanSettings, settingsOf, asleepHours } = require("../server/lib/rhythm");
const { createIngestor } = require("../server/lib/ingest");
const { setup } = require("./helpers");

const NOW = new Date("2026-10-26T12:00:00+03:00");
const TZ = "Europe/Istanbul";

// 60 günlük sentetik veri; uyku 23:00-07:00, gündüz saatlik en düşük nabız `awake`
function makeDs({ rhr = 47, awake = 55, asleep = 42, lowDays = [], lowHour = 14, lowValue = 36, events = {}, labs = [], spo2Min = 94 } = {}) {
  const days = [];
  for (let i = 59; i >= 0; i--) {
    const date = new Date(Date.UTC(2026, 9, 26) - i * 86400000).toISOString().slice(0, 10);
    const hrLows = Array.from({ length: 24 }, (_, h) => [h, h < 7 || h >= 23 ? asleep : awake]);
    const hours = Array.from({ length: 24 }, (_, h) => ({ h, hr: h < 7 || h >= 23 ? asleep + 4 : awake + 15 }));
    if (lowDays.includes(i)) { hrLows[lowHour][1] = lowValue; hours[lowHour].hr = lowValue + 2; }
    days.push({ date, rhr, hrMin: asleep, spo2Min, sleep: { total: 450, wake: 420, bed: -60 }, hrLows, hours, events: events[i] || null });
  }
  return { days, labs };
}
const symptom = (type, iso) => ({ ...newSymptom({ type, at: iso }, NOW) });

test("Uyku saatleri uyanış ve ertesi günün yatışından çıkar", () => {
  const s = asleepHours({ sleep: { wake: 420 } }, { sleep: { bed: -60 } });
  assert.ok(s.has(0) && s.has(6) && s.has(23));
  assert.ok(!s.has(7) && !s.has(14) && !s.has(22));
  // Pencere yoksa 23:00-07:00
  const d = asleepHours(null, null);
  assert.ok(d.has(3) && !d.has(12));
});

test("Belirtisiz düşük dinlenik nabız: yalnızca izle", () => {
  const r = rhythmReport(makeDs(), {}, { now: NOW, tz: TZ });
  assert.equal(r.level, "watch");
  assert.deepEqual(r.alerts.map((a) => a.id), ["asymptomatic"]);
  assert.equal(r.summary.rhr30, 47);
  assert.equal(r.summary.awakeMin14, 55);
  assert.equal(r.summary.sleepMin14, 42);
});

test("Belirti düşük nabızla aynı saatteyse hekime danış", () => {
  // 2 gün önce 14:00-15:00 arası en düşük nabız 36
  const ds = makeDs({ lowDays: [2] });
  const store = { symptoms: [symptom("dizziness", "2026-10-24T14:25:00+03:00"), symptom("fatigue", "2026-10-20T10:00:00+03:00")] };
  const r = rhythmReport(ds, store, { now: NOW, tz: TZ });
  const s = r.symptoms.find((x) => x.type === "dizziness");
  assert.equal(s.hr.min, 36);
  assert.equal(s.match, "low");
  assert.equal(r.symptoms.find((x) => x.type === "fatigue").match, "normal");
  assert.equal(r.level, "consult");
  assert.ok(r.alerts.some((a) => a.id === "symptom-low"));
  // Sürekli düşük saat (saat ortalaması < 40) de ayrıca uyarılır
  assert.ok(r.alerts.some((a) => a.id === "awake-low"));
});

test("Yakın zamandaki bayılma ve göğüs ağrısı acil; eski bayılma değil", () => {
  const recent = rhythmReport(makeDs(), { symptoms: [symptom("syncope", "2026-10-25T09:00:00+03:00")] }, { now: NOW, tz: TZ });
  assert.equal(recent.level, "urgent");
  assert.equal(recent.alerts[0].id, "urgent-syncope");
  const chest = rhythmReport(makeDs(), { symptoms: [symptom("chestPain", "2026-10-26T11:00:00+03:00")] }, { now: NOW, tz: TZ });
  assert.equal(chest.level, "urgent");
  // Aynı haftada birden çok bayılma tek uyarıda sayılır
  const many = rhythmReport(makeDs(), { symptoms: ["2026-10-25T09:00:00+03:00", "2026-10-23T09:00:00+03:00", "2026-10-21T09:00:00+03:00"].map((at) => symptom("syncope", at)) }, { now: NOW, tz: TZ });
  assert.equal(many.alerts.filter((a) => a.id === "urgent-syncope").length, 1);
  assert.match(many.alerts[0].detail, /3 kez/);
  const old = rhythmReport(makeDs(), { symptoms: [symptom("syncope", "2026-09-20T09:00:00+03:00")] }, { now: NOW, tz: TZ });
  assert.notEqual(old.level, "urgent");
});

test("Düzensiz ritim + bradikardi, yüksek TSH ve ilaçlar nedenlere eklenir", () => {
  const ds = makeDs({ events: { 10: { afib: 1 }, 5: { lowHr: 1 } }, labs: [{ date: "2026-10-01", values: { tsh: 6.2, potassium: 4.2 } }], spo2Min: 87 });
  const r = rhythmReport(ds, { settings: { meds: ["betaBlocker"] } }, { now: NOW, tz: TZ });
  assert.ok(r.alerts.some((a) => a.id === "tachy-brady"));
  const ids = r.causes.map((c) => c.id);
  assert.ok(ids.includes("med-betaBlocker"));
  assert.ok(ids.includes("tsh"));
  assert.ok(ids.includes("apnea"));
  assert.ok(!ids.includes("potassium"));
  assert.ok(r.alerts.some((a) => a.id === "reversible"));
});

test("Hekimin belirlediği sınır kullanılır; ayarlar doğrulanır", () => {
  const ds = makeDs({ awake: 44 });
  assert.equal(rhythmReport(ds, {}, { now: NOW, tz: TZ }).alerts.some((a) => a.id === "awake-dips"), false);
  const r = rhythmReport(ds, { settings: { awakeLow: 45 } }, { now: NOW, tz: TZ });
  assert.equal(r.threshold, 45);
  assert.ok(r.alerts.some((a) => a.id === "awake-dips"));
  assert.throws(() => cleanSettings({ awakeLow: 80 }, settingsOf({})), /25 ile 60/);
  assert.deepEqual(cleanSettings({ meds: ["betaBlocker", "uydurma"] }, settingsOf({})).meds, ["betaBlocker"]);
  assert.throws(() => newSymptom({ type: "x" }, NOW), /Bir belirti seç/);
  assert.throws(() => newSymptom({ type: "dizziness", at: "2026-10-27T12:00:00Z" }, NOW), /gelecekte/);
});

test("İngilizce rapor", () => {
  const r = rhythmReport(makeDs(), { symptoms: [symptom("syncope", "2026-10-25T09:00:00+03:00")] }, { now: NOW, tz: TZ, lang: "en" });
  assert.equal(r.status, "Urgent");
  assert.equal(r.alerts[0].title, "Recent fainting");
  assert.match(r.alerts[0].action, /local emergency number/);
  assert.equal(r.symptoms[0].label, "Fainting");
});

test("Saatlik en düşük nabız 7 günle sınırlı kalmadan saklanır", () => {
  const ing = createIngestor();
  ing.write(Buffer.from(JSON.stringify({ days: [
    { date: "2026-08-01", resting_hr: 46, hours: [{ h: 9, hr: 60, hrMin: 41 }, { h: 3, hr: 44 }] },
    { date: "2026-10-26", resting_hr: 46, hours: [{ h: 9, hr: 58 }] },
  ] })));
  const { collector } = { collector: ing.collector, ...ing.end() };
  const ds = collector.finalize("Test");
  const old = ds.days.find((d) => d.date === "2026-08-01");
  assert.equal(old.hours, undefined); // saatlik ayrıntı yalnızca son 7 gün
  assert.deepEqual(old.hrLows, [[3, 44], [9, 41]]);
});

test("API: belirti kaydı, ayarlar, rapor ve cihaz ucu", async (t) => {
  const { call } = await setup(t);
  await call("/api/login", { method: "POST", json: { email: "demo@biyokart.app", password: "biyokart123" } });
  let r = await call("/api/rhythm");
  assert.equal(r.status, 200);
  assert.ok(r.data.series.length > 0);
  assert.equal(r.data.catalog.symptoms.length, 9);

  r = await call("/api/rhythm/symptoms", { method: "POST", json: { type: "uydurma" } });
  assert.equal(r.status, 400);
  r = await call("/api/rhythm/symptoms", { method: "POST", json: { type: "dizziness", note: "deneme", ecg: true } });
  assert.equal(r.status, 201);
  assert.equal(r.data.symptom.label, "Baş dönmesi");
  const id = r.data.symptom.id;

  r = await call("/api/rhythm/settings", { method: "PUT", json: { awakeLow: 20 } });
  assert.equal(r.status, 400);
  r = await call("/api/rhythm/settings", { method: "PUT", json: { awakeLow: 45, meds: ["digoxin"], doctorSet: true } });
  assert.equal(r.status, 200);
  assert.equal(r.data.threshold, 45);
  assert.ok(r.data.causes.some((c) => c.id === "med-digoxin"));

  // Özet ekranı ritim kartını taşır (modül kullanıldığı için)
  r = await call("/api/summary");
  assert.equal(r.data.rhythm.threshold, 45);
  assert.equal(r.data.rhythm.symptoms90, 1);

  r = await call("/api/rhythm/report");
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /text\/html/);
  assert.match(r.data, /Ritim takibi raporu/);
  assert.match(r.data, /deneme/);
  r = await call("/api/rhythm/report", { headers: { "X-Biyokart-Lang": "en" } });
  assert.match(r.data, /Rhythm tracking report/);

  r = await call(`/api/rhythm/symptoms/${id}`, { method: "DELETE" });
  assert.equal(r.status, 200);
  assert.equal(r.data.symptoms.length, 0);
  r = await call(`/api/rhythm/symptoms/${id}`, { method: "DELETE" });
  assert.equal(r.status, 404);

  // Telefon uygulaması aynı uçları cihaz anahtarıyla kullanır
  const reg = await call("/api/device/register", { method: "POST", json: { platform: "ios" } });
  const auth = { Authorization: `Bearer ${reg.data.token}` };
  r = await call("/api/device/rhythm/symptoms", { method: "POST", json: { type: "presyncope" }, headers: auth });
  assert.equal(r.status, 201);
  assert.equal(r.data.symptom.match, "nodata");
});
