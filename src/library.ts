import * as db from './db';
import { askConfirm, askText } from './dialogs';
import { measuresOf } from './measures';

export type Place =
  | { view: 'projects' }
  | { view: 'project'; id: string }
  | { view: 'room'; id: string }
  | { view: 'photo'; id: string };

interface Item {
  title: string;
  info: string;
  warning?: boolean;
  thumb?: string | undefined;
  open: () => void;
  rename: (name: string) => Promise<void>;
  deleteText: string;
  remove: () => Promise<void>;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function photosIn(p: db.Project, rooms: db.Room[], photos: db.Photo[]): db.Photo[] {
  const ids = new Set(rooms.filter((r) => r.projectId === p.id).map((r) => r.id));
  return photos.filter((f) => ids.has(f.roomId));
}

function progress(photos: db.Photo[]): string {
  const m = photos.flatMap((p) => measuresOf(p.shapes));
  return `${m.filter((s) => s.mm !== null).length} von ${m.length} Maßen`;
}

/** Listen für Projekte, Räume und Fotos. */
export class Library {
  /** Verhindert, dass eine langsam geladene Liste eine neuere überschreibt. */
  private turn = 0;
  private place: Place = { view: 'projects' };

  constructor(
    private readonly ui: {
      title: HTMLElement;
      back: HTMLElement;
      add: HTMLButtonElement;
      photoButtons: HTMLElement;
      exportButton: HTMLElement;
      importButton: HTMLElement;
      reminder: HTMLElement;
      reminderText: HTMLElement;
      backupNow: HTMLElement;
      items: HTMLElement;
      empty: HTMLElement;
    },
    private readonly go: (p: Place) => void,
    private readonly guard: (work: Promise<unknown>) => Promise<boolean>,
  ) {
    ui.add.addEventListener('click', () => void this.guard(this.create()));
  }

  async show(place: Exclude<Place, { view: 'photo' }>): Promise<void> {
    const turn = ++this.turn;
    const [projects, rooms, photos] = await Promise.all([db.listProjects(), db.listRooms(), db.listPhotos()]);
    let title = 'WoKabelHeft';
    let items: Item[];
    let empty: string;
    if (place.view === 'projects') {
      items = projects.map((p) => this.projectItem(p, rooms, photos));
      empty = 'Noch kein Projekt. Lege mit „Neues Projekt“ das erste an.';
    } else if (place.view === 'project') {
      const project = projects.find((p) => p.id === place.id);
      if (!project) return this.go({ view: 'projects' });
      title = project.name;
      items = rooms.filter((r) => r.projectId === place.id).map((r) => this.roomItem(r, photos));
      empty = 'Noch kein Raum. Lege mit „Neuer Raum“ den ersten an.';
    } else {
      const room = rooms.find((r) => r.id === place.id);
      if (!room) return this.go({ view: 'projects' });
      const project = projects.find((p) => p.id === room.projectId);
      title = `${project?.name ?? ''} › ${room.name}`;
      items = await Promise.all(photos.filter((p) => p.roomId === place.id).map((p) => this.photoItem(p)));
      empty = 'Noch kein Foto. Nimm eines auf oder wähle es aus der Mediathek.';
    }
    if (turn !== this.turn) return;
    const open = projects.filter((p) => db.needsBackup(p, photosIn(p, rooms, photos)));
    const here = place.view === 'project' && open.some((p) => p.id === place.id);
    this.ui.reminder.hidden = place.view === 'projects' ? open.length === 0 : !here;
    this.ui.backupNow.hidden = !here;
    this.ui.reminderText.textContent = here
      ? 'Dieses Projekt hat Änderungen ohne Sicherung. Der Browser kann lokale Daten löschen.'
      : `${count(open.length, 'Projekt hat', 'Projekte haben')} Änderungen ohne Sicherung. Der Browser kann lokale Daten löschen. Projekt öffnen und sichern.`;
    this.ui.exportButton.hidden = place.view === 'projects' || (place.view === 'room' && items.length === 0);
    this.ui.importButton.hidden = place.view !== 'projects';
    this.place = place;
    this.ui.title.textContent = title;
    this.ui.back.hidden = place.view === 'projects';
    this.ui.add.hidden = place.view === 'room';
    this.ui.add.textContent = place.view === 'projects' ? 'Neues Projekt' : 'Neuer Raum';
    this.ui.photoButtons.hidden = place.view !== 'room';
    this.ui.empty.textContent = items.length === 0 ? empty : '';
    this.ui.items.replaceChildren(...items.map((i) => this.row(i)));
  }

