/**
 * Track — circuit engineering: the race-line profile (banking, crests, loops, corkscrews, jumps)
 * and the fixed layout of weapon pads, boost pads and the repair zone on each circuit.
 *
 * Purpose
 *   One authoritative description of what lies on the racing surface at every lap fraction, shared
 *   by the race simulation (pads, repair, jumps) and by render/ (road geometry, craft pose).
 *
 * Highlights
 *   - `LAP_LENGTH` progress units make one lap: every racer, pad and lap timer shares it.
 *   - Pad layouts are deterministic per circuit and avoid loops, corkscrews, jumps and the gantry.
 *
 * See also: sim/race.ts, sim/circuits.ts, render/frames.ts, render/circuit.ts.
 */
import type { TrackDefinition } from "./circuits";
export interface TrackProfile {
    bank: number;
    grade: number;
    jump: number;
    loopAngle: number;
    corkscrewAngle: number;
    feature: "straight" | "banked" | "crest" | "drop" | "apex" | "loop" | "corkscrew";
}
const section = (u: number, range?: [number, number]) => {
    if (!range) return -1;
    const [a, b] = range;
    return u >= a && u <= b ? (u - a) / (b - a) : -1;
};
const smooth = (t: number) => t * t * (3 - 2 * t);
/** Procedural race-line profile. Loop and corkscrew sections are authored per circuit. */
export function trackProfile(track: TrackDefinition, u: number): TrackProfile {
    const a = u * Math.PI * 2,
        loop = section(u, track.loop),
        corkscrew = section(u, track.corkscrew),
        jump = section(u, track.jump);
    const bank =
        Math.sin(a * 2.15 + track.seed) * 0.16 +
        Math.sin(a * 4.1) * 0.05 +
        (corkscrew >= 0 ? smooth(corkscrew) * Math.PI * 2 : 0);
    const grade = Math.cos(a * 2 + track.seed * 0.01) * 0.1;
    const jumpAmount = jump < 0 ? 0 : Math.sin(Math.PI * smooth(jump));
    const loopAngle = loop < 0 ? 0 : smooth(loop) * Math.PI * 2;
    const feature =
        loop >= 0
            ? "loop"
            : corkscrew >= 0
              ? "corkscrew"
              : jumpAmount > 0.12
                ? "crest"
                : Math.abs(bank) > 0.17
                  ? "banked"
                  : Math.abs(grade) > 0.1
                    ? grade > 0
                        ? "apex"
                        : "drop"
                    : "straight";
    return {
        bank,
        grade,
        jump: jumpAmount,
        loopAngle,
        corkscrewAngle: corkscrew < 0 ? 0 : corkscrew * Math.PI * 2,
        feature,
    };
}
export function buildTrackBlueprint(track: TrackDefinition) {
    return Array.from({ length: 240 }, (_, i) => ({ u: i / 240, ...trackProfile(track, i / 240) }));
}

/** One weapon or boost pad on the racing surface: where along the lap, and which lane. */
export interface Pad {
    /** Lap fraction 0..1. */
    u: number;
    /** Lane in [-1, 1] across the road; scaled by PAD_LANE_SPAN. */
    lane: number;
}
export interface PadLayout {
    weapon: Pad[];
    boost: Pad[];
    /** Lap-fraction range of the repair zone; it is on the right-hand side of the road. */
    repair: [number, number];
}

/** Lap length in progress units: every racer, pad and lap timer shares this parameterisation. */
export const LAP_LENGTH = 100;
/** Lateral distance (world units) per lane unit, as a share of the road width. */
export const PAD_LANE_SPAN = 0.34;
/** Pad extents: half-length in progress units and half-width in world units. */
export const WEAPON_PAD = { halfLength: 0.55, halfWidth: 2.1 };
export const BOOST_PAD = { halfLength: 0.7, halfWidth: 2.6 };
/** Seconds a collected weapon pad stays dark. */
export const PAD_RESPAWN = 5;
/** Share of the road width, from the centreline, beyond which the repair zone heals. */
export const REPAIR_LANE = 0.2;

const layouts = new Map<string, PadLayout>();
/** Deterministic pad placement for a circuit; avoids loops, corkscrews, jumps and the start gantry. */
export function padLayout(track: TrackDefinition): PadLayout {
    const cached = layouts.get(`${track.name}:${track.seed}`);
    if (cached) return cached;
    const blocked = (u: number) =>
        u < 0.04 ||
        u > 0.965 ||
        [track.loop, track.corkscrew, track.jump].some((range) => range && u > range[0] - 0.03 && u < range[1] + 0.03);
    const place = (target: number) => {
        let u = target;
        for (let i = 0; i < 60 && blocked(u); i++) u = (u + 0.012) % 1;
        return u;
    };
    const weapon: Pad[] = [],
        boost: Pad[] = [];
    [0.1, 0.34, 0.58, 0.8].forEach((base) => {
        const u = place(base);
        weapon.push({ u, lane: -0.55 }, { u, lane: 0.55 });
    });
    [0.2, 0.46, 0.7, 0.92].forEach((base, i) => boost.push({ u: place(base), lane: i % 2 ? 0.3 : -0.3 }));
    // The repair strip sits on the final stretch so damage taken in a lap can be mended before the line.
    let start = 0.84;
    while (blocked(start) || blocked(start + 0.09)) start -= 0.01;
    const layout = { weapon, boost, repair: [start, start + 0.09] as [number, number] };
    layouts.set(`${track.name}:${track.seed}`, layout);
    return layout;
}

/** Signed shortest distance in progress units from a lap position to a pad centre, wrapping the lap. */
export const lapDelta = (lapProgress: number, padU: number) => {
    const d = (((lapProgress - padU * LAP_LENGTH) % LAP_LENGTH) + LAP_LENGTH * 1.5) % LAP_LENGTH;
    return d - LAP_LENGTH / 2;
};
