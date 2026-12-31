# Krótka instrukcja administratora

## Dodanie nowej osoby

W Supabase otwórz **SQL Editor** i uruchom:

```sql
select * from public.issue_member_invite();
```

Otrzymasz:

- `member_code` – stały kod uczestnika, używany po aktywacji;
- `activation_code` – jednorazowy kod do pierwszego wejścia;
- `expires_at` – termin ważności zaproszenia.

Nowej osobie przekaż wyłącznie `activation_code`. Po aktywacji strona pokaże jej stały kod uczestnika.

Kod z innym terminem ważności:

```sql
select * from public.issue_member_invite(interval '7 days');
```

## Lista uczestników

```sql
select id, display_name, member_code, is_active, created_at
from public.profiles
order by display_name;
```

## Zablokowanie uczestnika

```sql
update public.profiles
set is_active = false
where member_code = 'OSOBA-XXXXXXXX';
```

Zablokowana osoba może nadal posiadać sesję Auth, ale zasady RLS nie pozwolą jej odczytywać ani zmieniać danych.

## Odblokowanie uczestnika

```sql
update public.profiles
set is_active = true
where member_code = 'OSOBA-XXXXXXXX';
```

## Usunięcie konta

Najbezpieczniej usuwać użytkownika w Supabase: **Authentication → Users**. Najpierw ustal jego `id` za pomocą zapytania z sekcji „Lista uczestników”. Profil i wszystkie jego terminy zostaną usunięte automatycznie przez `ON DELETE CASCADE`.

## Wygaszenie niewykorzystanego zaproszenia

```sql
update public.member_invites
set expires_at = now()
where member_code = 'OSOBA-XXXXXXXX' and consumed_at is null;
```


## Harmonogram pracy

Przed pierwszym zapisem grafiku uruchom w Supabase SQL Editor
`supabase/migrations/20261231010000_work_schedule.sql` (tylko raz dla wspólnej bazy WWW i Androida).
Migracja dodaje opcjonalne pole profilu i walidację, nie zmienia odpowiedzi ani triggerów spotkań.
Brak migracji nie blokuje istniejących funkcji.

Każdy aktywny uczestnik ustawia własny grafik w profilu; zapis jest widoczny dla pozostałych aktywnych uczestników.
Daty cyklu są lokalnymi datami kalendarzowymi, zmiana należy do dnia jej rozpoczęcia.
Wyjątek zastępuje zmiany rozpoczynające się tego dnia, ale nie odwołuje zmiany rozpoczętej poprzedniego dnia.
Bufory mają zakres 0–1440 minut; po zmianie przechodzącej przez północ stosowany jest większy z buforów po pracy i po nocce.
Święta (stałe i ruchome, bez automatycznego oznaczania każdej niedzieli) bazują na [Dz.U. 2025 poz. 296](https://eli.gov.pl/eli/DU/2025/296/ogl).
Automatyczne wolne w święta jest opcjonalne; wyjątek ma pierwszeństwo, cykl nadal biegnie.
Podpowiedzi to wspólne wolne przedziały co najmniej 2 h między 08:00 i 24:00, tylko gdy wszyscy mają grafik
i nikt nie odpowiedział „Nie da rady”. Całkowicie wolny dzień wymaga wolnego przez całe 24 h.
Nie są to potwierdzenia spotkań, nie uruchamiają JACKPOT-u.
