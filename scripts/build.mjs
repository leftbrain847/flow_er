#!/usr/bin/env node
// Build the one-file game: inline every self-hosted vendor script (three.js, Tone.js, the jam band engine) and the jam
// band's samples into index.html -> dist/flower.html. The sprint snapshot and the shared link use this file, so
// nothing loads from a CDN.
//   node scripts/build.mjs [out.html]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const VENDOR_TAG = '<script src="vendor/three.min.js"></script>';
const SCRIPT_TAG = /<script src="(vendor\/[\w./-]+\.js)"><\/script>/g;
const SAMPLES_TAG = /<script type="application\/json" id="sound-samples" data-vendor="(vendor\/[\w./-]+\.json)"><\/script>/;

// r158's classic build starts with a deprecation console.warn as the first operand of a comma expression:
// swap it for `void 0` rather than deleting it (deleting leaves a bare `function(){...}` statement).
const quietThree = src => src.replace(/^console\.warn\([^\n]*?\),/, 'void 0,');
const safe = (body, name) => { if (/<\/script/i.test(body)) throw new Error(`${name} contains </script`); return body; };

export function inline(html, three) {
  if (!html.includes(VENDOR_TAG)) throw new Error('index.html is missing the vendor three.js tag');
  return html.replace(VENDOR_TAG, () => `<script>\n${safe(quietThree(three), 'three.js')}\n</script>`);
}

export function buildPage(html, read) {
  if (!html.includes(VENDOR_TAG)) throw new Error('index.html is missing the vendor three.js tag');
  let out = html.replace(SCRIPT_TAG, (_, path) => { let src = read(path); if (path.endsWith('three.min.js')) src = quietThree(src); return `<script>\n${safe(src, path)}\n</script>`; });
  out = out.replace(SAMPLES_TAG, (_, path) => { const json = read(path); JSON.parse(json); return `<script type="application/json" id="sound-samples">${safe(json, path)}</script>`; });
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const out = resolve(process.argv[2] ?? join(root, 'dist', 'flower.html'));
  const html = buildPage(readFileSync(join(root, 'index.html'), 'utf8'), p => readFileSync(join(root, p), 'utf8'));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
  console.log(`build: ${out} (${(html.length / 1024).toFixed(0)} KB)`);
}
