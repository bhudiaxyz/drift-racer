/** Small pure helpers for handling and boost tuning. */
import { clamp } from "../lib/math";
export function controlledDriftCharge(throttle: number, speed: number, lateralSlip: number, steer: number, airbrake: number): number {
  if (airbrake <= .5 || throttle <= .72 || speed <= 28 || lateralSlip <= .22 || Math.abs(steer) <= .12) return 0;
  return .18 + clamp(lateralSlip * .035, 0, .22);
}
