/**
 * Session — the race being run: the current RaceState, how it was started, and the player's live
 * choices (pause, camera), with no DOM.
 *
 * Purpose
 *   One owner for the state the screens and the frame loop share, kept apart from the composition
 *   root (app/app.ts) so the HUD, pause dialog and tutorial read the same values it does.
 *
 * Usage
 *   app/app.ts holds one Session: `start(n, opts, shift, craft)` begins a race (the app works out the
 *   band shift and craft from the save), `end()` returns to the menu.
 *
 * Highlights
 *   - Pure state over sim/: no storage, timers or page APIs, so it can be checked headless.
 *   - The daily circuit (DAILY) is today's seed for everyone; its par comes from sim/difficulty.ts.
 *
 * See also: app/app.ts, sim/race.ts, ui/pause.ts, ui/tutorial.ts.
 */
import { BIOMES, CRAFT, circuitFor, generateCircuit, type TrackDefinition } from "../sim/circuits";
import { dailyN, difficulty, todaySeed } from "../sim/difficulty";
import { makeRace, type RaceState } from "../sim/race";
import { newTape, type GhostTape } from "../sim/ghost";
import { CAMERAS, type CameraMode } from "../lib/camera";

/** The tutorial courses (ui/tutorial.ts COURSES holds their steps). */
export type Course = "basic" | "intermediate" | "advanced";

/** How a run was started, and what its end recorded. */
export interface Run {
    /** Campaign circuit number (0-based); the daily circuit's own number for a daily run. */
    n: number;
    daily: boolean;
    /** Time trial: a solo race against your own ghost. */
    trial: boolean;
    ease: boolean;
    tutorial?: Course;
    track: TrackDefinition;
    /** The key personal bests and ghosts are saved under. */
    key: string;
    record?: boolean;
    losses?: number;
}

/** How to start a race: the daily circuit, a solo time trial, eased one band, or a tutorial course. */
export interface RunOptions {
    daily?: boolean;
    trial?: boolean;
    ease?: boolean;
    tutorial?: Course;
}

/** The storage key of a circuit's personal best and ghost. */
export const circuitKey = (t: TrackDefinition) => `${t.name}:${t.seed}`;

/** Today's daily circuit: one generated course for everyone on a date (sim/difficulty.ts). */
export const DAILY = (() => {
    const seed = todaySeed(),
        n = dailyN(seed),
        track = generateCircuit(seed, BIOMES[seed % BIOMES.length]);
    return { seed, n, key: String(seed), track, par: difficulty(n, 0, track.laps).par };
})();

/** The race being run and the player's live choices. */
export class Session {
    race: RaceState | null = null;
    run: Run = { n: 0, daily: false, trial: false, ease: false, track: circuitFor(0), key: circuitKey(circuitFor(0)) };
    paused = false;
    camera: CameraMode = "chase";
    /** The ghost recording of this race, for Time Trial. */
    tape: GhostTape = newTape();
    /** The saved personal-best ghost this race replays, [] if none. */
    ghost: number[] = [];

    /** Starts circuit n: `shift` is the difficulty band offset, `craft` the CRAFT index. */
    start(n: number, opts: RunOptions, shift: number, craft: number) {
        const track = opts.daily ? DAILY.track : circuitFor(n),
            num = opts.daily ? DAILY.n : n,
            d = difficulty(num, shift - (opts.ease ? 1 : 0), track.laps);
        this.run = {
            n,
            daily: !!opts.daily,
            trial: !!opts.trial,
            ease: !!opts.ease,
            tutorial: opts.tutorial,
            track,
            key: circuitKey(track),
        };
        const seed = opts.daily ? DAILY.seed : n * 17 + 1;
        this.race = makeRace(track, seed, CRAFT[craft] ?? CRAFT[0], d.pace, d.par);
        // Solo runs: no rivals. A tutorial course is solo too.
        if (opts.trial || opts.tutorial) this.race.rivals = [];
        this.paused = false;
        this.tape = newTape();
        return this.race;
    }

    /** Back to the menu: no race in hand. */
    end() {
        this.race = null;
        this.paused = false;
    }

    /** A race is in play and not paused. */
    get live() {
        return !!this.race && !this.paused && this.race.status !== "finished";
    }

    /** Steps the camera view: chase, cockpit, cinematic; returns the one now in use. */
    nextCamera() {
        this.camera = CAMERAS[(CAMERAS.indexOf(this.camera) + 1) % CAMERAS.length];
        return this.camera;
    }
}
