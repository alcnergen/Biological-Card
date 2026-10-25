#!/usr/bin/env node
"use strict";

// Telefon uygulamalarını kendi sunucuna ve Apple hesabına göre ayarlar.
//   node scripts/mobile-config.js --server https://xxxx.trycloudflare.com [--team ABCDE12345] [--free-apple] [--bundle com.adin.biyokart]
//
// --server      Uygulamaların varsayılan sunucusu (iOS BiyokartServerURL, Android DEFAULT_SERVER) ve
//               QR bağlantılarının alan adı
// --team        Xcode'daki takım kimliği (Apple hesabın → Membership/Team ID)
// --free-apple  Ücretsiz Apple hesabı: Associated Domains yetkisini kaldırır (kişisel takımlarda yoktur).
//               QR kod yine çalışır; yalnızca "uygulama yüklüyse doğrudan aç" özelliği devre dışı kalır
// --bundle      Paket kimliği başka biri tarafından alınmışsa benzersiz bir kimlik

const fs = require("node:fs");
const path = require("node:path");

const argv = process.argv.slice(2);
const arg = (name) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? (argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : true) : null; };
const server = arg("server");
if (!server || server === true || !/^https?:\/\/[^/]+$/.test(server.replace(/\/$/, ""))) {
  console.error("Kullanım: node scripts/mobile-config.js --server https://alan-adin [--team TAKIM_ID] [--free-apple] [--bundle com.adin.biyokart]");
  process.exit(1);
}
const url = server.replace(/\/$/, "");
const host = new URL(url).host;
const root = path.join(__dirname, "..", "mobile");

function edit(file, fn) {
  const p = path.join(root, file);
  const before = fs.readFileSync(p, "utf8");
  const after = fn(before);
  if (after !== before) fs.writeFileSync(p, after);
  console.log(`${after !== before ? "güncellendi" : "değişmedi "}  mobile/${file}`);
}

edit("ios/project.yml", (s) => {
  s = s.replace(/BiyokartServerURL: "[^"]*"/, `BiyokartServerURL: "${url}"`);
  s = s.replace(/applinks:[^"\]]+/, `applinks:${host}`);
  const team = arg("team");
  if (team && team !== true) s = s.replace(/DEVELOPMENT_TEAM: "[^"]*"/, `DEVELOPMENT_TEAM: "${team}"`);
  const bundle = arg("bundle");
  if (bundle && bundle !== true) s = s.replace(/PRODUCT_BUNDLE_IDENTIFIER: \S+/, `PRODUCT_BUNDLE_IDENTIFIER: ${bundle}`);
  if (arg("free-apple")) s = s.replace(/^(\s*)(com\.apple\.developer\.associated-domains:.*)$/m, "$1# (ücretsiz Apple hesabı) $2");
  return s;
});
edit("android/app/build.gradle.kts", (s) => s.replace(/("DEFAULT_SERVER", "\\")[^"\\]*(\\"")/, `$1${url}$2`));
edit("android/app/src/main/AndroidManifest.xml", (s) => s.replace(/(android:scheme="https" android:host=")[^"]*"/g, `$1${host}"`));
console.log(`\nSunucu: ${url}\niOS'ta şimdi: cd mobile/ios && xcodegen generate && open Biyokart.xcodeproj`);
