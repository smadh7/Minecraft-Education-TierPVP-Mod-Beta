// Builds every map into a simulated voxel world and checks the result:
// spawn points stand on solid ground with 2 blocks of air, arenas are boxed in
// by barriers, and plans stay within their arena bounds.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Plan, splitBox } from "../packs/TierPVP_BP/scripts/builder.js";
import { MAPS, SUMO_MAP, PRACTICE_MAP, AFK_MAP, buildLobby, lobbyBounds } from "../packs/TierPVP_BP/scripts/maps.js";
import { DUEL_ARENAS, FFA_ARENAS, PRACTICE_ARENAS, AFK_ARENA, arenaBounds, innerBounds } from "../packs/TierPVP_BP/scripts/arenas.js";
import { CONFIG } from "../packs/TierPVP_BP/scripts/config.js";

function simulate(plan) {
  const world = new Map();
  for (const op of plan.allOps()) {
    const id = typeof op.block === "string" ? op.block : op.block.id;
    for (let x = op.a.x; x <= op.b.x; x++)
      for (let y = op.a.y; y <= op.b.y; y++)
        for (let z = op.a.z; z <= op.b.z; z++) {
          const k = `${x},${y},${z}`;
          if (id === "minecraft:air") world.delete(k);
          else world.set(k, id);
        }
  }
  return world;
}

const at = (w, x, y, z) => w.get(`${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`);

function checkSpawn(w, sp, label) {
  const { x, y, z } = sp.pos;
  const below = at(w, x, y - 1, z);
  assert.ok(below && below !== "minecraft:barrier", `${label}: no floor under spawn ${x},${y},${z} (got ${below})`);
  assert.equal(at(w, x, y, z), undefined, `${label}: feet blocked at ${x},${y},${z} by ${at(w, x, y, z)}`);
  assert.equal(at(w, x, y + 1, z), undefined, `${label}: head blocked at ${x},${y + 1},${z} by ${at(w, x, y + 1, z)}`);
}

for (const map of [...Object.values(MAPS), SUMO_MAP]) {
  for (const variant of /** @type {const} */ (["ffa", "duel"])) {
    if (map === SUMO_MAP && variant === "ffa") continue;
    test(`${map.name} (${variant}) builds with valid spawns`, () => {
      const arena = (variant === "ffa" ? FFA_ARENAS : DUEL_ARENAS).find((a) => a.mapId === map.id);
      const p = new Plan();
      map.build(p, arena.center, arena.radius, variant);
      assert.ok(p.ops.length > 10);
      const b = arenaBounds(arena);
      for (const op of p.allOps()) {
        assert.ok(op.a.x >= b.min.x && op.b.x <= b.max.x && op.a.z >= b.min.z && op.b.z <= b.max.z, `${map.id} op outside arena bounds`);
      }
      const w = simulate(p);
      const layout = map.layout(arena.center, arena.radius, variant);
      if (variant === "ffa") {
        assert.equal(layout.ffa.length, 8);
        layout.ffa.forEach((sp, i) => checkSpawn(w, sp, `${map.id} ffa spawn ${i}`));
      }
      layout.duel.forEach((sp, i) => checkSpawn(w, sp, `${map.id} duel spawn ${i}`));
      // Barrier ceiling above the centre.
      let ceiling = false;
      for (let y = arena.center.y + 1; y < arena.center.y + 40; y++) if (at(w, arena.center.x, y, arena.center.z) === "minecraft:barrier") ceiling = true;
      assert.ok(ceiling, "arena has a barrier ceiling");
    });
  }
}

/**
 * Flood-fill every cell reachable from the spawns, treating ONLY barrier
 * blocks as walls (decoration can be broken, exploded or walked through by
 * pearls/wind charges, barriers cannot). If the fill ever reaches a cell
 * outside the sealed inner box, players could escape -> fail.
 */
function assertSealed(w, arena, spawns, label) {
  const b = arenaBounds(arena);
  const inner = innerBounds(arena);
  const m = 3; // look a little beyond the build footprint
  const x0 = b.min.x - m, y0 = b.min.y - m, z0 = b.min.z - m;
  const sx = b.max.x - b.min.x + 1 + 2 * m, sy = b.max.y - b.min.y + 1 + 2 * m, sz = b.max.z - b.min.z + 1 + 2 * m;
  const idx = (x, y, z) => (x - x0) + sx * ((z - z0) + sz * (y - y0));
  const solid = new Uint8Array(sx * sy * sz);
  for (const [k, id] of w) {
    if (id !== "minecraft:barrier") continue;
    const [x, y, z] = k.split(",").map(Number);
    if (x < x0 || y < y0 || z < z0 || x >= x0 + sx || y >= y0 + sy || z >= z0 + sz) continue;
    solid[idx(x, y, z)] = 1;
  }
  const seen = new Uint8Array(sx * sy * sz);
  const stack = [];
  for (const sp of spawns) {
    const x = Math.floor(sp.pos.x), y = Math.floor(sp.pos.y), z = Math.floor(sp.pos.z);
    stack.push([x, y, z]);
    seen[idx(x, y, z)] = 1;
  }
  let reached = 0;
  while (stack.length) {
    const [x, y, z] = stack.pop();
    reached++;
    const outside = x < inner.min.x || x > inner.max.x || z < inner.min.z || z > inner.max.z || y < inner.min.y || y > inner.max.y;
    assert.ok(!outside, `${label}: air path escapes the barrier box at ${x},${y},${z}`);
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const nx = x + dx, ny = y + dy, nz = z + dz;
      if (nx < x0 || ny < y0 || nz < z0 || nx >= x0 + sx || ny >= y0 + sy || nz >= z0 + sz) {
        assert.fail(`${label}: flood reached the edge of the test volume at ${nx},${ny},${nz}`);
      }
      const i = idx(nx, ny, nz);
      if (seen[i] || solid[i]) continue;
      seen[i] = 1;
      stack.push([nx, ny, nz]);
    }
  }
  assert.ok(reached > 100, `${label}: flood fill too small (${reached})`);
  // The barrier shell itself must be complete and at least 2 thick on every side.
  for (const x of [inner.min.x - 1, inner.min.x - 2, inner.max.x + 1, inner.max.x + 2])
    for (let y = inner.min.y; y <= inner.max.y; y += 3)
      for (let z = inner.min.z; z <= inner.max.z; z += 3) assert.equal(w.get(`${x},${y},${z}`), "minecraft:barrier", `${label}: wall gap at ${x},${y},${z}`);
  for (const y of [inner.min.y - 1, inner.min.y - 2, inner.max.y + 1, inner.max.y + 2])
    for (let x = inner.min.x - 2; x <= inner.max.x + 2; x += 3)
      for (let z = inner.min.z - 2; z <= inner.max.z + 2; z += 3) assert.equal(w.get(`${x},${y},${z}`), "minecraft:barrier", `${label}: floor/ceiling gap at ${x},${y},${z}`);
}

