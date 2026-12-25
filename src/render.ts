import { dist, distToSegment, handlesOf } from './geometry';
import type { Point, Shape } from './model';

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

interface Box {
  cx: number;
  cy: number;
  w: number;
  h: number;
  lines: string[];
}

export function contrastOf(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const lum = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return lum > 140 ? '#000000' : '#ffffff';
}

function setFont(ctx: CanvasRenderingContext2D, u: number): void {
  ctx.font = `600 ${FONT * u}px ${FONT_FAMILY}`;
}

function labelBox(ctx: CanvasRenderingContext2D, s: Shape, a: Point, b: Point, u: number): Box {
  setFont(ctx, u);
  const lines = s.text.split('\n');
  const textW = Math.max(...lines.map((l) => ctx.measureText(l).width));
  const h = (lines.length * FONT * 1.25 + 10) * u;
  if (s.kind === 'note') {
    const w = textW + 20 * u;
    return { cx: a.x + w / 2, cy: a.y + h / 2, w, h, lines };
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
  return { cx, cy, w, h, lines };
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

function drawBox(ctx: CanvasRenderingContext2D, s: Shape, box: Box, u: number): void {
  const note = s.kind === 'note';
  ctx.beginPath();
  ctx.roundRect(box.cx - box.w / 2, box.cy - box.h / 2, box.w, box.h, 6 * u);
  ctx.fillStyle = note ? s.color : '#ffffff';
  ctx.fill();
  ctx.lineWidth = 3 * u;
  ctx.strokeStyle = note ? contrastOf(s.color) : s.color === '#ffffff' ? '#000000' : s.color;
  ctx.stroke();
  setFont(ctx, u);
  ctx.textBaseline = 'middle';
  ctx.textAlign = note ? 'left' : 'center';
  // Bezeichnung eines noch leeren Maßfelds bewusst grau.
  ctx.fillStyle = note ? contrastOf(s.color) : '#767676';
  const x = note ? box.cx - box.w / 2 + 10 * u : box.cx;
  const lineH = FONT * 1.25 * u;
  const top = box.cy - ((box.lines.length - 1) * lineH) / 2;
  box.lines.forEach((l, i) => ctx.fillText(l, x, top + i * lineH));
}

export function drawShape(
  ctx: CanvasRenderingContext2D,
  s: Shape,
  project: Project,
  u: number,
): void {
  const a = project(s.a);
  const b = project(s.b);
  const len = dist(a, b);
  const ex = len > 0 ? (b.x - a.x) / len : 1;
  const ey = len > 0 ? (b.y - a.y) / len : 0;

  if (s.kind === 'measure') {
    const t = TICK * u;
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
    drawBox(ctx, s, labelBox(ctx, s, a, b, u), u);
  }
}

export function drawSelection(
  ctx: CanvasRenderingContext2D,
  s: Shape,
  project: Project,
  u: number,
): void {
  if (s.kind === 'note') {
    const a = project(s.a);
    const box = labelBox(ctx, s, a, a, u);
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
  u: number,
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
    const box = labelBox(ctx, s, a, b, u);
    const ox = Math.max(0, Math.abs(p.x - box.cx) - box.w / 2);
    const oy = Math.max(0, Math.abs(p.y - box.cy) - box.h / 2);
    d = Math.min(d, Math.hypot(ox, oy));
  }
  return d <= tolerance ? d : Infinity;
}
