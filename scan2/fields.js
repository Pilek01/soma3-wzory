(function (root) {
  'use strict';

  // Headings are recognized at the start of a line or after a column gap.
  const headings = /(?:^|\s{2,}|[|;]\s*)(klient|motyw|nadruk|kolory|klisze|farby|kod\s+operacji(?:\s+zlecenia)?|(?:nr\.?|numer)\s+(?:zlecenia|zam[oó]wienia|wzoru)|zlecenie|data(?:\s+zlecenia)?|wymiary|papier|uwagi|nakład|naklad|pakowanie|operacja|technologia|ilość|ilosc)\b/giu;
  const kinds = { klient: 'client', motyw: 'motif', nadruk: 'motif', kolory: 'inks', farby: 'inks', klisze: 'plates' };

  function sections(text) {
    const result = {}, lines = String(text || '').replace(/\r/g, '').split('\n');
    let active = '';
    for (const original of lines) {
      // OCR often puts two adjacent column labels on the same line.
      let line = original.replace(/^\s+/, '').replace(/\b(kolory|klisze)\s+(?=(?:kolory|klisze)\b)/giu, '$1  ');
      // Substrate specifications and the print name often share one OCR line.
      const print = /\bnadruk\b\s*[:–-]?\s*/i.exec(line);
      if (print && print.index > 0 && (active === 'motif' || /^(?:papier|wymiary|karton)\b/i.test(line))) {
        if (result.motif) result.motif = [];
        line = line.slice(print.index);
      }
      // These labels can follow the name on the same line without a column gap.
      if (active === 'motif' || /^(?:motyw|nadruk)\b/i.test(line)) {
        const stop = /\s+(?=(?:kod\s+operacji\b|(?:nr\.?|numer)\s+zam[oó]wienia\b|pakowanie\b))/i.exec(line);
        if (stop) line = line.slice(0, stop.index);
      }
      headings.lastIndex = 0;
      const matches = [...line.matchAll(headings)];
      if (!matches.length) {
        if (active && line.trim()) result[active].push(line.trim());
        continue;
      }
      if (active && matches[0].index > 0) {
        const prefix = line.slice(0, matches[0].index).trim();
        if (prefix) result[active].push(prefix);
      }
      matches.forEach((match, i) => {
        active = kinds[match[1].toLowerCase()] || '';
        if (!active) return;
        if (!result[active]) result[active] = [];
        const value = line.slice(match.index + match[0].length, matches[i + 1]?.index ?? line.length).replace(/^\s*[:–-]?\s*/, '').trim();
        if (value) result[active].push(value);
      });
    }
    return result;
  }

  function withoutDates(text) {
    return String(text || '')
      .replace(/\b\d{1,4}(?:\s*\/\s*\d{1,4}){2,}\b/g, ' ')
      .replace(/\b\d{1,2}[.-]\d{1,2}[.-]\d{2,4}\b/g, ' ');
  }

  function plateValues(text) {
    // Restrict matches to standalone indices so order identifiers do not vote.
    const values = [], source = withoutDates(text);
    const pattern = /(?:^|[\s,;|([])(\d{1,3})\s*\/\s*(\d{1,4})(?=$|[\s,;|)\]_-])/g;
    let match;
    while ((match = pattern.exec(source))) values.push(match[1] + '/' + match[2]);
    return values.join('\n');
  }

  function parse(text, field = 'auto') {
    const parser = root.CardParser;
    if (!parser) throw new Error('CardParser is required');
    const raw = String(text || ''), found = sections(raw), out = {};
    const targets = field === 'auto' ? ['plates', 'client', 'motif', 'inks'] : [field];
    for (const target of targets) {
      if (!['plates', 'client', 'motif', 'inks'].includes(target)) continue;
      // Closeups may contain only the value. In auto mode require a heading,
      // except that plate indices have a distinctive slash format.
      let value = found[target]?.join('\n') || '';
      if (!value && field !== 'auto' && !Object.keys(found).length) value = raw;
      if (target === 'plates') {
        if (!value && field === 'auto') value = raw;
        const plates = parser.parse({ plates: plateValues(value) }).indices;
        if (plates.length) out.plates = plates;
      } else if (target === 'client') {
        value = withoutDates(value).split('\n').filter(line => !/^\s*(?:\d+[\s./-]*)+$/.test(line)).join(' ');
        const client = parser.parse({ client: value }).client;
        if (client) out.client = client;
      } else if (target === 'motif') {
        value = withoutDates(value).trim();
        if (value) {
          // The label makes CardParser preserve article codes and line breaks
          // in OCR text that lacks the word Nadruk.
          const motif = parser.parse({ motif: /^nadruk\b/i.test(value) ? value : 'Nadruk: ' + value }).name.replace(/^[:–-]\s*/, '');
          if (motif) out.motif = motif;
        }
      } else if (target === 'inks') {
        // A plate index can occur beside a color in column-oriented OCR.
        value = withoutDates(value).replace(/\b\d{1,3}\s*\/\s*\d{1,4}\b/g, '');
        const colors = parser.parse({ inks: value });
        if (colors.inks.length) out.inks = colors.inks;
        if (colors.otherInks.length) out.otherInks = colors.otherInks;
      }
    }
    return out;
  }

  root.ScanFields = { parse };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.ScanFields;
})(globalThis);
