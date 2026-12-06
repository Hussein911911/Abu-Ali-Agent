-- Abu Ali Studio: standalone, additive schema/RLS reconciliation (2026-12-03).
-- Review docs/SUPABASE_AUDIT.md and take a backup first. Run the WHOLE file in SQL Editor.
-- Targets Supabase PostgreSQL 15+; no application rows or settings JSON are migrated/deleted.
-- Existing JSON connectors, bindings, handoffs and memories remain authoritative.
-- Existing incompatible types, null owners, keys or unexpected ownerless public tables abort
-- this transaction for manual review, instead of coercing data or guessing ownership.
-- Future tables still need migrations/RLS; this is not a DDL event trigger.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';

DO $$
DECLARE r record;
BEGIN
  IF current_setting('server_version_num')::int < 150000 THEN
    RAISE EXCEPTION 'Requires PostgreSQL 15+ for column-specific ON DELETE SET NULL';
  END IF;
  FOR r IN SELECT c.oid, c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
           WHERE n.nspname='public' AND c.relkind IN ('r','p') LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid=r.oid AND attname='user_id'
                   AND atttypid='uuid'::regtype AND NOT attisdropped) THEN
      RAISE EXCEPTION 'Manual ownership review required for public.% (uuid user_id missing)', r.relname;
    END IF;
  END LOOP;
END $$;

-- Schema bootstrap plus additive repair of missing columns; no renames or casts.

CREATE TABLE IF NOT EXISTS public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null default 'Untitled site',
  html text not null default '',
  github_repo text,
  github_pages_url text,
  files jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1
);
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid();
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS name text DEFAULT 'Untitled site';
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS html text DEFAULT '';
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS github_repo text;
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS github_pages_url text;
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS files jsonb DEFAULT '{}'::jsonb;
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS version bigint DEFAULT 1;

CREATE TABLE IF NOT EXISTS public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New chat',
  mode text not null default 'chat',
  project_id uuid references public.projects(id) on delete set null,
  provider text,
  model text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1
);
ALTER TABLE public.conversations ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid();
ALTER TABLE public.conversations ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE public.conversations ADD COLUMN IF NOT EXISTS title text DEFAULT 'New chat';
ALTER TABLE public.conversations ADD COLUMN IF NOT EXISTS mode text DEFAULT 'chat';
ALTER TABLE public.conversations ADD COLUMN IF NOT EXISTS project_id uuid;
ALTER TABLE public.conversations ADD COLUMN IF NOT EXISTS provider text;
ALTER TABLE public.conversations ADD COLUMN IF NOT EXISTS model text;
ALTER TABLE public.conversations ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();
ALTER TABLE public.conversations ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
ALTER TABLE public.conversations ADD COLUMN IF NOT EXISTS version bigint DEFAULT 1;

CREATE TABLE IF NOT EXISTS public.messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  role text not null check (role in ('user','assistant','system')),
  content text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1
);
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid();
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS conversation_id uuid;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS role text;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS content text DEFAULT '';
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS version bigint DEFAULT 1;

CREATE TABLE IF NOT EXISTS public.images (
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
  updated_at timestamptz not null default now(),
  version bigint not null default 1
);
ALTER TABLE public.images ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid();
ALTER TABLE public.images ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE public.images ADD COLUMN IF NOT EXISTS prompt text DEFAULT '';
ALTER TABLE public.images ADD COLUMN IF NOT EXISTS url text;
ALTER TABLE public.images ADD COLUMN IF NOT EXISTS storage_path text;
ALTER TABLE public.images ADD COLUMN IF NOT EXISTS width integer;
ALTER TABLE public.images ADD COLUMN IF NOT EXISTS height integer;
ALTER TABLE public.images ADD COLUMN IF NOT EXISTS model text;
ALTER TABLE public.images ADD COLUMN IF NOT EXISTS seed bigint;
ALTER TABLE public.images ADD COLUMN IF NOT EXISTS project_id uuid;
ALTER TABLE public.images ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();
ALTER TABLE public.images ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
ALTER TABLE public.images ADD COLUMN IF NOT EXISTS version bigint DEFAULT 1;

