// Scaped in the browser: runs Autoscape or Oddscape (Java) through CheerpJ and draws it like the phone app does.
// The Java side is web.Main (see the build); the functions named Java_web_Main_* below are its native methods.
"use strict";

// menu: where the page's own MENU button sits in each game's layout (Autoscape: under the bars on the left rail;
// Oddscape: the top-right corner of the game view)
const GAMES = {
  autoscape: { name: "Autoscape", logo: "icons/autoscape.png", size: [1040, 480], menu: [6, 446, 80, 28] },
  oddscape: { name: "Oddscape", logo: "icons/oddscape.png", size: [480, 1040], menu: [404, 62, 72, 26] },
  // Petscape's game files are Oddscape's client files (the same cache) and its own server files
  petscape: { name: "Petscape", logo: "icons/petscape.png", size: [480, 1040], menu: [404, 62, 72, 26],
              pack: "games/oddscape/files.zip#client/+games/petscape/files.zip" },
};
const params = new URLSearchParams(location.search);
const GAME = GAMES[params.get("game")] ? params.get("game") : "autoscape";
const SW = 765, SH = 503;                 // classic client frame (rs.Screen)
let [LW, LH] = GAMES[GAME].size;          // phone layout (rs.Layout): Autoscape sideways, Oddscape upright

const view = document.getElementById("view");
const ctx = view.getContext("2d");
const loadingBox = document.getElementById("loading");
const statusEl = document.getElementById("status");
const fillEl = document.getElementById("fill");
document.getElementById("title").textContent = GAMES[GAME].name.toUpperCase();
document.getElementById("logo").src = GAMES[GAME].logo;
document.title = GAMES[GAME].name + " - Scaped";

function offscreen(w, h) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const x = c.getContext("2d");
  const img = x.createImageData(w, h);
  return { c, x, img, u32: new Uint32Array(img.data.buffer) };
}
const scr = offscreen(SW, SH);
let under = offscreen(LW, LH), over = offscreen(LW, LH);
let underSeen = -1, overSeen = -1;
// Hard-edged doubled copies of the two layers, for screens that show the game between 1x and 2x its size
let under2 = null, over2 = null, under2Seen = -2, over2Seen = -2;
const panels = new Int32Array(9 * 32);
let panelCount = 0, inGame = false, soundMode = 0, dirty = false, frames = 0;

// ---- natives (called from Java) --------------------------------------------------------------------------

function rgbInto(src, dst) {            // 0xRRGGBB -> RGBA bytes (little-endian u32 = ABGR)
  for (let i = 0, n = dst.length; i < n; i++) {
    const v = src[i];
    dst[i] = 0xff000000 | ((v & 0xff) << 16) | (v & 0xff00) | ((v >> 16) & 0xff);
  }
}
function argbInto(src, dst) {           // 0xAARRGGBB -> RGBA bytes, keeping alpha
  for (let i = 0, n = dst.length; i < n; i++) {
    const v = src[i];
    dst[i] = (v & 0xff00ff00) | ((v & 0xff) << 16) | ((v >> 16) & 0xff);
  }
}

async function Java_web_Main_present(lib, screen, und, uv, ovr, ov, pk, n, flags) {
  rgbInto(screen, scr.u32);
  if (uv !== underSeen) { underSeen = uv; argbInto(und, under.u32); under.x.putImageData(under.img, 0, 0); }
  if (ov !== overSeen) { overSeen = ov; argbInto(ovr, over.u32); over.x.putImageData(over.img, 0, 0); }
  panels.set(pk.subarray(0, n * 9));
  panelCount = n;
  const nowIn = (flags & 1) !== 0;
  if (nowIn && !inGame) gameShown();
  inGame = nowIn;
  soundMode = flags >> 1;
  dirty = true;
  frames++;
}

async function Java_web_Main_status(lib, text, pct, failed) {
  if (text) statusEl.textContent = text;
  fillEl.style.width = pct > 0 && pct < 100 ? pct + "%" : "";
  fillEl.classList.toggle("moving", !(pct > 0 && pct < 100) && !failed);
  if (failed) {
    loadingBox.classList.add("failed");
    document.getElementById("hint").textContent = "Close the page fully and open it again.";
  }
}

