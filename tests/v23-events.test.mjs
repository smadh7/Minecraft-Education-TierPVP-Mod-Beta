// V2.3 minigame events: scheduling, bunker geometry, Elo rules, bounty,
// lava, physics helpers (pure eventlogic.js) + the Elo helpers in ranking.js
// against a mocked world store + structural safety checks of events.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { world } from "@minecraft/server";

const store = new Map();
world.getDynamicPropertyIds = () => [...store.keys()];
world.getDynamicProperty = (k) => store.get(k);
world.setDynamicProperty = (k, v) => (v === undefined ? store.delete(k) : store.set(k, v));
const prof = (id, name, elo, extra = {}) => store.set(`tpvp:p:${id}`, JSON.stringify({ id, name, elo, peak: elo, kills: 20, deaths: 10, wins: 0, losses: 0, games: 30, streak: 0, bestStreak: 0, kits: {}, settings: { hints: true, hud: true }, schema: 2, placed: true, ...extra }));
prof("-1", "Top", 1500);
prof("-2", "Cosmo", 1400);
prof("-3", "Low", 30);
prof("-4", "Newbie", 750, { placed: false, kills: 2, games: 3 });

const L = await import("../packs/TierPVP_BP/scripts/eventlogic.js");
const { CONFIG } = await import("../packs/TierPVP_BP/scripts/config.js");
const ranking = await import("../packs/TierPVP_BP/scripts/ranking.js");
const data = await import("../packs/TierPVP_BP/scripts/data.js");
const hooks = await import("../packs/TierPVP_BP/scripts/eventhooks.js");
const E = CONFIG.events;
const SRC = readFileSync(new URL("../packs/TierPVP_BP/scripts/events.js", import.meta.url), "utf8");

/** deterministic PRNG */
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// ---------------------------------------------------------------------------
test("config: every event exists, enabled by default, 5-10 min apart, warning before start", () => {
  assert.deepEqual(L.EVENT_KINDS.slice(0, 9), ["nuke", "elo_nuke", "murderer", "sniper", "lava", "warden", "bounty", "cosmic", "og_netherite"]);
  assert.deepEqual(L.EVENT_KINDS.slice(9, 17), ["red_blue", "american", "war", "chaos", "huss", "rlgl", "zombies", "elo_rain"], "V2.8 events appended");
  assert.deepEqual(L.EVENT_KINDS.slice(17), ["death_note"], "V2.12 event appended");
  for (const k of L.EVENT_KINDS) {
    if (L.ADMIN_ONLY_EVENTS.includes(k)) assert.equal(E.weights[k], 0, `${k}: admin only`);
    else assert.ok(E.weights[k] > 0, k);
    assert.ok(L.EVENT_NAMES[k], k);
  }
  assert.equal(E.minGapSeconds, 300);
  assert.equal(E.maxGapSeconds, 600);
  assert.ok(E.warningSeconds >= 3);
  assert.equal(E.nuke.seconds, 10);
  assert.equal(E.murderer.seconds, 20);
  assert.equal(E.murderer.strengthLevel, 5);
  assert.equal(E.sniper.seconds, 30);
  assert.equal(E.sniper.jumpLevel, 5);
  assert.equal(E.lava.windCharges, 5);
  assert.equal(E.lava.damagePerSecond, 4, "2 hearts per second");
  assert.equal(E.warden.seconds, 20);
  assert.equal(E.warden.reward, 30);
  assert.equal(E.bounty.seconds, 30);
  assert.equal(E.bounty.reward, 20);
  assert.equal(E.cosmic.seconds, 20);
  assert.equal(E.cosmic.completeReward, 2);
  assert.equal(E.cosmic.orbital.damage, 12, "6 hearts");
  assert.equal(E.cosmic.counter.windowTicks, 60, "3 seconds");
});

test("scheduling: gaps always within 5-10 minutes", () => {
  const r = rng(1);
  for (let i = 0; i < 2000; i++) {
    const t = L.nextGapTicks(r, E.minGapSeconds, E.maxGapSeconds);
    assert.ok(t >= 300 * 20 && t <= 600 * 20, String(t));
  }
  assert.equal(L.nextGapTicks(() => 0, 300, 600), 6000);
  assert.equal(L.nextGapTicks(() => 0.9999999, 300, 600), 12000);
});

