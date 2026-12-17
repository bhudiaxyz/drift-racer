/** Race pace profiles. Values are deterministic so replays remain reproducible. */
export type Difficulty = "rookie" | "standard" | "elite";
export const DIFFICULTY_PACE: Record<Difficulty, number> = { rookie: 0.92, standard: 1, elite: 1.07 };
export function rivalPace(skill: number, gap: number, difficulty: Difficulty = "standard"): number {
    const rubberBand = gap > 0 ? Math.min(0.16, gap * 0.006) : gap < -8 ? -0.025 : 0;
    return skill * DIFFICULTY_PACE[difficulty] * (1 + rubberBand);
}
