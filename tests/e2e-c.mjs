// Browsertest Etappe c (Projekte und Speichern). Aufruf wie e2e-a.mjs
import assert from 'node:assert/strict';
import { run } from './e2e-helper.mjs';

await run('c', async ({ page, ctx, drag, settle, create, openPhoto, photo, out }) => {
  const type = async (keys, p = page) => { for (const k of keys) await p.tap(`[data-key="${k}"]`); };
  const values = (p) => p.$$eval('#measure-list .pick b', (bs) => bs.map((b) => b.textContent));
  const titles = () => page.$$eval('#items b', (bs) => bs.map((b) => b.textContent));
  const dialogDone = () => page.waitForSelector('dialog', { state: 'detached' });
  const counts = () => page.evaluate(() => new Promise((res) => {
    const o = indexedDB.open('aufmass');
    o.onsuccess = () => {
      const names = [...o.result.objectStoreNames]; const t = o.result.transaction(names); const n = {};
      for (const s of names) t.objectStore(s).count().onsuccess = (e) => (n[s] = e.target.result);
      t.oncomplete = () => { o.result.close(); res(n); };
    };
  }));
  const back = async (sel, title) => {
    await page.tap(sel);
    await page.waitForFunction((t) => !document.querySelector('#library-view').hidden && document.querySelector('#title').textContent.endsWith(t), title);
  };

  // Leerer Start
  await page.waitForSelector('#library-view', { state: 'visible' });
  assert.match(await page.textContent('#empty'), /Noch kein Projekt/);

  // 5 Linien, 4 Maße bestätigt, das fünfte nur angefangen
  await openPhoto();
  for (const y of [300, 400, 500, 600, 700]) await drag([200, y], [600, y]);
  await page.tap('#measure');
  for (const v of ['101', '102,5', '103', '104']) { await type(v); await type(['OK']); }
  await type('105');
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));

  // App schließen und neu öffnen: gleiches Foto, alle Maße
  const url = page.url();
  await settle();
  const again = await ctx.newPage();
  await page.goto('about:blank');
  await again.goto(url);
  await again.waitForSelector('#editor-view', { state: 'visible' });
  await again.tap('#measure');
  assert.deepEqual(await values(again), ['101 cm', '102,5 cm', '103 cm', '104 cm', '105 cm']);
  await again.screenshot({ path: `${out}/c1-wieder-offen.png` });

  // Dauerhafter Speicher wird bei jedem Start mit Projekten angefragt
  await again.addInitScript(() => {
    window.asked = 0;
    const { persist } = StorageManager.prototype;
    StorageManager.prototype.persist = function () { window.asked++; return persist.call(this); };
  });
  await again.reload();
  await again.waitForFunction(() => window.asked === 1);
  await again.waitForSelector('#editor-view', { state: 'visible' });
  await again.tap('#measure');

  // Rückgängig und Drehen werden ebenfalls gespeichert
  await again.tap('#measure');
  await again.tap('#rotate');
  await again.waitForTimeout(100);
  await again.reload();
  await again.waitForSelector('#editor-view', { state: 'visible' });
  const rotation = await again.evaluate(() => new Promise((res) => {
    const o = indexedDB.open('aufmass');
    o.onsuccess = () => { const r = o.result.transaction('photos').objectStore('photos').getAll(); r.onsuccess = () => { o.result.close(); res(r.result.map((p) => p.rotation)); }; };
  }));
  assert.deepEqual(rotation, [1]);
  await again.close();

  // Übersicht: Vorschau, mehrere Fotos auf einmal
  await page.goto(url);
  await page.waitForSelector('#editor-view', { state: 'visible' });
  await back('#editor-back', 'Küche');
  assert.deepEqual(await titles(), ['Foto 1']);
  assert.equal(await page.textContent('#items small'), '5 von 5 Maßen');
  await page.setInputFiles('#library-input', [photo, photo]);
  await page.waitForFunction(() => document.querySelectorAll('#items li').length === 3);
  await page.waitForSelector('#busy', { state: 'hidden' });
  assert.deepEqual(await titles(), ['Foto 1', 'Foto 2', 'Foto 3']);

  // Umbenennen
  await page.tap('[aria-label="Foto 2: Umbenennen"]');
  await page.fill('dialog input', 'Fensterwand');
  await page.tap('dialog .primary'); await dialogDone(); await settle();
  assert.deepEqual(await titles(), ['Foto 1', 'Fensterwand', 'Foto 3']);
  await page.screenshot({ path: `${out}/c2-fotos.png` });

  // Löschen: Abbrechen behält, Bestätigen entfernt
  await page.tap('[aria-label="Foto 3: Löschen"]');
  await page.tap('dialog button:not(.danger)'); await dialogDone();
  assert.equal((await titles()).length, 3);
  await page.tap('[aria-label="Foto 3: Löschen"]');
  await page.tap('dialog .danger'); await dialogDone();
  await page.waitForFunction(() => document.querySelectorAll('#items li').length === 2);

  // Zweites Projekt bleibt beim Löschen des ersten unberührt
  await back('#back', 'Testhaus');
  assert.equal(await page.textContent('#items small'), '2 Fotos, 5 von 5 Maßen');
  await back('#back', 'WoKabelHeft');
  await create('Garage'); await create('Werkstatt');
  await page.setInputFiles('#library-input', photo);
  await page.waitForSelector('#editor-view', { state: 'visible' });
  await back('#editor-back', 'Werkstatt'); await back('#back', 'Garage'); await back('#back', 'WoKabelHeft');
  assert.deepEqual(await titles(), ['Garage', 'Testhaus']);
  await page.screenshot({ path: `${out}/c3-projekte.png` });
  assert.deepEqual(await counts(), { projects: 2, rooms: 2, photos: 3, images: 3, thumbs: 3 });
  await page.tap('[aria-label="Testhaus: Löschen"]');
  await page.screenshot({ path: `${out}/c4-loeschen.png` });
  await page.tap('dialog .danger'); await dialogDone();
  await page.waitForFunction(() => document.querySelectorAll('#items li').length === 1);
  assert.deepEqual(await counts(), { projects: 1, rooms: 1, photos: 1, images: 1, thumbs: 1 });

  // Unlesbare Datei: verständliche Meldung, nichts gespeichert
  await page.tap('#items .open'); await page.waitForFunction(() => document.querySelector('#title').textContent === 'Garage');
  await page.tap('#items .open'); await page.waitForFunction(() => document.querySelector('#title').textContent.endsWith('Werkstatt'));
  await page.setInputFiles('#library-input', { name: 'kaputt.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('kein Bild') });
  await page.waitForSelector('#error', { state: 'visible' });
  assert.match(await page.textContent('#error-text'), /kaputt\.jpg/);
  assert.equal((await counts()).photos, 1);
}, [/EncodingError/]);
