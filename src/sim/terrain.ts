/**
 * Terrain — the pure ground height field under and around a circuit.
 *
 * Purpose
 *   One deterministic height function that the voxel chunk mesher and the scenery placement both
 *   sample, so trees, rocks and terrain columns always agree. The ground is carved as a valley that
 *   follows the elevated circuit, then rises into biome-shaped hills and ridges further out.
 *
 * Highlights
 *   - The centreline uses the same Catmull-Rom form as three.js' CatmullRomCurve3 (tension 0.45), so
 *     the ground follows the rendered road without core/ importing three.js.
 *   - Distance and reference height are baked once into coarse grids; `heightAt` is two bilinear
 *     samples plus a little noise, cheap enough to call for every terrain column.
 *   - The road is always at least `ROAD_CLEARANCE` above the ground next to it (checked headless).
 *
 * See also: render/voxel-chunk.ts (consumer), render/circuit.ts (scenery), scripts/check.ts.
 */
import { clamp, lerp, smooth } from "../lib/math";
import { fbm, noise2 } from "../lib/noise";
import { voxelHash } from "./hash";
import type { TrackDefinition } from "./circuits";

/** Height of one wall tier of a station trench (world units), and how many tiers rise to the plateau. */
export const TRENCH_TIER = 2.4;
export const TRENCH_TIERS = 5;
/** Plan distance from the centreline where a station trench's wall begins, and the width of each tier. */
export const TRENCH_WALL_START = 12;
export const TRENCH_TIER_WIDTH = 2;

/** Minimum gap between the road and the ground at the road's edge (world units). */
export const ROAD_CLEARANCE = 6.5;
const TENSION = 0.45;
const PER_SEGMENT = 20;
const CELL = 4;
const MARGIN = 150;
const SIGMA = 46;
/** Terrain amplitude of the outer hills per biome (world units). */
const AMPLITUDE: Record<TrackDefinition["biome"], number> = { city: 16, ice: 30, volcanic: 24, desert: 15, station: 0 };

export interface Centreline {
    x: Float32Array;
    y: Float32Array;
    z: Float32Array;
    count: number;
}

export interface Ground {
    /** Height of the ground surface at a world position. */
    heightAt(x: number, z: number): number;
    /** Distance in the ground plane from a world position to the circuit's centreline. */
    distanceTo(x: number, z: number): number;
    readonly centre: Centreline;
}

/** Evaluates one Catmull-Rom component the way three.js' CubicPoly does (tension form). */
function cubic(p0: number, p1: number, p2: number, p3: number, t: number) {
    const t0 = TENSION * (p2 - p0),
        t1 = TENSION * (p3 - p1);
    const c2 = -3 * p1 + 3 * p2 - 2 * t0 - t1,
        c3 = 2 * p1 - 2 * p2 + t0 + t1;
    return p1 + t0 * t + c2 * t * t + c3 * t * t * t;
}

/** Samples the closed circuit's control polygon into a dense centreline. */
export function sampleCentreline(track: TrackDefinition, perSegment = PER_SEGMENT): Centreline {
    const pts = track.points,
        n = pts.length,
        count = n * perSegment;
    const x = new Float32Array(count),
        y = new Float32Array(count),
        z = new Float32Array(count);
    for (let s = 0; s < n; s++) {
        const a = pts[(s + n - 1) % n],
            b = pts[s],
            c = pts[(s + 1) % n],
            d = pts[(s + 2) % n];
        for (let i = 0; i < perSegment; i++) {
            const t = i / perSegment,
                k = s * perSegment + i;
            x[k] = cubic(a.x, b.x, c.x, d.x, t);
            y[k] = cubic(a.y, b.y, c.y, d.y, t);
            z[k] = cubic(a.z, b.z, c.z, d.z, t);
        }
    }
    return { x, y, z, count };
}