CREATE TABLE IF NOT EXISTS public.settings (
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null,
  value jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, key),
  version bigint not null default 1
);
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS key text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS value jsonb;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS version bigint DEFAULT 1;

CREATE TABLE IF NOT EXISTS public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 1
);
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS display_name text DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar_url text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS version bigint DEFAULT 1;

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  actor_user_id uuid,
  table_name text not null,
  row_id uuid,
  operation text not null,
  old_version bigint,
  new_version bigint,
  created_at timestamptz not null default now()
);
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid();
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS actor_user_id uuid;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS table_name text;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS row_id uuid;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS operation text;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS old_version bigint;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS new_version bigint;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();

-- Refuse mismatched existing column types. ADD IF NOT EXISTS never silently repairs types.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('projects', 'id', 'uuid'),
    ('projects', 'user_id', 'uuid'),
    ('projects', 'name', 'text'),
    ('projects', 'html', 'text'),
    ('projects', 'github_repo', 'text'),
    ('projects', 'github_pages_url', 'text'),
    ('projects', 'files', 'jsonb'),
    ('projects', 'created_at', 'timestamptz'),
    ('projects', 'updated_at', 'timestamptz'),
    ('projects', 'version', 'bigint'),
    ('conversations', 'id', 'uuid'),
    ('conversations', 'user_id', 'uuid'),
    ('conversations', 'title', 'text'),
    ('conversations', 'mode', 'text'),
    ('conversations', 'project_id', 'uuid'),
    ('conversations', 'provider', 'text'),
    ('conversations', 'model', 'text'),
    ('conversations', 'created_at', 'timestamptz'),
    ('conversations', 'updated_at', 'timestamptz'),
    ('conversations', 'version', 'bigint'),
    ('messages', 'id', 'uuid'),
    ('messages', 'user_id', 'uuid'),
    ('messages', 'conversation_id', 'uuid'),
    ('messages', 'role', 'text'),
    ('messages', 'content', 'text'),
    ('messages', 'created_at', 'timestamptz'),
    ('messages', 'updated_at', 'timestamptz'),
    ('messages', 'version', 'bigint'),
    ('images', 'id', 'uuid'),
    ('images', 'user_id', 'uuid'),
    ('images', 'prompt', 'text'),
    ('images', 'url', 'text'),
    ('images', 'storage_path', 'text'),
    ('images', 'width', 'integer'),
    ('images', 'height', 'integer'),
    ('images', 'model', 'text'),
    ('images', 'seed', 'bigint'),
    ('images', 'project_id', 'uuid'),
    ('images', 'created_at', 'timestamptz'),
    ('images', 'updated_at', 'timestamptz'),
    ('images', 'version', 'bigint'),
    ('settings', 'user_id', 'uuid'),
    ('settings', 'key', 'text'),
    ('settings', 'value', 'jsonb'),
    ('settings', 'updated_at', 'timestamptz'),
    ('settings', 'version', 'bigint'),
    ('profiles', 'user_id', 'uuid'),
    ('profiles', 'display_name', 'text'),
    ('profiles', 'avatar_url', 'text'),
    ('profiles', 'created_at', 'timestamptz'),
    ('profiles', 'updated_at', 'timestamptz'),
    ('profiles', 'version', 'bigint'),
    ('audit_logs', 'id', 'uuid'),
    ('audit_logs', 'user_id', 'uuid'),
    ('audit_logs', 'actor_user_id', 'uuid'),
    ('audit_logs', 'table_name', 'text'),
    ('audit_logs', 'row_id', 'uuid'),
    ('audit_logs', 'operation', 'text'),
    ('audit_logs', 'old_version', 'bigint'),
    ('audit_logs', 'new_version', 'bigint'),
    ('audit_logs', 'created_at', 'timestamptz')
  ) AS expected(table_name,column_name,data_type) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public.'||r.table_name)
      AND attname=r.column_name AND atttypid=to_regtype(r.data_type) AND NOT attisdropped) THEN
      RAISE EXCEPTION 'Incompatible type: public.%.% expected %; no data converted', r.table_name,r.column_name,r.data_type;
    END IF;
  END LOOP;
