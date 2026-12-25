import * as db from './db';
import { askText } from './dialogs';
import { Editor, type Tool } from './editor';
import { KeypadSource } from './keypad';
import { Library, type Place } from './library';
import { MeasurePanel } from './measure-panel';
import { COLORS } from './model';
import { decode, encode, loadPhoto, release, thumbnail } from './photo';

const PLACE_KEY = 'aufmass.ort';

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const e = document.getElementById(id);
  if (!e) throw new Error(`Element fehlt: ${id}`);
  return e as T;
}

const editor = new Editor(el<HTMLCanvasElement>('canvas'));
const panel = new MeasurePanel(el('measure-panel'), editor, new KeypadSource(el('keypad')));
const hint = el('hint');
/** Das im Editor geöffnete Foto. */
let current: db.Photo | null = null;
let place: Place = { view: 'projects' };
let navigation = 0;

// ---------- Fehler ----------

function showError(e: unknown): void {
  console.error(e);
  const full = e instanceof DOMException && e.name === 'QuotaExceededError';
  el('error-text').textContent = full
    ? 'Nicht gespeichert: Der Speicher ist voll. Gib auf dem iPad Platz frei und wiederhole die letzte Änderung.'
    : 'Es ist ein Fehler aufgetreten. Die letzte Änderung wurde möglicherweise nicht gespeichert.';
  el('error').hidden = false;
}

async function guard(work: Promise<unknown>): Promise<boolean> {
  try {
    await work;
    return true;
  } catch (e) {
    showError(e);
    return false;
  }
}

el('error-close').addEventListener('click', () => (el('error').hidden = true));

// ---------- Navigation ----------

const library = new Library(
  {
    title: el('title'),
    back: el('back'),
    add: el<HTMLButtonElement>('add'),
    photoButtons: el('photo-buttons'),
    items: el('items'),
    empty: el('empty'),
  },
  (p) => void guard(go(p)),
  guard,
);

async function go(target: Place): Promise<void> {
  const turn = ++navigation;
  if (target.view === 'photo') {
    const [photo, image] = await Promise.all([db.getPhoto(target.id), db.getImage(target.id)]);
    if (!photo || !image) return go({ view: 'projects' });
    const canvas = await decode(new Blob([image.data], { type: image.type }));
    if (turn !== navigation) {
      release(canvas);
      return;
    }
    current = photo;
    el('library-view').hidden = true;
    el('editor-view').hidden = false;
    el('photo-name').textContent = photo.name;
    editor.open(canvas, { rotation: photo.rotation, shapes: photo.shapes });
  } else {
    await closePhoto();
    if (turn !== navigation) return;
    await library.show(target);
    if (turn !== navigation) return;
    el('editor-view').hidden = true;
    el('library-view').hidden = false;
  }
  place = target;
  localStorage.setItem(PLACE_KEY, JSON.stringify(target));
}

async function closePhoto(): Promise<void> {
  if (!current) return;
  panel.stop();
  const { id } = current;
  const picture = editor.renderPicture(480);
  current = null;
  editor.close();
  if (!picture) return;
  const url = picture.toDataURL('image/jpeg', 0.75);
  release(picture);
  await db.saveThumb(id, url);
}

el('back').addEventListener('click', () => void guard(goUp()));
el('editor-back').addEventListener('click', () => void guard(goUp()));

async function goUp(): Promise<void> {
  if (current) await go({ view: 'room', id: current.roomId });
  else if (place.view === 'room') {
    const room = await db.getRoom(place.id);
    await go(room ? { view: 'project', id: room.projectId } : { view: 'projects' });
  } else await go({ view: 'projects' });
}

function lastPlace(): Place {
  try {
    const p = JSON.parse(localStorage.getItem(PLACE_KEY) ?? '') as Place;
    if (p.view === 'projects') return p;
    if (['project', 'room', 'photo'].includes(p.view) && typeof p.id === 'string') return p;
  } catch {
    // Erster Start oder unlesbarer Eintrag: mit der Projektliste beginnen.
  }
  return { view: 'projects' };
}

// ---------- Speichern ----------

editor.onSave = (drawing) => {
  if (!current) return;
  current = { ...current, ...drawing };
  void guard(db.savePhoto(current));
};

// Beim Wechsel in den Hintergrund auch eine angefangene Maßeingabe sichern.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') panel.flush();
});
window.addEventListener('pagehide', () => panel.flush());

async function showStorage(): Promise<void> {
  const persisted = (await navigator.storage?.persisted?.()) ?? false;
  el('storage').textContent = persisted
    ? 'Dauerhafter Speicher: zugesagt. Alles liegt nur auf diesem Gerät.'
    : 'Dauerhafter Speicher: nicht zugesagt. Alles liegt nur auf diesem Gerät, und Safari kann es löschen.';
}

async function requestStorage(): Promise<void> {
  await navigator.storage?.persist?.();
  await showStorage();
}

// ---------- Fotos hinzufügen ----------

