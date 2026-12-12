# Wzory D1 API

This directory contains the Worker API and the D1 schema for Wzory. D1 is the primary store. The existing Apps Script sheet is an asynchronous backup mirror; D1 writes succeed even when Google Sheets is unavailable.

## Local checks

From the repository root:

```powershell
node --test backend/wzory/test/worker.test.cjs
```

To run the Worker locally, change to this directory, apply the schema to Wrangler's local D1 database, and start Wrangler:

```powershell
wrangler d1 execute soma3-wzory --local --file=schema.sql
wrangler dev
```

Set `IMPORT_KEY` and `SHEETS_URL` as Worker secrets. `IMPORT_KEY` protects the one-time snapshot importer. `SHEETS_URL` is the current Google Apps Script `/exec` endpoint used for the optional mirror. Do not put either value in this directory or in `wrangler.jsonc`.

## API

- `GET /api/health` returns initialization, revision, row counts, and pending mirror count.
- `GET /api/mirror/check` requires an admin token and checks the live Google Sheets read connection without writing records.
- `GET /api/users` returns names and roles only; Gość is included as a synthetic read-only user.
- `POST /api/login` and `POST /api/auth/login` accept `{ "name": "…", "pin": "…" }` and return a bearer token. Sessions last 12 hours by default. Optional `"remember": true` extends a non-guest session to 30 days. Gość signs in with an empty PIN.
- `POST /api/logout` revokes the bearer token in the Authorization header. The app removes the stored token on explicit logout or when the user chooses “Zapomnij”.
- `GET /api/bootstrap` requires a bearer token and returns header-first arrays for `Klienci`, `Wzory`, `Sekcje`, `Uwagi`, `Historia`, `Aniloxy`, and `kolor`.
- `POST /api/operations` requires an operator/admin bearer token and an operation UUID. Supported kinds are `create-client`, `create-pattern`, `edit-pattern`, `copy-pattern`, `add-note`, and admin-only `set-colors`.
- `POST /api/import` accepts `{ "sheets": { ... } }` with `X-Import-Key`. It only imports into an uninitialized database. User PINs are salted and hashed during import, then discarded.

The mirror queue is durable in D1. A Worker lease serializes Sheets writes across invocations. Before retrying an ambiguous append, the Worker reads the destination sheet and compares row multiplicities, normalizing number/string IDs and Warsaw date representations. This avoids common duplicate retries, while the remote Apps Script endpoint still has no idempotency key of its own.
