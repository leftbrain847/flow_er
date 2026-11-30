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
      if (p.kind === 'lily' || p.kind === 'weed') assert.equal(z, 'pond'); else if (p.kind === 'reeds') assert.equal(z, 'shore'); else assert.ok(z === 'meadow' || z === 'field', `${p.kind} in ${z}`);
      assert.ok(p.x >= cx * W.chunk && p.x < (cx + 1) * W.chunk);
    }
    const ground = ch.seeds.filter(x => !x.onHead && !x.deep && !x.sky).length; assert.ok(ground >= W.seedsPerChunk[0] && ground <= W.seedsPerChunk[1]);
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
  const pg = C.bugGeometry(); assert.equal(pg.uv.length, pg.pos.length / 3 * 2);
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

test('paint: a seed washes full color nearby, walking only tints, and paint never goes back', () => {
  const PT = C.CONFIG.paint, f = new Map();
  C.paintBrush(f, 0, 0, PT.seedRadius, 1, 1);
  assert.equal(C.paintAt(f, 0, 0), 1, 'full color at the seed');
  assert.equal(C.paintAt(f, PT.seedRadius * 1.5, 0), 0, 'nothing beyond the brush');
  assert.ok(C.paintAt(f, PT.seedRadius * 0.6, 0) < 1 && C.paintAt(f, PT.seedRadius * 0.6, 0) >= 0, 'soft edge');
  const w = new Map(); for (let i = 0; i < 100; i++) C.paintBrush(w, 50, 50, PT.walkRadius, 0.2, PT.walkCap);
  assert.ok(Math.abs(C.paintAt(w, 50, 50) - PT.walkCap) < 1e-9, 'walking caps at a tint');
  const before = C.paintAt(f, 0, 0); assert.deepEqual(C.paintBrush(f, 0, 0, 3, 0.2, 0.4), [], 'a weaker brush never lowers paint');
  assert.equal(C.paintAt(f, 0, 0), before);
});

