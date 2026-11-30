// V2.8 combat: bow damage x2.5 and attribute-swap VFX + 0.5 Elo per valid
// swap (anti-farm caps). Pure rules + the wiring in combat.js / bow.js.
// NOT an in-game test: the arrow marking (entitySpawn + projectile owner +
// held bow) and the particles must be checked in Minecraft Education.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { world } from "@minecraft/server";

const handlers = {};
const capture = (scope) => new Proxy({}, { get: (_t, name) => ({ subscribe: (f) => ((handlers[`${scope}.${String(name)}`] ??= []).push(f), f), unsubscribe: () => {} }) });
world.beforeEvents = capture("before");
world.afterEvents = capture("after");

const { CONFIG } = await import("../packs/TierPVP_BP/scripts/config.js");
const B = await import("../packs/TierPVP_BP/scripts/bow.js");
const S = await import("../packs/TierPVP_BP/scripts/swaplogic.js");
const src = (f) => readFileSync(new URL(`../packs/TierPVP_BP/scripts/${f}`, import.meta.url), "utf8");

test("bow: arrows shot from a bow by a player deal 2.5x; crossbow / unmarked arrows unchanged", () => {
  assert.equal(CONFIG.combat.bowDamageMult, 2.5);
  assert.equal(B.bowDamage(4), 10);
  assert.equal(B.bowDamage(0), 0);
  assert.equal(B.bowDamage(4, -1), 4, "bad multiplier = no change");
  const arrow = (marked, typeId = "minecraft:arrow") => ({ typeId, getDynamicProperty: (k) => (k === B.BOW_PROP && marked ? true : undefined) });
  const ev = (proj, damage) => ({ damage, damageSource: { damagingProjectile: proj } });
  const e1 = ev(arrow(true), 6);
  assert.equal(B.applyBowDamage(e1), true);
  assert.equal(e1.damage, 15);
  const e2 = ev(arrow(false), 6);
  assert.equal(B.applyBowDamage(e2), false, "crossbow / bot arrow (not marked)");
  assert.equal(e2.damage, 6);
  const e3 = ev(arrow(true, "minecraft:thrown_trident"), 8);
  B.applyBowDamage(e3);
  assert.equal(e3.damage, 8, "tridents unchanged");
  const e4 = ev(undefined, 5);
  B.applyBowDamage(e4);
  assert.equal(e4.damage, 5, "melee unchanged");
});

test("bow: arrows are marked at spawn only when a PLAYER holds a BOW", async () => {
  const spawn = handlers["after.entitySpawn"];
  assert.ok(spawn?.length, "bow.js listens to entitySpawn");
  const { Player } = await import("@minecraft/server");
  const mk = (held) => {
    const p = Object.create(Player.prototype);
    p.getComponent = (c) => (c === "minecraft:equippable" ? { getEquipment: () => (held ? { typeId: held } : undefined) } : undefined);
    return p;
  };
  const shoot = (owner, typeId = "minecraft:arrow") => {
    const props = {};
    const e = { typeId, getComponent: (c) => (c === "minecraft:projectile" ? { owner } : undefined), setDynamicProperty: (k, v) => (props[k] = v) };
    for (const f of spawn) f({ entity: e });
    return props[B.BOW_PROP] === true;
  };
  assert.equal(shoot(mk("minecraft:bow")), true);
  assert.equal(shoot(mk("minecraft:crossbow")), false);
  assert.equal(shoot({ typeId: "minecraft:skeleton" }), false, "mobs / practice bots");
  assert.equal(shoot(mk("minecraft:bow"), "minecraft:snowball"), false);
  // wiring: scaled in both the player and the practice-bot branches, before the Sumo/Boxing cap
  const c = src("combat.js");
  assert.equal((c.match(/applyBowDamage\(ev\)/g) ?? []).length, 2);
  assert.ok(c.indexOf("applyBowDamage(ev);\n\n  // Hit by a practice opponent") < c.indexOf("kit?.rules.noDamage && ev.damageSource.cause"));
  assert.match(src("main.js") + c, /bow\.js/);
});

