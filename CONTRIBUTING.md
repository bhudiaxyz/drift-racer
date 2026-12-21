# Drift Racer — design and contributor guide

Drift Racer is a fast, action-packed voxel anti-gravity racer in the style of Wipeout: TypeScript, Three.js and Vite, with the macro and micro voxel technology of the author's Tribal Lands, Trench Run and Cellular Life projects. This is the design document; source file headers cite it by section name. Rules for coding agents are in `AGENTS.md`.

## Contents

1. Overview
2. Sources and reuse
3. Architecture
4. Circuits and the generator
5. The ground
6. Rules
7. Rival AI
8. Rendering
9. Look and feel
10. Input and UI
11. Audio
12. Checks and tooling
13. Difficulty
14. Device tiers
15. Frame loop and idle
16. Hall of Fame and storage

## 1. Overview

You fly one of four craft round three-lap circuits against five rivals. Craft hover and slide: steering is a sideways push, the airbrake opens flaps and turns a bend into a controlled slide that charges boost, and the road has banking, crests, a vertical loop, a corkscrew and a jump. Weapon pads arm you, boost pads surge you, a repair strip mends you. The campaign is five hand-built circuits then an endless generated run; the Daily circuit is one generated course per date; Time trial races your saved ghost.

Everything is generated in code: geometry, terrain, sky, sound and music. There are no asset files.

## 2. Sources and reuse

Code and ideas are adapted from the author's own projects (MIT). Cloned and read for this project:

- **tribal-lands** (baseline): the project layout and conventions, boot splash and loading steps, menu, sheets, scores UI, the device tier system and Governor, the `Effects` voxel-chip particle pool, the voxel mesher (`render/voxel.ts`), clouds, weather, and the plant, tree and rock sets (`render/nature.ts`, 6 + 6 + 6 shapes per biome).
- **trench-run**: the sky dome's nebula GLSL and the voxel planet (`render/sky.ts`), the speed-dust streaks, the procedural soundtrack and engine hum (`components/audio.ts`), the validator idea behind `circuitIssues`, and the plated trench terrain with stepped walls, glowing seams and greebles that became the Kepler Yard world.
- **voxel-planet** and **planet-explorer**: reference for the polygonal and voxel procedural terrain, noise and sky approach (`lib/noise.ts` is shared; the ground height field in `sim/terrain.ts` follows the same idea of one deterministic function that terrain and scenery both sample).
- **cellular-life**: reference for the layered architecture and the tier and governor design.

The Wipeout-inspired open-source racers (ionSwitch, slipstream-vector, g-minus, study-games/wipeout, wipeout-xl-rewrite, neon-rush, stuntcar) and the voxel engines (webgpu-voxel-engine, voxelcraft) were **design references only**: no code from them is used. Notes taken: boost pads and a pickup roulette (g-minus, ionSwitch), loops, corkscrews and jumps as road features (slipstream-vector, stuntcar), eight-ship packs with catch-up AI, and chunked terrain with greedy meshing and workers (voxelcraft). Moving chunk meshing to a worker is a possible future step; the height-field mesher is already cheap enough not to need it.

## 3. Architecture

Nine areas with one-way imports, enforced by `npm run layers` (see `AGENTS.md` for the table). The ones that matter most:

- `sim/` is pure and deterministic. The whole race can run headless: `scripts/check.ts` replays races, the autopilot completes every circuit, and 120 generated circuits are validated.
- `render/` only reads the race. `View` owns the renderer; `circuit.ts`, `voxel-chunk.ts`, `craft.ts`, `sky.ts`, `effects.ts`, `clouds.ts`, `weather.ts` build and animate what it shows.
- `app/app.ts` is the only place that knows the flow: boot, menu, race, end.
- Events: the race reports what happened through `RaceState.onEvent` (`RaceEvent`). `app/events.ts` routes each to the view's particles, sounds, HUD messages, the tutorial and the end-of-race recording. The sim never knows who listens.

## 4. Circuits and the generator

