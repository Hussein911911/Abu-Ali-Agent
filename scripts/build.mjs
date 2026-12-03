/**
 * Optional build for static hosts that require a build command
 * (e.g. Cloudflare Pages with "npm run build" + output "dist").
 * Copies public/ → dist/ unchanged. The app needs no bundling.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const src = path.join(root, 'public');
const dest = path.join(root, 'dist');

fs.rmSync(dest, { recursive: true, force: true });
fs.cpSync(src, dest, { recursive: true });
console.log(`[build] copied public/ → dist/ (${fs.readdirSync(dest).length} entries)`);
