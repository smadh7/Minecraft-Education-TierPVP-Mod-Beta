// V2.8 pets, lobby corners and Binding Vows: pure rules (vowlogic.js,
// cornerlogic.js, companion.js helpers) + static checks that every asset /
// entity / render controller referenced exists. NOT an in-game test: the
// models, billboard rotation and following still need checking in game.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { VOWS, VOW_IDS, vowsOf, bindVow, abandonVow, applyVowEvent, BROKEN_COOLDOWN_MS } from "../packs/TierPVP_BP/scripts/vowlogic.js";
import { boardAt, noteSeen, knock, inCorner, BRAINROT_BOX, DUO_BOX, CORNER_ENTITIES, duoLine, BOARD_COUNT } from "../packs/TierPVP_BP/scripts/cornerlogic.js";
import { wantedFollowers, sideOffsetDir } from "../packs/TierPVP_BP/scripts/companion.js";
import { COMPANIONS, TEMP_COMPANIONS, TITLES, grantUnlocks, cosOf } from "../packs/TierPVP_BP/scripts/cosmetics.js";
import { QUESTS } from "../packs/TierPVP_BP/scripts/questlogic.js";
import { LOBBY2_NPCS, LOBBY2_HOLOS } from "../packs/TierPVP_BP/scripts/lobbymap.js";
import { cleanV27Fields, mergeV24 } from "../packs/TierPVP_BP/scripts/transfer.js";
import { hasProgress } from "../packs/TierPVP_BP/scripts/migrate.js";

const R = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const J = (p) => JSON.parse(R(p));
const src = (f) => R(`packs/TierPVP_BP/scripts/${f}`);

test("pets: every pet companion maps to a tpvp:pet variant with a texture + geometry", () => {
  const rc = J("packs/TierPVP_RP/render_controllers/tpvp.render_controllers.json").render_controllers["controller.render.tpvp_pet"];
  const ce = J("packs/TierPVP_RP/entity/pet.entity.json")["minecraft:client_entity"].description;
  const geo = J("packs/TierPVP_RP/models/entity/tpvp_pets.geo.json")["minecraft:geometry"].map((g) => g.description.identifier);
  const skins = rc.arrays.textures["Array.skins"];
  const geos = rc.arrays.geometries["Array.geos"];
  assert.equal(skins.length, 6);
  assert.equal(geos.length, 6);
  for (const t of skins) {
    const key = t.replace("Texture.", "");
    assert.ok(ce.textures[key], key);
    assert.ok(existsSync(new URL(`../packs/TierPVP_RP/${ce.textures[key]}.png`, import.meta.url)), ce.textures[key]);
  }
  for (const g of geos) assert.ok(geo.includes(ce.geometry[g.replace("Geometry.", "")]), g);
  for (const a of Object.values(ce.animations)) assert.ok(R("packs/TierPVP_RP/animations/tpvp_pets.animation.json").includes(`"${a}"`), a);
  const bp = J("packs/TierPVP_BP/entities/pet.json")["minecraft:entity"];
  for (const c of [...Object.values(COMPANIONS), ...Object.values(TEMP_COMPANIONS)]) {
    if (!c.entity) continue;
    assert.equal(c.entity, "tpvp:pet");
    assert.ok(bp.events[`tpvp:variant_${c.variant}`], `${c.id} variant event`);
    assert.ok(c.variant < skins.length);
  }
  assert.equal(bp.components["minecraft:physics"].has_gravity, false);
  assert.equal(bp.components["minecraft:damage_sensor"].triggers[0].deals_damage, "no");
  assert.ok(bp.events["tpvp:statue"] && bp.events["tpvp:small"]);
  const bb = J("packs/TierPVP_BP/entities/billboard.json")["minecraft:entity"];
  for (let i = 0; i < BOARD_COUNT; i++) {
    assert.ok(bb.events[`tpvp:variant_${i}`]);
    assert.ok(existsSync(new URL(`../packs/TierPVP_RP/textures/entity/tpvp/billboard_${i}.png`, import.meta.url)));
  }
  const lang = R("packs/TierPVP_RP/texts/en_US.lang");
  assert.match(lang, /entity\.tpvp:pet\.name=/);
  assert.match(lang, /entity\.tpvp:billboard\.name=/);
});

