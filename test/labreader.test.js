"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { setup } = require("./helpers");
const { toDraft, OUTPUT_SCHEMA } = require("../server/lib/labreader");

const PDF = Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << >>\n%%EOF\n");

// Örnek bir e-Nabız hemogram + biyokimya raporunun modelden dönen okuması
const READING = {
  documentType: "lab_report",
  reportDate: "2026-10-02",
  laboratory: "Örnek Hastanesi Biyokimya Lab.",
  results: [
    { key: "glucose", nameInReport: "Glukoz (açlık)", value: 108, unit: "mg/dl", qualifier: "", referenceRange: "70-100" },
    { key: "albumin", nameInReport: "Albümin", value: 4.5, unit: "gr/dl", qualifier: "", referenceRange: "3,5-5,2" },
    { key: "creatinine", nameInReport: "Kreatinin", value: 0.91, unit: "mg/dL", qualifier: "", referenceRange: null },
    { key: "crp", nameInReport: "CRP", value: 0.5, unit: "mg/L", qualifier: "<", referenceRange: "0-5" },
    { key: "wbc", nameInReport: "WBC", value: 6.8, unit: "10^3/uL", qualifier: "", referenceRange: "4-10" },
    { key: "lymphocytePct", nameInReport: "LYM%", value: 31, unit: "%", qualifier: "", referenceRange: null },
    { key: "mcv", nameInReport: "MCV", value: 88, unit: "fl", qualifier: "", referenceRange: null },
    { key: "rdw", nameInReport: "RDW-CV", value: 13.1, unit: "%", qualifier: "", referenceRange: null },
    { key: "alp", nameInReport: "ALP", value: 71, unit: "IU/L", qualifier: "", referenceRange: null },
    { key: "ldl", nameInReport: "LDL Kolesterol", value: 171, unit: "mg/dL", qualifier: "", referenceRange: "<130" },
    { key: "vitaminD", nameInReport: "25-OH Vit D", value: 31, unit: "nmol/L", qualifier: "", referenceRange: null },
    { key: "hemoglobin", nameInReport: "HGB", value: 14.2, unit: "bilinmeyen", qualifier: "", referenceRange: null },
    { key: "tsh", nameInReport: "TSH", value: 2.1, unit: "mmol/L", qualifier: "", referenceRange: null },
    { key: "glucose", nameInReport: "Glukoz (tekrar)", value: 99, unit: "mg/dl", qualifier: "", referenceRange: null },
  ],
  other: [{ name: "Sedimantasyon", value: "12", unit: "mm/saat" }],
  vitals: [{ date: "2026-10-02", systolic: 134, diastolic: 86, heartRate: 64 }],
  summary: "Hemogram, biyokimya ve lipid paneli içeren 14 sonuç okundu.",
};

function fakeAnthropic(reply) {
  const calls = [];
  return { calls, beta: { messages: { create: async (params) => { calls.push(params); return reply(params); } } } };
}
const textReply = (obj) => () => ({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(obj) }] });

test("Okunan rapor kataloğa eşlenir: birimler tanınır, olmayanlar ve olağandışılar işaretlenir", () => {
  const d = toDraft(READING);
  const by = Object.fromEntries(d.items.map((i) => [i.key, i]));
  assert.equal(d.items.length, 13, "aynı test ikinci kez alınmaz");
  assert.equal(by.glucose.value, 108);
  assert.equal(by.glucose.flag, "high");
  assert.equal(by.albumin.unit, "g/dL");
  assert.equal(by.albumin.canonical, 45);
  assert.equal(by.wbc.unit, "10³/µL");
  assert.equal(by.alp.unit, "U/L");
  assert.equal(by.crp.qualifier, "<");
  assert.ok(Math.abs(by.vitaminD.canonical - 12.4) < 0.1, "nmol/L → ng/mL");
  assert.equal(by.vitaminD.flag, "low");
  assert.equal(by.hemoglobin.status, "unit", "tanınmayan birim kullanıcıya sorulur");
  assert.equal(by.tsh.status, "unit");
  assert.equal(d.vitals[0].sbp, 134);
  assert.equal(d.other[0].name, "Sedimantasyon");
  assert.equal(d.date, "2026-10-02");
});

