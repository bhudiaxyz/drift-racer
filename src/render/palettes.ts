/**
 * Palettes — the look of each circuit: sky, fog, light, terrain colours, weather and neon accents.
 *
 * Purpose
 *   Keeps colour and atmosphere out of the rendering code, so a circuit's whole mood (a neon
 *   night city, a cold dawn ridge, a smouldering ash field, a sun-baked basin) is tuned in one
 *   place. Colours shared with models come from lib/colors.ts.
 *
 * Highlights
 *   - `NATURE_BIOME` maps each circuit's biome onto the four plant / rock sets in render/nature.ts.
 *   - Terrain `glow` values are HDR (above 1) so lava veins, ice crystals and neon grid lines bloom.
 *
 * See also: render/racer.ts, render/voxel-chunk.ts, render/nature.ts, render/weather.ts.
 */
import type { TrackBiome } from "../sim/circuits";

/** The plant and rock sets in render/nature.ts. */
export type Biome = "meadow" | "dunes" | "frost" | "ember";
/** Plant and rock set per biome; the station has none (it carries greebles instead, render/circuit.ts). */
export const NATURE_BIOME: Record<Exclude<TrackBiome, "station">, Biome> = {
    city: "meadow",
    ice: "frost",
    volcanic: "ember",
    desert: "dunes",
};
export type WeatherKind = "rain" | "snow" | "ash" | "sand";

export interface Look {
    skyTop: number;
    skyHorizon: number;
    fog: number;
    fogDensity: number;
    hemiSky: number;
    hemiGround: number;
    hemiIntensity: number;
    sun: number;
    sunIntensity: number;
    sunDir: [number, number, number];
    exposure: number;
    /** Terrain colours: valley floor, slopes, summits, exposed rock. */
    terrain: { low: number; mid: number; high: number; rock: number };
    /** Terrain accent: a glowing colour dotted into the surface (grid lines, lava, ice, embers). */
    accent: { colour: number; glow: number; pattern: "grid" | "veins" | "crystals" | "none" };
    /** Barrier neon on the left and right of the road. */
    neon: [number, number];
    /** A large voxel sun or moon in the sky and its edge in macro voxels. */
    orb: { colour: number; glow: number; radius: number };
    stars: boolean;
    weather: { kind: WeatherKind; colour: number; glow?: number; amount: number; wind: [number, number] } | null;
    cloud: { lit: number; shade: number; opacity: number } | null;
    /** Open space: the sky shows a nebula and a voxel planet instead of a day or night sky. */
    space: { nebA: number; nebB: number; star: number; planet: number; ring: number } | null;
    /** Boulder colour for nature.ts. */
    rock: number;
}

