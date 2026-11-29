// V2.7.1 save-data safety: in-process tests of data.js / playtime.js guards
// (each node --test file is its own process; storage is a Map below).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { world } from "@minecraft/server";

const store = new Map();
let failReads = false;
let failWrites = false;
world.getDynamicPropertyIds = () => {
  if (failReads) throw new Error("read failure");
  return [...store.keys()];
};
world.getDynamicProperty = (k) => {
  if (failReads) throw new Error("read failure");
  return store.get(k);
};
world.setDynamicProperty = (k, v) => {
  if (failWrites) throw new Error("write failure");
  if (typeof v === "string" && v.length > 32767) throw new Error("too long");
  v === undefined ? store.delete(k) : store.set(k, v);
};

const VET = { id: "-1", name: "Vet", elo: 1400, peak: 1450, kills: 120, deaths: 60, wins: 30, losses: 10, games: 40, streak: 0, bestStreak: 9, kits: { sword: { e: 1400, k: 120, d: 60, w: 30, l: 10, g: 40 } }, settings: { hints: true, hud: true }, placed: true, schema: 2, cos: { title: "", flash: "", titles: ["rookie"], flashes: [], companion: "", companions: [] }, quests: { active: "", prog: {}, done: ["first_blood"], claimed: [], started: {} }, layouts: {}, secret: { buttons: [], eggs: [] }, dataVersion: 28, unknownFutureField: { keep: true } };
store.set("tpvp:p:-1", JSON.stringify(VET));
store.set("tpvp:t:-1", 7200);

const data = await import("../packs/TierPVP_BP/scripts/data.js");
const mig = await import("../packs/TierPVP_BP/scripts/migrate.js");
const pt = await import("../packs/TierPVP_BP/scripts/playtime.js");

test("storage unreadable: stand-in returned, never saved, real data loads later", () => {
  failReads = true;
  const s = data.getProfile("-1", "Vet");
  assert.equal(data.isStandIn(s), true);
  assert.equal(s.elo, 750);
  s.kills = 5;
  assert.equal(data.save(s), false, "a stand-in is never written");
  assert.equal(JSON.parse(store.get("tpvp:p:-1")).elo, 1400);
  assert.equal(data.dataHealth().loaded, false);
  failReads = false;
});

test("after the read works, the real profile (with unknown fields) is used", async () => {
  const { system } = await import("@minecraft/server");
  /** @type {any} */ (system).currentTick = 1000; // past the retry window
  const p = data.getProfile("-1", "Vet");
  assert.equal(data.isStandIn(p), false);
  assert.equal(p.elo, 1400);
  assert.deepEqual(p.unknownFutureField, { keep: true });
  assert.ok(data.backupExists("pre_v2_7_1"));
  assert.deepEqual(JSON.parse(store.get("tpvp:bak:pre_v2_7_1:0"))[0], VET);
  assert.deepEqual(JSON.parse(store.get("tpvp:bak:pre_v2_7_1_playtime:0")), [{ pid: "-1", s: 7200 }]);
});

test("a profile written to storage after the load is adopted, never replaced by a blank", () => {
  store.set("tpvp:p:-2", JSON.stringify({ ...VET, id: "-2", name: "Late", elo: 1333 }));
  const p = data.getProfile("-2", "Late");
  assert.equal(p.elo, 1333);
  assert.equal(JSON.parse(store.get("tpvp:p:-2")).elo, 1333);
});

test("an outdated copy can never overwrite the live profile", () => {
  const live = data.getProfile("-1", "Vet");
  const stale = { ...live, elo: 100 };
  assert.equal(data.save(stale), false);
  assert.equal(JSON.parse(store.get("tpvp:p:-1")).elo, 1400);
});

test("an empty profile can never replace a stored profile with progress", () => {
  // Simulate the old failure: the cache holds a blank for an id whose stored
  // profile has progress (e.g. it reappeared in storage).
  const blank = data.getProfile("-3", "Fresh");
  assert.equal(blank.elo, 750);
  store.set("tpvp:p:-3", JSON.stringify({ ...VET, id: "-3", name: "Fresh", elo: 1600 }));
  assert.equal(data.save(blank), false, "refused");
  assert.equal(JSON.parse(store.get("tpvp:p:-3")).elo, 1600);
  assert.equal(data.getProfile("-3", "Fresh").elo, 1600, "the stored progress is used from now on");
});

test("admin reset still works (on purpose) and is marked", () => {
  const p = data.getProfile("-2", "Late");
  const fresh = data.resetProfile(p);
  assert.equal(JSON.parse(store.get("tpvp:p:-2")).elo, 750);
  assert.equal(typeof fresh.resetAt, "number");
});