async function Java_web_Main_sfx(lib, id) { Sound.sfx(id); }

// The game files, downloaded in one go the first time (and after an update), with real progress.
// (The one-file build has them inside the page: nothing to download.)
async function Java_web_Main_fetchPack(lib, url) {
  try {
    if (SINGLE) statusEl.textContent = "Unpacking game files (first time only)...";
    const all = await Res.bytes(url, null, (got, total) => {
      const mb = (got / 1048576).toFixed(1);
      statusEl.textContent = "Downloading game files (first time only)... " + mb + (total ? " of " + (total / 1048576).toFixed(1) : "") + " MB";
      if (total) { fillEl.classList.remove("moving"); fillEl.style.width = Math.min(99, got * 100 / total) + "%"; }
    });
    return new Int8Array(all.buffer, all.byteOffset, all.byteLength);
  } catch (e) {
    console.error("download failed", e);
    return new Int8Array(0);
  }
}
async function Java_web_Main_soundMode(lib, m) { soundMode = m; Sound.update(); }

// The pets, Dabn's Gear and trophies both games share: kept for the menu's Collection screen.
async function Java_web_Main_shared(lib, text) {
  try { localStorage.setItem("scaped.shared", String(text)); } catch (e) {}
}

// Slotscape (a plain page) bets Autoscape's gold: Autoscape tells it the Coin Bag, and takes in what Slotscape
// won or spent (server/friends/SlotGold.java). Both numbers are kept in localStorage for the two pages.
const utf8 = new TextEncoder();
const javaBytes = (t) => { const u = utf8.encode(t || ""); return new Int8Array(u.buffer, u.byteOffset, u.byteLength); };   // byte[] is signed
async function Java_web_Main_goldSlot(lib) {
  let t = null;
  try { t = localStorage.getItem("scaped.gold.slot"); } catch (e) {}
  return javaBytes(t);
}
async function Java_web_Main_goldAuto(lib, text) {
  try { localStorage.setItem("scaped.gold.auto", String(text)); } catch (e) {}
}
// Slotscape's trophies and the Gambler cape, for the games to take into their shared file when they start
async function Java_web_Main_slotShared(lib) {
  let t = null;
  try { t = localStorage.getItem("scaped.slot.shared"); } catch (e) {}
  return javaBytes(t);
}

// ---- drawing ---------------------------------------------------------------------------------------------

let fit = { s: 1, ox: 0, oy: 0, rot: false, dpr: 1 };

// The notch, rounded corners and home bar (iPhone safe area), so no button ends up under them.
const safeProbe = document.createElement("div");
safeProbe.style.cssText = "position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)";
document.body.appendChild(safeProbe);
function safeArea() {
  const cs = getComputedStyle(safeProbe);
  return { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };
}

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const w = window.innerWidth, h = window.innerHeight;
  view.style.width = w + "px";
  view.style.height = h + "px";
  view.width = Math.round(w * dpr);
  view.height = Math.round(h * dpr);
  const sa = safeArea();
  const aw = view.width - (sa.l + sa.r) * dpr, ah = view.height - (sa.t + sa.b) * dpr;
  // A sideways game on a screen held upright (or rotation locked): draw it turned a quarter, so turning the
  // phone sideways shows it right. An upright game on a wide screen is simply shown in the middle.
  const rot = h > w && LW > LH;
  let s, ox, oy;
  if (rot) {   // content x runs down the screen, content y runs from the right edge to the left
    s = Math.min(ah / LW, aw / LH);
    ox = sa.t * dpr + (ah - LW * s) / 2;
    oy = sa.r * dpr + (aw - LH * s) / 2;
  } else {
    s = Math.min(aw / LW, ah / LH);
    ox = sa.l * dpr + (aw - LW * s) / 2;
    oy = sa.t * dpr + (ah - LH * s) / 2;
  }
  fit = { s, ox, oy, rot, dpr };
  document.body.classList.toggle("turned", rot);
  dirty = true;
}
window.addEventListener("resize", resize);
window.addEventListener("orientationchange", () => setTimeout(resize, 250));
resize();

