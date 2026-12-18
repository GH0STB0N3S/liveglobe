// Builds the layer panel with DOM calls only. Feed text is set with
// textContent, so nothing from a feed is ever parsed as HTML.

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// One password field per API key, shared by every layer that needs it.
// Returns a function that reports whether a key is saved.
export function renderKeys(root, defs, onSave) {
  const heading = el('h2', null, 'API keys ▸');
  heading.tabIndex = 0;
  heading.setAttribute('role', 'button');
  heading.setAttribute('aria-expanded', 'false');
  const toggle = () => {
    const collapsed = root.classList.toggle('collapsed');
    heading.textContent = collapsed ? 'API keys ▸' : 'API keys ▾';
    heading.setAttribute('aria-expanded', String(!collapsed));
  };
  heading.addEventListener('click', toggle);
  heading.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggle();
    }
  });
  root.replaceChildren(heading);
  root.classList.add('collapsed');
  const rows = new Map();

  for (const def of defs) {
    const wrap = el('div', 'keyrow');
    const label = el('label', null, def.label);
    const field = el('input');
    field.type = 'password';
    field.autocomplete = 'off';
    field.spellcheck = false;
    field.placeholder = 'paste key';
    const save = el('button', null, 'Save');
    save.type = 'button';
    const status = el('span', 'status', '');

    save.addEventListener('click', () => {
      const ok = onSave(def.id, field.value.trim());
      field.value = '';
      status.textContent = ok ? 'saved in this browser' : 'could not save (storage blocked)';
      status.className = ok ? 'status' : 'status error';
    });

    wrap.append(label, field, save, status);
    root.append(wrap);
    rows.set(def.id, status);
  }

  return {
    showSaved(id, hasKey) {
      rows.get(id).textContent = hasKey ? 'key saved' : 'no key';
    },
  };
}

export function renderPanel(root, layers, handlers) {
  const title = el('h1', null, 'Live Globe ▾');
  title.tabIndex = 0;
  title.setAttribute('role', 'button');
  title.setAttribute('aria-expanded', 'true');
  const toggle = () => {
    const collapsed = root.classList.toggle('collapsed');
    title.textContent = collapsed ? 'Live Globe ▸' : 'Live Globe ▾';
    title.setAttribute('aria-expanded', String(!collapsed));
  };
  title.addEventListener('click', toggle);
  title.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggle();
    }
  });
  root.replaceChildren(title);
  // Phones start with the layer list folded away so the globe is visible.
  if (window.innerWidth < 600) {
    root.classList.add('collapsed');
    title.textContent = 'Live Globe ▸';
    title.setAttribute('aria-expanded', 'false');
  }
  const rows = new Map();

  for (const layer of layers) {
    const box = el('input');
    box.type = 'checkbox';
    box.id = `on-${layer.id}`;
    box.checked = !layer.startsOff; // layers marked startsOff begin unticked

    const label = el('label', null, layer.label);
    label.htmlFor = box.id;
    const status = el('span', 'status', 'starting');

    root.append(el('div', 'row', null));
    root.lastChild.append(box, label, status);

    const fields = new Map();
    if (layer.inputs?.length) {
      const grid = el('div', 'inputs');
      for (const spec of layer.inputs) {
        const wrap = el('label', null, `${spec.label} `);
        const field = el('input');
        field.type = 'number';
        field.min = String(spec.min);
        field.max = String(spec.max);
        field.step = String(spec.step);
        field.value = String(spec.value);
        field.addEventListener('change', () => handlers.onInput(layer.id));
        wrap.append(field);
        grid.append(wrap);
        fields.set(spec.key, field);
      }
      root.append(grid);
    }

    box.addEventListener('change', () => handlers.onToggle(layer.id, box.checked));
    rows.set(layer.id, {box, status, fields});
  }

  return {
    isOn(id) {
      return rows.get(id).box.checked;
    },
    values(id) {
      const out = {};
      for (const [key, field] of rows.get(id).fields) out[key] = field.value;
      return out;
    },
    setValues(id, values) {
      const row = rows.get(id);
      for (const [key, value] of Object.entries(values)) {
        if (row.fields.has(key)) row.fields.get(key).value = String(value);
      }
    },
    setStatus(id, text, bad = false) {
      const {status} = rows.get(id);
      status.textContent = text;
      status.className = bad ? 'status error' : 'status';
    },
  };
}
