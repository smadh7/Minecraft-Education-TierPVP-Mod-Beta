// V2.6 kit audit regressions (docs/KIT_AUDIT_V2.6.md). Crystal C1: end-crystal
// and respawn-anchor kills credit the player who set them off. Pure ledger
// rules + combat.js wiring against a SIMULATED engine (recorded event
// subscriptions, fake players/crystals). In-game check still needed: that the
// engine reports the crystal as damagingEntity / anchors as blockExplosion.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { world, system, Player } from "@minecraft/server";

const subs = { after: {}, before: {} };
const signal = (bucket, name) => ({ subscribe: (f) => ((subs[bucket][name] ??= []).push(f), f), unsubscribe: () => {} });
world.afterEvents = new Proxy({}, { get: (_t, n) => signal("after", String(n)) });
world.beforeEvents = new Proxy({}, { get: (_t, n) => signal("before", String(n)) });
system.runInterval = () => 0;
system.runTimeout = () => 0;
system.run = () => 0;
let players = [];
world.getAllPlayers = () => players;
world.getDimension = () => ({ getEntities: () => [], spawnParticle: () => {}, runCommand: () => ({ successCount: 1 }), getBlock: () => undefined });
const fire = (b, n, ev) => {
  for (const f of subs[b][n] ?? []) f(ev);
  return ev;
};

const B = await import("../packs/TierPVP_BP/scripts/blastcredit.js");
await import("../packs/TierPVP_BP/scripts/combat.js");
const { session } = await import("../packs/TierPVP_BP/scripts/state.js");
const { KITS, SPECIAL_KITS } = await import("../packs/TierPVP_BP/scripts/kits.js");
const arenas = await import("../packs/TierPVP_BP/scripts/arenas.js");

const ffa = arenas.FFA_ARENAS[0];
const C = ffa.center;
function fakePlayer(id, dx) {
  const p = Object.create(Player.prototype);
  Object.assign(p, { id, name: id, isValid: true, location: { x: C.x + dx, y: C.y + 1, z: C.z } });
  Object.assign(session(p), { mode: "ffa", arenaId: ffa.id, kitId: "crystal", protectedUntil: 0, lastAttacker: undefined });
  return p;
}
const crystal = (id, loc) => ({ id, typeId: "minecraft:end_crystal", isValid: true, location: loc });

// ---- pure ledger ---------------------------------------------------------------
test("C1 pure: a crystal belongs to its placer; whoever hits it owns the blast; chains inherit", () => {
  const L = B.createLedger();
  B.notePlacement(L, "Ann", { x: 0.5, y: 65, z: 0.5 }, 100);
  assert.equal(B.adoptCrystal(L, "c1", { x: 0.5, y: 65, z: 0.5 }, 101), "Ann");
  assert.equal(B.crystalCredit(L, "c1"), "Ann", "placer by default");
  B.noteCrystalHit(L, "c1", "Ben", 140);
  assert.equal(B.crystalCredit(L, "c1"), "Ben", "the hitter set it off");
  B.noteCrystalHit(L, "c2", B.crystalCredit(L, "c1"), 141); // c1's blast detonates c2
  assert.equal(B.crystalCredit(L, "c2"), "Ben");
  assert.equal(B.adoptCrystal(L, "c3", { x: 30, y: 65, z: 0 }, 102), undefined, "no click nearby: unowned");
  B.notePlacement(L, "Ann", { x: 0, y: 65, z: 0 }, 100);
  assert.equal(B.adoptCrystal(L, "c4", { x: 0, y: 65, z: 0 }, 100 + B.PLACE_TICKS + 1), undefined, "too late");
});

test("C1 pure: anchor blasts credit the detonating player, only nearby and only right away", () => {
  const L = B.createLedger();
  B.noteAnchorUse(L, "Cat", { x: 0, y: 64, z: 0 }, 200);
  assert.equal(B.anchorCredit(L, { x: 4, y: 64, z: 3 }, 201), "Cat");
  assert.equal(B.anchorCredit(L, { x: 40, y: 64, z: 0 }, 201), undefined, "too far");
  assert.equal(B.anchorCredit(L, { x: 1, y: 64, z: 0 }, 200 + B.ANCHOR_TICKS + 1), undefined, "too late");
  B.pruneLedger(L, 10_000);
  assert.equal(L.anchors.length, 0);
});

// ---- combat.js wiring (simulated) -------------------------------------------------
test("C1 runtime: a pure crystal kill credits the player who hit the crystal (no sword hit needed)", () => {
  const ann = fakePlayer("Ann", 0);
  const ben = fakePlayer("Ben", 4);
  players = [ann, ben];
  const c = crystal("cA", { x: C.x + 3, y: C.y + 1, z: C.z });
  // Ann hits the crystal (it is hurt = about to explode)
  fire("before", "entityHurt", { hurtEntity: c, damage: 1, cancel: false, damageSource: { cause: "entityAttack", damagingEntity: ann } });
  // The blast hurts Ben: the engine names the crystal as the damager.
  const ev = fire("before", "entityHurt", { hurtEntity: ben, damage: 12, cancel: false, damageSource: { cause: "entityExplosion", damagingEntity: c } });
  assert.equal(ev.cancel, false);
  assert.equal(session(ben).lastAttacker?.id, "Ann", "kill credit stored before the crystal disappears");
});