END $$;

ALTER TABLE public.projects ALTER COLUMN id SET NOT NULL;
ALTER TABLE public.projects ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.projects ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE public.projects ALTER COLUMN name SET NOT NULL;
ALTER TABLE public.projects ALTER COLUMN name SET DEFAULT 'Untitled site';
ALTER TABLE public.projects ALTER COLUMN html SET NOT NULL;
ALTER TABLE public.projects ALTER COLUMN html SET DEFAULT '';
ALTER TABLE public.projects ALTER COLUMN files SET NOT NULL;
ALTER TABLE public.projects ALTER COLUMN files SET DEFAULT '{}'::jsonb;
ALTER TABLE public.projects ALTER COLUMN created_at SET NOT NULL;
ALTER TABLE public.projects ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE public.projects ALTER COLUMN updated_at SET NOT NULL;
ALTER TABLE public.projects ALTER COLUMN updated_at SET DEFAULT now();
ALTER TABLE public.projects ALTER COLUMN version SET NOT NULL;
ALTER TABLE public.projects ALTER COLUMN version SET DEFAULT 1;
ALTER TABLE public.conversations ALTER COLUMN id SET NOT NULL;
ALTER TABLE public.conversations ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.conversations ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE public.conversations ALTER COLUMN title SET NOT NULL;
ALTER TABLE public.conversations ALTER COLUMN title SET DEFAULT 'New chat';
ALTER TABLE public.conversations ALTER COLUMN mode SET NOT NULL;
ALTER TABLE public.conversations ALTER COLUMN mode SET DEFAULT 'chat';
ALTER TABLE public.conversations ALTER COLUMN created_at SET NOT NULL;
ALTER TABLE public.conversations ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE public.conversations ALTER COLUMN updated_at SET NOT NULL;
ALTER TABLE public.conversations ALTER COLUMN updated_at SET DEFAULT now();
ALTER TABLE public.conversations ALTER COLUMN version SET NOT NULL;
ALTER TABLE public.conversations ALTER COLUMN version SET DEFAULT 1;
ALTER TABLE public.messages ALTER COLUMN id SET NOT NULL;
ALTER TABLE public.messages ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.messages ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE public.messages ALTER COLUMN conversation_id SET NOT NULL;
ALTER TABLE public.messages ALTER COLUMN role SET NOT NULL;
ALTER TABLE public.messages ALTER COLUMN content SET NOT NULL;
ALTER TABLE public.messages ALTER COLUMN content SET DEFAULT '';
ALTER TABLE public.messages ALTER COLUMN created_at SET NOT NULL;
ALTER TABLE public.messages ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE public.messages ALTER COLUMN updated_at SET NOT NULL;
ALTER TABLE public.messages ALTER COLUMN updated_at SET DEFAULT now();
ALTER TABLE public.messages ALTER COLUMN version SET NOT NULL;
ALTER TABLE public.messages ALTER COLUMN version SET DEFAULT 1;
ALTER TABLE public.images ALTER COLUMN id SET NOT NULL;
ALTER TABLE public.images ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.images ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE public.images ALTER COLUMN prompt SET NOT NULL;
ALTER TABLE public.images ALTER COLUMN prompt SET DEFAULT '';
ALTER TABLE public.images ALTER COLUMN created_at SET NOT NULL;
ALTER TABLE public.images ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE public.images ALTER COLUMN updated_at SET NOT NULL;
ALTER TABLE public.images ALTER COLUMN updated_at SET DEFAULT now();
ALTER TABLE public.images ALTER COLUMN version SET NOT NULL;
ALTER TABLE public.images ALTER COLUMN version SET DEFAULT 1;
ALTER TABLE public.settings ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE public.settings ALTER COLUMN key SET NOT NULL;
ALTER TABLE public.settings ALTER COLUMN updated_at SET NOT NULL;
ALTER TABLE public.settings ALTER COLUMN updated_at SET DEFAULT now();
ALTER TABLE public.settings ALTER COLUMN version SET NOT NULL;
ALTER TABLE public.settings ALTER COLUMN version SET DEFAULT 1;
ALTER TABLE public.profiles ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE public.profiles ALTER COLUMN display_name SET NOT NULL;
ALTER TABLE public.profiles ALTER COLUMN display_name SET DEFAULT '';
ALTER TABLE public.profiles ALTER COLUMN created_at SET NOT NULL;
ALTER TABLE public.profiles ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE public.profiles ALTER COLUMN updated_at SET NOT NULL;
ALTER TABLE public.profiles ALTER COLUMN updated_at SET DEFAULT now();
ALTER TABLE public.profiles ALTER COLUMN version SET NOT NULL;
ALTER TABLE public.profiles ALTER COLUMN version SET DEFAULT 1;
ALTER TABLE public.audit_logs ALTER COLUMN id SET NOT NULL;
ALTER TABLE public.audit_logs ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.audit_logs ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE public.audit_logs ALTER COLUMN table_name SET NOT NULL;
ALTER TABLE public.audit_logs ALTER COLUMN operation SET NOT NULL;
ALTER TABLE public.audit_logs ALTER COLUMN created_at SET NOT NULL;
ALTER TABLE public.audit_logs ALTER COLUMN created_at SET DEFAULT now();

