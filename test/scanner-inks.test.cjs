const test = require('node:test');
const assert = require('node:assert/strict');
const { parse, ink } = require('../scan/parser.js');

test('HKS shades survive OCR noise and manual review without becoming Pantone numbers', () => {
  const result = parse({ inks: ['Santrex PMS HKS 13 NU |', 'Szwed PMS HKS 43 N U |', 'PMSHKS 43 NU', 'PMS 485 C'] });
  assert.deepEqual(result.inks, ['HKS 13 N', 'HKS 43 N', '485']);
  assert.deepEqual(result.inks.map(ink), result.inks);
  assert.deepEqual(result.otherInks, []);
});

test('OCR keeps process inks, Pantone numbers and coating without duplicate entries', () => {
  const result = parse({ inks: ['Senvek Process Black', 'Senusk Process Cyan', 'CYAN', 'PMS 485 C', 'Pantone 072 U', 'Lakier', '485'] });
  assert.deepEqual(result.inks, ['Black', 'Cyan', '485', '072', 'Lakier']);
  assert.deepEqual(result.otherInks, []);
});

test('OCR noise stays out of the form and unusual inks can be chosen manually', () => {
  const result = parse({ inks: ['Kolory', 'w]', '|', 'Klisze', '1/209', 'ore uk POOCER Siok', 'Warm Red'] });
  assert.deepEqual(result.inks, []);
  assert.deepEqual(result.otherInks, ['ore uk POOCER Siok', 'Warm Red']);
  assert.equal(ink('Warm Red'), 'Warm Red');
});
