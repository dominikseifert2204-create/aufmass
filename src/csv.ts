import { measuresOf } from './measures';
import type { Shape } from './model';
import { formatLength, type Unit } from './units';

export interface CsvPhoto {
  project: string;
  room: string;
  photo: string;
  shapes: readonly Shape[];
}

function cell(text: string): string {
  // Excel würde Namen wie "=..." als Formel ausführen.
  const safe = /^[=+\-@\t]/.test(text) ? `'${text}` : text;
  return /[;"\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** Semikolon, Dezimalkomma und UTF-8-Kennung: öffnet sich in deutschem Excel direkt richtig. */
export function writeCsv(photos: CsvPhoto[], unit: Unit): Blob {
  const rows = [['Projekt', 'Raum', 'Foto', 'Nr.', 'Bezeichnung', 'Maß', 'Einheit']];
  for (const p of photos) {
    measuresOf(p.shapes).forEach((s, i) => {
      const value = s.mm === null ? '' : formatLength(s.mm, unit);
      rows.push([p.project, p.room, p.photo, String(i + 1), s.text, value, unit]);
    });
  }
  const text = rows.map((r) => r.map(cell).join(';')).join('\r\n');
  return new Blob([`\uFEFF${text}\r\n`], { type: 'text/csv' });
}
