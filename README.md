# Pandoku

Logik-Puzzle für den Browser, für Handys gebaut, ohne Werbung.
In jede Farbe, jede Zeile und jede Spalte kommt genau ein Panda, und Pandas dürfen sich nicht berühren.

## Was drin ist

- Unendlich viele Level. Jedes Level wird aus seiner Nummer berechnet und ist für alle Spieler gleich.
- Jedes Level hat eine eigene Schwierigkeit (Leicht, Mittel, Schwer, Extrem) und einen IQ-Wert. Jedes 10. Level ist ein Boss-Level.
- 5 bis 20 Farben, je nach Level.
- Coins, Shop, Joker, Tipps mit Erklärung, Extra-Leben, Skip.
- Konten per User-ID ohne Login, auf beliebig vielen Geräten nutzbar.
- Online-Bestenliste nach höchstem Level.
- Spielstand im Browser gespeichert, auch offline spielbar, als App installierbar.

## 1. Auf GitHub bringen

ZIP herunterladen, dann in PowerShell (Windows) diesen einen Befehl ausführen:

```powershell
Expand-Archive "$HOME\Downloads\pandoku.zip" "$HOME\pandoku" -Force; cd "$HOME\pandoku"; git init -b main; git remote add origin https://github.com/JustinFajti/pandoku.git; git pull origin main; git add -A; git commit -m "Pandoku: Spiel, Server und Bestenliste"; git push -u origin main
```

Auf macOS oder Linux:

```bash
unzip -o ~/Downloads/pandoku.zip -d ~/pandoku && cd ~/pandoku && git init -b main && git remote add origin https://github.com/JustinFajti/pandoku.git && git pull origin main && git add -A && git commit -m "Pandoku: Spiel, Server und Bestenliste" && git push -u origin main
```

## 2. Auf Vercel bringen

1. In Vercel „Add New → Project“ wählen und das Repo `pandoku` importieren.
2. Framework Preset: **Other**. Build Command und Output Directory leer lassen. Deploy.

Das Spiel läuft jetzt schon. Fortschritt wird nur im Browser gespeichert, die Bestenliste zeigt einen Hinweis.

## 3. Bestenliste und Konten einschalten (gratis)

Für die gemeinsame Bestenliste und den Wechsel zwischen Geräten braucht das Spiel einen kleinen Online-Speicher. Beide Wege funktionieren:

- **Redis (Redis Cloud):** In Vercel unter **Storage** „Redis“ hinzufügen und mit dem Projekt verbinden. Vercel legt `REDIS_URL` an.
- **Upstash for Redis:** Vercel legt `KV_REST_API_URL` und `KV_REST_API_TOKEN` an.

Danach unter **Deployments** einmal **Redeploy** auslösen. Prüfen: `https://DEINE-SEITE/api/leaderboard` zeigt `{"ok":true,...}`.

Zugangsdaten nie in den Code schreiben, das Repo ist öffentlich. Sie gehören nur in die Umgebungsvariablen von Vercel.

Wer 30 Tage nicht spielt, wird vom Server gelöscht. Das Gerät behält eine unterschriebene Kopie und legt den Eintrag beim nächsten Besuch wieder an. Optional: Umgebungsvariable `PANDOKU_SECRET` mit einem langen Zufallswert setzen, dann hängt die Unterschrift nicht an den Datenbank-Zugangsdaten.

## Lokal testen

```bash
node dev-server.js      # http://localhost:3000
npm test                # prüft Level-Erzeugung und Server
```

Vorher einmal `npm install`. Ohne Zugangsdaten läuft die Bestenliste lokal nur im Arbeitsspeicher.

**Hohe Level ausprobieren:** Im Browser die Konsole öffnen (Entwicklertools) und eingeben:

```js
pandoku.spielen(500)   // Probespiel mit Level 500, zählt nicht für den Fortschritt
pandoku.level(5000)    // zeigt Größe, Farben, Stufe und IQ von Level 5000
pandoku.vorschau()     // öffnet die Level-Vorschau
```

## Aufbau

| Pfad | Inhalt |
|---|---|
| `public/index.html`, `public/css/style.css` | Oberfläche und Icons |
| `public/js/engine.js` | Spiel-Kern: Level-Erzeugung, Schwierigkeit, Tipps, Coins-Regeln |
| `public/js/app.js` | Spielablauf, Speichern im Browser, Abgleich mit dem Server |
| `public/js/worker.js`, `public/sw.js` | Level im Hintergrund bauen, Offline-Modus |
| `api/sync.js` | Konto laden und Spiel-Ereignisse prüfen und speichern |
| `api/leaderboard.js` | Bestenliste mit Spielzeit und Statistik |
| `api/name.js` | prüft, ob ein Spielername noch frei ist (jeder Name nur einmal) |
| `public/js/preview-levels.json`, `tools-preview.js` | vorgebaute Beispiel-Level für die Level-Vorschau |
| `server/` | Regeln auf dem Server, 30-Tage-Regel, Anbindung an Redis oder Upstash |

