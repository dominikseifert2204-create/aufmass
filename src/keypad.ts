import type { MeasurementSink, MeasurementSource, MeasurementTarget } from './measurement-source';
import { formatLength, parseLength, UNITS } from './units';

const KEYS = ['7', '8', '9', '4', '5', '6', '1', '2', '3', ',', '0', '⌫'];
const MAX_INTEGER_DIGITS = 6;

export class KeypadSource implements MeasurementSource {
  private sink: MeasurementSink | null = null;
  private current: MeasurementTarget | null = null;
  private entry = '';
  /** true, sobald getippt wurde; vorher ersetzt die erste Ziffer den alten Wert. */
  private dirty = false;
  private readonly buttons: HTMLButtonElement[] = [];

  constructor(root: HTMLElement) {
    for (const k of KEYS) this.addKey(root, k, k, k === '⌫' ? 'Letzte Ziffer löschen' : k);
    this.addKey(root, 'C', 'Leeren', 'Eingabe leeren').classList.add('danger');
    this.addKey(root, 'OK', 'OK', 'OK').classList.add('primary', 'wide');
  }

  private addKey(root: HTMLElement, key: string, label: string, aria: string): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.dataset.key = key;
    b.setAttribute('aria-label', aria);
    b.addEventListener('click', () => this.press(key));
    root.append(b);
    this.buttons.push(b);
    return b;
  }

  start(sink: MeasurementSink): void {
    this.sink = sink;
    document.addEventListener('keydown', this.onKey);
  }

  stop(): void {
    document.removeEventListener('keydown', this.onKey);
    this.target(null);
    this.sink = null;
  }

  target(target: MeasurementTarget | null): void {
    this.current = target;
    this.entry = target?.mm != null ? formatLength(target.mm, target.unit) : '';
    this.dirty = false;
    for (const b of this.buttons) b.disabled = !target;
    if (target) this.sink?.preview(this.entry);
  }

  flush(): void {
    if (!this.current || !this.dirty) return;
    this.dirty = false;
    if (this.entry === '') {
      this.sink?.value(null);
      return;
    }
    const mm = parseLength(this.entry, this.current.unit);
    // 0 ist kein Maß: Eingabe verwerfen, alter Wert bleibt.
    if (mm !== null && mm > 0) this.sink?.value(mm);
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog')) return;
    const key =
      e.key === 'Enter' ? 'OK' : e.key === 'Backspace' ? '⌫' : e.key === 'Delete' ? 'C' : e.key === '.' ? ',' : e.key;
    if (key !== 'OK' && key !== 'C' && !KEYS.includes(key)) return;
    e.preventDefault();
    this.press(key);
  };

  private press(key: string): void {
    if (!this.current || !this.sink) return;
    if (key === 'OK') {
      this.flush();
      this.sink.next();
      return;
    }
    if (key === 'C') this.entry = '';
    else if (key === '⌫') this.entry = this.entry.slice(0, -1);
    else this.entry = this.appended(this.dirty ? this.entry : '', key, this.current);
    this.dirty = true;
    this.sink.preview(this.entry);
  }

  private appended(entry: string, key: string, t: MeasurementTarget): string {
    if (key === ',') return entry.includes(',') ? entry : `${entry || '0'},`;
    const [int = '', dec] = entry.split(',');
    if (dec !== undefined) return dec.length < UNITS[t.unit].decimals ? entry + key : entry;
    if (int === '0') return key;
    return int.length < MAX_INTEGER_DIGITS ? entry + key : entry;
  }
}
