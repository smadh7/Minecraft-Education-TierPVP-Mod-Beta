// V2.12 save-data audit (simulated): the V2.11 -> V2.12 upgrade needs no
// migration, new unlocks are additive / idempotent / never overwrite, and a
// completed-but-unrewarded quest is repaired on the next join.
// (Older guarantees - failed reads never treated as empty, damaged data backed
// up, failed saves retried, restart / leave / rejoin - live in
// v292-data.test.mjs / v211-data.test.mjs and still pass.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const MIG = await import("../packs/TierPVP_BP/scripts/migrate.js");
const { CONFIG } = await import("../packs/TierPVP_BP/scripts/config.js");
const QL = await import("../packs/TierPVP_BP/scripts/questlogic.js");
const C = await import("../packs/TierPVP_BP/scripts/cosmetics.js");

/** A full V2.11 profile (every V2.4 - V2.11 field). */
const v211 = () => ({
  id: "-123", name: "LIU_C", elo: 1720, peak: 1810, kills: 400, deaths: 210, wins: 30, losses: 12, games: 60, streak: 2, bestStreak: 14,
  placed: true, schema: MIG.PROFILE_SCHEMA ?? 2, dataVersion: MIG.DATA_VERSION, rk: { combo: 1650, nethop: 1500 },
  cos: { title: "rookie", flash: "train_choke", titles: ["rookie"], flashes: ["train_choke", "blitz"], companion: "", companions: [] },
  quests: { active: "warm_up", done: ["first_blood", "express_line"], claimed: ["first_blood", "express_line"], prog: { warm_up: { k: 2 } } },
  vows: { active: "", prog: 0, kept: ["restraint"], cd: 0 }, spear: "classic", mace: "classic", settings: { hud: true, flashFx: "soft", flashSkip: false },
  fx: { trail: "melody", celebration: "", trails: ["melody"], celebrations: [] }, clutch: { wins: 4 }, feats: { best: 14 }, layouts: {}, secret: { eggs: ["og"] }, futureField: { keep: true },
});

test("V2.11 -> V2.12: a current profile needs no migration and is not rewritten", () => {
  const p = v211();
  const before = JSON.stringify(p);
  const r = MIG.migrateProfile(p, CONFIG.elo);
  assert.equal(r.changed, false);
  assert.equal(JSON.stringify(r.profile), before);
  assert.equal(MIG.DATA_VERSION, 28, "no data version bump in V2.12 (nothing to migrate)");
  for (const k of Object.keys(MIG)) if (/^needsV2\d$/.test(k)) assert.equal(MIG[k](p), false, `${k}: nothing to do`);
});

test("V2.12 unlocks on a V2.11 profile: additive, once, equipped choices + unknown fields untouched", () => {
  const p = v211();
  // the same tick: the LT2 check, a quest completion and the join repair all run
  const a = C.grantTierFlashes(p);
  const b = QL.applyQuestEvent(p, { type: "piccolo" });
  const c = QL.repairRewards(p);
  const d = C.grantTierFlashes(p);
  assert.deepEqual(a, ["jesus"]);
  assert.deepEqual(b.unlocked.flashes, ["cape_aura"]);
  assert.deepEqual(c.flashes, []);
  assert.deepEqual(d, []);
  assert.deepEqual(p.cos.flashes, ["train_choke", "blitz", "jesus", "cape_aura"], "no duplicates, nothing removed");
  assert.deepEqual(p.cos.capes, ["piccolo"]);
  assert.equal(p.cos.flash, "train_choke", "equipped flash kept");
  assert.equal(p.cos.title, "rookie");
  assert.equal(p.quests.active, "warm_up", "the active quest is not replaced by the auto quest");
  assert.deepEqual(p.quests.prog.warm_up, { k: 2 });
  assert.deepEqual(p.futureField, { keep: true });
  assert.equal(p.elo, 1720);
  assert.deepEqual(p.rk, { combo: 1650, nethop: 1500 }, "per-kit Elo untouched");
});

test("disconnect between quest completion and the unlock: the next join repairs it (once)", () => {
  const p = v211();
  p.quests.done.push("caped_aura"); // completion saved, unlock lost (e.g. a crash between the two)
  const r = QL.repairRewards(p);
  assert.deepEqual(r.flashes, ["cape_aura"]);
  assert.deepEqual(r.capes, ["piccolo"]);
  assert.ok(p.quests.claimed.includes("caped_aura"));
  assert.deepEqual(QL.repairRewards(p).flashes, []);
});

test("unlocks are saved at once (quest feed, achievement check, join, minute check)", () => {
  const q = readFileSync(new URL("../packs/TierPVP_BP/scripts/quests.js", import.meta.url), "utf8");
  assert.match(q, /if \(res\.changed \|\| ach\.length \|\| tf\.length(?: \|\| paid\.total)?\) save\(p\);/ /* V2.13: + quest Elo in the same write */);
  assert.equal((q.match(/if \(ach\.length \|\| tf\.length\) \{\s*save\(p\);/g) ?? []).length, 2);
  const ui = readFileSync(new URL("../packs/TierPVP_BP/scripts/v24ui.js", import.meta.url), "utf8");
  assert.match(ui, /setCapeOn\(p, !capeOn\(p\)\);\s*save\(p\);/, "the cape toggle is saved at once");
});
