/**
 * App — the composition root: boot, menus, the frame loop, and the flow between them.
 *
 * Purpose
 *   Wires sim/ (the race), render/ (the view), state/ (the session), store/ (saves, scores) and ui/
 *   (HUD, sheets) together. It owns the flow (boot → menu → race → end) and nothing else: rules live
 *   in sim/, drawing in render/, wording in ui/.
 *
 * Highlights
 *   - Boot: the splash emblem draws at once while the loading steps detect the GPU tier, build the
 *     renderer and an attract circuit, compile shaders and wait for fonts; the gauge follows.
 *   - Behind the menu an AI pilot flies a race on a random circuit (the attract race).
 *   - The frame loop sleeps when nothing animates (a paused or finished race, a covered menu) and
 *     wakes on input; the Governor sheds quality if frames run long.
 *
 * See also: app/events.ts (race events, end of race), app/input.ts, state/session.ts, render/view.ts.
 */
import { CRAFT, TRACKS } from "../sim/circuits";
import { MODES } from "../sim/difficulty";
import { autopilot, formatTime, makeRace, updateRace, type RaceState } from "../sim/race";
import { record } from "../sim/ghost";
import { DAILY, Session, type Course, type RunOptions } from "../state/session";
import { loadGhost, markHelpSeen, save, setCraft, setMode, totalStars } from "../store/local_scores";
import {
    resumeAudio,
    setEngine,
    setMusic,
    setMusicIntensity,
    sfx,
    suspendAudio,
    toggleMute,
    unlock,
} from "../components/audio";
import { enterFullscreen, isTouch, keepAwake, REDUCED_MOTION, type Tier } from "../components/device";
import { routeEvents } from "./events";
import { clearInput, HELP, pollPads, readControls, setPadHandler, setupInput } from "./input";
import { detectTier, frameStep, Governor, QUALITY_KEY, TIER_SETTINGS, type TierSettings } from "../render/tier";
import { applyCalm, applyLefty, options } from "../ui/options";
import { View } from "../render/view";
import type { CameraMode } from "../lib/camera";
import { setVoxelDetail } from "../render/voxel";
import { drawHud, drawMap, message, resetHud, setupMap } from "../ui/hud";
import { drawEmblem } from "../ui/emblem";
import { fillPause, type Outcome, type PauseKind } from "../ui/pause";
import { hallOfFame, highScores } from "../ui/scores";
import { COURSES, noteTutorial, startTutorial, stopTutorial, tutorialFrame } from "../ui/tutorial";
import {
    closeSheet,
    hideIntro,
    menuBack,
    menuNav,
    menuSelect,
    renderMainMenu,
    sheetOpen,
    showIntro,
    showSheet,
} from "../components/menu";
import { $ } from "../components/dom";
import { circuitFacts, circuitSelectBody, garageBody, howToBody, wireHowTo } from "../ui/pages";

const PAD_DIRS: Record<string, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const ARROWS: Record<string, [number, number]> = {
    ArrowUp: PAD_DIRS.up,
    ArrowDown: PAD_DIRS.down,
    ArrowLeft: PAD_DIRS.left,
    ArrowRight: PAD_DIRS.right,
};

let view: View;
let settings: TierSettings;
let governor: Governor;
/** The tier this boot runs (Options shows it beside Auto). */
let tier: Tier = "low";
let owed = 0;
let lastRender = 0;
/** The race the AI flies behind the menu. */
let attract: RaceState | null = null;
let attractFor = 0;
/** The main menu shows the Tutorials sub-menu (Esc / back returns to the main menu). */
let inTutorials = false;
let last = performance.now();
let mapT = 0;
let lastCount = 0;
let prevBoost = false;
const modeInfo = () => MODES.find((m) => m.id === save.mode) ?? MODES[1];
/** The run being played and the player's live choices (state/session.ts). */
const session = new Session();
/** Routes the race's events (app/events.ts), once the view exists. */
let onEvent: ReturnType<typeof routeEvents> = () => {};
/** The last outcome shown on the end dialog (so Options can return to it). */
let lastOutcome: Outcome | undefined;

const body = document.body;

const STEPS = [
    "Initialising the anti-grav core",
    "Fabricating the circuit",
    "Registering the pilots",
    "Compiling the shaders",
    "Syncing telemetry",
];

async function step(i: number) {
    $(".ls-gauge span").style.width = `${(i / STEPS.length) * 100}%`;
    $(".ls-tip").textContent = i < STEPS.length ? `Step ${i} of ${STEPS.length}: ${STEPS[i]}…` : "Ready";
    // Two frames, so the gauge paints before the next heavy step; a hidden tab gets no frames.
    await new Promise((r) => (document.hidden ? setTimeout(r) : requestAnimationFrame(() => requestAnimationFrame(r))));
}

