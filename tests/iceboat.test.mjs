// =============================================================================
//  2.9 Ice Boat Racing: pure rules (iceboatlogic.js), the track build plan
//  (iceboatmap.js) and the runtime in the simulated engine (iceboat.js via
//  tests/harness/scenarios.mjs). Simulation only - not an in-game test.
// =============================================================================
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as L from "../packs/TierPVP_BP/scripts/iceboatlogic.js";
import * as M from "../packs/TierPVP_BP/scripts/iceboatmap.js";
import { CONFIG } from "../packs/TierPVP_BP/scripts/config.js";
import { LOBBY2_NPCS, LOBBY2_HOLOS } from "../packs/TierPVP_BP/scripts/lobbymap.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const SCRIPTS = path.join(root, "packs/TierPVP_BP/scripts");
const src = (f) => readFileSync(path.join(SCRIPTS, f), "utf8");
function scenario(name) {
  const r = spawnSync(process.execPath, [path.join(root, "tests/harness/scenarios.mjs"), name, SCRIPTS], { cwd: root, encoding: "utf8", timeout: 240000, env: { ...process.env, TPVP_WORLD: "" } });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split("\n").pop());
}
const SEGS = L.segments();
const C = CONFIG.iceboat.center;

// --- rules -------------------------------------------------------------------
/** Drive along the centre line from segment `from` for `n` segments. */
function drive(r, from, n, t0 = 0, step = 3, laps = 2) {
  const evs = [];
  let t = t0;
  for (let k = 0; k < n; k++) {
    const s = SEGS[(from + k) % SEGS.length];
    for (let u = 0; u < s.len; u += step) {
      t += 2;
      evs.push(...L.advanceRacer(r, { x: s.a.x + s.d.x * u, z: s.a.z + s.d.z * u }, t, SEGS, laps));
    }
  }
  return { evs, t };
}

test("ice boat rules: the clock starts at the line, gates count in order, 2 laps finish a run", () => {
  const r = L.newRacer();
  const { evs } = drive(r, 0, SEGS.length * 2 + 1);
  const types = evs.map((e) => e.type);
  assert.equal(types[0], "start");
  assert.equal(types.filter((t) => t === "lap").length, 2);
  assert.equal(types.filter((t) => t === "finish").length, 1);
  assert.equal(types.filter((t) => t === "gate").length, (SEGS.length - 1) * 2);
  const fin = evs.find((e) => e.type === "finish");
  const expect = (L.lapLength() * 2) / 1.5; // 3 blocks per 2 ticks
  assert.ok(Math.abs(fin.runTicks - expect) / expect < 0.08, `${fin.runTicks} vs ~${expect}`);
  // a new run starts right away (rolling laps)
  assert.equal(r.state, "racing");
  assert.equal(r.lap, 1);
});

test("ice boat rules: shortcuts, reversing and infield cuts never count a lap", () => {
  const r = L.newRacer();
  drive(r, 0, 1); // cross the line -> racing, next gate 1
  const before = r.next;
  // jump to the line again without the rest of the gates
  const s0 = SEGS[0];
  for (let i = 0; i < 4; i++)
    for (let u = 0; u < s0.len; u += 3) L.advanceRacer(r, { x: s0.a.x + s0.d.x * u, z: s0.a.z + s0.d.z * u }, 1000 + i * 100 + u, SEGS, 2);
  assert.equal(r.next, before, "gate 0 can't be crossed while gate 1 is next");
  assert.equal(r.lap, 1);
  // driving a gate backwards does nothing
  const s1 = SEGS[1];
  const back = L.newRacer();
  back.state = "racing";
  back.next = 1;
  for (let u = s1.len; u >= 0; u -= 3) L.advanceRacer(back, { x: s1.a.x + s1.d.x * u, z: s1.a.z + s1.d.z * u }, 5000 + (s1.len - u), SEGS, 2);
  assert.equal(back.next, 1);
  // a crossing far outside the road (beside the gate) doesn't count
  assert.equal(L.crossed(s1, { x: s1.mid.x - s1.d.x * 2 + -s1.d.z * 20, z: s1.mid.z - s1.d.z * 2 + s1.d.x * 20 }, { x: s1.mid.x + s1.d.x * 2 + -s1.d.z * 20, z: s1.mid.z + s1.d.z * 2 + s1.d.x * 20 }), false);
  // a teleport (no previous sample) is not a crossing
  const tp = L.newRacer();
  assert.deepEqual(L.advanceRacer(tp, { x: s0.mid.x + s0.d.x, z: s0.mid.z + s0.d.z }, 1, SEGS, 2), []);
});

