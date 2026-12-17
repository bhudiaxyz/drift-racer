/** Three.js voxel race world. The shared macro/micro mesher is used for the track, craft and scenery. */
import * as THREE from "three";
import { geo, setVoxelDetail } from "./voxel";
import { type TrackDefinition, type Racer, type RaceState, type CraftDefinition } from "../core/race";
import { fbm, noise2 } from "../lib/noise";
import { rng } from "../lib/math";
import { trackProfile } from "../core/track-engineering";
import { VoxelChunkField } from "../world/voxel-chunk";
import type { Projectile } from "../core/race";

const profileJump = (track: TrackDefinition, u: number) => trackProfile(track, u).jump;
const clampLean = (velocity: number, negative: number, positive: number) =>
    Math.max(negative, Math.min(positive, -velocity * 0.018));

export class RaceView {
    readonly scene = new THREE.Scene();
    readonly camera = new THREE.PerspectiveCamera(66, 1, 0.1, 1600);
    readonly renderer: THREE.WebGLRenderer;
    readonly curve: THREE.CatmullRomCurve3;
    readonly track: TrackDefinition;
    readonly player = new THREE.Group();
    readonly rivals: THREE.Group[] = [];
    readonly clock = new THREE.Clock();
    private world = new THREE.Group();
    private exhaust: THREE.PointLight;
    private exhaustTrail: THREE.Points;
    private elapsed = 0;
    private terrain: VoxelChunkField;
    private projectileMeshes = new Map<number, THREE.Mesh>();
    private frame = 0;
    private cameraMode: "chase" | "cockpit" | "cinematic" = "chase";
    private ghost: THREE.Group | null = null;
    private ghostSamples: { t: number; progress: number; lateral: number }[] = [];
    private impactFx: { mesh: THREE.Mesh; age: number; life: number }[] = [];
    private frameTimes: number[] = [];
    private lastQualityCheck = 0;
    private resizeObserver: ResizeObserver | null = null;
    private readonly maxPixelRatio = Math.min(devicePixelRatio, 1.5);
    private readonly minPixelRatio = Math.min(0.75, this.maxPixelRatio);

