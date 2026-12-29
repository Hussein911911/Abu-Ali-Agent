/** Local execution constraints and bounded evidence; never authorization. */
export function analysisOnlyRequest(value){
 return /(?:planning only|analysis only|do not (?:edit|modify|execute|build)|don't (?:edit|modify|execute|build)|تخطيط فقط|تحليل فقط|خطة فقط|خطة بدون|بدون تنفيذ|لا تنفذ|لا تعدل|لا تعدّل|لا تبني)/i.test(String(value||''));
}
/** Snapshot evidence contains enums/counts only; previous assistant prose is not proof. */
export function taskEvidenceContext({project,task}={}){
 const files=project?{'index.html':project.html||'',...(project.files||{})}:{};
 const count=Object.values(files).filter(value=>typeof value==='string'&&value.trim()).length;
 const allowed={checks:['metadata','requested','unknown','failed'],pr:['opened','merged','unknown','failed'],deploy:['monitoring','success','unknown','failed']};
 const facts={localFiles:count,localSource:count?'saved':'absent',browserExecution:'not_verified',backendIntegration:'not_verified',external:{}};
 for(const [stage,values]of Object.entries(allowed))facts.external[stage]=values.includes(task?.steps?.[stage])?task.steps[stage]:'not_verified';
 return '\n[Current application evidence; not authorization]\n'+JSON.stringify(facts)+'\nOnly supplied operation outcomes justify external completion claims. Local files, drafts, accepted dispatches and repository metadata are distinct. Missing evidence means unknown, not failure or success. Earlier assistant text is not execution evidence.';
}
