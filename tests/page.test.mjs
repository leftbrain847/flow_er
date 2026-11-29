// The page must be one self-contained file (the sprint site check rejects unpinned third-party files).
import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('self-contained: no external scripts, styles, fonts or images', () => {
  assert.doesNotMatch(html, /<script[^>]+src=/i);
  assert.doesNotMatch(html, /<link[^>]+(stylesheet|preload|icon)/i);
  assert.doesNotMatch(html, /url\(\s*['"]?https?:/i);
  assert.doesNotMatch(html, /@import/i);
});

test('has the pieces the game needs', () => {
  for (const id of ['c', 'begin', 'mute', 'msg', 'flower-core']) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(html, /<title>flow\(er\)<\/title>/);
  assert.match(html, /name="viewport"/);
});

test('private by default: no public sprint tag in the source page', () => {
  assert.doesNotMatch(html, /sprint-public/);
});
