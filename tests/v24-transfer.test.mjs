// V2.4 export/import end to end on a mocked world store (SIMULATED, not in-game):
// a V2.4 export carries quests / unlocks / layouts / Mace variant; a player with
// identical stats only gets the new unlocks merged; a repeat import writes
// nothing; the before_import backup puts everything back (what /import -> Undo uses).
import { test } from "node:test";
import assert from "node:assert/strict";
import { world } from "@minecraft/server";

const store = new Map();
world.getDynamicPropertyIds = () => [...store.keys()];
world.getDynamicProperty = (k) => store.get(k);
world.setDynamicProperty = (k, v) => (v === undefined ? store.delete(k) : store.set(k, v));

const STATS = { elo: 1400, peak: 1450, kills: 60, deaths: 40, wins: 6, losses: 4, games: 110, streak: 0, bestStreak: 8, kits: { sword: { e: 1400, k: 60, d: 40, w: 6, l: 4, g: 110 } }, schema: 2, placed: true };
// Destination world B: Ann (V2.4 data of her own) + Old (a V2.3-era profile, migrated on load).
const ANN_B = { id: "-10", name: "Ann", ...STATS, settings: { hints: true, hud: true, questHud: false, watchFlashes: true }, mace: "noely", layouts: { sword: { 0: 4 } }, cos: { title: "duelist", flash: "", titles: ["duelist"], flashes: [] }, quests: { active: "nanami_1", prog: { nanami_1: { k: 3 } }, done: ["duelist"], claimed: ["duelist"], started: {} }, secret: { buttons: ["red"] }, dataVersion: 24, seenV24: true };
store.set("tpvp:p:-10", JSON.stringify(ANN_B));
store.set("tpvp:p:-20", JSON.stringify({ id: "-20", name: "Old", ...STATS, elo: 900, settings: { hints: true } }));

// Source world A.
const ANN_A = { id: "-99", name: "Ann", ...STATS, settings: { hints: true, hud: true }, mace: "fireworks", layouts: { sword: { 0: 7 }, axe: { 0: 2 } }, cos: { title: "rookie", flash: "ratio", titles: ["rookie", "champion"], flashes: ["ratio"] }, quests: { active: "", prog: { nanami_1: { k: 15 } }, done: ["first_blood", "nanami_1"], claimed: ["first_blood", "nanami_1"], started: {} }, secret: { buttons: ["green", "blue"] }, dataVersion: 24 };
const NEW_A = { id: "-98", name: "Newbie", ...STATS, elo: 1100, settings: { hints: true }, mace: "perma", cos: { title: "button_man", flash: "button", titles: ["button_man"], flashes: ["button"] }, quests: { active: "", prog: {}, done: ["button_lover"], claimed: ["button_lover"], started: {} }, secret: { buttons: ["red", "green", "blue"] }, dataVersion: 24 };

const T = await import("../packs/TierPVP_BP/scripts/transfer.js");
const data = await import("../packs/TierPVP_BP/scripts/data.js");
const ui = await import("../packs/TierPVP_BP/scripts/transferui.js");
const { CONFIG, ADDON_VERSION } = await import("../packs/TierPVP_BP/scripts/config.js");
const { migrateProfile, applyV22Defaults, applyV24Defaults } = await import("../packs/TierPVP_BP/scripts/migrate.js");
const ENV = { migrate: (r) => { const p = migrateProfile(r, CONFIG.elo).profile; applyV22Defaults(p); applyV24Defaults(p); return p; }, eloCfg: CONFIG.elo };

const exportA = () => T.buildExport({ profiles: [ANN_A, NEW_A], playtime: { "-99": 100 }, settings: undefined, id: "v24ab", app: ADDON_VERSION, schema: 2, label: "A", by: "MADHUP" });
const roundTrip = () => {
  const { parts } = T.encodeExport(exportA(), 100);
  const v = ui.readGroup(ui.groupParts([parts.join("\n")], undefined).groups[0]);
  assert.equal(v.ok, true);
  return v.export;
};
const plan = (exp) => T.planImport(exp, { profiles: data.allProfiles(), playtime: {} }, { policy: "skip", eloCfg: CONFIG.elo });

