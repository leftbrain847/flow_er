#!/usr/bin/env node
// Build the one-file game: inline the self-hosted three.js into index.html -> dist/flower.html.
// The sprint snapshot and the shared link use this file, so nothing loads from a CDN.
//   node scripts/build.mjs [out.html]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const VENDOR_TAG = '<script src="vendor/three.min.js"></script>';

export function inline(html, three) {
  if (!html.includes(VENDOR_TAG)) throw new Error('index.html is missing the vendor three.js tag');
  // Silence r158's deprecation console.warn. It is the first operand of a comma expression, so swap it for
  // `void 0` rather than deleting it (deleting leaves a bare `function(){...}` statement, a syntax error).
  const body = three.replace(/^console\.warn\([^\n]*?\),/, 'void 0,');
  if (body.includes('</script')) throw new Error('vendor script contains </script');
  return html.replace(VENDOR_TAG, () => `<script>\n${body}\n</script>`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const out = resolve(process.argv[2] ?? join(root, 'dist', 'flower.html'));
  const html = inline(readFileSync(join(root, 'index.html'), 'utf8'), readFileSync(join(root, 'vendor', 'three.min.js'), 'utf8'));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
  console.log(`build: ${out} (${(html.length / 1024).toFixed(0)} KB)`);
}
