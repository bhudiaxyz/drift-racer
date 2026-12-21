/**
 * Pages — the content of the game's sheets: circuit select, the garage, How to play, and the
 * circuit facts line the intro card shows.
 *
 * Purpose
 *   Builds each page from the sim's own tables (circuits, craft, modes), so the help and the
 *   choices always match the game; components/menu.ts shows them.
 *
 * Usage
 *   app/app.ts: `showSheet({ body: circuitSelectBody(...) })`, `howToBody(controls)` then
 *   `wireHowTo(root)`; `showIntro(..., circuitFacts(n, shift, track))`.
 *
 * Highlights
 *   - Names and labels go in through esc() or textContent; nothing is injected raw.
 *
 * See also: components/menu.ts, app/app.ts, sim/circuits.ts, sim/difficulty.ts.
 */
import { CRAFT, circuitFor, craftUnlocked, type CraftDefinition, type TrackDefinition } from "../sim/circuits";
import { bandName, paceWord } from "../sim/difficulty";
import { formatTime } from "../sim/race";
import { esc } from "../components/dom";
import { icon } from "./icons";
import type { Best } from "../store/local_scores";

const BIOME_NAME = {
    city: "Neon city",
    ice: "Frozen ridge",
    volcanic: "Ash field",
    desert: "Desert basin",
    station: "Space station",
} as const;

/** The concise circuit facts shown in circuit select and the intro. */
export const circuitFacts = (n: number, shift: number, track: TrackDefinition) =>
    `${bandName(n, shift)} · ${BIOME_NAME[track.biome]} · ${track.laps} laps · rivals ${paceWord(n, shift)}`;

/** Circuit select: circuits 1 .. reached + 1 with band, setting, best stars and personal best. */
export function circuitSelectBody(
    reached: number,
    stars: Record<number, number>,
    total: number,
    shift: number,
    bests: Record<string, Best>,
    onPick: (n: number) => void
) {
    const body = document.createElement("div");
    const note = document.createElement("p");
    note.className = "cr-note";
    note.textContent = `${total} ★ earned. Stars unlock craft in the garage. Finish on the podium to open the next circuit.`;
    const list = document.createElement("ol");
    list.className = "circuits";
    for (let n = 0; n <= reached; n++) {
        const t = circuitFor(n),
            st = stars[n] ?? 0,
            best = bests[`${t.name}:${t.seed}`];
        const li = document.createElement("li");
        const b = document.createElement("button");
        b.type = "button";
        b.dataset.biome = t.biome;
        b.innerHTML =
            `<i>${n + 1}</i><span><b>${esc(t.name)}</b><small>${esc(circuitFacts(n, shift, t))}</small>` +
            `<small class="pb">${best ? `Best ${esc(formatTime(best.time))} · lap ${esc(formatTime(best.lap))}` : "Not raced yet"}</small></span>` +
            `<em aria-label="${st} of 3 stars">${"★".repeat(st)}${"☆".repeat(3 - st)}</em>`;
        b.addEventListener("click", () => onPick(n));
        li.append(b);
        list.append(li);
    }
    body.append(note, list);
    return body;
}

/** The garage: the four craft with their stats; locked ones show the stars they need. */
export function garageBody(selected: number, totalStars: number, onPick: (i: number) => void) {
    const body = document.createElement("div");
    const note = document.createElement("p");
    note.className = "cr-note";
    note.textContent = `${totalStars} ★ earned. Each craft trades speed, handling and strength differently.`;
    const list = document.createElement("ul");
    list.className = "garage";
    CRAFT.forEach((c, i) => {
        const open = craftUnlocked(i, totalStars);
        const li = document.createElement("li");
        const b = document.createElement("button");
        b.type = "button";
        b.disabled = !open;
        b.className = i === selected ? "on" : "";
        b.style.setProperty("--livery", `#${c.colour.toString(16).padStart(6, "0")}`);
        b.innerHTML = `<i></i><span><b>${esc(c.name)}</b><small>${esc(open ? c.team : `Unlocks at ${c.stars} ★`)}</small>${statBars(c)}</span>`;
        b.addEventListener("click", () => onPick(i));
        li.append(b);
        list.append(li);
    });
    body.append(note, list);
    return body;
}

