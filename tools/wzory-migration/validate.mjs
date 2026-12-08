import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  DEFAULT_SNAPSHOT_PATH,
  readAndVerifySnapshot,
  summarizeCounts,
  summarizeIssues,
  validateSnapshot
} from './lib.mjs';

export async function validateExport(snapshotPath = DEFAULT_SNAPSHOT_PATH) {
  const { snapshot } = await readAndVerifySnapshot(snapshotPath);
  const validation = validateSnapshot(snapshot);
  return {
    counts: summarizeCounts(snapshot.sheets),
    errors: summarizeIssues(validation.errors),
    issues: summarizeIssues(validation.issues),
    errorCount: validation.errors.length,
    issueCount: validation.issues.length
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const snapshotPath = path.resolve(process.argv[2] || process.env.WZORY_SNAPSHOT_PATH || DEFAULT_SNAPSHOT_PATH);
  try {
    const report = await validateExport(snapshotPath);
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    if (report.errorCount > 0) process.exitCode = 1;
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
