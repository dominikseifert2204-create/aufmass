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

export function askText(title: string, value: string, multiline: boolean): Promise<string | null> {
  return open<string | null>((form, done) => {
    const field = document.createElement(multiline ? 'textarea' : 'input');
    field.value = value;
    field.maxLength = multiline ? 300 : 40;
    field.setAttribute('aria-label', title);
    if (field instanceof HTMLTextAreaElement) field.rows = 3;
    const submit = () => {
      const t = field.value.trim();
      done(t === '' ? null : t);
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
