/**
 * Weather — rain, snow, ash and blowing sand over the island, and waterfalls (or lavafalls)
 * pouring off its edge. Every drop is a loose micro voxel moved entirely on the GPU.
 *
 * Purpose
 *   Weather that suits each land at almost no cost: one instanced cube per drop, its motion a
 *   function of time and a per-drop seed in the vertex shader, so the CPU does nothing per frame
 *   but set a few uniforms.
 *
 * Highlights
 *   - Drops are cubes (stretched for rain), never sprites: the world's macro / micro voxel rule.
 *   - Fog applies, so distant drops fade with the land.
 *
 * See also: render/view.ts (owner), render/palettes.ts (kinds per circuit), render/tier.ts;
 * CONTRIBUTING.md "9. Look and feel".
 */
import * as THREE from "three";

import type { WeatherKind } from "./palettes";

/** Drop box around the camera target: width (world units), and the band of heights they fall through. */
const BOX = 80,
    Y0 = -5,
    HEIGHT = 26;
/** Per kind: fall speed, wind drift speed, sideways wobble, and the drop's edge (x, y, z). */
const KINDS: Record<WeatherKind, { fall: number; drift: number; wobble: number; size: [number, number, number] }> = {
    rain: { fall: 16, drift: 1.2, wobble: 0, size: [0.07, 0.8, 0.07] },
    snow: { fall: 2.2, drift: 1.2, wobble: 0.6, size: [0.2, 0.2, 0.2] },
    ash: { fall: 1.2, drift: 1, wobble: 0.8, size: [0.14, 0.14, 0.14] },
    sand: { fall: 0.8, drift: 9, wobble: 0.3, size: [0.1, 0.1, 0.1] },
};
/** Share of ash drops that are glowing embers. */
const EMBERS = 0.08;
/** Waterfalls: seconds a drop takes to fall, the fall (world units), and the outward throw. */
const FALL_S = 2.2,
    FALL = 16,
    THROW = 0.9;

/** A basic material whose vertices are placed by `body` (GLSL that sets `transformed`). */
function shaderMaterial(attrs: string, uniforms: Record<string, THREE.IUniform>, body: string, glow: boolean) {
    const m = new THREE.MeshBasicMaterial({ toneMapped: !glow, fog: true });
    // Each body is its own program: the default cache key is this function's source, the same for all.
    m.customProgramCacheKey = () => body;
    m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, uniforms);
        sh.vertexShader = sh.vertexShader
            .replace(
                "#include <common>",
                `#include <common>\n${attrs}\nuniform float uTime;\nuniform float uLight;\nvarying vec3 vTint;`
            )
            .replace("#include <begin_vertex>", body);
        sh.fragmentShader = sh.fragmentShader
            .replace("#include <common>", "#include <common>\nvarying vec3 vTint;")
            .replace("vec4 diffuseColor = vec4( diffuse, opacity );", "vec4 diffuseColor = vec4( vTint, opacity );");
    };
    return m;
}

function cubes(count: number, attrs: Record<string, THREE.InstancedBufferAttribute>) {
    const g = new THREE.InstancedBufferGeometry().copy(new THREE.BoxGeometry(1, 1, 1) as never);
    for (const [k, a] of Object.entries(attrs)) g.setAttribute(k, a);
    g.instanceCount = count;
    return g;
}

/** Creates the pooled weather-drop system for rain, snow, ash or blowing sand. */
export function createWeather(scene: THREE.Scene, max: number) {
    const uniforms = {
        uTime: { value: 0 },
        uLight: { value: 1 },
        uAmount: { value: 0 },
        uCentre: { value: new THREE.Vector3() },
        uWind: { value: new THREE.Vector2(1, 0) },
        uMotion: { value: new THREE.Vector3() },
        uSize: { value: new THREE.Vector3() },
        uColor: { value: new THREE.Color() },
        uGlow: { value: new THREE.Color() },
        uEmbers: { value: 0 },
    };
    const seed = new Float32Array(max * 4);
    for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
    const geo = cubes(max, { aSeed: new THREE.InstancedBufferAttribute(seed, 4) });
    const body = /* glsl */ `
        // x, z: place in the box; y: phase of the fall; w: which share of the drops shows.
        vec3 fall = uMotion; // fall speed, drift speed, wobble
        float y = uCentre.y + ${Y0.toFixed(1)} + ${HEIGHT.toFixed(1)} * (1.0 - fract(aSeed.y + uTime * fall.x / ${HEIGHT.toFixed(1)}));
        vec2 p = (aSeed.xz - 0.5) * ${BOX.toFixed(1)} + uWind * uTime * fall.y;
        p += fall.z * vec2(sin(uTime * 1.3 + aSeed.w * 40.0), cos(uTime * 1.1 + aSeed.x * 40.0));
        // Wrap around the centre, anchored to the world.
        p = mod(p - uCentre.xz + ${(BOX / 2).toFixed(1)}, ${BOX.toFixed(1)}) - ${(BOX / 2).toFixed(1)} + uCentre.xz;
        float on = step(aSeed.w, uAmount);
        vec3 transformed = position * uSize * on + vec3(p.x, y, p.y);
        bool ember = fract(aSeed.w * 7.31) < uEmbers;
        vTint = (ember ? uGlow : uColor * uLight) * (0.85 + 0.3 * fract(aSeed.x * 13.7));
    `;
    const mat = shaderMaterial(
        "attribute vec4 aSeed;\nuniform float uAmount;\nuniform vec3 uCentre;\nuniform vec2 uWind;\nuniform vec3 uMotion;\nuniform vec3 uSize;\nuniform vec3 uColor;\nuniform vec3 uGlow;\nuniform float uEmbers;",
        uniforms,
        body,
        true
    );
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    // Always drawn (clear skies show no drops), so its shader compiles at warm-up, not mid-game.
    if (max > 0) scene.add(mesh);
    return {
        set(kind: WeatherKind, colour: THREE.Color, glow?: THREE.Color) {
            const k = KINDS[kind];
            uniforms.uMotion.value.set(k.fall, k.drift, k.wobble);
            uniforms.uSize.value.set(...k.size);
            uniforms.uColor.value.copy(colour);
            uniforms.uGlow.value.copy(glow ?? colour);
            uniforms.uEmbers.value = glow ? EMBERS : 0;
        },
        /** Removes the drops and releases their geometry and material. */
        dispose() {
            scene.remove(mesh);
            geo.dispose();
            mat.dispose();
        },
        update(t: number, centre: THREE.Vector3, amount: number, light: number, wind: THREE.Vector2) {
            uniforms.uTime.value = t;
            uniforms.uCentre.value.copy(centre);
            uniforms.uAmount.value = amount;
            uniforms.uLight.value = light;
            uniforms.uWind.value.copy(wind);
        },
    };
}
