'use strict';
// Bestenliste: die besten 50 nach höchstem Level, dazu der eigene Platz.
const store = require('../server/store');
const L = require('../server/logic');
const E = require('../public/js/engine.js');

module.exports = async function handler(req, res) {
  if (!store.available()) return L.send(res, 503, { error: 'no_store' });
  const body = req.method === 'POST' ? await L.readBody(req) : {};
  const pub = L.validId(body.id) ? L.pubOf(body.id) : null;
  try {
    await L.sweep(store).catch(() => {});
    const cmds = [['ZREVRANGE', 'lb', '0', '49', 'WITHSCORES'], ['ZCARD', 'lb']];
    if (pub) cmds.push(['ZREVRANK', 'lb', pub]);
    const [flat, total, myRank] = await store.exec(cmds);
    const pubs = [], levels = [];
    for (let i = 0; i < (flat || []).length; i += 2) { pubs.push(flat[i]); levels.push(Math.floor(Number(flat[i + 1]))); }
    const [names, stats] = pubs.length ? await store.exec([['HMGET', 'names', ...pubs], ['HMGET', 'stats', ...pubs]]) : [[], []];
    const top = pubs.map((p, i) => {
      let st = {}; try { st = JSON.parse(stats[i] || '{}') || {}; } catch (e) { st = {}; }
      return { rank: i + 1, name: names[i] || 'Panda', level: levels[i], me: p === pub, fc: L.friendCode(p),
        solved: st.s || 0, time: st.t || 0, streak: st.b || 0, ach: st.a || 0, iq: st.iq || 0, look: E.cleanStyle(st.l) };
    });
    return L.send(res, 200, { ok: true, top, total: Number(total) || 0, rank: myRank == null ? null : Number(myRank) + 1 });
  } catch (err) {
    return L.send(res, 500, { error: 'server', detail: String(err && err.message || err).slice(0, 120) });
  }
};
