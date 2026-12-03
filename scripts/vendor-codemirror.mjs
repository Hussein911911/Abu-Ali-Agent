/** Copies the CodeMirror 5 files we use into public/vendor (run: npm run vendor). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const src = path.join(root, 'node_modules', 'codemirror');
const dest = path.join(root, 'public', 'vendor', 'codemirror');

const files = [
  'lib/codemirror.js',
  'lib/codemirror.css',
  'mode/xml/xml.js',
  'mode/javascript/javascript.js',
  'mode/css/css.js',
  'mode/htmlmixed/htmlmixed.js',
  'addon/selection/active-line.js',
  'addon/edit/closetag.js',
  'addon/edit/closebrackets.js',
  'LICENSE',
];

for (const f of files) {
  const target = path.join(dest, f.replace(/^lib\//, ''));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(src, f), target);
  console.log('vendored', f);
}
console.log('Done → public/vendor/codemirror');
