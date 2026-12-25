// Browsertest Version 1.3 (Leitungen verbinden, Symbole vorne). Aufruf wie e2e-a.mjs
import assert from 'node:assert/strict';
import { run } from './e2e-helper.mjs';

await run('g', async ({ page, tap, drag, touch, pixel, settle, openPhoto, out }) => {
  const shapes = () => page.evaluate(() => new Promise((res) => {
    const o = indexedDB.open('aufmass');
    o.onsuccess = () => { const r = o.result.transaction('photos').objectStore('photos').getAll(); r.onsuccess = () => { o.result.close(); res(r.result[0].shapes); }; };
  }));
  const get = async (name) => (await shapes()).find((s) => s.text === name || s.symbol === name);
  const done = async () => {
    await page.tap('#route-done');
    await page.waitForSelector('dialog');
    await page.tap('dialog .primary');
    await page.waitForSelector('dialog', { state: 'detached' });
    await settle();
  };
  await openPhoto();

  // Zwei Dosen setzen, dann ungenau angetippt verbinden
  await page.tap('[data-tool=symbol]');
  await page.tap('[data-symbol=junction]'); await tap(200, 300);
  await page.tap('[data-symbol=socket]'); await tap(600, 700); await settle();
  await page.tap('[data-tool=cable]');
  await page.tap('[aria-label=Blau]');
  await tap(212, 309); await tap(590, 303);
  await touch('touchStart', [611, 690]); await settle();
  await page.screenshot({ path: `${out}/g1-einrasten.png` });
  await touch('touchEnd'); await settle();
  let junction = await get('junction'); let socket = await get('socket'); let l1 = await get('L1');
  assert.deepEqual(l1.a, junction.a, 'Anfang an der Abzweigdose');
  assert.deepEqual(l1.b, socket.a, 'Ende an der Steckdose');
  assert.equal(l1.points.length, 3);
  assert.equal(l1.points[1].x, socket.a.x, 'Knick gerade gerückt');
  assert.equal(l1.points[1].y, junction.a.y);
  await done();

  // Symbol liegt vor der Leitung, obwohl es zuerst gezeichnet wurde
  const front = await pixel(600, 688);
  assert.ok(front.every((v) => v > 240), `Steckdose innen weiß: ${front}`);

  // Zweite Leitung mitten auf die erste: gemeinsamer Punkt
  await tap(300, 600); await tap(306, 308); await settle();
  l1 = await get('L1'); let l2 = await get('L2');
  assert.equal(l1.points.length, 4);
  assert.deepEqual(l2.b, l1.points[1]);
  assert.equal(l2.a.x, l2.b.x, 'bleibt senkrecht');
  await page.tap('#undo'); await settle();
  assert.equal((await get('L1')).points.length, 3, 'Rückgängig nimmt auch den Anschlusspunkt zurück');
  await tap(306, 308); await settle();
  await done();
  await page.screenshot({ path: `${out}/g2-verbunden.png` });

  // Abzweigdose verschieben nimmt die Leitung mit
  await page.tap('[data-tool=select]'); await settle();
  await drag([200, 300], [200, 420]); await settle();
  junction = await get('junction'); l1 = await get('L1');
  assert.deepEqual(l1.a, junction.a);
  assert.deepEqual(l1.b, socket.a, 'anderes Ende bleibt');

  // Leitung gewählt, Steckdose nur angetippt: Steckdose wird gewählt und nimmt das Ende mit
  await tap(...await mid(l1)); await settle();
  let at = await pos(socket.a);
  await tap(...at); await settle();
  await drag(at, [at[0] + 60, at[1] + 60]); await settle();
  socket = await get('socket'); l1 = await get('L1');
  assert.ok((await pos(socket.a))[0] > at[0] + 40, 'Steckdose verschoben');
  assert.deepEqual(l1.b, socket.a, 'nimmt das Ende mit');

  // Leitungsende lösen und wieder anschließen
  await tap(100, 950); await tap(...await mid(l1)); await settle();
  at = await pos(socket.a);
  await drag(at, [at[0] - 150, at[1] + 80]); await settle();
  l1 = await get('L1');
  assert.notDeepEqual(l1.b, socket.a, 'gelöst');
  assert.deepEqual((await get('socket')).a, socket.a, 'Steckdose bleibt');
  await drag(await pos(l1.b), [at[0] - 9, at[1] + 9]); await settle();
  assert.deepEqual((await get('L1')).b, socket.a, 'wieder angeschlossen');

  // Drehen erhält die Verbindungen; ohne Einrasten verbindet sich nichts
  await page.tap('#rotate'); await settle();
  l1 = await get('L1');
  assert.deepEqual(l1.b, (await get('socket')).a);
  assert.deepEqual((await get('L2')).b, l1.points[1]);
  await page.tap('#undo'); await settle();
  await page.tap('#snap'); await page.tap('[data-tool=cable]');
  await settle(); at = await pos(socket.a);
  await tap(at[0] + 5, at[1] + 8); await tap(at[0] + 5, at[1] + 90); await settle();
  assert.notDeepEqual((await get('L3')).a, socket.a);
  await page.screenshot({ path: `${out}/g3-ende.png` });

  // Andere Farbe: keine Verbindung mit der Leitung, aber mit der Dose
  await page.tap('#snap'); await page.tap('#route-done');
  await page.waitForSelector('dialog'); await page.tap('dialog .primary');
  await page.waitForSelector('dialog', { state: 'detached' }); await settle();
  await page.tap('[aria-label=Grün]');
  l1 = await get('L1'); const before = l1.points.length;
  const on = await mid(l1);
  await tap(on[0] - 120, on[1]); await tap(...on); await settle();
  assert.equal((await get('L1')).points.length, before, 'grün verbindet sich nicht mit blau');
  await page.tap('[aria-label=Blau]'); await settle();
  await page.tap('[aria-label=Grün]'); await settle();
  await tap(...await pos(socket.a)); await settle();
  assert.deepEqual((await get('L4')).b, socket.a, 'an der Dose schon');
  await page.screenshot({ path: `${out}/g4-farben.png` });

  async function pos(p) {
    return page.evaluate(({ x, y }) => {
      const r = document.querySelector('#canvas').getBoundingClientRect(); const k = Math.min(r.width / 2250, r.height / 3000);
      return [r.left + (r.width - 2250 * k) / 2 + x * 2250 * k, r.top + (r.height - 3000 * k) / 2 + y * 3000 * k];
    }, p);
  }
  /** Stelle im letzten Abschnitt, neben der Beschriftung. */
  async function mid(s) {
    const [a, b] = s.points.slice(-2);
    return pos({ x: a.x + (b.x - a.x) * 0.25, y: a.y + (b.y - a.y) * 0.25 });
  }
});