test("scheduling: every event gets picked, never twice in a row, weight 0 = never", () => {
  const r = rng(7);
  const seen = {};
  let last;
  for (let i = 0; i < 8000; i++) {
    const k = L.pickKind(E.weights, r, last);
    assert.notEqual(k, last);
    seen[k] = (seen[k] ?? 0) + 1;
    last = k;
  }
  for (const k of L.EVENT_KINDS) {
    if (L.ADMIN_ONLY_EVENTS.includes(k)) assert.equal(seen[k], undefined, `${k} is never random`);
    else assert.ok(seen[k] > 300, `${k}: ${seen[k]}`);
  }
  const only = L.pickKind({ ...Object.fromEntries(L.EVENT_KINDS.map((k) => [k, 0])), cosmic: 1 }, r, "cosmic");
  assert.equal(only, "cosmic", "with one enabled kind it may repeat");
  assert.equal(L.pickKind(Object.fromEntries(L.EVENT_KINDS.map((k) => [k, 0])), r), undefined);
});

test("scheduling: busiest ready FFA arena with enough players, never an unready one", () => {
  const arenas = [
    { id: "ffa_colosseum", count: 3, ready: true },
    { id: "ffa_forest", count: 5, ready: false },
    { id: "ffa_citadel", count: 4, ready: true },
  ];
  assert.equal(L.pickArena(arenas, 2), "ffa_citadel");
  assert.equal(L.pickArena(arenas, 5), undefined);
  assert.equal(L.pickArena([{ id: "ffa_colosseum", count: 1, ready: true }], 2), undefined);
  assert.equal(L.pickOne([], Math.random), undefined);
  assert.equal(L.pickOne(["a", "b"], () => 0.99999999), "b");
});

test("events only ever target FFA arenas (never duels / practice)", () => {
  assert.match(SRC, /function candidateArenas\(\)\s*\{[\s\S]*?FFA_ARENAS/);
  assert.doesNotMatch(SRC, /DUEL_ARENAS|PRACTICE_ARENAS/);
});

// ---------------------------------------------------------------------------
//  Bunker
// ---------------------------------------------------------------------------
function grid(layout) {
  const m = new Map();
  for (const b of layout.blocks) m.set(`${b.x},${b.y},${b.z}`, b.b);
  return m;
}
const AIR = L.BUNKER_BLOCKS.air;
const solid = (m, x, y, z) => {
  const b = m.get(`${x},${y},${z}`);
  return b !== undefined && b !== AIR;
};

for (const size of [5, 7])
  for (const door of [{ dx: 1, dz: 0 }, { dx: -1, dz: 0 }, { dx: 0, dz: 1 }, { dx: 0, dz: -1 }])
    test(`bunker ${size}x${size} door (${door.dx},${door.dz}): sealed except the door, reachable from outside`, () => {
      const c = { x: 1000, y: 141, z: 10 };
      const lay = L.bunkerLayout(c, size, door, 4);
      const m = grid(lay);
      // flood fill the air inside the box starting outside the corridor end
      const start = { x: Math.floor(lay.door.x), y: c.y, z: Math.floor(lay.door.z) };
      const seen = new Set();
      const q = [start];
      const inBox = (p) => p.x >= lay.box.min.x - 1 && p.x <= lay.box.max.x + 1 && p.y >= lay.box.min.y && p.y <= lay.box.max.y && p.z >= lay.box.min.z - 1 && p.z <= lay.box.max.z + 1;
      while (q.length) {
        const p = q.pop();
        const k = `${p.x},${p.y},${p.z}`;
        if (seen.has(k) || !inBox(p) || solid(m, p.x, p.y, p.z)) continue;
        // count only cells the layout defines, or the open outside
        seen.add(k);
        for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) q.push({ x: p.x + dx, y: p.y + dy, z: p.z + dz });
      }
      // every room cell is reachable (walking: 2-high gap) -> always accessible
      for (let x = lay.room.min.x; x <= lay.room.max.x; x++)
        for (let z = lay.room.min.z; z <= lay.room.max.z; z++) {
          assert.ok(seen.has(`${x},${c.y},${z}`), `room cell ${x},${z} unreachable`);
          assert.ok(!solid(m, x, c.y, z) && !solid(m, x, c.y + 1, z), "2 blocks of headroom");
          assert.ok(solid(m, x, c.y - 1, z), "floor");
          assert.ok(solid(m, x, c.y + 3, z), "roof");
        }
      // the walls are closed everywhere except the doorway
      let openings = 0;
      const h = Math.floor(size / 2);
      for (let x = c.x - h; x <= c.x + h; x++)
        for (let z = c.z - h; z <= c.z + h; z++) {
          const edge = Math.abs(x - c.x) === h || Math.abs(z - c.z) === h;
          if (!edge) continue;
          for (let y = c.y; y <= c.y + 2; y++) if (!solid(m, x, y, z)) openings++;
        }
      assert.equal(openings, (size >= 7 ? 3 : 1) * 2, "1x2 doorway (3x2 for the larger ELO NUKE bunker)");
      // the door faces the requested way
      const d = { x: lay.door.x - lay.center.x, z: lay.door.z - lay.center.z };
      assert.ok(Math.sign(d.x) === door.dx && Math.sign(d.z) === door.dz);
      // every block lies inside the snapshot box (so the arena is fully restored)
      for (const b of lay.blocks) assert.ok(b.x >= lay.box.min.x && b.x <= lay.box.max.x && b.y >= lay.box.min.y && b.y <= lay.box.max.y && b.z >= lay.box.min.z && b.z <= lay.box.max.z);
      assert.equal(lay.capacity, (size - 2) ** 2);
    });

