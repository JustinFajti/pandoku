/*
 * HIER deine Angaben eintragen. Sie erscheinen in Impressum und Datenschutzerklärung.
 * Pflicht im Impressum: vollständiger Name, ladungsfähige Anschrift (kein Postfach), E-Mail.
 */
window.PANDOKU_ANGABEN = {
  name: 'Justin Fajt',
  strasse: 'Lochweg 11',
  ort: '67304 Kerzenheim',
  email: 'justin.fajt@gmail.com',
  datenbankAnbieter: 'Redis Ltd. (Redis Cloud)',      // Anbieter des Online-Speichers
  datenbankDatenschutz: 'https://redis.io/legal/privacy-policy/',
  datenbankRegion: '[Region der Datenbank, z. B. AWS us-east-1]',   // steht in Redis Cloud bei der Datenbank
  stand: 'Dezember 2026'
};
(function () {
  var A = window.PANDOKU_ANGABEN;
  document.querySelectorAll('[data-angabe]').forEach(function (el) {
    var key = el.getAttribute('data-angabe'), v = A[key] || '';
    if (key === 'datenbankDatenschutz') { el.href = v; return; }
    if (key === 'email' && v.indexOf('@') > 0) { var a = document.createElement('a'); a.href = 'mailto:' + v; a.textContent = v; el.replaceWith(a); }
    else el.textContent = v;
  });
})();