function draw() {
  requestAnimationFrame(draw);
  if (!dirty || !inGame) return;
  dirty = false;
  scr.x.putImageData(scr.img, 0, 0);
  const f = fit;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#1e1a14";
  ctx.fillRect(0, 0, view.width, view.height);
  if (f.rot) ctx.setTransform(0, 1, -1, 0, view.width, 0);   // quarter turn clockwise
  ctx.translate(f.ox, f.oy);
  ctx.scale(f.s, f.s);
  const mode = layerMode(f.s);
  drawLayer(under, mode, true);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = mode === 1 ? "high" : "medium";
  for (let i = 0; i < panelCount; i++) {
    const o = i * 9;
    ctx.globalAlpha = panels[o + 8] / 255;
    ctx.drawImage(scr.c, panels[o], panels[o + 1], panels[o + 2], panels[o + 3],
      panels[o + 4], panels[o + 5], panels[o + 6], panels[o + 7]);
  }
  ctx.globalAlpha = 1;
  drawLayer(over, mode, false);
  drawMenuButton();
}

// The layout is pixel art (text and buttons drawn with the game's bitmap fonts), made for whole-number sizes.
// A phone shows it at 2x-3x, where hard-edged pixels look right. A PC window is often shorter than the game,
// and an iPad held sideways shows it at about 1.6x: there hard edges drop or double whole rows of pixels and
// letters break up. So: under 1x it is shrunk smoothly; between 1x and 2x it is first doubled with hard edges,
// then smoothly shrunk to fit (crisp, and every pixel the same size).
function layerMode(s) {
  if (s >= 2 || Math.abs(s - Math.round(s)) < 0.02) return 0;   // hard edges
  return s < 1 ? 1 : 2;                                          // 1: smooth shrink, 2: double, then smooth
}
function drawLayer(layer, mode, isUnder) {
  if (mode === 0) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(layer.c, 0, 0);
    return;
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  if (mode === 1) { ctx.drawImage(layer.c, 0, 0); return; }
  let big = isUnder ? under2 : over2;
  if (!big || big.width !== LW * 2 || big.height !== LH * 2) {
    big = document.createElement("canvas");
    big.width = LW * 2; big.height = LH * 2;
    if (isUnder) { under2 = big; under2Seen = -2; } else { over2 = big; over2Seen = -2; }
  }
  const seen = isUnder ? underSeen : overSeen;
  if ((isUnder ? under2Seen : over2Seen) !== seen) {
    const x = big.getContext("2d");
    x.imageSmoothingEnabled = false;
    x.clearRect(0, 0, big.width, big.height);
    x.drawImage(layer.c, 0, 0, big.width, big.height);
    if (isUnder) under2Seen = seen; else over2Seen = seen;
  }
  ctx.drawImage(big, 0, 0, LW, LH);
}

// The page's own button back to the Scaped menu, drawn in the game's style in a free corner of the layout.
function drawMenuButton() {
  const [x, y, w, h] = GAMES[GAME].menu;
  ctx.globalAlpha = 0.88;
  ctx.fillStyle = menuDown ? "#4a3f30" : "#2b251c";
  ctx.fillRect(x, y, w, h);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = "#6b5e4a";
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
  ctx.fillStyle = "#ffcf3f";
  ctx.font = "bold 14px Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("\u2039 MENU", x + w / 2, y + h / 2 + 1);
}
function inMenuButton(p) {
  const [x, y, w, h] = GAMES[GAME].menu;
  return p[0] >= x - 4 && p[1] >= y - 4 && p[0] < x + w + 4 && p[1] < y + h + 4;
}
requestAnimationFrame(draw);

function gameShown() {
  loadingBox.style.display = "none";
  document.body.classList.add("ingame");
  resize();
}

// ---- touch -----------------------------------------------------------------------------------------------

let Main = null, chain = Promise.resolve(), activePointer = null, menuDown = false;