test("ice boat rules: crossing time is interpolated between samples (fair at any speed)", () => {
  const s = SEGS[0];
  const r = L.newRacer();
  L.advanceRacer(r, { x: s.mid.x - s.d.x * 3, z: s.mid.z - s.d.z * 3 }, 100, SEGS, 2);
  L.advanceRacer(r, { x: s.mid.x + s.d.x * 1, z: s.mid.z + s.d.z * 1 }, 104, SEGS, 2);
  assert.equal(r.runStart, 103);
  L.resetRacer(r);
  assert.equal(r.state, "grid");
  assert.equal(r.prev, undefined);
});

test("ice boat rules: grid slots sit behind the line on the road; checkpoint spots are on the road", () => {
  for (let i = 0; i < CONFIG.iceboat.gridSlots; i++) {
    const g = L.gridSlot(i, SEGS, CONFIG.iceboat.gridSlots);
    assert.equal(L.cellKind(Math.floor(g.x), Math.floor(g.z), SEGS), "road", `slot ${i}`);
    assert.ok(L.gateSide(SEGS[0], g.x, g.z).along < 0, "behind the line");
  }
  for (let g = 0; g < SEGS.length; g++) {
    const p = L.gateSpot(g, SEGS);
    assert.equal(L.cellKind(Math.floor(p.x), Math.floor(p.z), SEGS), "road", `gate ${g}`);
    assert.ok(L.gateSide(SEGS[g], p.x, p.z).along > 0, "past the gate");
  }
});

test("ice boat board: personal bests, positions, malformed data dropped, size capped", () => {
  const b = {};
  assert.deepEqual(L.recordRun(b, "a", "Alpha", 1200, 590, 1), { run: true, lap: true, entry: b.a });
  assert.equal(L.recordRun(b, "a", "Alpha", 1300, 640, 2).run, false);
  assert.equal(b.a.run, 1200);
  assert.equal(b.a.runs, 2);
  L.recordRun(b, "b", "Bravo", 1100, 560);
  assert.equal(L.runPosition(b, "b"), 1);
  assert.equal(L.runPosition(b, "a"), 2);
  assert.equal(L.runPosition(b, "zz"), 0);
  assert.equal(L.recordLap(b, "c", "Charlie", 500), true);
  assert.deepEqual(L.topRuns(b).map((e) => e.id), ["b", "a"], "lap-only entries are not on the run board");
  const parsed = L.parseBoard(JSON.stringify({ ...b, bad: { n: 5 }, worse: null, neg: { n: "x", run: -4, runs: "q" } }));
  assert.deepEqual(Object.keys(parsed).sort(), ["a", "b", "c", "neg"]);
  assert.equal(parsed.neg.run, undefined);
  assert.deepEqual(L.parseBoard("{not json"), {});
  assert.deepEqual(L.parseBoard(undefined), {});
  const big = {};
  for (let i = 0; i < L.BOARD_MAX + 20; i++) L.recordRun(big, `p${i}`, `P${i}`, 1000 + i, 500);
  assert.equal(Object.keys(big).length, L.BOARD_MAX);
  assert.ok(big.p0 && !big[`p${L.BOARD_MAX + 19}`], "the slowest are dropped");
});

test("ice boat: fmtTicks", () => {
  assert.equal(L.fmtTicks(0), "0:00.00");
  assert.equal(L.fmtTicks(20), "0:01.00");
  assert.equal(L.fmtTicks(1247), "1:02.35");
  assert.equal(L.fmtTicks(undefined), "-");
  assert.equal(L.fmtTicks(-1), "-");
});

