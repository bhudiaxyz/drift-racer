/**
 * Sky — everything far away: the pixel-art sky dome, the voxel planet, and the speed dust.
 *
 * Purpose
 *   The backdrop behind every circuit. The dome is a camera-following sphere with a fragment shader:
 *   a banded day or dusk gradient with a sun, and over it (on night and space worlds) a posterised
 *   fBm nebula and sparse stars, sampled on a coarse direction grid so every patch is a chunky pixel.
 *   The nebula's GLSL is adapted from trench-run's SpaceSky (itself from voxel-planet's sky).
 *
 * Highlights
 *   - The dome is drawn after the opaque scene at the far plane, so its noise runs only where the
 *     road, terrain and craft leave the sky open; `octaves` (render/tier.ts `sky`) trims it.
 *   - VoxelPlanet: a shell of cubes banded by latitude and noise, with optional rings, one instanced
 *     draw, unlit with the sun's light baked into the colours.
 *   - SpeedDust: line streaks that rush past the camera, longer the faster the craft flies.
 *
 * See also: render/palettes.ts (Look.space), render/view.ts (owner), trench-run's render/backdrop.ts.
 */
import * as THREE from "three";
import { clamp, rng } from "../lib/math";
import { fbm, noise3 } from "../lib/noise";
import type { Look } from "./palettes";

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
    vDir = position;
    // At the far plane (z = w): drawn after the opaque scene with the depth test on, the fragment
    // shader only runs where nothing nearer has been drawn.
    gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.0)).xyww;
}`;

const FRAG = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uNebA;
uniform vec3 uNebB;
uniform vec3 uStar;
uniform vec3 uDrift;
uniform float uTime;
uniform float uPix;
uniform float uNeb;
uniform float uStars;

float h3(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float n3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
        mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y),
        f.z);
}
float fbm(vec3 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < OCTAVES; i++) {
        s += a * n3(p);
        p = p * 2.03 + vec3(1.7, 9.2, 3.1);
        a *= 0.5;
    }
    return s;
}
void main() {
    vec3 d = normalize(vDir);
    // Banded gradient: horizon to zenith, held flat and dark below the horizon, then posterised.
    float up = clamp(d.y, 0.0, 1.0);
    vec3 col = mix(uHorizon, uTop, pow(up, 0.5));
    col = mix(col, uHorizon * 0.6, clamp(-d.y * 3.0, 0.0, 1.0));
    float sd = max(dot(d, uSunDir), 0.0);
    col += uSunCol * (pow(sd, 900.0) * 4.0 + pow(sd, 18.0) * 0.2 + pow(sd, 4.0) * 0.02);
    col = floor(col * 9.0 + 0.5) / 9.0;
    if (uNeb > 0.0) {
        // The nebula on a coarse direction grid: each patch is a chunky pixel.
        vec3 q = normalize((floor(d * uPix) + 0.5) / uPix);
        vec3 p = q * 2.4 + uDrift;
        float n1 = fbm(p);
        float n2 = fbm(p * 2.1 + vec3(7.3, 1.1, 4.9));
        float neb = smoothstep(0.46, 0.80, n1);
        vec3 nc = mix(uNebB, uNebA, smoothstep(0.35, 0.75, n2)) * neb * (0.25 + 0.55 * n2);
        float bd = dot(q, normalize(vec3(0.25, 0.92, 0.3))) * 3.2;
        nc += mix(uNebB, uStar, 0.35) * exp(-bd * bd) * 0.22 * (0.5 + n1);
        nc = floor(nc * 6.0 + 0.5) / 6.0;
        col += nc * uNeb * smoothstep(-0.02, 0.12, d.y);
    }
    if (uStars > 0.0) {
        // Stars: one cell, one pixel, fading toward the horizon glow.
        vec3 sc = floor(d * uPix * 1.7);
        float r = h3(sc);
        float st = step(0.99525, r);
        float tw = 0.65 + 0.35 * sin(uTime * 2.0 + r * 60.0);
        float mag = (r - 0.99525) / 0.00475;
        col += uStar * st * tw * (0.6 + 1.6 * mag) * mix(0.4, 1.0, mag) * 0.3 * uStars * smoothstep(-0.05, 0.25, d.y);
    }
    gl_FragColor = vec4(col, 1.0);
}`;

/** The pixel-art sky dome. */
export class Sky {
    readonly mesh: THREE.Mesh;
    private readonly mat: THREE.ShaderMaterial;

