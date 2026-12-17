/** Real PostgreSQL (PGlite) regression tests; no production DB credentials or data. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
const migration = fs.readFileSync('supabase/migrations/20261204_schema_rls_reconciliation.sql', 'utf8');
let count=0;
const check=(name,ok)=>{assert.ok(ok,name);count++;console.log('  ✓',name);};
const A='11111111-1111-4111-8111-111111111111', B='22222222-2222-4222-8222-222222222222';
const P='33333333-3333-4333-8333-333333333333', C='44444444-4444-4444-8444-444444444444';
const versions=fs.readdirSync('supabase/migrations').filter(f=>f.endsWith('.sql')).sort().map(f=>f.split('_')[0]);
check('migration versions are unique and workspace migration sorts last', new Set(versions).size===versions.length && versions.at(-1)==='20261208');
const db=new PGlite();
await db.exec(`
CREATE ROLE anon NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE authenticated NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated,anon;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated,anon;
CREATE SCHEMA storage;
CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text,name text);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1] $$;
GRANT USAGE ON SCHEMA storage TO authenticated,anon;
GRANT SELECT,INSERT,UPDATE,DELETE ON storage.objects TO authenticated;
INSERT INTO auth.users VALUES('${A}'),('${B}');
`);
// Historical pgcrypto extension is hosted by Supabase. PGlite has the core UUID
// generator but not that optional extension; skip only the historical CREATE EXTENSION.
await db.exec(fs.readFileSync('supabase/migrations/0001_studio_init.sql','utf8').replace('create extension if not exists pgcrypto;',''));
await db.exec(fs.readFileSync('supabase/migrations/0002_project_files.sql','utf8'));
await db.exec(fs.readFileSync('supabase/migrations/20261203_public_boundaries.sql','utf8'));
await db.exec(`
INSERT INTO public.projects(id,user_id,name,html,files) VALUES('${P}','${A}','Keep project','<h1>Keep</h1>','{"a.js":"keep()"}');
INSERT INTO public.conversations(id,user_id,project_id,title) VALUES('${C}','${A}','${P}','Keep chat');
INSERT INTO public.messages(user_id,conversation_id,role,content) VALUES('${A}','${C}','user','Keep message');
INSERT INTO public.settings(user_id,key,value) VALUES('${A}','app','{"connectors":{"profiles":[{"id":"cp-old","secrets":{"token":"test-never-audit"}}],"bindings":{"chat":["cp-old"]}},"handoffs":{"chat":{"parentProjectId":"parent"}},"memories":[{"text":"Keep memory"}]}');
GRANT TRUNCATE,TRIGGER,REFERENCES ON ALL TABLES IN SCHEMA public TO anon,authenticated;
`);
const original=(await db.query('SELECT value FROM public.settings')).rows[0].value;
let result=await db.exec(migration);
const inventory=result.at(-1).rows;
check('all seven expected tables exist with RLS enabled', inventory.length===7 && inventory.every(r=>r.table_exists&&r.rowsecurity&&r.all_tables_present_and_rls_enabled));
await db.exec(fs.readFileSync('supabase/migrations/20261206_workspaces_cloudflare.sql','utf8'));
await db.exec(fs.readFileSync('supabase/migrations/20261208_chat_workspace_fence.sql','utf8'));
const uploadBlock=fs.readFileSync('public/js/sync.js','utf8').match(/const COLUMNS = \{([\s\S]*?)\n\};/)[1];
for (const match of uploadBlock.matchAll(/(\w+): \[([^\]]+)\]/g)) {
  const fields=[...match[2].matchAll(/'([^']+)'/g)].map(m=>m[1]);
  const actual=(await db.query(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='${match[1]}'`)).rows.map(r=>r.column_name);
  check(`all ${match[1]} upload fields exist in reconciled schema`,['user_id',...fields].every(f=>actual.includes(f)));
}
check('existing project data preserved', (await db.query(`SELECT html,files FROM public.projects WHERE id='${P}'`)).rows[0].html==='<h1>Keep</h1>');
check('JSON connectors, bindings, handoffs, memory and keys preserved exactly', JSON.stringify((await db.query('SELECT value FROM public.settings')).rows[0].value)===JSON.stringify(original));
check('no fabricated historical audit entries', (await db.query('SELECT count(*)::int AS n FROM public.audit_logs')).rows[0].n===0);
await db.exec(migration);
check('complete reconciliation safely reruns', (await db.query('SELECT count(*)::int AS n FROM public.projects')).rows[0].n===1);
const asUser=async(uid,sql)=>{
  await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','${uid}',false)`);
  try{return await db.query(sql);}finally{await db.exec('RESET ROLE');}
};
const rejected=async(uid,sql)=>{
  try{await asUser(uid,sql);return false;}catch(e){return ['42501','23503','40001'].includes(e.code);}
};
check('owner can read own projects after grants repaired', (await asUser(A,'SELECT * FROM public.projects')).rows.length===1);
check('other user cannot read projects or settings', (await asUser(B,'SELECT * FROM public.projects')).rows.length===0 && (await asUser(B,'SELECT * FROM public.settings')).rows.length===0);
check('other user cannot update own tenant IDs onto another row', (await asUser(B,`UPDATE public.projects SET user_id='${B}' WHERE id='${P}' RETURNING id`)).rows.length===0);
check('other user cannot delete parent row', (await asUser(B,`DELETE FROM public.projects WHERE id='${P}' RETURNING id`)).rows.length===0);
check('forged user_id inserts rejected', await rejected(B,`INSERT INTO public.projects(user_id) VALUES('${A}')`));
check('cross-user conversation/project references rejected', await rejected(B,`INSERT INTO public.conversations(user_id,project_id) VALUES('${B}','${P}')`));
check('cross-user message/conversation references rejected', await rejected(B,`INSERT INTO public.messages(user_id,conversation_id,role) VALUES('${B}','${C}','user')`));
check('cross-user image/project references rejected', await rejected(B,`INSERT INTO public.images(user_id,project_id) VALUES('${B}','${P}')`));
check('authenticated user cannot TRUNCATE through RLS', await rejected(A,'TRUNCATE public.projects CASCADE'));
await db.exec('SET ROLE anon');
let anonDenied=false;try{await db.exec('TRUNCATE public.projects CASCADE');}catch(e){anonDenied=e.code==='42501';}finally{await db.exec('RESET ROLE');}
check('anonymous user cannot TRUNCATE',anonDenied);
const updated=await asUser(A,`SELECT * FROM public.studio_update_project_if_version('${P}',1,'<h1>Updated</h1>','{"a.js":"keep()"}')`);
check('CAS update increments version', Number(updated.rows[0].version)===2);
check('stale CAS update rejected without overwrite', await rejected(A,`SELECT * FROM public.studio_update_project_if_version('${P}',1,'stale','{}')`));
check('CAS does not reveal foreign project existence', await rejected(B,`SELECT * FROM public.studio_update_project_if_version('${P}',2,'foreign','{}')`));
await asUser(A,`UPDATE public.settings SET value=value||'{"changed":"test-never-audit"}'::jsonb WHERE key='app'`);
const audit=(await asUser(A,'SELECT * FROM public.audit_logs')).rows;
check('audit records owner-scoped metadata only', audit.length===2 && !JSON.stringify(audit).includes('test-never-audit') && !JSON.stringify(audit).includes('Updated'));
check('other user cannot read audit entries', (await asUser(B,'SELECT * FROM public.audit_logs')).rows.length===0);
check('audit cannot be forged by client', await rejected(A,`INSERT INTO public.audit_logs(user_id,table_name,operation) VALUES('${A}','projects','INSERT')`));
check('audit cannot be modified by client', await rejected(A,`UPDATE public.audit_logs SET operation='DELETE'`));
check('audit cannot be deleted by client', await rejected(A,'DELETE FROM public.audit_logs'));
await asUser(A,`INSERT INTO public.settings(user_id,key,value) VALUES('${A}','workspace-rules-fixture','{"workspaces":{"primary":{"rules":"A ONLY"},"secondary":{"rules":"A SECONDARY"}}}')`);
check('workspace rules JSON persists for owning authenticated user',(await asUser(A,"SELECT value->'workspaces'->'primary'->>'rules' AS rules FROM public.settings WHERE key='workspace-rules-fixture'")).rows[0].rules==='A ONLY');
check('another user cannot read workspace rules',(await asUser(B,"SELECT value FROM public.settings WHERE key='workspace-rules-fixture'")).rows.length===0);
check('another user cannot overwrite workspace rules',(await asUser(B,"UPDATE public.settings SET value='{}' WHERE key='workspace-rules-fixture' RETURNING user_id")).rows.length===0);
check('forged owner on rules insert is rejected',await rejected(B,`INSERT INTO public.settings(user_id,key,value) VALUES('${A}','forged-rules','{}')`));
await asUser(B,`INSERT INTO public.settings(user_id,key,value) VALUES('${B}','workspace-rules-fixture','{"workspaces":{"primary":{"rules":"B ONLY"}}}')`);
check('identical workspace id is isolated by user_id',(await asUser(B,"SELECT value->'workspaces'->'primary'->>'rules' AS rules FROM public.settings WHERE key='workspace-rules-fixture'")).rows[0].rules==='B ONLY');
await asUser(B,"DELETE FROM public.settings WHERE key='workspace-rules-fixture'");
await asUser(A,"DELETE FROM public.settings WHERE key='workspace-rules-fixture'");
await asUser(A,`INSERT INTO public.profiles(user_id,display_name) VALUES('${A}','Owner')`);
check('new profiles enforce tenant isolation', (await asUser(B,'SELECT * FROM public.profiles')).rows.length===0);
// A permissive policy must never defeat the restrictive tenant fence.
await db.exec('CREATE POLICY test_accidental_public_access ON public.projects FOR SELECT TO authenticated USING(true)');
check('extra permissive policy cannot expose foreign rows', (await asUser(B,'SELECT * FROM public.projects')).rows.length===0);
await db.exec('DROP POLICY test_accidental_public_access ON public.projects');
// Privileged jobs bypass RLS, but still cannot create cross-tenant FK references.
let compositeRejected=false;
try{await db.exec(`INSERT INTO public.conversations(user_id,project_id) VALUES('${B}','${P}')`);}catch(e){compositeRejected=e.code==='23503';}
check('composite FK protects even privileged inserts',compositeRejected);
await asUser(A,`INSERT INTO storage.objects(bucket_id,name) VALUES('studio-images','${A}/image.png')`);
check('storage folder isolation retained', (await asUser(B,'SELECT * FROM storage.objects')).rows.length===0);
check('storage object cannot move into another user folder',await rejected(A,`UPDATE storage.objects SET name='${B}/stolen.png'`));
await asUser(A,`DELETE FROM public.projects WHERE id='${P}'`);
check('project deletion keeps child chat and clears only project_id', (await asUser(A,`SELECT project_id,user_id FROM public.conversations WHERE id='${C}'`)).rows[0].project_id===null);
check('project deletion preserves child tenant identity',(await asUser(A,`SELECT user_id FROM public.conversations WHERE id='${C}'`)).rows[0].user_id===A);
await db.exec(`DELETE FROM auth.users WHERE id='${A}'`);
check('account deletion cascades do not fail through audit trigger', (await db.query(`SELECT count(*)::int n FROM public.audit_logs WHERE user_id='${A}'`)).rows[0].n===0);
await db.exec('CREATE TABLE public.extra_tenant_table(id uuid,user_id uuid)');
result=await db.exec(migration);
check('verification includes unanticipated tenant tables', result.at(-1).rows.some(r=>r.table_name==='extra_tenant_table'&&r.rowsecurity));
await db.exec('CREATE TABLE public.unowned_extension_table(id int)');
let safeAbort=false;
try{await db.exec(migration);}catch(e){safeAbort=e.message.includes('Manual ownership review');await db.exec('ROLLBACK');}
check('unexpected ownerless tables abort safely instead of guessing ownership',safeAbort);
check('script does not contain destructive table/data deletion', !/\b(?:DROP TABLE|TRUNCATE TABLE|DELETE FROM public\.)/i.test(migration));
await db.close();
// Also bootstrap with no historical migrations: standalone means standalone.
const fresh=new PGlite();
await fresh.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY); CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT null::uuid $$; CREATE SCHEMA storage; CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]); CREATE TABLE storage.objects(bucket_id text,name text); CREATE FUNCTION storage.foldername(text) RETURNS text[] LANGUAGE sql AS $$ SELECT ARRAY[]::text[] $$;`);
const bootstrap=await fresh.exec(migration);
check('standalone script bootstraps all tables on empty public schema',bootstrap.at(-1).rows.length===7 && bootstrap.at(-1).rows.every(r=>r.rowsecurity));
await fresh.exec(migration);
check('empty-database bootstrap also reruns',true);
await fresh.exec('ALTER TABLE public.images DROP COLUMN model');
await fresh.exec(migration);
check('missing optional columns are added on an existing table', (await fresh.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='images' AND column_name='model'")).rows.length===1);
await fresh.exec('ALTER TABLE public.profiles ALTER COLUMN avatar_url TYPE integer USING null::integer');
let typeAbort=false;
try{await fresh.exec(migration);}catch(e){typeAbort=e.message.includes('Incompatible type');await fresh.exec('ROLLBACK');}
check('existing incompatible types abort without destructive conversion',typeAbort);
await fresh.close();
console.log(`SCHEMA AUDIT PASSED: ${count} PostgreSQL checks`);
