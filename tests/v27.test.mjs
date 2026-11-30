// V2.7: kits + perks, killstreaks, quests, titles, trails / celebrations,
// migration 28, transfer and the transformed-pet fix. Pure modules only
// (plus a few static wiring checks on the runtime files).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { CONFIG } from "../packs/TierPVP_BP/scripts/config.js";
import { KITS, getKit, V27_KIT_IDS, kitPreview } from "../packs/TierPVP_BP/scripts/kits.js";
import * as KP from "../packs/TierPVP_BP/scripts/kitperks.js";
import * as SL from "../packs/TierPVP_BP/scripts/streaklogic.js";
import * as Q from "../packs/TierPVP_BP/scripts/questlogic.js";
import * as COS from "../packs/TierPVP_BP/scripts/cosmetics.js";
import * as M from "../packs/TierPVP_BP/scripts/migrate.js";
import * as T from "../packs/TierPVP_BP/scripts/transfer.js";
import * as AL from "../packs/TierPVP_BP/scripts/animallogic.js";
import { editorStackId } from "../packs/TierPVP_BP/scripts/layout.js";
import { burstPoints } from "../packs/TierPVP_BP/scripts/fx.js";

const src = (f) => readFileSync(new URL(`../packs/TierPVP_BP/scripts/${f}`, import.meta.url), "utf8");
const S = CONFIG.v27.streaks;

// =============================================================================
//  Kits + perks
// =============================================================================
test("5 new kits, each with exactly one known perk, marked as V2.7", () => {
  assert.deepEqual(V27_KIT_IDS, ["assassin", "paladin", "berserker", "tidecaller", "ranger"]);
  assert.deepEqual(COS.V27_KITS, V27_KIT_IDS, "cosmetics keeps its own copy in sync");
  assert.deepEqual(Q.V27_KITS ?? V27_KIT_IDS, V27_KIT_IDS);
  const perks = new Set();
  for (const id of V27_KIT_IDS) {
    const k = getKit(id);
    assert.ok(k, id);
    assert.equal(k.since, "2.7.0");
    const p = KP.perkOfKit(k);
    assert.ok(p, `${id} has a perk`);
    assert.equal(KP.PERKS[p].kit, id, "perk table points back at the kit");
    perks.add(p);
    assert.ok(kitPreview(k).length > 0);
  }
  assert.equal(perks.size, 5, "no two kits share a perk");
  for (const k of KITS) if (!V27_KIT_IDS.includes(k.id)) assert.equal(KP.perkOfKit(k), undefined, `${k.id}: old kits have no perk`);
  assert.equal(KP.perkOfKit(undefined), undefined);
  assert.equal(KP.perkOfKit({ perk: "nope" }), undefined);
});

test("perk balance: every perk is small and short", () => {
  const c = CONFIG.v27.perks;
  assert.ok(c.backstabBonus <= 2, "at most +1 heart");
  assert.ok(c.backstabCooldownTicks >= 20);
  for (const k of ["bloodlustTicks", "valorTicks", "undertowTicks", "fleetFootTicks"]) assert.ok(c[k] > 0 && c[k] <= 160, k);
  assert.ok(c.bloodlustHealth > 0 && c.bloodlustHealth <= 0.5);
  assert.deepEqual([...KP.PERK_MODES].sort(), ["duel", "ffa", "practice"], "never lobby / AFK / Water Clutch");
});

test("Backstab: only from behind, only melee, with a cooldown", () => {
  const view = { x: 0, z: 1 }; // victim looks +z
  const v = { x: 0, z: 0 };
  assert.equal(KP.isBehind(view, v, { x: 0, z: -2 }), true, "straight behind");
  assert.equal(KP.isBehind(view, v, { x: 0, z: 2 }), false, "in front");
  assert.equal(KP.isBehind(view, v, { x: 2, z: 0 }), false, "beside (90 deg) is not behind");
  assert.equal(KP.isBehind(view, v, { x: 1, z: -1 }), true, "135 deg");
  assert.equal(KP.isBehind({ x: 0, z: 0 }, v, { x: 0, z: -2 }), false, "looking straight down: no direction");
  assert.equal(KP.isBehind(view, v, v), false, "same spot");
  const b = CONFIG.v27.perks.backstabBonus;
  assert.equal(KP.backstabBonus({ behind: true, melee: true, tick: 100 }), b);
  assert.equal(KP.backstabBonus({ behind: true, melee: false, tick: 100 }), 0, "arrows never backstab");
  assert.equal(KP.backstabBonus({ behind: false, melee: true, tick: 100 }), 0);
  assert.equal(KP.backstabBonus({ behind: true, melee: true, tick: 110, lastTick: 100 }), 0, "cooldown");
  assert.equal(KP.backstabBonus({ behind: true, melee: true, tick: 100 + CONFIG.v27.perks.backstabCooldownTicks, lastTick: 100 }), b);
});

