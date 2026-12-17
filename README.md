# Drift Racer

Drift Racer is a browser-based reimagining of the classic Wipeout: defy gravity, master the drift, conquer the circuit. Paying homage to the iconic arcade racing games of the 1990s, it combines high-speed anti-gravity competition with its own procedurally generated voxel worlds, original hovercraft and distinctive retro-inspired artwork. A nostalgic racing experience reinvented for the modern web.

The project uses the macro + micro voxel mesher inherited from the Tribal Lands family of projects as its primary world-art technology. Track surfaces, hovercraft, terrain chunks, rocks, trees, shrubs, towers and luminous details use the shared mesher. Terrain chunks use variable macro-voxel sizes with micro-voxel subdivision and distance-based LOD; repeated scenery uses instancing.

## Current game systems

- Three original circuits: Neon Causeway, Frost Circuit and Ember Run.
- Advanced arcade anti-gravity handling: acceleration, braking, lateral inertia, grip, airbrake drift, boost charging, track-edge penalties, hull damage and rival contact.
- Four original hovercraft with distinct acceleration, top speed, handling, grip, shield and weapon-power tuning; craft selection is available in the garage.
- Five rival craft with independent racing motion and position tracking.
- Weapon pickups and combat: pulse shots, rockets, proximity mines and rechargeable shield bursts.
- Championship persistence: league points, team credits, race history, track progression and craft unlocks stored locally in the browser.
- Macro + micro voxel track tiles, original voxel hovercraft, streamed terrain chunks, instanced terrain shelves, rocks, trees, shrubs, skyline structures and luminous details.
- Per-circuit track engineering: banked corners, jumps, vertical loop sections and full-roll corkscrew sections.
- Original Web Audio engine synthesis, procedural electronic arpeggio and generated weapon / boost effects. No external samples or copyrighted soundtrack.
- Three camera rigs (chase, cockpit and cinematic), speed-reactive framing, personal-best ghost racing, impact flashes, boost-reactive voxel-engine exhaust trails and adaptive render resolution.
- Optional performance diagnostics with rolling FPS / frame-time readout; biome-specific voxel vegetation palettes and silhouettes.
- Keyboard, gamepad and touch controls.
- Device-local High Scores with persistent pilot callsign and per-circuit / per-format boards.
- Shared Supabase Hall of Fame with explicit post-race submission, global rankings and per-circuit / per-format filters.
- Deterministic, headless racing simulation checks.

## Run locally

```sh
npm ci
npm run dev
```

Vite serves the game at `http://localhost:5042/`.

```sh
npm run check
npm run typecheck
npm run build
```

## Controls

| Input | Action |
|---|---|
| W / ↑ | Thrust |
| S / ↓ | Brake |
| A / D or ← / → | Steer |
| Shift | Airbrake / drift |
| Space | Spend drift charge for boost |
| F | Fire currently held weapon |
| Q / E | Cycle the next pickup preference |
| C | Cycle chase / cockpit / cinematic camera |
| F3 | Toggle FPS / frame-time diagnostics |
| Esc / P | Pause |
| Gamepad | Left stick to steer, RT to thrust, LT to brake, shoulder buttons to drift, A to boost, X to fire |
| Touch | On-screen steering, thrust, brake, drift, boost and fire controls |

## Architecture

```text
src/
  audio/
    synth.ts             Original Web Audio engine, arpeggio and one-shot effects
  core/
    race.ts              Pure race state, handling, AI, combat and race progression
    championship.ts      Local championship save, rewards and unlock progression
    track-engineering.ts Shared bank / jump / loop / corkscrew profiles
  lib/
    math.ts              Shared deterministic math and seeded random generator
    noise.ts             Deterministic 2D / 3D value noise and fBm
  render/
    voxel.ts             Shared macro + micro voxel mesher and scalable terrain mesher
    racer.ts             Three.js circuits, streamed voxel terrain, craft, effects, ghost and camera
  store/
    high-scores.ts       Device-local High Scores, pilot callsign and score calculation
    hall-of-fame.ts      Supabase REST client for the shared online board
  world/
    chunk-world.ts       Chunk scheduling, distance LOD and bounded residency
    voxel-chunk.ts       Procedural macro-voxel terrain chunk factory
  styles/
    styles.css           Responsive game, garage, championship and HUD presentation
  main.ts                Composition root, input, UI and frame lifecycle
```

`core/` is renderer-independent and owns authoritative simulation state. `render/` is a read-only projection of that state. The shared voxel mesher is the primary construction path for all visible world geometry; terrain chunks vary macro-voxel size by LOD while retaining micro-voxel surface subdivision. Chunk residency is bounded to avoid unbounded memory growth.

## Inspiration and attribution

