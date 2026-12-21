/**
 * Physics — small pure helpers for handling and boost tuning.
 *
 * See also: sim/race.ts.
 */
import { clamp } from "../lib/math";
/** Boost charge rate (per second) a controlled, throttle-on, steered slide earns; 0 when it is not a real drift. */
export function controlledDriftCharge(
    throttle: number,
    speed: number,
    lateralSlip: number,
    steer: number,
    airbrake: number
): number {
    if (airbrake <= 0.5 || throttle <= 0.72 || speed <= 28 || lateralSlip <= 0.22 || Math.abs(steer) <= 0.12) return 0;
    return 0.18 + clamp(lateralSlip * 0.035, 0, 0.22);
}
