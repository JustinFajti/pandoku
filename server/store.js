'use strict';
// Speicher: Upstash Redis über die REST-Schnittstelle (keine Pakete nötig).
// Vercel legt die Zugangsdaten als Umgebungsvariablen an, sobald der Speicher verbunden ist.

function findConfig() {
  const env = process.env;
  let url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  let token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    // Falls beim Verbinden ein eigener Präfix vergeben wurde (z. B. PANDOKU_KV_REST_API_URL)
    for (const key of Object.keys(env)) {
      const m = key.match(/^(.*)(KV_REST_API|UPSTASH_REDIS_REST)_URL$/);
      if (m && env[m[1] + m[2] + '_TOKEN']) { url = env[key]; token = env[m[1] + m[2] + '_TOKEN']; break; }
    }
  }
  return url && token ? { url: url.replace(/\/+$/, ''), token } : null;
}

// ----- Ersatz-Speicher im Arbeitsspeicher, nur für lokale Tests (PANDOKU_DEV_MEMORY=1) -----
const mem = { kv: new Map(), exp: new Map(), z: new Map(), h: new Map() };
function memExec(cmd) {
  const op = String(cmd[0]).toUpperCase(), key = cmd[1];
  const alive = (k) => { const e = mem.exp.get(k); if (e && e < Date.now()) { mem.kv.delete(k); mem.exp.delete(k); } return mem.kv.has(k); };
  switch (op) {
    case 'GET': return alive(key) ? mem.kv.get(key) : null;
    case 'SET': {
      const flags = cmd.slice(3).map((x) => String(x).toUpperCase());
      if (flags.includes('NX') && alive(key)) return null;
      mem.kv.set(key, String(cmd[2])); mem.exp.delete(key);
      const px = flags.indexOf('PX'); if (px >= 0) mem.exp.set(key, Date.now() + Number(flags[px + 1]));
      return 'OK';
    }
    case 'DEL': mem.exp.delete(key); return mem.kv.delete(key) ? 1 : 0;
    case 'ZADD': { if (!mem.z.has(key)) mem.z.set(key, new Map()); mem.z.get(key).set(String(cmd[3]), Number(cmd[2])); return 1; }
    case 'ZCARD': return mem.z.has(key) ? mem.z.get(key).size : 0;
    case 'ZREVRANGE': {
      const all = [...(mem.z.get(key) || new Map()).entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1));
      const stop = Number(cmd[3]) < 0 ? all.length : Number(cmd[3]) + 1, out = [];
      for (const [m, s] of all.slice(Number(cmd[2]), stop)) { out.push(m); out.push(String(s)); }
      return out;
    }
    case 'ZREVRANK': {
      const all = [...(mem.z.get(key) || new Map()).entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1));
      const i = all.findIndex((e) => e[0] === String(cmd[2])); return i < 0 ? null : i;
    }
    case 'ZREM': { const z = mem.z.get(key); return z && z.delete(String(cmd[2])) ? 1 : 0; }
    case 'HDEL': { const h = mem.h.get(key); return h && h.delete(String(cmd[2])) ? 1 : 0; }
    case 'HSET': { if (!mem.h.has(key)) mem.h.set(key, new Map()); mem.h.get(key).set(String(cmd[2]), String(cmd[3])); return 1; }
    case 'HMGET': { const h = mem.h.get(key) || new Map(); return cmd.slice(2).map((f) => (h.has(String(f)) ? h.get(String(f)) : null)); }
    default: throw new Error('unbekannter Befehl ' + op);
  }
}

function available() { return !!findConfig() || process.env.PANDOKU_DEV_MEMORY === '1'; }

// Führt mehrere Redis-Befehle in einem Rutsch aus und liefert die Ergebnisse als Liste.
async function exec(commands) {
  const cfg = findConfig();
  if (!cfg) {
    if (process.env.PANDOKU_DEV_MEMORY === '1') return commands.map(memExec);
    throw new Error('no_store');
  }
  const res = await fetch(cfg.url + '/pipeline', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + cfg.token, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands)
  });
  if (!res.ok) throw new Error('store_http_' + res.status);
  const data = await res.json();
  return data.map((d) => { if (d && d.error) throw new Error('store_' + d.error); return d ? d.result : null; });
}

module.exports = { available, exec };
