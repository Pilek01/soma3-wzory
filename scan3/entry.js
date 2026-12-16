(function (root) {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function cameraIcon() {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.classList.add('entry-camera-icon');
    const body = document.createElementNS(SVG_NS, 'path');
    body.setAttribute('d', 'M4 7.5h3l1.5-2h7l1.5 2h3A1.5 1.5 0 0 1 21.5 9v9A1.5 1.5 0 0 1 20 19.5H4A1.5 1.5 0 0 1 2.5 18V9A1.5 1.5 0 0 1 4 7.5Z');
    const lens = document.createElementNS(SVG_NS, 'circle');
    lens.setAttribute('cx', '12');
    lens.setAttribute('cy', '13');
    lens.setAttribute('r', '3.5');
    svg.append(body, lens);
    return svg;
  }

  function field(key, label, values, actions, kind) {
    const wrap = node('div', 'entry-field entry-field-' + key);
    const heading = node('div', 'entry-field-heading');
    const labelNode = node('label', 'entry-label', label);
    labelNode.htmlFor = key;
    const photo = node('button', 'entry-photo');
    photo.type = 'button';
    photo.dataset.photoKey = key;
    photo.setAttribute('aria-label', 'Zrób zdjęcie: ' + label.toLocaleLowerCase('pl-PL'));
    photo.title = 'Zrób zdjęcie';
    photo.append(cameraIcon());
    photo.addEventListener('click', () => {
      if (typeof actions.photo === 'function') actions.photo(key);
    });
    heading.append(labelNode, photo);

    const control = node(kind === 'textarea' ? 'textarea' : 'input', 'entry-control');
    control.id = key;
    control.name = key;
    if (kind !== 'textarea') control.type = 'text';
    control.autocomplete = 'off';
    control.autocapitalize = 'sentences';
    if (kind === 'textarea') {
      control.rows = 2;
      control.spellcheck = false;
    }
    control.value = values[key];
    control.addEventListener('input', () => {
      values[key] = control.value;
      if (typeof actions.change === 'function') actions.change(key);
    });
    wrap.append(heading, control);

    if (key === 'client' || key === 'plates') {
      const status = node('div', 'entry-status entry-help');
      status.id = key === 'client' ? 'clientStatus' : 'plateStatus';
      status.setAttribute('aria-live', 'polite');
      wrap.append(status);
    }
    return wrap;
  }

  function inkSection(values, actions) {
    const section = node('section', 'entry-field entry-field-inks');
    section.setAttribute('aria-labelledby', 'entry-inks-label');
    const heading = node('div', 'entry-field-heading');
    const label = node('span', 'entry-label', 'Farby');
    label.id = 'entry-inks-label';
    const photo = node('button', 'entry-photo');
    photo.type = 'button';
    photo.dataset.photoKey = 'inks';
    photo.setAttribute('aria-label', 'Zrób zdjęcie: farby');
    photo.title = 'Zrób zdjęcie';
    photo.append(cameraIcon());
    photo.addEventListener('click', () => {
      if (typeof actions.photo === 'function') actions.photo('inks');
    });
    heading.append(label, photo);

    const chips = node('div', 'entry-chips');
    chips.setAttribute('aria-label', 'Wybrane farby');
    function renderChips() {
      chips.replaceChildren();
      values.inks.forEach((ink, index) => {
        const chip = node('span', 'entry-chip');
        chip.append(node('span', 'entry-chip-name', ink));
        const remove = node('button', 'entry-chip-remove', '×');
        remove.type = 'button';
        remove.setAttribute('aria-label', 'Usuń farbę ' + ink);
        remove.addEventListener('click', () => {
          values.inks.splice(index, 1);
          if (typeof actions.change === 'function') actions.change('inks');
          renderChips();
        });
        chip.append(remove);
        chips.append(chip);
      });
    }
    renderChips();

    const addRow = node('div', 'entry-add-row');
    const addInput = node('input', 'entry-control entry-add-input');
    addInput.type = 'text';
    addInput.autocomplete = 'off';
    addInput.autocapitalize = 'characters';
    addInput.placeholder = 'Dodaj farbę ręcznie';
    addInput.setAttribute('aria-label', 'Dodaj farbę ręcznie');
    const addButton = node('button', 'entry-add-button', 'Dodaj');
    addButton.type = 'button';

    function addInk() {
      const raw = addInput.value.trim();
      const parser = root.CardParser;
      const normalized = parser && typeof parser.ink === 'function' ? parser.ink(raw) : raw;
      if (!normalized) {
        addInput.focus();
        return;
      }
      if (!values.inks.some(existing => String(existing).toLocaleLowerCase('pl-PL') === normalized.toLocaleLowerCase('pl-PL'))) {
        values.inks.push(normalized);
        if (typeof actions.change === 'function') actions.change('inks');
        renderChips();
      }
      addInput.value = '';
      addInput.blur();
    }
    addButton.addEventListener('click', addInk);
    addInput.addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        addInk();
      }
    });
    addRow.append(addInput, addButton);

    section.append(heading, chips, addRow);
    return section;
  }

  function open(container, values, actions) {
    if (!container) throw new TypeError('Entry container is required');
    values = values || {};
    actions = actions || {};
    for (const key of ['plates', 'client', 'motif']) {
      values[key] = values[key] == null ? '' : String(values[key]);
    }
    if (!Array.isArray(values.inks)) values.inks = [];

    const view = node('section', 'entry-view');
    view.setAttribute('aria-labelledby', 'entry-title');
    const intro = node('div', 'entry-intro');
    const title = node('h1', 'entry-title', 'Dane z karty');
    title.id = 'entry-title';
    intro.append(
      node('div', 'entry-eyebrow', 'KARTA PRODUKCYJNA'),
      title,
      node('p', 'entry-description', 'Dotknij aparatu przy polu lub wpisz dane ręcznie.')
    );

    const form = node('div', 'entry-form');
    form.append(
      field('plates', 'Klisze', values, actions, 'input'),
      field('client', 'Klient', values, actions, 'input'),
      field('motif', 'Nazwa wzoru', values, actions, 'textarea'),
      inkSection(values, actions)
    );

    const status = node('div', 'entry-status entry-global-status');
    status.id = 'entryStatus';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    const next = node('button', 'entry-next', 'Przejdź do sekcji');
    next.type = 'button';
    next.addEventListener('click', () => {
      if (typeof actions.next === 'function') actions.next();
    });

    view.append(intro, form, status, next);
    container.replaceChildren(view);
    return view;
  }

  root.Entry = { open };
})(window);
