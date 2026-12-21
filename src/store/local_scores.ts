/**
 * Local store — localStorage progress: circuits reached and podiumed, stars, personal bests, the daily
 * circuit's best time, the pilot's mode and craft, and this device's High scores.
 *
 * Purpose
 *   Everything that persists on this device. The online Hall of Fame is store/remote_scores.ts;
 *   this device's High scores table holds the same rows, and the personal bests (fastest race and
 *   lap per circuit) are kept here only.
 *
 * Highlights
 *   - Every read and write is try / caught (private mode, quota): progress never crashes play.
 *   - Keep the 'dr-save' format backward-compatible: add fields with defaults, never rename.
 *
 * See also: app/app.ts (menu, circuit select, end of a race), sim/difficulty.ts (modes, stars).
 */
import type { ScoreRow } from "./remote_scores";
import type { Mode } from "../sim/difficulty";
import { cleanGhost } from "../sim/ghost";
import type { Quality } from "../components/device";

const KEY = "dr-save";

/** A circuit's personal best race and lap times in seconds. */
export interface Best {
    time: number;
    lap: number;
}

export interface Save {
    /** Furthest circuit unlocked (0-based). */
    reached: number;
    won: number;
    seenHelp: boolean;
    /** Best stars (1-3) per circuit finished on the podium. */
    stars: Record<number, number>;
    /** Fastest daily-circuit finish in seconds, per date key (yyyymmdd). */
    daily: Record<string, number>;
    mode: Mode;
    /** The selected craft (sim/circuits.ts CRAFT index). */
    craft: number;
    /** Personal bests per circuit key: fastest race and fastest lap, in seconds. */
    bests: Record<string, Best>;
    /** Races without a podium in a row per circuit (cleared by a podium). */
    losses: Record<number, number>;
    /** The last name signed on a high-score table. */
    name: string;
    /** This device's High scores, best first: the same rows as the online Hall of Fame's. */
    scores: ScoreRow[];
    /** Options: Graphics quality (read once at boot, so a change applies on reload). */
    quality: Quality;
    /** Options: left-handed touch controls (joystick on the right, toolbar on the left). */
    lefty: boolean;
    /** Options: the default camera view, and Calm (less shake, streaks and flashes). */
    camera: "chase" | "cockpit" | "cinematic";
    calm: boolean;
}

/** How many rows the local High scores table keeps. */
export const LOCAL_MAX = 10;

/** Reads and validates the saved record (exported for the checks); `save` below is the live one. */
export const loadSave = (): Save => load();
export const save: Save = load();

function load(): Save {
    const base: Save = {
        reached: 0,
        won: 0,
        seenHelp: false,
        stars: {},
        daily: {},
        mode: "standard",
        craft: 0,
        bests: {},
        losses: {},
        name: "",
        scores: [],
        quality: "auto",
        lefty: false,
        camera: "chase",
        calm: false,
    };
    try {
        return clean(base, JSON.parse(localStorage.getItem(KEY) || "{}"));
    } catch {
        return base;
    }
}

/** Merges stored data over the defaults, keeping only values of the right kind (hand edits, older saves). */
function clean(base: Save, raw: Record<string, unknown>): Save {
    const out: Save = { ...base };
    const num = (v: unknown, lo: number, hi: number, d: number) =>
        typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d;
    const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
    out.reached = num(raw.reached, 0, 99999, 0);
    out.won = num(raw.won, 0, 99999, 0);
    out.seenHelp = raw.seenHelp === true;
    out.craft = num(raw.craft, 0, 3, 0);
    out.mode = raw.mode === "rookie" || raw.mode === "elite" ? raw.mode : "standard";
    out.name = typeof raw.name === "string" ? raw.name.slice(0, 16) : "";
    out.lefty = raw.lefty === true;
    out.calm = raw.calm === true;
    out.camera = raw.camera === "cockpit" || raw.camera === "cinematic" ? raw.camera : "chase";
    out.quality = (["auto", "high", "mid", "low", "very-low"] as const).find((q) => q === raw.quality) ?? "auto";
    for (const [k, v] of Object.entries(obj(raw.stars)))
        if (typeof v === "number") out.stars[Number(k)] = Math.min(3, Math.max(0, Math.round(v)));
    for (const [k, v] of Object.entries(obj(raw.losses)))
        if (typeof v === "number") out.losses[Number(k)] = Math.max(0, Math.round(v));
    for (const [k, v] of Object.entries(obj(raw.daily))) if (typeof v === "number" && v > 0) out.daily[k] = v;
    for (const [k, v] of Object.entries(obj(raw.bests))) {
        const b = obj(v);
        if (typeof b.time === "number" && typeof b.lap === "number" && b.time > 0)
            out.bests[k] = { time: b.time, lap: b.lap };
    }
    if (Array.isArray(raw.scores))
        out.scores = raw.scores
            .filter((r): r is ScoreRow => !!r && typeof r.username === "string" && typeof r.score === "number")
            .slice(0, LOCAL_MAX);
    return out;
}

