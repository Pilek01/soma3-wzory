importScripts('./soma-pwa-worker.js');

installSomaAppWorker({
    name: 'wzory',
    generation: '7',
    sourceFile: 'index.html',
    markers: ['id="loginScreen"', 'id="searchInput"'],
    assets: [
        'wzory.webmanifest',
        'wzory-icon-192.png',
        'wzory-icon-512.png',
        'logo.png',
        'wzory-mobile.js',
        'wzory-cloud-data.js',
        'wzory-scanner.js',
        'wzory-scanner.css',
        'wzory-scan-draft.js',
        'scan3/index.html',
        'scan3/app.js',
        'scan3/style.css',
        'scan3/search.js',
        'scan3/search.css',
        'scan3/photo.js',
        'scan3/photo.css',
        'scan3/entry.js',
        'scan3/entry.css',
        'scan2/fields.js',
        'scan2/ocr.js',
        'scan/index.html',
        'scan/style.css',
        'scan/app.js?v=07',
        'scan/parser.js?v=07',
        'scan/read.js?v=07',
        'scan/form.js',
        'scan/ocr/tesseract.min.js',
        'wzory-mobile.css',
        'wzory-mobile-forms.js',
        'wzory-mobile-forms.css',
        'wzory-install.js',
        'wzory-install.css',
    ],
});

// Clients already showing the previous HTML need a reload prompt after activation.
const upgrading = !!self.registration.active;
self.addEventListener('activate', event => {
    if (!upgrading) return;
    event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
        for (const client of list) {
            const url = new URL(client.url);
            if ([self.registration.scope, self.registration.scope + 'index.html'].includes(url.origin + url.pathname)) {
                client.postMessage({ type: 'SOMA_APP_UPDATE_READY' });
            }
        }
    }));
});