    constructor(canvas: HTMLCanvasElement, track: TrackDefinition, craft: CraftDefinition) {
        this.track = track;
        setVoxelDetail(2);
        this.curve = new THREE.CatmullRomCurve3(
            track.points.map((p) => new THREE.Vector3(p.x, p.y, p.z)),
            true,
            "catmullrom",
            0.45
        );
        const compact = matchMedia("(max-width: 800px), (pointer: coarse)").matches;
        this.renderer = new THREE.WebGLRenderer({
            canvas,
            antialias: !compact,
            alpha: false,
            powerPreference: "high-performance",
        });
        this.renderer.setPixelRatio(this.maxPixelRatio);
        this.renderer.shadowMap.enabled = !compact;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.25;
        this.scene.background = new THREE.Color(0x07101f);
        this.scene.fog = new THREE.FogExp2(0x101b36, 0.0027);
        this.scene.add(this.world);
        this.buildWorld();
        const palette =
            track.biome === "ice"
                ? [0x284e70, 0x6597ad, 0xa8d5df]
                : track.biome === "volcanic"
                  ? [0x3d2834, 0x754039, 0xb65d35]
                  : [0x172d49, 0x24516b, 0x16727c];
        this.terrain = new VoxelChunkField(this.world, track.seed, palette);
        this.buildCraft(this.player, craft.colour, craft.id);
        this.scene.add(this.player);
        this.ghost = new THREE.Group();
        this.buildCraft(this.ghost, 0x79f7ff, craft.id);
        this.ghost.traverse((o) => {
            if (o instanceof THREE.Mesh) {
                const mats = Array.isArray(o.material) ? o.material : [o.material];
                for (const m of mats) {
                    m.transparent = true;
                    m.opacity = 0.22;
                    m.depthWrite = false;
                }
            }
        });
        this.ghost.visible = false;
        this.scene.add(this.ghost);
        this.exhaust = new THREE.PointLight(0x23dfff, 18, 15, 2);
        this.exhaust.position.set(0, 0.1, 1.2);
        this.player.add(this.exhaust);
        const trailGeometry = new THREE.BufferGeometry();
        trailGeometry.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(36 * 3), 3));
        this.exhaustTrail = new THREE.Points(
            trailGeometry,
            new THREE.PointsMaterial({
                color: 0x42eaff,
                size: 2.4,
                transparent: true,
                opacity: 0.42,
                depthWrite: false,
                sizeAttenuation: false,
            })
        );
        this.scene.add(this.exhaustTrail);
        for (let i = 0; i < 5; i++) {
            const craft = new THREE.Group();
            const rivalCraft = (["nyx", "ion", "solace", "vanta"] as const)[i % 4];
            this.buildCraft(craft, [0xff5b9b, 0xffc15c, 0x8c7dff, 0x7ce8c4, 0xff754d][i], rivalCraft);
            this.scene.add(craft);
            this.rivals.push(craft);
        }
        const hemi = new THREE.HemisphereLight(0x9bdfff, 0x17142f, 2.1);
        this.scene.add(hemi);
        const sun = new THREE.DirectionalLight(0xc4e9ff, 3.2);
        sun.position.set(-80, 130, -40);
        sun.castShadow = true;
        sun.shadow.mapSize.set(1024, 1024);
        this.scene.add(sun);
        const fill = new THREE.PointLight(0x9a38ff, 70, 240);
        fill.position.set(0, 28, -80);
        this.scene.add(fill);
        this.resize();
        window.addEventListener("resize", this.resize);
        if (typeof ResizeObserver !== "undefined") {
            this.resizeObserver = new ResizeObserver(this.resize);
            this.resizeObserver.observe(canvas);
        }
    }

    private resize = () => {
        const w = this.renderer.domElement.clientWidth,
            h = this.renderer.domElement.clientHeight;
        if (!w || !h) return;
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h, false);
    };

    private pointAt(u: number) {
        const t = ((u % 1) + 1) % 1,
            point = this.curve.getPointAt(t),
            baseTangent = this.curve.getTangentAt(t),
            profile = trackProfile(this.track, t);
        const forward = new THREE.Vector3(baseTangent.x, 0, baseTangent.z).normalize(),
            right = new THREE.Vector3(forward.z, 0, -forward.x).normalize(),
            up = new THREE.Vector3(0, 1, 0);
        // Keep the loop frame tied to the underlying course direction so it remains stable at the vertical apex.
        if (profile.loopAngle > 0) {
            const radius = 8.5,
                angle = profile.loopAngle;
            point.addScaledVector(forward, radius * Math.sin(angle));
            point.addScaledVector(up, radius * (1 - Math.cos(angle)));
        }
        if (profile.corkscrewAngle > 0) point.addScaledVector(right, Math.sin(profile.corkscrewAngle) * 0.65);
        point.addScaledVector(up, profile.jump * 5);
        return point;
    }
    private rightAt(u: number) {
        const t = ((u % 1) + 1) % 1,
            base = this.curve.getTangentAt(t),
            forward = new THREE.Vector3(base.x, 0, base.z).normalize();
        return new THREE.Vector3(forward.z, 0, -forward.x).normalize();
    }
    private tangentAt(u: number) {
        const epsilon = 0.00035,
            a = this.pointAt(u - epsilon),
            b = this.pointAt(u + epsilon);
        return b.sub(a).normalize();
    }

    private buildWorld() {
        // One shared voxel road segment is instanced along the true 3D racing spline.
        const segments = 180,
            segmentLength = 2.35,
            voxel = 12;
        const roadGeo = geo(
            [
                [0, 0, 0, Math.round(this.track.width * voxel), 7, Math.round(segmentLength * voxel), 0x18263b],
                [0, 7, 0, 4, 2, Math.round(segmentLength * voxel), 0x00dfff, 1.8],
                [
                    Math.round(this.track.width * voxel) - 4,
                    7,
                    0,
                    4,
                    2,
                    Math.round(segmentLength * voxel),
                    0xff3e9c,
                    1.8,
                ],
                [
                    Math.round(this.track.width * voxel * 0.48),
                    7,
                    0,
                    5,
                    1,
                    Math.round(segmentLength * voxel),
                    0x9dfcff,
                    1.5,
                ],
            ],
            Math.round((this.track.width * voxel) / 2),
            Math.round((segmentLength * voxel) / 2)
        );
        const roadMat = new THREE.MeshStandardMaterial({
            vertexColors: true,
            roughness: 0.62,
            metalness: 0.35,
            emissive: 0x071d32,
            emissiveIntensity: 0.6,
        });
        const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
        const road = new THREE.InstancedMesh(roadGeo.solid, roadMat, segments);
        road.receiveShadow = true;
        const glow = roadGeo.glow ? new THREE.InstancedMesh(roadGeo.glow, glowMat, segments) : null;
        const right = new THREE.Vector3(),
            up = new THREE.Vector3(),
            basis = new THREE.Matrix4(),
            rotation = new THREE.Quaternion(),
            roll = new THREE.Quaternion(),
            scale = new THREE.Vector3(1, 1, 1),
            matrix = new THREE.Matrix4();
        for (let i = 0; i < segments; i++) {
            const t = (i + 0.5) / segments,
                pt = this.pointAt(t),
                tangent = this.tangentAt(t);
            right.copy(this.rightAt(t));
            up.copy(tangent).cross(right).normalize();
            basis.makeBasis(right, up, tangent);
            rotation.setFromRotationMatrix(basis);
            roll.setFromAxisAngle(new THREE.Vector3(0, 0, 1), trackProfile(this.track, t).bank);
            rotation.multiply(roll);
            matrix.compose(pt, rotation, scale);
            road.setMatrixAt(i, matrix);
            if (glow) glow.setMatrixAt(i, matrix);
        }
        road.instanceMatrix.needsUpdate = true;
        this.world.add(road);
        if (glow) {
            glow.instanceMatrix.needsUpdate = true;
            this.world.add(glow);
        }
        // Voxelised pylons, rock spires, city towers and luminous track beacons.
        const random = rng(this.track.seed);
        const palette =
            this.track.seed === 31
                ? [0x1a3455, 0x28506b, 0x176d82]
                : this.track.seed === 79
                  ? [0x8abbd1, 0x477a9c, 0x2d4e78]
                  : [0x613b43, 0x9b563c, 0x4c334e];
        const towerBoxes: import("./voxel").Box[] = [];
        for (let y = 0; y < 24; y += 3)
            towerBoxes.push([3, y, 3, 6, 3, 6, palette[Math.floor(random() * palette.length)]]);
        towerBoxes.push([4, 24, 4, 4, 2, 4, 0x33eaff, 1.5]);
        const tower = geo(towerBoxes, 6, 6);
        const tm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.2 });
        const gm = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
        const rng2 = rng(this.track.seed + 100);
        const noise = noise2(this.track.seed);
        const templates = [12, 18, 24, 30].map((height) =>
            geo(
                [
                    [2, 0, 2, 8, height, 8, palette[height % palette.length]],
                    [3, height, 3, 6, 2, 6, 0x25dff2, 1.2],
                ],
                6,
                6
            )
        );
        for (let variant = 0; variant < templates.length; variant++) {
            const countPer = 45,
                solid = new THREE.InstancedMesh(templates[variant].solid, tm, countPer);
            const glow = templates[variant].glow
                ? new THREE.InstancedMesh(templates[variant].glow!, gm, countPer)
                : null;
            const dummy = new THREE.Object3D();
            for (let i = 0; i < countPer; i++) {
                const t = rng2(),
                    side = rng2() < 0.5 ? -1 : 1,
                    pt = this.pointAt(t),
                    tan = this.tangentAt(t);
                const right = new THREE.Vector3(tan.z, 0, -tan.x).normalize();
                const dist = 13 + rng2() * 42,
                    pos = pt.clone().addScaledVector(right, side * dist);
                const terrainNoise = fbm(noise, [pos.x * 0.025, pos.z * 0.025], { octaves: 3 });
                const scale = 0.62 + rng2() * 0.8;
                dummy.position.set(pos.x, pt.y - 1, pos.z);
                dummy.scale.setScalar(scale);
                dummy.rotation.y = rng2() * Math.PI * 2;
                dummy.updateMatrix();
                solid.setMatrixAt(i, dummy.matrix);
                if (glow) glow.setMatrixAt(i, dummy.matrix);
                // Terrain noise subtly changes each tower's apparent footing.
                solid.setColorAt(i, new THREE.Color().setHSL(0.52 + terrainNoise * 0.025, 0.22, 0.82));
            }
            solid.instanceMatrix.needsUpdate = true;
            if (glow) glow.instanceMatrix.needsUpdate = true;
            this.world.add(solid);
            if (glow) this.world.add(glow);
        }
        // Macro/micro voxel terrain shelves, basalt outcrops and alien vegetation frame the circuit.
        const shelfGeo = geo(
            [
                [0, 0, 0, 12, 4, 12, palette[0]],
                [1, 4, 1, 10, 1, 10, palette[1]],
            ],
            6,
            6
        );
        const shelves = new THREE.InstancedMesh(shelfGeo.solid, tm, 420),
            shelfDummy = new THREE.Object3D();
        const rockGeo = geo(
            [
                [2, 0, 2, 8, 4, 8, 0x596c83],
                [1, 4, 2, 10, 3, 8, 0x74889a],
                [3, 7, 3, 6, 2, 6, 0x91a5b0],
            ],
            6,
            6
        );
        const rocks = new THREE.InstancedMesh(rockGeo.solid, tm, 96);
        const treeBoxes =
            this.track.biome === "ice"
                ? [
                      [5, 0, 5, 2, 15, 2, 0x6c91a8],
                      [2, 8, 2, 8, 7, 8, 0xa9d9ed],
                      [3, 14, 3, 6, 7, 6, 0xd9f6ff],
                  ]
                : this.track.biome === "volcanic"
                  ? [
                        [5, 0, 5, 2, 9, 2, 0x50343b],
                        [2, 7, 2, 8, 4, 8, 0x9b4a35],
                        [3, 10, 3, 6, 5, 6, 0xe17a39],
                    ]
                  : [
                        [5, 0, 5, 2, 10, 2, 0x725b4b],
                        [2, 8, 2, 8, 4, 8, 0x1c8b86],
                        [3, 12, 3, 6, 4, 6, 0x35c6a8],
                        [4, 16, 4, 4, 3, 4, 0x78e6c3],
                    ];
        const treeGeo = geo(treeBoxes as import("./voxel").Box[], 6, 6);
        const trees = new THREE.InstancedMesh(treeGeo.solid, tm, 72);
        const shrubBoxes =
            this.track.biome === "ice"
                ? [
                      [3, 0, 3, 6, 2, 6, 0x6e9db8],
                      [2, 2, 2, 8, 3, 8, 0xc1eafa],
                  ]
                : this.track.biome === "volcanic"
                  ? [
                        [3, 0, 3, 6, 2, 6, 0x6f3937],
                        [2, 2, 2, 8, 2, 8, 0xb85a37],
                    ]
                  : [
                        [3, 0, 3, 6, 2, 6, 0x237e77],
                        [2, 2, 2, 8, 2, 8, 0x35ad91],
                        [4, 4, 4, 4, 2, 4, 0x7be7b5],
                    ];
        const shrubGeo = geo(shrubBoxes as import("./voxel").Box[], 6, 6);
        const shrubs = new THREE.InstancedMesh(shrubGeo.solid, tm, 120);
        const decoDummy = new THREE.Object3D();
        for (let i = 0; i < 420; i++) {
            const t = rng2(),
                side = rng2() < 0.5 ? -1 : 1,
                pt = this.pointAt(t),
                tan = this.tangentAt(t);
            const right = new THREE.Vector3(tan.z, 0, -tan.x).normalize();
            const distance = 9 + rng2() * 34,
                pos = pt.clone().addScaledVector(right, side * distance);
            const elevation =
                3 + Math.pow(rng2(), 2) * 18 + Math.abs(fbm(noise, [pos.x * 0.03, pos.z * 0.03], { octaves: 3 })) * 8;
            shelfDummy.position.set(pos.x, pt.y - elevation * 0.12, pos.z);
            shelfDummy.scale.set(0.65 + rng2() * 1.7, elevation / 4, 0.65 + rng2() * 1.7);
            shelfDummy.rotation.y = rng2() * Math.PI * 2;
            shelfDummy.updateMatrix();
            shelves.setMatrixAt(i, shelfDummy.matrix);
        }
        shelves.instanceMatrix.needsUpdate = true;
        this.world.add(shelves);
        for (let i = 0; i < 96; i++) {
            const t = rng2(),
                side = rng2() < 0.5 ? -1 : 1,
                pt = this.pointAt(t),
                tan = this.tangentAt(t);
            const right = new THREE.Vector3(tan.z, 0, -tan.x).normalize(),
                pos = pt
                    .clone()
                    .addScaledVector(right, 11 + rng2() * 24)
                    .multiplyScalar(1);
            decoDummy.position.set(pos.x, pt.y - 0.3, pos.z);
            decoDummy.scale.setScalar(0.5 + rng2() * 1.7);
            decoDummy.rotation.y = rng2() * Math.PI * 2;
            decoDummy.updateMatrix();
            rocks.setMatrixAt(i, decoDummy.matrix);
        }
        rocks.instanceMatrix.needsUpdate = true;
        this.world.add(rocks);
        for (let i = 0; i < 72; i++) {
            const t = rng2(),
                side = rng2() < 0.5 ? -1 : 1,
                pt = this.pointAt(t),
                tan = this.tangentAt(t);
            const right = new THREE.Vector3(tan.z, 0, -tan.x).normalize(),
                pos = pt.clone().addScaledVector(right, 12 + rng2() * 26);
            decoDummy.position.set(pos.x, pt.y, pos.z);
            decoDummy.scale.setScalar(0.45 + rng2() * 0.9);
            decoDummy.rotation.y = rng2() * Math.PI * 2;
            decoDummy.updateMatrix();
            trees.setMatrixAt(i, decoDummy.matrix);
        }
        trees.instanceMatrix.needsUpdate = true;
        this.world.add(trees);
        for (let i = 0; i < 120; i++) {
            const t = rng2(),
                side = rng2() < 0.5 ? -1 : 1,
                pt = this.pointAt(t),
                tan = this.tangentAt(t);
            const right = new THREE.Vector3(tan.z, 0, -tan.x).normalize(),
                pos = pt.clone().addScaledVector(right, 9 + rng2() * 22);
            decoDummy.position.set(pos.x, pt.y - 0.2, pos.z);
            decoDummy.scale.setScalar(0.35 + rng2() * 0.75);
            decoDummy.rotation.y = rng2() * Math.PI * 2;
            decoDummy.updateMatrix();
            shrubs.setMatrixAt(i, decoDummy.matrix);
        }
        shrubs.instanceMatrix.needsUpdate = true;
        this.world.add(shrubs);
        // Distant skyline uses shared voxel geometry and instancing to keep draw calls bounded.
        const skylineGeo = geo(
            [
                [0, 0, 0, 5, 34, 5, palette[0]],
                [1, 34, 1, 3, 2, 3, 0x28dfff, 1.3],
            ],
            2,
            2
        );
        const skyline = new THREE.InstancedMesh(skylineGeo.solid, tm, 96);
        const skylineGlow = skylineGeo.glow ? new THREE.InstancedMesh(skylineGeo.glow, gm, 96) : null;
        const dummy = new THREE.Object3D();
        let skylineIndex = 0;
        for (let i = 0; i < 48; i++) {
            const pt = this.pointAt(i / 48),
                tangent = this.tangentAt(i / 48);
            const right = new THREE.Vector3(tangent.z, 0, -tangent.x).normalize();
            for (const side of [-1, 1]) {
                dummy.position.copy(pt).addScaledVector(right, side * (42 + (i % 4) * 8));
                dummy.position.y += -2 + (i % 5) * 0.4;
                dummy.scale.set(1 + (i % 3) * 0.3, 0.65 + ((i * 17) % 31) / 28, 1 + (i % 4) * 0.18);
                dummy.updateMatrix();
                skyline.setMatrixAt(skylineIndex, dummy.matrix);
                if (skylineGlow) skylineGlow.setMatrixAt(skylineIndex, dummy.matrix);
                skylineIndex++;
            }
        }
        skyline.instanceMatrix.needsUpdate = true;
        this.world.add(skyline);
        if (skylineGlow) {
            skylineGlow.instanceMatrix.needsUpdate = true;
            this.world.add(skylineGlow);
        }
        // Stars as a low-cost point cloud.
        const stars = new THREE.BufferGeometry(),
            positions = [];
        for (let i = 0; i < 1800; i++) {
            const a = random() * Math.PI * 2,
                y = random() * 2 - 1,
                r = 480 + random() * 100,
                q = Math.sqrt(1 - y * y);
            positions.push(Math.cos(a) * q * r, y * r, Math.sin(a) * q * r);
        }
        stars.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
        this.scene.add(
            new THREE.Points(
                stars,
                new THREE.PointsMaterial({
                    color: 0x9bcfff,
                    size: 1.3,
                    sizeAttenuation: false,
                    transparent: true,
                    opacity: 0.7,
                })
            )
        );
    }

    private buildCraft(group: THREE.Group, colour: number, craftId = "rival") {
        const c = colour,
            dark = 0x132b43,
            wing = craftId === "ion" ? 13 : craftId === "nyx" ? 10 : craftId === "solace" ? 12 : 9;
        const accent =
            craftId === "nyx" ? 0xff75b1 : craftId === "ion" ? 0xb0a4ff : craftId === "solace" ? 0xffd27a : 0x79f7ff;
        const boxes: [number, number, number, number, number, number, number, number?][] = [
            // Broad stepped hull and tapered nose: macro voxels establish the readable silhouette.
            [4, 2, 4, 16, 3, 10, dark],
            [6, 4, 5, 12, 3, 8, c],
            [8, 6, 6, 8, 2, 6, 0xc9fbff],
            [10, 7, 2, 4, 2, 5, 0xdffcff],
            [11, 5, 0, 2, 2, 5, accent, 1.5],
            // Wide lifting foils, stepped wing tips and underside stabilisers.
            [0, 1, 5, wing, 2, 8, c],
            [24 - wing, 1, 5, wing, 2, 8, c],
            [0, 0, 6, 5, 1, 6, dark],
            [19, 0, 6, 5, 1, 6, dark],
            [1, 2, 4, 4, 1, 10, accent, 1.2],
            [19, 2, 4, 4, 1, 10, accent, 1.2],
            // Twin rear engine nacelles and luminous exhaust ports.
            [3, 1, 13, 5, 3, 5, 0x102238],
            [16, 1, 13, 5, 3, 5, 0x102238],
            [4, 2, 17, 3, 2, 2, accent, 2],
            [17, 2, 17, 3, 2, 2, accent, 2],
            [10, 1, 14, 4, 2, 5, 0x102238],
            [11, 3, 15, 2, 1, 4, 0x00eaff, 2],
            // Top armour, cockpit, telemetry strip and tail fins.
            [8, 8, 6, 8, 1, 4, dark],
            [9, 8, 6, 6, 2, 3, 0x9beeff, 1.1],
            [5, 5, 3, 3, 2, 2, accent, 1.3],
            [16, 5, 3, 3, 2, 2, accent, 1.3],
            [7, 3, 0, 10, 1, 2, 0x25eaff, 1.6],
        ];
        const model = geo(boxes, 12, 8),
            body = new THREE.Mesh(
                model.solid,
                new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.62, roughness: 0.28 })
            );
        body.castShadow = true;
        group.add(body);
        if (model.glow)
            group.add(
                new THREE.Mesh(model.glow, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }))
            );
        group.scale.set(1.25, 1.25, 1.25);
    }

    pose(r: Racer, group: THREE.Group, dt: number, isPlayer = false) {
        const u = (((r.progress % 100) + 100) % 100) / 100;
        const pt = this.pointAt(u),
            tangent = this.tangentAt(u);
        const right = this.rightAt(u);
        group.position.copy(pt).addScaledVector(right, r.lateral);
        const hover = 0.78 + Math.sin(this.elapsed * 5.4 + r.id * 1.7) * (0.075 + Math.min(r.speed / 125, 0.8) * 0.035);
        group.position.y += hover + profileJump(this.track, u) * 0.55;
        const profile = trackProfile(this.track, u);
        group.rotation.set(
            -Math.atan2(tangent.y, Math.hypot(tangent.x, tangent.z)),
            Math.atan2(tangent.x, tangent.z),
            profile.bank - r.drift * 0.24 * (isPlayer ? 1 : Math.sin(this.elapsed + r.id))
        );
        group.rotation.z += clampLean(r.lateralVelocity, isPlayer ? -0.22 : 0.14, isPlayer ? 0.22 : 0.14);
    }

    cycleCamera() {
        this.cameraMode =
            this.cameraMode === "chase" ? "cockpit" : this.cameraMode === "cockpit" ? "cinematic" : "chase";
        return this.cameraMode;
    }
    setGhost(samples: { t: number; progress: number; lateral: number }[]) {
        this.ghostSamples = samples.slice(0, 12000);
        if (this.ghost) this.ghost.visible = this.ghostSamples.length > 1;
    }
    getCameraMode() {
        return this.cameraMode;
    }
    render(state: RaceState, dt: number) {
        this.elapsed += dt;
        this.frame++;
        this.pose(state.player, this.player, dt, true);
        if (this.ghost && this.ghostSamples.length > 1) {
            const t = state.time;
            let lo = 0,
                hi = this.ghostSamples.length - 1;
            while (lo < hi) {
                const mid = (lo + hi) >> 1;
                if (this.ghostSamples[mid].t < t) lo = mid + 1;
                else hi = mid;
            }
            const b = this.ghostSamples[lo],
                a = this.ghostSamples[Math.max(0, lo - 1)],
                f = b.t === a.t ? 0 : THREE.MathUtils.clamp((t - a.t) / (b.t - a.t), 0, 1);
            const sample = {
                ...state.player,
                progress: THREE.MathUtils.lerp(a.progress, b.progress, f),
                lateral: THREE.MathUtils.lerp(a.lateral, b.lateral, f),
                speed: 0,
            };
            this.pose(sample, this.ghost, dt);
            this.ghost.visible = t <= this.ghostSamples[this.ghostSamples.length - 1].t;
        }
        this.terrain.update(this.player.position, this.frame);
        this.syncProjectiles(state.projectiles);
        state.rivals.forEach((r, i) => this.pose(r, this.rivals[i], dt));
        const p = this.player.position,
            tangent = this.tangentAt((((state.player.progress % 100) + 100) % 100) / 100);
        const target = p.clone().add(new THREE.Vector3(0, 1, 0));
        let desired: THREE.Vector3, look: THREE.Vector3;
        if (this.cameraMode === "cockpit") {
            desired = p
                .clone()
                .addScaledVector(tangent, 1.9)
                .add(new THREE.Vector3(0, 1.45, 0));
            look = desired
                .clone()
                .addScaledVector(tangent, 32)
                .add(new THREE.Vector3(0, -0.8, 0));
        } else if (this.cameraMode === "cinematic") {
            desired = p
                .clone()
                .add(new THREE.Vector3(0, 19, 0))
                .addScaledVector(tangent, -9);
            look = target.clone().addScaledVector(tangent, 5);
        } else {
            desired = p
                .clone()
                .add(new THREE.Vector3(0, 7 + state.player.speed * 0.018, 0))
                .addScaledVector(tangent, -(17 + state.player.speed * 0.035));
            look = target.clone().addScaledVector(tangent, 8);
        }
        this.camera.position.lerp(desired, 1 - Math.pow(0.001, dt));
        this.camera.lookAt(look);
        const fov = 64 + state.player.speed * 0.075 + state.player.boost * 5;
        if (Math.abs(this.camera.fov - fov) > 0.15) {
            this.camera.fov = fov;
            this.camera.updateProjectionMatrix();
        }
        this.exhaust.intensity = 12 + state.player.speed * 0.2 + state.player.boost * 48;
        this.exhaust.color.setHex(state.player.boost > 0.12 ? 0xff9a45 : 0x23dfff);
        const trail = this.exhaustTrail.geometry.getAttribute("position") as THREE.BufferAttribute;
        const right = this.rightAt((((state.player.progress % 100) + 100) % 100) / 100);
        for (let i = 0; i < 36; i++) {
            const age = i / 35,
                spread = Math.sin(this.elapsed * 13 + i * 1.7) * (0.12 + age * 0.55);
            const point = p
                .clone()
                .addScaledVector(tangent, -(1.5 + age * (5 + state.player.speed * 0.12)))
                .addScaledVector(right, spread);
            point.y += 0.25 + Math.cos(i * 2.1 + this.elapsed * 9) * age * 0.45;
            trail.setXYZ(i, point.x, point.y, point.z);
        }
        trail.needsUpdate = true;
        (this.exhaustTrail.material as THREE.PointsMaterial).opacity =
            0.12 + Math.min(0.65, state.player.speed / 150) + state.player.boost * 0.22;
        (this.exhaustTrail.material as THREE.PointsMaterial).color.setHex(
            state.player.boost > 0.12 ? 0xffa04a : 0x42eaff
        );
        this.updateImpactFx(dt);
        this.frameTimes.push(dt);
        if (this.frameTimes.length > 90) this.frameTimes.shift();
        if (this.elapsed - this.lastQualityCheck > 2) {
            const avg = this.frameTimes.reduce((a, b) => a + b, 0) / Math.max(1, this.frameTimes.length);
            const current = this.renderer.getPixelRatio();
            if (avg > 0.024 && current > this.minPixelRatio)
                this.renderer.setPixelRatio(Math.max(this.minPixelRatio, current - 0.2));
            else if (avg < 0.017 && current < this.maxPixelRatio)
                this.renderer.setPixelRatio(Math.min(this.maxPixelRatio, current + 0.1));
            this.lastQualityCheck = this.elapsed;
        }
        this.renderer.render(this.scene, this.camera);
    }
    private updateImpactFx(dt: number) {
        for (let i = this.impactFx.length - 1; i >= 0; i--) {
            const fx = this.impactFx[i];
            fx.age += dt;
            const k = 1 - fx.age / fx.life;
            fx.mesh.scale.setScalar(0.5 + (1 - k) * 5);
            (fx.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, k);
            if (k <= 0) {
                this.scene.remove(fx.mesh);
                fx.mesh.geometry.dispose();
                (fx.mesh.material as THREE.Material).dispose();
                this.impactFx.splice(i, 1);
            }
        }
    }
    private spawnImpact(point: THREE.Vector3, colour: number) {
        const mesh = new THREE.Mesh(
            new THREE.IcosahedronGeometry(1, 1),
            new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, wireframe: true, depthWrite: false })
        );
        mesh.position.copy(point);
        this.scene.add(mesh);
        this.impactFx.push({ mesh, age: 0, life: 0.42 });
    }

    private syncProjectiles(projectiles: Projectile[]) {
        const live = new Set(projectiles.map((p) => p.id));
        for (const [id, mesh] of this.projectileMeshes)
            if (!live.has(id)) {
                this.spawnImpact(mesh.position, 0xffa45c);
                this.scene.remove(mesh);
                mesh.geometry.dispose();
                (mesh.material as THREE.Material).dispose();
                this.projectileMeshes.delete(id);
            }
        for (const shot of projectiles) {
            let mesh = this.projectileMeshes.get(shot.id);
            if (!mesh) {
                const colour = shot.type === "rocket" ? 0xff6a38 : shot.type === "mine" ? 0xffb34f : 0x58efff;
                mesh = new THREE.Mesh(
                    new THREE.BoxGeometry(0.45, 0.35, 1.1),
                    new THREE.MeshBasicMaterial({ color: colour })
                );
                this.scene.add(mesh);
                this.projectileMeshes.set(shot.id, mesh);
            }
            const u = (((shot.progress % 100) + 100) % 100) / 100,
                pt = this.pointAt(u),
                tan = this.tangentAt(u),
                right = this.rightAt(u);
            mesh.position.copy(pt).addScaledVector(right, shot.lateral);
            mesh.position.y += 1.3;
            mesh.rotation.y = Math.atan2(tan.x, tan.z);
        }
    }
    dispose() {
        window.removeEventListener("resize", this.resize);
        this.resizeObserver?.disconnect();
        this.resizeObserver = null;
        this.terrain.dispose();
        this.impactFx.forEach((f) => {
            f.mesh.geometry.dispose();
            (f.mesh.material as THREE.Material).dispose();
        });
        this.impactFx = [];
        this.scene.remove(this.exhaustTrail);
        this.exhaustTrail.geometry.dispose();
        (this.exhaustTrail.material as THREE.Material).dispose();
        for (const mesh of this.projectileMeshes.values()) {
            this.scene.remove(mesh);
            mesh.geometry.dispose();
            (mesh.material as THREE.Material).dispose();
        }
        this.projectileMeshes.clear();
        this.scene.traverse((o) => {
            if (o instanceof THREE.Mesh || o instanceof THREE.InstancedMesh) {
                o.geometry.dispose();
                const mats = Array.isArray(o.material) ? o.material : [o.material];
                for (const m of mats) m.dispose();
            }
        });
        this.renderer.dispose();
    }
}
