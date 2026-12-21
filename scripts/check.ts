/**
 * check — headless asserts for the race simulation, circuits, terrain, stores and GPU tiers.
 * `npm run check`.
 *
 * Purpose
 *   The test suite (there is no framework): every check is deterministic and runs the pure
 *   layers (sim/, lib/), the stores and the GPU tier rules without a browser.
 *
 * See also: CONTRIBUTING.md "12. Checks and tooling".
 */
const localValues = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
        getItem: (k: string) => localValues.get(k) ?? null,
        setItem: (k: string, v: string) => void localValues.set(k, v),
    },
});
const { TRACKS, CRAFT, circuitFor, generateCircuit, circuitIssues, BIOMES, craftUnlocked } =
    await import("../src/sim/circuits.ts");
const { makeRace, updateRace, REV_TOO_EARLY, autopilot, raceScore, raceStars, LAP_LENGTH } =
    await import("../src/sim/race.ts");
const { padLayout, lapDelta, trackProfile, buildTrackBlueprint, PAD_LANE_SPAN } = await import("../src/sim/track.ts");
const { buildGround, sampleCentreline, ROAD_CLEARANCE } = await import("../src/sim/terrain.ts");
const { controlledDriftCharge } = await import("../src/sim/physics.ts");
const { MODES, difficulty, rivalPace, starsFor, todaySeed, dailyN, PAR_PER_LAP } =
    await import("../src/sim/difficulty.ts");
const { newTape, record, cleanGhost, ghostAt } = await import("../src/sim/ghost.ts");
const { fbm, noise2, noise3 } = await import("../src/lib/noise.ts");
const { addLocalScore, LOCAL_MAX, localQualifies, save, recordBest, recordWin, loadGhost, saveGhost } =
    await import("../src/store/local_scores.ts");
const { scoreboard } = await import("../src/store/remote_scores.ts");
const { classifyGpu, TIER_SETTINGS, Governor } = await import("../src/render/tier.ts");
const { ChunkWorld } = await import("../src/render/chunk-world.ts");

let failed = 0;
function ok(condition: unknown, message: string) {
    if (!condition) {
        failed++;
        console.error("FAIL", message);
    }
}
const WeaponTypes = ["pulse", "rocket", "mine", "shield"];

