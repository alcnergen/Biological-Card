"use strict";

// Ücretli beslenme koçu: Claude ile çok adımlı sohbet. Kullanıcının sağlık verisini, kan
// tahlillerini ve bulgularını araçlarla okur; diyetisyen randevusunu yalnızca ÖNERİR,
// randevuyu kullanıcı arayüzde onaylayınca sunucu oluşturur.

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const Anthropic = require("@anthropic-ai/sdk");
const { UserError } = require("./ingest");

const MODEL = "claude-opus-5-5";
const MAX_TOOL_ROUNDS = 8;
const DAILY_LIMIT = Number(process.env.NUTRITION_DAILY_LIMIT || 60);
const MAX_TURNS_PER_CONVERSATION = 40;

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
- Önce list_dietitian_slots ile uygun saatlere bak, kullanıcıya birkaç seçenek sun. Kullanıcı bir saat seçerse propose_appointment ile öneriyi oluştur. Randevuyu kullanıcı ekrandaki butonla onaylar; sen randevu oluşturmuş gibi konuşma.`;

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

class NutritionCoach {
  /**
   * @param client Anthropic istemcisi (testlerde sahte istemci verilebilir)
   */
  constructor({ dataDir, client }) {
    this.dir = path.join(dataDir, "nutrition");
    fs.mkdirSync(this.dir, { recursive: true });
    this.client = client || null;
    this.usage = new Map(); // userId → { day, count }
  }

  get enabled() {
    if (this.client) return true;
    if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) {
      this.client = new Anthropic();
      return true;
    }
    return false;
  }

  file(userId) {
    if (!/^[\w-]+$/.test(userId)) throw new Error("Geçersiz kullanıcı");
    return path.join(this.dir, `${userId}.json`);
  }

  load(userId) {
    try { return JSON.parse(fs.readFileSync(this.file(userId), "utf8")); } catch { return { conversations: {} }; }
  }

  save(userId, data) {
    const f = this.file(userId);
    fs.writeFileSync(`${f}.tmp`, JSON.stringify(data));
    fs.renameSync(`${f}.tmp`, f);
  }

  list(userId) {
    return Object.values(this.load(userId).conversations)
      .map(({ id, title, createdAt, updatedAt }) => ({ id, title, createdAt, updatedAt }))
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }

  get(userId, id) {
    const c = this.load(userId).conversations[id];
    if (!c) throw new UserError("Sohbet bulunamadı.");
    return { id: c.id, title: c.title, createdAt: c.createdAt, display: c.display };
  }

  remove(userId, id) {
    const data = this.load(userId);
    if (!data.conversations[id]) return false;
    delete data.conversations[id];
    this.save(userId, data);
    return true;
  }

  checkQuota(userId) {
    const day = new Date().toISOString().slice(0, 10);
    const u = this.usage.get(userId);
    const count = u && u.day === day ? u.count : 0;
    if (count >= DAILY_LIMIT) throw new UserError(`Bugünkü mesaj sınırına (${DAILY_LIMIT}) ulaştın. Yarın devam edebilirsin.`);
    this.usage.set(userId, { day, count: count + 1 });
  }

  /**
   * Bir kullanıcı mesajını işler, araç döngüsünü tamamlar ve yanıtı döner.
   * @param tools { summary(), labs(), findings(), slots(daysAhead), propose(expertId, start, reason) }
   */
  async chat(userId, { conversationId, text }, tools) {
    if (!this.enabled) throw new UserError("Beslenme koçu bu sunucuda yapılandırılmadı (ANTHROPIC_API_KEY eksik).");
    const message = String(text || "").trim().slice(0, 4000);
    if (!message) throw new UserError("Bir mesaj yaz.");
    this.checkQuota(userId);

    const data = this.load(userId);
    let conv = conversationId ? data.conversations[conversationId] : null;
    if (conversationId && !conv) throw new UserError("Sohbet bulunamadı.");
    if (!conv) {
      conv = { id: crypto.randomUUID(), title: message.slice(0, 60), createdAt: new Date().toISOString(), messages: [], display: [] };
    }
    if (conv.display.filter((d) => d.role === "user").length >= MAX_TURNS_PER_CONVERSATION) {
      throw new UserError("Bu sohbet çok uzadı. Yeni bir sohbet başlat; verilerin yeni sohbette de okunur.");
    }

    // Geçmiş yalnızca sona eklenir (önceki turlar asla düzenlenmez); hata olursa bu tur kaydedilmez
    const messages = [...conv.messages, { role: "user", content: message }];
    const proposals = [];
    let reply = "";

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const res = await this.client.beta.messages.create({
        model: MODEL,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        // Güvenlik sınıflandırıcısı reddederse istek sunucu tarafında uygun modele yönlendirilir
        fallbacks: "default",
        output_config: { effort: "medium" },
        cache_control: { type: "ephemeral" },
        system: [{ type: "text", text: SYSTEM_PROMPT }],
        tools: TOOLS,
        messages,
      });

      if (res.stop_reason === "refusal") {
        reply = "Bu isteğe yanıt veremiyorum. Sorunu farklı şekilde sorabilir ya da diyetisyenle görüşebilirsin.";
        // Yanıtlanmamış turu kaydetme: konuşma bir önceki geçerli noktada kalır
        return this.finish(userId, data, conv, null, message, reply, proposals);
      }

      messages.push({ role: "assistant", content: res.content });
      const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();

      if (res.stop_reason === "pause_turn") continue;
      if (res.stop_reason !== "tool_use") {
        reply = text || reply;
        if (res.stop_reason === "max_tokens") reply += "\n\n(Yanıt uzunluk sınırında kesildi.)";
        return this.finish(userId, data, conv, messages, message, reply, proposals);
      }

      // Aynı yanıttaki tüm araç çağrılarını çalıştır, sonuçları tek kullanıcı mesajında döndür
      const results = [];
      for (const block of res.content.filter((b) => b.type === "tool_use")) {
        let content;
        let isError = false;
        try {
          const out = await this.runTool(block.name, block.input || {}, tools);
          if (out && out.proposal) proposals.push(out.proposal);
          content = JSON.stringify(out);
        } catch (err) {
          isError = true;
          content = err instanceof UserError ? err.message : "Araç çalıştırılırken hata oluştu.";
        }
        results.push({ type: "tool_result", tool_use_id: block.id, content, ...(isError ? { is_error: true } : {}) });
      }
      messages.push({ role: "user", content: results });
    }
    reply = "Yanıtı tamamlayamadım; lütfen sorunu biraz daha daraltarak tekrar sor.";
    return this.finish(userId, data, conv, messages, message, reply, proposals);
  }

  async runTool(name, input, tools) {
    switch (name) {
      case "get_health_summary": return tools.summary();
      case "get_lab_results": return tools.labs();
      case "get_clinical_findings": return tools.findings();
      case "list_dietitian_slots": return tools.slots(Math.min(28, Math.max(1, Number(input.days_ahead) || 7)));
      case "propose_appointment": return tools.propose(String(input.expert_id), String(input.start), String(input.reason || ""));
      default: throw new UserError(`Bilinmeyen araç: ${name}`);
    }
  }

  finish(userId, data, conv, messages, userText, reply, proposals) {
    const now = new Date().toISOString();
    if (messages) conv.messages = messages;
    conv.display.push({ role: "user", text: userText, at: now });
    conv.display.push({ role: "assistant", text: reply, proposals, at: now });
    conv.updatedAt = now;
    data.conversations[conv.id] = conv;
    this.save(userId, data);
    return { conversationId: conv.id, reply, proposals };
  }
}

module.exports = { NutritionCoach, SYSTEM_PROMPT, TOOLS, MODEL };
