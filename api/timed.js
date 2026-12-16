'use strict';
// Zeitspiel: einmal alle 24 Stunden so viele kleine Level wie möglich in 2, 5 oder 10 Minuten.
// Der Server startet den Lauf (seine Uhr zählt), prüft am Ende, ob die gemeldete Zahl in der Zeit möglich war, und zahlt aus.
const store = require('../server/store');
const L = require('../server/logic');
const E = require('../public/js/engine.js');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return L.send(res, 405, { error: 'method' });
  if (!store.available()) return L.send(res, 503, { error: 'no_store' });
  const body = await L.readBody(req);
  try {
    const pub = L.pubOf(body.id), lock = 'lock:' + pub;
    const [got] = await store.exec([['SET', lock, '1', 'NX', 'PX', '8000']]);
    if (got === null) return L.send(res, 409, { error: 'busy' });
    try {
      const [mine] = await store.exec([['GET', 'u:' + pub]]);
      if (!mine) return L.send(res, 404, { error: 'unknown_id' });
      const me = typeof mine === 'string' ? JSON.parse(mine) : mine, now = Date.now(), T = E.TIMED;
      const keep = () => store.exec([['SET', 'u:' + pub, JSON.stringify(me), 'EX', String(L.KEEP_SEC)]]);

      if (body.action === 'start') {
        const mode = T.modes[body.mode] ? String(body.mode) : '';
        if (!mode) return L.send(res, 200, { ok: false, error: 'bad_mode' });
        const left = (me.tAt || 0) + T.cooldown - now;
        if (left > 0) return L.send(res, 200, { ok: false, error: 'wait', timed: L.timedInfo(me, now) });
        me.tAt = now; me.trun = { mode, start: now, day: E.timedDay(now) }; me.updated = now;
        await keep();
        return L.send(res, 200, { ok: true, mode, day: me.trun.day, sec: T.modes[mode].sec, timed: L.timedInfo(me, now) });
      }

      if (body.action === 'finish') {
        const run = me.trun;
        if (!run || !T.modes[run.mode]) return L.send(res, 200, { ok: false, error: 'none', coins: me.coins | 0, timed: L.timedInfo(me, now) });
        const sec = T.modes[run.mode].sec, mistakes = Math.max(0, Math.min(999, body.mistakes | 0));
        // Mehr als ein Level alle paar Sekunden schafft niemand; und nur die Zeit zählt, die seit dem Start wirklich vergangen ist
        const played = Math.min(now - run.start, sec * 1000);
        const count = Math.max(0, Math.min(body.count | 0, Math.floor(played / (T.minPer * 1000)), 199));
        const rw = E.timedReward(run.mode, count, mistakes);
        me.coins = (me.coins | 0) + rw.total; me.maxCoins = Math.max(me.maxCoins | 0, me.coins); me.earned = (me.earned | 0) + rw.total;
        me.tBest = me.tBest || {}; const record = count > (me.tBest[run.mode] | 0); if (record) me.tBest[run.mode] = count;
        me.tRuns = (me.tRuns | 0) + 1; delete me.trun; me.updated = now;
        await keep();
        return L.send(res, 200, { ok: true, mode: run.mode, count, reward: rw, record, coins: me.coins, timed: L.timedInfo(me, now) });
      }
      return L.send(res, 200, { ok: true, coins: me.coins | 0, timed: L.timedInfo(me, now) });
    } finally { await store.exec([['DEL', lock]]); }
  } catch (e) { return L.send(res, 500, { error: 'server' }); }
};
