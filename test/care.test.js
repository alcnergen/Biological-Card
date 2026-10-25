"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { setup } = require("./helpers");
const { DEMO, DEMO_DIETITIAN } = require("../server/server");
const { TOOLS } = require("../server/lib/nutrition");

const SAMPLE = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "samples", "ornek-apple-health.xml"));
async function importSample(call) {
  const r = await call("/api/health/import?filename=export.xml", { method: "POST", body: SAMPLE, headers: { "Content-Type": "application/octet-stream" } });
  assert.equal(r.status, 201);
}
const login = (call, email, password = "x") => call("/api/login", { method: "POST", json: { email, password } });

test("Kan tahlili girilir, birim dönüştürülür, tam panelde biyolojik yaş PhenoAge'e geçer", async (t) => {
  const { call } = await setup(t);
  await login(call, "kan@ornek.com");
  await importSample(call);
  const before = await call("/api/summary");
  assert.equal(before.data.bioAge.method, "lifestyle");
  assert.ok(before.data.bioAge.factors.every((f) => f.source));

  const bad = await call("/api/labs", { method: "POST", json: { date: "2026-09-01", values: { glucose: { value: 99, unit: "mmol/L" } } } });
  assert.equal(bad.status, 400);

  const date = new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10);
  const saved = await call("/api/labs", { method: "POST", json: { date, values: {
    albumin: { value: "4,5", unit: "g/dL" }, creatinine: { value: 0.9, unit: "mg/dL" }, glucose: { value: 104, unit: "mg/dL" },
    crp: { value: 3.5, unit: "mg/L" }, lymphocytePct: { value: 30 }, mcv: { value: 90 }, rdw: { value: 13.2 }, alp: { value: 72 }, wbc: { value: 6.4 },
    ldl: { value: 165, unit: "mg/dL" },
  } } });
  assert.equal(saved.status, 201);
  const labs = await call("/api/labs");
  assert.equal(labs.data.labs.length, 1);
  assert.equal(labs.data.labs[0].values.albumin, 45);
  assert.equal(labs.data.labs[0].flags.ldl, "high");

  const after = await call("/api/summary");
  assert.equal(after.data.bioAge.method, "phenoage");
  assert.equal(after.data.bioAge.phenoAge.date, date);
  const ids = after.data.findings.map((f) => f.id);
  assert.ok(ids.includes("prediabetes") && ids.includes("lipids") && ids.includes("bp-elevated"), ids.join(","));
  assert.ok(after.data.series.weeks.length > 4, "grafik serileri gelir");

  const del = await call(`/api/labs/${labs.data.labs[0].id}`, { method: "DELETE" });
  assert.equal(del.status, 200);
  assert.equal((await call("/api/summary")).data.bioAge.method, "lifestyle");
});

