/**
 * Tutorial — the guided courses: a solo practice race with a coach card that waits for you to do
 * each thing it explains.
 *
 * Purpose
 *   Teaches thrust and steering, the airbrake drift and boost, then pads, weapons and the repair
 *   zone. Each step either explains (Next) or asks for an action and moves on when the race shows
 *   it was done (a state check, or an event the app reports through `noteTutorial`).
 *
 * Usage
 *   app/app.ts: `startTutorial(race, hooks, course)`, `tutorialFrame(race)` each frame,
 *   `noteTutorial("pad" | "pickup" | "fire" | "repair" | "boost" | "camera" | "wall")` on events.
 *
 * Highlights
 *   - Text goes in through textContent; the highlighted HUD element is a CSS selector.
 *   - Each course is a solo race (no rivals) on its own circuit, so nothing interrupts the lesson.
 *
 * See also: state/session.ts (Course), app/app.ts, index.html (#coach).
 */
import type { RaceState } from "../sim/race";
import type { Course } from "../state/session";
import { byId } from "../components/dom";

type Tally = Record<string, number>;
interface Step {
    title: string;
    text: string;
    /** The HUD element to highlight (CSS selector). */
    target?: string;
    /** Moves on when this holds; without it the step waits for Next. */
    done?: (r: RaceState, t: Tally) => boolean;
}

/** The tutorials: menu label and hint, circuit (0-based) and steps. */
export const COURSES: Record<Course, { label: string; hint: string; n: number; steps: Step[] }> = {
    basic: {
        label: "Basics",
        hint: "Thrust, steering, the walls and the camera",
        n: 0,
        steps: [
            {
                title: "Welcome, pilot",
                text: "You fly an anti-gravity craft: it hovers above the road and slides rather than grips. This short course teaches the controls. The race starts after the countdown; there are no rivals here.",
            },
            {
                title: "Thrust",
                text: "Hold W (or the stick, or the right trigger) to accelerate. On a touch screen thrust is automatic.",
                target: "#h-speed",
                done: (r) => r.player.speed > 40,
            },
            {
                title: "Steer",
                text: "Steer with A and D (or the stick). The craft leans and slides: steer early, and ease off the stick to straighten.",
                done: (r) => Math.abs(r.player.lateral) > 2.5,
            },
            {
                title: "Mind the walls",
                text: "The edge of the road is a barrier. Scraping it costs speed and hull; the hull bar is under the speed. Touch the barrier once to see.",
                target: "#h-hull",
                done: (_r, t) => (t.wall ?? 0) > 0,
            },
            {
                title: "Change the view",
                text: "Press C (or the camera button) to cycle chase, cockpit and cinematic views. Pick the one you drive best with.",
                done: (_r, t) => (t.camera ?? 0) > 0,
            },
            {
                title: "Finish a lap",
                text: "Race round one full lap. The map, top right, shows the circuit and where you are.",
                target: "#h-map",
                done: (r) => r.player.lap >= 1,
            },
        ],
    },
    intermediate: {
        label: "Drift and boost",
        hint: "The airbrake slide, boost and boost pads",
        n: 1,
        steps: [
            {
                title: "The airbrake",
                text: "Hold Q, E or X (the AIR button) while steering through a bend. The flaps open and the craft slides: you keep your speed and swing wide.",
                done: (r) => r.player.drift > 0.6,
            },
            {
                title: "Charge boost",
                text: "Sliding through a bend at speed, with thrust held, charges the boost bar. Keep the slide going until the bar fills a little.",
                target: "#h-boost",
                done: (r) => r.player.boost > 0.3,
            },
            {
                title: "Spend it",
                text: "Press Shift (or the BOOST button) to burn the charge for a burst of speed. Boost is best used out of a bend and on straights.",
                target: "#h-boost",
                done: (_r, t) => (t.boost ?? 0) > 0,
            },
            {
                title: "Boost pads",
                text: "Orange chevrons on the road are boost pads: drive over one for a free surge. They sit on the best line, so look ahead for them.",
                done: (_r, t) => (t.pad ?? 0) > 0,
            },
            {
                title: "Loops, corkscrews, jumps",
                text: "Some circuits have a vertical loop, a corkscrew and a jump. The craft sticks to the road through all of them: keep your thrust on and your line steady; the camera rolls with you.",
            },
            {
                title: "Finish a lap",
                text: "Take a lap using the airbrake in every bend and a boost on each straight.",
                done: (r) => r.player.lap >= 1,
            },
        ],
    },
    advanced: {
        label: "Pads and combat",
        hint: "Rev start, weapon pads, firing and the repair zone",
        n: 2,
        steps: [
            {
                title: "The rev start",
                text: "At the start, press thrust in the last second of the countdown for a perfect launch. Press it too early and the engine stalls. (Try it on your next race.)",
            },
            {
                title: "Weapon pads",
                text: "The glowing cyan crystals are weapon pads: drive through one to arm your craft. Rivals use them too, and each pad goes dark for a few seconds once taken.",
                target: "#h-weapon",
                done: (_r, t) => (t.pickup ?? 0) > 0,
            },
            {
                title: "Fire",
                text: "Press Space (or FIRE) to use what you picked up: a pulse, a rocket, a mine behind you, or a shield that restores your energy. There are no targets here: just see it fly.",
                target: "#h-weapon",
                done: (_r, t) => (t.fire ?? 0) > 0,
            },
            {
                title: "Shield and hull",
                text: "Damage takes your shield first, then the hull. If the hull reaches zero you are wrecked and the race is over.",
                target: "#h-hull",
            },
            {
                title: "The repair zone",
                text: "A green strip on the right-hand side of the road, late in the lap, repairs hull and shield while you drive along it. Leave the racing line to use it when you are hurt.",
                done: (_r, t) => (t.repair ?? 0) > 0,
            },
            { title: "Finish the course", text: "Take a lap to finish the course.", done: (r) => r.player.lap >= 1 },
        ],
    },
};

