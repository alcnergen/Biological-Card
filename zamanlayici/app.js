"use strict";
// Aralık: görev bazlı zamanlayıcı. Tüm veriler tarayıcıda (localStorage) tutulur.

const STORE = "aralik.v1";
const MAX_LOG = 3000;
const R = 52, CIRC = 2 * Math.PI * R;

const PRESETS = [
  { name: "Sigara aralığı", emoji: "🚬", color: "#f59e0b", h: 1, m: 0, s: 0, repeat: true },
  { name: "Aralıklı oruç 16:8", emoji: "🍽️", color: "#a78bfa", h: 16, m: 0, s: 0, repeat: false },
  { name: "Kitap okuma", emoji: "📖", color: "#60a5fa", h: 0, m: 30, s: 0, repeat: false },
  { name: "Su iç", emoji: "💧", color: "#22d3ee", h: 1, m: 0, s: 0, repeat: true },
  { name: "Odak (Pomodoro)", emoji: "🎯", color: "#f87171", h: 0, m: 25, s: 0, repeat: false },
  { name: "Esneme molası", emoji: "🧘", color: "#6ee7b7", h: 0, m: 45, s: 0, repeat: true },
];
const EMOJIS = ["⏱️", "🚬", "🍽️", "📖", "💧", "🎯", "🧘", "💊", "🏃", "☕", "😴", "🌱"];
const COLORS = ["#6ee7b7", "#60a5fa", "#a78bfa", "#f472b6", "#f87171", "#f59e0b", "#22d3ee", "#a3e635"];

const $ = (s, r = document) => r.querySelector(s);
// Görünür yükseklik: iPhone ana ekran uygulamasındaki alt boşluk dahil (index.html'deki ölçüm)
const VH = () => innerHeight + (window.__gap || 0);
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

// ---------- Durum ----------
let state = load();
function load() {
  try {
    const d = JSON.parse(localStorage.getItem(STORE));
    if (d && Array.isArray(d.tasks) && Array.isArray(d.logs)) return withDefaults(d);
  } catch {}
  return withDefaults({ tasks: [], logs: [] });
}
function withDefaults(d) {
  d.settings = { theme: "glass", sound: true, vibrate: true, ...(d.settings || {}) };
  // Eski düz Koyu/Açık temalar artık cam temanın koyu/açık tonları; yeni kurulumda ton otomatik
  if (!d.settings.tone) d.settings.tone = d.settings.theme === "light" ? "light" : d.settings.theme === "dark" ? "dark" : "auto";
  d.settings.theme = "glass";
  if (!Array.isArray(d.cracks)) d.cracks = [];
  return d;
}
function save() { localStorage.setItem(STORE, JSON.stringify(state)); }

const elapsedOf = (t, now = Date.now()) => (t.running ? now - t.startedAt : t.pausedElapsed);

function log(task, type, extra = {}) {
  state.logs.push({ id: uid(), taskId: task.id, name: task.name, emoji: task.emoji, type, at: Date.now(), ...extra });
  if (state.logs.length > MAX_LOG) state.logs.splice(0, state.logs.length - MAX_LOG);
}

// ---------- Biçimlendirme ----------
function fmt(ms) {
  const neg = ms < 0; ms = Math.abs(ms);
  const t = Math.floor(ms / 1000);
  const d = Math.floor(t / 86400), h = Math.floor((t % 86400) / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  const p = (n) => String(n).padStart(2, "0");
  const core = d ? `${d}g ${p(h)}:${p(m)}:${p(s)}` : h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
  return (neg ? "-" : "") + core;
}
function human(ms) {
  const t = Math.round(ms / 1000);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  const parts = [];
  if (h) parts.push(`${h} sa`);
  if (m) parts.push(`${m} dk`);
  if (s && !h) parts.push(`${s} sn`);
  return parts.join(" ") || "0 sn";
}
const clock = (ts) => new Date(ts).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
const dateTime = (ts) => new Date(ts).toLocaleString("tr-TR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" });
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------- Bildirim ----------
let swReg = null;
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").then((r) => (swReg = r)).catch(() => {});
}

function notifSupported() { return "Notification" in window; }
function updateNotifyBtn() {
  const b = $("#btnNotify");
  if (!notifSupported()) { b.hidden = true; return; }
  const p = Notification.permission;
  b.hidden = p === "granted";
  $("span", b).textContent = p === "denied" ? "Bildirim engelli" : "Bildirimleri aç";
}
async function askNotify() {
  if (!notifSupported()) return toast("Bu tarayıcı bildirim desteklemiyor. iPhone'da önce 'Ana Ekrana Ekle' yap.");
  if (Notification.permission === "denied") return toast("Bildirimler engelli. Tarayıcı ayarlarından izin ver.");
  const p = await Notification.requestPermission();
  updateNotifyBtn();
  if (p === "granted") notify("Bildirimler açık ✅", "Süre dolduğunda telefonuna (ve bağlı saatine) bildirim gelecek.", "aralik-test");
}

async function notify(title, body, tag) {
  beep(); vibrate();
  if (!notifSupported() || Notification.permission !== "granted") return;
  const opts = { body, tag, renotify: true, icon: "icon-192.png", badge: "icon-192.png", vibrate: [300, 120, 300, 120, 600], requireInteraction: true, data: { url: location.href } };
  try {
    const reg = swReg || (await navigator.serviceWorker?.getRegistration());
    if (reg) return await reg.showNotification(title, opts);
  } catch {}
  try { new Notification(title, opts); } catch {}
}

let audioCtx = null;
function beep() {
  if (!state.settings.sound) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const now = audioCtx.currentTime;
    [0, 0.25, 0.5].forEach((off, i) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = "sine"; o.frequency.value = i === 2 ? 1046 : 880;
      g.gain.setValueAtTime(0.0001, now + off);
      g.gain.exponentialRampToValueAtTime(0.25, now + off + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + off + 0.2);
      o.connect(g).connect(audioCtx.destination);
      o.start(now + off); o.stop(now + off + 0.22);
    });
  } catch {}
}
function vibrate() { haptic([300, 120, 300, 120, 600]); }
// Dokunsal geri bildirim. Android'de titreşim API'si; iPhone'da Safari titreşim API'sine izin vermez,
// ama iOS 18+ "switch" onay kutusuna tıklanınca sistem dokunsal tık verir. Desen, tıklara çevrilir.
function hapticTick() {
  try {
    const l = document.createElement("label"); l.ariaHidden = "true"; l.style.display = "none";
    const i = document.createElement("input"); i.type = "checkbox"; i.setAttribute("switch", "");
    l.appendChild(i); document.head.appendChild(l); l.click(); l.remove();
  } catch {}
}
function haptic(pattern) {
  if (!state.settings.vibrate) return;
  const pat = [].concat(pattern);
  if (typeof navigator.vibrate === "function") { try { navigator.vibrate(pat); } catch {} return; }
  let t = 0;
  pat.forEach((d, i) => {
    if (i % 2 === 0) {
      const n = Math.max(1, Math.min(6, Math.round(d / 70)));
      for (let k = 0; k < n; k++) (t + k * 70 === 0 ? hapticTick() : setTimeout(hapticTick, t + k * 70));
    }
    t += d;
  });
}

// ---------- Zamanlayıcı döngüsü ----------
function checkDue() {
  const now = Date.now();
  let changed = false;
  for (const t of state.tasks) {
    if (!t.running) continue;
    const el = now - t.startedAt;
    const cycles = Math.floor(el / t.targetMs);
    const maxCycle = t.repeat ? cycles : Math.min(cycles, 1);
    if (maxCycle > t.notifiedCycles) {
      // Uygulama kapalıyken kaçırılan periyotları da gerçek zamanlarıyla kaydet.
      for (let k = t.notifiedCycles + 1; k <= maxCycle; k++) {
        state.logs.push({ id: uid(), taskId: t.id, name: t.name, emoji: t.emoji, type: "due", cycle: k, at: t.startedAt + k * t.targetMs, elapsed: k * t.targetMs });
      }
      t.notifiedCycles = maxCycle;
      changed = true;
      const late = now - (t.startedAt + maxCycle * t.targetMs) > 60_000;
      const body = (t.repeat && maxCycle > 1 ? `${maxCycle}. periyot · ` : "") +
        `${human(maxCycle * t.targetMs)} doldu (${clock(t.startedAt + maxCycle * t.targetMs)})` + (late ? " · uygulama kapalıyken" : "") +
        ". Sıfırlayana kadar saymaya devam ediyor.";
      notify(`${t.emoji} ${t.name}: süre doldu`, body, "aralik-" + t.id);
      toast(`${t.emoji} ${t.name}: süre doldu`);
    }
  }
  if (changed) save();
}

function tick() { checkDue(); renderTimes(); }
setInterval(tick, 250);
document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(); });

// ---------- Eylemler ----------
function createTask(data) {
  const t = { id: uid(), createdAt: Date.now(), running: false, startedAt: 0, pausedElapsed: 0, notifiedCycles: 0, ...data };
  state.tasks.push(t);
  log(t, "create", { target: t.targetMs });
  if (data.autostart) start(t); else save();
  delete t.autostart;
  render();
}
function start(t) {
  if (t.running) return;
  t.startedAt = Date.now() - t.pausedElapsed;
  t.running = true;
  log(t, t.pausedElapsed ? "resume" : "start", { elapsed: t.pausedElapsed });
  save(); unlockAudio(); keepAwake();
}
function pause(t) {
  if (!t.running) return;
  t.pausedElapsed = Date.now() - t.startedAt;
  t.running = false;
  log(t, "pause", { elapsed: t.pausedElapsed });
  save();
}
function reset(t) {
  const el = elapsedOf(t);
  if (el < 1000 && !t.running) return;
  log(t, "reset", { elapsed: el, cycles: Math.floor(el / t.targetMs) });
  t.pausedElapsed = 0;
  t.notifiedCycles = 0;
  if (t.running) t.startedAt = Date.now();
  save();
  toast(`${t.name}: ${fmt(el)} kaydedildi, sıfırlandı`);
}
function removeTask(t) {
  state.tasks = state.tasks.filter((x) => x.id !== t.id);
  log(t, "delete", { elapsed: elapsedOf(t) });
  save(); render();
}
function unlockAudio() { try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume(); } catch {} }

// Ekran kilidi: zamanlayıcı çalışırken ekran açık kalsın (destekleyen tarayıcılarda).
let wakeLock = null;
async function keepAwake() {
  try {
    if (!("wakeLock" in navigator) || wakeLock || document.hidden) return;
    if (!state.tasks.some((t) => t.running)) return;
    wakeLock = await navigator.wakeLock.request("screen");
    wakeLock.addEventListener("release", () => (wakeLock = null));
  } catch {}
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) keepAwake(); });

// Takvime ekle: uygulama kapalıyken bile telefon/saat alarmı için .ics
function exportIcs(t) {
  const el = elapsedOf(t);
  const nextCycle = t.repeat ? Math.floor(el / t.targetMs) + 1 : 1;
  let due = (t.running ? t.startedAt : Date.now() - el) + nextCycle * t.targetMs;
  if (due <= Date.now()) due = Date.now() + t.targetMs;
  const z = (d) => new Date(d).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Aralik//TR", "CALSCALE:GREGORIAN", "BEGIN:VEVENT",
    `UID:${t.id}-${due}@aralik`, `DTSTAMP:${z(Date.now())}`, `DTSTART:${z(due)}`, `DTEND:${z(due + 5 * 60_000)}`,
    `SUMMARY:${t.emoji} ${t.name.replace(/[,;\\]/g, " ")}: süre doldu`,
    `DESCRIPTION:Aralık zamanlayıcısı · hedef ${human(t.targetMs)}`,
    ...(t.repeat ? [`RRULE:FREQ=MINUTELY;INTERVAL=${Math.max(1, Math.round(t.targetMs / 60000))};COUNT=12`] : []),
    "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Süre doldu", "TRIGGER:PT0M", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ];
  download(`${t.name}.ics`, lines.join("\r\n"), "text/calendar");
  toast(`Takvim alarmı hazır: ${clock(due)}`);
}
function download(name, text, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- Çizim ----------
const cardEls = new Map();

function render() {
  const wrap = $("#tasks");
  $("#empty").hidden = state.tasks.length > 0;
  const ids = new Set(state.tasks.map((t) => t.id));
  for (const [id, el] of cardEls) if (!ids.has(id)) { el.remove(); cardEls.delete(id); }
  for (const t of state.tasks) {
    let el = cardEls.get(t.id);
    if (!el) { el = buildCard(t); cardEls.set(t.id, el); }
    wrap.appendChild(el); // sırayı korur
    fillCard(el, t);
  }
  renderTimes();
}

function buildCard(t) {
  const el = document.createElement("article");
  el.className = "card";
  el.dataset.id = t.id;
  el.innerHTML = `
    <div class="card-head"><button type="button" class="handle" aria-label="Sürükleyerek sırala" title="Sürükleyerek sırala">⠿</button><span class="emoji"></span><span class="name"></span><span class="target"></span></div>
    <div class="ring-wrap">
      <svg class="ring" viewBox="0 0 120 120" aria-hidden="true">
        <circle class="track" cx="60" cy="60" r="${R}" fill="none" stroke-width="9"/>
        <circle class="prog" cx="60" cy="60" r="${R}" fill="none" stroke-width="9" stroke-linecap="round"
          stroke-dasharray="${CIRC}" stroke-dashoffset="${CIRC}"/>
      </svg>
      <div class="ring-center"><div class="time">00:00</div><div class="meta"></div><div class="state"></div></div>
    </div>
    <div class="card-actions">
      <button type="button" data-act="toggle" class="go"></button>
      <button type="button" data-act="reset">↺ Sıfırla</button>
    </div>
    <div class="card-foot">
      <button type="button" class="ghost" data-act="log">📜 Kayıt</button>
      <button type="button" class="ghost" data-act="ics">📅 Takvime ekle</button>
      <button type="button" class="ghost" data-act="edit">✎ Düzenle</button>
    </div>`;
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-act]");
    if (!b) return;
    const task = state.tasks.find((x) => x.id === t.id);
    if (!task) return;
    const act = b.dataset.act;
    if (act === "toggle") task.running ? pause(task) : start(task);
    else if (act === "reset") reset(task);
    else if (act === "log") openLog(task);
    else if (act === "ics") exportIcs(task);
    else if (act === "edit") openTaskDialog(task);
    fillCard(el, task); renderTimes();
  });
  return el;
}

function fillCard(el, t) {
  el.style.setProperty("--c", t.color);
  $(".emoji", el).textContent = t.emoji;
  $(".name", el).textContent = t.name;
  $(".name", el).title = t.name;
  $(".target", el).textContent = "🎯 " + human(t.targetMs) + (t.repeat ? " ↻" : "");
  const go = $("[data-act=toggle]", el);
  go.textContent = t.running ? "❚❚ Duraklat" : (t.pausedElapsed ? "▶ Devam" : "▶ Başlat");
}

function renderTimes() {
  const now = Date.now();
  let anyDue = false;
  for (const t of state.tasks) {
    const el = cardEls.get(t.id);
    if (!el) continue;
    const ms = elapsedOf(t, now);
    const cycles = Math.floor(ms / t.targetMs);
    const over = !t.repeat && ms >= t.targetMs;
    const frac = over ? 1 : (ms % t.targetMs) / t.targetMs;
    $(".prog", el).style.strokeDashoffset = String(CIRC * (1 - frac));
    $(".time", el).textContent = fmt(ms);
    let meta;
    if (over) meta = `+${fmt(ms - t.targetMs)} fazla`;
    else meta = `${fmt(t.targetMs - (ms % t.targetMs))} kaldı`;
    if (t.repeat && cycles > 0) meta += ` · ${cycles}×`;
    $(".meta", el).textContent = meta;
    $(".state", el).textContent = !t.running ? (ms ? "Duraklatıldı" : "Hazır") : over ? "Süre doldu" : "Çalışıyor";
    el.classList.toggle("paused", !t.running);
    el.classList.toggle("over", over);
    const due = t.running && cycles > 0;
    el.classList.toggle("due", due);
    anyDue ||= due;
  }
  // Sekme başlığında en yakın zamanlayıcı
  const running = state.tasks.filter((t) => t.running);
  if (running.length) {
    const t = running[0];
    document.title = `${fmt(elapsedOf(t, now))} · ${t.name}`;
  } else document.title = "Aralık · Görev Zamanlayıcı";
}

