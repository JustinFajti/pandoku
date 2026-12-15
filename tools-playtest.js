'use strict';
// Spielbarkeits-Test: baut viele Level, misst Größe, Vorgaben, Schwierigkeit (Tipp-Löser), Bauzeit und spielt die Coins durch.
//   node tools-playtest.js            → Level 1–1000 komplett, danach Stichproben bis 5000
//   node tools-playtest.js 300        → nur Level 1–300
const E = require('./public/js/engine.js');
const MAX = Number(process.argv[2]) || 1000;
const levels = [];
for (let lv = 1; lv <= MAX; lv++) levels.push(lv);
if (!process.argv[2]) for (let lv = 1003; lv <= 5000; lv += 23) levels.push(lv);
const BANDS = [[1, 10], [11, 30], [31, 70], [71, 150], [151, 300], [301, 600], [601, 1000], [1001, 2000], [2001, 5000]];
const rows = [];
for (const lv of levels) {
  const sp = E.spec(lv), t = Date.now(), g = E.generate(lv), ms = Date.now() - t, r = E.rate(g);
  const need = g.givens.length ? E.countSolutions(g.n, g.reg, 2) > 1 : true;
  rows.push({ lv, n: g.n, tier: sp.tier, boss: sp.boss, want: sp.givens, got: g.givens.length, need, ms, solved: r.solved, score: r.score, steps: r.steps, iq: sp.iq, kinds: r.kinds });
}
const pct = (a, b) => b ? Math.round(100 * a / b) + '%' : '–';
const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
console.log('Band        Level  Feld      mit Vorgabe (geplant/echt)  logisch lösbar  Schwierigkeit (Median, pro Feld)  Bauzeit max');
for (const [a, b] of BANDS) {
  const r = rows.filter((x) => x.lv >= a && x.lv <= b);
  if (!r.length) continue;
  const ns = r.map((x) => x.n), sc = r.map((x) => x.score), per = r.map((x) => x.score / x.n);
  console.log(`${String(a).padStart(4)}–${String(b).padEnd(5)} ${String(r.length).padStart(5)}  ${Math.min(...ns)}–${Math.max(...ns)}`.padEnd(30) +
    `${pct(r.filter((x) => x.want).length, r.length)} / ${pct(r.filter((x) => x.got).length, r.length)}`.padEnd(28) +
    `${pct(r.filter((x) => x.solved).length, r.length)}`.padEnd(16) + `${Math.round(med(sc))}, ${med(per).toFixed(1)}`.padEnd(34) + Math.max(...r.map((x) => x.ms)) + ' ms');
}
const miss = rows.filter((x) => x.want && !x.got), notNeeded = rows.filter((x) => x.got && !x.need), unsolved = rows.filter((x) => !x.solved);
console.log('\nVorgabe geplant, aber nicht gebaut:', miss.length, miss.slice(0, 12).map((x) => x.lv).join(' '));
console.log('Vorgabe nicht nötig:', notNeeded.length, '| nicht rein logisch lösbar:', unsolved.length, unsolved.slice(0, 12).map((x) => x.lv).join(' '));
// Ausreißer: deutlich schwerer als die Level drumherum (ohne Bosse)
const spikes = [];
for (let i = 0; i < rows.length; i++) {
  const x = rows[i]; if (x.boss || x.tier === 'E' || x.lv > MAX) continue;   // Extrem und Boss sind absichtlich schwerer
  const around = rows.filter((y) => y.lv !== x.lv && Math.abs(y.lv - x.lv) <= 6 && !y.boss).map((y) => y.score / y.n);
  if (around.length >= 6 && x.score / x.n > 2.6 * med(around) && x.score > 40) spikes.push(x.lv);
}
const slow = rows.filter((x) => x.ms > 1500).map((x) => x.lv + ' (' + x.n + '×' + x.n + ', ' + (x.ms / 1000).toFixed(1) + ' s)');
console.log('Bauzeit über 1,5 s (am Rechner):', slow.length, slow.slice(0, 10).join(', '));
console.log('Ausreißer unter Leicht/Mittel/Schwer (über 2,6× so schwer wie die Nachbarn):', spikes.length, spikes.slice(0, 20).join(' '));
// Erste Level mit Vorgabe und Abstände
const withG = rows.filter((x) => x.got && x.lv <= MAX).map((x) => x.lv);
console.log('Erste Level mit Vorgabe:', withG.slice(0, 15).join(' '));
const big = rows.filter((x) => x.got && x.lv > 1000).map((x) => x.lv + ' (' + x.n + '×' + x.n + (x.boss ? ', Boss' : '') + ')');
console.log('Vorgaben über Level 1000:', big.length, big.slice(0, 10).join(', '));

// ---------- Coins durchspielen: drei Spieler-Typen ----------
const P = E.RULES.prices;
function play(name, mistakeRate, hintRate) {
  let coins = E.RULES.startCoins, streak = 0, hints = E.RULES.startHints, bought = { hint: 0, hintpack: 0 }, milestones = {}, hintsUsed = 0;
  let seed = 12345; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (const x of rows) {
    if (x.lv > MAX) break;
    const sp = E.spec(x.lv), hard = x.score / x.n;
    let mistakes = 0; for (let k = 0; k < 3; k++) if (rnd() < mistakeRate * Math.min(2, hard / 4)) mistakes++;
    let aids = 0;
    if (rnd() < hintRate * Math.min(2, hard / 4)) { if (hints === 0 && coins >= P.hintpack) { coins -= P.hintpack; hints += 5; bought.hintpack++; } else if (hints === 0 && coins >= P.hint) { coins -= P.hint; hints++; bought.hint++; } if (hints) { hints--; aids = 1; hintsUsed++; } }
    if (mistakes >= 3) { streak = 0; continue; }   // verloren, nochmal (vereinfacht: zählt als neuer Versuch ohne Coins)
    streak++;
    coins += E.reward(sp, mistakes, aids, streak).total;
    if ([10, 50, 100, 300, 1000].includes(x.lv)) milestones[x.lv] = coins;
  }
  console.log(`${name.padEnd(11)} Coins bei Level 10/50/100/300/1000: ${[10, 50, 100, 300, 1000].map((l) => milestones[l] ?? '–').join(' / ')}  | Tipps benutzt ${hintsUsed}, gekauft einzeln ${bought.hint}, als Paket ${bought.hintpack}`);
}
console.log('\nCoins (ohne Ausgaben außer Tipps):');
play('Vorsichtig', 0.05, 0.05); play('Normal', 0.15, 0.15); play('Hastig', 0.3, 0.3);
