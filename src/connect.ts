import { dist, pointsOf, snapPoint, withPoints, type Size } from './geometry';
import type { Point, Shape } from './model';

/**
 * Verbunden heißt: ein Leitungspunkt liegt genau auf der Mitte eines Symbols oder auf einem
 * Punkt einer anderen Leitung derselben Farbe. Verschiedenfarbige Leitungen verbinden sich nie
 * direkt, dürfen aber an derselben Dose enden. Dafür braucht es keine zusätzlichen Daten, und Drehen,
 * Rückgängig und ältere Sicherungen funktionieren unverändert.
 */
export const same = (p: Point, q: Point) => p.x === q.x && p.y === q.y;

const symbolAt = (shapes: readonly Shape[], p: Point) => shapes.some((s) => s.kind === 'symbol' && same(s.a, p));
const touches = (s: Shape, p: Point) => s.kind === 'cable' && pointsOf(s).some((q) => same(p, q));

/** Darf sich `s` direkt mit der Leitung `cable` verbinden? Symbole nehmen jede Farbe an. */
export const matches = (s: Pick<Shape, 'kind' | 'color'>, cable: Shape) => s.kind !== 'cable' || s.color === cable.color;

/** Punkt auf der Strecke a-b, der p am nächsten liegt, gerechnet in Bildpixeln. */
function nearestOn(a: Point, b: Point, p: Point, img: Size): Point {
  const dx = (b.x - a.x) * img.w;
  const dy = (b.y - a.y) * img.h;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : ((p.x - a.x) * img.w * dx + (p.y - a.y) * img.h * dy) / len2;
  if (t <= 0) return a;
  if (t >= 1) return b;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

export interface MagnetOptions {
  img: Size;
  /** Bildpixel je Bildschirmpunkt und Reichweiten in Bildschirmpunkten. */
  scale: number;
  reach: { symbol: number; point: number; line: number };
  /** Symbole suchen nur Leitungen. */
  symbols: boolean;
  skip: (s: Shape) => boolean;
  /** Punkt, von dem die Leitung gerade kommt. */
  from?: Point | undefined;
}

/** Sucht ein Verbindungsziel nahe am Finger: zuerst Symbole, dann Leitungspunkte, dann Leitungen. */
export function magnet(shapes: readonly Shape[], finger: Point, aligned: Point, o: MagnetOptions): Point | null {
  const away = (p: Point) =>
    dist({ x: p.x * o.img.w, y: p.y * o.img.h }, { x: finger.x * o.img.w, y: finger.y * o.img.h }) * o.scale;
  const nearest = (points: Point[], reach: number): Point | null => {
    let best: Point | null = null;
    for (const p of points) {
      if (o.from && same(p, o.from)) continue;
      if (away(p) <= reach && (!best || away(p) < away(best))) best = p;
    }
    return best;
  };
  const others = shapes.filter((s) => !o.skip(s));
  const cables = others.filter((s) => s.kind === 'cable').map(pointsOf);
  const lines = cables.flatMap((pts) =>
    pts.slice(1).flatMap((b, i) => {
      const a = pts[i]!;
      return o.from && (same(a, o.from) || same(b, o.from)) ? [] : [nearestOn(a, b, aligned, o.img)];
    }),
  );
  return (
    (o.symbols ? nearest(others.filter((s) => s.kind === 'symbol').map((s) => s.a), o.reach.symbol) : null) ??
    nearest(cables.flat(), o.reach.point) ??
    nearest(lines, o.reach.line)
  );
}

/** Gibt Leitungen, auf deren Strecke p liegt, dort einen eigenen Punkt. */
export function join(shapes: readonly Shape[], p: Point, id: string): readonly Shape[] {
  const own = shapes.find((s) => s.id === id);
  return shapes.map((s) => {
    if (s.kind !== 'cable' || s === own || touches(s, p) || (own && !matches(own, s))) return s;
    const pts = pointsOf(s);
    const i = pts.findIndex((b, k) => k > 0 && dist(p, nearestOn(pts[k - 1]!, b, p, { w: 1, h: 1 })) < 1e-9);
    return i < 0 ? s : withPoints(s, [...pts.slice(0, i), p, ...pts.slice(i)]);
  });
}

/** Bewegt dieser Griff andere mit? Symbole und Knicke ja, Leitungsenden lösen sich. */
export function carries(shapes: readonly Shape[], s: Shape, handle: number): boolean {
  if (s.kind === 'symbol') return true;
  if (s.kind !== 'cable' || handle <= 0 || handle >= pointsOf(s).length - 1) return false;
  return !symbolAt(shapes, pointsOf(s)[handle]!);
}

/**
 * Ersetzt `orig` durch `next` und führt Verbundenes mit. Wird eine ganze Leitung verschoben
 * (handle < 0), bleiben ihre angeschlossenen Punkte, wo sie sind.
 */
export function moveConnected(shapes: readonly Shape[], orig: Shape, next: Shape, handle: number): readonly Shape[] {
  const moves: [Point, Point][] = [];
  if (orig.kind === 'symbol') moves.push([orig.a, next.a]);
  if (orig.kind === 'cable') {
    const from = pointsOf(orig);
    const others = shapes.filter((s) => s.id !== orig.id);
    const to = pointsOf(next).map((p, i) => {
      const old = from[i]!;
      const end = i === 0 || i === from.length - 1;
      const held = symbolAt(others, old) || (end && others.some((s) => matches(orig, s) && touches(s, old)));
      if (handle < 0 && held) return old;
      if (!held && !same(old, p)) moves.push([old, p]);
      return p;
    });
    next = withPoints(next, to);
  }
  const moved = (p: Point) => moves.find(([from]) => same(from, p))?.[1] ?? p;
  return shapes.map((s) => {
    if (s.id === orig.id) return next;
    return matches(orig, s) && moves.some(([from]) => touches(s, from)) ? withPoints(s, pointsOf(s).map(moved)) : s;
  });
}

/** Rückt den vorletzten Knick gerade, wenn der letzte Punkt an einem Ziel eingerastet ist. */
export function straighten(points: Point[], shapes: readonly Shape[], id: string, img: Size): Point[] {
  const n = points.length;
  const [q, p, end] = points.slice(-3);
  if (n < 3 || !q || !p || !end) return points;
  const own = shapes.find((s) => s.id === id);
  if (symbolAt(shapes, p) || shapes.some((s) => s !== own && (!own || matches(own, s)) && touches(s, p))) return points;
  const s = snapPoint(end, p, img);
  // Der Abschnitt davor muss dabei waagerecht oder senkrecht bleiben.
  if (same(s, p) || same(s, q) || (s.x !== p.x ? q.y !== p.y : q.x !== p.x)) return points;
  return [...points.slice(0, -2), s, end];
}

/** Stellen, an denen Leitungen ohne Dose miteinander verbunden sind. */
export function jointsOf(shapes: readonly Shape[]): { p: Point; color: string }[] {
  const seen = new Map<string, { p: Point; color: string; ids: Set<string> }>();
  for (const s of shapes) {
    if (s.kind !== 'cable') continue;
    for (const p of pointsOf(s)) {
      const key = `${p.x}|${p.y}|${s.color}`;
      const e = seen.get(key) ?? { p, color: s.color, ids: new Set<string>() };
      e.ids.add(s.id);
      seen.set(key, e);
    }
  }
  return [...seen.values()].filter((e) => e.ids.size > 1 && !symbolAt(shapes, e.p));
}
