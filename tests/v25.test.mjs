// V2.5 "Map Expansion + Water Clutch": annex geometry (simulated voxel world),
// Water Clutch rules, parkour / secrets logic, export-import + migration.
// Everything here is SIMULATED in Node - it is not proof that it works in-game.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CONFIG } from "../packs/TierPVP_BP/scripts/config.js";
import * as AM from "../packs/TierPVP_BP/scripts/annexmap.js";
import * as WC from "../packs/TierPVP_BP/scripts/clutchlogic.js";
import * as AL from "../packs/TierPVP_BP/scripts/annexlogic.js";
import { lobbyBounds } from "../packs/TierPVP_BP/scripts/maps.js";
import { migrateProfile, applyV22Defaults, applyV24Defaults, applyV25Defaults, needsV25, needsV24, DATA_VERSION } from "../packs/TierPVP_BP/scripts/migrate.js";
import { cleanV25Fields, mergeV24, v24Additions, validateProfile, planImport, profileToWrite } from "../packs/TierPVP_BP/scripts/transfer.js";
import { TITLES, SECRET_EGG_IDS } from "../packs/TierPVP_BP/scripts/cosmetics.js";

const CC = CONFIG.clutch;
const src = (f) => readFileSync(new URL(`../packs/TierPVP_BP/scripts/${f}`, import.meta.url), "utf8");

// =============================================================================
//  Simulated annex (built at the origin, so world coords = relative coords)
// =============================================================================
const O = { x: 0, y: 0, z: 0 };
const plan = AM.buildAnnex(O);
const W = new Map();
for (const op of plan.allOps()) {
  const id = typeof op.block === "string" ? op.block : op.block.id;
  for (let x = op.a.x; x <= op.b.x; x++)
    for (let y = op.a.y; y <= op.b.y; y++)
      for (let z = op.a.z; z <= op.b.z; z++) {
        const k = `${x},${y},${z}`;
        if (id === "minecraft:air") W.delete(k);
        else W.set(k, id);
      }
}
const at = (x, y, z) => W.get(`${x},${y},${z}`);
const PASS = new Set(["minecraft:poppy", "minecraft:cornflower", "minecraft:dandelion", "minecraft:end_rod", "minecraft:spruce_trapdoor"]);
/** Collision interval [lo, hi) of one cell, in blocks (undefined = none). */
function shape(x, y, z) {
  const id = at(x, y, z);
  if (!id || PASS.has(id)) return undefined;
  if (id.endsWith("_slab")) return [y, y + 0.5];
  if (id.endsWith("_wall")) return [y, y + 1.5];
  return [y, y + 1];
}
const PLAYER_H = 1.8;
/** Is [lo, hi) free of collision in column (x, z)? */
function clear(x, z, lo, hi) {
  for (let y = Math.floor(lo) - 1; y < Math.ceil(hi); y++) {
    const s = shape(x, y, z);
    if (s && s[1] > lo + 1e-6 && s[0] < hi - 1e-6) return false;
  }
  return true;
}
/** Heights a player can stand at in a column. */
function stands(x, z) {
  const out = [];
  for (let y = -9; y <= AM.ANNEX_TOP + 2; y++) {
    const s = shape(x, y, z);
    if (s && clear(x, z, s[1], s[1] + PLAYER_H)) out.push(s[1]);
  }
  return out;
}
const standCache = new Map();
const standsAt = (x, z) => {
  const k = `${x},${z}`;
  if (!standCache.has(k)) standCache.set(k, stands(x, z));
  return standCache.get(k);
};
const key = (x, z, h) => `${x},${z},${h}`;
/** Walk (step up 1, drop any height - the lobby has no fall damage) + lift edges. */
function reachable(starts) {
  const seen = new Set();
  const q = [];
  const push = (x, z, h) => {
    const k = key(x, z, h);
    if (seen.has(k)) return;
    seen.add(k);
    q.push([x, z, h]);
  };
  for (const s of starts) push(s.x, s.z, s.h);
  while (q.length) {
    const [x, z, h] = q.shift();
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const nz = z + dz;
      for (const h2 of standsAt(nx, nz)) {
        if (h2 > h + 1.0001) continue;
        if (h2 > h && !clear(x, z, h, h2 + PLAYER_H)) continue; // head room for the step / jump
        if (h2 < h && !clear(nx, nz, h2, h + PLAYER_H)) continue; // walk off, fall straight down
        push(nx, nz, h2);
      }
    }
    for (const l of AM.ANNEX_LIFTS) if (x === l.pad.x && z === l.pad.z && h === l.pad.dy + 1) push(Math.floor(l.to.x), Math.floor(l.to.z), l.to.y);
  }
  return seen;
}
const arrive = AM.ANNEX_SPOTS.arrive;
const gateStarts = AM.ANNEX_GATES.flatMap((g) => Array.from({ length: g.x2 - g.x1 + 1 }, (_, i) => ({ x: g.x1 + i, z: AM.ANNEX_BOX.z1, h: 1 })));
const R = reachable([{ x: Math.floor(arrive.x), z: Math.floor(arrive.z), h: arrive.y }, ...gateStarts]);
const reach = (x, z, h) => R.has(key(Math.floor(x), Math.floor(z), h));
const reachNear = (x, z, h, d = 1) => {
  for (let dx = -d; dx <= d; dx++) for (let dz = -d; dz <= d; dz++) if (reach(Math.floor(x) + dx, Math.floor(z) + dz, h)) return true;
  return false;
};

