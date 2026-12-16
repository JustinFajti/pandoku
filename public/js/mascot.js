/*
 * Pandoku – der Panda auf dem Startbildschirm, als fein aufgelöste Pixel-Art.
 * Der Panda hat ein kleines Skelett (Körper, Kopf, Arme, Beine) und spielt ein Programm aus Schritten ab:
 * umschauen, laufen, winken, tanzen, Anlauf nehmen, Rolle, Bambus schnappen und essen, Nickerchen …
 * Jedes Bild wird zuerst mit Licht und Schatten gezeichnet und dann in echte Pixel umgerechnet:
 * feste Farbpalette, Fell-Körnung zwischen den Farbstufen, 12 Bilder pro Sekunde wie bei einem Sprite.
 * Antippen: der Panda schaut dich an. Doppelt antippen: er lächelt, winkt, und Herzen steigen auf.
 */
(function () {
  'use strict';
  // Läuft entweder im Hintergrund-Thread (Worker mit OffscreenCanvas, die Seite bleibt dann flüssig) oder direkt auf der Seite.
  var IN_WORKER = typeof document === 'undefined';
  var SRC = !IN_WORKER && document.currentScript ? document.currentScript.src : '';
  function mk(w, h) {
    if (IN_WORKER) return new OffscreenCanvas(w, h);
    var cv = document.createElement('canvas'); cv.width = w; cv.height = h; return cv;
  }
  function now() { return performance.now() / 1000; }
  var W = 440, H = 290, GROUND = 262, SC = 1.2, BEAT = 0.5, BL = 0.22;
  var PXS = 0.6, LW = Math.round(W * PXS), LH = Math.round(H * PXS), SS = 3, HW = LW * SS, HH = LH * SS, FPS = 12;
  var ROLL = Math.PI * 2 * 30 * SC;                 // eine volle Umdrehung der eingerollten Kugel
  var X_MID = 220, X_SIT = 330, X_RUN = X_SIT - ROLL;
  var STALK_X = 384, SHOOT_H = 75, SHOOT_ANG = -2.06;
  var INK = '#1A1628', WHITE = '#FFFDF6', PINK = '#F5A3B5', TONGUE = '#F27D95';
  var G1 = '#6DB35A', G2 = '#9AD67C', G3 = '#478F3F', G4 = '#2F6B34', GB = '#C6E3B6', GB2 = '#DDF0D2', GB3 = '#AFD29C';
  var NOTE_COLS = ['#8C6FE6', '#E0577A', '#F0A04B', '#4FB3A9'];

  var view = null, vctx = null, c = null, low = null, lctx = null, out = null, O32 = null;
  var running = false, raf = 0, t0 = 0, lastIdx = -1, paused = 0, holding = false, tapAt = -10, react = null, userName = '', bubble = null;
  var reduce = !IN_WORKER && !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var cssW = 360, dpr = 1, want = false, ready = false;
  var animT = 0;   // Zeit im Ablauf des Pandas: läuft nur, solange er zu sehen ist, und wird gespeichert
  var FX = [], FXOFF = false;
  function fx(o) { if (!FXOFF) FX.push(o); }

  // ---------- Pixel: Palette, Körnung, Umrechnung ----------
  // Jede Reihe ist ein Farbverlauf von dunkel nach hell. Ein Bildpunkt bekommt eine der beiden Nachbarfarben seiner Reihe.
  var RAMPS = [
    ['#120E1C', '#1E1A2E', '#2D2942', '#413D5A', '#5D5978', '#86829B', '#AFABBB', '#D2CED3', '#ECE7DF', '#FFFDF6'],   // Fell
    ['#1F4A2A', '#2F6B34', '#478F3F', '#6DB35A', '#9AD67C', '#C8ECAA'],                                               // Bambus
    ['#8FBA7E', '#AFD29C', '#C6E3B6', '#DDF0D2'],                                                                     // Bambus im Hintergrund
    ['#9E2F4E', '#C9456A', '#E0577A', '#F27D95', '#F5A3B5', '#FBD3DA'],                                               // Rosa
    ['#8E7B5E', '#B5A385', '#CFC3AE', '#EADFCB', '#F6EEDF'],                                                          // Boden
    ['#5B41B5', '#8C6FE6', '#BBA8F3'], ['#C2741F', '#F0A04B', '#F9CD92'], ['#2D857C', '#4FB3A9', '#93D9D1'],          // Noten
    ['#22408A', '#3F6FD8', '#9DBBF2']                                                                                // Blau (Kleidung)
  ];
  var PAL = [], SEGS = [], LUT_A = new Uint8Array(32768), LUT_B = new Uint8Array(32768), LUT_T = new Uint8Array(32768), NOISE = new Uint8Array(4096);
  (function () {
    var rgb = [], i, j, k;
    for (i = 0; i < RAMPS.length; i++) for (j = 0; j < RAMPS[i].length; j++) {
      var h = parseInt(RAMPS[i][j].slice(1), 16), col = [h >> 16, (h >> 8) & 255, h & 255];
      if (j > 0) SEGS.push([rgb.length - 1, rgb.length]);
      rgb.push(col); PAL.push((255 << 24 | col[2] << 16 | col[1] << 8 | col[0]) >>> 0);
    }
    for (k = 0; k < 32768; k++) {
      var r = (k >> 10) << 3 | (k >> 12), g = ((k >> 5) & 31) << 3 | ((k >> 7) & 7), b = (k & 31) << 3 | ((k >> 2) & 7), best = 1e12;
      for (i = 0; i < SEGS.length; i++) {
        var A = rgb[SEGS[i][0]], B = rgb[SEGS[i][1]], dr = B[0] - A[0], dg = B[1] - A[1], db = B[2] - A[2];
        var t = (2 * (r - A[0]) * dr + 4 * (g - A[1]) * dg + (b - A[2]) * db) / (2 * dr * dr + 4 * dg * dg + db * db);
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        var er = r - A[0] - dr * t, eg = g - A[1] - dg * t, eb = b - A[2] - db * t, d = 2 * er * er + 4 * eg * eg + eb * eb;
        if (d < best) { best = d; LUT_A[k] = SEGS[i][0]; LUT_B[k] = SEGS[i][1]; t = (t - 0.5) * 1.25 + 0.5; LUT_T[k] = Math.round((t < 0 ? 0 : t > 1 ? 1 : t) * 255); }
      }
    }
    for (k = 0; k < 4096; k++) {                          // Körnung: gleichmäßig verteilt, aber nicht wie ein Schachbrett
      var x = k & 63, y = k >> 6, n = 52.9829189 * ((0.06711056 * x + 0.00583715 * y) % 1);
      NOISE[k] = Math.min(254, Math.max(1, Math.floor((n - Math.floor(n)) * 256)));
    }
  })();
  // Holt das fein gezeichnete Bild ab und macht daraus Pixel. ox/oy verschieben die Körnung, damit sie am Panda klebt.
  // Schnell: der Browser nimmt per „nächster Nachbar“ genau das mittlere Pixel jedes 3×3-Blocks, wir lesen nur das kleine Bild.
  var smp = null, sctx = null;
  function grab(over, ox, oy) {
    if (!smp) { smp = mk(LW, LH); sctx = smp.getContext('2d', { willReadFrequently: true }); }
    sctx.imageSmoothingEnabled = false; sctx.clearRect(0, 0, LW, LH);
    sctx.drawImage(c.canvas, 0, 0, HW, HH, 0, 0, LW, LH);
    var src = new Uint32Array(sctx.getImageData(0, 0, LW, LH).data.buffer), x, y, v, a, th, key, row, o;
    if (!over) O32.fill(0);
    for (y = 0; y < LH; y++) {
      row = y * LW; o = row;
      for (x = 0; x < LW; x++) {
        v = src[row + x]; a = v >>> 24;
        if (a < (over ? 56 : 128)) continue;
        th = NOISE[((y - oy) & 63) << 6 | ((x - ox) & 63)];
        if (over && a < 200 && a < 56 + th * 0.56) continue;   // halb durchsichtig = löst sich in Pixel auf
        key = ((v & 0xF8) << 7) | ((v >> 6) & 0x3E0) | ((v >> 19) & 0x1F);
        O32[o + x] = PAL[LUT_T[key] > th ? LUT_B[key] : LUT_A[key]];
      }
    }
  }
  // Licht von links oben: dunkles und helles Fell
  function gDark(x, y, r) {
    var g = c.createRadialGradient(x - r * 0.42, y - r * 0.48, r * 0.05, x, y, r * 1.3);
    g.addColorStop(0, '#5D5978'); g.addColorStop(0.3, '#3A3652'); g.addColorStop(0.7, '#201C30'); g.addColorStop(1, '#120E1C');
    return g;
  }
  function gLight(x, y, r) {
    var g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r * 1.18);
    g.addColorStop(0, '#FFFDF6'); g.addColorStop(0.5, '#F7F2E9'); g.addColorStop(0.78, '#DAD5D8'); g.addColorStop(1, '#A39EB3');
    return g;
  }

  // ---------- Helfer ----------
  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  function ease(x) { x = clamp01(x); return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; }
  function seg(t, a, b) { return clamp01((t - a) / (b - a)); }
  function hump(t, a, b) { return Math.sin(Math.PI * seg(t, a, b)); }
  function L(a, b, t) { return a + (b - a) * t; }
  function L2(a, b, t) { return [L(a[0], b[0], t), L(a[1], b[1], t)]; }
  function B3(st, si, tk, s, k) { return L(L(st, si, s), tk, k); }
  function ell(x, y, rx, ry, rot) { c.beginPath(); c.ellipse(x, y, Math.max(rx, 0.01), Math.max(ry, 0.01), rot || 0, 0, 6.2832); }
  function fillEll(x, y, rx, ry, col, rot) { ell(x, y, rx, ry, rot); c.fillStyle = col; c.fill(); }
  function leaf(x, y, ang, len, w, col, edge) {
    c.save(); c.translate(x, y); c.rotate(ang);
    c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(len * 0.45, -w, len, 0); c.quadraticCurveTo(len * 0.45, w, 0, 0);
    c.fillStyle = col; c.fill();
    if (edge) { c.lineWidth = 1.5; c.strokeStyle = edge; c.stroke(); }
    c.restore();
  }

  // ---------- Bambus und Boden ----------
  var FRONT = [[22, 236, 11, 0.0], [44, 178, 9, 1.3], [64, 118, 7, 2.1], [STALK_X, 150, 9, 0.7], [404, 232, 11, 2.6], [424, 186, 9, 1.9]];
  var BACK = [[8, 200, 7, 0.4], [34, 252, 8, 1.7], [80, 150, 6, 2.9], [368, 206, 7, 2.2], [394, 256, 8, 0.9], [436, 160, 6, 1.4]];
  function stalk(sp, idx, T, back) {
    var x = sp[0], h = sp[1], w = sp[2], ph = sp[3];
    var n = Math.max(2, Math.round(h / 38)), sway = Math.sin(T * 0.8 + ph) * h * 0.014, pts = [], i;
    for (i = 0; i <= n; i++) { var f = i / n; pts.push([x + sway * f * f, GROUND - h * f]); }
    var c1 = back ? GB : G1, c2 = back ? GB2 : G2, c3 = back ? GB3 : G3;
    function path(off) { c.beginPath(); c.moveTo(pts[0][0] + off, pts[0][1] + 4); for (var j = 1; j <= n; j++) c.lineTo(pts[j][0] + off, pts[j][1]); }
    c.lineCap = 'butt'; c.lineJoin = 'round';
    path(0); c.strokeStyle = c1; c.lineWidth = w; c.stroke();
    fillEll(pts[n][0], pts[n][1], w / 2, w / 2.4, c1);
    path(-w * 0.24); c.strokeStyle = c2; c.lineWidth = w * 0.2; c.stroke();
    path(w * 0.32); c.strokeStyle = c3; c.globalAlpha = 0.55; c.lineWidth = w * 0.16; c.stroke(); c.globalAlpha = 1;
    c.lineCap = 'round'; c.strokeStyle = c3; c.lineWidth = back ? 1.6 : 2.2;
    for (i = 1; i < n; i++) { c.beginPath(); c.moveTo(pts[i][0] - w / 2 - 1, pts[i][1]); c.lineTo(pts[i][0] + w / 2 + 1, pts[i][1]); c.stroke(); }
    for (i = 2; i <= n; i++) {                           // Blätter
      if (i < n && (i + idx) % 2) continue;
      if (!back && x === STALK_X && i === 2) continue;   // hier wächst der Trieb
      var side = (i + idx) % 4 < 2 ? 1 : -1, px = pts[i][0], py = pts[i][1], sw = Math.sin(T * 1.4 + ph + i) * 0.08, k;
      var angs = i === n ? [-1.9, -1.2, -0.5, -2.6] : [-0.95, -0.4, 0.12];
      for (k = 0; k < angs.length; k++) {
        var a = (side > 0 ? angs[k] : Math.PI - angs[k]) + sw * (k + 1) * 0.6, len = (back ? 15 : 21) + ((i * 7 + k * 5 + idx * 3) % 7);
        leaf(px + side * w * 0.3, py + 1, a, len, back ? 3.2 : 4.4, k % 2 ? c2 : c1, back ? null : G3);
      }
    }
    return pts;
  }
  function shootShape(x, y, ang, len, lw) {
    if (len < 0.6) return;
    var dx = Math.cos(ang), dy = Math.sin(ang), ex = x + dx * len, ey = y + dy * len;
    c.lineCap = 'round';
    c.beginPath(); c.moveTo(x - dx * 5, y - dy * 5); c.lineTo(ex, ey);
    c.strokeStyle = G3; c.lineWidth = lw + 2; c.stroke();
    c.strokeStyle = G1; c.lineWidth = lw; c.stroke();
    c.beginPath(); c.moveTo(x - dx * 4 - dy * lw * 0.2, y - dy * 4 + dx * lw * 0.2); c.lineTo(ex - dy * lw * 0.2, ey + dx * lw * 0.2);
    c.strokeStyle = G2; c.lineWidth = lw * 0.26; c.stroke();
    c.strokeStyle = G3; c.lineWidth = 1.4;
    for (var k = 10; k < len - 2; k += 10) { c.beginPath(); c.moveTo(x + dx * k - dy * lw / 2, y + dy * k + dx * lw / 2); c.lineTo(x + dx * k + dy * lw / 2, y + dy * k - dx * lw / 2); c.stroke(); }
    if (len > 9) { leaf(ex, ey, ang - 0.75, 13, 3.4, G2, G3); leaf(ex, ey, ang + 0.55, 11, 3, G1, G3); }
  }
  var DARK = false, BARE = false;   // BARE: der Panda steht auf einer Box, nur ein Bambus neben ihm
  function background(T, shootA, tug) {
    var i, pts;
    if (BARE) {
      stalk(BACK[3], 4, T, true);
      for (i = 0; i < FRONT.length; i++) if (FRONT[i][0] === STALK_X) pts = stalk(FRONT[i], i, T, false);
    } else {
      for (i = 0; i < BACK.length; i++) stalk(BACK[i], i + 1, T, true);
      for (i = 0; i < FRONT.length; i++) { var p2 = stalk(FRONT[i], i, T, false); if (FRONT[i][0] === STALK_X) pts = p2; }
    }
    if (!BARE) fillEll(W / 2, GROUND + 6.5, W * 0.49, 8, DARK ? '#1E1A2E' : '#CFC3AE');
    if (!BARE) fillEll(W / 2, GROUND + 5, W * 0.49, 8, DARK ? '#2D2942' : '#EADFCB');
    if (shootA > 0.01) {
      c.save(); c.translate(pts[2][0] - 2, GROUND - SHOOT_H); c.scale(shootA, shootA);
      shootShape(0, 0, SHOOT_ANG + (tug || 0), 36, 6.4);
      c.restore();
    }
  }
  function grass(T) {
    var xs = BARE ? [356, 396] : [14, 58, 100, 152, 204, 258, 306, 352, 400, 430];
    c.lineCap = 'round'; c.lineWidth = 2.4;
    for (var i = 0; i < xs.length; i++) {
      var x = xs[i], sw = Math.sin(T * 1.6 + i) * 1.2;
      c.strokeStyle = i % 2 ? G1 : G2;
      c.beginPath(); c.moveTo(x, GROUND + 6); c.quadraticCurveTo(x - 2, GROUND - 2, x - 5 + sw, GROUND - 6); c.stroke();
      c.beginPath(); c.moveTo(x + 2, GROUND + 6); c.quadraticCurveTo(x + 2, GROUND - 5, x + 2 + sw, GROUND - 10); c.stroke();
      c.beginPath(); c.moveTo(x + 4, GROUND + 6); c.quadraticCurveTo(x + 7, GROUND - 1, x + 9 + sw, GROUND - 5); c.stroke();
    }
  }

  // ---------- Aussehen: Panda oder Pandadame, Kopf, Brille, Hals, Oberteil, Hose, Schuhe ----------
  // STYLE-Text: 'g|kopf|brille|hals|oberteil|hose|schuhe', jedes Teil als 'id:farbe' (wie in engine.js).
  // Farben nur aus der Palette oben, dann bleibt alles echte Pixel-Art. d = dunkel, m = mittel, l = hell.
  var COLS = {
    pink: { d: '#C9456A', m: '#E0577A', l: '#F5A3B5' }, purple: { d: '#5B41B5', m: '#8C6FE6', l: '#BBA8F3' }, orange: { d: '#C2741F', m: '#F0A04B', l: '#F9CD92' },
    teal: { d: '#2D857C', m: '#4FB3A9', l: '#93D9D1' }, green: { d: '#2F6B34', m: '#478F3F', l: '#9AD67C' }, blue: { d: '#22408A', m: '#3F6FD8', l: '#9DBBF2' },
    black: { d: '#1E1A2E', m: '#2D2942', l: '#5D5978' }, gray: { d: '#2D2942', m: '#413D5A', l: '#86829B' }, white: { d: '#AFABBB', m: '#ECE7DF', l: '#FFFDF6' }
  };
  var PARTS = ['hat', 'eyes', 'neck', 'body', 'legs', 'feet', 'back', 'fx', 'hand', 'wrist'], FLYING = 0, FLYER = { angel: 1, dragon: 1, butterfly: 1, jetpack: 1 }, AT = 0,   // AT: Zeit für bewegte Teile (Flügel, Flammen …)
    HAT_TOP = { horns: -56, catears: -54, bunny: -80, party: -66, wizard: -72, tophat: -68, crown: -57, beanie: -50, catphones: -56, straw: -46, cap: -42, phones: -47, headset: -47 }, SLEEVED = { hoodie: 1, winter: 1, suit: 1, tech: 1, puffer: 1, shiny: 1, parka: 1 };
  function parseStyle(str) {
    var a = String(str || '').split('|'), o = { g: a[0] === 'w' ? 'w' : 'm', c: {} };
    PARTS.forEach(function (k, i) { var v = String(a[i + 1] || '').split(':'); o[k] = v[0] || ''; o.c[k] = COLS[v[1]] || COLS.black; o.c[k].id = v[1] || 'black'; });
    return o;
  }
  var STYLE = parseStyle('m');
  function shape(path, fill, stroke, lw) {
    c.beginPath(); path(); if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.lineWidth = lw || 2.2; c.strokeStyle = stroke; c.lineJoin = 'round'; c.stroke(); }
  }
  function heartPath(x, y, s) {
    c.moveTo(x, y + 7 * s); c.bezierCurveTo(x - 13 * s, y - 2 * s, x - 7 * s, y - 12 * s, x, y - 5 * s); c.bezierCurveTo(x + 7 * s, y - 12 * s, x + 13 * s, y - 2 * s, x, y + 7 * s);
  }
  function drawBalaclava(f, C) {                           // Sturmhaube: alles bedeckt, nur die Augen schauen raus
    c.save();
    shape(function () { c.ellipse(0, 0, 38.6, 33.6, 0, 0, 6.2832); c.ellipse(f, -1, 29, 13.5, 0, 0, 6.2832); }, null);
    c.fillStyle = C.m; c.fill('evenodd');
    c.beginPath(); c.ellipse(0, 0, 38.6, 33.6, 0, 0, 6.2832); c.clip();
    c.globalAlpha = 0.4; c.beginPath(); c.ellipse(14, 26, 34, 16, 0, 0, 6.2832); c.ellipse(f, -1, 29, 13.5, 0, 0, 6.2832); c.fillStyle = C.d; c.fill('evenodd'); c.globalAlpha = 1;
    c.strokeStyle = C.l; c.lineWidth = 1.8; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-14, -29); c.quadraticCurveTo(0, -33, 14, -29); c.moveTo(-9, 24); c.lineTo(9, 24); c.stroke();
    c.restore();
    c.lineWidth = 2.6; c.strokeStyle = INK; ell(0, 0, 38.6, 33.6); c.stroke();
    c.lineWidth = 2.2; ell(f, -1, 29, 13.5); c.stroke();
  }
  function drawPhones(C, o, kind) {
    c.lineCap = 'round';
    c.lineWidth = 7; c.strokeStyle = INK; c.beginPath(); c.ellipse(o * 0.5, -18, 37, 27, 0, Math.PI * 1.07, Math.PI * 1.93); c.stroke();
    c.lineWidth = 4.4; c.strokeStyle = C.m; c.stroke();
    if (kind === 'catphones') {
      for (var e = -1; e <= 1; e += 2) {
        shape(function () { c.moveTo(e * 26 + o * 0.5, -37); c.lineTo(e * 22 + o * 0.5, -55); c.lineTo(e * 10 + o * 0.5, -43); c.closePath(); }, C.m, INK, 2.2);
        shape(function () { c.moveTo(e * 22.5 + o * 0.5, -41); c.lineTo(e * 21 + o * 0.5, -50); c.lineTo(e * 14.5 + o * 0.5, -43.5); c.closePath(); }, C.l);
      }
    }
    for (var sd = -1; sd <= 1; sd += 2) {
      shape(function () { c.ellipse(sd * 37 + o * 0.5, -8, 8.5, 12.5, 0, 0, 6.2832); }, C.d, INK, 2.3);
      fillEll(sd * 37 + o * 0.5 - sd * 1.5, -10, 3.4, 6, C.l);
    }
    if (kind === 'headset') {                              // Mikrofon am Bügel
      c.lineWidth = 3.4; c.strokeStyle = INK; c.beginPath(); c.moveTo(-37 + o * 0.5, 3); c.quadraticCurveTo(-36, 24, -16 + o, 25); c.stroke();
      shape(function () { c.ellipse(-13 + o, 25, 5, 3.8, 0, 0, 6.2832); }, C.m, INK, 2);
    }
  }
  function drawHat(kind, f, C) {
    var o = f * 0.35, alt = C.id === 'pink' ? '#FFFDF6' : '#C9456A';
    c.lineCap = 'round';
    if (kind === 'cap') {                                  // Basecap, Schirm schräg nach vorn
      c.save(); c.beginPath(); c.rect(-60, -80, 120, 62); c.clip();
      shape(function () { c.ellipse(o, -19, 31, 19, 0, 0, 6.2832); }, C.m, INK, 2.4);
      c.restore();
      shape(function () { c.moveTo(-31 + o, -19); c.lineTo(31 + o, -19); }, null, INK, 2.4);
      fillEll(o - 9, -30, 9, 4, C.l, -0.3);
      shape(function () { c.ellipse(20 + o, -19, 22, 5.5, 0.12, 0, 6.2832); }, C.d, INK, 2.2);
      fillEll(o, -38, 3.4, 2.6, C.d);
    } else if (kind === 'beanie') {                        // Strickmütze mit Bommel
      c.save(); c.beginPath(); c.rect(-60, -80, 120, 64); c.clip();
      shape(function () { c.ellipse(o, -17, 32, 22, 0, 0, 6.2832); }, C.m, INK, 2.4);
      c.restore();
      c.strokeStyle = C.d; c.lineWidth = 2;
      for (var i = -2; i <= 2; i++) { c.beginPath(); c.moveTo(o + i * 10, -18); c.quadraticCurveTo(o + i * 11, -30, o + i * 7, -37); c.stroke(); }
      shape(function () { c.roundRect ? c.roundRect(-34 + o, -22, 68, 10, 5) : c.rect(-34 + o, -22, 68, 10); }, C.d, INK, 2.2);
      fillEll(o, -41, 7.5, 7, C.l); c.lineWidth = 2; c.strokeStyle = INK; ell(o, -41, 7.5, 7); c.stroke();
    } else if (kind === 'tophat') {                        // Zylinder
      shape(function () { c.ellipse(o, -27, 33, 6.5, 0, 0, 6.2832); }, C.d, INK, 2.2);
      shape(function () { c.moveTo(-19 + o, -28); c.lineTo(-17 + o, -66); c.lineTo(17 + o, -66); c.lineTo(19 + o, -28); c.closePath(); }, C.m, INK, 2.4);
      shape(function () { c.rect(-18.6 + o, -36, 37.2, 6); }, alt);
      fillEll(o - 9, -55, 3, 7, C.l);
    } else if (kind === 'crown') {                         // Krone
      shape(function () {
        c.moveTo(-22 + o, -26); c.lineTo(-24 + o, -50); c.lineTo(-13 + o, -38); c.lineTo(o, -55); c.lineTo(13 + o, -38); c.lineTo(24 + o, -50); c.lineTo(22 + o, -26); c.closePath();
      }, C.m, C.d, 2.4);
      fillEll(o - 6, -41, 3, 6, C.l);
      fillEll(-24 + o, -51, 3, 3, C.l); fillEll(o, -56, 3.4, 3.4, C.l); fillEll(24 + o, -51, 3, 3, C.l);
      fillEll(o, -31, 3.4, 3.2, alt); fillEll(-13 + o, -31, 2.6, 2.6, '#FFFDF6'); fillEll(13 + o, -31, 2.6, 2.6, '#FFFDF6');
    } else if (kind === 'straw') {                         // Strohhut, das Band hat die Farbe
      shape(function () { c.ellipse(o, -24, 50, 10, 0, 0, 6.2832); }, '#EADFCB', '#8E7B5E', 2.4);
      c.save(); c.beginPath(); c.rect(-60, -80, 120, 56); c.clip();
      shape(function () { c.ellipse(o, -25, 23, 19, 0, 0, 6.2832); }, '#CFC3AE', '#8E7B5E', 2.4);
      c.restore();
      shape(function () { c.rect(-22.5 + o, -32, 45, 6); }, C.m);
      fillEll(o - 8, -38, 6, 3, '#F6EEDF', -0.2);
    } else if (kind === 'phones' || kind === 'headset' || kind === 'catphones') { drawPhones(C, o, kind);
    } else if (kind === 'horns') {                         // Hörner
      for (var hs2 = -1; hs2 <= 1; hs2 += 2) {
        shape(function () { c.moveTo(hs2 * 11 + o, -30); c.quadraticCurveTo(hs2 * 13 + o, -50, hs2 * 30 + o, -57); c.quadraticCurveTo(hs2 * 27 + o, -42, hs2 * 24 + o, -26); c.closePath(); }, C.m, INK, 2.3);
        c.strokeStyle = C.l; c.lineWidth = 1.8; c.beginPath(); c.moveTo(hs2 * 15 + o, -34); c.quadraticCurveTo(hs2 * 17 + o, -46, hs2 * 25 + o, -51); c.stroke();
      }
    } else if (kind === 'catears' || kind === 'bunny') {   // Haarreif mit Katzen- oder Hasenohren
      c.lineWidth = 6; c.strokeStyle = INK; c.beginPath(); c.ellipse(o * 0.5, -14, 33, 22, 0, Math.PI * 1.12, Math.PI * 1.88); c.stroke();
      c.lineWidth = 3.4; c.strokeStyle = C.d; c.stroke();
      for (var es = -1; es <= 1; es += 2) {
        if (kind === 'catears') {
          shape(function () { c.moveTo(es * 6 + o, -33); c.lineTo(es * 21 + o, -56); c.lineTo(es * 27 + o, -27); c.closePath(); }, C.m, INK, 2.3);
          shape(function () { c.moveTo(es * 12 + o, -34); c.lineTo(es * 20 + o, -48); c.lineTo(es * 23 + o, -31); c.closePath(); }, '#F5A3B5');
        } else {
          c.save(); c.translate(es * 12 + o, -34); c.rotate(es * 0.16);
          shape(function () { c.ellipse(0, -22, 8, 23, 0, 0, 6.2832); }, C.m, INK, 2.3); fillEll(0, -22, 3.6, 16, '#F5A3B5');
          c.restore();
        }
      }
    } else if (kind === 'party') {                         // Partyhut
      shape(function () { c.moveTo(-15 + o, -27); c.lineTo(15 + o, -27); c.lineTo(o + 2, -64); c.closePath(); }, C.m, INK, 2.4);
      c.save(); c.beginPath(); c.moveTo(-15 + o, -27); c.lineTo(15 + o, -27); c.lineTo(o + 2, -64); c.closePath(); c.clip();
      c.strokeStyle = C.l; c.lineWidth = 4; for (var q = 0; q < 4; q++) { c.beginPath(); c.moveTo(-20 + o, -34 - q * 10); c.lineTo(20 + o, -28 - q * 10); c.stroke(); }
      c.restore();
      fillEll(o + 2, -65, 5, 5, '#FFFDF6'); c.lineWidth = 2; c.strokeStyle = INK; ell(o + 2, -65, 5, 5); c.stroke();
    } else if (kind === 'wizard') {                        // Zauberhut mit Stern
      shape(function () { c.moveTo(-21 + o, -27); c.quadraticCurveTo(-8 + o, -58, 16 + o, -72); c.quadraticCurveTo(8 + o, -50, 21 + o, -27); c.closePath(); }, C.m, INK, 2.4);
      shape(function () { c.ellipse(o, -26, 38, 7.5, 0, 0, 6.2832); }, C.d, INK, 2.3);
      c.fillStyle = C.l; c.fillRect(-18 + o, -35, 36, 4.4);
      star4(o + 1, -46, 5.5, '#F9CD92');
    } else if (kind === 'ribbon') {                        // Haarschleife am rechten Ohr
      c.save(); c.translate(24 + o * 0.5, -38); c.rotate(0.35);
      shape(function () { c.moveTo(0, 0); c.lineTo(-15, -9); c.lineTo(-15, 9); c.closePath(); }, C.m, INK, 2);
      shape(function () { c.moveTo(0, 0); c.lineTo(15, -9); c.lineTo(15, 9); c.closePath(); }, C.m, INK, 2);
      fillEll(-9, -2, 2.4, 3, C.l); fillEll(9, -2, 2.4, 3, C.l);
      shape(function () { c.ellipse(0, 0, 4.6, 5.2, 0, 0, 6.2832); }, C.d, INK, 2);
      c.restore();
    } else if (kind === 'flower') {                        // Blüte am linken Ohr
      c.save(); c.translate(-25 + o * 0.5, -36);
      for (var k = 0; k < 5; k++) { var a = k * 1.2566 - 1.57; shape(function () { c.ellipse(Math.cos(a) * 7, Math.sin(a) * 7, 6, 4.6, a, 0, 6.2832); }, k % 2 ? C.m : C.l, C.d, 1.6); }
      shape(function () { c.arc(0, 0, 4.2, 0, 6.2832); }, C.id === 'orange' ? '#FFFDF6' : '#F0A04B', '#C2741F', 1.6);
      c.restore();
    }
  }
  function drawGlasses(kind, ex, ey, C) {                 // ex: Augenabstand-Mitte (mit Blickrichtung)
    var L1 = -13.5 + ex, R1 = 13.5 + ex;
    c.lineCap = 'round'; c.lineJoin = 'round';
    if (kind === 'round') {
      c.fillStyle = 'rgba(255, 253, 246, .16)';
      [L1, R1].forEach(function (x) { c.beginPath(); c.arc(x, ey, 10.5, 0, 6.2832); c.fill(); c.lineWidth = 2.8; c.strokeStyle = C.d; c.stroke(); });
      c.beginPath(); c.moveTo(L1 + 10, ey - 2); c.quadraticCurveTo(ex, ey - 6, R1 - 10, ey - 2); c.stroke();
      c.beginPath(); c.moveTo(L1 - 10.5, ey - 1); c.lineTo(-34, ey - 5); c.moveTo(R1 + 10.5, ey - 1); c.lineTo(34, ey - 5); c.stroke();
      fillEll(L1 - 4, ey - 5, 2.6, 1.6, 'rgba(255,253,246,.8)', -0.5); fillEll(R1 - 4, ey - 5, 2.6, 1.6, 'rgba(255,253,246,.8)', -0.5);
    } else if (kind === 'sun') {
      [L1, R1].forEach(function (x, i) { shape(function () { c.ellipse(x, ey + 0.5, 12, 9.5, (i ? -1 : 1) * 0.12, 0, 6.2832); }, C.d, INK, 2.4); });
      c.lineWidth = 2.6; c.strokeStyle = INK; c.beginPath(); c.moveTo(L1 + 11, ey - 2); c.lineTo(R1 - 11, ey - 2);
      c.moveTo(L1 - 12, ey - 1); c.lineTo(-35, ey - 5); c.moveTo(R1 + 12, ey - 1); c.lineTo(35, ey - 5); c.stroke();
      c.lineWidth = 2; c.strokeStyle = C.l;
      [L1, R1].forEach(function (x) { c.beginPath(); c.moveTo(x - 7, ey - 2); c.lineTo(x - 2, ey - 6); c.stroke(); });
    } else if (kind === 'heart') {
      [L1, R1].forEach(function (x) { shape(function () { heartPath(x, ey - 1, 1.15); }, C.m, C.d, 2.3); fillEll(x - 4, ey - 5, 2.4, 1.6, C.l, -0.5); });
      c.lineWidth = 2.4; c.strokeStyle = C.d; c.beginPath(); c.moveTo(L1 + 9, ey - 3); c.lineTo(R1 - 9, ey - 3);
      c.moveTo(L1 - 12, ey - 2); c.lineTo(-35, ey - 5); c.moveTo(R1 + 12, ey - 2); c.lineTo(35, ey - 5); c.stroke();
    } else if (kind === 'pixel') {                         // Pixel-Brille
      c.fillStyle = C.d; c.fillRect(-36, ey - 8, 72, 5);
      [L1, R1].forEach(function (x) { c.fillRect(x - 12, ey - 8, 24, 10); c.fillRect(x - 9, ey + 2, 18, 4); c.fillRect(x - 5, ey + 6, 10, 3); });
      c.fillStyle = C.l; [L1, R1].forEach(function (x) { c.fillRect(x - 9, ey - 5, 4, 3); c.fillRect(x - 5, ey - 2, 4, 3); });
    } else if (kind === 'eyepatch') {                      // Augenklappe
      c.lineWidth = 2.6; c.strokeStyle = INK; c.beginPath(); c.moveTo(-34, -16); c.lineTo(R1 + 2, ey - 4); c.lineTo(36, -6); c.stroke();
      shape(function () { c.ellipse(R1, ey + 1, 11.5, 10.5, 0, 0, 6.2832); }, C.d, INK, 2.3); fillEll(R1 - 4, ey - 3, 3, 2, C.l, -0.5);
    } else if (kind === 'mono') {                          // Monokel mit Kette
      c.fillStyle = 'rgba(255, 253, 246, .18)'; c.beginPath(); c.arc(R1, ey, 10.5, 0, 6.2832); c.fill();
      c.lineWidth = 2.8; c.strokeStyle = C.d; c.stroke();
      c.lineWidth = 1.4; c.strokeStyle = C.l; c.beginPath(); c.arc(R1, ey, 10.5, 3.6, 5.2); c.stroke();
      c.lineWidth = 1.6; c.strokeStyle = C.d; c.beginPath(); c.moveTo(R1 + 6, ey + 9); c.quadraticCurveTo(R1 + 14, ey + 22, R1 + 4, ey + 34); c.stroke();
    }
  }
  function drawNeck(kind, x, y, s, C) {                    // x, y: Mitte unterm Kinn
    c.save(); c.translate(x, y); c.scale(s, s); c.lineCap = 'round'; c.lineJoin = 'round';
    if (kind === 'bow') {                                  // Fliege
      shape(function () { c.moveTo(0, 0); c.lineTo(-15, -8); c.lineTo(-15, 8); c.closePath(); }, C.m, INK, 2.2);
      shape(function () { c.moveTo(0, 0); c.lineTo(15, -8); c.lineTo(15, 8); c.closePath(); }, C.m, INK, 2.2);
      fillEll(-9, -2, 2.4, 2.8, C.l); fillEll(9, -2, 2.4, 2.8, C.l);
      shape(function () { c.ellipse(0, 0, 4.4, 5, 0, 0, 6.2832); }, C.d, INK, 2);
    } else if (kind === 'scarf') {                         // Schal mit Streifen
      shape(function () { c.ellipse(0, -1, 30, 8.5, 0, 0, 6.2832); }, C.m, INK, 2.4);
      shape(function () { c.moveTo(10, 2); c.lineTo(22, 30); c.lineTo(10, 32); c.lineTo(3, 5); c.closePath(); }, C.m, INK, 2.2);
      c.lineWidth = 3; c.strokeStyle = C.id === 'orange' ? '#FFFDF6' : '#F0A04B';
      [-16, -4, 8, 20].forEach(function (sx) { c.beginPath(); c.moveTo(sx, -7); c.lineTo(sx + 3, 6); c.stroke(); });
      c.beginPath(); c.moveTo(9, 22); c.lineTo(20, 20); c.stroke();
    } else if (kind === 'bandana') {                       // Halstuch
      shape(function () { c.moveTo(-26, -6); c.lineTo(26, -6); c.lineTo(0, 22); c.closePath(); }, C.m, INK, 2.3);
      fillEll(-9, 0, 1.8, 1.8, C.l); fillEll(9, 0, 1.8, 1.8, C.l); fillEll(0, 9, 1.8, 1.8, C.l); fillEll(0, -1, 1.8, 1.8, C.l);
    } else if (kind === 'chain') {                         // Kette mit Bambus-Anhänger
      c.lineWidth = 2.6; c.strokeStyle = C.d; c.beginPath(); c.ellipse(0, -6, 24, 13, 0, 0.25, Math.PI - 0.25); c.stroke();
      c.lineWidth = 1.4; c.strokeStyle = C.l; c.stroke();
      shape(function () { c.arc(0, 8, 6.4, 0, 6.2832); }, C.m, C.d, 2);
      c.lineWidth = 2.4; c.strokeStyle = '#478F3F'; c.beginPath(); c.moveTo(0, 4); c.lineTo(0, 12); c.stroke();
      fillEll(-2, 6, 1.4, 1.4, C.l);
    }
    c.restore();
  }
  // Oberteil: wird in die Körper-Form hineingemalt (die ist schon als Maske gesetzt)
  function drawTop(kind, C, hip, bcy, brx, bry, shy) {
    var hem = bcy + bry * (kind === 'vest' ? 0.5 : kind === 'parka' ? 0.8 : 0.62), x0 = hip - brx - 3, w = 2 * brx + 6, WH = '#FFFDF6';
    c.fillStyle = C.m; c.fillRect(x0, bcy - bry - 3, w, hem - (bcy - bry - 3));
    c.globalAlpha = 0.38; fillEll(hip + brx * 0.6, bcy + 2, brx * 0.62, bry, C.d); c.globalAlpha = 1;
    c.fillStyle = C.d; c.fillRect(x0, hem - 4.5, w, 4.5);
    c.fillStyle = INK; c.fillRect(x0, hem, w, 2.2);
    c.lineCap = 'round'; c.lineJoin = 'round';
    if (kind === 'hoodie') {
      shape(function () { c.moveTo(hip - 13, bcy + 3); c.lineTo(hip + 13, bcy + 3); c.lineTo(hip + 17, hem - 5); c.lineTo(hip - 17, hem - 5); c.closePath(); }, C.d, INK, 1.8);
      c.strokeStyle = WH; c.lineWidth = 2.2; c.beginPath(); c.moveTo(hip - 5, shy + 3); c.lineTo(hip - 6.5, shy + 21); c.moveTo(hip + 5, shy + 3); c.lineTo(hip + 6.5, shy + 19); c.stroke();
    } else if (kind === 'winter') {                        // Norweger-Muster und Fellkragen
      c.strokeStyle = WH; c.lineWidth = 2.4; c.beginPath();
      for (var x = -brx - 2, k = 0; x <= brx + 2; x += 6, k++) { var yy = bcy - 1 + (k % 2 ? -4 : 4); if (k) c.lineTo(hip + x, yy); else c.moveTo(hip + x, yy); }
      c.stroke();
      for (var d = -3; d <= 3; d++) { fillEll(hip + d * 9, bcy + 11, 1.9, 1.9, C.l); fillEll(hip + d * 9 + 4.5, bcy - 12, 1.7, 1.7, C.l); }
      fillEll(hip, shy + 7, 21, 7.5, WH); fillEll(hip - 9, shy + 10, 6, 5, '#ECE7DF'); fillEll(hip + 10, shy + 10, 6, 5, '#ECE7DF');
    } else if (kind === 'tech' || kind === 'puffer') {     // Tech-Jacke oder Pufferjacke: Reißverschluss, hoher Kragen
      if (kind === 'puffer') { c.strokeStyle = C.d; c.lineWidth = 2; for (var qy = bcy - 14; qy < hem - 4; qy += 10) { c.beginPath(); c.moveTo(x0, qy); c.quadraticCurveTo(hip, qy + 3, x0 + w, qy); c.stroke(); fillEll(hip - 12, qy + 5, 7, 2, C.l); } }
      else { c.strokeStyle = C.l; c.lineWidth = 1.6; c.beginPath(); c.moveTo(hip + 8, bcy - 4); c.lineTo(hip + 18, bcy - 6); c.stroke(); c.fillStyle = C.d; c.fillRect(hip - brx, bcy + 8, 12, 9); }
      c.fillStyle = INK; c.fillRect(hip - 1.6, shy + 6, 3.2, hem - shy - 6); c.fillStyle = C.l; c.fillRect(hip - 0.6, shy + 8, 1.2, hem - shy - 12);
      shape(function () { c.ellipse(hip, shy + 6, 19, 8, 0, 0, 6.2832); }, C.d, INK, 2.2);
    } else if (kind === 'shiny') {                         // dicke Glanzjacke: breite Wülste mit Lichtstreifen
      for (var gy = bcy - 16; gy < hem - 3; gy += 11) {
        c.strokeStyle = C.d; c.lineWidth = 2.4; c.beginPath(); c.moveTo(x0, gy); c.quadraticCurveTo(hip, gy + 4, x0 + w, gy); c.stroke();
        fillEll(hip - 13, gy + 5.5, 9, 2.2, '#FFFDF6'); fillEll(hip + 12, gy + 6.5, 4, 1.4, C.l);
      }
      c.fillStyle = INK; c.fillRect(hip - 1.6, shy + 6, 3.2, hem - shy - 6); c.fillStyle = '#D2CED3'; c.fillRect(hip - 0.6, shy + 8, 1.2, hem - shy - 12);
      shape(function () { c.ellipse(hip, shy + 6, 20, 9, 0, 0, 6.2832); }, C.m, INK, 2.2); fillEll(hip - 7, shy + 3, 7, 2, '#FFFDF6');
    } else if (kind === 'parka') {                         // langer Winterparka mit Fellkragen und Klappentaschen
      c.fillStyle = INK; c.fillRect(hip - 4.6, shy + 6, 9.2, hem - shy - 6); c.fillStyle = C.d; c.fillRect(hip - 3.2, shy + 6, 6.4, hem - shy - 8);
      for (var pb2 = 0; pb2 < 3; pb2++) fillEll(hip, bcy - 12 + pb2 * 12, 1.7, 1.7, '#D2CED3');
      for (var ps = -1; ps <= 1; ps += 2) { shape(function () { c.rect(hip + ps * 14 - 7.5, bcy + 6, 15, 12); }, C.m, INK, 1.8); shape(function () { c.rect(hip + ps * 14 - 8.5, bcy + 4, 17, 5); }, C.d, INK, 1.6); }
      for (var fu = -3; fu <= 3; fu++) fillEll(hip + fu * 6.5, shy + 7 + Math.abs(fu) * 0.8, 5.4, 6.4, fu % 2 ? '#EADFCB' : '#F6EEDF');
      c.strokeStyle = '#B5A385'; c.lineWidth = 1.4; c.beginPath(); for (fu = -3; fu <= 3; fu++) { c.moveTo(hip + fu * 6.5 - 2, shy + 10); c.lineTo(hip + fu * 6.5, shy + 13); } c.stroke();
    } else if (kind === 'tee') {
      shape(function () { heartPath(hip, bcy - 1, 0.8); }, C.l);
    } else if (kind === 'vest') {                          // Panzerweste: Gurte und Taschen
      c.fillStyle = C.l; c.fillRect(x0, bcy - 11, w, 4);
      c.fillStyle = INK; c.fillRect(hip - 1.1, bcy - 7, 2.2, hem - bcy + 7);
      shape(function () { c.rect(hip - 18, bcy + 1, 13, 10); }, C.d, INK, 1.8); shape(function () { c.rect(hip + 5, bcy + 1, 13, 10); }, C.d, INK, 1.8);
      c.fillStyle = C.l; c.fillRect(hip - 18, bcy + 1, 13, 2.6); c.fillRect(hip + 5, bcy + 1, 13, 2.6);
      c.strokeStyle = INK; c.lineWidth = 5; c.beginPath(); c.moveTo(hip - 14, shy - 2); c.lineTo(hip - 12, bcy - 11); c.moveTo(hip + 14, shy - 2); c.lineTo(hip + 12, bcy - 11); c.stroke();
    } else if (kind === 'suit') {                          // Sakko mit Hemd und Krawatte
      shape(function () { c.moveTo(hip - 10, shy - 2); c.lineTo(hip + 10, shy - 2); c.lineTo(hip, bcy + 6); c.closePath(); }, WH, INK, 2);
      shape(function () { c.moveTo(hip, shy + 7); c.lineTo(hip + 3.2, shy + 12); c.lineTo(hip, bcy + 3); c.lineTo(hip - 3.2, shy + 12); c.closePath(); }, C.id === 'pink' ? '#2D2942' : '#C9456A');
      fillEll(hip + 1, bcy + 12, 1.7, 1.7, INK); fillEll(hip + 1, bcy + 19, 1.7, 1.7, INK);
      c.fillStyle = WH; c.fillRect(hip + 11, bcy - 9, 7, 3);
    }
  }
  function star4(x, y, r, col) { shape(function () { c.moveTo(x, y - r); c.quadraticCurveTo(x, y, x + r, y); c.quadraticCurveTo(x, y, x, y + r); c.quadraticCurveTo(x, y, x - r, y); c.quadraticCurveTo(x, y, x, y - r); }, col); }
  // Rücken (Flügel, Umhang, Jetpack) und Effekte hinter dem Panda. Alles bewegt sich mit AT.
  var TURN = 0;   // wohin der Panda schaut: Rucksack und Tasche kommen auf der abgewandten Seite hervor
  function drawBehind(hip, shx, shy, brx, bcy) {
    var kind = STYLE.back, C = STYLE.c.back, sd, i;
    c.lineCap = 'round'; c.lineJoin = 'round';
    if (STYLE.fx === 'legend') {                           // Legenden-Aura: Strahlen, die sich langsam drehen und pulsieren
      var F = STYLE.c.fx, pul = 1 + Math.sin(AT * 2.4) * 0.07;
      for (i = 0; i < 12; i++) {
        var a = AT * 0.35 + i * 0.5236, r = (i % 2 ? 66 : 86) * pul;
        c.globalAlpha = i % 2 ? 0.45 : 0.7;
        shape(function () { c.moveTo(hip, -56); c.lineTo(hip + Math.cos(a - 0.13) * r, -56 + Math.sin(a - 0.13) * r); c.lineTo(hip + Math.cos(a + 0.13) * r, -56 + Math.sin(a + 0.13) * r); c.closePath(); }, i % 2 ? F.m : F.l);
      }
      c.globalAlpha = 0.55; fillEll(hip, -56, 46 * pul, 46 * pul, F.l); c.globalAlpha = 1;
    }
    if (STYLE.fx === 'fire') {                             // Feuer-Aura: Flammen züngeln hinter dem Panda hoch
      var G = STYLE.c.fx;
      for (i = -4; i <= 4; i++) {
        var fx0 = hip + i * 15, h = 66 + Math.sin(AT * 9 + i * 1.9) * 13 - Math.abs(i) * 5, sw = Math.sin(AT * 7 + i) * 5;
        shape(function () { c.moveTo(fx0 - 12, 2); c.quadraticCurveTo(fx0 - 13, -h * 0.5, fx0 + sw, -h - 36); c.quadraticCurveTo(fx0 + 13, -h * 0.5, fx0 + 12, 2); c.closePath(); }, G.d);
        shape(function () { c.moveTo(fx0 - 8, 2); c.quadraticCurveTo(fx0 - 9, -h * 0.45, fx0 + sw * 0.7, -h - 22); c.quadraticCurveTo(fx0 + 9, -h * 0.45, fx0 + 8, 2); c.closePath(); }, G.m);
        shape(function () { c.moveTo(fx0 - 4, 2); c.quadraticCurveTo(fx0 - 5, -h * 0.3, fx0 + sw * 0.4, -h * 0.9); c.quadraticCurveTo(fx0 + 5, -h * 0.3, fx0 + 4, 2); c.closePath(); }, G.l);
      }
    }
    if (kind === 'backpack') {                             // Rucksack: von vorn fast verdeckt, beim Zur-Seite-Schauen kommt er hinten hervor
      var bx0 = hip - TURN * 27, bw2 = brx - 5;
      shape(function () { c.moveTo(bx0 - 8, shy - 2); c.quadraticCurveTo(bx0, shy - 17, bx0 + 8, shy - 2); }, null, INK, 6); c.strokeStyle = C.d; c.lineWidth = 3; c.stroke();
      shape(function () { c.roundRect ? c.roundRect(bx0 - bw2, shy, 2 * bw2, bcy - shy + 21, 12) : c.rect(bx0 - bw2, shy, 2 * bw2, bcy - shy + 21); }, C.m, INK, 2.4);
      c.fillStyle = C.d; c.fillRect(bx0 - bw2 + 2, bcy + 8, 2 * bw2 - 4, 3);
      var zs = TURN > 0 ? -1 : 1; for (i = 0; i < 4; i++) fillEll(bx0 + zs * (bw2 - 5), shy + 9 + i * 10, 1.5, 2.4, C.l);
      shape(function () { c.roundRect ? c.roundRect(bx0 + zs * (bw2 - 16) - 7, bcy - 4, 14, 14, 4) : c.rect(bx0 + zs * (bw2 - 16) - 7, bcy - 4, 14, 14); }, C.d, INK, 1.6);
    } else if (kind === 'duffel') {                        // Duffelbag quer über dem Rücken
      c.save(); c.translate(hip - TURN * 20, bcy + 4); c.rotate(-0.28);
      shape(function () { c.roundRect ? c.roundRect(-40, -13, 80, 26, 12) : c.rect(-40, -13, 80, 26); }, C.m, INK, 2.4);
      c.fillStyle = C.d; c.fillRect(-40, -2, 80, 3.2); fillEll(-33, 0, 5, 10, C.d); fillEll(33, 0, 5, 10, C.d);
      c.fillStyle = C.l; c.fillRect(-26, -9, 52, 2); fillEll(36, -5, 2.2, 2.2, '#D2CED3'); fillEll(-36, 5, 2.2, 2.2, '#D2CED3');
      c.restore();
    }
    if (kind === 'angel' || kind === 'dragon') {           // Flügel schlagen
      var flap = Math.sin(AT * (FLYING ? 14 : 5.2)) * (FLYING ? 0.5 : 0.3);
      for (sd = -1; sd <= 1; sd += 2) {
        c.save(); c.translate(hip * 0.6 + sd * 17, shy + 17); c.scale(sd * 1.18, 1.18); c.rotate(-0.1 - flap);
        if (kind === 'angel') {
          shape(function () { c.moveTo(0, 0); c.quadraticCurveTo(18, -50, 62, -46); c.quadraticCurveTo(56, -32, 50, -28); c.quadraticCurveTo(52, -16, 40, -12); c.quadraticCurveTo(40, 0, 26, 2); c.quadraticCurveTo(22, 12, 4, 12); c.closePath(); }, C.l, INK, 2.4);
          c.strokeStyle = C.d; c.lineWidth = 1.8; c.beginPath(); c.moveTo(14, -18); c.quadraticCurveTo(30, -34, 50, -36); c.moveTo(14, -8); c.quadraticCurveTo(28, -20, 42, -20); c.moveTo(12, 2); c.quadraticCurveTo(20, -6, 28, -6); c.stroke();
        } else {
          shape(function () { c.moveTo(0, 0); c.lineTo(20, -48); c.lineTo(64, -40); c.quadraticCurveTo(52, -28, 56, -10); c.quadraticCurveTo(42, -20, 38, 0); c.quadraticCurveTo(26, -10, 18, 10); c.closePath(); }, C.m, INK, 2.4);
          c.strokeStyle = C.d; c.lineWidth = 2.4; c.beginPath(); c.moveTo(20, -48); c.lineTo(56, -10); c.moveTo(20, -48); c.lineTo(38, 0); c.moveTo(20, -48); c.lineTo(18, 10); c.stroke();
          fillEll(20, -48, 3, 3, C.l);
        }
        c.restore();
      }
    } else if (kind === 'butterfly') {                     // Schmetterlingsflügel klappen auf und zu
      var bf = 0.72 + 0.28 * Math.cos(AT * (FLYING ? 15 : 6));
      for (sd = -1; sd <= 1; sd += 2) {
        c.save(); c.translate(hip * 0.6 + sd * 14, shy + 20); c.scale(sd * bf * 1.1, 1.1);
        shape(function () { c.ellipse(26, -22, 26, 20, -0.5, 0, 6.2832); }, C.m, INK, 2.4); shape(function () { c.ellipse(20, 16, 17, 14, 0.5, 0, 6.2832); }, C.d, INK, 2.4);
        fillEll(30, -24, 9, 7, C.l, -0.5); fillEll(21, 16, 5.5, 4.5, C.l); fillEll(40, -10, 3, 3, '#FFFDF6');
        c.restore();
      }
    } else if (kind === 'cape') {                          // Umhang weht
      var w1 = Math.sin(AT * 3.1) * 5, w2 = Math.sin(AT * 3.1 + 1.6) * 5;
      shape(function () {
        c.moveTo(hip * 0.6 - shx, shy + 2); c.lineTo(hip * 0.6 + shx, shy + 2); c.lineTo(brx + 15 + w1, -8);
        c.quadraticCurveTo(brx * 0.4 + w2, -1 + w2 * 0.5, 0, -6); c.quadraticCurveTo(-brx * 0.4 + w1, -11 - w1 * 0.5, -brx - 15 + w2, -8); c.closePath();
      }, C.m, INK, 2.4);
      c.strokeStyle = C.d; c.lineWidth = 2.2; c.beginPath(); c.moveTo(-brx - 4, bcy); c.lineTo(-brx - 9 + w2, -14); c.moveTo(brx + 4, bcy); c.lineTo(brx + 9 + w1, -14); c.stroke();
    } else if (kind === 'jetpack') {                       // Jetpack mit flackernden Flammen
      for (sd = -1; sd <= 1; sd += 2) {
        var jx = hip + sd * (brx + 2), fl = (14 + Math.abs(Math.sin(AT * 17 + sd)) * 12) * (FLYING ? 2.3 : 1);
        shape(function () { c.moveTo(jx - 6, bcy + 20); c.quadraticCurveTo(jx, bcy + 20 + fl * 1.6, jx + 6, bcy + 20); c.closePath(); }, '#F0A04B');
        shape(function () { c.moveTo(jx - 3, bcy + 20); c.quadraticCurveTo(jx, bcy + 20 + fl, jx + 3, bcy + 20); c.closePath(); }, '#F9CD92');
        shape(function () { c.roundRect ? c.roundRect(jx - 9, bcy - 24, 18, 44, 8) : c.rect(jx - 9, bcy - 24, 18, 44); }, C.m, INK, 2.4);
        c.fillStyle = C.d; c.fillRect(jx - 9, bcy + 8, 18, 4); fillEll(jx - sd * 2, bcy - 14, 3, 6, C.l);
      }
    }
  }
  // Effekte vor dem Panda: Heiligenschein, Glitzer, Sterne der Legenden-Aura
  function drawFront(hip, hdx, hdy, hs) {
    var kind = STYLE.fx, C = STYLE.c.fx, i;
    if (!kind) return;
    if (kind === 'halo') {
      var top = (HAT_TOP[STYLE.hat] || -36) - 12, hy = hdy + top * hs + Math.sin(AT * 2.6) * 2.2;
      c.lineWidth = 7; c.strokeStyle = C.d; ell(hdx, hy, 21, 5.6); c.stroke();
      c.lineWidth = 3.6; c.strokeStyle = C.m; c.stroke();
      c.lineWidth = 1.6; c.strokeStyle = C.l; c.beginPath(); c.ellipse(hdx, hy, 21, 5.6, 0, 3.5, 5.4); c.stroke();
    } else if (kind === 'sparkle') {
      for (i = 0; i < 7; i++) {
        var ph = (AT * 0.45 + i / 7) % 1, a = i * 2.4 + 0.6, r = 44 + (i % 3) * 9;
        star4(hip + Math.cos(a) * r, -58 + Math.sin(a) * (r - 4) - ph * 10, (2.5 + (i % 3) * 1.6) * Math.sin(Math.PI * ph) * 1.6, i % 2 ? C.l : C.m);
      }
    } else if (kind === 'hearts') {
      for (i = 0; i < 5; i++) { var hp = (AT * 0.42 + i / 5) % 1, hx3 = hip + (i - 2) * 24 + Math.sin(hp * 6 + i) * 5; c.globalAlpha = Math.sin(Math.PI * hp); shape(function () { heartPath(hx3, -36 - hp * 86, 0.62 + (i % 2) * 0.2); }, C.m, C.d, 1.6); }
      c.globalAlpha = 1;
    } else if (kind === 'snow') {
      for (i = 0; i < 11; i++) { var sp = (AT * 0.3 + i * 0.37) % 1; fillEll(hip + ((i * 37) % 124) - 62 + Math.sin(AT * 1.5 + i) * 5, -128 + sp * 130, 2.4 + (i % 3) * 0.7, 2.4 + (i % 3) * 0.7, i % 3 ? '#FFFDF6' : C.l); }
    } else if (kind === 'legend') {
      for (i = 0; i < 8; i++) {
        var an = AT * 1.1 + i * 0.7854, tw = 1 + Math.sin(AT * 6 + i * 2) * 0.35;
        if (Math.sin(an) < -0.2) continue;                 // hinten herum: verdeckt
        star4(hip + Math.cos(an) * 56, -56 + Math.sin(an) * 18 - Math.cos(an * 2) * 4, 6.5 * tw, i % 2 ? C.l : C.m);
      }
      star4(hdx, hdy - 52 * hs + Math.sin(AT * 3) * 2, 8 + Math.sin(AT * 5) * 1.5, C.l);
    }
  }
  function drawShoe(kind, C, x, y, rx, ry, sd) {
    var WH = '#FFFDF6';
    if (kind === 'boots') { y -= 2; ry += 3; rx += 1; }
    if (kind === 'runner') { rx += 2.5; ry += 1.5; y -= 0.5; }
    c.save(); ell(x, y, rx, ry); c.fillStyle = C.m; c.fill(); c.clip();
    if (kind === 'sneaker') { c.fillStyle = WH; c.fillRect(x - rx - 2, y + ry * 0.38, 2 * rx + 4, ry); fillEll(x + sd * rx * 0.62, y - ry * 0.05, rx * 0.36, ry * 0.5, WH); c.fillStyle = C.l; c.fillRect(x - 2.5, y - ry * 0.55, 5, 2.2); }
    else if (kind === 'runner') { c.fillStyle = '#AFABBB'; c.fillRect(x - rx - 2, y + ry * 0.3, 2 * rx + 4, ry); c.fillStyle = INK; c.fillRect(x - rx - 2, y + ry * 0.62, 2 * rx + 4, 1.6); c.strokeStyle = C.l; c.lineWidth = 1.8; c.beginPath(); c.moveTo(x - 5, y - ry * 0.5); c.lineTo(x - 1, y + ry * 0.2); c.moveTo(x + 1, y - ry * 0.5); c.lineTo(x + 5, y + ry * 0.2); c.stroke(); }
    else if (kind === 'boots') { c.fillStyle = C.d; c.fillRect(x - rx - 2, y + ry * 0.45, 2 * rx + 4, ry); c.fillStyle = C.l; c.fillRect(x - rx - 2, y - ry * 0.62, 2 * rx + 4, 3); }
    else { c.fillStyle = INK; c.fillRect(x - rx - 2, y + ry * 0.62, 2 * rx + 4, ry); fillEll(x - sd * 2 - 3, y - ry * 0.35, rx * 0.3, ry * 0.2, C.l, -0.3); }
    c.restore();
    c.lineWidth = 2.2; c.strokeStyle = INK; ell(x, y, rx, ry); c.stroke();
  }

  // ---------- Panda ----------
  var RED_UNTIL = 0, RED_LEVEL = 0;   // Bambus-Rauchen: die Augen werden Zug für Zug röter und bleiben danach 2 Minuten so
  function eye(x, y, p, kind) {
    c.lineCap = 'round';
    if (kind === 'closed') { c.beginPath(); c.moveTo(x - 4.4, y); c.quadraticCurveTo(x, y + 3.6, x + 4.4, y); c.strokeStyle = '#AFABBB'; c.lineWidth = 2.3; c.stroke(); return; }
    if (kind === 'happy') { c.beginPath(); c.moveTo(x - 4.8, y + 1.8); c.quadraticCurveTo(x, y - 4.8, x + 4.8, y + 1.8); c.strokeStyle = '#ECE7DF'; c.lineWidth = 2.5; c.stroke(); return; }
    if (kind === 'dizzy') { c.strokeStyle = '#D2CED3'; c.lineWidth = 1.9; c.beginPath(); c.arc(x, y, 4.4, 0.4, 5.2); c.stroke(); c.beginPath(); c.arc(x + 0.6, y, 1.8, 3.4, 8.4); c.stroke(); return; }
    var r = kind === 'wide' ? 6 : 5.1, pr = kind === 'wide' ? 3 : 3.5, lk = p.look, ly = p.lookY;
    if (RED_LEVEL && now() >= RED_UNTIL) RED_LEVEL = 0;
    var red = RED_LEVEL, RC = ['#E4E0E6', '#FBD3DA', '#F5A3B5', '#F27D95', '#E0577A'][Math.round(red * 4)];
    fillEll(x, y, r, r, RC);
    if (red >= 0.5) { var vc = red >= 1 ? '#C9456A' : '#E0577A'; fillEll(x - r * 0.45, y + r * 0.35, r * 0.3, r * 0.22, vc); fillEll(x + r * 0.5, y + r * 0.2, r * 0.26, r * 0.2, vc); }
    fillEll(x + lk * 1.5, y + ly * 1.2, pr, pr, '#120E1C');
    fillEll(x + lk * 1.5 - 1.3, y + ly * 1.2 - 1.5, 1.35, 1.35, WHITE);
    if (red > 0.2 && kind !== 'wide') {                    // die Lider werden mit jedem Zug schwerer
      var lid = r * 0.82 * red;
      c.save(); ell(x, y, r + 0.3, r + 0.3); c.clip(); c.fillStyle = '#201C30'; c.fillRect(x - r - 1, y - r - 1, 2 * r + 2, lid); c.restore();
      c.strokeStyle = '#86829B'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(x - r, y - r - 1 + lid); c.lineTo(x + r, y - r - 1 + lid); c.stroke();
    }
  }
  function drawHead(p, hx, hy, hs) {
    var lk = p.look, f = lk * 6, ch = p.chew * 1.2, sd;
    c.save();
    c.translate(hx, hy);
    if (p.headTilt) { c.translate(0, 26); c.rotate(p.headTilt); c.translate(0, -26); }
    c.scale(hs, hs);
    for (sd = -1; sd <= 1; sd += 2) {                    // Ohren
      fillEll(sd * 28 - lk * 2, -25, 12.5, 12.5, gDark(sd * 28 - lk * 2, -25, 12.5));
      fillEll(sd * 28 - lk * 1.4, -23, 5.6, 6, STYLE.g === 'w' ? '#9E2F4E' : '#413D5A');
    }
    ell(0, 0, 38, 33); c.fillStyle = gLight(0, 0, 38); c.fill();
    c.save(); c.clip(); fillEll(0, 37, 33, 12, 'rgba(120, 114, 146, .5)'); c.restore();          // Schatten unterm Kinn
    ell(0, 0, 38, 33); c.lineWidth = 2.6; c.strokeStyle = INK; c.stroke();
    fillEll(-15 + f, 0, 10.5, 13.2, gDark(-15 + f, 0, 13), 0.38); fillEll(15 + f, 0, 10.5, 13.2, gDark(15 + f, 0, 13), -0.38);   // Augenflecken
    var ey = -1 + p.lookY * 1.2, kind = p.blink && p.eyes === 'open' ? 'closed' : p.eyes;
    var cw = STYLE.g === 'w' ? 7.4 : 6, chh = STYLE.g === 'w' ? 5.2 : 4.4;
    fillEll(-27 + lk * 3, 12, cw, chh, 'rgba(245, 163, 181, .95)'); fillEll(27 + lk * 3, 12, cw, chh, 'rgba(245, 163, 181, .95)');   // Bäckchen
    if (STYLE.g === 'w' && !STYLE.eyes && STYLE.hat !== 'balaclava') {                  // Pandadame: Wimpern außen an den Augenflecken
      c.lineCap = 'round'; c.strokeStyle = INK; c.lineWidth = 2.2;
      for (sd = -1; sd <= 1; sd += 2) {
        var bx = sd * 15 + f, by = 0;
        c.beginPath();
        c.moveTo(bx + sd * 8, by - 10); c.lineTo(bx + sd * 12.5, by - 14.5);
        c.moveTo(bx + sd * 10.5, by - 6); c.lineTo(bx + sd * 16, by - 9);
        c.moveTo(bx + sd * 4, by - 13); c.lineTo(bx + sd * 6, by - 18.5);
        c.stroke();
      }
    }
    eye(-13.5 + f * 1.08, ey, p, kind); eye(13.5 + f * 1.08, ey, p, p.wink ? 'happy' : kind);
    if (p.brows) {                                         // Brauen: erschrocken hoch, traurig schräg
      c.lineCap = 'round'; c.strokeStyle = INK; c.lineWidth = 2.6; c.beginPath();
      if (p.brows === 'sad') { c.moveTo(-23, -14); c.lineTo(-11, -19); c.moveTo(23, -14); c.lineTo(11, -19); }
      else { c.moveTo(-22, -17); c.quadraticCurveTo(-16, -23, -9, -18.5); c.moveTo(22, -17); c.quadraticCurveTo(16, -23, 9, -18.5); }
      c.stroke();
    }
    var mx = f * 1.2, my = 17, m = p.mouth, op = p.mouthOpen;
    fillEll(mx * 0.9, 18.6, 12.4 + ch, 9 + ch * 0.6, 'rgba(120, 114, 146, .55)');                // Schnauze mit Schatten
    fillEll(mx * 0.9, 16.4, 12 + ch, 8.8 + ch * 0.6, WHITE);
    fillEll(mx, 11.5, 5.4, 3.8, '#120E1C'); fillEll(mx - 1.6, 10.3, 1.8, 1, '#86829B');          // Nase
    c.lineCap = 'round'; c.lineJoin = 'round';
    if (m === 'grin') {
      c.beginPath(); c.moveTo(mx - 7, my); c.quadraticCurveTo(mx, my + 12, mx + 7, my); c.closePath(); c.fillStyle = INK; c.fill();
      fillEll(mx, my + 4.6, 3.4, 2.1, TONGUE);
    } else if (m === 'o') { fillEll(mx, my + 2.6, 3, 3.6, INK);
    } else if (m === 'open') { var ry = 1.4 + op * 5; fillEll(mx, my + 1.5 + ry * 0.5, 4.8, ry, INK); if (ry > 3.2) fillEll(mx, my + 2 + ry, 3, 1.7, TONGUE);
    } else if (m === 'yawn') { var yy = 2 + op * 8; fillEll(mx, my + 2 + yy * 0.5, 6.4, yy, INK); if (yy > 4) fillEll(mx, my + 2 + yy * 1.1, 4, 2.4, TONGUE);
    } else if (m === 'chew') { fillEll(mx + Math.sin(p.chew * 3) * 1.2, my + 2.4, 4, 1.5 + p.chew * 2.2, INK);
    } else if (m === 'frown') {
      c.beginPath(); c.moveTo(mx - 6, my + 4); c.quadraticCurveTo(mx, my - 1.5, mx + 6, my + 4); c.strokeStyle = INK; c.lineWidth = 2.3; c.stroke();
    } else if (m === 'flat') { c.beginPath(); c.moveTo(mx - 3, my + 2); c.lineTo(mx + 3, my + 2); c.strokeStyle = INK; c.lineWidth = 2.2; c.stroke();
    } else {
      c.beginPath(); c.moveTo(mx, 14); c.lineTo(mx, my + 0.6); c.moveTo(mx - 6, my); c.quadraticCurveTo(mx - 3, my + 4.6, mx, my + 0.6); c.quadraticCurveTo(mx + 3, my + 4.6, mx + 6, my);
      c.strokeStyle = INK; c.lineWidth = 2.2; c.stroke();
    }
    if (STYLE.hat === 'balaclava') drawBalaclava(f, STYLE.c.hat);
    if (STYLE.eyes) drawGlasses(STYLE.eyes, f * 1.08, -1 + p.lookY * 1.2, STYLE.c.eyes);
    if (STYLE.hat && STYLE.hat !== 'balaclava') drawHat(STYLE.hat, f, STYLE.c.hat);
    if (p.tear) { c.beginPath(); c.moveTo(-25, 8); c.quadraticCurveTo(-29, 15, -25, 17); c.quadraticCurveTo(-21, 15, -25, 8); c.fillStyle = '#6BB8F0'; c.fill(); }
    c.restore();
  }
  function arm(side, S, Hn, shoot) {
    var dx = Hn[0] - S[0], dy = Hn[1] - S[1], d = Math.sqrt(dx * dx + dy * dy) || 0.01, MAX = 50;
    if (d > MAX) { dx *= MAX / d; dy *= MAX / d; d = MAX; Hn = [S[0] + dx, S[1] + dy]; }
    var bend = Math.sqrt(Math.max(0, 23 * 23 - d * d / 4)) * 0.8, px = -dy / d, py = dx / d;
    if (px * side < 0 || (Math.abs(px) < 0.2 && py < 0)) { px = -px; py = -py; }
    if (shoot && shoot.len > 0.6) shootShape(Hn[0], Hn[1], shoot.ang, shoot.len, 5.4);
    var mx = (S[0] + Hn[0]) / 2 + px * bend * 0.5, my = (S[1] + Hn[1]) / 2 + py * bend * 0.5;
    var sl = STYLE.body && SLEEVED[STYLE.body] ? STYLE.c.body : null;
    c.lineCap = 'round';
    c.beginPath(); c.moveTo(S[0], S[1]); c.quadraticCurveTo((S[0] + Hn[0]) / 2 + px * bend, (S[1] + Hn[1]) / 2 + py * bend, Hn[0], Hn[1]);
    if (sl) { c.strokeStyle = INK; c.lineWidth = 19.6; c.stroke(); c.strokeStyle = sl.m; c.lineWidth = 15.6; c.stroke(); }
    else { c.strokeStyle = gDark(mx, my, d / 2 + 12); c.lineWidth = 17; c.stroke(); }
    if (STYLE.hand) { fillEll(Hn[0], Hn[1], 10.4, 10.4, STYLE.c.hand.m); c.lineWidth = 2.2; c.strokeStyle = INK; ell(Hn[0], Hn[1], 10.4, 10.4); c.stroke(); fillEll(Hn[0] - 3, Hn[1] - 3.5, 3, 2.2, STYLE.c.hand.l, -0.5); }
    else fillEll(Hn[0], Hn[1], 9.8, 9.8, gDark(Hn[0], Hn[1], 10.5));
    if (side === 1 && STYLE.wrist) {                       // Uhr am Handgelenk
      var WC = STYLE.c.wrist, wk = STYLE.wrist, wx = Hn[0] - dx / d * 11, wy = Hn[1] - dy / d * 11;
      c.lineCap = 'butt'; c.beginPath(); c.moveTo(wx - py * 9.4, wy + px * 9.4); c.lineTo(wx + py * 9.4, wy - px * 9.4);
      c.strokeStyle = INK; c.lineWidth = 7.4; c.stroke(); c.strokeStyle = wk === 'ice' ? WC.l : WC.d; c.lineWidth = 4.4; c.stroke(); c.lineCap = 'round';
      if (wk === 'smart') { shape(function () { c.rect(wx - 5, wy - 5, 10, 10); }, '#1E1A2E', INK, 2); c.fillStyle = WC.l; c.fillRect(wx - 2.5, wy - 2.5, 3, 3); c.fillRect(wx + 0.5, wy + 0.5, 2, 2); }
      else {
        shape(function () { c.arc(wx, wy, 6.4, 0, 6.2832); }, WC.m, INK, 2); fillEll(wx, wy, 3.8, 3.8, wk === 'ice' ? WC.l : '#FFFDF6');
        c.strokeStyle = INK; c.lineWidth = 1.2; c.beginPath(); c.moveTo(wx, wy); c.lineTo(wx, wy - 2.6); c.moveTo(wx, wy); c.lineTo(wx + 2, wy); c.stroke();
      }
      if (wk === 'ice' || wk === 'gold') {                 // funkelt
        for (var gi = 0; gi < (wk === 'ice' ? 4 : 2); gi++) {
          var gs = Math.sin(AT * (wk === 'ice' ? 7 : 4) + gi * 1.9);
          if (gs > 0.15) star4(wx + Math.cos(gi * 1.7 + 0.4) * 10, wy + Math.sin(gi * 1.7 + 0.4) * 10, gs * (wk === 'ice' ? 6.5 : 4.5), '#FFFDF6');
        }
      }
    }
  }
  function resolve(p) {
    var s = p.sit, k = p.tuck, hx = B3(35, 31, 10, s, k), hy = B3(-42, -25, -18, s, k) + p.drop;
    if (!p.handL) p.handL = [-hx + p.hip * 0.5 + (p.swL ? p.swL[0] : 0), hy + (p.swL ? p.swL[1] : 0)];
    if (!p.handR) p.handR = [hx + p.hip * 0.5 + (p.swR ? p.swR[0] : 0), hy + (p.swR ? p.swR[1] : 0)];
    if (!p.footL) p.footL = [0, 0];
    if (!p.footR) p.footR = [0, 0];
    return p;
  }
  function snap(v) { return Math.round(v * PXS) / PXS; }
  function shadow(p) {
    if (BARE) return;
    var sh = clamp01(1 - p.lift / 70);
    fillEll(snap(p.x), GROUND + 4.5, (34 + p.sit * 12) * SC * (0.6 + sh * 0.4), 5.5, 'rgba(70, 58, 84, .3)');
  }
  // Körperform: der Panda ist rund, die Pandadame schmaler mit Taille und Hüfte (eingerollt sind beide rund)
  function bodyPath(x, y, rx, ry, tuck) {
    if (STYLE.g !== 'w' || tuck > 0.5) { ell(x, y, rx, ry); return; }
    var top = y - ry, bot = y + ry, sh = rx * 0.86, wa = rx * 0.7, hi = rx * 1.06;
    c.beginPath(); c.moveTo(x, top);
    c.bezierCurveTo(x + sh * 0.9, top, x + sh * 1.12, y - ry * 0.55, x + wa, y - ry * 0.05);
    c.bezierCurveTo(x + wa * 0.96, y + ry * 0.2, x + hi * 1.04, y + ry * 0.3, x + hi, y + ry * 0.55);
    c.bezierCurveTo(x + hi * 0.96, y + ry * 0.9, x + rx * 0.5, bot, x, bot);
    c.bezierCurveTo(x - rx * 0.5, bot, x - hi * 0.96, y + ry * 0.9, x - hi, y + ry * 0.55);
    c.bezierCurveTo(x - hi * 1.04, y + ry * 0.3, x - wa * 0.96, y + ry * 0.2, x - wa, y - ry * 0.05);
    c.bezierCurveTo(x - sh * 1.12, y - ry * 0.55, x - sh * 0.9, top, x, top);
    c.closePath();
  }
  function drawPanda(p) {
    var s = p.sit, k = p.tuck, drop = p.drop, hip = p.hip;
    c.save();
    c.translate(snap(p.x), GROUND - snap(p.lift));
    c.scale(SC, SC);
    if (p.flip !== 1) c.scale(p.flip, 1);
    if (p.sq) c.scale(1 + p.sq * 0.1, 1 - p.sq * 0.12);
    if (p.rot) { c.translate(0, -30); c.rotate(p.rot); c.translate(0, 30); }
    if (p.lean) c.rotate(p.lean);
    var bcy = B3(-50, -36, -30, s, k) + drop, brx = B3(29, 35, 30, s, k), bry = B3(31, 33, 30, s, k) * (1 + p.breath * 0.012);
    var shx = B3(23, 27, 22, s, k), shy = B3(-72, -60, -44, s, k) + drop;
    if (STYLE.g === 'w') { brx *= L(0.86, 0.95, k); shx *= 0.88; }   // Pandadame: schmaler
    var hpx = B3(13, 18, 12, s, k), hpy = B3(-28, -16, -14, s, k) + drop * 0.6;
    var ftx = B3(15, 33, 15, s, k), fty = B3(-6, -11, -7, s, k), frx = B3(13, 14, 12, s, k), fry = B3(8, 13, 9, s, k);
    var hdy = B3(-100, -86, -42, s, k) + drop + p.headDy - p.breath * 0.4, hdx = hip * 0.35, hs = L(1, 0.85, k), padA = s * (1 - k);
    TURN = p.look || 0;
    if (STYLE.back || STYLE.fx) drawBehind(hip, shx, shy, brx, bcy);
    function legs() {
      for (var sd = -1; sd <= 1; sd += 2) {
        var f = sd < 0 ? p.footL : p.footR, fx2 = sd * ftx + f[0], fy2 = fty + f[1], hx2 = hip * 0.7 + sd * hpx;
        var PC = STYLE.legs ? STYLE.c.legs : null;
        c.lineCap = 'round'; c.beginPath(); c.moveTo(hx2, hpy); c.lineTo(fx2, fy2);
        if (PC) {
          var wide = STYLE.legs === 'cargo' ? 4.4 : 0;
          c.strokeStyle = INK; c.lineWidth = 21.6 + wide; c.stroke(); c.strokeStyle = PC.m; c.lineWidth = 17.6 + wide; c.stroke();
          if (wide) { var cx2 = L(hx2, fx2, 0.55) + sd * 6, cy2 = L(hpy, fy2, 0.55); shape(function () { c.rect(cx2 - 4.5, cy2 - 5, 9, 9); }, PC.d, INK, 1.6); c.fillStyle = PC.l; c.fillRect(cx2 - 4.5, cy2 - 5, 9, 2.4); }
          if (STYLE.legs === 'jogger') { c.strokeStyle = PC.l; c.lineWidth = 2.6; c.beginPath(); c.moveTo(hx2 + sd * 6, hpy); c.lineTo(fx2 + sd * 6, fy2 - 3); c.stroke(); }
          else if (STYLE.legs === 'suitpants') { c.strokeStyle = PC.l; c.lineWidth = 1.5; c.beginPath(); c.moveTo(hx2, hpy + 4); c.lineTo(fx2, fy2 - 3); c.stroke(); }
          else if (!wide) { c.strokeStyle = PC.l; c.lineWidth = 17.6; c.lineCap = 'butt'; c.beginPath(); c.moveTo(L(hx2, fx2, 0.72), L(hpy, fy2, 0.72)); c.lineTo(L(hx2, fx2, 0.9), L(hpy, fy2, 0.9)); c.stroke(); c.lineCap = 'round'; }
        } else { c.strokeStyle = gDark((hx2 + fx2) / 2, (hpy + fy2) / 2, 20); c.lineWidth = 19; c.stroke(); }
        if (STYLE.feet) drawShoe(STYLE.feet, STYLE.c.feet, fx2 + sd * L(2, 0, s), fy2 + L(1, 0, s), frx, fry, sd);
        else fillEll(fx2 + sd * L(2, 0, s), fy2 + L(1, 0, s), frx, fry, gDark(fx2, fy2, frx + 1));
        if (padA > 0.05 && !STYLE.feet) {
          c.globalAlpha = padA;
          fillEll(fx2, fy2 + 2.6, 6, 4.6, PINK); fillEll(fx2 - 5.6, fy2 - 4.4, 2.3, 2.3, PINK); fillEll(fx2, fy2 - 6.6, 2.4, 2.4, PINK); fillEll(fx2 + 5.6, fy2 - 4.4, 2.3, 2.3, PINK);
          fillEll(fx2 - 1.4, fy2 + 1.6, 2.6, 1.6, '#FBD3DA');
          c.globalAlpha = 1;
        }
      }
    }
    if (s < 0.5) legs();
    bodyPath(hip, bcy, brx, bry, k); c.fillStyle = gLight(hip, bcy, brx * 1.04); c.fill();
    c.save(); c.clip();
    fillEll(hip * 0.6, shy + 3, brx + 6, 15, gDark(hip * 0.6, shy + 3, brx + 8));
    if (STYLE.legs) { var wy = bcy + bry * 0.36; c.fillStyle = STYLE.c.legs.m; c.fillRect(hip - brx - 3, wy, 2 * brx + 6, bry); c.fillStyle = STYLE.c.legs.d; c.fillRect(hip - brx - 3, wy, 2 * brx + 6, 3); }
    if (STYLE.body) drawTop(STYLE.body, STYLE.c.body, hip, bcy, brx, bry, shy);
    if (STYLE.back === 'backpack') {                       // Rucksack-Träger
      var RC = STYLE.c.back; c.lineCap = 'butt';
      for (var rs = -1; rs <= 1; rs += 2) {
        c.beginPath(); c.moveTo(hip + rs * brx * 0.62, shy - 2); c.quadraticCurveTo(hip + rs * brx * 0.86, bcy - 6, hip + rs * brx * 0.74, bcy + bry * 0.34);
        c.strokeStyle = INK; c.lineWidth = 8.4; c.stroke(); c.strokeStyle = RC.d; c.lineWidth = 5; c.stroke();
        fillEll(hip + rs * brx * 0.82, bcy - 2, 2.6, 2, '#D2CED3');
      }
      c.lineCap = 'round';
    } else if (STYLE.back === 'duffel') {                  // Tragegurt der Duffelbag
      var DC = STYLE.c.back; c.lineCap = 'butt';
      c.beginPath(); c.moveTo(hip + brx, shy + 2); c.lineTo(hip - brx * 0.85, bcy + bry * 0.4); c.strokeStyle = INK; c.lineWidth = 9; c.stroke(); c.strokeStyle = DC.d; c.lineWidth = 5.6; c.stroke();
      fillEll(hip + brx * 0.3, L(shy + 2, bcy + bry * 0.4, 0.38), 2.6, 2.6, '#D2CED3'); c.lineCap = 'round';
    }
    if (STYLE.neck === 'bag') {                            // Umhängetasche: Gurt quer über die Brust
      var BG = STYLE.c.neck; c.lineCap = 'butt';
      c.beginPath(); c.moveTo(hip - brx, shy + 2); c.lineTo(hip + brx * 0.8, bcy + bry * 0.45); c.strokeStyle = INK; c.lineWidth = 7.4; c.stroke(); c.strokeStyle = BG.l; c.lineWidth = 4; c.stroke();
      c.save(); c.translate(hip + 6, bcy + 2); c.rotate(0.62);
      shape(function () { c.roundRect ? c.roundRect(-10, -6.5, 20, 13, 4) : c.rect(-10, -6.5, 20, 13); }, BG.m, INK, 2); c.fillStyle = BG.d; c.fillRect(-10, -1, 20, 2);
      c.restore(); c.lineCap = 'round';
    }
    c.restore();
    bodyPath(hip, bcy, brx, bry, k); c.lineWidth = 2.6; c.strokeStyle = INK; c.stroke();
    if (s >= 0.5) legs();
    var SL = [hip * 0.6 - shx, shy], SR = [hip * 0.6 + shx, shy];
    if (!p.armFrontL) arm(-1, SL, p.handL, null);
    if (!p.armFrontR) arm(1, SR, p.handR, p.shoot);
    if (STYLE.neck && STYLE.neck !== 'bag') drawNeck(STYLE.neck, hdx + (p.look || 0) * 2, hdy + 31 * hs, hs, STYLE.c.neck);
    drawHead(p, hdx, hdy, hs);
    if (p.armFrontL) arm(-1, SL, p.handL, null);
    if (p.armFrontR) arm(1, SR, p.handR, p.shoot);
    drawFront(hip, hdx, hdy, hs);
    c.restore();
  }
  // Wie weit muss die Kugel beim Rollen angehoben werden, damit Kopf, Ohren und Füße nicht im Boden stecken?
  var LOBES = [[0, 40], [-0.62, 51], [0.62, 51], [Math.PI - 0.58, 37], [Math.PI + 0.58, 37]];
  function rollLift(rot) {
    var m = 30;
    for (var i = 0; i < LOBES.length; i++) m = Math.max(m, LOBES[i][1] * Math.cos(LOBES[i][0] + rot - Math.PI));
    return (m - 30) * SC;
  }

  // ---------- Tanzschritte (je 4 Schläge) ----------
  var MOVES = [
    function (p, b) {                                   // Arme hoch und schwingen
      var sw = Math.sin(b * Math.PI);
      p.hip = sw * 7; p.lean = -sw * 0.05; p.look = sw * 0.5;
      p.handL = [-47 + sw * 10, -120 + Math.abs(sw) * 4]; p.handR = [47 + sw * 10, -120 + Math.abs(sw) * 4];
      p.footL = [0, -Math.max(0, sw) * 6]; p.footR = [0, -Math.max(0, -sw) * 6];
    },
    function (p, b) {                                   // Floss: Arme und Hüfte gegeneinander
      var sw = Math.tanh(2.6 * Math.sin(b * 2 * Math.PI)) / Math.tanh(2.6);
      p.hip = -sw * 10; p.lean = -sw * 0.03; p.look = -sw * 0.25; p.eyes = 'open'; p.mouth = 'smile';
      p.handL = [sw * 24 - 8, -46]; p.handR = [sw * 24 + 8, -46];
    },
    function (p, b) {                                   // Disco: Arm zeigt hoch und quer nach unten
      var pt = 0.5 - 0.5 * Math.cos(b * Math.PI);
      p.handR = [L(-20, 44, pt), L(-46, -122, pt)]; p.handL = [-27, -40];
      p.hip = (0.5 - pt) * 14; p.lean = (pt - 0.5) * 0.1; p.look = (pt - 0.5) * 1.5; p.lookY = -pt * 0.8;
      p.footR = [0, -pt * 4];
    },
    function (p, b) {                                   // Shimmy: runter und wieder hoch
      var depth = Math.sin(Math.PI * b / 4), sh = Math.sin(b * 4 * Math.PI);
      p.drop = depth * 13; p.lean = sh * 0.05; p.hip = sh * 4;
      p.handL = [-27, -64 + sh * 8 + depth * 13]; p.handR = [27, -64 - sh * 8 + depth * 13];
    }
  ];

  // ---------- Tänze je nach Outfit (je 4 Schläge) ----------
  // Jedes Teil bringt seine Schritte mit. Der Tanz wird aus dem zusammengesetzt, was der Panda gerade trägt.
  var STYLE_MOVES = {
    crip: function (p, b) {                              // Straße: Shuffle von einer Seite zur anderen, Knie locker
      var ph = b * Math.PI * 2, side = Math.sin(b * Math.PI / 2);
      p.x += side * 46; p.drop = 5; p.hip = Math.sin(ph) * 5; p.lean = -Math.cos(b * Math.PI / 2) * 0.06;
      p.footL = [7 * Math.cos(ph), -Math.max(0, Math.sin(ph)) * 6]; p.footR = [-7 * Math.cos(ph + 1.2), -Math.max(0, Math.sin(ph + 1.2)) * 6];
      p.handL = [-34 + Math.sin(ph) * 7, -34]; p.handR = [34 + Math.sin(ph) * 7, -34];
      p.look = Math.cos(b * Math.PI / 2) * 0.7; p.eyes = 'open'; p.mouth = 'flat'; p.sq = 0;
      var cq = (b * 2) % 1; fx({ k: 'dust', x: p.x - Math.cos(b * Math.PI / 2) * 16, y: GROUND + 3, r: 2 + cq * 8, a: (1 - cq) * 0.6 });
    },
    lean: function (p, b) {                              // Straße: lässig wippen, eine Hand vor der Brust
      var bob = Math.abs(Math.sin(b * Math.PI));
      p.drop = 4 + bob * 5; p.lean = Math.sin(b * Math.PI / 2) * 0.15; p.headTilt = Math.sin(b * Math.PI) * 0.08;
      p.handR = [18, -66 + Math.sin(b * Math.PI * 2) * 5]; p.handL = [-32, -30]; p.armFrontR = true;
      p.eyes = 'open'; p.mouth = 'flat'; p.look = 0.3; p.sq = 0;
      if (bob > 0.92) fx({ k: 'dust', x: p.x + 18, y: GROUND + 3, r: 5, a: 0.5 });
    },
    waltz: function (p, b) {                             // schick: Walzer mit Drehung
      var sway = Math.sin(b * Math.PI / 2), f = seg(b, 1.5, 2.5), fl = Math.cos(2 * Math.PI * f);
      p.x += sway * 20; p.lean = sway * 0.07; p.lift = Math.abs(Math.sin(b * Math.PI * 0.75)) * 3;
      p.handL = [-45, -80]; p.handR = [28, -50]; p.eyes = 'closed'; p.mouth = 'smile'; p.sq = 0;
      for (var wz = 0; wz < 3; wz++) fx({ k: 'spark', x: p.x + Math.cos(b * 1.6 + wz * 2.09) * 58, y: GROUND - 70 + Math.sin(b * 1.6 + wz * 2.09) * 16, r: 3.2, col: wz % 2 ? '#FFFDF6' : '#F9CD92' });
      if (f > 0 && f < 1) p.flip = Math.abs(fl) < 0.16 ? (fl < 0 ? -0.16 : 0.16) : fl;
    },
    tip: function (p, b) {                               // schick: Hut ziehen und verbeugen
      var u = Math.sin(Math.PI * b / 4);
      p.handR = L2([35, -42], [24, -114], Math.min(1, u * 2)); p.drop = u * 8; p.headDy = u * 9; p.hip = Math.sin(b * Math.PI) * 3;
      p.eyes = u > 0.6 ? 'closed' : 'open'; p.mouth = 'smile'; p.sq = 0;
      if (u > 0.75) fx({ k: 'spark', x: p.x + 40, y: GROUND - 160, r: (u - 0.75) * 26 });
    },
    hover: function (p, b) {                             // Flügel/Jetpack: schweben und in der Luft ein Rad schlagen
      p.fly = 1; p.lift = Math.min(1, b * 2, (4 - b) * 2) * (32 + Math.sin(b * Math.PI) * 6) + Math.sin(Math.PI * seg(b, 0.8, 3.2)) * 62; p.rot = Math.PI * 2 * ease(seg(b, 1, 3));
      p.handL = [-50, -82]; p.handR = [50, -82]; p.eyes = 'happy'; p.mouth = 'grin'; p.sq = 0;
      for (var hv = 0; hv < 3; hv++) { var hq2 = (b * 0.9 + hv / 3) % 1; fx({ k: 'spark', x: p.x + (hv - 1) * 18, y: GROUND - p.lift * SC + 4 + hq2 * 30, r: 3.4 * (1 - hq2), col: hv % 2 ? '#FFFDF6' : '#F9CD92' }); }
    },
    hop: function (p, b) {                               // süß: hüpfen und über dem Kopf klatschen
      var cl = Math.abs(Math.cos(b * Math.PI));
      p.lift = Math.abs(Math.sin(b * Math.PI)) * 15; p.hip = Math.sin(b * Math.PI) * 4;
      p.handL = [-10 - cl * 16, -118]; p.handR = [10 + cl * 16, -118]; p.eyes = 'happy'; p.mouth = 'grin';
      if (cl > 0.9) fx({ k: 'spark', x: p.x, y: GROUND - 176, r: 6 }); var hp2 = b % 1; fx({ k: 'heart', x: p.x + (Math.floor(b) % 2 ? 44 : -44), y: GROUND - 60 - hp2 * 40, s: 0.45, a: 1 - hp2 });
    }
  };
  function dancePool() {
    var pool = [];
    if (isRoad()) pool.push('crip', 'lean');
    if (FLYER[STYLE.back]) pool.push('hover');
    if (isFancy()) pool.push('waltz', 'tip');
    if (isCute()) pool.push('hop');
    return pool;
  }

  // ---------- Schritte ----------
  function walk(x0, x1) {
    var dir = x1 > x0 ? 1 : -1;
    return function (p, u, t) {
      var ph = t * 10.5, amp = Math.min(1, Math.min(u, 1 - u) * 8);
      p.x = L(x0, x1, ease(u) * 0.5 + u * 0.5);
      p.footL = [dir * 4 * Math.cos(ph) * amp, -Math.max(0, Math.sin(ph)) * 7 * amp];
      p.footR = [-dir * 4 * Math.cos(ph) * amp, -Math.max(0, -Math.sin(ph)) * 7 * amp];
      p.lift = Math.abs(Math.sin(ph)) * 2.2 * amp;
      p.lean = (dir * 0.05 + Math.sin(ph) * 0.05) * amp;
      p.look = dir * 0.8 * Math.min(1, u * 6, (1 - u) * 6 + 0.3);
      p.swL = [dir * 5 * Math.sin(ph) * amp, 0]; p.swR = [-dir * 5 * Math.sin(ph) * amp, 0];
      p.walkT = t; p.walkDir = dir; p.walkAmp = amp;
      var wq = (ph / Math.PI) % 1; if (wq < 0.4 && amp > 0.5) fx({ k: 'dust', x: p.x - dir * 12, y: GROUND + 3, r: 2 + wq * 9, a: (0.4 - wq) * 1.3 });
    };
  }
  function dance(x, order) {
    return function (p, u, t) {
      var bt = t / BEAT, mv = Math.floor(bt / 4), bounce = Math.max(0, Math.cos(bt * 2 * Math.PI));
      p.x = x; p.eyes = 'happy'; p.mouth = 'grin'; p.sq = bounce * 0.45;
      for (var i = 0; i < 5; i++) {
        var ph = (t * 0.55 + i * 0.2) % 1;
        fx({ k: 'note', x: x + (i % 2 ? 1 : -1) * (58 + i * 9) + Math.sin(ph * 6 + i) * 5, y: GROUND - 120 - ph * 74, a: Math.sin(Math.PI * ph), col: NOTE_COLS[i % 4], r: Math.sin(ph * 5 + i) * 0.3 });
      }
      if (mv >= 4) {                                    // Schluss: Sprung mit Drehung
        var f = clamp01((bt - 16) / 2), fl = Math.cos(2 * Math.PI * f);
        p.lift = Math.sin(Math.PI * f) * (FLYER[STYLE.back] ? 62 : 30); p.sq = f > 0.9 ? 0.8 : -Math.sin(Math.PI * f) * 0.5;
        p.flip = Math.abs(fl) < 0.16 ? (fl < 0 ? -0.16 : 0.16) : fl;
        p.handL = [-46, -122]; p.handR = [46, -122];
        return;
      }
      var pool = dancePool();
      (pool.length ? STYLE_MOVES[pool[mv % pool.length]] : MOVES[order[mv]])(p, bt - mv * 4);
    };
  }
  function crouch(x, dir) {
    return function (p, u) {
      var e = ease(u);
      p.x = x; p.drop = e * 14; p.look = dir * 0.8; p.lean = dir * e * 0.1; p.headDy = e * 3;
      p.handL = [-16 + dir * 10, L(-42, -12, e)]; p.handR = [16 + dir * 10, L(-42, -12, e)];
    };
  }
  function roll(x0, dir) {
    return function (p, u) {
      var e = ease(u) * 0.35 + u * 0.65;
      p.x = x0 + dir * ROLL * e; p.rot = dir * Math.PI * 2 * e; p.tuck = 1; p.rollU = u; p.rollDir = dir;
      p.lift = rollLift(p.rot); p.eyes = 'closed'; p.mouth = 'grin';
      for (var i = 0; i < 3; i++) fx({ k: 'line', x: p.x - dir * (44 + i * 12) - (dir > 0 ? 16 + i * 4 : 0), y: GROUND - 18 - i * 16, len: 16 + i * 4, a: Math.sin(Math.PI * u) * 0.5 });
    };
  }
  function land(x) {
    return function (p, u, t) {
      p.x = x; p.sit = 1; p.tuck = 1 - ease(seg(u, 0, 0.3)); p.sq = Math.sin(Math.PI * seg(u, 0.05, 0.5)) * 0.9;
      p.headTilt = Math.sin(t * 13) * 0.1 * (1 - u); p.eyes = u < 0.55 ? 'dizzy' : 'open'; p.mouth = u < 0.55 ? 'o' : 'smile';
      if (u < 0.6) for (var ds = 0; ds < 3; ds++) fx({ k: 'spark', x: x + Math.cos(t * 8 + ds * 2.09) * 34, y: GROUND - 128 + Math.sin(t * 8 + ds * 2.09) * 9, r: 4.5, col: '#F9CD92', a: 1 - u / 0.6 });
      if (u < 0.7) for (var i = 0; i < 4; i++) fx({ k: 'dust', x: x + (i - 1.5) * 28, y: GROUND + 2 - u * 8, r: 4 + u * 9, a: (1 - u / 0.7) * 0.6 });
    };
  }
  function stand(x) { return function (p, u) { p.x = x; p.sit = 1 - ease(u); p.sq = Math.sin(Math.PI * u) * 0.3; }; }
  function stretch(x) {
    return function (p, u) {
      var up = Math.sin(Math.PI * u);
      p.x = x; p.handL = [L(-35, -44, up), L(-42, -124, up)]; p.handR = [L(35, 44, up), L(-42, -124, up)];
      if (up > 0.6) { fx({ k: 'spark', x: x - 54, y: GROUND - 156, r: (up - 0.6) * 14 }); fx({ k: 'spark', x: x + 54, y: GROUND - 156, r: (up - 0.6) * 14 }); }
      p.lift = up * 3; p.eyes = up > 0.3 ? 'happy' : 'open'; p.mouth = up > 0.3 ? 'grin' : 'smile'; p.headTilt = -up * 0.05;
    };
  }
  function wave(x, sit) {
    return function (p, u, t) {
      var up = Math.min(1, u * 6, (1 - u) * 6), base = sit ? [31, -25] : [35, -42];
      p.x = x; p.sit = sit; p.eyes = 'happy'; p.mouth = 'grin'; p.headTilt = 0.05 * up; p.waveUp = up; p.waveSit = sit;
      for (var wv = 0; wv < 2; wv++) fx({ k: 'spark', x: x + 70 + wv * 12, y: GROUND - (sit ? 128 : 146) - wv * 12, r: Math.max(0, Math.sin(t * 9 + wv * 2)) * 5 * up, col: wv ? '#FFFDF6' : '#F9CD92' });
      p.handR = [L(base[0], 46 + Math.sin(t * 12) * 7, up), L(base[1], sit ? -98 : -112, up)];
    };
  }
  var S_GRAB = function (p, u, t) {
    var tg = [42.7, -66.9], rest = [22, -46];
    p.x = X_SIT; p.sit = 1; p.look = 0.9; p.lookY = -0.3; p.mouth = u > 0.6 ? 'grin' : 'o';
    if (u < 0.45) p.handR = L2([31, -25], tg, ease(u / 0.45));
    else if (u < 0.6) { p.handR = [tg[0] - (u - 0.45) / 0.15 * 3, tg[1] + Math.sin(t * 46) * 1.2]; p.tug = Math.sin(t * 46) * 0.12 - (u - 0.45) * 1.2; }
    else { var e = ease((u - 0.6) / 0.4); p.handR = L2([39.7, -66], rest, e); p.shoot = { len: 30, ang: L(SHOOT_ANG, -2.36, e) }; p.armFrontR = e > 0.4; p.eyes = 'happy'; }
    if (u > 0.6 && u < 0.85) for (var i = 0; i < 3; i++) fx({ k: 'leaf', x: STALK_X - 6 + i * 9, y: GROUND - SHOOT_H - 10 + (u - 0.6) * 150 + i * 8, r: (u - 0.6) * 9 + i, a: 1 - (u - 0.6) * 4 });
  };
  var S_EAT = function (p, u, t) {
    var n = Math.min(4, Math.floor(t / 1.4)), ph = t / 1.4 - n;
    var len = Math.max(0, 30 - n * 6 - 6 * ease(seg(ph, 0.3, 0.45)));
    var bite = [1.5 + 0.72 * (len + 3), -66 + 0.69 * (len + 3)], rest = [bite[0] + 6, bite[1] + 8];
    var b = Math.sin(Math.PI * seg(ph, 0, 0.6)), chewing = ph > 0.42;
    p.x = X_SIT; p.sit = 1; p.armFrontR = true; p.look = 0.25;
    p.handR = L2(rest, bite, b); p.shoot = { len: len, ang: -2.36 + (1 - b) * 0.14 };
    p.chew = chewing ? Math.abs(Math.sin((ph - 0.42) * 17)) : 0;
    p.mouth = chewing ? 'chew' : (b > 0.35 ? 'open' : 'smile'); p.mouthOpen = b;
    p.eyes = chewing ? 'happy' : 'open'; p.headDy = p.chew * 1.2;
    for (var k = 0; k <= n; k++) {
      var age = t - (k * 1.4 + 0.6);
      if (age > 0 && age < 0.9) for (var j = 0; j < 3; j++) fx({ k: 'crumb', x: X_SIT + (j - 1) * 7 + Math.sin(k * 3 + j) * 4, y: GROUND - 76 + age * age * 62 + j * 3, a: 1 - age });
    }
  };

  var S_YAWN = function (p, u) { var o = Math.sin(Math.PI * u); p.x = X_SIT; p.sit = 1; p.mouth = 'yawn'; fx({ k: 'bub', x: X_SIT - 30, y: GROUND - 104 + u * 10, r: 2.4 * o, fill: true }); p.mouthOpen = o; p.eyes = 'closed'; p.headTilt = -0.08 * o; p.headDy = -2 * o; };
  var S_SLEEP = function (p, u, t) {
    var br = Math.sin(t * 1.7);
    if (u < 0.94) fx({ k: 'bub', x: X_SIT + 12, y: GROUND - 84, r: 4 + (1 + br) * 3.4 * Math.min(1, u * 4) });
    p.x = X_SIT; p.sit = 1; p.eyes = 'closed'; p.mouth = 'flat'; p.headDy = 4 + br * 1.6; p.headTilt = 0.12 + br * 0.02; p.breath = br * 2.5;
    for (var i = 0; i < 3; i++) { var ph = (t * 0.42 + i / 3) % 1; fx({ k: 'z', x: X_SIT + 44 + ph * 28, y: GROUND - 150 - ph * 56, size: 10 + ph * 13, a: Math.sin(Math.PI * ph) * Math.min(1, u * 8, (1 - u) * 8) }); }
  };
  var S_WAKE = function (p, u) { p.x = X_SIT; p.sit = 1; p.eyes = 'wide'; p.mouth = 'o'; p.lift = Math.sin(Math.PI * u) * 5; for (var pb = 0; pb < 4; pb++) fx({ k: 'spark', x: X_SIT + 12 + Math.cos(pb * 1.57 + 0.6) * (6 + u * 16), y: GROUND - 84 + Math.sin(pb * 1.57 + 0.6) * (6 + u * 16), r: 3 * (1 - u), col: '#9DBBF2' }); };

  function program(alt) {
    var st = [], sum = 0, info = {};
    function add(d, fn) { st.push({ d: d, fn: fn, at: sum }); sum += d; }
    var side = alt ? -1 : 1, peek = alt ? 148 : 290;
    add(2.4, function (p, u, t) { p.x = X_MID; p.look = (hump(t, 1.2, 2.2) - hump(t, 0.3, 1.1)) * 0.9; });
    add(1.8, walk(X_MID, peek));
    add(1.4, function (p, u) { var e = hump(u, 0, 1); p.x = peek; p.look = side * 0.7; p.lookY = -e; p.headTilt = -side * 0.05 * e; p.mouth = 'o'; fx({ k: 'leaf', x: peek + side * 34 + Math.sin(u * 7) * 8, y: GROUND - 178 + u * 70, r: Math.sin(u * 8) * 0.9, a: Math.sin(Math.PI * u) }); });
    add(1.8, walk(peek, X_MID));
    add(1.9, wave(X_MID, 0));
    add(0.45, function (p, u) { p.x = X_MID; p.eyes = 'wide'; p.mouth = 'o'; p.lift = Math.sin(Math.PI * u) * 9; fx({ k: 'spark', x: X_MID + 34, y: GROUND - 168, r: Math.sin(Math.PI * u) * 7 }); if (u > 0.8) fx({ k: 'dust', x: X_MID, y: GROUND + 3, r: 6, a: 0.5 }); });
    add(18 * BEAT, dance(X_MID, alt ? [2, 0, 3, 1] : [0, 1, 2, 3]));
    add(1.1, function (p, u, t) { p.x = X_MID; p.eyes = 'happy'; p.mouth = 'grin'; p.handL = [-40, -118]; p.handR = [40, -118]; for (var cf = 0; cf < 7; cf++) fx({ k: 'spark', x: X_MID + (cf - 3) * 20 + Math.sin(t * 5 + cf) * 5, y: GROUND - 176 + u * (50 + cf * 6), r: 3.4, col: NOTE_COLS[cf % 4], a: 1 - u * u }); p.lift = Math.abs(Math.sin(t * 9)) * 5; });
    add(1.4, function (p, u) {
      p.x = X_MID; p.look = 0.9; p.mouth = u < 0.6 ? 'o' : 'grin';
      fx({ k: 'bubble', x: X_MID + 66, y: GROUND - 178, s: Math.min(1, u * 5, (1 - u) * 7) });
    });
    add(2.2, walk(X_MID, X_RUN));
    add(0.5, crouch(X_RUN, 1));
    add(2.2, roll(X_RUN, 1));
    add(1.0, land(X_SIT));
    info.snap = sum + 1.4 * 0.6;
    add(1.4, S_GRAB);
    add(7.0, S_EAT);
    add(1.6, function (p, u, t) { p.x = X_SIT; p.sit = 1; p.eyes = 'happy'; p.mouth = 'grin'; fx({ k: 'heart', x: X_SIT + 38, y: GROUND - 118 - u * 26, s: 0.5 + u * 0.2, a: Math.sin(Math.PI * u) }); p.handL = [-4 + Math.cos(t * 7) * 8, -34 + Math.sin(t * 7) * 5]; p.headTilt = Math.sin(t * 3) * 0.05; });
    if (!alt) {
      add(1.3, S_YAWN);
      add(5.0, S_SLEEP);
      add(0.6, S_WAKE);
      add(0.8, stand(X_SIT));
      add(2.2, walk(X_SIT, X_MID));
      add(1.4, stretch(X_MID));
    } else {
      add(0.8, stand(X_SIT));
      add(0.5, crouch(X_SIT, -1));
      add(2.2, roll(X_SIT, -1));
      add(1.0, land(X_RUN));
      add(1.4, wave(X_RUN, 1));
      add(0.8, stand(X_RUN));
      add(2.2, walk(X_RUN, X_MID));
      add(1.2, stretch(X_MID));
    }
    info.steps = st; info.total = sum;
    return info;
  }
  var PROG = [program(0), program(1)], CYCLE = PROG[0].total + PROG[1].total;

  // ---------- Bambus füttern ----------
  // Der Panda freut sich, läuft nach links zu einem Bambus, schnappt sich den frischen Trieb, isst ihn und läuft zurück.
  // Gezeichnet wird er dabei gespiegelt (Achse AX): dann passen Greifen und Essen genau wie beim Bambus rechts.
  var AX = 222, FEAST = null, feastT = 0, SMOKE_AT = PROG[0].steps[8].at;
  function wp(lx, ly) { return [X_SIT + lx * SC, GROUND + ly * SC]; }     // Punkt am sitzenden Panda → Bild
  // Straßen-Outfit: Bambus schnappen, mit dem Feuerzeug anzünden, ein paar Züge nehmen (Rauchwolken), wegschnippen
  function smokeSteps(add) {
    var FULL = 24, STUB = 9;   // Länge am Anfang und der Stummel am Ende
    var LIT = function (b, len) { var h = L2([30, -44], [14, -60], b), ang = L(-0.9, -0.4, b); return { h: h, ang: ang, len: len, tip: [h[0] + len * Math.cos(ang), h[1] + len * Math.sin(ang)] }; };
    // Der Bambus wird als Effekt ÜBER Panda und Kleidung gezeichnet (nicht im Arm): sonst verdecken ihn Ärmel und die andere Hand
    function stick(h, ang, len) { var w = wp(h[0], h[1]); fx({ k: 'stick', x: w[0], y: w[1], ang: ang, len: len * SC, lw: 6.4, bare: len < 14 }); }
    function hold(p, s) { p.x = X_SIT; p.sit = 1; p.armFrontR = true; p.handR = s.h; stick(s.h, s.ang, s.len); }
    add(1.6, function (p, u, t) {                          // anzünden
      var s = LIT(ease(seg(u, 0, 0.25)), FULL), reach = ease(seg(u, 0.15, 0.4)) * (1 - ease(seg(u, 0.85, 1)));
      hold(p, s); p.look = 0.5; p.lookY = -0.2; p.mouth = 'flat';
      p.handL = L2([-31, -25], [s.tip[0] - 7, s.tip[1] + 14], reach); p.armFrontL = reach > 0.3;
      var w = wp(s.tip[0] - 3, s.tip[1] + 5);
      if (reach > 0.6) fx({ k: 'lighter', x: w[0], y: w[1], on: (t * 6) % 1 > 0.2, fl: Math.sin(t * 31) * 2 });
      if (u > 0.55) { var e0 = wp(s.tip[0], s.tip[1]); fx({ k: 'ember', x: e0[0], y: e0[1], r: 2 + seg(u, 0.55, 0.9) * 1.6 }); }
    });
    add(7.8, function (p, u, t) {                          // sechs Züge: ziehen und ausatmen
      var cyc = 1.3, n = Math.floor(t / cyc), ph = t / cyc - n, inhale = ph > 0.1 && ph < 0.5, i;
      var lvl = Math.min(1, (n + (ph > 0.5 ? 1 : 0)) / 5);   // nach jedem Zug eine Stufe röter
      if (lvl > 0) { RED_LEVEL = Math.max(RED_LEVEL, lvl); RED_UNTIL = now() + 120; }
      var burnt = Math.min(6, n + seg(ph, 0.1, 0.5)) / 6;   // bei jedem Zug brennt ein Stück weg
      var s = LIT(ph < 0.5 ? ease(seg(ph, 0, 0.12)) : 1 - ease(seg(ph, 0.5, 0.66)), L(FULL, STUB, burnt));
      hold(p, s); p.look = 0.3; p.eyes = inhale ? 'closed' : 'open'; p.mouth = inhale ? 'flat' : ph < 0.86 ? 'o' : 'smile'; p.headTilt = inhale ? -0.04 : 0.04;
      var tp = wp(s.tip[0], s.tip[1]), mo = wp(6, -64);
      fx({ k: 'ember', x: tp[0], y: tp[1], r: inhale ? 3.7 + Math.sin(t * 20) * 0.6 : 2.5 });
      for (i = 0; i < 2; i++) { var q = (t * 0.8 + i / 2) % 1; fx({ k: 'smoke', x: tp[0] + Math.sin(q * 5 + i) * 3, y: tp[1] - 4 - q * 30, r: 2 + q * 3.4, a: (1 - q) * 0.75 }); }
      for (var k = 0; k <= n; k++) {
        var age = t - (k + 0.56) * cyc;
        if (age > 0 && age < 2.3) for (i = 0; i < 3; i++) fx({ k: 'smoke', x: mo[0] - 12 - age * (20 + i * 6), y: mo[1] - 4 - age * (22 + i * 10) + Math.sin(age * 4 + i) * 3, r: 6 + age * 9 + i * 2, a: 1 - age / 2.3 });
      }
    });
    // Der weggeschnippte Bambus landet im Gras, brennt dort ab und zerfällt zu Asche. age = Sekunden seit der Landung.
    var LAND = wp(-80, 1.5);
    function burn(age) {
      if (age < 0 || age > 2.7) return;
      var left = 1 - seg(age, 0, 1.0), len = STUB * SC * left, i;
      if (left > 0.04) {
        fx({ k: 'stick', x: LAND[0] - 12, y: LAND[1], ang: 0.06, len: len, lw: 6.4, bare: true });
        fx({ k: 'ember', x: LAND[0] - 12 + len, y: LAND[1] + 0.5, r: 3.4 + Math.sin(age * 23) * 0.8 });
        fx({ k: 'flame', x: LAND[0] - 12 + len, y: LAND[1] - 2, h: 9 + Math.sin(age * 31) * 3 });
      }
      var fade = 1 - seg(age, 1.7, 2.7);
      fx({ k: 'ash', x: LAND[0] - 6, y: LAND[1] + 1.5, r: 10 * seg(age, 0.1, 1.0), a: fade });
      for (i = 0; i < 3; i++) { var q = (age * 0.7 + i / 3) % 1; fx({ k: 'smoke', x: LAND[0] - 8 + len + Math.sin(q * 6 + i) * 4, y: LAND[1] - 6 - q * 34, r: 2.4 + q * 4, a: (1 - q) * 0.7 * fade * (left > 0.04 ? 1 : 0.6) }); }
    }
    add(0.9, function (p, u) {                             // wegschnippen: im Bogen ins Gras
      var wind = ease(seg(u, 0, 0.3)), go = ease(seg(u, 0.3, 0.5));
      p.x = X_SIT; p.sit = 1; p.armFrontR = true; p.mouth = 'grin'; p.look = -0.8;
      p.handR = L2(L2([30, -44], [40, -50], wind), [-8, -84], go);
      if (u < 0.4) stick(p.handR, -0.9 - wind * 0.9, STUB);
      else if (u < 0.82) {
        var v = (u - 0.4) / 0.42, h0 = wp(-8, -84), sx = L(h0[0], LAND[0], v), sy = L(h0[1], LAND[1], v) - Math.sin(Math.PI * v) * 46, an = -2.2 - v * 9.4;
        fx({ k: 'stick', x: sx, y: sy, ang: an, len: STUB * SC, lw: 6.4, bare: true });
        fx({ k: 'ember', x: sx + Math.cos(an) * STUB * SC, y: sy + Math.sin(an) * STUB * SC, r: 2.6 });
      } else burn((u - 0.82) * 0.9);
    });
    add(1.5, function (p, u, t) { p.x = X_SIT; p.sit = 1; p.eyes = 'happy'; p.mouth = 'grin'; p.look = -0.6; p.headDy = Math.abs(Math.sin(t * 7)) * 2.2 * (1 - u); burn(0.16 + t); });
    return burn;
  }
  function feastProgram(x0, s0, kind, plan) {
    // In der kleinen Ansicht (BARE) steht nur rechts Bambus: dann spielt jede Szene dort, sonst käme der Bambus aus dem Nichts
    var flip = BARE; if (flip && kind === 'snackL') kind = 'snackR';
    var st = [], sum = 0, info = { right: flip }, m0 = flip ? x0 : 2 * AX - x0, back = flip ? X_MID : 2 * AX - X_MID;
    function add(d, fn) { st.push({ d: d, fn: fn, at: sum }); sum += d; }
    if (kind === 'snackL' || kind === 'snackR') {            // Heißhunger: ohne Rolle hinlaufen, Trieb schnappen, wegfuttern
      var R = kind === 'snackR', from = R ? x0 : m0, home = R ? X_MID : back;
      add(Math.max(0.8, Math.abs(X_SIT - from) / 95), walk(from, X_SIT));
      add(0.5, function (p, u) { p.x = X_SIT; p.sit = ease(u); p.look = 0.8; p.mouth = 'grin'; });
      var happy = function (p, u, t) { p.x = X_SIT; p.sit = 1; p.eyes = 'happy'; p.mouth = 'grin'; p.handL = [-4 + Math.cos(t * 7) * 8, -34 + Math.sin(t * 7) * 5]; };
      var todo = plan || 'e'; info.snaps = [];
      for (var ti = 0; ti < todo.length; ti++) {
        if (todo.charAt(ti) === 'z') { add(1.0, S_YAWN); add(3.4, S_SLEEP); add(0.6, S_WAKE); continue; }
        // der nächste Trieb wächst schon nach, während er noch am letzten kaut
        info.snaps.push({ grow: info.snaps.length ? sum - 1.3 : (R ? null : 0.1), snap: sum + 1.4 * 0.6 });
        add(1.4, S_GRAB);
        add(4.2, S_EAT);
        add(ti === todo.length - 1 ? 0.8 : 0.45, happy);
      }
      info.snap = info.snaps[0].snap;
      add(0.8, stand(X_SIT));
      add(Math.max(0.8, Math.abs(home - X_SIT) / 95), walk(X_SIT, home));
      info.steps = st; info.total = sum; info.right = R;
      return info;
    }
    if (kind === 'smoke') {
      add(Math.max(0.9, Math.abs(X_SIT - m0) / 80), walk(m0, X_SIT));
      add(0.6, function (p, u) { p.x = X_SIT; p.sit = ease(u); p.look = 0.8; });
      info.snap = sum + 1.4 * 0.6;
      add(1.4, S_GRAB);
      var burn = smokeSteps(add), st0 = stand(X_SIT);
      add(0.8, function (p, u, t) { st0(p, u, t); burn(1.66 + t); });
      add(Math.max(0.9, Math.abs(back - X_SIT) / 80), walk(X_SIT, back));
      info.steps = st; info.total = sum;
      return info;
    }
    add(0.7, function (p, u) { p.x = m0; p.sit = s0 * (1 - ease(u)); p.eyes = 'wide'; p.mouth = 'o'; p.lift = Math.sin(Math.PI * seg(u, 0.3, 1)) * 10; p.look = 0.8; });
    add(Math.max(0.7, Math.abs(X_SIT - m0) / 110), walk(m0, X_SIT));
    add(0.6, function (p, u) { p.x = X_SIT; p.sit = ease(u); p.look = 0.8; p.mouth = 'grin'; });
    info.snap = sum + 1.4 * 0.6;
    add(1.4, S_GRAB);
    add(7.0, S_EAT);
    add(1.8, function (p, u, t) {
      p.x = X_SIT; p.sit = 1; p.eyes = 'happy'; p.mouth = 'grin'; p.handL = [-4 + Math.cos(t * 7) * 8, -34 + Math.sin(t * 7) * 5]; p.headTilt = Math.sin(t * 3) * 0.05;
      for (var i = 0; i < 4; i++) { var ph = (t * 0.7 + i / 4) % 1; fx({ k: 'heart', x: X_SIT + (i % 2 ? 18 : -18) + Math.sin(ph * 7 + i) * 6, y: GROUND - 120 - ph * 70, s: 0.7 + ph * 0.3, a: Math.sin(Math.PI * ph) * Math.min(1, (1 - u) * 5) }); }
    });
    add(0.8, stand(X_SIT));
    add(Math.max(0.8, Math.abs(back - X_SIT) / 100), walk(X_SIT, back));
    add(0.5, function (p) { p.x = back; });
    info.steps = st; info.total = sum;
    return info;
  }
  var hungry = 0, sceneN = 0;
  // Heißhunger: er isst mehrere Triebe direkt hintereinander (e), manchmal mit einem Nickerchen dazwischen (z), dann läuft er kurz herum
  var MUNCH = [['snackL', 'eeze'], ['snackR', 'eee'], ['smoke'], ['snackR', 'ee'], ['snackL', 'ezee'], ['snackR', 'eeee'], ['smoke']];
  // Steht er gerade ruhig in der Mitte? Nur dann beginnt eine Extra-Szene, damit nichts springt.
  function calmNow() {
    var tc = animT % CYCLE, first = tc < PROG[0].total, p0 = poseAt(first ? PROG[0] : PROG[1], animT, first ? tc : tc - PROG[0].total);
    return Math.abs(p0.x - X_MID) < 8 && p0.sit < 0.1 && p0.tuck < 0.1 && !p0.rot && p0.lift < 3;
  }
  function startFeast(kind, plan) {
    if (FEAST && ((kind && kind !== 'feed') || FEAST.kind === 'feed')) return;   // Füttern geht vor, sonst läuft die Szene zu Ende
    var tc = animT % CYCLE, first = tc < PROG[0].total, info = first ? PROG[0] : PROG[1], p0 = poseAt(info, animT, first ? tc : tc - PROG[0].total);
    FEAST = feastProgram(Math.max(60, Math.min(380, p0.x)), clamp01(p0.sit), kind, plan);
    FEAST.kind = kind || 'feed'; FEAST.resume = FEAST.kind === 'feed' ? 0 : animT;
    feastT = 0; react = null; lastIdx = -1;
  }

  var NUM = ['x', 'lift', 'sit', 'tuck', 'look', 'lookY', 'headTilt', 'headDy', 'hip', 'lean', 'drop', 'sq'];
  function basePose(T) {
    return { x: X_MID, lift: 0, sit: 0, tuck: 0, look: 0, lookY: 0, headTilt: 0, headDy: 0, hip: 0, lean: 0, drop: 0, sq: 0, rot: 0, flip: 1,
      breath: Math.sin(T * 2.1), eyes: 'open', mouth: 'smile', chew: 0, mouthOpen: 0, tug: 0 };
  }
  function poseAt(info, T, tl) {
    var st = info.steps, i = 0;
    while (i < st.length - 1 && tl >= st[i].at + st[i].d) i++;
    var s = st[i], lt = tl - s.at, p = basePose(T);
    s.fn(p, clamp01(lt / s.d), lt); resolve(p);
    if (i > 0 && lt < BL) {                              // weicher Übergang vom vorigen Schritt
      var pr = st[i - 1], q = basePose(T), e = ease(lt / BL), k;
      FXOFF = true; pr.fn(q, 1, pr.d); FXOFF = false; resolve(q);
      for (k = 0; k < NUM.length; k++) p[NUM[k]] = L(q[NUM[k]], p[NUM[k]], e);
      p.handL = L2(q.handL, p.handL, e); p.handR = L2(q.handR, p.handR, e);
      p.footL = L2(q.footL, p.footL, e); p.footR = L2(q.footR, p.footR, e);
    }
    return p;
  }

  // ---------- Effekte ----------
  function drawFx(T) {
    for (var i = 0; i < FX.length; i++) {
      var f = FX[i];
      if (f.a != null && f.a <= 0.01) continue;
      c.globalAlpha = f.a == null ? 1 : clamp01(f.a);
      if (f.k === 'note') {
        c.save(); c.translate(f.x, f.y); c.rotate(f.r);
        fillEll(0, 0, 5.4, 4, f.col, -0.4);
        c.strokeStyle = f.col; c.lineWidth = 2.2; c.lineCap = 'round';
        c.beginPath(); c.moveTo(4.6, -1); c.lineTo(4.6, -17); c.quadraticCurveTo(10, -15, 11, -9); c.stroke();
        c.restore();
      } else if (f.k === 'z') {
        var zs = f.size * 0.42;
        c.strokeStyle = '#8C6FE6'; c.lineWidth = Math.max(2, f.size * 0.17); c.lineCap = 'round'; c.lineJoin = 'round';
        c.beginPath(); c.moveTo(f.x - zs, f.y - zs); c.lineTo(f.x + zs, f.y - zs); c.lineTo(f.x - zs, f.y + zs); c.lineTo(f.x + zs, f.y + zs); c.stroke();
      } else if (f.k === 'crumb') { fillEll(f.x, f.y, 2, 1.6, G1);
      } else if (f.k === 'dust') { fillEll(f.x, f.y, f.r, f.r * 0.7, '#D9CDB8');
      } else if (f.k === 'line') { c.strokeStyle = '#CFC3AE'; c.lineWidth = 2.4; c.lineCap = 'round'; c.beginPath(); c.moveTo(f.x, f.y); c.lineTo(f.x + f.len, f.y); c.stroke();
      } else if (f.k === 'leaf') { leaf(f.x, f.y, f.r, 12, 3.2, G2, G3);
      } else if (f.k === 'spark') { if (f.r > 0.5) star4(f.x, f.y, f.r, f.col || '#F9CD92');
      } else if (f.k === 'bub') { if (f.r > 0.5) { if (f.fill) fillEll(f.x, f.y, f.r, f.r * 1.3, '#9DBBF2'); else { c.lineWidth = 1.8; c.strokeStyle = '#9DBBF2'; ell(f.x, f.y, f.r, f.r); c.stroke(); fillEll(f.x - f.r * 0.35, f.y - f.r * 0.35, f.r * 0.25, f.r * 0.2, '#FFFDF6'); } }
      } else if (f.k === 'smoke') { fillEll(f.x, f.y, f.r, f.r * 0.86, '#D2CED3'); fillEll(f.x - f.r * 0.25, f.y - f.r * 0.25, f.r * 0.55, f.r * 0.5, '#ECE7DF');
      } else if (f.k === 'ember') { fillEll(f.x, f.y, f.r, f.r, '#F0A04B'); fillEll(f.x, f.y, f.r * 0.5, f.r * 0.5, '#F9CD92');
      } else if (f.k === 'stick') { if (f.bare) { var bx = Math.cos(f.ang), by = Math.sin(f.ang); c.lineCap = 'round'; c.beginPath(); c.moveTo(f.x, f.y); c.lineTo(f.x + bx * f.len, f.y + by * f.len); c.strokeStyle = G3; c.lineWidth = f.lw + 2; c.stroke(); c.strokeStyle = G1; c.lineWidth = f.lw; c.stroke(); } else shootShape(f.x, f.y, f.ang, f.len || 22, f.lw || 5);
      } else if (f.k === 'flame') { shape(function () { c.moveTo(f.x - 4, f.y); c.quadraticCurveTo(f.x, f.y - f.h * 2, f.x + 4, f.y); c.closePath(); }, '#F0A04B'); shape(function () { c.moveTo(f.x - 2, f.y); c.quadraticCurveTo(f.x, f.y - f.h, f.x + 2, f.y); c.closePath(); }, '#F9CD92');
      } else if (f.k === 'ash') { if (f.r > 0.6) { fillEll(f.x, f.y, f.r, f.r * 0.3, '#86829B'); fillEll(f.x - f.r * 0.2, f.y - f.r * 0.08, f.r * 0.6, f.r * 0.2, '#AFABBB'); fillEll(f.x + f.r * 0.5, f.y - 1, 1.4, 1, '#5D5978'); fillEll(f.x - f.r * 0.6, f.y, 1.2, 0.9, '#5D5978'); }
      } else if (f.k === 'lighter') {
        c.fillStyle = INK; c.fillRect(f.x - 3.8, f.y - 1, 7.6, 12); c.fillStyle = '#C9456A'; c.fillRect(f.x - 2.6, f.y + 0.2, 5.2, 9.6); c.fillStyle = '#AFABBB'; c.fillRect(f.x - 2.6, f.y + 0.2, 5.2, 2.4);
        if (f.on) { shape(function () { c.moveTo(f.x - 3, f.y - 1); c.quadraticCurveTo(f.x, f.y - 15 - f.fl, f.x + 3, f.y - 1); c.closePath(); }, '#F0A04B'); shape(function () { c.moveTo(f.x - 1.5, f.y - 1); c.quadraticCurveTo(f.x, f.y - 8, f.x + 1.5, f.y - 1); c.closePath(); }, '#F9CD92'); }
      } else if (f.k === 'heart') {
        c.save(); c.translate(f.x, f.y); c.scale(f.s, f.s); c.fillStyle = '#E0577A';
        c.beginPath(); c.moveTo(0, 7); c.bezierCurveTo(-13, -2, -7, -12, 0, -5); c.bezierCurveTo(7, -12, 13, -2, 0, 7); c.fill();
        c.lineWidth = 1.9; c.lineJoin = 'round'; c.strokeStyle = '#9E2F4E'; c.stroke();
        fillEll(-3.4, -3.6, 2, 1.5, '#FBD3DA');
        c.restore();
      } else if (f.k === 'bubble') {
        c.save(); c.translate(f.x, f.y); c.scale(f.s, f.s);
        c.lineWidth = 2; c.strokeStyle = '#D8CDBB'; c.fillStyle = WHITE;
        ell(-30, 34, 4, 4); c.fill(); c.stroke();
        ell(-21, 24, 6.5, 6.5); c.fillStyle = WHITE; c.fill(); c.stroke();
        ell(0, 0, 30, 24); c.fillStyle = WHITE; c.fill(); c.stroke();
        c.lineCap = 'round'; c.beginPath(); c.moveTo(-3, 14); c.lineTo(-3, -13);
        c.strokeStyle = G3; c.lineWidth = 8; c.stroke(); c.strokeStyle = G1; c.lineWidth = 5.6; c.stroke();
        c.strokeStyle = G3; c.lineWidth = 1.5; c.beginPath(); c.moveTo(-7, 1); c.lineTo(1, 1); c.stroke();
        leaf(0, -9, -0.5, 14, 3.6, G2, G3); leaf(0, 3, 0.2, 12, 3.2, G1, G3);
        c.restore();
      }
    }
    c.globalAlpha = 1;
    var lf = (T % 11) / 11;                               // ab und zu fällt ein Blatt
    if (lf < 0.42) { var v = lf / 0.42; c.globalAlpha = v > 0.9 ? (1 - v) * 10 : 1; leaf(318 + Math.sin(v * 9) * 16 - v * 44, 16 + v * (GROUND - 22), Math.sin(v * 10) * 0.9, 13, 3.4, G2, G3); c.globalAlpha = 1; }
  }

  // ---------- Antippen ----------
  // Einmal tippen: er schaut dich an. Zweimal schnell: er lächelt, winkt, und über dem Kopf steigen Herzen auf.
  function tapped(now) {
    if (FEAST) return;
    var live = react && now < react.until;
    if (live && now - tapAt < 0.45) { if (react.kind !== 'love') { react.kind = 'love'; react.loveAt = now; } react.until = now + 3.2; }
    else if (live && react.kind === 'love') react.until = Math.max(react.until, now + 1.2);
    else react = { kind: 'look', at: now, loveAt: now, until: now + 1.7 };
    tapAt = now;
  }
  // Welcher Stil überwiegt? Danach richten sich Begrüßung, Geste und was beim Doppeltippen aufsteigt.
  function vibe() { return isRoad() ? 'road' : isFancy() ? 'fancy' : FLYER[STYLE.back] ? 'fly' : isCute() ? 'cute' : ''; }
  // Der Panda eines anderen Spielers stellt sich vor, passend zu seinem Outfit
  var IAM = { road: ['Was geht, ich bin ', '.'], fancy: ['Guten Tag, ich bin ', '.'], fly: ['Hey, ich bin ', '!'], cute: ['Hihi, ich bin ', '!'], '': ['Hallo, ich bin ', '!'] }, intro = false;
  // Rote Augen gehören zum eigenen Panda. Zeigt die Fläche den Panda eines anderen Spielers, fängt der mit klaren Augen an;
  // die eigenen roten Augen laufen im Hintergrund weiter ab und sind danach wieder da.
  var OWN_RED = { lvl: 0, until: 0 };
  function setIntro(v) {
    v = !!v; if (v === intro) return;
    if (v) { OWN_RED = { lvl: RED_LEVEL, until: RED_UNTIL }; RED_LEVEL = 0; RED_UNTIL = 0; }
    else { RED_LEVEL = OWN_RED.until > now() ? OWN_RED.lvl : 0; RED_UNTIL = OWN_RED.until; }
    intro = v; hungry = 0;
  }
  function ownRed() { return intro ? OWN_RED : { lvl: RED_LEVEL, until: RED_UNTIL }; }
  var HELLO = { road: ['Was geht, ', '?', 'Was geht?'], fancy: ['Guten Tag, ', '.', 'Guten Tag.'], fly: ['Flieg mit, ', '!', 'Flieg mit!'], cute: ['Hihi, ', '!', 'Hihi!'], '': ['Hallo, ', '!', 'Hallo!'] };
  function reactTo(p, now) {
    holding = false;
    if (!react || now >= react.until) return;
    var since = now - react.at, w = Math.min(ease(since / 0.2), ease((react.until - now) / 0.3));
    var love = react.kind === 'love', ls = now - react.loveAt, s = p.sit, i;
    var busy = Math.abs(p.rot) > 0.05 || p.tuck > 0.3 || p.flip !== 1;
    p.look = L(p.look, 0, w); p.lookY = L(p.lookY, 0, w);
    p.headDy = L(p.headDy, -1.5, w) - hump(since, 0, 0.3) * 3;
    p.headTilt = L(p.headTilt, love ? Math.sin(ls * 5) * 0.07 : 0, w);
    if (w > 0.4) {
      p.blink = false; p.chew = 0;
      var vb = vibe();
      p.eyes = love ? (vb === 'road' ? 'open' : vb === 'fancy' ? 'closed' : 'happy') : (since < 0.32 ? 'wide' : 'open');
      p.mouth = love ? (vb === 'road' ? 'flat' : vb === 'fancy' ? 'smile' : 'grin') : (since < 0.32 ? 'o' : 'smile');
      FX = FX.filter(function (f) { return f.k !== 'z'; });
    }
    if (!busy) {                                          // kurz innehalten und ruhig stehen oder sitzen
      holding = true;
      p.lean = L(p.lean, 0, w); p.hip = L(p.hip, 0, w); p.lift = L(p.lift, 0, w); p.sq = L(p.sq, 0, w);
      p.footL = L2(p.footL, [0, 0], w); p.footR = L2(p.footR, [0, 0], w);
      if (love) {
        var v2 = vibe(), wy = L(-112, -98, s) + p.drop, wx = 46 + Math.sin(ls * 12) * 7;
        if (v2 === 'road') { wx = 36; wy = L(-98, -86, s) + p.drop; p.headDy += Math.abs(Math.sin(ls * 6)) * 2.4; }          // Faust hoch und nicken
        else if (v2 === 'fancy') { wx = 24; wy = L(-116, -102, s) + p.drop; p.drop += Math.sin(Math.min(1, ls / 1.2) * Math.PI) * 5; }   // an den Hut tippen
        else if (v2 === 'fly') p.lift = L(p.lift, 10 + Math.sin(ls * 7) * 4, w);                                             // kurz abheben
        if (p.shoot) p.handL = L2(p.handL, [-wx, wy], w); else p.handR = L2(p.handR, [wx, wy], w);
      }
    }
    if (love) {
      var hy = GROUND - p.lift + SC * (B3(-100, -86, -42, s, p.tuck) + p.drop + p.headDy);
      bubble = { x: p.x, y: hy, a: Math.min(clamp01(ls / 0.25), clamp01((react.until - now) / 0.35)) };
    }
    if (love) {
      var top = GROUND - p.lift + SC * (B3(-100, -86, -42, s, p.tuck) + p.drop + p.headDy - 44), hx = [0, -22, 19, -9, 25, -26];
      for (i = 0; i < 6; i++) {
        var a = ls - i * 0.3;
        if (!(a > 0 && a < 1.3)) continue;
        var v3 = vibe(), px3 = p.x + hx[i] + Math.sin(a * 5 + i) * 4, py3 = top - a * 36 - (i % 2) * 7, al = 1 - clamp01((a - 0.85) / 0.45), sz = (0.8 + (i % 3) * 0.18) * Math.min(1, a * 6);
        if (v3 === 'road') { fx({ k: 'ember', x: px3, y: py3, r: 2.6 * sz, a: al }); if (i % 2) fx({ k: 'smoke', x: px3 + 6, y: py3 - 8, r: 4 * sz, a: al * 0.7 }); }      // Funken und Rauch
        else if (v3 === 'fancy') fx({ k: 'spark', x: px3, y: py3, r: 6.5 * sz, col: i % 2 ? '#FFFDF6' : '#F9CD92', a: al });                                       // Goldglanz
        else if (v3 === 'fly') fx({ k: 'spark', x: px3, y: top + 30 + a * 44, r: 5 * sz, col: i % 2 ? '#FFFDF6' : '#9DBBF2', a: al });                             // Funken rieseln herab
        else fx({ k: 'heart', x: px3, y: py3, s: sz, a: al });
      }
    }
  }

  // ---------- Bild ----------
  // „Hallo, Name!“ als scharfe Sprechblase mit Pixel-Ecken über dem Bild
  function drawBubble() {
    var b = bubble; bubble = null;
    if (!b || b.a <= 0.02) return;
    var k = view.width / W, px = view.width / LW, hl = HELLO[vibe()], im = IAM[vibe()], text = userName ? (intro ? im[0] + userName + im[1] : hl[0] + userName + hl[1]) : hl[2];
    vctx.save();
    vctx.globalAlpha = b.a;
    var fs = Math.round(14 * k);
    vctx.font = '800 ' + fs + 'px ui-rounded, "SF Pro Rounded", system-ui, sans-serif';
    var tw = vctx.measureText(text).width, padX = 10 * k, bw = Math.ceil((tw + padX * 2) / px) * px, bh = Math.ceil(30 * k / px) * px;
    var side = b.x < W * 0.55 ? 1 : -1, ax = b.x * k + side * 30 * k, ay = (b.y - 34) * k;
    var x0 = side > 0 ? ax : ax - bw, y0 = ay - bh;
    x0 = Math.max(4 * k, Math.min(view.width - bw - 4 * k, x0)); y0 = Math.max(2 * k, y0);
    x0 = Math.round(x0 / px) * px; y0 = Math.round(y0 / px) * px;
    function box(x, y, w, h, col) {                       // Rechteck mit abgestuften Pixel-Ecken
      vctx.fillStyle = col;
      vctx.fillRect(x + 2 * px, y, w - 4 * px, h); vctx.fillRect(x + px, y + px, w - 2 * px, h - 2 * px); vctx.fillRect(x, y + 2 * px, w, h - 4 * px);
    }
    box(x0, y0 + px, bw, bh, 'rgba(43, 35, 64, .25)');
    box(x0 - px, y0 - px, bw + 2 * px, bh + 2 * px, '#2B2340');
    box(x0, y0, bw, bh, '#FFFDF6');
    var tx = Math.max(x0 + 3 * px, Math.min(x0 + bw - 6 * px, side > 0 ? x0 + 4 * px : x0 + bw - 7 * px));
    for (var i = 0; i < 4; i++) {                         // Spitze zum Panda
      var w2 = (4 - i) * px, xx = side > 0 ? tx - i * px : tx + i * px;
      vctx.fillStyle = '#2B2340'; vctx.fillRect(xx - px, y0 + bh + i * px - px, w2 + 2 * px, px * 2);
      vctx.fillStyle = '#FFFDF6'; vctx.fillRect(xx, y0 + bh + i * px - px, w2, px);
    }
    vctx.fillStyle = '#2B2340'; vctx.textBaseline = 'middle'; vctx.textAlign = 'center';
    vctx.fillText(text, x0 + bw / 2, y0 + bh / 2 + k);
    vctx.restore();
  }
  function sproutAt(info, ft, R) {
    var sn = info.snaps;
    if (!sn) return ft < info.snap ? (R ? 1 : ease(seg(ft, 0.1, 0.8))) : 0;
    for (var i = 0; i < sn.length; i++) if (ft < sn[i].snap) return sn[i].grow == null ? 1 : ease(seg(ft, sn[i].grow, sn[i].grow + 0.7));
    return 0;
  }
  function feastFrame(now) {
    var ft = feastT, info = FEAST; AT = ft;
    FX = [];
    var p = poseAt(info, ft, ft);
    styleMoves(p);
    p.blink = (ft % 3.4) < 0.13;
    var R = !!info.right, sprout = sproutAt(info, ft, R), mx = R ? p.x : 2 * AX - p.x;
    function side(fn) { if (R) fn(); else { c.save(); c.translate(2 * AX, 0); c.scale(-1, 1); fn(); c.restore(); } }
    c.clearRect(0, 0, W, H);                              // 1. Bambus und Boden. Links wächst für die Szene ein frischer Trieb, rechts nimmt er den, der dort steht
    background(ft, R ? sprout : 1, R ? (p.tug || 0) : 0);
    side(function () {
      if (!R && sprout > 0.01) { c.save(); c.translate(STALK_X - 2, GROUND - SHOOT_H); c.scale(sprout, sprout); shootShape(0, 0, SHOOT_ANG + (p.tug || 0), 36, 6.4); c.restore(); }
      shadow(p);
    });
    grab(false, 0, 0);
    c.clearRect(0, 0, W, H);                              // 2. Panda (links gespiegelt), Gras davor, Effekte
    side(function () { drawPanda(p); });
    grass(ft);
    side(function () { drawFx(ft); });
    grab(true, Math.round(mx * PXS), -Math.round(p.lift * PXS));
    lctx.putImageData(out, 0, 0);
    vctx.imageSmoothingEnabled = false;
    vctx.clearRect(0, 0, view.width, view.height);
    vctx.drawImage(low, 0, 0, view.width, view.height);
  }
  // Je nach Outfit bewegt sich der Panda anders:
  // mit Flügeln oder Jetpack fliegt er hoch und macht einen Salto (statt der Rolle am Boden),
  // im Straßen-Outfit (Sturmhaube, Tech-/Pufferjacke, Weste, Cargohose) läuft er lässig mit langsamen, wiegenden Schritten.
  function isRoad() { return STYLE.hat === 'balaclava' || STYLE.body === 'tech' || STYLE.body === 'puffer' || STYLE.body === 'shiny' || STYLE.body === 'vest' || STYLE.legs === 'cargo'; }
  function isFancy() { return STYLE.body === 'suit' || STYLE.hat === 'tophat' || STYLE.eyes === 'mono' || STYLE.neck === 'bow'; }
  function isCute() { return STYLE.hat === 'catears' || STYLE.hat === 'bunny' || STYLE.hat === 'ribbon' || STYLE.hat === 'flower' || STYLE.fx === 'hearts' || STYLE.back === 'butterfly'; }
  function styleMoves(p) {
    FLYING = p.fly ? 1 : 0;
    if ((STYLE.back === 'backpack' || STYLE.back === 'duffel') && p.walkT == null && p.rollU == null) p.look += (1 - Math.min(1, Math.abs(p.look))) * 0.8 * Math.sin(AT * 0.5);   // dreht sich öfter zur Seite
    if (p.rollU != null && FLYER[STYLE.back]) {
      var u = p.rollU; FLYING = 1;
      p.tuck = 0; p.sit = 0; p.drop = 0; p.sq = 0;
      p.lift = Math.sin(Math.PI * u) * 86; p.rot = p.rollDir * Math.PI * 2 * ease(seg(u, 0.28, 0.74));
      p.eyes = 'happy'; p.mouth = 'grin'; p.handL = [-47, -102]; p.handR = [47, -102]; p.footL = [-3, 0]; p.footR = [3, 0];
      for (var tr = 1; tr <= 4; tr++) fx({ k: 'spark', x: p.x - p.rollDir * tr * 13, y: GROUND - p.lift * SC - 50 + tr * 9 + Math.sin(u * 20 + tr) * 4, r: 5 - tr, col: tr % 2 ? '#FFFDF6' : '#F9CD92', a: Math.sin(Math.PI * u) });
    } else if (p.waveUp != null && !p.waveSit && isFancy()) {   // schick: tiefe Verbeugung statt Winken
      var bw = p.waveUp;
      p.drop = bw * 9; p.headDy = bw * 12; p.headTilt = 0; p.eyes = bw > 0.5 ? 'closed' : 'open'; p.mouth = 'smile';
      p.handR = L2([35, -42], [6, -44], bw); p.handL = L2([-35, -42], [-40, -30], bw); p.armFrontR = bw > 0.5;
      if (bw > 0.7) fx({ k: 'spark', x: p.x + 30, y: GROUND - 150, r: (bw - 0.7) * 20 });
    } else if (p.walkT != null && !isRoad() && isCute()) {      // süß: hüpfender Gang
      p.lift = Math.abs(Math.sin(p.walkT * 7)) * 10 * p.walkAmp; p.eyes = 'happy';
      var hq = (p.walkT * 7 / Math.PI) % 1; fx({ k: 'heart', x: p.x - p.walkDir * 20, y: GROUND - 20 - hq * 22, s: 0.4, a: (1 - hq) * p.walkAmp });
    } else if (p.walkT != null && isRoad()) {
      var ph = p.walkT * 6.1, a = p.walkAmp, d = p.walkDir, sw = Math.sin(ph);
      p.footL = [d * 5 * Math.cos(ph) * a, -Math.max(0, sw) * 5 * a]; p.footR = [-d * 5 * Math.cos(ph) * a, -Math.max(0, -sw) * 5 * a];
      p.lift = Math.abs(sw) * 1.5 * a; p.hip = sw * 8 * a; p.lean = (-d * 0.08 + sw * 0.07) * a;
      p.headTilt = sw * 0.08 * a; p.headDy = Math.abs(sw) * 2.2 * a; p.look = d * 0.6;
      var rr = RED_LEVEL > 0 ? RED_LEVEL : 0;                 // nach dem Rauchen: mehr Wiegen, Kopf hängt etwas, Arme pendeln weiter
      if (rr) { p.hip *= 1 + 0.45 * rr; p.lean += -d * 0.05 * rr * a; p.headDy += 2.5 * rr * a; p.headTilt *= 1 + 0.6 * rr; }
      p.handL = [-35 + p.hip * 0.5 + d * 12 * sw * a, -40 + Math.abs(sw) * 4 * a]; p.handR = [35 + p.hip * 0.5 - d * 12 * sw * a, -40 + Math.abs(sw) * 4 * a];
    }
  }
  function frame(T, now) {
    if (FEAST) { feastFrame(now); return; }
    var tc = T % CYCLE, first = tc < PROG[0].total, info = first ? PROG[0] : PROG[1], tl = first ? tc : tc - PROG[0].total;
    AT = T;
    FX = [];
    var p = poseAt(info, T, tl);
    p.blink = (T % 3.4) < 0.13 || (T % 5.3) < 0.1;
    styleMoves(p);
    reactTo(p, now);
    var shootA = tl < info.snap ? 1 : ease(seg(tl, info.total - 3, info.total - 0.6));
    c.clearRect(0, 0, W, H);                              // 1. Bambus und Boden
    background(T, shootA, p.tug);
    shadow(p);
    grab(false, 0, 0);
    c.clearRect(0, 0, W, H);                              // 2. Panda, Gras davor und Effekte
    drawPanda(p);
    grass(T);
    drawFx(T);
    grab(true, Math.round(p.x * PXS), -Math.round(p.lift * PXS));
    lctx.putImageData(out, 0, 0);
    vctx.imageSmoothingEnabled = false;
    vctx.clearRect(0, 0, view.width, view.height);
    vctx.drawImage(low, 0, 0, view.width, view.height);
    drawBubble();
  }
  function resize() {
    if (!view) return;
    var k = Math.max(1, Math.round(cssW * dpr / LW));
    if (view.width !== LW * k || view.height !== LH * k) { view.width = LW * k; view.height = LH * k; lastIdx = -1; }
  }
  function reacting(t) { return !!react && t < react.until; }
  // 12 Bilder pro Sekunde: der Zeitgeber weckt genau zum nächsten Bild, dazwischen passiert nichts
  function render() {
    raf = 0;
    if (!running) return;
    var t = now(), idx = Math.floor(t * FPS);
    resize();
    if (idx !== lastIdx) {
      // nur weiterzählen, solange er läuft und nicht gerade auf ein Antippen reagiert: so springt er nach einer Pause nie
      var dt = lastIdx >= 0 ? Math.min(3, idx - lastIdx) / FPS : 0;
      advance(dt);
      lastIdx = idx;
      frame(reduce ? PROG[0].snap + 2.2 : animT, idx / FPS);
    }
    if (!reduce || reacting(t) || FEAST) raf = setTimeout(render, Math.max(4, ((idx + 1) / FPS - now()) * 1000 + 1));
  }
  // Nach dem Rauchen (rote Augen) läuft er noch gemächlicher: beim Gehen läuft seine Uhr langsamer, je röter die Augen, desto mehr
  function redNow() { return RED_LEVEL > 0 && now() < RED_UNTIL ? RED_LEVEL : 0; }
  function walkingNow() {
    if (FEAST) return poseAt(FEAST, feastT, feastT).walkT != null;
    var tc = animT % CYCLE, first = tc < PROG[0].total;
    return poseAt(first ? PROG[0] : PROG[1], animT, first ? tc : tc - PROG[0].total).walkT != null;
  }
  function advance(dt) {
    var real = dt, rn = redNow();
    if (rn && dt > 0 && !holding && walkingNow()) dt *= 1 - 0.45 * rn;
    if (FEAST) { feastT += dt; if (feastT >= FEAST.total) { animT = FEAST.resume; FEAST = null; hungry = 0; } }
    else if (!holding) {
      var b0 = animT % CYCLE; animT += dt;
      // Straßen-Outfit: einmal pro Runde geht er nach links und raucht einen Bambus
      if (dt > 0 && !reduce) {
        if (RED_LEVEL > 0 && now() < RED_UNTIL) {
          // Rote Augen = Heißhunger: alle paar Sekunden ein Bambus-Snack, abwechselnd links und rechts, dazwischen wird wieder geraucht
          hungry += real;
          if (hungry > 6 && calmNow()) {
            var pl = MUNCH[sceneN++ % MUNCH.length];
            if (pl[0] === 'smoke' && !isRoad()) pl = MUNCH[sceneN++ % MUNCH.length];
            startFeast(pl[0], pl[1]);
          }
        } else if (b0 < SMOKE_AT && animT % CYCLE >= SMOKE_AT && isRoad()) startFeast('smoke');
      }
    }
  }
  function wake() { if (running && !raf) raf = setTimeout(render, 0); }
  function run(on) {
    on = !!on && !!view;
    if (on && !running) { running = true; lastIdx = -1; wake(); }
    else if (!on && running) { running = false; if (raf) clearTimeout(raf); raf = 0; }
  }
  function setup() {
    if (ready) return; ready = true;
    var hi = mk(HW, HH);
    c = hi.getContext('2d', { willReadFrequently: true }); c.setTransform(HW / W, 0, 0, HW / W, 0, 0);
    low = mk(LW, LH); lctx = low.getContext('2d');
    out = lctx.createImageData(LW, LH); O32 = new Uint32Array(out.data.buffer);
  }
  function useView(cv, bare) {
    var keep = running; run(false);
    setup(); view = cv; vctx = cv.getContext('2d'); BARE = !!bare; lastIdx = -1;
    if (BARE && FEAST && !FEAST.right) FEAST = null;       // eine Szene am linken Bambus endet, wenn es hier links keinen gibt
    if (keep) run(true);
  }

  // ---------- Im Hintergrund-Thread: Befehle von der Seite ----------
  if (IN_WORKER) {
    var views = {};
    self.onmessage = function (e) {
      var d = e.data || {};
      if (d.t === 'add') views[d.id] = d.canvas;
      else if (d.t === 'show') { useView(views[d.id], d.bare); cssW = d.w || cssW; dpr = d.dpr || dpr; }
      else if (d.t === 'size') { cssW = d.w || cssW; dpr = d.dpr || dpr; lastIdx = -1; wake(); }
      else if (d.t === 'run') { want = !!d.on; run(want); }
      else if (d.t === 'dark') { DARK = !!d.on; lastIdx = -1; wake(); }
      else if (d.t === 'name') { userName = String(d.name || '').slice(0, 12); setIntro(d.intro); }
      else if (d.t === 'reduce') reduce = !!d.on;
      else if (d.t === 'tap') { tapped(now()); wake(); }
      else if (d.t === 'clock') { animT = +d.v || 0; lastIdx = -1; }
      else if (d.t === 'red') { RED_LEVEL = +d.lvl || 0; RED_UNTIL = now() + (+d.left || 0); }
      else if (d.t === 'feast') { startFeast(); wake(); }
      else if (d.t === 'style') { STYLE = parseStyle(d.v); lastIdx = -1; wake(); }
    };
    setInterval(function () { if (running) { var or = ownRed(); self.postMessage({ t: 'clock', v: animT, lvl: or.until > now() ? or.lvl : 0, left: Math.max(0, or.until - now()) }); } }, 1000);
    return;
  }

  // ---------- Auf der Seite ----------
  var worker = null, ids = new Map(), active = null, activeBare = false, lastRun = null, ro = null;
  var CLOCK_KEY = 'pandoku.mascot', lastClock = 0, styleStr = 'm|||', guestPrev = null;
  try { animT = Math.max(0, +(JSON.parse(localStorage.getItem(CLOCK_KEY) || '{}').t) || 0) % CYCLE; } catch (e) { animT = 0; }
  var redSave = { lvl: 0, until: 0 };
  try { var rs0 = JSON.parse(localStorage.getItem(CLOCK_KEY) || '{}'); if (rs0.until > Date.now() && rs0.lvl > 0) { redSave = { lvl: rs0.lvl, until: rs0.until }; RED_LEVEL = rs0.lvl; RED_UNTIL = now() + (rs0.until - Date.now()) / 1000; } } catch (e) { /* egal */ }
  function saveClock(v) {
    if (!worker) { var or = ownRed(); redSave = { lvl: or.until > now() ? or.lvl : 0, until: Date.now() + Math.max(0, or.until - now()) * 1000 }; }
    if (v === lastClock) return; lastClock = v;
    try { localStorage.setItem(CLOCK_KEY, JSON.stringify({ t: Math.round(v * 100) / 100, lvl: redSave.lvl, until: Math.round(redSave.until) })); } catch (e) { /* egal */ }
  }
  function canWorker(cv) {
    if (!SRC || window.__pauseMascot || /[?&]nomworker/.test(location.search)) return false;
    if (!cv.transferControlToOffscreen || typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return false;
    try { return !!new OffscreenCanvas(1, 1).getContext('2d'); } catch (e) { return false; }
  }
  function post(msg, transfer) { try { worker.postMessage(msg, transfer || []); } catch (e) { /* egal */ } }
  function measure(cv) { return { w: cv.clientWidth || 360, dpr: Math.min(3, window.devicePixelRatio || 1) }; }
  // läuft nur, wenn die Fläche zu sehen ist (kein anderes Fenster darüber, Seite nicht im Hintergrund)
  function shown() {
    if (!active || document.hidden || window.__pauseMascot || active.offsetParent === null) return false;
    var over = document.querySelectorAll('.modal:not([hidden])');
    for (var i = 0; i < over.length; i++) if (!over[i].contains(active)) return false;
    return true;
  }
  function tick() {
    var on = shown();
    if (worker) { if (on !== lastRun) { lastRun = on; post({ t: 'run', on: on }); } }
    else run(on);
  }
  function sizeOf(cv) {
    var m = measure(cv);
    if (worker) { if (cv === active) post({ t: 'size', w: m.w, dpr: m.dpr }); }
    else if (cv === active) { cssW = m.w; dpr = m.dpr; lastIdx = -1; wake(); }
  }
  function show(cv, bare) {
    if (!cv) return;
    if (!worker && !ids.size && canWorker(cv)) {
      try {
        worker = new Worker(SRC); post({ t: 'reduce', on: reduce }); post({ t: 'dark', on: DARK }); post({ t: 'clock', v: animT }); post({ t: 'style', v: styleStr });
        if (redSave.until > Date.now()) post({ t: 'red', lvl: redSave.lvl, left: (redSave.until - Date.now()) / 1000 });
        worker.onmessage = function (e) { if (e.data && e.data.t === 'clock') { redSave = { lvl: e.data.lvl || 0, until: Date.now() + (e.data.left || 0) * 1000 }; if (!guestPrev) { animT = e.data.v; saveClock(animT); } } };
      }
      catch (e) { worker = null; }
    }
    if (worker && !ids.has(cv)) {
      var id = 'v' + ids.size, off;
      try { off = cv.transferControlToOffscreen(); } catch (e) { off = null; }
      if (off) { ids.set(cv, id); post({ t: 'add', id: id, canvas: off }, [off]); }
    }
    if (!ids.has(cv)) ids.set(cv, null);
    if (ro) ro.observe(cv);
    active = cv; activeBare = !!bare; lastRun = null;
    var m = measure(cv);
    if (worker && ids.get(cv)) post({ t: 'show', id: ids.get(cv), bare: activeBare, w: m.w, dpr: m.dpr });
    else { cssW = m.w; dpr = m.dpr; useView(cv, activeBare); }
    tick();
  }
  var hooked = false;
  function hook() {
    if (hooked) return; hooked = true;
    if (window.ResizeObserver) ro = new ResizeObserver(function (en) { en.forEach(function (x) { sizeOf(x.target); }); });
    window.addEventListener('resize', function () { if (active) sizeOf(active); });
    document.addEventListener('visibilitychange', tick);
    setInterval(tick, 400);
    if (!worker) setInterval(function () { if (running && !guestPrev) saveClock(animT); }, 1000);
    window.addEventListener('pagehide', function () { saveClock(animT); });
  }
  window.PandokuMascot = {
    mount: function (canvas) { hook(); show(canvas, false); },
    // Den Panda auf eine andere Fläche setzen (z. B. oben auf das Willkommensfenster). bare: ohne Bambuswald und Boden.
    attach: function (canvas, bare) {
      if (!canvas || (canvas === active && !!bare === activeBare)) return;
      hook(); show(canvas, bare);
    },
    setDark: function (d) { DARK = !!d; lastIdx = -1; if (worker) post({ t: 'dark', on: DARK }); else wake(); },
    setName: function (n, who) { if (guestPrev && n && !who) { guestPrev.name = String(n).slice(0, 12); return; } userName = String(n || '').slice(0, 12); setIntro(who); if (worker) post({ t: 'name', name: userName, intro: intro }); },
    tap: function () { if (worker) post({ t: 'tap' }); else { tapped(now()); wake(); } },
    usesWorker: function () { return !!worker; },
    setStyle: function (v) { if (guestPrev && !this.__g) { guestPrev.style = v || 'm|||'; return; } styleStr = v || 'm|||'; STYLE = parseStyle(v); lastIdx = -1; if (worker) post({ t: 'style', v: v }); else wake(); },
    // Panda eines anderen Spielers zeigen (z. B. im Profil aus der Bestenliste). Danach kommt der eigene genau so zurück, wie er war.
    guest: function (canvas, style, who) {
      if (!canvas) return;
      if (!guestPrev) guestPrev = { el: active, bare: activeBare, style: styleStr, t: animT, name: userName };
      this.setStyle(style); this.setName(who || '', !!who); hook(); show(canvas, true);   // mit Namen stellt er sich beim Doppeltipp vor
    },
    unguest: function () {
      if (!guestPrev) return;
      var g = guestPrev; guestPrev = null;
      this.setStyle(g.style); this.setName(g.name);
      animT = g.t; if (worker) post({ t: 'clock', v: g.t }); else lastIdx = -1;
      if (g.el) show(g.el, g.bare);
    },
    feast: function () { if (worker) post({ t: 'feast' }); else { startFeast(); wake(); } },
    // Für Videos und Tests: Zeit setzen und Schritt für Schritt weiterlaufen lassen, ganz ohne Uhr
    _seek: function (t) { FEAST = null; animT = t; hungry = 0; },
    _step: function (dt) { run(false); resize(); advance(dt); frame(animT, 1e9); },
    _feast: function (t, kind) { FEAST = null; startFeast(kind); feastT = t; run(false); resize(); frame(0, 1e9); },
    // Nur das Gesicht als Pixelbild (für die Symbole im Spiel). Liefert PNG als data-URL und die Größe.
    _face: function (o, fs) {
      o = o || {}; fs = fs || 0.9;
      var p = basePose(0); p.breath = 0; p.look = o.look || 0; p.lookY = o.lookY || 0; p.eyes = o.eyes || 'open'; p.mouth = o.mouth || 'smile';
      p.mouthOpen = o.open || 0; p.wink = !!o.wink; p.brows = o.brows || false; p.tear = !!o.tear; p.blink = !!o.blink;
      setup(); c.setTransform(HW / W, 0, 0, HW / W, 0, 0); c.clearRect(0, 0, W, H);
      var keep = STYLE; STYLE = parseStyle(o.style != null ? o.style : 'm');
      c.save(); c.translate(W / 2, H / 2 + 2 + (o.style ? 10 : 0)); c.scale(fs, fs);
      if (STYLE.neck) drawNeck(STYLE.neck, 0, 31, 1, STYLE.c.neck);
      drawHead(p, 0, 0, 1); c.restore();
      STYLE = keep;
      grab(false, 0, 0);
      var x0 = LW, y0 = LH, x1 = -1, y1 = -1, x, y;
      for (y = 0; y < LH; y++) for (x = 0; x < LW; x++) if (O32[y * LW + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      var box = o.box || [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
      lctx.putImageData(out, 0, 0);
      var cv = mk(box[2], box[3]);
      cv.getContext('2d').drawImage(low, box[0], box[1], box[2], box[3], 0, 0, box[2], box[3]);
      return { url: cv.toDataURL('image/png'), box: box };
    },
    // Der ganze Panda im Stand als Pixelbild (Vorschau beim Anpassen)
    _body: function (style) {
      setup(); c.setTransform(HW / W, 0, 0, HW / W, 0, 0); c.clearRect(0, 0, W, H);
      var keep = STYLE, kb = BARE; STYLE = parseStyle(style); BARE = true;
      var p = basePose(0); p.breath = 0; p.x = W / 2; resolve(p); AT = 0.45;
      if (STYLE.back === 'backpack' || STYLE.back === 'duffel') p.look = 0.85;   // leicht gedreht, damit man sieht, was er trägt
      drawPanda(p); STYLE = keep; BARE = kb;
      grab(false, 0, 0); lctx.putImageData(out, 0, 0);
      var bw = 132, bh = 118, bx = Math.round(W / 2 * PXS - bw / 2), by = Math.round(GROUND * PXS) - bh + 6, cv = mk(bw, bh);
      cv.getContext('2d').drawImage(low, bx, by, bw, bh, 0, 0, bw, bh);
      return { url: cv.toDataURL('image/png') };
    },
    // für Tests (nur ohne Hintergrund-Thread): ein bestimmtes Bild zeichnen und die Schrittzeiten abfragen
    _draw: function (t, kind, since) {
      run(false); resize();
      react = kind ? { kind: kind, at: 1000 - since, loveAt: 1000 - since, until: 1000 - since + (kind === 'love' ? 3.2 : 1.7) } : null;
      frame(t, kind ? 1000 : 1e9);
    },
    _steps: function (alt) { return PROG[alt ? 1 : 0].steps.map(function (s) { return [s.at, s.d]; }); },
    _total: function () { return [PROG[0].total, PROG[1].total]; }
  };
})();
