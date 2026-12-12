(function (root) {
  'use strict';

  function asText(value) {
    if (Array.isArray(value)) return value.map(asText).filter(Boolean).join('\n');
    return value == null ? '' : String(value);
  }

  function cleanSpace(value) {
    return String(value || '').replace(/[\t\r\n ]+/g, ' ').trim();
  }

  function cleanClient(value) {
    return cleanSpace(asText(value)).replace(/\bS\.A,$/i, 'S.A.');
  }

  function isMetadataLine(line) {
    return /^(?:FSC(?:\s*®)?|PEFC(?:\s*™)?|RSPO|recycled|recykling|certified(?:\s+paper)?)\b/i.test(cleanSpace(line));
  }

  function extractName(value) {
    var lines = asText(value).split(/\r?\n/).map(function (line) { return line.trim(); }).filter(Boolean);
    if (!lines.length) return '';

    var all = lines.join('\n');
    var printLabel = /\bnadruk\b\s*[:\-]?/i.exec(all);
    if (printLabel) {
      var rest = all.slice(printLabel.index + printLabel[0].length);
      var nameLines = rest.split(/\r?\n/).map(function (line) { return line.trim(); }).filter(function (line) {
        return line && !isMetadataLine(line);
      });
      return nameLines.join(' ').replace(/\s+/g, ' ').trim();
    }

    // When OCR misses the field label, drop technical substrate and size details
    // from the start of the first line and keep the remaining printable name.
    var candidates = lines.filter(function (line) { return !isMetadataLine(line); });
    var text = candidates.join(' ');
    text = text.replace(/^.*?\b(?:wymiary|wymiar|dimensions?)\b\s*[:\-]?\s*[^\n]*?(?=\b(?:nadruk|print)\b|$)/i, '');
    text = text.replace(/^.*?\b(?:papier|paper|karton|board)\b\s*[^\n]*?(?=\b[A-Z0-9][A-Za-z0-9&'’()\[\] ._-]{2,}\b|$)/i, '');
    text = text.replace(/\b(?:FSC(?:\s*®)?|PEFC(?:\s*™)?)\b/gi, ' ');
    return cleanSpace(text);
  }

  function ink(value) {
    var raw = asText(value).split(/\r?\n/).map(cleanSpace).filter(Boolean)[0] || '';
    if (!/[\p{L}\d]/u.test(raw)) return '';
    const process = raw.match(/\b(?:process|pracess)\s+(black|cyan|magenta|yellow)\b/i);
    if (process) return process[1][0].toUpperCase()+process[1].slice(1).toLowerCase();

    // Some cards prepend PMS to an HKS shade and append a separate U marker.
    const hks = raw.match(/\b(?:PMS\s*)?HKS\s*[:#-]?\s*(\d{1,2})\s*([NKEZ])(?:\s*U)?\b/i);
    if (hks) return 'HKS ' + hks[1] + ' ' + hks[2].toUpperCase();

    // Keep the color number as text so codes such as 072 retain their leading zero.
    var pantone = /\b(?:PMS|PANTONE)\s*[:#-]?\s*(\d{1,5})(?:\s*[A-Z])?\b/i.exec(raw);
    if (pantone) return pantone[1];

    var name = raw
      .replace(/^(?:ink|farbe|colour|color)\s*[:#-]\s*/i, '')
      .replace(/^sentrex\s+process\s+/i, '')
      .replace(/^process\s+/i, '')
      .replace(/^sentrex\s+/i, '')
      .replace(/^(?:PMS|PANTONE)\s+/i, '')
      .trim();
    return name.replace(/^[,;|\s]+|[,;|\s]+$/g, '');
  }

  function tally(values, normalize) {
    var counts = new Map();
    var order = 0;
    values.forEach(function (value) {
      var key = normalize(value);
      if (!key) return;
      var entry = counts.get(key);
      if (entry) entry.count += 1;
      else counts.set(key, { value: key, count: 1, order: order++ });
    });
    return Array.from(counts.values()).sort(function (a, b) {
      return b.count - a.count || a.order - b.order;
    });
  }

  function getIndexVotes(value) {
    var raw = asText(value);
    var votes = [];
    var pattern = /(?:^|[^\d])(\d{1,3})\s*\/\s*(\d{1,4})(?!\d)/g;
    var match;
    while ((match = pattern.exec(raw))) votes.push(match[1] + '/' + match[2]);
    return tally(votes, function (candidate) { return candidate; });
  }

  function getInkLines(value) {
    return asText(value).split(/\r?\n/).map(function (line) { return line.trim(); }).filter(Boolean);
  }

  // Only OCR needs this filter. Keep manual input open to custom ink names.
  function readInks(value) {
    const inks = new Map(), uncertain = new Map();
    for (const line of getInkLines(value)) {
      const name = ink(line).replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, '');
      if (!name || /^(?:kolory|colors?|klisze|farby|process|sentrex|pantone|pms)$/i.test(name)) continue;
      const color = name.match(/^(black|cyan|magenta|yellow|white|red|green|blue|orange|violet|gold|silver|lakier|varnish|biały|biała|czarny|czarna)$/i);
      const code = name.match(/^(\d{3,5})(?:\s*[CU])?$/i);
      const known = /^HKS \d{1,2} [NKEZ]$/.test(name) ? name
        : color ? color[1][0].toUpperCase()+color[1].slice(1).toLowerCase()
        : code ? code[1] : /^\d{1,2}$/.test(name) && /\b(?:PMS|PANTONE)\b/i.test(line) ? name : '';
      if (known) inks.set(known.toLowerCase(), known);
      else if (/\p{L}{2}/u.test(name) && !/\d\s*\/\s*\d/.test(line)) uncertain.set(name.toLowerCase(), name);
    }
    return { inks: [...inks.values()], otherInks: [...uncertain.values()] };
  }

  function parse(input) {
    input = input || {};
    var indexVotes = getIndexVotes(input.plates);
    const colors = readInks(input.inks);
    return {
      client: cleanClient(input.client),
      name: extractName(input.motif),
      indices: indexVotes.map(function (entry) { return { index: entry.value, count: entry.count }; }),
      inks: colors.inks,
      otherInks: colors.otherInks
    };
  }

  root.CardParser = { parse: parse, ink: ink };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.CardParser;
})(globalThis);