## Admin

In den Einstellungen unter „Andere User-ID benutzen“ den Admin-Code eingeben und auf „Anmelden“ tippen. Dann öffnet sich die
Admin-Ansicht: Spieler suchen, Name, Level, Coins, Joker, Tipps und Skips ändern, Spieler löschen oder einem Konto eine neue
User-ID geben (für Konten, deren ID niemand mehr kennt). Der Code steht im Projekt nur als Prüfsumme (SHA-256) in `api/admin.js`,
nicht im Klartext. Eigenen Code setzen: in Vercel die Umgebungsvariable `PANDOKU_ADMIN_CODE` anlegen, dann gilt nur noch dieser.

## Version

In den Einstellungen steht die Spielversion. Bei jeder neuen Version `BUILD` oben in `public/js/app.js` um eins erhöhen und dann `node tools-version.js` ausführen: das trägt die Nummer in `index.html` (`?v=…`) und `public/sw.js` ein. `node test/version-test.js` prüft, dass überall dieselbe steht.

**Selbst-Update:** Der Server meldet bei jedem kurzen Check (alle paar Sekunden) die Version aus `server/build.json`. Ist sie neuer als die Version auf dem Gerät, lädt sich die Seite selbst neu, sobald es passt: im Hintergrund, auf dem Startbildschirm nach kurzer Ruhe oder beim Tippen auf „Weiter zu Level …“. Vorher wird alles gespeichert und ein laufender Abgleich abgewartet; ein angefangenes Level geht danach genau dort weiter. Pro Version wird das höchstens einmal je Sitzung versucht, so gibt es keine Neulade-Schleife. Aus Build 26 wird Version 0.2.6, aus 100 wird 1.0.0.

## Schnell laden

- Dateien mit `?v=…` ändern sich nie (neue Version = neue Adresse). Vercel schickt sie mit „ein Jahr behalten“, der Offline-Speicher gibt sie sofort heraus.
- Die Seite selbst kommt aus dem Netz, damit Updates sofort ankommen. Ist das Netz nach 3 Sekunden noch nicht da, kommt sie aus dem Speicher.
- Der Panda wird in einem eigenen Hintergrund-Thread gezeichnet (OffscreenCanvas). Ältere Browser zeichnen ihn wie früher auf der Seite. Zum Testen ohne Thread: `/?nomworker`.

## Werte anpassen

Preise, Coins pro Level, Serien-Bonus und Namenslänge stehen in `public/js/engine.js` unter `RULES`.
Die Stufen (Level-Bereiche, Feldgröße bis 30 × 30, IQ) stehen dort unter `STAGES`, die Erfolge unter `ACHIEVEMENTS`.
Wichtig: Wer die Level-Erzeugung ändert, ändert alle Level. Dann `VERSION` in derselben Datei erhöhen und `node tools-preview.js` sowie `node tools-levels.js` ausführen.

## Gleiche Level für alle

Jedes Level wird aus seiner Nummer gebaut, ohne Zufall von außen und nur mit Rechenschritten, die in jedem Browser exakt gleich sind.
Level 5 ist also bei jedem Spieler dasselbe Level. Zur Sicherheit steht in `server/level-list.json` eine feste Liste der Level 1 bis 1000
(Fingerabdruck und Lösung). Höhere Level baut der Server einmal und merkt sie sich in Redis. Jedes geschaffte Level wird damit verglichen:
Passt es nicht, zählt es nicht. So ist die Bestenliste fair.

**Vorgegebene Pandas:** In manchen Leveln sitzt ein Panda schon fest (`givens` in `spec()`, immer höchstens einer). Am Anfang oft (Level 3–30: jedes zweite, alle Bosse), bis Level 100 in etwa jedem dritten, danach immer seltener. Ab Level 1000 nur noch bei sehr großen, sehr schweren Leveln (Boss oder Extrem ab 22×22). `node tools-playtest.js` zeigt die Verteilung, Schwierigkeit und Coins.
Das Level wird um sie herum gebaut: Ohne die Vorgabe gäbe es mehr als eine Lösung, mit ihr ist es eindeutig und ohne Raten lösbar.

## Schutz gegen Schummeln

Der Server rechnet Coins und Level selbst nach. Ein Level zählt nur, wenn die eingeschickte Lösung stimmt.
Die User-ID ist der Schlüssel zum Konto: Wer sie kennt, kann das Konto benutzen. In der Bestenliste steht nur der Name.