test('paint saves and loads compactly, and ignores junk', () => {
  const f = new Map(); C.paintBrush(f, 3, -7, 6, 0.7, 1);
  const back = C.unpackPaint(JSON.parse(JSON.stringify(C.packPaint(f))));
  assert.equal(back.size, f.size);
  for (const [k, v] of f) assert.ok(Math.abs(back.get(k) - v) <= 1 / 255 + 1e-9, k);
  assert.equal(C.unpackPaint({ 'x,y': 9, '1,2': -3, '__proto__': 5, '4,5': 999 }).size, 1);
  assert.equal(C.unpackPaint(null).size, 0);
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

// ---- the bug ----
const aFlower = () => { for (let cx = 0; cx < 6; cx++) { const p = C.generateChunk(cx, 0).plants.find(q => q.kind === 'flower' && q.el > 0.5 && q.h > 2); if (p) return p; } throw new Error('no flower'); };

test('bug walks on the ground and climbs a stem it walks into', () => {
  const p = aFlower(), PL = C.CONFIG.player;
  const bug = C.newBug(p.x, p.z - PL.climbReach * 0.8, 0);  // facing +z, toward the stem
  let ev = null; for (let i = 0; i < 5 && !ev; i++) ev = C.stepBug(bug, 1, 0, 0.05, [p]);
  assert.equal(ev, 'climb'); assert.equal(bug.mode, 'stem');
  let y0 = bug.y; for (let i = 0; i < 10; i++) C.stepBug(bug, 1, 0, 0.05, [p]);
  assert.ok(bug.y > y0, 'goes up');
  const steps = []; for (let i = 0; i < 2000 && bug.mode === 'stem'; i++) steps.push(C.stepBug(bug, 1, 0, 0.05, [p]));
  assert.equal(bug.mode, 'head'); assert.ok(steps.includes('top'));
  const top = C.stemPoint(p, 1); assert.ok(Math.hypot(bug.x - top[0], bug.y - top[1], bug.z - top[2]) < p.headR, 'stands on the head');
});

test('walking off a flower head drifts down and lands; backing down a stem returns to the ground', () => {
  const p = aFlower(), bug = C.newBug(p.x, p.z, 0);
  Object.assign(bug, { mode: 'head', plant: p, a: 0, e: 0, hl: 0.3 });
  const evs = []; for (let i = 0; i < 4000 && bug.mode !== 'ground'; i++) { const e = C.stepBug(bug, 1, 0, 0.05, [p]); if (e) evs.push(e); }
  assert.deepEqual(evs, ['leap', 'land']); assert.equal(bug.y, 0);
  const b2 = C.newBug(p.x, p.z, 0); Object.assign(b2, { mode: 'stem', plant: p, u: 0.3 });
  let ev; for (let i = 0; i < 2000 && b2.mode === 'stem'; i++) ev = C.stepBug(b2, -1, 0, 0.05, [p]);
  assert.equal(ev, 'down'); assert.equal(b2.mode, 'ground');
  assert.ok(Math.hypot(b2.x - p.x, b2.z - p.z) > C.CONFIG.player.climbReach, 'steps clear so it does not re-climb at once');
});

test('bug pose: up is the head normal on a flower, outward on a stem; vectors are unit length', () => {
  const p = aFlower(), bug = C.newBug(p.x, p.z, 1);
  for (const st of [{ mode: 'ground' }, { mode: 'stem', plant: p, u: 0.5 }, { mode: 'head', plant: p, a: 0.2, e: -0.1, hl: 1 }]) {
    Object.assign(bug, st); const ps = C.bugPose(bug);
    for (const v of [ps.fwd, ps.up]) assert.ok(Math.abs(Math.hypot(...v) - 1) < 1e-6);
    if (st.mode === 'head') assert.deepEqual(ps.up, C.headFrame(p).n);
  }
});

test('some seeds rest in flower heads, high enough that only climbing reaches them', () => {
  let n = 0;
  for (let cx = -2; cx <= 2; cx++) for (let cz = -2; cz <= 2; cz++) for (const s of C.generateChunk(cx, cz).seeds) if (s.onHead) {
    n++; assert.ok(s.y > 1, `head seed at ${s.y.toFixed(2)}`);
    assert.ok(!C.seedReached(s.x, s.z, s, undefined, 0, s.y), 'not from the ground');
    assert.ok(C.seedReached(s.x, s.z, s, undefined, s.y - 0.1, s.y), 'yes from the flower');
  }
  assert.ok(n > 10, `only ${n} head seeds`);
});

test('bug model is well-formed', () => {
  for (const g of [C.bugGeometry(), C.legGeometry()]) {
    assert.equal(g.uv.length, g.pos.length / 3 * 2);
    for (const v of g.pos) assert.ok(Number.isFinite(v));
    for (const i of g.idx) assert.ok(i < g.pos.length / 3);
  }
});

// ---- ponds and the tadpole ----
const deepSpot = () => { for (let x = -200; x < 200; x += 1) for (let z = -200; z < 200; z += 1) if (C.pondDepth(x, z) > 1.5) return [x, z]; throw new Error('no deep water'); };

test('ponds have depth: zero on land, deepening from the shore', () => {
  const W = C.CONFIG.world; let land = 0, deep = 0;
  for (let x = -150; x < 150; x += 2) for (let z = -150; z < 150; z += 2) {
    const d = C.pondDepth(x, z), pv = C.pondValue(x, z);
    if (pv <= W.pondThreshold) { assert.equal(d, 0); land++; } else { assert.ok(d >= 0 && d <= C.CONFIG.water.depth); if (d > 1) deep++; }
  }
  assert.ok(land > 0 && deep > 0);
});

test('tadpole swims where it is pointed, stays between bed and surface, never leaves the water', () => {
  const TP = C.CONFIG.tadpole, [x, z] = deepSpot(), t = { x, y: -0.5, z };
  for (let i = 0; i < 400; i++) C.stepTadpole(t, 1, 0.05, C.orbitDir(0.3, 1.2));      // up and forward
  assert.ok(Math.abs(t.y + TP.surfaceGap) < 1e-9, 'stops just under the surface');
  for (let i = 0; i < 400; i++) C.stepTadpole(t, 1, 0.05, C.orbitDir(0.3, -1.5));     // dive
  assert.ok(t.y >= -C.pondDepth(t.x, t.z) + TP.bedGap - 1e-6, 'never through the bed');
  const evs = new Set(); for (let i = 0; i < 4000; i++) { evs.add(C.stepTadpole(t, 1, 0.05, C.orbitDir(1.1, 0))); assert.ok(C.pondDepth(t.x, t.z) >= TP.minDepth - 1e-9, 'still in the water'); }
  assert.ok(evs.has('shallows'), 'reached the shallows and slid along them');
});

test('orbit camera direction covers all the way around and nearly straight up and down', () => {
  const pm = C.CONFIG.tadpole.pitchMax;
  assert.ok(pm > 1.5 && pm < Math.PI / 2, '~88° each way: a 180° vertical orbit without flipping');
  const up = C.orbitDir(0, pm), down = C.orbitDir(2, -pm);
  assert.ok(up[1] > 0.99 && down[1] < -0.99);
  for (let a = 0; a < 6.28; a += 0.5) assert.ok(Math.abs(Math.hypot(...C.orbitDir(a, 0.3)) - 1) < 1e-9);
});

test('ponds hold deep seeds, weeds on the bed and frog-egg spots on shores', () => {
  let deepSeeds = 0, weeds = 0, spots = 0;
  for (let cx = -4; cx <= 4; cx++) for (let cz = -4; cz <= 4; cz++) {
    const ch = C.generateChunk(cx, cz);
    for (const s of ch.seeds) if (s.deep) { deepSeeds++; assert.ok(s.y < -0.3 && s.y > -C.pondDepth(s.x, s.z)); assert.ok(!C.seedReached(s.x, s.z, s, undefined, 0, s.y), 'not from the surface'); }
    for (const p of ch.plants) if (p.kind === 'weed') { weeds++; assert.ok(Math.abs(p.y0 + C.pondDepth(p.x, p.z)) < 1e-9, 'rooted on the bed'); }
    for (const sp of ch.spots) { spots++; assert.equal(C.zoneAt(sp.x, sp.z), 'shore'); }
  }
  assert.ok(deepSeeds > 5 && weeds > 5 && spots > 2, `${deepSeeds} deep seeds, ${weeds} weeds, ${spots} spots`);
});

test('tail waves more when swimming hard', () => {
  const amp = e => Math.max(...C.tailSpine(1, e).map(p => Math.abs(p[0])));
  assert.ok(amp(1) > amp(0) * 2);
  assert.equal(C.tailSpine(0, 0.5).length, 11);
});

test('shore line math: the analytic gradient used by the shader matches the pond field', () => {
  // mirrors shoreDist() in the ground shader: if pondValue changes, this test catches a stale gradient
  const grad = (x, z) => { const a = x * 0.071 + 1.3, b = z * 0.063 - 0.7, c = (x + z) * 0.041 + 2.1, d = x * 0.13 - z * 0.11; return [0.071 * Math.cos(a) * Math.cos(b) + 0.0246 * Math.cos(c) - 0.0455 * Math.sin(d), -0.063 * Math.sin(a) * Math.sin(b) + 0.0246 * Math.cos(c) + 0.0385 * Math.sin(d)]; };
  const h = 1e-4;
  for (const [x, z] of [[0, 0], [13, -40], [-77, 21], [150, 150]]) {
    const [gx, gz] = grad(x, z);
    assert.ok(Math.abs(gx - (C.pondValue(x + h, z) - C.pondValue(x - h, z)) / (2 * h)) < 1e-4);
    assert.ok(Math.abs(gz - (C.pondValue(x, z + h) - C.pondValue(x, z - h)) / (2 * h)) < 1e-4);
  }
});

// ---- nothing passes through ----
const stemAt = (x, z) => ({ kind: 'flower', x, z, h: 3, lx: 0, lz: 0, ph: 0, wig: 0, stemW: 0.06, headR: 0.8, az: 0, el: 1, leaves: [] });

test('walking straight at a stem climbs it; brushing past steers around without input change', () => {
  const p = stemAt(0, 1), r = C.obstacleRadius(p);
  const head = C.newBug(0, 0.6, 0); let ev = null; for (let i = 0; i < 20 && !ev; i++) ev = C.stepBug(head, 1, 0, 0.05, [p]);
  assert.equal(ev, 'climb', 'head-on climbs');
  // aimed so the path would clip the stem: steering bends it away, and it never enters the stem
  const b = C.newBug(0.12, -1, 0); let minD = Infinity;
  for (let i = 0; i < 120; i++) { C.stepBug(b, 1, 0, 0.05, [p]); minD = Math.min(minD, Math.hypot(b.x - p.x, b.z - p.z)); if (b.mode !== 'ground') break; }
  assert.equal(b.mode, 'ground', 'a glancing approach does not climb');
  assert.ok(minD >= r - 1e-9, `never inside the stem (closest ${minD.toFixed(3)} vs ${r.toFixed(3)})`);
  assert.ok(b.x > 0.12 + 0.05, 'steered to the side it was already on');
  assert.ok(b.z > 1.5, 'and carried on past');
});

test('pushed into a stem from any side, the bug slides around the surface', () => {
  const p = stemAt(0, 0), r = C.obstacleRadius(p);
  for (let a = 0; a < 6.28; a += 0.7) { const b = C.newBug(Math.cos(a) * 0.01, Math.sin(a) * 0.01, a); C.avoid(b, [p], 0.05, 0); assert.ok(Math.abs(Math.hypot(b.x, b.z) - r) < 1e-9); }
  assert.equal(C.obstacleRadius({ kind: 'tuft' }), 0, 'grass is soft: brushed aside, not solid');
});

test('nymph model is well-formed and longer than the tadpole body', () => {
  const n = C.nymphBody(), t = C.tadpoleBody();
  assert.equal(n.uv.length, n.pos.length / 3 * 2);
  for (const v of n.pos) assert.ok(Number.isFinite(v));
  const len = g => { let a = Infinity, b = -Infinity; for (let i = 2; i < g.pos.length; i += 3) { a = Math.min(a, g.pos[i]); b = Math.max(b, g.pos[i]); } return b - a; };
  assert.ok(len(n) > len(t) * 1.5, 'segmented and long');
});

// ---- the dragonfly ----
const landSpot = () => { for (let x = 0; x < 200; x++) if (!C.isWater(x, 0) && !C.isWater(x + 30, 0)) return x; throw new Error('no land'); };

test('dragonfly: pushes to boost, pulls back to hover, climbs and dives with pitch, rides the wind', () => {
  const D = C.CONFIG.dragonfly, x0 = landSpot();
  const f = { x: x0, y: 5, z: 0, h: 0, p: 0 };
  for (let i = 0; i < 100; i++) C.stepFly(f, 1, 0, 0.05); assert.ok(f.speed > D.boost * 0.95, 'boost');
  for (let i = 0; i < 200; i++) C.stepFly(f, -1, 0, 0.05); assert.ok(f.speed < D.hover * 1.1, 'hover');
  const y0 = f.y; f.p = 0.6; for (let i = 0; i < 40; i++) C.stepFly(f, 0, 0, 0.05); assert.ok(f.y > y0, 'climbs');
  f.p = 5; C.stepFly(f, 0, 0, 0.05); assert.equal(f.p, D.pitchMax, 'pitch is clamped');
  const g = { x: x0, y: 5, z: 0, h: 0, p: 0, speed: 0 }, still = { ...g };
  for (let i = 0; i < 20; i++) { C.stepFly(g, -1, 0, 0.05, [0.1, 0]); C.stepFly(still, -1, 0, 0.05, [0, 0]); }
  assert.ok(g.x > still.x + 0.05, 'a gust carries it');
});

test('dragonfly lands gently on land (becomes the bug) but never on water, and never below its floor', () => {
  const D = C.CONFIG.dragonfly, x0 = landSpot();
  const f = { x: x0, y: 2, z: 0, h: 0, p: -0.8, speed: 0.3 }; let ev = null;
  for (let i = 0; i < 400 && !ev; i++) { ev = C.stepFly(f, -1, 0, 0.05); assert.ok(f.y >= D.minY - 1e-9); }
  assert.equal(ev, 'land');
  let wx = null; for (let x = -200; x < 200 && wx == null; x++) if (C.pondDepth(x, 0) > 1) wx = x;
  const w = { x: wx, y: 1, z: 0, h: Math.PI / 2, p: -0.8, speed: 0.3 };   // over a pond, heading along it
  for (let i = 0; i < 30; i++) assert.notEqual(C.stepFly(w, -1, 0, 0.05), 'land');
});

test('sky seeds float high over land, out of reach from the ground', () => {
  let n = 0;
  for (let cx = -3; cx <= 3; cx++) for (let cz = -3; cz <= 3; cz++) for (const s of C.generateChunk(cx, cz).seeds) if (s.sky) { n++; assert.ok(s.y >= 3 && !C.isWater(s.x, s.z)); assert.ok(!C.seedReached(s.x, s.z, s, undefined, 0, s.y)); }
  assert.ok(n > 20, `${n} sky seeds`);
});

test('dragonfly and wing models are well-formed', () => {
  for (const g of [C.dragonflyBody(), C.wingGeometry()]) { assert.equal(g.uv.length, g.pos.length / 3 * 2); for (const v of g.pos) assert.ok(Number.isFinite(v)); for (const v of g.uv) assert.ok(v >= 0 && v <= 1); }
});

// ---- creatures ----
test('koi wander but never leave the pond, and dart when a ripple reaches them', () => {
  const CR = C.CONFIG.creatures; let start = null;
  for (let x = -150; x < 150 && !start; x += 1) for (let z = -150; z < 150; z += 1) if (C.pondDepth(x, z) > 1.5) { start = [x, z]; break; }
  const k = { x: start[0], z: start[1], h: 0, seed: 1 };
  for (let i = 0; i < 6000; i++) { C.stepKoi(k, 0.05, [], i * 0.05); assert.ok(C.pondDepth(k.x, k.z) >= CR.koiMinDepth * 0.6 - 1e-9, 'stays in the water'); assert.ok(k.y < 0); }
  const calm = { ...k, dart: 0 }, hit = { ...k, dart: 0 };
  C.stepKoi(calm, 0.05, [], 100); C.stepKoi(hit, 0.05, [{ x: k.x - 0.6, z: k.z, t0: 99.75, amp: 1 }], 100);
  assert.ok(hit.dart > 0 && Math.hypot(hit.x - k.x, hit.z - k.z) > Math.hypot(calm.x - k.x, calm.z - k.z), 'darts');
});

test('moths follow a moving point and stay airborne', () => {
  const m = { x: 5, y: 1, z: 5, seed: 0.4 };
  for (let i = 0; i < 400; i++) { const tgt = [i * 0.02, 0.6, 0]; C.stepMoth(m, tgt, 0.05, i * 0.05); assert.ok(m.y >= 0.08); }
  assert.ok(Math.hypot(m.x - 8, m.z) < 2.5, `keeps up (${m.x.toFixed(2)}, ${m.z.toFixed(2)})`);
});

// ---- bending out of the way ----
test('bend field: a stamp pushes outward and along the motion; it springs back with a gentle overshoot and settles', () => {
  const f = C.makeBendField();
  C.bendStamp(f, 0, 0.05, 0, 0.3, 1, 0, 1);
  const [ex] = C.bendAt(f, 0.2, 0), [wx] = C.bendAt(f, -0.2, 0), [, nz] = C.bendAt(f, 0, 0.2);
  assert.ok(ex > 0.2 && wx < 0 && nz > 0.1, 'outward from the centre');
  assert.ok(ex > Math.abs(wx), 'more along the direction of motion');
  let peak = ex, minAfter = 0, t = 0;
  while (t < 4) { C.bendStep(f, 1 / 60); t += 1 / 60; const [d] = C.bendAt(f, 0.2, 0); minAfter = Math.min(minAfter, d); }
  assert.ok(minAfter < 0 && -minAfter < peak * 0.35, `springs past rest a little (${minAfter.toFixed(3)})`);
  assert.equal(C.bendAt(f, 0.2, 0)[0], 0); assert.equal(f.live, false, 'settled and idle');
});

test('bend field stays stable under constant stamping and long frames, and stays anchored to the world when it recentres', () => {
  const f = C.makeBendField();
  for (let i = 0; i < 3000; i++) { C.bendStamp(f, Math.sin(i * 0.01) * 2, 0, Math.cos(i * 0.013) * 2, 0.4, 1, 0, 1); C.bendStep(f, i % 50 ? 1 / 60 : 0.5); }
  for (const a of [f.dx, f.dz, f.vx, f.vz]) for (const v of a) assert.ok(Number.isFinite(v));
  for (const v of f.dx) assert.ok(Math.abs(v) <= 1);
  const g = C.makeBendField(); C.bendStamp(g, 1, 0, 1, 0.3, 0, 0, 1); const before = C.bendAt(g, 1.2, 1);
  assert.ok(C.bendRecenter(g, 6, 5)); assert.deepEqual(C.bendAt(g, 1.2, 1), before, 'same world spot, same value');
});

test('bending rotates about the pivot: no stretching, tip moves along the push, and only parts at the pusher height bend', () => {
  const pivot = [0, 0, 0], tip = [0, 1, 0], mid = [0, 0.5, 0], len = 1;
  const t2 = C.bendPoint(tip, pivot, len, 1, [1, 0], 0.05), m2 = C.bendPoint(mid, pivot, len, 1, [1, 0], 0.05);
  assert.ok(Math.abs(Math.hypot(...t2) - 1) < 1e-9 && Math.abs(Math.hypot(...m2) - 0.5) < 1e-9, 'distances to the pivot are kept');
  assert.ok(t2[0] > 0.5 && t2[1] < 1, 'tip folds toward the push');
  assert.ok(Math.atan2(t2[0], t2[1]) > Math.atan2(m2[0], m2[1]), 'curls more toward the tip');
  assert.deepEqual(C.bendPoint(tip, [0, 2, 0], len, 1, [1, 0], 0.05), tip, "a leaf 2 m up is out of a beetle's reach");
  assert.deepEqual(C.bendPoint(tip, pivot, len, 0, [1, 0], 0.05), tip, 'rigid parts do not bend');
});

test('plants carry their hierarchy: grass and leaves yield, giant stems barely do', () => {
  const ch = C.generateChunk(0, 0), g = C.chunkGeometry(ch), nv = g.pos.length / 3;
  assert.equal(g.root.length, nv * 4); assert.equal(g.pivot.length, nv * 4); assert.equal(g.stiff.length, nv * 2);
  ch.plants.forEach((p, i) => {
    const [v0, n] = g.ranges[i]; const parts = new Set(); for (let v = v0; v < v0 + n; v++) parts.add(g.stiff[v * 2 + 1]);
    if (p.kind === 'tuft') assert.ok(parts.has(1), 'grass blades are soft');
    if (p.kind === 'flower') { assert.ok(g.stiff[v0 * 2] <= 0.1, 'giant stem barely yields'); if (p.leaves.length) assert.ok(parts.has(1), 'its leaves fold'); }
    if (p.kind === 'lily') assert.ok([...parts].every(s => s === 0), 'lily pads stay put');
  });
  for (const v of g.pivot) assert.ok(Number.isFinite(v));
});

test('camera and bodies have independent springs: camera clears fast without sway, bodies rustle back; pushes add', () => {
  const B = C.CONFIG.bend, body = C.makeBendField(), cam = C.makeBendField(B.camK, B.camC);
  C.bendStamp(body, 0, 0, 0, 0.3, 0, 0, 1); C.bendStamp(cam, 0, 0, 0, 0.3, 0, 0, 1);
  const trace = f => { let min = 0, settle = null; for (let t = 0; t < 3; t += 1 / 60) { C.bendStep(f, 1 / 60); const d = C.bendAt(f, 0.2, 0)[0]; min = Math.min(min, d); if (Math.abs(d) >= 0.01) settle = t; /* last moment it was still visibly bent */ } return { min, settle }; };
  const b = trace(body), c = trace(cam);
  assert.ok(c.settle < b.settle, `camera settles first (${c.settle.toFixed(2)}s vs ${b.settle.toFixed(2)}s)`);
  assert.ok(c.min > -0.02, 'camera field does not swing back past rest (no sway)');
  assert.ok(b.min < -0.02, 'body field rustles back a little');
  const both = C.bendPoint([0, 1, 0], [0, 0, 0], 1, 1, [0.3, 0], 0.05, [0.3, 0], 0.4), one = C.bendPoint([0, 1, 0], [0, 0, 0], 1, 1, [0.3, 0], 0.05);
  assert.ok(both[0] > one[0], 'camera and body pushes add up');
});

// ---- pollination ----
test('moths pick the nearest unpollinated blossom in reach, skipping full and claimed ones', () => {
  const plants = C.generateChunk(0, 0).plants, fl = plants.filter(p => p.kind === 'flower' || p.kind === 'bud');
  const x = fl[0].x + fl[0].lx, z = fl[0].z + fl[0].lz, none = () => 0;
  assert.equal(C.nextBlossom(plants, x, z, 7, none, new Set()).id, fl[0].id);
  const next = C.nextBlossom(plants, x, z, 7, p => p.id === fl[0].id ? 1 : 0, new Set());
  assert.notEqual(next?.id, fl[0].id, 'a full blossom is skipped');
  assert.notEqual(C.nextBlossom(plants, x, z, 7, none, new Set([fl[0].id]))?.id, fl[0].id, 'a claimed blossom is skipped');
  assert.equal(C.nextBlossom(plants, x + 1000, z, 7, none, new Set()), null, 'nothing out of reach');
});

test('a flower\'s blossom is the last HEAD_VERTS vertices of its range (where pollen is written)', () => {
  const ch = C.generateChunk(1, 0), g = C.chunkGeometry(ch);
  ch.plants.forEach((p, i) => {
    if (p.kind !== 'flower' && p.kind !== 'bud') return;
    const [v0, n] = g.ranges[i], top = C.stemPoint(p, 1);
    for (let v = v0 + n - C.HEAD_VERTS; v < v0 + n; v++) { assert.ok(Math.abs(g.pivot[v * 4] - top[0]) < 1e-4 && Math.abs(g.pivot[v * 4 + 1] - top[1]) < 1e-4, 'head vertices pivot at the stem top (float32)'); }
    assert.ok(Math.abs(g.pivot[(v0 + n - C.HEAD_VERTS - 1) * 4 + 1] - top[1]) > 1e-4, 'the vertex before is not part of the head');
  });
});

test('every color scheme has an accent that reads on its paper and differs from its ink', () => {
  const lum = h => { const n = parseInt(h.slice(1), 16), c = [16, 8, 0].map(s => ((n >> s) & 255) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  for (const [name, pal] of Object.entries(C.CONFIG.palettes)) {
    assert.match(pal.accent, /^#[0-9a-f]{6}$/, name);
    assert.notEqual(pal.accent, pal.ink, name);
    const d = Math.abs(lum(pal.accent) - lum(pal.paper)); assert.ok(d > 0.08, `${name}: accent vs paper ${d.toFixed(3)}`);
  }
});

test('the dragonfly gets height: a high ceiling, and the highest seeds are only up there', () => {
  assert.ok(C.CONFIG.dragonfly.maxY >= 50);
  let high = 0; for (let cx = -4; cx <= 4; cx++) for (let cz = -4; cz <= 4; cz++) for (const s of C.generateChunk(cx, cz).seeds) if (s.sky && s.y > 14) { high++; assert.ok(s.y < C.CONFIG.dragonfly.maxY && !C.isWater(s.x, s.z)); }
  assert.ok(high > 5, `${high} very high seeds`);
});

// ---- sound MVP ----
test('each ecosystem has its own mode, and its progression stays inside it', () => {
  const S = C.CONFIG.sound, key = C.CONFIG.music.keyPc;
  assert.equal(C.modeForZone('meadow'), 'major'); assert.equal(C.modeForZone('field'), 'mixolydian'); assert.equal(C.modeForZone('pond'), 'dorian');
  for (const mode of ['major', 'mixolydian', 'dorian']) {
    const scale = new Set(C.scalePcs(key, mode));
    for (const n of C.progressionFor(mode)) for (const pc of C.romanChord(n, key, mode).pcs) assert.ok(scale.has(pc), `${mode} ${n}`);
  }
  assert.deepEqual([...C.romanChord('VII', 2, 'mixolydian').pcs], [0, 4, 7], 'D mixolydian VII is C major');
  assert.deepEqual([...C.romanChord('i', 2, 'dorian').pcs], [2, 5, 9], 'D dorian i is D minor');
});

test('arpeggio plays only chord tones, in range, moving by small steps', () => {
  const S = C.CONFIG.sound, r = C.rng(5), ch = C.romanChord('IV', 2, 'major'); let prev = null;
  for (let i = 0; i < 300; i++) { const n = C.nextArpNote(ch, prev, S.arpRange, r); assert.ok(ch.pcs.includes(C.mod(n, 12)) && n >= S.arpRange[0] && n <= S.arpRange[1]); if (prev != null) assert.ok(Math.abs(n - prev) <= 12, `${prev}->${n}`); prev = n; }
});

test('your remembered melody is re-fitted to the current chord and keeps its shape', () => {
  const motif = [62, 66, 69, 74, 71], ch = C.romanChord('vi', 2, 'major'), out = C.motifToChord(motif, ch, C.CONFIG.music.leadRange);
  out.forEach(n => assert.ok(ch.pcs.includes(C.mod(n, 12))));
  for (let i = 1; i < motif.length; i++) if (Math.abs(motif[i] - motif[i - 1]) >= 4) assert.equal(Math.sign(out[i] - out[i - 1]), Math.sign(motif[i] - motif[i - 1]), 'contour kept');
});

test('timing is unhurried and never on a grid', () => {
  const r = C.rng(8), gaps = Array.from({ length: 400 }, () => C.gapIn([1.1, 3.2], r));
  assert.ok(gaps.every(g => g >= 1.1 && g <= 3.2));
  const distinct = new Set(gaps.map(g => g.toFixed(2))).size; assert.ok(distinct > 150, 'varied, not quantized');
});

test('overhead camera hinges on you: it always looks straight at you, at any tilt and heading', () => {
  for (const tilt of [0, 0.4, 1]) for (const h of [0, 1.3, -2.7]) {
    const c = C.overheadCamera(5, -3, h, tilt);
    assert.deepEqual(c.look, [5, 0, -3]);
    assert.ok(Math.abs(Math.hypot(c.pos[0] - 5, c.pos[1], c.pos[2] + 3) - C.CONFIG.camera.high.radius) < 1e-9, 'orbits at a fixed radius');
  }
});

// ---- the band, driven by the game ----
test('the band is slow, takes its mode from the place, and its section and energy from what you do', () => {
  const B = C.CONFIG.band, base = { zone: 'meadow', form: 'bug', moving: true, resting: false, paint: 0.2, speed: 1, under: false, altitude: 0 };
  const s = C.bandSettings(base);
  assert.equal(s.genre, 'tycho'); assert.equal(s.key, 2); assert.equal(s.barsPerChord, 4); assert.equal(s.colorize, true); assert.equal(s.countIn, false); assert.equal(s.metroOn, false);
  assert.ok(s.bpm <= 70, 'slow'); assert.equal(s.mode, 'major'); assert.equal(s.presetRoman, 'I vi IV V'); assert.equal(s.section, 'verse');
  assert.equal(C.bandSettings({ ...base, zone: 'field' }).mode, 'mixolydian');
  assert.equal(C.bandSettings({ ...base, zone: 'pond' }).mode, 'dorian');
  assert.equal(C.bandSettings({ ...base, resting: true }).section, 'intro');
  assert.equal(C.bandSettings({ ...base, under: true }).section, 'breakdown');
  assert.equal(C.bandSettings({ ...base, paint: 0.9 }).section, 'chorus');
  assert.equal(C.bandSettings({ ...base, form: 'dragonfly', altitude: 10, speed: 4 }).bpm, B.bpmFlying);
  for (const w of [base, { ...base, paint: 1, speed: 5 }, { ...base, under: true }]) { const e = C.bandSettings(w).energy; assert.ok(e >= 1 && e <= B.maxEnergy, 'calm energy'); }
  assert.equal(B.drums, false, 'no percussion by default');
});
