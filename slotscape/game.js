/*
 * Slotscape: the screen. A five-reel slot machine of RuneScape gear and runes, the fourth game in Scaped.
 * engine.js holds the rules; this file draws, animates, plays sounds and keeps the coins in step with Autoscape.
 *
 * Coins: Slotscape has none of its own. It bets the coins in Autoscape's Coin Bag (see server/friends/SlotGold.java):
 *   auto_gold.txt  (Autoscape writes)  gold=G applied=A
 *   slot_gold.txt  (Slotscape writes)  net=N   everything won here minus everything bet here
 * so the coins here are G + N - A, and Autoscape takes in N - A whenever it runs.
 */
(function () {
  "use strict";
  const E = window.SlotEngine;
  const ONE_FILE = document.querySelector('meta[name="scaped-single"]') !== null && typeof Res !== "undefined";
  const W = 540, H = 1170;
  const CELL = 96, PITCH = 100, REEL_X = 22;
  const FRAME_Y = 168, WIN_H = 384;
  const COLORS = { yellow: "#ffff00", orange: "#ff981f", white: "#ffffff", green: "#0dc10d", lime: "#7cff6b", red: "#ff3030",
    cyan: "#00ffff", grey: "#9f9789", gold: "#ffcf3f", dark: "#1e1a14", stone: "#3e3529", brown: "#5a4a32", teal: "#5fd6c8", purple: "#d987ff" };
  const TIER_NAMES = ["Common", "Uncommon", "Rare", "Epic", "Legendary", "Mythic", "Relic", "Primordial", "Dabn's"];
  const TIER_COL = ["#bfbfbf", "#4fd14f", "#4f8fff", "#b14fff", "#ffa020", "#ff4f8f", "#ff3030", "#00e5ff", "#ffd700"];

  // ---- platform: the phone app (ScapedBridge) or the browser (localStorage) ----------------------------------------
  const P = (function () {
    const B = window.ScapedBridge;
    if (B) {
      return {
        web: false,
        read: n => { try { const t = B.read(n); return t === null || t === undefined ? null : String(t); } catch (e) { return null; } },
        write: (n, t) => { try { return !!B.write(n, t); } catch (e) { return false; } },
        share: (trophies, capes) => { try { B.share(trophies, capes); } catch (e) {} },
        menu: () => { try { B.menu(); } catch (e) {} },
      };
    }
    const KEY = { "scaped_shared.txt": "scaped.shared", "auto_gold.txt": "scaped.gold.auto", "slot_gold.txt": "scaped.gold.slot",
      "slotscape_save.json": "scaped.slot" };
    const ls = {
      get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
      set: (k, v) => { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    };
    return {
      web: true,
      read: n => KEY[n] ? ls.get(KEY[n]) : null,
      write: (n, t) => KEY[n] ? ls.set(KEY[n], t) : false,
      // the browser games take these in when they start (web/Main.java): Slotscape's trophies and the Gambler cape
      share: (trophies, capes) => ls.set("scaped.slot.shared", trophies + (capes ? "capes=" + capes + "\n" : "")),
      menu: () => { location.href = ONE_FILE ? Res.self() : "../index.html"; },
    };
  })();

  // ---- loading --------------------------------------------------------------------------------------------------------
  // The one-file Scaped.html carries these files inside itself (res.js reads them); otherwise they sit beside the page.
  const statusEl = document.getElementById("slotstatus");
  async function url(p) {
    if (!ONE_FILE) return p;
    const mime = p.endsWith(".png") ? "image/png" : p.endsWith(".webp") ? "image/webp" : p.endsWith(".json") ? "application/json" : p.endsWith(".wav") ? "audio/wav" : "application/octet-stream";
    return Res.url("slotscape/" + p, mime);
  }
  async function img(src) { const u = await url(src); return new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error(src)); i.src = u; }); }
  async function json(src) { const r = await fetch(await url(src)); if (!r.ok) throw new Error(src); return r.json(); }
  const A = {};

  // ---- canvas -----------------------------------------------------------------------------------------------------------
  const cv = document.getElementById("slotview");
  const screenG = cv.getContext("2d");
  let g = screenG;           // what the drawing below draws on: the screen, or the box (see frame())
  const box = document.createElement("canvas"), boxG = box.getContext("2d");
  let scale = 1, offX = 0, offY = 0, dpr = 1;
  function resize() {
    dpr = Math.min(3, window.devicePixelRatio || 1);
    const vw = window.innerWidth, vh = window.innerHeight;
    scale = Math.min(vw / W, vh / H);
    offX = (vw - W * scale) / 2;
    offY = (vh - H * scale) / 2;
    cv.style.width = vw + "px";
    cv.style.height = vh + "px";
    cv.width = Math.round(vw * dpr);
    cv.height = Math.round(vh * dpr);
  }
  window.addEventListener("resize", resize);

  // ---- text: the games' own bitmap fonts -------------------------------------------------------------------------------
  const tinted = {};
  function fontSheet(font, color) {
    const k = font + color;
    if (tinted[k]) return tinted[k];
    const src = A.font[font];
    const c = document.createElement("canvas");
    c.width = src.width; c.height = src.height;
    const x = c.getContext("2d");
    x.drawImage(src, 0, 0);
    x.globalCompositeOperation = "source-in";
    x.fillStyle = color;
    x.fillRect(0, 0, c.width, c.height);
    tinted[k] = c;
    return c;
  }
  function textWidth(s, font, sc) {
    const f = A.fonts[font || "regular"];
    let w = 0;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i) - 32; w += c >= 0 && c < f.w.length ? f.w[c] : f.w[0]; }
    return w * (sc || 1);
  }
  /** y is the baseline. o: {font, color, align ("left" | "center" | "right"), scale, shadow} */
  function text(s, x, y, o) {
    o = o || {};
    s = String(s);
    const font = o.font || "regular", sc = o.scale || 1, f = A.fonts[font];
    const w = textWidth(s, font, sc);
    if (o.align === "center") x -= w / 2; else if (o.align === "right") x -= w;
    const draw = (sheet, dx, dy) => {
      let cx = x + dx;
      for (let i = 0; i < s.length; i++) {
        let c = s.charCodeAt(i) - 32;
        if (c < 0 || c >= f.w.length) c = 0;
        const gw = f.w[c];
        if (gw > 0 && c > 0) g.drawImage(sheet, f.x[c], 0, gw, f.h, cx, y + dy - f.base * sc, gw * sc, f.h * sc);
        cx += gw * sc;
      }
    };
    if (o.shadow !== false) draw(fontSheet(font, "#000000"), sc, sc);
    draw(fontSheet(font, o.color || COLORS.yellow), 0, 0);
    return w;
  }
  /** Word-wraps s into lines no wider than w. */
  function wrap(s, w, font, sc) {
    const out = [];
    for (const para of String(s).split("\n")) {
      let line = "";
      for (const word of para.split(" ")) {
        const t = line ? line + " " + word : word;
        if (textWidth(t, font, sc) > w && line) { out.push(line); line = word; } else line = t;
      }
      out.push(line);
    }
    return out;
  }
  function fmt(n) { return Math.round(n).toLocaleString("en-US"); }
  /** RuneScape's coin colours: yellow, then white thousands, then green millions. */
  function stack(n) {
    if (n >= 10000000) return { s: Math.floor(n / 1000000) + "M", c: COLORS.green };
    if (n >= 100000) return { s: Math.floor(n / 1000) + "K", c: COLORS.white };
    return { s: fmt(n), c: COLORS.yellow };
  }
  function short(n) {
    if (n >= 1000000) return (n % 1000000 ? (n / 1000000).toFixed(n >= 10000000 ? 0 : 1) : n / 1000000) + "M";
    if (n >= 1000) return (n % 1000 ? (n / 1000).toFixed(1) : n / 1000) + "K";
    return String(n);
  }

  // ---- pictures ----------------------------------------------------------------------------------------------------------
  function sym(key, x, y, size) {
    const keys = A.art.symbols.keys, i = keys.indexOf(key);
    if (i < 0) return;
    g.imageSmoothingEnabled = false;
    g.drawImage(A.symbols, i * 32, 0, 32, 32, x, y, size, size);
  }
  function symIndex(s, x, y, size) { sym(E.SYM[s].key, x, y, size); }
  function gearIcon(setIdx, piece, x, y, size, dim) {
    g.imageSmoothingEnabled = false;
    if (dim) g.globalAlpha = 0.22;
    g.drawImage(A.gear, piece * 32, setIdx * 32, 32, 32, x, y, size, size);
    g.globalAlpha = 1;
  }
  function petFrame(i, frame, x, y, size, flip) {
    const T = A.art.pets.size, F = A.art.pets.frames;
    const col = (i % 2) * F + (frame % F), row = Math.floor(i / 2);
    g.imageSmoothingEnabled = true;
    if (flip) {
      g.save(); g.translate(x + size, y); g.scale(-1, 1);
      g.drawImage(A.pets, col * T, row * T, T, T, 0, 0, size, size);
      g.restore();
    } else g.drawImage(A.pets, col * T, row * T, T, T, x, y, size, size);
  }

  // ---- the interface's stone look ------------------------------------------------------------------------------------------
  function fill(x, y, w, h, c) { g.fillStyle = c; g.fillRect(x, y, w, h); }
  function stone(x, y, w, h, c) {
    fill(x, y, w, h, "#000");
    fill(x + 1, y + 1, w - 2, h - 2, "#5c5244");
    fill(x + 3, y + 3, w - 4, h - 4, "#231f19");
    fill(x + 3, y + 3, w - 6, h - 6, c || COLORS.stone);
  }
  function inset(x, y, w, h, c) {
    fill(x, y, w, h, "#16130e");
    fill(x + 2, y + 2, w - 2, h - 2, "#4a4236");
    fill(x + 2, y + 2, w - 4, h - 4, c || "#2b2620");
  }
  function round(x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  // ---- taps -------------------------------------------------------------------------------------------------------------------
  let buttons = [];          // rebuilt every frame: {x, y, w, h, fn, layer}
  let layer = 0;             // what draws on top takes the taps
  function button(x, y, w, h, fn, opt) { buttons.push({ x, y, w, h, fn, layer, opt }); }
  /** A stone button with words; on: lit. */
  function btn(x, y, w, h, label, fn, o) {
    o = o || {};
    const down = pressed && pressed.x >= x && pressed.x < x + w && pressed.y >= y && pressed.y < y + h && pressed.layer === layer;
    stone(x, y, w, h, o.off ? "#2c2720" : down ? "#2c261d" : o.on ? "#5a4a2a" : o.color || COLORS.stone);
    text(label, x + w / 2, y + h / 2 + (o.font === "bold" ? 6 : 5) + (down ? 1 : 0),
      { align: "center", font: o.font || "bold", color: o.off ? COLORS.grey : o.textColor || (o.on ? COLORS.white : COLORS.orange), scale: o.scale || 1 });
    if (fn && !o.off) button(x, y, w, h, fn);
  }
  let pressed = null, swipe = null;
  function toLogical(e) { return { x: (e.clientX - offX) / scale, y: (e.clientY - offY) / scale }; }
  cv.addEventListener("pointerdown", e => {
    Sound.unlock();
    const p = toLogical(e);
    pressed = { x: p.x, y: p.y, x0: p.x, y0: p.y, t: performance.now(), layer: topLayer() };
    swipe = null;
    if (!overlay && p.y >= FRAME_Y && p.y < FRAME_Y + WIN_H + 24) swipe = { x0: p.x, y0: p.y };
    try { cv.setPointerCapture(e.pointerId); } catch (err) {}
  });
  cv.addEventListener("pointermove", e => {
    if (!pressed) return;
    const p = toLogical(e);
    pressed.x = p.x; pressed.y = p.y;
    if (swipe) swipe.dx = p.x - swipe.x0;
    if (overlay && overlay.scroll !== undefined) {
      if (pressed.lastY !== undefined) overlay.scroll = Math.max(0, Math.min(overlay.maxScroll || 0, overlay.scroll - (p.y - pressed.lastY)));
      pressed.lastY = p.y;
      if (Math.abs(p.y - pressed.y0) > 12) pressed.moved = true;
    }
  });
  cv.addEventListener("pointerup", e => {
    if (!pressed) return;
    const p = toLogical(e);
    const pr = pressed;
    pressed = null;
    if (swipe && Math.abs(p.x - swipe.x0) > 60 && Math.abs(p.x - swipe.x0) > Math.abs(p.y - swipe.y0) * 1.5) {
      changeMode(p.x < swipe.x0 ? 1 : -1);
      swipe = null;
      return;
    }
    if (swipe && state.spinning && Math.abs(p.x - swipe.x0) < 20) { swipe = null; slam(); return; }
    swipe = null;
    if (pr.moved) return;
    const top = topLayer();
    for (let i = buttons.length - 1; i >= 0; i--) {
      const b = buttons[i];
      if (b.layer !== top) continue;
      if (p.x >= b.x && p.x < b.x + b.w && p.y >= b.y && p.y < b.y + b.h) { Sound.click(); b.fn(p); return; }
    }
    if (overlay && overlay.closable !== false && top === 1) {
      const b = overlay.box;
      if (!b || p.x < b[0] || p.x > b[0] + b[2] || p.y < b[1] || p.y > b[1] + b[3]) { Sound.click(); closeOverlay(); }
    }
  });
  cv.addEventListener("pointercancel", () => { pressed = null; swipe = null; });
  function topLayer() { return banner ? 2 : overlay ? 1 : 0; }

  // ---- sound ---------------------------------------------------------------------------------------------------------------------
  const Sound = (function () {
    let ac = null, out = null;
    const buf = {};
    const NAMES = ["click", "hit", "level", "loot", "miss", "teleport"];
    function unlock() {
      if (ac) { if (ac.state !== "running") ac.resume().catch(() => {}); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ac = new AC();
      out = ac.createGain();
      out.gain.value = 0.7;
      out.connect(ac.destination);
      for (const n of NAMES) url("sfx/" + n + ".wav").then(u => fetch(u)).then(r => r.arrayBuffer()).then(b => new Promise((ok, bad) => ac.decodeAudioData(b, ok, bad)))
        .then(d => { buf[n] = d; }).catch(() => {});
    }
    const on = () => ac && save && save.sound !== false && !hidden;
    function play(n, vol) {
      if (!on() || !buf[n]) return;
      const s = ac.createBufferSource(), v = ac.createGain();
      s.buffer = buf[n]; v.gain.value = vol === undefined ? 1 : vol;
      s.connect(v); v.connect(out); s.start();
    }
    function tone(freq, dur, type, vol, when) {
      if (!on()) return;
      const t = ac.currentTime + (when || 0);
      const o = ac.createOscillator(), v = ac.createGain();
      o.type = type || "square"; o.frequency.value = freq;
      v.gain.setValueAtTime(0.0001, t);
      v.gain.exponentialRampToValueAtTime(vol || 0.08, t + 0.01);
      v.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(v); v.connect(out); o.start(t); o.stop(t + dur + 0.02);
    }
    function thunk(i) {   // a reel stopping
      if (!on()) return;
      const t = ac.currentTime, n = ac.createBufferSource(), len = Math.floor(ac.sampleRate * 0.07);
      const b = ac.createBuffer(1, len, ac.sampleRate), d = b.getChannelData(0);
      for (let k = 0; k < len; k++) d[k] = (Math.random() * 2 - 1) * Math.pow(1 - k / len, 3);
      n.buffer = b;
      const f = ac.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 900 + i * 120;
      const v = ac.createGain(); v.gain.value = 0.5;
      n.connect(f); f.connect(v); v.connect(out); n.start(t);
      tone(110 + i * 14, 0.08, "triangle", 0.12);
    }
    const NOTES = [523, 587, 659, 784, 880, 1047, 1175, 1319];
    return {
      unlock, play, thunk,
      click: () => play("click", 0.6),
      blip: k => tone(NOTES[k % NOTES.length] * (k >= NOTES.length ? 2 : 1), 0.07, "square", 0.04),
      win: size => { for (let k = 0; k < 3 + size; k++) tone(NOTES[(k * 2) % NOTES.length], 0.16, "square", 0.05, k * 0.08); },
      fanfare: () => { [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, k) => tone(f, 0.22, "square", 0.06, k * 0.12)); },
      tick: () => tone(1400, 0.03, "square", 0.025),
    };
  })();

  // ---- state ---------------------------------------------------------------------------------------------------------------------
  let save = null, game = null, pets = [], shared = {};
  const gold = { gold: 0, applied: 0, seen: false, net: 0 };
  let hidden = false;

  function parseKV(t) {
    const m = {};
    if (t) for (const line of t.split("\n")) { const i = line.indexOf("="); if (i > 0) m[line.slice(0, i).trim()] = line.slice(i + 1).trim(); }
    return m;
  }
  function readShared() {
    shared = parseKV(P.read("scaped_shared.txt"));
    if (P.web) Object.assign(shared, parseKV(localStorage.getItem("scaped.slot.shared") || ""), { pets: shared.pets, capes: mergeCsv(shared.capes, parseKV(localStorage.getItem("scaped.slot.shared") || "").capes) });
    return shared;
  }
  function mergeCsv(a, b) { const s = new Set(); for (const v of [a, b]) for (const x of (v || "").split(",")) if (x.trim()) s.add(x.trim()); return [...s].join(","); }
  function ids(key) { const s = new Set(); for (const x of (shared[key] || "").split(",")) if (x.trim()) s.add(parseInt(x, 10)); return s; }

  /** Familiars: every pet found in Autoscape, Oddscape or Petscape, and Zero (everyone has Zero). */
  function loadPets() {
    readShared();
    const owned = ids("pets"), lv = {};
    for (const x of (shared["pet.lv"] || "").split(",")) { const c = x.indexOf(":"); if (c > 0) lv[parseInt(x, 10)] = parseInt(x.slice(c + 1), 10); }
    const list = A.art.pets.list;
    let rarest = 2;
    list.forEach(p => { if (p.name !== "Zero" && owned.has(p.item)) rarest = Math.max(rarest, p.tier); });
    pets = [];
    list.forEach((p, i) => {
      if (p.name !== "Zero" && !owned.has(p.item)) return;
      // Zero grows with the rarest pet you have, as in Petscape
      const tier = p.name === "Zero" ? Math.min(7, rarest) : p.tier;
      pets.push({ item: p.item, name: p.name, tier, level: lv[p.item] || 1, index: i });
    });
    pets.sort((a, b) => b.tier - a.tier || b.level - a.level || a.name.localeCompare(b.name));
    const zero = pets.find(p => p.name === "Zero");
    if (zero) { pets.splice(pets.indexOf(zero), 1); pets.unshift(zero); }
    if (game) game.pets = pets;
  }
  function familiar() { return game ? game.familiar() : null; }

  function readGold() {
    const m = parseKV(P.read("auto_gold.txt"));
    gold.seen = m.gold !== undefined;
    gold.gold = parseInt(m.gold || "0", 10) || 0;
    gold.applied = parseInt(m.applied || "0", 10) || 0;
  }
  function balance() { return Math.max(0, gold.gold + gold.net - gold.applied); }
  /** Before the rules move any coins: the coins here are the Coin Bag's right now. */
  function goldIn() { readGold(); save.coins = balance(); return save.coins; }
  /** After: whatever moved is added to Slotscape's net, which Autoscape takes in. */
  function goldOut(before) {
    const d = save.coins - before;
    if (d !== 0) {
      gold.net += d;
      P.write("slot_gold.txt", "net=" + gold.net + "\n");
    }
  }

  function load() {
    let s = null;
    try { s = JSON.parse(P.read("slotscape_save.json") || "null"); } catch (e) { s = null; }
    const fresh = E.newSave();
    save = s && s.v ? Object.assign(fresh, s, { stats: Object.assign(fresh.stats, s.stats || {}) }) : fresh;
    const m = parseKV(P.read("slot_gold.txt"));
    gold.net = parseInt(m.net || "0", 10) || 0;
    readGold();
    save.coins = balance();
    game = new E.Game(save, [], rng);
    loadPets();
    if (!pets.some(p => p.item === save.familiar)) save.familiar = pets.length ? pets[0].item : 0;
    if (!game.canBet(save.bet)) save.bet = 0;
  }
  const rigged = [];
  function rng() {
    if (rigged.length) return rigged.shift();
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return a[0] / 4294967296;
  }
  let lastShare = 0, frozen = false;
  function persist(shareNow) {
    if (frozen) return;   // (tests only: the page is about to be reloaded with a save put in place)
    P.write("slotscape_save.json", JSON.stringify(save));
    if (shareNow || save.stats.spins - lastShare >= 25) { lastShare = save.stats.spins; share(); }
  }
  function share() {
    const st = save.stats, lv = game.level();
    let mask = 0;
    E.SETS.forEach((s, i) => { if (save.setsDone.indexOf(s.name) >= 0) mask |= 1 << i; });
    const t = {
      gambler: lv, xp: Math.floor(save.xp), spins: st.spins, best: st.best, bestx: st.bestX, sets: save.setsDone.length + "/" + E.SETS.length,
      setmask: mask, pieces: save.gear.length + "/" + E.SETS.length * 5, elite: st.elite, rdt: st.rdt, free: st.easy + st.hard + st.elite,
    };
    let txt = "";
    for (const k in t) txt += "slot." + k + "=" + t[k] + "\n";
    P.share(txt, lv >= 99 ? String(E.GAMBLER_CAPE) : "");
  }

  // ---- reels -----------------------------------------------------------------------------------------------------------------
  const reels = [];
  let modeSlide = 0;   // -1..1 while the reels slide to another way to pay
  function modeObj() { return game.mode(); }
  function winTop() { return FRAME_Y + 8 + (WIN_H - modeObj().rows * CELL) / 2; }
  function resetReels(stops) {
    const m = modeObj();
    reels.length = 0;
    for (let i = 0; i < 5; i++) {
      const n = m.strips[i].length;
      reels.push({ pos: stops ? stops[i] : Math.floor(Math.random() * n), state: "idle", speed: 0, land: null, bounce: 0 });
    }
  }
  function reelSym(i, k) { const s = modeObj().strips[i]; return s[((k % s.length) + s.length) % s.length]; }

  function startReels(turbo) {
    const now = performance.now();
    reels.forEach((r, i) => {
      r.state = "spin";
      r.speed = 0;
      r.t0 = now;
      r.stopAt = now + (turbo ? 260 + i * 70 : 620 + i * 190);
      r.target = null;
      r.land = null;
    });
  }
  function landReels(stops) { reels.forEach((r, i) => { r.target = stops[i]; }); }
  function slam() { const now = performance.now(); reels.forEach((r, i) => { if (r.state === "spin") r.stopAt = Math.min(r.stopAt, now + i * 40); }); }
  function stepReels(dt, now) {
    const m = modeObj();
    let all = true;
    reels.forEach((r, i) => {
      const n = m.strips[i].length;
      if (r.state === "spin") {
        all = false;
        r.speed = Math.min(24, r.speed + dt * 90);          // symbols a second
        r.pos -= r.speed * dt;
        if (r.target !== null && now >= r.stopAt) {
          // land: slow from here onto the stop, a little past it, and back
          let dist = ((r.pos - r.target) % n + n) % n;
          if (dist < 3) dist += n;
          r.land = { from: r.target + dist, t0: now, dur: state.turbo ? 220 : 380 };
          r.state = "land";
        }
      } else if (r.state === "land") {
        all = false;
        const t = Math.min(1, (now - r.land.t0) / r.land.dur);
        const c1 = 1.4, c3 = c1 + 1, e = 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);   // ease out, with a small overshoot
        r.pos = r.target + (r.land.from - r.target) * (1 - e);
        if (t >= 1) { r.pos = r.target; r.state = "idle"; Sound.thunk(i); onReelStop(i); }
      }
    });
    return all;
  }
  function drawReels(now) {
    const m = modeObj(), rows = m.rows, top = winTop();
    // the frame
    stone(REEL_X - 14, FRAME_Y - 6, 5 * PITCH - 4 + 28, WIN_H + 28, "#4a3f2f");
    g.save();
    const slide = modeSlide * 540;
    g.translate(slide, 0);
    for (let i = 0; i < 5; i++) {
      const x = REEL_X + i * PITCH;
      fill(x - 2, top - 2, CELL + 4, rows * CELL + 4, "#0d0b08");
      const grad = g.createLinearGradient(0, top, 0, top + rows * CELL);
      grad.addColorStop(0, "#1d1912"); grad.addColorStop(0.5, state.fs ? "#3a2d16" : "#2e271d"); grad.addColorStop(1, "#1d1912");
      g.fillStyle = grad;
      g.fillRect(x, top, CELL, rows * CELL);
    }
    g.beginPath();
    g.rect(REEL_X - 2, top, 5 * PITCH, rows * CELL);
    g.clip();
    for (let i = 0; i < 5; i++) {
      const r = reels[i], x = REEL_X + i * PITCH;
      if (!r) continue;
      const base = Math.floor(r.pos), frac = r.pos - base;
      const blur = r.state === "spin" && r.speed > 12;
      for (let k = -1; k <= rows; k++) {
        const s = reelSym(i, base + k);
        const y = top + (k - frac) * CELL;
        if (blur) {
          g.globalAlpha = 0.35; symIndex(s, x, y - 18, CELL);
          g.globalAlpha = 0.85; symIndex(s, x, y, CELL);
          g.globalAlpha = 1;
        } else {
          const hl = winCells && r.state === "idle" ? winCells.has(i + "," + (k)) : false;
          if (hl) {
            const pulse = 0.5 + 0.5 * Math.sin(now / 140);
            g.fillStyle = "rgba(255,207,63," + (0.18 + 0.22 * pulse) + ")";
            g.fillRect(x, y, CELL, CELL);
          }
          const dim = winCells && winCells.size > 0 && r.state === "idle" && pendingStop === 0 && !hl;
          if (dim) g.globalAlpha = 0.45;
          const pop = hl ? 1 + 0.06 * Math.sin(now / 140) : 1;
          symIndex(s, x + CELL * (1 - pop) / 2, y + CELL * (1 - pop) / 2, CELL * pop);
          g.globalAlpha = 1;
        }
      }
    }
    g.restore();
    g.save();
    g.translate(slide, 0);
    // reel dividers and the window's shine
    for (let i = 1; i < 5; i++) fill(REEL_X + i * PITCH - 3, top, 2, rows * CELL, "#0d0b08");
    const sh = g.createLinearGradient(0, top, 0, top + rows * CELL);
    sh.addColorStop(0, "rgba(0,0,0,0.55)"); sh.addColorStop(0.12, "rgba(0,0,0,0)"); sh.addColorStop(0.88, "rgba(0,0,0,0)"); sh.addColorStop(1, "rgba(0,0,0,0.55)");
    g.fillStyle = sh;
    g.fillRect(REEL_X, top, 5 * PITCH - 4, rows * CELL);
    drawFamiliarOnReels(now, top);
    drawWinLine(now, top);
    g.restore();
  }

  // ---- the spin -------------------------------------------------------------------------------------------------------------------
  const state = {
    spinning: false,     // reels moving or wins being counted
    turbo: false,
    auto: 0,             // autoplay spins left (Infinity: until stopped)
    fs: null,            // free spins on show: {name, left, total, mult, won}
    out: null,           // the last spin's result
    shownCoins: 0,
    winShown: 0, winTarget: 0, winT0: 0, winDur: 0,
    msg: "", msgCol: COLORS.yellow,
  };
  let winCells = null, winShowAll = true, winList = [], winIdx = 0, winT = 0;
  let fam = null;          // a familiar on the reels: {pet, reel, rows, from, t0}
  let pendingStop = 0;
  const toasts = [];
  let banner = null;       // {title, sub, color, t0, dur, coins}
  const particles = [];

  function canSpinNow() { return !state.spinning && !overlay && !banner && game && !save.bonus; }
  function needsMoreSpins() { return !!(save.walk || save.fs); }

  async function spin() {
    if (!canSpinNow()) { if (state.spinning) slam(); return; }
    const kind = save.walk ? "walk" : save.fs ? "free" : "paid";
    if (kind === "paid") {
      const before = goldIn();
      if (before < game.bet()) {
        state.auto = 0;
        if (!gold.seen && gold.net === 0) openInfo("No coins yet", "Slotscape bets the coins in your Autoscape Coin Bag. Start Autoscape once (your starting coins go in the Coin Bag), then come back.");
        else openInfo("Not enough coins", "You have " + fmt(before) + " coins in your Autoscape Coin Bag. Pick a smaller bet, or earn more coins in Autoscape.");
        return;
      }
    } else goldIn();
    const before = save.coins;
    const out = game.spin();
    if (!out) return;
    goldOut(before);
    state.out = out;
    state.spinning = true;
    winCells = null; winList = []; banner = null;
    state.shownCoins = before - out.paid;
    state.winShown = 0; state.winTarget = 0;
    state.msg = "";
    if (out.fs) state.fs = { name: out.fs.name, left: out.fs.left, total: out.fs.total, mult: out.fs.mult, won: out.fs.won };
    // a familiar walks on, or takes its next step
    if (out.familiar) {
      const pet = pets.find(p => p.item === out.familiar.item) || pets[0];
      fam = { pet, reel: out.familiar.reel, rows: out.familiar.rows, from: out.familiar.reel === 0 ? -1.4 : out.familiar.reel - 1, t0: performance.now() };
      if (out.familiar.step === 0) toast("pet", pet, pet.name + " jumps onto the reels!", COLORS.lime);
    } else if (fam && !out.walkDone) fam = null;
    startReels(state.turbo);
    pendingStop = 5;
    setTimeout(() => landReels(out.stops), 40);
    persist(false);
  }

  function onReelStop(i) {
    pendingStop--;
    // tease: clue scrolls and caskets landing
    const out = state.out;
    if (!out) return;
    const col = out.grid[i];
    if (col.indexOf(E.S.CLUE) >= 0) Sound.blip(i * 2 + 3);
    if (pendingStop === 0) afterStop();
  }

  async function afterStop() {
    const out = state.out;
    // wins
    winList = out.wins.slice();
    winCells = new Set();
    for (const w of winList) for (const c of w.cells) winCells.add(c[0] + "," + c[1]);
    winShowAll = true; winIdx = -1; winT = performance.now();
    if (out.win > 0) {
      const x = out.win / out.bet;
      state.winTarget = out.win;
      state.winT0 = performance.now();
      state.winDur = state.turbo ? Math.min(900, 300 + x * 40) : Math.min(3200, 500 + x * 90);
      if (x >= 15) await bigWin(out.win, x);
      else Sound.win(x >= 5 ? 3 : x >= 1 ? 1 : 0);
      await wait(state.turbo ? 250 : 650);
    } else {
      winCells = null;
      await wait(state.turbo ? 60 : 200);
    }
    // what came with it
    if (out.level) levelUp(out.level);
    for (const gr of out.gear) gearToast(gr);
    if (out.retrigger) { toast("clue", null, "+" + out.retrigger + " free spins!", COLORS.yellow); Sound.play("teleport", 0.6); }
    if (out.newFs) {
      Sound.play("teleport");
      state.fs = { name: out.newFs.name, left: out.newFs.spins, total: out.newFs.spins, mult: out.newFs.mult, won: 0 };
      await showBanner(out.newFs.name + "!", out.newFs.spins + " free spins" + (out.newFs.mult > 1 ? ", every win x" + out.newFs.mult : ""), COLORS.yellow, state.turbo ? 1200 : 2200);
    }
    if (out.bonus) await casketBonus();
    if (out.walkDone) { fam = null; }
    if (out.fsDone) {
      const won = out.fsDone.won;
      state.fs = null;
      await showBanner(out.fsDone.name + " complete", "Free spins won " + fmt(won) + " coins", COLORS.lime, state.turbo ? 1400 : 2400);
    }
    if (game.level() >= 99 && !save.capeShown) {
      save.capeShown = true;
      share();
      openGamblerCape();
    }
    state.spinning = false;
    persist(!!(out.newFs || out.bonus || out.level || out.sets.length));
    continueSpins();
  }

  /** A familiar's walk and free spins go on by themselves; so does autoplay. Waits while a page is open. */
  async function continueSpins() {
    if (!game || state.spinning || overlay || banner) return;
    if (needsMoreSpins()) {
      await wait(state.turbo ? 150 : 450);
      if (canSpinNow() && needsMoreSpins()) spin();
      return;
    }
    if (state.auto > 0) {
      await wait(state.turbo ? 120 : 380);
      if (canSpinNow() && state.auto > 0) { state.auto--; spin(); }
    }
  }

  function wait(ms) { return new Promise(ok => setTimeout(ok, ms)); }

  async function bigWin(win, x) {
    const name = x >= 100 ? "MASSIVE WIN" : x >= 40 ? "HUGE WIN" : "BIG WIN";
    Sound.fanfare();
    for (let k = 0; k < Math.min(140, 30 + x); k++) particles.push({ x: Math.random() * W, y: -Math.random() * 400, vy: 220 + Math.random() * 380, vx: (Math.random() - 0.5) * 60, r: Math.random() * 6.28, vr: (Math.random() - 0.5) * 8 });
    await showBanner(name, fmt(win) + " coins", x >= 100 ? COLORS.cyan : x >= 40 ? COLORS.orange : COLORS.yellow, state.turbo ? 1500 : Math.min(4200, 2200 + x * 12), true);
  }

  function showBanner(title, sub, color, dur, count) {
    return new Promise(ok => { banner = { title, sub, color, t0: performance.now(), dur, ok, count }; });
  }
  function endBanner() { if (banner) { const ok = banner.ok; banner = null; ok(); } }

  function toast(kind, what, line, color) { toasts.push({ kind, what, line, color, t0: 0 }); }
  function gearToast(gr) {
    const setIdx = E.SETS.findIndex(s => s.name === gr.set);
    if (gr.isNew) {
      toast("gear", [setIdx, gr.piece], gr.name + "! New for your " + gr.set + " set", COLORS.lime);
      Sound.play("loot", 0.8);
    } else toast("gear", [setIdx, gr.piece], gr.name + ": sold for " + fmt(gr.sold), COLORS.grey);
    if (gr.setDone) {
      toast("gear", [setIdx, 1], gr.set + " set complete! +" + fmt(gr.setDone.reward) + " coins", COLORS.yellow);
      setTimeout(() => Sound.fanfare(), 300);
    }
  }
  function levelUp(lv) {
    Sound.play("level");
    toast("level", lv, "Gambler level " + lv + "!" + (unlockAt(lv) ? " New bet: " + short(unlockAt(lv)) : ""), COLORS.yellow);
  }
  function unlockAt(lv) { const i = E.BET_LEVEL.indexOf(lv); return i >= 0 ? E.BETS[i] : 0; }

  // ---- ways to pay --------------------------------------------------------------------------------------------------------------
  function changeMode(dir) {
    if (state.spinning || save.fs || save.walk || save.bonus || overlay) return;
    const i = E.MODES.findIndex(m => m.id === save.mode);
    const next = E.MODES[(i + dir + E.MODES.length) % E.MODES.length];
    game.setMode(next.id);
    modeSlide = dir;
    resetReels(null);
    winCells = null; winList = [];
    Sound.play("click", 0.6);
    persist(false);
  }

  // ---- the familiar ------------------------------------------------------------------------------------------------------------------
  function drawFamiliarOnReels(now, top) {
    if (!fam || !state.out) return;
    const t = Math.min(1, (now - fam.t0) / (state.turbo ? 300 : 700));
    const reelPos = fam.from + (fam.reel - fam.from) * (1 - Math.pow(1 - t, 2));
    const x = REEL_X + reelPos * PITCH;
    const y0 = top + fam.rows[0] * CELL, hgt = fam.rows.length * CELL;
    const arrived = t >= 1;
    if (arrived) {
      // its cells are wild: gold frames
      for (const y of fam.rows) {
        const cy = top + y * CELL;
        g.fillStyle = "rgba(124,255,107,0.16)";
        g.fillRect(x, cy, CELL, CELL);
        g.strokeStyle = "#7cff6b"; g.lineWidth = 3;
        g.strokeRect(x + 2, cy + 2, CELL - 4, CELL - 4);
      }
    }
    const size = Math.min(hgt, CELL * (fam.rows.length >= 2 ? 1.3 : 1));
    const frame = Math.floor(now / (arrived ? 140 : 70));
    petFrame(fam.pet.index, arrived ? frame : frame, x + (CELL - size) / 2, y0 + (hgt - size) / 2, size, false);
    if (arrived) {
      for (const y of fam.rows) text("WILD", x + CELL / 2, top + y * CELL + CELL - 6, { align: "center", font: "bold", color: COLORS.lime });
    }
  }
  // the familiar wanders the ledge under the reels while you play
  const ledge = { x: 60, dir: 1, frame: 0, pause: 0 };
  function drawLedge(now, dt) {
    const y = 580;
    stone(8, y - 4, W - 16, 78, "#3a3124");
    fill(14, y + 58, W - 28, 6, "#2a231a");
    const f = familiar();
    if (!f) return;
    if (!fam) {
      if (ledge.pause > 0) ledge.pause -= dt;
      else {
        ledge.x += ledge.dir * dt * 46;
        if (ledge.x > W - 120) { ledge.dir = -1; ledge.pause = 1.2; }
        if (ledge.x < 24) { ledge.dir = 1; ledge.pause = 1.2; }
        if (Math.random() < dt * 0.08) ledge.pause = 1 + Math.random() * 1.5;
      }
      const walking = ledge.pause <= 0;
      petFrame(f.index, walking ? Math.floor(now / 110) : 0, ledge.x, y - 8, 72, ledge.dir < 0);
    }
    const tier = E.familiarCells(f.tier, modeObj().rows);
    const sizeTxt = tier >= modeObj().rows ? "whole reel" : tier === 2 ? "2 spots" : "1 spot";
    text(f.name, W - 18, y + 22, { align: "right", font: "bold", color: TIER_COL[f.tier] });
    text("Lv " + f.level + " - wild on " + sizeTxt, W - 18, y + 42, { align: "right", font: "small", color: COLORS.grey });
    button(8, y - 4, W - 16, 78, () => openFamiliars());
  }

  // ---- wins on show -----------------------------------------------------------------------------------------------------------
  const LINE_COLS = ["#ff3030", "#ffcf3f", "#4fd14f", "#4f8fff", "#ff4f8f", "#00e5ff", "#ffa020", "#d987ff", "#ffffff", "#7cff6b"];
  function drawWinLine(now, top) {
    if (!winCells || !winList.length || state.spinning && pendingStop > 0) return;
    if (now - winT > (winIdx < 0 ? 1100 : 1000)) {
      winT = now;
      winIdx = (winIdx + 1) % winList.length;
      winShowAll = false;
      const w = winList[winIdx];
      winCells = new Set(w.cells.map(c => c[0] + "," + c[1]));
    }
    if (winIdx < 0) return;
    const w = winList[winIdx];
    if (!w) return;
    const col = LINE_COLS[(w.line || winIdx) % LINE_COLS.length];
    if (w.kind === "line") {
      const line = modeObj().lines[w.line];
      g.strokeStyle = "#000"; g.lineWidth = 7; g.lineJoin = "round";
      const path = () => {
        g.beginPath();
        g.moveTo(REEL_X - 10, top + line[0] * CELL + CELL / 2);
        for (let r = 0; r < 5; r++) g.lineTo(REEL_X + r * PITCH + CELL / 2, top + line[r] * CELL + CELL / 2);
        g.lineTo(REEL_X + 4 * PITCH + CELL + 10, top + line[4] * CELL + CELL / 2);
      };
      path(); g.stroke();
      g.strokeStyle = col; g.lineWidth = 3.5; path(); g.stroke();
    }
    for (const c of w.cells) {
      g.strokeStyle = col; g.lineWidth = 3;
      g.strokeRect(REEL_X + c[0] * PITCH + 3, top + c[1] * CELL + 3, CELL - 6, CELL - 6);
    }
    // the amount, on the last cell of the win
    const last = w.cells[w.cells.length - 1];
    const lx = REEL_X + (w.kind === "clue" ? 2 : last[0]) * PITCH + CELL / 2, ly = top + (w.kind === "clue" ? -0.15 : last[1]) * CELL + CELL / 2 + 6;
    const label = fmt(w.pay) + (w.ways > 1 ? " (" + w.ways + " ways)" : "");
    const tw = textWidth(label, "bold") + 14;
    g.fillStyle = "rgba(0,0,0,0.75)"; round(lx - tw / 2, ly - 17, tw, 24, 6); g.fill();
    text(label, lx, ly, { align: "center", font: "bold", color: COLORS.yellow });
  }

  // ---- the casket bonus -----------------------------------------------------------------------------------------------------------
  let bonusView = null;   // {opened: {i: result}, done, total}
  function casketBonus() {
    return new Promise(ok => {
      bonusView = { res: {}, done: false, total: save.bonus ? save.bonus.won : 0, ok, t0: performance.now(), last: null, box: save.bonus };
      if (save.bonus) for (const i of save.bonus.opened) bonusView.res[i] = { t: "opened", t0: 0 };
      overlay = { kind: "bonus", closable: false };
      Sound.play("teleport");
      if (state.auto > 0) autoPick();
    });
  }
  function autoPick() {
    if (!bonusView || bonusView.done) return;
    setTimeout(() => {
      if (!bonusView || bonusView.done || !save.bonus) return;
      const closed = [];
      for (let i = 0; i < 12; i++) if (!bonusView.res[i]) closed.push(i);
      pickCasket(closed[Math.floor(Math.random() * closed.length)]);
      autoPick();
    }, 700);
  }
  function pickCasket(i) {
    if (!bonusView || bonusView.done || bonusView.res[i]) return;
    const before = goldIn();
    const r = game.pick(i);
    if (!r) return;
    goldOut(before);
    r.t0 = performance.now();
    bonusView.res[i] = r;
    bonusView.last = r;
    if (r.t === "empty") Sound.play("miss");
    else if (r.t === "rdt") { Sound.fanfare(); }
    else if (r.t === "gear") { gearToast(r.gear); }
    else Sound.play("loot", 0.7);
    if (r.level) levelUp(r.level);
    bonusView.total += r.pay + (r.gear && r.gear.setDone ? r.gear.setDone.reward : 0);
    if (r.done) {
      bonusView.done = true;
      bonusView.total = r.won;
      persist(true);
      setTimeout(() => {
        // show what was in the others
        if (save.bonus === null && bonusView) bonusView.reveal = true;
      }, 500);
      if (state.auto > 0) setTimeout(() => finishBonus(), 2600);
    } else persist(false);
  }
  function finishBonus() {
    if (!bonusView || !bonusView.done) return;
    const ok = bonusView.ok;
    bonusView = null;
    overlay = null;
    ok();
  }
  function drawBonus(now) {
    const b = bonusView;
    g.fillStyle = "rgba(10,8,6,0.86)"; g.fillRect(0, 0, W, H);
    stone(14, 150, W - 28, 780, "#3a3124");
    text("Drop Table", W / 2, 205, { align: "center", font: "quill", color: COLORS.orange, scale: 1.3 });
    text(b.done ? "The casket is empty. Bonus over!" : "Open caskets until you find the empty one.", W / 2, 236, { align: "center", font: "regular", color: COLORS.white });
    const cw = 118, ch = 132, x0 = (W - 4 * cw) / 2, y0 = 262;
    const items = save.bonus ? save.bonus.items : null;
    for (let i = 0; i < 12; i++) {
      const x = x0 + (i % 4) * cw, y = y0 + Math.floor(i / 4) * ch;
      const r = b.res[i];
      inset(x + 4, y + 4, cw - 8, ch - 8, r ? "#2a3320" : "#2b2620");
      if (!r) {
        if (b.done && b.box) {
          // what the others held
          const it = b.box.items[i], cx = x + cw / 2;
          g.globalAlpha = 0.5;
          if (it.t === "coins") { sym(it.x >= 10 ? "coins" : "coins5", cx - 30, y + 22, 60); text(fmt(Math.round(it.x * b.box.bet * E.CASKET_K[b.box.mode] * b.box.mult * (1 + game.setBonus()))), cx, y + ch - 16, { align: "center", font: "small", color: COLORS.grey }); }
          else if (it.t === "rdt") { sym("shield", cx - 30, y + 22, 60); text("Rare drop", cx, y + ch - 16, { align: "center", font: "small", color: COLORS.grey }); }
          else if (it.t === "gear") { gearIcon(5, 1, cx - 30, y + 22, 60); text("Gear", cx, y + ch - 16, { align: "center", font: "small", color: COLORS.grey }); }
          else text("Empty", cx, y + 70, { align: "center", font: "small", color: COLORS.red });
          g.globalAlpha = 1;
          continue;
        }
        const wob = Math.sin(now / 300 + i) * 2;
        sym("casket", x + 15, y + 14 + wob, 88);
        button(x, y, cw, ch, () => pickCasket(i));
        continue;
      }
      const t = Math.min(1, (now - r.t0) / 300), s = 0.6 + 0.4 * t;
      const cx = x + cw / 2, cy = y + 56;
      if (r.t === "coins") { sym(r.x >= 10 ? "coins" : "coins5", cx - 40 * s, cy - 40 * s, 80 * s); text(fmt(r.pay), cx, y + ch - 16, { align: "center", font: "bold", color: COLORS.yellow }); }
      else if (r.t === "rdt") { sym(r.rdt.key, cx - 40 * s, cy - 40 * s, 80 * s); text(fmt(r.pay), cx, y + ch - 16, { align: "center", font: "bold", color: COLORS.cyan }); }
      else if (r.t === "gear") {
        const si = E.SETS.findIndex(st => st.name === r.gear.set);
        gearIcon(si, r.gear.piece, cx - 36 * s, cy - 36 * s, 72 * s);
        text(r.gear.isNew ? "New!" : fmt(r.gear.sold), cx, y + ch - 16, { align: "center", font: "bold", color: r.gear.isNew ? COLORS.lime : COLORS.grey });
      } else if (r.t === "opened") text("Opened", cx, cy + 6, { align: "center", font: "small", color: COLORS.grey });
      else text("Empty", cx, cy + 6, { align: "center", font: "bold", color: COLORS.red });
    }
    const last = b.last;
    let line = "";
    if (last && last.t === "rdt") line = "Rare drop table: " + last.rdt.name + "!";
    else if (last && last.t === "gear") line = last.gear.name + (last.gear.isNew ? ": new for your collection" : ": sold for " + fmt(last.gear.sold));
    else if (last && last.t === "coins") line = fmt(last.pay) + " coins";
    else if (last && last.t === "empty") line = "Nothing interesting happens.";
    if (line) text(line, W / 2, 680, { align: "center", font: "bold", color: COLORS.white });
    text("Found so far: " + fmt(b.total) + " coins", W / 2, 712, { align: "center", font: "bold", color: COLORS.yellow, scale: 1.3 });
    if (b.done) btn(W / 2 - 110, 760, 220, 58, "COLLECT", finishBonus, { scale: 1.3 });
    else text("Every pick is free. Rare Drop Table prizes: up to 200 times your bet.", W / 2, 790, { align: "center", font: "small", color: COLORS.grey });
  }

  // ---- overlays -------------------------------------------------------------------------------------------------------------------------
  let overlay = null;
  function closeOverlay() { const o = overlay; overlay = null; if (o && o.onClose) o.onClose(); setTimeout(continueSpins, 200); }
  function openInfo(title, body, then) { overlay = { kind: "info", title, body, closable: true, onClose: then }; }
  function openWarning() { overlay = { kind: "warning", closable: false }; }
  function openPays() { overlay = { kind: "pays", closable: true, scroll: 0, maxScroll: 0 }; }
  function openFamiliars() { if (!state.spinning) { loadPets(); overlay = { kind: "familiars", closable: true, scroll: 0, maxScroll: 0 }; } }
  function openSets() { overlay = { kind: "sets", closable: true, scroll: 0, maxScroll: 0 }; }
  function openGambler() { overlay = { kind: "gambler", closable: true, scroll: 0, maxScroll: 0 }; }
  function openGamblerCape() { overlay = { kind: "cape", closable: true }; Sound.fanfare(); }
  function openAuto() { overlay = { kind: "auto", closable: true }; }

  function panel(title, sub) {
    g.fillStyle = "rgba(10,8,6,0.82)"; g.fillRect(0, 0, W, H);
    stone(12, 70, W - 24, H - 140, "#3a3124");
    overlay.box = [12, 70, W - 24, H - 140];
    text(title, W / 2, 118, { align: "center", font: "quill", color: COLORS.orange, scale: 1.2 });
    if (sub) text(sub, W / 2, 146, { align: "center", font: "small", color: COLORS.grey });
    btn(W - 70, 82, 46, 40, "X", closeOverlay);
  }
  /** A scrolling list area: returns [y offset, top, bottom] and clips. */
  function scrollArea(top, bottom, contentH) {
    overlay.maxScroll = Math.max(0, contentH - (bottom - top));
    overlay.scroll = Math.min(overlay.scroll || 0, overlay.maxScroll);
    g.save();
    g.beginPath(); g.rect(20, top, W - 40, bottom - top); g.clip();
    return top - overlay.scroll;
  }

  function drawOverlay(now) {
    layer = 1;
    const o = overlay;
    if (o.kind === "bonus") { drawBonus(now); return; }
    if (o.kind === "info") {
      g.fillStyle = "rgba(10,8,6,0.8)"; g.fillRect(0, 0, W, H);
      const lines = wrap(o.body, W - 110, "regular");
      const h = 150 + lines.length * 24;
      stone(30, 400 - h / 2, W - 60, h, "#3a3124");
      o.box = [30, 400 - h / 2, W - 60, h];
      text(o.title, W / 2, 400 - h / 2 + 46, { align: "center", font: "quill", color: COLORS.orange });
      lines.forEach((l, i) => text(l, W / 2, 400 - h / 2 + 84 + i * 24, { align: "center", font: "regular", color: COLORS.white }));
      btn(W / 2 - 70, 400 + h / 2 - 64, 140, 48, "OK", closeOverlay);
      return;
    }
    if (o.kind === "warning") {
      g.fillStyle = "rgba(10,8,6,0.9)"; g.fillRect(0, 0, W, H);
      stone(24, 190, W - 48, 560, "#3a3124");
      sym("coins", W / 2 - 48, 214, 96);
      text("Shared gold", W / 2, 352, { align: "center", font: "quill", color: COLORS.orange, scale: 1.3 });
      const body = "Slotscape bets the coins in your Autoscape Coin Bag. There are no separate coins here.\n\n" +
        "Coins you win in Slotscape go into Autoscape. Coins you lose in Slotscape are gone from Autoscape too.\n\n" +
        "And the other way round: coins you spend in Autoscape can't be bet here.";
      wrap(body, W - 100, "regular").forEach((l, i) => text(l, W / 2, 394 + i * 24, { align: "center", font: "regular", color: l ? COLORS.white : COLORS.white }));
      text("Your Coin Bag right now: " + fmt(balance()) + " coins", W / 2, 620, { align: "center", font: "bold", color: COLORS.yellow });
      btn(W / 2 - 130, 660, 260, 64, "I UNDERSTAND", () => { save.warned = true; persist(false); overlay = null; if (save.bonus) casketBonus(); }, { scale: 1.2 });
      return;
    }
    if (o.kind === "auto") {
      g.fillStyle = "rgba(10,8,6,0.8)"; g.fillRect(0, 0, W, H);
      stone(60, 380, W - 120, 380, "#3a3124");
      o.box = [60, 380, W - 120, 380];
      text("Autoplay", W / 2, 428, { align: "center", font: "quill", color: COLORS.orange });
      text("Spins at your bet of " + fmt(game.bet()) + " coins each.", W / 2, 456, { align: "center", font: "small", color: COLORS.grey });
      [10, 25, 50, 100, 250, 500].forEach((n, i) => {
        btn(90 + (i % 3) * 124, 480 + Math.floor(i / 3) * 70, 112, 58, String(n), () => { overlay = null; state.auto = n; continueSpins(); }, { scale: 1.2 });
      });
      text("Stops when you run out of coins. Bonus caskets open by themselves.", W / 2, 640, { align: "center", font: "small", color: COLORS.grey });
      btn(W / 2 - 80, 670, 160, 52, "CANCEL", closeOverlay);
      return;
    }
    if (o.kind === "cape") {
      g.fillStyle = "rgba(10,8,6,0.88)"; g.fillRect(0, 0, W, H);
      stone(24, 200, W - 48, 620, "#3a3124");
      o.box = [24, 200, W - 48, 620];
      text("99 Gambler!", W / 2, 258, { align: "center", font: "quill", color: COLORS.yellow, scale: 1.5 });
      sym("gcape", 70, 300, 128); sym("gcapet", 206, 300, 128); sym("ghood", 342, 300, 128);
      text("Cape", 134, 446, { align: "center", font: "small", color: COLORS.white });
      text("Trimmed cape", 270, 446, { align: "center", font: "small", color: COLORS.white });
      text("Hood", 406, 446, { align: "center", font: "small", color: COLORS.white });
      const body = "You have mastered Gambler. Your Gambler cape and hood are waiting in your Autoscape bank. " +
        "With another 99 (any skill in Autoscape, or Taming in Petscape) the cape comes trimmed. Wear it in Oddscape too: +12% luck.";
      wrap(body, W - 100, "regular").forEach((l, i) => text(l, W / 2, 490 + i * 24, { align: "center", font: "regular", color: COLORS.white }));
      btn(W / 2 - 80, 730, 160, 56, "GREAT", closeOverlay, { scale: 1.2 });
      return;
    }
    if (o.kind === "pays") return drawPays();
    if (o.kind === "familiars") return drawFamiliars(now);
    if (o.kind === "sets") return drawSets();
    if (o.kind === "gambler") return drawGambler();
  }

  function drawPays() {
    const m = modeObj(), bet = game.bet(), unit = bet / m.per, k = E.K[m.id] * (1 + game.setBonus());
    panel("Paytable", m.name + " at " + fmt(bet) + " coins a spin");
    let y = scrollArea(160, H - 90, 1720);
    const row = (s, label) => {
      inset(28, y, W - 56, 64, "#2b2620");
      symIndex(s, 36, y + 2, 60);
      text(label || E.SYM[s].name, 108, y + 24, { font: "bold", color: COLORS.orange });
      if (E.PAY[s]) {
        const pays = [3, 4, 5].map(n => fmt(Math.max(1, Math.round(E.PAY[s][n] * unit * k))));
        text("3: " + pays[0] + "   4: " + pays[1] + "   5: " + pays[2], 108, y + 48, { font: "regular", color: COLORS.yellow });
      }
      y += 70;
    };
    text(m.ways ? "Pays left to right, anywhere on each reel: 243 ways." : "Pays left to right on " + m.lines.length + " lines.", W / 2, y + 20, { align: "center", font: "regular", color: COLORS.white });
    y += 36;
    row(E.S.WILD, "Red partyhat - WILD");
    text("Stands in for every symbol but clues and caskets (reels 2 to 5).", 40, y + 4, { font: "small", color: COLORS.grey }); y += 18;
    for (let s = E.S.DPLATE; s <= E.S.AIR; s++) row(s);
    // clue scrolls
    inset(28, y, W - 56, 128, "#2b2620");
    symIndex(E.S.CLUE, 36, y + 6, 60);
    text("Clue scroll - pays anywhere", 108, y + 24, { font: "bold", color: COLORS.orange });
    text("3: " + fmt(2 * bet) + "   4: " + fmt(10 * bet) + "   5: " + fmt(50 * bet), 108, y + 48, { font: "regular", color: COLORS.yellow });
    text("3 = Easy clue: 8 free spins", 108, y + 72, { font: "small", color: COLORS.white });
    text("4 = Hard clue: 10 free spins, wins x2", 108, y + 92, { font: "small", color: COLORS.white });
    text("5 = Elite clue: 15 free spins, wins x3   (3 more: +5 spins)", 108, y + 112, { font: "small", color: COLORS.white });
    y += 136;
    inset(28, y, W - 56, 106, "#2b2620");
    symIndex(E.S.CASKET, 36, y + 6, 60);
    text("Casket - reels 1, 3 and 5", 108, y + 24, { font: "bold", color: COLORS.orange });
    wrap("All three open the Drop Table: pick caskets for coins, gear pieces and the Rare Drop Table (up to 200x your bet) until you find the empty one.", W - 150, "small")
      .forEach((l, i) => text(l, 108, y + 46 + i * 18, { font: "small", color: COLORS.white }));
    y += 114;
    inset(28, y, W - 56, 106, "#2b2620");
    const f = familiar();
    if (f) petFrame(f.index, 0, 32, y + 4, 64);
    text("Familiars", 108, y + 24, { font: "bold", color: COLORS.orange });
    wrap("Your familiar can jump onto reel 1 as a wild, then walk across the reels one free respin at a time. Rarer pets cover more of the reel; Petscape levels bring them out more often.", W - 150, "small")
      .forEach((l, i) => text(l, 108, y + 46 + i * 18, { font: "small", color: COLORS.white }));
    y += 114;
    if (!m.ways) {
      text("The " + m.lines.length + " lines", W / 2, y + 22, { align: "center", font: "bold", color: COLORS.orange });
      y += 34;
      const cols = 5, bw = 92, bh = m.rows * 12 + 24;
      m.lines.forEach((line, i) => {
        const x = 30 + (i % cols) * (bw + 4), yy = y + Math.floor(i / cols) * (bh + 6);
        inset(x, yy, bw, bh, "#2b2620");
        text(String(i + 1), x + 6, yy + 15, { font: "small", color: COLORS.grey });
        for (let r = 0; r < 5; r++) for (let rr = 0; rr < m.rows; rr++)
          fill(x + 18 + r * 14, yy + 20 + rr * 12, 11, 9, line[r] === rr ? LINE_COLS[i % LINE_COLS.length] : "#4a4236");
      });
      y += Math.ceil(m.lines.length / cols) * (bh + 6) + 10;
    }
    text("Return to player: about " + Math.round(E.TARGET * 100) + "% before familiars (about 3-5% more) and gear sets (up to 3% more).", W / 2, y + 16, { align: "center", font: "small", color: COLORS.grey });
    y += 30;
    g.restore();
    overlay.maxScroll = Math.max(0, y + overlay.scroll - (H - 90));
  }

  function drawFamiliars(now) {
    panel("Familiars", "Pets from Autoscape, Oddscape and Petscape. Tap one to bring it.");
    const n = pets.length, cols = 2, cw = (W - 56) / cols, ch = 132;
    let y = scrollArea(160, H - 90, Math.ceil(n / cols) * ch + 70);
    const m = modeObj();
    pets.forEach((p, i) => {
      const x = 28 + (i % cols) * cw, yy = y + Math.floor(i / cols) * ch;
      const sel = p.item === save.familiar;
      inset(x + 2, yy + 2, cw - 4, ch - 6, sel ? "#3b4a26" : "#2b2620");
      petFrame(p.index, sel ? Math.floor(now / 110) : 0, x + 6, yy + 18, 92);
      text(p.name, x + 104, yy + 28, { font: "bold", color: TIER_COL[p.tier] });
      text(TIER_NAMES[p.tier], x + 104, yy + 48, { font: "small", color: COLORS.grey });
      text("Petscape Lv " + p.level, x + 104, yy + 68, { font: "small", color: COLORS.white });
      const cells = E.familiarCells(p.tier, m.rows);
      text(cells >= m.rows ? "Whole reel wild" : cells + (cells > 1 ? " spots" : " spot") + " wild", x + 104, yy + 88, { font: "small", color: COLORS.lime });
      text("1 in " + fmt(Math.round(1 / E.familiarChance(m.id, p.tier, p.level))) + " spins", x + 104, yy + 108, { font: "small", color: COLORS.yellow });
      if (sel) text("WITH YOU", x + cw - 12, yy + 22, { align: "right", font: "small", color: COLORS.lime });
      if (yy + ch > 160 && yy < H - 90) button(x, Math.max(160, yy), cw, Math.min(yy + ch, H - 90) - Math.max(160, yy), () => { save.familiar = p.item; persist(false); closeOverlay(); });
    });
    const yy = y + Math.ceil(n / cols) * ch + 20;
    wrap("Zero is always with you and grows with the rarest pet you have. Find more pets in the other games; level them in Petscape.", W - 80, "small")
      .forEach((l, i) => text(l, W / 2, yy + i * 18, { align: "center", font: "small", color: COLORS.grey }));
    g.restore();
  }

  function drawSets() {
    const bonus = game.setBonus();
    panel("Gear sets", save.setsDone.length + " of 8 sets - wins +" + (bonus * 100).toFixed(2) + "%");
    let y = scrollArea(160, H - 90, 8 * 112 + 90);
    E.SETS.forEach((s, si) => {
      const have = s.ids.filter(id => save.gear.indexOf(id) >= 0).length, done = save.setsDone.indexOf(s.name) >= 0;
      inset(28, y, W - 56, 104, done ? "#3b4a26" : "#2b2620");
      text(s.name, 40, y + 24, { font: "bold", color: done ? COLORS.lime : COLORS.orange });
      text(have + "/5", 160, y + 24, { font: "bold", color: COLORS.white });
      text("+" + (s.bonus * 100).toFixed(2) + "% wins" + (done ? "" : ", " + E.SET_REWARD[si] + "x bet when done"), W - 40, y + 24, { align: "right", font: "small", color: done ? COLORS.lime : COLORS.grey });
      s.ids.forEach((id, k) => gearIcon(si, k, 40 + k * 94, y + 34, 64, save.gear.indexOf(id) < 0));
      y += 112;
    });
    wrap("Gear drops on any spin now and then, always on a win of 20 times your bet or more, and in the Drop Table. A piece you have already is sold for coins.", W - 80, "small")
      .forEach((l, i) => text(l, W / 2, y + 14 + i * 18, { align: "center", font: "small", color: COLORS.grey }));
    g.restore();
  }

  function drawGambler() {
    const lv = game.level(), xp = Math.floor(save.xp), next = lv < 99 ? E.XP_TABLE[lv + 1] : 0, cur = E.XP_TABLE[lv];
    panel("Gambler", "A skill of its own: every spin trains it.");
    let y = scrollArea(160, H - 90, 1300);
    inset(28, y, W - 56, 120, "#2b2620");
    sym("coins", 40, y + 14, 92);
    text(String(lv), 196, y + 66, { align: "center", font: "quill", color: COLORS.yellow, scale: 2 });
    text("/ 99", 236, y + 66, { font: "bold", color: COLORS.grey });
    text(fmt(xp) + " xp", W - 44, y + 36, { align: "right", font: "bold", color: COLORS.white });
    text(lv < 99 ? fmt(next - xp) + " to level " + (lv + 1) : "Mastered!", W - 44, y + 58, { align: "right", font: "small", color: COLORS.grey });
    const pct = lv < 99 ? (xp - cur) / (next - cur) : 1;
    fill(140, y + 86, W - 184, 16, "#101010");
    fill(142, y + 88, (W - 188) * pct, 12, lv < 99 ? COLORS.green : COLORS.gold);
    y += 132;
    text("Experience", 40, y + 20, { font: "bold", color: COLORS.orange });
    const xpl = ["Each spin: " + E.spinXp(game.bet()) + " xp at your bet (more for bigger bets)", "Familiar walks on: " + E.XP_FOR.walk,
      "Easy / Hard / Elite clue: " + E.XP_FOR.easy + " / " + E.XP_FOR.hard + " / " + E.XP_FOR.elite, "Drop Table: " + E.XP_FOR.bonus + ", Rare Drop Table: " + E.XP_FOR.rdt,
      "New gear piece: " + E.XP_FOR.piece + ", finished set: " + E.XP_FOR.set];
    xpl.forEach((l, i) => text(l, 40, y + 44 + i * 20, { font: "small", color: COLORS.white }));
    y += 154;
    text("Bets open with your level", 40, y + 20, { font: "bold", color: COLORS.orange });
    y += 32;
    E.BETS.forEach((b, i) => {
      const x = 40 + (i % 4) * 118, yy = y + Math.floor(i / 4) * 30;
      const ok = lv >= E.BET_LEVEL[i];
      text(short(b), x, yy + 16, { font: "bold", color: ok ? COLORS.lime : COLORS.grey });
      text("Lv " + E.BET_LEVEL[i], x + 58, yy + 16, { font: "small", color: ok ? COLORS.white : COLORS.grey });
    });
    y += Math.ceil(E.BETS.length / 4) * 30 + 16;
    text("The Gambler cape", 40, y + 20, { font: "bold", color: COLORS.orange });
    y += 30;
    g.globalAlpha = lv >= 99 ? 1 : 0.45;
    sym("gcape", 50, y, 96); sym("gcapet", 186, y, 96); sym("ghood", 322, y, 96);
    g.globalAlpha = 1;
    text("Cape", 98, y + 112, { align: "center", font: "small", color: COLORS.white });
    text("Trimmed (another 99)", 234, y + 112, { align: "center", font: "small", color: COLORS.white });
    text("Hood", 370, y + 112, { align: "center", font: "small", color: COLORS.white });
    y += 124;
    wrap(lv >= 99 ? "Yours: they're in your Autoscape bank. Wear the cape in Oddscape for +12% luck." :
      "At 99 Gambler the cape and hood go to your Autoscape bank, and to Oddscape (+12% luck). With another 99 the cape is trimmed.", W - 80, "small")
      .forEach((l, i) => text(l, 40, y + 12 + i * 18, { font: "small", color: COLORS.grey }));
    y += 56;
    text("Records", 40, y + 20, { font: "bold", color: COLORS.orange });
    const st = save.stats;
    const rec = [["Spins", fmt(st.spins)], ["Coins bet", fmt(st.bet)], ["Coins won", fmt(st.won)], ["Biggest win", fmt(st.best) + " (" + st.bestX + "x)"],
      ["Clues (easy/hard/elite)", st.easy + " / " + st.hard + " / " + st.elite], ["Drop Tables", fmt(st.bonus)], ["Rare Drop Table", fmt(st.rdt)],
      ["Familiar walks", fmt(st.familiars)], ["Gear pieces", save.gear.length + " / 40"]];
    rec.forEach((r, i) => {
      text(r[0], 40, y + 46 + i * 22, { font: "small", color: COLORS.white });
      text(r[1], W - 44, y + 46 + i * 22, { align: "right", font: "small", color: COLORS.yellow });
    });
    g.restore();
  }

  // ---- the main screen --------------------------------------------------------------------------------------------------------------
  function drawMain(now, dt) {
    layer = 0;
    // background
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#2a231a"); bg.addColorStop(1, "#15120d");
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    // header
    stone(0, 0, W, 64, "#3a3124");
    btn(8, 10, 92, 44, "MENU", () => { persist(true); P.menu(); });
    text("Slotscape", W / 2, 44, { align: "center", font: "quill", color: COLORS.orange, scale: 1.25 });
    btn(W - 100, 10, 92, 44, "PAYS", openPays);
    // coins and Gambler
    let pending = 0;
    if (state.out && state.spinning) pending = pendingStop > 0 ? state.out.win : Math.max(0, state.winTarget - state.winShown);
    const coins = Math.max(0, balance() - pending);
    inset(8, 70, 300, 44, "#1d1912");
    sym("coins", 12, 72, 40);
    const st = stack(coins);
    text(fmt(coins), 58, 100, { font: "bold", color: st.c, scale: 1.25 });
    const lv = game.level();
    inset(316, 70, W - 324, 44, "#1d1912");
    sym("coins5", 320, 74, 36);
    text("Gambler " + lv, 360, 92, { font: "bold", color: COLORS.yellow });
    const next = lv < 99 ? E.XP_TABLE[lv + 1] : 1, cur = E.XP_TABLE[lv], pct = lv < 99 ? (save.xp - cur) / (next - cur) : 1;
    fill(360, 98, W - 380, 8, "#101010");
    fill(361, 99, (W - 382) * Math.max(0, Math.min(1, pct)), 6, lv < 99 ? COLORS.green : COLORS.gold);
    button(316, 70, W - 324, 44, openGambler);
    // ways to pay: swipe the reels, or the arrows
    const m = modeObj();
    const busy = state.spinning || save.fs || save.walk;
    btn(8, 120, 60, 42, "<", () => changeMode(-1), { off: !!busy });
    btn(W - 68, 120, 60, 42, ">", () => changeMode(1), { off: !!busy });
    text(m.name, W / 2, 150, { align: "center", font: "bold", color: COLORS.yellow, scale: 1.5 });
    E.MODES.forEach((mm, i) => {
      g.fillStyle = mm.id === m.id ? COLORS.yellow : "#5a5040";
      g.beginPath(); g.arc(W / 2 - 20 + i * 20, 160, 4, 0, 6.3); g.fill();
    });
    modeSlide *= Math.pow(0.0001, dt);
    if (Math.abs(modeSlide) < 0.002) modeSlide = 0;
    drawReels(now);
    if (!busy && !state.spinning && now < hintUntil) text("Swipe the reels to change how they pay", W / 2, FRAME_Y + WIN_H + 14, { align: "center", font: "small", color: COLORS.grey });
    drawLedge(now, dt);
    // win / free spins line
    stone(8, 660, W - 16, 56, "#2e271d");
    if (state.winTarget > 0) {
      const t = Math.min(1, (now - state.winT0) / Math.max(1, state.winDur));
      const shown = Math.round(state.winTarget * (1 - Math.pow(1 - t, 2)));
      if (shown !== state.winShown && Math.floor(shown / Math.max(1, state.winTarget / 12)) !== Math.floor(state.winShown / Math.max(1, state.winTarget / 12))) Sound.tick();
      state.winShown = shown;
      text("WIN " + fmt(shown), W / 2, 700, { align: "center", font: "bold", color: COLORS.yellow, scale: 1.6 });
    } else if (state.fs) {
      text(state.fs.name + ": " + Math.max(0, state.fs.left) + " of " + state.fs.total + " free spins" + (state.fs.mult > 1 ? "  x" + state.fs.mult : ""), W / 2, 696, { align: "center", font: "bold", color: COLORS.yellow, scale: 1.2 });
    } else if (save.walk) {
      text("Familiar respin: " + (4 - save.walk.reel) + " more", W / 2, 696, { align: "center", font: "bold", color: COLORS.lime, scale: 1.2 });
    } else {
      text(state.out && state.out.win === 0 && state.out.kind === "paid" ? "No win this time" : "Good luck!", W / 2, 696, { align: "center", font: "bold", color: COLORS.grey, scale: 1.1 });
    }
    // bet
    const bi = save.bet;
    btn(8, 724, 70, 56, "-", () => { let i = bi - 1; while (i >= 0 && !game.canBet(i)) i--; if (i >= 0) { game.setBet(i); persist(false); } }, { off: !!busy || bi === 0, scale: 1.6 });
    inset(84, 724, W - 168, 56, "#1d1912");
    text("BET " + fmt(game.bet()), W / 2, 758, { align: "center", font: "bold", color: COLORS.yellow, scale: 1.3 });
    const nextBet = bi + 1 < E.BETS.length ? bi + 1 : -1;
    const lockedNext = nextBet >= 0 && !game.canBet(nextBet);
    btn(W - 78, 724, 70, 56, "+", () => {
      if (lockedNext) { toast("level", E.BET_LEVEL[nextBet], short(E.BETS[nextBet]) + " bets open at Gambler " + E.BET_LEVEL[nextBet], COLORS.orange); return; }
      if (nextBet >= 0) { game.setBet(nextBet); persist(false); }
    }, { off: !!busy || nextBet < 0, scale: 1.6 });
    if (lockedNext && !busy) text("next bet at Gambler " + E.BET_LEVEL[nextBet], W / 2, 776, { align: "center", font: "small", color: COLORS.grey });
    // spin, auto, turbo
    const cx = W / 2, cy = 860, R = 70;
    const spinOk = canSpinNow() && !save.fs && !save.walk;
    const glow = 0.5 + 0.5 * Math.sin(now / 400);
    g.fillStyle = "#000"; g.beginPath(); g.arc(cx, cy, R + 4, 0, 6.3); g.fill();
    const rg = g.createRadialGradient(cx - 20, cy - 24, 10, cx, cy, R);
    rg.addColorStop(0, state.spinning ? "#7a5a20" : "#ffe27a"); rg.addColorStop(1, state.spinning ? "#3a2a10" : "#b0700f");
    g.fillStyle = rg; g.beginPath(); g.arc(cx, cy, R, 0, 6.3); g.fill();
    g.strokeStyle = "rgba(255,240,170," + (spinOk ? 0.4 + 0.4 * glow : 0.2) + ")"; g.lineWidth = 4;
    g.beginPath(); g.arc(cx, cy, R - 6, 0, 6.3); g.stroke();
    text(state.spinning ? "STOP" : state.auto > 0 ? "AUTO" : "SPIN", cx, cy + 12, { align: "center", font: "bold", color: state.spinning ? "#6a5a40" : "#3a2008", scale: 1.9, shadow: false });
    if (state.auto > 0 || state.spinning && state.autoOn) text((state.auto + (state.spinning ? 1 : 0)) + " left", cx, cy + 38, { align: "center", font: "small", color: "#3a2008", shadow: false });
    button(cx - R, cy - R, 2 * R, 2 * R, () => { if (state.auto > 0) { state.auto = 0; return; } if (state.spinning) slam(); else spin(); });
    btn(16, 826, 140, 68, state.auto > 0 ? "STOP AUTO" : "AUTO", () => { if (state.auto > 0) state.auto = 0; else openAuto(); }, { on: state.auto > 0, off: !spinOk && state.auto <= 0 });
    btn(W - 156, 826, 140, 68, "TURBO", () => { state.turbo = !state.turbo; save.turbo = state.turbo; persist(false); }, { on: state.turbo });
    // tabs
    const tabs = [["FAMILIAR", openFamiliars], ["SETS", openSets], ["GAMBLER", openGambler], [save.sound === false ? "SOUND OFF" : "SOUND", () => { save.sound = save.sound === false; persist(false); }]];
    tabs.forEach((t, i) => btn(8 + i * 131, 952, 127, 52, t[0], t[1], { on: t[0] === "SOUND" }));
    // gear sets at a glance
    inset(8, 1014, W - 16, 96, "#1d1912");
    E.SETS.forEach((s, si) => {
      const have = s.ids.filter(id => save.gear.indexOf(id) >= 0).length, done = save.setsDone.indexOf(s.name) >= 0;
      const x = 16 + si * 65;
      gearIcon(si, 1, x + 8, 1020, 48, have === 0);
      text(have + "/5", x + 32, 1084, { align: "center", font: "small", color: done ? COLORS.lime : have ? COLORS.white : COLORS.grey });
      if (done) text("*", x + 52, 1034, { font: "bold", color: COLORS.yellow });
    });
    button(8, 1014, W - 16, 96, openSets);
    text("Gold is shared with Autoscape: wins and losses here are in your Coin Bag there.", W / 2, 1136, { align: "center", font: "small", color: COLORS.orange });
    if (P.web === false && !gold.seen) text("Start Autoscape once to bring your coins here.", W / 2, 1156, { align: "center", font: "small", color: COLORS.grey });
  }
  let hintUntil = 0;

  function drawToasts(now) {
    if (!toasts.length) return;
    const t = toasts[0];
    if (!t.t0) t.t0 = now;
    const age = now - t.t0, dur = 2400;
    if (age > dur) { toasts.shift(); return; }
    const a = Math.min(1, age / 200, (dur - age) / 300);
    g.globalAlpha = a;
    const tw = Math.min(W - 40, textWidth(t.line, "bold") + 80);
    const x = (W - tw) / 2, y = 122 - (1 - Math.min(1, age / 200)) * 20;
    stone(x, y, tw, 54, "#2e271d");
    if (t.kind === "gear") gearIcon(t.what[0], t.what[1], x + 8, y + 7, 40);
    else if (t.kind === "pet") petFrame(t.what.index, Math.floor(now / 110), x + 4, y + 3, 48);
    else if (t.kind === "clue") sym("clue", x + 10, y + 9, 36);
    else sym("coins5", x + 10, y + 9, 36);
    text(t.line, x + 56, y + 34, { font: "bold", color: t.color });
    g.globalAlpha = 1;
  }

  function drawBanner(now, dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.y += p.vy * dt; p.x += p.vx * dt; p.r += p.vr * dt;
      if (p.y > H + 40) { particles.splice(i, 1); continue; }
      g.save(); g.translate(p.x, p.y); g.rotate(Math.sin(p.r) * 0.5);
      sym("coins5", -16, -16, 32);
      g.restore();
    }
    if (!banner) return;
    const age = now - banner.t0;
    if (age > banner.dur) { endBanner(); return; }
    const pop = Math.min(1, age / 220);
    g.fillStyle = "rgba(0,0,0," + 0.55 * pop + ")"; g.fillRect(0, 0, W, H);
    const s = 0.6 + 0.4 * pop + 0.03 * Math.sin(now / 120);
    stone(30, 330, W - 60, 220, "#3a2d16");
    const caps = banner.title === banner.title.toUpperCase();
    text(banner.title, W / 2, 420, { align: "center", font: caps ? "bold" : "quill", color: banner.color, scale: (caps ? 2.6 : 2) * s });
    text(banner.sub, W / 2, 490, { align: "center", font: "bold", color: COLORS.white, scale: 1.5 });
    text("tap to go on", W / 2, 530, { align: "center", font: "small", color: COLORS.grey });
    layer = 2;
    button(0, 0, W, H, () => endBanner());
  }

  // ---- the loop ------------------------------------------------------------------------------------------------------------------------
  let last = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    if (!game) return;
    stepReels(dt, now);
    buttons = [];
    screenG.setTransform(1, 0, 0, 1, 0, 0);
    screenG.fillStyle = "#0e0c09";
    screenG.fillRect(0, 0, cv.width, cv.height);
    // The page is pixel art (the games' bitmap fonts). A phone shows it at 2x-3x, drawn straight on the screen.
    // A PC window or an iPad held sideways shows it smaller, where hard edges drop or double rows of pixels and
    // letters break up: there the page is drawn in a box at 1x (under 1x) or 2x, then smoothly sized to fit.
    const es = scale * dpr;
    const k = es >= 2 || Math.abs(es - Math.round(es)) < 0.02 ? 0 : es < 1 ? 1 : 2;
    if (k) {
      if (box.width !== W * k) { box.width = W * k; box.height = H * k; }
      g = boxG;
      g.setTransform(k, 0, 0, k, 0, 0);
    } else {
      g = screenG;
      g.setTransform(es, 0, 0, es, offX * dpr, offY * dpr);
    }
    g.imageSmoothingEnabled = false;
    drawMain(now, dt);
    if (overlay) drawOverlay(now);
    drawToasts(now);
    drawBanner(now, dt);
    if (k) {
      g = screenG;
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = "high";
      g.drawImage(box, offX * dpr, offY * dpr, W * es, H * es);
    }
  }

  document.addEventListener("visibilitychange", () => {
    hidden = document.hidden;
    if (hidden && save) persist(true);
    if (!hidden && save && !state.spinning) { readGold(); loadPets(); }
  });
  window.addEventListener("pagehide", () => { if (save) persist(true); });

  // ---- start ----------------------------------------------------------------------------------------------------------------------------
  (async () => {
    try {
      const [art, fonts, symbols, gear, petsImg, fs, fr, fb, fq] = await Promise.all([
        json("img/art.json"), json("img/fonts.json"), img("img/symbols.png"), img("img/gear.png"), img("img/pets.webp"),
        img("img/font_small.png"), img("img/font_regular.png"), img("img/font_bold.png"), img("img/font_quill.png")]);
      Object.assign(A, { art, fonts, symbols, gear, pets: petsImg, font: { small: fs, regular: fr, bold: fb, quill: fq } });
      load();
      state.turbo = !!save.turbo;
      resize();
      resetReels(null);
      hintUntil = performance.now() + 9000;
      document.getElementById("slotloading").style.display = "none";
      if (!save.warned) openWarning();
      if (save.bonus && save.warned) casketBonus().then(() => { persist(true); continueSpins(); });
      else if (save.warned) setTimeout(continueSpins, 800);
      requestAnimationFrame(frame);
      window.Slotscape = { rig: list => { rigged.length = 0; rigged.push(...list); }, game: () => game, freeze: () => { frozen = true; },
        persist: () => { if (save) persist(true); return true; },
        // the phone's Back: closes a page or a banner first; false means leave for the menu
        back: () => {
          if (banner) { endBanner(); return true; }
          if (overlay && overlay.kind === "warning") return false;
          if (overlay && overlay.closable !== false) { closeOverlay(); return true; }
          if (save) persist(true);
          return false;
        }, save: () => save, spin, pick: i => pickCasket(i), finishBonus, state, gold, changeMode, balance, overlay: () => overlay, closeOverlay };
    } catch (e) {
      console.error(e);
      statusEl.textContent = "Could not start: " + e.message;
    }
  })();
})();