// ---------- Görev diyaloğu ----------
const dlgTask = $("#dlgTask");
let editing = null, pick = { emoji: EMOJIS[0], color: COLORS[0] };

function chips(container, items, cur, onPick, swatch = false) {
  container.innerHTML = "";
  for (const it of items) {
    const b = document.createElement("button");
    b.type = "button";
    if (swatch) { b.style.background = it; b.setAttribute("aria-label", it); } else b.textContent = it;
    b.setAttribute("aria-pressed", String(it === cur));
    b.onclick = () => { onPick(it); [...container.children].forEach((c) => c.setAttribute("aria-pressed", String(c === b))); };
    container.appendChild(b);
  }
}

function openTaskDialog(t = null) {
  editing = t;
  $("#dlgTaskTitle").textContent = t ? "Görevi düzenle" : "Yeni görev";
  $("#btnDelete").hidden = !t;
  $("#fAutostart").closest("label").hidden = !!t;
  const ms = t ? t.targetMs : 30 * 60_000;
  $("#fName").value = t ? t.name : "";
  setDuration(ms);
  $("#fRepeat").checked = t ? t.repeat : true;
  pick = { emoji: t ? t.emoji : EMOJIS[0], color: t ? t.color : COLORS[state.tasks.length % COLORS.length] };
  renderPickers();
  const pr = $("#presets");
  pr.innerHTML = "";
  for (const p of PRESETS) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = `${p.emoji} ${p.name}`;
    b.onclick = () => {
      $("#fName").value = p.name;
      setDuration((p.h * 3600 + p.m * 60 + p.s) * 1000);
      $("#fRepeat").checked = p.repeat;
      pick = { emoji: p.emoji, color: p.color };
      renderPickers();
      [...pr.children].forEach((c) => c.setAttribute("aria-pressed", String(c === b)));
    };
    pr.appendChild(b);
  }
  dlgTask.showModal();
  if (!t && matchMedia("(hover: hover)").matches) $("#fName").focus();
}
function renderPickers() {
  chips($("#emojis"), EMOJIS.includes(pick.emoji) ? EMOJIS : [pick.emoji, ...EMOJIS], pick.emoji, (e) => (pick.emoji = e));
  chips($("#colors"), COLORS, pick.color, (c) => (pick.color = c), true);
}
function setDuration(ms) {
  const s = Math.round(ms / 1000);
  $("#fH").value = Math.floor(s / 3600);
  $("#fM").value = Math.floor((s % 3600) / 60);
  $("#fS").value = s % 60;
}

$("#formTask").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = $("#fName").value.trim();
  const n = (id) => Math.max(0, Math.floor(Number($(id).value) || 0));
  const targetMs = (n("#fH") * 3600 + Math.min(59, n("#fM")) * 60 + Math.min(59, n("#fS"))) * 1000;
  if (!name) return $("#fName").focus();
  if (targetMs < 5000) return toast("Hedef süre en az 5 saniye olmalı");
  const data = { name, targetMs, repeat: $("#fRepeat").checked, emoji: pick.emoji, color: pick.color };
  if (editing) {
    Object.assign(editing, data);
    // Yeni hedefe göre bildirilen periyot sayısını ayarla (geçmiş periyotlar için tekrar bildirme)
    const cyc = Math.floor(elapsedOf(editing) / targetMs);
    editing.notifiedCycles = editing.repeat ? cyc : Math.min(1, cyc);
    log(editing, "edit", { target: targetMs });
    save(); render();
  } else {
    createTask({ ...data, autostart: $("#fAutostart").checked });
    if (notifSupported() && Notification.permission === "default") askNotify();
  }
  dlgTask.close();
});
$("#btnDelete").onclick = () => {
  if (editing && confirm(`"${editing.name}" silinsin mi? Kayıtları korunur.`)) { removeTask(editing); dlgTask.close(); }
};

// ---------- Kayıt diyaloğu ----------
const dlgLog = $("#dlgLog");
let logFilter = null;
const ICON = { create: "✨", start: "▶", resume: "▶", pause: "❚❚", due: "🔔", reset: "↺", edit: "✎", delete: "🗑" };
const LABEL = { create: "Oluşturuldu", start: "Başladı", resume: "Devam etti", pause: "Duraklatıldı", due: "Süre doldu", reset: "Sıfırlandı", edit: "Düzenlendi", delete: "Silindi" };

function openLog(t = null) {
  logFilter = t ? t.id : null;
  $("#logTitle").textContent = t ? `${t.emoji} ${t.name}` : "Tüm kayıtlar";
  renderLog();
  dlgLog.showModal();
}
function filteredLogs() { return state.logs.filter((l) => !logFilter || l.taskId === logFilter); }

function renderLog() {
  const logs = filteredLogs();
  const resets = logs.filter((l) => l.type === "reset" && l.elapsed > 0);
  const startOfDay = new Date().setHours(0, 0, 0, 0);
  const today = resets.filter((l) => l.at >= startOfDay);
  const avg = resets.length ? resets.reduce((a, l) => a + l.elapsed, 0) / resets.length : 0;
  const longest = resets.reduce((a, l) => Math.max(a, l.elapsed), 0);
  const dues = logs.filter((l) => l.type === "due");
  $("#stats").innerHTML = [
    [today.length, "Bugün sıfırlama"],
    [resets.length ? human(avg) : "—", "Ortalama aralık"],
    [longest ? human(longest) : "—", "En uzun aralık"],
    [dues.length, "Bildirim (süre doldu)"],
  ].map(([v, k]) => `<div class="stat"><b>${esc(v)}</b><span>${esc(k)}</span></div>`).join("");

  renderChart(logs);
  const list = $("#logList");
  const items = logs.slice(-400).reverse();
  if (!items.length) { list.innerHTML = `<li class="none">Henüz kayıt yok</li>`; return; }
  list.innerHTML = items.map((l) => {
    let detail = "";
    if (l.type === "reset") detail = `Süre: ${fmt(l.elapsed)}` + (l.cycles ? ` · ${l.cycles} periyot` : "");
    else if (l.type === "due") detail = `${l.cycle}. periyot · ${human(l.elapsed)}`;
    else if (l.type === "pause" || l.type === "resume") detail = fmt(l.elapsed || 0);
    else if (l.type === "create" || l.type === "edit") detail = `Hedef ${human(l.target || 0)}`;
    const who = logFilter ? "" : `${l.emoji} ${l.name}` + (detail ? " · " : "");
    return `<li><span class="ico">${ICON[l.type] || "•"}</span>
      <span class="what"><b>${esc(LABEL[l.type] || l.type)}</b><small>${esc(who + detail)}</small></span>
      <time datetime="${new Date(l.at).toISOString()}">${esc(dateTime(l.at))}</time></li>`;
  }).join("");
}

function renderChart(logs) {
  const days = [];
  const today = new Date(); today.setHours(0, 0, 0, 0);
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today); d.setDate(d.getDate() - i);
    const from = d.getTime(), to = from + 86400000;
    const inDay = logs.filter((l) => l.at >= from && l.at < to);
    days.push({ d, today: i === 0, resets: inDay.filter((l) => l.type === "reset").length, dues: inDay.filter((l) => l.type === "due").length });
  }
  const max = Math.max(1, ...days.flatMap((x) => [x.resets, x.dues]));
  $("#chart").innerHTML = days.map((x) => `
    <div class="col${x.today ? " today" : ""}" title="${esc(x.d.toLocaleDateString("tr-TR", { day: "numeric", month: "long" }))}: ${x.resets} sıfırlama, ${x.dues} süre doldu">
      <span class="n">${x.resets || x.dues ? `${x.resets}/${x.dues}` : ""}</span>
      <div class="bars"><i class="bar" style="height:${(x.resets / max) * 100}%"></i><i class="bar due" style="height:${(x.dues / max) * 100}%"></i></div>
      <span class="d">${esc(x.d.toLocaleDateString("tr-TR", { weekday: "short" }))}</span>
    </div>`).join("") + "";
  if (!$(".legend")) $("#chart").insertAdjacentHTML("afterend", `<div class="legend"><span><i></i>Sıfırlama</span><span><i class="due"></i>Süre doldu</span></div>`);
}

$("#btnCsv").onclick = () => {
  const rows = [["tarih", "gorev", "olay", "sure_sn", "periyot"]];
  for (const l of filteredLogs()) rows.push([new Date(l.at).toISOString(), l.name, LABEL[l.type] || l.type, l.elapsed != null ? Math.round(l.elapsed / 1000) : "", l.cycle ?? l.cycles ?? ""]);
  const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
  download("aralik-kayitlar.csv", "﻿" + csv, "text/csv");
};
$("#btnClearLog").onclick = () => {
  if (!confirm(logFilter ? "Bu görevin kayıtları silinsin mi?" : "Tüm kayıtlar silinsin mi?")) return;
  state.logs = logFilter ? state.logs.filter((l) => l.taskId !== logFilter) : [];
  save(); renderLog();
};

// ---------- Genel ----------
document.querySelectorAll("[data-close]").forEach((b) => (b.onclick = () => b.closest("dialog").close()));
document.querySelectorAll("dialog").forEach((d) => d.addEventListener("click", (e) => { if (e.target === d) d.close(); }));
$("#btnCreate").onclick = () => openTaskDialog();
$("#btnLog").onclick = () => openLog();
$("#btnNotify").onclick = askNotify;

// ---------- Tam ekran ----------
// Android / bilgisayar: Fullscreen API. iPhone Safari buna izin vermez; orada ana ekrana ekleme
// rehberi gösterilir (ana ekrandan açılınca adres çubuğu olmadan tam ekran açılır).
const Full = (() => {
  const de = document.documentElement;
  const standalone = () => matchMedia("(display-mode: fullscreen), (display-mode: standalone)").matches || navigator.standalone === true;
  const isFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  const canApi = () => !!(de.requestFullscreen || de.webkitRequestFullscreen) && document.fullscreenEnabled !== false;
  const enter = () => {
    try { const r = (de.requestFullscreen || de.webkitRequestFullscreen).call(de, { navigationUI: "hide" }); r?.catch?.(() => {}); } catch {}
  };
  function sync() { $("#btnFull").hidden = standalone() || isFull(); }
  $("#btnFull").onclick = () => {
    if (canApi()) { state.settings.fullscreen = true; save(); enter(); }
    else $("#dlgFull").showModal();
  };
  for (const ev of ["fullscreenchange", "webkitfullscreenchange"]) document.addEventListener(ev, () => {
    // Kullanıcı tam ekrandan kendisi çıkarsa bir dahaki açılışta zorlamayalım
    if (!isFull() && sync.wasFull) { state.settings.fullscreen = false; save(); }
    sync.wasFull = isFull(); sync();
  });
  // Tarayıcılar tam ekranı yalnız bir dokunuşla açar: daha önce seçildiyse ilk dokunuşta geri gel
  addEventListener("pointerup", () => { if (state.settings.fullscreen && !isFull() && !standalone() && canApi()) enter(); }, true);
  sync();
  // iPhone Safari'de ilk açılışta bir kez öner
  if (!canApi() && !standalone() && /iPhone|iPad|iPod/.test(navigator.userAgent) && !state.settings.fullHint) {
    state.settings.fullHint = true; save();
    setTimeout(() => toast("Tam ekran için ⛶ düğmesine dokun"), 1500);
  }
  return { sync };
})();

