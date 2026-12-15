import { cueLabel, imageSizeBadge } from './media-cues.js';
import { openImageViewer, closeImageViewer, downloadImage, copyImagePrompt } from './image-actions.js';
import { safeError } from './store.js';
/**
 * Image Studio: text → image via Pollinations, instant gallery, download,
 * insert into any project, automatic Supabase Storage backup.
 */
import { state, sessionEpoch, on, setUI, putRow, patchRow, getRow, removeRow, sortedRows, createProject } from './store.js';
import { esc, uuid, nowISO, randomSeed, copyText, timeAgo } from './util.js';
import { icon } from './icons.js';
import { toast, confirmModal, modal, spinner } from './ui.js';
import { imageModels, fetchImageModels, generateImage } from './pollinations.js';
import { uploadImage, deleteStoredImage, signedImageUrl } from './supabase.js';

const SIZE_PRESETS = [
  { id: '1024x1024', label: 'Square · 1024×1024' },
  { id: '1280x720', label: 'Landscape · 1280×720' },
  { id: '768x1280', label: 'Portrait · 768×1280' },
  { id: '1536x640', label: 'Banner · 1536×640' },
  { id: '2048x2048', label: 'Large · 2048×2048' },
  { id: 'custom', label: 'Custom size…' },
];

const blobCache = new Map();   // image id → objectURL
const retryTimers = new Map(); // image id → timer

