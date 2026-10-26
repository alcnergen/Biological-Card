"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { energyBank, hourEffect } = require("../server/lib/energy");
const { setup } = require("./helpers");
const { DEMO } = require("../server/server");

// 20 günlük sentetik veri: her gün aynı, son gün parametreli
function makeDays({ lastSleep = {}, lastHours, lastDay = {} } = {}) {
  const days = [];
  for (let i = 19; i >= 0; i--) {
    const date = new Date(Date.UTC(2026, 9, 26) - i * 86400000).toISOString().slice(0, 10);
    days.push({
      date, rhr: 58, hrv: 60, hr: 72, steps: 8000, energy: 450,
      sleep: { total: 450, deep: 80, rem: 100, core: 270, awake: 15, staged: true, wake: 420, bed: -60 },
      hours: Array.from({ length: 24 }, (_, h) => ({ h, hr: h < 7 ? 52 : 74, steps: h >= 7 && h < 22 ? 500 : 0, energy: h >= 7 && h < 22 ? 30 : 0 })),
    });
  }
  const last = days[days.length - 1];
  Object.assign(last.sleep, lastSleep);
  Object.assign(last, lastDay);
  if (lastHours) last.hours = lastHours;
  return days;
}
const at = (hhmm) => new Date(`2026-10-26T${hhmm}:00+03:00`);

test("Enerji bankası: iyi uyku dolu başlatır, kötü uyku düşük", () => {
  const good = energyBank(makeDays({ lastDay: { hrv: 75, rhr: 54 } }), { now: at("07:30") });
  const bad = energyBank(makeDays({ lastSleep: { total: 300, deep: 20, rem: 30, awake: 70 }, lastDay: { hrv: 42, rhr: 66 } }), { now: at("07:30") });
  assert.equal(good.isToday, true);
  assert.ok(good.start >= 85, `iyi uyku başlangıcı ${good.start}`);
  assert.ok(bad.start < good.start - 20, `kötü uyku ${bad.start} / iyi ${good.start}`);
  assert.ok(good.sleepQuality.score > bad.sleepQuality.score);
  assert.equal(good.wakeAt, "07:00");
});

test("Gün içinde harcanır: hareket ve hareketsizken yüksek nabız (stres) düşürür, akşama tahmin verir", () => {
  const calm = energyBank(makeDays(), { now: at("15:00") });
  const stressHours = makeDays().at(-1).hours.map((h) => (h.h >= 9 && h.h < 15 ? { ...h, hr: 98, steps: 80, energy: 5 } : h));
  const stressed = energyBank(makeDays({ lastHours: stressHours }), { now: at("15:00") });
  assert.ok(calm.level < calm.start, "gün içinde harcanır");
  assert.ok(stressed.drain.stress > calm.drain.stress + 10, `stres ${stressed.drain.stress}`);
  assert.equal(calm.until, "15:00");
  assert.ok(calm.forecast != null && calm.forecast < calm.level, "akşam tahmini mevcut düzeyden düşük");
  assert.ok(calm.timeline.length >= 8 && calm.timeline.every((p) => p.level >= 0 && p.level <= 100));
  // Antrenman saati, aynı süre oturmaktan çok daha fazla harcar
  const workout = hourEffect({ hr: 145, steps: 6000, energy: 600 }, 58, 1);
  const sitting = hourEffect({ hr: 70, steps: 50, energy: 10 }, 58, 1);
  assert.ok(workout.activity > sitting.activity * 10);
  assert.equal(sitting.rest, 0);
  assert.ok(hourEffect({ hr: 60, steps: 20, energy: 5 }, 58, 1).rest > 0, "sakin saat geri doldurur");
});

test("Saatlik veri yoksa günlük toplamlardan yaklaşık hesaplar; uyku yoksa hesaplamaz", () => {
  const days = makeDays().map(({ hours, ...d }) => d);
  const e = energyBank(days, { now: at("18:00") });
  assert.equal(e.mode, "daily");
  assert.ok(e.level < e.start);
  assert.equal(energyBank(days.map(({ sleep, ...d }) => d), { now: at("18:00") }), null);
  assert.equal(e.history.length, 15);
});

test("Özet ve saat görünümü enerji bankasını içerir; demo hesabı bugünü gösterir", async (t) => {
  const { call } = await setup(t);
  await call("/api/login", { method: "POST", json: { email: DEMO.email, password: DEMO.password } });
  const s = (await call("/api/summary")).data;
  assert.ok(s.energy, "özet enerji içerir");
  assert.equal(s.energy.isToday, true, "demo verisi bugüne kaydırılır");
  assert.equal(s.energy.mode, "hourly");
  assert.ok(s.energy.level >= 0 && s.energy.level <= 100);
  const g = (await call("/api/glance")).data;
  assert.equal(g.energy.level, s.energy.level);
});

test("Telefon uygulaması saatlik veriyi ve uyku penceresini gönderir; enerji eğrisi saatlik hesaplanır", async (t) => {
  const { call } = await setup(t);
  const reg = await call("/api/device/register", { method: "POST", json: { platform: "ios", deviceName: "iPhone" } });
  const token = reg.data.token;
  const days = [];
  for (let i = 9; i >= 0; i--) {
    const date = new Date(Date.now() + 3 * 3600000 - i * 86400000).toISOString().slice(0, 10);
    days.push({
      date, resting_hr: 57, hrv: 62, sleep_min: 450, deep_min: 85, rem_min: 100, awake_min: 12, wake: "06:50", bed: "23:20",
      hours: Array.from({ length: 24 }, (_, h) => ({ h, hr: h < 7 ? 52 : 75, steps: h >= 7 && h < 22 ? 600 : 0, energy: h >= 7 && h < 22 ? 28 : 0 })),
    });
  }
  const r = await call("/api/ingest", { method: "POST", json: { source: "Apple Watch", days }, headers: { Authorization: `Bearer ${token}` } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const s = (await call("/api/device/summary", { headers: { Authorization: `Bearer ${token}` } })).data;
  assert.equal(s.energy.mode, "hourly");
  assert.equal(s.energy.wakeAt, "06:50");
  assert.equal(s.energy.isToday, true);
});
