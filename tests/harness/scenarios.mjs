// =============================================================================
//  Targeted multi-player scenarios against the COMPLETE add-on (main.js) in
//  the simulated engine (tests/harness/engine.mjs with entity simulation).
//    node tests/harness/scenarios.mjs <scenario> [scriptsDir]
//  Prints one JSON line with what happened; tests/v281.test.mjs asserts it.
//  Simulation only - not an in-game test.
// =============================================================================
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import path from "node:path";

register("./loader.mjs", import.meta.url);
const [, , scenario, dirArg] = process.argv;
const scriptsDir = path.resolve(dirArg ?? "packs/TierPVP_BP/scripts");
const url = (f) => pathToFileURL(path.join(scriptsDir, f)).href;
const E = await import("./engine.mjs");
const H = E.harness;
H.entitySim = true;
let seed = 7;
Math.random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const { world } = await import("@minecraft/server");
world.structureManager = { delete() {}, createFromWorld() {}, place() {}, get: () => ({}) };
const { CONFIG } = await import(url("config.js"));
const W = CONFIG.world;
const A = await import(url("arenas.js"));
const ready = Object.fromEntries(A.ALL_ARENAS.map((a) => [a.id, true]));
H.store.set(`${CONFIG.ns}:arenas`, JSON.stringify({ v: W.buildVersion, lv: W.lobbyVersion, av: W.afkVersion, xv: W.annexVersion, ready, lobby: true }));
if (scenario.startsWith("iceboat")) H.store.set(`${CONFIG.ns}:iceboat`, JSON.stringify({ v: CONFIG.iceboat.trackVersion, built: scenario !== "iceboat-unbuilt" }));
if (scenario === "iceboat-tracks") {
  // V2.9.1 difficulties: all three islands built; a V2.9.0 record on the original route.
  for (const k of ["iceboat_easy", "iceboat_hard"]) H.store.set(`${CONFIG.ns}:${k}`, JSON.stringify({ v: CONFIG.iceboat.trackVersion, built: true }));
  H.store.set(`${CONFIG.ns}:iceboatpb`, JSON.stringify({ "-9": { n: "OldRacer", run: 2400, lap: 1150, runs: 3, at: 1 } }));
}
await import(url("main.js"));
for (const a of A.ALL_ARENAS) a.ready = true;
E.fire("world.afterEvents.worldLoad", {});
E.advance(40);
const state = await import(url("state.js"));
const duels = await import(url("duels.js"));
const data = await import(url("data.js"));

const players = new Map();
function join(id, name) {
  const pl = E.makePlayer(id, name);
  pl.location = { ...W.lobbySpawn };
  const msgs = [];
  pl.sendMessage = (t) => msgs.push(String(t?.rawtext ? JSON.stringify(t) : t));
  pl.msgs = msgs;
  players.set(id, pl);
  H.players.push(pl);
  E.fire("world.afterEvents.playerJoin", { playerId: id, playerName: name });
  E.fire("world.afterEvents.playerSpawn", { player: pl, initialSpawn: true });
  return pl;
}
const mode = (pl) => state.session(pl).mode;
/** Let pending promise continuations run (the engine does this after every callback). */
const drain = () => new Promise((r) => setImmediate(r));
const out = { scenario };

