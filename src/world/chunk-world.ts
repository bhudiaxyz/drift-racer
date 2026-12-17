/** Lightweight macro-voxel chunk scheduler. Geometry remains delegated to the shared voxel mesher. */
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
const keyOf = (x: number, z: number, lod: LodLevel) => `${lod}:${x}:${z}`;
export class ChunkWorld {
    private chunks = new Map<string, ChunkRecord>();
    readonly chunkSize: number;
    readonly radius: number;
    readonly maxResident: number;
    constructor(chunkSize = 32, radius = 5, maxResident = 180) {
        this.chunkSize = chunkSize;
        this.radius = radius;
        this.maxResident = maxResident;
    }
    update(x: number, z: number, frame: number) {
        const cx = Math.floor(x / this.chunkSize),
            cz = Math.floor(z / this.chunkSize);
        for (let dz = -this.radius; dz <= this.radius; dz++)
            for (let dx = -this.radius; dx <= this.radius; dx++) {
                const distance = Math.hypot(dx, dz);
                if (distance > this.radius) continue;
                const lod: LodLevel = distance < 1.8 ? 0 : distance < 3.4 ? 1 : 2,
                    k = keyOf(cx + dx, cz + dz, lod);
                let c = this.chunks.get(k);
                if (!c) {
                    c = { x: cx + dx, z: cz + dz, lod, lastSeen: frame, visible: true };
                    this.chunks.set(k, c);
                }
                c.lastSeen = frame;
                c.visible = true;
            }
        for (const c of this.chunks.values()) if (c.lastSeen !== frame) c.visible = false;
        if (this.chunks.size > this.maxResident) {
            const stale = [...this.chunks.entries()]
                .filter(([, c]) => !c.visible)
                .sort((a, b) => a[1].lastSeen - b[1].lastSeen);
            while (this.chunks.size > this.maxResident && stale.length) this.chunks.delete(stale.shift()![0]);
        }
        return this.visible();
    }
    visible() {
        return [...this.chunks.values()].filter((c) => c.visible);
    }
    stats() {
        return { resident: this.chunks.size, visible: this.visible().length };
    }
    clear() {
        this.chunks.clear();
    }
}