The game is an independent homage, not a port or asset reproduction. Research and design inspiration includes the publicly available projects [ionSwitch](https://github.com/KonsomeJona/ionSwitch), [slipstream-vector](https://github.com/martingrahn-cmd/slipstream-vector), [g-minus](https://github.com/Ziaker/g-minus), [wipeout-xl-rewrite](https://github.com/Yash-Singh1/wipeout-xl-rewrite) and [stuntcar](https://github.com/STGime/stuntcar). Voxel-engine research references include [webgpu-voxel-engine](https://github.com/JamesKevinJones/webgpu-voxel-engine) and [voxelcraft](https://github.com/ItsAbdujabbor/voxelcraft).

The macro + micro voxel foundation is derived from the supplied Tribal Lands project lineage and the related cellular-life / voxel-planet work. Preserve the existing project license and add any required notices if further third-party code is incorporated.

## Phase 3 refinement pass

The follow-on refinement pass concentrates on feel, geometry continuity and frame-time stability:

- Racing physics now uses velocity-based lateral grip, controllable airbrake slip, speed loss while scrubbing, wall-impact rebound, hull damage and collision momentum transfer.
- Rivals follow distinct preferred lanes, adjust their lines around nearby traffic and receive a small catch-up adjustment when close behind the player.
- Hovercraft silhouettes have more defined stepped hulls, lifting foils, cockpit armour, engine nacelles and team-colour accents. Craft now lean in response to lateral velocity and hover more visibly at speed.
- The circuit road is generated as a shared macro/micro voxel segment and instanced along the sampled 3D racing spline. Loop geometry uses a stable local frame at the vertical apex; corkscrew banking and jumps deform the racing line as well as the vehicle pose.
- Camera field of view and chase distance respond to speed and boost; engine exhaust lighting changes under boost.
- Terrain chunk meshing is queued nearest-first and capped at two newly meshed chunks per rendered frame. Evicted chunk geometries are disposed, preventing the previous accumulation of GPU geometry resources.
- Audio remains original Web Audio synthesis with no bundled copyrighted samples or music.

### Validation

Run `npm run check` for deterministic simulation, handling, wall-impact, boost, track-profile, AI combat, chunk scheduling and championship checks. Run `npm run typecheck` and `npm run build` after installing dependencies to validate the full browser build. The source archive was syntax-checked with Node's TypeScript stripping support; a full Vite build and in-browser visual/performance test were not available in the build environment because dependency installation did not complete.

## Race formats (v1.2)

- **Quick Race**: a single event against five AI pilots. Quick races do not alter championship standings.
- **Time Trial**: a solo run with no AI or weapons. The game stores a per-circuit personal best and records a local ghost for the next attempt.
- **Championship**: a persistent points-based series. Completing rounds unlocks the next circuit and higher-tier hovercraft; the championship screen tracks points, credits and race history.

Audio mute preference is retained locally. The game automatically pauses when its browser tab is hidden, preventing a race from continuing off-screen. On touch-sized screens, driving controls are shown only while racing. Keyboard focus indicators and reduced-motion styling are included.


## High Scores and Hall of Fame

Drift Racer keeps two intentionally separate leaderboards:

- **High Scores** are stored in browser `localStorage` under `drift-racer.high-scores.v1`. They work offline, are scoped to the current browser/device, and can be filtered by circuit and race format. The pilot callsign is stored locally as well.
- **Hall of Fame** is the shared online leaderboard stored in the Supabase `drift_racer.high_scores` table. Finished results are added locally automatically; the player explicitly submits a result to the global board from the race-results screen. The board can be filtered by circuit and race format.

### Supabase setup

1. Create or select the shared games Supabase project.
2. Run [`db/high_scores.sql`](db/high_scores.sql) in the SQL Editor. The script creates/upgrades the `drift_racer.high_scores` table and grants public read/insert access through row-level security.
3. Add `drift_racer` under **Project Settings → API → Exposed schemas**.
4. Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Use only the public anon key in the browser; never expose `service_role`. Configure the same variables in the production deployment environment.
5. Restart Vite or redeploy. The Hall of Fame screen reports when the service is not configured or unavailable; local High Scores continue working regardless.

Scores are partitioned by circuit and mode. Time Trial uses an inverse-time score; Quick Race and Championship combine a placement award with finish-time and best-lap bonuses. Local records are retained on the device (up to 100 entries); global submissions are ordered by score, then submission time.

**Trust model:** the public browser client can submit scores, so client-generated scores are not tamper-proof. This is suitable for a casual arcade Hall of Fame. A competitive anti-cheat leaderboard would need authenticated identities and server-side score validation (for example, a Supabase Edge Function) before public launch.

## License

MIT. Wipeout and related marks remain the property of their respective owners. Drift Racer is an independent, original project and is not affiliated with or endorsed by them.

