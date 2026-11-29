// Runs the game's pure core (the <script id="flower-core"> block in index.html) headless: no browser, no WebGL.
import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const src = html.match(/<script id="flower-core">([\s\S]*?)<\/script>/)[1];
const sandbox = {};
vm.runInNewContext(src + '\nglobalThis.FlowerCore = FlowerCore;', sandbox);
const C = sandbox.FlowerCore;
const M = C.CONFIG.music, W = C.CONFIG.world;

// ---- music (key/mode logic from the jam band) ----
test('diatonic chords stay inside the key and mode', () => {
  const scale = new Set(C.scalePcs(M.keyPc, M.mode));
  for (const n of M.progression) for (const pc of C.romanChord(n, M.keyPc, M.mode).pcs) assert.ok(scale.has(pc), `${n} ${pc}`);
  assert.deepEqual([...C.romanChord('I', 2, 'major').pcs], [2, 6, 9]);   // D F# A
  assert.deepEqual([...C.romanChord('vi', 2, 'major').pcs], [11, 2, 6]); // B D F#
  assert.deepEqual([...C.romanChord('i', 2, 'dorian').pcs], [2, 5, 9]);  // D F A
});

test('every seed note is a chord tone, in range, and moves melodically', () => {
  const r = C.rng(3);
  for (const n of M.progression) {
    const ch = C.romanChord(n, M.keyPc, M.mode); let prev = null;
    for (let i = 0; i < 200; i++) {
      const note = C.seedNote(ch, prev, r(), r, M.leadRange);
      assert.ok(ch.pcs.includes(C.mod(note, 12)) && note >= M.leadRange[0] && note <= M.leadRange[1]);
      if (prev != null) assert.ok(Math.abs(note - prev) <= 14, `leap ${prev}->${note}`);
      prev = note;
    }
  }
});

test('higher seeds sing higher; guide tones rank first', () => {
  const ch = C.romanChord('I', M.keyPc, M.mode), r = C.rng(9);
  const avg = h => { let s = 0; for (let i = 0; i < 300; i++) s += C.seedNote(ch, null, h, r, M.leadRange); return s / 300; };
  assert.ok(avg(0.95) > avg(0.05) + 8);
  assert.deepEqual([0, 7, 4, 11].sort((a, b) => C.rankInterval(a) - C.rankInterval(b)), [4, 11, 7, 0]);
});

test('pad voice-leads by small steps', () => {
  let v = C.voicePad(null, C.romanChord('I', 2, 'major'), M.padRange, 4);
  for (const n of M.progression.slice(1)) {
    const ch = C.romanChord(n, 2, 'major'), next = C.voicePad(v, ch, M.padRange, 4);
    next.forEach(p => assert.ok(ch.pcs.includes(C.mod(p, 12))));
    assert.ok(next.reduce((s, p, i) => s + Math.abs(p - v[i]), 0) <= 12, n);
    v = next;
  }
});

// ---- world ----
test('the world has meadows, fields and ponds', () => {
  const seen = new Set();
  for (let x = -300; x <= 300; x += 3) for (let z = -300; z <= 300; z += 3) seen.add(C.zoneAt(x, z));
  for (const z of ['meadow', 'field', 'pond', 'shore']) assert.ok(seen.has(z), z);
});

test('chunks are deterministic and plants sit in the right zones', () => {
  const a = C.generateChunk(1, -2), b = C.generateChunk(1, -2);
  assert.deepEqual(JSON.stringify(a), JSON.stringify(b));
  let n = 0;
  for (let cx = -3; cx <= 3; cx++) for (let cz = -3; cz <= 3; cz++) {
    const ch = C.generateChunk(cx, cz);
    for (const p of ch.plants) {
      n++;
      const z = C.zoneAt(p.x, p.z);
      if (p.kind === 'lily') assert.equal(z, 'pond'); else if (p.kind === 'reeds') assert.equal(z, 'shore'); else assert.ok(z === 'meadow' || z === 'field', `${p.kind} in ${z}`);
      assert.ok(p.x >= cx * W.chunk && p.x < (cx + 1) * W.chunk);
    }
    assert.ok(ch.seeds.length >= W.seedsPerChunk[0] && ch.seeds.length <= W.seedsPerChunk[1]);
  }
  assert.ok(n > 500, `only ${n} plants`);
});

