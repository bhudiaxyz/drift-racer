/**
 * Craft — the voxel hovercraft models: four silhouettes, airbrake flaps and engine ports.
 *
 * Purpose
 *   Builds a craft as macro voxels meshed through render/voxel.ts, so every craft shares the
 *   world's macro / micro look. Each craft id has its own wings, fins and spoiler; the colour is
 *   the pilot's livery.
 *
 * Highlights
 *   - The model is built nose toward -z and turned half a circle inside, so the craft group's +z
 *     is the direction of travel (the pose code relies on it).
 *   - Two flaps on the hull sides lift as the airbrake bites; `ports` are the engine exhausts in the
 *     craft group's space, for particles.
 *   - `ghost` builds the same craft as a faint translucent shell for the Time Trial ghost.
 *
 * See also: render/view.ts (owner, pose and effects), sim/circuits.ts (CRAFT).
 */
import * as THREE from "three";
import { geo, type Box } from "./voxel";
import { shadeHex } from "./palettes";

/** Overall scale: the hull is about three world units wide on a thirteen-wide road. */
const SCALE = 1.6;

export interface Craft {
    /** Placed and oriented by the view: +z is forward, +y is up the road normal. */
    group: THREE.Group;
    /** Left and right airbrake flaps; rotate about z to open. */
    flaps: [THREE.Object3D, THREE.Object3D];
    /** Engine exhaust positions in `group` space. */
    ports: THREE.Vector3[];
    dispose(): void;
}

const ACCENT: Record<string, number> = { vanta: 0x79f7ff, nyx: 0xff75b1, ion: 0xb0a4ff, solace: 0xffd27a };
const WING: Record<string, number> = { vanta: 9, nyx: 10, ion: 13, solace: 12 };
const DARK = 0x2a4666;

function hullBoxes(colour: number, id: string): Box[] {
    const c = colour,
        wing = WING[id] ?? 9,
        accent = ACCENT[id] ?? 0x79f7ff;
    const boxes: Box[] = [
        // Broad stepped hull and tapered nose.
        [4, 2, 4, 16, 3, 10, shadeHex(c, 0.55)],
        [6, 4, 5, 12, 3, 8, c],
        [8, 6, 6, 8, 2, 6, 0xc9fbff],
        [10, 7, 2, 4, 2, 5, 0xdffcff],
        [11, 5, 0, 2, 2, 5, accent, 1.5],
        // Lifting foils, stepped wing tips and underside stabilisers.
        [0, 1, 5, wing, 2, 8, c],
        [24 - wing, 1, 5, wing, 2, 8, c],
        [0, 0, 6, 5, 1, 6, DARK],
        [19, 0, 6, 5, 1, 6, DARK],
        [1, 2, 4, 4, 1, 10, accent, 1.2],
        [19, 2, 4, 4, 1, 10, accent, 1.2],
        // Twin rear nacelles, a centre engine, and their luminous ports.
        [3, 1, 13, 5, 3, 5, 0x102238],
        [16, 1, 13, 5, 3, 5, 0x102238],
        [4, 2, 17, 3, 2, 2, accent, 2],
        [17, 2, 17, 3, 2, 2, accent, 2],
        [10, 1, 14, 4, 2, 5, 0x102238],
        [11, 3, 15, 2, 1, 4, 0x00eaff, 2],
        // Armour, cockpit, telemetry strip, and the hover plate that lights the road beneath.
        [8, 8, 6, 8, 1, 4, DARK],
        [9, 8, 6, 6, 2, 3, 0x9beeff, 1.1],
        [5, 5, 3, 3, 2, 2, accent, 1.3],
        [16, 5, 3, 3, 2, 2, accent, 1.3],
        [7, 3, 0, 10, 1, 2, 0x25eaff, 1.6],
        [8, 0, 5, 8, 1, 9, accent, 1.2],
    ];
    if (id === "nyx")
        boxes.push(
            [3, 3, 15, 1, 5, 3, accent, 1.2],
            [20, 3, 15, 1, 5, 3, accent, 1.2],
            [2, 4, 16, 3, 1, 2, c],
            [19, 4, 16, 3, 1, 2, c]
        );
    else if (id === "ion")
        boxes.push(
            [2, 2, 2, 6, 1, 3, c],
            [16, 2, 2, 6, 1, 3, c],
            [0, 2, 8, 2, 3, 6, accent, 1.1],
            [22, 2, 8, 2, 3, 6, accent, 1.1]
        );
    else if (id === "solace")
        boxes.push(
            [4, 6, 16, 16, 1, 3, DARK],
            [4, 3, 16, 1, 4, 3, c],
            [19, 3, 16, 1, 4, 3, c],
            [5, 6, 16, 14, 1, 1, accent, 1.5]
        );
    else boxes.push([11, 9, 8, 2, 2, 6, accent, 1.4], [11, 4, 3, 2, 1, 2, c]);
    return boxes;
}

