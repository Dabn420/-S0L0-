// The Scaped menu: the same pictures as the phone app (drawn by Scaped's art tool), both ways up.
"use strict";

// Where things are on the menu pictures (from the art tool's MenuSpec): x, y, width, height.
// (menu/collect.json carries the same numbers from the art tool and replaces these when it loads)
const SPEC = {
  p: { w: 480, h: 1040, auto: [12, 160, 224, 330], odd: [244, 160, 224, 330], pet: [12, 498, 224, 330], slot: [244, 498, 224, 330], gear: [436, 992, 36, 36] },
  l: { w: 1040, h: 480, auto: [12, 88, 248, 326], odd: [268, 88, 248, 326], pet: [524, 88, 248, 326], slot: [780, 88, 248, 326], gear: [992, 426, 36, 36] },
};
const PETSCAPE = true;    // the third game is in

const PICS = { p: "menu/menu_p.png", l: "menu/menu_l.png" };   // the menu pictures, upright and sideways
const stage = document.getElementById("stage");
const pic = document.getElementById("menupic");
const cards = { auto: document.getElementById("card-auto"), odd: document.getElementById("card-odd"), pet: document.getElementById("card-pet"),
  slot: document.getElementById("card-slot") };
const gear = document.getElementById("gear");
const collBtn = document.getElementById("card-coll");
const collCanvas = document.getElementById("collect");
const collBack = document.getElementById("coll-back");
let collSpec = null;     // menu/collect.json: where the Collection screen's tiles and numbers are
let collOpen = false;

function place(el, r, s) {
  el.style.left = r[0] * s + "px";
  el.style.top = r[1] * s + "px";
  el.style.width = r[2] * s + "px";
  el.style.height = r[3] * s + "px";
}

function layout() {
  const w = window.innerWidth, h = window.innerHeight;
  const m = SPEC[w > h ? "l" : "p"];
  let s = Math.min(w / m.w, h / m.h);
  if (s >= 1) s = Math.floor(s);   // whole pixels when there is room, like the phone app
  const k = w > h ? "l" : "p";
  if (pic.dataset.k !== k) { pic.dataset.k = k; pic.src = PICS[k]; }
  pic.style.imageRendering = s >= 1 ? "pixelated" : "auto";
  stage.style.width = m.w * s + "px";
  stage.style.height = m.h * s + "px";
  stage.style.left = (w - m.w * s) / 2 + "px";
  stage.style.top = (h - m.h * s) / 2 + "px";
  place(cards.auto, m.auto, s);
  place(cards.odd, m.odd, s);
  place(cards.pet, m.pet, s);
  place(cards.slot, m.slot, s);
  place(gear, m.gear, s);
  gear.style.fontSize = 26 * s + "px";
  gear.style.display = collOpen ? "none" : "";
  if (collSpec) {
    place(collBtn, collSpec.coll[k], s);
    place(collBack, collSpec.back[k], s);
  }
  collCanvas.style.imageRendering = s >= 1 ? "pixelated" : "auto";
  if (collOpen) drawCollection();
}
window.addEventListener("resize", layout);
window.addEventListener("orientationchange", () => setTimeout(layout, 250));
layout();

function play(game) { Nav.play(game); }

// ---- the Collection screen: the pets, Dabn's Gear and trophies both games share ------------------------------
// The games write them to their shared file; the web build keeps a copy in localStorage (scaped.js) for this page.

const collPics = {};
// written out in full so the one-file version (make_single.py) can carry them inside
const COLL_FILES = { "glyphs.png": "menu/glyphs.png", "icons.png": "menu/icons.png", "collect_p.png": "menu/collect_p.png", "collect_l.png": "menu/collect_l.png" };
function collPic(name) {
  if (!collPics[name]) { collPics[name] = new Image(); collPics[name].src = COLL_FILES[name]; collPics[name].onload = () => { if (collOpen) drawCollection(); }; }
  return collPics[name];
}
fetch("menu/collect.json").then(r => r.json()).then(j => {
  collSpec = j;
  if (j.menu) for (const k of ["p", "l"]) Object.assign(SPEC[k], j.menu[k]);
  layout();
}).catch(() => { collBtn.hidden = true; });

function readShared() {
  let text = "", slot = "";
  try { text = localStorage.getItem("scaped.shared") || ""; slot = localStorage.getItem("scaped.slot.shared") || ""; } catch (e) {}
  const m = {};
  for (const line of text.split("\n")) { const i = line.indexOf("="); if (i > 0) m[line.slice(0, i).trim()] = line.slice(i + 1).trim(); }
  // Slotscape keeps its own copy (it is a plain page, not one of the Java games): its trophies and the Gambler cape
  for (const line of slot.split("\n")) {
    const i = line.indexOf("=");
    if (i <= 0) continue;
    const k = line.slice(0, i).trim(), val = line.slice(i + 1).trim();
    if (k === "capes") m.capes = [m.capes, val].filter(Boolean).join(",");
    else m[k] = val;
  }
  const have = new Set();
  for (const key of ["pets", "gear", "capes"]) for (const x of (m[key] || "").split(",")) if (x.trim()) have.add(parseInt(x, 10));
  const v = Object.assign({}, m);
  v.pets = collSpec.petItems.filter(id => have.has(id)).length + "/" + collSpec.petItems.length;
  v.gear = collSpec.gearItems.filter(id => have.has(id)).length + "/" + collSpec.gearItems.length;
  v.capes = collSpec.capeItems.filter(id => have.has(id) || have.has(id + 1)).length + "/" + collSpec.capeItems.length;
  for (const b of (m["auto.bosses"] || "").split("|")) { const c = b.lastIndexOf(":"); if (c > 0) v["boss." + b.slice(0, c)] = b.slice(c + 1); }
  return { have, v };
}

