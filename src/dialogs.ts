function open<T>(build: (form: HTMLFormElement, done: (v: T) => void) => HTMLElement, cancelled: T) {
  return new Promise<T>((resolve) => {
    const dlg = document.createElement('dialog');
    const form = document.createElement('form');
    form.method = 'dialog';
    dlg.append(form);
    let result = cancelled;
    const focus = build(form, (v) => {
      result = v;
      dlg.close();
    });
    dlg.addEventListener('close', () => {
      dlg.remove();
      resolve(result);
    });
    document.body.append(dlg);
    dlg.showModal();
    focus.focus();
  });
}

function button(label: string, className: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.className = className;
  b.addEventListener('click', onClick);
  return b;
}

function heading(text: string): HTMLElement {
  const h = document.createElement('h2');
  h.textContent = text;
  return h;
}

function row(...items: HTMLElement[]): HTMLElement {
  const d = document.createElement('div');
  d.className = 'dialog-row';
  d.append(...items);
  return d;
}

export function askConfirm(title: string, text: string, okLabel: string): Promise<boolean> {
  return open<boolean>((form, done) => {
    const p = document.createElement('p');
    p.textContent = text;
    const cancel = button('Abbrechen', '', () => done(false));
    form.append(heading(title), p, row(cancel, button(okLabel, 'danger', () => done(true))));
    return cancel;
  }, false);
}

/** null = abgebrochen oder leer; mit allowEmpty kommt eine leere Eingabe als '' zurück. */
export function askText(
  title: string,
  value: string,
  multiline: boolean,
  allowEmpty = false,
): Promise<string | null> {
  return open<string | null>((form, done) => {
    const field = document.createElement(multiline ? 'textarea' : 'input');
    field.value = value;
    field.maxLength = multiline ? 300 : 80;
    field.setAttribute('aria-label', title);
    if (field instanceof HTMLTextAreaElement) field.rows = 3;
    const submit = () => {
      const t = field.value.trim();
      done(t === '' && !allowEmpty ? null : t);
    };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      submit();
    });
    form.append(
      heading(title),
      field,
      row(button('Abbrechen', '', () => done(null)), button('OK', 'primary', submit)),
    );
    return field;
  }, null);
}

export function askChoice<T extends string>(
  title: string,
  options: { value: T; label: string; info: string }[],
): Promise<T | null> {
  return open<T | null>((form, done) => {
    const box = document.createElement('div');
    box.className = 'choices';
    for (const o of options) {
      const b = button('', '', () => done(o.value));
      const label = document.createElement('b');
      label.textContent = o.label;
      const info = document.createElement('small');
      info.textContent = o.info;
      b.append(label, info);
      box.append(b);
    }
    const cancel = button('Abbrechen', '', () => done(null));
    form.append(heading(title), box, row(cancel));
    return cancel;
  }, null);
}

function download(file: File): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

/**
 * Übergibt eine fertige Datei an das Teilen-Menü. Safari öffnet es nur direkt nach
 * einem Fingertipp, deshalb dieser Zwischenschritt nach dem Erstellen der Datei.
 * Ergebnis: true, wenn die Datei weitergegeben wurde.
 */
export function shareFile(file: File): Promise<boolean> {
  return open<boolean>((form, done) => {
    const size = document.createElement('p');
    const mb = (file.size / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
    size.textContent = `${file.name} (${mb} MB)`;
    size.className = 'file';
    const canShare = navigator.canShare?.({ files: [file] }) ?? false;
    const save = button('Herunterladen', canShare ? '' : 'primary', () => {
      download(file);
      done(true);
    });
    save.hidden = canShare;
    const share = button('Teilen …', 'primary', () => {
      navigator.share({ files: [file] }).then(
        () => done(true),
        (e: unknown) => {
          // Abgebrochen: Dialog bleibt offen, damit man es erneut versuchen kann.
          if (e instanceof DOMException && e.name === 'AbortError') return;
          console.error(e);
          size.textContent = `${file.name} – Teilen hat nicht funktioniert. Versuche es mit „Herunterladen“.`;
          save.hidden = false;
        },
      );
    });
    share.hidden = !canShare;
    const main = canShare ? share : save;
    form.append(heading('Datei ist fertig'), size, row(button('Schließen', '', () => done(false)), save, share));
    return main;
  }, false);
}
