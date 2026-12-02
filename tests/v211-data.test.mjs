// V2.11 save-data audit: server settings + vow records never lose stored data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world } from "@minecraft/server";

const store = new Map();
let failRead = false;
world.getDynamicProperty = (k) => {
  if (failRead) throw new Error("not ready");
  return store.get(k);
};
world.setDynamicProperty = (k, v) => (v === undefined ? store.delete(k) : store.set(k, v));
world.getDynamicPropertyIds = () => [...store.keys()];

test("server settings: unreadable -> never saved over; damaged -> backed up before any change", async () => {
  const S = await import("../packs/TierPVP_BP/scripts/settings.js");
  const keys = () => [...store.keys()];
  // unreadable at the moment: an admin change is refused, nothing written
  failRead = true;
  const before = new Map(store);
  S.updateSettings({ chaosEnabled: true });
  failRead = false;
  assert.deepEqual(new Map(store), before, "nothing written while unreadable");
  // damaged value (first real read of this module): copied to a backup first
  store.set("tpvp:settings", "{not json");
  S.settings();
  assert.equal(store.get("tpvp:bak:damaged:tpvp:settings"), "{not json", "the damaged value is kept in a backup");
  S.updateSettings({ chaosEnabled: true });
  assert.notEqual(store.get("tpvp:settings"), "{not json");
  assert.equal(store.get("tpvp:bak:damaged:tpvp:settings"), "{not json", "backup untouched by the change");
});

test("vow records: unknown values from a newer version / damage travel along, never dropped", async () => {
  const VL = await import("../packs/TierPVP_BP/scripts/vowlogic.js");
  const p = { vows: { active: "future_vow", prog: 3, kept: ["restraint", "future_kept"], cd: 0, pact: "future_pact" } };
  const v = VL.vowsOf(p);
  assert.equal(v.legacy_active, "future_vow");
  assert.deepEqual(v.legacy_kept, ["future_kept"]);
  assert.equal(v.legacy_pact, "future_pact");
  assert.deepEqual(v.kept, ["restraint"], "kept vows never reset");
  // idempotent: reading again changes nothing
  const snap = JSON.stringify(p);
  VL.vowsOf(p);
  assert.equal(JSON.stringify(p), snap);
});
