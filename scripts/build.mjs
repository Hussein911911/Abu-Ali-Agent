/**
 * Production build for static hosts that require a build command
 * (e.g. Cloudflare Pages with "npm run build" + output "dist").
 * Copies the legacy workspace and bundles the React connector surface into dist/.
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

// Incremental React/Vite surfaces share the existing workspace store through a
// narrow browser bridge; legacy application modules remain single-instance.
const { build } = await import('vite');
await build({ configFile: path.join(root, 'vite.config.ts') });
const index = path.join(dest, 'index.html');
fs.writeFileSync(index, fs.readFileSync(index, 'utf8').replace('</head>', '<link rel="stylesheet" href="/assets/connector-ui.css">\n</head>').replace('</body>', '<script type="module" src="/assets/connector-ui.js"></script>\n</body>'));
