// =============================================================================
//  Chaos / soak simulation (SIMULATED engine - not Minecraft).
//    node tools/soak.mjs [players=15] [minutes=10] [seed=1] [scriptsDir]
//  Loads the COMPLETE add-on (main.js) against tests/harness/engine.mjs and
//  lets N fake players do random things for M simulated minutes: join FFA on
//  every map with every kit, kill each other, die to the void, respawn, go to
//  spawn, queue duels, start practice, queue Water Clutch, AFK, leave and
//  rejoin (also mid-event / mid-transition), and an admin forces every event.
//  Reports script errors (timers + event handlers), invariant violations and
//  whether any profile lost progress. Prints JSON with --json.
// =============================================================================
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import path from "node:path";

register("../tests/harness/loader.mjs", import.meta.url);
const args = process.argv.filter((a) => !a.startsWith("--"));
const [, , nArg = "15", minArg = "10", seedArg = "1", dirArg] = args;
const N = Number(nArg);
const MINUTES = Number(minArg);
let seed = Number(seedArg) >>> 0 || 1;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const pick = (a) => a[Math.floor(rnd() * a.length)];
// The add-on's own Math.random (events, spawns) is seeded too: reproducible runs.
Math.random = rnd;

const scriptsDir = path.resolve(dirArg ?? "packs/TierPVP_BP/scripts");
const url = (f) => pathToFileURL(path.join(scriptsDir, f)).href;
const E = await import("../tests/harness/engine.mjs");
const H = E.harness;
H.entitySim = true;
const { world } = await import("@minecraft/server");
world.structureManager = { delete() {}, createFromWorld() {}, place() {}, get: () => ({}) };
const { CONFIG } = await import(url("config.js"));
CONFIG.admin.names = [...new Set([...(CONFIG.admin.names ?? []), "MADHUP"])];
const W = CONFIG.world;
const A = await import(url("arenas.js"));
const ready = Object.fromEntries(A.ALL_ARENAS.map((a) => [a.id, true]));
H.store.set(`${CONFIG.ns}:arenas`, JSON.stringify({ v: W.buildVersion, lv: W.lobbyVersion, av: W.afkVersion, xv: W.annexVersion, ready, lobby: true }));
// 2.9 Ice Boat: the track counts as built (the mock has no ticking areas)
if (CONFIG.iceboat) H.store.set(`${CONFIG.ns}:iceboat`, JSON.stringify({ v: CONFIG.iceboat.trackVersion, built: true }));
await import(url("main.js"));
let IB;
try {
  IB = await import(url("iceboat.js"));
} catch {}
const ffa = await import(url("ffa.js"));
const duels = await import(url("duels.js"));
const lobby = await import(url("lobby.js"));
const data = await import(url("data.js"));
const state = await import(url("state.js"));
const ev = await import(url("events.js"));
const L = await import(url("eventlogic.js"));
const { MAPS } = await import(url("maps.js"));
const { KITS } = await import(url("kits.js"));
const IL = await import(url("inputlock.js"));
const SL = await import(url("softlock.js"));
const stuckSince = new Map();
let clutch, practice, afk;
const pdefs = await import(url("practicedefs.js"));
try {
  clutch = await import(url("clutch.js"));
  practice = await import(url("practice.js"));
  afk = await import(url("afk.js"));
} catch {}
for (const a of A.ALL_ARENAS) a.ready = true;
E.fire("world.afterEvents.worldLoad", {});
E.advance(40);

const ffaKits = KITS.filter((k) => k.rules?.ffa !== false).map((k) => k.id);
const duelKits = KITS.map((k) => k.id);
const mapIds = Object.keys(MAPS);
const online = new Map();
const offline = [];
const counts = {};
const bump = (k) => (counts[k] = (counts[k] ?? 0) + 1);
const trail = new Map();
const note = (pl, what) => {
  const a = trail.get(pl.id) ?? [];
  a.push(`${H.tick}:${what}:${state.session(pl).mode}`);
  if (a.length > 12) a.shift();
  trail.set(pl.id, a);
};
const violations = [];
const drain = () => new Promise((r) => setImmediate(r));
const vio = (what) => {
  if (violations.length < 200) violations.push(`t=${H.tick} ${what}`);
};

