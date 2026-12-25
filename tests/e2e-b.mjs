// Browsertest Etappe b (Messmodus). Aufruf wie e2e-a.mjs
import assert from 'node:assert/strict';
import { run } from './e2e-helper.mjs';

await run('b', async ({ page, touch, tap, drag, settle, photo, out }) => {
  const type = async (keys) => { for (const k of keys) await page.tap(`[data-key="${k}"]`); };
  const ok = () => page.tap('[data-key=OK]');
  const active = () => page.textContent('#active-name');
  const entry = () => page.textContent('#entry');
  const list = () => page.$$eval('#measure-list .pick', (bs) => bs.map((b) => [...b.children].map((c) => c.textContent).join('=')));

  await page.setInputFiles('#library-input', photo);
  await page.waitForSelector('#empty', { state: 'hidden' });
  assert.equal(await page.isDisabled('#measure'), true);
  for (const y of [300, 400, 500, 600, 700]) await drag([200, y], [600, y]);

  // Fünf Maße der Reihe nach, automatischer Sprung
  await page.tap('#measure');
  await settle();
  assert.equal(await active(), 'M1');
  await type('123,5'); assert.equal(await entry(), '123,5 cm');
  await page.screenshot({ path: `${out}/b1-hoch.png` });
  await ok(); assert.equal(await active(), 'M2');
  await type('88'); await ok();
  await page.tap('#skip'); assert.equal(await active(), 'M4');
  await type('200,257'); assert.equal(await entry(), '200,25 cm', 'höchstens 2 Nachkommastellen');
  await ok(); assert.equal(await active(), 'M5');
  await type('7'); await ok();
  assert.equal(await active(), 'M3', 'übersprungenes Feld kommt am Ende dran');
  await type('0'); await ok();
  await page.tap('#measure-list li:nth-child(3) .pick');
  await type('45'); await ok();
  assert.equal(await active(), 'Alle Maße eingetragen');
  assert.deepEqual(await list(), ['M1=123,5 cm', 'M2=88 cm', 'M3=45 cm', 'M4=200,25 cm', 'M5=7 cm']);
  assert.equal(await page.isDisabled('[data-key="1"]'), true);

  // Einheiten
  await page.tap('[data-unit=mm]');
  assert.deepEqual((await list()).slice(0, 4), ['M1=1235 mm', 'M2=880 mm', 'M3=450 mm', 'M4=2002,5 mm']);
  await page.tap('[data-unit=m]');
  assert.deepEqual((await list()).slice(0, 4), ['M1=1,235 m', 'M2=0,88 m', 'M3=0,45 m', 'M4=2,0025 m']);
  await page.tap('[data-unit=cm]');

  // Korrigieren: erste Ziffer ersetzt; Wechsel per Tipp übernimmt angefangene Eingabe
  await page.tap('#measure-list li:nth-child(2) .pick');
  assert.equal(await entry(), '88 cm');
  await type('91');
  await page.tap('#measure-list li:nth-child(1) .pick');
  assert.equal((await list())[1], 'M2=91 cm');
  await page.tap('#undo');
  assert.equal((await list())[1], 'M2=88 cm');
  await page.tap('#redo');

  // Leeren
  await type('C'); await ok();
  assert.equal((await list())[0], 'M1=–');

  // Reihenfolge
  await page.tap('#measure-list li:nth-child(3) [aria-label="Früher messen"]');
  await page.tap('#measure-list li:nth-child(2) [aria-label="Früher messen"]');
  assert.deepEqual((await list()).map((s) => s.split('=')[0]), ['M3', 'M1', 'M2', 'M4', 'M5']);

  // Querformat, Feld im Foto antippen, Zoomen ohne Auswahl
  await page.setViewportSize({ width: 1180, height: 690 });
  await settle();

  // Querformat: Liste und Ziffernblock wechseln sich ab, alle 5 Maße ohne Scrollen sichtbar
  assert.equal(await page.isVisible('#measure-list'), false);
  await page.tap('#toggle-list');
  assert.equal(await page.isVisible('#keypad'), false);
  assert.ok(await page.$eval('#measure-list', (l) => l.scrollHeight <= l.clientHeight), 'Liste zu klein');
  await page.screenshot({ path: `${out}/b3-liste.png` });
  await page.tap('#measure-list li:nth-child(4) .pick');
  assert.equal(await active(), 'M4');
  assert.equal(await page.isVisible('#keypad'), true);
  await settle();
  const c = await page.locator('#canvas').boundingBox();
  await tap(c.x + c.width / 2 - 20, c.y + c.height * 0.45);
  await settle();
  assert.match(await active(), /^M\d$/);
  const was = await active();
  await touch('touchStart', [300, 300]);
  await touch('touchStart', [300, 300], [400, 300]);
  for (let i = 1; i <= 6; i++) await touch('touchMove', [300 - i * 10, 300], [400 + i * 10, 300]);
  await touch('touchEnd');
  assert.equal(await active(), was);
  await page.tap('#fit');
  await type('99');
  await settle();
  await page.screenshot({ path: `${out}/b2-quer.png` });
  const small = await page.$$eval('button', (bs) => bs.map((b) => [b.id || b.textContent, b.getBoundingClientRect()]).filter(([, r]) => r.width && (r.width < 48 || r.height < 48)).map(([n]) => n));
  assert.deepEqual(small, []);

  // Fertig übernimmt die angefangene Eingabe und zeigt wieder die Werkzeuge
  await page.tap('#measure');
  assert.equal(await page.isVisible('#tools-bar'), true);
  assert.equal(await page.isVisible('#measure-panel'), false);
  await page.tap('#measure');
  assert.ok((await list()).includes(`${was}=99 cm`));
});
