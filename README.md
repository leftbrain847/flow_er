# flow(er)

A zen flow-state game: you drift as a flower through ecosystems drawn like a hand-painted plate (cobalt line work on a coral glaze). A breeze and ripples flow through every stroke. Touch floating seeds: each one sings a note that fits the music and wakes the flowers around it. There's no timer, score or fail state.

Day 1: one coral meadow, gathering mode. Light puzzles come later.

## Run
```
git clone https://github.com/leftbrain847/flow_er && cd flow_er
open index.html        # Linux: xdg-open index.html
```
One self-contained file with no build step and no network. Steer with the mouse, a finger or the arrow keys/WASD. Press M to mute.

## Test
```
node --test
```
Needs Node 20+. This runs the game's pure core headless (key/mode theory, seed notes, pad voice-leading, breeze/ripple field, bloom) and checks that the page is self-contained.

## Music
Tuning lives in `CONFIG.music` in `index.html`. Key/mode handling is ported in miniature from the jam band (`leftbrain847/sound`): Roman-numeral chords inside a mode, guide-tone-first chord-tone melody, and `nearestPitch` stepwise motion. Seeds sound the instant you touch them, with no beat grid and no percussion. Chords change at irregular times. The current timbres (sine bells, triangle pad) are placeholders until the real music is decided.

## Deployed
- Live: (not yet)
- Day snapshot: `snapshots/2026-11-29 - flow(er).html` (frozen; never edited)

## Ship a sprint day
Set `project` in `sprint.config.json`, then freeze the day's page:
```
node scripts/snapshot.mjs <page.html>            # private
node scripts/snapshot.mjs <page.html> --public   # opts in to the public sprint site
```
Commit `snapshots/` to `main` (via PR). The index's nightly refresh logs the day automatically; public pages still have to pass its UAT and secret scan.
