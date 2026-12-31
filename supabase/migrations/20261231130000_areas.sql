-- Áreas da vida e repetição semanal com hora (o que se repete são os hábitos)

alter table public.agenda_entries add column area text null check (length(area) <= 20);

alter table public.habits
  add column area text null check (length(area) <= 20),
  add column start_time time null,
  add column end_time time null,
  add column event boolean not null default false;

-- Um dia em que o hábito não se aplica (tirado ou mudado para outro dia)
alter table public.habit_checks add column skipped boolean not null default false;

-- Ordem, nomes, pausas e objetivos de cada área
alter table public.user_settings add column areas jsonb null;
