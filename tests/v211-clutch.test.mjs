// V2.11 Water Clutch root cause: full blocks misread as waterloggable / replaceable.
import { test } from "node:test";
import assert from "node:assert/strict";
const { bucketCandidates } = await import("../packs/TierPVP_BP/scripts/kitrules.js");
const blk = (typeId) => ({ typeId, x: 5, y: 10, z: 7, location: { x: 5, y: 10, z: 7 } });
const UP = { x: 5, y: 11, z: 7 };
const SELF = { x: 5, y: 10, z: 7 };

test("full blocks are never 'waterlogged in place' (sea lantern = the Water Clutch aim mark)", () => {
  for (const id of ["minecraft:sea_lantern", "minecraft:tube_coral_block", "minecraft:dried_kelp_block", "minecraft:light_blue_concrete", "minecraft:lime_concrete", "minecraft:chain_command_block", "minecraft:flower_pot"])
    assert.deepEqual(bucketCandidates(blk(id), "Up", "minecraft:water_bucket"), [UP], id);
  // real waterloggable / replaceable blocks keep their V2.4 behaviour
  assert.deepEqual(bucketCandidates(blk("minecraft:lantern"), "Up"), [SELF, UP]);
  assert.deepEqual(bucketCandidates(blk("minecraft:soul_lantern"), "Up"), [SELF, UP]);
  assert.deepEqual(bucketCandidates(blk("minecraft:tube_coral"), "Up"), [SELF, UP]);
  assert.deepEqual(bucketCandidates(blk("minecraft:chain"), "Up"), [SELF, UP]);
  assert.deepEqual(bucketCandidates(blk("minecraft:kelp"), "Up"), [SELF]);
  assert.deepEqual(bucketCandidates(blk("minecraft:sunflower"), "Up"), [SELF]);
});
