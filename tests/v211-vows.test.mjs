// V2.11 Binding Vows (easier, detail page, HEAVY SACRIFICE), the Spear kit's
// Netherite Spear and the Express Line quest change.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const VL = await import("../packs/TierPVP_BP/scripts/vowlogic.js");
const { KITS } = await import("../packs/TierPVP_BP/scripts/kits.js");
const LO = await import("../packs/TierPVP_BP/scripts/loadout.js");
const Q = await import("../packs/TierPVP_BP/scripts/questlogic.js");
const src = (f) => readFileSync(new URL(`../packs/TierPVP_BP/scripts/${f}`, import.meta.url), "utf8");
const spear = KITS.find((k) => k.id === "spear");

test("vows are substantially easier and every detail-page field is filled", () => {
  assert.deepEqual(VL.VOW_IDS.map((id) => VL.VOWS[id].need), [2, 5, 2]);
  for (const d of [...Object.values(VL.VOWS), ...Object.values(VL.PACTS)]) {
    for (const f of ["name", "desc", "effect", "benefits", "drawbacks", "requirements", "reward", "duration", "restrictions"]) assert.ok(typeof d[f] === "string" && d[f].length > 5, `${d.id}.${f}`);
  }
  // Last Breath: 40% counts, 41% doesn't; dying resets instead of breaking
  const p = {};
  VL.bindVow(p, "last_breath", 0);
  assert.equal(VL.applyVowEvent(p, { type: "kill", legit: true, health: 0.41 }, 0).changed, false);
  assert.equal(VL.applyVowEvent(p, { type: "kill", legit: true, health: 0.4 }, 0).changed, true);
  assert.equal(VL.applyVowEvent(p, { type: "death" }, 0).reset, "last_breath");
  assert.equal(VL.vowsOf(p).cd, 0, "no cooldown for a reset");
  VL.applyVowEvent(p, { type: "kill", legit: true, health: 0.3 }, 0);
  assert.equal(VL.applyVowEvent(p, { type: "kill", legit: true, health: 0.3 }, 0).kept, "last_breath");
});

test("progress is preserved: a bound vow already past its new goal is kept; kept vows are never reset", () => {
  const p = { vows: { active: "single_blade", prog: 6, kept: ["restraint"], cd: 0 } }; // V2.10 progress (old goal 8)
  const r = VL.settleVow(p);
  assert.equal(r.kept, "single_blade");
  assert.deepEqual(p.vows.kept.sort(), ["restraint", "single_blade"]);
  const q = { vows: { active: "single_blade", prog: 3, kept: [], cd: 0 } };
  assert.equal(VL.settleVow(q).changed, false);
  assert.equal(q.vows.prog, 3, "partial progress kept");
  const untouched = { vows: { active: "glass_cannon", prog: 9, kept: ["iron_will"], cd: 0 } };
  const before = JSON.stringify(untouched);
  VL.settleVow(untouched);
  assert.equal(JSON.stringify(untouched), before, "a join never rewrites an unknown (newer) vow record");
});

