// =============================================================================
//  V2.8.1 stability + performance. The COMPLETE add-on runs in a child
//  process against the simulated engine (tests/harness/engine.mjs with
//  entity simulation): targeted scenarios (tests/harness/scenarios.mjs) and
//  multi-player chaos soaks (tools/soak.mjs) with 2 / 5 / 10 / 15 / 20
//  players. Simulation only - not an in-game test.
// =============================================================================
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const SCRIPTS = path.join(root, "packs/TierPVP_BP/scripts");
function run(file, args) {
  const r = spawnSync(process.execPath, [path.join(root, file), ...args], { cwd: root, encoding: "utf8", timeout: 240000, env: { ...process.env, TPVP_WORLD: "" } });
  assert.equal(r.status, 0, `${file} ${args.join(" ")} failed:\n${r.stderr}`);
  const line = r.stdout.trim().split("\n").pop();
  return JSON.parse(line);
}
const scenario = (name) => run("tests/harness/scenarios.mjs", [name, SCRIPTS]);
const soak = (n, minutes, seed) => run("tools/soak.mjs", [String(n), String(minutes), String(seed), SCRIPTS, "--json"]);

test("bug fix: /spawn while a duel arena is being prepared no longer drops both players into an untracked duel", () => {
  const r = scenario("duel-prep");
  assert.equal(r.errors, 0, r.firstError);
  assert.equal(r.prepState, "preparing", "the forfeit really hit the preparing window");
  assert.equal(r.controlStarted, true, "an uninterrupted pair still gets its duel");
  assert.equal(r.testLeftLobby, undefined, "the forfeiting pair never left the lobby");
  assert.deepEqual(r.modes, { a: "lobby", b: "lobby" });
  assert.deepEqual(r.duelLinks, { a: null, b: null });
  assert.equal(r.aDuelMsgs, 1, "one 'ended without a winner' message, no extra 'cancelled' spam");
});

test("performance: unchanged scoreboard values are not re-sent; changes and rejoins are", () => {
  const r = scenario("scoreboard-cache");
  assert.equal(r.errors, 0, r.firstError);
  assert.ok(r.setScorePer30s <= 12, `1 player, 30 s: ${r.setScorePer30s} scoreboard writes (V2.8.0: ~64)`);
  assert.equal(r.syncAfterChange, 1, "a new Elo is written at once (tier unchanged = not re-sent)");
  assert.equal(r.syncUnchanged, 0, "nothing changed = nothing sent");
  assert.equal(r.syncAfterRejoin, 2, "after a leave the next sync writes both scores again");
});

test("performance: the TOP ELO sidebar is only rebuilt when its rows change; Elo Rain sparkles at half density", () => {
  const data = readFileSync(path.join(SCRIPTS, "data.js"), "utf8");
  assert.match(data, /sig === sidebarSig && parts\.length === rows\.length/);
  assert.match(data, /SCORE_REFRESH = 200/, "every score is still re-asserted at least every 10 s");
  const ev28 = readFileSync(path.join(SCRIPTS, "events28.js"), "utf8");
  assert.match(ev28, /if \(t % 4 === 0\) particle\("minecraft:villager_happy"/);
  const lobby = readFileSync(path.join(SCRIPTS, "lobby.js"), "utf8");
  assert.match(lobby, /getDynamicProperty\("tpvp:podium"\) !== /, "podium owner written only on change");
});

test("performance: lobby inventory guard runs every 4 s after the arrival window; fight items still always vanish; NPC actions not rewritten", () => {
  const r = scenario("lobby-purge");
  assert.equal(r.errors, 0, r.firstError);
  assert.ok(r.removedEarlyTicks >= 0 && r.removedEarlyTicks <= 25, `first 15 s: removed within ~1 s (${r.removedEarlyTicks} ticks)`);
  assert.ok(r.removedLateTicks >= 0 && r.removedLateTicks <= 85, `later: removed within ~4 s (${r.removedLateTicks} ticks)`);
  assert.ok(r.removedAfterReturnTicks >= 0 && r.removedAfterReturnTicks <= 25, "a new arrival restarts the 1 s window");
  assert.ok(r.getItemPerMin <= 700, `1 lobby player, 60 s: ${r.getItemPerMin} slot reads (V2.8.0: ~2160)`);
  assert.equal(r.npcPropWritesPerMin, 0, "NPC menu actions are only written when they change (V2.8.0: 26/min)");
});

for (const [n, minutes, seed] of [
  [2, 6, 11],
  [5, 6, 12],
  [10, 8, 13],
  [15, 10, 14],
  [20, 12, 15],
]) {
  test(`soak ${n} players, ${minutes} simulated minutes: no script errors, nobody stuck, no lost progress`, () => {
    const r = soak(n, minutes, seed);
    assert.equal(r.errors, 0, r.uniqueErrors.join("\n"));
    assert.deepEqual(r.violations, []);
    assert.equal(r.profiles, n, "every player kept a profile");
    assert.ok(r.counts.ffaJoin > 0 && (r.counts.kill ?? 0) > 0, "the soak really played");
    if (n >= 10) assert.ok((r.counts["seen:practice"] ?? 0) > 0 && (r.counts["seen:clutch"] ?? 0) > 0, "practice + Water Clutch were exercised");
    if (n >= 15) assert.ok(Object.keys(r.counts).some((k) => k.startsWith("seen:event:")), "events ran during the soak");
  });
}