function bootError(sub: string, tip: string) {
    $(".ls-sub").textContent = sub;
    $(".ls-sub").classList.add("error");
    $(".ls-tip").textContent = tip;
}

async function startup() {
    await step(0);
    const detected = detectTier(save.quality);
    if (detected === "none")
        return bootError(
            "This game needs WebGL2, which this browser doesn't provide.",
            "Try a current Chrome, Edge, Firefox or Safari."
        );
    tier = detected;
    document.documentElement.dataset.tier = tier;

    await step(1);
    settings = TIER_SETTINGS[tier];
    // Voxel detail for this device, before any model or terrain is meshed (their geometry is cached).
    setVoxelDetail(settings.sub);
    view = new View($("#app"), settings);
    view.calm = REDUCED_MOTION || save.calm;
    // Start where the Governor left this device last time, one step short so it can recover.
    const key = QUALITY_KEY + tier;
    let shed = Math.max(0, (Number(localStorage.getItem(key)) || 0) - 1);
    for (let i = 0; i < shed && view.degrade(); i++);
    governor = new Governor(() => {
        if (!view.degrade()) return false;
        localStorage.setItem(key, String(++shed));
        return true;
    }, settings.maxFps);
    view.onContextLost = () => {
        if (session.live) showPause("pause");
    };
    onEvent = routeEvents(view, session, {
        showPause,
        current: (r) => session.race === r,
        refocus: () => $("#pause nav button")?.focus({ preventScroll: true }),
    });
    setupInput(handlers);

    await step(2);
    newAttract();
    view.sync(attract, 0, "cinematic");

    await step(3);
    await view.warmup();

    await step(4);
    await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]);
    
    await step(STEPS.length);
    showMenu();
    wake();
}

/** The race behind the menu: an AI pilot on a random hand-built circuit, with the whole pack. */
function newAttract() {
    const track = TRACKS[Math.floor(Math.random() * TRACKS.length)];
    const craft = CRAFT[Math.floor(Math.random() * CRAFT.length)];
    const race = makeRace(track, Math.floor(Math.random() * 1000), craft, 1.02, 70);
    race.demo = true;
    race.countdown = 0.4;
    attract = race;
    attractFor = 0;
    view.load(track, craft, race.rivals);
}

function showMenu() {
    wake();
    inTutorials = false;
    void keepAwake(false);
    const wasRacing = !!session.race;
    session.end();
    stopTutorial();
    body.classList.remove("playing", "paused");
    $("#pause").classList.remove("open");
    $("#hud").hidden = true;
    hideIntro();
    $("#boot").classList.add("ready");
    $(".ls-best").textContent = save.won ? `Podiums: ${save.won} · ${totalStars()} ★` : "";
    setEngine(0);
    setMusic("menu");
    if (wasRacing) newAttract();
    renderMainMenu([
        ...(save.reached > 0
            ? [{ label: "Continue", hint: `Circuit ${save.reached + 1}`, action: () => startRun(save.reached) }]
            : []),
        { label: "New game", action: () => (save.seenHelp ? startRun(0) : howTo(() => startRun(0))) },
        { label: "Tutorials", hint: save.won ? "Step by step" : "New? Start here", action: showTutorials },
        { label: "Time trial", hint: "Race your ghost", action: () => circuitSelect(true) },
        {
            label: "Daily circuit",
            hint:
                save.daily[DAILY.key] !== undefined
                    ? `Best ${formatTime(save.daily[DAILY.key])}`
                    : `Par ${formatTime(DAILY.par)}`,
            action: () => startRun(DAILY.n, { daily: true }),
        },
        { label: "Circuits", disabled: save.reached === 0, action: () => circuitSelect(false) },
        { label: "Garage", hint: CRAFT[save.craft]?.name, action: garage },
        {
            label: "High scores",
            hint: save.scores[0] ? `Best ${save.scores[0].score.toLocaleString("en-GB")}` : undefined,
            action: () => highScores(),
        },
        { label: "Hall of fame", action: () => hallOfFame() },
        { label: "How to play", action: () => howTo() },
        {
            label: "Difficulty",
            hint: modeInfo().name,
            title: `${modeInfo().name}: ${modeInfo().blurb}`,
            action: () => (setMode(MODES[(MODES.indexOf(modeInfo()) + 1) % MODES.length].id), showMenu()),
        },
        { label: "Options", action: () => options(showMenu, tier, applyOptions) },
    ]);
}

