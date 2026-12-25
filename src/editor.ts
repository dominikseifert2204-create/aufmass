import {
  clampPoint, clampViewport, dist, fitScale, fitViewport, handlesOf, rotateShape,
  pointsOf, snapCorner, snapPoint, toImage, toScreen, translate, withHandle, withPoints, zoomAt,
  type Size, type Viewport,
} from './geometry';
import { carries, join, magnet, matches, moveConnected, straighten } from './connect';
import { History } from './history';
import { COLORS, nextName, type Drawing, type Point, type Shape, type ShapeKind, type SymbolKind } from './model';
import { release, rotated } from './photo';
import {
  drawSelection, drawShape, drawShapes, hitDistance, layered, renderPicture, SYMBOL_RADIUS, type Project, type RenderStyle,
} from './render';
import type { Unit } from './units';

export type Tool = 'select' | ShapeKind;

/** Ab dieser Fingerbewegung gilt eine Berührung als Ziehen statt als Tippen. */
const DRAG_START = 24;
const EDIT_START = 6;
const HANDLE_RADIUS = 30;
const HIT_TOLERANCE = 24;
const MIN_LENGTH = 8;
const LOUPE_RADIUS = 78;
const LOUPE_ZOOM = 2.5;

type Gesture =
  | { type: 'none' }
  /** Wartet, bis alle Finger weg sind. */
  | { type: 'blocked' }
  | { type: 'draw'; id: number; start: Point; at: Point; dragging: boolean }
  | { type: 'edit'; id: number; start: Point; at: Point; orig: Shape; handle: number; moving: boolean }
  | { type: 'pan'; id: number; last: Point }
  /** Messmodus: Tippen wählt ein Maßfeld, Ziehen verschiebt das Bild. */
  | { type: 'pick'; id: number; start: Point }
  | { type: 'pinch'; ids: [number, number] };

export class Editor {
  tool: Tool = 'measure';
  color: string = COLORS[0].value;
  snap = true;
  /** Wurde ein Stift benutzt, dienen Finger nur noch zum Zoomen und Verschieben. */
  penSeen = false;
  fingerDraws = true;
  selectedId: string | null = null;
  /** Einzeln gesetzter Startpunkt, dessen Endpunkt noch fehlt. */
  pending: Point | null = null;
  symbol: SymbolKind = 'socket';
  /** Leitung, die gerade Punkt für Punkt verlängert wird. */
  private routeId: string | null = null;

  onChange: () => void = () => {};
  /** Nach jeder Änderung an der Zeichnung, auch durch Rückgängig. */
  onSave: (drawing: Drawing) => void = () => {};
  onPlaceNote: (at: Point) => void = () => {};
  onPickMeasure: (id: string) => void = () => {};

  unit: Unit = 'cm';
  measuring = false;
  /** Maß, das im Messmodus gerade eingetragen wird. */
  activeId: string | null = null;
  private previewText = '';

