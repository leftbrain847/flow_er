/* =====================================================================
   sound v0 — one-file jam band. Modules are namespaced on window.SOUND
   so each section can become its own file later:
   util · theory · genres · generators · engine · instruments · mixer · transport · ui · tests
   Only theory/genres/generators/engine are Tone-free (pure, testable).
   ===================================================================== */
const SOUND = window.SOUND = {};

/* ---------------------------- util ---------------------------- */
function defUtil(SOUND) { SOUND.util = (() => {
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function hash(...parts) {
    let h = 2166136261 >>> 0;
    for (const p of parts) {
      const s = String(p);
      for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
      h ^= 0x9e; h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function rng(seed) { // mulberry32
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
  function weighted(r, pairs) { let x = r() * pairs.reduce((s, p) => s + p[1], 0); for (const [v, w] of pairs) { if ((x -= w) <= 0) return v; } return pairs[pairs.length - 1][0]; }
  const clone = o => JSON.parse(JSON.stringify(o));
  const mod = (n, m) => ((n % m) + m) % m;
  return { clamp, hash, rng, pick, weighted, clone, mod };
})(); }
defUtil(SOUND);

/* ---------------------------- theory ---------------------------- */
SOUND.theory = (() => {
  const { mod } = SOUND.util;
  const SHARP = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
  const FLAT  = ['C','Db','D','Eb','E','F','Gb','G','Ab','A','Bb','B'];
  const LETTER = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const MODES = { major: [0,2,4,5,7,9,11], minor: [0,2,3,5,7,8,10], dorian: [0,2,3,5,7,9,10], mixolydian: [0,2,4,5,7,9,10] };
  const MODE_TO_MAJOR = { major: 0, minor: 3, dorian: -2, mixolydian: -7 }; // offset to relative major tonic
  const METERS = {
    '4/4': { id: '4/4', beats: 4, beatTicks: 192, barTicks: 768, steps: 16, clicks: 4, clickTicks: 192, compound: false },
    '3/4': { id: '3/4', beats: 3, beatTicks: 192, barTicks: 576, steps: 12, clicks: 3, clickTicks: 192, compound: false },
    '6/8': { id: '6/8', beats: 2, beatTicks: 288, barTicks: 576, steps: 12, clicks: 6, clickTicks: 96, compound: true },
  };
  // [canonical, intervals, aliases]
  const QDEF = [
    ['', [0,4,7], ['', 'M', 'maj']],
    ['m', [0,3,7], ['m', 'min', '-', 'mi']],
    ['maj7', [0,4,7,11], ['maj7', 'M7', 'Δ', 'Δ7', 'ma7', 'j7']],
    ['m7', [0,3,7,10], ['m7', 'min7', '-7', 'mi7']],
    ['7', [0,4,7,10], ['7', 'dom7']],
    ['add9', [0,4,7,14], ['add9', 'add2', '2']],
    ['madd9', [0,3,7,14], ['madd9', 'm(add9)', 'madd2', 'm2']],
    ['sus2', [0,2,7], ['sus2']],
    ['sus4', [0,5,7], ['sus4', 'sus']],
    ['7sus4', [0,5,7,10], ['7sus4', '7sus']],
    ['6', [0,4,7,9], ['6', 'M6', 'maj6']],
    ['m6', [0,3,7,9], ['m6', 'min6', '-6']],
    ['6/9', [0,4,7,9,14], ['6/9', '69']],
    ['9', [0,4,7,10,14], ['9']],
    ['maj9', [0,4,7,11,14], ['maj9', 'M9', 'Δ9']],
    ['m9', [0,3,7,10,14], ['m9', 'min9', '-9']],
    ['dim', [0,3,6], ['dim', '°', 'o']],
    ['dim7', [0,3,6,9], ['dim7', '°7', 'o7']],
    ['m7b5', [0,3,6,10], ['m7b5', 'ø', 'ø7', '-7b5', 'min7b5']],
    ['aug', [0,4,8], ['aug', '+', '#5']],
    ['mmaj7', [0,3,7,11], ['mmaj7', 'm(maj7)', 'mM7', '-maj7', 'minmaj7']],
    ['5', [0,7], ['5']],
  ];
  const Q = {}, QMAP = {};
  for (const [name, iv, aliases] of QDEF) { Q[name] = iv; for (const a of aliases) QMAP[a] = name; }

  const norm = s => s.trim().replace(/♯/g, '#').replace(/♭/g, 'b');
  const accVal = a => a === '#' ? 1 : a === 'b' ? -1 : 0;
  const preferFlat = (keyPc, mode) => [5, 10, 3, 8, 1, 6].includes(mod(keyPc + (MODE_TO_MAJOR[mode] || 0), 12));
  const spell = (pc, flat) => (flat ? FLAT : SHARP)[mod(pc, 12)];
  const noteName = midi => SHARP[mod(midi, 12)] + (Math.floor(midi / 12) - 1);

  function makeChord(root, quality, bass, rootName, bassName, plain) {
    const symbol = rootName + quality + (bass != null ? '/' + bassName : '');
    return { root, quality, iv: Q[quality].slice(), bass, symbol, plain: !!plain };
  }

  function parseChord(sym) {
    const s = norm(sym);
    const m = s.match(/^([A-G])([#b]?)(.*?)(?:\/([A-G])([#b]?))?$/);
    if (!m) return null;
    const quality = QMAP[m[3]];
    if (quality === undefined) return null;
    const root = mod(LETTER[m[1]] + accVal(m[2]), 12);
    const bass = m[4] ? mod(LETTER[m[4]] + accVal(m[5]), 12) : null;
    return makeChord(root, quality, bass, m[1] + m[2], m[4] ? m[4] + m[5] : null, m[3] === '' || m[3] === 'm');
  }

  const ROMANS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
  const RN = '(VII|VI|V|IV|III|II|I|vii|vi|v|iv|iii|ii|i)';
  const RN_RE = new RegExp('^([b#]?)' + RN + '(.*)$');
  const RN_ONLY = new RegExp('^([b#]?)' + RN + '$');
  function degreePc(acc, numeral, keyPc, mode) {
    const deg = ROMANS.indexOf(numeral.toUpperCase());
    // Convention: plain numerals use the mode's own scale; an explicit b/# alters the MAJOR-scale degree,
    // so "bVII" means a whole step below the tonic in every mode.
    return acc ? mod(keyPc + MODES.major[deg] + accVal(acc), 12) : mod(keyPc + MODES[mode][deg], 12);
  }
  function parseRoman(tok, keyPc, mode) {
    let s = norm(tok), bassPc = null, bassName = null;
    let flat = preferFlat(keyPc, mode);
    const slash = s.lastIndexOf('/');
    if (slash > 0) {
      const after = s.slice(slash + 1);
      const rm = after.match(RN_ONLY), nm = after.match(/^([A-G])([#b]?)$/);
      if (rm) { bassPc = degreePc(rm[1], rm[2], keyPc, mode); s = s.slice(0, slash); }
      else if (nm) { bassPc = mod(LETTER[nm[1]] + accVal(nm[2]), 12); s = s.slice(0, slash); }
    }
    const m = s.match(RN_RE);
    if (!m) return null;
    const upper = m[2] === m[2].toUpperCase();
    const suf = m[3];
    let quality;
    if (upper) quality = QMAP[suf];
    else if (/^(°|o|dim|ø|sus|5$)/.test(suf)) quality = QMAP[suf];
    else if (/^(m|min)(?!aj)/.test(suf) && QMAP[suf] !== undefined) quality = QMAP[suf];
    else quality = QMAP['m' + suf];
    if (quality === undefined) return null;
    const root = degreePc(m[1], m[2], keyPc, mode);
    if (m[1]) flat = m[1] === 'b';
    if (bassPc != null) bassName = spell(bassPc, flat);
    return makeChord(root, quality, bassPc, spell(root, flat), bassName, suf === '');
  }

  function parseToken(tok, keyPc, mode) { return /^[A-G]/.test(norm(tok)) ? parseChord(tok) : parseRoman(tok, keyPc, mode); }
  function parseProgression(text, keyPc, mode) {
    const tokens = String(text || '').trim().split(/[\s,|]+/).filter(Boolean);
    const chords = [], errors = [];
    for (const t of tokens) {
      if (t === '%') { if (chords.length) chords.push({ ...chords[chords.length - 1] }); else errors.push(t); continue; }
      const c = parseToken(t, keyPc, mode);
      if (c) chords.push(c); else errors.push(t);
    }
    if (!chords.length && !errors.length) errors.push('(empty)');
    return { chords, errors };
  }

  // Genre "color": turn plain triads into the genre's preferred extensions, deterministically per position.
  function colorize(chords, genre, keyPc, seed) {
    const { rng, hash, weighted } = SOUND.util;
    const C = genre.qualities.colorize;
    return chords.map((c, i) => {
      if (!c.plain) return c;
      const cat = c.quality === 'm' ? 'minor' : (mod(c.root - keyPc, 12) === 7 ? 'dominant' : 'major');
      const q = weighted(rng(hash(seed, 'color', i, c.root, c.quality)), C[cat]);
      if (q === c.quality) return c;
      const rootName = c.symbol.match(/^[A-G][#b]?/)[0];
      const bassName = c.bass != null ? c.symbol.split('/')[1] : null;
      return makeChord(c.root, q, c.bass, rootName, bassName, false);
    });
  }

  // ---- voicing ----
  function chordTones(ch, max) {
    const orig = [...new Set(ch.iv.map(x => x % 12))];
    let iv = orig.slice();
    while (iv.length > max) {
      if (iv.includes(7)) iv.splice(iv.indexOf(7), 1);
      else if (iv.includes(0)) iv.splice(iv.indexOf(0), 1);
      else iv.pop();
    }
    for (let k = 0; iv.length < max; k++) iv.push(orig[k % orig.length]);
    return iv.map(x => mod(ch.root + x, 12));
  }
  function voicingCandidates(pcs, lo, hi) {
    const sorted = pcs.slice().sort((a, b) => a - b), n = sorted.length, out = [];
    for (let r = 0; r < n; r++) {
      const order = sorted.slice(r).concat(sorted.slice(0, r));
      for (let base = lo; base <= hi; base++) {
        if (mod(base, 12) !== order[0]) continue;
        const notes = [base];
        for (let k = 1; k < n; k++) { let p = notes[k - 1] + 1; while (mod(p, 12) !== order[k]) p++; notes.push(p); }
        if (notes[n - 1] > hi) continue;
        out.push(notes);
        if (n >= 4) { const d = notes.slice(); d[n - 2] -= 12; if (d[n - 2] >= lo) out.push(d.sort((a, b) => a - b)); }
      }
    }
    return out;
  }
  function voiceLead(prev, chord, range, voices) {
    const [lo, hi] = range, center = (lo + hi) / 2;
    const cands = voicingCandidates(chordTones(chord, voices), lo, hi);
    const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
    let best = null, bestCost = Infinity;
    for (const c of cands) {
      let cost;
      if (prev && prev.length === c.length) cost = c.reduce((s, x, i) => s + Math.abs(x - prev[i]), 0) + 0.3 * Math.abs(mean(c) - center);
      else if (prev) cost = c.reduce((s, x) => s + Math.min(...prev.map(p => Math.abs(p - x))), 0) + 0.3 * Math.abs(mean(c) - center);
      else cost = Math.abs(mean(c) - center) + 0.2 * (c[c.length - 1] - c[0]);
      if (c[0] < 52 && c[1] - c[0] < 5) cost += 4; // low close intervals get muddy
      if (cost < bestCost) { bestCost = cost; best = c; }
    }
    return best || chordTones(chord, voices).map((pc, i) => lo + mod(pc - lo, 12) + (i ? 0 : 0)).sort((a, b) => a - b);
  }
  function nearestPitch(pc, range, target) {
    let best = null;
    for (let p = range[0]; p <= range[1]; p++) if (mod(p, 12) === mod(pc, 12) && (best == null || Math.abs(p - target) < Math.abs(best - target))) best = p;
    return best ?? range[0] + mod(pc - range[0], 12);
  }

  // ---- guitar fretboard voicings (standard tuning) ----
  // Searches real 6-string shapes inside a 4-fret window (open strings allowed): lowest sounding string = bass,
  // no more than 4 fingers (a barre counts once), every chord tone except the 5th present. Prefers open/low shapes.
  const GTR = [40, 45, 50, 55, 59, 64];
  const gvCache = new Map();
  const BANJO = [50, 55, 59, 62]; // open G, 4th..1st string (the short 5th string is a drone, handled by the generator)
  const guitarVoicing = (ch, o = {}) => fretVoicing(ch, GTR, { ...o, requireBass: true });
  const banjoVoicing = ch => fretVoicing(ch, BANJO, { requireBass: false });
  function fretVoicing(ch, TUNE, o = {}) {
    const minPos = o.minPos || 0, NS = TUNE.length, key = TUNE.join('.') + '|' + ch.root + '|' + ch.iv.join(',') + '|' + ch.bass + '|' + minPos;
    if (gvCache.has(key)) return gvCache.get(key);
    const pcs = new Set(ch.iv.map(x => mod(ch.root + x, 12))), bassPc = ch.bass ?? ch.root;
    const ess = new Set(ch.iv.filter(x => x % 12 !== 7).map(x => mod(ch.root + x, 12)));
    let best = null, bestScore = Infinity;
    const cur = new Array(NS);
    for (let p = minPos; p <= minPos + 7; p++) {
      const opts = TUNE.map(open => { const a = [-1]; for (let f = 0; f <= p + 3; f++) { if (f !== 0 && f < Math.max(1, p)) continue; if (pcs.has(mod(open + f, 12))) a.push(f); } return a; });
      const evaluate = () => {
        const snd = []; for (let s = 0; s < NS; s++) if (cur[s] >= 0) snd.push(s);
        if (snd.length < 3) return;
        const lowPc = mod(TUNE[snd[0]] + cur[snd[0]], 12);
        if (o.requireBass && lowPc !== bassPc) return;
        let internal = 0; for (let s = snd[0]; s <= snd[snd.length - 1]; s++) if (cur[s] < 0) internal++;
        const fr = snd.map(s => cur[s]).filter(f => f > 0);
        const minF = fr.length ? Math.min(...fr) : 0, atMin = fr.filter(f => f === minF).length;
        const fingers = fr.length - (atMin >= 2 ? atMin - 1 : 0);
        if (fingers > 4) return;
        const have = new Set(snd.map(s => mod(TUNE[s] + cur[s], 12)));
        let missing = 0; for (const t of ess) if (!have.has(t)) missing++;
        const opens = snd.length - fr.length;
        const score = missing * 12 + internal * 8 + (NS - snd.length) * 1.5 + p * 1.2 + fr.length * 0.3 - opens * 0.25 + (atMin >= 2 && minF > 0 ? 1 : 0) + (o.requireBass || lowPc === bassPc ? 0 : 1);
        if (score < bestScore) { bestScore = score; best = snd.map(s => ({ str: s, fret: cur[s], midi: TUNE[s] + cur[s] })); }
      };
      const rec = s => { if (s === NS) return evaluate(); for (const f of opts[s]) { cur[s] = f; rec(s + 1); } };
      rec(0);
    }
    if (!best) best = chordTones(ch, 4).map((pc, i) => ({ str: i + 2, fret: 0, midi: 52 + mod(pc - 52, 12) + (i ? 12 : 0) }));
    gvCache.set(key, best);
    return best;
  }

  return { GTR, BANJO, guitarVoicing, banjoVoicing, fretVoicing, SHARP, FLAT, MODES, METERS, Q, QMAP, parseChord, parseRoman, parseToken, parseProgression, colorize, chordTones, voicingCandidates, voiceLead, nearestPitch, spell, preferFlat, noteName };
})();

/* ---------------------------- dsp + render (pure, no Tone) ----------------------------
   Physical/modal models rendered once into Float32Arrays, then played back like samples.
   This is the seam where real recorded samples can replace a recipe later. */
function defDSP(SOUND) {
SOUND.dsp = (() => {
  const { rng, clamp } = SOUND.util;
  // RBJ cookbook biquad
  function biquad(type, f, fs, Q = 0.707, gainDb = 0) {
    const A = Math.pow(10, gainDb / 40), w = 2 * Math.PI * clamp(f, 10, fs * 0.45) / fs, c = Math.cos(w), s = Math.sin(w), al = s / (2 * Q);
    let b0, b1, b2, a0, a1, a2;
    if (type === 'lowpass') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else if (type === 'highpass') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else if (type === 'bandpass') { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else if (type === 'peaking') { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; }
    else if (type === 'highshelf') { const r = 2 * Math.sqrt(A) * al; b0 = A * ((A + 1) + (A - 1) * c + r); b1 = -2 * A * ((A - 1) + (A + 1) * c); b2 = A * ((A + 1) + (A - 1) * c - r); a0 = (A + 1) - (A - 1) * c + r; a1 = 2 * ((A - 1) - (A + 1) * c); a2 = (A + 1) - (A - 1) * c - r; }
    else throw new Error('biquad ' + type);
    return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
  }
  function filt(x, fs, specs) { // specs: [[type, f, Q, gainDb], ...] applied in series, in place
    for (const [type, f, Q, g] of specs) {
      const [b0, b1, b2, a1, a2] = biquad(type, f, fs, Q, g);
      let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
      for (let i = 0; i < x.length; i++) { const x0 = x[i], y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x0; y2 = y1; y1 = y0; x[i] = y0; }
    }
    return x;
  }
  const t60k = (t60, fs) => Math.pow(0.001, 1 / Math.max(1, t60 * fs)); // per-sample decay multiplier
  function noise(n, seed) { const r = rng(seed), x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = r() * 2 - 1; return x; }
  // add an enveloped burst (attack secs, t60 secs) of signal src into out at offset
  function addEnv(out, src, fs, attack, t60, amp = 1, at = 0) {
    const na = Math.max(1, Math.round(attack * fs)), k = t60k(t60, fs);
    let e = 1;
    for (let i = 0; i < src.length && at + i < out.length; i++) {
      const a = i < na ? 0.5 - 0.5 * Math.cos(Math.PI * i / na) : (e *= k);
      out[at + i] += src[i] * a * amp;
    }
    return out;
  }
  // decaying sinusoids; mode = { f, a, t60, drop (fractional pitch drop), dropT }
  function modes(out, fs, list, attack = 0.001) {
    const na = Math.max(1, Math.round(attack * fs));
    for (const m of list) {
      const k = t60k(m.t60, fs); let e = m.a, ph = 0;
      const n = Math.min(out.length, Math.round(m.t60 * 1.2 * fs));
      for (let i = 0; i < n; i++) {
        const f = m.drop ? m.f * (1 + m.drop * Math.exp(-i / fs / (m.dropT || 0.04))) : m.f;
        ph += 2 * Math.PI * f / fs;
        const a = i < na ? 0.5 - 0.5 * Math.cos(Math.PI * i / na) : 1;
        out[i] += Math.sin(ph) * e * a; e *= k;
      }
    }
    return out;
  }
  // Karplus-Strong with fractional-delay tuning, pick-position comb, two detuned polarizations.
  function ks(o) {
    const { fs, f, dur } = o, n = Math.round(dur * fs), out = new Float32Array(n), r = rng(o.seed || 1), S = o.S ?? 0.5;
    for (const pol of o.pols || [{ cents: 0, gain: 1, t60: o.t60 }]) {
      const fp = f * Math.pow(2, pol.cents / 1200);
      let P = fs / fp - S, N = Math.floor(P), d = P - N;
      if (d < 0.2) { N -= 1; d += 1; }
      const C = (1 - d) / (1 + d), rho = Math.pow(0.001, 1 / (fp * pol.t60));
      const buf = new Float32Array(N), a = o.bright ?? 0.6;
      let lp = 0;
      for (let i = 0; i < N; i++) { lp += a * ((r() * 2 - 1) - lp); buf[i] = lp; }
      const M = Math.max(1, Math.round((o.pick ?? 0.13) * N)), tmp = buf.slice();
      let mean = 0;
      for (let i = 0; i < N; i++) { buf[i] = tmp[i] - tmp[(i - M + N) % N]; mean += buf[i] / N; }
      for (let i = 0; i < N; i++) buf[i] -= mean;
      let idx = 0, last = 0, apx = 0, apy = 0;
      for (let i = 0; i < n; i++) {
        const x = buf[idx]; out[i] += pol.gain * x;
        const l = rho * ((1 - S) * x + S * last); last = x;
        const y = C * l + apx - C * apy; apx = l; apy = y;
        buf[idx] = y; if (++idx >= N) idx = 0;
      }
    }
    return out;
  }
  function normalize(x, target = 0.5, fs = 32000, win = 0.25) { // by RMS of the attack window, peak-limited to 0.98
    let s = 0; const n = Math.min(x.length, Math.round(win * fs));
    for (let i = 0; i < n; i++) s += x[i] * x[i];
    let g = target / Math.max(1e-9, Math.sqrt(s / n)), pk = 0;
    for (let i = 0; i < x.length; i++) pk = Math.max(pk, Math.abs(x[i]));
    g = Math.min(g, 0.98 / Math.max(1e-9, pk));
    for (let i = 0; i < x.length; i++) x[i] *= g;
    return x;
  }
  function fade(x, fs, inMs = 0.5, outMs = 60) {
    const a = Math.round(inMs / 1000 * fs), b = Math.min(x.length, Math.round(outMs / 1000 * fs));
    for (let i = 0; i < a; i++) x[i] *= i / a;
    for (let i = 0; i < b; i++) x[x.length - 1 - i] *= i / b;
    return x;
  }
  // estimate pitch by autocorrelation (used by tests)
  function pitch(x, fs, lo = 30, hi = 1500, from = 0.15) {
    const s = Math.round(from * fs), n = Math.min(4096, x.length - s - Math.ceil(fs / lo));
    let best = 0, bl = 0;
    for (let L = Math.floor(fs / hi); L <= Math.ceil(fs / lo); L++) {
      let c = 0, e1 = 0, e2 = 0;
      for (let i = 0; i < n; i++) { c += x[s + i] * x[s + i + L]; e1 += x[s + i] ** 2; e2 += x[s + i + L] ** 2; }
      c /= Math.sqrt(e1 * e2) || 1;
      if (c > best + 1e-6) { best = c; bl = L; }
      if (best > 0.92 && c < best - 0.2) break; // take the first strong peak (avoid octave errors)
    }
    // parabolic refine
    const cc = L => { let c = 0, e1 = 0, e2 = 0; for (let i = 0; i < n; i++) { c += x[s + i] * x[s + i + L]; e1 += x[s + i] ** 2; e2 += x[s + i + L] ** 2; } return c / (Math.sqrt(e1 * e2) || 1); };
    const y0 = cc(bl - 1), y1 = cc(bl), y2 = cc(bl + 1), p = 0.5 * (y0 - y2) / (y0 - 2 * y1 + y2 || 1);
    return fs / (bl + p);
  }
  return { biquad, filt, noise, addEnv, modes, ks, normalize, fade, pitch, t60k };
})();

SOUND.render = (() => {
  const D = SOUND.dsp, { clamp, rng } = SOUND.util;
  const FS = 32000;
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);
  const RECIPES = {
    // steel-string acoustic: KS string (2 polarizations) + pick click + body resonances
    guitar: { range: [38, 90], step: 2, dur: m => clamp(4.5 - (m - 40) * 0.06, 1.8, 4.5), render(m, fs) {
      const f = hz(m), dur = this.dur(m), t60 = clamp(6.5 * Math.pow(82 / f, 0.55), 1.4, 6.5);
      const x = D.ks({ fs, f, dur, S: 0.42, bright: 0.55, pick: 0.14, seed: m * 7 + 1, pols: [{ cents: 0.4, gain: 0.6, t60 }, { cents: -0.5, gain: 0.4, t60: t60 * 0.7 }] });
      const click = D.filt(D.noise(Math.round(0.003 * fs), m), fs, [['highpass', 2500, 0.7]]);
      D.addEnv(x, click, fs, 0.0003, 0.004, 0.25);
      D.filt(x, fs, [['highpass', 75, 0.7], ['peaking', 105, 1.4, 5], ['peaking', 220, 1.6, 3], ['peaking', 420, 1.0, -2.5], ['peaking', 2800, 0.9, 2.5], ['highshelf', 7000, 0.7, -4]]);
      return D.fade(D.normalize(x, 0.22, fs), fs, 0.3, 80);
    } },
    // acoustic upright-ish bass: dark finger pluck, short sustain, woody body
    upright: { range: [26, 60], step: 2, dur: () => 3, render(m, fs) {
      const f = hz(m), t60 = clamp(3.6 * Math.pow(55 / f, 0.4), 1.4, 4);
      const x = D.ks({ fs, f, dur: 3, S: 0.5, bright: 0.22, pick: 0.23, seed: m * 3 + 5, pols: [{ cents: 0.3, gain: 0.7, t60 }, { cents: -0.3, gain: 0.3, t60: t60 * 0.6 }] });
      const thump = D.modes(new Float32Array(Math.round(0.15 * fs)), fs, [{ f, a: 0.5, t60: 0.12 }]);
      for (let i = 0; i < thump.length; i++) x[i] += thump[i] * 0.03;
      D.filt(x, fs, [['highpass', 35, 0.7], ['peaking', 70, 1.2, 4], ['peaking', 140, 1.5, 2], ['peaking', 700, 1, 2], ['lowpass', 2600, 0.7]]);
      return D.fade(D.normalize(x, 0.3, fs), fs, 0.5, 100);
    } },
    // vibraphone: tuned bar modes 1 : 4 : 10, soft mallet, motor tremolo
    vibes: { range: [53, 95], step: 2, dur: () => 3.5, render(m, fs) {
      const f = hz(m), s = Math.pow(440 / f, 0.3), n = Math.round(3.5 * fs), x = new Float32Array(n);
      D.modes(x, fs, [{ f, a: 1, t60: 3.4 * s }, { f: f * 3.98, a: 0.22, t60: 0.8 * s }, { f: f * 9.92, a: 0.06, t60: 0.25 * s }], 0.0015);
      const mallet = D.filt(D.noise(Math.round(0.006 * fs), m), fs, [['lowpass', 2500, 0.7]]);
      D.addEnv(x, mallet, fs, 0.0005, 0.006, 0.08);
      for (let i = Math.round(0.08 * fs); i < n; i++) x[i] *= 1 - 0.16 * (0.5 - 0.5 * Math.cos(2 * Math.PI * 5.2 * (i / fs - 0.08)));
      return D.fade(D.normalize(x, 0.25, fs), fs, 0.3, 120);
    } },
    // felt piano: inharmonic partials, hammer-position comb, 2 detuned unison strings, felt thump
    piano: { range: [36, 96], step: 3, dur: m => clamp(4 - (m - 40) * 0.05, 1.6, 4), render(m, fs) {
      const f = hz(m), dur = this.dur(m), n = Math.round(dur * fs), x = new Float32Array(n);
      const B = 0.00008 * Math.pow(2, (m - 48) / 12), T1 = clamp(9 * Math.pow(130 / f, 0.7), 1.5, 10);
      const K = Math.max(1, Math.min(14, Math.floor(Math.min(6000, fs * 0.45) / f)));
      const list = [];
      for (let k = 1; k <= K; k++) {
        const fk = f * k * Math.sqrt(1 + B * k * k), a = Math.exp(-0.5 * (k - 1)) * (0.25 + Math.abs(Math.sin(Math.PI * k / 8))), t = T1 / (1 + 0.28 * (k - 1));
        list.push({ f: fk * Math.pow(2, 0.7 / 1200), a: a * 0.5, t60: t }, { f: fk * Math.pow(2, -0.7 / 1200), a: a * 0.5, t60: t * 0.85 });
      }
      D.modes(x, fs, list, 0.002);
      const thump = D.filt(D.noise(Math.round(0.012 * fs), m + 99), fs, [['lowpass', 900, 0.7]]);
      D.addEnv(x, thump, fs, 0.001, 0.012, 0.15);
      return D.fade(D.normalize(x, 0.22, fs), fs, 0.3, 100);
    } },
  };
  // rendered drum kit (folk): felt kick, brush snare + swish, cross-stick, soft hats, granular shaker, toms
  function folkKit(fs) {
    const k = {}, N = s => new Float32Array(Math.round(s * fs));
    { const x = N(0.6); D.modes(x, fs, [{ f: 56, a: 1, t60: 0.45, drop: 0.25, dropT: 0.03 }, { f: 92, a: 0.25, t60: 0.15, drop: 0.2 }], 0.002);
      D.addEnv(x, D.filt(D.noise(Math.round(0.01 * fs), 1), fs, [['lowpass', 1500, 0.7]]), fs, 0.0005, 0.008, 0.35); k[36] = [D.fade(D.normalize(x, 0.5, fs, 0.1), fs, 0.1, 40)]; }
    k[38] = [1, 2, 3].map(v => { const x = N(0.45);
      D.addEnv(x, D.filt(D.noise(x.length, 10 + v), fs, [['bandpass', 2600, 0.6]]), fs, 0.003, 0.22, 1);
      D.addEnv(x, D.filt(D.noise(x.length, 20 + v), fs, [['highpass', 4000, 0.7]]), fs, 0.002, 0.28, 0.45);
      D.modes(x, fs, [{ f: 190, a: 0.25, t60: 0.1 }, { f: 330, a: 0.12, t60: 0.07 }]);
      return D.fade(D.normalize(x, 0.35, fs, 0.1), fs, 0.1, 40); });
    k.swish = [1, 2].map(v => { const x = N(0.4); D.addEnv(x, D.filt(D.noise(x.length, 30 + v), fs, [['bandpass', 3500, 0.7]]), fs, 0.045, 0.18, 1); return D.fade(D.normalize(x, 0.3, fs, 0.15), fs, 0.1, 40); });
    { const x = N(0.15); D.modes(x, fs, [{ f: 540, a: 1, t60: 0.06 }, { f: 1400, a: 0.5, t60: 0.04 }, { f: 2600, a: 0.3, t60: 0.03 }]);
      D.addEnv(x, D.filt(D.noise(Math.round(0.002 * fs), 40), fs, [['highpass', 3000, 0.7]]), fs, 0.0002, 0.002, 0.4); k[37] = [D.fade(D.normalize(x, 0.4, fs, 0.05), fs, 0.1, 20)]; }
    const metal = (len, t60, seed) => { const x = N(len), fr = [205.3, 304.4, 369.6, 522.7, 540, 800].map(v => v * 1.2), r = rng(seed);
      const ph = fr.map(() => r() * 6.28);
      for (let i = 0; i < x.length; i++) { let s = 0; for (let j = 0; j < 6; j++) s += Math.sign(Math.sin(ph[j] + 2 * Math.PI * fr[j] * i / fs)); x[i] = s / 6 * 0.6 + (r() * 2 - 1) * 0.5; }
      D.filt(x, fs, [['highpass', 7000, 0.7], ['bandpass', 10500, 0.8]]); const y = N(len); D.addEnv(y, x, fs, 0.001, t60, 1); return D.fade(D.normalize(y, 0.25, fs, 0.03), fs, 0.05, 20); };
    k[42] = [metal(0.15, 0.06, 1), metal(0.15, 0.06, 2)]; k[46] = [metal(0.7, 0.55, 3)];
    k[70] = [1, 2, 3].map(v => { const x = N(0.14), r = rng(50 + v);
      for (let g = 0; g < 140; g++) { const t = Math.pow(r(), 1.6) * 0.09, i = Math.round(t * fs); if (i < x.length) x[i] += (r() * 2 - 1) * (1 - t / 0.1); }
      D.filt(x, fs, [['bandpass', 6500, 1.5], ['highpass', 3000, 0.7]]); return D.fade(D.normalize(x, 0.3, fs, 0.08), fs, 0.1, 15); });
    [[45, 98], [47, 128], [50, 165]].forEach(([g, f]) => { const x = N(0.7);
      D.modes(x, fs, [{ f, a: 1, t60: 0.5, drop: 0.12, dropT: 0.05 }, { f: f * 1.5, a: 0.3, t60: 0.2, drop: 0.1 }], 0.002);
      D.addEnv(x, D.filt(D.noise(Math.round(0.008 * fs), g), fs, [['lowpass', 2000, 0.7]]), fs, 0.0005, 0.006, 0.3); k[g] = [D.fade(D.normalize(x, 0.4, fs, 0.1), fs, 0.1, 40)]; });
    { const x = N(0.3); [0, 0.009, 0.018].forEach((o, j) => D.addEnv(x, D.noise(Math.round(0.012 * fs), 60 + j), fs, 0.0005, 0.01, 0.8, Math.round(o * fs)));
      D.addEnv(x, D.noise(x.length - Math.round(0.02 * fs), 64), fs, 0.002, 0.15, 0.6, Math.round(0.02 * fs));
      D.filt(x, fs, [['bandpass', 1200, 1.2]]); k[39] = [D.fade(D.normalize(x, 0.3, fs, 0.05), fs, 0.1, 30)]; }
    return k;
  }
  const cache = {};
  function bank(name) { // { notes: [midi...], data: {midi: Float32Array}, fs }
    if (cache[name]) return cache[name];
    const R = RECIPES[name], data = {}, notes = [];
    for (let m = R.range[0]; m <= R.range[1]; m += R.step) { data[m] = R.render(m, FS); notes.push(m); }
    return cache[name] = { notes, data, fs: FS };
  }
  function kit(name) { return cache['kit:' + name] || (cache['kit:' + name] = { data: folkKit(FS), fs: FS }); }
  return { FS, RECIPES, bank, kit, hz };
})();
}
defDSP(SOUND);

/* ---------------------------- genres (data only) ----------------------------
   Generators read these limits; they don't hardcode style.
   Drum pattern chars: X=accent x=hit o=soft g=ghost(energy≥3) .=rest, 16 steps per 4/4 bar.
   Bass template: [step, lengthSteps, degree] degree R=root 5 8=octave 3=third A=approach (into next chord). */
SOUND.genres = {
  tycho: {
    id: 'tycho', name: 'Tycho', blurb: 'Analog atmospheres',
    bpm: { min: 96, max: 122, default: 108 },
    swing: { amount: 0.04, grid: '16n' },
    humanize: { ticks: 2, vel: 0.05 },
    phraseBars: 8,
    qualities: {
      preferred: ['maj7', 'add9', 'm7', 'm9', '6/9'],
      colorize: { major: [['maj7', 0.5], ['add9', 0.35], ['', 0.15]], minor: [['m7', 0.6], ['m9', 0.4]], dominant: [['add9', 0.5], ['sus4', 0.2], ['', 0.3]] },
    },
    presets: [
      { roman: 'I vi IV V', modes: ['major'] },
      { roman: 'I iii vi IV', modes: ['major'] },
      { roman: 'IV I V vi', modes: ['major'] },
      { roman: 'vi IV I V', modes: ['major'] },
      { roman: 'I IV', modes: ['major'] },
      { roman: 'i VI III VII', modes: ['minor'] },
      { roman: 'i VII VI VII', modes: ['minor'] },
      { roman: 'i IV', modes: ['dorian'] },
      { roman: 'i III VII IV', modes: ['dorian'] },
      { roman: 'I bVII IV I', modes: ['mixolydian'] },
    ],
    drums: { // live kit played tight, lots of 16th hats and shaker
      extra: 'shaker', fill: 'toms', crash: true,
      patterns: {
        intro:  { kick: '................', snare: '................', hat: 'x.x.x.x.x.x.x.x.', ohat: '................', extra: 'x.o.x.o.x.o.x.o.' },
        verse:  { kick: 'X.....x...x.....', snare: '....X.......X...', hat: 'x.x.x.x.x.x.x.x.', ohat: '..............x.', extra: '................' },
        chorus: { kick: 'X.....x.X.x...x.', snare: '....X..g....X.g.', hat: 'xoxoxoxoxoxoxoxo', ohat: '......x.......x.', extra: 'x.x.x.x.x.x.x.x.' },
        bridge: { kick: 'X.........x.....', snare: '........X.......', hat: 'x.x.x.x.x.x.x.x.', ohat: '................', extra: '................' },
        outro:  { kick: 'X.......X.......', snare: '....x.......x...', hat: '..x...x...x...x.', ohat: '................', extra: '................' },
      },
    },
    bass: {
      range: [28, 50], gate: 0.9, fallback: '5',
      patterns: {
        1: [[0, 16, 'R']],
        2: [[0, 10, 'R'], [10, 6, '5']],
        3: [[0, 6, 'R'], [6, 2, 'R'], [8, 6, '5'], [14, 2, 'A']],
        4: [[0, 3, 'R'], [3, 3, 'R'], [6, 2, '8'], [8, 4, '5'], [12, 2, 'R'], [14, 2, 'A']],
        5: [[0, 2, 'R'], [2, 2, 'R'], [4, 2, '8'], [6, 2, 'R'], [8, 2, '5'], [10, 2, 'R'], [12, 2, '8'], [14, 2, 'A']],
      },
    },
    keys: {
      default: 'pad', voices: 4, strum: 3,
      range: { pad: [52, 79], piano: [55, 79] },
      comp: { 1: [[0, 16]], 2: [[0, 8], [8, 8]], 3: [[0, 8], [8, 8]], 4: [[0, 4], [4, 4], [8, 4], [12, 4]], 5: [[0, 4], [4, 4], [8, 4], [12, 4]] },
    },
    arp: { pattern: 'up', rate: '8n', octaves: 2, gate: 1.0, range: [60, 88] },
    lead: { range: [67, 86], rhythms: [[[0, 6], [6, 2], [8, 8]], [[0, 12], [12, 4]], [[2, 6], [8, 4], [12, 4]], [[0, 4], [4, 4], [8, 8]]] },
    patches: {
      drums: { type: 'kit', kit: 'tkit', volume: 4, vols: { 36: 0, 37: 0, 38: 2, 39: 0, 42: 2, 44: 0, 46: 2, 49: -2, 51: 0, 41: 2, 45: 3, 47: 3, 50: 3, 70: 0, 54: -2 } },
      bass: { type: 'rendered', recipe: 'fbass', volume: -3, choke: 'mono', release: 0.1 },
      pad: { type: 'poly', volume: 2, poly: 24, layers: [ // analog poly pad: detuned saws, slow swell, air an octave up
        { voice: 'Synth', volume: -5, options: { oscillator: { type: 'fatsawtooth', count: 3, spread: 30 }, envelope: { attack: 2.2, decay: 2, sustain: 0.8, release: 3.5 } } },
        { voice: 'Synth', volume: -18, detune: 1200, options: { oscillator: { type: 'sine' }, envelope: { attack: 3, decay: 1, sustain: 0.8, release: 3 } } } ] },
      piano: { type: 'rendered', recipe: 'piano', volume: -2, release: 0.4, preload: false },
      arp: { type: 'rendered', recipe: 'eclean', volume: 5, release: 0.15 }, // clean guitar arpeggios into the delay
      lead: { type: 'mono', volume: 0, layers: [ // wet analog lead: saw + square, gliding, slow filter swell
        { voice: 'MonoSynth', volume: -8, options: { portamento: 0.07, oscillator: { type: 'sawtooth' }, filter: { Q: 2, type: 'lowpass', rolloff: -24 }, envelope: { attack: 0.04, decay: 0.5, sustain: 0.7, release: 0.9 }, filterEnvelope: { attack: 0.08, decay: 0.8, sustain: 0.5, release: 0.9, baseFrequency: 500, octaves: 2.4 } } },
        { voice: 'MonoSynth', volume: -13, detune: 8, options: { portamento: 0.07, oscillator: { type: 'square' }, filter: { Q: 1, type: 'lowpass', rolloff: -24 }, envelope: { attack: 0.04, decay: 0.5, sustain: 0.7, release: 0.9 }, filterEnvelope: { attack: 0.08, decay: 0.8, sustain: 0.4, release: 0.9, baseFrequency: 400, octaves: 2 } } } ] },
    },
    fx: {
      reverb: { drums: 0.12, bass: 0, keys: 0.55, arp: 0.4, lead: 0.55 },
      delay: { drums: 0, bass: 0, keys: 0.1, arp: 0.35, lead: 0.5 },
      delayFeedback: 0.45,
      chorus: { keys: 0.6, arp: 0.35, lead: 0.25 },
      vibrato: { depth: 0.05, freq: 0.45 },     // analog drift / tape wobble
      pump: 0.25,
      pan: { arp: 0.3, lead: -0.1 },
      eq: [1, 0, -1.5],
      lowcut: { keys: 90, arp: 150, lead: 150, bass: 35 },
      padLfo: { rate: 0.035, spread: 1 },
      tape: 0.25, hiss: -56,                    // master tape saturation and a little hiss
      bright: { keys: [900, 4500], arp: [3000, 12000], lead: [1800, 7000], bass: [900, 2500], drums: [9000, 16000] },
    },
    sections: {
      intro:     { drums: 'intro',  bass: false, keys: 'pad', arp: true,  lead: false, energy: -1 },
      verse:     { drums: 'verse',  bass: true,  keys: 'pad', arp: true,  lead: true,  energy: 0 },
      chorus:    { drums: 'chorus', bass: true,  keys: 'pad', arp: true,  lead: true,  energy: 1 },
      bridge:    { drums: 'bridge', bass: true,  keys: 'pad', arp: false, lead: true,  energy: 0 },
      breakdown: { drums: null,     bass: true,  keys: 'pad', forceKeys: true, arp: false, lead: false, energy: -1, maxBass: 2 },
      outro:     { drums: 'outro',  bass: true,  keys: 'pad', arp: true,  lead: false, energy: -1 },
    },
  },
  moby: {
    id: 'moby', name: 'Moby', blurb: 'Downtempo electronica',
    bpm: { min: 90, max: 115, default: 100 },
    swing: { amount: 0.08, grid: '16n' },
    humanize: { ticks: 2, vel: 0.06 },
    phraseBars: 8,
    qualities: {
      preferred: ['maj7', 'add9', 'm7', 'm9', '6'],
      colorize: { major: [['maj7', 0.6], ['add9', 0.4]], minor: [['m7', 0.6], ['m9', 0.4]], dominant: [['add9', 0.5], ['sus4', 0.2], ['', 0.3]] },
    },
    presets: [
      { roman: 'I vi IV V', modes: ['major'] },
      { roman: 'I V vi IV', modes: ['major'] },
      { roman: 'IV V iii vi', modes: ['major'] },
      { roman: 'I iii vi IV', modes: ['major'] },
      { roman: 'I IV', modes: ['major'] },
      { roman: 'i VI III VII', modes: ['minor'] },
      { roman: 'i VII VI VII', modes: ['minor'] },
      { roman: 'i v VI iv', modes: ['minor'] },
      { roman: 'i IV', modes: ['dorian'] },
      { roman: 'i III VII IV', modes: ['dorian'] },
      { roman: 'I bVII IV I', modes: ['mixolydian'] },
      { roman: 'I bVII', modes: ['mixolydian'] },
    ],
    drums: {
      extra: 'clap', fill: 'snare',
      patterns: {
        intro:  { kick: 'X...............', snare: '................', hat: '..x...x...x...x.', ohat: '................', extra: '................' },
        verse:  { kick: 'X.....x...x.....', snare: '....X.......X...', hat: 'x.x.x.x.x.x.x.x.', ohat: '..............x.', extra: '................' },
        chorus: { kick: 'X.....x.X.x.....', snare: '....X..g....X..g', hat: 'xoxoxoxoxoxoxoxo', ohat: '......x.......x.', extra: '....X.......X...' },
        bridge: { kick: 'X.........x.....', snare: '........X.......', hat: 'x.x.x.x.x.x.x.x.', ohat: '................', extra: '................' },
        outro:  { kick: 'X.......x.......', snare: '........o.......', hat: '..x...x...x...x.', ohat: '................', extra: '................' },
      },
    },
    bass: {
      range: [28, 50], gate: 0.92, fallback: '8',
      patterns: {
        1: [[0, 16, 'R']],
        2: [[0, 12, 'R'], [12, 4, '8']],
        3: [[0, 6, 'R'], [6, 6, 'R'], [12, 2, '8'], [14, 2, 'A']],
        4: [[0, 3, 'R'], [3, 3, 'R'], [6, 2, '8'], [8, 4, 'R'], [12, 2, '5'], [14, 2, 'A']],
        5: [[0, 2, 'R'], [3, 2, 'R'], [6, 2, '8'], [8, 2, 'R'], [10, 2, 'R'], [12, 2, '5'], [14, 2, 'A']],
      },
    },
    keys: {
      default: 'pad', voices: 4, strum: 0,
      range: { pad: [50, 76], piano: [52, 79] },
      comp: { 1: [[0, 16]], 2: [[0, 10], [10, 6]], 3: [[0, 6], [6, 10]], 4: [[0, 6], [6, 4], [10, 6]], 5: [[0, 4], [6, 4], [10, 2], [12, 4]] },
    },
    arp: { pattern: 'up', rate: '16n', octaves: 2, gate: 0.5, range: [60, 88] },
    lead: { range: [67, 86], rhythms: [[[0, 8], [8, 8]], [[4, 12]], [[0, 6], [6, 6], [12, 4]], [[2, 6], [10, 6]]] },
    // Patches: every tonal role is { type: 'poly'|'mono', volume (dB), layers: [{ voice, options, volume, detune (cents) }] }.
    patches: {
      guitar: { type: 'rendered', recipe: 'guitar', volume: -2, choke: 'str', release: 0.12, preload: false },
      tremolo: { type: 'rendered', recipe: 'etrem', volume: -4, choke: 'str', release: 0.03, preload: false },
      drums: { // 80s/90s drum machine: swept-sine kick, tonal snare, metallic hats
        kick: { f0: 165, f1: 46, pitchDecay: 0.09, decay: 0.5, click: -24, vol: -2 },
        snare: { noise: 'white', attack: 0.001, decay: 0.2, hp: 1300, lp: 8500, bodyF0: 270, bodyF1: 185, bodyDecay: 0.11, bodyVol: -3, vol: -1 },
        hat: { tune: 1, noise: 0.25, hp: 7000, bp: 10000, decay: 0.05, vol: 9 }, ohat: { decay: 0.4, vol: 5 },
        clap: { freq: 1150, Q: 1.3, decay: 0.18, vol: 8 }, shaker: { freq: 7500, attack: 0.012, decay: 0.06, vol: -8 },
        tom: { decay: 0.4, octaves: 2.5, vol: -5 }, rim: { vol: -16 }, bus: { threshold: -16, ratio: 3 } },
      bass: { type: 'mono', volume: -9, layers: [ // filtered saw + sine sub, slight glide
        { voice: 'MonoSynth', volume: -9, options: { portamento: 0.02, oscillator: { type: 'sawtooth' }, filter: { Q: 2, type: 'lowpass', rolloff: -24 }, envelope: { attack: 0.01, decay: 0.4, sustain: 0.6, release: 0.3 }, filterEnvelope: { attack: 0.005, decay: 0.35, sustain: 0.25, release: 0.4, baseFrequency: 90, octaves: 2.6 } } },
        { voice: 'Synth', volume: -4, options: { portamento: 0.02, oscillator: { type: 'sine' }, envelope: { attack: 0.008, decay: 0.2, sustain: 0.9, release: 0.3 } } } ] },
      piano: { type: 'poly', volume: 5, poly: 24, layers: [ // FM electric piano: 1:1 body + 14:1 tine
        { voice: 'FMSynth', volume: -6, options: { harmonicity: 1, modulationIndex: 3.2, oscillator: { type: 'sine' }, modulation: { type: 'sine' }, envelope: { attack: 0.002, decay: 2.4, sustain: 0.18, release: 1.1 }, modulationEnvelope: { attack: 0.002, decay: 0.6, sustain: 0.22, release: 0.8 } } },
        { voice: 'FMSynth', volume: -22, options: { harmonicity: 14, modulationIndex: 0.7, oscillator: { type: 'sine' }, modulation: { type: 'sine' }, envelope: { attack: 0.001, decay: 0.5, sustain: 0, release: 0.4 }, modulationEnvelope: { attack: 0.001, decay: 0.08, sustain: 0, release: 0.1 } } } ] },
      pad: { type: 'poly', volume: -4, poly: 24, layers: [ // detuned saws + sine air an octave up
        { voice: 'Synth', volume: -8, options: { oscillator: { type: 'fatsawtooth', count: 3, spread: 22 }, envelope: { attack: 1.6, decay: 2, sustain: 0.75, release: 4 } } },
        { voice: 'Synth', volume: -20, detune: 1200, options: { oscillator: { type: 'sine' }, envelope: { attack: 2.5, decay: 1, sustain: 0.8, release: 3.5 } } } ] },
      arp: { type: 'poly', volume: -1, poly: 12, layers: [ // resonant filter-envelope pluck
        { voice: 'MonoSynth', volume: -6, options: { oscillator: { type: 'square' }, filter: { Q: 3, type: 'lowpass', rolloff: -24 }, envelope: { attack: 0.002, decay: 0.3, sustain: 0.05, release: 0.3 }, filterEnvelope: { attack: 0.001, decay: 0.16, sustain: 0, release: 0.2, baseFrequency: 450, octaves: 3.4 } } },
      ] },
      lead: { type: 'poly', volume: -1, poly: 6, layers: [ // warm analog lead
        { voice: 'MonoSynth', volume: -8, options: { oscillator: { type: 'sawtooth' }, filter: { Q: 1, type: 'lowpass', rolloff: -24 }, envelope: { attack: 0.06, decay: 0.4, sustain: 0.7, release: 1 }, filterEnvelope: { attack: 0.08, decay: 0.6, sustain: 0.5, release: 1, baseFrequency: 600, octaves: 1.6 } } },
        { voice: 'Synth', volume: -12, detune: 7, options: { oscillator: { type: 'triangle' }, envelope: { attack: 0.06, decay: 0.4, sustain: 0.7, release: 1 } } } ] },
    },
    fx: {
      reverb: { drums: 0.12, bass: 0, keys: 0.5, arp: 0.4, lead: 0.45 },
      delay: { drums: 0, bass: 0, keys: 0.08, arp: 0.32, lead: 0.35 },
      delayFeedback: 0.42,
      chorus: { keys: 0.5, arp: 0.2, lead: 0.15 },
      vibrato: { depth: 0.09, freq: 0.7 },     // tape wobble
      pump: 0.5,
      pan: { arp: 0.2, lead: -0.15 },
      eq: [1.5, 0, -2.5],                       // warm, rolled-off top like tape                                // sidechain-style duck depth on keys/arp/lead
      padLfo: { rate: 0.045, spread: 1 },    // slow filter motion on keys
      bright: { keys: [900, 4000], arp: [1800, 7000], lead: [1500, 5000], bass: [500, 1600], drums: [10000, 18000] },
    },
    sections: {
      intro:     { drums: 'intro',  bass: false, keys: 'pad', arp: true,  lead: false, energy: -1 },
      verse:     { drums: 'verse',  bass: true,  keys: 'pad', arp: true,  lead: false, energy: 0 },
      chorus:    { drums: 'chorus', bass: true,  keys: 'pad', arp: true,  lead: true,  energy: 1 },
      bridge:    { drums: 'bridge', bass: true,  keys: 'piano', arp: false, lead: true, energy: 0 },
      breakdown: { drums: null,     bass: true,  keys: 'pad', forceKeys: true, arp: false, lead: false, energy: -1, maxBass: 2 },
      outro:     { drums: 'outro',  bass: true,  keys: 'pad', arp: true,  lead: false, energy: -1 },
    },
  },

  folk: {
    id: 'folk', name: 'Indie folk', blurb: 'Blind Pilot / Real Estate',
    bpm: { min: 100, max: 130, default: 116 },
    swing: { amount: 0.22, grid: '8n' },
    humanize: { ticks: 5, vel: 0.12 },
    phraseBars: 4,
    qualities: {
      preferred: ['', 'm', 'add9', 'sus2', 'sus4', 'm7'],
      colorize: { major: [['', 0.6], ['add9', 0.3], ['sus2', 0.1]], minor: [['m', 0.6], ['m7', 0.4]], dominant: [['', 0.6], ['sus4', 0.25], ['add9', 0.15]] },
    },
    presets: [
      { roman: 'I vi IV V', modes: ['major'] },
      { roman: 'I IV I V', modes: ['major'] },
      { roman: 'I V vi IV', modes: ['major'] },
      { roman: 'I iii IV I', modes: ['major'] },
      { roman: 'IV I V vi', modes: ['major'] },
      { roman: 'i VII VI VII', modes: ['minor'] },
      { roman: 'i iv VII III', modes: ['minor'] },
      { roman: 'i IV i IV', modes: ['dorian'] },
      { roman: 'i III IV i', modes: ['dorian'] },
      { roman: 'I bVII IV I', modes: ['mixolydian'] },
      { roman: 'I bVII I IV', modes: ['mixolydian'] },
    ],
    drums: {
      extra: 'shaker', fill: 'toms',
      patterns: {
        intro:  { kick: '................', snare: '................', hat: '................', ohat: '................', extra: 'x.o.x.o.x.o.x.o.' },
        verse:  { kick: 'X.......X.....o.', snare: '....x.......x...', hat: 'o.o.o.o.o.o.o.o.', ohat: '................', extra: 'x.o.x.o.x.o.x.o.' },
        chorus: { kick: 'X.....o.X.o.....', snare: '....X..g....X..g', hat: 'x.x.x.x.x.x.x.x.', ohat: '..............x.', extra: 'xoxoxoxoxoxoxoxo' },
        bridge: { kick: 'X...............', snare: '........x.......', hat: '................', ohat: '................', extra: 'x.o.x.o.x.o.x.o.' },
        outro:  { kick: 'X...............', snare: '................', hat: 'o.o.o.o.o.o.o.o.', ohat: '................', extra: 'x...x...x...x...' },
      },
    },
    bass: {
      range: [28, 52], gate: 0.85, fallback: '5',
      patterns: {
        1: [[0, 8, 'R'], [8, 8, '5']],
        2: [[0, 6, 'R'], [6, 2, 'R'], [8, 8, '5']],
        3: [[0, 4, 'R'], [4, 4, '5'], [8, 4, '8'], [12, 4, 'A']],
        4: [[0, 4, 'R'], [4, 2, '5'], [6, 2, 'R'], [8, 4, '8'], [12, 2, '5'], [14, 2, 'A']],
        5: [[0, 2, 'R'], [2, 2, 'R'], [4, 4, '5'], [8, 2, '8'], [10, 2, '5'], [12, 2, '3'], [14, 2, 'A']],
      },
    },
    keys: {
      default: 'piano', voices: 4, strum: 4,
      range: { pad: [50, 74], piano: [55, 79] },
      comp: { 1: [[0, 16]], 2: [[0, 8], [8, 8]], 3: [[0, 8], [8, 6], [14, 2]], 4: [[0, 6], [6, 2], [8, 6], [14, 2]], 5: [[0, 4], [4, 4], [8, 4], [12, 4]] },
    },
    arp: { style: 'fingerpick', capo: 2, ring: 4, pattern: 'updown', rate: '8n', octaves: 1, gate: 1, range: [55, 84] },
    lead: { range: [69, 88], rhythms: [[[0, 4], [6, 2], [8, 8]], [[2, 6], [8, 8]], [[0, 12]], [[4, 4], [8, 4], [12, 4]]] },
    patches: {
      // Folk plays recorded samples (FluidR3 GM soundfont, MIT, embedded below); the physical models in SOUND.render are the fallback.
      drums: { type: 'kit', kit: 'folk', ghost: 40, volume: 4, vols: { 36: -2, 37: 4, 38: 10, 39: 4, 40: 8, 42: 10, 46: 8, 45: -2, 47: -2, 50: -2, 70: 2 } },
      bass: { type: 'rendered', recipe: 'upright', volume: -3, choke: 'mono', release: 0.06 },
      guitar: { type: 'rendered', recipe: 'guitar', volume: -4, choke: 'str', release: 0.12 },
      tremolo: { type: 'rendered', recipe: 'guitar', volume: -2, choke: 'str', release: 0.03, preload: false },
      piano: { type: 'rendered', recipe: 'piano', volume: 6, release: 0.35 },
      pad: { type: 'poly', volume: -8, poly: 24, layers: [ // soft harmonium-like reed pad (breakdowns)
        { voice: 'Synth', volume: -6, options: { oscillator: { type: 'fattriangle', count: 3, spread: 16 }, envelope: { attack: 0.7, decay: 1, sustain: 0.8, release: 2.2 } } },
        { voice: 'Synth', volume: -20, detune: 1200, options: { oscillator: { type: 'sine' }, envelope: { attack: 0.9, decay: 1, sustain: 0.8, release: 2 } } } ] },
      arp: { type: 'rendered', recipe: 'guitar', volume: -1, choke: 'str', release: 0.1 },  // second, fingerpicked guitar
      banjo: { type: 'rendered', recipe: 'banjo', volume: 8, choke: 'str', release: 0.08 },
      lead: { type: 'rendered', recipe: 'vibes', volume: 8, release: 0.8 },
    },
    fx: {
      reverb: { drums: 0.06, bass: 0, keys: 0.22, guitar: 0.16, arp: 0.2, lead: 0.25, banjo: 0.18 },
      delay: { drums: 0, bass: 0, keys: 0, arp: 0.08, lead: 0.12 },
      delayFeedback: 0.25,
      chorus: { keys: 0, guitar: 0, arp: 0.12, lead: 0 },
      pan: { keys: 0.25, guitar: -0.4, arp: 0.1, lead: -0.1, banjo: 0.5 },
      vibrato: { depth: 0, freq: 5 },
      pump: 0,
      eq: [-1, 0, 1.5],
      lowcut: { keys: 80, guitar: 70, arp: 100, lead: 150, bass: 35, banjo: 100 },
      padLfo: { rate: 0.05, spread: 0 },
      bright: { keys: [9000, 16000], guitar: [12000, 18000], arp: [12000, 18000], lead: [9000, 16000], bass: [3000, 5000], drums: [14000, 18000], banjo: [5500, 9000] }, // acoustic: energy barely closes the filter; banjo top end tamed
    },
    sections: {
      intro:     { drums: 'intro',  bass: false, keys: 'piano', guitar: 'strum', arp: true,  lead: false, energy: -1 },
      verse:     { drums: 'verse',  bass: true,  keys: 'piano', guitar: 'strum', arp: true,  lead: false, energy: 0, banjo: 4 },
      chorus:    { drums: 'chorus', bass: true,  keys: 'piano', guitar: 'strum', arp: true,  lead: true,  energy: 1, banjo: true },
      bridge:    { drums: 'bridge', bass: true,  keys: 'piano', guitar: null,    arp: true,  lead: true,  energy: 0 },
      breakdown: { drums: null,     bass: true,  keys: 'pad', forceKeys: true, arp: false, lead: false, energy: -1, maxBass: 2 },
      outro:     { drums: 'outro',  bass: true,  keys: 'piano', guitar: 'strum', arp: false, lead: false, energy: -1 },
    },
  },
  postrock: {
    id: 'postrock', name: 'Post-rock', blurb: 'Explosions in the Sky',
    bpm: { min: 80, max: 140, default: 112 },
    swing: { amount: 0, grid: '16n' },
    humanize: { ticks: 2, vel: 0.05 },
    phraseBars: 8,
    qualities: {
      preferred: ['', 'add9', 'maj7', 'm', 'm7', 'sus2'],
      colorize: { major: [['', 0.5], ['add9', 0.35], ['maj7', 0.15]], minor: [['m', 0.6], ['m7', 0.4]], dominant: [['', 0.5], ['add9', 0.3], ['sus4', 0.2]] },
    },
    presets: [
      { roman: 'I vi IV V', modes: ['major'] },
      { roman: 'I IV vi V', modes: ['major'] },
      { roman: 'vi IV I V', modes: ['major'] },
      { roman: 'I iii IV IV', modes: ['major'] },
      { roman: 'IV I V vi', modes: ['major'] },
      { roman: 'i VI III VII', modes: ['minor'] },
      { roman: 'i VI iv VII', modes: ['minor'] },
      { roman: 'i III VII IV', modes: ['dorian'] },
      { roman: 'I bVII IV I', modes: ['mixolydian'] },
    ],
    drums: {
      extra: 'floor', fill: 'toms', hat: 'ride', crash: true,
      patterns: {
        intro:  { kick: '................', snare: '................', hat: '................', ohat: '................', extra: '................' },
        verse:  { kick: 'X.......X.......', snare: '........x.......', hat: 'x.x.x.x.x.x.x.x.', ohat: '................', extra: '................' },
        chorus: { kick: 'X...x...X...x...', snare: '....X.......X...', hat: 'x.x.x.x.x.x.x.x.', ohat: '................', extra: 'x...x...x...x...' },
        bridge: { kick: 'X...............', snare: '................', hat: '................', ohat: '................', extra: 'X..x..x.X..x..x.' },
        outro:  { kick: 'X...............', snare: '................', hat: 'x...x...x...x...', ohat: '................', extra: '................' },
      },
    },
    bass: {
      range: [28, 52], gate: 0.95, fallback: '8',
      patterns: {
        1: [[0, 16, 'R']],
        2: [[0, 8, 'R'], [8, 8, 'R']],
        3: [[0, 4, 'R'], [4, 4, 'R'], [8, 4, 'R'], [12, 4, 'R']],
        4: [[0, 2, 'R'], [2, 2, 'R'], [4, 2, 'R'], [6, 2, 'R'], [8, 2, 'R'], [10, 2, 'R'], [12, 2, 'R'], [14, 2, 'A']],
        5: [[0, 2, 'R'], [2, 2, 'R'], [4, 2, '8'], [6, 2, 'R'], [8, 2, 'R'], [10, 2, 'R'], [12, 2, '8'], [14, 2, 'A']],
      },
    },
    keys: {
      default: 'piano', voices: 4, strum: 2,
      range: { pad: [52, 79], piano: [57, 84] },
      comp: { 1: [[0, 16]], 2: [[0, 16]], 3: [[0, 8], [8, 8]], 4: [[0, 4], [4, 4], [8, 4], [12, 4]], 5: [[0, 4], [4, 4], [8, 4], [12, 4]] },
      tremolo: { range: [62, 86] },
    },
    arp: { pattern: 'updown', rate: '8n', octaves: 1, gate: 1.2, range: [62, 88] },
    lead: { range: [76, 98], rhythms: [[[0, 4], [4, 4], [8, 8]], [[0, 8], [8, 8]], [[0, 2], [2, 2], [4, 4], [8, 8]], [[4, 4], [12, 4]]] },
    patches: {
      // recorded samples (FluidR3 GM, MIT): clean/overdriven electric guitars, fingered bass, glockenspiel, room kit
      drums: { type: 'kit', kit: 'rkit', volume: 0, vols: { 36: 0, 37: 0, 38: 5, 42: 4, 46: 4, 49: 0, 57: 0, 51: 4, 53: 3, 41: 3, 43: 3, 45: 6, 47: 6, 48: 6, 50: 6 } },
      bass: { type: 'rendered', recipe: 'fbass', volume: -2, choke: 'mono', release: 0.08 },
      tremolo: { type: 'rendered', recipe: 'etrem', volume: 0, choke: 'str', release: 0.06 },
      guitar: { type: 'rendered', recipe: 'eclean', volume: -2, choke: 'str', release: 0.12, preload: false },
      piano: { type: 'rendered', recipe: 'piano', volume: 5, release: 0.5 },
      pad: { type: 'poly', volume: -6, poly: 24, layers: [ // reverb-drenched swell for intros and breakdowns
        { voice: 'Synth', volume: -6, options: { oscillator: { type: 'fatsawtooth', count: 3, spread: 18 }, envelope: { attack: 2.5, decay: 2, sustain: 0.8, release: 5 } } },
        { voice: 'Synth', volume: -16, detune: 1200, options: { oscillator: { type: 'sine' }, envelope: { attack: 3, decay: 1, sustain: 0.8, release: 4 } } } ] },
      arp: { type: 'rendered', recipe: 'eclean', volume: 5, choke: 'str', release: 0.15 },
      lead: { type: 'rendered', recipe: 'glock', volume: -4, release: 0.6 },
    },
    fx: {
      reverb: { drums: 0.1, bass: 0, keys: 0.4, guitar: 0.45, arp: 0.45, lead: 0.5 },
      delay: { drums: 0, bass: 0, keys: 0.08, guitar: 0.12, arp: 0.28, lead: 0.2 },
      delayFeedback: 0.32,
      chorus: { keys: 0, guitar: 0.1, arp: 0.2, lead: 0 },
      vibrato: { depth: 0, freq: 5 },
      pump: 0,
      pan: { keys: 0.1, guitar: -0.35, arp: 0.4, lead: 0.15 },
      eq: [0, 0, 0.5],
      lowcut: { keys: 70, guitar: 160, arp: 180, lead: 300, bass: 35 },
      padLfo: { rate: 0.03, spread: 0.6 },
      // energy opens the filters: the crescendo is part of the sound
      bright: { keys: [6000, 16000], guitar: [2500, 16000], arp: [3000, 16000], lead: [5000, 16000], bass: [1200, 4000], drums: [7000, 18000] },
    },
    sections: {
      intro:     { drums: null,     bass: false, keys: 'piano', guitar: null,      arp: true,  lead: false, energy: -1 },
      verse:     { drums: 'verse',  bass: true,  keys: 'piano', guitar: 'tremolo', arp: true,  lead: false, energy: 0 },
      chorus:    { drums: 'chorus', bass: true,  keys: 'piano', guitar: 'tremolo', arp: true,  lead: true,  energy: 2 },
      bridge:    { drums: 'bridge', bass: true,  keys: 'piano', guitar: 'tremolo', arp: true,  lead: true,  energy: 1 },
      breakdown: { drums: null,     bass: true,  keys: 'pad', forceKeys: true, arp: false, lead: false, energy: -1, maxBass: 2 },
      outro:     { drums: 'outro',  bass: true,  keys: 'piano', guitar: null,      arp: true,  lead: true,  energy: -1 },
    },
  },
};
SOUND.SECTIONS = ['intro', 'verse', 'chorus', 'bridge', 'breakdown', 'outro'];

/* ---------------------------- generators (pure) ----------------------------
   Each: gen(ctx) -> { events, mem }.  ctx carries genre, section, energy, chord, nextChord,
   barIndex, seed, meter, settings, and prior-bar memory (voicings etc.).
   Event model (shared with future MIDI input/recording):
     { inst, pitch (MIDI number; GM drum map for drums), tick (from bar start, PPQ 192), dur (ticks), vel (0..1) }
   Optional: str (guitar string 0-5, for choking), grp (notes of one strum share timing), damp (silence that string). */
SOUND.generators = (() => {
  const { rng, hash, clamp, pick, mod } = SOUND.util;
  const T = SOUND.theory;
  const GM = { kick: 36, rim: 37, snare: 38, clap: 39, chat: 42, ohat: 46, tomL: 45, tomM: 47, tomH: 50, shaker: 70, floor: 43, crash: 49, ride: 51 };
  const CHARV = { X: 1, x: 0.8, o: 0.55, g: 0.3 };
  const velScale = e => 0.62 + 0.095 * (e - 1);
  const ev = (inst, pitch, tick, dur, vel) => ({ inst, pitch, tick: Math.round(tick), dur: Math.max(1, Math.round(dur)), vel: clamp(vel, 0.05, 1) });
  const RATE_TICKS = { '8n': 96, '16n': 48, '8t': 64 };

  function drumLines(genre, key, meter) {
    const pat = genre.drums.patterns[key];
    if (!pat) return null;
    if (meter.id === '4/4') return pat;
    const t12 = s => (s || '').padEnd(16, '.').slice(0, 12);
    const has = s => /[Xxog]/.test(s || '');
    if (meter.id === '3/4') return { kick: has(pat.kick) ? 'X...........' : '', snare: has(pat.snare) ? (key === 'bridge' ? '........x...' : '....x...x...') : '', hat: t12(pat.hat), ohat: '', extra: t12(pat.extra) };
    return { kick: has(pat.kick) ? 'X.........x.' : '', snare: has(pat.snare) ? '......X.....' : '', hat: has(pat.hat) ? 'x.o.o.x.o.o.' : '', ohat: '', extra: has(pat.extra) ? 'x.o.o.x.o.o.' : '' };
  }

  function drums(ctx) {
    const { genre, rule, energy, meter, seed } = ctx, events = [];
    if (!rule.drums) return { events };
    const lines = drumLines(genre, rule.drums, meter);
    const r = rng(hash(seed, 'drums', ctx.section, ctx.barIndex % genre.phraseBars));
    const sub = meter.barTicks / meter.steps, vs = velScale(energy);
    const extraVoice = GM[genre.drums.extra];
    const voice = { kick: GM.kick, snare: GM.snare, hat: GM[genre.drums.hat || 'chat'], ohat: GM.ohat, extra: extraVoice };
    const fillLen = energy >= 3 ? meter.steps / 2 : meter.steps / 4;
    const fillFrom = ctx.isFill ? meter.steps - fillLen : Infinity;
    const ohatSteps = new Set();
    if (lines.ohat) for (let s = 0; s < meter.steps; s++) if (CHARV[lines.ohat[s]]) ohatSteps.add(s);

    for (const [line, str] of Object.entries(lines)) {
      if (!str) continue;
      for (let s = 0; s < meter.steps; s++) {
        if (s >= fillFrom && !(line === 'kick' && s === fillFrom)) continue;
        let v = CHARV[str[s]] || 0;
        const c = str[s];
        if (line === 'hat' || (line === 'extra' && genre.drums.extra === 'shaker')) {
          if (line === 'hat' && ohatSteps.has(s)) continue;
          if (energy === 1 && s % 4 !== 0) v = 0;
          else if (energy === 2 && s % 2 !== 0) v = 0;
          if (!v && s % 2 === 1 && !meter.compound) {
            if (energy === 5 || (energy === 4 && r() < 0.45)) v = 0.35;
          }
        }
        if (line === 'kick' && energy === 1 && s !== 0 && r() < 0.5) v = 0;
        if (line === 'snare' && c === 'g') v = energy >= 3 && r() < 0.6 ? 0.28 : 0;
        if (line === 'extra' && genre.drums.extra === 'clap' && energy <= 2) v = 0;
        if (line === 'ohat' && energy <= 1) v = 0;
        if (v && c !== 'X' && r() < 0.05) v = 0; // variation: occasional drop
        if (v) events.push(ev('drums', voice[line], s * sub, sub, v * vs));
      }
    }
    if (lines.kick && energy >= 4 && !ctx.isFill && !meter.compound && r() < 0.4) {
      const s = pick(r, [10, 14, 7]);
      if (!lines.kick[s] || lines.kick[s] === '.') events.push(ev('drums', GM.kick, s * sub, sub, 0.6 * vs));
    }
    if (ctx.isFill) {
      const step = energy >= 3 ? 1 : 2, n = Math.floor(fillLen / step);
      for (let k = 0; k < n; k++) {
        const s = fillFrom + k * step, prog = (k + 1) / n;
        if (genre.drums.fill === 'toms') {
          const tom = prog < 0.34 ? GM.tomH : prog < 0.67 ? GM.tomM : GM.tomL;
          events.push(ev('drums', k === 0 ? GM.snare : tom, s * sub, sub * step, (0.5 + 0.45 * prog) * vs));
        } else {
          events.push(ev('drums', GM.snare, s * sub, sub * step, (0.35 + 0.6 * prog) * vs));
          if (k === n - 1 && genre.drums.extra === 'clap') events.push(ev('drums', GM.clap, s * sub, sub, 0.9 * vs));
        }
      }
    }
    if (ctx.afterFill || (genre.drums.crash && ctx.barIndex === 0 && energy >= 4)) events.push(ev('drums', genre.drums.crash ? GM.crash : GM.ohat, 0, sub * 4, 0.85 * vs));
    if (genre.fx.pump) for (let b = 0; b < meter.beats; b++) events.push(ev('pump', 0, b * meter.beatTicks, meter.beatTicks, genre.fx.pump * (0.6 + 0.1 * energy)));
    return { events };
  }

  function scaleTemplate(t, meter) { const k = meter.steps / 16; return t.map(([s, d, x]) => [Math.round(s * k), Math.max(1, Math.round(d * k)), x]); }

  function bass(ctx) {
    const { genre, rule, energy, meter, chord, nextChord, seed } = ctx, B = genre.bass;
    if (!rule.bass) return { events: [], mem: { bass: ctx.mem.bass } };
    const level = clamp(Math.min(energy, rule.maxBass || 5), 1, 5);
    const r = rng(hash(seed, 'bass', ctx.section, ctx.barIndex % 8));
    const sub = meter.barTicks / meter.steps, vs = velScale(energy), events = [];
    let prev = ctx.mem.bass ?? B.range[0] + 7;
    const rootPc = chord.bass ?? chord.root;
    const R = T.nearestPitch(rootPc, B.range, prev);
    const third = chord.iv.includes(3) ? 3 : chord.iv.includes(4) ? 4 : chord.iv.includes(2) ? 2 : 5;
    for (const [s, d, deg] of scaleTemplate(B.patterns[level], meter)) {
      let p, kind = deg;
      if (kind === 'A' && !(ctx.changeNext && nextChord)) kind = B.fallback;
      if (kind === 'R') p = R;
      else if (kind === '5') p = R + 7 <= B.range[1] ? R + 7 : R - 5;
      else if (kind === '8') p = R + 12 <= B.range[1] + 7 ? R + 12 : R;
      else if (kind === '3') p = R + third;
      else { // approach note into the next chord's bass
        const target = T.nearestPitch(nextChord.bass ?? nextChord.root, B.range, R);
        const x = r(); p = x < 0.5 ? target - 1 : x < 0.75 ? target + 1 : target - 2;
        if (p === R) p = target + 1;
      }
      events.push(ev('bass', p, s * sub, d * sub * B.gate, (s === 0 ? 0.95 : 0.78) * vs));
      prev = p;
    }
    return { events, mem: { bass: R } };
  }

  const DEFAULT_GUITAR = { pos: 0, stagger: [3, 2], strum: {
    '4/4': { 1: 'D.......', 2: 'D...D...', 3: 'D.DU.UDU', 4: 'D.DU.UDU', 5: 'DUDUDUDU' },
    '3/4': { 1: 'D.....', 2: 'D.D.D.', 3: 'D.DUDU', 4: 'D.DUDU', 5: 'DUDUDU' },
    '6/8': { 1: 'D.....', 2: 'D..D..', 3: 'D.UD.U', 4: 'D.UDUU', 5: 'DUUDUU' } } };

  // Strummed guitar: real fretboard shape, down strums low->high, up strums hit the top strings high->low,
  // strings not in the shape are damped on the downbeat. Events carry `str` (string, for choking) and `grp` (one strum).
  function strum(ctx) {
    const { genre, energy, meter, chord } = ctx, G = genre.keys.guitar || DEFAULT_GUITAR, events = [];
    const V = T.guitarVoicing(chord, { minPos: G.pos || 0 });
    const pat = (G.strum[meter.id] || G.strum['4/4'])[energy];
    const step = meter.barTicks / pat.length, vs = velScale(energy), stag = energy >= 4 ? G.stagger[1] : G.stagger[0];
    const playing = new Set(V.map(n => n.str));
    [...pat].forEach((c, i) => {
      if (c === '.') return;
      const t0 = i * step, down = c === 'D', grp = 'g' + i;
      const strs = down ? V : V.filter(n => n.str >= 2).slice(-4).reverse();
      const accent = i === 0 ? 1 : t0 % meter.beatTicks === 0 ? 0.85 : 0.72;
      const base = (down ? 0.95 : 0.6) * accent * vs;
      const dur = meter.barTicks - t0 + meter.beatTicks;
      strs.forEach((n, k) => events.push({ ...ev('guitar', n.midi, t0 + k * stag, dur, base * (1 - 0.035 * k)), str: n.str, grp }));
      if (down && i === 0) for (let s = 0; s < 6; s++) if (!playing.has(s)) events.push({ ...ev('guitar', 0, t0, 1, 0.05), str: s, grp, damp: true });
    });
    return { events, mem: { keys: V.map(n => n.midi) } };
  }

  // Banjo: open-G shapes on the 4 long strings, 5th-string drone tuned to the song's key (like a capo + spike),
  // Scruggs forward roll (3-2-1-5-2-1-5-1) at energy 3+, alternating-thumb roll below. rule.banjo: true or a minimum energy.
  function banjo(ctx) {
    const { rule, energy, meter, chord, settings } = ctx, events = [];
    if (!(rule.banjo === true || (typeof rule.banjo === 'number' && energy >= rule.banjo))) return { events };
    const V = T.banjoVoicing(chord), drone = T.nearestPitch(settings.key, [62, 70], 67);
    const at = s => s === 4 ? { midi: drone, str: 4 } : (V.find(n => n.str === s) || V[V.length - 1]);
    const roll = energy >= 3 ? [1, 2, 3, 4, 2, 3, 4, 3] : [1, 3, 0, 3, 1, 3, 0, 3];
    const steps = Math.floor(meter.barTicks / 96), vs = velScale(energy);
    for (let i = 0; i < steps; i++) {
      const n = at(roll[i % roll.length]), tick = i * 96;
      events.push({ ...ev('banjo', n.midi, tick, 96 * 3, (tick % meter.beatTicks === 0 ? 0.85 : 0.66) * vs), str: n.str });
    }
    return { events };
  }

  // Fingerpicking (Travis style): thumb alternates bass string / next string on the beats, fingers pick the top strings between.
  function fingerpick(ctx) {
    const { genre, energy, meter, chord, settings, seed } = ctx, A = genre.arp, events = [];
    const cap = A.capo || 0; // capo: play open shapes `cap` frets up (the classic second-guitar jangle)
    const shifted = { ...chord, root: mod(chord.root - cap, 12), bass: chord.bass == null ? null : mod(chord.bass - cap, 12) };
    const V = T.guitarVoicing(shifted).map(n => ({ ...n, fret: n.fret + cap, midi: n.midi + cap }));
    const bassN = V[0], alt = V.find(n => n.str > bassN.str && n.str <= bassN.str + 2 && n.str <= 3) || V[1] || V[0];
    let tops = V.filter(n => n.str >= 3); if (tops.length < 2) tops = V.slice(-3);
    const rate = RATE_TICKS[settings.arpRate || A.rate] || 96, steps = Math.floor(meter.barTicks / rate);
    const r = rng(hash(seed, 'pick', ctx.section, ctx.barIndex % 8)), keep = [0.45, 0.6, 0.8, 0.92, 1][energy - 1], vs = velScale(energy);
    const seq = [tops.length - 2, tops.length - 1, Math.max(0, tops.length - 3), tops.length - 1];
    for (let i = 0; i < steps; i++) {
      const tick = i * rate;
      let n, v;
      if (i % 2 === 0) { n = (i / 2) % 2 === 0 ? bassN : alt; v = 0.78; }
      else { if (r() > keep) continue; n = tops[Math.max(0, seq[((i - 1) / 2) % 4])]; v = 0.6; }
      events.push({ ...ev('arp', n.midi, tick, rate * (A.ring || 4), v * vs), str: n.str });
    }
    return { events };
  }

  // Tremolo picking: a slow chord-tone melody, each note re-picked as fast 16ths/32nds; at high energy a harmony
  // line joins and the hard picks switch the guitar to its overdriven layer (velocity layers in the sample bank).
  function tremolo(ctx) {
    const { genre, energy, meter, chord, seed } = ctx, K = genre.keys.tremolo || { range: [62, 86] }, events = [];
    const r = rng(hash(seed, 'trem', ctx.section, ctx.barIndex % 4));
    const segs = Math.max(1, Math.round(meter.beats * (energy >= 4 ? 1 : 0.5))), segLen = meter.barTicks / segs;
    const pick = 48, vs = velScale(energy), base = energy >= 4 ? 0.8 : 0.62; // even 16ths, clean tone
    const ord = [...chord.iv].sort((a, b) => rank(a) - rank(b)).map(iv => mod(chord.root + iv, 12));
    let prev = ctx.mem.trem ?? Math.round((K.range[0] + K.range[1]) / 2);
    for (let g = 0; g < segs; g++) {
      const target = prev + pick_(r, [0, 2, -2, 3, -3, 5]);
      const p = T.nearestPitch(ord[Math.floor(r() * Math.min(3, ord.length))], K.range, target);
      const harm = energy >= 5 ? T.nearestPitch(ord.find(pc => pc !== mod(p, 12)) ?? ord[0], [p - 9, p - 3], p - 5) : null;
      for (let t = 0, k = 0; t < segLen - 1; t += pick, k++) {
        const swell = energy >= 4 ? 0.9 + 0.1 * (t / segLen) : 1, accent = k % 2 === 0 ? 1 : 0.95;
        const tick = Math.round(g * segLen + t), grp = 'tr' + g; // a whole tremolo note moves as one: picks stay perfectly even
        events.push({ ...ev('tremolo', p, tick, pick * 1.6, base * accent * swell * vs), str: 0, grp });
        if (harm != null) events.push({ ...ev('tremolo', harm, tick, pick * 1.6, base * 0.6 * accent * swell * vs), str: 1, grp });
      }
      prev = p;
    }
    return { events, mem: { trem: prev } };
    function rank(iv) { const x = iv % 12; return x === 3 || x === 4 ? 0 : x === 7 ? 1 : x === 0 ? 2 : x === 2 || x === 11 ? 1.5 : 3; }
  }
  function pick_(r, arr) { return arr[Math.floor(r() * arr.length)]; }

  // Rhythm guitar part (own channel): strummed acoustic (rule.guitar 'strum') or tremolo-picked electric ('tremolo').
  function guitar(ctx) {
    const g = ctx.rule.guitar;
    if (!g) return { events: [] };
    const out = g === 'tremolo' ? tremolo(ctx) : strum(ctx);
    return { events: out.events, mem: g === 'tremolo' ? out.mem : {} };
  }

  function keysStyleFor(ctx) {
    const { rule, settings, genre } = ctx;
    if (!rule.keys) return null;
    if (rule.forceKeys) return rule.keys;
    return settings.keysStyle && settings.keysStyle !== 'auto' ? settings.keysStyle : (rule.keys || genre.keys.default);
  }

  function keys(ctx) {
    const { genre, energy, meter, chord } = ctx, K = genre.keys, events = [];
    const style = keysStyleFor(ctx);
    if (!style) return { events, mem: { keys: ctx.mem.keys } };
    if (style === 'guitar') return strum(ctx);
    if (style === 'tremolo') return tremolo(ctx);
    const vs = velScale(energy), sub = meter.barTicks / meter.steps;
    if (style === 'pad') {
      if (!ctx.padStart && ctx.mem.keys) return { events, mem: { keys: ctx.mem.keys } };
      const v = T.voiceLead(ctx.mem.keys, chord, K.range.pad, K.voices);
      const dur = (ctx.chordBars - ctx.chordBar) * meter.barTicks - sub / 2;
      v.forEach(n => events.push(ev('pad', n, 0, dur, 0.7 * vs)));
      return { events, mem: { keys: v } };
    }
    const v = T.voiceLead(ctx.mem.keys, chord, K.range.piano, K.voices);
    scaleTemplate(K.comp[energy].map(([s, d]) => [s, d, 0]), meter).forEach(([s, d], i) => {
      v.forEach((n, k) => events.push(ev('piano', n, s * sub + k * K.strum, d * sub * 0.95, (i === 0 ? 0.75 : 0.6) * vs)));
    });
    return { events, mem: { keys: v } };
  }

  function arp(ctx) {
    const { genre, rule, energy, meter, chord, settings, seed } = ctx, A = genre.arp, events = [];
    if (!rule.arp) return { events };
    if (A.style === 'fingerpick') return fingerpick(ctx);
    const pattern = settings.arpPattern || A.pattern, rate = RATE_TICKS[settings.arpRate || A.rate], oct = +(settings.arpOctaves || A.octaves);
    const pcs = [...new Set(chord.iv.map(x => mod(chord.root + x, 12)))];
    const start = A.range[0] + mod(chord.root - A.range[0], 12);
    const notes = [];
    for (let p = start; p < start + 12 * oct; p++) if (pcs.includes(mod(p, 12))) notes.push(p);
    notes.push(start + 12 * oct);
    const n = notes.length, steps = Math.floor(meter.barTicks / rate);
    const r = rng(hash(seed, 'arp', ctx.section, ctx.barIndex % 8));
    const keep = [0.5, 0.65, 0.82, 0.95, 1][energy - 1];
    const vs = velScale(energy);
    let last = -1;
    for (let i = 0; i < steps; i++) {
      const tick = i * rate, onBeat = tick % meter.beatTicks === 0;
      const g = ctx.barIndex * steps + i;
      let idx;
      if (pattern === 'up') idx = g % n;
      else if (pattern === 'down') idx = n - 1 - (g % n);
      else if (pattern === 'updown') { const cyc = Math.max(1, 2 * n - 2), k = g % cyc; idx = k < n ? k : cyc - k; }
      else { do { idx = Math.floor(r() * n); } while (n > 1 && idx === last); }
      last = idx;
      if (!onBeat && r() > keep) continue;
      events.push(ev('arp', notes[idx], tick, rate * A.gate, (onBeat ? 0.8 : 0.6) * vs));
    }
    return { events };
  }

  function lead(ctx) {
    const { genre, rule, energy, meter, chord, seed } = ctx, L = genre.lead, events = [];
    if (!rule.lead) return { events, mem: { lead: ctx.mem.lead } };
    const m = ctx.barIndex % 4;
    const r = rng(hash(seed, 'lead', ctx.section, m));
    const play = m % 2 === 0 || (energy >= 4 && r() < 0.5); // call & response: leave room to solo
    if (!play) return { events, mem: { lead: ctx.mem.lead } };
    let rhythm = scaleTemplate(pick(r, L.rhythms).map(([s, d]) => [s, d, 0]), meter);
    if (energy <= 2) rhythm = rhythm.slice(0, 1);
    const sub = meter.barTicks / meter.steps, vs = velScale(energy);
    const ord = [...chord.iv].sort((a, b) => rank(a) - rank(b));
    let prev = ctx.mem.lead ?? Math.round((L.range[0] + L.range[1]) / 2);
    for (const [s, d] of rhythm) {
      const iv = ord[Math.floor(r() * Math.min(3, ord.length))];
      const p = T.nearestPitch(mod(chord.root + iv, 12), L.range, prev + (r() < 0.5 ? 2 : -2));
      events.push(ev('lead', p, s * sub, d * sub * 0.95, 0.65 * vs));
      prev = p;
    }
    return { events, mem: { lead: prev } };
    function rank(iv) { const x = iv % 12; return x === 3 || x === 4 ? 0 : x === 10 || x === 11 || x === 2 ? 1 : x === 7 ? 2 : x === 0 ? 3 : 1.5; }
  }

  function metronome(meter) {
    const out = [];
    for (let c = 0; c < meter.clicks; c++) {
      const lvl = c === 0 ? 2 : (meter.compound && c === 3 ? 1 : 0);
      out.push(ev('click', [76, 79, 84][lvl], c * meter.clickTicks, 24, [0.45, 0.65, 0.95][lvl]));
    }
    return out;
  }

  // Swing + humanization, seeded. Applied after generation; keeps every event inside the bar.
  function groove(events, genre, meter, seed, bar) {
    const r = rng(hash(seed, 'groove', bar % 8));
    const swingSub = genre.swing.grid === '8n' ? 96 : 48;
    const off = meter.compound ? 0 : Math.round(genre.swing.amount * swingSub * 2 / 3);
    const h = genre.humanize, grpOff = {};
    return events.map(e => {
      if (e.inst === 'pump' || e.inst === 'click') return e;
      let t = e.tick;
      const ph = t % (2 * swingSub);
      if (off && ph >= swingSub && ph < swingSub + swingSub / 4) t += off;
      if (e.grp != null) t += (grpOff[e.grp] ??= Math.round((r() * 2 - 1) * h.ticks)); // a strum moves as one
      else if (e.inst !== 'pad') t += Math.round((r() * 2 - 1) * h.ticks);
      return { ...e, tick: clamp(t, 0, meter.barTicks - 1), vel: clamp(e.vel * (1 + (r() * 2 - 1) * h.vel), 0.05, 1) };
    });
  }

  return { GM, drums, bass, keys, guitar, arp, lead, banjo, strum, fingerpick, tremolo, metronome, groove, keysStyleFor, RATE_TICKS, DEFAULT_GUITAR };
})();

/* ---------------------------- engine (pure song state) ----------------------------
   UI writes to `pending`; nextBar() applies pending at the bar line and returns a plan
   (chord, flags, events). Nothing here touches audio, so it is fully testable. */
SOUND.engine = (() => {
  const { clone, clamp } = SOUND.util;
  const T = SOUND.theory, G = SOUND.generators;
  const HARMONY_KEYS = ['progMode', 'presetRoman', 'progText', 'key', 'mode', 'colorize', 'genre', 'seed'];
  const RESTART_PROG = ['progMode', 'presetRoman', 'progText', 'barsPerChord'];
  const PAD_RESTART = ['genre', 'section', 'key', 'mode', 'progMode', 'presetRoman', 'progText', 'barsPerChord', 'colorize', 'bpm', 'meter', 'keysStyle', 'seed'];

  const DEFAULTS = {
    genre: 'tycho', section: 'verse', energy: 3, key: 2, mode: 'major',
    progMode: 'preset', presetRoman: 'I vi IV V', progText: 'Cmaj7 Am7 Fmaj7 G', barsPerChord: 1, colorize: true,
    bpm: 100, meter: '4/4', metroOn: false, countIn: true,
    keysStyle: 'auto', arpPattern: 'up', arpRate: '8n', arpOctaves: 2, seed: 1234,
  };

  function buildProgression(s) {
    const text = s.progMode === 'preset' ? s.presetRoman : s.progText;
    let { chords, errors } = T.parseProgression(text, s.key, s.mode);
    if (!chords.length) chords = T.parseProgression('I', s.key, s.mode).chords;
    if (s.colorize) chords = T.colorize(chords, SOUND.genres[s.genre], s.key, s.seed);
    return { chords, errors };
  }

  function create(settings) { return { pending: clone({ ...DEFAULTS, ...(settings || {}) }), applied: null, pos: null, mem: null, prog: null }; }
  function queue(eng, patch) { Object.assign(eng.pending, patch); }
  function pendingChanges(eng) {
    if (!eng.applied) return [];
    return Object.keys(eng.pending).filter(k => JSON.stringify(eng.pending[k]) !== JSON.stringify(eng.applied[k]));
  }
  function start(eng) {
    eng.applied = null; eng.prog = null;
    eng.pos = { songBar: 0, sectionBar: 0, progBar: 0, countIn: eng.pending.countIn ? 1 : 0, lastWasCountIn: false };
    eng.mem = { keys: null, bass: null, lead: null, trem: null };
  }
  const chordAt = (chords, i) => chords[((i % chords.length) + chords.length) % chords.length];

  function nextBar(eng) {
    if (!eng.pos) start(eng);
    const prev = eng.applied, cur = clone(eng.pending), pos = eng.pos;
    const changed = prev ? Object.keys(cur).filter(k => JSON.stringify(cur[k]) !== JSON.stringify(prev[k])) : Object.keys(cur);
    if (!eng.prog || changed.some(k => HARMONY_KEYS.includes(k))) eng.prog = buildProgression(cur).chords;
    if (prev && changed.some(k => RESTART_PROG.includes(k))) pos.progBar = 0;
    if (prev && changed.includes('section')) pos.sectionBar = 0;
    eng.applied = cur;
    const genre = SOUND.genres[cur.genre], meter = T.METERS[cur.meter], chords = eng.prog, bpc = cur.barsPerChord;
    const plan = { songBar: pos.songBar, settings: cur, changed, meter, bpm: cur.bpm, genre, events: [] };

    if (pos.countIn > 0) {
      Object.assign(plan, { countIn: true, chord: null, nextChord: chordAt(chords, Math.floor(pos.progBar / bpc)), events: G.metronome(meter), restart: true });
      pos.countIn--; pos.songBar++; pos.lastWasCountIn = true;
      return plan;
    }
    const ci = Math.floor(pos.progBar / bpc), cb = pos.progBar % bpc;
    const chord = chordAt(chords, ci), next = chordAt(chords, ci + 1);
    const rule = genre.sections[cur.section];
    const energy = clamp(cur.energy + (rule.energy || 0), 1, 5);
    const phrase = genre.phraseBars;
    const restart = !prev || pos.lastWasCountIn || changed.some(k => PAD_RESTART.includes(k));
    const ctx = {
      genre, section: cur.section, rule, energy, chord, nextChord: next, prevChord: pos.progBar > 0 ? chordAt(chords, ci - 1) : null,
      barIndex: pos.sectionBar, songBar: pos.songBar, chordBar: cb, chordBars: bpc,
      changeNext: cb === bpc - 1 && next.symbol !== chord.symbol, meter, seed: cur.seed, settings: cur, mem: eng.mem,
      isFill: pos.sectionBar % phrase === phrase - 1, afterFill: pos.sectionBar > 0 && pos.sectionBar % phrase === 0, padStart: cb === 0 || restart,
    };
    let events = [];
    for (const part of ['drums', 'bass', 'keys', 'guitar', 'arp', 'lead', 'banjo']) {
      const out = G[part](ctx);
      events.push(...out.events);
      if (out.mem) Object.assign(eng.mem, out.mem);
    }
    events = G.groove(events, genre, meter, cur.seed, pos.sectionBar);
    if (cur.metroOn) events.push(...G.metronome(meter));
    events.sort((a, b) => a.tick - b.tick);
    Object.assign(plan, { chord, nextChord: next, chordBar: cb, energy, rule, isFill: ctx.isFill, sectionBar: pos.sectionBar, phrase, restart, keysStyle: G.keysStyleFor(ctx), events });
    pos.songBar++; pos.sectionBar++; pos.progBar++; pos.lastWasCountIn = false;
    return plan;
  }
  return { DEFAULTS, create, queue, start, nextBar, buildProgression, pendingChanges };
})();

/* ---------------------------- loader: renders banks off the main thread ----------------------------
   A Web Worker (from a blob URL) runs the same util+dsp code; if workers are unavailable it renders
   one note per task on the main thread so the audio scheduler is never blocked for long. */
SOUND.loader = (() => {
  const data = {}, audio = {}, pending = {};
  let worker = null, seq = 0;
  function makeWorker() {
    try {
      const src = `const window = {}; const SOUND = {}; (${defUtil.toString()})(SOUND); (${defDSP.toString()})(SOUND);
onmessage = e => { const { id, kind, name } = e.data; try { const r = kind === 'kit' ? SOUND.render.kit(name) : SOUND.render.bank(name);
  const t = []; for (const k in r.data) [].concat(r.data[k]).forEach(a => t.push(a.buffer)); postMessage({ id, r }, t); } catch (err) { postMessage({ id, error: String(err) }); } };`;
      const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      w.onmessage = e => { const p = pending[e.data.id]; if (!p) return; delete pending[e.data.id]; e.data.error ? p.reject(new Error(e.data.error)) : p.resolve(e.data.r); };
      w.onerror = ev => { ev.preventDefault && ev.preventDefault(); worker = false; for (const id in pending) { pending[id].reject(new Error('worker failed')); delete pending[id]; } };
      return w;
    } catch (e) { return false; }
  }
  const viaWorker = (kind, name) => new Promise((resolve, reject) => { const id = ++seq; pending[id] = { resolve, reject }; worker.postMessage({ id, kind, name }); });
  async function chunked(kind, name) {
    const R = SOUND.render;
    if (kind === 'kit') return R.kit(name);
    const rec = R.RECIPES[name], out = { notes: [], data: {}, fs: R.FS };
    for (let m = rec.range[0]; m <= rec.range[1]; m += rec.step) { out.data[m] = rec.render(m, R.FS); out.notes.push(m); await new Promise(r => setTimeout(r, 0)); }
    return out;
  }
  function get(kind, name) {
    const key = kind + ':' + name;
    return data[key] || (data[key] = (async () => {
      if (worker === null) worker = makeWorker();
      if (worker) { try { return await viaWorker(kind, name); } catch (e) { /* fall through */ } }
      return chunked(kind, name);
    })());
  }
  // AudioBuffers (needs the audio context), shared by every instrument using the same recipe
  function buffers(kind, name) {
    const key = kind + ':' + name;
    return audio[key] || (audio[key] = fromSamples(kind, name).catch(() => null).then(s => s || get(kind, RENDER_FALLBACK[name] || name).then(r => {
      const ctx = Tone.getContext(), mk = a => { const b = ctx.createBuffer(1, a.length, r.fs); b.getChannelData(0).set(a); return b; };
      const bufs = {}; for (const k in r.data) bufs[k] = [].concat(r.data[k]).map(mk);
      return { notes: r.notes, bufs };
    })));
  }
  // Embedded recorded samples (JSON block at the end of the page): { name: { vels, notes: { midi: [b64 mp3 per velocity layer] } }, kit: { gm: [{ v, b }] } }
  let lib;
  const SAMPLE_FOR = { guitar: 'guitar', upright: 'bass', vibes: 'vibes', piano: 'piano' };
  const RENDER_FALLBACK = { eclean: 'guitar', etrem: 'guitar', fbass: 'upright', glock: 'vibes', rkit: 'folk' }; // physical models if samples can't decode
  function samples() { if (lib === undefined) { try { lib = JSON.parse(document.getElementById('sound-samples').textContent); } catch (e) { lib = null; } } return lib; }
  async function decode(b64) {
    const bin = atob(b64), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const ctx = Tone.getContext(), buf = await ctx.decodeAudioData(u.buffer);
    // trim the MP3 encoder delay so every hit starts exactly on time
    const d = buf.getChannelData(0); let pk = 0; for (let i = 0; i < d.length; i++) pk = Math.max(pk, Math.abs(d[i]));
    let on = 0; while (on < d.length && Math.abs(d[on]) < pk * 0.002) on++;
    on = Math.max(0, on - 24);
    const out = ctx.createBuffer(1, d.length - on, buf.sampleRate); out.getChannelData(0).set(d.subarray(on));
    return out;
  }
  async function fromSamples(kind, name) {
    const L = samples(); if (!L) return null;
    if (kind === 'kit') {
      const K = L[name === 'folk' ? 'kit' : name]; if (!K) return null; const bufs = {};
      for (const [gm, layers] of Object.entries(K)) bufs[gm] = await Promise.all(layers.map(async l => ({ v: l.v, buf: await decode(l.b) })));
      return { notes: [], bufs, sampled: true };
    }
    const S = L[SAMPLE_FOR[name] || name]; if (!S) return null;
    const bufs = {}, notes = Object.keys(S.notes).map(Number).sort((a, b) => a - b);
    await Promise.all(notes.map(async n => { bufs[n] = await Promise.all(S.notes[n].map(decode)); }));
    return { notes, bufs, vels: S.vels, sampled: true };
  }
  function prefetch(gid) { for (const g of gid ? [SOUND.genres[gid]] : Object.values(SOUND.genres)) for (const p of Object.values(g.patches)) { if (p.preload === false) continue; if (p.type === 'rendered') buffers('bank', p.recipe); if (p.type === 'kit') buffers('kit', p.kit); } }
  return { get, buffers, prefetch, usingWorker: () => !!worker };
})();

/* ---------------------------- instruments ----------------------------
   Interface (every instrument): output (Tone node), trigger(event, time, durSeconds), setPatch(patch, time), releaseAll(time), dispose().
   TODO(samples): add SampledInstrument (Tone.Sampler) implementing the same interface; register it by id.
   TODO(midi): a MIDI drum pad / keyboard just produces the same event objects and calls trigger(). */
SOUND.instruments = (() => {
  const midiHz = m => 440 * Math.pow(2, (m - 69) / 12);
  const dbGain = db => Math.pow(10, db / 20);
  class Instrument {
    constructor() { this.output = new Tone.Gain(1); this._last = {}; this.baseGain = 1; }
    safe(t, key = '_') { const l = this._last[key] ?? -1; if (t <= l) t = l + 0.002; this._last[key] = t; return t; }
    trigger() {} setPatch() {} releaseAll() {}
    dispose() { this.output.dispose(); }
  }
  // Polyphonic: one PolySynth per layer, all triggered together.
  class PolyLayers extends Instrument {
    constructor(p) {
      super(); this.baseGain = this.output.gain.value = dbGain(p.volume || 0);
      this.layers = p.layers.map(l => {
        const s = new Tone.PolySynth(Tone[l.voice], l.options);
        s.maxPolyphony = p.poly || 12; s.volume.value = l.volume || 0; s.connect(this.output);
        return { s, k: Math.pow(2, (l.detune || 0) / 1200) };
      });
    }
    trigger(e, t, dur) { const f = midiHz(e.pitch), d = Math.max(0.03, dur); for (const L of this.layers) L.s.triggerAttackRelease(f * L.k, d, t, e.vel); }
    releaseAll(t) { this.layers.forEach(L => L.s.releaseAll(t)); }
    dispose() { this.layers.forEach(L => L.s.dispose()); super.dispose(); }
  }
  // Monophonic layered voice (bass).
  class MonoLayers extends Instrument {
    constructor(p) {
      super(); this.baseGain = this.output.gain.value = dbGain(p.volume || 0);
      this.layers = p.layers.map(l => { const s = new Tone[l.voice](l.options).connect(this.output); s.volume.value = l.volume || 0; return { s, k: Math.pow(2, (l.detune || 0) / 1200) }; });
    }
    trigger(e, t, dur) { t = this.safe(t); const f = midiHz(e.pitch), d = Math.max(0.03, dur); for (const L of this.layers) L.s.triggerAttackRelease(f * L.k, d, t, e.vel); }
    releaseAll(t) { this.layers.forEach(L => L.s.triggerRelease(t)); }
    dispose() { this.layers.forEach(L => L.s.dispose()); super.dispose(); }
  }
  class DrumKit extends Instrument {
    constructor(p) {
      super(); this.p = p; this.baseGain = this.output.gain.value = Math.pow(10, (p.gain || 0) / 20);
      const bus = this.bus = new Tone.Compressor({ threshold: p.bus.threshold, ratio: p.bus.ratio, attack: 0.004, release: 0.12 }).connect(this.output);
      const N = o => new Tone.NoiseSynth(o);
      // kick: sine with a fast pitch sweep + a tiny noise click for beater attack
      this.kVol = new Tone.Volume(p.kick.vol).connect(bus);
      this.kOsc = new Tone.Oscillator(p.kick.f1, 'sine').start();
      this.kEnv = new Tone.AmplitudeEnvelope({ attack: 0.001, decay: p.kick.decay, sustain: 0, release: 0.05 });
      this.kOsc.chain(this.kEnv, this.kVol);
      this.kClickF = new Tone.Filter(3000, 'highpass').connect(this.kVol);
      this.kClick = N({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.008, sustain: 0, release: 0.005 } }).connect(this.kClickF);
      this.kClick.volume.value = p.kick.click;
      // snare: filtered noise + pitch-dropping tonal body
      this.snF1 = new Tone.Filter(p.snare.hp, 'highpass'); this.snF2 = new Tone.Filter(p.snare.lp, 'lowpass');
      this.snare = N({ noise: { type: p.snare.noise }, envelope: { attack: p.snare.attack, decay: p.snare.decay, sustain: 0, release: 0.05 } }).chain(this.snF1, this.snF2, bus);
      this.snare.volume.value = p.snare.vol;
      this.sbVol = new Tone.Volume(p.snare.bodyVol).connect(bus);
      this.sbOsc = new Tone.Oscillator(p.snare.bodyF1, 'triangle').start();
      this.sbEnv = new Tone.AmplitudeEnvelope({ attack: 0.001, decay: p.snare.bodyDecay, sustain: 0, release: 0.03 });
      this.sbOsc.chain(this.sbEnv, this.sbVol);
      // hats: the 808 recipe - six always-running square waves at inharmonic ratios, band-limited,
      // gated by an envelope per hit (cheap: no oscillators created per hit). Open hat chokes on the next closed hat.
      this.hatSrc = new Tone.Gain(0.18);
      this.hatOsc = [205.3, 304.4, 369.6, 522.7, 540, 800].map(f => new Tone.Oscillator(f * p.hat.tune, 'square').connect(this.hatSrc).start());
      this.hatNoise = new Tone.Noise('white').start(); this.hatNoiseG = new Tone.Gain(p.hat.noise).connect(this.hatSrc); this.hatNoise.connect(this.hatNoiseG);
      this.hatHP = new Tone.Filter(p.hat.hp, 'highpass'); this.hatBP = new Tone.Filter({ frequency: p.hat.bp, type: 'bandpass', Q: 0.8 });
      this.hatSrc.chain(this.hatHP, this.hatBP);
      this.hatEnv = new Tone.AmplitudeEnvelope({ attack: 0.001, decay: p.hat.decay, sustain: 0, release: 0.01 });
      this.ohatEnv = new Tone.AmplitudeEnvelope({ attack: 0.001, decay: p.ohat.decay, sustain: 0, release: 0.05 });
      this.hatVol = new Tone.Volume(p.hat.vol).connect(bus); this.ohatVol = new Tone.Volume(p.ohat.vol).connect(bus);
      this.hatBP.connect(this.hatEnv); this.hatBP.connect(this.ohatEnv); this.hatEnv.connect(this.hatVol); this.ohatEnv.connect(this.ohatVol);
      this.lastO = -10;
      // clap: three short bursts + diffuse tail through a bandpass
      this.clapF = new Tone.Filter({ frequency: p.clap.freq, type: 'bandpass', Q: p.clap.Q }).connect(bus);
      this.clap = N({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.012, sustain: 0, release: 0.01 } }).connect(this.clapF);
      this.clapTail = N({ noise: { type: 'white' }, envelope: { attack: 0.004, decay: p.clap.decay, sustain: 0, release: 0.05 } }).connect(this.clapF);
      this.clap.volume.value = p.clap.vol; this.clapTail.volume.value = p.clap.vol - 2;
      // shaker: soft-attack bandpassed noise
      this.shF = new Tone.Filter({ frequency: p.shaker.freq, type: 'bandpass', Q: 0.9 }).connect(bus);
      this.shaker = N({ noise: { type: 'white' }, envelope: { attack: p.shaker.attack, decay: p.shaker.decay, sustain: 0, release: 0.02 } }).connect(this.shF);
      this.shaker.volume.value = p.shaker.vol;
      this.tom = new Tone.MembraneSynth({ octaves: p.tom.octaves, pitchDecay: 0.05, envelope: { attack: 0.001, decay: p.tom.decay, sustain: 0, release: 0.1 } }).connect(bus);
      this.tom.volume.value = p.tom.vol;
      this.rimF = new Tone.Filter({ frequency: 1800, type: 'bandpass', Q: 4 }).connect(bus);
      this.rim = new Tone.Synth({ oscillator: { type: 'triangle' }, envelope: { attack: 0.001, decay: 0.04, sustain: 0, release: 0.02 } }).connect(this.rimF);
      this.rim.volume.value = p.rim.vol;
    }
    trigger(e, t) {
      const v = e.vel, p = this.p, GM = SOUND.generators.GM;
      switch (e.pitch) {
        case GM.kick: {
          t = this.safe(t, 'k'); const f = this.kOsc.frequency;
          f.cancelScheduledValues(t); f.setValueAtTime(p.kick.f0, t); f.exponentialRampToValueAtTime(p.kick.f1, t + p.kick.pitchDecay);
          this.kEnv.triggerAttackRelease(0.05, t, v); this.kClick.triggerAttackRelease(0.005, t, v); break;
        }
        case GM.snare: {
          t = this.safe(t, 's'); const f = this.sbOsc.frequency;
          f.cancelScheduledValues(t); f.setValueAtTime(p.snare.bodyF0, t); f.exponentialRampToValueAtTime(p.snare.bodyF1, t + p.snare.bodyDecay);
          this.snare.triggerAttackRelease(0.05, t, v); this.sbEnv.triggerAttackRelease(0.02, t, v); break;
        }
        case GM.chat: { t = this.safe(t, 'h'); this.hatEnv.triggerAttackRelease(0.005, t, v); if (t - this.lastO < 1) this.ohatEnv.triggerRelease(t); break; }
        case GM.ohat: { t = this.safe(t, 'o'); this.ohatEnv.triggerAttackRelease(0.01, t, v); this.lastO = t; break; }
        case GM.clap: {
          for (let i = 0; i < 3; i++) this.clap.triggerAttackRelease(0.005, this.safe(t + i * 0.009, 'c'), v * (0.75 + 0.1 * i));
          this.clapTail.triggerAttackRelease(0.02, this.safe(t + 0.02, 'ct'), v); break;
        }
        case GM.shaker: this.shaker.triggerAttackRelease(0.02, this.safe(t, 'sh'), v); break;
        case GM.rim: this.rim.triggerAttackRelease(1750, 0.02, this.safe(t, 'r'), v); break;
        case GM.tomL: case GM.tomM: case GM.tomH: {
          const n = { [GM.tomL]: 'G2', [GM.tomM]: 'B2', [GM.tomH]: 'E3' }[e.pitch];
          this.tom.triggerAttackRelease(n, 0.2, this.safe(t, 't'), v); break;
        }
      }
    }
    releaseAll(t) { this.ohatEnv.triggerRelease(t); }
    dispose() { for (const v of Object.values(this)) { for (const n of [].concat(v)) if (n && n !== this.output && typeof n.dispose === 'function' && n.context) n.dispose(); } super.dispose(); }
  }
  // Plays rendered (or, later, recorded) one-shots like a sampler. Pitch comes from the nearest rendered note
  // via playbackRate. choke: 'str' = one note per guitar string, 'mono' = one note at a time.
  class Rendered extends Instrument {
    constructor(p) {
      super(); this.p = p; this.baseGain = this.output.gain.value = dbGain(p.volume || 0);
      this.live = new Set(); this.byKey = new Map(); this.bank = null;
      if (p.preload !== false) this.ready = this.prepare();
    }
    prepare() { return this._prep || (this._prep = SOUND.loader.buffers(this.p.type === 'kit' ? 'kit' : 'bank', this.p.recipe || this.p.kit).then(b => { this.bank = b; })); }
    voiceFor(e) {
      const notes = this.bank.notes; let base = notes[0];
      for (const n of notes) if (Math.abs(n - e.pitch) < Math.abs(base - e.pitch)) base = n;
      const layers = this.bank.bufs[base], vels = this.bank.vels;
      let li = 0; if (vels) { const v = e.vel * 127; vels.forEach((lv, i) => { if (Math.abs(lv - v) < Math.abs(vels[li] - v)) li = i; }); }
      const ref = vels ? vels[li] / 127 : 1; // the layer already carries its own dynamics; scale the rest
      return { buf: layers[Math.min(li, layers.length - 1)], rate: Math.pow(2, (e.pitch - base) / 12), gain: Math.min(1.8, Math.pow(e.vel / ref, vels ? 1.2 : 1.5)) };
    }
    chokeKey(e) { return this.p.choke === 'mono' ? 'm' : (this.p.choke === 'str' && e.str != null ? 's' + e.str : null); }
    trigger(e, t, dur) {
      if (!this.bank) { this.prepare(); return; }
      const key = this.chokeKey(e);
      if (key) this.choke(key, t);
      if (e.damp) return;
      const v = this.voiceFor(e);
      if (v) this.play(v.buf, v.rate, v.gain, t, dur, key);
    }
    play(buf, rate, gain, t, dur, key) {
      const ctx = Tone.getContext(), src = ctx.createBufferSource(), g = ctx.createGain();
      src.buffer = buf; src.playbackRate.value = rate;
      g.gain.setValueAtTime(gain, t);
      src.connect(g); Tone.connect(g, this.output);
      src.start(t);
      const len = buf.duration / rate, rel = this.p.release ?? 0.08;
      if (dur < len) { g.gain.setTargetAtTime(0, t + dur, rel / 3); src.stop(t + dur + rel * 2); }
      const v = { src, g };
      this.live.add(v); if (key) this.byKey.set(key, v);
      src.onended = () => { this.live.delete(v); if (key && this.byKey.get(key) === v) this.byKey.delete(key); try { g.disconnect(); } catch (err) {} };
    }
    stopVoice(v, t, tau) { v.g.gain.cancelScheduledValues(t); v.g.gain.setTargetAtTime(0, t, tau); try { v.src.stop(t + tau * 6); } catch (err) {} }
    choke(key, t) { const v = this.byKey.get(key); if (!v) return; this.byKey.delete(key); this.stopVoice(v, t, 0.01); }
    releaseAll(t) { for (const v of this.live) this.stopVoice(v, t, 0.03); this.byKey.clear(); }
  }
  // Rendered drum kit: GM note -> round-robin one-shots; soft snare hits use the brush swish; closed hat chokes open hat.
  class Kit extends Rendered {
    constructor(p) { super(p); this.rr = 0; }
    voiceFor(e) {
      const B = this.bank.bufs, vol = dbGain((this.p.vols && this.p.vols[e.pitch]) || 0);
      if (this.bank.sampled) { // recorded brush kit: soft snare hits become a brush swirl; pick the nearest velocity layer
        const gm = e.pitch === 38 && e.vel < 0.33 && this.p.ghost && B[this.p.ghost] ? this.p.ghost : e.pitch, arr = B[gm]; if (!arr) return null;
        const v = e.vel * 127; let L = arr[0]; for (const l of arr) if (Math.abs(l.v - v) < Math.abs(L.v - v)) L = l;
        return { buf: L.buf, rate: 1, gain: vol * Math.min(1.8, Math.pow(v / L.v, 1.1)) };
      }
      let arr = B[e.pitch];
      if (e.pitch === 38 && e.vel < 0.33 && B.swish) arr = B.swish;
      if (!arr) return null;
      return { buf: arr[this.rr++ % arr.length], rate: 1, gain: vol * Math.pow(e.vel, 1.4) };
    }
    chokeKey(e) { return e.pitch === 46 ? 'oh' : null; }
    trigger(e, t, dur) {
      if (!this.bank) { this.prepare(); return; }
      if (e.pitch === 42) this.choke('oh', t);
      const v = this.voiceFor(e); if (!v) return;
      this.play(v.buf, v.rate, v.gain, t, Infinity, this.chokeKey(e));
    }
  }
  class Click extends Instrument {
    constructor() { super(); this.synth = new Tone.Synth({ oscillator: { type: 'triangle' }, envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.02 } }).connect(this.output); }
    trigger(e, t) { this.synth.triggerAttackRelease(midiHz(e.pitch + 12), 0.03, this.safe(t), e.vel); }
  }
  class Pump extends Instrument { // control "instrument": ducks keys/arp/lead like a sidechain
    trigger(e, t, dur) { SOUND.mixer.pump(t, dur, e.vel); }
  }
  const TYPES = { poly: PolyLayers, mono: MonoLayers, rendered: Rendered, kit: Kit };
  // TODO(samples): recorded multisamples plug in as another bank source for Rendered/Kit (same interface).
  const make = p => p.type ? new TYPES[p.type](p) : new DrumKit(p);

  // One instrument set per genre is built up front, so a genre switch is just a routing change
  // (no node construction mid-song) and the old genre's tails ring out naturally.
  const ROUTE = { drums: 'drums', bass: 'bass', banjo: 'banjo', guitar: 'guitar', tremolo: 'guitar', piano: 'keys', pad: 'keys', arp: 'arp', lead: 'lead', click: 'click' };
  const sets = {}, shared = {}, retire = {};
  // Only the playing genre's set exists. Another genre's set is built when it is picked in the UI
  // (outside the audio callback); the old one is disposed once its tails have rung out.
  async function ensure(gid) { // resolves when the genre's preloaded sounds are rendered and ready
    if (retire[gid]) { clearTimeout(retire[gid]); delete retire[gid]; Object.values(sets[gid]).forEach(i => i.output.gain.rampTo(i.baseGain, 0.05)); }
    if (!sets[gid]) {
      const g = SOUND.genres[gid], set = sets[gid] = {};
      for (const [id, p] of Object.entries(g.patches)) { set[id] = make(p); set[id].output.connect(SOUND.mixer.input(ROUTE[id])); }
    }
    await Promise.all(Object.values(sets[gid]).map(i => i.ready).filter(Boolean));
    return sets[gid];
  }
  function retireOthers(gid, t) { // crossfade out the previous genre's tails, then free its nodes
    for (const other of Object.keys(sets)) {
      if (other === gid || retire[other]) continue;
      Object.values(sets[other]).forEach(i => { i.output.gain.cancelScheduledValues(t); i.output.gain.rampTo(0, 1.5, t); });
      retire[other] = setTimeout(() => { const s = sets[other]; delete sets[other]; delete retire[other]; Object.values(s).forEach(i => i.dispose()); }, 2500);
    }
  }
  function build(gid) {
    shared.click = new Click(); shared.click.output.connect(SOUND.mixer.input('click'));
    shared.pump = new Pump();
    return ensure(gid);
  }
  const get = (id, gid) => shared[id] || (sets[gid] && sets[gid][id]);
  const all = () => [...Object.values(shared), ...Object.values(sets).flatMap(s => Object.values(s))];
  const releaseAll = t => all().forEach(i => i.releaseAll(t));
  const releasePads = t => Object.values(sets).forEach(s => s.pad && s.pad.releaseAll(t));
  return { build, ensure, retireOthers, get, releaseAll, releasePads, ROUTE, Instrument, TYPES };
})();

/* ---------------------------- mixer ---------------------------- */
SOUND.mixer = (() => {
  const CH = ['drums', 'bass', 'keys', 'guitar', 'arp', 'lead', 'banjo', 'click'];
  const MELODIC = ['keys', 'arp', 'lead']; // channels with vibrato/chorus/sidechain inserts (guitar and banjo stay dry: cheaper)
  const ch = {}, state = {};
  let master, eq, tape, hissG, reverb, delay, lfo, built = false;
  CH.forEach(n => state[n] = { vol: n === 'click' ? -4 : 0, mute: false, solo: false });

  function build() {
    master = new Tone.Volume(0);
    const comp = new Tone.Compressor({ threshold: -16, ratio: 3, attack: 0.01, release: 0.25 });
    const lim = new Tone.Limiter(-1);
    eq = new Tone.EQ3(0, 0, 0);
    tape = new Tone.Distortion({ distortion: 0.18, oversample: 'none', wet: 0 });
    hissG = new Tone.Gain(0).connect(master);
    new Tone.Noise('pink').start().chain(new Tone.Filter(5000, 'lowpass'), hissG);
    master.chain(tape, eq, comp, lim, (Tone.getDestination ? Tone.getDestination() : Tone.Destination));
    reverb = new Tone.Reverb({ decay: 4.5, preDelay: 0.03, wet: 1 });
    const revHP = new Tone.Filter(220, 'highpass');
    const revIn = new Tone.Gain(1).chain(revHP, reverb, master);
    delay = new Tone.FeedbackDelay({ delayTime: 0.45, feedback: 0.4, wet: 1 });
    const dHP = new Tone.Filter(300, 'highpass'), dLP = new Tone.Filter(4500, 'lowpass');
    const delIn = new Tone.Gain(1).chain(dHP, dLP, delay, master);
    for (const n of CH) {
      const c = ch[n] = { input: new Tone.Gain(1), vol: new Tone.Volume(state[n].vol), mute: new Tone.Gain(1) };
      if (n === 'click') { c.input.chain(c.vol, c.mute, master); continue; }
      c.filter = new Tone.Filter({ frequency: 18000, type: 'lowpass', rolloff: -12 });
      c.lowcut = new Tone.Filter({ frequency: 20, type: 'highpass', rolloff: -12 });
      const chain = [c.lowcut, c.filter];
      if (n === 'keys') { c.motion = new Tone.Filter({ frequency: 3000, type: 'lowpass', rolloff: -12, Q: 0.5 }); chain.unshift(c.motion); }
      if (MELODIC.includes(n)) {
        c.vib = new Tone.Vibrato({ frequency: 0.7, depth: 0, wet: 1 });
        c.chorus = new Tone.Chorus({ frequency: 1.2, delayTime: 3.5, depth: 0.6, wet: 0 }).start();
        c.pump = new Tone.Gain(1);
        chain.push(c.vib, c.chorus, c.pump);
      }
      c.pan = new Tone.Panner(0);
      c.input.chain(...chain, c.vol, c.pan, c.mute, master);
      c.sendRev = new Tone.Gain(0); c.sendDel = new Tone.Gain(0);
      c.mute.connect(c.sendRev); c.mute.connect(c.sendDel);
      c.sendRev.connect(revIn); c.sendDel.connect(delIn);
    }
    lfo = new Tone.LFO({ frequency: 0.045, min: 700, max: 5200, amplitude: 0 }).start(); // slow pad filter motion
    lfo.connect(ch.keys.motion.frequency);
    built = true; applyMutes();
    return reverb.ready || Promise.resolve();
  }
  const input = n => ch[n].input;
  function applyMutes() {
    if (!built) return;
    const anySolo = CH.some(n => n !== 'click' && state[n].solo);
    for (const n of CH) {
      const s = state[n];
      const on = !s.mute && (n === 'click' || !anySolo || s.solo);
      ch[n].mute.gain.rampTo(on ? 1 : 0, 0.03);
    }
  }
  function setVolume(n, db) { state[n].vol = db; if (built) ch[n].vol.volume.rampTo(db <= -40 ? -Infinity : db, 0.05); }
  function setMute(n, v) { state[n].mute = v; applyMutes(); }
  function setSolo(n, v) { state[n].solo = v; applyMutes(); }
  function setMaster(db) { if (built) master.volume.rampTo(db <= -40 ? -Infinity : db, 0.05); }
  function applyGenre(g, t) {
    const fx = g.fx;
    for (const n of CH) {
      if (n === 'click') continue;
      ch[n].sendRev.gain.rampTo(fx.reverb[n] || 0, 0.5, t);
      ch[n].sendDel.gain.rampTo(fx.delay[n] || 0, 0.5, t);
      if (ch[n].chorus) { ch[n].chorus.wet.rampTo(fx.chorus[n] || 0, 0.5, t); }
      ch[n].pan.pan.rampTo((fx.pan && fx.pan[n]) || 0, 0.5, t);
      ch[n].lowcut.frequency.rampTo((fx.lowcut && fx.lowcut[n]) || 20, 0.5, t);
      if (ch[n].vib) { ch[n].vib.depth.rampTo(fx.vibrato.depth, 0.5, t); ch[n].vib.frequency.rampTo(fx.vibrato.freq, 0.5, t); }
      if (!fx.pump && ch[n].pump) { ch[n].pump.gain.cancelScheduledValues(t); ch[n].pump.gain.setValueAtTime(1, t); }
    }
    delay.feedback.rampTo(fx.delayFeedback, 0.5, t);
    const [lo, mid, hi] = fx.eq || [0, 0, 0];
    eq.low.rampTo(lo, 1, t); eq.mid.rampTo(mid, 1, t); eq.high.rampTo(hi, 1, t);
    tape.wet.rampTo(fx.tape || 0, 1, t);
    hissG.gain.rampTo(fx.hiss ? Math.pow(10, fx.hiss / 20) : 0, 1, t);
    lfo.frequency.rampTo(fx.padLfo.rate, 0.5, t);
    lfo.amplitude.rampTo(fx.padLfo.spread, 2, t);
  }
  const curve = ([lo, hi], e) => lo * Math.pow(hi / lo, (e - 1) / 4);
  function setBrightness(g, energy, t) {
    const b = g.fx.bright;
    for (const n of ['drums', 'bass', 'keys', 'guitar', 'arp', 'lead', 'banjo']) ch[n].filter.frequency.rampTo(curve(b[n] || [12000, 18000], energy), 0.4, t);
  }
  function setTempo(bpm, t) { delay.delayTime.rampTo(0.75 * 60 / bpm, 0.08, t); } // dotted eighth
  function pump(t, dur, depth) {
    for (const n of MELODIC) {
      const p = ch[n].pump.gain;
      p.cancelAndHoldAtTime(t);
      p.linearRampToValueAtTime(1 - Math.min(0.8, depth), t + 0.015);
      p.linearRampToValueAtTime(1, t + dur * 0.75);
    }
  }
  function resetPump() { if (!built) return; const t = Tone.now(); hissG.gain.rampTo(0, 0.3); for (const n of MELODIC) { ch[n].pump.gain.cancelScheduledValues(t); ch[n].pump.gain.rampTo(1, 0.05); } }
  return { CH, state, build, input, setVolume, setMute, setSolo, setMaster, applyGenre, setBrightness, setTempo, pump, resetPump };
})();

/* ---------------------------- transport ----------------------------
   One master clock: Tone.Transport. Each bar is generated LEAD ticks before its downbeat and
   every event is scheduled on the transport at an absolute tick. Changes therefore always land on a bar line. */
SOUND.transport = (() => {
  const PPQ = 192, LEAD = 192;
  let Tr, Draw, eng, hooks, playing = false, lastBpm = null, lastGenre = null;
  const secPerTick = bpm => 60 / (bpm * PPQ);
  // pure: where the next bar starts and when to generate it
  const nextTicks = (barTick, barTicks) => ({ next: barTick + barTicks, gen: barTick + barTicks - LEAD });

  function init(engine, h) {
    Tr = Tone.getTransport ? Tone.getTransport() : Tone.Transport;
    Draw = Tone.getDraw ? Tone.getDraw() : Tone.Draw;
    Tr.PPQ = PPQ; eng = engine; hooks = h;
  }
  function play() {
    if (playing) return;
    SOUND.engine.start(eng);
    Tr.stop(); Tr.cancel(0); Tr.position = 0;
    lastBpm = null; lastGenre = null; playing = true;
    scheduleBar(0, null);
    Tr.start('+0.08');
  }
  function stop() {
    if (!playing) return;
    playing = false;
    Tr.stop(); Tr.cancel(0);
    const t = Tone.now();
    SOUND.instruments.releaseAll(t); SOUND.mixer.resetPump();
    hooks.onStop();
  }
  function scheduleBar(barTick, barTime) {
    const plan = SOUND.engine.nextBar(eng);
    if (plan.bpm !== lastBpm) {
      if (barTime == null) Tr.bpm.value = plan.bpm; else Tr.bpm.setValueAtTime(plan.bpm, barTime);
      lastBpm = plan.bpm;
    }
    const spt = secPerTick(plan.bpm);
    Tr.scheduleOnce(t => barStart(plan, t, spt), barTick + 'i');
    const gid = plan.genre.id;
    for (const e of plan.events) Tr.scheduleOnce(t => fire(e, t, spt, gid), (barTick + e.tick) + 'i');
    const { next, gen } = nextTicks(barTick, plan.meter.barTicks);
    Tr.scheduleOnce(t => { if (playing) scheduleBar(next, t + LEAD * spt); }, gen + 'i');
  }
  function fire(e, t, spt, gid) {
    const inst = SOUND.instruments.get(e.inst, gid);
    if (inst) inst.trigger(e, t, e.dur * spt);
  }
  function barStart(plan, t, spt) {
    const M = SOUND.mixer, I = SOUND.instruments;
    if (plan.genre.id !== lastGenre) { M.applyGenre(plan.genre, t); if (lastGenre) I.retireOthers(plan.genre.id, t); lastGenre = plan.genre.id; }
    if (plan.restart && !plan.countIn) I.releasePads(t);
    if (plan.changed.includes('bpm') || plan.songBar === 0) M.setTempo(plan.bpm, t);
    if (!plan.countIn) M.setBrightness(plan.genre, plan.energy, t);
    Draw.schedule(() => hooks.onBar(plan), t);
    for (let c = 0; c < plan.meter.clicks; c++) Draw.schedule(() => hooks.onBeat(c, plan), t + c * plan.meter.clickTicks * spt);
  }
  return { PPQ, LEAD, init, play, stop, nextTicks, isPlaying: () => playing };
})();