async function addPhotos(files: File[], roomId: string): Promise<void> {
  const existing = (await db.listPhotos()).filter((p) => p.roomId === roomId);
  let number = existing.length;
  let last = '';
  const failed: string[] = [];
  for (const file of files) {
    let canvas: HTMLCanvasElement;
    try {
      canvas = await loadPhoto(file);
    } catch (e) {
      console.error(e);
      failed.push(file.name);
      continue;
    }
    const names = new Set(existing.map((p) => p.name));
    do number++;
    while (names.has(`Foto ${number}`));
    const photo: db.Photo = {
      id: crypto.randomUUID(),
      roomId,
      name: `Foto ${number}`,
      created: Date.now(),
      rotation: 0,
      shapes: [],
    };
    const thumb = thumbnail(canvas, 480);
    const blob = await encode(canvas);
    release(canvas);
    await db.addPhoto(photo, { id: photo.id, type: blob.type, data: await blob.arrayBuffer() }, thumb);
    last = photo.id;
  }
  void requestStorage();
  // Ein einzelnes Foto gleich öffnen, bei mehreren in der Übersicht bleiben.
  if (files.length === 1 && last) await go({ view: 'photo', id: last });
  else await go({ view: 'room', id: roomId });
  if (failed.length > 0) {
    el('error-text').textContent = `Konnte nicht geöffnet werden: ${failed.join(', ')}`;
    el('error').hidden = false;
  }
}

let adding = false;
for (const name of ['camera', 'library']) {
  const input = el<HTMLInputElement>(`${name}-input`);
  el(name).addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const files = [...(input.files ?? [])];
    if (files.length === 0 || place.view !== 'room' || adding) return;
    adding = true;
    el('busy').hidden = false;
    await guard(addPhotos(files, place.id));
    input.value = '';
    el('busy').hidden = true;
    adding = false;
  });
}

// ---------- Editor ----------

const HINTS: Record<Tool, string> = {
  select: 'Form antippen. An den Kreisen ziehen ändert die Endpunkte.',
  measure: 'Linie ziehen – oder Startpunkt und Endpunkt einzeln antippen.',
  arrow: 'Pfeil ziehen. Die Spitze ist dort, wo du loslässt.',
  rect: 'Rechteck von Ecke zu Ecke ziehen.',
  note: 'Stelle für die Notiz antippen.',
};

const toolButtons = [...document.querySelectorAll<HTMLButtonElement>('#tools button')];
for (const b of toolButtons) b.addEventListener('click', () => editor.setTool(b.dataset.tool as Tool));

const colorButtons = COLORS.map((c) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute('aria-label', c.name);
  b.innerHTML = `<svg viewBox="0 0 34 34"><circle cx="17" cy="17" r="14" fill="${c.value}"/></svg>`;
  b.addEventListener('click', () => editor.setColor(c.value));
  el('colors').append(b);
  return { b, value: c.value };
});

el('rotate').addEventListener('click', () => editor.rotate());
el('fit').addEventListener('click', () => editor.fit());
el('undo').addEventListener('click', () => {
  panel.flush();
  editor.undo();
});
el('redo').addEventListener('click', () => {
  panel.flush();
  editor.redo();
});
el('measure').addEventListener('click', () => (panel.open ? panel.stop() : panel.start()));
el('delete').addEventListener('click', () => editor.deleteSelected());
el('snap').addEventListener('click', () => {
  editor.snap = !editor.snap;
  update();
});
el('finger').addEventListener('click', () => {
  editor.fingerDraws = !editor.fingerDraws;
  update();
});

el('edit-text').addEventListener('click', async () => {
  const s = editor.selected;
  if (!s) return;
  const note = s.kind === 'note';
  const text = await askText(note ? 'Notiz' : 'Bezeichnung der Maßlinie', s.text, note);
  if (text !== null) editor.setSelectedText(text);
});

editor.onPlaceNote = async (at) => {
  const text = await askText('Notiz', '', true);
  if (text !== null) editor.addNote(at, text);
};

// Hinweis ausblenden, solange gezeichnet wird: er würde den oberen Bildrand verdecken.
const canvas = el('canvas');
canvas.addEventListener('pointerdown', () => el('stage').classList.add('touching'));
for (const t of ['pointerup', 'pointercancel']) {
  canvas.addEventListener(t, () => el('stage').classList.remove('touching'));
}

// Safari: Zoomen der ganzen Seite verhindern.
for (const t of ['gesturestart', 'gesturechange']) {
  document.addEventListener(t, (e) => e.preventDefault(), { passive: false });
}

function update(): void {
  el<HTMLButtonElement>('undo').disabled = !editor.canUndo;
  el<HTMLButtonElement>('redo').disabled = !editor.canRedo;
  for (const b of toolButtons) b.setAttribute('aria-pressed', String(b.dataset.tool === editor.tool));
  el('tools-bar').hidden = panel.open;
  const measure = el<HTMLButtonElement>('measure');
  measure.disabled = !editor.shapes.some((s) => s.kind === 'measure');
  measure.setAttribute('aria-pressed', String(panel.open));
  el('measure-label').textContent = panel.open ? 'Fertig' : 'Messen';
  const sel = editor.selected;
  const color = sel?.color ?? editor.color;
  for (const c of colorButtons) c.b.setAttribute('aria-pressed', String(c.value === color));
  el('snap').setAttribute('aria-pressed', String(editor.snap));
  el('finger').hidden = !editor.penSeen;
  el('finger').setAttribute('aria-pressed', String(editor.fingerDraws));
  el('selection').hidden = !sel;
  const editText = el('edit-text');
  editText.hidden = sel?.kind !== 'note' && sel?.kind !== 'measure';
  editText.textContent = sel?.kind === 'note' ? 'Text ändern' : 'Umbenennen';
  hint.textContent = panel.open
    ? ''
    : editor.pending
      ? 'Startpunkt gesetzt. Jetzt den Endpunkt antippen. Zoomen ist möglich.'
      : HINTS[editor.tool];
}

editor.onChange = () => {
  update();
  panel.update();
};
update();
void guard(go(lastPlace()));
void guard(showStorage());
