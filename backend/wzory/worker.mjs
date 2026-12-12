const encoder = new TextEncoder();
const SESSION_TTL_SECONDS = 12 * 60 * 60;
const REMEMBERED_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
const PBKDF2_ITERATIONS = 50_000;
const LOGIN_WINDOW_SECONDS = 15 * 60;
const LOGIN_MAX_FAILURES = 8;
const MAX_IMPORT_BYTES = 8 * 1024 * 1024;
const MAX_OPERATION_BYTES = 1024 * 1024;
const MAX_MUTATION_ROWS = 850;
const MAX_D1_BATCH = 200;
const MAX_SHEETS_RESPONSE_BYTES = 8 * 1024 * 1024;

const SHEETS = {
    Klienci: { table: 'clients', fields: ['legacy_id', 'numer', 'nazwa'], indexes: [0, 1, 2] },
    Wzory: { table: 'patterns', fields: ['legacy_id', 'numer', 'nazwa', 'klient_id', 'zdjecie_url', 'parent_id'], indexes: [0, 1, 2, 3, 4, 5] },
    Sekcje: { table: 'sections', fields: ['wzor_id', 'nr_sekcji', 'kolor', 'anilox', 'kolor_hex_override'], indexes: [0, 1, 2, 3, 4] },
    Uwagi: { table: 'notes', fields: ['wzor_id', 'autor', 'data', 'tresc'], indexes: [0, 1, 2, 3] },
    Historia: { table: 'history', fields: ['data', 'kto', 'akcja', 'szczegoly'], indexes: [0, 1, 2, 3] },
    Aniloxy: { table: 'aniloxy', fields: ['anilox'], indexes: [0] },
    kolor: { table: 'colors', fields: ['nazwa', 'hex', 'autor', 'data'], indexes: [0, 1, 2, 3] }
};

const REQUIRED_SHEETS = ['Klienci', 'Wzory', 'Sekcje', 'Uwagi', 'Historia', 'Aniloxy'];
const COLOR_SHEET_NAMES = ['kolor', 'Kolor', 'Kolory', 'kolory', 'KOLOR'];
const COLOR_DATE_COLUMNS = { kolor: new Set([3]), Uwagi: new Set([2]), Historia: new Set([0]) };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

class HttpError extends Error {
    constructor(status, code) {
        super(code);
        this.status = status;
        this.code = code;
    }
}

function cellText(value) {
    if (value === null || value === undefined) return '';
    return String(value);
}

function jsonResponse(request, env, body, status = 200) {
    const headers = new Headers({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    addCorsHeaders(headers, request, env);
    return new Response(JSON.stringify(body), { status, headers });
}

function allowedOrigin(origin, env) {
    if (!origin) return false;
    const configured = String(env.CORS_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean);
    if (configured.includes(origin)) return true;
    try {
        const parsed = new URL(origin);
        if (parsed.protocol === 'https:' && (parsed.hostname === 'github.io' || parsed.hostname.endsWith('.github.io'))) return true;
        return ['localhost', '127.0.0.1'].includes(parsed.hostname) && [4173, 5173, 8000, 8080].includes(Number(parsed.port));
    } catch {
        return false;
    }
}

function addCorsHeaders(headers, request, env) {
    const origin = request.headers.get('Origin');
    headers.set('Vary', 'Origin');
    if (!allowedOrigin(origin, env)) return;
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Import-Key');
    headers.set('Access-Control-Max-Age', '600');
}

async function readJsonBody(request, maxBytes) {
    const contentLength = Number(request.headers.get('Content-Length') || 0);
    if (contentLength > maxBytes) throw new HttpError(413, 'request_too_large');
    if (!request.body) throw new HttpError(400, 'invalid_json');
    const reader = request.body.getReader();
    const parts = [];
    let total = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
            await reader.cancel();
            throw new HttpError(413, 'request_too_large');
        }
        parts.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
        bytes.set(part, offset);
        offset += part.byteLength;
    }
    try {
        return JSON.parse(new TextDecoder().decode(bytes));
    } catch {
        throw new HttpError(400, 'invalid_json');
    }
}

async function readLimitedText(response, maxBytes) {
    const contentLength = Number(response.headers.get('Content-Length') || 0);
    if (contentLength > maxBytes) throw new Error('upstream_response_too_large');
    if (!response.body) return '';
    const reader = response.body.getReader();
    const parts = [];
    let total = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
            await reader.cancel();
            throw new Error('upstream_response_too_large');
        }
        parts.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
        bytes.set(part, offset);
        offset += part.byteLength;
    }
    return new TextDecoder().decode(bytes);
}

function toHex(bytes) {
    return [...new Uint8Array(bytes)].map(value => value.toString(16).padStart(2, '0')).join('');
}

function randomHex(bytes = 16) {
    const value = new Uint8Array(bytes);
    crypto.getRandomValues(value);
    return toHex(value);
}

