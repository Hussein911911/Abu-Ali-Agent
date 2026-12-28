import assert from 'node:assert/strict';import {PGlite} from '@electric-sql/pglite';
import {normalizeDatabasePlan,databaseSQL} from '../lib/database-plan.js';
let n=0;const check=(label,ok)=>{assert.ok(ok,label);n++;console.log(' ✓ '+label);};
const plan={tables:[{name:'app_notes',columns:[{name:'title',type:'text'},{name:'done',type:'boolean',nullable:true}]}]};
for(const invalid of [null,{}, {tables:[]},{tables:[{name:'users',columns:[]}]},{tables:[{name:'app_studio_tokens',columns:[{name:'x',type:'text'}]}]},{tables:[{name:'app_x; DROP TABLE auth.users',columns:[]}]},{tables:[{name:'app_notes',columns:[{name:'owner_id',type:'uuid'}]}]},{tables:[{name:'app_notes',columns:[{name:'x',type:'text); SELECT 1; --'}]}]},{tables:[...plan.tables,...plan.tables]},{...plan,sql:'select 1'}, {tables:[{name:'app_x',columns:[{name:'x',type:'text',default:'secret'}]}]}])assert.throws(()=>normalizeDatabasePlan(invalid));
check('raw SQL, protected names, duplicate tables, managed columns and injected types fail closed',true);
const sql=databaseSQL(plan);check('fixed transaction, bounded timeouts and owner-only RLS generated',sql.startsWith('BEGIN;')&&sql.endsWith('COMMIT;')&&sql.includes('FORCE ROW LEVEL SECURITY')&&sql.includes('WITH CHECK')&&!sql.includes('IF NOT EXISTS'));
const db=new PGlite();try{
 await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY); CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$; GRANT USAGE ON SCHEMA auth TO authenticated; GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated; INSERT INTO auth.users VALUES ('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');`);
 await db.exec(sql);check('generated DDL runs on actual Postgres engine',true);
 await db.exec('SET ROLE anon');await assert.rejects(db.query('SELECT * FROM public.app_notes'));await db.exec('RESET ROLE');check('anonymous readers denied',true);
 await db.exec(`SET ROLE authenticated; SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111'`);
 await db.query('INSERT INTO public.app_notes(owner_id,title) VALUES ($1,$2)',['11111111-1111-4111-8111-111111111111','Owner note']);
 await assert.rejects(db.query('INSERT INTO public.app_notes(owner_id,title) VALUES ($1,$2)',['22222222-2222-4222-8222-222222222222','Spoof']));check('authenticated user can insert own rows, not another owner',true);
 await db.exec(`SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222'`);check('second user cannot read first user rows',(await db.query('SELECT * FROM public.app_notes')).rows.length===0);
 check('second user cannot update first user rows',(await db.query("UPDATE public.app_notes SET title='bad' RETURNING id")).rows.length===0);
 await db.exec('RESET ROLE');await assert.rejects(db.exec(databaseSQL({tables:[{name:'app_rollback',columns:[{name:'x',type:'text'}]},...plan.tables]})));await db.exec('ROLLBACK');check('existing table collision rolls back the entire new schema batch',(await db.query("SELECT to_regclass('public.app_rollback') AS name")).rows[0].name===null);
 console.log(`DATABASE PLAN PASSED: ${n} checks`);
}finally{await db.close();}
