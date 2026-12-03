// V2.12: Piccolo mountain (AFK garden), quest CAPED AURA, the CAPE cosmetic and
// the CAPE AURA flash unlock. Simulated - see docs/CHANGELOG.md for the
// real-Education checklist (the attachable's look / swish can only be judged in game).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const { CONFIG } = await import("../packs/TierPVP_BP/scripts/config.js");
const QL = await import("../packs/TierPVP_BP/scripts/questlogic.js");
const { FLASHES, hasFlash, hasCape, grantUnlocks, cosOf } = await import("../packs/TierPVP_BP/scripts/cosmetics.js");
const CAPE = await import("../packs/TierPVP_BP/scripts/cape.js");
const { session } = await import("../packs/TierPVP_BP/scripts/state.js");
const { piccoloMountain, AFK_MAP } = await import("../packs/TierPVP_BP/scripts/maps.js");

const R = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const J = (p) => JSON.parse(R(p));
const prof = (o = {}) => ({ id: "p1", name: "P", elo: 1000, peak: 1000, kills: 0, ...o });

/** Records blocks placed by a map builder. */
function recorder() {
  const cells = new Map();
  const put = (x, y, z, b) => cells.set(`${x},${y},${z}`, typeof b === "string" ? b : b?.id);
  return {
    cells,
    set: put,
    box(x0, y0, z0, x1, y1, z1, b) {
      for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++) put(x, y, z, b);
    },
    walls() {},
    disc() {},
    fill() {},
  };
}

test("CAPED AURA: tracks itself (no need to start it), completes once, grants CAPE + CAPE AURA", () => {
  const def = QL.questById("caped_aura");
  assert.ok(def && def.auto && !def.secret);
  assert.deepEqual(def.rewards, { capes: ["piccolo"], flashes: ["cape_aura"] });
  const p = prof();
  assert.equal(QL.questsOf(p).active, "", "not the active quest");
  const r = QL.applyQuestEvent(p, { type: "piccolo" });
  assert.equal(r.completed.length, 1);
  assert.deepEqual(r.unlocked.flashes, ["cape_aura"]);
  assert.deepEqual(r.unlocked.capes, ["piccolo"]);
  assert.ok(hasCape(p) && hasFlash(p, "cape_aura"));
  const again = QL.applyQuestEvent(p, { type: "piccolo" });
  assert.equal(again.completed.length, 0, "never twice");
  assert.equal(cosOf(p).capes.length, 1);
  assert.equal(cosOf(p).flashes.filter((f) => f === "cape_aura").length, 1);
  // other events never complete it
  const q = prof();
  for (const ev of [{ type: "kill", mode: "ffa" }, { type: "parkour", route: "e" }, { type: "clutch" }]) QL.applyQuestEvent(q, ev);
  assert.equal(QL.isDone(q, "caped_aura"), false);
});

test("CAPE AURA is retroactive (join repair) and nothing is overwritten", () => {
  const p = prof({ cos: { title: "rookie", flash: "spark", titles: ["rookie"], flashes: ["train_choke"], companion: "", companions: [] }, quests: { active: "", done: ["caped_aura"], claimed: ["caped_aura"], prog: {} } });
  const r = QL.repairRewards(p);
  assert.deepEqual(r.flashes, ["cape_aura"]);
  assert.deepEqual(r.capes, ["piccolo"]);
  assert.deepEqual(cosOf(p).flashes, ["train_choke", "cape_aura"]);
  assert.equal(cosOf(p).flash, "spark");
  assert.deepEqual(QL.repairRewards(p).flashes, [], "idempotent");
  assert.ok(FLASHES.cape_aura && /CAPED AURA/.test(FLASHES.cape_aura.how));
});

