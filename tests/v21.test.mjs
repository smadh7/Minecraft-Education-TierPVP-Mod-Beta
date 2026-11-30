// V2.1 "Playtest Overhaul": kits, migration, sumo/boxing rules, elytra budget,
// swap spam guard, AFK/Trapper helpers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { world } from "@minecraft/server";
import { KITS, SPECIAL_KITS, ALL_KITS, ANIMALS, getKit, kitPreview, kitPage, spawnEggOf } from "../packs/TierPVP_BP/scripts/kits.js";
import { CONFIG } from "../packs/TierPVP_BP/scripts/config.js";
import { migrateProfile, isUntouchedV2Default, chunkJson, PROFILE_SCHEMA } from "../packs/TierPVP_BP/scripts/migrate.js";
import { TIERS, TIERS_V2_MIN, LEGACY_RANK_BY_LABEL, tierForElo } from "../packs/TierPVP_BP/scripts/tiers.js";
import { isSlotSpam, pruneSlotChanges } from "../packs/TierPVP_BP/scripts/swapmath.js";
import { elytraAllowedLeft, bucketTarget } from "../packs/TierPVP_BP/scripts/kitrules.js";
import { elytraDurabilityLeft } from "../packs/TierPVP_BP/scripts/kitapply.js";
import { session } from "../packs/TierPVP_BP/scripts/state.js";
import { onBoxingHit, onSumoFall, boxingTarget, _registerDuelForTest } from "../packs/TierPVP_BP/scripts/duels.js";
import { getProfile } from "../packs/TierPVP_BP/scripts/data.js";
import { afkBlockReason } from "../packs/TierPVP_BP/scripts/afk.js";

const require = createRequire(import.meta.url);
const { MinecraftItemTypes, MinecraftEnchantmentTypes } = require("@minecraft/vanilla-data");
const ITEM_IDS = new Set(Object.values(MinecraftItemTypes));
const ENCH_IDS = new Set(Object.values(MinecraftEnchantmentTypes).map((e) => e.replace("minecraft:", "")));

// ---------------------------------------------------------------------------
//  Kits
// ---------------------------------------------------------------------------
const V2_KIT_IDS = ["sword", "axe", "uhc", "pot", "nethop", "smp", "crystal", "mace", "nodebuff", "debuff", "builduhc", "gapple", "combo", "sumo", "boxing", "archer", "soup", "diasmp", "spear", "classic"];
const ARMOR_PIECE = /_(helmet|chestplate|leggings|boots)$/;
/** Every armour item a kit hands out (worn + spare pieces in the inventory). */
const armorItems = (k) => [...Object.values(k.armor ?? {}), ...k.items.filter((i) => ARMOR_PIECE.test(i.id))];

test("the V2 kits keep their ids (per-kit ratings are stored under them); V2.7 adds 5 after them", () => {
  assert.equal(KITS.length, 26, "V2.8 appends Cart PvP");
  assert.equal(KITS[25].id, "cart");
  assert.deepEqual(KITS.slice(0, 20).map((k) => k.id), V2_KIT_IDS);
  assert.deepEqual(KITS.slice(20, 25).map((k) => k.id), ["assassin", "paladin", "berserker", "tidecaller", "ranger"]);
  assert.deepEqual(SPECIAL_KITS.map((k) => k.id), ["trapper", "animal"]);
  assert.equal(new Set(ALL_KITS.map((k) => k.id)).size, ALL_KITS.length);
  for (const k of ALL_KITS) assert.equal(getKit(k.id), k);
  for (const k of KITS) assert.equal(kitPage(k), "normal");
  assert.equal(kitPage(getKit("trapper")), "trapper");
  assert.equal(kitPage(getKit("animal")), "animal");
});

