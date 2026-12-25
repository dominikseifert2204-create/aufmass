// Browsertest Etappe e (Offline und Aktualisierung). Aufruf wie e2e-a.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { run } from './e2e-helper.mjs';

await run('e', async ({ page, ctx, drag, openPhoto, photo, out, server, override }) => {
  const url = page.url();
  await page.waitForFunction(() => document.querySelector('#storage').textContent.includes('. Offline bereit'));
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  assert.equal(await page.isVisible('#update'), false);
  assert.equal(await page.isVisible('#install'), false);
  const manifest = await page.evaluate(async () => (await fetch('manifest.webmanifest')).json());
  assert.equal(manifest.display, 'standalone');

  // Neue Version: wird angeboten und erst nach Antippen aktiv
  override['sw.js'] = (f) => String(f).replace(/aufmass-app-|(?<=PREFIX \+ ')\w+/g, (m) => (m.startsWith('aufmass') ? m : 'neu'));
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
  await page.waitForSelector('#update', { state: 'visible' });
  assert.equal((await page.evaluate(() => caches.keys())).length, 2);
  await Promise.all([page.waitForEvent('load'), page.tap('#update-now')]);
  await page.waitForFunction(async () => (await caches.keys()).join() === 'aufmass-app-neu');

  // Unpassende Dateien (Veröffentlichung läuft noch) werden abgelehnt, die alte Version bleibt
  override['sw.js'] = (f) => String(f).replace(/(?<=PREFIX \+ ')\w+/, 'gemischt');
  override['index.html'] = (f) => `${f}<!-- anders -->`;
  await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration()).update().catch(() => {}); });
  await page.waitForTimeout(500);
  assert.equal(await page.isVisible('#update'), false);

  // Flugmodus: Server aus, Netz aus, App neu öffnen und der komplette Ablauf
  server.closeAllConnections(); server.close();
  await ctx.setOffline(true);
  await page.goto(url);
  await openPhoto();
  for (const y of [300, 400, 500, 600, 700]) await drag([200, y], [600, y]);
  await page.tap('#measure');
  for (const v of ['1', '2,5', '30', '444', '5']) for (const k of [...v, 'OK']) await page.tap(`[data-key="${k}"]`);
  await page.close();
  const again = await ctx.newPage();
  await again.addInitScript(() => Object.defineProperty(navigator, 'canShare', { value: undefined }));
  await again.goto(url);
  await again.waitForSelector('#editor-view', { state: 'visible' });
  await again.tap('#measure');
  assert.deepEqual(await again.$$eval('#measure-list b', (bs) => bs.map((b) => b.textContent)), ['1 cm', '2,5 cm', '30 cm', '444 cm', '5 cm']);
  await again.tap('#share');
  const button = again.locator('dialog button:visible', { hasText: 'Herunterladen' });
  await button.waitFor();
  const [d] = await Promise.all([again.waitForEvent('download'), button.tap()]);
  await d.saveAs(`${out}/e-flugmodus.png`);
  assert.ok((await readFile(`${out}/e-flugmodus.png`)).length > 50_000);
  await again.tap('#editor-back');
  await again.waitForSelector('#library-view', { state: 'visible' });
  await again.evaluate(() => (document.querySelector('#install').hidden = false));
  await again.screenshot({ path: `${out}/e1-offline.png` });
}, [/integrity/i, /ERR_/, /Failed to (load|fetch|update)/]);