  private readonly ctx: CanvasRenderingContext2D;
  private history = new History<Drawing>({ rotation: 0, shapes: [] });
  private photo: HTMLCanvasElement | null = null;
  private image: HTMLCanvasElement | null = null;
  private imageRotation = 0;
  private view: Size = { w: 1, h: 1 };
  private vp: Viewport = { s: 1, tx: 0, ty: 0 };
  private gesture: Gesture = { type: 'none' };
  private draft: Shape | null = null;
  /** Alle Formen während des Verschiebens, einschließlich mitgeführter Leitungen. */
  private live: readonly Shape[] | null = null;
  /** Verbindungsziel, an dem der Punkt gerade eingerastet ist. */
  private target: Point | null = null;
  private touches = new Map<number, Point>();
  private ignored = new Set<number>();
  private penId: number | null = null;
  private frame = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Zeichenfläche nicht verfügbar.');
    this.ctx = ctx;
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e, false));
    canvas.addEventListener('pointercancel', (e) => this.up(e, true));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    // Safari: Lupe, Textauswahl und Seitenzoom auf der Zeichenfläche unterbinden.
    for (const t of ['touchstart', 'touchmove'] as const) {
      canvas.addEventListener(t, (e) => e.preventDefault(), { passive: false });
    }
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        if (!this.image) return;
        const p = this.local(e);
        this.vp = zoomAt(this.vp, Math.exp(-e.deltaY / 400), p, p, this.size, this.view);
        this.redraw();
      },
      { passive: false },
    );
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  // ---------- Zustand ----------

  get shapes(): readonly Shape[] {
    return this.history.present.shapes;
  }
  get selected(): Shape | null {
    return this.shapes.find((s) => s.id === this.selectedId) ?? null;
  }
  get route(): Shape | null {
    return this.shapes.find((s) => s.id === this.routeId) ?? null;
  }
  get canUndo(): boolean {
    return this.pending !== null || this.history.canUndo;
  }
  get canRedo(): boolean {
    return this.history.canRedo;
  }
  get zoomed(): boolean {
    return this.image !== null && this.vp.s > fitScale(this.size, this.view) * 1.01;
  }
  private get size(): Size {
    return { w: this.image?.width ?? 1, h: this.image?.height ?? 1 };
  }

  open(photo: HTMLCanvasElement, drawing: Drawing): void {
    this.close();
    this.photo = this.image = photo;
    this.history = new History<Drawing>(drawing);
    this.syncImage();
    this.fit();
  }

  close(): void {
    if (this.image !== this.photo) release(this.image);
    release(this.photo);
    this.photo = this.image = null;
    this.imageRotation = 0;
    this.measuring = false;
    this.routeId = null;
    this.history = new History<Drawing>({ rotation: 0, shapes: [] });
    this.abort();
    this.pending = this.selectedId = this.activeId = null;
    this.changed();
  }

  /** Verkleinertes Foto mit allen Formen für die Übersicht. */
  preview480(): HTMLCanvasElement | null {
    return this.image && renderPicture(this.image, this.shapes, this.unit, 480);
  }

  setTool(tool: Tool): void {
    this.abort();
    this.tool = tool;
    this.pending = this.routeId = null;
    if (tool !== 'select') this.selectedId = null;
    this.changed();
  }

  // ---------- Messmodus ----------

  setMeasuring(on: boolean): void {
    this.abort();
    this.measuring = on;
    this.routeId = null;
    this.pending = this.selectedId = this.activeId = null;
    this.changed();
  }

  setActive(id: string | null): void {
    this.activeId = id;
    const s = this.shapes.find((x) => x.id === id);
    if (s && this.zoomed) {
      const c = this.project({ x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 });
      this.vp = clampViewport(
        { ...this.vp, tx: this.vp.tx + this.view.w / 2 - c.x, ty: this.vp.ty + this.view.h / 2 - c.y },
        this.size,
        this.view,
      );
    }
    this.changed();
  }

  set preview(text: string) {
    this.previewText = text;
    this.redraw();
  }

  setUnit(unit: Unit): void {
    this.unit = unit;
    this.changed();
  }

  setMeasure(id: string, mm: number | null): void {
    const s = this.shapes.find((x) => x.id === id);
    if (!s || s.mm === mm) return;
    this.replace({ ...s, mm });
    this.changed();
  }

  setShapes(shapes: readonly Shape[]): void {
    if (shapes === this.shapes) return;
    this.commitShapes(shapes);
    this.changed();
  }

  setColor(color: string): void {
    this.color = color;
    const s = this.selected ?? this.route;
    if (s && s.color !== color) this.replace({ ...s, color });
    this.changed();
  }

  fit(): void {
    if (this.image) this.vp = fitViewport(this.size, this.view);
    this.changed();
  }

  undo(): void {
    this.abort();
    const { route } = this;
    if (this.pending) this.pending = null;
    else if (this.history.undo()) this.save();
    // Zweiter Punkt der Leitung zurückgenommen: der erste bleibt gesetzt.
    if (route && !this.route) {
      this.pending = route.a;
      this.routeId = null;
    }
    this.syncImage();
  }

  redo(): void {
    this.abort();
    this.pending = null;
    if (this.history.redo()) this.save();
    this.syncImage();
  }

  rotate(): void {
    this.abort();
    this.pending = this.routeId = null;
    const d = this.history.present;
    this.history.commit({ rotation: (d.rotation + 1) % 4, shapes: d.shapes.map(rotateShape) });
    this.save();
    this.syncImage();
  }

  deleteSelected(): void {
    this.abort();
    const id = this.selectedId;
    if (!this.selected) return;
    this.commitShapes(this.shapes.filter((s) => s.id !== id));
    this.selectedId = null;
    this.changed();
  }

  /** Ändert Text oder Beschriftung einer Form. */
  label(id: string, change: { text: string } | { info: string }): void {
    const s = this.shapes.find((x) => x.id === id);
    if (!s) return;
    const next = { ...s, ...change };
    if (next.text !== s.text || (next.info ?? '') !== (s.info ?? '')) this.replace(next);
    this.changed();
  }

  /** Beendet die laufende Leitung und gibt sie zurück. */
  finishRoute(): Shape | null {
    const { route } = this;
    this.abort();
    this.pending = this.routeId = null;
    this.changed();
    return route;
  }

  addNote(at: Point, text: string): void {
    this.add('note', at, at, text);
  }

  private add(kind: ShapeKind, a: Point, b: Point, text: string, extra: Partial<Shape> = {}): string {
    const id = crypto.randomUUID();
    const shape: Shape = { id, kind, color: this.color, a, b, text, mm: null, ...extra };
    let shapes: readonly Shape[] = [...this.shapes, shape];
    if (kind === 'cable' || kind === 'symbol') shapes = join(join(shapes, a, id), b, id);
    this.commitShapes(shapes);
    this.changed();
    return id;
  }

  private replace(shape: Shape): void {
    this.commitShapes(this.shapes.map((s) => (s.id === shape.id ? shape : s)));
  }

  private commitShapes(shapes: readonly Shape[]): void {
    this.history.commit({ ...this.history.present, shapes });
    this.save();
  }

  private save(): void {
    this.onSave(this.history.present);
  }

  /** Gleicht das gedrehte Bild mit dem Stand aus Rückgängig/Wiederholen ab. */
  private syncImage(): void {
    const r = this.history.present.rotation;
    if (this.photo && r !== this.imageRotation) {
      if (this.image !== this.photo) release(this.image);
      this.image = rotated(this.photo, r);
      this.imageRotation = r;
      this.vp = fitViewport(this.size, this.view);
    }
    if (!this.selected) this.selectedId = null;
    if (!this.shapes.some((s) => s.id === this.activeId)) this.activeId = null;
    this.changed();
  }

  private changed(): void {
    this.redraw();
    this.onChange();
  }

  // ---------- Eingabe ----------

  private local(e: MouseEvent): Point {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private clearDraft(): void {
    this.draft = this.live = this.target = null;
  }

  private abort(): void {
    this.clearDraft();
    this.gesture = { type: this.touches.size > 0 || this.penId !== null ? 'blocked' : 'none' };
  }

  private down(e: PointerEvent): void {
    if (!this.image || (e.pointerType === 'mouse' && e.button !== 0)) return;
    this.canvas.setPointerCapture(e.pointerId);
    const p = this.local(e);

    if (e.pointerType === 'pen') {
      if (!this.penSeen) {
        this.penSeen = true;
        this.fingerDraws = false;
      }
      // Aufliegender Handballen: bisherige Berührungen verwerfen.
      for (const id of this.touches.keys()) this.ignored.add(id);
      this.touches.clear();
      this.clearDraft();
      this.penId = e.pointerId;
      this.begin(e.pointerId, p);
      this.changed();
      return;
    }

    if (this.penId !== null || this.touches.size >= 2) {
      this.ignored.add(e.pointerId);
      return;
    }
    this.touches.set(e.pointerId, p);
    if (this.touches.size === 2) {
      this.clearDraft();
      const [a, b] = [...this.touches.keys()];
      this.gesture = { type: 'pinch', ids: [a!, b!] };
    } else if (e.pointerType === 'touch' && !this.fingerDraws) {
      this.gesture = { type: 'pan', id: e.pointerId, last: p };
    } else {
      this.begin(e.pointerId, p);
    }
    this.redraw();
  }

  private begin(id: number, p: Point): void {
    if (this.measuring) {
      this.gesture = { type: 'pick', id, start: p };
      return;
    }
    if (this.tool !== 'select') {
      this.gesture = { type: 'draw', id, start: p, at: p, dragging: false };
      this.updateDraw(p);
      return;
    }
    const sel = this.selected;
    if (sel) {
      let best = -1;
      let bestD = HANDLE_RADIUS;
      handlesOf(sel).forEach((h, i) => {
        const d = dist(this.project(h), p);
        if (d <= bestD) {
          bestD = d;
          best = i;
        }
      });
      if (best >= 0) {
        this.gesture = { type: 'edit', id, start: p, at: p, orig: sel, handle: best, moving: false };
        return;
      }
    }
    const hit = this.hit(p);
    this.selectedId = hit?.id ?? null;
    this.gesture = hit
      ? { type: 'edit', id, start: p, at: p, orig: hit, handle: -1, moving: false }
      : { type: 'pan', id, last: p };
    this.changed();
  }

  private move(e: PointerEvent): void {
    if (this.ignored.has(e.pointerId)) return;
    const p = this.local(e);
    const g = this.gesture;

    if (g.type === 'pinch') {
      const [ia, ib] = g.ids;
      const a0 = this.touches.get(ia);
      const b0 = this.touches.get(ib);
      if (!a0 || !b0 || (e.pointerId !== ia && e.pointerId !== ib)) return;
      this.touches.set(e.pointerId, p);
      const a1 = this.touches.get(ia)!;
      const b1 = this.touches.get(ib)!;
      const mid = (q: Point, r: Point) => ({ x: (q.x + r.x) / 2, y: (q.y + r.y) / 2 });
      const factor = dist(a1, b1) / Math.max(1, dist(a0, b0));
      this.vp = zoomAt(this.vp, factor, mid(a0, b0), mid(a1, b1), this.size, this.view);
      this.redraw();
      return;
    }

    if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, p);
    if (g.type === 'none' || g.type === 'blocked' || g.id !== e.pointerId) return;

    if (g.type === 'pick') {
      if (dist(p, g.start) > EDIT_START * 2) this.gesture = { type: 'pan', id: g.id, last: p };
    } else if (g.type === 'pan') {
      this.vp = clampViewport(
        { ...this.vp, tx: this.vp.tx + p.x - g.last.x, ty: this.vp.ty + p.y - g.last.y },
        this.size,
        this.view,
      );
      g.last = p;
    } else if (g.type === 'draw') {
      g.at = p;
      if (dist(p, g.start) > DRAG_START) g.dragging = true;
      this.updateDraw(p);
    } else {
      g.at = p;
      if (dist(p, g.start) > EDIT_START) g.moving = true;
      if (g.moving) {
        const next = this.edited(g.orig, g.handle, g.start, p);
        this.live = moveConnected(this.shapes, g.orig, next, g.handle);
        this.draft = this.live.find((s) => s.id === next.id) ?? next;
      }
    }
    this.redraw();
  }

  private up(e: PointerEvent, cancelled: boolean): void {
    if (this.ignored.delete(e.pointerId)) return;
    const wasPen = this.penId === e.pointerId;
    if (!wasPen && !this.touches.has(e.pointerId)) return;
    if (wasPen) this.penId = null;
    this.touches.delete(e.pointerId);

    const g = this.gesture;
    const { draft, live } = this;
    this.clearDraft();
    this.gesture = { type: this.touches.size > 0 ? 'blocked' : 'none' };

    if (!cancelled && g.type === 'pick' && g.id === e.pointerId) {
      const s = this.hit(g.start, 'measure');
      if (s) this.onPickMeasure(s.id);
    }
    if (!cancelled && g.type === 'draw' && g.id === e.pointerId) this.finishDraw(g, draft);
    if (!cancelled && g.type === 'edit' && g.id === e.pointerId) {
      if (draft && live) {
        const at = draft.kind === 'symbol' ? draft.a : draft.kind === 'cable' ? pointsOf(draft)[g.handle] : undefined;
        this.commitShapes(at ? join(live, at, draft.id) : live);
      } else if (g.handle >= 0) {
        // Griff nur angetippt: ein Symbol darunter soll trotzdem auswählbar sein.
        this.selectedId = this.hit(g.start, 'symbol')?.id ?? this.selectedId;
      }
    }
    this.changed();
  }

  // ---------- Zeichnen und Ändern ----------

  /** Verbindungsziel nahe am Finger, nur bei eingeschaltetem Einrasten. */
  private findTarget(p: Point, kind: ShapeKind, skip: (s: Shape) => boolean, aligned?: Point, from?: Point, color = this.color): Point | null {
    if (!this.snap || (kind !== 'cable' && kind !== 'symbol')) return null;
    const at = this.imagePoint(p);
    return magnet(this.shapes, at, aligned ?? at, {
      img: this.size,
      scale: this.vp.s,
      reach: { symbol: SYMBOL_RADIUS * this.scaleUnit + 10, point: 24, line: 18 },
      symbols: kind === 'cable',
      skip: (s) => skip(s) || (s.kind === 'cable' && !matches({ kind, color }, s)),
      from,
    });
  }

  private updateDraw(p: Point): void {
    const g = this.gesture;
    if (g.type !== 'draw' || this.tool === 'select' || this.tool === 'note') return;
    const { route, tool } = this;
    const none = () => false;
    const start = () => this.findTarget(g.start, tool, none) ?? this.imagePoint(g.start);
    const a = tool === 'symbol' ? null : (route?.b ?? this.pending ?? (g.dragging ? start() : null));
    if (!a) {
      this.target = this.findTarget(p, tool, none);
      this.draft = null;
      return;
    }
    let b = this.imagePoint(p);
    if ((this.tool === 'measure' || this.tool === 'cable') && this.snap) b = snapPoint(a, b, this.size);
    this.target = this.findTarget(p, tool, (s) => s.id === route?.id, b, a, route?.color);
    b = this.target ?? b;
    if (route) {
      const points = [...pointsOf(route), b];
      this.draft = withPoints(route, this.target ? straighten(points, this.shapes, route.id, this.size) : points);
      return;
    }
    this.draft = { id: 'draft', kind: tool, color: this.color, a, b, text: '', mm: null };
  }

  private finishDraw(g: Extract<Gesture, { type: 'draw' }>, draft: Shape | null): void {
    if (this.tool === 'select') return;
    if (this.tool === 'note') {
      this.onPlaceNote(this.imagePoint(g.at));
      return;
    }
    if (this.tool === 'symbol') {
      const p = this.findTarget(g.at, 'symbol', () => false) ?? this.imagePoint(g.at);
      this.add('symbol', p, p, '', { symbol: this.symbol });
      return;
    }
    if (!draft) {
      this.pending = this.findTarget(g.at, this.tool, () => false) ?? this.imagePoint(g.at);
      return;
    }
    const [from, to] = pointsOf(draft).slice(-2);
    if (dist(this.project(from!), this.project(to!)) < MIN_LENGTH) return;
    this.pending = null;
    if (this.route) {
      this.commitShapes(join(this.shapes.map((s) => (s.id === draft.id ? draft : s)), draft.b, draft.id));
    } else if (draft.kind === 'cable') {
      const points = [draft.a, draft.b];
      this.routeId = this.add('cable', draft.a, draft.b, nextName(this.shapes, 'cable'), { points, info: '' });
    } else {
      this.add(draft.kind, draft.a, draft.b, draft.kind === 'measure' ? nextName(this.shapes, 'measure') : '');
    }
  }

  private edited(orig: Shape, handle: number, from: Point, to: Point): Shape {
    const f = toImage(from, this.size, this.vp);
    const t = toImage(to, this.size, this.vp);
    const dx = t.x - f.x;
    const dy = t.y - f.y;
    // Mitgeführte Leitungen sind kein Ziel, sonst bliebe die Form an ihnen hängen.
    const old = handle < 0 ? orig.a : handlesOf(orig)[handle]!;
    const carried = carries(this.shapes, orig, handle);
    const skip = (s: Shape) =>
      s.id === orig.id || (carried && s.kind === 'cable' && pointsOf(s).some((q) => q.x === old.x && q.y === old.y));
    if (handle < 0) {
      const next = translate(orig, dx, dy);
      this.target = orig.kind === 'symbol' ? this.findTarget(toScreen(next.a, this.size, this.vp), 'symbol', skip) : null;
      return this.target ? { ...next, a: this.target, b: this.target } : next;
    }
    const h = handlesOf(orig)[handle]!;
    let p = clampPoint({ x: h.x + dx, y: h.y + dy });
    if (orig.kind === 'measure' && this.snap) {
      p = snapPoint(handle === 0 ? orig.b : orig.a, p, this.size);
    }
    if (orig.kind === 'cable' && this.snap) {
      const pts = pointsOf(orig);
      const near = [pts[handle - 1], pts[handle + 1]].filter((q) => q !== undefined);
      const finger = toScreen(p, this.size, this.vp);
      p = snapCorner(p, near, this.size);
      this.target = this.findTarget(finger, 'cable', skip, p, undefined, orig.color);
      p = this.target ?? p;
    }
    return withHandle(orig, handle, p);
  }

  private hit(p: Point, kind?: ShapeKind): Shape | null {
    let best: Shape | null = null;
    let bestD = Infinity;
    for (const s of layered(this.shapes)) {
      if (kind && s.kind !== kind) continue;
      const d = hitDistance(this.ctx, s, p, this.project, this.style(this.scaleUnit), HIT_TOLERANCE);
      if (d < Infinity && d <= bestD) {
        best = s;
        bestD = d;
      }
    }
    return best;
  }

  private imagePoint(p: Point): Point {
    return clampPoint(toImage(p, this.size, this.vp));
  }

  // ---------- Darstellung ----------

  private readonly project: Project = (p) => toScreen(p, this.size, this.vp);

  private style(u: number): RenderStyle {
    const active = this.activeId ? { id: this.activeId, text: this.previewText } : undefined;
    return { u, unit: this.unit, active };
  }

  private get scaleUnit(): number {
    const { w, h } = this.size;
    return Math.max(0.75, (fitScale(this.size, this.view) * Math.max(w, h)) / 1000);
  }

  private resize(): void {
    const r = this.canvas.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    const wasFit = !this.zoomed;
    // Sichtbare Bildmitte beim Drehen des iPads beibehalten.
    const center = toImage({ x: this.view.w / 2, y: this.view.h / 2 }, this.size, this.vp);
    this.view = { w: r.width, h: r.height };
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
    if (this.image) {
      if (wasFit) {
        this.vp = fitViewport(this.size, this.view);
      } else {
        const c = toScreen(center, this.size, { ...this.vp, tx: 0, ty: 0 });
        this.vp = clampViewport(
          { s: this.vp.s, tx: r.width / 2 - c.x, ty: r.height / 2 - c.y },
          this.size,
          this.view,
        );
      }
    }
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.paint();
    this.onChange();
  }

  private redraw(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.paint();
    });
  }

  private paint(): void {
    const ctx = this.ctx;
    const dpr = this.canvas.width / this.view.w;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.view.w, this.view.h);
    if (!this.image) return;
    this.paintScene(this.vp, this.scaleUnit);
    this.paintLoupe();
  }

  private paintScene(vp: Viewport, u: number): void {
    const ctx = this.ctx;
    const img = this.image!;
    const project: Project = (p) => toScreen(p, this.size, vp);
    const style = this.style(u);
    ctx.drawImage(img, vp.tx, vp.ty, img.width * vp.s, img.height * vp.s);
    const shapes = (this.live ?? this.shapes).filter((s) => s.id !== this.activeId);
    const { draft } = this;
    const fresh = draft?.id === 'draft';
    drawShapes(ctx, fresh ? [...shapes, draft] : shapes.map((s) => (s.id === draft?.id ? draft : s)), project, style);
    // Das aktive Maß liegt über allen anderen Formen.
    const active = this.shapes.find((s) => s.id === this.activeId);
    if (active) drawShape(ctx, active, project, style);
    if (this.pending && !this.draft) this.cross(project(this.pending), 16);
    const sel = this.selected;
    if (sel) drawSelection(ctx, this.draft?.id === sel.id ? this.draft : sel, project, style);
    if (this.target) {
      const p = project(this.target);
      for (const [color, width] of [['#000000', 9], ['#ffd400', 5]] as const) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.arc(p.x, p.y, SYMBOL_RADIUS * u + 7, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  private cross(p: Point, r: number): void {
    const ctx = this.ctx;
    ctx.lineCap = 'butt';
    for (const [style, width] of [['#000000', 4], ['#ffffff', 1.5]] as const) {
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(p.x - r, p.y);
      ctx.lineTo(p.x + r, p.y);
      ctx.moveTo(p.x, p.y - r);
      ctx.lineTo(p.x, p.y + r);
      ctx.stroke();
    }
  }

  /** Bildpunkt, der gerade gesetzt wird, und die Fingerposition. */
  private loupeTarget(): { point: Point; finger: Point } | null {
    const g = this.gesture;
    if (g.type === 'draw' && this.tool !== 'note') {
      return { point: this.draft?.b ?? this.target ?? this.imagePoint(g.at), finger: g.at };
    }
    if (g.type === 'edit' && g.orig.kind === 'symbol' && g.moving) {
      return { point: (this.draft ?? g.orig).a, finger: g.at };
    }
    if (g.type === 'edit' && g.handle >= 0) {
      return { point: handlesOf(this.draft ?? g.orig)[g.handle]!, finger: g.at };
    }
    return null;
  }

  private paintLoupe(): void {
    const t = this.loupeTarget();
    if (!t) return;
    const ctx = this.ctx;
    const R = LOUPE_RADIUS;
    const gap = 55;
    const cx = Math.min(this.view.w - R - 6, Math.max(R + 6, t.finger.x));
    let c = { x: cx, y: t.finger.y - R - gap };
    if (c.y < R + 6) {
      // Oben kein Platz: neben den Finger, zur freieren Seite.
      const side = t.finger.x > this.view.w / 2 ? -1 : 1;
      c = { x: t.finger.x + side * (R + gap), y: Math.max(R + 6, t.finger.y) };
    }
    const s = this.vp.s * LOUPE_ZOOM;
    const o = toScreen(t.point, this.size, { s, tx: 0, ty: 0 });
    ctx.save();
    ctx.beginPath();
    ctx.arc(c.x, c.y, R, 0, Math.PI * 2);
    ctx.fillStyle = '#14202b';
    ctx.fill();
    ctx.clip();
    this.paintScene({ s, tx: c.x - o.x, ty: c.y - o.y }, this.scaleUnit * 0.6);
    this.cross(c, R);
    ctx.restore();
    for (const [style, width] of [['#000000', 7], ['#ffffff', 4]] as const) {
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.arc(c.x, c.y, R, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}
