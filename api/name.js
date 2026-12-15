'use strict';
// Spielernamen prüfen und reservieren. Jeder Name gibt es nur einmal (Groß- und Kleinschreibung egal).
const store = require('../server/store');
const L = require('../server/logic');
const E = require('../public/js/engine.js');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return L.send(res, 405, { error: 'method' });
  if (!store.available()) return L.send(res, 503, { error: 'no_store' });
  const body = await L.readBody(req);
  if (!L.validId(body.id)) return L.send(res, 400, { error: 'bad_id' });
  const name = E.cleanName(body.name);
  if (Array.from(name).length < 2) return L.send(res, 200, { ok: false, error: 'too_short' });
  try {
    const pub = L.pubOf(body.id);
    const [gone] = await store.exec([['HGET', 'deleted', pub]]);
    if (gone) return L.send(res, 410, { error: 'deleted' });
    const ok = await L.claimName(store, pub, name);
    // Reservierung ohne Konto verfällt nach 30 Tagen wie ein inaktives Konto
    if (ok) { const [has] = await store.exec([['ZSCORE', 'seen', pub]]); if (has == null) await store.exec([['ZADD', 'seen', String(Date.now()), pub]]); }
    return L.send(res, 200, ok ? { ok: true, name } : { ok: false, error: 'name_taken', name });
  } catch (err) {
    return L.send(res, 500, { error: 'server', detail: String(err && err.message || err).slice(0, 120) });
  }
};