// --- track build ------------------------------------------------------------
test("ice boat track: far from every other build, 8 sections covering the area", () => {
  const b = M.iceTrackBounds(C);
  const W = CONFIG.world;
  // every other area is at x >= -800 (BUILD plot -700..-501, AFK -300, lobby 0, FFA 1000, duels 2000+, practice 3000+)
  assert.ok(b.max.x < -1200, `track max x ${b.max.x}`);
  for (const k of Object.keys(W)) {
    const v = W[k];
    if (v && typeof v === "object" && typeof v.x === "number") assert.ok(v.x > b.max.x + 300, `${k} at x ${v.x} is too close`);
  }
  assert.ok(b.min.y > -60 && b.max.y < 300);
  const parts = M.iceTrackSections(C);
  assert.equal(parts.length, 8);
  let area = 0;
  for (const p of parts) area += (p.max.x - p.min.x + 1) * (p.max.z - p.min.z + 1);
  assert.equal(area, (b.max.x - b.min.x + 1) * (b.max.z - b.min.z + 1));
});

test("ice boat track: the loop never touches itself; features are where the rules say", () => {
  let worst = 1e9;
  for (const a of SEGS)
    for (const s of SEGS) {
      const gap = Math.min(Math.abs(a.i - s.i), SEGS.length - Math.abs(a.i - s.i));
      if (gap <= 1) continue;
      for (let t = 0; t <= a.len; t++) worst = Math.min(worst, L.distToSegment(a.a.x + a.d.x * t, a.a.z + a.d.z * t, s));
    }
  assert.ok(worst > L.WALL_HALF * 2 + 4, `closest non-adjacent segments ${worst.toFixed(1)}`);
  assert.ok(L.lapLength() > 600, "a long lap");
  for (const s of SEGS) {
    assert.ok(M.inIceArea({ x: s.a.x, z: s.a.z }, -8), `point ${s.i} inside the island with margin`);
    assert.equal(M.trackCell(Math.floor(s.mid.x), Math.floor(s.mid.z)), "road");
  }
});

test("ice boat track: plan sizes, sections add up, road / walls / boost / arch blocks", () => {
  const full = M.buildIceTrack(C);
  assert.ok(full.ops.length > 3000 && full.ops.length < 40000, `${full.ops.length} ops`);
  let n = 0;
  for (const p of M.iceTrackSections(C)) {
    const plan = M.buildIceTrack(C, p);
    n += plan.ops.length;
    for (const o of plan.ops) {
      // nothing leaks out of its section (sections build independently)
      assert.ok(o.a.x >= p.min.x && o.b.x <= p.max.x && o.a.z >= p.min.z && o.b.z <= p.max.z, `op outside section ${JSON.stringify(o)}`);
      assert.ok((o.b.x - o.a.x + 1) * (o.b.y - o.a.y + 1) * (o.b.z - o.a.z + 1) <= 32768, "one fill <= 32768");
    }
  }
  assert.ok(Math.abs(n - full.ops.length) < full.ops.length * 0.1);
  const ids = new Set(full.ops.map((o) => o.id ?? o.block));
  for (const id of ["minecraft:packed_ice", "minecraft:blue_ice", "minecraft:glass", "minecraft:water", "minecraft:sea_lantern", "minecraft:black_concrete", "minecraft:spruce_planks"]) assert.ok(ids.has(id), id);
  // the road surface at every gate is ice one below the road level, with 4 air above
  const T = C.y;
  for (const s of SEGS) {
    const col = M.columnOf(Math.floor(s.mid.x), Math.floor(s.mid.z), T);
    const at = (y) => col.find(([a, b]) => y >= a && y <= b)?.[2];
    assert.match(at(T - 1), /packed_ice|blue_ice/, `gate ${s.i}`);
    for (let y = T; y <= T + 3; y++) assert.equal(at(y), "minecraft:air", `gate ${s.i} headroom ${y}`);
  }
});

test("ice boat track: the grandstand spot stands on a block, with air above", () => {
  const sp = M.standsSpot(C);
  const col = M.columnOf(Math.floor(sp.pos.x - C.x), Math.floor(sp.pos.z - C.z), C.y);
  const at = (y) => col.find(([a, b]) => y >= a && y <= b)?.[2];
  assert.ok(at(sp.pos.y - 1) && at(sp.pos.y - 1) !== "minecraft:air", "floor");
  assert.equal(at(sp.pos.y), "minecraft:air");
  assert.equal(at(sp.pos.y + 1), "minecraft:air");
});

