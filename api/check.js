'use strict';
// Schneller Blick, ob ein Admin das Konto geändert oder gelöscht hat. Nur zwei kleine Abfragen, keine Sperre.
// Die App fragt das alle paar Sekunden, damit Änderungen sofort auf dem Gerät ankommen.
const store = require('../server/store');
const L = require('../server/logic');
const BUILD = require('../server/build.json').build;   // die Version, die gerade online ist

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return L.send(res, 405, { error: 'method' });
  if (!store.available()) return L.send(res, 503, { error: 'no_store' });
  const body = await L.readBody(req);
  if (!L.validId(body.id)) return L.send(res, 400, { error: 'bad_id' });
  const pub = L.pubOf(body.id);
  try {
    const [gone, rev, gifts] = await store.exec([['HGET', 'deleted', pub], ['HGET', 'rev', pub], ['HLEN', 'g:' + pub]]);
    if (gone) return L.send(res, 410, { error: 'deleted' });
    return L.send(res, 200, { ok: true, rev: Number(rev) || 0, build: BUILD, gifts: Number(gifts) || 0 });
  } catch (err) {
    return L.send(res, 500, { error: 'server' });
  }
};
