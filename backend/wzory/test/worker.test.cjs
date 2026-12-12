const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const test = require('node:test');

const schema = fs.readFileSync(path.join(__dirname, '..', 'schema.sql'), 'utf8');

class LocalStatement {
    constructor(database, sql) {
        this.database = database;
        this.sql = sql;
        this.values = [];
    }

    bind(...values) {
        this.values = values;
        return this;
    }

    first(column) {
        const row = this.database.sqlite.prepare(this.sql).get(...this.values) || null;
        return column && row ? row[column] : row;
    }

    all() {
        const results = this.database.sqlite.prepare(this.sql).all(...this.values);
        return { success: true, results, meta: { changes: results.length } };
    }

    run() {
        const result = this.database.sqlite.prepare(this.sql).run(...this.values);
        return { success: true, meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
    }
}

class LocalD1 {
    constructor() {
        this.sqlite = new DatabaseSync(':memory:');
        this.sqlite.exec(schema);
        this.batchTail = Promise.resolve();
    }

    prepare(sql) {
        return new LocalStatement(this, sql);
    }

    async batch(statements) {
        const previousBatch = this.batchTail;
        let releaseBatch;
        this.batchTail = new Promise(resolve => { releaseBatch = resolve; });
        await previousBatch;
        this.sqlite.exec('BEGIN');
        try {
            const results = statements.map(statement => /^\s*SELECT/i.test(statement.sql) ? statement.all() : statement.run());
            this.sqlite.exec('COMMIT');
            return results;
        } catch (error) {
            this.sqlite.exec('ROLLBACK');
            throw error;
        } finally {
            releaseBatch();
        }
    }
}

async function loadWorker() {
    return import('../worker.mjs');
}

function makeEnv() {
    return {
        DB: new LocalD1(),
        IMPORT_KEY: 'test-import-key',
        CORS_ORIGINS: 'http://localhost:8000'
    };
}

const sourceSheets = {
    'Użytkownicy': [
        ['Nazwa', 'PIN'],
        ['Kamil', '1942'],
        ['Anna', '2468'],
        ['Marek', '1357'],
        ['Ola', '8642']
    ],
    Klienci: [
        ['id', 'numer', 'nazwa'],
        ['CL001', '26', 'Klient A'],
        ['CL001', '27', 'Duplikat zachowany']
    ],
    Wzory: [
        ['id', 'numer', 'nazwa', 'klient_id', 'zdjecie_url', 'parent_id'],
        ['100', '1', 'Wzór A', 'CL001', '', ''],
        ['100', '2', 'Duplikat wzoru', 'NIEISTNIEJĄCY', '', '100']
    ],
    Sekcje: [['wzor_id', 'nr_sekcji', 'kolor', 'anilox', 'kolor_hex_override'], ['100', 1, 'Cyan', '280/5.5', '']],
    Uwagi: [['wzor_id', 'autor', 'data', 'tresc'], ['100', 'Anna', '01.01.2026', 'Uwaga testowa']],
    Historia: [['data', 'kto', 'akcja', 'szczegoly'], ['01.01.2026', 'Anna', 'Test', 'Import']],
    Aniloxy: [['anilox'], ['280/5.5']],
    kolor: [['nazwa', 'hex', 'autor', 'data'], ['Cyan', '#00ffff', 'Kamil', '01.01.2026']]
};

async function json(response) {
    return { status: response.status, body: await response.json() };
}

async function importSheets(worker, env, sheets = sourceSheets) {
    return worker.fetch(new Request('https://api.example.test/api/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Import-Key': env.IMPORT_KEY },
        body: JSON.stringify({ sheets })
    }), env, { waitUntil() {} });
}

async function login(worker, env, name, pin, remember = false) {
    return worker.fetch(new Request('https://api.example.test/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, pin, remember })
    }), env, { waitUntil() {} });
}