/** Bakes the ground for a circuit: nearest-road distance and reference height grids. */
export function buildGround(track: TrackDefinition): Ground {
    const centre = sampleCentreline(track);
    let minX = Infinity,
        maxX = -Infinity,
        minZ = Infinity,
        maxZ = -Infinity;
    for (let i = 0; i < centre.count; i++) {
        minX = Math.min(minX, centre.x[i]);
        maxX = Math.max(maxX, centre.x[i]);
        minZ = Math.min(minZ, centre.z[i]);
        maxZ = Math.max(maxZ, centre.z[i]);
    }
    minX -= MARGIN;
    minZ -= MARGIN;
    const w = Math.ceil((maxX + MARGIN - minX) / CELL) + 1,
        h = Math.ceil((maxZ + MARGIN - minZ) / CELL) + 1;
    const dist = new Float32Array(w * h),
        nearY = new Float32Array(w * h),
        avgY = new Float32Array(w * h);
    // Every second centreline sample is plenty for a 4-unit grid.
    const stride = 2,
        inv = 1 / (2 * SIGMA * SIGMA);
    for (let gz = 0; gz < h; gz++)
        for (let gx = 0; gx < w; gx++) {
            const px = minX + gx * CELL,
                pz = minZ + gz * CELL;
            let best = Infinity,
                by = 0,
                sw = 0,
                sy = 0;
            for (let i = 0; i < centre.count; i += stride) {
                const dx = px - centre.x[i],
                    dz = pz - centre.z[i],
                    d2 = dx * dx + dz * dz;
                if (d2 < best) {
                    best = d2;
                    by = centre.y[i];
                }
                const wt = Math.exp(-d2 * inv);
                sw += wt;
                sy += wt * centre.y[i];
            }
            const k = gz * w + gx,
                reach = Math.sqrt(best) + 5;
            // The lowest road height within reach: on a steep grade the nearest sample alone would let the ground clip the road.
            let low = by;
            for (let i = 0; i < centre.count; i += stride) {
                const dx = px - centre.x[i],
                    dz = pz - centre.z[i];
                if (dx * dx + dz * dz < reach * reach && centre.y[i] < low) low = centre.y[i];
            }
            dist[k] = Math.sqrt(best);
            nearY[k] = low;
            avgY[k] = sw > 1e-9 ? sy / sw : by;
        }
    const sample = (grid: Float32Array, x: number, z: number) => {
        const fx = clamp((x - minX) / CELL, 0, w - 1.001),
            fz = clamp((z - minZ) / CELL, 0, h - 1.001);
        const ix = Math.floor(fx),
            iz = Math.floor(fz),
            tx = fx - ix,
            tz = fz - iz,
            k = iz * w + ix;
        return lerp(lerp(grid[k], grid[k + 1], tx), lerp(grid[k + w], grid[k + w + 1], tx), tz);
    };
    const noise = noise2(track.seed * 13 + 5),
        amp = AMPLITUDE[track.biome];
    return {
        centre,
        distanceTo: (x, z) => sample(dist, x, z),
        heightAt(x, z) {
            const d = sample(dist, x, z);
            // Near the road follow its own height; far away follow the circuit's smoothed average.
            const ref = lerp(sample(nearY, x, z), sample(avgY, x, z), smooth(10, 55, d));
            if (track.biome === "station") {
                // A trench cut into plated ground: a floor under the road, stepped walls, then a plateau of panels.
                const tier = clamp(Math.floor((d - TRENCH_WALL_START) / TRENCH_TIER_WIDTH) + 1, 0, TRENCH_TIERS);
                const panel =
                    d > TRENCH_WALL_START + TRENCH_TIERS * TRENCH_TIER_WIDTH
                        ? Math.floor(voxelHash(Math.floor(x / 4), 0, Math.floor(z / 4)) * 3) * 0.4
                        : 0;
                return ref - ROAD_CLEARANCE - 3 + tier * TRENCH_TIER + panel;
            }
            const ridge = 1 - Math.abs(fbm(noise, [x * 0.018, z * 0.018], { octaves: 3 }));
            const detail = fbm(noise, [x * 0.09, z * 0.09], { octaves: 2 });
            const outer = smooth(14, 78, d);
            // The extra 3 units absorb grid-sampling error on steep road sections and the noise peaks.
            return ref - ROAD_CLEARANCE - 3 + detail * 1.4 + outer * (3 + amp * ridge * ridge);
        },
    };
}
