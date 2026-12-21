/**
 * Emblem — the splash screen's isometric voxel hovercraft, drawn as SVG.
 *
 * Purpose
 *   The title art: a delta-wing craft built cube by cube, each face split into micro tiles with
 *   their own shade, hovering over a glowing road under speed streaks (styles.css animates the
 *   cubes dropping in, then the craft floating and its engines pulsing).
 *
 * See also: app/app.ts (boot), styles/styles.css (.ls-emblem animations).
 */
import { cssHex, shadeHex } from "../render/palettes";
import { voxelHash } from "../sim/hash";

/** The cubes' side faces as shares of the top's colour: the lit left, the shaded right. */
const SIDE_LIT = 0.74,
    SIDE_SHADE = 0.52;
/** Micro tiles per cube edge: each face is TILES × TILES tiles, each its own shade, as in the game. */
const TILES = 3;

// Heights of the craft from above (rows nose to tail, columns left to right; 0 = none).
const H = [
    [0, 0, 0, 1, 0, 0, 0],
    [0, 0, 1, 2, 1, 0, 0],
    [0, 0, 1, 2, 1, 0, 0],
    [0, 1, 1, 3, 1, 1, 0],
    [1, 1, 2, 2, 2, 1, 1],
    [1, 2, 2, 1, 2, 2, 1],
    [0, 0, 2, 0, 2, 0, 0],
];
// Face colours by role.
const HULL = 0x2fb8d8,
    CANOPY = 0xdffcff,
    WING = 0xff3e9c,
    DARK = 0x16314c,
    ENGINE = 0xffa030;

/** The colour of the cube at (gx, gy, gz) with top height `h`, and whether it glows. */
function paint(gx: number, gy: number, gz: number, h: number): [number, boolean] {
    if (gy === 6) return [ENGINE, gz === h];
    if (gx === 0 || gx === 6) return [gz === h ? WING : DARK, false];
    if (gy === 3 && gx === 3 && gz === h) return [CANOPY, false];
    return [gz === h ? HULL : DARK, false];
}

/**
 * The splash emblem: an isometric voxel craft built cube by cube (styles.css animates each one
 * dropping into place, then the craft floats). Drawn first thing, so it plays while the boot steps
 * build the world.
 */
export function drawEmblem(host: HTMLElement) {
    // One face: its base colour, then the micro tiles over it, spanned by edges e1, e2 from corner o.
    const face = (c: number, o: [number, number], e1: [number, number], e2: [number, number], seed: number) => {
        const [ax, ay] = [e1[0] / TILES, e1[1] / TILES],
            [bx, by] = [e2[0] / TILES, e2[1] / TILES];
        let f = `<path fill="${cssHex(c)}" d="M${o[0]} ${o[1]}l${e1[0]} ${e1[1]}l${e2[0]} ${e2[1]}l${-e1[0]} ${-e1[1]}z"/>`;
        for (let i = 0; i < TILES; i++)
            for (let j = 0; j < TILES; j++) {
                const k = 0.9 + 0.18 * voxelHash(seed, i, j),
                    x = +(o[0] + i * ax + j * bx).toFixed(2),
                    y = +(o[1] + i * ay + j * by).toFixed(2);
                f += `<path fill="${cssHex(shadeHex(c, k))}" d="M${x} ${y}l${+ax.toFixed(2)} ${+ay.toFixed(2)}l${+bx.toFixed(2)} ${+by.toFixed(2)}l${+(-ax).toFixed(2)} ${+(-ay).toFixed(2)}z"/>`;
            }
        return f;
    };
    // Cube half-width, half-height of a top face, and side depth (SVG units); the craft's origin.
    const W = 11,
        S = W / 2,
        D = 9,
        OX = 92,
        OY = 70;
    const cubes: [number, number, number, number][] = [];
    for (let gy = 0; gy < 7; gy++)
        for (let gx = 0; gx < 7; gx++) for (let gz = 1; gz <= H[gy][gx]; gz++) cubes.push([gx, gy, gz, H[gy][gx]]);
    // Back to front, bottom to top, so nearer cubes paint over farther ones.
    cubes.sort((a, b) => a[0] + a[1] - (b[0] + b[1]) || a[2] - b[2]);
    let out = "";
    for (const [gx, gy, gz, h] of cubes) {
        const x = OX + (gx - gy) * W,
            y = OY + (gx + gy) * S - gz * D,
            [c, glows] = paint(gx, gy, gz, h);
        const delay = (gx + gy) * 0.06 + gz * 0.18;
        out +=
            `<g class="${glows ? "c eng" : "c"}" style="animation-delay:${delay.toFixed(2)}s">` +
            face(shadeHex(c, 1), [x, y - D], [W, S], [-W, S], gx * 31 + gy * 7 + gz) +
            face(shadeHex(c, SIDE_LIT), [x - W, y - D + S], [W, S], [0, D], gx * 13 + gy * 5 + gz + 1) +
            face(shadeHex(c, SIDE_SHADE), [x, y - D + 2 * S], [W, -S], [0, D], gx * 17 + gy * 3 + gz + 2) +
            `</g>`;
    }
    // The road under the craft: a bright slab with edge lights, and the streaks rushing past it.
    const road =
        `<g class="road"><path d="M92 150l92 -46l-92 -46l-92 46z" fill="#0c1a2c"/>` +
        `<path d="M92 142l76 -38l-76 -38l-76 38z" fill="#13294a"/>` +
        `<path d="M24 104l68 34" stroke="#38e8ff" stroke-width="2" fill="none"/><path d="M160 104l-68 34" stroke="#ff3e9c" stroke-width="2" fill="none"/></g>`;
    const streaks = Array.from(
        { length: 7 },
        (_, i) =>
            `<rect class="streak" x="${14 + i * 24}" y="${96 + (i % 3) * 14}" width="2" height="${14 + (i % 4) * 5}" fill="#9beeff" style="animation-delay:${(i * 0.23).toFixed(2)}s"/>`
    ).join("");
    host.innerHTML = `<svg viewBox="0 0 184 190" shape-rendering="crispEdges">${road}${streaks}<g class="craft">${out}</g></svg>`;
}
