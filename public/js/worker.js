/* Baut Level im Hintergrund, damit die Oberfläche nie stockt. */
importScripts('/js/engine.js' + self.location.search);   // gleiche Version wie die Seite
self.onmessage = function (ev) {
  var d = self.PandokuEngine.generate(ev.data.level);
  self.postMessage({ level: d.level, n: d.n, reg: d.reg, sol: d.sol, givens: d.givens || [] });
};