test("detail page before accept: viewing never binds; Accept is the only path", () => {
  const v = src("vows.js");
  assert.match(v, /if \(!canAccept \|\| res\?\.selection !== 0\) return; \/\/ Back \/ closed \/ view-only: nothing bound/);
  assert.equal((v.match(/bindVow\(/g) ?? []).length, 1, "bindVow only behind the Accept button");
  assert.equal((v.match(/acceptPact\(/g) ?? []).length, 1);
  for (const label of ["Exact effect", "Benefits", "Drawbacks", "Requirements", "Reward", "Permanent / conditional", "Restrictions"]) assert.ok(v.includes(label), label);
});

test("Spear kit: Netherite Spear by default for everyone; the spare and the rest unchanged", () => {
  const s0 = spear.items.find((i) => i.slot === 0);
  assert.equal(s0.id, "minecraft:netherite_spear");
  assert.deepEqual(s0.ench, { lunge: 3, sharpness: 4, unbreaking: 3 }); // V2.12 buff
  assert.equal(spear.items.find((i) => i.slot === 15).id, "minecraft:diamond_spear", "spare spear unchanged");
  for (const variant of LO.SPEAR_VARIANT_IDS) {
    const items = LO.variantItems(spear, variant);
    assert.equal(items.find((i) => i.slot === 0).id, "minecraft:netherite_spear", variant);
    assert.equal(VL.pactKitItems(items, {}, "spear"), items, "no pact: untouched (same array)");
  }
});

test("HEAVY SACRIFICE: Diamond Spear, Sharpness exactly -1, every variant, same slots (layouts keep working), no stacking", () => {
  const p = {};
  assert.equal(VL.acceptPact(p, "heavy_sacrifice").ok, true);
  assert.equal(VL.acceptPact(p, "heavy_sacrifice").ok, false, "never twice");
  for (const variant of LO.SPEAR_VARIANT_IDS) {
    const items = LO.variantItems(spear, variant);
    const out = VL.pactKitItems(items, p, "spear");
    const s0 = out.find((i) => i.slot === 0);
    assert.equal(s0.id, "minecraft:diamond_spear", variant);
    assert.deepEqual(s0.ench, { lunge: 3, sharpness: 3, unbreaking: 3 }, `${variant}: Sharpness IV -> III only`);
    assert.deepEqual(out.map((i) => i.slot), items.map((i) => i.slot), "slots unchanged");
    assert.equal(out.length, items.length);
    // applied again (refill / respawn): still exactly one level down - built from the kit, never from the last result
    const again = VL.pactKitItems(LO.variantItems(spear, variant), p, "spear");
    assert.deepEqual(again.find((i) => i.slot === 0).ench.sharpness, 3);
  }
  assert.equal(spear.items.find((i) => i.slot === 0).id, "minecraft:netherite_spear", "kit definition never mutated");
  // other kits are never touched
  for (const k of KITS.filter((x) => x.id !== "spear")) assert.equal(VL.pactKitItems(k.items, p, k.id), k.items, k.id);
  // survives a restart = profile JSON round trip
  const re = JSON.parse(JSON.stringify(p));
  assert.equal(VL.hasPact(re, "heavy_sacrifice"), true);
  assert.equal(VL.renouncePact(re), true);
  assert.equal(VL.pactKitItems(LO.variantItems(spear, "noely"), re, "spear").find((i) => i.slot === 0).id, "minecraft:netherite_spear");
  // kitapply builds from the kit each time (no stacking)
  assert.match(src("kitapply.js"), /const items = pactKitItems\(variantItems\(kit, variant\), profile, kit\.id\);/);
});

test("HEAVY SACRIFICE hunger: exhaustion added since the last sample is kept at 1/2.5 -> food drains 2.5x slower", () => {
  // simulate a sprinting player: +0.3 exhaustion per 10-tick sample; vanilla drains 1 saturation per 4.0
  const run = (pact) => {
    let ex = 0;
    let last;
    let drains = 0;
    for (let i = 0; i < 1000; i++) {
      ex += 0.3;
      if (ex >= 4) {
        ex -= 4;
        drains++;
      }
      if (pact) {
        const nx = VL.sacrificeExhaustion(last, ex);
        if (nx === undefined) last = ex;
        else ex = last = nx;
      }
    }
    return drains;
  };
  const normal = run(false);
  const slowed = run(true);
  const ratio = normal / slowed;
  assert.ok(ratio > 2.3 && ratio < 2.7, `ratio ${ratio}`);
  assert.equal(VL.sacrificeExhaustion(undefined, 1), undefined, "first sample only remembers");
  assert.equal(VL.sacrificeExhaustion(3.9, 0.2), undefined, "after a drain: remember, never undo");
  assert.equal(VL.SACRIFICE_HUNGER_SLOWDOWN, 2.5);
  const v = src("vows.js");
  assert.match(v, /if \(!pactOnline\.size\) return;/, "no work without an online pact holder");
  assert.match(v, /system\.runInterval\(sacrificeTick, SACRIFICE_EVERY\)/);
  assert.match(v, /fightKitId\(s\) !== PACTS\.heavy_sacrifice\.kit/, "Spear kit only");
});

test("pact data: export / import keeps it; absent stays absent (no migration write)", async () => {
  const T = await import("../packs/TierPVP_BP/scripts/transfer.js");
  assert.deepEqual(VL.vowsOf({ vows: { active: "", prog: 0, kept: [], cd: 0 } }), { active: "", prog: 0, kept: [], cd: 0 }, "no pact field invented");
  const out = T.cleanV27Fields({ vows: { active: "", prog: 0, kept: [], cd: 0, pact: "heavy_sacrifice" } }, "A");
  assert.equal(out.vows.pact, "heavy_sacrifice");
  const bad = { vows: { pact: "mystery" } };
  VL.vowsOf(bad);
  assert.equal(bad.vows.pact, "");
  assert.equal(bad.vows.legacy_pact, "mystery", "an unknown pact value is kept aside");
});

test("Express Line: 10 duels won + one legit Mace-kit OR Axe-kit kill; old streak progress never counts; completions kept", () => {
  const def = Q.QUESTS.find((q) => q.id === "express_line");
  assert.deepEqual(def.objectives.map((o) => [o.key, o.type, o.n]), [["d", "duelWin", 10], ["x", "kill", 1]]);
  assert.deepEqual(def.objectives[1].kits, ["mace", "axe"]);
  assert.match(def.objectives[1].desc, /either the Mace kit or Axe kit/);
  assert.deepEqual(def.rewards.flashes, ["train_choke"]);
  const p = { quests: { active: "express_line", prog: { express_line: { s: 8, d: 10 } }, done: [], claimed: [], started: {} } };
  assert.equal(Q.applyQuestEvent(p, { type: "kill", mode: "ffa", kitId: "sword", farm: 1 }).completed.length, 0, "sword kill: no");
  assert.equal(Q.applyQuestEvent(p, { type: "kill", mode: "duel", kitId: "axe", farm: 1 }).completed.length, 1, "axe kill completes it");
  const m = { quests: { active: "express_line", prog: { express_line: { d: 10 } }, done: [], claimed: [], started: {} } };
  assert.equal(Q.applyQuestEvent(m, { type: "kill", mode: "ffa", kitId: "mace", farm: 1 }).completed.length, 1, "mace kill too");
  const done = { quests: { active: "", prog: {}, done: ["express_line"], claimed: ["express_line"], started: {} } };
  assert.equal(Q.questStatus(done, def), "done", "existing completion kept");
  // only eligible kills reach quests (quests.js gate)
  assert.match(src("quests.js"), /if \(!\(typeof e\.farm === "number" && e\.farm > 0\)\) return; \/\/ farmed \/ unrated: never counts/);
  // other quests unchanged
  assert.equal(Q.QUESTS.find((q) => q.id === "warm_up").objectives[0].n, 3);
});
