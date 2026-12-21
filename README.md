# Drift Racer

Drift Racer is a browser-based reimagining of the classic Wipeout: defy gravity, master the drift, conquer the circuit. Paying homage to the iconic arcade racing games of the 1990s, it combines high-speed anti-gravity competition with its own procedurally generated voxel worlds, original voxel hovercraft and distinctive retro-inspired voxel artwork. A nostalgic racing experience reinvented for the modern web.

Built with TypeScript, Three.js and Vite. Everything you see and hear is generated in code: the circuits, the terrain, the craft, the sky, the sound effects and the music. There are no image, model or audio files.

## Play

- **Race** five rivals over three laps. Finish on the podium to unlock the next circuit and earn stars: one for the podium, two for the win, three for the win inside par.
- **Drift**: hold the airbrake through a bend and the craft slides, keeping its speed and charging your boost.
- **Rev start**: press thrust in the last second of the countdown for a perfect launch. Too early and the engine stalls.
- **Pads**: cyan crystals arm you (Pulse, Rocket, Mine, Shield), orange chevrons give a free boost, and a green strip on the right of the road late in the lap repairs your hull.
- **Modes**: the campaign (five hand-built circuits, then an endless run of generated ones), the **Daily circuit** (one generated course for everyone each day), **Time trial** against your own ghost, three **Tutorials**, a **Garage** of four craft unlocked by stars, and three difficulty modes.
- **Scores**: this device keeps your High scores and a personal best race and lap for every circuit. The optional online **Hall of Fame** uses a Supabase board (see below).

| Key              | Action                                 |
| ---------------- | -------------------------------------- |
| W / ↑, S / ↓     | Thrust, brake                          |
| A D / ← →        | Steer                                  |
| Q, E or X (hold) | Airbrake                               |
| Shift            | Boost                                  |
| Space            | Fire                                   |
| Tab              | Choose which weapon the next pad gives |
| C                | Camera: chase, cockpit, cinematic      |
| Esc / P, M       | Pause, sound                           |

A gamepad works too (left stick, RT thrust, LT brake, LB airbrake, RB boost, X fire, Y camera). On touch screens there is a steering stick (thrust is automatic) and AIR, BOOST and FIRE buttons.

## Run it

```sh
npm install
npm run dev        # http://localhost:5042/
npm run build      # type-check, then a production build in dist/
npm run check      # headless checks: race rules, circuits, terrain, stores, GPU tiers
npm run layers     # the import-direction lint
```

The game picks a graphics tier for your device, from high-end desktops down to phones seven or eight years old, and steps quality down by itself if frames run long. Add `?tier=high|mobile-high|mid|low|very-low` to the URL to force a tier, or use Options → Graphics.

### Hall of Fame (optional)

The online board is a Supabase table. Run `db/high_scores.sql` in the SQL editor, expose the `drift_racer` schema under Project Settings → Data API, and copy `.env.example` to `.env.local` with your project URL and anon key. Without those settings the Hall of Fame is simply offline and the game is unaffected.

## How it is built

Drift Racer uses the layered layout and the macro and micro voxel technology of the Tribal Lands project: every model is made of macro voxels, each split into micro voxels by `render/voxel.ts`, so the craft and scenery share one chunky, retro grain with finer detail. The pieces:

- `sim/`: the pure race: handling, rivals, weapons, pads, the rev start, wrecks, lap timing, circuits and the **procedural circuit generator** with its drivability validator, and the ground height field.
- `render/`: three.js. `circuit.ts` builds the road, barriers, pylons, gantry, pads and scenery from voxel boxes; `voxel-chunk.ts` streams terrain chunks around the craft; `sky.ts` is the pixel-art sky, voxel planet and speed dust; `view.ts` poses the craft along the road frames (so loops and corkscrews are exact) and flies the camera.
- Five worlds: Volt City (neon night), Cryo Ridge (ice), Ashen Frontier (volcanic), Amber Basin (desert) and Kepler Yard, a **space-station trench** with stepped plated walls, glowing seams and a voxel planet in the sky.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the architecture and conventions, and [RELEASE_NOTES.md](RELEASE_NOTES.md) for what changed.

## Credits

The structure, tier system, particle pool, clouds, weather and plant and rock sets come from the author's [Tribal Lands](https://github.com/bhudiaxyz/tribal-lands) and [Voxel Planet](https://github.com/bhudiaxyz/voxel-planet) projects; the sky shader, speed dust, procedural soundtrack and plated trench ideas are adapted from [Trench Run](https://github.com/bhudiaxyz/trench-run). The racing features follow the open-source Wipeout-inspired racers listed in CONTRIBUTING.md.

## License

Released under the [MIT License](LICENSE). _Wipeout_ is a trademark of its owners; this is an independent, non-commercial homage. All circuits, names, craft, art, sound and music are original and generated in code.
