/**
 * View — the three.js scene: reads the Race each frame and draws it.
 *
 * Purpose
 *   The only place that owns the renderer. It builds a circuit's world (render/circuit.ts, the
 *   streaming terrain, the sky, clouds and weather), poses the craft along the road frames, draws
 *   weapons and particles, and flies the camera. It never writes to the race.
 *
 * Usage
 *   app/app.ts: `new View(host, TIER_SETTINGS[tier])`, `load(track, craft, rivals)` per race,
 *   `sync(race, dt, mode)` each frame, `event(e)` for race events, `degrade()` from the Governor.
 *
 * Highlights
 *   - Post-processing: HDR target (optionally MSAA), bloom (glow colours above 1 bloom), ACES output.
 *   - Craft are posed from a basis (right, up, tangent) so loops and corkscrews are exact; the
 *     chase camera follows the same frame, easing its up vector so it rolls through a corkscrew.
 *   - The sun's shadow rig follows the player; shadows, bloom and resolution step down under load.
 *   - Speed is shown by field of view, camera pull, dust streaks, exhaust and scrape particles.
 *
 * See also: render/circuit.ts, render/frames.ts, render/craft.ts, render/sky.ts, render/effects.ts,
 *   render/tier.ts, sim/race.ts.
 */
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { clamp } from "../lib/math";
import type { CameraMode } from "../lib/camera";
import { REDUCED_MOTION } from "../components/device";
import type { CraftDefinition, TrackDefinition } from "../sim/circuits";
import { LAP_LENGTH, type RaceEvent, type RaceState, type Racer, type WeaponType } from "../sim/race";
import { buildGround, type Ground } from "../sim/terrain";
import { ghostAt } from "../sim/ghost";
import { buildCircuit, type Circuit } from "./circuit";
import { buildCraft, type Craft } from "./craft";
import { createClouds } from "./clouds";
import { Effects, type Spray } from "./effects";
import { frameQuaternion, makeFrame, TrackFrames } from "./frames";
import { LOOKS, type Look } from "./palettes";
import { Sky, SpeedDust, VoxelPlanet } from "./sky";
import type { TierSettings } from "./tier";
import { TerrainField } from "./voxel-chunk";
import { geo, type Box } from "./voxel";
import { createWeather } from "./weather";

export type { CameraMode };

const BLOOM_STRENGTH = 0.55;
const SHADOW_MIN = 512;
/** Hover height of the craft above the road surface (world units). */
const HOVER = 0.78;
/** Distance from the player at which other craft still emit exhaust. */
const FX_RANGE = 70;
/** World units per progress unit per speed: progress advances speed * 0.045 per second (sim/race.ts). */
const PROGRESS_RATE = 0.045;
/** Display speed multiplier on the dust streaks: stylised, so the road feels as fast as it plays. */
const DUST_BOOST = 1.9;

const EXHAUST: Spray = {
    n: 2,
    speed: 1.4,
    up: 0.1,
    gravity: 0,
    drag: 2.6,
    spread: 0.07,
    life: 0.32,
    size: 1.5,
    glow: true,
};
const FLAME: Spray = {
    n: 5,
    speed: 2.8,
    up: 0.05,
    gravity: 0,
    drag: 3,
    spread: 0.12,
    life: 0.4,
    size: 2.1,
    glow: true,
};
const SCRAPE: Spray = {
    n: 4,
    speed: 5,
    up: 0.7,
    gravity: 9,
    drag: 0.5,
    spread: 0.1,
    life: 0.45,
    size: 1.3,
    glow: true,
};
const BURST: Spray = {
    n: 38,
    speed: 7,
    up: 0.45,
    gravity: 4,
    drag: 0.8,
    spread: 0.3,
    life: 0.8,
    size: 1.8,
    glow: true,
};
const MOTES: Spray = { n: 3, speed: 0.9, up: 1, gravity: -2.2, drag: 1, spread: 0.9, life: 0.9, size: 1.2, glow: true };

const WEAPON_COLOUR: Record<WeaponType, number> = {
    pulse: 0x66f0ff,
    rocket: 0xffa030,
    mine: 0xff3e6c,
    shield: 0x40ff9a,
};

