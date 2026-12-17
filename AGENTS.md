# Drift Racer — contributor instructions

Drift Racer is an original browser-based anti-gravity arcade racer. Stack: TypeScript, Three.js, Vite, npm. The uploaded Tribal Lands project supplies the codebase baseline and shared macro/micro voxel mesher.

## Commands
- `npm run dev` — Vite on port 5042, base path `/drift-racer/`.
- `npm run typecheck` — strict TypeScript check.
- `npm run check` — deterministic headless race-simulation checks.
- `npm run build` — typecheck and production bundle.

## Architecture and dependency direction

| Layer | Location | Responsibility |
|---|---|---|
| 1 | `core/` | Pure race simulation, track data, physics, progression rules. No DOM or Three.js. |
| 2 | `player/` | Device capabilities and input adapters. |
| 3 | `fx/` | Audio synthesis and scheduling. |
| 4 | `store/` | Local records, settings and future online score persistence. |
| 5 | `render/` | Read-only Three.js scene, voxel geometry, track, craft, world and effects. |
| 6 | `ui/` | Menus, HUD, garage, pause, results and tutorials. |
| 7 | `main.ts` | Composition root and frame lifecycle. |

The current playable foundation keeps the first implementation compact in `core/race.ts`, `render/racer.ts` and `main.ts`. As features grow, move behavior into the layer that owns it; do not move Three.js code into `core/`.

## Voxel art rules — non-negotiable
- Macro + micro voxels are the primary visual technology, inherited from the Tribal Lands family of projects.
- Build every world object from macro-voxel boxes and mesh through `render/voxel.ts` (`geo`, `voxelFaces`, `faceGeometry` or `partMesh`). Do not add raw smooth meshes, primitive meshes, sprite billboards or imported asset models for world objects.
- A macro voxel defines the silhouette; the mesher subdivides it into micro voxels with deterministic surface relief, shade variation and ambient occlusion.
- This applies to circuits, barriers, hovercraft, terrain, rocks, vegetation, trees, structures, pickups and trackside details.
- Use instancing for repeated voxel geometry. Share geometries/materials and keep draw calls and object counts bounded.
- Set voxel detail once at boot before meshing. Do not hard-code `SUB` or `MICRO` assumptions in consumers.
- Shared colours belong in `lib/colors.ts`; shared constants belong in their owning simulation/render module.

## Simulation and rendering
- `core/` owns authoritative race state. `render/` only reads it.
- Prefer deterministic simulation updates and a fixed/bounded frame delta.
- Keep vehicle physics independent of camera and presentation.
- Track distance, lap timing, AI progress and player progress must use the same track parameterisation.
- Avoid allocations in the render loop. Dispose renderer resources and listeners when leaving a race.
- Support keyboard, gamepad and touch. Preserve reduced-motion and device-tier considerations as rendering grows.

## Originality and licensing
All craft, teams, track layouts, world names, UI art, sound and music must be original. Wipeout is a reference point, not an asset source. Do not copy proprietary assets, names, track layouts, sounds or code with incompatible licensing. Audit licenses before incorporating any external implementation.

## Testing
- Add deterministic tests for each simulation mechanic.
- Keep simulation tests browser-independent.
- Test production build and browser interaction at desktop, tablet and phone breakpoints when dependencies and browser tooling are available.
