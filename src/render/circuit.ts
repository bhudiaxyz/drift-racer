/**
 * Circuit — the static voxel world of one race: road, barriers, pylons, gantry, pads and scenery.
 *
 * Purpose
 *   Builds every fixed object of a circuit from macro-voxel boxes through render/voxel.ts and draws
 *   each repeated shape as one InstancedMesh, so draw calls stay bounded. Only the weapon-pad
 *   crystals animate; `update` rewrites their handful of instance matrices.
 *
 * Highlights
 *   - Road segments are spaced by true 3D arc length (render/frames.ts), so loops have no gaps.
 *   - Barriers sit at the physics wall, so a scraping craft touches what it hits.
 *   - Support pylons run from the road down to the terrain (core/terrain.ts).
 *   - Trees, plants and rocks use render/nature.ts' 6 + 6 + 6 shapes per biome, placed on the
 *     terrain surface, with per-instance tint; landmarks (towers, crystal spires, obsidian,
 *     obelisks) give each world a skyline.
 *
 * See also: render/racer.ts (owner), render/frames.ts, render/palettes.ts, render/nature.ts.
 */
import * as THREE from "three";
import type { RaceState } from "../sim/race";
import type { TrackDefinition } from "../sim/circuits";
import { BOOST_PAD, PAD_LANE_SPAN, REPAIR_LANE, WEAPON_PAD, padLayout, trackProfile } from "../sim/track";
import type { Ground } from "../sim/terrain";
import { rng } from "../lib/math";
import { geo, withDetail, type Box, type Geo } from "./voxel";
import { frameQuaternion, makeFrame, type TrackFrames } from "./frames";
import { LOOKS, NATURE_BIOME, shadeHex, type Look } from "./palettes";
import { natureGeos } from "./nature";
import type { TierSettings } from "./tier";

const V = 12;
/** Meshes large flat pieces at macro detail: micro voxels cost 8x and add nothing to a flat deck. */
const flat = (boxes: Box[], cx: number, cz: number) => withDetail(1, () => geo(boxes, cx, cz));
const SEGMENT = 2.35;
const APRON = 14;
const ROAD_TOP = 7 / V;

const solidMat = (rough = 0.85, metal = 0) =>
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: metal });
const glowMat = () => new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });

export interface Circuit {
    group: THREE.Group;
    /** Animates the weapon-pad crystals and reads which pads are live. */
    update(state: RaceState, time: number): void;
    dispose(): void;
}