// --- integration ----------------------------------------------------------------
test("ice boat runtime (simulation): join, race, finish, shortcuts, falls, dismounts, exits, isolation", () => {
  const r = scenario("iceboat");
  assert.equal(r.errors, 0, r.firstError);
  assert.equal(r.joined, true);
  assert.equal(r.mode, "boat");
  assert.equal(r.inv.length, 3, "only the 3 race items");
  assert.equal(r.boats, 1);
  assert.equal(r.modeAfterOtherJoins, "boat", "FFA / duel queue / practice refused while racing");
  assert.equal(r.queueKit, null);
  assert.equal(r.hurtCancelled, true, "racers can't be hurt");
  assert.equal(r.hitByRacerCancelled, true, "racers can't hurt");
  assert.equal(r.foreignBoardCancelled, true, "nobody boards another player's boat");
  assert.equal(r.finishMsg, true);
  assert.ok(Math.abs(r.boardRun - r.expectedRunTicks) / r.expectedRunTicks < 0.1, `${r.boardRun} vs ${r.expectedRunTicks}`);
  assert.equal(r.shortcutRuns, 0, "a shortcut / infield cut never finishes a run");
  assert.equal(r.oldBoatGoneAfterFall, true);
  assert.equal(r.boatsAfterFall, 1);
  assert.equal(r.backOnTrack, true);
  assert.equal(r.newBoatAfterDismount, true);
  assert.equal(r.spectatorMode, "boat");
  assert.equal(r.spectatorBoats, 0);
  assert.equal(r.spectatorDropped, true, "a disconnect drops the record");
  assert.equal(r.modeAfterLeave, "lobby");
  assert.equal(r.boatsAfterLeave, 0, "no boat left behind");
  assert.equal(r.lobbyItemsBack, true);
  assert.equal(r.boatsAfterExternal, 0, "death / admin / recovery moves clean the boat up");
  assert.equal(r.recordAfterExternal, false);
  assert.equal(r.orphanModeFixed, "lobby", "the mode without a race self-heals");
  assert.equal(r.profileUnchanged, true, "Elo, kills, deaths, kits, layouts, clutch untouched");
});

test("ice boat runtime (simulation): an unbuilt track refuses and starts building", () => {
  const r = scenario("iceboat-unbuilt");
  assert.equal(r.errors, 0, r.firstError);
  assert.equal(r.modeUnbuilt, "lobby");
  assert.equal(r.buildingAfterJoin, true);
  assert.equal(r.msgUnbuilt, true);
});

test("ice boat wiring: lobby NPC + holo, menu, command, admin, guards, best times outside profiles", () => {
  const npc = LOBBY2_NPCS.find((n) => n.id === "iceboat");
  assert.ok(npc && npc.action === "iceboat");
  assert.ok(LOBBY2_HOLOS.iceboat);
  assert.match(src("ui.js"), /case "iceboat":\s*return iceBoatMenu\(player\)/);
  assert.match(src("commands.js"), /def\("iceboat"/);
  assert.match(src("commands.js"), /s\.mode === "boat"\) \{\s*leaveIceBoat/);
  assert.match(src("admin.js"), /s\.mode === "boat"\) leaveIceBoat/);
  assert.match(src("softlock.js"), /s\.mode === "boat"\) leaveIceBoat/);
  assert.match(src("ffa.js"), /s\.mode === "boat"\) return msg/);
  assert.match(src("practice.js"), /s\.mode === "boat"\) return msg/);
  assert.match(src("practice.js"), /s\.mode === "build"\) return msg/);
  assert.match(src("combat.js"), /vs\.mode === "boat" \|\| \(attacker && session\(attacker\)\.mode === "boat"\)/);
  assert.match(src("main.js"), /import "\.\/iceboat\.js"/);
  const ib = src("iceboat.js");
  assert.doesNotMatch(ib, /profileOf|save\(|\.elo|\.kills|\.deaths/, "never touches profile data");
  assert.match(ib, /iceboatpb/);
});
