import { expect, it } from 'vitest';
import { rotateShape, snapCorner, translate, withHandle } from '../src/geometry';
import { legendOf } from '../src/legend';
import type { Shape } from '../src/model';
import { writePdf } from '../src/pdf';
import { wrap } from '../src/render';

const cable: Shape = {
  id: 'c', kind: 'cable', color: '#e5131d', a: { x: 0.1, y: 0.1 }, b: { x: 0.6, y: 0.9 }, text: 'L1', mm: null, info: 'NYM-J 3x1,5',
  points: [{ x: 0.1, y: 0.1 }, { x: 0.6, y: 0.1 }, { x: 0.6, y: 0.9 }],
};
const symbol = (text: string): Shape => ({ ...cable, kind: 'symbol', text, symbol: 'socket', points: undefined as never });

it('Leitung: a und b folgen den Punkten, Verschieben bleibt im Bild', () => {
  expect(withHandle(cable, 0, { x: 0, y: 0.2 }).a).toEqual({ x: 0, y: 0.2 });
  expect(withHandle(cable, 1, { x: 0.5, y: 0 }).b).toEqual(cable.b);
  const m = translate(cable, 1, 1);
  expect(m.points![2]).toEqual(m.b);
  expect(Math.max(...m.points!.map((p) => p.x))).toBeCloseTo(1);
  let r = cable;
  for (let i = 0; i < 4; i++) r = rotateShape(r);
  r.points!.forEach((p, i) => expect(p.x).toBeCloseTo(cable.points![i]!.x));
});

it('Knick rastet an beiden Nachbarn ein', () => {
  const p = snapCorner({ x: 0.61, y: 0.11 }, [cable.a, cable.b], { w: 1000, h: 1000 });
  expect(p).toEqual({ x: 0.6, y: 0.1 });
});

it('bricht lange Beschriftungen um', () => {
  expect(wrap('NYM-J 3x1,5 Steckdosen Küche', 12)).toEqual(['NYM-J 3x1,5', 'Steckdosen', 'Küche']);
  expect(wrap('abcdefgh', 3)).toEqual(['abc', 'def', 'gh']);
  expect(wrap('', 5)).toEqual([]);
});

it('Legende zählt gleiche Symbole und nennt Leitungen und Maße', () => {
  const m: Shape = { ...cable, kind: 'measure', text: 'M1', mm: 1235 };
  expect(legendOf([cable, symbol(''), symbol('Herd'), symbol(''), m], 'cm')).toEqual([
    { title: 'Leitungen', entries: [{ color: '#e5131d', text: 'L1: NYM-J 3x1,5' }] },
    { title: 'Symbole', entries: [{ color: '#e5131d', text: 'Steckdose (2×)' }, { color: '#e5131d', text: 'Steckdose: Herd' }] },
    { title: 'Maße', entries: [{ color: '#e5131d', text: 'M1: 123,5 cm' }] },
  ]);
  expect(legendOf([], 'cm')).toEqual([]);
});

it('sehr lange Legenden laufen auf weiteren Seiten weiter', async () => {
  const entries = Array.from({ length: 150 }, (_, i) => ({ color: '#0a6cff', text: `L${i + 1}: ${'Leitung '.repeat(8)}` }));
  const text = await writePdf([{ title: 'T', jpeg: new Uint8Array(1), width: 3, height: 4, legend: [{ title: 'Leitungen', entries }] }]).text();
  expect(text).toMatch(/\/Count [4-6] /);
  for (const n of [1, 75, 150]) expect(text).toContain([...`L${n}:`].map((c) => c.charCodeAt(0).toString(16)).join(''));
});
