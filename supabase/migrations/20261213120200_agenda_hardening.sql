-- Impedir que list_items aponte para listas de outro utilizador
drop policy "own list items" on public.list_items;
create policy "own list items" on public.list_items for all
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (select 1 from public.lists l where l.id = list_id and l.user_id = auth.uid())
  );

-- timetable_sources só acessível via RPC security definer
revoke all on public.timetable_sources from anon, authenticated;
