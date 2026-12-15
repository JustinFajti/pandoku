/*
 * Pandoku – der Panda auf dem Startbildschirm.
 * Gezeichnet wird mit Formen direkt in der Auflösung des Bildschirms (gestochen scharf, auch auf Retina).
 * Der Panda hat ein kleines Skelett (Körper, Kopf, Arme, Beine) und spielt ein Programm aus Schritten ab:
 * umschauen, laufen, winken, tanzen, Anlauf nehmen, Rolle, Bambus schnappen und essen, Nickerchen …
 * Zwei Programme wechseln sich ab, damit es nicht immer gleich aussieht.
 */
(function () {
  'use strict';
  var W = 440, H = 290, GROUND = 262, SC = 1.2, BEAT = 0.5, BL = 0.22;
  var ROLL = Math.PI * 2 * 30 * SC;                 // eine volle Umdrehung der eingerollten Kugel
  var X_MID = 220, X_SIT = 330, X_RUN = X_SIT - ROLL;
  var STALK_X = 384, SHOOT_H = 75, SHOOT_ANG = -2.06;
  var INK = '#2B2340', WHITE = '#FFFFFF', SHADE = '#ECE5DA', PINK = '#F5A3B5', TONGUE = '#F27D95';
  var G1 = '#6DB35A', G2 = '#A3DC86', G3 = '#4A8F3C', GB = '#C6E3B6', GB2 = '#DDF0D2', GB3 = '#AFD29C';
  var NOTE_COLS = ['#8C6FE6', '#E07A9B', '#F0A04B', '#4FB3A9'];

  var view = null, c = null, running = false, raf = 0, t0 = 0, tapAt = -10;
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var FX = [], FXOFF = false;
  function fx(o) { if (!FXOFF) FX.push(o); }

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
    if (edge) { c.lineWidth = 1.1; c.strokeStyle = edge; c.stroke(); }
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
  function background(T, shootA, tug) {
    var i, pts;
    for (i = 0; i < BACK.length; i++) stalk(BACK[i], i + 1, T, true);
    for (i = 0; i < FRONT.length; i++) { var p2 = stalk(FRONT[i], i, T, false); if (FRONT[i][0] === STALK_X) pts = p2; }
    fillEll(W / 2, GROUND + 5, W * 0.49, 8, '#EADFCB');
    if (shootA > 0.01) {
      c.save(); c.translate(pts[2][0] - 2, GROUND - SHOOT_H); c.scale(shootA, shootA);
      shootShape(0, 0, SHOOT_ANG + (tug || 0), 36, 6.4);
      c.restore();
    }
  }
  function grass(T) {
    var xs = [14, 58, 100, 152, 204, 258, 306, 352, 400, 430];
    c.lineCap = 'round'; c.lineWidth = 2.4;
    for (var i = 0; i < xs.length; i++) {
      var x = xs[i], sw = Math.sin(T * 1.6 + i) * 1.2;
      c.strokeStyle = i % 2 ? G1 : G2;
      c.beginPath(); c.moveTo(x, GROUND + 6); c.quadraticCurveTo(x - 2, GROUND - 2, x - 5 + sw, GROUND - 6); c.stroke();
      c.beginPath(); c.moveTo(x + 2, GROUND + 6); c.quadraticCurveTo(x + 2, GROUND - 5, x + 2 + sw, GROUND - 10); c.stroke();
      c.beginPath(); c.moveTo(x + 4, GROUND + 6); c.quadraticCurveTo(x + 7, GROUND - 1, x + 9 + sw, GROUND - 5); c.stroke();
    }
  }

  // ---------- Panda ----------
  function eye(x, y, p, kind) {
    c.lineCap = 'round';
    if (kind === 'closed') { c.beginPath(); c.moveTo(x - 4.2, y); c.quadraticCurveTo(x, y + 3.4, x + 4.2, y); c.strokeStyle = WHITE; c.lineWidth = 2.1; c.stroke(); return; }
    if (kind === 'happy') { c.beginPath(); c.moveTo(x - 4.6, y + 1.6); c.quadraticCurveTo(x, y - 4.6, x + 4.6, y + 1.6); c.strokeStyle = WHITE; c.lineWidth = 2.4; c.stroke(); return; }
    if (kind === 'dizzy') { c.strokeStyle = WHITE; c.lineWidth = 1.7; c.beginPath(); c.arc(x, y, 4.4, 0.4, 5.2); c.stroke(); c.beginPath(); c.arc(x + 0.6, y, 1.8, 3.4, 8.4); c.stroke(); return; }
    var r = kind === 'wide' ? 6.3 : 5.4, pr = kind === 'wide' ? 2.7 : 3.3, lk = p.look, ly = p.lookY;
    fillEll(x, y, r, r, WHITE);
    fillEll(x + lk * 1.7, y + ly * 1.3, pr, pr, INK);
    fillEll(x + lk * 1.7 - 1.1, y + ly * 1.3 - 1.3, 1.25, 1.25, WHITE);
  }
  function drawHead(p, hx, hy, hs) {
    var lk = p.look, f = lk * 6, ch = p.chew * 1.3;
    c.save();
    c.translate(hx, hy);
    if (p.headTilt) { c.translate(0, 26); c.rotate(p.headTilt); c.translate(0, -26); }
    c.scale(hs, hs);
    fillEll(-28 - lk * 2, -25, 12.5, 12.5, INK); fillEll(28 - lk * 2, -25, 12.5, 12.5, INK);
    fillEll(-28 - lk * 1.4, -24, 5.6, 5.6, '#4A3E62'); fillEll(28 - lk * 1.4, -24, 5.6, 5.6, '#4A3E62');
    ell(0, 0, 38, 33); c.fillStyle = WHITE; c.fill();
    c.save(); c.clip(); fillEll(0, 0, 38, 33, SHADE); fillEll(-4, -5, 38, 33, WHITE); c.restore();
    ell(0, 0, 38, 33); c.lineWidth = 2.6; c.strokeStyle = INK; c.stroke();
    c.globalAlpha = 0.92; fillEll(-27 + lk * 4, 13, 6.2 + ch, 5.2 + ch * 0.7, PINK); fillEll(27 + lk * 4, 13, 6.2 + ch, 5.2 + ch * 0.7, PINK); c.globalAlpha = 1;
    fillEll(-15 + f, 0, 10.5, 13, INK, 0.38); fillEll(15 + f, 0, 10.5, 13, INK, -0.38);
    var ey = -1 + p.lookY * 1.2, kind = p.blink && p.eyes === 'open' ? 'closed' : p.eyes;
    eye(-13.5 + f * 1.08, ey, p, kind); eye(13.5 + f * 1.08, ey, p, kind);
    var mx = f * 1.2, my = 17, m = p.mouth, op = p.mouthOpen;
    fillEll(mx, 11.5, 5.2, 3.6, INK); fillEll(mx - 1.5, 10.5, 1.6, 0.9, '#6B5F80');
    c.lineCap = 'round'; c.lineJoin = 'round';
    if (m === 'grin') {
      c.beginPath(); c.moveTo(mx - 7, my); c.quadraticCurveTo(mx, my + 12, mx + 7, my); c.closePath(); c.fillStyle = INK; c.fill();
      fillEll(mx, my + 4.6, 3.2, 1.9, TONGUE);
    } else if (m === 'o') { fillEll(mx, my + 2.6, 3, 3.6, INK);
    } else if (m === 'open') { var ry = 1.4 + op * 5; fillEll(mx, my + 1.5 + ry * 0.5, 4.8, ry, INK); if (ry > 3.2) fillEll(mx, my + 2 + ry, 3, 1.6, TONGUE);
    } else if (m === 'yawn') { var yy = 2 + op * 8; fillEll(mx, my + 2 + yy * 0.5, 6.4, yy, INK); if (yy > 4) fillEll(mx, my + 2 + yy * 1.1, 4, 2.4, TONGUE);
    } else if (m === 'chew') { fillEll(mx + Math.sin(p.chew * 3) * 1.2, my + 2.4, 4, 1.5 + p.chew * 2.2, INK);
    } else if (m === 'flat') { c.beginPath(); c.moveTo(mx - 3, my + 2); c.lineTo(mx + 3, my + 2); c.strokeStyle = INK; c.lineWidth = 2; c.stroke();
    } else { c.beginPath(); c.moveTo(mx - 6, my); c.quadraticCurveTo(mx - 3, my + 4.6, mx, my + 0.4); c.quadraticCurveTo(mx + 3, my + 4.6, mx + 6, my); c.strokeStyle = INK; c.lineWidth = 2.2; c.stroke(); }
    c.restore();
  }
  function arm(side, S, Hn, shoot) {
    var dx = Hn[0] - S[0], dy = Hn[1] - S[1], d = Math.sqrt(dx * dx + dy * dy) || 0.01, MAX = 50;
    if (d > MAX) { dx *= MAX / d; dy *= MAX / d; d = MAX; Hn = [S[0] + dx, S[1] + dy]; }
    var bend = Math.sqrt(Math.max(0, 23 * 23 - d * d / 4)) * 0.8, px = -dy / d, py = dx / d;
    if (px * side < 0 || (Math.abs(px) < 0.2 && py < 0)) { px = -px; py = -py; }
    if (shoot && shoot.len > 0.6) shootShape(Hn[0], Hn[1], shoot.ang, shoot.len, 5.4);
    c.lineCap = 'round'; c.strokeStyle = INK; c.lineWidth = 17;
    c.beginPath(); c.moveTo(S[0], S[1]); c.quadraticCurveTo((S[0] + Hn[0]) / 2 + px * bend, (S[1] + Hn[1]) / 2 + py * bend, Hn[0], Hn[1]); c.stroke();
    fillEll(Hn[0], Hn[1], 9.8, 9.8, INK);
  }
  function resolve(p) {
    var s = p.sit, k = p.tuck, hx = B3(35, 31, 10, s, k), hy = B3(-42, -25, -18, s, k) + p.drop;
    if (!p.handL) p.handL = [-hx + p.hip * 0.5 + (p.swL ? p.swL[0] : 0), hy + (p.swL ? p.swL[1] : 0)];
    if (!p.handR) p.handR = [hx + p.hip * 0.5 + (p.swR ? p.swR[0] : 0), hy + (p.swR ? p.swR[1] : 0)];
    if (!p.footL) p.footL = [0, 0];
    if (!p.footR) p.footR = [0, 0];
    return p;
  }
  function drawPanda(p) {
    var s = p.sit, k = p.tuck, drop = p.drop, hip = p.hip;
    var sh = clamp01(1 - p.lift / 70);
    c.globalAlpha = 0.13; fillEll(p.x, GROUND + 4, (34 + s * 12) * SC * (0.6 + sh * 0.4), 5.5, INK); c.globalAlpha = 1;
    c.save();
    c.translate(p.x, GROUND - p.lift);
    c.scale(SC, SC);
    if (p.flip !== 1) c.scale(p.flip, 1);
    if (p.sq) c.scale(1 + p.sq * 0.1, 1 - p.sq * 0.12);
    if (p.rot) { c.translate(0, -30); c.rotate(p.rot); c.translate(0, 30); }
    if (p.lean) c.rotate(p.lean);
    var bcy = B3(-50, -36, -30, s, k) + drop, brx = B3(29, 35, 30, s, k), bry = B3(31, 33, 30, s, k) * (1 + p.breath * 0.012);
    var shx = B3(23, 27, 22, s, k), shy = B3(-72, -60, -44, s, k) + drop;
    var hpx = B3(13, 18, 12, s, k), hpy = B3(-28, -16, -14, s, k) + drop * 0.6;
    var ftx = B3(15, 33, 15, s, k), fty = B3(-6, -11, -7, s, k), frx = B3(13, 14, 12, s, k), fry = B3(8, 13, 9, s, k);
    var hdy = B3(-100, -86, -42, s, k) + drop + p.headDy - p.breath * 0.4, hdx = hip * 0.35, hs = L(1, 0.85, k), padA = s * (1 - k);
    function legs() {
      for (var sd = -1; sd <= 1; sd += 2) {
        var f = sd < 0 ? p.footL : p.footR, fx2 = sd * ftx + f[0], fy2 = fty + f[1];
        c.strokeStyle = INK; c.lineWidth = 19; c.lineCap = 'round';
        c.beginPath(); c.moveTo(hip * 0.7 + sd * hpx, hpy); c.lineTo(fx2, fy2); c.stroke();
        fillEll(fx2 + sd * L(2, 0, s), fy2 + L(1, 0, s), frx, fry, INK);
        if (padA > 0.05) {
          c.globalAlpha = padA;
          fillEll(fx2, fy2 + 2.6, 6, 4.6, PINK); fillEll(fx2 - 5.6, fy2 - 4.4, 2.2, 2.2, PINK); fillEll(fx2, fy2 - 6.6, 2.3, 2.3, PINK); fillEll(fx2 + 5.6, fy2 - 4.4, 2.2, 2.2, PINK);
          c.globalAlpha = 1;
        }
      }
    }
    if (s < 0.5) legs();
    ell(hip, bcy, brx, bry); c.fillStyle = WHITE; c.fill();
    c.save(); c.clip();
    fillEll(hip, bcy, brx, bry, SHADE); fillEll(hip - 5, bcy - 6, brx, bry, WHITE);
    fillEll(hip * 0.6, shy + 3, brx + 6, 15, INK);
    c.restore();
    ell(hip, bcy, brx, bry); c.lineWidth = 2.6; c.strokeStyle = INK; c.stroke();
    if (s >= 0.5) legs();
    var SL = [hip * 0.6 - shx, shy], SR = [hip * 0.6 + shx, shy];
    if (!p.armFrontL) arm(-1, SL, p.handL, null);
    if (!p.armFrontR) arm(1, SR, p.handR, p.shoot);
    drawHead(p, hdx, hdy, hs);
    if (p.armFrontL) arm(-1, SL, p.handL, null);
    if (p.armFrontR) arm(1, SR, p.handR, p.shoot);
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
        p.lift = Math.sin(Math.PI * f) * 30; p.sq = f > 0.9 ? 0.8 : -Math.sin(Math.PI * f) * 0.5;
        p.flip = Math.abs(fl) < 0.16 ? (fl < 0 ? -0.16 : 0.16) : fl;
        p.handL = [-46, -122]; p.handR = [46, -122];
        return;
      }
      MOVES[order[mv]](p, bt - mv * 4);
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
      p.x = x0 + dir * ROLL * e; p.rot = dir * Math.PI * 2 * e; p.tuck = 1;
      p.lift = rollLift(p.rot); p.eyes = 'closed'; p.mouth = 'grin';
      for (var i = 0; i < 3; i++) fx({ k: 'line', x: p.x - dir * (44 + i * 12) - (dir > 0 ? 16 + i * 4 : 0), y: GROUND - 18 - i * 16, len: 16 + i * 4, a: Math.sin(Math.PI * u) * 0.5 });
    };
  }
  function land(x) {
    return function (p, u, t) {
      p.x = x; p.sit = 1; p.tuck = 1 - ease(seg(u, 0, 0.3)); p.sq = Math.sin(Math.PI * seg(u, 0.05, 0.5)) * 0.9;
      p.headTilt = Math.sin(t * 13) * 0.1 * (1 - u); p.eyes = u < 0.55 ? 'dizzy' : 'open'; p.mouth = u < 0.55 ? 'o' : 'smile';
      if (u < 0.7) for (var i = 0; i < 4; i++) fx({ k: 'dust', x: x + (i - 1.5) * 28, y: GROUND + 2 - u * 8, r: 4 + u * 9, a: (1 - u / 0.7) * 0.6 });
    };
  }
  function stand(x) { return function (p, u) { p.x = x; p.sit = 1 - ease(u); p.sq = Math.sin(Math.PI * u) * 0.3; }; }
  function stretch(x) {
    return function (p, u) {
      var up = Math.sin(Math.PI * u);
      p.x = x; p.handL = [L(-35, -44, up), L(-42, -124, up)]; p.handR = [L(35, 44, up), L(-42, -124, up)];
      p.lift = up * 3; p.eyes = up > 0.3 ? 'happy' : 'open'; p.mouth = up > 0.3 ? 'grin' : 'smile'; p.headTilt = -up * 0.05;
    };
  }
  function wave(x, sit) {
    return function (p, u, t) {
      var up = Math.min(1, u * 6, (1 - u) * 6), base = sit ? [31, -25] : [35, -42];
      p.x = x; p.sit = sit; p.eyes = 'happy'; p.mouth = 'grin'; p.headTilt = 0.05 * up;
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

  function program(alt) {
    var st = [], sum = 0, info = {};
    function add(d, fn) { st.push({ d: d, fn: fn, at: sum }); sum += d; }
    var side = alt ? -1 : 1, peek = alt ? 148 : 290;
    add(2.4, function (p, u, t) { p.x = X_MID; p.look = (hump(t, 1.2, 2.2) - hump(t, 0.3, 1.1)) * 0.9; });
    add(1.8, walk(X_MID, peek));
    add(1.4, function (p, u) { var e = hump(u, 0, 1); p.x = peek; p.look = side * 0.7; p.lookY = -e; p.headTilt = -side * 0.05 * e; p.mouth = 'o'; });
    add(1.8, walk(peek, X_MID));
    add(1.9, wave(X_MID, 0));
    add(0.45, function (p, u) { p.x = X_MID; p.eyes = 'wide'; p.mouth = 'o'; p.lift = Math.sin(Math.PI * u) * 9; });
    add(18 * BEAT, dance(X_MID, alt ? [2, 0, 3, 1] : [0, 1, 2, 3]));
    add(1.1, function (p, u, t) { p.x = X_MID; p.eyes = 'happy'; p.mouth = 'grin'; p.handL = [-40, -118]; p.handR = [40, -118]; p.lift = Math.abs(Math.sin(t * 9)) * 5; });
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
    add(1.6, function (p, u, t) { p.x = X_SIT; p.sit = 1; p.eyes = 'happy'; p.mouth = 'grin'; p.handL = [-4 + Math.cos(t * 7) * 8, -34 + Math.sin(t * 7) * 5]; p.headTilt = Math.sin(t * 3) * 0.05; });
    if (!alt) {
      add(1.3, function (p, u) { var o = Math.sin(Math.PI * u); p.x = X_SIT; p.sit = 1; p.mouth = 'yawn'; p.mouthOpen = o; p.eyes = 'closed'; p.headTilt = -0.08 * o; p.headDy = -2 * o; });
      add(5.0, function (p, u, t) {
        var br = Math.sin(t * 1.7);
        p.x = X_SIT; p.sit = 1; p.eyes = 'closed'; p.mouth = 'flat'; p.headDy = 4 + br * 1.6; p.headTilt = 0.12 + br * 0.02; p.breath = br * 2.5;
        for (var i = 0; i < 3; i++) { var ph = (t * 0.42 + i / 3) % 1; fx({ k: 'z', x: X_SIT + 44 + ph * 28, y: GROUND - 150 - ph * 56, size: 10 + ph * 13, a: Math.sin(Math.PI * ph) * Math.min(1, u * 8, (1 - u) * 8) }); }
      });
      add(0.6, function (p, u) { p.x = X_SIT; p.sit = 1; p.eyes = 'wide'; p.mouth = 'o'; p.lift = Math.sin(Math.PI * u) * 5; });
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
        c.fillStyle = '#8C6FE6'; c.font = '800 ' + f.size.toFixed(1) + 'px ui-rounded, system-ui, sans-serif'; c.fillText('z', f.x, f.y);
      } else if (f.k === 'crumb') { fillEll(f.x, f.y, 2, 1.6, G1);
      } else if (f.k === 'dust') { fillEll(f.x, f.y, f.r, f.r * 0.7, '#D9CDB8');
      } else if (f.k === 'line') { c.strokeStyle = '#CFC3AE'; c.lineWidth = 2.4; c.lineCap = 'round'; c.beginPath(); c.moveTo(f.x, f.y); c.lineTo(f.x + f.len, f.y); c.stroke();
      } else if (f.k === 'leaf') { leaf(f.x, f.y, f.r, 12, 3.2, G2, G3);
      } else if (f.k === 'heart') {
        c.save(); c.translate(f.x, f.y); c.scale(f.s, f.s); c.fillStyle = '#E0577A';
        c.beginPath(); c.moveTo(0, 6); c.bezierCurveTo(-11, -2, -6, -10, 0, -4); c.bezierCurveTo(6, -10, 11, -2, 0, 6); c.fill();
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

  // ---------- Bild ----------
  function frame(T, now) {
    var tc = T % CYCLE, first = tc < PROG[0].total, info = first ? PROG[0] : PROG[1], tl = first ? tc : tc - PROG[0].total;
    FX = [];
    var p = poseAt(info, T, tl);
    p.blink = (T % 3.4) < 0.13 || (T % 5.3) < 0.1;
    var since = now - tapAt;
    if (since >= 0 && since < 0.7) { p.lift += Math.sin(since / 0.7 * Math.PI) * 12; if (p.eyes === 'open') { p.eyes = 'happy'; p.mouth = 'grin'; } }
    if (since >= 0 && since < 1.3) for (var i = 0; i < 3; i++) { var a = since - i * 0.12; if (a > 0) fx({ k: 'heart', x: p.x + (i - 1) * 26, y: GROUND - 150 * (p.sit ? 0.86 : 1) - a * 46 - (i % 2) * 8, s: 0.7 + Math.min(1, a * 5) * 0.5, a: 1 - clamp01((a - 0.6) / 0.5) }); }
    var shootA = tl < info.snap ? 1 : ease(seg(tl, info.total - 3, info.total - 0.6));
    c.clearRect(0, 0, W, H);
    background(T, shootA, p.tug);
    drawPanda(p);
    grass(T);
    drawFx(T);
  }
  function resize() {
    if (!view) return;
    var cssW = view.clientWidth || 360, dpr = Math.min(3, window.devicePixelRatio || 1);
    var w = Math.round(cssW * dpr), h = Math.round(cssW * H / W * dpr);
    if (view.width !== w || view.height !== h) { view.width = w; view.height = h; }
    c.setTransform(view.width / W, 0, 0, view.width / W, 0, 0);
  }
  function render(ts) {
    raf = 0;
    if (!running) return;
    var now = ts / 1000;
    if (!t0) t0 = now;
    resize();
    frame(reduce ? PROG[0].snap + 2.2 : now - t0, now);
    if (!reduce) raf = requestAnimationFrame(render);
  }
  function visible() { return view && !document.hidden && view.offsetParent !== null; }
  function tick() {
    if (window.__pauseMascot) return;
    var should = visible();
    if (should && !running) { running = true; raf = requestAnimationFrame(render); }
    else if (!should && running) { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; }
  }
  window.PandokuMascot = {
    mount: function (canvas) {
      view = canvas; c = canvas.getContext('2d');
      window.addEventListener('resize', function () { if (running && reduce) render(performance.now()); });
      document.addEventListener('visibilitychange', tick);
      setInterval(tick, 500);
      tick();
    },
    tap: function () { tapAt = performance.now() / 1000; if (reduce && running) render(performance.now()); },
    // für Tests: ein bestimmtes Bild zeichnen und die Schrittzeiten abfragen
    _draw: function (t) { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; resize(); frame(t, 1e9); },
    _steps: function (alt) { return PROG[alt ? 1 : 0].steps.map(function (s) { return [s.at, s.d]; }); },
    _total: function () { return [PROG[0].total, PROG[1].total]; }
  };
})();
