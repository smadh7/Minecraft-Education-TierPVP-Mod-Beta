import { test } from "node:test";
import assert from "node:assert/strict";
import { swapDamageDelta, chargeMultiplier, chargeTicksFor, inSwapWindow } from "../packs/TierPVP_BP/scripts/swapmath.js";

test("Java charge curve: 0.2 when spammed, 1.0 when fully charged", () => {
  assert.equal(chargeMultiplier(0, 13), 0.2);
  assert.equal(chargeMultiplier(13, 13), 1);
  assert.equal(chargeMultiplier(100, 13), 1);
  assert.ok(chargeMultiplier(6, 13) > 0.2 && chargeMultiplier(6, 13) < 0.6);
});

test("cooldowns follow Java attack speeds", () => {
  assert.equal(chargeTicksFor("minecraft:netherite_sword"), 13);
  assert.equal(chargeTicksFor("minecraft:netherite_axe"), 20);
  assert.equal(chargeTicksFor("minecraft:mace"), 34);
  assert.equal(chargeTicksFor("minecraft:ender_pearl"), 5);
});

test("charged sword -> breach mace keeps the sword's damage (breach comes from the mace)", () => {
  // Bedrock natively applies mace base (6) + mace enchants; we add the difference
  // so the hit uses the sword's 9 base damage, exactly like Java.
  assert.equal(swapDamageDelta("minecraft:netherite_sword", "minecraft:mace", 20), 3);
});

test("uncharged swap is weak — spamming the swap doesn't work", () => {
  const d = swapDamageDelta("minecraft:netherite_sword", "minecraft:mace", 1);
  assert.ok(d < 0, `expected a penalty, got ${d}`);
});

test("swapping from a non-weapon and hitting instantly is punished (Java-faithful)", () => {
  const d = swapDamageDelta("minecraft:ender_pearl", "minecraft:diamond_sword", 40);
  assert.equal(d, 1 - 8);
  assert.equal(swapDamageDelta("minecraft:ender_pearl", "minecraft:diamond_sword", 40, false), 0);
});

test("charged axe -> sword: axe damage with the sword's enchants", () => {
  assert.equal(swapDamageDelta("minecraft:diamond_axe", "minecraft:diamond_sword", 25), -1); // diamond axe 7 vs sword 8 on Bedrock
  assert.equal(swapDamageDelta("minecraft:netherite_sword", "minecraft:netherite_sword", 50), 0);
});

test("the swap window is tight: same tick or the next one", () => {
  assert.equal(inSwapWindow(100, 100, 1), true);
  assert.equal(inSwapWindow(101, 100, 1), true);
  assert.equal(inSwapWindow(102, 100, 1), false);
  assert.equal(inSwapWindow(99, 100, 1), false);
  assert.equal(inSwapWindow(101, 100, 0), false);
});