-- Restore/verify primary keys without inventing IDs or replacing an existing key.
DO $$
DECLARE r record; actual smallint[]; expected smallint[];
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('projects','id'), ('conversations','id'), ('messages','id'), ('images','id'),
    ('settings','user_id,key'), ('profiles','user_id'), ('audit_logs','id')
  ) AS keys(table_name,cols) LOOP
    SELECT array_agg(a.attnum ORDER BY x.ordinality) INTO expected
    FROM unnest(string_to_array(r.cols,',')) WITH ORDINALITY x(col,ordinality)
    JOIN pg_attribute a ON a.attrelid=to_regclass('public.'||r.table_name) AND a.attname=x.col;
    SELECT conkey INTO actual FROM pg_constraint WHERE conrelid=to_regclass('public.'||r.table_name) AND contype='p';
    IF actual IS NULL THEN
      EXECUTE format('ALTER TABLE public.%I ADD PRIMARY KEY (%s)',r.table_name,r.cols);
    ELSIF actual <> expected THEN
      RAISE EXCEPTION 'Incompatible primary key on public.%',r.table_name;
    END IF;
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS studio_projects_tenant_id_idx ON public.projects(user_id,id);
CREATE UNIQUE INDEX IF NOT EXISTS studio_conversations_tenant_id_idx ON public.conversations(user_id,id);
CREATE INDEX IF NOT EXISTS projects_user_idx ON public.projects(user_id,updated_at DESC);
CREATE INDEX IF NOT EXISTS conversations_user_idx ON public.conversations(user_id,updated_at DESC);
CREATE INDEX IF NOT EXISTS messages_conversation_idx ON public.messages(conversation_id,created_at);
CREATE INDEX IF NOT EXISTS images_user_idx ON public.images(user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS studio_messages_user_updated_idx ON public.messages(user_id,updated_at,id);
CREATE INDEX IF NOT EXISTS studio_conversations_project_idx ON public.conversations(project_id) WHERE project_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS studio_images_project_idx ON public.images(project_id) WHERE project_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS studio_audit_user_created_idx ON public.audit_logs(user_id,created_at DESC);

-- Foreign keys: matching constraints are retained, missing ones added NOT VALID.
-- NOT VALID preserves historical rows but enforces all subsequent inserts/key changes.
-- Review/validate flagged legacy rows separately; do not delete them to pass this migration.
DO $$
DECLARE r record; child smallint[]; parent smallint[];
BEGIN
  FOR r IN SELECT * FROM (VALUES

    ('projects', 'user_id', 'auth.users', 'id', 'c', 'CASCADE', 'projects_user_id_fkey'),
    ('conversations', 'user_id', 'auth.users', 'id', 'c', 'CASCADE', 'conversations_user_id_fkey'),
    ('messages', 'user_id', 'auth.users', 'id', 'c', 'CASCADE', 'messages_user_id_fkey'),
    ('images', 'user_id', 'auth.users', 'id', 'c', 'CASCADE', 'images_user_id_fkey'),
    ('settings', 'user_id', 'auth.users', 'id', 'c', 'CASCADE', 'settings_user_id_fkey'),
    ('profiles', 'user_id', 'auth.users', 'id', 'c', 'CASCADE', 'profiles_user_id_fkey'),
    ('audit_logs', 'user_id', 'auth.users', 'id', 'c', 'CASCADE', 'audit_logs_user_id_fkey'),
    ('conversations', 'project_id', 'public.projects', 'id', 'n', 'SET NULL', 'conversations_project_id_fkey'),
    ('messages', 'conversation_id', 'public.conversations', 'id', 'c', 'CASCADE', 'messages_conversation_id_fkey'),
    ('images', 'project_id', 'public.projects', 'id', 'n', 'SET NULL', 'images_project_id_fkey'),
    ('conversations', 'user_id,project_id', 'public.projects', 'user_id,id', 'n', 'SET NULL (project_id)', 'studio_conversations_tenant_project_fk'),
    ('messages', 'user_id,conversation_id', 'public.conversations', 'user_id,id', 'c', 'CASCADE', 'studio_messages_tenant_conversation_fk'),
    ('images', 'user_id,project_id', 'public.projects', 'user_id,id', 'n', 'SET NULL (project_id)', 'studio_images_tenant_project_fk')

  ) AS fks(table_name,cols,parent_table,parent_cols,delete_code,delete_clause,constraint_name) LOOP
    SELECT array_agg(a.attnum ORDER BY x.ordinality) INTO child
      FROM unnest(string_to_array(r.cols,',')) WITH ORDINALITY x(col,ordinality)
      JOIN pg_attribute a ON a.attrelid=to_regclass('public.'||r.table_name) AND a.attname=x.col;
    SELECT array_agg(a.attnum ORDER BY x.ordinality) INTO parent
      FROM unnest(string_to_array(r.parent_cols,',')) WITH ORDINALITY x(col,ordinality)
      JOIN pg_attribute a ON a.attrelid=to_regclass(r.parent_table) AND a.attname=x.col;
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.'||r.table_name)
      AND contype='f' AND conkey=child AND (confrelid<>to_regclass(r.parent_table) OR confkey<>parent OR confdeltype::text<>r.delete_code)) THEN
      RAISE EXCEPTION 'Conflicting foreign key on public.% (%)',r.table_name,r.cols;
    END IF;
    IF r.delete_clause='SET NULL (project_id)' AND EXISTS (
      SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.'||r.table_name)
        AND contype='f' AND conkey=child AND confrelid=to_regclass(r.parent_table)
        AND confdelsetcols IS DISTINCT FROM ARRAY[(SELECT attnum FROM pg_attribute
          WHERE attrelid=to_regclass('public.'||r.table_name) AND attname='project_id')]::smallint[]
    ) THEN
      RAISE EXCEPTION 'Composite FK must null project_id only on public.%',r.table_name;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.'||r.table_name)
      AND contype='f' AND conkey=child AND confrelid=to_regclass(r.parent_table) AND confkey=parent AND confdeltype::text=r.delete_code) THEN
      EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%s) REFERENCES %s (%s) ON DELETE %s NOT VALID',
        r.table_name,r.constraint_name,r.cols,r.parent_table,r.parent_cols,r.delete_clause);
    END IF;
  END LOOP;
