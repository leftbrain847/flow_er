// The page and its one-file build must be self-contained (the sprint site check rejects unpinned third-party files).
import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { inline, VENDOR_TAG } from '../scripts/build.mjs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const three = readFileSync(new URL('../vendor/three.min.js', import.meta.url), 'utf8');
const external = s => /<script[^>]+src=["']?https?:|<link[^>]+(stylesheet|preload)|url\(\s*['"]?https?:|@import/i.test(s);

test('source page only loads the self-hosted three.js', () => {
  assert.ok(!external(html));
  assert.equal([...html.matchAll(/<script[^>]+src=/gi)].length, 1);
  assert.ok(html.includes(VENDOR_TAG));
});

test('one-file build inlines three.js and loads nothing', () => {
  const out = inline(html, three);
  assert.doesNotMatch(out, /<script[^>]+src=/i);
  assert.ok(!external(out));
  assert.ok(out.includes('Three.js Authors'), 'license banner kept');
  assert.ok(!out.includes('are deprecated with r150+'), 'deprecation warning silenced');
});

test('inlined three.js still parses and defines THREE', () => {
  const body = inline(VENDOR_TAG, three).replace(/^<script>\n|\n<\/script>$/g, '');
  const ctx = { console: { warn() {}, log() {} } }; ctx.self = ctx; ctx.window = ctx; ctx.globalThis = ctx;
  vm.runInNewContext(body, ctx);
  assert.equal(typeof ctx.THREE.WebGLRenderer, 'function');
});

test('mobile page basics and private by default', () => {
  for (const id of ['begin', 'look', 'colors', 'wform', 'mapbtn', 'map', 'view', 'mute', 'stick', 'msg', 'flower-core']) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(html, /<title>flow\(er\)<\/title>/);
  assert.match(html, /name="viewport"[^>]*user-scalable=no/);
  assert.doesNotMatch(html, /sprint-public/);
});
