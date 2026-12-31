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

Zasięg widoczności ustawia administrator po migracji `supabase/migrations/20261231031412_work_schedule_range.sql`.
Domyślnie kalendarz pokazuje zmiany do 365 dni naprzód włącznie.

Każdy uczestnik ustawia cykl w swoim profilu. Dla każdego dnia wybiera „Dniówka”, „Popołudniówka” lub „Nocka”
i wpisuje początek oraz koniec zmiany. „Wolne” nie wymaga godzin. Nocka pojawia się tylko w dniu rozpoczęcia.
W kalendarzu D oznacza dniówkę, P popołudniówkę, N nockę, a W wolne.
Po otwarciu dnia pod datą widać własną zmianę z godzinami w nawiasie. Zmiany pozostałych uczestników można rozwinąć.
Terminy spotkań nadal wynikają z ręcznych odpowiedzi. Grafik jest wyłącznie informacyjny.

Wolne w święta jest opcjonalne. Wyjątki mają pierwszeństwo i nie przesuwają cyklu.
Święta stałe i ruchome bazują na [Dz.U. 2025 poz. 296](https://eli.gov.pl/eli/DU/2025/296/ogl).

Dla zgodności z wcześniejszymi aplikacjami grafik zachowuje dotychczasowy format JSON.
Nowe wpisy zawierają dodatkowe pole `shiftType`. Dla starszych zmian aplikacja dobiera nazwę na podstawie godzin.