END $$;

-- Preserve historical invalid rows; constrain new writes. No JSON-shape rewrite:
-- settings.value may contain existing application versions and credential opt-ins.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.messages'::regclass AND conname='messages_role_check') THEN
    ALTER TABLE public.messages ADD CONSTRAINT messages_role_check CHECK (role IN ('user','assistant','system')) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.audit_logs'::regclass AND conname='studio_audit_operation_check') THEN
    ALTER TABLE public.audit_logs ADD CONSTRAINT studio_audit_operation_check CHECK (operation IN ('INSERT','UPDATE','DELETE')) NOT VALID;
  END IF;
END $$;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['projects','conversations','messages','images','settings','profiles'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.'||t) AND conname='studio_positive_version') THEN
      EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT studio_positive_version CHECK (version>0) NOT VALID',t);
    END IF;
  END LOOP;
END $$;

-- Lock function resolution, preserve existing updated_at trigger names.
CREATE OR REPLACE FUNCTION public.set_updated_at() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END $$;
CREATE OR REPLACE FUNCTION public.studio_bump_version() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP='INSERT' THEN NEW.version := 1;
  ELSE NEW.version := OLD.version + 1; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.studio_bump_version() FROM PUBLIC,anon,authenticated;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['projects','conversations','messages','images','settings','profiles'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I','trg_'||t||'_updated',t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()','trg_'||t||'_updated',t);
    EXECUTE format('DROP TRIGGER IF EXISTS studio_version ON public.%I',t);
    EXECUTE format('CREATE TRIGGER studio_version BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.studio_bump_version()',t);
  END LOOP;
END $$;

-- RLS enabled explicitly for every known table, then for all other public base tables.
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Authenticated CRUD + mandatory restrictive owner fence. Extra permissive policies
-- cannot OR around this fence. Unknown tenant tables get a fence, not new grants.
DO $$
DECLARE r record; t text; action text;
BEGIN
  FOR r IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
           WHERE n.nspname='public' AND c.relkind IN ('r','p') LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',r.relname);
    EXECUTE format('DROP POLICY IF EXISTS studio_tenant_fence ON public.%I',r.relname);
    EXECUTE format('CREATE POLICY studio_tenant_fence ON public.%I AS RESTRICTIVE FOR ALL TO PUBLIC USING ((SELECT auth.uid())=user_id) WITH CHECK ((SELECT auth.uid())=user_id)',r.relname);
    -- RLS does NOT protect TRUNCATE. Revoke table-level bypass-capable privileges.
    EXECUTE format('REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.%I FROM PUBLIC,anon,authenticated',r.relname);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['projects','conversations','messages','images','settings','profiles','audit_logs'] LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC,anon,authenticated',t);
    IF t='audit_logs' THEN
      EXECUTE 'GRANT SELECT ON TABLE public.audit_logs TO authenticated';
    ELSE
      EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE public.%I TO authenticated',t);
    END IF;
    FOREACH action IN ARRAY ARRAY['select','insert','update','delete'] LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I','own_'||t||'_'||action,t);
      IF t='audit_logs' AND action<>'select' THEN
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.audit_logs','studio_audit_deny_'||action);
        IF action='insert' THEN
          EXECUTE 'CREATE POLICY studio_audit_deny_insert ON public.audit_logs AS RESTRICTIVE FOR INSERT TO PUBLIC WITH CHECK (false)';
        ELSE
          EXECUTE format('CREATE POLICY %I ON public.audit_logs AS RESTRICTIVE FOR %s TO PUBLIC USING (false)','studio_audit_deny_'||action,action);
        END IF;
      ELSIF action='select' OR action='delete' THEN
        EXECUTE format('CREATE POLICY %I ON public.%I FOR %s TO authenticated USING ((SELECT auth.uid())=user_id)','own_'||t||'_'||action,t,action);
      ELSIF action='insert' THEN
        EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid())=user_id)','own_'||t||'_'||action,t);
      ELSE
        EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING ((SELECT auth.uid())=user_id) WITH CHECK ((SELECT auth.uid())=user_id)','own_'||t||'_'||action,t);
      END IF;
    END LOOP;
  END LOOP;