test("cape save data: only written once granted; unknown cape ids ignored; toggle saved on the profile", () => {
  const p = prof();
  cosOf(p);
  assert.equal("capes" in p.cos, false, "no new field for players without a cape");
  assert.deepEqual(grantUnlocks(p, { capes: ["bogus"] }).capes, undefined);
  assert.equal("capes" in p.cos, false);
  grantUnlocks(p, { capes: ["piccolo"] });
  assert.equal(CAPE.capeOn(p), true, "on by default once owned");
  assert.equal(CAPE.setCapeOn(p, false), false);
  assert.equal(CAPE.capeOn(p), false);
  assert.equal(CAPE.setCapeOn(p, true), true);
  assert.equal(CAPE.setCapeOn(prof(), true), false, "non-owners can't switch it on");
});

function fakePlayer(mode) {
  const eq = new Map();
  const pl = { id: `cp-${mode}-${Math.random()}`, typeId: "minecraft:player", isValid: true, getComponent: (n) => (n === "minecraft:equippable" ? { getEquipment: (s) => eq.get(s), setEquipment: (s, v) => (v ? eq.set(s, v) : eq.delete(s)) } : undefined) };
  session(pl).mode = mode;
  return { pl, eq };
}

test("cape worn in the lobby / AFK only, slot-locked, never replaces another chest item", () => {
  const owner = prof({ cos: { title: "", flash: "", titles: [], flashes: [], companion: "", companions: [], capes: ["piccolo"] } });
  for (const mode of ["lobby", "afk"]) {
    const { pl, eq } = fakePlayer(mode);
    CAPE.applyCape(pl, owner);
    assert.equal(eq.get("Chest")?.typeId, "tpvp:cape", mode);
    assert.equal(eq.get("Chest").lockMode, "slot");
    CAPE.applyCape(pl, owner);
    assert.equal(eq.size, 1, "idempotent");
  }
  for (const mode of ["ffa", "duel", "iceboat", "practice"]) {
    const { pl, eq } = fakePlayer(mode);
    CAPE.applyCape(pl, owner);
    assert.equal(eq.get("Chest"), undefined, `${mode}: never in a fight`);
  }
  const { pl, eq } = fakePlayer("lobby");
  eq.set("Chest", { typeId: "minecraft:diamond_chestplate" });
  CAPE.applyCape(pl, owner);
  assert.equal(eq.get("Chest").typeId, "minecraft:diamond_chestplate", "an existing chest item is never replaced");
  // switching it off / leaving the lobby takes it off
  const b = fakePlayer("lobby");
  CAPE.applyCape(b.pl, owner);
  session(b.pl).mode = "ffa";
  CAPE.applyCape(b.pl, owner);
  assert.equal(b.eq.get("Chest"), undefined);
  // the lobby inventory guard keeps the cape; resetPlayer (every fight start) still clears the chest
  const ka = R("packs/TierPVP_BP/scripts/kitapply.js");
  assert.match(ka, /cur && !\(slot === EquipmentSlot\.Chest && isCapeItem\(cur\)\)/);
  assert.match(ka, /for \(const slot of \[EquipmentSlot\.Head, EquipmentSlot\.Chest, EquipmentSlot\.Legs, EquipmentSlot\.Feet, EquipmentSlot\.Offhand\]\) eq\.setEquipment\(slot, undefined\);/);
});

test("Piccolo proximity: on the summit next to the statue only", () => {
  const c = CONFIG.world.afk;
  const s = CAPE.piccoloSpot(c);
  assert.equal(CAPE.nearPiccolo({ x: s.x + 1.5, y: s.y, z: s.z - 1 }, c), true);
  assert.equal(CAPE.nearPiccolo({ x: s.x, y: s.y, z: s.z - 2.9 }, c), true);
  assert.equal(CAPE.nearPiccolo({ x: s.x, y: s.y, z: s.z - 3.2 }, c), false, "too far");
  assert.equal(CAPE.nearPiccolo({ x: s.x + 1, y: c.y + 1, z: s.z - 1 }, c), false, "at the foot of the mountain");
  assert.equal(CAPE.nearPiccolo({ x: c.x + 0.5, y: c.y + 1, z: c.z + 0.5 }, c), false, "garden plaza");
  assert.equal(CAPE.nearPiccolo(undefined, c), false);
  assert.equal(CAPE.nearPiccolo({ x: NaN, y: 0, z: 0 }, c), false);
});

