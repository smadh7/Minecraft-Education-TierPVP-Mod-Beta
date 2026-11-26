// Builds every map into a simulated voxel world and checks the result:
// spawn points stand on solid ground with 2 blocks of air, arenas are boxed in
// by barriers, and plans stay within their arena bounds.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Plan, splitBox } from "../packs/TierPVP_BP/scripts/builder.js";
import { MAPS, SUMO_MAP, buildLobby, lobbyBounds } from "../packs/TierPVP_BP/scripts/maps.js";
import { DUEL_ARENAS, FFA_ARENAS, arenaBounds } from "../packs/TierPVP_BP/scripts/arenas.js";
import { CONFIG } from "../packs/TierPVP_BP/scripts/config.js";

function simulate(plan) {
  const world = new Map();
  for (const op of plan.ops) {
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
      for (const op of p.ops) {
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

test("arenas never overlap each other or the lobby", () => {
  const boxes = [...FFA_ARENAS, ...DUEL_ARENAS].map((a) => ({ id: a.id, ...arenaBounds(a) }));
  boxes.push({ id: "lobby", ...lobbyBounds(CONFIG.world.lobby) });
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const A = boxes[i],
        B = boxes[j];
      const overlap = A.min.x <= B.max.x && A.max.x >= B.min.x && A.min.z <= B.max.z && A.max.z >= B.min.z;
      assert.ok(!overlap, `${A.id} overlaps ${B.id}`);
    }
  assert.equal(DUEL_ARENAS.length, 3 * CONFIG.duels.slotsPerMap + CONFIG.duels.sumoSlots);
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
