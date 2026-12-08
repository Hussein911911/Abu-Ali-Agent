/** Resize before the 512KB authenticated gateway limit; no SVG/remote URL input. */
export async function prepareImageAttachment(file) {
  if(!/^image\/(png|jpe?g|webp|gif)$/i.test(file.type))throw new Error('Use PNG, JPEG, WebP or GIF. / صيغة الصورة غير مدعومة.');
  if(file.size>6*1024*1024)throw new Error('Image is too large (maximum 6MB). / الحد الأقصى 6MB.');
  const url=URL.createObjectURL(file);
  try{
    const image=await new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(new Error('Could not read this image. / تعذّر قراءة الصورة.'));img.src=url;});
    const scale=Math.min(1,1536/Math.max(image.naturalWidth,image.naturalHeight));
    const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
    const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Image processing unavailable. Try another browser.');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
    for(const quality of [.85,.65,.45,.25]){const data=canvas.toDataURL('image/jpeg',quality);if(data.length<340000)return data;}
    throw new Error('Image is still too detailed. Resize it and try again. / صغّر الصورة وحاول مجدداً.');
  }finally{URL.revokeObjectURL(url);}
}
export const validImageData = value => typeof value==='string'&&value.length<=400000&&/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/.test(value);
