-- Shared rolling horizon for work calendars and schedule-based suggestions.
create table public.work_schedule_settings (
  id smallint primary key default 1 check (id = 1),
  days_ahead integer not null default 365 check (days_ahead between 1 and 3650),
  updated_at timestamptz not null default now()
);

alter table public.work_schedule_settings enable row level security;
revoke all on table public.work_schedule_settings from public, anon, authenticated;
grant select on table public.work_schedule_settings to authenticated;
grant update (days_ahead) on table public.work_schedule_settings to authenticated;

create policy "Active members can read the schedule horizon"
  on public.work_schedule_settings for select to authenticated
  using ((select public.is_active_member()));

create policy "Active admins can change the schedule horizon"
  on public.work_schedule_settings for update to authenticated
  using ((select public.is_active_member()) and (select public.is_admin_user()))
  with check ((select public.is_active_member()) and (select public.is_admin_user()));

create trigger work_schedule_settings_updated_at
  before update on public.work_schedule_settings
  for each row execute function public.set_updated_at();

insert into public.work_schedule_settings default values;
alter publication supabase_realtime add table public.work_schedule_settings;