test("netherite armour is NEVER enchanted, diamond armour is ALWAYS enchanted (normal kits)", () => {
  for (const k of ALL_KITS) {
    for (const a of armorItems(k)) {
      const ench = a.ench && Object.keys(a.ench).length > 0;
      if (a.id.includes("netherite_")) assert.ok(!ench, `${k.id}: ${a.id} must not be enchanted`);
      if (a.id.includes("diamond_") && k.page !== "animal") assert.ok(ench, `${k.id}: ${a.id} must be enchanted`);
    }
  }
  // Animal kits: plain diamond on purpose.
  for (const a of armorItems(getKit("animal"))) {
    assert.ok(a.id.includes("diamond_"));
    assert.ok(!a.ench || Object.keys(a.ench).length === 0);
  }
  // Shared templates must not leak enchantments between kits.
  const nethop = getKit("nethop");
  const pot = getKit("pot");
  assert.notEqual(nethop.armor.head, pot.armor.head);
});

test("every kit carries wind charges; 3+ stacks where they define the kit", () => {
  const stacks = (k) => k.items.filter((i) => i.id === "minecraft:wind_charge");
  for (const k of ALL_KITS) assert.ok(stacks(k).length >= 1, `${k.id} has no wind charges`);
  for (const id of ["mace", "spear", "smp", "diasmp"]) assert.ok(stacks(getKit(id)).length >= 3, `${id} needs 3 stacks`);
});

test("kits are full and distinct: >= half the inventory, no clashing slots, no identical loadouts", () => {
  const sigs = new Set();
  for (const k of ALL_KITS) {
    const slots = k.items.map((i) => i.slot);
    assert.equal(new Set(slots).size, slots.length, `${k.id}: duplicate slot`);
    for (const s of slots) assert.ok(s >= 0 && s <= 35, `${k.id}: bad slot ${s}`);
    for (const i of k.items) assert.ok(i.count >= 1 && i.count <= 64, `${k.id}: bad count for ${i.id}`);
    if (k.category !== "special" && !k.rules.sumo && !k.rules.boxing) assert.ok(k.items.length >= 18, `${k.id}: only ${k.items.length}/36 slots used`);
    const sig = JSON.stringify([k.armor, k.items.map((i) => [i.id, i.count, i.ench, i.data])]);
    assert.ok(!sigs.has(sig), `${k.id}: identical to another kit`);
    sigs.add(sig);
    assert.ok(k.role && k.desc && k.icon, `${k.id}: needs role/desc/icon for the menu`);
    assert.ok(kitPreview(k).length > 0);
  }
});

test("every kit item and enchantment exists in vanilla 1.26.x", () => {
  for (const k of ALL_KITS) {
    const all = [...k.items, ...Object.values(k.armor ?? {}), ...(k.offhand ? [k.offhand] : [])];
    for (const i of all) {
      assert.ok(ITEM_IDS.has(i.id), `${k.id}: unknown item ${i.id}`);
      for (const e of Object.keys(i.ench ?? {})) assert.ok(ENCH_IDS.has(e), `${k.id}: unknown enchantment ${e}`);
    }
  }
});

test("Mace kit (V2.4): diamond armour, elytra variants, density/breach maces, wind charges", () => {
  const mace = getKit("mace");
  const ely = mace.items.find((i) => i.id === "minecraft:elytra");
  assert.ok(ely, "mace kit needs an elytra (PERMA ELY / FIREWORKS)");
  assert.equal(ely.durabilityLeft, undefined, "V2.4: full durability, the variant decides the wear");
  assert.ok(mace.rules.elytra && mace.rules.maceVariants);
  assert.equal(mace.armor.chest.id, "minecraft:diamond_chestplate");
  assert.equal(CONFIG.kits.elytraSeconds, 20); // still used by the legacy budget helpers below
  assert.equal(elytraDurabilityLeft(), 21);
  assert.ok(mace.items.filter((i) => i.id === "minecraft:mace").length >= 2);
});

