// V2.2.1: a Trapper's lava is removed when their life ends, in every mode,
// for every way a life can end, without touching a living Trapper's traps.
// Drives the real kitrules.js through fireArenaExit against a fake world.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { world, system } from "@minecraft/server";
import { journalChange, trackTrapperBucket, trapperKeeps, keepLiquid, pendingLiquidCleanups, bucketTarget, trackFallingBlock } from "../packs/TierPVP_BP/scripts/kitrules.js";
import { fireArenaExit } from "../packs/TierPVP_BP/scripts/hooks.js";
import { FFA_ARENAS, DUEL_ARENAS, PRACTICE_ARENAS, arenaPlan } from "../packs/TierPVP_BP/scripts/arenas.js";
import { blueprintRegion, specId } from "../packs/TierPVP_BP/scripts/blueprint.js";
import { key } from "../packs/TierPVP_BP/scripts/util.js";

// ---------------------------------------------------------------- fake world
/** key -> {id, depth} ; missing = air */
let blocks = new Map();
let loaded = true;
const perm = (id, depth = 0) => ({ id, type: { id }, getAllStates: () => (id.includes("lava") || id.includes("water") ? { liquid_depth: depth } : {}), getState: (n) => (n === "liquid_depth" && (id.includes("lava") || id.includes("water")) ? depth : undefined) });
const put = (x, y, z, id, depth = 0) => blocks.set(key(x, y, z), { id, depth });
const typeAt = (x, y, z) => blocks.get(key(x, y, z))?.id ?? "minecraft:air";
const fakeBlock = (loc) => {
  const b = blocks.get(key(loc.x, loc.y, loc.z)) ?? { id: "minecraft:air", depth: 0 };
  return { typeId: b.id, x: loc.x, y: loc.y, z: loc.z, location: { x: loc.x, y: loc.y, z: loc.z }, permutation: perm(b.id, b.depth), isAir: b.id === "minecraft:air", isLiquid: /water|lava/.test(b.id) };
};
const fakeDim = {
  isChunkLoaded: () => loaded,
  getBlock: (loc) => (loaded ? fakeBlock(loc) : undefined),
  setBlockType: (loc, id) => (id === "minecraft:air" ? blocks.delete(key(loc.x, loc.y, loc.z)) : put(loc.x, loc.y, loc.z, id)),
  setBlockPermutation: (loc, p) => {
    const id = p.id ?? p.type?.id;
    if (id === "minecraft:air") blocks.delete(key(loc.x, loc.y, loc.z));
    else put(loc.x, loc.y, loc.z, id, p.getState?.("liquid_depth") ?? 0);
  },
  getBlocks: (vol, filter) => {
    if (!loaded) throw new Error("unloaded");
    const inc = new Set(filter.includeTypes);
    const out = [];
    for (const [k, b] of blocks) {
      if (!inc.has(b.id)) continue;
      const [x, y, z] = k.split(",").map(Number);
      if (x >= vol.a.x && x <= vol.b.x && y >= vol.a.y && y <= vol.b.y && z >= vol.a.z && z <= vol.b.z) out.push({ x, y, z });
    }
    return { getBlockLocationIterator: () => out[Symbol.iterator]() };
  },
  getEntities: () => [],
  runCommand: () => ({ successCount: 1 }),
};
world.getDimension = () => fakeDim;
beforeEach(() => {
  blocks = new Map();
  loaded = true;
});

/** Trapper empties a lava bucket at (x,y,z): journaled exactly like protection.js does. */
function placeLava(owner, arena, x, y, z, flow = true) {
  journalChange(owner, arena.id, { x, y, z }, perm("minecraft:air"));
  put(x, y, z, "minecraft:lava", 0);
  if (flow) {
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0]]) put(x + dx, y, z + dz, "minecraft:flowing_lava", Math.abs(dx) + Math.abs(dz));
  }
}
function lavaLeft(cx, cy, cz, r = 6) {
  let n = 0;
  for (let y = cy - 2; y <= cy + 2; y++) for (let z = cz - r; z <= cz + r; z++) for (let x = cx - r; x <= cx + r; x++) if (typeAt(x, y, z).includes("lava")) n++;
  return n;
}
let uid = 0;
const MODES = { FFA: FFA_ARENAS[0], Duels: DUEL_ARENAS[0], Practice: PRACTICE_ARENAS[0] };
// How each way of leaving reaches fireArenaExit (main.js / combat.js / lobby.js / ffa.js).
const REASONS = ["death", "leave" /* disconnect, combat log, forfeit by leaving */, "lobby" /* /spawn, leave the queue, forfeit to lobby */, "switch"];

