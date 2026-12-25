export type Unit = 'mm' | 'cm' | 'm';

export const UNITS: Record<Unit, { mm: number; decimals: number; minDecimals: number }> = {
  mm: { mm: 1, decimals: 1, minDecimals: 0 },
  cm: { mm: 10, decimals: 2, minDecimals: 0 },
  m: { mm: 1000, decimals: 4, minDecimals: 2 },
};

/** Eingabetext mit Komma in Millimeter, auf 0,1 mm genau. null = keine gültige Zahl. */
export function parseLength(text: string, unit: Unit): number | null {
  if (!/^(\d+,?\d*|,\d+)$/.test(text)) return null;
  const mm = Number(text.replace(',', '.')) * UNITS[unit].mm;
  return Math.round(mm * 10) / 10;
}

export function formatLength(mm: number, unit: Unit): string {
  const { mm: factor, decimals, minDecimals } = UNITS[unit];
  return (mm / factor).toLocaleString('de-DE', {
    useGrouping: false,
    minimumFractionDigits: minDecimals,
    maximumFractionDigits: decimals,
  });
}
