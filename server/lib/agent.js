"use strict";

// Ortak sohbet ajanı: Claude ile araç kullanan çok adımlı sohbet, sohbet geçmişi, günlük sınır.
// Beslenme koçu ve Ask Biyokart bunu kendi sistem istemi ve araçlarıyla kullanır.
// Geçmiş yalnızca sona eklenir (önceki turlar asla düzenlenmez); hata ya da ret olursa o tur kaydedilmez.

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const Anthropic = require("@anthropic-ai/sdk");
const { UserError } = require("./ingest");
const { t } = require("./i18n");

// Uygulama dili her kullanıcı mesajının başına etiket olarak eklenir; sistem istemi sabit kalır (önbellek)
const langTag = (lang) => (lang === "en" ? "[App language: English]" : "[Uygulama dili: Türkçe]");

const MODEL = "claude-opus-5-5";
const MAX_TOOL_ROUNDS = 8;
const MAX_TURNS_PER_CONVERSATION = 40;

class ChatAgent {
  /**
   * @param name       veri klasörü adı (data/<name>/<userId>.json)
   * @param systemPrompt sabit sistem istemi (önbelleğe alınır; kişiye özel bilgi içermez)
   * @param tools      Claude araç tanımları
   * @param dailyLimit kullanıcı başına günlük mesaj sınırı
   * @param client     Anthropic istemcisi (testlerde sahte istemci verilebilir)
   */
  constructor({ dataDir, client, name, systemPrompt, tools, dailyLimit }) {
    this.dir = path.join(dataDir, name);
    fs.mkdirSync(this.dir, { recursive: true });
    this.client = client || null;
    this.systemPrompt = systemPrompt;
    this.tools = tools;
    this.dailyLimit = dailyLimit;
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
    if (count >= this.dailyLimit) throw new UserError("Bugünkü mesaj sınırına ({n}) ulaştın. Yarın devam edebilirsin.", { n: this.dailyLimit });
    this.usage.set(userId, { day, count: count + 1 });
  }

  /** Alt sınıflar araç adını çalıştırılacak işe çevirir */
  async runTool(name, input, handlers) {
    const fn = handlers[name];
    if (!fn) throw new UserError("Bilinmeyen araç: {name}", { name });
    return fn(input);
  }

  /**
   * Bir kullanıcı mesajını işler, araç döngüsünü tamamlar ve yanıtı döner.
   * Araç çıktısındaki { proposal } nesneleri yanıtla birlikte arayüze iletilir.
   */
  async chat(userId, { conversationId, text, lang = "tr" }, handlers) {
    if (!this.enabled) throw new UserError("Bu özellik bu sunucuda yapılandırılmadı (ANTHROPIC_API_KEY eksik).");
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

    const messages = [...conv.messages, { role: "user", content: `${langTag(lang)}\n${message}` }];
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
        system: [{ type: "text", text: this.systemPrompt }],
        tools: this.tools,
        messages,
      });

      if (res.stop_reason === "refusal") {
        reply = t(lang, "Bu isteğe yanıt veremiyorum. Sorunu farklı şekilde sorabilirsin.");
        return this.finish(userId, data, conv, null, message, reply, proposals);
      }

      messages.push({ role: "assistant", content: res.content });
      const out = res.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();

      if (res.stop_reason === "pause_turn") continue;
      if (res.stop_reason !== "tool_use") {
        reply = out || reply;
        if (res.stop_reason === "max_tokens") reply += `\n\n${t(lang, "(Yanıt uzunluk sınırında kesildi.)")}`;
        return this.finish(userId, data, conv, messages, message, reply, proposals);
      }

      // Aynı yanıttaki tüm araç çağrılarını çalıştır, sonuçları tek kullanıcı mesajında döndür
      const results = [];
      for (const block of res.content.filter((b) => b.type === "tool_use")) {
        let content;
        let isError = false;
        try {
          const result = await this.runTool(block.name, block.input || {}, handlers);
          if (result && result.proposal) proposals.push(result.proposal);
          content = JSON.stringify(result);
        } catch (err) {
          isError = true;
          content = err instanceof UserError ? err.message : "Araç çalıştırılırken hata oluştu.";
        }
        results.push({ type: "tool_result", tool_use_id: block.id, content, ...(isError ? { is_error: true } : {}) });
      }
      messages.push({ role: "user", content: results });
    }
    reply = t(lang, "Yanıtı tamamlayamadım; lütfen sorunu biraz daha daraltarak tekrar sor.");
    return this.finish(userId, data, conv, messages, message, reply, proposals);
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

module.exports = { ChatAgent, MODEL };