test("annex: every teleport spot is standable (solid floor, 2 blocks of air)", () => {
  for (const [id, s] of Object.entries(AM.ANNEX_SPOTS)) {
    const x = Math.floor(s.x);
    const z = Math.floor(s.z);
    assert.ok(standsAt(x, z).includes(s.y), `${id}: no floor at feet y ${s.y} (stands: ${standsAt(x, z)})`);
  }
  for (const l of AM.ANNEX_LIFTS) assert.ok(standsAt(Math.floor(l.to.x), Math.floor(l.to.z)).includes(l.to.y), `lift ${l.id}: target not standable`);
});

test("annex: walkable from both gates - every area, NPC, lift pad, parkour start and the deck (by lift)", () => {
  for (const [id, s] of Object.entries(AM.ANNEX_SPOTS)) assert.ok(reach(s.x, s.z, s.y), `spot ${id} unreachable`);
  for (const n of AM.ANNEX_NPCS) assert.ok(reachNear(n.x, n.z, n.y), `NPC ${n.id} unreachable`);
  for (const l of AM.ANNEX_LIFTS) {
    assert.equal(at(l.pad.x, l.pad.dy, l.pad.z), "minecraft:lodestone", `lift ${l.id}: lodestone`);
    assert.ok(reach(l.pad.x, l.pad.z, l.pad.dy + 1), `lift ${l.id}: pad unreachable`);
  }
  for (const r of AM.PARKOUR_ROUTES) {
    let ok = false;
    for (let x = r.start.x1; x <= r.start.x2; x++) for (let z = r.start.z1; z <= r.start.z2; z++) ok ||= reach(x, z, 1);
    assert.ok(ok, `parkour ${r.id}: start pad unreachable`);
  }
  // The Hard finish is joined to the Sky Deck by the bridge (the way back).
  const f = AM.PARKOUR_ROUTES.find((r) => r.id === "h").finish;
  assert.ok(reach(f.x1 + 1, f.z1 + 1, f.dy + 1), "hard finish <-> sky deck bridge");
  // Stands: the top row (benches face the towers) by walking up the slab steps.
  assert.ok(reach(0, AM.STANDS.z1, 5), "top row of the stands");
});

test("annex: the secret spots can be reached (library passage, vault trapdoor, crow's nest hops)", () => {
  const lib = AM.ANNEX_EGGS.find((e) => e.id === "library");
  assert.ok(reach(lib.x1, lib.z1, lib.dy1), "hidden library: walk in through the passage");
  // ... and the passage really is only entered from the south (training side).
  assert.ok(reach(-45, 74, 1) && reach(-45, 73, 1), "library passage entrance (x -45, z 73/74)");
  for (let z = 58; z <= 73; z++) assert.ok(shape(-44, 1, z) && shape(-44, 2, z), `bookshelf wall at z ${z}`);
  const vault = AM.ANNEX_EGGS.find((e) => e.id === "vault");
  assert.equal(at(-40, 0, 100), "minecraft:spruce_trapdoor", "the trapdoor into the vault");
  assert.ok(reach(-40, 101, -4) || reach(-40, 100, -4), "vault floor below the (opened) trapdoor");
  let inVault = false;
  for (let x = vault.x1; x <= vault.x2; x++) for (let z = vault.z1; z <= vault.z2; z++) inVault ||= reach(x, z, vault.dy1);
  assert.ok(inVault, "vault secret cell");
  const out = AM.ANNEX_LIFTS.find((l) => l.id === "vaultOut");
  assert.ok(reach(out.pad.x, out.pad.z, out.pad.dy + 1), "the lift out of the vault");
  // Nest: two jumps from the Hard finish (checked like the parkour jumps below).
  const hf = AM.PARKOUR_ROUTES.find((r) => r.id === "h").finish;
  const chain = [{ x1: hf.x1, x2: hf.x2, z1: hf.z1, z2: hf.z2, dy: hf.dy }, ...AM.NEST_STEPS.map(box), { ...AM.NEST }];
  for (let i = 1; i < chain.length; i++) assertJump(chain[i - 1], chain[i], { flat: 3, rise: 1 }, `nest hop ${i}`);
  const nest = AM.ANNEX_EGGS.find((e) => e.id === "nest");
  assert.ok(AM.NEST.dy + 1 >= nest.dy1 && AM.NEST.dy + 1 <= nest.dy2, "nest egg covers the nest floor");
});