test("failed saves are retried and nothing is lost", () => {
  const p = data.getProfile("-1", "Vet");
  failWrites = true;
  p.kills = 121;
  assert.equal(data.save(p), false);
  assert.equal(data.dataHealth().pending, 1);
  failWrites = false;
  assert.equal(data.flushProfiles(), 1);
  assert.equal(JSON.parse(store.get("tpvp:p:-1")).kills, 121);
  assert.equal(data.dataHealth().pending, 0);
});

test("playtime: an unreadable value is never overwritten", () => {
  store.set("tpvp:t:-9", 5000);
  failReads = true;
  assert.equal(pt.playtimeSeconds("-9"), 0);
  pt.flushAll();
  failReads = false;
  assert.equal(store.get("tpvp:t:-9"), 5000);
  assert.equal(pt.playtimeSeconds("-9"), 5000, "read again once readable");
});

test("diagnostics: found / version / missing fields, no stats or ids in the summary", () => {
  const h = data.dataHealth("-1");
  assert.equal(h.loaded, true);
  assert.equal(h.player.found, true);
  assert.equal(h.player.onDisk, true);
  assert.equal(h.player.dataVersion, 28);
  assert.deepEqual(h.player.missing, []);
  assert.deepEqual(mig.missingFields({ id: "x", name: "y" }).includes("elo"), true);
});

test("/datacheck text shows the essentials", async () => {
  const { dataCheckText } = await import("../packs/TierPVP_BP/scripts/datadiag.js");
  const txt = dataCheckText(data.dataHealth("-1"), { name: "Vet", playtimeOk: true }, (l) => (l === "pre_v2_7_1" ? { count: 1 } : undefined));
  assert.match(txt, /Storage readable: §ayes/);
  assert.match(txt, /pre_v2_7_1§7 \(1\)/);
  assert.match(txt, /missing fields: §anone/);
});

test("hasProgress / mergeRecovered", () => {
  assert.equal(mig.hasProgress(VET, 750), true);
  assert.equal(mig.hasProgress({ elo: 750, peak: 750, kills: 0, kits: {} }, 750), false);
  assert.equal(mig.hasProgress({ elo: 1000, peak: 1000 }, 750), false, "untouched V2 default");
  const m = mig.mergeRecovered(VET, { ...VET, elo: 750, kills: 0, cos: { titles: ["veteran"] }, seenV27: true });
  assert.equal(m.elo, 1400);
  assert.deepEqual(m.cos.titles.sort(), ["rookie", "veteran"]);
  assert.equal(m.seenV27, true);
});

test("a fully played profile stays far below the 32 767-character property limit", async () => {
  const { KITS } = await import("../packs/TierPVP_BP/scripts/kits.js");
  const { QUESTS } = await import("../packs/TierPVP_BP/scripts/questlogic.js");
  const { TITLES, TRAILS, CELEBRATIONS } = await import("../packs/TierPVP_BP/scripts/cosmetics.js");
  const p = { ...VET, kits: {}, layouts: {} };
  for (const k of KITS) {
    p.kits[k.id] = { e: 1999, k: 99999, d: 99999, w: 99999, l: 99999, g: 99999 };
    p.layouts[k.id] = Object.fromEntries(Array.from({ length: 36 }, (_, i) => [i, 35 - i]));
    p.layouts[`${k.id}:variant`] = p.layouts[k.id];
  }
  p.quests = { active: "", prog: Object.fromEntries(QUESTS.map((q) => [q.id, { a: 999, b: 999, c: 999 }])), done: QUESTS.map((q) => q.id), claimed: QUESTS.map((q) => q.id), started: Object.fromEntries(QUESTS.map((q) => [q.id, Date.now()])) };
  p.cos = { title: "x", flash: "y", titles: Object.keys(TITLES), flashes: Array(20).fill("flash_id_long"), companion: "", companions: Array(10).fill("companion") };
  p.fx = { trail: "", trails: Object.keys(TRAILS), celebration: "", celebrations: Object.keys(CELEBRATIONS) };
  p.feats = { best: 999, ms: { 3: 999, 5: 999, 10: 999, 15: 999, 20: 999, 25: 999, 30: 999 }, recent: Array(10).fill({ n: 99, kit: "berserker", at: Date.now() }), kits: KITS.map((k) => k.id), flawless: 999, slain: 999 };
  p.clTimes = Array(50).fill(Date.now());
  const n = JSON.stringify(p).length;
  assert.ok(n < 29000, `max profile ${n} chars (limit 32767)`);
});

test("source: every save path goes through the guarded save()", () => {
  const src = readFileSync(new URL("../packs/TierPVP_BP/scripts/data.js", import.meta.url), "utf8");
  const direct = src.match(/setDynamicProperty\(KEY_PREFIX \+ [^,]+, (?!undefined)/g) ?? [];
  assert.equal(direct.length, 1, "only save() writes profile keys");
});