END $$;
GRANT USAGE ON SCHEMA public TO authenticated;

-- Reconcile the previous boundary migration idempotently. Parent ownership is
-- checked in RLS as well as by composite FKs (including writes by trusted jobs).
DROP POLICY IF EXISTS public_boundary_projects ON public.projects;
CREATE POLICY public_boundary_projects ON public.projects AS RESTRICTIVE FOR ALL TO PUBLIC
  USING (auth.uid()=user_id) WITH CHECK (auth.uid()=user_id);
DROP POLICY IF EXISTS public_boundary_settings ON public.settings;
CREATE POLICY public_boundary_settings ON public.settings AS RESTRICTIVE FOR ALL TO PUBLIC
  USING (auth.uid()=user_id) WITH CHECK (auth.uid()=user_id);
DROP POLICY IF EXISTS public_boundary_conversations ON public.conversations;
CREATE POLICY public_boundary_conversations ON public.conversations AS RESTRICTIVE FOR ALL TO PUBLIC
  USING (auth.uid()=user_id) WITH CHECK (auth.uid()=user_id AND
    (project_id IS NULL OR EXISTS (SELECT 1 FROM public.projects p WHERE p.id=project_id AND p.user_id=auth.uid())));
DROP POLICY IF EXISTS public_boundary_messages ON public.messages;
CREATE POLICY public_boundary_messages ON public.messages AS RESTRICTIVE FOR ALL TO PUBLIC
  USING (auth.uid()=user_id) WITH CHECK (auth.uid()=user_id AND
    EXISTS (SELECT 1 FROM public.conversations c WHERE c.id=conversation_id AND c.user_id=auth.uid()));
