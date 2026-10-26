"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createServer } = require("../server/server");

/** Geçici veri klasörüyle sunucu açar; çerezi hatırlayan bir istek fonksiyonu döner. */
async function setup(t, opts = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "biyokart-"));
  const server = createServer({ dataDir, pace: 0, ...opts });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(() => { server.close(); server.store.flush(); fs.rmSync(dataDir, { recursive: true, force: true }); });
  let cookie = "";
  const call = async (p, { method = "GET", json, body, headers = {} } = {}) => {
    const res = await fetch(base + p, {
      method,
      redirect: "manual",
      headers: { "X-Biyokart": "1", "Accept-Language": "tr-TR", ...(json ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: json ? JSON.stringify(json) : body,
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const type = res.headers.get("content-type") || "";
    return { status: res.status, headers: res.headers, data: type.includes("json") ? await res.json() : await res.text() };
  };
  return { call, base, server };
}

module.exports = { setup };
