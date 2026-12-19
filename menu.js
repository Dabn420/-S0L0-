// The Scaped menu: the same pictures as the phone app (drawn by Scaped's art tool), both ways up.
"use strict";

// Where things are on the menu pictures (from the art tool's MenuSpec): x, y, width, height.
const SPEC = {
  p: { w: 480, h: 1040, scene: [0, 0, 480, 360], auto: [12, 424, 456, 270], odd: [12, 706, 456, 270], gear: [436, 8, 36, 36] },
  l: { w: 1040, h: 480, scene: [0, 0, 640, 480], auto: [652, 100, 376, 176], odd: [652, 284, 376, 176], gear: [596, 8, 36, 36] },
};

const PICS = { p: "menu/menu_p.png", l: "menu/menu_l.png" };   // the menu pictures, upright and sideways
const stage = document.getElementById("stage");
const scene = document.getElementById("scene");
const pic = document.getElementById("menupic");
const cards = { auto: document.getElementById("card-auto"), odd: document.getElementById("card-odd") };
const gear = document.getElementById("gear");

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
  place(scene, m.scene, s);
  place(cards.auto, m.auto, s);
  place(cards.odd, m.odd, s);
  place(gear, m.gear, s);
  gear.style.fontSize = 26 * s + "px";
}
window.addEventListener("resize", layout);
window.addEventListener("orientationchange", () => setTimeout(layout, 250));
layout();

function play(game) { Nav.play(game); }
cards.auto.addEventListener("click", () => play("autoscape"));
cards.odd.addEventListener("click", () => play("oddscape"));

// ---- settings: the character name ------------------------------------------------------------------------

const settings = document.getElementById("settings");
const nameBox = document.getElementById("name");
function cleanName(n) { return (n || "").replace(/[^A-Za-z0-9 ]/g, "").replace(/\s+/g, " ").trim().slice(0, 12); }
function loadName() { try { return localStorage.getItem("scaped.name") || ""; } catch (e) { return ""; } }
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