interface Rig {
    craft: Craft;
    lean: number;
    yaw: number;
    id: number;
}

export class View {
    readonly renderer: THREE.WebGLRenderer;
    readonly camera: THREE.PerspectiveCamera;
    readonly scene = new THREE.Scene();
    /** Called when the GL context is lost (the app pauses). */
    onContextLost: () => void = () => {};
    /** Reduces shake, speed streaks and flashes (Options "Calm", or the system's reduced-motion setting). */
    calm = REDUCED_MOTION;

    private readonly composer: EffectComposer;
    private readonly bloom?: UnrealBloomPass;
    private readonly hemi = new THREE.HemisphereLight(0xffffff, 0x222244, 1);
    private readonly sun = new THREE.DirectionalLight(0xffffff, 2);
    private readonly sky: Sky;
    private readonly effects: Effects;
    private readonly dust: SpeedDust;
    private planet: VoxelPlanet | null = null;
    private clouds: ReturnType<typeof createClouds> | null = null;
    private weather: ReturnType<typeof createWeather> | null = null;
    private dprScale = 1;
    private shadowEvery: number;
    private shadowFrame = 0;
    private lost = false;
    private compiling = false;
    private unblock: () => void = () => {};
    private time = 0;

    // Per-race world.
    private frames: TrackFrames | null = null;
    private ground: Ground | null = null;
    private circuit: Circuit | null = null;
    private terrain: TerrainField | null = null;
    private look: Look = LOOKS.city;
    private track: TrackDefinition | null = null;
    private player: Rig | null = null;
    private rivals: Rig[] = [];
    private ghost: Rig | null = null;
    private ghostData: number[] = [];
    private projectiles = new Map<WeaponType, THREE.Mesh[]>();
    private projectileGeos: THREE.BufferGeometry[] = [];

    // Scratch.
    private readonly f = makeFrame();
    private readonly p = new THREE.Vector3();
    private readonly q = new THREE.Quaternion();
    private readonly q2 = new THREE.Quaternion();
    private readonly v = new THREE.Vector3();
    private readonly camPos = new THREE.Vector3();
    private readonly camLook = new THREE.Vector3();
    private readonly colour = new THREE.Color();
    private readonly wind = new THREE.Vector2(1, 0.3);
    private readonly yAxis = new THREE.Vector3(0, 1, 0);
    private cinematicAngle = 0;
    private fov = 68;
    private shake = 0;
    private camReady = false;

    private readonly ts: TierSettings;