// ------------------------------------------------------------------- tests
for (const [mode, arena] of Object.entries(MODES)) {
  for (const reason of REASONS) {
    test(`${mode}: a Trapper's lava (source + flow) is gone the moment their life ends (${reason})`, () => {
      const owner = `trap${uid++}`;
      const { x, z } = arena.center;
      const y = arena.floorY + 1;
      placeLava(owner, arena, x + 3, y, z + 3);
      assert.ok(lavaLeft(x + 3, y, z + 3) > 1);
      fireArenaExit({ playerId: owner, playerName: owner, arenaId: arena.id, kitId: "trapper", reason });
      assert.equal(lavaLeft(x + 3, y, z + 3), 0, "no lava left in the arena");
      assert.equal(trapperKeeps(key(x + 3, y, z + 3)), false);
    });
  }
}

test("the original bug: lava that landed somewhere else than the guessed cell is still removed", () => {
  const arena = FFA_ARENAS[0];
  const owner = `trap${uid++}`;
  const { x, z } = arena.center;
  const y = arena.floorY + 1;
  // Clicking a plant the guess doesn't know about: guess = the cell above it,
  // Bedrock really replaces the plant itself.
  put(x - 4, y, z - 4, "minecraft:short_dry_grass");
  const clicked = fakeBlock({ x: x - 4, y, z: z - 4 });
  const guess = bucketTarget(clicked, "Up");
  assert.deepEqual(guess, { x: x - 4, y: y + 1, z: z - 4 }, "the guess is wrong for this block");
  const queued = [];
  const run = system.run;
  system.run = (f) => queued.push(f); // the tracker checks after the placement
  try {
    journalChange(owner, arena.id, guess, perm("minecraft:air"));
    trackTrapperBucket(owner, arena.id, clicked.location);
  } finally {
    system.run = run;
  }
  put(x - 4, y, z - 4, "minecraft:lava", 0); // what Bedrock actually did
  for (const f of queued) f();
  assert.equal(trapperKeeps(key(x - 4, y, z - 4)), true, "the real lava cell is journaled (the sweeper won't eat a living Trapper's lava)");
  fireArenaExit({ playerId: owner, playerName: owner, arenaId: arena.id, kitId: "trapper", reason: "death" });
  assert.equal(typeAt(x - 4, y, z - 4), "minecraft:short_dry_grass", "lava gone, the plant is back");
  assert.equal(lavaLeft(x - 4, y, z - 4), 0);
});

test("lava from a bucket emptied in the same tick the Trapper died is undone at once", () => {
  const arena = FFA_ARENAS[0];
  const owner = `trap${uid++}`;
  const { x, z } = arena.center;
  const y = arena.floorY + 1;
  const queued = [];
  const run = system.run;
  system.run = (f) => queued.push(f);
  try {
    journalChange(owner, arena.id, { x: x + 9, y, z }, perm("minecraft:air"));
    trackTrapperBucket(owner, arena.id, { x: x + 9, y: y - 1, z });
  } finally {
    system.run = run;
  }
  fireArenaExit({ playerId: owner, playerName: owner, arenaId: arena.id, kitId: "trapper", reason: "death" });
  put(x + 9, y, z, "minecraft:lava", 0); // the liquid appears after the death
  for (const f of queued) f();
  assert.equal(typeAt(x + 9, y, z), "minecraft:air");
});

for (const [mode, arena] of Object.entries(MODES)) {
  test(`${mode}: another LIVING Trapper's lava, water and blocks next to it are never removed`, () => {
    const dead = `trap${uid++}`;
    const alive = `trap${uid++}`;
    const { x, z } = arena.center;
    const y = arena.floorY + 1;
    placeLava(dead, arena, x, y, z, false);
    put(x + 1, y, z, "minecraft:flowing_lava", 1);
    // The living Trapper's trap 3 blocks away: lava + its flow, water, a block.
    placeLava(alive, arena, x + 3, y, z + 1, false);
    put(x + 3, y, z + 2, "minecraft:flowing_lava", 1);
    journalChange(alive, arena.id, { x: x - 3, y, z }, perm("minecraft:air"));
    put(x - 3, y, z, "minecraft:water", 0);
    journalChange(alive, arena.id, { x: x - 2, y, z: z - 2 }, perm("minecraft:air"));
    put(x - 2, y, z - 2, "minecraft:sticky_piston");

    fireArenaExit({ playerId: dead, playerName: dead, arenaId: arena.id, kitId: "trapper", reason: "death" });
    assert.equal(typeAt(x, y, z), "minecraft:air", "the dead Trapper's lava source is gone");
    assert.equal(typeAt(x + 3, y, z + 1), "minecraft:lava", "living Trapper's lava kept");
    assert.equal(typeAt(x + 3, y, z + 2), "minecraft:flowing_lava", "living Trapper's lava flow kept");
    assert.equal(typeAt(x - 3, y, z), "minecraft:water", "living Trapper's water kept");
    assert.equal(typeAt(x - 2, y, z - 2), "minecraft:sticky_piston", "living Trapper's blocks kept");
    assert.equal(trapperKeeps(key(x + 3, y, z + 1)), true);

    // ...and when the second Trapper's life ends, their trap goes too.
    fireArenaExit({ playerId: alive, playerName: alive, arenaId: arena.id, kitId: "trapper", reason: "leave" });
    assert.equal(lavaLeft(x, y, z), 0);
    assert.equal(typeAt(x - 3, y, z), "minecraft:air");
    assert.equal(typeAt(x - 2, y, z - 2), "minecraft:air");
  });
}

