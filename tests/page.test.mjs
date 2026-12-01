// The page and its one-file build must be self-contained (the sprint site check rejects unpinned third-party files).
import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { inline, buildPage, VENDOR_TAG } from '../scripts/build.mjs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const three = readFileSync(new URL('../vendor/three.min.js', import.meta.url), 'utf8');
const external = s => /<script[^>]+src=["']?https?:|<link[^>]+(stylesheet|preload)|url\(\s*['"]?https?:|@import/i.test(s);

test('source page only loads the self-hosted three.js', () => {
  assert.ok(!external(html));
  const srcs = [...html.matchAll(/<script[^>]+src="([^"]+)"/gi)].map(m => m[1]);
  assert.deepEqual(srcs, ['vendor/three.min.js', 'vendor/tone.js', 'vendor/jamband/engine.js'], 'only self-hosted vendor scripts');
  assert.ok(html.includes(VENDOR_TAG));
});

test('one-file build inlines every vendor script and the samples, and loads nothing', () => {
  const out = buildPage(html, p => readFileSync(new URL('../' + p, import.meta.url), 'utf8'));
  assert.ok(out.includes('id="sound-samples">{'), 'samples embedded');
  assert.ok(out.includes('SOUND.transport'), 'jam band engine embedded');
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

test('the living version is live/<project>.html and opts in to the public site', async () => {
  const { livePath } = await import('../scripts/live.mjs');
  assert.equal(livePath('flow(er)'), 'live/flow(er).html');
  const live = readFileSync(new URL('../live/flow(er).html', import.meta.url), 'utf8');
  assert.equal(live.match(/<meta name="sprint-public" content="yes">/g)?.length, 1);
  assert.ok(live.includes('SOUND.transport') && live.includes('id="flower-core"'), 'it is the current build');
});
