"use strict";

// Bağımlılıksız, salt okunur ZIP desteği: merkezi dizini okur, istenen dosyayı
// akış halinde açar. Apple Sağlık "export.zip" arşivi için yeterlidir.

const fs = require("node:fs");
const zlib = require("node:zlib");
const { Readable } = require("node:stream");
const { UserError } = require("./ingest");

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;

function readAt(fd, position, length) {
  const buf = Buffer.alloc(length);
  const n = fs.readSync(fd, buf, 0, length, position);
  return buf.subarray(0, n);
}

function listEntries(file) {
  const fd = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(fd).size;
    const tailLen = Math.min(size, 0xffff + 22);
    const tail = readAt(fd, size - tailLen, tailLen);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === EOCD_SIG) { eocd = i; break; }
    }
    if (eocd === -1) throw new UserError("ZIP dosyası okunamadı: arşiv bozuk ya da eksik yüklenmiş.");
    const count = tail.readUInt16LE(eocd + 10);
    const cdSize = tail.readUInt32LE(eocd + 12);
    const cdOffset = tail.readUInt32LE(eocd + 16);
    if (cdOffset === 0xffffffff || count === 0xffff) {
      throw new UserError("Bu ZIP arşivi 4 GB'tan büyük (ZIP64). İçindeki export.xml dosyasını çıkarıp doğrudan yükle.");
    }
    const cd = readAt(fd, cdOffset, cdSize);
    const entries = [];
    let p = 0;
    while (p + 46 <= cd.length && cd.readUInt32LE(p) === CEN_SIG) {
      const nameLen = cd.readUInt16LE(p + 28);
      const extraLen = cd.readUInt16LE(p + 30);
      const commentLen = cd.readUInt16LE(p + 32);
      entries.push({
        name: cd.subarray(p + 46, p + 46 + nameLen).toString("utf8"),
        method: cd.readUInt16LE(p + 10),
        compressedSize: cd.readUInt32LE(p + 20),
        size: cd.readUInt32LE(p + 24),
        offset: cd.readUInt32LE(p + 42),
      });
      p += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
  } finally {
    fs.closeSync(fd);
  }
}

/** Arşivdeki en uygun sağlık dosyasını seç: export.xml > diğer xml > csv > json */
function pickHealthEntry(entries) {
  const files = entries.filter((e) => !e.name.endsWith("/") && !/(^|\/)(__MACOSX|\.)/.test(e.name));
  return files.find((e) => /(^|\/)export\.xml$/i.test(e.name))
    || files.find((e) => /\.xml$/i.test(e.name) && !/cda/i.test(e.name))
    || files.find((e) => /\.csv$/i.test(e.name))
    || files.find((e) => /\.json$/i.test(e.name))
    || null;
}

function openEntry(file, entry) {
  const fd = fs.openSync(file, "r");
  let header;
  try { header = readAt(fd, entry.offset, 30); } finally { fs.closeSync(fd); }
  if (header.readUInt32LE(0) !== LOC_SIG) throw new UserError("ZIP dosyası okunamadı: yerel başlık bozuk.");
  const start = entry.offset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
  if (entry.compressedSize === 0) return Readable.from([]);
  const raw = fs.createReadStream(file, { start, end: start + entry.compressedSize - 1 });
  if (entry.method === 0) return raw;
  if (entry.method === 8) {
    const inflate = zlib.createInflateRaw();
    raw.on("error", (e) => inflate.destroy(e));
    return raw.pipe(inflate);
  }
  throw new UserError("Bu ZIP sıkıştırma yöntemi desteklenmiyor.");
}

module.exports = { listEntries, pickHealthEntry, openEntry };
