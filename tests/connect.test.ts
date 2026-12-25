import { expect, it } from 'vitest';
import { join, jointsOf, magnet, moveConnected, straighten } from '../src/connect';
import { withPoints } from '../src/geometry';
import type { Point, Shape } from '../src/model';
import { layered } from '../src/render';

const p = (x: number, y: number): Point => ({ x, y });
const cable = (id: string, ...points: Point[]): Shape =>
  withPoints({ id, kind: 'cable', color: '#e5131d', a: p(0, 0), b: p(0, 0), text: id, mm: null }, points);
const box = (id: string, a: Point): Shape => ({ id, kind: 'symbol', symbol: 'junction', color: '#e5131d', a, b: a, text: '', mm: null });
const img = { w: 1000, h: 1000 };
const opts = { img, scale: 1, reach: { symbol: 30, point: 24, line: 18 }, symbols: true, skip: () => false };

it('Magnet: Symbol vor Punkt vor Strecke, außer Reichweite nichts', () => {
  const s = [cable('L1', p(0.1, 0.5), p(0.9, 0.5)), box('d', p(0.12, 0.51))];
  expect(magnet(s, p(0.11, 0.5), p(0.11, 0.5), opts)).toEqual(p(0.12, 0.51));
  expect(magnet(s, p(0.88, 0.51), p(0.88, 0.51), opts)).toEqual(p(0.9, 0.5));
  const on = magnet(s, p(0.5, 0.51), p(0.505, 0.51), opts)!;
  expect(on.x).toBeCloseTo(0.505);
  expect(on.y).toBe(0.5);
  expect(magnet(s, p(0.5, 0.6), p(0.5, 0.6), opts)).toBeNull();
});

it('Anschluss mitten auf einer Leitung ergibt einen gemeinsamen Punkt', () => {
  const at = p(0.5, 0.5);
  const s = join([cable('L1', p(0.1, 0.5), p(0.9, 0.5)), cable('L2', at, p(0.5, 0.9))], at, 'L2');
  expect(s[0]!.points).toEqual([p(0.1, 0.5), at, p(0.9, 0.5)]);
  expect(jointsOf(s).map((j) => j.p)).toEqual([at]);
  expect(jointsOf([...s, box('d', at)])).toEqual([]);
  expect(join(s, p(0.3, 0.51), 'L2')).toEqual(s);
});

it('Dose nimmt alle angeschlossenen Leitungen mit', () => {
  const d = box('d', p(0.5, 0.5));
  const s = [cable('L1', p(0.1, 0.5), d.a), cable('L2', p(0.2, 0.2), d.a, p(0.9, 0.9)), d];
  const to = p(0.6, 0.4);
  const r = moveConnected(s, d, { ...d, a: to, b: to }, -1);
  expect(r[0]!.b).toEqual(to);
  expect(r[1]!.points![1]).toEqual(to);
  expect(r[0]!.a).toEqual(s[0]!.a);
});

it('Leitungsende löst sich, Knick nimmt Anschlüsse mit, ganze Leitung bleibt angeschlossen', () => {
  const j = p(0.5, 0.5);
  const l1 = cable('L1', p(0.1, 0.5), j, p(0.9, 0.5));
  const l2 = cable('L2', j, p(0.5, 0.9));
  const to = p(0.6, 0.6);
  expect(moveConnected([l1, l2], l2, withPoints(l2, [to, l2.b]), 0)[0]).toEqual(l1);
  expect(moveConnected([l1, l2], l1, withPoints(l1, [l1.a, to, l1.b]), 1)[1]!.a).toEqual(to);
  const whole = moveConnected([l1, l2], l2, withPoints(l2, [to, p(0.6, 1)]), -1);
  expect(whole[1]!.points).toEqual([j, p(0.6, 1)]);
  expect(whole[0]).toEqual(l1);
});

it('letzter Knick rückt beim Anschließen gerade', () => {
  const pts = [p(0.1, 0.1), p(0.5, 0.1), p(0.51, 0.8)];
  expect(straighten(pts, [], 'L1', img)[1]).toEqual(p(0.51, 0.1));
  expect(straighten(pts, [box('d', p(0.5, 0.1))], 'L1', img)).toEqual(pts);
  expect(straighten([p(0.5, 0), p(0.5, 0.1), p(0.51, 0.8)], [], 'L1', img)[1]).toEqual(p(0.5, 0.1));
});

it('Symbole liegen immer vorne', () => {
  const m: Shape = { ...box('m', p(0, 0)), kind: 'measure' };
  expect(layered([box('d', p(0, 0)), m, cable('L1', p(0, 0), p(1, 1))]).map((s) => s.id)).toEqual(['L1', 'm', 'd']);
});

it('verschiedene Farben verbinden sich nicht direkt, wohl aber über eine Dose', () => {
  const at = p(0.5, 0.5);
  const red = cable('L1', p(0.1, 0.5), p(0.9, 0.5));
  const blue = { ...cable('L2', at, p(0.5, 0.9)), color: '#0a6cff' };
  expect(join([red, blue], at, 'L2')).toEqual([red, blue]);
  const old = [cable('L1', p(0.1, 0.5), at, p(0.9, 0.5)), blue];
  expect(jointsOf(old)).toEqual([]);
  const to = p(0.6, 0.6);
  expect(moveConnected(old, old[0]!, withPoints(old[0]!, [p(0.1, 0.5), to, p(0.9, 0.5)]), 1)[1]).toEqual(blue);
  const d = box('d', at);
  const viaBox = moveConnected([...old, d], d, { ...d, a: to, b: to }, -1);
  expect(viaBox[0]!.points![1]).toEqual(to);
  expect(viaBox[1]!.a).toEqual(to);
});
