# Harmonogram spotkań — Android (prototyp)

Aplikacja pakuje lokalny build React/Vite do Capacitor 8.6.1, a nie otwiera strony GitHub Pages w zewnętrznej przeglądarce. Korzysta z istniejącej bazy Supabase, kont, RLS i Edge Functions. Wymaga internetu do synchronizacji danych. Nie dodaje migracji SQL.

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
npm run android:deps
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

Android jest generowany z przypiętych wersji Capacitor. Polecenie `android:deps` aktualizuje lokalne package.json i package-lock.json; repozytorium zachowuje na razie istniejący lockfile WWW, żeby nie zmieniać procesu deploy. Przed wersją produkcyjną należy zatwierdzić wygenerowany lockfile i natywny projekt Android, aby utrwalić zasoby, wersjonowanie i konfigurację podpisu. Nie nadpisywać lokalnych zmian automatycznie.

## Testy na telefonie

- Logowanie istniejącym kodem i PIN-em, ponowne otwarcie aplikacji, wylogowanie.
- Kalendarz, dostępność, wspólne terminy i synchronizacja z WWW.
- Czat, głosowania, profil i wybór/kadrowanie awatara.
- Panel administratora i raportowanie ostatniej aktywności (Capacitor używa localhost).
- Multimedia, JACKPOT, ukryte funkcje oraz orientacja, klawiatura i paski systemowe.
- Utrata połączenia, powrót z tła i przycisk Wstecz.

Na tym etapie nie ma powiadomień push, trwałego klucza podpisu, własnej ikony, specjalnego zachowania Wstecz ani zweryfikowanej obsługi offline. Żadna migracja bazy nie jest wymagana przez tę integrację.