// ---- Roster -------------------------------------------------------------------------------------
ok(TRACKS.length === 5, "five hand-built circuits");
ok(new Set(TRACKS.map((t) => t.biome)).size === 5, "the hand-built circuits cover all five biomes");
ok(circuitFor(2) === TRACKS[2] && circuitFor(9) === circuitFor(9), "campaign circuits are stable");
ok(craftUnlocked(0, 0) && !craftUnlocked(1, 0) && craftUnlocked(3, 12), "craft unlock with total stars");
// ---- Procedural circuits: every one must be drivable ----------------------------------------------
{
    let bad = 0,
        lastIssue = "";
    for (let seed = 1; seed <= 120; seed++) {
        const t = generateCircuit(seed * 131, BIOMES[seed % 4]),
            issues = circuitIssues(t);
        if (issues.length) {
            bad++;
            lastIssue = `${seed}: ${issues.join("; ")}`;
        }
        if (!t.loop || !t.corkscrew || t.loop[0] >= t.loop[1]) {
            bad++;
            lastIssue = `${seed}: missing sections`;
        }
    }
    ok(bad === 0, `120 generated circuits are drivable (${bad} bad; ${lastIssue})`);
    const a = generateCircuit(555, "ice"),
        b = generateCircuit(555, "ice");
    ok(JSON.stringify(a) === JSON.stringify(b), "generated circuits are deterministic");
    ok(
        JSON.stringify(generateCircuit(556, "ice").points) !== JSON.stringify(a.points),
        "different seeds give different circuits"
    );
    for (const t of TRACKS)
        ok(circuitIssues(t).length === 0, `${t.name}: hand-built circuit validates (${circuitIssues(t).join("; ")})`);
}
// ---- Races: determinism, progress, laps ------------------------------------------------------------
for (const track of TRACKS) {
    const a = makeRace(track, 42),
        b = makeRace(track, 42);
    ok(
        a.rivals.map((r) => r.lateral).join() === b.rivals.map((r) => r.lateral).join(),
        `${track.name}: deterministic grid`
    );
    a.countdown = 0;
    a.throttle = 1;
    for (let i = 0; i < 2400; i++) updateRace(a, 1 / 60);
    ok(a.player.progress > 0 && a.player.speed > 0, `${track.name}: thrust accelerates the craft`);
    ok(a.player.lap >= 1, `${track.name}: lap progression`);
    ok(
        a.rivals.every((r) => r.progress > 0),
        `${track.name}: rivals advance`
    );
}
ok(controlledDriftCharge(1, 80, 0.8, 0.6, 1) > 0, "boost charge requires controlled lateral slip");
ok(controlledDriftCharge(1, 80, 0, 0, 1) === 0, "holding the airbrake in a straight line does not charge boost");
ok(rivalPace(1.02, 20, 1) > rivalPace(1.02, -20, 1), "rival pace adapts to the leader's gap");
{
    const n2 = noise2(17),
        n3 = noise3(17);
    ok(
        n2(1.25, 2.5) === noise2(17)(1.25, 2.5) && n3(1.25, 2.5, 3.75) === noise3(17)(1.25, 2.5, 3.75),
        "seeded noise is repeatable"
    );
    ok(Math.abs(fbm(n2, [1.2, 3.4])) <= 1, "fractal noise stays bounded");
}
{
    const clockRace = makeRace(TRACKS[0], 5);
    clockRace.countdown = 0.5;
    updateRace(clockRace, 0.25);
    updateRace(clockRace, 0.25);
    ok(clockRace.time === 0, "the countdown is excluded from race time");
    clockRace.countdown = 0;
    clockRace.throttle = 1;
    clockRace.player.speed = 100;
    clockRace.player.progress = 99.95;
    updateRace(clockRace, 1 / 60);
    ok(clockRace.lapTimes.length === 1 && clockRace.bestLap > 0, "the first completed lap is recorded");
}
{
    const tuned = makeRace(TRACKS[0], 7, CRAFT[2]);
    ok(
        tuned.craft.id === "ion" && tuned.player.colour === CRAFT[2].colour && tuned.player.shield > 100,
        "the chosen craft carries its colour and shield"
    );
    tuned.countdown = 0;
    tuned.throttle = 1;
    tuned.steer = 0.2;
    tuned.airbrake = 1;
    for (let i = 0; i < 600; i++) updateRace(tuned, 1 / 60);
    ok(
        Math.abs(tuned.player.lateral) > 0 && tuned.player.boost > 0,
        "steering and drifting move the craft and charge boost"
    );
    const weaponRace = makeRace(TRACKS[0], 7);
    weaponRace.countdown = 0;
    weaponRace.player.weapon = "rocket";
    weaponRace.fireInput = true;
    updateRace(weaponRace, 1 / 60);
    ok(weaponRace.player.weapon === null && weaponRace.projectiles.length === 1, "firing consumes a projectile weapon");
    const shieldRace = makeRace(TRACKS[0], 7);
    shieldRace.countdown = 0;
    shieldRace.player.weapon = "shield";
    shieldRace.player.shield = 20;
    shieldRace.fireInput = true;
    updateRace(shieldRace, 1 / 60);
    ok(shieldRace.player.shield > 20 && shieldRace.player.weapon === null, "a shield pickup restores shield");
}
{
    ok(
        Number.isFinite(trackProfile(TRACKS[0], 0.25).bank) && buildTrackBlueprint(TRACKS[1]).length === 240,
        "track profile is finite and the blueprint is sampled"
    );
    ok(
        trackProfile(TRACKS[0], 0.33).loopAngle > 0 && trackProfile(TRACKS[1], 0.24).corkscrewAngle > 0,
        "loops and corkscrews exist where authored"
    );
    for (const track of TRACKS) {
        ok(
            Number.isFinite(trackProfile(track, 0).bank) && Number.isFinite(trackProfile(track, 1).bank),
            `${track.name}: the profile is finite at the lap seam`
        );
        const e = makeRace(track, 11);
        e.countdown = 0;
        e.throttle = 1;
        e.player.lateral = track.width * 0.6;
        const hull = e.player.hull;
        updateRace(e, 1 / 60);
        ok(
            e.player.hull < hull && Number.isFinite(e.player.lateralVelocity),
            `${track.name}: wall contact damages the hull`
        );
        ok(Math.abs(e.player.lateral) <= track.width * 0.54 + 1e-9, `${track.name}: the wall holds the craft in`);
    }
    const low = makeRace(TRACKS[0], 3, CRAFT[1]),
        high = makeRace(TRACKS[0], 3, CRAFT[3]);
    for (const r of [low, high]) {
        r.countdown = 0;
        r.throttle = 1;
        r.steer = 1;
        r.airbrake = 1;
        for (let i = 0; i < 120; i++) updateRace(r, 1 / 60);
    }
    ok(
        Math.abs(low.player.lateral) > 0 && Math.abs(high.player.lateral) > 0,
        "different craft sustain a controlled drift"
    );
    const braking = makeRace(TRACKS[0], 9);
    braking.countdown = 0;
    braking.throttle = 1;
    for (let i = 0; i < 180; i++) updateRace(braking, 1 / 60);
    const cruise = braking.player.speed;
    braking.throttle = 0;
    braking.brake = 1;
    for (let i = 0; i < 90; i++) updateRace(braking, 1 / 60);
    ok(braking.player.speed < cruise, "braking reduces speed");
    const boostRace = makeRace(TRACKS[0], 9);
    boostRace.countdown = 0;
    boostRace.player.boost = 0.8;
    boostRace.throttle = 1;
    const before = boostRace.player.speed;
    boostRace.boostInput = true;
    updateRace(boostRace, 1 / 60);
    ok(boostRace.player.speed > before, "charged boost accelerates");
    const solo = makeRace(TRACKS[0], 42);
    solo.rivals = [];
    solo.countdown = 0;
    solo.throttle = 1;
    for (let i = 0; i < 120; i++) updateRace(solo, 1 / 60);
    ok(
        solo.rivals.length === 0 && solo.position === 1 && solo.player.progress > 0,
        "a solo time trial runs without rivals"
    );
    const ai = makeRace(TRACKS[0], 42);
    ai.countdown = 0;
    ai.throttle = 1;
    let sawFire = false;
    for (let i = 0; i < 900; i++) {
        updateRace(ai, 1 / 60);
        if (ai.projectiles.some((s) => s.owner > 0)) sawFire = true;
    }
    ok(sawFire, "rival pilots launch combat weapons");
}
{
    const chunks = new ChunkWorld(32, 2, 40);
    const visible = chunks.update(0, 0, 1);
    ok(visible.length > 0 && visible.every((c) => c.lod >= 0), "terrain chunk scheduler produces LOD records");
    chunks.update(96, 0, 2);
    ok(chunks.stats().resident <= 40, "terrain chunk residency stays bounded");
}
// ---- v1.5: pads, standing start, repair zone, difficulty, terrain, settings, tiers ----
for (const track of TRACKS) {
    const layout = padLayout(track);
    ok(
        layout.weapon.length === 8 && layout.boost.length === 4,
        `${track.name}: eight weapon pads and four boost pads per lap`
    );
    const special = [track.loop, track.corkscrew, track.jump].filter((r): r is [number, number] => !!r);
    ok(
        [...layout.weapon, ...layout.boost].every((p) => special.every(([a, b]) => p.u < a - 0.02 || p.u > b + 0.02)),
        `${track.name}: no pad sits on a loop, corkscrew or jump`
    );
    ok(
        layout.repair[0] < layout.repair[1] && special.every(([a, b]) => layout.repair[1] < a || layout.repair[0] > b),
        `${track.name}: repair zone is a clear stretch`
    );
    ok(
        Math.abs(lapDelta(10, 0.1)) < 1e-9 &&
            Math.abs(lapDelta(99.5, 0.005) + 1) < 1e-9 &&
            Math.abs(lapDelta(0.5, 0.995) - 1) < 1e-9,
        `${track.name}: pad distance wraps the lap seam`
    );
}
{
    // Weapon pad: driving over a live pad arms the racer, and the pad goes dark.
    const race = makeRace(TRACKS[0], 4);
    race.countdown = 0;
    race.throttle = 1;
    const pad = padLayout(TRACKS[0]).weapon[0];
    race.player.progress = pad.u * LAP_LENGTH - 0.4;
    race.player.lateral = pad.lane * TRACKS[0].width * PAD_LANE_SPAN;
    race.player.speed = 60;
    for (let i = 0; i < 30; i++) updateRace(race, 1 / 60);
    ok(
        race.player.weapon !== null && race.padTimers[0] > 0,
        "driving over a weapon pad arms the craft and darkens the pad"
    );
    const second = makeRace(TRACKS[0], 4);
    second.countdown = 0;
    second.throttle = 1;
    second.player.progress = pad.u * LAP_LENGTH - 0.4;
    second.player.lateral = -pad.lane * TRACKS[0].width * PAD_LANE_SPAN * 1.0 + 8 * Math.sign(pad.lane) * -1;
    second.player.lateral = Math.sign(pad.lane) * -9;
    second.player.speed = 60;
    for (let i = 0; i < 30; i++) updateRace(second, 1 / 60);
    ok(second.padTimers[0] === 0, "a craft in the wrong lane leaves the pad untouched");
    // A pad cannot be taken while armed, so a held weapon is never overwritten.
    const armed = makeRace(TRACKS[0], 4);
    armed.countdown = 0;
    armed.player.weapon = "rocket";
    armed.player.progress = pad.u * LAP_LENGTH - 0.2;
    armed.player.lateral = pad.lane * TRACKS[0].width * PAD_LANE_SPAN;
    armed.player.speed = 60;
    for (let i = 0; i < 20; i++) updateRace(armed, 1 / 60);
    ok(armed.player.weapon === "rocket" && armed.padTimers[0] === 0, "an armed craft leaves weapon pads for others");
    // Pads come back.
    for (let i = 0; i < 400; i++) updateRace(race, 1 / 60);
    ok(race.padTimers[0] === 0, "weapon pads respawn");
}
{
    const race = makeRace(TRACKS[1], 4);
    race.countdown = 0;
    race.throttle = 1;
    const pad = padLayout(TRACKS[1]).boost[0];
    race.player.progress = pad.u * LAP_LENGTH - 0.3;
    race.player.lateral = pad.lane * TRACKS[1].width * PAD_LANE_SPAN;
    race.player.speed = 50;
    const before = race.player.speed;
    updateRace(race, 1 / 60);
    ok(race.player.padBoost > 0 && race.player.speed > before + 10, "a boost pad surges the craft");
    const off = makeRace(TRACKS[1], 4);
    off.countdown = 0;
    off.throttle = 1;
    off.player.progress = pad.u * LAP_LENGTH - 0.3;
    off.player.lateral = Math.sign(pad.lane) * -8;
    off.player.speed = 50;
    updateRace(off, 1 / 60);
    ok(off.player.padBoost === 0, "missing the boost pad gives no surge");
}
{
    const race = makeRace(TRACKS[2], 4);
    race.countdown = 0;
    const layout = padLayout(TRACKS[2]);
    race.player.progress = ((layout.repair[0] + layout.repair[1]) / 2) * LAP_LENGTH;
    race.player.lateral = TRACKS[2].width * 0.3;
    race.player.hull = 40;
    race.player.shield = 10;
    for (let i = 0; i < 60; i++) updateRace(race, 1 / 60);
    ok(race.player.hull > 45 && race.player.shield > 10, "the repair zone heals hull and shield");
    const away = makeRace(TRACKS[2], 4);
    away.countdown = 0;
    away.player.progress = ((layout.repair[0] + layout.repair[1]) / 2) * LAP_LENGTH;
    away.player.lateral = -TRACKS[2].width * 0.3;
    away.player.hull = 40;
    for (let i = 0; i < 60; i++) updateRace(away, 1 / 60);
    ok(away.player.hull === 40 && !away.player.repairing, "the repair zone only heals on its own side of the road");
}
{
    // Standing start: a late press launches, an early press stalls, no press is a clean start.
    const run = (pressAt: number | null) => {
        const r = makeRace(TRACKS[0], 8);
        r.countdown = 3;
        let held = false;
        for (let i = 0; i < 400 && r.status === "grid"; i++) {
            if (pressAt !== null && r.countdown <= pressAt && !held) {
                r.throttle = 1;
                held = true;
            }
            updateRace(r, 1 / 60);
        }
        return r;
    };
    const perfect = run(0.8),
        early = run(REV_TOO_EARLY + 0.6),
        clean = run(null);
    ok(
        perfect.startResult === "perfect" && perfect.player.padBoost > 0 && perfect.player.speed >= 40,
        "thrust held in the last second gives a perfect launch"
    );
    ok(early.startResult === "stall" && early.player.stun > 0, "thrust held too early stalls the engine");
    ok(clean.startResult === "clean" && clean.player.speed === 0, "no thrust gives a clean, unboosted start");
    ok(perfect.startFlash > 0, "the start result is flagged for the HUD");
    ok(
        perfect.rivals.every((r) => r.speed > 0),
        "rivals leave the grid with a seeded launch"
    );
    const a = run(0.8),
        b = run(0.8);
    ok(a.rivals.map((r) => r.speed).join() === b.rivals.map((r) => r.speed).join(), "rival launches are deterministic");
}
{
    const sim = (difficulty: "rookie" | "standard" | "elite") => {
        const r = makeRace(TRACKS[0], 21, CRAFT[0], difficulty === "rookie" ? 0.92 : difficulty === "elite" ? 1.07 : 1);
        r.countdown = 0;
        r.throttle = 1;
        for (let i = 0; i < 1800; i++) updateRace(r, 1 / 60);
        return r.rivals.reduce((a, x) => a + x.progress, 0) / r.rivals.length;
    };
    const rookie = sim("rookie"),
        elite = sim("elite");
    ok(elite > rookie, "elite rivals out-pace rookie rivals");
}
{
    // Unarmed rivals collect pads and use them (replaces the old scripted pickups).
    const race = makeRace(TRACKS[3], 42);
    race.countdown = 0;
    race.throttle = 1;
    let taken = 0;
    for (let i = 0; i < 2400; i++) {
        updateRace(race, 1 / 60);
        taken = Math.max(taken, race.pickupsTaken);
    }
    ok(taken >= 3, "rival pilots collect weapons from pads over a lap");
}
// Terrain keeps below every circuit and follows it.
for (const track of TRACKS) {
    const ground = buildGround(track),
        centre = sampleCentreline(track);
    let worst = Infinity;
    for (let i = 0; i < centre.count; i += 3) {
        for (const side of [-1, 0, 1]) {
            const o = side * track.width * 0.55;
            worst = Math.min(worst, centre.y[i] - ground.heightAt(centre.x[i] + o, centre.z[i]));
        }
    }
    ok(
        worst >= ROAD_CLEARANCE - 0.01,
        `${track.name}: ground stays at least ${ROAD_CLEARANCE} units below the road (worst ${worst.toFixed(2)})`
    );
    ok(
        Number.isFinite(ground.heightAt(500, 500)) && Number.isFinite(ground.heightAt(-500, -500)),
        `${track.name}: terrain is finite far outside the circuit`
    );
    ok(ground.heightAt(40, -30) === ground.heightAt(40, -30), `${track.name}: terrain is deterministic`);
    ok(ground.distanceTo(centre.x[0], centre.z[0]) < 3.5, `${track.name}: distance field is zero on the centreline`);
}

