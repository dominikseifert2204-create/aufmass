import { expect, it } from 'vitest';
import { moveMeasure, nextEmpty } from '../src/measures';
import type { Shape } from '../src/model';
import { formatLength, parseLength } from '../src/units';

const p = { x: 0, y: 0 };
const m = (id: string, mm: number | null, kind: Shape['kind'] = 'measure'): Shape => ({ id, kind, color: '#000000', a: p, b: p, text: id, mm });

it('liest Eingaben mit Komma als Millimeter', () => {
  expect(parseLength('123,5', 'cm')).toBe(1235);
  expect(parseLength('2,0025', 'm')).toBe(2002.5);
  expect(parseLength('12,', 'mm')).toBe(12);
  expect(parseLength('1,1', 'cm')).toBe(11);
  for (const bad of ['', ',', '1.5', '1,2,3', 'abc']) expect(parseLength(bad, 'cm')).toBeNull();
});

it('Anzeige und Eingabe ergeben in jeder Einheit denselben Wert', () => {
  for (const unit of ['mm', 'cm', 'm'] as const) {
    for (const mm of [0.1, 7, 12.3, 1235, 2002.5, 99999.9]) {
      expect(parseLength(formatLength(mm, unit), unit)).toBe(mm);
    }
  }
  expect(formatLength(880, 'm')).toBe('0,88');
  expect(formatLength(12345, 'mm')).toBe('12345');
});

it('findet das nächste leere Maß und beginnt am Ende von vorn', () => {
  const s = [m('a', null), m('n', null, 'note'), m('b', 5), m('c', null)];
  expect(nextEmpty(s, null)).toBe('a');
  expect(nextEmpty(s, 'a')).toBe('c');
  expect(nextEmpty(s, 'c')).toBe('a');
  expect(nextEmpty([m('a', null)], 'a')).toBeNull();
  expect(nextEmpty([], null)).toBeNull();
});

it('ändert die Reihenfolge nur unter den Maßen', () => {
  const s = [m('a', 1), m('n', null, 'note'), m('b', 2)];
  expect(moveMeasure(s, 'b', -1).map((x) => x.id)).toEqual(['b', 'n', 'a']);
  expect(moveMeasure(s, 'a', -1)).toBe(s);
});
