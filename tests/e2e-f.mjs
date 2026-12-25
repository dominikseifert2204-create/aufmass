// Browsertest Version 1.1 (Leitungen, Symbole, Legende). Aufruf wie e2e-a.mjs
import assert from 'node:assert/strict';
import { run } from './e2e-helper.mjs';

await run('f', async ({ page, tap, drag, settle, openPhoto, out }) => {
  const shapes = () => page.evaluate(() => new Promise((res) => {
    const o = indexedDB.open('aufmass');
    o.onsuccess = () => { const r = o.result.transaction('photos').objectStore('photos').getAll(); r.onsuccess = () => { o.result.close(); res(r.result[0].shapes); }; };
  }));
  const answer = async (text) => {
    await page.fill('dialog input', text);
    await page.tap('dialog .primary');
    await page.waitForSelector('dialog', { state: 'detached' });
    await settle();
  };
  const at = (t) => page.waitForFunction((t) => !document.querySelector('#library-view').hidden && document.querySelector('#title').textContent.endsWith(t), t);
  await page.evaluate(() => Object.defineProperty(navigator, 'canShare', { value: undefined }));
  await openPhoto();

  // Leitung mit zwei Knicken, fast gerade getippt
  await page.tap('[data-tool=cable]'); await settle();
  assert.equal(await page.isDisabled('#route-done'), true);
  await tap(200, 200); await tap(604, 206);
  await settle();
  assert.equal((await shapes())[0].points.length, 2, 'schon ab dem zweiten Punkt gespeichert');
  await tap(598, 500); await tap(700, 505); await settle();
  let [c] = await shapes();
  assert.equal(c.points.length, 4);
  const [p0, p1, p2, p3] = c.points;
  assert.ok(p0.y === p1.y && p1.x === p2.x && p2.y === p3.y, 'rastet ein');
  assert.deepEqual(c.b, p3);

  // Rückgängig nimmt genau einen Punkt zurück, danach geht es weiter
  await page.tap('#undo'); await settle();
  assert.equal((await shapes())[0].points.length, 3);
  await tap(690, 500); await settle();
  assert.equal((await shapes())[0].points.length, 4);
  await page.screenshot({ path: `${out}/f1-leitung.png` });
  await page.tap('#route-done');
  await answer('NYM-J 3x1,5, Steckdosen Küche');
  [c] = await shapes();
  assert.equal(c.text, 'L1'); assert.equal(c.info, 'NYM-J 3x1,5, Steckdosen Küche');

  // Zweite Leitung; Werkzeugwechsel beendet sie ohne Verlust
  await page.tap('[aria-label=Blau]');
  await tap(200, 750); await tap(500, 750); await tap(500, 850);
  await page.tap('[data-tool=symbol]'); await settle();
  assert.deepEqual((await shapes()).map((s) => s.text), ['L1', 'L2']);

  // Symbole
  for (const [i, k] of ['socket', 'switch', 'junction', 'light', 'socket'].entries()) {
    await page.tap(`[data-symbol=${k}]`);
    await tap(200 + i * 110, 620);
  }
  await settle();
  assert.deepEqual((await shapes()).slice(2).map((s) => s.symbol), ['socket', 'switch', 'junction', 'light', 'socket']);

  // Symbol beschriften und verschieben, Knick verschieben
  await page.tap('[data-tool=select]'); await settle();
  await page.waitForTimeout(100);
  const pos = async (i, pt) => page.evaluate(({ x, y }) => {
    const r = document.querySelector('#canvas').getBoundingClientRect(); const s = Math.min(r.width / 2250, r.height / 3000);
    return [r.left + (r.width - 2250 * s) / 2 + x * 2250 * s, r.top + (r.height - 3000 * s) / 2 + y * 3000 * s];
  }, pt ?? (await shapes())[i].a);
  let s = await pos(3);
  await tap(...s);
  assert.equal(await page.textContent('#edit-text'), 'Beschriften');
  await page.tap('#edit-text'); await answer('Licht Flur');
  await drag(s, [s[0], s[1] + 60]); await settle();
  assert.ok((await pos(3))[1] > s[1] + 50, 'Symbol verschoben');
  const mid = (await shapes())[0].points;
  const line = await pos(0, { x: (mid[1].x + mid[2].x) / 2, y: mid[1].y + (mid[2].y - mid[1].y) * 0.15 });
  await tap(...line);
  const corner = await pos(0, mid[1]);
  await drag(corner, [corner[0] - 80, corner[1]]); await settle();
  [c] = await shapes();
  assert.ok(c.points[1].x < p1.x - 0.05, 'Knick verschoben');
  assert.deepEqual(c.points[0], mid[0]);

  // Maßlinie dazu, dann Export mit Legende
  await page.tap('[data-tool=measure]'); await settle();
  await page.tap('[aria-label=Rot]');
  await drag([150, 900], [150, 700]);
  await page.tap('#measure');
  for (const k of ['3', '0', 'OK']) await page.tap(`[data-key="${k}"]`);
  await page.tap('#measure'); await settle();
  await page.tap('[data-tool=cable]'); await settle();
  await page.screenshot({ path: `${out}/f2-fertig.png` });
  await page.tap('#editor-back'); await at('Küche');
  const saved = await shapes();

  const save = async (file) => {
    const button = page.locator('dialog button:visible', { hasText: 'Herunterladen' });
    await button.waitFor();
    const [d] = await Promise.all([page.waitForEvent('download'), button.tap()]);
    await d.saveAs(`${out}/${file}`);
    await page.waitForSelector('dialog', { state: 'detached' });
  };
  await page.tap('#export'); await page.tap('dialog .choices button:has-text("PDF")');
  await save('f-legende.pdf');

  // Sicherung enthält alles unverändert
  await page.tap('#back'); await at('Testhaus');
  await page.tap('#backup-now'); await save('f-sicherung.zip');
  await page.tap('#back'); await at('WoKabelHeft');
  await page.tap('[aria-label="Testhaus: Löschen"]'); await page.tap('dialog .danger');
  await page.waitForFunction(() => document.querySelectorAll('#items li').length === 0);
  await page.setInputFiles('#import-input', `${out}/f-sicherung.zip`); await at('Testhaus');
  assert.deepEqual(await shapes(), saved);

  // Alle Knöpfe im Querformat groß genug
  await page.tap('#items .open'); await at('Küche'); await page.tap('#items .open');
  await page.waitForSelector('#editor-view', { state: 'visible' });
  await page.tap('[data-tool=symbol]');
  await page.setViewportSize({ width: 1180, height: 690 }); await settle();
  await page.screenshot({ path: `${out}/f3-quer.png` });
  const small = await page.$$eval('button', (bs) => bs.map((b) => [b.id || b.textContent, b.getBoundingClientRect()]).filter(([, r]) => r.width && (r.width < 48 || r.height < 48)).map(([n]) => n));
  assert.deepEqual(small, []);
});
