/**
 * Hash — a tiny integer-lattice hash, 0..1, for deterministic per-cell variation.
 *
 * Purpose
 *   Pure cousin of render/voxel.ts' voxelHash, so the ground height function (sim/terrain.ts) can
 *   vary plating by cell without importing render code. Same inputs, same value, on every device.
 *
 * See also: sim/terrain.ts, render/voxel-chunk.ts.
 */

/** A deterministic value in [0, 1) for the integer cell (x, y, z). */
export function voxelHash(x: number, y: number, z: number): number {
    let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(z | 0, 2147483647)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
