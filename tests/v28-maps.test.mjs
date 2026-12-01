// V2.8 maps: THE SIFT, OCEAN ISLAND, THE END DIMENSION. Plans are built into
// a simulated voxel world (tests/maps.test.mjs also seals / spawn-checks every
// map). How they look and play is an in-game check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { world, system } from "@minecraft/server";

const handlers = {};
const capture = (scope) => new Proxy({}, { get: (_t, name) => ({ subscribe: (f) => ((handlers[`${scope}.${String(name)}`] ??= []).push(f), f), unsubscribe: () => {} }) });
world.beforeEvents = capture("before");
world.afterEvents = capture("after");
system.runInterval = () => 0;
let players = [];
world.getAllPlayers = () => players;

const { Plan } = await import("../packs/TierPVP_BP/scripts/builder.js");
const M = await import("../packs/TierPVP_BP/scripts/maps.js");
const A = await import("../packs/TierPVP_BP/scripts/arenas.js");
const EL = await import("../packs/TierPVP_BP/scripts/eventlogic.js");
const { CONFIG } = await import("../packs/TierPVP_BP/scripts/config.js");
const { LOBBY2_HOLOS } = await import("../packs/TierPVP_BP/scripts/lobbymap.js");
const PR = await import("../packs/TierPVP_BP/scripts/protection.js");
const MF = await import("../packs/TierPVP_BP/scripts/mapfog.js");
const src = (f) => readFileSync(new URL(`../packs/TierPVP_BP/scripts/${f}`, import.meta.url), "utf8");

function simulate(map, arena, variant) {
  const p = new Plan();
  map.build(p, arena.center, arena.radius, variant);
  const w = new Map();
  for (const op of p.allOps()) {
    const id = typeof op.block === "string" ? op.block : op.block.id;
    for (let x = op.a.x; x <= op.b.x; x++) for (let y = op.a.y; y <= op.b.y; y++) for (let z = op.a.z; z <= op.b.z; z++) (id === "minecraft:air" ? w.delete(`${x},${y},${z}`) : w.set(`${x},${y},${z}`, id));
  }
  return w;
}

test("7 maps: the originals keep their ids, order and arenas; the new ones are appended", () => {
  assert.deepEqual(M.MAP_IDS, ["colosseum", "forest", "citadel", "sift", "ocean", "end", "thesift"]);
  for (const id of ["colosseum", "forest", "citadel"]) assert.equal(A.ffaArena(id).id, `ffa_${id}`);
  // original duel copies did not move (their built state stays valid)
  assert.equal(A.arenaById("duel_citadel_0").center.z, 200);
  assert.equal(A.arenaById("duel_sift_0").center.z, 500, "new duel rows skip the sumo row (z 400)");
  assert.equal(A.arenaById("duel_end_4").center.z, 700);
  assert.deepEqual(A.ffaArena("end").center, { x: 1000, y: CONFIG.world.ffaY, z: 1000 });
  for (const id of ["sift", "ocean", "end"]) assert.ok(LOBBY2_HOLOS[`ffaMap_${id}`], `lobby counter for ${id}`);
  assert.match(src("ui.js"), /Any of the \$\{MAP_IDS\.length\} arenas/);
});

test("THE SIFT: two grated decks with 3x3 drop holes over a solid floor, scaffolding to climb", () => {
  const arena = A.ffaArena("sift");
  const w = simulate(M.MAPS.sift, arena, "ffa");
  const c = arena.center;
  for (const h of M.SIFT_DECKS) {
    let holes = 0;
    let solid = 0;
    for (let x = c.x - 28; x <= c.x + 28; x++)
      for (let z = c.z - 28; z <= c.z + 28; z++) {
        if (w.get(`${x},${c.y + h},${z}`)) solid++;
        else holes++;
      }
    assert.ok(holes > 200 && solid > holes, `deck +${h}: ${holes} hole cells, ${solid} solid`);
  }
  // a hole is a full 3x3 opening (a player fits through)
  const d = 0;
  let found = false;
  for (let dx = -20; dx <= 20 && !found; dx++)
    for (let dz = -20; dz <= 20 && !found; dz++) {
      let all = true;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (!M.siftHole(c.x + dx + i, c.z + dz + j, c, arena.radius, d)) all = false;
      found = all;
    }
  assert.ok(found, "3x3 drop hole exists");
  assert.ok(!M.siftHole(c.x, c.z, c, arena.radius, 0), "the centre is solid");
  let scaff = 0;
  for (const v of w.values()) if (v === "minecraft:scaffolding") scaff++;
  assert.ok(scaff >= 8 * M.SIFT_DECKS[1], "8 scaffolding towers reach the top deck");
  // ground floor solid everywhere
  for (let x = c.x - arena.radius; x <= c.x + arena.radius; x += 5) for (let z = c.z - arena.radius; z <= c.z + arena.radius; z += 5) assert.ok(w.get(`${x},${c.y},${z}`));
});

