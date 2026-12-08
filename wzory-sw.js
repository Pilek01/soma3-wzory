importScripts('./soma-pwa-worker.js');

installSomaAppWorker({
    name: 'wzory',
    generation: '3',
    sourceFile: 'index.html',
    markers: ['id="loginScreen"', 'id="searchInput"'],
    assets: [
        'wzory.webmanifest',
        'wzory-icon-192.png',
        'wzory-icon-512.png',
        'logo.png',
        'wzory-mobile.js',
        'wzory-cloud-data.js',
        'wzory-mobile.css',
        'wzory-mobile-forms.js',
        'wzory-mobile-forms.css',
        'wzory-install.js',
        'wzory-install.css',
    ],
});
