// The scanner only reads data. Writes go through the standard Wzory forms.
(() => {
    'use strict';
    const dialog = document.createElement('dialog');
    dialog.id = 'scanDialog';
    dialog.setAttribute('aria-label', 'Skaner kart produkcyjnych');
    document.body.append(dialog);
    const plus = document.getElementById('scanAdd');
    const resume = document.createElement('button');
    resume.type = 'button';
    resume.id = 'scanResume';
    resume.hidden = true;
    resume.onclick = () => launch('add');
    plus.parentElement.after(resume);
    window.updateScanButtons = () => {
        plus.hidden = !currentUser || isGuest;
        const draft = !plus.hidden && ScanDraft.load(currentUser);
        plus.classList.toggle('has-draft', !!draft);
        resume.hidden = !draft;
        resume.textContent = draft ? 'Wznów szkic · ' + (draft.values?.plates || draft.values?.motif || 'Nowy wzór') : '';
        plus.title = draft ? 'Wznów szkic lub dodaj wzór' : 'Dodaj wzór ze zdjęć';
        plus.setAttribute('aria-label', plus.title);
    };
    dialog.addEventListener('close', () => {
        if (dialog.open) return;
        dialog.querySelector('iframe')?.contentWindow?.LiveSearch?.stop();
        dialog.replaceChildren();
        updateScanButtons();
    });

    function fill(form, number, name) {
        form.elements.numer.value = number;
        form.elements.nazwa.value = name || '';
        form.elements.numer.dispatchEvent(new Event('input', { bubbles: true }));
    }

    function addPatternFromCard(clientId, card, versionId) {
        if (isGuest || !currentUser || !clients.some(c => c.id === clientId)) return;
        const owner = currentUser;
        if (versionId) {
            if (!patterns.some(p => p.id === versionId && p.klient_id === clientId)) return;
            showPatternDetailFromSearch(versionId, clientId);
            showEditPatternModal();
        } else {
            showPatterns(clientId);
            showAddPatternModal();
        }
        const form = document.getElementById(versionId ? 'editPatternForm' : 'addPatternForm');
        if (!versionId) fill(form, card.values.plates.split('/')[1], card.values.motif);
        form.addEventListener('pattern-saved', () => {
            ScanDraft.clear(owner);
            updateScanButtons();
        }, {once:true});
        card.clientId = clientId;
        card.versionId = versionId || '';
        ScanDraft.track(form, owner, card);
        if (!card.values.inks.length) return;
        for (let i = 1; i <= 10; i++) {
            const strip = document.createElement('div');
            strip.className = 'scan-inks';
            strip.textContent = 'Z karty';
            for (const ink of card.values.inks) {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'mini-preset-btn';
                button.textContent = ink;
                button.dataset.section = i;
                button.dataset.kind = 'color';
                button.dataset.value = ink;
                button.onclick = () => setPatternSectionColor(i, ink);
                strip.append(button);
            }
            form.elements['kolor_' + i].after(strip);
        }
    }

    document.getElementById('scanCard').onclick = () => launch('find');
    plus.onclick = () => launch('add');
    function launch(mode) {
        if (!currentUser || dialog.open || (mode === 'add' && isGuest)) return;
        const owner = currentUser;
        const frame = document.createElement('iframe');
        frame.title = 'Skaner kart produkcyjnych';
        frame.allow = 'camera';
        frame.src = './scan3/index.html';
        frame.addEventListener('load', () => {
            if (dialog.open && !frame.contentDocument?.querySelector('#stage > *')) {
                dialog.close();
                showSuccessMessage('Nie udało się otworzyć skanera. Sprawdź połączenie i odśwież aplikację.');
            }
        });
        const active = () => dialog.open && frame.isConnected && owner === currentUser;
        const snapshot = () => ({
            clients: clients.map(c => ({id:c.id, number:c.numer, name:c.nazwa})),
            patterns: patterns.map(p => ({id:p.id, number:p.numer, name:p.nazwa, clientId:p.klient_id}))
        });
        frame.scanner = {
            mode, snapshot,
            draft: mode === 'add' ? ScanDraft.load(owner) : null,
            save: data => active() && !isGuest && ScanDraft.save(owner, data),
            discard: () => active() && !isGuest && ScanDraft.clear(owner),
            owner, guest: isGuest, light: document.body.classList.contains('light-mode'),
            close: () => dialog.close(),
            async refresh() {
                const loaded = await loadAllData(true);
                if (!active()) { dialog.close(); throw new Error('Zaloguj się ponownie.'); }
                if (!loaded) throw new Error('Nie udało się sprawdzić bazy. Sprawdź połączenie i spróbuj ponownie.');
                return snapshot();
            },
            open(id, clientId) {
                if (!active()) return;
                dialog.close();
                showPatternDetailFromSearch(id, clientId);
                window.scrollTo(0, 0);
            },
            add(client, data, versionId) {
                if (!active() || isGuest) return;
                const card = JSON.parse(JSON.stringify(data));
                dialog.close();
                if (client.id) return addPatternFromCard(client.id, card, versionId);
                showAddClientModal();
                const form = document.getElementById('addClientForm');
                fill(form, client.number, client.name);
                form.addEventListener('client-created', event => {
                    if (currentUser === owner) {
                        card.values.plates = form.elements.numer.value.split('/')[0].trim() + '/' + card.values.plates.split('/')[1];
                        card.values.client = form.elements.nazwa.value.trim();
                        addPatternFromCard(event.detail, card);
                    }
                }, { once: true });
            }
        };
        dialog.replaceChildren(frame);
        dialog.showModal();
    }
})();
