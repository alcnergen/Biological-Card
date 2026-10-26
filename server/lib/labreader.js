"use strict";

// Tahlil okuyucu: PDF ya da fotoğraf olarak yüklenen laboratuvar raporunu Claude ile okur,
// değerleri Biyokart'ın kan testi kataloğuna eşler ve birimlerini dönüştürür. Sonuç bir
// TASLAKTIR: hiçbir şey kaydedilmez, kullanıcı değerleri ekranda kontrol edip onaylar.
// Dosya diske yazılmaz; yalnızca bu istek boyunca bellekte tutulur.

const Anthropic = require("@anthropic-ai/sdk");
const { UserError } = require("./ingest");
const { LAB_CATALOG, labCatalog, normalizeLabValues, flag } = require("./labs");

const MODEL = "claude-opus-5-5";
const DAILY_LIMIT = Number(process.env.LAB_READER_DAILY_LIMIT || 10);
const MAX_BYTES = 15 * 1024 * 1024;
const BY_KEY = Object.fromEntries(LAB_CATALOG.map((m) => [m.key, m]));

const SYSTEM_PROMPT = `Sen bir tıbbi laboratuvar raporu okuyucususun. Türkiye'deki laboratuvarların, hastanelerin ve e-Nabız'ın kan tahlili raporlarını (Türkçe ya da İngilizce) okur, sonuçları yapılandırılmış veriye dönüştürürsün.

Kurallar:
- Yalnızca raporda açıkça yazan sonuçları aktar. Tahmin etme, hesaplama yapma, eksik değeri doldurma.
- Her sonucu verilen katalog anahtarlarından birine eşle. Örnekler: "Glukoz (açlık)" ya da "AKŞ" → glucose, "LYM%" ya da "Lenfosit %" → lymphocytePct, "RDW-CV" → rdw, "WBC" ya da "Lökosit" → wbc, "25-OH Vitamin D" → vitaminD, "hs-CRP" ya da "CRP" → crp, "HbA1c" → hba1c. Yüzde olmayan mutlak lenfosit sayısını (LYM#) lymphocytePct'e EŞLEME; onu "other" listesine koy.
- Katalogda karşılığı olmayan testleri "other" listesine yaz.
- Değeri raporda yazdığı birimle aynen ver; birim dönüştürme yapma. Ondalık virgülü noktaya çevir ("4,5" → 4.5).
- "<0,5" ya da ">90" gibi sınır değerlerde sayıyı al ve "qualifier" alanına "<" ya da ">" yaz.
- Aynı test raporda birden çok kez varsa (ör. farklı tarihler) en güncel olanı al.
- Rapor tarihi olarak numune alma ya da sonuç tarihini YYYY-AA-GG biçiminde ver; yoksa null.
- Raporda tansiyon ya da nabız ölçümü varsa "vitals" alanına ekle.
- Ad, soyad, T.C. kimlik numarası, protokol numarası gibi kişisel bilgileri HİÇBİR alana yazma.
- Belge bir laboratuvar raporu değilse documentType "other" olsun ve listeler boş kalsın.
- "summary" alanına Türkçe, tek cümlelik bir özet yaz (ör. "Hemogram, biyokimya ve lipid paneli içeren 18 sonuç okundu."). Okunamayan ya da emin olmadığın bir şey varsa burada belirt.`;

const nullable = (type) => ({ type: [type, "null"] });
const OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["documentType", "reportDate", "laboratory", "results", "other", "vitals", "summary"],
  properties: {
    documentType: { type: "string", enum: ["lab_report", "other"] },
    reportDate: nullable("string"),
    laboratory: nullable("string"),
    results: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["key", "nameInReport", "value", "unit", "qualifier", "referenceRange"],
        properties: {
          key: { type: "string", enum: LAB_CATALOG.map((m) => m.key) },
          nameInReport: { type: "string" },
          value: { type: "number" },
          unit: nullable("string"),
          qualifier: { type: "string", enum: ["", "<", ">"] },
          referenceRange: nullable("string"),
        },
      },
    },
    other: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "value", "unit"],
        properties: { name: { type: "string" }, value: { type: "string" }, unit: nullable("string") },
      },
    },
    vitals: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["date", "systolic", "diastolic", "heartRate"],
        properties: { date: nullable("string"), systolic: nullable("number"), diastolic: nullable("number"), heartRate: nullable("number") },
      },
    },
    summary: { type: "string" },
  },
};

