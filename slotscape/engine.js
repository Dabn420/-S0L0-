/*
 * Slotscape's rules: reels, pays, the three ways to pay, familiars, clue scroll free spins, the casket
 * drop table bonus and gear sets. No drawing here, so the same code runs the game and the tester (node sim.js).
 *
 * Coins are whole coins. A spin's bet is the total bet; a line's pays are counted in "units":
 *   25 LINES  unit = bet / 25      243 WAYS  unit = bet / 25 per way      40 LINES  unit = bet / 40
 * and every line, way and clue pay is multiplied by the mode's K (set by the tester so each mode returns
 * the same share of what is bet).
 */
(function (root) {
  "use strict";

  // ---- symbols ------------------------------------------------------------------------------------------
  const S = { WILD: 0, DPLATE: 1, DHELM: 2, WHIP: 3, RPLATE: 4, RSCIM: 5, BLOOD: 6, DEATH: 7, FIRE: 8, WATER: 9, AIR: 10, CLUE: 11, CASKET: 12 };
  const SYM = [
    { key: "wild", name: "Red partyhat", note: "Wild: stands in for every symbol but the clue scroll and the casket" },
    { key: "dplate", name: "Dragon platebody" }, { key: "dhelm", name: "Dragon full helm" }, { key: "whip", name: "Abyssal whip" },
    { key: "rplate", name: "Rune platebody" }, { key: "rscim", name: "Rune scimitar" },
    { key: "blood", name: "Blood rune" }, { key: "death", name: "Death rune" }, { key: "fire", name: "Fire rune" },
    { key: "water", name: "Water rune" }, { key: "air", name: "Air rune" },
    { key: "clue", name: "Clue scroll", note: "Pays anywhere. 3, 4 or 5 start Easy, Hard or Elite free spins" },
    { key: "casket", name: "Casket", note: "Reels 1, 3 and 5. All three open the Drop Table bonus" },
  ];
  // pays for 3, 4 and 5 in a row, in units
  const PAY = [
    [0, 0, 0, 25, 100, 750],   // wild (only with a familiar on reel 1)
    [0, 0, 0, 20, 80, 400], [0, 0, 0, 15, 60, 250], [0, 0, 0, 15, 50, 200],
    [0, 0, 0, 10, 30, 120], [0, 0, 0, 8, 25, 100],
    [0, 0, 0, 5, 15, 60], [0, 0, 0, 5, 12, 50], [0, 0, 0, 4, 10, 40], [0, 0, 0, 3, 8, 30], [0, 0, 0, 3, 8, 30],
  ];
  const CLUE_PAY = [0, 0, 0, 2, 10, 50];   // times the bet, anywhere
  const CLUES = [null, null, null,
    { kind: "easy", name: "Easy clue", spins: 8, mult: 1 },
    { kind: "hard", name: "Hard clue", spins: 10, mult: 2 },
    { kind: "elite", name: "Elite clue", spins: 15, mult: 3 }];
  const RETRIGGER = 5, MAX_FREE = 100;

  // ---- reels ------------------------------------------------------------------------------------------------
  // How many of each symbol each reel holds (wild, dplate, dhelm, whip, rplate, rscim, blood, death, fire, water, air, clue, casket)
  const COUNTS = [
    [0, 2, 3, 3, 4, 4, 5, 5, 6, 7, 7, 2, 2],
    [2, 2, 3, 3, 4, 5, 5, 6, 6, 6, 6, 2, 0],
    [2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 6, 2, 2],
    [2, 2, 3, 3, 4, 5, 5, 6, 6, 6, 6, 2, 0],
    [2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 6, 2, 2],
  ];
  // 40 LINES shows four rows, so its reels are longer (more runes) to keep clue scrolls and caskets as rare as on three rows
  const MORE4 = [0, 0, 0, 1, 1, 2, 2, 2, 3, 3, 3, 0, 0];
  const COUNTS4 = COUNTS.map(c => c.map((v, i) => v + MORE4[i]));
  const SPECIAL = [S.WILD, S.CLUE, S.CASKET];

  function lcg(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }

  /** A reel strip: the special symbols spread evenly (never two in one window of 4), the rest shuffled. */
  function buildStrip(counts, seed) {
    const r = lcg(seed);
    const n = counts.reduce((a, b) => a + b, 0);
    const strip = new Array(n).fill(-1);
    const specials = [];
    for (const s of SPECIAL) for (let i = 0; i < counts[s]; i++) specials.push(s);
    // interleave kinds so the same kind is far apart
    specials.sort((a, b) => a - b);
    const order = [];
    const byKind = SPECIAL.map(k => specials.filter(s => s === k));
    let left = specials.length;
    while (left > 0) for (const list of byKind) if (list.length) { order.push(list.pop()); left--; }
    const gap = n / order.length;
    for (let i = 0; i < order.length; i++) strip[Math.floor(i * gap + gap / 2)] = order[i];
    const rest = [];
    for (let s = 0; s < counts.length; s++) if (SPECIAL.indexOf(s) < 0) for (let i = 0; i < counts[s]; i++) rest.push(s);
    for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = rest[i]; rest[i] = rest[j]; rest[j] = t; }
    // no three of one symbol in a row on a strip (they look like a stuck reel)
    let k = 0;
    for (let i = 0; i < n; i++) if (strip[i] < 0) strip[i] = rest[k++];
    for (let pass = 0; pass < 4; pass++) for (let i = 2; i < n; i++) {
      if (strip[i] === strip[i - 1] && strip[i] === strip[i - 2] && SPECIAL.indexOf(strip[i]) < 0) {
        for (let j = (i + 7) % n, t = 0; t < n; t++, j = (j + 1) % n) {
          if (SPECIAL.indexOf(strip[j]) >= 0 || strip[j] === strip[i]) continue;
          const tmp = strip[i]; strip[i] = strip[j]; strip[j] = tmp; break;
        }
      }
    }
    return strip;
  }
  const STRIPS = COUNTS.map((c, i) => buildStrip(c, 9001 + i * 7919));
  const STRIPS4 = COUNTS4.map((c, i) => buildStrip(c, 4441 + i * 7919));

  // ---- ways to pay -----------------------------------------------------------------------------------------
  const LINES25 = [
    [1, 1, 1, 1, 1], [0, 0, 0, 0, 0], [2, 2, 2, 2, 2], [0, 1, 2, 1, 0], [2, 1, 0, 1, 2],
    [0, 0, 1, 2, 2], [2, 2, 1, 0, 0], [1, 0, 0, 0, 1], [1, 2, 2, 2, 1], [1, 0, 1, 2, 1],
    [1, 2, 1, 0, 1], [0, 1, 0, 1, 0], [2, 1, 2, 1, 2], [0, 1, 1, 1, 0], [2, 1, 1, 1, 2],
    [1, 1, 0, 1, 1], [1, 1, 2, 1, 1], [0, 0, 2, 0, 0], [2, 2, 0, 2, 2], [0, 2, 0, 2, 0],
    [2, 0, 2, 0, 2], [1, 0, 2, 0, 1], [1, 2, 0, 2, 1], [0, 2, 2, 2, 0], [2, 0, 0, 0, 2],
  ];
  const LINES40 = (function () {
    const out = [], seen = {};
    const add = l => { const k = l.join(""); if (!seen[k]) { seen[k] = 1; out.push(l); } };
    [[0, 0, 0, 0, 0], [1, 1, 1, 1, 1], [2, 2, 2, 2, 2], [3, 3, 3, 3, 3]].forEach(add);
    for (let i = 0; i < LINES25.length && out.length < 40; i++) {
      add(LINES25[i].map(r => r + 1));      // lower three rows
      if (out.length < 40) add(LINES25[i]); // upper three rows
    }
    return out.slice(0, 40);
  })();
  const MODES = [
    { id: "lines25", name: "25 LINES", rows: 3, lines: LINES25, per: 25, strips: STRIPS },
    { id: "ways243", name: "243 WAYS", rows: 3, ways: true, per: 25, strips: STRIPS },
    { id: "lines40", name: "40 LINES", rows: 4, lines: LINES40, per: 40, strips: STRIPS4 },
  ];
  // Set by the tester (node sim.js): each mode's line/way/clue pays and its casket prizes are scaled so that every
  // mode returns TARGET of what is bet, before familiars and gear sets.
  const TARGET = 0.91;
  const K = { lines25: 4.980, ways243: 1.9731, lines40: 5.5544 };
  const CASKET_K = { lines25: 1, ways243: 1, lines40: 1 };

  // ---- bets ---------------------------------------------------------------------------------------------------
  // The coins are Autoscape's: Slotscape bets from the Coin Bag and wins go back into it (the screen keeps them in step).
  // Bigger bets open up with Gambler levels.
  const BETS = [100, 200, 500, 1000, 2000, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000];
  const BET_LEVEL = [1, 5, 10, 15, 20, 30, 40, 50, 60, 70, 80, 90, 99];

  // ---- the Gambler skill -------------------------------------------------------------------------------------
  // RuneScape's experience table. Every paid spin gives experience (more for bigger bets), and so does every feature.
  const XP_TABLE = (function () {
    const t = [0, 0];
    let pts = 0;
    for (let lv = 1; lv < 99; lv++) { pts += Math.floor(lv + 300 * Math.pow(2, lv / 7)); t.push(Math.floor(pts / 4)); }
    return t;   // t[level] = experience needed for that level
  })();
  const MAX_XP = 200000000;
  function levelForXp(xp) { let lv = 1; while (lv < 99 && xp >= XP_TABLE[lv + 1]) lv++; return lv; }
  function spinXp(bet) { return Math.round(30 * (1 + Math.log10(Math.max(100, bet) / 100))); }
  const XP_FOR = { easy: 300, hard: 1000, elite: 5000, bonus: 500, rdt: 1000, walk: 150, piece: 100, set: 2500 };
  const GAMBLER_CAPE = 11899, GAMBLER_CAPE_T = 11900, GAMBLER_HOOD = 11901;

  // ---- the drop table bonus --------------------------------------------------------------------------------
  const RDT = [   // the Rare Drop Table: times the bet, and how often
    { key: "diamond", name: "Uncut diamond", x: 20, w: 30 },
    { key: "rspear", name: "Rune spear", x: 25, w: 25 },
    { key: "loop", name: "Loop half of key", x: 30, w: 15 },
    { key: "tooth", name: "Tooth half of key", x: 30, w: 15 },
    { key: "dmed", name: "Dragon med helm", x: 50, w: 10 },
    { key: "dspear", name: "Dragon spear", x: 75, w: 4 },
    { key: "shield", name: "Shield left half", x: 200, w: 1 },
  ];
  const CASKET_COINS = [{ x: 1, w: 18 }, { x: 2, w: 22 }, { x: 3, w: 20 }, { x: 5, w: 16 }, { x: 8, w: 10 }, { x: 10, w: 7 }, { x: 15, w: 4 }, { x: 25, w: 2.5 }, { x: 50, w: 0.5 }];
  const CASKETS = 12, EMPTY = 2, GEAR_IN_BONUS = 2;

  // ---- gear sets -----------------------------------------------------------------------------------------------
  const SETS = [
    { name: "Bronze", ids: [1155, 1117, 1075, 1189, 1321], w: 26, bonus: 0.0015, sell: 0.5 },
    { name: "Iron", ids: [1153, 1115, 1067, 1191, 1323], w: 21, bonus: 0.0020, sell: 0.75 },
    { name: "Steel", ids: [1157, 1119, 1069, 1193, 1325], w: 16, bonus: 0.0025, sell: 1 },
    { name: "Black", ids: [1165, 1125, 1077, 1195, 1327], w: 12, bonus: 0.0030, sell: 1.5 },
    { name: "Mithril", ids: [1159, 1121, 1071, 1197, 1329], w: 9, bonus: 0.0035, sell: 2 },
    { name: "Adamant", ids: [1161, 1123, 1073, 1199, 1331], w: 7, bonus: 0.0040, sell: 3 },
    { name: "Rune", ids: [1163, 1127, 1079, 1201, 1333], w: 5, bonus: 0.0050, sell: 5 },
    { name: "Dragon", ids: [11335, 11898, 4087, 1187, 4587], w: 4, bonus: 0.0085, sell: 15 },
  ];
  const PIECES = ["Full helm", "Platebody", "Platelegs", "Shield", "Scimitar"];
  const PIECE_NAMES = { 1189: "Kiteshield", 1191: "Kiteshield", 1193: "Kiteshield", 1195: "Kiteshield", 1197: "Kiteshield", 1199: "Kiteshield", 1201: "Kiteshield", 1187: "Sq shield" };
  const GEAR_CHANCE = 1 / 120;    // a random drop on any paid spin
  const GEAR_BIG_WIN = 20;        // a win this many times the bet always drops a piece
  const SET_REWARD = [25, 30, 40, 50, 60, 80, 120, 250];   // times the bet, once, for finishing a set

  // ---- familiars ------------------------------------------------------------------------------------------
  // A familiar may jump onto reel 1 when a paid spin starts, then walk one reel right on each free respin until it
  // walks off reel 5. Common pets jump in more often and cover one spot; rarer pets come less often but cover
  // more of the reel (Epic and up: two spots, Relic and up: the whole reel). Each pays back about the same,
  // 3% of what is bet at level 1; a pet's Petscape level makes it come more often, up to 5% at level 99.
  const FAMILIAR_CHANCE = {   // one spot, two spots, the whole reel
    lines25: [1 / 335, 1 / 544, 1 / 773],
    ways243: [1 / 391, 1 / 662, 1 / 923],
    lines40: [1 / 286, 1 / 470, 1 / 745],
  };
  function familiarCells(tier, rows) { return tier >= 6 ? rows : tier >= 3 ? 2 : 1; }
  function familiarChance(mode, tier, level) {
    const rows = modeOf(mode).rows, cells = familiarCells(tier, rows);
    const size = cells >= rows ? 2 : cells >= 2 ? 1 : 0;
    const lv = Math.max(1, Math.min(99, level || 1));
    return FAMILIAR_CHANCE[mode][size] * (1 + (lv - 1) / 98 * 2 / 3);
  }

  // ---- helpers ----------------------------------------------------------------------------------------------------
  function pickWeighted(list, rng) {
    let t = 0;
    for (const e of list) t += e.w;
    let x = rng() * t;
    for (const e of list) { x -= e.w; if (x < 0) return e; }
    return list[list.length - 1];
  }
  function modeOf(id) { for (const m of MODES) if (m.id === id) return m; return MODES[0]; }

  /** Where each reel stops and what shows: grid[reel][row]. */
  function drawGrid(mode, rng) {
    const rows = mode.rows, stops = [], grid = [];
    for (let r = 0; r < 5; r++) {
      const strip = mode.strips[r], n = strip.length, st = Math.floor(rng() * n);
      stops.push(st);
      const col = [];
      for (let y = 0; y < rows; y++) col.push(strip[(st + y) % n]);
      grid.push(col);
    }
    return { stops, grid };
  }

  /**
   * The pays for one grid. wilds: extra wild cells [[reel,row],...] (a familiar). unit = coins per unit,
   * scale = what multiplies line and way pays (K, free spin multiplier, gear sets); clueScale = what multiplies
   * clue scroll pays (free spin multiplier, gear sets). Returns the wins.
   */
  function evaluate(mode, grid, wilds, unit, scale, bet, clueScale) {
    if (clueScale === undefined) clueScale = 1;
    const rows = mode.rows;
    const isWild = [];
    for (let r = 0; r < 5; r++) { isWild.push([]); for (let y = 0; y < rows; y++) isWild[r].push(grid[r][y] === S.WILD); }
    if (wilds) for (const c of wilds) if (c[1] < rows) isWild[c[0]][c[1]] = true;
    const sym = (r, y) => isWild[r][y] ? S.WILD : grid[r][y];
    const wins = [];
    let total = 0;
    const coin = x => { const v = x * unit * scale; return v > 0 ? Math.max(1, Math.round(v)) : 0; };
    if (mode.lines) {
      for (let li = 0; li < mode.lines.length; li++) {
        const line = mode.lines[li];
        // the symbol this line is for: the first that is not wild (a line of wilds pays as wilds)
        let first = S.WILD;
        for (let r = 0; r < 5; r++) { const s = sym(r, line[r]); if (s !== S.WILD) { first = s; break; } }
        if (first === S.CLUE || first === S.CASKET) {
          // a scatter breaks the line: count only the wilds in front of it
          let n = 0; while (n < 5 && sym(n, line[n]) === S.WILD) n++;
          if (n >= 3) { const p = coin(PAY[S.WILD][n]); wins.push({ kind: "line", line: li, sym: S.WILD, n, cells: line.slice(0, n).map((y, r) => [r, y]), pay: p }); total += p; }
          continue;
        }
        let n = 0;
        while (n < 5) { const s = sym(n, line[n]); if (s === first || s === S.WILD) n++; else break; }
        // wilds alone may pay more than the symbol they lead into
        let wn = 0; while (wn < 5 && sym(wn, line[wn]) === S.WILD) wn++;
        let best = { s: first, n, x: n >= 3 && first !== S.WILD ? PAY[first][n] : 0 };
        if (wn >= 3 && PAY[S.WILD][wn] > best.x) best = { s: S.WILD, n: wn, x: PAY[S.WILD][wn] };
        if (best.x > 0) {
          const p = coin(best.x);
          wins.push({ kind: "line", line: li, sym: best.s, n: best.n, cells: line.slice(0, best.n).map((y, r) => [r, y]), pay: p });
          total += p;
        }
      }
    } else {
      // 243 ways: every symbol that shows on reels 1, 2, 3... in a row, anywhere on each reel
      for (let s = S.DPLATE; s <= S.AIR; s++) {
        let ways = 1, n = 0;
        const cells = [];
        for (let r = 0; r < 5; r++) {
          let c = 0;
          for (let y = 0; y < rows; y++) if (sym(r, y) === s || sym(r, y) === S.WILD) { c++; cells.push([r, y]); }
          if (!c) break;
          ways *= c; n++;
        }
        if (n >= 3) {
          const p = coin(PAY[s][n] * ways);
          wins.push({ kind: "ways", sym: s, n, ways, cells: cells.filter(c => c[0] < n), pay: p });
          total += p;
        }
      }
      // all wild from reel 1 (a familiar there): pays as wilds, one way per wild cell
      let ways = 1, n = 0;
      const cells = [];
      for (let r = 0; r < 5; r++) {
        let c = 0;
        for (let y = 0; y < rows; y++) if (sym(r, y) === S.WILD) { c++; cells.push([r, y]); }
        if (!c) break;
        ways *= c; n++;
      }
      if (n >= 3) { const p = coin(PAY[S.WILD][n] * ways); wins.push({ kind: "ways", sym: S.WILD, n, ways, cells: cells.filter(c => c[0] < n), pay: p }); total += p; }
    }
    // clue scrolls pay anywhere
    const clues = [], caskets = [];
    for (let r = 0; r < 5; r++) for (let y = 0; y < rows; y++) {
      if (grid[r][y] === S.CLUE) clues.push([r, y]);
      if (grid[r][y] === S.CASKET) caskets.push([r, y]);
    }
    if (clues.length >= 3) {
      const v = CLUE_PAY[Math.min(5, clues.length)] * bet * clueScale;
      const p = Math.max(1, Math.round(v));
      wins.push({ kind: "clue", sym: S.CLUE, n: clues.length, cells: clues, pay: p });
      total += p;
    }
    // caskets on reels 1, 3 and 5 (one of each is enough)
    const reelsWithCasket = {};
    for (const c of caskets) reelsWithCasket[c[0]] = true;
    const bonus = reelsWithCasket[0] && reelsWithCasket[2] && reelsWithCasket[4];
    return { wins, total, clues: clues.length, clueCells: clues, bonus, casketCells: caskets };
  }

  // ---- the game -------------------------------------------------------------------------------------------------
  function newSave() {
    return {
      v: 1, coins: 0, bet: 0, mode: "lines25", familiar: 0, turbo: false, music: true, sound: true, xp: 0, warned: false,
      gear: [],                  // gear piece ids owned
      setsDone: [],              // set names finished (each paid its reward once)
      fs: null, walk: null, bonus: null,
      stats: { spins: 0, bet: 0, won: 0, best: 0, bestX: 0, free: 0, easy: 0, hard: 0, elite: 0, bonus: 0, rdt: 0, shield: 0, familiars: 0, refills: 0 },
    };
  }

  /**
   * One player's game. pets: [{item, name, tier, level}] the familiars they may pick (Zero always among them).
   * rng: () => [0,1).
   */
  function Game(save, pets, rng) {
    this.s = save || newSave();
    this.pets = pets || [];
    this.rng = rng || Math.random;
  }
  Game.prototype = {
    mode() { return modeOf(this.s.mode); },
    bet() { return BETS[Math.max(0, Math.min(BETS.length - 1, this.s.bet))]; },
    familiar() {
      for (const p of this.pets) if (p.item === this.s.familiar) return p;
      return this.pets[0] || null;
    },
    level() { return levelForXp(this.s.xp || 0); },
    canBet(i) { return i >= 0 && i < BETS.length && this.level() >= BET_LEVEL[i]; },
    /** Gambler experience: returns the new level when it went up. */
    addXp(n, out) {
      const before = this.level();
      this.s.xp = Math.min(MAX_XP, (this.s.xp || 0) + n);
      if (out) out.xp = (out.xp || 0) + n;
      const after = this.level();
      if (after > before && out) out.level = after;
      return after > before ? after : 0;
    },
    setBonus() {
      let b = 0;
      for (const set of SETS) if (this.s.setsDone.indexOf(set.name) >= 0) b += set.bonus;
      return b;
    },
    busy() { return !!(this.s.fs || this.s.walk || this.s.bonus); },
    canSpin() { return !this.s.bonus && (!!(this.s.fs || this.s.walk) || this.s.coins >= this.bet()); },
    setMode(id) { if (!this.busy()) this.s.mode = modeOf(id).id; },
    setBet(i) { if (!this.busy() && this.canBet(i)) this.s.bet = i; },

    /**
     * Spins once: a paid spin, a free spin (clue scroll) or a familiar's respin. Returns everything the screen
     * shows, in order: { kind, bet, paid, grid, stops, familiar:{reel, rows, pet}, wins, win, fs, newFs, bonus, gear, ... }
     */
    spin() {
      const s = this.s, mode = this.mode(), bet = s.walk ? s.walk.bet : s.fs ? s.fs.bet : this.bet();
      if (s.bonus) return null;
      const out = { mode: mode.id, bet, paid: 0, kind: "paid", gear: [], sets: [], win: 0 };
      // a walking familiar finishes its walk first, then any free spins
      if (s.walk) out.kind = "walk";
      else if (s.fs) out.kind = "free";
      else {
        if (s.coins < bet) return null;
        s.coins -= bet;
        out.paid = bet;
        s.stats.spins++;
        s.stats.bet += bet;
        this.addXp(spinXp(bet), out);
      }
      // a familiar: one that is walking takes its next step; a paid spin may bring one in
      let fam = null;
      if (s.walk) {
        s.walk.reel++;
        fam = { reel: s.walk.reel, rows: s.walk.rows, item: s.walk.item, step: s.walk.reel };
      } else if (out.kind === "paid") {
        const pet = this.familiar();
        if (pet && this.rng() < familiarChance(mode.id, pet.tier, pet.level)) {
          const cells = familiarCells(pet.tier, mode.rows);
          const top = Math.floor(this.rng() * (mode.rows - cells + 1));
          const rows = [];
          for (let i = 0; i < cells; i++) rows.push(top + i);
          s.walk = { reel: 0, rows, item: pet.item, bet };
          fam = { reel: 0, rows, item: pet.item, step: 0 };
          s.stats.familiars++;
          this.addXp(XP_FOR.walk, out);
        }
      }
      out.familiar = fam;
      const g = drawGrid(mode, this.rng);
      out.grid = g.grid; out.stops = g.stops;
      const wilds = fam ? fam.rows.map(y => [fam.reel, y]) : null;
      const mult = out.kind === "free" ? s.fs.mult : 1;
      const extra = mult * (1 + this.setBonus());
      const ev = evaluate(mode, g.grid, wilds, bet / mode.per, K[mode.id] * extra, bet, extra);
      out.wins = ev.wins; out.mult = mult;
      out.win = ev.total;
      // familiar walks on (or off)
      if (s.walk && s.walk.reel >= 4) { out.walkDone = true; s.walk = null; }
      // clue scrolls: free spins, or more of them
      if (ev.clues >= 3) {
        const c = CLUES[Math.min(5, ev.clues)];
        if (s.fs) {
          const add = Math.min(RETRIGGER, MAX_FREE - s.fs.left);
          s.fs.left += add; s.fs.total += add;
          out.retrigger = add;
        } else {
          out.newFs = { kind: c.kind, name: c.name, spins: c.spins, mult: c.mult };
          s.stats[c.kind]++;
          this.addXp(XP_FOR[c.kind], out);
        }
      }
      // caskets: the drop table bonus
      if (ev.bonus) {
        out.bonus = true;
        s.bonus = this.makeBonus(bet, mode.id, mult);
        s.stats.bonus++;
        this.addXp(XP_FOR.bonus, out);
      }
      // free spins count down (a new one starts after this spin, a walking familiar finishes first)
      if (s.fs && out.kind === "free") {
        s.fs.left--;
        s.fs.won += out.win;
        s.stats.free++;
        out.fs = { left: s.fs.left, total: s.fs.total, mult: s.fs.mult, won: s.fs.won, name: s.fs.name };
        if (s.fs.left <= 0) { out.fsDone = { won: s.fs.won, name: s.fs.name }; s.fs = null; }
      }
      if (out.newFs) s.fs = { kind: out.newFs.kind, name: out.newFs.name, left: out.newFs.spins, total: out.newFs.spins, mult: out.newFs.mult, bet, won: 0 };
      // gear: a big win always drops a piece, and any paid spin might
      if (out.win >= GEAR_BIG_WIN * bet || (out.kind === "paid" && this.rng() < GEAR_CHANCE)) out.gear.push(this.dropGear(bet, out));
      s.coins += out.win;
      s.stats.won += out.win;
      this.record(out.win, bet);
      return out;
    },

    record(win, bet) {
      const st = this.s.stats;
      if (win > st.best) st.best = win;
      const x = Math.round(win / bet * 10) / 10;
      if (x > st.bestX) st.bestX = x;
    },

    /** A random gear piece: new ones join the collection (finishing a set pays once), others sell for coins. */
    dropGear(bet, out) {
      const set = pickWeighted(SETS, this.rng);
      const piece = Math.floor(this.rng() * 5);
      const id = set.ids[piece];
      const g = { id, set: set.name, piece, name: set.name + " " + (PIECE_NAMES[id] || PIECES[piece]).toLowerCase(), isNew: false, sold: 0 };
      if (this.s.gear.indexOf(id) < 0) {
        this.s.gear.push(id);
        g.isNew = true;
        this.addXp(XP_FOR.piece, out);
        if (set.ids.every(x => this.s.gear.indexOf(x) >= 0) && this.s.setsDone.indexOf(set.name) < 0) {
          this.s.setsDone.push(set.name);
          const i = SETS.indexOf(set);
          g.setDone = { name: set.name, reward: SET_REWARD[i] * bet, bonus: set.bonus };
          if (out) out.sets.push(g.setDone);
          this.addXp(XP_FOR.set, out);
          this.s.coins += g.setDone.reward;
          this.s.stats.won += g.setDone.reward;
        }
      } else {
        g.sold = Math.max(1, Math.round(set.sell * bet));
        this.s.coins += g.sold;
        this.s.stats.won += g.sold;
      }
      return g;
    },

    /** Twelve caskets, face down. */
    makeBonus(bet, modeId, mult) {
      const items = [];
      for (let i = 0; i < EMPTY; i++) items.push({ t: "empty" });
      items.push({ t: "rdt" });
      for (let i = 0; i < GEAR_IN_BONUS; i++) items.push({ t: "gear" });
      while (items.length < CASKETS) items.push({ t: "coins", x: pickWeighted(CASKET_COINS, this.rng).x });
      for (let i = items.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); const t = items[i]; items[i] = items[j]; items[j] = t; }
      return { bet, mode: modeId, mult: mult || 1, items, opened: [], won: 0, done: false };
    },

    /** Opens casket i. Returns what was in it; the bonus ends at the first empty one (or when all prizes are found). */
    pick(i) {
      const b = this.s.bonus;
      if (!b || b.done || b.opened.indexOf(i) >= 0 || i < 0 || i >= b.items.length) return null;
      b.opened.push(i);
      const it = b.items[i];
      const scale = CASKET_K[b.mode] * b.mult * (1 + this.setBonus());
      const r = { i, t: it.t, pay: 0, sets: [] };
      if (it.t === "coins") {
        r.x = it.x;
        r.pay = Math.max(1, Math.round(it.x * b.bet * scale));
      } else if (it.t === "rdt") {
        const e = pickWeighted(RDT, this.rng);
        r.rdt = e;
        r.pay = Math.max(1, Math.round(e.x * b.bet * scale));
        this.s.stats.rdt++;
        this.addXp(XP_FOR.rdt, r);
        if (e.key === "shield") this.s.stats.shield++;
      } else if (it.t === "gear") {
        r.gear = this.dropGear(b.bet, r);
        r.pay = r.gear.sold;   // already paid inside dropGear (and a set's reward too)
        r.prePaid = true;
      }
      if (!r.prePaid) { this.s.coins += r.pay; this.s.stats.won += r.pay; }
      b.won += r.pay + (r.gear && r.gear.setDone ? r.gear.setDone.reward : 0);
      const prizesLeft = b.items.some((x, k) => x.t !== "empty" && b.opened.indexOf(k) < 0);
      if (it.t === "empty" || !prizesLeft) {
        b.done = true;
        r.done = true;
        r.won = b.won;
        this.record(b.won, b.bet);
        if (this.s.fs) this.s.fs.won += b.won;
        this.s.bonus = null;
      }
      return r;
    },
  };

  const api = {
    S, SYM, PAY, CLUE_PAY, CLUES, STRIPS, STRIPS4, COUNTS, COUNTS4, MODES, LINES25, LINES40, K, CASKET_K, TARGET, BETS, BET_LEVEL,
    XP_TABLE, MAX_XP, XP_FOR, levelForXp, spinXp, GAMBLER_CAPE, GAMBLER_CAPE_T, GAMBLER_HOOD,
    RDT, CASKET_COINS, SETS, PIECES, PIECE_NAMES, SET_REWARD, GEAR_CHANCE, GEAR_BIG_WIN, FAMILIAR_CHANCE,
    familiarCells, familiarChance, drawGrid, evaluate, modeOf, newSave, Game, pickWeighted,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SlotEngine = api;
})(this);
