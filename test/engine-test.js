'use strict';
// Prüft die Level-Erzeugung: genau eine Lösung, gültige Lösung, immer gleich, ohne Raten lösbar.
const E = require('../public/js/engine.js');
let bad = 0, worst = 0, withGivens = 0, needed = 0;
const levels = [];
for (let l = 1; l <= 200; l++) levels.push(l);
[250, 300, 420, 600, 760, 1000, 1500, 2203, 3001, 5151].forEach((l) => levels.push(l));
for (const lv of levels) {
  const t0 = Date.now(), g = E.generate(lv), ms = Date.now() - t0;
  if (ms > worst) worst = ms;
  const again = E.generate(lv);
  if (JSON.stringify(again.reg) !== JSON.stringify(g.reg)) { bad++; console.log('nicht gleich', lv); }
  if (E.countSolutions(g.n, g.reg, 2, g.givens, g.sol) !== 1) { bad++; console.log('nicht eindeutig', lv); }
  if (g.givens.length) { withGivens++; if (E.countSolutions(g.n, g.reg, 2) > 1) needed++; }
  if (g.givens.length !== E.spec(lv).givens) { bad++; console.log('falsche Zahl Vorgaben', lv); }
  if (!E.isSolution(lv, g.sol)) { bad++; console.log('Lösung wird nicht erkannt', lv); }
  if (lv % 5 === 0) { const r = E.rate(g); if (!r.solved || r.kinds.reveal) { bad++; console.log('nur mit Raten lösbar', lv); } }
}
console.log(levels.length + ' Level geprüft, Fehler: ' + bad + ', längster Aufbau: ' + worst + ' ms, mit Vorgaben: ' + withGivens + ' (davon nötig: ' + needed + ')');
process.exit(bad ? 1 : 0);