test("a cell both Trappers changed: the dead one's lava there goes, the cell stays the living one's", () => {
  const arena = FFA_ARENAS[0];
  const a = `trap${uid++}`;
  const b = `trap${uid++}`;
  const { x, z } = arena.center;
  const y = arena.floorY + 2;
  journalChange(b, arena.id, { x: x + 6, y, z: z + 6 }, perm("minecraft:air")); // B built here first
  put(x + 6, y, z + 6, "minecraft:cobblestone");
  journalChange(a, arena.id, { x: x + 6, y, z: z + 6 }, perm("minecraft:cobblestone")); // A mined it + poured lava
  put(x + 6, y, z + 6, "minecraft:lava", 0);
  fireArenaExit({ playerId: a, playerName: a, arenaId: arena.id, kitId: "trapper", reason: "death" });
  assert.equal(typeAt(x + 6, y, z + 6), "minecraft:air", "A's lava removed");
  assert.equal(trapperKeeps(key(x + 6, y, z + 6)), true, "still B's cell (restored to the original when B's life ends)");
  fireArenaExit({ playerId: b, playerName: b, arenaId: arena.id, kitId: "trapper", reason: "death" });
  assert.equal(trapperKeeps(key(x + 6, y, z + 6)), false);
});

test("the map's own water (e.g. a pond) is never removed by the cleanup", () => {
  // Find a map that has water in its build plan.
  let found;
  for (const arena of [...FFA_ARENAS, ...DUEL_ARENAS, ...PRACTICE_ARENAS]) {
    const c = arena.center;
    const r = 30;
    const bp = blueprintRegion(arenaPlan(arena), { x: c.x - r, y: arena.floorY - 2, z: c.z - r }, { x: c.x + r, y: arena.floorY + 3, z: c.z + r });
    for (let yy = arena.floorY - 2; yy <= arena.floorY + 3 && !found; yy++)
      for (let zz = c.z - r; zz <= c.z + r && !found; zz++)
        for (let xx = c.x - r; xx <= c.x + r && !found; xx++) {
          const s = bp.at(xx, yy, zz);
          if (s !== undefined && specId(s) === "minecraft:water") found = { arena, x: xx, y: yy, z: zz };
        }
    if (found) break;
  }
  if (!found) return; // no map ships water: nothing to protect
  const owner = `trap${uid++}`;
  put(found.x, found.y, found.z, "minecraft:water", 0);
  placeLava(owner, found.arena, found.x + 2, found.y, found.z + 2, false);
  fireArenaExit({ playerId: owner, playerName: owner, arenaId: found.arena.id, kitId: "trapper", reason: "death" });
  assert.equal(typeAt(found.x, found.y, found.z), "minecraft:water", "pond kept");
  assert.equal(typeAt(found.x + 2, found.y, found.z + 2), "minecraft:air", "Trapper lava removed");
});

test("unloaded chunks: the cleanup is queued (and persisted), never dropped", () => {
  const arena = FFA_ARENAS[1] ?? FFA_ARENAS[0];
  const owner = `trap${uid++}`;
  const { x, z } = arena.center;
  journalChange(owner, arena.id, { x, y: arena.floorY + 1, z }, perm("minecraft:air"));
  const before = pendingLiquidCleanups();
  loaded = false;
  fireArenaExit({ playerId: owner, playerName: owner, arenaId: arena.id, kitId: "trapper", reason: "leave" });
  assert.equal(pendingLiquidCleanups(), before + 1);
  const src = readFileSync(new URL("../packs/TierPVP_BP/scripts/kitrules.js", import.meta.url), "utf8");
  assert.match(src, /l: liquidQueue/, "queued cleanups are saved for restarts");
  assert.match(src, /cleanLiquids\(job\)/, "and retried on the 5 s timer");
});