// ---------- Ayarlar ----------
const dlgSettings = $("#dlgSettings");
const lightMq = matchMedia("(prefers-color-scheme: light)");
lightMq.addEventListener?.("change", () => { if (state.settings.tone === "auto") applyTheme(); });
function applyTheme() {
  const th = state.settings.theme = "glass", tone = state.settings.tone || "auto";
  const light = tone === "light" || (tone === "auto" && lightMq.matches);
  document.documentElement.dataset.theme = th;
  document.documentElement.dataset.tone = light ? "light" : "dark";
  document.querySelector('meta[name="theme-color"]').content = light ? "#eef2fb" : "#0b1020";
  document.querySelectorAll("[data-tone-pick]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.tonePick === tone)));
  $("#weapons").hidden = th !== "glass";
  updateCrackCount();
  // Pahalı yeniden çizimi yalnız tema değişince yap (ayarları açmak çizimi tetiklemesin)
  if (applyTheme.last !== th) {
    // Güvenli başlangıç: cam temaya her girişte (ve uygulama her açıldığında) ✋ Kullan modu
    if (th === "glass" && state.settings.weapon !== "hand") { state.settings.weapon = "hand"; save(); }
    applyTheme.last = th; Cracks.draw(); Screen.draw(); try { Crease.draw(); } catch {} Weapons?.sync();
  }
}
function updateCrackCount() {
  const n = state.cracks.length;
  const pct = Math.min(100, Math.round((state.damage || 0) / STAGE_AT[2] * 100));
  const fold = state.crease?.n ? ` · katlama izi %${Math.round((1 - Math.exp(-state.crease.n / 14)) * 100)}` : "";
  $("#crackCount").textContent = state.settings.theme === "glass" ? `${n ? n + " iz" : "Cam temiz"} · ekran hasarı %${pct}${fold}` : "";
  $("#btnRepair").hidden = state.settings.theme !== "glass" || !state.cracks.some((c) => c.w === "water" || c.w === "blood" || (c.w === "torch" && !c.clean));
  $("#btnRepair2").hidden = state.settings.theme !== "glass" || (!state.damage && !n && !state.crease?.n);
  try { Screen.syncUi(); } catch {}
}
document.querySelectorAll("[data-tone-pick]").forEach((b) => {
  b.setAttribute("role", "radio");
  b.onclick = () => { state.settings.tone = b.dataset.tonePick; save(); applyTheme(); };
});
$("#sSound").onchange = (e) => { state.settings.sound = e.target.checked; save(); };
$("#sVibrate").onchange = (e) => { state.settings.vibrate = e.target.checked; save(); };
$("#btnRepair2").onclick = () => { dlgSettings.close(); Screen.repair(); };
$("#btnRepair").onclick = () => {
  dlgSettings.close(); Cracks.wipe();
};
$("#btnSettings").onclick = () => {
  $("#sSound").checked = state.settings.sound;
  $("#sVibrate").checked = state.settings.vibrate;
  applyTheme();
  dlgSettings.showModal();
};

// ---------- Cam çatlakları ----------
// Her iz, ekran oranına göre konumu, silahı ve bir tohumla saklanır; böylece yeniden
// çizildiğinde (dönme, yeniden açma) birebir aynı görünür. Kalıcıdır: "Camı temizle"ye kadar.
const WEAPONS = [
  { id: "hand", icon: "✋", name: "Kullan", hint: "dokunuşlar zarar vermez" },
  { id: "hammer", icon: "🔨", name: "Çekiç" },
  { id: "pistol", icon: "🔫", name: "Tabanca" },
  { id: "water", icon: "💦", name: "Su" },
  { id: "shotgun", icon: "💥", name: "Pompalı" },
  { id: "knife", icon: "🔪", name: "Bıçak", hint: "sürükleyerek çiz" },
  { id: "rock", icon: "🪨", name: "Taş" },
  { id: "fist", icon: "👊", name: "Yumruk" },
  { id: "torch", icon: "🔥", name: "Alev" },
  { id: "fold", icon: "📖", name: "Katla", hint: "basılı tut, ortadan katlanır" },
];

// ---------- Yansıma ----------
// Kırık kenarlar ışığı yakalar: telefon eğildikçe (ya da parmak/fare gezdikçe) çatlakların
// üzerinde bir parlama kayar. Parlama, çatlak katmanının kendisiyle maskelenir.
const Glare = (() => {
  const wrap = document.createElement("div"), inner = document.createElement("div");
  wrap.className = "glare"; inner.className = "glare-in"; wrap.setAttribute("aria-hidden", "true");
  wrap.appendChild(inner);
  $("#cracks").after(wrap);
  let url = null, pending = 0;
  function mask(cv) {
    clearTimeout(pending);
    if (!cv) { wrap.style.display = "none"; return; }
    pending = setTimeout(() => cv.toBlob((b) => {
      if (!b) return;
      const u = URL.createObjectURL(b);
      wrap.style.webkitMaskImage = wrap.style.maskImage = `url(${u})`;
      wrap.style.display = "block";
      if (url) setTimeout(((old) => () => URL.revokeObjectURL(old))(url), 1000);
      url = u;
    }), 120);
  }
  const set = (gx, gy) => { inner.style.setProperty("--gx", gx.toFixed(1)); inner.style.setProperty("--gy", gy.toFixed(1)); };
  addEventListener("deviceorientation", (e) => {
    if (e.gamma == null) return;
    set(Math.max(-1, Math.min(1, e.gamma / 40)) * 35, Math.max(-1, Math.min(1, (e.beta - 45) / 40)) * 35);
  });
  addEventListener("pointermove", (e) => set((e.clientX / innerWidth - .5) * 50, (e.clientY / VH() - .5) * 50), { passive: true });
  let asked = false;
  function askMotion() {
    // iPhone eğim sensörü için bir kez izin ister
    if (asked) return; asked = true;
    try { DeviceOrientationEvent?.requestPermission?.().catch(() => {}); } catch {}
  }
  return { mask, askMotion };
})();

const Cracks = (() => {
  const cv = $("#cracks"), ctx0Init = cv.getContext("2d");
  const MAX = 200;
  const W = () => innerWidth, H = () => VH();
  function rng(seed) { let t = seed >>> 0; return () => { t += 0x6d2b79f5; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }; }
  // Islak katman: su ayrı çizilir, kurudukça solar ve kaybolur (çatlaklar yeniden çizilmez)
  const DRY_MS = 4 * 60_000;
  const wv = document.createElement("canvas"), wctx = wv.getContext("2d");
  wv.className = "wet"; wv.setAttribute("aria-hidden", "true");
  cv.after(wv);
  function drawWet() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    wv.width = Math.round(W() * dpr); wv.height = Math.round(H() * dpr);
    wctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (state.settings.theme !== "glass") return;
    const now = Date.now(), keep = ctx;
    ctx = wctx; dry = true;
    try {
      for (const c of state.cracks) if (c.w === "water") {
        const age = now - (c.at || now);
        if (age >= DRY_MS) continue;
        // Kuruma: önce yavaş, sonra hızlı solar; küçük damlalar önce gider gibi görünür
        wctx.globalAlpha = Math.max(0, 1 - Math.pow(age / DRY_MS, 1.6));
        one(c, 1);
      }
    } finally { ctx = keep; dry = false; wctx.globalAlpha = 1; }
  }
  setInterval(() => {
    if (state.settings.theme !== "glass" || !state.cracks.some((c) => c.w === "water")) return;
    const before = state.cracks.length;
    state.cracks = state.cracks.filter((c) => c.w !== "water" || Date.now() - (c.at || 0) < DRY_MS);
    if (state.cracks.length !== before) { save(); updateCrackCount(); }
    drawWet();
  }, 8000);
  // Yansıma maskesi: yalnız kırık kenarlar (is, parlama ve damlalar değil) ışığı yakalar
  const mcv = document.createElement("canvas"), mctx = mcv.getContext("2d");
  function size() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(W() * dpr); cv.height = Math.round(H() * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    mcv.width = Math.round(W()); mcv.height = Math.round(H());
    mctx.lineCap = "round"; mctx.lineJoin = "round"; mctx.strokeStyle = "#fff";
  }
  function edge(path, w, a) { if (ctx !== ctx0Init) return; mctx.globalAlpha = Math.min(1, a * 1.1); mctx.lineWidth = w + .6; mctx.stroke(path); }
  const scale = () => Math.min(1.4, Math.max(.7, Math.min(W(), H()) / 420));
  function stroke(path, w, a) {
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.strokeStyle = `rgba(0,0,0,${a * 0.5})`; ctx.lineWidth = w + 1.2; ctx.stroke(path);
    ctx.strokeStyle = `rgba(255,255,255,${a})`; ctx.lineWidth = w; ctx.stroke(path);
    edge(path, w, a);
  }
  function glow(x, y, rad, a) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(.5, `rgba(255,255,255,${a * .3})`); g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
  }

  // ===== Kırılma fiziği =====
  // Gerçek camda çatlaklar neredeyse düz ilerler, ara sıra kırılır, uca doğru incelir ve
  // daha önceki bir çatlağa ulaşınca durur. Bunun için tüm çatlak parçaları bir ızgarada tutulur.
  const CELL = 48;
  let grid = new Map(), owner = 0, ignoreLo = 1, ignoreHi = 0, dry = false, prevLo = 1, prevHi = 0;
  function gEach(x1, y1, x2, y2, fn) {
    const a = Math.floor(Math.min(x1, x2) / CELL), b = Math.floor(Math.max(x1, x2) / CELL);
    const c = Math.floor(Math.min(y1, y2) / CELL), d = Math.floor(Math.max(y1, y2) / CELL);
    for (let i = a; i <= b; i++) for (let j = c; j <= d; j++) fn(i * 65536 + j);
  }
  function gAdd(pts, o) {
    for (let i = 1; i < pts.length; i++) {
      const s = [pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], o];
      gEach(s[0], s[1], s[2], s[3], (k) => { let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(s); });
    }
  }
  function gHit(ax, ay, bx, by, o) {
    let best = 1;
    gEach(ax, ay, bx, by, (k) => {
      const l = grid.get(k); if (!l) return;
      for (const s of l) {
        if (s[4] === o || (s[4] >= ignoreLo && s[4] <= ignoreHi)) continue;
        const rx = bx - ax, ry = by - ay, sx = s[2] - s[0], sy = s[3] - s[1], den = rx * sy - ry * sx;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((s[0] - ax) * sy - (s[1] - ay) * sx) / den, u = ((s[0] - ax) * ry - (s[1] - ay) * rx) / den;
        if (t > 1e-3 && t < best && u >= 0 && u <= 1) best = t;
      }
    });
    return best < 1 ? best : null;
  }
  // Tek bir çatlağı büyütür: [x, y, merkeze uzaklık] noktaları döner
  function grow(r, x, y, ang, len, o, kink = .12) {
    const pts = [[x, y, 0]], w = W(), h = H();
    let px = x, py = y, a = ang, dist = 0;
    while (dist < len) {
      const step = 6 + r() * 12;
      a += r() < kink ? (r() - .5) * .75 : (r() - .5) * .09;
      let nx = px + Math.cos(a) * step, ny = py + Math.sin(a) * step;
      const t = gHit(px, py, nx, ny, o);
      if (t !== null) { nx = px + (nx - px) * t; ny = py + (ny - py) * t; pts.push([nx, ny, dist + step * t]); break; }
      dist += step; pts.push([nx, ny, dist]);
      if (nx < -4 || ny < -4 || nx > w + 4 || ny > h + 4) break;
      px = nx; py = ny;
    }
    return pts;
  }
  function at(pts, d) {
    for (let i = 1; i < pts.length; i++) if (pts[i][2] >= d) {
      const a = pts[i - 1], b = pts[i], k = (d - a[2]) / ((b[2] - a[2]) || 1);
      return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    }
    return null;
  }
  // Çatlak çizimi: kırılma bandı (ışığın saçıldığı geniş, soluk iz), gölgeli kenar,
  // parlak kırık yüzeyi; uca doğru incelir ve solar.
  function render(pts, w0, a0) {
    const n = pts.length;
    if (n < 2) return;
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    const all = new Path2D(); all.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < n; i++) all.lineTo(pts[i][0], pts[i][1]);
    ctx.strokeStyle = `rgba(210,230,255,${a0 * .07})`; ctx.lineWidth = w0 * 5; ctx.stroke(all);
    const chunks = Math.min(4, n - 1);
    for (let c = 0; c < chunks; c++) {
      const i0 = Math.floor(c * (n - 1) / chunks), i1 = Math.floor((c + 1) * (n - 1) / chunks);
      if (i1 <= i0) continue;
      const p = new Path2D(); p.moveTo(pts[i0][0], pts[i0][1]);
      for (let i = i0 + 1; i <= i1; i++) p.lineTo(pts[i][0], pts[i][1]);
      const k = c / chunks, w = Math.max(.35, w0 * (1 - k * .7)), a = a0 * (1 - k * .5);
      ctx.save(); ctx.translate(.55, .65);
      ctx.strokeStyle = `rgba(0,0,0,${a * .6})`; ctx.lineWidth = w + .8; ctx.stroke(p);
      ctx.restore();
      ctx.strokeStyle = `rgba(255,255,255,${a})`; ctx.lineWidth = w; ctx.stroke(p);
      edge(p, w, a);
    }
  }
  function poly(ps, style) { ctx.beginPath(); ps.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.fillStyle = style; ctx.fill(); }
  function sparkle(x, y, s, a) {
    ctx.strokeStyle = `rgba(255,255,255,${a})`; ctx.lineWidth = .7; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(x - s, y); ctx.lineTo(x + s, y); ctx.moveTo(x, y - s); ctx.lineTo(x, y + s); ctx.stroke();
    glow(x, y, s * .9, a * .7);
  }
  // Darbe kırığı: ışınsal çatlaklar, dallar, kenara koşan uzun çatlaklar, çokgen halkalar,
  // her parçanın ışığı farklı yansıtması (faset gölgesi), ezilmiş merkez ve parıltılar.
  function fracture(r0, x, y, o) {
    const me = ++owner, all = [];
    const keep = (p) => { all.push(p); return p; };
    const rays = [], base = (r0() * 2 ** 32) >>> 0;
    // Her ışının kendi rastgele dizisi var: çatlak büyürken (basılı tutma) şekli korunur, yalnız uzar
    for (let i = 0; i < o.rays; i++) {
      const r = rng(base + i * 7919 + 1);
      const ang = (i / o.rays) * Math.PI * 2 + (r() - .5) * (Math.PI * 2 / o.rays) * .8;
      const full = o.reach * (.35 + r() * .9) * (r() < .18 ? 1.7 : 1), len = full * (o.grow ?? 1);
      const wid = o.w * (.75 + r() * .55), rb = rng(base + i * 7919 + 2);
      const p = keep(grow(r, x, y, ang, len, me, o.kink ?? .12));
      rays.push(p);
      render(p, wid, .85);
      for (const [bx, by, bd] of p) if (bd > o.crush * 1.5 && rb() < (o.branch ?? .06)) {
        const ba = ang + (rb() < .5 ? -1 : 1) * (.35 + rb() * .55);
        const bp = keep(grow(rb, bx, by, ba, Math.max(12, (full - bd) * (.25 + rb() * .55) * (o.grow ?? 1)), me, .15));
        render(bp, o.w * .55, .6);
      }
    }
    for (let k = 0; k < (o.runners || 0); k++) {
      const r = rng(base + 500009 + k);
      const p = keep(grow(r, x, y, r() * Math.PI * 2, Math.hypot(W(), H()) * (o.grow ?? 1), me, .07));
      render(p, o.w * .95, .8);
    }
    const r = rng(base + 999331);
    // Halkalar ve fasetler
    const ringR = [o.crush];
    for (let k = 1; k <= o.rings; k++) ringR.push(o.crush + (o.reach * .62 - o.crush) * (k / o.rings) * (.75 + r() * .4));
    const ringPts = ringR.map((rad) => rays.map((p) => at(p, rad * (.85 + r() * .3))));
    for (let k = 0; k < ringR.length; k++) {
      for (let i = 0; i < rays.length; i++) {
        const j = (i + 1) % rays.length, A = ringPts[k][i], B = ringPts[k][j];
        // Faset: iki ışın ve iki halka arasındaki cam parçası, her biri farklı açıda durduğu için farklı parlar
        if (k > 0 && A && B && ringPts[k - 1][i] && ringPts[k - 1][j]) {
          const lum = r();
          poly([ringPts[k - 1][i], A, B, ringPts[k - 1][j]], lum < .55 ? `rgba(255,255,255,${(lum * .1).toFixed(3)})` : `rgba(0,0,0,${((lum - .55) * .2).toFixed(3)})`);
        }
        if (k === 0 && A && B) poly([[x, y], A, B], `rgba(255,255,255,${(.04 + r() * .14).toFixed(3)})`);
        if (!A || !B || (k > 0 && r() < .28)) continue;
        const bow = (r() - .3) * .25;
        const mx = (A[0] + B[0]) / 2 + (A[0] + B[0] - 2 * x) * bow * .5, my = (A[1] + B[1]) / 2 + (A[1] + B[1] - 2 * y) * bow * .5;
        const p = keep([[A[0], A[1], 0], [mx, my, 1], [B[0], B[1], 2]]);
        render(p, o.w * (k ? .6 : .5), k ? .6 : .7);
      }
    }
    // Ezilmiş merkez: minik parçalar ve kılcal çatlaklar
    if (o.crush > 4) {
      glow(x, y, o.crush * 1.2, .55);
      for (let i = 0; i < o.crush * 2.2; i++) {
        const a = r() * Math.PI * 2, d = r() * o.crush, l = 2 + r() * o.crush * .5, b = a + (r() - .5) * 2.5;
        const p = [[x + Math.cos(a) * d, y + Math.sin(a) * d, 0], [x + Math.cos(a) * d + Math.cos(b) * l, y + Math.sin(a) * d + Math.sin(b) * l, l]];
        render(p, .45, .55);
      }
      for (let i = 0; i < o.crush * .8; i++) {
        const a = r() * Math.PI * 2, d = r() * o.crush, s = 1.5 + r() * 4, cx = x + Math.cos(a) * d, cy = y + Math.sin(a) * d;
        poly([[cx, cy - s], [cx + s * (.4 + r()), cy + s * r()], [cx - s * r(), cy + s * (.3 + r())]], `rgba(255,255,255,${(.08 + r() * .25).toFixed(3)})`);
      }
    }
    if (o.chip) {
      // Kopmuş cam: altındaki kararmış ekran görünür
      const pts = [];
      for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2 + r() * .4, d = o.chip * (.55 + r() * .6); pts.push([x + Math.cos(a) * d, y + Math.sin(a) * d]); }
      poly(pts, "rgba(4,5,9,.88)");
      ctx.beginPath(); pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py))); ctx.closePath();
      ctx.strokeStyle = "rgba(255,255,255,.7)"; ctx.lineWidth = 1; ctx.stroke();
    }
    // Parıltılar: kırık kenarların ışığı yakaladığı noktalar
    for (let i = 0; i < (o.sparkles ?? 4); i++) {
      const p = rays[Math.floor(r() * rays.length)]; if (!p || p.length < 3) continue;
      const q = p[1 + Math.floor(r() * (p.length - 2))];
      sparkle(q[0], q[1], 1.5 + r() * 2.5, .35 + r() * .35);
    }
    if (!dry) for (const p of all) gAdd(p, me);
  }
  function hole(r, x, y, rad, reach) {
    // Kurşun: önce çatlak ağı, sonra Hertz konisinin buzlu halkası, delik ve parlak kenar
    fracture(r, x, y, { rays: 8 + Math.floor(r() * 7), reach, rings: 2, crush: rad * 2.2, w: .95, branch: .04, sparkles: 2 });
    const g = ctx.createRadialGradient(x, y, rad, x, y, rad * 4.2);
    g.addColorStop(0, "rgba(235,240,255,.7)"); g.addColorStop(.45, "rgba(235,240,255,.22)"); g.addColorStop(1, "rgba(235,240,255,0)");
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rad * 4.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, rad * 1.8, 0, Math.PI * 2); ctx.strokeStyle = "rgba(255,255,255,.75)"; ctx.lineWidth = 1.2; ctx.stroke();
    const pts = [];
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2, rr = rad * (.75 + r() * .45); pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr]); }
    poly(pts, "rgba(3,4,8,.95)");
    ctx.beginPath(); pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py))); ctx.closePath();
    ctx.strokeStyle = "rgba(255,255,255,.45)"; ctx.lineWidth = .8; ctx.stroke();
  }
  const DRAW = {
    // Kayan parçalar: kırık cam parçaları yerinden oynar ve birbirinin üstüne biner.
    // Her parça, altındaki camın (çatlaklarıyla birlikte) kaydırılmış bir kopyasıdır; üst üste binen
    // kenar parlak, açılan aralık karanlık görünür, parçanın sınırı yeni bir kırık olur.
    shift(c, r, x, y, s) {
      const n = 3 + Math.floor(r() * 4), tall = !!c.tall, pw = c.power || 1;
      for (let i = 0; i < n; i++) {
        const px = x + (r() - .5) * (tall ? 70 : 150) * s, py = y + (r() - .5) * (tall ? 260 : 150) * s;
        const k0 = 4 + Math.floor(r() * 3), rad = (24 + r() * 40) * s, a0 = r() * 6.28, corners = [], pts = [];
        for (let j = 0; j < k0; j++) { const a = a0 + j / k0 * 6.28 + (r() - .5) * .6, q = rad * (.55 + r() * .65); corners.push([px + Math.cos(a) * q, py + Math.sin(a) * q * (tall ? 1.4 : 1)]); }
        // Kırık kenarlar düz değildir: her kenarı küçük kırılmalarla böl
        corners.forEach(([ax, ay], j) => {
          const [bx, by] = corners[(j + 1) % k0], L = Math.hypot(bx - ax, by - ay), m = Math.max(2, Math.round(L / (9 * s))), nx = -(by - ay) / L, ny = (bx - ax) / L;
          for (let t = 0; t < m; t++) { const f = t / m, o = t ? (r() - .5) * 3.2 * s : 0; pts.push([ax + (bx - ax) * f + nx * o, ay + (by - ay) * f + ny * o]); }
        });
        const k = pts.length;
        // Merkeze (darbe noktası ya da menteşe) doğru itilir: parçalar iç içe geçer
        const vx = x - px, vy = tall ? (r() - .5) * 8 : y - py, vl = Math.hypot(vx, vy) || 1, m = (2 + r() * 5) * pw * s;
        const dx = vx / vl * m, dy = vy / vl * m * (tall ? .4 : 1) + (r() - .5) * 2 * s;
        const P = new Path2D(), Q = new Path2D();
        pts.forEach(([u, v], j) => { j ? (P.lineTo(u, v), Q.lineTo(u + dx, v + dy)) : (P.moveTo(u, v), Q.moveTo(u + dx, v + dy)); });
        P.closePath(); Q.closePath();
        // açılan aralık: eski yerinin kenarında karanlık bir yarık
        ctx.strokeStyle = `rgba(0,0,0,${.3 + r() * .15})`; ctx.lineWidth = Math.max(.8, m * .45); ctx.lineJoin = "round"; ctx.stroke(P);
        if (ctx === ctx0Init) {
          // parçanın altındaki cam, çatlaklarıyla birlikte kayar
          ctx.save(); ctx.clip(Q);
          ctx.drawImage(ctx.canvas, 0, 0, ctx.canvas.width, ctx.canvas.height, dx, dy, W(), H());
          ctx.restore();
        }
        // iki kat cam: üst üste binen yerde hafif parlaklık ve kırılma
        ctx.fillStyle = `rgba(200,225,255,${.03 + r() * .04})`; ctx.fill(Q);
        stroke(P, .5, .35);
        // kalkık kenar: ışığa bakan kenarlar parlar, öbürleri gölgede kalır
        ctx.save(); ctx.translate(.8, .8); ctx.strokeStyle = "rgba(0,0,0,.4)"; ctx.lineWidth = 1.1; ctx.stroke(Q); ctx.restore();
        ctx.lineCap = "round";
        for (let j = 0; j < k; j++) {
          const [ax, ay] = pts[j], [bx, by] = pts[(j + 1) % k], lit = Math.max(0, -(bx - ax) - (by - ay)) / (Math.hypot(bx - ax, by - ay) * 1.42 || 1);
          ctx.strokeStyle = `rgba(255,255,255,${.12 + .6 * lit})`; ctx.lineWidth = .7 + .5 * lit;
          ctx.beginPath(); ctx.moveTo(ax + dx, ay + dy); ctx.lineTo(bx + dx, by + dy); ctx.stroke();
        }
        // kenarda ufalanan kırıntılar
        for (let j = 0; j < 3; j++) { const [u, v] = pts[Math.floor(r() * k)]; glow(u + dx, v + dy, 1.5 + r() * 2.5, .45); }
      }
    },
    // Kan: parmağın değdiği yerde yarı saydam bir leke ve ondan aşağı süzülen birkaç damla
    blood(c, r, x, y, s) {
      const blob = (bx, by, rad, a) => {
        const g = ctx.createRadialGradient(bx - rad * .25, by - rad * .3, rad * .1, bx, by, rad);
        g.addColorStop(0, `rgba(150,5,15,${.75 * a})`); g.addColorStop(.8, `rgba(110,0,10,${.85 * a})`); g.addColorStop(1, `rgba(60,0,5,${.9 * a})`);
        ctx.fillStyle = g; ctx.beginPath();
        for (let i = 0; i <= 14; i++) { const t = i / 14 * Math.PI * 2, q = rad * (.85 + r() * .3); i ? ctx.lineTo(bx + Math.cos(t) * q, by + Math.sin(t) * q) : ctx.moveTo(bx + q, by); }
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = `rgba(255,220,220,${.35 * a})`; ctx.beginPath(); ctx.arc(bx - rad * .35, by - rad * .35, Math.max(.6, rad * .18), 0, Math.PI * 2); ctx.fill();
      };
      // Parmak izi lekesi: ince, yarı saydam çizgiler
      ctx.save(); ctx.translate(x, y); ctx.rotate((r() - .5) * .8);
      for (let i = 0; i < 9; i++) {
        ctx.strokeStyle = `rgba(130,0,12,${.18 + r() * .14})`; ctx.lineWidth = 1.1 * s;
        ctx.beginPath(); ctx.ellipse(0, 0, (4 + i * 2.4) * s, (5 + i * 3) * s, 0, Math.PI * (.1 + r() * .2), Math.PI * (1.8 + r() * .2)); ctx.stroke();
      }
      ctx.restore();
      const n = 3 + Math.floor(r() * 5);
      for (let i = 0; i < n; i++) {
        const bx = x + (r() - .5) * 26 * s, by = y + (r() - .5) * 20 * s, rad = (1.5 + r() * 4) * s;
        // iri damlalar aşağı doğru iz bırakarak süzülür
        if (rad > 3.5 * s && r() < .7) {
          const len = (15 + r() * 60) * s;
          ctx.strokeStyle = "rgba(110,0,10,.7)"; ctx.lineWidth = rad * .9; ctx.lineCap = "round";
          ctx.beginPath(); ctx.moveTo(bx, by); ctx.quadraticCurveTo(bx + (r() - .5) * 6 * s, by + len / 2, bx + (r() - .5) * 4 * s, by + len); ctx.stroke();
          blob(bx, by + len, rad * 1.05, 1);
        }
        blob(bx, by, rad, 1);
      }
    },
    hammer(c, r, x, y, s) {
      fracture(r, x, y, { rays: 10 + Math.floor(r() * 7), reach: (110 + r() * 110) * c.power * s, rings: 3 + Math.floor(r() * 2), crush: 12 * c.power * s, w: 1.15, runners: c.power > 1.1 ? 1 : 0 });
    },
    rock(c, r, x, y, s) {
      fracture(r, x, y, { rays: 15 + Math.floor(r() * 8), reach: (190 + r() * 130) * c.power * s, rings: 4 + Math.floor(r() * 2), crush: 26 * c.power * s, w: 1.35, runners: 2 + Math.floor(r() * 2), branch: .09, chip: 11 * s, sparkles: 8 });
    },
    fist(c, r, x, y, s) {
      // Düşük enerjili, geniş temas: iki yakın merkezden kısa, sığ çatlaklar
      fracture(r, x - 10 * s, y, { rays: 5 + Math.floor(r() * 3), reach: (60 + r() * 50) * s, rings: 2, crush: 3, w: .85, branch: .03, sparkles: 2 });
      fracture(r, x + 12 * s, y + 3 * s, { rays: 4 + Math.floor(r() * 3), reach: (50 + r() * 40) * s, rings: 1, crush: 3, w: .8, branch: .03, sparkles: 1 });
    },
    pistol(c, r, x, y, s) { hole(r, x, y, 4.5 * s, (60 + r() * 60) * s); },
    shotgun(c, r, x, y, s) {
      const n = 8 + Math.floor(r() * 6), spread = 55 * s;
      glow(x, y, spread * 1.3, .12);
      for (let i = 0; i < n; i++) {
        const a = r() * Math.PI * 2, d = Math.sqrt(r()) * spread;
        hole(r, x + Math.cos(a) * d, y + Math.sin(a) * d, 2.4 * s, (22 + r() * 30) * s);
      }
    },
    knife(c, r, x, y) {
      // Bıçak, ucunun geçtiği yolu kazır. Yol sabit aralıklarla örneklenir ve her noktanın
      // pürüzü konumuna bağlı tohumdan gelir: çizik uzadıkça önceki kısmı hiç değişmez.
      const raw = c.pts ? c.pts.map(([u, v]) => [u * W(), v * H()]) : [[x, y], [c.x2 * W(), c.y2 * H()]];
      const STEP = 7, P = [raw[0]];
      let carry = 0;
      for (let i = 1; i < raw.length; i++) {
        let [ax, ay] = raw[i - 1]; const [bx, by] = raw[i], d = Math.hypot(bx - ax, by - ay);
        if (!d) continue;
        let pos = STEP - carry;
        while (pos <= d) { P.push([ax + (bx - ax) * pos / d, ay + (by - ay) * pos / d]); pos += STEP; }
        carry = d - (pos - STEP);
      }
      if (P.length < 2) return;
      const N = P.map((_, k) => {
        const [ax, ay] = P[Math.max(0, k - 2)], [bx, by] = P[Math.min(P.length - 1, k + 2)];
        const l = Math.hypot(bx - ax, by - ay) || 1; return [-(by - ay) / l, (bx - ax) / l];
      });
      const h = (i, k) => { let v = (c.seed ^ Math.imul(i + 1, 374761393) ^ Math.imul(k + 1, 668265263)) >>> 0; v = Math.imul(v ^ (v >>> 13), 1274126177); return ((v ^ (v >>> 16)) >>> 0) / 4294967296; };
      const lines = 2 + Math.floor(r() * 3);
      for (let i = 0; i < lines; i++) {
        const off = (i - lines / 2) * (1.6 + r() * 1.5), p = new Path2D();
        // Yan çizgiler yol boyunca yer yer kesilir (bıçak ağzı cama her yerde aynı değmez)
        let on = false;
        for (let k = 0; k < P.length; k++) {
          const skip = i > 0 && h(i + 50, k >> 2) < .18, j = (h(i, k) - .5) * 1.4;
          if (skip || k < 1 + Math.floor(h(i + 90, 0) * 2)) { on = false; continue; }
          const px = P[k][0] + N[k][0] * (off + j), py = P[k][1] + N[k][1] * (off + j);
          on ? p.lineTo(px, py) : p.moveTo(px, py); on = true;
        }
        stroke(p, i === 0 ? 1.3 : .6, i === 0 ? .85 : .5);
      }
      // Kenardan sıçrayan küçük kıymıklar
      for (let k = 1; k < P.length; k++) {
        if (h(200, k) > .32) continue;
        const [px, py] = P[k], [nx, ny] = N[k], side = h(201, k) < .5 ? -1 : 1, l = 1 + h(202, k) * 3;
        const ux = ny, uy = -nx, q = (h(203, k) - .5) * 3;
        const p = new Path2D(); p.moveTo(px, py); p.lineTo(px + nx * side * l - ux * q, py + ny * side * l - uy * q);
        stroke(p, .4, .35);
      }
    },
    water(c, r, x, y, s, t = 1) {
      // Telefon camı yağ ve su iter: su yayılmaz, çok sayıda küçük, yuvarlak boncuk damlaya ayrılır.
      // Yalnız iri damlalar ağırlığıyla kısa bir yol kayar ve arkasında minik damlacık izi bırakır.
      const spread = (c.spray ? 38 : 60) * s, n = (c.spray ? 14 : 26) + Math.floor(r() * 12), drops = [];
      for (let i = 0; i < n; i++) {
        const a = r() * Math.PI * 2, d = Math.pow(r(), 1.3) * spread;
        const big = r() < .12 * (1 - d / spread);
        const rad = (big ? 4.5 + r() * 3 : .8 + Math.pow(r(), 2) * 3.2) * s;
        drops.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d * .85, rad, slide: rad > 5.5 * s && r() < .6 ? (18 + r() * 55) * s : 0, wob: r() });
      }
      const k = Math.max(0, Math.min(1, (t - .15) / .85)), ease = 1 - (1 - k) ** 3;
      for (const d of drops) {
        let dy = 0;
        if (d.slide) {
          dy = d.slide * ease;
          // Kayan damlanın geride bıraktığı minik damlacıklar
          const tr = rng(Math.floor(d.wob * 1e9));
          for (let j = 4; j < dy; j += 5 + tr() * 6) drop(d.x + (tr() - .5) * 1.6 + (d.wob - .5) * j * .05, d.y + j, (.5 + tr() * .9) * s);
        }
        drop(d.x + (d.slide ? (d.wob - .5) * dy * .05 : 0), d.y + dy, d.rad * (d.slide ? 1 - ease * .2 : 1));
      }
    },
    // Basılı tutma: cama bastırdıkça çatlaklar yavaşça ilerler; dayanamazsa patlar
    press(c, r, x, y, s) {
      const b = { hammer: [10, 210], rock: [14, 290], fist: [7, 160] }[c.b] || [10, 210];
      const p = Math.min(1, c.p || 0);
      fracture(r, x, y, { rays: b[0], reach: b[1] * s, grow: .15 + .85 * p, rings: Math.round(p * 3), crush: c.burst ? 18 * s : 0, w: 1.1, branch: .08, kink: .1, runners: c.burst ? 2 + Math.floor(r() * 2) : 0, chip: c.burst ? 10 * s : 0, sparkles: Math.round(p * 5) });
    },
    torch(c, r, x, y, s) {
      const rad = (60 + r() * 40) * s * (c.p || 1);
      // Süngerle silinmiş is: aynı rastgele diziyi korumak için görünmez çizilir, yalnız çatlaklar kalır
      if (c.clean) ctx.globalAlpha = 0;
      // İs ve yanık: düzensiz lekeler
      for (let i = 0; i < 14; i++) {
        const a = r() * Math.PI * 2, d = r() * rad * .55, rr = rad * (.35 + r() * .5);
        const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
        const g = ctx.createRadialGradient(px, py, 0, px, py, rr);
        g.addColorStop(0, "rgba(18,10,4,.35)"); g.addColorStop(.6, "rgba(60,30,8,.14)"); g.addColorStop(1, "rgba(60,30,8,0)");
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(px, py, rr, 0, Math.PI * 2); ctx.fill();
      }
      const g = ctx.createRadialGradient(x, y, rad * .6, x, y, rad * 1.1);
      g.addColorStop(0, "rgba(255,140,40,0)"); g.addColorStop(.5, "rgba(255,140,40,.12)"); g.addColorStop(1, "rgba(255,140,40,0)");
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rad * 1.1, 0, Math.PI * 2); ctx.fill();
      for (let i = 0; i < 90; i++) {
        const a = r() * Math.PI * 2, d = r() * rad;
        ctx.fillStyle = `rgba(0,0,0,${.2 + r() * .3})`; ctx.fillRect(x + Math.cos(a) * d, y + Math.sin(a) * d, 1 + r() * 1.5, 1 + r() * 1.5);
      }
      ctx.globalAlpha = 1;
      if (c.clean && !c.hot) { ctx.globalAlpha = 0; }
      // Isıl şok çatlakları: ısınan cam kıvrımlı, uzun çatlaklarla kırılır
      fracture(r, x, y, { rays: (c.hot ? 7 : 3) + Math.floor(r() * 3), reach: rad * (c.hot ? 2.4 : 1.8), rings: c.hot ? 2 : 0, crush: 0, w: .8, kink: .5, branch: .08, sparkles: 1 });
      ctx.globalAlpha = 1;
    },
  };
  function drop(x, y, rad) {
    if (rad < 1.2) { ctx.fillStyle = "rgba(220,235,255,.35)"; ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill(); return; }
    const g = ctx.createRadialGradient(x - rad * .3, y - rad * .35, rad * .1, x, y, rad);
    g.addColorStop(0, "rgba(255,255,255,.06)"); g.addColorStop(.75, "rgba(170,210,255,.08)"); g.addColorStop(1, "rgba(0,8,25,.32)");
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, rad, Math.PI * .1, Math.PI * .9); ctx.strokeStyle = "rgba(255,255,255,.35)"; ctx.lineWidth = Math.max(.6, rad * .12); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(x - rad * .35, y - rad * .4, rad * .28, rad * .16, -.6, 0, Math.PI * 2); ctx.fillStyle = "rgba(255,255,255,.85)"; ctx.fill();
  }
  function one(c, t) {
    if (c.w === "water" && ctx === ctx0Init) return;
    const r = rng(c.seed), lo = owner + 1;
    if (c.w === "press") { ignoreLo = c.ilo ?? prevLo; ignoreHi = c.ihi ?? prevHi; }
    (DRAW[c.w] || DRAW.hammer)(c, r, c.x * W(), c.y * H(), scale(), t);
    ignoreLo = 1; ignoreHi = 0;
    if (!dry) { prevLo = lo; prevHi = owner; }
  }
  // Hareketli izler (su) önce geçici katmanda oynatılır, bitince kalıcı cama işlenir.
  const fx = document.createElement("canvas");
  fx.className = "fx"; fx.setAttribute("aria-hidden", "true");
  cv.after(fx);
  const fctx = fx.getContext("2d");
  // Geçici katman döngüsü: su animasyonları ve basılı tutma önizlemeleri aynı anda çizilir
  const layers = new Set();
  let looping = false;
  function fxSize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (fx.width !== Math.round(W() * dpr) || fx.height !== Math.round(H() * dpr)) {
      fx.width = Math.round(W() * dpr); fx.height = Math.round(H() * dpr);
    }
    fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function loop(now) {
    fxSize();
    fctx.clearRect(0, 0, W(), H());
    for (const f of [...layers]) if (f(now) === false) layers.delete(f);
    if (layers.size) requestAnimationFrame(loop);
    else { fctx.clearRect(0, 0, W(), H()); looping = false; }
  }
  function layer(f) { layers.add(f); if (!looping) { looping = true; requestAnimationFrame(loop); } return () => layers.delete(f); }
  // Bir izi geçici katmana çizer (kalıcı cama ve çatlak ızgarasına dokunmadan)
  function preview(c, t) {
    const keep = ctx, o = owner, pl = prevLo, ph = prevHi;
    ctx = fctx; dry = true;
    try { one(c, t); } finally { ctx = keep; dry = false; owner = o; prevLo = pl; prevHi = ph; }
  }
  function animate(c, dur, done) {
    const t0 = performance.now(), x = c.x * W(), y = c.y * H();
    const sx = W() * (.3 + Math.random() * .4), sy = H() + 20;
    layer((now) => {
      const t = Math.min(1, (now - t0) / dur);
      // Fışkıran su hüzmesi
      if (t < .22 && !c.spray) {
        const k = t / .22, p = new Path2D();
        p.moveTo(sx, sy); p.quadraticCurveTo((sx + x) / 2, Math.min(sy, y) - 80, sx + (x - sx) * Math.min(1, k * 1.6), sy + (y - sy) * Math.min(1, k * 1.6));
        fctx.lineCap = "round";
        fctx.strokeStyle = `rgba(200,235,255,${.55 * (1 - k)})`; fctx.lineWidth = 7; fctx.stroke(p);
        fctx.strokeStyle = `rgba(255,255,255,${.8 * (1 - k)})`; fctx.lineWidth = 2; fctx.stroke(p);
      }
      if (t > (c.spray ? 0 : .12)) preview(c, t);
      if (t >= 1) { done(); return false; }
    });
  }
  let ctx = ctx0Init;
  function ctx0() { return ctx; }
  function setCtx(x) { ctx = x; }
  function draw() {
    size();
    ctx.clearRect(0, 0, W(), H());
    grid = new Map(); owner = 0; prevLo = 1; prevHi = 0;
    if (state.settings.theme !== "glass") return Glare.mask(null);
    for (const c of state.cracks) if (c.w !== "water") one(c, 1);
    drawWet();
    Glare.mask(mcv);
  }
  // Kalıcı bir iz ekler: kaydeder, çizer, ses/titreşim/parçacık ve ekran hasarı
  function commit(c, { sound = true, fxOn = true, weight } = {}) {
    const x = c.x * W(), y = c.y * H(), w = c.w;
    if (state.cracks.length >= MAX) { if (sound) Sfx.play(w, .5, c); Screen.hit(w, x, y, weight); return null; }
    state.cracks.push(c); save();
    if (w === "water") {
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches) animate(c, c.spray ? 900 : 1200, drawWet);
      else drawWet();
    } else one(c, 1);
    Glare.mask(mcv);
    // Zaten kırık bir yere ağır darbe: parçalar yerinden oynar, iç içe geçer
    if (["hammer", "rock", "fist", "shotgun"].includes(w) && !c.auto) {
      const near = state.cracks.filter((o) => o !== c && !["water", "blood", "torch", "shift"].includes(o.w) && Math.hypot((o.x - c.x) * W(), (o.y - c.y) * H()) < 90).length;
      if (near >= 2 && state.cracks.length < MAX) setTimeout(() => {
        commit(mark("shift", x, y, { quiet: true, power: w === "rock" || w === "shotgun" ? 1.4 : 1 }), { sound: false, fxOn: false, weight: .5 });
        Sfx.play("knife", .6, {});
      }, 60);
    }
    if (sound) Sfx.play(w, c.power, c);
    if (fxOn) Particles.burst(c, x, y);
    Screen.hit(w === "press" ? c.b : w, x, (c.y2 != null ? (y + c.y2 * H()) / 2 : y), weight);
    const vib = { water: [15, 30, 15], pistol: [25], shotgun: [60, 20, 40], knife: [8, 10, 8, 10, 8], torch: [10, 30, 10, 30, 10, 30], rock: [80], fist: [40] }[w] || [12, 20, 8, 15, 30];
    if (!c.quiet && w !== "water") haptic(vib);
    if (!["knife", "torch", "water", "press", "blood", "shift"].includes(w) && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      document.body.classList.remove("shake", "shake-big"); void document.body.offsetWidth;
      document.body.classList.add(w === "rock" || w === "shotgun" ? "shake-big" : "shake");
    }
    updateCrackCount();
    return c;
  }
  const mark = (w, x, y, extra = {}) => ({ w, x: x / W(), y: y / H(), seed: (Math.random() * 2 ** 32) >>> 0, power: .8 + Math.random() * .5, at: Date.now(), ...extra });
  function add(x, y, extra = {}) { return commit(mark(state.settings.weapon || "hammer", x, y, extra)); }
  // Basılı tutma önizlemesi: geçici katmanda büyüyen iz; bitince commit edilir
  function hold(c) {
    c.ilo = prevLo; c.ihi = prevHi;
    const stop = layer(() => { preview(c, 1); });
    return { stop };
  }
  // Silecekle temizleme: bez soldan sağa geçer, arkasında cam pırıl pırıl kalır.
  // Sünger yalnız yüzeydeki kiri siler: su damlaları ve is. Çatlak ve çizikler camın içindedir, kalır.
  const dirty = (c) => c.w === "water" || c.w === "blood" || (c.w === "torch" && !c.clean);
  let wiping = false;
  function wipe() {
    if (wiping) return;
    if (!state.cracks.some(dirty)) return toast(state.cracks.length ? "Çatlaklar süngerle çıkmaz, 🔧 kullan" : "Cam zaten temiz");
    wiping = true;
    Sfx.squeak();
    // Silinecek izleri ayrı bir katmana taşı; kalıcı cam onlarsız yeniden çizilir
    const all = state.cracks;
    const layerCv = document.createElement("canvas"); layerCv.className = "fx wipe-layer";
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    layerCv.width = Math.round(W() * dpr); layerCv.height = Math.round(H() * dpr);
    const lctx = layerCv.getContext("2d"); lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    state.cracks = all.map((c) => (c.w === "torch" && !c.clean ? { ...c, clean: true } : c)).filter((c) => c.w !== "water" && c.w !== "blood");
    draw();
    const keep = ctx; ctx = lctx; dry = true;
    try { for (const c of all) if (dirty(c)) one(c, 1); } finally { ctx = keep; dry = false; }
    cv.after(layerCv);
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const sponge = document.createElement("div");
    sponge.className = "sponge"; sponge.textContent = "🧽";
    document.body.appendChild(sponge);
    const dur = reduce ? 1 : 900, t0 = performance.now();
    (function step(t) {
      const k = Math.min(1, (t - t0) / dur);
      const e = 1 - (1 - k) ** 2;
      layerCv.style.clipPath = `inset(0 0 0 ${e * 100}%)`;
      sponge.style.transform = `translate(${e * (W() + 80) - 80}px, ${H() * .5 + Math.sin(k * Math.PI * 6) * H() * .3 - 40}px) rotate(${Math.sin(k * 30) * 15}deg)`;
      if (k < 1) return requestAnimationFrame(step);
      sponge.remove(); layerCv.remove();
      save(); updateCrackCount();
      wiping = false;

    })(t0);
  }
  // Telefonda adres çubuğu gizlenip açılınca da "resize" gelir; o küçük yükseklik
  // değişimlerinde yeniden çizme (katman CSS ile tam ekrana zaten uyuyor).
  let rt, lastW = innerWidth, lastH = VH();
  addEventListener("resize", () => {
    clearTimeout(rt);
    rt = setTimeout(() => {
      if (innerWidth === lastW && Math.abs(VH() - lastH) < lastH * .2) return;
      lastW = innerWidth; lastH = VH(); draw(); Screen.draw();
    }, 200);
  });
  return { draw, add, wipe, commit, mark, hold, layer, preview };
})();

