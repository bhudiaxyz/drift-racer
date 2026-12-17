# Drift Racer — design and contributor guide

## 1. Vision

A modern open-source anti-gravity arcade racer: defy gravity, master the drift, conquer the circuit. The game pays homage to the speed, futuristic atmosphere and dramatic track design of 1990s arcade racers while using original voxel worlds, vehicles, teams, circuits, names, sound and music.

The visual identity combines a chunky retro voxel silhouette with high-definition presentation: emissive track lines, atmospheric lighting, layered terrain, distant structures, readable craft silhouettes and high-speed camera work.

## 2. Project baseline and references

The supplied `drift-racer.zip` is the implementation baseline. Its Tribal Lands lineage provides the shared macro/micro voxel mesher, deterministic noise and rendering conventions. Cellular Life and Voxel Planet are related voxel-engine references; Voxel Planet is especially relevant to procedural terrain, vegetation, rocks and environmental variety.

Racing research references:
- `ionSwitch`: Three.js anti-gravity racer reference.
- `slipstream-vector`: spline circuits, stunt sections, AI field, race presentation and game-shell ideas.
- `g-minus`: F-Zero-inspired speed, boost risk/reward and vehicle contact.
- `study-games/wipeout` and `wipeout-xl-rewrite`: historical reference only; their code/assets/licensing are not a source for this original project.
- `neon-rush`: vehicle physics architecture and Three.js/Rapier separation.
- `stuntcar`: browser-based track topology, loops, jumps and checkpointed racing.

Voxel-engine research:
- `webgpu-voxel-engine`: chunking, GPU world generation, greedy meshing, indirect rendering and CPU/GPU parity testing.
- `voxelcraft`: chunk management, greedy meshing, workers, procedural terrain and simulation/render separation.

These projects inform design decisions, not direct code copying. Their implementation and licensing must be reviewed independently before any code is adopted.

## 3. Architecture

```text
src/
  core/
    race.ts          pure track definitions, race state and arcade physics
  lib/
    math.ts          shared math and deterministic random generator
    noise.ts         seeded 2D / 3D noise and fBm
  player/            keyboard, gamepad, touch and device capabilities
  fx/                procedural audio and race sound scheduling
  store/             local settings, records and online leaderboard adapters
  render/
    voxel.ts         macro/micro voxel mesher, materials and shape helpers
    racer.ts         Three.js race scene, voxel circuit, craft, environment and camera
  ui/                menu, garage, HUD, pause, results and tutorials
  styles/
    styles.css       responsive presentation
  main.ts            composition root and frame lifecycle
```

Dependency direction is intentional: `core` is pure and renderer-independent; `render` consumes simulation state; `ui` presents state and forwards player actions; `main.ts` wires the systems together.

## 4. Macro + micro voxel technology

Macro voxels establish a designed silhouette and readable low-resolution form. Each macro voxel is subdivided into micro voxels by the shared mesher, introducing finer surface relief, deterministic colour jitter and ambient occlusion. This produces the nostalgic block-built look without making the world visually flat.

All visible game-world assets must use this technology. This includes:
- Track slabs, kerbs, barriers, gantries, checkpoints, boost pads and weapon pads.
- Hovercraft hulls, wings, engines, cockpit, fins and damage states.
- Biome terrain, cliffs, rocks, trees, shrubs, flowers, grasses and mushrooms.
- Buildings, industrial structures, city skylines, pylons and floating structures.
- Pickups, particles, debris, exhaust and other environmental effects.

Use shared geometries and instancing for repeated elements. A future chunked track/terrain pipeline should use worker meshing and dirty-region rebuilds. GPU compute and WebGPU should be optional acceleration paths; WebGL2 remains the broad-compatibility baseline until a WebGPU backend is proven.

## 5. Racing simulation

`core/race.ts` owns authoritative state. The initial simulation includes throttle, braking, steering, drift, drift charge, boost expenditure, lap progression and rival motion. Rendering maps normalized progress onto the track spline.

The next physics stages should add:
1. Fixed-step integration and configurable craft handling profiles.
2. Track-relative lateral/vertical coordinates and banking.
3. Surface grip, wall collision, vehicle contact and recovery.
4. Stunt sections: jumps, corkscrews, loops and split routes.
5. Boost pads, weapon pads, shield/weapon state and cooldowns.
6. AI racing lines, overtaking, drafting and difficulty profiles.
7. Replay/ghost data and deterministic time-trial validation.

## 6. Worlds and circuits

Each world should have a strong visual identity expressed through voxel terrain, palette, atmosphere, skyline, vegetation and trackside architecture. Circuits should be closed-loop spline networks with authored control points and metadata for sectors, pads, hazards, elevation and stunts.

Initial environments:
- Volt City — neon industrial megastructure.
- Cryo Ridge — frozen cliffs, ice shelves and cold atmospheric light.
- Ashen Frontier — volcanic rock, ember-lit structures and rugged terrain.

Future biome generation should draw on Voxel Planet's procedural terrain and vegetation variety, but adapted to a high-speed track corridor rather than a walkable planet.

## 7. Rendering and performance

- Keep voxel geometry shared and instanced.
- Use distance-based detail reduction and visibility culling.
- Stream and rebuild terrain/track chunks incrementally.
- Avoid per-frame object creation and garbage.
- Keep particle and exhaust systems pooled.
- Profile CPU frame time, draw calls, triangle counts and GPU time across high, mid and mobile tiers.
- Consider greedy meshing for large static terrain/track regions while retaining the existing macro/micro voxel mesher as the art and geometry source of truth.
- WebGPU compute, indirect drawing and worker meshing are optional future backends, not reasons to fork the voxel art model.

## 8. Input and presentation

Keyboard, standard gamepad mapping and touch controls are first-class. Menus must work with mouse, keyboard and gamepad. HUD should prioritize speed, lap, position, boost, weapon and race timing. Options should eventually include graphics tier, sound/music levels, camera settings, controls and reduced motion.

## 9. Checks and tooling

`npm run check` exercises deterministic core simulation behavior without a browser. `npm run typecheck` and `npm run build` validate the application. Browser smoke tests should cover desktop, tablet and mobile landscape/portrait, including menu, garage, race, pause and results.

## 10. Roadmap

- **Foundation:** playable spline circuit, arcade movement, rival field, voxel hovercraft/world, responsive controls and HUD.
- **Race feel:** robust track-relative physics, collision, drift/boost tuning, audio, camera shake and feedback.
- **Track systems:** authored spline editor, sectors, checkpoints, jumps, loops, corkscrews and route splits.
- **Combat:** weapon/pickup pads, projectiles, shields, mines, disruption and AI combat policy.
- **Game modes:** single race, time trial, championships, ghost replays, records and unlocks.
- **World engine:** chunked terrain, richer biome generation, streaming LOD, workers and GPU-assisted meshing.
- **Online:** leaderboard service, ghost sharing and multiplayer only after deterministic network-ready simulation is established.

## License and originality

The repository is MIT-licensed. Wipeout and related marks remain the property of their owners. Drift Racer is an independent homage and is not affiliated with or endorsed by them. All shipped art, sounds, music, tracks, vehicles and names must be original or separately licensed for redistribution.
