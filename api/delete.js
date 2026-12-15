'use strict';
// Konto löschen: Spielstand, Eintrag in der Bestenliste und Name werden sofort entfernt.
const store = require('../server/store');
const L = require('../server/logic');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return L.send(res, 405, { error: 'method' });
  if (!store.available()) return L.send(res, 503, { error: 'no_store' });
  const body = await L.readBody(req);
  if (!L.validId(body.id)) return L.send(res, 400, { error: 'bad_id' });
  const pub = L.pubOf(body.id);
  try {
    await L.releaseName(store, pub);
    await store.exec([['HSET', 'deleted', pub, String(Date.now())]]);   // merken: dieses Konto kommt nicht wieder
    const [deleted] = await store.exec([['DEL', 'u:' + pub], ['ZREM', 'lb', pub], ['ZREM', 'all', pub], ['HDEL', 'names', pub], ['HDEL', 'stats', pub], ['ZREM', 'seen', pub], ['DEL', 'lock:' + pub]]);
    return L.send(res, 200, { ok: true, deleted: Number(deleted) > 0 });
  } catch (err) {
    return L.send(res, 500, { error: 'server', detail: String(err && err.message || err).slice(0, 120) });
  }
};
