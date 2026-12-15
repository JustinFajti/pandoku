'use strict';
const crypto = require('crypto');
const E = require('../public/js/engine.js');

const ID_RE = /^PANDA-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
const validId = (id) => typeof id === 'string' && ID_RE.test(id);
// Öffentliche Kennung: aus der geheimen User-ID berechnet, nicht umkehrbar.
const pubOf = (id) => crypto.createHash('sha256').update('pandoku:' + id).digest('hex').slice(0, 20);

function cleanName(name) { return E.cleanName(name) || 'Panda'; }
function newUser(name) {
  const now = Date.now();
  return { v: 1, name: cleanName(name), level: 1, coins: E.RULES.startCoins, jokers: E.RULES.startJokers, hints: E.RULES.startHints, skips: E.RULES.startSkips,
    extra: 0, solved: 0, skipped: 0, points: 0, bestIQ: 0, created: now, updated: now, reached: now, playAt: now, ...E.stats({}) };
}
const int = (x, lo, hi) => Math.max(lo, Math.min(hi, Math.floor(Number(x) || 0)));

// Wendet ein Ereignis an. Der Server rechnet alles selbst nach; true = übernommen.
function applyEvent(u, ev) {
  if (!ev || typeof ev !== 'object') return false;
  const sp = E.spec(u.level);
  switch (ev.t) {
    case 'complete': {
      if (ev.level !== u.level || !E.isSolution(u.level, ev.sol)) return false;
      E.progress(u, u.level, int(ev.mistakes, 0, 99), !!ev.aids);
      u.points += int(ev.pts, 0, 200000);
      if (sp.iq > u.bestIQ) u.bestIQ = sp.iq;
      u.solved++; u.level++; u.reached = Date.now();
      return true;
    }
    case 'skip': {
      // Erst ein gesammelter Skip, sonst Coins (bis zur Schuldengrenze)
      if (ev.level !== u.level) return false;
      if ((u.skips || 0) > 0) u.skips--;
      else if (u.coins >= E.RULES.prices.skip) u.coins -= E.RULES.prices.skip;
      else return false;
      E.breakStreak(u);
      u.skipped++; u.level++; u.reached = Date.now();
      return true;
    }
    case 'buy': {
      const price = E.RULES.prices[ev.item];
      if (!price || u.coins < price) return false;
      u.coins -= price;
      u.maxCoins = Math.max(u.maxCoins || 0, u.coins + price);
      if (ev.item === 'joker') u.jokers += 1; else if (ev.item === 'pack') u.jokers += 5;
      else if (ev.item === 'hint') u.hints += 1; else if (ev.item === 'life') u.extra += 1;
      else if (ev.item === 'skip') u.skips = (u.skips || 0) + 1;
      return true;
    }
    case 'use': {
      const key = ev.item === 'joker' ? 'jokers' : ev.item === 'hint' ? 'hints' : ev.item === 'life' ? 'extra' : null;
      if (!key || u[key] <= 0) return false;
      u[key]--; return true;
    }
    case 'name': return false;   // Namen prüft sync.js gegen die Liste der vergebenen Namen
    case 'time': {
      // Spielzeit: nie mehr, als seit der letzten Meldung wirklich vergangen ist
      const now = Date.now(), room = Math.max(0, (now - (u.playAt || u.updated || now)) / 1000 + 90);
      const add = Math.min(int(ev.s, 0, 6 * 3600), room);
      u.playtime = (u.playtime || 0) + Math.floor(add); u.playAt = now;
      return add > 0;
    }
    default: return false;
  }
}
// Rang: höheres Level zuerst, bei Gleichstand wer es früher erreicht hat.
// ----- 30 Tage: Einträge ohne Aktivität werden vom Server gelöscht. Das Gerät behält eine
// vom Server unterschriebene Kopie und spielt sie beim nächsten Besuch wieder ein. -----
const KEEP_DAYS = 30, KEEP_SEC = KEEP_DAYS * 24 * 3600;
const SNAP_V1 = ['name', 'level', 'coins', 'jokers', 'hints', 'skips', 'extra', 'solved', 'skipped', 'points', 'bestIQ', 'created', 'reached'];
const SNAP_FIELDS = SNAP_V1.concat(E.STAT_KEYS);
function secret() {
  const env = process.env;
  return env.PANDOKU_SECRET || crypto.createHash('sha256').update('pandoku-sig:' + (env.REDIS_URL || env.KV_URL || env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN || 'dev')).digest('hex');
}
function snapshot(u) { const o = { v: 2 }; SNAP_FIELDS.forEach((k) => { o[k] = u[k] == null ? 0 : u[k]; }); return o; }
function sign(pub, snap) { return crypto.createHmac('sha256', secret()).update(pub + '|' + JSON.stringify(snap)).digest('hex').slice(0, 40); }
function fromSnapshot(pub, restore) {
  if (!restore || typeof restore !== 'object' || !restore.snap || typeof restore.sig !== 'string') return null;
  const v = restore.snap.v === 2 ? 2 : 1, fields = v === 2 ? SNAP_FIELDS : SNAP_V1;   // alte Kopien bleiben gültig
  const snap = {}; snap.v = v;
  fields.forEach((k) => { snap[k] = restore.snap[k]; });
  const want = sign(pub, snap);
  if (want.length !== restore.sig.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(restore.sig))) return null;
  const u = newUser(snap.name);
  fields.forEach((k) => { if (k !== 'name') u[k] = Number(snap[k]) || 0; });
  u.name = cleanName(snap.name);
  return u;
}
// Löscht bis zu 40 Konten, die länger als 30 Tage nicht aktiv waren, auch aus der Bestenliste.
async function sweep(store) {
  const old = await store.exec([['ZRANGEBYSCORE', 'seen', '-inf', String(Date.now() - KEEP_SEC * 1000), 'LIMIT', '0', '40']]);
  const pubs = old[0] || [];
  if (!pubs.length) return 0;
  const cmds = [];
  pubs.forEach((p) => { cmds.push(['ZREM', 'lb', p], ['HDEL', 'names', p], ['HDEL', 'stats', p], ['ZREM', 'seen', p], ['DEL', 'u:' + p]); });
  await store.exec(cmds);
  for (const p of pubs) await releaseName(store, p);
  return pubs.length;
}

