(() => {
    const { workerPath } = document.currentScript.dataset;
    if (!window.isSecureContext || !('serviceWorker' in navigator) || location.protocol === 'file:') return;

    const notice = document.createElement('aside');
    notice.id = 'somaAppUpdateNotice';
    notice.className = 'soma-app-update';
    notice.hidden = true;
    notice.innerHTML = `
        <p role="status">Dostępna jest nowa wersja aplikacji.</p>
        <div class="soma-app-update-actions">
            <button type="button" class="btn btn-primary">Wczytaj teraz</button>
            <button type="button" class="btn btn-secondary">Później</button>
        </div>
    `;
    document.body.append(notice);

    const [reload, dismiss] = notice.querySelectorAll('button');
    const status = notice.querySelector('[role="status"]');
    reload.addEventListener('click', async () => {
        reload.disabled = true;
        try {
            if (typeof window.somaBeforeAppReload === 'function') {
                const canReload = await window.somaBeforeAppReload();
                if (canReload !== true) {
                    status.textContent = 'Zapisz zmiany i spróbuj ponownie wczytać aplikację.';
                    return;
                }
            }
            location.reload();
        } catch (error) {
            status.textContent = 'Nie udało się bezpiecznie wczytać aktualizacji. Spróbuj ponownie.';
            console.warn('Nie udało się przygotować aplikacji do aktualizacji.', error);
        } finally {
            reload.disabled = false;
        }
    });
    dismiss.addEventListener('click', () => { notice.hidden = true; });

    const mediaQuery = query => typeof window.matchMedia === 'function' ? window.matchMedia(query) : { matches: false };
    const mobile = mediaQuery('(max-width: 700px), (max-width: 899px) and (pointer: coarse)');
    const standalone = mediaQuery('(display-mode: standalone)');
    const worker = navigator.serviceWorker;
    const UPDATE_CHECK_INTERVAL = 5 * 60 * 1000;
    let registration;
    let lastRegistrationUpdate = 0;

    const requestPageUpdate = () => {
        if (document.visibilityState === 'visible' && worker.controller) {
            worker.controller.postMessage({ type: 'CHECK_SOMA_APP_UPDATE' });
        }
    };

    const checkForUpdates = () => {
        if (document.visibilityState !== 'visible') return;

        requestPageUpdate();
        if (!registration || typeof registration.update !== 'function') return;

        const now = Date.now();
        if (now - lastRegistrationUpdate < UPDATE_CHECK_INTERVAL) return;
        lastRegistrationUpdate = now;
        registration.update().catch(error => {
            console.warn('Nie udało się sprawdzić aktualizacji aplikacji.', error);
        });
    };

    worker.addEventListener('message', event => {
        if (event.data?.type === 'SOMA_APP_UPDATE_READY' && (standalone.matches || navigator.standalone === true || mobile.matches)) {
            notice.hidden = false;
        }
    });
    worker.addEventListener('controllerchange', requestPageUpdate);
    document.addEventListener('visibilitychange', checkForUpdates);
    window.addEventListener('pageshow', checkForUpdates);
    window.addEventListener('online', checkForUpdates);

    worker.register(workerPath, { updateViaCache: 'none' }).then(result => {
        registration = result;
        checkForUpdates();
    }).catch(error => {
        console.warn('Nie udało się włączyć aktualizacji aplikacji.', error);
    });
})();
