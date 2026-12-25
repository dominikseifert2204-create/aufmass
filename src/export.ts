import { parseBackup, type Backup } from './backup';
import { writeCsv } from './csv';
import * as db from './db';
import { legendOf } from './legend';
import { writePdf, type PdfPage } from './pdf';
import { decode, encode, release, rotated } from './photo';
import { renderPicture } from './render';
import type { Unit } from './units';
import { readZip, writeZip } from './zip';

const PDF_EDGE = 2400;

export function fileName(parts: string[], extension: string): string {
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, '0');
  const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  const name = [...parts, day].join('_').normalize('NFC');
  // In Windows verbotene Zeichen ersetzen.
  return `${name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').slice(0, 120)}.${extension}`;
}

function required<T>(v: T | undefined): T {
  if (v === undefined) throw new Error('Eintrag nicht gefunden');
  return v;
}

const photosOf = async (roomId: string) => (await db.listPhotos()).filter((p) => p.roomId === roomId);
const roomsOf = async (projectId: string) => (await db.listRooms()).filter((r) => r.projectId === projectId);

/** Foto mit allen Maßen in voller Auflösung oder verkleinert. */
async function picture(photo: db.Photo, unit: Unit, edge: number): Promise<HTMLCanvasElement> {
  const image = required(await db.getImage(photo.id));
  const base = await decode(new Blob([image.data], { type: image.type }));
  const turned = rotated(base, photo.rotation);
  try {
    return renderPicture(turned, photo.shapes, unit, edge);
  } finally {
    if (turned !== base) release(turned);
    release(base);
  }
}

export async function exportPng(photo: db.Photo, unit: Unit): Promise<File> {
  const room = required(await db.getRoom(photo.roomId));
  const project = required(await db.getProject(room.projectId));
  const canvas = await picture(photo, unit, Infinity);
  const blob = await encode(canvas, 'image/png');
  release(canvas);
  return new File([blob], fileName([project.name, room.name, photo.name], 'png'), { type: 'image/png' });
}

export async function exportPdf(roomId: string, unit: Unit): Promise<File> {
  const room = required(await db.getRoom(roomId));
  const project = required(await db.getProject(room.projectId));
  const photos = await photosOf(roomId);
  const pages: PdfPage[] = [];
  for (const [i, photo] of photos.entries()) {
    const canvas = await picture(photo, unit, PDF_EDGE);
    const blob = await encode(canvas);
    pages.push({
      title: `${project.name} › ${room.name} › ${photo.name}   (${i + 1}/${photos.length})`,
      jpeg: new Uint8Array(await blob.arrayBuffer()),
      width: canvas.width,
      height: canvas.height,
      legend: legendOf(photo.shapes, unit),
    });
    release(canvas);
  }
  return new File([writePdf(pages)], fileName([project.name, room.name], 'pdf'), { type: 'application/pdf' });
}

/** Maßliste eines Raums oder des ganzen Projekts. */
export async function exportCsv(projectId: string, roomId: string | null, unit: Unit): Promise<File> {
  const project = required(await db.getProject(projectId));
  const rooms = (await roomsOf(projectId)).filter((r) => roomId === null || r.id === roomId);
  const rows = [];
  for (const room of rooms) {
    for (const p of await photosOf(room.id)) {
      rows.push({ project: project.name, room: room.name, photo: p.name, shapes: p.shapes });
    }
  }
  const names = roomId === null ? [project.name] : [project.name, ...rooms.map((r) => r.name)];
  return new File([writeCsv(rows, unit)], fileName([...names, 'Maße'], 'csv'), { type: 'text/csv' });
}

export async function exportBackup(projectId: string): Promise<File> {
  const project = required(await db.getProject(projectId));
  const images: { name: string; data: Uint8Array<ArrayBuffer> }[] = [];
  const rooms: Backup['rooms'] = [];
  for (const room of await roomsOf(projectId)) {
    const photos: Backup['rooms'][number]['photos'] = [];
    for (const p of await photosOf(room.id)) {
      const image = required(await db.getImage(p.id));
      const number = String(images.length + 1).padStart(3, '0');
      const file = `fotos/${number}.${image.type === 'image/png' ? 'png' : 'jpg'}`;
      images.push({ name: file, data: new Uint8Array(image.data) });
      photos.push({
        name: p.name,
        created: p.created,
        rotation: p.rotation,
        shapes: [...p.shapes],
        file,
        type: image.type,
        thumb: (await db.getThumb(p.id)) ?? 'data:image/jpeg;base64,',
      });
    }
    rooms.push({ name: room.name, created: room.created, photos });
  }
  const backup: Backup = {
    format: 'aufmass',
    version: 2,
    project: { name: project.name, created: project.created },
    rooms,
  };
  const json = new TextEncoder().encode(JSON.stringify(backup));
  const zip = writeZip([{ name: 'projekt.json', data: json }, ...images]);
  return new File([zip], fileName(['WoKabelHeft-Sicherung', project.name], 'zip'), { type: 'application/zip' });
}

/** Legt immer ein neues Projekt an; vorhandene Projekte bleiben unverändert. */
export async function importBackup(file: Blob): Promise<string> {
  const files = await readZip(file);
  const json = files.get('projekt.json');
  if (!json) throw new Error('Das ist keine WoKabelHeft-Sicherung.');
  const backup = parseBackup(new TextDecoder().decode(await json()));

  const names = new Set((await db.listProjects()).map((p) => p.name));
  let name = backup.project.name;
  for (let i = 1; names.has(name); i++) {
    name = `${backup.project.name} (eingespielt${i > 1 ? ` ${i}` : ''})`;
  }
  const projectId = crypto.randomUUID();
  try {
    for (const r of backup.rooms) {
      const roomId = crypto.randomUUID();
      await db.saveRoom({ id: roomId, projectId, name: r.name, created: r.created });
      for (const p of r.photos) {
        const load = files.get(p.file);
        if (!load) throw new Error('In der Sicherung fehlt ein Foto.');
        const data = await load();
        const id = crypto.randomUUID();
        await db.addPhoto(
          { id, roomId, name: p.name, created: p.created, rotation: p.rotation, shapes: p.shapes },
          { id, type: p.type, data: data.buffer },
          p.thumb,
        );
      }
    }
    // Das Projekt selbst zuletzt: es erscheint nur, wenn alles vollständig ist.
    await db.addImportedProject({ id: projectId, name, created: Date.now() });
  } catch (e) {
    await db.deleteProject(projectId);
    throw e;
  }
  return projectId;
}
