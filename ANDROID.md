# Harmonogram spotkań — Android (prototyp)

Aplikacja pakuje lokalny build React/Vite do Capacitor 8.7.1, a nie otwiera strony GitHub Pages w zewnętrznej przeglądarce. Korzysta z istniejącej bazy Supabase, kont, RLS i Edge Functions. Wymaga internetu do synchronizacji danych. Nie dodaje migracji SQL.

## APK z GitHub Actions

Na gałęzi `android` workflow **Build Android APK** buduje APK debug po pushu. W szczegółach udanego uruchomienia pobierz artefakt **Harmonogram-Spotkan-Android-debug**, rozpakuj ZIP i zainstaluj plik APK. Artefakt jest dostępny przez 30 dni. Na telefonie może być potrzebna zgoda na instalację z danego źródła.

APK debug służy wyłącznie do testów; kolejne uruchomienia CI mogą używać innego klucza debug. Nie traktować go jako stabilnego kanału aktualizacji. Docelowo potrzebny jest stały klucz podpisu, versionCode/versionName i proces wydawania. Nie publikować klucza w repozytorium.

## Kompilacja lokalna (Windows / Android Studio)

Wymagania: Node 24, Android Studio 2025.2.1 lub nowsze, JDK 21, Android SDK 36. Capacitor 8 obsługuje Android 8 (API 26) i nowszy; aplikacja wymaga aktualnego Android System WebView.

1. Przełącz repozytorium na gałąź `android`.
2. Skopiuj `.env.example` do `.env.local` i wpisz istniejący URL oraz publiczny klucz Supabase (nie service_role).
3. Uruchom w katalogu repozytorium:

```powershell
npm ci
npm run android:build
npm run android:add
npm run android:open
```

W Android Studio wybierz Build APK lub uruchom aplikację na podłączonym telefonie. Można również wykonać w PowerShell:

```powershell
cd android
.\gradlew.bat assembleDebug
```

APK: `android/app/build/outputs/apk/debug/app-debug.apk`.

Po kolejnych zmianach w kodzie React wykonaj z głównego katalogu `npm run android:sync` i ponownie skompiluj Androida. Polecenie `android:add` jest jednorazowe dla danego lokalnego projektu.

### Decyzja dla pierwszej wersji testowej

Android jest generowany z przypiętych wersji Capacitor. Zatwierdzony package-lock.json obejmuje wszystkie zależności mobilne; wystarczy npm ci. Natywne zasoby są generowane skryptami.

## Testy na telefonie

- Logowanie istniejącym kodem i PIN-em, ponowne otwarcie aplikacji, wylogowanie.
- Kalendarz, dostępność, wspólne terminy i synchronizacja z WWW.
- Czat, głosowania, profil i wybór/kadrowanie awatara.
- Panel administratora i raportowanie ostatniej aktywności (Capacitor używa localhost).
- Multimedia, JACKPOT, ukryte funkcje oraz orientacja, klawiatura i paski systemowe.
- Utrata połączenia, powrót z tła i przycisk Wstecz.

Na tym etapie nie ma powiadomień push, trwałego klucza podpisu, własnej ikony, specjalnego zachowania Wstecz ani zweryfikowanej obsługi offline. Żadna migracja bazy nie jest wymagana przez tę integrację.

## Stały podpis Android i wersjonowanie

Workflow nadal tworzy APK debug. Dodatkowo po skonfigurowaniu czterech sekretów repozytorium tworzy osobny podpisany APK release, weryfikuje jego podpis i dołącza SHA256SUMS.txt. Numer wersji jest generowany z numeru uruchomienia workflow (versionCode = 1000 + run_number, versionName = 0.1.run_number). Nie uruchamiać starych wydań jako nowych aktualizacji. Pierwszą instalację release po debug trzeba zwykle poprzedzić odinstalowaniem debug; może to usunąć lokalną sesję, ale nie konto ani dane w Supabase.

Utwórz klucz lokalnie na zaufanym komputerze z JDK (keytool). Nie przesyłaj klucza ani haseł w czacie. W PowerShell:

```powershell
keytool -genkeypair -v -keystore spotkania.p12 -storetype PKCS12 -keyalg RSA -keysize 3072 -validity 10000 -alias spotkania
[Convert]::ToBase64String([IO.File]::ReadAllBytes((Resolve-Path .\\spotkania.p12))) | Set-Clipboard
```

W Settings → Secrets and variables → Actions → New repository secret dodaj:

