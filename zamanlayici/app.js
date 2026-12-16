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
    if (d && Array.isArray(d.tasks) && Array.isArray(d.logs)) return d;
  } catch {}
  return { tasks: [], logs: [] };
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
function vibrate() { try { navigator.vibrate?.([300, 120, 300, 120, 600]); } catch {}}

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
    <div class="card-head"><span class="emoji"></span><span class="name"></span><span class="target"></span></div>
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

  const list = $("#logList");
  const items = logs.slice(-400).reverse();
  if (!items.length) { list.innerHTML = `<li class="none">Henüz kayıt yok</li>`; return; }
  list.innerHTML = items.map((l) => {
    let detail = "";
    if (l.type === "reset") detail = `Süre: ${fmt(l.elapsed)}` + (l.cycles ? ` · ${l.cycles} periyot` : "");
    else if (l.type === "due") detail = `${l.cycle}. periyot · ${human(l.elapsed)}`;
    else if (l.type === "pause" || l.type === "resume") detail = fmt(l.elapsed || 0);
    else if (l.type === "create" || l.type === "edit") detail = `Hedef ${human(l.target || 0)}`;
    const who = logFilter ? "" : `${l.emoji} ${l.name} · `;
    return `<li><span class="ico">${ICON[l.type] || "•"}</span>
      <span class="what"><b>${esc(LABEL[l.type] || l.type)}</b><small>${esc(who + detail)}</small></span>
      <time datetime="${new Date(l.at).toISOString()}">${esc(dateTime(l.at))}</time></li>`;
  }).join("");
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
render();
tick();
