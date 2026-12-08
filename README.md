# SOMA 3 — Wzory

Aplikacja: https://pilek01.github.io/soma3-wzory/

Wydanie 3.0.0 (2026-12-08) używa Cloudflare D1 jako głównej bazy i wysyła dodatkową kopię nowych zapisów do Google Sheets. Logowanie pozostaje oparte na wyborze osoby i dotychczasowym PIN-ie. Konto Gość ma dostęp do przeglądania.

Kod aplikacji znajduje się w `index.html` i `wzory-cloud-data.js`, a backend w `backend/wzory/`. Worker korzysta z sekretów `IMPORT_KEY` i `SHEETS_URL`; ich wartości nie należą do repozytorium.

Instrukcje działania kopii i powrotu do poprzedniego wydania: [docs/wzory-d1-operations.md](docs/wzory-d1-operations.md). Narzędzia eksportu i kontroli migracji: [tools/wzory-migration/README.md](tools/wzory-migration/README.md).

Kopia kodu sprzed migracji: tag `backup/przed-d1-2026-12-08`.
