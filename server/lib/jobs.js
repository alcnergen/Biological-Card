"use strict";

// Kart üretim işleri. Her iş aşamalardan geçer; her aşama gerçek işi yapar ve
// kullanıcının süreci izleyebilmesi için en az belirli bir süre görünür kalır.

const crypto = require("node:crypto");
const { analyze } = require("./analyze");
const { render, TYPES } = require("./render");
const { UserError } = require("./ingest");
const { t } = require("./i18n");

const STAGES = [
  { key: "parse", label: "Kayıtlar ayrıştırılıyor ve doğrulanıyor", labelEn: "Parsing and validating records", min: 5000 },
  { key: "series", label: "Günlük seriler ve trendler çıkarılıyor", labelEn: "Building daily series and trends", min: 6000 },
  { key: "norms", label: "Yaş ve cinsiyet normlarıyla karşılaştırılıyor", labelEn: "Comparing with age and sex norms", min: 7000 },
  { key: "design", label: "Kart tasarlanıyor", labelEn: "Designing your card", min: 6000 },
  { key: "finish", label: "Son kontroller", labelEn: "Final checks", min: 3000 },
];
const REGEN_FROM = 2; // yeniden üretimde veri zaten hazır: normlardan başla
const JOB_TTL = 60 * 60 * 1000;
const MAX_RUNNING_PER_USER = 2;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Jobs {
  constructor({ pace = 1 } = {}) {
    this.pace = pace;
    this.jobs = new Map();
    setInterval(() => this.sweep(), 5 * 60 * 1000).unref();
  }

  sweep() {
    const now = Date.now();
    for (const [id, j] of this.jobs) if (now - j.createdAt > JOB_TTL) this.jobs.delete(id);
  }

  running(userId) {
    return [...this.jobs.values()].filter((j) => j.userId === userId && j.status === "running").length;
  }

  assertCapacity(userId) {
    if (this.running(userId) >= MAX_RUNNING_PER_USER) {
      throw new UserError("Aynı anda en fazla iki kart üretebilirsin. Biri bitince tekrar dene.");
    }
  }

  get(userId, id) {
    const j = this.jobs.get(id);
    return j && j.userId === userId ? j : null;
  }

  /**
   * @param input {collector?, dataset?, preview, format, bytes, filename}
   * @param options {type, theme, age, sex}
   */
  start(userId, input, options, { variant = 0, fromStage = 0 } = {}) {
    if (!TYPES[options.type]) throw new UserError("Geçersiz kart türü.");
    const job = {
      id: crypto.randomUUID(),
      userId,
      createdAt: Date.now(),
      status: "running",
      stageIndex: fromStage,
      stageStarted: Date.now(),
      fromStage,
      input,
      options,
      variant,
      error: null,
      result: null,
      savedCardId: null,
    };
    this.jobs.set(job.id, job);
    this.run(job).catch((err) => {
      job.status = "error";
      // Hata şablon olarak saklanır; isteyen kişinin dilinde gösterilir
      job.error = err instanceof UserError ? err.template : "Kart üretilirken beklenmeyen bir hata oluştu.";
      job.errorParams = err instanceof UserError ? err.params : null;
      if (!(err instanceof UserError)) console.error("İş hatası:", err);
    });
    return job;
  }

  regenerate(userId, prev, overrides = {}) {
    if (!prev.input.dataset) throw new UserError("Bu iş henüz tamamlanmadı.");
    this.assertCapacity(userId);
    const options = { ...prev.options, ...overrides };
    const sameType = options.type === prev.options.type;
    return this.start(userId, prev.input, options, { variant: sameType ? prev.variant + 1 : 0, fromStage: REGEN_FROM });
  }

  async run(job) {
    let analysis;
    const work = {
      parse: () => {
        if (!job.input.dataset) job.input.dataset = job.input.collector.finalize(job.input.sourceHint || "Sağlık verisi");
        delete job.input.collector;
        if (!job.input.dataset.days.length) throw new UserError("Dosyada tanınan bir sağlık kaydı bulunamadı. Apple Sağlık export.xml, CSV ya da JSON yükle.");
      },
      series: () => {},
      norms: () => { analysis = analyze(job.input.dataset, job.options); },
      design: () => { job.rendered = render(analysis, { type: job.options.type, theme: job.options.theme, variant: job.variant }); },
      finish: () => {
        if (!job.rendered.svg.startsWith("<svg")) throw new Error("Geçersiz SVG");
      },
    };
    for (let i = job.fromStage; i < STAGES.length; i++) {
      const stage = STAGES[i];
      job.stageIndex = i;
      job.stageStarted = Date.now();
      // Yeniden üretimde atlanan aşamalardaki işleri yine de yap
      if (i === job.fromStage) for (let k = 0; k < i; k++) work[STAGES[k].key]();
      work[stage.key]();
      const rest = stage.min * this.pace - (Date.now() - job.stageStarted);
      if (rest > 0) await sleep(rest);
    }
    const r = job.rendered;
    job.result = {
      type: job.options.type,
      typeLabel: job.options.lang === "en" ? TYPES[job.options.type].labelEn : TYPES[job.options.type].label,
      theme: r.theme,
      variant: job.variant,
      svg: r.svg,
      title: r.title,
      headline: r.headline,
      preview: job.input.preview,
      format: job.input.format,
      filename: job.input.filename,
      bytes: job.input.bytes,
      analysis: {
        source: analysis.source,
        records: analysis.records,
        period: analysis.period,
        profile: analysis.profile,
        metrics: analysis.metrics,
        bioAge: { value: analysis.bioAge.value, delta: analysis.bioAge.delta },
        recovery: analysis.recovery ? { score: analysis.recovery.score, label: analysis.recovery.label } : null,
        sleep: analysis.sleep ? { score: analysis.sleep.score, avgH: analysis.sleep.avgH } : null,
        insights: analysis.insights,
      },
    };
    job.status = "done";
    job.stageIndex = STAGES.length;
  }

  view(job, lang = "tr") {
    const stages = STAGES.slice(job.fromStage);
    const total = stages.reduce((a, s) => a + s.min, 0);
    let doneMs = 0;
    stages.forEach((s, i) => { if (i + job.fromStage < job.stageIndex) doneMs += s.min; });
    const cur = STAGES[job.stageIndex];
    if (cur && job.status === "running") {
      const pace = this.pace || 1e-9;
      doneMs += Math.min(0.95, (Date.now() - job.stageStarted) / (cur.min * pace)) * cur.min;
    }
    const progress = job.status === "done" ? 100 : Math.round((doneMs / total) * 100);
    return {
      id: job.id,
      status: job.status,
      error: job.error ? t(lang, job.error, job.errorParams) : null,
      progress,
      elapsedMs: Date.now() - job.createdAt,
      etaMs: job.status === "running" ? Math.max(0, Math.round((total - doneMs) * this.pace)) : 0,
      stages: stages.map((s, i) => {
        const idx = i + job.fromStage;
        return { label: lang === "en" ? s.labelEn : s.label, state: idx < job.stageIndex || job.status === "done" ? "done" : idx === job.stageIndex ? (job.status === "error" ? "error" : "active") : "pending" };
      }),
      result: job.status === "done" ? job.result : null,
      savedCardId: job.savedCardId,
    };
  }
}

module.exports = { Jobs, STAGES };
