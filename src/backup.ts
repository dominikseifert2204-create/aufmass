import { SYMBOLS, type Point, type Shape } from './model';

/** Inhalt von projekt.json in einer Sicherung. */
export interface Backup {
  format: 'aufmass';
  /** 2: mit Leitungen und Symbolen. Version 1 wird weiterhin gelesen. */
  version: 2;
  project: { name: string; created: number };
  rooms: {
    name: string;
    created: number;
    photos: BackupPhoto[];
  }[];
}

export interface BackupPhoto {
  name: string;
  created: number;
  rotation: number;
  shapes: Shape[];
  /** Pfad des Bilds in der ZIP-Datei. */
  file: string;
  type: string;
  thumb: string;
}

const invalid = () => new Error('Das ist keine gültige WoKabelHeft-Sicherung.');

function check(ok: boolean): asserts ok {
  if (!ok) throw invalid();
}

type Fields = Record<string, unknown>;

function fields(v: unknown): Fields {
  check(typeof v === 'object' && v !== null && !Array.isArray(v));
  return v as Fields;
}

function text(v: unknown, max: number): string {
  check(typeof v === 'string' && v.length <= max);
  return v;
}

function num(v: unknown, min: number, max: number): number {
  check(typeof v === 'number' && v >= min && v <= max);
  return v;
}

function list(v: unknown): unknown[] {
  check(Array.isArray(v));
  return v;
}

function point(v: unknown): Point {
  const p = fields(v);
  return { x: num(p.x, 0, 1), y: num(p.y, 0, 1) };
}

const KINDS = ['measure', 'arrow', 'rect', 'note', 'cable', 'symbol'] as const;

function shape(v: unknown): Shape {
  const s = fields(v);
  const kind = KINDS.find((k) => k === s.kind);
  const color = text(s.color, 7);
  check(kind !== undefined && /^#[0-9a-f]{6}$/i.test(color));
  const extra: Partial<Shape> = {};
  if (kind === 'cable') {
    extra.points = list(s.points).map(point);
    check(extra.points.length >= 2);
    extra.info = text(s.info ?? '', 1000);
  }
  if (kind === 'symbol') {
    const symbol = SYMBOLS.find((x) => x.value === s.symbol)?.value;
    check(symbol !== undefined);
    extra.symbol = symbol;
  }
  return {
    id: text(s.id, 64),
    kind,
    color,
    a: point(s.a),
    b: point(s.b),
    text: text(s.text, 1000),
    mm: s.mm === null ? null : num(s.mm, 0, 1e10),
    ...extra,
  };
}

const time = (v: unknown) => num(v, 0, 8e15);

/** Prüft jede Angabe, denn die Datei kann beschädigt oder von Hand geändert sein. */
export function parseBackup(json: string): Backup {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw invalid();
  }
  const b = fields(raw);
  check(b.format === 'aufmass');
  if (b.version !== 1 && b.version !== 2) {
    throw new Error('Diese Sicherung stammt aus einer neueren Version der App. Lade die App neu und versuche es noch einmal.');
  }
  const project = fields(b.project);
  return {
    format: 'aufmass',
    version: 2,
    project: { name: text(project.name, 200), created: time(project.created) },
    rooms: list(b.rooms).map((r) => {
      const room = fields(r);
      return {
        name: text(room.name, 200),
        created: time(room.created),
        photos: list(room.photos).map((f) => {
          const photo = fields(f);
          const type = text(photo.type, 40);
          const thumb = text(photo.thumb, 2_000_000);
          check(/^image\/(jpeg|png)$/.test(type) && /^data:image\/(jpeg|png);base64,[\w+/=]*$/.test(thumb));
          return {
            name: text(photo.name, 200),
            created: time(photo.created),
            rotation: Math.trunc(num(photo.rotation, 0, 3)),
            shapes: list(photo.shapes).map(shape),
            file: text(photo.file, 400),
            type,
            thumb,
          };
        }),
      };
    }),
  };
}