test("ELO NUKE bunker is larger than the NUKE bunker", () => {
  const a = L.bunkerLayout({ x: 0, y: 64, z: 0 }, E.nuke.size, { dx: 1, dz: 0 });
  const b = L.bunkerLayout({ x: 0, y: 64, z: 0 }, E.nuke.eloNukeSize, { dx: 1, dz: 0 });
  assert.ok(b.capacity > a.capacity);
});

test("inBunker: room and doorway count, outside / on the roof / in the corridor does not", () => {
  const lay = L.bunkerLayout({ x: 1000, y: 141, z: 10 }, 5, { dx: 0, dz: -1 }, 4);
  assert.equal(L.inBunker({ x: 1000.5, y: 141, z: 10.5 }, lay), true);
  assert.equal(L.inBunker({ x: 999.1, y: 141, z: 11.9 }, lay), true);
  assert.equal(L.inBunker({ x: 1000.5, y: 141, z: 8.5 }, lay), true, "guarding the doorway counts");
  assert.equal(L.inBunker({ x: 1000.5, y: 141, z: 6.5 }, lay), false, "corridor");
  assert.equal(L.inBunker({ x: 1000.5, y: 145, z: 10.5 }, lay), false, "roof");
  assert.equal(L.inBunker({ x: 1003.5, y: 141, z: 10.5 }, lay), false);
});

test("bunker sites: door faces the arena centre, candidates stay in range", () => {
  assert.deepEqual(L.doorTowards({ x: 1010, z: 0 }, { x: 1000, z: 0 }), { dx: -1, dz: 0 });
  assert.deepEqual(L.doorTowards({ x: 1000, z: -9 }, { x: 1000, z: 0 }), { dx: 0, dz: 1 });
  const r = rng(3);
  for (const c of L.bunkerCandidates({ x: 1000, z: 0 }, r, 200, E.nuke.minDist, E.nuke.maxDist)) {
    const d = Math.hypot(c.x - 1000, c.z);
    assert.ok(d >= E.nuke.minDist - 1 && d <= E.nuke.maxDist + 1);
    // the whole bunker (+corridor) fits inside the FFA radius
    const lay = L.bunkerLayout({ x: c.x, y: 141, z: c.z }, E.nuke.eloNukeSize, L.doorTowards(c, { x: 1000, z: 0 }));
    assert.ok(L.boxInside(lay.box, { min: { x: 1000 - 32, y: 128, z: -32 }, max: { x: 1000 + 32, y: 174, z: 32 } }));
  }
});

