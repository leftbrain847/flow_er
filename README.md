# flow(er)

A zen wanderer for phones. You are a small beetle wandering an open world of giant flowers, tall-grass fields and ponds, all drawn in the style of a hand-painted plate: cobalt stroke bundles on a coral glaze. One breeze-and-ripple field flows through every stroke, so the water, the ground and every plant move together. Floating seeds sing a note that fits the music and wake the flowers around them. There's no timer, score or fail state.

- **Views:** behind, first person (a plate-sized flower head fills the screen) and overhead. In overhead, drag up to swing from a straight-down map to the horizon; distant chunks load as cheap silhouettes. Plants near the camera dissolve so they never block the view.
- **Looks:** overgrown (default), towering, lush: switch with the look button or `?style=`.
- **Colors:** coral (the plate), porcelain, celadon, saffron, blush, plum and nocturne: switch with the colors button or `?colors=`.
- **Nothing passes through:** plants bend out of your way the way modern games do it: you, the camera, the tadpole, the dragonfly's downwash and moths stamp a spring-damper displacement field, and each leaf or blade rotates about its own pivot (then the plant about its root), so leaves fold and curl without stretching and spring back with a little sway. Stems are solid. Walk straight at one to climb it; brush past and you're steered gently around. Paper-white breeze lines ride the gusts.
- **The bug:** walk into a stem to climb it, walk around on flower heads (some hold seeds), and step off the edge to drift back down. Design and roadmap: `docs/DESIGN.md`.
- **Controls (touch):** left thumb wanders and climbs, right thumb turns and looks, and a quick tap on the right sends a ripple. The ◐ button switches views. Desktop testing: WASD/arrows, space = ripple, V = view.
- **The tadpole:** after 6 seeds, frog eggs on a shore hatch you into the water. Ponds have real depth (ink contour lines on the bed, see-through surface, weeds, deep seeds only a swimmer can reach). It swims where the camera looks; the right thumb orbits all the way around and tilts nearly straight up or down. Swim back to the eggs to climb out as the bug.
- **The nymph** (alternate water form, the dragonfly's real larva): a segmented, big-eyed swimmer with paddling legs. Switch with the "be a nymph / be a tadpole" button while in the water, or `?water=nymph`.
- **The dragonfly** (gets height: up to 60 m; the camera eases back and the world opens out as you climb; the highest seeds float 14-28 m up): after 14 seeds, climb a flower and step off its edge (or, as the nymph, swim back to the eggs) to fly. The joystick sets speed (pull back to hover) and turns; the right thumb pitches. Gusts carry you; sink low over land and you settle as the bug. Sky seeds float where only the dragonfly reaches.
- **Pollination:** moths drift to nearby blossoms, hover while each one washes into the scheme's accent color (a third color: gold in coral, persimmon in celadon...), chime softly, and rest. Pollinated flowers glow even in the sketch. The tadpole brings that color to underwater life (it paints the pond; weeds, lily pads and koi take on the accent). Saved.
- **Company:** paper moths flutter around you (ripples startle them upward); koi glide just under pond surfaces, wander, never beach, and dart when a ripple reaches them.
- **The painted world:** everything starts as a graphite sketch on paper. Seeds wash color into the land around them, walking leaves a faint tint, and the sky follows the paint around you. The **map** button shows your journey as a sketchbook page. Progress is saved in this browser.
- **World:** endless and deterministic, built in 24-unit chunks.

## Run
```
git clone https://github.com/leftbrain847/flow_er && cd flow_er
node scripts/build.mjs          # -> dist/flower.html, one self-contained file (three.js inlined)
open dist/flower.html           # or open index.html directly (loads vendor/three.min.js)
```

## Test
```
node --test
```
Needs Node 20+ and nothing to install. This runs the game's pure core headless: world zones, chunk generation, geometry, plate scale, the breeze/ripple field, bloom, and the key/mode music logic. It also checks that the one-file build is self-contained and still parses.

## Music
The bed is J's jam band (`leftbrain847/sound`) playing **Tycho** in D with genre color and 4 bars per chord, driven by the game and kept slow:
- **Tempo:** 66 BPM, easing to 76 only while the dragonfly flies fast.
- **Mode by place:** meadow major (I vi IV V), fields mixolydian (I VII IV I), ponds dorian (i IV i VII).
- **Section by what you do:** intro at the start or while you rest; verse as you wander; chorus in richly painted places or flying high; breakdown under water.
- **Energy:** 1 to 4 with activity.
- **Smooth changes:** each change waits about 3 s to settle and lands on the next bar.
- **No drums by default** (`CONFIG.band.drums`).

On top, in the band's current chord: seed bells (glassy for the tadpole), blossom chimes, a ripple's low bell, and your last 8 seed notes remembered and replayed softly now and then. Under water everything is muffled.

Tuning lives in `CONFIG.band`, `CONFIG.sound` and `CONFIG.music` in `index.html`. Vendored files and their credits are in `vendor/jamband/CREDITS.md`.

## Credits
three.js r158 (MIT) and Tone.js 15.1.22 (MIT), self-hosted in `vendor/` with their licenses. Jam band samples: MusyngKite and FatBoy soundfonts (CC BY-SA 3.0, via gleitz/midi-js-soundfonts) and FluidR3 GM by Frank Wen (MIT); see `vendor/jamband/CREDITS.md`.

## Deployed
- Live: `live/flow(er).html` (the living version; rebuild with `node scripts/build.mjs && node scripts/live.mjs`). The index links it next to the frozen day builds.
- Day snapshot: `snapshots/2026-11-29 - flow(er).html` (frozen; never edited). Build it from `dist/flower.html`: `node scripts/build.mjs && node scripts/snapshot.mjs dist/flower.html`

## Ship a sprint day
Set `project` in `sprint.config.json`, then freeze the day's page:
```
node scripts/snapshot.mjs <page.html>            # private
node scripts/snapshot.mjs <page.html> --public   # opts in to the public sprint site
```
Commit `snapshots/` to `main` (via PR). The index's nightly refresh logs the day automatically; public pages still have to pass its UAT and secret scan.
