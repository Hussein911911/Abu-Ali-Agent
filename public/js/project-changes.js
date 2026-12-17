import {state} from './store.js';
import {scrub} from './security.js';
import {redactSecrets} from './connectors.js';
// Display-only snapshots: never persisted, never a claim about git's working tree.
export function displayCode(value,limit=200000){if(!value)return '';return scrub(redactSecrets(String(value||'').slice(0,limit),state.settings.connectors?.profiles||[]),[...Object.values(state.settings.keys||{}),state.settings.github?.token,state.session?.access_token,state.session?.refresh_token],limit).replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g,'[IP masked]').replace(/(?:\b(?:[a-f\d]{1,4}:){2,}[a-f\d:]*\b|::(?:[a-f\d]{0,4}:)*[a-f\d]{1,4}\b)/gi,'[IP masked]');}
export function lineChange(before,after){
 const a=!before?[]:before.split('\n'),b=!after?[]:after.split('\n');let start=0,end=0;
 while(start<a.length&&start<b.length&&a[start]===b[start])start++;
 while(end<a.length-start&&end<b.length-start&&a[a.length-1-end]===b[b.length-1-end])end++;
 return {added:b.length-start-end,removed:a.length-start-end,before:a.slice(start,a.length-end).join('\n'),after:b.slice(start,b.length-end).join('\n')};
}
export function changedFiles(base,current){return [...new Set([...Object.keys(base),...Object.keys(current)])].sort().filter(name=>!Object.hasOwn(base,name)||!Object.hasOwn(current,name)||base[name]!==current[name]).map(name=>({name,kind:!Object.hasOwn(base,name)?'added':!Object.hasOwn(current,name)?'deleted':'modified',...lineChange(base[name],current[name])}));}
