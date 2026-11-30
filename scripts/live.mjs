#!/usr/bin/env node
// Publish the living version: the current build as live/<project>.html, opted in to the public sprint site.
// The index links it next to the frozen day builds and the homepage tile opens it. Unlike snapshots, it is rewritten
// whenever the game changes.
//   node scripts/build.mjs && node scripts/live.mjs [dist/flower.html]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { makePublic } from './snapshot.mjs';

export const LIVE_DIR = 'live';
export function livePath(project) { return `${LIVE_DIR}/${project}.html`; }

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const cfg = JSON.parse(readFileSync(join(root, 'sprint.config.json'), 'utf8'));
  const page = process.argv[2] ?? join(root, 'dist', 'flower.html');
  const out = join(root, livePath(cfg.project));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, makePublic(readFileSync(page, 'utf8')));
  console.log(`live: ${out}`);
}
