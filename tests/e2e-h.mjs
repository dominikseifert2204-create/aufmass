// Browsertest: Werkzeugleiste bleibt sichtbar, auch wenn das Gerät eine falsche Höhe meldet. Aufruf wie e2e-a.mjs
import assert from 'node:assert/strict';
import { run } from './e2e-helper.mjs';

await run('h', async ({ page, openPhoto, settle, out }) => {
  await openPhoto();
  const bottom = () => page.evaluate(() => document.querySelector('#tools-bar').getBoundingClientRect().bottom);
  // iPad: screen bleibt immer hochkant, nach dem Drehen wird noch die alte Höhe gemeldet
  await page.evaluate(() => {
    Object.defineProperty(screen, 'width', { value: 820 });
    Object.defineProperty(screen, 'height', { value: 1180 });
    window.wrong = 1180;
    Object.defineProperty(window, 'innerHeight', { get: () => window.wrong });
  });
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.waitForTimeout(1100);
  assert.equal(await bottom(), 820);
  await page.screenshot({ path: `${out}/h-quer.png` });
  await page.setViewportSize({ width: 820, height: 1180 });
  await settle();
  assert.equal(await bottom(), 1180);
  // Kleineres Fenster (mehrere Apps nebeneinander)
  await page.evaluate(() => { window.wrong = 700; });
  await page.setViewportSize({ width: 600, height: 700 });
  await settle();
  assert.equal(await bottom(), 700);
});
