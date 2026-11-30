// =============================================================================
//  Script-cost profiler (SIMULATED engine - not Minecraft).
//    node tools/profile.mjs [players=10] [seconds=60] [scenario=lobby|ffa|mixed] [scriptsDir]
//  Loads the COMPLETE add-on (main.js) against tests/harness/engine.mjs with
//  profiling on, puts N players in the lobby / an FFA arena, runs the world
//  for N seconds and prints:
//    * every repeating timer: runs, total ms, ms per run (JS time only)
//    * engine API call counts per second (getEntities, spawnParticle,
//      runCommand, setDynamicProperty, getBlock, ...)
//  The numbers are JavaScript cost + API call VOLUME in a mock engine. They
//  say which systems do the most work per tick; they are NOT frame times,
//  entity / particle render cost or network cost in the real game.
// =============================================================================
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import path from "node:path";

register("../tests/harness/loader.mjs", import.meta.url);
const [, , nArg = "10", secArg = "60", scenario = "mixed", dirArg] = process.argv.filter((a) => !a.startsWith("--"));
const N = Number(nArg);
const SECONDS = Number(secArg);
const scriptsDir = path.resolve(dirArg ?? "packs/TierPVP_BP/scripts");
const E = await import("../tests/harness/engine.mjs");
const H = E.harness;
const { world } = await import("@minecraft/server");
H.entitySim = true;
// A built world: lobby, annex, AFK and every arena ready (no build work).
const { CONFIG } = await import(pathToFileURL(path.join(scriptsDir, "config.js")).href);
const W = CONFIG.world;
const A = await import(pathToFileURL(path.join(scriptsDir, "arenas.js")).href);
const ready = Object.fromEntries(A.ALL_ARENAS.map((a) => [a.id, true]));
H.store.set(`${CONFIG.ns}:arenas`, JSON.stringify({ v: W.buildVersion, lv: W.lobbyVersion, av: W.afkVersion, xv: W.annexVersion, ready, lobby: true }));
await import(pathToFileURL(path.join(scriptsDir, "main.js")).href);
const ffa = await import(pathToFileURL(path.join(scriptsDir, "ffa.js")).href);
E.fire("world.afterEvents.worldLoad", {});
E.advance(40);
for (let i = 0; i < N; i++) {
  const pl = E.makePlayer(String(-100 - i), `P${i}`);
  H.players.push(pl);
  E.fire("world.afterEvents.playerJoin", { playerId: pl.id, playerName: pl.name });
  E.fire("world.afterEvents.playerSpawn", { player: pl, initialSpawn: true });
}
E.advance(100);
if (scenario !== "lobby") {
  const inFfa = scenario !== "mixed" ? H.players : H.players.filter((_, i) => i % 2 === 0);
  for (const pl of inFfa) {
    try {
      ffa.joinFfa(pl, "colosseum", "sword");
    } catch (e) {
      H.log.push(`[join-error] ${e}`);
    }
  }
}
E.advance(100);
// scenario "event:<kind>": force that event in the players' arena, measure while it runs
let eventInfo;
if (scenario.startsWith("event:")) {
  const ev = await import(pathToFileURL(path.join(scriptsDir, "events.js")).href);
  world.structureManager ??= undefined;
  eventInfo = { forced: ev.forceEvent(scenario.slice(6)) };
  E.advance(20 * 12); // warning countdown
  eventInfo.status = ev.eventStatus();
}
// measure
H.calls.clear();
H.timerStats.clear();
H.profile = true;
H.attribute = process.argv.includes("--sites");
H.callSites.clear();
const t0 = performance.now();
E.advance(SECONDS * 20);
const total = performance.now() - t0;
H.profile = false;
const timers = [...H.timerStats.entries()].sort((a, b) => b[1].ms - a[1].ms);
const out = {
  scenario,
  players: N,
  seconds: SECONDS,
  totalMs: +total.toFixed(1),
  msPerTick: +(total / (SECONDS * 20)).toFixed(3),
  timers: timers.map(([site, s]) => ({ site, every: s.every, runs: s.runs, ms: +s.ms.toFixed(1), msPerRun: +(s.ms / s.runs).toFixed(3) })),
  callsPerSecond: Object.fromEntries([...H.calls.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, v]) => [k, +(v / SECONDS).toFixed(1)])),
  sites: Object.fromEntries([...H.callSites.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, v]) => [k, +(v / SECONDS).toFixed(1)])),
  inFfa: H.players.length,
  eventInfo,
  entities: H.entities.reduce((m, e) => ((m[e.typeId] = (m[e.typeId] ?? 0) + 1), m), {}),
  timerErrors: H.log.filter((l) => l.startsWith("[timer-error]")).length,
  firstError: H.log.find((l) => l.startsWith("[timer-error]"))?.slice(0, 400),
};
if (process.argv.includes("--json")) process.stdout.write(JSON.stringify(out) + "\n");
else {
  console.log = (...a) => process.stdout.write(a.join(" ") + "\n");
  console.log(`scenario=${scenario} players=${N} seconds=${SECONDS} total=${out.totalMs}ms (${out.msPerTick} ms/tick, mock engine)`);
  console.log("\nTop repeating timers (JS ms in the mock):");
  for (const t of out.timers.slice(0, 25)) console.log(`  ${t.site.padEnd(22)} every ${String(t.every).padStart(4)}t  runs ${String(t.runs).padStart(5)}  ${String(t.ms).padStart(8)} ms  ${t.msPerRun} ms/run`);
  console.log("\nAPI calls per second:");
  for (const [k, v] of Object.entries(out.callsPerSecond)) console.log(`  ${k.padEnd(28)} ${v}`);
  if (H.attribute) {
    console.log("\nAPI calls per second by call site:");
    for (const [k, v] of Object.entries(out.sites)) console.log(`  ${k.padEnd(48)} ${v}`);
  }
  console.log(`\nscript-spawned entities alive at the end: ${JSON.stringify(out.entities)}`);
  if (eventInfo) console.log(`\nevent: ${JSON.stringify(eventInfo)}`);
  console.log(`\ntimer errors: ${out.timerErrors}${out.firstError ? `\n${out.firstError}` : ""}`);
}
