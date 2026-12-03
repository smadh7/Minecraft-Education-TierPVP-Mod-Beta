// V2.12: Combo kit silent nerf (4 E-Gaps, lighter armour, anti-sustain) and
// the ELO Nuke at exactly 30 Elo (never applied twice).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ANTI_SUSTAIN, sustainStep, bypassHealth, absorbedOnly } from "../packs/TierPVP_BP/scripts/antisustainlogic.js";
import { CONFIG } from "../packs/TierPVP_BP/scripts/config.js";
import { eloNukeLoss } from "../packs/TierPVP_BP/scripts/eventlogic.js";
import { KITS } from "../packs/TierPVP_BP/scripts/kits.js";

/** Find the nuke config wherever it lives in CONFIG. */
const NUKE = (function find(o, d = 0) {
  if (!o || typeof o !== "object" || d > 4) return undefined;
  if (o.nuke && typeof o.nuke.eloLossMin === "number") return o.nuke;
  for (const v of Object.values(o)) {
    const r = find(v, d + 1);
    if (r) return r;
  }
  return undefined;
})(CONFIG);
const src = (f) => readFileSync(new URL(`../packs/TierPVP_BP/scripts/${f}`, import.meta.url), "utf8");

/** Run a list of hits through sustainStep; returns the actions. */
function run(hits, st) {
  const out = [];
  for (const h of hits) {
    const r = sustainStep(st, { targetId: "T", ...h });
    st = r.state;
    out.push(r.action);
  }
  return { actions: out, state: st };
}
const abs = (tick, attackerId = "A") => ({ attackerId, tick, absorbedOnly: true });

test("anti-sustain: 3 absorption-only hits count, the 4th breaks through", () => {
  const { actions, state } = run([abs(10), abs(20), abs(30), abs(40)]);
  assert.deepEqual(actions, ["count", "count", "count", "bypass"]);
  assert.equal(state, undefined, "bypass resets the counter");
  assert.equal(ANTI_SUSTAIN.hits, 3);
  assert.deepEqual(ANTI_SUSTAIN.kits, ["combo"]);
});

test("anti-sustain: a hit that reaches the red health resets the count", () => {
  const { actions } = run([abs(10), abs(20), { attackerId: "A", tick: 30, absorbedOnly: false }, abs(40), abs(50), abs(60), abs(70)]);
  assert.deepEqual(actions, ["count", "count", "reset", "count", "count", "count", "bypass"]);
});

test("anti-sustain: a new attacker or a 10 s gap is a new encounter", () => {
  assert.deepEqual(run([abs(10), abs(20), abs(30), abs(40, "B")]).actions, ["count", "count", "count", "count"]);
  assert.deepEqual(run([abs(10), abs(20), abs(30), abs(30 + ANTI_SUSTAIN.encounterTicks + 1)]).actions, ["count", "count", "count", "count"]);
  assert.deepEqual(run([abs(10), abs(20), abs(30), abs(30 + ANTI_SUSTAIN.encounterTicks)]).actions, ["count", "count", "count", "bypass"]);
  // a tick going backwards (a world restart) never carries an old count over
  assert.deepEqual(run([abs(500), abs(510), abs(520), abs(5)]).actions, ["count", "count", "count", "count"]);
});

test("anti-sustain: same-tick duplicates count once; self / environment hits are ignored", () => {
  assert.deepEqual(run([abs(10), abs(10), abs(10), abs(20), abs(30), abs(40)]).actions, ["count", "ignore", "ignore", "count", "count", "bypass"]);
  const r = run([abs(10), { attackerId: "T", tick: 11, absorbedOnly: true }, { attackerId: undefined, tick: 12, absorbedOnly: true }, abs(20), abs(30), abs(40)]);
  assert.deepEqual(r.actions, ["count", "ignore", "ignore", "count", "count", "bypass"]);
  // an environmental hit never resets either
  assert.deepEqual(run([abs(10), { attackerId: undefined, tick: 12, absorbedOnly: false }, abs(20), abs(30)]).actions, ["count", "ignore", "count", "count"]);
});

test("anti-sustain: two targets keep separate counters (multiplayer)", () => {
  let a;
  let b;
  const acts = [];
  for (let i = 0; i < 4; i++) {
    const ra = sustainStep(a, { targetId: "T1", attackerId: "X", tick: 10 * i, absorbedOnly: true });
    const rb = sustainStep(b, { targetId: "T2", attackerId: "X", tick: 10 * i, absorbedOnly: i % 2 === 0 });
    a = ra.state;
    b = rb.state;
    acts.push([ra.action, rb.action]);
  }
  assert.deepEqual(acts.map((x) => x[0]), ["count", "count", "count", "bypass"]);
  assert.deepEqual(acts.map((x) => x[1]), ["count", "reset", "count", "reset"]);
});