/** Builds the circuit's static world for `track`, using `frames`, `ground` and the tier's budgets. */
export function buildCircuit(track: TrackDefinition, frames: TrackFrames, ground: Ground, tier: TierSettings): Circuit {
    const look = LOOKS[track.biome],
        group = new THREE.Group(),
        random = rng(track.seed * 31 + 7),
        frame = makeFrame();
    const owned: { dispose(): void }[] = [];
    const tmpM = new THREE.Matrix4(),
        tmpQ = new THREE.Quaternion(),
        tmpP = new THREE.Vector3(),
        unit = new THREE.Vector3(1, 1, 1),
        tmpS = new THREE.Vector3(),
        tmpC = new THREE.Color();
    const solid = solidMat(),
        metal = solidMat(0.5, 0.4),
        glow = glowMat();
    owned.push(solid, metal, glow);

    /** Adds an instanced pair (lit + glow) for `g`; `fill` writes each instance's matrix. */
    function instanced(
        g: Geo,
        count: number,
        mat: THREE.Material,
        fill: (i: number, m: THREE.Matrix4) => boolean | void,
        shadows = false
    ) {
        if (count <= 0) return null;
        const meshes: THREE.InstancedMesh[] = [];
        for (const [geometry, material] of [
            [g.solid, mat],
            [g.glow, glow],
        ] as const) {
            if (!geometry) continue;
            const mesh = new THREE.InstancedMesh(geometry, material, count);
            mesh.castShadow = shadows && material === mat;
            mesh.receiveShadow = material === mat;
            meshes.push(mesh);
            owned.push(geometry);
        }
        let used = 0;
        for (let i = 0; i < count; i++) {
            if (fill(i, tmpM) === false) continue;
            for (const m of meshes) m.setMatrixAt(used, tmpM);
            used++;
        }
        for (const m of meshes) {
            m.count = used;
            m.instanceMatrix.needsUpdate = true;
            m.frustumCulled = false;
            group.add(m);
        }
        return meshes;
    }
    /** Writes a matrix placing a road-aligned object at lap fraction `u`, `lateral` across, `lift` up. */
    const onRoad = (u: number, lateral: number, lift: number, m: THREE.Matrix4, yaw = 0, scale = 1) => {
        frames.at(u, frame);
        tmpP.copy(frame.p).addScaledVector(frame.r, lateral).addScaledVector(frame.n, lift);
        frameQuaternion(frame, 0, tmpQ);
        if (yaw) tmpQ.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw));
        return m.compose(tmpP, tmpQ, tmpS.setScalar(scale));
    };

    // ---- Road, apron and barriers --------------------------------------------------------------
    const W = Math.round(track.width * V),
        LEN = Math.round(SEGMENT * V),
        TOTAL = W + APRON * 2;
    const [neonL, neonR] = look.neon;
    const roadBoxes: Box[] = [
        [APRON, 0, 0, W, 7, LEN, 0x18263b],
        [0, 0, 0, APRON, 5, LEN, 0x0f1a2c],
        [APRON + W, 0, 0, APRON, 5, LEN, 0x0f1a2c],
        [APRON, 7, 0, 4, 2, LEN, neonL, 1.8],
        [APRON + W - 4, 7, 0, 4, 2, LEN, neonR, 1.8],
        [APRON + W / 2 - 3, 7, 4, 6, 1, 10, 0x9dfcff, 1.5],
        [APRON, 7, 0, W, 1, 1, 0x2c4468],
        // Lane texture: faint dark ticks so speed reads on the surface.
        [APRON + 16, 7, 14, 10, 1, 2, 0x203350],
        [APRON + W - 26, 7, 14, 10, 1, 2, 0x203350],
        // Barrier: rail, neon strip and a post per segment, each side.
        [0, 5, 0, 4, 5, LEN, 0x1a2638],
        [1, 10, 0, 2, 1, LEN, neonL, 2],
        [0, 5, LEN / 2 - 1, 5, 7, 2, 0x0f1826],
        [TOTAL - 4, 5, 0, 4, 5, LEN, 0x1a2638],
        [TOTAL - 3, 10, 0, 2, 1, LEN, neonR, 2],
        [TOTAL - 5, 5, LEN / 2 - 1, 5, 7, 2, 0x0f1826],
    ];
    const roadGeo = flat(roadBoxes, TOTAL / 2, LEN / 2);
    const roadMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.55,
        metalness: 0.35,
        emissive: 0x0c2a48,
        emissiveIntensity: 0.9,
    });
    owned.push(roadMat);
    const segments = Math.ceil(frames.length / SEGMENT),
        segLen = frames.length / segments;
    const roadMeshes = instanced(roadGeo, segments, roadMat, (i, m) => {
        const u = frames.uAtLength((i + 0.5) * segLen);
        onRoad(u, 0, 0, m);
        m.scale(tmpS.set(1, 1, segLen / SEGMENT));
        // compose() already scaled by 1; apply the stretch along the local z axis.
        return true;
    });
    // Alternate segments are a touch darker so the surface streams past.
    roadMeshes?.[0] &&
        (() => {
            for (let i = 0; i < segments; i++) roadMeshes[0].setColorAt(i, tmpC.setScalar(i % 2 ? 0.88 : 1));
            roadMeshes[0].instanceColor!.needsUpdate = true;
        })();

    // ---- Support pylons ------------------------------------------------------------------------
    const column = flat(
        [
            [0, 0, 0, 10, 12, 10, 0x1b2a40],
            [0, 11, 0, 10, 1, 10, neonL, 1.4],
        ],
        5,
        5
    );
    const bracket = flat(
        [
            [0, 0, 0, Math.round(W * 0.8), 4, 10, 0x22344e],
            [0, 0, 0, Math.round(W * 0.8), 1, 10, neonR, 1.2],
        ],
        Math.round(W * 0.4),
        5
    );
    const pylonU: number[] = [];
    for (let k = 3; k < segments; k += 7) {
        const u = frames.uAtLength((k + 0.5) * segLen),
            profile = trackProfile(track, u);
        if (profile.loopAngle > 0 || profile.corkscrewAngle > 0 || profile.jump > 0.02) continue;
        frames.at(u, frame);
        if (frame.p.y - ground.heightAt(frame.p.x, frame.p.z) > 4) pylonU.push(u);
    }
    instanced(column, pylonU.length, metal, (i, m) => {
        frames.at(pylonU[i], frame);
        const top = frame.p.y - 0.2,
            base = ground.heightAt(frame.p.x, frame.p.z),
            yaw = Math.atan2(frame.t.x, frame.t.z);
        tmpQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
        m.compose(tmpP.set(frame.p.x, base, frame.p.z), tmpQ, tmpS.set(1.2, Math.max(0.1, top - base), 1.2));
    });
    instanced(bracket, pylonU.length, metal, (i, m) => {
        frames.at(pylonU[i], frame);
        frameQuaternion(frame, 0, tmpQ);
        m.compose(tmpP.copy(frame.p).addScaledVector(frame.n, -0.33), tmpQ, unit);
    });

    // ---- Start / finish gantry and repair arches ------------------------------------------------
    const span = TOTAL + 36;
    const gantry = flat(
        [
            [0, 0, 0, 8, 64, 8, 0x1a2538],
            [span - 8, 0, 0, 8, 64, 8, 0x1a2538],
            [0, 56, 0, span, 10, 8, 0x16202f],
            [8, 58, 7, span - 16, 3, 1, 0xffffff, 1.4],
            [8, 62, 7, (span - 16) / 2, 3, 1, neonL, 2],
            [8 + (span - 16) / 2, 62, 7, (span - 16) / 2, 3, 1, neonR, 2],
            [8, 66, 0, span - 16, 2, 8, 0x0c141f],
        ],
        span / 2,
        4
    );
    instanced(gantry, 1, metal, (_i, m) => void onRoad(0.0005, 0, -0.2, m));
    const layout = padLayout(track),
        arch = flat(
            [
                [0, 0, 0, 5, 40, 5, 0x1a3a2c],
                [Math.round(W * 0.3), 0, 0, 5, 40, 5, 0x1a3a2c],
                [0, 36, 0, Math.round(W * 0.3) + 5, 5, 5, 0x18382a],
                [0, 38, 1, Math.round(W * 0.3) + 5, 2, 3, 0x40ff9a, 2],
            ],
            Math.round(W * 0.15),
            2
        );
    const archSpan = (REPAIR_LANE + 0.5 * (0.5 - REPAIR_LANE)) * track.width;
    instanced(arch, 2, metal, (i, m) => void onRoad(i ? layout.repair[1] : layout.repair[0], archSpan, 0.1, m));

    // ---- Pads ----------------------------------------------------------------------------------
    const chevron = (z0: number, colour: number): Box[] => {
        const out: Box[] = [];
        for (let j = 0; j < 10; j++) {
            out.push(
                [30 - j * 3 - 3, 1, z0 + 18 - j * 2, 3, 1, 3, colour, 1.9],
                [30 + j * 3, 1, z0 + 18 - j * 2, 3, 1, 3, colour, 1.9]
            );
        }
        return out;
    };
    const boostW = Math.round(BOOST_PAD.halfWidth * 2 * V);
    const boostGeo = flat(
        [
            [0, 0, 0, boostW, 1, 66, 0x3a1c0c],
            ...chevron(2, 0xffa030),
            ...chevron(24, 0xffc860),
            ...chevron(46, 0xffe8a0),
        ].map((b) => (b[0] < boostW ? b : b)) as Box[],
        boostW / 2,
        33
    );
    instanced(boostGeo, layout.boost.length, solid, (i, m) => {
        const pad = layout.boost[i];
        onRoad(pad.u, pad.lane * track.width * PAD_LANE_SPAN, ROAD_TOP + 0.02, m);
    });
    const plateW = Math.round(WEAPON_PAD.halfWidth * 2 * V);
    const plate = flat(
        [
            [0, 0, 0, plateW, 1, plateW, 0x0b2a38],
            [2, 1, 2, plateW - 4, 1, plateW - 4, 0x20e0ff, 1.4],
            [5, 1, 5, plateW - 10, 1, plateW - 10, 0x0b2a38],
        ],
        plateW / 2,
        plateW / 2
    );
    instanced(plate, layout.weapon.length, solid, (i, m) => {
        const pad = layout.weapon[i];
        onRoad(pad.u, pad.lane * track.width * PAD_LANE_SPAN, ROAD_TOP + 0.02, m);
    });
    const crystalGeo = geo(
        [
            [3, 0, 3, 6, 1, 6, 0x66f0ff, 1.6],
            [2, 1, 2, 8, 2, 8, 0x2ad8ff, 1.7],
            [1, 3, 1, 10, 2, 10, 0xaaffff, 2],
            [2, 5, 2, 8, 2, 8, 0x2ad8ff, 1.7],
            [3, 7, 3, 6, 1, 6, 0x66f0ff, 1.6],
        ],
        6,
        6
    );
    const crystals = instanced(crystalGeo, layout.weapon.length, solid, () => true) ?? [];
    const repairLen = Math.ceil(((layout.repair[1] - layout.repair[0]) * (frames.length / 1)) / SEGMENT);
    const repairW = Math.round((0.5 - REPAIR_LANE) * track.width * V * 0.92);
    const slab = flat(
        [
            [0, 0, 0, repairW, 1, LEN - 2, 0x0e3a28],
            [2, 1, 4, repairW - 4, 1, 3, 0x40ff9a, 1.5],
            [repairW / 2 - 3, 1, 12, 6, 1, 14, 0xd8fff0, 1.4],
            [repairW / 2 - 9, 1, 17, 18, 1, 4, 0xd8fff0, 1.4],
        ],
        repairW / 2,
        LEN / 2
    );
    instanced(slab, repairLen, solid, (i, m) => {
        const u = layout.repair[0] + ((i + 0.5) / repairLen) * (layout.repair[1] - layout.repair[0]);
        onRoad(u, (REPAIR_LANE + (0.5 - REPAIR_LANE) * 0.5) * track.width, ROAD_TOP + 0.02, m);
    });

    // ---- Scenery on the terrain ----------------------------------------------------------------
    const share = (n: number, parts: number) => Math.max(1, Math.round((n * tier.flora) / parts));
    const shadowsOn = tier.shadowMap > 0;
    const place = (
        g: Geo,
        count: number,
        minD: number,
        maxD: number,
        minS: number,
        maxS: number,
        sink = 0,
        shadows = false
    ) =>
        instanced(
            g,
            count,
            solid,
            (_i, m) => {
                for (let attempt = 0; attempt < 8; attempt++) {
                    frames.at(random(), frame);
                    const side = random() < 0.5 ? -1 : 1,
                        d = minD + Math.pow(random(), 1.4) * (maxD - minD);
                    const x = frame.p.x + frame.r.x * side * d,
                        z = frame.p.z + frame.r.z * side * d;
                    if (ground.distanceTo(x, z) < minD * 0.8) continue;
                    tmpQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), random() * Math.PI * 2);
                    m.compose(
                        tmpP.set(x, ground.heightAt(x, z) - sink, z),
                        tmpQ,
                        tmpS.setScalar(minS + random() * (maxS - minS))
                    );
                    return true;
                }
                return false;
            },
            shadows
        );
    if (track.biome === "station") {
        // The plateau above the trench: plating hardware and tall structures, in trench-run's greeble vocabulary.
        const set = stationGreebles(look);
        set.forEach((g, i) => place(g.geo, share(g.count, 1), 25, 150, g.min, g.max, 0.2, shadowsOn && i < 2));
    } else {
        const nat = natureGeos(NATURE_BIOME[track.biome], look.rock);
        nat.trees.forEach((g) => place(g, share(46, nat.trees.length), 16, 90, 4, 9, 0.2, shadowsOn));
        nat.flora.forEach((g) => place(g, share(90, nat.flora.length), 11, 60, 1.6, 4.2, 0.1));
        nat.rocks.forEach((g) => place(g, share(60, nat.rocks.length), 12, 100, 2.5, 9, 0.6, shadowsOn));
        place(landmark(track.biome, look), Math.round(34 * tier.flora), 38, 150, 5, 15, 0.5);
    }
    for (const m of group.children)
        if (m instanceof THREE.InstancedMesh && m.material === solid) tintInstances(m, random, tmpC);

    return {
        group,
        update(state, time) {
            const dark = new THREE.Matrix4();
            layout.weapon.forEach((pad, i) => {
                const live = state.padTimers[i] <= 0,
                    bob = 0.95 + Math.sin(time * 2.4 + i) * 0.12;
                onRoad(
                    pad.u,
                    pad.lane * track.width * PAD_LANE_SPAN,
                    ROAD_TOP + bob,
                    tmpM,
                    time * 1.6 + i,
                    live ? 1 : 0.001
                );
                for (const c of crystals) c.setMatrixAt(i, live ? tmpM : dark.makeScale(0.0001, 0.0001, 0.0001));
            });
            for (const c of crystals) c.instanceMatrix.needsUpdate = true;
        },
        dispose() {
            owned.forEach((o) => o.dispose());
            group.clear();
        },
    };
}

