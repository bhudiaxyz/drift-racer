/**
 * Circuits — the five hand-built circuits, the craft roster, and the procedural circuit generator.
 *
 * Purpose
 *   Everything that describes a place to race and a machine to race in, as plain data. Circuits
 *   past the fourth, and every Daily Circuit, are generated from a seed; a validator proves each
 *   one is drivable (no crossing, no impossible bend) before it is used, in the spirit of
 *   trench-run's trench validator.
 *
 * Usage
 *   `circuitFor(n)` is the campaign: 0..4 are hand-built, then an endless procedural run that cycles
 *   the five biomes. `generateCircuit(seed, biome)` makes one directly; `circuitIssues` checks it.
 *
 * Highlights
 *   - Deterministic: one seed, one circuit, on every device.
 *   - Loops, corkscrews and jumps are placed on the gentlest stretches of the generated course.
 *
 * See also: sim/race.ts, sim/track.ts, sim/terrain.ts (centreline), render/frames.ts.
 */
import { clamp, rng } from "../lib/math";
import { sampleCentreline } from "./terrain";

export interface TrackPoint {
    x: number;
    y: number;
    z: number;
}
export type TrackBiome = "city" | "ice" | "volcanic" | "desert" | "station";
export interface TrackDefinition {
    name: string;
    world: string;
    seed: number;
    points: TrackPoint[];
    laps: number;
    width: number;
    biome: TrackBiome;
    loop?: [number, number];
    corkscrew?: [number, number];
    jump?: [number, number];
}
export interface CraftDefinition {
    id: string;
    name: string;
    team: string;
    colour: number;
    acceleration: number;
    topSpeed: number;
    handling: number;
    grip: number;
    shield: number;
    weaponPower: number;
    /** Stars the pilot needs in total before this craft is unlocked. */
    stars: number;
}

/** The four craft; the first is free, the rest unlock with total stars (state/session.ts). */
export const CRAFT: CraftDefinition[] = [
    {
        id: "vanta",
        name: "VANTA VX-9",
        team: "VANTA DYNAMICS",
        colour: 0x62f5ff,
        acceleration: 1.08,
        topSpeed: 1,
        handling: 1.12,
        grip: 1.1,
        shield: 1,
        weaponPower: 1,
        stars: 0,
    },
    {
        id: "nyx",
        name: "NYX R-4",
        team: "NIGHT//SHIFT",
        colour: 0xff5b9b,
        acceleration: 1.2,
        topSpeed: 0.94,
        handling: 1.16,
        grip: 0.94,
        shield: 0.88,
        weaponPower: 1.08,
        stars: 3,
    },
    {
        id: "ion",
        name: "ION STRIDER",
        team: "ION WORKS",
        colour: 0x8c7dff,
        acceleration: 0.96,
        topSpeed: 1.12,
        handling: 0.92,
        grip: 1.04,
        shield: 1.08,
        weaponPower: 1.12,
        stars: 7,
    },
    {
        id: "solace",
        name: "SOLACE GT",
        team: "SOLACE MOTORSPORT",
        colour: 0xffc15c,
        acceleration: 1.02,
        topSpeed: 1.04,
        handling: 1.02,
        grip: 1.12,
        shield: 1.16,
        weaponPower: 0.94,
        stars: 12,
    },
];