test("anti-sustain: the break-through leaves red health, never kills", () => {
  assert.equal(bypassHealth(20, 6), 14);
  assert.equal(bypassHealth(5, 9), 1);
  assert.equal(bypassHealth(1, 9), 1);
  assert.equal(bypassHealth(12, -3), 12, "negative damage never heals");
  assert.equal(bypassHealth(NaN, 4), 1);
  assert.equal(bypassHealth(10, NaN), 10);
});

test("anti-sustain: absorbedOnly needs absorption, real damage and unchanged health", () => {
  assert.equal(absorbedOnly({ health: 20, absorbing: true, tick: 1 }, 20, 4), true);
  assert.equal(absorbedOnly({ health: 20, absorbing: true, tick: 1 }, 17, 4), false, "spilled into red health");
  assert.equal(absorbedOnly({ health: 20, absorbing: false, tick: 1 }, 20, 4), false, "no absorption");
  assert.equal(absorbedOnly({ health: 20, absorbing: true, tick: 1 }, 20, 0), false, "no damage");
  assert.equal(absorbedOnly(undefined, 20, 4), false);
  assert.equal(absorbedOnly({ health: NaN, absorbing: true, tick: 1 }, 20, 4), false);
});

test("anti-sustain wiring: Combo fights only, opponent melee/projectile only, cleared on death/leave, no tick loop", () => {
  const s = src("antisustain.js");
  assert.match(s, /fightKitId\(s\)/);
  assert.match(s, /s\.mode !== "ffa" && s\.mode !== "duel"/);
  assert.match(s, /new Set\(\["entityAttack", "projectile", "maceSmash"\]\)/);
  assert.match(s, /e instanceof Player && e\.id !== target\.id/);
  assert.match(s, /removeEffect\("absorption"\)/);
  assert.match(s, /setCurrentValue\(bypassHealth\(/);
  assert.match(s, /afterEvents\.entityDie\.subscribe/);
  assert.match(s, /afterEvents\.playerLeave\.subscribe/);
  assert.doesNotMatch(s, /runInterval/);
  assert.match(src("main.js"), /import "\.\/antisustain\.js";/);
});

test("Combo kit: exactly 4 E-Gaps, Prot IV helmet/boots + Prot III chest/legs (spares match)", () => {
  const k = KITS.find((x) => x.id === "combo");
  assert.ok(k, "combo kit exists");
  const egaps = k.items.filter((i) => i.id === "minecraft:enchanted_golden_apple").reduce((a, i) => a + i.count, 0);
  assert.equal(egaps, 4);
  assert.ok(k.items.some((i) => i.id === "minecraft:golden_apple" && i.count === 16), "golden apples unchanged");
  assert.deepEqual(["head", "chest", "legs", "feet"].map((p) => k.armor[p].ench.protection), [4, 3, 3, 4]);
  assert.ok(["head", "chest", "legs", "feet"].every((p) => k.armor[p].id.includes("diamond")), "still full diamond");
  for (const i of k.items.filter((x) => /diamond_(chestplate|leggings)$/.test(x.id))) assert.equal(i.ench.protection, 3, `${i.id} spare`);
  for (const i of k.items.filter((x) => /diamond_(helmet|boots)$/.test(x.id))) assert.equal(i.ench.protection, 4, `${i.id} spare`);
});

test("ELO Nuke: exactly 30 Elo, never below 0", () => {
  const n = NUKE;
  assert.ok(n, "nuke config");
  assert.equal(n.eloLossMin, 30);
  assert.equal(n.eloLossMax, 30);
  for (const r of [0, 0.3, 0.999]) assert.equal(eloNukeLoss(() => r, 1500, n.eloLossMin, n.eloLossMax), 30);
  assert.equal(eloNukeLoss(() => 0.5, 12, 30, 30), 12, "never below 0 Elo");
  assert.equal(eloNukeLoss(() => 0.5, 0, 30, 30), 0);
});

test("ELO Nuke: one blast per event, one loss per player; texts say 30", () => {
  const s = src("events.js");
  assert.match(s, /if \(ev\.data\.boomed\) return;/);
  assert.match(s, /const hit = \(ev\.data\.nuked \?\?= \[\]\);\s*if \(hit\.includes\(p\.id\)\) continue;\s*hit\.push\(p\.id\);\s*const prof = adjustLoss\(p\);/);
  assert.match(s, /lose 30 Elo/);
  assert.doesNotMatch(s, /50-100|50–100/);
});
