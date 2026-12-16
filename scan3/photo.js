(() => {
  'use strict';

  const MAX_EDGE = 3600;
  let lastPhoto = null;
  let current = null;

  const labels = {
    plates: 'Klisze', client: 'Klient', motif: 'Motyw', inks: 'Farby',
    number: 'Numer', name: 'Nazwa', auto: 'Karta produkcyjna'
  };

  function make(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }
  function decodeFile(file) {
    return new Promise((resolve, reject) => {
      if (window.createImageBitmap) {
        window.createImageBitmap(file).then(resolve, () => decodeWithImage(file).then(resolve, reject));
      } else decodeWithImage(file).then(resolve, reject);
    });
  }

  function decodeWithImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const image = new Image();
      image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
      image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Nie można otworzyć tego zdjęcia.')); };
      image.src = url;
    });
  }

  function bitmapCanvas(bitmap) {
    const width = bitmap.videoWidth || bitmap.naturalWidth || bitmap.width;
    const height = bitmap.videoHeight || bitmap.naturalHeight || bitmap.height;
    if (!width || !height) throw new Error('Zdjęcie jest puste lub uszkodzone.');
    const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Ta przeglądarka nie może otworzyć zdjęcia.');
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    return canvas;
  }

  function open(container, field, onRead, onCancel, source = 'capture') {
    if (!(container instanceof Element)) throw new TypeError('PhotoEditor.open wymaga elementu kontenera.');
    if (typeof onRead !== 'function') throw new TypeError('PhotoEditor.open wymaga funkcji onRead.');
    if (current) dispose(current);

    const state = {
      container, field, onRead, onCancel: typeof onCancel === 'function' ? onCancel : () => {},
      photo: null, rect: null, cropEnabled: false, zoom: 1, panX: 0, panY: 0,
      stream: null, busy: false, done: false, pointers: new Map(), drag: null,
      pinch: null, timer: null
    };
    current = state;
    build(state);
    if (source === 'reuse' && lastPhoto) setPhoto(state, lastPhoto, 'Użyto ostatniego zdjęcia z tej sesji.');
    else if (source === 'gallery') state.gallery.click();
    else {
      // Keep this click in the same user activation as the field tap. Mobile browsers
      // can then open their native camera directly for capture="environment".
      state.capture.click();
    }
    return () => dispose(state);
  }

  function build(state) {
    const { container } = state;
    container.classList.add('photo-editor-host');
    container.replaceChildren();
    const root = make('section', 'pe-root');
    root.setAttribute('aria-label', 'Zdjęcie do odczytu');
    const head = make('header', 'pe-header');
    const titleWrap = make('div', 'pe-title-wrap');
    titleWrap.append(make('span', 'pe-kicker', 'WZORY · ZDJĘCIE'));
    titleWrap.append(make('h2', 'pe-title', labels[state.field] || String(state.field || 'Zdjęcie')));
    const cancel = make('button', 'pe-button pe-cancel', 'Wróć');
    cancel.type = 'button';
    cancel.addEventListener('click', () => finish(state, false));
    head.append(titleWrap, cancel);

    const status = make('p', 'pe-status', 'Ustaw tekst poziomo. Wystarczy zbliżenie jednego pola.');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    const stage = make('div', 'pe-stage');
    stage.setAttribute('aria-label', 'Podgląd zdjęcia. Rozsuń dwa palce, aby przybliżyć.');
    const picture = make('div', 'pe-picture');
    const canvas = make('canvas', 'pe-canvas');
    canvas.setAttribute('aria-label', 'Podgląd zdjęcia');
    const selection = make('div', 'pe-selection');
    selection.hidden = true;
    picture.append(canvas, selection);
    stage.append(picture);
    const empty = make('div', 'pe-empty', 'Zrób zdjęcie albo wybierz je z galerii.');
    stage.append(empty);

    const actions = make('div', 'pe-actions');
    const captureButton = make('button', 'pe-button pe-primary', 'Zrób zdjęcie');
    captureButton.type = 'button';
    captureButton.addEventListener('click', () => state.capture.click());
    const galleryButton = make('button', 'pe-button pe-gallery', 'Wybierz z galerii');
    galleryButton.type = 'button';
    galleryButton.addEventListener('click', () => state.gallery.click());
    actions.append(captureButton, galleryButton);
    if (lastPhoto) {
      const reuse = make('button', 'pe-button pe-reuse', 'Użyj ostatniego zdjęcia');
      reuse.type = 'button';
      reuse.addEventListener('click', () => setPhoto(state, lastPhoto, 'Użyto ostatniego zdjęcia z tej sesji.'));
      actions.append(reuse);
    }
    const cameraButton = make('button', 'pe-button pe-camera', 'Uruchom aparat w przeglądarce');
    cameraButton.type = 'button';
    cameraButton.addEventListener('click', () => startCamera(state));
    if (!navigator.mediaDevices?.getUserMedia) cameraButton.hidden = true;
    actions.append(cameraButton);

    const tools = make('div', 'pe-tools');
    const rotate = make('button', 'pe-button pe-rotate', 'Obróć ↻');
    rotate.type = 'button';
    rotate.addEventListener('click', () => rotatePhoto(state));
    const crop = make('button', 'pe-button pe-crop', 'Przytnij');
    crop.type = 'button';
    crop.setAttribute('aria-pressed', 'false');
    crop.addEventListener('click', () => toggleCrop(state));
    const fit = make('button', 'pe-button', 'Dopasuj');
    fit.type = 'button';
    fit.addEventListener('click', () => resetZoom(state));
    const whole = make('button', 'pe-button', 'Cały kadr');
    whole.type = 'button';
    whole.addEventListener('click', () => { state.cropEnabled = false; state.rect = null; updateSelection(state); updateTools(state); });
    tools.append(rotate, crop, fit, whole);

    const camera = make('div', 'pe-live-camera');
    camera.hidden = true;
    const video = make('video', 'pe-video');
    video.autoplay = true;
    video.muted = true;
    video.playsInline = true;
    const snap = make('button', 'pe-button pe-primary', 'Zrób zdjęcie');
    snap.type = 'button';
    snap.addEventListener('click', () => snapshotCamera(state));
    const stop = make('button', 'pe-button', 'Zamknij aparat');
    stop.type = 'button';
    stop.addEventListener('click', () => stopCamera(state));
    camera.append(video, snap, stop);

    const read = make('button', 'pe-button pe-primary pe-read', 'Odczytaj zdjęcie');
    read.type = 'button';
    read.disabled = true;
    read.addEventListener('click', () => readPhoto(state));
    root.append(head, status, stage, tools, camera, read, actions);
    container.append(root);

    const capture = make('input', 'pe-file-input');
    capture.type = 'file'; capture.accept = 'image/*'; capture.capture = 'environment'; capture.tabIndex = -1;
    capture.setAttribute('aria-label', 'Zrób zdjęcie');
    const gallery = make('input', 'pe-file-input');
    gallery.type = 'file'; gallery.accept = 'image/*'; gallery.tabIndex = -1;
    gallery.setAttribute('aria-label', 'Wybierz zdjęcie z galerii');
    capture.addEventListener('change', () => loadSelected(state, capture));
    gallery.addEventListener('change', () => loadSelected(state, gallery));
    container.append(capture, gallery);

    Object.assign(state, { root, status, stage, picture, canvas, selection, empty, actions,
      capture, gallery, camera, video, read, cropButton: crop, tools });
    bindGestures(state);
    updatePhotoUI(state);
  }

  function setStatus(state, message, error = false) {
    if (!state.done && state.status?.isConnected) {
      state.status.textContent = message;
      state.status.classList.toggle('pe-error', error);
    }
  }

  function loadSelected(state, input) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) { setStatus(state, 'Aparat nie zwrócił zdjęcia. Możesz spróbować ponownie albo wybrać je z galerii.'); return; }
    if (!file.type.startsWith('image/')) { setStatus(state, 'Wybierz plik graficzny.', true); return; }
    setStatus(state, 'Wczytuję zdjęcie…');
    decodeFile(file).then(bitmap => {
      if (state.done || current !== state) { bitmap.close?.(); return; }
      setPhoto(state, bitmapCanvas(bitmap), 'Ustaw kadr i odczytaj zdjęcie.');
    }).catch(error => setStatus(state, error.message || 'Nie udało się otworzyć zdjęcia. Wybierz inne.', true));
  }

  function setPhoto(state, canvas, message) {
    if (state.done) return;
    stopCamera(state, false);
    if (canvas !== state.canvas) {
      state.canvas.width = canvas.width; state.canvas.height = canvas.height;
      state.canvas.getContext('2d', { alpha: false }).drawImage(canvas, 0, 0);
    }
    state.photo = state.canvas;
    state.rect = null;
    state.cropEnabled = false;
    state.zoom = 1; state.panX = 0; state.panY = 0;
    lastPhoto = state.photo;
    state.stage.hidden = false;
    state.read.hidden = false;
    state.actions.hidden = false;
    state.empty.hidden = true;
    state.read.disabled = false;
    state.stage.classList.add('pe-has-photo');
    applyZoom(state);
    updatePhotoUI(state);
    setStatus(state, message);
  }

  function updatePhotoUI(state) {
    const hasPhoto = !!state.photo;
    state.empty.hidden = hasPhoto;
    state.canvas.hidden = !hasPhoto;
    state.tools.hidden = !hasPhoto;
    state.read.disabled = !hasPhoto || state.busy;
    state.read.hidden = !hasPhoto;
    state.read.textContent = state.busy ? 'Odczytuję…' : 'Odczytaj zdjęcie';
    state.picture.hidden = !hasPhoto;
    updateSelection(state);
    updateTools(state);
  }

  function updateTools(state) {
    state.cropButton?.setAttribute('aria-pressed', String(state.cropEnabled));
    state.cropButton?.classList.toggle('pe-active', state.cropEnabled);
  }

  function updateSelection(state) {
    if (!state.selection) return;
    const selection = state.selection;
    selection.replaceChildren();
    selection.hidden = !state.photo || !state.cropEnabled || !state.rect;
    if (selection.hidden) return;
    const rect = state.rect;
    Object.assign(selection.style, {
      left: `${rect.x * 100}%`, top: `${rect.y * 100}%`,
      width: `${rect.w * 100}%`, height: `${rect.h * 100}%`
    });
    for (const corner of ['nw', 'ne', 'se', 'sw']) {
      const handle = make('span', `pe-handle pe-${corner}`);
      handle.setAttribute('aria-hidden', 'true');
      selection.append(handle);
    }
  }

  function toggleCrop(state) {
    if (!state.photo || state.busy) return;
    state.cropEnabled = !state.cropEnabled;
    state.rect = state.cropEnabled ? { x: 0.07, y: 0.07, w: 0.86, h: 0.86 } : null;
    updateSelection(state); updateTools(state);
    setStatus(state, state.cropEnabled ? 'Przeciągnij narożniki lub środek ramki. Rozsuń dwa palce, aby przybliżyć.' : 'Odczytam całe zdjęcie.');
  }

  function rotatePhoto(state) {
    if (!state.photo || state.busy) return;
    const source = state.photo;
    const rotated = document.createElement('canvas');
    rotated.className = 'pe-canvas';
    rotated.setAttribute('aria-label', 'Podgląd zdjęcia');
    rotated.width = source.height; rotated.height = source.width;
    const ctx = rotated.getContext('2d', { alpha: false });
    ctx.translate(rotated.width, 0); ctx.rotate(Math.PI / 2); ctx.drawImage(source, 0, 0);
    source.replaceWith(rotated);
    state.canvas = rotated;
    state.photo = rotated;
    lastPhoto = rotated;
    state.rect = null; state.cropEnabled = false;
    state.zoom = 1; state.panX = 0; state.panY = 0;
    applyZoom(state); updatePhotoUI(state);
    setStatus(state, 'Zdjęcie obrócone. Ustaw kadr i odczytaj.');
  }

  function resetZoom(state) {
    state.zoom = 1; state.panX = 0; state.panY = 0;
    applyZoom(state);
    setStatus(state, 'Całe zdjęcie jest widoczne.');
  }

  function applyZoom(state) {
    state.picture.style.transform = `translate3d(${state.panX}px,${state.panY}px,0) scale(${state.zoom})`;
  }

  function pointOnImage(state, event) {
    const box = state.picture.getBoundingClientRect();
    return { x: clamp((event.clientX - box.left) / box.width, 0, 1),
      y: clamp((event.clientY - box.top) / box.height, 0, 1) };
  }

  function updateDrag(state, event) {
    const drag = state.drag;
    if (!drag) return;
    if (drag.kind === 'pan') {
      state.panX = drag.panX + event.clientX - drag.startX;
      state.panY = drag.panY + event.clientY - drag.startY;
      clampPan(state); applyZoom(state); return;
    }
    const point = pointOnImage(state, event);
    const min = 0.025;
    if (drag.kind === 'new') {
      state.rect = { x: Math.min(drag.origin.x, point.x), y: Math.min(drag.origin.y, point.y),
        w: Math.max(min, Math.abs(point.x - drag.origin.x)), h: Math.max(min, Math.abs(point.y - drag.origin.y)) };
      state.rect.w = Math.min(state.rect.w, 1 - state.rect.x);
      state.rect.h = Math.min(state.rect.h, 1 - state.rect.y);
    } else if (drag.kind === 'move') {
      const dx = point.x - drag.origin.x, dy = point.y - drag.origin.y;
      state.rect.x = clamp(drag.rect.x + dx, 0, 1 - drag.rect.w);
      state.rect.y = clamp(drag.rect.y + dy, 0, 1 - drag.rect.h);
    } else {
      const r = drag.rect, p = drag.corner;
      let left = r.x, top = r.y, right = r.x + r.w, bottom = r.y + r.h;
      if (p.includes('w')) left = clamp(point.x, 0, right - min);
      if (p.includes('e')) right = clamp(point.x, left + min, 1);
      if (p.includes('n')) top = clamp(point.y, 0, bottom - min);
      if (p.includes('s')) bottom = clamp(point.y, top + min, 1);
      state.rect = { x: left, y: top, w: right - left, h: bottom - top };
    }
    updateSelection(state);
  }

  function clampPan(state) {
    const width = state.picture.offsetWidth, height = state.picture.offsetHeight;
    state.panX = clamp(state.panX, -(width * state.zoom - width) / 2, (width * state.zoom - width) / 2);
    state.panY = clamp(state.panY, -(height * state.zoom - height) / 2, (height * state.zoom - height) / 2);
  }

  function bindGestures(state) {
    const stage = state.stage;
    stage.addEventListener('pointerdown', event => {
      if (!state.photo || state.busy || event.target.closest('button')) return;
      stage.setPointerCapture?.(event.pointerId);
      state.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (state.pointers.size >= 2) {
        state.drag = null;
        const [a, b] = Array.from(state.pointers.values());
        state.pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom: state.zoom,
          centerX: (a.x + b.x) / 2, centerY: (a.y + b.y) / 2,
          panX: state.panX, panY: state.panY };
        return;
      }
      const p = pointOnImage(state, event);
      if (!state.cropEnabled) {
        if (state.zoom > 1.01) state.drag = { kind: 'pan', startX: event.clientX, startY: event.clientY, panX: state.panX, panY: state.panY };
        return;
      }
      if (!state.rect) state.rect = { x: p.x, y: p.y, w: 0.025, h: 0.025 };
      const r = state.rect, tolerance = 38;
      const corners = { nw: [r.x, r.y], ne: [r.x + r.w, r.y], se: [r.x + r.w, r.y + r.h], sw: [r.x, r.y + r.h] };
      const displayed = state.picture.getBoundingClientRect();
      const corner = Object.entries(corners).find(([, v]) => Math.hypot((p.x - v[0]) * displayed.width, (p.y - v[1]) * displayed.height) < tolerance);
      const inside = p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
      state.drag = corner ? { kind: 'corner', corner: corner[0], rect: { ...r } } : inside ?
        { kind: 'move', rect: { ...r }, origin: p } : { kind: 'new', origin: p };
      event.preventDefault();
    });
    stage.addEventListener('pointermove', event => {
      if (state.pointers.has(event.pointerId)) state.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (state.pointers.size >= 2 && state.pinch) {
        const [a, b] = Array.from(state.pointers.values());
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        const centerX = (a.x + b.x) / 2, centerY = (a.y + b.y) / 2;
        state.zoom = clamp(state.pinch.zoom * distance / Math.max(1, state.pinch.distance), 1, 4);
        state.panX = state.pinch.panX + centerX - state.pinch.centerX;
        state.panY = state.pinch.panY + centerY - state.pinch.centerY;
        clampPan(state); applyZoom(state);
      } else updateDrag(state, event);
    });
    const release = event => {
      state.pointers.delete(event.pointerId);
      if (state.pointers.size < 2) state.pinch = null;
      if (!state.pointers.size) state.drag = null;
    };
    stage.addEventListener('pointerup', release);
    stage.addEventListener('pointercancel', release);
  }

  function outputCanvas(state) {
    const image = state.photo, rect = state.cropEnabled ? state.rect : null;
    if (!rect) return image;
    const x = Math.round(rect.x * image.width), y = Math.round(rect.y * image.height);
    const width = Math.max(1, Math.round(rect.w * image.width));
    const height = Math.max(1, Math.round(rect.h * image.height));
    const result = document.createElement('canvas');
    result.width = Math.min(width, MAX_EDGE); result.height = Math.min(height, MAX_EDGE);
    result.getContext('2d', { alpha: false }).drawImage(image, x, y, width, height, 0, 0, result.width, result.height);
    lastPhoto = result;
    return result;
  }

  async function readPhoto(state) {
    if (state.busy || !state.photo) return;
    const result = outputCanvas(state);
    const onRead = state.onRead;
    dispose(state);
    try {
      await onRead(result);
    } catch { /* The caller owns progress, errors, and retry UI outside the editor. */ }
  }

  async function startCamera(state) {
    if (state.busy) return;
    stopCamera(state, false);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      if (state.done || current !== state) { stream.getTracks().forEach(track => track.stop()); return; }
      state.stream = stream;
      state.video.srcObject = stream;
      state.camera.hidden = false;
      state.stage.hidden = true;
      state.tools.hidden = true;
      state.read.hidden = true;
      state.actions.hidden = true;
      await state.video.play();
      setStatus(state, 'Ustaw tekst w kadrze i zrób zdjęcie.');
    } catch (error) {
      setStatus(state, error.name === 'NotAllowedError' ? 'Brak zgody na aparat. Zezwól na dostęp albo wybierz zdjęcie z galerii.' : 'Aparat niedostępny. Wybierz zdjęcie z galerii lub spróbuj ponownie.', true);
    }
  }

  function snapshotCamera(state) {
    if (!state.stream || !state.video.videoWidth) return setStatus(state, 'Aparat nie jest jeszcze gotowy.', true);
    try {
      const canvas = bitmapCanvas(state.video);
      setPhoto(state, canvas, 'Zdjęcie gotowe. Ustaw kadr i odczytaj.');
    } catch { setStatus(state, 'Nie udało się zrobić zdjęcia. Spróbuj ponownie.', true); }
  }

  function stopCamera(state, resetUI = true) {
    if (state.stream) state.stream.getTracks().forEach(track => track.stop());
    state.stream = null;
    if (state.video) state.video.srcObject = null;
    if (state.camera) state.camera.hidden = true;
    if (resetUI && state.stage) {
      state.stage.hidden = false;
      state.tools.hidden = !state.photo;
      state.read.hidden = !state.photo;
      state.actions.hidden = false;
    }
  }

  function finish(state, successful) {
    if (state.done) return;
    const callback = state.onCancel;
    dispose(state);
    if (!successful) callback();
  }

  function dispose(state) {
    if (!state || state.done) return;
    state.done = true;
    stopCamera(state, false);
    clearTimeout(state.timer);
    state.container.classList.remove('photo-editor-host');
    state.container.replaceChildren();
    if (current === state) current = null;
  }

  window.PhotoEditor = { open, hasLast: () => !!lastPhoto };
})();
