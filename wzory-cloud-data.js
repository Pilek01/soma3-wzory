/* D1 Worker adapter for the Wzory app. Load after the legacy inline app script. */
(function installWzoryCloudData() {
    'use strict';

    var TOKEN_KEY = 'wzory_d1_token';
    var EXPIRES_KEY = 'wzory_d1_expires_at';
    var USER_KEY = 'wzory_d1_user';
    var ROLE_KEY = 'wzory_d1_role';
    var REMEMBERED_AUTH_KEY = 'wzory_d1_remembered_auth';
    var LEGACY_CACHE_KEY = 'soma3_cache_v2';
    var LEGACY_CACHE_TIMESTAMP_KEY = 'soma3_cache_timestamp';
    var cloudSnapshot = null;
    var cloudSnapshotPromise = null;
    var lastLoadedRevision = null;
    var dataAppliedGeneration = 0;
    var persistedCacheGeneration = 0;
    var nextPatternTimestamp = 0;
    var mutationStateByForm = new WeakMap();
    var authRole = null;
    var loginMessage = '';
    var legacyLoadAllData = window.loadAllData;
    var legacyShowColorsAdminModal = window.showColorsAdminModal;

    function apiBase() {
        var meta = document.querySelector('meta[name="wzory-api"]');
        var value = meta ? String(meta.content || '').trim() : '';
        if (!value) {
            throw new Error('Brak konfiguracji API Wzory (meta wzory-api).');
        }
        return value.endsWith('/') ? value : value + '/';
    }

    function apiUrl(path) {
        return new URL(String(path || '').replace(/^\/+/, ''), apiBase()).toString();
    }

    function apiRequest(path, options) {
        options = options || {};
        var headers = { Accept: 'application/json' };
        var request = {
            method: options.method || 'GET',
            headers: headers,
            credentials: 'omit'
        };
        if (options.keepalive) request.keepalive = true;
        if (!options.public) {
            var token = options.token || sessionStorage.getItem(TOKEN_KEY);
            if (token) headers.Authorization = 'Bearer ' + token;
        }
        if (options.body !== undefined) {
            headers['Content-Type'] = 'application/json';
            request.body = JSON.stringify(options.body);
        }

        var url;
        try {
            url = apiUrl(path);
        } catch (error) {
            return Promise.reject(error);
        }
        var controller = typeof AbortController === 'function' ? new AbortController() : null;
        var timeoutId = window.setTimeout(function () {
            if (controller) controller.abort();
        }, 20000);
        if (controller) request.signal = controller.signal;

        return fetch(url, request).then(function (response) {
            return response.text().then(function (text) {
                var data = {};
                if (text) {
                    try {
                        data = JSON.parse(text);
                    } catch (error) {
                        data = { error: text };
                    }
                }
                if (!response.ok) {
                    var message = data && (data.error || data.message);
                    var failure = new Error(message || ('Błąd API (' + response.status + ').'));
                    failure.status = response.status;
                    throw failure;
                }
                if (data && data.error) throw new Error(data.error);
                return data;
            });
        }).catch(function (error) {
            if (error && error.name === 'AbortError') {
                throw new Error('Przekroczono limit czasu połączenia z serwerem. Sprawdź sieć i spróbuj ponownie.');
            }
            throw error;
        }).finally(function () {
            window.clearTimeout(timeoutId);
        });
    }

    function safeUsers(list) {
        return (Array.isArray(list) ? list : []).map(function (user) {
            return {
                name: String(user && user.name || '').trim(),
                role: String(user && user.role || 'operator').trim()
            };
        }).filter(function (user) {
            return !!user.name;
        });
    }

    function roleFor(name) {
        var user = (users || []).find(function (entry) {
            return String(entry.name || '') === String(name || '');
        });
        return user ? String(user.role || '') : '';
    }

    function normalizeExpiry(value) {
        if (typeof value === 'number' && Number.isFinite(value)) {
            return value < 100000000000 ? value * 1000 : value;
        }
        var raw = String(value || '').trim();
        if (/^\d+$/.test(raw)) {
            var number = Number(raw);
            return number < 100000000000 ? number * 1000 : number;
        }
        var parsed = Date.parse(raw);
        return Number.isFinite(parsed) ? parsed : 0;
    }

    function readRememberedAuth() {
        try {
            var value = JSON.parse(localStorage.getItem(REMEMBERED_AUTH_KEY) || '{}');
            return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
        } catch (error) {
            console.warn('Nie udało się odczytać zapamiętanych danych logowania:', error);
            return {};
        }
    }

    function getRememberedAuth(name) {
        var all = readRememberedAuth();
        var credential = all[String(name || '')];
        if (!credential || !credential.token || !credential.expiresAt ||
            normalizeExpiry(credential.expiresAt) <= Date.now()) {
            if (credential) removeRememberedAuth(name, credential.token, true);
            return null;
        }
        return credential;
    }

    function saveRememberedAuth(name, result) {
        var all = readRememberedAuth();
        var user = result && result.user || {};
        all[String(name || '')] = {
            token: String(result && result.token || ''),
            expiresAt: normalizeExpiry(result && result.expiresAt),
            role: String(user.role || 'operator')
        };
        try {
            localStorage.setItem(REMEMBERED_AUTH_KEY, JSON.stringify(all));
            return true;
        } catch (error) {
            console.warn('Nie udało się zapamiętać logowania:', error);
            return false;
        }
    }

    function removeRememberedAuth(name, expectedToken, revoke) {
        var all = readRememberedAuth();
        var key = String(name || '');
        var credential = all[key];
        if (!credential || (expectedToken && credential.token !== expectedToken)) return null;
        delete all[key];
        try {
            if (Object.keys(all).length) localStorage.setItem(REMEMBERED_AUTH_KEY, JSON.stringify(all));
            else localStorage.removeItem(REMEMBERED_AUTH_KEY);
        } catch (error) {
            console.warn('Nie udało się usunąć zapamiętanego logowania:', error);
        }
        if (revoke !== false && credential.token) revokeToken(credential.token);
        return credential;
    }

    function revokeToken(token) {
        if (!token) return Promise.resolve(false);
        return apiRequest('/api/logout', { method: 'POST', token: token, keepalive: true }).then(function () {
            return true;
        }).catch(function (error) {
            if (error && error.status === 401) return true;
            console.warn('Nie udało się unieważnić zapisanej sesji:', error);
            return false;
        });
    }

    function forgetRememberedLogin(name, event) {
        if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
        var credential = removeRememberedAuth(name, null, false);
        if (!credential) return false;
        showLoginScreen();
        return revokeToken(credential.token).then(function (revoked) {
            if (!revoked) {
                alert('Dostęp usunięto z tego urządzenia. Nie udało się potwierdzić unieważnienia sesji na serwerze.');
            }
            return revoked;
        });
    }

    function clearRememberedAuthIfCurrent(name, token) {
        if (!name || !token) return;
        removeRememberedAuth(name, token, false);
    }

    function clearExpiredAuth() {
        clearRememberedAuthIfCurrent(sessionStorage.getItem(USER_KEY), sessionStorage.getItem(TOKEN_KEY));
        clearAuth();
    }

    function clearAuth() {
        [TOKEN_KEY, EXPIRES_KEY, USER_KEY, ROLE_KEY,
            'soma3_user', 'soma3_login_time', 'soma3_is_guest'].forEach(function (key) {
            sessionStorage.removeItem(key);
        });
        currentUser = null;
        isGuest = false;
        authRole = null;
    }

    function storeAuth(result) {
        var token = String(result && result.token || '');
        var user = result && result.user ? result.user : {};
        var name = String(user.name || '');
        var role = String(user.role || roleFor(name) || 'operator');
        var expiry = normalizeExpiry(result && result.expiresAt);
        if (!token || !name || !expiry || expiry <= Date.now()) {
            throw new Error('Serwer nie zwrócił prawidłowej sesji.');
        }
        authRole = role;
        currentUser = name;
        isGuest = name === 'Gość' || role.toLowerCase() === 'guest' || role.toLowerCase() === 'viewer';
        sessionStorage.setItem(TOKEN_KEY, token);
        sessionStorage.setItem(EXPIRES_KEY, String(expiry));
        sessionStorage.setItem(USER_KEY, name);
        sessionStorage.setItem(ROLE_KEY, role);

        // Keep the old display keys for existing app code, but never use them to authenticate.
        sessionStorage.setItem('soma3_user', name);
        sessionStorage.setItem('soma3_login_time', String(Date.now()));
        sessionStorage.setItem('soma3_is_guest', String(isGuest));
    }

    function isAdmin() {
        var role = String(authRole || roleFor(currentUser) || '').toLowerCase();
        return role === 'admin' || role === 'administrator' || role === 'owner' || currentUser === 'Kamil';
    }

    function showMirrorStatus(pending, message) {
        var indicator = document.getElementById('syncIndicator');
        var text = document.getElementById('syncText');
        var icon = document.getElementById('syncIcon');
        if (!indicator || !text || !icon) return;

        var count = Math.max(0, Number(pending) || 0);
        if (count > 0) {
            indicator.style.display = 'flex';
            indicator.className = 'syncing';
            icon.textContent = '🔄';
            text.textContent = message || ('Sheets: ' + count + ' oczekujących');
            indicator.title = 'Worker zapisuje zmiany do Google Sheets w tle.';
            return;
        }

        indicator.style.display = 'flex';
        indicator.className = 'synced';
        icon.textContent = '✅';
        text.textContent = message || 'Dane zsynchronizowane';
        indicator.title = '';
        window.setTimeout(function () {
            if (Number((cloudSnapshot || {}).mirrorPending) <= 0) {
                indicator.style.display = 'none';
            }
        }, 3000);
    }

    function invalidateBootstrap() {
        cloudSnapshot = null;
        cloudSnapshotPromise = null;
    }

    function fetchBootstrap(forceRefresh) {
        if (forceRefresh) invalidateBootstrap();
        if (cloudSnapshot) return Promise.resolve(cloudSnapshot);
        if (cloudSnapshotPromise) return cloudSnapshotPromise;

        cloudSnapshotPromise = apiRequest('/api/bootstrap').then(function (result) {
            if (!result || !result.sheets || typeof result.sheets !== 'object') {
                throw new Error('Serwer zwrócił nieprawidłowy zestaw danych.');
            }
            cloudSnapshot = result;
            return result;
        }).finally(function () {
            cloudSnapshotPromise = null;
        });
        return cloudSnapshotPromise;
    }

    function sheetRows(snapshot, sheetName) {
        var sheets = snapshot && snapshot.sheets || {};
        var requested = String(sheetName || '');
        var key = Object.keys(sheets).find(function (candidate) {
            return candidate.toLowerCase() === requested.toLowerCase();
        });
        if (!key) return [];
        var rows = sheets[key];
        if (!Array.isArray(rows)) return [];
        return rows.map(function (row) {
            return Array.isArray(row) ? row.slice() : row;
        });
    }

    function parseUsersResult(result) {
        if (Array.isArray(result)) return safeUsers(result);
        return safeUsers(result && result.users);
    }

    function retryLoadUsers() {
        loginMessage = 'Łączenie z serwerem...';
        showLoginScreen();
        return loadUsers().then(function () {
            showLoginScreen();
            return users;
        }).catch(function () {
            showLoginScreen();
            return [];
        });
    }

    function localizedRole(role) {
        var value = String(role || '').toLowerCase();
        if (value === 'admin' || value === 'administrator' || value === 'owner') return 'Administrator';
        if (value === 'guest' || value === 'viewer') return 'Gość';
        if (!value || value === 'operator' || value === 'user') return 'Operator';
        return String(role);
    }

    function loadUsers() {
        return apiRequest('/api/users', { public: true }).then(function (result) {
            users = parseUsersResult(result);
            loginMessage = '';
            return users;
        }).catch(function (error) {
            loginMessage = 'Nie udało się pobrać listy użytkowników: ' + error.message;
            console.error('Błąd pobierania publicznej listy użytkowników:', error);
            throw error;
        });
    }

    function showLoginScreen() {
        var loginScreen = document.getElementById('loginScreen');
        var usersGrid = document.getElementById('usersGrid');
        if (!loginScreen || !usersGrid) return;
        var regularUsers = (users || []).filter(function (user) {
            return user.name !== 'Gość';
        });
        var guest = (users || []).find(function (user) {
            return user.name === 'Gość';
        });

        if (!users.length) {
            usersGrid.style.display = 'flex';
            usersGrid.style.justifyContent = 'center';
            usersGrid.style.alignItems = 'center';
            usersGrid.innerHTML = '<div class="loading"><div class="spinner"></div>' +
                escapeHtml(loginMessage || 'Ładowanie użytkowników...') +
                (loginMessage ? '<div><button type="button" class="btn btn-secondary" onclick="retryLoadUsers()">Spróbuj ponownie</button></div>' : '') +
                '</div>';
            loginScreen.style.display = 'flex';
            return;
        }

        usersGrid.style.display = 'block';
        usersGrid.style.justifyContent = '';
        usersGrid.style.alignItems = '';
        var colors = ['cyan', 'magenta', 'yellow', 'black'];
        var html = '<div class="regular-users-grid">';
        html += regularUsers.map(function (user, index) {
            var encodedName = escapeAttribute(JSON.stringify(user.name));
            var roleLabel = localizedRole(user.role);
            var remembered = getRememberedAuth(user.name);
            return '<div class="user-card ' + colors[index % colors.length] +
                '" onclick="attemptLogin(' + encodedName + ')">' +
                '<div class="user-icon">👤</div><div class="user-name">' +
                escapeHtml(user.name) + '</div><div class="user-role">' +
                (remembered ? 'Wejdź bez PIN-u' : escapeHtml(roleLabel)) +
                '</div>' + (remembered ? '<button type="button" class="btn btn-secondary" style="margin-top:0.65rem;padding:0.35rem 0.7rem" onclick="forgetRememberedLogin(' +
                    encodedName + ', event)">Zapomnij</button>' : '') + '</div>';
        }).join('');
        html += '</div>';
        if (guest) {
            html += '<div class="guest-card" onclick="loginAsGuest()"><div class="guest-content">' +
                '<div class="guest-icon">🔓</div><div class="guest-info">' +
                '<div class="guest-name">Tryb Gościa</div><div class="guest-description">' +
                'Przeglądaj wzory bez możliwości edycji • Bez PIN-u</div></div>' +
                '<div class="guest-arrow">→</div></div></div>';
        }
        html += '<div class="app-version">' + escapeHtml(APP_RELEASE_LABEL) + '</div>';
        if (loginMessage) {
            html += '<div role="status" class="field-help">' + escapeHtml(loginMessage) +
                ' <button type="button" class="btn btn-secondary" onclick="retryLoadUsers()">Spróbuj ponownie</button></div>';
        }
        usersGrid.innerHTML = html;
        loginScreen.style.display = 'flex';
    }

    function hideLoginScreen() {
        window.updateScanButtons?.();
        var loginScreen = document.getElementById('loginScreen');
        if (loginScreen) loginScreen.style.display = 'none';
        var logoutButton = document.getElementById('logoutBtn');
        if (logoutButton) logoutButton.style.display = 'block';
        var sheetsButton = document.getElementById('googleSheetsBtn');
        if (sheetsButton) sheetsButton.style.display = isAdmin() ? 'block' : 'none';
        var colorsButton = document.getElementById('colorsAdminBtn');
        if (colorsButton) colorsButton.style.display = isAdmin() ? 'block' : 'none';
        if (typeof updatePatternCountBadge === 'function') updatePatternCountBadge();
    }

    function showPasswordModal(userName) {
        document.getElementById('loginScreen').style.display = 'none';
        var encodedName = escapeAttribute(JSON.stringify(String(userName || '')));
        showModal(
            '<div class="modal-header">Logowanie - ' + escapeHtml(userName) + '</div>' +
            '<form onsubmit="verifyPassword(event, ' + encodedName + ')">' +
            '<div class="form-group"><label>🔒 Wprowadź PIN</label>' +
            '<input type="password" name="pin" id="passwordInput" required ' +
            'placeholder="••••" autocomplete="off" autofocus></div>' +
            '<div class="form-group"><label style="display:flex;align-items:flex-start;gap:0.6rem;line-height:1.4">' +
            '<input type="checkbox" name="remember" value="yes" style="width:22px;height:22px;min-height:22px;min-width:22px;margin:0;padding:0;accent-color:var(--accent);flex:0 0 auto">' +
            '<span>Zapamiętaj dostęp na tym urządzeniu przez 30 dni</span></label>' +
            '<small style="display:block;margin-top:0.5rem">PIN nie zostanie zapisany. Zapamiętany dostęp możesz usunąć przy wyborze użytkownika.</small></div>' +
            '<div class="button-group"><button type="submit" class="btn btn-success">✅ Zaloguj</button>' +
            '<button type="button" class="btn btn-secondary" onclick="closeModalAndReload()">❌ Anuluj</button>' +
            '</div></form>'
        );
        window.setTimeout(function () {
            var input = document.getElementById('passwordInput');
            if (input) input.focus();
        }, 100);
    }

    function attemptLogin(userName) {
        var user = (users || []).find(function (entry) {
            return entry.name === userName;
        });
        if (!user) {
            alert('Błąd - użytkownik nie znaleziony');
            return;
        }
        if (user.name === 'Gość') return loginAsGuest();
        var remembered = getRememberedAuth(user.name);
        if (remembered) return loginWithRememberedAuth(user.name, remembered);
        showPasswordModal(user.name);
    }

    function finishLogin(name, pin, event, remember) {
        return apiRequest('/api/login', {
            method: 'POST',
            public: true,
            body: { name: name, pin: pin, remember: remember === true }
        }).then(function (result) {
            var previousRemembered = getRememberedAuth(name);
            storeAuth(result);
            var rememberedSaved = false;
            if (remember === true) {
                rememberedSaved = saveRememberedAuth(name, result);
                if (previousRemembered && previousRemembered.token !== result.token) {
                    revokeToken(previousRemembered.token);
                }
            } else if (previousRemembered) {
                removeRememberedAuth(name, previousRemembered.token, true);
            }
            closeModal(true);
            hideLoginScreen();
            loadTheme();
            return loadAllData(true).then(function () {
                if (!sessionStorage.getItem(TOKEN_KEY)) return false;
                if (remember === true && !rememberedSaved) {
                    showSuccessMessage('Zalogowano. Nie udało się zapamiętać dostępu w tej przeglądarce.');
                    return true;
                }
                showSuccessMessage(name === 'Gość' ? 'Witaj w trybie gościa! 👁️' : ('Witaj ' + name + '!'));
                return true;
            });
        }).catch(function (error) {
            console.error('Logowanie do Wzory Worker nie powiodło się:', error);
            if (event) {
                alert('❌ Nieprawidłowy PIN albo nie można połączyć się z serwerem.');
                var input = document.getElementById('passwordInput');
                if (input) {
                    input.value = '';
                    input.focus();
                }
            } else {
                alert('Nie udało się zalogować jako gość: ' + error.message);
                clearAuth();
                showLoginScreen();
            }
            return false;
        });
    }

    function verifyPassword(event, userName) {
        event.preventDefault();
        var form = event.target;
        var pin = String(new FormData(form).get('pin') || '');
        var remember = new FormData(form).get('remember') === 'yes';
        var button = form.querySelector('button[type="submit"]');
        if (button) button.disabled = true;
        return finishLogin(String(userName || ''), pin, event, remember).finally(function () {
            if (button && document.body.contains(button)) button.disabled = false;
        });
    }

    function loginAsGuest() {
        return finishLogin('Gość', '', null);
    }

    function loginWithRememberedAuth(name, credential) {
        var expiry = normalizeExpiry(credential && credential.expiresAt);
        if (!credential || !credential.token || !expiry || expiry <= Date.now()) {
            removeRememberedAuth(name, credential && credential.token, false);
            showLoginScreen();
            showPasswordModal(name);
            return Promise.resolve(false);
        }
        storeAuth({
            token: credential.token,
            user: { name: name, role: credential.role || roleFor(name) || 'operator' },
            expiresAt: expiry
        });
        hideLoginScreen();
        loadTheme();
        return loadAllData(true).then(function (loaded) {
            if (!sessionStorage.getItem(TOKEN_KEY)) {
                clearRememberedAuthIfCurrent(name, credential.token);
                loginMessage = 'Zapamiętany dostęp wygasł. Wprowadź PIN, aby zalogować się ponownie.';
                showLoginScreen();
                showPasswordModal(name);
                return false;
            }
            if (loaded !== false) {
                showSuccessMessage('Witaj ' + name + '!');
                return true;
            }
            return false;
        });
    }

    function checkSession() {
        var token = sessionStorage.getItem(TOKEN_KEY);
        var expiry = normalizeExpiry(sessionStorage.getItem(EXPIRES_KEY));
        var name = sessionStorage.getItem(USER_KEY);
        if (!token || !name || !expiry || expiry <= Date.now()) {
            clearRememberedAuthIfCurrent(name, token);
            clearAuth();
            return false;
        }
        currentUser = name;
        authRole = roleFor(name) || sessionStorage.getItem(ROLE_KEY) || '';
        isGuest = name === 'Gość' || authRole.toLowerCase() === 'guest' || authRole.toLowerCase() === 'viewer';
        return true;
    }

    async function logout() {
        if (!confirm('Czy na pewno chcesz się wylogować? Zapamiętany dostęp tego użytkownika na tym urządzeniu zostanie usunięty, a aktywna sesja unieważniona.')) return;
        var name = sessionStorage.getItem(USER_KEY);
        var token = sessionStorage.getItem(TOKEN_KEY);
        if (name && token) removeRememberedAuth(name, token, false);
        clearAuth();
        var revoked = await revokeToken(token);
        if (token && !revoked) {
            alert('Nie udało się połączyć z serwerem, więc unieważnienie sesji nie zostało potwierdzone. Dostęp został usunięty z tego urządzenia.');
        }
        location.reload();
    }

    function readCacheFromKey(cacheKey, timestampKey) {
        try {
            var raw = localStorage.getItem(cacheKey);
            if (!raw) return null;
            var cached = JSON.parse(raw);
            var timestamp = Number(localStorage.getItem(timestampKey) || cached.timestamp || 0);
            var maxAge = typeof CACHE_MAX_AGE === 'number' ? CACHE_MAX_AGE : 72 * 60 * 60 * 1000;
            if (!timestamp || Date.now() - timestamp > maxAge) return null;
            return cached;
        } catch (error) {
            console.warn('Nie udało się odczytać cache Wzory:', error);
            return null;
        }
    }

    function sanitizeCachedData(value) {
        if (!value || typeof value !== 'object') return null;
        var sanitized = {
            clients: Array.isArray(value.clients) ? value.clients : [],
            patterns: Array.isArray(value.patterns) ? value.patterns : [],
            sections: Array.isArray(value.sections) ? value.sections : [],
            comments: Array.isArray(value.comments) ? value.comments : [],
            history: Array.isArray(value.history) ? value.history : [],
            aniloxy: Array.isArray(value.aniloxy) ? value.aniloxy : [],
            colorRecords: Array.isArray(value.colorRecords) ? value.colorRecords : [],
            users: safeUsers(users),
            timestamp: Date.now()
        };
        if (typeof hasUsableAppData === 'function' && !hasUsableAppData(sanitized)) return null;
        return sanitized;
    }

    function readAppCache() {
        var current = readCacheFromKey(CACHE_KEY, CACHE_TIMESTAMP_KEY);
        if (current) return sanitizeCachedData(current);
        var legacy = readCacheFromKey(LEGACY_CACHE_KEY, LEGACY_CACHE_TIMESTAMP_KEY);
        return sanitizeCachedData(legacy);
    }

    function loadFromCache() {
        return readAppCache();
    }

    function loadLastKnownGoodCache() {
        return readAppCache();
    }

    function saveToCache(data) {
        var value = sanitizeCachedData(data || {});
        if (!value) return;
        dataAppliedGeneration++;
        try {
            var timestamp = Date.now();
            value.timestamp = timestamp;
            localStorage.setItem(CACHE_KEY, JSON.stringify(value));
            localStorage.setItem(CACHE_TIMESTAMP_KEY, String(timestamp));
            persistedCacheGeneration = dataAppliedGeneration;
        } catch (error) {
            console.error('Błąd zapisu cache Wzory:', error);
        }
    }

    function applyCachedAppData(cached) {
        var safe = sanitizeCachedData(cached);
        if (!safe) return false;
        clients = safe.clients;
        sections = safe.sections;
        comments = safe.comments;
        history = safe.history;
        aniloxy = safe.aniloxy;
        colorRecords = safe.colorRecords;
        rebuildColorMap();
        window.allPatternsWithParents = safe.patterns;
        var groups = {};
        safe.patterns.forEach(function (pattern) {
            var key = String(pattern.klient_id || '') + '_' + String(pattern.numer || '');
            if (!groups[key] || Number(pattern.id) > Number(groups[key].id)) groups[key] = pattern;
        });
        patterns = Object.keys(groups).map(function (key) { return groups[key]; });
        return true;
    }

    function purgeLegacyCacheAfterBootstrap() {
        try {
            localStorage.removeItem(LEGACY_CACHE_KEY);
            localStorage.removeItem(LEGACY_CACHE_TIMESTAMP_KEY);
        } catch (error) {
            console.warn('Nie udało się usunąć starego cache Wzory:', error);
        }
    }

    function fetchSheetData(sheetName) {
        return fetchBootstrap(false).then(function (snapshot) {
            return sheetRows(snapshot, sheetName);
        });
    }

    function fetchColorsSheetData() {
        return fetchSheetData('kolor').then(function (rows) {
            colorsSheetName = 'kolor';
            return rows;
        });
    }

    function appendToSheet() {
        return Promise.reject(new Error('Zapisy do arkuszy wykonuje atomowo endpoint D1.'));
    }

    function batchAppendToSheet() {
        return Promise.reject(new Error('Zapisy do arkuszy wykonuje atomowo endpoint D1.'));
    }

    function randomUuid() {
        if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
        var bytes = new Uint8Array(16);
        if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
            window.crypto.getRandomValues(bytes);
        } else {
            for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
        }
        bytes[6] = (bytes[6] & 15) | 64;
        bytes[8] = (bytes[8] & 63) | 128;
        var hex = Array.from(bytes, function (byte) { return byte.toString(16).padStart(2, '0'); }).join('');
        return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' +
            hex.slice(16, 20) + '-' + hex.slice(20);
    }

    function formFingerprint(form, kind, extra) {
        var values = Array.from(new FormData(form).entries()).map(function (entry) {
            return [String(entry[0]), String(entry[1])];
        });
        var pickers = [];
        for (var i = 1; i <= 10; i++) {
            var picker = document.getElementById('custom_color_' + i);
            pickers.push(picker ? [picker.value, picker.dataset.userPicked || '',
                picker.dataset.originalColor || '', picker.dataset.originalOverride || ''] : null);
        }
        return JSON.stringify({
            kind: kind,
            fields: values,
            pickers: pickers,
            user: currentUser || '',
            client: currentClient && currentClient.id || '',
            pattern: currentPattern && currentPattern.id || '',
            extra: extra || null
        });
    }

    function nextLegacyPatternId() {
        var maximum = Date.now();
        var existing = window.allPatternsWithParents || patterns || [];
        existing.forEach(function (pattern) {
            var id = Number(pattern && pattern.id);
            if (Number.isFinite(id)) maximum = Math.max(maximum, id + 1);
        });
        nextPatternTimestamp = Math.max(maximum, nextPatternTimestamp + 1);
        return String(nextPatternTimestamp);
    }

    function mutationContext(form, kind, extra) {
        var fingerprint = formFingerprint(form, kind, extra);
        var previous = mutationStateByForm.get(form);
        if (previous && previous.fingerprint === fingerprint) return previous;
        var context = {
            fingerprint: fingerprint,
            id: randomUuid(),
            timestamp: getPolishTimestamp(),
            patternId: nextLegacyPatternId()
        };
        mutationStateByForm.set(form, context);
        return context;
    }

    function nextClientId() {
        var maximum = 0;
        (clients || []).forEach(function (client) {
            var match = String(client.id || '').match(/^CL(\d+)$/);
            if (match) maximum = Math.max(maximum, parseInt(match[1], 10));
        });
        return 'CL' + String(maximum + 1).padStart(3, '0');
    }

    function validatePatternSections(formData) {
        var errors = [];
        for (var i = 1; i <= 10; i++) {
            var color = String(formData.get('kolor_' + i) || '').trim();
            var anilox = String(formData.get('anilox_' + i) || '').trim();
            if (color && !anilox) {
                errors.push('Sekcja ' + i + ': Wybrałeś kolor "' + color +
                    '" ale nie wybrałeś wałka rastrowego!');
            }
        }
        if (errors.length) {
            alert('⚠️ Błędy walidacji:\n\n' + errors.join('\n'));
            return false;
        }
        return true;
    }

    function collectGlobalColorRows(formData, timestamp) {
        var rowsByKey = new Map();
        for (var i = 1; i <= 10; i++) {
            var decision = getSectionHexDecision(formData, i);
            var name = String(decision.kolor || '').trim();
            var hex = normalizeHexColor(decision.globalHexToSave || '');
            var key = normalizeColorName(name);
            if (!key || !hex || rowsByKey.has(key) || getColorRecordForName(name)) continue;
            rowsByKey.set(key, [name, hex, currentUser || 'System', timestamp]);
        }
        return Array.from(rowsByKey.values());
    }

    function ensureGlobalColorsFromForm(formData) {
        return collectGlobalColorRows(formData, getPolishTimestamp());
    }

    function appendColorRecord() {
        return Promise.reject(new Error('Kolory należy zapisywać razem z operacją Wzory.'));
    }

    function updateMirrorFromResult(result) {
        if (!result) return;
        if (result.revision !== undefined) lastLoadedRevision = result.revision;
        if (cloudSnapshot) {
            if (result.revision !== undefined) cloudSnapshot.revision = result.revision;
            if (result.mirrorPending !== undefined) cloudSnapshot.mirrorPending = result.mirrorPending;
        }
        if (result.mirrorPending !== undefined) showMirrorStatus(result.mirrorPending);
    }

    function postOperation(payload) {
        return apiRequest('/api/operations', {
            method: 'POST',
            body: payload
        }).then(function (result) {
            if (!result || result.ok === false) throw new Error('Serwer nie potwierdził zapisu.');
            updateMirrorFromResult(result);
            invalidateBootstrap();
            return result;
        }).catch(function (error) {
            if (error && error.status === 401) {
                clearExpiredAuth();
                closeModal();
                showLoginScreen();
            }
            throw error;
        });
    }

    function postFormOperation(context, payload) {
        if (!context.payload) context.payload = JSON.parse(JSON.stringify(payload));
        return postOperation(context.payload);
    }

    function loadAllData() {
        if (typeof legacyLoadAllData !== 'function') {
            return Promise.reject(new Error('Nie znaleziono loadera danych Wzory.'));
        }
        var previousAppliedGeneration = dataAppliedGeneration;
        var previousPersistedGeneration = persistedCacheGeneration;
        return fetchBootstrap(true).then(function (snapshot) {
            return legacyLoadAllData(true).then(function () {
                if (dataAppliedGeneration === previousAppliedGeneration) {
                    throw new Error('Nie udało się załadować kompletnego zestawu danych z D1.');
                }
                lastLoadedRevision = snapshot.revision;
                showMirrorStatus(snapshot.mirrorPending);
                if (persistedCacheGeneration > previousPersistedGeneration) {
                    purgeLegacyCacheAfterBootstrap();
                }
                return true;
            });
        }).catch(function (error) {
            console.error('Błąd pobierania danych Wzory z D1:', error);
            if (dataAppliedGeneration > previousAppliedGeneration) {
                return true;
            }
            if (error && error.status === 401) {
                clearExpiredAuth();
                closeModal();
                showLoginScreen();
                return false;
            }
            var fallback = loadLastKnownGoodCache();
            if (fallback) {
                applyCachedAppData(fallback);
                renderView();
                showSuccessMessage('Nie udało się odświeżyć danych online. Pokazuję ostatnią zapisaną wersję.');
            } else {
                showSuccessMessage('Nie udało się pobrać danych z serwera. Sprawdź połączenie i spróbuj ponownie.');
            }
            return false;
        });
    }

    function syncInBackground() {
        if (isSyncing) return Promise.resolve();
        isSyncing = true;
        return fetchBootstrap(true).then(function (snapshot) {
            var changed = lastLoadedRevision !== null && snapshot.revision !== lastLoadedRevision;
            if (changed) {
                var previousAppliedGeneration = dataAppliedGeneration;
                var previousPersistedGeneration = persistedCacheGeneration;
                return legacyLoadAllData(true).then(function () {
                    if (dataAppliedGeneration > previousAppliedGeneration) {
                        lastLoadedRevision = snapshot.revision;
                        if (persistedCacheGeneration > previousPersistedGeneration) {
                            purgeLegacyCacheAfterBootstrap();
                        }
                    }
                    showMirrorStatus(snapshot.mirrorPending, snapshot.mirrorPending ?
                        ('Sheets: ' + snapshot.mirrorPending + ' oczekujących') : 'Zaktualizowano');
                });
            }
            showMirrorStatus(snapshot.mirrorPending);
        }).catch(function (error) {
            if (error && error.status === 401) {
                clearExpiredAuth();
                showLoginScreen();
            } else {
                console.warn('Synchronizacja Wzory nie powiodła się:', error);
            }
        }).finally(function () {
            isSyncing = false;
        });
    }

    function initApp() {
        return loadUsers().catch(function () {
            return users;
        }).then(function () {
            if (!checkSession()) {
                showLoginScreen();
                return false;
            }
            hideLoginScreen();
            loadTheme();
            return loadAllData(true);
        });
    }

    function addClient(event) {
        event.preventDefault();
        if (isGuest) {
            alert('❌ Konto gościa nie ma uprawnień do dodawania klientów.');
            return;
        }
        var form = event.target;
        var data = new FormData(form);
        var rawNum = String(data.get('numer') || '').trim();
        var number = extractClientNumber(rawNum);
        var name = String(data.get('nazwa') || '').trim();
        if (!number || !/^\d+$/.test(number)) {
            alert('⚠️ Numer klienta powinien być samą liczbą, np. 26.');
            return;
        }
        var duplicate = (clients || []).find(function (client) {
            return String(client.numer || '').trim() === number;
        });
        if (duplicate && !confirm('Klient o numerze ' + number + ' już istnieje: ' +
            duplicate.nazwa + '.\n\nCzy mimo to dodać nowego klienta?')) return;

        var context = mutationContext(form, 'create-client', { rawNum: rawNum, number: number, name: name });
        if (!context.clientId) context.clientId = nextClientId();
        var clientId = context.clientId;
        var details = rawNum !== number ? name + ' (' + number + ') - wpis z formularza: ' + rawNum :
            name + ' (' + number + ')';
        var button = form.querySelector('button[type="submit"]');
        var originalText = button ? button.innerHTML : '';
        if (button) {
            button.disabled = true;
            button.innerHTML = '⏳ Zapisywanie...';
        }
        return postFormOperation(context, {
            id: context.id,
            kind: 'create-client',
            client: { id: clientId, numer: number, nazwa: name },
            historyRow: [context.timestamp, currentUser || 'System', 'Dodano klienta', details]
        }).then(function () {
            closeModal(true);
            showSuccessMessage(rawNum !== number ?
                ('Klient dodany. Zapisano numer ' + number + ' zamiast ' + rawNum + '.') :
                'Klient dodany pomyślnie!');
            return loadAllData(true).then(function (loaded) {
                if (loaded) form.dispatchEvent(new CustomEvent('client-created', { detail: clientId }));
                return loaded;
            });
        }).catch(function (error) {
            alert('Błąd podczas dodawania klienta: ' + error.message);
            if (button) {
                button.disabled = false;
                button.innerHTML = originalText;
            }
        });
    }

    function addPattern(event) {
        event.preventDefault();
        if (isGuest) {
            alert('❌ Konto gościa nie ma uprawnień do dodawania wzorów.');
            return;
        }
        var form = event.target;
        var formData = new FormData(form);
        if (!validatePatternSections(formData)) return;
        var number = String(formData.get('numer') || '').trim();
        var name = String(formData.get('nazwa') || '').trim();
        var noteText = String(formData.get('uwagi_tresc') || '').trim();
        var context = mutationContext(form, 'create-pattern', {
            clientId: currentClient && currentClient.id,
            number: number,
            name: name
        });
        var patternId = context.patternId;
        var sectionRows = buildSectionsDataFromForm(formData, patternId);
        var noteRows = noteText ? [[patternId, currentUser || 'System', context.timestamp, noteText]] : [];
        var historyRow = [context.timestamp, currentUser || 'System', 'Dodano wzór',
            name + ' (' + number + ') dla ' + currentClient.nazwa];
        var colorRows = collectGlobalColorRows(formData, context.timestamp);
        var button = form.querySelector('button[type="submit"]');
        var originalText = button ? button.innerHTML : '';
        if (button) {
            button.disabled = true;
            button.innerHTML = '⏳ Zapisywanie...';
        }
        return postFormOperation(context, {
            id: context.id,
            kind: 'create-pattern',
            patternRow: [patternId, number, name, currentClient.id, '', ''],
            sectionRows: sectionRows,
            noteRows: noteRows,
            historyRows: [historyRow],
            colorRows: colorRows
        }).then(function () {
            closeModal(true);
            form.dispatchEvent(new Event('pattern-saved'));
            showSuccessMessage('Wzór dodany pomyślnie!');
            return loadAllData(true);
        }).then(function () {
            if (currentClient) showPatterns(currentClient.id);
        }).catch(function (error) {
            alert('Błąd podczas dodawania wzoru: ' + error.message);
            if (button) {
                button.disabled = false;
                button.innerHTML = originalText;
            }
        });
    }

    function saveEditedPattern(event) {
        event.preventDefault();
        if (isGuest) {
            alert('❌ Konto gościa nie ma uprawnień do edycji wzorów.');
            return;
        }
        var form = event.target;
        var formData = new FormData(form);
        if (!validatePatternSections(formData)) return;
        var context = mutationContext(form, 'edit-pattern', {
            sourceId: currentPattern && currentPattern.id,
            clientId: currentClient && currentClient.id
        });
        var patternId = context.patternId;
        var number = currentPattern.numer;
        var name = currentPattern.nazwa;
        var oldNotes = (comments || []).filter(function (comment) {
            return String(comment.wzor_id) === String(currentPattern.id);
        });
        var noteRows = oldNotes.map(function (comment) {
            return [patternId, comment.autor, comment.data, comment.tresc];
        });
        var historyRow = [context.timestamp, currentUser || 'System', 'Edytowano wzór',
            name + ' (' + number + ') - stara: ' + currentPattern.id + ', nowa: ' + patternId +
            '. Skopiowano ' + oldNotes.length + ' uwag(i).'];
        var button = form.querySelector('button[type="submit"]');
        var originalText = button ? button.innerHTML : '';
        if (button) {
            button.disabled = true;
            button.innerHTML = '⏳ Zapisywanie...';
        }
        return postFormOperation(context, {
            id: context.id,
            kind: 'edit-pattern',
            patternRow: [patternId, number, name, currentClient.id,
                currentPattern.zdjecie_url || '', currentPattern.id],
            sectionRows: buildSectionsDataFromForm(formData, patternId),
            noteRows: noteRows,
            historyRows: [historyRow],
            colorRows: collectGlobalColorRows(formData, context.timestamp)
        }).then(function () {
            closeModal(true);
            form.dispatchEvent(new Event('pattern-saved'));
            showSuccessMessage('Wzór został zaktualizowany!');
            return loadAllData(true);
        }).then(function () {
            var updated = (patterns || []).find(function (pattern) {
                return String(pattern.id) === String(patternId);
            });
            if (updated) {
                currentPattern = updated;
                currentView = 'pattern-detail';
                renderView();
            } else {
                location.reload();
            }
        }).catch(function (error) {
            alert('Błąd podczas edycji wzoru: ' + error.message);
            if (button) {
                button.disabled = false;
                button.innerHTML = originalText;
            }
        });
    }

    function addComment(event) {
        event.preventDefault();
        if (isGuest) {
            alert('❌ Konto gościa nie ma uprawnień do dodawania uwag.');
            return;
        }
        var form = event.target;
        var noteText = String(new FormData(form).get('tresc') || '').trim();
        if (!noteText) return;
        var context = mutationContext(form, 'add-note', {
            patternId: currentPattern && currentPattern.id,
            text: noteText
        });
        var historyRow = [context.timestamp, currentUser || 'System', 'Dodano uwagę',
            'Wzór: ' + currentPattern.nazwa];
        var button = form.querySelector('button[type="submit"]');
        var originalText = button ? button.innerHTML : '';
        if (button) {
            button.disabled = true;
            button.innerHTML = '⏳ Zapisywanie...';
        }
        return postFormOperation(context, {
            id: context.id,
            kind: 'add-note',
            noteRow: [currentPattern.id, currentUser || 'System', context.timestamp, noteText],
            historyRow: historyRow
        }).then(function () {
            closeModal(true);
            showSuccessMessage('Uwaga dodana!');
            return loadAllData(true);
        }).catch(function (error) {
            alert('Błąd podczas dodawania uwagi: ' + error.message);
            if (button) {
                button.disabled = false;
                button.innerHTML = originalText;
            }
        });
    }

    function saveCopiedPattern(event) {
        event.preventDefault();
        if (isGuest) {
            alert('❌ Konto gościa nie ma uprawnień do kopiowania wzorów.');
            return;
        }
        var form = event.target;
        var formData = new FormData(form);
        if (!validatePatternSections(formData)) return;
        var number = String(formData.get('numer') || '').trim();
        var name = String(formData.get('nazwa') || '').trim();
        var context = mutationContext(form, 'copy-pattern', {
            sourceId: currentPattern && currentPattern.id,
            targetClientId: currentClient && currentClient.id,
            number: number,
            name: name
        });
        var patternId = context.patternId;
        var historyRow = [context.timestamp, currentUser || 'System', 'Skopiowano wzór',
            name + ' (' + number + ') dla ' + currentClient.nazwa];
        var button = form.querySelector('button[type="submit"]');
        var originalText = button ? button.innerHTML : '';
        if (button) {
            button.disabled = true;
            button.innerHTML = '⏳ Zapisywanie...';
        }
        return postFormOperation(context, {
            id: context.id,
            kind: 'copy-pattern',
            patternRow: [patternId, number, name, currentClient.id,
                currentPattern.zdjecie_url || '', ''],
            sectionRows: buildSectionsDataFromForm(formData, patternId),
            noteRows: [],
            historyRows: [historyRow],
            colorRows: collectGlobalColorRows(formData, context.timestamp)
        }).then(function () {
            closeModal(true);
            showSuccessMessage('Wzór został skopiowany i zapisany!');
            return loadAllData(true);
        }).then(function () {
            showPatternDetail(patternId);
        }).catch(function (error) {
            alert('Błąd podczas kopiowania wzoru: ' + error.message);
            if (button) {
                button.disabled = false;
                button.innerHTML = originalText;
            }
        });
    }

    function saveColorsAdmin(event) {
        event.preventDefault();
        if (!isAdmin()) {
            alert('Ten panel jest dostępny tylko dla administratora.');
            return;
        }
        var form = event.target;
        var formData = new FormData(form);
        var updates = [];
        for (var pair of formData.entries()) {
            if (!String(pair[0]).startsWith('name_')) continue;
            var index = String(pair[0]).slice(5);
            var name = String(pair[1] || '').trim();
            var hex = normalizeHexColor(formData.get('hex_' + index));
            var originalHex = normalizeHexColor(formData.get('original_hex_' + index));
            if (name && hex && hex !== originalHex) updates.push({ name: name, hex: hex });
        }
        if (!updates.length) {
            showSuccessMessage('Nie ma zmian do zapisania.');
            closeModal();
            return;
        }
        var context = mutationContext(form, 'set-colors', updates);
        var colorRows = updates.map(function (update) {
            return [update.name, update.hex, currentUser || 'System', context.timestamp];
        });
        var historyRow = [context.timestamp, currentUser || 'System', 'Zmieniono bazę kolorów',
            'Zaktualizowano ' + updates.length + ' kolorów'];
        var button = form.querySelector('button[type="submit"]');
        var originalText = button ? button.innerHTML : '';
        if (button) {
            button.disabled = true;
            button.innerHTML = 'Zapisywanie...';
        }
        return postFormOperation(context, {
            id: context.id,
            kind: 'set-colors',
            colorRows: colorRows,
            historyRow: historyRow
        }).then(function () {
            closeModal(true);
            showSuccessMessage('Zapisano ' + updates.length + ' kolorów w bazie.');
            return loadAllData(true);
        }).then(function () {
            renderView();
        }).catch(function (error) {
            alert('Błąd podczas zapisywania kolorów: ' + error.message);
            if (button) {
                button.disabled = false;
                button.innerHTML = originalText;
            }
        });
    }

    function showColorsAdminModal() {
        if (!isAdmin()) {
            alert('Ten panel jest dostępny tylko dla administratora.');
            return;
        }
        if (typeof legacyShowColorsAdminModal !== 'function') return;
        if (currentUser === 'Kamil') return legacyShowColorsAdminModal();
        var originalUser = currentUser;
        currentUser = 'Kamil';
        try {
            legacyShowColorsAdminModal();
        } finally {
            currentUser = originalUser;
        }
    }

    function closeModalAndReload() {
        closeModal();
        showLoginScreen();
    }

    window.loadUsers = loadUsers;
    window.retryLoadUsers = retryLoadUsers;
    window.showLoginScreen = showLoginScreen;
    window.hideLoginScreen = hideLoginScreen;
    window.showPasswordModal = showPasswordModal;
    window.attemptLogin = attemptLogin;
    window.forgetRememberedLogin = forgetRememberedLogin;
    window.verifyPassword = verifyPassword;
    window.loginAsGuest = loginAsGuest;
    window.checkSession = checkSession;
    window.logout = logout;
    window.fetchSheetData = fetchSheetData;
    window.fetchColorsSheetData = fetchColorsSheetData;
    window.appendToSheet = appendToSheet;
    window.batchAppendToSheet = batchAppendToSheet;
    window.loadFromCache = loadFromCache;
    window.loadLastKnownGoodCache = loadLastKnownGoodCache;
    window.saveToCache = saveToCache;
    window.applyCachedAppData = applyCachedAppData;
    window.loadAllData = loadAllData;
    window.syncInBackground = syncInBackground;
    window.addClient = addClient;
    window.addPattern = addPattern;
    window.saveEditedPattern = saveEditedPattern;
    window.addComment = addComment;
    window.saveCopiedPattern = saveCopiedPattern;
    window.ensureGlobalColorsFromForm = ensureGlobalColorsFromForm;
    window.appendColorRecord = appendColorRecord;
    window.saveColorsAdmin = saveColorsAdmin;
    window.showColorsAdminModal = showColorsAdminModal;
    window.closeModalAndReload = closeModalAndReload;
    window.initApp = initApp;

    initApp();
})();
