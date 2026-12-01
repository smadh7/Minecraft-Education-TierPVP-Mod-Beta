// =============================================================================
//  One "game session" of a given add-on build against a persisted world:
//    node tests/harness/session.mjs <scriptsDir> <scenario.json>
//  The scenario is a list of steps:
//    {join:[id,name]} {leave:id} {tick:n} {call:{module,fn,args,player?}}
//    {mutate:{id, set:{path:value}}}  (changes a profile through the add-on's
//    own getProfile + save, like gameplay does)
//  Prints one JSON line: {log, store}. The world file is written at the end
//  (= the world is saved and closed).
// =============================================================================
import { register } from "node:module";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import path from "node:path";

register("./loader.mjs", import.meta.url);
const [, , scriptsDir, scenarioFile] = process.argv;
const scenario = JSON.parse(readFileSync(scenarioFile, "utf8"));
const E = await import("./engine.mjs");
const H = E.harness;
if (scenario.failReadsAtStart) H.failReads = true;
if (scenario.failKeysAtStart) H.failKeys = scenario.failKeysAtStart;
const url = (f) => pathToFileURL(path.join(scriptsDir, f)).href;
await import(url("main.js"));

const online = new Map();
const setPath = (o, p, v) => {
  const ks = p.split(".");
  let c = o;
  for (const k of ks.slice(0, -1)) c = c[k] ??= {};
  c[ks[ks.length - 1]] = v;
};
for (const step of scenario.steps) {
  if (step.join) {
    const [id, name] = step.join;
    const pl = E.makePlayer(id, name);
    online.set(id, pl);
    H.players.push(pl);
    E.fire("world.afterEvents.playerJoin", { playerId: id, playerName: name });
    E.fire("world.afterEvents.playerSpawn", { player: pl, initialSpawn: true });
  } else if (step.leave) {
    const pl = online.get(step.leave);
    online.delete(step.leave);
    H.players = H.players.filter((p) => p !== pl);
    E.fire("world.beforeEvents.playerLeave", { player: pl });
    E.fire("world.afterEvents.playerLeave", { playerId: pl.id, playerName: pl.name });
  } else if (step.tick) {
    E.advance(step.tick);
  } else if (step.worldLoad) {
    E.fire("world.afterEvents.worldLoad", {});
  } else if (step.failReads !== undefined) {
    H.failReads = step.failReads;
  } else if (step.shutdown) {
    E.fire("system.beforeEvents.shutdown", {}); // the world closes (no leave events)
  } else if (step.arenasReady) {
    const A = await import(url("arenas.js")); // as tools/soak.mjs: skip the (simulated) arena builds
    for (const a of A.ALL_ARENAS) a.ready = true;
  } else if (step.failKeys !== undefined) {
    H.failKeys = step.failKeys; // V2.9.2: only these key prefixes fail to read
  } else if (step.failWrites !== undefined) {
    H.failWrites = step.failWrites;
  } else if (step.mutate) {
    const data = await import(url("data.js"));
    const pl = online.get(step.mutate.id);
    const p = data.getProfile(step.mutate.id, pl?.name);
    for (const [k, v] of Object.entries(step.mutate.set)) setPath(p, k, v);
    if (!step.mutate.nosave) data.save(p); // nosave: a change that waits for the autosave
  } else if (step.call) {
    const mod = await import(url(step.call.module));
    const args = (step.call.args ?? []).map((a) => (typeof a === "string" && a.startsWith("@player:") ? online.get(a.slice(8)) : a));
    try {
      const r = mod[step.call.fn](...args);
      H.log.push(`[call] ${step.call.fn} -> ${JSON.stringify(r)?.slice(0, 300)}`);
    } catch (e) {
      H.log.push(`[call-error] ${step.call.fn}: ${e?.stack ?? e}`);
    }
  }
}
E.saveWorld();
process.stdout.write(JSON.stringify({ log: H.log, writes: H.writes }) + "\n");
