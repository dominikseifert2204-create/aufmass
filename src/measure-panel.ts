import type { Editor } from './editor';
import type { MeasurementSource } from './measurement-source';
import { measuresOf, moveMeasure, nextEmpty } from './measures';
import { formatLength, UNITS, type Unit } from './units';

const UNIT_KEY = 'aufmass.einheit';

function loadUnit(): Unit {
  const v = localStorage.getItem(UNIT_KEY);
  return v !== null && v in UNITS ? (v as Unit) : 'cm';
}

function find(root: HTMLElement, selector: string): HTMLElement {
  const e = root.querySelector<HTMLElement>(selector);
  if (!e) throw new Error(`Element fehlt: ${selector}`);
  return e;
}

/** Messmodus: führt durch die Maße und verbindet Editor und Messquelle. */
export class MeasurePanel {
  private readonly name: HTMLElement;
  private readonly entry: HTMLElement;
  private readonly progress: HTMLElement;
  private readonly list: HTMLElement;
  private readonly toggle: HTMLElement;
  private readonly unitButtons: HTMLButtonElement[];
  /** Stand, den die Messquelle zuletzt erhalten hat. */
  private shown = '';

  constructor(
    private readonly root: HTMLElement,
    private readonly editor: Editor,
    private readonly source: MeasurementSource,
  ) {
    this.name = find(root, '#active-name');
    this.entry = find(root, '#entry');
    this.progress = find(root, '#progress');
    this.list = find(root, '#measure-list');
    this.toggle = find(root, '#toggle-list');
    this.toggle.addEventListener('click', () => this.showList(!root.classList.contains('show-list')));
    editor.unit = loadUnit();
    this.unitButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-unit]')];
    for (const b of this.unitButtons) {
      b.addEventListener('click', () => this.setUnit(b.dataset.unit as Unit));
    }
    find(root, '#skip').addEventListener('click', () => this.next());
    editor.onPickMeasure = (id) => this.activate(id);
  }

  get open(): boolean {
    return this.editor.measuring;
  }

  start(): void {
    if (this.open || measuresOf(this.editor.shapes).length === 0) return;
    this.shown = '';
    this.showList(false);
    this.source.start({
      preview: (text) => {
        this.editor.preview = text;
        this.entry.textContent = `${text || '–'} ${this.editor.unit}`;
      },
      value: (mm) => {
        if (this.editor.activeId) this.editor.setMeasure(this.editor.activeId, mm);
      },
      next: () => this.next(),
    });
    this.editor.setMeasuring(true);
    this.activate(nextEmpty(this.editor.shapes, null));
  }

  stop(): void {
    if (!this.open) return;
    this.source.flush();
    this.source.stop();
    this.editor.setMeasuring(false);
  }

  /** Angefangene Eingabe sichern, z. B. bevor Rückgängig ausgeführt wird. */
  flush(): void {
    if (this.open) this.source.flush();
  }

  /** Im Querformat ist entweder die Liste oder der Ziffernblock zu sehen. */
  private showList(on: boolean): void {
    this.root.classList.toggle('show-list', on);
    this.toggle.textContent = on ? 'Zurück zum Ziffernblock' : 'Liste und Reihenfolge';
    if (on) this.scrollToActive();
  }

  private scrollToActive(): void {
    this.list.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' });
  }

  private next(): void {
    this.source.flush();
    this.activate(nextEmpty(this.editor.shapes, this.editor.activeId));
  }

  private activate(id: string | null): void {
    this.source.flush();
    this.editor.setActive(id);
    this.scrollToActive();
  }

  private setUnit(unit: Unit): void {
    this.source.flush();
    this.editor.setUnit(unit);
    localStorage.setItem(UNIT_KEY, unit);
  }

  /** Nach jeder Änderung im Editor aufrufen. */
  update(): void {
    this.root.hidden = !this.open;
    if (!this.open) return;
    const { shapes, unit, activeId } = this.editor;
    const list = measuresOf(shapes);
    if (list.length === 0) {
      this.stop();
      return;
    }
    const active = list.find((s) => s.id === activeId) ?? null;
    const done = list.filter((s) => s.mm !== null).length;
    this.progress.textContent = `${done} von ${list.length} Maßen eingetragen`;
    for (const b of this.unitButtons) {
      b.setAttribute('aria-pressed', String(b.dataset.unit === unit));
    }

    const key = active ? `${active.id}|${active.mm}|${unit}` : '-';
    if (key !== this.shown) {
      this.shown = key;
      this.source.target(active ? { mm: active.mm, unit } : null);
    }
    this.name.textContent =
      active?.text ?? (done === list.length ? 'Alle Maße eingetragen' : 'Kein Feld aktiv');
    if (!active) this.entry.textContent = done === list.length ? '✓' : '';

    this.list.replaceChildren(
      ...list.map((s, i) => {
        const li = document.createElement('li');
        li.setAttribute('aria-current', String(s === active));
        const pick = document.createElement('button');
        pick.type = 'button';
        pick.className = 'pick';
        const label = document.createElement('span');
        label.textContent = s.text;
        const value = document.createElement('b');
        value.textContent = s.mm === null ? '–' : `${formatLength(s.mm, unit)} ${unit}`;
        pick.append(label, value);
        pick.addEventListener('click', () => {
          this.activate(s.id);
          this.showList(false);
        });
        li.append(pick, this.mover(s.id, -1, i === 0), this.mover(s.id, 1, i === list.length - 1));
        return li;
      }),
    );
  }

  private mover(id: string, step: -1 | 1, disabled: boolean): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = step < 0 ? '▲' : '▼';
    b.setAttribute('aria-label', step < 0 ? 'Früher messen' : 'Später messen');
    b.disabled = disabled;
    b.addEventListener('click', () => {
      this.source.flush();
      this.editor.setShapes(moveMeasure(this.editor.shapes, id, step));
    });
    return b;
  }
}
