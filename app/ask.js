// Ask Biyokart: kullanıcının kendi verisini açıklayan asistan (Pro) ve herkese açık kavram sözlüğü.
// Her ekrandaki "?" düğmesi (data-ask-topic) kavramın kaynaklı tanımını açar; Pro üyeler
// tek dokunuşla kendi değerlerinin yorumunu ister.
(() => {
  "use strict";

  const B = window.Biyokart;
  if (!B) return;
  const { api, toast, esc, icon } = B;
  const $ = (sel, root = document) => root.querySelector(sel);
  const dialog = $("#ask");
  const body = $("#ask-body");
  const form = $("#ask-form");
  const input = $("#ask-input");
  const S = { status: null, glossary: null, conv: null, busy: false };

  const TOPIC_QUESTION = {
    hrv: "HRV nedir, benim HRV değerim ne anlama geliyor?",
    vo2: "VO₂ maks nedir, benimki yaşıma göre nasıl?",
    cardioFitness: "Kardiyo fitness nedir, benim düzeyim ne?",
    rhr: "Dinlenik nabzım ne anlama geliyor?",
    spo2: "Gece kan oksijenim nasıl?",
    resp: "Solunum hızım ne anlama geliyor?",
    sleepStages: "Uyku evrelerim nasıl?",
    sleepDuration: "Uyku sürem yeterli mi?",
    sleepEfficiency: "Uyku verimliliğim nasıl?",
    sleepRegularity: "Uyku düzenim nasıl?",
    biologicalAge: "Biyolojik yaşım nasıl hesaplandı, neyi iyileştirebilirim?",
    energyBank: "Enerji bankam bugün neden bu seviyede?",
  };
  const QUICK = [
    ["Uykumu değerlendir", "Son iki haftalık uykumu değerlendirir misin?"],
    ["HRV nedir?", TOPIC_QUESTION.hrv],
    ["VO₂ maks nedir?", TOPIC_QUESTION.vo2],
    ["Kardiyo fitness nedir?", TOPIC_QUESTION.cardioFitness],
    ["Enerjim neden böyle?", TOPIC_QUESTION.energyBank],
    ["Biyolojik yaşım", TOPIC_QUESTION.biologicalAge],
  ];
  const TOPIC_CHIPS = ["hrv", "vo2", "cardioFitness", "rhr", "sleepStages", "sleepRegularity", "spo2", "energyBank"];

  async function ensureStatus() {
    // Pro olmayanlarda her açılışta yenile: bu arada Pro'ya geçmiş olabilir
    if (!S.status || !S.status.pro) S.status = await api("/api/ask");
    if (!S.glossary) S.glossary = (await api("/api/glossary")).glossary;
  }

  async function open({ topic = null, question = null } = {}) {
    if (!dialog.open) dialog.showModal();
    try { await ensureStatus(); } catch (err) { body.innerHTML = `<div class="empty"><h3>Açılamadı</h3><p>${esc(err.message)}</p></div>`; return; }
    if (topic) return showTopic(topic);
    if (!S.status.pro) return showPaywall();
    if (!S.status.enabled) return showDisabled();
    if (S.conv) renderConv(); else showHome();
    if (question) send(question);
  }

  function setComposer(on) {
    form.hidden = !on;
    $("#ask-new").hidden = !(on && S.conv);
  }

  // ---------- Ekranlar ----------
  function showHome() {
    S.conv = null;
    setComposer(true);
    const convs = S.status.conversations || [];
    body.innerHTML = `<div class="ask__home">
      <div class="coach__welcome">
        <span class="coach__avatar">${icon("spark")}</span>
        <h3>Verilerin hakkında ne merak ediyorsun?</h3>
        <p>Saatinin ölçtüğü her şeyi senin kendi değerlerinle açıklarım. Uykunu da değerlendirebilirim.</p>
        <div class="suggest">${QUICK.map(([l, q]) => `<button class="chip" type="button" data-ask-q="${esc(q)}">${esc(l)}</button>`).join("")}</div>
      </div>
      ${topicChipsHtml()}
      ${convs.length ? `<div class="ask__history"><h4>Önceki sorular</h4><ul>${convs.slice(0, 6).map((c) => `<li><button class="link-btn" type="button" data-ask-conv="${esc(c.id)}">${esc(c.title)}</button><button class="icon-btn" type="button" data-ask-del="${esc(c.id)}" aria-label="Sil">${icon("trash")}</button></li>`).join("")}</ul></div>` : ""}
    </div>`;
    input.focus();
  }

  function topicChipsHtml() {
    return `<div class="ask__topics"><h4>Kavramlar</h4><div class="ask__topic-grid">${TOPIC_CHIPS.map((k) => `<button type="button" class="ask__topic" data-ask-topic="${k}"><strong>${esc(S.glossary[k].title)}</strong><span>${esc(S.glossary[k].short)}</span></button>`).join("")}</div></div>`;
  }

  function showTopic(key) {
    const g = S.glossary[key];
    if (!g) return showHome();
    setComposer(Boolean(S.status.pro && S.status.enabled));
    $("#ask-new").hidden = false;
    body.innerHTML = `<article class="term">
      <span class="eyebrow-sm">Kavram</span>
      <h3>${esc(g.title)}</h3>
      <p class="term__short">${esc(g.short)}</p>
      <p>${esc(g.body)}</p>
      <h4>Nasıl ölçülür</h4><p>${esc(g.measured)}</p>
      <h4>Nasıl yorumlanır</h4><p>${esc(g.read)}</p>
      ${g.sources.length ? `<p class="term__sources">Kaynak: ${g.sources.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.short)}</a>`).join(" · ")}</p>` : ""}
      <div class="term__cta">
        ${S.status.pro && S.status.enabled
          ? `<button class="btn btn--primary" type="button" data-ask-q="${esc(TOPIC_QUESTION[key])}">${icon("spark")}Benim değerimi yorumla</button>`
          : S.status.pro
            ? `<p class="muted-note">Kişisel yorum bu sunucuda kapalı (ANTHROPIC_API_KEY).</p>`
            : `<div class="term__upsell">${icon("spark")}<div><strong>Kendi değerlerinin yorumu Pro'da</strong><span>Ask Biyokart bu kavramı senin verilerinle açıklar, uykunu değerlendirir.</span></div><button class="btn btn--primary btn--sm" type="button" data-goto-pro>Pro'ya bak</button></div>`}
      </div>
    </article>`;
  }

  function showPaywall() {
    setComposer(false);
    body.innerHTML = `<div class="paywall ask__paywall">
      <span class="tag">Biyokart Pro</span>
      <h2>Verilerini sana anlatan asistan</h2>
      <p>HRV, VO₂ maks, kardiyo fitness, uyku evreleri… Ask Biyokart her ölçünün ne olduğunu ve senin değerinin ne anlama geldiğini, kaynaklarıyla açıklar.</p>
      <ul class="paywall__list">
        <li>${icon("check")}Her kavram senin kendi değerlerin ve eğilimlerinle</li>
        <li>${icon("check")}Kılavuzlara göre uyku değerlendirmesi: süre, düzen, verimlilik, evreler</li>
        <li>${icon("check")}Enerji bankanın ve biyolojik yaşının nedenleri</li>
      </ul>
      <button class="btn btn--primary" type="button" data-goto-pro>Pro'ya geç</button>
      <p class="muted-note">Kavramların genel açıklamaları herkese açık:</p>
    </div>${topicChipsHtml()}`;
  }

  function showDisabled() {
    setComposer(false);
    body.innerHTML = `<div class="empty"><h3>Ask Biyokart bu sunucuda kapalı</h3><p>Çalışması için sunucu yöneticisinin <code>ANTHROPIC_API_KEY</code> tanımlaması gerekiyor. Kavramların açıklamaları yine açık.</p></div>${topicChipsHtml()}`;
  }

  // ---------- Sohbet ----------
  const msgHtml = (m) => (m.role === "user"
    ? `<div class="msg msg--user"><p>${esc(m.text)}</p></div>`
    : `<div class="msg msg--bot"><span class="coach__avatar">${icon("spark")}</span><div class="msg__body">${B.md(m.text)}</div></div>`);

  function renderConv() {
    setComposer(true);
    body.innerHTML = `<div class="ask__log" id="ask-log">${S.conv.display.map(msgHtml).join("")}</div>`;
    body.scrollTop = body.scrollHeight;
  }

  async function send(text) {
    text = String(text || "").trim();
    if (!text || S.busy) return;
    if (!S.status?.pro) return showPaywall();
    if (!S.conv) S.conv = { id: null, display: [] };
    S.conv.display.push({ role: "user", text });
    renderConv();
    $("#ask-log").insertAdjacentHTML("beforeend", `<div class="msg msg--bot msg--typing"><span class="coach__avatar">${icon("spark")}</span><div class="msg__body"><span class="typing"><i></i><i></i><i></i></span><small>Verilerine bakıyorum…</small></div></div>`);
    body.scrollTop = body.scrollHeight;
    input.value = "";
    grow();
    S.busy = true;
    $("#ask-send").disabled = true;
    try {
      const r = await api("/api/ask/chat", { method: "POST", body: { conversationId: S.conv.id, text } });
      const isNew = !S.conv.id;
      S.conv.id = r.conversationId;
      S.conv.display.push({ role: "assistant", text: r.reply });
      if (isNew) S.status.conversations = [{ id: r.conversationId, title: text.slice(0, 60) }, ...(S.status.conversations || [])];
      renderConv();
    } catch (err) {
      S.conv.display.pop();
      if (!S.conv.display.length) S.conv = null;
      if (S.conv) renderConv(); else showHome();
      input.value = text;
      toast(err.message, "error");
    } finally {
      S.busy = false;
      $("#ask-send").disabled = false;
      input.focus();
    }
  }

  function grow() { input.style.height = "auto"; input.style.height = `${Math.min(140, input.scrollHeight)}px`; }

  // ---------- Olaylar ----------
  form.addEventListener("submit", (e) => { e.preventDefault(); send(input.value); });
  input.addEventListener("input", grow);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(input.value); }
  });
  $("#ask-new").addEventListener("click", () => showHome());
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });

  document.addEventListener("click", async (e) => {
    const t = e.target;
    if (t.closest("[data-ask-open]")) { e.preventDefault(); open(); return; }
    const topic = t.closest("[data-ask-topic]");
    if (topic) { e.preventDefault(); e.stopPropagation(); open({ topic: topic.dataset.askTopic }); return; }
    const q = t.closest("[data-ask-q]");
    if (q) { if (!S.conv || q.closest(".term")) S.conv = null; send(I18N.t(q.dataset.askQ)); return; }
    const conv = t.closest("[data-ask-conv]");
    if (conv) {
      try { S.conv = (await api(`/api/ask/${encodeURIComponent(conv.dataset.askConv)}`)).conversation; renderConv(); } catch (err) { toast(err.message, "error"); }
      return;
    }
    const del = t.closest("[data-ask-del]");
    if (del) {
      try {
        await api(`/api/ask/${encodeURIComponent(del.dataset.askDel)}`, { method: "DELETE" });
        S.status.conversations = S.status.conversations.filter((c) => c.id !== del.dataset.askDel);
        showHome();
      } catch (err) { toast(err.message, "error"); }
      return;
    }
    if (t.closest("[data-goto-pro]")) { dialog.close(); B.showView("nutrition"); }
  });

  // Beslenme ekranında koçun kendi sohbet kutusu var; düğme onun üstüne binmesin
  const fab = $("#ask-fab");
  document.addEventListener("bk:view", (e) => { fab.hidden = e.detail === "nutrition"; });
  fab.hidden = B.state.view === "nutrition";

  // Pro satın alınınca durum yenilensin
  document.addEventListener("bk:user", () => { S.status = null; });

  // Uygulamadaki "Ask Biyokart" kısayolu: /panel#sor
  if (location.hash === "#sor") {
    history.replaceState(null, "", "/panel");
    document.addEventListener("bk:user", () => open(), { once: true });
  }
})();
