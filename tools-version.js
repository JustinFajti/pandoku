// Version überall eintragen: node tools-version.js
// Liest BUILD aus public/js/app.js und schreibt es in index.html (?v=…) und sw.js (V = …).
const fs = require('fs');
const build = /var BUILD = (\d+);/.exec(fs.readFileSync('public/js/app.js', 'utf8'))[1];
let html = fs.readFileSync('public/index.html', 'utf8');
html = html.replace(/(\/(?:css\/style\.css|js\/(?:engine|mascot|app)\.js))\?v=\d+/g, '$1?v=' + build);
fs.writeFileSync('public/index.html', html);
let sw = fs.readFileSync('public/sw.js', 'utf8');
sw = sw.replace(/var V = '\d+';/, "var V = '" + build + "';");
fs.writeFileSync('public/sw.js', sw);
console.log('Version ' + build + ' eingetragen.');
