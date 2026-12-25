import { askConfirm, askText } from './dialogs';
import { Editor, type Tool } from './editor';
import { KeypadSource } from './keypad';
import { MeasurePanel } from './measure-panel';
import { COLORS } from './model';
import { loadPhoto } from './photo';

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const e = document.getElementById(id);
  if (!e) throw new Error(`Element fehlt: ${id}`);
  return e as T;
}

const editor = new Editor(el<HTMLCanvasElement>('canvas'));
const panel = new MeasurePanel(el('measure-panel'), editor, new KeypadSource(el('keypad')));
const hint = el('hint');
let busy = false;

const HINTS: Record<Tool, string> = {
  select: 'Form antippen. An den Kreisen ziehen ändert die Endpunkte.',
  measure: 'Linie ziehen – oder Startpunkt und Endpunkt einzeln antippen.',
  arrow: 'Pfeil ziehen. Die Spitze ist dort, wo du loslässt.',
  rect: 'Rechteck von Ecke zu Ecke ziehen.',
  note: 'Stelle für die Notiz antippen.',
};

// ---------- Foto ----------

async function openFile(input: HTMLInputElement): Promise<void> {
  const file = input.files?.[0];
  input.value = '';
  if (!file || busy) return;
  if (
    editor.shapes.length > 0 &&
    !(await askConfirm(
      'Foto ersetzen?',
      'Das aktuelle Foto und alle Zeichnungen darauf gehen verloren.',
      'Ersetzen',
    ))
  ) {
    return;
  }
  panel.stop();
  busy = true;
  hint.textContent = 'Foto wird geladen …';
  let failed = false;
  try {
    editor.setPhoto(await loadPhoto(file));
  } catch (err) {
    console.error(err);
    failed = true;
  }
  busy = false;
  update();
  if (failed) hint.textContent = 'Dieses Foto konnte nicht geöffnet werden.';
}

for (const name of ['camera', 'library']) {
  const input = el<HTMLInputElement>(`${name}-input`);
  el(name).addEventListener('click', () => input.click());
  input.addEventListener('change', () => void openFile(input));
}

// ---------- Bedienung ----------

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
  const has = editor.hasPhoto;
  el('empty').hidden = has;
  el<HTMLButtonElement>('rotate').disabled = !has;
  el<HTMLButtonElement>('fit').disabled = !has;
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
  if (busy) return;
  hint.textContent = !has || panel.open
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
