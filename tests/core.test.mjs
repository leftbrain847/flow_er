// Runs the game's pure core (the <script id="flower-core"> block in index.html) headless, no browser needed.
import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const src = html.match(/<script id="flower-core">([\s\S]*?)<\/script>/)[1];
const sandbox = {};
vm.runInNewContext(src + '\nglobalThis.FlowerCore = FlowerCore;', sandbox);
const C = sandbox.FlowerCore;
const M = C.CONFIG.music;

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
    const ch = C.romanChord(n, M.keyPc, M.mode);
    let prev = null;
    for (let i = 0; i < 200; i++) {
      const note = C.seedNote(ch, prev, r(), r, M.leadRange);
      assert.ok(ch.pcs.includes(C.mod(note, 12)), `${note} not in ${n}`);
      assert.ok(note >= M.leadRange[0] && note <= M.leadRange[1]);
      if (prev != null) assert.ok(Math.abs(note - prev) <= 14, `leap ${prev}->${note}`);
      prev = note;
    }
  }
});

test('high seeds sing higher than low seeds on average', () => {
  const ch = C.romanChord('I', M.keyPc, M.mode), r = C.rng(9);
  const avg = h => { let s = 0; for (let i = 0; i < 300; i++) s += C.seedNote(ch, null, h, r, M.leadRange); return s / 300; };
  assert.ok(avg(0.95) > avg(0.05) + 8);
});

test('guide tones rank first (3rd, then 7th/9th, then 5th, then root)', () => {
  assert.deepEqual([0, 7, 4, 11].sort((a, b) => C.rankInterval(a) - C.rankInterval(b)), [4, 11, 7, 0]);
});

test('pad voice-leads by small steps between chords', () => {
  let v = C.voicePad(null, C.romanChord('I', 2, 'major'), M.padRange, 4);
  for (const n of M.progression.slice(1)) {
    const ch = C.romanChord(n, 2, 'major'), next = C.voicePad(v, ch, M.padRange, 4);
    next.forEach(p => assert.ok(ch.pcs.includes(C.mod(p, 12))));
    const moved = next.reduce((s, p, i) => s + Math.abs(p - v[i]), 0);
    assert.ok(moved <= 12, `${n} moved ${moved}`);
    v = next;
  }
});

test('breeze is deterministic, bounded, and ripples push outward', () => {
  const a = C.displace(300, 200, 5, 1200, []), b = C.displace(300, 200, 5, 1200, []);
  assert.deepEqual(a, b);
  const B = C.CONFIG.breeze;
  for (let t = 0; t < 40; t += 0.37) for (let x = 0; x < 1200; x += 97) {
    const d = C.displace(x, 300, t, 1200, []);
    assert.ok(Math.abs(d.dx) <= B.amp + B.gustAmp + 1e-9);
  }
  const rp = [{ x: 0, y: 0, age: 0.5 }], rad = 0.5 * C.CONFIG.ripple.speed;
  const with_ = C.displace(rad, 0, 5, 1200, rp), without = C.displace(rad, 0, 5, 1200, []);
  assert.ok(with_.dx > without.dx + 5, 'ripple pushes the stroke away from its center');
  const calm = C.displace(300, 200, 5, 1200, [], { reduced: true });
  assert.ok(Math.abs(calm.dx) <= Math.abs(a.dx) + 1e-9, 'reduced motion is calmer');
});

test('collecting a seed wakes nearby flowers only, capped at full bloom', () => {
  const plants = C.generatePlants(1200, 800, 7);
  assert.deepEqual(plants.map(p => p.x), C.generatePlants(1200, 800, 7).map(p => p.x), 'same seed, same meadow');
  const p0 = plants[0], hx = p0.x + p0.lean, hy = p0.baseY - p0.height;
  const before = plants.map(p => p.target);
  for (let i = 0; i < 10; i++) C.applyCollect(plants, hx, hy);
  assert.equal(p0.target, 1);
  assert.equal(plants.at(-1).target, before.at(-1), 'far flower untouched');
  for (let i = 0; i < 400; i++) C.stepBloom(p0, 0.05);
  assert.ok(p0.bloom > 0.99);
  assert.ok(C.meadowBloom(plants) > C.CONFIG.world.startBloom);
});