function join(id, name) {
  const pl = E.makePlayer(id, name);
  pl.location = { ...W.lobbySpawn };
  online.set(id, pl);
  H.players.push(pl);
  E.fire("world.afterEvents.playerJoin", { playerId: id, playerName: name });
  E.fire("world.afterEvents.playerSpawn", { player: pl, initialSpawn: true });
  bump("join");
}
function leave(pl) {
  online.delete(pl.id);
  H.players = H.players.filter((p) => p !== pl);
  E.fire("world.beforeEvents.playerLeave", { player: pl });
  E.fire("world.afterEvents.playerLeave", { playerId: pl.id, playerName: pl.name });
  pl.isValid = false;
  offline.push([pl.id, pl.name]);
  bump("leave");
}
function die(victim, killer) {
  const src = killer ? { damagingEntity: killer, cause: "entityAttack" } : { cause: "void" };
  E.fire("world.afterEvents.entityDie", { deadEntity: victim, damageSource: src });
  const at = H.tick;
  // the engine respawns the player a little later
  E.harness.timers.push({ id: H.timers.length + 1, at: at + 10 + Math.floor(rnd() * 30), every: 0, cb: () => victim.isValid && E.fire("world.afterEvents.playerSpawn", { player: victim, initialSpawn: false }) });
  bump(killer ? "kill" : "void");
}

for (let i = 0; i < N; i++) join(String(-1000 - i), i === 0 ? "MADHUP" : `P${i}`);
E.advance(60);
// Baseline progress (for "never lose progress"): elo / kills / playtime per id.
const snap = () => Object.fromEntries(data.allProfiles().map((p) => [p.id, { elo: p.elo, kills: p.kills ?? 0, games: p.games ?? 0, play: p.playtime ?? p.playSeconds ?? 0 }]));

