/**
 * Ghost — recording and replaying a personal-best lap line for Time Trial.
 *
 * Purpose
 *   A ghost is a flat list of [time, progress, lateral] triples sampled during a race. Replaying
 *   one shows the craft of your best run beside you. Pure data, so the store can validate it and
 *   scripts/check.ts can replay it.
 *
 * Highlights
 *   - Samples are 0.05 s apart; `cleanGhost` rejects anything non-finite, unsorted or oversized.
 *
 * See also: store/local_scores.ts (persistence), render/view.ts (the translucent craft), app/app.ts.
 */

/** Seconds between samples. */
export const GHOST_STEP = 0.05;
/** The most samples a ghost may hold (about 5 minutes). */
export const GHOST_MAX = 6000;

/** A recording in progress: flat [t, progress, lateral] triples. */
export interface GhostTape {
    data: number[];
    next: number;
}

/** A fresh, empty tape. */
export const newTape = (): GhostTape => ({ data: [], next: 0 });

/** Adds a sample when the tape is due one at race time `t`. */
export function record(tape: GhostTape, t: number, progress: number, lateral: number) {
    if (t < tape.next - 1e-9 || tape.data.length >= GHOST_MAX * 3) return;
    tape.next = t + GHOST_STEP;
    tape.data.push(Math.round(t * 1000) / 1000, Math.round(progress * 1000) / 1000, Math.round(lateral * 100) / 100);
}

/** Validates stored data: finite numbers, whole triples, increasing time, bounded length; else []. */
export function cleanGhost(raw: unknown): number[] {
    if (!Array.isArray(raw) || raw.length % 3 !== 0 || raw.length > GHOST_MAX * 3) return [];
    for (let i = 0; i < raw.length; i++) if (typeof raw[i] !== "number" || !Number.isFinite(raw[i])) return [];
    for (let i = 3; i < raw.length; i += 3) if (raw[i] < raw[i - 3]) return [];
    return raw as number[];
}

/** The ghost's progress and lateral at race time `t`, or null before it starts or after it ends. */
export function ghostAt(data: number[], t: number): { progress: number; lateral: number } | null {
    const n = data.length / 3;
    if (n < 2 || t < data[0] || t > data[(n - 1) * 3]) return null;
    let lo = 0,
        hi = n - 1;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (data[mid * 3] < t) lo = mid + 1;
        else hi = mid;
    }
    const b = lo * 3,
        a = Math.max(0, lo - 1) * 3,
        span = data[b] - data[a],
        k = span > 0 ? (t - data[a]) / span : 0;
    return {
        progress: data[a + 1] + (data[b + 1] - data[a + 1]) * k,
        lateral: data[a + 2] + (data[b + 2] - data[a + 2]) * k,
    };
}
