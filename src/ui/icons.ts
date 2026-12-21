/**
 * Icons — small pixel-art SVG icons for the HUD, menus and help: weapons, boost, shield, hull.
 *
 * Purpose
 *   Each icon is a grid of cells (one character per cell, a palette letter or space), drawn as
 *   rectangles with crisp edges: the same chunky voxel look as the rest of the game, and no image files.
 *
 * Usage
 *   `icon("rocket")` returns an `<svg>` string for innerHTML; the ids are `ICON_IDS`.
 *
 * See also: ui/hud.ts (weapon slot), ui/pages.ts (How to play).
 */

/** Palette letters: c cyan, o orange, r red, g green, w white, d dark, y yellow, m magenta. */
const PALETTE: Record<string, string> = {
    c: "#38e8ff",
    o: "#ffa030",
    r: "#ff3e6c",
    g: "#40ff9a",
    w: "#f2fbff",
    d: "#2a3550",
    y: "#ffd25a",
    m: "#ff3e9c",
};

const GRIDS: Record<string, string[]> = {
    pulse: [
        "                ",
        "                ",
        "      cc        ",
        "     cwwc       ",
        "    cwwwwc      ",
        "  cccwwwwwccc   ",
        " cwwwwwwwwwwwc  ",
        "  cccwwwwwccc   ",
        "    cwwwwc      ",
        "     cwwc       ",
        "      cc        ",
        "                ",
        "                ",
        "                ",
        "                ",
        "                ",
    ],
    rocket: [
        "                ",
        "           r    ",
        "          rr    ",
        "         wwww   ",
        "        wwwwww  ",
        "       wwwwwww  ",
        "      wwwwwww   ",
        "     wwwwwww    ",
        "    wwwwwww     ",
        "   wwwwwww      ",
        "  oowwwww       ",
        " ooyowww        ",
        " oyyo  d        ",
        "  oo   dd       ",
        "                ",
        "                ",
    ],
    mine: [
        "                ",
        "       rr       ",
        "       rr       ",
        "   d   dd   d   ",
        "    d dddd d    ",
        "     dddddd     ",
        "  dd dddddd dd  ",
        "  ddddddrrdddd  ",
        "  ddddddrrdddd  ",
        "  dd dddddd dd  ",
        "     dddddd     ",
        "    d dddd d    ",
        "   d   dd   d   ",
        "                ",
        "                ",
        "                ",
    ],
    shield: [
        "                ",
        "   gggggggggg   ",
        "  gwwwggggwwwg  ",
        "  gwggggggggwg  ",
        "  gggggwwgggwg  ",
        "  gggggwwggggg  ",
        "  gggggwwggggg  ",
        "  gggggwwggggg  ",
        "   ggggwwgggg   ",
        "   gggggggggg   ",
        "    gggggggg    ",
        "     gggggg     ",
        "      gggg      ",
        "       gg       ",
        "                ",
        "                ",
    ],
    boost: [
        "                ",
        "      oo        ",
        "     ooyo       ",
        "    ooyyyo      ",
        "   ooyyyyyo     ",
        "  ooyyyyyyyo    ",
        "      yyyo      ",
        "     ooyyo      ",
        "    ooyyo       ",
        "   ooyoo        ",
        "   oyoo         ",
        "    oo          ",
        "                ",
        "                ",
        "                ",
        "                ",
    ],
    hull: [
        "                ",
        "    cc    cc    ",
        "   cwwc  cwwc   ",
        "  cwwwwccwwwwc  ",
        "  cwwwwwwwwwwc  ",
        "  cwwwwwwwwwwc  ",
        "   cwwwwwwwwc   ",
        "    cwwwwwwc    ",
        "     cwwwwc     ",
        "      cwwc      ",
        "       cc       ",
        "                ",
        "                ",
        "                ",
        "                ",
        "                ",
    ],
    airbrake: [
        "                ",
        "  m          m  ",
        "  mm        mm  ",
        "  mmm  cc  mmm  ",
        "  mmm cwwc mmm  ",
        "  mmm cwwc mmm  ",
        "  mm  cwwc  mm  ",
        "  m   cwwc   m  ",
        "      cwwc      ",
        "      cccc      ",
        "                ",
        "                ",
        "                ",
        "                ",
        "                ",
        "                ",
    ],
    star: [
        "                ",
        "       yy       ",
        "       yy       ",
        "      yyyy      ",
        "      yyyy      ",
        "yyyyyyyyyyyyyyyy",
        " yyyyyyyyyyyyyy ",
        "   yyyyyyyyyy   ",
        "    yyyyyyyy    ",
        "    yyyyyyyy    ",
        "   yyyy  yyyy   ",
        "   yyy    yyy   ",
        "  yy        yy  ",
        "                ",
        "                ",
        "                ",
    ],
};

/** The available icon ids. */
export const ICON_IDS = Object.keys(GRIDS);

/** An `<svg>` string for icon `id` (empty for an unknown id). */
export function icon(id: string): string {
    const rows = GRIDS[id];
    if (!rows) return "";
    let rects = "";
    rows.forEach((row, y) => {
        for (let x = 0; x < row.length; x++) {
            const c = PALETTE[row[x]];
            if (c) rects += `<rect x="${x}" y="${y}" width="1" height="1" fill="${c}"/>`;
        }
    });
    return `<svg class="ico ico-${id}" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">${rects}</svg>`;
}
