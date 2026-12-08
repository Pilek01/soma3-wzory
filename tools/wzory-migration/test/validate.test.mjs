import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSnapshot } from '../lib.mjs';

const headers = {
  'Użytkownicy': [['name', 'pin'], ['Gość', 'gosc']],
  'Klienci': [['id', 'numer', 'nazwa'], ['c1', '1', 'Klient']],
  'Wzory': [['id', 'numer', 'nazwa', 'klient_id', 'zdjecie_url', 'parent_id'], ['p1', 'A', 'Wzór A', 'c1', '', '']],
  'Sekcje': [['wzor_id', 'nr_sekcji', 'kolor', 'anilox', 'kolor_hex_override'], ['p1', '1', 'Cyan', '60', '']],
  'Uwagi': [['wzor_id', 'autor', 'data', 'tresc'], ['p1', 'Operator', '2026-01-01', 'Komentarz']],
  'Historia': [['data', 'kto', 'akcja', 'szczegoly'], ['2026-01-01', 'Operator', 'create', 'p1']],
  'Aniloxy': [['anilox'], ['60']],
  'kolor': [['nazwa', 'hex', 'autor', 'data'], ['Cyan', '#00ffff', 'Operator', '2026-01-01']]
};

function copySheets() {
  return structuredClone(headers);
}

test('preserves legacy rows and reports ambiguous IDs, orphan references, and parent cycles by ordinal', () => {
  const sheets = copySheets();
  sheets['Klienci'].push(['c1', '2', 'Duplikat']);
  sheets['Wzory'].push(['p1', 'B', 'Duplikat wzoru', 'missing-client', '', 'p2']);
  sheets['Wzory'].push(['p2', 'B', 'Wersja', 'c1', '', 'p1']);
  sheets['Sekcje'].push(['missing-pattern', '2', 'Red', '70', '']);

  const result = validateSnapshot({ sheets });

  assert.equal(result.errors.length, 0);
  assert.deepEqual(result.sheets, sheets);
  assert.ok(result.issues.some(issue => issue.code === 'duplicate-id' && issue.sheet === 'Klienci' && issue.rows.join(',') === '2,3'));
  assert.ok(result.issues.some(issue => issue.code === 'duplicate-id' && issue.sheet === 'Wzory' && issue.rows.join(',') === '2,3'));
  assert.ok(result.issues.some(issue => issue.code === 'orphan-reference' && issue.sheet === 'Wzory' && issue.row === 3));
  assert.ok(result.issues.some(issue => issue.code === 'orphan-reference' && issue.sheet === 'Sekcje' && issue.row === 3));
  assert.ok(result.issues.some(issue => issue.code === 'parent-cycle' && issue.sheet === 'Wzory'));
});

test('rejects a missing critical sheet without altering any supplied rows', () => {
  const sheets = copySheets();
  delete sheets.Aniloxy;
  const original = structuredClone(sheets);

  const result = validateSnapshot({ sheets });

  assert.ok(result.errors.some(issue => issue.code === 'missing-critical-sheet' && issue.sheet === 'Aniloxy'));
  assert.deepEqual(result.sheets, original);
});

test('rejects critical tabs that contain only a header', () => {
  const sheets = copySheets();
  sheets['Wzory'] = [sheets['Wzory'][0]];

  const result = validateSnapshot({ sheets });

  assert.ok(result.errors.some(issue => issue.code === 'empty-critical-sheet' && issue.sheet === 'Wzory'));
});
