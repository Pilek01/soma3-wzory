importScripts('./soma-pwa-worker.js');

installSomaAppWorker({
    name: 'wzory',
    generation: '1',
    sourceFile: 'wzory3.html',
    markers: ['id="loginScreen"', 'id="searchInput"'],
    assets: ['wzory.webmanifest', 'wzory-icon-192.png', 'wzory-icon-512.png', 'logo.png'],
});
