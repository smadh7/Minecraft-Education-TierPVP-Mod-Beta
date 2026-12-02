// V2.11 Elo: Flash Elo deduction maths + the per-pair 60 s repeat-kill rule
// (pure helpers + ranking.recordResult on real profiles).
import { test } from "node:test";
import assert from "node:assert/strict";

const E = await import("../packs/TierPVP_BP/scripts/elo.js");
const { CONFIG } = await import("../packs/TierPVP_BP/scripts/config.js");
const RK = await import("../packs/TierPVP_BP/scripts/ranking.js");
const { getProfile } = await import("../packs/TierPVP_BP/scripts/data.js");

test("Flash Elo: the 1 / 2 pick is a genuine 50/50", () => {
  let ones = 0;
  const N = 200000;
  for (let i = 0; i < N; i++) if (E.pickFlashDeduction() === 1) ones++;
  assert.ok(Math.abs(ones / N - 0.5) < 0.006, `share of 1s = ${ones / N}`);
  assert.equal(E.pickFlashDeduction(() => 0.4999), 1);
  assert.equal(E.pickFlashDeduction(() => 0.5), 2);
  // a seeded LCG over many kills: both values, mean ~1.5
  let s = 12345;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const picks = Array.from({ length: 10000 }, () => E.pickFlashDeduction(rnd));
  const mean = picks.reduce((a, b) => a + b, 0) / picks.length;
  assert.ok(mean > 1.47 && mean < 1.53, `mean ${mean}`);
});

test("Flash Elo: never more than the kill's own gain (never an extra loss), nothing for 0 gain", () => {
  assert.deepEqual(E.flashDeduction({ d: 2, g: 12, kg: 9 }), { elo: 2, kit: 2 });
  assert.deepEqual(E.flashDeduction({ d: 1, g: 12, kg: 9 }), { elo: 1, kit: 1 });
  assert.deepEqual(E.flashDeduction({ d: 2, g: 1, kg: 0 }), { elo: 1, kit: 0 });
  assert.deepEqual(E.flashDeduction({ d: 2, g: 0, kg: 0 }), { elo: 0, kit: 0 });
  assert.deepEqual(E.flashDeduction({ d: 7, g: -3, kg: "x" }), { elo: 0, kit: 0 }, "damaged values are safe");
});

test("repeat kills (pure): 1st + 2nd of a pair in 60 s are full, 3rd+ 0; other victims and expired kills never count", () => {
  const cfg = CONFIG.antiFarm;
  assert.equal(cfg.pairWindowMs, 60000);
  assert.equal(cfg.pairFullKills, 2);
  let l = [];
  const kill = (v, ms) => {
    const r = E.pairRepeat(l, v, ms);
    l = r.list;
    return r.farm;
  };
  assert.deepEqual([kill("B", 0), kill("B", 10000), kill("B", 20000), kill("B", 30000)], [1, 1, 0, 0]);
  assert.equal(kill("C", 31000), 1, "another victim is never affected");
  l = [];
  assert.deepEqual([kill("B", 0), kill("B", 10000), kill("B", 70001)], [1, 1, 1], "waited: the window rolled on");
  // damaged / future values never block
  assert.equal(E.pairRepeat([["B", 1e15], ["B", 1e15], "junk", null], "B", 1000).farm, 1);
  assert.equal(E.pairRepeat("garbage", "B", 1000).farm, 1);
  // bounded storage
  l = [];
  for (let i = 0; i < 100; i++) kill(`v${i}`, 1000 + i);
  assert.ok(l.length <= 24);
});

function placedProfile(id, elo = 1200) {
  const p = getProfile(id, id);
  Object.assign(p, { placed: true, kills: 50, games: 80, elo, peak: elo });
  return p;
}

test("repeat kills (recordResult): A kills B x3 in 60 s; A kills B x2, waits, again; A kills B then C; 3-player server", () => {
  const real = Date.now;
  let t = 1_800_000_000_000;
  Date.now = () => t;
  try {
    placedProfile("rkA");
    placedProfile("rkB");
    placedProfile("rkC");
    const k = (w, l) => RK.recordResult({ winnerId: w, winnerName: w, loserId: l, loserName: l, mode: "ffa", kitId: "sword" });
    // A kills B three times inside 60 s
    const r1 = k("rkA", "rkB");
    t += 15000;
    const r2 = k("rkA", "rkB");
    t += 15000;
    const r3 = k("rkA", "rkB");
    assert.ok(r1.gain > 0 && r2.gain > 0, "kills 1-2 full");
    assert.equal(r1.farm, 1);
    assert.equal(r2.farm, 1);
    assert.equal(r3.farm, 0);
    assert.equal(r3.gain, 0, "3rd: no Elo");
    // ...then C: never affected
    const rc = k("rkA", "rkC");
    assert.equal(rc.farm, 1);
    assert.ok(rc.gain > 0);
    // wait until the window has rolled past the first two B kills
    t += 61000;
    assert.equal(k("rkA", "rkB").farm, 1, "after waiting: full again");
    // 3-player server: C kills B twice, B kills A - nobody blocks anybody else
    assert.equal(k("rkC", "rkB").farm, 1);
    assert.equal(k("rkC", "rkB").farm, 1);
    assert.equal(k("rkB", "rkA").farm, 1);
    assert.equal(k("rkA", "rkB").farm, 1, "A's 2nd B kill in this window");
    assert.equal(k("rkA", "rkB").farm, 0, "A's 3rd");
    // stored in the killer's profile (survives reconnect / restart: profile JSON)
    const A = getProfile("rkA");
    assert.ok(Array.isArray(A.rk) && A.rk.length >= 3);
    const again = E.pairRepeat(JSON.parse(JSON.stringify(A.rk)), "rkB", t);
    assert.equal(again.farm, 0, "a reloaded profile still knows the window");
  } finally {
    Date.now = real;
  }
});

test("high Elo vs low Elo / low population never blocks a legitimate kill", () => {
  const real = Date.now;
  let t = 1_900_000_000_000;
  Date.now = () => t;
  try {
    placedProfile("hiA", 2600);
    placedProfile("loB", 760);
    for (let i = 0; i < 6; i++) {
      t += 61000; // one kill a minute in a 2-player server
      const r = RK.recordResult({ winnerId: "hiA", winnerName: "hiA", loserId: "loB", loserName: "loB", mode: "ffa", kitId: "sword" });
      assert.ok(r.gain >= 1, `kill ${i + 1}: gain ${r.gain}`);
    }
  } finally {
    Date.now = real;
  }
});

test("duels keep their anti win-trading factors (unchanged)", () => {
  assert.deepEqual(CONFIG.antiFarm.duelFactors, [1, 1, 1, 0.75, 0.5, 0.25]);
});

test("applyFlashDeduction: killer only, clamped, peak restored, kit Elo too", () => {
  const W = placedProfile("fdK", 1300);
  const L = placedProfile("fdV", 1100);
  W.peak = 1310;
  const kit = (W.kits.sword ??= { e: 1000, k: 0, d: 0, w: 0, l: 0, g: 0 });
  kit.e = 1000;
  const took = RK.applyFlashDeduction("fdK", "fdK", [{ d: 2, g: 10, kg: 1, kit: "sword", pk: 1305 }]);
  assert.equal(took, 2);
  assert.equal(W.elo, 1298);
  assert.equal(W.peak, 1305, "a peak set by that kill goes back");
  assert.equal(kit.e, 999, "kit Elo: at most its own gain");
  assert.equal(L.elo, 1100, "victim untouched");
  assert.equal(RK.applyFlashDeduction("fdK", "fdK", []), 0);
});
