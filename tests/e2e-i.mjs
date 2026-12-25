// Browsertest: druckbares Heft des ganzen Projekts. Aufruf wie e2e-a.mjs
import assert from 'node:assert/strict';
import { run } from './e2e-helper.mjs';

await run('i', async ({ page, tap, settle, create, openPhoto, photo, out }) => {
  const at = (t) => page.waitForFunction((t) => !document.querySelector('#library-view').hidden && document.querySelector('#title').textContent.endsWith(t), t);
  await page.evaluate(() => Object.defineProperty(navigator, 'canShare', { value: undefined }));
  await create('Leeres Projekt');
  await page.tap('#export');
  await page.waitForSelector('dialog .choices button');
  assert.equal(await page.locator('dialog button', { hasText: 'Heft' }).count(), 0, 'ohne Fotos kein Heft');
  await page.keyboard.press('Escape');
  await page.waitForSelector('dialog', { state: 'detached' });
  await page.tap('#back'); await at('WoKabelHeft');

  await openPhoto();
  await page.tap('[data-tool=symbol]'); await page.tap('[data-symbol=junction]'); await tap(200, 300); await settle();
  await page.tap('[data-tool=cable]'); await tap(200, 300); await tap(600, 300); await tap(600, 700); await settle();
  await page.tap('#route-done');
  await page.fill('dialog input', 'NYM-J 3x1,5 Steckdosen'); await page.tap('dialog .primary');
  await page.waitForSelector('dialog', { state: 'detached' });
  await page.tap('#editor-back'); await at('Küche');
  await page.tap('#back'); await at('Testhaus');
  await create('Bad'); await page.tap('#back'); await at('Testhaus');
  await create('Schlafzimmer');
  await page.setInputFiles('#library-input', photo);
  await page.waitForSelector('#editor-view', { state: 'visible' });
  await page.waitForSelector('#busy', { state: 'hidden' });
  await page.tap('#editor-back'); await at('Schlafzimmer');
  await page.tap('#back'); await at('Testhaus');

  await page.tap('#export');
  await page.tap('dialog .choices button:has-text("Heft zum Drucken")');
  const button = page.locator('dialog button:visible', { hasText: 'Herunterladen' });
  await button.waitFor();
  const [d] = await Promise.all([page.waitForEvent('download'), button.tap()]);
  assert.match(d.suggestedFilename(), /^Testhaus_Heft_.*\.pdf$/);
  await d.saveAs(`${out}/i-heft.pdf`);
});