test("Diyetisyen randevusu: boş saat, rezervasyon, çakışma, veri paylaşım onayı ve iptal", async (t) => {
  const { call: client, base } = await setup(t);
  client.base = base;
  const port = await login(client, "danisan@ornek.com");
  assert.equal(port.status, 200);
  const experts = (await client("/api/experts")).data.experts;
  assert.equal(experts.length, 1);
  const expert = experts[0];
  assert.equal(expert.name, DEMO_DIETITIAN.name);
  const slots = (await client(`/api/experts/${expert.id}/slots`)).data.slots;
  assert.ok(slots.length > 20);
  assert.ok(Date.parse(slots[0]) > Date.now() + 2 * 3600000 - 60000, "en az 2 saat sonrası");

  // Veri paylaşımı olmadan randevu → diyetisyen veriyi göremez
  const a1 = await client("/api/appointments", { method: "POST", json: { expertId: expert.id, start: slots[0], note: "Kolesterol", shareData: false } });
  assert.equal(a1.status, 201);
  const taken = await client("/api/appointments", { method: "POST", json: { expertId: expert.id, start: slots[0] } });
  assert.equal(taken.status, 400, "aynı saat ikinci kez alınamaz");
  assert.ok(!(await client(`/api/experts/${expert.id}/slots`)).data.slots.includes(slots[0]));
  const ics = await client(`/api/appointments/${a1.data.appointment.id}/ics`);
  assert.match(ics.data, /BEGIN:VEVENT/);
  assert.match(ics.headers.get("content-type"), /text\/calendar/);

  // Danışan diyetisyen alanına giremez
  assert.equal((await client("/api/expert/appointments")).status, 403);

  // Diyetisyen tarafı (ayrı oturum)
  const clientUserId = (await client("/api/me")).data.user.id;
  const dietitianCall = await diet(t, client);
  const list = (await dietitianCall("/api/expert/appointments")).data.appointments;
  assert.equal(list.length, 1);
  assert.equal(list[0].client.email, "danisan@ornek.com");
  assert.equal((await dietitianCall(`/api/expert/clients/${clientUserId}`)).status, 403, "onay yoksa veri kapalı");

  const a2 = await client("/api/appointments", { method: "POST", json: { expertId: expert.id, start: slots[1], shareData: true } });
  assert.equal(a2.status, 201);
  const view = await dietitianCall(`/api/expert/clients/${clientUserId}`);
  assert.equal(view.status, 200);
  assert.equal(view.data.client.email, "danisan@ornek.com");
  const notes = await dietitianCall(`/api/expert/appointments/${a2.data.appointment.id}/notes`, { method: "PUT", json: { notes: "Akdeniz tipi plan" } });
  assert.equal(notes.data.appointment.expertNotes, "Akdeniz tipi plan");
  const mine = (await client("/api/appointments")).data.appointments;
  assert.ok(mine.every((a) => a.expertNotes === undefined), "uzman notları danışana gitmez");

  // İptal edilince veri erişimi kapanır, saat yeniden açılır
  await client(`/api/appointments/${a2.data.appointment.id}/cancel`, { method: "POST" });
  assert.equal((await dietitianCall(`/api/expert/clients/${clientUserId}`)).status, 403);
  assert.ok((await client(`/api/experts/${expert.id}/slots`)).data.slots.includes(slots[1]));

  const profile = await dietitianCall("/api/expert/me", { method: "PUT", json: { meetingUrl: "http://guvensiz" } });
  assert.equal(profile.status, 400);
  const ok = await dietitianCall("/api/expert/me", { method: "PUT", json: { meetingUrl: "https://meet.example.com/elif", sessionMinutes: 30 } });
  assert.equal(ok.data.expert.sessionMinutes, 30);
});

