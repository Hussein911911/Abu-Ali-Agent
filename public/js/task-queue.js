import {uuid} from './util.js';

/** Bounded browser-tab cooperative runner, never a durable server/terminal queue. */
export function createTaskQueue({scope=()=>'',maxPending=3,maxHistory=12}={}) {
 const jobs=new Map(),listeners=new Set();
 let active=null;
 const snapshot=()=>[...jobs.values()].filter(j=>j.scope===scope())
  .map(({id,status,kind,messageId})=>({id,status,kind,messageId}));
 const notify=()=>{
  for(const fn of listeners){try{fn(snapshot());}catch{/* UI must not break scheduling. */}}
 };
 const trim=()=>{
  const terminal=[...jobs.values()].filter(j=>!['queued','running'].includes(j.status)&&j!==active);
  for(const old of terminal.slice(0,Math.max(0,terminal.length-maxHistory)))jobs.delete(old.id);
 };
 const valid=job=>!job.controller.signal.aborted&&job.scope===scope();
 // A cancelled but unsettled request still occupies the one physical runner slot.
 const canEnqueue=()=>[...jobs.values()].filter(j=>j.status==='queued').length<(active?maxPending:maxPending+1);
 async function pump(){
  if(active)return;
  const job=[...jobs.values()].find(j=>j.status==='queued'&&j.scope===scope());
  if(!job)return;
  active=job;job.status='running';notify();
  try{
   const result=await job.run({signal:job.controller.signal,valid:()=>valid(job)});
   if(valid(job)){await job.complete?.(result);job.status='done';}
   else job.status='cancelled';
  }catch{
   job.status=valid(job)?'failed':'cancelled';
   if(valid(job)){try{job.failed?.();}catch{/* No raw errors in UI/logs. */}}
  }finally{
   job.run=null;job.complete=null;job.failed=null;active=null;
   trim();notify();void pump();
  }
 }
 return {
  canEnqueue,
  enqueue({kind='analysis',messageId,run,complete,failed}){
   if(!canEnqueue())throw new Error('TASK_QUEUE_FULL');
   const id=uuid();
   jobs.set(id,{id,scope:scope(),kind:['code','reason','context','analysis'].includes(kind)?kind:'analysis',
    messageId,status:'queued',controller:new AbortController(),run,complete,failed});
   notify();queueMicrotask(()=>void pump());return id;
  },
  cancel(id){
   const job=jobs.get(id);
   if(!job||job.scope!==scope()||!['running','queued'].includes(job.status))return;
   job.controller.abort();job.status='cancelled';
   if(job!==active){job.run=null;job.complete=null;job.failed=null;}
   trim();notify();
  },
  invalidate(){
   for(const job of jobs.values()){
    job.controller.abort();
    if(['running','queued'].includes(job.status))job.status='cancelled';
    job.complete=null;job.failed=null;if(job!==active)job.run=null;
   }
   jobs.clear();notify();
  },
  subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);},
  snapshot,
 };
}
