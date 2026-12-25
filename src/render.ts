import { dist, distToSegment, handlesOf } from './geometry';
import type { Point, Shape } from './model';
import { formatLength, type Unit } from './units';

/** Rechnet einen Bildpunkt (0..1) in Zielkoordinaten um. */
export type Project = (p: Point) => Point;

/**
 * Alle Größen sind Vielfache von u. Für den Export ist u = längste Bildkante / 1000,
 * auf dem Bildschirm bleibt u beim Zoomen gleich, damit Linien nichts verdecken.
 */
const STROKE = 3.5;
const TICK = 13;
const FONT = 26;
const FONT_FAMILY = '-apple-system, "Segoe UI", Roboto, sans-serif';

export interface RenderStyle {
  u: number;
  unit: Unit;
  /** Feld, das gerade gemessen wird, mit der laufenden Eingabe. */
  active?: { id: string; text: string } | undefined;
}

interface Row {
  text: string;
  size: number;
  color: string;
}

interface Box {
  cx: number;
  cy: number;
  w: number;
  h: number;
  rows: Row[];
}

const NAME_FONT = 17;
const LINE = 1.25;

export function contrastOf(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const lum = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return lum > 140 ? '#000000' : '#ffffff';
}

function setFont(ctx: CanvasRenderingContext2D, px: number): void {
  ctx.font = `600 ${px}px ${FONT_FAMILY}`;
}

function rowsOf(s: Shape, style: RenderStyle): Row[] {
  if (s.kind === 'note') {
    const color = contrastOf(s.color);
    return s.text.split('\n').map((text) => ({ text, size: FONT, color }));
  }
  const active = style.active?.id === s.id;
  const value = active
    ? `${style.active!.text || '…'} ${style.unit}`
    : s.mm === null
      ? null
      : `${formatLength(s.mm, style.unit)} ${style.unit}`;
  // Leeres Maßfeld: nur die Bezeichnung, bewusst grau.
  if (value === null) return [{ text: s.text, size: FONT, color: '#767676' }];
  return [
    { text: s.text, size: NAME_FONT, color: active ? '#000000' : '#555555' },
    { text: value, size: FONT, color: '#000000' },
  ];
}

function labelBox(ctx: CanvasRenderingContext2D, s: Shape, a: Point, b: Point, style: RenderStyle): Box {
  const { u } = style;
  const rows = rowsOf(s, style);
  let textW = 0;
  let h = 10 * u;
  for (const r of rows) {
    setFont(ctx, r.size * u);
    textW = Math.max(textW, ctx.measureText(r.text).width);
    h += r.size * LINE * u;
  }
  if (s.kind === 'note') {
    const w = textW + 20 * u;
    return { cx: a.x + w / 2, cy: a.y + h / 2, w, h, rows };
  }
  const w = Math.max(textW + 20 * u, 74 * u);
  let cx = (a.x + b.x) / 2;
  let cy = (a.y + b.y) / 2;
  const len = dist(a, b);
  if (len > 0) {
    // Kurze Linien würden vom Maßfeld verdeckt: dann das Feld daneben setzen.
    const dx = Math.abs(b.x - a.x) / len;
    const dy = Math.abs(b.y - a.y) / len;
    const covered = Math.min(dx > 0 ? w / dx : Infinity, dy > 0 ? h / dy : Infinity);
    if (len < covered + 2 * TICK * u) {
      if (dx >= dy) cy -= h / 2 + (TICK + 6) * u + (dy * len) / 2;
      else cx += w / 2 + (TICK + 6) * u + (dx * len) / 2;
    }
  }
  return { cx, cy, w, h, rows };
}

function strokePath(ctx: CanvasRenderingContext2D, color: string, u: number, path: () => void) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [style, width] of [
    [contrastOf(color), STROKE + 2.5],
    [color, STROKE],
  ] as const) {
    ctx.strokeStyle = style;
    ctx.lineWidth = width * u;
    ctx.beginPath();
    path();
    ctx.stroke();
  }
}

function drawBox(ctx: CanvasRenderingContext2D, s: Shape, box: Box, style: RenderStyle): void {
  const { u } = style;
  const active = style.active?.id === s.id;
  const note = s.kind === 'note';
  ctx.beginPath();
  ctx.roundRect(box.cx - box.w / 2, box.cy - box.h / 2, box.w, box.h, 6 * u);
  ctx.fillStyle = note ? s.color : active ? '#ffd400' : '#ffffff';
  ctx.fill();
  ctx.lineWidth = (active ? 5 : 3) * u;
  ctx.strokeStyle = active ? '#000000' : note ? contrastOf(s.color) : s.color === '#ffffff' ? '#000000' : s.color;
  ctx.stroke();
  ctx.textBaseline = 'middle';
  ctx.textAlign = note ? 'left' : 'center';
  const x = note ? box.cx - box.w / 2 + 10 * u : box.cx;
  let y = box.cy - box.h / 2 + 5 * u;
  for (const r of box.rows) {
    const lineH = r.size * LINE * u;
    setFont(ctx, r.size * u);
    ctx.fillStyle = r.color;
    ctx.fillText(r.text, x, y + lineH / 2);
    y += lineH;
  }
}