test("elytra budget: lowers only, ends after 20 s of gliding, never above the hand-out value", () => {
  assert.equal(elytraAllowedLeft(0), 21);
  assert.equal(elytraAllowedLeft(20), 20);
  assert.equal(elytraAllowedLeft(10 * 20), 11);
  assert.equal(elytraAllowedLeft(20 * 20), 1);
  assert.equal(elytraAllowedLeft(99999), 1);
  let prev = Infinity;
  for (let t = 0; t <= 500; t += 4) {
    const v = elytraAllowedLeft(t);
    assert.ok(v <= prev && v >= 1);
    prev = v;
  }
});

test("Animal kits: separate page, plain diamond + sword, non-boss eggs that exist in vanilla", () => {
  const BANNED = ["warden", "wither", "ender_dragon", "elder_guardian", "iron_golem", "ravager", "evoker", "vindicator", "piglin_brute", "creeper", "ghast", "breeze", "creaking"];
  assert.ok(ANIMALS.length >= 8);
  for (const a of ANIMALS) {
    assert.ok(!BANNED.includes(a.id), `${a.id} is banned`);
    assert.ok(ITEM_IDS.has(spawnEggOf(a.id)), `missing egg ${spawnEggOf(a.id)}`);
    assert.ok(a.icon.startsWith("textures/items/spawn_eggs/"));
  }
  const k = getKit("animal");
  assert.ok(k.items.some((i) => i.id === "minecraft:diamond_sword" && !i.ench));
  assert.ok(k.rules.animal);
});

test("Trapper: building + redstone + traps (V2.2: pistons/observers in every mode)", () => {
  const t = getKit("trapper");
  const ids = t.items.map((i) => i.id);
  for (const id of ["redstone", "tripwire_hook", "stone_pressure_plate", "web", "cobblestone", "diamond_pickaxe", "lava_bucket"]) assert.ok(ids.includes(`minecraft:${id}`), `trapper needs ${id}`);
  for (const i of t.items.filter((i) => /piston|observer/.test(i.id))) assert.equal(i.modes, undefined, `${i.id} must not be mode-limited since V2.2`);
  assert.ok(t.rules.trapper && t.rules.build);
  assert.ok(CONFIG.kits.trapperMaxBlocks > 0);
});

test("Boxing kit says 50 hits; sumo/boxing are duels-only", () => {
  assert.match(getKit("boxing").desc, /50 hits/);
  assert.ok(!/100/.test(getKit("boxing").desc));
  assert.equal(getKit("boxing").rules.ffa, false);
  assert.equal(getKit("sumo").rules.ffa, false);
});

// ---------------------------------------------------------------------------
//  Tiers + migration
// ---------------------------------------------------------------------------
test("V2.1 tier ladder: LT5 = 900, ordered, no gaps or overlaps, nobody demoted vs V2", () => {
  assert.equal(TIERS.at(-1).id, "LT5");
  assert.equal(TIERS.at(-1).min, 900);
  for (let i = 1; i < TIERS.length; i++) assert.ok(TIERS[i - 1].min > TIERS[i].min);
  // Every Elo maps to exactly one tier, and never to a lower tier than in V2
  // (compared by position: V2's labels are the pre-V2.8 ones).
  for (let elo = 0; elo <= 3000; elo += 5) {
    const t = tierForElo(elo);
    const v2 = Object.entries(TIERS_V2_MIN).filter(([, m]) => elo >= m).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "Unranked";
    if (v2 !== "Unranked") assert.ok(t.rank >= LEGACY_RANK_BY_LABEL[v2], `${elo}: ${t.id} is below V2's ${v2}`);
  }
});

const V2_PROFILE = () => ({
  id: "-123",
  name: "Steve",
  elo: 1234,
  peak: 1301,
  kills: 57,
  deaths: 40,
  wins: 12,
  losses: 9,
  games: 118,
  streak: 2,
  bestStreak: 9,
  kits: { sword: { e: 1180, k: 20, d: 11, w: 3, l: 2, g: 36 }, mace: { e: 990, k: 4, d: 9, w: 0, l: 1, g: 14 } },
  settings: { hints: false },
  combatLogs: 1,
  clTimes: [1700000000000],
  practice: { w: 5, l: 3, boss: 1, best: { zombie: 2 } },
  bestRank: 6,
});

