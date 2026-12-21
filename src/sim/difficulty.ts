/**
 * Difficulty — modes, rival pace, par times, the daily circuit's seed, and stars.
 *
 * Purpose
 *   The one place race difficulty is decided. A circuit's number sets its band (rivals get quicker
 *   every two circuits); the player's mode shifts it. Device quality is separate (render/tier.ts).
 *
 * Highlights
 *   - Pace is a multiplier on the rivals' top speed; `rivalPace` adds the catch-up that keeps
 *     a race close without letting the pack stall or run away.
 *   - Stars: one for a podium finish, two for the win, three for the win inside par.
 *
 * See also: sim/race.ts, state/session.ts, ui/pages.ts, store/local_scores.ts.
 */
import { clamp } from "../lib/math";

export type Mode = "rookie" | "standard" | "elite";
export interface ModeInfo {
    id: Mode;
    name: string;
    blurb: string;
    /** Bands the mode shifts every circuit's pace by. */
    shift: number;
}
/** The three modes, easiest first; the menu cycles them. */
export const MODES: ModeInfo[] = [
    { id: "rookie", name: "Rookie", blurb: "Slower rivals and a forgiving field.", shift: -1 },
    { id: "standard", name: "Pilot", blurb: "A fair fight at every circuit.", shift: 0 },
    { id: "elite", name: "Ace", blurb: "Hungry rivals who hit every pad.", shift: 1 },
];

/** Seconds of par per lap: a clean, boosted lap. A circuit's par is its laps times this. */
export const PAR_PER_LAP = 24;

export interface Difficulty {
    /** Circuit number, from 0. */
    n: number;
    band: number;
    /** Multiplier on the rivals' top speed. */
    pace: number;
    /** Par time in seconds for the whole race. */
    par: number;
}

/** The difficulty of circuit `n` with the mode's band `shift`. */
export function difficulty(n: number, shift = 0, laps = 3): Difficulty {
    const band = Math.max(0, Math.floor(n / 2) + shift);
    return {
        n,
        band,
        pace: clamp(0.93 + 0.03 * Math.floor(n / 2) + 0.05 * shift, 0.86, 1.16),
        par: laps * PAR_PER_LAP,
    };
}

/** A rival's speed multiplier: its own skill, the circuit's pace, and the catch-up on the leader's gap. */
export function rivalPace(skill: number, gap: number, pace: number): number {
    const catchUp = gap > 0 ? Math.min(0.16, gap * 0.006) : gap < -8 ? -0.025 : 0;
    return skill * pace * (1 + catchUp);
}

const BAND_NAMES = ["Rookie league", "Club series", "National", "Continental", "World tour", "Elite", "Legend"];
/** The name of circuit n's band under the mode's `shift`. */
export const bandName = (n: number, shift = 0) =>
    BAND_NAMES[Math.min(BAND_NAMES.length - 1, difficulty(n, shift).band)];
/** A word for the rivals' pace on circuit n. */
export function paceWord(n: number, shift = 0) {
    const p = difficulty(n, shift).pace;
    return p < 0.93 ? "relaxed" : p < 1 ? "keen" : p < 1.07 ? "fast" : p < 1.13 ? "ferocious" : "merciless";
}

// ---- The daily circuit ---------------------------------------------------------------------------

/** yyyymmdd as a number: the daily circuit's seed. */
export function todaySeed(d = new Date()) {
    return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}
/** The daily circuit's number (so its pace band): a mid-campaign circuit, fixed by the date. */
export const dailyN = (seed: number) => 6 + (seed % 10);

// ---- Stars ---------------------------------------------------------------------------------------

export interface StarResult {
    /** The player finished (not wrecked). */
    finished: boolean;
    position: number;
    /** Seconds to finish. */
    time: number;
    par: number;
}
/** Stars for a finished race: 0 if wrecked or off the podium, 1 podium, 2 win, 3 win inside par. */
export function starsFor(r: StarResult): number {
    if (!r.finished || r.position > 3) return 0;
    if (r.position > 1) return 1;
    return r.time <= r.par ? 3 : 2;
}
