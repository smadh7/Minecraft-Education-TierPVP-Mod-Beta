// End-to-end migration test: a copy of real-shaped V2 world storage is loaded
// through data.js (the code that runs on the server), then loaded again.
// node --test runs every test file in its own process, so the storage below
// is in place before data.js is imported for the first time.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world } from "@minecraft/server";

const store = new Map();
world.getDynamicPropertyIds = () => [...store.keys()];
world.getDynamicProperty = (k) => store.get(k);
world.setDynamicProperty = (k, v) => (v === undefined ? store.delete(k) : store.set(k, v));

const V2 = {
  "tpvp:p:-111": { id: "-111", name: "Veteran", elo: 1480, peak: 1522, kills: 300, deaths: 210, wins: 41, losses: 30, games: 512, streak: 0, bestStreak: 14, kits: { sword: { e: 1390, k: 120, d: 80, w: 20, l: 11, g: 231 }, crystal: { e: 1601, k: 60, d: 22, w: 9, l: 2, g: 93 } }, settings: { hints: true }, combatLogs: 2, clTimes: [1, 2], practice: { w: 10, l: 4, boss: 2, best: {} }, bestRank: 5 },
  "tpvp:p:-222": { id: "-222", name: "Joiner", elo: 1000, peak: 1000, kills: 0, deaths: 0, wins: 0, losses: 0, games: 0, streak: 0, bestStreak: 0, kits: {}, settings: { hints: true } },
  "tpvp:p:-333": { id: "-333", name: "Casual", elo: 968, peak: 1012, kills: 3, deaths: 7, wins: 0, losses: 1, games: 10, streak: 0, bestStreak: 2, kits: { sumo: { e: 975, k: 0, d: 0, w: 0, l: 1, g: 1 } }, settings: { hints: false } },
};
for (const [k, v] of Object.entries(V2)) store.set(k, JSON.stringify(v));
store.set("tpvp:p:-444", "{not json"); // a corrupted entry must never be lost
store.set("tpvp:t:-111", 123456); // playtime lives in its own key
const before = new Map(store);

const data = await import("../packs/TierPVP_BP/scripts/data.js");
const { tierOf } = await import("../packs/TierPVP_BP/scripts/tiers.js");

test("V2 storage loads into V2.1: everything kept, backup written, playtime untouched", () => {
  const vet = data.getProfile("-111");
  for (const [k, v] of Object.entries(V2["tpvp:p:-111"])) {
    // V2.2 only ADDS settings.hud (stats HUD on); every V2 value is kept.
    if (k === "settings") assert.deepEqual(vet.settings, { ...v, hud: true }, "Veteran.settings");
    else assert.deepEqual(vet[k], v, `Veteran.${k}`);
  }
  assert.equal(vet.placed, true);
  // V2: LT3 (>= 1450) -> V2.1: rank 6 (>= 1375, labelled HT3 up to V2.7.1, HT5 since V2.8): promoted, never demoted
  assert.equal(tierOf(vet).rank, 6);
  assert.equal(tierOf(vet).id, "HT5");

  const casual = data.getProfile("-333");
  assert.equal(casual.elo, 968); // has history: kept exactly
  assert.equal(casual.placed, true);
  assert.equal(tierOf(casual).id, "LT5"); // was Unranked in V2, now LT5

  const joiner = data.getProfile("-222");
  assert.equal(joiner.elo, 750); // never played: V2.1 placement start
  assert.equal(joiner.placed, false);
  assert.equal(joiner.legacyStartElo, 1000);

  assert.equal(store.get("tpvp:t:-111"), 123456);
  assert.equal(store.get("tpvp:p:-444"), "{not json");
  assert.equal(store.get("tpvp:bak:unreadable:-444"), "{not json");

  // The pre-migration backup holds the untouched V2 JSON of every readable profile.
  assert.ok(data.backupExists("pre_v2_1"));
  const bak = data.readBackup("pre_v2_1");
  assert.equal(bak.length, 3);
  for (const b of bak) assert.deepEqual(b, V2[`tpvp:p:${b.id}`]);
});

test("migration is idempotent and a restore gives back the V2 values (re-migrated)", () => {
  const snapshot = new Map([...store].filter(([k]) => k.startsWith("tpvp:p:")));
  // Every stored profile is now schema 2 (a second load would skip them all).
  for (const [k, raw] of snapshot) {
    if (k === "tpvp:p:-444") continue;
    const p = JSON.parse(raw);
    assert.equal(p.schema, 2);
  }
  const n = data.restoreBackup("pre_v2_1");
  assert.equal(n, 3);
  assert.ok(data.backupExists("before_restore"));
  const vet = data.getProfile("-111");
  assert.equal(vet.elo, 1480);
  assert.equal(vet.kills, 300);
  assert.deepEqual(vet.kits.crystal, V2["tpvp:p:-111"].kits.crystal);
  // Untouched originals of every key we never meant to change.
  assert.equal(store.get("tpvp:t:-111"), before.get("tpvp:t:-111"));
});

test("V2.2: pre_v2_2 backup holds the profiles exactly as the previous version stored them", () => {
  assert.ok(data.backupExists("pre_v2_2"));
  const bak = data.readBackup("pre_v2_2");
  assert.equal(bak.length, 3);
  for (const b of bak) assert.deepEqual(b, V2[`tpvp:p:${b.id}`]);
  // casual's hints:false preference survives the HUD default being added
  assert.deepEqual(data.getProfile("-333").settings, { hints: false, hud: true });
});
