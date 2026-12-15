'use strict';
// Baut die Beispiel-Level für die Level-Vorschau einmal vor (dieselben Level wie im Spiel).
// Aufruf nach jeder Änderung am Level-Bau:  node tools-preview.js
const fs = require('fs');
const E = require('./public/js/engine.js');
const LEVELS = [1, 15, 47, 100, 248, 501, 1000, 2503, 5000, 10001];
const out = { v: E.VERSION, items: {} };
for (const lv of LEVELS) {
  const t = Date.now(), g = E.generate(lv);
  out.items[lv] = g.reg.map((x) => x.toString(36)).join('') + '|' + (g.givens || []).map((r) => r * g.n + g.sol[r]).join('.');
  console.log('Level', lv, g.n + '×' + g.n, Date.now() - t, 'ms');
}
fs.writeFileSync(__dirname + '/public/js/preview-levels.json', JSON.stringify(out));