test('chunk geometry is well-formed: aligned attributes, finite, UVs in the atlas, per-plant ranges', () => {
  for (const [cx, cz] of [[0, 0], [2, 1], [-1, 3]]) {
    const ch = C.generateChunk(cx, cz), g = C.chunkGeometry(ch);
    const nv = g.pos.length / 3;
    assert.equal(g.uv.length, nv * 2); assert.equal(g.motion.length, nv * 2); assert.equal(g.bloom.length, nv);
    assert.equal(g.idx.length % 3, 0);
    for (const v of g.pos) assert.ok(Number.isFinite(v));
    for (const v of g.uv) assert.ok(v >= 0 && v <= 1);
    for (const i of g.idx) assert.ok(i < nv);
    assert.equal(g.ranges.length, ch.plants.length);
    assert.equal(g.ranges.reduce((s, [, n]) => s + n, 0), nv);
    assert.ok(nv < 60000, `${nv} vertices is too many for a phone`);
  }
  const pg = C.playerGeometry(); assert.equal(pg.uv.length, pg.pos.length / 3 * 2);
});

test('plate scale: giant flower heads tower over the small player flower', () => {
  const heads = [];
  for (let cx = -3; cx <= 3; cx++) for (let cz = -3; cz <= 3; cz++) for (const p of C.generateChunk(cx, cz).plants) if (p.kind === 'flower') heads.push(p.headR * 2);
  const eye = C.CONFIG.player.eye;
  assert.ok(Math.max(...heads) > 2, 'some heads are over 2 units across');
  assert.ok(Math.min(...heads) > eye * 3, 'every big head is several times the player eye height');
});

// ---- breeze + ripples ----
test('breeze is deterministic and bounded', () => {
  const B = C.CONFIG.breeze;
  assert.deepEqual(C.breeze(3, 4, 5), C.breeze(3, 4, 5));
  for (let t = 0; t < 60; t += 0.7) for (let x = -50; x < 50; x += 7) { const [dx, dz] = C.breeze(x, x * 0.3, t); assert.ok(Math.hypot(dx, dz) <= B.amp + B.gustAmp + 1e-9); }
});

test('a ripple ring pushes outward and lifts, then fades', () => {
  const R = C.CONFIG.ripple, rp = [{ x: 0, z: 0, t0: 0, amp: 1 }], t = 1, rad = t * R.speed;
  const on = C.rippleField(rad, 0, t, rp);
  assert.ok(on.px > 0.2 && Math.abs(on.pz) < 1e-9 && on.lift > 0);
  assert.equal(C.rippleField(rad + R.band * 2, 0, t, rp).lift, 0, 'nothing outside the band');
  assert.equal(C.rippleField(rad, 0, R.life + 0.1, rp).lift, 0, 'gone after its life');
  assert.equal(C.rippleField(1, 1, 1, [undefined, null]).lift, 0, 'empty slots are skipped');
});

test('big ripples get their own slots; small ones recycle the oldest', () => {
  const R = C.CONFIG.ripple, slots = [];
  const big = C.addRipple(slots, true, 0, 0, 0, 1);
  assert.ok(big < R.bigSlots);
  const ks = []; for (let i = 0; i < R.smallSlots + 3; i++) ks.push(C.addRipple(slots, false, i, 0, i + 1, 0.3));
  assert.ok(ks.every(k => k >= R.bigSlots && k < R.bigSlots + R.smallSlots));
  assert.equal(slots[big].amp, 1, 'seed ripple survives a flurry of footsteps');
});

