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

/** Recognize generated cards, not arbitrary image links in ordinary replies. */
export function generatedImageMessage(message, images = []) {
  if (message.role !== 'assistant' || typeof message.content !== 'string') return null;
  const match = /!\[([^\]]*)\]\((data:image\/[^)]+|https:\/\/[^)]+)\)/.exec(message.content);
  if (!match) return null;
  const record = images.find(image => image.url === match[2]);
  if (!message.image_prompt && !record && match[1] !== 'Generated image' && !message.content.startsWith('أنا أبو علي — رسمت لك الصورة')) return null;
  const caption = message.content.slice(match.index + match[0].length).trim().replace(/^\*([\s\S]*)\*$/, '$1');
  return {
    src: match[2],
    prompt: message.image_prompt || record?.prompt || caption || 'Image',
    // Only the generated caption is collapsed; keep the intro and actual image.
    displayContent: message.content.slice(0, match.index + match[0].length),
    record,
  };
}
