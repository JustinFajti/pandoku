'use strict';
// Prüft, dass überall dieselbe Version steht (sonst laden Geräte alte Dateien). Reparieren: node tools-version.js
const fs = require('fs'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..');
const build = /var BUILD = (\d+);/.exec(fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8'))[1];
const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const refs = html.match(/\/(?:css\/style\.css|js\/(?:engine|mascot|music|app)\.js)\?v=(\d+)/g) || [];
assert.equal(refs.length, 5, 'alle fünf Dateien mit ?v=');
refs.forEach((r) => assert.ok(r.endsWith('?v=' + build), r + ' passt nicht zu Version ' + build));
assert.ok(fs.readFileSync(path.join(root, 'public/sw.js'), 'utf8').includes("var V = '" + build + "';"), 'sw.js hat eine andere Version');
assert.equal(require(path.join(root, 'server/build.json')).build, Number(build), 'server/build.json hat eine andere Version');
console.log('Version ' + build + ' überall gleich.');
