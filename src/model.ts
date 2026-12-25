/** Punkt relativ zum Bild: x und y jeweils 0..1. */
export interface Point {
  x: number;
  y: number;
}

export type ShapeKind = 'measure' | 'arrow' | 'rect' | 'note' | 'cable' | 'symbol';

export const SYMBOLS = [
  { value: 'socket', name: 'Steckdose' },
  { value: 'switch', name: 'Schalter' },
  { value: 'junction', name: 'Abzweigdose' },
  { value: 'light', name: 'Lichtauslass' },
] as const;

export type SymbolKind = (typeof SYMBOLS)[number]['value'];

export interface Shape {
  id: string;
  kind: ShapeKind;
  color: string;
  a: Point;
  /** Bei Notizen und Symbolen gleich a, bei Leitungen der letzte Punkt. */
  b: Point;
  /** Bezeichnung (M1, L1 ...), Text einer Notiz oder Beschriftung eines Symbols. */
  text: string;
  /** Maß in Millimetern, null = noch leer. */
  mm: number | null;
  /** Nur Leitung: alle Punkte einschließlich a und b. */
  points?: Point[];
  /** Nur Leitung: Beschriftung, z. B. Kabeltyp und Ziel. */
  info?: string;
  /** Nur Symbol. */
  symbol?: SymbolKind;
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

/** Nächste freie Nummer: M1, M2 ... für Maße, L1, L2 ... für Leitungen. */
export function nextName(shapes: readonly Shape[], kind: 'measure' | 'cable'): string {
  const prefix = kind === 'measure' ? 'M' : 'L';
  let max = 0;
  for (const s of shapes) {
    if (s.kind !== kind || !s.text.startsWith(prefix)) continue;
    const digits = s.text.slice(1);
    if (/^\d+$/.test(digits)) max = Math.max(max, Number(digits));
  }
  return `${prefix}${max + 1}`;
}
