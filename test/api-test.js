'use strict';
// Prüft Konten, Ereignisse und Bestenliste gegen den Speicher im Arbeitsspeicher.
process.env.PANDOKU_DEV_MEMORY = '1';
const E = require('../public/js/engine.js');
const sync = require('../api/sync.js'), board = require('../api/leaderboard.js');
const assert = require('assert');
function call(handler, body) {
  return new Promise((resolve) => {
    const res = { headers: {}, setHeader() {}, end(s) { resolve({ code: this.statusCode, json: JSON.parse(s) }); } };
    handler({ method: 'POST', body }, res);
  });
}
(async () => {
  const A = 'PANDA-AAAA-BBBB-CCCC', B = 'PANDA-DDDD-EEEE-FFFF';
  let r = await call(sync, { id: 'x' }); assert.equal(r.code, 400);
  r = await call(sync, { id: A, events: [] }); assert.equal(r.code, 404, 'unbekannte ID ohne create');
  r = await call(sync, { id: A, create: true, consent: true, name: '  <b>Justin</b>  ' });
  assert.equal(r.code, 200); assert.equal(r.json.state.level, 1); assert.equal(r.json.state.name, 'bJustin/b'); assert.equal(r.json.state.jokers, 3);
  // falsche Lösung wird abgelehnt
  r = await call(sync, { id: A, events: [{ t: 'complete', level: 1, sol: [0, 1, 2, 3, 4], mistakes: 0, aids: false }] });
  assert.deepEqual(r.json.results, [false]); assert.equal(r.json.state.level, 1);
  // falscher Fingerabdruck (anderes Level als bei allen anderen) wird abgelehnt
  const g1 = E.generate(1);
  r = await call(sync, { id: A, events: [{ t: 'complete', level: 1, sol: g1.sol, fp: 'deadbeef', v: E.VERSION, mistakes: 0, aids: false }] });
  assert.deepEqual(r.json.results, [false], 'fremdes Level abgelehnt'); assert.equal(r.json.state.level, 1);
  // richtige Lösung: Level 1 und 2 in einem Rutsch, dann Skip, Kauf, Name
  const ev = [1, 2].map((lv) => { const g = E.generate(lv); return { t: 'complete', level: lv, sol: g.sol, fp: E.fingerprint(g.n, g.reg, g.givens), v: E.VERSION, mistakes: 0, aids: false, pts: 500 }; });
  r = await call(sync, { id: A, events: ev.concat([{ t: 'skip', level: 3 }, { t: 'buy', item: 'pack' }, { t: 'use', item: 'hint' }, { t: 'name', name: 'Justin' }]) });
  assert.deepEqual(r.json.results, [true, true, true, false, true, true]);
  // gleiche Rechnung wie der Server: zwei Level, Skip, Tipp benutzt, dann Erfolge auszahlen
  const mirror = { coins: 0, level: 1, solved: 0 };
  [1, 2].forEach((lv) => { mirror.solved++; E.progress(mirror, lv, 0, false); if (E.spec(lv).iq > (mirror.bestIQ || 0)) mirror.bestIQ = E.spec(lv).iq; mirror.level++; });
  E.breakStreak(mirror); mirror.level++; mirror.hintsUsed = 1;
  E.claimAchievements(mirror);
  const pay = mirror.coins;
  assert.ok(String(mirror.ach).includes(',s1,') && String(mirror.ach).includes(',tip1,'), 'Erfolge ausgezahlt');
  assert.ok(E.streakBonus(2) > 0);
  assert.equal(r.json.state.level, 4); assert.equal(r.json.state.coins, pay); assert.equal(r.json.state.ach, mirror.ach); assert.equal(r.json.state.skips, 0); assert.equal(r.json.state.hints, 2); assert.equal(r.json.state.name, 'Justin');
  // Skip ohne Vorrat nur mit genug Coins, nie ins Minus
  let skips = 0;
  for (let i = 0; i < 12; i++) { const s = await call(sync, { id: A, events: [{ t: 'skip', level: 4 + skips }] }); if (s.json.results[0]) skips++; }
  r = await call(sync, { id: A, events: [] });
  assert.ok(r.json.state.coins >= 0, 'kein Minus'); assert.ok(skips < 12);
  assert.equal(r.json.state.streak, 0, 'Skip beendet die Serie'); assert.equal(r.json.state.bestStreak, 2);
  assert.equal(r.json.state.earned, mirror.coins, 'verdiente Coins gezählt'); assert.equal(r.json.state.skipped, 1);
  // Namen sind eindeutig, auch bei anderer Groß-/Kleinschreibung
  const nameApi = require('../api/name.js');
  r = await call(nameApi, { id: B, name: 'JUSTIN' }); assert.equal(r.json.ok, false); assert.equal(r.json.error, 'name_taken');
  r = await call(nameApi, { id: B, name: 'Mara' }); assert.equal(r.json.ok, true);
  r = await call(nameApi, { id: B, name: 'Eine viel zu lange Zeile' }); assert.equal(r.json.name, 'Eine viel');
  r = await call(nameApi, { id: B, name: 'Mara' }); assert.equal(r.json.ok, true, 'eigener Name bleibt erlaubt');
  // zweites Konto, Bestenliste
  await call(sync, { id: B, create: true, consent: true, name: 'Mara' });
  r = await call(sync, { id: B, events: [{ t: 'name', name: 'justin' }] });
  assert.deepEqual(r.json.results, [false]); assert.equal(r.json.state.name, 'Mara', 'vergebener Name wird abgelehnt');
  // Verloren: zählt in der Statistik und beendet die Serie
  r = await call(sync, { id: B, events: [{ t: 'fail', level: 1 }, { t: 'fail', level: 7 }] });
  assert.deepEqual(r.json.results, [true, false]); assert.equal(r.json.state.fails, 1); assert.equal(r.json.state.mistakesTotal, 3);
  // Spielzeit: nie mehr als wirklich vergangen ist
  r = await call(sync, { id: B, events: [{ t: 'time', s: 60 }, { t: 'time', s: 50000 }] });
  assert.ok(r.json.state.playtime >= 60 && r.json.state.playtime < 400, 'Spielzeit begrenzt: ' + r.json.state.playtime);
  // Neue Konten stehen erst nach dem Eintragen in der Bestenliste
  r = await call(board, { id: B }); assert.equal(r.json.total, 0, 'niemand automatisch drin'); assert.equal(r.json.rank, null);
  r = await call(sync, { id: B, events: [{ t: 'board', on: true }] }); assert.equal(r.json.state.lb, true); assert.equal(r.json.rank, 1);
  r = await call(sync, { id: A, events: [{ t: 'board', on: true }] }); assert.deepEqual(r.json.results, [true]);
  r = await call(sync, { id: A, events: [{ t: 'board', on: true }] }); assert.deepEqual(r.json.results, [false], 'schon drin');
  r = await call(board, { id: B });
  assert.equal(r.json.total, 2); assert.equal(r.json.top[0].name, 'Justin'); assert.equal(r.json.top[1].me, true); assert.equal(r.json.rank, 2);
  assert.ok(!JSON.stringify(r.json).includes('PANDA-'), 'keine User-ID in der Bestenliste');
  assert.equal(r.json.top[0].solved, 2); assert.ok(r.json.top[1].time >= 60); assert.ok(r.json.top[0].ach >= 1);
  // anderes Gerät meldet sich mit der ID an und bekommt denselben Stand
  r = await call(sync, { id: A, events: [] }); assert.equal(r.json.state.level, 4 + skips);
  // Konto löschen: weg vom Server und aus der Bestenliste
  const del = require('../api/delete.js');
  r = await call(del, { id: B }); assert.equal(r.json.deleted, true);
  r = await call(sync, { id: B, create: true, consent: true, name: 'Mara', events: [] }); assert.equal(r.code, 410, 'selbst gelöscht bleibt gelöscht');
  r = await call(board, {}); assert.equal(r.json.total, 1); assert.ok(!r.json.top.some((t) => t.name === 'Mara'));
  r = await call(sync, { id: A, events: [] });
  // Name ändern: sofort in der Bestenliste; der alte Name wird frei, Maras Name nach dem Löschen auch
  await call(sync, { id: A, events: [{ t: 'name', name: 'Justin F' }] });
  r = await call(board, {}); assert.equal(r.json.top[0].name, 'Justin F');
  r = await call(nameApi, { id: 'PANDA-RRRR-SSSS-TTTT', name: 'Justin' }); assert.equal(r.json.ok, true, 'alter Name ist frei');
  r = await call(nameApi, { id: 'PANDA-GGGG-HHHH-JJJJ', name: 'mara' }); assert.equal(r.json.ok, true, 'gelöschtes Konto gibt Namen frei');
  // 30 Tage inaktiv: vom Server weg, mit unterschriebener Kopie vom Gerät wieder da
  const snapRes = await call(sync, { id: A, events: [] });
  const lvl = snapRes.json.state.level, restore = { snap: snapRes.json.snap, sig: snapRes.json.sig };
  const L = require('../server/logic'), store = require('../server/store');
  await store.exec([['ZADD', 'seen', String(Date.now() - 31 * 864e5), L.pubOf(A)]]);
  assert.equal(await L.sweep(store), 1);
  r = await call(board, {}); assert.ok(!r.json.top.some((t) => t.name === 'Justin F'), 'nach 30 Tagen nicht mehr in der Liste');
  r = await call(sync, { id: A, events: [] }); assert.equal(r.code, 404);
  const fake = { snap: Object.assign({}, restore.snap, { level: 9999 }), sig: restore.sig };
  r = await call(sync, { id: A, create: true, consent: true, name: 'X', restore: fake, events: [] }); assert.equal(r.json.state.level, 1, 'gefälschte Kopie wird nicht angenommen');
  await store.exec([['DEL', 'u:' + L.pubOf(A)], ['ZREM', 'lb', L.pubOf(A)], ['ZREM', 'seen', L.pubOf(A)]]);   // wie nach 30 Tagen weg (nicht gelöscht)
  r = await call(sync, { id: A, create: true, consent: true, name: 'X', restore, events: [] });
  assert.equal(r.json.restored, true); assert.equal(r.json.state.level, lvl); assert.equal(r.json.state.name, 'Justin F');
  // Admin: falscher Code abgelehnt; Liste, Bearbeiten, neue User-ID, Löschen
  const admin = require('../api/admin.js');
  process.env.PANDOKU_ADMIN_CODE = 'ADMIN-TEST-TEST';
  r = await call(admin, { code: 'ADMIN-FALSCH', action: 'list' }); assert.equal(r.code, 403);
  await call(sync, { id: 'PANDA-KKKK-LLLL-MMMM', create: true, consent: true, name: 'Vergessen', events: [] });
  r = await call(admin, { code: 'admin-test-test', action: 'list' }); assert.equal(r.code, 200);
  const lost = r.json.users.find((u) => u.name === 'Vergessen'); assert.ok(lost && !JSON.stringify(r.json).includes('PANDA-'));
  r = await call(admin, { code: 'ADMIN-TEST-TEST', action: 'update', pub: lost.pub, fields: { name: 'Justin F', coins: 999 } }); assert.equal(r.json.ok, false, 'vergebener Name');
  r = await call(admin, { code: 'ADMIN-TEST-TEST', action: 'update', pub: lost.pub, fields: { name: 'Wieder', coins: 999, level: 12, jokers: 7, minutes: 90, solved: 11, bestStreak: 9, bestIQ: 150 } });
  assert.equal(r.json.user.solved, 11); assert.equal(r.json.user.bestStreak, 9); assert.equal(r.json.user.bestIQ, 150); assert.equal(r.json.user.coins, 999); assert.equal(r.json.user.level, 12); assert.equal(r.json.user.playtime, 5400);
  const check = require('../api/check.js');
  r = await call(check, { id: 'PANDA-KKKK-LLLL-MMMM' }); assert.equal(r.code, 200); assert.equal(r.json.rev, 1, 'Admin-Änderung sofort sichtbar');
  r = await call(admin, { code: 'ADMIN-TEST-TEST', action: 'rekey', pub: lost.pub }); const nid = r.json.id; assert.ok(/^PANDA-/.test(nid));
  r = await call(sync, { id: nid, events: [] }); assert.equal(r.json.state.name, 'Wieder'); assert.equal(r.json.state.level, 12); assert.equal(r.json.state.jokers, 7);
  r = await call(sync, { id: 'PANDA-KKKK-LLLL-MMMM', create: true, consent: true, name: 'Alt', events: [] }); assert.equal(r.code, 410, 'alte ID gilt nicht mehr');
  r = await call(nameApi, { id: 'PANDA-NNNN-PPPP-QQQQ', name: 'Wieder' }); assert.equal(r.json.ok, false, 'Name gehört der neuen ID');
  r = await call(admin, { code: 'ADMIN-TEST-TEST', action: 'delete', pub: L.pubOf(nid) }); assert.equal(r.json.ok, true);
  r = await call(sync, { id: nid, events: [] }); assert.equal(r.code, 410, 'gelöscht');
  r = await call(check, { id: nid }); assert.equal(r.code, 410, 'Check meldet gelöscht sofort');
  r = await call(check, { id: 'PANDA-KKKK-LLLL-MMMM' }); assert.equal(r.code, 410, 'alte ID nach neuer User-ID abgemeldet');
  r = await call(sync, { id: nid, create: true, consent: true, name: 'Zurück', events: [] }); assert.equal(r.code, 410, 'gelöscht bleibt gelöscht, auch mit create');
  r = await call(board, {}); assert.ok(!r.json.top.some((t) => t.name === 'Zurück' || t.name === 'Wieder'), 'nicht wieder in der Bestenliste');
  r = await call(nameApi, { id: 'PANDA-NNNN-PPPP-QQQQ', name: 'Wieder' }); assert.equal(r.json.ok, true, 'Name nach Löschen frei');
  delete process.env.PANDOKU_ADMIN_CODE;
  // Bambus: kaufen, füttern → 30 Minuten doppelte Coins; zweiter Bambus verlängert; danach wieder normal
  { const E2 = require('../public/js/engine.js');
    const a = L.newUser('Boost'), b = L.newUser('Normal'); a.coins = 700;
    assert.equal(L.applyEvent(a, { t: 'buy', item: 'bamboo' }), true); assert.equal(a.bamboo, 1); assert.equal(a.coins, 400);
    assert.equal(L.applyEvent(a, { t: 'use', item: 'bamboo', at: Date.now() }), true); assert.equal(a.bamboo, 0);
    assert.ok(a.boostUntil - Date.now() > 29 * 60000 && a.boostUntil - Date.now() <= 30 * 60000, '30 Minuten');
    assert.equal(L.applyEvent(a, { t: 'use', item: 'bamboo', at: Date.now() }), false, 'kein Bambus mehr');
    const c0 = a.coins, d0 = b.coins;
    L.applyEvent(a, { t: 'complete', level: 1, canonOk: true, mistakes: 0, at: Date.now() });
    L.applyEvent(b, { t: 'complete', level: 1, canonOk: true, mistakes: 0, at: Date.now() });
    assert.equal(a.coins - c0, 2 * (b.coins - d0), 'doppelte Coins mit Boost');
    const until = a.boostUntil; a.bamboo = 1; L.applyEvent(a, { t: 'use', item: 'bamboo', at: Date.now() }); assert.equal(a.boostUntil, until + 30 * 60000, 'verlängert');
    const keep = a.boostUntil; a.boostUntil = Date.now() - 1000;   // abgelaufen
    const c1 = a.coins; L.applyEvent(a, { t: 'complete', level: 2, canonOk: true, mistakes: 0, at: Date.now() }); a.boostUntil = keep;
    const rw = E2.reward(E2.spec(2), 0, false, a.streak); assert.equal(a.coins - c1, rw.total, 'nach Ablauf wieder normal');
    const snap = L.snapshot(a); assert.equal(snap.v, 7); assert.equal(snap.boostUntil, a.boostUntil);
    const back = L.fromSnapshot('x', { snap, sig: L.sign('x', snap) }); assert.equal(back.boostUntil, a.boostUntil); }
  // Panda-Style: kaufen, anziehen nur mit Gekauftem, im Snapshot erhalten
  { const u = L.newUser('Style'); u.coins = 700;
    assert.equal(L.applyEvent(u, { t: 'look', look: 'w|crown||' }), true); assert.equal(u.look, 'w||||||||||', 'Krone nicht gekauft');
    assert.equal(L.applyEvent(u, { t: 'buy', item: 'cos:crown' }), false, 'zu teuer');
    assert.equal(L.applyEvent(u, { t: 'buy', item: 'cos:cap' }), true); assert.equal(u.coins, 400);
    assert.equal(L.applyEvent(u, { t: 'buy', item: 'cos:cap' }), false, 'schon gekauft');
    assert.equal(L.applyEvent(u, { t: 'buy', item: 'cos:sun' }), true);
    assert.equal(L.applyEvent(u, { t: 'look', look: 'w|cap|sun|' }), true); assert.equal(u.look, 'w|cap:teal|sun:black||||||||');
    assert.equal(L.applyEvent(u, { t: 'look', look: 'm|sun|cap|' }), true); assert.equal(u.look, 'm||||||||||', 'falscher Platz');
    L.applyEvent(u, { t: 'look', look: 'w|cap|sun|' });
    const snap = L.snapshot(u); assert.equal(snap.v, 7);
    const back = L.fromSnapshot('y', { snap, sig: L.sign('y', snap) }); assert.equal(back.look, 'w|cap:teal|sun:black||||||||');
    L.applyEvent(u, { t: 'look', look: 'w|cap:blue|sun:xx||suit:black||' }); assert.equal(u.look, 'w|cap:blue|sun:black||||||||', 'Farbe frei wählbar, Sakko nicht gekauft'); assert.ok(back.cos.includes(',cap,'));
    assert.ok(JSON.parse(L.statsOf(u)).l === 'w|cap:blue|sun:black||||||||'); }
  // Austragen über die Einstellungen; ältere Kopien (vor v7) gelten als eingetragen
  { const u = L.newUser('Raus'); assert.equal(L.listed(u), false); L.applyEvent(u, { t: 'board', on: true }); assert.equal(L.listed(u), true);
    L.applyEvent(u, { t: 'board', on: false }); assert.equal(L.listed(u), false);
    const s7 = L.snapshot(u); assert.equal(L.fromSnapshot('z', { snap: s7, sig: L.sign('z', s7) }).lb, false);
    const s6 = Object.assign({}, s7, { v: 6 }); delete s6.lb; assert.equal(L.listed(L.fromSnapshot('z', { snap: s6, sig: L.sign('z', s6) })), true); }
  r = await call(sync, { id: 'PANDA-OHNE-OHNE-OHNE', create: true, name: 'Ohne', events: [] }); assert.equal(r.code, 403, 'ohne Zustimmung kein Konto');
  // Outfit: fehlende Teile zusammen 20 % günstiger; schon Gekauftes wird nicht nochmal berechnet
  { const E3 = require('../public/js/engine.js'); const u = L.newUser('Set'); u.coins = 5000;
    assert.equal(E3.outfitDeal(u, 'roadman').full, 4250); assert.equal(E3.outfitDeal(u, 'roadman').price, 3400);
    L.applyEvent(u, { t: 'buy', item: 'cos:balaclava' }); assert.equal(E3.outfitDeal(u, 'roadman').price, 3000);
    assert.equal(L.applyEvent(u, { t: 'buy', item: 'set:roadman' }), true); assert.equal(u.coins, 5000 - 500 - 3000); assert.ok(u.cos.includes(',cargo,') && u.cos.includes(',gloves,'));
    assert.equal(L.applyEvent(u, { t: 'buy', item: 'set:roadman' }), false, 'schon komplett'); assert.equal(L.applyEvent(u, { t: 'buy', item: 'set:teufel' }), false, 'zu teuer'); }
  // Geschenke: über den Freundescode finden, schenken, beim Empfänger einsammeln
  { const gift = require('../api/gift.js'), G1 = 'PANDA-GIFT-AAAA-0001', G2 = 'PANDA-GIFT-BBBB-0002';
    let a = await call(sync, { id: G1, create: true, consent: true, name: 'Schenker', events: [] });
    let b = await call(sync, { id: G2, create: true, consent: true, name: 'Glückspilz', events: [] });
    assert.ok(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(b.json.fc)); assert.deepEqual(b.json.gifts, []);
    r = await call(gift, { action: 'lookup', code: b.json.fc.toLowerCase() }); assert.equal(r.json.player.name, 'Glückspilz'); assert.ok(!JSON.stringify(r.json).includes('PANDA-'));
    r = await call(gift, { action: 'lookup', code: 'ZZZZ-ZZZZ' }); assert.equal(r.json.error, 'unknown');
    r = await call(gift, { id: G1, to: b.json.fc, item: 'joker' }); assert.equal(r.json.error, 'coins', 'ohne Coins kein Geschenk');
    r = await call(admin, { code: process.env.PANDOKU_ADMIN_CODE || 'x', action: 'list' });
    process.env.PANDOKU_ADMIN_CODE = 'ADMIN-TEST-TEST';
    r = await call(admin, { code: 'ADMIN-TEST-TEST', action: 'update', pub: L.pubOf(G1), fields: { coins: 1000 } });
    r = await call(gift, { id: G1, to: a.json.fc, item: 'joker' }); assert.equal(r.json.error, 'self');
    r = await call(gift, { id: G1, to: b.json.fc, item: 'joker' }); assert.equal(r.json.ok, true); assert.equal(r.json.coins, 750);
    r = await call(gift, { id: G1, to: b.json.fc, item: 'cos:cap' }); assert.equal(r.json.coins, 450);
    r = await call(gift, { id: G1, to: b.json.fc, item: 'cos:cap' }); assert.equal(r.json.error, 'owned', 'dasselbe Teil nicht doppelt schenken');
    r = await call(gift, { action: 'lookup', code: b.json.fc }); assert.deepEqual(r.json.player.has, ['cap'], 'wartende Geschenke zählen als vorhanden');
    r = await call(gift, { id: G1, to: b.json.fc, item: 'quatsch' }); assert.equal(r.json.error, 'bad_item');
    r = await call(check, { id: G2 }); assert.equal(r.json.gifts, 2);
    b = await call(sync, { id: G2, events: [] }); assert.equal(b.json.gifts.length, 2); assert.equal(b.json.gifts[0].from, 'Schenker'); const j0 = b.json.state.jokers;
    b = await call(sync, { id: G2, events: [], claim: [b.json.gifts[0].gid] }); assert.equal(b.json.state.jokers, j0 + 1); assert.equal(b.json.gifts.length, 1);
    b = await call(sync, { id: G2, events: [], claim: 'all' }); assert.ok(b.json.state.cos.includes(',cap,')); assert.equal(b.json.gifts.length, 0);
    r = await call(gift, { id: G1, to: b.json.fc, item: 'cos:cap' }); assert.equal(r.json.error, 'owned');
    r = await call(gift, { id: G1, to: b.json.fc, items: ['hint', 'quatsch'] }); assert.equal(r.json.error, 'bad_item', 'Korb: alles oder nichts');
    r = await call(gift, { id: G1, to: b.json.fc, items: ['hint', 'hint', 'cos:cap'] }); assert.equal(r.json.error, 'owned');
    r = await call(gift, { id: G1, to: b.json.fc, items: ['hint', 'hint', 'hint', 'hint', 'hint'] }); assert.equal(r.json.error, 'coins', 'Korb teurer als Coins');
    r = await call(gift, { id: G1, to: b.json.fc, items: ['hint', 'hint'] }); assert.equal(r.json.ok, true); assert.equal(r.json.n, 2); assert.equal(r.json.coins, 250);
    b = await call(sync, { id: G2, events: [] }); assert.equal(b.json.gifts.length, 2, 'beide Korb-Geschenke warten');
    b = await call(sync, { id: G2, events: [], claim: 'all' }); assert.equal(b.json.state.jokers, j0 + 1, 'nichts doppelt');
    delete process.env.PANDOKU_ADMIN_CODE; }
  // Tipp-Paket: 400 Coins für 5 Tipps, ohne genug Coins abgelehnt
  { const u = L.newUser('Paket'); u.coins = 450; const h0 = u.hints;
    assert.equal(L.applyEvent(u, { t: 'buy', item: 'hintpack' }), true); assert.equal(u.hints, h0 + 5); assert.equal(u.coins, 50);
    assert.equal(L.applyEvent(u, { t: 'buy', item: 'hintpack' }), false, 'zu wenig Coins'); }
  // Zeitspiel: starten, zu viel melden wird gekappt, Auszahlung, 24 Stunden Sperre
  { const timed = require('../api/timed.js'), T1 = 'PANDA-TIME-AAAA-0001', realNow = Date.now; let r, t = realNow();
    r = await call(sync, { id: T1, create: true, name: 'Zeiti', consent: true, events: [] }); assert.equal(r.json.timed.left, 0); const c0 = r.json.state.coins;
    r = await call(timed, { id: T1, action: 'finish', count: 5 }); assert.equal(r.json.error, 'none', 'ohne Start keine Auszahlung');
    r = await call(timed, { id: T1, action: 'start', mode: 7 }); assert.equal(r.json.error, 'bad_mode');
    try {
      Date.now = () => t;
      r = await call(timed, { id: T1, action: 'start', mode: 2 }); assert.equal(r.json.ok, true); assert.equal(r.json.sec, 120); assert.equal(r.json.day, E.timedDay(t));
      r = await call(timed, { id: T1, action: 'start', mode: 5 }); assert.equal(r.json.error, 'wait', 'nur ein Lauf in 24 Stunden');
      t += 30000;   // nach 30 Sekunden 50 Level melden: höchstens 10 sind möglich
      r = await call(timed, { id: T1, action: 'finish', count: 50, mistakes: 1 }); assert.equal(r.json.ok, true); assert.equal(r.json.count, 10);
      const rw = E.timedReward(2, 10, 1); assert.equal(r.json.reward.total, rw.total); assert.equal(r.json.coins, c0 + rw.total); assert.equal(r.json.record, true);
      r = await call(timed, { id: T1, action: 'finish', count: 5 }); assert.equal(r.json.error, 'none', 'nicht zweimal auszahlen');
      t += 23 * 3600 * 1000; r = await call(timed, { id: T1, action: 'start', mode: 2 }); assert.equal(r.json.error, 'wait');
      t += 3600 * 1000; r = await call(timed, { id: T1, action: 'start', mode: 10 }); assert.equal(r.json.ok, true, 'nach 24 Stunden wieder');
      t += 700 * 1000; r = await call(timed, { id: T1, action: 'finish', count: 12, mistakes: 0 }); assert.equal(r.json.count, 12);
      assert.equal(r.json.reward.total, E.timedReward(10, 12, 0).total); assert.ok(r.json.reward.clean > 0, 'fehlerfrei gibt Bonus');
      r = await call(sync, { id: T1, events: [] }); assert.equal(r.json.timed.best['2'], 10); assert.ok(r.json.timed.left > 0);
    } finally { Date.now = realNow; }
    assert.equal(E.spec(E.timedId(5, 0)).n, 5); assert.equal(E.spec(E.timedId(5, 4)).n, 6); assert.equal(E.spec(E.timedId(5, 20)).n, 7);
    const d = E.generate(E.timedId(E.timedDay(realNow()), 2)); assert.equal(d.n, 5); assert.equal(d.givens.length, 0); }
  console.log('API-Tests bestanden (inklusive Admin).');
})().catch((e) => { console.error('FEHLER', e); process.exit(1); });
