-- Ginásio: lista de exercícios, igual para todos. A app só lê.
-- Os dados entram com supabase/seeds/exercises.sql.
create table public.exercises (
  id text primary key,
  name_pt text null,
  name_en text null,
  equipment text not null check (equipment in ('maq','cabo','livre','corpo','outro')),
  muscles text[] not null check (cardinality(muscles) > 0),
  helpers text[] not null default '{}',
  steps_en text[] not null default '{}',
  steps_es text[] not null default '{}',
  -- Animação no Open Exercises Dataset (media/<id>.webp).
  media text null,
  check (name_pt is not null or name_en is not null)
);
alter table public.exercises enable row level security;
revoke all on public.exercises from anon, authenticated;
grant select on public.exercises to authenticated;
create policy "read exercises" on public.exercises for select to authenticated using (true);
