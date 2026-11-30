# The jam band (vendored)

`engine.js` and `samples.json` come from J's jam band, `leftbrain847/sound` (`sound.html` at commit `2a77fe1`): the util, theory, dsp, genres, generators, engine, loader, instruments, mixer and transport modules, without its UI, tests or boot. `scripts/build.mjs` inlines them into the one-file game.

Samples embedded in `samples.json`:
- Steel-string guitar: MusyngKite soundfont (CC BY-SA 3.0), via gleitz/midi-js-soundfonts.
- Banjo: FatBoy soundfont (CC BY-SA 3.0), via gleitz/midi-js-soundfonts.
- Piano, acoustic and fingered bass, clean electric guitar, vibraphone, glockenspiel, brush/room/standard drum kits: FluidR3 GM soundfont by Frank Wen (MIT).

Tone.js 15.1.22 (MIT) is self-hosted as `vendor/tone.js` with its license in `vendor/tone.LICENSE.md`.
