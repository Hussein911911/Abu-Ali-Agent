/** Narrow Actions surface. Never fetch logs/artifacts, return raw upstream objects or accept arbitrary paths. */
export const CI_WORKFLOW='studio-check.yml';
const bad=(code,status=400,upstreamStatus)=>Object.assign(new Error(code),{status,upstreamStatus});
const positive=n=>Number.isSafeInteger(Number(n))&&Number(n)>0;
export const ciRefOK=value=>typeof value==='string'&&value.length<=160&&/^[A-Za-z0-9][A-Za-z0-9_./-]*$/.test(value)&&!value.includes('..')&&!value.includes('//')&&!value.endsWith('/')&&!value.endsWith('.lock')&&!value.startsWith('refs/')&&!/(?:gh[pousr]_|github_pat_|gsk_|nvapi-|eyJ|(?:\d{1,3}\.){3}\d{1,3})/i.test(value);
const statuses=new Set(['queued','in_progress','completed','waiting','pending','requested']);
const conclusions=new Set(['success','failure','cancelled','skipped','timed_out','action_required','neutral','stale','startup_failure']);
const safeBranch=value=>ciRefOK(value)&&!/(?:gh[pousr]_|github_pat_|eyJ|token|secret|(?:\d{1,3}\.){3}\d{1,3})/i.test(value)?value:'[branch hidden]';
const stamp=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value)&&Number.isFinite(Date.parse(value))?value:null;
export function durationSeconds(start,end){const a=stamp(start),b=stamp(end);return a&&b?Math.max(0,Math.min(604800,Math.floor((Date.parse(b)-Date.parse(a))/1000))):null;}
export function assertCIRepo(session,repo){if(!/^[\w.-]+\/[\w.-]+$/.test(repo||'')||session.selected?.repository!==repo||!(session.repositories||[session.selected.repository]).includes(repo))throw bad('CI_REPOSITORY_NOT_SELECTED',403);}
export function ciClient({session,upstream}){return async(path,method='GET',payload)=>{
 const res=await upstream('https://api.github.com'+path,{method,headers:{Authorization:'Bearer '+session.access,Accept:'application/vnd.github+json','User-Agent':'Abu-Ali-Studio','Content-Type':'application/json'},...(payload?{body:JSON.stringify(payload)}:{})},20000,'CONNECTOR');
 if(!res.ok){await res.body?.cancel();throw bad(res.status===403?'CI_ACTIONS_PERMISSION_REQUIRED':res.status===404?'CI_WORKFLOW_OR_RUN_NOT_FOUND':res.status===429?'CI_RATE_LIMITED':res.status===422?'CI_DISPATCH_NOT_SUPPORTED':'CI_GITHUB_UNAVAILABLE',res.status===403||res.status===404||res.status===429||res.status===422?res.status:502,res.status);}
 if(res.status===204)return {};
 try{return await res.json();}catch{throw bad('CI_INVALID_RESPONSE',502);}
};}
function safeRun(run,repo){
 if(!positive(run.id))return null;
 return {id:Number(run.id),status:statuses.has(run.status)?run.status:'unknown',conclusion:conclusions.has(run.conclusion)?run.conclusion:null,branch:safeBranch(run.head_branch),commit:/^[a-f0-9]{40}$/.test(run.head_sha||'')?run.head_sha:null,createdAt:stamp(run.created_at),durationSeconds:durationSeconds(run.run_started_at,run.status==='completed'?run.updated_at:null),url:`https://github.com/${repo}/actions/runs/${Number(run.id)}`};
}
export async function inspectCI({session,repo,runId,upstream}){
 assertCIRepo(session,repo);const gh=ciClient({session,upstream}),prefix='/repos/'+repo;
 if(runId!==null&&runId!==undefined){
  if(!positive(runId))throw bad('CI_INVALID_RUN');
  const run=await gh(prefix+'/actions/runs/'+Number(runId));
  if(run.path!=='.github/workflows/'+CI_WORKFLOW||run.repository?.full_name!==repo)throw bad('CI_RUN_SCOPE_DENIED',403);
  const result=await gh(prefix+'/actions/runs/'+Number(runId)+'/jobs?per_page=10&filter=latest');
  if(!Array.isArray(result.jobs))throw bad('CI_INVALID_RESPONSE',502);
  const known=new Map([['Checkout','Checkout'],['Node','Node'],['Install dependencies','Install dependencies'],['TypeScript','TypeScript'],['Build','Build'],['Unit tests','Unit tests'],['Set up job','Set up job'],['Complete job','Complete job']]);
  return {run:safeRun(run,repo),jobs:result.jobs.slice(0,10).map((job,i)=>({number:i+1,status:statuses.has(job.status)?job.status:'unknown',conclusion:conclusions.has(job.conclusion)?job.conclusion:null,durationSeconds:durationSeconds(job.started_at,job.completed_at),steps:(job.steps||[]).slice(0,25).map((step,index)=>({number:index+1,label:known.get(step.name)||'Step '+(index+1),status:statuses.has(step.status)?step.status:'unknown',conclusion:conclusions.has(step.conclusion)?step.conclusion:null,durationSeconds:durationSeconds(step.started_at,step.completed_at)}))}))};
 }
 const result=await gh(prefix+'/actions/workflows/'+CI_WORKFLOW+'/runs?per_page=5');
 if(!Array.isArray(result.workflow_runs))throw bad('CI_INVALID_RESPONSE',502);
 return {workflow:CI_WORKFLOW,runs:result.workflow_runs.filter(run=>run.path==='.github/workflows/'+CI_WORKFLOW&&run.repository?.full_name===repo).slice(0,5).map(run=>safeRun(run,repo)).filter(Boolean)};
}
/** Revalidated at prepare/confirm/execute; dispatch itself takes a branch ref, not an atomic SHA. */
export async function validateCIDispatch({session,op,upstream}){
 assertCIRepo(session,op.repo);const gh=ciClient({session,upstream}),prefix='/repos/'+op.repo;
 const workflow=await gh(prefix+'/actions/workflows/'+CI_WORKFLOW);
 if(workflow.path!=='.github/workflows/'+CI_WORKFLOW||workflow.state!=='active')throw bad('CI_WORKFLOW_NOT_ACTIVE',409);
 const ref=await gh(prefix+'/git/ref/heads/'+op.ref.split('/').map(encodeURIComponent).join('/'));
 if(ref.ref!=='refs/heads/'+op.ref||!/^[a-f0-9]{40}$/.test(ref.object?.sha||''))throw bad('CI_BRANCH_NOT_FOUND',409);
 if(op.sha&&op.sha!==ref.object.sha)throw bad('CI_BRANCH_CHANGED_RECONFIRM',409);
 return {sha:ref.object.sha};
}
