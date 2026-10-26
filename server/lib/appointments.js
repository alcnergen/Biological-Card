"use strict";

// Diyetisyen randevu altyapısı: uzman profili, haftalık uygunluk, boş saatler, rezervasyon.
// Türkiye 2016'dan beri yaz saati uygulamadığı için saat dilimi sabit UTC+3 alınır.

const crypto = require("node:crypto");
const { UserError } = require("./ingest");
const { t } = require("./i18n");

const TZ_OFFSET = "+03:00";
const DAY = 86400000;
const BOOKING_HORIZON_DAYS = 28;
const MIN_LEAD_MINUTES = 120;

const DEFAULT_WEEKLY = {
  // 1 = Pazartesi ... 7 = Pazar → [başlangıç, bitiş] (yerel saat)
  1: [["10:00", "13:00"], ["14:00", "18:00"]],
  2: [["10:00", "13:00"], ["14:00", "18:00"]],
  3: [["10:00", "13:00"], ["14:00", "18:00"]],
  4: [["10:00", "13:00"], ["14:00", "18:00"]],
  5: [["10:00", "13:00"], ["14:00", "17:00"]],
};

const toMinutes = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
const localDateKey = (ms) => new Date(ms + 3 * 3600000).toISOString().slice(0, 10);
const isoAt = (dateKey, minutes) => new Date(`${dateKey}T${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}:00${TZ_OFFSET}`).toISOString();
const weekday = (dateKey) => { const d = new Date(`${dateKey}T12:00:00${TZ_OFFSET}`).getUTCDay(); return d === 0 ? 7 : d; };

function validateWeekly(weekly) {
  const out = {};
  for (const [day, ranges] of Object.entries(weekly || {})) {
    if (!/^[1-7]$/.test(day) || !Array.isArray(ranges)) continue;
    out[day] = ranges.filter((r) => Array.isArray(r) && /^\d{2}:\d{2}$/.test(r[0]) && /^\d{2}:\d{2}$/.test(r[1]) && toMinutes(r[0]) < toMinutes(r[1]));
  }
  return out;
}

class Appointments {
  constructor(store) {
    this.store = store;
    store.db.experts ||= {};
    store.db.appointments ||= {};
  }

  get db() { return this.store.db; }