const CFG = { perSwap: 0.5, minGapTicks: 20, maxPerVictimPerMinute: 4, maxPerVictimPerHour: 12, maxPerHour: 30 };
test("swap Elo: only valid swaps (bonus, real player, rated FFA / duel, not an unrated event / no-damage kit)", () => {
  const ok = { delta: 1.5, victimIsPlayer: true, victimId: "v", attackerId: "a", mode: "ffa", unratedArena: false };
  assert.equal(S.swapInvalidReason(ok), "");
  assert.equal(S.swapInvalidReason({ ...ok, mode: "duel" }), "");
  assert.notEqual(S.swapInvalidReason({ ...ok, delta: 0 }), "");
  assert.notEqual(S.swapInvalidReason({ ...ok, delta: -2 }), "", "a penalty swap is not valid");
  assert.notEqual(S.swapInvalidReason({ ...ok, spam: true }), "");
  assert.notEqual(S.swapInvalidReason({ ...ok, victimIsPlayer: false }), "", "practice bots / mobs");
  assert.notEqual(S.swapInvalidReason({ ...ok, victimId: "a" }), "");
  for (const m of ["practice", "lobby", "clutch", "build"]) assert.notEqual(S.swapInvalidReason({ ...ok, mode: m }), "", m);
  assert.notEqual(S.swapInvalidReason({ ...ok, unratedArena: true }), "", "OG NETHERITE");
  assert.notEqual(S.swapInvalidReason({ ...ok, noDamageKit: true }), "", "Sumo / Boxing");
});

test("swap Elo: 0.5 per swap credited as +1 every second swap; caps stop farming", () => {
  assert.equal(CONFIG.attributeSwap.elo.perSwap, 0.5);
  const st = S.newSwapState();
  let t = 0;
  const credits = [];
  for (let i = 0; i < 4; i++) credits.push(S.bankSwap(st, `v${i}`, (t += 40), CFG).credit);
  assert.deepEqual(credits, [0, 1, 0, 1], "2 Elo for 4 valid swaps");
  assert.equal(S.bankSwap(st, "v9", t + 5, CFG).capped, "too fast");
  // same opponent: 4 per minute
  const s2 = S.newSwapState();
  let n = 0;
  for (let i = 0; i < 10; i++) if (!S.bankSwap(s2, "x", i * 30, CFG).capped) n++;
  assert.equal(n, 4);
  // same opponent: 12 per hour even when spread out
  const s3 = S.newSwapState();
  n = 0;
  for (let i = 0; i < 40; i++) if (!S.bankSwap(s3, "x", i * 20 * 60, CFG).capped) n++;
  assert.equal(n, 12);
  // hourly cap across opponents = 15 Elo / hour max
  const s4 = S.newSwapState();
  let elo = 0;
  for (let i = 0; i < 200; i++) elo += S.bankSwap(s4, `p${i}`, i * 25, CFG).credit;
  assert.equal(elo, 15);
  // the window slides: an hour later it pays again
  assert.equal(S.bankSwap(s4, "late", 200 * 25 + 72000, CFG).capped, "");
});

test("swap wiring: VFX on landed bonus swaps, Elo via adjustElo, only from the player-victim branch", () => {
  const c = src("combat.js");
  assert.match(c, /rewardSwap\(attacker, victim, showSwapHint\(attacker\)\)/);
  assert.equal((c.match(/rewardSwap\(/g) ?? []).length, 2, "definition + one call (bots never pay)");
  assert.match(c, /adjustElo\(attacker\.id, attacker\.name, r\.credit, "§bATTRIBUTE SWAP"\)/);
  assert.match(c, /magic_critical_hit_emitter/);
  assert.match(c, /as\.mode !== vs\.mode \|\| as\.arenaId !== vs\.arenaId/);
});