// ---------- Parçacıklar ----------
// Darbe anının kendisi: uçuşan cam kıymıkları, toz, namlu alevi, kıvılcım, su damlacıkları, duman.
// Yerçekimiyle düşer, döner ve söner; kalıcı ize dönüşmez.
const Particles = (() => {
  const cv = document.createElement("canvas"), ctx = cv.getContext("2d");
  cv.className = "pfx"; cv.setAttribute("aria-hidden", "true");
  document.body.appendChild(cv);
  const ps = [];
  let running = false, last = 0;
  const reduce = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const R = (a, b) => a + Math.random() * (b - a);
  function size() {
    const dpr = Math.min(devicePixelRatio || 1, 2), w = Math.round(innerWidth * dpr), h = Math.round(VH() * dpr);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function add(p) { ps.push(p); if (!running) { running = true; last = performance.now(); requestAnimationFrame(step); } }
  function shard(x, y, sp) {
    const a = R(0, Math.PI * 2), v = R(.2, 1) * sp;
    const pts = []; const n = 3 + Math.floor(R(0, 2)), sz = R(1.5, 5.5);
    for (let i = 0; i < n; i++) { const t = i / n * Math.PI * 2 + R(-.4, .4); pts.push([Math.cos(t) * sz * R(.5, 1.2), Math.sin(t) * sz * R(.5, 1.2)]); }
    add({ k: "shard", x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - R(.1, .4) * sp, g: 1500, life: R(.5, 1.1), age: 0, rot: R(0, 6), vr: R(-14, 14), pts });
  }
  function dust(x, y, sp, col = "255,255,255") { const a = R(0, Math.PI * 2), v = R(.05, .6) * sp; add({ k: "dot", x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 120, drag: 2.5, life: R(.3, .9), age: 0, r: R(.6, 1.6), col }); }
  function spark(x, y, sp, a0 = null, col = "255,210,120") {
    const a = a0 ?? R(0, Math.PI * 2), v = R(.4, 1) * sp;
    add({ k: "spark", x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 600, life: R(.12, .35), age: 0, col });
  }
  function flash(x, y, r, col = "255,255,255", life = .08) { add({ k: "flash", x, y, r, life, age: 0, col }); }
  function drop(x, y, sp, col) { const a = R(0, Math.PI * 2), v = R(.2, 1) * sp; add({ k: "drop", x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - R(.2, .6) * sp, g: 1800, life: R(.4, .9), age: 0, r: R(1, 3.2), col }); }
  function smoke(x, y) { add({ k: "smoke", x: x + R(-10, 10), y, vx: R(-15, 15), vy: R(-70, -35), g: 0, life: R(1, 1.8), age: 0, r: R(6, 12) }); }
  function ember(x, y) { add({ k: "spark", x: x + R(-25, 25), y: y + R(-10, 10), vx: R(-30, 30), vy: R(-160, -60), g: -40, life: R(.4, 1), age: 0, col: "255,150,40" }); }
  function step(now) {
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    size(); ctx.clearRect(0, 0, innerWidth, VH());
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i]; p.age += dt;
      if (p.age >= p.life) { ps.splice(i, 1); continue; }
      const k = 1 - p.age / p.life;
      if (p.vx != null) {
        if (p.drag) { p.vx *= Math.exp(-p.drag * dt); p.vy *= Math.exp(-p.drag * dt); }
        p.vy += (p.g || 0) * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      }
      if (p.k === "shard") {
        p.rot += p.vr * dt;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.beginPath(); p.pts.forEach(([a, b], j) => (j ? ctx.lineTo(a, b) : ctx.moveTo(a, b))); ctx.closePath();
        // Dönen kıymık ışığı yakaladıkça parlar
        const glint = .35 + .65 * Math.abs(Math.sin(p.rot * 1.7));
        ctx.fillStyle = `rgba(225,240,255,${(.25 + .45 * glint) * k})`; ctx.fill();
        ctx.strokeStyle = `rgba(255,255,255,${.8 * k * glint})`; ctx.lineWidth = .7; ctx.stroke();
        ctx.restore();
      } else if (p.k === "dot") {
        ctx.fillStyle = `rgba(${p.col},${.7 * k})`; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      } else if (p.k === "spark") {
        ctx.strokeStyle = `rgba(${p.col},${k})`; ctx.lineWidth = 1.4; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * .025, p.y - p.vy * .025); ctx.stroke();
      } else if (p.k === "flash") {
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * (1.2 - k * .2));
        g.addColorStop(0, `rgba(255,255,255,${k})`); g.addColorStop(.25, `rgba(${p.col},${.8 * k})`); g.addColorStop(1, `rgba(${p.col},0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 1.2, 0, Math.PI * 2); ctx.fill();
      } else if (p.k === "drop") {
        ctx.fillStyle = `rgba(${p.col || "200,230,255"},${.75 * k})`; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = `rgba(255,255,255,${.9 * k})`; ctx.beginPath(); ctx.arc(p.x - p.r * .3, p.y - p.r * .3, p.r * .35, 0, Math.PI * 2); ctx.fill();
      } else if (p.k === "smoke") {
        const rr = p.r * (1 + (1 - k) * 2.5);
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rr);
        g.addColorStop(0, `rgba(60,55,50,${.28 * k})`); g.addColorStop(1, "rgba(60,55,50,0)");
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, rr, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (ps.length) requestAnimationFrame(step);
    else { ctx.clearRect(0, 0, innerWidth, VH()); running = false; }
  }
  function burst(c, x, y) {
    if (reduce() || state.settings.theme !== "glass") return;
    const w = c.w === "press" ? (c.burst ? "rock" : null) : c.w;
    const n = (k) => Math.round(k * (c.power || 1));
    switch (w) {
      case "hammer": flash(x, y, 26); for (let i = 0; i < n(16); i++) shard(x, y, 420); for (let i = 0; i < n(22); i++) dust(x, y, 260); break;
      case "rock": flash(x, y, 40); for (let i = 0; i < n(36); i++) shard(x, y, 620); for (let i = 0; i < n(45); i++) dust(x, y, 380); break;
      case "fist": for (let i = 0; i < 10; i++) dust(x, y, 160); for (let i = 0; i < 4; i++) shard(x, y, 220); break;
      case "pistol": {
        flash(x, y, 34, "255,190,90", .06);
        for (let i = 0; i < 10; i++) spark(x, y, 700);
        for (let i = 0; i < 6; i++) shard(x, y, 380);
        for (let i = 0; i < 16; i++) dust(x, y, 300);
        break;
      }
      case "shotgun": flash(x, y, 70, "255,180,80", .09); for (let i = 0; i < 26; i++) spark(x, y, 900); for (let i = 0; i < 22; i++) shard(x, y, 560); for (let i = 0; i < 40; i++) dust(x, y, 420); break;
      case "water": for (let i = 0; i < (c.spray ? 8 : 26); i++) drop(x, y, 380); break;
      case "torch": for (let i = 0; i < 6; i++) smoke(x, y); for (let i = 0; i < 12; i++) ember(x, y); break;
      case "knife": {
        const x2 = c.x2 * innerWidth, y2 = c.y2 * VH();
        for (let i = 0; i < 10; i++) { const t = Math.random(); spark(x + (x2 - x) * t, y + (y2 - y) * t, 260, null, "255,255,255"); dust(x + (x2 - x) * t, y + (y2 - y) * t, 80); }
        break;
      }
    }
  }
  return { burst, shard, dust, spark, flash, drop, smoke, ember };
})();

// ---------- Silah sesleri ----------
// Gerçek kayıtlar (CC0 / CC BY, bkz. sfx/CREDITS.md) + Web Audio ile üretilen katmanlar.
const Sfx = (() => {
  function ac() { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume?.(); return audioCtx; }
  // Üst üste binen kayıtlar patlamasın diye her şey bir sıkıştırıcıdan geçer
  let master = null;
  function out(a) {
    if (!master || master.context !== a) {
      master = a.createDynamicsCompressor();
      master.threshold.value = -12; master.knee.value = 8; master.ratio.value = 5; master.attack.value = .002; master.release.value = .18;
      master.connect(a.destination);
    }
    return master;
  }
  // ----- Gerçek kayıtlar -----
  const SAMPLES = ["glass-hit-1", "glass-hit-2", "glass-break-1", "glass-break-3", "glass-break-4", "glass-break-6", "window-break", "bottle-break",
    "glass-fall-2", "glass-fall-4", "gun-shot", "shotgun", "ric-1", "ric-2", "shell", "punch-1", "punch-2", "knife-1", "knife-2",
    "splash-1", "splash-2", "water-loop", "creak-1", "creak-2", "creak-3", "creak-4", "hum"];
  const buf = {};
  let loading = null;
  function load() {
    if (loading) return loading;
    const a = ac();
    loading = Promise.all(SAMPLES.map((n) => fetch(`sfx/${n}.mp3`).then((r) => r.ok ? r.arrayBuffer() : Promise.reject())
      .then((ab) => new Promise((res) => a.decodeAudioData(ab, (b) => { buf[n] = b; res(); }, () => res()))).catch(() => {})));
    return loading;
  }
  const pick = (...n) => n[Math.floor(Math.random() * n.length)];
  function smp(name, { gain = 1, rate = 1, at = 0, vary = .06, loop = false } = {}) {
    const a = ac(), b = buf[name];
    if (!b) return null;
    const src = a.createBufferSource(); src.buffer = b; src.loop = loop;
    src.playbackRate.value = rate * (1 + (Math.random() - .5) * 2 * vary);
    const g = a.createGain(); g.gain.value = gain;
    src.connect(g).connect(out(a)); src.start(a.currentTime + at);
    return { src, g };
  }
  const ready = () => !!buf["glass-break-1"];
  function noise(a, dur, { type = "highpass", freq = 1800, q = .7, gain = .5, attack = .002, decay, sweep, at = 0 } = {}) {
    const len = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = a.createBufferSource(); src.buffer = buf;
    const f = a.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const now = a.currentTime + at;
    if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, now + dur);
    const g = a.createGain();
    g.gain.setValueAtTime(.0001, now);
    g.gain.exponentialRampToValueAtTime(gain, now + attack);
    g.gain.exponentialRampToValueAtTime(.0001, now + (decay || dur));
    src.connect(f).connect(g).connect(out(a)); src.start(now); src.stop(now + dur);
  }
  function tone(a, f0, f1, dur, gain, type = "sine", at = 0) {
    const o = a.createOscillator(), g = a.createGain(), now = a.currentTime + at;
    o.type = type; o.frequency.setValueAtTime(f0, now); o.frequency.exponentialRampToValueAtTime(f1, now + dur);
    g.gain.setValueAtTime(.0001, now); g.gain.exponentialRampToValueAtTime(gain, now + .005); g.gain.exponentialRampToValueAtTime(.0001, now + dur);
    o.connect(g).connect(out(a)); o.start(now); o.stop(now + dur + .02);
  }
  // Çatırtı: art arda kısa gürültü patlamaları + tiz cam şıngırtısı
  function crackle(a, power = 1, len = .5) {
    const n = Math.floor(a.sampleRate * len), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
    const pops = Math.floor((18 + Math.random() * 14) * power);
    for (let i = 0; i < pops; i++) {
      const t0 = Math.floor(Math.pow(Math.random(), 2.2) * n * .85), pl = 40 + Math.floor(Math.random() * 400), amp = (1 - t0 / n) * (.4 + Math.random() * .6);
      for (let k = 0; k < pl && t0 + k < n; k++) d[t0 + k] += (Math.random() * 2 - 1) * amp * Math.exp(-k / (pl / 4));
    }
    const src = a.createBufferSource(); src.buffer = buf;
    const hp = a.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 1800;
    const g = a.createGain(); g.gain.value = .55 * Math.min(1.3, power);
    src.connect(hp).connect(g).connect(out(a)); src.start();
    [3150, 4720, 6280].forEach((f, i) => tone(a, f * (.95 + Math.random() * .1), f, .25 + Math.random() * .2, .05 / (i + 1)));
  }
  // Kırılan camdan düşen kırıntılar: darbeden sonra yarım saniye boyunca tiz şıkırtılar
  function shards(a, n, spread = .7) {
    for (let i = 0; i < n; i++) {
      const f = 3500 + Math.random() * 6500, at = .06 + Math.pow(Math.random(), 1.6) * spread;
      tone(a, f, f * (.96 + Math.random() * .03), .02 + Math.random() * .06, .035 * (1 - i / n) + .006, "sine", at);
      if (Math.random() < .4) noise(a, .015, { type: "highpass", freq: 6000, gain: .08, decay: .014, at });
    }
  }
  function real(w, power, c) {
    const hit = () => smp(pick("glass-hit-1", "glass-hit-2"), { gain: .55, rate: 1.1 });
    switch (w) {
      case "hammer":
        hit(); smp(pick("glass-break-1", "glass-break-3", "glass-break-4"), { gain: .85 * power });
        smp(pick("glass-fall-2", "glass-fall-4"), { gain: .45, at: .12 + Math.random() * .1 }); return true;
      case "rock":
        smp(pick("punch-1", "punch-2"), { gain: .6, rate: .55 });
        smp("window-break", { gain: 1 }); smp("glass-break-6", { gain: .8, at: .02 });
        smp("glass-fall-2", { gain: .7, at: .28 }); smp("glass-fall-4", { gain: .5, at: .55 }); return true;
      case "fist":
        smp(pick("punch-1", "punch-2"), { gain: .95 }); smp("glass-break-4", { gain: .4 * power, at: .01, rate: 1.1 }); return true;
      case "pistol":
        smp("gun-shot", { gain: c?.auto ? .85 : 1 }); smp(pick("glass-hit-1", "glass-hit-2"), { gain: .6, at: .008, rate: 1.4 });
        if (Math.random() < (c?.auto ? .12 : .3)) smp(pick("ric-1", "ric-2"), { gain: .35, at: .04 });
        if (!c?.auto || Math.random() < .4) smp("shell", { gain: .3, at: .28 + Math.random() * .25, rate: 1.15 }); return true;
      case "shotgun":
        smp("shotgun", { gain: 1 }); smp("glass-break-6", { gain: .85, at: .015 }); smp("glass-fall-4", { gain: .6, at: .3 });
        smp("glass-fall-2", { gain: .4, at: .55 }); return true;
      case "water": smp(pick("splash-1", "splash-2"), { gain: c?.spray ? .35 : .8, rate: c?.spray ? 1.3 : 1 }); return true;
      case "knife": smp(pick("knife-1", "knife-2"), { gain: .9 }); return true;
      case "press":
        if (c?.burst) { smp("window-break", { gain: 1 }); smp("bottle-break", { gain: .55, at: .04 }); smp("glass-fall-2", { gain: .7, at: .35 }); smp("glass-fall-4", { gain: .5, at: .6 }); }
        else smp(pick("creak-1", "creak-2", "creak-3", "creak-4"), { gain: .5, rate: 2.2 });
        return true;
    }
    return false;
  }
  function play(w, power = 1, c = null) {
    if (!state.settings.sound) return;
    try {
      const a = ac();
      load();
      if (ready() && real(w, power, c)) {
        if (["hammer", "rock", "shotgun"].includes(w) || c?.burst) shards(a, w === "hammer" ? 5 : 12, 1);
        return;
      }
      // İlk temasın keskin "tık" sesi
      if (!["water", "torch", "knife"].includes(w)) noise(a, .012, { type: "highpass", freq: 2500, gain: .9, attack: .0008, decay: .011 });
      const n = { hammer: 12, rock: 26, fist: 6, pistol: 8, shotgun: 30 }[w];
      if (n) shards(a, Math.round(n * power), w === "rock" || w === "shotgun" ? 1.1 : .7);
      switch (w) {
        case "pistol":
          noise(a, .25, { type: "lowpass", freq: 3000, sweep: 300, gain: .9, decay: .2 });
          tone(a, 160, 40, .18, .5);
          crackle(a, .5, .3); break;
        case "shotgun":
          noise(a, .5, { type: "lowpass", freq: 2200, sweep: 150, gain: 1, decay: .45 });
          tone(a, 110, 30, .35, .7);
          crackle(a, 1.4, .6); break;
        case "knife":
          noise(a, .35, { type: "bandpass", freq: 5000, q: 6, sweep: 9000, gain: .35, attack: .04, decay: .34 });
          tone(a, 7000, 7600, .3, .02, "triangle"); break;
        case "rock":
          tone(a, 90, 35, .3, .6);
          crackle(a, 1.6, .8); break;
        case "fist":
          tone(a, 120, 45, .18, .7);
          noise(a, .1, { type: "lowpass", freq: 600, gain: .5, decay: .09 });
          crackle(a, .6, .4); break;
        case "water":
          noise(a, .3, { type: "bandpass", freq: 900, q: 1.2, sweep: 2600, gain: .5, attack: .03, decay: .28 });
          for (let i = 0; i < 9; i++) { const f = 1400 + Math.random() * 2200; tone(a, f, f * 1.6, .05, .05, "sine", .18 + Math.random() * .45); }
          noise(a, .25, { type: "highpass", freq: 3500, gain: .12, attack: .02, decay: .24, at: .15 });
          break;
        case "torch":
          noise(a, .8, { type: "lowpass", freq: 400, sweep: 1600, gain: .45, attack: .15, decay: .78 });
          for (let i = 0; i < 6; i++) noise(a, .03, { type: "highpass", freq: 3000, gain: .2, at: .1 + Math.random() * .6 });
          break;
        default: crackle(a, power);
      }
    } catch {}
  }
  function squeak() {
    if (!state.settings.sound) return;
    try {
      const a = ac();
      for (let i = 0; i < 4; i++) {
        tone(a, 1400 + i * 90, 1900 + i * 60, .16, .06, "sine", i * .2);
        noise(a, .2, { type: "bandpass", freq: 2500, q: 2, gain: .08, attack: .05, decay: .19, at: i * .2 });
      }
    } catch {}
  }
  // Elektrik vızıltısı: aşama arttıkça daha uzun ve boğuk; ölü ekranda kapanma sesi
  function buzz(st) {
    if (!state.settings.sound) return;
    try {
      const a = ac();
      tone(a, 60, 58, .35 + st * .2, .18, "sawtooth");
      tone(a, 120, 110, .3 + st * .2, .08, "square");
      noise(a, .4, { type: "bandpass", freq: 3000, q: 3, gain: .15, decay: .38 });
      if (st === 3) tone(a, 900, 40, 1.1, .2, "sine", .3);
      smp("hum", { gain: .25 + st * .15, rate: 1 - st * .12 });
    } catch {}
  }
  function ratchet() {
    if (!state.settings.sound) return;
    try {
      const a = ac();
      for (let i = 0; i < 14; i++) noise(a, .03, { type: "bandpass", freq: 2200 + (i % 2) * 600, q: 4, gain: .25, decay: .025, at: i * .11 });
      tone(a, 520, 1040, .25, .08, "sine", 1.6);
      tone(a, 780, 1560, .3, .06, "sine", 1.75);
    } catch {}
  }
  // Basınç altındaki camın gıcırtısı: kayıt tize çekilir, baskı arttıkça yükselir
  function creak(p) {
    if (!state.settings.sound) return;
    try {
      const a = ac();
      if (!smp(pick("creak-1", "creak-2", "creak-3", "creak-4"), { gain: .2 + .7 * p, rate: 1.7 + Math.random() * .9 + p * .5, vary: .1 })) crackle(a, .3 + p * .5, .25);
      if (Math.random() < .5 + p * .4) tone(a, 5000 + Math.random() * 4000, 4800, .025, .03 + p * .04, "sine", Math.random() * .1);
    } catch {}
  }
  // Sürekli sesler (su püskürtme, alev): durdurulana kadar çalar, yumuşakça kısılır
  function sustain(kind) {
    if (!state.settings.sound) return { stop() {} };
    try {
      const a = ac(), g = a.createGain();
      g.gain.setValueAtTime(.0001, a.currentTime); g.gain.exponentialRampToValueAtTime(1, a.currentTime + .12);
      g.connect(out(a));
      let src;
      if (kind === "water" && buf["water-loop"]) {
        src = a.createBufferSource(); src.buffer = buf["water-loop"]; src.loop = true; src.playbackRate.value = 1.25;
        const f = a.createBiquadFilter(); f.type = "highpass"; f.frequency.value = 500;
        const v = a.createGain(); v.gain.value = .6; src.connect(f).connect(v).connect(g);
      } else {
        // Alev: döngülü gürültü, alçak geçiren filtre ve titreyen kazanç
        const len = a.sampleRate * 2, b = a.createBuffer(1, len, a.sampleRate), d = b.getChannelData(0);
        let last = 0; for (let i = 0; i < len; i++) { last = last * .97 + (Math.random() * 2 - 1) * .3; d[i] = last; }
        src = a.createBufferSource(); src.buffer = b; src.loop = true;
        const f = a.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = kind === "water" ? 2500 : 700;
        const lfo = a.createOscillator(), lg = a.createGain(); lfo.frequency.value = 7; lg.gain.value = .25; lfo.connect(lg);
        const v = a.createGain(); v.gain.value = .8; lg.connect(v.gain); lfo.start();
        src.connect(f).connect(v).connect(g);
      }
      src.start();
      return { stop() { try { g.gain.cancelScheduledValues(a.currentTime); g.gain.setValueAtTime(g.gain.value, a.currentTime); g.gain.exponentialRampToValueAtTime(.0001, a.currentTime + .18); src.stop(a.currentTime + .2); } catch {} } };
    } catch { return { stop() {} }; }
  }
  // Menteşe: katlanınca yerine oturan tok bir "klak"
  function hinge(full) {
    if (!state.settings.sound) return;
    try {
      const a = ac();
      noise(a, .05, { type: "lowpass", freq: full ? 1100 : 700, gain: full ? .9 : .4, decay: .04 });
      tone(a, full ? 210 : 160, 95, .09, full ? .3 : .15, "sine");
      if (full) noise(a, .025, { type: "highpass", freq: 3200, gain: .35, decay: .018, at: .035 });
    } catch {}
  }
  return { play, squeak, buzz, ratchet, creak, sustain, load, hinge };
})();

// ---------- Ekran hasarı ----------
// Her vuruş silahına göre hasar puanı ekler. Eşikler aşıldıkça ekran bozulur:
// 1) ölü piksel çizgileri ve titreme, 2) sıvı kristal akması ve renk kayması, 3) ölü ekran.
// Hasar camdaki izlerden ayrıdır: 🧽 camı temizler ama bozuk ekranı yalnız 🔧 tamir düzeltir.
const DMG = { hammer: 1, pistol: 1.2, shotgun: 2.5, knife: .4, rock: 3, fist: .7, torch: 1.5, water: 0 };
const STAGE_AT = [12, 25, 45];
const Screen = (() => {
  const lcd = document.createElement("canvas");
  lcd.className = "lcd"; lcd.setAttribute("aria-hidden", "true");
  $("#cracks").after(lcd);
  const ctx = lcd.getContext("2d");
  const stage = () => { const d = state.damage || 0; return d >= STAGE_AT[2] ? 3 : d >= STAGE_AT[1] ? 2 : d >= STAGE_AT[0] ? 1 : 0; };
  function rng(seed) { let t = seed >>> 0; return () => { t += 0x6d2b79f5; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }; }
  function draw() {
    const W = innerWidth, H = VH(), dpr = Math.min(devicePixelRatio || 1, 2);
    lcd.width = Math.round(W * dpr); lcd.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const st = stage(), d = state.damage || 0;
    document.documentElement.dataset.broken = state.settings.theme === "glass" ? st : 0;
    syncUi();
    if (state.settings.theme !== "glass" || !st) return;
    const r = rng(state.damageSeed || 1);
    // Sıvı kristal akması: darbe noktalarından yayılan siyah lekeler, kenarında gökkuşağı sızıntısı
    for (const b of state.blobs || []) {
      const br = rng(b.seed), x = b.x * W, y = b.y * H;
      const rad = Math.min(Math.max(W, H) * .45, (35 + br() * 40) * (1 + Math.max(0, d - STAGE_AT[1]) / 12));
      const rim = ctx.createRadialGradient(x, y, rad * .6, x, y, rad * 1.25);
      rim.addColorStop(0, "rgba(120,0,255,0)"); rim.addColorStop(.5, "rgba(140,40,255,.22)"); rim.addColorStop(.75, "rgba(0,255,170,.14)"); rim.addColorStop(1, "rgba(0,255,170,0)");
      ctx.fillStyle = rim; ctx.beginPath(); ctx.arc(x, y, rad * 1.25, 0, Math.PI * 2); ctx.fill();
      // Organik leke sınırı: farklı frekanslardaki dalgaların toplamı ve ara sıra sivri sızıntılar
      const ph = [br() * 6.3, br() * 6.3, br() * 6.3, br() * 6.3], shape = new Path2D();
      for (let i = 0; i <= 120; i++) {
        const a = i / 120 * Math.PI * 2;
        let k = 1 + .2 * Math.sin(3 * a + ph[0]) + .11 * Math.sin(7 * a + ph[1]) + .06 * Math.sin(13 * a + ph[2]) + .035 * Math.sin(29 * a + ph[3]);
        if (br() < .05) k += br() * .45;
        const px = x + Math.cos(a) * rad * k * .85, py = y + Math.sin(a) * rad * k * 1.05;
        i ? shape.lineTo(px, py) : shape.moveTo(px, py);
      }
      shape.closePath();
      ctx.save();
      ctx.shadowColor = "rgba(150,60,255,.55)"; ctx.shadowBlur = 14;
      ctx.fillStyle = "rgba(2,2,6,.96)"; ctx.fill(shape);
      ctx.restore();
      ctx.strokeStyle = "rgba(255,255,255,.12)"; ctx.lineWidth = 1; ctx.stroke(shape);
      // İçte, kristallerin farklı yönlerde durduğunu gösteren hafif desen
      const inner = ctx.createRadialGradient(x - rad * .2, y - rad * .25, 0, x, y, rad);
      inner.addColorStop(0, "rgba(40,30,70,.35)"); inner.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = inner; ctx.fill(shape);
      ctx.fillStyle = "rgba(2,2,6,.93)";
      // Lekeden aşağı sızan kılcal akıntılar
      for (let k = 0; k < 5; k++) {
        const sx = x + (br() - .5) * rad, len = rad * (.5 + br() * 1.6);
        ctx.fillRect(sx, y, 1.5 + br() * 3, len);
      }
    }
    // Ölü ekran: alttan yukarı yayılan karanlık, tırtıklı sınır ve arka ışık sızması
    if (st === 3) {
      const top = H * (.35 + r() * .2);
      ctx.fillStyle = "rgba(0,0,0,.94)";
      ctx.beginPath(); ctx.moveTo(0, H); ctx.lineTo(0, top + r() * 60);
      for (let x = 0; x <= W; x += 18 + r() * 30) ctx.lineTo(x, top + (r() - .5) * 90);
      ctx.lineTo(W, top + r() * 60); ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
      for (const [cx, cy] of [[0, 0], [W, 0], [W * r(), top]]) {
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 160);
        g.addColorStop(0, "rgba(255,255,240,.22)"); g.addColorStop(1, "rgba(255,255,240,0)");
        ctx.fillStyle = g; ctx.fillRect(cx - 160, cy - 160, 320, 320);
      }
    }
    // Ölü piksel çizgileri: hasar arttıkça çoğalır
    const COLORS = ["#00ff66", "#ff00cc", "#ffffff", "#000000", "#00e5ff", "#ffee00", "#ff2d2d"];
    const lines = Math.min(40, Math.floor(2 + (d - STAGE_AT[0]) * .6));
    for (let i = 0; i < lines; i++) {
      const x = Math.floor(r() * W), w = 1 + Math.floor(r() * (st > 1 ? 4 : 2));
      const y0 = r() < .7 ? 0 : r() * H * .7;
      ctx.globalAlpha = .65 + r() * .3;
      ctx.fillStyle = COLORS[Math.floor(r() * COLORS.length)];
      ctx.fillRect(x, y0, w, H - y0);
    }
    if (st > 1) for (let i = 0; i < 2 + st; i++) {
      ctx.globalAlpha = .5 + r() * .4;
      ctx.fillStyle = COLORS[Math.floor(r() * COLORS.length)];
      ctx.fillRect(0, r() * H, W, 1 + Math.floor(r() * 4));
    }
    ctx.globalAlpha = 1;
  }
  function syncUi() {
    const st = state.settings.theme === "glass" ? stage() : 0;
    $("#btnFix").hidden = state.settings.theme !== "glass" || (!st && !state.cracks.length && !state.crease?.n);
  }
  // Rastgele titreme ve renk kayması
  (function glitchLoop() {
    const st = state.settings.theme === "glass" ? stage() : 0;
    if (st && !matchMedia("(prefers-reduced-motion: reduce)").matches && Math.random() < [0, .12, .3, .5][st]) {
      document.body.classList.add("glitch");
      if (st > 1 && Math.random() < .6) document.body.classList.add("glitch-hard");
      setTimeout(() => document.body.classList.remove("glitch", "glitch-hard"), 60 + Math.random() * 160);
    }
    setTimeout(glitchLoop, 350 + Math.random() * 500);
  })();
  const MSG = ["", "", "Sıvı kristal akıyor 🖤", "Ekran öldü 💀"];
  function hit(w, x, y, weight) {
    if (!(weight ?? DMG[w] ?? 1)) return; // su gibi zararsız şeyler ekrana bir şey yapmaz
    const prev = stage();
    state.damage = (state.damage || 0) + (weight ?? DMG[w] ?? 1);
    if (!state.damageSeed) state.damageSeed = (Math.random() * 2 ** 32) >>> 0;
    const st = stage();
    state.blobs = state.blobs || [];
    // Ağır darbeler, ekran yeterince hasarlıysa yeni bir sıvı kristal lekesi açar
    if (st >= 2 && (DMG[w] || 0) >= 1 && state.blobs.length < (st === 2 ? 2 : 6) && (!state.blobs.length || Math.random() < .45)) {
      state.blobs.push({ x: x / innerWidth, y: y / VH(), seed: (Math.random() * 2 ** 32) >>> 0 });
    }
    save();
    if (st) draw();
    if (st > prev) {
      if (MSG[st]) toast(MSG[st]);
      Sfx.buzz(st);
      haptic(st === 3 ? [400, 100, 200, 100, 800] : [200, 60, 200]);
    }
  }
  let fixing = false;
  function repair() {
    if (fixing) return;
    fixing = true;
    Sfx.ratchet();
    const ov = document.createElement("div");
    ov.className = "repair";
    ov.innerHTML = `<div class="gear" aria-hidden="true">⚙️</div><p>Ekran değiştiriliyor…</p>`;
    document.body.appendChild(ov);
    setTimeout(() => {
      state.damage = 0; state.damageSeed = 0; state.blobs = []; state.cracks = []; state.crease = null;
      save(); Cracks.draw(); draw(); try { Crease.draw(); } catch {} updateCrackCount();
      ov.classList.add("done");
      setTimeout(() => { ov.remove(); fixing = false; }, 600);
    }, 1700);
  }
  return { draw, hit, repair, stage, syncUi };
})();

// ---------- Katlama izi ----------
// Katlanabilir telefonlardaki gibi: ekranın ortasında, her katlamada biraz daha belirginleşen
// bir oluk. Önce yalnız ışıkta görülen hafif bir dalga, sonra gölgeli bir sırt, ince kırışıklar
// ve en sonunda katlama çizgisi boyunca ölü pikseller.
const Crease = (() => {
  const cv = document.createElement("canvas"), ctx = cv.getContext("2d");
  cv.className = "crease"; cv.setAttribute("aria-hidden", "true");
  document.body.appendChild(cv);
  const fx = document.createElement("canvas"), fctx = fx.getContext("2d");
  fx.className = "foldfx"; fx.setAttribute("aria-hidden", "true");
  document.body.appendChild(fx);
  const vis = () => 1 - Math.exp(-(state.crease?.n || 0) / 14);
  function rng(seed) { let t = seed >>> 0; return () => { t += 0x6d2b79f5; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }; }
  function size(c, x) {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    c.width = Math.round(innerWidth * dpr); c.height = Math.round(VH() * dpr);
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function draw() {
    size(cv, ctx);
    const v = vis();
    if (state.settings.theme !== "glass" || !v) return;
    const W = innerWidth, H = VH(), cx = W / 2, r = rng(state.crease.seed || 1);
    const bw = 4 + 22 * v, wob = [];
    for (let i = 0; i < 8; i++) wob.push([r() * 6.28, .004 + r() * .02, r()]);
    const off = (y) => wob.reduce((a, [ph, f, m]) => a + Math.sin(y * f + ph) * m, 0) * (.4 + 1.6 * v);
    // Oluk: bir yanı gölge, öbür yanı ışık; yükseklik boyunca hafifçe dalgalanır
    for (let y = 0; y < H; y += 3) {
      const x = cx + off(y), k = .7 + .3 * Math.sin(y * .013 + wob[0][0]);
      const g = ctx.createLinearGradient(x - bw, 0, x + bw, 0);
      g.addColorStop(0, "rgba(255,255,255,0)");
      g.addColorStop(.3, `rgba(255,255,255,${.05 * v * k})`);
      g.addColorStop(.47, `rgba(0,0,0,${.42 * v * k})`);
      g.addColorStop(.53, `rgba(255,255,255,${.28 * v * k})`);
      g.addColorStop(.75, `rgba(0,0,0,${.08 * v * k})`);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g; ctx.fillRect(x - bw, y, bw * 2, 3);
    }
    // Yumuşak geniş bükülme gölgesi (yalnız belirgin izlerde)
    if (v > .3) {
      const g = ctx.createLinearGradient(cx - bw * 4, 0, cx + bw * 4, 0);
      g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(.5, `rgba(0,0,0,${.12 * (v - .3)})`); g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g; ctx.fillRect(cx - bw * 4, 0, bw * 8, H);
    }
    // Kırışıklar: oluğun iki yanında kısa, açılı ince çizgiler
    const wr = Math.floor(Math.max(0, v - .35) * 90);
    ctx.lineCap = "round";
    for (let i = 0; i < wr; i++) {
      const y = r() * H, side = r() < .5 ? -1 : 1, x = cx + off(y) + side * (1 + r() * bw * .9);
      const len = 3 + r() * 14 * v, a = (side > 0 ? 0 : Math.PI) + (r() - .5) * 1.2;
      ctx.strokeStyle = `rgba(255,255,255,${.08 + r() * .14})`; ctx.lineWidth = .5;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); ctx.stroke();
    }
    // Ölü pikseller: katlama çizgisi boyunca kesik kesik renkli ince hat
    if (v > .65) {
      const segs = Math.floor((v - .65) * 40);
      for (let i = 0; i < segs; i++) {
        const y0 = r() * H, len = 20 + r() * 160 * v;
        ctx.fillStyle = ["rgba(140,255,170,.55)", "rgba(255,255,255,.5)", "rgba(200,120,255,.5)", "rgba(0,0,0,.7)"][Math.floor(r() * 4)];
        for (let y = y0; y < Math.min(H, y0 + len); y += 2) ctx.fillRect(cx + off(y) - .5, y, 1, 2);
      }
    }
  }
  // Katlanma anındaki görüntü: iki yarı içe doğru döner, ortada derin gölge, kenarlar ışık alır,
  // bükülen panelde renk kayması (gökkuşağı) görülür.
  function shade(p) {
    if (!p) { fx.style.display = "none"; for (const el of document.querySelectorAll("main, .top")) el.style.transform = ""; return; }
    if (fx.style.display !== "block") { fx.style.display = "block"; size(fx, fctx); }
    const W = innerWidth, H = VH(), cx = W / 2;
    fctx.clearRect(0, 0, W, H);
    const g = fctx.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, `rgba(255,255,255,${.06 * p})`);
    g.addColorStop(.3, `rgba(0,0,0,${.12 * p})`);
    g.addColorStop(.47, `rgba(0,0,0,${.6 * p})`);
    g.addColorStop(.5, `rgba(255,255,255,${.1 * p})`);
    g.addColorStop(.53, `rgba(0,0,0,${.6 * p})`);
    g.addColorStop(.7, `rgba(0,0,0,${.12 * p})`);
    g.addColorStop(1, `rgba(255,255,255,${.06 * p})`);
    fctx.fillStyle = g; fctx.fillRect(0, 0, W, H);
    if (p > .35) {
      const k = (p - .35) / .65, bw = 30 + 60 * k, h = fctx.createLinearGradient(cx - bw, 0, cx + bw, 0);
      ["255,0,80", "255,200,0", "0,255,150", "0,150,255", "200,0,255", "0,150,255", "0,255,150", "255,200,0", "255,0,80"]
        .forEach((c, i, a) => h.addColorStop(i / (a.length - 1), `rgba(${c},${.08 * k})`));
      fctx.globalCompositeOperation = "screen"; fctx.fillStyle = h; fctx.fillRect(cx - bw, 0, bw * 2, H);
      fctx.globalCompositeOperation = "source-over";
    }
    const tf = `perspective(900px) scaleX(${1 - .07 * p}) rotateX(${p * 2}deg)`;
    for (const el of document.querySelectorAll("main, .top")) el.style.transform = tf;
  }
  function fold(amount) {
    state.crease = state.crease || { n: 0, seed: (Math.random() * 2 ** 32) >>> 0 };
    const before = vis();
    state.crease.n = Math.round((state.crease.n + amount) * 100) / 100;
    save(); draw(); updateCrackCount();
    const after = vis();
    void before; void after;
  }
  let lastW = innerWidth;
  addEventListener("resize", () => { if (innerWidth !== lastW) { lastW = innerWidth; draw(); } });
  return { draw, shade, fold, vis };
})();

// ---------- Silah çubuğu ----------
const Weapons = (() => {
  const bar = $("#weapons");
  const btn = (w) => `<button type="button" data-weapon="${w.id}" title="${w.name}${w.hint ? " (" + w.hint + ")" : ""}" aria-label="${w.name}">${w.icon}</button>`;
  bar.innerHTML = btn(WEAPONS[0]) + `<span class="sep" aria-hidden="true"></span>`
    + `<div class="wscroll">${WEAPONS.slice(1).map(btn).join("")}</div>`
    + `<span class="sep" aria-hidden="true"></span><button type="button" id="btnWipe" title="Su ve isi sil" aria-label="Su ve isi sil">🧽</button>`
    + `<button type="button" id="btnFix" title="Camı ve ekranı değiştir" aria-label="Camı ve ekranı değiştir" hidden>🔧</button>`;
  function sync() {
    const cur = state.settings.weapon || "hand";
    bar.querySelectorAll("[data-weapon]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.weapon === cur)));
    document.documentElement.dataset.weapon = cur;
    bar.querySelector(`[data-weapon="${cur}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  bar.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-weapon]");
    if (b) {
      state.settings.weapon = b.dataset.weapon; save(); sync();
      const w = WEAPONS.find((x) => x.id === b.dataset.weapon);
      // İpucunu her silah için yalnız ilk seçişte göster
      const seen = (state.settings.seenHints = state.settings.seenHints || []);
      if (w.hint && !seen.includes(w.id)) { seen.push(w.id); save(); toast(`${w.icon} ${w.hint}`); }
    }
  });
  $("#btnWipe").onclick = () => Cracks.wipe();
  $("#btnFix").onclick = () => Screen.repair();
  sync();
  return { sync };
})();

