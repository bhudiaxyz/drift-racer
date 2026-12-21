/**
 * VoxelChunk — the streaming terrain: macro-voxel columns meshed through the shared voxel mesher.
 *
 * Purpose
 *   Draws the ground that sim/terrain.ts describes, a chunk at a time around the craft. Every column
 *   is a stack of macro voxels (each split into micro voxels by render/voxel.ts), so the ground has
 *   the same chunky retro grain as the models, with finer columns near the craft and coarser far away.
 *
 * Highlights
 *   - Columns get a skirt down to their lowest neighbour, so slopes are solid, never hollow.
 *   - Colour comes from distance to the road (valley floor to summit), darkening on steep faces, then
 *     a per-biome pattern: neon grid lines (city), lava veins (volcanic), crystals (ice), dune
 *     banding (desert), and for the station trench plates, seams and glowing tier stripes.
 *   - The mesher works from the height grid directly (top and side faces cut into micro tiles), so a
 *     chunk costs milliseconds, not the hundreds a per-voxel mesher would.
 *   - Meshing is spread over frames (`TierSettings.chunkBuilds` per update); `prime` builds the
 *     nearest ring at once for the loading screen.
 *
 * See also: render/chunk-world.ts, sim/terrain.ts, render/palettes.ts, render/view.ts (owner).
 */
import * as THREE from "three";
import { clamp, smooth } from "../lib/math";
import type { TrackDefinition } from "../sim/circuits";
import { TRENCH_TIERS, TRENCH_TIER_WIDTH, TRENCH_WALL_START, type Ground } from "../sim/terrain";
import { voxelHash } from "../sim/hash";
import { ChunkWorld, chunkKey, type ChunkRecord, type LodLevel } from "./chunk-world";
import { LOOKS, shadeHex, type Look } from "./palettes";
import type { TierSettings } from "./tier";
import { SUB } from "./voxel";

const CHUNK = 32;
/** World height of macro cell row 0: every ground height is above it. */
const FLOOR = -24;
const STEP: Record<LodLevel, number> = { 0: 2, 1: 4, 2: 8 };

const lerpHex = (a: number, b: number, k: number) => {
    const ch = (s: number) => Math.round(((a >> s) & 255) * (1 - k) + ((b >> s) & 255) * k) << s;
    return ch(16) | ch(8) | ch(0);
};

interface Column {
    top: number;
    body: number;
    /** HDR multiplier for the top voxel's colour; 0 = lit, plain. */
    glow: number;
    /** A crystal, or other spike, standing on the column: height in cells. */
    spike: number;
}

/** Colour and decoration of the column at world (x, z) with surface `h`, `drop` below its lowest neighbour. */
function column(
    look: Look,
    track: TrackDefinition,
    ground: Ground,
    x: number,
    z: number,
    step: number,
    drop: number
): Column {
    const d = ground.distanceTo(x, z),
        k = smooth(10, 110, d),
        gx = Math.floor(x / step),
        gz = Math.floor(z / step);
    const t = look.terrain;
    let base = k < 0.5 ? lerpHex(t.low, t.mid, k * 2) : lerpHex(t.mid, t.high, (k - 0.5) * 2);
    if (drop >= 1.5) base = lerpHex(base, t.rock, 0.6);
    let tone = 0.9 + 0.2 * voxelHash(gx, 0, gz);
    let glow = 0,
        top = 0,
        spike = 0;
    const accent = look.accent;
    if (track.biome === "station") {
        const plate = ((gx >> 1) + (gz >> 1)) & 1 ? 0.9 : 1.08;
        tone = (0.8 + 0.3 * voxelHash(gx, 3, gz)) * plate * (gz % 8 === 0 ? 0.72 : 1);
        const tier = Math.floor((d - TRENCH_WALL_START) / TRENCH_TIER_WIDTH) + 1;
        const wall = tier >= 1 && tier <= TRENCH_TIERS;
        if (wall && (tier === 2 || tier === 4)) top = accent.colour;
        else if (!wall && (gx % 12 === 0 || gz % 12 === 0)) top = accent.colour;
        glow = top ? accent.glow * (wall ? 0.7 : 0.55) : 0;
        if (!top && voxelHash(gx, 9, gz) > 0.97) ((top = 0xffe9a0), (glow = 1.1));
    } else if (accent.pattern === "grid") {
        if (d > 22 && k < 0.8 && ((gx * step) % 8 < step || (gz * step) % 8 < step))
            ((top = accent.colour), (glow = accent.glow * 0.4));
    } else if (accent.pattern === "veins") {
        if (k < 0.5 && voxelHash(gx >> 1, 5, gz >> 1) > 0.88) ((top = accent.colour), (glow = accent.glow));
    } else if (accent.pattern === "crystals") {
        if (k > 0.3 && voxelHash(gx >> 1, 7, gz >> 1) > 0.95)
            ((top = accent.colour), (glow = accent.glow * 0.8), (spike = 2));
    } else tone *= (Math.floor(z / 6 + x / 18) & 1) === 0 ? 1.06 : 0.94;
    return { top: top || shadeHex(base, tone), body: shadeHex(base, tone * 0.72), glow, spike };
}

