'use strict';
// Admin: Spieler suchen, bearbeiten, löschen oder einem Konto eine neue User-ID geben.
// Der Admin-Code steht hier nur als Prüfsumme (SHA-256), nicht im Klartext. In Vercel kann man ihn mit der
// Umgebungsvariable PANDOKU_ADMIN_CODE durch einen eigenen Code ersetzen.
const crypto = require('crypto');
const store = require('../server/store');
const L = require('../server/logic');
const E = require('../public/js/engine.js');

const ADMIN_HASH = 'c860a281fc1783364d7a5e8373a5f2da659902c5965d154c3be46e384656e890';
const ID_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
function isAdmin(code) {
  const c = String(code || '').toUpperCase().replace(/\s+/g, '');
  const want = process.env.PANDOKU_ADMIN_CODE ? sha('pandoku-admin:' + process.env.PANDOKU_ADMIN_CODE.toUpperCase().replace(/\s+/g, '')) : ADMIN_HASH;
  const got = sha('pandoku-admin:' + c);
  return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}
function newId() {
  const b = crypto.randomBytes(12); let s = 'PANDA-';
  for (let i = 0; i < 12; i++) { if (i && i % 4 === 0) s += '-'; s += ID_CHARS[b[i] % 32]; }
  return s;
}
const validPub = (p) => typeof p === 'string' && /^[0-9a-f]{20}$/.test(p);
const int = (x, lo, hi) => Math.max(lo, Math.min(hi, Math.floor(Number(x) || 0)));
async function loadUser(pub) {
  const [raw] = await store.exec([['GET', 'u:' + pub]]);
  if (!raw) return null;
  try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return null; }
}
async function saveUser(pub, u) {
  u.updated = Date.now();
  await store.exec([['SET', 'u:' + pub, JSON.stringify(u), 'EX', String(L.KEEP_SEC)], L.listed(u) ? ['ZADD', 'lb', String(L.scoreOf(u)), pub] : ['ZREM', 'lb', pub], ['ZADD', 'all', String(L.scoreOf(u)), pub],
    ['HSET', 'names', pub, u.name], ['HSET', 'stats', pub, L.statsOf(u)]]);
}
async function removeAll(pub) {
  await L.releaseName(store, pub);
  await store.exec([['HSET', 'deleted', pub, String(Date.now())]]);   // Geräte mit alter Kopie werden abgemeldet
  await store.exec([['DEL', 'u:' + pub], ['ZREM', 'lb', pub], ['ZREM', 'all', pub], ['HDEL', 'names', pub], ['HDEL', 'stats', pub], ['ZREM', 'seen', pub], ['DEL', 'lock:' + pub]]);
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return L.send(res, 405, { error: 'method' });
  if (!store.available()) return L.send(res, 503, { error: 'no_store' });
  const body = await L.readBody(req);
  if (!isAdmin(body.code)) { await new Promise((r) => setTimeout(r, 900)); return L.send(res, 403, { error: 'no_admin' }); }
  try {
    const act = body.action, pub = body.pub;
    if (act === 'check') return L.send(res, 200, { ok: true });
    if (act === 'list') {
      // alle Spieler: Bestenliste plus die, die sich (noch) nicht eingetragen haben
      const [flatLb, flatAll] = await store.exec([['ZREVRANGE', 'lb', '0', '499', 'WITHSCORES'], ['ZREVRANGE', 'all', '0', '499', 'WITHSCORES']]);
      const score = new Map(), inLb = new Set();
      for (let i = 0; i < (flatLb || []).length; i += 2) { score.set(flatLb[i], Number(flatLb[i + 1])); inLb.add(flatLb[i]); }
      for (let i = 0; i < (flatAll || []).length; i += 2) if (!score.has(flatAll[i])) score.set(flatAll[i], Number(flatAll[i + 1]));
      const sorted = [...score.entries()].sort((a, b) => b[1] - a[1]).slice(0, 500);
      const pubs = sorted.map((e) => e[0]), levels = sorted.map((e) => Math.floor(e[1])), total = score.size;
      if (!pubs.length) return L.send(res, 200, { ok: true, users: [], total: 0 });
      const [names, stats] = await store.exec([['HMGET', 'names', ...pubs], ['HMGET', 'stats', ...pubs]]);
      const seen = await store.exec(pubs.map((p) => ['ZSCORE', 'seen', p]));
      const users = pubs.map((p, i) => {
        let st = {}; try { st = JSON.parse(stats[i] || '{}') || {}; } catch (e) { st = {}; }
        return { pub: p, rank: i + 1, name: names[i] || 'Panda', level: levels[i], solved: st.s || 0, time: st.t || 0, seen: Number(seen[i]) || 0, board: inLb.has(p) };
      });
      return L.send(res, 200, { ok: true, users, total: Number(total) || users.length });
    }
    if (!validPub(pub)) return L.send(res, 400, { error: 'bad_pub' });
    if (act === 'get') {
      const u = await loadUser(pub);
      return u ? L.send(res, 200, { ok: true, user: L.publicState(u) }) : L.send(res, 404, { error: 'unknown' });
    }
    if (act === 'update') {
      const u = await loadUser(pub);
      if (!u) return L.send(res, 404, { error: 'unknown' });
      const f = body.fields || {};
      if (f.name != null) {
        const nm = L.cleanName(f.name);
        if (nm !== u.name) {
          if (!(await L.claimName(store, pub, nm))) return L.send(res, 200, { ok: false, error: 'name_taken' });
          u.name = nm;
        }
      }
      if (f.level != null) { u.level = int(f.level, 1, 999999); u.reached = Date.now(); }
      ['coins', 'jokers', 'hints', 'skips', 'extra', 'bamboo'].forEach((k) => { if (f[k] != null && f[k] !== '') u[k] = int(f[k], 0, 99999999); });
      // alles, was im Spielerprofil der Bestenliste steht, lässt sich hier richtigstellen
      if (f.solved != null && f.solved !== '') u.solved = int(f.solved, 0, 999999);
      if (f.bestStreak != null && f.bestStreak !== '') u.bestStreak = int(f.bestStreak, 0, 999999);
      if (f.bestIQ != null && f.bestIQ !== '') u.bestIQ = int(f.bestIQ, 0, 999);
      if ((u.streak || 0) > (u.bestStreak || 0)) u.streak = u.bestStreak || 0;   // die laufende Serie kann nie länger sein als die beste
      if (f.minutes != null && f.minutes !== '') { u.playtime = int(f.minutes, 0, 9999999) * 60; u.playAt = Date.now(); }
      u.rev = (u.rev || 0) + 1;   // Geräte übernehmen den geänderten Stand beim nächsten Abgleich
      await saveUser(pub, u);
      await store.exec([['HSET', 'rev', pub, String(u.rev)]]);   // das Gerät sieht die Änderung beim nächsten schnellen Check
      return L.send(res, 200, { ok: true, user: L.publicState(u) });
    }
    if (act === 'delete') { await removeAll(pub); return L.send(res, 200, { ok: true }); }
    if (act === 'rekey') {
      // neue User-ID für ein Konto, dessen ID niemand mehr kennt: alles zieht auf die neue ID um
      const u = await loadUser(pub);
      if (!u) return L.send(res, 404, { error: 'unknown' });
      const id = newId(), np = L.pubOf(id);
      const [key, seenAt] = await store.exec([['HGET', 'nameof', pub], ['ZSCORE', 'seen', pub]]);
      await saveUser(np, u);
      const cmds = [['ZADD', 'seen', String(Number(seenAt) || Date.now()), np], ['DEL', 'u:' + pub], ['ZREM', 'lb', pub], ['ZREM', 'all', pub], ['HDEL', 'names', pub],
        ['HDEL', 'stats', pub], ['ZREM', 'seen', pub], ['HDEL', 'nameof', pub], ['HSET', 'deleted', pub, String(Date.now())]];
      if (key) cmds.push(['HSET', 'nameidx', key, np], ['HSET', 'nameof', np, key]);
      await store.exec(cmds);
      return L.send(res, 200, { ok: true, id, pub: np });
    }
    return L.send(res, 400, { error: 'bad_action' });
  } catch (err) {
    return L.send(res, 500, { error: 'server', detail: String(err && err.message || err).slice(0, 120) });
  }
};