  private async create(): Promise<void> {
    const place = this.place;
    const base = { id: crypto.randomUUID(), created: Date.now() };
    if (place.view === 'projects') {
      const name = await askText('Name des Projekts', '', false);
      if (name === null) return;
      await db.saveProject({ ...base, name });
      this.go({ view: 'project', id: base.id });
    } else if (place.view === 'project') {
      const name = await askText('Name des Raums', '', false);
      if (name === null) return;
      await db.saveRoom({ ...base, projectId: place.id, name });
      this.go({ view: 'room', id: base.id });
    }
  }

  private projectItem(p: db.Project, allRooms: db.Room[], allPhotos: db.Photo[]): Item {
    const rooms = allRooms.filter((r) => r.projectId === p.id);
    const photos = photosIn(p, allRooms, allPhotos);
    const unsaved = db.needsBackup(p, photos);
    const content = `${count(rooms.length, 'Raum', 'Räume')}, ${count(photos.length, 'Foto', 'Fotos')}`;
    return {
      title: p.name,
      info: `${content}, ${progress(photos)} – ${
        unsaved
          ? p.backup === undefined ? 'noch nie gesichert' : 'Änderungen nicht gesichert'
          : `gesichert am ${new Date(p.backup!).toLocaleDateString('de-DE')}`
      }`,
      warning: unsaved,
      open: () => this.go({ view: 'project', id: p.id }),
      rename: (name) => db.saveProject({ ...p, name }),
      deleteText: `Das Projekt „${p.name}“ mit ${content} und allen Maßen wird endgültig gelöscht.`,
      remove: () => db.deleteProject(p.id),
    };
  }

  private roomItem(r: db.Room, allPhotos: db.Photo[]): Item {
    const photos = allPhotos.filter((f) => f.roomId === r.id);
    const content = count(photos.length, 'Foto', 'Fotos');
    return {
      title: r.name,
      info: `${content}, ${progress(photos)}`,
      open: () => this.go({ view: 'room', id: r.id }),
      rename: (name) => db.saveRoom({ ...r, name }),
      deleteText: `Der Raum „${r.name}“ mit ${content} und allen Maßen wird endgültig gelöscht.`,
      remove: () => db.deleteRoom(r.id),
    };
  }

  private async photoItem(p: db.Photo): Promise<Item> {
    return {
      title: p.name,
      info: progress([p]),
      thumb: await db.getThumb(p.id),
      open: () => this.go({ view: 'photo', id: p.id }),
      rename: (name) => db.savePhoto({ ...p, name }),
      deleteText: `„${p.name}“ mit allen Maßen wird endgültig gelöscht.`,
      remove: () => db.deletePhoto(p),
    };
  }

  private row(item: Item): HTMLElement {
    const li = document.createElement('li');
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'open';
    if (item.thumb) {
      const img = document.createElement('img');
      img.src = item.thumb;
      img.alt = '';
      open.append(img);
    }
    const text = document.createElement('span');
    const title = document.createElement('b');
    title.textContent = item.title;
    const info = document.createElement('small');
    info.textContent = item.info;
    if (item.warning) info.className = 'warn';
    text.append(title, info);
    open.append(text);
    open.addEventListener('click', item.open);

    const action = (label: string, className: string, work: () => Promise<boolean>) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.className = className;
      b.setAttribute('aria-label', `${item.title}: ${label}`);
      b.addEventListener('click', () => {
        void this.guard(
          work().then((changed) => {
            if (changed && this.place.view !== 'photo') return this.show(this.place);
            return undefined;
          }),
        );
      });
      return b;
    };
    li.append(
      open,
      action('Umbenennen', '', async () => {
        const name = await askText('Neuer Name', item.title, false);
        if (name === null || name === item.title) return false;
        await item.rename(name);
        return true;
      }),
      action('Löschen', 'danger', async () => {
        if (!(await askConfirm('Wirklich löschen?', item.deleteText, 'Löschen'))) return false;
        await item.remove();
        return true;
      }),
    );
    return li;
  }
}