export function renderImagesView(root) {
  let destroyed = false;
  const offs = [];
  const viewEpoch=sessionEpoch,runningControllers=new Set();
  const cfg = state.settings.image;

  root.innerHTML = `
    <div class="images-view">
      <div class="img-controls card">
        <div class="img-controls-head">
          <h2>${icon('image')} Image Studio</h2>
          <span class="img-endpoint-note">Authenticated image generation · توليد صور</span>
        </div>
        <textarea class="inp img-prompt" rows="2" dir="auto" placeholder="Describe the image… e.g. A golden falcon over the Euphrates at sunset, cinematic lighting, ultra detailed"></textarea>
        <div class="img-options">
          <label class="img-opt">
            <span>${cueLabel('spark', 'Model')}</span>
            <div class="img-opt-row">
              <select class="inp img-model">${imageModels().map((m) => `<option value="${esc(m.id)}" ${m.id === cfg.model ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}</select>
              <button class="icon-btn img-model-refresh" title="Refresh model list" aria-label="Refresh model list">${icon('refresh')}</button>
            </div>
          </label>
          <label class="img-opt">
            <span>${cueLabel('frame', 'Size')}</span>
            <select class="inp img-size">${SIZE_PRESETS.map((s) => `<option value="${s.id}" ${s.id === `${cfg.width}x${cfg.height}` ? 'selected' : ''}>${s.label}</option>`).join('')}</select>
          </label>
          <label class="img-opt img-opt-custom" hidden>
            <span>${cueLabel('frame', 'W × H')}</span>
            <div class="img-opt-row">
              <input class="inp img-w" type="number" min="64" max="2048" value="${cfg.width}">
              <input class="inp img-h" type="number" min="64" max="2048" value="${cfg.height}">
            </div>
          </label>
          <label class="img-opt">
            <span>${cueLabel('dice', 'Seed')}</span>
            <div class="img-opt-row">
              <input class="inp img-seed" type="number" placeholder="random" min="0">
              <button class="icon-btn img-seed-dice" title="Random seed" aria-label="Random seed">${icon('dice')}</button>
            </div>
          </label>
          <label class="img-opt img-opt-check">
            <span>${cueLabel('wand', 'Enhance prompt')}</span>
            <input type="checkbox" class="img-enhance" ${cfg.enhance ? 'checked' : ''}>
          </label>
          <button class="btn btn-gold img-generate">${icon('spark')} Generate</button>
        </div>
      </div>
      <div class="img-gallery-head">
        <h3>${icon('image', 'ui-cue')}Gallery <span class="img-count"></span></h3>
        <div class="img-search-wrap">${icon('search')}<input class="inp img-search" placeholder="Search prompts…"></div>
      </div>
      <div class="img-grid"></div>
    </div>`;

  const grid = root.querySelector('.img-grid');
  const promptEl = root.querySelector('.img-prompt');
  const modelEl = root.querySelector('.img-model');
  const sizeEl = root.querySelector('.img-size');
  const customWrap = root.querySelector('.img-opt-custom');
  const wEl = root.querySelector('.img-w');
  const hEl = root.querySelector('.img-h');
  const seedEl = root.querySelector('.img-seed');
  const enhanceEl = root.querySelector('.img-enhance');
  const genBtn = root.querySelector('.img-generate');
  const searchEl = root.querySelector('.img-search');
  const countEl = root.querySelector('.img-count');

  // mark custom size option if current size isn't a preset
  if (!SIZE_PRESETS.some((s) => s.id === `${cfg.width}x${cfg.height}`)) {
    sizeEl.value = 'custom';
    customWrap.hidden = false;
  }

  sizeEl.addEventListener('change', () => {
    customWrap.hidden = sizeEl.value !== 'custom';
    if (sizeEl.value !== 'custom') {
      const [w, h] = sizeEl.value.split('x').map(Number);
      wEl.value = w; hEl.value = h;
    }
  });
  root.querySelector('.img-seed-dice').addEventListener('click', () => { seedEl.value = randomSeed(); });
  root.querySelector('.img-model-refresh').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const models = await fetchImageModels();
      const cur = modelEl.value;
      modelEl.innerHTML = models.map((m) => `<option value="${esc(m.id)}">${esc(m.label)}</option>`).join('');
      modelEl.value = models.some((m) => m.id === cur) ? cur : models[0]?.id;
      toast(`${models.length} image models loaded`, 'success');
    } catch (err) { toast(err.message, 'error'); }
    finally { btn.disabled = false; }
  });

  function currentOpts() {
    const w = Math.max(64, Math.min(2048, Number(wEl.value) || 1024));
    const h = Math.max(64, Math.min(2048, Number(hEl.value) || 1024));
    return {
      prompt: promptEl.value.trim(),
      model: modelEl.value,
      width: w,
      height: h,
      seed: seedEl.value === '' ? randomSeed() : Number(seedEl.value),
      enhance: enhanceEl.checked,
    };
  }

  /* ---------------- generation ---------------- */

  async function runGeneration(record) {
    patchRow('images', record.id, { status: 'loading', error: null });
    const controller = new AbortController();
    record.__controller = controller;runningControllers.add(controller);
    try {
      const { url, blob } = await generateImage({
        prompt: record.prompt, model: record.model, width: record.width,
        height: record.height, seed: record.seed, enhance: record.enhance,
      }, { signal: controller.signal });
      if (destroyed||viewEpoch!==sessionEpoch) return;
      if (blob) {
        blobCache.set(record.id, URL.createObjectURL(blob));
        patchRow('images', record.id, { status: 'ready', url });
        backupToCloud(record.id, blob);
      } else {
        // CORS-less fallback: load via <img>; card handlers mark ready/error.
        patchRow('images', record.id, { status: 'loading-direct', url });
      }
    } catch (err) {
      if (destroyed) return;
      if(err.name==='AbortError'){patchRow('images',record.id,{status:'error',error:'Image generation stopped.'});return;}
      if (err.code === 'RATE_LIMIT') {
        patchRow('images', record.id, { status: 'rate', error: safeError(err) });
        const secs = err.retryAfter || 45;
        toast(`Rate limited — auto-retrying in ${secs}s`, 'warn', 5000);
        retryTimers.set(record.id, setTimeout(() => {
          const r = getRow('images', record.id);
          if (r && !destroyed) runGeneration(r);
        }, secs * 1000));
      } else {
        patchRow('images', record.id, { status: 'error', error: safeError(err) });
      }
    } finally {runningControllers.delete(controller);}
  }

  async function backupToCloud(id, blob) {
    if (!state.session) return;
    try {
      const ext = (blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
      const path = `${state.session.user.id}/${id}.${ext}`;
      await uploadImage(path, blob);
      if(!destroyed&&viewEpoch===sessionEpoch)patchRow('images', id, { storage_path: path });
    } catch (e) {
      console.warn('[images] cloud backup failed', '[details suppressed]');
    }
  }

  function generate() {
    const opts = currentOpts();
    if (!opts.prompt) { toast('Describe the image first ✨', 'info'); promptEl.focus(); return; }
    const record = putRow('images', {
      id: uuid(),
      prompt: opts.prompt,
      url: '',
      storage_path: null,
      width: opts.width,
      height: opts.height,
      model: opts.model,
      seed: opts.seed,
      enhance: opts.enhance,
      project_id: null,
      status: 'loading',
      error: null,
      created_at: nowISO(),
      updated_at: nowISO(),
    });
    runGeneration(record);
  }

  genBtn.addEventListener('click', generate);
  promptEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); generate(); }
  });

  /* ---------------- gallery ---------------- */

  function cardHtml(r) {
    const busy = r.status === 'loading' || r.status === 'loading-direct';
    const ratio = `${r.width || 1024} / ${r.height || 1024}`;
    let media;
    if (r.status === 'error' || r.status === 'rate') {
      media = `<div class="img-error">${icon('alert')}<p>${esc(r.error || 'Generation failed')}</p>
        <button class="btn btn-blue btn-sm img-retry">${icon('refresh')} Retry</button></div>`;
    } else {
      media = `
        ${busy ? `<div class="img-loading">${spinner()}<span>${r.status === 'rate' ? 'بانتظار الدور…' : 'أبو علي يرسم…'}</span></div>` : ''}
        <img class="img-el" data-id="${r.id}" alt="${esc(r.prompt)}" ${r.status === 'loading-direct' ? `src="${esc(r.url)}"` : ''} style="${busy && r.status !== 'loading-direct' ? 'opacity:0' : ''}">`;
    }
    return `
      <div class="img-card card" data-id="${r.id}">
        <div class="img-media" style="aspect-ratio:${ratio}">${media}</div>
        <div class="img-card-body">
          <div class="img-card-prompt" dir="auto" title="${esc(r.prompt)}">${esc(r.prompt)}</div>
          <div class="img-card-meta">
            <span class="badge">${cueLabel('spark', r.model || 'flux')}</span>
            ${imageSizeBadge(r.width, r.height)}
            ${r.storage_path ? `<span class="badge badge-cloud" title="Backed up to your Supabase Storage">${icon('cloud')} cloud</span>` : ''}
            <span class="img-card-time">${icon('clock', 'ui-cue')}${timeAgo(r.created_at)}</span>
          </div>
          <div class="img-card-actions">
            <button class="btn btn-gold btn-sm img-insert" ${busy ? 'disabled' : ''}>${icon('insert')} Insert</button>
            <button class="icon-btn img-open" title="Open image" aria-label="Open image" ${busy ? 'disabled' : ''}>${icon('external')}</button><button class="icon-btn img-download" title="Download" aria-label="Download" ${busy ? 'disabled' : ''}>${icon('download')}</button>
            <button class="icon-btn img-copyprompt" title="Copy prompt" aria-label="Copy prompt">${icon('copy')}</button><button class="icon-btn img-copyurl" title="Copy image URL" aria-label="Copy image URL">${icon('link')}</button>
            <button class="icon-btn img-regen" title="Regenerate with a new seed" aria-label="Regenerate with a new seed">${icon('refresh')}</button>
            <button class="icon-btn danger img-delete" title="Delete" aria-label="Delete">${icon('trash')}</button>
          </div>
        </div>
      </div>`;
  }

  async function resolveDisplay(r, img) {
    if (blobCache.has(r.id)) { img.src = blobCache.get(r.id); return; }
    if (r.storage_path && state.session) {
      try { img.src = await signedImageUrl(r.storage_path); return; } catch { /* fall back to remote URL */ }
    }
    if (r.url) img.src = r.url;
  }

  function renderGrid() {
    if (destroyed) return;
    const q = searchEl.value.trim().toLowerCase();
    const rows = sortedRows('images', 'created_at').filter((r) => !q || r.prompt.toLowerCase().includes(q));
    countEl.textContent = rows.length ? `(${rows.length})` : '';
    if (!rows.length) {
      grid.innerHTML = `<div class="img-empty">${icon('image')}<p>${q ? 'No images match your search.' : 'No images yet — describe something above and hit Generate.'}</p></div>`;
      return;
    }
    grid.innerHTML = rows.map(cardHtml).join('');
    for (const r of rows) {
      const card = grid.querySelector(`.img-card[data-id="${r.id}"]`);
      const img = card?.querySelector('.img-el');
      if (!img) continue;
      if (r.status === 'ready') {img.addEventListener('error',()=>{if(!destroyed&&viewEpoch===sessionEpoch)patchRow('images',r.id,{status:'error',error:'Could not display this image. Retry generation.'});},{once:true});resolveDisplay(r, img);}
      else if (r.status === 'loading-direct') {
        img.addEventListener('load', () => patchRow('images', r.id, { status: 'ready' }), { once: true });
        img.addEventListener('error', () => patchRow('images', r.id, { status: 'error', error: 'The image endpoint did not return an image. Retry, or switch endpoint/model in Settings.' }), { once: true });
      }
    }
  }

  grid.addEventListener('click', async (e) => {
    const card = e.target.closest('.img-card');
    if (!card) return;
    const id = card.dataset.id;
    const r = getRow('images', id);
    if (!r) return;

    if (e.target.closest('.img-retry') || e.target.closest('.img-regen')) {
      if (e.target.closest('.img-regen')) {
        const rec = putRow('images', {
          ...r, id: uuid(), seed: randomSeed(), storage_path: null, status: 'loading', error: null,
          created_at: nowISO(), updated_at: nowISO(),
        });
        rec.url = '';
        putRow('images', rec);
        runGeneration(rec);
      } else {
        runGeneration(r);
      }
      return;
    }
    if (e.target.closest('.img-delete')) {
      if (await confirmModal('Delete this image?', { confirmLabel: 'Delete' })) {
        clearTimeout(retryTimers.get(id));
        r.__controller?.abort?.();
        if (r.storage_path && state.session) deleteStoredImage(r.storage_path).catch(() => {});
        const cached = blobCache.get(id);
        if (cached) { URL.revokeObjectURL(cached); blobCache.delete(id); }
        removeRow('images', id);
        toast('Image deleted', 'success', 1800);
      }
      return;
    }
    const imageOptions = () => ({ src: card.querySelector('.img-el')?.src || r.url, prompt: r.prompt, regenerate: () => { if (!destroyed && viewEpoch === sessionEpoch) grid.querySelector(`.img-card[data-id="${id}"] .img-regen`)?.click(); } });
    if (e.target.closest('.img-open')) { openImageViewer(imageOptions()); return; }
    if (e.target.closest('.img-copyprompt')) { copyImagePrompt(r.prompt); return; }
    if (e.target.closest('.img-copyurl')) {
      const ok = await copyText(r.url);
      toast(ok ? 'Image URL copied' : 'Copy failed', ok ? 'success' : 'error', 1800);
      return;
    }
    if (e.target.closest('.img-download')) { await downloadImage(imageOptions()); return; }
    if (e.target.closest('.img-insert')) {
      openInsertPicker(r);
    }
  });

  function openInsertPicker(r) {
    const projects = sortedRows('projects');
    const body = document.createElement('div');
    body.className = 'insert-picker';
    body.innerHTML = `
      <p class="modal-text">Insert this image into a project:</p>
      <div class="insert-list">
        ${projects.map((p) => `<button class="insert-item" data-id="${p.id}">${icon('folder')}<span>${esc(p.name)}</span></button>`).join('')}
        <button class="insert-item insert-new">${icon('plus')}<span>New project with this image</span></button>
      </div>`;
    const m = modal({ title: 'Insert into website', body });
    body.querySelectorAll('.insert-item').forEach((btn) => btn.addEventListener('click', () => {
      let project;
      if (btn.classList.contains('insert-new')) {
        project = createProject(`Site — ${r.prompt.slice(0, 32)}`, `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>My site</title>\n<style>body{margin:0;background:#0b0e14;display:grid;place-items:center;min-height:100vh}</style>\n</head>\n<body>\n</body>\n</html>`);
      } else {
        project = getRow('projects', btn.dataset.id);
      }
      if (!project) return;
      insertIntoProject(project, r);
      m.close();
    }));
  }

  function insertIntoProject(project, r) {
    const tag = `<img src="${r.url}" alt="${esc(r.prompt)}" style="max-width:100%;height:auto;border-radius:12px" loading="lazy">`;
    let html = project.html || '';
    if (/<\/body>/i.test(html)) html = html.replace(/<\/body>/i, `${tag}\n</body>`);
    else html += `\n${tag}`;
    patchRow('projects', project.id, { html });
    patchRow('images', r.id, { project_id: project.id });
    setUI({ projectId: project.id, tab: 'builder', stagePane: 'preview', mobileBuilderPane: 'preview' });
    window.dispatchEvent(new CustomEvent('studio:navigate', { detail: 'builder' }));
    toast(`Inserted into “${project.name}” — preview updated`, 'success');
  }

  offs.push(on('session', closeImageViewer));
  offs.push(on('images', renderGrid));
  renderGrid();

  return () => {
    destroyed = true; closeImageViewer();
    for(const controller of runningControllers)controller.abort();runningControllers.clear();
    for(const url of blobCache.values())URL.revokeObjectURL(url);blobCache.clear();
    offs.forEach((off) => off());
    for (const t of retryTimers.values()) clearTimeout(t);
    retryTimers.clear();
  };
}
