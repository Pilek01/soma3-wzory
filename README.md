# SOMA 3 — Wzory

Aplikacja: https://pilek01.github.io/soma3-wzory/

Wydanie 3.1.0 (12.12.2026) używa Cloudflare D1 jako głównej bazy i wysyła dodatkową kopię nowych zapisów do Google Sheets.

Ikona aparatu obok wyszukiwarki otwiera skaner kart. Gość może wyszukiwać wzory. Operator może też uzupełnić formularz nowego wzoru ze zdjęcia. Jeżeli indeks już istnieje, aplikacja otwiera zapisany wzór. Zdjęcie jest przetwarzane na urządzeniu. Pierwsze uruchomienie OCR i sprawdzenie danych w bazie wymagają internetu.

Przy rozbieżnych nazwach klientów możesz zapamiętać alias dla swojego konta na tym urządzeniu. Usuniesz go w skanerze w sekcji „Zapamiętane nazwy”. Jeśli numer klienta występuje kilka razy, zawsze wybierasz firmę ręcznie.

Na prywatnym telefonie możesz zaznaczyć „Zapamiętaj dostęp” podczas logowania. Aplikacja przechowuje token sesji do 30 dni. Każdy z dostępem do odblokowanego urządzenia może wtedy wejść na konto. Użyj „Zapomnij” lub „Wyloguj”, aby usunąć dostęp.

Kod aplikacji znajduje się w `index.html` i `wzory-cloud-data.js`, a backend w `backend/wzory/`. Worker korzysta z sekretów `IMPORT_KEY` i `SHEETS_URL`; ich wartości nie należą do repozytorium.

Instrukcje działania kopii i powrotu do poprzedniego wydania: [docs/wzory-d1-operations.md](docs/wzory-d1-operations.md). Narzędzia eksportu i kontroli migracji: [tools/wzory-migration/README.md](tools/wzory-migration/README.md).

Kopia kodu sprzed migracji: tag `backup/przed-d1-2026-12-08`.
