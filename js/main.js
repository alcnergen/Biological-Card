(() => {
  "use strict";

  document.documentElement.classList.add("js");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- Üst menü ---------- */
  const nav = document.querySelector(".nav");
  const toggle = document.querySelector(".nav__toggle");
  const links = document.getElementById("nav-links");

  const onScroll = () => nav.classList.toggle("is-scrolled", window.scrollY > 8);
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });

  const setMenu = (open) => {
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Menüyü kapat" : "Menüyü aç");
    links.classList.toggle("is-open", open);
    nav.classList.toggle("menu-open", open);
  };
  toggle.addEventListener("click", () => setMenu(toggle.getAttribute("aria-expanded") !== "true"));
  links.addEventListener("click", (e) => { if (e.target.closest("a")) setMenu(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") setMenu(false); });
  window.matchMedia("(min-width: 861px)").addEventListener("change", (e) => { if (e.matches) setMenu(false); });

  // Aktif bölümü menüde işaretle
  const navLinks = [...links.querySelectorAll('a[href^="#"]:not([href="#"])')];
  const sectionObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      navLinks.forEach((a) => a.classList.toggle("is-current", a.getAttribute("href") === `#${entry.target.id}`));
    });
  }, { rootMargin: "-45% 0px -50% 0px" });
  sectionObserver.observe(document.querySelector(".hero"));
  navLinks.forEach((a) => {
    const target = document.querySelector(a.getAttribute("href"));
    if (target) sectionObserver.observe(target);
  });

  /* ---------- Görünür olunca belirme ---------- */
  const revealEls = document.querySelectorAll(".reveal");
  if (reduceMotion || !("IntersectionObserver" in window)) {
    revealEls.forEach((el) => el.classList.add("is-visible"));
  } else {
    // Aynı kapsayıcıdaki kardeşlere kademeli gecikme ver
    revealEls.forEach((el) => {
      const siblings = [...el.parentElement.children].filter((c) => c.classList.contains("reveal"));
      el.style.setProperty("--delay", `${siblings.indexOf(el) * 0.08}s`);
    });
    const revealObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-visible");
        revealObserver.unobserve(entry.target);
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
    revealEls.forEach((el) => revealObserver.observe(el));
  }

  /* ---------- Önce / sonra karşılaştırma ---------- */
  const compare = document.getElementById("compare");
  const range = compare.querySelector(".compare__range");
  const setPos = (v) => compare.style.setProperty("--pos", `${v}%`);
  range.addEventListener("input", () => setPos(range.value));
  range.addEventListener("pointerdown", () => compare.classList.add("is-dragging"));
  window.addEventListener("pointerup", () => compare.classList.remove("is-dragging"));

  // Kullanıcı dokunana kadar küçük bir tanıtım hareketi
  if (!reduceMotion) {
    let touched = false;
    range.addEventListener("pointerdown", () => { touched = true; }, { once: true });
    range.addEventListener("keydown", () => { touched = true; }, { once: true });
    const intro = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      intro.disconnect();
      const frames = [[0, 50], [700, 30], [1500, 68], [2300, 42]];
      const start = performance.now();
      const step = (now) => {
        if (touched) return;
        const t = now - start;
        let i = frames.findIndex(([ft]) => ft > t);
        if (i === -1) { setPos(42); range.value = 42; return; }
        const [t0, v0] = frames[Math.max(i - 1, 0)];
        const [t1, v1] = frames[i];
        const p = i === 0 ? 1 : (t - t0) / (t1 - t0);
        const eased = 0.5 - Math.cos(Math.PI * p) / 2;
        const v = v0 + (v1 - v0) * eased;
        setPos(v);
        range.value = v;
        requestAnimationFrame(step);
      };
      setTimeout(() => requestAnimationFrame(step), 600);
    }, { threshold: 0.5 });
    intro.observe(compare);
  }

  /* ---------- Canlı kart ---------- */
  const card = document.getElementById("live-card");
  const afterPane = compare.querySelector(".compare__after");
  const binds = Object.fromEntries([...card.querySelectorAll("[data-bind]")].map((el) => [el.dataset.bind, el]));
  const line = card.querySelector(".live-chart__line");
  const area = card.querySelector(".live-chart__area");

  const FOCUS = {
    age: {
      tag: "Biyolojik yaş", value: "31", unit: "yaş",
      caption: "Takvim yaşından 5 yıl genç", badge: "Son 90 günde −1,2 yıl",
      stats: [["VO₂ maks", "47,2"], ["Dinlenik nabız", "54 bpm"], ["HRV", "68 ms"]],
      series: [36.4, 36.1, 35.2, 35.4, 34.3, 33.8, 33.9, 33.1, 32.4, 32.6, 31.8, 31.3, 31],
    },
    heart: {
      tag: "Kalp sağlığı", value: "54", unit: "bpm",
      caption: "Dinlenik nabız · altı aylık ortalama", badge: "Ocak'tan bu yana −8 bpm",
      stats: [["Kardiyo kapasite", "Yüksek"], ["Gece nabzı", "49 bpm"], ["Düzensiz ritim", "Yok"]],
      series: [62, 61, 61.5, 59, 59.4, 58, 57.2, 57.6, 56, 55.4, 55.8, 54.6, 54],
    },
    sleep: {
      tag: "Uyku", value: "7:42", unit: "sa",
      caption: "Son 7 gecenin ortalaması", badge: "Uyku skoru 88 · çok iyi",
      stats: [["Derin uyku", "1 sa 28 dk"], ["REM", "1 sa 51 dk"], ["Uykuya dalma", "9 dk"]],
      series: [6.4, 7.1, 6.8, 7.6, 7.2, 8.1, 7.4, 7.9, 7.3, 8.2, 7.6, 7.8, 7.7],
    },
    recovery: {
      tag: "Toparlanma", value: "%90", unit: "",
      caption: "Bugün yüklenmeye hazırsın", badge: "HRV ortalamanın %12 üzerinde",
      stats: [["HRV", "74 ms"], ["Uyku borcu", "0 dk"], ["Antrenman yükü", "Dengeli"]],
      series: [62, 48, 71, 55, 80, 66, 44, 69, 77, 58, 83, 86, 90],
    },
  };

  const W = 320, H = 140, PAD = 10;
  const toPath = (vals) => {
    const lo = Math.min(...vals), hi = Math.max(...vals);
    const pts = vals.map((v, i) => [
      (i / (vals.length - 1)) * W,
      PAD + (1 - (v - lo) / (hi - lo || 1)) * (H - PAD * 2),
    ]);
    let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
      const mx = ((x0 + x1) / 2).toFixed(1);
      d += ` C${mx} ${y0.toFixed(1)} ${mx} ${y1.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`;
    }
    return { line: d, area: `${d} L${W} ${H} L0 ${H} Z` };
  };

  // "Biyolojik yaş" ve "Kalp" düşüş iyi; grafiği yükselen "iyileşme" olarak göster
  const drawChart = (focus) => {
    const s = FOCUS[focus].series;
    const vals = focus === "age" || focus === "heart" ? s.map((v) => -v) : s;
    const p = toPath(vals);
    line.setAttribute("d", p.line);
    area.setAttribute("d", p.area);
    if (!reduceMotion) {
      const len = line.getTotalLength();
      line.animate(
        [{ strokeDasharray: `${len} ${len}`, strokeDashoffset: len }, { strokeDasharray: `${len} ${len}`, strokeDashoffset: 0 }],
        { duration: 1100, easing: "cubic-bezier(.22,1,.36,1)" }
      );
    }
  };

  const applyFocus = (focus) => {
    const f = FOCUS[focus];
    const write = () => {
      afterPane.dataset.focus = focus;
      binds.tag.textContent = f.tag;
      binds.value.textContent = f.value;
      binds.unit.textContent = f.unit;
      binds.caption.textContent = f.caption;
      binds.badge.textContent = f.badge;
      f.stats.forEach(([l, v], i) => {
        binds[`s${i + 1}l`].textContent = l;
        binds[`s${i + 1}v`].textContent = v;
      });
      drawChart(focus);
      card.classList.remove("is-swapping");
    };
    if (reduceMotion) return write();
    card.classList.add("is-swapping");
    setTimeout(write, 200);
  };

  const applyDevice = (device) => {
    binds.device.textContent = device;
  };

  document.querySelectorAll(".chip-group").forEach((group) => {
    const chips = [...group.querySelectorAll(".chip")];
    const select = (chip, focusIt) => {
      chips.forEach((c) => {
        const on = c === chip;
        c.classList.toggle("is-active", on);
        c.setAttribute("aria-checked", String(on));
        c.tabIndex = on ? 0 : -1;
      });
      if (focusIt) chip.focus();
      if (group.dataset.group === "focus") applyFocus(chip.dataset.value);
      else applyDevice(chip.dataset.value);
      // Seçim yapılınca kartı görünür kıl
      if (parseFloat(range.value) > 30) { range.value = 20; setPos(20); }
    };
    chips.forEach((chip, i) => {
      chip.tabIndex = chip.classList.contains("is-active") ? 0 : -1;
      chip.addEventListener("click", () => select(chip, false));
      chip.addEventListener("keydown", (e) => {
        const dir = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!dir) return;
        e.preventDefault();
        select(chips[(i + dir + chips.length) % chips.length], true);
      });
    });
  });

  drawChart("age");

  /* ---------- Faturalandırma dönemi ---------- */
  const billingBtns = document.querySelectorAll(".billing__opt");
  billingBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.billing;
      billingBtns.forEach((b) => {
        const on = b === btn;
        b.classList.toggle("is-active", on);
        b.setAttribute("aria-pressed", String(on));
      });
      document.querySelectorAll(".plan [data-monthly]").forEach((el) => {
        el.textContent = el.dataset[mode];
      });
    });
  });

  /* ---------- SSS: aynı anda tek soru açık ---------- */
  const faqItems = document.querySelectorAll(".faq__item");
  faqItems.forEach((item) => {
    item.addEventListener("toggle", () => {
      if (item.open) faqItems.forEach((other) => { if (other !== item) other.open = false; });
    });
  });

  document.getElementById("year").textContent = new Date().getFullYear();
})();
