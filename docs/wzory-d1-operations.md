# Wzory — baza Cloudflare i kopia Google Sheets

## Zasady danych

Cloudflare D1 jest głównym miejscem zapisu po opublikowaniu wydania 3.0.0. Google Sheets otrzymuje dodatkową kopię nowych zapisów. Zmiany wprowadzone ręcznie w arkuszu nie są automatycznie importowane do D1.

Logowanie pozostaje oparte na wyborze osoby i dotychczasowym PIN-ie. Konto Gość umożliwia przeglądanie. PIN-y nie są częścią publicznej odpowiedzi API ani kopii danych aplikacji w przeglądarce.

Operacja aplikacji otrzymuje stały identyfikator na czas ponowienia zapisu. Dane domenowe i zadanie wysyłki do Sheets są zapisywane razem w D1. Chwilowy błąd Google pozostawia zadanie do ponowienia. Istniejący Apps Script nie ma własnego klucza idempotencji; po niejednoznacznym błędzie Worker sprawdza istniejące wiersze przed kolejną próbą.

## Kopie i powrót

Wersja przed migracją jest oznaczona na GitHubie tagiem `backup/przed-d1-2026-12-08`. Zawiera aplikację korzystającą z Google Sheets.

Pełny eksport sprzed importu znajduje się lokalnie w `output/wzory-migration-private/`. Zawiera dane logowania; nie wolno dodawać tego katalogu do repozytorium. Obok eksportu znajduje się manifest z sumą SHA-256 i licznikami wierszy.

Przed powrotem do starej aplikacji trzeba sprawdzić, czy kolejka kopii Sheets jest pusta i czy wszystkie nowsze operacje dotarły do arkusza. Sam powrót do starego kodu nie przenosi danych z D1 do Google.

## Telefony po zmianie bazy

Każdy użytkownik powinien otworzyć aplikację z internetem i wczytać dostępną aktualizację. Starsza wersja aplikacji nadal zapisuje bezpośrednio do Google Sheets. Należy zakończyć jej używanie po przełączeniu na D1, aby arkusz nie stał się drugim niezależnym źródłem nowych danych.

## Kontrola przed publikacją

- Porównanie całych niepoufnych arkuszy po imporcie, z zachowaniem kolejności i nagłówków.
- Test prostego logowania i uprawnień Gościa.
- Test formularzy i ponowienia zapisu po błędzie na danych syntetycznych.
- Test kolejki kopii Google i aktualizacji PWA.
- Aktualizacja wersji i daty w metadanych oraz stopce.
