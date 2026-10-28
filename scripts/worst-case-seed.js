// Geliştirme aracı (break-ui): yerel sunucuya aynı API üzerinden dört hesap kurar: demo, worst (en kötü), empty (boş), one (tek kayıt).
// Kullanım: node server/server.js && node scripts/worst-case-seed.js [sunucu adresi] → worst-case-tokens.json içindeki anahtarlarla /api/device/web-login.
// Uzun notlar, 500 belirti, uç tansiyon değerleri, tüm ilaçlar, en uzun hekim notu; Ritim takibi ve Tansiyon ekranlarının regresyon testi.
const B = process.argv[2] || `http://127.0.0.1:${process.env.PORT || 3000}`;
const fs = require("fs");
const LONG_NOTE = "Merdiven çıkarken başım döndü, gözlerim karardı ve oturmak zorunda kaldım; yaklaşık 2-3 dakika sürdü, sonra geçti. Sabah ilacımı (Beloc ZOK 50 mg) içmiştim, kahvaltıyı atlamıştım. Eşim nabzımı saydı: dakikada 38 civarı. Daha önce de iki kez oldu, ikisi de öğleden sonra. https://www.e-nabiz.gov.tr/Home/Index#/RaporDetay?raporId=8f3c2a91-77d4-4b1e-9c0a-5f2e1d6b7a43 adresindeki EKG raporunu kardiyoloğuma gönderdim.";
const DOCTOR = "Prof. Dr. Ayşegül Karamanoğlu-Demirtaş (Kardiyoloji): uyanıkken nabız 40'ın altında 10 dakikadan uzun kalırsa ya da baş dönmesi, bayılma hissi, göğüs ağrısı eşlik ederse hemen 0 (312) 555 01 23 numaralı polikliniği ara; gece 35'e kadar inmesi normal sayılabilir. Beloc dozunu kendin değiştirme, bir sonraki kontrolde Holter takılacak.";
const MEDS = "Ramipril 5 mg sabah, Atorvastatin 20 mg akşam, Levotiroksin sodyum 75 mcg aç karnına, Metformin hidroklorür 1000 mg günde iki kez, Asetilsalisilik asit 100 mg, Pantoprazol 40 mg, D3 vitamini 50.000 IU haftada bir, Omega-3 1000 mg";
async function account(kind) {
  const reg = await (await fetch(B + "/api/device/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ platform: "ios" }) })).json();
  const H = { "Content-Type": "application/json", Authorization: `Bearer ${reg.token}`, "X-Biyokart-TZ": "Europe/Istanbul" };
  const post = (p, body, m = "POST") => fetch(B + p, { method: m, headers: H, body: body ? JSON.stringify(body) : undefined }).then((r) => r.status);
  const now = Date.now();
  const days = [];
  const n = kind === "empty" ? 0 : kind === "one" ? 1 : 90;
  for (let i = n - 1; i >= 0; i--) {
    const date = new Date(now - i * 86400000).toISOString().slice(0, 10);
    const d = { date, resting_hr: kind === "worst" ? 31 + (i % 9) : 47, steps: 900, wake: "07:00", bed: "23:30", spo2_min: kind === "worst" && i % 3 === 0 ? 79 : 93, hours: [] };
    for (let h = 0; h < 24; h++) d.hours.push({ h, hr: kind === "worst" ? (h === 14 ? 29 : 44) : 55, hrMin: kind === "worst" ? (h === 14 ? 26 : 30) : 45 });
    if (kind === "worst") { d.low_hr_events = 12; d.afib_events = i % 4 === 0 ? 3 : 0; d.hypertension_events = i === 5 ? 1 : 0;
      d.bp_readings = [{ time: "07:20", sys: i % 7 === 0 ? 300 : 182, dia: i % 7 === 0 ? 200 : 121, pulse: 249 }, { time: "07:21", sys: 50, dia: 25, pulse: 21 }, { time: "21:00", sys: 178, dia: 109 }, { time: "13:00", sys: 99, dia: 98 }]; }
    if (kind === "one") d.bp_readings = [{ time: "07:20", sys: 121, dia: 79 }];
    days.push(d);
  }
  if (days.length) await post("/api/ingest", { days, profile: { age: 95, sex: "female" } });
  if (kind === "worst") {
    for (let i = 0; i < 500; i++) await post("/api/device/rhythm/symptoms", { type: ["syncope", "presyncope", "dizziness", "fatigue", "dyspnea", "exercise", "palpitations", "confusion", "chestPain"][i % 9], note: i % 3 === 0 ? LONG_NOTE : i % 3 === 1 ? "" : "😵‍💫 bayıldım", ecg: i % 2 === 0, at: new Date(now - i * 4 * 3600e3).toISOString() });
    await post("/api/device/rhythm/settings", { awakeLow: 25, doctorSet: true, doctorNote: DOCTOR, otherMeds: MEDS, meds: ["betaBlocker", "eyeDrops", "ccb", "digoxin", "antiarrhythmic", "ivabradine", "clonidine", "cholinesterase", "lithium"] }, "PUT");
    await post("/api/device/labs", { date: new Date(now - 3 * 86400000).toISOString().slice(0, 10), values: { tsh: { value: 149, unit: "mIU/L" }, potassium: { value: 9.9, unit: "mmol/L" } } });
    for (let i = 0; i < 250; i++) await post("/api/device/bp/readings", { sys: 299 - (i % 200), dia: 199 - (i % 150) > 25 ? 199 - (i % 150) : 30, pulse: i % 2 ? 249 : null, at: new Date(now - i * 3600e3).toISOString() });
    await post("/api/device/bp/program");
    for (let i = 0; i < 50; i++) await post("/api/device/bp/orthostatic", { lying: { sys: 299, dia: 199, pulse: 249 }, stand1: { sys: 51, dia: 26, pulse: 21 }, stand3: i % 2 ? { sys: 60, dia: 30 } : null, at: new Date(now - i * 86400000).toISOString() });
  }
  if (kind === "one") {
    await post("/api/device/rhythm/symptoms", { type: "dizziness", note: "Jo", at: new Date(now - 2 * 3600e3).toISOString() });
    await post("/api/device/rhythm/settings", { meds: ["betaBlocker"] }, "PUT");
    await post("/api/device/bp/readings", { sys: 121, dia: 79, pulse: 1 + 59 });
    await post("/api/device/bp/orthostatic", { lying: { sys: 120, dia: 80 }, stand1: { sys: 118, dia: 79 } });
  }
  return reg.token;
}
(async () => {
  const out = {};
  for (const k of ["demo", "worst", "empty", "one"]) { out[k] = await account(k); console.log(k, "ok"); }
  fs.writeFileSync(process.argv[3] || "worst-case-tokens.json", JSON.stringify(out));
})();