// ---- Events, wreck, score, stars, autopilot ---------------------------------------------------------
{
    const r = makeRace(TRACKS[1], 3);
    const seen = new Set<string>();
    r.onEvent = (e) => seen.add(e.type);
    r.countdown = 0.5;
    r.throttle = 1;
    for (let i = 0; i < 60 * 140 && r.status !== "finished"; i++) {
        autopilot(r);
        updateRace(r, 1 / 60);
    }
    ok(r.status === "finished" && r.player.finished, "the autopilot completes a full race");
    ok(seen.has("launch") && seen.has("lap") && seen.has("finish"), "launch, lap and finish events fire");
    ok(
        r.player.finishTime > PAR_PER_LAP * TRACKS[1].laps * 0.7 &&
            r.player.finishTime < PAR_PER_LAP * TRACKS[1].laps * 1.6,
        `autopilot finishes near par (${r.player.finishTime.toFixed(1)} s vs ${PAR_PER_LAP * 3})`
    );
    ok(raceScore(r) > 0 && raceStars(r) >= 0, "a finished race scores");
}
{
    const times: number[] = [];
    for (const t of TRACKS) {
        const r = makeRace(t, 9);
        for (let i = 0; i < 60 * 160 && r.status !== "finished"; i++) {
            autopilot(r);
            updateRace(r, 1 / 60);
        }
        times.push(r.player.finishTime);
    }
    ok(
        times.every((x) => x > 40 && x < 130),
        `autopilot times are sane on every circuit (${times.map((x) => x.toFixed(0)).join(", ")} s)`
    );
}
{
    const r = makeRace(TRACKS[0], 4);
    r.countdown = 0;
    r.player.hull = 0.2;
    r.player.lateral = r.track.width * 0.54;
    r.throttle = 1;
    let wrecked = false;
    r.onEvent = (e) => {
        if (e.type === "wreck") wrecked = true;
    };
    for (let i = 0; i < 120 && r.status !== "finished"; i++) {
        r.player.lateral = r.track.width * 0.54;
        updateRace(r, 1 / 60);
    }
    ok(
        r.wrecked && r.status === "finished" && wrecked && raceScore(r) === 0 && raceStars(r) === 0,
        "a destroyed hull wrecks the race: no score, no stars"
    );
}
ok(
    starsFor({ finished: true, position: 1, time: 50, par: 72 }) === 3 &&
        starsFor({ finished: true, position: 1, time: 90, par: 72 }) === 2 &&
        starsFor({ finished: true, position: 3, time: 90, par: 72 }) === 1 &&
        starsFor({ finished: true, position: 4, time: 50, par: 72 }) === 0 &&
        starsFor({ finished: false, position: 1, time: 50, par: 72 }) === 0,
    "stars: podium 1, win 2, win inside par 3"
);
ok(
    difficulty(10, 1).pace > difficulty(10, -1).pace &&
        difficulty(12).pace > difficulty(0).pace &&
        difficulty(500, 1).pace <= 1.16,
    "difficulty rises with the circuit and the mode, and is capped"
);
ok(
    MODES.length === 3 && todaySeed(new Date(2026, 11, 18)) === 20261218 && dailyN(20261218) >= 6,
    "modes and the daily seed"
);
// ---- Ghosts -----------------------------------------------------------------------------------------
{
    const tape = newTape();
    for (let i = 0; i <= 200; i++) record(tape, i * 0.05, i * 0.5, Math.sin(i / 10) * 2);
    ok(tape.data.length >= 3 * 190 && cleanGhost(tape.data).length === tape.data.length, "a recorded ghost validates");
    const g = ghostAt(tape.data, 5);
    ok(!!g && Math.abs(g.progress - 50) < 1, "the ghost interpolates its progress");
    ok(ghostAt(tape.data, -1) === null && ghostAt(tape.data, 999) === null, "the ghost is absent outside its run");
    ok(
        cleanGhost([1, 2]) === undefined || cleanGhost([1, 2]).length === 0,
        "a ghost with a partial triple is rejected"
    );
    ok(
        cleanGhost([0, 0, 0, -1, 0, 0]).length === 0 &&
            cleanGhost([0, NaN, 0, 1, 0, 0]).length === 0 &&
            cleanGhost("x").length === 0,
        "unsorted, non-finite and non-array ghosts are rejected"
    );
    saveGhost("k", tape.data);
    ok(loadGhost("k").length === tape.data.length, "ghosts round-trip through storage");
    localValues.set("dr-ghost:bad", "[1,2,3");
    ok(loadGhost("bad").length === 0, "a corrupt stored ghost is ignored");
}
// ---- The local High scores table: best first, ties to the earlier row, the top LOCAL_MAX kept ------
{
    save.scores = [];
    ok(!localQualifies(0), "a zero score never makes the table");
    for (let i = 0; i < LOCAL_MAX + 2; i++)
        addLocalScore(`p${i}`, (i % 5) * 3 + 3, "NEON CAUSEWAY · 1st", `2026-01-${10 + i}`);
    const sc = save.scores.map((r) => r.score);
    ok(save.scores.length === LOCAL_MAX, "the table keeps the top ten");
    ok(
        sc.every((v, i) => !i || sc[i - 1] >= v),
        "best first"
    );
    ok(save.scores[0].username === "p4", "a tie goes to whoever got there first");
    ok(!localQualifies(sc[sc.length - 1]), "equalling the lowest score does not knock it off");
    ok(addLocalScore("x", 1, "L") === undefined, "too low a score is not added");
    ok(addLocalScore("top", 99999, "L")?.username === "top" && save.scores[0].username === "top", "a new best goes in");
    save.scores = [];
}
// ---- Personal bests --------------------------------------------------------------------------------
{
    save.bests = {};
    let b = recordBest("c", 70, 24);
    ok(b.time && b.lap, "a first race is a personal best");
    b = recordBest("c", 72, 23);
    ok(
        !b.time && b.lap && save.bests.c.time === 70 && save.bests.c.lap === 23,
        "a faster lap alone updates only the lap"
    );
    b = recordBest("c", 65, 25);
    ok(
        b.time && !b.lap && save.bests.c.time === 65 && save.bests.c.lap === 23,
        "a faster race alone updates only the race"
    );
    save.reached = 0;
    recordWin(0, 2);
    recordWin(0, 1);
    ok(save.reached === 1 && save.stars[0] === 2, "a podium unlocks the next circuit and keeps the best stars");
}
// ---- The save validator: hand-edited or damaged data never reaches the game ----------------------
{
    localValues.set(
        "dr-save",
        JSON.stringify({
            reached: "lots",
            won: -5,
            craft: 99,
            mode: "nightmare",
            quality: "ultra",
            camera: "orbit",
            calm: "yes",
            name: "x".repeat(40),
            stars: { 0: 9, 1: "two" },
            bests: { a: { time: 70, lap: 24 }, b: { time: -1, lap: 1 }, c: "bad" },
            daily: { k: -3, j: 41.5 },
            scores: [{ username: "ok", score: 5 }, { username: 7, score: "x" }, null],
        })
    );
    const { loadSave } = await import("../src/store/local_scores.ts");
    const s = loadSave();
    ok(
        s.reached === 0 &&
            s.won === 0 &&
            s.craft === 3 &&
            s.mode === "standard" &&
            s.quality === "auto" &&
            s.camera === "chase" &&
            s.calm === false,
        "a damaged save falls back field by field"
    );
    ok(s.name.length === 16 && s.stars[0] === 3 && s.stars[1] === undefined, "names are clipped and stars clamped");
    ok(
        Object.keys(s.bests).join() === "a" && Object.keys(s.daily).join() === "j" && s.scores.length === 1,
        "bad personal bests, daily times and score rows are dropped"
    );
}
// ---- Hall of Fame: offline without settings ---------------------------------------------------------
{
    const board = scoreboard("drift_racer");
    ok(board.enabled === false, "the Hall of Fame is offline without Supabase settings");
    ok(board.qualifies(10, []) && !board.qualifies(0, []), "a score qualifies for an empty board, a zero score never");
}
// ---- Tiers ------------------------------------------------------------------------------------------
ok(classifyGpu({ renderer: "ANGLE (NVIDIA GeForce RTX 3070)", mobile: false, cores: 16 }) === "high", "tier: RTX high");
ok(classifyGpu({ renderer: "Adreno (TM) 740", mobile: true, cores: 8 }) === "mobile-high", "tier: Adreno 740");
ok(classifyGpu({ renderer: "Google SwiftShader", mobile: false, cores: 8 }) === "low", "tier: SwiftShader low");
// Devices seven or eight years old land on very-low (or low), never higher.
for (const [renderer, cores, tier] of [
    ["Adreno (TM) 530", 8, "very-low"], // Snapdragon 820, 2016
    ["Adreno (TM) 540", 8, "very-low"], // Snapdragon 835, 2017
    ["Mali-G71", 8, "very-low"], // Exynos 8890, 2016
    ["Mali-G72", 8, "low"], // Exynos 9810, 2018
    ["PowerVR Rogue GE8320", 8, "very-low"], // Helio budget phones
    ["Adreno (TM) 618", 8, "low"],
    ["Adreno (TM) 650", 8, "mid"],
    ["Adreno (TM) 506", 4, "very-low"],
] as const)
    ok(classifyGpu({ renderer, mobile: true, cores }) === tier, `tier: ${renderer} → ${tier}`);
