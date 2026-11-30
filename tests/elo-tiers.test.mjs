import { test } from "node:test";
import assert from "node:assert/strict";
import { computeElo, expectedScore, farmFactor } from "../packs/TierPVP_BP/scripts/elo.js";
import { TIERS, tierForElo, isRanked, nameTagFor, nextTier } from "../packs/TierPVP_BP/scripts/tiers.js";
import { CONFIG } from "../packs/TierPVP_BP/scripts/config.js";

test("expected score is symmetric and 0.5 for equal ratings", () => {
  assert.equal(expectedScore(1000, 1000), 0.5);
  assert.ok(Math.abs(expectedScore(1200, 1000) + expectedScore(1000, 1200) - 1) < 1e-9);
});

test("duels are worth 1.2x and FFA 0.7x", () => {
  const base = { winnerElo: 1000, loserElo: 1000 };
  const ffa = computeElo({ ...base, mode: "ffa" });
  const duel = computeElo({ ...base, mode: "duel" });
  // K=32 established, surprise 0.5 => 16 * mult
  assert.equal(ffa.gain, Math.round(32 * 0.5 * 0.7)); // 11
  assert.equal(duel.gain, Math.round(32 * 0.5 * 1.2)); // 19
  assert.ok(duel.gain > ffa.gain);
  assert.equal(CONFIG.elo.multipliers.ffa, 0.7);
  assert.equal(CONFIG.elo.multipliers.duel, 1.2);
});

test("deaths cost less than kills give (but still matter)", () => {
  const r = computeElo({ winnerElo: 1300, loserElo: 1300, mode: "ffa" });
  assert.ok(r.loss < r.gain, "loss should be smaller");
  assert.ok(r.loss >= r.gain * 0.7, "loss should still be meaningful");
});

test("upsets are worth more than farming weaker players", () => {
  const upset = computeElo({ winnerElo: 1000, loserElo: 1600, mode: "duel" });
  const stomp = computeElo({ winnerElo: 1600, loserElo: 1000, mode: "duel" });
  assert.ok(upset.gain > stomp.gain * 5);
  assert.ok(stomp.gain >= CONFIG.elo.minChange);
});

test("anti-farm factor decays and can reach zero", () => {
  const f = CONFIG.antiFarm.ffaFactors;
  assert.equal(farmFactor(0, f), 1);
  assert.ok(farmFactor(1, f) < 1);
  assert.equal(farmFactor(99, f), 0);
  const zero = computeElo({ winnerElo: 1000, loserElo: 1000, mode: "ffa", farm: 0 });
  assert.equal(zero.gain, 0);
  assert.equal(zero.loss, 0);
});

test("rating floor is respected", () => {
  const r = computeElo({ winnerElo: 100, loserElo: 5, mode: "duel" });
  assert.ok(r.newLoser >= CONFIG.elo.floor);
});

test("tier ladder (V2.8): GT1 > GT2 > HT1 > ... > HT5 > LT1 > ... > LT5, Unranked below", () => {
  assert.deepEqual(
    TIERS.map((t) => t.id),
    ["GT1", "GT2", "HT1", "HT2", "HT3", "HT4", "HT5", "LT1", "LT2", "LT3", "LT4", "LT5"]
  );
  for (let i = 1; i < TIERS.length; i++) assert.ok(TIERS[i - 1].min > TIERS[i].min);
  assert.equal(tierForElo(CONFIG.elo.start).id, "Unranked"); // new players start unranked
  assert.equal(isRanked(tierForElo(CONFIG.elo.start)), false);
  // V2.1 ladder: LT5 starts at 900 (V2 thresholds minus 200).
  assert.equal(TIERS.at(-1).min, 900);
  assert.equal(tierForElo(899).id, "Unranked");
  assert.equal(tierForElo(900).id, "LT5");
  assert.equal(tierForElo(975).id, "LT4");
  assert.equal(tierForElo(1100).id, "LT3");
  assert.equal(isRanked(tierForElo(1100)), true);
  assert.equal(tierForElo(2000).id, "HT1");
  assert.equal(tierForElo(5000).id, "GT1");
  assert.match(nameTagFor("Steve", tierForElo(1400)), /HT5.*\n.*Steve/);
  assert.match(nameTagFor("Steve", tierForElo(899)), /Unranked/);
  assert.equal(nextTier(800).tier.id, "LT5");
  assert.equal(nextTier(800).needed, 100);
});

test("progression feels right: new player reaches LT5 in a handful of wins", () => {
  // Fighting equal opponents, how many duel wins / FFA kills to hit LT5?
  const count = (mode) => {
    let elo = CONFIG.elo.start;
    let games = 0;
    let n = 0;
    while (tierForElo(elo).id === "Unranked") {
      const r = computeElo({ winnerElo: elo, loserElo: elo, winnerGames: games, loserGames: 50, mode });
      elo = r.newWinner;
      games++;
      n++;
    }
    return n;
  };
  const duels = count("duel");
  const ffa = count("ffa");
  assert.ok(duels >= 3 && duels <= 8, `duels to LT5: ${duels}`);
  assert.ok(ffa > duels && ffa <= 14, `ffa kills to LT5: ${ffa}`);
});