test("migration keeps every V2 field, is additive and idempotent", () => {
  const raw = V2_PROFILE();
  const before = JSON.parse(JSON.stringify(raw));
  const { profile, changed } = migrateProfile(raw, CONFIG.elo);
  assert.ok(changed);
  assert.deepEqual(raw, before, "input must not be mutated");
  for (const [k, v] of Object.entries(before)) assert.deepEqual(profile[k], v, `field ${k} changed`);
  assert.equal(profile.placed, true);
  assert.equal(profile.schema, PROFILE_SCHEMA);
  const again = migrateProfile(JSON.parse(JSON.stringify(profile)), CONFIG.elo);
  assert.equal(again.changed, false);
  assert.deepEqual(again.profile, profile);
});

test("migration: only untouched 1000-Elo defaults move to the 750 placement start", () => {
  const fresh = { id: "1", name: "New", elo: 1000, peak: 1000, kills: 0, deaths: 0, wins: 0, losses: 0, games: 0, streak: 0, bestStreak: 0, kits: {}, settings: { hints: true } };
  assert.ok(isUntouchedV2Default(fresh));
  const m = migrateProfile(fresh, CONFIG.elo).profile;
  assert.equal(m.elo, CONFIG.elo.start);
  assert.equal(m.placed, false);
  assert.equal(m.legacyStartElo, 1000);
  // One single death = real history: kept exactly.
  const played = { ...fresh, deaths: 1, elo: 992 };
  assert.ok(!isUntouchedV2Default(played));
  assert.equal(migrateProfile(played, CONFIG.elo).profile.elo, 992);
  // Exactly 1000 but with kit games: kept.
  const kitOnly = { ...fresh, kits: { sword: { e: 1000, k: 0, d: 0, w: 1, l: 1, g: 2 } } };
  assert.equal(migrateProfile(kitOnly, CONFIG.elo).profile.elo, 1000);
  assert.equal(migrateProfile(null, CONFIG.elo).changed, false);
});

test("backup chunking keeps every profile and respects the size limit", () => {
  const items = Array.from({ length: 400 }, (_, i) => JSON.stringify({ ...V2_PROFILE(), id: String(i) }));
  const chunks = chunkJson(items, 5000);
  assert.ok(chunks.length > 1);
  for (const c of chunks) assert.ok(c.length <= 5000);
  const back = chunks.flatMap((c) => JSON.parse(c));
  assert.equal(back.length, 400);
  assert.deepEqual(back.map((p) => p.id), items.map((_, i) => String(i)));
});

// ---------------------------------------------------------------------------
//  Attribute-swap spam guard
// ---------------------------------------------------------------------------
test("swap window widened modestly (2 ticks) with a slot-spam guard", () => {
  assert.equal(CONFIG.attributeSwap.windowTicks, 2);
  const W = CONFIG.attributeSwap.spamWindowTicks;
  const M = CONFIG.attributeSwap.spamMaxSwitches;
  assert.equal(isSlotSpam([100], 100, W, M), false); // one clean swap
  assert.equal(isSlotSpam([97, 100], 100, W, M), false); // swap + swap back
  assert.equal(isSlotSpam([96, 98, 99, 100], 100, W, M), true); // mashing
  assert.equal(isSlotSpam([80, 85, 90, 100], 100, W, M), false); // old changes don't count
  assert.deepEqual(pruneSlotChanges([80, 95, 100], 100, W), [95, 100]);
});

// ---------------------------------------------------------------------------
//  Sumo + Boxing (duel logic against a fake engine)
// ---------------------------------------------------------------------------
function fakePlayer(id, name) {
  const p = {
    id,
    name,
    isValid: true,
    location: { x: 0, y: 0, z: 0 },
    msgs: [],
    bars: [],
    titles: [],
    teleports: 0,
    sendMessage(t) {
      this.msgs.push(t);
    },
    teleport() {
      this.teleports++;
    },
    playSound() {},
    getComponent() {
      return undefined;
    },
    hasTag() {
      return false;
    },
    inputPermissions: { setPermissionCategory() {} },
    onScreenDisplay: {
      setActionBar: (t) => p.bars.push(t),
      setTitle: (t) => p.titles.push(t),
    },
  };
  return p;
}

