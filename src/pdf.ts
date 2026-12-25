export interface PdfPage {
  title: string;
  jpeg: Uint8Array<ArrayBuffer>;
  width: number;
  height: number;
}

const A4 = [595.28, 841.89] as const;
const MARGIN = 28;
const HEADER = 24;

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

/** Eine A4-Seite je Foto, hoch oder quer passend zum Bild. */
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
  const first = (i: number) => 4 + i * 3;

  add('%PDF-1.4\n');
  add(Uint8Array.of(37, 0xe2, 0xe3, 0xcf, 0xd3, 10));
  object(1, '<</Type /Catalog /Pages 2 0 R>>');
  object(2, `<</Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${first(i)} 0 R`).join(' ')}]>>`);
  object(3, '<</Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding>>');
  pages.forEach((page, i) => {
    const landscape = page.width > page.height;
    const w = landscape ? A4[1] : A4[0];
    const h = landscape ? A4[0] : A4[1];
    const k = Math.min((w - 2 * MARGIN) / page.width, (h - 2 * MARGIN - HEADER) / page.height);
    const iw = page.width * k;
    const ih = page.height * k;
    const n = first(i);
    const x = ((w - iw) / 2).toFixed(2);
    const y = (h - MARGIN - HEADER - ih).toFixed(2);
    const text = `BT /F1 12 Tf ${MARGIN} ${(h - MARGIN - 11).toFixed(2)} Td ${pdfText(page.title)} Tj ET`;
    object(
      n,
      `<</Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${n + 1} 0 R ` +
        `/Resources <</Font <</F1 3 0 R>> /XObject <</Im ${n + 2} 0 R>>>>>>`,
    );
    object(n + 1, '', `${text}\nq ${iw.toFixed(2)} 0 0 ${ih.toFixed(2)} ${x} ${y} cm /Im Do Q`);
    object(
      n + 2,
      `/Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} ` +
        '/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode',
      page.jpeg,
    );
  });
  const xref = length;
  const count = offsets.length;
  const lines = offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`);
  add(`xref\n0 ${count}\n0000000000 65535 f \n${lines.join('')}`);
  add(`trailer\n<</Size ${count} /Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}
