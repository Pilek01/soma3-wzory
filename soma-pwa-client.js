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
    reload.addEventListener('click', () => location.reload());
    dismiss.addEventListener('click', () => { notice.hidden = true; });

    const mobile = matchMedia('(max-width: 700px), (max-width: 899px) and (pointer: coarse)');
    const standalone = matchMedia('(display-mode: standalone)');
    const worker = navigator.serviceWorker;
    const requestUpdate = () => {
        if (document.visibilityState === 'visible') {
            worker.controller?.postMessage({ type: 'CHECK_SOMA_APP_UPDATE' });
        }
    };

    worker.addEventListener('message', event => {
        if (event.data?.type === 'SOMA_APP_UPDATE_READY' && (standalone.matches || mobile.matches)) {
            notice.hidden = false;
        }
    });
    worker.addEventListener('controllerchange', requestUpdate);
    document.addEventListener('visibilitychange', requestUpdate);
    window.addEventListener('online', requestUpdate);
    requestUpdate();

    worker.register(workerPath, { updateViaCache: 'none' }).catch(error => {
        console.warn('Nie udało się włączyć aktualizacji aplikacji.', error);
    });
})();