/** Six small bars: acceleration, top speed, handling, grip, shield, weapon power (1.0 = the average craft). */
function statBars(c: CraftDefinition) {
    const rows: [string, number][] = [
        ["Accel", c.acceleration],
        ["Speed", c.topSpeed],
        ["Handling", c.handling],
        ["Grip", c.grip],
        ["Shield", c.shield],
        ["Weapons", c.weaponPower],
    ];
    return `<span class="stats">${rows.map(([n, v]) => `<span>${n}<s style="--v:${Math.max(0.08, Math.min(1, (v - 0.8) / 0.45)).toFixed(2)}"></s></span>`).join("")}</span>`;
}

const RULES = `<h4>The race</h4>
<p>Race three laps of an anti-gravity circuit against five rivals. Finish on the podium to unlock the next circuit and earn stars: one for the podium, two for the win, three for the win inside par.</p>
<p>Your craft hovers and slides rather than grips. Lean on the walls and you lose speed and hull; lose the hull and you are wrecked.</p>
<p>The <b>Daily circuit</b> is one generated course for everyone each day. <b>Time trial</b> is solo against your own ghost.</p>`;

const PADS = `<h4>Pads and pickups</h4>
<ul class="legend">
<li>${icon("pulse")}<span><b>Weapon pads</b> (cyan crystals) arm you with a Pulse, a Rocket, a Mine or a Shield. They go dark for a few seconds once taken.</span></li>
<li>${icon("boost")}<span><b>Boost pads</b> (orange chevrons) give a free surge: they are on the best line.</span></li>
<li>${icon("shield")}<span><b>Repair zone</b> (green strip, right side, late in the lap) mends hull and shield while you drive along it.</span></li>
</ul>
<h4>Weapons</h4>
<ul class="legend">
<li>${icon("pulse")}<span><b>Pulse</b>: a fast bolt, light damage.</span></li>
<li>${icon("rocket")}<span><b>Rocket</b>: slower and heavy.</span></li>
<li>${icon("mine")}<span><b>Mine</b>: dropped behind you; it waits on the road.</span></li>
<li>${icon("shield")}<span><b>Shield</b>: restores your energy at once.</span></li>
</ul>`;

const DRIFT = `<h4>Drift and boost</h4>
<ul class="legend">
<li>${icon("airbrake")}<span>Hold the <b>airbrake</b> while steering through a bend: the flaps open and the craft slides, keeping its speed.</span></li>
<li>${icon("boost")}<span>A controlled slide with thrust held charges the <b>boost</b> bar. Spend it out of the bend, on a straight.</span></li>
</ul>
<h4>The rev start</h4>
<p>On the grid, press thrust in the <b>last second</b> of the countdown for a perfect launch. Press it too early and the engine stalls.</p>`;

const SCORE = `<h4>Score and stars</h4>
<p>A finish scores points for your place, for speed against par, for a clean hull, and for a perfect start, hits and boost pads. Stars add up across circuits and unlock new craft in the garage. Finishing on the podium can put you on this device's High scores and the online Hall of Fame.</p>`;

const PAGES = ["The race", "Controls", "Drift and boost", "Pads and weapons", "Score and stars"];

/** Builds the How to Play sheet body for the active control scheme (`controls` is generated markup). */
export function howToBody(controls: string) {
    const pages = [RULES, controls, DRIFT, PADS, SCORE];
    return (
        pages
            .map((html, i) => `<section class="ht-page" data-page="${i}"${i ? " hidden" : ""}>${html}</section>`)
            .join("") +
        `<div class="ht-pager"><button class="cr-nav ht-prev" aria-label="Previous page">◀</button>` +
        `<span class="ht-step" aria-live="polite"></span>` +
        `<button class="cr-nav ht-next" aria-label="Next page">▶</button></div>`
    );
}

/** Wires the pager inside a rendered How to Play sheet. */
export function wireHowTo(root: HTMLElement) {
    const pages = [...root.querySelectorAll<HTMLElement>(".ht-page")];
    const step = root.querySelector<HTMLElement>(".ht-step")!;
    let i = 0;
    const show = () => {
        pages.forEach((p, k) => (p.hidden = k !== i));
        step.textContent = `${i + 1} / ${pages.length} · ${PAGES[i]}`;
    };
    root.querySelector(".ht-prev")!.addEventListener(
        "click",
        () => ((i = (i + pages.length - 1) % pages.length), show())
    );
    root.querySelector(".ht-next")!.addEventListener("click", () => ((i = (i + 1) % pages.length), show()));
    show();
}
