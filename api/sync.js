'use strict';
// Konto laden, anlegen oder wiederherstellen und Spiel-Ereignisse (Level geschafft, Skip, Kauf, Name …) einspielen.
const store = require('../server/store');
const L = require('../server/logic');
const E = require('../public/js/engine.js');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return L.send(res, 405, { error: 'method' });
  if (!store.available()) return L.send(res, 503, { error: 'no_store' });
  const body = await L.readBody(req);
  if (!L.validId(body.id)) return L.send(res, 400, { error: 'bad_id' });
  const pub = L.pubOf(body.id), key = 'u:' + pub, lock = 'lock:' + pub;
  // Gelöschte Konten bleiben gelöscht: auch ein Gerät mit alter Kopie darf sie nicht wieder anlegen
  try { const [gone] = await store.exec([['HGET', 'deleted', pub]]); if (gone) return L.send(res, 410, { error: 'deleted' }); } catch (e) { /* weiter */ }
  const events = (Array.isArray(body.events) ? body.events.slice(0, 40) : []).filter((ev) => ev && typeof ev === 'object');
  // Geschaffte Level mit dem einen, für alle gleichen Level vergleichen (vor der Sperre, große Level brauchen kurz)
  for (const ev of events) {
    delete ev.canonOk;
    if (ev.t !== 'complete') continue;
    try {
      const canon = await L.canonLevel(store, ev.level);
      ev.canonOk = !!canon && L.sameSol(ev.sol, canon.sol) && (!ev.fp || ev.v !== E.VERSION || ev.fp === canon.fp);
    } catch (e) { /* ohne Vergleich: die normale Lösungsprüfung greift */ }
  }
  try {
    const [got] = await store.exec([['SET', lock, '1', 'NX', 'PX', '8000']]);
    if (got === null) return L.send(res, 409, { error: 'busy' });
    try {
      const [raw] = await store.exec([['GET', key]]);
      let user = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : null;
      let created = false, restored = false;
      if (!user) {
        // Nach 30 Tagen ohne Aktivität gelöscht? Dann die unterschriebene Kopie vom Gerät übernehmen.
        user = L.fromSnapshot(pub, body.restore);
        if (user) restored = true;
        else if (body.create) {
          if (body.consent !== true) return L.send(res, 403, { error: 'no_consent' });   // ohne Zustimmung kein Konto
          user = L.newUser(body.name); created = true; user.consentAt = Date.now();
        }
        else return L.send(res, 404, { error: 'unknown_id' });
        // Name schon vergeben (z. B. nach 30 Tagen von jemand anderem genommen)? Dann mit Zahl dahinter.
        const got = await L.claimFree(store, pub, user.name);
        if (got) user.name = got;
      } else {
        const [own] = await store.exec([['HGET', 'nameof', pub]]);
        if (!own) await L.claimName(store, pub, user.name);   // ältere Konten nachtragen
      }
      const results = [];
      for (const ev of events) {
        if (ev && ev.t === 'name') {
          const nm = L.cleanName(ev.name), ok = await L.claimName(store, pub, nm);
          if (ok) user.name = nm;
          results.push(ok);
        } else results.push(L.applyEvent(user, ev));
      }
      // Geschenke: einlösen, was die App einsammeln will, und melden, was noch wartet
      const gkey = 'g:' + pub, claimed = [];
      const [gvals] = await store.exec([['HVALS', gkey]]);
      let gifts = (gvals || []).map((v) => { try { return JSON.parse(v); } catch (e) { return null; } }).filter(Boolean).sort((a, b) => a.at - b.at);
      if (body.claim) {
        const want = Array.isArray(body.claim) ? body.claim.map(String) : null;   // 'all' = alle
        gifts = gifts.filter((g) => { if (want && want.indexOf(String(g.gid)) < 0) return true; if (L.applyGift(user, g)) claimed.push(g.gid); return false; });
      }
      E.claimAchievements(user);   // erreichte Erfolge zahlen ihre Coins aus
      user.updated = Date.now();
      const snap = L.snapshot(user);
      const [, , , , , , , rank, total] = await store.exec([
        ['SET', key, JSON.stringify(user), 'EX', String(L.KEEP_SEC)],
        L.listed(user) ? ['ZADD', 'lb', String(L.scoreOf(user)), pub] : ['ZREM', 'lb', pub],
        ['ZADD', 'all', String(L.scoreOf(user)), pub],
        ['HSET', 'names', pub, user.name],
        ['HSET', 'stats', pub, L.statsOf(user)],
        ['ZADD', 'seen', String(Date.now()), pub],
        ['DEL', lock],
        ['ZREVRANK', 'lb', pub],
        ['ZCARD', 'lb'],
        ['HSETNX', 'fcode', L.codeKey(pub), pub]
      ].concat(claimed.map((gid) => ['HDEL', gkey, String(gid)])));
      L.sweep(store).catch(() => {});
      return L.send(res, 200, { ok: true, created, restored, state: L.publicState(user), snap, sig: L.sign(pub, snap), results, fc: L.friendCode(pub), gifts, claimed, timed: L.timedInfo(user, Date.now()),
        rank: rank == null ? null : Number(rank) + 1, total: Number(total) || 0 });
    } finally {
      await store.exec([['DEL', lock]]).catch(() => {});
    }
  } catch (err) {
    return L.send(res, 500, { error: 'server', detail: String(err && err.message || err).slice(0, 120) });
  }
};