// Katalog: modele anahtarları, adları ve kabul edilen birimleri anlat
const CATALOG_TEXT = LAB_CATALOG.map((m) => `- ${m.key}: ${m.label} (birimler: ${Object.keys(m.units).join(", ")})`).join("\n");

// --- Birim eşleme ----------------------------------------------------------------------------
// Raporlardaki yazımlar çok çeşitli: "mg/dl", "x10^3/uL", "K/µL", "10e9/L", "/mm3", "IU/L"...
function canonicalUnit(raw) {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/μ/g, "µ")
    .replace(/mcg/g, "µg")
    .replace(/(^|\/)u(?=(l|g|mol|iu)\b)/g, "$1µ")
    .replace(/^(x)?10(\^|e|\*\*)?3|^(x)?10³|^k(?=\/)/, "10³")
    .replace(/^(x)?10(\^|e|\*\*)?9|^(x)?10⁹|^g(?=\/l$)/, "10⁹")
    .replace(/mm3$|mm³$/, "µl")
    .replace(/^gr\//, "g/")
    .replace(/^µu\/ml$/, "µiu/ml")
    .replace(/^mu\/l$/, "miu/l")
    .replace(/^iu\/l$/, "u/l")
    .replace(/^ui\/l$/, "u/l");
}

const UNIT_INDEX = Object.fromEntries(LAB_CATALOG.map((m) => [m.key, Object.fromEntries(Object.keys(m.units).map((u) => [canonicalUnit(u), u]))]));

function matchUnit(key, raw) {
  const meta = BY_KEY[key];
  if (!raw) return Object.keys(meta.units).length === 1 ? meta.unit : null;
  const c = canonicalUnit(raw);
  if (UNIT_INDEX[key][c]) return UNIT_INDEX[key][c];
  // Lökosit raporda tam sayı olarak verilmişse ("/µL", "/mm3")
  if (key === "wbc" && (c === "/µl" || c === "hücre/µl")) return "/µL";
  return null;
}

/** Modelin çıktısını kataloğa göre doğrular; her satır için durum: ok | unit | implausible */
function toDraft(out, lang = "tr") {
  const labels = Object.fromEntries(labCatalog(lang).map((m) => [m.key, m.label]));
  const items = [];
  const seen = new Set();
  for (const r of out.results || []) {
    const meta = BY_KEY[r.key];
    if (!meta || seen.has(r.key) || !Number.isFinite(r.value)) continue;
    seen.add(r.key);
    const unit = matchUnit(r.key, r.unit);
    const item = {
      key: r.key, label: labels[r.key], nameInReport: String(r.nameInReport || "").slice(0, 80),
      value: r.value, unit, unitInReport: r.unit || null, qualifier: r.qualifier || "",
      referenceRange: r.referenceRange ? String(r.referenceRange).slice(0, 40) : null,
      status: "ok", canonical: null, flag: null,
    };
    if (!unit) item.status = "unit";
    else {
      try {
        const v = normalizeLabValues({ [r.key]: { value: r.value, unit } })[r.key];
        item.canonical = v;
        item.flag = flag(r.key, v);
      } catch {
        item.status = "implausible";
      }
    }
    items.push(item);
  }
  const validDate = (d) => (typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && Date.parse(d) <= Date.now() + 86400000 ? d : null);
  const vitals = (out.vitals || [])
    .map((v) => ({
      date: validDate(v.date),
      sbp: v.systolic >= 60 && v.systolic <= 260 ? Math.round(v.systolic) : null,
      dbp: v.diastolic >= 30 && v.diastolic <= 160 ? Math.round(v.diastolic) : null,
      rhr: v.heartRate >= 30 && v.heartRate <= 200 ? Math.round(v.heartRate) : null,
    }))
    .filter((v) => v.sbp || v.rhr);
  return {
    documentType: out.documentType === "lab_report" ? "lab_report" : "other",
    date: validDate(out.reportDate),
    laboratory: out.laboratory ? String(out.laboratory).slice(0, 80) : null,
    items,
    other: (out.other || []).slice(0, 60).map((o) => ({ name: String(o.name).slice(0, 80), value: String(o.value).slice(0, 40), unit: o.unit ? String(o.unit).slice(0, 20) : null })),
    vitals,
    summary: String(out.summary || "").slice(0, 400),
  };
}

