/** Punkt relativ zum Bild: x und y jeweils 0..1. */
export interface Point {
  x: number;
  y: number;
}

export type ShapeKind = 'measure' | 'arrow' | 'rect' | 'note';

export interface Shape {
  id: string;
  kind: ShapeKind;
  color: string;
  a: Point;
  /** Bei Notizen gleich a. */
  b: Point;
  /** Bezeichnung einer Maßlinie (M1, M2 ...) oder Text einer Notiz. */
  text: string;
  /** Maß in Millimetern, null = noch leer. */
  mm: number | null;
}

/** Alles, was Rückgängig/Wiederholen umfasst. */
export interface Drawing {
  /** Vierteldrehungen im Uhrzeigersinn. */
  rotation: number;
  shapes: readonly Shape[];
}

export const COLORS = [
  { name: 'Rot', value: '#e5131d' },
  { name: 'Gelb', value: '#ffd400' },
  { name: 'Blau', value: '#0a6cff' },
  { name: 'Grün', value: '#00a03c' },
  { name: 'Weiß', value: '#ffffff' },
  { name: 'Schwarz', value: '#000000' },
] as const;

export function nextMeasureName(shapes: readonly Shape[]): string {
  let max = 0;
  for (const s of shapes) {
    const m = s.kind === 'measure' ? /^M(\d+)$/.exec(s.text) : null;
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `M${max + 1}`;
}
