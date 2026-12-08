import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SHEET_NAMES = [
  'Użytkownicy', 'Klienci', 'Wzory', 'Sekcje', 'Uwagi', 'Historia', 'Aniloxy', 'kolor'
];
export const CRITICAL_SHEETS = ['Klienci', 'Wzory', 'Sekcje', 'Aniloxy'];
export const COLOR_SHEET_CANDIDATES = ['kolor', 'Kolor', 'Kolory', 'kolory', 'KOLOR'];
export const WORKSPACE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const DEFAULT_SNAPSHOT_DIR = path.join(WORKSPACE_ROOT, 'output', 'wzory-migration-private');
export const DEFAULT_SNAPSHOT_PATH = path.join(DEFAULT_SNAPSHOT_DIR, 'snapshot.json');

function valueAt(row, index) {
  return String(Array.isArray(row) ? row[index] ?? '' : '').trim();
}

function sheetRows(sheets, sheetName) {
  const rows = sheets[sheetName];
  return Array.isArray(rows) ? rows : [];
}

function addIssue(issues, code, sheet, fields = {}) {
  issues.push({ code, sheet, ...fields });
}

function findDuplicateIds(sheets, issues) {
  for (const [sheet, idColumn] of [['Użytkownicy', 0], ['Klienci', 0], ['Wzory', 0]]) {
    const seen = new Map();
    const rows = sheetRows(sheets, sheet);
    for (let index = 1; index < rows.length; index += 1) {
      const id = valueAt(rows[index], idColumn);
      if (!id) continue;
      const rowNumber = index + 1;
      const previous = seen.get(id);
      if (previous) {
        const duplicate = issues.find(issue => issue.code === 'duplicate-id' && issue.sheet === sheet && issue.key === id);
        if (duplicate) duplicate.rows.push(rowNumber);
        else addIssue(issues, 'duplicate-id', sheet, { key: id, rows: [previous, rowNumber] });
      } else {
        seen.set(id, rowNumber);
      }
    }
  }
}

function findReferenceIssues(sheets, issues) {
  const clients = new Set(sheetRows(sheets, 'Klienci').slice(1).map(row => valueAt(row, 0)).filter(Boolean));
  const patternIds = new Set(sheetRows(sheets, 'Wzory').slice(1).map(row => valueAt(row, 0)).filter(Boolean));

  for (const [sheet, rows, idColumn, targetIds, referenceColumn] of [
    ['Wzory', sheetRows(sheets, 'Wzory'), 0, clients, 3],
    ['Wzory', sheetRows(sheets, 'Wzory'), 0, patternIds, 5],
    ['Sekcje', sheetRows(sheets, 'Sekcje'), 0, patternIds, 0],
    ['Uwagi', sheetRows(sheets, 'Uwagi'), 0, patternIds, 0]
  ]) {
    for (let index = 1; index < rows.length; index += 1) {
      const reference = valueAt(rows[index], referenceColumn);
      if (!reference || targetIds.has(reference)) continue;
      const isPatternParent = sheet === 'Wzory' && referenceColumn === 5;
      if (isPatternParent) {
        addIssue(issues, 'orphan-reference', sheet, { row: index + 1, relation: 'parent' });
      } else if (sheet === 'Wzory') {
        addIssue(issues, 'orphan-reference', sheet, { row: index + 1, relation: 'client' });
      } else {
        addIssue(issues, 'orphan-reference', sheet, { row: index + 1, relation: 'pattern' });
      }
    }
  }
}

function findParentCycles(sheets, issues) {
  const patterns = sheetRows(sheets, 'Wzory').slice(1);
  const byId = new Map();
  patterns.forEach((row, index) => {
    const id = valueAt(row, 0);
    if (!id) return;
    const records = byId.get(id) || [];
    records.push({ parent: valueAt(row, 5), row: index + 2 });
    byId.set(id, records);
  });

  const finished = new Set();
  for (const startId of byId.keys()) {
    if (finished.has(startId)) continue;
    const positions = new Map();
    const chainRows = [];
    function visit(id) {
      if (positions.has(id)) {
        const cycleRows = chainRows.slice(positions.get(id)).sort((a, b) => a - b);
        addIssue(issues, 'parent-cycle', 'Wzory', { rows: [...new Set(cycleRows)] });
        return;
      }
      if (finished.has(id)) return;
      positions.set(id, chainRows.length);
      for (const record of byId.get(id) || []) {
        if (!record.parent || !byId.has(record.parent)) continue;
        chainRows.push(record.row);
        visit(record.parent);
        chainRows.pop();
      }
      positions.delete(id);
      finished.add(id);
    }
    visit(startId);
  }
}

