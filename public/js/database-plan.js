/** Bounded additive schema provisioning. No caller-supplied SQL, policies or defaults. */
const fail=()=>{throw Object.assign(new Error('INVALID_DATABASE_PLAN'),{status:400});};
const plain=value=>value&&typeof value==='object'&&!Array.isArray(value);
const only=(value,keys)=>plain(value)&&Object.keys(value).every(key=>keys.includes(key));
const identifier=value=>typeof value==='string'&&/^[a-z][a-z0-9_]{0,47}$/.test(value);
const types=new Set(['text','integer','boolean','numeric','timestamptz','uuid','jsonb']);
export function normalizeDatabasePlan(input){
 if(!only(input,['tables'])||!Array.isArray(input.tables)||!input.tables.length||input.tables.length>5)fail();
 const names=new Set();
 return {tables:input.tables.map(table=>{
  if(!only(table,['name','columns'])||!identifier(table.name)||!table.name.startsWith('app_')||table.name.startsWith('app_studio_')||names.has(table.name)||!Array.isArray(table.columns)||!table.columns.length||table.columns.length>12)fail();names.add(table.name);
  const columns=new Set(['id','owner_id','created_at']);
  return {name:table.name,columns:table.columns.map(column=>{
   if(!only(column,['name','type','nullable'])||!identifier(column.name)||columns.has(column.name)||!types.has(column.type)||(column.nullable!==undefined&&typeof column.nullable!=='boolean'))fail();columns.add(column.name);
   return {name:column.name,type:column.type,nullable:column.nullable===true};
  })};
 })};
}
export function databaseSQL(plan){
 const normalized=normalizeDatabasePlan(plan),q=name=>'"'+name+'"';
 const statements=['BEGIN;',"SET LOCAL statement_timeout = '5s';","SET LOCAL lock_timeout = '2s';"];
 for(const table of normalized.tables){
  const target='public.'+q(table.name);
  const columns=['id uuid PRIMARY KEY DEFAULT gen_random_uuid()','owner_id uuid NOT NULL REFERENCES auth.users(id)','created_at timestamptz NOT NULL DEFAULT now()',...table.columns.map(column=>q(column.name)+' '+column.type+(column.nullable?'':' NOT NULL'))];
  statements.push(`CREATE TABLE ${target} (${columns.join(', ')});`,`ALTER TABLE ${target} ENABLE ROW LEVEL SECURITY;`,`ALTER TABLE ${target} FORCE ROW LEVEL SECURITY;`,`REVOKE ALL ON ${target} FROM PUBLIC, anon, authenticated;`,`GRANT SELECT, INSERT, UPDATE, DELETE ON ${target} TO authenticated;`,`CREATE POLICY studio_owner_access ON ${target} FOR ALL TO authenticated USING (owner_id = (SELECT auth.uid())) WITH CHECK (owner_id = (SELECT auth.uid()));`);
 }
 statements.push('COMMIT;');return statements.join('\n');
}
