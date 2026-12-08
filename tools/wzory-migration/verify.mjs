import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import {
  DEFAULT_SNAPSHOT_PATH,
  SHEET_NAMES,
  readAndVerifySnapshot,
  summarizeCounts,
  validateSnapshot
} from './lib.mjs';

const NON_CREDENTIAL_SHEETS = SHEET_NAMES.filter(sheet => sheet !== 'Użytkownicy');

function apiEndpoint(apiUrl, route) {
  let base;
  try {
    base = new URL(apiUrl);
  } catch {
    throw new Error('WZORY_API_URL must be an absolute URL.');
  }
  return new URL(route, base);
}

function hasCredentialFields(value) {
  if (!value || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some(hasCredentialFields);
  return Object.entries(value).some(([key, child]) => /pin|password|credential|secret/i.test(key) || hasCredentialFields(child));
}

async function requestJson(fetchImpl, url, options, stage) {
  let response;
  try {
    response = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(45_000), cache: 'no-store' });
  } catch {
    throw new Error(`${stage} request failed before a response was received.`);
  }
  if (!response.ok) throw new Error(`${stage} request failed (HTTP ${response.status}).`);
  try {
    return await response.json();
  } catch {
    throw new Error(`${stage} returned invalid JSON.`);
  }
}

function namesFromSheet(rows) {
  return (Array.isArray(rows) ? rows.slice(1) : [])
    .map(row => String(Array.isArray(row) ? row[0] ?? '' : '').trim())
    .filter(name => name && name !== 'Gość')
    .sort();
}

function namesFromApiUsers(payload) {
  const users = Array.isArray(payload) ? payload : payload?.users;
  if (!Array.isArray(users)) throw new Error('Users endpoint did not return a user list.');
  return users
    .filter(user => user && typeof user.name === 'string' && user.role !== 'guest' && user.name !== 'Gość')
    .map(user => user.name.trim())
    .filter(Boolean)
    .sort();
}

export async function verifyMigration({ snapshotPath = DEFAULT_SNAPSHOT_PATH, apiUrl, fetchImpl = fetch } = {}) {
  if (!apiUrl) throw new Error('Set WZORY_API_URL before verifying.');
  const { snapshot, manifest } = await readAndVerifySnapshot(snapshotPath);
  const validation = validateSnapshot(snapshot);
  if (validation.errors.length) throw new Error('Snapshot has validation errors; verification stopped.');

  const login = await requestJson(fetchImpl, apiEndpoint(apiUrl, '/api/login'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Gość', pin: '' })
  }, 'Guest login');
  if (typeof login?.token !== 'string' || !login.token) throw new Error('Guest login did not return an access token.');

  const headers = { Authorization: `Bearer ${login.token}` };
  const bootstrap = await requestJson(fetchImpl, apiEndpoint(apiUrl, '/api/bootstrap'), { headers }, 'Bootstrap');
  const userPayload = await requestJson(fetchImpl, apiEndpoint(apiUrl, '/api/users'), { headers }, 'Users');
  const sheets = bootstrap?.sheets;
  if (!sheets || typeof sheets !== 'object' || Array.isArray(sheets)) throw new Error('Bootstrap did not return sheet arrays.');

  const sheetComparisons = Object.fromEntries(NON_CREDENTIAL_SHEETS.map(sheet => {
    const expected = snapshot.sheets[sheet];
    const actual = sheets[sheet];
    const exact = Array.isArray(expected) && Array.isArray(actual) && isDeepStrictEqual(expected, actual);
    return [sheet, {
      expectedRows: Array.isArray(expected) ? expected.length : 0,
      actualRows: Array.isArray(actual) ? actual.length : 0,
      exact
    }];
  }));

  const sourceNames = namesFromSheet(snapshot.sheets['Użytkownicy']);
  const apiNames = namesFromApiUsers(userPayload);
  const bootstrapHasUsersTab = Object.hasOwn(sheets, 'Użytkownicy');
  const bootstrapUserRows = sheets['Użytkownicy'];
  const usersTabCredentialFree = !bootstrapHasUsersTab || (
    Array.isArray(bootstrapUserRows) &&
    bootstrapUserRows.every(row => Array.isArray(row) && row.length <= 1) &&
    !hasCredentialFields(bootstrapUserRows)
  );
  const credentialsAbsent = !hasCredentialFields(bootstrap) && !hasCredentialFields(userPayload) &&
    !hasCredentialFields(login.user) && usersTabCredentialFree;
  const userNamesExact = isDeepStrictEqual(sourceNames, apiNames);
  const sourceCounts = summarizeCounts(snapshot.sheets);

  return {
    success: login.user?.name === 'Gość' && credentialsAbsent && userNamesExact &&
      Object.values(sheetComparisons).every(result => result.exact),
    checks: {
      guestLogin: login.user?.name === 'Gość',
      bootstrapAndUserListContainNoCredentialFields: credentialsAbsent,
      importedUserNamesMatch: userNamesExact,
      rawSheetArraysMatchExactly: Object.values(sheetComparisons).every(result => result.exact)
    },
    sourceCounts,
    importedRows: Object.fromEntries(Object.entries(sheetComparisons).map(([sheet, result]) => [sheet, result.actualRows])),
    sheetComparisons,
    importedUserCount: apiNames.length,
    sourceUserCount: sourceNames.length,
    revision: Number.isInteger(bootstrap.revision) ? bootstrap.revision : null,
    mirrorPending: Boolean(bootstrap.mirrorPending),
    manifestChecksumVerified: Boolean(manifest.checksumSHA256)
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const snapshotPath = path.resolve(process.argv[2] || process.env.WZORY_SNAPSHOT_PATH || DEFAULT_SNAPSHOT_PATH);
  try {
    const report = await verifyMigration({ snapshotPath, apiUrl: process.env.WZORY_API_URL });
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    if (!report.success) process.exitCode = 1;
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
