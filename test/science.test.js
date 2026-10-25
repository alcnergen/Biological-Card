"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { phenoAge, lifestyleAge, biologicalAge, stepsRR, sleepRR } = require("../server/lib/science");
const { normalizeLabValues, flag } = require("../server/lib/labs");
const { clinicalFindings } = require("../server/lib/findings");

// Yayımlanmış hesap örneği (SI birimleri, 40 yaş → PhenoAge ≈ 30,9)
const LEVINE_EXAMPLE = { albumin: 47, creatinine: 71, glucose: 5.5, crp: 1.0, lymphocytePct: 33, mcv: 90, rdw: 13, alp: 50, wbc: 5.0 };

test("PhenoAge yayımlanmış örnekle aynı sonucu verir", () => {
  const r = phenoAge(LEVINE_EXAMPLE, 40);
  assert.ok(Math.abs(r.value - 30.9) < 0.2, `PhenoAge ${r.value}`);
  assert.deepEqual(r.missing, []);
  assert.ok(r.mortality10y > 0 && r.mortality10y < 5);
});

test("PhenoAge eksik değerleri bildirir, kötüleşen değerler yaşı büyütür", () => {
  assert.deepEqual(phenoAge({ albumin: 40 }, 40).missing.length, 8);
  const base = phenoAge(LEVINE_EXAMPLE, 45).value;
  assert.ok(phenoAge({ ...LEVINE_EXAMPLE, glucose: 8, crp: 12, rdw: 15 }, 45).value > base + 3);
  assert.ok(phenoAge({ ...LEVINE_EXAMPLE, albumin: 48 }, 45).value < base);
});

test("Yaşam tarzı yaşı yayımlanmış risk oranlarını yıla çevirir", () => {
  // Zhang 2016: 80 bpm → RR 1,09² → ln(1,1881)/0,090165 ≈ 1,9 yıl
  const r = lifestyleAge({ rhr: 80 }, 40, "m");
  assert.equal(r.factors[0].years, 1.9);
  assert.equal(stepsRR(7842, 40).toFixed(2), "1.00");
  assert.ok(stepsRR(3000, 40) > 1.5);
  assert.equal(sleepRR(7.5), 1);
  // Fit kişi takvim yaşından genç, hareketsiz ve hipertansif kişi yaşlı çıkar
  const fit = lifestyleAge({ vo2: 52, rhr: 52, steps: 11000, sleepH: 7.5, sbp: 115 }, 40, "m").value;
  const unfit = lifestyleAge({ vo2: 28, rhr: 82, steps: 3000, sleepH: 5.5, sbp: 150 }, 40, "m").value;
  assert.ok(fit < 40 && unfit > 45, `${fit} / ${unfit}`);
  assert.ok(unfit <= 52, "toplam etki ±12 yılla sınırlı");
});

test("Biyolojik yaş: tam kan paneli varsa PhenoAge, yoksa saat verisi", () => {
  const watch = biologicalAge({ age: 40, sex: "f", metrics: { rhr: 58, steps: 9000 }, labs: null });
  assert.equal(watch.method, "lifestyle");
  const blood = biologicalAge({ age: 40, sex: "f", metrics: { rhr: 58 }, labs: LEVINE_EXAMPLE, labsDate: "2026-09-01" });
  assert.equal(blood.method, "phenoage");
  assert.equal(blood.phenoAge.date, "2026-09-01");
  assert.ok(blood.lifestyle, "saat tahmini de yanında gösterilir");
});

test("Kan değerleri birim dönüşümü ve hatalı birim yakalama", () => {
  const v = normalizeLabValues({ glucose: { value: "99", unit: "mg/dL" }, albumin: { value: "4,2", unit: "g/dL" }, hba1c: { value: 48, unit: "mmol/mol" } });
  assert.ok(Math.abs(v.glucose - 5.495) < 0.01);
  assert.equal(v.albumin, 42);
  assert.ok(Math.abs(v.hba1c - 6.54) < 0.05);
  assert.throws(() => normalizeLabValues({ glucose: { value: 99, unit: "mmol/L" } }), /olağandışı/);
  assert.throws(() => normalizeLabValues({}), /En az bir/);
  assert.equal(flag("ldl", 160), "high");
  assert.equal(flag("hdl", 35), "low");
});

test("Klinik bulgular: bradikardi, hipertansiyon, AF bildirimi ve prediyabet kılavuz eşikleriyle", () => {
  const f = clinicalFindings({
    age: 45, sex: "m",
    rhrAvg: 44, rhrMin: 41, bp: { sbp: 142, dbp: 91, n: 12 }, spo2Avg: 97, sleepH: 7.2, steps: 8000, vo2: 40,
    events: { afib: 2, lowHr: 3 },
    labs: { hba1c: { value: 6.0 }, glucose: { value: 5.9 } },
  });
  const ids = f.map((x) => x.id);
  for (const id of ["afib", "bradycardia", "hypertension", "prediabetes"]) assert.ok(ids.includes(id), `${id} bekleniyordu: ${ids}`);
  assert.equal(f[0].id, "afib", "en ciddi bulgu önce gelir");
  for (const x of f) assert.ok(x.source && x.actions.length, `${x.id} kaynak ve öneri içermeli`);
  const crisis = clinicalFindings({ age: 50, sex: "f", bp: { sbp: 185, dbp: 122, n: 3 }, events: {}, labs: {} });
  assert.equal(crisis[0].id, "bp-crisis");
  assert.equal(crisis[0].severity, "urgent");
});