- ANDROID_KEYSTORE_BASE64 — zawartość schowka
- ANDROID_KEYSTORE_PASSWORD — hasło magazynu
- ANDROID_KEY_ALIAS — spotkania
- ANDROID_KEY_PASSWORD — hasło klucza (dla PKCS12 zazwyczaj takie samo jak magazynu)

Wyczyść schowek, przechowuj zaszyfrowaną kopię klucza i hasła poza repozytorium. Utrata klucza może uniemożliwić aktualizację już zainstalowanych aplikacji. Użyj osobnego klucza dla każdego harmonogramu. Workflow nie publikuje APK w Releases automatycznie. Przed dystrybucją sprawdzić poprawność podpisu, instalację i aktualizację na telefonie.

## Integracja mobilna i identyfikacja aplikacji

Dodano plugin @capacitor/app 8.0.0. Wersja Android zamyka kolejno aktywne okna i minimalizuje aplikację na ekranie głównym. Android/iOS odświeżają kalendarz, propozycje oraz otwarty czat po powrocie z tła lub odzyskaniu połączenia. Nie oznacza to obsługi offline ani powiadomień w tle.

Skrypt scripts/native-branding.py generuje własny niebieski kalendarz w natywnych zasobach po utworzeniu projektu. To wstępna ikona, bez nowego splash screena. Przy lokalnym budowaniu uruchom python scripts/native-branding.py android (lub ios na Macu) po poleceniu add. Na gałęzi mobilnej wykonaj npm ci przed kompilacją WWW lub natywną. 

## Dystrybucja i sprawdzanie aktualizacji Android

Aplikacja pokazuje numer swojej wersji, stan połączenia i przycisk sprawdzania aktualizacji. Automatyczne sprawdzenie następuje po uruchomieniu oraz po wznowieniu z limitem jednego sprawdzenia na 6 godzin; nie pobiera ani nie instaluje plików automatycznie. Sprawdza publiczne GitHub Releases danego repozytorium i wyłącznie stabilne wydanie z tagiem android-vMAJOR.MINOR.PATCH i odpowiednim podpisanym plikiem APK. Android weryfikuje tożsamość podpisu podczas aktualizacji. Brak internetu oznacza brak synchronizacji, nie pełny tryb offline.

Publikacja publiczna jest domyślnie wyłączona. Po testach fizycznych i skonfigurowaniu stałego podpisu ustaw w Settings → Secrets and variables → Actions → Variables zmienną ANDROID_PUBLISH_RELEASES na true. Udana kompilacja podpisanego APK na gałęzi android opublikuje wydanie z sumą SHA256; bez klucza lub zmiennej nic nie jest publikowane. Ręczne cofnięcie do starszego kodu nie zastępuje testów wersji. Nie włączać tej zmiennej dla nieprzetestowanego kodu. iOS nie korzysta z mechanizmu aktualizacji Android.

## Haptyka i lokalne przypomnienia

Wibracja potwierdzająca udany zapis odpowiedzi oraz odebrany na żywo JACKPOT; przełącznik w informacjach mobilnych zapisuje ustawienie na urządzeniu. W szczegółach dnia można ustawić, zmienić albo usunąć jedno lokalne przypomnienie z własną godziną. Uprawnienie do powiadomień jest żądane dopiero na życzenie. Powiadomienie ma neutralny tekst, działa według ustawień i ograniczeń systemu, może przyjść później i nie oznacza potwierdzenia terminu przez grupę. Przypomnienie jest lokalne dla instalacji, nie synchronizuje się między telefonami i nie jest usuwane automatycznie po zmianie odpowiedzi lub wylogowaniu. Na iOS liczba oczekujących powiadomień jest ograniczona przez system. To nie jest push z Supabase. Ekrany startowe wykorzystują własny znak w bitmapach szablonu natywnego, jeśli są obecne; Android 12+ może użyć systemowego ekranu z ikoną aplikacji.

## Eksport do kalendarza i utrata połączenia

W szczegółach dnia aplikacja tworzy plik ICS w pamięci podręcznej i otwiera natywne menu udostępniania. Wybierz cały dzień albo własną godzinę i czas trwania; daty godzinowe są zapisywane w UTC. Zdarzenie jest wstępne, bez danych innych uczestników. Import zależy od aplikacji kalendarza w telefonie; nie jest to bezpośredni zapis do systemowej bazy kalendarza ani synchronizacja dwukierunkowa. Dla otwartego formularza edycja nie jest nadpisywana przez odświeżenie danych; przy wykrytym braku połączenia blokujemy zapis dostępności i wysyłkę czatu. Nie kolejkujemy zmian i nie zapisujemy prywatnych danych offline na dysku. Po zamknięciu formularza szkic przepada.

