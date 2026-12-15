'use strict';
const crypto = require('crypto');
const E = require('../public/js/engine.js');

const ID_RE = /^PANDA-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
const validId = (id) => typeof id === 'string' && ID_RE.test(id);
// Öffentliche Kennung: aus der geheimen User-ID berechnet, nicht umkehrbar.
const pubOf = (id) => crypto.createHash('sha256').update('pandoku:' + id).digest('hex').slice(0, 20);

function cleanName(name) {
  let s = String(name == null ? '' : name).replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim();
  s = Array.from(s).slice(0, 16).join('');
  return s || 'Panda';
}
function newUser(name) {
  const now = Date.now();
  return { v: 1, name: cleanName(name), level: 1, coins: E.RULES.startCoins, jokers: E.RULES.startJokers, hints: E.RULES.startHints, skips: E.RULES.startSkips,
    extra: 0, solved: 0, skipped: 0, points: 0, bestIQ: 0, created: now, updated: now, reached: now };
}
const int = (x, lo, hi) => Math.max(lo, Math.min(hi, Math.floor(Number(x) || 0)));

// Wendet ein Ereignis an. Der Server rechnet alles selbst nach; true = übernommen.
function applyEvent(u, ev) {
  if (!ev || typeof ev !== 'object') return false;
  const sp = E.spec(u.level);
  switch (ev.t) {
    case 'complete': {
      if (ev.level !== u.level || !E.isSolution(u.level, ev.sol)) return false;
      u.coins += E.reward(sp, int(ev.mistakes, 0, 99), !!ev.aids).total;
      u.points += int(ev.pts, 0, 200000);
      if (sp.iq > u.bestIQ) u.bestIQ = sp.iq;
      u.solved++; u.level++; u.reached = Date.now();
      return true;
    }
    case 'skip': {
      // Erst ein gesammelter Skip, sonst Coins (bis zur Schuldengrenze)
      if (ev.level !== u.level) return false;
      if ((u.skips || 0) > 0) u.skips--;
      else if (u.coins - sp.skipCost >= E.RULES.debtLimit) u.coins -= sp.skipCost;
      else return false;
      u.skipped++; u.level++; u.reached = Date.now();
      return true;
    }
    case 'buy': {
      const price = E.RULES.prices[ev.item];
      if (!price || u.coins < price) return false;
      u.coins -= price;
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
    case 'name': u.name = cleanName(ev.name); return true;
    default: return false;
  }
}
// Rang: höheres Level zuerst, bei Gleichstand wer es früher erreicht hat.
const scoreOf = (u) => u.level + (1 - Math.min(u.reached || u.created, 3.9e12) / 4e12);
const publicState = (u) => ({ name: u.name, level: u.level, coins: u.coins, jokers: u.jokers, hints: u.hints, skips: u.skips || 0, extra: u.extra,
  solved: u.solved, skipped: u.skipped, points: u.points, bestIQ: u.bestIQ });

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

module.exports = { validId, pubOf, cleanName, newUser, applyEvent, scoreOf, publicState, readBody, send };