test("pets: Nanami's companion is the CLEAVER (no suit and tie), unlocked by CLOCKED OUT", () => {
  assert.equal(COMPANIONS.cleaver.name, "NANAMI'S CLEAVER");
  assert.doesNotMatch(JSON.stringify(COMPANIONS), /suit|tie\b/i);
  const q = QUESTS.find((d) => d.id === "nanami_3");
  assert.deepEqual(q.rewards.companions, ["cleaver"]);
  // temporary companions are never unlockable / stored
  for (const id of Object.keys(TEMP_COMPANIONS)) assert.equal(COMPANIONS[id], undefined);
  const p = { cos: {} };
  assert.deepEqual(grantUnlocks(p, { companions: ["leader_a"] }).companions, [], "duo can't be granted");
  assert.deepEqual(grantUnlocks(p, { companions: ["cosmic_orb"] }).companions, ["cosmic_orb"]);
  assert.deepEqual(grantUnlocks(p, { companions: ["cosmic_orb"] }).companions, [], "only once");
  assert.deepEqual(cosOf(p).companions, ["cosmic_orb"]);
  assert.match(src("events.js"), /companions: \["cosmic_orb"\]/);
});

test("companion followers: equipped + temporary duo on both sides, expiry", () => {
  assert.deepEqual(wantedFollowers("cleaver", undefined, 10).map((f) => f.key), ["c:cleaver"]);
  const duo = { ids: ["leader_a", "leader_b"], until: 100 };
  const w = wantedFollowers("sahur", duo, 50);
  assert.deepEqual(w.map((f) => f.key), ["c:sahur", "t:leader_a", "t:leader_b"]);
  assert.ok(w[1].side < 0 && w[2].side > 0);
  assert.deepEqual(wantedFollowers(undefined, duo, 100), [], "expired");
  const o = sideOffsetDir({ x: 0, z: 1 }, 1);
  assert.ok(Math.abs(o.x + 1) < 1e-9 && Math.abs(o.z) < 1e-9);
});

test("corners: billboard rotation, watching every picture, three knocks", () => {
  assert.equal(boardAt(0, 120), 0);
  assert.equal(boardAt(119, 120), 0);
  assert.equal(boardAt(120, 120), 1);
  assert.equal(boardAt(120 * 5, 120), 0);
  const seen = [];
  for (let i = 0; i < BOARD_COUNT - 1; i++) assert.equal(noteSeen(seen, i), false);
  assert.equal(noteSeen(seen, 1), false, "repeat doesn't count");
  assert.equal(noteSeen(seen, 99), false, "bogus index ignored");
  assert.equal(noteSeen(seen, BOARD_COUNT - 1), true);
  let k = knock([], 0, 60);
  k = knock(k.knocks, 10, 60);
  assert.equal(k.done, false);
  assert.equal(knock(k.knocks, 200, 60).done, false, "too slow: window restarts");
  assert.equal(knock(k.knocks, 20, 60).done, true);
  assert.ok(inCorner({ x: -30, z: 30 }, BRAINROT_BOX));
  assert.ok(!inCorner({ x: 30, z: 30 }, BRAINROT_BOX));
  assert.ok(inCorner({ x: 30, z: 30 }, DUO_BOX));
  for (const e of CORNER_ENTITIES) assert.ok(inCorner(e, e.x < 0 ? BRAINROT_BOX : DUO_BOX), e.id);
  assert.match(duoLine({ a: 3, b: "x" }), /Trump §f3 .*Netanyahu §f0/);
  for (const id of ["brainrot", "duo", "vows"]) assert.ok(LOBBY2_HOLOS[id]);
  assert.ok(TITLES.brainrot && TITLES.raining_elo && TITLES.bound_by_vows && TITLES.vow_keeper);
  // corners never touch blocks
  assert.doesNotMatch(src("corners.js"), /setBlock|fill |queueBuild|setType/);
});