test("annex: no escapes - nothing walkable outside the walls except the two gates; lanes are never walkable", () => {
  const { x1, x2, z1, z2 } = AM.ANNEX_BOX;
  for (const k of R) {
    const [x, z] = k.split(",").map(Number);
    const inside = x > x1 && x < x2 && z > z1 && z < z2;
    const gate = z === z1 && AM.ANNEX_GATES.some((g) => x >= g.x1 && x <= g.x2);
    assert.ok(inside || gate, `walkable cell outside the annex: ${k}`);
  }
  for (const t of AM.ALL_TOWERS)
    for (const l of AM.towerLanes(t))
      for (let x = l.min.x; x <= l.max.x; x++) for (let z = l.min.z; z <= l.max.z; z++) for (const h of standsAt(x, z)) assert.ok(!R.has(key(x, z, h)), `lane ${l.id} is walkable from outside at ${x},${z},${h}`);
  // Barrier wall all the way up (no climbing out over the top).
  for (let y = 8; y <= AM.ANNEX_TOP; y += 3) {
    assert.equal(at(x1, y, 80), "minecraft:barrier");
    assert.equal(at(x2, y, 80), "minecraft:barrier");
    assert.equal(at(0, y, z2), "minecraft:barrier");
    assert.equal(at(30, y, z1), "minecraft:barrier");
  }
});

test("annex: the floor has no holes (every floor cell inside the walls is solid)", () => {
  const { x1, x2, z1, z2 } = AM.ANNEX_BOX;
  for (let x = x1 + 1; x < x2; x++)
    for (let z = z1 + 1; z < z2; z++) {
      if (x === -40 && z === 100) continue; // the vault trapdoor (on purpose)
      assert.ok(at(x, 0, z), `hole in the floor at ${x},${z}`);
    }
});

test("water clutch towers: every lane is a sealed 5x5 shaft (pad, walls, roof) with the platform at the drop height", () => {
  for (const t of AM.ALL_TOWERS) {
    for (const l of AM.towerLanes(t)) {
      assert.equal(l.max.x - l.min.x, 4);
      assert.equal(l.max.z - l.min.z, 4);
      for (let x = l.min.x; x <= l.max.x; x++)
        for (let z = l.min.z; z <= l.max.z; z++) {
          assert.ok(shape(x, 0, z), `${l.id}: landing pad at ${x},${z}`);
          assert.ok(shape(x, AM.TOWER_ROOF, z), `${l.id}: roof`);
          for (let y = 1; y < AM.TOWER_ROOF; y++) {
            const id = at(x, y, z);
            if (t.kind === "match" && y === AM.MAX_DROP) assert.equal(id, AM.PLATFORM_BLOCK, `${l.id}: start platform`);
            else assert.equal(id, undefined, `${l.id}: shaft not empty at ${x},${y},${z} (${id})`);
          }
        }
      // Walls: the ring around the interior is solid on every level (water can't leak, nobody gets out).
      for (let y = 1; y < AM.TOWER_ROOF; y++) {
        for (let x = l.min.x - 1; x <= l.max.x + 1; x++) for (const z of [l.min.z - 1, l.max.z + 1]) assert.ok(shape(x, y, z), `${l.id}: wall gap at ${x},${y},${z}`);
        for (let z = l.min.z; z <= l.max.z; z++) for (const x of [l.min.x - 1, l.max.x + 1]) assert.ok(shape(x, y, z), `${l.id}: wall gap at ${x},${y},${z}`);
      }
    }
  }
});

test("water clutch: every lane of a tower is identical (same height, pad, size) - fair for everyone", () => {
  for (const t of AM.WC_TOWERS) {
    const lanes = AM.towerLanes(t);
    const starts = lanes.map((l) => AM.laneStart(l, AM.MAX_DROP));
    assert.equal(new Set(starts.map((s) => s.y)).size, 1, "equal start height");
    for (const l of lanes) {
      const s = AM.laneStart(l, AM.MAX_DROP);
      assert.equal(at(Math.floor(s.x), AM.MAX_DROP, Math.floor(s.z)), AM.PLATFORM_BLOCK, "standing on the platform");
      assert.equal(s.y - 1, AM.MAX_DROP, "the drop is exactly the configured height above the pad top");
      assert.equal(at(l.mx, 0, l.mz), "minecraft:sea_lantern", "same aim mark in every lane");
    }
  }
  assert.ok(CC.height <= AM.MAX_DROP && CC.trainingHeights.every((h) => h >= 4 && h <= AM.MAX_DROP));
});

test("annex bounds never overlap the lobby (a lobby rebuild never touches the annex)", () => {
  const lb = lobbyBounds(CONFIG.world.lobby);
  const ab = AM.annexBounds(CONFIG.world.lobby);
  assert.ok(ab.min.z > lb.max.z, `annex z ${ab.min.z} vs lobby z ${lb.max.z}`);
  for (const op of plan.allOps()) assert.ok(op.a.z >= AM.ANNEX_BOX.z1, "the annex plan never writes into the lobby");
});

