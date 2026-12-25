import type { Shape } from './model';

export const measuresOf = (shapes: readonly Shape[]) => shapes.filter((s) => s.kind === 'measure');

/** Nächstes leeres Maß nach currentId, am Ende geht es von vorn weiter. */
export function nextEmpty(shapes: readonly Shape[], currentId: string | null): string | null {
  const list = measuresOf(shapes);
  const start = list.findIndex((s) => s.id === currentId);
  for (let i = 1; i <= list.length; i++) {
    const s = list[(start + i) % list.length]!;
    if (s.mm === null && s.id !== currentId) return s.id;
  }
  return null;
}

/** Tauscht ein Maß mit seinem Nachbarn in der Messreihenfolge. */
export function moveMeasure(shapes: readonly Shape[], id: string, step: -1 | 1): readonly Shape[] {
  const list = measuresOf(shapes);
  const a = list.findIndex((s) => s.id === id);
  const first = list[a];
  const second = list[a + step];
  if (!first || !second) return shapes;
  return shapes.map((s) => (s === first ? second : s === second ? first : s));
}
