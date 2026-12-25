// Browsertest Etappe a. Aufruf: node tests/e2e-a.mjs <Foto> <Ausgabeordner>  (vorher: npm run build)
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const [photo, out] = process.argv.slice(2);
const server = spawn('node', ['node_modules/vite/bin/vite.js', 'preview', '--port', '4179', '--strictPort'], { stdio: 'pipe' });
await new Promise((r) => server.stdout.on('data', (d) => String(d).includes('4179') && r()));
const browser = await chromium.launch();
const errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 820, height: 1106 }, hasTouch: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('http://localhost:4179/');
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, ...pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  const tap = async (x, y) => { await touch('touchStart', [x, y]); await touch('touchEnd'); };
  const drag = async (a, b, shot) => {
    await touch('touchStart', a);
    for (let i = 1; i <= 8; i++) await touch('touchMove', [a[0] + ((b[0] - a[0]) * i) / 8, a[1] + ((b[1] - a[1]) * i) / 8]);
    if (shot) await page.screenshot({ path: `${out}/${shot}.png` });
    await touch('touchEnd');
  };
  const hint = () => page.textContent('#hint');
  const pressed = (sel) => page.getAttribute(sel, 'aria-pressed');
  const undoOff = () => page.isDisabled('#undo');
  const pixel = (x, y) => page.evaluate(([x, y]) => {
    const c = document.querySelector('#canvas'); const r = c.getBoundingClientRect(); const k = c.width / r.width;
    return [...c.getContext('2d').getImageData((x - r.left) * k, (y - r.top) * k, 1, 1).data].slice(0, 3);
  }, [x, y]);
  const settle = () => page.waitForTimeout(60);

  await page.screenshot({ path: `${out}/0-start.png` });
  await page.setInputFiles('#library-input', photo);
  await page.waitForSelector('#empty', { state: 'hidden' });
  await settle();
  const box = await page.locator('#canvas').boundingBox();
  // Ausrichtung: Rot ist oben
  let p = await pixel(410, box.y + 15);
  assert.ok(p[0] > 180 && p[1] < 90, `Foto steht falsch: ${p}`);

  // Fast waagerechte Linie rastet ein, Lupe sichtbar
  await drag([200, 400], [600, 415], '1-lupe');
  await settle();
  p = await pixel(230, 400);
  assert.ok(p[0] > 200 && p[1] < 60, `Linie nicht eingerastet: ${p}`);
  assert.equal(await undoOff(), false);

  // Zwei Punkte einzeln setzen, dazwischen zoomen
  await tap(300, 550);
  assert.match(await hint(), /Startpunkt gesetzt/);
  await touch('touchStart', [350, 600]);
  await touch('touchStart', [350, 600], [450, 600]);
  for (let i = 1; i <= 5; i++) await touch('touchMove', [350 - i * 5, 600], [450 + i * 5, 600]);
  await touch('touchEnd');
  assert.match(await hint(), /Startpunkt gesetzt/, 'Zoom darf Startpunkt nicht löschen');
  await page.tap('#fit');
  await tap(300, 800);
  assert.match(await hint(), /Linie ziehen/);

  // Kurze Linie, Pfeil, Rechteck, Notiz
  await drag([500, 600], [550, 600]);
  await page.tap('[data-tool=arrow]'); await page.tap('[aria-label=Blau]');
  await drag([650, 800], [560, 700]);
  await page.tap('[data-tool=rect]'); await page.tap('[aria-label=Gelb]');
  await drag([400, 850], [560, 930]);
  await page.tap('[data-tool=note]');
  await tap(420, 720);
  await page.fill('dialog textarea', 'Dose, 2-fach');
  await page.tap('dialog .primary');
  await page.waitForSelector('dialog', { state: 'detached' });
  await settle();
  await page.screenshot({ path: `${out}/2-formen.png` });

  // Auswahl, Endpunkt ziehen, verschieben, umbenennen, löschen, rückgängig
  await page.tap('[data-tool=select]');
  await tap(240, 400);
  assert.equal(await page.isVisible('#selection'), true);
  assert.equal(await pressed('[aria-label=Rot]'), 'true');
  await page.tap('#edit-text');
  await page.fill('dialog input', 'Breite');
  await page.tap('dialog .primary');
  await drag([600, 400], [700, 405], '3-endpunkt');
  await settle();
  p = await pixel(680, 400);
  assert.ok(p[0] > 200 && p[1] < 60, `Endpunkt nicht verschoben: ${p}`);
  await drag([400, 400], [400, 480]);
  await settle();
  p = await pixel(680, 480);
  assert.ok(p[0] > 200 && p[1] < 60, `Linie nicht verschoben: ${p}`);
  await page.screenshot({ path: `${out}/4-auswahl.png` });
  await page.tap('#delete'); await settle();
  assert.ok((await pixel(680, 480))[1] > 60, 'Linie nicht gelöscht');
  await page.tap('#undo'); await settle();
  assert.ok((await pixel(680, 480))[1] < 60, 'Rückgängig ohne Wirkung');
  await page.tap('#rotate'); await settle();
  await page.screenshot({ path: `${out}/5-gedreht.png` });
  await page.tap('#undo');

  // Zwei Finger: Zoom ohne Zeichnung
  await page.tap('[data-tool=measure]');
  await touch('touchStart', [350, 600]);
  await touch('touchMove', [340, 600]);
  await touch('touchStart', [340, 600], [450, 600]);
  for (let i = 1; i <= 10; i++) await touch('touchMove', [340 - i * 10, 600], [450 + i * 10, 600]);
  await touch('touchEnd');
  await settle();
  assert.match(await hint(), /Linie ziehen/, 'Zoomen darf keinen Punkt setzen');
  await page.screenshot({ path: `${out}/6-zoom.png` });
  await page.tap('#fit');

  // Stift: Handballen wird ignoriert, Finger zeichnen danach nicht mehr
  const pe = (type, id, pointerType, x, y) => page.evaluate(([type, id, pointerType, x, y]) => {
    const c = document.querySelector('#canvas'); c.setPointerCapture = () => {};
    c.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType, clientX: x, clientY: y, button: 0, bubbles: true }));
  }, [type, id, pointerType, x, y]);
  const before = await page.locator('#canvas').boundingBox();
  await pe('pointerdown', 50, 'touch', 700, 900);
  await pe('pointerdown', 51, 'pen', 100, 300);
  await pe('pointerdown', 52, 'touch', 720, 950);
  await pe('pointermove', 50, 'touch', 600, 600);
  await pe('pointermove', 51, 'pen', 100, 700);
  await pe('pointerup', 51, 'pen', 100, 700);
  await pe('pointerup', 50, 'touch', 600, 600);
  await pe('pointerup', 52, 'touch', 720, 950);
  await settle();
  assert.deepEqual(await page.locator('#canvas').boundingBox(), before, 'Layout springt beim Stiftkontakt');
  p = await pixel(100, 330);
  assert.ok(p[0] > 200 && p[1] > 150 && p[2] < 90, `Stiftlinie fehlt: ${p}`);
  assert.equal(await page.isVisible('#finger'), true);
  await tap(300, 300);
  assert.match(await hint(), /Linie ziehen/, 'Finger darf im Stiftmodus nichts setzen');

  // Querformat und Bedienelemente mindestens 48 px
  await page.setViewportSize({ width: 1180, height: 746 });
  await settle();
  await page.screenshot({ path: `${out}/7-quer.png` });
  const small = await page.$$eval('button', (bs) => bs.map((b) => [b.id || b.textContent, b.getBoundingClientRect()]).filter(([, r]) => r.width && (r.width < 48 || r.height < 48)).map(([n]) => n));
  assert.deepEqual(small, []);
  assert.deepEqual(errors, []);
  console.log('Etappe a: alle Browserprüfungen bestanden');
} finally {
  await browser.close();
  server.kill();
}