function toLayout(e) {
  const r = view.getBoundingClientRect();
  let x = (e.clientX - r.left) * fit.dpr, y = (e.clientY - r.top) * fit.dpr;
  if (fit.rot) { const t = x; x = y; y = view.width - t; }   // undo the quarter turn
  return [Math.round((x - fit.ox) / fit.s), Math.round((y - fit.oy) / fit.s)];
}
function send(action, e) {
  if (!Main) return;
  const [x, y] = toLayout(e);
  chain = chain.then(() => Main.touch(action, x, y)).catch(() => {});
}
view.addEventListener("pointerdown", (e) => {
  Sound.unlock();
  e.preventDefault();
  if (activePointer !== null) return;
  activePointer = e.pointerId;
  view.setPointerCapture(e.pointerId);
  if (inGame && inMenuButton(toLayout(e))) { menuDown = true; dirty = true; return; }
  send(0, e);
});
view.addEventListener("pointermove", (e) => { if (e.pointerId === activePointer && !menuDown) send(1, e); e.preventDefault(); });
const up = (e) => {
  if (e.pointerId !== activePointer) return;
  activePointer = null;
  e.preventDefault();
  if (menuDown) {
    menuDown = false; dirty = true;
    if (e.type === "pointerup" && inMenuButton(toLayout(e))) backToMenu();
    return;
  }
  send(2, e);
};
view.addEventListener("pointerup", up);
view.addEventListener("pointercancel", up);
view.addEventListener("contextmenu", (e) => e.preventDefault());
document.addEventListener("gesturestart", (e) => e.preventDefault());   // no pinch-zoom on iPhone

// ---- leaving the page: save and freeze, like the phone app in the background ------------------------------

function setPaused(p) {
  if (Main) chain = chain.then(() => Main.pause(p)).catch(() => {});
  Sound.setResumed(!p);
}
document.addEventListener("visibilitychange", () => setPaused(document.hidden));
window.addEventListener("pagehide", () => setPaused(true));
window.addEventListener("pageshow", () => { if (!document.hidden) setPaused(false); });

let leaving = false;
function backToMenu() {
  if (leaving) return;
  leaving = true;
  Sound.setResumed(false);
  // save first (the world saves as it pauses), but never keep the player waiting more than a few seconds
  const until = Date.now() + 4000;
  const go = () => Nav.menu();
  const check = async () => {
    let done = true;
    try { done = await Main.worldPaused(); } catch (e) {}
    if (done || Date.now() > until) go(); else setTimeout(check, 100);
  };
  if (!Main) return go();
  chain = chain.then(() => Main.pause(true)).catch(() => {});
  chain.then(() => setTimeout(check, 100));
  setTimeout(go, 6000);   // whatever happens, leave
}
document.getElementById("back").addEventListener("click", backToMenu);

// ---- sound: the game's own effects (made by rs.Audio, saved as WAV at build time) and its songs ----------