test("Şema yapılandırılmış çıktı kurallarına uyar: tüm nesneler kapalı, tüm alanlar zorunlu", () => {
  const walk = (s) => {
    if (s.type === "object") {
      assert.equal(s.additionalProperties, false);
      assert.deepEqual([...s.required].sort(), Object.keys(s.properties).sort());
      Object.values(s.properties).forEach(walk);
    }
    if (s.type === "array") walk(s.items);
  };
  walk(OUTPUT_SCHEMA);
});

test("PDF yüklenir → yapay zekâ okur → taslak döner, hiçbir şey kaydedilmez → kullanıcı onaylayınca kaydedilir", async (t) => {
  const fake = fakeAnthropic(textReply(READING));
  const { call } = await setup(t, { anthropic: fake });
  await call("/api/login", { method: "POST", json: { email: "pdf@ornek.com", password: "x" } });
  assert.equal((await call("/api/labs")).data.reader, true);

  const bad = await call("/api/labs/read", { method: "POST", body: Buffer.from("merhaba"), headers: { "Content-Type": "application/octet-stream" } });
  assert.equal(bad.status, 400);
  assert.equal(fake.calls.length, 0, "PDF olmayan dosya modele gönderilmez");

  const r = await call("/api/labs/read", { method: "POST", body: PDF, headers: { "Content-Type": "application/pdf" } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.draft.items.length, 13);
  assert.equal((await call("/api/labs")).data.labs.length, 0, "okuma tek başına kaydetmez");

  // İstek biçimi: PDF belge bloğu, yapılandırılmış çıktı, yedek model yönlendirmesi
  const req = fake.calls[0];
  assert.equal(req.model, "claude-opus-5-5");
  assert.equal(req.fallbacks, "default");
  assert.equal(req.output_config.format.type, "json_schema");
  const doc = req.messages[0].content[0];
  assert.equal(doc.type, "document");
  assert.equal(doc.source.media_type, "application/pdf");
  assert.equal(Buffer.from(doc.source.data, "base64").toString("latin1").slice(0, 5), "%PDF-");

  // Kullanıcı taslağı onaylar: arayüzün göndereceği istek
  const values = Object.fromEntries(r.data.draft.items.filter((i) => i.status === "ok").map((i) => [i.key, { value: i.value, unit: i.unit }]));
  const saved = await call("/api/labs", { method: "POST", json: { date: r.data.draft.date, note: r.data.draft.laboratory, values } });
  assert.equal(saved.status, 201);
  const sum = (await call("/api/labs")).data.labs[0];
  assert.equal(sum.values.albumin, 45);
  assert.equal(sum.flags.ldl, "high");
});

test("Rapor olmayan belge, ret ve fotoğraf", async (t) => {
  let reply = textReply({ ...READING, documentType: "other", results: [], vitals: [], other: [], summary: "Bu bir fatura." });
  const fake = fakeAnthropic((p) => reply(p));
  const { call } = await setup(t, { anthropic: fake });
  await call("/api/login", { method: "POST", json: { email: "pdf2@ornek.com", password: "x" } });
  const notLab = await call("/api/labs/read", { method: "POST", body: PDF });
  assert.equal(notLab.status, 400);
  assert.match(notLab.data.error, /laboratuvar raporu/);

  reply = () => ({ stop_reason: "refusal", content: [] });
  assert.equal((await call("/api/labs/read", { method: "POST", body: PDF })).status, 400);

  reply = textReply(READING);
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64)]);
  const photo = await call("/api/labs/read", { method: "POST", body: jpeg });
  assert.equal(photo.status, 200);
  assert.equal(fake.calls.at(-1).messages[0].content[0].type, "image");
});

test("API anahtarı yoksa rapor okuma kapalıdır ve bunu açıkça söyler", async (t) => {
  const saved = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  t.after(() => { if (saved) process.env.ANTHROPIC_API_KEY = saved; });
  const { call } = await setup(t);
  await call("/api/login", { method: "POST", json: { email: "pdf3@ornek.com", password: "x" } });
  assert.equal((await call("/api/labs")).data.reader, false);
  const r = await call("/api/labs/read", { method: "POST", body: PDF });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /elle/);
});
