importScripts('./soma-pwa-worker.js');

installSomaAppWorker({
    name: 'wzory',
    generation: '2',
    sourceFile: 'wzory3.html',
    markers: ['id="loginScreen"', 'id="searchInput"'],
    assets: [
        'wzory.webmanifest',
        'wzory-icon-192.png',
        'wzory-icon-512.png',
        'logo.png',
        'wzory-mobile.js',
        'wzory-mobile.css',
        'wzory-mobile-forms.js',
        'wzory-mobile-forms.css',
        'wzory-install.js',
        'wzory-install.css',
    ],
});
