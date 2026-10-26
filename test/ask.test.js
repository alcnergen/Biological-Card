"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { setup } = require("./helpers");
const { DEMO } = require("../server/server");
const { TOOLS, sleepEvaluation, metricHistory } = require("../server/lib/ask");
const { GLOSSARY, GLOSSARY_KEYS } = require("../server/lib/glossary");
const { createIngestor } = require("../server/lib/ingest");

function sampleDays() {
  const ing = createIngestor();
  ing.write(fs.readFileSync(path.join(__dirname, "..", "samples", "ornek-apple-health.xml")));
  ing.end();
  return ing.collector.finalize("x").days;
}

function fakeAnthropic(script) {
  const calls = [];
  return {
    calls,
    beta: { messages: { create: async (params) => {
      calls.push(JSON.parse(JSON.stringify(params)));
      const step = script[calls.length - 1];
      if (!step) throw new Error("beklenmeyen çağrı");
      return step(params);
    } } },
  };
}
const toolResult = (params, i = 0) => JSON.parse(params.messages.at(-1).content[i].content);

test("Sözlük: her kavramın tanımı, ölçümü, yorumu var; kaynaklar DOI biçiminde", () => {
  for (const [k, v] of Object.entries(GLOSSARY)) {
    assert.ok(v.title.length > 2, `${k}.title`);
    for (const f of ["short", "body", "measured", "read"]) assert.ok(v[f] && v[f].length > 20, `${k}.${f}`);
    for (const s of v.sources) assert.match(s.doi, /^10\.\d{4,}\//, `${k} kaynağı`);
  }
  for (const k of ["hrv", "vo2", "cardioFitness", "sleepStages", "sleepRegularity"]) assert.ok(GLOSSARY_KEYS.includes(k));
});

test("Uyku değerlendirmesi kılavuz hedeflerine göre ölçüleri hesaplar", () => {
  const days = sampleDays();
  const e = sleepEvaluation(days, 14);
  assert.equal(e.nights.length, 14);
  assert.ok(e.summary.avgHours > 7 && e.summary.avgHours < 9);
  assert.equal(e.assessment.duration, "hedefte");
  assert.ok(["düzenli", "orta", "düzensiz"].includes(e.assessment.regularity));
  assert.match(e.summary.avgBedtime, /^\d{2}:\d{2}$/);
  assert.match(e.targets.durationHours, /AASM/);
  // Kısa ve düzensiz uyku böyle değerlendirilir
  const bad = days.map((d, i) => (d.sleep ? { ...d, sleep: { ...d.sleep, total: 320, bed: i % 2 ? -150 : 30, wake: i % 2 ? 300 : 480 } } : d));
  const b = sleepEvaluation(bad, 14);
  assert.equal(b.assessment.duration, "kısa");
  assert.equal(b.assessment.regularity, "düzensiz");
  assert.equal(b.summary.nightsUnder6h, 14);
  assert.equal(sleepEvaluation(days.map(({ sleep, ...d }) => d)).empty, true);
});

test("Ölçüm geçmişi: ortalama ve dönem yarılarıyla eğilim", () => {
  const h = metricHistory(sampleDays(), "rhr", 90);
  assert.equal(h.unit, "bpm");
  assert.ok(h.firstHalfMean > h.secondHalfMean, "örnek veride nabız zamanla düşüyor");
  assert.throws(() => metricHistory([], "kolesterol"), /Bilinmeyen/);
});

test("Ask Biyokart: Pro gerekir; kavramı sözlükten açıklar, uykuyu değerlendirir; sözlük herkese açık", async (t) => {
  const fake = fakeAnthropic([
    () => ({ stop_reason: "tool_use", content: [
      { type: "tool_use", id: "a1", name: "explain_metric", input: { topic: "hrv" } },
      { type: "tool_use", id: "a2", name: "get_metric_history", input: { metric: "hrv", days: 30 } },
    ] }),
    (p) => {
      const def = toolResult(p, 0);
      const hist = toolResult(p, 1);
      assert.equal(def.title, GLOSSARY.hrv.title);
      assert.ok(def.yours.value30dAvg > 0, "kişinin kendi değeri eklenir");
      assert.ok(hist.days >= 25);
      return { stop_reason: "end_turn", content: [{ type: "text", text: `HRV, kalp atışları arasındaki sürenin değişkenliğidir. Senin 30 günlük ortalaman ${def.yours.value30dAvg} ms.` }] };
    },
    () => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id: "a3", name: "evaluate_sleep", input: { nights: 14 } }] }),
    (p) => {
      const ev = toolResult(p);
      assert.equal(ev.nights.length, 14);
      return { stop_reason: "end_turn", content: [{ type: "text", text: `Son 14 gecede ortalama ${ev.summary.avgHours} saat uyudun; süre ${ev.assessment.duration}.` }] };
    },
  ]);
  const { call } = await setup(t, { anthropic: fake });

  // Ücretsiz kullanıcı: sözlük açık, asistan kapalı
  await call("/api/login", { method: "POST", json: { email: "ucretsiz@ornek.com", password: "x" } });
  const g = await call("/api/glossary");
  assert.equal(g.status, 200);
  assert.match(g.data.glossary.vo2.sources[0].url, /^https:\/\/doi\.org\//);
  assert.equal((await call("/api/ask")).data.pro, false);
  assert.equal((await call("/api/ask/chat", { method: "POST", json: { text: "HRV nedir?" } })).status, 402);
  assert.equal(fake.calls.length, 0);

  // Demo hesabı Pro
  await call("/api/logout", { method: "POST" });
  await call("/api/login", { method: "POST", json: { email: DEMO.email, password: DEMO.password } });
  const r1 = await call("/api/ask/chat", { method: "POST", json: { text: "HRV nedir, benimki nasıl?" } });
  assert.equal(r1.status, 200, JSON.stringify(r1.data));
  assert.match(r1.data.reply, /ms/);
  const first = fake.calls[0];
  assert.equal(first.model, "claude-opus-5-5");
  assert.equal(first.fallbacks, "default");
  assert.equal(first.tools.length, TOOLS.length);
  assert.ok(first.tools.every((x) => x.strict && x.input_schema.additionalProperties === false));
  assert.match(first.system[0].text, /Ask Biyokart/);

  const r2 = await call("/api/ask/chat", { method: "POST", json: { conversationId: r1.data.conversationId, text: "Uykumu değerlendirir misin?" } });
  assert.match(r2.data.reply, /14 gecede/);
  // İkinci tur aynı sohbetin geçmişine eklenir
  assert.equal(fake.calls[2].messages.length, 5);

  const list = (await call("/api/ask")).data.conversations;
  assert.equal(list.length, 1);
  assert.equal((await call(`/api/ask/${list[0].id}`)).data.conversation.display.length, 4);
  assert.equal((await call("/api/nutrition")).data.conversations.length, 0, "beslenme koçundan ayrı saklanır");
});
