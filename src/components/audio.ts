/**
 * Audio — tiny WebAudio synth: racing effects, an engine hum and a procedural soundtrack. No files.
 *
 * Purpose
 *   Gives every race event a sound and every stage a tune, in the spirit of 1990s arcade racers:
 *   square, saw and triangle voices, a noise channel, short envelopes. The music is original.
 *   Adapted from trench-run's synth (same buses, look-ahead scheduler and engine hum).
 *
 * Highlights
 *   - Before `unlock()` every call is a silent no-op (browsers block audio until a gesture).
 *   - Timing uses the audio clock, so the beat stays steady when frames hitch.
 *   - `setEngine(level, boost)`: the hum's pitch and loudness follow speed; boost adds a whine.
 *   - `setMusic(mode)` picks the loop (menu, race, final lap); `setMusicIntensity(0..1)` raises the tempo.
 *   - Mute and music toggles persist in localStorage ('dr-muted', 'dr-music').
 *
 * See also: app/events.ts (event routing), CONTRIBUTING.md "Audio".
 */
import { clamp } from "../lib/math";

export type MusicMode = "menu" | "race" | "final";

const now = () => ctx?.currentTime ?? 0;
const midi = (m: number) => 440 * 2 ** ((m - 69) / 12);
const arp = (notes: number[], dur: number, type: OscillatorType, vol: number, gap: number, delay = 0) =>
    notes.forEach((f, i) => tone(f, dur, type, vol, f, now() + delay + i * gap));

export const sfx: Record<string, () => void> = {
    // Countdown and start.
    beep: () => tone(660, 0.16, "square", 0.06, 660),
    go: () => (tone(1320, 0.5, "square", 0.07, 1320), tone(660, 0.5, "triangle", 0.06, 660)),
    launch: () => (noise(0.9, 0.16, 5000), tone(120, 0.9, "sawtooth", 0.09, 900)),
    stall: () => (noise(0.5, 0.1, 900), tone(200, 0.6, "sawtooth", 0.08, 50)),
    // Pads and weapons.
    pad: () => (noise(0.6, 0.12, 6000), tone(300, 0.5, "sawtooth", 0.07, 1500)),
    pickup: () => arp([784, 1046, 1568], 0.1, "square", 0.05, 0.05),
    pulse: () => (tone(1500, 0.11, "sawtooth", 0.035, 260), tone(900, 0.08, "square", 0.02, 200)),
    rocket: () => (noise(0.5, 0.1, 2400), tone(300, 0.6, "sawtooth", 0.06, 1100)),
    mine: () => (tone(220, 0.18, "triangle", 0.08, 110), tone(660, 0.1, "square", 0.03, 440)),
    shield: () => arp([523, 659, 784, 1046, 1318], 0.12, "triangle", 0.09, 0.06),
    hit: () => (noise(0.4, 0.2, 2400), tone(160, 0.4, "sawtooth", 0.1, 50)),
    hurt: () => (noise(0.3, 0.2, 1800), tone(120, 0.5, "sawtooth", 0.13, 40), tone(880, 0.4, "square", 0.04, 220)),
    wall: () => (noise(0.18, 0.12, 3200), tone(180, 0.15, "square", 0.05, 90)),
    scrape: () => noise(0.06, 0.03, 5200),
    repair: () => arp([523, 659, 784], 0.14, "triangle", 0.06, 0.07),
    // Race flow.
    lap: () => arp([784, 988, 1175], 0.1, "square", 0.05, 0.06),
    best: () => arp([784, 988, 1175, 1568], 0.12, "square", 0.05, 0.06),
    final: () => arp([523, 784, 1046, 784, 1046, 1568], 0.12, "square", 0.05, 0.07),
    pass: () => tone(880, 0.08, "triangle", 0.04, 1320),
    lose: () => tone(520, 0.1, "triangle", 0.035, 380),
    win: () => arp([523, 784, 659, 1046, 1318], 0.3, "triangle", 0.08, 0.15),
    finish: () => arp([392, 523, 659, 784], 0.25, "triangle", 0.08, 0.12),
    wreck: () => (noise(1.4, 0.32, 4200), tone(300, 1.2, "sawtooth", 0.12, 30)),
    over: () => arp([392, 330, 262, 196], 0.45, "triangle", 0.12, 0.32),
    // Interface.
    uiMove: () => tone(1320, 0.035, "sine", 0.035, 1500),
    uiSelect: () => tone(660, 0.09, "triangle", 0.07, 1320),
    deny: () => tone(150, 0.12, "square", 0.05, 100),
    star: () => arp([880, 1175, 1568], 0.14, "triangle", 0.07, 0.09),
};