test("load: a V2.3-era profile in the world gets V2.4 defaults (pre_v2_4 backup first)", () => {
  const old = data.getProfile("-20");
  assert.equal(old.elo, 900);
  assert.deepEqual(old.cos, { title: "", flash: "", titles: [], flashes: [], companion: "", companions: [] }, "V2.4 + V2.4.1 defaults");
  assert.ok(data.backupExists("pre_v2_4") || data.backupExists("pre_v2_2"), "a backup exists before migrating");
});

test("V2.4 export round trip keeps the new fields (code -> parts -> export)", () => {
  const exp = roundTrip();
  const ann = exp.profiles.find((p) => p.name === "Ann");
  assert.equal(ann.mace, "fireworks");
  assert.deepEqual(ann.cos.titles, ["rookie"], "dynamic 'champion' is never carried over");
  assert.deepEqual(ann.quests.done, ["first_blood", "nanami_1"]);
  assert.deepEqual(ann.secret.buttons, ["green", "blue"]);
});

test("import: same stats -> only unlocks merged, local choices kept; new player restored with rewards", () => {
  const exp = roundTrip();
  const p = plan(exp);
  const annItem = p.items.find((i) => i.incoming.name === "Ann");
  assert.equal(annItem.action, "same");
  assert.equal(annItem.unlocks, true);
  assert.equal(p.counts.unlocks, 1);
  const res = ui.applyImport("MADHUP", exp, p, false);
  assert.equal(res.written, 2);
  const ann = data.getProfile("-10");
  assert.equal(ann.elo, 1400, "stats untouched");
  assert.deepEqual([...ann.cos.titles].sort(), ["duelist", "rookie"]);
  assert.deepEqual(ann.cos.flashes, ["ratio"]);
  assert.equal(ann.cos.title, "duelist", "her equipped title in this world stays");
  assert.equal(ann.mace, "noely", "her Mace variant in this world stays");
  assert.deepEqual(ann.layouts.sword, { 0: 4 });
  assert.deepEqual(ann.layouts.axe, { 0: 2 }, "a layout she didn't have here is added");
  assert.equal(ann.settings.questHud, false);
  assert.equal(ann.quests.active, "", "nanami_1 is done now, so it can't stay active");
  assert.deepEqual([...ann.quests.done].sort(), ["duelist", "first_blood", "nanami_1"]);
  assert.deepEqual([...ann.secret.buttons].sort(), ["blue", "green", "red"]);
  const nb = data.findProfileByName("Newbie");
  assert.equal(nb.cos.title, "button_man");
  assert.ok(nb.quests.claimed.includes("button_lover"));
});

test("import again: nothing new -> nothing written, no duplicate unlocks", () => {
  const before = JSON.stringify(data.allProfiles().map((p) => [p.id, p.cos, p.quests]));
  const p = plan(roundTrip());
  assert.equal(p.counts.unlocks, 0);
  assert.equal(ui.applyImport("MADHUP", roundTrip(), p, false).written, 0);
  assert.equal(JSON.stringify(data.allProfiles().map((p) => [p.id, p.cos, p.quests])), before);
  assert.equal(data.getProfile("-10").cos.titles.filter((t) => t === "rookie").length, 1);
});

test("undo path: the before_import backup restores Ann's merged unlocks too", () => {
  // Put Ann back to her pre-import state, then import once more and undo.
  data.importProfile(JSON.parse(JSON.stringify(ANN_B)));
  assert.deepEqual(data.getProfile("-10").cos.titles, ["duelist"]);
  const exp = roundTrip();
  const p = plan(exp);
  ui.applyImport("MADHUP", exp, p, false);
  assert.ok(data.getProfile("-10").cos.titles.includes("rookie"));
  data.restoreBackup("before_import");
  const ann = data.getProfile("-10");
  assert.deepEqual(ann.cos.titles, ["duelist"], "unlock merge undone");
  assert.equal(ann.secret.buttons.length, 1);
});

test("restoring the pre_v2_4 backup (V2.3-shaped data) still gives complete V2.4 profiles", () => {
  data.writeBackup("v23_shape", [JSON.stringify({ id: "-30", name: "Legacy", ...STATS, settings: { hints: true } })]);
  data.restoreBackup("v23_shape");
  const p = data.getProfile("-30");
  assert.deepEqual(p.quests.done, []);
  assert.ok(p.dataVersion >= 25, "V2.4.1+ data version (V2.5 = 26)");
});
