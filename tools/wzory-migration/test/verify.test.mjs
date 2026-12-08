import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rmdir, unlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { verifyMigration } from '../verify.mjs';
import { writePrivateSnapshot } from '../lib.mjs';

const sourceSheets = {
  'Użytkownicy': [['name', 'pin'], ['Sample Operator', 'synthetic-pin']],
  'Klienci': [['id', 'numer', 'nazwa'], ['c1', '1', 'Client']],
  'Wzory': [['id', 'numer', 'nazwa', 'klient_id', 'zdjecie_url', 'parent_id'], ['p1', 'A', 'Pattern', 'c1', '', '']],
  'Sekcje': [['wzor_id', 'nr_sekcji', 'kolor', 'anilox', 'kolor_hex_override'], ['p1', '1', 'Cyan', '60', '']],
  'Uwagi': [['wzor_id', 'autor', 'data', 'tresc'], ['p1', 'Sample Operator', '2026-01-01', 'Note']],
  'Historia': [['data', 'kto', 'akcja', 'szczegoly'], ['2026-01-01', 'Sample Operator', 'create', 'p1']],
  'Aniloxy': [['anilox'], ['60']],
  'kolor': [['nazwa', 'hex', 'autor', 'data'], ['Cyan', '#00ffff', 'Sample Operator', '2026-01-01']]
};

async function withSnapshot(run) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'wzory-verify-test-'));
  const snapshotPath = path.join(directory, 'snapshot.json');
  await writePrivateSnapshot({ sheets: sourceSheets }, snapshotPath);
  try {
    return await run(snapshotPath);
  } finally {
    for (const name of ['snapshot.json', 'manifest.json', '.gitignore']) await unlink(path.join(directory, name));
    await rmdir(directory);
  }
}

test('logs in as guest and verifies exact noncredential rows and imported names', async () => {
  await withSnapshot(async snapshotPath => {
    const calls = [];
    const bootstrapSheets = Object.fromEntries(Object.entries(sourceSheets).filter(([sheet]) => sheet !== 'Użytkownicy'));
    const payloads = [
      { token: 'synthetic-token', user: { name: 'Gość', role: 'guest' }, expiresAt: 'later' },
      { sheets: bootstrapSheets, revision: 4, mirrorPending: false },
      { users: [{ name: 'Gość', role: 'guest' }, { name: 'Sample Operator', role: 'operator' }] }
    ];
    const report = await verifyMigration({
      snapshotPath,
      apiUrl: 'https://wzory.example.test',
      fetchImpl: async (url, options) => {
        calls.push({ url: String(url), options });
        return { ok: true, json: async () => payloads.shift() };
      }
    });

    assert.equal(report.success, true);
    assert.equal(report.checks.guestLogin, true);
    assert.equal(report.checks.importedUserNamesMatch, true);
    assert.equal(report.checks.rawSheetArraysMatchExactly, true);
    assert.equal(calls[0].url, 'https://wzory.example.test/api/login');
    assert.deepEqual(JSON.parse(calls[0].options.body), { name: 'Gość', pin: '' });
    assert.equal(calls[1].options.headers.Authorization, 'Bearer synthetic-token');
    assert.equal(report.sourceCounts.Wzory.rows, 2);
  });
});

test('fails verification if bootstrap includes a credential-bearing user tab', async () => {
  await withSnapshot(async snapshotPath => {
    const payloads = [
      { token: 'synthetic-token', user: { name: 'Gość', role: 'guest' } },
      { sheets: { ...Object.fromEntries(Object.entries(sourceSheets).filter(([sheet]) => sheet !== 'Użytkownicy')), 'Użytkownicy': sourceSheets['Użytkownicy'] } },
      { users: [{ name: 'Gość', role: 'guest' }, { name: 'Sample Operator', role: 'operator' }] }
    ];
    const report = await verifyMigration({
      snapshotPath,
      apiUrl: 'https://wzory.example.test',
      fetchImpl: async () => ({ ok: true, json: async () => payloads.shift() })
    });

    assert.equal(report.success, false);
    assert.equal(report.checks.bootstrapAndUserListContainNoCredentialFields, false);
    assert.equal(JSON.stringify(report).includes('synthetic-pin'), false);
  });
});