// ---------- Dokunma ve basılı tutma ----------
// Kısa dokunuş = tek darbe. Basılı tutunca her silah kendi işini yapar:
//  🔫 seri atış (geri tepme ile yukarı kayar) · 💥 pompalayıp tekrar ateş · 💦 sürekli püskürtme (parmağı izler)
//  🔨🪨👊 bastırdıkça çatlak gıcırdayarak ilerler, dayanamazsa cam patlar · 🔥 yanık büyür, ısınan cam çatlar
//  🔪 sürükledikçe çizik canlı oluşur.
// Menüler, düğmeler ve form alanları camı kırmaz.
(() => {
  const HOLD_MS = 260;
  let g = null;
  const blocked = (e) => document.querySelector("dialog[open]") ||
    e.target.closest("button, a, input, select, textarea, label, dialog, [role=button], .handle, .weapons, .sponge, .repair, .toast");
  const vib = haptic;
  const reduce = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const PRESS_MS = { hammer: 2300, rock: 1700, fist: 3000 };

  addEventListener("pointerdown", (e) => {
    if (state.settings.theme !== "glass" || !e.isPrimary || e.button > 0 || g) return;
    if (blocked(e)) return;
    Glare.askMotion(); Sfx.load();
    const w = state.settings.weapon || "hand";
    if (w === "hand") return;
    g = { id: e.pointerId, w, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, t0: performance.now(), mode: "tap", timers: [], stops: [] };
    if (w === "knife") return knifeStart(g);
    if (w === "fold") return foldStart(g);
    Cracks.add(e.clientX, e.clientY);
    g.timers.push(setTimeout(() => startHold(g), HOLD_MS));
  }, { capture: true, passive: true });

  addEventListener("pointermove", (e) => {
    if (!g || e.pointerId !== g.id) return;
    g.x = e.clientX; g.y = e.clientY;
    if (g.mode === "tap" && Math.hypot(g.x - g.x0, g.y - g.y0) > 14) g.timers.forEach(clearTimeout);
    if (g.mode === "knife") knifeMove(g);
  }, { capture: true, passive: true });

  const end = (e, cancel) => {
    if (!g || e.pointerId !== g.id) return;
    const cur = g; g = null;
    cur.timers.forEach(clearTimeout); cur.timers.forEach(clearInterval);
    cur.stops.forEach((f) => f());
    if (cur.finish) cur.finish(cancel);
  };
  addEventListener("pointerup", (e) => end(e, false), true);
  addEventListener("pointercancel", (e) => end(e, true), true);
  // Basılı tutarken sayfa kaymasın
  addEventListener("touchmove", (e) => { if (g && g.mode !== "tap" && e.cancelable) e.preventDefault(); }, { passive: false });

  function startHold(g) {
    if (Math.hypot(g.x - g.x0, g.y - g.y0) > 14) return;
    const w = g.w;
    if (w === "pistol") {
      // Seri atış: her mermide namlu biraz yukarı kalkar ve dağılım artar
      g.mode = "auto"; let n = 0;
      g.timers.push(setInterval(() => {
        n++;
        const spread = Math.min(46, n * 3.2), climb = Math.min(60, n * 2.2);
        Cracks.add(g.x + (Math.random() - .5) * spread, g.y + (Math.random() - .5) * spread - climb, { auto: true, quiet: n % 3 !== 0 });
      }, 105));
    } else if (w === "shotgun") {
      g.mode = "auto";
      g.timers.push(setInterval(() => Cracks.add(g.x + (Math.random() - .5) * 20, g.y + (Math.random() - .5) * 20), 820));
    } else if (w === "water") {
      g.mode = "spray";
      const snd = Sfx.sustain("water"); g.stops.push(() => snd.stop());
      g.timers.push(setInterval(() => {
        Cracks.add(g.x + (Math.random() - .5) * 30, g.y + (Math.random() - .5) * 30, { spray: true, quiet: true });
        if (!reduce()) for (let i = 0; i < 4; i++) Particles.drop(g.x, g.y, 300);
      }, 140));
    } else if (w === "torch") {
      // Yanık büyür; 4 saniyede cam ısıl şokla çatlar
      g.mode = "burn";
      const snd = Sfx.sustain("fire"); g.stops.push(() => snd.stop());
      const c = Cracks.mark("torch", g.x, g.y, { p: 1 });
      const pv = Cracks.hold(c); g.stops.push(pv.stop);
      const t0 = performance.now();
      let done = false;
      g.timers.push(setInterval(() => {
        const k = Math.min(1, (performance.now() - t0) / 4000);
        c.p = 1 + k * 1.6;
        if (!reduce()) { Particles.smoke(g.x0, g.y0); Particles.ember(g.x0, g.y0); }
        if (k >= 1 && !done) { done = true; c.hot = true; pv.stop(); Cracks.commit(c, { weight: 4 }); vib([60, 40, 120]); Sfx.play("hammer", 1); }
      }, 90));
      g.finish = () => { if (!done) { pv.stop(); Cracks.commit(c, { sound: false, weight: 1.5 * (c.p - 1) + .3 }); } };
    } else if (PRESS_MS[w]) {
      // Baskı: çatlak yavaşça ilerler, cam gıcırdar, titreşim sıklaşır; dayanamazsa patlar
      g.mode = "press";
      const c = Cracks.mark("press", g.x0, g.y0, { b: w, p: 0 });
      const pv = Cracks.hold(c); g.stops.push(pv.stop);
      const t0 = performance.now(), dur = PRESS_MS[w];
      let done = false, nextCreak = 0;
      g.timers.push(setInterval(() => {
        const now = performance.now(), k = Math.min(1, (now - t0) / dur);
        c.p = k;
        if (now >= nextCreak) {
          Sfx.creak(k); vib([10 + Math.round(k * 30)]);
          nextCreak = now + 420 - k * 300 + Math.random() * 120;
          if (!reduce() && Math.random() < .5) Particles.dust(g.x0, g.y0, 120);
        }
        if (k >= 1 && !done) {
          done = true; c.p = 1; c.burst = true; pv.stop();
          delete c.ilo; delete c.ihi;
          Cracks.commit(c, { weight: 4 });
          vib([300, 60, 150]);
        }
      }, 40));
      g.finish = () => {
        if (done || c.p < .06) return;
        pv.stop(); delete c.ilo; delete c.ihi;
        Cracks.commit(c, { sound: false, fxOn: false, weight: 2.2 * c.p });
      };
    }
  }

  // Katlama: basılı tuttukça iki yarı içe kapanır; sonuna gelince menteşe oturur ve iz derinleşir.
  // Bırakınca ekran yaylanarak açılır. Yarım katlamalar da izi biraz yorar.
  function foldStart(g) {
    g.mode = "fold";
    let p = 0, full = false, run = true, lastCreak = 0, lastCrunch = 0, stress = 0, released = false;
    // Kırık cam katlanmaz: çatlak sayısı ve ekran hasarı arttıkça kırıklar daha erken batar
    const broken = state.cracks.filter((c) => !["water", "blood", "torch"].includes(c.w)).length;
    const sev = Math.min(1, broken / 10 + Screen.stage() / 3);
    const pierceAt = sev ? .8 - .45 * sev : 2;
    haptic([10]);
    const t0 = performance.now();
    const cx = () => innerWidth / 2;
    (function step(t) {
      if (!run) return;
      const k = Math.max(0, Math.min(1, (t - t0 - 60) / 850));
      p = k < 1 ? 1 - (1 - k) ** 2 : 1;
      Crease.shade(p);
      if (sev && p > .2 && t - lastCrunch > 200 - 80 * sev) {
        // Menteşe hattında cam ezilir: çıtırtı, kıymıklar ve yeni çatlaklar
        lastCrunch = t;
        const y = VH() * (.15 + Math.random() * .7);
        Sfx.creak(.7 + .3 * p);
        if (!reduce()) for (let i = 0; i < 2 + sev * 4; i++) Particles.shard(cx() + (Math.random() - .5) * 16, y + (Math.random() - .5) * 60, 160 + 200 * p);
        if (stress < 2 + Math.round(sev * 3) && Math.random() < .55) {
          stress++;
          // Menteşede kırık parçalar birbirine doğru itilir, kayar ve üst üste biner
          if (stress % 2) Cracks.commit(Cracks.mark("shift", cx(), y, { quiet: true, tall: true, power: .8 + p * .8 }), { sound: false, weight: .5, fxOn: false });
          else Cracks.commit(Cracks.mark("fist", cx() + (Math.random() - .5) * 14, y, { quiet: true, power: .6 }), { sound: false, weight: .3, fxOn: false });
          Sfx.play("knife", .5 + p * .5, {});
        }
        haptic([12]);
      } else if (t - lastCreak > 170 && p < 1) { lastCreak = t; Sfx.creak(.15 + p * .5); }
      if (p >= pierceAt) return pierce();
      if (p >= 1 && !full) { full = true; Sfx.hinge(true); haptic([35, 40, 15]); Crease.fold(1); }
      requestAnimationFrame(step);
    })(t0);
    function pierce() {
      // Kırık cam parmağa batar: keskin çıtırtı, kan, kırmızı acı parlaması; el refleksle çekilir
      const x = g.x, y = g.y;
      Sfx.play("knife", 1, {}); Sfx.creak(1);
      haptic([90, 40, 140]);
      if (!reduce()) {
        for (let i = 0; i < 10; i++) Particles.shard(x, y, 260);
        for (let i = 0; i < 9; i++) Particles.drop(x, y, 200, "150,0,15");
        document.body.classList.remove("ouch"); void document.body.offsetWidth; document.body.classList.add("ouch");
        setTimeout(() => document.body.classList.remove("ouch"), 700);
        document.body.classList.remove("shake", "shake-big"); void document.body.offsetWidth; document.body.classList.add("shake-big");
      }
      Cracks.commit(Cracks.mark("blood", x, y, { quiet: true }), { sound: false, fxOn: false, weight: 0 });
      toast("Cam battı 🩸");
      release(true);
    }
    function release(fast) {
      if (released) return; released = true; run = false;
      if (!full && p > .1) Crease.fold(Math.round(p * p * 30) / 100);
      const p0 = p, s0 = performance.now(), dur = fast ? 160 : 380;
      Sfx.hinge(false);
      (function back(t) {
        const k = Math.min(1, (t - s0) / dur), e = 1 - (1 - k) ** 3;
        // açılırken hafifçe yaylanıp oturur
        const q = p0 * (1 - e) + Math.sin(e * Math.PI) * .04 * p0;
        Crease.shade(k < 1 ? Math.max(0, q) : 0);
        if (k < 1) requestAnimationFrame(back);
      })(s0);
    }
    g.finish = () => release(false);
  }
  // Bıçak: sürükledikçe canlı çizik, bırakınca kalıcı
  function knifeStart(g) {
    g.mode = "knife";
    g.c = Cracks.mark("knife", g.x0, g.y0, { x2: g.x0 / innerWidth, y2: g.y0 / VH(), pts: [[g.x0 / innerWidth, g.y0 / VH()]] });
    const pv = Cracks.hold(g.c); g.stops.push(pv.stop);
    g.finish = (cancel) => {
      let { x0: x, y0: y, x: x2, y: y2 } = g;
      const moved = g.c.pts.reduce((m, [u, v]) => Math.max(m, Math.hypot(u * innerWidth - x, v * VH() - y)), 0);
      if (moved < 25) {
        delete g.c.pts;
        // Dokunma: rastgele yönde kısa bir çizik
        const a = Math.random() * Math.PI * 2, l = 60 + Math.random() * 80;
        x -= Math.cos(a) * l / 2; y -= Math.sin(a) * l / 2; x2 = x + Math.cos(a) * l; y2 = y + Math.sin(a) * l;
        g.c.x = x / innerWidth; g.c.y = y / VH();
      }
      g.c.x2 = x2 / innerWidth; g.c.y2 = y2 / VH();
      delete g.c.ilo; delete g.c.ihi;
      Cracks.commit(g.c, { sound: !g.scraped });
    };
  }
  function knifeMove(g) {
    // Yolu kaydet: çizik bıçağın geçtiği yerde kalır, sonradan taşınamaz
    const pts = g.c.pts, [lx, ly] = pts[pts.length - 1];
    if (pts.length < 600 && Math.hypot(g.x - lx * innerWidth, g.y - ly * VH()) >= 4)
      pts.push([+(g.x / innerWidth).toFixed(4), +(g.y / VH()).toFixed(4)]);
    g.c.x2 = g.x / innerWidth; g.c.y2 = g.y / VH();
    if (!g.scraped && Math.hypot(g.x - g.x0, g.y - g.y0) > 25) { g.scraped = true; Sfx.play("knife", 1); }
    if (!reduce() && Math.random() < .35) Particles.spark(g.x, g.y, 200, null, "255,255,255");
  }
})();

