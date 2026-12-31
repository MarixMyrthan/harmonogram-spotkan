-- Optional work schedule, shared with the existing private active-member group.
-- No availability rows or meeting-event triggers are changed.
begin;

alter table public.profiles
  add column if not exists work_schedule jsonb;

create or replace function public.valid_work_schedule(p_schedule jsonb)
returns boolean
language plpgsql
immutable
set search_path = pg_catalog
as $$
declare
  v_key text;
  v_day jsonb;
  v_shift jsonb;
  v_override jsonb;
  v_days jsonb;
  v_kind text;
  v_overrides integer;
begin
  if p_schedule is null then return true; end if;
  if jsonb_typeof(p_schedule) is distinct from 'object'
    or octet_length(p_schedule::text) > 400000
    or p_schedule->'version' is distinct from '1'::jsonb
    or jsonb_typeof(p_schedule->'startDay') is distinct from 'string'
    or p_schedule->>'startDay' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    or (p_schedule->>'startDay')::date < date '1900-01-01'
    or to_char((p_schedule->>'startDay')::date, 'YYYY-MM-DD') <> p_schedule->>'startDay'
    or jsonb_typeof(p_schedule->'holidaysOff') is distinct from 'boolean'
    or jsonb_typeof(p_schedule->'days') is distinct from 'array'
    or jsonb_typeof(p_schedule->'overrides') is distinct from 'object'
  then return false; end if;

  foreach v_key in array array['before','after','nightAfter'] loop
    if jsonb_typeof(p_schedule->v_key) is distinct from 'number'
      or p_schedule->>v_key !~ '^[0-9]+$'
      or (p_schedule->>v_key)::numeric not between 0 and 1440
    then return false; end if;
  end loop;

  if jsonb_array_length(p_schedule->'days') not between 1 and 366 then return false; end if;
  v_days := p_schedule->'days';

  select count(*) into v_overrides from jsonb_each(p_schedule->'overrides');
  if v_overrides > 1000 then return false; end if;
  for v_key, v_override in select key, value from jsonb_each(p_schedule->'overrides') loop
    if v_key !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or v_key::date < date '1900-01-01'
      or to_char(v_key::date, 'YYYY-MM-DD') <> v_key
      or jsonb_typeof(v_override) is distinct from 'object'
      or jsonb_typeof(v_override->'kind') is distinct from 'string'
      or jsonb_typeof(v_override->'shifts') is distinct from 'array'
    then return false; end if;
    v_kind := v_override->>'kind';
    if not ((v_kind = 'modified' and jsonb_array_length(v_override->'shifts') > 0)
      or (v_kind in ('free','leave') and jsonb_array_length(v_override->'shifts') = 0))
    then return false; end if;
    v_days := v_days || jsonb_build_array(v_override->'shifts');
  end loop;

  for v_day in select value from jsonb_array_elements(v_days) loop
    if jsonb_typeof(v_day) is distinct from 'array' then return false; end if;
    if jsonb_array_length(v_day) > 4 then return false; end if;
    for v_shift in select value from jsonb_array_elements(v_day) loop
      if jsonb_typeof(v_shift) is distinct from 'object'
        or jsonb_typeof(v_shift->'start') is distinct from 'number'
        or v_shift->>'start' !~ '^[0-9]+$'
        or (v_shift->>'start')::numeric not between 0 and 1439
        or jsonb_typeof(v_shift->'duration') is distinct from 'number'
        or v_shift->>'duration' !~ '^[0-9]+$'
        or (v_shift->>'duration')::numeric not between 1 and 1440
        or jsonb_typeof(v_shift->'kind') is distinct from 'string'
        or v_shift->>'kind' not in ('work','duty')
      then return false; end if;
    end loop;
  end loop;
  return true;
exception when others then
  return false;
end;
$$;

revoke all on function public.valid_work_schedule(jsonb) from public, anon;
grant execute on function public.valid_work_schedule(jsonb) to authenticated, service_role;
alter table public.profiles drop constraint if exists profiles_work_schedule_check;
alter table public.profiles add constraint profiles_work_schedule_check
  check (public.valid_work_schedule(work_schedule));

-- Existing RLS rules still enforce active member + own profile for writes;
-- existing SELECT and Realtime publication cover the added column.
grant update (work_schedule) on public.profiles to authenticated;
comment on column public.profiles.work_schedule is
  'Optional repeating civil-date work cycle, time buffers and per-date overrides. Shared only with active members; never a meeting RSVP.';
notify pgrst, 'reload schema';
commit;
