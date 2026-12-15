/*
 * Pandoku – Pixel-Panda für den Startbildschirm.
 * Jedes Bild wird in kleiner Auflösung mit Formen gezeichnet, auf eine feste Farbpalette
 * gerastert und dann pixelgenau vergrößert. So bleibt der Pixel-Look, die Bewegung aber flüssig.
 * Ablauf (18 s): umschauen, Rolle zum Bambus, hinsetzen, Trieb schnappen, essen, Rolle zurück, winken.
 */
(function () {
  'use strict';
  var W = 128, H = 84, GROUND = 76, LOOP = 18;
  var C = {
    ink: '#2A2536', cream: '#FFF8EC', shade: '#E9DFCF', pink: '#F2A2B2', green: '#6BB24F',
    dkgreen: '#3E7A2F', ltgreen: '#9AD77A', shadow: '#E3D7C4', white: '#FFFFFF', tan: '#CDB28E', heart: '#E0577A'
  };
  var NEUTRAL = ['ink', 'cream', 'shade', 'shadow', 'white'];
  var NEUTRAL_IDX = Object.keys(C).map(function (k, i) { return NEUTRAL.indexOf(k) >= 0 ? i : -1; }).filter(function (i) { return i >= 0; });
  var PAL = Object.keys(C).map(function (k) {
    var h = C[k];
    return [parseInt(h.substr(1, 2), 16), parseInt(h.substr(3, 2), 16), parseInt(h.substr(5, 2), 16)];
  });

  var low = document.createElement('canvas');
  low.width = W; low.height = H;
  var g = low.getContext('2d', { willReadFrequently: true });
  var view = null, vctx = null, running = false, start = 0, tapAt = -10, raf = 0;
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- kleine Helfer ----------
  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  function ease(x) { x = clamp01(x); return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; }
  function seg(t, a, b) { return clamp01((t - a) / (b - a)); }
  function lerp(a, b, s) { return a + (b - a) * s; }
  function ell(x, y, rx, ry, rot, col) { g.fillStyle = col; g.beginPath(); g.ellipse(x, y, Math.max(rx, 0.1), Math.max(ry, 0.1), rot || 0, 0, Math.PI * 2); g.fill(); }
  function line(x1, y1, x2, y2, w, col) { g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); }
  function px(x, y, col, w, h) { g.fillStyle = col; g.fillRect(Math.round(x), Math.round(y), w || 1, h || 1); }

  // ---------- Hintergrund: Bambus und Boden ----------
  function leaf(x, y, dir, len, col) {
    g.save(); g.translate(x, y); g.rotate(dir);
    ell(len / 2, 0, len / 2, 1.6, 0, col);
    g.restore();
  }
  function stalk(x, top, w, sway) {
    var k = Math.sin(sway) * 0.6;
    g.fillStyle = C.green; g.fillRect(Math.round(x + k), top, w, GROUND - top);
    g.fillStyle = C.ltgreen; g.fillRect(Math.round(x + k), top, 1, GROUND - top);
    g.fillStyle = C.dkgreen;
    for (var y = top + 6; y < GROUND - 2; y += 10) g.fillRect(Math.round(x + k), y, w, 1);
    g.fillRect(Math.round(x + k), top, w, 1);
  }
  function background(t) {
    // Boden
    g.fillStyle = C.tan; g.fillRect(0, GROUND, W, 1);
    for (var i = 4; i < W; i += 11) { px(i, GROUND - 1, C.green); px(i + 2, GROUND - 2, C.ltgreen); px(i + 1, GROUND - 1, C.green); }
    // linke Gruppe
    var s = t * 1.3;
    stalk(6, 18, 4, s); stalk(15, 30, 3, s + 1); stalk(23, 44, 3, s + 2);
    leaf(10, 24, -0.6 + Math.sin(s) * 0.08, 9, C.ltgreen); leaf(9, 26, -2.5, 8, C.green);
    leaf(18, 36, -0.4 + Math.sin(s + 1) * 0.1, 8, C.green); leaf(17, 40, -2.7, 7, C.ltgreen);
    leaf(26, 50, -0.5, 7, C.ltgreen); leaf(9, 50, -2.6 + Math.sin(s) * 0.08, 9, C.ltgreen);
    // rechte Gruppe (an diesem Halm wächst der Trieb, den der Panda holt)
    stalk(106, 22, 4, s + 0.5); stalk(116, 12, 4, s + 1.5); stalk(98, 46, 3, s + 2.5);
    leaf(118, 18, -2.6 + Math.sin(s + 1.5) * 0.08, 9, C.ltgreen); leaf(120, 22, -0.5, 8, C.green);
    leaf(108, 30, -2.4, 8, C.ltgreen); leaf(110, 34, -0.3 + Math.sin(s) * 0.1, 7, C.green);
    leaf(101, 52, -2.7, 7, C.ltgreen); leaf(120, 46, -0.6, 8, C.ltgreen);
  }
  // Der Trieb am rechten Halm (bis der Panda ihn schnappt)
  function shootOnStalk(alpha) {
    if (alpha <= 0) return;
    g.globalAlpha = alpha;
    line(106, 48, 99, 38, 2.4, C.green); px(102, 43, C.dkgreen);
    leaf(99, 38, -2.2, 6, C.ltgreen);
    g.globalAlpha = 1;
  }

  // ---------- Panda ----------
  function drawShoot(hx, hy, ang, len) {
    if (len <= 0.5) return;
    var ex = hx + Math.cos(ang) * len, ey = hy + Math.sin(ang) * len;
    line(hx, hy, ex, ey, 2.6, C.green);
    for (var k = 5; k < len; k += 5) px(hx + Math.cos(ang) * k, hy + Math.sin(ang) * k, C.dkgreen);
    if (len > 6) leaf(ex, ey, ang - 0.7, 6, C.ltgreen);
  }
  function drawPanda(p) {
    var s = p.sit, x = p.x, y = GROUND - (p.lift || 0);
    g.save();
    // Stauchen beim Ab- und Aufrollen
    g.translate(x, GROUND); g.scale(1 + p.sq * 0.12, 1 - p.sq * 0.14); g.translate(-x, -GROUND);

    ell(x, GROUND + 1, lerp(12, 18, s) + p.sq * 3, 2, 0, C.shadow);

    var bodyY = y - lerp(22, 17, s), bodyRx = lerp(12.5, 15.5, s), bodyRy = lerp(14, 16.5, s);
    var shY = y - lerp(31, 26.5, s);
    var legs = function () {
      if (s < 0.5) {
        ell(x - 6.5, y - 6, 4.6, 7.2, 0, C.ink); ell(x + 6.5, y - 6, 4.6, 7.2, 0, C.ink);
      } else {
        ell(x - 10.5, y - 5, 7, 5.6, -0.25, C.ink); ell(x + 10.5, y - 5, 7, 5.6, 0.25, C.ink);
        ell(x - 12.5, y - 4.8, 2.8, 2.4, 0, C.shade); ell(x + 12.5, y - 4.8, 2.8, 2.4, 0, C.shade);
        px(x - 13, y - 5, C.pink, 2, 1); px(x + 12, y - 5, C.pink, 2, 1);
      }
    };
    if (s < 0.5) legs();
    // Körper mit leichtem Schatten am Bauch
    ell(x, bodyY, bodyRx, bodyRy, 0, C.cream);
    ell(x + bodyRx * 0.3, bodyY + bodyRy * 0.35, bodyRx * 0.55, bodyRy * 0.45, 0, C.shade);
    if (s >= 0.5) legs();
    // Schulterband
    ell(x, shY, lerp(13.5, 14, s), lerp(5, 4.6, s), 0, C.ink);
    // linker Arm
    var lsx = x - lerp(10.5, 11, s), lsy = shY + 1;
    var lhx = x - lerp(12.5, 4, s), lhy = y - lerp(16, 15, s);
    if (p.hugL) { lhx = x - 3; lhy = y - lerp(18, 17, s); }
    line(lsx, lsy, lhx, lhy, 6.6, C.ink);

    // Kopf
    var look = p.look || 0, hx = x + look * 1.6, hy = y - lerp(42, 37, s) - (p.bob || 0);
    ell(hx - 10, hy - 9, 4.7, 4.7, 0, C.ink); ell(hx + 10, hy - 9, 4.7, 4.7, 0, C.ink);
    ell(hx, hy, 13, 11.5, 0, C.cream);
    ell(hx + 4, hy + 4, 7, 4.5, 0, C.shade);
    ell(hx, hy + 4.4, 5.5, 3.8, 0, C.cream);
    ell(hx - 5 + look * 1.2, hy + 0.3, 3.4, 4.3, 0.45, C.ink); ell(hx + 5 + look * 1.2, hy + 0.3, 3.4, 4.3, -0.45, C.ink);
    if (p.happy > 0.5) {
      // fröhliche Augen ^ ^
      px(hx - 6 + look, hy - 0.5, C.cream); px(hx - 5 + look, hy - 1.5, C.cream); px(hx - 4 + look, hy - 0.5, C.cream);
      px(hx + 4 + look, hy - 0.5, C.cream); px(hx + 5 + look, hy - 1.5, C.cream); px(hx + 6 + look, hy - 0.5, C.cream);
    } else if (!p.blink) {
      px(hx - 5.5 + look * 1.6, hy - 1.5, C.white, 2, 2); px(hx + 4 + look * 1.6, hy - 1.5, C.white, 2, 2);
    } else {
      px(hx - 6 + look, hy, C.shade, 3, 1); px(hx + 4 + look, hy, C.shade, 3, 1);
    }
    ell(hx + look * 1.8, hy + 3.6, 1.9, 1.3, 0, C.ink);
    if (p.chew > 0.05) ell(hx + look * 1.8, hy + 6.4, 1.7, 0.5 + p.chew * 1.5, 0, C.ink);
    else { px(hx - 2 + look * 1.8, hy + 5.6, C.ink); px(hx - 1 + look * 1.8, hy + 6.4, C.ink, 2, 1); px(hx + 1 + look * 1.8, hy + 5.6, C.ink); }
    ell(hx - 9, hy + 4, 1.9, 1.6, 0, C.pink); ell(hx + 9, hy + 4, 1.9, 1.6, 0, C.pink);

    // rechter Arm (greift, hält den Trieb, winkt)
    var rsx = x + lerp(10.5, 11, s), rsy = shY + 1;
    var rhx = p.hand ? p.hand[0] : x + lerp(12.5, 4, s), rhy = p.hand ? p.hand[1] : y - lerp(16, 15, s);
    if (p.shoot > 0) drawShoot(rhx, rhy, p.shootAng, p.shoot);
    line(rsx, rsy, rhx, rhy, 6.6, C.ink);
    g.restore();
    return { mx: hx + look * 1.8, my: hy + 6.4 };
  }
  // Zusammengerollt als Kugel
  function drawBall(x, rot, lift) {
    var cy = GROUND - 13 - (lift || 0);
    ell(x, GROUND + 1, 12, 2, 0, C.shadow);
    g.save(); g.translate(x, cy); g.rotate(rot);
    ell(-8, -10, 4.4, 4.4, 0, C.ink); ell(8, -10, 4.4, 4.4, 0, C.ink);
    ell(0, 0, 13, 13, 0, C.cream);
    ell(3, 4, 8, 6, 0, C.shade);
    ell(0, 6, 12, 3.6, 0, C.ink);
    ell(-6.5, 9, 4.4, 3.4, 0, C.ink); ell(6.5, 9, 4.4, 3.4, 0, C.ink);
    ell(-4.6, -3.6, 2.5, 3.1, 0.45, C.ink); ell(4.6, -3.6, 2.5, 3.1, -0.45, C.ink);
    g.fillStyle = C.white; g.fillRect(-5, -5, 1, 1); g.fillRect(4, -5, 1, 1);
    g.fillStyle = C.ink; g.fillRect(-1, 0, 2, 1);
    ell(-8, 0, 1.6, 1.3, 0, C.pink); ell(8, 0, 1.6, 1.3, 0, C.pink);
    g.restore();
  }

  // ---------- Ablauf ----------
  function blinkAt(t) { return (t % 3.1) < 0.14; }
  function frame(t, now) {
    var p = { x: 60, sit: 0, look: 0, blink: blinkAt(t), hand: null, shoot: 0, shootAng: -2.2, chew: 0, happy: 0, sq: 0, bob: 0, lift: 0 };
    var ball = null, crumbs = [], stalkShoot = 1, mouth;
    if (t < 2.5) {
      p.look = -ease(seg(t, 0.5, 0.9)) + ease(seg(t, 1.2, 1.4)) * 2 - ease(seg(t, 2.0, 2.3));
    } else if (t < 2.9) {
      p.sq = ease(seg(t, 2.5, 2.9));
    } else if (t < 4.3) {
      var u = ease(seg(t, 2.9, 4.3));
      ball = { x: lerp(60, 86, u), rot: u * Math.PI * 2, lift: Math.sin(u * Math.PI) * 3 };
    } else if (t < 4.8) {
      p.x = 86; p.sit = 1; p.sq = 1 - ease(seg(t, 4.3, 4.8)); p.look = 0.6;
    } else if (t < 5.8) {
      // nach dem Trieb greifen und ihn zum Mund führen
      p.x = 86; p.sit = 1; p.look = 1;
      var reach = ease(seg(t, 4.8, 5.25)), back = ease(seg(t, 5.3, 5.8));
      var hx = lerp(lerp(98, 102, reach), 92, back), hy = lerp(lerp(64, 42, reach), 47, back);
      p.hand = [hx, hy];
      if (t >= 5.25) { stalkShoot = 0; p.shoot = 19; p.shootAng = lerp(-2.2, -1.05, back); }
    } else if (t < 11) {
      // essen: vier Bisse, der Trieb wird kürzer
      p.x = 86; p.sit = 1; p.look = 0.4; stalkShoot = 0;
      var e = (t - 5.8) / 1.3, bite = Math.floor(e), ph = e - bite;
      var toMouth = Math.sin(Math.min(ph / 0.55, 1) * Math.PI);
      p.hand = [lerp(94, 91, toMouth), lerp(50, 46, toMouth)];
      p.shoot = Math.max(0, 19 - bite * 4.4 - (ph > 0.3 ? 4.4 * ease((ph - 0.3) / 0.25) : 0));
      p.shootAng = -1.05 - toMouth * 0.35;
      p.chew = ph > 0.3 ? Math.abs(Math.sin((ph - 0.3) * Math.PI * 6)) : 0;
      p.bob = p.chew * 0.6;
      p.hugL = true;
      for (var k = 0; k <= bite; k++) {
        var age = t - (5.8 + k * 1.3 + 0.4);
        if (age > 0 && age < 1) for (var c = 0; c < 3; c++) crumbs.push([86 + 1 + c * 2.2 - 2 + Math.sin(k + c) * 2, 46 + age * age * 28 + c, c % 2 ? C.ltgreen : C.green]);
      }
    } else if (t < 11.6) {
      p.x = 86; p.sit = 1; p.happy = 1; stalkShoot = 0; p.bob = Math.abs(Math.sin((t - 11) * 10)) * 1.2;
    } else if (t < 12.0) {
      p.x = 86; p.sit = 1 - ease(seg(t, 11.6, 12)); stalkShoot = 0; p.look = -0.5;
    } else if (t < 12.4) {
      p.x = 86; p.sq = ease(seg(t, 12, 12.4)); stalkShoot = 0;
    } else if (t < 13.8) {
      var v = ease(seg(t, 12.4, 13.8));
      ball = { x: lerp(86, 60, v), rot: -v * Math.PI * 2, lift: Math.sin(v * Math.PI) * 3 }; stalkShoot = 0;
    } else if (t < 14.3) {
      p.sq = 1 - ease(seg(t, 13.8, 14.3)); stalkShoot = ease(seg(t, 13.8, 15));
    } else if (t < 15.6) {
      // winken
      var w = seg(t, 14.3, 15.6), up = ease(seg(t, 14.3, 14.55)) * (1 - ease(seg(t, 15.3, 15.6)));
      p.happy = 1; stalkShoot = ease(seg(t, 13.8, 15));
      p.hand = [lerp(72.5, 76 + Math.sin(w * Math.PI * 6) * 2.5, up), lerp(60, 30, up)];
    } else {
      p.look = Math.sin((t - 15.6) * 1.4) * 0.6;
    }
    // Antippen: kleiner Hüpfer und Herzchen
    var since = now - tapAt;
    if (since < 0.6) p.lift = (p.lift || 0) + Math.sin(since / 0.6 * Math.PI) * 6;

    g.clearRect(0, 0, W, H);
    background(t);
    shootOnStalk(stalkShoot);
    if (ball) drawBall(ball.x, ball.rot, ball.lift);
    else mouth = drawPanda(p);
    crumbs.forEach(function (c) { px(c[0], c[1], c[2]); });
    if (since < 1.2) {
      var hxp = (ball ? ball.x : p.x), hy0 = GROUND - 56 - since * 18;
      heart(hxp - 9, hy0, since); heart(hxp + 7, hy0 + 5, since - 0.15);
    }
    void mouth;
  }
  function heart(x, y, a) {
    if (a < 0 || a > 1.1) return;
    g.globalAlpha = 1 - clamp01((a - 0.6) / 0.5);
    var hp = [[1, 0], [2, 0], [4, 0], [5, 0], [0, 1], [1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1], [0, 2], [1, 2], [2, 2], [3, 2], [4, 2], [5, 2], [6, 2], [1, 3], [2, 3], [3, 3], [4, 3], [5, 3], [2, 4], [3, 4], [4, 4], [3, 5]];
    hp.forEach(function (q) { px(x + q[0], y + q[1], C.heart); });
    g.globalAlpha = 1;
  }

  // Auf die Palette rastern: harte Kanten, feste Farben
  function snap() {
    var img = g.getImageData(0, 0, W, H), d = img.data;
    for (var i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 120) { d[i + 3] = 0; continue; }
      var r = d[i], gg = d[i + 1], b = d[i + 2], best = 0, bd = 1e9;
      var grey = Math.max(r, gg, b) - Math.min(r, gg, b) < 34;
      var list = grey ? NEUTRAL_IDX : null;
      for (var j = 0, n = list ? list.length : PAL.length; j < n; j++) {
        var k = list ? list[j] : j;
        var dr = r - PAL[k][0], dg = gg - PAL[k][1], db = b - PAL[k][2], dd = dr * dr * 2 + dg * dg * 4 + db * db * 3;
        if (dd < bd) { bd = dd; best = k; }
      }
      d[i] = PAL[best][0]; d[i + 1] = PAL[best][1]; d[i + 2] = PAL[best][2]; d[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }
  function present() {
    vctx.imageSmoothingEnabled = false;
    vctx.clearRect(0, 0, view.width, view.height);
    vctx.drawImage(low, 0, 0, view.width, view.height);
  }
  function resize() {
    if (!view) return;
    var cssW = view.clientWidth || 300, dpr = window.devicePixelRatio || 1;
    var k = Math.max(1, Math.round(cssW * dpr / W));
    view.width = W * k; view.height = H * k;
  }
  function render(ts) {
    raf = 0;
    if (!running) return;
    var now = ts / 1000;
    if (!start) start = now;
    var t = reduce ? 7 : (now - start) % LOOP;
    frame(t, now); snap(); present();
    if (!reduce) raf = requestAnimationFrame(render);
  }
  function visible() { return view && !document.hidden && view.offsetParent !== null; }
  function tick() {
    var should = visible();
    if (should && !running) { running = true; resize(); raf = requestAnimationFrame(render); }
    else if (!should && running) { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; }
  }
  window.PandokuMascot = {
    mount: function (canvas) {
      view = canvas; vctx = canvas.getContext('2d');
      window.addEventListener('resize', function () { resize(); if (reduce) render(performance.now()); });
      document.addEventListener('visibilitychange', tick);
      setInterval(function () { if (!window.__pauseMascot) tick(); }, 500);
      tick();
    },
    tap: function () { tapAt = performance.now() / 1000; if (reduce && running) render(performance.now()); },
    // für Tests: ein bestimmtes Bild zeichnen
    _draw: function (t) { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; frame(t, 1e9); snap(); present(); }
  };
})();