let nextDuelId = 9000;
function fakeDuel(kitId, a, b, extra = {}) {
  world.getAllPlayers = () => [a, b];
  for (const p of [a, b]) {
    const s = session(p);
    s.mode = "duel";
    s.kitId = kitId;
    s.arenaId = "duel_test";
  }
  const duel = {
    id: nextDuelId++,
    ids: [a.id, b.id],
    names: [a.name, b.name],
    kitId,
    mapId: kitId === "sumo" ? "sumo" : "colosseum",
    state: "fighting",
    startTick: 0,
    hits: { [a.id]: 0, [b.id]: 0 },
    lastHitTick: {},
    hitsToWin: boxingTarget(),
    rounds: { [a.id]: 0, [b.id]: 0 },
    round: 1,
    roundLock: false,
    rewarded: false,
    arena: { duelSpawns: [{ pos: { x: 0, y: 0, z: 0 }, look: { x: 0, y: 0, z: 1 } }, { pos: { x: 0, y: 0, z: 6 }, look: { x: 0, y: 0, z: 0 } }] },
    ...extra,
  };
  _registerDuelForTest(duel);
  return duel;
}

test("boxing: first to 50 by default, each punch counted once, opponent can't double count", () => {
  assert.equal(CONFIG.duels.boxingHitsToWin, 50);
  assert.deepEqual(CONFIG.duels.boxingHitOptions, [30, 50]);
  assert.equal(boxingTarget(), 50);
  const a = fakePlayer("bx_a", "Alex");
  const b = fakePlayer("bx_b", "Bea");
  const duel = fakeDuel("boxing", a, b);
  assert.equal(duel.hitsToWin, 50);
  const CD = CONFIG.duels.boxingHitCooldownTicks;
  let t = 1000;
  // Two hurt events for the same punch (same tick / inside the cooldown): one hit.
  assert.equal(onBoxingHit(a, b, t), true);
  assert.equal(onBoxingHit(a, b, t), false);
  assert.equal(onBoxingHit(a, b, t + CD - 1), false);
  assert.equal(duel.hits[a.id], 1);
  // The victim's own hits are tracked separately.
  assert.equal(onBoxingHit(b, a, t + 1), true);
  assert.equal(duel.hits[b.id], 1);
  // Clear hit counter on the action bar for both.
  assert.match(a.bars.at(-1), /1 .*\/ 50/);
  assert.match(b.bars.at(-1), /1 .*\/ 50/);
  for (let i = 0; i < 48; i++) {
    t += CD;
    onBoxingHit(a, b, t);
  }
  assert.equal(duel.hits[a.id], 49);
  assert.equal(duel.state, "fighting");
  t += CD;
  assert.equal(onBoxingHit(a, b, t), true);
  assert.equal(duel.state, "ended");
  assert.equal(duel.rewarded, true);
  // Nothing counts after the end.
  t += CD;
  assert.equal(onBoxingHit(a, b, t), false);
  assert.equal(duel.hits[a.id], 50);
});

test("boxing: a 30-hit duel ends at 30", () => {
  const a = fakePlayer("bx30_a", "Cat");
  const b = fakePlayer("bx30_b", "Dan");
  const duel = fakeDuel("boxing", a, b, { hitsToWin: 30 });
  let t = 5000;
  for (let i = 0; i < 30; i++) onBoxingHit(a, b, (t += CONFIG.duels.boxingHitCooldownTicks));
  assert.equal(duel.state, "ended");
  assert.equal(duel.hits[a.id], 30);
});

