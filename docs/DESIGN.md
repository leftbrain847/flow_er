# flow(er): design

A calm, open-world wanderer for phones. There's no timer, score or fail state. The world is drawn like a hand-painted plate (ink strokes on a glaze). One breeze-and-ripple field moves everything. Music answers what you do and stays in key, with no beat grid.

## Pillars
1. **Never stressful.** Nothing chases you, nothing expires, nothing is lost.
2. **Earned, not handed.** Progress comes from coming back to places in a new form and finding what was out of reach.
3. **One world, more layers.** Ground, plants, water and sky are the same world seen by different creatures.
4. **The world remembers.** What you wake stays awake.

## Forms (the life cycle)
| Form | Layer | Verb | Camera | Status |
|---|---|---|---|---|
| **Bug** (start) | ground, stems, flower heads | walk, **climb** stems, walk on heads, drift down off the edge | behind / first / overhead | done |
| **Tadpole** | underwater | swim in 3D | orbit: free 360° around, 180° up/down (look up at the surface from below, down into the depths) | building now |
| **Dragonfly** | air | fly, ride gusts | behind / first / overhead / horizon | building now (earned at 14 seeds; take off from a flower head, or emerge as the nymph at the eggs; land on any ground) |

- The flower is cut as the main form. It may come back as a short optional intro: a seed that becomes the bug.
- Water stage: J leans tadpole; both are built and switchable (tadpole default). The nymph can emerge as the dragonfly at the eggs; the tadpole returns to the bug.
- **Forms stay playable** once earned. You switch at a resting spot (a glowing reed or leaf).
- **Gating is soft:**
  - *Required:* some places need a form, like deep water for the tadpole and high ledges or sky for the dragonfly.
  - *Better in the right form:* most places can be reached by more than one form but reward the right one. Flower heads hold seeds the bug can climb to, but the dragonfly can land on them. Ponds can be skimmed by the bug, but their heart is underwater.
  - *Choice:* some areas are fully playable from the ground or the air, each with different finds.
- You transform when the world around you has bloomed enough. You choose the moment.

## Progression: the world paints itself in
- Places you haven't woken are ink sketches on blank paper. Blooming washes color in.
- The overhead/map view shows your journey painted onto the world (tilt to the horizon to see far).
- Regions have seasons and color schemes: coral spring meadow, saffron summer fields, plum autumn wetlands, nocturne/porcelain winter. Each region has its own music mode. Colors and music bleed across borders.
- There's no on-screen percentage. The painted map is the only scoreboard.

## Systems backlog (all approved)
1. Sketch-to-color painted world + map (progression)
2. Hidden giants: rare huge plants and places (a hollow stem, a room-sized lily pad)
3. Growth stages by bloom: bud → bloom → seeding
4. Your melody remembers: the last ~8 notes loop softly as your motif (MVP done: replayed every 22-40 s, fitted to the chord)
5. Seed constellations that play phrases (any order still works)
6. Ecosystems in different modes: meadow major, pond dorian, field mixolydian (MVP done)
7. Ripple puzzles: crossing ripples open sleeping flowers; grass parts in a ripple's wake
8. Echoing plants that ripple back
9. Rest: stand still and the camera pulls back, the music swells, and a little blooms
10. Gentle creatures: koi, moths that follow your trail (first pass done: moths circle you, koi glide and dart at ripples)
11. Time of day blending through the color schemes
12. Each form adds an instrument to the ensemble (MVP done: pluck / glass + underwater muffle / breath)

## Build plan
1. **Bug + climbing** (done, #3): bug replaces the flower; climb stems, walk on flower heads, drift down; seeds on heads reward climbing.
2. **Painted world + map** (done, #4): one paint field (sparse cells, saved locally) drives ground, plants, sky and a sketchbook map. Seeds paint fully; walking only tints (cap 0.4).
3. **Tadpole** (this PR): sculpted pond beds with depth contours, see-through surface (light lines from below), underwater fog, weeds, deep seeds; swims where the camera looks; orbit 360° around and ±88° up/down; earned after 6 seeds; switch both ways at frog-egg spots (must wander off before a spot switches you back).
4. **Regions/seasons + modes** (#6, #11), then **melody memory** (#4), then the rest of the backlog.
5. **Dragonfly**.
