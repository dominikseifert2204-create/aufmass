import type { Unit } from './units';

/** Das Feld, das gerade gemessen wird. */
export interface MeasurementTarget {
  mm: number | null;
  unit: Unit;
}

/** Empfänger der Messwerte. Geschrieben wird immer in das aktive Feld. */
export interface MeasurementSink {
  /** Zwischenstand der Eingabe, wird nur angezeigt. */
  preview(text: string): void;
  /** Wert in Millimetern übernehmen, null leert das Feld. */
  value(mm: number | null): void;
  /** Zum nächsten leeren Feld springen. */
  next(): void;
}

/**
 * Quelle für Messwerte. Version 1 kennt nur den Ziffernblock. Ein anderes Gerät
 * würde value(mm) und danach next() aufrufen.
 */
export interface MeasurementSource {
  start(sink: MeasurementSink): void;
  /** Neues aktives Feld; null = keines aktiv. */
  target(target: MeasurementTarget | null): void;
  /** Angefangene Eingabe übernehmen, bevor Feld oder Einheit wechselt. */
  flush(): void;
  stop(): void;
}