/** A growing triangle soup: positions, normals and colours, flat arrays. */
interface Soup {
    pos: number[];
    nrm: number[];
    col: number[];
}
const soup = (): Soup => ({ pos: [], nrm: [], col: [] });

const c3 = new THREE.Color();
/**
 * One face of a column: the parallelogram from corner `o` along edges `u` and `v`, facing `n`, cut into
 * SUB x SUB micro tiles that each get their own shade, the same grain the voxel mesher gives models.
 */
function face(
    set: Soup,
    o: number[],
    u: number[],
    v: number[],
    n: number[],
    colour: number,
    mul: number,
    seed: number
) {
    const S = SUB;
    for (let a = 0; a < S; a++)
        for (let b = 0; b < S; b++) {
            const k = (0.9 + 0.2 * voxelHash(seed + a * 7, a + b, seed * 3 + b * 13)) * mul;
            c3.setHex(colour).multiplyScalar(k);
            const p = (i: number, j: number): number[] => [
                o[0] + (u[0] * i + v[0] * j) / S,
                o[1] + (u[1] * i + v[1] * j) / S,
                o[2] + (u[2] * i + v[2] * j) / S,
            ];
            const q = [p(a, b), p(a + 1, b), p(a + 1, b + 1), p(a, b + 1)];
            // Wind the two triangles so the geometric normal agrees with n.
            const e1 = [q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]],
                e2 = [q[2][0] - q[0][0], q[2][1] - q[0][1], q[2][2] - q[0][2]];
            const dot =
                (e1[1] * e2[2] - e1[2] * e2[1]) * n[0] +
                (e1[2] * e2[0] - e1[0] * e2[2]) * n[1] +
                (e1[0] * e2[1] - e1[1] * e2[0]) * n[2];
            const order = dot >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
            for (const i of order) {
                set.pos.push(q[i][0], q[i][1], q[i][2]);
                set.nrm.push(n[0], n[1], n[2]);
                set.col.push(c3.r, c3.g, c3.b);
            }
        }
}

/** A closed box (top and four sides) of one flat colour: the crystal spikes on ice. */
function box(set: Soup, x: number, y: number, z: number, w: number, h: number, d: number, colour: number, mul: number) {
    c3.setHex(colour).multiplyScalar(mul);
    const quad = (a: number[], b: number[], c: number[], e: number[], n: number[]) => {
        for (const p of [a, b, c, a, c, e]) {
            set.pos.push(p[0], p[1], p[2]);
            set.nrm.push(n[0], n[1], n[2]);
            set.col.push(c3.r, c3.g, c3.b);
        }
    };
    const x1 = x + w,
        y1 = y + h,
        z1 = z + d;
    quad([x, y1, z], [x, y1, z1], [x1, y1, z1], [x1, y1, z], [0, 1, 0]);
    quad([x1, y, z], [x1, y1, z], [x1, y1, z1], [x1, y, z1], [1, 0, 0]);
    quad([x, y, z1], [x, y1, z1], [x, y1, z], [x, y, z], [-1, 0, 0]);
    quad([x, y, z1], [x1, y, z1], [x1, y1, z1], [x, y1, z1], [0, 0, 1]);
    quad([x1, y, z], [x, y, z], [x, y1, z], [x1, y1, z], [0, 0, -1]);
}