// ---------------------------------------------------------------------------
//  Elo rules
// ---------------------------------------------------------------------------
test("ELO NUKE loss: 50..100, never below 0", () => {
  const r = rng(11);
  for (let i = 0; i < 1000; i++) {
    const l = L.eloNukeLoss(r, 1500, 50, 100);
    assert.ok(l >= 50 && l <= 100);
  }
  assert.equal(L.eloNukeLoss(() => 0.99, 30, 50, 100), 30);
  assert.equal(L.eloNukeLoss(() => 0.5, 0, 50, 100), 0);
});

test("kill rules: NUKE 0.3x to the last damager, unrated without one; ELO NUKE unrated", () => {
  const st = { kind: "nuke", deathFlags: { v: "nuke" } };
  assert.deepEqual(L.resolveKill(st, "v", "k", E), { winnerScale: 0.3, loserScale: 0.3, note: "§6NUKE 0.3x" });
  assert.equal(L.resolveKill(st, "v", undefined, E).unrated, true);
  assert.equal(L.resolveKill({ kind: "elo_nuke", deathFlags: { v: "elo_nuke" } }, "v", "k", E).unrated, true);
  // a normal death during NUKE (not the blast) is a normal kill
  assert.equal(L.resolveKill(st, "other", "k", E), undefined);
});

test("kill rules: murderer 0.4x, sniper 0.35x - only the special player's kills", () => {
  assert.equal(L.resolveKill({ kind: "murderer", special: "m" }, "v", "m", E).winnerScale, 0.4);
  assert.equal(L.resolveKill({ kind: "murderer", special: "m" }, "m", "v", E), undefined, "killing the murderer is a normal kill");
  assert.equal(L.resolveKill({ kind: "sniper", special: "s" }, "v", "s", E).winnerScale, 0.35);
  assert.equal(L.resolveKill({ kind: "sniper", special: "s" }, "v", "x", E), undefined);
});

test("kill rules: cosmic player never earns normal kill Elo; killstealer 0.3x + slowness; top damage 0.6x; once", () => {
  const base = { kind: "cosmic", special: "c", cosmicPowered: true, damage: { a: 30, b: 10 }, rewarded: {} };
  const own = L.resolveKill(base, "v", "c", E);
  assert.equal(own.unrated, true);
  assert.equal(own.noRefill, true, "the Cosmic kit is not replaced by a kit refill");
  const steal = L.resolveKill(base, "c", "b", E);
  assert.equal(steal.winnerScale, 0.3);
  assert.equal(steal.slowKiller, true);
  assert.deepEqual(steal.bonus, { id: "a", scale: 0.6 });
  assert.equal(steal.cosmicKilled, true);
  const topKill = L.resolveKill(base, "c", "a", E);
  assert.equal(topKill.winnerScale, 0.6);
  assert.equal(topKill.bonus, undefined, "no double reward for the same player");
  assert.equal(topKill.slowKiller, undefined);
  assert.equal(L.resolveKill({ ...base, rewarded: { cosmicDeath: true } }, "c", "a", E).unrated, true, "never rewarded twice");
  assert.equal(L.resolveKill({ ...base, cosmicPowered: false }, "c", "a", E), undefined, "after Cosmic Mode: normal kill");
  assert.equal(L.resolveKill(base, "c", undefined, E).unrated, true);
  assert.equal(L.topContributor({ a: 5, b: 5, c: 99 }, ["c"]), "a");
  assert.equal(L.topContributor({}), undefined);
});

test("bounty passes on a hit by someone else, with a cooldown", () => {
  assert.equal(L.bountyPasses("h", "h", "a", 0, 100, 20), true);
  assert.equal(L.bountyPasses("h", "h", "a", 90, 100, 20), false);
  assert.equal(L.bountyPasses("h", "h", "h", 0, 100, 20), false);
  assert.equal(L.bountyPasses("h", "x", "a", 0, 100, 20), false);
  assert.equal(L.bountyPasses("h", "h", undefined, 0, 100, 20), false);
});

