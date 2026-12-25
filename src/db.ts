import type { Drawing } from './model';

export interface Project {
  id: string;
  name: string;
  created: number;
  /** Letzte Änderung an Projekt und Räumen oder hinzugefügte und gelöschte Fotos. */
  changed?: number;
  /** Stand, bis zu dem eine Sicherung exportiert wurde. */
  backup?: number;
}

/** `photos` sind die Fotos dieses Projekts. */
export const needsBackup = (p: Project, photos: Photo[]) =>
  (p.backup ?? -1) < Math.max(p.changed ?? p.created, ...photos.map((f) => f.changed ?? 0));

export interface Room {
  id: string;
  projectId: string;
  name: string;
  created: number;
}

/** Foto ohne Bilddaten: wird bei jeder Zeichenänderung neu gespeichert und bleibt daher klein. */
export interface Photo extends Drawing {
  id: string;
  roomId: string;
  name: string;
  created: number;
  /** Letzte Änderung an der Zeichnung oder am Namen. */
  changed?: number;
}

export interface ImageData {
  id: string;
  type: string;
  data: ArrayBuffer;
}

interface Thumb {
  id: string;
  url: string;
}

type Store = 'projects' | 'rooms' | 'photos' | 'images' | 'thumbs';

let connection: Promise<IDBDatabase> | null = null;

function connect(): Promise<IDBDatabase> {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('aufmass', 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('projects', { keyPath: 'id' });
      db.createObjectStore('rooms', { keyPath: 'id' }).createIndex('parent', 'projectId');
      db.createObjectStore('photos', { keyPath: 'id' }).createIndex('parent', 'roomId');
      db.createObjectStore('images', { keyPath: 'id' });
      db.createObjectStore('thumbs', { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = () => (connection = null);
      db.onversionchange = () => {
        db.close();
        connection = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  }).catch((e: unknown) => {
    connection = null;
    throw e;
  });
  return connection;
}

function attempt<T>(
  db: IDBDatabase,
  stores: Store[],
  mode: IDBTransactionMode,
  work: (t: IDBTransaction) => IDBRequest<T> | void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode, { durability: 'strict' });
    const req = work(t);
    // Erst melden, wenn die Daten wirklich geschrieben sind.
    t.oncomplete = () => resolve(req?.result as T);
    t.onabort = () => reject(t.error ?? new Error('Speichern abgebrochen'));
  });
}

async function run<T>(
  stores: Store[],
  mode: IDBTransactionMode,
  work: (t: IDBTransaction) => IDBRequest<T> | void,
): Promise<T> {
  try {
    return await attempt(await connect(), stores, mode, work);
  } catch (e) {
    if (e instanceof DOMException && e.name === 'QuotaExceededError') throw e;
    // Safari trennt die Verbindung manchmal im Hintergrund: einmal neu verbinden.
    const old = connection;
    connection = null;
    void old?.then((db) => db.close(), () => {});
    return attempt(await connect(), stores, mode, work);
  }
}

const byCreated = <T extends { created: number }>(list: T[]) => list.sort((a, b) => a.created - b.created);

const all = <T>(store: Store) => run<T[]>([store], 'readonly', (t) => t.objectStore(store).getAll());
const get = <T>(store: Store, id: string) =>
  run<T | undefined>([store], 'readonly', (t) => t.objectStore(store).get(id));
const put = (store: Store, value: object) =>
  run<void>([store], 'readwrite', (t) => void t.objectStore(store).put(value));

export const listProjects = async () => byCreated(await all<Project>('projects')).reverse();
export const listRooms = async () => byCreated(await all<Room>('rooms'));
export const listPhotos = async () => byCreated(await all<Photo>('photos'));
export const getProject = (id: string) => get<Project>('projects', id);
export const getRoom = (id: string) => get<Room>('rooms', id);
export const getPhoto = (id: string) => get<Photo>('photos', id);
export const getImage = (id: string) => get<ImageData>('images', id);
export const getThumb = async (id: string) => (await get<Thumb>('thumbs', id))?.url;
export const saveThumb = (id: string, url: string) => put('thumbs', { id, url } satisfies Thumb);

