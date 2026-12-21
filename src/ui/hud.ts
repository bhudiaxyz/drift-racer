/**
 * HUD — the race overlay: position, laps and times, speed, shield / hull / boost bars, the weapon
 * slot, the countdown with its rev-start gauge, status messages, and the circuit minimap.
 *
 * Purpose
 *   Draws the live race state onto the fixed elements of index.html (#hud). It only reads the race;
 *   the one canvas (#h-map) is the minimap, redrawn every few frames.
 *
 * Highlights
 *   - Text and widths are written only when they change (`put`, `width`), so a frame that changes
 *     nothing touches no DOM.
 *   - The speed readout is stylised: world speed times a constant, so the numbers feel like an
 *     anti-gravity racer rather than the simulation's units.
 *
 * See also: app/app.ts (calls drawHud each frame), app/events.ts (messages), ui/icons.ts.
 */
import { formatTime, REV_PERFECT, REV_TOO_EARLY, type RaceState } from "../sim/race";
import { byId } from "../components/dom";
import { icon } from "./icons";

const last = new Map<string, string>();
/** Sets an element's text only when it changed. */
function put(id: string, text: string) {
    if (last.get(id) === text) return;
    last.set(id, text);
    byId(id).textContent = text;
}
/** Sets a bar's width (a share 0..1) only when it changed by a visible step. */
function width(id: string, share: number) {
    const w = `${(Math.max(0, Math.min(1, share)) * 100).toFixed(0)}%`;
    if (last.get(`w:${id}`) === w) return;
    last.set(`w:${id}`, w);
    byId(id).style.width = w;
}
/** Toggles a class on an element only when it changed. */
function flag(id: string, cls: string, on: boolean) {
    const k = `f:${id}:${cls}`;
    if (last.get(k) === String(on)) return;
    last.set(k, String(on));
    byId(id).classList.toggle(cls, on);
}

const ORDINAL = ["", "st", "nd", "rd", "th", "th", "th"];
/** The speed readout: world units to a stylised km/h. */
export const KPH = 5.2;

const WEAPON_NAME = { pulse: "Pulse", rocket: "Rocket", mine: "Mine", shield: "Shield" } as const;

/** Updates the visible HUD from the current race. */
export function drawHud(r: RaceState, circuit: string) {
    const p = r.player;
    put("h-name", circuit);
    put("h-pos", String(r.position));
    put("h-pos-sfx", ORDINAL[r.position] ?? "th");
    put("h-of", `/ ${r.rivals.length + 1}`);
    flag("h-posbox", "solo", r.rivals.length === 0);
    put("h-lap", `${Math.min(r.track.laps, p.lap + 1)} / ${r.track.laps}`);
    put(
        "h-time",
        r.status === "grid" ? "00:00.000" : formatTime(r.status === "finished" ? p.finishTime || r.time : r.time)
    );
    put("h-best", r.bestLap ? formatTime(r.bestLap) : "--:--.---");
    put("h-speed", String(Math.round(p.speed * KPH)));
    width("h-speedbar", p.speed / 150);
    const cap = 100 * r.craft.shield;
    width("h-shield", p.shield / cap);
    width("h-hull", p.hull / 100);
    width("h-boost", p.boost);
    flag("h-hull-bar", "low", p.hull < 30);
    flag("h-shield-bar", "low", p.shield < cap * 0.2);
    flag("h-boost-bar", "ready", p.boost > 0.18);
    flag("hud", "surge", p.padBoost > 0);
    flag("hud", "repairing", p.repairing);
    const w = p.weapon;
    if (last.get("weapon") !== String(w)) {
        last.set("weapon", String(w));
        byId("h-weapon").dataset.weapon = w ?? "";
        byId("h-weapon-ico").innerHTML = w ? icon(w) : "";
        byId("h-weapon-name").textContent = w ? WEAPON_NAME[w] : "No weapon";
    }
    flag("h-weapon", "flash", r.pickupFlash > 0);
    drawCountdown(r);
}

