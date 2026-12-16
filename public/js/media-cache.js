/** Lossless local-only media interning. In-memory rows and cloud payloads stay unchanged. */
const DATA_IMAGE=/data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}/g;
const isImage=value=>typeof value==='string'&&/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(value);

export function encodeMediaCache(snapshot) {
  const counts=new Map();
  const sources=[...(snapshot.messages||[]).map(row=>row.content||''),...(snapshot.images||[]).map(row=>row.url||'')];
  for(const value of sources)for(const match of String(value).matchAll(DATA_IMAGE))counts.set(match[0],(counts.get(match[0])||0)+1);
  const items=[...counts].filter(([,count])=>count>1).map(([value])=>value);
  if(!items.length)return snapshot;
  let prefix='\u0000abu-media:';
  while(sources.some(value=>String(value).includes(prefix)))prefix+=':';
  const indices=new Map(items.map((value,index)=>[value,index]));
  const encode=value=>String(value).replace(DATA_IMAGE,src=>indices.has(src)?`${prefix}${indices.get(src)}\u0000`:src);
  return {...snapshot,
    messages:(snapshot.messages||[]).map(row=>typeof row.content==='string'?{...row,content:encode(row.content)}:row),
    images:(snapshot.images||[]).map(row=>typeof row.url==='string'?{...row,url:encode(row.url)}:row),
    mediaCache:{version:1,prefix,items},
  };
}

export function decodeMediaCache(snapshot) {
  const cache=snapshot?.mediaCache;
  if(!cache)return snapshot; // Legacy caches require no migration.
  if(cache.version!==1||typeof cache.prefix!=='string'||!/^\u0000abu-media:+$/.test(cache.prefix)||!Array.isArray(cache.items)||!cache.items.every(isImage))throw new Error('Invalid local media cache');
  const decode=value=>{
    const pieces=String(value).split(cache.prefix);
    return pieces[0]+pieces.slice(1).map(piece=>{
      const end=piece.indexOf('\u0000'),index=piece.slice(0,end);
      if(end<0||!/^\d+$/.test(index)||!cache.items[Number(index)])throw new Error('Missing local media cache entry');
      return cache.items[Number(index)]+piece.slice(end+1);
    }).join('');
  };
  const result={...snapshot,
    messages:(snapshot.messages||[]).map(row=>typeof row.content==='string'?{...row,content:decode(row.content)}:row),
    images:(snapshot.images||[]).map(row=>typeof row.url==='string'?{...row,url:decode(row.url)}:row),
  };
  delete result.mediaCache;
  return result;
}