    constructor(host: HTMLElement, ts: TierSettings) {
        this.ts = ts;
        this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
        // Reading shader logs after every compile blocks on the driver (no parallel compile): dev only.
        this.renderer.debug.checkShaderErrors = import.meta.env.DEV;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.1;
        this.renderer.shadowMap.enabled = ts.shadowMap > 0;
        this.renderer.shadowMap.type = ts.softShadows ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
        this.shadowEvery = ts.shadowEvery;
        this.renderer.shadowMap.autoUpdate = ts.shadowEvery <= 1;
        host.append(this.renderer.domElement);
        const el = this.renderer.domElement;
        el.addEventListener("webglcontextlost", (e) => {
            e.preventDefault();
            this.lost = true;
            // three.js's compileAsync never settles on a lost context.
            this.unblock();
            this.onContextLost();
        });
        el.addEventListener("webglcontextrestored", () => (this.lost = false));

        this.camera = new THREE.PerspectiveCamera(68, 1, 0.3, 1600);
        this.scene.add(this.camera, this.hemi, this.sun, this.sun.target);
        this.sky = new Sky(ts.sky);
        this.scene.add(this.sky.mesh);
        this.effects = new Effects(this.scene, ts.particles);
        this.dust = new SpeedDust(ts.extras > 0 ? 170 : 90);
        this.camera.add(this.dust.lines);
        if (ts.shadowMap) {
            const sh = this.sun.shadow;
            this.sun.castShadow = true;
            sh.mapSize.set(ts.shadowMap, ts.shadowMap);
            Object.assign(sh.camera, { left: -56, right: 56, top: 56, bottom: -56, near: 10, far: 330 });
            sh.bias = -0.0006;
            sh.normalBias = 0.35;
        }

        const ext = this.renderer.extensions;
        const hdrOk = ext.has("EXT_color_buffer_float") || ext.has("EXT_color_buffer_half_float");
        const target = new THREE.WebGLRenderTarget(1, 1, {
            type: hdrOk ? THREE.HalfFloatType : THREE.UnsignedByteType,
            samples: ts.msaa,
        });
        this.composer = new EffectComposer(this.renderer, target);
        this.composer.addPass(new RenderPass(this.scene, this.camera));
        if (ts.bloom) {
            this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), BLOOM_STRENGTH, 0.4, 0.88);
            this.composer.addPass(this.bloom);
        }
        this.composer.addPass(new OutputPass());
        this.resize();
        new ResizeObserver(() => this.resize()).observe(host);
        this.applyLook(LOOKS.city);
    }

    /** Resizes the drawing buffer to its host, within the tier's pixel budget. */
    resize() {
        const host = this.renderer.domElement.parentElement!;
        const w = Math.max(1, host.clientWidth),
            h = Math.max(1, host.clientHeight);
        const budget = Math.sqrt(this.ts.maxPixels / (w * h));
        this.renderer.setPixelRatio(Math.max(0.6, Math.min(devicePixelRatio, this.ts.dprCap, budget) * this.dprScale));
        this.renderer.setSize(w, h);
        this.composer.setPixelRatio(this.renderer.getPixelRatio());
        this.composer.setSize(w, h);
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
    }

    /** Governor step: resolution first, then bloom, then shadows. Returns false when nothing is left to shed. */
    degrade(): boolean {
        const step = (what: string) => (console.info(`[drift-racer] smoother frames: ${what}`), true);
        if (this.renderer.getPixelRatio() > 1.01) {
            this.dprScale *= 0.8;
            this.resize();
            return step(`resolution ×${this.renderer.getPixelRatio().toFixed(2)}`);
        }
        if (this.bloom?.enabled) return ((this.bloom.enabled = false), step("bloom off"));
        if (this.renderer.shadowMap.enabled) {
            // Lighter shadows first: a smaller map, redrawn every other frame. Neither recompiles.
            const sh = this.sun.shadow;
            if (sh.mapSize.x > SHADOW_MIN) {
                sh.mapSize.multiplyScalar(0.5);
                sh.map?.dispose();
                sh.map = null;
                this.shadowEvery = Math.max(2, this.shadowEvery);
                this.renderer.shadowMap.autoUpdate = false;
                return step(`shadows ${sh.mapSize.x}px`);
            }
            // Off recompiles every lit material: in the background, so the page doesn't freeze.
            this.renderer.shadowMap.enabled = this.sun.castShadow = false;
            this.scene.traverse((o) => {
                const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
                if (m) for (const mm of Array.isArray(m) ? m : [m]) mm.needsUpdate = true;
            });
            void this.compile();
            return step("shadows off");
        }
        return false;
    }

    /** Compiles every program the scene needs in parallel, skipping frames (not blocking the page) until ready. */
    private compile() {
        this.compiling = true;
        return new Promise<void>((done) => {
            this.unblock = done;
            this.renderer.compileAsync(this.scene, this.camera).then(
                () => done(),
                () => done()
            );
        }).finally(() => (this.compiling = false));
    }

    /** Compiles shaders and draws one frame, so the first race frame doesn't hitch. */
    async warmup() {
        await this.compile();
        if (!this.lost) this.draw();
    }

    /** Particles still playing out: the frame loop runs until they land. */
    get settling() {
        return this.effects.busy;
    }

    // ---- Look ----------------------------------------------------------------------------------

    private applyLook(look: Look) {
        this.look = look;
        this.scene.fog = new THREE.FogExp2(look.fog, look.fogDensity);
        this.hemi.color.setHex(look.hemiSky);
        this.hemi.groundColor.setHex(look.hemiGround);
        this.hemi.intensity = look.hemiIntensity;
        this.sun.color.setHex(look.sun);
        this.sun.intensity = look.sunIntensity;
        this.renderer.toneMappingExposure = look.exposure;
        this.sky.setLook(look);
        this.effects.light = look.space || look.stars ? 0.5 : 1;
        this.planet?.dispose();
        if (this.planet) this.scene.remove(this.planet.group);
        this.planet = null;
        if (look.space) {
            this.planet = new VoxelPlanet(look.space.planet, look.space.ring, 17, 13, 7);
            this.scene.add(this.planet.group);
        }
        this.clouds?.dispose();
        this.clouds = null;
        if (look.cloud && this.ts.clouds > 0) {
            this.clouds = createClouds(this.scene, this.ts.clouds, 7, 1, 0);
            this.clouds.setColors(
                this.colour.setHex(look.cloud.lit),
                new THREE.Color(look.cloud.shade),
                look.cloud.opacity
            );
        }
        this.weather?.dispose();
        this.weather = null;
        if (look.weather && this.ts.weather > 0) {
            this.weather = createWeather(this.scene, this.ts.weather);
            this.weather.set(
                look.weather.kind,
                new THREE.Color(look.weather.colour),
                look.weather.glow ? new THREE.Color(look.weather.glow) : undefined
            );
            this.wind.set(...look.weather.wind);
        }
        this.dust.lines.material instanceof THREE.LineBasicMaterial &&
            this.dust.lines.material.color.setHex(look.neon[0]);
    }

    // ---- Circuit -------------------------------------------------------------------------------

    /** Builds the world for `track` and the craft for a race; replaces any previous circuit. */
    load(
        track: TrackDefinition,
        craft: CraftDefinition,
        rivals: { colour: number; craftId: string }[],
        ghost: number[] = []
    ) {
        this.unload();
        this.track = track;
        this.applyLook(LOOKS[track.biome]);
        this.frames = new TrackFrames(track);
        this.ground = buildGround(track);
        this.circuit = buildCircuit(track, this.frames, this.ground, this.ts);
        this.scene.add(this.circuit.group);
        this.terrain = new TerrainField(this.ground, track, this.ts, this.ts.shadowMap > 0);
        this.scene.add(this.terrain.group);
        this.frames.at(0, this.f);
        this.terrain.prime(this.f.p.x, this.f.p.z);
        this.player = this.rig(buildCraft(craft.colour, craft.id), 0);
        this.rivals = rivals.map((r, i) => this.rig(buildCraft(r.colour, r.craftId), i + 1));
        this.ghostData = ghost;
        if (ghost.length >= 6) this.ghost = this.rig(buildCraft(0x79f7ff, craft.id, true), -1);
        this.buildProjectiles();
        this.camReady = false;
    }

    private rig(craft: Craft, id: number): Rig {
        this.scene.add(craft.group);
        return { craft, lean: 0, yaw: 0, id };
    }

    private buildProjectiles() {
        const bolt: Box[] = [
            [0, 0, 0, 2, 2, 12, 0x66f0ff, 2.2],
            [0, 0, 8, 2, 2, 4, 0xffffff, 2.4],
        ];
        const rocket: Box[] = [
            [0, 0, 0, 3, 3, 10, 0xc9d6e6],
            [0, 0, 8, 3, 3, 3, 0xffa030, 2.4],
            [1, 3, 3, 1, 1, 3, 0xff3e6c, 1.6],
        ];
        const mine: Box[] = [
            [1, 1, 1, 6, 6, 6, 0x2a2f44],
            [3, 7, 3, 2, 1, 2, 0xff3e6c, 2.4],
            [0, 3, 3, 1, 2, 2, 0x2a2f44],
            [7, 3, 3, 1, 2, 2, 0x2a2f44],
            [3, 3, 0, 2, 2, 1, 0x2a2f44],
            [3, 3, 7, 2, 2, 1, 0x2a2f44],
        ];
        const solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.4 }),
            glow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
        const specs: [WeaponType, Box[], number, number][] = [
            ["pulse", bolt, 1, 6],
            ["rocket", rocket, 1, 5],
            ["mine", mine, 4, 4],
        ];
        for (const [type, boxes, cx, cz] of specs) {
            const g = geo(boxes, cx, cz);
            this.projectileGeos.push(g.solid);
            if (g.glow) this.projectileGeos.push(g.glow);
            const pool: THREE.Mesh[] = [];
            for (let i = 0; i < 10; i++) {
                const m = new THREE.Mesh(g.solid, solid);
                if (g.glow) m.add(new THREE.Mesh(g.glow, glow));
                m.scale.setScalar(1.6);
                m.visible = false;
                this.scene.add(m);
                pool.push(m);
            }
            this.projectiles.set(type, pool);
        }
    }

    /** Removes the current circuit and craft. */
    unload() {
        if (this.circuit) {
            this.scene.remove(this.circuit.group);
            this.circuit.dispose();
        }
        if (this.terrain) {
            this.scene.remove(this.terrain.group);
            this.terrain.dispose();
        }
        for (const rig of [this.player, ...this.rivals, this.ghost]) {
            if (!rig) continue;
            this.scene.remove(rig.craft.group);
            rig.craft.dispose();
        }
        for (const pool of this.projectiles.values()) for (const m of pool) this.scene.remove(m);
        this.projectiles.clear();
        this.projectileGeos.forEach((g) => g.dispose());
        this.projectileGeos = [];
        this.circuit = this.terrain = null;
        this.player = this.ghost = null;
        this.rivals = [];
        this.frames = this.ground = null;
        this.effects.clear();
    }

    /** The circuit's outline in the ground plane as [x, z] pairs, for the HUD map. */
    outline(n: number): [number, number][] {
        return this.frames?.outline(n) ?? [];
    }

    /** The ground-plane position of a racer on the circuit, for the HUD map. */
    mapPoint(progress: number, lateral: number, out: { x: number; z: number }) {
        if (!this.frames) return out;
        this.frames.at(progress / LAP_LENGTH, this.f);
        out.x = this.f.p.x + this.f.r.x * lateral;
        out.z = this.f.p.z + this.f.r.z * lateral;
        return out;
    }

    // ---- Per frame -----------------------------------------------------------------------------

    /** Poses everything from `race` (or an empty menu scene when null) and draws one frame. */
    sync(race: RaceState | null, dt: number, mode: CameraMode) {
        if (this.lost || this.compiling) return;
        this.time += dt;
        const frames = this.frames;
        if (race && frames && this.player) {
            const pr = race.player;
            this.poseRig(this.player, pr, dt, !race.wrecked);
            for (const r of race.rivals) this.poseRig(this.rivals[r.id - 1], r, dt, true);
            this.poseGhost(race, dt);
            this.poseProjectiles(race);
            this.circuit?.update(race, this.time);
            this.terrain?.update(this.player.craft.group.position.x, this.player.craft.group.position.z);
            this.emit(race, dt);
            this.updateCamera(race, dt, mode);
            this.updateLights();
            const worldSpeed = pr.speed * PROGRESS_RATE * (frames.length / LAP_LENGTH) * DUST_BOOST;
            const boosting = pr.padBoost > 0 || (race.boostInput && pr.boost > 0.18);
            this.dust.update(
                worldSpeed,
                dt,
                this.calm || race.status === "grid" ? 0 : clamp(pr.speed / 110, 0, 1) * (boosting ? 1 : 0.65)
            );
        }
        this.sky.update(this.time, this.camera.position);
        if (this.planet) this.planet.update(this.camera.position, this.v.set(-0.5, 0.32, -0.8).normalize(), 560);
        this.clouds?.update(dt, this.wind);
        this.weather?.update(
            this.time,
            this.p.set(this.camera.position.x, this.camera.position.y - 4, this.camera.position.z),
            this.look.weather?.amount ?? 0,
            this.look.space ? 0.6 : 1,
            this.wind
        );
        this.effects.update(dt);
        this.draw();
    }

    private draw() {
        // The shadow map is redrawn every `shadowEvery` frames on weaker devices.
        if (this.shadowEvery > 1 && this.renderer.shadowMap.enabled)
            this.renderer.shadowMap.needsUpdate = ++this.shadowFrame % this.shadowEvery === 0;
        this.composer.render();
    }

    private poseRig(rig: Rig, r: Racer, dt: number, visible: boolean) {
        const frames = this.frames!,
            f = this.f;
        rig.craft.group.visible = visible;
        if (!visible) return;
        frames.at(r.progress / LAP_LENGTH, f);
        const bob = Math.sin(this.time * 3.1 + rig.id * 1.7) * 0.045;
        this.p
            .copy(f.p)
            .addScaledVector(f.r, r.lateral)
            .addScaledVector(f.n, HOVER + bob + r.airborne * 0.3);
        const k = 1 - Math.exp(-dt * 8);
        rig.lean +=
            (clamp(-r.lateralVelocity * 0.03, -0.5, 0.5) - r.drift * Math.sign(r.lateralVelocity) * 0.18 - rig.lean) *
            k;
        rig.yaw +=
            (clamp(r.lateralVelocity * 0.02 + Math.sign(r.lateralVelocity) * r.drift * 0.2, -0.45, 0.45) - rig.yaw) * k;
        frameQuaternion(f, rig.lean, this.q);
        this.q.multiply(this.q2.setFromAxisAngle(this.yAxis, rig.yaw));
        rig.craft.group.position.copy(this.p);
        rig.craft.group.quaternion.copy(this.q);
        const open = clamp(r.drift * 1.15 + (r.stun > 0 ? 0.4 : 0), 0, 1.2);
        rig.craft.flaps[0].rotation.z = open;
        rig.craft.flaps[1].rotation.z = -open;
    }

    private poseGhost(race: RaceState, dt: number) {
        if (!this.ghost) return;
        const g = ghostAt(this.ghostData, race.time);
        this.ghost.craft.group.visible = !!g && race.status === "racing";
        if (!g) return;
        const fake = {
            progress: g.progress,
            lateral: g.lateral,
            lateralVelocity: 0,
            drift: 0,
            airborne: 0,
            stun: 0,
        } as Racer;
        this.poseRig(this.ghost, fake, dt, true);
    }

    private poseProjectiles(race: RaceState) {
        const used = new Map<WeaponType, number>();
        for (const shot of race.projectiles) {
            const pool = this.projectiles.get(shot.type);
            if (!pool) continue;
            const i = used.get(shot.type) ?? 0;
            if (i >= pool.length) continue;
            used.set(shot.type, i + 1);
            const m = pool[i];
            this.frames!.at(shot.progress / LAP_LENGTH, this.f);
            const bob = shot.type === "mine" ? 0.55 + Math.sin(this.time * 6 + shot.id) * 0.08 : 0.9;
            m.position.copy(this.f.p).addScaledVector(this.f.r, shot.lateral).addScaledVector(this.f.n, bob);
            frameQuaternion(this.f, 0, this.q);
            m.quaternion.copy(this.q);
            m.visible = true;
            if (shot.type === "rocket" && this.ts.particles > 0)
                this.effects.burst(m.position, this.colour.setHex(0xffa030), EXHAUST, 1);
        }
        for (const [type, pool] of this.projectiles)
            for (let i = used.get(type) ?? 0; i < pool.length; i++) pool[i].visible = false;
    }

    // ---- Particles -----------------------------------------------------------------------------

    private port(rig: Rig, i: number, out: THREE.Vector3) {
        return out.copy(rig.craft.ports[i]).applyMatrix4(rig.craft.group.matrixWorld);
    }

    private emit(race: RaceState, dt: number) {
        const pl = this.player!;
        pl.craft.group.updateMatrixWorld(true);
        const near = (rig: Rig) =>
            rig.craft.group.position.distanceToSquared(pl.craft.group.position) < FX_RANGE * FX_RANGE;
        const rigs: [Rig, Racer][] = [
            [pl, race.player],
            ...race.rivals.map((r): [Rig, Racer] => [this.rivals[r.id - 1], r]),
        ];
        const calm = this.calm ? 0.4 : 1;
        for (const [rig, r] of rigs) {
            if (rig !== pl && !near(rig)) continue;
            if (rig === pl && race.wrecked) continue;
            rig.craft.group.updateMatrixWorld(true);
            const boosting = r.padBoost > 0 || (rig === pl && race.boostInput && r.boost > 0.18);
            const rate = r.speed / 110 + (boosting ? 1 : 0);
            if (rate < 0.08) continue;
            for (let i = 0; i < 3; i++) {
                this.colour.setHex(boosting ? 0xffa030 : i === 2 ? 0x00eaff : r.colour);
                this.effects.burst(
                    this.port(rig, i, this.p),
                    this.colour,
                    boosting ? FLAME : EXHAUST,
                    Math.max(1, Math.round((boosting ? 5 : 2) * rate * calm * (dt * 60)))
                );
            }
            if (r.drift > 0.5 && Math.abs(r.lateralVelocity) > 3 && this.ts.extras > 0) {
                rig.craft.flaps[r.lateralVelocity > 0 ? 1 : 0].getWorldPosition(this.p);
                this.effects.burst(this.p, this.colour.setHex(0xffe08a), SCRAPE, 2);
            }
            if (r.repairing)
                this.effects.burst(this.p.copy(rig.craft.group.position), this.colour.setHex(0x40ff9a), MOTES, 2);
        }
        // Scraping the wall: sparks from the side that is touching.
        const edge = race.track.width * 0.47;
        if (Math.abs(race.player.lateral) >= edge && !race.wrecked && race.player.speed > 5) {
            const side = Math.sign(race.player.lateral);
            this.p
                .copy(pl.craft.group.position)
                .addScaledVector(this.f.r.setFromMatrixColumn(pl.craft.group.matrixWorld, 0), side * 1.2);
            this.effects.burst(this.p, this.colour.setHex(0xffd27a), SCRAPE, Math.round(5 * calm));
        }
    }

    /** Reacts to a race event with a burst at the right place. */
    event(e: RaceEvent) {
        const pl = this.player;
        if (!pl) return;
        const at = (rig: Rig | undefined) => (rig ? this.p.copy(rig.craft.group.position) : this.p.set(0, 0, 0));
        switch (e.type) {
            case "pickup":
                this.effects.burst(at(pl), this.colour.setHex(0x66f0ff), BURST, 30);
                break;
            case "pad":
                this.effects.burst(at(pl), this.colour.setHex(0xffa030), BURST, 34);
                break;
            case "fire":
                this.effects.burst(
                    at(pl).addScaledVector(this.f.t, 1.6),
                    this.colour.setHex(WEAPON_COLOUR[e.weapon]),
                    BURST,
                    14
                );
                break;
            case "hit": {
                const target = this.rivals[e.target - 1];
                this.effects.burst(at(target), this.colour.setHex(WEAPON_COLOUR[e.weapon]), BURST, 46);
                break;
            }
            case "hurt":
                this.effects.burst(at(pl), this.colour.setHex(0xff3e6c), BURST, 40);
                this.shake = this.calm ? 0 : 0.7;
                break;
            case "wall":
                this.shake = this.calm ? 0 : Math.max(this.shake, 0.25 + e.impact * 0.4);
                break;
            case "launch":
                if (e.result === "perfect") this.effects.burst(at(pl), this.colour.setHex(0xffa030), BURST, 50);
                break;
            case "wreck":
                this.effects.burst(
                    at(pl),
                    this.colour.setHex(0xff7a30),
                    { ...BURST, n: 160, speed: 11, life: 1.4, size: 2.6 },
                    160
                );
                this.effects.burst(
                    at(pl),
                    this.colour.setHex(0xffe9a0),
                    { ...BURST, n: 70, speed: 5, life: 1, size: 2 },
                    70
                );
                this.shake = this.calm ? 0 : 1;
                break;
            default:
                break;
        }
    }

    // ---- Camera and light ----------------------------------------------------------------------

    private updateCamera(race: RaceState, dt: number, mode: CameraMode) {
        const rig = this.player!,
            pr = race.player,
            cam = this.camera,
            f = this.f;
        this.frames!.at(pr.progress / LAP_LENGTH, f);
        const base = this.p.copy(rig.craft.group.position);
        const surge = clamp(pr.speed / 120, 0, 1.2) + (pr.padBoost > 0 ? 0.35 : 0);
        const targetFov = (mode === "cockpit" ? 78 : 66) + surge * (this.calm ? 6 : 22);
        this.fov += (targetFov - this.fov) * (1 - Math.exp(-dt * 4));
        if (Math.abs(cam.fov - this.fov) > 0.05) {
            cam.fov = this.fov;
            cam.updateProjectionMatrix();
        }
        const finished = race.status === "finished" || race.wrecked;
        const useMode: CameraMode = finished ? "cinematic" : mode;
        const upK = 1 - Math.exp(-dt * 5);
        if (useMode === "cinematic") {
            this.cinematicAngle += dt * (finished ? 0.35 : 0.22);
            const r = finished ? 9 : 11;
            this.camPos.set(
                base.x + Math.sin(this.cinematicAngle) * r,
                base.y + 2.6 + Math.sin(this.cinematicAngle * 0.7) * 1.4,
                base.z + Math.cos(this.cinematicAngle) * r
            );
            this.camLook.copy(base);
            cam.up.lerp(f.n, upK).normalize();
        } else if (useMode === "cockpit") {
            this.camPos.copy(base).addScaledVector(f.n, 0.5).addScaledVector(f.t, 0.9);
            this.camLook.copy(base).addScaledVector(f.t, 24).addScaledVector(f.n, 0.4);
            cam.up.lerp(f.n, upK).normalize();
        } else {
            const back = 6.6 + pr.speed * 0.012 + (pr.padBoost > 0 ? 0.8 : 0);
            this.camPos
                .copy(base)
                .addScaledVector(f.t, -back)
                .addScaledVector(f.n, 2.5 - surge * 0.25);
            this.camLook.copy(base).addScaledVector(f.t, 9).addScaledVector(f.n, 0.7);
            cam.up.lerp(f.n, upK).normalize();
        }
        // Chase lag: the camera trails the ideal spot a touch, so acceleration and bends read. Far from
        // it (a new race, a restart) it snaps rather than flying across the circuit.
        if (!this.camReady || useMode === "cockpit" || cam.position.distanceToSquared(this.camPos) > 900)
            cam.position.copy(this.camPos);
        else cam.position.lerp(this.camPos, 1 - Math.exp(-dt * (useMode === "chase" ? 9 : 4)));
        this.camReady = true;
        if (this.shake > 0.01) {
            const s = this.shake * 0.12;
            cam.position.x += (Math.random() - 0.5) * s;
            cam.position.y += (Math.random() - 0.5) * s;
            cam.position.z += (Math.random() - 0.5) * s;
            this.shake *= Math.exp(-dt * 6);
        }
        cam.lookAt(this.camLook);
    }

    /** Puts the camera in a slow orbit around the start line: the attract view behind the menu. */
    orbit(dt: number) {
        if (!this.frames) return;
        this.frames.at(0.02, this.f);
        this.cinematicAngle += dt * 0.12;
        this.camPos.set(
            this.f.p.x + Math.sin(this.cinematicAngle) * 26,
            this.f.p.y + 9,
            this.f.p.z + Math.cos(this.cinematicAngle) * 26
        );
        this.camera.position.copy(this.camPos);
        this.camera.up.set(0, 1, 0);
        this.camera.lookAt(this.f.p.x, this.f.p.y + 2, this.f.p.z);
        this.camReady = false;
    }

    private updateLights() {
        if (!this.sun.castShadow) return;
        const at = this.player!.craft.group.position,
            dir = this.v.set(...this.look.sunDir).normalize();
        // Snap the shadow rig to whole texels so shadows don't shimmer as the craft moves.
        const texel = 112 / this.sun.shadow.mapSize.x;
        this.p.set(
            Math.round(at.x / texel) * texel,
            Math.round(at.y / texel) * texel,
            Math.round(at.z / texel) * texel
        );
        this.sun.target.position.copy(this.p);
        this.sun.position.copy(this.p).addScaledVector(dir, 150);
    }

    /** Releases every GPU resource. */
    dispose() {
        this.unload();
        this.sky.dispose();
        this.planet?.dispose();
        this.clouds?.dispose();
        this.weather?.dispose();
        this.dust.dispose();
        this.composer.dispose();
        this.renderer.dispose();
        this.renderer.domElement.remove();
    }
}
