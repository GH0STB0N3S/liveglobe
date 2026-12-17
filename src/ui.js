// Builds the layer panel with DOM calls only. Feed text is set with
// textContent, so nothing from a feed is ever parsed as HTML.

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function renderPanel(root, layers, handlers) {
  root.replaceChildren(el('h1', null, 'Live Globe'));
  const rows = new Map();

  for (const layer of layers) {
    const box = el('input');
    box.type = 'checkbox';
    box.id = `on-${layer.id}`;
    box.checked = true;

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
    setStatus(id, text, bad = false) {
      const {status} = rows.get(id);
      status.textContent = text;
      status.className = bad ? 'status error' : 'status';
    },
  };
}