/** Builds the craft `id` in livery `colour`; `ghost` makes a translucent, unlit-looking shell. */
export function buildCraft(colour: number, id: string, ghost = false): Craft {
    const group = new THREE.Group(),
        model = new THREE.Group(),
        owned: { dispose(): void }[] = [];
    const body = geo(hullBoxes(colour, id), 12, 8);
    owned.push(body.solid);
    // A little self-illumination keeps the craft readable on the darkest worlds.
    const solidMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        metalness: 0.45,
        roughness: 0.35,
        emissive: 0x1d3556,
        emissiveIntensity: 0.9,
        transparent: ghost,
        opacity: ghost ? 0.22 : 1,
        depthWrite: !ghost,
    });
    const glowMat = new THREE.MeshBasicMaterial({
        vertexColors: true,
        toneMapped: false,
        transparent: ghost,
        opacity: ghost ? 0.3 : 1,
        depthWrite: !ghost,
    });
    owned.push(solidMat, glowMat);
    const solid = new THREE.Mesh(body.solid, solidMat);
    solid.castShadow = !ghost;
    model.add(solid);
    if (body.glow) {
        owned.push(body.glow);
        model.add(new THREE.Mesh(body.glow, glowMat));
    }
    // The model's nose is at -z; turn it so the group's +z is the direction of travel.
    model.rotation.y = Math.PI;
    model.scale.setScalar(SCALE);
    group.add(model);
    // Airbrake flaps on the hull sides: pivots at the hull edge, hinged along the craft's length.
    const flapGeo = geo(
        [
            [0, 0, 0, 1, 5, 9, DARK],
            [0, 5, 0, 1, 1, 9, ACCENT[id] ?? 0x79f7ff, 1.6],
        ],
        0,
        4.5
    );
    owned.push(flapGeo.solid);
    if (flapGeo.glow) owned.push(flapGeo.glow);
    const makeFlap = (side: number) => {
        const pivot = new THREE.Group();
        pivot.position.set(side * 0.74 * SCALE, 0.2 * SCALE, 0.08 * SCALE);
        pivot.scale.set(side * SCALE, SCALE, SCALE);
        pivot.add(new THREE.Mesh(flapGeo.solid, solidMat));
        if (flapGeo.glow) pivot.add(new THREE.Mesh(flapGeo.glow, glowMat));
        group.add(pivot);
        return pivot;
    };
    const flaps: [THREE.Object3D, THREE.Object3D] = [makeFlap(-1), makeFlap(1)];
    const ports = [
        new THREE.Vector3(-0.54, 0.25, -0.88),
        new THREE.Vector3(0.54, 0.25, -0.88),
        new THREE.Vector3(0, 0.3, -0.85),
    ].map((v) => v.multiplyScalar(SCALE));
    return {
        group,
        flaps,
        ports,
        dispose() {
            owned.forEach((o) => o.dispose());
        },
    };
}