/** Tints each instance slightly, so a stand of identical shapes reads as a varied wood. */
function tintInstances(mesh: THREE.InstancedMesh, random: () => number, c: THREE.Color) {
    for (let i = 0; i < mesh.count; i++)
        mesh.setColorAt(i, c.setRGB(0.82 + random() * 0.34, 0.85 + random() * 0.3, 0.82 + random() * 0.34));
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

/** One skyline shape per world: a lit tower, a crystal spire, an obsidian spire or an obelisk. */
function landmark(biome: Exclude<TrackDefinition["biome"], "station">, look: Look): Geo {
    const boxes: Box[] = [];
    if (biome === "city") {
        boxes.push(
            [0, 0, 0, 10, 46, 10, 0x1a2a46],
            [1, 46, 1, 8, 4, 8, 0x22345a],
            [4, 50, 4, 2, 8, 2, look.neon[0], 1.8]
        );
        for (let y = 3; y < 46; y += 4)
            boxes.push(
                [1, y, -0, 8, 1, 1, 0xffd88a, 1.2],
                [1, y, 9, 8, 1, 1, 0x7ce8ff, 1.2],
                [0, y, 1, 1, 1, 8, 0xff8ac8, 1.1],
                [9, y, 1, 1, 1, 8, 0xffd88a, 1.2]
            );
    } else if (biome === "ice") {
        for (let i = 0; i < 9; i++)
            boxes.push([
                i % 2,
                i * 5,
                i % 2,
                10 - i - (i % 2) * 2,
                5,
                10 - i - (i % 2) * 2,
                i % 3 ? 0xa9e6ff : 0xdff8ff,
                i > 4 ? 1.3 : 0,
            ]);
    } else if (biome === "volcanic") {
        for (let i = 0; i < 8; i++) boxes.push([(i % 2) + 1, i * 6, 1, 8 - i, 6, 8 - i, i % 2 ? 0x2a2230 : 0x3a2c3c]);
        boxes.push([4, 48, 3, 2, 4, 2, 0xff6a2a, 2.2], [3, 10, 0, 1, 20, 1, 0xff7a30, 1.8]);
    } else {
        boxes.push(
            [0, 0, 0, 10, 8, 10, shadeHex(look.terrain.mid, 0.8)],
            [2, 8, 2, 6, 34, 6, shadeHex(look.terrain.high, 0.95)],
            [3, 42, 3, 4, 6, 4, shadeHex(look.terrain.high, 1.05)],
            [4, 48, 4, 2, 3, 2, look.accent.colour, 1.8]
        );
    }
    return geo(boxes, 5, 5);
}

/** One station greeble: its voxel model, how many to scatter at full scenery density, and its size range. */
interface Greeble {
    geo: Geo;
    count: number;
    min: number;
    max: number;
}

/** The station's plating hardware: superstructures, masts, dishes, vents, pipes, stacks, fins and sensor blocks. */
function stationGreebles(look: Look): Greeble[] {
    const t = look.terrain,
        dark = shadeHex(t.mid, 0.7),
        mid = t.high,
        lit = look.accent.colour;
    const g = (boxes: Box[], count: number, min: number, max: number, cx = 6, cz = 6): Greeble => ({
        geo: geo(boxes, cx, cz),
        count,
        min,
        max,
    });
    return [
        // Superstructure: stepped tiers with a lit band on top.
        g(
            [
                [0, 0, 0, 12, 10, 12, dark],
                [2, 10, 2, 8, 6, 8, mid],
                [4, 16, 4, 4, 2, 4, dark],
                [5, 18, 5, 2, 1, 2, lit, 2.2],
                [1, 6, 0, 10, 1, 1, lit, 1.4],
                [1, 6, 11, 10, 1, 1, lit, 1.4],
            ],
            22,
            3,
            7
        ),
        // Mast: a thin spar with a crossbar and a lit tip.
        g(
            [
                [3, 0, 3, 4, 2, 4, dark],
                [4, 2, 4, 2, 26, 2, mid],
                [1, 20, 4, 8, 1, 2, dark],
                [4, 28, 4, 2, 1, 2, lit, 2.4],
            ],
            26,
            3,
            6
        ),
        // Dish: a pillar, a wide flat dish and a centre spike.
        g(
            [
                [5, 0, 5, 2, 6, 2, dark],
                [0, 6, 0, 12, 1, 12, mid],
                [1, 7, 1, 10, 1, 10, dark],
                [5, 8, 5, 2, 5, 2, mid],
                [5, 13, 5, 2, 1, 2, lit, 1.8],
            ],
            18,
            2.5,
            5
        ),
        // Vent, pipe, stack, cooling fins and a sensor block with a lit slit: the low plating detail.
        g(
            [
                [0, 0, 0, 8, 1, 5, dark],
                [1, 1, 1, 6, 1, 3, mid],
            ],
            70,
            2,
            4,
            4,
            2
        ),
        g(
            [
                [0, 0, 0, 2, 2, 12, mid],
                [0, 2, 0, 2, 1, 12, dark],
            ],
            60,
            2,
            4,
            1,
            6
        ),
        g(
            [
                [0, 0, 0, 4, 5, 4, mid],
                [1, 5, 1, 2, 1, 2, dark],
                [1, 4, 0, 2, 1, 1, lit, 1.4],
            ],
            50,
            2,
            4,
            2,
            2
        ),
        g(
            [
                [0, 0, 0, 1, 4, 8, mid],
                [3, 0, 0, 1, 4, 8, mid],
                [6, 0, 0, 1, 4, 8, mid],
                [0, 0, 7, 7, 1, 1, dark],
            ],
            40,
            2,
            4,
            3,
            4
        ),
        g(
            [
                [0, 0, 0, 8, 3, 5, dark],
                [2, 3, 2, 4, 1, 1, 0x38e8ff, 1.8],
            ],
            50,
            2,
            4,
            4,
            2
        ),
    ];
}