function makeMockSheets(env, initialSheets, options = {}) {
    const remote = structuredClone(initialSheets);
    let appendCount = 0;
    const actions = [];
    const appendSheets = [];
    const assertLeases = () => {
        const now = Math.floor(Date.now() / 1000);
        const global = env.DB.sqlite.prepare("SELECT lease_until FROM worker_leases WHERE lease_name = 'mirror'").get();
        const job = env.DB.sqlite.prepare("SELECT lease_until FROM mirror_outbox WHERE status = 'processing'").get();
        assert.ok(global.lease_until > now + 80, 'global mirror lease is renewed before an upstream call');
        assert.ok(job.lease_until > now + 80, 'outbox lease is renewed before an upstream call');
    };
    const toRemoteCell = (value, sheet, index) => {
        const text = value === null || value === undefined ? '' : String(value);
        const dateIndex = sheet === 'Uwagi' ? 2 : sheet === 'Historia' ? 0 : sheet === 'kolor' ? 3 : -1;
        if (index === dateIndex) {
            const match = text.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4}),?\s+(\d{1,2}):(\d{2}):(\d{2})$/);
            if (match) {
                const [, day, month, year, hour, minute, second] = match;
                const utcHour = Number(hour) - 1; // Test date is in Warsaw winter time.
                return new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), utcHour, Number(minute), Number(second))).toISOString();
            }
        }
        if (/^\d+$/.test(text)) return Number(text);
        return value ?? '';
    };
    const fetcher = async input => {
        assertLeases();
        const url = new URL(input);
        const sheet = url.searchParams.get('sheet');
        const action = url.searchParams.get('action');
        actions.push([action, sheet]);
        if (action === 'read') return Response.json(remote[sheet] || []);
        let rows;
        if (action === 'append') {
            rows = [[]];
            for (const [key, value] of url.searchParams.entries()) {
                const match = key.match(/^col(\d+)$/);
                if (match) rows[0][Number(match[1])] = value;
            }
        } else {
            rows = JSON.parse(url.searchParams.get('rows') || '[]');
        }
        appendCount += 1;
        appendSheets.push(sheet);
        if (options.failBeforeAppendAt === appendCount) return new Response('temporary error', { status: 503 });
        if (!remote[sheet]) remote[sheet] = [[]];
        for (const row of rows) remote[sheet].push(row.map((cell, index) => toRemoteCell(cell, sheet, index)));
        if (options.failAfterAppendAt === appendCount) return new Response('ambiguous timeout', { status: 504 });
        return Response.json({ ok: true });
    };
    return {
        remote,
        appendCount: () => appendCount,
        actions,
        appendSheets,
        fetcher
    };
}

async function retryPending(env) {
    await env.DB.prepare("UPDATE mirror_outbox SET next_attempt_at = 0 WHERE status = 'retry'").run();
}

test('import preserves duplicate source rows and exposes no PINs', async () => {
    const worker = await loadWorker();
    const env = makeEnv();
    const imported = await json(await importSheets(worker.default, env));

    assert.equal(imported.status, 200);
    assert.equal(imported.body.ok, true);
    assert.equal(imported.body.imported.Klienci, 2);
    assert.equal(imported.body.imported.Wzory, 2);

    const users = await json(await worker.default.fetch(new Request('https://api.example.test/api/users'), env));
    assert.deepEqual(users.body.users, [
        { name: 'Kamil', role: 'admin' },
        { name: 'Anna', role: 'operator' },
        { name: 'Marek', role: 'operator' },
        { name: 'Ola', role: 'operator' },
        { name: 'Gość', role: 'guest' }
    ]);
    assert.equal(JSON.stringify(users.body).includes('1942'), false);

    const guest = await json(await login(worker.default, env, 'Gość'));
    assert.equal(guest.status, 200);
    assert.equal(guest.body.user.role, 'guest');

    const bootstrap = await json(await worker.default.fetch(new Request('https://api.example.test/api/bootstrap', {
        headers: { Authorization: `Bearer ${guest.body.token}` }
    }), env));
    assert.equal(bootstrap.status, 200);
    assert.deepEqual(bootstrap.body.sheets.Klienci, sourceSheets.Klienci);
    assert.deepEqual(bootstrap.body.sheets.Wzory, sourceSheets.Wzory);
    assert.deepEqual(bootstrap.body.sheets.kolor, sourceSheets.kolor);
});

