/**
 * Race — deterministic, renderer-independent anti-gravity racing simulation.
 *
 * Purpose
 *   Authoritative race state: craft handling, rivals, weapons, pads, the repair zone, the standing
 *   start, wrecks and lap timing. Pure (no DOM, no three.js), so scripts/check.ts replays whole races.
 *
 * Usage
 *   `makeRace(track, seed, craft, pace, par)` builds a grid; app/ sets the input fields each frame
 *   and calls `updateRace`; render/ and ui/ only read the state. `onEvent` reports what happened.
 *
 * Highlights
 *   - Track progress, lap timing, pads and AI share one parameterisation: progress / LAP_LENGTH.
 *   - Weapon pads, boost pads and the repair zone are fixed per circuit (sim/track.ts) and are used
 *     by the player and the rivals alike.
 *   - Rev start: thrust held in the last second of the countdown launches with a boost; held too
 *     early it stalls the engine.
 *   - `autopilot` drives the player's craft: the attract race behind the menu, and par calibration.
 *
 * See also: sim/circuits.ts, sim/difficulty.ts, sim/track.ts, render/view.ts, ui/hud.ts.
 */
import { clamp, lerp, rng } from "../lib/math";
import {
    BOOST_PAD,
    LAP_LENGTH,
    PAD_LANE_SPAN,
    PAD_RESPAWN,
    REPAIR_LANE,
    WEAPON_PAD,
    lapDelta,
    padLayout,
    trackProfile,
} from "./track";
import { CRAFT, type CraftDefinition, type TrackDefinition } from "./circuits";
import { controlledDriftCharge } from "./physics";
import { rivalPace, starsFor } from "./difficulty";

export { LAP_LENGTH };
export type WeaponType = "pulse" | "rocket" | "mine" | "shield";
const WEAPON_ORDER: WeaponType[] = ["pulse", "rocket", "shield", "mine"];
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
    /** Seconds of boost-pad (or rev-start) surge left. */
    padBoost: number;
    /** True while the racer is healing in the repair zone. */
    repairing: boolean;
}
export interface RaceStats {
    hits: number;
    pads: number;
    boosts: number;
    shots: number;
    wallTime: number;
}
export type RaceEvent =
    | { type: "launch"; result: StartResult }
    | { type: "lap"; lap: number; time: number; best: boolean; final: boolean }
    | { type: "pickup"; weapon: WeaponType }
    | { type: "pad" }
    | { type: "fire"; weapon: WeaponType }
    | { type: "hit"; target: number; weapon: WeaponType }
    | { type: "hurt"; weapon: WeaponType }
    | { type: "wall"; impact: number }
    | { type: "repair" }
    | { type: "position"; from: number; to: number }
    | { type: "finish"; position: number }
    | { type: "wreck" };
export type StartResult = "pending" | "clean" | "perfect" | "stall";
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
    /** Seconds each weapon pad stays dark after it is collected, in padLayout().weapon order. */
    padTimers: number[];
    pickupsTaken: number;
    pickupFlash: number;
    position: number;
    craft: CraftDefinition;
    track: TrackDefinition;
    /** Rival speed multiplier (sim/difficulty.ts). */
    pace: number;
    /** Par time in seconds. */
    par: number;
    /** The player was wrecked: hull gone. */
    wrecked: boolean;
    /** The player is driven by `autopilot` (the attract race). */
    demo: boolean;
    /** Counts for score and the tutorial. */
    stats: RaceStats;
    /** Called for every event; app/events.ts routes them to sound, messages and the tutorial. */
    onEvent?: (e: RaceEvent) => void;
    /** Countdown value when thrust was first held for the standing start; -1 when not held. */
    revStart: number;
    startResult: StartResult;
    /** Seconds the start result stays on the HUD. */
    startFlash: number;
    /** Per-rival standing-start quality 0..1, fixed by the race seed. */
    rivalLaunch: number[];
    /** The player was against a wall on the previous tick (for the contact event). */
    wasWall: boolean;
}

const RIVAL_NAMES = ["KAIRO", "NYX", "VECTOR", "SABLE", "ION"];
const RIVAL_COLOURS = [0xff5b9b, 0xffc15c, 0x8c7dff, 0x7ce8c4, 0xff754d];
/** Thrust held with more than this much countdown left stalls the engine. */
export const REV_TOO_EARLY = 1.4;
/** Thrust first held inside this window (seconds before green) gives the perfect launch. */
export const REV_PERFECT: [number, number] = [0.12, 1.0];