// Telefonda çift dokunma yakınlaştırması, iki parmakla yakınlaştırma ve basılı tutunca çıkan
// menü/metin seçimi cam temayı bozmasın.
addEventListener("dblclick", (e) => { if (state.settings.theme === "glass" && !e.target.closest("input, textarea")) e.preventDefault(); }, { passive: false });
addEventListener("contextmenu", (e) => { if (state.settings.theme === "glass" && !e.target.closest("input, textarea")) e.preventDefault(); });
for (const t of ["gesturestart", "gesturechange"]) addEventListener(t, (e) => e.preventDefault(), { passive: false });
let lastTouchEnd = 0;
addEventListener("touchend", (e) => {
  // iOS: hızlı ikinci dokunuş yakınlaştırmasın (form alanları hariç)
  const now = Date.now();
  if (state.settings.theme === "glass" && now - lastTouchEnd < 320 && e.cancelable && !e.target.closest("input, textarea, select")) e.preventDefault();
  lastTouchEnd = now;
}, { passive: false });

// ---------- Sürükleyerek sıralama ----------
(() => {
  let drag = null;
  $("#tasks").addEventListener("pointerdown", (e) => {
    const h = e.target.closest(".handle");
    if (!h) return;
    e.preventDefault();
    const card = h.closest(".card");
    drag = { card, id: e.pointerId };
    h.setPointerCapture(e.pointerId);
    card.classList.add("dragging");
    document.body.classList.add("reordering");
  });
  addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const over = document.elementsFromPoint(e.clientX, e.clientY).map((el) => el.closest?.(".card")).find((c) => c && c !== drag.card);
    if (!over) return;
    const cards = [...$("#tasks").children];
    const after = cards.indexOf(drag.card) < cards.indexOf(over);
    $("#tasks").insertBefore(drag.card, after ? over.nextSibling : over);
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.card.classList.remove("dragging");
    document.body.classList.remove("reordering");
    const order = [...document.querySelectorAll("#tasks .card")].map((c) => c.dataset.id);
    state.tasks.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    save();
    drag = null;
  };
  addEventListener("pointerup", end);
  addEventListener("pointercancel", end);
})();

let toastTimer;
// Kısa, şeffaf bildirim. Aynı mesaj birkaç saniye içinde tekrar gösterilmez.
function toast(msg) {
  const el = $("#toast"), now = Date.now();
  if (msg === toast.last && now - toast.at < 5000) return;
  toast.last = msg; toast.at = now;
  el.textContent = msg; el.hidden = false;
  el.classList.remove("out"); void el.offsetWidth; el.classList.add("in");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.classList.add("out"); toastTimer = setTimeout(() => (el.hidden = true), 250); }, Math.min(3200, 1400 + msg.length * 35));
}

// Diğer sekmede yapılan değişiklikleri al
window.addEventListener("storage", (e) => { if (e.key === STORE) { state = load(); render(); } });

updateNotifyBtn();
applyTheme();
render();
tick();
