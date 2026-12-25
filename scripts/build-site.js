// Builds the online version into dist/ for GitHub Pages. Rooms run phone to phone there,
// so net-peer.js takes the place of net.js.
import { cp, mkdir, readdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const from = (...p) => path.join(root, ...p), to = (...p) => path.join(root, 'dist', ...p);

await rm(to(), { recursive: true, force: true });
await cp(from('public'), to(), { recursive: true });
await cp(from('shared'), to('shared'), { recursive: true });
await rename(to('js/net-peer.js'), to('js/net.js'));

const vision = 'node_modules/@mediapipe/tasks-vision';
await mkdir(to('vendor/wasm'), { recursive: true });
await cp(from(vision, 'vision_bundle.mjs'), to('vendor/vision_bundle.mjs'));
for (const f of await readdir(from(vision, 'wasm')))
  if (f.startsWith('vision_wasm')) await cp(from(vision, 'wasm', f), to('vendor/wasm', f));
await cp(from('node_modules/peerjs/dist/peerjs.min.js'), to('vendor/peerjs.min.js'));
console.log('Built dist/');
