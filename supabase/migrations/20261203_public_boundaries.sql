-- Defense in depth alongside existing own_* permissive policies.
-- Restrictive policies cannot be bypassed by an additional permissive policy.
alter table public.projects enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.images enable row level security;
alter table public.settings enable row level security;
create policy public_boundary_projects on public.projects as restrictive for all to public
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy public_boundary_settings on public.settings as restrictive for all to public
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy public_boundary_conversations on public.conversations as restrictive for all to public
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and (project_id is null or exists (
    select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid()
  )));
create policy public_boundary_messages on public.messages as restrictive for all to public
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and exists (
    select 1 from public.conversations c where c.id = conversation_id and c.user_id = auth.uid()
  ));
create policy public_boundary_images on public.images as restrictive for all to public
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and (project_id is null or exists (
    select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid()
  )));