test('collecting a seed wakes nearby plants only, capped at full bloom', () => {
  const plants = C.generateChunk(0, 0).plants.map(p => ({ ...p, target: W.startBloom }));
  const p0 = plants[0];
  for (let i = 0; i < 10; i++) C.applyCollect(plants, p0.x, p0.z);
  assert.equal(p0.target, 1);
  const far = plants.find(p => Math.hypot(p.x - p0.x, p.z - p0.z) > W.bloomRadius);
  assert.equal(far.target, W.startBloom);
  assert.ok(C.seedReached(0, 0, { x: 0.2, z: 0.1 }) && !C.seedReached(0, 0, { x: 2, z: 0 }));
});

test('look presets: bigger and denser worlds, unknown names ignored', () => {
  const count = name => { C.setStyle(name); let n = 0, h = 0; for (let cx = -2; cx <= 2; cx++) for (let cz = -2; cz <= 2; cz++) for (const p of C.generateChunk(cx, cz).plants) { n++; if (p.kind === 'flower') h = Math.max(h, p.headR); } return { n, h }; };
  const lush = count('lush'), over = count('overgrown'), tower = count('towering');
  assert.ok(over.n > lush.n * 1.3, 'overgrown is denser');
  assert.ok(tower.h > lush.h * 1.5, 'towering heads are bigger');
  assert.equal(C.setStyle('nope'), 'towering');
  C.setStyle('lush');
  for (const name of Object.keys(C.CONFIG.styles)) { C.setStyle(name); const g = C.chunkGeometry(C.generateChunk(0, 0)); assert.ok(g.pos.length / 3 < 60000, `${name}: ${g.pos.length / 3} vertices`); for (const v of g.pos) assert.ok(Number.isFinite(v)); }
  C.setStyle('lush');
});

test('color schemes: complete, valid, and ink stands out from paper and ground', () => {
  const lum = h => { const n = parseInt(h.slice(1), 16), c = [16, 8, 0].map(s => ((n >> s) & 255) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const keys = Object.keys(C.CONFIG.palettes.coral);
  assert.ok(Object.keys(C.CONFIG.palettes).length >= 6);
  for (const [name, pal] of Object.entries(C.CONFIG.palettes)) {
    assert.deepEqual(Object.keys(pal), keys, name);
    for (const v of Object.values(pal)) assert.match(v, /^#[0-9a-f]{6}$/, `${name} ${v}`);
    assert.ok(contrast(pal.ink, pal.paper) > 3, `${name}: ink vs paper ${contrast(pal.ink, pal.paper).toFixed(2)}`);
    assert.ok(contrast(pal.ink, pal.ground) > 1.6, `${name}: ink vs ground ${contrast(pal.ink, pal.ground).toFixed(2)}`);
  }
  assert.equal(C.setPalette('celadon'), 'celadon'); assert.equal(C.CONFIG.palette.ink, C.CONFIG.palettes.celadon.ink);
  assert.equal(C.setPalette('nope'), 'celadon');
  C.setPalette('coral');
});

test('overhead camera: map view looks down, full tilt reaches the horizon and loads farther', () => {
  const down = C.overheadCamera(0, 0, 0, 0), side = C.overheadCamera(0, 0, 0, 1);
  const slope = c => (c.pos[1] - c.look[1]) / Math.hypot(c.pos[0] - c.look[0], c.pos[2] - c.look[2]);
  assert.ok(slope(down) > 5, 'near-vertical at tilt 0');
  assert.ok(slope(side) < 0.3, 'close to horizontal at full tilt (76° from straight down)');
  assert.ok(side.fogFar > down.fogFar * 2 && side.rings > down.rings);
  assert.ok(down.pos[1] > 10 && side.pos[1] > 1, 'never under the ground');
});

test('far chunks are cheap silhouettes', () => {
  for (const name of Object.keys(C.CONFIG.styles)) {
    C.setStyle(name);
    const ch = C.generateChunk(1, 1), near = C.chunkGeometry(ch, undefined, 0), far = C.chunkGeometry(ch, undefined, 1);
    assert.ok(far.pos.length < near.pos.length / 5, `${name}: far ${far.pos.length / 3} vs near ${near.pos.length / 3}`);
    assert.equal(far.ranges.length, ch.plants.length);
    for (const v of far.pos) assert.ok(Number.isFinite(v));
  }
  C.setStyle('overgrown');
});
