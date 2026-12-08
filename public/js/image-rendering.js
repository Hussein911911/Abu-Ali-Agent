/** Verify the exact persisted src before announcing a generated image as ready. */
export function imageRenderError(code, detail) {
  const error=new Error(`${code}: ${detail}`);error.code=code;return error;
}
export async function imageBlobSource(blob, mime) {
  const type=String(mime||blob.type||'').split(';')[0].trim().toLowerCase();
  if(!['image/png','image/jpeg','image/webp','image/gif'].includes(type))throw imageRenderError('IMAGE_MIME_INVALID',`Unsupported image type (${type||'missing'}).`);
  if(!blob.size)throw imageRenderError('IMAGE_PAYLOAD_EMPTY','The provider returned an empty image. / بيانات الصورة فارغة.');
  if(blob.size>8*1024*1024)throw imageRenderError('IMAGE_TOO_LARGE','Generated image exceeds 8 MiB.');
  // Canonicalize the MIME and base64 once; this exact string is decoded/rendered.
  const typed=blob.slice(0,blob.size,type);
  let url;
  if(typeof FileReader!=='undefined')url=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(imageRenderError('IMAGE_READ_FAILED','Could not read the returned image bytes.'));reader.readAsDataURL(typed);});
  else{let binary='';const bytes=new Uint8Array(await typed.arrayBuffer());for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));url=`data:${type};base64,${btoa(binary)}`;}
  if(typeof url!=='string'||!/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(url))throw imageRenderError('IMAGE_SRC_INVALID','Could not construct a valid image data URL.');
  return url;
}
export function verifyImageSource(src,{signal,timeoutMs=15000}={}) {
  if(typeof src!=='string'||!/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(src))return Promise.reject(imageRenderError('IMAGE_SRC_INVALID','Generated image src is not a valid data URL.'));
  return new Promise((resolve,reject)=>{
    const image=new Image();let done=false;
    const finish=error=>{if(done)return;done=true;clearTimeout(timer);image.onload=null;image.onerror=null;signal?.removeEventListener('abort',abort);document.removeEventListener('securitypolicyviolation',policy);if(error){image.removeAttribute?.('src');reject(error);}else resolve();};
    const abort=()=>finish(new DOMException('Image verification cancelled','AbortError'));
    const policy=event=>{if(event.effectiveDirective==='img-src'&&(event.blockedURI==='data'||event.blockedURI==='data:'||event.blockedURI===src))finish(imageRenderError('IMAGE_CSP_BLOCKED','Browser policy blocked data: images. Reload after deployment or check img-src.'));};
    const timer=setTimeout(()=>finish(imageRenderError('IMAGE_DECODE_TIMEOUT','Image decoding timed out. Retry with a smaller image.')),timeoutMs);
    document.addEventListener('securitypolicyviolation',policy);signal?.addEventListener('abort',abort,{once:true});
    if(signal?.aborted){abort();return;}
    image.onerror=()=>finish(imageRenderError('IMAGE_DECODE_FAILED','Image bytes arrived, but the browser cannot decode them (corrupt, truncated, or unsupported image). / بيانات الصورة تالفة أو غير مكتملة.'));
    image.onload=()=>{if(image.naturalWidth>0&&image.naturalHeight>0)finish();else finish(imageRenderError('IMAGE_DIMENSIONS_INVALID','Decoded image has no visible dimensions.'));};
    image.src=src;
    // decode() validates the compressed payload, not just its header/signature.
    if(typeof image.decode==='function')image.decode().then(()=>{if(image.naturalWidth>0&&image.naturalHeight>0)finish();else finish(imageRenderError('IMAGE_DIMENSIONS_INVALID','Decoded image has no visible dimensions.'));}).catch(()=>{setTimeout(()=>finish(imageRenderError('IMAGE_DECODE_FAILED','Browser rejected the generated image during decoding. The payload may be truncated or corrupt. / تعذّر فك بيانات الصورة.')),0);});
  });
}
