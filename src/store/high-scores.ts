/** Device-local arcade high scores. This store deliberately works without an account or network. */
export type ScoreMode = "race" | "time-trial" | "championship";

export interface HighScoreEntry {
    id: string;
    username: string;
    score: number;
    track: string;
    gameMode: ScoreMode;
    craft: string;
    finishPosition: number;
    raceTimeMs: number;
    bestLapMs: number;
    playedAt: number;
}

const SCORES_KEY = "drift-racer.high-scores.v1";
const PLAYER_KEY = "drift-racer.pilot-name.v1";
const MAX_ENTRIES = 500;
const MAX_PER_BOARD = 50;

export function cleanPilotName(value: string): string {
    return value
        .replace(/[<>\u0000-\u001f]/g, "")
        .trim()
        .replace(/\s+/g, " ")
        .slice(0, 16);
}

export function getPilotName(): string {
    try {
        return cleanPilotName(localStorage.getItem(PLAYER_KEY) || "") || "PILOT";
    } catch {
        return "PILOT";
    }
}

export function setPilotName(value: string): string {
    const name = cleanPilotName(value) || "PILOT";
    try {
        localStorage.setItem(PLAYER_KEY, name);
    } catch {
        /* Storage is optional. */
    }
    return name;
}

export function loadHighScores(): HighScoreEntry[] {
    try {
        const parsed: unknown = JSON.parse(localStorage.getItem(SCORES_KEY) || "[]");
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(isHighScoreEntry).sort(compareScores).slice(0, MAX_ENTRIES);
    } catch {
        return [];
    }
}

function isHighScoreEntry(value: unknown): value is HighScoreEntry {
    if (!value || typeof value !== "object") return false;
    const row = value as Partial<HighScoreEntry>;
    return (
        typeof row.id === "string" &&
        typeof row.username === "string" &&
        typeof row.score === "number" &&
        Number.isFinite(row.score) &&
        typeof row.track === "string" &&
        (row.gameMode === "race" || row.gameMode === "time-trial" || row.gameMode === "championship") &&
        typeof row.craft === "string" &&
        typeof row.finishPosition === "number" &&
        typeof row.raceTimeMs === "number" &&
        typeof row.bestLapMs === "number" &&
        typeof row.playedAt === "number"
    );
}

export function compareScores(a: HighScoreEntry, b: HighScoreEntry): number {
    return b.score - a.score || a.raceTimeMs - b.raceTimeMs || a.playedAt - b.playedAt;
}

export function recordHighScore(entry: Omit<HighScoreEntry, "id" | "playedAt">): HighScoreEntry {
    const saved: HighScoreEntry = {
        ...entry,
        username: cleanPilotName(entry.username) || "PILOT",
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        playedAt: Date.now(),
    };
    const previous = loadHighScores();
    const sameBoard = [...previous.filter((row) => row.track === saved.track && row.gameMode === saved.gameMode), saved]
        .sort(compareScores)
        .slice(0, MAX_PER_BOARD);
    const otherBoards = previous.filter((row) => row.track !== saved.track || row.gameMode !== saved.gameMode);
    const all = [...otherBoards, ...sameBoard].sort(compareScores).slice(0, MAX_ENTRIES);
    try {
        localStorage.setItem(SCORES_KEY, JSON.stringify(all));
    } catch {
        /* Current result remains usable if storage is unavailable. */
    }
    return saved;
}

export function updateHighScoreName(id: string, username: string): HighScoreEntry | null {
    const rows = loadHighScores();
    const index = rows.findIndex((row) => row.id === id);
    if (index < 0) return null;
    rows[index] = { ...rows[index], username: cleanPilotName(username) || "PILOT" };
    rows.sort(compareScores);
    try {
        localStorage.setItem(SCORES_KEY, JSON.stringify(rows));
    } catch {
        /* Current session still has the renamed record. */
    }
    return rows.find((row) => row.id === id) ?? null;
}

export function getHighScores(track?: string, gameMode?: ScoreMode): HighScoreEntry[] {
    return loadHighScores()
        .filter((row) => (!track || row.track === track) && (!gameMode || row.gameMode === gameMode))
        .slice(0, 20);
}

/** Comparable arcade score; boards are partitioned by circuit and race format. */
export function calculateRaceScore(mode: ScoreMode, position: number, raceTime: number, bestLap: number): number {
    const safeTime = Math.max(1, raceTime);
    if (mode === "time-trial") return Math.round(1_000_000 / safeTime);
    const placement = [10_000, 7_500, 5_500, 4_000, 3_000, 2_000][Math.max(0, Math.min(5, position - 1))] ?? 1_000;
    return placement + Math.round(100_000 / safeTime) + (bestLap > 0 ? Math.round(10_000 / bestLap) : 0);
}

export function formatScore(value: number): string {
    return Math.max(0, Math.floor(value)).toLocaleString("en-GB");
}