test("Bloodlust / Undertow / Fleet Foot rules", () => {
  const h = CONFIG.v27.perks.bloodlustHealth;
  assert.equal(KP.bloodlustTriggers({ healthFraction: h, tick: 0 }), true);
  assert.equal(KP.bloodlustTriggers({ healthFraction: h + 0.01, tick: 0 }), false);
  assert.equal(KP.bloodlustTriggers({ healthFraction: 0, tick: 0 }), false, "dead: nothing");
  assert.equal(KP.bloodlustTriggers({ healthFraction: 0.1, tick: 10, lastTick: 0 }), false, "refresh limit");
  assert.equal(KP.bloodlustTriggers({ healthFraction: 0.1, tick: CONFIG.v27.perks.bloodlustRefreshTicks, lastTick: 0 }), true);
  assert.equal(KP.isTridentHit("minecraft:thrown_trident"), true);
  assert.equal(KP.isTridentHit(undefined, "minecraft:trident"), true, "melee with the trident");
  assert.equal(KP.isTridentHit("minecraft:arrow", "minecraft:trident"), false);
  assert.equal(KP.isTridentHit(undefined, "minecraft:iron_sword"), false);
  assert.ok(KP.RANGED_PROJECTILES.has("minecraft:arrow"));
  assert.ok(!KP.RANGED_PROJECTILES.has("minecraft:snowball"));
});

