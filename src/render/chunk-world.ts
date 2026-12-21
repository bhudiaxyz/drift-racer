/**
 * ChunkWorld — which terrain chunks are resident and at what level of detail around the craft.
 *
 * Purpose
 *   A tiny scheduler: given the craft position it keeps a bounded set of 32-unit chunks, nearer
 *   ones finer, and evicts the least recently seen. render/voxel-chunk.ts turns the records into
 *   meshes and disposes the ones reported in `evicted`.
 *
 * Highlights
 *   - Pure (no three.js), so scripts/check.ts checks residency stays bounded.
 *   - A chunk's key includes its LOD: crossing a LOD boundary is a new chunk, the old one ages out.
 *
 * See also: render/voxel-chunk.ts, render/tier.ts (chunkRadius).
 */
export type LodLevel = 0 | 1 | 2;
export interface ChunkKey {
    x: number;
    z: number;
    lod: LodLevel;
}
export interface ChunkRecord extends ChunkKey {
    lastSeen: number;
    visible: boolean;
}

/** The map key of a chunk. */
export const chunkKey = (x: number, z: number, lod: LodLevel) => `${lod}:${x}:${z}`;

export class ChunkWorld {
    private readonly chunks = new Map<string, ChunkRecord>();
    readonly chunkSize: number;
    readonly radius: number;
    readonly maxResident: number;
    /** Keys evicted by the last `update`; the owner disposes their meshes. */
    evicted: string[] = [];

    constructor(chunkSize = 32, radius = 5, maxResident = 180) {
        this.chunkSize = chunkSize;
        this.radius = radius;
        this.maxResident = maxResident;
    }

    /** Marks the chunks around (x, z) visible (finer when nearer), evicts the stalest over the limit, and returns the visible ones. */
    update(x: number, z: number, frame: number): ChunkRecord[] {
        const cx = Math.floor(x / this.chunkSize),
            cz = Math.floor(z / this.chunkSize);
        this.evicted = [];
        for (let dz = -this.radius; dz <= this.radius; dz++)
            for (let dx = -this.radius; dx <= this.radius; dx++) {
                const distance = Math.hypot(dx, dz);
                if (distance > this.radius) continue;
                const lod: LodLevel = distance < 1.8 ? 0 : distance < 3.4 ? 1 : 2,
                    key = chunkKey(cx + dx, cz + dz, lod);
                let c = this.chunks.get(key);
                if (!c) this.chunks.set(key, (c = { x: cx + dx, z: cz + dz, lod, lastSeen: frame, visible: true }));
                c.lastSeen = frame;
                c.visible = true;
            }
        for (const c of this.chunks.values()) if (c.lastSeen !== frame) c.visible = false;
        if (this.chunks.size > this.maxResident) {
            const stale = [...this.chunks.entries()]
                .filter(([, c]) => !c.visible)
                .sort((a, b) => a[1].lastSeen - b[1].lastSeen);
            for (const [key] of stale) {
                if (this.chunks.size <= this.maxResident) break;
                this.chunks.delete(key);
                this.evicted.push(key);
            }
        }
        return this.visible();
    }

    /** The chunks currently around the craft. */
    visible(): ChunkRecord[] {
        return [...this.chunks.values()].filter((c) => c.visible);
    }

    /** Resident and visible chunk counts. */
    stats() {
        return { resident: this.chunks.size, visible: this.visible().length };
    }

    /** Forgets every chunk. */
    clear() {
        this.chunks.clear();
        this.evicted = [];
    }
}
