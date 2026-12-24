import assert from 'node:assert/strict';
import fs from 'node:fs';
const css=fs.readFileSync('src/studio-design-system.css','utf8');
const blocks=[css.split(':root {')[1].split('\n}')[0],css.split(':root[data-theme="light"] {')[1].split('\n}')[0]];
const luminance=hex=>{const c=hex.slice(1).match(/../g).map(n=>parseInt(n,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return c[0]*.2126+c[1]*.7152+c[2]*.0722;};
let count=0;
for(const [index,block]of blocks.entries()){
 const tokens=Object.fromEntries([...block.matchAll(/--studio-([\w-]+):\s*(#[\da-f]{6})(?=\s*;)/gi)].map(m=>[m[1],m[2]]));
 for(const foreground of ['text','muted','faint','accent','success','danger'])for(const background of ['canvas','surface','raised','code']){
  const a=luminance(tokens[foreground]),b=luminance(tokens[background]),ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);assert.ok(ratio>=4.5,`${index?'light':'dark'} ${foreground}/${background}: ${ratio}`);count++;
 }
 const a=luminance(tokens.accent),b=luminance(tokens['on-accent']);assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5);count++;
}
assert.match(css,/@media\(prefers-reduced-motion:reduce\)/);assert.match(css,/\.msg\.is-entering/);assert.doesNotMatch(css,/@import|https?:\/\//);
const doc=fs.readFileSync('docs/ui-ux-pro-max-design.md','utf8');assert.match(doc,/96cb393334889490f551333ebbc0257852df712e/);assert.ok(fs.existsSync('docs/third-party/ui-ux-pro-max-LICENSE'));
console.log(`DESIGN SYSTEM PASSED: ${count} semantic contrast pairs, scoped motion, no remote dependencies, pinned attribution`);
