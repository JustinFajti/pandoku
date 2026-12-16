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
    extra: 0, bamboo: 0, boostUntil: 0, boostFrom: 0, cos: ',', look: 'm||||||||||', lb: false, solved: 0, skipped: 0, points: 0, bestIQ: 0, created: now, updated: now, reached: now, playAt: now, ach: '', ...E.stats({}) };
}
// In der Bestenliste? Neue Konten erst, wenn sie sich eintragen. Ältere Konten (ohne Angabe) bleiben drin.
const listed = (u) => u.lb !== false && u.lb !== 0;
const int = (x, lo, hi) => Math.max(lo, Math.min(hi, Math.floor(Number(x) || 0)));
// Wann es auf dem Gerät passiert ist (wichtig für den Bambus-Boost, auch wenn offline gespielt wurde): nie in der Zukunft, höchstens 2 Tage zurück
const evTime = (ev) => { const now = Date.now(), t = Math.floor(Number(ev.at) || now); return Math.min(now, Math.max(now - 2 * 864e5, t)); };

// Gibt einen Gegenstand aus dem Shop (gekauft oder geschenkt bekommen)
function grant(u, item) {
  if (item === 'joker') u.jokers += 1; else if (item === 'pack') u.jokers += 5;
  else if (item === 'hint') u.hints += 1; else if (item === 'hintpack') u.hints += 5; else if (item === 'life') u.extra += 1;
  else if (item === 'skip') u.skips = (u.skips || 0) + 1;
  else if (item === 'bamboo') u.bamboo = (u.bamboo || 0) + 1;
}
// ----- Geschenke und Freundescodes -----
// Freundescode: die ersten 8 Zeichen der öffentlichen Kennung. Verrät die geheime User-ID nicht.
const friendCode = (pub) => { const c = String(pub).slice(0, 8).toUpperCase(); return c.slice(0, 4) + '-' + c.slice(4); };
const codeKey = (code) => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
// Was sich verschenken lässt: Hilfen aus dem Shop und Panda-Style-Teile. Liefert den Preis oder 0.
function giftPrice(item) {
  if (typeof item !== 'string') return 0;
  if (item.indexOf('cos:') === 0) { const c = E.COS[item.slice(4)]; return c ? c.price : 0; }
  return E.RULES.prices[item] || 0;
}
// Geschenk einlösen. Ein Style-Teil, das man inzwischen schon hat, wird in Coins ausgezahlt.
function applyGift(u, g) {
  if (!g || !giftPrice(g.item)) return false;
  if (g.item.indexOf('cos:') === 0) { const id = g.item.slice(4); if (E.owns(u, id)) u.coins += E.COS[id].price; else u.cos = (u.cos || ',') + id + ','; }
  else grant(u, g.item);
  u.giftsGot = (u.giftsGot || 0) + 1;
  return true;
}
// Wendet ein Ereignis an. Der Server rechnet alles selbst nach; true = übernommen.
function applyEvent(u, ev) {
  if (!ev || typeof ev !== 'object') return false;
  const sp = E.spec(u.level);
  switch (ev.t) {
    case 'complete': {
      // ev.canonOk setzt sync.js nach dem Vergleich mit dem einen, für alle gleichen Level
      if (ev.level !== u.level || !(ev.canonOk === undefined ? E.isSolution(u.level, ev.sol) : ev.canonOk)) return false;
      E.progress(u, u.level, int(ev.mistakes, 0, 99), !!ev.aids, evTime(ev));
      u.points += int(ev.pts, 0, 200000);
      if (sp.iq > u.bestIQ) u.bestIQ = sp.iq;
      u.solved++; u.level++; u.reached = Date.now();
      return true;
    }
    case 'skip': {
      // Erst ein gesammelter Skip, sonst Coins (bis zur Schuldengrenze)
      if (ev.level !== u.level) return false;
      if ((u.skips || 0) > 0) u.skips--;
      else if (u.coins >= E.RULES.prices.skip) { u.coins -= E.RULES.prices.skip; u.spent = (u.spent || 0) + E.RULES.prices.skip; }
      else return false;
      E.breakStreak(u);
      u.skipped++; u.level++; u.reached = Date.now();
      return true;
    }
    case 'buy': {
      if (typeof ev.item === 'string' && ev.item.indexOf('cos:') === 0) return E.buyCosmetic(u, ev.item.slice(4));
      if (typeof ev.item === 'string' && ev.item.indexOf('set:') === 0) return E.buyOutfit(u, ev.item.slice(4));
      const price = E.RULES.prices[ev.item];
      if (!price || u.coins < price) return false;
      u.coins -= price;
      u.maxCoins = Math.max(u.maxCoins || 0, u.coins + price);
      u.spent = (u.spent || 0) + price;
      grant(u, ev.item);
      return true;
    }
    case 'use': {
      if (ev.item === 'bamboo') return E.useBamboo(u, evTime(ev));
      const key = ev.item === 'joker' ? 'jokers' : ev.item === 'hint' ? 'hints' : ev.item === 'life' ? 'extra' : null;
      if (!key || u[key] <= 0) return false;
      u[key]--;
      if (ev.item === 'hint') u.hintsUsed = (u.hintsUsed || 0) + 1;
      if (ev.item === 'joker') u.jokersUsed = (u.jokersUsed || 0) + 1;
      return true;
    }
    case 'fail': {   // alle Leben verloren (nur Statistik, höchstens einmal pro Level und Meldung)
      if (ev.level !== u.level) return false;
      u.fails = (u.fails || 0) + 1; u.mistakesTotal = (u.mistakesTotal || 0) + E.spec(u.level).lives; E.breakStreak(u);
      return true;
    }
    case 'board': {   // in die Bestenliste eintragen oder austragen
      const on = !!ev.on;
      if (listed(u) === on) return false;
      u.lb = on; return true;
    }
    case 'look': {   // Aussehen: nur gekaufte Teile
      const v = E.cleanStyle(ev.look, u);
      if (v === u.look) return false;
      u.look = v; return true;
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
const SNAP_V2 = SNAP_V1.concat(['streak', 'bestStreak', 'cleanRun', 'bestClean', 'cleanTotal', 'bosses', 'extremeNoAid', 'maxN', 'playtime', 'maxCoins']);
const SNAP_V3 = SNAP_V1.concat(['streak', 'bestStreak', 'cleanRun', 'bestClean', 'cleanTotal', 'bosses', 'extremeNoAid', 'maxN', 'playtime', 'maxCoins',
  'noAid', 'hardDone', 'hintsUsed', 'days', 'lastDay', 'ach']);
const SNAP_FIELDS = SNAP_V1.concat(E.STAT_KEYS.filter((k) => SNAP_V1.indexOf(k) < 0), ['ach']);
const SNAP_V4 = SNAP_FIELDS;
const SNAP_V5 = SNAP_V4.concat(['bamboo', 'boostUntil', 'boostFrom']);
const SNAP_V6 = SNAP_V5.concat(['cos', 'look']);
const SNAP_V7 = SNAP_V6.concat(['lb']);
const TEXT_FIELDS = { name: 1, ach: 1, cos: 1, look: 1 };
function secret() {
  const env = process.env;
  return env.PANDOKU_SECRET || crypto.createHash('sha256').update('pandoku-sig:' + (env.REDIS_URL || env.KV_URL || env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN || 'dev')).digest('hex');
}
function snapshot(u) { const o = { v: 7 }; SNAP_V7.forEach((k) => { o[k] = k === 'lb' ? (listed(u) ? 1 : 0) : u[k] == null ? (TEXT_FIELDS[k] ? '' : 0) : u[k]; }); return o; }
function sign(pub, snap) { return crypto.createHmac('sha256', secret()).update(pub + '|' + JSON.stringify(snap)).digest('hex').slice(0, 40); }
function fromSnapshot(pub, restore) {
  if (!restore || typeof restore !== 'object' || !restore.snap || typeof restore.sig !== 'string') return null;
  const v = [1, 2, 3, 4, 5, 6, 7].indexOf(restore.snap.v) >= 0 ? restore.snap.v : 1;   // alte Kopien bleiben gültig
  const fields = v === 7 ? SNAP_V7 : v === 6 ? SNAP_V6 : v === 5 ? SNAP_V5 : v === 4 ? SNAP_V4 : v === 3 ? SNAP_V3 : v === 2 ? SNAP_V2 : SNAP_V1;
  const snap = {}; snap.v = v;
  fields.forEach((k) => { snap[k] = restore.snap[k]; });
  const want = sign(pub, snap);
  if (want.length !== restore.sig.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(restore.sig))) return null;
  const u = newUser(snap.name);
  fields.forEach((k) => { if (!TEXT_FIELDS[k]) u[k] = Number(snap[k]) || 0; });
  if (v >= 3) u.ach = /^[a-z0-9,]*$/.test(String(snap.ach || '')) ? String(snap.ach || '') : '';
  u.lb = v >= 7 ? Number(snap.lb) === 1 : true;   // ältere Kopien stammen von Konten, die schon in der Bestenliste waren
  if (v >= 6) { u.cos = /^,([a-z]+,)*$/.test(String(snap.cos || '')) ? String(snap.cos) : ','; u.look = E.cleanStyle(snap.look, u); }
  u.name = cleanName(snap.name);
  return u;
}
// Löscht bis zu 40 Konten, die länger als 30 Tage nicht aktiv waren, auch aus der Bestenliste.
async function sweep(store) {
  const old = await store.exec([['ZRANGEBYSCORE', 'seen', '-inf', String(Date.now() - KEEP_SEC * 1000), 'LIMIT', '0', '40']]);
  const pubs = old[0] || [];
  if (!pubs.length) return 0;
  const cmds = [];
  pubs.forEach((p) => { cmds.push(['ZREM', 'lb', p], ['ZREM', 'all', p], ['HDEL', 'fcode', codeKey(p)], ['HDEL', 'names', p], ['HDEL', 'stats', p], ['ZREM', 'seen', p], ['DEL', 'u:' + p]); });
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
// ----- Ein Level, für alle gleich: feste Liste (1 bis 1000), danach einmal gebaut und in Redis gemerkt -----
let LIST = null;
function list() {
  if (LIST) return LIST;
  try { LIST = require('./level-list.json'); } catch (e) { LIST = { v: -1, items: {} }; }
  if (LIST.v !== E.VERSION) LIST = { v: E.VERSION, items: {} };
  return LIST;
}
const memCanon = new Map();
async function canonLevel(store, level) {
  level = Math.floor(level);
  if (!(level >= 1)) return null;
  const it = list().items[level];
  if (it) return { fp: it[0], sol: it[1].split('.').map((x) => parseInt(x, 36)) };
  if (memCanon.has(level)) return memCanon.get(level);
  const key = 'lv:' + E.VERSION;
  const [raw] = await store.exec([['HGET', key, String(level)]]);
  let canon = null;
  if (raw) { try { canon = JSON.parse(raw); } catch (e) { canon = null; } }
  if (!canon) {
    const g = E.generate(level);
    canon = { fp: E.fingerprint(g.n, g.reg, g.givens), sol: g.sol };
    await store.exec([['HSETNX', key, String(level), JSON.stringify(canon)]]);
    const [again] = await store.exec([['HGET', key, String(level)]]);   // falls zwei gleichzeitig gebaut haben: das gespeicherte gilt
    try { canon = JSON.parse(again) || canon; } catch (e) { /* bleibt */ }
  }
  memCanon.set(level, canon);
  return canon;
}
const sameSol = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]);

const statsOf = (u) => JSON.stringify({ s: u.solved || 0, t: u.playtime || 0, b: u.bestStreak || 0, a: E.achievementCount(u), iq: u.bestIQ || 0, l: u.look || 'm||||||||||' });

const scoreOf = (u) => u.level + (1 - Math.min(u.reached || u.created, 3.9e12) / 4e12);
const publicState = (u) => Object.assign({ ach: u.ach || '', name: u.name, level: u.level, coins: u.coins, jokers: u.jokers, hints: u.hints, skips: u.skips || 0, extra: u.extra,
  bamboo: u.bamboo || 0, boostUntil: u.boostUntil || 0, boostFrom: u.boostFrom || 0, cos: u.cos || ',', look: u.look || 'm||||||||||', lb: listed(u), solved: u.solved, skipped: u.skipped, points: u.points, bestIQ: u.bestIQ }, E.stats(u));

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

// Zeitspiel: was das Gerät wissen muss – wie lange bis zum nächsten Lauf, Bestwerte, ob gerade einer läuft
function timedInfo(u, now) {
  const T = E.TIMED, run = u.trun && T.modes[u.trun.mode] ? u.trun : null;
  return { left: Math.max(0, (u.tAt || 0) + T.cooldown - now), best: u.tBest || {},
    run: run ? { mode: run.mode, day: run.day, left: Math.max(0, run.start + T.modes[run.mode].sec * 1000 - now) } : null };
}

module.exports = { timedInfo, grant, friendCode, codeKey, giftPrice, applyGift, listed, canonLevel, sameSol, validId, pubOf, cleanName, newUser, applyEvent, scoreOf, publicState, readBody, send, KEEP_SEC, snapshot, sign, fromSnapshot, sweep, claimName, claimFree, releaseName, statsOf };
