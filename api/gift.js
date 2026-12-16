'use strict';
// Geschenke: einen Spieler über seinen Freundescode finden und ihm etwas aus dem Shop schenken.
// Der Schenkende zahlt sofort. Das Geschenk wartet beim Empfänger, bis er es einsammelt (über /api/sync).
const crypto = require('crypto');
const store = require('../server/store');
const L = require('../server/logic');
const E = require('../public/js/engine.js');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return L.send(res, 405, { error: 'method' });
  if (!store.available()) return L.send(res, 503, { error: 'no_store' });
  const body = await L.readBody(req);
  try {
    const code = L.codeKey(body.to || body.code);
    if (code.length < 8) return L.send(res, 200, { ok: false, error: 'bad_code' });
    const [target] = await store.exec([['HGET', 'fcode', code]]);
    if (!target) return L.send(res, 200, { ok: false, error: 'unknown' });
    const [raw, name, stats, score] = await store.exec([['GET', 'u:' + target], ['HGET', 'names', target], ['HGET', 'stats', target], ['ZSCORE', 'all', target]]);
    if (!raw) return L.send(res, 200, { ok: false, error: 'unknown' });
    const them = typeof raw === 'string' ? JSON.parse(raw) : raw;
    // Was schon als Geschenk auf den Empfänger wartet, zählt wie „hat er schon“: so schenkt niemand dasselbe Teil doppelt
    const [vals] = await store.exec([['HVALS', 'g:' + target]]);
    const pending = (vals || []).map(v => { try { return (typeof v === 'string' ? JSON.parse(v) : v).item || ''; } catch (e) { return ''; } });
    const hasCos = id => E.owns(them, id) || pending.indexOf('cos:' + id) >= 0;
    if (body.action === 'lookup') {
      let st = {}; try { st = JSON.parse(stats || '{}') || {}; } catch (e) { st = {}; }
      return L.send(res, 200, { ok: true, player: { name: name || them.name, level: Math.floor(Number(score)) || them.level, fc: L.friendCode(target),
        solved: st.s || 0, time: st.t || 0, streak: st.b || 0, ach: st.a || 0, iq: st.iq || 0, look: E.cleanStyle(st.l),
        has: E.COSMETICS.filter(c => hasCos(c.id)).map(c => c.id) } });
    }
    // schenken
    if (!L.validId(body.id)) return L.send(res, 400, { error: 'bad_id' });
    // ein Geschenk (item) oder ein ganzer Korb (items): alles oder nichts, in einem Rutsch bezahlt
    const pub = L.pubOf(body.id), items = (Array.isArray(body.items) ? body.items : [body.item]).slice(0, 20).map(x => String(x || ''));
    let price = 0; const seen = {};
    if (!items.length) return L.send(res, 200, { ok: false, error: 'bad_item' });
    if (pub === target) return L.send(res, 200, { ok: false, error: 'self' });
    for (const item of items) {
      const one = L.giftPrice(item);
      if (!one) return L.send(res, 200, { ok: false, error: 'bad_item' });
      if (item.indexOf('cos:') === 0) { if (hasCos(item.slice(4)) || seen[item]) return L.send(res, 200, { ok: false, error: 'owned', item }); seen[item] = 1; }
      price += one;
    }
    if (pending.length + items.length > 30) return L.send(res, 200, { ok: false, error: 'full' });
    const lock = 'lock:' + pub;
    const [got] = await store.exec([['SET', lock, '1', 'NX', 'PX', '8000']]);
    if (got === null) return L.send(res, 409, { error: 'busy' });
    try {
      const [mine] = await store.exec([['GET', 'u:' + pub]]);
      if (!mine) return L.send(res, 404, { error: 'unknown_id' });
      const me = typeof mine === 'string' ? JSON.parse(mine) : mine;
      if ((me.coins | 0) < price) return L.send(res, 200, { ok: false, error: 'coins' });
      me.coins -= price; me.spent = (me.spent || 0) + price; me.giftsSent = (me.giftsSent || 0) + items.length; me.updated = Date.now();
      const hset = ['HSET', 'g:' + target], at = Date.now();
      items.forEach((item, i) => { const gid = crypto.randomBytes(6).toString('hex'); hset.push(gid, JSON.stringify({ gid, from: me.name, look: E.cleanStyle(me.look), item, at: at + i })); });
      await store.exec([
        ['SET', 'u:' + pub, JSON.stringify(me), 'EX', String(L.KEEP_SEC)],
        hset
      ]);
      return L.send(res, 200, { ok: true, coins: me.coins, to: name || them.name, n: items.length });
    } finally {
      await store.exec([['DEL', lock]]).catch(() => {});
    }
  } catch (err) {
    return L.send(res, 500, { error: 'server', detail: String(err && err.message || err).slice(0, 120) });
  }
};