export function drawShape(
  ctx: CanvasRenderingContext2D,
  s: Shape,
  project: Project,
  style: RenderStyle,
): void {
  const { u } = style;
  const a = project(s.a);
  const b = project(s.b);
  const len = dist(a, b);
  const ex = len > 0 ? (b.x - a.x) / len : 1;
  const ey = len > 0 ? (b.y - a.y) / len : 0;

  if (s.kind === 'measure') {
    const t = TICK * u;
    if (style.active?.id === s.id) {
      // Breiter gelber Schein hebt die aktive Linie hervor.
      ctx.lineCap = 'round';
      for (const [color, width] of [['#000000', 20], ['#ffd400', 15]] as const) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width * u;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
    strokePath(ctx, s.color, u, () => {
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      for (const p of [a, b]) {
        ctx.moveTo(p.x - ey * t, p.y + ex * t);
        ctx.lineTo(p.x + ey * t, p.y - ex * t);
      }
    });
  } else if (s.kind === 'arrow') {
    const t = Math.min(22 * u, len / 2);
    strokePath(ctx, s.color, u, () => {
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.moveTo(b.x - ex * t - ey * t * 0.6, b.y - ey * t + ex * t * 0.6);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(b.x - ex * t + ey * t * 0.6, b.y - ey * t - ex * t * 0.6);
    });
  } else if (s.kind === 'rect') {
    strokePath(ctx, s.color, u, () => ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y));
  }
  if (s.kind === 'note' || (s.kind === 'measure' && s.text)) {
    drawBox(ctx, s, labelBox(ctx, s, a, b, style), style);
  }
}

export function drawSelection(
  ctx: CanvasRenderingContext2D,
  s: Shape,
  project: Project,
  style: RenderStyle,
): void {
  if (s.kind === 'note') {
    const a = project(s.a);
    const box = labelBox(ctx, s, a, a, style);
    ctx.setLineDash([8, 6]);
    for (const [style, width] of [['#000000', 5], ['#ffffff', 2.5]] as const) {
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.strokeRect(box.cx - box.w / 2 - 7, box.cy - box.h / 2 - 7, box.w + 14, box.h + 14);
    }
    ctx.setLineDash([]);
    return;
  }
  for (const h of handlesOf(s)) {
    const p = project(h);
    // Innen offen, damit der genaue Endpunkt sichtbar bleibt.
    for (const [style, width] of [['#000000', 7], ['#ffffff', 4]] as const) {
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 15, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

/** Abstand eines Tipps zur Form in Zielkoordinaten; Infinity = nicht getroffen. */
export function hitDistance(
  ctx: CanvasRenderingContext2D,
  s: Shape,
  p: Point,
  project: Project,
  style: RenderStyle,
  tolerance: number,
): number {
  const a = project(s.a);
  const b = project(s.b);
  let d = Infinity;
  if (s.kind === 'rect') {
    const c = { x: a.x, y: b.y };
    const e = { x: b.x, y: a.y };
    d = Math.min(
      distToSegment(p, a, c),
      distToSegment(p, c, b),
      distToSegment(p, b, e),
      distToSegment(p, e, a),
    );
    const inside =
      p.x > Math.min(a.x, b.x) && p.x < Math.max(a.x, b.x) &&
      p.y > Math.min(a.y, b.y) && p.y < Math.max(a.y, b.y);
    // Fläche zählt, aber nachrangig gegenüber Formen, die darin liegen.
    if (inside) d = Math.min(d, tolerance);
  } else if (s.kind !== 'note') {
    d = distToSegment(p, a, b);
  }
  if (s.kind === 'note' || s.kind === 'measure') {
    const box = labelBox(ctx, s, a, b, style);
    const ox = Math.max(0, Math.abs(p.x - box.cx) - box.w / 2);
    const oy = Math.max(0, Math.abs(p.y - box.cy) - box.h / 2);
    d = Math.min(d, Math.hypot(ox, oy));
  }
  return d <= tolerance ? d : Infinity;
}

/** Foto mit allen Formen als neues Bild, längste Kante höchstens `edge` Pixel. */
export function renderPicture(
  image: HTMLCanvasElement,
  shapes: readonly Shape[],
  unit: Unit,
  edge: number,
): HTMLCanvasElement {
  const k = Math.min(1, edge / Math.max(image.width, image.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(image.width * k));
  c.height = Math.max(1, Math.round(image.height * k));
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Zeichenfläche nicht verfügbar.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, c.width, c.height);
  const style: RenderStyle = { u: Math.max(c.width, c.height) / 1000, unit };
  for (const s of shapes) {
    drawShape(ctx, s, (p) => ({ x: p.x * c.width, y: p.y * c.height }), style);
  }
  return c;
}