let step = -1;
let tally: Tally = {};
let steps: Step[] = [];
let onFinish: () => void = () => {};
let race: RaceState | null = null;
let lit: HTMLElement[] = [];
/** Step checks run every few frames. */
const CHECK_EVERY = 6;
let frames = 0;

/** Whether a tutorial step is currently active. */
export const tutorialActive = () => step >= 0;

/** Starts the selected course; `finish` runs when the player completes or ends it. */
export function startTutorial(r: RaceState, finish: () => void, course: Course) {
    steps = COURSES[course].steps;
    onFinish = finish;
    race = r;
    tally = {};
    byId("coach-next").onclick = () => next();
    byId("coach-end").onclick = () => end();
    show(0);
}

function end() {
    const f = onFinish;
    stopTutorial();
    f();
}

/** Tells the active course that something happened (an event name, see the header). */
export function noteTutorial(what: string) {
    if (step >= 0) tally[what] = (tally[what] ?? 0) + 1;
}

/** Stops the active tutorial and clears its transient state. */
export function stopTutorial() {
    race = null;
    step = -1;
    light(null);
    byId("coach").hidden = true;
}

function next() {
    if (step + 1 < steps.length) show(step + 1);
    else end();
}

function show(i: number) {
    step = i;
    frames = 0;
    const s = steps[i];
    byId("coach").hidden = false;
    byId("coach-step").textContent = `Step ${i + 1} of ${steps.length}`;
    byId("coach-title").textContent = s.title;
    byId("coach-text").textContent = s.text;
    byId("coach-dots").style.setProperty("--done", String((i + 1) / steps.length));
    // Explaining steps wait for Next; doing steps can be skipped.
    byId("coach-next").textContent = i === steps.length - 1 ? "Finish" : s.done ? "Skip" : "Next";
    byId("coach-next").classList.toggle("quiet", !!s.done);
    light(s.target ?? null);
}

function light(sel: string | null) {
    for (const el of lit) el.classList.remove("coach-hl");
    lit = sel ? [...document.querySelectorAll<HTMLElement>(sel)] : [];
    for (const el of lit) el.classList.add("coach-hl");
}

/** Checks the active step against the race; call once per frame. */
export function tutorialFrame() {
    if (step < 0 || !race) return;
    const s = steps[step];
    if (frames++ % CHECK_EVERY === 0 && s.done?.(race, tally)) next();
}
