import type { Size } from './geometry';

export const MAX_EDGE = 3000;

export function scaledSize(w: number, h: number): Size {
  const k = Math.min(1, MAX_EDGE / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

function context(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Zeichenfläche konnte nicht angelegt werden.');
  return ctx;
}

function toCanvas(src: CanvasImageSource, w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = context(canvas);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, w, h);
  return canvas;
}

/**
 * Lädt ein Foto und verkleinert es. Die Ausrichtung aus den Kameradaten
 * berücksichtigt der Browser beim Zeichnen eines Bildelements selbst.
 */
export async function loadPhoto(file: Blob): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const { w, h } = scaledSize(img.naturalWidth, img.naturalHeight);
    return toCanvas(img, w, h);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Gespeichertes, bereits verkleinertes Foto. */
export const decode = loadPhoto;

export function encode(canvas: HTMLCanvasElement, type: 'image/jpeg' | 'image/png' = 'image/jpeg'): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Foto konnte nicht umgewandelt werden.'))),
      type,
      0.9,
    );
  });
}

export function thumbnail(src: HTMLCanvasElement, edge: number): string {
  const k = Math.min(1, edge / Math.max(src.width, src.height));
  const c = toCanvas(src, Math.max(1, Math.round(src.width * k)), Math.max(1, Math.round(src.height * k)));
  const url = c.toDataURL('image/jpeg', 0.75);
  release(c);
  return url;
}

export function rotated(src: HTMLCanvasElement, quarterTurns: number): HTMLCanvasElement {
  const q = ((quarterTurns % 4) + 4) % 4;
  if (q === 0) return src;
  const c = document.createElement('canvas');
  c.width = q % 2 ? src.height : src.width;
  c.height = q % 2 ? src.width : src.height;
  const ctx = context(c);
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((q * Math.PI) / 2);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

/** Safari gibt Bildspeicher erst frei, wenn die Fläche verkleinert wird. */
export function release(c: HTMLCanvasElement | null): void {
  if (c) c.width = c.height = 0;
}
