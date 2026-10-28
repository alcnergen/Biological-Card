"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { bpReport, newReading, newOrthostatic, classifyHome, orthostaticResult } = require("../server/lib/bp");
const { createIngestor } = require("../server/lib/ingest");
const { setup } = require("./helpers");

const NOW = new Date("2026-10-26T20:30:00+03:00");
const TZ = "Europe/Istanbul";
const day = (n) => new Date(Date.UTC(2026, 9, 26) - n * 86400000).toISOString().slice(0, 10);

// Programın 7 günü boyunca sabah 07:30 ve akşam 21:00 ikişer ölçüm (cihazdan)
function programDays({ sys = 138, dia = 86, firstDaySys = 170 } = {}) {
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const s = i === 6 ? firstDaySys : sys;
    days.push({ date: day(i), bpReadings: [[450, s, dia, 70], [452, s - 2, dia - 1, 68], [1260, s, dia, 72], [1262, s - 2, dia, 71]] });
  }
  return days;
}

test("Ev ölçümü sınıfları (ESC 2024)", () => {
  assert.equal(classifyHome(136, 80), "hypertension");
  assert.equal(classifyHome(128, 86), "hypertension");
  assert.equal(classifyHome(125, 78), "elevated");
  assert.equal(classifyHome(118, 72), "elevated");
  assert.equal(classifyHome(112, 68), "normal");
  assert.equal(classifyHome(86, 55), "low");
});

test("7 günlük program: ilk gün atılır, ortalama ve sınıf hesaplanır", () => {
  const store = { program: { id: "p", startDate: day(6) } };
  const r = bpReport({ days: programDays() }, store, { now: NOW, tz: TZ });
  const p = r.program;
  assert.equal(p.day, 7);
  assert.equal(p.complete, false);
  assert.equal(p.grid[0].morning, 2);
  assert.equal(p.grid[0].evening, 2);
  // İlk günün 170'leri sayılmaz
  assert.equal(p.result.sys, 137);
  assert.equal(p.result.n, 24);
  assert.equal(p.result.days, 6);
  assert.equal(p.result.class, "hypertension");
  assert.ok(r.alerts.some((a) => a.id === "program-high" && a.level === "consult"));
  // Ertesi gün program tamamlanmış sayılır
  const next = bpReport({ days: programDays() }, store, { now: new Date("2026-10-27T09:00:00+03:00"), tz: TZ });
  assert.equal(next.program.complete, true);
  assert.equal(next.program.result.final, true);
});

test("Az ölçümle sonuç verilmez", () => {
  const days = programDays().slice(0, 3);
  const r = bpReport({ days }, { program: { id: "p", startDate: day(6) } }, { now: NOW, tz: TZ });
  assert.equal(r.program.result, null);
});

test("Çok yüksek ölçüm acil; Apple bildirimi ölçüme çağırır", () => {
  const crisis = bpReport({ days: [{ date: day(1), bpReadings: [[600, 186, 104, 90]] }] }, {}, { now: NOW, tz: TZ });
  assert.equal(crisis.level, "urgent");
  assert.equal(crisis.alerts[0].id, "crisis");
  const watch = bpReport({ days: [{ date: day(10), events: { htn: 1 } }] }, {}, { now: NOW, tz: TZ, age: 52 });
  assert.equal(watch.level, "consult");
  assert.ok(watch.alerts.some((a) => a.id === "watch-htn"));
  assert.ok(watch.screening.reasons.some((x) => /örüntüsü/.test(x)));
});

test("Ortostatik test: yatarken yüksekse 30 mmHg sınırı; nabız artışı ayrı uyarı", () => {
  const t = newOrthostatic({ lying: { sys: 128, dia: 80, pulse: 60 }, stand1: { sys: 104, dia: 76, pulse: 72 }, stand3: { sys: 110, dia: 78 } }, NOW);
  assert.deepEqual([orthostaticResult(t).sysDrop, orthostaticResult(t).positive], [24, true]);
  const hi = newOrthostatic({ lying: { sys: 165, dia: 90 }, stand1: { sys: 140, dia: 86 } }, NOW);
  assert.equal(orthostaticResult(hi).positive, false);
  const pots = newOrthostatic({ lying: { sys: 118, dia: 76, pulse: 62 }, stand1: { sys: 116, dia: 78, pulse: 96 } }, NOW);
  const r = bpReport({ days: [] }, { ortho: [pots] }, { now: NOW, tz: TZ });
  assert.ok(r.alerts.some((a) => a.id === "orthostatic-hr"));
  const pos = bpReport({ days: [] }, { ortho: [t] }, { now: NOW, tz: TZ });
  assert.equal(pos.level, "consult");
  assert.throws(() => newOrthostatic({ lying: { sys: 120, dia: 80 } }, NOW), /ölçümünü gir/);
});

test("Düşük tansiyon + baş dönmesi kaydı hekime danış; ölçüm yoksa gerekçeler", () => {
  const r = bpReport({ days: [{ date: day(2), bpReadings: [[500, 86, 55, 58]] }] }, {}, {
    now: NOW, tz: TZ, symptoms: [{ type: "dizziness", at: "2026-10-24T08:00:00+03:00" }],
  });
  assert.ok(r.alerts.some((a) => a.id === "low-symptoms"));
  const none = bpReport({ days: Array.from({ length: 20 }, (_, i) => ({ date: day(i), steps: 3000, spo2Min: i < 4 ? 87 : 94 })) }, {}, { now: NOW, tz: TZ, age: 48 });
  assert.equal(none.screening.due, true);
  assert.equal(none.screening.reasons.length, 3);
  assert.equal(none.alerts[0].id, "screening");
  assert.equal(none.alerts[0].level, "watch");
});

