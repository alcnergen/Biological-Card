// Biyokart web arayüzü dil desteği (Türkçe kaynak, İngilizce çeviri).
// Sayfadaki metin düğümleri ve öznitelikler sözlükten çevrilir; sonradan eklenen içerik de
// (panelin şablonları, bildirimler) bir gözlemciyle anında çevrilir. Sayı içeren metinler
// "{n} gün" gibi kalıplarla eşleşir. Sözlük: app/i18n-en.js (window.BIYOKART_EN).
(() => {
  "use strict";

  const SUPPORTED = ["tr", "en"];
  const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const cookieLang = (document.cookie.match(/(?:^|;\s*)bk_lang=(\w+)/) || [])[1];
  const navLang = (navigator.languages || [navigator.language || ""]).map((l) => String(l).slice(0, 2).toLowerCase()).find((l) => SUPPORTED.includes(l));
  // Öncelik: bu tarayıcıda seçilen dil → çerez → tarayıcı dili → İngilizce
  let lang = [read("bk_lang"), cookieLang, navLang].find((l) => SUPPORTED.includes(l)) || "en";

  const DICT = window.BIYOKART_EN || { exact: {}, patterns: [] };
  const exact = new Map(Object.entries(DICT.exact || {}));
  // "{n} günlük veri" → /^(.+?) günlük veri$/ ; yer tutucu sırası korunur
  const patterns = (DICT.patterns || []).map(([src, dst]) => {
    const names = [];
    const re = new RegExp(`^${src.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\\?\{(\w+)\\?\}/g, (_, n) => { names.push(n); return "([\\s\\S]+?)"; })}$`);
    return { re, names, dst, literal: src.replace(/\{\w+\}/g, "").length };
  }).sort((a, b) => b.literal - a.literal); // en özgül kalıp önce denenir

  // {n} yer tutucu; çeviride {n|tekil|çoğul} sayıya göre seçilir ("1 reading", "2 readings")
  const fill = (s, params) => s
    .replace(/\{(\w+)\|([^|}]*)\|([^}]*)\}/g, (_, k, one, other) => (params && Number(String(params[k]).replace(/[^\d.-]/g, "")) === 1 ? one : other))
    .replace(/\{(\w+)\}/g, (_, k) => (params && params[k] != null ? params[k] : `{${k}}`));

  /** Tek bir metni çevir (baştaki/sondaki boşluklar korunur) */
  function translateText(text) {
    if (lang === "tr" || !text) return text;
    const m = text.match(/^(\s*)([\s\S]*?)(\s*)$/);
    const core = m[2];
    if (!core) return text;
    const norm = core.replace(/\s+/g, " ");
    let hit = exact.get(norm);
    if (hit == null) {
      for (const p of patterns) {
        const mm = norm.match(p.re);
        if (mm) {
          const vals = {};
          p.names.forEach((n, i) => { const v = mm[i + 1]; vals[n] = exact.get(v) ?? v; });
          hit = fill(p.dst, vals);
          break;
        }
      }
    }
    return hit == null ? text : m[1] + hit + m[3];
  }

  /** Kodda doğrudan kullanılan metinler için: t("Türkçe {n}", { n }) */
  function t(source, params) {
    const filled = fill(source, params);
    if (lang === "tr") return filled;
    const direct = exact.get(source);
    if (direct != null) {
      const tp = params && Object.fromEntries(Object.entries(params).map(([k, v]) => [k, typeof v === "string" ? translateText(v) : v]));
      return fill(direct, tp);
    }
    return translateText(filled);
  }

  const ATTRS = ["placeholder", "aria-label", "title", "alt", "data-tip"];
  const SKIP = new Set(["SCRIPT", "STYLE", "CODE", "PRE"]);

  function translateNode(root) {
    if (lang === "tr" || !root) return;
    if (root.nodeType === 3) {
      if (root.parentNode && root.parentNode.nodeName === "TEXTAREA") return;
      const v = translateText(root.nodeValue);
      if (v !== root.nodeValue) root.nodeValue = v;
      return;
    }
    if (root.nodeType !== 1 || SKIP.has(root.tagName) || root.closest?.("[data-no-i18n]")) return;
    if (root.hasAttribute("data-i18n-html")) {
      const key = root.getAttribute("data-i18n-html");
      const html = (DICT.html || {})[key];
      if (html != null && root.dataset.i18nDone !== "1") { root.innerHTML = html; root.dataset.i18nDone = "1"; }
    }
    for (const a of ATTRS) {
      if (root.hasAttribute(a)) {
        const v = translateText(root.getAttribute(a));
        if (v !== root.getAttribute(a)) root.setAttribute(a, v);
      }
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.nodeType === 1 && (SKIP.has(n.tagName) || n.hasAttribute("data-no-i18n"))) || (n.nodeType === 3 && n.parentNode.nodeName === "TEXTAREA") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    });
    let n = walker.nextNode();
    while (n) {
      if (n.nodeType === 3) {
        const v = translateText(n.nodeValue);
        if (v !== n.nodeValue) n.nodeValue = v;
      } else {
        if (n.hasAttribute("data-i18n-html")) {
          const html = (DICT.html || {})[n.getAttribute("data-i18n-html")];
          if (html != null && n.dataset.i18nDone !== "1") { n.innerHTML = html; n.dataset.i18nDone = "1"; }
        }
        for (const a of ATTRS) {
          if (n.hasAttribute(a)) {
            const v = translateText(n.getAttribute(a));
            if (v !== n.getAttribute(a)) n.setAttribute(a, v);
          }
        }
      }
      n = walker.nextNode();
    }
  }

  function start() {
    document.documentElement.lang = lang;
    // Dil seçici: yalnızca diğer dile geçiş düğmesi görünür
    document.querySelectorAll("[data-lang-only]").forEach((el) => { el.hidden = el.dataset.langOnly !== lang; });
    document.addEventListener("click", (e) => {
      const b = e.target.closest("[data-set-lang]");
      if (b) { e.preventDefault(); setLang(b.dataset.setLang); }
    });
    if (lang === "tr") return;
    document.title = translateText(document.title);
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.content = translateText(meta.content);
    translateNode(document.body);
    new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === "childList") m.addedNodes.forEach(translateNode);
        else if (m.type === "characterData") translateNode(m.target);
        else if (m.type === "attributes") {
          const v = translateText(m.target.getAttribute(m.attributeName));
          if (v !== m.target.getAttribute(m.attributeName)) m.target.setAttribute(m.attributeName, v);
        }
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }

  function setLang(next) {
    if (!SUPPORTED.includes(next)) return;
    try { localStorage.setItem("bk_lang", next); } catch { /* yok say */ }
    document.cookie = `bk_lang=${next}; path=/; max-age=31536000; samesite=lax`;
    if (next !== lang) location.reload();
  }

  const locale = () => (lang === "en" ? "en-US" : "tr-TR");
  const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { return ""; } })();
  // Dil çerezi sunucu tarafındaki ilk yanıtlar (yönlendirmeler, saat görünümü) için de tutulur
  document.cookie = `bk_lang=${lang}; path=/; max-age=31536000; samesite=lax`;

  window.I18N = {
    get lang() { return lang; },
    get locale() { return locale(); },
    tz,
    t,
    translateText,
    translateNode,
    setLang,
    /** Yüzde: Türkçede %58, İngilizcede 58% */
    pct: (v) => (lang === "en" ? `${v}%` : `%${v}`),
    /** API isteklerine eklenecek başlıklar */
    headers: () => ({ "X-Biyokart-Lang": lang, ...(tz ? { "X-Biyokart-TZ": tz } : {}) }),
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
