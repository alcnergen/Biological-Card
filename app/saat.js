(() => {
  "use strict";

  // Saat ve küçük ekranlar için tek bakışta özet. Dokun, kaydır ya da
  // döner taç / tekerlek ile göstergeler arasında geçilir.

  const face = document.getElementById("face");
  const center = document.getElementById("center");
  const ring = document.getElementById("ring");
  const dots = document.getElementById("dots");
  const CIRC = 552.9;
  const nf = (v) => Number(v).toLocaleString(I18N.locale);
  let pages = [];
  let index = 0;

  const clock = () => {
    document.getElementById("clock").textContent = new Date().toLocaleTimeString(I18N.locale, { hour: "2-digit", minute: "2-digit" });
  };
  clock();
  setInterval(clock, 10000);

  function build(data) {
    const s = data.stats;
    const out = [];
    // Enerji bankası ilk göstergedir: saate bakınca "ne kadar enerjim var" sorusunun cevabı
    if (data.energy) {
      const e = data.energy;
      out.push({ label: "Enerji", value: e.level, unit: "%", meta: e.forecast != null ? `${e.label} · 22:00 %${e.forecast}` : e.label, frac: e.level / 100, color: e.level >= 50 ? "#3ddc97" : e.level >= 25 ? "#ffc266" : "#ff5e57" });
    }
    if (s.bioAge) {
      const d = Math.round(s.bioAge.delta);
      out.push({ label: "Biyolojik yaş", value: Math.round(s.bioAge.value), unit: "", meta: d === 0 ? "takvimle aynı" : `${d < 0 ? "−" : "+"}${Math.abs(d)} yıl`, frac: Math.min(1, s.bioAge.value / 80), color: d <= 0 ? "#3ddc97" : "#ffc266" });
    }
    if (s.recovery != null) {
      out.push({ label: "Toparlanma", value: s.recovery, unit: "%", meta: s.recovery >= 70 ? "yüklenmeye hazır" : s.recovery >= 45 ? "orta tempo" : "dinlen", frac: s.recovery / 100, color: s.recovery >= 70 ? "#3ddc97" : s.recovery >= 45 ? "#ffc266" : "#ff5e57" });
    }
    if (s.rhr) {
      out.push({ label: "Dinlenik nabız", value: s.rhr.value, unit: "bpm", meta: s.rhr.change ? `${s.rhr.change < 0 ? "▼" : "▲"} ${nf(Math.abs(s.rhr.change))}` : "30 gün ort.", frac: Math.max(0.05, (100 - s.rhr.value) / 60), color: "#ff5e57" });
    }
    out.push({ label: "Kartlar", value: s.cards.total, unit: "", meta: s.cards.thisMonth ? `+${s.cards.thisMonth} bu ay` : data.name, frac: Math.min(1, s.cards.total / 20), color: "#ff8a3d" });
    return out;
  }

  function show(i) {
    if (!pages.length) return;
    index = (i + pages.length) % pages.length;
    const p = pages[index];
    document.documentElement.style.setProperty("--c", p.color);
    ring.style.strokeDashoffset = String(CIRC - CIRC * Math.max(0.02, Math.min(1, p.frac)));
    center.innerHTML = `<div class="label"></div><div class="value"></div><div class="meta"></div>`;
    center.querySelector(".label").textContent = p.label;
    center.querySelector(".value").innerHTML = `${p.unit === "%" ? "%" : ""}${nf(p.value)}${p.unit && p.unit !== "%" ? `<small>${p.unit}</small>` : ""}`;
    center.querySelector(".meta").textContent = p.meta;
    // Giriş animasyonunu yeniden tetikle
    center.style.animation = "none";
    void center.offsetWidth;
    center.style.animation = "";
    dots.innerHTML = pages.map((_, k) => `<i class="${k === index ? "on" : ""}"></i>`).join("");
  }

  async function load() {
    try {
      const res = await fetch("/api/glance", { credentials: "same-origin", headers: I18N.headers() });
      if (res.status === 401) { location.replace("/giris?sonra=/saat"); return; }
      const data = await res.json();
      pages = build(data);
      if (!data.stats.cards.total) {
        center.innerHTML = '<p class="empty">Panelden ilk kartını üret, özetin burada görünsün.</p>';
        return;
      }
      show(index);
    } catch {
      center.innerHTML = '<p class="empty">Bağlantı yok. Yeniden denenecek.</p>';
    }
  }

  // Etkileşim: dokun / kaydır / tekerlek (döner taç) / ok tuşları
  face.addEventListener("click", () => show(index + 1));
  face.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " " || e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); show(index + 1); }
    if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); show(index - 1); }
  });
  let wheelLock = 0;
  window.addEventListener("wheel", (e) => {
    const now = Date.now();
    if (now - wheelLock < 350 || Math.abs(e.deltaY) < 4) return;
    wheelLock = now;
    show(index + (e.deltaY > 0 ? 1 : -1));
  }, { passive: true });
  let startX = null;
  face.addEventListener("touchstart", (e) => { startX = e.touches[0].clientX; }, { passive: true });
  face.addEventListener("touchend", (e) => {
    if (startX == null) return;
    const dx = e.changedTouches[0].clientX - startX;
    startX = null;
    if (Math.abs(dx) > 30) { e.preventDefault(); show(index + (dx < 0 ? 1 : -1)); }
  });

  load();
  setInterval(load, 5 * 60 * 1000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
})();
