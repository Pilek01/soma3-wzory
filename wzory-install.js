const installStyles = document.createElement('link');
installStyles.rel = 'stylesheet';
installStyles.href = './wzory-install.css';
document.head.append(installStyles);

const installControls = document.querySelector('.header-controls');
if (installControls && !document.getElementById('wzoryInstallHelpButton')) {
    const installButton = document.createElement('button');
    installButton.type = 'button';
    installButton.id = 'wzoryInstallHelpButton';
    installButton.className = 'btn btn-secondary wzory-install-help-button';
    installButton.hidden = true;
    installButton.textContent = '📲 Instalacja';
    installButton.title = 'Jak dodać Wzory do ekranu głównego';
    installButton.setAttribute('aria-haspopup', 'dialog');
    installControls.prepend(installButton);

    const help = document.createElement('div');
    help.className = 'wzory-install-help-overlay';
    help.hidden = true;
    help.innerHTML = `
        <section class="wzory-install-help-panel" role="dialog" aria-modal="true" aria-labelledby="wzoryInstallHelpTitle">
            <button type="button" class="btn btn-secondary wzory-install-help-close" aria-label="Zamknij instrukcję">×</button>
            <h2 id="wzoryInstallHelpTitle">Dodaj Wzory do ekranu głównego</h2>
            <p class="wzory-install-help-instructions"></p>
        </section>
    `;
    document.body.append(help);

    const instructions = help.querySelector('.wzory-install-help-instructions');
    const closeButton = help.querySelector('.wzory-install-help-close');
    let deferredInstallPrompt = null;
    let focusedBeforeHelp = null;
    const mobileViewport = typeof window.matchMedia === 'function'
        ? window.matchMedia('(max-width: 700px), (max-width: 899px) and (pointer: coarse)')
        : { matches: true };

    const isInstalled = () => {
        const displayModes = ['standalone', 'fullscreen', 'minimal-ui'];
        const displayModeInstalled = typeof window.matchMedia === 'function'
            && displayModes.some(mode => window.matchMedia(`(display-mode: ${mode})`).matches);
        return displayModeInstalled || navigator.standalone === true;
    };

    const updateInstallButton = () => {
        installButton.hidden = isInstalled() || !mobileViewport.matches;
    };

    const getInstructions = () => {
        const userAgent = navigator.userAgent || '';
        const isIOS = /iPhone|iPad|iPod/i.test(userAgent)
            || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

        if (isIOS) {
            return 'Otwórz tę stronę w Safari. Stuknij Udostępnij (kwadrat ze strzałką) i wybierz „Dodaj do ekranu początkowego”. Jeśli pojawi się opcja „Otwórz jako aplikację internetową”, możesz ją włączyć, a następnie stuknij „Dodaj”. Nazwy mogą się różnić zależnie od wersji iOS.';
        }

        if (/Android|Huawei|Harmony/i.test(userAgent)) {
            return 'Otwórz menu przeglądarki (zwykle ⋮ lub ☰) i poszukaj opcji „Dodaj do ekranu głównego” albo „Zainstaluj aplikację”. Dostępność i nazwa zależą od przeglądarki. Jeśli tej opcji nie ma, ta przeglądarka może nie obsługiwać dodawania aplikacji.';
        }

        return 'Otwórz menu przeglądarki i poszukaj opcji „Dodaj do ekranu głównego” albo „Zainstaluj aplikację”. Opcja zależy od przeglądarki i może być niedostępna. Aplikację można dodać tylko ze strony otwartej przez bezpieczne połączenie HTTPS.';
    };

    const closeHelp = () => {
        help.hidden = true;
        focusedBeforeHelp?.focus();
    };

    const openHelp = () => {
        focusedBeforeHelp = document.activeElement;
        instructions.textContent = getInstructions();
        help.hidden = false;
        closeButton.focus();
    };

    const promptToInstall = async () => {
        if (!deferredInstallPrompt) {
            openHelp();
            return;
        }

        const promptEvent = deferredInstallPrompt;
        deferredInstallPrompt = null;
        try {
            await promptEvent.prompt();
            const choice = await promptEvent.userChoice;
            if (choice?.outcome === 'accepted') updateInstallButton();
        } catch (error) {
            console.warn('Nie udało się otworzyć instalatora przeglądarki.', error);
            openHelp();
        }
    };

    installButton.addEventListener('click', promptToInstall);
    closeButton.addEventListener('click', closeHelp);
    help.addEventListener('click', event => {
        if (event.target === help) closeHelp();
    });
    document.addEventListener('keydown', event => {
        if (help.hidden) return;

        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopImmediatePropagation();
            closeHelp();
            return;
        }

        if (event.key !== 'Tab') return;
        event.stopImmediatePropagation();
        const focusable = help.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
        const first = focusable[0];
        const last = focusable[focusable.length - 1];

        if (!first) {
            event.preventDefault();
        } else if (event.shiftKey && (document.activeElement === first || !help.contains(document.activeElement))) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !help.contains(document.activeElement))) {
            event.preventDefault();
            first.focus();
        }
    }, true);

    window.addEventListener('beforeinstallprompt', event => {
        if (isInstalled()) return;
        event.preventDefault();
        deferredInstallPrompt = event;
    });
    window.addEventListener('appinstalled', updateInstallButton);
    window.addEventListener('pageshow', updateInstallButton);
    document.addEventListener('visibilitychange', updateInstallButton);
    if (typeof mobileViewport.addEventListener === 'function') {
        mobileViewport.addEventListener('change', updateInstallButton);
    } else {
        mobileViewport.addListener?.(updateInstallButton);
    }
    updateInstallButton();
}