function write() {
    try {
        localStorage.setItem(KEY, JSON.stringify(save));
    } catch {
        /* private mode or quota: play on */
    }
}

/** Records a podium finish on circuit `n`, unlocking the next circuit and keeping the best star count. */
export function recordWin(n: number, stars: number) {
    save.won++;
    save.reached = Math.max(save.reached, n + 1);
    save.stars[n] = Math.max(save.stars[n] ?? 0, stars);
    delete save.losses[n];
    write();
}

/** Records a race without a podium on circuit `n`; returns the circuit's count in a row. */
export function recordLoss(n: number) {
    save.losses[n] = (save.losses[n] ?? 0) + 1;
    write();
    return save.losses[n];
}

/** Stores a daily finishing time when it beats the saved time for `key`. */
export function recordDaily(key: string, seconds: number) {
    const best = save.daily[key];
    if (best !== undefined && best <= seconds) return false;
    save.daily[key] = Math.round(seconds * 100) / 100;
    write();
    return true;
}

/** Persists the selected craft. */
export function setCraft(i: number) {
    save.craft = i;
    write();
}

/** Records a finishing time and fastest lap for circuit `key`; reports which beat the saved personal bests. */
export function recordBest(key: string, time: number, lap: number) {
    const old = save.bests[key];
    const beat = { time: !old || time < old.time, lap: !!lap && (!old || !old.lap || lap < old.lap) };
    if (beat.time || beat.lap)
        save.bests[key] = {
            time: beat.time ? Math.round(time * 1000) / 1000 : (old?.time ?? time),
            lap: beat.lap ? Math.round(lap * 1000) / 1000 : (old?.lap ?? lap),
        };
    if (beat.time || beat.lap) write();
    return beat;
}

/** Persists the selected difficulty mode. */
export function setMode(mode: Mode) {
    save.mode = mode;
    write();
}

/** The stars of every circuit finished (they unlock craft, sim/circuits.ts craftUnlocked). */
export const totalStars = () => Object.values(save.stars).reduce((a, b) => a + b, 0);

/** Persists the player's name for future score submissions. */
export function setName(name: string) {
    save.name = name;
    write();
}

/** Whether a score makes this device's High scores table. */
export const localQualifies = (score: number) =>
    score > 0 && (save.scores.length < LOCAL_MAX || score > save.scores[save.scores.length - 1].score);

/**
 * Adds a row to the local table: best first, ties to whoever got there first (like the Hall of
 * Fame), the top LOCAL_MAX kept. Returns the row (the table highlights it), or undefined if it
 * didn't make it.
 */
export function addLocalScore(username: string, score: number, level: string, at = new Date().toISOString()) {
    if (!localQualifies(score)) return undefined;
    const row: ScoreRow = { username, score, level_reached: level, played_at: at };
    save.scores = [...save.scores, row]
        .sort((a, b) => b.score - a.score || a.played_at.localeCompare(b.played_at))
        .slice(0, LOCAL_MAX);
    write();
    return row;
}

/** Sets one of the Options fields and writes the save. */
export function setOption<K extends "quality" | "lefty" | "camera" | "calm">(key: K, value: Save[K]) {
    save[key] = value;
    write();
}

/** Marks the introductory help as seen in the local save. */
export function markHelpSeen() {
    save.seenHelp = true;
    write();
}

const GHOST_KEY = "dr-ghost:";

/** The saved personal-best ghost for circuit `key`: flat [t, progress, lateral] samples, [] if none or damaged. */
export function loadGhost(key: string): number[] {
    try {
        const text = localStorage.getItem(GHOST_KEY + key);
        return text ? cleanGhost(JSON.parse(text)) : [];
    } catch {
        return [];
    }
}

/** Saves a personal-best ghost for circuit `key` (storage failures are ignored). */
export function saveGhost(key: string, samples: number[]) {
    try {
        localStorage.setItem(GHOST_KEY + key, JSON.stringify(samples));
    } catch {
        /* quota or private mode: the next best will try again */
    }
}