A circuit is a closed Catmull-Rom spline of control points plus optional `loop`, `corkscrew` and `jump` ranges (lap fractions), a width and a biome (`sim/circuits.ts`). `sim/track.ts` turns the ranges into a profile (banking, loop angle, corkscrew angle, jump height) and fixes where the pads and the repair zone go.

`generateCircuit(seed, biome)` builds a radial polygon with seeded radii and a sinusoidal height profile, retries up to 80 times until `circuitIssues` passes (minimum bend radius `MIN_RADIUS`, minimum plan clearance `MIN_CLEARANCE` between stretches of course far apart along the lap), falls back to a safe oval, then places the loop, corkscrew and jump on the gentlest stretches by curvature. `circuitFor(n)` is the campaign: 0..4 hand-built, then generated, cycling the five biomes.

To add a hand-built circuit: add it to `TRACKS`, then run `npm run check`; the validator and terrain checks cover it.

## 5. The ground

`sim/terrain.ts` bakes two coarse grids per circuit (distance to the road, reference height) and exposes `heightAt(x, z)` and `distanceTo(x, z)`. The ground is a valley that follows the road, always at least `ROAD_CLEARANCE` below it, rising into biome-shaped hills; the station biome cuts a trench with a floor, five stepped wall tiers and a plated plateau. `render/voxel-chunk.ts` samples it chunk by chunk (32 units, three levels of detail through `render/chunk-world.ts`), and `render/circuit.ts` places trees, plants, rocks and landmarks on it.

## 6. Rules

All in `sim/race.ts`; numbers live there.

- **Progress**: 100 units make a lap; every racer, pad and lap timer shares it. Speed advances progress at 0.045 per unit per second.
- **Handling**: steering pushes sideways; grip recentres; the airbrake raises `drift`, cutting grip and keeping speed. A controlled slide (thrust held, real sideways speed, steering) charges boost (`sim/physics.ts`); boost spends it for extra speed.
- **Walls**: the edge begins at 0.47 of the width and the wall at 0.54; scraping costs speed and hull.
- **Pads** (`padLayout`): eight weapon pads (four rows of two lanes), four boost pads, one repair zone on the right of the road late in the lap, none on special sections. A weapon pad is taken only by an unarmed racer and goes dark for `PAD_RESPAWN` seconds. A boost pad gives `padBoost` for 1.1 s and a speed kick. In the repair zone, on the right side, hull and shield recover.
- **Rev start**: thrust first held with more than `REV_TOO_EARLY` seconds left stalls (0.9 s stun); first held inside `REV_PERFECT` launches with a boost. Rivals launch from a seeded quality.
- **Weapons**: pulse, rocket, mine, shield. Damage hits shield first, then hull; hull at zero wrecks the race.
- **Score** (`raceScore`): place points, speed against par, a clean hull, perfect start, hits and boost pads; zero if wrecked. **Stars** (`starsFor`): podium 1, win 2, win inside par 3.

## 7. Rival AI

Rivals use the same handling targets, pads and weapons as the player. Each has a skill and a racing line; unarmed rivals steer for the next live weapon pad, damaged ones for the repair strip, and all dodge the player. `rivalPace` adds catch-up so a race stays close without letting the pack stall. The same code, driven by `autopilot`, flies the attract race behind the menu.

## 8. Rendering

- **Voxels**: `render/voxel.ts` meshes lists of `Box` ([x, y, z, w, h, d, colour, glow?]) into a lit and a glow geometry. `setVoxelDetail(sub)` sets micro voxels per macro voxel before anything is meshed (tier `sub`). Glow colours above 1 are HDR and bloom.
- **Circuit** (`render/circuit.ts`): road segments are spaced by true 3D arc length so loops have no gaps; barriers sit at the physics wall; pylons run to the ground; a gantry marks the line; pads are instanced; scenery is instanced with per-instance tint.
- **Craft** (`render/craft.ts`): four silhouettes, airbrake flaps, engine ports. `ghost` builds a translucent copy.
- **View**: HDR target, bloom, ACES output; the craft pose uses `render/frames.ts` bases; the chase camera follows the same frame and eases its up vector; the sun's shadow rig follows the player and snaps to texels.
- **Effects**: exhaust, boost flame, drift sparks, wall scrape, repair motes, bursts for pickups, hits and wrecks; one pooled voxel-chip system (`render/effects.ts`).
- **Speed**: field of view, camera pull-back, dust streaks and shake (all reduced by Calm).

