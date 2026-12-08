import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { PNG_BASE64 } from './fixtures/image-data.mjs';
const dom = new JSDOM('<body></body>', {url:'https://studio.test'});
Object.assign(globalThis, {document:dom.window.document, location:dom.window.location, localStorage:dom.window.localStorage});
const {imageSourceBlob,imageFilename} = await import('../public/js/image-actions.js');
const originalFetch = globalThis.fetch;
let count = 0;
try {
  globalThis.fetch = () => { throw new Error('data URLs must never be fetched'); };
  for (const [mime,ext] of [['image/png','png'],['image/jpeg','jpg'],['image/webp','webp'],['image/gif','gif']]) {
    const blob = await imageSourceBlob(`data:${mime};base64,${PNG_BASE64}`);
    assert.equal(blob.type,mime);assert.deepEqual(Buffer.from(await blob.arrayBuffer()),Buffer.from(PNG_BASE64,'base64'));
    assert.equal(imageFilename('Rose / !',mime),`abu-ali-rose.${ext}`);count++;
  }
  for (const src of ['data:image/png;base64,','data:text/html;base64,YQ==','data:image/png;base64,@@@','javascript:alert(1)']) {await assert.rejects(imageSourceBlob(src));count++;}
  globalThis.fetch = async () => ({ok:true,blob:async()=>new Blob(['x'],{type:'image/webp'})});
  assert.equal((await imageSourceBlob('https://studio.test/image')).type,'image/webp');count++;
  globalThis.fetch = async () => ({ok:false});await assert.rejects(imageSourceBlob('https://studio.test/missing'));count++;
  assert.equal(imageFilename('../ /','image/png'),'abu-ali-image.png');count++;
  assert.ok(!/[<>/\\]/.test(imageFilename('ورد <script> / ../','image/png')));count++;
  console.log(`IMAGE ACTIONS PASSED: ${count} checks (MIME fixtures test byte conversion, not JPEG/WebP decoding)`);
} finally {globalThis.fetch=originalFetch;dom.window.close();}
