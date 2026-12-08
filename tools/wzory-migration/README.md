# Wzory Sheets to D1 migration

These Node scripts export the raw Wzory tabs, validate the snapshot, and submit it to the Worker import endpoint. They use only Node built-ins.

## Export and validate

Run from the repository root:

```powershell
node tools/wzory-migration/export.mjs
node tools/wzory-migration/validate.mjs
```

Export reads `APPS_SCRIPT_URL` from `appfiles/wzory3.html`, root `wzory3.html`, or `index.html`, and makes read-only Apps Script requests. It saves the source arrays, including their header rows and ordering, to `output/wzory-migration-private/snapshot.json`. The adjacent manifest stores the SHA-256 checksum, row counts, source color-tab name, and validation issue row numbers. The export creates an ignore file in that private output directory. `WZORY_SNAPSHOT_PATH` or the first argument can select a different local snapshot path.

`Użytkownicy` rows contain PINs in the source snapshot. Keep the private output directory and copies of the snapshot restricted. The scripts do not print rows or PINs.

## Import

Set `WZORY_API_URL` to the Worker origin and `WZORY_IMPORT_KEY` to its import secret in the current PowerShell session, then run:

```powershell
node tools/wzory-migration/import.mjs
```

The importer sends `{ "sheets": ... }` with the raw arrays and `X-Import-Key`. The endpoint accepts a first import into an empty D1 database and rejects a nonempty database. The importer does not retry or overwrite a database after an ambiguous response.

## Verify the import

After import, run:

```powershell
node tools/wzory-migration/verify.mjs
```

Verification logs in through the guest route, fetches the authenticated bootstrap and user list, and compares all noncredential tabs to the snapshot as exact ordered arrays. It compares source usernames to imported usernames while excluding the synthetic guest account. It also fails if bootstrap or the returned user objects expose credential fields or if a raw credential-bearing `Użytkownicy` tab is included.

## Validation behavior

The validator requires nonempty `Klienci`, `Wzory`, `Sekcje`, and `Aniloxy` tabs. It reports duplicate legacy IDs, orphan references, and parent-chain cycles by sheet row number. It never removes, sorts, or rewrites source rows. Duplicate IDs in users, clients, and patterns are flagged without writing the IDs to the manifest or standard output.

## Local checks

```powershell
node --test tools/wzory-migration/test/*.test.mjs
```