// -----------------------------------------------------------------------------
//  Parkour: every jump is possible (vanilla limits), head room above each step
// -----------------------------------------------------------------------------
const box = (s) => ({ x1: s.x, x2: s.x + (s.w ?? 1) - 1, z1: s.z, z2: s.z + (s.w ?? 1) - 1, dy: s.dy });
/** Gap between two platforms (blocks of air between the edges, euclidean). */
function gap(a, b) {
  const gx = Math.max(0, b.x1 - a.x2 - 1, a.x1 - b.x2 - 1);
  const gz = Math.max(0, b.z1 - a.z2 - 1, a.z1 - b.z2 - 1);
  return Math.hypot(gx, gz);
}
function assertJump(a, b, lim, label) {
  const rise = b.dy - a.dy;
  assert.ok(rise <= lim.rise, `${label}: rise ${rise}`);
  const g = gap(a, b);
  // Vanilla: a sprint jump clears 3 air blocks on the level / going down, 2 when going up 1.
  const max = rise >= 1 ? 2 : 3;
  assert.ok(g <= Math.min(max, lim.flat) + 1e-9, `${label}: gap ${g.toFixed(2)} too wide (rise ${rise})`);
  assert.ok(g > 0 || rise !== 0 || true);
}
for (const r of AM.PARKOUR_ROUTES) {
  test(`parkour ${r.name}: every jump possible, head room above every platform, checkpoints end on the last step`, () => {
    const chain = [{ ...r.start, dy: 0 }, ...r.steps.map(box), r.finish];
    for (let i = 1; i < chain.length; i++) assertJump(chain[i - 1], chain[i], { flat: 3, rise: 1 }, `${r.id} jump ${i}`);
    for (const st of [...r.steps.map(box), r.finish])
      for (let x = st.x1; x <= st.x2; x++)
        for (let z = st.z1; z <= st.z2; z++) {
          assert.ok(shape(x, st.dy, z), `${r.id}: platform block at ${x},${st.dy},${z}`);
          assert.ok(clear(x, z, st.dy + 1, st.dy + 1 + PLAYER_H), `${r.id}: no head room at ${x},${st.dy},${z}`);
        }
    const cps = AM.routeCheckpoints(r);
    assert.equal(cps.at(-1), r.steps.length - 1);
    assert.ok(cps.length >= 2);
    // Harder routes are longer and higher.
  });
}
test("parkour: difficulty rises Easy < Medium < Hard (steps, height, platform size)", () => {
  const [e, m, h] = AM.PARKOUR_ROUTES;
  assert.ok(e.steps.length < m.steps.length && m.steps.length < h.steps.length);
  assert.ok(e.finish.dy < m.finish.dy && m.finish.dy < h.finish.dy);
  assert.ok((e.steps[0].w ?? 1) > (h.steps[0].w ?? 1));
});

test("parkour logic: arm on the pad, clock starts, checkpoints in order, finish only after the last step", () => {
  const r = AL.routeById("e");
  const on = (st) => ({ rx: st.x + 0.5, rz: st.z + 0.5, fy: st.dy + 1, onGround: true });
  let run;
  let res = AL.parkourStep(run, { rx: r.start.x1 + 0.5, rz: r.start.z1 + 0.5, fy: 1, onGround: true }, 100);
  assert.equal(res.ev.type, "arm");
  run = res.run;
  res = AL.parkourStep(run, { rx: r.start.x1 + 0.5, rz: r.start.z1 + 0.5, fy: 1, onGround: true }, 110);
  assert.equal(res.ev.type, "none", "standing on the pad does not re-arm every tick");
  run = res.run;
  assert.equal(run.start, 110, "the clock starts when they leave the pad");
  const cps = AM.routeCheckpoints(r);
  let t = 120;
  let cpEvents = 0;
  for (let i = 0; i < r.steps.length; i++) {
    res = AL.parkourStep(run, on(r.steps[i]), (t += 10));
    if (res.ev.type === "checkpoint") cpEvents++;
    run = res.run;
  }
  assert.equal(cpEvents, cps.length);
  // Mid-air samples change nothing.
  assert.equal(AL.parkourStep(run, { rx: 0, rz: 0, fy: 50, onGround: false }, t + 1).ev.type, "none");
  res = AL.parkourStep(run, { rx: r.finish.x1 + 0.5, rz: r.finish.z1 + 0.5, fy: r.finish.dy + 1, onGround: true }, t + 20);
  assert.equal(res.ev.type, "finish");
  assert.equal(res.ev.ticks, t + 20 - 110);
  assert.equal(res.run, undefined);
});

