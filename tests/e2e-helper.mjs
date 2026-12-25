import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

/** Liefert dist/ auf einem freien Port aus, damit Tests gleichzeitig laufen können. */
async function serve(override) {
  const dist = new URL('../dist/', import.meta.url);
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname.slice(1) || 'index.html';
    try {
      const file = await readFile(new URL(path, dist));
      const body = override[path]?.(file) ?? file;
      res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return server;
}

/** Startet die gebaute App in einem iPad-großen Browser und simuliert Finger. */
export async function run(name, test, expectedErrors = []) {
  const [photo, out] = process.argv.slice(2);
  /** Tests können ausgelieferte Dateien verändern: { Pfad: (Inhalt) => neuer Inhalt } */
  const override = {};
  const server = await serve(override);
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const errors = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 820, height: 1106 }, hasTouch: true, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto(`http://localhost:${server.address().port}/`);
    const cdp = await ctx.newCDPSession(page);
    const touch = (type, ...pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
    const tap = async (x, y) => { await touch('touchStart', [x, y]); await touch('touchEnd'); };
    const drag = async (a, b, shot) => {
      await touch('touchStart', a);
      for (let i = 1; i <= 8; i++) await touch('touchMove', [a[0] + ((b[0] - a[0]) * i) / 8, a[1] + ((b[1] - a[1]) * i) / 8]);
      if (shot) await page.screenshot({ path: `${out}/${shot}.png` });
      await touch('touchEnd');
    };
    const pixel = (x, y) => page.evaluate(([x, y]) => {
      const c = document.querySelector('#canvas'); const r = c.getBoundingClientRect(); const k = c.width / r.width;
      return [...c.getContext('2d').getImageData((x - r.left) * k, (y - r.top) * k, 1, 1).data].slice(0, 3);
    }, [x, y]);
    const settle = () => page.waitForTimeout(60);
    /** Legt über die Oberfläche etwas mit Namen an. */
    const create = async (name) => {
      await page.tap('#add');
      await page.fill('dialog input', name);
      await page.tap('dialog .primary');
      await page.waitForSelector('dialog', { state: 'detached' });
      await page.waitForFunction((n) => document.querySelector('#title').textContent.endsWith(n), name);
    };
    /** Neues Projekt mit Raum und einem geöffneten Foto. */
    const openPhoto = async () => {
      await create('Testhaus');
      await create('Küche');
      await page.setInputFiles('#library-input', photo);
      await page.waitForSelector('#editor-view', { state: 'visible' });
      await page.waitForSelector('#busy', { state: 'hidden' });
      await settle();
    };
    await test({ page, ctx, touch, tap, drag, pixel, settle, create, openPhoto, photo, out, server, override });
    assert.deepEqual(errors.filter((e) => !expectedErrors.some((x) => x.test(e))), []);
    console.log(`Etappe ${name}: alle Browserprüfungen bestanden`);
  } finally {
    await browser.close();
    server.close();
  }
}
