// Browsertest: Bedienung auf Handy-Bildschirmen. Aufruf wie e2e-a.mjs
import assert from 'node:assert/strict';
import { run } from './e2e-helper.mjs';

await run('j', async ({ page, tap, drag, settle, openPhoto, out }) => {
  /** Kein Knopf außerhalb, keiner verdeckt einen anderen, Foto groß genug. */
  const check = async (name, minHeight) => {
    await settle();
    await page.screenshot({ path: `${out}/j-${name}.png` });
    const r = await page.evaluate(() => {
      const bs = [...document.querySelectorAll('button')].map((b) => ({ n: b.id || b.textContent, r: b.getBoundingClientRect(), b })).filter((x) => x.r.width);
      const c = document.querySelector('#canvas').getBoundingClientRect();
      const scroll = (b) => b.closest('#measure-list, #library-main');
      return {
        off: bs.filter((x) => !scroll(x.b) && (x.r.right > innerWidth + 1 || x.r.bottom > innerHeight + 1 || x.r.left < -1 || x.r.top < -1)).map((x) => x.n),
        wide: bs.filter((x) => x.b.scrollWidth > x.b.clientWidth + 1).map((x) => x.n),
        covered: bs.flatMap((x, i) => bs.slice(i + 1).filter((y) => x.r.left < y.r.right - 1 && y.r.left < x.r.right - 1 && x.r.top < y.r.bottom - 1 && y.r.top < x.r.bottom - 1).map((y) => `${x.n}/${y.n}`)),
        small: bs.filter((x) => x.r.width < 40 || x.r.height < 40).map((x) => x.n),
        height: c.height,
      };
    });
    assert.deepEqual({ off: r.off, wide: r.wide, covered: r.covered, small: r.small }, { off: [], wide: [], covered: [], small: [] }, name);
    assert.ok(r.height >= minHeight, `${name}: Foto nur ${r.height} hoch`);
  };
  const portrait = () => page.setViewportSize({ width: 360, height: 740 });
  const landscape = () => page.setViewportSize({ width: 740, height: 360 });
  await openPhoto();
  await portrait(); await check('hoch', 350);
  await page.tap('[data-tool=symbol]'); await check('hoch-symbol', 300);
  await page.tap('[data-tool=cable]'); await check('hoch-leitung', 300);
  await page.tap('[data-tool=measure]'); await settle();
  const c = await page.evaluate(() => { const r = document.querySelector('#canvas').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  await drag([c[0] - 60, c[1]], [c[0] + 60, c[1]]); await settle();
  await page.tap('#measure'); await check('hoch-messen', 200);
  await page.tap('#toggle-list'); await check('hoch-liste', 200); await page.tap('#toggle-list');
  await landscape(); await check('quer-messen', 280);
  await page.tap('#toggle-list'); await check('quer-liste', 280); await page.tap('#toggle-list');
  for (const k of ['8', '4', ',', '5', 'OK']) await page.tap(`[data-key="${k}"]`);
  await page.tap('#measure'); await check('quer', 220);
  await page.tap('[data-tool=symbol]'); await check('quer-symbol', 160);
  await portrait();
  await page.tap('#editor-back'); await page.waitForSelector('#library-view', { state: 'visible' });
  assert.match(await page.textContent('#items small'), /1 von 1/);
  await check('raum', 0);
  await page.tap('#back'); await settle(); await check('projekt', 0);
  await page.tap('#back'); await settle(); await check('start', 0);
  await landscape(); await check('start-quer', 0);
});
