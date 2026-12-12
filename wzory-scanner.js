// The scanner only reads data. Writes go through the standard Wzory forms.
(() => {
    'use strict';
    const dialog = document.createElement('dialog');
    dialog.id = 'scanDialog';
    dialog.setAttribute('aria-label', 'Skaner kart produkcyjnych');
    document.body.append(dialog);
    dialog.addEventListener('close', () => dialog.replaceChildren());

    function fill(form, number, name) {
        form.elements.numer.value = number;
        form.elements.nazwa.value = name || '';
        form.elements.numer.dispatchEvent(new Event('input', { bubbles: true }));
    }

    function addPatternFromCard(clientId, card) {
        if (isGuest || !currentUser || !clients.some(c => c.id === clientId)) return;
        showPatterns(clientId);
        showAddPatternModal();
        const form = document.getElementById('addPatternForm');
        fill(form, card.number, card.name);
        if (!card.inks.length) return;
        for (let i = 1; i <= 10; i++) {
            const strip = document.createElement('div');
            strip.className = 'scan-inks';
            strip.textContent = 'Z karty';
            for (const ink of card.inks) {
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

    document.getElementById('scanCard').onclick = () => {
        if (!currentUser || dialog.open) return;
        const owner = currentUser;
        const frame = document.createElement('iframe');
        frame.title = 'Skaner kart produkcyjnych';
        frame.src = './scan/index.html';
        frame.addEventListener('load', () => {
            if (!frame.contentDocument?.querySelector('#stage h1')) {
                dialog.close();
                showSuccessMessage('Nie udało się otworzyć skanera. Sprawdź połączenie i odśwież aplikację.');
            }
        });
        const active = () => dialog.open && frame.isConnected && owner === currentUser;
        frame.scanner = {
            owner, guest: isGuest, light: document.body.classList.contains('light-mode'),
            close: () => dialog.close(),
            async snapshot() {
                const loaded = await loadAllData(true);
                if (!active()) { dialog.close(); throw new Error('Zaloguj się ponownie.'); }
                if (!loaded) throw new Error('Nie udało się sprawdzić bazy. Sprawdź połączenie i spróbuj ponownie.');
                return {
                    Klienci: [[], ...clients.map(c => [c.id, c.numer, c.nazwa])],
                    Wzory: [[], ...patterns.map(p => [p.id, p.numer, p.nazwa, p.klient_id])]
                };
            },
            open(id, clientId) {
                if (!active()) return;
                dialog.close();
                showPatternDetailFromSearch(id, clientId);
                window.scrollTo(0, 0);
            },
            add(client, card) {
                if (!active() || isGuest) return;
                dialog.close();
                if (client[0] !== '') return addPatternFromCard(client[0], card);
                showAddClientModal();
                const form = document.getElementById('addClientForm');
                fill(form, client[1], client[2]);
                form.addEventListener('client-created', event => {
                    if (currentUser === owner) addPatternFromCard(event.detail, card);
                }, { once: true });
            }
        };
        dialog.replaceChildren(frame);
        dialog.showModal();
    };
})();
