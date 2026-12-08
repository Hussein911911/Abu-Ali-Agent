import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';
import {PNG_BASE64,DecodableImage} from './fixtures/image-data.mjs';
import {imageBlobSource,verifyImageSource} from '../public/js/image-rendering.js';
import {renderMarkdown} from '../public/js/markdown.js';
const dom=new JSDOM('<main></main>');globalThis.document=dom.window.document;
let count=0;const check=(name,value)=>{assert.ok(value,name);count++;console.log('  ✓ '+name);};
const data='data:image/png;base64,'+PNG_BASE64;
try{
 const source=await imageBlobSource(new Blob([Buffer.from(PNG_BASE64,'base64')],{type:'application/octet-stream'}),'Image/PNG; charset=binary');
 check('binary response becomes canonical data URL without byte loss',source===data);
 globalThis.Image=DecodableImage;await verifyImageSource(source);check('ready requires successful browser decode and nonzero dimensions',true);
 await assert.rejects(imageBlobSource(new Blob([]),'image/png'),e=>e.code==='IMAGE_PAYLOAD_EMPTY');check('empty response exposes exact payload reason',true);
 await assert.rejects(imageBlobSource(new Blob(['html']),'text/html'),e=>e.code==='IMAGE_MIME_INVALID');check('non-image type exposes exact MIME reason',true);
 await assert.rejects(verifyImageSource('data:image/png;base64,'),e=>e.code==='IMAGE_SRC_INVALID');check('empty base64 is never rendered',true);
 class CorruptImage extends DecodableImage {set src(v){this.value=v;}decode(){return Promise.reject(new DOMException('Cannot decode','EncodingError'));}}
 globalThis.Image=CorruptImage;
 await assert.rejects(verifyImageSource('data:image/png;base64,iVBORw0KGgo='),e=>e.code==='IMAGE_DECODE_FAILED');check('signature-only/truncated image fails before ready',true);
 class ZeroImage extends DecodableImage {naturalWidth=0;naturalHeight=0;}
 globalThis.Image=ZeroImage;await assert.rejects(verifyImageSource(data),e=>e.code==='IMAGE_DIMENSIONS_INVALID');check('zero-sized decoded image is rejected',true);
 class PendingImage extends DecodableImage {set src(v){this.value=v;}decode(){return new Promise(()=>{});}}
 globalThis.Image=PendingImage;await assert.rejects(verifyImageSource(data,{timeoutMs:5}),e=>e.code==='IMAGE_DECODE_TIMEOUT');check('decode timeout gives specific reason',true);
 const controller=new AbortController();const pending=verifyImageSource(data,{signal:controller.signal});controller.abort();await assert.rejects(pending,e=>e.name==='AbortError');check('cancellation clears pending decode',true);
 const blocked=verifyImageSource(data);const event=new dom.window.Event('securitypolicyviolation');Object.defineProperties(event,{effectiveDirective:{value:'img-src'},blockedURI:{value:'data'}});document.dispatchEvent(event);await assert.rejects(blocked,e=>e.code==='IMAGE_CSP_BLOCKED');check('CSP violation reports blocked data source specifically',true);
 const root=document.querySelector('main');root.innerHTML=renderMarkdown('![**gold** _gate_](%SOURCE%)'.replace('%SOURCE%',data));
 check('markdown preserves exact verified src through inline formatting',root.querySelector('img').getAttribute('src')===data&&root.querySelectorAll('img').length===1);
 const policy=fs.readFileSync('public/_headers','utf8').match(/img-src[^;]+/)[0];check('deployed CSP permits data and blob image sources',policy.includes('data:')&&policy.includes('blob:')&&policy.includes("'self'"));
 console.log(`IMAGE RENDERING PASSED: ${count} checks`);
}finally{dom.window.close();}