// Scales are semitone offsets from each track's root. Degree 0 is a rest; 1.. index SCALE (minor).
const SCALE = [0, 0, 2, 3, 5, 7, 8, 10, 12, 14, 15, 17, 19];

interface Track {
    root: number;
    bpm: number;
    /** Notes per beat (2 = eighths, 4 = sixteenths). */
    div: number;
    lead: number[];
    bass: number[];
    /** Bass root per bar, semitones from root. */
    chords: number[];
    wave: OscillatorType;
    hats: boolean;
}

// Three original loops, written for this project.
const TRACKS: Record<MusicMode, Track> = {
    menu: {
        root: 48,
        bpm: 96,
        div: 2,
        wave: "triangle",
        hats: false,
        chords: [0, -4, -2, -5],
        bass: [1, 0, 1, 0, 1, 0, 1, 0],
        lead: [5, 0, 0, 7, 8, 0, 7, 0, 5, 0, 0, 3, 5, 0, 0, 0, 6, 0, 0, 8, 9, 0, 8, 0, 7, 0, 5, 0, 3, 0, 0, 0],
    },
    race: {
        root: 45,
        bpm: 140,
        div: 4,
        wave: "sawtooth",
        hats: true,
        chords: [0, 0, -4, -2, 0, 0, -5, -2],
        bass: [1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1],
        lead: [
            8, 0, 8, 0, 9, 0, 8, 0, 6, 0, 6, 0, 8, 0, 6, 0, 5, 0, 5, 0, 6, 0, 5, 0, 3, 0, 5, 0, 6, 8, 9, 0, 8, 0, 8, 9,
            10, 0, 9, 8, 6, 0, 8, 6, 5, 6, 8, 0,
        ],
    },
    final: {
        root: 47,
        bpm: 156,
        div: 4,
        wave: "square",
        hats: true,
        chords: [0, 0, 3, 3, -2, -2, -4, -5],
        bass: [1, 1, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1, 0, 1, 1],
        lead: [8, 0, 9, 0, 10, 0, 9, 0, 8, 0, 6, 0, 8, 9, 10, 0, 11, 0, 10, 0, 9, 0, 8, 0, 6, 0, 8, 6, 5, 6, 8, 0],
    },
};

let ctx: AudioContext | null = null;
let master: GainNode;
let sfxBus: GainNode;
let musicBus: GainNode;
let noiseBuf: AudioBuffer;
let engine: { o: OscillatorNode; g: GainNode; whine: OscillatorNode; wg: GainNode } | null = null;
let muted = localStorage.getItem("dr-muted") === "1";
let music = localStorage.getItem("dr-music") !== "0";
const MUSIC_VOL = 0.3;
let intensity = 0;
let nextNote = 0;
let step = 0;
let mode: MusicMode = "menu";

/** Creates the audio graph on the first gesture, or resumes a suspended context. */
export function unlock() {
    if (ctx) return void ctx.resume();
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.6;
    master.connect(ctx.destination);
    sfxBus = ctx.createGain();
    musicBus = ctx.createGain();
    musicBus.gain.value = music ? MUSIC_VOL : 0;
    sfxBus.connect(master);
    musicBus.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // The engine: a low saw through a low-pass, plus a high boost whine; silent until setEngine().
    const o = ctx.createOscillator(),
        lp = ctx.createBiquadFilter(),
        g = ctx.createGain(),
        whine = ctx.createOscillator(),
        wg = ctx.createGain();
    o.type = "sawtooth";
    o.frequency.value = 60;
    lp.type = "lowpass";
    lp.frequency.value = 320;
    g.gain.value = 0;
    o.connect(lp).connect(g).connect(sfxBus);
    o.start();
    whine.type = "sine";
    whine.frequency.value = 900;
    wg.gain.value = 0;
    whine.connect(wg).connect(sfxBus);
    whine.start();
    engine = { o, g, whine, wg };
    nextNote = ctx.currentTime + 0.1;
    setInterval(schedule, 25);
}

