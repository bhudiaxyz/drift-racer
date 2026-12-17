import * as THREE from "three";
import { geoScaled, type Box } from "../render/voxel";
import { fbm, noise2 } from "../lib/noise";
import { ChunkWorld } from "./chunk-world";
/** Macro-voxel terrain chunk factory; detail is supplied by the shared macro/micro mesher. */
export class VoxelChunkField {
    readonly scheduler = new ChunkWorld(32, 3, 100);
    private meshes = new Map<string, THREE.Group>();
    private pending: string[] = [];
    private queueDirty = false;
    private lastCenter = "";
    private records: ReturnType<ChunkWorld["visible"]> = [];
    private material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
    constructor(
        private parent: THREE.Group,
        private seed: number,
        private palette: number[]
    ) {}
    private create(x: number, z: number, lod: number) {
        const step = lod === 0 ? 2 : lod === 1 ? 4 : 8,
            boxes: Box[] = [];
        const noise = noise2(this.seed);
        for (let ix = 0; ix < 32; ix += step)
            for (let iz = 0; iz < 32; iz += step) {
                const wx = x * 32 + ix,
                    wz = z * 32 + iz;
                const h = Math.max(
                    1,
                    Math.round((2 + Math.abs(fbm(noise, [wx * 0.035, wz * 0.035], { octaves: 3 })) * 7) / step)
                );
                boxes.push([
                    ix / step,
                    0,
                    iz / step,
                    1,
                    h,
                    1,
                    this.palette[
                        Math.abs(Math.floor(fbm(noise, [wx * 0.07, wz * 0.07], { octaves: 2 }) * this.palette.length)) %
                            this.palette.length
                    ],
                ]);
            }
        const g = geoScaled(boxes, 16 / step, 16 / step, step),
            group = new THREE.Group(),
            mesh = new THREE.Mesh(g.solid, this.material);
        mesh.position.set(x * 32, -10, z * 32);
        group.add(mesh);
        return group;
    }
    update(position: THREE.Vector3, frame: number) {
        const cx = Math.floor(position.x / 32),
            cz = Math.floor(position.z / 32),
            center = `${cx}:${cz}`;
        if (center !== this.lastCenter) {
            this.lastCenter = center;
            this.records = this.scheduler.update(position.x, position.z, frame);
            this.queueDirty = true;
        }
        const records = this.records,
            wanted = new Set<string>();
        for (const c of records) {
            const key = `${c.x}:${c.z}:${c.lod}`;
            wanted.add(key);
            if (!this.meshes.has(key) && !this.pending.includes(key)) {
                this.pending.push(key);
                this.queueDirty = true;
            }
        }
        for (const [key, group] of this.meshes)
            if (!wanted.has(key)) {
                this.parent.remove(group);
                group.traverse((o) => {
                    if (o instanceof THREE.Mesh) o.geometry.dispose();
                });
                this.meshes.delete(key);
            }
        // Bound synchronous meshing work to avoid a large first-frame hitch on low-power devices.
        const oldLength = this.pending.length;
        this.pending = this.pending.filter((key) => wanted.has(key));
        if (this.pending.length !== oldLength) this.queueDirty = true;
        if (this.queueDirty)
            this.pending.sort((a, b) => {
                const [ax, az] = a.split(":").map(Number),
                    [bx, bz] = b.split(":").map(Number);
                return (ax - cx) ** 2 + (az - cz) ** 2 - ((bx - cx) ** 2 + (bz - cz) ** 2);
            });
        this.queueDirty = false;
        for (let budget = 0; budget < 2 && this.pending.length; budget++) {
            const key = this.pending.shift()!,
                [x, z, lod] = key.split(":").map(Number) as [number, number, 0 | 1 | 2];
            const group = this.create(x, z, lod);
            this.meshes.set(key, group);
            this.parent.add(group);
        }
        return { ...this.scheduler.stats(), meshed: this.meshes.size, queued: this.pending.length };
    }
    dispose() {
        for (const m of this.meshes.values()) {
            this.parent.remove(m);
            m.traverse((o) => {
                if (o instanceof THREE.Mesh) o.geometry.dispose();
            });
        }
        this.meshes.clear();
        this.pending.length = 0;
        this.records = [];
        this.material.dispose();
        this.scheduler.clear();
    }
}