/** Merkt am Projekt vor, dass die letzte Sicherung veraltet ist. */
function touchProject(t: IDBTransaction, id: string): void {
  const store = t.objectStore('projects');
  const req = store.get(id) as IDBRequest<Project | undefined>;
  req.onsuccess = () => {
    if (req.result) store.put({ ...req.result, changed: Date.now() });
  };
}

function touchRoom(t: IDBTransaction, id: string, then?: () => void): void {
  const req = t.objectStore('rooms').get(id) as IDBRequest<Room | undefined>;
  req.onsuccess = () => {
    if (req.result) touchProject(t, req.result.projectId);
    then?.();
  };
}

export const saveProject = (p: Project) => put('projects', { ...p, changed: Date.now() });

/** Eingespielte Projekte entsprechen ihrer Sicherungsdatei und gelten als gesichert. */
export const addImportedProject = (p: Project) => put('projects', { ...p, changed: p.created, backup: p.created });

/** `at` ist der Beginn des Exports: spätere Änderungen gelten als nicht gesichert. */
export const markBackup = (id: string, at: number) =>
  run<void>(['projects'], 'readwrite', (t) => {
    const store = t.objectStore('projects');
    const req = store.get(id) as IDBRequest<Project | undefined>;
    req.onsuccess = () => {
      if (req.result) store.put({ ...req.result, backup: at });
    };
  });

export const saveRoom = (r: Room) =>
  run<void>(['projects', 'rooms'], 'readwrite', (t) => {
    t.objectStore('rooms').put(r);
    touchProject(t, r.projectId);
  });

/** Ein einziger Schreibvorgang ohne Umwege, damit auch beim sofortigen Schließen nichts fehlt. */
export const savePhoto = (p: Photo) =>
  run<void>(['photos'], 'readwrite', (t) => {
    t.objectStore('photos').put({ ...p, changed: Date.now() } satisfies Photo);
    t.commit();
  });

/** Legt Foto, Bilddaten und Vorschau gemeinsam an: ganz oder gar nicht. */
export function addPhoto(photo: Photo, image: ImageData, thumb: string): Promise<void> {
  return run<void>(['projects', 'rooms', 'photos', 'images', 'thumbs'], 'readwrite', (t) => {
    touchRoom(t, photo.roomId);
    t.objectStore('photos').put(photo);
    t.objectStore('images').put(image);
    t.objectStore('thumbs').put({ id: photo.id, url: thumb } satisfies Thumb);
  });
}

function dropPhoto(t: IDBTransaction, id: string): void {
  for (const s of ['photos', 'images', 'thumbs']) t.objectStore(s).delete(id);
}

function dropRoom(t: IDBTransaction, id: string): void {
  t.objectStore('rooms').delete(id);
  const req = t.objectStore('photos').index('parent').getAllKeys(id);
  req.onsuccess = () => req.result.forEach((k) => dropPhoto(t, String(k)));
}

export const deletePhoto = (p: Photo) =>
  run<void>(['projects', 'rooms', 'photos', 'images', 'thumbs'], 'readwrite', (t) => {
    touchRoom(t, p.roomId);
    dropPhoto(t, p.id);
  });

export const deleteRoom = (id: string) =>
  run<void>(['projects', 'rooms', 'photos', 'images', 'thumbs'], 'readwrite', (t) =>
    touchRoom(t, id, () => dropRoom(t, id)),
  );

export const deleteProject = (id: string) =>
  run<void>(['projects', 'rooms', 'photos', 'images', 'thumbs'], 'readwrite', (t) => {
    t.objectStore('projects').delete(id);
    const req = t.objectStore('rooms').index('parent').getAllKeys(id);
    req.onsuccess = () => req.result.forEach((k) => dropRoom(t, String(k)));
  });
