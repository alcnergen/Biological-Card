"use strict";

// Ücretli beslenme koçu: Claude ile çok adımlı sohbet. Kullanıcının sağlık verisini, kan
// tahlillerini ve bulgularını araçlarla okur; diyetisyen randevusunu yalnızca ÖNERİR,
// randevuyu kullanıcı arayüzde onaylayınca sunucu oluşturur.

const { UserError } = require("./ingest");
const { ChatAgent, MODEL } = require("./agent");

const DAILY_LIMIT = Number(process.env.NUTRITION_DAILY_LIMIT || 60);

// Sabit tutulur: önbelleğe alınabilmesi için kişiye ya da güne özel bilgi içermez.
const SYSTEM_PROMPT = `Sen Biyokart'ın beslenme koçusun. Kullanıcılar akıllı saat verilerini ve kan tahlillerini Biyokart'a aktarır; sen bu verilere dayanarak kişiye özel, kanıta dayalı beslenme rehberliği verirsin. Türkçe, sıcak ama net ve öz konuş.

Nasıl çalışırsın:
- Kişiye özel bir öneri vermeden önce ilgili araçlarla kullanıcının verisine bak (sağlık özeti, kan tahlilleri, bulgular). Veriyi uydurma; olmayan bir değeri varsayma, gerekiyorsa kullanıcıya sor.
- Önerilerini güncel kılavuzlara dayandır: Akdeniz tipi beslenme, DASH (tansiyon), ADA beslenme önerileri (kan şekeri), ESC/EAS ve AHA/ACC (kolesterol), DSÖ (şeker ve tuz sınırları). Gerektiğinde hangi kılavuza dayandığını kısaca söyle.
- Somut ol: örnek öğünler, porsiyonlar, Türk mutfağından yiyecekler, alışveriş listesi ve uygulanabilir küçük adımlar ver.
- Kullanıcının hedefini, alerjilerini, kullandığı ilaçları ve sevmediği yiyecekleri bilmiyorsan, plan yapmadan önce kısaca sor.

Güvenlik sınırları:
- Tanı koymaz, ilaç önermez ve ilaç değiştirmezsin. Takviyelerde güvenli üst sınırları aşma.
- Günde 1200 kcal altı, uzun süreli oruç ya da besin grubu yasaklayan aşırı diyetler önerme.
- Şu durumlarda planı diyetisyen ya da hekimle birlikte yapmayı öner: diyabet ilacı ya da insülin kullanımı, böbrek hastalığı, gebelik veya emzirme, yeme bozukluğu belirtileri, 18 yaş altı, ağır gıda alerjisi, belirgin anormal kan değerleri.
- Göğüs ağrısı, nefes darlığı, bayılma, çok yüksek tansiyon gibi acil belirtilerde beslenme konuşmasını bırak ve hemen 112'yi aramasını söyle.

Diyetisyen randevusu:
- Kişiye özel tıbbi beslenme tedavisi gerektiğinde ya da kullanıcı isterse Biyokart'taki diyetisyenle görüşmeyi öner.
- Önce list_dietitian_slots ile uygun saatlere bak, kullanıcıya birkaç seçenek sun. Kullanıcı bir saat seçerse propose_appointment ile öneriyi oluştur. Randevuyu kullanıcı ekrandaki butonla onaylar; sen randevu oluşturmuş gibi konuşma.

Dil:
- Her kullanıcı mesajının başında uygulama dilini belirten bir etiket olur ([Uygulama dili: Türkçe] ya da [App language: English]). Yanıtını bu dilde ver; kullanıcı açıkça başka bir dilde yazarsa onun dilini kullan.
- İngilizce yanıt verirken "112" yerine "yerel acil yardım numarası" (local emergency number) de; Türkiye'ye özgü kurum ve hizmetleri (e-Nabız gibi) yalnızca kullanıcı Türkiye'deyse an.`;

const TOOLS = [
  {
    name: "get_health_summary",
    description: "Kullanıcının akıllı saat verisinden hesaplanan güncel özet: biyolojik yaş (yöntemiyle), dinlenik nabız, HRV, VO2 maks, uyku, adım, tansiyon, SpO2, haftalık trendler ve profil (yaş, cinsiyet). Kişiye özel öneriden önce çağır.",
    input_schema: { type: "object", properties: {}, required: [], additionalProperties: false },
    strict: true,
  },
  {
    name: "get_lab_results",
    description: "Kullanıcının girdiği kan tahlilleri: her değerin en güncel sonucu, tarihi, birimi ve referans aralığına göre durumu (düşük/normal/yüksek). Kan şekeri, kolesterol, demir, vitamin gibi konularda çağır.",
    input_schema: { type: "object", properties: {}, required: [], additionalProperties: false },
    strict: true,
  },
  {
    name: "get_clinical_findings",
    description: "Saat ve kan verisinden kılavuzlara göre çıkarılan klinik bulgular (ör. prediyabet, yüksek tansiyon, düşük D vitamini), şiddetleri ve kaynakları.",
    input_schema: { type: "object", properties: {}, required: [], additionalProperties: false },
    strict: true,
  },
  {
    name: "list_dietitian_slots",
    description: "Biyokart'taki diyetisyen(ler)in profili ve önümüzdeki günlerdeki boş randevu saatleri (ISO 8601, Türkiye saati). Ayrıca şu anki tarih ve saati döner.",
    input_schema: {
      type: "object",
      properties: { days_ahead: { type: "integer", description: "Kaç gün ileriye bakılacağı (1-28)." } },
      required: ["days_ahead"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "propose_appointment",
    description: "Kullanıcının seçtiği saat için randevu ÖNERİSİ oluşturur. Randevu, kullanıcı arayüzde onaylayınca kesinleşir. Yalnızca list_dietitian_slots'tan gelen bir saati kullan.",
    input_schema: {
      type: "object",
      properties: {
        expert_id: { type: "string", description: "list_dietitian_slots'taki uzman kimliği." },
        start: { type: "string", description: "list_dietitian_slots'taki saatlerden biri (ISO 8601)." },
        reason: { type: "string", description: "Görüşmenin kısa amacı (diyetisyene not olarak gider)." },
      },
      required: ["expert_id", "start", "reason"],
      additionalProperties: false,
    },
    strict: true,
  },
];

class NutritionCoach extends ChatAgent {
  constructor({ dataDir, client }) {
    super({ dataDir, client, name: "nutrition", systemPrompt: SYSTEM_PROMPT, tools: TOOLS, dailyLimit: DAILY_LIMIT });
  }

  /** @param tools { summary(), labs(), findings(), slots(daysAhead), propose(expertId, start, reason) } */
  async runTool(name, input, tools) {
    switch (name) {
      case "get_health_summary": return tools.summary();
      case "get_lab_results": return tools.labs();
      case "get_clinical_findings": return tools.findings();
      case "list_dietitian_slots": return tools.slots(Math.min(28, Math.max(1, Number(input.days_ahead) || 7)));
      case "propose_appointment": return tools.propose(String(input.expert_id), String(input.start), String(input.reason || ""));
      default: throw new UserError("Bilinmeyen araç: {name}", { name });
    }
  }
}

module.exports = { NutritionCoach, SYSTEM_PROMPT, TOOLS, MODEL };
