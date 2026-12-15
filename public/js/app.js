/* Pandoku – Oberfläche, Spielablauf, Speichern im Browser und Abgleich mit dem Server. */
(function () {
  'use strict';
  var E = window.PandokuEngine, RULES = E.RULES;
  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
  var icon = function (id) { return '<svg><use href="#' + id + '"/></svg>'; };
  var fmt = function (x) { return (x < 0 ? '−' : '') + String(Math.abs(x)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  // ---------- Speichern im Browser (mit Ersatz, falls der Browser es verbietet) ----------
  var memStore = {};
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v == null ? (k in memStore ? memStore[k] : d) : JSON.parse(v); } catch (e) { return k in memStore ? memStore[k] : d; } },
    set: function (k, v) { memStore[k] = v; try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* voll oder gesperrt */ } }
  };
  var prefs = store.get('pandoku.prefs', { sound: true, vibe: true });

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
      jokers: RULES.startJokers, hints: RULES.startHints, extra: 0, points: 0, solved: 0, bestIQ: 0, queue: [], cur: null, known: false, rank: null };
  }
  var accounts = store.get('pandoku.accounts', []);
  var S = null;
  function loadState(id) {
    var st = store.get('pandoku.s.' + id, null);
    if (!st || st.id !== id) st = freshState(id);
    if (!Array.isArray(st.queue)) st.queue = [];
    return st;
  }
  function save() {
    store.set('pandoku.s.' + S.id, S);
    var a = accounts.filter(function (x) { return x.id === S.id; })[0];
    if (!a) { a = { id: S.id }; accounts.push(a); }
    a.name = S.name; a.level = S.level;
    store.set('pandoku.accounts', accounts);
    store.set('pandoku.active', S.id);
  }
  function activate(id) {
    S = loadState(id);
    save();
  }
  (function boot() {
    var active = store.get('pandoku.active', null);
    if (!active || !accounts.some(function (a) { return a.id === active; })) active = accounts.length ? accounts[0].id : newId();
    activate(active);
  })();

  // ---------- Ton, Vibration, Meldungen ----------
  var audio = null;
  function beep(freq, dur, type, vol, delay) {
    if (!prefs.sound) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      var t = audio.currentTime + (delay || 0), o = audio.createOscillator(), g = audio.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(vol || 0.08, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(audio.destination); o.start(t); o.stop(t + dur);
    } catch (e) { /* kein Ton möglich */ }
  }
  var sounds = {
    x: function () { beep(520, 0.05, 'triangle', 0.04); },
    place: function () { beep(660, 0.09, 'sine', 0.09); beep(990, 0.12, 'sine', 0.07, 0.07); },
    bad: function () { beep(160, 0.22, 'sawtooth', 0.07); },
    win: function () { [523, 659, 784, 1047].forEach(function (f, i) { beep(f, 0.18, 'sine', 0.09, i * 0.11); }); },
    buy: function () { beep(880, 0.08, 'square', 0.04); beep(1320, 0.1, 'square', 0.04, 0.08); }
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
  function vibe(p) {
    if (!prefs.vibe) return;
    if (navigator.vibrate) { try { navigator.vibrate(p); } catch (e) { /* egal */ } return; }
    try { iosTick(); if (Array.isArray(p) && p.length > 1) setTimeout(iosTick, 140); } catch (e) { /* egal */ }
  }
  var toastTimer = 0;
  function toast(text, combo) {
    var el = $('#toast');
    el.textContent = text; el.className = 'toast' + (combo ? ' combo' : ''); el.hidden = false;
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
  function pack(l) { return { n: l.n, sol: l.sol, reg: l.reg.map(function (x) { return x.toString(36); }).join('') }; }
  function unpack(p) { return { n: p.n, sol: p.sol, reg: p.reg.split('').map(function (ch) { return parseInt(ch, 36); }) }; }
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
          worker = new Worker('/js/worker.js');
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
  function getLevel(level) {
    if (levelMem[level]) return Promise.resolve(levelMem[level]);
    var c = store.get('pandoku.levels', null);
    if (c && c.v === E.VERSION && c.items[level]) { levelMem[level] = unpack(c.items[level]); return Promise.resolve(levelMem[level]); }
    return buildLevel(level).then(function (d) { var data = { n: d.n, reg: d.reg, sol: d.sol }; rememberLevel(level, data); return data; });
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
    for (var round = 0; round < 60; round++) {
      var id = S.id, sent = S.queue.slice(0, 20);
      var r = await post('/api/sync', { id: id, create: true, name: S.name, events: sent });
      if (S.id !== id) return;
      if (!r) { net.online = false; return; }
      net.online = true;
      if (r.status === 503) { net.store = false; renderBoard(); return; }
      if (r.status === 409) { await sleep(900); continue; }
      if (r.status !== 200) return;
      net.store = true; S.known = true; S.rank = r.json.rank;
      S.queue.splice(0, sent.length);
      if (S.queue.length === 0) { adopt(r.json.state); save(); break; }
      save();
    }
    await loadBoard();
  }
  function adopt(st) {
    var jumped = st.level !== S.level;
    ['name', 'level', 'coins', 'jokers', 'hints', 'extra', 'solved', 'points', 'bestIQ'].forEach(function (k) { if (st[k] != null) S[k] = st[k]; });
    if (jumped) {
      S.cur = null;
      if (!$('#s-game').hidden && !G.won) { toast('Neuer Stand von einem anderen Gerät geladen'); startGame(); }
    }
    renderAll();
  }
  async function loadBoard() {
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
    window.scrollTo(0, 0);
  }
  function renderAll() {
    $$('[data-bind="coins"]').forEach(function (el) { el.textContent = fmt(S.coins); });
    var nameIn = $('#in-name');
    if (document.activeElement !== nameIn) nameIn.value = S.name;
    $('#b-start').textContent = 'Level ' + S.level + ' starten';
    var chips = '';
    for (var i = 0; i < 4; i++) {
      var sp = E.spec(S.level + i);
      chips += '<div class="chip t-' + sp.tier + (i === 0 ? ' now' : '') + '"><b>' + sp.level + '</b><strong>' + (sp.boss ? 'Boss' : sp.tierName) + '</strong>IQ ' + sp.iq + '</div>';
    }
    $('#next-levels').innerHTML = chips;
    $('#n-joker').textContent = S.jokers; $('#n-joker').classList.toggle('zero', S.jokers <= 0);
    $('#n-hint').textContent = S.hints; $('#n-hint').classList.toggle('zero', S.hints <= 0);
    renderBoard(); renderSettings(); renderShop();
  }
  function lbRow(rank, name, level, me, far) {
    var row = document.createElement('div');
    row.className = 'lb-row' + (me ? ' me' : '') + (far ? ' far' : '');
    var i = document.createElement('i'); i.textContent = far ? '#' + rank : rank;
    var s = document.createElement('span'); s.textContent = name;
    var b = document.createElement('b'); b.textContent = 'Level ' + level;
    row.appendChild(i); row.appendChild(s); row.appendChild(b);
    return row;
  }
  function renderBoard() {
    var list = $('#lb-list'), info = $('#lb-info');
    list.innerHTML = '';
    if (board && board.top && net.store !== false) {
      var seenMe = false;
      board.top.slice(0, 10).forEach(function (t) {
        if (t.me) seenMe = true;
        list.appendChild(lbRow(t.rank, t.me ? S.name : t.name, t.me ? Math.max(t.level, S.level) : t.level, t.me));
      });
      if (!seenMe) list.appendChild(lbRow(board.rank || S.rank || '?', S.name, S.level, true, true));
      info.textContent = board.total + (board.total === 1 ? ' Spieler' : ' Spieler') + ' · höchstes Level';
    } else {
      list.appendChild(lbRow(1, S.name, S.level, true));
      info.textContent = 'höchstes Level';
    }
    var note = '';
    if (net.store === false) note = 'Die Online-Bestenliste ist noch nicht eingerichtet. Dein Fortschritt wird auf diesem Gerät gespeichert.';
    else if (net.online === false) note = 'Keine Verbindung. Dein Fortschritt wird gespeichert und später abgeglichen.';
    if (note) { var p = document.createElement('p'); p.className = 'lb-note'; p.textContent = note; list.appendChild(p); }
  }

  // ---------- Anzeige: Einstellungen und Konten ----------
  function renderSettings() {
    $('#acc-title').textContent = S.name + ' · Level ' + S.level;
    $('#acc-id').textContent = S.id;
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
    board = null; G.level = 0;
    renderAll();
    toast('Konto gewechselt: ' + S.name);
    sync();
  }
  async function login() {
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
    if (r.status === 404) { msg.textContent = 'Diese User-ID gibt es nicht. Bitte prüfe die Zeichen.'; return; }
    if (r.status !== 200) { msg.textContent = 'Das hat gerade nicht geklappt. Versuch es gleich nochmal.'; return; }
    save();
    var st = freshState(id, r.json.state.name);
    ['level', 'coins', 'jokers', 'hints', 'extra', 'solved', 'points', 'bestIQ'].forEach(function (k) { st[k] = r.json.state[k]; });
    st.known = true;
    store.set('pandoku.s.' + id, st);
    accounts.push({ id: id, name: st.name, level: st.level });
    $('#in-uid').value = '';
    msg.textContent = 'Dein vorheriges Konto bleibt auf diesem Gerät gespeichert.';
    switchTo(id);
  }

  // ---------- Shop ----------
  var SHOP = [
    { item: 'joker', name: 'Joker', desc: 'Setzt einen richtigen Panda aufs Feld.', icon: 'i-wink', tint: '#EDE7FB' },
    { item: 'hint', name: 'Tipp', desc: 'Zeigt den nächsten logischen Schritt mit Erklärung.', icon: 'i-bulb', tint: '#FDF1D3' },
    { item: 'life', name: 'Extra-Leben', desc: 'Rettet dich einmal, wenn alle Leben weg sind.', icon: 'i-heart-plus', tint: '#FBE1E8' },
    { item: 'pack', name: 'Joker-Paket', desc: 'Fünf Joker mit Rabatt.', icon: 'i-wink', tint: '#DDF0EE', badge: '×5' }
  ];
  function renderShop() {
    var have = { joker: S.jokers, hint: S.hints, life: S.extra, pack: S.jokers };
    $('#shop-list').innerHTML = SHOP.map(function (it) {
      var price = RULES.prices[it.item];
      return '<div class="item"><div class="pic" style="background:' + it.tint + '">' + icon(it.icon) + (it.badge ? '<em>' + it.badge + '</em>' : '') + '</div>' +
        '<div class="txt"><b>' + it.name + '</b><span>' + it.desc + ' Du hast ' + have[it.item] + '.</span></div>' +
        '<button class="btn primary" data-buy="' + it.item + '"' + (S.coins < price ? ' disabled' : '') + '>' + icon('i-coin') + fmt(price) + '</button></div>';
    }).join('');
  }
  function buy(item) {
    var price = RULES.prices[item];
    if (!price || S.coins < price) { toast('Dafür reichen deine Coins nicht.'); return; }
    S.coins -= price;
    if (item === 'joker') S.jokers += 1; else if (item === 'pack') S.jokers += 5; else if (item === 'hint') S.hints += 1; else S.extra += 1;
    sounds.buy();
    enqueue({ t: 'buy', item: item });
    renderAll();
  }

  // ---------- Spiel ----------
  var BASE = ['#E07A9B', '#4FB3A9', '#F0A04B', '#8C6FE6', '#7CC37A', '#C9A27E', '#F2CF5B', '#6BA4E0'];
  var MORE = ['#F4B8C8', '#3E7C6F', '#B5553C', '#C7B8F5', '#BFDD7A', '#8A6A52', '#FFE9A8', '#3F5FA8', '#9AD9E6', '#D45D5D', '#A8A8B8', '#5C4A8A'];
  var DARK = { '#3E7C6F': 1, '#B5553C': 1, '#8A6A52': 1, '#3F5FA8': 1, '#5C4A8A': 1, '#D45D5D': 1 };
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
    if (!G.n || G.won) return;
    var m = '';
    for (var i = 0; i < G.n * G.n; i++) m += G.wrong[i] ? '2' : G.manual[i] ? '1' : '0';
    S.cur = { level: G.level, m: m, q: G.queens.slice(), lives: G.lives, mistakes: G.mistakes, aids: G.aids, pts: G.pts };
    save();
  }
  function startGame() {
    var level = S.level, sp = E.spec(level);
    show('s-game');
    closeModals();
    G = { level: level, sp: sp, n: 0, won: false, loading: true, hint: null, zoom: false, undo: [], combo: 0, lastPlace: 0 };
    $('#g-level').textContent = level;
    $('#g-points').textContent = '0';
    var tier = $('#g-tier');
    tier.className = 'tier t-' + sp.tier;
    tier.innerHTML = '<b>' + (sp.boss ? 'Boss' : sp.tierName) + '</b><span>IQ ' + sp.iq + '</span>';
    $('#n-skip').textContent = '−' + sp.skipCost;
    $('#g-tip').hidden = true;
    $('#b-zoom').hidden = sp.n < 12; $('#b-zoom').classList.remove('on'); wrapEl.classList.remove('zoomed');
    boardEl.innerHTML = ''; $('#g-heads').innerHTML = ''; $('#g-lives').innerHTML = '';
    boardEl.style.setProperty('--n', sp.n);
    boardEl.style.height = wrapEl.clientWidth - 16 + 'px';
    $('#g-loading').hidden = false;
    getLevel(level).then(function (data) {
      if (G.level !== level || S.level !== level) return;
      var n = data.n, N2 = n * n, i;
      G.n = n; G.reg = data.reg; G.sol = data.sol; G.colors = colorsFor(level, n);
      G.manual = new Uint8Array(N2); G.wrong = new Uint8Array(N2); G.queenAt = new Uint8Array(N2); G.auto = new Uint8Array(N2);
      G.queens = []; G.lives = RULES.lives; G.mistakes = 0; G.aids = false; G.pts = 0; G.shown = new Array(N2).fill('');
      var cur = S.cur;
      if (cur && cur.level === level && typeof cur.m === 'string' && cur.m.length === N2) {
        for (i = 0; i < N2; i++) { if (cur.m.charAt(i) === '1') G.manual[i] = 1; else if (cur.m.charAt(i) === '2') G.wrong[i] = 1; }
        (cur.q || []).forEach(function (q) { if (data.sol[(q / n) | 0] === q % n && !G.queenAt[q]) { G.queenAt[q] = 1; G.queens.push(q); } });
        G.lives = Math.max(1, Math.min(RULES.lives, cur.lives | 0)); G.mistakes = cur.mistakes | 0; G.aids = !!cur.aids; G.pts = cur.pts | 0;
      }
      buildBoard();
      G.loading = false;
      $('#g-loading').hidden = true;
      boardEl.style.height = '';
      recompute(); renderGame();
      getLevel(level + 1);   // nächstes Level schon im Hintergrund bauen
    });
  }
  function buildBoard() {
    var n = G.n, reg = G.reg, html = '';
    var gap = n <= 8 ? 4 : n <= 12 ? 3 : 2, rad = n <= 8 ? 8 : n <= 12 ? 6 : 4, edge = n <= 12 ? '2px' : '1.5px';
    boardEl.style.setProperty('--n', n); boardEl.style.setProperty('--gap', gap + 'px'); boardEl.style.setProperty('--rad', rad + 'px');
    for (var i = 0; i < n * n; i++) {
      var r = (i / n) | 0, c = i % n, R = reg[i], col = G.colors[R], st = 'background:' + col + ';';
      if (r > 0 && reg[i - n] !== R) st += '--et:' + edge + ';';
      if (r < n - 1 && reg[i + n] !== R) st += '--eb:' + edge + ';';
      if (c > 0 && reg[i - 1] !== R) st += '--el:' + edge + ';';
      if (c < n - 1 && reg[i + 1] !== R) st += '--er:' + edge + ';';
      html += '<button class="cell' + (DARK[col] ? ' darkc' : '') + '" data-i="' + i + '" style="' + st + '" aria-label="Zeile ' + (r + 1) + ', Spalte ' + (c + 1) + '"></button>';
    }
    boardEl.innerHTML = html;
    G.cells = Array.prototype.slice.call(boardEl.children);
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
  function stateOf(i) { return G.queenAt[i] ? 'q' : G.wrong[i] ? 'w' : G.manual[i] ? 'm' : ''; }
  function renderGame() {
    var n = G.n, i;
    for (i = 0; i < n * n; i++) {
      var st = stateOf(i), kind = st === 'q' ? 'q' : st === 'w' ? 'bad' : st === 'm' ? 'x' : '';
      if (G.shown[i] !== kind) {
        G.shown[i] = kind;
        var el = G.cells[i];
        el.classList.toggle('q', kind === 'q'); el.classList.toggle('x', kind === 'x'); el.classList.toggle('bad', kind === 'bad');
        el.innerHTML = kind === 'q' ? icon('i-panda') : kind ? icon('i-x') : '';
      }
    }
    var hs = Math.max(12, Math.min(30, Math.floor((wrapEl.clientWidth - (n - 1) * 3) / n)));
    var heads = $('#g-heads'), html = '';
    heads.style.setProperty('--hs', hs + 'px');
    for (i = 0; i < n; i++) html += G.regDone[i] ? icon('i-panda') : '<svg style="fill:' + G.colors[i] + '"><use href="#i-head"/></svg>';
    heads.innerHTML = html;
    heads.setAttribute('aria-label', G.queens.length + ' von ' + n + ' Farben fertig');
    var lives = '';
    for (i = 0; i < RULES.lives; i++) lives += icon(i < G.lives ? 'i-heart' : 'i-heart-off');
    $('#g-lives').innerHTML = lives;
    $('#g-lives').setAttribute('aria-label', G.lives + ' Leben übrig');
    $('#g-points').textContent = fmt(G.pts);
  }
  function clearHint() {
    if (!G.hint) return;
    G.hint = null;
    $('#g-tip').hidden = true;
    G.cells.forEach(function (c) { c.classList.remove('focus', 'target'); });
  }
  function setManual(i, v, batch) {
    if (G.manual[i] === v) return;
    if (batch) { batch.cells.push(i); batch.was.push(G.manual[i]); }
    G.manual[i] = v;
  }
  function placeQueen(i, byPlayer) {
    G.manual[i] = 0; G.wrong[i] = 0; G.queenAt[i] = 1; G.queens.push(i);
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
    setTimeout(function () { cellEl.classList.remove('glow'); }, 800);
    if (G.queens.length === G.n) { G.won = true; setTimeout(win, 420); }
  }
  function mistake(i) {
    G.manual[i] = 0; G.wrong[i] = 1; G.lives--; G.mistakes++; G.combo = 0;
    sounds.bad(); vibe([70, 60, 110]);
    renderGame();
    var el = G.cells[i];
    el.classList.remove('wrong'); void el.offsetWidth; el.classList.add('wrong');
    if (G.lives <= 0) {
      if (S.extra > 0) {
        S.extra--; G.lives = 1;
        enqueue({ t: 'use', item: 'life' });
        toast('Extra-Leben eingesetzt');
        renderGame(); renderAll();
      } else {
        persistCur();
        setTimeout(function () { openModal('m-fail'); }, 450);
        return;
      }
    } else toast('Falsch! Noch ' + G.lives + (G.lives === 1 ? ' Leben' : ' Leben'));
    persistCur();
  }
  function tryPanda(i) {
    if (G.sol[(i / G.n) | 0] === i % G.n) placeQueen(i, true); else mistake(i);
  }
  function retry() {
    G.manual.fill(0); G.wrong.fill(0); G.queenAt.fill(0); G.queens = []; G.lives = RULES.lives; G.pts = 0; G.undo = []; G.combo = 0;
    clearHint(); recompute(); renderGame(); persistCur(); closeModals();
  }
  function win() {
    var sp = G.sp, rw = E.reward(sp, G.mistakes, G.aids);
    S.coins += rw.total; S.solved++; S.points += G.pts;
    if (sp.iq > S.bestIQ) S.bestIQ = sp.iq;
    S.queue.push({ t: 'complete', level: G.level, sol: G.sol, mistakes: G.mistakes, aids: G.aids, pts: G.pts });
    S.level = G.level + 1; S.cur = null;
    save(); syncSoon();
    var next = E.spec(S.level);
    $('#w-sub').textContent = 'Level ' + G.level + ' · ' + (sp.boss ? 'Boss · ' : '') + sp.tierName + ' · IQ ' + sp.iq;
    var stars = G.mistakes === 0 ? 3 : G.mistakes <= 2 ? 2 : 1, sh = '';
    for (var i = 0; i < stars; i++) sh += icon('i-star');
    $('#w-stars').innerHTML = sh;
    var lines = '<div><span>Lohn für „' + sp.tierName + '“' + (sp.boss ? ' (Boss ×2)' : '') + '</span><b>+' + rw.base + '</b></div>';
    if (rw.clean) lines += '<div><span>Keine Fehler</span><b>+' + rw.clean + '</b></div>';
    if (rw.noAid) lines += '<div><span>Ohne Joker und Tipp</span><b>+' + rw.noAid + '</b></div>';
    if (rw.penalty) lines += '<div><span>Verlorene Leben</span><b>−' + rw.penalty + '</b></div>';
    lines += '<div class="total"><span>Coins</span><b>+' + rw.total + '</b></div>';
    $('#w-sums').innerHTML = lines;
    $('#b-next').textContent = 'Weiter zu Level ' + next.level + ' · ' + (next.boss ? 'Boss' : next.tierName);
    sounds.win(); vibe([30, 40, 30, 40, 80]); confetti();
    renderAll();
    openModal('m-win');
  }
  function useJoker() {
    if (G.loading || G.won) return;
    if (S.jokers <= 0) { toast('Keine Joker mehr. Im Shop gibt es neue.'); return; }
    var open = [];
    for (var r = 0; r < G.n; r++) if (!G.queenAt[r * G.n + G.sol[r]]) open.push(r * G.n + G.sol[r]);
    if (!open.length) return;
    S.jokers--; G.aids = true;
    enqueue({ t: 'use', item: 'joker' });
    clearHint();
    placeQueen(open[Math.floor(Math.random() * open.length)], false);
    renderAll();
  }
  function useHint() {
    if (G.loading || G.won) return;
    if (G.hint) { $('#g-tip').hidden = false; return; }
    var open = [];
    for (var k = 0; k < G.n * G.n; k++) if (G.auto[k] && !stateOf(k)) open.push(k);
    if (open.length) {
      G.hint = { place: -1, elim: open, unfix: [], focus: [], free: true };
      open.forEach(function (c) { G.cells[c].classList.add('target'); });
      $('#g-tip-text').textContent = 'Gratis-Tipp: Auf den blinkenden Feldern kann kein Panda mehr sitzen. Sie liegen in derselben Zeile, Spalte oder Farbe wie ein Panda oder direkt daneben.';
      $('#g-tip').hidden = false;
      return;
    }
    if (S.hints <= 0) { toast('Keine Tipps mehr. Im Shop gibt es neue.'); return; }
    var blocked = new Uint8Array(G.n * G.n);
    for (var i = 0; i < blocked.length; i++) blocked[i] = G.manual[i] || G.wrong[i] ? 1 : 0;
    var h = E.hint(G.n, G.reg, G.sol, blocked, G.queens);
    if (!h) return;
    S.hints--; G.aids = true;
    enqueue({ t: 'use', item: 'hint' });
    G.hint = h;
    h.focus.forEach(function (c) { G.cells[c].classList.add('focus'); });
    (h.place >= 0 ? [h.place] : h.elim.concat(h.unfix)).forEach(function (c) { G.cells[c].classList.add('target'); });
    $('#g-tip-text').textContent = h.text;
    $('#g-tip').hidden = false;
    persistCur(); renderAll();
  }
  function applyHint() {
    var h = G.hint;
    if (!h) return;
    clearHint();
    if (h.place >= 0) { placeQueen(h.place, false); return; }
    var batch = { cells: [], was: [] };
    h.elim.forEach(function (c) { if (!stateOf(c)) setManual(c, 1, batch); });
    h.unfix.forEach(function (c) { setManual(c, 0, batch); });
    if (batch.cells.length) G.undo.push(batch);
    sounds.x(); renderGame(); persistCur();
  }
  function undo() {
    if (G.loading || G.won) return;
    var b = G.undo.pop();
    if (!b) { toast('Nichts zum Zurücknehmen'); return; }
    clearHint();
    for (var i = 0; i < b.cells.length; i++) if (!G.queenAt[b.cells[i]] && !G.wrong[b.cells[i]]) G.manual[b.cells[i]] = b.was[i];
    renderGame(); persistCur();
  }
  function askSkip() {
    if (G.loading || G.won) return;
    var cost = G.sp.skipCost, after = S.coins - cost, ok = after >= RULES.debtLimit;
    $('#skip-text').textContent = ok
      ? 'Das kostet ' + cost + ' Coins. Danach hast du ' + fmt(after) + ' Coins.'
      : 'Das kostet ' + cost + ' Coins, aber dein Kontostand darf nicht unter ' + fmt(RULES.debtLimit) + ' fallen. Löse erst wieder ein Level.';
    $('#b-skip-yes').disabled = !ok;
    openModal('m-skip');
  }
  function doSkip() {
    var cost = G.sp.skipCost;
    if (S.coins - cost < RULES.debtLimit) return;
    S.coins -= cost;
    S.queue.push({ t: 'skip', level: G.level });
    S.level = G.level + 1; S.cur = null;
    save(); syncSoon(); renderAll();
    startGame();
  }

  // ---------- Tippen und Wischen auf dem Feld ----------
  var drag = null, lastTap = null, DOUBLE_MS = 320;
  function cellAt(x, y) {
    var el = document.elementFromPoint(x, y);
    if (!el || !el.classList || !el.classList.contains('cell')) return -1;
    return Number(el.getAttribute('data-i'));
  }
  // Ein Tipp ohne Wischen: X an oder aus. Zwei Tipps kurz hintereinander auf dasselbe Feld: Panda.
  function finishTap(i, undoLen) {
    var now = Date.now();
    if (lastTap && lastTap.i === i && now - lastTap.t < DOUBLE_MS) {
      var before = lastTap.undoLen;
      lastTap = null;
      if (G.queenAt[i] || G.wrong[i]) return;
      G.undo.length = Math.min(G.undo.length, before);
      G.manual[i] = 0;
      tryPanda(i);
      return;
    }
    lastTap = { i: i, t: now, undoLen: undoLen };
    persistCur();
  }
  boardEl.addEventListener('pointerdown', function (e) {
    if (G.loading || G.won || !G.n) return;
    var i = cellAt(e.clientX, e.clientY);
    if (i < 0) return;
    if (G.zoom) { drag = { zoom: true, start: i, x: e.clientX, y: e.clientY, undoLen: G.undo.length }; return; }
    e.preventDefault();
    clearHint();
    try { boardEl.setPointerCapture(e.pointerId); } catch (err) { /* ok */ }
    var st = stateOf(i);
    drag = { start: i, last: i, moved: false, undoLen: G.undo.length,
      mode: st === '' ? 'mark' : st === 'm' ? 'pending' : 'none', batch: { cells: [], was: [] } };
    if (drag.mode === 'mark') { setManual(i, 1, drag.batch); sounds.x(); renderGame(); }
  });
  boardEl.addEventListener('pointermove', function (e) {
    if (!drag || drag.zoom) return;
    var j = cellAt(e.clientX, e.clientY);
    if (j < 0 || j === drag.last) return;
    drag.moved = true; drag.last = j; lastTap = null;
    if (drag.mode === 'pending') { drag.mode = 'erase'; setManual(drag.start, 0, drag.batch); }
    if (drag.mode === 'none') drag.mode = 'mark';
    if (drag.mode === 'mark' && stateOf(j) === '') { setManual(j, 1, drag.batch); sounds.x(); }
    else if (drag.mode === 'erase' && stateOf(j) === 'm') setManual(j, 0, drag.batch);
    renderGame();
  });
  function endDrag(e, cancelled) {
    var d = drag; drag = null;
    if (!d || G.won) return;
    if (d.zoom) {
      if (cancelled || Math.abs(e.clientX - d.x) > 10 || Math.abs(e.clientY - d.y) > 10) { lastTap = null; return; }
      clearHint();
      var st = stateOf(d.start), b = { cells: [], was: [] };
      if (st === '') { setManual(d.start, 1, b); sounds.x(); }
      else if (st === 'm') setManual(d.start, 0, b);
      if (b.cells.length) G.undo.push(b);
      renderGame();
      finishTap(d.start, d.undoLen);
      return;
    }
    if (!cancelled && !d.moved && d.mode === 'pending') setManual(d.start, 0, d.batch);
    if (d.batch.cells.length) G.undo.push(d.batch);
    renderGame();
    if (cancelled || d.moved) { lastTap = null; persistCur(); return; }
    finishTap(d.start, d.undoLen);
  }
  boardEl.addEventListener('pointerup', function (e) { endDrag(e, false); });
  boardEl.addEventListener('pointercancel', function (e) { endDrag(e, true); });
  boardEl.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  // ---------- Fenster und Knöpfe ----------
  function openModal(id) { $('#' + id).hidden = false; }
  function closeModals() { $$('.modal').forEach(function (m) { m.hidden = true; }); }
  $$('[data-close]').forEach(function (b) { b.addEventListener('click', closeModals); });
  $$('.modal').forEach(function (m) {
    m.addEventListener('click', function (e) { if (e.target === m && m.id !== 'm-win' && m.id !== 'm-fail') m.hidden = true; });
  });
  function goHome() { persistCur(); closeModals(); show('s-home'); renderAll(); sync(); }
  $('#b-start').addEventListener('click', startGame);
  $('#b-home').addEventListener('click', goHome);
  $('#b-shop').addEventListener('click', function () { renderShop(); openModal('m-shop'); });
  $('#b-win-shop').addEventListener('click', function () { renderShop(); openModal('m-shop'); });
  $('#b-settings').addEventListener('click', function () { renderSettings(); show('s-settings'); });
  $('#b-set-back').addEventListener('click', function () { show('s-home'); renderAll(); });
  $('#b-next').addEventListener('click', startGame);
  $('#b-retry').addEventListener('click', retry);
  $('#b-fail-skip').addEventListener('click', function () { closeModals(); askSkip(); if ($('#b-skip-yes').disabled) $('#m-fail').hidden = false; });
  $('#b-skip-yes').addEventListener('click', doSkip);
  $('#m-skip').querySelector('[data-close]').addEventListener('click', function () { if (G.lives <= 0 && !G.won) $('#m-fail').hidden = false; });
  $('#b-help').addEventListener('click', function () { openModal('m-help'); });
  $('#b-zoom').addEventListener('click', function () {
    G.zoom = !G.zoom;
    wrapEl.classList.toggle('zoomed', G.zoom); $('#b-zoom').classList.toggle('on', G.zoom);
    toast(G.zoom ? 'Vergrößert: Ziehen verschiebt das Feld, Tippen setzt X, Doppeltipp einen Panda' : 'Normale Ansicht');
  });
  $('#t-joker').addEventListener('click', useJoker);
  $('#t-hint').addEventListener('click', useHint);
  $('#t-undo').addEventListener('click', undo);
  $('#t-skip').addEventListener('click', askSkip);
  $('#b-tip-apply').addEventListener('click', applyHint);
  $('#shop-list').addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-buy]') : null;
    if (b) buy(b.getAttribute('data-buy'));
  });
  function saveName() {
    var v = $('#in-name').value.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
    $('#in-name').blur();
    if (!v || v === S.name) { $('#in-name').value = S.name; return; }
    S.name = v;
    enqueue({ t: 'name', name: v });
    renderAll();
    toast('Name gespeichert');
  }
  $('#b-name').addEventListener('click', saveName);
  $('#in-name').addEventListener('keydown', function (e) { if (e.key === 'Enter') saveName(); });
  $('#b-login').addEventListener('click', login);
  $('#in-uid').addEventListener('keydown', function (e) { if (e.key === 'Enter') login(); });
  $('#b-new-acc').addEventListener('click', function () {
    var id = newId();
    accounts.push({ id: id, name: '', level: 1 });
    switchTo(id);
  });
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
    if (key === 'sound') sounds.place(); else vibe(30);
  }
  $('#sw-sound').addEventListener('click', function () { toggle('sound', this); });
  $('#sw-vibe').addEventListener('click', function () { toggle('vibe', this); });

  window.addEventListener('online', sync);
  window.addEventListener('resize', function () { if (!$('#s-game').hidden && G.n && !G.loading) renderGame(); });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) persistCur(); else sync();
  });
  setInterval(function () { if (!document.hidden && !$('#s-home').hidden) sync(); }, 60000);
  document.addEventListener('gesturestart', function (e) { e.preventDefault(); });

  // ---------- Start ----------
  renderAll();
  show('s-home');
  sync();
  getLevel(S.level);
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('/sw.js').catch(function () { /* ohne Offline-Modus */ }); });
  }
})();
