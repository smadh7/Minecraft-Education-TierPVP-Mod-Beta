// Imports the complete add-on (main.js and every module it pulls in) against a
// mocked engine. Catches circular-import ordering bugs, top-level crashes and
// missing exports that the type checker can't see.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("main.js loads and wires up every system", () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const code = `
    import { register } from "node:module";
    register("./tests/smoke-loader.mjs", "file://${root}");
    await import("./packs/TierPVP_BP/scripts/main.js");
    console.log(JSON.stringify({ subs: globalThis.__subs, intervals: globalThis.__intervals }));
  `;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", code], { cwd: root, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const { subs } = JSON.parse(r.stdout.trim().split("\n").pop());
  for (const ev of [
    "system.beforeEvents.startup",
    "world.beforeEvents.entityHurt",
    "world.afterEvents.entityDie",
    "world.afterEvents.playerSpawn",
    "world.afterEvents.playerLeave",
    "world.beforeEvents.playerBreakBlock",
    "world.afterEvents.playerPlaceBlock",
    "world.beforeEvents.itemUse",
    "world.afterEvents.itemCompleteUse",
    "world.afterEvents.playerHotbarSelectedSlotChange",
    "world.beforeEvents.playerInteractWithBlock",
    "world.afterEvents.entitySpawn",
  ]) assert.ok(subs.includes(ev), `missing subscription: ${ev}\n got: ${subs.join(", ")}`);
});
