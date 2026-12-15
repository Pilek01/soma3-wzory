const test = require('node:test');
const assert = require('node:assert/strict');
require('../scan/parser.js');
const { parse } = require('./fields.js');

test('reads labelled multiline card fields and ignores order and date', () => {
  const result = parse(`Zlecenie: 12345\nData: 12/12/2026\nKlient: ACME Polska\nSp. z o.o.\nMotyw: Nadruk ABC-123\nWymiary: 100 x 200\nKolory:\nProcess Black\nPMS HKS 13 NU\nPMS 485 C\nKlisze:\n1/198\n2/198\n1/198\nUwagi: test`);
  assert.equal(result.client, 'ACME Polska Sp. z o.o.');
  assert.equal(result.motif, 'ABC-123');
  assert.deepEqual(result.plates, [{ index: '1/198', count: 2 }, { index: '2/198', count: 1 }]);
  assert.deepEqual(result.inks, ['Black', 'HKS 13 N', '485']);
  assert.equal(result.otherInks, undefined);
});

test('supports closeups without headings', () => {
  assert.deepEqual(parse('1/198_DIAMANT_BLAU\n1/198_DIAMANT_ROT', 'plates').plates, [{index:'1/198',count:2}]);
  assert.deepEqual(parse('ACME S.A.', 'client'), { client: 'ACME S.A.' });
  assert.deepEqual(parse('ABC-123 / SERIA 7', 'motif'), { motif: 'ABC-123 / SERIA 7' });
  assert.deepEqual(parse('2/198\n1/198\n2/198', 'plates'), {
    plates: [{ index: '2/198', count: 2 }, { index: '1/198', count: 1 }]
  });
  assert.deepEqual(parse('PMS HKS 43 NU\nCyan\nWarm Red', 'inks'), {
    inks: ['HKS 43 N', 'Cyan'], otherInks: ['Warm Red']
  });
});

test('handles inline headings and avoids dates in plate votes', () => {
  const result = parse('Data: 12/12/2026\nKlient: ACME\nMotyw: ART 42\nKolory: Cyan  Klisze: 3/198\n3/198');
  assert.equal(result.client, 'ACME');
  assert.equal(result.motif, 'ART 42');
  assert.deepEqual(result.inks, ['Cyan']);
  assert.deepEqual(result.plates, [{ index: '3/198', count: 2 }]);
  assert.deepEqual(parse('Zlecenie: 123\nData: 12/12/2026'), {});
});

test('extracts print after substrate details and stops at operation metadata', () => {
  const text = `Motyw\nPapier biały wymiary 31,7cm 80g/m2 nadruk Diamant Cukier Bałtycki biały 1kg\n[303003098] [GLINOJECK]\nPakowanie\nKod operacji zlecenia 123\nNr. zamówienia ZP-553/2026/12`;
  assert.deepEqual(parse(text), { motif: 'Diamant Cukier Bałtycki biały 1kg [303003098] [GLINOJECK]' });
  assert.deepEqual(parse('Motyw: ABC Pakowanie karton', 'motif'), { motif: 'ABC' });
  assert.deepEqual(parse('Motyw: ABC\nKod operacji zlecenia 123\nNr. zamówienia 456', 'motif'), { motif: 'ABC' });
});

test('rejects order numbers and dates when voting for plates', () => {
  const noise = 'ZP-553/2026/12 1/2/2026 2026/12/14 ZP-553/2026 12.12.2026';
  assert.deepEqual(parse(noise, 'plates'), {});
  assert.deepEqual(parse(noise + '\n[2/198] 1/198 2/198', 'plates'), {
    plates: [{ index: '2/198', count: 2 }, { index: '1/198', count: 1 }]
  });
});