test("OCEAN ISLAND: real lagoon water, island + islet spawns; sea water never swept; no FLOOR IS LAVA", () => {
  const arena = A.ffaArena("ocean");
  const w = simulate(M.MAPS.ocean, arena, "ffa");
  const c = arena.center;
  let water = 0;
  for (const v of w.values()) if (v === "minecraft:water") water++;
  assert.ok(water > 10000, `lagoon (${water} water blocks)`);
  // V2.9.1 archipelago: the open channel at 67.5 degrees is deep sea
  assert.equal(w.get(`${c.x + 14},${c.y},${c.z + 33}`), "minecraft:water", "open water between the islets");
  assert.equal(w.get(`${c.x + 14},${c.y - 5},${c.z + 33}`), "minecraft:water", "6 deep");
  assert.ok(w.get(`${c.x + 14},${c.y - 6},${c.z + 33}`), "sea bed under it");
  assert.ok(c.y - 5 > c.y - CONFIG.combat.voidDepth, "swimming at the bottom is not a void death");
  // sweep exemption
  assert.equal(PR.seaKeeps(arena, { x: 0, y: arena.floorY, z: 0 }, { typeId: "minecraft:water" }), true);
  assert.equal(PR.seaKeeps(arena, { x: 0, y: arena.floorY + 1, z: 0 }, { typeId: "minecraft:water" }), false, "a placed bucket above sea level still decays");
  assert.equal(PR.seaKeeps(arena, { x: 0, y: arena.floorY, z: 0 }, { typeId: "minecraft:lava" }), false);
  assert.equal(PR.seaKeeps(A.ffaArena("forest"), { x: 0, y: 0, z: 0 }, { typeId: "minecraft:water" }), false, "only sea maps");
  assert.match(src("protection.js"), /if \(seaKeeps\(arena, loc, block\)\) continue;/);
  // a decayed block / bucket cell in the lagoon goes back to water, not an air pocket
  for (const dy of [0, -1, -3, -5]) assert.equal(PR.seaRefill(arena, { x: 0, y: arena.floorY + dy, z: 0 }), true, `lagoon layer ${dy}`);
  assert.equal(PR.seaRefill(arena, { x: 0, y: arena.floorY + 1, z: 0 }), false, "above the sea: air");
  assert.equal(PR.seaRefill(arena, { x: 0, y: arena.floorY - 6, z: 0 }), false, "sea bed");
  assert.equal(PR.seaRefill(A.ffaArena("forest"), { x: 0, y: 0, z: 0 }), false);
  assert.match(src("protection.js"), /seaRefill\(arenaAt\(loc\), loc\) \? "minecraft:water" : "minecraft:air"/);
  // events
  const wts = EL.weightsForMap(CONFIG.events.weights, M.MAPS.ocean.noEvents);
  assert.equal(wts.lava, 0);
  assert.equal(EL.weightsForMap(CONFIG.events.weights, undefined).lava, CONFIG.events.weights.lava);
  for (let i = 0; i < 50; i++) assert.notEqual(EL.pickKind(wts, Math.random, undefined), "lava");
  assert.match(src("events.js"), /noEvents\?\.includes\(kind\)\) return/, "admins can't force it there either");
});

