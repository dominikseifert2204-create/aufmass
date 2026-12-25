import { measuresOf } from './measures';
import { SYMBOLS, type Shape } from './model';
import { formatLength, type Unit } from './units';

export interface LegendEntry {
  color: string;
  text: string;
}

export interface LegendGroup {
  title: string;
  entries: LegendEntry[];
}

/** Legende eines Fotos: Leitungen, Symbole und Maße. Leere Gruppen entfallen. */
export function legendOf(shapes: readonly Shape[], unit: Unit): LegendGroup[] {
  const cables = shapes
    .filter((s) => s.kind === 'cable')
    .map((s) => ({ color: s.color, text: s.info ? `${s.text}: ${s.info}` : `${s.text}: ohne Beschriftung` }));

  // Unbeschriftete gleiche Symbole einer Farbe werden gezählt.
  const symbols: LegendEntry[] = [];
  const counted = new Map<string, { entry: LegendEntry; name: string; n: number }>();
  for (const s of shapes) {
    if (s.kind !== 'symbol') continue;
    const name = SYMBOLS.find((x) => x.value === s.symbol)?.name ?? 'Symbol';
    if (s.text) {
      symbols.push({ color: s.color, text: `${name}: ${s.text}` });
      continue;
    }
    const key = `${name}|${s.color}`;
    const c = counted.get(key) ?? { entry: { color: s.color, text: '' }, name, n: 0 };
    if (c.n === 0) symbols.push(c.entry);
    c.n++;
    c.entry.text = `${c.name} (${c.n}×)`;
    counted.set(key, c);
  }

  const measures = measuresOf(shapes).map((s) => ({
    color: s.color,
    text: `${s.text}: ${s.mm === null ? 'nicht gemessen' : `${formatLength(s.mm, unit)} ${unit}`}`,
  }));
  return [
    { title: 'Leitungen', entries: cables },
    { title: 'Symbole', entries: symbols },
    { title: 'Maße', entries: measures },
  ].filter((g) => g.entries.length > 0);
}