/** Toggles all sound; returns whether it is now muted. */
export function toggleMute() {
    muted = !muted;
    localStorage.setItem("dr-muted", muted ? "1" : "0");
    if (ctx) master.gain.value = muted ? 0 : 0.6;
    return muted;
}
export const isMuted = () => muted;

/** Toggles the soundtrack alone; returns whether it is now on. */
export function toggleMusic() {
    music = !music;
    localStorage.setItem("dr-music", music ? "1" : "0");
    if (ctx) musicBus.gain.value = music ? MUSIC_VOL : 0;
    return music;
}
export const isMusicOn = () => music;

/** Suspends a running context (while paused with nothing moving); true if it was running. */
export function suspendAudio(): boolean {
    if (ctx?.state !== "running") return false;
    void ctx.suspend();
    return true;
}
/** Resumes a suspended context. */
export function resumeAudio() {
    if (ctx?.state === "suspended") void ctx.resume();
}

/** Switches the soundtrack loop. */
export function setMusic(m: MusicMode) {
    if (m === mode) return;
    mode = m;
    step = 0;
    if (ctx) nextNote = Math.max(nextNote, ctx.currentTime + 0.05);
}

/** 0 = calm, 1 = frantic: raises the tempo up to 25 %. */
export function setMusicIntensity(v: number) {
    intensity += (clamp(v, 0, 1) - intensity) * 0.05;
}

/** level 0..1: the engine hum's pitch and loudness (speed); `boost` 0..1 adds the high whine. */
export function setEngine(level: number, boost = 0) {
    if (!ctx || !engine) return;
    const l = clamp(level, 0, 1),
        t = ctx.currentTime;
    engine.o.frequency.setTargetAtTime(52 + l * 90, t, 0.1);
    engine.g.gain.setTargetAtTime(muted ? 0 : l > 0 ? 0.03 + l * 0.05 : 0, t, 0.15);
    engine.whine.frequency.setTargetAtTime(700 + l * 900 + boost * 500, t, 0.1);
    engine.wg.gain.setTargetAtTime(muted ? 0 : boost * 0.012, t, 0.08);
}

function tone(freq: number, dur: number, type: OscillatorType, vol: number, to = freq, at = 0, bus = sfxBus) {
    if (!ctx) return;
    const t = at || ctx.currentTime,
        o = ctx.createOscillator(),
        g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(bus);
    o.start(t);
    o.stop(t + dur);
}

function noise(dur: number, vol: number, cutoff: number, at = 0, bus = sfxBus) {
    if (!ctx) return;
    const t = at || ctx.currentTime,
        src = ctx.createBufferSource(),
        lp = ctx.createBiquadFilter(),
        g = ctx.createGain();
    src.buffer = noiseBuf;
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(cutoff, t);
    lp.frequency.exponentialRampToValueAtTime(60, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(lp).connect(g).connect(bus);
    src.start(t, Math.random() * 0.8);
    src.stop(t + dur);
}

function schedule() {
    if (!ctx || ctx.state !== "running") return;
    // Silent: play nothing but keep the clock current, so turning sound back on doesn't fire every missed note.
    if (muted || !music) return void (nextNote = ctx.currentTime + 0.05);
    const tr = TRACKS[mode],
        note = 60 / (tr.bpm * (1 + 0.25 * intensity)) / tr.div;
    while (nextNote < ctx.currentTime + 0.12) {
        const i = step % tr.lead.length,
            perBar = tr.lead.length / tr.chords.length,
            bar = Math.floor(i / perBar) % tr.chords.length,
            deg = tr.lead[i];
        if (deg) {
            const f = midi(tr.root + 12 + SCALE[deg]);
            tone(f, note * 0.9, tr.wave, 0.045, f, nextNote, musicBus);
        }
        const bi = step % tr.bass.length;
        if (tr.bass[bi]) {
            const b = midi(tr.root - 12 + tr.chords[bar]);
            tone(b, note * 1.7, "triangle", 0.12, b, nextNote, musicBus);
        }
        if (tr.hats && step % tr.div === Math.floor(tr.div / 2))
            noise(0.03, 0.035 + 0.04 * intensity, 8000, nextNote, musicBus);
        nextNote += note;
        step++;
    }
}
