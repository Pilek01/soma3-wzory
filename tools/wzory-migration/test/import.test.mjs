import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rmdir, unlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { importSnapshot } from '../import.mjs';
import { writePrivateSnapshot } from '../lib.mjs';

test('posts the full raw sheet arrays with headers and order unchanged', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'wzory-import-test-'));
  const snapshotPath = path.join(directory, 'snapshot.json');
  const sheets = {
    'Użytkownicy': [['name', 'pin'], ['Sample Operator', 'synthetic-pin']],
    'Klienci': [['id', 'numer', 'nazwa'], ['c1', '1', 'Client']],
    'Wzory': [['id', 'numer', 'nazwa', 'klient_id', 'zdjecie_url', 'parent_id'], ['p1', 'A', 'Pattern', 'c1', '', '']],
    'Sekcje': [['wzor_id', 'nr_sekcji', 'kolor', 'anilox', 'kolor_hex_override'], ['p1', '1', 'Cyan', '60', '']],
    'Uwagi': [['wzor_id', 'autor', 'data', 'tresc'], ['p1', 'Sample Operator', '2026-01-01', 'Note']],
    'Historia': [['data', 'kto', 'akcja', 'szczegoly'], ['2026-01-01', 'Sample Operator', 'create', 'p1']],
    'Aniloxy': [['anilox'], ['60']],
    'kolor': [['nazwa', 'hex', 'autor', 'data'], ['Cyan', '#00ffff', 'Sample Operator', '2026-01-01']]
  };
  await writePrivateSnapshot({ sheets }, snapshotPath);

  let request;
  try {
    const report = await importSnapshot({
      snapshotPath,
      apiUrl: 'https://wzory.example.test',
      importKey: 'synthetic-import-key',
      fetchImpl: async (url, options) => {
        request = { url: String(url), options };
        return { ok: true, json: async () => ({ ok: true, imported: { Wzory: 1 }, revision: 1 }) };
      }
    });

    assert.equal(request.url, 'https://wzory.example.test/api/import');
    assert.equal(request.options.method, 'POST');
    assert.equal(request.options.headers['X-Import-Key'], 'synthetic-import-key');
    assert.deepEqual(JSON.parse(request.options.body), { sheets });
    assert.equal(report.counts.Wzory.rows, 2);
    assert.equal(report.counts.Wzory.records, 1);
    assert.equal(report.revision, 1);
  } finally {
    for (const name of ['snapshot.json', 'manifest.json', '.gitignore']) {
      await unlink(path.join(directory, name));
    }
    await rmdir(directory);
  }
});