const Sound = (() => {
  const NAMES = ["hit", "hurt", "miss", "loot", "level", "teleport", "click"];
  // iPhone and iPad only let a page make sound after a touch: the first touch starts the sound system, and the one
  // music player made then is reused for every song (a new player started later, without a touch, stays silent).
  const SILENT = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=";
  let ac = null, fx = [], gain = null, songs = [], next = 0, music = null, current = false, playing = false, resumed = true;
  Res.text("music/list.json").then((t) => { songs = JSON.parse(t).sort(() => Math.random() - 0.5); }).catch(() => {});
  function unlock() {
    if (!music) {
      music = new Audio();
      music.preload = "auto";
      music.volume = 0.5;
      music.onended = () => { current = false; setTimeout(startNext, 1200); };
      music.onerror = () => { current = false; setTimeout(startNext, 800); };
      music.src = SILENT;
      music.play().catch(() => {});
    } else if (playing && music.paused) music.play().catch(() => {});
    if (ac) { if (ac.state !== "running") ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ac = new AC();
    gain = ac.createGain();
    gain.gain.value = 0.85;
    gain.connect(ac.destination);
    NAMES.forEach((n, i) => Res.bytes("sfx/" + n + ".wav").then((b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
      .then((b) => new Promise((ok, bad) => ac.decodeAudioData(b, ok, bad))).then((buf) => { fx[i] = buf; }).catch(() => {}));
    setTimeout(update, 300);
  }
  function sfx(id) {
    if (!ac || !fx[id] || soundMode === 2 || !resumed) return;
    const src = ac.createBufferSource();
    src.buffer = fx[id];
    src.connect(gain);
    src.start();
  }
  function update() {
    const want = resumed && inGame && soundMode === 0 && songs.length > 0 && music !== null;
    if (want && !playing) {
      playing = true;
      if (current) music.play().catch(() => {}); else startNext();
    } else if (!want && playing) {
      playing = false;
      if (music) { music.pause(); if (soundMode !== 0) current = false; }
    }
  }
  let songUrl = null;
  async function startNext() {
    if (!playing || songs.length === 0 || !music) return;
    if (next >= songs.length) { songs.sort(() => Math.random() - 0.5); next = 0; }
    const u = await Res.url("music/" + songs[next++], "audio/mp4");
    if (songUrl && songUrl.startsWith("blob:")) URL.revokeObjectURL(songUrl);   // the one-file build's last song
    songUrl = u;
    music.src = u;
    current = true;
    if (playing) music.play().catch(() => {});
  }
  setInterval(update, 1000);
  return {
    unlock, sfx, update,
    setResumed: (r) => { resumed = r; update(); if (ac) (r ? ac.resume() : ac.suspend()).catch(() => {}); },
  };
})();

// ---- start -----------------------------------------------------------------------------------------------

// The saves keep the name they were started with (older versions saved under the name in the settings, so that one
// is kept); the name you choose in the settings, which you can change any time, is the one the games show.
function cleanName(n) { return (n || "").replace(/[^A-Za-z0-9 ]/g, "").replace(/\s+/g, " ").trim().slice(0, 12); }
function saveName() {
  let s = "";
  try { s = localStorage.getItem("scaped.saveName") || ""; } catch (e) {}
  if (!s) {
    try { s = cleanName(localStorage.getItem("scaped.name")) || "Dabn"; localStorage.setItem("scaped.saveName", s); } catch (e) { s = "Dabn"; }
  }
  return s;
}
function playerName() {
  let n = "";
  try { n = localStorage.getItem("scaped.name") || ""; } catch (e) {}
  return cleanName(n) || "Dabn";
}

(async () => {
  try {
    statusEl.textContent = "Starting Java...";
    await cheerpjInit({
      version: 8,
      status: "none",
      natives: { Java_web_Main_present, Java_web_Main_status, Java_web_Main_sfx, Java_web_Main_soundMode, Java_web_Main_fetchPack, Java_web_Main_shared,
        Java_web_Main_goldSlot, Java_web_Main_goldAuto, Java_web_Main_slotShared },
    });
    statusEl.textContent = "Loading " + GAMES[GAME].name + "...";
    let version = "1";
    try { version = JSON.parse(await Res.text("version.json")).version; } catch (e) {}
    // The game's Java code is fetched here and handed to CheerpJ in memory (its /str/ folder), so any plain web
    // host works: CheerpJ would otherwise need the host to answer partial (Range) requests for the jar files.
    const jars = { [GAME + ".jar"]: "games/" + GAME + "/game.jar", "mina.jar": "lib/mina.jar", "slf4j.jar": "lib/slf4j.jar", "slf4j-nop.jar": "lib/slf4j-nop.jar" };
    for (const [name, url] of Object.entries(jars)) cheerpOSAddStringFile("/str/" + name, await Res.bytes(url, version));
    const lib = await cheerpjRunLibrary(Object.keys(jars).map((n) => "/str/" + n).join(":"));
    const M = await lib.web.Main;
    LW = await M.layoutWidth();
    LH = await M.layoutHeight();
    under = offscreen(LW, LH);
    over = offscreen(LW, LH);
    under2 = over2 = null;
    resize();
    Main = M;
    await Main.start("/files/" + GAME + "/", GAMES[GAME].pack || "games/" + GAME + "/files.zip", version, saveName(), playerName());
    if (document.hidden) setPaused(true);
  } catch (e) {
    console.error(e);
    statusEl.textContent = "Could not start: " + e;
    loadingBox.classList.add("failed");
  }
})();