test("THE END DIMENSION: floating island over the void, bridges to every spawn islet, End fog", () => {
  const arena = A.ffaArena("end");
  const w = simulate(M.MAPS.end, arena, "ffa");
  const c = arena.center;
  let es = 0;
  for (const v of w.values()) if (v === "minecraft:end_stone") es++;
  assert.ok(es > 500);
  // void between two islets (nothing below the floor level there, down to the basin)
  const a = Math.PI / 8;
  const vx = Math.round(c.x + Math.cos(a) * 25);
  const vz = Math.round(c.z + Math.sin(a) * 25);
  for (let y = c.y; y > c.y - 10; y--) assert.equal(w.get(`${vx},${y},${vz}`), undefined, `void at ${vx},${y},${vz}`);
  // every spawn is connected: walk the bridge from the islet to the island
  for (const sp of M.MAPS.end.layout(c, arena.radius, "ffa").ffa) {
    const ang = Math.atan2(sp.pos.z - c.z, sp.pos.x - c.x);
    for (let d = Math.floor(arena.radius * 0.5) - 1; d <= Math.floor(arena.radius * 0.78) - 2; d++) {
      const bx = Math.round(c.x + Math.cos(ang) * d);
      const bz = Math.round(c.z + Math.sin(ang) * d);
      assert.ok(w.get(`${bx},${c.y},${bz}`), `bridge cell ${d} towards spawn ${sp.pos.x},${sp.pos.z}`);
    }
  }
  // fog
  assert.equal(M.MAPS.end.fog, "tpvp:map_end");
  const fog = JSON.parse(readFileSync(new URL("../packs/TierPVP_RP/fogs/tpvp_map_end.json", import.meta.url), "utf8"));
  assert.equal(fog["minecraft:fog_settings"].description.identifier, "tpvp:map_end");
  const cmds = [];
  const p = { id: "p1", location: { x: c.x, y: c.y + 1, z: c.z }, runCommand: (s) => cmds.push(s) };
  players = [p];
  MF.tickMapFog();
  assert.deepEqual(cmds, ["fog @s remove tpvp_map", "fog @s push tpvp:map_end tpvp_map"]);
  MF.tickMapFog();
  assert.equal(cmds.length, 2, "not re-sent every second");
  p.location = { ...CONFIG.world.lobbySpawn };
  MF.tickMapFog();
  assert.deepEqual(cmds.slice(2), ["fog @s remove tpvp_map"], "removed outside the arena");
  assert.match(src("main.js"), /import "\.\/mapfog\.js"/);
  assert.ok(existsSync(new URL("../packs/TierPVP_RP/fogs/tpvp_map_end.json", import.meta.url)));
});

// --- V2.9.1 maps ---------------------------------------------------------------
test("2.9.1 COPPER DIMENSION: the old copper 'The Sift' keeps its id, arenas, duel row, design; only the name changed", () => {
  const m = M.MAPS.sift;
  assert.equal(m.id, "sift");
  assert.equal(m.name, "Copper Dimension");
  assert.equal(m.rev, undefined, "no revision: its built arenas stay valid (no rebuild)");
  assert.equal(A.ffaArena("sift").id, "ffa_sift");
  assert.deepEqual(A.ffaArena("sift").center, { x: 1000, y: CONFIG.world.ffaY, z: 600 });
  assert.equal(A.arenaById("duel_sift_0").center.z, 500);
  assert.equal(A.ffaArena("sift").radius, CONFIG.world.ffaRadius);
  const w = simulate(m, A.ffaArena("sift"), "ffa");
  assert.ok([...w.values()].some((v) => v.includes("copper_grate")), "still the copper sieve decks");
  assert.equal(A.isReadyMark(A.ffaArena("sift"), true), true, "a V2.9.0 saved 'ready' stays ready");
});

test("2.9.1 THE SIFT: big soul-realm map, four regions + paths, no copper, no void, own fog + lobby counter", () => {
  const m = M.MAPS.thesift;
  const arena = A.ffaArena("thesift");
  assert.equal(m.name, "The Sift");
  assert.ok(arena.radius >= 48, "larger than the classic 32");
  assert.equal(A.arenaById("duel_thesift_0").center.z, 800);
  const w = simulate(m, arena, "ffa");
  const ids = new Set(w.values());
  assert.ok(![...ids].some((v) => v.includes("copper")), "THE SIFT is not another copper map");
  for (const b of ["minecraft:pink_terracotta", "minecraft:calcite", "minecraft:dark_prismarine", "minecraft:red_terracotta", "minecraft:sculk", "minecraft:cherry_leaves", "minecraft:bone_block", "minecraft:crying_obsidian", "minecraft:pink_stained_glass", "minecraft:blue_terracotta"]) assert.ok(ids.has(b), `uses ${b}`);
  const vanilla = readFileSync(new URL("../node_modules/@minecraft/vanilla-data/lib/index.js", import.meta.url), "utf8");
  for (const b of ids) assert.ok(vanilla.includes(`"${b}"`), `${b} is a vanilla block id`);
  const regions = new Set();
  const c = arena.center;
  const R = arena.radius;
  for (let dx = -R; dx <= R; dx += 2)
    for (let dz = -R; dz <= R; dz += 2) {
      regions.add(M.siftRegion(dx, dz, R));
      assert.ok(w.get(`${c.x + dx},${c.y},${c.z + dz}`), `solid floor at ${dx},${dz} (no void)`);
    }
  for (const g of ["plaza", "path", "meadow", "carapace", "ponds", "canyon"]) assert.ok(regions.has(g), g);
  // only blocks: no entity / particle code in the map
  assert.doesNotMatch(src("maps.js").slice(src("maps.js").indexOf("7. THE SIFT")), /spawnEntity|spawnParticle/);
  assert.equal(m.fog, "tpvp:map_sift");
  assert.ok(existsSync(new URL("../packs/TierPVP_RP/fogs/tpvp_map_sift.json", import.meta.url)));
  assert.equal(MF.fogAt({ x: c.x + 5, y: c.y + 3, z: c.z + 5 }), "tpvp:map_sift");
  assert.ok(LOBBY2_HOLOS.ffaMap_thesift);
  assert.ok(simulate(m, A.arenaById("duel_thesift_0"), "duel").size > 1000);
});