test("Piccolo mountain: inside the garden, clear of the spawn ring / pond / tree; statue where cape.js looks; climbable", () => {
  const c = { x: 0, y: 100, z: 0 };
  const rec = recorder();
  piccoloMountain(rec, c.x, c.y, c.z);
  const H = CONFIG.world.afkRadius + AFK_MAP.pad;
  for (const k of rec.cells.keys()) {
    const [x, , z] = k.split(",").map(Number);
    assert.ok(Math.abs(x) < H && Math.abs(z) < H, `inside the hedge: ${k}`);
    assert.ok(Math.hypot(x, z) > 6, `clear of the plaza / spawn ring: ${k}`);
    assert.ok(!(Math.abs(x - 5) <= 2 && Math.abs(z + 4) <= 2), "not in the pond");
  }
  const P = CAPE.PICCOLO;
  assert.equal(rec.cells.get(`${P.dx},${c.y + P.top},${P.dz}`), "minecraft:moss_block", "summit block under the statue");
  assert.equal(rec.cells.get(`${P.dx},${c.y + P.top + 1},${P.dz}`), "minecraft:brown_concrete", "statue feet");
  assert.equal(rec.cells.get(`${P.dx},${c.y + P.top + 5},${P.dz}`), "minecraft:lime_concrete", "head");
  // terraces climb 1 block at a time (Adventure-mode jump)
  for (let x = 5; x <= 10; x++) {
    let prev = c.y;
    for (let z = 5; z <= 7; z++) {
      let top = c.y;
      while (rec.cells.has(`${x},${top + 1},${z}`) && top < c.y + 3) top++;
      assert.ok(top - prev <= 1, `step at ${x},${z}`);
      prev = top;
    }
  }
  assert.ok(R("packs/TierPVP_BP/scripts/config.js").includes("afkVersion: 2"), "the garden rebuilds once (only the AFK garden)");
  const lobby = R("packs/TierPVP_BP/scripts/lobby.js");
  assert.match(lobby, /if \(s\.mode === "afk" && !s\.piccoloDone\) piccoloCheck\(pl, s\);/, "proximity rides the existing 1 s loop");
  assert.match(lobby, /if \(afkPlayers\) piccoloAura\(tick\);/);
  assert.doesNotMatch(R("packs/TierPVP_BP/scripts/cape.js"), /runInterval/, "no new tick loop");
});

test("cape resource / behaviour files: item, attachable, geometry, animations, controller, textures", () => {
  const item = J("packs/TierPVP_BP/items/tpvp_cape.json")["minecraft:item"];
  assert.equal(item.description.identifier, "tpvp:cape");
  assert.equal(item.components["minecraft:wearable"].slot, "slot.armor.chest");
  assert.equal(item.components["minecraft:wearable"].protection, 0, "cosmetic only");
  const att = J("packs/TierPVP_RP/attachables/tpvp_cape.json")["minecraft:attachable"].description;
  assert.equal(att.identifier, "tpvp:cape");
  const geo = J("packs/TierPVP_RP/models/entity/tpvp_cape.geo.json")["minecraft:geometry"][0];
  assert.equal(geo.description.identifier, att.geometry.default);
  assert.ok(geo.bones.some((b) => b.name === "body") && geo.bones.some((b) => b.name === "tpvp_cape" && b.parent === "body"));
  const anims = J("packs/TierPVP_RP/animations/tpvp_cape.animation.json").animations;
  const ctrl = J("packs/TierPVP_RP/animation_controllers/tpvp_cape.animation_controllers.json").animation_controllers;
  for (const [k, v] of Object.entries(att.animations)) assert.ok(anims[v] || ctrl[v], `${k} -> ${v}`);
  assert.equal(anims["animation.tpvp_cape.rest"].animation_length, 2.0, "2 s still before the swish");
  const st = ctrl["controller.animation.tpvp_cape"].states;
  assert.ok(st.resting.transitions.some((t) => t.swish === "query.all_animations_finished"));
  assert.ok(st.swish.transitions.some((t) => t.moving), "back to normal when moving");
  assert.ok(existsSync(new URL(`../packs/TierPVP_RP/${att.textures.default}.png`, import.meta.url)));
  const it = J("packs/TierPVP_RP/textures/item_texture.json").texture_data.tpvp_cape.textures;
  assert.ok(existsSync(new URL(`../packs/TierPVP_RP/${it}.png`, import.meta.url)));
});

