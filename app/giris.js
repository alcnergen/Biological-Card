(() => {
  "use strict";

  const form = document.getElementById("login-form");
  const email = document.getElementById("email");
  const password = document.getElementById("password");
  const btn = document.getElementById("login-btn");
  const errorBox = document.getElementById("login-error");
  const togglePw = document.getElementById("toggle-pw");

  const showError = (msg, field) => {
    errorBox.textContent = msg;
    errorBox.hidden = false;
    [email, password].forEach((el) => el.setAttribute("aria-invalid", String(el === field)));
    if (field) field.focus();
  };

  togglePw.addEventListener("click", () => {
    const show = password.type === "password";
    password.type = show ? "text" : "password";
    togglePw.setAttribute("aria-pressed", String(show));
    togglePw.setAttribute("aria-label", show ? "Şifreyi gizle" : "Şifreyi göster");
  });

  document.getElementById("fill-demo").addEventListener("click", () => {
    email.value = "demo@biyokart.app";
    password.value = "biyokart123";
    errorBox.hidden = true;
    btn.focus();
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errorBox.hidden = true;
    const em = email.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return showError("Geçerli bir e-posta adresi gir.", email);
    if (!password.value) return showError("Şifreni gir.", password);

    btn.disabled = true;
    btn.innerHTML = '<span class="spinner" aria-hidden="true"></span> Giriş yapılıyor…';
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Biyokart": "1", ...I18N.headers() },
        body: JSON.stringify({ email: em, password: password.value }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Giriş yapılamadı.");
      const next = new URLSearchParams(location.search).get("sonra");
      location.replace(next && next.startsWith("/") && !next.startsWith("//") ? next : "/panel");
    } catch (err) {
      showError(err.message === "Failed to fetch" ? "Sunucuya ulaşılamadı. Bağlantını kontrol et." : err.message, err.message.includes("Şifre") ? password : null);
      btn.disabled = false;
      btn.textContent = "Giriş yap";
    }
  });

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
})();