/** Validate structure while returning the original `sheets` object untouched. */
export function validateSnapshot(snapshot) {
  const sheets = snapshot && typeof snapshot === 'object' && snapshot.sheets && typeof snapshot.sheets === 'object'
    ? snapshot.sheets
    : {};
  const errors = [];
  const issues = [];

  for (const sheet of SHEET_NAMES) {
    if (!(sheet in sheets)) {
      if (CRITICAL_SHEETS.includes(sheet)) addIssue(errors, 'missing-critical-sheet', sheet);
      continue;
    }
    if (!Array.isArray(sheets[sheet]) || sheets[sheet].some(row => !Array.isArray(row))) {
      addIssue(errors, 'malformed-sheet', sheet);
      continue;
    }
    if (CRITICAL_SHEETS.includes(sheet) && sheets[sheet].length <= 1) {
      addIssue(errors, 'empty-critical-sheet', sheet);
    }
  }

  findDuplicateIds(sheets, issues);
  findReferenceIssues(sheets, issues);
  findParentCycles(sheets, issues);
  return { sheets, errors, issues };
}

export function summarizeCounts(sheets) {
  return Object.fromEntries(SHEET_NAMES.map(sheet => {
    const rows = sheetRows(sheets ?? {}, sheet);
    return [sheet, { rows: rows.length, records: Math.max(0, rows.length - 1) }];
  }));
}

export function summarizeIssues(issues) {
  return issues.reduce((summary, issue) => {
    summary[issue.code] = (summary[issue.code] || 0) + 1;
    return summary;
  }, {});
}

export function serializeSnapshot(snapshot) {
  return `${JSON.stringify(snapshot, null, 2)}\n`;
}

export function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

export async function writePrivateSnapshot(snapshot, snapshotPath = DEFAULT_SNAPSHOT_PATH, metadata = {}) {
  const serialized = serializeSnapshot(snapshot);
  const directory = path.dirname(snapshotPath);
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, '.gitignore'), '*\n!.gitignore\n', { encoding: 'utf8' });
  await writeFile(snapshotPath, serialized, { encoding: 'utf8' });
  const validation = validateSnapshot(snapshot);
  const manifest = {
    formatVersion: 1,
    generatedAt: new Date().toISOString(),
    snapshotFile: path.basename(snapshotPath),
    checksumSHA256: sha256(serialized),
    counts: summarizeCounts(snapshot.sheets),
    colorsSourceSheet: metadata.colorsSourceSheet || 'kolor',
    validation: {
      errors: validation.errors.length,
      issues: validation.issues.length,
      issueCounts: summarizeIssues(validation.issues),
      details: [...validation.errors, ...validation.issues].map(issue => {
        const { key: _key, ...safeIssue } = issue;
        return safeIssue;
      })
    }
  };
  await writeFile(path.join(directory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, { encoding: 'utf8' });
  return manifest;
}

export async function readAndVerifySnapshot(snapshotPath = DEFAULT_SNAPSHOT_PATH) {
  const serialized = await readFile(snapshotPath, 'utf8');
  const manifestPath = path.join(path.dirname(snapshotPath), 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  if (sha256(serialized) !== manifest.checksumSHA256) {
    throw new Error('Snapshot checksum does not match the manifest.');
  }
  return { snapshot: JSON.parse(serialized), manifest };
}

export function issueCountsLine(counts) {
  return Object.entries(counts).map(([code, count]) => `${code}=${count}`).join(', ') || 'none';
}

export async function readAppsScriptUrl(htmlPath) {
  if (!htmlPath) {
    for (const candidate of ['appfiles/wzory3.html', 'wzory3.html', 'index.html']) {
      try {
        await readFile(path.join(WORKSPACE_ROOT, candidate));
        htmlPath = path.join(WORKSPACE_ROOT, candidate);
        break;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
  }
  if (!htmlPath) throw new Error('Could not find the Wzory HTML source.');
  const html = await readFile(htmlPath, 'utf8');
  const match = html.match(/\bconst\s+APPS_SCRIPT_URL\s*=\s*['"]([^'"]+)['"]/);
  if (!match) throw new Error('Could not find APPS_SCRIPT_URL in appfiles/wzory3.html.');
  return match[1];
}

export function safeErrorMessage(error) {
  if (error?.name === 'AbortError' || error?.name === 'TimeoutError') return 'Request timed out.';
  return error instanceof Error ? error.message : 'Unexpected migration tool error.';
}