    /** `octaves`: nebula noise octaves; `pixels`: direction-grid cells per radian-ish (higher is finer). */
    constructor(octaves = 4, pixels = 150) {
        this.mat = new THREE.ShaderMaterial({
            defines: { OCTAVES: octaves },
            vertexShader: VERT,
            fragmentShader: FRAG,
            uniforms: {
                uTop: { value: new THREE.Color() },
                uHorizon: { value: new THREE.Color() },
                uSunDir: { value: new THREE.Vector3(0, 1, 0) },
                uSunCol: { value: new THREE.Color() },
                uNebA: { value: new THREE.Color() },
                uNebB: { value: new THREE.Color() },
                uStar: { value: new THREE.Color(0xd8e6ff) },
                uDrift: { value: new THREE.Vector3() },
                uTime: { value: 0 },
                uPix: { value: pixels },
                uNeb: { value: 0 },
                uStars: { value: 0 },
            },
            side: THREE.BackSide,
            depthWrite: false,
            fog: false,
        });
        this.mesh = new THREE.Mesh(new THREE.SphereGeometry(700, 32, 20), this.mat);
        // Last of the opaque objects (transparent ones always follow), so it shades only open sky.
        this.mesh.renderOrder = 1000;
        this.mesh.frustumCulled = false;
    }

    /** Recolours the sky for a circuit's look. */
    setLook(look: Look) {
        const u = this.mat.uniforms;
        u.uTop.value.setHex(look.skyTop);
        u.uHorizon.value.setHex(look.skyHorizon);
        u.uSunDir.value.set(...look.sunDir).normalize();
        u.uSunCol.value.setHex(look.sun).multiplyScalar(look.space ? 0.5 : 0.35);
        u.uStars.value = look.stars ? 1 : 0;
        u.uNeb.value = look.space ? 0.55 : look.stars ? 0.22 : 0;
        const neb = look.space ?? { nebA: look.skyHorizon, nebB: look.skyTop, star: 0xd8e6ff };
        u.uNebA.value.setHex(neb.nebA);
        u.uNebB.value.setHex(neb.nebB);
        u.uStar.value.setHex(neb.star);
    }

    /** Follows the camera and drifts the nebula. */
    update(t: number, camera: THREE.Vector3) {
        this.mesh.position.copy(camera);
        this.mat.uniforms.uTime.value = t;
        this.mat.uniforms.uDrift.value.set(t * 0.004, t * 0.0015, t * 0.003);
    }

    dispose() {
        this.mesh.geometry.dispose();
        this.mat.dispose();
    }
}

// ---- Voxel planet ---------------------------------------------------------------------------------

const lerpColor = (a: number, b: number, k: number) => new THREE.Color(a).lerp(new THREE.Color(b), clamp(k, 0, 1));

/** A planet of cubes with its rings, hung far off in the sky and moving with the camera. */
export class VoxelPlanet {
    readonly group = new THREE.Group();
    private readonly mesh: THREE.InstancedMesh;
    private readonly ring: THREE.InstancedMesh | null;

