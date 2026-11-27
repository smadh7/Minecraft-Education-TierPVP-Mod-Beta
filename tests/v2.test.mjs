// V2 pure modules: combat logging, titles, formatting, practice definitions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { combatLogRewardMultiplier, combatLogPenaltyMultiplier, recentLogs } from "../packs/TierPVP_BP/scripts/combatlog.js";
import { computeElo } from "../packs/TierPVP_BP/scripts/elo.js";
import { isAdminName, rainbow, displayBadge, overheadTag, adminBadge } from "../packs/TierPVP_BP/scripts/titles.js";
import { fmtDuration, fmtDurationLong, bar, visibleLength } from "../packs/TierPVP_BP/scripts/format.js";
import { DIFFICULTIES, DIFFICULTY_IDS, BOT_TYPES, BOT_TYPE_IDS, BOT_ENTITY_IDS, botHitDamage, wouldBeLethal, gearItems, weaponOf, botTypeByEntity } from "../packs/TierPVP_BP/scripts/practicedefs.js";
import { tierForElo, tierBadge, UNRANKED } from "../packs/TierPVP_BP/scripts/tiers.js";
import { CONFIG } from "../packs/TierPVP_BP/scripts/config.js";
import { readFileSync, existsSync } from "node:fs";

// ---- combat logging ---------------------------------------------------------
test("combat-log reward: 0.6x at very low HP down to 0.3x when healthy, interpolated", () => {
  assert.equal(combatLogRewardMultiplier(0), 0.6);
  assert.equal(combatLogRewardMultiplier(0.1), 0.6);
  assert.equal(combatLogRewardMultiplier(0.25), 0.6);
  assert.equal(combatLogRewardMultiplier(0.9), 0.3);
  assert.equal(combatLogRewardMultiplier(1), 0.3);
  const mid = combatLogRewardMultiplier((0.25 + 0.9) / 2);
  assert.ok(Math.abs(mid - 0.45) < 0.001, `mid ${mid}`);
  // monotonic
  let prev = 1;
  for (let h = 0; h <= 1.0001; h += 0.05) {
    const m = combatLogRewardMultiplier(h);
    assert.ok(m <= prev + 1e-9);
    prev = m;
  }
  assert.equal(combatLogRewardMultiplier(NaN), 0.3); // unknown health = treat as healthy (least reward)
});

test("combat-log penalty grows with repeat logs and is capped", () => {
  assert.equal(combatLogPenaltyMultiplier(0), 1);
  assert.equal(combatLogPenaltyMultiplier(1), 1.25);
  assert.equal(combatLogPenaltyMultiplier(2), 1.5);
  assert.equal(combatLogPenaltyMultiplier(50), 2);
  const hour = 60 * 60 * 1000;
  const nowMs = 10 * hour;
  assert.deepEqual(recentLogs([nowMs - 2 * hour, nowMs - 10, nowMs - hour + 1000, nowMs + 5, "x"], nowMs), [nowMs - 10, nowMs - hour + 1000]);
});

test("combat-log Elo: winner gets the scaled share, logger loses at least a normal death", () => {
  const normal = computeElo({ winnerElo: 1400, loserElo: 1400, mode: "ffa" });
  const low = computeElo({ winnerElo: 1400, loserElo: 1400, mode: "ffa", winnerScale: combatLogRewardMultiplier(0.1), loserScale: 1, loserFarm: 1 });
  const high = computeElo({ winnerElo: 1400, loserElo: 1400, mode: "ffa", winnerScale: combatLogRewardMultiplier(1), loserScale: 1, loserFarm: 1 });
  assert.ok(low.gain < normal.gain && high.gain < low.gain, `${normal.gain} ${low.gain} ${high.gain}`);
  assert.ok(low.loss >= normal.loss && high.loss >= normal.loss);
  // A farmed pair: winner reward goes to 0, but a logger still pays.
  const farmed = computeElo({ winnerElo: 1400, loserElo: 1400, mode: "ffa", farm: 0, winnerScale: 0.6, loserFarm: 1 });
  assert.equal(farmed.gain, 0);
  assert.ok(farmed.loss > 0);
  // Repeat logger pays more.
  const repeat = computeElo({ winnerElo: 1400, loserElo: 1400, mode: "ffa", winnerScale: 0.3, loserScale: combatLogPenaltyMultiplier(2), loserFarm: 1 });
  assert.ok(repeat.loss > high.loss);
});

