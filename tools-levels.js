'use strict';
// Feste Liste der Level 1 bis 1000: Fingerabdruck und Lösung. Der Server vergleicht jedes geschaffte Level damit,
// so spielen alle Spieler nachweislich dieselben Level. Neu bauen nach einer Änderung am Level-Bau:  node tools-levels.js
const fs = require('fs');
const E = require('./public/js/engine.js');
const MAX = Number(process.argv[2]) || 1000;
const items = {};
const t0 = Date.now();
for (let lv = 1; lv <= MAX; lv++) {
  const g = E.generate(lv);
  items[lv] = [E.fingerprint(g.n, g.reg, g.givens), g.sol.map((c) => c.toString(36)).join('.')];
  if (lv % 100 === 0) console.log('Level', lv, Math.round((Date.now() - t0) / 1000) + ' s');
}
fs.writeFileSync(__dirname + '/server/level-list.json', JSON.stringify({ v: E.VERSION, max: MAX, items }));
console.log('fertig:', MAX, 'Level');