function shown(s) {
  if (s === undefined || s === null || s === "") return "-";
  return /^\d+$/.test(s) ? s.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : s;
}

function drawText(g, s, x, y, align, row) {
  const G = collSpec, img = collPic("glyphs.png");
  let w = 0;
  for (const ch of s) { const i = G.glyphs.indexOf(ch); w += i >= 0 ? G.glyphW[i] : 4; }
  let pen = align === 1 ? x - w : align === 2 ? x - Math.floor(w / 2) : x;
  for (const ch of s) {
    const i = G.glyphs.indexOf(ch);
    if (i < 0) { pen += 4; continue; }
    g.drawImage(img, G.glyphX[i], row * G.glyphH, G.glyphW[i], G.glyphH, pen, y - G.glyphBase, G.glyphW[i], G.glyphH);
    pen += G.glyphW[i];
  }
}

function drawCollection() {
  const k = window.innerWidth > window.innerHeight ? "l" : "p";
  const m = SPEC[k], G = collSpec;
  collCanvas.width = m.w; collCanvas.height = m.h;
  const g = collCanvas.getContext("2d");
  g.imageSmoothingEnabled = false;
  g.fillStyle = "#2a231a"; g.fillRect(0, 0, m.w, m.h);
  const bg = collPic(k === "l" ? "collect_l.png" : "collect_p.png"), icons = collPic("icons.png");
  if (bg.complete && bg.naturalWidth) g.drawImage(bg, 0, 0);
  const { have, v } = readShared();
  const t = G.tile[k], o = Math.floor((t - G.icon) / 2);
  const tiles = (at, items, first) => items.forEach((id, i) => {
    const [x, y] = at[i];
    if (have.has(id) && icons.complete && icons.naturalWidth) g.drawImage(icons, (first + i) * G.icon, 0, G.icon, G.icon, x + o, y + o, G.icon, G.icon);
    else drawText(g, "?", x + Math.floor(t / 2), y + Math.floor(t / 2) + 7, 2, 2);
  });
  tiles(G.pets[k], G.petItems, 0);
  tiles(G.gear[k], G.gearItems, G.petItems.length);
  G.fieldKeys.forEach((key, i) => {
    const f = G.fields[k][i];
    let val = v[key];
    if (val === undefined && key.startsWith("boss.") && v["auto.combat"] !== undefined) val = "0";
    drawText(g, shown(val), f[0], f[1], f[2], val === undefined ? 2 : f[3]);
  });
}

function showCollection(open) {
  collOpen = open;
  collCanvas.hidden = !open;
  collBack.hidden = !open;
  for (const c of [cards.auto, cards.odd, cards.pet, cards.slot, collBtn]) c.hidden = open;
  layout();
}
collBtn.addEventListener("click", () => { if (collSpec) showCollection(true); });
collBack.addEventListener("click", () => showCollection(false));
window.addEventListener("storage", e => { if (collOpen && (e.key === "scaped.shared" || e.key === "scaped.slot.shared")) drawCollection(); });
cards.auto.addEventListener("click", () => play("autoscape"));
cards.odd.addEventListener("click", () => play("oddscape"));
cards.pet.addEventListener("click", () => { if (PETSCAPE) play("petscape"); else soon(); });
cards.slot.addEventListener("click", () => Nav.slotscape());

// Petscape's card: a note that it's on the way
let soonTimer = 0;
function soon() {
  let n = document.getElementById("soon");
  if (!n) { n = document.createElement("div"); n.id = "soon"; n.textContent = "Petscape is coming soon!"; document.body.appendChild(n); }
  n.hidden = false;
  clearTimeout(soonTimer);
  soonTimer = setTimeout(() => { n.hidden = true; }, 1800);
}

// ---- settings: the character name ------------------------------------------------------------------------

const settings = document.getElementById("settings");
const nameBox = document.getElementById("name");
function cleanName(n) { return (n || "").replace(/[^A-Za-z0-9 ]/g, "").replace(/\s+/g, " ").trim().slice(0, 12); }
function loadName() { try { return localStorage.getItem("scaped.name") || ""; } catch (e) { return ""; } }
// the saves keep the name they were started with: note it before the name can change (see scaped.js saveName)
try { if (!localStorage.getItem("scaped.saveName")) localStorage.setItem("scaped.saveName", cleanName(loadName()) || "Dabn"); } catch (e) {}
gear.addEventListener("click", () => { nameBox.value = loadName() || "Dabn"; settings.hidden = false; });
document.getElementById("settings-close").addEventListener("click", () => {
  const n = cleanName(nameBox.value);
  try { localStorage.setItem("scaped.name", n || "Dabn"); } catch (e) {}
  settings.hidden = true;
});
nameBox.addEventListener("input", () => { const c = cleanName(nameBox.value); if (c !== nameBox.value.trim()) nameBox.value = c; });

// ---- first visit on iPhone or iPad in Safari: how to put Scaped on the Home Screen ------------------------

const standalone = window.navigator.standalone === true || window.matchMedia("(display-mode: standalone)").matches;
const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
let dismissed = false;
try { dismissed = localStorage.getItem("scaped.installHint") === "no"; } catch (e) {}
if (apple && !standalone && !dismissed) {
  document.getElementById("install-how").textContent =
    "Tap the Share button, then \u201cAdd to Home Screen\u201d. It then opens full screen, like an app, and keeps your saves.";
  document.getElementById("install").hidden = false;
}
document.getElementById("install-close").addEventListener("click", () => {
  document.getElementById("install").hidden = true;
  try { localStorage.setItem("scaped.installHint", "no"); } catch (e) {}
});
