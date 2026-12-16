# SOMA 3 — Wzory

Aplikacja: https://pilek01.github.io/soma3-wzory/

Wydanie 3.2.0 (16.12.2026) zawiera Skaner 3.0. Główną bazą jest Cloudflare D1. Kopia nowych zapisów trafia do Google Sheets.

Ikona aparatu obok wyszukiwarki uruchamia wyszukiwanie na żywo, dostępne także dla gości. Ustaw indeksy klisz w ramce i poczekaj na dwa zgodne odczyty. Jeśli widzisz kilka indeksów, wybierz właściwy. Latarka i zoom zależą od możliwości przeglądarki i aparatu.

Przycisk „+” otwiera dodawanie ze zbliżeń. Każde pole można wypełnić ręcznie. Po wpisaniu indeksu aplikacja podpowie klienta. Możesz obrócić zdjęcie, przyciąć kadr i użyć tego samego zdjęcia do kilku pól. Przy istniejącym wzorze wybierz podgląd lub nową wersję. Ręczne dodawanie z listy klientów nadal działa.

Obraz jest przetwarzany na urządzeniu. Po zamknięciu skanera zdjęcie przestaje być dostępne. W tej przeglądarce przechowywany jest jeden szkic na użytkownika, w tym uzupełnione sekcje. Po udanym zapisie wzoru szkic jest usuwany. Pierwsze uruchomienie OCR i sprawdzenie danych w bazie wymagają internetu.

Przy rozbieżnych nazwach klientów możesz zapamiętać alias dla swojego konta na tym urządzeniu. Usuniesz go w skanerze w sekcji „Zapamiętane nazwy”. Jeśli numer klienta występuje kilka razy, zawsze wybierasz firmę ręcznie.

Na prywatnym telefonie możesz zaznaczyć „Zapamiętaj dostęp” podczas logowania. Aplikacja przechowuje token sesji do 30 dni. Każdy z dostępem do odblokowanego urządzenia może wtedy wejść na konto. Użyj „Zapomnij” lub „Wyloguj”, aby usunąć dostęp.

Kod aplikacji znajduje się w `index.html` i `wzory-cloud-data.js`, a backend w `backend/wzory/`. Worker korzysta z sekretów `IMPORT_KEY` i `SHEETS_URL`; ich wartości nie należą do repozytorium.

Instrukcje działania kopii i powrotu do poprzedniego wydania: [docs/wzory-d1-operations.md](docs/wzory-d1-operations.md). Narzędzia eksportu i kontroli migracji: [tools/wzory-migration/README.md](tools/wzory-migration/README.md).

Kopia kodu sprzed migracji: tag `backup/przed-d1-2026-12-08`.