test("sumo: falls register once per round, best of 3, Elo paid exactly once", () => {
  const a = fakePlayer("su_a", "Eve");
  const b = fakePlayer("su_b", "Finn");
  const duel = fakeDuel("sumo", a, b);
  const winsBefore = getProfile(a.id, a.name).wins;
  const lossesBefore = getProfile(b.id, b.name).losses;
  // Round 1: Finn falls. A second report of the same fall (next 4-tick check) is ignored.
  assert.equal(onSumoFall(b), true);
  assert.equal(onSumoFall(b), false);
  assert.equal(onSumoFall(a), false); // nobody can lose during the reset
  assert.equal(duel.rounds[a.id], 1);
  assert.equal(duel.state, "fighting");
  assert.ok(a.teleports >= 1 && b.teleports >= 1, "both players reset to their spawns");
  // (the stub engine never runs timeouts: unlock the next round by hand)
  duel.roundLock = false;
  // Round 2: Eve falls.
  assert.equal(onSumoFall(a), true);
  assert.equal(duel.rounds[b.id], 1);
  duel.roundLock = false;
  // Round 3: Finn falls again -> Eve wins 2-1.
  assert.equal(onSumoFall(b), true);
  assert.equal(duel.state, "ended");
  assert.equal(duel.rewarded, true);
  assert.equal(getProfile(a.id, a.name).wins, winsBefore + 1);
  assert.equal(getProfile(b.id, b.name).losses, lossesBefore + 1);
  // Late fall reports after the end change nothing.
  assert.equal(onSumoFall(a), false);
  assert.equal(getProfile(a.id, a.name).wins, winsBefore + 1);
});

// ---------------------------------------------------------------------------
//  AFK + buckets
// ---------------------------------------------------------------------------
test("/afk is refused in combat or during a game", () => {
  const p = fakePlayer("afk_a", "Gus");
  const s = session(p);
  s.mode = "lobby";
  s.duelId = undefined;
  s.lastAttacker = undefined;
  assert.equal(afkBlockReason(p), undefined);
  s.mode = "ffa";
  assert.ok(afkBlockReason(p));
  s.mode = "duel";
  assert.ok(afkBlockReason(p));
  s.mode = "lobby";
  s.duelId = 5;
  assert.ok(afkBlockReason(p));
  s.duelId = undefined;
  s.lastAttacker = { id: "x", name: "x", tick: 0 }; // tick 0 = now in the stub engine
  assert.match(afkBlockReason(p), /combat/);
});

test("bucket target: replaceable plants are replaced in place, otherwise the clicked face", () => {
  const grass = { typeId: "minecraft:short_grass", x: 1, y: 2, z: 3, location: { x: 1, y: 2, z: 3 } };
  assert.deepEqual(bucketTarget(grass, "Up"), { x: 1, y: 2, z: 3 });
  const stone = { typeId: "minecraft:stone", x: 1, y: 2, z: 3, location: { x: 1, y: 2, z: 3 } };
  assert.deepEqual(bucketTarget(stone, "Up"), { x: 1, y: 3, z: 3 });
  assert.deepEqual(bucketTarget(stone, "West"), { x: 0, y: 2, z: 3 });
});

// ---------------------------------------------------------------------------
//  Lowfire resource pack textures
// ---------------------------------------------------------------------------
test("Lowfire: fire flip-books keep their size/frames, upper rows transparent", async () => {
  const { readFileSync } = await import("node:fs");
  const { decodePng, FILES } = await import("../tools/gen-lowfire.mjs");
  for (const [, dst] of FILES) {
    const img = decodePng(readFileSync(new URL(`../packs/TierPVP_RP/${dst}`, import.meta.url)));
    assert.equal(img.w, 16, dst);
    assert.equal(img.h, 512, dst);
    let visibleBottom = 0;
    for (let f = 0; f < 32; f++) {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const alpha = img.data[((f * 16 + y) * 16 + x) * 4 + 3];
          if (y < 7) assert.equal(alpha, 0, `${dst} frame ${f} row ${y} must be transparent`);
          else if (alpha > 0) visibleBottom++;
        }
      }
    }
    assert.ok(visibleBottom > 0, `${dst} still shows flames`);
  }
});
