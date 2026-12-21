/**
 * Camera — the camera views a race offers, shared by the session, the view, Options and the save.
 *
 * See also: render/view.ts (flies them), state/session.ts (steps through them), ui/options.ts.
 */

/** Chase (behind the craft), cockpit (nose camera) or cinematic (orbiting). */
export type CameraMode = "chase" | "cockpit" | "cinematic";

/** The views in the order the camera button steps through them. */
export const CAMERAS: readonly CameraMode[] = ["chase", "cockpit", "cinematic"];
