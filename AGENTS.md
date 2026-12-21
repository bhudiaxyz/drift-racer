# AGENTS

Instructions for coding agents working in this repository. Explicit user instructions take priority.

## Project facts

- Anti-gravity voxel racer in the spirit of Wipeout: TypeScript, Vite, three.js; package manager npm. `CONTRIBUTING.md` is the design document; source file headers cite its sections.
- Commands:
    - `npm run dev`: dev server on port 5042.
    - `npm run typecheck`.
    - `npm run check`: headless asserts in `scripts/check.ts` (race rules, pads, rev start, circuits and the procedural generator, terrain, ghosts, stores, GPU tiers). This is the test suite; there is no test framework.
    - `npm run layers`: the import-direction lint (`scripts/layers.ts`).
    - `npm run build`.
    - `python scripts/smoke.py`: Playwright browser smoke test; needs `npm run preview` running.
    - `npm run format`: Prettier (run it on the files you touch only).

## Architecture

Nine areas, one-way imports (enforced by `npm run layers`):

| Area          | Responsibility                                                                                                                                                                          | May import                          |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `lib/`        | Pure shared helpers: math, noise, colours, the camera type. No imports.                                                                                                                 | nothing                             |
| `sim/`        | Pure race: handling, rivals, weapons, pads, rev start, wrecks, circuits, the circuit generator, terrain height field, difficulty, ghosts. No DOM, three.js, storage, network or timers. | `lib`                               |
| `state/`      | `Session`: the race in play and the player's live choices. No DOM.                                                                                                                      | `lib`, `sim`                        |
| `components/` | Browser capabilities: audio, device and tier probes, DOM helpers, the menu component.                                                                                                   | `lib`                               |
| `store/`      | localStorage progress and personal bests, the Supabase Hall of Fame. Validate loaded data.                                                                                              | `lib`, `sim`, `components`          |
| `render/`     | three.js: the view, circuit, terrain chunks, craft, sky, effects, tiers. Read-only projection of the race.                                                                              | `lib`, `sim`, `state`, `components` |
| `ui/`         | DOM presentation: HUD, sheets, pause and end screens, options, scores, tutorial, emblem.                                                                                                | everything above                    |
| `app/`        | Composition root: boot, the flow, the frame loop, input, event routing.                                                                                                                 | everything above                    |
| `main.ts`     | Entry: imports the stylesheet and starts `app/`.                                                                                                                                        | `app`                               |

Put new code in the earliest area that owns its behaviour. `sim/` stays pure and holds the authoritative data; `render/` only reads it.