/** Applies option changes that the view reads live (Calm, the camera). */
function applyOptions() {
    view.calm = REDUCED_MOTION || save.calm;
    session.camera = save.camera;
}

/** The Tutorials sub-menu, in the main menu's place; Esc or Back returns. */
function showTutorials() {
    inTutorials = true;
    renderMainMenu([
        ...(Object.keys(COURSES) as Course[]).map((c) => ({
            label: COURSES[c].label,
            hint: COURSES[c].hint,
            action: () => startRun(COURSES[c].n, { tutorial: c }),
        })),
        { label: "Back", action: showMenu },
    ]);
}

function circuitSelect(trial: boolean) {
    showSheet({
        title: trial ? "Time trial" : "Circuits",
        body: circuitSelectBody(
            trial ? Math.max(save.reached, TRACKS.length - 1) : save.reached,
            save.stars,
            totalStars(),
            modeInfo().shift,
            save.bests,
            (n) => (closeSheet(), startRun(n, trial ? { trial: true } : {}))
        ),
        actions: [{ label: "Back", kbd: "Esc", action: closeSheet }],
    });
}

function garage() {
    showSheet({
        title: "Garage",
        body: garageBody(save.craft, totalStars(), (i) => (setCraft(i), sfx.uiSelect(), closeSheet(), showMenu())),
        actions: [{ label: "Back", kbd: "Esc", action: closeSheet }],
    });
}

function howTo(then?: () => void) {
    wake();
    const done = () => {
        closeSheet();
        markHelpSeen();
        then?.();
    };
    showSheet({
        title: "How to play",
        body: howToBody(bindings()),
        actions: [{ label: then ? "Begin" : "Back", primary: true, action: done }],
        onBack: done,
    });
    wireHowTo($("#sheet .sheet-body"));
}

function bindings() {
    return `<h4>Controls</h4><dl class="bindings">${HELP.map(([k, a]) => `<dt>${k}</dt><dd>${a}</dd>`).join("")}</dl>`;
}

/**
 * Start circuit n. daily: the daily circuit (today's seed). trial: solo against your ghost.
 * ease: the adaptive one-band ease, offered after two races off the podium (this attempt only).
 */
function startRun(n: number, opts: RunOptions = {}) {
    wake();
    unlock();
    stopTutorial();
    // The tutorial: the gentlest band (there are no rivals, but the pace sets par).
    const shift = opts.tutorial ? MODES[0].shift : modeInfo().shift;
    const race = session.start(n, opts, shift, save.craft);
    session.camera = save.camera;
    race.onEvent = onEvent;
    session.ghost = opts.trial ? loadGhost(session.run.key) : [];
    clearInput();
    $("#boot").classList.remove("ready");
    $("#pause").classList.remove("open");
    $("#hud").hidden = false;
    body.classList.add("playing");
    body.classList.remove("paused");
    view.load(session.run.track, race.craft, race.rivals, session.ghost);
    setupMap(view.outline(200));
    resetHud();
    lastCount = 0;
    prevBoost = false;
    mapT = 0;
    view.sync(race, 0, session.camera);
    setMusic("menu");
    // The tutorial's coach card introduces the circuit itself.
    if (!opts.tutorial) {
        const t = session.run.track;
        showIntro(
            opts.daily ? "Daily circuit" : opts.trial ? "Time trial" : `Circuit ${n + 1}`,
            t.name,
            [
                t.world,
                circuitFacts(opts.daily ? DAILY.n : n, shift, t),
                opts.daily && `Par ${formatTime(DAILY.par)}`,
                opts.trial && session.ghost.length > 0 && "Your ghost is on the track",
                opts.ease && "Eased one band",
            ]
                .filter(Boolean)
                .join(" · ")
        );
    }
    if (opts.tutorial) startTutorial(race, finishTutorial, opts.tutorial);
    enterFullscreen();
    // Touch play is intermittent: keep the phone from dimming and locking mid-race.
    void keepAwake(true);
}

/** The tutorial course ended (finished or skipped): the end dialog with "Play on". */
function finishTutorial() {
    markHelpSeen();
    const r = session.race;
    if (!r) return;
    r.status = "finished";
    r.player.finished = true;
    r.player.finishTime = r.time;
    showPause("won");
}

