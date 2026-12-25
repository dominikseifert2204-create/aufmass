import type { Point, Shape } from './model';

export interface Size {
  w: number;
  h: number;
}

/** Bildschirm = Bildpixel * s + (tx, ty) */
export interface Viewport {
  s: number;
  tx: number;
  ty: number;
}

export const SNAP_DEGREES = 7;
const MAX_ZOOM = 14;
/** So weit darf das Bild vom Rand weggeschoben werden, damit Ecken gut erreichbar sind. */
const EDGE_MARGIN = 90;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export const dist = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y);

export const clampPoint = (p: Point): Point => ({ x: clamp(p.x, 0, 1), y: clamp(p.y, 0, 1) });

export function toScreen(p: Point, img: Size, v: Viewport): Point {
  return { x: p.x * img.w * v.s + v.tx, y: p.y * img.h * v.s + v.ty };
}

export function toImage(p: Point, img: Size, v: Viewport): Point {
  return { x: (p.x - v.tx) / v.s / img.w, y: (p.y - v.ty) / v.s / img.h };
}

export function fitScale(img: Size, view: Size): number {
  return Math.min(view.w / img.w, view.h / img.h);
}

export function clampViewport(v: Viewport, img: Size, view: Size): Viewport {
  const fit = fitScale(img, view);
  const s = clamp(v.s, fit, fit * MAX_ZOOM);
  const axis = (t: number, imgLen: number, viewLen: number) => {
    const len = imgLen * s;
    if (s <= fit * 1.001) return (viewLen - len) / 2;
    const lo = Math.min(viewLen - len - EDGE_MARGIN, (viewLen - len) / 2);
    const hi = Math.max(EDGE_MARGIN, (viewLen - len) / 2);
    return clamp(t, lo, hi);
  };
  return { s, tx: axis(v.tx, img.w, view.w), ty: axis(v.ty, img.h, view.h) };
}

export function fitViewport(img: Size, view: Size): Viewport {
  return clampViewport({ s: 0, tx: 0, ty: 0 }, img, view);
}

/** Zoomt um factor; der Bildpunkt unter `from` liegt danach unter `to`. */
export function zoomAt(
  v: Viewport,
  factor: number,
  from: Point,
  to: Point,
  img: Size,
  view: Size,
): Viewport {
  const fit = fitScale(img, view);
  const s = clamp(v.s * factor, fit, fit * MAX_ZOOM);
  const k = s / v.s;
  return clampViewport(
    { s, tx: to.x - (from.x - v.tx) * k, ty: to.y - (from.y - v.ty) * k },
    img,
    view,
  );
}

/** Rastet p waagerecht oder senkrecht zu anchor ein, wenn der Winkel klein genug ist. */
export function snapPoint(anchor: Point, p: Point, img: Size): Point {
  const dx = Math.abs(p.x - anchor.x) * img.w;
  const dy = Math.abs(p.y - anchor.y) * img.h;
  const limit = Math.tan((SNAP_DEGREES * Math.PI) / 180);
  if (dy <= dx * limit) return { x: p.x, y: anchor.y };
  if (dx <= dy * limit) return { x: anchor.x, y: p.y };
  return p;
}

export function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0, 1);
  return dist(p, { x: a.x + t * dx, y: a.y + t * dy });
}

export function handlesOf(s: Shape): Point[] {
  switch (s.kind) {
    case 'note':
      return [];
    case 'rect':
      return [s.a, s.b, { x: s.a.x, y: s.b.y }, { x: s.b.x, y: s.a.y }];
    default:
      return [s.a, s.b];
  }
}

export function withHandle(s: Shape, index: number, p: Point): Shape {
  switch (index) {
    case 0:
      return { ...s, a: p };
    case 1:
      return { ...s, b: p };
    case 2:
      return { ...s, a: { x: p.x, y: s.a.y }, b: { x: s.b.x, y: p.y } };
    default:
      return { ...s, a: { x: s.a.x, y: p.y }, b: { x: p.x, y: s.b.y } };
  }
}

/** Verschiebt die Form, ohne dass sie das Bild verlässt oder sich verzerrt. */
export function translate(s: Shape, dx: number, dy: number): Shape {
  const mx = clamp(dx, -Math.min(s.a.x, s.b.x), 1 - Math.max(s.a.x, s.b.x));
  const my = clamp(dy, -Math.min(s.a.y, s.b.y), 1 - Math.max(s.a.y, s.b.y));
  return {
    ...s,
    a: { x: s.a.x + mx, y: s.a.y + my },
    b: { x: s.b.x + mx, y: s.b.y + my },
  };
}

/** Dreht eine Form mit dem Bild um 90 Grad im Uhrzeigersinn. */
export function rotateShape(s: Shape): Shape {
  const r = (p: Point): Point => ({ x: 1 - p.y, y: p.x });
  return { ...s, a: r(s.a), b: r(s.b) };
}