function detectType(buf) {
  if (buf.length >= 5 && buf.subarray(0, 5).toString("latin1") === "%PDF-") return { kind: "document", mediaType: "application/pdf" };
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { kind: "image", mediaType: "image/jpeg" };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { kind: "image", mediaType: "image/png" };
  if (buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP") return { kind: "image", mediaType: "image/webp" };
  return null;
}

class LabReader {
  /** @param client Anthropic istemcisi (testlerde sahte istemci verilebilir) */
  constructor({ client }) {
    this.client = client || null;
    this.usage = new Map();
  }

  get enabled() {
    if (this.client) return true;
    if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) {
      this.client = new Anthropic();
      return true;
    }
    return false;
  }

  checkQuota(userId) {
    const day = new Date().toISOString().slice(0, 10);
    const u = this.usage.get(userId);
    const count = u && u.day === day ? u.count : 0;
    if (count >= DAILY_LIMIT) throw new UserError("Bugün en fazla {n} rapor okutulabilir. Yarın tekrar dene ya da değerleri elle gir.", { n: DAILY_LIMIT });
    this.usage.set(userId, { day, count: count + 1 });
  }

  async read(userId, buf, lang = "tr") {
    if (!this.enabled) throw new UserError("Rapor okuma bu sunucuda yapılandırılmadı (ANTHROPIC_API_KEY eksik). Değerleri elle girebilirsin.");
    if (!buf.length) throw new UserError("Dosya boş.");
    if (buf.length > MAX_BYTES) throw new UserError("Dosya 15 MB'tan büyük. Yalnızca sonuç sayfalarını içeren bir PDF ya da fotoğraf yükle.");
    const type = detectType(buf);
    if (!type) throw new UserError("PDF, JPG, PNG ya da WEBP bir rapor yükle.");
    this.checkQuota(userId);

    const res = await this.client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      // Güvenlik sınıflandırıcısı reddederse istek sunucu tarafında uygun modele yönlendirilir
      fallbacks: "default",
      output_config: { effort: "medium", format: { type: "json_schema", schema: OUTPUT_SCHEMA } },
      system: [{ type: "text", text: SYSTEM_PROMPT }],
      messages: [{
        role: "user",
        content: [
          { type: type.kind, source: { type: "base64", media_type: type.mediaType, data: buf.toString("base64") } },
          { type: "text", text: `Bu laboratuvar raporunu oku. "summary" alanını ${lang === "en" ? "İngilizce (English)" : "Türkçe"} yaz. Katalog anahtarları:\n${CATALOG_TEXT}` },
        ],
      }],
    });

    if (res.stop_reason === "refusal") throw new UserError("Bu belge okunamadı. Değerleri elle girebilirsin.");
    if (res.stop_reason === "max_tokens") throw new UserError("Rapor çok uzun; yalnızca sonuç sayfalarını yükle.");
    const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    let out;
    try { out = JSON.parse(text); } catch { throw new UserError("Rapor okunamadı. Daha net bir PDF ya da fotoğraf dene."); }
    const draft = toDraft(out, lang);
    if (draft.documentType !== "lab_report") throw new UserError("Bu belge bir laboratuvar raporu gibi görünmüyor.");
    if (!draft.items.length && !draft.vitals.length) throw new UserError(draft.summary || "Raporda Biyokart'ın tanıdığı bir değer bulunamadı.");
    return draft;
  }
}

module.exports = { LabReader, toDraft, matchUnit, canonicalUnit, OUTPUT_SCHEMA, SYSTEM_PROMPT, MODEL };