test("keepLiquid: exact owner check for sources, flow kept only below / beside a living Trapper", () => {
  const live = [{ x: 0, y: 10, z: 0, o: ["b"], l: "b" }];
  const liveAt = new Map([["0,10,0", live[0]]]);
  assert.equal(keepLiquid({ x: 0, y: 10, z: 0 }, true, "minecraft:lava", liveAt, live), true, "living Trapper's own lava");
  assert.equal(keepLiquid({ x: 1, y: 10, z: 0 }, true, "minecraft:lava", liveAt, live), false, "lava source next to it but not theirs");
  assert.equal(keepLiquid({ x: 1, y: 10, z: 0 }, true, "minecraft:water", liveAt, live), true, "water can form new sources next to live water");
  assert.equal(keepLiquid({ x: 5, y: 9, z: 5 }, false, "minecraft:flowing_lava", liveAt, live), true, "flow below / beside a live trap");
  assert.equal(keepLiquid({ x: 5, y: 11, z: 5 }, false, "minecraft:flowing_lava", liveAt, live), false, "flow above a live trap can't be theirs");
  assert.equal(keepLiquid({ x: 20, y: 10, z: 0 }, false, "minecraft:flowing_lava", liveAt, live), false, "flow far away");
  const shared = { x: 3, y: 10, z: 3, o: ["b"], l: "a" }; // a (dead) poured last
  assert.equal(keepLiquid({ x: 3, y: 10, z: 3 }, true, "minecraft:lava", new Map([["3,10,3", shared]]), []), false);
});

test("every way a life ends reaches the Trapper cleanup", () => {
  const read = (f) => readFileSync(new URL(`../packs/TierPVP_BP/scripts/${f}`, import.meta.url), "utf8");
  assert.match(read("combat.js"), /fireArenaExit\(\{[^}]*reason: "death"/, "death (all modes, incl. practice rounds)");
  assert.match(read("main.js"), /if \(s\.arenaId\) fireArenaExit\(\{[^}]*reason: "leave"/, "disconnect / combat log / forfeit by leaving");
  assert.match(read("lobby.js"), /fireArenaExit\(\{[^}]*reason: "lobby"/, "/spawn, forfeit, end of a duel");
  assert.match(read("ffa.js"), /fireArenaExit\(\{[^}]*reason: "switch"/, "switching FFA arena");
  const kr = read("kitrules.js");
  assert.match(kr, /onArenaExit\(\(e\) => \{\s*removePets\(e\.playerId\);\s*releaseTrapper\(e\.playerId, e\.arenaId\);/);
  assert.match(read("protection.js"), /trackTrapperBucket\(player\.id, arena\.id, ev\.block\.location\)/, "every Trapper bucket is tracked exactly");
});

// ------------------------------------------------------------------- V2.4 sand
test("V2.4: a Trapper's sand that FELL is removed where it landed when their life ends", () => {
  const arena = FFA_ARENAS[0];
  const owner = `sand${uid++}`;
  const { x, z } = arena.center;
  const y = arena.floorY + 4;
  put(x, y - 3, z, "minecraft:stone"); // the sand lands on this
  journalChange(owner, arena.id, { x, y, z }, perm("minecraft:air")); // protection.js: the placement
  put(x, y, z, "minecraft:sand");
  const timers = [];
  const orig = system.runTimeout;
  system.runTimeout = (fn, t) => (timers.push([t, fn]), timers.length);
  let col;
  try {
    col = trackFallingBlock(owner, arena.id, { x, y, z });
  } finally {
    system.runTimeout = orig;
  }
  assert.deepEqual(col.map((c) => c.y), [y - 1, y - 2, y - 3], "watched column stops at the first solid block");
  // gravity: the sand falls two blocks
  blocks.delete(key(x, y, z));
  put(x, y - 2, z, "minecraft:sand");
  for (const [, fn] of timers.sort((a, b) => a[0] - b[0])) fn();
  fireArenaExit({ playerId: owner, playerName: owner, arenaId: arena.id, kitId: "trapper", reason: "death" });
  assert.equal(typeAt(x, y - 2, z), "minecraft:air", "landed sand removed");
  assert.equal(typeAt(x, y, z), "minecraft:air");
  assert.equal(typeAt(x, y - 3, z), "minecraft:stone", "the map block below untouched");
});

test("V2.4: another living Trapper's cells are never touched by a dead Trapper's sand cleanup", () => {
  const arena = FFA_ARENAS[0];
  const dead = `sd${uid++}`;
  const alive = `sa${uid++}`;
  const { x, z } = arena.center;
  const y = arena.floorY + 2;
  journalChange(alive, arena.id, { x: x + 1, y, z }, perm("minecraft:air"));
  put(x + 1, y, z, "minecraft:netherrack");
  journalChange(dead, arena.id, { x, y, z }, perm("minecraft:air"));
  put(x, y, z, "minecraft:sand");
  fireArenaExit({ playerId: dead, playerName: dead, arenaId: arena.id, kitId: "trapper", reason: "leave" });
  assert.equal(typeAt(x, y, z), "minecraft:air");
  assert.equal(typeAt(x + 1, y, z), "minecraft:netherrack", "the living Trapper's block stays");
});
