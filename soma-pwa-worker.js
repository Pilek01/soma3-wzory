function installSomaAppWorker({ name, generation, sourceFile, markers, assets }) {
    const siteUrl = self.registration.scope;
    const sourceUrl = new URL(sourceFile, siteUrl).href;
    const appPages = [siteUrl, new URL('index.html', siteUrl).href, sourceUrl];
    const cachePrefix = 'sentrex-' + name + ':' + siteUrl + ':';
    const cacheName = cachePrefix + generation;
    const assetUrls = ['soma-pwa-client.js', 'soma-pwa.css', ...assets].map(path => new URL(path, siteUrl).href);

    function fetchWithTimeout(resource, options = {}, timeoutMs = 12000) {
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        let timeoutId;
        const timeoutPromise = new Promise((resolve, reject) => {
            timeoutId = setTimeout(() => {
                controller?.abort();
                reject(new Error('Application request timed out'));
            }, timeoutMs);
        });
        const requestOptions = controller ? { ...options, signal: controller.signal } : options;
        const requestPromise = Promise.resolve().then(() => fetch(resource, requestOptions));

        return Promise.race([requestPromise, timeoutPromise]).then(response => {
            clearTimeout(timeoutId);
            return response;
        }, error => {
            clearTimeout(timeoutId);
            throw error;
        });
    }

    async function fetchAppPage(url, etag) {
        const response = await fetchWithTimeout(url, {
            cache: 'no-store',
            headers: etag ? { 'If-None-Match': etag } : undefined,
        });
        if (response.status === 304) return null;
        if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) {
            throw new Error('Could not download application');
        }
        const html = await response.clone().text();
        if (!markers.every(marker => html.includes(marker))) {
            throw new Error('Downloaded page is not the expected application');
        }
        return { response, html };
    }

    function saveReleaseAssets(cache) {
        return Promise.all(assetUrls.map(async url => {
            const response = await fetchWithTimeout(url, { cache: 'reload' });
            if (!response.ok) throw new Error('Could not download application asset');
            return { url, response };
        })).then(releases => Promise.all(releases.map(({ url, response }) => cache.put(url, response))));
    }

    self.addEventListener('install', event => {
        event.waitUntil((async () => {
            const cache = await caches.open(cacheName);
            const page = await fetchAppPage(siteUrl).catch(() => fetchAppPage(sourceUrl));
            await saveReleaseAssets(cache);
            await cache.put(siteUrl, page.response);
            // Previous releases cannot explicitly activate a waiting worker.
            await self.skipWaiting();
        })());
    });

    self.addEventListener('activate', event => {
        event.waitUntil((async () => {
            const names = await caches.keys();
            await Promise.all(names.filter(key => key.startsWith(cachePrefix) && key !== cacheName)
                .map(key => caches.delete(key)));
            await self.clients.claim();
        })());
    });

    async function checkForUpdate() {
        const cache = await caches.open(cacheName);
        const current = await cache.match(siteUrl);
        const url = current?.url === sourceUrl ? sourceUrl : siteUrl;
        const next = await fetchAppPage(url, current?.headers.get('etag'));
        if (!next) return false;

        const changed = !current || next.html !== await current.text();
        if (changed) await saveReleaseAssets(cache);
        await cache.put(siteUrl, next.response);
        return changed;
    }

    let updateInProgress;
    self.addEventListener('message', event => {
        if (event.data?.type !== 'CHECK_SOMA_APP_UPDATE' || !event.source) return;
        updateInProgress ??= checkForUpdate().catch(() => false).finally(() => {
            updateInProgress = null;
        });
        event.waitUntil(updateInProgress.then(changed => {
            if (changed) event.source.postMessage({ type: 'SOMA_APP_UPDATE_READY' });
        }));
    });

    self.addEventListener('fetch', event => {
        const { request } = event;
        if (request.method !== 'GET') return;
        const url = new URL(request.url);
        if (request.mode === 'navigate' && appPages.includes(url.origin + url.pathname)) {
            event.respondWith((async () => {
                const cache = await caches.open(cacheName);
                return await cache.match(siteUrl) || fetchWithTimeout(request);
            })());
        } else if (assetUrls.includes(url.href)) {
            event.respondWith((async () => {
                const cache = await caches.open(cacheName);
                return await cache.match(request) || fetch(request);
            })());
        }
    });
}