// ---- titles -----------------------------------------------------------------
const strip = (s) => s.replace(/§./g, "");
test("MADHUP is the admin (case-insensitive) and gets a rainbow ADMIN title", () => {
  assert.equal(isAdminName("MADHUP"), true);
  assert.equal(isAdminName("madhup"), true);
  assert.equal(isAdminName(" MadHup "), true);
  assert.equal(isAdminName("MADHUP2"), false);
  assert.equal(isAdminName(undefined), false);
  assert.equal(strip(rainbow("ADMIN")), "ADMIN");
  assert.notEqual(rainbow("ADMIN", 0), rainbow("ADMIN", 1)); // shimmers
  const t = tierForElo(1500);
  assert.ok(strip(displayBadge("MADHUP", t)).includes("ADMIN"));
  assert.equal(displayBadge("Steve", t), tierBadge(t));
  // V2.4.1: ADMIN is a title the admin equips ("[ADMIN] [tier] NAME", one line).
  const tag = overheadTag("MADHUP", t, 0, { admin: true });
  assert.ok(strip(tag).startsWith("[ADMIN] "));
  assert.ok(strip(tag).includes("MADHUP"));
  assert.ok(!strip(overheadTag("MADHUP", t)).includes("ADMIN"), "unequipped -> no ADMIN");
  assert.ok(!strip(overheadTag("Steve", t)).includes("ADMIN"));
  assert.ok(strip(adminBadge()).includes("[ADMIN]"));
  // Admin title is separate from tiers: an unranked admin is still ADMIN, still Unranked.
  assert.ok(strip(displayBadge("MADHUP", UNRANKED)).includes("ADMIN"));
});

// ---- format -----------------------------------------------------------------
test("playtime formatting", () => {
  assert.equal(fmtDuration(0), "0m");
  assert.equal(fmtDuration(59), "0m");
  assert.equal(fmtDuration(61), "1m");
  assert.equal(fmtDuration(3600), "1h 00m");
  assert.equal(fmtDuration(90061), "25h 01m");
  assert.equal(fmtDurationLong(3660), "1 hour 1 minute");
  assert.equal(fmtDurationLong(7320), "2 hours 2 minutes");
  assert.equal(fmtDurationLong(-5), "0 minutes");
  assert.equal(strip(bar(0.5, 10)), "||||||||||");
  assert.equal(visibleLength("§a§lHi"), 2);
});

// ---- practice definitions ---------------------------------------------------
test("practice difficulties scale up and bots are data-consistent", () => {
  for (let i = 1; i < DIFFICULTY_IDS.length; i++) {
    const a = DIFFICULTIES[DIFFICULTY_IDS[i - 1]];
    const b = DIFFICULTIES[DIFFICULTY_IDS[i]];
    assert.ok(b.damage > a.damage && b.attackInterval < a.attackInterval && b.heals >= a.heals && b.totems >= a.totems);
  }
  assert.ok(DIFFICULTY_IDS.includes(CONFIG.practice.defaultDifficulty));
  assert.equal(BOT_ENTITY_IDS.length, BOT_TYPE_IDS.length);
  const boss = BOT_TYPES.boss;
  for (const slot of ["head", "chest", "legs", "feet"]) assert.ok(boss.gear.find((g) => g.slot === slot)?.item.startsWith("minecraft:netherite_"), `boss ${slot}`);
  assert.equal(boss.offhand, "minecraft:totem_of_undying");
  for (const id of BOT_TYPE_IDS) {
    const t = BOT_TYPES[id];
    assert.equal(botTypeByEntity(t.entity), t);
    for (const d of DIFFICULTY_IDS) assert.ok(t.health[d] > 0, `${id} ${d} health`);
    // generated entity files exist for every bot
    const bp = new URL(`../packs/TierPVP_BP/entities/practice/${t.entity.split(":")[1]}.json`, import.meta.url);
    const rp = new URL(`../packs/TierPVP_RP/entity/practice/${t.entity.split(":")[1]}.entity.json`, import.meta.url);
    assert.ok(existsSync(bp), `missing ${bp}`);
    assert.ok(existsSync(rp), `missing ${rp}`);
    assert.equal(JSON.parse(readFileSync(bp, "utf8"))["minecraft:entity"].description.identifier, t.entity);
  }
  assert.ok(botHitDamage(boss, DIFFICULTIES.hard, true) > botHitDamage(boss, DIFFICULTIES.hard, false));
  assert.ok(botHitDamage(boss, DIFFICULTIES.easy, false, 50) < botHitDamage(boss, DIFFICULTIES.easy, false, 100));
  assert.ok(botHitDamage(boss, DIFFICULTIES.easy, false, 1) >= 0.5);
  // Totem check errs on the early side
  assert.equal(wouldBeLethal(100, 5, boss), true);
  assert.equal(wouldBeLethal(1, 20, boss), false);
  assert.equal(wouldBeLethal(5, 5, boss, true), true);
  // Gear presets
  assert.deepEqual(gearItems(boss, "default"), []);
  assert.equal(gearItems(BOT_TYPES.sword, "iron").length, 5);
  assert.equal(weaponOf(BOT_TYPES.archer, "diamond"), "bow");
  assert.equal(weaponOf(boss, "default"), "netherite_sword");
});

test("admin access is a name allow-list; operators only if enabled", () => {
  assert.deepEqual(CONFIG.admin.names.map((n) => n.toUpperCase()), ["MADHUP"]);
  assert.equal(CONFIG.admin.allowOperators, false);
});