export const LOOKS: Record<TrackBiome, Look> = {
    city: {
        skyTop: 0x050a1c,
        skyHorizon: 0x2a1f5c,
        fog: 0x141a3c,
        fogDensity: 0.003,
        hemiSky: 0x6aa8ff,
        hemiGround: 0x1c1440,
        hemiIntensity: 1.0,
        sun: 0xb6d6ff,
        sunIntensity: 1.5,
        sunDir: [-0.5, 0.8, -0.3],
        exposure: 1.0,
        terrain: { low: 0x13304a, mid: 0x1c4a63, high: 0x2b6f7c, rock: 0x3a4a68 },
        accent: { colour: 0x20e0ff, glow: 1.6, pattern: "grid" },
        neon: [0x00dfff, 0xff3e9c],
        orb: { colour: 0xdbe8ff, glow: 1.3, radius: 9 },
        stars: true,
        weather: { kind: "rain", colour: 0x9ab4d0, amount: 0.55, wind: [1, 0.2] },
        cloud: { lit: 0x6a5fa8, shade: 0x1f1b4a, opacity: 0.8 },
        space: null,
        rock: 0x4a5878,
    },
    ice: {
        skyTop: 0x2c5f94,
        skyHorizon: 0xd6ecff,
        fog: 0xa9cfe6,
        fogDensity: 0.0032,
        hemiSky: 0xcfe9ff,
        hemiGround: 0x5d7c9c,
        hemiIntensity: 2.4,
        sun: 0xfff1dc,
        sunIntensity: 3.4,
        sunDir: [-0.7, 0.5, -0.4],
        exposure: 1.05,
        terrain: { low: 0x3d6f91, mid: 0xa9d5e6, high: 0xf2fbff, rock: 0x6b87a4 },
        accent: { colour: 0x8ff3ff, glow: 1.4, pattern: "crystals" },
        neon: [0x6ff2ff, 0xb48cff],
        orb: { colour: 0xfff4d6, glow: 1.25, radius: 7 },
        stars: false,
        weather: { kind: "snow", colour: 0xf4fbff, amount: 0.8, wind: [0.8, 0.3] },
        cloud: { lit: 0xffffff, shade: 0xaec6dc, opacity: 0.92 },
        space: null,
        rock: 0x7890aa,
    },
    volcanic: {
        skyTop: 0x1b0a12,
        skyHorizon: 0x7a2a1c,
        fog: 0x3a1618,
        fogDensity: 0.0036,
        hemiSky: 0xff9a68,
        hemiGround: 0x2a0f12,
        hemiIntensity: 1.7,
        sun: 0xff8a4a,
        sunIntensity: 3.0,
        sunDir: [0.6, 0.45, -0.5],
        exposure: 1.18,
        terrain: { low: 0x2a1a20, mid: 0x4a2a2c, high: 0x7a4638, rock: 0x3a2e36 },
        accent: { colour: 0xff6a2a, glow: 2.0, pattern: "veins" },
        neon: [0xff8a2a, 0xffd25a],
        orb: { colour: 0xff5a2a, glow: 1.5, radius: 11 },
        stars: true,
        weather: { kind: "ash", colour: 0x6a5a60, glow: 0xff7a30, amount: 0.7, wind: [0.6, -0.5] },
        cloud: { lit: 0x8a5a58, shade: 0x2a1618, opacity: 0.85 },
        space: null,
        rock: 0x4a3a44,
    },
    desert: {
        skyTop: 0x2f6fb5,
        skyHorizon: 0xffd9a0,
        fog: 0xe8b98a,
        fogDensity: 0.003,
        hemiSky: 0xbfe0ff,
        hemiGround: 0x8a5a38,
        hemiIntensity: 2.3,
        sun: 0xffe2b0,
        sunIntensity: 3.6,
        sunDir: [0.5, 0.7, -0.3],
        exposure: 1.08,
        terrain: { low: 0xb4743c, mid: 0xdca25a, high: 0xf0c67a, rock: 0x9a5a38 },
        accent: { colour: 0xffd25a, glow: 1.2, pattern: "none" },
        neon: [0xffb43a, 0x3affd0],
        orb: { colour: 0xfff0b0, glow: 1.3, radius: 10 },
        stars: false,
        weather: { kind: "sand", colour: 0xe8c48a, amount: 0.6, wind: [1, 0.4] },
        cloud: { lit: 0xfff1d8, shade: 0xd8a888, opacity: 0.85 },
        space: null,
        rock: 0xa86a42,
    },
    station: {
        skyTop: 0x02030a,
        skyHorizon: 0x141a38,
        fog: 0x0e1426,
        fogDensity: 0.0034,
        hemiSky: 0x8fb4ff,
        hemiGround: 0x141a2c,
        hemiIntensity: 1.7,
        sun: 0xffe6b8,
        sunIntensity: 3.3,
        sunDir: [0.6, 0.5, -0.4],
        exposure: 1.15,
        terrain: { low: 0x1a2130, mid: 0x2c394f, high: 0x455672, rock: 0x39455c },
        accent: { colour: 0xffc83a, glow: 1.9, pattern: "grid" },
        neon: [0xffc83a, 0x38e8ff],
        orb: { colour: 0xfff0c8, glow: 1.4, radius: 8 },
        stars: true,
        weather: null,
        cloud: null,
        space: { nebA: 0x6a3fd0, nebB: 0x1f9ad8, star: 0xd8e6ff, planet: 0x4a78c8, ring: 0xd8b88a },
        rock: 0x39455c,
    },
};

/** Lightens or darkens an RGB color by scaling its channels. */
export function shadeHex(c: number, k: number) {
    const ch = (s: number) => Math.min(255, Math.round(((c >> s) & 255) * k)) << s;
    return ch(16) | ch(8) | ch(0);
}

/** A colour as a CSS hex string. */
export const cssHex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;
