/* Pandoku – Musik. Alles wird im Browser erzeugt: keine Datei, nichts aus dem Netz, nichts Fremdes.
   Fünf Genres mit eigenen Liedern. Ein Lied ist ein kleiner Datensatz (Tempo, Tonart, Akkorde, Muster),
   aus dem der Schrittzähler unten Schlagzeug, Bass, Akkorde und Melodie baut. */
(function (root) {
  'use strict';
  var GENRES = [
    { id: 'calm', name: 'Friedlich' }, { id: 'chill', name: 'Chill' }, { id: 'house', name: 'House' },
    { id: 'techno', name: 'Techno' }, { id: 'hard', name: 'Hardtech' }, { id: 'gabber', name: 'Gabber' }, { id: 'tense', name: 'Spannung' }
  ];
  var SC = { min: [0, 2, 3, 5, 7, 8, 10], maj: [0, 2, 4, 5, 7, 9, 11], dor: [0, 2, 3, 5, 7, 9, 10], phr: [0, 1, 3, 5, 7, 8, 10], pen: [0, 2, 4, 7, 9] };
  // Jedes Genre hat 20 Lieder. Ein Lied bekommt aus diesen Vorräten Tempo, Tonart, Akkordfolge, Spielart und Rhythmen –
  // so verteilt, dass keine Kombination zweimal vorkommt. Die Melodie (ein kurzes Motiv, das wiederkehrt) entsteht aus dem Namen.
  var NAMES = {
    calm: ['Morgentau', 'Bambushain', 'Stiller Teich', 'Glühwürmchen', 'Nebel im Tal', 'Mondwiese', 'Spieluhr', 'Lichtung', 'Federleicht', 'Tautropfen', 'Seerosen', 'Abendwind', 'Moosbett', 'Sternschnuppe', 'Wolkenmeer', 'Erster Schnee', 'Kirschblüte', 'Leises Ufer', 'Papierlaterne', 'Schlaf gut, Panda'],
    chill: ['Hängematte', 'Teepause', 'Wolkenkino', 'Sonntag', 'Regen am Fenster', 'Barfuß', 'Spätnachmittag', 'Kakao', 'Fensterbank', 'Lagerfeuer', 'Flauschsocken', 'Zweite Tasse', 'Balkonien', 'Sofaecke', 'Mittagsschlaf', 'Zugfahrt', 'Kopfhörer', 'Sommerregen', 'Nachtbus', 'Bambustee'],
    house: ['Sonnendeck', 'Bambus Club', 'Tiefer Wald', 'Goldene Stunde', 'Samtpfote', 'Dachterrasse', 'Nachtmarkt', 'Pfotenhouse', 'Lichterkette', 'Morgens um vier', 'Strandbar', 'Discokugel', 'Poolparty', 'Tanzbär', 'Neonbambus', 'Feierabend', 'Hinterhof', 'Sommerloch', 'Kopfnicker', 'Ladenschluss'],
    techno: ['Maschinenraum', 'Nachtschicht', 'Tunnel', 'Stroboskop', 'Kellerclub', 'Stahlwerk', 'Nebelmaschine', 'Schaltkreis', 'Unterführung', 'Fließband', 'Sicherung raus', 'Dunkelkammer', 'Morgengrauen', 'Lagerhalle', 'Taktgeber', 'Umspannwerk', 'Bunker', 'Schwarzlicht', 'Endlosschleife', 'Nachtzug'],
    hard: ['Hochdruck', 'Stahlpanda', 'Überholspur', 'Presslufthammer', 'Vollkontakt', 'Abrissbirne', 'Drehzahl', 'Kettensäge', 'Nitro', 'Eisenfaust', 'Durchzug', 'Schlagbohrer', 'Turbolader', 'Brechstange', 'Warnstufe Rot', 'Kurzschluss', 'Panzertape', 'Bassgewitter', 'Nachbrenner', 'Donnerkeil'],
    gabber: ['Vollgas', 'Betonmischer', 'Rummelplatz', 'Dampfwalze', 'Autoscooter', 'Kirmeskönig', 'Pogo-Panda', 'Schleudergang', 'Rüttelplatte', 'Zuckerschock', 'Bollerwagen', 'Achterbahn', 'Stampfkartoffel', 'Krawallbruder', 'Wackelkontakt', 'Tritt ins Blech', 'Hüpfburg', 'Trainingsjacke', 'Lautsprecherturm', 'Endstation'],
    tense: ['Letzte Runde', 'Auf der Spur', 'Countdown', 'Endgegner', 'Sekundenzeiger', 'Kopf an Kopf', 'Fluchtweg', 'Zündschnur', 'Herzklopfen', 'Schachmatt', 'Verfolgungsjagd', 'Kein Zurück', 'Tresorraum', 'Engpass', 'Sturmwarnung', 'Seiltanz', 'Alarmstufe', 'Schattenspiel', 'Auf Messers Schneide', 'Finale']
  };
  // bpm [von, bis] · root [tiefster Grundton, Spanne] · nv Zahl der Spielarten · per Takte je Akkord · sw Swing · pg Akkordfolgen · b Bass- und s Akkord-Rhythmen
  var KIT = {
    calm: { bpm: [54, 74], root: [43, 12], nv: 4, per: 2, pg: [['pen', [0, 3, 1, 4]], ['maj', [0, 4, 5, 3]], ['pen', [0, 2, 3, 1]], ['maj', [0, 5, 3, 4]], ['pen', [0, 4, 3, 0]], ['maj', [0, 3, 0, 4]], ['pen', [0, 1, 3, 4]], ['maj', [5, 3, 0, 4]], ['pen', [3, 0, 4, 1]], ['maj', [0, 2, 3, 4]]] },
    chill: { bpm: [72, 92], root: [40, 9], nv: 4, per: 1, sw: [0.1, 0.18],
      pg: [['dor', [0, 3, 4, 3]], ['maj', [0, 5, 3, 4]], ['min', [0, 5, 2, 6]], ['maj', [0, 2, 5, 4]], ['min', [0, 3, 5, 4]], ['dor', [0, 4, 3, 6]], ['maj', [3, 4, 2, 5]], ['maj', [1, 4, 0, 5]], ['min', [0, 6, 5, 4]], ['dor', [0, 1, 3, 4]]],
      b: ['x.....x...x.....', 'x.......x.....5.', 'x..x......x.....', 'x.....5...x.....', 'x.........x...x.', 'x..x....x.....o.', 'x.......x..x....'],
      s: ['x.....x.........', 'x.........x.....', '..x.......x.....', 'x......x........', '..x...x.....x...', 'x...........x...'] },
    house: { bpm: [118, 126], root: [38, 11], nv: 5, per: 1,
      pg: [['min', [0, 5, 2, 6]], ['min', [0, 3, 5, 4]], ['dor', [0, 0, 3, 3]], ['maj', [0, 4, 5, 3]], ['dor', [0, 3, 0, 4]], ['min', [0, 6, 5, 6]], ['min', [0, 0, 5, 3]], ['maj', [5, 3, 0, 4]], ['min', [0, 2, 3, 5]], ['dor', [0, 3, 6, 4]]],
      b: ['..x...x...x...x.', '..x..x....x..x..', 'x..x..x...x.....', 'x.o.x.o.x.o.x.o.'],
      s: ['x..x..x...x..x..', '...x..x......x..', '..x.......x.....', 'x..x....x..x..x.', '..x...x...x...x.', 'x.....x..x......', '......x.......x.'] },
    techno: { bpm: [128, 138], root: [33, 6], nv: 4, per: 2, pg: [['phr', [0, 0, 0, 1]], ['min', [0, 0, 5, 0]], ['phr', [0, 1, 0, 6]], ['min', [0, 0, 3, 0]], ['min', [0, 6, 0, 5]]] },
    hard: { bpm: [140, 152], root: [33, 6], nv: 4, per: 2, pg: [['phr', [0, 0, 1, 0]], ['min', [0, 0, 0, 6]], ['phr', [0, 1, 0, 3]], ['min', [0, 0, 5, 6]], ['min', [0, 3, 0, 6]]] },
    gabber: { bpm: [148, 164], root: [34, 8], nv: 4, per: 2, pg: [['min', [0, 0, 5, 6]], ['phr', [0, 1, 0, 6]], ['min', [0, 5, 3, 4]], ['min', [0, 0, 6, 5]], ['min', [0, 3, 5, 4]]] },
    tense: { bpm: [122, 136], root: [33, 8], nv: 4, per: 2, pg: [['min', [0, 5, 3, 4]], ['min', [0, 0, 5, 6]], ['phr', [0, 1, 0, 5]], ['min', [0, 6, 5, 4]], ['min', [0, 3, 6, 5]]] }
  };
  var TRACKS = {};
  GENRES.forEach(function (G) {
    var k = KIT[G.id];
    TRACKS[G.id] = NAMES[G.id].map(function (n, i) {
      var p = k.pg[i % k.pg.length], t = ((i * 7) % 20) / 19;
      return { n: n, bpm: Math.round(k.bpm[0] + t * (k.bpm[1] - k.bpm[0])), root: k.root[0] + (i * 5) % k.root[1], sc: p[0], pg: p[1], per: k.per, v: i % k.nv,
        b: k.b ? k.b[i % k.b.length] : '', s: k.s ? k.s[(i * 3) % k.s.length] : '', sw: k.sw ? +(k.sw[0] + ((i * 3) % 7) / 6 * (k.sw[1] - k.sw[0])).toFixed(2) : 0 };
    });
  });
  var VOL = { calm: 0.75, chill: 0.46, house: 0.42, techno: 0.4, hard: 0.16, gabber: 0.085, tense: 0.44 };

  function hz(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  function rnd(seed) { var a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) | 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function hash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

  // ctx: AudioContext oder OfflineAudioContext · out: Ziel-Knoten
  function create(ctx, out) {
    var master = ctx.createGain(), comp = ctx.createDynamicsCompressor(), duck = ctx.createGain(), drums = ctx.createGain(), echo = ctx.createDelay(1), fb = ctx.createGain(), wet = ctx.createGain(), dark = ctx.createBiquadFilter(), drive = ctx.createWaveShaper();
    comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.2;
    master.gain.value = 0; master.connect(comp); comp.connect(out);
    duck.connect(master); drums.connect(master);
    dark.type = 'lowpass'; dark.frequency.value = 2400; fb.gain.value = 0.36; wet.gain.value = 0.5;
    echo.connect(dark); dark.connect(fb); fb.connect(echo); dark.connect(wet); wet.connect(duck);
    var curve = new Float32Array(1024); for (var ci = 0; ci < 1024; ci++) { var cx = ci / 511.5 - 1; curve[ci] = Math.tanh(cx * 3.2); }
    drive.curve = curve; drive.connect(drums);
    // Raum: ein kurzer, selbst erzeugter Hall. Flächen und Melodien schicken einen Teil hinein, das nimmt ihnen das Trockene
    var space = ctx.createGain(), verb = ctx.createConvolver(), vwet = ctx.createGain(), ir = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 1.4), ctx.sampleRate), vr = rnd(31);
    for (var vc = 0; vc < 2; vc++) { var vd = ir.getChannelData(vc); for (var vi = 0; vi < vd.length; vi++) vd[vi] = (vr() * 2 - 1) * Math.pow(1 - vi / vd.length, 3.2); }
    verb.buffer = ir; vwet.gain.value = 0.5; space.connect(echo); space.connect(verb); verb.connect(vwet); vwet.connect(master);
    var nb = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 1), ctx.sampleRate), nd = nb.getChannelData(0), nr = rnd(7);
    for (var ni = 0; ni < nd.length; ni++) nd[ni] = nr() * 2 - 1;

    var tr = null, gid = 'calm', R = Math.random, step = 0, next = 0, walk = 4, acid = [], onEnd = null, ended = false, paused = false;
    var user = 1, motif = [[], []], H = rnd(99);
    function setVolume(v) { user = Math.max(0, v); if (tr && !paused) { var t = ctx.currentTime; master.gain.cancelScheduledValues(t); master.gain.setTargetAtTime(VOL[gid] * user, t, 0.04); } }

    function env(g, t, a, peak, d) { g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
    function osc(type, f, t, dur, detune) { var o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); if (detune) o.detune.value = detune; o.start(t); o.stop(t + dur + 0.05); return o; }
    function noise(t, dur, type, freq, q, peak, dest, a) {
      var s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      s.buffer = nb; s.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q || 0.7;
      env(g, t, a || 0.002, peak, dur); s.connect(f); f.connect(g); g.connect(dest || drums); s.start(t, R() * 0.5); s.stop(t + dur + 0.06);
    }
    function kick(t, vol, hardness) {
      var o = ctx.createOscillator(), g = ctx.createGain(), top = hardness ? 230 : 150, len = hardness ? 0.3 : 0.26;
      o.frequency.setValueAtTime(top, t); o.frequency.exponentialRampToValueAtTime(hardness ? 48 : 44, t + (hardness ? 0.09 : 0.11));
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(g); g.connect(hardness ? drive : drums); o.start(t); o.stop(t + len + 0.05);
      if (hardness) noise(t, 0.03, 'highpass', 3000, 0.7, vol * 0.25);
    }
    function pump(t, depth, len) { duck.gain.cancelScheduledValues(t); duck.gain.setValueAtTime(1 - depth, t); duck.gain.linearRampToValueAtTime(1, t + len); }
    function clap(t, vol) { noise(t, 0.13, 'bandpass', 1500, 0.9, vol); noise(t + 0.012, 0.09, 'bandpass', 1900, 0.9, vol * 0.6); }
    function hat(t, vol, open) { noise(t, open ? 0.2 : 0.035, 'highpass', open ? 6500 : 8000, 0.7, vol); }
    function rim(t, vol) { var o = osc('triangle', 1650, t, 0.03), g = ctx.createGain(); env(g, t, 0.001, vol, 0.03); o.connect(g); g.connect(drums); }
    // Bass: ein Oszillator durch einen Tiefpass, der kurz aufgeht
    function bass(t, m, dur, vol, type, cut, q, dest) {
      var o = osc(type, hz(m), t, dur), f = ctx.createBiquadFilter(), g = ctx.createGain();
      f.type = 'lowpass'; f.Q.value = q || 1; f.frequency.setValueAtTime(cut * 2.6, t); f.frequency.exponentialRampToValueAtTime(cut, t + Math.min(dur, 0.14));
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.008); g.gain.setValueAtTime(vol, t + Math.max(0.01, dur - 0.04)); g.gain.linearRampToValueAtTime(0.0001, t + dur);
      o.connect(f); f.connect(g); g.connect(dest || duck);
    }
    // Akkord: mehrere Töne, ein gemeinsamer Filter
    function chord(t, ms, dur, vol, type, cut, att, send) {
      var f = ctx.createBiquadFilter(), g = ctx.createGain();
      f.type = 'lowpass'; f.frequency.setValueAtTime(cut, t); f.Q.value = 0.8;
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + att); g.gain.exponentialRampToValueAtTime(0.0001, t + att + dur);
      for (var i = 0; i < ms.length; i++) osc(type, hz(ms[i]), t, att + dur, i % 2 ? 6 : -6).connect(f);
      f.connect(g); g.connect(duck); if (send) { var sg = ctx.createGain(); sg.gain.value = send; g.connect(sg); sg.connect(space); }
    }
    function pluck(t, m, dur, vol, type, send) {
      var o = osc(type, hz(m), t, dur), g = ctx.createGain(); env(g, t, 0.006, vol, dur); o.connect(g); g.connect(duck);
      if (send) { var sg = ctx.createGain(); sg.gain.value = send; g.connect(sg); sg.connect(space); }
    }

    // Motiv: zwei Takte Melodie in Achteln (Stufe über dem Akkord oder Pause). Es kehrt wieder – A A' A B –, das macht ein Lied erkennbar
    function makeMotif(density) {
      var out = [], cur = [0, 2, 4][Math.floor(R() * 3)];
      for (var i = 0; i < 16; i++) {
        var strong = i % 4 === 0, on = R() < (strong ? density + 0.25 : density);
        if (!on) { out.push(null); continue; }
        cur += [-2, -1, -1, 0, 1, 1, 2][Math.floor(R() * 7)]; cur = Math.max(-1, Math.min(8, cur));
        if (strong && R() < 0.6) cur = [0, 2, 4, 7][Math.floor(R() * 4)];
        out.push(cur);
      }
      if (out[0] === null) out[0] = [0, 2, 4][Math.floor(R() * 3)];
      out[15] = null; if (out[14] !== null) out[14] = [0, 4][Math.floor(R() * 2)];
      return out;
    }
    // liefert zur Position (Takt, Sechzehntel) den Melodieton oder null
    function tune(bar, i) {
      if (i % 2) return null;
      var q = bar % 8, m = motif[q >= 6 ? 1 : 0], n = m[(bar % 2) * 8 + i / 2];
      if (n !== null && q % 4 === 3 && i >= 8) n += 1;            // A': der Schluss geht einen Schritt höher
      return n;
    }
    function human(v) { return v * (0.86 + H() * 0.28); }
    function sd(d) { var s = SC[tr.sc], n = s.length, o = Math.floor(d / n), i = ((d % n) + n) % n; return tr.root + 12 * o + s[i]; }
    function fold(m, lo) { while (m < lo) m += 12; while (m >= lo + 12) m -= 12; return m; }
    function voicing(c, lo, n) { var out = []; for (var i = 0; i < n; i++) out.push(fold(sd(c + i * 2), lo)); return out; }
    function pat(p, i) { return p ? p.charAt(i % p.length) : '.'; }
    function bassNote(ch, c) { var r = fold(sd(c), tr.root - 5); return ch === 'o' ? r + 12 : ch === '5' ? fold(sd(c + 4), tr.root) : r; }

    // ---- Friedlich: Fläche, leise Zupftöne mit Echo, kein Schlagzeug
    function calm(t, i, bar, c, d) {
      var v = tr.v, top = voicing(c, 60, 3);
      if (v === 3) {                                         // Spieluhr: kein Bass, einzelne lange Töne und ein gebrochener Akkord
        if (i === 0) chord(t, voicing(c, 60, 3), d * 14, 0.065, 'sine', 2000, d * 2, 0.3);
        if (i % 4 === 0) pluck(t, top[(i / 4 + bar) % 3] + (i === 8 ? 12 : 0), d * 9, 0.12, 'triangle', 0.45);
        if (i % 4 === 2 && R() < 0.45) { walk = Math.max(0, Math.min(7, walk + [-2, -1, 1, 1, 2][Math.floor(R() * 5)])); pluck(t, sd(walk) + 24, d * 7, 0.075, 'sine', 0.6); }
        return;
      }
      if (i === 0 && bar % tr.per === 0) {
        chord(t, voicing(c, 52, 3), d * 16 * tr.per * 0.9, 0.05, 'sine', 1400, d * 6);
        bass(t, fold(sd(c), 36), d * 14, 0.11, 'sine', 300);
      }
      if (v === 1) { if (i % 2 === 0) { var a = [0, 1, 2, 1, 2, 3, 2, 1][(i / 2) % 8]; pluck(t, fold(sd(c + a * 2), 60) + (a === 3 ? 12 : 0), d * 5, 0.05, 'triangle', 0.5); } }
      else if (v === 2) { if (i % 8 === 0 && R() < 0.7) pluck(t, top[Math.floor(R() * 3)] + 12, d * 14, 0.045, 'sine', 0.7); }
      else { var m0 = tune(bar, i); if (m0 !== null) pluck(t, fold(sd(c + m0), 62), d * 6, human(0.055), 'triangle', 0.6); }
      if (i === 8 && bar % 4 === 3 && R() < 0.8) pluck(t, top[2] + 12, d * 12, 0.03, 'sine', 0.8);
    }
    // ---- Chill: weiches Schlagzeug mit Swing, warme Akkorde, runder Bass
    function chill(t, i, bar, c, d) {
      var v = tr.v, intro = bar < 2, brk = bar % 16 === 15;
      if (!intro && !brk) {
        if (i === 0 || i === (v === 2 ? 7 : 10)) { kick(t, 0.42); pump(t, 0.18, 0.2); }
        if (i === 4 || i === 12) { if (v === 1) rim(t, 0.12); else noise(t, 0.11, 'bandpass', 1100, 0.8, 0.13); }
      }
      if (i % 2 === 0 && !intro) hat(t, i % 4 === 2 ? 0.05 : 0.03);
      if (pat(tr.s, i) === 'x') chord(t, voicing(c, 55, 4), d * 7, 0.05, 'triangle', 1500, 0.02, 0.25);
      var b = pat(tr.b, i); if (b !== '.' && !intro) bass(t, bassNote(b, c), d * 3.2, 0.16, 'sine', 420);
      var m1 = bar >= 4 ? tune(bar, i) : null; if (m1 !== null) pluck(t, fold(sd(c + m1), 65), d * 4, human(v === 3 ? 0.05 : 0.042), v === 3 ? 'triangle' : 'sine', 0.5);
      if (v === 3 && i === 0 && bar % 2 === 0) noise(t, d * 30, 'highpass', 5200, 0.5, 0.006, duck, d * 2);     // leises Bandrauschen
    }
    // ---- House: vier auf den Boden, Clap auf 2 und 4, offene Hi-Hat dazwischen, Akkorde und Bass je nach Spielart
    function house(t, i, bar, c, d) {
      var v = tr.v, ph = bar % 16, intro = bar < 4, brk = bar >= 8 && ph >= 12 && ph < 14, full = !intro && !brk;
      if (i % 4 === 0 && !brk) { kick(t, 0.62); pump(t, v === 2 ? 0.5 : 0.38, d * 3); }
      if ((i === 4 || i === 12) && bar >= 2 && !brk) clap(t, 0.17);
      if (i % 4 === 2 && bar >= 2) hat(t, 0.075, true);
      if (i % 2 === 1 && full && v !== 2) hat(t, 0.03);
      if (v === 4 && full && (i === 3 || i === 11)) rim(t, 0.09);
      if (brk && ph === 13 && i >= 8) hat(t, 0.02 + i * 0.004);
      var s = pat(tr.s, i);
      if (s === 'x') {
        if (v === 0) chord(t, voicing(c, 57, 4), d * 2.2, 0.06, 'triangle', brk ? 1200 : 2600, 0.004, 0.2);        // Piano-Stabs
        else if (v === 1) chord(t, voicing(c, 55, 4), d * 1.8, 0.04, 'sawtooth', 900 + (ph % 8) * 180, 0.004, 0.22);  // Filter-Stabs
        else if (v === 2) chord(t, voicing(c, 52, 4), d * 5, 0.045, 'sine', 1100, 0.03, 0.3);                           // tiefe, runde Akkorde
        else if (v === 3) chord(t, voicing(c, 57, 3), d * 1.5, 0.035, 'square', 1300, 0.004, 0.18);                      // Orgel
        else chord(t, [fold(sd(c), 60), fold(sd(c + 4), 60)], d * 1.2, 0.04, 'sawtooth', 1500, 0.003, 0.3);              // sparsam
      }
      if (v === 2 && i === 0 && bar % 2 === 0) chord(t, voicing(c, 60, 3), d * 30, 0.028, 'sine', 1600, d * 8);
      var b = pat(tr.b, i);
      if (b !== '.' && !intro && !brk) bass(t, bassNote(b, c), d * (v === 3 ? 0.9 : 1.7), v === 2 ? 0.2 : 0.16, v === 2 ? 'sine' : v === 4 ? 'square' : 'sawtooth', v === 2 ? 500 : v === 4 ? 320 : 420, 2);
      var m2 = ph >= 4 && full ? tune(bar, i) : null; if (m2 !== null) pluck(t, fold(sd(c + m2), 69), d * 2.5, human(0.036), v === 1 ? 'sawtooth' : 'triangle', 0.45);
    }
    // ---- Techno: gerade Kick, rollender Bass, Hi-Hat im Off, eine Säure-Linie, deren Filter langsam aufgeht
    function techno(t, i, bar, c, d) {
      var v = tr.v, ph = bar % 16, intro = bar < 4, brk = bar >= 8 && ph >= 14, open = 0.5 + 0.5 * Math.sin((bar % 32) / 32 * Math.PI * 2 - 1.57);
      if (i % 4 === 0 && !brk) { kick(t, 0.66); pump(t, 0.5, d * 2.6); }
      if (i % 4 !== 0 && !intro && !brk) bass(t, fold(sd(c), 31), d * 0.85, 0.19, 'sine', 180, 1);
      if (i % 4 === 2) hat(t, 0.07, bar >= 4);
      if (bar >= 8 && !brk) hat(t, i % 2 ? 0.022 : 0.012);
      if ((i === 4 || i === 12) && v !== 0 && bar >= 4 && !brk) clap(t, 0.11);
      if (brk && i % 2 === 0) noise(t, 0.05, 'bandpass', 1800, 1, 0.03 + i * 0.005);
      var a = acid[i];
      if (a !== null && bar >= 2) bass(t, fold(sd(c + a), v === 2 ? 43 : 48), d * (i % 4 === 3 ? 1.6 : 0.8), 0.07, v === 1 ? 'square' : 'sawtooth', 260 + open * 1500, 9);
      if (v === 1 && i === 0 && bar % 4 === 0) chord(t, voicing(c, 48, 3), d * 40, 0.03, 'sawtooth', 500 + open * 600, d * 8);
      if (v === 3 && bar >= 4 && !brk && (i === 2 || i === 10)) chord(t, voicing(c, 55, 3), d * 1.4, 0.04, 'sawtooth', 700 + open * 1400, 0.004, 0.35);
    }
    // ---- Hardtech: harte, verzerrte Kick, hüpfender Bass im Off, laute Hi-Hats, kreischende Linie
    function hard(t, i, bar, c, d) {
      var v = tr.v, ph = bar % 16, intro = bar < 4, brk = bar >= 8 && ph >= 14;
      if (i % 4 === 0 && !brk) { kick(t, 0.6, 1); pump(t, 0.6, d * 2.2); }
      if (i % 4 === 2 && !intro && !brk) { bass(t, fold(sd(c), 31), d * 1.7, 0.22, 'sawtooth', 200, 3, drive); bass(t, fold(sd(c), 31), d * 1.7, 0.2, 'sine', 160); }
      if (v === 1 && i % 4 === 3 && !intro && !brk) bass(t, fold(sd(c), 31), d * 0.8, 0.12, 'sawtooth', 200, 3, drive);
      if (i % 4 === 2) hat(t, 0.09, true);
      if (bar >= 4) hat(t, i % 2 ? 0.03 : 0.018);
      if ((i === 4 || i === 12) && bar >= 4 && !brk) clap(t, 0.15);
      if (brk) noise(t, 0.05, 'bandpass', 2200, 1, 0.03 + i * 0.006);
      var a = acid[i];
      if (a !== null && ph >= 4 && !brk) bass(t, fold(sd(c + a), 60), d * 0.9, 0.045, 'sawtooth', 1400 + (ph % 4) * 500, 11);
      if (v === 2 && i === 0 && bar % 2 === 0 && bar >= 8) chord(t, [fold(sd(c), 48), fold(sd(c + 4), 48)], d * 10, 0.03, 'square', 900, 0.01);
      if (v === 3 && bar >= 4 && !brk && i % 4 === 1) bass(t, fold(sd(c), 31) + 12, d * 0.7, 0.1, 'square', 380, 4, drive);
    }
    // ---- Gabber: lange, verzerrte Bass-Kick auf jedem Schlag, Wirbel am Taktende, grelle Stab-Melodie, kurze Pausen ohne Kick
    function gabber(t, i, bar, c, d) {
      var v = tr.v, ph = bar % 16, intro = bar < 2, brk = bar >= 8 && ph >= 14, roll = ph % 4 === 3 && i >= 12;
      if (!brk && (i % 4 === 0 || (roll && i % 2 === 0) || (v === 1 && i === 14) || (v === 3 && ph % 2 === 1 && i === 10))) {
        var o = ctx.createOscillator(), g = ctx.createGain(), len = roll ? d * 1.8 : d * 3.4, low = hz(fold(sd(c), 31));
        o.frequency.setValueAtTime(260, t); o.frequency.exponentialRampToValueAtTime(low, t + 0.06);
        g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.62, t + 0.003); g.gain.setValueAtTime(0.5, t + len * 0.7); g.gain.linearRampToValueAtTime(0.0001, t + len);
        o.connect(g); g.connect(drive); o.start(t); o.stop(t + len + 0.05); pump(t, 0.65, d * 2.4);
      }
      if (i % 4 === 2 && !intro) hat(t, 0.085, true);
      if (bar >= 4 && !brk) hat(t, i % 2 ? 0.028 : 0.014);
      if ((i === 4 || i === 12) && bar >= 4 && !brk) clap(t, 0.13);
      if (brk) { noise(t, 0.05, 'bandpass', 2400, 1, 0.03 + i * 0.006); if (i === 0) chord(t, voicing(c, 55, 3), d * 14, 0.05, 'sawtooth', 2200, 0.01, 0.3); }
      var a = acid[i];
      if (a !== null && ph >= 4 && (v === 2 || i % 2 === 0)) chord(t, [fold(sd(c + a), 60), fold(sd(c + a), 60) + 7], d * (v === 2 ? 0.9 : 1.6), 0.036, 'sawtooth', 2600, 0.004, 0.2);
    }
    // ---- Spannung: treibender Achtel-Bass, kurze Streicher-Stiche, tiefe Trommeln, eine Linie, die sich hochschraubt
    function tense(t, i, bar, c, d) {
      var v = tr.v, ph = bar % 16, intro = bar < 2, quiet = bar >= 8 && ph >= 12 && ph < 14, rise = ph >= 8;
      if (i % 2 === 0 && !quiet) bass(t, fold(sd(c), 36) + (i === 14 ? 12 : 0), d * 1.5, intro ? 0.1 : 0.15, 'sawtooth', 340 + (rise ? 160 : 0), 2);
      if (!intro && !quiet) {
        if (i === 0 || i === 6 || (v !== 1 && i === 10)) { var o = osc('sine', 92, t, 0.3), g = ctx.createGain(); o.frequency.exponentialRampToValueAtTime(52, t + 0.16); env(g, t, 0.004, 0.42, 0.26); o.connect(g); g.connect(drums); }
        if (i === 12 && bar % 2 === 1) for (var k = 0; k < 3; k++) { var o2 = osc('sine', 150 - k * 22, t + k * d, 0.2), g2 = ctx.createGain(); o2.frequency.exponentialRampToValueAtTime(80 - k * 8, t + k * d + 0.12); env(g2, t + k * d, 0.004, 0.26, 0.16); o2.connect(g2); g2.connect(drums); }
        if (i === 4 || i === 12) noise(t, 0.1, 'bandpass', 1300, 0.9, 0.09);
      }
      hat(t, i % 4 === 2 ? 0.045 : i % 2 ? 0.02 : 0.012);
      if (i === 0 && bar % tr.per === 0) chord(t, voicing(c, 55, 3), d * 16 * tr.per * 0.95, 0.04, 'sawtooth', quiet ? 700 : 1100, d * 4);
      var hit = v === 3 ? 'x.x...x...x.x...' : v === 2 ? 'x..x..x.x..x..x.' : v === 1 ? 'x.....x...x.x...' : 'x..x....x..x..x.';
      if (hit.charAt(i) === 'x' && bar >= 2) chord(t, voicing(c, 60, 3), d * 0.9, 0.05, 'sawtooth', 2400, 0.004, 0.15);
      if (rise && i % 2 === 0) { var up = [0, 2, 4, 2, 4, 6, 4, 7][(i / 2 + (ph - 8) * 2) % 8]; pluck(t, fold(sd(c + up), 67) + (ph >= 12 ? 12 : 0), d * 2, 0.04, 'triangle', 0.4); }
    }
    var PLAY = { calm: calm, chill: chill, house: house, techno: techno, hard: hard, gabber: gabber, tense: tense };

    function load(genre, index, at) {
      gid = TRACKS[genre] ? genre : 'calm'; paused = false;
      var list = TRACKS[gid]; tr = list[((index % list.length) + list.length) % list.length];
      R = rnd(hash(gid + tr.n)); step = 0; walk = 4; ended = false;
      motif = [makeMotif(gid === 'calm' ? 0.34 : gid === 'chill' ? 0.3 : 0.4), makeMotif(0.45)];
      acid = []; for (var i = 0; i < 16; i++) acid.push(R() < (gid === 'hard' || gid === 'gabber' ? 0.5 : 0.62) ? [0, 0, 0, 2, 4, 6, 7, 1][Math.floor(R() * 8)] : null);
      var t = ctx.currentTime, when = at == null ? t + 0.16 : at;
      master.gain.cancelScheduledValues(t); master.gain.setTargetAtTime(0, t, 0.025); master.gain.setTargetAtTime(VOL[gid] * user, Math.max(t, when - 0.04), 0.05);
      next = when;
    }
    // Ein Lied läuft gut zwei Minuten, dann meldet es sich: der Aufrufer legt das nächste auf
    function bars() { var want = gid === 'calm' ? 110 : gid === 'chill' ? 130 : 150, n = Math.round(want / (240 / tr.bpm) / 8) * 8; return Math.max(16, n); }
    function schedule(until) {
      if (!tr || paused) return;
      var d = 60 / tr.bpm / 4, total = bars() * 16;
      while (next < until) {
        if (step >= total) { if (!ended) { ended = true; if (onEnd) onEnd(); } return; }
        var i = step % 16, bar = Math.floor(step / 16), c = tr.pg[Math.floor(bar / (tr.per || 1)) % tr.pg.length];
        PLAY[gid](next + (i % 2 ? (tr.sw || 0) * d : 0), i, bar, c, d);
        next += d; step++;
      }
    }
    // Pause hält das Lied an der Stelle an; weiter() setzt genau dort wieder ein
    function pause() { var t = ctx.currentTime; paused = true; master.gain.cancelScheduledValues(t); master.gain.setTargetAtTime(0, t, 0.03); }
    function resume() { if (!tr) return false; var t = ctx.currentTime; paused = false; next = t + 0.12; master.gain.cancelScheduledValues(t); master.gain.setTargetAtTime(VOL[gid] * user, t + 0.08, 0.05); return true; }
    return { load: load, schedule: schedule, pause: pause, resume: resume, setVolume: setVolume, loaded: function () { return tr ? gid + '/' + tr.n : ''; }, input: comp, set onend(f) { onEnd = f; }, track: function () { return tr; } };
  }

  root.PandokuMusic = { GENRES: GENRES, TRACKS: TRACKS, create: create };
})(typeof self !== 'undefined' ? self : this);
