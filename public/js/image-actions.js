import { cueLabel } from './media-cues.js';
import { copyText } from './util.js';
import { toast } from './ui.js';

const extensions = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
export function imageFilename(prompt, mime) {
  const slug = String(prompt || 'image').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 64).replace(/-$/g, '') || 'image';
  return `abu-ali-${slug}.${extensions[mime] || 'png'}`;
}
// Do not fetch data: URLs: production connect-src intentionally excludes data:.
export async function imageSourceBlob(src) {
  let blob;
  if (src.startsWith('data:')) {
    const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/i.exec(src);
    if (!match || match[2].length > 12 * 1024 * 1024) throw new Error('Invalid image payload');
    const bytes = Uint8Array.from(atob(match[2]), c => c.charCodeAt(0));
    blob = new Blob([bytes], { type: match[1].toLowerCase() });
  } else {
    const url = new URL(src, location.href);
    if (!['https:', 'blob:'].includes(url.protocol) && url.origin !== location.origin) throw new Error('Unsupported image source');
    const response = await fetch(url.href);
    if (!response.ok) throw new Error('Image unavailable');
    blob = await response.blob();
  }
  const mime = blob.type.split(';')[0].toLowerCase();
  if (!extensions[mime] || !blob.size || blob.size > 8 * 1024 * 1024) throw new Error('Invalid image payload');
  return blob.slice(0, blob.size, mime);
}
export async function downloadImage({ src, prompt, regenerate }, fallback = true) {
  let url;
  try {
    const blob = await imageSourceBlob(src);
    url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url; anchor.download = imageFilename(prompt, blob.type); anchor.rel = 'noopener';
    (document.querySelector('dialog.image-viewer[open]') || document.body).append(anchor); anchor.click(); anchor.remove();
    // Mobile browsers may start consuming the Blob after the click handler returns.
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch {
    if (url) URL.revokeObjectURL(url);
    if (fallback) openImageViewer({ src, prompt, regenerate, help: 'تعذّر بدء التنزيل. اضغط مطولاً على الصورة لحفظها، أو حاول مرة ثانية. / Long-press the image to save, or retry Download.' });
    else toast('أبو علي: تعذّر بدء التنزيل. اضغط مطولاً على الصورة لحفظها. / Long-press image to save.', 'info', 6000);
  }
}
export async function copyImagePrompt(prompt) {
  const ok = await copyText(prompt);
  toast(ok ? 'أبو علي: تم نسخ الوصف / Prompt copied' : 'أبو علي: تعذّر النسخ / Copy unavailable', ok ? 'success' : 'info');
}
let activeViewer;
export function closeImageViewer() { activeViewer?.(); }
export function openImageViewer({ src, prompt = '', regenerate, help = '' }) {
  closeImageViewer();
  const previous = document.activeElement;
  const dialog = document.createElement('dialog'); dialog.className = 'image-viewer';
  dialog.setAttribute('aria-label', 'Image viewer / عارض الصورة');
  dialog.innerHTML = `<header><strong>${cueLabel('image', 'أبو علي · Image')}</strong><button type="button" data-action="close">${cueLabel('x', 'Close')}</button></header><div class="image-viewer-stage"><img alt="Generated image"></div><footer><p class="image-viewer-prompt" dir="auto"></p><p class="image-viewer-file" dir="auto"></p><p role="status" class="image-viewer-help"></p><div class="image-viewer-actions"><button type="button" data-action="zoom">${cueLabel('zoomIn', 'Zoom 100%')}</button><button type="button" data-action="download">${cueLabel('download', 'Download')}</button><button type="button" data-action="copy">${cueLabel('copy', 'Copy prompt')}</button><button type="button" data-action="regenerate">${cueLabel('refresh', 'Regenerate')}</button></div></footer>`;
  const image = dialog.querySelector('img'); image.src = src;
  dialog.querySelector('.image-viewer-prompt').textContent = prompt;
  const mime = /^data:([^;]+)/.exec(src)?.[1] || 'image/png';
  dialog.querySelector('.image-viewer-file').textContent = imageFilename(prompt, mime);
  dialog.querySelector('.image-viewer-help').textContent = help || 'اضغط مطولاً لحفظ الصورة إذا لم يبدأ التنزيل / Long-press to save if your browser does not download.';
  dialog.querySelector('[data-action="regenerate"]').disabled = !regenerate;
  const close = () => dialog.close();
  activeViewer = close;
  dialog.addEventListener('close', () => { dialog.remove(); if (activeViewer === close) activeViewer = null; if (previous?.isConnected) previous.focus(); }, { once: true });
  image.addEventListener('error', () => { image.hidden = true; dialog.querySelector('.image-viewer-help').textContent = 'أبو علي: تعذّر عرض الصورة. أعد التوليد. / Image unavailable. Regenerate to retry.'; });
  dialog.addEventListener('click', event => {
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (event.target === dialog || action === 'close') close();
    if (action === 'zoom') { const zoomed = dialog.classList.toggle('is-zoomed'); event.target.closest('button').innerHTML = zoomed ? cueLabel('frame', 'Fit image') : cueLabel('zoomIn', 'Zoom 100%'); }
    if (action === 'copy') copyImagePrompt(prompt);
    if (action === 'download') downloadImage({ src, prompt, regenerate }, false);
    if (action === 'regenerate' && regenerate) { close(); regenerate(); }
  });
  document.body.append(dialog); dialog.showModal();
  dialog.querySelector('[data-action="close"]').focus();
  return { close, el: dialog };
}
