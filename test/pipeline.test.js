"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createIngestor, ingestManual, UserError } = require("../server/lib/ingest");
const { analyze } = require("../server/lib/analyze");
const { render } = require("../server/lib/render");

const SAMPLE = path.join(__dirname, "..", "samples", "ornek-apple-health.xml");

function ingest(text, chunk = 97) {
  const ing = createIngestor();
  const buf = Buffer.from(text);
  for (let i = 0; i < buf.length; i += chunk) ing.write(buf.subarray(i, i + chunk));
  const info = ing.end();
  return { ...info, ds: ing.collector.finalize("test") };
}

test("Apple export.xml küçük parçalar halinde gelse de doğru okunur", () => {
  const whole = ingest(fs.readFileSync(SAMPLE, "utf8"), 1 << 20);
  const chunked = ingest(fs.readFileSync(SAMPLE, "utf8"), 61);
  assert.equal(whole.format, "apple-xml");
  assert.equal(chunked.ds.records, whole.ds.records);
  assert.deepEqual(chunked.ds.days, whole.ds.days);
  assert.equal(whole.ds.sourceName, "Apple Watch");
  assert.deepEqual(whole.ds.profile, { birthDate: "1990-03-12", sex: "m" });
});

test("Saat ve telefon adımları çift sayılmaz, uyku evreleri toplanır", () => {
  const xml = `<HealthData>
<Record type="HKQuantityTypeIdentifierStepCount" sourceName="Apple Watch" startDate="2026-10-01 10:00:00 +0300" value="5000"/>
<Record type="HKQuantityTypeIdentifierStepCount" sourceName="iPhone" startDate="2026-10-01 10:00:00 +0300" value="4000"/>
<Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Apple Watch" startDate="2026-10-01 01:00:00 +0300" endDate="2026-10-01 02:00:00 +0300" value="HKCategoryValueSleepAnalysisAsleepDeep"/>
<Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Apple Watch" startDate="2026-10-01 02:00:00 +0300" endDate="2026-10-01 06:30:00 +0300" value="HKCategoryValueSleepAnalysisAsleepCore"/>
</HealthData>`;
  const { ds } = ingest(xml);
  assert.equal(ds.days[0].steps, 5000);
  assert.equal(ds.days[0].sleep.deep, 60);
  assert.equal(ds.days[0].sleep.total, 330);
});

test("Noktalı virgüllü, Türkçe başlıklı ve virgül ondalıklı CSV okunur", () => {
  const csv = "tarih;dinlenik_nabiz;hrv;uyku_saat;adim\n01.10.2026;58;61,5;7,5;9000\n02.10.2026;57;63;7;9500\n";
  const { ds, format } = ingest(csv);
  assert.equal(format, "csv");
  assert.equal(ds.days.length, 2);
  assert.equal(ds.days[0].date, "2026-10-01");
  assert.equal(ds.days[0].hrv, 61.5);
  assert.equal(ds.days[0].sleep.total, 450);
});

test("Tanınmayan CSV anlaşılır bir hata verir", () => {
  assert.throws(() => ingest("foo,bar\n1,2\n"), UserError);
});

test("Elle giriş en az bir ölçüm ister", () => {
  assert.throws(() => ingestManual({}), UserError);
  const { ds } = ingestManual({ rhr: 60, hrv: 50 });
  assert.equal(ds.days.length, 1);
});

test("Örnek veride biyolojik yaş ve göstergeler makul aralıkta", () => {
  const { ds } = ingest(fs.readFileSync(SAMPLE, "utf8"), 1 << 20);
  const a = analyze(ds, {});
  assert.equal(a.profile.age, 36);
  assert.ok(a.bioAge.value > 25 && a.bioAge.value < 36, `biyolojik yaş ${a.bioAge.value}`);
  assert.ok(a.metrics.rhr >= 50 && a.metrics.rhr <= 60);
  assert.ok(a.trend.rhr < 0, "dinlenik nabız zamanla düşmeli");
  assert.ok(a.recovery.score >= 0 && a.recovery.score <= 100);
  assert.ok(a.sleep.score > 0 && a.sleep.score <= 100);
  assert.ok(a.insights.length >= 2);
});

test("Seçeneklerdeki yaş dosyadakini geçersiz kılar", () => {
  const { ds } = ingest(fs.readFileSync(SAMPLE, "utf8"), 1 << 20);
  assert.equal(analyze(ds, { age: 50 }).profile.age, 50);
});

test("Her kart türü ve varyant geçerli SVG üretir, metin kaçışlanır", () => {
  const { ds } = ingest(fs.readFileSync(SAMPLE, "utf8"), 1 << 20);
  ds.sourceName = 'Saat <script>alert("x")</script>';
  const a = analyze(ds, {});
  for (const type of ["age", "heart", "sleep", "recovery"]) {
    for (const variant of [0, 1, 2, 3]) {
      const r = render(a, { type, variant });
      assert.match(r.svg, /^<svg[\s\S]*<\/svg>$/);
      assert.ok(!r.svg.includes("<script"), "kaçışlanmamış metin");
      assert.ok(!/NaN|undefined/.test(r.svg), `${type}/${variant} içinde NaN/undefined`);
    }
  }
  // Tek günlük elle girişte de grafik yerine norm çubukları çizilir
  const m = analyze(ingestManual({ rhr: 64, hrv: 40, vo2: 41 }).ds, { age: 40 });
  for (const type of ["age", "heart", "sleep", "recovery"]) assert.ok(!/NaN|undefined/.test(render(m, { type }).svg));
});