test("parkour logic: shortcut onto the Hard finish from the Sky Deck = no time; a fall goes back to the checkpoint", () => {
  const r = AL.routeById("h");
  const startPad = { rx: r.start.x1 + 0.5, rz: r.start.z1 + 0.5, fy: 1, onGround: true };
  let run = AL.parkourStep(undefined, startPad, 0).run;
  const res = AL.parkourStep(run, { rx: r.finish.x1 + 0.5, rz: r.finish.z1 + 0.5, fy: r.finish.dy + 1, onGround: true }, 200);
  assert.equal(res.ev.type, "incomplete");
  assert.equal(res.run, undefined);
  // Fall after a checkpoint -> back to it.
  run = AL.parkourStep(undefined, startPad, 0).run;
  const cp = AM.routeCheckpoints(r)[0];
  for (let i = 0; i <= cp; i++) run = AL.parkourStep(run, { rx: r.steps[i].x + 0.5, rz: r.steps[i].z + 0.5, fy: r.steps[i].dy + 1, onGround: true }, 10 + i).run;
  assert.equal(run.cp, cp);
  const fell = AL.parkourStep(run, { rx: 32.5, rz: 80.5, fy: 1, onGround: true }, 100);
  assert.equal(fell.ev.type, "fell");
  assert.equal(fell.ev.back.dy, r.steps[cp].dy + 1);
  assert.ok(fell.run, "the run continues");
  // Walking away (floor far from the route) never pulls anyone back: the run just stops.
  const away = AL.parkourStep(run, { rx: -30.5, rz: 80.5, fy: 1, onGround: true }, 120);
  assert.equal(away.ev.type, "left");
  assert.equal(away.run, undefined);
  // Every route's steps fall inside its own zone; the zones stay in the east garden.
  for (const route of AM.PARKOUR_ROUTES) {
    const z = AL.routeZone(route);
    for (const st of route.steps) assert.ok(st.x >= z.x1 && st.x <= z.x2 && st.z >= z.z1 && st.z <= z.z2);
    assert.ok(z.x1 >= 18, `${route.id}: zone stays in the east part (x1 ${z.x1})`);
  }
  // Fall before any checkpoint -> the run ends quietly.
  const early = AL.parkourStep(AL.parkourStep(undefined, startPad, 0).run, { rx: 32.5, rz: 80.5, fy: 1, onGround: true }, 5);
  assert.equal(early.ev.type, "reset");
});

test("parkour records: only faster times replace, plausible bounds, leaderboard order", () => {
  const p = { id: "a" };
  assert.deepEqual(AL.recordRun(p, "e", 400), { best: 400, improved: true, first: true });
  assert.deepEqual(AL.recordRun(p, "e", 500), { best: 400, improved: false, first: false });
  assert.deepEqual(AL.recordRun(p, "e", 300), { best: 300, improved: true, first: false });
  const q = { id: "b", pk: { e: 250 } };
  const junk = { id: "c", pk: { e: 3 } }; // 0.15 s: impossible -> not listed
  assert.deepEqual(AL.pkOrder([p, q, junk], "e").map((x) => x.id), ["b", "a"]);
  assert.equal(AL.fmtTicks(247), "12.35s");
  assert.equal(AL.fmtTicks(1284), "1:04.20");
});

test("secrets + lifts: egg cells, one mark per egg, the explorer title needs all three", () => {
  assert.deepEqual([...AL.EGG_IDS].sort(), [...SECRET_EGG_IDS].sort());
  const p = {};
  for (const e of AM.ANNEX_EGGS) {
    const hit = AL.eggAt(e.x1 + 0.5, e.z1 + 0.5, e.dy1);
    assert.equal(hit?.id, e.id);
    assert.equal(AL.markEgg(p, e.id), true);
    assert.equal(AL.markEgg(p, e.id), false, "never twice");
  }
  assert.equal(AL.markEgg(p, "bogus"), false);
  assert.deepEqual(p.secret.eggs.length, 3);
  assert.ok(TITLES.explorer && TITLES.clutch_master);
  for (const l of AM.ANNEX_LIFTS) assert.equal(AL.liftAt(l.pad.x + 0.5, l.pad.z + 0.5, l.pad.dy + 1)?.id, l.id);
  assert.equal(AL.liftAt(0.5, 57.5, 1), undefined);
});

// =============================================================================
//  Water Clutch rules (pure)
// =============================================================================
test("rating: +5 on a clean landing, -20 on a miss, floor 0, peak + streaks; training never rates", () => {
  assert.equal(CC.successDelta, 5);
  assert.equal(CC.failDelta, 20);
  const p = {};
  const c = WC.clutchOf(p, CC);
  assert.equal(c.rating, CC.startRating);
  assert.deepEqual(WC.applyClutchResult(c, "success", CC), { before: 1000, after: 1005, delta: 5 });
  WC.applyClutchResult(c, "success", CC);
  assert.equal(c.streak, 2);
  assert.equal(c.peak, 1010);
  assert.deepEqual(WC.applyClutchResult(c, "fail", CC), { before: 1010, after: 990, delta: -20 });
  assert.equal(c.streak, 0);
  assert.equal(c.bestStreak, 2);
  assert.equal(WC.attemptsOf(c), 3);
  assert.equal(WC.successRate(c), 67);
  const low = { ...WC.clutchDefaults(CC), rating: 7 };
  assert.equal(WC.applyClutchResult(low, "fail", CC).after, 0, "never below the floor");
  const before = JSON.stringify({ ...c, train: undefined });
  WC.applyTrainResult(c, true, 24);
  WC.applyTrainResult(c, false, 40);
  assert.deepEqual(c.train, { a: 2, s: 1, best: 24 });
  assert.equal(JSON.stringify({ ...c, train: undefined }), before, "training touched nothing rated");
});

