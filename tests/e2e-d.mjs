// Browsertest Etappe d (Export und Sicherung). Aufruf wie e2e-a.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { run } from './e2e-helper.mjs';

await run('d', async ({ page, drag, settle, openPhoto, photo, out }) => {
  const titles = () => page.$$eval('#items b', (bs) => bs.map((b) => b.textContent));
  const at = (t) => page.waitForFunction((t) => !document.querySelector('#library-view').hidden && document.querySelector('#title').textContent.endsWith(t), t);
  const dialogDone = () => page.waitForSelector('dialog', { state: 'detached' });
  const choose = (label) => page.tap(`dialog .choices button:has-text("${label}")`);
  const save = async (file) => {
    const button = page.locator('dialog button:visible', { hasText: 'Herunterladen' });
    await button.waitFor();
    const [d] = await Promise.all([page.waitForEvent('download'), button.tap()]);
    await d.saveAs(`${out}/${file}`);
    await dialogDone();
    return d.suggestedFilename();
  };

  // Zunächst ohne Teilen-Menü (PC): Herunterladen
  await page.evaluate(() => Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true }));
  await openPhoto();
  for (const y of [300, 400, 500, 600, 700]) await drag([200, y], [600, y]);
  await page.tap('#measure');
  for (const v of ['101', '102,5', '103', '104']) { for (const k of [...v, 'OK']) await page.tap(`[data-key="${k}"]`); }
  await page.tap('[data-key="9"]');
  // PNG übernimmt auch die angefangene Eingabe
  await page.tap('#share');
  assert.match(await save('d-foto.png'), /^Testhaus_Küche_Foto 1_\d{4}-\d\d-\d\d\.png$/);
  await page.tap('#editor-back'); await at('Küche');
  await page.setInputFiles('#library-input', [photo, photo]);
  await page.waitForFunction(() => document.querySelectorAll('#items li').length === 3);
  await page.waitForSelector('#busy', { state: 'hidden' });

  await page.tap('#export');
  await page.screenshot({ path: `${out}/d1-export.png` });
  await choose('Alle Fotos als PDF');
  assert.match(await save('d-raum.pdf'), /^Testhaus_Küche_.*\.pdf$/);
  await page.tap('#export'); await choose('Maßliste');
  await save('d-raum.csv');
  const csv = (await readFile(`${out}/d-raum.csv`, 'utf8')).split('\r\n');
  assert.equal(csv[2], 'Testhaus;Küche;Foto 1;2;M2;102,5;cm');
  assert.equal(csv[5], 'Testhaus;Küche;Foto 1;5;M5;9;cm');

  // Erinnerung, bis gesichert wurde
  await page.tap('#back'); await at('Testhaus');
  assert.equal(await page.isVisible('#backup-now'), true);
  await page.screenshot({ path: `${out}/d2-erinnerung.png` });
  await page.tap('#backup-now');
  assert.match(await save('d-sicherung.zip'), /^WoKabelHeft-Sicherung_Testhaus_.*\.zip$/);
  await page.waitForSelector('#reminder', { state: 'hidden' });
  // Export-Menü des Projekts bietet Heft, Sicherung und Maßliste an
  await page.tap('#export');
  await page.waitForSelector('dialog .choices button');
  assert.equal(await page.locator('dialog .choices button').count(), 3);
  await page.tap('dialog .dialog-row button'); await dialogDone();

  // Nach einer Änderung kommt die Erinnerung wieder
  await page.tap('[aria-label="Küche: Umbenennen"]');
  await page.fill('dialog input', 'Küche neu');
  await page.tap('dialog .primary'); await dialogDone();
  await page.waitForSelector('#reminder', { state: 'visible' });

  await page.tap('#backup-now'); await save('d-zweite.zip');
  await page.waitForSelector('#reminder', { state: 'hidden' });
  await page.tap('#items .open'); await at('Küche neu');
  await page.tap('#items .open'); await page.waitForSelector('#editor-view', { state: 'visible' });
  await page.tap('#rotate');
  await page.tap('#editor-back'); await at('Küche neu'); await page.tap('#back'); await at('Testhaus');
  await page.waitForSelector('#reminder', { state: 'visible' });

  // Einspielen neben dem vorhandenen, danach auch nach dem Löschen
  await page.tap('#back'); await at('WoKabelHeft');
  await page.setInputFiles('#import-input', `${out}/d-sicherung.zip`);
  await at('Testhaus (eingespielt)');
  assert.equal(await page.isVisible('#reminder'), false);
  assert.equal(await page.textContent('#items small'), '3 Fotos, 5 von 5 Maßen');
  await page.tap('#back'); await at('WoKabelHeft');
  assert.deepEqual((await titles()).sort(), ['Testhaus', 'Testhaus (eingespielt)']);
  await page.screenshot({ path: `${out}/d3-projekte.png` });
  for (const t of ['Testhaus', 'Testhaus (eingespielt)']) {
    await page.tap(`[aria-label="${t}: Löschen"]`);
    await page.tap('dialog .danger'); await dialogDone(); await settle();
  }
  await page.setInputFiles('#import-input', `${out}/d-sicherung.zip`);
  await at('Testhaus');
  await page.tap('#items .open'); await at('Küche');
  assert.deepEqual(await titles(), ['Foto 1', 'Foto 2', 'Foto 3']);
  await page.tap('#items .open');
  await page.waitForSelector('#editor-view', { state: 'visible' });
  await page.tap('#measure');
  assert.deepEqual(await page.$$eval('#measure-list b', (bs) => bs.map((b) => b.textContent)), ['101 cm', '102,5 cm', '103 cm', '104 cm', '9 cm']);
  await page.tap('#share');
  await save('d-foto2.png');
  assert.ok((await readFile(`${out}/d-foto.png`)).equals(await readFile(`${out}/d-foto2.png`)), 'Bild nach dem Einspielen verändert');

  // Teilen-Menü: Abbruch lässt den Dialog offen, Erfolg schließt ihn
  await page.evaluate(() => {
    window.shared = [];
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async ({ files }) => {
      window.shared.push([files[0].name, files[0].type, navigator.userActivation.isActive]);
      if (window.shared.length === 1) throw new DOMException('x', 'AbortError');
    } });
  });
  await page.tap('#share');
  const share = page.locator('dialog button:visible', { hasText: 'Teilen' });
  await share.waitFor();
  await page.screenshot({ path: `${out}/d4-teilen.png` });
  await share.tap(); await settle();
  assert.equal(await share.isVisible(), true);
  await share.tap(); await dialogDone();
  const shared = await page.evaluate(() => window.shared);
  assert.equal(shared.length, 2);
  assert.equal(shared[1][1], 'image/png');
  assert.equal(shared[1][2], true);

  // Fremde oder beschädigte Dateien ändern nichts
  await page.tap('#editor-back'); await at('Küche'); await page.tap('#back'); await at('Testhaus'); await page.tap('#back'); await at('WoKabelHeft');
  const zip = await readFile(`${out}/d-sicherung.zip`);
  const bad = Buffer.from(zip); bad[Math.floor(bad.length / 2)] ^= 255;
  for (const [name, buffer] of [['fremd.zip', Buffer.from('kein zip')], ['kaputt.zip', bad]]) {
    await page.setInputFiles('#import-input', { name, mimeType: 'application/zip', buffer });
    await page.waitForSelector('#error', { state: 'visible' });
    assert.match(await page.textContent('#error-text'), /^Nicht eingespielt\. .+/);
    await page.tap('#error-close');
    assert.deepEqual(await titles(), ['Testhaus']);
  }
  const orphans = await page.evaluate(() => new Promise((res) => {
    const o = indexedDB.open('aufmass');
    o.onsuccess = () => { const r = o.result.transaction('images').objectStore('images').count(); r.onsuccess = () => { o.result.close(); res(r.result); }; };
  }));
  assert.equal(orphans, 3);
}, [/Error/]);
