/**
 * Events — what each race event shows and sounds like, and the end of a race (scores, stars,
 * personal bests, the ghost, the end dialog).
 *
 * Purpose
 *   Keeps the composition root (app/app.ts) to the flow: the race reports what happened, this
 *   routes it to the view's particles, the HUD, audio, the tutorial and the store.
 *
 * Usage
 *   app/app.ts, once the view exists: `race.onEvent = routeEvents(view, session, hooks)` for every
 *   race it starts; the router calls `hooks.showPause` when a race ends.
 *
 * Highlights
 *   - A race ends in `endRace`: the podium rule, stars, score, personal bests, the ghost and the
 *     daily best are all decided here, in one place.
 *   - The player's own events are loud; rivals' are not announced.
 *
 * See also: app/app.ts, sim/race.ts (RaceEvent), components/audio.ts, ui/hud.ts, store/local_scores.ts.
 */
import { raceScore, raceStars, type RaceEvent, type RaceState } from "../sim/race";
import { DAILY, type Session } from "../state/session";
import { markHelpSeen, recordBest, recordDaily, recordLoss, recordWin, saveGhost, save } from "../store/local_scores";
import { setMusic, sfx } from "../components/audio";
import { buzz } from "../components/device";
import type { View } from "../render/view";
import { message } from "../ui/hud";
import type { Outcome, PauseKind } from "../ui/pause";
import { offerScore } from "../ui/scores";
import { noteTutorial } from "../ui/tutorial";
import { formatTime } from "../sim/race";

/** Phone vibrations (ms, components/device.ts buzz). */
export const BUZZ = { wall: 25, hit: 60, hurt: 90, pad: 18, wreck: 260 };
const WEAPON_WORD = { pulse: "Pulse", rocket: "Rocket", mine: "Mine", shield: "Shield" } as const;

/** What the router calls back into the app for: the end dialog. */
export interface EventHooks {
    showPause(kind: PauseKind, outcome?: Outcome): void;
    /** Is `race` still the one in play (the Hall of Fame answers late)? */
    current(race: RaceState): boolean;
    refocus(): void;
}

/** Records and decides the end of the race that just finished; returns the dialog kind and outcome. */
export function endRace(session: Session): { kind: PauseKind; outcome: Outcome } {
    const r = session.race!,
        run = session.run,
        ok = r.player.finished && !r.wrecked;
    const podium = ok && (r.position <= 3 || run.trial || !!run.tutorial);
    const stars = run.daily || run.trial || run.tutorial ? 0 : raceStars(r);
    const score = raceScore(r);
    let beat = { time: false, lap: false };
    if (ok && !run.tutorial) beat = recordBest(run.key, r.player.finishTime, r.bestLap);
    if (run.trial && beat.time) saveGhost(run.key, session.tape.data);
    if (!run.daily && !run.trial && !run.tutorial) {
        if (podium) recordWin(run.n, stars);
        else run.losses = recordLoss(run.n);
    }
    if (ok && run.daily) run.record = recordDaily(DAILY.key, r.player.finishTime);
    if (run.tutorial) markHelpSeen();
    return { kind: podium ? "won" : "lost", outcome: { stars, score, beat, best: save.bests[run.key] } };
}

/** Builds the race event handler: view effects, sounds, messages, the tutorial and the end flow. */
export function routeEvents(view: View, session: Session, hooks: EventHooks) {
    return (e: RaceEvent) => {
        const race = session.race;
        if (!race) return;
        view.event(e);
        switch (e.type) {
            case "launch":
                if (e.result === "perfect") (sfx.launch(), message("PERFECT START", 1800, "gold"));
                else if (e.result === "stall") (sfx.stall(), message("ENGINE STALL", 1800, "bad"));
                else sfx.go();
                setMusic("race");
                break;
            case "lap":
                if (e.final) (sfx.final(), message("FINAL LAP", 2200, "gold"), setMusic("final"));
                else
                    (e.best ? sfx.best() : sfx.lap(),
                        message(
                            `LAP ${e.lap + 1} · ${formatTime(e.time)}${e.best ? " · BEST" : ""}`,
                            2000,
                            e.best ? "gold" : "info"
                        ));
                break;
            case "pickup":
                sfx.pickup();
                message(`${WEAPON_WORD[e.weapon].toUpperCase()} ARMED`, 1400, "good");
                noteTutorial("pickup");
                buzz(BUZZ.pad);
                break;
            case "pad":
                sfx.pad();
                message("BOOST PAD", 900, "gold");
                noteTutorial("pad");
                buzz(BUZZ.pad);
                break;
            case "fire":
                sfx[e.weapon]?.();
                noteTutorial("fire");
                break;
            case "hit":
                sfx.hit();
                message("DIRECT HIT", 1200, "good");
                buzz(BUZZ.hit);
                break;
            case "hurt":
                sfx.hurt();
                message("HIT TAKEN", 1000, "bad");
                buzz(BUZZ.hurt);
                break;
            case "wall":
                sfx.wall();
                noteTutorial("wall");
                buzz(BUZZ.wall);
                break;
            case "repair":
                sfx.repair();
                message("REPAIRING", 1200, "good");
                noteTutorial("repair");
                break;
            case "position":
                (e.to < e.from ? sfx.pass : sfx.lose)();
                break;
            case "finish": {
                const { kind, outcome } = endRace(session);
                sfx[kind === "won" ? "win" : "over"]();
                setMusic("menu");
                message(race.position === 1 ? "VICTORY" : "FINISH", 2400, "gold");
                window.setTimeout(() => hooks.showPause(kind, outcome), 2200);
                if (kind === "won" && !session.run.trial && !session.run.tutorial && outcome.score > 0) {
                    const run = session.run,
                        level = `${run.daily ? "Daily" : `Circuit ${run.n + 1}`} · ${run.track.name} · ${race.position}${["", "st", "nd", "rd"][race.position]}`;
                    window.setTimeout(
                        () =>
                            void offerScore({ score: outcome.score, level }, () => hooks.current(race), hooks.refocus),
                        2600
                    );
                }
                break;
            }
            case "wreck": {
                const { kind, outcome } = endRace(session);
                sfx.wreck();
                setMusic("menu");
                buzz(BUZZ.wreck);
                message("WRECKED", 2400, "bad");
                window.setTimeout(() => hooks.showPause(kind, outcome), 2200);
                break;
            }
        }
    };
}
