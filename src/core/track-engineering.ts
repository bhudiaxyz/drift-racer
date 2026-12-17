import type { TrackDefinition } from "./race";
export interface TrackProfile {
    bank: number;
    grade: number;
    jump: number;
    loopAngle: number;
    corkscrewAngle: number;
    feature: "straight" | "banked" | "crest" | "drop" | "apex" | "loop" | "corkscrew";
}
const section = (u: number, range?: [number, number]) => {
    if (!range) return -1;
    const [a, b] = range;
    return u >= a && u <= b ? (u - a) / (b - a) : -1;
};
const smooth = (t: number) => t * t * (3 - 2 * t);
/** Procedural race-line profile. Loop and corkscrew sections are authored per circuit. */
export function trackProfile(track: TrackDefinition, u: number): TrackProfile {
    const a = u * Math.PI * 2,
        loop = section(u, track.loop),
        corkscrew = section(u, track.corkscrew),
        jump = section(u, track.jump);
    const bank =
        Math.sin(a * 2.15 + track.seed) * 0.16 +
        Math.sin(a * 4.1) * 0.05 +
        (corkscrew >= 0 ? smooth(corkscrew) * Math.PI * 2 : 0);
    const grade = Math.cos(a * 2 + track.seed * 0.01) * 0.1;
    const jumpAmount = jump < 0 ? 0 : Math.sin(Math.PI * smooth(jump));
    const loopAngle = loop < 0 ? 0 : smooth(loop) * Math.PI * 2;
    const feature =
        loop >= 0
            ? "loop"
            : corkscrew >= 0
              ? "corkscrew"
              : jumpAmount > 0.12
                ? "crest"
                : Math.abs(bank) > 0.17
                  ? "banked"
                  : Math.abs(grade) > 0.1
                    ? grade > 0
                        ? "apex"
                        : "drop"
                    : "straight";
    return {
        bank,
        grade,
        jump: jumpAmount,
        loopAngle,
        corkscrewAngle: corkscrew < 0 ? 0 : corkscrew * Math.PI * 2,
        feature,
    };
}
export function buildTrackBlueprint(track: TrackDefinition) {
    return Array.from({ length: 240 }, (_, i) => ({ u: i / 240, ...trackProfile(track, i / 240) }));
}