const handlers = {
    pause: () => togglePause(),
    mute() {
        toggleMute();
        if (session.race && session.paused) showPause(($("#pause").dataset.state ?? "pause") as PauseKind, lastOutcome);
        else if (!session.race) showMenu();
    },
    camera() {
        if (!session.race || session.paused) return;
        const m: CameraMode = session.nextCamera();
        sfx.uiMove();
        message(`Camera · ${m}`, 1000);
        noteTutorial("camera");
    },
    cycle() {
        const r = session.race;
        if (!r || session.paused) return;
        r.weaponCycle = (r.weaponCycle + 1) % 4;
        sfx.uiMove();
        message(`Next pad: ${["Pulse", "Rocket", "Shield", "Mine"][(r.pickupsTaken + r.weaponCycle) % 4]}`, 1000);
    },
};

// ---- Pause / end ---------------------------------------------------------------------------------

function showPause(kind: PauseKind, outcome?: Outcome) {
    wake();
    const r = session.race;
    if (!r) return;
    lastOutcome = outcome ?? lastOutcome;
    session.paused = true;
    body.classList.add("paused");
    clearInput();
    setEngine(0);
    const el = $("#pause");
    el.dataset.kind = kind === "pause" ? "pause" : "over";
    fillPause(
        kind,
        r,
        session.run,
        {
            start: startRun,
            resume,
            options: () => options(() => showPause(kind, lastOutcome), tier, applyOptions),
            menu: showMenu,
            reached: save.reached,
            dailyBest: save.daily[DAILY.key],
        },
        kind === "pause" ? undefined : lastOutcome
    );
    $("#pause .bindings").innerHTML = bindings();
    el.dataset.state = kind;
    el.classList.add("open");
    el.querySelector<HTMLElement>("nav button")?.focus({ preventScroll: true });
}

function resume() {
    wake();
    if (!session.race || session.race.status === "finished") return;
    session.paused = false;
    body.classList.remove("paused");
    $("#pause").classList.remove("open");
    unlock();
}

function togglePause() {
    if (!session.race || session.race.status === "finished") return;
    if (session.paused) resume();
    else showPause("pause");
}

// ---- Frame loop and idle -------------------------------------------------------------------------

/** Seconds of frames after activity stops (dialogs finish animating), before the loop sleeps. */
const SETTLE = 1.5;
/** Touch devices: the attract race behind the menu sleeps after this long without input (s). */
const MENU_SLEEP = 90;
/** Touch devices: in play, rendering drops to CALM_FPS after this long without input (s). */
const CALM_AFTER = 20,
    CALM_FPS = 30;
let running = false;
let idleFor = 0;
let inputAt = performance.now();

/** Restart the loop if it is asleep, and note input (called on every input and flow change). */
function wake() {
    idleFor = 0;
    inputAt = performance.now();
    if (running || !view) return;
    running = true;
    last = lastRender = performance.now();
    owed = 0;
    governor?.reset();
    if (session.race && !session.paused) resumeAudio();
    requestAnimationFrame(frame);
}

function frame(now: number) {
    // Anything to animate? A race in play; else the attract race behind the menu, unless a sheet
    // covers it, motion is reduced, or (touch devices) nobody has touched the screen for a while.
    const quiet = (now - inputAt) / 1000;
    const touring = !session.race && !sheetOpen() && !REDUCED_MOTION && !(isTouch && quiet > MENU_SLEEP);
    const racing = !!session.race && !session.paused;
    // A race just ended: run on until its last particles land.
    const active = racing || touring || (!!session.race && session.race.status === "finished" && view.settling);
    idleFor = active ? 0 : idleFor + Math.min(0.1, (now - last) / 1000);
    if (idleFor > SETTLE) {
        running = false;
        setEngine(0);
        suspendAudio();
        return;
    }
    requestAnimationFrame(frame);
    // Frame-rate cap: the tier's, and on touch devices a calmer 30 fps once play has gone quiet.
    const cap = isTouch && racing && quiet > CALM_AFTER ? Math.min(settings.maxFps || 60, CALM_FPS) : settings.maxFps;
    if (cap) {
        owed += now - lastRender;
        lastRender = now;
        const min = 1000 / cap;
        if (owed < min - 1) return;
        owed = Math.min(owed - min, min);
    }
    const dt = frameStep(now - last);
    if (racing) governor.frame(now - last);
    last = now;
    const race = session.race;
    if (race && !session.paused) playFrame(race, dt);
    else if (race) {
        pollPads();
        view.sync(race, 0, session.camera);
    } else {
        pollPads();
        attractFrame(dt);
    }
}

