import { describe, expect, it } from 'vitest';
import { parseBackup, type Backup } from '../src/backup';
import { writeCsv } from '../src/csv';
import type { Shape } from '../src/model';
import { pdfText } from '../src/pdf';
import { crc32, readZip, writeZip } from '../src/zip';

const shape = (text: string, mm: number | null, kind: Shape['kind'] = 'measure'): Shape => ({
  id: text, kind, color: '#e5131d', a: { x: 0, y: 0 }, b: { x: 1, y: 1 }, text, mm,
});
const bytes = (s: string) => new TextEncoder().encode(s);

describe('ZIP', () => {
  it('kennt die Standard-Prüfsumme', () => expect(crc32(bytes('123456789'))).toBe(0xcbf43926));
  it('liest Geschriebenes unverändert', async () => {
    const zip = await readZip(writeZip([{ name: 'ä.txt', data: bytes('Küche') }, { name: 'leer', data: bytes('') }]));
    expect([...zip.keys()]).toEqual(['ä.txt', 'leer']);
    expect(new TextDecoder().decode(await zip.get('ä.txt')!())).toBe('Küche');
  });
  it('erkennt abgeschnittene und veränderte Dateien', async () => {
    const blob = writeZip([{ name: 'a', data: bytes('Inhalt') }]);
    await expect(readZip(blob.slice(0, blob.size - 5))).rejects.toThrow();
    await expect(readZip(new Blob(['x']))).rejects.toThrow();
    const raw = new Uint8Array(await blob.arrayBuffer());
    raw[33]! ^= 1;
    await expect((await readZip(new Blob([raw]))).get('a')!()).rejects.toThrow(/beschädigt/);
  });
});

it('CSV: Semikolon, Komma, Anführungszeichen und keine Formeln', async () => {
  const blob = writeCsv(
    [{ project: 'Haus; Anbau', room: '=1+1', photo: 'F "1"', shapes: [shape('M1', 1235), shape('Notiz', null, 'note'), shape('M2', null)] }],
    'cm',
  );
  const raw = new Uint8Array(await blob.arrayBuffer());
  expect([...raw.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  expect((await blob.text()).replace('\uFEFF', '').split('\r\n')).toEqual([
    'Projekt;Raum;Foto;Nr.;Bezeichnung;Maß;Einheit',
    `"Haus; Anbau";'=1+1;"F ""1""";1;M1;123,5;cm`,
    `"Haus; Anbau";'=1+1;"F ""1""";2;M2;;cm`,
    '',
  ]);
});

it('PDF-Text kann Umlaute und Sonderzeichen', () => {
  expect(pdfText('Kü›€漢')).toBe('<4bfc9b803f>');
});

describe('Sicherung prüfen', () => {
  const good: Backup = {
    format: 'aufmass', version: 2, project: { name: 'P', created: 1 },
    rooms: [{ name: 'R', created: 2, photos: [{ name: 'F', created: 3, rotation: 1, shapes: [shape('M1', 5)], file: 'fotos/001.jpg', type: 'image/jpeg', thumb: 'data:image/jpeg;base64,AA==' }] }],
  };
  const edited = (change: (b: any) => void) => {
    const b = structuredClone(good);
    change(b);
    return () => parseBackup(JSON.stringify(b));
  };
  it('nimmt gültige an', () => expect(parseBackup(JSON.stringify(good))).toEqual(good));
  it('liest Sicherungen der Version 1', () => {
    expect(edited((b) => (b.version = 1))()).toEqual(good);
  });
  it('prüft Leitungen und Symbole', () => {
    const cable = { ...shape('L1', null, 'cable'), points: [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }], info: 'NYM-J 3x1,5' };
    const symbol = { ...shape('', null, 'symbol'), symbol: 'socket' };
    const put = (...s: object[]) => edited((b) => (b.rooms[0].photos[0].shapes = s));
    expect(put(cable, symbol)().rooms[0]!.photos[0]!.shapes).toEqual([cable, symbol]);
    expect(put({ ...cable, points: [{ x: 0, y: 0 }] })).toThrow();
    expect(put({ ...cable, points: undefined })).toThrow();
    expect(put({ ...symbol, symbol: 'x' })).toThrow();
  });
  it('lehnt ungültige ab', () => {
    expect(() => parseBackup('{')).toThrow();
    expect(edited((b) => (b.format = 'x'))).toThrow();
    expect(edited((b) => (b.version = 3))).toThrow(/neueren Version/);
    expect(edited((b) => (b.rooms[0].photos[0].shapes[0].a.x = 5))).toThrow();
    expect(edited((b) => (b.rooms[0].photos[0].shapes[0].mm = '5'))).toThrow();
    expect(edited((b) => (b.rooms[0].photos[0].type = 'image/svg+xml'))).toThrow();
    expect(edited((b) => delete b.rooms[0].photos)).toThrow();
  });
});
