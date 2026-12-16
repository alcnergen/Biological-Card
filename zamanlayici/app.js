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
  d.settings = { theme: "dark", sound: true, vibrate: true, ...(d.settings || {}) };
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
function vibrate() { if (!state.settings.vibrate) return; try { navigator.vibrate?.([300, 120, 300, 120, 600]); } catch {}}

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

// ---------- Ayarlar ----------
const dlgSettings = $("#dlgSettings");
function applyTheme() {
  const th = state.settings.theme;
  document.documentElement.dataset.theme = th;
  document.querySelector('meta[name="theme-color"]').content = th === "light" ? "#f3f4f7" : th === "glass" ? "#0b1020" : "#0f1115";
  document.querySelectorAll("[data-theme-pick]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.themePick === th)));
  $("#glassHint").hidden = th !== "glass";
  updateCrackCount();
  Cracks.draw();
}
function updateCrackCount() {
  const n = state.cracks.length;
  $("#crackCount").textContent = state.settings.theme === "glass" ? (n ? `${n} çatlak` : "Cam sağlam") : "";
  $("#btnRepair").hidden = state.settings.theme !== "glass" || !n;
}
document.querySelectorAll("[data-theme-pick]").forEach((b) => {
  b.setAttribute("role", "radio");
  b.onclick = () => { state.settings.theme = b.dataset.themePick; save(); applyTheme(); };
});
$("#sSound").onchange = (e) => { state.settings.sound = e.target.checked; save(); };
$("#sVibrate").onchange = (e) => { state.settings.vibrate = e.target.checked; save(); };
$("#btnRepair").onclick = () => {
  if (!confirm("Cam yenisiyle değiştirilsin mi? Tüm çatlaklar silinir.")) return;
  state.cracks = []; save(); Cracks.draw(); updateCrackCount(); toast("Yeni cam takıldı ✨");
};
$("#btnSettings").onclick = () => {
  $("#sSound").checked = state.settings.sound;
  $("#sVibrate").checked = state.settings.vibrate;
  applyTheme();
  dlgSettings.showModal();
};

// ---------- Cam çatlakları ----------
// Her çatlak, ekran oranına göre konumu ve bir tohumla saklanır; böylece yeniden
// çizildiğinde (dönme, yeniden açma) birebir aynı görünür. Kalıcıdır: "Camı değiştir"e kadar.
const Cracks = (() => {
  const cv = $("#cracks"), ctx = cv.getContext("2d");
  const MAX = 160;
  function rng(seed) { let t = seed >>> 0; return () => { t += 0x6d2b79f5; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }; }
  function size() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(innerWidth * dpr); cv.height = Math.round(innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function stroke(path, w, a) {
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.strokeStyle = `rgba(0,0,0,${a * 0.5})`; ctx.lineWidth = w + 1.2; ctx.stroke(path);
    ctx.strokeStyle = `rgba(255,255,255,${a})`; ctx.lineWidth = w; ctx.stroke(path);
  }
  function one(c) {
    const r = rng(c.seed);
    const x = c.x * innerWidth, y = c.y * innerHeight;
    const reach = (90 + r() * 120) * c.power * Math.min(1.4, Math.max(.7, Math.min(innerWidth, innerHeight) / 420));
    const rays = 7 + Math.floor(r() * 7);
    const ends = [];
    // Işınsal çatlaklar
    for (let i = 0; i < rays; i++) {
      const ang = (i / rays) * Math.PI * 2 + (r() - .5) * .6;
      const len = reach * (.45 + r() * .75);
      const p = new Path2D(); p.moveTo(x, y);
      let px = x, py = y, a = ang, steps = 6 + Math.floor(r() * 6);
      const pts = [];
      for (let k = 1; k <= steps; k++) {
        a += (r() - .5) * .45;
        const d = len / steps;
        px += Math.cos(a) * d; py += Math.sin(a) * d;
        p.lineTo(px, py); pts.push([px, py, a]);
        // Dallanma
        if (k > 1 && r() < .28) {
          const b = new Path2D(); b.moveTo(px, py);
          let bx = px, by = py, ba = a + (r() < .5 ? -1 : 1) * (.4 + r() * .6);
          const bs = 2 + Math.floor(r() * 4), bl = d * (1 + r());
          for (let j = 0; j < bs; j++) { ba += (r() - .5) * .5; bx += Math.cos(ba) * bl / bs * 2; by += Math.sin(ba) * bl / bs * 2; b.lineTo(bx, by); }
          stroke(b, .6, .5);
        }
      }
      stroke(p, 1.1 - (i % 3) * .2, .75);
      ends.push(pts);
    }
    // Örümcek ağı halkaları: komşu ışınları kıvrık parçalarla bağlar
    const rings = 2 + Math.floor(r() * 3);
    for (let ri = 1; ri <= rings; ri++) {
      for (let i = 0; i < ends.length; i++) {
        if (r() < .35) continue;
        const A = ends[i], B = ends[(i + 1) % ends.length];
        const ia = Math.min(A.length - 1, Math.floor(A.length * ri / (rings + 1.5)));
        const ib = Math.min(B.length - 1, Math.floor(B.length * ri / (rings + 1.5) + (r() - .5) * 2));
        if (ib < 0) continue;
        const p = new Path2D(); p.moveTo(A[ia][0], A[ia][1]);
        const mx = (A[ia][0] + B[ib][0]) / 2 + (r() - .5) * 10, my = (A[ia][1] + B[ib][1]) / 2 + (r() - .5) * 10;
        p.quadraticCurveTo(mx, my, B[ib][0], B[ib][1]);
        stroke(p, .7, .55);
      }
    }
    // Darbe noktası: ezilmiş cam
    const g = ctx.createRadialGradient(x, y, 0, x, y, 16 * c.power);
    g.addColorStop(0, "rgba(255,255,255,.75)"); g.addColorStop(.5, "rgba(255,255,255,.22)"); g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 16 * c.power, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 14; i++) {
      const a = r() * Math.PI * 2, d = r() * 12 * c.power;
      const p = new Path2D(); p.moveTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
      p.lineTo(x + Math.cos(a + .9) * (d + 4), y + Math.sin(a + .9) * (d + 4));
      stroke(p, .5, .6);
    }
  }
  function draw() {
    size();
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    if (state.settings.theme !== "glass") return;
    for (const c of state.cracks) one(c);
  }
  function add(x, y) {
    if (state.cracks.length >= MAX) { crackle(.5); return; }
    const c = { x: x / innerWidth, y: y / innerHeight, seed: (Math.random() * 2 ** 32) >>> 0, power: .8 + Math.random() * .5, at: Date.now() };
    state.cracks.push(c); save();
    one(c);
    crackle(c.power);
    if (state.settings.vibrate) try { navigator.vibrate?.([12, 20, 8, 15, 30]); } catch {}
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      document.body.classList.remove("shake"); void document.body.offsetWidth; document.body.classList.add("shake");
    }
    updateCrackCount();
  }
  // Çatırtı: art arda kısa, filtrelenmiş gürültü patlamaları + tiz cam şıngırtısı
  function crackle(power = 1) {
    if (!state.settings.sound) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      audioCtx.resume?.();
      const ac = audioCtx, now = ac.currentTime;
      const len = Math.floor(ac.sampleRate * .5);
      const buf = ac.createBuffer(1, len, ac.sampleRate), data = buf.getChannelData(0);
      const pops = 18 + Math.floor(Math.random() * 14);
      for (let i = 0; i < pops; i++) {
        const t0 = Math.floor(Math.pow(Math.random(), 2.2) * len * .85);
        const plen = 40 + Math.floor(Math.random() * 400);
        const amp = (1 - t0 / len) * (.4 + Math.random() * .6);
        for (let k = 0; k < plen && t0 + k < len; k++) data[t0 + k] += (Math.random() * 2 - 1) * amp * Math.exp(-k / (plen / 4));
      }
      const src = ac.createBufferSource(); src.buffer = buf;
      const hp = ac.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 1800;
      const g = ac.createGain(); g.gain.value = .55 * power;
      src.connect(hp).connect(g).connect(ac.destination); src.start(now);
      // Şıngırtı
      [3150, 4720, 6280].forEach((f, i) => {
        const o = ac.createOscillator(), og = ac.createGain();
        o.type = "sine"; o.frequency.value = f * (.95 + Math.random() * .1);
        og.gain.setValueAtTime(.0001, now);
        og.gain.exponentialRampToValueAtTime(.05 / (i + 1), now + .005);
        og.gain.exponentialRampToValueAtTime(.0001, now + .25 + Math.random() * .2);
        o.connect(og).connect(ac.destination); o.start(now); o.stop(now + .5);
      });
    } catch {}
  }
  let rt;
  addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(draw, 120); });
  return { draw, add };
})();

// Cam temada her dokunuş camı çatlatır (sürükleme tutamacı hariç).
addEventListener("pointerdown", (e) => {
  if (state.settings.theme !== "glass" || !e.isPrimary || e.button > 0) return;
  if (e.target.closest(".handle")) return;
  Cracks.add(e.clientX, e.clientY);
}, { capture: true, passive: true });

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
function toast(msg) {
  const el = $("#toast");
  el.textContent = msg; el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 2600);
}

// Diğer sekmede yapılan değişiklikleri al
window.addEventListener("storage", (e) => { if (e.key === STORE) { state = load(); render(); } });

updateNotifyBtn();
applyTheme();
render();
tick();