- No TypeScript parameter properties in `src/` (Node's type stripping in `scripts/check.ts` cannot run them).
- **Macro and micro voxels everywhere.** Every model is a chunky silhouette in macro voxels (`Box` lists through `render/voxel.ts` `geo`), each meshed as finer micro voxels with their own shade jitter. Terrain is a height-field mesher that cuts each face into the same micro tiles (`render/voxel-chunk.ts`). Very large flat pieces (the road deck) mesh at macro detail with `withDetail(1, ...)`: micro voxels cost eight times as much and add nothing to a flat surface. Don't add smooth meshes to the world; the exceptions are far backdrops made of cubes and line streaks.
- Difficulty comes only from `sim/difficulty.ts` (circuit bands, modes, par); device quality only from `render/tier.ts` (five tiers). Add a knob to the table there rather than branching on circuit numbers or GPUs elsewhere.
- Circuits are data (`sim/circuits.ts`). A generated circuit must pass `circuitIssues` (bend radius, self-clearance); `scripts/check.ts` runs 120 seeds through it. The ground must stay `ROAD_CLEARANCE` below the road (checked for every circuit).
- Pads, the repair zone and loops are placed by `sim/track.ts`; the road frames the renderer poses craft on come from `render/frames.ts` (a basis, not Euler angles, so loops and corkscrews work). Don't pose anything from Euler angles.
- The craft model is built nose toward -z and turned inside `render/craft.ts`: the craft group's +z is the direction of travel.
- The rival AI lives in `sim/race.ts` and uses only public race state and the same pads as the player: no rule exceptions.
- Shader-driven drops (weather) patch three.js materials with `onBeforeCompile`; give each distinct shader its own `customProgramCacheKey`.
- Unlit things in the world (particles, drops) follow the look's light (`Effects.light`), or they glow at night.
- Particles: bursts go through `Effects` with a named `Spray` preset in `render/view.ts`. Keep them small, few and dim.
- New mechanics a newcomer must learn get a tutorial step (`ui/tutorial.ts`) as well as How to play (`ui/pages.ts`).
- Rendering quality is tiered (`render/tier.ts`); test with `?tier=high|mobile-high|mid|low|very-low`. The touch layout comes from `pointer: coarse` CSS in `src/styles/styles.css`.
- Keep the `dr-save` localStorage format backward-compatible (`store/local_scores.ts`): add fields with defaults and validate them in `clean`; never rename or repurpose one. Don't invalidate players' progress.
- Keep the frame loop's idle behaviour (`app/app.ts`, CONTRIBUTING.md "Frame loop and idle"): anything that starts animation from outside the frame loop must call `wake()`.
- Main menu (`components/menu.ts` `renderMainMenu`, the splash in `index.html` and `src/styles/styles.css`): never more than two columns; Options is always the last item, at the foot.
- The Hall of Fame is optional: every remote call must fail soft, and the game must work fully offline.
- All circuits, names, craft, art, sound and music are original. Don't copy layouts, names or assets from existing games.

## Working

- Read the files the user names first, then expand only as far as needed (callers, consumers, the related check). Use `rg` and targeted globs; skip `node_modules`, `dist` and lockfiles.
- Make the smallest change that fully solves the task. No unrelated refactors, cleanup, dependency changes or formatting.
- **Colours live in `lib/colors.ts`.** It is the one home for every colour shared across the project (models, effects, circuit looks, HUD, main.ts) and has no imports, so anything in any layer, core included, can import it without pulling in other code or creating a cycle. Keep it that way: plain named `0x` constants only, no imports, no logic. A colour a second file needs moves there; never re-type its literal.
- **Never copy a constant.** A value used in more than one place (a colour, a radius, a rule number, a limit) is declared once, in the module that owns it, and imported everywhere else. Don't redeclare it locally, re-type its literal, or restate it in a comment as a number ("radius 4 (BLESS_R)"); import `BLESS_R`. Text that quotes a rule (blurbs, How to play) is built from the constant. Homes: rule numbers in `sim/rules.ts`, difficulty in `sim/difficulty.ts`, world size and terrain in `sim/world.ts`, named colours in `lib/colors.ts` (circuit looks in `render/palettes.ts` reference them), era palettes in `render/materials.ts`, voxel sizes in `render/voxel.ts` / `render/terrain.ts`, device knobs in `render/tier.ts`. A value only one file uses stays private to it, named, not a bare magic number.
- Follow existing conventions and reuse existing helpers before adding new ones. Avoid abstractions for a single use.
- No `any`, `@ts-ignore` or loosened compiler settings to make code compile. Use assertions only where the invariant is real.
- Browser code: no Node-only APIs. Clean up listeners, observers, timers and GPU resources when their lifecycle ends. Avoid allocation and DOM queries in the frame loop.
- Insert names and labels with `textContent` or the existing escaper, never raw HTML.
- Don't add, remove or upgrade dependencies unless the task needs it.

## Comments and docs

- Substantive source files start with a structured header: Purpose, Usage, Highlights, See also. Do not add an `Operations` section. Keep the header accurate; don't add one to config or trivial files.
- Every exported function, including exported arrow functions, has a concise JSDoc immediately above it describing its intent or contract. Document public behavior and meaningful constraints, not implementation steps or obvious code.
- Inline comments explain non-obvious constraints, invariants and browser or GPU quirks, never what the code plainly does. No diary notes or instructions to agents in source.
- When a change invalidates documentation, update it in the same change. Technical detail goes in `CONTRIBUTING.md`; tuning numbers live in code, in their owning module (see "Never copy a constant"). `README.md` stays player-facing.

## Testing and verification

- New rules, circuits or AI changes get an assert in `scripts/check.ts`. Keep checks deterministic. Never weaken an assert to make it pass.
- After a change, run the narrowest relevant check: usually `npm run typecheck` and `npm run check`. Add `npm run build` and the smoke test for UI, entry-point or build changes.
- Visual changes: look at the running app (Playwright screenshots work with `--use-angle=swiftshader`) on a desktop viewport and a touch phone in both orientations.
- If something can't be verified, say exactly what and why. Don't claim it works.

## Safety

- Preserve user changes unrelated to the task. Don't revert code because it differs from what you expected.
- Never commit, push, change branches, rewrite history or delete files unless asked.
- Don't bypass hooks or checks (`--no-verify`, disabled asserts).
- Never expose secrets. Browser-exposed env values are public.

## Reporting

- Be concise. Give the root cause first on failures, and state what was verified and what wasn't.
- Keep post-change summaries short (about five bullets). Reviews, plans and explanations the user asks for can be as long as they need.
