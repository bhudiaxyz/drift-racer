/** Deterministic, renderer-independent anti-gravity racing simulation. */
import { clamp, lerp, rng } from "../lib/math";
import { trackProfile } from "./track-engineering";
import { controlledDriftCharge } from "./physics";
import { rivalPace } from "./ai/difficulty";

export interface TrackPoint {
    x: number;
    y: number;
    z: number;
}
export interface TrackDefinition {
    name: string;
    world: string;
    seed: number;
    points: TrackPoint[];
    laps: number;
    width: number;
    biome: "city" | "ice" | "volcanic";
    loop?: [number, number];
    corkscrew?: [number, number];
    jump?: [number, number];
}
export interface CraftDefinition {
    id: string;
    name: string;
    team: string;
    colour: number;
    acceleration: number;
    topSpeed: number;
    handling: number;
    grip: number;
    shield: number;
    weaponPower: number;
}
export const CRAFT: CraftDefinition[] = [
    {
        id: "vanta",
        name: "VANTA VX-9",
        team: "VANTA DYNAMICS",
        colour: 0x62f5ff,
        acceleration: 1.08,
        topSpeed: 1,
        handling: 1.12,
        grip: 1.1,
        shield: 1,
        weaponPower: 1,
    },
    {
        id: "nyx",
        name: "NYX R-4",
        team: "NIGHT//SHIFT",
        colour: 0xff5b9b,
        acceleration: 1.2,
        topSpeed: 0.94,
        handling: 1.16,
        grip: 0.94,
        shield: 0.88,
        weaponPower: 1.08,
    },
    {
        id: "ion",
        name: "ION STRIDER",
        team: "ION WORKS",
        colour: 0x8c7dff,
        acceleration: 0.96,
        topSpeed: 1.12,
        handling: 0.92,
        grip: 1.04,
        shield: 1.08,
        weaponPower: 1.12,
    },
    {
        id: "solace",
        name: "SOLACE GT",
        team: "SOLACE MOTORSPORT",
        colour: 0xffc15c,
        acceleration: 1.02,
        topSpeed: 1.04,
        handling: 1.02,
        grip: 1.12,
        shield: 1.16,
        weaponPower: 0.94,
    },
];
export const TRACKS: TrackDefinition[] = [
    {
        name: "NEON CAUSEWAY",
        world: "VOLT CITY",
        seed: 31,
        laps: 3,
        width: 13,
        biome: "city",
        loop: [0.28, 0.39],
        corkscrew: [0.68, 0.78],
        points: [
            { x: 0, y: 0, z: 0 },
            { x: 30, y: 2, z: -8 },
            { x: 56, y: 8, z: -28 },
            { x: 66, y: 16, z: -60 },
            { x: 46, y: 21, z: -92 },
            { x: 8, y: 12, z: -106 },
            { x: -34, y: 4, z: -94 },
            { x: -62, y: 0, z: -62 },
            { x: -66, y: 5, z: -24 },
            { x: -42, y: 11, z: 8 },
            { x: -10, y: 5, z: 18 },
        ],
    },
    {
        name: "FROST CIRCUIT",
        world: "CRYO RIDGE",
        seed: 79,
        laps: 3,
        width: 13,
        biome: "ice",
        loop: [0.52, 0.64],
        corkscrew: [0.19, 0.29],
        jump: [0.78, 0.84],
        points: [
            { x: 0, y: 0, z: 0 },
            { x: 38, y: 4, z: -12 },
            { x: 60, y: 12, z: -42 },
            { x: 44, y: 22, z: -78 },
            { x: 4, y: 26, z: -94 },
            { x: -40, y: 14, z: -82 },
            { x: -64, y: 4, z: -48 },
            { x: -50, y: 0, z: -10 },
            { x: -18, y: 7, z: 18 },
        ],
    },
    {
        name: "EMBER RUN",
        world: "ASHEN FRONTIER",
        seed: 127,
        laps: 3,
        width: 13,
        biome: "volcanic",
        loop: [0.34, 0.45],
        corkscrew: [0.72, 0.83],
        jump: [0.12, 0.18],
        points: [
            { x: 0, y: 0, z: 0 },
            { x: 24, y: 4, z: -18 },
            { x: 54, y: 14, z: -18 },
            { x: 76, y: 20, z: -48 },
            { x: 54, y: 10, z: -82 },
            { x: 20, y: 3, z: -94 },
            { x: -16, y: 8, z: -82 },
            { x: -44, y: 18, z: -52 },
            { x: -54, y: 8, z: -16 },
            { x: -28, y: 0, z: 10 },
        ],
    },
];
export type WeaponType = "pulse" | "rocket" | "mine" | "shield";
export interface Projectile {
    id: number;
    owner: number;
    type: WeaponType;
    progress: number;
    lateral: number;
    life: number;
}
export interface Racer {
    id: number;
    name: string;
    colour: number;
    progress: number;
    lateral: number;
    lateralVelocity: number;
    speed: number;
    drift: number;
    boost: number;
    lap: number;
    finished: boolean;
    finishTime: number;
    hull: number;
    shield: number;
    weapon: WeaponType | null;
    weaponCooldown: number;
    stun: number;
    craftId: string;
    airborne: number;
}
export interface RaceState {
    time: number;
    paused: boolean;
    countdown: number;
    player: Racer;
    rivals: Racer[];
    steer: number;
    throttle: number;
    brake: number;
    airbrake: number;
    boostInput: boolean;
    fireInput: boolean;
    weaponCycle: number;
    lapTimes: number[];
    lastLap: number;
    bestLap: number;
    status: "grid" | "racing" | "finished";
    projectiles: Projectile[];
    nextProjectile: number;
    pickupIndex: number;
    pickupFlash: number;
    position: number;
    craft: CraftDefinition;
    track: TrackDefinition;
}
const rivalNames = ["KAIRO", "NYX", "VECTOR", "SABLE", "ION"];
function racer(id: number, name: string, colour: number, progress: number, lateral: number, craftId: string): Racer {
    const craft = CRAFT.find((c) => c.id === craftId) ?? CRAFT[0];
    return {
        id,
        name,
        colour,
        progress,
        lateral,
        lateralVelocity: 0,
        speed: 0,
        drift: 0,
        boost: 0,
        lap: 0,
        finished: false,
        finishTime: 0,
        hull: 100,
        shield: 100 * craft.shield,
        weapon: null,
        weaponCooldown: 0,
        stun: 0,
        craftId,
        airborne: 0,
    };
}
export function makeRace(track: TrackDefinition, seed = 1, craft = CRAFT[0]): RaceState {
    const random = rng(seed + track.seed);
    const rivals = Array.from({ length: 5 }, (_, i) =>
        racer(
            i + 1,
            rivalNames[i],
            [0xff5b9b, 0xffc15c, 0x8c7dff, 0x7ce8c4, 0xff754d][i],
            -2.5 - i * 1.1,
            (random() - 0.5) * 1.5,
            CRAFT[(i + 1) % CRAFT.length].id
        )
    );
    return {
        time: 0,
        paused: false,
        countdown: 3,
        player: racer(0, "PILOT", craft.colour, 0, 0, craft.id),
        rivals,
        steer: 0,
        throttle: 0,
        brake: 0,
        airbrake: 0,
        boostInput: false,
        fireInput: false,
        weaponCycle: 0,
        lapTimes: [],
        lastLap: 0,
        bestLap: 0,
        status: "grid",
        projectiles: [],
        nextProjectile: 1,
        pickupIndex: 0,
        pickupFlash: 0,
        position: 1,
        craft,
        track,
    };
}
const LAP_LENGTH = 100;
function fire(s: RaceState, p: Racer) {
    if (!s.fireInput || p.weaponCooldown > 0 || !p.weapon) return;
    const type = p.weapon;
    if (type === "shield") {
        p.shield = Math.min(100 * s.craft.shield, p.shield + 42 * s.craft.shield);
        p.weapon = null;
        p.weaponCooldown = 0.5;
        return;
    }
    s.projectiles.push({
        id: s.nextProjectile++,
        owner: p.id,
        type,
        progress: p.progress + (type === "mine" ? -1.2 : 1.8),
        lateral: p.lateral,
        life: type === "mine" ? 5 : 2.5,
    });
    p.weapon = null;
    p.weaponCooldown = 0.32;
}
function updateRacer(r: Racer, dt: number, speedTarget: number) {
    const craft = CRAFT.find((c) => c.id === r.craftId) ?? CRAFT[0];
    r.weaponCooldown = Math.max(0, r.weaponCooldown - dt);
    r.stun = Math.max(0, r.stun - dt);
    r.shield = Math.min(100 * craft.shield, r.shield + dt * 0.8);
    r.speed = lerp(
        r.speed,
        r.stun > 0 ? 0 : speedTarget,
        dt * (r.speed < speedTarget ? 2.2 * craft.acceleration : 3.1)
    );
}
export function updateRace(s: RaceState, dt: number) {
    if (s.paused || s.status === "finished") return;
    dt = clamp(dt, 0, 0.04);
    s.pickupFlash = Math.max(0, s.pickupFlash - dt);
    if (s.countdown > 0) {
        const wait = s.countdown;
        s.countdown = Math.max(0, wait - dt);
        if (wait >= dt) return;
        dt -= wait;
    }
    s.time += dt;
    s.status = "racing";
    const p = s.player,
        c = s.craft;
    const requestedSpeed = Math.max(0, s.throttle * 112 * c.topSpeed - s.brake * 68);
    updateRacer(p, dt, requestedSpeed);
    const profile = trackProfile(s.track, (((p.progress % LAP_LENGTH) + LAP_LENGTH) % LAP_LENGTH) / LAP_LENGTH);
    p.airborne = profile.jump;
    p.drift = lerp(p.drift, s.airbrake ? 1 : 0, 1 - Math.exp(-dt * 7));
    const grip = c.grip * (1 - p.drift * 0.58);
    const lateralAccel = s.steer * (3.1 + p.speed * 0.06) * c.handling * (1 - p.drift * 0.24) * (1 - p.airborne * 0.35);
    p.lateralVelocity += lateralAccel * dt;
    // Grip is velocity-based: airbrakes preserve a controlled slide, while normal steering recentres the craft.
    p.lateralVelocity *= Math.exp(-dt * (0.65 + grip * 3.6));
    p.lateralVelocity += -p.lateral * grip * 0.24 * dt;
    p.lateral += p.lateralVelocity * dt;
    const edge = s.track.width * 0.47,
        wall = s.track.width * 0.64;
    if (Math.abs(p.lateral) > edge) {
        const impact = clamp((Math.abs(p.lateral) - edge) / (wall - edge), 0, 1);
        p.speed = Math.max(0, p.speed - dt * (5 + impact * 34));
        p.lateralVelocity *= -0.32;
        p.hull = Math.max(0, p.hull - dt * (impact * 7));
        p.stun = Math.max(p.stun, impact * 0.12);
        if (Math.abs(p.lateral) > wall) p.lateral = Math.sign(p.lateral) * wall;
    }
    // A little speed is traded for aggressive sideways slip; craft-specific grip changes the trade-off.
    p.speed = Math.max(0, p.speed - dt * Math.abs(p.lateralVelocity) * p.drift * 0.055);
    const lateralSlip = Math.abs(p.lateralVelocity);
    const driftCharge = controlledDriftCharge(s.throttle, p.speed, lateralSlip, s.steer, s.airbrake);
    p.boost = driftCharge > 0 ? Math.min(1, p.boost + dt * driftCharge) : Math.max(0, p.boost - dt * 0.3);
    if (s.boostInput && p.boost > 0.18) {
        p.speed = Math.min(132 * c.topSpeed, p.speed + dt * (27 + 12 * p.boost));
        p.boost = Math.max(0, p.boost - dt * 0.52);
    }
    p.airborne = Math.max(0, p.airborne - dt);
    p.progress += p.speed * dt * 0.045;
    const pickup = Math.floor(p.progress / 18);
    if (pickup > s.pickupIndex && Math.abs(p.lateral) < s.track.width * 0.4) {
        p.weapon = p.weapon ?? (["pulse", "rocket", "shield", "mine"] as WeaponType[])[(pickup + s.weaponCycle) % 4];
        s.pickupIndex = pickup;
        s.pickupFlash = 0.9;
    }
    fire(s, p);
    p.lap = Math.floor(p.progress / LAP_LENGTH);
    if (p.lap > 0 && s.lapTimes.length < p.lap) {
        const lapTime = s.time - s.lastLap;
        s.lapTimes.push(lapTime);
        s.bestLap = s.bestLap ? Math.min(s.bestLap, lapTime) : lapTime;
        s.lastLap = s.time;
    }
    if (p.lap >= s.track.laps) {
        p.finished = true;
        p.finishTime = s.time;
        s.status = "finished";
    }
    for (const r of s.rivals) {
        if (r.finished) continue;
        const skill = 0.99 + (r.id % 3) * 0.035,
            gap = p.progress - r.progress;
        const rivalCraft = CRAFT.find((x) => x.id === r.craftId) ?? CRAFT[0];
        updateRacer(r, dt, 112 * rivalCraft.topSpeed * rivalPace(skill, gap));
        r.progress += r.speed * dt * 0.045;
        // Each pilot owns a preferred racing line, then shifts lanes to avoid the player and nearby traffic.
        let lane = Math.sin(s.time * 0.32 + r.id * 2.4) * s.track.width * 0.25;
        if (Math.abs(r.progress - p.progress) < 3 && Math.abs(r.lateral - p.lateral) < 3.4)
            lane += Math.sign(r.lateral - p.lateral || (r.id % 2 ? 1 : -1)) * s.track.width * 0.22;
        lane = clamp(lane, -s.track.width * 0.36, s.track.width * 0.36);
        const oldLane = r.lateral;
        r.lateral = lerp(r.lateral, lane, dt * 1.8);
        r.lateralVelocity = (r.lateral - oldLane) / Math.max(dt, 0.0001);
        r.drift = Math.max(0, Math.sin(s.time * 0.6 + r.id) * 0.4);
        r.lap = Math.floor(r.progress / LAP_LENGTH);
        if (r.lap >= s.track.laps) {
            r.finished = true;
            r.finishTime = s.time;
        }
        if (!r.weapon && Math.sin(s.time * 0.41 + r.id * 2.7) > 0.94) r.weapon = r.id % 2 ? "pulse" : "rocket";
        if (
            r.weapon &&
            r.weapon !== "shield" &&
            r.weaponCooldown <= 0 &&
            Math.sin(s.time * 0.63 + r.id * 1.9) > 0.985
        ) {
            s.projectiles.push({
                id: s.nextProjectile++,
                owner: r.id,
                type: r.weapon,
                progress: r.progress + 1.8,
                lateral: r.lateral,
                life: 2.4,
            });
            r.weapon = null;
            r.weaponCooldown = 2.8;
        }
    }
    for (const shot of s.projectiles) {
        shot.progress += shot.type === "mine" ? 0 : dt * (shot.type === "rocket" ? 9 : 13);
        shot.life -= dt;
        if (shot.owner === 0) {
            const target = s.rivals.find(
                (r) =>
                    !r.finished &&
                    Math.abs(r.progress - shot.progress) < (shot.type === "mine" ? 2.6 : 1.7) &&
                    Math.abs(r.lateral - shot.lateral) < (shot.type === "mine" ? 3.2 : 2.5)
            );
            if (target && shot.type !== "shield") {
                const damage = (shot.type === "rocket" ? 38 : shot.type === "mine" ? 45 : 18) * s.craft.weaponPower;
                if (target.shield > 0) target.shield = Math.max(0, target.shield - damage);
                else target.hull = Math.max(0, target.hull - damage);
                target.stun = 0.5;
                shot.life = 0;
            }
        } else if (
            Math.abs(p.progress - shot.progress) < (shot.type === "mine" ? 2.6 : 1.7) &&
            Math.abs(p.lateral - shot.lateral) < (shot.type === "mine" ? 3.2 : 2.5)
        ) {
            const damage = shot.type === "rocket" ? 26 : shot.type === "mine" ? 32 : 13;
            if (p.shield > 0) p.shield = Math.max(0, p.shield - damage);
            else p.hull = Math.max(0, p.hull - damage);
            p.stun = 0.28;
            shot.life = 0;
        }
    }
    s.projectiles = s.projectiles.filter((x) => x.life > 0);
    for (const r of s.rivals) {
        if (Math.abs(r.progress - p.progress) < 0.42 && Math.abs(r.lateral - p.lateral) < 2.2) {
            const closing = Math.abs(r.speed - p.speed);
            p.speed = Math.max(0, p.speed - dt * (3 + closing * 0.08));
            r.speed = Math.max(0, r.speed - dt * 2);
            p.lateralVelocity += (p.lateral <= r.lateral ? -1 : 1) * dt * 1.8;
            if (p.shield > 0) p.shield = Math.max(0, p.shield - dt * 2);
        }
    }
    s.position = 1 + s.rivals.filter((r) => r.finished || r.progress > p.progress).length;
}
export function formatTime(seconds: number) {
    if (!seconds || !Number.isFinite(seconds)) return "--:--.---";
    const m = Math.floor(seconds / 60),
        s = seconds - m * 60;
    return `${String(m).padStart(2, "0")}:${s.toFixed(3).padStart(6, "0")}`;
}
