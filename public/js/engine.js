/*
 * Pandoku – Spiel-Kern.
 * Läuft unverändert im Browser, im Web Worker und auf dem Server (Node).
 * Alles hier ist rein rechnerisch und für eine Level-Nummer immer gleich.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PandokuEngine = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = 7;

  // ---------- Zufall (ganzzahlig, auf jedem Gerät gleich) ----------
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash2(a, b) {
    var h = Math.imul(a ^ 0x9E3779B9, 0x85EBCA6B) ^ Math.imul(b + 0x7F4A7C15, 0xC2B2AE35);
    h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D);
    h ^= h >>> 12; h = Math.imul(h, 0x297A2D39);
    h ^= h >>> 15;
    return h >>> 0;
  }
  function popcount(x) {
    x = x - ((x >>> 1) & 0x55555555);
    x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
    return Math.imul((x + (x >>> 4)) & 0x0F0F0F0F, 0x01010101) >>> 24;
  }
  function bitIndex(b) { return 31 - Math.clz32(b); }

  // ---------- Schwierigkeit pro Level ----------
  var TIER_NAMES = { L: 'Leicht', M: 'Mittel', S: 'Schwer', E: 'Extrem' };
  var TIER_FRAC = { L: 0, M: 0.35, S: 0.7, E: 1 };
  var TIER_PAY = { L: 6, M: 9, S: 14, E: 22 };
  var MAX_N = 30;
  var STAGES = [
    { from: 1, to: 10, n0: 5, n1: 6, iq0: 60, iq1: 100 },
    { from: 11, to: 30, n0: 5, n1: 7, iq0: 80, iq1: 130 },
    { from: 31, to: 70, n0: 6, n1: 9, iq0: 100, iq1: 170 },
    { from: 71, to: 150, n0: 7, n1: 11, iq0: 130, iq1: 220 },
    { from: 151, to: 300, n0: 9, n1: 13, iq0: 170, iq1: 280 },
    { from: 301, to: 600, n0: 11, n1: 16, iq0: 230, iq1: 380 },
    { from: 601, to: 1000, n0: 13, n1: 20, iq0: 300, iq1: 480 },
    { from: 1001, to: 2000, n0: 16, n1: 24, iq0: 380, iq1: 600 },
    { from: 2001, to: 4000, n0: 20, n1: 28, iq0: 480, iq1: 720 },
    { from: 4001, to: 8000, n0: 24, n1: 30, iq0: 600, iq1: 850 }
  ];
  var decadeCache = {};
  function decadePattern(dec) {
    if (decadeCache[dec]) return decadeCache[dec];
    var rng = mulberry32(hash2(dec, 7777));
    var pat = null;
    for (var t = 0; t < 60 && !pat; t++) {
      var a = ['L', 'L', 'L', 'M', 'M', 'M', 'S', 'S', 'E'];
      for (var i = a.length - 1; i > 0; i--) {
        var j = Math.floor(rng() * (i + 1));
        var x = a[i]; a[i] = a[j]; a[j] = x;
      }
      var ok = a[0] !== 'E' && a[0] !== 'S' && a[8] !== 'E';
      for (var k = 2; ok && k < 9; k++) if (a[k] === a[k - 1] && a[k] === a[k - 2]) ok = false;
      if (ok) pat = a.join('');
    }
    decadeCache[dec] = pat || 'LMSLMELSM';
    return decadeCache[dec];
  }
  function tierOf(level) {
    if (level <= 10) return 'LLLLMLMMSE'.charAt(level - 1);
    if (level % 10 === 0) return 'E';
    return decadePattern(Math.floor((level - 1) / 10)).charAt((level - 1) % 10);
  }
  // ---------- Zeitspiel: eigener Modus mit eigenen, kleinen Leveln ----------
  // Einmal alle 24 Stunden so viele Level wie möglich in 2, 5 oder 10 Minuten. Coins je Level plus Boni ab bestimmten Zahlen.
  // Die Level haben eigene Nummern weit hinter den normalen: TIMED.base + Tag · 200 + Platz. Alle spielen am selben Tag dieselben.
  var TIMED = {
    base: 50000000, perLevel: 20, penalty: 10, clean: 0.2, cooldown: 24 * 3600 * 1000, minPer: 3,
    modes: {
      2: { sec: 120, bonus: [[3, 40], [5, 80], [7, 150]] },
      5: { sec: 300, bonus: [[6, 80], [10, 160], [14, 300]] },
      10: { sec: 600, bonus: [[10, 120], [18, 250], [25, 500]] }
    }
  };
  function timedDay(at) { return Math.floor(at / 86400000); }
  function timedId(day, k) { return TIMED.base + (day % 20000) * 200 + Math.max(0, Math.min(199, k | 0)); }
  // erst 5×5 zum Warmwerden, dann 6×6, später 7×7 – alles ohne Raten lösbar
  function timedSize(k) { return k < 3 ? 5 : k < 9 ? 6 : 7; }
  function timedReward(mode, count, mistakes) {
    var m = TIMED.modes[mode], out = { base: 0, bonus: 0, clean: 0, total: 0, steps: [] };
    if (!m) return out;
    count = Math.max(0, Math.min(199, count | 0));
    out.base = count * TIMED.perLevel;
    m.bonus.forEach(function (b) { var hit = count >= b[0]; out.steps.push({ at: b[0], coins: b[1], hit: hit }); if (hit) out.bonus += b[1]; });
    if (count > 0 && !(mistakes | 0)) out.clean = Math.round((out.base + out.bonus) * TIMED.clean);
    out.total = out.base + out.bonus + out.clean;
    return out;
  }

  function spec(level) {
    level = Math.max(1, Math.floor(level));
    if (level >= TIMED.base) {
      var tn = timedSize((level - TIMED.base) % 200);
      return { level: level, tier: 'L', tierName: 'Zeitspiel', boss: false, n: tn, iq: 50 + tn * 6, givens: 0, lives: 3, strength: 1, pay: 0, skipCost: 500, timed: true };
    }
    var st = STAGES[STAGES.length - 1];
    for (var i = 0; i < STAGES.length; i++) if (level <= STAGES[i].to) { st = STAGES[i]; break; }
    var p = Math.min(1, (level - st.from) / (st.to - st.from));
    var tier = tierOf(level);
    var boss = level % 10 === 0;
    var mix = 0.65 * TIER_FRAC[tier] + 0.35 * p;
    var n = Math.round(st.n0 + (st.n1 - st.n0) * mix);
    if (boss) n = Math.min(MAX_N, n + 1);
    var iq = Math.round(st.iq0 + (st.iq1 - st.iq0) * mix) + (hash2(level, 99) % 7);
    if (boss) iq += 10;
    if (level > 8000) iq += Math.floor((level - 8000) / 20);
    // Vorgegebene Pandas: am Anfang oft (zum Reinkommen), dann immer seltener. Ganz hinten nur noch bei sehr großen,
    // sehr schweren Leveln (Boss oder Extrem ab 22×22). Immer genau einer. Das Level wird um ihn herum gebaut, und er ist nötig.
    var roll = hash2(level, 4242) % 100, givens = 0, chance = 0;
    if (level >= 3) {
      if (level <= 30) chance = boss ? 100 : 50;
      else if (level <= 100) chance = boss ? 100 : 30;
      else if (level <= 300) chance = boss ? 50 : tier === 'E' ? 25 : tier === 'S' ? 12 : 0;
      else if (level <= 1000) chance = boss ? 15 : tier === 'E' ? 4 : 0;
      else if (n >= 22) chance = boss ? 35 : tier === 'E' ? 12 : 0;
      if (roll < chance) givens = 1;   // immer nur ein Panda pro Level, dafür in mehr Leveln
    }
    if (givens) iq += 6 * givens;
    // Knappe Level: ab Level 12 hat etwa jedes sechste nur 2 Leben und etwa jedes zwölfte nur 1. Dafür zahlen sie mehr.
    var lr = level >= 12 ? hash2(level, 7177) % 12 : 99, lives = lr === 0 ? 1 : lr <= 2 ? 2 : 3;
    if (lives < 3 && level > 12 && hash2(level - 1, 7177) % 12 <= 2) lives = 3;   // nie zwei knappe Level direkt hintereinander
    return {
      level: level, tier: tier, tierName: TIER_NAMES[tier], boss: boss, n: n, iq: iq, givens: givens, lives: lives,
      strength: tier === 'L' || tier === 'M' ? 1 : tier === 'S' ? 2 : 3,
      pay: TIER_PAY[tier] * (boss ? 2 : 1) + (3 - lives) * 4,
      skipCost: 500
    };
  }

  // ---------- Regeln für Coins ----------
  // Ausgewogen (nachgerechnet mit einem simulierten Spieler): Ein Level bringt im Schnitt etwa 20 Coins,
  // nach Level 10 hat man rund 270 verdient, nach Level 50 rund 1.400. Tipp (100) ≈ 5 Level, Joker (250) ≈ 12 Level,
  // Extra-Leben (200) ≈ 10 Level, Skip (600) ≈ 30 Level. Ein Skip selbst bringt keine Coins.
  var RULES = {
    startCoins: 0, startJokers: 3, startHints: 3, startSkips: 1, lives: 3,
    prices: { joker: 250, hint: 100, skip: 600, life: 200, pack: 1000, hintpack: 400, bamboo: 300 },
    boostMin: 30,   // ein Bambus: 30 Minuten doppelte Coins für geschaffte Level
    bonusClean: 4, bonusNoAid: 2, lifePenalty: 2, minReward: 2,
    streakStep: 1, streakMax: 5, nameMax: 10
  };
  // Serie: Level in Folge geschafft, ohne Skip und ohne alle Leben zu verlieren. Ab dem 2. Level gibt es Extra-Coins.
  function streakBonus(streak) { return streak >= 2 ? Math.min(RULES.streakMax, (streak - 1) * RULES.streakStep) : 0; }
  function reward(sp, mistakes, aids, streak) {
    mistakes = Math.max(0, Math.min(99, mistakes | 0));
    var clean = mistakes === 0 ? RULES.bonusClean : 0;
    var noAid = aids ? 0 : RULES.bonusNoAid;
    var pen = mistakes * RULES.lifePenalty;
    var st = streakBonus(streak | 0);
    var total = Math.max(RULES.minReward, sp.pay + clean + noAid - pen) + st;
    return { base: sp.pay, clean: clean, noAid: noAid, penalty: pen, streak: st, total: total };
  }
  // ---------- Statistik, Serie und Erfolge (gleich auf Gerät und Server) ----------
  var STAT_KEYS = ['streak', 'bestStreak', 'cleanRun', 'bestClean', 'cleanTotal', 'bosses', 'extremeNoAid', 'maxN', 'playtime', 'maxCoins',
    'noAid', 'hardDone', 'hintsUsed', 'days', 'lastDay', 'earned', 'spent', 'fails', 'mistakesTotal', 'jokersUsed', 'skipped'];
  function stats(u) { var o = {}; for (var i = 0; i < STAT_KEYS.length; i++) o[STAT_KEYS[i]] = Math.max(0, Math.floor(Number(u[STAT_KEYS[i]]) || 0)); return o; }
  function touchDay(u, now) { var d = Math.floor((now || Date.now()) / 864e5); if (d !== (u.lastDay | 0)) { u.days = (u.days | 0) + 1; u.lastDay = d; } }
  // Level geschafft: Statistik fortschreiben und Coins berechnen. Ändert u direkt.
  // ---------- Panda-Style: Kosmetik für den eigenen Panda ----------
  // Aussehen als Text 'g|hut|brille|hals' (g = m oder w). Gekauftes steht in u.cos als ',id,id,'.
  function C(id, slot, name, price, col) { return { id: id, slot: slot, name: name, price: price, col: col }; }
  var COSMETICS = [
    C('party', 'hat', 'Partyhut', 300, 'purple'), C('catears', 'hat', 'Katzenohren', 600, 'black'), C('bunny', 'hat', 'Hasenohren', 700, 'white'), C('wizard', 'hat', 'Zauberhut', 1200, 'purple'), C('horns', 'hat', 'Hörner', 2000, 'pink'),
    C('ribbon', 'hat', 'Haarschleife', 200, 'pink'), C('flower', 'hat', 'Blüte', 250, 'pink'), C('cap', 'hat', 'Basecap', 300, 'teal'),
    C('beanie', 'hat', 'Bommelmütze', 350, 'pink'), C('straw', 'hat', 'Strohhut', 400, 'pink'), C('phones', 'hat', 'Kopfhörer', 450, 'purple'),
    C('headset', 'hat', 'Gaming-Headset', 500, 'green'), C('catphones', 'hat', 'Katzen-Kopfhörer', 550, 'pink'),
    C('balaclava', 'hat', 'Sturmhaube', 500, 'black'), C('tophat', 'hat', 'Zylinder', 600, 'black'), C('crown', 'hat', 'Krone', 1500, 'orange'),
    C('round', 'eyes', 'Runde Brille', 250, 'black'), C('sun', 'eyes', 'Sonnenbrille', 400, 'black'), C('heart', 'eyes', 'Herzbrille', 500, 'pink'), C('mono', 'eyes', 'Monokel', 600, 'orange'), C('eyepatch', 'eyes', 'Augenklappe', 350, 'black'), C('pixel', 'eyes', 'Pixel-Brille', 800, 'black'),
    C('bow', 'neck', 'Fliege', 200, 'purple'), C('scarf', 'neck', 'Schal', 300, 'teal'), C('chain', 'neck', 'Kette', 800, 'orange'), C('bandana', 'neck', 'Halstuch', 250, 'pink'), C('bag', 'neck', 'Umhängetasche', 600, 'black'),
    C('tee', 'body', 'T-Shirt', 250, 'teal'), C('hoodie', 'body', 'Hoodie', 400, 'purple'), C('winter', 'body', 'Winter-Hoodie', 500, 'blue'),
    C('vest', 'body', 'Panzerweste', 700, 'black'), C('suit', 'body', 'Sakko', 900, 'black'), C('tech', 'body', 'Tech-Jacke', 800, 'black'), C('shiny', 'body', 'Glanzjacke', 1400, 'black'), C('parka', 'body', 'Winterparka', 1800, 'green'), C('puffer', 'body', 'Pufferjacke', 900, 'black'),
    C('jogger', 'legs', 'Jogginghose', 300, 'black'), C('jeans', 'legs', 'Jeans', 300, 'blue'), C('suitpants', 'legs', 'Anzughose', 600, 'black'), C('cargo', 'legs', 'Cargohose', 500, 'black'),
    C('cape', 'back', 'Umhang', 2500, 'pink'), C('angel', 'back', 'Engelsflügel', 5000, 'white'), C('jetpack', 'back', 'Jetpack', 7500, 'white'), C('dragon', 'back', 'Drachenflügel', 10000, 'purple'),
    C('sparkle', 'fx', 'Glitzer', 3000, 'orange'), C('halo', 'fx', 'Heiligenschein', 5000, 'orange'), C('fire', 'fx', 'Feuer-Aura', 10000, 'orange'), C('legend', 'fx', 'Legenden-Aura', 100000, 'orange'),
    C('backpack', 'back', 'Rucksack', 900, 'gray'), C('duffel', 'back', 'Duffelbag', 1100, 'black'), C('butterfly', 'back', 'Schmetterlingsflügel', 4000, 'pink'), C('hearts', 'fx', 'Herzchen', 2000, 'pink'), C('snow', 'fx', 'Schnee', 2500, 'blue'),
    C('watch', 'wrist', 'Armbanduhr', 400, 'black'), C('smart', 'wrist', 'Smartwatch', 900, 'teal'), C('gold', 'wrist', 'Golduhr', 5000, 'orange'), C('ice', 'wrist', 'Iced-Out-Uhr', 25000, 'white'),
    C('gloves', 'hand', 'Handschuhe', 300, 'black'), C('runner', 'feet', 'Runner', 450, 'black'),
    C('sneaker', 'feet', 'Sneaker', 300, 'white'), C('boots', 'feet', 'Stiefel', 350, 'orange'), C('dress', 'feet', 'Anzugschuhe', 500, 'black')
  ];
  var COS = {}; COSMETICS.forEach(function (x) { COS[x.id] = x; });
  var SLOTS = ['hat', 'eyes', 'neck', 'body', 'legs', 'feet', 'back', 'fx', 'hand', 'wrist'];
  // Farben: jedes gekaufte Teil lässt sich kostenlos umfärben
  var COLORS = [{ id: 'black', name: 'Schwarz', hex: '#2D2942' }, { id: 'gray', name: 'Dunkelgrau', hex: '#5D5978' }, { id: 'white', name: 'Weiß', hex: '#ECE7DF' }, { id: 'pink', name: 'Rosa', hex: '#E0577A' },
    { id: 'orange', name: 'Orange', hex: '#F0A04B' }, { id: 'green', name: 'Grün', hex: '#478F3F' }, { id: 'teal', name: 'Türkis', hex: '#4FB3A9' },
    { id: 'blue', name: 'Blau', hex: '#3F6FD8' }, { id: 'purple', name: 'Lila', hex: '#8C6FE6' }];
  var COLOR = {}; COLORS.forEach(function (x) { COLOR[x.id] = x; });
  function owns(u, id) { return String(u.cos || '').indexOf(',' + id + ',') >= 0; }
  // Macht aus jedem Text ein sauberes Aussehen 'g|kopf|brille|hals|oberteil|hose|schuhe' mit 'id:farbe'.
  // Mit u: nur Gekauftes bleibt. Ohne u: nur prüfen und Farben ergänzen (für die Anzeige anderer Spieler).
  function cleanStyle(str, u) {
    var a = String(str || '').split('|'), out = [a[0] === 'w' ? 'w' : 'm'];
    SLOTS.forEach(function (slot, i) {
      var v = String(a[i + 1] || '').split(':'), it = COS[v[0]];
      out.push(!it || it.slot !== slot || (u && !owns(u, v[0])) ? '' : v[0] + ':' + (COLOR[v[1]] ? v[1] : it.col));
    });
    return out.join('|');
  }
  // Ganze Outfits: alle fehlenden Teile auf einmal, 20 % günstiger als einzeln
  var OUTFITS = [
    { id: 'roadman', name: 'Roadman', parts: { hat: 'balaclava:black', neck: 'bag:black', body: 'tech:black', legs: 'cargo:black', feet: 'runner:black', back: 'duffel:black', hand: 'gloves:black' } },
    { id: 'gentleman', name: 'Gentleman', parts: { hat: 'tophat:black', eyes: 'mono:orange', neck: 'bow:pink', body: 'suit:black', legs: 'suitpants:black', feet: 'dress:black', wrist: 'watch:black' } },
    { id: 'fee', name: 'Fee', parts: { hat: 'flower:pink', body: 'tee:pink', back: 'butterfly:pink', fx: 'sparkle:pink' } },
    { id: 'engel', name: 'Engel', parts: { body: 'hoodie:white', back: 'angel:white', fx: 'halo:orange' } },
    { id: 'teufel', name: 'Teufel', parts: { hat: 'horns:pink', neck: 'bandana:black', back: 'dragon:pink', fx: 'fire:orange' } },
    { id: 'gamer', name: 'Gamer', parts: { hat: 'headset:green', eyes: 'pixel:black', body: 'hoodie:green', legs: 'jogger:black', feet: 'sneaker:white', wrist: 'smart:green' } },
    { id: 'zauberer', name: 'Zauberer', parts: { hat: 'wizard:purple', eyes: 'round:black', back: 'cape:purple', fx: 'sparkle:orange' } },
    { id: 'winter', name: 'Winter', parts: { hat: 'beanie:blue', neck: 'scarf:pink', body: 'puffer:blue', legs: 'jeans:blue', feet: 'boots:orange', hand: 'gloves:pink', fx: 'snow:blue' } },
    { id: 'pilot', name: 'Pilot', parts: { hat: 'cap:blue', eyes: 'sun:black', body: 'vest:green', legs: 'cargo:green', feet: 'boots:black', back: 'jetpack:white' } },
    { id: 'kuschel', name: 'Kuschelkatze', parts: { hat: 'catears:pink', neck: 'bow:pink', body: 'hoodie:pink', feet: 'sneaker:pink', fx: 'hearts:pink' } }
  ];
  var OUTFIT = {}; OUTFITS.forEach(function (x) { OUTFIT[x.id] = x; });
  function outfitDeal(u, id) {
    var of = OUTFIT[id], missing = [], full = 0;
    if (!of) return null;
    Object.keys(of.parts).forEach(function (k) { var cid = of.parts[k].split(':')[0]; if (!owns(u, cid)) { missing.push(cid); full += COS[cid].price; } });
    return { missing: missing, full: full, price: Math.round(full * 0.8 / 10) * 10 };
  }
  function buyOutfit(u, id) {
    var d = outfitDeal(u, id);
    if (!d || !d.missing.length || (u.coins | 0) < d.price) return false;
    u.coins -= d.price; u.spent = (u.spent || 0) + d.price;
    d.missing.forEach(function (cid) { u.cos = (u.cos || ',') + cid + ','; });
    return true;
  }
  function buyCosmetic(u, id) {
    var it = COS[id];
    if (!it || owns(u, id) || (u.coins | 0) < it.price) return false;
    u.coins -= it.price; u.spent = (u.spent || 0) + it.price;
    u.cos = (u.cos || ',') + id + ',';
    return true;
  }

  // ---------- Bambus-Boost: doppelte Coins für geschaffte Level ----------
  // Füttern verlängert einen laufenden Boost um 30 Minuten, sonst beginnt ein neuer. at = Zeitpunkt in ms.
  function useBamboo(u, at) {
    if ((u.bamboo | 0) <= 0) return false;
    u.bamboo = (u.bamboo | 0) - 1;
    var add = RULES.boostMin * 60000;
    if (!(u.boostUntil > at)) { u.boostFrom = at; u.boostUntil = at + add; } else u.boostUntil += add;
    return true;
  }
  function boostOn(u, at) { return u.boostUntil > at && at >= (u.boostFrom || 0); }
  function progress(u, level, mistakes, aids, now) {
    var sp = spec(level), ok = (mistakes | 0) < sp.lives, clean = (mistakes | 0) === 0, st = stats(u), k;
    st.streak = ok ? st.streak + 1 : 0;
    st.bestStreak = Math.max(st.bestStreak, st.streak);
    st.cleanRun = clean ? st.cleanRun + 1 : 0;
    st.bestClean = Math.max(st.bestClean, st.cleanRun);
    if (clean) st.cleanTotal++;
    if (sp.boss) st.bosses++;
    if (sp.tier === 'E' && !aids && ok) st.extremeNoAid++;
    if (!aids) st.noAid++;
    if (sp.tier === 'S' || sp.tier === 'E') st.hardDone++;
    st.maxN = Math.max(st.maxN, sp.n);
    var rw = reward(sp, mistakes, aids, st.streak);
    rw.boost = boostOn(u, now) ? rw.total : 0;   // Bambus-Boost: alles doppelt
    rw.total += rw.boost;
    st.earned += rw.total; st.mistakesTotal += Math.max(0, mistakes | 0);
    for (k in st) u[k] = st[k];
    touchDay(u, now);
    u.coins = (u.coins | 0) + rw.total;
    u.maxCoins = Math.max(u.maxCoins | 0, u.coins);
    return rw;
  }
  function breakStreak(u) { u.streak = 0; u.cleanRun = 0; }
  var H = 3600;
  // 50 Erfolge. coins = Belohnung, die einmalig gutgeschrieben wird.
  function A(id, name, key, goal, coins, text, more) { return { id: id, name: name, key: key, goal: goal, coins: coins, text: text, more: more }; }
  var ACHIEVEMENTS = [
    A('s1', 'Erster Bambus', 'solved', 1, 5, 'Schaffe dein erstes Level.', 'Jeder Panda fängt klein an. Setz alle Pandas richtig und das erste Level ist geschafft.'),
    A('s5', 'Warmgelaufen', 'solved', 5, 5, 'Schaffe 5 Level.', 'Fünf gelöste Level. Übersprungene zählen nicht mit.'),
    A('s10', 'Bambusknabberer', 'solved', 10, 10, 'Schaffe 10 Level.', 'Zehn gelöste Level. Du hast den Dreh raus.'),
    A('s25', 'Fleißiger Panda', 'solved', 25, 15, 'Schaffe 25 Level.', '25 gelöste Level. Ab jetzt werden die Felder langsam größer.'),
    A('s50', 'Halbes Hundert', 'solved', 50, 30, 'Schaffe 50 Level.', '50 gelöste Level. Übersprungene zählen nicht mit.'),
    A('s100', 'Hundert Pandas', 'solved', 100, 50, 'Schaffe 100 Level.', '100 gelöste Level, das sind weit über 700 gesetzte Pandas.'),
    A('s250', 'Bambuswald', 'solved', 250, 100, 'Schaffe 250 Level.', '250 gelöste Level. Ein ganzer Wald voller Pandas.'),
    A('s500', 'Pandameister', 'solved', 500, 180, 'Schaffe 500 Level.', '500 gelöste Level. Nur wenige kommen so weit.'),
    A('s1000', 'Legende', 'solved', 1000, 320, 'Schaffe 1.000 Level.', 'Tausend gelöste Level. Ein echter Pandoku-Profi.'),
    A('l25', 'Unterwegs', 'level', 25, 10, 'Erreiche Level 25.', 'Erreiche Level 25. Hier zählt jedes Level, auch übersprungene.'),
    A('l100', 'Weit gekommen', 'level', 100, 50, 'Erreiche Level 100.', 'Erreiche Level 100. Ab hier warten Felder mit 11 × 11 und mehr.'),
    A('l500', 'Gipfelstürmer', 'level', 500, 200, 'Erreiche Level 500.', 'Erreiche Level 500. Die Felder sind hier schon riesig.'),
    A('c1', 'Sauber', 'cleanTotal', 1, 5, 'Schaffe ein Level ohne Fehler.', 'Kein falscher Panda, kein verlorener Bambushalm: ein Level ganz ohne Fehler.'),
    A('c10', 'Sorgfältig', 'cleanTotal', 10, 10, 'Schaffe 10 Level ohne Fehler.', 'Zehn Level ohne einen einzigen Fehler. Sie müssen nicht hintereinander sein.'),
    A('c50', 'Genau hingeschaut', 'cleanTotal', 50, 35, 'Schaffe 50 Level ohne Fehler.', '50 Level ohne Fehler, egal in welcher Reihenfolge.'),
    A('c200', 'Adlerauge', 'cleanTotal', 200, 120, 'Schaffe 200 Level ohne Fehler.', '200 fehlerfreie Level. Du übersiehst nichts.'),
    A('r3', 'Ruhige Pfote', 'bestClean', 3, 10, 'Schaffe 3 Level hintereinander ohne Fehler.', 'Drei Level am Stück, und in keinem ein Fehler. Ein Fehler setzt die Zählung zurück.'),
    A('r5', 'Konzentriert', 'bestClean', 5, 15, 'Schaffe 5 Level hintereinander ohne Fehler.', 'Fünf fehlerfreie Level am Stück.'),
    A('r10', 'Fehlerlos', 'bestClean', 10, 30, 'Schaffe 10 Level hintereinander ohne Fehler.', 'Zehn fehlerfreie Level am Stück.'),
    A('r25', 'Unfehlbar', 'bestClean', 25, 100, 'Schaffe 25 Level hintereinander ohne Fehler.', '25 fehlerfreie Level am Stück. Respekt.'),
    A('st5', 'In Fahrt', 'bestStreak', 5, 10, 'Erreiche eine Serie von 5 Leveln.', 'Schaffe 5 Level in Folge, ohne zu skippen und ohne alle Bambushalme zu verlieren.'),
    A('st10', 'Auf einer Welle', 'bestStreak', 10, 20, 'Erreiche eine Serie von 10 Leveln.', 'Zehn Level in Folge, ohne Skip und ohne alle Bambushalme zu verlieren.'),
    A('st25', 'Nicht zu stoppen', 'bestStreak', 25, 50, 'Erreiche eine Serie von 25 Leveln.', '25 Level in Folge, ohne Skip und ohne alle Bambushalme zu verlieren.'),
    A('st50', 'Dauerläufer', 'bestStreak', 50, 100, 'Erreiche eine Serie von 50 Leveln.', '50 Level in Folge, ohne Skip und ohne alle Bambushalme zu verlieren.'),
    A('st100', 'Unaufhaltsam', 'bestStreak', 100, 240, 'Erreiche eine Serie von 100 Leveln.', '100 Level in Folge. Eine echte Panda-Ausdauer.'),
    A('b1', 'Boss besiegt', 'bosses', 1, 10, 'Schaffe ein Boss-Level.', 'Jedes 10. Level ist ein Boss-Level: etwas größer und besonders schwer.'),
    A('b5', 'Boss-Jäger', 'bosses', 5, 25, 'Schaffe 5 Boss-Level.', 'Fünf Boss-Level geschafft.'),
    A('b10', 'Boss-Schreck', 'bosses', 10, 50, 'Schaffe 10 Boss-Level.', 'Zehn Boss-Level geschafft.'),
    A('b50', 'Boss der Bosse', 'bosses', 50, 180, 'Schaffe 50 Boss-Level.', '50 Boss-Level geschafft. Die Bosse fürchten dich.'),
    A('h10', 'Harte Nuss', 'hardDone', 10, 20, 'Schaffe 10 schwere oder extreme Level.', 'Zehn Level der Stufe „Schwer“ oder „Extrem“ geschafft, mit oder ohne Hilfe.'),
    A('h50', 'Knobelprofi', 'hardDone', 50, 60, 'Schaffe 50 schwere oder extreme Level.', '50 Level der Stufe „Schwer“ oder „Extrem“ geschafft.'),
    A('e1', 'Extrem stark', 'extremeNoAid', 1, 20, 'Schaffe ein extremes Level ohne Joker und Tipp.', 'Ein Level der Stufe „Extrem“, ganz ohne Joker und ohne Tipp. Nur du und die Logik.'),
    A('e10', 'Extrem-Experte', 'extremeNoAid', 10, 80, 'Schaffe 10 extreme Level ohne Joker und Tipp.', 'Zehn extreme Level ohne Joker und ohne Tipp.'),
    A('n25', 'Selbst gemacht', 'noAid', 25, 15, 'Schaffe 25 Level ohne Joker und Tipp.', '25 Level ganz ohne Joker und Tipp. Freie Tipps für vergessene X zählen nicht als Hilfe.'),
    A('n100', 'Ohne Hilfe', 'noAid', 100, 65, 'Schaffe 100 Level ohne Joker und Tipp.', '100 Level ohne Joker und ohne Tipp.'),
    A('f12', 'Großes Feld', 'maxN', 12, 15, 'Schaffe ein Feld mit 12 × 12.', 'Löse ein Level mit mindestens 12 × 12 Feldern und 12 Farben.'),
    A('f20', 'Riesenfeld', 'maxN', 20, 60, 'Schaffe ein Feld mit 20 × 20.', 'Löse ein Level mit mindestens 20 × 20 Feldern und 20 Farben.'),
    A('f30', 'Gigantisch', 'maxN', 30, 320, 'Schaffe ein Feld mit 30 × 30.', 'Löse eines der größten Felder: 30 × 30 mit 30 Farben.'),
    A('iq200', 'Kluges Köpfchen', 'bestIQ', 200, 20, 'Schaffe ein Level mit IQ 200.', 'Löse ein Level, das mit IQ 200 oder mehr bewertet ist.'),
    A('iq300', 'Superhirn', 'bestIQ', 300, 60, 'Schaffe ein Level mit IQ 300.', 'Löse ein Level mit IQ 300 oder mehr.'),
    A('iq500', 'Genie', 'bestIQ', 500, 200, 'Schaffe ein Level mit IQ 500.', 'Löse ein Level mit IQ 500 oder mehr.'),
    A('t1', 'Eine Stunde', 'playtime', H, 10, 'Spiele insgesamt eine Stunde.', 'Gezählt wird die Zeit, in der Pandoku offen ist und du spielst.'),
    A('t5', 'Gemütlicher Nachmittag', 'playtime', 5 * H, 35, 'Spiele insgesamt 5 Stunden.', 'Fünf Stunden Pandoku insgesamt.'),
    A('t24', 'Ein ganzer Tag', 'playtime', 24 * H, 140, 'Spiele insgesamt 24 Stunden.', 'Zusammengerechnet einen ganzen Tag Pandoku.'),
    A('d3', 'Wiederkehrer', 'days', 3, 5, 'Schaffe an 3 Tagen ein Level.', 'Schaffe an drei verschiedenen Tagen mindestens ein Level. Sie müssen nicht hintereinander sein.'),
    A('d7', 'Eine Woche Bambus', 'days', 7, 15, 'Schaffe an 7 Tagen ein Level.', 'Schaffe an sieben verschiedenen Tagen mindestens ein Level.'),
    A('d30', 'Treuer Panda', 'days', 30, 80, 'Schaffe an 30 Tagen ein Level.', 'Schaffe an 30 verschiedenen Tagen mindestens ein Level.'),
    A('m1000', 'Sparschwein', 'maxCoins', 1000, 15, 'Habe 1.000 Coins auf einmal.', 'Spare 1.000 Coins an. Ausgeben darfst du sie danach natürlich.'),
    A('tip1', 'Kleiner Schubs', 'hintsUsed', 1, 5, 'Nutze deinen ersten Tipp.', 'Ein Tipp zeigt dir den nächsten logischen Schritt mit Erklärung. Probier ihn einmal aus.'),
    A('a25', 'Sammler', 'achCount', 25, 100, 'Hole 25 andere Erfolge.', 'Schalte 25 der anderen Erfolge frei.')
  ];
  function claimedList(u) { return String(u.ach || '').split(',').filter(Boolean); }
  function achievements(u) {
    var got = claimedList(u);
    return ACHIEVEMENTS.map(function (a) {
      var raw = a.key === 'achCount' ? got.filter(function (id) { return id !== a.id; }).length : Number(u[a.key]) || 0;
      var claimed = got.indexOf(a.id) >= 0, have = Math.max(0, raw);
      return { id: a.id, name: a.name, text: a.text, more: a.more, goal: a.goal, coins: a.coins, have: Math.min(have, a.goal),
        done: claimed || have >= a.goal, claimed: claimed, time: a.key === 'playtime' };
    });
  }
  // Neu erreichte Erfolge abhaken und ihre Coins gutschreiben. Liefert die neuen Erfolge.
  function claimAchievements(u) {
    var out = [], more = true;
    while (more) {
      more = false;
      var list = achievements(u);
      for (var i = 0; i < list.length; i++) {
        var a = list[i];
        if (a.claimed || !a.done) continue;
        u.ach = (u.ach ? String(u.ach) : ',') + a.id + ',';
        u.coins = (u.coins | 0) + a.coins; u.earned = (u.earned | 0) + a.coins;
        u.maxCoins = Math.max(u.maxCoins | 0, u.coins);
        out.push(a); more = true;
      }
    }
    return out;
  }
  function achievementCount(u) { return claimedList(u).length; }
  // Name: höchstens 10 Zeichen, keine Steuerzeichen, kein HTML
  function cleanName(name) {
    var s = String(name == null ? '' : name).replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim();
    return Array.from(s).slice(0, RULES.nameMax).join('').trim();
  }
  function nameKey(name) { var s = cleanName(name); try { s = s.normalize('NFKC'); } catch (e) { /* alt */ } return s.toLowerCase(); }

  // ---------- Lösung eines Levels (Pandas: eine Spalte pro Zeile) ----------
  function solutionFor(level, salt) {
    var n = spec(level).n;
    var rng = mulberry32(hash2(level, 1000 + (salt | 0)));
    var cols = new Array(n), used = 0;
    function rec(r) {
      if (r === n) return true;
      var order = [];
      for (var i = 0; i < n; i++) order.push(i);
      for (var k = n - 1; k > 0; k--) {
        var j = Math.floor(rng() * (k + 1));
        var x = order[k]; order[k] = order[j]; order[j] = x;
      }
      for (var q = 0; q < n; q++) {
        var c = order[q];
        if ((used >> c) & 1) continue;
        if (r > 0 && Math.abs(c - cols[r - 1]) <= 1) continue;
        cols[r] = c; used |= 1 << c;
        if (rec(r + 1)) return true;
        used &= ~(1 << c);
      }
      return false;
    }
    rec(0);
    return cols;
  }
  var SALTS = 4;
  function isSolution(level, sol) {
    if (!Array.isArray(sol)) return false;
    var n = spec(level).n;
    if (sol.length !== n) return false;
    for (var s = 0; s < SALTS; s++) {
      var ref = solutionFor(level, s), same = true;
      for (var i = 0; i < n; i++) if (ref[i] !== sol[i]) { same = false; break; }
      if (same) return true;
    }
    return false;
  }

  // ---------- Logik-Rechner: Kandidaten als Bitmasken pro Zeile ----------
  function Solver(n) {
    this.n = n;
    this.full = n === 32 ? -1 : ((1 << n) - 1);
    this.rr = new Int32Array(n * n);   // rr[R*n + zeile] = Spalten der Farbe R in dieser Zeile
    this.reg = new Int8Array(n * n);   // Farbe je Feld, -1 = noch keine
    this.cand = new Int32Array(n);
    this.rowDone = 0; this.colDone = 0; this.regDone = 0;
    this.regRows = new Int32Array(n);
    this.regCols = new Int32Array(n);
    this.tmp = new Int32Array(n + 2); this.tmp2 = new Int32Array(n + 2);
    this.lo = new Int32Array(n); this.hi = new Int32Array(n); this.bucket = new Int32Array(n + 1);
    this.saves = [];
    this.budget = 0;
  }
  Solver.prototype.setRegions = function (reg) {
    var n = this.n;
    this.rr.fill(0);
    for (var i = 0; i < n * n; i++) {
      this.reg[i] = reg[i];
      if (reg[i] >= 0) this.rr[reg[i] * n + ((i / n) | 0)] |= 1 << (i % n);
    }
  };
  Solver.prototype.load = function (cand, rowDone, colDone, regDone) {
    this.cand.set(cand); this.rowDone = rowDone; this.colDone = colDone; this.regDone = regDone;
  };
  Solver.prototype.place = function (r, c) {
    var n = this.n, R = this.reg[r * n + c], bit = 1 << c, cand = this.cand, rr = this.rr;
    var near = ~(bit | (bit << 1) | (bit >>> 1));
    this.rowDone |= 1 << r; this.colDone |= bit; this.regDone |= 1 << R;
    for (var i = 0; i < n; i++) {
      var m = cand[i] & ~bit & ~rr[R * n + i];
      if (i === r - 1 || i === r + 1) m &= near;
      cand[i] = m;
    }
    cand[r] = 0;
  };
  // 0 = alles gut, sonst 1000+Zeile, 2000+Spalte, 3000+Farbe (hat keinen Platz mehr)
  Solver.prototype.check = function () {
    var n = this.n, cand = this.cand, rr = this.rr, cover = 0, i;
    for (i = 0; i < n; i++) {
      if ((this.rowDone >> i) & 1) continue;
      if (cand[i] === 0) return 1000 + i;
      cover |= cand[i];
    }
    var miss = this.full & ~this.colDone & ~cover;
    if (miss) return 2000 + bitIndex(miss & -miss);
    for (var R = 0; R < n; R++) {
      if ((this.regDone >> R) & 1) continue;
      var any = 0;
      for (i = 0; i < n; i++) any |= cand[i] & rr[R * n + i];
      if (!any) return 3000 + R;
    }
    return 0;
  };
  // Eingrenzen: Farbe in einer Zeile/Spalte, Zeile/Spalte in einer Farbe, k Farben in k Zeilen/Spalten
  Solver.prototype.confine = function (ranges) {
    var n = this.n, cand = this.cand, rr = this.rr, changed = false, i, j, R, m, k;
    var regRows = this.regRows, regCols = this.regCols;
    for (R = 0; R < n; R++) {
      regRows[R] = 0; regCols[R] = 0;
      if ((this.regDone >> R) & 1) continue;
      var rw = 0, cw = 0;
      for (i = 0; i < n; i++) { m = cand[i] & rr[R * n + i]; if (m) { rw |= 1 << i; cw |= m; } }
      regRows[R] = rw; regCols[R] = cw;
      if (rw && (rw & (rw - 1)) === 0) {
        i = bitIndex(rw); m = cand[i] & rr[R * n + i];
        if (m !== cand[i]) { cand[i] = m; changed = true; }
      }
      if (cw && (cw & (cw - 1)) === 0) {
        for (i = 0; i < n; i++) {
          k = cand[i] & (~cw | rr[R * n + i]);
          if (k !== cand[i]) { cand[i] = k; changed = true; }
        }
      }
    }
    for (i = 0; i < n; i++) {
      m = cand[i];
      if (!m) continue;
      R = this.reg[i * n + bitIndex(m & -m)];
      if ((m & ~rr[R * n + i]) === 0) {
        for (j = 0; j < n; j++) {
          if (j === i) continue;
          k = cand[j] & ~rr[R * n + j];
          if (k !== cand[j]) { cand[j] = k; changed = true; }
        }
      }
    }
    for (var c = 0; c < n; c++) {
      if ((this.colDone >> c) & 1) continue;
      var bit = 1 << c, first = -1, one = true;
      for (i = 0; i < n && one; i++) {
        if (!(cand[i] & bit)) continue;
        R = this.reg[i * n + c];
        if (first < 0) first = R; else if (R !== first) one = false;
      }
      if (one && first >= 0) {
        for (j = 0; j < n; j++) {
          k = cand[j] & ~(rr[first * n + j] & ~bit);
          if (k !== cand[j]) { cand[j] = k; changed = true; }
        }
      }
    }
    if (!ranges) return changed ? 1 : 0;
    // k Farben in k Zeilen (dann dasselbe für Spalten). Schnelle Zählung über die
    // erste/letzte Linie jeder Farbe, die genaue Maske nur wenn die Regel greift.
    var lessMax = this.tmp, moreMin = this.tmp2, lo = this.lo, hi = this.hi;
    for (var pass = 0; pass < 2; pass++) {
      var sets = pass === 0 ? regRows : regCols;
      var doneMask = pass === 0 ? this.rowDone : this.colDone;
      var undone = popcount(this.full & ~doneMask), live = 0, a, b;
      for (i = 0; i <= n; i++) { lessMax[i] = 0; moreMin[i] = 0; }
      for (R = 0; R < n; R++) {
        var set = sets[R];
        if (!set) { lo[R] = -1; continue; }
        live++;
        lo[R] = bitIndex(set & -set); hi[R] = bitIndex(set);
        lessMax[hi[R] + 1]++;      // zählt Farben, deren letzte Linie < x ist (nach Aufsummieren)
        moreMin[lo[R]]++;          // zählt Farben, deren erste Linie > x ist (nach Aufsummieren)
      }
      for (i = 1; i <= n; i++) lessMax[i] += lessMax[i - 1];
      for (i = n - 1; i >= 0; i--) moreMin[i] += moreMin[i + 1];
      var bucket = this.bucket;
      for (a = 0; a < n; a++) {
        for (i = 0; i < n; i++) bucket[i] = 0;
        for (R = 0; R < n; R++) if (lo[R] >= a) bucket[hi[R]]++;
        var inside = bucket[a];
        for (b = a + 1; b < n; b++) {
          inside += bucket[b];
          var all = ((1 << (b + 1)) - 1) & ~((1 << a) - 1);
          k = popcount(all & ~doneMask);
          if (k < 2 || k >= undone) continue;
          var touch = live - lessMax[a] - moreMin[b + 1];
          if (touch < k || inside > k) return -1;
          if (inside === touch || (inside !== k && touch !== k)) continue;
          var insideMask = 0, touchMask = 0;
          for (R = 0; R < n; R++) {
            if (lo[R] < 0) continue;
            if (lo[R] >= a && hi[R] <= b) insideMask |= 1 << R;
            if (hi[R] >= a && lo[R] <= b) touchMask |= 1 << R;
          }
          for (i = 0; i < n; i++) {
            if (!cand[i]) continue;
            var inM = 0, tM = 0;
            for (R = 0; R < n; R++) {
              if ((insideMask >> R) & 1) inM |= rr[R * n + i];
              if ((touchMask >> R) & 1) tM |= rr[R * n + i];
            }
            m = cand[i];
            if (pass === 0) {
              var rowIn = i >= a && i <= b;
              if (inside === k && rowIn) m &= inM;
              if (touch === k && !rowIn) m &= ~tM;
            } else {
              if (inside === k) m = (m & ~all) | (m & all & inM);
              if (touch === k) m &= ~(tM & ~all);
            }
            if (m !== cand[i]) { cand[i] = m; changed = true; }
          }
        }
      }
    }
    return changed ? 1 : 0;
  };
  // Stufe 1: direkte Folgen. 2: + erzwungene Felder. 3: + Eingrenzen. 4: + Bereiche.
  Solver.prototype.propagate = function (strength) {
    var f = this.check();
    if (f) return f;
    if (strength < 2) return 0;
    var n = this.n, cand = this.cand, rr = this.rr, i, c, R;
    for (;;) {
      var changed = false;
      for (i = 0; i < n; i++) {
        if ((this.rowDone >> i) & 1) continue;
        var m = cand[i];
        if (m && (m & (m - 1)) === 0) {
          this.place(i, bitIndex(m));
          f = this.check(); if (f) return f;
          changed = true;
        }
      }
      for (c = 0; c < n; c++) {
        if ((this.colDone >> c) & 1) continue;
        var cnt = 0, row = -1, bit = 1 << c;
        for (i = 0; i < n; i++) if (cand[i] & bit) { cnt++; row = i; }
        if (cnt === 1) {
          this.place(row, c);
          f = this.check(); if (f) return f;
          changed = true;
        }
      }
      for (R = 0; R < n; R++) {
        if ((this.regDone >> R) & 1) continue;
        var total = 0, lr = -1, lm = 0;
        for (i = 0; i < n && total < 2; i++) {
          var mm = cand[i] & rr[R * n + i];
          if (mm) { total += popcount(mm); lr = i; lm = mm; }
        }
        if (total === 1) {
          this.place(lr, bitIndex(lm));
          f = this.check(); if (f) return f;
          changed = true;
        }
      }
      if (strength >= 3) {
        var cf = this.confine(strength >= 4);
        if (cf < 0) return 4000;
        if (cf) { f = this.check(); if (f) return f; changed = true; }
      }
      if (!changed) break;
    }
    return 0;
  };
  // Annahme "Panda auf (r,c)": liefert 0 oder den Widerspruch
  Solver.prototype.hyp = function (base, r, c, strength) {
    this.cand.set(base.cand);
    this.rowDone = base.rowDone; this.colDone = base.colDone; this.regDone = base.regDone;
    this.place(r, c);
    return this.propagate(strength);
  };
  // Tiefensuche: 1 = Lösung gefunden, 0 = keine, -1 = abgebrochen
  Solver.prototype.search = function (depth) {
    var n = this.n, cand = this.cand, i;
    if (this.rowDone === this.full) return 1;
    if (--this.budget < 0) return -1;
    var best = -1, bestCnt = 99;
    for (i = 0; i < n; i++) {
      if ((this.rowDone >> i) & 1) continue;
      var pc = popcount(cand[i]);
      if (pc < bestCnt) { bestCnt = pc; best = i; }
    }
    var save = this.saves[depth] || (this.saves[depth] = new Int32Array(n + 3));
    save.set(cand); save[n] = this.rowDone; save[n + 1] = this.colDone; save[n + 2] = this.regDone;
    var m = save[best];
    while (m) {
      var bit = m & -m; m ^= bit;
      this.place(best, bitIndex(bit));
      if (!this.propagate(2)) {
        var res = this.search(depth + 1);
        if (res) return res;
      }
      cand.set(save.subarray(0, n));
      this.rowDone = save[n]; this.colDone = save[n + 1]; this.regDone = save[n + 2];
    }
    return 0;
  };
  Solver.prototype.count = function (depth, limit) {
    var n = this.n, cand = this.cand, i;
    if (this.rowDone === this.full) return 1;
    var best = -1, bestCnt = 99;
    for (i = 0; i < n; i++) {
      if ((this.rowDone >> i) & 1) continue;
      var pc = popcount(cand[i]);
      if (pc < bestCnt) { bestCnt = pc; best = i; }
    }
    var save = this.saves[depth] || (this.saves[depth] = new Int32Array(n + 3));
    save.set(cand); save[n] = this.rowDone; save[n + 1] = this.colDone; save[n + 2] = this.regDone;
    var m = save[best], total = 0;
    while (m && total < limit) {
      var bit = m & -m; m ^= bit;
      this.place(best, bitIndex(bit));
      if (!this.propagate(4)) total += this.count(depth + 1, limit - total);
      cand.set(save.subarray(0, n));
      this.rowDone = save[n]; this.colDone = save[n + 1]; this.regDone = save[n + 2];
    }
    return total;
  };
  function countSolutions(n, reg, limit, givens, sol) {
    var s = new Solver(n);
    s.setRegions(reg);
    for (var i = 0; i < n; i++) s.cand[i] = s.full;
    if (givens) for (i = 0; i < givens.length; i++) {
      var g = givens[i];
      if (!((s.cand[g] >> sol[g]) & 1)) return 0;
      s.place(g, sol[g]);
    }
    return s.count(0, limit || 2);
  }

  // ---------- Farbbereiche wachsen lassen (Lösung bleibt eindeutig) ----------
  // Ein Feld kommt nur zu einer Farbe, wenn "Panda dieser Farbe auf diesem Feld"
  // nachweislich unmöglich ist. So entsteht nie eine zweite Lösung, und jedes
  // Level bleibt mit denselben Schlüssen lösbar, mit denen es gebaut wurde.
  function grow(n, sol, sp, rng, attempt, givens) {
    givens = givens || [];
    var N2 = n * n, s = new Solver(n), reg = s.reg, rr = s.rr, i, R;
    reg.fill(-1);
    var asg = new Int32Array(n), size = new Int32Array(n), app = new Int32Array(n);
    var refused = new Int32Array(N2), seed = new Int32Array(n);
    // Schwer/Extrem: gleich große Farben. Bei großen Feldern nur in den ersten Versuchen, sonst dauert der Bau zu lange.
    var a12 = attempt % 12;
    var even = (sp.tier === 'S' || sp.tier === 'E') && attempt < (n < 16 ? 99 : n < 22 ? 3 : 1);
    for (R = 0; R < n; R++) {
      var cell = R * n + sol[R];
      seed[R] = cell;
      reg[cell] = R; rr[R * n + R] |= 1 << sol[R]; asg[R] |= 1 << sol[R]; size[R] = 1;
      var x = rng();
      app[R] = even ? 300 + Math.floor(x * 700) : 40 + Math.floor(x * x * 960);
    }
    var tinyShare = sp.tier === 'L' ? 0.24 : sp.tier === 'M' ? 0.12 : sp.tier === 'S' ? 0.04 : 0;
    for (R = 0; R < n; R++) if (rng() < tinyShare) app[R] = 2;
    var hi = (sp.tier === 'L' || sp.tier === 'M' ? 2 : sp.tier === 'S' ? 3 : 4) + (a12 >= 5 ? 1 : 0);
    if (hi > 4) hi = 4;
    var useSearch = a12 >= 9 && n < 16;
    var base = { cand: asg, rowDone: 0, colDone: 0, regDone: 0 };
    // Mit Vorgaben: geprüft wird immer gegen den Stand, in dem die vorgegebenen Pandas schon sitzen
    var gb = givens.length ? { cand: new Int32Array(n), rowDone: 0, colDone: 0, regDone: 0 } : base;
    function givenBase() {
      s.load(asg, 0, 0, 0);
      for (var q = 0; q < givens.length; q++) s.place(givens[q], sol[givens[q]]);
      gb.cand.set(s.cand); gb.rowDone = s.rowDone; gb.colDone = s.colDone; gb.regDone = s.regDone;
    }
    var left = N2 - n, nbm = new Int32Array(N2), wts = new Int32Array(N2), regW = new Int32Array(n);
    var NBW = [1, 1, 6, 40, 300];
    var kicks = 0, maxKicks = 20 + n * 2, hardAdds = 0, maxStrength = 0;
    var seen = new Uint8Array(N2), queue = new Int32Array(N2);
    function unassign(ci) {
      var R0 = reg[ci], r0 = (ci / n) | 0;
      reg[ci] = -1; rr[R0 * n + r0] &= ~(1 << (ci % n)); asg[r0] &= ~(1 << (ci % n)); size[R0]--; left++;
    }
    function kick() {
      var un = [];
      for (var q = 0; q < N2; q++) if (reg[q] < 0) un.push(q);
      var c0 = un[Math.floor(rng() * un.length)], r0 = (c0 / n) | 0, k0 = c0 % n;
      var rad = 1 + (kicks % 3 === 2 ? 1 : 0);
      for (var dr = -rad; dr <= rad; dr++) for (var dc = -rad; dc <= rad; dc++) {
        var r1 = r0 + dr, c1 = k0 + dc;
        if (r1 < 0 || c1 < 0 || r1 >= n || c1 >= n) continue;
        var q1 = r1 * n + c1;
        if (reg[q1] >= 0 && seed[reg[q1]] !== q1) unassign(q1);
      }
      // Farben müssen zusammenhängen: abgetrennte Felder wieder freigeben
      seen.fill(0);
      var head = 0, tail = 0;
      for (var R1 = 0; R1 < n; R1++) { queue[tail++] = seed[R1]; seen[seed[R1]] = 1; }
      while (head < tail) {
        var cur = queue[head++], cr = (cur / n) | 0, cc = cur % n, Rc = reg[cur];
        if (cr > 0 && !seen[cur - n] && reg[cur - n] === Rc) { seen[cur - n] = 1; queue[tail++] = cur - n; }
        if (cr < n - 1 && !seen[cur + n] && reg[cur + n] === Rc) { seen[cur + n] = 1; queue[tail++] = cur + n; }
        if (cc > 0 && !seen[cur - 1] && reg[cur - 1] === Rc) { seen[cur - 1] = 1; queue[tail++] = cur - 1; }
        if (cc < n - 1 && !seen[cur + 1] && reg[cur + 1] === Rc) { seen[cur + 1] = 1; queue[tail++] = cur + 1; }
      }
      for (q = 0; q < N2; q++) if (reg[q] >= 0 && !seen[q]) unassign(q);
      refused.fill(0);
    }
    while (left > 0) {
      var total = 0;
      for (R = 0; R < n; R++) regW[R] = Math.floor((app[R] * 256) / (even ? (size[R] + 2) * (size[R] + 2) : size[R] + 3)) + 1;
      for (i = 0; i < N2; i++) {
        nbm[i] = 0; wts[i] = 0;
        if (reg[i] >= 0) continue;
        var r = (i / n) | 0, c = i % n, m = 0, na = 0;
        if (r > 0) { if (reg[i - n] >= 0) { m |= 1 << reg[i - n]; na++; } } else na++;
        if (r < n - 1) { if (reg[i + n] >= 0) { m |= 1 << reg[i + n]; na++; } } else na++;
        if (c > 0) { if (reg[i - 1] >= 0) { m |= 1 << reg[i - 1]; na++; } } else na++;
        if (c < n - 1) { if (reg[i + 1] >= 0) { m |= 1 << reg[i + 1]; na++; } } else na++;
        m &= ~refused[i];
        if (!m) continue;
        nbm[i] = m;
        var best = 0, mm = m;
        while (mm) { var b = mm & -mm; mm ^= b; var w = regW[bitIndex(b)]; if (w > best) best = w; }
        wts[i] = NBW[na] * (1 + (best >> 5));
        total += wts[i];
      }
      if (total === 0) {
        if (++kicks > maxKicks) return null;
        kick();
        continue;
      }
      var pick = Math.floor(rng() * total), chosen = -1;
      for (i = 0; i < N2; i++) { if (wts[i]) { if (pick < wts[i]) { chosen = i; break; } pick -= wts[i]; } }
      // Farbe wählen (nach Gewicht)
      var opts = nbm[chosen], sum = 0;
      mm = opts;
      while (mm) { b = mm & -mm; mm ^= b; sum += regW[bitIndex(b)]; }
      pick = Math.floor(rng() * sum);
      mm = opts; R = -1;
      while (mm) { b = mm & -mm; mm ^= b; R = bitIndex(b); if (pick < regW[R]) break; pick -= regW[R]; }
      var cr2 = (chosen / n) | 0, cc2 = chosen % n, cbit = 1 << cc2, rb = 1 << R;
      reg[chosen] = R; rr[R * n + cr2] |= cbit; asg[cr2] |= cbit;
      var okAt;
      if (givens.length) { givenBase(); okAt = !((gb.cand[cr2] >> cc2) & 1) ? 1 : s.hyp(gb, cr2, cc2, hi) ? hi : 0; }
      else okAt = s.hyp(base, cr2, cc2, hi) ? hi : 0;
      if (!okAt && useSearch) {
        s.hyp(gb, cr2, cc2, 4);
        s.budget = 3000;
        if (s.search(0) === 0) { okAt = 5; hardAdds++; }
      }
      if (okAt) { size[R]++; left--; if (okAt > maxStrength) maxStrength = okAt; }
      else { reg[chosen] = -1; rr[R * n + cr2] &= ~cbit; asg[cr2] &= ~cbit; refused[chosen] |= rb; }
    }
    return { reg: reg, strength: maxStrength, hardAdds: hardAdds, kicks: kicks };
  }

  // Welche Zeilen bekommen einen vorgegebenen Panda? Eher in der Mitte des Feldes, nicht nebeneinander.
  function pickGivens(n, k, rng) {
    var out = [], lo = Math.floor(n * 0.2), hi = Math.ceil(n * 0.8) - 1, tries = 0;
    while (out.length < k && tries++ < 60) {
      var r = lo + Math.floor(rng() * (hi - lo + 1)), ok = true;
      for (var j = 0; j < out.length; j++) if (Math.abs(out[j] - r) < 2) ok = false;
      if (ok) out.push(r);
    }
    return out.sort(function (a, b) { return a - b; });
  }
  function generate(level) {
    var sp = spec(level), n = sp.n, spare = null;
    for (var att = 0; att < SALTS * 12; att++) {
      var salt = Math.floor(att / 12);
      var sol = solutionFor(level, salt);
      var rng = mulberry32(hash2(level * 31 + att, 0xABCDEF));
      var givens = sp.givens ? pickGivens(n, sp.givens, mulberry32(hash2(level * 17 + att, 0x5EED))) : [];
      var res = grow(n, sol, sp, rng, att, givens);
      if (!res) continue;
      var reg = Array.prototype.slice.call(res.reg);
      var out = { v: VERSION, level: level, n: n, reg: reg, sol: sol, givens: givens,
        attempt: att, strength: res.strength, hardAdds: res.hardAdds, kicks: res.kicks };
      if (!givens.length) return out;
      if (countSolutions(n, reg, 2, givens, sol) !== 1) continue;
      // Die Vorgabe soll nötig sein: ohne sie gäbe es mehr als eine Lösung
      if (countSolutions(n, reg, 2) > 1) return out;
      if (!spare) spare = out;
      if (att >= 5) return spare;
    }
    if (spare) return spare;
    // Notfall (praktisch nie): eine große Farbe, alle anderen bestehen nur aus ihrem Panda-Feld
    var sol0 = solutionFor(level, 0), reg0 = [];
    for (var i = 0; i < n * n; i++) reg0.push(0);
    for (var r = 1; r < n; r++) reg0[r * n + sol0[r]] = r;
    return { v: VERSION, level: level, n: n, reg: reg0, sol: sol0, givens: [], attempt: -1, strength: 0, hardAdds: 0, kicks: 0 };
  }

  // „Gut erkannt“: Hat der Spieler ein X gesetzt, das man nur mit Nachdenken findet?
  // Ja, wenn ein Panda auf diesem Feld einer Farbe, Zeile oder Spalte den letzten freien Platz nehmen würde,
  // das Feld aber nicht schon offensichtlich durch einen gesetzten Panda gesperrt ist.
  // Liefert { what: 'Farbe'|'Zeile'|'Spalte', cells: [...] } oder null.
  function smartX(n, reg, sol, blocked, queens, cell) {
    var s = new Solver(n), i, c, m;
    s.setRegions(reg);
    for (i = 0; i < n; i++) if (blocked[i * n + sol[i]] && i * n + sol[i] !== cell) return null;   // eigene X schon falsch: lieber nichts sagen
    for (i = 0; i < n; i++) { m = 0; for (c = 0; c < n; c++) if (!blocked[i * n + c] || i * n + c === cell) m |= 1 << c; s.cand[i] = m; }
    for (i = 0; i < queens.length; i++) s.place((queens[i] / n) | 0, queens[i] % n);
    var r = (cell / n) | 0, cc = cell % n;
    if (!((s.cand[r] >> cc) & 1)) return null;           // ohnehin gesperrt
    var base = { cand: new Int32Array(s.cand), rowDone: s.rowDone, colDone: s.colDone, regDone: s.regDone }, keep = base.cand;
    var f = s.hyp(base, r, cc, 1);
    if (!f) return null;
    var out = [], k, what;
    if (f >= 3000) { what = 'Farbe'; for (k = 0; k < n * n; k++) if (reg[k] === f - 3000 && ((keep[(k / n) | 0] >> (k % n)) & 1)) out.push(k); }
    else if (f >= 2000) { what = 'Spalte'; for (k = 0; k < n; k++) if ((keep[k] >> (f - 2000)) & 1) out.push(k * n + f - 2000); }
    else { what = 'Zeile'; for (k = 0; k < n; k++) if ((keep[f - 1000] >> k) & 1) out.push((f - 1000) * n + k); }
    // Hat die Gruppe nur noch ein Feld, ist das kein Kunststück: Dort gehört einfach der Panda hin
    return out.length >= 2 ? { what: what, cells: out } : null;
  }

  // Fingerabdruck eines Levels: gleiche Farbfelder ergeben überall denselben Code
  function fingerprint(n, reg, givens) {
    var h = 2166136261 ^ n, i;
    for (i = 0; i < reg.length; i++) { h ^= reg[i] + 1; h = Math.imul(h, 16777619); }
    for (i = 0; givens && i < givens.length; i++) { h ^= 1000 + givens[i]; h = Math.imul(h, 16777619); }
    return ('0000000' + (h >>> 0).toString(16)).slice(-8);
  }

  // ---------- Tipps: nächster logischer Schritt aus dem aktuellen Stand ----------
  // blocked: 1 = dort steht ein X vom Spieler. queens: Liste der Felder mit Panda.
  var WEIGHTS = { fixx: 0, single: 1, line: 3, range: 6, kill: 5, chain: 12, deep: 25, reveal: 60 };
  function cellsOfMask(n, row, mask, out) {
    while (mask) { var b = mask & -mask; mask ^= b; out.push(row * n + bitIndex(b)); }
    return out;
  }
  function hint(n, reg, sol, blocked, queens) {
    var s = new Solver(n), i, R, c, m, cells;
    s.setRegions(reg);
    var has = new Uint8Array(n);
    for (i = 0; i < queens.length; i++) has[(queens[i] / n) | 0] = 1;
    for (i = 0; i < n; i++) {
      if (!has[i] && blocked[i * n + sol[i]]) {
        return { kind: 'fixx', weight: 0, place: -1, elim: [], unfix: [i * n + sol[i]], focus: [i * n + sol[i]],
          text: 'Dieses X ist falsch, hier kann noch ein Panda hin. Nimm es wieder weg.' };
      }
    }
    for (i = 0; i < n; i++) {
      m = 0;
      for (c = 0; c < n; c++) if (!blocked[i * n + c]) m |= 1 << c;
      s.cand[i] = m;
    }
    for (i = 0; i < queens.length; i++) s.place((queens[i] / n) | 0, queens[i] % n);
    var base = { cand: new Int32Array(s.cand), rowDone: s.rowDone, colDone: s.colDone, regDone: s.regDone };
    var cand = base.cand, rr = s.rr, full = s.full;
    function regionCells(R2) { var o = []; for (var q = 0; q < n * n; q++) if (reg[q] === R2 && ((cand[(q / n) | 0] >> (q % n)) & 1)) o.push(q); return o; }
    function rowCells(r) { return cellsOfMask(n, r, cand[r], []); }
    function colCells(c2) { var o = []; for (var q = 0; q < n; q++) if ((cand[q] >> c2) & 1) o.push(q * n + c2); return o; }
    function done(kind, place, elim, focus, text) {
      return { kind: kind, weight: WEIGHTS[kind], place: place, elim: elim, unfix: [], focus: focus, text: text };
    }
    // 1. nur noch ein Feld frei
    for (R = 0; R < n; R++) {
      if ((base.regDone >> R) & 1) continue;
      cells = regionCells(R);
      if (cells.length === 1) return done('single', cells[0], [], cells, 'In dieser Farbe ist nur noch ein Feld frei. Da kommt ihr Panda hin.');
    }
    for (i = 0; i < n; i++) {
      if ((base.rowDone >> i) & 1) continue;
      if (popcount(cand[i]) === 1) return done('single', i * n + bitIndex(cand[i]), [], rowCells(i), 'In dieser Zeile ist nur noch ein Feld frei. Da kommt der Panda hin.');
    }
    for (c = 0; c < n; c++) {
      if ((base.colDone >> c) & 1) continue;
      cells = colCells(c);
      if (cells.length === 1) return done('single', cells[0], [], cells, 'In dieser Spalte ist nur noch ein Feld frei. Da kommt der Panda hin.');
    }
    // 2. Farbe in einer Linie / Linie in einer Farbe
    var regRows = [], regCols = [];
    for (R = 0; R < n; R++) {
      var rw = 0, cw = 0;
      if (!((base.regDone >> R) & 1)) for (i = 0; i < n; i++) { m = cand[i] & rr[R * n + i]; if (m) { rw |= 1 << i; cw |= m; } }
      regRows.push(rw); regCols.push(cw);
    }
    var elim;
    for (R = 0; R < n; R++) {
      rw = regRows[R]; cw = regCols[R];
      if (rw && (rw & (rw - 1)) === 0) {
        i = bitIndex(rw);
        elim = cellsOfMask(n, i, cand[i] & ~rr[R * n + i], []);
        if (elim.length) return done('line', -1, elim, regionCells(R), 'Diese Farbe passt nur noch in diese Zeile. Ihr Panda sitzt also hier, der Rest der Zeile bekommt ein X.');
      }
      if (cw && (cw & (cw - 1)) === 0) {
        elim = [];
        for (i = 0; i < n; i++) if ((cand[i] & cw) && !(rr[R * n + i] & cw)) elim.push(i * n + bitIndex(cw));
        if (elim.length) return done('line', -1, elim, regionCells(R), 'Diese Farbe passt nur noch in diese Spalte. Ihr Panda sitzt also hier, der Rest der Spalte bekommt ein X.');
      }
    }
    for (i = 0; i < n; i++) {
      m = cand[i];
      if (!m) continue;
      R = reg[i * n + bitIndex(m & -m)];
      if ((m & ~rr[R * n + i]) === 0) {
        elim = [];
        for (var j = 0; j < n; j++) if (j !== i) cellsOfMask(n, j, cand[j] & rr[R * n + j], elim);
        if (elim.length) return done('line', -1, elim, rowCells(i), 'In dieser Zeile ist nur noch eine Farbe frei. Ihr Panda sitzt also hier, der Rest der Farbe bekommt ein X.');
      }
    }
    for (c = 0; c < n; c++) {
      if ((base.colDone >> c) & 1) continue;
      var bit = 1 << c, first = -1, one = true;
      for (i = 0; i < n; i++) if (cand[i] & bit) { if (first < 0) first = reg[i * n + c]; else if (reg[i * n + c] !== first) one = false; }
      if (one && first >= 0) {
        elim = [];
        for (i = 0; i < n; i++) cellsOfMask(n, i, cand[i] & rr[first * n + i] & ~bit, elim);
        if (elim.length) return done('line', -1, elim, colCells(c), 'In dieser Spalte ist nur noch eine Farbe frei. Ihr Panda sitzt also hier, der Rest der Farbe bekommt ein X.');
      }
    }
    // 3. k Farben in k Zeilen/Spalten (kleinste Gruppen zuerst)
    function ranges(isRow) {
      var doneMask = isRow ? base.rowDone : base.colDone, sets = isRow ? regRows : regCols;
      var undone = popcount(full & ~doneMask), word = isRow ? 'Zeilen' : 'Spalten';
      for (var len = 2; len < n; len++) {
        for (var a = 0; a + len - 1 < n; a++) {
          var b2 = a + len - 1;
          var all = ((1 << (b2 + 1)) - 1) & ~((1 << a) - 1);
          var mask = all & ~doneMask, k = popcount(mask);
          if (k < 2 || k >= undone) continue;
          var inside = [], touch = [];
          for (var R3 = 0; R3 < n; R3++) {
            var set = sets[R3];
            if (!set) continue;
            if ((set & ~all) === 0) inside.push(R3);
            if (set & mask) touch.push(R3);
          }
          var el = [], fo = [], q, cr, cc, inR;
          if (inside.length === k) {
            for (q = 0; q < n * n; q++) {
              cr = (q / n) | 0; cc = q % n;
              if (!((cand[cr] >> cc) & 1)) continue;
              inR = inside.indexOf(reg[q]) >= 0;
              if (inR) fo.push(q);
              else if ((all >> (isRow ? cr : cc)) & 1) el.push(q);
            }
            if (el.length) return done('range', -1, el, fo, 'Diese ' + k + ' Farben passen nur in diese ' + k + ' ' + word + '. Für andere Farben ist dort kein Platz: Setz X.');
          }
          if (touch.length === k) {
            el = []; fo = [];
            for (q = 0; q < n * n; q++) {
              cr = (q / n) | 0; cc = q % n;
              if (!((cand[cr] >> cc) & 1)) continue;
              var inRange = (all >> (isRow ? cr : cc)) & 1;
              if (inRange) fo.push(q);
              else if (touch.indexOf(reg[q]) >= 0) el.push(q);
            }
            if (el.length) return done('range', -1, el, fo, 'In diesen ' + k + ' ' + word + ' sind nur noch ' + k + ' Farben frei. Ihre Pandas sitzen hier, außerhalb bekommen sie ein X.');
          }
        }
      }
      return null;
    }
    var rg = ranges(true) || ranges(false);
    if (rg) return rg;
    // 4.–6. Annahme: "Stünde hier ein Panda, ginge es nicht mehr auf"
    for (var strength = 1; strength <= 4; strength++) {
      if (strength === 3) continue;
      for (i = 0; i < n; i++) {
        m = cand[i];
        while (m) {
          var b3 = m & -m; m ^= b3; c = bitIndex(b3);
          if (sol[i] === c) continue;
          var f = s.hyp(base, i, c, strength);
          if (!f) continue;
          var cell = i * n + c, focus = [], what = 'einer Farbe';
          if (strength === 1) {
            if (f >= 3000) { focus = regionCells(f - 3000); what = 'dieser Farbe'; }
            else if (f >= 2000) { focus = colCells(f - 2000); what = 'dieser Spalte'; }
            else { focus = rowCells(f - 1000); what = 'dieser Zeile'; }
            return done('kill', -1, [cell], focus, 'Ein Panda hier würde ' + what + ' den letzten Platz nehmen. Also: X.');
          }
          if (strength === 2) return done('chain', -1, [cell], [], 'Denk es kurz durch: Mit einem Panda hier geht es ein paar Züge später nicht mehr auf. Also: X.');
          return done('deep', -1, [cell], [], 'Ein Panda hier nimmt später einer Farbe den ganzen Platz weg. Also: X.');
        }
      }
    }
    // 7. Notlösung
    for (i = 0; i < n; i++) {
      m = cand[i] & ~(1 << sol[i]);
      if (m) return done('reveal', -1, [i * n + bitIndex(m & -m)], [], 'Hier sitzt kein Panda. Setz ein X.');
    }
    return null;
  }
  // Schwierigkeit messen: Level nur mit Tipps durchspielen (für Tests)
  function rate(lv) {
    var n = lv.n, blocked = new Uint8Array(n * n), queens = (lv.givens || []).map(function (g) { return g * n + lv.sol[g]; }), score = 0, kinds = {}, steps = 0;
    while (queens.length < n && steps < 5000) {
      var h = hint(n, lv.reg, lv.sol, blocked, queens);
      if (!h) break;
      steps++; score += h.weight; kinds[h.kind] = (kinds[h.kind] || 0) + 1;
      if (h.place >= 0) queens.push(h.place);
      for (var i = 0; i < h.elim.length; i++) blocked[h.elim[i]] = 1;
    }
    return { solved: queens.length === n, score: score, kinds: kinds, steps: steps };
  }

  return {
    VERSION: VERSION, RULES: RULES, TIER_NAMES: TIER_NAMES, MAX_N: MAX_N,
    streakBonus: streakBonus, progress: progress, claimAchievements: claimAchievements, touchDay: touchDay, breakStreak: breakStreak, stats: stats, STAT_KEYS: STAT_KEYS,
    ACHIEVEMENTS: ACHIEVEMENTS, achievements: achievements, achievementCount: achievementCount, cleanName: cleanName, nameKey: nameKey,
    spec: spec, reward: reward, solutionFor: solutionFor, isSolution: isSolution,
    TIMED: TIMED, timedDay: timedDay, timedId: timedId, timedReward: timedReward,
    useBamboo: useBamboo, boostOn: boostOn, COSMETICS: COSMETICS, COS: COS, SLOTS: SLOTS, COLORS: COLORS, owns: owns, cleanStyle: cleanStyle, buyCosmetic: buyCosmetic, OUTFITS: OUTFITS, OUTFIT: OUTFIT, outfitDeal: outfitDeal, buyOutfit: buyOutfit, generate: generate, fingerprint: fingerprint, smartX: smartX, hint: hint, rate: rate, countSolutions: countSolutions
  };
});