test('mutation is atomic, role checked, and idempotent by UUID', async () => {
    const worker = await loadWorker();
    const env = makeEnv();
    await importSheets(worker.default, env);
    const operator = await json(await login(worker.default, env, 'Anna', '2468'));
    const guest = await json(await login(worker.default, env, 'Gość'));
    const id = '13725e1e-bfc8-46df-99ad-4b19a19991fd';
    const operation = { id, kind: 'add-note', noteRow: ['100', 'not-an-actor', '02.01.2026', 'Nowa uwaga'], historyRow: ['02.01.2026', 'not-an-actor', 'Dodano uwagę', 'Wzór: Wzór A'] };
    const send = () => worker.default.fetch(new Request('https://api.example.test/api/operations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${operator.body.token}` },
        body: JSON.stringify(operation)
    }), env, { waitUntil() {} });

    const first = await json(await send());
    const replay = await json(await send());
    assert.equal(first.status, 200);
    assert.deepEqual(replay.body, first.body);

    const bootstrap = await json(await worker.default.fetch(new Request('https://api.example.test/api/bootstrap', {
        headers: { Authorization: `Bearer ${operator.body.token}` }
    }), env));
    assert.equal(bootstrap.body.sheets.Uwagi.filter(row => row[3] === 'Nowa uwaga').length, 1);
    assert.equal(bootstrap.body.sheets.Uwagi.at(-1)[1], 'Anna');
    assert.equal(bootstrap.body.sheets.Historia.at(-1)[1], 'Anna');
    assert.equal(first.body.mirrorPending, 1);

    const changed = await json(await worker.default.fetch(new Request('https://api.example.test/api/operations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${operator.body.token}` },
        body: JSON.stringify({ ...operation, noteRow: ['100', 'Anna', '02.01.2026', 'Different content'] })
    }), env, { waitUntil() {} }));
    assert.equal(changed.status, 409);

    const forbidden = await json(await worker.default.fetch(new Request('https://api.example.test/api/operations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${guest.body.token}` },
        body: JSON.stringify(operation)
    }), env, { waitUntil() {} }));
    assert.equal(forbidden.status, 403);
});

test('import is one time and bad PIN does not create a session', async () => {
    const worker = await loadWorker();
    const env = makeEnv();
    await importSheets(worker.default, env);

    const repeatImport = await json(await importSheets(worker.default, env));
    assert.equal(repeatImport.status, 409);

    const invalidLogin = await json(await login(worker.default, env, 'Anna', 'wrong'));
    assert.equal(invalidLogin.status, 401);
    assert.equal('token' in invalidLogin.body, false);
});

test('remembered login lasts 30 days and logout revokes its bearer token', async () => {
    const worker = await loadWorker();
    const env = makeEnv();
    await importSheets(worker.default, env);

    const before = Math.floor(Date.now() / 1000);
    const normal = await json(await login(worker.default, env, 'Anna', '2468'));
    const remembered = await json(await login(worker.default, env, 'Marek', '1357', true));
    assert.equal(normal.status, 200);
    assert.equal(remembered.status, 200);
    assert.ok(Date.parse(normal.body.expiresAt) / 1000 - before >= 12 * 60 * 60 - 1);
    assert.ok(Date.parse(normal.body.expiresAt) / 1000 - before <= 12 * 60 * 60);
    assert.ok(Date.parse(remembered.body.expiresAt) / 1000 - before >= 30 * 24 * 60 * 60 - 1);
    assert.ok(Date.parse(remembered.body.expiresAt) / 1000 - before <= 30 * 24 * 60 * 60);

    const logout = await json(await worker.default.fetch(new Request('https://api.example.test/api/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${remembered.body.token}` }
    }), env));
    assert.equal(logout.status, 200);
    assert.deepEqual(logout.body, { ok: true });

    const rememberedBootstrap = await json(await worker.default.fetch(new Request('https://api.example.test/api/bootstrap', {
        headers: { Authorization: `Bearer ${remembered.body.token}` }
    }), env));
    assert.equal(rememberedBootstrap.status, 401);
    const normalBootstrap = await json(await worker.default.fetch(new Request('https://api.example.test/api/bootstrap', {
        headers: { Authorization: `Bearer ${normal.body.token}` }
    }), env));
    assert.equal(normalBootstrap.status, 200);

    const sessions = env.DB.sqlite.prepare('SELECT token_hash FROM sessions').all();
    assert.equal(sessions.length, 1);
    assert.notEqual(sessions[0].token_hash, normal.body.token);
});

