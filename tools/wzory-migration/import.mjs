import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  DEFAULT_SNAPSHOT_PATH,
  readAndVerifySnapshot,
  summarizeCounts,
  summarizeIssues,
  validateSnapshot
} from './lib.mjs';

function importEndpoint(apiUrl) {
  let base;
  try {
    base = new URL(apiUrl);
  } catch {
    throw new Error('WZORY_API_URL must be an absolute URL.');
  }
  return new URL('/api/import', base);
}

export async function importSnapshot({ snapshotPath = DEFAULT_SNAPSHOT_PATH, apiUrl, importKey, fetchImpl = fetch } = {}) {
  if (!apiUrl) throw new Error('Set WZORY_API_URL before importing.');
  if (!importKey) throw new Error('Set WZORY_IMPORT_KEY before importing.');
  const { snapshot } = await readAndVerifySnapshot(snapshotPath);
  const validation = validateSnapshot(snapshot);
  if (validation.errors.length) {
    const summary = summarizeIssues(validation.errors);
    throw new Error(`Snapshot validation failed (${Object.entries(summary).map(([code, count]) => `${code}=${count}`).join(', ')}).`);
  }

  let response;
  try {
    response = await fetchImpl(importEndpoint(apiUrl), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Import-Key': importKey },
      body: JSON.stringify({ sheets: snapshot.sheets }),
      signal: AbortSignal.timeout(90_000),
      cache: 'no-store'
    });
  } catch {
    throw new Error('Import request failed before a response was received.');
  }
  if (!response.ok) throw new Error(`Import endpoint rejected the snapshot (HTTP ${response.status}).`);
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error('Import endpoint returned invalid JSON.');
  }
  if (result?.ok !== true || !result?.imported || typeof result.imported !== 'object') {
    throw new Error('Import endpoint did not confirm a completed import.');
  }

  return {
    counts: summarizeCounts(snapshot.sheets),
    sourceIssues: summarizeIssues(validation.issues),
    revision: Number.isInteger(result.revision) ? result.revision : null
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const snapshotPath = path.resolve(process.argv[2] || process.env.WZORY_SNAPSHOT_PATH || DEFAULT_SNAPSHOT_PATH);
  try {
    const report = await importSnapshot({
      snapshotPath,
      apiUrl: process.env.WZORY_API_URL,
      importKey: process.env.WZORY_IMPORT_KEY
    });
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