// ----- Namen sind eindeutig (Groß/klein egal). nameidx: Schlüssel → pub, nameof: pub → Schlüssel -----
async function releaseName(store, pub) {
  const [key] = await store.exec([['HGET', 'nameof', pub]]);
  if (!key) return;
  const [owner] = await store.exec([['HGET', 'nameidx', key]]);
  const cmds = [['HDEL', 'nameof', pub]];
  if (owner === pub) cmds.push(['HDEL', 'nameidx', key]);
  await store.exec(cmds);
}
// true = der Name gehört jetzt (oder schon) diesem Konto. Der alte Name wird frei.
async function claimName(store, pub, name) {
  const key = E.nameKey(name);
  if (!key) return false;
  const [, owner, old] = await store.exec([['HSETNX', 'nameidx', key, pub], ['HGET', 'nameidx', key], ['HGET', 'nameof', pub]]);
  if (owner !== pub) return false;
  const cmds = [['HSET', 'nameof', pub, key]];
  if (old && old !== key) {
    const [oldOwner] = await store.exec([['HGET', 'nameidx', old]]);
    if (oldOwner === pub) cmds.push(['HDEL', 'nameidx', old]);
  }
  await store.exec(cmds);
  return true;
}
// Für ein Konto, dessen Name schon vergeben ist: Name mit Zahl dahinter suchen
async function claimFree(store, pub, name) {
  const base = cleanName(name);
  if (await claimName(store, pub, base)) return base;
  for (let i = 0; i < 8; i++) {
    const num = String(Math.floor(10 + Math.random() * (i < 4 ? 90 : 9990)));
    const cand = Array.from(base).slice(0, E.RULES.nameMax - num.length).join('').trim() + num;
    if (await claimName(store, pub, cand)) return cand;
  }
  return null;
}
const statsOf = (u) => JSON.stringify({ s: u.solved || 0, t: u.playtime || 0, b: u.bestStreak || 0, a: E.achievementCount(u), iq: u.bestIQ || 0 });

const scoreOf = (u) => u.level + (1 - Math.min(u.reached || u.created, 3.9e12) / 4e12);
const publicState = (u) => Object.assign({ name: u.name, level: u.level, coins: u.coins, jokers: u.jokers, hints: u.hints, skips: u.skips || 0, extra: u.extra,
  solved: u.solved, skipped: u.skipped, points: u.points, bestIQ: u.bestIQ }, E.stats(u));

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch (e) { return {}; } }
  return await new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 200000) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch (e) { resolve({}); } });
    req.on('error', () => resolve({}));
  });
}
function send(res, code, obj) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}

module.exports = { validId, pubOf, cleanName, newUser, applyEvent, scoreOf, publicState, readBody, send, KEEP_SEC, snapshot, sign, fromSnapshot, sweep, claimName, claimFree, releaseName, statsOf };