test('guest sessions remain short lived even when remember is requested', async () => {
    const worker = await loadWorker();
    const env = makeEnv();
    await importSheets(worker.default, env);

    const before = Math.floor(Date.now() / 1000);
    const guest = await json(await login(worker.default, env, 'Gość', '', true));
    assert.equal(guest.status, 200);
    assert.ok(Date.parse(guest.body.expiresAt) / 1000 - before <= 12 * 60 * 60);
});

test('create, edit, and copy patterns preserve original note authors and attribute history', async () => {
    const worker = await loadWorker();
    const env = makeEnv();
    await importSheets(worker.default, env);
    const operator = await json(await login(worker.default, env, 'Anna', '2468'));
    const send = async payload => json(await worker.default.fetch(new Request('https://api.example.test/api/operations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${operator.body.token}` },
        body: JSON.stringify(payload)
    }), env, { waitUntil() {} }));

    await send({
        id: '53725e1e-bfc8-46df-99ad-4b19a19991fd', kind: 'create-pattern',
        patternRow: ['101', '1', 'Utworzony', 'CL001', '', ''],
        sectionRows: [['101', 1, 'Cyan', '280/5.5', '']],
        noteRows: [['101', 'spoofed', '02.01.2026', 'Nowa uwaga']],
        historyRows: [['02.01.2026', 'spoofed', 'Dodano wzór', 'Utworzony']]
    });
    await send({
        id: '63725e1e-bfc8-46df-99ad-4b19a19991fd', kind: 'edit-pattern',
        patternRow: ['102', '1', 'Utworzony', 'CL001', '', '101'],
        sectionRows: [['102', 1, 'Cyan', '280/5.5', '']],
        noteRows: [['102', 'Marek', '2026-01-03T11:00:00.000Z', 'Skopiowana uwaga']],
        historyRows: [['03.01.2026', 'spoofed', 'Edytowano wzór', 'Utworzony']]
    });
    await send({
        id: '73725e1e-bfc8-46df-99ad-4b19a19991fd', kind: 'copy-pattern',
        patternRow: ['103', '1', 'Kopia', 'CL001', '', '102'],
        sectionRows: [['103', 1, 'Cyan', '280/5.5', '']],
        noteRows: [['103', 'Marek', '2026-01-03T11:00:00.000Z', 'Skopiowana uwaga']],
        historyRows: [['03.01.2026', 'spoofed', 'Skopiowano wzór', 'Kopia']]
    });

    const bootstrap = await json(await worker.default.fetch(new Request('https://api.example.test/api/bootstrap', {
        headers: { Authorization: `Bearer ${operator.body.token}` }
    }), env));
    const createdNote = bootstrap.body.sheets.Uwagi.find(row => row[0] === '101');
    const editedNote = bootstrap.body.sheets.Uwagi.find(row => row[0] === '102');
    const copiedNote = bootstrap.body.sheets.Uwagi.find(row => row[0] === '103');
    assert.equal(createdNote[1], 'Anna');
    assert.equal(editedNote[1], 'Marek');
    assert.equal(copiedNote[1], 'Marek');
    assert.deepEqual(bootstrap.body.sheets.Historia.slice(-3).map(row => row[1]), ['Anna', 'Anna', 'Anna']);
    assert.equal(bootstrap.body.revision, 3);
});

test('concurrent color operations keep an unambiguous append order', async () => {
    const worker = await loadWorker();
    const env = makeEnv();
    await importSheets(worker.default, env);
    const admin = await json(await login(worker.default, env, 'Kamil', '1942'));
    const send = (id, hex, details) => worker.default.fetch(new Request('https://api.example.test/api/operations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.body.token}` },
        body: JSON.stringify({
            id, kind: 'set-colors', colorRows: [['Race', hex, 'ignored', '02.01.2026, 12:00:00']],
            historyRow: ['02.01.2026, 12:00:00', 'ignored', 'Zmieniono bazę kolorów', details]
        })
    }), env, { waitUntil() {} });

    const responses = await Promise.all([
        send('a3725e1e-bfc8-46df-99ad-4b19a19991fd', '#ff0000', 'red'),
        send('b3725e1e-bfc8-46df-99ad-4b19a19991fd', '#00ff00', 'green')
    ]);
    assert.deepEqual(responses.map(response => response.status).sort(), [200, 200]);

    const ordered = await env.DB.prepare("SELECT row_position, row_id, row_json FROM colors WHERE nazwa = 'Race' ORDER BY row_position, row_id").all();
    assert.equal(ordered.results.length, 2);
    assert.ok(ordered.results[0].row_position < ordered.results[1].row_position);
    const bootstrap = await json(await worker.default.fetch(new Request('https://api.example.test/api/bootstrap', {
        headers: { Authorization: `Bearer ${admin.body.token}` }
    }), env));
    assert.deepEqual(bootstrap.body.sheets.kolor.filter(row => row[0] === 'Race'), ordered.results.map(row => JSON.parse(row.row_json)));
});