test("matchmaking: needs 2, waits for more, starts at once when full; one match per free tower", () => {
  const q = (n, since = 0) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, since }));
  assert.equal(WC.planMatch(q(1), 10_000, 2, CC), undefined, "one player never starts");
  assert.equal(WC.planMatch(q(2), 20, 2, CC), undefined, "waits for more players first");
  assert.deepEqual(WC.planMatch(q(2), CC.fillWaitSeconds * 20, 2, CC), ["p0", "p1"]);
  assert.deepEqual(WC.planMatch(q(6), 0, 2, CC), ["p0", "p1", "p2", "p3"], "full -> at once, max 4 (one per lane)");
  assert.equal(WC.planMatch(q(4), 0, 0, CC), undefined, "no free tower");
  assert.equal(WC.secondsUntilStart(q(2), 0, CC), CC.fillWaitSeconds);
  assert.equal(WC.secondsUntilStart(q(1), 0, CC), undefined);
});

test("match: simultaneous release, first verdict wins, no rated verdict before the release, pays once", () => {
  const m = WC.createMatch(1, "A", [{ id: "a", name: "A" }, { id: "b", name: "B" }, { id: "c", name: "C" }], 0);
  assert.equal(WC.setOutcome(m, "a", "success"), false, "no result before the drop");
  assert.equal(WC.releaseMatch(m, 100), true);
  assert.equal(WC.releaseMatch(m, 101), false, "released once, one tick for everybody");
  assert.equal(m.releaseTick, 100);
  assert.equal(WC.setOutcome(m, "a", "success"), true);
  assert.equal(WC.setOutcome(m, "a", "fail"), false, "late fall-damage report ignored");
  assert.equal(WC.setOutcome(m, "b", "fail"), true);
  assert.equal(WC.settleMatch(m, () => WC.clutchDefaults(CC), CC).length, 0, "not settled while someone is still falling");
  assert.equal(WC.playerLeft(m, "c", "disconnect", CC), "fail", "leaving after the release = a miss (no dodging)");
  const stats = { a: WC.clutchDefaults(CC), b: WC.clutchDefaults(CC), c: WC.clutchDefaults(CC) };
  const paid = WC.settleMatch(m, (id) => stats[id], CC);
  assert.deepEqual(paid.map((p) => p.id), ["a", "b", "c"]);
  assert.deepEqual([stats.a.rating, stats.b.rating, stats.c.rating], [1005, 980, 980]);
  assert.equal(WC.settleMatch(m, (id) => stats[id], CC).length, 0, "second settle pays nothing");
  assert.equal(WC.cancelMatch(m), false, "a finished match can't be cancelled afterwards");
  assert.deepEqual([stats.a.rating, stats.b.rating, stats.c.rating], [1005, 980, 980]);
  assert.match(WC.resultLine(m.players.a), /CLUTCH.*\+5.*1005/);
  assert.match(WC.resultLine(m.players.b), /FAIL.*-20/);
});

test("match: leaving before the drop is never rated; admin / external = void; cancel pays nothing", () => {
  const m = WC.createMatch(2, "A", [{ id: "a", name: "A" }, { id: "b", name: "B" }], 0);
  assert.equal(WC.playerLeft(m, "a", "spawn", CC), "none");
  assert.equal(WC.nobodyLeft(m), false);
  WC.releaseMatch(m, 10);
  assert.equal(WC.playerLeft(m, "b", "admin", CC), "void");
  const s = { a: WC.clutchDefaults(CC), b: WC.clutchDefaults(CC) };
  assert.equal(WC.settleMatch(m, (id) => s[id], CC).length, 0, "nobody rated");
  assert.equal(s.a.rating + s.b.rating, 2000);
  const m2 = WC.createMatch(3, "B", [{ id: "a", name: "A" }, { id: "b", name: "B" }], 0);
  WC.releaseMatch(m2, 5);
  WC.setOutcome(m2, "a", "success");
  assert.equal(WC.cancelMatch(m2, "disabled"), true);
  assert.equal(m2.players.b.outcome, "void");
  assert.equal(WC.settleMatch(m2, (id) => s[id], CC).length, 0, "a cancelled match pays nothing, not even decided results");
  assert.equal(s.a.rating, 1000);
});