  // --- Uzmanlar ----------------------------------------------------------------------------
  upsertExpert(userId, fields) {
    const cur = this.db.experts[userId] || {
      id: userId, userId, weekly: DEFAULT_WEEKLY, sessionMinutes: 45, priceTRY: null,
      title: "Diyetisyen", bio: "", meetingUrl: null, createdAt: new Date().toISOString(),
    };
    const next = { ...cur };
    if (fields.name != null) next.name = String(fields.name).slice(0, 80);
    if (fields.title != null) next.title = String(fields.title).slice(0, 80);
    if (fields.bio != null) next.bio = String(fields.bio).slice(0, 1200);
    if (fields.meetingUrl !== undefined) {
      const u = fields.meetingUrl ? String(fields.meetingUrl).trim() : null;
      if (u && !/^https:\/\//.test(u)) throw new UserError("Görüşme bağlantısı https:// ile başlamalı.");
      next.meetingUrl = u;
    }
    if (fields.sessionMinutes != null) {
      const m = Number(fields.sessionMinutes);
      if (![30, 45, 60].includes(m)) throw new UserError("Seans süresi 30, 45 ya da 60 dakika olmalı.");
      next.sessionMinutes = m;
    }
    if (fields.priceTRY !== undefined) next.priceTRY = fields.priceTRY == null || fields.priceTRY === "" ? null : Math.max(0, Number(fields.priceTRY) || 0);
    if (fields.weekly != null) next.weekly = validateWeekly(fields.weekly);
    if (fields.active != null) next.active = Boolean(fields.active);
    if (next.active == null) next.active = true;
    this.db.experts[userId] = next;
    this.store.save();
    return next;
  }

  getExpert(id) { return this.db.experts[id] || null; }

  listExperts() {
    return Object.values(this.db.experts).filter((e) => e.active !== false).map((e) => this.publicExpert(e));
  }

  publicExpert(e) {
    return { id: e.id, name: e.name, title: e.title, bio: e.bio, sessionMinutes: e.sessionMinutes, priceTRY: e.priceTRY };
  }

  // --- Boş saatler -------------------------------------------------------------------------
  slots(expertId, { now = Date.now(), days = BOOKING_HORIZON_DAYS } = {}) {
    const e = this.getExpert(expertId);
    if (!e || e.active === false) throw new UserError("Uzman bulunamadı.");
    const busy = new Set(Object.values(this.db.appointments)
      .filter((a) => a.expertId === expertId && a.status === "confirmed")
      .map((a) => a.start));
    const out = [];
    const firstAllowed = now + MIN_LEAD_MINUTES * 60000;
    for (let i = 0; i < days; i++) {
      const dateKey = localDateKey(now + i * DAY);
      for (const [from, to] of e.weekly[weekday(dateKey)] || []) {
        for (let m = toMinutes(from); m + e.sessionMinutes <= toMinutes(to); m += e.sessionMinutes) {
          const start = isoAt(dateKey, m);
          if (Date.parse(start) >= firstAllowed && !busy.has(start)) out.push(start);
        }
      }
    }
    return out;
  }

  // --- Randevular --------------------------------------------------------------------------
  book(user, { expertId, start, note, shareData }) {
    const e = this.getExpert(expertId);
    if (!e) throw new UserError("Uzman bulunamadı.");
    if (e.userId === user.id) throw new UserError("Kendine randevu oluşturamazsın.");
    const iso = new Date(start).toISOString();
    if (!this.slots(expertId).includes(iso)) throw new UserError("Bu saat artık uygun değil. Başka bir saat seç.");
    const upcoming = Object.values(this.db.appointments).filter((a) => a.userId === user.id && a.status === "confirmed" && Date.parse(a.start) > Date.now());
    if (upcoming.length >= 3) throw new UserError("Aynı anda en fazla 3 yaklaşan randevun olabilir.");
    const a = {
      id: crypto.randomUUID(), expertId, userId: user.id, start: iso,
      end: new Date(Date.parse(iso) + e.sessionMinutes * 60000).toISOString(),
      status: "confirmed", note: note ? String(note).slice(0, 1000) : null,
      // Kullanıcı açıkça onay verirse uzman sağlık özetini görebilir
      shareData: Boolean(shareData), createdAt: new Date().toISOString(), expertNotes: null,
    };
    this.db.appointments[a.id] = a;
    this.store.save();
    return a;
  }

  cancel(userId, id) {
    const a = this.db.appointments[id];
    const expert = a && this.getExpert(a.expertId);
    if (!a || (a.userId !== userId && expert?.userId !== userId)) throw new UserError("Randevu bulunamadı.");
    if (a.status !== "confirmed") throw new UserError("Bu randevu zaten iptal edilmiş.");
    a.status = "cancelled";
    a.cancelledBy = a.userId === userId ? "client" : "expert";
    a.cancelledAt = new Date().toISOString();
    this.store.save();
    return a;
  }

  forUser(userId) {
    return Object.values(this.db.appointments).filter((a) => a.userId === userId)
      .sort((x, y) => y.start.localeCompare(x.start))
      .map((a) => ({ ...a, expertNotes: undefined, expert: this.getExpert(a.expertId) ? this.publicExpert(this.getExpert(a.expertId)) : null, meetingUrl: a.status === "confirmed" ? this.getExpert(a.expertId)?.meetingUrl || null : null }));
  }

  forExpert(expertId) {
    return Object.values(this.db.appointments).filter((a) => a.expertId === expertId)
      .sort((x, y) => x.start.localeCompare(y.start))
      .map((a) => {
        const u = this.store.getUser(a.userId);
        return { ...a, client: u ? { id: u.id, name: u.name, email: u.email || null } : null };
      });
  }

  /** Uzman bu danışanın verisini görebilir mi? (veri paylaşım onaylı, iptal edilmemiş bir randevu) */
  canView(expertId, clientId) {
    return Object.values(this.db.appointments).some((a) => a.expertId === expertId && a.userId === clientId && a.shareData && a.status === "confirmed");
  }

  setExpertNotes(expertId, id, notes) {
    const a = this.db.appointments[id];
    if (!a || a.expertId !== expertId) throw new UserError("Randevu bulunamadı.");
    a.expertNotes = String(notes || "").slice(0, 5000);
    this.store.save();
    return a;
  }

  ics(a, lang = "tr") {
    const e = this.getExpert(a.expertId);
    const fmt = (iso) => iso.replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const esc = (s) => String(s || "").replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");
    return [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Biyokart//Randevu//TR", "METHOD:PUBLISH",
      "BEGIN:VEVENT",
      `UID:${a.id}@biyokart`, `DTSTAMP:${fmt(new Date().toISOString())}`, `DTSTART:${fmt(a.start)}`, `DTEND:${fmt(a.end)}`,
      `SUMMARY:${esc(t(lang, "Biyokart · {name} ile görüşme", { name: e?.name || t(lang, "Diyetisyen") }))}`,
      `DESCRIPTION:${esc([e?.meetingUrl && t(lang, "Görüşme bağlantısı: {url}", { url: e.meetingUrl }), a.note && t(lang, "Not: {note}", { note: a.note })].filter(Boolean).join("\n"))}`,
      e?.meetingUrl ? `URL:${e.meetingUrl}` : null,
      "END:VEVENT", "END:VCALENDAR",
    ].filter(Boolean).join("\r\n");
  }
}

module.exports = { Appointments, DEFAULT_WEEKLY };
