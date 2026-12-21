/**
 * Pause — the pause dialog and the end of a race: its title, the result line, the lap splits and
 * the buttons.
 *
 * Purpose
 *   Keeps the wording and choices of the pause and end screens out of app/app.ts, which owns the
 *   flow (pausing, starting races) and hands it in as hooks.
 *
 * See also: app/app.ts (showPause, startRun), components/menu.ts (renderButtons), ui/scores.ts.
 */
import { formatTime, type RaceState } from "../sim/race";
import { difficulty } from "../sim/difficulty";
import type { Best } from "../store/local_scores";
import type { Run, RunOptions } from "../state/session";
import { renderButtons, type Action } from "../components/menu";
import { $, esc } from "../components/dom";

export type PauseKind = "pause" | "won" | "lost";
export interface PauseHooks {
    start(n: number, opts?: RunOptions): void;
    resume(): void;
    options(): void;
    menu(): void;
    /** The furthest circuit reached (the later tutorials' "Play on"). */
    reached: number;
    /** Today's best time on the daily circuit, 0 if none. */
    dailyBest: number;
}

/** What the end of a race earned: stars, score, and which personal bests it beat. */
export interface Outcome {
    stars: number;
    score: number;
    beat: { time: boolean; lap: boolean };
    best?: Best;
}

const PLACE = ["", "1st", "2nd", "3rd", "4th", "5th", "6th"];

/** The end screen's heading by how the race went. */
function title(kind: PauseKind, race: RaceState, run: Run): string {
    if (kind === "pause") return "Paused";
    if (race.wrecked) return "Wrecked";
    if (run.tutorial) return kind === "won" ? "Course complete" : "Course ended";
    if (run.trial) return "Time trial complete";
    return kind === "won"
        ? race.position === 1
            ? "Victory"
            : `${PLACE[race.position]} place`
        : `${PLACE[race.position] ?? "Last"} place`;
}

/** Populates the pause or end-of-race sheet for the current race state. */
export function fillPause(kind: PauseKind, race: RaceState, run: Run, hooks: PauseHooks, out?: Outcome) {
    $("#pause-title").textContent = title(kind, race, run);
    $("#pause .p-score").textContent = scoreLine(kind, race, run, hooks.dailyBest, out);
    drawSplits($("#pause .p-laps"), kind === "pause" ? [] : race.lapTimes, out?.best?.lap);
    renderButtons($("#pause nav"), [
        ...choices(kind, race, run, hooks),
        { label: "Options", action: hooks.options },
        { label: "Main menu", kbd: "Q", action: hooks.menu },
    ]);
}

function scoreLine(kind: PauseKind, race: RaceState, run: Run, dailyBest: number, out?: Outcome) {
    const where = run.tutorial
        ? `Tutorial · ${run.track.name}`
        : run.daily
          ? `Daily circuit · ${run.track.name}`
          : run.trial
            ? `Time trial · ${run.track.name}`
            : `Circuit ${run.n + 1} · ${run.track.name}`;
    if (kind === "pause")
        return `${where} · lap ${Math.min(race.player.lap + 1, run.track.laps)}/${run.track.laps} · ${PLACE[race.position]}`;
    if (race.wrecked) return `${where} — hull destroyed on lap ${race.player.lap + 1}. No score.`;
    const time = race.player.finishTime,
        par = race.par;
    const parts = [`${PLACE[race.position]} of ${race.rivals.length + 1}`, formatTime(time)];
    if (out && !run.tutorial) {
        if (kind === "won" && !run.trial) parts.unshift(`${"★".repeat(out.stars)}${"☆".repeat(3 - out.stars)}`);
        parts.push(`score ${out.score.toLocaleString("en-GB")}`);
    }
    if (race.bestLap) parts.push(`best lap ${formatTime(race.bestLap)}`);
    if (!run.trial && !run.tutorial) parts.push(time <= par ? "within par" : `par ${formatTime(par)}`);
    const notes: string[] = [];
    if (out?.beat.time) notes.push("new personal best");
    else if (out?.beat.lap) notes.push("new best lap");
    if (run.daily) notes.push(run.record ? "today's best!" : `today's best ${dailyBest ? formatTime(dailyBest) : "—"}`);
    if (race.startResult === "perfect") notes.push("perfect start");
    return [parts.join(" · "), notes.join(" · ")].filter(Boolean).join(" — ");
}

/** Draws the lap splits as a small list: the best lap is marked. */
function drawSplits(host: HTMLElement, laps: number[], best?: number) {
    host.replaceChildren();
    if (!laps.length) return;
    const fastest = Math.min(...laps);
    host.innerHTML = laps
        .map(
            (t, i) =>
                `<li${t === fastest ? ' class="fast"' : ""}><span>Lap ${i + 1}</span><b>${esc(formatTime(t))}</b></li>`
        )
        .join("");
    if (best && best <= fastest + 1e-6) host.classList.add("pb");
    else host.classList.remove("pb");
}

function choices(kind: PauseKind, race: RaceState, run: Run, h: PauseHooks): Action[] {
    const again = () => h.start(run.n, { daily: run.daily, trial: run.trial, tutorial: run.tutorial });
    if (kind === "pause")
        return [
            { label: "Resume", kbd: "Esc", primary: true, action: h.resume },
            {
                label: "Restart race",
                kbd: "R",
                action: () =>
                    h.start(run.n, { daily: run.daily, trial: run.trial, tutorial: run.tutorial, ease: run.ease }),
            },
        ];
    if (kind === "lost") {
        // Adaptive help: after two races without a podium on a circuit, offer it one band easier (this attempt only).
        const canEase =
            !run.daily &&
            !run.trial &&
            (run.losses ?? 0) >= 2 &&
            difficulty(run.n, -1).band < difficulty(run.n, 0).band;
        return [
            { label: "Race again", kbd: "Enter", primary: true, action: again },
            ...(canEase
                ? [{ label: "Race again, one band easier", kbd: "E", action: () => h.start(run.n, { ease: true }) }]
                : []),
        ];
    }
    if (run.tutorial)
        return [
            run.tutorial !== "basic"
                ? { label: "Play on", kbd: "Enter", primary: true, action: () => h.start(h.reached) }
                : { label: "Begin circuit 1", kbd: "Enter", primary: true, action: () => h.start(0) },
        ];
    if (run.daily || run.trial) return [{ label: "Race again", kbd: "Enter", primary: true, action: again }];
    return [
        { label: `On to circuit ${run.n + 2}`, kbd: "Enter", primary: true, action: () => h.start(run.n + 1) },
        { label: "Race again", action: again },
    ];
}
