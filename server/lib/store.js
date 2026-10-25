"use strict";

// Küçük, dosya tabanlı kalıcı depo: kullanıcılar, oturumlar ve kartlar.
// Kart SVG'leri ayrı dosyalarda tutulur.

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

class Store {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, "db.json");
    this.cardDir = path.join(dir, "cards");
    fs.mkdirSync(this.cardDir, { recursive: true });
    this.db = { users: {}, sessions: {}, cards: {} };
    if (fs.existsSync(this.file)) {
      try { this.db = { ...this.db, ...JSON.parse(fs.readFileSync(this.file, "utf8")) }; } catch (err) {
        console.error("Veritabanı okunamadı, yedeklenip sıfırlanıyor:", err.message);
        fs.renameSync(this.file, `${this.file}.bozuk-${Date.now()}`);
      }
    }
    this.timer = null;
  }

  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 50);
  }

  flush() {
    clearTimeout(this.timer);
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.db));
    fs.renameSync(tmp, this.file);
  }

  // --- kullanıcılar -----------------------------------------------------------
  findUser(email) { return Object.values(this.db.users).find((u) => u.email === email) || null; }
  getUser(id) { return this.db.users[id] || null; }
  findConnection(tokenHash) {
    for (const user of Object.values(this.db.users)) {
      const connection = (user.connections || []).find((c) => c.tokenHash === tokenHash);
      if (connection) return { user, connection };
    }
    return null;
  }
  createUser(fields) {
    const id = crypto.randomUUID();
    const user = { id, createdAt: new Date().toISOString(), ...fields };
    this.db.users[id] = user;
    this.db.cards[id] = [];
    this.save();
    return user;
  }

  // --- oturumlar --------------------------------------------------------------
  createSession(userId, ttlMs) {
    const token = crypto.randomBytes(32).toString("base64url");
    this.db.sessions[token] = { userId, expires: Date.now() + ttlMs };
    this.save();
    return token;
  }
  getSession(token) {
    const s = token && Object.hasOwn(this.db.sessions, token) ? this.db.sessions[token] : null;
    if (!s) return null;
    if (s.expires < Date.now()) { delete this.db.sessions[token]; this.save(); return null; }
    return s;
  }
  deleteSession(token) { if (Object.hasOwn(this.db.sessions, token)) { delete this.db.sessions[token]; this.save(); } }

  // --- kartlar ------------------------------------------------------------------
  listCards(userId) { return [...(this.db.cards[userId] || [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)); }
  getCard(userId, id) { return (this.db.cards[userId] || []).find((c) => c.id === id) || null; }
  addCard(userId, meta, svg) {
    const card = { id: crypto.randomUUID(), createdAt: new Date().toISOString(), ...meta };
    fs.writeFileSync(path.join(this.cardDir, `${card.id}.svg`), svg);
    (this.db.cards[userId] ||= []).push(card);
    this.save();
    return card;
  }
  deleteCard(userId, id) {
    const list = this.db.cards[userId] || [];
    const i = list.findIndex((c) => c.id === id);
    if (i === -1) return false;
    list.splice(i, 1);
    fs.rmSync(path.join(this.cardDir, `${id}.svg`), { force: true });
    this.save();
    return true;
  }
  cardSvgPath(id) { return path.join(this.cardDir, `${id}.svg`); }
}

module.exports = { Store };