test('ambiguous mirror timeout retries without duplicating number or date-coerced rows', async () => {
    const worker = await loadWorker();
    const env = makeEnv();
    await importSheets(worker.default, env);
    const operator = await json(await login(worker.default, env, 'Anna', '2468'));
    const mock = makeMockSheets(env, sourceSheets, { failAfterAppendAt: 1 });
    env.SHEETS_FETCH = mock.fetcher;
    const mutation = await json(await worker.default.fetch(new Request('https://api.example.test/api/operations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${operator.body.token}` },
        body: JSON.stringify({
            id: '83725e1e-bfc8-46df-99ad-4b19a19991fd', kind: 'add-note',
            noteRow: ['100', 'ignored', '02.01.2026, 12:00:00', 'Mirror note'],
            historyRow: ['02.01.2026, 12:00:00', 'ignored', 'Dodano uwagę', 'Wzór: Wzór A']
        })
    }), env, { waitUntil() {} }));
    assert.equal(mutation.status, 200);
    env.SHEETS_URL = 'https://script.google.test/macros/s/test/exec';

    await worker.processOutbox(env);
    assert.equal(mock.appendCount(), 1);
    await retryPending(env);
    await worker.processOutbox(env);

    assert.equal(mock.appendSheets.filter(sheet => sheet === 'Uwagi').length, 1, 'the read-after-timeout check sees the prior note append');
    assert.equal(mock.appendSheets.filter(sheet => sheet === 'Historia').length, 1, 'the history row is appended on retry');
    assert.equal(mock.remote.Uwagi.filter(row => row[3] === 'Mirror note').length, 1);
    assert.equal(mock.remote.Historia.filter(row => row[2] === 'Dodano uwagę').length, 1);
    assert.equal(await env.DB.prepare("SELECT status FROM mirror_outbox WHERE operation_id = ?").bind('83725e1e-bfc8-46df-99ad-4b19a19991fd').first('status'), 'done');
});

test('partial large mirror resumes only missing chunks', async () => {
    const worker = await loadWorker();
    const env = makeEnv();
    await importSheets(worker.default, env);
    const admin = await json(await login(worker.default, env, 'Kamil', '1942'));
    const mock = makeMockSheets(env, sourceSheets, { failBeforeAppendAt: 2 });
    env.SHEETS_FETCH = mock.fetcher;
    const colorRows = Array.from({ length: 150 }, (_, index) => [`Test-${index}`, '#abcdef', 'ignored', '02.01.2026, 12:00:00']);
    const response = await json(await worker.default.fetch(new Request('https://api.example.test/api/operations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.body.token}` },
        body: JSON.stringify({
            id: '93725e1e-bfc8-46df-99ad-4b19a19991fd', kind: 'set-colors', colorRows,
            historyRow: ['02.01.2026, 12:00:00', 'ignored', 'Zmieniono bazę kolorów', 'Dodano 150 kolorów']
        })
    }), env, { waitUntil() {} }));
    assert.equal(response.status, 200);
    env.SHEETS_URL = 'https://script.google.test/macros/s/test/exec';

    await worker.processOutbox(env);
    assert.ok(mock.appendCount() >= 2, 'the URL size splits the color batch');
    const afterFirstAttempt = mock.remote.kolor.filter(row => /^Test-\d+$/.test(String(row[0]))).length;
    assert.ok(afterFirstAttempt > 0 && afterFirstAttempt < colorRows.length);

    await retryPending(env);
    await worker.processOutbox(env);
    const finalRows = mock.remote.kolor.filter(row => /^Test-\d+$/.test(String(row[0])));
    assert.equal(finalRows.length, colorRows.length);
    assert.equal(new Set(finalRows.map(row => row[0])).size, colorRows.length);
});