test("perks are wired into combat.js / main.js and respect minigame effects", () => {
  const c = src("combat.js");
  assert.match(c, /perkBeforeHurt\(/);
  assert.match(c, /perkAfterHurt\(/);
  const p = src("perks.js");
  assert.match(p, /eventOwnsEffect/);
  assert.match(p, /onBeforeInventoryReset/, "tridents are removed before a refill (no duplicate loyalty trident)");
  assert.match(p, /arenaAt\(e\.location\)/, "the trident sweep only touches arenas");
  for (const f of ["streaks.js", "perks.js", "fx.js"]) assert.match(src("main.js"), new RegExp(`import "\\./${f.replace(".", "\\.")}"`));
});

test("tipped arrows stay arrows in the layout editor (only potions become plain potions)", () => {
  assert.equal(editorStackId({ id: "minecraft:arrow", data: 19 }), "minecraft:arrow");
  assert.equal(editorStackId({ id: "minecraft:splash_potion", data: 22 }), "minecraft:potion");
  assert.equal(editorStackId({ id: "minecraft:potion", data: 7 }), "minecraft:potion");
  assert.equal(editorStackId({ id: "minecraft:iron_sword" }), "minecraft:iron_sword");
});

// =============================================================================
//  Killstreaks
// =============================================================================
const kill = (victimId, tick, extra = {}) => ({ killerId: "K", victimId, tick, farm: 1, mode: "ffa", kitId: "sword", ...extra });

test("killstreak: legit kills count, farmed / self / duel / duplicate never do", () => {
  const st = SL.newStreak();
  assert.equal(SL.registerKill(st, kill("a", 10)).n, 1);
  assert.equal(SL.registerKill(st, kill("a", 10)).why, "duplicate");
  assert.equal(SL.registerKill(st, kill("b", 20, { farm: 0 })).why, "farmed");
  assert.equal(SL.registerKill(st, kill("b", 21, { farm: undefined })).why, "farmed", "unrated");
  assert.equal(SL.registerKill(st, kill("K", 22)).why, "self");
  assert.equal(SL.registerKill(st, kill("b", 23, { mode: "duel" })).why, "mode");
  assert.equal(SL.registerKill(st, kill("b", 24, { mode: "practice" })).why, "mode");
  assert.equal(SL.registerKill(st, { killerId: "", victimId: "b", tick: 1, farm: 1, mode: "ffa" }).why, "no killer");
  assert.equal(st.n, 1);
});

test("killstreak: the same victim adds at most once per window", () => {
  const st = SL.newStreak();
  SL.registerKill(st, kill("a", 0));
  assert.equal(SL.registerKill(st, kill("a", 20 * 30)).why, "same victim");
  assert.equal(SL.registerKill(st, kill("a", S.sameVictimSeconds * 20)).counted, true);
  assert.equal(st.n, 2);
});

test("milestones: 3, 5, 10 ... 30, then every 5 under 30+", () => {
  const got = [];
  for (let n = 1; n <= 50; n++) if (SL.milestoneKey(n) !== undefined) got.push(`${n}:${SL.milestoneKey(n)}`);
  assert.deepEqual(got, ["3:3", "5:5", "10:10", "15:15", "20:20", "25:25", "30:30", "35:30", "40:30", "45:30", "50:30"]);
  assert.equal(SL.milestoneLabel(30), "30+");
  assert.equal(SL.milestoneLabel(5), "5");
  assert.equal(SL.milestoneKey(0), undefined);
  assert.equal(SL.milestoneKey(2.5), undefined);
});

test("streak records: best, milestones, recent list, ends cleanly", () => {
  const p = {};
  const st = SL.newStreak();
  for (let i = 0; i < 12; i++) {
    const r = SL.registerKill(st, kill(`v${i}`, i * 5));
    SL.recordStreakKill(p, r.n, r.milestone);
  }
  assert.equal(p.feats.best, 12);
  assert.deepEqual(p.feats.ms, { 3: 1, 5: 1, 10: 1 });
  assert.equal(SL.totalMilestones(p), 3);
  assert.equal(SL.endStreak(p, st, 1234), 12);
  assert.equal(st.n, 0);
  assert.deepEqual(st.victims, {});
  assert.deepEqual(p.feats.recent[0], { n: 12, kit: "sword", at: 1234 });
  // Small streaks are not recorded; the list is capped.
  SL.endStreak(p, { n: S.recordFrom - 1, victims: {} });
  assert.equal(p.feats.recent.length, 1);
  for (let i = 0; i < 10; i++) SL.endStreak(p, { n: 3 + i, victims: {}, kit: "axe" }, i);
  assert.equal(p.feats.recent.length, S.recentMax);
  assert.equal(SL.recentText(p, 3), "12, 11, 10");
  assert.equal(SL.recordStreakKill(p, 5, undefined).newBest, false);
  assert.equal(SL.recentText({}), "");
  // Ending with no profile (offline) only resets the counter.
  const st2 = { n: 4, victims: { a: 1 } };
  assert.equal(SL.endStreak(undefined, st2), 4);
  assert.equal(st2.n, 0);
});

test("feats: repaired on demand, kit kills deduplicated", () => {
  const p = { feats: { best: -3, ms: { 3: 2, x: 1, 5: -1 }, recent: "bad", kits: null, flawless: 1.5 } };
  const f = SL.featsOf(p);
  assert.deepEqual(f, { best: 0, ms: { 3: 2 }, recent: [], kits: [], flawless: 0, slain: 0 });
  assert.equal(SL.noteKitKill(p, "sword"), 1);
  assert.equal(SL.noteKitKill(p, "sword"), 1);
  assert.equal(SL.noteKitKill(p, "BAD ID"), 1);
  assert.equal(SL.noteKitKill(p, "axe"), 2);
});

test("killstreak runtime: fed by legit FFA kills, ended by onArenaExit, Elo untouched", () => {
  const s = src("streaks.js");
  assert.match(s, /onV24\(/);
  assert.match(s, /onArenaExit\(/);
  assert.match(s, /s\.mode !== "ffa"/);
  assert.doesNotMatch(s, /from "\.\/(ranking|elo)\.js"/, "never calls into the Elo code");
  // ranking.js no longer announces (farmed) streaks; its counters are unchanged.
  const r = src("ranking.js");
  assert.doesNotMatch(r, /kill streak§6!/);
  assert.match(r, /W\.bestStreak = Math\.max\(W\.bestStreak, W\.streak\)/);
});

// =============================================================================
//  Quests
// =============================================================================
const V27_QUESTS = ["warm_up", "streak_starter", "comeback", "rampage", "kit_explorer", "sharpshooter", "flawless", "free_runner", "splashdown", "sky_walker", "new_blood", "boss_hunter", "arena_legend"];

test("13 new quests in 4 new lines, all with a difficulty and real rewards", () => {
  const ids = Q.QUESTS.map((q) => q.id);
  for (const id of V27_QUESTS) assert.ok(ids.includes(id), id);
  assert.equal(new Set(ids).size, ids.length, "unique quest ids");
  for (const id of V27_QUESTS) {
    const d = Q.questById(id);
    assert.ok(Q.DIFFICULTY[d.diff], `${id}: difficulty`);
    assert.ok(["warpath", "mastery", "wanderer", "legends"].includes(d.line), `${id}: line`);
    for (const r of d.requires ?? []) assert.ok(ids.includes(r), `${id} requires a real quest`);
    const rw = d.rewards;
    for (const t of rw.titles ?? []) assert.ok(COS.TITLES[t], `${id}: title ${t}`);
    for (const t of rw.trails ?? []) assert.ok(COS.TRAILS[t], `${id}: trail ${t}`);
    for (const c of rw.celebrations ?? []) assert.ok(COS.CELEBRATIONS[c], `${id}: celebration ${c}`);
    assert.ok((rw.titles ?? []).length + (rw.trails ?? []).length + (rw.celebrations ?? []).length > 0, `${id} rewards something`);
  }
  assert.equal(Q.questById("arena_legend").diff, "legendary");
  // Every non-free trail / celebration can be earned through some quest.
  const rewarded = new Set(Q.QUESTS.flatMap((q) => [...(q.rewards.trails ?? []), ...(q.rewards.celebrations ?? [])]));
  for (const t of COS.TRAIL_IDS) if (!COS.TRAILS[t].free) assert.ok(rewarded.has(t), `trail ${t} is obtainable`);
  for (const c of COS.CELEBRATION_IDS) assert.ok(rewarded.has(c), `celebration ${c} is obtainable`);
});

function play(p, id, events) {
  assert.equal(Q.startQuest(p, id).ok, true, `start ${id}`);
  let last;
  for (const e of events) last = Q.applyQuestEvent(p, e);
  return last;
}

test("new objective types: streak, kit variety, flawless, clutch, parkour route, boss, low-health kills", () => {
  const p = {};
  let r = play(p, "warm_up", [1, 2, 3].map(() => ({ type: "kill", mode: "ffa" })));
  assert.deepEqual(r.unlocked.celebrations, ["confetti"]);
  assert.deepEqual(r.unlocked.titles, []);
  r = play(p, "streak_starter", [{ type: "streak", n: 2 }, { type: "streak", n: 1 }, { type: "streak", n: 3 }]);
  assert.deepEqual(r.unlocked.titles, ["hot_streak"]);
  // Comeback: only kills at <= 25% health.
  Q.startQuest(p, "comeback");
  Q.applyQuestEvent(p, { type: "kill", mode: "ffa", health: 0.9 });
  Q.applyQuestEvent(p, { type: "kill", mode: "ffa", health: 0 });
  assert.equal(Q.progressOf(p, "comeback", "k"), 0);
  Q.applyQuestEvent(p, { type: "kill", mode: "ffa", health: 0.2 });
  assert.equal(Q.progressOf(p, "comeback", "k"), 1);
  // Kit Explorer uses the distinct-kit count (max, never adds up).
  Q.startQuest(p, "kit_explorer");
  Q.applyQuestEvent(p, { type: "kill", kits: 3 });
  Q.applyQuestEvent(p, { type: "kill", kits: 2 });
  assert.equal(Q.progressOf(p, "kit_explorer", "v"), 3);
  r = Q.applyQuestEvent(p, { type: "kill", kits: 5 });
  assert.deepEqual(r.unlocked.titles, ["versatile"]);
  // Flawless: only flawless duel wins.
  Q.startQuest(p, "flawless");
  Q.applyQuestEvent(p, { type: "duelWin", flawless: false });
  assert.equal(Q.progressOf(p, "flawless", "f"), 0);
  Q.applyQuestEvent(p, { type: "duelWin", flawless: true });
  r = Q.applyQuestEvent(p, { type: "duelWin", flawless: true });
  assert.deepEqual(r.unlocked.celebrations, ["tidal"]);
  // Parkour route filter.
  r = play(p, "free_runner", [{ type: "parkour", route: "e" }]);
  assert.deepEqual(r.unlocked.trails, ["melody"]);
  Q.startQuest(p, "sky_walker");
  Q.applyQuestEvent(p, { type: "parkour", route: "m" });
  assert.equal(Q.progressOf(p, "sky_walker", "h"), 0);
  r = Q.applyQuestEvent(p, { type: "parkour", route: "h" });
  assert.deepEqual(r.unlocked.titles, ["sky_walker"]);
  // Splashdown + Boss Hunter + New Blood + Sharpshooter.
  r = play(p, "splashdown", [{ type: "clutch" }, { type: "clutch" }, { type: "clutch" }]);
  assert.deepEqual(r.unlocked.trails, ["splash"]);
  Q.startQuest(p, "boss_hunter");
  Q.applyQuestEvent(p, { type: "practiceWin", boss: false });
  assert.equal(Q.progressOf(p, "boss_hunter", "b"), 0);
  Q.startQuest(p, "new_blood");
  Q.applyQuestEvent(p, { type: "kill", kitId: "sword" });
  Q.applyQuestEvent(p, { type: "kill", kitId: "ranger" });
  assert.equal(Q.progressOf(p, "new_blood", "k"), 1);
  Q.startQuest(p, "sharpshooter");
  Q.applyQuestEvent(p, { type: "kill", weapon: "minecraft:iron_sword" });
  Q.applyQuestEvent(p, { type: "kill", weapon: "minecraft:crossbow" });
  Q.applyQuestEvent(p, { type: "kill", weapon: "minecraft:bow" });
  Q.applyQuestEvent(p, { type: "kill", weapon: "minecraft:trident" });
  assert.equal(Q.progressOf(p, "sharpshooter", "r"), 3);
});

test("Legend of the Arena needs Rampage + Flawless Victory and all three objectives", () => {
  const p = {};
  assert.equal(Q.startQuest(p, "arena_legend").ok, false, "locked");
  Q.questsOf(p).done.push("rampage", "flawless");
  assert.equal(Q.startQuest(p, "arena_legend").ok, true);
  Q.applyQuestEvent(p, { type: "streak", n: 15 });
  for (let i = 0; i < 10; i++) Q.applyQuestEvent(p, { type: "duelWin" });
  assert.equal(Q.isDone(p, "arena_legend"), false);
  const r = Q.applyQuestEvent(p, { type: "kill", kits: 8 });
  assert.equal(Q.isDone(p, "arena_legend"), true);
  assert.deepEqual(r.unlocked.titles, ["arena_legend"]);
  assert.deepEqual(r.unlocked.trails, ["soul"]);
  assert.deepEqual(r.unlocked.celebrations, ["starfall"]);
});

test("reward results keep the V2.4 shape unless trails / celebrations were unlocked", () => {
  const p = {};
  assert.deepEqual(COS.grantUnlocks(p, { titles: ["rookie"] }), { titles: ["rookie"], flashes: [], companions: [] });
  assert.deepEqual(COS.grantUnlocks(p, { trails: ["spark"], celebrations: ["confetti"] }), { titles: [], flashes: [], companions: [], trails: ["spark"], celebrations: ["confetti"] });
  assert.deepEqual(COS.grantUnlocks(p, { trails: ["spark", "petals", "nope"] }), { titles: [], flashes: [], companions: [] }, "idempotent; free / unknown ids never stored");
  assert.deepEqual(p.fx.trails, ["spark"]);
  const q = { quests: { done: ["rampage"], claimed: [] } };
  const rep = Q.repairRewards(q);
  assert.deepEqual(rep.titles, ["rampage"]);
  assert.deepEqual(rep.trails, ["ember"]);
  assert.deepEqual(rep.celebrations, ["firestorm"]);
  assert.deepEqual(Q.repairRewards(q), { titles: [], flashes: [], companions: [] });
});

test("quest feeds are wired: duel flawless, practice boss, clutch, parkour, streak, kit count", () => {
  assert.match(src("duels.js"), /flawless: !duel\.hurt\?\.\[winnerId\]/);
  assert.match(src("combat.js"), /\(duel\.hurt \?\?= \{\}\)\[victim\.id\] = true/);
  assert.match(src("practice.js"), /boss: type\.style === "boss"/);
  assert.match(src("clutch.js"), /pl\.outcome === "success" && pl\.change\) feedClutch\(p\)/);
  assert.match(src("annex.js"), /feedParkour\(player, route\.id\)/);
  assert.match(src("streaks.js"), /feedStreak\(killer, r\.n\)/);
  assert.match(src("quests.js"), /noteKitKill\(profileOf\(player\), e\.kitId\)/);
});

// =============================================================================
//  Titles + achievements
// =============================================================================
test("17 new titles, all 'earned'; achievements test the new feats", () => {
  const v27 = ["hot_streak", "versatile", "pioneer", "sharpshooter", "flawless", "rampage", "comeback", "free_runner", "sky_walker", "boss_hunter", "arena_legend", "warlord", "godlike", "kit_master", "streak_hunter", "giant_slayer", "arsenal"];
  for (const t of v27) {
    assert.ok(COS.TITLES[t], t);
    assert.equal(COS.TITLES[t].earned, true, `${t} is earned`);
  }
  assert.equal(COS.TITLES.rookie.earned, undefined, "older titles unchanged");
  assert.equal(COS.TITLES.giant_slayer.cat, "secret");
  const has = (p) => COS.ACHIEVEMENTS.filter((a) => a.test(p, {})).map((a) => a.title);
  assert.deepEqual(has({ feats: { best: 19 } }).filter((t) => v27.includes(t)), []);
  assert.ok(has({ feats: { best: 20 } }).includes("warlord"));
  assert.ok(!has({ feats: { best: 20 } }).includes("godlike"));
  assert.ok(has({ feats: { best: 30 } }).includes("godlike"));
  assert.ok(has({ feats: { ms: { 3: 20, 5: 5 } } }).includes("streak_hunter"));
  assert.ok(!has({ feats: { ms: { 3: 24 } } }).includes("streak_hunter"));
  assert.ok(has({ feats: { slain: 1 } }).includes("giant_slayer"));
  assert.ok(has({ feats: { kits: [...COS.V27_KITS, "sword"] } }).includes("arsenal"));
  assert.ok(!has({ feats: { kits: COS.V27_KITS.slice(1) } }).includes("arsenal"));
  const kits = {};
  for (const k of KITS.slice(0, 12)) kits[k.id] = { e: 1000, k: 0, d: 0, w: 0, l: 0, g: 5 };
  assert.ok(has({ kits }).includes("kit_master"));
  kits[KITS[0].id].g = 4;
  assert.ok(!has({ kits }).includes("kit_master"));
});

// =============================================================================
//  Trails + celebrations
// =============================================================================
test("trails / celebrations: free petals, locked ones refused, read-only lookups", () => {
  const p = {};
  assert.equal(COS.equippedTrail(p), undefined);
  assert.equal(p.fx, undefined, "lookups never create the block");
  assert.equal(COS.hasTrail(p, "petals"), true);
  assert.equal(COS.equipTrail(p, "spark"), false);
  assert.equal(COS.equipTrail(p, "petals"), true);
  assert.equal(COS.equippedTrail(p).id, "petals");
  assert.equal(COS.equipCelebration(p, "confetti"), false);
  COS.grantUnlocks(p, { celebrations: ["confetti"] });
  assert.equal(COS.equipCelebration(p, "confetti"), true);
  assert.equal(COS.equippedCelebration(p).id, "confetti");
  assert.equal(COS.equipCelebration(p, ""), true);
  assert.equal(COS.equippedCelebration(p), undefined);
  // An equipped id that is no longer held shows nothing.
  p.fx.trail = "soul";
  assert.equal(COS.equippedTrail(p), undefined);
  for (const t of Object.values(COS.TRAILS)) assert.match(t.particle, /^minecraft:/);
  for (const c of Object.values(COS.CELEBRATIONS)) assert.match(c.particle, /^minecraft:/);
});

test("celebration bursts are capped; trails only run in the lobby / AFK garden", () => {
  assert.equal(burstPoints({ x: 0, y: 0, z: 0 }, 500).length, CONFIG.v27.fx.celebrationParticles);
  assert.equal(burstPoints({ x: 0, y: 0, z: 0 }, 3).length, 3);
  assert.equal(burstPoints({ x: 0, y: 0, z: 0 }, -1).length, 0);
  const f = src("fx.js");
  assert.match(f, /s\.mode !== "lobby" && s\.mode !== "afk"/);
  assert.match(f, /flashBusy/);
});

// =============================================================================
//  Migration 28
// =============================================================================
test("migration 28: stamp only, damaged V2.7 blocks moved aside, idempotent", () => {
  assert.equal(M.DATA_VERSION, 28);
  assert.equal(M.DATA_VERSION_V26, 27);
  const v26 = { id: "1", name: "A", elo: 1500, kills: 10, cos: { titles: ["rookie"] }, dataVersion: 27 };
  const p = JSON.parse(JSON.stringify(v26));
  assert.equal(M.needsV27(p), true);
  assert.equal(M.needsV26(p), false);
  assert.equal(M.applyV27Defaults(p), true);
  assert.deepEqual({ ...p, dataVersion: 27 }, v26, "nothing else changed");
  assert.equal(M.applyV27Defaults(p), false);
  assert.equal(M.needsV27(p), false);
  const bad = { dataVersion: 27, feats: "x", fx: [1] };
  M.applyV27Defaults(bad);
  assert.equal(bad.feats, undefined);
  assert.equal(bad.legacy_feats, "x");
  assert.deepEqual(bad.legacy_fx, [1]);
  const future = { dataVersion: 40 };
  assert.equal(M.applyV27Defaults(future), false);
  assert.equal(future.dataVersion, 40);
  assert.equal(M.applyV27Defaults(null), false);
  // V2.6 step now stamps 27 (its own number), V2.7 continues to 28.
  const v25 = { dataVersion: 26 };
  M.applyV26Defaults(v25);
  assert.equal(v25.dataVersion, 27);
});

test("migration 28 wiring: a 'before V2.7' backup, admin restore, reset keeps unlocks", () => {
  const d = src("data.js");
  assert.match(d, /writeBackup\("pre_v2_7"/);
  assert.match(d, /applyV27Defaults\(p\)/);
  assert.match(d, /"pk", "fx"(, "vows")?\]/, "reset keeps trails / celebrations (feats are stats and reset)");
  assert.match(src("admin.js"), /label: "pre_v2_7"/);
});

// =============================================================================
//  Transfer
// =============================================================================
const baseRaw = (extra = {}) => ({ id: "-9", name: "Steve", elo: 1500, peak: 1500, kills: 40, deaths: 10, wins: 6, losses: 2, games: 60, streak: 0, bestStreak: 5, kits: {}, schema: 2, placed: true, ...extra });

test("transfer: feats capped by real kills / wins, fx known ids only, earned titles never copied", () => {
  const raw = baseRaw({
    feats: { best: 999, ms: { 3: 50, 5: 2, 7: 1, 30: 1 }, recent: [{ n: 12, kit: "axe", at: 5 }, { n: 900 }], kits: ["sword", "nope_kit", "ranger"], flawless: 99, slain: 3 },
    fx: { trail: "spark", trails: ["spark", "petals", "fake"], celebration: "starfall", celebrations: ["confetti"] },
    cos: { title: "godlike", flash: "", titles: ["rookie", "godlike", "rampage"], flashes: [] },
  });
  const r = T.validateProfile(raw, CONFIG.elo);
  assert.equal(r.ok, true);
  const p = r.profile;
  assert.equal(p.feats.best, 40, "never above total kills");
  assert.deepEqual(p.feats.ms, { 3: 13, 5: 2, 30: 1 }, "unknown milestone keys dropped, counts capped");
  assert.deepEqual(p.feats.recent, [{ n: 12, kit: "axe", at: 5 }]);
  assert.deepEqual(p.feats.kits, ["sword", "ranger"]);
  assert.equal(p.feats.flawless, 6, "never above duel wins");
  assert.equal(p.feats.slain, 3);
  assert.deepEqual(p.fx, { trail: "spark", trails: ["spark"], celebration: "", celebrations: ["confetti"] });
  assert.deepEqual(p.cos.titles, ["rookie"], "earned titles are re-earned here, not copied");
  assert.equal(p.cos.title, "");
  assert.ok(r.notes.some((n) => /V2\.7 title/.test(n)));
  // Damaged blocks are dropped with a note.
  const bad = T.validateProfile(baseRaw({ feats: "x", fx: 5 }), CONFIG.elo);
  assert.equal(bad.profile.feats, undefined);
  assert.equal(bad.profile.fx, undefined);
  assert.equal(bad.notes.length, 2);
  // V2.6 exports (no V2.7 fields) produce no V2.7 fields.
  const old = T.validateProfile(baseRaw(), CONFIG.elo).profile;
  assert.equal(old.feats, undefined);
  assert.equal(old.fx, undefined);
});

test("transfer merge: feats best-of-both, fx unioned, destination's choices kept, repeat-safe", () => {
  const existing = { ...baseRaw(), feats: { best: 8, ms: { 3: 2, 5: 1 }, recent: [{ n: 8, kit: "", at: 2 }], kits: ["sword"], flawless: 1, slain: 0 }, fx: { trail: "petals", trails: ["melody"], celebration: "", celebrations: [] } };
  const incoming = { ...baseRaw(), feats: { best: 5, ms: { 3: 4 }, recent: [{ n: 5, kit: "axe", at: 9 }], kits: ["axe"], flawless: 0, slain: 2 }, fx: { trail: "spark", trails: ["spark"], celebration: "confetti", celebrations: ["confetti"] } };
  const add = T.v24Additions(existing, incoming);
  assert.ok(add);
  assert.equal(add.feats.best, 8);
  assert.deepEqual(add.feats.ms, { 3: 4, 5: 1 });
  assert.deepEqual(add.feats.kits, ["sword", "axe"]);
  assert.equal(add.feats.slain, 2);
  assert.deepEqual(add.feats.recent.map((r) => r.n), [5, 8], "newest first");
  assert.deepEqual(add.fx.trails.sort(), ["melody", "spark"]);
  assert.deepEqual(add.fx.celebrations, ["confetti"]);
  assert.equal(add.fx.trail, "petals", "a kept player's equipped trail never changes");
  assert.equal(add.fx.celebration, "");
  assert.equal(T.v24Additions(add, incoming), undefined, "importing again adds nothing");
  // A V2.6 export into a V2.6 profile: still nothing new (no empty V2.7 blocks appear).
  assert.equal(T.v24Additions(baseRaw(), baseRaw()), undefined);
});

// =============================================================================
//  Animal kit: transformed pets keep their owner
// =============================================================================
test("transformed pets: the closest fresh removed pet is matched", () => {
  const recs = [
    { ownerId: "a", tick: 100, loc: { x: 0, y: 0, z: 0 } },
    { ownerId: "b", tick: 100, loc: { x: 1, y: 0, z: 0 } },
    { ownerId: "c", tick: 80, loc: { x: 1, y: 0, z: 0 } },
  ];
  assert.equal(AL.matchTransform(recs, { x: 0.9, y: 0, z: 0 }, 101), 1);
  assert.equal(AL.matchTransform(recs, { x: 0.1, y: 0, z: 0 }, 99), 0, "either event may come first");
  assert.equal(AL.matchTransform(recs, { x: 10, y: 0, z: 0 }, 100), -1, "too far");
  assert.equal(AL.matchTransform([recs[2]], { x: 1, y: 0, z: 0 }, 100), -1, "too old");
  assert.deepEqual(AL.pruneTransform(recs, 100).map((r) => r.ownerId), ["a", "b"]);
  const k = src("kitrules.js");
  assert.match(k, /EntityInitializationCause\.Transformed/);
  assert.match(k, /world\.beforeEvents\.entityRemove\.subscribe/);
});
