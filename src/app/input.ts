/**
 * Input — keyboard, gamepad and touch (the nipplejs stick and hold buttons) reduced to one record.
 *
 * Purpose
 *   The race never sees devices. Held inputs become a `Controls` record that app/app.ts copies
 *   into the race each frame; discrete inputs (pause, camera, mute) call handlers.
 *
 * Highlights
 *   - KeyboardEvent.code, so layouts don't matter; mapped keys preventDefault.
 *   - Gamepad: left stick steers, RT (or A) thrusts, LT brakes, LB airbrakes, RB boosts, X fires,
 *     Y changes camera; the d-pad and A / B drive the menus through `setPadHandler`.
 *   - Touch: the stick steers; thrust is automatic unless it is pulled down (brake). Airbrake, boost
 *     and fire are hold buttons (#t-btns [data-act]).
 *
 * See also: app/app.ts (consumer), index.html (#touch), components/menu.ts (pad navigation).
 */
import nipplejs from "nipplejs";
import { isTouch } from "../components/device";

export interface Handlers {
    pause(): void;
    camera(): void;
    mute(): void;
    /** Cycle which pickup the next pad gives (the weapon roulette). */
    cycle(): void;
}

/** What the pilot is asking the craft to do this frame. */
export interface Controls {
    steer: number;
    throttle: number;
    brake: number;
    airbrake: number;
    boost: boolean;
    fire: boolean;
}

const held = new Set<string>();
const stick = { x: 0, y: 0 };
const touchHeld = new Set<string>();

const KEY_HELP = [
    ["W · ↑", "Thrust"],
    ["S · ↓", "Brake"],
    ["A D · ← →", "Steer"],
    ["Q · E · X (hold)", "Airbrake: slide through a bend to charge boost"],
    ["Shift", "Boost (charged by drifting)"],
    ["Space", "Fire the weapon you picked up"],
    ["Tab", "Change which weapon the next pad gives"],
    ["C", "Camera: chase · cockpit · cinematic"],
    ["Hold thrust at the last second of the countdown", "Perfect launch (too early stalls)"],
    ["Esc · P · M", "Pause · Pause · Sound"],
];
const TOUCH_HELP = [
    ["Stick", "Steer (pull down to brake; thrust is automatic)"],
    ["AIR (hold)", "Airbrake: slide through a bend to charge boost"],
    ["BOOST", "Spend the charge"],
    ["FIRE", "Fire the weapon you picked up"],
    ["Hold thrust at the last second of the countdown", "Perfect launch (too early stalls)"],
    ["❚❚", "Pause"],
];
/** The key-help rows for the current device (shown in How to play). */
export const HELP = isTouch ? TOUCH_HELP : KEY_HELP;

export type PadButton = "pause" | "up" | "down" | "left" | "right" | "select" | "back";
const padPrev = new Map<number, boolean[]>();
let onPadButton: (b: PadButton) => void = () => {};
let h: Handlers;
/** Sets the handler for edge-triggered gamepad navigation buttons. */
export function setPadHandler(fn: typeof onPadButton) {
    onPadButton = fn;
}

const MAPPED = new Set([
    "KeyW",
    "ArrowUp",
    "KeyS",
    "ArrowDown",
    "KeyA",
    "ArrowLeft",
    "KeyD",
    "ArrowRight",
    "KeyQ",
    "KeyE",
    "KeyX",
    "ShiftLeft",
    "ShiftRight",
    "Space",
    "Tab",
    "KeyC",
]);
const playing = () => document.body.classList.contains("playing") && !document.body.classList.contains("paused");

/** Attaches keyboard, touch and gamepad input to the game. */
export function setupInput(handlers: Handlers) {
    h = handlers;
    addEventListener("keydown", (e) => {
        if (
            e.target instanceof HTMLInputElement ||
            e.target instanceof HTMLTextAreaElement ||
            e.metaKey ||
            e.ctrlKey ||
            e.altKey
        )
            return;
        if (e.code === "Escape" || e.code === "KeyP") {
            if (!e.repeat) h.pause();
            return;
        }
        if (e.code === "KeyM") return void (!e.repeat && h.mute());
        if (!playing()) return;
        if (MAPPED.has(e.code)) e.preventDefault();
        if (e.repeat) return;
        if (e.code === "KeyC") h.camera();
        else if (e.code === "Tab") h.cycle();
        else held.add(e.code);
    });
    addEventListener("keyup", (e) => held.delete(e.code));
    addEventListener("blur", clearInput);
    const zone = document.getElementById("t-stick");
    if (zone) setupStick(zone);
    for (const b of document.querySelectorAll<HTMLElement>("#t-btns [data-act]")) {
        const act = b.dataset.act!;
        b.addEventListener("pointerdown", (e) => {
            e.preventDefault();
            b.setPointerCapture(e.pointerId);
            touchHeld.add(act);
            b.classList.add("on");
        });
        const up = () => (touchHeld.delete(act), b.classList.remove("on"));
        b.addEventListener("pointerup", up);
        b.addEventListener("pointercancel", up);
        b.addEventListener("contextmenu", (e) => e.preventDefault());
    }
    document.getElementById("t-cam")?.addEventListener("click", () => h.camera());
}

