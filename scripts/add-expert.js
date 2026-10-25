#!/usr/bin/env node
"use strict";

// Diyetisyen hesabı ekler ya da var olan hesabı diyetisyen yapar.
// Sunucu kapalıyken çalıştır (veri dosyası tek süreç tarafından yazılır):
//   node scripts/add-expert.js --email kardesim@ornek.com --name "Dyt. Ayşe Yılmaz" --password "güçlü-bir-şifre" [--price 1500] [--minutes 45] [--meet https://meet.google.com/xxx]

const path = require("node:path");
const { Store } = require("../server/lib/store");
const { Appointments } = require("../server/lib/appointments");
const { hashPassword } = require("../server/server");

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true]);
  return acc;
}, []));

if (!args.email || !args.name) {
  console.error('Kullanım: node scripts/add-expert.js --email e@posta.com --name "Dyt. Ad Soyad" [--password şifre] [--price 1500] [--minutes 45] [--meet https://...] [--data ./data]');
  process.exit(1);
}

const store = new Store(path.resolve(args.data || path.join(__dirname, "..", "data")));
const appointments = new Appointments(store);
const email = String(args.email).trim().toLowerCase();
let user = store.findUser(email);
if (!user) {
  if (!args.password || String(args.password).length < 8) {
    console.error("Yeni hesap için en az 8 karakterlik --password gerekli.");
    process.exit(1);
  }
  user = store.createUser({ email, name: args.name, role: "dietitian", ...hashPassword(String(args.password)) });
  console.log(`Yeni diyetisyen hesabı oluşturuldu: ${email}`);
} else {
  user.role = "dietitian";
  if (args.password) Object.assign(user, hashPassword(String(args.password)));
  console.log(`Var olan hesap diyetisyen yapıldı: ${email}`);
}
appointments.upsertExpert(user.id, {
  name: args.name,
  title: args.title || "Diyetisyen",
  ...(args.bio ? { bio: args.bio } : {}),
  ...(args.price ? { priceTRY: Number(args.price) } : {}),
  ...(args.minutes ? { sessionMinutes: Number(args.minutes) } : {}),
  ...(args.meet ? { meetingUrl: args.meet } : {}),
});
if (args["hide-demo"]) {
  const demo = store.findUser("diyetisyen@biyokart.app");
  if (demo && appointments.getExpert(demo.id)) appointments.upsertExpert(demo.id, { active: false });
}
store.flush();
console.log("Tamam. Panelde Diyetisyen sekmesinden çalışma saatlerini ve görüşme bağlantısını düzenleyebilir.");