test("2.9.1 OCEAN ISLAND archipelago: bigger, islands + structures + bridges, rebuilds once (rev), isolated", () => {
  const arena = A.ffaArena("ocean");
  assert.ok(arena.radius >= 56 && A.arenaById("duel_ocean_0").radius >= 30, "much bigger than 32 / 21");
  assert.deepEqual(arena.center, { x: 1000, y: CONFIG.world.ffaY, z: 800 }, "same place: old saves / references stay valid");
  const w = simulate(M.MAPS.ocean, arena, "ffa");
  const F = M.oceanFeatures(arena.center, arena.radius);
  const y = arena.center.y;
  let water = 0;
  for (const v of w.values()) if (v === "minecraft:water") water++;
  assert.ok(water > 60000, `a real sea (${water})`);
  for (const k of ["lighthouse", "hut", "tower"]) assert.equal(w.get(`${F[k].x},${y + 1},${F[k].z}`) !== undefined, true, `${k} island`);
  assert.equal(w.get(`${F.lighthouse.x},${y + 8},${F.lighthouse.z}`) !== undefined, true, "lighthouse tower");
  // a bridge cell half way to every island (walkable plank deck at island level)
  for (const k of ["lighthouse", "hut", "tower"]) {
    const mx = Math.round((arena.center.x * 0.35 + F[k].x * 0.65));
    const mz = Math.round((arena.center.z * 0.35 + F[k].z * 0.65));
    assert.equal(w.get(`${mx},${y + 1},${mz}`), "minecraft:spruce_planks", `bridge to the ${k}`);
    assert.equal(w.get(`${mx},${y + 2},${mz}`), undefined, "headroom on the bridge");
  }
  // cliffs on the north side of the main island
  let cliff = 0;
  for (let dx = -5; dx <= 5; dx++) if (w.get(`${arena.center.x + dx},${y + 5},${arena.center.z - F.ri + 2}`)) cliff++;
  assert.ok(cliff >= 5, "northern cliff");
  // no map water above the floor (the sweeper would remove it) except none
  for (const [k, v] of w) if (v === "minecraft:water") assert.ok(Number(k.split(",")[1]) <= arena.floorY, `map water above sea level at ${k}`);
  // rebuild exactly the archipelago: a V2.9.0 'ready' (true) is stale, rev 2 is ready
  assert.equal(A.isReadyMark(arena, true), false);
  assert.equal(A.isReadyMark(arena, 2), true);
  assert.equal(A.readyMark(arena), 2);
  assert.equal(A.isReadyMark(A.ffaArena("forest"), true), true, "other arenas are untouched");
  // sweep volumes: sea water is never even iterated
  const vols = PR.sweepVolumes(arena, A.arenaBounds(arena), A.innerBounds(arena));
  assert.equal(vols.length, 2);
  assert.ok(vols[0].min.y === arena.floorY + 1 && vols[0].types.includes("minecraft:water"));
  assert.ok(vols[1].max.y === arena.floorY && !vols[1].types.includes("minecraft:water") && vols[1].types.includes("minecraft:lava"));
  assert.equal(PR.sweepVolumes(A.ffaArena("forest"), A.arenaBounds(A.ffaArena("forest")), A.innerBounds(A.ffaArena("forest"))).length, 1);
});