## Ochrona sesji i regresje

Natywna aplikacja używa @aparajita/capacitor-secure-storage 8.0.1 jako adaptera Supabase Auth: Android Keystore i iOS Keychain (tylko bieżące urządzenie, bez iCloud). Starsza sesja z WebView jest przenoszona po udanym odczycie/zapisie magazynu, bez awaryjnego zapisu tokenów w localStorage. Nowa instalacja usuwa wcześniejsze dane z dedykowanego prefiksu Keychain. Nie przechowujemy PIN-u użytkownika. Strona WWW pozostaje przy standardowym adapterze Supabase. Błąd magazynu może wymagać ponownego logowania. To nie jest blokada biometryczna i nie zabezpiecza przed przejęciem odblokowanego urządzenia. Testy na fizycznych urządzeniach muszą objąć migrację sesji, odświeżanie tokenu, wylogowanie i reinstalację. CI uruchamia też cztery testy kalendarza i eksportu ICS przed kompilacją.

## Opcjonalna lokalna blokada aplikacji

Domyślnie wyłączona. W informacjach mobilnych można ją włączyć/wyłączyć po potwierdzeniu tożsamości systemowym dialogiem. Po uruchomieniu i przejściu do tła aplikacja zasłania interfejs, a użytkownik odblokowuje go biometrią lub kodem telefonu. W przypadku utraty dostępu można wylogować sesję lokalną i zalogować się ponownie kodem konta oraz PIN-em. Blokada jest warstwą interfejsu na konkretnym urządzeniu, nie nowym uwierzytelnieniem Supabase ani kryptograficznym uzależnieniem tokenu od biometrii. Nie zapewnia ochrony przed zmodyfikowaną aplikacją, root/jailbreak lub gwarantowanego ukrycia systemowego zrzutu w przełączniku zadań. Nie przechowujemy wzorców biometrycznych ani kodu telefonu. Plugin @aparajita/capacitor-biometric-auth 10.0.0, kompatybilny z Capacitor 8. Wymaga testów na fizycznych urządzeniach, w tym anulowania promptu, przejść do tła, wyłączenia blokady telefonu i wylogowania.

## Własne terminy offline

Ręcznie zapisywana kopia maksymalnie 90 dni własnych odpowiedzi (wyłącznie data i status), w tym samym natywnym szyfrowanym magazynie. Ważność 24 h; odczyt tylko przy pasującym identyfikatorze lokalnej sesji. Można ją odświeżyć lub usunąć. Przy starcie bez sieci, jeśli Supabase odzyska lokalną sesję, aplikacja pokazuje kopię zamiast pustego kalendarza. Wylogowanie usuwa kopię w ramach best effort. Bez sieci nie można zweryfikować aktualnej blokady konta, a przeterminowana sesja może wymagać połączenia. Nie przechowujemy danych innych uczestników, czatu, nazw, notatek ani miejsc. Brak kolejki zapisów i automatycznego pobierania prywatnych danych offline. Test fizyczny wymagany.

## Android — widżet wybranego terminu

Natywny AppWidgetProvider z własnym layoutem i mostem Capacitor. W ustawieniach mobilnych można poprosić launcher o przypięcie widżetu lub dodać go ręcznie. W szczegółach dnia wybierz „Pokaż tę datę w widżecie”. Widżet otwiera aplikację po dotknięciu i pokazuje wyłącznie ręcznie wybraną datę (nie stan grupy). Nie pobiera danych w tle i nie zawiera nazw ani notatek. Data jest celowo publiczna na ekranie głównym, również gdy aplikacja jest zablokowana. Można ją wyczyścić, a przy wylogowaniu aplikacja próbuje ją usunąć. Wersja iOS nie ma jeszcze WidgetKit. Przy lokalnej kompilacji Android uruchom python scripts/android-widget.py po cap add android. Ustawienia mobilne są zwijane, aby nie zajmowały stale miejsca w kalendarzu. Wymaga testu na fizycznym telefonie i launcherze.

## Izolacja kont i synchronizacja