const totalTicks = MINUTES * 60 * 20;
let nextEventAt = 600;
const evKinds = L.EVENT_KINDS;
let evIdx = 0;
const errBefore = H.log.length;
const t0 = performance.now();
for (let tick = 0; tick < totalTicks; tick += 5) {
  // a few random actions every quarter second
  for (let k = 0; k < Math.max(1, Math.round(N / 8)); k++) {
    const r = rnd();
    const pl = pick([...online.values()]);
    if (!pl) break;
    const s = state.session(pl);
    note(pl, r.toFixed(3));
    try {
      if (r < 0.22) {
        if (s.mode === "lobby" || s.mode === "ffa") ffa.joinFfa(pl, pick(mapIds), pick(ffaKits)), bump("ffaJoin");
      } else if (r < 0.42) {
        // a kill between two players in the same arena
        const foes = [...online.values()].filter((o) => o !== pl && state.session(o).mode === s.mode && state.session(o).arenaId && state.session(o).arenaId === s.arenaId);
        if (foes.length) {
          const f = pick(foes);
          note(f, `killedBy:${pl.name}`);
          die(f, pl);
        }
      } else if (r < 0.46) {
        if (s.mode !== "lobby") die(pl, undefined);
      } else if (r < 0.52) {
        lobby.sendToLobby(pl), bump("spawn");
      } else if (r < 0.56) {
        if (s.mode === "lobby") duels.joinQueue(pl, pick(duelKits)), bump("duelQueue");
      } else if (r < 0.58) {
        if (s.mode === "lobby" && practice) practice.startPractice(pl, { typeId: pick(Object.keys(pdefs.BOT_TYPES)), diffId: pick(Object.keys(pdefs.DIFFICULTIES)) }), bump("practice");
      } else if (r < 0.61) {
        if (s.mode === "lobby" && clutch) clutch.joinClutchQueue(pl), bump("clutchQueue");
      } else if (r < 0.615) {
        if (online.size > 2) leave(pl);
      } else if (r < 0.64) {
        const back = offline.shift();
        if (back) join(...back);
      } else if (r < 0.66) {
        // 2.9 Ice Boat: race / spectate, and leave again
        if (IB && s.mode === "lobby") IB.joinIceBoat(pl, rnd() < 0.8 ? "race" : "spectate"), bump("iceboat");
        else if (IB && s.mode === "boat") IB.leaveIceBoat(pl), bump("iceboatLeave");
      }
    } catch (e) {
      vio(`action threw: ${e?.stack ?? e}`);
    }
  }
  if (tick >= nextEventAt) {
    const st = ev.eventStatus();
    if (st.state !== "running" && st.state !== "warning") {
      const kind = evKinds[evIdx++ % evKinds.length];
      const r = ev.forceEvent(kind);
      bump(typeof r === "string" ? "eventRefused" : `event:${kind}`);
    }
    nextEventAt = tick + 20 * (process.argv.includes("--events") ? 25 : 45);
  }
  E.advance(5);
  await drain(); // async continuations (duel start after the arena, forms...) run between ticks, as in the engine
  // invariants every second
  if (tick % 100 === 0) {
    for (const pl of online.values()) bump(`seen:${state.session(pl).mode}`);
    if (duels.activeDuelCount?.()) bump("seen:duelLive");
    const es = ev.eventStatus();
    if (es.state === "running") bump(`seen:event:${es.kind}`);
    if (clutch?.activeClutchMatches?.()?.length ?? clutch?.activeClutchMatches?.()?.size) bump("seen:clutchMatch");
  }
  if (tick % 20 === 0) {
    for (const pl of online.values()) {
      const s = state.session(pl);
      if (!s.mode) vio(`${pl.name} has no session mode`);
      if (s.mode === "ffa" && !s.arenaId) vio(`${pl.name} in FFA without an arena`);
      // a broken state that lasts 30 s (the watchdog's own grace is shorter for some)
      const codes = SL.issuesOf(pl).map((i) => i.code).filter((c) => c !== "spectator").join(",");
      if (codes) {
        const since = stuckSince.get(pl.id + codes) ?? H.tick;
        stuckSince.set(pl.id + codes, since);
        if (H.tick - since > 600 && !pl.__stuck) {
          pl.__stuck = true;
          vio(`${pl.name} stuck 30 s with ${codes}; trail ${JSON.stringify(trail.get(pl.id))}`);
        }
      } else for (const k of [...stuckSince.keys()]) if (k.startsWith(pl.id)) stuckSince.delete(k);
      const es = ev.eventStatus();
      const evArena = es.state === "running" ? es.arenaId : undefined;
      if (s.eventKitId && s.arenaId !== evArena) {
        pl.__ek = (pl.__ek ?? 0) + 1;
        if (pl.__ek === 10) vio(`${pl.name} kept event kit ${s.eventKitId} for 10 s outside the event (mode ${s.mode}, arena ${s.arenaId}, event ${JSON.stringify(es)})`);
      } else pl.__ek = 0;
      if (s.mode === "duel" && !duels.duelOf(pl) && !pl.__dv) {
        pl.__dv = true;
        vio(`${pl.name} in duel mode without a duel; trail ${JSON.stringify(trail.get(pl.id))}`);
      }
      if (s.mode === "lobby" && s.arenaId) vio(`${pl.name} in lobby with arenaId ${s.arenaId}`);
      if (s.mode === "boat") bump("seen:boat");
      if (s.mode === "boat" && s.eventKitId) vio(`${pl.name} racing with event kit ${s.eventKitId}`);
    }
    // no boat without its racer (after the 1 s sweep had a chance)
    if (IB && tick % 200 === 0) {
      const boats = H.entities.filter((e) => e.typeId === "minecraft:boat" && e.isValid);
      const racers = [...online.values()].filter((p) => IB.inIceBoat(p.id)).length;
      if (boats.length > racers + 2) vio(`${boats.length} ice boats for ${racers} racers`);
    }
  }
}
const before = snap();
// let everything settle, everyone to spawn, events end
const settle = async (n) => {
  for (let i = 0; i < n; i += 5) {
    E.advance(5);
    await drain();
  }
};
await settle(20 * 30);
try {
  ev.stopEvent();
} catch {}
await settle(20 * 15);
for (const pl of online.values()) {
  if (IB && state.session(pl).mode === "boat") IB.leaveIceBoat(pl);
  duels.leaveQueue(pl, true);
  clutch?.leaveClutchQueue(pl, true);
  duels.forfeit(pl.id, "forfeit");
  lobby.sendToLobby(pl);
}
await settle(400);
for (const pl of online.values()) {
  const s = state.session(pl);
  if (s.mode !== "lobby") vio(`after settle ${pl.name} still in mode ${s.mode} duelId=${s.duelId} arena=${s.arenaId} live=${!!duels.duelOf(pl)} msgs=${process.env.SOAK_DEBUG ? JSON.stringify(H.log.filter((l) => l.includes(pl.name)).slice(-3)) : ""}`);
  if (s.eventKitId) vio(`after settle ${pl.name} still has event kit ${s.eventKitId}`);
  const holds = IL.holdsOf(pl.id);
  if (holds?.length) vio(`after settle ${pl.name} still frozen by ${JSON.stringify(holds)}`);
  const issues = SL.issuesOf(pl).filter((i) => i.code !== "spectator");
  if (issues.length) vio(`after settle ${pl.name} softlock issues ${JSON.stringify(issues.map((i) => i.code))}`);
}
const est = ev.eventStatus();
if (est.state === "running" || est.state === "warning" || est.pendingCleanup) vio(`after settle the event system is ${JSON.stringify(est)}`);
const rec = SL.recoveryLog?.() ?? [];
counts.softlockRecoveries = rec.length;
counts.recoveryCodes = [...new Set(rec.map((r) => r.code ?? r.c ?? JSON.stringify(r).slice(0, 60)))].join(",");
const after = snap();
for (const [id, b] of Object.entries(before)) {
  const a = after[id];
  if (!a) vio(`profile ${id} disappeared`);
  else if (a.kills < b.kills || a.games < b.games) vio(`profile ${id} lost progress ${JSON.stringify(b)} -> ${JSON.stringify(a)}`);
}
const errors = H.log.slice(errBefore).filter((l) => /^\[(timer-error|event-error)\]/.test(l));
const uniq = new Map();
for (const e of errors) {
  const k = e.split("\n").slice(0, process.argv.includes("--deep") ? 6 : 2).join(" | ").slice(0, 900);
  uniq.set(k, (uniq.get(k) ?? 0) + 1);
}
const out = {
  players: N,
  minutes: MINUTES,
  seed: Number(seedArg),
  wallMs: Math.round(performance.now() - t0),
  counts,
  errors: errors.length,
  uniqueErrors: [...uniq.entries()].map(([k, n]) => `${n}x ${k}`),
  violations,
  warnings: [...new Set(H.log.filter((l) => l.startsWith("[warn]")).map((l) => l.slice(0, 200)))].slice(0, 15),
  totals: { kills: Object.values(after).reduce((a, p) => a + p.kills, 0), games: Object.values(after).reduce((a, p) => a + p.games, 0) },
  profiles: Object.keys(after).length,
};
if (process.argv.includes("--json")) process.stdout.write(JSON.stringify(out) + "\n");
else process.stdout.write(JSON.stringify(out, null, 1) + "\n");
