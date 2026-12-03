-- Abu Ali Studio — initial schema (applied to project hqrprutdylqjjhceprxk on 2026-12-03)
-- Single-user personal studio: every row is owned by its auth user; RLS isolates data.

create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null default 'Untitled site',
  html text not null default '',
  github_repo text,
  github_pages_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New chat',
  mode text not null default 'chat',
  project_id uuid references public.projects(id) on delete set null,
  provider text,
  model text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  role text not null check (role in ('user','assistant','system')),
  content text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.images (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  prompt text not null default '',
  url text,
  storage_path text,
  width integer,
  height integer,
  model text,
  seed bigint,
  project_id uuid references public.projects(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.settings (
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null,
  value jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

create index if not exists messages_conversation_idx on public.messages(conversation_id, created_at);
create index if not exists conversations_user_idx on public.conversations(user_id, updated_at desc);
create index if not exists projects_user_idx on public.projects(user_id, updated_at desc);
create index if not exists images_user_idx on public.images(user_id, created_at desc);

drop trigger if exists trg_projects_updated on public.projects;
create trigger trg_projects_updated before update on public.projects for each row execute function public.set_updated_at();
drop trigger if exists trg_conversations_updated on public.conversations;
create trigger trg_conversations_updated before update on public.conversations for each row execute function public.set_updated_at();
drop trigger if exists trg_messages_updated on public.messages;
create trigger trg_messages_updated before update on public.messages for each row execute function public.set_updated_at();
drop trigger if exists trg_images_updated on public.images;
create trigger trg_images_updated before update on public.images for each row execute function public.set_updated_at();
drop trigger if exists trg_settings_updated on public.settings;
create trigger trg_settings_updated before update on public.settings for each row execute function public.set_updated_at();

alter table public.projects enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.images enable row level security;
alter table public.settings enable row level security;

drop policy if exists own_projects_select on public.projects;
create policy own_projects_select on public.projects for select using (auth.uid() = user_id);
drop policy if exists own_projects_insert on public.projects;
create policy own_projects_insert on public.projects for insert with check (auth.uid() = user_id);
drop policy if exists own_projects_update on public.projects;
create policy own_projects_update on public.projects for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists own_projects_delete on public.projects;
create policy own_projects_delete on public.projects for delete using (auth.uid() = user_id);

drop policy if exists own_conversations_select on public.conversations;
create policy own_conversations_select on public.conversations for select using (auth.uid() = user_id);
drop policy if exists own_conversations_insert on public.conversations;
create policy own_conversations_insert on public.conversations for insert with check (auth.uid() = user_id);
drop policy if exists own_conversations_update on public.conversations;
create policy own_conversations_update on public.conversations for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists own_conversations_delete on public.conversations;
create policy own_conversations_delete on public.conversations for delete using (auth.uid() = user_id);

drop policy if exists own_messages_select on public.messages;
create policy own_messages_select on public.messages for select using (auth.uid() = user_id);
drop policy if exists own_messages_insert on public.messages;
create policy own_messages_insert on public.messages for insert with check (auth.uid() = user_id);
drop policy if exists own_messages_update on public.messages;
create policy own_messages_update on public.messages for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists own_messages_delete on public.messages;
create policy own_messages_delete on public.messages for delete using (auth.uid() = user_id);

drop policy if exists own_images_select on public.images;
create policy own_images_select on public.images for select using (auth.uid() = user_id);
drop policy if exists own_images_insert on public.images;
create policy own_images_insert on public.images for insert with check (auth.uid() = user_id);
drop policy if exists own_images_update on public.images;
create policy own_images_update on public.images for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists own_images_delete on public.images;
create policy own_images_delete on public.images for delete using (auth.uid() = user_id);

drop policy if exists own_settings_select on public.settings;
create policy own_settings_select on public.settings for select using (auth.uid() = user_id);
drop policy if exists own_settings_insert on public.settings;
create policy own_settings_insert on public.settings for insert with check (auth.uid() = user_id);
drop policy if exists own_settings_update on public.settings;
create policy own_settings_update on public.settings for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists own_settings_delete on public.settings;
create policy own_settings_delete on public.settings for delete using (auth.uid() = user_id);

-- Private storage bucket for generated images (per-user folders).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('studio-images', 'studio-images', false, 20971520, array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do nothing;

drop policy if exists studio_images_read on storage.objects;
create policy studio_images_read on storage.objects for select to authenticated
using (bucket_id = 'studio-images' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists studio_images_insert on storage.objects;
create policy studio_images_insert on storage.objects for insert to authenticated
with check (bucket_id = 'studio-images' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists studio_images_update on storage.objects;
create policy studio_images_update on storage.objects for update to authenticated
using (bucket_id = 'studio-images' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists studio_images_delete on storage.objects;
create policy studio_images_delete on storage.objects for delete to authenticated
using (bucket_id = 'studio-images' and (storage.foldername(name))[1] = auth.uid()::text);
