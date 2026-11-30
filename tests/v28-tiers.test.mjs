// V2.8 P2: tier order LT5 < LT4 < LT3 < LT2 < LT1 < HT5 < HT4 < HT3 < HT2 <
// HT1 < GT2 < GT1. Relabel without a reset: every rung keeps its Elo
// threshold, rank, colour, title and points; nobody moves up or down.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world } from "@minecraft/server";

const said = [];
world.sendMessage = (m) => said.push(String(m));
const T = await import("../packs/TierPVP_BP/scripts/tiers.js");
const { onTierChange } = await import("../packs/TierPVP_BP/scripts/rankfx.js");
const { overheadTag } = await import("../packs/TierPVP_BP/scripts/titles.js");

/** The V2.1 - V2.7.1 ladder exactly as shipped (rank -> rung). */
const V271 = [
  { id: "HT1", rank: 10, min: 2000, color: "§c", title: "Combat Grandmaster", points: 60 },
  { id: "LT1", rank: 9, min: 1800, color: "§6", title: "Combat Master", points: 45 },
  { id: "HT2", rank: 8, min: 1650, color: "§d", title: "Combat Ace", points: 30 },
  { id: "LT2", rank: 7, min: 1500, color: "§5", title: "Combat Elite", points: 20 },
  { id: "HT3", rank: 6, min: 1375, color: "§b", title: "Combat Specialist", points: 10 },
  { id: "LT3", rank: 5, min: 1250, color: "§3", title: "Combat Veteran", points: 6 },
  { id: "HT4", rank: 4, min: 1150, color: "§a", title: "Combat Cadet", points: 4 },
  { id: "LT4", rank: 3, min: 1050, color: "§2", title: "Combat Fighter", points: 3 },
  { id: "HT5", rank: 2, min: 975, color: "§e", title: "Combat Novice", points: 2 },
  { id: "LT5", rank: 1, min: 900, color: "§f", title: "Combat Rookie", points: 1 },
];
const oldRank = (elo) => V271.find((t) => elo >= t.min)?.rank ?? 0;

test("the official order, lowest first, with contiguous ranks and rising thresholds", () => {
  assert.deepEqual(T.TIER_ORDER, ["LT5", "LT4", "LT3", "LT2", "LT1", "HT5", "HT4", "HT3", "HT2", "HT1", "GT2", "GT1"]);
  const asc = [...T.TIERS].sort((a, b) => a.rank - b.rank);
  assert.deepEqual(asc.map((t) => t.id), T.TIER_ORDER);
  asc.forEach((t, i) => assert.equal(t.rank, i + 1));
  for (let i = 1; i < asc.length; i++) {
    assert.ok(asc[i].min > asc[i - 1].min, `${asc[i].id} needs more Elo than ${asc[i - 1].id}`);
    assert.ok(T.compareTiers(asc[i], asc[i - 1]) > 0);
    assert.ok(asc[i].points > asc[i - 1].points);
  }
  assert.ok(T.compareTiers(T.UNRANKED, T.tierById("LT5")) < 0);
  // Every Low tier is below every High tier, every High tier below every Grand tier.
  const r = (id) => T.tierById(id).rank;
  for (const lt of ["LT1", "LT2", "LT3", "LT4", "LT5"]) for (const ht of ["HT1", "HT2", "HT3", "HT4", "HT5"]) assert.ok(r(lt) < r(ht), `${lt} < ${ht}`);
  for (const ht of ["HT1", "HT2", "HT3", "HT4", "HT5"]) for (const gt of ["GT1", "GT2"]) assert.ok(r(ht) < r(gt), `${ht} < ${gt}`);
});

test("no reset: every Elo keeps its position; rungs keep threshold, colour, title and points", () => {
  for (let elo = 0; elo <= 3200; elo++) {
    const now = T.tierForElo(elo).rank;
    if (elo < 2250) assert.equal(now, oldRank(elo), `Elo ${elo}`);
    else assert.ok(now >= oldRank(elo), `Elo ${elo} never lower`);
  }
  for (const o of V271) {
    const n = T.TIERS.find((t) => t.rank === o.rank);
    assert.deepEqual({ min: n.min, color: n.color, title: n.title, points: n.points }, { min: o.min, color: o.color, title: o.title, points: o.points }, `rank ${o.rank}`);
    assert.equal(T.LEGACY_LABEL_BY_RANK[o.rank], o.id, "old label recorded for the notice / docs");
  }
});

test("every promotion and demotion between adjacent tiers (incl. Unranked <-> LT5 and HT1 <-> GT2 <-> GT1)", () => {
  const ladder = [T.UNRANKED, ...[...T.TIERS].sort((a, b) => a.rank - b.rank)];
  for (let i = 1; i < ladder.length; i++) {
    const lo = ladder[i - 1];
    const hi = ladder[i];
    // Thresholds: exactly at min = the higher tier, one below = the lower one.
    assert.equal(T.tierForElo(hi.min).id, hi.id);
    assert.equal(T.tierForElo(hi.min - 1).id, lo.id);
    // Promotion: announced with the new label.
    said.length = 0;
    onTierChange(undefined, "Steve", lo, hi);
    assert.equal(said.length, 1, `${lo.id} -> ${hi.id} announced`);
    assert.match(said[0], new RegExp(`ranked up to .*\\[${hi.id}\\] ${hi.title}`));
    // Demotion: the player sees it, nothing is broadcast.
    said.length = 0;
    const bars = [];
    const p = { id: "x", isValid: true, onScreenDisplay: { setActionBar: (t) => bars.push(String(t)) }, playSound() {}, location: { x: 0, y: 0, z: 0 } };
    onTierChange(p, "Steve", hi, lo);
    assert.equal(said.length, 0, `${hi.id} -> ${lo.id} not broadcast`);
    assert.ok(bars.some((b) => b.includes(`Dropped to`) && b.includes(lo.id)), `${hi.id} -> ${lo.id} shown`);
  }
});

test("kit ratings, name tags, admin 'set tier' and the scoreboard use the same ladder", () => {
  const placed = { placed: true, kills: 50, elo: 1000 };
  assert.equal(T.kitTierOf(placed, 2600).id, "GT1");
  assert.equal(T.kitTierOf(placed, 1400).id, "HT5");
  assert.equal(T.kitTierOf({ placed: false, kills: 0 }, 2600).id, "Unranked", "placement first");
  for (const t of T.TIERS) {
    assert.match(T.nameTagFor("Steve", t), new RegExp(`${t.id}.*\\n.*Steve`));
    const tag = overheadTag("Steve", t);
    assert.ok(tag.includes(`[${t.id}]`), `overhead tag ${t.id}`);
    assert.equal(tag.includes("§l"), t.rank >= T.BOLD_RANK, `bold from HT2 up (${t.id})`);
  }
  // Admin > Set tier: dropdown index i (1..12) = [...TIERS].reverse()[i-1].min -> rank i.
  const rev = [...T.TIERS].reverse();
  rev.forEach((t, i) => assert.equal(T.tierForElo(t.min).rank, i + 1));
  // tpvp_tier scoreboard = rank (0..12); transfers accept bestRank up to 20.
  assert.equal(T.tierForElo(99999).rank, 12);
  assert.equal(T.nextTier(2000).tier.id, "GT2");
  assert.equal(T.nextTier(2250).tier.id, "GT1");
  assert.equal(T.nextTier(2500), undefined, "GT1 is the top");
});