Interfejs kalendarza jest montowany z kluczem identyfikatora zalogowanego użytkownika. Zmiana konta usuwa poprzedni stan React, czat, otwarte okna i subskrypcje; odświeżenie tokenu tego samego konta nie przebudowuje całej aplikacji. Początkowa weryfikacja aktywnego profilu poprzedza pokazanie danych grupy. Odmowa dostępu czyści lokalną kopię i widżet w trybie best effort. Żądania miesiąca mają licznik, by spóźniona odpowiedź nie nadpisała nowszego żądania. Dodatkowy test chroni logikę wspólnych terminów. Nadal wymagane są testy zmiany konta, awarii sieci, odświeżania sesji i reakcji na blokadę konta na urządzeniu.

## Kontrole przed dystrybucją

Zobacz RELEASE-CHECKLIST.md. CI weryfikuje identyfikator i wersję APK, integralność archiwum i osadzone zasoby WWW, dodaje BUILD-INFO.json, a także raportuje rzeczywiście rozwiązany lockfile i npm audit. Automatyczna publikacja wymaga pozytywnego wyniku audytu produkcyjnych zależności npm (brak high/critical); nie jest to pełny audyt bezpieczeństwa. Poprawiono także wyścigi odświeżania profili, propozycji i dostępności oraz czyszczenie kopii offline. Nadal potrzebne są testy na urządzeniach i podpisanie wersji dystrybucyjnych.

## Aktualizacja bezpieczeństwa 2026-12-13

Raport z CI wykazał pakiet tar 7.5.24, zależność pośrednią @capacitor/cli 8.6.1. Zgłoszenia obejmują wersje do 8.0.1. Uaktualniono wszystkie główne pakiety Capacitor do 8.7.1, którego CLI deklaruje tar ^8.0.2 (poprawka producenta zamiast wymuszania niezgodnej wersji przez overrides). Zachowano Node 24, JDK 21, SDK 36 i CocoaPods na iOS. Weryfikacja nowej wersji wymaga wyników CI. Audyt obejmuje teraz także zależności narzędzi kompilacji; automatyczna publikacja pozostaje zablokowana przy high/critical lub niedostępnym raporcie. Nie zmieniono produkcyjnego backendu ani gałęzi main.

## Dalsza aktualizacja narzędzi kompilacji

Po aktualizacji Capacitor i Vite audyt obu drzew zależności wykazał zero znanych podatności. Zatwierdzono dokładny lockfile wygenerowany w CI, zweryfikowany sumą SHA-256 z raportu. Kolejne kompilacje używają wyłącznie npm ci; tymczasowy eksport lockfile został usunięty. Publikacja nadal wymaga pozytywnego aktualnego audytu i konfiguracji podpisu.

## Odzyskiwanie kompilacji Gradle

Dwie kolejne próby CI nie rozwiązały zależności Maven wymaganych przez AGP 8.13.0 mimo poprawnych testów i kompilacji WWW. Tymczasowo wyłączono odtwarzanie pamięci podręcznej Gradle i dodano --refresh-dependencies przy ponowieniach. To próba diagnostyczna, nie potwierdzona jeszcze naprawa. Nie zmieniano wersji AGP ani źródeł Maven i nie wyłączano kontroli bezpieczeństwa. Po potwierdzeniu stabilnego pobierania można przywrócić cache.

## Ochrona stałego podpisu Android

Przed pierwszym wydaniem uruchom lokalnie `scripts/setup-android-signing.ps1` z JDK i GitHub CLI. Skrypt sprawdza hasło i wylicza SHA-256 publicznego certyfikatu klucza. Zapisuje odcisk jako zmienną repozytorium `ANDROID_SIGNER_SHA256`, nie sekret. Jeśli istnieje inny zatwierdzony odcisk, odmawia podmiany klucza. CI sprawdza zgodność certyfikatu APK release z tą zmienną i zapisuje odcisk w BUILD-INFO.json; brak zmiennej lub niezgodność blokują wydanie podpisanego artefaktu. Przy konfiguracji ręcznej wyeksportuj certyfikat w formacie DER poleceniem `keytool -exportcert -keystore <plik.p12> -alias spotkania -file certificate.der`, wylicz SHA-256 `Get-FileHash certificate.der -Algorithm SHA256` i ustaw zmienną. Nie zmieniaj zatwierdzonego odcisku przy zwykłej aktualizacji. Klucz i hasło przechowuj lokalnie w bezpiecznej kopii. Nadal nie włączaj publikacji przed testem aktualizacji.
