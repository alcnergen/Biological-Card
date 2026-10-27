"use strict";

// Kan testi kataloğu: kanonik birim, laboratuvarlarda görülen diğer birimler ve dönüşümleri,
// genel erişkin referans aralığı. Raporda laboratuvarın kendi aralığı yazıyorsa o esas alınır.

const { UserError } = require("./ingest");

// factor: diğer birimdeki değer × factor = kanonik birim
const LAB_CATALOG = [
  // PhenoAge paneli
  { key: "albumin", label: "Albümin", group: "PhenoAge paneli", unit: "g/L", units: { "g/L": 1, "g/dL": 10 }, range: [35, 52] },
  { key: "creatinine", label: "Kreatinin", group: "PhenoAge paneli", unit: "µmol/L", units: { "µmol/L": 1, "mg/dL": 88.42 }, range: [45, 110] },
  { key: "glucose", label: "Açlık kan şekeri (glukoz)", group: "PhenoAge paneli", unit: "mmol/L", units: { "mmol/L": 1, "mg/dL": 1 / 18.016 }, range: [3.9, 5.5] },
  { key: "crp", label: "CRP (tercihen hs-CRP)", group: "PhenoAge paneli", unit: "mg/L", units: { "mg/L": 1, "mg/dL": 10 }, range: [0, 5] },
  { key: "lymphocytePct", label: "Lenfosit %", group: "PhenoAge paneli", unit: "%", units: { "%": 1 }, range: [20, 40] },
  { key: "mcv", label: "MCV", group: "PhenoAge paneli", unit: "fL", units: { fL: 1 }, range: [80, 100] },
  { key: "rdw", label: "RDW (RDW-CV)", group: "PhenoAge paneli", unit: "%", units: { "%": 1 }, range: [11.5, 14.5] },
  { key: "alp", label: "Alkalen fosfataz (ALP)", group: "PhenoAge paneli", unit: "U/L", units: { "U/L": 1 }, range: [35, 130] },
  { key: "wbc", label: "Lökosit (WBC)", group: "PhenoAge paneli", unit: "10³/µL", units: { "10³/µL": 1, "10⁹/L": 1, "/µL": 0.001 }, range: [4, 10] },
  // Metabolik
  { key: "hba1c", label: "HbA1c", group: "Şeker metabolizması", unit: "%", units: { "%": 1, "mmol/mol": null }, range: [4, 5.6] },
  { key: "insulin", label: "Açlık insülini", group: "Şeker metabolizması", unit: "µIU/mL", units: { "µIU/mL": 1, "pmol/L": 1 / 6 }, range: [2, 25] },
  // Lipidler
  { key: "totalChol", label: "Total kolesterol", group: "Lipidler", unit: "mg/dL", units: { "mg/dL": 1, "mmol/L": 38.67 }, range: [0, 200] },
  { key: "ldl", label: "LDL kolesterol", group: "Lipidler", unit: "mg/dL", units: { "mg/dL": 1, "mmol/L": 38.67 }, range: [0, 130] },
  { key: "hdl", label: "HDL kolesterol", group: "Lipidler", unit: "mg/dL", units: { "mg/dL": 1, "mmol/L": 38.67 }, range: [40, 100] },
  { key: "triglycerides", label: "Trigliserid", group: "Lipidler", unit: "mg/dL", units: { "mg/dL": 1, "mmol/L": 88.57 }, range: [0, 150] },
  // Kan sayımı ve demir
  { key: "hemoglobin", label: "Hemoglobin", group: "Kan sayımı ve demir", unit: "g/dL", units: { "g/dL": 1, "g/L": 0.1 }, range: [12, 17.5] },
  { key: "ferritin", label: "Ferritin", group: "Kan sayımı ve demir", unit: "ng/mL", units: { "ng/mL": 1, "µg/L": 1 }, range: [15, 300] },
  // Vitamin ve hormon
  { key: "vitaminD", label: "25-OH D vitamini", group: "Vitamin ve hormon", unit: "ng/mL", units: { "ng/mL": 1, "nmol/L": 1 / 2.496 }, range: [20, 100] },
  { key: "b12", label: "B12 vitamini", group: "Vitamin ve hormon", unit: "pg/mL", units: { "pg/mL": 1, "pmol/L": 1.355 }, range: [200, 900] },
  { key: "tsh", label: "TSH", group: "Vitamin ve hormon", unit: "mIU/L", units: { "mIU/L": 1, "µIU/mL": 1 }, range: [0.4, 4.0] },
  // Karaciğer ve böbrek
  { key: "alt", label: "ALT", group: "Karaciğer", unit: "U/L", units: { "U/L": 1 }, range: [0, 40] },
  { key: "ast", label: "AST", group: "Karaciğer", unit: "U/L", units: { "U/L": 1 }, range: [0, 40] },
  { key: "uricAcid", label: "Ürik asit", group: "Böbrek", unit: "mg/dL", units: { "mg/dL": 1, "µmol/L": 1 / 59.48 }, range: [2.4, 7.0] },
  // Elektrolit (yüksek potasyum nabzı yavaşlatabilir)
  { key: "potassium", label: "Potasyum", group: "Böbrek", unit: "mmol/L", units: { "mmol/L": 1, "mEq/L": 1 }, range: [3.5, 5.1] },
];