test("adjustElo: rewards / penalties respect the floor and placement", () => {
  const r = ranking.adjustElo("-3", "Low", -80, "test");
  assert.equal(r.after, 0);
  assert.equal(r.applied, -30);
  assert.equal(data.getProfile("-3").elo, 0);
  assert.equal(ranking.adjustElo("-3", "Low", -50).applied, 0, "never below 0");
  const n = ranking.adjustElo("-4", "Newbie", 30);
  assert.equal(n.placed, false);
  assert.equal(n.applied, 0, "no event Elo during placement");
  assert.equal(data.getProfile("-4").elo, 750);
  const w = ranking.adjustElo("-1", "Top", 30);
  assert.equal(w.applied, 30);
  assert.equal(data.getProfile("-1").elo, 1530);
  assert.equal(data.getProfile("-1").kills, 20, "no stats change");
});

test("bonusWin: top damage share only adds to the winner, no stats, anti-farm aware", () => {
  const before = data.getProfile("-2").elo;
  const g = ranking.bonusWin({ winnerId: "-1", winnerName: "Top", loserId: "-2", loserName: "Cosmo", kitId: "sword", scale: 0.6 });
  assert.ok(g > 0 && g < 32, String(g));
  assert.equal(data.getProfile("-2").elo, before, "the victim's loss is not counted twice");
  assert.equal(data.getProfile("-1").kills, 20);
  assert.equal(data.getProfile("-1").games, 30);
  assert.equal(ranking.bonusWin({ winnerId: "-4", winnerName: "Newbie", loserId: "-2", loserName: "Cosmo", kitId: "sword", scale: 0.6 }), 0);
});

// ---------------------------------------------------------------------------
//  Lava, physics
// ---------------------------------------------------------------------------
test("floor is lava: rises one layer at a controlled pace, capped", () => {
  assert.equal(L.lavaLayers(-1, 50, 7), 0);
  assert.equal(L.lavaLayers(0, 50, 7), 1);
  assert.equal(L.lavaLayers(49, 50, 7), 1);
  assert.equal(L.lavaLayers(50, 50, 7), 2);
  assert.equal(L.lavaLayers(10000, 50, 7), 7);
  assert.ok(E.lava.maxLayers * E.lava.layerEveryTicks <= E.lava.seconds * 20, "reaches the top before the end");
});

test("slabs split any box into fillBlocks-sized pieces covering it exactly once", () => {
  const min = { x: 962, y: 128, z: -38 };
  const max = { x: 1038, y: 174, z: 38 };
  const s = L.slabs(min, max);
  let vol = 0;
  let y = min.y;
  for (const b of s) {
    const v = (b.max.x - b.min.x + 1) * (b.max.y - b.min.y + 1) * (b.max.z - b.min.z + 1);
    assert.ok(v <= 32768);
    assert.equal(b.min.y, y);
    y = b.max.y + 1;
    vol += v;
  }
  assert.equal(y, max.y + 1);
  assert.equal(vol, 77 * 47 * 77);
});

test("black hole pulls towards the centre, only within its radius; clampInto keeps it inside", () => {
  const c = { x: 0, y: 64, z: 0 };
  const near = L.blackHolePull({ x: 2, y: 64, z: 0 }, c, 10, 1);
  const far = L.blackHolePull({ x: 9, y: 64, z: 0 }, c, 10, 1);
  assert.ok(near.x < 0 && far.x < 0 && Math.abs(near.x) > Math.abs(far.x));
  assert.equal(L.blackHolePull({ x: 11, y: 64, z: 0 }, c, 10, 1), undefined);
  const box = { min: { x: 962, y: 128, z: -38 }, max: { x: 1038, y: 174, z: 38 } };
  const q = L.clampInto({ x: 2000, y: 0, z: -500 }, box);
  assert.ok(L.insideBox(q, box));
  assert.equal(L.ring(c, 2, 8).length, 8);
  assert.deepEqual(L.flatDir(c, c), { x: 1, z: 0 });
});