test("vows: bind / break / keep / cooldown / rewards (legit events only)", () => {
  const p = {};
  const t0 = 1_000_000;
  assert.equal(bindVow(p, "nope", t0).ok, false);
  assert.equal(bindVow(p, "last_breath", t0).ok, true);
  assert.equal(bindVow(p, "restraint", t0).ok, false, "one at a time");
  assert.equal(applyVowEvent(p, { type: "kill", legit: false, health: 0.1 }, t0).changed, false, "farmed kills never count");
  assert.equal(applyVowEvent(p, { type: "kill", legit: true, health: 0.9 }, t0).changed, false);
  applyVowEvent(p, { type: "kill", legit: true, health: 0.2 }, t0);
  assert.equal(vowsOf(p).prog, 1);
  // V2.11: dying resets Last Breath's progress, it no longer breaks it
  const rs = applyVowEvent(p, { type: "death" }, t0);
  assert.equal(rs.reset, "last_breath");
  assert.equal(vowsOf(p).active, "last_breath");
  assert.equal(vowsOf(p).prog, 0);
  assert.equal(abandonVow(p, t0), true);
  assert.equal(bindVow(p, "last_breath", t0 + 1000).ok, false, "cooldown");
  assert.equal(bindVow(p, "single_blade", t0 + BROKEN_COOLDOWN_MS + 1).ok, true);
  assert.equal(applyVowEvent(p, { type: "kill", legit: true, weapon: "minecraft:bow" }, t0).broken, "single_blade");
  const t1 = t0 + 3 * BROKEN_COOLDOWN_MS;
  bindVow(p, "single_blade", t1);
  let r;
  for (let i = 0; i < VOWS.single_blade.need; i++) r = applyVowEvent(p, { type: "kill", legit: true, weapon: "minecraft:netherite_sword" }, t1);
  assert.equal(r.kept, "single_blade");
  assert.deepEqual(r.rewards, { titles: ["vow_keeper"], companions: [] });
  assert.equal(bindVow(p, "single_blade", t1).ok, false, "kept already");
  for (const id of ["last_breath", "restraint"]) {
    assert.equal(bindVow(p, id, t1).ok, true);
    for (let i = 0; i < VOWS[id].need; i++) r = applyVowEvent(p, id === "restraint" ? { type: "duelWin", legit: true } : { type: "kill", legit: true, health: 0.1 }, t1);
  }
  assert.deepEqual(r.rewards, { titles: ["vow_keeper", "bound_by_vows"], companions: ["vow_spirit"] });
  assert.deepEqual([...vowsOf(p).kept].sort(), [...VOW_IDS].sort());
  // abandon = broken
  const q = {};
  bindVow(q, "restraint", t0);
  assert.equal(applyVowEvent(q, { type: "duelLoss" }, t0).broken, "restraint");
  bindVow(q, "last_breath", t0 + BROKEN_COOLDOWN_MS);
  assert.equal(abandonVow(q, t0 + BROKEN_COOLDOWN_MS), true);
  assert.ok(vowsOf(q).cd > t0 + BROKEN_COOLDOWN_MS);
  // damaged data never throws, never invents progress
  const bad = { vows: { active: "zzz", prog: -4, kept: ["x", "restraint", "restraint"], cd: "soon" } };
  assert.deepEqual(vowsOf(bad), { active: "", prog: 0, kept: ["restraint"], cd: 0, legacy_active: "zzz", legacy_kept: ["x"] }, "V2.11: unknown values kept aside");
});

test("vows: persistence (export clean, import merge, progress detection) + wiring", () => {
  const out = cleanV27Fields({ vows: { active: "restraint", prog: 2, kept: ["last_breath", "junk"], cd: 0 } }, "A");
  assert.deepEqual(out.vows, { active: "restraint", prog: 2, kept: ["last_breath"], cd: 0, legacy_kept: ["junk"] }, "V2.11: unknown ids travel along, never lost");
  assert.equal(cleanV27Fields({ vows: {} }).vows, undefined, "empty record not written");
  assert.equal(hasProgress({ vows: { kept: ["restraint"] } }, 1000), true);
  assert.match(src("transfer.js"), /"fx", "vows"\]/);
  assert.match(src("data.js"), /"pk", "fx", "vows"\]/, "stats reset keeps kept vows");
  assert.ok(typeof mergeV24 === "function");
  const npc = LOBBY2_NPCS.find((n) => n.id === "vows");
  assert.equal(npc.action, "vows");
  assert.match(src("ui.js"), /case "vows":\s*\n\s*return vowsMenu\(player\)/);
  assert.match(src("duels.js"), /type: "duelLoss"/);
  assert.match(src("combat.js"), /emitV24\(\{ type: "death"/);
  assert.match(src("main.js"), /import "\.\/vows\.js"/);
  assert.match(src("main.js"), /import "\.\/corners\.js"/);
  // vows never touch Elo
  assert.doesNotMatch(src("vows.js") + src("vowlogic.js"), /adjustElo|\.elo\b/);
});
