import { expect, it } from 'vitest';
import { pdfText, writePdf, type PdfPage } from '../src/pdf';

const image = { jpeg: new Uint8Array(1), width: 4, height: 3 };
const page = (section: number, legend = 0): PdfPage => ({
  ...image, title: 'T', section,
  legend: legend ? [{ title: 'Leitungen', entries: Array.from({ length: legend }, () => ({ color: '#0a6cff', text: 'x'.repeat(80) })) }] : [],
});
const cover = (names: string[]) => ({ title: 'Haus', date: 'Stand', key: image, notes: [], sections: names.map((name) => ({ name, photos: 1 })) });

it('Deckblatt nennt die richtigen Seiten, auch nach langen Legenden', async () => {
  const text = await writePdf([page(0, 80), page(2)], cover(['Küche', 'Leer', 'Bad'])).text();
  const total = Number(/\/Count (\d+)/.exec(text)![1]);
  expect(total).toBeGreaterThan(3);
  expect(text).toContain(`${pdfText('Seite 2')} Tj`);
  expect(text).toContain(`${pdfText(`Seite ${total}`)} Tj`);
  expect(text).toContain(pdfText(`Seite ${total} von ${total}`));
});

it('sehr viele Räume laufen auf weitere Inhaltsseiten', async () => {
  const names = Array.from({ length: 90 }, (_, i) => `Raum ${i + 1}`);
  const text = await writePdf(names.map((_, i) => page(i)), cover(names)).text();
  const total = Number(/\/Count (\d+)/.exec(text)![1]);
  for (const n of names) expect(text).toContain(`${pdfText(n)} Tj`);
  expect(text).toContain(`${pdfText(`Seite ${total}`)} Tj`);
});