function geometryOf(set: Soup): THREE.BufferGeometry | null {
    if (!set.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(set.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(set.nrm, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(set.col, 3));
    g.computeBoundingSphere();
    return g;
}

/**
 * Meshes one chunk's columns straight from the height grid: each column's top, and its sides down to
 * the lower neighbours, as faces of micro tiles. Cost grows with the surface, not the volume, so a
 * chunk takes a few milliseconds.
 */
function meshChunk(rec: ChunkRecord, ground: Ground, look: Look, track: TrackDefinition) {
    const step = STEP[rec.lod],
        n = CHUNK / step,
        x0 = rec.x * CHUNK,
        z0 = rec.z * CHUNK;
    const w = n + 2,
        rows = new Int32Array(w * w);
    // One column of border on every side, so sides see their neighbours across the chunk edge.
    for (let iz = -1; iz <= n; iz++)
        for (let ix = -1; ix <= n; ix++)
            rows[(iz + 1) * w + ix + 1] = Math.round(
                (ground.heightAt(x0 + (ix + 0.5) * step, z0 + (iz + 0.5) * step) - FLOOR) / step
            );
    const at = (ix: number, iz: number) => rows[(iz + 1) * w + ix + 1];
    const lit = soup(),
        glow = soup();
    const half = CHUNK / 2;
    const dirs: [number, number, number[]][] = [
        [1, 0, [1, 0, 0]],
        [-1, 0, [-1, 0, 0]],
        [0, 1, [0, 0, 1]],
        [0, -1, [0, 0, -1]],
    ];
    for (let iz = 0; iz < n; iz++)
        for (let ix = 0; ix < n; ix++) {
            const top = at(ix, iz),
                low = Math.min(at(ix - 1, iz), at(ix + 1, iz), at(ix, iz - 1), at(ix, iz + 1));
            const wx = x0 + (ix + 0.5) * step,
                wz = z0 + (iz + 0.5) * step;
            const col = column(look, track, ground, wx, wz, step, (top - low) * step);
            const lx = ix * step - half,
                lz = iz * step - half,
                yTop = (top + 1) * step;
            const seed = Math.floor(wx / step) * 31 + Math.floor(wz / step) * 17;
            // The top: glowing columns go to the HDR set (they bloom), lit ones to the shaded set.
            if (col.glow) face(glow, [lx, yTop, lz], [step, 0, 0], [0, 0, step], [0, 1, 0], col.top, col.glow, seed);
            else face(lit, [lx, yTop, lz], [step, 0, 0], [0, 0, step], [0, 1, 0], col.top, 1, seed);
            // The sides, wherever a neighbour is lower: one macro cell per row.
            for (const [dx, dz, nrm] of dirs) {
                const nt = at(ix + dx, iz + dz);
                for (let r = nt + 1; r <= top; r++) {
                    const y0 = r * step;
                    const o =
                        dx > 0
                            ? [lx + step, y0, lz]
                            : dx < 0
                              ? [lx, y0, lz]
                              : dz > 0
                                ? [lx, y0, lz + step]
                                : [lx, y0, lz];
                    const u = dx !== 0 ? [0, 0, step] : [step, 0, 0];
                    face(
                        lit,
                        o,
                        u,
                        [0, step, 0],
                        nrm,
                        r === top ? col.top : col.body,
                        r === top ? 0.8 : 1,
                        seed + r * 5
                    );
                }
            }
            if (col.spike)
                box(
                    glow,
                    lx + step * 0.25,
                    yTop,
                    lz + step * 0.25,
                    step * 0.5,
                    col.spike * step,
                    step * 0.5,
                    col.top,
                    col.glow * 0.8
                );
        }
    return { solid: geometryOf(lit), glow: geometryOf(glow) };
}

/** The streaming terrain for one circuit; add `group` to the scene. */
export class TerrainField {
    readonly group = new THREE.Group();
    private readonly world: ChunkWorld;
    private readonly meshes = new Map<string, THREE.Object3D[]>();
    private readonly lit = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
    private readonly glow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    private readonly geometries = new Map<string, THREE.BufferGeometry[]>();
    private readonly look: Look;
    private readonly ground: Ground;
    private readonly track: TrackDefinition;
    private readonly tier: TierSettings;
    private frame = 0;

    constructor(ground: Ground, track: TrackDefinition, tier: TierSettings, shadows: boolean) {
        this.ground = ground;
        this.track = track;
        this.tier = tier;
        this.look = LOOKS[track.biome];
        this.world = new ChunkWorld(CHUNK, tier.chunkRadius, (tier.chunkRadius * 2 + 1) ** 2 + 12);
        this.lit.userData.receive = shadows;
    }

    private build(rec: ChunkRecord) {
        const key = chunkKey(rec.x, rec.z, rec.lod),
            g = meshChunk(rec, this.ground, this.look, this.track),
            parts: THREE.Object3D[] = [],
            geoms: THREE.BufferGeometry[] = [];
        const at = new THREE.Vector3(rec.x * CHUNK + CHUNK / 2, FLOOR, rec.z * CHUNK + CHUNK / 2);
        if (g.solid) {
            const m = new THREE.Mesh(g.solid, this.lit);
            m.receiveShadow = !!this.lit.userData.receive;
            parts.push(m);
            geoms.push(g.solid);
        }
        if (g.glow) {
            parts.push(new THREE.Mesh(g.glow, this.glow));
            geoms.push(g.glow);
        }
        for (const p of parts) {
            p.position.copy(at);
            this.group.add(p);
        }
        this.meshes.set(key, parts);
        this.geometries.set(key, geoms);
    }

    private drop(key: string) {
        for (const p of this.meshes.get(key) ?? []) this.group.remove(p);
        for (const g of this.geometries.get(key) ?? []) g.dispose();
        this.meshes.delete(key);
        this.geometries.delete(key);
    }

    /** Streams chunks around (x, z): meshes the nearest missing ones within the tier's per-frame budget. */
    update(x: number, z: number, budget = this.tier.chunkBuilds) {
        const visible = this.world.update(x, z, ++this.frame);
        for (const key of this.world.evicted) this.drop(key);
        const shown = new Set<string>();
        const missing: { rec: ChunkRecord; d: number }[] = [];
        for (const rec of visible) {
            const key = chunkKey(rec.x, rec.z, rec.lod);
            shown.add(key);
            if (!this.meshes.has(key))
                missing.push({ rec, d: Math.hypot(rec.x * CHUNK + 16 - x, rec.z * CHUNK + 16 - z) });
        }
        missing.sort((a, b) => a.d - b.d);
        for (let i = 0; i < Math.min(budget, missing.length); i++) this.build(missing[i].rec);
        // A coarse chunk stays up until the finer one that replaces it exists, so the ground never has holes.
        for (const [key, parts] of this.meshes) {
            const rec = key.split(":").map(Number);
            const covered =
                shown.has(key) ||
                [0, 1, 2].some(
                    (lod) =>
                        shown.has(chunkKey(rec[1], rec[2], lod as LodLevel)) &&
                        !this.meshes.has(chunkKey(rec[1], rec[2], lod as LodLevel))
                );
            for (const p of parts) p.visible = covered;
        }
        return missing.length;
    }

    /** Builds every chunk in range of (x, z) now (the loading screen); returns how many are loaded. */
    prime(x: number, z: number) {
        let rounds = 0;
        while (this.update(x, z, 12) > 0 && ++rounds < 64);
        return this.loaded;
    }

    /** Loaded chunk count, for tests and the performance overlay. */
    get loaded() {
        return this.meshes.size;
    }

    dispose() {
        for (const key of [...this.meshes.keys()]) this.drop(key);
        this.lit.dispose();
        this.glow.dispose();
    }
}
