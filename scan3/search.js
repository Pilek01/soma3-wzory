(() => {
  'use strict';

  let active;

  function stop() {
    if (!active) return;
    const old = active;
    active = null;
    old.dispose();
  }

  function open(container, onIndex) {
    stop();
    if (!container || typeof container.replaceChildren !== 'function') {
      throw new TypeError('LiveSearch.open expects a container element.');
    }
    const instance = createSearch(container, typeof onIndex === 'function' ? onIndex : () => {});
    active = instance;
    instance.start();
    return instance;
  }

  function createSearch(container, onIndex) {
    let root, stream = null, track = null, timer = 0, generation = 0;
    let disposed = false, completed = false, busy = false, photoActive = false;
    let choicesFrozen = false, manualPaused = false;
    let stableIndex = '', stableReads = 0, torchOn = false;
    const originalLight = document.body.classList.contains('light-mode');
    const host = (() => { try { return window.frameElement?.scanner || null; } catch { return null; } })();
    if (host && typeof host.light === 'boolean') document.body.classList.toggle('light-mode', host.light);

    function find(selector) { return root?.querySelector(selector) || null; }
    function status(message, warning = false) {
      const el = find('.ls-status');
      if (!el) return;
      el.textContent = message;
      el.classList.toggle('is-warning', warning);
    }

    function mount() {
      root = document.createElement('section');
      root.className = 'live-search';
      root.innerHTML = `
        <div class="ls-content">
          <h1>Znajdź wzór</h1>
          <p class="ls-hint">Ustaw numery klisz poziomo w ramce i trzymaj telefon spokojnie.</p>
          <div class="ls-preview" aria-label="Podgląd aparatu">
            <video muted playsinline autoplay></video>
            <div class="ls-frame" aria-hidden="true"></div>
            <button type="button" class="ls-flash" hidden>Latarka</button>
            <label class="ls-zoom" hidden><span>Powiększenie</span><input type="range" min="1" max="1" step="0.1" value="1" aria-label="Powiększenie aparatu"></label>
            <div class="ls-camera-message" hidden></div>
          </div>
          <div class="ls-actions">
            <button type="button" class="ls-retry">Włącz aparat</button>
            <button type="button" class="ls-photo">Zdjęcie</button>
          </div>
          <p class="ls-status" role="status" aria-live="polite">Uruchamiam aparat…</p>
          <div class="ls-candidates" aria-label="Rozpoznane indeksy"></div>
          <form class="ls-manual">
            <label for="ls-index">Wpisz indeks ręcznie</label>
            <div class="ls-manual-row">
              <input id="ls-index" name="index" autocomplete="off" placeholder="1/198" aria-label="Indeks klisz">
              <button type="submit">Szukaj</button>
            </div>
          </form>
        </div>`;
      container.replaceChildren(root);
      find('.ls-retry').addEventListener('click', () => choicesFrozen ? startCamera() : toggleCamera());
      find('.ls-photo').addEventListener('click', openPhotoEditor);
      find('.ls-manual').addEventListener('submit', event => {
        event.preventDefault();
        const index = normalizeIndex(find('#ls-index').value);
        if (!index) {
          status('Wpisz indeks w formacie 1/198.', true);
          find('#ls-index').focus();
          return;
        }
        finish(index);
      });
      find('.ls-flash').addEventListener('click', toggleTorch);
      find('.ls-zoom input').addEventListener('input', setZoom);
      find('#ls-index').addEventListener('focus', pauseForManual);
      find('video').addEventListener('click', () => {
        if (find('.ls-frame')) find('.ls-frame').classList.add('ls-focus-pulse');
        setTimeout(() => find('.ls-frame')?.classList.remove('ls-focus-pulse'), 350);
      });
    }

    function normalizeIndex(value) {
      const match = String(value || '').match(/^\s*(\d{1,3})\s*\/\s*(\d{1,4})\s*$/);
      return match ? match[1] + '/' + match[2] : '';
    }

    function vibrate() {
      try { window.navigator.vibrate?.([45, 35, 45]); } catch { /* vibration is optional */ }
    }

    function finish(index) {
      if (completed || disposed) return;
      completed = true;
      stop();
      onIndex(index);
    }

    function stopCamera() {
      generation++;
      clearTimeout(timer);
      timer = 0;
      busy = false;
      try { window.LiveOCR?.stop?.(); } catch { /* OCR may not have initialized yet */ }
      if (stream) stream.getTracks().forEach(mediaTrack => { try { mediaTrack.stop(); } catch {} });
      stream = null;
      track = null;
      torchOn = false;
      const video = find('video');
      if (video) video.srcObject = null;
      const flash = find('.ls-flash');
      if (flash) { flash.hidden = true; flash.textContent = 'Latarka'; }
      const zoom = find('.ls-zoom');
      if (zoom) zoom.hidden = true;
      return generation;
    }

    function showCameraError(message) {
      stopCamera();
      const preview = find('.ls-preview');
      const note = find('.ls-camera-message');
      if (preview && note) { note.textContent = message; note.hidden = false; }
      const retry = find('.ls-retry');
      if (retry) { retry.hidden = false; retry.disabled = false; retry.textContent = 'Spróbuj ponownie'; }
      status(message, true);
    }

    async function startCamera() {
      if (disposed || completed || photoActive) return;
      find('.ls-preview').hidden=false;
      const attempt = stopCamera();
      choicesFrozen = false;
      manualPaused = false;
      stableIndex = '';
      stableReads = 0;
      setCandidates([]);
      const note = find('.ls-camera-message');
      if (note) note.hidden = true;
      const retry = find('.ls-retry');
      if (retry) { retry.hidden = false; retry.disabled = true; retry.textContent = 'Łączenie…'; }
      status('Czekam na dostęp do aparatu…');
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Aparat niedostępny w tej przeglądarce.');
        const media = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false
        });
        if (disposed || attempt !== generation) { media.getTracks().forEach(t => t.stop()); return; }
        stream = media;
        track = media.getVideoTracks()[0] || null;
        const video = find('video');
        video.srcObject = media;
        await video.play();
        if (disposed || attempt !== generation) { media.getTracks().forEach(t => t.stop()); return; }
        if (retry) {
          retry.disabled = false;
          retry.textContent = 'Pauza';
        }
        if (track) {
          track.onended = () => { if (!disposed && stream === media) showCameraError('Aparat został zatrzymany. Włącz go ponownie lub wybierz zdjęcie.'); };
          configureTorchAndZoom(track);
        }
        status('Szukam indeksu. Przytrzymaj tekst w ramce.');
        scanLoop(attempt);
      } catch (error) {
        if (disposed || attempt !== generation) return;
        const message = error?.name === 'NotAllowedError'
          ? 'Brak zgody na aparat. Zezwól przeglądarce na dostęp albo wybierz zdjęcie.'
          : error?.name === 'NotFoundError'
            ? 'Nie znaleziono aparatu. Wybierz zdjęcie lub wpisz indeks ręcznie.'
            : 'Aparat niedostępny. Spróbuj ponownie, wybierz zdjęcie lub wpisz indeks.';
        showCameraError(message);
      }
    }

    function toggleCamera() {
      if (stream) {
        stopCamera();
        const retry = find('.ls-retry');
        if (retry) { retry.disabled = false; retry.textContent = 'Włącz aparat'; }
        const note = find('.ls-camera-message');
        if (note) note.hidden = true;
        status('Aparat zatrzymany. Włącz go ponownie lub wybierz zdjęcie.');
      } else startCamera();
    }

    function configureTorchAndZoom(cameraTrack) {
      let capabilities;
      try { capabilities = cameraTrack.getCapabilities?.() || {}; } catch { capabilities = {}; }
      const flash = find('.ls-flash');
      if (flash && capabilities.torch) flash.hidden = false;
      const range = find('.ls-zoom input');
      const holder = find('.ls-zoom');
      if (range && holder && capabilities.zoom && Number.isFinite(capabilities.zoom.max) && capabilities.zoom.max > 1) {
        range.min = String(capabilities.zoom.min || 1);
        range.max = String(capabilities.zoom.max);
        range.step = String(capabilities.zoom.step || 0.1);
        let current = 1;
        try { current = cameraTrack.getSettings?.().zoom || 1; } catch {}
        range.value = String(Math.max(Number(range.min), Math.min(Number(range.max), current)));
        holder.hidden = false;
      }
    }

    async function toggleTorch() {
      if (!track) return;
      try {
        await track.applyConstraints({ advanced: [{ torch: !torchOn }] });
        torchOn = !torchOn;
        find('.ls-flash').textContent = torchOn ? 'Zgaś' : 'Latarka';
      } catch { status('Latarka jest niedostępna.', true); }
    }

    async function setZoom(event) {
      if (!track) return;
      const value = Number(event.currentTarget.value);
      try { await track.applyConstraints({ advanced: [{ zoom: value }] }); }
      catch { status('Powiększenie jest niedostępne.', true); }
    }

    function captureFrame() {
      const video = find('video'), viewport = find('.ls-preview'), frame = find('.ls-frame');
      if (!video || !viewport || !frame || !video.videoWidth || !video.videoHeight) return null;
      const view = viewport.getBoundingClientRect(), box = frame.getBoundingClientRect();
      if (!view.width || !view.height) return null;
      // video uses object-fit: cover; account for the centered overflow before mapping to source pixels.
      const scale = Math.max(view.width / video.videoWidth, view.height / video.videoHeight);
      const drawnWidth = video.videoWidth * scale, drawnHeight = video.videoHeight * scale;
      const imageLeft = view.left + (view.width - drawnWidth) / 2;
      const imageTop = view.top + (view.height - drawnHeight) / 2;
      const sx = Math.max(0, (box.left - imageLeft) / scale);
      const sy = Math.max(0, (box.top - imageTop) / scale);
      const ex = Math.min(video.videoWidth, (box.right - imageLeft) / scale);
      const ey = Math.min(video.videoHeight, (box.bottom - imageTop) / scale);
      const width = ex - sx, height = ey - sy;
      if (width < 2 || height < 2) return null;
      const factor = Math.min(1, 2400 / Math.max(width, height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * factor));
      canvas.height = Math.max(1, Math.round(height * factor));
      canvas.getContext('2d').drawImage(video, sx, sy, width, height, 0, 0, canvas.width, canvas.height);
      return canvas;
    }

    function setCandidates(items) {
      const list = find('.ls-candidates');
      if (!list) return;
      list.replaceChildren();
      for (const item of items) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'ls-candidate';
        button.textContent = `${item.index} · ${item.count} odczyt${item.count === 1 ? '' : item.count < 5 ? 'y' : 'ów'}`;
        button.addEventListener('click', () => finish(item.index));
        list.append(button);
      }
      list.hidden = items.length === 0;
    }

    function parseCandidates(text) {
      if (!window.ScanFields?.parse) throw new Error('Nie załadowano parsera skanera.');
      const parsed = window.ScanFields.parse(text, 'plates');
      return [...(parsed.plates || [])]
        .filter(item => normalizeIndex(item.index))
        .sort((a, b) => Number(b.count) - Number(a.count) || String(a.index).localeCompare(String(b.index), 'pl'));
    }

    async function scanLoop(run) {
      if (disposed || run !== generation || !stream || photoActive || busy) return;
      const image = captureFrame();
      if (!image) {
        status('Ustaw tekst w ramce i poczekaj na podgląd.');
        timer = setTimeout(() => scanLoop(run), 420);
        return;
      }
      try {
        if (!window.LiveOCR?.sharp?.(image)) {
          stableIndex = '';
          stableReads = 0;
          status('Przytrzymaj telefon i ustaw ostrość na numerach.');
        } else {
          busy = true;
          const text = await window.LiveOCR.read(image, 'plates', message => {
            if (!disposed && run === generation) status(message);
          });
          if (disposed || run !== generation) return;
          const choices = parseCandidates(text);
          setCandidates(choices);
          if (choices.length === 1) {
            const index = choices[0].index;
            if (index === stableIndex) stableReads++;
            else { stableIndex = index; stableReads = 1; }
            if (stableReads >= 2) {
              vibrate();
              finish(index);
              return;
            }
            status(`Widzę ${index}. Przytrzymaj jeszcze chwilę, żeby potwierdzić.`);
          } else if (choices.length > 1) {
            stableIndex = '';
            stableReads = 0;
            choicesFrozen = true;
            const retry = find('.ls-retry');
            if (retry) {
              retry.disabled = false;
              retry.textContent = 'Skanuj ponownie';
            }
            status('Wybierz indeks. Najczęstszy jest pierwszy.', true);
            find('.ls-candidates')?.scrollIntoView({block:'nearest'});
          } else {
            stableIndex = '';
            stableReads = 0;
            status('Szukam indeksu w ramce…');
          }
        }
      } catch (error) {
        if (disposed || run !== generation) return;
        if (error?.name === 'AbortError') return;
        showCameraError('Nie udało się odczytać obrazu. Sprawdź połączenie i spróbuj ponownie.');
        return;
      } finally {
        busy = false;
      }
      if (!disposed && run === generation && stream && !choicesFrozen && !manualPaused) timer = setTimeout(() => scanLoop(run), 400);
    }

    function pauseForManual() {
      if (disposed || manualPaused) return;
      manualPaused = true;
      stableIndex = '';
      stableReads = 0;
      stopCamera();
      const retry = find('.ls-retry');
      if (retry) { retry.disabled = false; retry.textContent = 'Włącz aparat'; }
      status('Aparat zatrzymany. Wpisz indeks lub włącz aparat ponownie.');
    }

    function onVisibilityChange() {
      if (!document.hidden || disposed || !stream) return;
      stopCamera();
      const retry = find('.ls-retry');
      if (retry) { retry.disabled = false; retry.textContent = 'Włącz aparat'; }
      const note = find('.ls-camera-message');
      if (note) { note.textContent = 'Aparat zatrzymany po ukryciu skanera. Włącz ponownie, żeby kontynuować.'; note.hidden = false; }
      status('Aparat zatrzymany. Włącz go ponownie, żeby kontynuować.');
    }

    function openPhotoEditor() {
      if (disposed || completed) return;
      if (!window.PhotoEditor?.open) {
        status('Edytor zdjęć jest niedostępny. Włącz aparat albo wpisz indeks ręcznie.', true);
        return;
      }
      stopCamera();
      photoActive = true;
      let returned = false;
      try {
        window.PhotoEditor.open(container, 'plates', canvas => {
          if (returned || disposed) return;
          returned = true;
          photoActive = false;
          mount();
          if (!canvas || !canvas.width || !canvas.height) {
            status('Nie udało się otworzyć zdjęcia. Wybierz inne.', true);
            return;
          }
          readPhoto(canvas);
        }, () => {
          if (returned || disposed) return;
          returned = true;
          photoActive = false;
          mount();
          status('Zdjęcie zamknięte. Możesz ponowić próbę aparatem.');
          startCamera();
        });
      } catch {
        returned = true;
        photoActive = false;
        mount();
        status('Nie udało się otworzyć edytora zdjęć. Włącz aparat albo wpisz indeks.', true);
      }
    }

    async function readPhoto(canvas) {
      const run = generation;
      find('.ls-preview').hidden = true;
      find('.ls-retry').textContent = 'Włącz aparat';
      setCandidates([]);
      status('Odczytuję zdjęcie…');
      try {
        if (!window.LiveOCR?.read) throw new Error('OCR unavailable');
        const text = await window.LiveOCR.read(canvas, 'plates', message => {
          if (!disposed && run === generation) status(message);
        });
        if (disposed || run !== generation) return;
        const choices = parseCandidates(text);
        setCandidates(choices);
        if (choices.length === 1) status(`Rozpoznano ${choices[0].index}. Dotknij indeksu, żeby go wybrać.`, false);
        else if (choices.length > 1) status('Wybierz indeks. Najczęstszy jest pierwszy.', true);
        else status('Nie rozpoznałem indeksu. Wybierz inne zdjęcie albo wpisz go ręcznie.', true);
        find('.ls-status')?.scrollIntoView({block:'center'});
      } catch (error) {
        if (!disposed && run === generation) status('Nie udało się odczytać zdjęcia. Spróbuj ponownie albo wpisz indeks.', true);
      }
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', dispose);
      stopCamera();
      container.replaceChildren();
      document.body.classList.toggle('light-mode', originalLight);
    }

    return {
      start() {
        mount();
        document.addEventListener('visibilitychange', onVisibilityChange);
        window.addEventListener('pagehide', dispose, { once: true });
        startCamera();
      },
      dispose
    };
  }

  window.LiveSearch = { open, stop };
})();
