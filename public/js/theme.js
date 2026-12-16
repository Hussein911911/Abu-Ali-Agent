const key='abu-ali-studio:appearance';
export function currentTheme(){return document.documentElement.dataset.theme==='light'?'light':'dark';}
export function setTheme(value){
 const theme=value==='light'?'light':'dark';
 document.documentElement.dataset.theme=theme;
 document.documentElement.style.colorScheme=theme;
 document.querySelector('meta[name="theme-color"]')?.setAttribute('content',theme==='light'?'#f5f7fb':'#0a0d13');
 try{localStorage.setItem(key,theme);}catch{/* device storage is optional */}
 window.dispatchEvent(new CustomEvent('studio:theme',{detail:theme}));
}
export function initTheme(){let saved;try{saved=localStorage.getItem(key);}catch{}setTheme(saved);}
