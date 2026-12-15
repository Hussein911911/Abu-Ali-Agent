/** Presentation-only media cues. Never infer provider success or mutate records. */
import { icon } from './icons.js';
import { esc } from './util.js';

export function cueLabel(name, label) {
  return `${icon(name, 'ui-cue')}<span>${esc(label)}</span>`;
}

export function imageDimensions(width, height) {
  const w = Number(width), h = Number(height);
  if (!Number.isSafeInteger(w) || !Number.isSafeInteger(h) || w <= 0 || h <= 0) return null;
  const gcd = (a, b) => b ? gcd(b, a % b) : a;
  const divisor = gcd(w, h);
  return { resolution: `${w}×${h}`, ratio: `${w / divisor}:${h / divisor}` };
}

export function imageSizeBadge(width, height) {
  const size = imageDimensions(width, height);
  if (!size) return '';
  const label = `${size.resolution} · ${size.ratio}`;
  return `<span class="badge image-size-cue" dir="ltr" title="${label}" aria-label="Image size: ${label}">${cueLabel('frame', size.resolution)}</span>`;
}
