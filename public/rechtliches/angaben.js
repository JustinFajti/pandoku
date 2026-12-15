/*
 * HIER deine Angaben eintragen. Sie erscheinen in Impressum und Datenschutzerklärung.
 * Pflicht im Impressum: vollständiger Name, ladungsfähige Anschrift (kein Postfach), E-Mail.
 */
window.PANDOKU_ANGABEN = {
  name: '[Vor- und Nachname]',
  strasse: '[Straße und Hausnummer]',
  ort: '[PLZ und Ort]',
  email: '[E-Mail-Adresse]',
  datenbankRegion: 'Frankfurt am Main (EU)',   // die Region, die du bei Upstash gewählt hast
  stand: 'Dezember 2026'
};
(function () {
  var A = window.PANDOKU_ANGABEN;
  document.querySelectorAll('[data-angabe]').forEach(function (el) {
    var key = el.getAttribute('data-angabe'), v = A[key] || '';
    if (key === 'email' && v.indexOf('@') > 0) { var a = document.createElement('a'); a.href = 'mailto:' + v; a.textContent = v; el.replaceWith(a); }
    else el.textContent = v;
  });
})();