/** The hand-built circuits, the first five of the campaign. */
export const TRACKS: TrackDefinition[] = [
    {
        name: "NEON CAUSEWAY",
        world: "VOLT CITY",
        seed: 31,
        laps: 3,
        width: 13,
        biome: "city",
        loop: [0.28, 0.39],
        corkscrew: [0.68, 0.78],
        points: [
            { x: 0, y: 0, z: 0 },
            { x: 30, y: 2, z: -8 },
            { x: 56, y: 8, z: -28 },
            { x: 66, y: 16, z: -60 },
            { x: 46, y: 21, z: -92 },
            { x: 8, y: 12, z: -106 },
            { x: -34, y: 4, z: -94 },
            { x: -62, y: 0, z: -62 },
            { x: -66, y: 5, z: -24 },
            { x: -42, y: 11, z: 8 },
            { x: -20, y: 5, z: 9 },
        ],
    },
    {
        name: "FROST CIRCUIT",
        world: "CRYO RIDGE",
        seed: 79,
        laps: 3,
        width: 13,
        biome: "ice",
        loop: [0.52, 0.64],
        corkscrew: [0.19, 0.29],
        jump: [0.78, 0.84],
        points: [
            { x: 0, y: 0, z: 0 },
            { x: 38, y: 4, z: -12 },
            { x: 60, y: 12, z: -42 },
            { x: 44, y: 22, z: -78 },
            { x: 4, y: 26, z: -94 },
            { x: -40, y: 14, z: -82 },
            { x: -64, y: 4, z: -48 },
            { x: -50, y: 0, z: -10 },
            { x: -24, y: 7, z: 6 },
        ],
    },
    {
        name: "EMBER RUN",
        world: "ASHEN FRONTIER",
        seed: 127,
        laps: 3,
        width: 13,
        biome: "volcanic",
        loop: [0.34, 0.45],
        corkscrew: [0.72, 0.83],
        jump: [0.12, 0.18],
        points: [
            { x: 0, y: 0, z: 0 },
            { x: 24, y: 4, z: -18 },
            { x: 54, y: 14, z: -18 },
            { x: 76, y: 20, z: -48 },
            { x: 54, y: 10, z: -82 },
            { x: 20, y: 3, z: -94 },
            { x: -16, y: 8, z: -82 },
            { x: -44, y: 18, z: -52 },
            { x: -54, y: 8, z: -16 },
            { x: -28, y: 0, z: 10 },
        ],
    },
    {
        name: "SOLAR MESA",
        world: "AMBER BASIN",
        seed: 211,
        laps: 3,
        width: 13,
        biome: "desert",
        loop: [0.6, 0.7],
        corkscrew: [0.14, 0.24],
        jump: [0.42, 0.48],
        points: [
            { x: 0, y: 0, z: 0 },
            { x: 34, y: 3, z: 6 },
            { x: 66, y: 9, z: -6 },
            { x: 88, y: 15, z: -36 },
            { x: 78, y: 22, z: -72 },
            { x: 44, y: 26, z: -90 },
            { x: 4, y: 20, z: -84 },
            { x: -24, y: 12, z: -98 },
            { x: -62, y: 8, z: -82 },
            { x: -78, y: 4, z: -44 },
            { x: -58, y: 0, z: -10 },
            { x: -26, y: 0, z: 8 },
        ],
    },
    {
        name: "HALCYON TRENCH",
        world: "KEPLER YARD",
        seed: 307,
        laps: 3,
        width: 13,
        biome: "station",
        loop: [0.3, 0.4],
        corkscrew: [0.62, 0.72],
        jump: [0.84, 0.9],
        points: [
            { x: 0, y: 0, z: 0 },
            { x: 36, y: 2, z: -4 },
            { x: 70, y: 6, z: -20 },
            { x: 86, y: 12, z: -52 },
            { x: 66, y: 18, z: -84 },
            { x: 30, y: 20, z: -98 },
            { x: -8, y: 16, z: -90 },
            { x: -40, y: 10, z: -72 },
            { x: -60, y: 6, z: -42 },
            { x: -52, y: 2, z: -12 },
            { x: -26, y: 0, z: 6 },
        ],
    },
];

/** The biome order of the generated campaign. */
export const BIOMES: TrackBiome[] = ["city", "ice", "volcanic", "desert", "station"];
const WORLD: Record<TrackBiome, string> = {
    city: "VOLT CITY",
    ice: "CRYO RIDGE",
    volcanic: "ASHEN FRONTIER",
    desert: "AMBER BASIN",
    station: "KEPLER YARD",
};
const SUFFIX: Record<TrackBiome, string> = {
    city: "GRID",
    ice: "RIDGE",
    volcanic: "FURNACE",
    desert: "MESA",
    station: "TRENCH",
};
const WORDS = [
    "AURORA",
    "VERTEX",
    "HELIX",
    "ZENITH",
    "QUASAR",
    "NOVA",
    "PRISM",
    "ORBIT",
    "VORTEX",
    "CIPHER",
    "ECLIPSE",
    "METEOR",
];
/** Bends tighter than this radius (world units) fold the 13-unit road's inner edge through itself. */
export const MIN_RADIUS = 8;
/** Two stretches of course that are far apart along the lap must stay at least this far apart in plan. */
export const MIN_CLEARANCE = 26;
/** How far along a lap two samples must be to count as separate stretches of course. */
const FAR_ALONG = 0.14;

/** Problems that would make `track` undrivable: tight bends and stretches of course that touch. */
export function circuitIssues(track: TrackDefinition): string[] {
    const issues: string[] = [],
        c = sampleCentreline(track, 12),
        n = c.count;
    let tight = Infinity;
    for (let i = 0; i < n; i++) {
        const a = (i + n - 1) % n,
            b = (i + 1) % n;
        const ax = c.x[i] - c.x[a],
            az = c.z[i] - c.z[a],
            bx = c.x[b] - c.x[i],
            bz = c.z[b] - c.z[i];
        const turn = Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz)),
            len = (Math.hypot(ax, az) + Math.hypot(bx, bz)) / 2;
        if (turn > 1e-4) tight = Math.min(tight, len / turn);
    }
    if (tight < MIN_RADIUS) issues.push(`bend radius ${tight.toFixed(1)} < ${MIN_RADIUS}`);
    let close = Infinity;
    const gap = Math.round(n * FAR_ALONG);
    for (let i = 0; i < n; i++)
        for (let j = i + gap; j < n; j++) {
            if (Math.min(j - i, n - (j - i)) < gap) continue;
            if (Math.abs(c.y[i] - c.y[j]) > 14) continue;
            close = Math.min(close, Math.hypot(c.x[i] - c.x[j], c.z[i] - c.z[j]));
        }
    if (close < MIN_CLEARANCE) issues.push(`course touches itself (${close.toFixed(1)} < ${MIN_CLEARANCE})`);
    if (track.points.some((p) => !Number.isFinite(p.x + p.y + p.z))) issues.push("non-finite point");
    return issues;
}