if (scenario === "duel-prep") {
  // In this harness an \`await\` resumes only after the whole advance() call
  // (in the game: after the arena rebuild, a few seconds), so the matched
  // pair sits in "preparing" while the timers below run - the window in
  // which /spawn (forfeit) used to leave a ghost duel behind.
  const a = join("-1", "Alpha");
  const b = join("-2", "Bravo");
  const c = join("-3", "Charlie");
  const d = join("-4", "Delta");
  E.advance(40);
  // control pair: no interruption -> the duel really starts
  duels.joinQueue(c, "sword");
  duels.joinQueue(d, "sword");
  // test pair: /spawn (forfeit) while the arena is being prepared
  duels.joinQueue(a, "axe");
  duels.joinQueue(b, "axe");
  let prep;
  const at = (n, cb) => H.timers.push({ id: H.timers.length + 1, at: H.tick + n, every: 0, cb });
  at(30, () => {
    prep = duels.duelOf(a)?.state;
    duels.forfeit(a.id, "forfeit"); // exactly what /spawn does in this state
  });
  E.advance(60);
  out.prepState = prep ?? null;
  let controlStarted = false;
  for (let i = 0; i < 400; i++) {
    await drain(); // pending async continuations (startDuel after the arena is ready) run here
    E.advance(1);
    if (mode(c) === "duel" && duels.duelOf(c)) controlStarted = true;
    if ((mode(a) !== "lobby" || mode(b) !== "lobby") && !out.testLeftLobby) out.testLeftLobby = `${mode(a)}/${mode(b)} at +${i}`;
  }
  out.controlStarted = controlStarted;
  out.modes = { a: mode(a), b: mode(b) };
  out.duelLinks = { a: state.session(a).duelId ?? null, b: state.session(b).duelId ?? null };
  out.cMsgs = c.msgs.slice(-2);
  out.arenas = A.DUEL_ARENAS.slice(0, 4).map((x) => `${x.id}:${x.ready}/${x.busy}/${x.building}`);
  out.aDuelMsgs = a.msgs.filter((m) => /Duel (ended|cancelled)/.test(m)).length;
} else if (scenario === "practice-double") {
  const practice = await import(url("practice.js"));
  const a = join("-1", "Alpha");
  E.advance(40);
  const opts = { typeId: "sword", diffId: "easy" };
  const busyBefore = A.PRACTICE_ARENAS.filter((x) => x.busy).length;
  practice.startPractice(a, opts);
  practice.startPractice(a, opts); // second click before the pit is ready
  await drain();
  E.advance(5);
  await drain();
  out.busyAfterStart = A.PRACTICE_ARENAS.filter((x) => x.busy).length - busyBefore;
  out.mode = mode(a);
  practice.leavePractice(a.id, true);
  E.advance(5);
  await drain();
  out.busyAfterLeave = A.PRACTICE_ARENAS.filter((x) => x.busy).length - busyBefore;
} else if (scenario === "scoreboard-cache") {
  const a = join("-1", "Alpha");
  E.advance(40);
  H.profile = true;
  H.calls.clear();
  E.advance(20 * 30);
  out.setScorePer30s = H.calls.get("setScore") ?? 0;
  // a profile change is mirrored at once (no caching of NEW values)
  const p = data.profileOf(a);
  const before = H.calls.get("setScore") ?? 0;
  p.elo += 40;
  data.syncScores(a);
  out.syncAfterChange = (H.calls.get("setScore") ?? 0) - before;
  const before2 = H.calls.get("setScore") ?? 0;
  data.syncScores(a);
  out.syncUnchanged = (H.calls.get("setScore") ?? 0) - before2;
  // rejoin forgets the cache: the next sync writes again
  E.fire("world.afterEvents.playerLeave", { playerId: a.id, playerName: a.name });
  const before3 = H.calls.get("setScore") ?? 0;
  data.syncScores(a);
  out.syncAfterRejoin = (H.calls.get("setScore") ?? 0) - before3;
}
else if (scenario === "lobby-purge") {
  // 2.8.1 lobby inventory guard cadence: 1 s for the first 15 s after
  // arriving, then every 4 s. A fight item must still always disappear.
  const { ItemStack } = await import("@minecraft/server");
  const a = join("-1", "Alpha");
  E.advance(40);
  const inv = a.getComponent("minecraft:inventory").container;
  const until = (max) => {
    for (let t = 0; t < max; t += 5) {
      if (!inv.getItem(20)) return t;
      E.advance(5);
    }
    return -1;
  };
  inv.setItem(20, new ItemStack("minecraft:lava_bucket", 1));
  out.removedEarlyTicks = until(400);
  E.advance(20 * 20); // well past the fast window
  inv.setItem(20, new ItemStack("minecraft:lava_bucket", 1));
  out.removedLateTicks = until(400);
  H.profile = true;
  H.calls.clear();
  E.advance(20 * 60);
  out.getItemPerMin = H.calls.get("getItem") ?? 0;
  out.npcPropWritesPerMin = H.calls.get("entity.setDynamicProperty") ?? 0;
  // a trip out and back restarts the fast window
  state.session(a).mode = "ffa";
  E.advance(20);
  state.session(a).mode = "lobby";
  E.advance(25);
  inv.setItem(20, new ItemStack("minecraft:lava_bucket", 1));
  out.removedAfterReturnTicks = until(400);
}
else if (scenario === "iceboat" || scenario === "iceboat-unbuilt") {
  // 2.9 Ice Boat Racing: join, race, shortcut, falls, dismounts, exits,
  // isolation from the PvP modes and from profile data.
  const IBm = await import(url("iceboat.js"));
  const LG = await import(url("iceboatlogic.js"));
  const ffa = await import(url("ffa.js"));
  const practice = await import(url("practice.js"));
  const kits = await import(url("kits.js"));
  const IC = CONFIG.iceboat;
  const C0 = IC.center;
  const a = join("-1", "Alpha");
  const b = join("-2", "Bravo");
  E.advance(40);
  await drain();
  const prof = (pl) => {
    const p = data.profileOf(pl);
    return JSON.stringify({ elo: p.elo, kills: p.kills, deaths: p.deaths, kits: p.kits, ks: p.killstreak ?? p.streak, layouts: p.layouts, clutch: p.clutch });
  };
  const profBefore = prof(a);
  // riding is simulated: the player rides whatever `ridingOn` says
  for (const pl of [a, b]) {
    const orig = pl.getComponent;
    pl.ridingOn = undefined;
    pl.getComponent = (c) => (c === "minecraft:riding" || c === "riding" ? (pl.ridingOn && pl.ridingOn.isValid ? { entityRidingOn: pl.ridingOn } : undefined) : orig(c));
  }
  const boatsOf = (pl) => H.entities.filter((e) => e.typeId === "minecraft:boat" && e.hasTag(`tpvp_iceboat_${pl.id.replace(/-/g, "m")}`));
  const allBoats = () => H.entities.filter((e) => e.typeId === "minecraft:boat");
  const sit = (pl) => {
    pl.ridingOn = boatsOf(pl)[0];
    return !!pl.ridingOn;
  };
  const inv = (pl) => {
    const c = pl.getComponent("minecraft:inventory").container;
    const out = [];
    for (let i = 0; i < c.size; i++) if (c.getItem(i)) out.push(c.getItem(i).nameTag ?? c.getItem(i).typeId);
    return out;
  };
  if (scenario === "iceboat-unbuilt") {
    IBm.joinIceBoat(a, "race");
    out.modeUnbuilt = mode(a);
    out.buildingAfterJoin = IBm.iceTrackBuilding();
    out.msgUnbuilt = a.msgs.some((m) => m.includes("isn't built yet"));
  } else {
    // --- join ---
    out.joined = IBm.joinIceBoat(a, "race");
    out.mode = mode(a);
    E.advance(10);
    out.inv = inv(a);
    out.boats = boatsOf(a).length;
    out.seated = sit(a);
    // --- isolation while racing ---
    ffa.joinFfa(a, "colosseum", kits.FFA_KITS?.[0]?.id ?? "sword");
    duels.joinQueue(a, "sword");
    await practice.startPractice(a, { typeId: "sword", diffId: "easy" });
    out.modeAfterOtherJoins = mode(a);
    out.queueKit = state.session(a).queueKit ?? null;
    const hurt = { hurtEntity: a, damageSource: { cause: "entityAttack", damagingEntity: b }, damage: 5, cancel: false };
    E.fire("world.beforeEvents.entityHurt", hurt);
    out.hurtCancelled = hurt.cancel;
    const hit = { hurtEntity: b, damageSource: { cause: "entityAttack", damagingEntity: a }, damage: 5, cancel: false };
    E.fire("world.beforeEvents.entityHurt", hit);
    out.hitByRacerCancelled = hit.cancel;
    // nobody boards somebody else's boat
    const board = { player: b, target: boatsOf(a)[0], cancel: false };
    E.fire("world.beforeEvents.playerInteractWithEntity", board);
    out.foreignBoardCancelled = board.cancel;
    // --- drive: along the centre line at ~1.5 blocks per tick, 2 laps ---
    const segs = LG.segments();
    const drive = (fromSeg, toSeg, laps = 1, startT = 0) => {
      let n = 0;
      for (let lap = 0; lap < laps; lap++)
        for (let k = 0; k < segs.length; k++) {
          const sgi = (fromSeg + k) % segs.length;
          const sg = segs[sgi];
          for (let t = 0; t < sg.len; t += 3) {
            a.location = { x: C0.x + sg.a.x + sg.d.x * t, y: C0.y, z: C0.z + sg.a.z + sg.d.z * t };
            E.advance(2);
            n++;
          }
        }
      return n;
    };
    // from the grid: cross the line, 2 full laps, then up to the line again
    drive(0, 0, IC.laps);
    const sg0 = segs[0];
    for (let t = 0; t <= sg0.len / 2 + 4; t += 3) {
      a.location = { x: C0.x + sg0.a.x + sg0.d.x * t, y: C0.y, z: C0.z + sg0.a.z + sg0.d.z * t };
      E.advance(2);
    }
    const bd = LG.parseBoard(H.store.get(`${CONFIG.ns}:iceboatpb`));
    out.boardRun = bd[a.id]?.run ?? null;
    out.boardLap = bd[a.id]?.lap ?? null;
    out.finishMsg = a.msgs.some((m) => m.includes("Finished in"));
    out.expectedRunTicks = Math.round((LG.lapLength() * IC.laps) / 1.5);
    // --- shortcut: jump straight from gate 1 to the line skipping the rest ---
    const runsBefore = bd[a.id]?.runs ?? 0;
    const g1 = segs[1];
    a.location = { x: C0.x + g1.mid.x + g1.d.x * 3, y: C0.y, z: C0.z + g1.mid.z + g1.d.z * 3 };
    E.advance(2);
    for (let t = 0; t <= sg0.len / 2 + 4; t += 3) {
      a.location = { x: C0.x + sg0.a.x + sg0.d.x * t, y: C0.y, z: C0.z + sg0.a.z + sg0.d.z * t };
      E.advance(2);
    }
    // two "laps" of cutting the infield: never counted
    for (let i = 0; i < 2; i++) {
      for (let t = 0; t <= sg0.len; t += 3) {
        a.location = { x: C0.x + sg0.a.x + sg0.d.x * t, y: C0.y, z: C0.z + sg0.a.z + sg0.d.z * t };
        E.advance(2);
      }
      for (let t = sg0.len; t >= 0; t -= 6) {
        a.location = { x: C0.x + sg0.a.x + sg0.d.x * t, y: C0.y, z: C0.z + sg0.a.z + sg0.d.z * t + 30 }; // back through the infield
        E.advance(2);
      }
    }
    out.shortcutRuns = (LG.parseBoard(H.store.get(`${CONFIG.ns}:iceboatpb`))[a.id]?.runs ?? 0) - runsBefore;
    // --- fall off the track -> fresh boat at the last checkpoint ---
    const oldBoat = boatsOf(a)[0];
    a.location = { x: a.location.x, y: C0.y - 10, z: a.location.z };
    E.advance(4);
    E.advance(20);
    out.oldBoatGoneAfterFall = !oldBoat?.isValid;
    out.boatsAfterFall = boatsOf(a).length;
    out.backOnTrack = a.location.y >= C0.y;
    sit(a);
    // --- dismount for 2 s -> new boat ---
    E.advance(40); // the seating retries finish
    const b2 = boatsOf(a)[0];
    a.ridingOn = undefined;
    E.advance(40);
    out.newBoatAfterDismount = boatsOf(a).length === 1 && boatsOf(a)[0] !== b2;
    sit(a);
    // --- second player spectates, then disconnects ---
    IBm.joinIceBoat(b, "spectate");
    out.spectatorMode = mode(b);
    out.spectatorBoats = boatsOf(b).length;
    H.players = H.players.filter((p) => p !== b);
    E.fire("world.afterEvents.playerLeave", { playerId: b.id, playerName: b.name });
    E.advance(25);
    out.spectatorDropped = !IBm.inIceBoat(b.id);
    // --- /spawn ---
    const cmds = await import(url("commands.js"));
    IBm.leaveIceBoat(a, "bye");
    E.advance(25);
    await drain();
    out.modeAfterLeave = mode(a);
    out.boatsAfterLeave = allBoats().length;
    out.lobbyItemsBack = inv(a).length > 0 && !inv(a).some((n) => String(n).includes("Ice Boat"));
    // --- a racer whose mode is changed by something else (admin / death) ---
    IBm.joinIceBoat(a, "race");
    E.advance(10);
    sit(a);
    state.session(a).mode = "lobby"; // e.g. the death handler
    E.advance(4);
    out.boatsAfterExternal = allBoats().length;
    out.recordAfterExternal = IBm.inIceBoat(a.id);
    // --- the mode without a record -> back to the lobby within 1 s ---
    state.session(a).mode = "boat";
    E.advance(25);
    out.orphanModeFixed = mode(a);
    out.profileUnchanged = prof(a) === profBefore;
    void cmds;
  }
}
if (scenario === "iceboat-tracks") {
  // V2.9.1: EASY / MEDIUM / HARD - separate routes, timing, boards; no cross-submission.
  const IBm = await import(url("iceboat.js"));
  const LG = await import(url("iceboatlogic.js"));
  const IC = CONFIG.iceboat;
  const a = join("-1", "Alpha");
  E.advance(40);
  await drain();
  a.ridingOn = undefined;
  const orig = a.getComponent;
  a.getComponent = (c) => (c === "minecraft:riding" || c === "riding" ? (a.ridingOn && a.ridingOn.isValid ? { entityRidingOn: a.ridingOn } : undefined) : orig(c));
  const boatsOf = () => H.entities.filter((e) => e.typeId === "minecraft:boat" && e.hasTag(`tpvp_iceboat_${a.id.replace(/-/g, "m")}`));
  const sit = () => (a.ridingOn = boatsOf()[0]);
  const board = (id) => LG.parseBoard(H.store.get(`${CONFIG.ns}:${LG.trackDef(id).boardKey}`));
  const driveTrack = (id, laps, centreOf = id) => {
    const segs = LG.segments(LG.trackDef(id).points);
    const c = LG.trackCenter(centreOf, IC.center);
    for (let lap = 0; lap < laps; lap++)
      for (const sg of segs)
        for (let t = 0; t < sg.len; t += 3) {
          a.location = { x: c.x + sg.a.x + sg.d.x * t, y: c.y, z: c.z + sg.a.z + sg.d.z * t };
          E.advance(2);
        }
    const sg0 = segs[0];
    for (let t = 0; t <= sg0.len / 2 + 4; t += 3) {
      a.location = { x: c.x + sg0.a.x + sg0.d.x * t, y: c.y, z: c.z + sg0.a.z + sg0.d.z * t };
      E.advance(2);
    }
  };
  out.ready = LG.TRACK_IDS.map((id) => IBm.iceTrackReady(id));
  out.oldRecordKept = board("medium")["-9"]?.run === 2400;
  // EASY
  out.joinedEasy = IBm.joinIceBoat(a, "race", "easy");
  E.advance(10);
  sit();
  const ec = LG.trackCenter("easy", IC.center);
  out.onEasyIsland = Math.abs(a.location.z - ec.z) < 120;
  driveTrack("easy", LG.lapsOf("easy", IC.laps));
  out.easyRun = board("easy")[a.id]?.run ?? null;
  out.easyExpected = Math.round((LG.lapLength(LG.trackDef("easy").points) * LG.lapsOf("easy", IC.laps)) / 1.5);
  out.mediumAfterEasy = board("medium")[a.id]?.run ?? null;
  out.hardAfterEasy = board("hard")[a.id]?.run ?? null;
  // cross-submission: an EASY racer driving the MEDIUM route (on the medium island) is pulled back, never timed
  const runsEasy = board("easy")[a.id]?.runs ?? 0;
  driveTrack("medium", 1, "medium");
  out.crossRunsEasy = (board("easy")[a.id]?.runs ?? 0) - runsEasy;
  out.crossMedium = board("medium")[a.id]?.run ?? null;
  out.pulledBack = a.msgs.some((m) => m.includes("Off the track"));
  // HARD via the in-race switch (internal: the menu calls it)
  IBm.leaveIceBoat(a);
  E.advance(25);
  await drain();
  out.joinedHard = IBm.joinIceBoat(a, "race", "hard");
  E.advance(10);
  sit();
  driveTrack("hard", LG.lapsOf("hard", IC.laps));
  out.hardRun = board("hard")[a.id]?.run ?? null;
  out.hardExpected = Math.round((LG.lapLength(LG.trackDef("hard").points) * LG.lapsOf("hard", IC.laps)) / 1.5);
  out.easyRunAfterHard = board("easy")[a.id]?.run ?? null;
  // MEDIUM (the original route): its own board, old record untouched
  IBm.leaveIceBoat(a);
  E.advance(25);
  await drain();
  IBm.joinIceBoat(a, "race", "medium");
  E.advance(10);
  sit();
  driveTrack("medium", IC.laps);
  out.mediumRun = board("medium")[a.id]?.run ?? null;
  out.oldRecordStill = board("medium")["-9"]?.run === 2400;
  out.holo = IBm.iceHoloText("iceboat");
  IBm.leaveIceBoat(a);
  E.advance(25);
  out.boatsLeft = H.entities.filter((e) => e.typeId === "minecraft:boat").length;
}
const errors = H.log.filter((l) => /^\[(timer-error|event-error)\]/.test(l));
out.errors = errors.length;
out.firstError = errors[0]?.slice(0, 500);
process.stdout.write(JSON.stringify(out) + "\n");