/** The countdown numerals and the rev-start gauge during the grid phase. */
function drawCountdown(r: RaceState) {
    const grid = r.status === "grid" && r.countdown > 0;
    flag("h-count", "show", grid || r.startFlash > 1.9);
    flag("h-rev", "show", grid);
    if (grid) {
        const n = Math.ceil(r.countdown);
        put("h-count", String(n));
        // The gauge fills toward green; the window where pressing thrust gives a perfect launch is marked.
        const window = r.countdown <= REV_PERFECT[1] && r.countdown >= REV_PERFECT[0];
        flag("h-rev", "window", window);
        flag("h-rev", "stall", r.revStart > REV_TOO_EARLY);
        width("h-rev-fill", 1 - r.countdown / 3);
        put(
            "h-rev-text",
            r.revStart > REV_TOO_EARLY
                ? "TOO EARLY"
                : r.revStart >= 0
                  ? window
                      ? "HOLD"
                      : "READY"
                  : window
                    ? "NOW"
                    : "HOLD THRUST AT THE LAST SECOND"
        );
    } else if (r.startFlash > 1.9) put("h-count", "GO");
}

let messageTimer = 0;
/** Shows a transient status message for the requested duration; `tone` colours it. */
export function message(text: string, ms = 1800, tone: "info" | "good" | "bad" | "gold" = "info") {
    const el = byId("h-msg");
    el.textContent = text;
    el.dataset.tone = tone;
    el.classList.add("show");
    clearTimeout(messageTimer);
    messageTimer = window.setTimeout(() => el.classList.remove("show"), ms);
}

/** Clears the HUD's cached values so the next frame rewrites everything (a new race). */
export function resetHud() {
    last.clear();
    byId("h-msg").classList.remove("show");
}

// ---- Minimap -------------------------------------------------------------------------------------

let outline: [number, number][] = [];
let bounds = { x: 0, z: 0, scale: 1 };
const MAP = 148;

/** Prepares the minimap for a circuit: its outline as [x, z] pairs in the ground plane. */
export function setupMap(points: [number, number][]) {
    outline = points;
    const xs = points.map((p) => p[0]),
        zs = points.map((p) => p[1]);
    const minX = Math.min(...xs),
        maxX = Math.max(...xs),
        minZ = Math.min(...zs),
        maxZ = Math.max(...zs);
    const span = Math.max(maxX - minX, maxZ - minZ, 1);
    bounds = { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, scale: (MAP - 24) / span };
    const c = byId("h-map") as HTMLCanvasElement;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = c.height = Math.round(MAP * dpr);
    c.style.width = c.style.height = `${MAP}px`;
}

const toMap = (x: number, z: number): [number, number] => [
    MAP / 2 + (x - bounds.x) * bounds.scale,
    MAP / 2 + (z - bounds.z) * bounds.scale,
];

/** Draws the circuit, the rivals and the player. `at` gives a racer's ground position. */
export function drawMap(
    r: RaceState,
    at: (progress: number, lateral: number, out: { x: number; z: number }) => { x: number; z: number }
) {
    const c = byId("h-map") as HTMLCanvasElement,
        g = c.getContext("2d");
    if (!g || !outline.length) return;
    const k = c.width / MAP;
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, MAP, MAP);
    g.lineJoin = "round";
    g.lineCap = "round";
    g.beginPath();
    outline.forEach(([x, z], i) => {
        const [px, py] = toMap(x, z);
        if (i) g.lineTo(px, py);
        else g.moveTo(px, py);
    });
    g.closePath();
    g.strokeStyle = "rgba(10,20,40,.85)";
    g.lineWidth = 7;
    g.stroke();
    g.strokeStyle = "#38e8ff";
    g.lineWidth = 2.4;
    g.stroke();
    // The start line.
    const [sx, sy] = toMap(outline[0][0], outline[0][1]);
    g.fillStyle = "#fff";
    g.fillRect(sx - 3, sy - 3, 6, 6);
    const tmp = { x: 0, z: 0 };
    for (const rv of r.rivals) {
        at(rv.progress, rv.lateral, tmp);
        const [x, y] = toMap(tmp.x, tmp.z);
        g.fillStyle = `#${rv.colour.toString(16).padStart(6, "0")}`;
        g.fillRect(x - 2.5, y - 2.5, 5, 5);
    }
    at(r.player.progress, r.player.lateral, tmp);
    const [px, py] = toMap(tmp.x, tmp.z);
    g.fillStyle = "#ffd25a";
    g.strokeStyle = "#000";
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(px, py, 4.6, 0, Math.PI * 2);
    g.fill();
    g.stroke();
}