function randomToken() {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

async function sha256(value) {
    return toHex(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
}

function constantTimeEqual(left, right) {
    const a = encoder.encode(String(left));
    const b = encoder.encode(String(right));
    let difference = a.length ^ b.length;
    const maxLength = Math.max(a.length, b.length);
    for (let index = 0; index < maxLength; index += 1) {
        difference |= (a[index] || 0) ^ (b[index] || 0);
    }
    return difference === 0;
}

async function hashPin(pin, saltHex, iterations = PBKDF2_ITERATIONS) {
    const key = await crypto.subtle.importKey('raw', encoder.encode(pin), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({
        name: 'PBKDF2',
        hash: 'SHA-256',
        salt: Uint8Array.from(saltHex.match(/.{2}/g) || [], pair => Number.parseInt(pair, 16)),
        iterations
    }, key, 256);
    return toHex(bits);
}

function stableStringify(value) {
    if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
    if (value && typeof value === 'object') {
        const keys = Object.keys(value).sort();
        return `{${keys.map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
    }
    return JSON.stringify(value);
}

async function currentImportStatus(db) {
    return (await db.prepare("SELECT state_value FROM app_state WHERE state_key = 'import_status'").first('state_value')) || 'empty';
}

async function requireReady(db) {
    if (await currentImportStatus(db) !== 'ready') throw new HttpError(503, 'database_not_initialized');
}

async function revision(db) {
    return Number((await db.prepare("SELECT state_value FROM app_state WHERE state_key = 'revision'").first('state_value')) || 0);
}

async function mirrorPendingCount(db) {
    const row = await db.prepare("SELECT COUNT(*) AS count FROM mirror_outbox WHERE status != 'done'").first();
    return Number(row?.count || 0);
}

function validateSheetRows(rows, sheetName) {
    if (!Array.isArray(rows) || rows.length === 0 || !Array.isArray(rows[0]) || rows[0].length === 0) {
        throw new HttpError(400, `invalid_sheet_${sheetName}`);
    }
    for (const row of rows) {
        if (!Array.isArray(row) || row.some(value => value !== null && !['string', 'number', 'boolean'].includes(typeof value))) {
            throw new HttpError(400, `invalid_sheet_${sheetName}`);
        }
    }
}

function recordValues(sheetName, row, position) {
    const definition = SHEETS[sheetName];
    const cells = definition.indexes.map(index => cellText(row[index]));
    return [position, ...cells, JSON.stringify(row)];
}

function insertRowsStatement(db, sheetName, rows, startPosition) {
    const definition = SHEETS[sheetName];
    const columns = ['row_position', ...definition.fields, 'row_json'];
    const rowPlaceholders = `(${columns.map(() => '?').join(',')})`;
    const valuesSql = rows.map((_, index) => rowPlaceholders).join(',');
    const values = rows.flatMap((row, index) => recordValues(sheetName, row, startPosition + index));
    return db.prepare(`INSERT INTO ${definition.table} (${columns.join(', ')}) VALUES ${valuesSql}`).bind(...values);
}

async function batchIntoChunks(db, statements, size = MAX_D1_BATCH) {
    const batches = [];
    for (let offset = 0; offset < statements.length; offset += size) {
        batches.push(await db.batch(statements.slice(offset, offset + size)));
    }
    return batches;
}

function validateImportPayload(payload) {
    if (!payload || !payload.sheets || typeof payload.sheets !== 'object' || Array.isArray(payload.sheets)) {
        throw new HttpError(400, 'missing_sheets');
    }
    const sheets = payload.sheets;
    for (const name of REQUIRED_SHEETS) validateSheetRows(sheets[name], name);
    validateSheetRows(sheets['Użytkownicy'], 'Użytkownicy');
    const colorName = COLOR_SHEET_NAMES.find(name => sheets[name] !== undefined);
    if (!colorName) throw new HttpError(400, 'missing_sheet_kolor');
    validateSheetRows(sheets[colorName], colorName);
    const normalized = { ...sheets, kolor: sheets[colorName] };
    const users = [];
    const seen = new Set();
    for (let index = 1; index < sheets['Użytkownicy'].length; index += 1) {
        const row = sheets['Użytkownicy'][index];
        const name = cellText(row[0]).trim();
        if (!name) continue;
        const pin = cellText(row[1]);
        const normalizedName = name.toLocaleLowerCase('pl-PL');
        if (name === 'Gość' || seen.has(normalizedName)) throw new HttpError(422, 'invalid_user_list');
        if (!pin || pin.length > 128) throw new HttpError(422, 'invalid_user_list');
        seen.add(normalizedName);
        users.push({ name, pin, role: name === 'Kamil' ? 'admin' : 'operator' });
    }
    if (!users.length) throw new HttpError(422, 'invalid_user_list');
    return { sheets: normalized, colorSourceName: colorName, users };
}

async function acquireLease(db, name, ttlSeconds) {
    const now = Math.floor(Date.now() / 1000);
    const token = randomHex(16);
    const result = await db.prepare(
        'UPDATE worker_leases SET lease_token = ?, lease_until = ? WHERE lease_name = ? AND lease_until <= ?'
    ).bind(token, now + ttlSeconds, name, now).run();
    return Number(result.meta?.changes || 0) === 1 ? token : null;
}

async function releaseLease(db, name, token) {
    await db.prepare("UPDATE worker_leases SET lease_token = '', lease_until = 0 WHERE lease_name = ? AND lease_token = ?")
        .bind(name, token).run();
}

async function importSheets(request, env) {
    if (!env.IMPORT_KEY) throw new HttpError(503, 'import_not_configured');
    if (!constantTimeEqual(request.headers.get('X-Import-Key') || '', env.IMPORT_KEY)) throw new HttpError(403, 'forbidden');
    const payload = await readJsonBody(request, MAX_IMPORT_BYTES);
    const imported = validateImportPayload(payload);
    const lease = await acquireLease(env.DB, 'import', 10 * 60);
    if (!lease) throw new HttpError(409, 'import_in_progress');

    try {
        if (await currentImportStatus(env.DB) === 'ready') throw new HttpError(409, 'database_not_empty');

        const hashedUsers = [];
        for (let index = 0; index < imported.users.length; index += 1) {
            const user = imported.users[index];
            const salt = randomHex(16);
            hashedUsers.push({ ...user, salt, hash: await hashPin(user.pin, salt), order: index });
        }

        const resetStatements = [
            'DELETE FROM sessions', 'DELETE FROM login_limits', 'DELETE FROM users',
            'DELETE FROM clients', 'DELETE FROM patterns', 'DELETE FROM sections',
            'DELETE FROM notes', 'DELETE FROM history', 'DELETE FROM aniloxy',
            'DELETE FROM colors', 'DELETE FROM sheet_headers', 'DELETE FROM operations',
            'DELETE FROM operation_revisions', 'DELETE FROM issued_ids', 'DELETE FROM mirror_outbox',
            "UPDATE app_state SET state_value = 'importing' WHERE state_key = 'import_status'",
            "UPDATE app_state SET state_value = '0' WHERE state_key = 'revision'"
        ].map(sql => env.DB.prepare(sql));
        await env.DB.batch(resetStatements);

        const importedCounts = {};
        const rowStatements = [];
        for (const sheetName of Object.keys(SHEETS)) {
            const sourceName = sheetName === 'kolor' ? imported.colorSourceName : sheetName;
            const sourceRows = imported.sheets[sheetName];
            const header = sourceRows[0];
            rowStatements.push(env.DB.prepare('INSERT INTO sheet_headers (sheet_key, source_name, row_json) VALUES (?, ?, ?)')
                .bind(sheetName, sourceName, JSON.stringify(header)));
            const dataRows = sourceRows.slice(1);
            importedCounts[sheetName] = dataRows.length;
            for (let offset = 0; offset < dataRows.length; offset += 10) {
                rowStatements.push(insertRowsStatement(env.DB, sheetName, dataRows.slice(offset, offset + 10), offset));
            }
        }
        for (const user of hashedUsers) {
            rowStatements.push(env.DB.prepare(
                'INSERT INTO users (name, role, display_order, pin_salt, pin_hash, pin_iterations, active) VALUES (?, ?, ?, ?, ?, ?, 1)'
            ).bind(user.name, user.role, user.order, user.salt, user.hash, PBKDF2_ITERATIONS));
        }
        await batchIntoChunks(env.DB, rowStatements);
        await env.DB.batch([
            env.DB.prepare("UPDATE app_state SET state_value = ? WHERE state_key = 'color_source_name'").bind(imported.colorSourceName),
            env.DB.prepare("UPDATE app_state SET state_value = 'ready' WHERE state_key = 'import_status'")
        ]);
        await releaseLease(env.DB, 'import', lease);
        return { ok: true, imported: { ...importedCounts, users: hashedUsers.length }, revision: 0 };
    } catch (error) {
        await env.DB.prepare("UPDATE app_state SET state_value = 'failed' WHERE state_key = 'import_status' AND state_value = 'importing'").run();
        await releaseLease(env.DB, 'import', lease);
        if (error instanceof HttpError) throw error;
        console.error('Wzory import failed', error?.name || 'Error', error?.message || '');
        throw new HttpError(500, 'import_failed');
    }
}

async function listUsers(env) {
    await requireReady(env.DB);
    const result = await env.DB.prepare('SELECT name, role FROM users WHERE active = 1 ORDER BY display_order, name').all();
    return { users: [...result.results.map(user => ({ name: user.name, role: user.role })), { name: 'Gość', role: 'guest' }] };
}

async function login(request, env) {
    await requireReady(env.DB);
    const body = await readJsonBody(request, 8192);
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    const pin = typeof body?.pin === 'string' || typeof body?.pin === 'number' ? String(body.pin) : '';
    if (!name || name.length > 100 || pin.length > 128) throw new HttpError(401, 'invalid_credentials');
    const now = Math.floor(Date.now() / 1000);
    const ip = request.headers.get('CF-Connecting-IP') || 'local';
    const limitKey = await sha256(`${name.toLocaleLowerCase('pl-PL')}\u0000${ip}`);
    const rate = await env.DB.prepare('SELECT blocked_until FROM login_limits WHERE key_hash = ?').bind(limitKey).first();
    if (Number(rate?.blocked_until || 0) > now) throw new HttpError(429, 'login_temporarily_limited');

    let user;
    let valid = false;
    if (name === 'Gość' && pin === '') {
        user = { name: 'Gość', role: 'guest' };
        valid = true;
    } else {
        user = await env.DB.prepare('SELECT name, role, pin_salt, pin_hash, pin_iterations FROM users WHERE name = ? AND active = 1')
            .bind(name).first();
        if (user && pin) {
            const computed = await hashPin(pin, user.pin_salt, Number(user.pin_iterations));
            valid = constantTimeEqual(computed, user.pin_hash);
        }
    }
    if (!valid) {
        await env.DB.prepare(`INSERT INTO login_limits (key_hash, attempts, window_started_at, blocked_until)
            VALUES (?, 1, ?, 0)
            ON CONFLICT(key_hash) DO UPDATE SET
                attempts = CASE WHEN login_limits.window_started_at + ? <= excluded.window_started_at THEN 1 ELSE login_limits.attempts + 1 END,
                window_started_at = CASE WHEN login_limits.window_started_at + ? <= excluded.window_started_at THEN excluded.window_started_at ELSE login_limits.window_started_at END,
                blocked_until = CASE
                    WHEN (CASE WHEN login_limits.window_started_at + ? <= excluded.window_started_at THEN 1 ELSE login_limits.attempts + 1 END) >= ?
                    THEN excluded.window_started_at + ? ELSE login_limits.blocked_until END`)
            .bind(limitKey, now, LOGIN_WINDOW_SECONDS, LOGIN_WINDOW_SECONDS, LOGIN_WINDOW_SECONDS, LOGIN_MAX_FAILURES, LOGIN_WINDOW_SECONDS).run();
        throw new HttpError(401, 'invalid_credentials');
    }
    await env.DB.prepare('DELETE FROM login_limits WHERE key_hash = ?').bind(limitKey).run();
    const token = randomToken();
    const tokenHash = await sha256(token);
    const remember = body?.remember === true && user.name !== 'Gość';
    const expiresAt = now + (remember ? REMEMBERED_SESSION_TTL_SECONDS : SESSION_TTL_SECONDS);
    await env.DB.batch([
        env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
        env.DB.prepare('INSERT INTO sessions (token_hash, user_name, role, expires_at, created_at) VALUES (?, ?, ?, ?, ?)')
            .bind(tokenHash, user.name, user.role, expiresAt, now)
    ]);
    return { token, user: { name: user.name, role: user.role }, expiresAt: new Date(expiresAt * 1000).toISOString() };
}

async function authorize(request, db) {
    const header = request.headers.get('Authorization') || '';
    const match = header.match(/^Bearer\s+([A-Za-z0-9_-]{32,100})$/i);
    if (!match) throw new HttpError(401, 'unauthorized');
    const tokenHash = await sha256(match[1]);
    const now = Math.floor(Date.now() / 1000);
    const user = await db.prepare('SELECT user_name, role, expires_at FROM sessions WHERE token_hash = ? AND expires_at > ?')
        .bind(tokenHash, now).first();
    if (!user) throw new HttpError(401, 'unauthorized');
    return { name: user.user_name, role: user.role };
}

async function logout(request, env) {
    await requireReady(env.DB);
    await authorize(request, env.DB);
    const match = String(request.headers.get('Authorization') || '').match(/^Bearer\s+([A-Za-z0-9_-]{32,100})$/i);
    const tokenHash = await sha256(match[1]);
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    return { ok: true };
}

async function bootstrap(request, env) {
    await requireReady(env.DB);
    await authorize(request, env.DB);
    const sheetNames = Object.keys(SHEETS);
    const statements = [
        ...sheetNames.map(name => env.DB.prepare('SELECT row_json FROM sheet_headers WHERE sheet_key = ?').bind(name)),
        ...sheetNames.map(name => env.DB.prepare(`SELECT row_json FROM ${SHEETS[name].table} ORDER BY row_id`)),
        env.DB.prepare("SELECT state_value FROM app_state WHERE state_key = 'revision'"),
        env.DB.prepare("SELECT COUNT(*) AS count FROM mirror_outbox WHERE status != 'done'")
    ];
    const results = await env.DB.batch(statements);
    const sheets = {};
    for (let index = 0; index < sheetNames.length; index += 1) {
        const name = sheetNames[index];
        const header = results[index].results[0]?.row_json;
        const rowsResult = results[sheetNames.length + index];
        sheets[name] = [header ? JSON.parse(header) : [], ...rowsResult.results.map(row => JSON.parse(row.row_json))];
    }
    return {
        sheets,
        revision: Number(results[sheetNames.length * 2].results[0]?.state_value || 0),
        mirrorPending: Number(results[sheetNames.length * 2 + 1].results[0]?.count || 0)
    };
}

function requireRow(value, minimumLength, field) {
    if (!Array.isArray(value) || value.length < minimumLength || value.some(cell => cell !== null && !['string', 'number', 'boolean'].includes(typeof cell))) {
        throw new HttpError(422, `invalid_${field}`);
    }
    return [...value];
}

function requireText(value, field, max = 500) {
    const text = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
    if (!text || text.length > max) throw new HttpError(422, `invalid_${field}`);
    return text;
}

function checkHistoryRow(row, actor) {
    const historyRow = requireRow(row, 4, 'history_row');
    historyRow[1] = actor;
    return historyRow;
}

function validatePatternRows(body, actor) {
    const patternRow = requireRow(body.patternRow, 6, 'pattern_row');
    const patternId = requireText(patternRow[0], 'pattern_id', 100);
    patternRow[0] = patternId;
    for (let index = 1; index < 6; index += 1) patternRow[index] = cellText(patternRow[index]);
    if (!patternRow[1] || !patternRow[2] || !patternRow[3]) throw new HttpError(422, 'invalid_pattern_row');
    const sections = (body.sectionRows || []).map(row => requireRow(row, 5, 'section_row'));
    if (sections.length > 10 || sections.some(row => String(row[0]) !== patternId || !Number.isInteger(Number(row[1])) || Number(row[1]) < 1 || Number(row[1]) > 10)) {
        throw new HttpError(422, 'invalid_section_rows');
    }
    for (const row of sections) for (let index = 0; index < 5; index += 1) row[index] = cellText(row[index]);
    const noteRows = (body.noteRows || []).map(row => requireRow(row, 4, 'note_row'));
    if (noteRows.length > 500 || noteRows.some(row => String(row[0]) !== patternId)) throw new HttpError(422, 'invalid_note_rows');
    for (const row of noteRows) {
        for (let index = 0; index < 4; index += 1) row[index] = cellText(row[index]);
        if (body.kind === 'create-pattern') row[1] = actor;
    }
    const historyRows = (body.historyRows || []).map(row => checkHistoryRow(row, actor));
    const colorRows = (body.colorRows || []).map(row => requireRow(row, 4, 'color_row'));
    if (colorRows.length > 500) throw new HttpError(422, 'too_many_color_rows');
    for (const row of colorRows) {
        for (let index = 0; index < 4; index += 1) row[index] = cellText(row[index]);
        row[2] = actor;
    }
    return { patternId, patternRow, sections, noteRows, historyRows, colorRows };
}

function operationRowStatements(db, sheetName, rows) {
    const definition = SHEETS[sheetName];
    return rows.map(row => {
        const columns = ['row_position', ...definition.fields, 'row_json'];
        const values = recordValues(sheetName, row, 0).slice(1);
        return db.prepare(`INSERT INTO ${definition.table} (${columns.join(', ')})
            SELECT COALESCE((SELECT MAX(row_position) FROM ${definition.table}), -1) + 1, ${values.map(() => '?').join(', ')}`)
            .bind(...values);
    });
}

async function findExistingOperation(db, operationId) {
    const row = await db.prepare(`SELECT operations.request_hash, operation_revisions.revision
        FROM operations LEFT JOIN operation_revisions USING (operation_id) WHERE operations.operation_id = ?`)
        .bind(operationId).first();
    return row;
}

async function operationResponse(db, operationId, operationRevision) {
    return { ok: true, id: operationId, revision: operationRevision, mirrorPending: await mirrorPendingCount(db) };
}

async function mutate(request, env, ctx) {
    await requireReady(env.DB);
    const actor = await authorize(request, env.DB);
    if (actor.role === 'guest') throw new HttpError(403, 'read_only_guest');
    const body = await readJsonBody(request, MAX_OPERATION_BYTES);
    const operationId = typeof body?.id === 'string' ? body.id : '';
    const kind = typeof body?.kind === 'string' ? body.kind : '';
    if (!UUID_RE.test(operationId)) throw new HttpError(422, 'invalid_operation_id');
    const requestHash = await sha256(stableStringify({ actor: actor.name, body }));
    const existing = await findExistingOperation(env.DB, operationId);
    if (existing) {
        if (!constantTimeEqual(existing.request_hash, requestHash)) throw new HttpError(409, 'operation_id_conflict');
        return operationResponse(env.DB, operationId, Number(existing.revision || 0));
    }

    const rowsBySheet = {};
    let newIssuedId = null;
    if (kind === 'create-client') {
        const clientId = requireText(body.client?.id, 'client_id', 100);
        const numer = requireText(body.client?.numer, 'client_number', 100);
        const name = requireText(body.client?.nazwa, 'client_name');
        const found = await env.DB.prepare('SELECT row_id FROM clients WHERE legacy_id = ? LIMIT 1').bind(clientId).first();
        if (found) throw new HttpError(409, 'client_id_exists');
        newIssuedId = { sheet: 'Klienci', id: clientId };
        rowsBySheet.Klienci = [[clientId, numer, name]];
        rowsBySheet.Historia = [checkHistoryRow(body.historyRow, actor.name)];
    } else if (['create-pattern', 'edit-pattern', 'copy-pattern'].includes(kind)) {
        const parsed = validatePatternRows(body, actor.name);
        const clientFound = await env.DB.prepare('SELECT row_id FROM clients WHERE legacy_id = ? LIMIT 1').bind(parsed.patternRow[3]).first();
        if (!clientFound) throw new HttpError(422, 'unknown_client');
        const found = await env.DB.prepare('SELECT row_id FROM patterns WHERE legacy_id = ? LIMIT 1').bind(parsed.patternId).first();
        if (found) throw new HttpError(409, 'pattern_id_exists');
        newIssuedId = { sheet: 'Wzory', id: parsed.patternId };
        rowsBySheet.Wzory = [parsed.patternRow];
        if (parsed.sections.length) rowsBySheet.Sekcje = parsed.sections;
        if (parsed.noteRows.length) rowsBySheet.Uwagi = parsed.noteRows;
        if (parsed.historyRows.length) rowsBySheet.Historia = parsed.historyRows;
        if (parsed.colorRows.length) rowsBySheet.kolor = parsed.colorRows;
    } else if (kind === 'add-note') {
        const noteRow = requireRow(body.noteRow, 4, 'note_row');
        noteRow[0] = requireText(noteRow[0], 'pattern_id', 100);
        const pattern = await env.DB.prepare('SELECT row_id FROM patterns WHERE legacy_id = ? LIMIT 1').bind(noteRow[0]).first();
        if (!pattern) throw new HttpError(422, 'unknown_pattern');
        for (let index = 0; index < 4; index += 1) noteRow[index] = cellText(noteRow[index]);
        noteRow[1] = actor.name;
        rowsBySheet.Uwagi = [noteRow];
        rowsBySheet.Historia = [checkHistoryRow(body.historyRow, actor.name)];
    } else if (kind === 'set-colors') {
        if (actor.role !== 'admin') throw new HttpError(403, 'admin_required');
        const colorRows = (body.colorRows || []).map(row => requireRow(row, 4, 'color_row'));
        if (!colorRows.length || colorRows.length > 500) throw new HttpError(422, 'invalid_color_rows');
        for (const row of colorRows) {
            for (let index = 0; index < 4; index += 1) row[index] = cellText(row[index]);
            if (!row[0] || !/^#[0-9a-f]{6}$/i.test(row[1])) throw new HttpError(422, 'invalid_color_row');
            row[2] = actor.name;
        }
        rowsBySheet.kolor = colorRows;
        rowsBySheet.Historia = [checkHistoryRow(body.historyRow, actor.name)];
    } else {
        throw new HttpError(422, 'unsupported_operation');
    }

    const rowCount = Object.values(rowsBySheet).reduce((sum, rows) => sum + rows.length, 0);
    if (rowCount > MAX_MUTATION_ROWS) throw new HttpError(413, 'too_many_rows');
    const now = Math.floor(Date.now() / 1000);
    const insertStatements = [];
    insertStatements.push(env.DB.prepare('INSERT INTO operations (operation_id, request_hash, actor, kind, created_at) VALUES (?, ?, ?, ?, ?)')
        .bind(operationId, requestHash, actor.name, kind, now));
    insertStatements.push(env.DB.prepare(`INSERT INTO operation_revisions (operation_id, revision)
        SELECT ?, CAST(state_value AS INTEGER) + 1 FROM app_state WHERE state_key = 'revision'`).bind(operationId));
    if (newIssuedId) {
        insertStatements.push(env.DB.prepare('INSERT INTO issued_ids (sheet_key, legacy_id, operation_id) VALUES (?, ?, ?)')
            .bind(newIssuedId.sheet, newIssuedId.id, operationId));
    }
    for (const [sheetName, rows] of Object.entries(rowsBySheet)) {
        insertStatements.push(...operationRowStatements(env.DB, sheetName, rows));
    }
    const sourceRows = Object.fromEntries(Object.entries(rowsBySheet).map(([name, rows]) => [name, rows]));
    insertStatements.push(env.DB.prepare(`INSERT INTO mirror_outbox (operation_id, payload_json, status, attempts, next_attempt_at, lease_until, created_at, updated_at)
        VALUES (?, ?, 'pending', 0, 0, 0, ?, ?)`)
        .bind(operationId, JSON.stringify(sourceRows), now, now));
    insertStatements.push(env.DB.prepare("UPDATE app_state SET state_value = CAST(state_value AS INTEGER) + 1 WHERE state_key = 'revision'"));
    if (insertStatements.length > 1000) throw new HttpError(413, 'too_many_rows');
    try {
        await env.DB.batch(insertStatements);
    } catch (error) {
        const replay = await findExistingOperation(env.DB, operationId);
        if (replay) {
            if (!constantTimeEqual(replay.request_hash, requestHash)) throw new HttpError(409, 'operation_id_conflict');
            return operationResponse(env.DB, operationId, Number(replay.revision || 0));
        }
        if (newIssuedId) throw new HttpError(409, newIssuedId.sheet === 'Klienci' ? 'client_id_exists' : 'pattern_id_exists');
        console.error('Wzory operation failed', error?.name || 'Error', error?.message || '');
        throw new HttpError(500, 'operation_failed');
    }
    const operationRevision = Number(await env.DB.prepare('SELECT revision FROM operation_revisions WHERE operation_id = ?').bind(operationId).first('revision'));
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(processOutbox(env));
    return operationResponse(env.DB, operationId, operationRevision);
}

function canonicalDate(value) {
    const text = cellText(value);
    const polish = text.match(/^\s*(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s*,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?\s*$/);
    if (polish) {
        const [, day, month, year, hour = '0', minute = '0', second = '0'] = polish;
        return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')} ${hour.padStart(2, '0')}:${minute}:${second}`;
    }
    if (!/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(text)) return text;
    const parsed = new Date(text);
    if (!Number.isFinite(parsed.getTime())) return text;
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
    }).formatToParts(parsed);
    const fields = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return `${fields.year}-${fields.month}-${fields.day} ${fields.hour}:${fields.minute}:${fields.second}`;
}

function mirrorRowKey(sheetName, row) {
    const dateColumns = COLOR_DATE_COLUMNS[sheetName] || new Set();
    const cells = row.map((value, index) => {
        if (value === null || value === undefined || value === '') return '';
        if (dateColumns.has(index)) return canonicalDate(value);
        if (typeof value === 'number' && Number.isFinite(value)) return String(value);
        return String(value);
    });
    while (cells.length && cells.at(-1) === '') cells.pop();
    return JSON.stringify(cells);
}

async function mirrorSheetSourceName(db, sheetName) {
    if (sheetName !== 'kolor') return sheetName;
    return (await db.prepare("SELECT state_value FROM app_state WHERE state_key = 'color_source_name'").first('state_value')) || 'kolor';
}

function makeSheetsUrl(base, params) {
    const url = new URL(base);
    for (const [key, value] of params) url.searchParams.set(key, value);
    return url;
}

async function readLegacySheet(base, sourceName, fetcher = fetch) {
    const url = makeSheetsUrl(base, [['action', 'read'], ['sheet', sourceName], ['t', String(Date.now())]]);
    const response = await fetcher(url, { method: 'GET', signal: AbortSignal.timeout(20_000) });
    const text = await readLimitedText(response, MAX_SHEETS_RESPONSE_BYTES);
    if (!response.ok) throw new Error('sheets_read_failed');
    let data;
    try { data = JSON.parse(text); } catch { throw new Error('sheets_read_invalid_json'); }
    if (!Array.isArray(data)) throw new Error('sheets_read_invalid_data');
    return data;
}

function appendChunks(base, sourceName, rows, maxLength = 5500) {
    const chunks = [];
    let current = [];
    const makeUrl = candidate => {
        if (candidate.length === 1) {
            const params = [['action', 'append'], ['sheet', sourceName]];
            candidate[0].forEach((value, index) => params.push([`col${index}`, cellText(value)]));
            return makeSheetsUrl(base, params);
        }
        return makeSheetsUrl(base, [['action', 'batchAppend'], ['sheet', sourceName], ['rows', JSON.stringify(candidate)]]);
    };
    for (const row of rows) {
        const candidate = [...current, row];
        if (makeUrl(candidate).toString().length > maxLength && current.length) {
            chunks.push(current);
            current = [row];
            if (makeUrl(current).toString().length > maxLength) throw new Error('sheets_row_too_large');
        } else {
            current = candidate;
            if (makeUrl(current).toString().length > maxLength) throw new Error('sheets_row_too_large');
        }
    }
    if (current.length) chunks.push(current);
    return chunks;
}

async function appendLegacyRows(base, sourceName, rows, beforeChunk, fetcher = fetch) {
    for (const chunk of appendChunks(base, sourceName, rows)) {
        if (beforeChunk) await beforeChunk();
        const params = chunk.length === 1
            ? [['action', 'append'], ['sheet', sourceName], ...chunk[0].map((value, index) => [`col${index}`, cellText(value)])]
            : [['action', 'batchAppend'], ['sheet', sourceName], ['rows', JSON.stringify(chunk)]];
        const response = await fetcher(makeSheetsUrl(base, params), { method: 'GET', signal: AbortSignal.timeout(20_000) });
        const text = await readLimitedText(response, 1024 * 1024);
        if (!response.ok) throw new Error('sheets_append_failed');
        let result;
        try { result = JSON.parse(text); } catch { throw new Error('sheets_append_invalid_json'); }
        if (result?.error) throw new Error('sheets_append_rejected');
    }
}

async function rowsForSheet(db, sheetName) {
    const table = SHEETS[sheetName].table;
    const result = await db.prepare(`SELECT row_json FROM ${table}`).all();
    return result.results.map(row => JSON.parse(row.row_json));
}

function countRows(rows, sheetName) {
    const counts = new Map();
    for (const row of rows) {
        const key = mirrorRowKey(sheetName, row);
        counts.set(key, (counts.get(key) || 0) + 1);
    }
    return counts;
}

function missingQueuedRows(queuedRows, targetRows, expectedRows, sheetName) {
    const queuedCounts = countRows(queuedRows, sheetName);
    const targetCounts = countRows(targetRows.slice(1), sheetName);
    const expectedCounts = countRows(expectedRows, sheetName);
    const remaining = new Map();
    for (const [key, queuedCount] of queuedCounts) {
        const deficit = Math.max(0, (expectedCounts.get(key) || 0) - (targetCounts.get(key) || 0));
        remaining.set(key, Math.min(queuedCount, deficit));
    }
    const missing = [];
    for (const row of queuedRows) {
        const key = mirrorRowKey(sheetName, row);
        const count = remaining.get(key) || 0;
        if (count > 0) {
            missing.push(row);
            remaining.set(key, count - 1);
        }
    }
    return missing;
}

async function claimOutbox(db, leaseToken) {
    const now = Math.floor(Date.now() / 1000);
    return db.prepare(`UPDATE mirror_outbox
        SET status = 'processing', lease_token = ?, lease_until = ?, attempts = attempts + 1, updated_at = ?
        WHERE operation_id = (
            SELECT mirror_outbox.operation_id FROM mirror_outbox
            LEFT JOIN operation_revisions USING (operation_id)
            WHERE ((mirror_outbox.status IN ('pending', 'retry') AND mirror_outbox.next_attempt_at <= ?)
                OR (mirror_outbox.status = 'processing' AND mirror_outbox.lease_until <= ?))
            ORDER BY operation_revisions.revision, mirror_outbox.created_at LIMIT 1
        )
        RETURNING operation_id, payload_json, attempts`).bind(leaseToken, now + 90, now, now, now).first();
}

async function renewMirrorLeases(db, globalLease, itemId, itemLease) {
    const now = Math.floor(Date.now() / 1000);
    const until = now + 90;
    const global = await db.prepare(`UPDATE worker_leases SET lease_until = ?
        WHERE lease_name = 'mirror' AND lease_token = ? AND lease_until > ?`).bind(until, globalLease, now).run();
    if (Number(global.meta?.changes || 0) !== 1) throw new Error('mirror_lease_lost');
    const item = await db.prepare(`UPDATE mirror_outbox SET lease_until = ?, updated_at = ?
        WHERE operation_id = ? AND status = 'processing' AND lease_token = ? AND lease_until > ?`)
        .bind(until, now, itemId, itemLease, now).run();
    if (Number(item.meta?.changes || 0) !== 1) throw new Error('outbox_lease_lost');
}

async function mirrorOne(env, item, globalLease, leaseToken) {
    const payload = JSON.parse(item.payload_json);
    for (const [sheetName, queuedRows] of Object.entries(payload)) {
        if (!Array.isArray(queuedRows) || queuedRows.length === 0) continue;
        const sourceName = await mirrorSheetSourceName(env.DB, sheetName);
        await renewMirrorLeases(env.DB, globalLease, item.operation_id, leaseToken);
        const [targetRows, expectedRows] = await Promise.all([
            readLegacySheet(env.SHEETS_URL, sourceName, env.SHEETS_FETCH || fetch),
            rowsForSheet(env.DB, sheetName)
        ]);
        const missing = missingQueuedRows(queuedRows, targetRows, expectedRows, sheetName);
        if (missing.length) await appendLegacyRows(env.SHEETS_URL, sourceName, missing, async () => {
            await renewMirrorLeases(env.DB, globalLease, item.operation_id, leaseToken);
        }, env.SHEETS_FETCH || fetch);
    }
    await env.DB.prepare(`UPDATE mirror_outbox SET status = 'done', lease_token = NULL, lease_until = 0,
        next_attempt_at = 0, last_error = NULL, updated_at = ? WHERE operation_id = ? AND lease_token = ?`)
        .bind(Math.floor(Date.now() / 1000), item.operation_id, leaseToken).run();
}

async function retryMirrorItem(db, item, leaseToken) {
    const now = Math.floor(Date.now() / 1000);
    const delay = Math.min(3600, 120 * (2 ** Math.min(Number(item.attempts || 1) - 1, 5)));
    await db.prepare(`UPDATE mirror_outbox SET status = 'retry', lease_token = NULL, lease_until = 0,
        next_attempt_at = ?, last_error = 'Mirror attempt failed', updated_at = ?
        WHERE operation_id = ? AND lease_token = ?`)
        .bind(now + delay, now, item.operation_id, leaseToken).run();
}

export async function processOutbox(env, options = {}) {
    if (!env?.DB || !env.SHEETS_URL) return;
    const globalLease = await acquireLease(env.DB, 'mirror', 90);
    if (!globalLease) return;
    try {
        const maxItems = Math.max(1, Math.min(10, Number(options.maxItems || 3)));
        for (let index = 0; index < maxItems; index += 1) {
            const jobLease = randomHex(16);
            const item = await claimOutbox(env.DB, jobLease);
            if (!item) break;
            try {
                await mirrorOne(env, item, globalLease, jobLease);
            } catch (error) {
                console.warn('Wzory sheet mirror deferred', error?.name || 'Error', error?.message || '');
                await retryMirrorItem(env.DB, item, jobLease);
                break;
            }
        }
    } finally {
        await releaseLease(env.DB, 'mirror', globalLease);
    }
}

async function health(env) {
    const initialized = (await currentImportStatus(env.DB)) === 'ready';
    const currentRevision = await revision(env.DB);
    const mirrorPending = await mirrorPendingCount(env.DB);
    const counts = {};
    if (initialized) {
        for (const [sheetName, definition] of Object.entries(SHEETS)) {
            const row = await env.DB.prepare(`SELECT COUNT(*) AS count FROM ${definition.table}`).first();
            counts[sheetName] = Number(row?.count || 0);
        }
        const userCount = await env.DB.prepare('SELECT COUNT(*) AS count FROM users WHERE active = 1').first();
        counts.users = Number(userCount?.count || 0);
    }
    return { ok: true, initialized, revision: currentRevision, mirrorPending, counts };
}

async function handle(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') {
        const headers = new Headers();
        addCorsHeaders(headers, request, env);
        return new Response(null, { status: 204, headers });
    }
    if (url.pathname === '/api/health' && request.method === 'GET') return jsonResponse(request, env, await health(env));
    if (url.pathname === '/api/mirror/check' && request.method === 'GET') {
        await requireReady(env.DB);
        const actor = await authorize(request, env.DB);
        if (actor.role !== 'admin') throw new HttpError(403, 'admin_required');
        if (!env.SHEETS_URL) throw new HttpError(503, 'mirror_not_configured');
        const rows = await readLegacySheet(env.SHEETS_URL, 'Historia');
        return jsonResponse(request, env, { ok: true, source: 'Google Sheets', historyRows: Math.max(0, rows.length - 1) });
    }
    if (url.pathname === '/api/users' && request.method === 'GET') return jsonResponse(request, env, await listUsers(env));
    if ((url.pathname === '/api/login' || url.pathname === '/api/auth/login') && request.method === 'POST') {
        return jsonResponse(request, env, await login(request, env));
    }
    if (url.pathname === '/api/logout' && request.method === 'POST') {
        return jsonResponse(request, env, await logout(request, env));
    }
    if (url.pathname === '/api/bootstrap' && request.method === 'GET') return jsonResponse(request, env, await bootstrap(request, env));
    if (url.pathname === '/api/operations' && request.method === 'POST') return jsonResponse(request, env, await mutate(request, env, ctx));
    if (url.pathname === '/api/import' && request.method === 'POST') return jsonResponse(request, env, await importSheets(request, env));
    throw new HttpError(404, 'not_found');
}

export default {
    async fetch(request, env, ctx) {
        try {
            return await handle(request, env, ctx);
        } catch (error) {
            if (error instanceof HttpError) return jsonResponse(request, env, { error: error.code }, error.status);
            console.error('Wzory request failed', error?.stack || error?.message || 'Error');
            return jsonResponse(request, env, { error: 'internal_error' }, 500);
        }
    },
    async scheduled(_controller, env, ctx) {
        ctx.waitUntil(processOutbox(env));
    }
};