Performance: the circuit builds in about a quarter of a second, terrain chunks in a few milliseconds each; the road deck meshes at macro detail; instanced meshes keep draw calls bounded; the Governor (section 14) sheds resolution, bloom, then shadows.

## 9. Look and feel

Five worlds, each a `Look` in `render/palettes.ts`: Volt City (night, neon grid ground, rain), Cryo Ridge (day, ice, crystals, snow), Ashen Frontier (dusk, lava veins, ash), Amber Basin (day, dunes, sand) and Kepler Yard (space station: nebula sky, voxel planet, plated trench with glowing tier stripes and greebles). UI is angular and futuristic: Orbitron for headings, Rajdhani for text, cyan, magenta and amber on near-black, clipped corners, a perspective grid and speed streaks on the splash, scanlines on capable devices.

## 10. Input and UI

`app/input.ts` reduces keyboard, gamepad and touch to `Controls`. `components/menu.ts` is the generic main menu and sheet component (two columns, Options last). `ui/` has the HUD (`hud.ts`, with a minimap), pause and end screen (`pause.ts`), pages (`pages.ts`), options, scores and the tutorial (three solo courses). Names and labels are inserted with `textContent` or `esc()`.

## 11. Audio

`components/audio.ts` is a WebAudio synth: effects, an engine hum whose pitch follows speed (with a boost whine), and three original loops (menu, race, final lap) scheduled ahead on the audio clock. Everything is silent until the first user gesture.

## 12. Checks and tooling

- `npm run check`: deterministic headless asserts (no framework). New rules, circuits and AI changes get one; never weaken an assert.
- `npm run layers`: import direction and purity.
- `npm run build`: type-check then Vite build.
- `python scripts/smoke.py`: Playwright smoke test (boot, menu, a race, sheets, console errors); run `npm run preview` first. WebGL in headless Chromium needs `--use-angle=swiftshader`; software GL is slow, so use a small viewport, and note that the full-screen scanlines and dialog blur dominate software compositing (they are skipped on the low tiers).

## 13. Difficulty

`sim/difficulty.ts`: three modes shift the circuit's band; a circuit's number sets its band (`pace` rises every two circuits, capped); par is 24 s per lap. After two races off the podium a circuit offers a one-band-easier retry. The tutorial uses the gentlest band.

## 14. Device tiers

`render/tier.ts` classifies the GPU into five tiers (high, mobile-high, mid, low, very-low) and holds each tier's budget: pixel ratio and pixel cap, frame cap, MSAA, bloom, shadow map, particles, micro-voxel detail, terrain streaming radius and builds per frame, scenery density, clouds, weather, sky octaves. `Governor` watches frame time and calls `View.degrade()`; the step count it needed is remembered per tier in localStorage (`dr-quality-<tier>`) and replayed one short next time.

## 15. Frame loop and idle

`app/app.ts` runs the loop only while something animates: a race in play, the attract race, or a finished race's last particles. It sleeps after a short settle and wakes on any input (`wake()`); anything that starts animation from outside the loop must call `wake()`. On touch devices the attract race sleeps after 90 s without input and play drops to 30 fps after 20 s without input. Reduced-motion users get no attract race.

## 16. Hall of Fame and storage

`store/local_scores.ts` (`dr-save`) keeps reached circuit, podiums, stars per circuit, personal bests, daily bests, mode, craft, name, High scores and options, and validates every field on load. Ghosts are stored per circuit (`dr-ghost:<key>`) and validated by `sim/ghost.ts`. `store/remote_scores.ts` talks to the optional Supabase board (`db/high_scores.sql`); it fails soft, and the Hall of Fame is simply offline without `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. The anon key is public by design: the table allows reading and adding rows only.