/** One frame of the player's race: controls, simulation, HUD, sound, view. */
function playFrame(race: RaceState, dt: number) {
    const c = readControls();
    race.steer = c.steer;
    race.throttle = c.throttle;
    race.brake = c.brake;
    race.airbrake = c.airbrake;
    race.boostInput = c.boost;
    race.fireInput = c.fire;
    updateRace(race, dt);
    if (session.run.trial && race.status === "racing")
        record(session.tape, race.time, race.player.progress, race.player.lateral);
    // Countdown beeps on each whole second.
    if (race.countdown > 0) {
        const n = Math.ceil(race.countdown);
        if (n !== lastCount) {
            lastCount = n;
            sfx.beep();
        }
    }
    const boosting = c.boost && race.player.boost > 0.18;
    if (boosting && !prevBoost) noteTutorial("boost");
    prevBoost = boosting;
    drawHud(race, session.run.track.name);
    tutorialFrame();
    mapT -= dt;
    if (mapT <= 0) {
        mapT = 0.1;
        drawMap(race, (p, l, out) => view.mapPoint(p, l, out));
    }
    const level = race.status === "grid" ? 0.1 : race.player.speed / 140;
    setEngine(race.wrecked ? 0 : level, race.player.padBoost > 0 || boosting ? 1 : 0);
    setMusicIntensity(race.player.speed / 150);
    view.sync(race, dt, session.camera);
}

/** One frame of the attract race: the AI drives, the camera orbits; a new circuit when it ends. */
function attractFrame(dt: number) {
    const race = attract;
    if (!race) return;
    attractFor += dt;
    autopilot(race);
    updateRace(race, dt);
    if (race.status === "finished" || attractFor > 120) {
        newAttract();
        return;
    }
    view.sync(race, dt, "cinematic");
}

function inMenu() {
    return !session.race || session.paused || sheetOpen();
}

function wireEvents() {
    addEventListener("keydown", (e) => {
        // Typing a name for the high-score board: only Esc is a shortcut.
        if (e.repeat || (e.target instanceof HTMLInputElement && e.code !== "Escape")) return;
        if (e.code === "Escape") {
            if (menuBack()) return;
            if (inTutorials && !session.race) return showMenu();
            return;
        }
        if (session.race && session.paused && e.code === "KeyR" && session.race.status === "racing")
            startRun(session.run.n, {
                daily: session.run.daily,
                trial: session.run.trial,
                tutorial: session.run.tutorial,
            });
        if (session.race && session.paused && e.code === "KeyQ") showMenu();
        const arrow = ARROWS[e.code];
        if (inMenu() && arrow) {
            e.preventDefault();
            menuNav(...arrow);
        }
    });
    // Audio starts on the first press (a user gesture), its own task rather than part of a race build.
    for (const ev of ["pointerup", "keydown"] as const) addEventListener(ev, unlock, { once: true, passive: true });
    // Gamepads can't wake a sleeping loop by events, so poll their buttons slowly while idle.
    setInterval(() => !running && pollPads(), 120);
    // Any input or resize wakes the loop (and resets the quiet timers).
    for (const ev of ["keydown", "pointerdown", "pointermove", "wheel", "resize"] as const)
        addEventListener(ev, wake, { passive: true });
    setPadHandler((b) => {
        wake();
        if (b === "pause") return togglePause();
        if (!inMenu()) return;
        if (b in PAD_DIRS) menuNav(...PAD_DIRS[b]);
        else if (b === "select") menuSelect();
        else if (b === "back" && !menuBack()) {
            if (inTutorials && !session.race) showMenu();
            else if (session.race && session.paused && session.race.status === "racing") resume();
        }
    });
    $("#t-pause").addEventListener("click", togglePause);
    document.addEventListener("visibilitychange", () => {
        governor?.reset();
        if (document.hidden && session.live) showPause("pause");
        // Browsers drop the wake lock with the tab: take it back for the race in hand.
        if (!document.hidden && session.race) void keepAwake(true);
    });
    $(".ls-controls").textContent = isTouch
        ? "Tap a menu item to begin"
        : HELP.slice(0, 4)
              .map(([k, a]) => `${k}: ${a}`)
              .join("   ·   ");
    // Handles for the smoke test and the console.
    Object.defineProperty(window, "__race", { get: () => session.race });
    Object.defineProperty(window, "__view", { get: () => view });
    Object.defineProperty(window, "__startRun", { value: startRun });
}

/** Boot the game: the splash emblem, the player's options, input and event wiring, then the world build. */
export function start() {
    drawEmblem($(".ls-emblem"));
    applyLefty();
    applyCalm();
    wireEvents();
    startup().catch((err) => {
        console.error(err);
        bootError(`Couldn't start: ${err?.message ?? err}`, "Try ?tier=low in the address bar.");
    });
}
