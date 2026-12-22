// Where the pages get their files. The normal build (index.html + play.html + folders) fetches them from beside the
// page. The one-file build (Scaped.html) carries every file inside itself, base64 in <script type="application/
// octet-stream" id="res:<path>"> blocks at the end of the page, and the same calls read them from there.
"use strict";

const SINGLE = document.querySelector('meta[name="scaped-single"]') !== null;

const Res = (() => {
  // the page's own address without ?game=..., for the one-file build's menu and game links
  const self = () => location.href.split("#")[0].split("?")[0];

  function ready() {
    if (document.readyState !== "loading") return Promise.resolve();
    return new Promise((r) => document.addEventListener("DOMContentLoaded", r, { once: true }));
  }

  // base64 to bytes in pieces, so a big file never needs one huge temporary string
  function decode(b64) {
    const out = new Uint8Array(Math.floor(b64.length / 4) * 3 - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0));
    const STEP = 1 << 20;   // characters per piece, a multiple of 4
    let o = 0;
    for (let i = 0; i < b64.length; i += STEP) {
      const bin = atob(b64.substring(i, i + STEP));
      for (let j = 0; j < bin.length; j++) out[o++] = bin.charCodeAt(j);
    }
    return out;
  }

  async function embedded(path) {
    if (!SINGLE) return null;
    await ready();
    const el = document.getElementById("res:" + path);
    return el ? el : null;
  }

  /** The file's bytes. `onProgress(done, total)` is called while downloading (normal build only). */
  async function bytes(path, version, onProgress) {
    const el = await embedded(path);
    if (el) return decode(el.textContent);
    const resp = await fetch(path + (version ? "?v=" + version : ""), { cache: version ? "default" : "no-cache" });
    if (!resp.ok) throw new Error("could not load " + path + " (HTTP " + resp.status + ")");
    if (!onProgress || !resp.body) return new Uint8Array(await resp.arrayBuffer());
    const total = +resp.headers.get("Content-Length") || 0;
    const reader = resp.body.getReader();
    const parts = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      got += value.length;
      onProgress(got, total);
    }
    const all = new Uint8Array(got);
    let o = 0;
    for (const p of parts) { all.set(p, o); o += p.length; }
    return all;
  }

  async function text(path) {
    return new TextDecoder().decode(await bytes(path));
  }

  /** An address the browser can play or show: the file itself, or a blob made from the page's copy. */
  async function url(path, type) {
    const el = await embedded(path);
    if (!el) return path;
    return URL.createObjectURL(new Blob([decode(el.textContent)], { type }));
  }

  return { bytes, text, url, self };
})();

const Nav = {
  menu() { location.href = SINGLE ? Res.self() : "index.html"; },
  play(game) { location.href = (SINGLE ? Res.self() : "play.html") + "?game=" + game; },
  slotscape() { location.href = SINGLE ? Res.self() + "?game=slotscape" : "slotscape/index.html"; },
};