// İngilizce adlar ve grup adları
const EN_LABELS = {
  albumin: "Albumin", creatinine: "Creatinine", glucose: "Fasting glucose", crp: "CRP (preferably hs-CRP)", lymphocytePct: "Lymphocytes %",
  mcv: "MCV", rdw: "RDW (RDW-CV)", alp: "Alkaline phosphatase (ALP)", wbc: "White blood cells (WBC)", hba1c: "HbA1c", insulin: "Fasting insulin",
  totalChol: "Total cholesterol", ldl: "LDL cholesterol", hdl: "HDL cholesterol", triglycerides: "Triglycerides", hemoglobin: "Hemoglobin",
  ferritin: "Ferritin", vitaminD: "25-OH vitamin D", b12: "Vitamin B12", tsh: "TSH", alt: "ALT", ast: "AST", uricAcid: "Uric acid", potassium: "Potassium",
};
const EN_GROUPS = {
  "PhenoAge paneli": "PhenoAge panel", "Şeker metabolizması": "Glucose metabolism", Lipidler: "Lipids", "Kan sayımı ve demir": "Blood count and iron",
  "Vitamin ve hormon": "Vitamins and hormones", "Karaciğer": "Liver", "Böbrek": "Kidney",
};
// Hata mesajlarında geçen test adları da çevrilsin
Object.assign(require("./i18n").EN, Object.fromEntries(LAB_CATALOG.map((m) => [m.label, EN_LABELS[m.key]])));

/** Katalog, istenen dilde ad ve grup adıyla (key ve birimler aynı kalır) */
const labCatalog = (lang = "tr") => (lang === "en"
  ? LAB_CATALOG.map((m) => ({ ...m, label: EN_LABELS[m.key], group: EN_GROUPS[m.group] || m.group, groupKey: m.group }))
  : LAB_CATALOG.map((m) => ({ ...m, groupKey: m.group })));

const BY_KEY = Object.fromEntries(LAB_CATALOG.map((m) => [m.key, m]));
// Fizyolojik olarak mümkün değerlerin dışını reddet (yanlış birim seçimini yakalar)
const PLAUSIBLE = {
  albumin: [10, 70], creatinine: [10, 2000], glucose: [1, 50], crp: [0, 500], lymphocytePct: [0, 100], mcv: [50, 140],
  rdw: [8, 35], alp: [5, 2000], wbc: [0.5, 100], hba1c: [3, 20], insulin: [0, 500], totalChol: [50, 600], ldl: [10, 500],
  hdl: [5, 200], triglycerides: [10, 5000], hemoglobin: [3, 25], ferritin: [1, 10000], vitaminD: [1, 200], b12: [50, 5000],
  tsh: [0.001, 150], alt: [1, 5000], ast: [1, 5000], uricAcid: [0.5, 20], potassium: [1.5, 10],
};

/** { key: { value, unit } } → { key: kanonik değer } */
function normalizeLabValues(input) {
  const out = {};
  for (const [key, raw] of Object.entries(input || {})) {
    const meta = BY_KEY[key];
    if (!meta || raw == null || raw === "") continue;
    const obj = typeof raw === "object" ? raw : { value: raw, unit: meta.unit };
    const value = Number(String(obj.value).replace(",", "."));
    if (!Number.isFinite(value)) throw new UserError("{label}: geçerli bir sayı gir.", { label: meta.label });
    const unit = obj.unit || meta.unit;
    let canonical;
    if (key === "hba1c" && unit === "mmol/mol") canonical = value / 10.929 + 2.15; // IFCC → NGSP
    else {
      const f = meta.units[unit];
      if (f == null) throw new UserError("{label}: \"{unit}\" birimi desteklenmiyor.", { label: meta.label, unit });
      canonical = value * f;
    }
    const [lo, hi] = PLAUSIBLE[key];
    if (canonical < lo || canonical > hi) throw new UserError("{label}: {value} {unit} olağandışı görünüyor. Birimi kontrol et.", { label: meta.label, value, unit });
    out[key] = Math.round(canonical * 1000) / 1000;
  }
  if (!Object.keys(out).length) throw new UserError("En az bir kan değeri gir.");
  return out;
}

function flag(key, value) {
  const meta = BY_KEY[key];
  if (!meta) return null;
  const [lo, hi] = meta.range;
  return value < lo ? "low" : value > hi ? "high" : "normal";
}

/** Son tahlillerden her değerin en yenisi ve PhenoAge için tam panelin tarihi */
function latestLabs(labs, { within = 365, today = new Date() } = {}) {
  const sorted = [...labs].sort((a, b) => b.date.localeCompare(a.date));
  const latest = {};
  for (const lab of sorted) {
    const ageDays = (today - Date.parse(lab.date)) / 86400000;
    if (ageDays > within) continue;
    for (const [k, v] of Object.entries(lab.values)) if (!(k in latest)) latest[k] = { value: v, date: lab.date };
  }
  return latest;
}

module.exports = { labCatalog, LAB_CATALOG, normalizeLabValues, flag, latestLabs };
