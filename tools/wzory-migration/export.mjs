import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  COLOR_SHEET_CANDIDATES,
  DEFAULT_SNAPSHOT_PATH,
  SHEET_NAMES,
  readAppsScriptUrl,
  summarizeCounts,
  summarizeIssues,
  validateSnapshot,
  writePrivateSnapshot
} from './lib.mjs';

async function readSheet(endpoint, sheet) {
  const url = new URL(endpoint);
  url.searchParams.set('action', 'read');
  url.searchParams.set('sheet', sheet);
  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(45_000), cache: 'no-store' });
  } catch {
    throw new Error(`Google Sheets read failed for ${sheet}.`);
  }
  if (!response.ok) throw new Error(`Google Sheets read failed for ${sheet} (HTTP ${response.status}).`);
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(`Google Sheets returned invalid JSON for ${sheet}.`);
  }
  if (!Array.isArray(data) || data.some(row => !Array.isArray(row))) {
    throw new Error(`Google Sheets returned malformed rows for ${sheet}.`);
  }
  return data;
}

export async function exportLegacySheets({ snapshotPath = DEFAULT_SNAPSHOT_PATH, endpoint, htmlPath } = {}) {
  const appsScriptUrl = endpoint || await readAppsScriptUrl(htmlPath);
  const sheets = {};
  for (const sheet of SHEET_NAMES.filter(name => name !== 'kolor')) {
    sheets[sheet] = await readSheet(appsScriptUrl, sheet);
  }

  let colorsSourceSheet = 'kolor';
  sheets.kolor = [];
  for (const candidate of COLOR_SHEET_CANDIDATES) {
    const data = await readSheet(appsScriptUrl, candidate);
    if (data.length) {
      colorsSourceSheet = candidate;
      sheets.kolor = data;
      break;
    }
  }

  const snapshot = { sheets };
  const manifest = await writePrivateSnapshot(snapshot, snapshotPath, { colorsSourceSheet });
  return { snapshot, manifest, snapshotPath };
}

function displaySummary({ snapshot }) {
  const validation = validateSnapshot(snapshot);
  const counts = summarizeCounts(snapshot.sheets);
  const rows = Object.entries(counts).map(([sheet, value]) => `${sheet}: rows=${value.rows}, records=${value.records}`);
  const issueCounts = summarizeIssues([...validation.errors, ...validation.issues]);
  return [
    'Wzory export counts:',
    ...rows,
    `Validation errors: ${validation.errors.length}`,
    `Data issues: ${validation.issues.length} (${Object.entries(issueCounts).map(([code, count]) => `${code}=${count}`).join(', ') || 'none'})`
  ].join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const requestedPath = process.argv[2] || process.env.WZORY_SNAPSHOT_PATH || DEFAULT_SNAPSHOT_PATH;
  const snapshotPath = path.resolve(requestedPath);
  try {
    const result = await exportLegacySheets({ snapshotPath });
    process.stdout.write(`${displaySummary(result)}\n`);
    if (result.manifest.validation.errors > 0) process.exitCode = 1;
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