const craftOf = (id: string) => CRAFT.find((c) => c.id === id) ?? CRAFT[0];
function racer(id: number, name: string, colour: number, progress: number, lateral: number, craftId: string): Racer {
    const craft = craftOf(craftId);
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
        padBoost: 0,
        repairing: false,
    };
}

/** Builds a fresh race on `track` with five rivals; the seed fixes grid offsets and rival starts. */
export function makeRace(
    track: TrackDefinition,
    seed = 1,
    craft: CraftDefinition = CRAFT[0],
    pace = 1,
    par = 72
): RaceState {
    const random = rng(seed + track.seed);
    const rivals = Array.from({ length: 5 }, (_, i) =>
        racer(
            i + 1,
            RIVAL_NAMES[i],
            RIVAL_COLOURS[i],
            -2.5 - i * 1.1,
            (random() - 0.5) * 1.5,
            CRAFT[(i + 1) % CRAFT.length].id
        )
    );
    const rivalLaunch = rivals.map(() => random());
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
        padTimers: padLayout(track).weapon.map(() => 0),
        pickupsTaken: 0,
        pickupFlash: 0,
        position: 1,
        craft,
        track,
        pace,
        par,
        wrecked: false,
        demo: false,
        stats: { hits: 0, pads: 0, boosts: 0, shots: 0, wallTime: 0 },
        revStart: -1,
        startResult: "pending",
        startFlash: 0,
        rivalLaunch,
        wasWall: false,
    };
}

const emit = (s: RaceState, e: RaceEvent) => s.onEvent?.(e);
const laneSpan = (s: RaceState) => s.track.width * PAD_LANE_SPAN;
const lapOf = (progress: number) => ((progress % LAP_LENGTH) + LAP_LENGTH) % LAP_LENGTH;
const weaponFor = (s: RaceState, padIndex: number) =>
    WEAPON_ORDER[(padIndex + s.pickupsTaken + s.weaponCycle) % WEAPON_ORDER.length];