/** Curvature per lap-fraction bin, from the centreline: how hard each stretch bends. */
function bendiness(points: TrackPoint[], bins: number): number[] {
    const c = sampleCentreline({ points } as TrackDefinition, 12),
        n = c.count,
        out = new Array<number>(bins).fill(0);
    for (let i = 0; i < n; i++) {
        const a = (i + n - 1) % n,
            b = (i + 1) % n;
        const ax = c.x[i] - c.x[a],
            az = c.z[i] - c.z[a],
            bx = c.x[b] - c.x[i],
            bz = c.z[b] - c.z[i];
        const k =
            Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz)) /
            ((Math.hypot(ax, az) + Math.hypot(bx, bz)) / 2 + 1e-6);
        const bin = Math.min(bins - 1, Math.floor((i / n) * bins));
        out[bin] = Math.max(out[bin], k);
    }
    return out;
}

/** The straightest free window of `length` lap fraction, away from `taken` ranges and the start line. */
function straightest(bend: number[], length: number, taken: [number, number][]): [number, number] {
    const bins = bend.length,
        w = Math.round(length * bins);
    let best = -1,
        bestScore = Infinity;
    for (let s = Math.ceil(0.07 * bins); s + w <= Math.floor(0.93 * bins); s++) {
        const a = s / bins,
            b = (s + w) / bins;
        if (taken.some(([x, y]) => a < y + 0.05 && b > x - 0.05)) continue;
        const score = Math.max(...bend.slice(s, s + w));
        if (score < bestScore) ((bestScore = score), (best = s));
    }
    return best < 0 ? [0, 0] : [best / bins, (best + w) / bins];
}

/** Builds one circuit from `seed`; retries until the validator passes, else falls back to a safe oval. */
export function generateCircuit(seed: number, biome: TrackBiome): TrackDefinition {
    let points: TrackPoint[] = [];
    for (let attempt = 0; attempt < 80; attempt++) {
        const r = rng(seed * 7919 + attempt * 104729),
            n = 9 + Math.floor(r() * 4),
            phase = r() * Math.PI * 2,
            hills = 1 + Math.floor(r() * 2),
            stretch = 0.72 + r() * 0.2,
            size = 82 + r() * 24;
        const raw: TrackPoint[] = [];
        for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2 + (r() - 0.5) * 0.3 * ((Math.PI * 2) / n),
                rad = size * (0.62 + 0.38 * r());
            raw.push({
                x: Math.cos(a) * rad,
                y: 12 + 11 * Math.sin(hills * a + phase) + (r() - 0.5) * 5,
                z: Math.sin(a) * rad * stretch,
            });
        }
        const low = Math.min(...raw.map((p) => p.y)),
            o = raw[0];
        points = raw.map((p) => ({ x: round(p.x - o.x), y: round(p.y - low), z: round(p.z - o.z) }));
        if (!circuitIssues({ points } as TrackDefinition).length) break;
        if (attempt === 79) points = oval(size);
    }
    const bend = bendiness(points, 100),
        taken: [number, number][] = [];
    const loop = straightest(bend, 0.1, taken);
    taken.push(loop);
    const corkscrew = straightest(bend, 0.1, taken);
    taken.push(corkscrew);
    const jump = rng(seed + 5)() < 0.7 ? straightest(bend, 0.06, taken) : undefined;
    const word = WORDS[seed % WORDS.length];
    return {
        name: `${word} ${SUFFIX[biome]}`,
        world: WORLD[biome],
        seed: 1000 + (seed % 90000),
        points,
        laps: 3,
        width: 13,
        biome,
        loop: loop[1] ? loop : undefined,
        corkscrew: corkscrew[1] ? corkscrew : undefined,
        jump: jump && jump[1] ? jump : undefined,
    };
}

const round = (v: number) => Math.round(v * 10) / 10;
/** A gentle undulating oval: the fallback that always validates. */
function oval(size: number): TrackPoint[] {
    return Array.from({ length: 10 }, (_, i) => {
        const a = (i / 10) * Math.PI * 2;
        return {
            x: round(Math.cos(a) * size - size),
            y: round(10 + 8 * Math.sin(a)),
            z: round(Math.sin(a) * size * 0.7),
        };
    });
}

const cache = new Map<number, TrackDefinition>();
/** Campaign circuit n (0-based): hand-built for 0..4, then generated, cycling the biomes. */
export function circuitFor(n: number): TrackDefinition {
    if (n < TRACKS.length) return TRACKS[n];
    let t = cache.get(n);
    if (!t) cache.set(n, (t = generateCircuit(n * 977 + 13, BIOMES[n % BIOMES.length])));
    return t;
}

/** Craft `i` is unlocked once the pilot holds at least its star requirement. */
export const craftUnlocked = (i: number, totalStars: number) =>
    totalStars >= CRAFT[clamp(i, 0, CRAFT.length - 1)].stars;
