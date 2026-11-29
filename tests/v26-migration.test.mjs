// V2.6 data step, end to end through data.js (the code that runs on the
// server) on a real-shaped V2.5 world storage. Simulated storage: world
// dynamic properties in a Map.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world } from "@minecraft/server";

const store = new Map();
world.getDynamicPropertyIds = () => [...store.keys()];
world.getDynamicProperty = (k) => store.get(k);
world.setDynamicProperty = (k, v) => (v === undefined ? store.delete(k) : store.set(k, v));

// A V2.5 world: earlier safety copies already exist; profiles are at version 26.
for (const label of ["pre_v2_1", "pre_v2_2", "pre_v2_4", "pre_v2_5"]) store.set(`tpvp:bak:${label}:meta`, JSON.stringify({ label, count: 0, chunks: 0, time: 1 }));
const V25 = {
  id: "-501",
  name: "Main",
  elo: 1612,
  peak: 1700,
  kills: 812,
  deaths: 400,
  wins: 90,
  losses: 41,
  games: 1300,
  streak: 3,
  bestStreak: 21,
  placed: true,
  schema: 2,
  kits: { crystal: { e: 1720, k: 300, d: 90, w: 30, l: 9, g: 420 }, mace: { e: 1488, k: 90, d: 60, w: 9, l: 7, g: 160 }, animal: { e: 1010, k: 4, d: 6, w: 0, l: 1, g: 11 } },
  settings: { hints: true, hud: false, watchFlashes: true, animal: "witch" },
  cos: { title: "former_god", flash: "four_black", titles: ["rookie", "former_god"], flashes: ["spark", "blitz", "four_black"], companion: "toji_worm", companions: ["toji_worm"] },
  quests: { active: "clocked_out", prog: { clocked_out: 2 }, done: ["left_behind"], claimed: ["left_behind"], started: { clocked_out: 1 } },
  layouts: { crystal: { "minecraft:end_crystal": 0 }, "mace:fireworks": { "minecraft:mace": 1 }, "spear:perma": { "minecraft:diamond_spear": 0 } },
  mace: "fireworks",
  spear: "perma",
  secret: { buttons: ["red"], eggs: ["vault"] },
  clutch: { rating: 1088, peak: 1101, wins: 12, losses: 4, streak: 2, bestStreak: 6, train: { a: 40, s: 33, best: 9 } },
  pk: { e: 380, m: 820 },
  dataVersion: 26,
};
store.set("tpvp:p:-501", JSON.stringify(V25));
store.set("tpvp:p:-502", JSON.stringify({ ...V25, id: "-502", name: "Alt", elo: 900, kits: {}, clutch: undefined, dataVersion: 26 }));

const data = await import("../packs/TierPVP_BP/scripts/data.js");
const M = await import("../packs/TierPVP_BP/scripts/migrate.js");

test("V2.5 -> V2.6: a 'before V2.6' backup holds the profiles exactly as V2.5 stored them", () => {
  const main = data.getProfile("-501");
  assert.ok(data.backupExists("pre_v2_6"));
  const bak = data.readBackup("pre_v2_6");
  assert.equal(bak.length, 2);
  assert.deepEqual(bak.find((b) => b.id === "-501"), V25);
  assert.equal(main.dataVersion, M.DATA_VERSION, "V2.6 = 27, then straight on to the current version (V2.7 = 28)");
});

test("V2.5 -> V2.6: every stat, kit Elo, Water Clutch Elo, quest, title, cosmetic, layout and variant is kept", () => {
  const p = data.getProfile("-501");
  for (const [k, v] of Object.entries(V25)) {
    if (k === "dataVersion") continue;
    assert.deepEqual(p[k], v, k);
  }
  const stored = JSON.parse(store.get("tpvp:p:-501"));
  assert.equal(stored.dataVersion, M.DATA_VERSION, "stamp saved");
  assert.equal(stored.clutch.rating, 1088);
  assert.equal(stored.kits.crystal.e, 1720);
});

test("V2.6 step: only the stamp, idempotent, never lowers a newer stamp", () => {
  const p = JSON.parse(JSON.stringify(V25));
  assert.equal(M.needsV26(p), true);
  assert.equal(M.applyV26Defaults(p), true);
  assert.deepEqual({ ...p, dataVersion: 26 }, V25, "nothing else changed");
  assert.equal(M.applyV26Defaults(p), false);
  assert.equal(M.needsV26(p), false);
  const future = { ...V25, dataVersion: 31 };
  assert.equal(M.applyV26Defaults(future), false);
  assert.equal(future.dataVersion, 31);
  assert.equal(M.applyV26Defaults(null), false);
});

test("V2.6: the backup is written once (a second write would hide the original V2.5 copy)", () => {
  const meta = store.get("tpvp:bak:pre_v2_6:meta");
  data.getProfile("-502"); // loaded already: no second migration pass
  assert.equal(store.get("tpvp:bak:pre_v2_6:meta"), meta);
});