/** The joystick fills #t-stick; rebuilt whenever the zone resizes (shown, rotated). */
function setupStick(zone: HTMLElement) {
    let pad: ReturnType<typeof nipplejs.create> | undefined;
    new ResizeObserver(() => {
        pad?.destroy();
        pad = undefined;
        stick.x = stick.y = 0;
        if (!zone.clientHeight) return;
        pad = nipplejs.create({
            zone,
            mode: "static",
            position: { left: "50%", top: "50%" },
            size: zone.clientHeight,
            color: { front: "#38e8ff", back: "rgba(56,232,255,.25)" },
        });
        pad.on("move", (e) => {
            const f = Math.min(1, e.data.force);
            stick.x = e.data.vector.x * f;
            stick.y = e.data.vector.y * f;
        });
        pad.on("end", () => (stick.x = stick.y = 0));
    }).observe(zone);
}

/** Clears held input and joystick state when gameplay ends or pauses. */
export function clearInput() {
    held.clear();
    touchHeld.clear();
    stick.x = stick.y = 0;
    document.querySelectorAll("#t-btns .on").forEach((b) => b.classList.remove("on"));
}

const gp = { steer: 0, throttle: 0, brake: 0, airbrake: false, boost: false, fire: false };

/** Edge-detected gamepad buttons for menus and camera; sticks and triggers into `gp` while playing. */
export function pollPads() {
    gp.steer = gp.throttle = gp.brake = 0;
    gp.airbrake = gp.boost = gp.fire = false;
    for (const pad of navigator.getGamepads?.() ?? []) {
        if (!pad) continue;
        const b = pad.buttons.map((x) => x.pressed || x.value > 0.5);
        const ax = (i: number) => (Math.abs(pad.axes[i] ?? 0) > 0.12 ? pad.axes[i] : 0);
        b[20] = ax(1) < -0.6;
        b[21] = ax(1) > 0.6;
        b[22] = ax(0) < -0.6;
        b[23] = ax(0) > 0.6;
        const prev = padPrev.get(pad.index) ?? [];
        const edge = (i: number) => b[i] && !prev[i];
        if (edge(9)) onPadButton("pause");
        if (edge(12) || edge(20)) onPadButton("up");
        if (edge(13) || edge(21)) onPadButton("down");
        if (edge(14) || edge(22)) onPadButton("left");
        if (edge(15) || edge(23)) onPadButton("right");
        if (edge(0)) onPadButton("select");
        if (edge(1)) onPadButton("back");
        padPrev.set(pad.index, b);
        if (!playing() || !h) continue;
        if (edge(3)) h.camera();
        gp.steer += ax(0);
        gp.throttle = Math.max(gp.throttle, pad.buttons[7]?.value ?? 0, b[0] ? 1 : 0);
        gp.brake = Math.max(gp.brake, pad.buttons[6]?.value ?? 0);
        gp.airbrake ||= b[4];
        gp.boost ||= b[5];
        gp.fire ||= b[2];
    }
}

/** This frame's controls from every device at once. */
export function readControls(): Controls {
    pollPads();
    const on = (...keys: string[]) => keys.some((k) => held.has(k));
    let steer = (on("KeyD", "ArrowRight") ? 1 : 0) - (on("KeyA", "ArrowLeft") ? 1 : 0) + stick.x + gp.steer;
    steer = Math.max(-1, Math.min(1, steer));
    const touchBrake = stick.y < -0.55;
    // On touch, thrust is automatic: the stick pulled down brakes instead.
    const auto =
        isTouch &&
        !touchBrake &&
        (stick.x !== 0 || stick.y !== 0 || touchHeld.size > 0 || document.body.classList.contains("playing"));
    return {
        steer,
        throttle: Math.min(1, (on("KeyW", "ArrowUp") ? 1 : 0) + gp.throttle + (auto ? 1 : 0)),
        brake: Math.min(1, (on("KeyS", "ArrowDown") ? 1 : 0) + gp.brake + (touchBrake ? 1 : 0)),
        airbrake: on("KeyQ", "KeyE", "KeyX") || gp.airbrake || touchHeld.has("airbrake") ? 1 : 0,
        boost: on("ShiftLeft", "ShiftRight") || gp.boost || touchHeld.has("boost"),
        fire: on("Space") || gp.fire || touchHeld.has("fire"),
    };
}