DROP POLICY IF EXISTS public_boundary_images ON public.images;
CREATE POLICY public_boundary_images ON public.images AS RESTRICTIVE FOR ALL TO PUBLIC
  USING (auth.uid()=user_id) WITH CHECK (auth.uid()=user_id AND
    (project_id IS NULL OR EXISTS (SELECT 1 FROM public.projects p WHERE p.id=project_id AND p.user_id=auth.uid())));

-- Minimal append-only audit: NO row JSON, names, prompts, files, settings, keys,
-- endpoints, Authorization headers, or error bodies are copied into audit_logs.
CREATE OR REPLACE FUNCTION public.studio_record_audit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE owner_id uuid; row_uuid uuid; before_version bigint; after_version bigint;
BEGIN
  IF TG_OP='DELETE' THEN
    owner_id := OLD.user_id; before_version := OLD.version;
    IF TG_TABLE_NAME<>'settings' AND TG_TABLE_NAME<>'profiles' THEN row_uuid:=OLD.id; END IF;
  ELSE
    owner_id := NEW.user_id; after_version := NEW.version;
    IF TG_OP='UPDATE' THEN before_version:=OLD.version; END IF;
    IF TG_TABLE_NAME<>'settings' AND TG_TABLE_NAME<>'profiles' THEN row_uuid:=NEW.id; END IF;
  END IF;
  -- Account deletion cascades must not be blocked by inserting new orphan audit rows.
  IF EXISTS (SELECT 1 FROM auth.users WHERE id=owner_id) THEN
    INSERT INTO public.audit_logs(user_id,actor_user_id,table_name,row_id,operation,old_version,new_version)
    VALUES(owner_id,auth.uid(),TG_TABLE_NAME,row_uuid,TG_OP,before_version,after_version);
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.studio_record_audit() FROM PUBLIC,anon,authenticated;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['projects','conversations','messages','images','settings','profiles'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS studio_audit ON public.%I',t);
    EXECUTE format('CREATE TRIGGER studio_audit AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.studio_record_audit()',t);
  END LOOP;
END $$;

-- Optional compare-and-swap project update. Existing sync remains last-write-wins;
-- merely adding version columns does NOT retrofit CAS into the existing JS client.
CREATE OR REPLACE FUNCTION public.studio_update_project_if_version(
  p_id uuid, p_expected_version bigint, p_html text, p_files jsonb
) RETURNS public.projects LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE updated public.projects;
BEGIN
  IF p_expected_version IS NULL OR p_expected_version<1 OR p_html IS NULL OR p_files IS NULL THEN
    RAISE EXCEPTION 'Invalid project update' USING ERRCODE='22023';
  END IF;
  UPDATE public.projects SET html=p_html,files=p_files
    WHERE id=p_id AND user_id=(SELECT auth.uid()) AND version=p_expected_version
    RETURNING * INTO updated;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Version conflict or inaccessible project' USING ERRCODE='40001';
  END IF;
  RETURN updated;
END $$;
REVOKE ALL ON FUNCTION public.studio_update_project_if_version(uuid,bigint,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.studio_update_project_if_version(uuid,bigint,text,jsonb) TO authenticated;

-- Private Storage configuration and owner-folder access. Does not touch other buckets.
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('studio-images','studio-images',false,20971520,ARRAY['image/jpeg','image/png','image/webp','image/gif'])
ON CONFLICT(id) DO UPDATE SET public=false;
DROP POLICY IF EXISTS studio_images_read ON storage.objects;
CREATE POLICY studio_images_read ON storage.objects FOR SELECT TO authenticated
  USING(bucket_id='studio-images' AND (storage.foldername(name))[1]=auth.uid()::text);
DROP POLICY IF EXISTS studio_images_insert ON storage.objects;
CREATE POLICY studio_images_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK(bucket_id='studio-images' AND (storage.foldername(name))[1]=auth.uid()::text);
DROP POLICY IF EXISTS studio_images_update ON storage.objects;
CREATE POLICY studio_images_update ON storage.objects FOR UPDATE TO authenticated
  USING(bucket_id='studio-images' AND (storage.foldername(name))[1]=auth.uid()::text)
  WITH CHECK(bucket_id='studio-images' AND (storage.foldername(name))[1]=auth.uid()::text);
DROP POLICY IF EXISTS studio_images_delete ON storage.objects;
CREATE POLICY studio_images_delete ON storage.objects FOR DELETE TO authenticated
  USING(bucket_id='studio-images' AND (storage.foldername(name))[1]=auth.uid()::text);
DROP POLICY IF EXISTS studio_images_tenant_fence ON storage.objects;
CREATE POLICY studio_images_tenant_fence ON storage.objects AS RESTRICTIVE FOR ALL TO PUBLIC
  USING(bucket_id<>'studio-images' OR (storage.foldername(name))[1]=auth.uid()::text)
  WITH CHECK(bucket_id<>'studio-images' OR (storage.foldername(name))[1]=auth.uid()::text);

NOTIFY pgrst, 'reload schema';
COMMIT;

-- FINAL VERIFICATION: expected tables (including missing ones) plus EVERY public
-- base/partitioned table. Every row must have table_exists=true and rowsecurity=true.
-- This includes unknown tables; does not falsely pass by listing only expected names.
WITH expected(table_name) AS (VALUES ('profiles'),('projects'),('conversations'),('messages'),('images'),('settings'),('audit_logs')),
actual AS (
  SELECT c.oid,c.relname::text AS table_name,c.relrowsecurity AS rowsecurity
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relkind IN ('r','p')
), inventory AS (
  SELECT coalesce(e.table_name,a.table_name) AS table_name,a.oid,a.oid IS NOT NULL AS table_exists,
         coalesce(a.rowsecurity,false) AS rowsecurity
  FROM expected e FULL JOIN actual a USING(table_name)
)
SELECT i.table_name,i.table_exists,i.rowsecurity,
       bool_and(i.table_exists AND i.rowsecurity) OVER () AS all_tables_present_and_rls_enabled,
       (SELECT count(*) FROM pg_policies p WHERE p.schemaname='public' AND p.tablename=i.table_name) AS policy_count,
       (SELECT count(*) FROM pg_constraint k WHERE k.conrelid=i.oid AND NOT k.convalidated) AS constraints_needing_validation
FROM inventory i ORDER BY i.table_name;