test("C1 runtime: your own crystal never credits you for hurting yourself; a placed crystal credits its placer", () => {
  const ann = fakePlayer("Ann2", 0);
  const ben = fakePlayer("Ben2", 4);
  players = [ann, ben];
  // Ann places a crystal on obsidian (click), the entity appears.
  fire("before", "playerInteractWithBlock", { isFirstEvent: true, player: ann, itemStack: { typeId: "minecraft:end_crystal" }, block: { typeId: "minecraft:obsidian", location: { x: C.x + 2, y: C.y, z: C.z } } });
  const c = crystal("cB", { x: C.x + 2.5, y: C.y + 1, z: C.z + 0.5 });
  fire("after", "entitySpawn", { entity: c });
  fire("before", "entityHurt", { hurtEntity: ann, damage: 8, cancel: false, damageSource: { cause: "entityExplosion", damagingEntity: c } });
  assert.equal(session(ann).lastAttacker, undefined, "no self credit");
  fire("before", "entityHurt", { hurtEntity: ben, damage: 8, cancel: false, damageSource: { cause: "entityExplosion", damagingEntity: c } });
  assert.equal(session(ben).lastAttacker?.id, "Ann2", "set off by its own blast / timer: the placer");
});

test("C1 runtime: anchor blast credits the detonating player; uncharged anchors and glowstone clicks don't", () => {
  const ann = fakePlayer("Ann3", 0);
  const ben = fakePlayer("Ben3", 3);
  players = [ann, ben];
  const anchor = (charge) => ({ typeId: "minecraft:respawn_anchor", location: { x: C.x + 1, y: C.y, z: C.z }, permutation: { getState: () => charge } });
  fire("before", "playerInteractWithBlock", { isFirstEvent: true, player: ann, itemStack: { typeId: "minecraft:glowstone" }, block: anchor(1) });
  fire("before", "entityHurt", { hurtEntity: ben, damage: 10, cancel: false, damageSource: { cause: "blockExplosion" } });
  assert.equal(session(ben).lastAttacker, undefined, "charging is not detonating");
  fire("before", "playerInteractWithBlock", { isFirstEvent: true, player: ann, itemStack: { typeId: "minecraft:netherite_sword" }, block: anchor(2) });
  fire("before", "entityHurt", { hurtEntity: ben, damage: 10, cancel: false, damageSource: { cause: "blockExplosion" } });
  assert.equal(session(ben).lastAttacker?.id, "Ann3");
});

test("C1 runtime: blast credit still respects arenas (no cross-arena credit)", () => {
  const ann = fakePlayer("Ann4", 0);
  const ben = fakePlayer("Ben4", 4);
  session(ann).arenaId = "elsewhere";
  players = [ann, ben];
  const c = crystal("cC", ben.location);
  fire("before", "entityHurt", { hurtEntity: c, damage: 1, cancel: false, damageSource: { cause: "entityAttack", damagingEntity: ann } });
  const ev = fire("before", "entityHurt", { hurtEntity: ben, damage: 12, cancel: false, damageSource: { cause: "entityExplosion", damagingEntity: c } });
  assert.equal(ev.cancel, true, "same rule as melee: must share the arena");
});

// ---- audit guards ------------------------------------------------------------------
test("explosions: FFA keeps map blocks; duel and practice pits take the blast (rebuilt after); practice marks itself dirty", async () => {
  await import("../packs/TierPVP_BP/scripts/protection.js");
  const blast = (a) => {
    const c = a.center;
    const blocks = [{ location: { x: c.x, y: c.y, z: c.z }, x: c.x, y: c.y, z: c.z }];
    let set;
    fire("before", "explosion", { getImpactedBlocks: () => blocks, setImpactedBlocks: (b) => (set = b) });
    return set;
  };
  assert.deepEqual(blast(ffa), [], "FFA: map blocks survive (only player-placed ones may break)");
  assert.equal(blast(arenas.DUEL_ARENAS[0]), undefined, "duel: unfiltered, rebuilt after every match");
  assert.equal(blast(arenas.PRACTICE_ARENAS[0]), undefined, "practice: unfiltered");
  const src = readFileSync(new URL("../packs/TierPVP_BP/scripts/protection.js", import.meta.url), "utf8");
  const handler = src.slice(src.indexOf("world.beforeEvents.explosion.subscribe"));
  assert.match(handler.slice(0, handler.indexOf("\n});")), /kind === "practice"\) \{\s*markPracticeDirty\(arena\.id\)/, "a practice blast marks the pit for a rebuild");
});

test("kit audit: the report covers every kit, the Animal kit and Trapper; kit ids unchanged", () => {
  const doc = readFileSync(new URL("../docs/KIT_AUDIT_V2.6.md", import.meta.url), "utf8");
  for (const k of [...KITS, ...SPECIAL_KITS]) if (!k.since) assert.ok(doc.includes(`\`${k.id}\``), `report covers ${k.id}`); // V2.7 kits: docs/KITS_V2.7.md
  assert.deepEqual(KITS.slice(0, 20).map((k) => k.id), ["sword", "axe", "uhc", "pot", "nethop", "smp", "crystal", "mace", "nodebuff", "debuff", "builduhc", "gapple", "combo", "sumo", "boxing", "archer", "soup", "diasmp", "spear", "classic"]);
});