test("Elle ölçüm doğrulanır; aynı dakikadaki kopya tek sayılır", () => {
  assert.throws(() => newReading({ sys: 80, dia: 90 }, NOW), /düşük olmalı/);
  assert.throws(() => newReading({ sys: 400, dia: 90 }, NOW), /50 ile 300/);
  const m = newReading({ sys: 132, dia: 84, pulse: 66, at: "2026-10-25T07:30:00+03:00" }, NOW);
  const r = bpReport({ days: [{ date: day(1), bpReadings: [[450, 132, 84, 66]] }] }, { readings: [m] }, { now: NOW, tz: TZ });
  assert.equal(r.readings.length, 1);
  assert.equal(r.readings[0].session, "morning");
});

test("İngest: Apple export ve telefon ölçümleri tek tek saklanır, tansiyon bildirimi olay sayılır", () => {
  const ing = createIngestor();
  ing.write(Buffer.from(`<?xml version="1.0"?><HealthData>
<Record type="HKQuantityTypeIdentifierBloodPressureSystolic" sourceName="Omron" unit="mmHg" startDate="2026-10-20 07:31:00 +0300" endDate="2026-10-20 07:31:00 +0300" value="131"/>
<Record type="HKQuantityTypeIdentifierBloodPressureDiastolic" sourceName="Omron" unit="mmHg" startDate="2026-10-20 07:31:00 +0300" endDate="2026-10-20 07:31:00 +0300" value="83"/>
<Record type="HKCategoryTypeIdentifierHypertensionEvent" sourceName="Apple Watch" startDate="2026-10-21 09:00:00 +0300" endDate="2026-10-21 09:00:00 +0300" value="HKCategoryValueNotApplicable"/>
</HealthData>`));
  ing.end();
  const xml = ing.collector.finalize("Test");
  assert.deepEqual(xml.days.find((d) => d.date === "2026-10-20").bpReadings, [[451, 131, 83, null]]);
  assert.equal(xml.days.find((d) => d.date === "2026-10-21").events.htn, 1);

  const j = createIngestor();
  j.write(Buffer.from(JSON.stringify({ days: [{ date: "2026-10-22", bp_readings: [{ time: "21:05", sys: 128, dia: 80, pulse: 64 }, { time: "07:10", sys: 135, dia: 85 }] }] })));
  j.end();
  const ds = j.collector.finalize("Test");
  const d = ds.days[0];
  assert.deepEqual(d.bpReadings, [[430, 135, 85, null], [1265, 128, 80, 64]]);
  assert.equal(Math.round(d.sbp), 132);
});

test("API: ölçüm, program, ortostatik test, rapor ve cihaz ucu", async (t) => {
  const { call } = await setup(t);
  await call("/api/login", { method: "POST", json: { email: "yeni@ornek.com", password: "x123456" } });
  let r = await call("/api/bp");
  assert.equal(r.status, 200);
  assert.equal(r.data.program, null);

  r = await call("/api/bp/readings", { method: "POST", json: { sys: 80, dia: 95 } });
  assert.equal(r.status, 400);
  r = await call("/api/bp/readings", { method: "POST", json: { sys: 142, dia: 88, pulse: 70 } });
  assert.equal(r.status, 201);
  const id = r.data.reading.id;
  assert.equal(r.data.report.last.sys, 142);

  r = await call("/api/bp/program", { method: "POST" });
  assert.equal(r.status, 201);
  assert.equal(r.data.program.day, 1);
  assert.equal(r.data.program.grid.length, 7);

  r = await call("/api/summary");
  // Sağlık verisi olmayan hesapta özet boş döner; tansiyon ekranı yine de çalışır
  assert.equal(r.status, 200);

  r = await call("/api/bp/orthostatic", { method: "POST", json: { lying: { sys: 130, dia: 82, pulse: 60 }, stand1: { sys: 104, dia: 70, pulse: 74 } } });
  assert.equal(r.status, 201);
  assert.equal(r.data.test.result.positive, true);
  assert.ok(r.data.report.alerts.some((a) => a.id === "orthostatic"));

  r = await call("/api/bp/report");
  assert.match(r.headers.get("content-type"), /text\/html/);
  assert.match(r.data, /Tansiyon raporu/);
  assert.match(r.data, /142\/88/);

  r = await call(`/api/bp/readings/${id}`, { method: "DELETE" });
  assert.equal(r.status, 200);
  r = await call("/api/bp/program", { method: "DELETE" });
  assert.equal(r.status, 200);
  assert.equal(r.data.program, null);
  r = await call("/api/bp/program", { method: "DELETE" });
  assert.equal(r.status, 404);

  const reg = await call("/api/device/register", { method: "POST", json: { platform: "android" } });
  r = await call("/api/device/bp/readings", { method: "POST", json: { sys: 118, dia: 76 }, headers: { Authorization: `Bearer ${reg.data.token}` } });
  assert.equal(r.status, 201);
  r = await call("/api/bp/readings", { method: "POST", json: { sys: 118, dia: 76 }, headers: { "X-Biyokart-Lang": "en" } });
  assert.equal(r.status, 201);
  r = await call("/api/bp/readings", { method: "POST", json: { sys: 18, dia: 76 }, headers: { "X-Biyokart-Lang": "en" } });
  assert.match(r.data.error, /Systolic pressure must be between/);
});