test("save audit: export/import keeps capes + the cape toggle; a merge never drops cos fields", async () => {
  const T = await import("../packs/TierPVP_BP/scripts/transfer.js");
  const raw = { name: "P", cos: { title: "", flash: "cape_aura", titles: [], flashes: ["cape_aura"], capes: ["piccolo", "bogus"], cape: "" } };
  const clean = T.cleanV24Fields(raw, "P", []);
  assert.deepEqual(clean.cos.capes, ["piccolo"], "unknown cape ids dropped, known kept");
  assert.equal(clean.cos.cape, "", "the OFF choice survives an export");
  assert.equal("capes" in T.cleanV24Fields({ name: "Q", cos: { titles: [], flashes: [] } }, "Q", []).cos, false, "no field for players without a cape");
  // merging an import into an existing profile keeps the existing cape + toggle + unknown fields
  const existing = { cos: { title: "x", flash: "", titles: ["x"], flashes: ["spark2"], capes: ["piccolo"], cape: "", futureField: 7 } };
  const incoming = { cos: { title: "", flash: "", titles: [], flashes: ["jesus"] } };
  const m = T.mergeV24(JSON.parse(JSON.stringify(incoming)), existing);
  assert.deepEqual(m.cos.capes, ["piccolo"]);
  assert.equal(m.cos.cape, "");
  assert.equal(m.cos.futureField, 7, "unknown fields are kept");
  assert.ok(m.cos.flashes.includes("jesus") && m.cos.flashes.includes("spark2"));
  // capes only on the import side are added
  const m2 = T.mergeV24({ cos: { title: "", flash: "", titles: [], flashes: [], capes: ["piccolo"] } }, { cos: { title: "", flash: "", titles: [], flashes: [] } });
  assert.deepEqual(m2.cos.capes, ["piccolo"]);
  const add = T.v24Additions({ cos: { title: "", flash: "", titles: [], flashes: [], capes: ["piccolo"], cape: "" } }, { cos: { title: "", flash: "", titles: [], flashes: ["jesus"], capes: ["piccolo"], cape: "piccolo" } });
  assert.equal(add.cos.cape, "", "a kept player's own toggle never changes");
});

test("CAPED AURA reads as AUTO (never started, never replaces the active quest); cape reward listed; cape kept on death", async () => {
  const QL2 = await import("../packs/TierPVP_BP/scripts/questlogic.js");
  const def = QL2.questById("caped_aura");
  const p = { cos: {}, quests: { active: "warm_up", done: [], claimed: [], prog: {}, started: {} } };
  assert.equal(QL2.questStatus(p, def), "auto");
  const r = QL2.startQuest(p, "caped_aura");
  assert.equal(r.ok, false);
  assert.equal(QL2.questsOf(p).active, "warm_up", "active quest untouched");
  const { readFileSync: rf } = await import("node:fs");
  const ui = rf(new URL("../packs/TierPVP_BP/scripts/v24ui.js", import.meta.url), "utf8");
  assert.match(ui, /def\.rewards\.capes \?\? \[\]/, "quest detail lists the cape reward");
  assert.match(ui, /auto: "§3AUTO"/);
  assert.match(ui, /auto: "textures\/items\/compass_item"/);
  const cape = rf(new URL("../packs/TierPVP_BP/scripts/cape.js", import.meta.url), "utf8");
  assert.match(cape, /st\.keepOnDeath = true;/, "a lobby death never drops the cape for someone else");
});
