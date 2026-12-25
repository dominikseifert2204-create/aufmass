import { describe, expect, it } from 'vitest';
import {
  clampViewport, fitViewport, rotateShape, snapPoint, toImage, toScreen, translate, withHandle, zoomAt,
} from '../src/geometry';
import { History } from '../src/history';
import { nextName, type Shape } from '../src/model';
import { scaledSize } from '../src/photo';

const img = { w: 3000, h: 2000 };
const view = { w: 820, h: 900 };
const shape = (o: Partial<Shape> = {}): Shape => ({
  id: '1', kind: 'measure', color: '#e5131d', a: { x: 0.2, y: 0.3 }, b: { x: 0.6, y: 0.3 }, text: 'M1', mm: null, ...o,
});

describe('Einrasten', () => {
  it('rastet fast waagerecht und fast senkrecht ein', () => {
    expect(snapPoint({ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.52 }, img)).toEqual({ x: 0.9, y: 0.5 });
    expect(snapPoint({ x: 0.5, y: 0.1 }, { x: 0.51, y: 0.9 }, img)).toEqual({ x: 0.5, y: 0.9 });
  });
  it('lässt schräge Linien unverändert', () => {
    expect(snapPoint({ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.5 }, img)).toEqual({ x: 0.5, y: 0.5 });
  });
});

describe('Ansicht', () => {
  it('rechnet Koordinaten verlustfrei hin und zurück', () => {
    const v = zoomAt(fitViewport(img, view), 3, { x: 400, y: 450 }, { x: 380, y: 430 }, img, view);
    const p = toImage(toScreen({ x: 0.37, y: 0.61 }, img, v), img, v);
    expect(p.x).toBeCloseTo(0.37, 10);
    expect(p.y).toBeCloseTo(0.61, 10);
  });
  it('hält beim Zoomen den Punkt unter den Fingern fest', () => {
    const v0 = fitViewport(img, view);
    const f = { x: 400, y: 450 };
    const before = toImage(f, img, v0);
    const after = toImage(f, img, zoomAt(v0, 4, f, f, img, view));
    expect(after.x).toBeCloseTo(before.x, 10);
    expect(after.y).toBeCloseTo(before.y, 10);
  });
  it('zoomt nie kleiner als das ganze Bild', () => {
    expect(clampViewport({ s: 0.001, tx: 9999, ty: 0 }, img, view)).toEqual(fitViewport(img, view));
  });
});

describe('Formen', () => {
  it('bleiben beim Verschieben im Bild und behalten ihre Länge', () => {
    const s = translate(shape(), 0.9, -0.9);
    expect(s.b.x).toBeCloseTo(1);
    expect(s.b.x - s.a.x).toBeCloseTo(0.4);
    expect(s.a.y).toBeCloseTo(0);
  });
  it('sind nach vier Drehungen wieder am Ausgangspunkt', () => {
    let s = shape();
    for (let i = 0; i < 4; i++) s = rotateShape(s);
    expect(s.a.x).toBeCloseTo(0.2);
    expect(s.a.y).toBeCloseTo(0.3);
  });
  it('Rechteckecken lassen die gegenüberliegende Ecke stehen', () => {
    const r = shape({ kind: 'rect', a: { x: 0.1, y: 0.1 }, b: { x: 0.5, y: 0.5 } });
    expect(withHandle(r, 2, { x: 0.2, y: 0.6 })).toMatchObject({ a: { x: 0.2, y: 0.1 }, b: { x: 0.5, y: 0.6 } });
    expect(withHandle(r, 3, { x: 0.7, y: 0.05 })).toMatchObject({ a: { x: 0.1, y: 0.05 }, b: { x: 0.7, y: 0.5 } });
  });
  it('werden fortlaufend benannt', () => {
    expect(nextName([], 'measure')).toBe('M1');
    expect(nextName([shape({ text: 'M4' }), shape({ text: 'Fenster' })], 'measure')).toBe('M5');
  });
});

it('verkleinert nur große Fotos', () => {
  expect(scaledSize(4032, 3024)).toEqual({ w: 3000, h: 2250 });
  expect(scaledSize(800, 600)).toEqual({ w: 800, h: 600 });
});

it('Rückgängig und Wiederholen', () => {
  const h = new History(1);
  h.commit(2);
  h.commit(3);
  h.undo();
  expect(h.present).toBe(2);
  h.redo();
  expect(h.present).toBe(3);
  h.undo();
  h.commit(9);
  expect(h.canRedo).toBe(false);
});