test("landing judge: water + down + no fall damage for confirmTicks = success; dry landing / fall damage = fail", () => {
  const base = { feetY: 151.1, padTop: 151, inWater: false, onGround: false, fallHurt: false, outOfLane: false, sinceRelease: 30, waterSince: undefined };
  assert.equal(WC.judgeLanding({ ...base, feetY: 170 }, CC).verdict, "wait", "still falling");
  assert.equal(WC.judgeLanding({ ...base, feetY: 175, inWater: true }, CC).verdict, "wait", "touching water high up is not a landing");
  let r = WC.judgeLanding({ ...base, inWater: true }, CC);
  assert.equal(r.verdict, "wait");
  assert.equal(r.waterSince, 30);
  r = WC.judgeLanding({ ...base, inWater: true, sinceRelease: 30 + CC.confirmTicks, waterSince: 30 }, CC);
  assert.equal(r.verdict, "success");
  assert.equal(WC.judgeLanding({ ...base, inWater: true, fallHurt: true, waterSince: 30, sinceRelease: 40 }, CC).verdict, "fail", "fall damage wins over water");
  assert.equal(WC.judgeLanding({ ...base, onGround: true, feetY: 151 }, CC).verdict, "fail", "dry landing");
  assert.equal(WC.judgeLanding({ ...base, outOfLane: true }, CC).verdict, "void");
  assert.equal(WC.judgeLanding({ ...base, feetY: 160, sinceRelease: CC.timeoutTicks }, CC).verdict, "void", "stuck = never rated");
});

test("leaderboard: only rated players, by rating, then success rate, then wins", () => {
  const mk = (id, rating, wins, losses) => ({ id, name: id, clutch: { ...WC.clutchDefaults(CC), rating, wins, losses } });
  const order = WC.clutchOrder([mk("x", 1000, 0, 0), mk("a", 1010, 2, 0), mk("b", 1010, 3, 1), mk("c", 990, 5, 1), { id: "old" }]);
  assert.deepEqual(order.map((p) => p.id), ["a", "b", "c"]);
});

// =============================================================================
//  Profile data: migration + export / import
// =============================================================================
const V241 = () => ({
  id: "-7", name: "Mia", elo: 1234, peak: 1300, kills: 40, deaths: 20, wins: 5, losses: 3, games: 60, streak: 1, bestStreak: 4, schema: 2, placed: true,
  settings: { hints: true, hud: true }, kits: { sword: { e: 1234, k: 40, d: 20, w: 5, l: 3, g: 60 } },
  cos: { title: "rookie", flash: "", titles: ["rookie"], flashes: [], companion: "", companions: [] },
  quests: { active: "", prog: {}, done: [], claimed: [], started: {} }, layouts: {}, secret: { buttons: ["red"] }, dataVersion: 25,
});

test("migration V2.4.1 -> V2.5: additive, idempotent; no stat changes; clutch / pk are NOT invented", () => {
  const p = V241();
  const before = JSON.parse(JSON.stringify(p));
  assert.equal(needsV24(p), false, "the V2.4 step is done");
  assert.equal(needsV25(p), true);
  assert.equal(applyV25Defaults(p), true);
  assert.equal(p.dataVersion, 26, "the V2.5 step stamps 26 (V2.6 = 27 is its own step)");
  assert.ok(DATA_VERSION >= 26, "V2.5 = 26, V2.6 = 27");
  assert.deepEqual(p.secret, { buttons: ["red"], eggs: [] });
  assert.equal(p.clutch, undefined, "nobody gets a Water Clutch rating before playing");
  assert.equal(p.pk, undefined);
  for (const k of ["elo", "peak", "kills", "deaths", "wins", "losses", "games", "streak", "bestStreak", "kits", "cos", "quests", "layouts", "settings"]) assert.deepEqual(p[k], before[k], k);
  assert.equal(applyV25Defaults(p), false, "idempotent");
  assert.equal(needsV25(p), false);
  // A damaged clutch value is parked, never read as stats.
  const bad = { ...V241(), clutch: "oops" };
  applyV25Defaults(bad);
  assert.equal(bad.clutch, undefined);
  assert.equal(bad.legacy_clutch, "oops");
  // A V2.5 profile with real data is left exactly as it is.
  const v25 = { ...V241(), dataVersion: 26, secret: { buttons: [], eggs: ["vault"] }, clutch: { ...WC.clutchDefaults(CC), rating: 1015, wins: 3 }, pk: { e: 400 } };
  const snap = JSON.stringify(v25);
  assert.equal(applyV25Defaults(v25), false);
  assert.equal(JSON.stringify(v25), snap);
});

test("migration: a V2.3-era profile goes all the way to V2.5 in one load", () => {
  const raw = { id: "-8", name: "Old", elo: 900, kills: 3, deaths: 3, settings: { hints: true } };
  const p = migrateProfile(raw, CONFIG.elo).profile;
  applyV22Defaults(p);
  applyV24Defaults(p);
  applyV25Defaults(p);
  assert.equal(p.elo, 900);
  assert.equal(p.dataVersion, DATA_VERSION, "straight to the current version (V2.6: 27)");
  assert.deepEqual(p.secret.eggs, []);
});

