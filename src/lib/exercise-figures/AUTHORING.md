# Drawing an exercise figure

A figure is joint coordinates, not a picture. Format and renderer: `src/lib/exercise-figure.ts`
(read its header and the `Pose` / `FigureDef` types first). Worked examples: `squats` and
`glute-bridge` in `legs.ts`.

## Loop

```bash
npx tsx scripts/render-figures.ts --sheet <dir> --only slug-a,slug-b   # then LOOK at <dir>/figures-NN.jpg
npx tsx scripts/render-figures.ts --check
```

A sheet row shows every frame, then (darker cells) the halfway pose of each transition. A red
label is a structural problem. Draw, look, fix — a pose that is "probably right" from the numbers
is usually wrong in a way that is obvious the moment you look at it.

## The test

Someone who has never done the exercise, with no text, must be able to copy it from the
animation. If two exercises would look the same, the figure has failed (the old library drew
fire hydrants as donkey kicks and three different exercises as "a high plank").

## Canvas and body

- 100×100, y down. Floor line at y = 90. The view is cropped to the figure automatically.
- Athlete faces RIGHT in a side view and leads with the LEFT side; the app mirrors "(right)".
- Contact heights: a foot or hand resting on the floor has its joint at **y ≈ 86**; a torso lying
  on the floor has `n`/`p` at **y ≈ 83.5**; a head lying on the floor **y ≈ 82**; a knee or
  elbow/forearm resting on the floor **y ≈ 85–86**.
- Proportions (keep them — `--check` flags a limb that changes length between frames):
  torso `n→p` ≈ 25 · head centre ≈ 9–10 from `n` · upper arm ≈ 12 · forearm ≈ 12 ·
  thigh ≈ 18 · shin ≈ 18 · foot (ankle→toe) ≈ 8.
- `N` limbs are nearest the viewer and drawn on top; `F` limbs are behind and shaded. In a side
  view offset the far limb by 1–3 units so both are visible, and make the two do visibly
  different things when the exercise is asymmetric.
- Side view: only `h`, `n`, `p`. Front/back/top view: also set `sN`,`sF` (shoulders ≈ 16 apart)
  and `pN`,`pF` (hips ≈ 10 apart); arms hang from the shoulder points, legs from the hip points.
- Choose the view that separates the limbs: side for squats/lunges/planks/bridges, front for
  lateral work (side lunge, warrior two, band walks, pull-ups), from above (`floor: null`) for
  twists on the floor where a side view piles the limbs on top of each other.
- `z` re-orders painting when the default (`aF, lF, torso, lN, aN, head`) is wrong — e.g. a hand
  behind the head, an arm threaded under the body.

## Frames

- A hold = 1 frame. A movement = 2 frames (start, end), in the order it happens; 3 only when the
  middle position matters (Y → T → W). `loop: "cycle"` for a → b → c → a drills.
- Every frame must have the same limbs with the same number of joints.
- A hand or foot that stays put must have (nearly) the SAME coordinates in both frames; the
  renderer then keeps it planted and solves the elbow/knee. If it moves, the limb swings freely.
- Make the two frames clearly different. A calf raise whose heel rises 2 units reads as a still.
- `key` picks the frame used for still thumbnails (default: the last).

## Equipment

`props` (static): `box` (bench, step, chair seat), `line` (bar, wall, chair leg), `circle` (foam
roller, slider). `weights` draws dumbbells at the wrists. `band` draws an elastic between two
anchors (a point, or a joint: `wN`/`wF` wrist, `tN`/`tF` toe, `kN`/`kF` knee). Keep equipment to
what the exercise needs. A wall is a vertical `line` from the floor up; a pull-up bar is a
horizontal `line` with `w: 2.4`, and the feet must hang well above the floor line.

## What the rig can't draw

Close-ups (a hand, a foot) and anything that needs fingers. Leave those out — the app falls back
to the existing picture — and say which you skipped.
