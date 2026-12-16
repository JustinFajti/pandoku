'use strict';
// Speicher für Konten und Bestenliste. Drei Wege, in dieser Reihenfolge:
//  1. Redis über eine normale Verbindung (REDIS_URL, so legt es die Redis-Cloud-Integration von Vercel an)
//  2. Upstash Redis über die REST-Schnittstelle (KV_REST_API_URL / UPSTASH_REDIS_REST_URL)
//  3. nur für lokale Tests: Speicher im Arbeitsspeicher (PANDOKU_DEV_MEMORY=1)

function restConfig() {
  const env = process.env;
  let url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  let token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    for (const key of Object.keys(env)) {
      const m = key.match(/^(.*)(KV_REST_API|UPSTASH_REDIS_REST)_URL$/);
      if (m && env[m[1] + m[2] + '_TOKEN']) { url = env[key]; token = env[m[1] + m[2] + '_TOKEN']; break; }
    }
  }
  return url && token ? { url: url.replace(/\/+$/, ''), token } : null;
}
function redisUrl() {
  const env = process.env;
  const direct = env.REDIS_URL || env.KV_URL || env.REDIS_TLS_URL;
  if (direct && /^rediss?:\/\//.test(direct)) return direct;
  for (const key of Object.keys(env)) {
    if (/REDIS_URL$/.test(key) && /^rediss?:\/\//.test(env[key])) return env[key];
  }
  return null;
}

// ----- Redis-Verbindung (wird zwischen Aufrufen wiederverwendet) -----
let client = null, clientUrl = null, triedPlain = false;
function getClient() {
  const url = redisUrl();
  if (!url) return null;
  if (client && clientUrl === url) return client;
  const Redis = process.env.PANDOKU_TEST_MOCK ? require('ioredis-mock') : require('ioredis');
  const useUrl = triedPlain ? url.replace(/^rediss:/, 'redis:') : url;
  client = new Redis(useUrl, { connectTimeout: 6000, maxRetriesPerRequest: 2, enableReadyCheck: true });
  clientUrl = url;
  client.on('error', (err) => {
    // Manche Redis-Cloud-Datenbanken haben kein TLS: dann einmal ohne TLS versuchen
    const msg = String(err && err.message || '');
    if (!triedPlain && /^rediss:/.test(url) && /(wrong version number|EPROTO|ssl|tls)/i.test(msg)) {
      triedPlain = true; try { client.disconnect(); } catch (e) { /* egal */ } client = null;
    }
  });
  return client;
}

// ----- Ersatz-Speicher im Arbeitsspeicher, nur für lokale Tests -----
const mem = { kv: new Map(), exp: new Map(), z: new Map(), h: new Map() };
function memAlive(k) { const e = mem.exp.get(k); if (e && e < Date.now()) { mem.kv.delete(k); mem.exp.delete(k); } return mem.kv.has(k); }
function zsorted(key) { return [...(mem.z.get(key) || new Map()).entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1)); }
function memExec(cmd) {
  const op = String(cmd[0]).toUpperCase(), key = cmd[1];
  switch (op) {
    case 'GET': return memAlive(key) ? mem.kv.get(key) : null;
    case 'SET': {
      const flags = cmd.slice(3).map((x) => String(x).toUpperCase());
      if (flags.includes('NX') && memAlive(key)) return null;
      mem.kv.set(key, String(cmd[2])); mem.exp.delete(key);
      const px = flags.indexOf('PX'); if (px >= 0) mem.exp.set(key, Date.now() + Number(flags[px + 1]));
      const ex = flags.indexOf('EX'); if (ex >= 0) mem.exp.set(key, Date.now() + Number(flags[ex + 1]) * 1000);
      return 'OK';
    }
    case 'EXPIRE': if (!memAlive(key)) return 0; mem.exp.set(key, Date.now() + Number(cmd[2]) * 1000); return 1;
    case 'DEL': mem.exp.delete(key); return mem.kv.delete(key) ? 1 : 0;
    case 'ZADD': { if (!mem.z.has(key)) mem.z.set(key, new Map()); mem.z.get(key).set(String(cmd[3]), Number(cmd[2])); return 1; }
    case 'ZREM': { const z = mem.z.get(key); return z && z.delete(String(cmd[2])) ? 1 : 0; }
    case 'ZSCORE': { const z = mem.z.get(key); return z && z.has(String(cmd[2])) ? String(z.get(String(cmd[2]))) : null; }
    case 'ZCARD': return mem.z.has(key) ? mem.z.get(key).size : 0;
    case 'ZREVRANGE': {
      const all = zsorted(key), stop = Number(cmd[3]) < 0 ? all.length : Number(cmd[3]) + 1, out = [];
      for (const [m, s] of all.slice(Number(cmd[2]), stop)) { out.push(m); out.push(String(s)); }
      return out;
    }
    case 'ZREVRANK': { const i = zsorted(key).findIndex((e) => e[0] === String(cmd[2])); return i < 0 ? null : i; }
    case 'ZRANGEBYSCORE': {
      const lo = cmd[2] === '-inf' ? -Infinity : Number(cmd[2]), hi = cmd[3] === '+inf' ? Infinity : Number(cmd[3]);
      let out = [...(mem.z.get(key) || new Map()).entries()].filter((e) => e[1] >= lo && e[1] <= hi).sort((a, b) => a[1] - b[1]).map((e) => e[0]);
      const li = cmd.map(String).indexOf('LIMIT'); if (li >= 0) out = out.slice(Number(cmd[li + 1]), Number(cmd[li + 1]) + Number(cmd[li + 2]));
      return out;
    }
    case 'HSET': { if (!mem.h.has(key)) mem.h.set(key, new Map()); for (let i = 2; i + 1 < cmd.length; i += 2) mem.h.get(key).set(String(cmd[i]), String(cmd[i + 1])); return (cmd.length - 2) >> 1; }
    case 'HSETNX': { if (!mem.h.has(key)) mem.h.set(key, new Map()); const h = mem.h.get(key); if (h.has(String(cmd[2]))) return 0; h.set(String(cmd[2]), String(cmd[3])); return 1; }
    case 'HGET': { const h = mem.h.get(key); return h && h.has(String(cmd[2])) ? h.get(String(cmd[2])) : null; }
    case 'HDEL': { const h = mem.h.get(key); return h && h.delete(String(cmd[2])) ? 1 : 0; }
    case 'HMGET': { const h = mem.h.get(key) || new Map(); return cmd.slice(2).map((f) => (h.has(String(f)) ? h.get(String(f)) : null)); }
    case 'HVALS': return [...(mem.h.get(key) || new Map()).values()];
    case 'HLEN': return (mem.h.get(key) || new Map()).size;
    default: throw new Error('unbekannter Befehl ' + op);
  }
}

function backend() {
  if (redisUrl()) return 'redis';
  if (restConfig()) return 'rest';
  if (process.env.PANDOKU_DEV_MEMORY === '1') return 'memory';
  return null;
}
function available() { return !!backend(); }

// Führt mehrere Befehle in einem Rutsch aus und liefert die Ergebnisse als Liste.
async function exec(commands) {
  const kind = backend();
  if (kind === 'redis') {
    const c = getClient();
    const res = await c.pipeline(commands.map((cmd) => [String(cmd[0]).toLowerCase()].concat(cmd.slice(1).map(String)))).exec();
    return res.map(([err, val]) => { if (err) throw err; return val; });
  }
  if (kind === 'rest') {
    const cfg = restConfig();
    const res = await fetch(cfg.url + '/pipeline', {
      method: 'POST', headers: { Authorization: 'Bearer ' + cfg.token, 'Content-Type': 'application/json' }, body: JSON.stringify(commands)
    });
    if (!res.ok) throw new Error('store_http_' + res.status);
    const data = await res.json();
    return data.map((d) => { if (d && d.error) throw new Error('store_' + d.error); return d ? d.result : null; });
  }
  if (kind === 'memory') return commands.map(memExec);
  throw new Error('no_store');
}

module.exports = { available, exec, backend };
