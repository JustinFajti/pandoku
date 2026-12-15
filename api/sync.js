'use strict';
// Konto laden, anlegen oder wiederherstellen und Spiel-Ereignisse (Level geschafft, Skip, Kauf, Name …) einspielen.
const store = require('../server/store');
const L = require('../server/logic');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return L.send(res, 405, { error: 'method' });
  if (!store.available()) return L.send(res, 503, { error: 'no_store' });
  const body = await L.readBody(req);
  if (!L.validId(body.id)) return L.send(res, 400, { error: 'bad_id' });
  const pub = L.pubOf(body.id), key = 'u:' + pub, lock = 'lock:' + pub;
  const events = Array.isArray(body.events) ? body.events.slice(0, 40) : [];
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
        else if (body.create) { user = L.newUser(body.name); created = true; }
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
      user.updated = Date.now();
      const snap = L.snapshot(user);
      const [, , , , , , rank, total] = await store.exec([
        ['SET', key, JSON.stringify(user), 'EX', String(L.KEEP_SEC)],
        ['ZADD', 'lb', String(L.scoreOf(user)), pub],
        ['HSET', 'names', pub, user.name],
        ['HSET', 'stats', pub, L.statsOf(user)],
        ['ZADD', 'seen', String(Date.now()), pub],
        ['DEL', lock],
        ['ZREVRANK', 'lb', pub],
        ['ZCARD', 'lb']
      ]);
      L.sweep(store).catch(() => {});
      return L.send(res, 200, { ok: true, created, restored, state: L.publicState(user), snap, sig: L.sign(pub, snap), results,
        rank: rank == null ? null : Number(rank) + 1, total: Number(total) || 0 });
    } finally {
      await store.exec([['DEL', lock]]).catch(() => {});
    }
  } catch (err) {
    return L.send(res, 500, { error: 'server', detail: String(err && err.message || err).slice(0, 120) });
  }
};