// ---------------------------------------------------------------------------
//  Runtime structure (events.js) - static checks; in-game behaviour untested
// ---------------------------------------------------------------------------
const kindBlock = (name) => {
  const m = SRC.match(new RegExp(`^const ${name} = \\{([\\s\\S]*?)^\\};`, "m"));
  return m?.[1] ?? "";
};

test("every event can end cleanly: end() for all, exit() for every event with a special player", () => {
  for (const k of ["murderer", "sniper", "lava", "warden", "bounty", "cosmic"]) {
    const b = kindBlock(k);
    assert.ok(b, k);
    assert.match(b, /\n {2}end\(/, `${k}.end`);
  }
  for (const k of ["murderer", "sniper", "bounty", "cosmic"]) assert.match(kindBlock(k), /\n {2}exit\(/, `${k}.exit`);
  assert.match(SRC, /function nukeKind\(elo\)[\s\S]*?\n {4}end\(/);
});

test("abilities never leak: event items are marked, locked, stripped on end / exit / leave / spawn / restart", () => {
  assert.match(SRC, /lockMode = ItemLockMode\.inventory/);
  assert.match(SRC, /export function endEvent[\s\S]*?stripEventItems/);
  assert.match(SRC, /onArenaExit\([\s\S]*?stripEventItems/);
  assert.match(SRC, /playerSpawn\.subscribe\([\s\S]*?stripEventItems/);
  assert.match(SRC, /system\.runTimeout\(\(\) => \{[\s\S]*?stripEventItems\(p\)[\s\S]*?\}, 40\)/);
  assert.match(SRC, /itemUse\.subscribe\([\s\S]*?isEventItem/);
  assert.doesNotMatch(SRC, /keepOnDeath = false/, "items must never drop for someone else");
  // the kit refill after a kill hands event items / powers back to the killer
  assert.match(SRC, /heldEventItems\(killer\)/);
  assert.match(kindBlock("murderer"), /regrant\(ev, p\)/);
  assert.match(kindBlock("sniper"), /regrant\(ev, p\)/);
});

test("rewards are guarded so they can only be paid once", () => {
  assert.match(kindBlock("warden"), /rewarded\.warden/);
  assert.match(kindBlock("bounty"), /rewarded\.bounty/);
  assert.match(SRC, /function finishCosmic[\s\S]*?!ev\.rewarded\.cosmicDone/);
  assert.match(SRC, /src\.rewarded\.cosmicDeath = true/); // V2.9.1: `src` = the event (or CHAOS child) whose rule rated the kill
});

test("restart safety: world changes are persisted and undone after a reload", () => {
  assert.match(SRC, /STATE_KEY/);
  assert.match(SRC, /persist\(\{ bunker:/);
  assert.match(SRC, /persist\(\{ lava:/);
  assert.match(SRC, /function removeEventEntities/);
  assert.match(SRC, /FROZEN_KEY/);
});

test("Trapper lava (V2.2.1) is untouched by FLOOR IS LAVA: cleanup waits, live traps are re-placed", () => {
  const kr = readFileSync(new URL("../packs/TierPVP_BP/scripts/kitrules.js", import.meta.url), "utf8");
  assert.match(kr, /function cleanLiquids\(r\) \{[\s\S]{0,300}eventHoldsLiquids\(r\.a\)\) return false/);
  assert.match(kr, /repairQueue\.find\(\(j\) => !eventHoldsLiquids\(j\.a\)\)/);
  assert.match(SRC, /function drainLava[\s\S]*?liveTrapperCells/);
  // hooks default to "no event" so V2.2.1 behaviour is unchanged when idle
  assert.equal(hooks.eventHoldsLiquids("ffa_colosseum"), false);
  assert.equal(hooks.eventProtects({ x: 0, y: 0, z: 0 }, "ffa_colosseum"), false);
  assert.equal(hooks.eventKillRule({}, undefined), undefined);
});

test("the Cosmic look is original (no copyrighted character names)", () => {
  for (const banned of [/goku/i, /vegeta/i, /saitama/i, /thanos/i, /superman/i, /galactus/i, /silver surfer/i, /broly/i]) assert.doesNotMatch(SRC, banned);
});
