// Prüft die Lied-Daten: 7 Genres, je 20 Lieder, kein Name und keine Kombination doppelt.
const assert = require('assert');
const M = require('../public/js/music.js').PandokuMusic;
const names = new Set();
assert.equal(M.GENRES.length, 7);
for (const g of M.GENRES) {
  const l = M.TRACKS[g.id];
  assert.equal(l.length, 20, g.name + ': 20 Lieder');
  const sig = new Set(l.map(t => [t.sc, t.pg.join(), t.v, t.b, t.s].join('|')));
  assert.equal(sig.size, 20, g.name + ': jede Kombination aus Akkordfolge, Spielart und Rhythmus nur einmal');
  for (const t of l) { assert.ok(!names.has(t.n), 'Name doppelt: ' + t.n); names.add(t.n); assert.ok(t.bpm > 40 && t.bpm < 200); }
  console.log(g.name.padEnd(10), 'Tempo', Math.min(...l.map(t => t.bpm)) + '–' + Math.max(...l.map(t => t.bpm)), ' Grundtöne', new Set(l.map(t => t.root)).size);
}
console.log('Musik-Test bestanden:', names.size, 'Lieder, alle verschieden.');
