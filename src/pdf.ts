import type { LegendGroup } from './legend';
import { wrap } from './render';

export interface PdfPage {
  title: string;
  jpeg: Uint8Array<ArrayBuffer>;
  width: number;
  height: number;
  legend: LegendGroup[];
}

const A4 = [595.28, 841.89] as const;
const MARGIN = 28;
const HEADER = 24;
const ROW = 14;
const TEXT = 10;
/** Vorsichtige mittlere Zeichenbreite von Helvetica, damit nichts über den Rand läuft. */
const CHAR = TEXT * 0.56;

/** Zeichen, die Windows-1252 außerhalb von Latin-1 kennt. */
const EXTRA: Record<string, number> = {
  '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‹': 0x8b, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94,
  '•': 0x95, '–': 0x96, '—': 0x97, '›': 0x9b, 'Š': 0x8a, 'š': 0x9a, 'Ž': 0x8e, 'ž': 0x9e, 'œ': 0x9c,
};

/** Text als Hex-Zeichenkette in Windows-1252, Unbekanntes wird zu "?". */
export function pdfText(text: string): string {
  const hex = [...text.normalize('NFC')].map((ch) => {
    const code = ch.codePointAt(0)!;
    const byte = EXTRA[ch] ?? ((code >= 32 && code < 127) || (code >= 160 && code < 256) ? code : 63);
    return byte.toString(16).padStart(2, '0');
  });
  return `<${hex.join('')}>`;
}

type Cell = { title: string } | { text: string; color: string | null };
/** Eine Zeile mit einer oder zwei Spalten. */
type Row = Cell[];

function legendRows(groups: LegendGroup[]): Row[] {
  const width = A4[0] - 2 * MARGIN;
  const rows: Row[] = [];
  for (const g of groups) {
    rows.push([{ title: g.title }]);
    const half = Math.floor((width / 2 - 26) / CHAR);
    if (g.entries.every((e) => e.text.length <= half)) {
      for (let i = 0; i < g.entries.length; i += 2) rows.push(g.entries.slice(i, i + 2));
    } else {
      for (const e of g.entries) {
        wrap(e.text, Math.floor((width - 26) / CHAR)).forEach((text, i) =>
          rows.push([{ text, color: i === 0 ? e.color : null }]),
        );
      }
    }
  }
  return rows;
}

function drawRows(rows: Row[], top: number): string {
  const out: string[] = [];
  rows.forEach((row, i) => {
    const y = (top - (i + 1) * ROW + 4).toFixed(2);
    row.forEach((c, col) => {
      const x = MARGIN + (col * (A4[0] - 2 * MARGIN)) / 2;
      if ('title' in c) {
        out.push(`BT /F1 ${TEXT} Tf ${x} ${y} Td ${pdfText(c.title)} Tj ET`);
        return;
      }
      if (c.color) {
        const rgb = [1, 3, 5].map((k) => (parseInt(c.color!.slice(k, k + 2), 16) / 255).toFixed(3)).join(' ');
        out.push(`q ${rgb} rg 0 G 0.5 w ${x} ${y} 14 7 re B Q`);
      }
      out.push(`BT /F2 ${TEXT} Tf ${x + 20} ${y} Td ${pdfText(c.text)} Tj ET`);
    });
  });
  return out.join('\n');
}

/** Je Foto eine A4-Seite mit Legende darunter; lange Legenden laufen auf Folgeseiten weiter. */
export function writePdf(pages: PdfPage[]): Blob {
  const parts: BlobPart[] = [];
  const offsets: number[] = [];
  let length = 0;
  const add = (part: string | Uint8Array<ArrayBuffer>) => {
    const bytes = typeof part === 'string' ? new TextEncoder().encode(part) : part;
    parts.push(bytes);
    length += bytes.length;
  };
  const object = (n: number, dict: string, stream?: string | Uint8Array<ArrayBuffer>) => {
    offsets[n] = length;
    if (stream === undefined) return add(`${n} 0 obj\n${dict}\nendobj\n`);
    add(`${n} 0 obj\n<<${dict} /Length ${stream.length}>>\nstream\n`);
    add(stream);
    add('\nendstream\nendobj\n');
  };
  // Seiten zuerst planen, damit alle Objektnummern feststehen.
  const sheets: { content: string; w: number; h: number; page: PdfPage | null }[] = [];
  for (const page of pages) {
    const rows = legendRows(page.legend);
    // Mit Legende immer Hochformat: unter dem Foto ist dann Platz.
    const landscape = rows.length === 0 && page.width > page.height;
    const w = landscape ? A4[1] : A4[0];
    const h = landscape ? A4[0] : A4[1];
    const bodyHeight = h - 2 * MARGIN - HEADER;
    const fullHeight = Math.min(bodyHeight, ((w - 2 * MARGIN) / page.width) * page.height);
    // Das Foto bekommt mindestens 60 % der Höhe, wenn es sie braucht.
    const photoHeight = Math.min(fullHeight, Math.max(bodyHeight * 0.6, bodyHeight - 8 - rows.length * ROW));
    const k = photoHeight / page.height;
    const iw = page.width * k;
    const x = ((w - iw) / 2).toFixed(2);
    const y = h - MARGIN - HEADER - photoHeight;
    const title = (text: string) =>
      `BT /F1 12 Tf ${MARGIN} ${(h - MARGIN - 11).toFixed(2)} Td ${pdfText(text)} Tj ET\n`;
    const here = rows.splice(0, Math.floor((y - 8 - MARGIN) / ROW));
    sheets.push({
      w,
      h,
      page,
      content:
        title(page.title) +
        `q ${iw.toFixed(2)} 0 0 ${photoHeight.toFixed(2)} ${x} ${y.toFixed(2)} cm /Im Do Q\n` +
        drawRows(here, y - 8),
    });
    while (rows.length > 0) {
      const part = rows.splice(0, Math.floor(bodyHeight / ROW));
      sheets.push({
        w, h, page: null,
        content: title(`${page.title} – Legende, Fortsetzung`) + drawRows(part, h - MARGIN - HEADER),
      });
    }
  }
  const first = (i: number) => 5 + i * 3;

  add('%PDF-1.4\n');
  add(Uint8Array.of(37, 0xe2, 0xe3, 0xcf, 0xd3, 10));
  object(1, '<</Type /Catalog /Pages 2 0 R>>');
  object(2, `<</Type /Pages /Count ${sheets.length} /Kids [${sheets.map((_, i) => `${first(i)} 0 R`).join(' ')}]>>`);
  object(3, '<</Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding>>');
  object(4, '<</Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding>>');
  sheets.forEach(({ content, w, h, page }, i) => {
    const n = first(i);
    const image = page ? ` /XObject <</Im ${n + 2} 0 R>>` : '';
    object(
      n,
      `<</Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${n + 1} 0 R ` +
        `/Resources <</Font <</F1 3 0 R /F2 4 0 R>>${image}>>>>`,
    );
    object(n + 1, '', content);
    if (page) {
      object(
        n + 2,
        `/Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} ` +
          '/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode',
        page.jpeg,
      );
    } else object(n + 2, 'null');
  });
  const xref = length;
  const count = offsets.length;
  const lines = offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`);
  add(`xref\n0 ${count}\n0000000000 65535 f \n${lines.join('')}`);
  add(`trailer\n<</Size ${count} /Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}
