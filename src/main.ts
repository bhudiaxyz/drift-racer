import "./styles/styles.css";
import * as THREE from "three";
import { TRACKS, CRAFT, makeRace, updateRace, formatTime, type RaceState } from "./core/race";
import { RaceView } from "./render/racer";
import { loadChampionship, recordRound, type ChampionshipSave } from "./core/championship";
import { RaceAudio } from "./audio/synth";
import {
    calculateRaceScore,
    formatScore,
    getHighScores,
    getPilotName,
    recordHighScore,
    setPilotName,
    updateHighScoreName,
    type ScoreMode,
} from "./store/high-scores";
import { isHallOfFameConfigured, loadHallOfFame, submitHallOfFame } from "./store/hall-of-fame";

const app = document.querySelector<HTMLDivElement>("#app")!;
app.innerHTML = `
 <canvas id="race-view" aria-label="Drift Racer 3D anti-gravity racing circuit"></canvas><div class="scanlines"></div>
 <header class="topbar"><div class="brand">DRIFT<span>RACER</span><small>ANTI-GRAVITY LEAGUE</small></div><div class="top-right"><span class="signal">● SYSTEM ONLINE</span><button id="sound" class="icon-btn" aria-label="Toggle sound">♫</button></div></header>
 <section id="home" class="screen"><div class="eyebrow">THE FUTURE IS A RACE TRACK</div><h1>DEFY<br><em>GRAVITY.</em></h1><p class="lead">Master the drift. Conquer the circuit.</p><p class="mode-teaser">QUICK RACE · TIME TRIAL · CHAMPIONSHIP</p><label class="pilot-name-label" for="pilot-name">PILOT CALLSIGN</label><input id="pilot-name" class="pilot-name" maxlength="16" autocomplete="nickname" value="PILOT"><div class="hero-actions"><button id="race-now" class="primary">ENTER THE GRID ↗</button><button id="championship" class="secondary">CHAMPIONSHIP</button><button id="high-scores" class="secondary">HIGH SCORES</button><button id="hall-of-fame" class="secondary">HALL OF FAME</button><button id="how" class="secondary">FLIGHT MANUAL</button></div><div class="hero-meta"><span>ANTI-GRAVITY GRAND PRIX</span><span>MACRO / MICRO VOXEL WORLDS</span></div></section>
 <section id="garage" class="screen hidden"><div class="eyebrow">RACE SELECT / PILOT CONFIGURATION</div><h2>CHOOSE YOUR<br><em>FRONTIER.</em></h2><div class="mode-select"><label for="game-mode">RACE FORMAT</label><select id="game-mode"><option value="race">QUICK RACE · 6 PILOTS</option><option value="time-trial">TIME TRIAL · SOLO</option><option value="championship">CHAMPIONSHIP ROUND</option></select><small id="mode-description">Race against five rival pilots.</small></div><div id="tracks" class="track-list"></div><div id="track-record" class="track-record"></div><div class="craft-select"><label for="craft">HOVERCRAFT</label><select id="craft"></select><span id="craft-stats"></span></div><div class="garage-actions"><button id="back" class="secondary">← BACK</button><button id="launch" class="primary">LAUNCH RACE ↗</button></div></section>
 <section id="scores" class="screen hidden"><div class="eyebrow">DRIFT RACER / LOCAL RECORDS</div><h2>HIGH<br><em>SCORES.</em></h2><div class="score-filters"><label>CIRCUIT<select id="local-score-track"></select></label><label>FORMAT<select id="local-score-mode"><option value="all">ALL FORMATS</option><option value="race">QUICK RACE</option><option value="time-trial">TIME TRIAL</option><option value="championship">CHAMPIONSHIP</option></select></label></div><div id="local-score-list" class="leaderboard"></div><button id="scores-back" class="secondary">← BACK</button></section>
 <section id="hof" class="screen hidden"><div class="eyebrow">DRIFT RACER / GLOBAL RECORDS</div><h2>HALL OF<br><em>FAME.</em></h2><div class="score-filters"><label>CIRCUIT<select id="hof-track"></select></label><label>FORMAT<select id="hof-mode"><option value="all">ALL FORMATS</option><option value="race">QUICK RACE</option><option value="time-trial">TIME TRIAL</option><option value="championship">CHAMPIONSHIP</option></select></label></div><p id="hof-status" class="leaderboard-status"></p><div id="hof-list" class="leaderboard"></div><button id="hof-refresh" class="secondary">↻ REFRESH</button><button id="hof-back" class="secondary">← BACK</button></section>
 <section id="manual" class="screen hidden"><div class="eyebrow">PILOT BRIEFING / RACE FORMATS</div><h2>OWN THE<br><em>APEX.</em></h2><div class="manual-grid"><p><b>W / ↑</b><span>THRUST</span></p><p><b>S / ↓</b><span>BRAKE</span></p><p><b>A / D</b><span>STEER</span></p><p><b>SHIFT</b><span>AIRBRAKE / DRIFT</span></p><p><b>SPACE</b><span>DRIFT BOOST</span></p><p><b>F</b><span>FIRE WEAPON</span></p><p><b>Q / E</b><span>CYCLE NEXT PICKUP</span></p><p><b>C</b><span>CAMERA VIEW</span></p><p><b>F3</b><span>PERFORMANCE HUD</span></p><p><b>ESC / P</b><span>PAUSE</span></p><p><b>GAMEPAD</b><span>LEFT STICK + RT / A</span></p><p><b>TIME TRIAL</b><span>SOLO · PERSONAL BEST GHOST</span></p><p><b>CHAMPIONSHIP</b><span>LEAGUE POINTS · UNLOCKS</span></p></div><button id="manual-back" class="secondary">← BACK</button></section>
 <section id="champ" class="screen hidden"><div class="eyebrow">DRIFT RACER / WORLD SERIES</div><h2>THE<br><em>CHAMPIONSHIP.</em></h2><div class="champ-stats"><div><b id="points">000</b><span>LEAGUE POINTS</span></div><div><b id="credits">0000</b><span>TEAM CREDITS</span></div><div><b id="round">00</b><span>ROUNDS RACED</span></div></div><div id="history" class="history"></div><button id="champ-back" class="secondary">← BACK</button><button id="champ-continue" class="primary">CONTINUE CHAMPIONSHIP ↗</button></section>
 <section id="hud" class="hud hidden"><div class="hud-left"><div class="hud-label">LAP</div><div class="lap"><b id="lap">01</b><span>/ 03</span></div><div class="track-name" id="hud-track"></div><div class="hullbar"><i id="hullbar"></i></div><small>HULL / SHIELD</small></div><div class="hud-center"><div id="countdown" class="countdown"></div><div class="position"><b id="position">01</b><span> / 06 POSITION</span></div><div id="pickup" class="pickup"></div></div><div class="hud-right"><div class="speed"><b id="speed">000</b><span>KM/H</span></div><div class="speedbar"><i id="speedbar"></i></div><div class="boostbar"><i id="boostbar"></i></div><div class="timer" id="timer">00:00.000</div><div class="weapon-hud"><span>WEAPON</span><b id="weapon">—</b><small>F FIRE · Q/E PICKUP</small></div></div><div class="race-bottom"><span>W THRUST</span><span>A/D STEER</span><span>SHIFT DRIFT</span><span>SPACE BOOST</span><button id="pause" class="pause-btn">Ⅱ</button></div></section>
 <section id="pause-screen" class="modal hidden"><div class="modal-card"><div class="eyebrow">RACE CONTROL</div><h2>PAUSED<span>.</span></h2><button id="resume" class="primary">RESUME RACE ↗</button><button id="restart" class="secondary">RESTART</button><button id="quit" class="secondary">ABORT TO MENU</button></div></section>
 <section id="finish" class="modal hidden"><div class="modal-card"><div class="eyebrow">CHECKERED FLAG</div><h2 id="finish-title">RACE<br><em>COMPLETE.</em></h2><p id="finish-time"></p><p id="finish-award" class="award"></p><label class="finish-name-label" for="finish-pilot-name">PILOT CALLSIGN</label><input id="finish-pilot-name" class="pilot-name" maxlength="16" autocomplete="nickname"><button id="submit-hof" class="secondary" ${isHallOfFameConfigured() ? "" : "disabled"}>SUBMIT TO HALL OF FAME ↗</button><p id="hof-submit-status" class="leaderboard-status"></p><button id="again" class="primary">NEXT RACE ↗</button><button id="finish-home" class="secondary">RETURN TO MENU</button></div></section>
 <div class="touch-controls"><div id="touch-steering" class="touch-steering" role="slider" aria-label="Steering" aria-valuemin="-1" aria-valuemax="1" aria-valuenow="0"><i></i></div><button data-key="ArrowDown">BRAKE</button><button data-key="ArrowUp">THRUST</button><button data-key="Shift">DRIFT</button><button data-key="Space">BOOST</button><button data-key="KeyF">FIRE</button></div><div id="perf" class="perf hidden">FPS -- · FRAME -- MS · CHASE CAM</div><div class="corner-mark">DR-09 <span>///</span> 209X</div>`;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const screens = ["home", "garage", "manual", "champ", "scores", "hof"].map((id) => $(id));
