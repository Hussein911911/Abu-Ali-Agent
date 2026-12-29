import {uuid} from './util.js';

/** Bounded cooperative work in this browser tab; never a persistent server queue. */
export function createTaskQueue({scope=()=>'',maxPending=3,maxHistory=12}={}){
 const jobs=new Map(),listeners=new Set();let active=null;
 const waiting=s=>['queued','needs_input'].includes(s),live=s=>waiting(s)||s==='running';
 const snapshot=()=>[...jobs.values()].filter(j=>j.scope===scope()).map(({id,status,kind,messageId,unread})=>({id,status,kind,messageId,unread}));
 const notify=()=>{for(const fn of listeners)try{fn(snapshot());}catch{/* Presentation must not break scheduling. */}};
 const trim=()=>{const terminal=[...jobs.values()].filter(j=>!live(j.status)&&j!==active);for(const old of terminal.slice(0,Math.max(0,terminal.length-maxHistory)))jobs.delete(old.id);};
 const valid=j=>!j.controller.signal.aborted&&j.scope===scope();
 const clear=j=>{j.run=null;j.complete=null;j.failed=null;j.input=null;};
 const canEnqueue=()=>[...jobs.values()].filter(j=>waiting(j.status)).length<(active?maxPending:maxPending+1);
 async function pump(){
  if(active)return;const job=[...jobs.values()].find(j=>j.status==='queued'&&j.scope===scope());if(!job)return;
  active=job;job.status='running';notify();
  try{
   if(job.waitForInput){job.status='needs_input';return;}
   const result=await job.run({signal:job.controller.signal,valid:()=>valid(job),input:job.input});
   if(valid(job)){await job.complete?.(result);if(valid(job)){job.status='completed';job.unread=true;}else job.status='cancelled';}
   else job.status='cancelled';
  }catch(error){
   job.status=valid(job)?'failed':'cancelled';job.unread=job.status==='failed';
   if(valid(job))try{job.failed?.(error);}catch{/* No raw error details. */}
  }finally{
   if(job.status!=='needs_input')clear(job);active=null;trim();notify();void pump();
  }
 }
 return {
  canEnqueue,
  enqueue({kind='analysis',messageId,run,complete,failed,waitForInput=false}){
   if(!canEnqueue())throw new Error('TASK_QUEUE_FULL');const id=uuid();
   jobs.set(id,{id,scope:scope(),kind:['code','reason','context','analysis'].includes(kind)?kind:'analysis',messageId,status:'queued',unread:false,controller:new AbortController(),run,complete,failed,waitForInput});
   notify();queueMicrotask(()=>void pump());return id;
  },
  resume(id,input){const job=jobs.get(id);if(!job||job.scope!==scope()||job.status!=='needs_input')return false;job.input=input;job.waitForInput=false;job.status='queued';notify();queueMicrotask(()=>void pump());return true;},
  acknowledge(id){const job=jobs.get(id);if(!job||job.scope!==scope())return;job.unread=false;notify();},
  cancel(id){const job=jobs.get(id);if(!job||job.scope!==scope()||!live(job.status))return;job.controller.abort();job.status='cancelled';job.unread=false;if(job!==active)clear(job);trim();notify();},
  invalidate(){for(const job of jobs.values()){job.controller.abort();job.status='cancelled';if(job!==active)clear(job);else{job.complete=null;job.failed=null;}}jobs.clear();notify();},
  subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);},snapshot,
 };
}
