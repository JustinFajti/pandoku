/* Pandoku – Oberfläche, Spielablauf, Speichern im Browser und Abgleich mit dem Server. */
(function () {
  'use strict';
  var E = window.PandokuEngine, RULES = E.RULES;
  // Spielversion: Build 73 wird zu 0.7.3, Build 100 zu 1.0.0. Bei jeder neuen Version hier und in sw.js (pandoku-vNN) erhöhen.
  var BUILD = 89;
  function versionText(b) { return Math.floor(b / 100) + '.' + (Math.floor(b / 10) % 10) + '.' + (b % 10); }
  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };
  var icon = function (id) { return '<svg><use href="#' + id + '"/></svg>'; };
  var fmt = function (x) { return (x < 0 ? '−' : '') + String(Math.abs(x)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  // ---------- Speichern im Browser (mit Ersatz, falls der Browser es verbietet) ----------
  var memStore = {};
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v == null ? (k in memStore ? memStore[k] : d) : JSON.parse(v); } catch (e) { return k in memStore ? memStore[k] : d; } },
    set: function (k, v) { memStore[k] = v; try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* voll oder gesperrt */ } }
  };
  var prefs = store.get('pandoku.prefs', { sound: true, vibe: true, music: true });
  if (!prefs.theme) prefs.theme = 'system';
  // ---------- Darstellung: System (Standard), Hell oder Dunkel ----------
  var darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function applyTheme() {
    var dark = prefs.theme === 'dark' || (prefs.theme === 'system' && darkQuery && darkQuery.matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    var meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.setAttribute('content', dark ? '#15121C' : '#F6F1EA');
    if (window.PandokuMascot && window.PandokuMascot.setDark) window.PandokuMascot.setDark(dark);
  }
  if (darkQuery) { var onScheme = function () { if (prefs.theme === 'system') applyTheme(); }; if (darkQuery.addEventListener) darkQuery.addEventListener('change', onScheme); else if (darkQuery.addListener) darkQuery.addListener(onScheme); }
  // ---------- Textgröße des Geräts: Fenster und Einstellungen wachsen mit ----------
  function applyTextScale() {
    var probe = document.createElement('span'), ios = window.CSS && CSS.supports && CSS.supports('font', '-apple-system-body');
    probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;' + (ios ? 'font:-apple-system-body;' : '');
    probe.textContent = 'x'; document.body.appendChild(probe);
    var sys = ios ? parseFloat(getComputedStyle(probe).fontSize) / 17 : 1;
    probe.remove();
    var root = (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16;
    var ts = Math.max(1, Math.min(1.35, Math.max(sys, root)));
    document.documentElement.style.setProperty('--ts', ts.toFixed(3));
    document.documentElement.classList.toggle('big-text', ts > 1.02);
  }
  if (prefs.music === undefined) prefs.music = true;
  // Erst nach dem Willkommens-Fenster (Name + Datenschutz) geht irgendetwas an den Server.
  var consent = store.get('pandoku.consent', null);
  function consented() { return !!(consent && consent.v === 1); }

  // ---------- Konten per User-ID ----------
  var ID_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  function newId() {
    var a = new Uint8Array(12), s = '';
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(a); else for (var i = 0; i < 12; i++) a[i] = Math.floor(Math.random() * 256);
    for (var j = 0; j < 12; j++) s += ID_CHARS.charAt(a[j] % 32);
    return 'PANDA-' + s.slice(0, 4) + '-' + s.slice(4, 8) + '-' + s.slice(8);
  }
  function normalizeId(raw) {
    var s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (s.length === 17 && s.indexOf('PANDA') === 0) s = s.slice(5);
    if (s.length !== 12) return null;
    return 'PANDA-' + s.slice(0, 4) + '-' + s.slice(4, 8) + '-' + s.slice(8);
  }
  function freshState(id, name) {
    return { id: id, name: name || 'Panda' + (1000 + Math.floor(Math.random() * 9000)), level: 1, coins: RULES.startCoins,
      jokers: RULES.startJokers, hints: RULES.startHints, skips: RULES.startSkips, extra: 0, points: 0, solved: 0, bestIQ: 0, queue: [], cur: null, known: false, rank: null,
      streak: 0, bestStreak: 0, cleanRun: 0, bestClean: 0, cleanTotal: 0, bosses: 0, extremeNoAid: 0, maxN: 0, playtime: 0, maxCoins: 0,
      noAid: 0, hardDone: 0, hintsUsed: 0, days: 0, lastDay: 0, ach: '', achSeen: '', bamboo: 0, boostUntil: 0, boostFrom: 0, cos: ',', look: 'm||||||||||', lb: false };
  }
  var accounts = store.get('pandoku.accounts', []);
  var S = null;
  function loadState(id) {
    var st = store.get('pandoku.s.' + id, null);
    if (!st || st.id !== id) st = freshState(id);
    if (!Array.isArray(st.queue)) st.queue = [];
    if (typeof st.skips !== 'number') st.skips = 0;
    E.STAT_KEYS.forEach(function (k) { if (typeof st[k] !== 'number') st[k] = 0; });
    if (typeof st.ach !== 'string') st.ach = '';
    if (typeof st.achSeen !== 'string') st.achSeen = st.ach;
    return st;
  }
  function claimAch() {
    if (!consented()) return;
    E.claimAchievements(S).forEach(function (a) {
      if (S.achSeen.indexOf(',' + a.id + ',') >= 0) return;
      S.achSeen = (S.achSeen || ',') + a.id + ',';
      achToast.push(a);
    });
    if (achToast.length && !achTimer) achTimer = setTimeout(showAchToast, 700);
  }
  var achToast = [], achTimer = 0;
  function showAchToast() {
    achTimer = 0;
    if (!achToast.length) return;
    var list = achToast.splice(0, achToast.length), sum = list.reduce(function (t, x) { return t + x.coins; }, 0);
    toast(list.length === 1 ? 'Erfolg: ' + list[0].name + ' · +' + sum + ' Coins' : list.length + ' neue Erfolge · +' + fmt(sum) + ' Coins');
    sounds.buy(); renderAll();
  }
  function save() {
    claimAch();
    store.set('pandoku.s.' + S.id, S);
    var a = accounts.filter(function (x) { return x.id === S.id; })[0];
    if (!a) { a = { id: S.id }; accounts.push(a); }
    a.name = S.name; a.level = S.level;
    store.set('pandoku.accounts', accounts);
    store.set('pandoku.active', S.id);
  }
  function activate(id) {
    S = loadState(id);
    S.look = E.cleanStyle(S.look, S);   // ältere Schreibweise auf den neuen Stand bringen
    save();
  }
  (function boot() {
    var active = store.get('pandoku.active', null);
    if (!active || !accounts.some(function (a) { return a.id === active; })) active = accounts.length ? accounts[0].id : newId();
    activate(active);
  })();

  // ---------- Ton, Vibration, Meldungen ----------
  var audio = null, sfxBus = null;
  function audioOn() {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
    if (!sfxBus) {                                         // alle Effekte laufen über einen Begrenzer: viele gleichzeitig übersteuern nicht mehr
      var lim = audio.createDynamicsCompressor(); lim.threshold.value = -14; lim.knee.value = 10; lim.ratio.value = 8; lim.attack.value = 0.003; lim.release.value = 0.12;
      sfxBus = audio.createGain(); sfxBus.gain.value = 0.9; sfxBus.connect(lim); lim.connect(audio.destination);
    }
    return audio;
  }
  // Ein weicher Ton: kurz einblenden (sonst knackt es), dann ausklingen
  function beep(freq, dur, type, vol, delay) {
    if (!prefs.sound) return;
    try {
      var a = audioOn(), t = a.currentTime + (delay || 0), o = a.createOscillator(), g = a.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol || 0.08, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(sfxBus); o.start(t); o.stop(t + dur + 0.02);
    } catch (e) { /* kein Ton möglich */ }
  }
  // Schnell hintereinander: nicht jedes Mal derselbe Ton („tück tück tück“), sondern eine leise Tonleiter nach oben.
  // Zu dicht aufeinander (unter 45 ms) wird ausgelassen, damit sich nichts überlagert.
  var RUN = [1, 1.122, 1.26, 1.498, 1.682, 2, 2.245, 2.52], runs = {};
  function run(key, gap) {
    var now = Date.now(), r = runs[key] || (runs[key] = { t: 0, n: 0 });
    if (now - r.t < 45) return -1;
    r.n = now - r.t < (gap || 420) ? Math.min(r.n + 1, RUN.length - 1) : 0; r.t = now;
    return r.n;
  }
  var sounds = {
    x: function () { var n = run('x'); if (n < 0) return; beep(520 * RUN[n], 0.05, 'sine', n ? 0.03 : 0.04); },
    place: function () {
      var n = run('place'); if (n < 0) return;
      if (n) { beep(660 * RUN[n], 0.1, 'sine', 0.06); return; }             // in einer Serie nur ein klarer Ton je Tipp
      beep(660, 0.1, 'sine', 0.08); beep(990, 0.14, 'sine', 0.05, 0.07);
    },
    bad: function () { if (run('bad') < 0) return; beep(196, 0.2, 'triangle', 0.09); beep(147, 0.26, 'triangle', 0.07, 0.08); },
    win: function () { [523, 659, 784, 1047].forEach(function (f, i) { beep(f, 0.22, 'sine', 0.08, i * 0.11); }); },
    nope: function () { if (run('nope') < 0) return; beep(300, 0.08, 'triangle', 0.06); beep(220, 0.12, 'triangle', 0.06, 0.09); },
    clear: function () { if (run('clear') < 0) return; [784, 988, 1175, 1568].forEach(function (f, i) { beep(f, 0.16, 'sine', 0.05, i * 0.045); }); },
    sweep: function () { [392, 523, 659, 784, 1047, 1319].forEach(function (f, i) { beep(f, 0.2, 'sine', 0.05, i * 0.07); }); },
    buy: function () { var n = run('buy', 600); if (n < 0) return; beep(880 * RUN[n], 0.1, 'triangle', 0.06); beep(1320 * RUN[n], 0.16, 'sine', 0.05, 0.08); }
  };
  var hapticLabel = null;
  function iosTick() {
    if (!hapticLabel) {
      var inp = document.createElement('input');
      inp.type = 'checkbox'; inp.setAttribute('switch', ''); inp.id = 'haptic-switch'; inp.tabIndex = -1;
      hapticLabel = document.createElement('label'); hapticLabel.htmlFor = 'haptic-switch';
      inp.style.cssText = hapticLabel.style.cssText = 'position:fixed;left:-200px;top:0;opacity:0;pointer-events:none';
      inp.setAttribute('aria-hidden', 'true'); hapticLabel.setAttribute('aria-hidden', 'true');
      document.body.appendChild(inp); document.body.appendChild(hapticLabel);
    }
    hapticLabel.click();
  }
  // Kurzes Rütteln: Android über navigator.vibrate, iPhone über das Schalter-Feedback von Safari.
  // Hintergrundmusik: sieben Genres mit je 20 Liedern, im Browser erzeugt (js/music.js). Hier: Auswahl, Shuffle, Pause, Takt-Uhr, Merken.
  var music = (function () {
    var M = window.PandokuMusic, timer = 0, eng = null, change = null, past = [], bag = [], bagKey = '';
    function ok(g) { return !!M.TRACKS[g]; }
    function cur() {
      var c = prefs.cur, g = c && ok(c.g) ? c.g : ok(prefs.genre) ? prefs.genre : 'calm', n = M.TRACKS[g].length, i = c && ok(c.g) ? c.i | 0 : 0;
      return { g: g, i: ((i % n) + n) % n };
    }
    function mix() { return (prefs.mix || []).filter(ok); }
    function pool() { var m = mix(); return m.length ? m : M.GENRES.map(function (x) { return x.id; }); }
    function save() { store.set('pandoku.prefs', prefs); if (change) change(); }
    function go(g, i) { prefs.cur = { g: g, i: i }; prefs.tracks = prefs.tracks || {}; prefs.tracks[g] = i; save(); play(); }
    function gain() { var v = prefs.vol == null ? 0.7 : prefs.vol; return v * v * 2; }     // Regler 70 % = normale Lautstärke, ganz oben doppelt so laut
    function play() { if (!eng || !timer) return; var c = cur(); eng.setVolume(gain()); eng.load(c.g, c.i); eng.schedule(audio.currentTime + 0.4); }
    // nächstes Lied: im Shuffle ein zufälliges aus den gewählten Genres (nie dasselbe), sonst das nächste im Genre
    function step(by) {
      var c = cur(), n = M.TRACKS[c.g].length;
      if (!prefs.shuffle) { go(c.g, (c.i + by + n) % n); return; }
      if (by < 0 && past.length) { var b = past.pop(); go(b.g, b.i); return; }
      // Lostopf: jedes Lied der gewählten Genres kommt einmal dran, erst dann wird neu gemischt
      var key = pool().join(',');
      if (bagKey !== key || !bag.length) {
        bagKey = key; bag = [];
        pool().forEach(function (g) { M.TRACKS[g].forEach(function (t, i) { if (g !== c.g || i !== c.i) bag.push({ g: g, i: i }); }); });
        for (var k = bag.length - 1; k > 0; k--) { var r = Math.floor(Math.random() * (k + 1)), tmp = bag[k]; bag[k] = bag[r]; bag[r] = tmp; }
      }
      var nx = bag.pop();
      past.push(c); if (past.length > 60) past.shift();
      go(nx.g, nx.i);
    }
    function start() {
      if (timer || !prefs.music || document.hidden) return;
      try {
        audioOn();
        if (!eng) { eng = M.create(audio, audio.destination); eng.onend = function () { step(1); }; }
        timer = setInterval(function () { eng.schedule(audio.currentTime + 0.4); }, 100);
        var c = cur(); eng.setVolume(gain());
        if (eng.loaded() === c.g + '/' + M.TRACKS[c.g][c.i].n) eng.resume(); else play();   // nach einer Pause an derselben Stelle weiter
      } catch (e) { clearInterval(timer); timer = 0; }
    }
    function stop() { clearInterval(timer); timer = 0; if (eng) try { eng.pause(); } catch (e) { /* egal */ } }
    return {
      start: start, stop: stop, sync: function () { if (prefs.music) start(); else stop(); },
      genres: M.GENRES,
      info: function () {
        var c = cur(), l = M.TRACKS[c.g];
        return { genre: c.g, genreName: M.GENRES.filter(function (x) { return x.id === c.g; })[0].name, track: l[c.i].n, index: c.i, count: l.length, shuffle: !!prefs.shuffle, mix: mix(), playing: !!prefs.music };
      },
      skip: step,
      toggle: function () { prefs.music = !prefs.music; save(); if (prefs.music) start(); else stop(); },
      // Genre antippen: ohne Shuffle spielt genau dieses Genre; mit Shuffle wird es zur Auswahl dazu- oder abgewählt (nichts gewählt = alle)
      pick: function (g) {
        if (!ok(g)) return;
        if (!prefs.shuffle) { if (g !== cur().g) go(g, (prefs.tracks || {})[g] || 0); return; }
        var m = mix(), at = m.indexOf(g); if (at >= 0) m.splice(at, 1); else m.push(g);
        prefs.mix = m; save();
        if (pool().indexOf(cur().g) < 0) step(1);
      },
      setShuffle: function (on) { prefs.shuffle = !!on; past = []; if (on) prefs.mix = []; save(); if (on) step(1); },
      volume: function (v) { if (v != null) { prefs.vol = Math.max(0, Math.min(1, v)); store.set('pandoku.prefs', prefs); if (eng) eng.setVolume(gain()); } return prefs.vol == null ? 0.7 : prefs.vol; },
      set onchange(f) { change = f; }
    };
  })();
  function vibe(p) {
    if (!prefs.vibe) return;
    if (navigator.vibrate) { try { navigator.vibrate(p); } catch (e) { /* egal */ } return; }
    try { iosTick(); if (Array.isArray(p) && p.length > 1) setTimeout(iosTick, 140); } catch (e) { /* egal */ }
  }
  var toastTimer = 0;
  function toast(text, combo) {
    var el = $('#toast');
    el.textContent = text; el.className = 'toast' + (combo ? ' combo' : ''); el.hidden = false;
    // im Spiel unter den Regeln einblenden, damit Bambus und Punkte nie verdeckt sind
    var game = $('#s-game'), rules = $('#g-rules');
    var modal = $$('.modal').some(function (m) { return !m.hidden; });
    el.style.top = game && !game.hidden && rules && !modal ? Math.round(rules.getBoundingClientRect().bottom + 8) + 'px' : '';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, combo ? 800 : 2200);
  }
  function confetti() {
    var box = $('#confetti'), cols = ['#E07A9B', '#4FB3A9', '#F0A04B', '#8C6FE6', '#7CC37A', '#F2CF5B', '#6BA4E0'], html = '';
    for (var i = 0; i < 46; i++) {
      html += '<i style="left:' + Math.floor(Math.random() * 100) + '%;background:' + cols[i % cols.length] + ';animation-duration:' +
        (1.4 + Math.random() * 1.6).toFixed(2) + 's;animation-delay:' + (Math.random() * 0.5).toFixed(2) + 's"></i>';
    }
    box.innerHTML = html;
    setTimeout(function () { box.innerHTML = ''; }, 3600);
  }

  // ---------- Level holen: aus dem Zwischenspeicher oder im Hintergrund bauen ----------
  var levelMem = {}, worker = null, waiting = {};
  function pack(l) { return { n: l.n, sol: l.sol, g: l.givens || [], reg: l.reg.map(function (x) { return x.toString(36); }).join('') }; }
  function unpack(p) { return { n: p.n, sol: p.sol, givens: p.g || [], reg: p.reg.split('').map(function (ch) { return parseInt(ch, 36); }) }; }
  function rememberLevel(level, data) {
    levelMem[level] = data;
    var c = store.get('pandoku.levels', null);
    if (!c || c.v !== E.VERSION) c = { v: E.VERSION, items: {} };
    c.items[level] = pack(data);
    Object.keys(c.items).map(Number).sort(function (a, b) { return a - b; }).forEach(function (k) {
      if (k < S.level - 1 || k > S.level + 3) delete c.items[k];
    });
    store.set('pandoku.levels', c);
  }
  function buildLevel(level) {
    return new Promise(function (resolve) {
      if (worker === null) {
        try {
          worker = new Worker('/js/worker.js?v=' + BUILD);
          worker.onmessage = function (ev) { var list = waiting[ev.data.level] || []; delete waiting[ev.data.level]; list.forEach(function (fn) { fn(ev.data); }); };
          worker.onerror = function () {
            worker = false;
            Object.keys(waiting).forEach(function (k) { var list = waiting[k]; delete waiting[k]; var d = E.generate(Number(k)); list.forEach(function (fn) { fn(d); }); });
          };
        } catch (e) { worker = false; }
      }
      if (worker === false) { setTimeout(function () { resolve(E.generate(level)); }, 30); return; }
      var first = !waiting[level];
      (waiting[level] = waiting[level] || []).push(resolve);
      if (first) worker.postMessage({ level: level });
    });
  }
  function getLevel(level, test) {
    if (levelMem[level]) return Promise.resolve(levelMem[level]);
    if (test) return buildLevel(level).then(function (d) { levelMem[level] = { n: d.n, reg: d.reg, sol: d.sol, givens: d.givens || [] }; return levelMem[level]; });
    var c = store.get('pandoku.levels', null);
    if (c && c.v === E.VERSION && c.items[level]) { levelMem[level] = unpack(c.items[level]); return Promise.resolve(levelMem[level]); }
    return buildLevel(level).then(function (d) { var data = { n: d.n, reg: d.reg, sol: d.sol, givens: d.givens || [] }; rememberLevel(level, data); return data; });
  }

  // ---------- Abgleich mit dem Server ----------
  var net = { online: null, store: null }, board = null, syncBusy = false, syncAgain = false, syncTimer = 0;
  function post(url, body) {
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 15000);
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctrl ? ctrl.signal : undefined, cache: 'no-store' })
      .then(function (res) { return res.json().catch(function () { return {}; }).then(function (json) { return { status: res.status, json: json }; }); })
      .catch(function () { return null; })
      .then(function (r) { clearTimeout(timer); return r; });
  }
  function enqueue(ev) { S.queue.push(ev); save(); syncSoon(); }
  // Spielzeit: zählt, solange die App offen ist und in den letzten 2 Minuten etwas angetippt wurde
  var lastInput = Date.now(), timeAcc = 0;
  ['pointerdown', 'keydown'].forEach(function (t) { document.addEventListener(t, function () { lastInput = Date.now(); }, { passive: true, capture: true }); });
  function queueTime() { if (timeAcc > 0 && S) { S.queue.push({ t: 'time', s: timeAcc }); timeAcc = 0; save(); } }
  setInterval(function () {
    if (!consented() || document.hidden || Date.now() - lastInput > 120000) return;
    S.playtime = (S.playtime || 0) + 5; timeAcc += 5;
    if (timeAcc >= 60) queueTime(); else if (S.playtime % 30 === 0) save();
    renderTime();
  }, 5000);
  function fmtTime(sec) {
    sec = Math.max(0, sec | 0);
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
    if (h >= 100) return fmt(h) + ' Std';
    if (h > 0) return h + ' Std ' + m + ' Min';
    return sec < 60 ? 'unter 1 Min' : m + ' Min';
  }
  function renderTime() {
    var t = fmtTime(S.playtime);
    var a = $('#acc-stats');
    if (a) a.innerHTML = '<span>Spielzeit <b>' + t + '</b></span><span>Serie <b>' + (S.streak || 0) + '</b></span><span>Erfolge <b>' + E.achievementCount(S) + ' / ' + E.ACHIEVEMENTS.length + '</b></span>';
  }
  function syncSoon() { clearTimeout(syncTimer); syncTimer = setTimeout(sync, 400); }
  function sync() {
    if (syncBusy) { syncAgain = true; return; }
    syncBusy = true;
    doSync().then(function () {
      syncBusy = false;
      renderSyncState();
      if (syncAgain) { syncAgain = false; sync(); }
    });
  }
  async function doSync() {
    if (!consented()) return;
    queueTime();
    for (var round = 0; round < 60; round++) {
      var id = S.id, sent = S.queue.slice(0, 20);
      var r = await post('/api/sync', { id: id, create: true, consent: consented(), name: S.name, events: sent, restore: S.snap && S.sig ? { snap: S.snap, sig: S.sig } : undefined });
      if (S.id !== id) return;
      if (!r) { net.online = false; return; }
      net.online = true;
      if (r.status === 503) { net.store = false; renderBoard(); return; }
      if (r.status === 409) { await sleep(900); continue; }
      if (r.status === 410) { accountGone(id); return; }
      if (r.status !== 200) return;
      net.store = true; S.known = true; S.rank = r.json.rank;
      if (r.json.fc) S.fc = r.json.fc;
      if (r.json.gifts) gotGifts(r.json.gifts);
      if (r.json.timed) timedAdopt(r.json.timed);
      if (r.json.snap && r.json.sig) { S.snap = r.json.snap; S.sig = r.json.sig; }
      S.queue.splice(0, sent.length);
      if (S.queue.length === 0) { adopt(r.json.state); save(); break; }
      save();
    }
    // Bestenliste nur holen, wenn man sie gerade sieht (Startbildschirm oder Fenster offen), sonst beim nächsten Mal
    if (!$('#s-home').hidden || !$('#m-board').hidden) { boardStale = false; await loadBoard(); } else boardStale = true;
  }
  var boardStale = false;
  // Schneller Check alle paar Sekunden: hat ein Admin dieses Konto geändert oder gelöscht? Dann sofort übernehmen.
  var checkBusy = false;
  async function checkAccount() {
    if (checkBusy || !S || !consented() || document.hidden || !navigator.onLine) return;
    checkBusy = true;
    var id = S.id, r = await post('/api/check', { id: id });
    checkBusy = false;
    if (!r || S.id !== id) return;
    if (r.status === 410) { accountGone(id); return; }
    if (r.status !== 200 || !r.json) return;
    var rev = r.json.rev || 0;
    if (rev !== S.adminRev) { S.adminRev = rev; save(); sync(); }
    if (r.json.build > BUILD) noteUpdate(r.json.build);
    if (r.json.gifts > 0 && $('#m-gift').hidden && !giftBusy) sync();   // ein Geschenk wartet: gleich abholen
  }

  // ---------- Selbst aktualisieren ----------
  // Der Server meldet bei jedem Check die Version, die online ist. Ist sie neuer, lädt sich die Seite selbst neu:
  // im Hintergrund, auf dem Startbildschirm nach kurzer Ruhe oder zwischen zwei Leveln. Vorher wird alles gespeichert,
  // und ein laufender Abgleich wird abgewartet. Ein angefangenes Level geht danach genau dort weiter.
  var upd = { want: 0 };
  function sessGet(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function sessSet(k, v) { try { if (v == null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) { /* egal */ } }
  function updatePending() { return upd.want > BUILD && sessGet('pandoku.upd') !== String(upd.want); }
  function noteUpdate(b) {
    if (upd.want === b) { maybeUpdate(); return; }
    upd.want = b;
    try { navigator.serviceWorker.getRegistration().then(function (r) { if (r) r.update(); }).catch(function () {}); } catch (e) { /* ohne Offline-Speicher */ }
    maybeUpdate();
  }
  function calmHome() {
    if ($('#s-home').hidden || !$('#m-welcome').hidden || Date.now() - lastInput < 2500) return false;
    if ($$('.modal').some(function (m) { return !m.hidden; })) return false;
    var a = document.activeElement; return !(a && /^(INPUT|TEXTAREA)$/.test(a.tagName));
  }
  function maybeUpdate() { if (updatePending() && (document.hidden || calmHome())) applyUpdate(false); }
  function applyUpdate(nextLevel) {
    if (syncBusy) { setTimeout(function () { applyUpdate(nextLevel); }, 400); return; }   // nichts doppelt abschicken
    sessSet('pandoku.upd', String(upd.want));
    persistCur(); queueTime(); save();
    sessSet('pandoku.after', JSON.stringify({ game: !!nextLevel || (!$('#s-game').hidden && !G.won && !G.test), from: BUILD }));
    location.reload();
  }
  setInterval(maybeUpdate, 3000);
  (function checkLoop() {
    // aktiv: alle 4 Sekunden; nach 2 Minuten ohne Antippen nur noch alle 30 Sekunden
    setTimeout(function () { checkAccount(); checkLoop(); }, Date.now() - lastInput > 120000 ? 30000 : 4000);
  })();
  // Der Server sagt: dieses Konto wurde gelöscht. Dann verschwindet es auch hier, und man wird abgemeldet.
  function accountGone(id) {
    try { localStorage.removeItem('pandoku.s.' + id); } catch (e) { /* egal */ }
    delete memStore['pandoku.s.' + id];
    accounts = accounts.filter(function (a) { return a.id !== id; });
    store.set('pandoku.accounts', accounts);
    if (S.id !== id) { renderAll(); return; }
    var last = accounts.length === 0;
    activate(last ? newId() : accounts[0].id);
    board = null; G.level = 0; settingsFrom = 's-home';
    closeModals(); show('s-home');
    toast('Dieses Konto wurde gelöscht.');
    if (last) { consent = null; store.set('pandoku.consent', null); openWelcome('first'); return; }
    renderAll(); sync();
  }
  function adopt(st) {
    var jumped = st.level !== S.level;
    ['name', 'level', 'coins', 'jokers', 'hints', 'skips', 'extra', 'bamboo', 'boostUntil', 'boostFrom', 'cos', 'look', 'lb', 'solved', 'points', 'bestIQ', 'ach'].concat(E.STAT_KEYS).forEach(function (k) { if (st[k] != null) S[k] = st[k]; });
    // was der Server schon ausgezahlt hat, wird nicht nochmal gemeldet
    String(S.ach || '').split(',').forEach(function (id) { if (id && S.achSeen.indexOf(',' + id + ',') < 0) S.achSeen = (S.achSeen || ',') + id + ','; });
    if (jumped) {
      S.cur = null;
      if (!$('#s-game').hidden && !G.won) { toast('Neuer Stand von einem anderen Gerät geladen'); startGame(); }
    }
    renderAll();
  }
  async function loadBoard() {
    if (!consented()) return;
    var id = S.id, r = await post('/api/leaderboard', { id: id });
    if (S.id !== id) return;
    if (!r) net.online = false;
    else if (r.status === 503) net.store = false;
    else if (r.status === 200) { net.online = true; net.store = true; board = r.json; S.rank = r.json.rank; }
    renderBoard();
  }

  // ---------- Anzeige: Start ----------
  function show(id) {
    $$('.screen').forEach(function (s) { s.hidden = s.id !== id; });
    if (id === 's-home' && boardStale) { boardStale = false; loadBoard(); }
    window.scrollTo(0, 0);
    fitScreens();
  }
  // Nichts darf über den Bildschirm hinausragen: Spielfeld bzw. Panda werden notfalls etwas kleiner
  function fitScreens() {
    var g = $('#s-game'), h = $('#s-home');
    if (g && !g.hidden && !G.zoom) {
      wrapEl.style.maxWidth = '';
      var over = g.scrollHeight - g.clientHeight;
      if (over > 0) wrapEl.style.maxWidth = Math.max(200, wrapEl.offsetWidth - over - 2) + 'px';
    }
    if (h && !h.hidden) {
      var m = $('#mascot'); m.style.maxWidth = '';
      var o2 = h.scrollHeight - h.clientHeight;
      if (o2 > 0) m.style.maxWidth = Math.max(150, m.offsetWidth - o2 * 1.55 - 2) + 'px';
    }
  }
  window.addEventListener('resize', function () { fitScreens(); });
  function renderAll() {
    var pre = !consented();
    document.body.classList.toggle('preconsent', pre);
    $$('[data-bind="coins"]').forEach(function (el) { el.textContent = pre ? '' : fmt(S.coins); });
    var nameIn = $('#in-name');
    if (document.activeElement !== nameIn) nameIn.value = S.name;
    var sp = E.spec(pre ? 1 : S.level);
    $('#start-title').textContent = 'Level ' + sp.level;

    $('#h-name').textContent = pre ? '' : S.name;
    fitName();
    if (window.PandokuMascot && window.PandokuMascot.setName) window.PandokuMascot.setName(pre ? '' : S.name);
    renderTime();
    $('#board-sub').textContent = !pre && !inBoard() ? 'Trag dich ein' : board && board.total ? 'Platz ' + (board.rank || S.rank || '?') + ' von ' + board.total : 'Wer schafft das höchste Level?';
    ['joker', 'hint', 'skip'].forEach(function (item) {
      var el = $('#n-' + item), have = S[INV[item]] || 0, price = RULES.prices[item];
      el.classList.toggle('price', have <= 0);
      el.classList.toggle('poor', have <= 0 && S.coins < price);
      el.innerHTML = have > 0 ? String(have) : icon('i-coin') + fmt(price);
    });
    applyStyle(); renderBoard(); renderSettings(); renderShop(); renderBoost(); renderLook();
  }
  // Lange Namen: Schrift wird kleiner, notfalls drei Punkte. Die Namensbox berührt nie die Coins.
  function fitName() {
    var btn = $('#b-profile'), el = $('#h-name');
    btn.classList.remove('tight', 'two'); el.style.fontSize = '';
    if (!el.textContent) return;
    var size = 16;
    var over = function () { var r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect().width > el.clientWidth - 0.5; };
    while (over() && size > 11) {
      if (size === 16) btn.classList.add('tight');
      size -= 0.5; el.style.fontSize = size + 'px';
    }
    // passt es auch klein nicht in eine Zeile: auf zwei Zeilen verteilen
    if (over()) { btn.classList.add('two'); el.style.fontSize = '13px'; }
  }
  window.addEventListener('resize', fitName);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { fitName(); });
  function lbRow(rank, name, level, me, far, info) {
    var row = document.createElement('div');
    row.className = 'lb-row' + (me ? ' me' : '') + (far ? ' far' : '');
    var i = document.createElement('i'); i.textContent = far ? '#' + rank : rank;
    var av = document.createElement('img'); av.className = 'lb-av'; av.alt = ''; av.src = avatarUrl(me ? S.look : (info && info.look) || 'm||||||||||');
    var s = document.createElement('span'); s.textContent = name;
    var b = document.createElement('b'); b.textContent = 'Level ' + level;
    row.appendChild(i); row.appendChild(av); row.appendChild(s); row.appendChild(b);
    row.setAttribute('role', 'button'); row.tabIndex = 0;
    row.addEventListener('click', function () { openPlayer(rank, name, level, me, info || {}); });
    return row;
  }
  function renderBoard() {
    var list = $('#lb-list'), info = $('#lb-info');
    list.innerHTML = '';
    var mine = inBoard();
    if (!mine && consented()) list.appendChild(joinCard());
    if (board && board.top && net.store !== false) {
      var seenMe = false;
      board.top.slice(0, 10).forEach(function (t) {
        if (t.me && !mine) return;
        if (t.me) seenMe = true;
        list.appendChild(lbRow(t.rank, t.me ? S.name : t.name, t.me ? Math.max(t.level, S.level) : t.level, t.me, false, t));
      });
      if (!seenMe && mine) list.appendChild(lbRow(board.rank || S.rank || '?', S.name, S.level, true, true));
      info.textContent = board.top.length ? 'Tippe auf einen Namen, um seinen Panda und seine Statistik zu sehen.' : '';
    } else {
      if (mine) list.appendChild(lbRow(1, S.name, S.level, true));
      info.textContent = '';
    }
    var note = '';
    if (net.store === false) note = 'Die Online-Bestenliste ist noch nicht eingerichtet. Dein Fortschritt wird auf diesem Gerät gespeichert.';
    else if (net.online === false) note = 'Keine Verbindung. Dein Fortschritt wird gespeichert und später abgeglichen.';
    if (note) { var p = document.createElement('p'); p.className = 'lb-note'; p.textContent = note; list.appendChild(p); }
  }

  // ---------- Eintragen in die Bestenliste (neue Konten sind erst einmal nicht drin) ----------
  function inBoard() { return S.lb !== false && S.lb !== 0; }
  function joinCard() {
    var c = document.createElement('div'); c.className = 'join-card';
    c.innerHTML = '<b>Du bist noch nicht in der Bestenliste</b><p>Trag dich ein, dann sehen alle deinen Namen, dein Level und deinen Panda.</p>' +
      '<button class="btn primary big join-btn"><span class="plus">+</span> In die Bestenliste eintragen</button>' +
      '<small>Hinweis: Hier kannst du dich danach nicht mehr austragen. Das geht nur in den Einstellungen unter „Bestenliste“.</small>';
    c.querySelector('.join-btn').addEventListener('click', function () { setBoard(true); });
    return c;
  }
  function setBoard(on) {
    if (inBoard() === on) return;
    S.lb = on; enqueue({ t: 'board', on: on });
    board = board && board.top ? board : null;
    sounds.place(); vibe(20);
    toast(on ? 'Du bist jetzt in der Bestenliste!' : 'Du bist nicht mehr in der Bestenliste.');
    renderAll();
  }

  // Spielerprofil aus der Bestenliste: Level, Spielzeit, gelöste Level, Serie, Erfolge
  var plStyle = 'm||||||||||';
  $('#pl-mascot').addEventListener('click', function () { if (window.PandokuMascot) PandokuMascot.tap(); });
  new MutationObserver(function () {
    if ($('#m-player').hidden && $('#m-give').hidden && window.PandokuMascot && PandokuMascot.unguest) { PandokuMascot.__g = true; PandokuMascot.unguest(); PandokuMascot.__g = false; }
  }).observe($('#m-player'), { attributes: true, attributeFilter: ['hidden'] });
  function openPlayer(rank, name, level, me, t) {
    var d = me ? { solved: S.solved, time: S.playtime, streak: S.bestStreak, ach: E.achievementCount(S), iq: S.bestIQ }
      : { solved: t.solved || 0, time: t.time || 0, streak: t.streak || 0, ach: t.ach || 0, iq: t.iq || 0 };
    $('#pl-name').textContent = name;
    plStyle = me ? S.look : (t && t.look) || 'm||||||||||';
    $('#pl-rank').textContent = (me ? 'Das bist du · ' : '') + (rank ? 'Platz ' + rank : 'Freundescode ' + (t.fc || ''));
    giveTo = me || !t || !t.fc ? null : { fc: t.fc, name: name, look: plStyle, has: null };
    $('#pl-gift').hidden = !giveTo || !consented();
    var cells = [['Level', fmt(level)], ['Spielzeit', fmtTime(d.time)], ['Geschaffte Level', fmt(d.solved)], ['Beste Serie', fmt(d.streak)],
      ['Erfolge', d.ach + ' / ' + E.ACHIEVEMENTS.length], ['Bester IQ', d.iq ? String(d.iq) : '–']];
    $('#pl-stats').innerHTML = cells.map(function (c) { return '<div><small>' + c[0] + '</small><b>' + c[1] + '</b></div>'; }).join('');
    openModal('m-player');
    if (window.PandokuMascot && PandokuMascot.guest) { PandokuMascot.__g = true; PandokuMascot.guest($('#pl-mascot'), plStyle, me ? '' : name); PandokuMascot.__g = false; }
  }
  // ---------- Geschenke ----------
  var giveTo = null, gvTab = 'perks', giftQueue = [], giftBusy = false;
  function itemLabel(item) {
    if (item.indexOf('cos:') === 0) { var c = E.COS[item.slice(4)]; return c ? c.name : 'Überraschung'; }
    var sh = SHOP.filter(function (x) { return x.item === item; })[0]; return sh ? sh.name : 'Überraschung';
  }
  // Die Geschenk-Ansicht zeigt den Panda der anderen Person, live. Teile zum Anprobieren landen direkt an ihr.
  var gvTry = {};
  function gvLook() { var o = lookParts(giveTo.look); Object.keys(gvTry).forEach(function (k) { o[k] = gvTry[k]; }); return lookStr(o); }
  function gvHas(id) { return !!giveTo && ((giveTo.has || []).indexOf(id) >= 0 || (giveTo.sent || []).indexOf(id) >= 0); }
  function gvShow() {
    if (!giveTo || $('#m-give').hidden || !window.PandokuMascot || !PandokuMascot.guest) return;
    PandokuMascot.__g = true; PandokuMascot.guest($('#gv-canvas'), gvLook(), giveTo.name); PandokuMascot.setStyle(gvLook()); PandokuMascot.__g = false;
    var names = Object.keys(gvTry).map(function (k) { var c = E.COS[gvTry[k].split(':')[0]]; return c ? c.name : ''; }).filter(Boolean);
    $('#gv-try').hidden = !names.length; $('#gv-try').textContent = names.length ? 'Anprobe: ' + names.join(', ') : '';
  }
  function openGive() {
    if (!giveTo) return;
    var to = giveTo; gvTab = 'perks'; gvTry = {}; gvCart = {};
    closeModals();                                         // Bestenliste und Spielerprofil gehen zu: nur noch die Geschenk-Ansicht ist offen
    openModal('m-give'); renderGive(); gvShow(); $('#m-give .sheet').scrollTop = 0;
    // nachsehen, was die Person schon hat (und wie ihr Panda gerade aussieht)
    post('/api/gift', { action: 'lookup', code: to.fc }).then(function (r) {
      if (giveTo !== to || !r || r.status !== 200 || !r.json.ok) return;
      to.has = r.json.player.has || []; if (r.json.player.look) to.look = r.json.player.look;
      renderGive(); gvShow();
    });
  }
  new MutationObserver(function () {
    if ($('#m-give').hidden && $('#m-player').hidden && window.PandokuMascot && PandokuMascot.unguest) { PandokuMascot.__g = true; PandokuMascot.unguest(); PandokuMascot.__g = false; }
  }).observe($('#m-give'), { attributes: true, attributeFilter: ['hidden'] });
  // Korb: Style-Teile aus der Anprobe (gvTry) plus Boosts mit Anzahl (gvCart). Unten erscheint die Leiste „Schenken“.
  var gvCart = {}, gvTap = { item: '', t: 0, added: false };
  function gvItems() {
    var out = [];
    SHOP.forEach(function (it) { for (var n = 0; n < (gvCart[it.item] || 0); n++) out.push({ item: it.item, name: it.name, sub: 'Boost', price: RULES.prices[it.item] }); });
    E.SLOTS.forEach(function (k) { var c = E.COS[(gvTry[k] || '').split(':')[0]]; if (c && !gvHas(c.id)) out.push({ item: 'cos:' + c.id, name: c.name, sub: SLOT_NAMES[c.slot], price: c.price }); });
    return out;
  }
  function gvTotal() { return gvItems().reduce(function (a, b) { return a + b.price; }, 0); }
  function gvIn(r) { return r.cos ? (gvTry[r.cos.slot] || '').split(':')[0] === r.cos.id : (gvCart[r.item] || 0) > 0; }
  function gvAdd(r) {                                      // Style-Teil: rein oder raus. Boost: einer mehr. Gibt zurück, ob etwas dazukam
    if (r.cos) { if (gvIn(r)) { delete gvTry[r.cos.slot]; return false; } gvTry[r.cos.slot] = r.cos.id + ':' + r.cos.col; return true; }
    if ((gvCart[r.item] || 0) >= 9) { toast('Mehr als 9 davon passen nicht in den Korb.'); return false; }
    gvCart[r.item] = (gvCart[r.item] || 0) + 1; return true;
  }
  function gvDrop(r) { if (r.cos) delete gvTry[r.cos.slot]; else if (gvCart[r.item]) { gvCart[r.item]--; if (!gvCart[r.item]) delete gvCart[r.item]; } }
  function renderGive() {
    if (!giveTo) return;
    $('#gv-title').textContent = 'Geschenk für ' + giveTo.name;
    $$('#gv-tabs button').forEach(function (b) { var on = b.getAttribute('data-gv') === gvTab; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    var list = $('#gv-list'); list.innerHTML = '';
    var rows = gvTab === 'perks' ? SHOP.map(function (it) { return { item: it.item, name: it.name, desc: it.desc, price: RULES.prices[it.item], icon: it.icon, tint: it.tint, badge: it.badge }; })
      : E.COSMETICS.map(function (c) { return { item: 'cos:' + c.id, name: c.name, desc: SLOT_NAMES[c.slot], price: c.price, cos: c }; });
    rows.forEach(function (r) {
      var row = document.createElement('div'); row.className = 'item';
      var pic = document.createElement('div'); pic.className = 'pic'; pic.style.background = r.tint || 'var(--fill)';
      if (r.cos) { var im = document.createElement('img'); im.className = 'av-img'; im.alt = ''; var one = { g: lookParts(giveTo.look).g }; one[r.cos.slot] = r.cos.id + ':' + r.cos.col; queuePreview(im, lookStr(one), isFaceSlot(r.cos.slot) ? 'face' : 'body'); pic.appendChild(im); }
      else pic.innerHTML = icon(r.icon) + (r.badge ? '<em>' + r.badge + '</em>' : '');
      var txt = document.createElement('div'); txt.className = 'txt'; txt.innerHTML = '<div class="name-row"><b></b></div><span></span>';
      txt.querySelector('b').textContent = r.name; txt.querySelector('span').textContent = r.desc;
      var btn = document.createElement('button'); btn.className = 'btn primary'; btn.innerHTML = icon('i-coin') + fmt(r.price);
      var has = r.cos && gvHas(r.cos.id), on = gvIn(r), minus = null;
      if (has) { row.classList.add('has'); btn.className = 'btn soft'; btn.textContent = 'Hat das schon'; btn.disabled = true; }
      else {
        row.classList.toggle('trying', on);
        var toggle = function () { gvAdd(r); gvTap.t = 0; sounds.place(); renderGive(); gvShow(); };
        if (r.cos) { pic.setAttribute('role', 'button'); pic.setAttribute('aria-label', r.name + ' in den Korb'); pic.addEventListener('click', toggle); txt.addEventListener('click', toggle); }
        if (!r.cos && on) {                                // Boost im Korb: Anzahl zeigen, antippen nimmt einen wieder heraus
          minus = document.createElement('button'); minus.className = 'btn soft gv-minus'; minus.textContent = '− ' + gvCart[r.item] + '×'; minus.setAttribute('aria-label', 'Einen ' + r.name + ' aus dem Korb nehmen');
          minus.addEventListener('click', function () { gvDrop(r); gvTap.t = 0; renderGive(); });
        }
        // Preis: einmal tippen = in den Korb, schnell doppelt tippen = sofort schenken
        btn.addEventListener('click', function () {
          var now = Date.now();
          if (gvTap.item === r.item && now - gvTap.t < 420) {
            if (gvTap.added) gvDrop(r);
            gvTap.t = 0; renderGive(); gvShow(); sendGifts([{ item: r.item, name: r.name, price: r.price }]);
            return;
          }
          gvTap = { item: r.item, t: now, added: gvAdd(r) }; sounds.place(); renderGive(); gvShow();
        });
      }
      row.appendChild(pic); row.appendChild(txt); if (minus) row.appendChild(minus); row.appendChild(btn); list.appendChild(row);
    });
    var items = gvItems(), total = gvTotal(), bar = $('#gv-bar');
    bar.hidden = !items.length;
    if (items.length) {
      bar.querySelector('b').textContent = items.length === 1 ? items[0].name : items.length + ' Geschenke';
      bar.querySelector('span').innerHTML = S.coins < total ? 'Es fehlen ' + fmt(total - S.coins) + ' Coins' : icon('i-coin') + fmt(total);
      $('#gv-buy').disabled = S.coins < total || giftBusy;
    }
  }
  // Nachfrage wie im Shop: Liste, Summe, dann endgültig schenken
  var cfMode = 'buy';
  function askGift() {
    var items = gvItems(), total = gvTotal();
    if (!items.length || !giveTo) return;
    if (S.coins < total) { toast('Dafür reichen deine Coins nicht.'); return; }
    cfMode = 'gift'; $('#cf-title').textContent = 'Wirklich schenken?'; $('#cf-yes').textContent = 'Ja, schenken';
    $('#cf-list').innerHTML = items.map(function (it) { return '<div><span>' + it.name + ' <small>' + it.sub + '</small></span><b>' + icon('i-coin') + fmt(it.price) + '</b></div>'; }).join('') +
      '<div class="total"><span>Zusammen</span><b>' + icon('i-coin') + fmt(total) + '</b></div>';
    $('#cf-text').textContent = 'Bist du sicher? ' + giveTo.name + ' bekommt alles, du hast danach noch ' + fmt(S.coins - total) + ' Coins. Geschenke kannst du nicht zurückholen.';
    openModal('m-confirm');
  }
  function giftCart() { var items = gvItems(); $('#m-confirm').hidden = true; sendGifts(items, true); }
  async function sendGifts(items, cart) {
    if (giftBusy || !giveTo || !items.length) return;
    var to = giveTo, total = items.reduce(function (a, b) { return a + b.price; }, 0);
    if (S.coins < total) { toast('Dafür reichen deine Coins nicht.'); return; }
    giftBusy = true; renderGive();
    // erst alles abgleichen, damit der Server den aktuellen Coin-Stand kennt
    for (var w = 0; w < 30 && (syncBusy || S.queue.length); w++) { if (!syncBusy) sync(); await sleep(250); }
    var r = await post('/api/gift', { id: S.id, to: to.fc, items: items.map(function (it) { return it.item; }) });
    giftBusy = false;
    var msgs = { coins: 'Dafür reichen deine Coins nicht.', owned: to.name + ' hat das schon.', self: 'Dir selbst kannst du nichts schenken.', unknown: 'Diesen Spieler gibt es nicht mehr.', full: to.name + ' hat schon sehr viele Geschenke offen.' };
    if (!r || r.status !== 200) { toast(r && r.status === 409 ? 'Kurz warten und nochmal versuchen.' : 'Keine Verbindung. Es wurde nichts verschickt.'); renderGive(); return; }
    if (!r.json.ok) {
      if (r.json.error === 'owned' && r.json.item) { (to.sent = to.sent || []).push(String(r.json.item).slice(4)); }
      toast(msgs[r.json.error] || 'Das hat nicht geklappt.'); renderGive(); gvShow(); return;
    }
    S.coins = r.json.coins; S.spent = (S.spent || 0) + total; save();
    items.forEach(function (it) { if (it.item.indexOf('cos:') === 0) (to.sent = to.sent || []).push(it.item.slice(4)); });
    if (cart) { gvCart = {}; gvTry = {}; }
    else E.SLOTS.forEach(function (k) { if (gvHas((gvTry[k] || '').split(':')[0])) delete gvTry[k]; });
    sounds.buy(); vibe([20, 30, 20]); confetti();
    toast(items.length === 1 ? items[0].name + ' an ' + to.name + ' verschenkt!' : items.length + ' Geschenke an ' + to.name + ' verschickt!');
    renderAll(); renderGive(); gvShow();
  }
  // Geschenke bekommen: eins nach dem anderen zeigen, mit „Alles einsammeln“
  function gotGifts(list) {
    giftQueue = (list || []).filter(function (g) { return g && g.gid; });
    if (!giftQueue.length) { if (!$('#m-gift').hidden) $('#m-gift').hidden = true; return; }
    if (!consented() || !$('#m-welcome').hidden) return;
    showGift();
  }
  function showGift() {
    var g = giftQueue[0]; if (!g) { $('#m-gift').hidden = true; return; }
    $('#gf-count').textContent = giftQueue.length > 1 ? giftQueue.length + ' Geschenke warten' : '';
    $('#gf-from').textContent = g.from || 'Panda'; $('#gf-avatar').src = avatarUrl(g.look);
    $('#gf-name').textContent = itemLabel(g.item);
    var img = $('#gf-img'), svg = $('#gf-svg');
    if (g.item.indexOf('cos:') === 0 && E.COS[g.item.slice(4)]) {
      var c = E.COS[g.item.slice(4)], one = lookParts(); one[c.slot] = c.id + ':' + c.col;
      img.hidden = false; svg.setAttribute('hidden', ''); img.src = pandaUrl(lookStr(one), 'body');
    } else { var sh = SHOP.filter(function (x) { return x.item === g.item; })[0]; img.hidden = true; svg.removeAttribute('hidden'); $('#gf-use').setAttribute('href', '#' + (sh ? sh.icon : 'i-gift')); }
    $('#gf-all').hidden = giftQueue.length < 2; $('#gf-all').textContent = 'Alle ' + giftQueue.length + ' einsammeln';
    if ($('#m-gift').hidden) { openModal('m-gift'); sounds.win(); vibe([30, 40, 30]); }
  }
  async function takeGifts(all) {
    if (giftBusy || !giftQueue.length) return;
    giftBusy = true;
    var ids = all ? giftQueue.map(function (g) { return g.gid; }) : [giftQueue[0].gid], names = (all ? giftQueue : [giftQueue[0]]).map(function (g) { return itemLabel(g.item); });
    for (var w = 0; w < 30 && (syncBusy || S.queue.length); w++) { if (!syncBusy) sync(); await sleep(250); }
    var r = await post('/api/sync', { id: S.id, events: [], claim: ids });
    giftBusy = false;
    if (!r || r.status !== 200) { toast('Keine Verbindung. Versuch es gleich nochmal.'); return; }
    adopt(r.json.state); if (r.json.snap && r.json.sig) { S.snap = r.json.snap; S.sig = r.json.sig; } save();
    sounds.buy(); confetti();
    toast(names.length === 1 ? names[0] + ' eingesammelt!' : names.length + ' Geschenke eingesammelt!');
    giftQueue = r.json.gifts || [];
    if (giftQueue.length) showGift(); else $('#m-gift').hidden = true;
    renderAll();
  }
  $('#gf-take').addEventListener('click', function () { takeGifts(false); });
  $('#gf-all').addEventListener('click', function () { takeGifts(true); });
  $('#pl-gift').addEventListener('click', openGive);
  $('#gv-buy').addEventListener('click', askGift);
  $('#gv-clear').addEventListener('click', function () { gvCart = {}; gvTry = {}; renderGive(); gvShow(); });
  $$('#gv-tabs button').forEach(function (b) { b.addEventListener('click', function () { gvTab = b.getAttribute('data-gv'); renderGive(); }); });
  // Freundescode: eigenen kopieren, fremden ansehen
  $('#b-fc-copy').addEventListener('click', function () {
    if (!S.fc) { toast('Dein Code kommt, sobald du online bist.'); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(S.fc).then(function () { toast('Freundescode kopiert'); }, function () { toast('Bitte den Code von Hand kopieren'); });
    else toast('Dein Freundescode: ' + S.fc);
  });
  async function findFriend() {
    var msg = $('#fc-msg'), code = $('#in-fc').value.trim();
    if (code.replace(/[^a-z0-9]/gi, '').length < 8) { msg.textContent = 'Ein Freundescode hat 8 Zeichen, zum Beispiel AB12-CD34.'; return; }
    msg.textContent = 'Suche …';
    var r = await post('/api/gift', { action: 'lookup', code: code });
    if (!r || r.status !== 200) { msg.textContent = 'Keine Verbindung.'; return; }
    if (!r.json.ok) { msg.textContent = 'Zu diesem Code gibt es keinen Spieler.'; return; }
    var pl = r.json.player; msg.textContent = '';
    if (pl.fc === S.fc) { msg.textContent = 'Das ist dein eigener Code.'; return; }
    openPlayer(0, pl.name, pl.level, false, pl);
  }
  $('#b-fc-go').addEventListener('click', findFriend);
  $('#in-fc').addEventListener('keydown', function (e) { if (e.key === 'Enter') findFriend(); });

  // Statistik: was man bisher alles gemacht hat
  function renderStats() {
    var big = Math.max(S.maxN || 0, 0);
    var cells = [
      ['Coins verdient', fmt(S.earned || 0)], ['Coins ausgegeben', fmt(S.spent || 0)],
      ['Level geschafft', fmt(S.solved || 0)], ['Verloren', fmt(S.fails || 0) + '×'],
      ['Fehler insgesamt', fmt(S.mistakesTotal || 0)], ['Ohne Fehler', fmt(S.cleanTotal || 0) + ' Level'],
      ['Übersprungen', fmt(S.skipped || 0) + ' Level'], ['Ohne Hilfe', fmt(S.noAid || 0) + ' Level'],
      ['Joker benutzt', fmt(S.jokersUsed || 0)], ['Tipps benutzt', fmt(S.hintsUsed || 0)],
      ['Spielzeit', fmtTime(S.playtime)], ['Tage gespielt', fmt(S.days || 0)],
      ['Serie jetzt', fmt(S.streak || 0)], ['Beste Serie', fmt(S.bestStreak || 0)],
      ['Boss-Level', fmt(S.bosses || 0)], ['Größtes Feld', big ? big + ' × ' + big : '–'],
      ['Bester IQ', S.bestIQ ? String(S.bestIQ) : '–'], ['Erfolge', E.achievementCount(S) + ' / ' + E.ACHIEVEMENTS.length]
    ];
    $('#st-grid').innerHTML = cells.map(function (c) { return '<div><small>' + c[0] + '</small><b>' + c[1] + '</b></div>'; }).join('');
  }
  function openStats() { renderStats(); openModal('m-stats'); $('#m-stats .sheet').scrollTop = 0; }

  // Erfolge: Liste, Gesamtzahl unten, Antippen zeigt den Erfolg groß
  function achProg(a) { return a.time ? fmtTime(a.have) + ' von ' + fmtTime(a.goal) : fmt(a.have) + ' von ' + fmt(a.goal); }
  function renderAch() {
    var list = E.achievements(S), done = list.filter(function (a) { return a.claimed; }).length;
    $('#ach-total').textContent = 'Es gibt ' + list.length + ' Erfolge. Du hast ' + done + ' davon geschafft.';
    $('#ach-stats').innerHTML = [['Geschafft', done + ' / ' + list.length], ['Spielzeit', fmtTime(S.playtime)], ['Serie jetzt', String(S.streak || 0)], ['Beste Serie', String(S.bestStreak || 0)]]
      .map(function (c) { return '<div><small>' + c[0] + '</small><b>' + c[1] + '</b></div>'; }).join('');
    var box = $('#ach-list'); box.innerHTML = '';
    list.map(function (a, i) { a.i = i; return a; })
      .sort(function (a, b) { return (b.claimed - a.claimed) || (b.have / b.goal - a.have / a.goal) || (a.i - b.i); })
      .forEach(function (a) {
        var row = document.createElement('button'); row.className = 'ach' + (a.claimed ? ' done' : '');
        row.innerHTML = '<span class="medal"><svg><use href="#i-trophy"/></svg></span><div class="grow"><b></b><small></small>' +
          '<div class="bar"><i style="width:' + Math.round(100 * a.have / a.goal) + '%"></i></div></div>' +
          '<span class="reward"><svg><use href="#i-coin"/></svg>' + (a.claimed ? '✓' : '+' + a.coins) + '</span>';
        row.querySelector('b').textContent = a.name;
        row.querySelector('small').textContent = a.text + (a.claimed ? '' : ' · ' + achProg(a));
        row.addEventListener('click', function () { openAchOne(a.id); });
        box.appendChild(row);
      });
  }
  function openAchOne(id) {
    var a = E.achievements(S).filter(function (x) { return x.id === id; })[0];
    if (!a) return;
    var m = $('#ao-medal'); m.classList.toggle('done', a.claimed);
    $('#ao-name').textContent = a.name;
    $('#ao-text').textContent = a.more || a.text;
    $('#ao-coins').textContent = (a.claimed ? '' : '+') + fmt(a.coins) + ' Coins';
    $('#ao-bar').style.width = Math.round(100 * a.have / a.goal) + '%';
    $('#ao-status').textContent = a.claimed ? 'Geschafft! Die ' + fmt(a.coins) + ' Coins hast du bekommen.' : 'Fortschritt: ' + achProg(a) + '. ' + a.text;
    openModal('m-ach-one');
  }
  $('#b-ach-one-x').addEventListener('click', function () { $('#m-ach-one').hidden = true; });
  $('#b-player-x').addEventListener('click', function () { $('#m-player').hidden = true; });

  // ---------- Level-Vorschau: wie groß und schwer es noch wird ----------
  var PV_LEVELS = [1, 15, 47, 100, 248, 501, 1000, 2503, 5000, 10001], pvData = null, pvWorker = null, pvWait = {};
  function firstLevelWith(n) { for (var l = 1; l < 40000; l++) if (E.spec(l).n >= n) return l; return null; }
  function pvLoad() {
    if (pvData) return Promise.resolve(pvData);
    return fetch('/js/preview-levels.json?v=' + BUILD).then(function (r) { return r.json(); }).catch(function () { return null; }).then(function (j) {
      pvData = j && j.v === E.VERSION ? j.items : {};
      return pvData;
    });
  }
  // Andere Level werden in einem eigenen Hintergrund-Bauer erzeugt, damit das Spiel nicht wartet
  // liefert { reg, g }: Farbfelder und die Felder der vorgegebenen Pandas
  function pvBuild(level) {
    var cellsOf = function (d) { return (d.givens || []).map(function (r) { return r * d.n + d.sol[r]; }); };
    if (levelMem[level]) return Promise.resolve({ reg: levelMem[level].reg, g: cellsOf(levelMem[level]) });
    if (pvData && pvData[level]) {
      var parts = pvData[level].split('|');
      return Promise.resolve({ reg: parts[0].split('').map(function (ch) { return parseInt(ch, 36); }), g: parts[1] ? parts[1].split('.').map(Number) : [] });
    }
    return new Promise(function (resolve) {
      if (pvWorker === null) {
        try {
          pvWorker = new Worker('/js/worker.js?v=' + BUILD);
          pvWorker.onmessage = function (ev) { var fn = pvWait[ev.data.level]; delete pvWait[ev.data.level]; if (fn) fn({ reg: ev.data.reg, g: cellsOf(ev.data) }); };
        } catch (e) { pvWorker = false; }
      }
      if (pvWorker === false) { var d = E.generate(level); resolve({ reg: d.reg, g: cellsOf(d) }); return; }
      pvWait[level] = resolve; pvWorker.postMessage({ level: level });
    });
  }
  function pvDraw(cv, level, reg, givens) {
    var n = E.spec(level).n, cols = colorsFor(level, n), px = 84 * Math.min(3, window.devicePixelRatio || 1), ctx = cv.getContext('2d');
    cv.width = cv.height = px;
    var gap = n > 20 ? 0.5 : 1, cs = (px - gap * (n + 1)) / n;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, px, px);
    for (var i = 0; i < n * n; i++) {
      ctx.fillStyle = cols[reg[i]];
      ctx.fillRect(gap + (i % n) * (cs + gap), gap + ((i / n) | 0) * (cs + gap), cs, cs);
    }
    (givens || []).forEach(function (k) {                // vorgegebene Pandas: kleiner Panda-Kopf
      var x = gap + (k % n) * (cs + gap), y = gap + ((k / n) | 0) * (cs + gap), r = cs / 2;
      ctx.fillStyle = '#1A1628'; ctx.beginPath(); ctx.arc(x + r * 0.45, y + r * 0.55, r * 0.32, 0, 7); ctx.arc(x + r * 1.55, y + r * 0.55, r * 0.32, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x + r, y + r * 1.1, r * 0.72, 0, 7); ctx.fill();
      ctx.fillStyle = '#1A1628'; ctx.beginPath(); ctx.arc(x + r * 0.7, y + r * 1.05, r * 0.2, 0, 7); ctx.arc(x + r * 1.3, y + r * 1.05, r * 0.2, 0, 7); ctx.fill();
    });
  }
  function pvCard(level, label) {
    var sp = E.spec(level), me = level === S.level, card = document.createElement('div');
    card.className = 'pv' + (me ? ' me' : '');
    card.innerHTML = '<canvas aria-hidden="true"></canvas><div class="info"><b></b><small></small><div class="tags"></div>' +
      '<button class="btn outline">Ausprobieren</button></div>';
    card.querySelector('b').textContent = label || ('Level ' + fmt(level));
    card.querySelector('small').textContent = sp.n + ' × ' + sp.n + ' Felder · ' + sp.n + ' Farben · IQ ' + sp.iq;
    var tags = card.querySelector('.tags');
    [[sp.tierName, 't-' + sp.tier]].concat(sp.boss ? [['Boss', 't-E']] : [], sp.givens ? [[sp.givens + ' Panda' + (sp.givens > 1 ? 's' : '') + ' vorgegeben', 't-M']] : [], sp.lives < 3 ? [[sp.lives === 1 ? 'Nur 1 Leben' : 'Nur 2 Leben', 't-S']] : []).forEach(function (t) {
      var sEl = document.createElement('span'); sEl.className = t[1]; sEl.textContent = t[0]; tags.appendChild(sEl);
    });
    card.querySelector('button').addEventListener('click', function () { startGame(level); });
    var cv = card.querySelector('canvas');
    pvBuild(level).then(function (d) { pvDraw(cv, level, d.reg, d.g); });
    return card;
  }
  function openPreview() {
    var max = E.MAX_N, from = firstLevelWith(max);
    $('#pv-max').textContent = 'Die Felder wachsen mit dem Level: von 5 × 5 bis ' + max + ' × ' + max + ' mit ' + max + ' Farben (ab etwa Level ' + fmt(from) +
      '). Jedes Level hat seine eigene Schwierigkeit, jedes 10. ist ein Boss-Level.';
    var list = $('#pv-list'); list.innerHTML = '';
    openModal('m-preview');
    pvLoad().then(function () {
      list.appendChild(pvCard(S.level, 'Dein Level ' + fmt(S.level)));
      PV_LEVELS.forEach(function (l) { if (l !== S.level) list.appendChild(pvCard(l)); });
      // zuletzt gesuchtes Level bleibt oben stehen, solange es noch im Suchfeld steht
      var inField = Math.floor(Number($('#pv-level').value));
      if (pvPick && inField === pvPick) { var card = pvCard(pvPick); card.classList.add('pick'); list.insertBefore(card, list.firstChild); }
      else pvPick = 0;
      $('#m-preview .sheet').scrollTop = 0;
    });
  }
  var pvPick = 0;
  function pvShow() {
    var lv = Math.floor(Number($('#pv-level').value));
    if (!(lv >= 1 && lv <= 99999)) { toast('Gib ein Level zwischen 1 und 99.999 ein.'); return; }
    $('#pv-level').blur();
    var list = $('#pv-list'), old = list.querySelector('.pv.pick');
    if (old) old.remove();
    var card = pvCard(lv); card.classList.add('pick');
    list.insertBefore(card, list.firstChild);
    pvPick = lv;
  }

  // ---------- Regeln erklärt: groß, kurz und mit kleiner Animation ----------
  var DEMO_REG = [0, 0, 1, 1, 1, 0, 0, 1, 2, 2, 3, 0, 0, 2, 2, 3, 3, 4, 4, 2, 3, 3, 4, 4, 4];
  var DEMO_COL = ['#6BA4E0', '#E07A9B', '#4FB3A9', '#F0A04B', '#C9A27E'];
  var RULE_INFO = [
    { title: '1 Panda pro Farbe', text: 'Jede Farbe bekommt genau einen Panda. Sitzt einer drin, ist die Farbe voll: Alle anderen Felder dieser Farbe bekommen ein X.' },
    { title: '1 Panda pro Zeile und Spalte', text: 'In jeder Zeile und in jeder Spalte sitzt genau ein Panda. Sein Platz sperrt also die ganze Zeile und die ganze Spalte.' },
    { title: 'Pandas berühren sich nicht', text: 'Pandas brauchen Platz. Kein Panda darf einen anderen berühren, auch nicht schräg an der Ecke. Die 8 Felder rundherum bleiben frei.' }
  ];
  // Was die Animation pro Regel zeigt. Felder als Zeile * 5 + Spalte.
  function demoPlan(r) {
    var regionOf = function (R) { var o = []; for (var k = 0; k < 25; k++) if (DEMO_REG[k] === R) o.push(k); return o; };
    if (r === 0) return { q: 0, bad: 12, lit: regionOf(0), xs: [1, 5, 6, 11, 12],
      c1: 'Das ist die blaue Farbe. Ein Panda kommt hinein.', c2: 'Ein zweiter Panda in derselben Farbe? Geht nicht!', c3: 'Darum bekommt der Rest der Farbe ein X.' };
    if (r === 1) {
      var line = [10, 11, 12, 14, 3, 8, 18, 23];
      line.sort(function (a, b) { var d = function (k) { return Math.abs(((k / 5) | 0) - 2) + Math.abs(k % 5 - 3); }; return d(a) - d(b); });
      return { q: 13, bad: 10, lit: line.concat([13]), xs: line,
        c1: 'Ein Panda sitzt in der 3. Zeile und der 4. Spalte.', c2: 'Noch einer in derselben Zeile? Geht nicht!', c3: 'Darum bekommen seine Zeile und seine Spalte ein X.' };
    }
    var ring = [6, 7, 8, 13, 18, 17, 16, 11];
    return { q: 12, bad: 18, lit: ring.concat([12]), xs: ring,
      c1: 'Ein Panda sitzt in der Mitte.', c2: 'Schräg daneben? Das ist auch Berühren. Geht nicht!', c3: 'Darum bekommen alle 8 Felder drumherum ein X.' };
  }
  var demo = { rule: 0, timers: [] };
  function demoStop() { demo.timers.forEach(clearTimeout); demo.timers = []; }
  function demoAt(ms, fn) { demo.timers.push(setTimeout(fn, ms)); }
  function demoRun() {
    demoStop();
    var r = demo.rule, plan = demoPlan(r), board = $('#rule-board'), cap = $('#rule-cap'), html = '', k;
    for (k = 0; k < 25; k++) html += '<div class="cell" style="background:' + DEMO_COL[DEMO_REG[k]] + '"></div>';
    board.innerHTML = html; board.className = 'demo-board';
    var C = Array.prototype.slice.call(board.children);
    var say = function (t, bad) { cap.textContent = t; cap.classList.toggle('bad', !!bad); };
    say('\u00a0'); var t = 450;
    demoAt(t, function () {
      board.classList.add('focus');
      if (r === 0) plan.lit.forEach(function (j) { C[j].classList.add('lit'); });
      say(plan.c1);
    });
    t += r === 0 ? 1100 : 350;
    demoAt(t, function () { C[plan.q].classList.add('q', 'lit'); C[plan.q].innerHTML = pandaSvg(plan.q); sounds.place(); });
    t += 1400;
    demoAt(t, function () {                                  // zweiter Panda: beide erschrecken, roter Strich mit X
      var a = C[plan.bad], b = C[plan.q];
      a.classList.add('lit', 'nope'); a.innerHTML = '<span class="ghost panda">' + icon('i-shock') + '</span>'; b.innerHTML = icon('i-shock');
      var x1 = a.offsetLeft + a.offsetWidth / 2, y1 = a.offsetTop + a.offsetHeight / 2, x2 = b.offsetLeft + b.offsetWidth / 2, y2 = b.offsetTop + b.offsetHeight / 2;
      var len = Math.ceil(Math.sqrt((x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1))) + 2, xs = a.offsetWidth * 0.44, mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
      var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'conflict');
      svg.innerHTML = '<line class="glow" x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '"/>' +
        '<line class="over" x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" style="--len:' + len + '"/>' +
        '<use class="mark" href="#i-x" x="' + (mx - xs / 2) + '" y="' + (my - xs / 2) + '" width="' + xs + '" height="' + xs + '"/>';
      board.appendChild(svg);
      say(plan.c2, true); sounds.bad();
    });
    t += 2000;
    demoAt(t, function () {
      var sv = board.querySelector('.conflict'); if (sv) sv.remove();
      C[plan.bad].innerHTML = ''; C[plan.bad].classList.remove('nope', 'lit');
      C[plan.q].innerHTML = pandaSvg(plan.q);
      plan.lit.forEach(function (j) { C[j].classList.add('lit'); });
      say(plan.c3);
    });
    t += 550;
    plan.xs.forEach(function (j, n) {
      demoAt(t + n * 140, function () { C[j].classList.add('x'); C[j].innerHTML = icon('i-x'); if (n % 2 === 0) sounds.x(); });
    });
    t += plan.xs.length * 140 + 2300;
    demoAt(t, function () { board.classList.remove('focus'); plan.lit.forEach(function (j) { C[j].classList.remove('lit'); }); });
    t += 1300;
    demoAt(t, demoRun);                                      // und von vorn
  }
  function openRule(r) {
    demo.rule = r;
    $('#rule-title').textContent = RULE_INFO[r].title;
    $('#rule-text').textContent = RULE_INFO[r].text;
    $$('.rule-tabs button').forEach(function (b) { var on = Number(b.getAttribute('data-r')) === r; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    openModal('m-rule');
    demoRun();
  }
  $$('#g-rules [data-rule]').forEach(function (el) {
    var go = function () { if (!G.busy) openRule(Number(el.getAttribute('data-rule'))); };
    el.addEventListener('click', go);
    el.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  });
  $$('.rule-tabs button').forEach(function (b) { b.addEventListener('click', function () { openRule(Number(b.getAttribute('data-r'))); }); });
  // Die Animation hört auf, sobald das Fenster zu ist
  new MutationObserver(function () { if ($('#m-rule').hidden) demoStop(); }).observe($('#m-rule'), { attributes: true, attributeFilter: ['hidden'] });

  // ---------- Anzeige: Einstellungen und Konten ----------
  function renderSettings() {
    $('#app-version').textContent = 'Version ' + versionText(BUILD);
    $('#acc-title').textContent = S.name;
    $('#acc-id').textContent = S.id;
    $('#fc-mine').textContent = S.fc || '····-····';
    var box = $('#acc-list');
    box.innerHTML = '';
    accounts.forEach(function (a) {
      var row = document.createElement('div');
      row.className = 'acc' + (a.id === S.id ? ' active' : '');
      var d = document.createElement('div'), b = document.createElement('b'), c = document.createElement('code');
      b.textContent = (a.name || 'Panda') + ' · Level ' + (a.level || 1); c.textContent = a.id;
      d.appendChild(b); d.appendChild(c); row.appendChild(d);
      if (a.id === S.id) { var t = document.createElement('span'); t.className = 'tag'; t.textContent = 'Aktiv'; row.appendChild(t); }
      else {
        var btn = document.createElement('button');
        btn.className = 'btn outline'; btn.textContent = 'Benutzen';
        btn.addEventListener('click', function () { switchTo(a.id); });
        row.appendChild(btn);
      }
      box.appendChild(row);
    });
    $('#sw-sound').setAttribute('aria-checked', String(!!prefs.sound));
    $('#sw-vibe').setAttribute('aria-checked', String(!!prefs.vibe));
    var mi = music.info(), all = mi.shuffle && !mi.mix.length;
    $('#mu-track').textContent = mi.track; $('#mu-genre').textContent = mi.genreName + ' · ' + (mi.index + 1) + ' von ' + mi.count;
    if (document.activeElement !== $('#mu-vol')) $('#mu-vol').value = Math.round(music.volume() * 100);
    $('#mu-play').classList.toggle('paused', !mi.playing); $('#mu-play').setAttribute('aria-label', mi.playing ? 'Musik pausieren' : 'Musik weiterspielen');
    $('#mu-shuffle').classList.toggle('on', mi.shuffle); $('#mu-shuffle').setAttribute('aria-pressed', String(mi.shuffle));
    $('#mu-hint').textContent = !mi.shuffle ? 'Tippe ein Genre an. Mit Shuffle kommt alles durcheinander.' : all ? 'Shuffle: alle Genres. Tippe Genres an, um nur diese zu mischen.'
      : 'Shuffle: ' + mi.mix.map(function (g) { return music.genres.filter(function (x) { return x.id === g; })[0].name; }).join(', ');
    $$('#mu-genres button').forEach(function (b) {
      var g = b.getAttribute('data-genre'), on = mi.shuffle ? all || mi.mix.indexOf(g) >= 0 : g === mi.genre;
      b.classList.toggle('on', on); b.classList.toggle('soft-on', all); b.setAttribute('aria-pressed', String(on));
    });
    $('#sw-board').setAttribute('aria-checked', String(inBoard()));
    $$('#seg-theme button').forEach(function (b) { var on = b.getAttribute('data-theme') === prefs.theme; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
    renderSyncState();
  }
  function renderSyncState() {
    var el = $('#sync-state'), n = S.queue.length;
    if (net.store === false) el.textContent = 'Online-Speicher nicht eingerichtet: Konten lassen sich noch nicht auf andere Geräte holen.';
    else if (net.online === false) el.textContent = 'Offline' + (n ? ' · ' + n + ' Änderungen warten auf den Abgleich' : '');
    else if (n) el.textContent = n + ' Änderungen werden abgeglichen …';
    else el.textContent = S.known ? 'Alles gespeichert und abgeglichen.' : '';
  }
  function switchTo(id) {
    save();
    activate(id);
    board = null; G.level = 0; settingsFrom = 's-home';
    leaveStaleGame();
    renderAll();
    toast('Konto gewechselt: ' + S.name);
    sync();
  }
  async function login() {
    var raw = $('#in-uid').value.trim();
    if (/^ADMIN/i.test(raw.replace(/\s+/g, ''))) { openAdmin(raw); return; }
    var msg = $('#login-msg'), id = normalizeId($('#in-uid').value);
    if (!id) { msg.textContent = 'Das ist keine gültige User-ID. Sie sieht so aus: PANDA-XXXX-XXXX-XXXX.'; return; }
    if (id === S.id) { msg.textContent = 'Dieses Konto ist schon aktiv.'; return; }
    if (accounts.some(function (a) { return a.id === id; })) { $('#in-uid').value = ''; switchTo(id); return; }
    msg.textContent = 'Suche das Konto …';
    $('#b-login').disabled = true;
    var r = await post('/api/sync', { id: id, events: [] });
    $('#b-login').disabled = false;
    if (!r) { msg.textContent = 'Keine Verbindung. Zum Anmelden brauchst du Internet.'; return; }
    if (r.status === 503) { msg.textContent = 'Der Online-Speicher ist noch nicht eingerichtet. Ohne ihn lassen sich Konten nicht übertragen.'; return; }
    if (r.status === 410) { msg.textContent = 'Dieses Konto wurde gelöscht.'; return; }
    if (r.status === 404) { msg.textContent = 'Diese User-ID gibt es nicht, oder sie war über 30 Tage nicht aktiv. Öffne das Spiel einmal auf dem Gerät, auf dem du sie zuletzt genutzt hast.'; return; }
    if (r.status !== 200) { msg.textContent = 'Das hat gerade nicht geklappt. Versuch es gleich nochmal.'; return; }
    save();
    var st = freshState(id, r.json.state.name);
    ['level', 'coins', 'jokers', 'hints', 'skips', 'extra', 'solved', 'points', 'bestIQ'].forEach(function (k) { st[k] = r.json.state[k]; });
    st.known = true;
    if (r.json.snap && r.json.sig) { st.snap = r.json.snap; st.sig = r.json.sig; }
    store.set('pandoku.s.' + id, st);
    accounts.push({ id: id, name: st.name, level: st.level });
    $('#in-uid').value = '';
    msg.textContent = 'Dein vorheriges Konto bleibt auf diesem Gerät gespeichert.';
    switchTo(id);
  }

  // ---------- Admin: Spieler bearbeiten und löschen (nur mit dem Admin-Code) ----------
  var adm = { code: '', users: [], pub: null, delArm: 0 };
  function isAdminCode(raw) { return /^ADMIN/i.test(String(raw || '').replace(/\s+/g, '')); }
  async function openAdmin(code, msgEl) {
    var msg = msgEl || $('#login-msg');
    msg.textContent = 'Prüfe den Admin-Code …';
    var r = await post('/api/admin', { code: code, action: 'check' });
    if (!r || r.status !== 200) { msg.textContent = r && r.status === 403 ? 'Dieser Admin-Code stimmt nicht.' : 'Keine Verbindung zum Server.'; return; }
    msg.textContent = msgEl ? '' : 'Dein jetziges Konto bleibt auf diesem Gerät gespeichert.';
    $('#in-uid').value = ''; adm.code = code;
    if (msgEl) { $('#w-uid').value = ''; welcomeCheck(); }
    openModal('m-admin'); admList();
  }
  function admTime(ms) {
    if (!ms) return 'unbekannt';
    var d = Math.floor((Date.now() - ms) / 864e5);
    return d <= 0 ? 'heute' : d === 1 ? 'gestern' : 'vor ' + d + ' Tagen';
  }
  async function admList() {
    $('#adm-edit-view').hidden = true; $('#adm-list-view').hidden = false;
    $('#adm-info').textContent = 'Lade Spieler …';
    var r = await post('/api/admin', { code: adm.code, action: 'list' });
    if (!r || r.status !== 200) { $('#adm-info').textContent = 'Konnte die Spieler nicht laden.'; return; }
    adm.users = r.json.users; admRender();
  }
  function admRender() {
    var q = $('#adm-search').value.trim().toLowerCase(), box = $('#adm-list'), list = adm.users.filter(function (u) { return !q || u.name.toLowerCase().indexOf(q) >= 0; });
    $('#adm-info').textContent = adm.users.length + ' Spieler' + (q ? ', ' + list.length + ' passen' : '') + '. Antippen zum Bearbeiten.';
    box.innerHTML = '';
    list.forEach(function (u) {
      var row = document.createElement('div'); row.className = 'lb-row adm-row'; row.setAttribute('role', 'button');
      var i = document.createElement('i'); i.textContent = u.rank;
      var sp = document.createElement('span'); sp.textContent = u.name;
      var sm = document.createElement('small'); sm.textContent = fmtTime(u.time) + ' · ' + admTime(u.seen) + (u.board === false ? ' · nicht in der Bestenliste' : '');
      var b = document.createElement('b'); b.textContent = 'Level ' + fmt(u.level);
      sp.appendChild(document.createElement('br')); sp.appendChild(sm);
      row.appendChild(i); row.appendChild(sp); row.appendChild(b);
      row.addEventListener('click', function () { admOpen(u.pub); });
      box.appendChild(row);
    });
  }
  async function admOpen(pub) {
    adm.pub = pub; adm.delArm = 0;
    $('#adm-del').textContent = 'Spieler löschen'; $('#adm-msg').textContent = 'Lade …';
    $('#adm-list-view').hidden = true; $('#adm-edit-view').hidden = false;
    var r = await post('/api/admin', { code: adm.code, action: 'get', pub: pub });
    if (!r || r.status !== 200) { $('#adm-msg').textContent = 'Dieses Konto gibt es nicht mehr (vielleicht schon gelöscht).'; return; }
    var u = r.json.user;
    $('#adm-title').textContent = u.name;
    $('#adm-sub').textContent = 'Geschafft: ' + fmt(u.solved) + ' Level · Spielzeit ' + fmtTime(u.playtime) + ' · Erfolge ' + E.achievementCount(u) + ' / ' + E.ACHIEVEMENTS.length;
    $('#adm-name').value = u.name; $('#adm-level').value = u.level; $('#adm-coins').value = u.coins;
    $('#adm-jokers').value = u.jokers; $('#adm-hints').value = u.hints; $('#adm-skips').value = u.skips;
    $('#adm-extra').value = u.extra || 0; $('#adm-bamboo').value = u.bamboo || 0; $('#adm-minutes').value = Math.round((u.playtime || 0) / 60);
    $('#adm-solved').value = u.solved || 0; $('#adm-streak').value = u.bestStreak || 0; $('#adm-iq').value = u.bestIQ || 0;
    $('#adm-msg').textContent = '';
  }
  $('#adm-search').addEventListener('input', admRender);
  $('#adm-back').addEventListener('click', admList);
  $('#b-admin-x').addEventListener('click', function () { $('#m-admin').hidden = true; adm.code = ''; adm.users = []; });
  $('#adm-name').addEventListener('input', function () { this.classList.remove('bad'); });
  $('#adm-save').addEventListener('click', async function () {
    var f = { name: $('#adm-name').value, level: $('#adm-level').value, coins: $('#adm-coins').value, jokers: $('#adm-jokers').value, hints: $('#adm-hints').value,
      skips: $('#adm-skips').value, extra: $('#adm-extra').value, bamboo: $('#adm-bamboo').value, minutes: $('#adm-minutes').value,
      solved: $('#adm-solved').value, bestStreak: $('#adm-streak').value, bestIQ: $('#adm-iq').value };
    $('#adm-msg').textContent = 'Speichere …';
    var r = await post('/api/admin', { code: adm.code, action: 'update', pub: adm.pub, fields: f });
    if (!r || r.status !== 200) { $('#adm-msg').textContent = 'Speichern hat nicht geklappt.'; return; }
    if (!r.json.ok) { $('#adm-msg').textContent = 'Diesen Namen hat schon jemand anderes.'; $('#adm-name').classList.add('bad'); return; }
    $('#adm-msg').textContent = 'Gespeichert. Das Gerät des Spielers übernimmt es in wenigen Sekunden.';
    checkAccount();
    $('#adm-title').textContent = r.json.user.name;
  });
  $('#adm-del').addEventListener('click', async function () {
    if (!adm.delArm) { adm.delArm = 1; this.textContent = 'Wirklich löschen? Nochmal tippen'; return; }
    var r = await post('/api/admin', { code: adm.code, action: 'delete', pub: adm.pub });
    if (!r || r.status !== 200) { $('#adm-msg').textContent = 'Löschen hat nicht geklappt.'; return; }
    toast('Spieler gelöscht'); admList(); board = null; loadBoard(); checkAccount();
  });
  $('#adm-rekey').addEventListener('click', async function () {
    $('#adm-msg').textContent = 'Erzeuge neue User-ID …';
    var r = await post('/api/admin', { code: adm.code, action: 'rekey', pub: adm.pub });
    if (!r || r.status !== 200) { $('#adm-msg').textContent = 'Das hat nicht geklappt.'; return; }
    $('#m-admin').hidden = true; adm.code = '';
    $('#in-uid').value = r.json.id;
    await login();
    toast('Neue User-ID: ' + r.json.id);
  });

  // ---------- Shop ----------
  var SHOP = [
    { item: 'bamboo', name: 'Bambus', desc: 'Füttere den Panda auf dem Startbildschirm: 30 Minuten lang doppelte Coins für jedes geschaffte Level.', icon: 'i-bamboo', tint: '#DDF0D2' },
    { item: 'joker', name: 'Joker', desc: 'Setzt einen richtigen Panda aufs Feld.', icon: 'i-wink', tint: '#EDE7FB' },
    { item: 'hint', name: 'Tipp', desc: 'Zeigt den nächsten logischen Schritt mit Erklärung.', icon: 'i-bulb', tint: '#FDF1D3' },
    { item: 'skip', name: 'Skip', desc: 'Überspringt ein Level. Für das übersprungene Level gibt es keine Coins.', icon: 'i-skip', tint: '#FDE7CF' },
    { item: 'life', name: 'Extra-Leben', desc: 'Rettet dich einmal, wenn alle Leben weg sind.', icon: 'i-bamboo-plus', tint: '#E3F3DA' },
    { item: 'pack', name: 'Joker-Paket', desc: 'Fünf Joker mit Rabatt.', icon: 'i-wink', tint: '#DDF0EE', badge: '×5' },
    { item: 'hintpack', name: 'Tipp-Paket', desc: 'Fünf Tipps mit Rabatt.', icon: 'i-bulb', tint: '#FCE6B0', badge: '×5' }
  ];
  function renderShop() {
    var have = { joker: S.jokers, hint: S.hints, skip: S.skips || 0, life: S.extra, pack: S.jokers, hintpack: S.hints, bamboo: S.bamboo || 0 };
    // Bei den Paketen steht dazu, wovon man so viele hat
    var unit = { pack: ['Joker', 'Joker'], hintpack: ['Tipp', 'Tipps'] };
    $('#shop-list').innerHTML = SHOP.map(function (it) {
      var price = RULES.prices[it.item], n = have[it.item], u = unit[it.item];
      var own = '<span class="own' + (n ? '' : ' none') + '" data-own="' + it.item + '">Du hast <b>' + fmt(n) + '</b>' + (u ? ' ' + (n === 1 ? u[0] : u[1]) : '') + '</span>';
      return '<div class="item"><div class="pic" style="background:' + it.tint + '">' + icon(it.icon) + (it.badge ? '<em>' + it.badge + '</em>' : '') + '</div>' +
        '<div class="txt"><div class="name-row"><b>' + it.name + '</b>' + own + '</div><span>' + it.desc + '</span></div>' +
        '<button class="btn primary" data-buy="' + it.item + '"' + (S.coins < price ? ' disabled' : '') + '>' + icon('i-coin') + fmt(price) + '</button></div>';
    }).join('');
  }
  function buy(item) {
    var price = RULES.prices[item];
    if (!price || S.coins < price) { toast('Dafür reichen deine Coins nicht.'); return; }
    S.coins -= price; S.spent = (S.spent || 0) + price;
    if (item === 'joker') S.jokers += 1; else if (item === 'pack') S.jokers += 5; else if (item === 'hint') S.hints += 1; else if (item === 'hintpack') S.hints += 5; else if (item === 'bamboo') S.bamboo = (S.bamboo || 0) + 1;
    else if (item === 'skip') S.skips = (S.skips || 0) + 1; else S.extra += 1;
    sounds.buy();
    enqueue({ t: 'buy', item: item });
    renderAll();
    // die neue Anzahl kurz hüpfen lassen (beim Paket auch beim einzelnen Gegenstand)
    var same = { pack: 'joker', joker: 'pack', hint: 'hintpack', hintpack: 'hint' };
    [item, same[item]].forEach(function (k) { var el = k && document.querySelector('[data-own="' + k + '"]'); if (el) el.classList.add('bump'); });
  }

  // ---------- Panda-Style: Aussehen, Bildchen, Anpassen mit Anprobieren ----------
  var SLOT_NAMES = { hat: 'Kopf', eyes: 'Brille', neck: 'Hals', body: 'Oberteil', legs: 'Hose', feet: 'Schuhe', back: 'Rücken', fx: 'Effekt', hand: 'Hände', wrist: 'Uhr' };
  function isFaceSlot(k) { return k === 'hat' || k === 'eyes' || k === 'neck'; }
  var avCache = {};
  // Bild eines Pandas: kind 'face' (Profilbild) oder 'body' (ganzer Panda)
  function pandaUrl(style, kind) {
    style = E.cleanStyle(style);
    var key = (kind || 'face') + style;
    if (!avCache[key] && window.PandokuMascot && PandokuMascot._face) {
      try { avCache[key] = kind === 'body' ? PandokuMascot._body(style).url : PandokuMascot._face({ style: style }, 1.12).url; } catch (e) { /* ohne Bild */ }
    }
    return avCache[key] || '';
  }
  function avatarUrl(style) { return pandaUrl(style, 'face'); }
  function lookParts(str) { var a = String(str || S.look || 'm').split('|'), o = { g: a[0] === 'w' ? 'w' : 'm' }; E.SLOTS.forEach(function (k, i) { o[k] = a[i + 1] || ''; }); return o; }
  function lookStr(o) { return [o.g].concat(E.SLOTS.map(function (k) { return o[k] || ''; })).join('|'); }
  function idOf(v) { return String(v || '').split(':')[0]; }
  function colOf(v) { return String(v || '').split(':')[1] || ''; }
  function setLook(o) {
    var v = E.cleanStyle(lookStr(o), S);
    if (v === S.look) return;
    S.look = v; enqueue({ t: 'look', look: v });
    applyStyle(); renderAll();
  }
  var styleSent = null;
  function applyStyle() {
    if (!S) return;
    if (styleSent !== S.look && window.PandokuMascot && PandokuMascot.setStyle) { styleSent = S.look; PandokuMascot.setStyle(S.look || 'm||||||||||'); }
    var u = avatarUrl(S.look);
    ['#h-avatar', '#acc-avatar', '#hs-avatar'].forEach(function (sel) { var el = $(sel); if (el && el.getAttribute('src') !== u) el.src = u; });
  }
  // Anprobieren: pro Platz ein noch nicht gekauftes Teil ('id:farbe'). Mehrere gleichzeitig, gekauft wird alles zusammen.
  var tryOn = {}, lookTab = 'outfits', tryBundle = null;   // tryBundle: ein ganzes Outfit in der Anprobe (20 % günstiger)
  function previewLook() {
    var o = lookParts();
    if (tryBundle) { var bp = E.OUTFIT[tryBundle].parts; Object.keys(bp).forEach(function (k) { o[k] = bp[k]; }); }
    Object.keys(tryOn).forEach(function (k) { o[k] = tryOn[k]; });
    return o;
  }
  function pickBundle(id) {
    var of = E.OUTFIT[id], deal = E.outfitDeal(S, id);
    tryOn = {};
    if (!deal.missing.length) { tryBundle = null; var o = lookParts(); Object.keys(of.parts).forEach(function (k) { o[k] = of.parts[k]; }); setLook(o); return; }   // schon alles da: anziehen
    if (tryBundle === id) { tryBundle = null; return; }
    tryBundle = id;
    Object.keys(of.parts).forEach(function (k) { if (!E.owns(S, idOf(of.parts[k]))) tryOn[k] = of.parts[k]; });
  }
  function cartItems() { return E.SLOTS.filter(function (k) { return tryOn[k]; }).map(function (k) { return E.COS[idOf(tryOn[k])]; }); }
  function cartFull() { return cartItems().reduce(function (n, it) { return n + it.price; }, 0); }
  function cartTotal() { return tryBundle ? E.outfitDeal(S, tryBundle).price : cartFull(); }
  function renderLook() {
    var L = lookParts(), P = previewLook(), pv = pandaUrl(lookStr(P), 'body'), items = cartItems(), total = cartTotal();
    $$('[data-look]').forEach(function (box) {
      if (box.offsetParent === null) return;               // nur zeichnen, was man sieht
      if (!box.firstChild) {
        box.innerHTML = '<div class="look-stage"><img class="look-big av-img" alt="Dein Panda"></div>' +
          '<div class="seg seg2" role="radiogroup" aria-label="Panda"><button role="radio" data-g="m">Panda</button><button role="radio" data-g="w">Pandadame</button></div>' +
          '<div class="slot-tabs" role="tablist"><button role="tab" data-slot="outfits" class="tab-out">Outfits</button>' + E.SLOTS.map(function (k) { return '<button role="tab" data-slot="' + k + '">' + SLOT_NAMES[k] + '</button>'; }).join('') + '</div>' +
          '<div class="color-row"></div><div class="item-grid"></div>' +
          '<div class="buy-bar" hidden><div class="buy-info"><b></b><span></span></div><button class="btn soft" data-act="clear">Leeren</button><button class="btn primary" data-act="buy"></button></div>';
        $$('[data-g]', box).forEach(function (b) { b.addEventListener('click', function () { var o = lookParts(); o.g = b.getAttribute('data-g'); setLook(o); renderLook(); }); });
        $$('[data-slot]', box).forEach(function (b) { b.addEventListener('click', function () { lookTab = b.getAttribute('data-slot'); renderLook(); }); });
        box.querySelector('[data-act="clear"]').addEventListener('click', function () { tryOn = {}; tryBundle = null; renderLook(); });
        box.querySelector('[data-act="buy"]').addEventListener('click', askBuy);
      }
      var img = box.querySelector('.look-big'); if (img.getAttribute('src') !== pv) img.src = pv;
      $$('[data-g]', box).forEach(function (b) { var on = b.getAttribute('data-g') === L.g; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
      $$('[data-slot]', box).forEach(function (b) {
        var k = b.getAttribute('data-slot'); b.classList.toggle('on', k === lookTab); b.classList.toggle('has', !!P[k]); b.classList.toggle('try', !!tryOn[k]);
      });
      var isOut = lookTab === 'outfits';
      box.querySelector('.color-row').hidden = isOut; box.querySelector('.item-grid').hidden = isOut;
      var og = box.querySelector('.outfit-grid'); if (!og) { og = document.createElement('div'); og.className = 'outfit-grid'; box.insertBefore(og, box.querySelector('.buy-bar')); }
      og.hidden = !isOut;
      if (isOut) renderOutfits(og, L);
      var slot = isOut ? 'hat' : lookTab, cur = P[slot], curId = idOf(cur);
      // Farben für das Teil, das an diesem Platz gerade sitzt
      var cr = box.querySelector('.color-row'); cr.innerHTML = '';
      if (curId) {
        var lab = document.createElement('span'); lab.textContent = 'Farbe'; cr.appendChild(lab);
        E.COLORS.forEach(function (col) {
          var d = document.createElement('button'); d.className = 'dot' + (colOf(cur) === col.id ? ' on' : ''); d.style.background = col.hex; d.setAttribute('aria-label', col.name); d.title = col.name;
          d.addEventListener('click', function () {
            if (tryOn[slot]) { tryOn[slot] = curId + ':' + col.id; renderLook(); }
            else { var o = lookParts(); o[slot] = curId + ':' + col.id; setLook(o); renderLook(); }
          });
          cr.appendChild(d);
        });
      } else { var none = document.createElement('small'); none.className = 'hint'; none.textContent = 'Wähle ein Teil, dann kannst du seine Farbe ändern.'; cr.appendChild(none); }
      var grid = box.querySelector('.item-grid'); grid.innerHTML = '';
      [{ id: '', name: 'Ohne' }].concat(E.COSMETICS.filter(function (c) { return c.slot === slot; })).forEach(function (c) {
        var have = !c.id || E.owns(S, c.id), trying = !!c.id && idOf(tryOn[slot]) === c.id, worn = !tryOn[slot] && idOf(L[slot]) === c.id;
        var t = document.createElement('button'); t.className = 'ltile' + (trying || worn ? ' on' : '') + (trying ? ' try' : '');
        var pk = document.createElement('span'); pk.className = 'peek'; pk.setAttribute('role', 'button'); pk.setAttribute('aria-label', c.name + ' am ganzen Panda ansehen');
        var th = document.createElement('img'); th.className = 'av-img'; th.alt = ''; pk.appendChild(th); pk.insertAdjacentHTML('beforeend', '<i>' + icon('i-eye') + '</i>'); t.appendChild(pk);
        if (c.id) pk.addEventListener('click', function (e) { e.stopPropagation(); openPeek(c, slot, have, trying || worn, function () { t.click(); }); });
        var one = { g: L.g }; if (c.id) one[slot] = c.id + ':' + (curId === c.id ? colOf(cur) : c.col);
        queuePreview(th, lookStr(one), isFaceSlot(slot) ? 'face' : 'body');
        var nm = document.createElement('b'); nm.textContent = c.name; t.appendChild(nm);
        if (ANIMATED[c.id]) { var star = document.createElement('i'); star.className = 'anim-star'; star.textContent = '✦'; star.title = 'bewegt sich'; t.appendChild(star); }
        var st = document.createElement('small');
        if (trying) st.textContent = 'Anprobiert · ' + fmt(c.price);
        else if (worn) st.textContent = c.id ? 'Angezogen' : 'Nichts an';
        else if (have) st.textContent = c.id ? 'Gekauft' : '';
        else st.innerHTML = icon('i-coin') + fmt(c.price);
        t.appendChild(st);
        t.addEventListener('click', function () {
          tryBundle = null;
          if (!c.id) { delete tryOn[slot]; var o0 = lookParts(); o0[slot] = ''; setLook(o0); }
          else if (have) { delete tryOn[slot]; var o = lookParts(); if (idOf(o[slot]) !== c.id) { o[slot] = c.id + ':' + c.col; setLook(o); } }
          else if (trying) delete tryOn[slot];
          else tryOn[slot] = c.id + ':' + c.col;
          renderLook();
        });
        grid.appendChild(t);
      });
      var bar = box.querySelector('.buy-bar'); bar.hidden = !items.length;
      if (items.length) {
        bar.querySelector('b').textContent = tryBundle ? E.OUTFIT[tryBundle].name : items.length === 1 ? items[0].name : items.length + ' Teile';
        bar.querySelector('span').innerHTML = icon('i-coin') + fmt(total) + (tryBundle ? ' <s>' + fmt(cartFull()) + '</s>' : '') + (S.coins < total ? ' · dir fehlen ' + fmt(total - S.coins) : '');
        var bb = bar.querySelector('[data-act="buy"]'); bb.textContent = 'Kaufen'; bb.disabled = S.coins < total;
      }
    });
  }
  // Outfits: fertige Sets (günstiger als einzeln) und eigene, gespeicherte Outfits
  function renderOutfits(og, L) {
    og.innerHTML = '<h4>Fertige Outfits <small>20 % günstiger als einzeln</small></h4>';
    var grid = document.createElement('div'); grid.className = 'item-grid out2'; og.appendChild(grid);
    E.OUTFITS.forEach(function (of) {
      var deal = E.outfitDeal(S, of.id), o = { g: L.g }; Object.keys(of.parts).forEach(function (k) { o[k] = of.parts[k]; });
      var t = document.createElement('button'); t.className = 'ltile' + (tryBundle === of.id ? ' on try' : '');
      var th = document.createElement('img'); th.className = 'av-img big'; th.alt = ''; t.appendChild(th); queuePreview(th, lookStr(o), 'body');
      var nm = document.createElement('b'); nm.textContent = of.name; t.appendChild(nm);
      var st = document.createElement('small');
      if (!deal.missing.length) st.textContent = 'Gekauft · anziehen';
      else st.innerHTML = icon('i-coin') + fmt(deal.price) + ' <s>' + fmt(deal.full) + '</s>';
      t.appendChild(st);
      t.addEventListener('click', function () { pickBundle(of.id); renderLook(); });
      grid.appendChild(t);
    });
    var h = document.createElement('h4'); h.innerHTML = 'Meine Outfits <small>speichern und mit einem Tipp anziehen</small>'; og.appendChild(h);
    var mine = document.createElement('div'); mine.className = 'item-grid out2'; og.appendChild(mine);
    (S.saved || []).forEach(function (sv, n) {
      var t = document.createElement('div'); t.className = 'ltile' + (E.cleanStyle(sv, S) === S.look ? ' on' : ''); t.setAttribute('role', 'button'); t.tabIndex = 0;
      var th = document.createElement('img'); th.className = 'av-img big'; th.alt = ''; t.appendChild(th); queuePreview(th, sv, 'body');
      var nm = document.createElement('b'); nm.textContent = 'Outfit ' + (n + 1); t.appendChild(nm);
      var del = document.createElement('button'); del.className = 'out-del'; del.setAttribute('aria-label', 'Outfit ' + (n + 1) + ' löschen'); del.innerHTML = icon('i-close');
      del.addEventListener('click', function (e) { e.stopPropagation(); S.saved.splice(n, 1); save(); renderLook(); });
      t.appendChild(del);
      t.addEventListener('click', function () { tryOn = {}; tryBundle = null; setLook(lookParts(sv)); renderLook(); });
      mine.appendChild(t);
    });
    if ((S.saved || []).length < 8) {
      var add = document.createElement('button'); add.className = 'ltile add';
      add.innerHTML = '<span class="plus">+</span><b>Aktuelles Outfit speichern</b>';
      add.addEventListener('click', function () {
        S.saved = S.saved || [];
        if (S.saved.indexOf(S.look) >= 0) { toast('Dieses Outfit ist schon gespeichert.'); return; }
        S.saved.push(S.look); save(); toast('Outfit gespeichert'); renderLook();
      });
      mine.appendChild(add);
    }
  }
  // Kleines Fenster: das Teil am ganzen Panda ansehen, dann direkt zurück oder anprobieren
  var peekDo = null, peekStyle = 'm';
  // Teile, die sich bewegen (bekommen ein Sternchen)
  var ANIMATED = { angel: 1, dragon: 1, butterfly: 1, cape: 1, jetpack: 1, sparkle: 1, halo: 1, fire: 1, legend: 1, hearts: 1, snow: 1, gold: 1, ice: 1 };
  new MutationObserver(function () {
    if ($('#m-peek').hidden && window.PandokuMascot && PandokuMascot.unguest) { PandokuMascot.__g = true; PandokuMascot.unguest(); PandokuMascot.__g = false; }
  }).observe($('#m-peek'), { attributes: true, attributeFilter: ['hidden'] });
  $('#pk-canvas').addEventListener('click', function () { if (window.PandokuMascot) PandokuMascot.tap(); });
  function openPeek(c, slot, have, active, act) {
    var o = previewLook(); o[slot] = c.id + ':' + (idOf(o[slot]) === c.id ? colOf(o[slot]) : c.col);
    peekStyle = lookStr(o); $('#pk-anim').hidden = !ANIMATED[c.id];
    $('#pk-name').textContent = c.name;
    $('#pk-info').innerHTML = have ? 'Gekauft' : icon('i-coin') + fmt(c.price);
    var b = $('#pk-do'); b.hidden = !!active; b.textContent = have ? 'Anziehen' : 'Anprobieren';
    peekDo = act; openModal('m-peek');
    // live: der Panda läuft mit dem Teil herum, Flügel schlagen, Flammen flackern
    if (window.PandokuMascot && PandokuMascot.guest) { PandokuMascot.__g = true; PandokuMascot.guest($('#pk-canvas'), peekStyle); PandokuMascot.__g = false; }
  }
  function openStyle() { tryOn = {}; tryBundle = null; lookTab = 'outfits'; openModal('m-style'); renderLook(); $('#m-style .sheet').scrollTop = 0; }
  // Kaufen: erst nachfragen, mit Liste und Summe
  function askBuy() {
    var items = cartItems(), total = cartTotal();
    if (!items.length) return;
    if (S.coins < total) { toast('Dafür reichen deine Coins nicht.'); return; }
    $('#cf-list').innerHTML = items.map(function (it) { return '<div><span>' + it.name + ' <small>' + SLOT_NAMES[it.slot] + '</small></span><b>' + icon('i-coin') + fmt(it.price) + '</b></div>'; }).join('') +
      (tryBundle ? '<div class="deal"><span>Outfit-Rabatt (' + E.OUTFIT[tryBundle].name + ')</span><b>−' + fmt(cartFull() - total) + '</b></div>' : '') +
      '<div class="total"><span>Zusammen</span><b>' + icon('i-coin') + fmt(total) + '</b></div>';
    $('#cf-text').textContent = 'Bist du sicher? Danach hast du noch ' + fmt(S.coins - total) + ' Coins. Gekauftes bleibt für immer deins.';
    cfMode = 'buy'; $('#cf-title').textContent = 'Wirklich kaufen?'; $('#cf-yes').textContent = 'Ja, kaufen';
    openModal('m-confirm');
  }
  function buyCart() {
    var items = cartItems(), total = cartTotal(), o = lookParts();
    if (!items.length || S.coins < total) { $('#m-confirm').hidden = true; return; }
    if (tryBundle) {
      var bp = E.OUTFIT[tryBundle].parts;
      if (!E.buyOutfit(S, tryBundle)) { $('#m-confirm').hidden = true; return; }
      S.queue.push({ t: 'buy', item: 'set:' + tryBundle });
      Object.keys(bp).forEach(function (k) { o[k] = tryOn[k] || bp[k]; });
    } else items.forEach(function (it) {
      if (!E.buyCosmetic(S, it.id)) return;
      S.queue.push({ t: 'buy', item: 'cos:' + it.id });
      o[it.slot] = tryOn[it.slot];
    });
    tryOn = {}; tryBundle = null;
    save(); sounds.buy(); vibe([20, 30, 20]);
    $('#m-confirm').hidden = true;
    setLook(o); syncSoon(); renderAll();
    toast(items.length === 1 ? items[0].name + ' gekauft und angezogen!' : items.length + ' Teile gekauft und angezogen!');
  }
  // Vorschaubilder nacheinander zeichnen, damit nichts ruckelt
  var pvQueue = [], pvBusy = false;
  function queuePreview(img, style, kind) {
    var key = (kind || 'face') + E.cleanStyle(style);
    if (avCache[key]) { img.src = avCache[key]; return; }
    pvQueue.push([img, style, kind]);
    if (!pvBusy) { pvBusy = true; setTimeout(drainPreview, 16); }
  }
  function drainPreview() {
    var job = pvQueue.shift();
    if (!job) { pvBusy = false; return; }
    if (job[0].isConnected) job[0].src = pandaUrl(job[1], job[2]);
    setTimeout(drainPreview, job[0].isConnected ? 16 : 0);
  }
  var shopTab = 'perks';
  function setShopTab(t) {
    shopTab = t;
    $$('#shop-tabs button').forEach(function (b) { var on = b.getAttribute('data-tab') === t; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    $('#shop-list').hidden = t !== 'perks'; $('#shop-hint').hidden = t !== 'perks'; $('#shop-style').hidden = t !== 'style';
    if (t === 'style') renderLook();
  }

  // ---------- Bambus: füttern und doppelte Coins ----------
  function boostLeft() { return Math.max(0, (S.boostUntil || 0) - Date.now()); }
  function fmtLeft(ms) {
    var m = Math.ceil(ms / 60000);
    return m >= 60 ? Math.floor(m / 60) + ' Std ' + (m % 60) + ' Min' : m + ' Min';
  }
  function renderBoost() {
    if (!S) return;
    var on = consented() && boostLeft() > 0, n = S.bamboo || 0;
    $$('.pill.coins').forEach(function (p) { p.classList.toggle('boosted', on); });
    var b = $('#b-bamboo');
    b.hidden = !consented() || n <= 0;
    $('#bamboo-n').textContent = n;
    if (b.hidden) { b.classList.remove('armed'); clearTimeout(bambooArm); }
  }
  var bambooArm = 0, feasting = 0;
  function feedBamboo() {
    if ((S.bamboo || 0) <= 0 || Date.now() < feasting) return;
    var b = $('#b-bamboo');
    // Erst nachfragen (ein Bambus kostet 300 Coins), beim zweiten Tippen wird gefüttert
    if (!b.classList.contains('armed')) {
      b.classList.add('armed'); $('#bamboo-txt').textContent = 'Sicher?';
      clearTimeout(bambooArm); bambooArm = setTimeout(function () { b.classList.remove('armed'); $('#bamboo-txt').textContent = 'Füttern'; }, 3200);
      return;
    }
    clearTimeout(bambooArm); b.classList.remove('armed'); $('#bamboo-txt').textContent = 'Füttern';
    var at = Date.now(), had = boostLeft() > 0;
    if (!E.useBamboo(S, at)) return;
    enqueue({ t: 'use', item: 'bamboo', at: at });
    feasting = at + 14000;
    if (window.PandokuMascot && window.PandokuMascot.feast) window.PandokuMascot.feast();
    sounds.buy(); vibe([20, 30, 20]);
    renderAll();
    $$('.pill.coins').forEach(function (p) { p.classList.remove('pop'); void p.offsetWidth; p.classList.add('pop'); });
    toast(had ? 'Boost verlängert: noch ' + fmtLeft(boostLeft()) + ' doppelte Coins' : 'Doppelte Coins für ' + RULES.boostMin + ' Minuten!');
  }
  setInterval(renderBoost, 5000);

  // ---------- Spiel ----------
  var BASE = ['#E07A9B', '#4FB3A9', '#F0A04B', '#8C6FE6', '#7CC37A', '#C9A27E', '#F2CF5B', '#6BA4E0'];
  var MORE = ['#F4B8C8', '#3E7C6F', '#B5553C', '#C7B8F5', '#BFDD7A', '#8A6A52', '#FFE9A8', '#3F5FA8', '#9AD9E6', '#D45D5D', '#A8A8B8', '#5C4A8A',
    '#D98CE8', '#2E8B57', '#FFC9AA', '#1E7FA6', '#C9D94A', '#7A2E4E', '#94B8A2', '#E8875F', '#4B4B5E', '#A97BD9'];
  var DARK = { '#3E7C6F': 1, '#B5553C': 1, '#8A6A52': 1, '#3F5FA8': 1, '#5C4A8A': 1, '#D45D5D': 1, '#2E8B57': 1, '#1E7FA6': 1, '#7A2E4E': 1, '#4B4B5E': 1 };
  function colorsFor(level, n) {
    var pool = BASE.concat(MORE.slice(0, Math.max(0, n - 8))), seed = (level * 2654435761) >>> 0;
    for (var i = pool.length - 1; i > 0; i--) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      var j = seed % (i + 1), x = pool[i]; pool[i] = pool[j]; pool[j] = x;
    }
    return pool.slice(0, n);
  }
  var G = { level: 0, won: false };
  var boardEl = $('#g-board'), wrapEl = $('#g-wrap');

  function persistCur() {
    if (!G.n || G.won || G.test) return;
    var m = '';
    for (var i = 0; i < G.n * G.n; i++) m += G.wrong[i] === 2 ? '3' : G.wrong[i] ? '2' : G.manual[i] ? '1' : '0';
    S.cur = { v: E.VERSION, level: G.level, m: m, q: G.queens.slice(), lives: G.lives, mistakes: G.mistakes, aids: G.aids, pts: G.pts };
    save();
  }
  // test: Probespiel aus der Vorschau oder per Befehl. Zählt nicht, kostet nichts, bringt nichts.
  function startGame(test) {
    if (!consented()) { guardConsent(); return; }
    var level = typeof test === 'number' ? test : S.level, sp = E.spec(level);
    test = typeof test === 'number';
    show('s-game');
    closeModals();
    $('#s-game').classList.remove('timed');
    G = { level: level, test: test, account: S.id, sp: sp, n: 0, won: false, loading: true, hint: null, zoom: false, undo: [], combo: 0, lastPlace: 0 };
    $('#g-level').textContent = level;
    $('#g-points').textContent = '0';
    var tier = $('#g-tier');
    tier.className = 'tier t-' + sp.tier + (test ? ' test' : '');
    tier.textContent = (test ? 'Probe · ' : '') + (sp.boss ? 'Boss · ' : '') + sp.tierName + ' · IQ ' + sp.iq;
    hideHint();
    resetZoom(); $('#b-zoom').hidden = sp.n < ZOOM_FROM;
    boardEl.innerHTML = ''; $('#g-heads').innerHTML = ''; $('#g-heads').removeAttribute('data-html'); $('#g-lives').innerHTML = ''; $('#g-lives').removeAttribute('data-l');
    boardEl.style.setProperty('--n', sp.n);
    boardEl.style.height = wrapEl.clientWidth - 16 + 'px';
    $('#g-loading').hidden = false;
    $('#g-loading-text').textContent = sp.n >= 18 ? 'Großes Feld wird gebaut … das kann ein paar Sekunden dauern' : 'Level wird gebaut …';
    getLevel(level, test).then(function (data) {
      if (G.level !== level || G.test !== test || (!test && S.level !== level)) return;
      var n = data.n, N2 = n * n, i;
      G.n = n; G.reg = data.reg; G.sol = data.sol; G.colors = colorsFor(level, n);
      G.givens = (data.givens || []).map(function (g) { return g * n + data.sol[g]; });
      G.manual = new Uint8Array(N2); G.wrong = new Uint8Array(N2); G.queenAt = new Uint8Array(N2); G.auto = new Uint8Array(N2);
      G.maxLives = test ? RULES.lives : E.spec(level).lives;
      G.queens = []; G.lives = G.maxLives; G.mistakes = 0; G.aids = false; G.pts = 0; G.shown = new Array(N2).fill('');
      var cur = S.cur;
      if (!test && cur && cur.v === E.VERSION && cur.level === level && typeof cur.m === 'string' && cur.m.length === N2) {
        for (i = 0; i < N2; i++) { var ch = cur.m.charAt(i); if (ch === '1') G.manual[i] = 1; else if (ch === '2') G.wrong[i] = 1; else if (ch === '3') G.wrong[i] = 2; }
        (cur.q || []).forEach(function (q) { if (data.sol[(q / n) | 0] === q % n && !G.queenAt[q]) { G.queenAt[q] = 1; G.queens.push(q); } });
        G.lives = Math.max(0, Math.min(G.maxLives, cur.lives | 0)); G.mistakes = cur.mistakes | 0; G.aids = !!cur.aids; G.pts = cur.pts | 0;
      }
      var resumed = !test && cur && cur.v === E.VERSION && cur.level === level;
      if (resumed) G.givens.forEach(function (q) { if (!G.queenAt[q]) { G.queenAt[q] = 1; G.queens.push(q); } });
      buildBoard();
      if (resumed) G.givens.forEach(function (q) { markGiven(q); });
      G.loading = false;
      if (!resumed) intro(level);
      $('#g-loading').hidden = true;
      boardEl.style.height = '';
      recompute(); renderGame(); fitScreens();
      if (G.lives <= 0) showFail();                          // mitten in der Entscheidung geschlossen: die Frage kommt wieder
      else if (!resumed && G.maxLives < RULES.lives) setTimeout(function () { toast(G.maxLives === 1 ? 'Knappes Level: nur 1 Leben!' : 'Knappes Level: nur 2 Leben!'); }, 500);
      if (!test) getLevel(level + 1);   // nächstes Level schon im Hintergrund bauen
    });
  }
  // Vorgegebener Panda: 2,5 Sekunden mit weißem Rahmen, dann sanft ausblenden
  function markGiven(q) {
    var el = G.cells[q]; if (!el) return;
    el.classList.add('given', 'ring');
    setTimeout(function () { el.classList.remove('ring'); }, 2500);
  }
  // Levelstart: erst die Siegesserie zeigen (wenn es eine gibt), dann ploppen die vorgegebenen Pandas auf
  function intro(level) {
    var game = G, streak = G.test ? 0 : (S.streak || 0), wait = 220;
    G.loading = true;
    if (streak >= 2) {
      var box = $('#g-streak');
      $('#gs-num').textContent = streak;
      $('#gs-bonus').textContent = 'Nächster Sieg: +' + E.streakBonus(streak + 1) + ' Coins Bonus';
      box.hidden = false; box.classList.remove('out'); void box.offsetWidth; box.classList.add('in');
      beep(523, 0.1, 'sine', 0.06); beep(784, 0.16, 'sine', 0.06, 0.1);
      setTimeout(function () { box.classList.add('out'); }, 1500);
      setTimeout(function () { box.hidden = true; box.classList.remove('in', 'out'); }, 1900);
      wait = 1950;
    }
    setTimeout(function () {
      if (G !== game) return;
      G.loading = false;
      if (!G.givens.length) return;
      G.givens.forEach(function (q, k) {
        setTimeout(function () {
          if (G !== game) return;
          if (!G.queenAt[q]) { G.queenAt[q] = 1; G.queens.push(q); }
          recompute(); renderGame();
          markGiven(q); sparkle(G.cells[q]); sounds.place(); vibe(25);
          persistCur();
        }, k * 380);
      });
      setTimeout(function () { if (G === game) toast(G.givens.length === 1 ? 'Ein Panda ist schon vorgegeben. Er verrät dir etwas!' : G.givens.length + ' Pandas sind schon vorgegeben.'); }, 300);
    }, wait);
  }
  function buildBoard() {
    var n = G.n, reg = G.reg, html = '';
    var gap = n <= 8 ? 4 : n <= 12 ? 3 : 2, rad = n <= 8 ? 8 : n <= 12 ? 6 : 4;
    boardEl.style.setProperty('--n', n); boardEl.style.setProperty('--gap', gap + 'px'); boardEl.style.setProperty('--rad', rad + 'px');
    for (var i = 0; i < n * n; i++) {
      var r = (i / n) | 0, c = i % n, R = reg[i], col = G.colors[R], st = 'background:' + col + ';';
      html += '<button class="cell' + (DARK[col] ? ' darkc' : '') + '" data-i="' + i + '" style="' + st + '" aria-label="Zeile ' + (r + 1) + ', Spalte ' + (c + 1) + '"></button>';
    }
    boardEl.innerHTML = html;
    G.cells = Array.prototype.slice.call(boardEl.children);
    // kleine Felder: Pixel-Gesichter weich verkleinern statt hart
    boardEl.classList.toggle('dense', (wrapEl.clientWidth - 16) / n * (window.devicePixelRatio || 1) < 52);
  }
  function recompute() {
    var n = G.n, auto = G.auto, reg = G.reg;
    auto.fill(0);
    G.regDone = new Uint8Array(n);
    G.queens.forEach(function (q) {
      var r = (q / n) | 0, c = q % n, R = reg[q], i;
      G.regDone[R] = 1;
      for (i = 0; i < n; i++) { auto[r * n + i] = 1; auto[i * n + c] = 1; }
      for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) {
        var rr = r + dr, cc = c + dc;
        if (rr >= 0 && cc >= 0 && rr < n && cc < n) auto[rr * n + cc] = 1;
      }
      for (i = 0; i < n * n; i++) if (reg[i] === R) auto[i] = 1;
    });
  }
  // Der Panda im Feld als eigenes Bild, damit jeder für sich blinzelt und umherschaut
  function pandaSvg(i) {
    var e = ((i * 53) % 75) / 10;
    return '<svg class="pd" style="--e:-' + e + 's"><use class="f0" href="#i-panda"/><use class="f1" href="#i-pd-l"/>' +
      '<use class="f2" href="#i-pd-r"/><use class="f3" href="#i-pd-b"/></svg>';
  }
  // Gesicht eines gesetzten Pandas wechseln (erschrocken, traurig, normal)
  function setFace(i, face) {
    var c = G.cells[i];
    if (!c || !G.queenAt[i]) return;
    c.innerHTML = face === 'i-panda' ? pandaSvg(i) : icon(face);
  }
  function stateOf(i) { return G.queenAt[i] ? 'q' : G.wrong[i] ? 'w' : G.manual[i] ? 'm' : ''; }
  function renderGame() {
    var n = G.n, i;
    for (i = 0; i < n * n; i++) {
      var st = stateOf(i), kind = st === 'q' ? 'q' : st === 'w' ? (G.wrong[i] === 2 ? 'bad2' : 'bad') : st === 'm' ? 'x' : '';
      if (G.shown[i] !== kind) {
        var prev = G.shown[i];
        G.shown[i] = kind;
        var el = G.cells[i];
        el.classList.toggle('q', kind === 'q'); el.classList.toggle('x', kind === 'x'); el.classList.toggle('bad', kind === 'bad'); el.classList.toggle('bad2', kind === 'bad2');
        if (prev === 'x' && kind === '') fadeOutX(el, i);
        else el.innerHTML = kind === 'q' ? pandaSvg(i) : kind ? icon('i-x') : '';
        if (kind === 'q') el.style.setProperty('--d', (0.4 + ((i * 37) % 23) / 10).toFixed(1) + 's');
      }
    }
    var heads = $('#g-heads'), html = '', room = wrapEl.clientWidth - 68;
    var hs = Math.floor((room - (n - 1) * 3) / n);
    if (hs < 18) hs = Math.max(14, Math.floor((room - (Math.ceil(n / 2) - 1) * 3) / Math.ceil(n / 2)));   // zweizeilig
    hs = Math.min(32, hs);
    heads.style.setProperty('--hs', hs + 'px');
    for (i = 0; i < n; i++) {
      html += G.regDone[i]
        ? '<svg class="done" viewBox="0 0 48 48" style="--d:' + ((i * 0.53) % 3).toFixed(2) + 's"><use href="#i-panda" width="48" height="48"/>' +
          '<circle cx="40" cy="40" r="7.5" fill="' + G.colors[i] + '" stroke="#fff" stroke-width="3"/></svg>'
        : '<svg style="fill:' + G.colors[i] + '"><use href="#i-head"/></svg>';
    }
    if (heads.getAttribute('data-html') !== html) { heads.innerHTML = html; heads.setAttribute('data-html', html); }
    heads.setAttribute('aria-label', G.queens.length + ' von ' + n + ' Farben fertig');
    var lives = '';
    var lostNow = G.shownLives != null && G.lives < G.shownLives ? G.lives : -1;
    G.shownLives = G.lives;
    for (i = 0; i < Math.max(G.maxLives, G.lives); i++) lives += '<svg' + (i === lostNow ? ' class="lost"' : '') + '><use href="#' + (i < G.lives ? 'i-bamboo' : 'i-bamboo-off') + '"/></svg>';
    if ($('#g-lives').getAttribute('data-l') !== lives) { $('#g-lives').innerHTML = lives; $('#g-lives').setAttribute('data-l', lives); }
    $('#g-lives').setAttribute('aria-label', G.lives + ' Leben übrig');
    var ptsEl = $('#g-points'), ptsTxt = fmt(G.pts);
    if (ptsEl.textContent !== ptsTxt) {
      var grew = G.pts > (G.shownPts || 0);
      ptsEl.textContent = ptsTxt; G.shownPts = G.pts;
      if (grew) { ptsEl.classList.remove('bump'); void ptsEl.offsetWidth; ptsEl.classList.add('bump'); }
    }
    checkClears();
  }
  // Eine Farbe, Reihe oder Spalte ist „geklärt“, wenn jedes Feld darin ein X oder einen Panda hat.
  // Dann läuft ein kurzes Aufleuchten vom zuletzt gesetzten Feld aus durch alle ihre Felder.
  function wave(cells, from, step, cls) {
    var n = G.n, fr = (from / n) | 0, fc = from % n, far = 0;
    cells.forEach(function (k) {
      var el = G.cells[k], dist = Math.abs(((k / n) | 0) - fr) + Math.abs(k % n - fc);
      if (!el) return;
      far = Math.max(far, dist);
      el.classList.remove('bling', 'bling-win'); void el.offsetWidth;
      el.style.setProperty('--bd', dist * step + 'ms'); el.classList.add(cls || 'bling');
    });
    var game = G, total = far * step + 520;
    setTimeout(function () { if (G === game) cells.forEach(function (k) { if (G.cells[k]) G.cells[k].classList.remove('bling', 'bling-win'); }); }, total);
    return total;
  }
  function checkClears() {
    var n = G.n, i, k, full = {}, first = !G.full;
    if (!n || !G.cells) return;
    var cnt = { r: new Uint8Array(n), c: new Uint8Array(n), f: new Uint8Array(n) }, size = new Uint8Array(n);
    for (k = 0; k < n * n; k++) { size[G.reg[k]]++; if (G.queenAt[k] || G.manual[k]) { cnt.r[(k / n) | 0]++; cnt.c[k % n]++; cnt.f[G.reg[k]]++; } }
    for (i = 0; i < n; i++) { if (cnt.r[i] === n) full['r' + i] = 1; if (cnt.c[i] === n) full['c' + i] = 1; if (cnt.f[i] === size[i]) full['f' + i] = 1; }
    var fresh = Object.keys(full).filter(function (key) { return !first && !G.full[key]; });
    G.full = full;
    if (!fresh.length || G.won || G.lastTouch == null) return;   // beim Laden und beim Schluss-Auffüllen keine Einzel-Wellen
    var set = {}, kinds = {};
    fresh.forEach(function (key) {
      var t = key.charAt(0), v = +key.slice(1); kinds[t] = 1;
      for (k = 0; k < n * n; k++) if (t === 'r' ? ((k / n) | 0) === v : t === 'c' ? k % n === v : G.reg[k] === v) set[k] = 1;
    });
    var cells = Object.keys(set).map(Number);
    if (cells.length < 2) return;                           // eine Farbe aus einem einzigen Feld braucht kein Aufleuchten
    wave(cells, G.lastTouch, 34);
    sounds.clear(); vibe(18);
    // kleines Schild am Ursprung: sagt, was fertig ist
    var el = G.cells[G.lastTouch], r = el.getBoundingClientRect(), tag = document.createElement('div');
    tag.className = 'clear-tag'; tag.textContent = fresh.length > 1 ? 'Doppelt fertig!' : kinds.f ? 'Farbe fertig!' : kinds.r ? 'Reihe fertig!' : 'Spalte fertig!';
    tag.style.left = Math.max(60, Math.min(window.innerWidth - 60, r.left + r.width / 2)) + 'px'; tag.style.top = r.top + 'px';
    document.body.appendChild(tag); setTimeout(function () { tag.remove(); }, 1000);
  }
  // Welcher gesetzte Panda sperrt dieses Feld? Berühren zuerst, dann Zeile, Spalte, Farbe; bei Gleichstand der nächste.
  function conflictFor(i) {
    var n = G.n, r = (i / n) | 0, c = i % n, best = null;
    G.queens.forEach(function (q) {
      var qr = (q / n) | 0, qc = q % n, dr = Math.abs(qr - r), dc = Math.abs(qc - c), why = -1;
      if (dr <= 1 && dc <= 1) why = 0;
      else if (qr === r) why = 1;
      else if (qc === c) why = 2;
      else if (G.reg[q] === G.reg[i]) why = 3;
      if (why < 0) return;
      var dist = dr * dr + dc * dc;
      if (!best || why < best.why || (why === best.why && dist < best.dist)) best = { q: q, why: why, dist: dist };
    });
    return best;
  }
  // Wie im Original: Panda kurz setzen, beide erschrecken, betroffene Felder leuchten,
  // Strich mit rotem X, passende Regel wird rot. Danach orangenes X und ein Leben weniger.
  var RULE_CARD = [2, 1, 1, 0];
  function showConflict(i, cf) {
    if (G.busy) return;
    G.busy = true; G.combo = 0;
    var game = G;
    var n = G.n, a = G.cells[i], b = G.cells[cf.q], r = (i / n) | 0, c = i % n, qr = (cf.q / n) | 0, qc = cf.q % n;
    // betroffene Felder
    var zone = [];
    if (cf.why === 0) {                                   // die Felder rund um den Panda, der im Weg steht
      for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) {
        var rr = qr + dr, cc = qc + dc;
        if (rr >= 0 && cc >= 0 && rr < n && cc < n) zone.push(rr * n + cc);
      }
    } else if (cf.why === 1) { for (var k = Math.min(c, qc); k <= Math.max(c, qc); k++) zone.push(r * n + k); }
    else if (cf.why === 2) { for (k = Math.min(r, qr); k <= Math.max(r, qr); k++) zone.push(k * n + c); }
    else { for (k = 0; k < n * n; k++) if (G.reg[k] === G.reg[cf.q]) zone.push(k); }
    zone.forEach(function (z) { G.cells[z].classList.add('zone'); });
    // Panda kurz setzen, beide erschrecken
    var ghost = document.createElement('span');
    ghost.className = 'ghost panda shock';
    ghost.innerHTML = icon('i-shock');
    a.appendChild(ghost);
    sadPandas(cf.q);
    setFace(cf.q, 'i-shock');
    // Strich mit rotem X in der Mitte
    var x1 = a.offsetLeft + a.offsetWidth / 2, y1 = a.offsetTop + a.offsetHeight / 2;
    var x2 = b.offsetLeft + b.offsetWidth / 2, y2 = b.offsetTop + b.offsetHeight / 2;
    var len = Math.ceil(Math.sqrt((x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1))) + 2;
    var mx = (x1 + x2) / 2, my = (y1 + y2) / 2, xs = a.offsetWidth * 0.44;
    var ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'conflict');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = '<line class="glow" x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '"/>' +
      '<line class="over" x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" style="--len:' + len + '"/>' +
      '<use class="mark" href="#i-x" x="' + (mx - xs / 2) + '" y="' + (my - xs / 2) + '" width="' + xs + '" height="' + xs + '"/>';
    boardEl.appendChild(svg);
    // Regel oben rot markieren
    var card = $$('#g-rules > div')[RULE_CARD[cf.why]];
    card.classList.remove('alert'); void card.offsetWidth; card.classList.add('alert');
    sounds.bad(); vibe([70, 60, 110]);
    // Leben sofort abziehen, damit man es sieht
    G.lives--; G.mistakes++;
    renderGame();
    setTimeout(function () {
      svg.remove(); ghost.remove();
      if (G === game) setFace(cf.q, 'i-panda');
      zone.forEach(function (z) { G.cells[z].classList.remove('zone'); });
      card.classList.remove('alert');
      if (G !== game) return;
      G.manual[i] = 0; G.wrong[i] = 2;
      G.busy = false;
      renderGame();
      afterMistake();
    }, 1500);
  }
  // Weggenommenes X verblasst kurz, statt sofort zu verschwinden.
  function fadeOutX(el, i) {
    el.innerHTML = '<svg class="out"><use href="#i-x"/></svg>';
    setTimeout(function () { if (G.cells && G.cells[i] === el && G.shown[i] === '') el.innerHTML = ''; }, 260);
  }
  // Ein bisschen Konfetti rund um den richtigen Panda.
  var SPARK_COLORS = ['#F7C948', '#E07A9B', '#4FB3A9', '#8C6FE6', '#F0A04B', '#6BA4E0', '#7CC37A'];
  function sparkle(el) {
    var r = el.getBoundingClientRect(), size = Math.max(r.width, 18), box = document.createElement('div'), html = '';
    box.className = 'burst';
    box.style.left = r.left + r.width / 2 + 'px'; box.style.top = r.top + r.height / 2 + 'px';
    var count = 10, offset = Math.random() * Math.PI * 2;
    for (var k = 0; k < count; k++) {
      var a = offset + (k / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      var dist = size * (0.62 + Math.random() * 0.38);
      var dx = Math.cos(a) * dist, dy = Math.sin(a) * dist + size * 0.12;
      html += '<i style="background:' + SPARK_COLORS[k % SPARK_COLORS.length] + ';--dx:' + dx.toFixed(1) + 'px;--dy:' + dy.toFixed(1) +
        'px;--r:' + Math.round((Math.random() - 0.5) * 540) + 'deg;animation-delay:' + Math.round(Math.random() * 60) + 'ms"></i>';
    }
    box.innerHTML = html;
    document.body.appendChild(box);
    setTimeout(function () { box.remove(); }, 900);
  }
  // Tipp schließen. Ein bezahlter Tipp bleibt gemerkt und lässt sich gratis wieder öffnen.
  function hideHint() {
    $('#s-game').classList.remove('hinting');
    $('#hint-dim').hidden = true; $('#hint-card').hidden = true; $('#hint-apply').hidden = true;
    if (G.cells) G.cells.forEach(function (c) { c.classList.remove('lit'); var g = c.querySelector('.ghost'); if (g) g.remove(); });
  }
  function clearHint() {
    if (!G.hint) return;
    G.hint = null;
    hideHint();
  }
  function showHint(h) {
    hideHint();
    var lit = {}, add = function (c) { lit[c] = 1; };
    h.focus.forEach(add); h.elim.forEach(add); h.unfix.forEach(add);
    if (h.place >= 0) add(h.place);
    Object.keys(lit).forEach(function (c) { G.cells[c].classList.add('lit'); });
    var fk = Object.keys(lit).map(Number);
    if (G.zoom && fk.length) zoomTo(fk[Math.floor(fk.length / 2)]);
    function ghost(c, kind) {
      var g = document.createElement('span');
      g.className = 'ghost' + (kind === 'panda' ? ' panda' : '');
      g.innerHTML = icon(kind === 'panda' ? 'i-panda' : 'i-x');
      G.cells[c].appendChild(g);
    }
    h.elim.forEach(function (c) { if (!stateOf(c)) ghost(c, 'x'); });
    if (h.place >= 0) ghost(h.place, 'panda');
    $('#hint-text').textContent = h.text;
    $('#s-game').classList.add('hinting');
    $('#hint-dim').hidden = false; $('#hint-apply').hidden = false;
    var card = $('#hint-card');
    card.hidden = false;
    var top = wrapEl.getBoundingClientRect().top - card.offsetHeight - 12;
    card.style.top = Math.max(12, top) + 'px';
  }
  function setManual(i, v, batch) {
    if (G.manual[i] === v) return;
    if (batch) { batch.cells.push(i); batch.was.push(G.manual[i]); }
    G.manual[i] = v; if (v) G.lastTouch = i;
  }
  function placeQueen(i, byPlayer) {
    G.manual[i] = 0; G.wrong[i] = 0; G.queenAt[i] = 1; G.queens.push(i); G.lastTouch = i;
    if (byPlayer) {
      var now = Date.now();
      G.combo = now - G.lastPlace < 6000 ? G.combo + 1 : 1; G.lastPlace = now;
      G.pts += 100 * G.combo;
      if (G.combo === 2) toast('Gut!', true); else if (G.combo === 3) toast('Stark!', true); else if (G.combo >= 4) toast('Wahnsinn!', true);
    }
    sounds.place(); vibe(35);
    recompute(); renderGame(); persistCur();
    var cellEl = G.cells[i];
    cellEl.classList.remove('glow'); void cellEl.offsetWidth; cellEl.classList.add('glow');
    setTimeout(function () { cellEl.classList.remove('glow'); }, 600);
    sparkle(cellEl);
    if (G.queens.length === G.n) { G.won = true; if (G.timed) timedSolved(); else fillRestX(); }
  }
  // Alle Pandas schauen kurz traurig (der im Weg stehende bleibt erschrocken).
  var sadTimer = 0;
  function sadPandas(except) {
    var faces = function (face) {
      G.queens.forEach(function (q) {
        if (q === except) return;
        setFace(q, face);
        if (G.cells[q]) G.cells[q].classList.toggle('sad', face === 'i-sad');
      });
      $$('#g-heads svg.done use').forEach(function (u) { u.setAttribute('href', '#' + face); u.parentNode.classList.toggle('sad', face === 'i-sad'); });
    };
    clearTimeout(sadTimer);
    faces('i-sad');
    var game = G;
    sadTimer = setTimeout(function () { if (G === game) faces('i-panda'); }, 1700);
  }
  function mistake(i) {
    G.manual[i] = 0; G.wrong[i] = 1; G.lives--; G.mistakes++; G.combo = 0;
    sounds.bad(); vibe([70, 60, 110]);
    renderGame();
    sadPandas(-1);
    var el = G.cells[i];
    el.classList.remove('wrong'); void el.offsetWidth; el.classList.add('wrong');
    afterMistake();
  }
  function afterMistake() {
    if (G.timed) { timedMistake(); return; }
    if (G.lives <= 0) {
      // Keine Leben mehr: der Spieler entscheidet selbst – Extra-Leben einsetzen, eins kaufen, neu anfangen oder überspringen
      persistCur();
      setTimeout(showFail, 450);
      return;
    } else toast('Falsch! Noch ' + G.lives + (G.lives === 1 ? ' Leben' : ' Leben'));
    persistCur();
  }
  function tryPanda(i) {
    if (G.sol[(i / G.n) | 0] === i % G.n) placeQueen(i, true); else mistake(i);
  }
  function showFail() {
    var have = G.test ? 0 : S.extra | 0, price = RULES.prices.life, n = G.maxLives;
    $('#fail-text').textContent = G.test ? 'Das Feld wird geleert und du bekommst wieder ' + n + ' Leben.'
      : 'Rette dich mit einem Extra-Leben und spiel genau hier weiter. Oder fang das Level neu an: Dann wird das Feld geleert und du hast wieder ' + n + ' Leben.';
    $('#b-fail-use').hidden = !have; $('#b-fail-use').textContent = 'Extra-Leben einsetzen (du hast ' + have + ')';
    $('#b-fail-buy').hidden = G.test || have > 0; $('#b-fail-buy').disabled = S.coins < price;
    $('#b-fail-buy').innerHTML = S.coins < price ? 'Extra-Leben: es fehlen ' + fmt(price - S.coins) + ' Coins' : 'Extra-Leben kaufen ' + icon('i-coin') + fmt(price);
    $('#b-retry').className = have || (!G.test && S.coins >= price) ? 'btn ghost' : 'btn primary big';
    openModal('m-fail');
  }
  // Rettung: ein Extra-Leben (vorhanden oder gerade gekauft) bringt genau ein Leben zurück, das Feld bleibt wie es ist
  function rescue(buyFirst) {
    if (G.test || G.lives > 0) return;
    if (buyFirst) { if (S.coins < RULES.prices.life) return; buy('life'); }
    if (S.extra < 1) return;
    S.extra--; G.lives = 1; enqueue({ t: 'use', item: 'life' });
    closeModals(); toast('Gerettet! Du hast wieder 1 Leben.'); sounds.clear();
    renderGame(); renderAll(); persistCur();
  }
  // Erst wenn er aufgibt (neu anfangen oder überspringen), zählt es als verlorenes Level
  function countFail() {
    if (G.test || G.failed) return;
    G.failed = true; S.fails = (S.fails || 0) + 1; S.mistakesTotal = (S.mistakesTotal || 0) + G.maxLives; E.breakStreak(S); enqueue({ t: 'fail', level: G.level });
  }
  function retry() {
    if (G.lives <= 0) countFail();
    G.failed = false;
    G.manual.fill(0); G.wrong.fill(0); G.queenAt.fill(0); G.queens = []; G.lives = G.maxLives; G.pts = 0; G.undo = []; G.combo = 0;
    (G.givens || []).forEach(function (q) { G.queenAt[q] = 1; G.queens.push(q); });
    clearHint(); recompute(); renderGame(); persistCur(); closeModals();
  }
  // Letzter Panda gesetzt: alle noch leeren Felder bekommen nacheinander ein X (von der Mitte nach außen), dann kommt „Geschafft“
  function fillRestX() {
    var n = G.n, game = G, last = G.queens[G.queens.length - 1], lr = (last / n) | 0, lc = last % n, todo = [];
    for (var k = 0; k < n * n; k++) if (!G.queenAt[k] && !G.manual[k] && !G.wrong[k]) todo.push(k);
    todo.sort(function (a, b) { return (Math.abs(((a / n) | 0) - lr) + Math.abs(a % n - lc)) - (Math.abs(((b / n) | 0) - lr) + Math.abs(b % n - lc)); });
    var steps = Math.min(12, todo.length), per = steps ? Math.ceil(todo.length / steps) : 0, step = 0;
    function next() {
      if (G !== game) return;
      if (step >= steps) {
        setTimeout(function () {
          if (G !== game) return;
          var all = []; for (var a = 0; a < n * n; a++) all.push(a);
          var took = wave(all, (n - 1) * n, 30, 'bling-win'); sounds.sweep();
          setTimeout(function () { if (G === game) win(); }, took - 120);
        }, 200);
        return;
      }
      todo.slice(step * per, (step + 1) * per).forEach(function (k) { G.manual[k] = 1; });
      step++; renderGame();
      if (step % 2) sounds.x();
      setTimeout(next, 45);
    }
    setTimeout(next, 260);
  }
  function win() {
    var sp = G.sp;
    if (G.test) {
      sounds.win(); vibe([30, 40, 30, 40, 80]); confetti();
      toast('Probe-Level ' + G.level + ' geschafft! Es zählt nicht für deinen Fortschritt.');
      setTimeout(function () { if (G.test && G.won) { goHome(); openPreview(); } }, 1900);
      return;
    }
    S.solved++;
    var at = Date.now(), rw = E.progress(S, G.level, G.mistakes, G.aids, at);
    S.points += G.pts;
    if (sp.iq > S.bestIQ) S.bestIQ = sp.iq;
    S.queue.push({ t: 'complete', level: G.level, sol: G.sol, fp: E.fingerprint(G.n, G.reg, (G.givens || []).map(function (q) { return (q / G.n) | 0; })), v: E.VERSION, mistakes: G.mistakes, aids: G.aids, pts: G.pts, at: at });
    S.level = G.level + 1; S.cur = null;
    save(); syncSoon();
    var next = E.spec(S.level);
    $('#w-level').textContent = 'Level ' + fmt(G.level);
    $('#w-tier').textContent = (sp.boss ? 'Boss · ' : '') + sp.tierName; $('#w-tier').className = 'win-tier t-' + sp.tier;
    $('#w-iq').textContent = 'IQ ' + sp.iq;
    var stars = G.mistakes === 0 ? 3 : G.mistakes <= 2 ? 2 : 1, sh = '';
    for (var i = 0; i < stars; i++) sh += icon('i-star');
    $('#w-stars').innerHTML = sh;
    var lines = '<div><span>Lohn für „' + sp.tierName + '“' + (sp.boss ? ' (Boss ×2)' : '') + '</span><b>+' + rw.base + '</b></div>';
    if (rw.clean) lines += '<div><span>Keine Fehler</span><b>+' + rw.clean + '</b></div>';
    if (rw.noAid) lines += '<div><span>Ohne Joker und Tipp</span><b>+' + rw.noAid + '</b></div>';
    if (rw.penalty) lines += '<div><span>Verlorene Leben</span><b>−' + rw.penalty + '</b></div>';
    if (rw.streak) lines += '<div><span>Serie: ' + S.streak + ' Level in Folge</span><b>+' + rw.streak + '</b></div>';
    if (rw.boost) lines += '<div class="boost-line"><span>Bambus-Boost ×2</span><b>+' + rw.boost + '</b></div>';
    lines += '<div class="total"><span>Coins</span><b>+' + rw.total + '</b></div>';
    $('#w-sums').innerHTML = lines;
    $('#b-next').textContent = 'Level ' + fmt(next.level);
    // dein eigener Panda feiert mit, dazu ein Lob je nach Durchlauf
    var praise = G.mistakes === 0 && !G.aids ? ['Makellos!', 'Kein Fehler, kein Joker, kein Tipp.'] : G.mistakes === 0 ? ['Fehlerfrei!', 'Kein einziges Leben verloren.']
      : G.mistakes <= 2 ? ['Geschafft!', 'Sauber gelöst.'] : ['Knapp geschafft!', 'Das war eng, aber es zählt.'];
    $('#w-title').textContent = praise[0]; $('#w-praise').textContent = praise[1];
    $('#w-panda').src = pandaUrl(S.look, 'body');
    sounds.win(); vibe([30, 40, 30, 40, 80]); confetti();
    renderAll();
    openModal('m-win');

  }
  // Joker, Tipp, Skip: erst aus dem Vorrat, sonst direkt mit Coins kaufen.
  var INV = { joker: 'jokers', hint: 'hints', skip: 'skips' };
  function takeItem(item) {
    if (G.test) return true;
    var key = INV[item], price = RULES.prices[item];
    if ((S[key] || 0) > 0) { S[key]--; enqueue({ t: 'use', item: item }); return true; }
    if (S.coins < price) { toast('Dafür fehlen dir ' + fmt(price - S.coins) + ' Coins.'); return false; }
    S.coins -= price; S.spent = (S.spent || 0) + price; sounds.buy();
    enqueue({ t: 'buy', item: item }); enqueue({ t: 'use', item: item });
    return true;
  }
  function useJoker() {
    if (G.loading || G.won) return;
    var open = [];
    for (var r = 0; r < G.n; r++) if (!G.queenAt[r * G.n + G.sol[r]]) open.push(r * G.n + G.sol[r]);
    if (!open.length || !takeItem('joker')) return;
    if (!G.test) S.jokersUsed = (S.jokersUsed || 0) + 1;
    G.aids = true;
    clearHint();
    placeQueen(open[Math.floor(Math.random() * open.length)], false);
    renderAll();
  }
  // Gratis: Felder rund um einen gesetzten Panda, auf denen noch das X fehlt.
  var REASON_WORDS = ['seine Zeile', 'seine Spalte', 'seine Farbe', 'alle Felder direkt um ihn herum'];
  function missingAround() {
    var n = G.n;
    for (var k = 0; k < G.queens.length; k++) {
      var q = G.queens[k], qr = (q / n) | 0, qc = q % n, cells = [], why = [0, 0, 0, 0];
      for (var i = 0; i < n * n; i++) {
        if (stateOf(i)) continue;
        var r = (i / n) | 0, c = i % n, hit = false;
        if (r === qr) { why[0] = 1; hit = true; }
        if (c === qc) { why[1] = 1; hit = true; }
        if (G.reg[i] === G.reg[q]) { why[2] = 1; hit = true; }
        if (Math.abs(r - qr) <= 1 && Math.abs(c - qc) <= 1) { why[3] = 1; hit = true; }
        if (hit) cells.push(i);
      }
      if (cells.length) {
        var words = REASON_WORDS.filter(function (w, j) { return why[j]; });
        var list = words.length > 1 ? words.slice(0, -1).join(', ') + ' und ' + words[words.length - 1] : words[0];
        return { kind: 'around', place: -1, elim: cells, unfix: [], focus: [q], free: true,
          text: 'Dieser Panda sperrt ' + list + '. Markiere die leeren Felder mit einem X.' };
      }
    }
    return null;
  }
  function useHint() {
    if (G.loading || G.won) return;
    if (G.hint) { showHint(G.hint); return; }
    var h = missingAround();
    if (!h) {
      var blocked = new Uint8Array(G.n * G.n);
      for (var i = 0; i < blocked.length; i++) blocked[i] = G.manual[i] || G.wrong[i] ? 1 : 0;
      h = E.hint(G.n, G.reg, G.sol, blocked, G.queens);
      if (!h || !takeItem('hint')) return;
      if (!G.test) S.hintsUsed = (S.hintsUsed || 0) + 1;
      G.aids = true;
      persistCur(); renderAll();
    }
    G.hint = h;
    showHint(h);
  }
  function applyHint() {
    var h = G.hint;
    if (!h) return;
    clearHint();
    if (h.place >= 0) { placeQueen(h.place, false); return; }
    h.elim.forEach(function (c) { if (!stateOf(c)) G.manual[c] = 1; });
    h.unfix.forEach(function (c) { G.manual[c] = 0; });
    sounds.x(); renderGame(); persistCur();
  }
  // Skip wie Joker und Tipp: erst aus dem Vorrat, sonst nur mit genug Coins. Kein Minus.
  function askSkip() {
    if (G.loading || G.won) return false;
    if (G.test) { closeModals(); startGame(G.level + 1); return true; }
    var price = RULES.prices.skip;
    if (S.skips > 0) {
      $('#skip-text').textContent = (S.skips === 1 ? 'Du setzt deinen letzten Skip ein.' : 'Du setzt einen deiner ' + S.skips + ' Skips ein.') + ' Für dieses Level gibt es keine Coins.';
    } else if (S.coins >= price) {
      $('#skip-text').textContent = 'Du hast keinen Skip mehr. Er kostet ' + fmt(price) + ' Coins, danach hast du ' + fmt(S.coins - price) + '. Für dieses Level gibt es keine Coins.';
    } else {
      toast('Dafür fehlen dir ' + fmt(price - S.coins) + ' Coins.');
      return false;
    }
    openModal('m-skip');
    return true;
  }
  function doSkip() {
    if (G.lives <= 0) countFail();
    var price = RULES.prices.skip;
    if (S.skips > 0) S.skips--;
    else if (S.coins >= price) { S.coins -= price; S.spent = (S.spent || 0) + price; sounds.buy(); }
    else { closeModals(); toast('Dafür fehlen dir ' + fmt(price - S.coins) + ' Coins.'); return; }
    S.skipped = (S.skipped || 0) + 1;
    E.breakStreak(S);
    S.queue.push({ t: 'skip', level: G.level });
    S.level = G.level + 1; S.cur = null;
    save(); syncSoon(); renderAll();
    startGame();
  }

  // ---------- Tippen und Wischen auf dem Feld ----------
  var drag = null, pendingTap = null, DOUBLE_MS = 260;
  // ---------- Zoom: große Felder vergrößern, Ränder bleiben blass sichtbar ----------
  var ZOOM_FROM = 9, Z = { z: 1, pts: {}, pinch: null, told: false, move: false, moveTimer: 0 };
  // Verschieben ist nur kurz frei: direkt nach dem Zoomen oder nach Tippen auf ✥. 1,5 Sekunden ohne Bewegung, dann wieder X wischen.
  function setMove(on) {
    clearTimeout(Z.moveTimer);
    Z.move = !!on && G.zoom;
    $('#b-pan').classList.toggle('on', Z.move); $('#b-pan').setAttribute('aria-pressed', String(Z.move));
    wrapEl.classList.toggle('moving', Z.move);
    if (Z.move) Z.moveTimer = setTimeout(function () { setMove(false); }, 1500);
  }
  function zoomMax() { var w = Math.max(100, wrapEl.clientWidth - 16); return Math.max(1.6, 56 * (G.n || 10) / w); }
  function zoomFade() {
    var on = G.zoom, w = wrapEl, f = function (more) { return on && more ? 0.32 : 1; };
    w.style.setProperty('--fl', f(w.scrollLeft > 2)); w.style.setProperty('--fr', f(w.scrollLeft < w.scrollWidth - w.clientWidth - 2));
    w.style.setProperty('--ft', f(w.scrollTop > 2)); w.style.setProperty('--fb', f(w.scrollTop < w.scrollHeight - w.clientHeight - 2));
  }
  function zoomButtons() {
    $('#b-zoom-out').hidden = !G.zoom; $('#b-pan').hidden = !G.zoom;
    $('#b-zoom').disabled = G.zoom && Z.z >= zoomMax() - 0.01;
    $('#b-zoom').classList.toggle('on', G.zoom);
  }
  function resetZoom() {
    G.zoom = false; Z.z = 1; Z.pinch = null; Z.pts = {}; setMove(false);
    wrapEl.classList.remove('zoomed'); boardEl.style.width = ''; wrapEl.style.height = '';
    wrapEl.scrollLeft = 0; wrapEl.scrollTop = 0; zoomFade(); zoomButtons();
  }
  // fx/fy: Punkt im sichtbaren Ausschnitt, der beim Zoomen an seiner Stelle bleibt
  function setZoom(z, fx, fy) {
    if (!G.n || G.sp.n < ZOOM_FROM) return;
    z = Math.max(1, Math.min(zoomMax(), z));
    if (z < 1.05) { resetZoom(); return; }
    if (!G.zoom) { wrapEl.style.height = wrapEl.offsetHeight + 'px'; wrapEl.classList.add('zoomed'); }
    if (fx == null) { fx = wrapEl.clientWidth / 2; fy = wrapEl.clientHeight / 2; }
    var oldW = boardEl.offsetWidth || 1, oldH = boardEl.offsetHeight || 1;
    var px = (wrapEl.scrollLeft + fx) / oldW, py = (wrapEl.scrollTop + fy) / oldH;
    G.zoom = true; Z.z = z;
    boardEl.style.width = (z * 100) + '%';
    wrapEl.scrollLeft = px * boardEl.offsetWidth - fx; wrapEl.scrollTop = py * boardEl.offsetHeight - fy;
    zoomFade(); zoomButtons();
  }
  function zoomHelp() { if (!Z.told) { Z.told = true; toast('Kurz nach dem Zoomen verschiebst du das Feld. Danach wischst du wieder X. Mit zwei Fingern geht beides immer.'); } }
  // Feld so verschieben, dass ein bestimmtes Feld in der Mitte ist
  function zoomTo(i) {
    if (!G.zoom || !G.cells[i]) return;
    var c = G.cells[i];
    wrapEl.scrollLeft = c.offsetLeft + c.offsetWidth / 2 - wrapEl.clientWidth / 2;
    wrapEl.scrollTop = c.offsetTop + c.offsetHeight / 2 - wrapEl.clientHeight / 2;
    zoomFade();
  }
  window.addEventListener('resize', function () { if (G.zoom) resetZoom(); });
  function cellAt(x, y) {
    // trifft der Finger die schmale Lücke zwischen zwei Feldern, zählt das nächste Feld
    var offs = [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3], [3, 3], [-3, -3], [3, -3], [-3, 3]];
    for (var k = 0; k < offs.length; k++) {
      var el = document.elementFromPoint(x + offs[k][0], y + offs[k][1]);
      if (el && el.closest) el = el.closest('.cell');
      if (el && el.parentNode === boardEl) return Number(el.getAttribute('data-i'));
    }
    return -1;
  }
  // Einzelner Tipp: X an oder aus, erst wenn kein zweiter Tipp folgt.
  // Daumen hoch, wenn ein X gut durchdacht war. Höchstens alle 25 Sekunden und 4-mal pro Level.
  function checkSmart(cells) {
    if (!G.n || G.won) return;
    var now = Date.now();
    if ((G.thumbs || 0) >= 4 || now - (G.thumbAt || 0) < 25000) return;
    var blocked = new Uint8Array(G.n * G.n);
    for (var k = 0; k < blocked.length; k++) blocked[k] = G.manual[k] || G.wrong[k] ? 1 : 0;
    for (var j = 0; j < cells.length; j++) {
      var res = E.smartX(G.n, G.reg, G.sol, blocked, G.queens, cells[j]);
      if (res) { G.thumbs = (G.thumbs || 0) + 1; G.thumbAt = now; thumbUp(cells[j], res); return; }
    }
  }
  function thumbUp(i, res) {
    var c = G.cells[i];
    if (!c) return;
    var tip = document.createElement('div');
    tip.className = 'thumb';
    tip.innerHTML = '<svg><use href="#i-thumb"/></svg><span>Gut erkannt!</span>';
    tip.style.left = (c.offsetLeft + c.offsetWidth / 2) + 'px';
    tip.style.top = c.offsetTop + 'px';
    boardEl.appendChild(tip);
    // kurz zeigen, wen das X geschützt hat
    res.cells.forEach(function (k) { if (G.cells[k]) G.cells[k].classList.add('saved'); });
    beep(784, 0.08, 'sine', 0.06); beep(1175, 0.14, 'sine', 0.05, 0.08); vibe(15);
    setTimeout(function () { res.cells.forEach(function (k) { if (G.cells[k]) G.cells[k].classList.remove('saved'); }); }, 1100);
    setTimeout(function () { tip.remove(); }, 1700);
  }
  function toggleX(i) {
    if (G.won || !G.n || G.wrong[i]) return;
    var st = stateOf(i), b = { cells: [], was: [] };
    if (st === '') { setManual(i, 1, b); sounds.x(); setTimeout(function () { checkSmart([i]); }, 120); }
    else if (st === 'm') setManual(i, 0, b);
    if (b.cells.length) G.undo.push(b);
    renderGame(); persistCur();
  }
  function flushTap() {
    if (!pendingTap) return;
    var t = pendingTap; pendingTap = null;
    clearTimeout(t.timer);
    toggleX(t.i);
  }
  // Zwei Tipps kurz hintereinander auf dasselbe Feld: direkt ein Panda, ohne X dazwischen.
  function onTap(i) {
    if (pendingTap && pendingTap.i === i) {
      clearTimeout(pendingTap.timer); pendingTap = null;
      if (G.queenAt[i]) return;
      var cf = conflictFor(i);
      if (cf) { showConflict(i, cf); return; }
      if (G.wrong[i]) { toast('Hier sitzt kein Panda.'); return; }
      G.manual[i] = 0;
      tryPanda(i);
      return;
    }
    flushTap();
    if (G.queenAt[i]) return;
    pendingTap = { i: i, timer: setTimeout(flushTap, DOUBLE_MS) };
  }
  function pinchInfo() {
    var ids = Object.keys(Z.pts), a = Z.pts[ids[0]], b = Z.pts[ids[1]], r = wrapEl.getBoundingClientRect();
    return { d: Math.max(20, Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y))), x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top };
  }
  boardEl.addEventListener('pointerdown', function (e) {
    if (G.loading || G.won || !G.n || G.busy) return;
    if ($('#s-game').classList.contains('hinting')) { e.preventDefault(); hideHint(); return; }
    Z.pts[e.pointerId] = { x: e.clientX, y: e.clientY };
    try { boardEl.setPointerCapture(e.pointerId); } catch (err) { /* ok */ }
    var count = Object.keys(Z.pts).length;
    if (count >= 2) {                                    // zwei Finger: zoomen statt X setzen
      e.preventDefault();
      if (count > 2 || G.sp.n < ZOOM_FROM) return;
      if (drag && !drag.zoom && drag.moved && drag.batch.cells.length) G.undo.push(drag.batch);
      drag = null;
      if (pendingTap) { clearTimeout(pendingTap.timer); pendingTap = null; }
      var pi = pinchInfo(); Z.pinch = { d: pi.d, z: G.zoom ? Z.z : 1, x: pi.x, y: pi.y };
      zoomHelp(); renderGame(); persistCur();
      return;
    }
    var i = cellAt(e.clientX, e.clientY);
    if (G.zoom && Z.move) { e.preventDefault(); drag = { zoom: true, start: i, x: e.clientX, y: e.clientY, sl: wrapEl.scrollLeft, st: wrapEl.scrollTop, moved: false }; return; }
    if (i < 0) return;
    if (pendingTap && pendingTap.i !== i) flushTap();
    e.preventDefault();
    clearHint();
    var st = stateOf(i);
    drag = { start: i, last: i, moved: false, x0: e.clientX, y0: e.clientY, mode: st === 'm' ? 'erase' : 'mark', batch: { cells: [], was: [] } };
  });
  function swipeOnto(j) {
    var st = stateOf(j);
    if (drag.mode === 'mark' && st === '') { setManual(j, 1, drag.batch); sounds.x(); }
    else if (drag.mode === 'erase' && st === 'm') setManual(j, 0, drag.batch);
  }
  boardEl.addEventListener('pointermove', function (e) {
    if (Z.pts[e.pointerId]) Z.pts[e.pointerId] = { x: e.clientX, y: e.clientY };
    if (Z.pinch) {
      if (Object.keys(Z.pts).length >= 2) {
        var pi = pinchInfo();
        setZoom(Z.pinch.z * pi.d / Z.pinch.d, pi.x, pi.y);
        if (G.zoom) { wrapEl.scrollLeft -= pi.x - Z.pinch.x; wrapEl.scrollTop -= pi.y - Z.pinch.y; zoomFade(); }   // mit zwei Fingern auch verschieben
        Z.pinch.x = pi.x; Z.pinch.y = pi.y;
      }
      return;
    }
    if (drag && drag.zoom) {                             // vergrößert: Ziehen verschiebt das Feld
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && dx * dx + dy * dy > 64) drag.moved = true;
      if (drag.moved) { wrapEl.scrollLeft = drag.sl - dx; wrapEl.scrollTop = drag.st - dy; zoomFade(); setMove(true); }
      return;
    }
    if (!drag) return;
    var j = cellAt(e.clientX, e.clientY);
    if (!drag.moved) {
      // Finger bewegt sich deutlich weg (auch aus dem Feld hinaus): sofort als Wischen zählen
      var mx = e.clientX - (drag.x0 || e.clientX), my = e.clientY - (drag.y0 || e.clientY);
      if (j === drag.start || (j < 0 && mx * mx + my * my < 144)) return;
      drag.moved = true;
      if (pendingTap) { clearTimeout(pendingTap.timer); pendingTap = null; }
      swipeOnto(drag.start);
      renderGame();
    }
    if (G.zoom) {
      var wr = wrapEl.getBoundingClientRect(), edge = 28, sx = 0, sy = 0;
      if (e.clientX < wr.left + edge) sx = -8; else if (e.clientX > wr.right - edge) sx = 8;
      if (e.clientY < wr.top + edge) sy = -8; else if (e.clientY > wr.bottom - edge) sy = 8;
      if (sx || sy) { wrapEl.scrollLeft += sx; wrapEl.scrollTop += sy; zoomFade(); }
    }
    if (j < 0 || j === drag.last) return;
    drag.last = j;
    swipeOnto(j);
    renderGame();
  });
  function endDrag(e, cancelled) {
    var d = drag; drag = null;
    if (!d || G.won) return;
    if (d.zoom) {
      if (cancelled || d.moved || d.start < 0) return;
      if (pendingTap && pendingTap.i !== d.start) flushTap();
      clearHint();
      onTap(d.start);
      return;
    }
    if (d.moved) {
      if (d.batch.cells.length) G.undo.push(d.batch);
      if (d.mode === 'mark' && d.batch.cells.length) { var cs = d.batch.cells.slice(); setTimeout(function () { checkSmart(cs); }, 120); }
      renderGame(); persistCur();
      return;
    }
    if (!cancelled) onTap(d.start);
  }
  function pointerEnd(e, cancelled) {
    delete Z.pts[e.pointerId];
    if (Z.pinch) { if (Object.keys(Z.pts).length < 2) { Z.pinch = null; drag = null; if (G.zoom) setMove(true); } return; }
    endDrag(e, cancelled);
  }
  boardEl.addEventListener('pointerup', function (e) { pointerEnd(e, false); });
  boardEl.addEventListener('pointercancel', function (e) { pointerEnd(e, true); });
  boardEl.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  // ---------- Fenster und Knöpfe ----------
  // Nur ein Sheet gleichzeitig (sheets.md): ein offenes Sheet wird kurz ausgeblendet und kommt zurück, wenn das neue zugeht
  function openModal(id) {
    var m = $('#' + id);
    $$('.modal').forEach(function (o) { if (o !== m && !o.hidden && o.id !== 'm-welcome') { o.setAttribute('data-resume', id); o.hidden = true; } });
    m.hidden = false;
    renderLook();   // der Anpasser zeichnet nur, was sichtbar ist
  }
  function closeModals() { $$('.modal').forEach(function (m) { m.removeAttribute('data-resume'); if (m.id !== 'm-welcome') m.hidden = true; }); }
  new MutationObserver(function (list) {
    list.forEach(function (r) {
      var m = r.target;
      if (!m.hidden) return;
      if (!m.id || !m.classList.contains('modal')) return;
      var back = $$('.modal[data-resume="' + m.id + '"]');
      back.forEach(function (u) { u.removeAttribute('data-resume'); u.hidden = false; });
      if (back.length) renderLook();
    });
  }).observe(document.body, { attributes: true, attributeFilter: ['hidden'], subtree: true });
  // Nach unten wischen schließt ein Sheet; Griff oben zeigt, dass das geht
  var NO_SWIPE = { 'm-welcome': 1, 'm-fail': 1, 'm-gift': 1 };
  $$('.modal').forEach(function (m) {
    if (NO_SWIPE[m.id]) return;
    var sh = m.querySelector('.sheet');
    if (!sh) return;
    var g = document.createElement('span'); g.className = 'grabber'; g.setAttribute('aria-hidden', 'true'); sh.insertBefore(g, sh.firstChild);
    var y0 = null, dy = 0, dead = 0, need = 110;
    sh.addEventListener('touchstart', function (e) {
      if (sh.scrollTop > 0 || e.touches.length > 1 || (e.target.closest && e.target.closest('input, .demo, .pv-list canvas'))) { y0 = null; return; }
      y0 = e.touches[0].clientY; dy = 0;
      // „Dein Panda“ wird viel gescrollt: Wegwischen greift sofort nur oben an der Kopfzeile.
      // Im Inhalt braucht es erst ein Stück Leerweg und dann einen deutlich längeren Zug.
      var inBody = m.id === 'm-style' && y0 - sh.getBoundingClientRect().top > 76;
      dead = inBody ? 70 : 0; need = inBody ? 230 : 110;
    }, { passive: true });
    sh.addEventListener('touchmove', function (e) {
      if (y0 === null) return;
      dy = e.touches[0].clientY - y0 - dead;
      if (dy > 0 && sh.scrollTop <= 0) { sh.classList.add('dragging'); sh.style.transform = 'translateY(' + dy + 'px)'; }
      else if (sh.style.transform) sh.style.transform = '';
    }, { passive: true });
    sh.addEventListener('touchend', function () {
      if (y0 === null) return;
      y0 = null; sh.classList.remove('dragging'); sh.classList.add('settle');
      if (dy > need) {
        sh.style.transform = 'translateY(100%)';
        setTimeout(function () {
          sh.classList.remove('settle'); sh.style.transform = '';
          if (m.id === 'm-win') { goHome(); return; }
          if (m.id === 'm-admin') { adm.code = ''; adm.users = []; }
          m.hidden = true;
        }, 200);
      } else { sh.style.transform = ''; setTimeout(function () { sh.classList.remove('settle'); }, 230); }
    });
  });
  $$('[data-close]').forEach(function (b) { b.addEventListener('click', function () { var m = b.closest('.modal'); if (m) m.hidden = true; else closeModals(); }); });
  $$('.modal').forEach(function (m) {
    m.addEventListener('click', function (e) { if (e.target === m && m.id !== 'm-win' && m.id !== 'm-fail' && m.id !== 'm-welcome') m.hidden = true; });
  });
  // ---------- Zeitspiel: einmal alle 24 Stunden so viele kleine Level wie möglich in 2, 5 oder 10 Minuten ----------
  // S.trun = laufender Lauf { mode, day, end (Geräte-Uhr), count, mistakes }, S.tReady = ab wann der nächste Lauf geht, S.tBest = Bestwerte
  var TIMED = E.TIMED, tTick = 0, tBusy = false;
  function clock(ms) { var s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (x < 10 ? '0' : '') + x; }
  function timedLeft() { return S.trun && !S.trun.done ? S.trun.end - Date.now() : 0; }
  function timedAdopt(info) {
    if (!info) return;
    S.tReady = Date.now() + (info.left || 0); S.tBest = info.best || {};
    if (!info.run && S.trun && !S.trun.test && !S.trun.done && !tBusy && timedLeft() <= 0) S.trun = null;   // der Server kennt keinen offenen Lauf mehr
    renderTimed();
  }
  var tPick = '';
  function renderTimed() {
    var sub = $('#timed-sub'), wait = (S.tReady || 0) - Date.now(), run = timedLeft() > 0, blocked = !run && !S.trun && wait > 0;
    if (!sub) return;
    // Startseite: nur „Zeitspiel“. Eine Zeile darunter gibt es nur, wenn etwas läuft oder man warten muss (dann grau)
    sub.textContent = run ? (S.trun.test ? 'Testlauf läuft noch ' : 'läuft noch ') + clock(timedLeft()) : S.trun ? 'wird abgerechnet …' : wait > 0 ? clock(wait) : '';
    sub.hidden = !sub.textContent;
    $('#b-timed').classList.toggle('waiting', blocked);
    if ($('#m-timed').hidden) return;
    var locked = wait > 0;
    $('#tm-wait').hidden = !locked; $('#tm-wait').textContent = 'Du hast heute schon gespielt. Nächster Lauf in ' + clock(wait) + '. Ein Testlauf geht trotzdem.';
    $$('#tm-modes button').forEach(function (b) { var on = b.getAttribute('data-mode') === tPick; b.disabled = tBusy; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    // zwei Knöpfe, beide erst mit gewählter Zeit: der echte Lauf (einmal in 24 Stunden) und der Testlauf (immer)
    var go = $('#tm-go'); go.disabled = !tPick || locked || tBusy;
    go.textContent = !tPick ? 'Wähle eine Zeit' : locked ? 'Heute schon gespielt' : 'Los! · ' + tPick + ' Minuten';
    $('#tm-test').disabled = !tPick || tBusy; $('#tm-test').textContent = 'Testlauf starten';
  }
  setInterval(function () { if (!document.hidden && (!$('#s-home').hidden || !$('#m-timed').hidden)) renderTimed(); }, 1000);
  function openTimed() {
    if (!consented()) { guardConsent(); return; }
    if (timedLeft() > 0) { timedLevel(); return; }
    if (S.trun) { timedEnd(); return; }
    tPick = '';
    $('#tm-modes').innerHTML = Object.keys(TIMED.modes).map(function (m) {
      var md = TIMED.modes[m], best = (S.tBest || {})[m] | 0;
      return '<button class="tm-mode" data-mode="' + m + '" aria-pressed="false"><b>' + m + '<i>Min</i></b>' +
        '<span class="tm-info"><span>' + icon('i-coin') + TIMED.perLevel + ' je Level</span><small>Boni ab ' + md.bonus.map(function (b) { return b[0]; }).join(', ') + ' Leveln, zusammen bis +' + fmt(md.bonus.reduce(function (a, b) { return a + b[1]; }, 0)) + '</small></span>' +
        (best ? '<em class="tm-best"><svg class="ic16"><use href="#i-trophy"/></svg>' + best + '<small>Rekord</small></em>' : '<em class="tm-best none"><svg class="ic16"><use href="#i-trophy"/></svg><small>Rekord offen</small></em>') + '</button>';
    }).join('');
    $$('#tm-modes button').forEach(function (b) { b.addEventListener('click', function () { tPick = b.getAttribute('data-mode'); sounds.place(); renderTimed(); }); });
    openModal('m-timed'); renderTimed(); $('#m-timed .sheet').scrollTop = 0;
  }
  // Vor jedem Lauf: „Bist du bereit?“ – erst nach „Ja“ kommt 3, 2, 1, Go, und mit dem Go beginnt die Zeit.
  // Der echte Lauf wird beim „Ja“ auf dem Server gestartet, der Testlauf läuft nur auf dem Gerät (andere Level, keine Coins).
  var tAsk = null;
  function askReady(mode, test) {
    if (tBusy || !TIMED.modes[mode]) return;
    tAsk = { mode: String(mode), test: !!test };
    $('#tr-kind').textContent = (test ? 'Testlauf · ' : 'Zeitspiel · ') + mode + ' Minuten';
    $('#tr-note').textContent = test ? 'Zum Üben: Es gibt keine Coins.' : 'Das ist dein Lauf für heute. Die Zeit hält nicht an.';
    $('#tr-ask').hidden = false; $('#tr-count').hidden = true; $('#t-ready').hidden = false;
  }
  function readyClose() { $('#t-ready').hidden = true; tAsk = null; }
  async function readyYes() {
    if (!tAsk || tBusy) return;
    var a = tAsk, run;
    if (a.test) run = { mode: a.mode, day: 9000 + Math.floor(Math.random() * 9000), count: 0, mistakes: 0, test: true };
    else {
      tBusy = true; $('#tr-yes').disabled = true;
      for (var w = 0; w < 30 && (syncBusy || S.queue.length); w++) { if (!syncBusy) sync(); await sleep(250); }
      var r = await post('/api/timed', { id: S.id, action: 'start', mode: a.mode });
      tBusy = false; $('#tr-yes').disabled = false;
      if (!r || r.status !== 200) { readyClose(); toast(r && r.status === 409 ? 'Kurz warten und nochmal versuchen.' : 'Zum Starten brauchst du Internet.'); renderTimed(); return; }
      if (!r.json.ok) { readyClose(); timedAdopt(r.json.timed); toast(r.json.error === 'wait' ? 'Du hast heute schon gespielt.' : 'Das hat nicht geklappt.'); return; }
      run = { mode: a.mode, day: r.json.day, count: 0, mistakes: 0 }; timedAdopt(r.json.timed);
    }
    // Countdown: 3 · 2 · 1 · Go
    $('#tr-ask').hidden = true; $('#tr-count').hidden = false;
    var num = $('#tr-num'), steps = ['3', '2', '1', 'Go!'];
    for (var i = 0; i < steps.length; i++) {
      num.textContent = steps[i]; num.classList.toggle('go', i === 3); num.classList.remove('pop'); void num.offsetWidth; num.classList.add('pop');
      if (i < 3) { beep(660, 0.12, 'sine', 0.08); vibe(15); } else { beep(990, 0.3, 'sine', 0.09); beep(1320, 0.34, 'sine', 0.06, 0.05); vibe(40); }
      await sleep(i < 3 ? 800 : 550);
    }
    run.end = Date.now() + TIMED.modes[run.mode].sec * 1000;     // ab hier läuft die Zeit
    S.trun = run; save(); readyClose(); closeModals();
    timedLevel();
  }
  // nächstes Level des Laufs aufbauen (läuft technisch als Probe-Level: zählt nicht für den normalen Fortschritt)
  function timedLevel() {
    if (timedLeft() <= 0) { timedEnd(); return; }
    var k = S.trun.count;
    startGame(E.timedId(S.trun.day, k));
    G.timed = true;
    $('#s-game').classList.add('timed');
    $('#g-level').textContent = k + 1; $('#g-tier').className = 'tier t-L'; $('#g-tier').textContent = (S.trun.test ? 'Testlauf · ' : 'Zeitspiel · ') + S.trun.mode + ' Minuten';
    E.generate && setTimeout(function () { try { getLevel(E.timedId(S.trun.day, k + 1), true); } catch (e) { /* egal */ } }, 600);
    timedHud(); clearInterval(tTick); tTick = setInterval(timedHud, 200);
  }
  function timedHud() {
    if (!S.trun || !G.timed) { clearInterval(tTick); return; }
    var left = timedLeft(), rw = E.timedReward(S.trun.mode, S.trun.count, S.trun.mistakes), next = rw.steps.filter(function (s) { return !s.hit; })[0];
    $('#gt-time').textContent = clock(left); $('#g-timer').classList.toggle('low', left <= 10000);
    // jede volle Minute fällt auf: die Zeit wird kurz groß und leuchtet
    var sec = Math.ceil(left / 1000);
    if (sec !== S.trun.sec) {
      if (S.trun.sec != null && sec > 0 && sec % 60 === 0 && sec < S.trun.sec) {
        var gt = $('#g-timer'); gt.classList.remove('minute'); void gt.offsetWidth; gt.classList.add('minute');
        beep(880, 0.14, 'sine', 0.06); if (sec === 60) toast('Noch 1 Minute!');
      }
      S.trun.sec = sec;
    }
    $('#gt-count').textContent = S.trun.count + (S.trun.count === 1 ? ' Level' : ' Level');
    $('#gt-coins').textContent = fmt(rw.base + rw.bonus);
    $('#gt-next').textContent = next ? 'Bonus +' + next.coins + ' bei ' + next.at : 'Alle Boni geholt!';
    if (left <= 0) timedEnd();
  }
  function timedSolved() {
    var before = E.timedReward(S.trun.mode, S.trun.count, 0).bonus;
    S.trun.count++; S.trun.end += 420;                      // die kurze Pause zwischen zwei Leveln kostet keine Zeit
    var gain = E.timedReward(S.trun.mode, S.trun.count, 0).bonus - before;
    save(); sounds.clear(); vibe(20);
    var all = []; for (var a = 0; a < G.n * G.n; a++) all.push(a);
    wave(all, G.lastTouch == null ? 0 : G.lastTouch, 12, 'bling-win');
    if (gain) { toast('Bonus! +' + gain + ' Coins', true); sounds.win(); }
    timedHud();
    setTimeout(function () { if (S.trun && !S.trun.done) timedLevel(); }, 420);
  }
  function timedMistake() {
    S.trun.mistakes++; S.trun.end -= TIMED.penalty * 1000; G.lives = G.maxLives; save();
    toast('Falsch! −' + TIMED.penalty + ' Sekunden');
    var t = $('#g-timer'); t.classList.remove('hit'); void t.offsetWidth; t.classList.add('hit');
    renderGame(); timedHud();
  }
  // Zeit um (oder vorzeitig beendet): der Server rechnet ab. Ohne Netz bleibt der Lauf gemerkt und wird beim nächsten Mal abgerechnet
  async function timedEnd() {
    if (!S.trun || tBusy) return;
    clearInterval(tTick); tBusy = true;
    S.trun.done = true; save();
    if (G.timed) { G.won = true; clearHint(); }
    var run = S.trun, r;
    if (run.test) r = { status: 200, json: { ok: true, mode: run.mode, count: run.count, reward: E.timedReward(run.mode, run.count, run.mistakes), record: false, test: true } };   // Testlauf: nur anzeigen
    else {
      for (var w = 0; w < 30 && (syncBusy || S.queue.length); w++) { if (!syncBusy) sync(); await sleep(250); }
      r = await post('/api/timed', { id: S.id, action: 'finish', count: run.count, mistakes: run.mistakes });
    }
    tBusy = false;
    if (!r || r.status !== 200) { toast('Keine Verbindung. Dein Zeitspiel wird abgerechnet, sobald du wieder online bist.'); if (G.timed) timedLeave(); renderTimed(); return; }
    S.trun = null; if (r.json.coins != null) S.coins = r.json.coins;
    timedAdopt(r.json.timed); save();
    if (!r.json.ok) { if (G.timed) timedLeave(); renderAll(); return; }
    var rw = r.json.reward, n = r.json.count;
    $('#td-panda').src = pandaUrl(S.look, 'body');
    $('#td-title').textContent = r.json.test ? 'Testlauf vorbei!' : r.json.record ? 'Neuer Rekord!' : 'Zeit um!';
    $('#td-count').textContent = n + (n === 1 ? ' Level' : ' Level') + ' in ' + r.json.mode + ' Minuten';
    $('#td-sums').innerHTML = '<div><span>' + n + ' × ' + TIMED.perLevel + ' Coins</span><b>' + fmt(rw.base) + '</b></div>' +
      rw.steps.map(function (s) { return '<div class="' + (s.hit ? '' : 'miss') + '"><span>Bonus ab ' + s.at + ' Leveln</span><b>' + (s.hit ? '+' + fmt(s.coins) : '–') + '</b></div>'; }).join('') +
      '<div class="' + (rw.clean ? '' : 'miss') + '"><span>Fehlerfrei (+20 %)</span><b>' + (rw.clean ? '+' + fmt(rw.clean) : '–') + '</b></div>' +
      '<div class="total"><span>' + (r.json.test ? 'Im echten Lauf wären das' : 'Zusammen') + '</span><b>' + icon('i-coin') + fmt(rw.total) + '</b></div>' +
      (r.json.test ? '<div class="miss"><span>Testlauf: Es gibt keine Coins.</span><b></b></div>' : '');
    if (G.timed) timedLeave();
    renderAll(); openModal('m-tdone');
    if (rw.total && !r.json.test) { sounds.win(); confetti(); vibe([30, 40, 30, 40, 80]); }
  }
  function timedLeave() { clearInterval(tTick); $('#s-game').classList.remove('timed'); G.timed = false; closeModals(); show('s-home'); renderAll(); }

  function goHome() {
    if (G.timed && timedLeft() > 0) { openModal('m-tquit'); $('#tq-text').textContent = 'Die Zeit läuft weiter, auch wenn du gehst. Bis hierher hast du ' + S.trun.count + ' Level.'; return; }
    flushTap(); persistCur(); closeModals(); $('#s-game').classList.remove('timed'); show('s-home'); renderAll(); sync();
  }
  $('#b-timed').addEventListener('click', openTimed);
  $('#tm-go').addEventListener('click', function () { if (tPick) askReady(tPick, false); });
  $('#tm-test').addEventListener('click', function () { if (tPick) askReady(tPick, true); });
  $('#tr-yes').addEventListener('click', readyYes);
  $('#tr-no').addEventListener('click', function () { if (!tBusy) readyClose(); });
  setTimeout(function () { if (S.trun && (S.trun.done || timedLeft() <= 0)) timedEnd(); }, 2500);   // ein Lauf, der beim Schließen offen blieb, wird jetzt abgerechnet
  $('#tq-stay').addEventListener('click', function () { $('#m-tquit').hidden = true; });
  $('#tq-end').addEventListener('click', function () { $('#m-tquit').hidden = true; timedEnd(); });
  $('#td-ok').addEventListener('click', function () { closeModals(); renderAll(); });
  $('#b-start').addEventListener('click', function () { startGame(); });
  $('#b-home').addEventListener('click', goHome);
  $('#b-shop').addEventListener('click', function () { renderShop(); openModal('m-shop'); });
  $('#b-bamboo').addEventListener('click', function (e) { e.stopPropagation(); feedBamboo(); });
  $$('#shop-tabs button').forEach(function (b) { b.addEventListener('click', function () { setShopTab(b.getAttribute('data-tab')); }); });
  $('#b-home-style').addEventListener('click', openStyle);
  $('#cf-yes').addEventListener('click', function () { if (cfMode === 'gift') giftCart(); else buyCart(); });
  $('#pk-do').addEventListener('click', function () { $('#m-peek').hidden = true; if (peekDo) peekDo(); peekDo = null; });
  // Lange auf den Panda drücken: „Dein Panda“ öffnet sich (ein kurzes Antippen bleibt Antippen)
  (function () {
    var t = 0, x0 = 0, y0 = 0, m = $('#mascot');
    m.addEventListener('pointerdown', function (e) {
      mascotLong = false; x0 = e.clientX; y0 = e.clientY; clearTimeout(t);
      t = setTimeout(function () { if (!consented()) return; mascotLong = true; vibe(25); openStyle(); }, 520);
    });
    m.addEventListener('pointermove', function (e) { if (Math.abs(e.clientX - x0) + Math.abs(e.clientY - y0) > 12) clearTimeout(t); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (k) { m.addEventListener(k, function () { clearTimeout(t); }); });
    m.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  })();
  // ×2 an den Coins: zeigt, wie lange der Boost noch läuft (öffnet nicht den Shop)
  $$('.boost-badge').forEach(function (bd) {
    bd.addEventListener('click', function (e) {
      e.stopPropagation(); e.preventDefault();
      var ms = boostLeft();
      if (ms > 0) toast('Doppelte Coins noch ' + fmtLeft(ms) + ' · bis ' + new Date(S.boostUntil).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' Uhr');
      renderBoost();
    });
  });
  $('#b-win-shop').addEventListener('click', function () { renderShop(); openModal('m-shop'); });
  $('#b-home-shop').addEventListener('click', function () { renderShop(); openModal('m-shop'); });
  $('#b-game-shop').addEventListener('click', function () { flushTap(); renderShop(); openModal('m-shop'); });
  // Einstellungen und Profil sind Fenster (nach unten wischen schließt sie). Das Spiel bleibt darunter genau so stehen.
  var settingsFrom = 's-home';
  function openPanel(id, from) {
    settingsFrom = from;
    if (from === 's-game') { flushTap(); persistCur(); }
    renderSettings(); openModal(id);
    var sh = $('#' + id + ' .sheet'); if (sh) sh.scrollTop = 0;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();   // kein Feld vorausgewählt
  }
  function openSettings(from) { openPanel('m-settings', from); }
  $('#b-settings').addEventListener('click', function () { openSettings('s-home'); });
  $('#b-profile').addEventListener('click', function () { openPanel('m-profile', 's-home'); });
  $('#b-game-settings').addEventListener('click', function () { openSettings('s-game'); });
  $('#b-to-profile').addEventListener('click', function () { openModal('m-profile'); $('#m-profile .sheet').scrollTop = 0; });
  // Konto gewechselt oder gelöscht, während darunter noch ein Spiel vom alten Konto steht: zurück zum Start
  function leaveStaleGame() { if (!$('#s-game').hidden && G.account !== S.id) { closeModals(); show('s-home'); } }
  $('#b-board').addEventListener('click', function () { renderBoard(); openModal('m-board'); loadBoard(); });
  $('#b-ach').addEventListener('click', function () { renderAch(); openModal('m-ach'); $('#m-ach .sheet').scrollTop = 0; });
  $('#b-game-ach').addEventListener('click', function () { flushTap(); renderAch(); openModal('m-ach'); $('#m-ach .sheet').scrollTop = 0; });
  $('#b-preview').addEventListener('click', openPreview);
  $('#b-stats').addEventListener('click', openStats);
  $('#b-pv-show').addEventListener('click', pvShow);
  $('#pv-level').addEventListener('keydown', function (e) { if (e.key === 'Enter') pvShow(); });
  if (window.PandokuMascot) window.PandokuMascot.mount($('#mascot-canvas'));
  // Testbefehl für die Browser-Konsole: pandoku.spielen(500) startet ein Probespiel mit Level 500
  window.pandoku = {
    spielen: function (level) {
      level = Math.floor(Number(level));
      if (!(level >= 1)) return 'Bitte ein Level angeben, z. B. pandoku.spielen(500)';
      if (!consented()) return 'Erst das Willkommensfenster ausfüllen.';
      startGame(level); return 'Probespiel Level ' + level + ': ' + E.spec(level).n + ' × ' + E.spec(level).n + ', zählt nicht für den Fortschritt.';
    },
    vorschau: function () { openPreview(); return 'Level-Vorschau geöffnet'; },
    level: function (level) { var sp = E.spec(level); return sp; }
  };
  try { console.info('Pandoku-Testbefehle: pandoku.spielen(500) · pandoku.vorschau() · pandoku.level(500)'); } catch (e) { /* egal */ }
  var mascotLong = false;
  $('#mascot').addEventListener('click', function () {
    if (mascotLong) { mascotLong = false; return; }   // war langes Drücken
    if (window.PandokuMascot) window.PandokuMascot.tap();
    sounds.place(); vibe(20);
  });
  // Im Willkommensfenster läuft der Panda oben auf der Box herum, danach wieder auf dem Startbildschirm
  $('#w-mascot').addEventListener('click', function () {
    if (window.PandokuMascot) window.PandokuMascot.tap();
    sounds.place(); vibe(20);
  });
  function placeMascot() {
    if (!window.PandokuMascot || !window.PandokuMascot.attach) return;
    var w = !$('#m-welcome').hidden;
    window.PandokuMascot.attach(w ? $('#w-mascot') : $('#mascot-canvas'), w);
  }
  new MutationObserver(placeMascot).observe($('#m-welcome'), { attributes: true, attributeFilter: ['hidden'] });
  placeMascot();
  $('#b-next').addEventListener('click', function () { if (updatePending()) { applyUpdate(true); return; } startGame(); });
  $('#b-retry').addEventListener('click', retry);
  $('#b-fail-use').addEventListener('click', function () { rescue(false); });
  $('#b-fail-buy').addEventListener('click', function () { rescue(true); });
  $('#b-fail-skip').addEventListener('click', function () { closeModals(); if (!askSkip()) $('#m-fail').hidden = false; });
  $('#b-skip-yes').addEventListener('click', doSkip);
  $$('#m-skip [data-close]').forEach(function (b) { b.addEventListener('click', function () { if (G.lives <= 0 && !G.won) $('#m-fail').hidden = false; }); });
  $('#b-win-x').addEventListener('click', function () { goHome(); });
  $('#b-win-again').addEventListener('click', function () { if (updatePending()) { applyUpdate(true); return; } startGame(G.level); });
  $('#b-help').addEventListener('click', function () { openModal('m-help'); });
  $('#b-zoom').addEventListener('click', function () { zoomHelp(); setZoom(G.zoom ? Z.z * 1.6 : 2); setMove(true); });
  $('#b-zoom-out').addEventListener('click', function () { setZoom(Z.z / 1.6); setMove(true); });
  $('#b-pan').addEventListener('click', function () { setMove(!Z.move); });
  $('#t-joker').addEventListener('click', useJoker);
  $('#t-hint').addEventListener('click', useHint);
  $('#t-skip').addEventListener('click', askSkip);
  $('#hint-apply').addEventListener('click', applyHint);
  $('#hint-dim').addEventListener('click', hideHint);
  $('#hint-card').addEventListener('click', hideHint);
  $('#shop-list').addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-buy]') : null;
    if (b) buy(b.getAttribute('data-buy'));
  });
  // Namen gibt es nur einmal. Der Server prüft und reserviert ihn, erst dann wird er übernommen.
  async function claimName(id, v) {
    var r = await post('/api/name', { id: id, name: v });
    if (!r) return { ok: false, msg: 'Keine Verbindung. Ein neuer Name lässt sich nur online prüfen.' };
    if (r.status === 503) return { ok: true, name: v };          // ohne Online-Speicher gibt es nichts zu prüfen
    if (r.status === 410) { accountGone(id); return { ok: false, msg: 'Dieses Konto wurde gelöscht.' }; }
    if (r.status !== 200) return { ok: false, msg: 'Das hat nicht geklappt. Versuch es gleich nochmal.' };
    if (r.json.ok) return { ok: true, name: r.json.name || v };
    if (r.json.error === 'name_taken') return { ok: false, msg: 'Den Namen „' + v + '“ hat schon jemand anderes. Such dir bitte einen anderen aus.' };
    return { ok: false, msg: 'Der Name braucht mindestens 2 Zeichen.' };
  }
  async function saveName() {
    var v = E.cleanName($('#in-name').value);
    $('#in-name').blur();
    if (!v || v === S.name) { $('#in-name').value = S.name; return; }
    if (Array.from(v).length < 2) { toast('Der Name braucht mindestens 2 Zeichen.'); return; }
    var btn = $('#b-name'), id = S.id;
    btn.disabled = true;
    var res = await claimName(id, v);
    btn.disabled = false;
    if (S.id !== id) return;
    if (!res.ok) { toast(res.msg); $('#in-name').classList.toggle('bad', /schon jemand/.test(res.msg)); return; }
    $('#in-name').classList.remove('bad');
    S.name = res.name;
    enqueue({ t: 'name', name: res.name });
    if (board && board.top) board.top.forEach(function (t) { if (t.me) t.name = res.name; });
    renderAll();
    toast('Name gespeichert');
  }
  $('#b-name').addEventListener('click', saveName);
  $('#in-name').addEventListener('keydown', function (e) { if (e.key === 'Enter') saveName(); });
  $('#b-login').addEventListener('click', login);
  $('#in-uid').addEventListener('keydown', function (e) { if (e.key === 'Enter') login(); });
  $('#b-delete').addEventListener('click', function () {
    $('#delete-text').textContent = 'Das Konto „' + S.name + '“ (Level ' + S.level + ') wird vom Server und von diesem Gerät gelöscht, auch aus der Bestenliste. ' +
      'Das lässt sich nicht rückgängig machen.';
    openModal('m-delete');
  });
  $('#b-delete-yes').addEventListener('click', async function () {
    var btn = this, id = S.id;
    btn.disabled = true;
    var r = await post('/api/delete', { id: id });
    btn.disabled = false;
    // Ohne eingerichteten Online-Speicher liegt nichts auf dem Server: dann nur hier löschen.
    if (!r || (r.status !== 200 && r.status !== 503)) {
      closeModals();
      toast(r ? 'Löschen hat nicht geklappt. Versuch es gleich nochmal.' : 'Zum Löschen brauchst du Internet.');
      return;
    }
    try { localStorage.removeItem('pandoku.s.' + id); } catch (e) { /* egal */ }
    delete memStore['pandoku.s.' + id];
    accounts = accounts.filter(function (a) { return a.id !== id; });
    store.set('pandoku.accounts', accounts);
    var last = accounts.length === 0;
    activate(last ? newId() : accounts[0].id);
    board = null; G.level = 0; settingsFrom = 's-home';
    leaveStaleGame(); closeModals();
    toast('Konto gelöscht');
    if (last) { consent = null; store.set('pandoku.consent', null); show('s-home'); openWelcome('first'); return; }
    renderAll();
    sync();
  });
  $('#b-new-acc').addEventListener('click', function () { save(); openWelcome('new'); });
  $('#b-copy').addEventListener('click', function () {
    var done = function () { toast('User-ID kopiert'); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(S.id).then(done, function () { toast('Bitte die ID von Hand markieren und kopieren'); });
    else {
      var r = document.createRange(); r.selectNodeContents($('#acc-id'));
      var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
      try { document.execCommand('copy'); done(); } catch (e) { toast('Bitte die ID von Hand kopieren'); }
    }
  });
  function toggle(key, el) {
    prefs[key] = !prefs[key];
    store.set('pandoku.prefs', prefs);
    el.setAttribute('aria-checked', String(prefs[key]));
    if (key === 'sound') sounds.place(); else if (key === 'music') music.sync(); else vibe(30);
  }
  $('#sw-sound').addEventListener('click', function () { toggle('sound', this); });
  $('#sw-board').addEventListener('click', function () { setBoard(!inBoard()); });
  $('#sw-vibe').addEventListener('click', function () { toggle('vibe', this); });
  // Musik-Player in den Einstellungen: Pause statt An/Aus, vor und zurück, Shuffle, Genres. Wer etwas wählt, startet damit auch die Musik
  function musicOn() { if (!prefs.music) { prefs.music = true; store.set('pandoku.prefs', prefs); } music.sync(); }
  $('#mu-genres').innerHTML = music.genres.map(function (g) { return '<button data-genre="' + g.id + '">' + g.name + '</button>'; }).join('');
  $$('#mu-genres button').forEach(function (b) { b.addEventListener('click', function () { musicOn(); music.pick(b.getAttribute('data-genre')); renderSettings(); }); });
  $('#mu-prev').addEventListener('click', function () { musicOn(); music.skip(-1); renderSettings(); });
  $('#mu-next').addEventListener('click', function () { musicOn(); music.skip(1); renderSettings(); });
  $('#mu-play').addEventListener('click', function () { audioOn(); music.toggle(); renderSettings(); });
  $('#mu-shuffle').addEventListener('click', function () { musicOn(); music.setShuffle(!music.info().shuffle); renderSettings(); });
  $('#mu-vol').addEventListener('input', function () { music.volume(this.value / 100); });
  music.onchange = function () { if (!$('#m-settings').hidden) renderSettings(); };
  $$('#seg-theme button').forEach(function (b) {
    b.addEventListener('click', function () { prefs.theme = b.getAttribute('data-theme'); store.set('pandoku.prefs', prefs); applyTheme(); renderSettings(); });
  });

  window.addEventListener('online', sync);
  window.addEventListener('resize', function () { if (!$('#s-game').hidden && G.n && !G.loading) renderGame(); });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { persistCur(); music.stop(); maybeUpdate(); } else { checkAccount(); sync(); music.sync(); }
  });
  // Browser erlauben Ton erst nach der ersten Berührung
  document.addEventListener('pointerdown', function () { music.sync(); }, { once: true });
  setInterval(function () { if (!document.hidden && !$('#s-home').hidden) sync(); }, 60000);
  // iPhone-Safari: Zusammenziehen mit zwei Fingern muss frei bleiben, damit man in die Tab-Übersicht kommt.
  // Gesperrt wird nur das Hineinzoomen in die Seite und jede Zwei-Finger-Geste auf dem Spielfeld (das hat seinen eigenen Zoom).
  document.addEventListener('gesturestart', function (e) { if (e.target && e.target.closest && e.target.closest('.board-wrap')) e.preventDefault(); }, { passive: false });
  document.addEventListener('gesturechange', function (e) { if (e.scale > 1.02 || (e.target && e.target.closest && e.target.closest('.board-wrap'))) e.preventDefault(); }, { passive: false });

  // ---------- Willkommen: Name wählen und Datenschutz bestätigen ----------
  // Pflicht: Ohne dieses Fenster gibt es kein Konto und kein Spiel. Es lässt sich nicht wegtippen.
  var welcomeMode = 'first';
  function isFresh(st) { return !st.known && st.level === 1 && !st.solved && !st.queue.length && !st.cur; }
  function welcomeCheck() {
    var useId = !$('#w-id-area').hidden && $('#w-uid').value.trim();
    // Admin-Code: geht auch ohne Anmelden und ohne Häkchen, das Konto wird dabei nicht angelegt
    if (useId && isAdminCode(useId)) { $('#w-ok').disabled = false; $('#w-ok').textContent = 'Admin öffnen'; return; }
    $('#w-ok').textContent = 'Los geht’s';
    $('#w-ok').disabled = !$('#w-consent').checked || (!useId && Array.from(E.cleanName($('#w-name').value)).length < 2);
    if (!useId) $('#w-msg').textContent = '';
  }
  function openWelcome(mode) {
    if (!$('#m-welcome').hidden && mode === welcomeMode) { $('#app').inert = true; return; }   // ist schon offen: Eingaben bleiben
    welcomeMode = mode;
    $('#w-name').value = mode === 'first' && !isFresh(S) ? S.name : '';
    $('#w-uid').value = ''; $('#w-id-area').hidden = true; $('#w-have-id').hidden = false;
    $('#w-consent').checked = false; $('#w-msg').textContent = '';
    $('#w-title').textContent = mode === 'new' ? 'Neues Konto' : 'Willkommen bei Pandoku';
    $('#w-cancel').hidden = mode !== 'new';
    welcomeCheck();
    closeModals();
    $('#app').inert = true;
    $('#m-welcome').hidden = false;
    renderAll();
  }
  function closeWelcome() { if (!consented()) return; $('#m-welcome').hidden = true; $('#app').inert = false; }
  // Wächter: Ohne Zustimmung bleibt das Willkommensfenster offen, egal was passiert (Neuladen, Fehler, Tricks in der Konsole).
  function guardConsent() {
    if (consented()) return;
    if ($('#s-home').hidden) show('s-home');
    if ($('#m-welcome').hidden || !$('#app').inert || welcomeMode !== 'first') openWelcome('first');
  }
  setInterval(guardConsent, 700);
  document.addEventListener('visibilitychange', guardConsent);
  window.addEventListener('pageshow', guardConsent);
  $('#w-name').addEventListener('input', function () { this.classList.remove('bad'); welcomeCheck(); });
  $('#in-name').addEventListener('input', function () { this.classList.remove('bad'); });
  $('#w-uid').addEventListener('input', welcomeCheck);
  $('#w-consent').addEventListener('change', welcomeCheck);
  $('#w-have-id').addEventListener('click', function () { $('#w-id-area').hidden = false; this.hidden = true; $('#w-uid').focus(); welcomeCheck(); });
  $('#w-cancel').addEventListener('click', function () { if (welcomeMode === 'new') closeWelcome(); });
  $('#w-ok').addEventListener('click', async function () {
    var ok = this, msg = $('#w-msg'), idIn = $('#w-uid');
    if (!$('#w-id-area').hidden && isAdminCode(idIn.value)) { ok.disabled = true; await openAdmin(idIn.value.trim(), msg); ok.disabled = false; welcomeCheck(); return; }
    if (!$('#w-consent').checked) return;
    var useId = !$('#w-id-area').hidden && idIn.value.trim();
    var placeholder = welcomeMode === 'first' && isFresh(S) ? S.id : null;
    var agreed = { v: 1, at: new Date().toISOString() };
    if (useId) {
      var want = normalizeId(idIn.value);
      if (!want) { msg.textContent = 'Das ist keine gültige User-ID. Sie sieht so aus: PANDA-XXXX-XXXX-XXXX.'; return; }
      ok.disabled = true; msg.textContent = 'Suche das Konto …';
      $('#in-uid').value = idIn.value;
      await login();
      ok.disabled = false;
      if (S.id !== want) { msg.textContent = $('#login-msg').textContent; return; }
      if (placeholder && placeholder !== want) {   // das leere Platzhalter-Konto wird nicht gebraucht
        accounts = accounts.filter(function (a) { return a.id !== placeholder; });
        store.set('pandoku.accounts', accounts);
        try { localStorage.removeItem('pandoku.s.' + placeholder); } catch (e) { /* egal */ }
        delete memStore['pandoku.s.' + placeholder];
      }
      if (!$('#w-consent').checked) return;   // Häkchen inzwischen weg? Dann gilt es nicht
      consent = agreed; store.set('pandoku.consent', consent);
    } else {
      var v = E.cleanName($('#w-name').value);
      if (Array.from(v).length < 2) return;
      var id = welcomeMode === 'new' ? newId() : S.id;
      ok.disabled = true; msg.textContent = 'Prüfe den Namen …';
      var res = await claimName(id, v);
      ok.disabled = false;
      if (!res.ok) { msg.textContent = res.msg; $('#w-name').classList.toggle('bad', /schon jemand/.test(res.msg)); return; }
      $('#w-name').classList.remove('bad');
      msg.textContent = ''; v = res.name;
      if (!$('#w-consent').checked) return;   // Häkchen inzwischen weg? Dann gilt es nicht
      consent = agreed; store.set('pandoku.consent', consent);
      if (welcomeMode === 'new') {
        store.set('pandoku.s.' + id, freshState(id, v));
        accounts.push({ id: id, name: v, level: 1 });
        switchTo(id);
      } else if (v !== S.name) { S.name = v; S.queue.push({ t: 'name', name: v }); save(); }
    }
    closeWelcome();
    show('s-home'); renderAll(); sync(); music.sync();
  });

  // ---------- Start ----------
  applyTheme(); applyTextScale(); setShopTab('perks'); applyStyle();
  window.addEventListener('resize', applyTextScale);
  renderAll();
  show('s-home');
  if (consented()) sync(); else openWelcome('first');
  // Nach einem Selbst-Update: Bescheid geben und im Spiel weitermachen, wenn man gerade gespielt hat
  (function () {
    var after = null; try { after = JSON.parse(sessGet('pandoku.after') || 'null'); } catch (e) { after = null; }
    if (!after) return;
    sessSet('pandoku.after', null);
    if (after.game && consented()) startGame();
    if (after.from < BUILD) setTimeout(function () { toast('Pandoku wurde aktualisiert: Version ' + versionText(BUILD)); }, after.game ? 1800 : 400);
  })();
  getLevel(S.level);
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('/sw.js').catch(function () { /* ohne Offline-Modus */ }); });
  }
})();