ok(classifyGpu({ renderer: "Apple GPU", mobile: true, cores: 6, memGB: 2 }) === "mid", "tier: low-memory iPhone mid");
ok(TIER_SETTINGS["very-low"].sub === 1 && TIER_SETTINGS["very-low"].maxFps === 30, "very-low: macro voxels, 30 fps");
// Named targets: Galaxy S22 Ultra (both chips), iPads (Safari says "Apple GPU" and a desktop UA), laptops.
for (const [renderer, mobile, cores, tier] of [
    ["Adreno (TM) 730", true, 8, "mobile-high"],
    ["Samsung Xclipse 920", true, 8, "mobile-high"],
    ["Apple GPU", true, 4, "mobile-high"],
    ["ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)", false, 8, "low"],
    ["ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x00009A49) Direct3D11 vs_5_0 ps_5_0, D3D11)", false, 8, "mid"],
    ["ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)", false, 16, "mid"],
    ["ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)", false, 8, "high"],
] as const)
    ok(classifyGpu({ renderer, mobile, cores }) === tier, `tier: ${renderer.slice(0, 40)} → ${tier}`);
ok(
    Object.values(TIER_SETTINGS).every((t) => t.shadowEvery >= 1 && (t.shadowMap > 0 || t.shadowEvery === 1)),
    "tiers: shadow cadence set, and only where there are shadows"
);
{
    const order = ["high", "mobile-high", "mid", "low", "very-low"] as const;
    ok(
        order.every((t, i) => i === 0 || TIER_SETTINGS[t].extras <= TIER_SETTINGS[order[i - 1]].extras) &&
            TIER_SETTINGS["very-low"].extras === 0 &&
            TIER_SETTINGS.low.extras === 0,
        "tiers: extras never rise down the tiers, and the oldest devices have none"
    );
}

ok(
    order5().every(
        (t, i, a) =>
            !i ||
            (TIER_SETTINGS[t].chunkRadius <= TIER_SETTINGS[a[i - 1]].chunkRadius &&
                TIER_SETTINGS[t].clouds <= TIER_SETTINGS[a[i - 1]].clouds)
    ),
    "tiers: terrain and cloud budgets never rise down the tiers"
);
function order5() {
    return ["high", "mobile-high", "mid", "low", "very-low"] as const;
}
{
    let steps = 0;
    const g = new Governor(() => {
        steps++;
        return steps < 2;
    }, 60);
    for (let i = 0; i < 400; i++) g.frame(60);
    ok(steps >= 1, "the governor sheds cost when frames stay slow");
    let calm = 0;
    const fast = new Governor(() => {
        calm++;
        return true;
    }, 60);
    for (let i = 0; i < 600; i++) fast.frame(10);
    ok(calm === 0, "the governor leaves fast frames alone");
}

if (failed) {
    console.error(`${failed} check(s) failed`);
    process.exit(1);
}
console.log("all checks passed");
