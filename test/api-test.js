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
  r = await call(sync, { id: A, create: true, name: '  <b>Justin</b>  ' });
  assert.equal(r.code, 200); assert.equal(r.json.state.level, 1); assert.equal(r.json.state.name, 'bJustin/b'); assert.equal(r.json.state.jokers, 3);
  // falsche Lösung wird abgelehnt
  r = await call(sync, { id: A, events: [{ t: 'complete', level: 1, sol: [0, 1, 2, 3, 4], mistakes: 0, aids: false }] });
  assert.deepEqual(r.json.results, [false]); assert.equal(r.json.state.level, 1);
  // richtige Lösung: Level 1 und 2 in einem Rutsch, dann Skip, Kauf, Name
  const ev = [1, 2].map((lv) => ({ t: 'complete', level: lv, sol: E.generate(lv).sol, mistakes: 0, aids: false, pts: 500 }));
  r = await call(sync, { id: A, events: ev.concat([{ t: 'skip', level: 3 }, { t: 'buy', item: 'pack' }, { t: 'use', item: 'hint' }, { t: 'name', name: 'Justin' }]) });
  assert.deepEqual(r.json.results, [true, true, true, false, true, true]);
  const pay = E.reward(E.spec(1), 0, false).total + E.reward(E.spec(2), 0, false).total; // Skip kam aus dem Vorrat
  assert.equal(r.json.state.level, 4); assert.equal(r.json.state.coins, pay); assert.equal(r.json.state.skips, 0); assert.equal(r.json.state.hints, 2); assert.equal(r.json.state.name, 'Justin');
  // Skip ohne Vorrat nur mit genug Coins, nie ins Minus
  let skips = 0;
  for (let i = 0; i < 12; i++) { const s = await call(sync, { id: A, events: [{ t: 'skip', level: 4 + skips }] }); if (s.json.results[0]) skips++; }
  r = await call(sync, { id: A, events: [] });
  assert.ok(r.json.state.coins >= 0, 'kein Minus'); assert.ok(skips < 12);
  // zweites Konto, Bestenliste
  await call(sync, { id: B, create: true, name: 'Mara' });
  r = await call(board, { id: B });
  assert.equal(r.json.total, 2); assert.equal(r.json.top[0].name, 'Justin'); assert.equal(r.json.top[1].me, true); assert.equal(r.json.rank, 2);
  assert.ok(!JSON.stringify(r.json).includes('PANDA-'), 'keine User-ID in der Bestenliste');
  // anderes Gerät meldet sich mit der ID an und bekommt denselben Stand
  r = await call(sync, { id: A, events: [] }); assert.equal(r.json.state.level, 4 + skips);
  // Konto löschen: weg vom Server und aus der Bestenliste
  const del = require('../api/delete.js');
  r = await call(del, { id: B }); assert.equal(r.json.deleted, true);
  r = await call(sync, { id: B, events: [] }); assert.equal(r.code, 404);
  r = await call(board, {}); assert.equal(r.json.total, 1); assert.ok(!r.json.top.some((t) => t.name === 'Mara'));
  r = await call(sync, { id: A, events: [] });
  // Name ändern: sofort in der Bestenliste
  await call(sync, { id: A, events: [{ t: 'name', name: 'Justin F' }] });
  r = await call(board, {}); assert.equal(r.json.top[0].name, 'Justin F');
  // 30 Tage inaktiv: vom Server weg, mit unterschriebener Kopie vom Gerät wieder da
  const snapRes = await call(sync, { id: A, events: [] });
  const lvl = snapRes.json.state.level, restore = { snap: snapRes.json.snap, sig: snapRes.json.sig };
  const L = require('../server/logic'), store = require('../server/store');
  await store.exec([['ZADD', 'seen', String(Date.now() - 31 * 864e5), L.pubOf(A)]]);
  assert.equal(await L.sweep(store), 1);
  r = await call(board, {}); assert.ok(!r.json.top.some((t) => t.name === 'Justin F'), 'nach 30 Tagen nicht mehr in der Liste');
  r = await call(sync, { id: A, events: [] }); assert.equal(r.code, 404);
  const fake = { snap: Object.assign({}, restore.snap, { level: 9999 }), sig: restore.sig };
  r = await call(sync, { id: A, create: true, name: 'X', restore: fake, events: [] }); assert.equal(r.json.state.level, 1, 'gefälschte Kopie wird nicht angenommen');
  await call(del, { id: A });
  r = await call(sync, { id: A, create: true, name: 'X', restore, events: [] });
  assert.equal(r.json.restored, true); assert.equal(r.json.state.level, lvl); assert.equal(r.json.state.name, 'Justin F');
  console.log('API-Tests bestanden. Level', r.json.state.level, 'Coins', r.json.state.coins, 'Skips', skips);
})().catch((e) => { console.error('FEHLER', e); process.exit(1); });