const SEAL_CASES = [
  ...Object.values(MAPS).flatMap((map) => [
    { map, arena: FFA_ARENAS.find((a) => a.mapId === map.id), variant: "ffa" },
    { map, arena: DUEL_ARENAS.find((a) => a.mapId === map.id), variant: "duel" },
  ]),
  { map: SUMO_MAP, arena: DUEL_ARENAS.find((a) => a.mapId === "sumo"), variant: "duel" },
  { map: PRACTICE_MAP, arena: PRACTICE_ARENAS[0], variant: "practice" },
  { map: AFK_MAP, arena: AFK_ARENA, variant: "duel" },
];

for (const { map, arena, variant } of SEAL_CASES) {
  test(`${map.name} (${variant}) is fully sealed: no air path out of the barrier box`, () => {
    const p = new Plan();
    map.build(p, arena.center, arena.radius, variant);
    assert.equal(p.seals.length, 1, "exactly one sealed shell");
    const w = simulate(p);
    const layout = map.layout(arena.center, arena.radius, variant);
    assertSealed(w, arena, [...layout.ffa, ...layout.duel], `${map.id}/${variant}`);
    // Every op stays inside the arena footprint.
    const b = arenaBounds(arena);
    for (const op of p.allOps()) assert.ok(op.a.x >= b.min.x && op.b.x <= b.max.x && op.a.y >= b.min.y && op.b.y <= b.max.y && op.a.z >= b.min.z && op.b.z <= b.max.z, `${map.id} op outside bounds`);
  });
}

test("barriers are placed last, so decoration can never replace one", () => {
  for (const { map, arena, variant } of SEAL_CASES) {
    const p = new Plan();
    map.build(p, arena.center, arena.radius, variant);
    const ops = p.allOps();
    const firstSeal = ops.findIndex((o) => o.block === "minecraft:barrier" && p.seals[0].parts.some((s) => s.a === o.a));
    assert.ok(firstSeal >= p.ops.length, `${map.id}: seal ops must come after the plan`);
  }
});

test("AFK spawns are standable", () => {
  const p = new Plan();
  AFK_MAP.build(p, AFK_ARENA.center, AFK_ARENA.radius, "duel");
  const w = simulate(p);
  AFK_MAP.layout(AFK_ARENA.center, AFK_ARENA.radius).ffa.forEach((sp, i) => checkSpawn(w, sp, `afk spawn ${i}`));
});

test("arenas never overlap each other or the lobby", () => {
  const boxes = [...FFA_ARENAS, ...DUEL_ARENAS, ...PRACTICE_ARENAS, AFK_ARENA].map((a) => ({ id: a.id, ...arenaBounds(a) }));
  boxes.push({ id: "lobby", ...lobbyBounds(CONFIG.world.lobby) });
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const A = boxes[i],
        B = boxes[j];
      const overlap = A.min.x <= B.max.x && A.max.x >= B.min.x && A.min.z <= B.max.z && A.max.z >= B.min.z;
      assert.ok(!overlap, `${A.id} overlaps ${B.id}`);
    }
  assert.equal(DUEL_ARENAS.length, 7 * CONFIG.duels.slotsPerMap + CONFIG.duels.sumoSlots, "V2.9.1: 7 maps");
});

test("lobby builds and the spawn point is standable", () => {
  const p = buildLobby(CONFIG.world.lobby);
  const w = simulate(p);
  checkSpawn(w, { pos: CONFIG.world.lobbySpawn }, "lobby spawn");
});

test("splitBox respects the 32768 block fill limit and covers the volume", () => {
  const a = { x: 0, y: 0, z: 0 },
    b = { x: 99, y: 49, z: 99 };
  const pieces = splitBox(a, b);
  let vol = 0;
  for (const p of pieces) {
    const v = (p.b.x - p.a.x + 1) * (p.b.y - p.a.y + 1) * (p.b.z - p.a.z + 1);
    assert.ok(v <= 32768);
    vol += v;
  }
  assert.equal(vol, 100 * 50 * 100);
});