const show = (screen: HTMLElement) => {
    screens.forEach((s) => s.classList.add("hidden"));
    screen.classList.remove("hidden");
};
type GameMode = "race" | "time-trial" | "championship";
let selected = 0,
    selectedCraft = CRAFT[0],
    gameMode: GameMode = "race",
    view: RaceView | null = null,
    state: RaceState | null = null,
    running = false,
    last = 0,
    frameToken = 0,
    save: ChampionshipSave = loadChampionship(),
    lastLocalScore: ReturnType<typeof recordHighScore> | null = null;
const audio = new RaceAudio(),
    keys = new Set<string>();
let touchThrottle = 0,
    touchBrake = 0,
    touchSteer = 0,
    touchDrift = 0,
    touchBoost = 0,
    touchFire = 0,
    lastBoost = 0,
    lastProjectileCount = 0,
    lastHull = 100,
    hudAccumulator = 0,
    gamepadPauseWasDown = false;
type GhostSample = { t: number; progress: number; lateral: number };
let replay: GhostSample[] = [],
    lastReplaySample = 0,
    perfVisible = false,
    fpsFrames = 0,
    fpsStart = performance.now();
function buildTrackList() {
    const unlocked = save.unlockedTracks;
    $("tracks").innerHTML = TRACKS.map(
        (t, i) =>
            `<button class="track-card ${i === selected ? "active" : ""}" data-track="${i}" ${unlocked.includes(t.name) ? "" : "disabled"}><span>0${i + 1}</span><b>${t.name}</b><small>${t.world}${unlocked.includes(t.name) ? "" : " · LOCKED"}</small><i>↗</i></button>`
    ).join("");
    updateTrackRecord();
}
function updateTrackRecord() {
    const track = TRACKS[selected];
    let best = "NO PERSONAL BEST YET";
    try {
        const t = Number(localStorage.getItem(`drift-racer-time-trial:${track.name}`) || "0");
        if (t > 0) best = `PERSONAL BEST · ${formatTime(t)}`;
    } catch {}
    $("track-record").textContent = best;
}
function buildCrafts() {
    const select = $("craft") as HTMLSelectElement;
    select.innerHTML = CRAFT.map(
        (c) =>
            `<option value="${c.id}" ${save.unlockedCraft.includes(c.id) ? "" : "disabled"}>${c.name}${save.unlockedCraft.includes(c.id) ? "" : " · LOCKED"}</option>`
    ).join("");
    select.value = selectedCraft.id;
    updateCraftStats();
}
function updateCraftStats() {
    const c = CRAFT.find((x) => x.id === ($("craft") as HTMLSelectElement).value) ?? selectedCraft;
    $("craft-stats").textContent =
        `ACC ${Math.round(c.acceleration * 100)} · TOP ${Math.round(c.topSpeed * 100)} · HANDLING ${Math.round(c.handling * 100)} · SHIELD ${Math.round(c.shield * 100)}`;
}
buildTrackList();
buildCrafts();
$("pilot-name").value = getPilotName();
$("pilot-name").addEventListener("change", () => {
    const name = setPilotName(($("pilot-name") as HTMLInputElement).value);
    ($("pilot-name") as HTMLInputElement).value = name;
});
$("race-now").onclick = () => {
    gameMode = "race";
    ($("game-mode") as HTMLSelectElement).value = gameMode;
    updateModeDescription();
    buildTrackList();
    buildCrafts();
    show($("garage"));
};
$("how").onclick = () => show($("manual"));
$("championship").onclick = () => {
    gameMode = "championship";
    ($("game-mode") as HTMLSelectElement).value = gameMode;
    updateModeDescription();
    showChamp();
};
$("back").onclick = () => show($("home"));
$("manual-back").onclick = () => show($("home"));
$("champ-back").onclick = () => show($("home"));
$("high-scores").onclick = () => {
    buildScoreFilters();
    renderLocalScores();
    show($("scores"));
};
$("scores-back").onclick = () => show($("home"));
$("hall-of-fame").onclick = () => {
    buildScoreFilters();
    show($("hof"));
    void refreshHallOfFame();
};
$("hof-back").onclick = () => show($("home"));
$("hof-refresh").onclick = () => void refreshHallOfFame();
$("local-score-track").addEventListener("change", renderLocalScores);
$("local-score-mode").addEventListener("change", renderLocalScores);
$("hof-track").addEventListener("change", () => void refreshHallOfFame());
$("hof-mode").addEventListener("change", () => void refreshHallOfFame());
$("finish-pilot-name").value = getPilotName();
$("finish-pilot-name").addEventListener("change", () => {
    const name = setPilotName(($("finish-pilot-name") as HTMLInputElement).value);
    ($("finish-pilot-name") as HTMLInputElement).value = name;
});
$("submit-hof").addEventListener("click", () => void submitCurrentScore());
$("champ-continue").onclick = () => {
    gameMode = "championship";
    const next = TRACKS.findIndex(
        (t) => save.unlockedTracks.includes(t.name) && !save.results.some((r) => r.track === t.name)
    );
    selected = next >= 0 ? next : 0;
    ($("game-mode") as HTMLSelectElement).value = gameMode;
    updateModeDescription();
    buildTrackList();
    buildCrafts();
    show($("garage"));
};
function updateModeDescription() {
    const descriptions: Record<GameMode, string> = {
        race: "Race against five rival pilots. No championship points are awarded.",
        "time-trial": "Race alone against your personal best ghost. Weapons and rivals are disabled.",
        championship: "Earn league points, unlock circuits and qualify new hovercraft.",
    };
    $("mode-description").textContent = descriptions[gameMode];
}
$("game-mode").addEventListener("change", () => {
    gameMode = ($("game-mode") as HTMLSelectElement).value as GameMode;
    updateModeDescription();
});
updateModeDescription();
$("tracks").addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-track]");
    if (!b || b.disabled) return;
    selected = Number(b.dataset.track);
    buildTrackList();
});
$("craft").addEventListener("change", () => {
    selectedCraft = CRAFT.find((c) => c.id === ($("craft") as HTMLSelectElement).value) ?? CRAFT[0];
    updateCraftStats();
});
function showChamp() {
    save = loadChampionship();
    $("points").textContent = String(save.points).padStart(3, "0");
    $("credits").textContent = String(save.credits).padStart(4, "0");
    $("round").textContent = String(save.round).padStart(2, "0");
    $("history").innerHTML =
        save.results
            .slice(-8)
            .reverse()
            .map((r) => `<p><b>${r.track}</b><span>P${r.position} · ${formatTime(r.time)}</span></p>`)
            .join("") || "<p>NO CLASSIFIED RACES YET</p>";
    show($("champ"));
}
function escapeHtml(value: string) {
    const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    return value.replace(/[&<>"']/g, (c) => entities[c]!);
}
function buildScoreFilters() {
    const options =
        `<option value="all">ALL CIRCUITS</option>` +
        TRACKS.map((t) => `<option value="${escapeHtml(t.name)}">${escapeHtml(t.name)}</option>`).join("");
    for (const id of ["local-score-track", "hof-track"]) {
        const select = $(id) as HTMLSelectElement;
        const old = select.value;
        select.innerHTML = options;
        select.value = old || "all";
    }
}
function selectedScoreMode(id: string): ScoreMode | undefined {
    const value = ($(id) as HTMLSelectElement).value;
    return value === "all" ? undefined : (value as ScoreMode);
}
function scoreRows(
    rows: Array<{
        username: string;
        score: number;
        track: string;
        gameMode?: string;
        game_mode?: string;
        finishPosition?: number;
        finish_position?: number;
        raceTimeMs?: number;
        race_time_ms?: number;
        playedAt?: number;
        played_at?: string;
    }>
) {
    return rows.length
        ? rows
              .map(
                  (r, i) =>
                      `<div class="leaderboard-row"><b class="rank">${String(i + 1).padStart(2, "0")}</b><span class="pilot">${escapeHtml(r.username)}</span><span class="track">${escapeHtml(r.track)} · ${escapeHtml(r.gameMode ?? r.game_mode ?? "RACE")}</span><b class="score">${formatScore(r.score)}</b></div>`
              )
              .join("")
        : `<p class="empty-board">NO SCORES RECORDED YET</p>`;
}
function renderLocalScores() {
    const track = ($("local-score-track") as HTMLSelectElement).value;
    const rows = getHighScores(track === "all" ? undefined : track, selectedScoreMode("local-score-mode"));
    $("local-score-list").innerHTML = scoreRows(rows);
}
async function refreshHallOfFame() {
    const status = $("hof-status");
    const list = $("hof-list");
    if (!isHallOfFameConfigured()) {
        status.textContent = "SUPABASE NOT CONFIGURED · LOCAL HIGH SCORES ARE STILL AVAILABLE";
        list.innerHTML =
            '<p class="empty-board">ADD VITE_SUPABASE_URL AND VITE_SUPABASE_ANON_KEY TO ENABLE THE GLOBAL BOARD.</p>';
        return;
    }
    status.textContent = "CONNECTING TO THE GLOBAL BOARD…";
    list.innerHTML = "";
    try {
        const track = ($("hof-track") as HTMLSelectElement).value;
        const rows = await loadHallOfFame(track === "all" ? undefined : track, selectedScoreMode("hof-mode"));
        list.innerHTML = scoreRows(rows);
        status.textContent = `${rows.length} GLOBAL RECORD${rows.length === 1 ? "" : "S"} · SUPABASE`;
    } catch (error) {
        status.textContent = error instanceof Error ? error.message : "HALL OF FAME UNAVAILABLE";
        list.innerHTML = '<p class="empty-board">CHECK YOUR CONNECTION AND SUPABASE CONFIGURATION.</p>';
    }
}
async function submitCurrentScore() {
    if (!lastLocalScore || !state) return;
    const button = $("submit-hof") as HTMLButtonElement;
    const status = $("hof-submit-status");
    const name = setPilotName(($("finish-pilot-name") as HTMLInputElement).value);
    ($("finish-pilot-name") as HTMLInputElement).value = name;
    lastLocalScore = updateHighScoreName(lastLocalScore.id, name) ?? lastLocalScore;
    button.disabled = true;
    status.textContent = "SUBMITTING SCORE…";
    try {
        await submitHallOfFame({
            username: name,
            score: lastLocalScore.score,
            track: lastLocalScore.track,
            game_mode: lastLocalScore.gameMode,
            craft: lastLocalScore.craft,
            finish_position: lastLocalScore.finishPosition,
            race_time_ms: lastLocalScore.raceTimeMs,
            best_lap_ms: lastLocalScore.bestLapMs,
        });
        status.textContent = "SCORE ADDED TO THE HALL OF FAME.";
        button.textContent = "SUBMITTED ✓";
        button.disabled = true;
    } catch (error) {
        status.textContent = error instanceof Error ? error.message : "SCORE SUBMISSION FAILED";
    } finally {
        if (status.textContent !== "SCORE ADDED TO THE HALL OF FAME.") button.disabled = !isHallOfFameConfigured();
    }
}

function startRace() {
    lastLocalScore = null;
    $("hof-submit-status").textContent = "";
    ($("finish-pilot-name") as HTMLInputElement).value = getPilotName();
    view?.dispose();
    view = null;
    state = makeRace(TRACKS[selected], Math.floor(Math.random() * 100000), selectedCraft);
    if (gameMode === "time-trial") state.rivals = [];
    view = new RaceView($("race-view") as HTMLCanvasElement, TRACKS[selected], selectedCraft);
    replay = [];
    lastReplaySample = 0;
    lastHull = state.player.hull;
    try {
        const stored =
            gameMode === "time-trial" ? localStorage.getItem(`drift-racer-ghost:v2:${TRACKS[selected].name}`) : null;
        if (stored) {
            const parsed = JSON.parse(stored) as GhostSample[];
            if (Array.isArray(parsed) && parsed.length > 1) view.setGhost(parsed);
        }
    } catch {
        /* local replay storage is optional */
    }
    $("hud-track").textContent = TRACKS[selected].name;
    $("position").nextElementSibling!.textContent = gameMode === "time-trial" ? " / 01 SOLO" : " / 06 POSITION";
    document.querySelector(".weapon-hud")?.classList.toggle("hidden", gameMode === "time-trial");
    document.querySelector(".hullbar")?.classList.toggle("hidden", gameMode === "time-trial");
    $("home").classList.add("hidden");
    $("garage").classList.add("hidden");
    $("manual").classList.add("hidden");
    $("champ").classList.add("hidden");
    $("scores").classList.add("hidden");
    $("hof").classList.add("hidden");
    $("hud").classList.remove("hidden");
    $("pause-screen").classList.add("hidden");
    $("finish").classList.add("hidden");
    running = true;
    app.classList.add("racing");
    last = performance.now();
    const token = ++frameToken;
    audio.setActive(true);
    void audio.start();
    requestAnimationFrame((now) => frame(now, token));
}
$("launch").onclick = startRace;
function pause() {
    if (!state || state.status === "finished") return;
    state.paused = true;
    audio.setActive(false);
    $("pause-screen").classList.remove("hidden");
}
function resume() {
    if (!state) return;
    state.paused = false;
    audio.setActive(true);
    $("pause-screen").classList.add("hidden");
    last = performance.now();
}
$("pause").onclick = pause;
$("resume").onclick = resume;
$("restart").onclick = startRace;
function toMenu() {
    running = false;
    audio.setActive(false);
    app.classList.remove("racing");
    keys.clear();
    frameToken++;
    view?.dispose();
    view = null;
    $("pause-screen").classList.add("hidden");
    $("finish").classList.add("hidden");
    $("hud").classList.add("hidden");
    show($("home"));
}
$("quit").onclick = toMenu;
$("finish-home").onclick = toMenu;
$("again").onclick = () => {
    if (gameMode === "championship") {
        const next = TRACKS.findIndex(
            (t) => save.unlockedTracks.includes(t.name) && !save.results.some((r) => r.track === t.name)
        );
        if (next < 0) {
            toMenu();
            showChamp();
            return;
        }
        selected = next;
    }
    startRace();
};
let soundMuted = false;
try {
    soundMuted = localStorage.getItem("drift-racer.sound-muted") === "1";
} catch {}
if (soundMuted) {
    $("sound").classList.add("muted");
    $("sound").textContent = "♫̸";
    audio.setMuted(true);
}
$("sound").onclick = () => {
    soundMuted = !soundMuted;
    $("sound").classList.toggle("muted", soundMuted);
    $("sound").textContent = soundMuted ? "♫̸" : "♫";
    audio.setMuted(soundMuted);
    try {
        localStorage.setItem("drift-racer.sound-muted", soundMuted ? "1" : "0");
    } catch {}
};
function cycleWeapon(direction: number) {
    if (!state) return;
    state.weaponCycle = (state.weaponCycle + direction + 4) % 4;
}
function finishRace() {
    if (!state) return;
    audio.setActive(false);
    const position = state.position;
    if (replay.length === 0 || replay[replay.length - 1].t < state.player.finishTime)
        replay.push({ t: state.player.finishTime, progress: state.player.progress, lateral: state.player.lateral });
    if (gameMode === "time-trial") {
        try {
            const key = `drift-racer-ghost:v2:${state.track.name}`,
                old = JSON.parse(localStorage.getItem(key) || "[]") as GhostSample[];
            if (!Array.isArray(old) || !old.length || state.player.finishTime < (old[old.length - 1]?.t ?? Infinity))
                localStorage.setItem(key, JSON.stringify(replay));
        } catch {
            /* local replay storage is optional */
        }
    }
    let award = "RACE COMPLETE";
    if (gameMode === "championship") {
        save = recordRound(save, state.track, position, state.player.finishTime, state.bestLap);
        award = `LEAGUE POINTS +${[100, 70, 50, 35, 25, 15][position - 1] ?? 15} · ${save.points} TOTAL`;
    }
    if (gameMode === "time-trial") {
        const key = `drift-racer-time-trial:${state.track.name}`;
        try {
            const previous = Number(localStorage.getItem(key) || "0");
            const current = state.player.finishTime;
            if (!previous || current < previous) {
                localStorage.setItem(key, String(current));
                award = "NEW PERSONAL BEST · GHOST UPDATED";
            } else award = `PERSONAL BEST · ${formatTime(previous)}`;
        } catch {
            award = "TIME TRIAL COMPLETE";
        }
    }
    const score = calculateRaceScore(gameMode, position, state.player.finishTime, state.bestLap);
    lastLocalScore = recordHighScore({
        username: getPilotName(),
        score,
        track: state.track.name,
        gameMode,
        craft: state.craft.id,
        finishPosition: position,
        raceTimeMs: Math.max(1, Math.round(state.player.finishTime * 1000)),
        bestLapMs: Math.max(0, Math.round(state.bestLap * 1000)),
    });
    $("finish-title").innerHTML =
        `${position === 1 ? "VICTORY" : "RACE"}<br><em>${position === 1 ? "COMPLETE." : "FINISHED."}</em>`;
    $("finish-time").textContent =
        `${gameMode === "time-trial" ? "TIME TRIAL" : "P" + position + " FINISH"} · ${formatTime(state.player.finishTime)} · BEST LAP ${formatTime(state.bestLap)}`;
    $("finish-award").textContent = `${award} · SCORE ${formatScore(score)}`;
    ($("finish-pilot-name") as HTMLInputElement).value = getPilotName();
    const submit = $("submit-hof") as HTMLButtonElement;
    submit.disabled = !isHallOfFameConfigured();
    submit.textContent = isHallOfFameConfigured() ? "SUBMIT TO HALL OF FAME ↗" : "HALL OF FAME NOT CONFIGURED";
    $("again").textContent = gameMode === "championship" ? "NEXT CHAMPIONSHIP ROUND ↗" : "RACE AGAIN ↗";
    $("finish").classList.remove("hidden");
}
function frame(now: number, token: number) {
    if (token !== frameToken || !running || !state || !view) return;
    const dt = Math.min(0.04, (now - last) / 1000);
    last = now;
    const pad = navigator.getGamepads?.()[0],
        axis = pad?.axes[0] ?? 0,
        trigger = pad?.buttons[7]?.value ?? 0;
    const down = (...codes: string[]) => codes.some((k) => keys.has(k));
    state.steer = Math.max(
        -1,
        Math.min(1, (down("ArrowRight", "KeyD") ? 1 : 0) - (down("ArrowLeft", "KeyA") ? 1 : 0) + axis + touchSteer)
    );
    state.throttle = Math.max(down("ArrowUp", "KeyW") ? 1 : 0, touchThrottle, trigger);
    state.brake = Math.max(down("ArrowDown", "KeyS") ? 1 : 0, touchBrake, pad?.buttons[6]?.value ?? 0);
    state.airbrake = Math.max(
        down("ShiftLeft", "ShiftRight", "Shift") ? 1 : 0,
        touchDrift,
        pad?.buttons[4]?.value ?? 0,
        pad?.buttons[5]?.value ?? 0
    );
    state.boostInput = down("Space") || touchBoost > 0 || !!pad?.buttons[0]?.pressed;
    state.fireInput = down("KeyF") || touchFire > 0 || !!pad?.buttons[2]?.pressed;
    const pauseDown = !!pad?.buttons[9]?.pressed;
    if (pauseDown && !gamepadPauseWasDown && !state.paused) pause();
    gamepadPauseWasDown = pauseDown;
    updateRace(state, dt);
    if (gameMode === "time-trial") {
        state.player.weapon = null;
        state.projectiles = [];
    }
    if (state.player.boost > 0.8 && lastBoost <= 0.8) audio.oneShot(520, 0.22, "sawtooth");
    if (state.projectiles.length > lastProjectileCount) audio.oneShot(260, 0.16, "square");
    if (state.player.hull < lastHull - 0.2) audio.oneShot(105, 0.2, "sawtooth");
    lastHull = state.player.hull;
    lastBoost = state.player.boost;
    lastProjectileCount = state.projectiles.length;
    view.render(state, dt);
    if (state.status === "racing" && state.time - lastReplaySample >= 0.1) {
        replay.push({ t: state.time, progress: state.player.progress, lateral: state.player.lateral });
        lastReplaySample = state.time;
    }
    fpsFrames++;
    if (now - fpsStart >= 500) {
        const fps = Math.round((fpsFrames * 1000) / (now - fpsStart));
        $("perf").textContent =
            `FPS ${fps} · FRAME ${(1000 / fps).toFixed(1)} MS · ${view.getCameraMode().toUpperCase()} CAM`;
        fpsFrames = 0;
        fpsStart = now;
    }
    audio.update(state.player.speed, state.player.boost);
    hudAccumulator += dt;
    if (hudAccumulator >= 0.05) {
        hudAccumulator = 0;
        const p = state.player;
        $("speed").textContent = String(Math.round(p.speed * 3.6)).padStart(3, "0");
        $("speedbar").style.width = `${(p.speed / 125) * 100}%`;
        $("boostbar").style.width = `${p.boost * 100}%`;
        $("lap").textContent = String(Math.min(state.track.laps, p.lap + 1)).padStart(2, "0");
        $("timer").textContent = formatTime(state.time);
        $("position").textContent = String(state.position).padStart(2, "0");
        $("countdown").textContent = state.countdown > 0 ? String(Math.ceil(state.countdown)) : "";
        $("hullbar").style.width = `${Math.max(p.hull, p.shield)}%`;
        $("weapon").textContent = p.weapon?.toUpperCase() ?? "—";
        $("pickup").textContent = state.pickupFlash > 0 ? "WEAPON ACQUIRED" : "";
    }
    if (state.status === "finished") {
        finishRace();
        return;
    }
    requestAnimationFrame((next) => frame(next, token));
}
window.addEventListener("keydown", (e) => {
    if (e.repeat) return;
    keys.add(e.code);
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) e.preventDefault();
    if (e.code === "Escape" || e.code === "KeyP") {
        if (state && !state.paused) pause();
        else if (state?.paused) resume();
    }
    if (e.code === "KeyQ") cycleWeapon(-1);
    if (e.code === "KeyE") cycleWeapon(1);
    if (e.code === "KeyC" && view) {
        view.cycleCamera();
        $("perf").textContent =
            `${($("perf").textContent ?? "").split(" · ").slice(0, 2).join(" · ")} · ${view.getCameraMode().toUpperCase()} CAM`;
    }
    if (e.code === "F3") {
        perfVisible = !perfVisible;
        $("perf").classList.toggle("hidden", !perfVisible);
    }
});
window.addEventListener("keyup", (e) => keys.delete(e.code));
const steeringPad = $<HTMLDivElement>("touch-steering");
let steeringPointer: number | null = null;
const steerFromPointer = (event: PointerEvent) => {
    const rect = steeringPad.getBoundingClientRect(),
        radius = rect.width * 0.42;
    touchSteer = Math.max(-1, Math.min(1, (event.clientX - (rect.left + rect.width / 2)) / radius));
    steeringPad.setAttribute("aria-valuenow", touchSteer.toFixed(2));
    const knob = steeringPad.querySelector("i") as HTMLElement;
    knob.style.transform = `translate(${touchSteer * radius * 0.72}px,0)`;
};
steeringPad.addEventListener("pointerdown", (e) => {
    steeringPointer = e.pointerId;
    steeringPad.setPointerCapture(e.pointerId);
    steerFromPointer(e);
});
steeringPad.addEventListener("pointermove", (e) => {
    if (e.pointerId === steeringPointer) steerFromPointer(e);
});
const releaseSteering = () => {
    steeringPointer = null;
    touchSteer = 0;
    steeringPad.setAttribute("aria-valuenow", "0");
    (steeringPad.querySelector("i") as HTMLElement).style.transform = "translate(0,0)";
};
steeringPad.addEventListener("pointerup", releaseSteering);
steeringPad.addEventListener("pointercancel", releaseSteering);
steeringPad.addEventListener("lostpointercapture", releaseSteering);
document.querySelectorAll<HTMLButtonElement>(".touch-controls button").forEach((b) => {
    const k = b.dataset.key!;
    const set = (on: boolean) => {
        if (k === "ArrowUp") touchThrottle = on ? 1 : 0;
        else if (k === "ArrowDown") touchBrake = on ? 1 : 0;
        else if (k === "ArrowLeft") touchSteer = on ? -1 : 0;
        else if (k === "ArrowRight") touchSteer = on ? 1 : 0;
        else if (k === "Shift") touchDrift = on ? 1 : 0;
        else if (k === "Space") touchBoost = on ? 1 : 0;
        else touchFire = on ? 1 : 0;
    };
    b.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        b.setPointerCapture(e.pointerId);
        set(true);
    });
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(ev, () => set(false));
});
document.addEventListener("visibilitychange", () => {
    if (document.hidden && running && state && !state.paused && state.status !== "finished") pause();
});
window.addEventListener("blur", () => {
    keys.clear();
});
window.addEventListener("beforeunload", () => {
    view?.dispose();
    audio.dispose();
});