    /** `body` and `ring` are colours; `radius` is in cubes; cubes are `cube` world units across. */
    constructor(body: number, ringColour: number, seed: number, radius = 14, cube = 7) {
        const noise = noise3(seed),
            r = rng(seed);
        const cells: { p: THREE.Vector3; c: THREE.Color }[] = [];
        const sun = new THREE.Vector3(-0.5, 0.55, 0.7).normalize();
        for (let x = -radius; x <= radius; x++)
            for (let y = -radius; y <= radius; y++)
                for (let z = -radius; z <= radius; z++) {
                    const d = Math.hypot(x, y, z);
                    // A shell one cube thick, facing the viewer's side only (the far half is never seen).
                    if (d > radius || d < radius - 1.15 || z < -radius * 0.35) continue;
                    const n = new THREE.Vector3(x, y, z).normalize(),
                        band =
                            Math.sin(n.y * 7 + fbm(noise, [n.x * 2, n.y * 2, n.z * 2], { octaves: 3 }) * 3) * 0.5 + 0.5;
                    const light = clamp(0.35 + 0.75 * n.dot(sun), 0.12, 1.1);
                    const c = lerpColor(body, 0xffffff, band * 0.28).multiplyScalar(light);
                    if (r() < 0.012) c.lerp(new THREE.Color(0xffffff), 0.35);
                    cells.push({ p: new THREE.Vector3(x, y, z).multiplyScalar(cube), c });
                }
        const geom = new THREE.BoxGeometry(cube * 0.96, cube * 0.96, cube * 0.96),
            mat = new THREE.MeshBasicMaterial({ fog: false, toneMapped: false });
        this.mesh = new THREE.InstancedMesh(geom, mat, cells.length);
        const m = new THREE.Matrix4();
        cells.forEach((cell, i) => {
            this.mesh.setMatrixAt(i, m.makeTranslation(cell.p.x, cell.p.y, cell.p.z));
            this.mesh.setColorAt(i, cell.c);
        });
        this.mesh.frustumCulled = false;
        this.group.add(this.mesh);
        // Rings: a flat annulus of cubes, tilted.
        const ringCells: THREE.Vector3[] = [];
        for (let a = 0; a < 360; a += 3)
            for (let k = radius * 1.35; k < radius * 1.9; k += 1) {
                const rad = (a * Math.PI) / 180;
                if (r() < 0.55)
                    ringCells.push(
                        new THREE.Vector3(Math.cos(rad) * k, 0, Math.sin(rad) * k).multiplyScalar(cube).round()
                    );
            }
        if (ringColour && ringCells.length) {
            this.ring = new THREE.InstancedMesh(
                new THREE.BoxGeometry(cube * 0.7, cube * 0.3, cube * 0.7),
                new THREE.MeshBasicMaterial({ fog: false, toneMapped: false }),
                ringCells.length
            );
            ringCells.forEach((p, i) => {
                this.ring!.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z));
                this.ring!.setColorAt(i, lerpColor(ringColour, 0x000000, 0.15 + 0.5 * r()).multiplyScalar(0.8));
            });
            this.ring.rotation.set(0.5, 0, 0.35);
            this.ring.frustumCulled = false;
            this.group.add(this.ring);
        } else this.ring = null;
    }

    /** Places the planet `distance` away from the camera in `direction`. */
    update(camera: THREE.Vector3, direction: THREE.Vector3, distance: number) {
        this.group.position.copy(camera).addScaledVector(direction, distance);
    }

    dispose() {
        for (const m of [this.mesh, this.ring]) {
            m?.geometry.dispose();
            (m?.material as THREE.Material | undefined)?.dispose();
        }
    }
}

// ---- Speed dust ----------------------------------------------------------------------------------

const DUST_FAR = -90,
    DUST_NEAR = 12;
/** Streaks that rush toward the camera, longer and brighter the faster the craft flies. Child of the camera. */
export class SpeedDust {
    readonly lines: THREE.LineSegments;
    private readonly pos: Float32Array;
    private readonly base: Float32Array;
    private readonly count: number;
    private readonly random = rng(5);

    constructor(count = 160, colour = 0xbfe8ff) {
        this.count = count;
        this.pos = new Float32Array(count * 6);
        this.base = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) this.seed(i, true);
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
        this.lines = new THREE.LineSegments(
            g,
            new THREE.LineBasicMaterial({ color: colour, transparent: true, opacity: 0, toneMapped: false, fog: false })
        );
        this.lines.frustumCulled = false;
        this.lines.visible = false;
    }

    private seed(i: number, anywhere: boolean) {
        const r = this.random,
            a = r() * Math.PI * 2,
            rad = 3 + r() * 16;
        this.base[i * 3] = Math.cos(a) * rad;
        this.base[i * 3 + 1] = Math.sin(a) * rad * 0.6;
        this.base[i * 3 + 2] = anywhere ? DUST_FAR + r() * (DUST_NEAR - DUST_FAR) : DUST_FAR;
    }

    /** `speed`: craft speed in world units per second; `dt`: seconds; `amount` 0..1 scales opacity. */
    update(speed: number, dt: number, amount: number) {
        const mat = this.lines.material as THREE.LineBasicMaterial;
        mat.opacity = clamp(amount, 0, 1) * 0.5;
        this.lines.visible = amount > 0.02;
        if (!this.lines.visible) return;
        const len = Math.min(16, 0.4 + speed * 0.09),
            // The camera looks down -z: streaks move toward +z (the camera) and recycle past it.
            step = speed * dt * 0.7;
        for (let i = 0; i < this.count; i++) {
            let z = this.base[i * 3 + 2] + step;
            if (z > DUST_NEAR) {
                this.seed(i, false);
                z = this.base[i * 3 + 2];
            } else this.base[i * 3 + 2] = z;
            const x = this.base[i * 3],
                y = this.base[i * 3 + 1],
                j = i * 6,
                p = this.pos;
            p[j] = p[j + 3] = x;
            p[j + 1] = p[j + 4] = y;
            p[j + 2] = z;
            p[j + 5] = z - len;
        }
        (this.lines.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }

    dispose() {
        this.lines.geometry.dispose();
        (this.lines.material as THREE.Material).dispose();
    }
}
