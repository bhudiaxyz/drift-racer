/**
 * Options — the Options sheet: Sound, Music, Graphics quality, the default camera, Calm mode and,
 * on touch screens, which side the joystick is on.
 *
 * Purpose
 *   Settings that aren't part of starting a race, out of the main menu so it stays short enough
 *   for a portrait phone. Opened from the main menu and the pause dialog.
 *
 * Highlights
 *   - Graphics is read once at boot (render/tier.ts detectTier), so a change offers Reload now.
 *   - Options live in dr-save (store/local_scores.ts); Sound and Music keep their own keys
 *     (components/audio.ts).
 *
 * See also: app/app.ts (menu, pause), store/local_scores.ts, render/tier.ts.
 */
import { isMuted, isMusicOn, toggleMusic, toggleMute } from "../components/audio";
import { isTouch, QUALITIES, type Quality, type Tier } from "../components/device";
import { CAMERAS } from "../lib/camera";
import { save, setOption } from "../store/local_scores";
import { closeSheet, showSheet } from "../components/menu";

const QUALITY_NAME: Record<Quality, string> = {
    auto: "Auto",
    high: "High",
    mid: "Medium",
    low: "Low",
    "very-low": "Very low",
};
const TIER_NAME: Record<Tier, string> = {
    high: "high",
    "mobile-high": "high",
    mid: "medium",
    low: "low",
    "very-low": "very low",
};
const CAMERA_NAME = { chase: "Chase", cockpit: "Cockpit", cinematic: "Cinematic" };
/** The quality this page booted with: a different choice needs a reload. */
const BOOT_QUALITY = save.quality;

/** Applies the saved handedness preference to the touch-control layout. */
export function applyLefty() {
    document.body.classList.toggle("lefty", isTouch && save.lefty);
}

/** Applies Calm mode to the page (the view reads it separately). */
export function applyCalm() {
    document.body.classList.toggle("calm", save.calm);
}

/** Opens Options and applies changes through the supplied return callback. */
export function options(then: () => void, tier: Tier, onChange: () => void = () => {}) {
    const done = () => (closeSheet(), then());
    const draw = () => {
        // A redraw keeps focus on the button just pressed (keyboard and gamepad users).
        const buttons = () => [...document.querySelectorAll<HTMLElement>("#sheet .sheet-actions button")];
        const at = buttons().indexOf(document.activeElement as HTMLElement);
        const changed = save.quality !== BOOT_QUALITY;
        const graphics = save.quality === "auto" && !changed ? `Auto (${TIER_NAME[tier]})` : QUALITY_NAME[save.quality];
        showSheet({
            title: "Options",
            body: `<p class="cr-note">Graphics picks a level for this device on Auto, and steps down by itself if play stutters; choose a lower one to start there. Calm softens shake, speed streaks and flashes.</p>`,
            actions: [
                { label: `Sound: ${isMuted() ? "off" : "on"}`, kbd: "M", action: () => (toggleMute(), draw()) },
                { label: `Music: ${isMusicOn() ? "on" : "off"}`, action: () => (toggleMusic(), draw()) },
                {
                    label: `Graphics: ${graphics}${changed ? " (reload to apply)" : ""}`,
                    action: () => (
                        setOption("quality", QUALITIES[(QUALITIES.indexOf(save.quality) + 1) % QUALITIES.length]),
                        draw()
                    ),
                },
                {
                    label: `Camera: ${CAMERA_NAME[save.camera]}`,
                    kbd: "C",
                    action: () => (
                        setOption("camera", CAMERAS[(CAMERAS.indexOf(save.camera) + 1) % CAMERAS.length]),
                        onChange(),
                        draw()
                    ),
                },
                {
                    label: `Calm: ${save.calm ? "on" : "off"}`,
                    action: () => (setOption("calm", !save.calm), applyCalm(), onChange(), draw()),
                },
                ...(isTouch
                    ? [
                          {
                              label: `Stick: ${save.lefty ? "right · buttons left" : "left · buttons right"}`,
                              action: () => (setOption("lefty", !save.lefty), applyLefty(), draw()),
                          },
                      ]
                    : []),
                ...(changed ? [{ label: "Reload now", action: () => location.reload() }] : []),
                { label: "Back", primary: true, kbd: "Esc", action: done },
            ],
            onBack: done,
        });
        if (at >= 0) buttons()[Math.min(at, buttons().length - 1)]?.focus({ preventScroll: true });
    };
    draw();
}