function fire(s: RaceState, p: Racer) {
    if (!s.fireInput || p.weaponCooldown > 0 || !p.weapon) return;
    const type = p.weapon;
    if (type === "shield") {
        p.shield = Math.min(100 * s.craft.shield, p.shield + 42 * s.craft.shield);
        p.weapon = null;
        p.weaponCooldown = 0.5;
        emit(s, { type: "fire", weapon: type });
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
    s.stats.shots++;
    emit(s, { type: "fire", weapon: type });
}

function updateRacer(r: Racer, dt: number, speedTarget: number) {
    const craft = craftOf(r.craftId);
    r.weaponCooldown = Math.max(0, r.weaponCooldown - dt);
    r.stun = Math.max(0, r.stun - dt);
    r.padBoost = Math.max(0, r.padBoost - dt);
    r.shield = Math.min(100 * craft.shield, r.shield + dt * 0.8);
    const surge = r.padBoost > 0 ? 36 : 0;
    const target = r.stun > 0 ? 0 : speedTarget + surge;
    const rate = r.speed < target ? 2.2 * craft.acceleration * (r.padBoost > 0 ? 2.4 : 1) : 3.1;
    r.speed = lerp(r.speed, target, dt * rate);
}

/** Weapon pickups, boost pads and the repair zone for one racer this tick. */
function touchPads(s: RaceState, r: Racer, dt: number) {
    const layout = padLayout(s.track),
        lap = lapOf(r.progress),
        span = laneSpan(s);
    if (!r.weapon)
        layout.weapon.forEach((pad, i) => {
            if (r.weapon || s.padTimers[i] > 0) return;
            if (
                Math.abs(lapDelta(lap, pad.u)) > WEAPON_PAD.halfLength ||
                Math.abs(r.lateral - pad.lane * span) > WEAPON_PAD.halfWidth
            )
                return;
            r.weapon = weaponFor(s, i);
            s.padTimers[i] = PAD_RESPAWN;
            s.pickupsTaken++;
            if (r.id === 0) {
                s.pickupFlash = 0.9;
                s.stats.pads++;
                emit(s, { type: "pickup", weapon: r.weapon });
            }
        });
    for (const pad of layout.boost) {
        if (
            r.padBoost > 0.35 ||
            Math.abs(lapDelta(lap, pad.u)) > BOOST_PAD.halfLength ||
            Math.abs(r.lateral - pad.lane * span) > BOOST_PAD.halfWidth
        )
            continue;
        r.padBoost = 1.1;
        r.speed = Math.min(150 * craftOf(r.craftId).topSpeed, r.speed + 16);
        if (r.id === 0) {
            s.stats.boosts++;
            emit(s, { type: "pad" });
        }
    }
    const u = lap / LAP_LENGTH,
        inZone = u >= layout.repair[0] && u <= layout.repair[1] && r.lateral > s.track.width * REPAIR_LANE;
    const cap = 100 * craftOf(r.craftId).shield;
    const was = r.repairing;
    r.repairing = inZone && (r.hull < 100 || r.shield < cap);
    if (r.id === 0 && r.repairing && !was) emit(s, { type: "repair" });
    if (r.repairing) {
        r.hull = Math.min(100, r.hull + dt * 12);
        r.shield = Math.min(cap, r.shield + dt * 16);
    }
}

/** Applies the standing-start result the instant the countdown ends. */
function launch(s: RaceState) {
    const p = s.player;
    if (s.revStart > REV_TOO_EARLY) {
        p.stun = Math.max(p.stun, 0.9);
        s.startResult = "stall";
    } else if (s.throttle > 0.5 && s.revStart >= REV_PERFECT[0] && s.revStart <= REV_PERFECT[1]) {
        p.speed = 46 * s.craft.acceleration;
        p.padBoost = 1.1;
        s.startResult = "perfect";
    } else s.startResult = "clean";
    s.startFlash = 2.4;
    emit(s, { type: "launch", result: s.startResult });
    s.rivals.forEach((r, i) => {
        const q = s.rivalLaunch[i] ?? 0.5;
        r.speed = 14 + q * 22;
        if (q > 0.82) r.padBoost = 0.9;
        else if (q < 0.1) r.stun = 0.5;
    });
}

/** Advances the race by `dt` seconds (clamped to 40 ms). */
export function updateRace(s: RaceState, dt: number) {
    if (s.paused || s.status === "finished") return;
    dt = clamp(dt, 0, 0.04);
    s.pickupFlash = Math.max(0, s.pickupFlash - dt);
    s.startFlash = Math.max(0, s.startFlash - dt);
    if (s.countdown > 0) {
        const wait = s.countdown;
        if (s.throttle > 0.5) {
            if (s.revStart < 0) s.revStart = wait;
        } else s.revStart = -1;
        s.countdown = Math.max(0, wait - dt);
        if (s.countdown > 0) return;
        launch(s);
        dt -= wait;
        if (dt <= 0) return;
    }
    s.time += dt;
    s.status = "racing";
    for (let i = 0; i < s.padTimers.length; i++) s.padTimers[i] = Math.max(0, s.padTimers[i] - dt);
    const p = s.player,
        c = s.craft,
        layout = padLayout(s.track);
    const requestedSpeed = Math.max(0, s.throttle * 112 * c.topSpeed - s.brake * 68);
    updateRacer(p, dt, requestedSpeed);
    const profile = trackProfile(s.track, lapOf(p.progress) / LAP_LENGTH);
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
        wall = s.track.width * 0.54;
    if (Math.abs(p.lateral) > edge) {
        const impact = clamp((Math.abs(p.lateral) - edge) / (wall - edge), 0, 1);
        p.speed = Math.max(0, p.speed - dt * (5 + impact * 34));
        p.lateralVelocity *= -0.32;
        p.hull = Math.max(0, p.hull - dt * impact * 7);
        p.stun = Math.max(p.stun, impact * 0.12);
        s.stats.wallTime += dt;
        if (!s.wasWall) emit(s, { type: "wall", impact });
        if (Math.abs(p.lateral) > wall) p.lateral = Math.sign(p.lateral) * wall;
    }
    s.wasWall = Math.abs(p.lateral) >= edge;
    // A little speed is traded for aggressive sideways slip; craft-specific grip changes the trade-off.
    p.speed = Math.max(0, p.speed - dt * Math.abs(p.lateralVelocity) * p.drift * 0.055);
    const driftCharge = controlledDriftCharge(s.throttle, p.speed, Math.abs(p.lateralVelocity), s.steer, s.airbrake);
    p.boost = driftCharge > 0 ? Math.min(1, p.boost + dt * driftCharge) : Math.max(0, p.boost - dt * 0.3);
    if (s.boostInput && p.boost > 0.18) {
        p.speed = Math.min(132 * c.topSpeed, p.speed + dt * (27 + 12 * p.boost));
        p.boost = Math.max(0, p.boost - dt * 0.52);
    }
    p.airborne = Math.max(0, p.airborne - dt);
    p.progress += p.speed * dt * 0.045;
    touchPads(s, p, dt);
    fire(s, p);
    p.lap = Math.floor(p.progress / LAP_LENGTH);
    if (p.lap > 0 && s.lapTimes.length < p.lap) {
        const lapTime = s.time - s.lastLap;
        s.lapTimes.push(lapTime);
        s.bestLap = s.bestLap ? Math.min(s.bestLap, lapTime) : lapTime;
        s.lastLap = s.time;
        emit(s, { type: "lap", lap: p.lap, time: lapTime, best: lapTime <= s.bestLap, final: p.lap >= s.track.laps });
    }
    if (p.lap >= s.track.laps) {
        p.finished = true;
        p.finishTime = s.time;
        s.status = "finished";
        s.position = 1 + s.rivals.filter((r) => r.finished || r.progress > p.progress).length;
        emit(s, { type: "finish", position: s.position });
    }
    const span = laneSpan(s);
    for (const r of s.rivals) {
        if (r.finished) continue;
        const skill = 0.99 + (r.id % 3) * 0.035,
            gap = p.progress - r.progress;
        const rc = craftOf(r.craftId);
        updateRacer(r, dt, 112 * rc.topSpeed * rivalPace(skill, gap, s.pace));
        r.progress += r.speed * dt * 0.045;
        // Each pilot owns a preferred racing line, then shifts lanes to avoid the player and nearby traffic.
        let lane = Math.sin(s.time * 0.32 + r.id * 2.4) * s.track.width * 0.25;
        const lap = lapOf(r.progress);
        if (!r.weapon) {
            // An unarmed pilot steers for the nearest live weapon pad just ahead.
            let nearest = -1,
                ahead = 14;
            layout.weapon.forEach((pad, i) => {
                const d = -lapDelta(lap, pad.u);
                if (s.padTimers[i] <= 0 && d > 0 && d < ahead) {
                    ahead = d;
                    nearest = i;
                }
            });
            if (nearest >= 0) lane = layout.weapon[nearest].lane * span;
        }
        if (r.hull < 55) {
            const toZone = (layout.repair[0] - lap / LAP_LENGTH + 1) % 1;
            const inside = lap / LAP_LENGTH >= layout.repair[0] && lap / LAP_LENGTH <= layout.repair[1];
            if (inside || toZone < 0.1) lane = s.track.width * 0.3;
        }
        if (Math.abs(r.progress - p.progress) < 3 && Math.abs(r.lateral - p.lateral) < 3.4)
            lane += Math.sign(r.lateral - p.lateral || (r.id % 2 ? 1 : -1)) * s.track.width * 0.22;
        lane = clamp(lane, -s.track.width * 0.36, s.track.width * 0.36);
        const oldLane = r.lateral;
        r.lateral = lerp(r.lateral, lane, dt * 1.8);
        r.lateralVelocity = (r.lateral - oldLane) / Math.max(dt, 0.0001);
        r.drift = Math.max(0, Math.sin(s.time * 0.6 + r.id) * 0.4);
        touchPads(s, r, dt);
        r.lap = Math.floor(r.progress / LAP_LENGTH);
        if (r.lap >= s.track.laps) {
            r.finished = true;
            r.finishTime = s.time;
        }
        if (r.weapon && r.weapon !== "shield" && r.weaponCooldown <= 0 && Math.sin(s.time * 0.63 + r.id * 1.9) > 0.9) {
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
        } else if (r.weapon === "shield" && (r.shield < 70 * rc.shield || Math.sin(s.time * 0.63 + r.id * 1.9) > 0.9)) {
            r.shield += 30 * rc.shield;
            r.weapon = null;
        }
    }
    for (const shot of s.projectiles) {
        shot.progress += shot.type === "mine" ? 0 : dt * (shot.type === "rocket" ? 9 : 13);
        shot.life -= dt;
        const reachP = shot.type === "mine" ? 2.6 : 1.7,
            reachL = shot.type === "mine" ? 3.2 : 2.5;
        if (shot.owner === 0) {
            const target = s.rivals.find(
                (r) =>
                    !r.finished &&
                    Math.abs(r.progress - shot.progress) < reachP &&
                    Math.abs(r.lateral - shot.lateral) < reachL
            );
            if (target && shot.type !== "shield") {
                const damage = (shot.type === "rocket" ? 38 : shot.type === "mine" ? 45 : 18) * s.craft.weaponPower;
                if (target.shield > 0) target.shield = Math.max(0, target.shield - damage);
                else target.hull = Math.max(0, target.hull - damage);
                target.stun = 0.5;
                shot.life = 0;
                s.stats.hits++;
                emit(s, { type: "hit", target: target.id, weapon: shot.type });
            }
        } else if (Math.abs(p.progress - shot.progress) < reachP && Math.abs(p.lateral - shot.lateral) < reachL) {
            const damage = shot.type === "rocket" ? 26 : shot.type === "mine" ? 32 : 13;
            if (p.shield > 0) p.shield = Math.max(0, p.shield - damage);
            else p.hull = Math.max(0, p.hull - damage);
            p.stun = 0.28;
            shot.life = 0;
            emit(s, { type: "hurt", weapon: shot.type });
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
    const before = s.position;
    s.position = 1 + s.rivals.filter((r) => r.finished || r.progress > p.progress).length;
    if (s.position !== before && s.status === "racing") emit(s, { type: "position", from: before, to: s.position });
    if (p.hull <= 0 && s.status === "racing") {
        s.wrecked = true;
        s.status = "finished";
        emit(s, { type: "wreck" });
    }
}

/** The finished race's score: finishing place, speed against par, a clean hull, and flair. */
export function raceScore(s: RaceState): number {
    if (s.wrecked) return 0;
    const place = [6000, 4200, 3000, 2000, 1200, 600][clamp(s.position - 1, 0, 5)];
    const pace = Math.max(0, s.par - s.player.finishTime) * 40;
    const clean = Math.round(s.player.hull) * 12;
    const flair = (s.startResult === "perfect" ? 300 : 0) + s.stats.hits * 150 + s.stats.boosts * 40;
    return Math.round(place + pace + clean + flair);
}

/** Stars for the race as it stands (0 unless the player finished): see sim/difficulty.ts starsFor. */
export const raceStars = (s: RaceState) =>
    starsFor({
        finished: s.player.finished && !s.wrecked,
        position: s.position,
        time: s.player.finishTime,
        par: s.par,
    });

/**
 * Drives the player's craft: holds the racing line, aims for boost pads and weapon pads, launches
 * with a perfect rev start and fires at rivals ahead. Used for the attract race and par checks.
 */
export function autopilot(s: RaceState) {
    const p = s.player,
        layout = padLayout(s.track),
        lap = ((p.progress % LAP_LENGTH) + LAP_LENGTH) % LAP_LENGTH,
        span = laneSpan(s);
    if (s.countdown > 0) {
        s.throttle = s.countdown < 0.7 ? 1 : 0;
        return;
    }
    s.throttle = 1;
    s.brake = 0;
    let aim = 0;
    let best = 12;
    for (const pad of layout.boost) {
        const d = -lapDelta(lap, pad.u);
        if (d > 0 && d < best) ((best = d), (aim = pad.lane * span));
    }
    if (!p.weapon)
        layout.weapon.forEach((pad, i) => {
            const d = -lapDelta(lap, pad.u);
            if (s.padTimers[i] <= 0 && d > 0 && d < best) ((best = d), (aim = pad.lane * span));
        });
    s.steer = clamp(-(p.lateral - aim) * 0.5 - p.lateralVelocity * 0.45, -1, 1);
    s.airbrake = 0;
    s.boostInput = p.boost > 0.6;
    s.fireInput =
        !!p.weapon &&
        s.rivals.some(
            (r) => r.progress > p.progress && r.progress - p.progress < 14 && Math.abs(r.lateral - p.lateral) < 3
        );
}

/** Formats seconds as mm:ss.mmm, or dashes when there is no time yet. */
export function formatTime(seconds: number) {
    if (!seconds || !Number.isFinite(seconds)) return "--:--.---";
    const m = Math.floor(seconds / 60),
        s = seconds - m * 60;
    return `${String(m).padStart(2, "0")}:${s.toFixed(3).padStart(6, "0")}`;
}
