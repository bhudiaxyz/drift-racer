import type { ScoreMode } from "./high-scores";

export interface HallOfFameEntry {
    id: number;
    username: string;
    score: number;
    track: string;
    game_mode: ScoreMode;
    craft: string;
    finish_position: number;
    race_time_ms: number;
    best_lap_ms: number;
    played_at: string;
}

export interface HallOfFameSubmission {
    username: string;
    score: number;
    track: string;
    game_mode: ScoreMode;
    craft: string;
    finish_position: number;
    race_time_ms: number;
    best_lap_ms: number;
}

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || "";
const REST_URL = `${SUPABASE_URL}/rest/v1/high_scores`;

export function isHallOfFameConfigured(): boolean {
    return Boolean(SUPABASE_URL && SUPABASE_KEY);
}

function headers(extra: Record<string, string> = {}): HeadersInit {
    return {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        "Content-Type": "application/json",
        "Accept-Profile": "drift_racer",
        "Content-Profile": "drift_racer",
        ...extra,
    };
}

export async function loadHallOfFame(track?: string, gameMode?: ScoreMode): Promise<HallOfFameEntry[]> {
    if (!isHallOfFameConfigured())
        throw new Error("Hall of Fame is not configured. Add the Supabase URL and anon key to the environment.");
    const query = new URLSearchParams({
        select: "id,username,score,track,game_mode,craft,finish_position,race_time_ms,best_lap_ms,played_at",
        order: "score.desc,played_at.asc",
        limit: "20",
    });
    if (track) query.set("track", `eq.${track}`);
    if (gameMode) query.set("game_mode", `eq.${gameMode}`);
    const response = await fetch(`${REST_URL}?${query}`, { headers: headers() });
    if (!response.ok) throw new Error(`Hall of Fame request failed (${response.status}).`);
    const rows = (await response.json()) as Partial<HallOfFameEntry>[];
    // Ignore legacy rows created by the earlier generic board schema before race metadata existed.
    return rows.filter(
        (row): row is HallOfFameEntry =>
            typeof row.id === "number" &&
            typeof row.username === "string" &&
            typeof row.score === "number" &&
            typeof row.track === "string" &&
            (row.game_mode === "race" || row.game_mode === "time-trial" || row.game_mode === "championship") &&
            typeof row.craft === "string" &&
            typeof row.finish_position === "number" &&
            typeof row.race_time_ms === "number" &&
            typeof row.best_lap_ms === "number" &&
            typeof row.played_at === "string"
    );
}

export async function submitHallOfFame(entry: HallOfFameSubmission): Promise<void> {
    if (!isHallOfFameConfigured())
        throw new Error("Hall of Fame is not configured. Add the Supabase URL and anon key to the environment.");
    const response = await fetch(REST_URL, {
        method: "POST",
        headers: headers({ Prefer: "return=minimal" }),
        body: JSON.stringify(entry),
    });
    if (!response.ok) {
        const detail = await response.text().catch(() => "");
        throw new Error(detail || `Hall of Fame submission failed (${response.status}).`);
    }
}
