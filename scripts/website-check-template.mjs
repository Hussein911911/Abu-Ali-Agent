import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {spawnSync} from 'node:child_process';
const workflow=fs.readFileSync('public/templates/studio-check.yml','utf8');let count=0;const check=(name,ok)=>{assert.ok(ok,name);count++;console.log(' ✓ '+name);};
check('website template is manual-only without secrets, arbitrary inputs or deploy',workflow.includes('workflow_dispatch:')&&!/pull_request_target|^  (?:push|pull_request|schedule):|secrets[.:]|inputs:|npm publish|wrangler|workflow_run:/m.test(workflow));
check('runner is least privilege, bounded and checkout credentials are not persisted',workflow.includes('contents: read')&&workflow.includes('timeout-minutes: 15')&&workflow.includes('persist-credentials: false')&&!/write-all|contents: write/.test(workflow));
check('actions use immutable full commit pins', [...workflow.matchAll(/uses: ([^\s]+)/g)].every(m=>/@[a-f0-9]{40}$/.test(m[1])));
check('npm install requires lockfile and test command is non-watch test:ci',workflow.includes('package-lock.json')&&workflow.includes('npm ci')&&workflow.includes('npm run test:ci')&&workflow.includes('no automated test suite was run')&&!workflow.includes('npm test --if-present'));
const code=workflow.split("node --input-type=module <<'NODE'\n")[1]?.split('\n          NODE')[0]?.split('\n').map(line=>line.replace(/^ {10}/,'')).join('\n');assert.ok(code);
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'site-template-'));
function run(files={}){for(const file of fs.readdirSync(temp))fs.rmSync(path.join(temp,file),{recursive:true,force:true});for(const [file,body]of Object.entries(files)){const p=path.join(temp,file);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,body);}return spawnSync(process.execPath,['--input-type=module','-e',code],{cwd:temp,encoding:'utf8',timeout:5000});}
try{
 const html='<!DOCTYPE html><html lang="ar"><head><title>Restaurant</title></head><body>Menu</body></html>';
 check('complete static restaurant entry passes real validation',run({'index.html':html}).status===0);
 check('compiled dist entry passes',run({'dist/index.html':html}).status===0);
 check('compiled build entry passes',run({'build/index.html':html}).status===0);
 check('missing static output fails rather than claiming SSR deployment works',run({'package.json':'{}'}).status!==0);
 check('incomplete generated HTML fails',run({'index.html':'<!DOCTYPE html><html><body>cut'}).status!==0);
 check('oversized entry fails bounded check',run({'index.html':html+' '.repeat(2_000_001)}).status!==0);
 run();fs.symlinkSync('/etc/hosts',path.join(temp,'index.html'));check('symlink entry is not treated as a website',spawnSync(process.execPath,['--input-type=module','-e',code],{cwd:temp,encoding:'utf8'}).status!==0);
}finally{fs.rmSync(temp,{recursive:true,force:true});}
console.log(`WEBSITE CHECK TEMPLATE PASSED: ${count} checks`);
