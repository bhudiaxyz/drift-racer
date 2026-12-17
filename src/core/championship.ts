import { TRACKS, CRAFT, type TrackDefinition } from "./race";
export interface ChampionshipResult {
    track: string;
    position: number;
    time: number;
    bestLap: number;
    date: number;
}
export interface ChampionshipSave {
    version: number;
    points: number;
    credits: number;
    unlockedTracks: string[];
    unlockedCraft: string[];
    results: ChampionshipResult[];
    round: number;
}
const KEY = "drift-racer.championship.v1";
const fresh = (): ChampionshipSave => ({
    version: 1,
    points: 0,
    credits: 1200,
    unlockedTracks: [TRACKS[0].name],
    unlockedCraft: [CRAFT[0].id],
    results: [],
    round: 0,
});
export function loadChampionship(): ChampionshipSave {
    try {
        const raw = localStorage.getItem(KEY);
        if (!raw) return fresh();
        const data = JSON.parse(raw) as ChampionshipSave;
        if (data.version !== 1) return fresh();
        return { ...fresh(), ...data };
    } catch {
        return fresh();
    }
}
export function saveChampionship(save: ChampionshipSave) {
    try {
        localStorage.setItem(KEY, JSON.stringify(save));
    } catch {
        /* Private browsing / storage quota: the current session still works. */
    }
}
export function recordRound(
    save: ChampionshipSave,
    track: TrackDefinition,
    position: number,
    time: number,
    bestLap: number
): ChampionshipSave {
    const award = [100, 70, 50, 35, 25, 15][Math.max(0, Math.min(5, position - 1))];
    const next = {
        ...save,
        points: save.points + award,
        credits: save.credits + award * 4,
        round: save.round + 1,
        results: [...save.results, { track: track.name, position, time, bestLap, date: Date.now() }],
    };
    const index = TRACKS.findIndex((t) => t.name === track.name);
    if (index >= 0 && index < TRACKS.length - 1 && !next.unlockedTracks.includes(TRACKS[index + 1].name))
        next.unlockedTracks.push(TRACKS[index + 1].name);
    if (next.points >= 180 && !next.unlockedCraft.includes(CRAFT[1].id)) next.unlockedCraft.push(CRAFT[1].id);
    if (next.points >= 360 && !next.unlockedCraft.includes(CRAFT[2].id)) next.unlockedCraft.push(CRAFT[2].id);
    if (next.points >= 540 && !next.unlockedCraft.includes(CRAFT[3].id)) next.unlockedCraft.push(CRAFT[3].id);
    saveChampionship(next);
    return next;
}
