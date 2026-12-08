// Valid 1x1 RGBA PNG fixture; jsdom decode must still be mocked explicitly.
export const PNG_BASE64='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4f6HhPwAIcANPRHWuagAAAABJRU5ErkJggg==';
export class DecodableImage {
 naturalWidth=1;naturalHeight=1;
 set src(value){this.value=value;queueMicrotask(()=>this.onload?.());}
 get src(){return this.value;}
 decode(){return Promise.resolve();}
 removeAttribute(){}
}
