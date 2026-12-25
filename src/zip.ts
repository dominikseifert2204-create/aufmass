/** Kleines ZIP-Format ohne Kompression: Fotos sind bereits komprimiert. */

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]!) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function record(size: number, fill: (v: DataView) => void): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(size);
  fill(new DataView(bytes.buffer));
  return bytes;
}

export function writeZip(files: { name: string; data: Uint8Array<ArrayBuffer> }[], date = new Date()): Blob {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const body: BlobPart[] = [];
  const directory: BlobPart[] = [];
  let offset = 0;
  let directorySize = 0;
  for (const f of files) {
    const name = new TextEncoder().encode(f.name);
    const crc = crc32(f.data);
    // Gemeinsame Felder beider Kopfsätze ab "benötigte Version".
    const common = (v: DataView, at: number) => {
      v.setUint16(at, 20, true);
      v.setUint16(at + 2, 0x0800, true); // Dateinamen in UTF-8
      v.setUint16(at + 6, time, true);
      v.setUint16(at + 8, day, true);
      v.setUint32(at + 10, crc, true);
      v.setUint32(at + 14, f.data.length, true);
      v.setUint32(at + 18, f.data.length, true);
      v.setUint16(at + 22, name.length, true);
    };
    const start = offset;
    body.push(record(30, (v) => (v.setUint32(0, 0x04034b50, true), common(v, 4))), name, f.data);
    offset += 30 + name.length + f.data.length;
    directory.push(
      record(46, (v) => {
        v.setUint32(0, 0x02014b50, true);
        v.setUint16(4, 20, true);
        common(v, 6);
        v.setUint32(42, start, true);
      }),
      name,
    );
    directorySize += 46 + name.length;
  }
  const end = record(22, (v) => {
    v.setUint32(0, 0x06054b50, true);
    v.setUint16(8, files.length, true);
    v.setUint16(10, files.length, true);
    v.setUint32(12, directorySize, true);
    v.setUint32(16, offset, true);
  });
  return new Blob([...body, ...directory, end], { type: 'application/zip' });
}

const broken = () => new Error('Die Datei ist keine vollständige ZIP-Datei.');

/** Liest das Verzeichnis; Inhalte werden erst bei Bedarf geladen und geprüft. */
export async function readZip(file: Blob): Promise<Map<string, () => Promise<Uint8Array<ArrayBuffer>>>> {
  const view = async (from: number, to: number) => {
    if (from < 0 || to > file.size) throw broken();
    return new DataView(await file.slice(from, to).arrayBuffer());
  };
  const tailStart = Math.max(0, file.size - 65557);
  const tail = await view(tailStart, file.size);
  let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw broken();
  const count = tail.getUint16(e + 10, true);
  const size = tail.getUint32(e + 12, true);
  const start = tail.getUint32(e + 16, true);
  const dir = await view(start, start + size);
  const result = new Map<string, () => Promise<Uint8Array<ArrayBuffer>>>();
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > size || dir.getUint32(p, true) !== 0x02014b50) throw broken();
    const method = dir.getUint16(p + 10, true);
    const crc = dir.getUint32(p + 16, true);
    const packed = dir.getUint32(p + 20, true);
    const nameLength = dir.getUint16(p + 28, true);
    const next = p + 46 + nameLength + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
    if (next > size) throw broken();
    const local = dir.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, p + 46, nameLength));
    p = next;
    result.set(name, async () => {
      const head = await view(local, local + 30);
      const from = local + 30 + head.getUint16(26, true) + head.getUint16(28, true);
      if (from + packed > file.size) throw broken();
      let part: Blob = file.slice(from, from + packed);
      if (method === 8) {
        // Am PC neu gepackte Datei
        part = await new Response(part.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
      } else if (method !== 0) throw broken();
      const data = new Uint8Array(await part.arrayBuffer());
      if (crc32(data) !== crc) throw new Error('Die Datei ist beschädigt.');
      return data;
    });
  }
  return result;
}
