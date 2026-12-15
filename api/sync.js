'use strict';
// Konto laden/anlegen und Spiel-Ereignisse (Level geschafft, Skip, Kauf …) einspielen.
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
      let created = false;
      if (!user) {
        if (!body.create) return L.send(res, 404, { error: 'unknown_id' });
        user = L.newUser(body.name); created = true;
      }
      const results = events.map((ev) => L.applyEvent(user, ev));
      user.updated = Date.now();
      const [, , , rank, total] = await store.exec([
        ['SET', key, JSON.stringify(user)],
        ['ZADD', 'lb', String(L.scoreOf(user)), pub],
        ['HSET', 'names', pub, user.name],
        ['ZREVRANK', 'lb', pub],
        ['ZCARD', 'lb']
      ]);
      return L.send(res, 200, { ok: true, created, state: L.publicState(user), results, rank: rank == null ? null : Number(rank) + 1, total: Number(total) || 0 });
    } finally {
      await store.exec([['DEL', lock]]).catch(() => {});
    }
  } catch (err) {
    return L.send(res, 500, { error: 'server', detail: String(err && err.message || err).slice(0, 120) });
  }
};