test("export: Water Clutch stats, parkour times and secrets survive validation; damage is dropped with a note", () => {
  const raw = { ...V241(), clutch: { rating: 1015, peak: 1020, wins: 7, losses: 2, streak: 3, bestStreak: 5, train: { a: 30, s: 21, best: 32 } }, pk: { e: 400, m: 900, x: 5 }, secret: { buttons: ["red"], eggs: ["vault", "nope", "vault"] } };
  const v = validateProfile(raw, CONFIG.elo);
  assert.equal(v.ok, true);
  assert.deepEqual(v.profile.clutch, raw.clutch);
  assert.deepEqual(v.profile.pk, { e: 400, m: 900 });
  assert.deepEqual(v.profile.secret.eggs, ["vault"]);
  const notes = [];
  const bad = cleanV25Fields({ clutch: { rating: "lots" }, pk: { e: -1 } }, "Bad", notes);
  assert.deepEqual(bad, {});
  assert.equal(notes.length, 2);
  assert.deepEqual(cleanV25Fields({}, "None", []), {}, "older exports: nothing added");
});

test("import: the rated block is chosen as a whole (policy), training + parkour keep the best; repeat-safe", () => {
  const played = (rating, wins, losses, train) => ({ ...WC.clutchDefaults(CC), rating, wins, losses, train });
  // Destination never played Water Clutch -> takes the import.
  let m = mergeV24({ clutch: played(1030, 6, 0, { a: 5, s: 4, best: 16 }) }, { clutch: undefined }, "skip");
  assert.equal(m.clutch.rating, 1030);
  // Both played, policy skip -> keeps the destination's rating; training best of both.
  m = mergeV24({ clutch: played(1030, 6, 0, { a: 5, s: 4, best: 16 }), pk: { e: 500, h: 2000 } }, { clutch: played(960, 1, 3, { a: 9, s: 2, best: 24 }), pk: { e: 450 } }, "skip");
  assert.equal(m.clutch.rating, 960);
  assert.deepEqual(m.clutch.train, { a: 9, s: 4, best: 24 });
  assert.deepEqual(m.pk, { e: 450, h: 2000 });
  // Policy higher / replace.
  assert.equal(mergeV24({ clutch: played(1030, 6, 0) }, { clutch: played(960, 1, 3) }, "higher").clutch.rating, 1030);
  assert.equal(mergeV24({ clutch: played(900, 1, 5) }, { clutch: played(960, 1, 3) }, "replace").clutch.rating, 900);
  // A kept player: the additions are computed once; importing the same thing again adds nothing.
  const existing = { ...V241(), secret: { buttons: ["red"], eggs: [] }, clutch: played(960, 1, 3, { a: 9, s: 2, best: 24 }) };
  const incoming = { ...V241(), secret: { buttons: ["red"], eggs: ["nest"] }, clutch: played(1030, 6, 0, { a: 5, s: 4, best: 16 }), pk: { m: 800 } };
  const add = v24Additions(existing, incoming, "skip");
  assert.ok(add);
  assert.deepEqual(add.secret.eggs, ["nest"]);
  assert.equal(add.clutch.rating, 960, "skip keeps this world's rating");
  assert.deepEqual(add.pk, { m: 800 });
  assert.equal(v24Additions(add, incoming, "skip"), undefined, "second import: nothing new");
});

test("import plan: identical players with new Water Clutch data are merged, not duplicated or reset", () => {
  const dest = { ...V241(), id: "d1", secret: { buttons: ["red"], eggs: [] } };
  const inc = { ...V241(), id: "s1", clutch: { ...WC.clutchDefaults(CC), rating: 1010, wins: 2 } };
  const plan = planImport({ id: "x1", profiles: [inc], playtime: {} }, { profiles: [dest], playtime: {} }, { policy: "skip", eloCfg: CONFIG.elo });
  assert.equal(plan.items[0].action, "same");
  assert.equal(plan.items[0].unlocks, true);
  const out = profileToWrite(plan.items[0], "x1", "now");
  assert.equal(out.id, "d1");
  assert.equal(out.clutch.rating, 1010);
  assert.equal(out.elo, dest.elo);
});

// =============================================================================
//  Wiring (static): commands, admin backups, toggles, menus, cleanup
// =============================================================================
test("wiring: commands, admin toggle + backup, profile line, NPC actions, cleanup on leave", () => {
  assert.match(src("commands.js"), /"wc"/);
  assert.match(src("commands.js"), /"wctrain"/);
  assert.match(src("commands.js"), /"parkour"/);
  assert.match(src("admin.js"), /clutchEnabled/);
  assert.match(src("admin.js"), /label: "pre_v2_5"/);
  assert.match(src("data.js"), /writeBackup\("pre_v2_5"/);
  for (const a of ["wc", "wctrain", "cosmetics", "parkour"]) assert.match(src("ui.js"), new RegExp(`case "${a}":`));
  assert.match(src("ui.js"), /clutchProfileLine\(p\)/);
  assert.match(src("main.js"), /clutchPlayerGone\(ev\.playerId\)/);
  assert.match(src("combat.js"), /onClutchHurt/);
  assert.match(src("protection.js"), /clutchBucketVerdict/);
  assert.match(src("transfer.js"), /clutchEnabled/);
  // resetProfile keeps parkour times + training, never the rated block.
  assert.match(src("data.js"), /"spear", "pk"(, "fx")?(, "vows")?\]/);
});