// Aynı sunucuda ikinci bir çerez oturumu
async function diet(t, call) {
  const base = call.base;
  let cookie = "";
  const c = async (p, { method = "GET", json } = {}) => {
    const res = await fetch(base + p, { method, headers: { "X-Biyokart": "1", ...(json ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: json ? JSON.stringify(json) : undefined });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: res.status, data: (res.headers.get("content-type") || "").includes("json") ? await res.json() : await res.text() };
  };
  const r = await c("/api/login", { method: "POST", json: { email: DEMO_DIETITIAN.email, password: DEMO_DIETITIAN.password } });
  assert.equal(r.data.user.role, "dietitian");
  return c;
}

// Anthropic istemcisinin yerine geçen, senaryolu sahte istemci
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

const lastToolResult = (params, i = 0) => JSON.parse(params.messages.at(-1).content[i].content);

test("Beslenme koçu: Pro gerekir, verileri araçlarla okur, randevu önerir, kullanıcı onaylar", async (t) => {
  const fake = fakeAnthropic([
    () => ({ stop_reason: "tool_use", content: [
      { type: "text", text: "Verilerine bakıyorum." },
      { type: "tool_use", id: "tu_1", name: "get_health_summary", input: {} },
      { type: "tool_use", id: "tu_2", name: "list_dietitian_slots", input: { days_ahead: 7 } },
    ] }),
    (p) => {
      const slots = lastToolResult(p, 1);
      const e = slots.experts[0];
      return { stop_reason: "tool_use", content: [
        { type: "tool_use", id: "tu_3", name: "propose_appointment", input: { expert_id: e.id, start: e.slots[0], reason: "LDL yüksekliği için plan" } },
      ] };
    },
    () => ({ stop_reason: "end_turn", content: [{ type: "text", text: "Kahvaltıda yulaf, haftada 2 kez balık öneririm. Randevu önerisini onaylayabilirsin." }] }),
    () => ({ stop_reason: "refusal", content: [] }),
  ]);
  const { call } = await setup(t, { anthropic: fake });
  await login(call, "koc@ornek.com");

  const status = await call("/api/nutrition");
  assert.equal(status.data.enabled, true);
  assert.equal(status.data.pro, false);
  assert.equal((await call("/api/nutrition/chat", { method: "POST", json: { text: "Merhaba" } })).status, 402);
  assert.equal((await call("/api/billing/checkout", { method: "POST" })).status, 501, "ödeme sağlayıcısı yokken satın alma kapalı");

  process.env.BILLING_TEST_MODE = "1";
  t.after(() => { delete process.env.BILLING_TEST_MODE; });
  const bought = await call("/api/billing/checkout", { method: "POST" });
  assert.equal(bought.data.user.pro, true);
  await importSample(call);

  const r = await call("/api/nutrition/chat", { method: "POST", json: { text: "Kolesterolüm için ne yemeliyim?" } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.match(r.data.reply, /yulaf/);
  assert.equal(r.data.proposals.length, 1);
  const prop = r.data.proposals[0];
  assert.equal(prop.reason, "LDL yüksekliği için plan");

  // İstek biçimi: model, yedek model yönlendirmesi, katı araçlar, önbellek
  const first = fake.calls[0];
  assert.equal(first.model, "claude-opus-5-5");
  assert.equal(first.fallbacks, "default");
  assert.deepEqual(first.betas, ["server-side-fallback-2026-07-01"]);
  assert.deepEqual(first.cache_control, { type: "ephemeral" });
  assert.ok(first.tools.every((x) => x.strict === true && x.input_schema.additionalProperties === false));
  assert.equal(first.tools.length, TOOLS.length);
  // Araç sonuçları tek kullanıcı mesajında, geçmiş yalnızca sona eklenir
  const second = fake.calls[1];
  assert.equal(second.messages.at(-1).content.length, 2);
  assert.deepEqual(second.messages.slice(0, 2), fake.calls[0].messages.concat([second.messages[1]]).slice(0, 2));
  assert.ok(lastToolResult(second, 0).bioAge, "sağlık özeti araca gelir");

  // Kullanıcı öneriyi onaylar → gerçek randevu
  const booked = await call("/api/appointments", { method: "POST", json: { expertId: prop.expertId, start: prop.start, shareData: true, note: prop.reason } });
  assert.equal(booked.status, 201);

  // Reddedilen tur kaydedilmez, konuşma geçerli noktada kalır
  const refused = await call("/api/nutrition/chat", { method: "POST", json: { conversationId: r.data.conversationId, text: "..." } });
  assert.match(refused.data.reply, /yanıt veremiyorum/);
  const convs = (await call("/api/nutrition")).data.conversations;
  assert.equal(convs.length, 1);
  const conv = (await call(`/api/nutrition/${convs[0].id}`)).data.conversation;
  assert.equal(conv.display.length, 4);
  assert.equal((await call(`/api/nutrition/${convs[0].id}`, { method: "DELETE" })).data.ok, true);
});

test("Beslenme koçu: API anahtarı yoksa kapalı olduğunu söyler; demo hesabı Pro gelir", async (t) => {
  const saved = { k: process.env.ANTHROPIC_API_KEY, a: process.env.ANTHROPIC_AUTH_TOKEN };
  delete process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_AUTH_TOKEN;
  t.after(() => { if (saved.k) process.env.ANTHROPIC_API_KEY = saved.k; if (saved.a) process.env.ANTHROPIC_AUTH_TOKEN = saved.a; });
  const { call } = await setup(t);
  await login(call, DEMO.email, DEMO.password);
  const s = await call("/api/nutrition");
  assert.equal(s.data.enabled, false);
  const sum = (await call("/api/summary")).data;
  assert.equal(sum.bioAge.method, "phenoage", "demo hesabında örnek kan paneli var");
  assert.equal(s.data.pro, true);
  const r = await call("/api/nutrition/chat", { method: "POST", json: { text: "Merhaba" } });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /ANTHROPIC_API_KEY/);
});
