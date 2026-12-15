# Baut die Panda-Gesichter für die Symbole in index.html aus dem Start-Panda (mascot.js).
# Aufruf (mit laufendem "node dev-server.js" auf Port 3311):  python3 tools-faces.py
import asyncio, json, re, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:3311/'
FACES = {
  'i-panda': {}, 'i-pd-l': {'look': -0.9}, 'i-pd-r': {'look': 0.9}, 'i-pd-b': {'blink': True},
  'i-shock': {'eyes': 'wide', 'mouth': 'o', 'brows': True}, 'i-sad': {'lookY': 1, 'mouth': 'frown', 'tear': True, 'brows': 'sad'},
  'i-wink': {'wink': True, 'mouth': 'grin'},
}
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        page = await b.new_page()
        await page.goto(URL); await page.wait_for_timeout(500)
        res = await page.evaluate("""(faces) => {
          window.__pauseMascot = true;
          const base = PandokuMascot._face({}, 1.12).box, pad = 2;
          const box = [base[0] - pad, base[1] - pad, base[2] + 2 * pad, base[3] + 2 * pad], out = {};
          for (const k in faces) out[k] = PandokuMascot._face(Object.assign({ box }, faces[k]), 1.12).url;
          return { box, out };
        }""", FACES)
        await b.close()
    w, h = res['box'][2], res['box'][3]
    s = open('public/index.html').read()
    for k, url in res['out'].items():
        sym = ('<symbol id="%s" viewBox="0 0 %d %d"><image href="%s" width="%d" height="%d"/></symbol>' % (k, w, h, url, w, h))
        pat = re.compile(r'<symbol id="%s"[\s\S]*?</symbol>' % re.escape(k))
        if pat.search(s): s = pat.sub(lambda m: sym, s, count=1)
        else: s = s.replace('<symbol id="i-panda"', sym + '\n    <symbol id="i-panda"', 1)
    open('public/index.html', 'w').write(s)
    print('Gesichter:', w, 'x', h, 'Pixel,', len(res['out']), 'Symbole')
asyncio.run(main())
