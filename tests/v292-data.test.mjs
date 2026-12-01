// =============================================================================
//  V2.9.2 save-data verification. The 15 lifecycle scenarios of the show
//  checklist + the V2.9.2 fixes (Ice Boat best times, DEV/BUILD roles, build
//  zones, OG NETHERITE totals, admin log, server settings, profile read retry).
//  Each session test runs the COMPLETE add-on (main.js + everything it imports)
//  in tests/harness against a world file that persists between processes
//  (one process = one game session). Worlds saved by the real V2.8.0 / V2.9.0
//  / V2.9.1 releases are in tests/fixtures (tools/make-persistence-fixtures.mjs).
//  SIMULATION ONLY - this is not a Minecraft Education save test.
// =============================================================================
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const SCRIPTS = process.env.TPVP_SCRIPTS ?? path.join(root, "packs/TierPVP_BP/scripts"); // TPVP_SCRIPTS: run against an older build
const SESSION = path.join(root, "tests/harness/session.mjs");
const FIX = (tag) => path.join(root, `tests/fixtures/world-${tag}.json`);
const HOST = ["-4294967295", "HostStudent"];
const GUEST = ["-8589934591", "GuestStudent"];
const OFFLINE = ["-12884901887", "OfflineStudent"];
const ADMIN = ["-777", "MADHUP"];
const P = (id) => `tpvp:p:${id}`;
const T = (id) => `tpvp:t:${id}`;
const START = 750;

function tmpWorld(from = undefined, content = undefined) {
  const dir = mkdtempSync(path.join(tmpdir(), "tpvp-v292-"));
  const f = path.join(dir, "world.json");
  if (from) copyFileSync(from, f);
  else writeFileSync(f, JSON.stringify(content ?? {}));
  return f;
}
const readWorld = (f) => JSON.parse(readFileSync(f, "utf8"));
const prof = (w, id) => JSON.parse(w[P(id)]);
const profileKeys = (w) => Object.keys(w).filter((k) => k.startsWith("tpvp:p:")).sort();

function play(f, steps, extra = {}) {
  const scen = path.join(path.dirname(f), `scenario-${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(scen, JSON.stringify({ steps, ...extra }));
  const r = spawnSync(process.execPath, [SESSION, SCRIPTS, scen], { env: { ...process.env, TPVP_WORLD: f }, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout.trim().split("\n").pop());
  const crashes = out.log.filter((l) => /^\[(timer|event)-error\]|^\[call-error\]/.test(l));
  assert.deepEqual(crashes, [], "add-on code threw during the session");
  return out;
}
const joinPlayLeave = (...players) => [{ tick: 30 }, ...players.map((p) => ({ join: p })), { tick: 400 }, ...players.map((p) => ({ leave: p[0] })), { tick: 5 }];
const kill = (w, l, mode = "ffa") => ({ call: { module: "ranking.js", fn: "recordResult", args: [{ winnerId: w[0], winnerName: w[1], loserId: l[0], loserName: l[1], mode, kitId: "sword" }] } });
const callLog = (out, fn) => out.log.filter((l) => l.startsWith(`[call] ${fn} ->`)).map((l) => JSON.parse(l.slice(`[call] ${fn} -> `.length)));

/** Every stored value in `before` is still there (numbers may only grow when `grow`). */
function lost(before, after, at = "", grow = false) {
  const out = [];
  if (Array.isArray(before)) {
    if (!Array.isArray(after)) return [`${at}: was a list, now ${JSON.stringify(after)}`];
    const have = new Set(after.map((x) => JSON.stringify(x)));
    for (const x of before) if (!have.has(JSON.stringify(x))) out.push(`${at}: lost element ${JSON.stringify(x)}`);
    return out;
  }
  if (before && typeof before === "object") {
    if (!after || typeof after !== "object") return [`${at}: was an object, now ${JSON.stringify(after)}`];
    for (const k of Object.keys(before)) out.push(...lost(before[k], after[k], at ? `${at}.${k}` : k, grow));
    return out;
  }
  if (at === "dataVersion" || (grow && typeof before === "number" && !/(^|\.)elo$|\.e$/.test(at))) return typeof after === "number" && after >= before ? [] : [`${at}: lowered ${before} -> ${after}`];
  return Object.is(before, after) ? [] : [`${at}: ${JSON.stringify(before)} -> ${JSON.stringify(after)}`];
}
const SIDE_KEYS = ["tpvp:iceboatpb", "tpvp:iceboatpb_easy", "tpvp:iceboatpb_hard", "tpvp:roles"];

// ---------------------------------------------------------------------------
//  Scenarios 1-6: new player, progress, leave, rejoin, restart
// ---------------------------------------------------------------------------
test("S1-S6: a NEW player gets a profile, earns Elo + kills, leaves, rejoins, survives a world restart", () => {
  const f = tmpWorld(FIX("v2.9.1"));
  const NEW = ["-1001", "NewStudent"];
  const before = readWorld(f);
  // Session 1: join (S1), earn Elo + kills from real kill handling (S2), leave (S3), rejoin same session (S4).
  play(f, [{ tick: 30 }, { join: NEW }, { join: HOST }, { tick: 60 }, ...[GUEST, OFFLINE, GUEST, OFFLINE, GUEST, OFFLINE, GUEST, OFFLINE, GUEST, OFFLINE, GUEST].map((v) => kill(NEW, v)), kill(HOST, NEW), { tick: 20 }, { leave: NEW[0] }, { tick: 40 }, { join: NEW }, { tick: 60 }, { leave: NEW[0] }, { leave: HOST[0] }, { tick: 5 }]);
  const s1 = readWorld(f);
  const n1 = prof(s1, NEW[0]);
  assert.equal(n1.name, "NewStudent");
  assert.equal(n1.kills, 11);
  assert.equal(n1.deaths, 1);
  assert.notEqual(n1.elo, START, `Elo moves after the 10 placement kills (${n1.elo})`);
  assert.equal(n1.kits.sword.k, 11, "per-kit stats");
  assert.equal(profileKeys(s1).length, profileKeys(before).length + 1, "exactly one profile created");
  // S5 + S6: the world closes and reopens; the player rejoins after the restart.
  play(f, [{ tick: 30 }, { join: NEW }, { tick: 400 }, { leave: NEW[0] }, { tick: 5 }]);
  play(f, joinPlayLeave(NEW));
  const s3 = readWorld(f);
  assert.deepEqual(lost(n1, prof(s3, NEW[0]), "", true), [], "everything came back after the restarts");
  assert.equal(prof(s3, NEW[0]).elo, n1.elo);
  // The host's loss is also kept (the other side of the same kills).
  assert.deepEqual([prof(s3, HOST[0]).kills, prof(s3, HOST[0]).deaths], [prof(before, HOST[0]).kills + 1, prof(before, HOST[0]).deaths]);
  assert.equal(prof(s3, GUEST[0]).deaths, prof(before, GUEST[0]).deaths + 6, "offline victims saved too");
  assert.equal(prof(s3, OFFLINE[0]).deaths, prof(before, OFFLINE[0]).deaths + 5);
});

test("S7: several NEW players join in one session -> one profile each, all reload", () => {
  const f = tmpWorld();
  const kids = Array.from({ length: 6 }, (_, i) => [`-${2000 + i}`, `Kid${i}`]);
  play(f, [{ tick: 30 }, ...kids.map((k) => ({ join: k })), { tick: 5 }, ...kids.slice(1).map((k) => kill(kids[0], k)), { tick: 200 }, ...kids.map((k) => ({ leave: k[0] })), { tick: 5 }]);
  play(f, joinPlayLeave(...kids));
  const w = readWorld(f);
  assert.equal(profileKeys(w).length, 6);
  for (const [id, name] of kids) assert.equal(prof(w, id).name, name);
  assert.equal(prof(w, kids[0][0]).kills, 5);
  for (const k of kids.slice(1)) assert.equal(prof(w, k[0]).deaths, 1);
});

test("S8: several players earn progress in the same tick -> no cross-player overwrite, no double count", () => {
  const f = tmpWorld(FIX("v2.9.1"));
  const before = readWorld(f);
  const A = ["-3001", "Ana"], B = ["-3002", "Ben"], C = ["-3003", "Cai"];
  play(f, [{ tick: 30 }, { join: HOST }, { join: GUEST }, { join: A }, { join: B }, { join: C }, { tick: 40 },
    // all in one tick (no tick step between them)
    kill(HOST, A), kill(GUEST, B), kill(C, HOST), kill(A, GUEST), kill(B, C), kill(HOST, B),
    { mutate: { id: GUEST[0], set: { "quests.prog.kills": 7 } } },
    { tick: 30 }, { leave: A[0] }, { leave: B[0] }, { leave: C[0] }, { leave: GUEST[0] }, { leave: HOST[0] }, { tick: 5 }]);
  const w = readWorld(f);
  const h0 = prof(before, HOST[0]), g0 = prof(before, GUEST[0]);
  const h = prof(w, HOST[0]), g = prof(w, GUEST[0]);
  assert.deepEqual([h.kills - h0.kills, h.deaths - h0.deaths], [2, 1]);
  assert.deepEqual([g.kills - g0.kills, g.deaths - g0.deaths], [1, 1]);
  assert.deepEqual([prof(w, A[0]).kills, prof(w, A[0]).deaths], [1, 1]);
  assert.deepEqual([prof(w, B[0]).kills, prof(w, B[0]).deaths], [1, 2]);
  assert.deepEqual([prof(w, C[0]).kills, prof(w, C[0]).deaths], [1, 1]);
  assert.equal(g.quests.prog.kills, 7);
  assert.equal(h.name, "HostStudent");
  assert.equal(g.name, "GuestStudent");
  // Offline player never touched.
  assert.equal(w[P(OFFLINE[0])], before[P(OFFLINE[0])]);
  // Elo is zero-sum-ish per kill: everyone moved, nobody reset to the start value.
  for (const id of [HOST[0], GUEST[0]]) assert.notEqual(prof(w, id).elo, START);
});

// ---------------------------------------------------------------------------
//  Scenarios 9-12: events, saves that fail, retries
// ---------------------------------------------------------------------------
test("S9: a player disconnects during an event -> event finishes, both profiles intact, rejoin clean", () => {
  const f = tmpWorld(FIX("v2.9.1"));
  const before = readWorld(f);
  const out = play(f, [
    { tick: 30 },
    { join: HOST },
    { join: GUEST },
    { tick: 40 },
    { arenasReady: 1 },
    { call: { module: "ffa.js", fn: "joinFfa", args: ["@player:" + HOST[0], "colosseum", "sword"] } },
    { call: { module: "ffa.js", fn: "joinFfa", args: ["@player:" + GUEST[0], "colosseum", "sword"] } },
    { tick: 20 },
    { call: { module: "events.js", fn: "forceEvent", args: ["og_netherite"] } },
    { tick: 400 },
    { call: { module: "events.js", fn: "eventStatus", args: [] } },
    { leave: GUEST[0] },
    { tick: 2000 },
    { call: { module: "events.js", fn: "eventStatus", args: [] } },
    { join: GUEST },
    { tick: 100 },
    { leave: GUEST[0] },
    { leave: HOST[0] },
    { tick: 5 },
  ]);
  const st = callLog(out, "eventStatus");
  assert.equal(st[0].state, "running", JSON.stringify(st[0]));
  assert.equal(st[0].kind, "og_netherite");
  assert.notEqual(st[1].state, "running", "the event ended");
  const w = readWorld(f);
  for (const id of [HOST[0], GUEST[0]]) assert.deepEqual(lost(prof(before, id), prof(w, id), "", true), [], id);
  assert.equal(w[P(OFFLINE[0])], before[P(OFFLINE[0])]);
});

test("S10: disconnect while saves are failing -> the leave flush fails, the retry writes it after the player left", () => {
  const f = tmpWorld(FIX("v2.9.1"));
  const out = play(f, [{ tick: 30 }, { join: HOST }, { tick: 40 }, { failWrites: true }, kill(HOST, OFFLINE), { mutate: { id: HOST[0], set: { "cos.title": "rookie" } } }, { leave: HOST[0] }, { tick: 20 }, { failWrites: false }, { tick: 150 }]);
  const w = readWorld(f);
  const h = prof(w, HOST[0]);
  assert.equal(h.cos.title, "rookie");
  assert.equal(h.kills, prof(readWorld(FIX("v2.9.1")), HOST[0]).kills + 1);
  assert.ok(out.log.some((l) => /saving HostStudent's profile failed/.test(l)), "admin was told");
});

test("S11: a save keeps failing until the world closes -> the last good save stays, never a blank or a partial", () => {
  const f = tmpWorld(FIX("v2.9.1"));
  const before = readWorld(f);
  play(f, [{ tick: 30 }, { join: HOST }, { tick: 40 }, { failWrites: true }, kill(HOST, GUEST), { mutate: { id: HOST[0], set: { elo: 1999 } } }, { tick: 300 }, { leave: HOST[0] }, { tick: 5 }]);
  const w = readWorld(f);
  const h = prof(w, HOST[0]);
  assert.deepEqual([h.elo, h.kills], [prof(before, HOST[0]).elo, prof(before, HOST[0]).kills], "the last good save stays (the failed changes were never half-written)");
  assert.deepEqual(lost(prof(before, HOST[0]), h), [], "nothing lost");
  for (const id of [GUEST[0], OFFLINE[0]]) assert.equal(w[P(id)], before[P(id)]);
  // Next session works normally.
  play(f, [{ tick: 30 }, { join: HOST }, { tick: 40 }, { mutate: { id: HOST[0], set: { elo: 1500 } } }, { leave: HOST[0] }, { tick: 5 }]);
  assert.equal(prof(readWorld(f), HOST[0]).elo, 1500);
});

test("S12: a failed save is retried; duplicate / overlapping saves never double count or write an old copy", () => {
  const f = tmpWorld(FIX("v2.9.1"));
  const before = readWorld(f);
  const out = play(f, [
    { tick: 30 }, { join: HOST }, { join: GUEST }, { tick: 40 },
    { failWrites: true }, kill(HOST, GUEST), { tick: 10 }, kill(HOST, GUEST), { failWrites: false },
    // the same profile saved repeatedly in one tick + the autosave + the pending retry
    { call: { module: "data.js", fn: "flushProfiles", args: [[HOST[0], GUEST[0], HOST[0]]] } },
    { call: { module: "data.js", fn: "flushProfiles", args: [] } },
    { tick: 1300 }, // autosave (60 s) + retries
    { leave: GUEST[0] }, { leave: HOST[0] }, { tick: 5 },
  ]);
  const w = readWorld(f);
  assert.equal(prof(w, HOST[0]).kills, prof(before, HOST[0]).kills + 2);
  assert.equal(prof(w, GUEST[0]).deaths, prof(before, GUEST[0]).deaths + 2);
  assert.ok(!out.log.some((l) => /outdated copy/.test(l)));
});

// ---------------------------------------------------------------------------
//  Scenarios 13-14: unreadable / corrupted profiles
// ---------------------------------------------------------------------------
test("S13 (V2.9.2 fix): one profile unreadable for a moment -> stand-in, never saved, and READ AGAIN later in the same session", () => {
  const f = tmpWorld(FIX("v2.9.1"));
  const before = readWorld(f);
  const out = play(
    f,
    [
      { tick: 30 },
      { join: HOST },
      { join: GUEST },
      { tick: 20 },
      { mutate: { id: HOST[0], set: { kills: 999, elo: 750 } } }, // a stand-in -> must never be written
      kill(GUEST, OFFLINE),
      { failKeys: [] }, // storage readable again
      { tick: 60 }, // past the retry delay
      { mutate: { id: HOST[0], set: { "cos.title": "rookie" } } }, // the REAL profile now
      { tick: 20 },
      { leave: HOST[0] },
      { leave: GUEST[0] },
      { tick: 5 },
    ],
    { failKeysAtStart: [P(HOST[0])] }
  );
  const w = readWorld(f);
  const h = prof(w, HOST[0]);
  const h0 = prof(before, HOST[0]);
  assert.notEqual(h.kills, 999, "stand-in written");
  assert.equal(h.elo, h0.elo, "Elo kept");
  assert.equal(h.kills, h0.kills);
  assert.equal(h.cos.title, "rookie", "progress after the retry is saved (V2.9.2)");
  assert.deepEqual(lost({ ...h0, cos: { ...h0.cos, title: "rookie" } }, h), []);
  assert.equal(prof(w, GUEST[0]).kills, prof(before, GUEST[0]).kills + 1, "neighbours unaffected");
  assert.ok(out.log.some((l) => /HostStudent's saved profile could not be read|saved profile -4294967295 could not be read/.test(l)), "admin was told");
  assert.equal(profileKeys(w).length, profileKeys(before).length, "not treated as a new player");
});

test("S14: corrupted and partially missing profiles -> raw copy kept, missing parts filled, stored values + unknown fields kept", () => {
  const base = readWorld(FIX("v2.9.1"));
  const w0 = { ...base };
  const h0 = prof(base, HOST[0]);
  const partial = { ...h0, unknownFutureField: { keep: 1 } };
  for (const k of ["kits", "cos", "quests", "layouts", "settings", "vows"]) delete partial[k];
  w0[P(HOST[0])] = JSON.stringify(partial);
  w0[P(GUEST[0])] = base[P(GUEST[0])].slice(0, 60); // truncated
  const f = tmpWorld(undefined, w0);
  play(f, joinPlayLeave(HOST, GUEST));
  const w = readWorld(f);
  const h = prof(w, HOST[0]);
  assert.deepEqual([h.elo, h.kills, h.deaths, h.peak], [h0.elo, h0.kills, h0.deaths, h0.peak]);
  assert.deepEqual(h.unknownFutureField, { keep: 1 });
  for (const k of ["kits", "cos", "quests", "layouts", "settings"]) assert.equal(typeof h[k], "object", `${k} filled`);
  assert.equal(w[`tpvp:bak:unreadable:${GUEST[0]}`], w0[P(GUEST[0])], "truncated raw text kept as backup");
  assert.equal(w[P(OFFLINE[0])], base[P(OFFLINE[0])]);
});

// ---------------------------------------------------------------------------
//  Scenario 15: V2.8.0 / V2.9.0 / V2.9.1 worlds
// ---------------------------------------------------------------------------
for (const tag of ["v2.8.0", "v2.9.0", "v2.9.1"]) {
  test(`S15: ${tag} world -> V2.9.2: every profile, playtime, Ice Boat time, role and backup kept`, () => {
    const before = readWorld(FIX(tag));
    const f = tmpWorld(FIX(tag));
    const out = play(f, joinPlayLeave(HOST, GUEST));
    play(f, joinPlayLeave(GUEST)); // and once more (idempotent)
    const after = readWorld(f);
    for (const id of [HOST[0], GUEST[0], OFFLINE[0]]) assert.deepEqual(lost(prof(before, id), prof(after, id), "", true), [], `${tag} ${id}`);
    assert.equal(after[P(OFFLINE[0])], before[P(OFFLINE[0])], "offline profile byte-identical");
    assert.equal(after[T(OFFLINE[0])], before[T(OFFLINE[0])]);
    for (const id of [HOST[0], GUEST[0]]) assert.ok(after[T(id)] >= before[T(id)], "playtime kept");
    assert.deepEqual(profileKeys(after), profileKeys(before));
    for (const k of SIDE_KEYS) assert.equal(after[k], before[k], `${k} unchanged`);
    for (const k of Object.keys(before)) if (k.startsWith("tpvp:bak:")) assert.equal(after[k], before[k], `${k} changed`);
    // the vows / offhand slot / pets written by V2.8 survive
    const h = prof(after, HOST[0]);
    assert.equal(h.vows.active, "glass_cannon");
    assert.equal(h.layouts.sword[36], 8);
    assert.deepEqual(h.cos.companions, ["cleaver", "toji_worm"]);
    assert.ok(!out.log.some((l) => /DATA:/.test(l)), out.log.filter((l) => /DATA:/.test(l)).join("\n"));
  });
}

// ---------------------------------------------------------------------------
//  V2.9.2 fixes: stores next to the profiles
// ---------------------------------------------------------------------------
test("V2.9.2: player id changed -> Ice Boat best times (all 3 tracks) and OG NETHERITE totals follow the profile", () => {
  const base = readWorld(FIX("v2.9.1"));
  const w0 = { ...base, "tpvp:evstats": JSON.stringify({ og_netherite: { [HOST[0]]: { name: "HostStudent", k: 9, d: 2, n: 3, best: 5 } } }) };
  const f = tmpWorld(undefined, w0);
  const NEW = "-99999";
  play(f, joinPlayLeave([NEW, "HostStudent"]));
  const w = readWorld(f);
  assert.equal(w[P(HOST[0])], undefined);
  assert.equal(prof(w, NEW).elo, prof(base, HOST[0]).elo);
  const med = JSON.parse(w["tpvp:iceboatpb"]);
  assert.equal(med[HOST[0]], undefined, "no stranded entry");
  assert.deepEqual(med[NEW], JSON.parse(base["tpvp:iceboatpb"])[HOST[0]]);
  assert.deepEqual(med[GUEST[0]], JSON.parse(base["tpvp:iceboatpb"])[GUEST[0]], "other racers untouched");
  assert.deepEqual(JSON.parse(w["tpvp:iceboatpb_easy"])[NEW], JSON.parse(base["tpvp:iceboatpb_easy"])[HOST[0]]);
  assert.equal(w["tpvp:iceboatpb_hard"], base["tpvp:iceboatpb_hard"], "a board without that player is not rewritten");
  assert.deepEqual(JSON.parse(w["tpvp:evstats"]).og_netherite[NEW], { name: "HostStudent", k: 9, d: 2, n: 3, best: 5 });
});

test("V2.9.2: Ice Boat board / OG totals unreadable during an id change -> left untouched (nothing written over them)", () => {
  const base = readWorld(FIX("v2.9.1"));
  const w0 = { ...base, "tpvp:evstats": JSON.stringify({ og_netherite: { [HOST[0]]: { name: "HostStudent", k: 9, d: 2, n: 3, best: 5 } } }) };
  const f = tmpWorld(undefined, w0);
  const out = play(f, [{ tick: 30 }, { join: ["-99999", "HostStudent"] }, { tick: 200 }, { failKeys: [] }, { tick: 50 }, { leave: "-99999" }, { tick: 5 }], { failKeysAtStart: ["tpvp:iceboatpb", "tpvp:evstats"] });
  const w = readWorld(f);
  for (const k of ["tpvp:iceboatpb", "tpvp:iceboatpb_easy", "tpvp:iceboatpb_hard", "tpvp:evstats"]) assert.equal(w[k], w0[k], `${k} untouched`);
  assert.ok(out.log.some((l) => /Ice Boat best times \(\w+\) could not be read/.test(l)));
});

test("V2.9.2: a partly damaged Ice Boat board is backed up before the first rewrite", () => {
  const base = readWorld(FIX("v2.9.1"));
  const board = { ...JSON.parse(base["tpvp:iceboatpb"]), junk: 5, "-5": { runs: 2 } };
  const w0 = { ...base, "tpvp:iceboatpb": JSON.stringify(board) };
  const f = tmpWorld(undefined, w0);
  play(f, joinPlayLeave(["-99999", "HostStudent"]));
  const w = readWorld(f);
  assert.equal(w["tpvp:bak:damaged:tpvp:iceboatpb"], w0["tpvp:iceboatpb"], "original text kept");
  const med = JSON.parse(w["tpvp:iceboatpb"]);
  assert.equal(med["-99999"].run, 2400);
  assert.equal(med[GUEST[0]].run, 3100);
});

test("V2.9.2 REPRODUCTION: roles unreadable -> granting a role does NOT erase the stored DEV / BUILD list", () => {
  const base = readWorld(FIX("v2.9.1"));
  const f = tmpWorld(FIX("v2.9.1"));
  const grant = (name) => ({ call: { module: "roles.js", fn: "changeRole", args: ["@player:" + ADMIN[0], "add", "build", name] } });
  const out = play(f, [{ tick: 30 }, { join: ADMIN }, { tick: 20 }, grant("NewBuilder"), { failKeys: [] }, grant("NewBuilder"), { tick: 5 }, { leave: ADMIN[0] }, { tick: 5 }], { failKeysAtStart: ["tpvp:roles"] });
  const [first, second] = callLog(out, "changeRole");
  assert.equal(first.ok, false);
  assert.match(first.text, /nothing changed/);
  assert.equal(second.ok, true, JSON.stringify(second));
  const roles = JSON.parse(readWorld(f)["tpvp:roles"]);
  const old = JSON.parse(base["tpvp:roles"]);
  assert.deepEqual(roles.dev, old.dev, "DEV list kept");
  assert.deepEqual(roles.build.map((e) => e.n), [...old.build.map((e) => e.n), "NewBuilder"]);
});

test("V2.9.2: damaged roles value is backed up before it is replaced; zones are never written over a failed read", () => {
  const base = readWorld(FIX("v2.9.1"));
  const f = tmpWorld(undefined, { ...base, "tpvp:roles": "[not json" });
  const out = play(f, [
    { tick: 30 }, { join: ADMIN }, { tick: 20 },
    { call: { module: "roles.js", fn: "changeRole", args: ["@player:" + ADMIN[0], "add", "dev", "Helper"] } },
    { failKeys: ["tpvp:buildzones"] },
    { call: { module: "roles.js", fn: "addZone", args: ["@player:" + ADMIN[0], "Z", { x: 5000, y: 64, z: 5000 }, 5] } },
    { failKeys: [] },
    { leave: ADMIN[0] }, { tick: 5 },
  ]);
  const w = readWorld(f);
  assert.equal(w["tpvp:bak:damaged:tpvp:roles"], "[not json");
  assert.deepEqual(JSON.parse(w["tpvp:roles"]).dev.map((e) => e.n), ["Helper"]);
  assert.match(callLog(out, "addZone")[0], /could not read the saved zones/i);
  assert.equal(w["tpvp:buildzones"], undefined, "nothing written");
});

// ---------------------------------------------------------------------------
//  Backups + recovery
// ---------------------------------------------------------------------------
test("backups: located, hold the right data, and recovery never overwrites newer valid data", () => {
  const base = readWorld(FIX("v2.7.0")); // its pre_v2_8 safety copy is written by the current code
  const w0 = { ...base };
  const good = prof(base, HOST[0]);
  // An OLD backup with LOWER stats than the live profile: must not be applied.
  w0["tpvp:bak:pre_v2_9_test:0"] = JSON.stringify([{ ...good, elo: 900, kills: 1 }]);
  w0["tpvp:bak:pre_v2_9_test:meta"] = JSON.stringify({ label: "pre_v2_9_test", count: 1, chunks: 1, time: Date.now() });
  const f = tmpWorld(undefined, w0);
  const out = play(f, [...joinPlayLeave(HOST), { call: { module: "data.js", fn: "backupInfo", args: ["pre_v2_8"] } }]);
  const w = readWorld(f);
  assert.equal(prof(w, HOST[0]).elo, good.elo, "newer valid data kept");
  assert.equal(prof(w, HOST[0]).kills, good.kills);
  // The V2.8 safety copy written by the real old release holds every profile exactly.
  const bak = JSON.parse(w["tpvp:bak:pre_v2_8:0"]).map((x) => (typeof x === "string" ? JSON.parse(x) : x));
  for (const id of [HOST[0], GUEST[0], OFFLINE[0]]) assert.deepEqual(bak.find((p) => p.id === id), prof(base, id), `pre_v2_8 holds ${id} exactly`);
  assert.equal(JSON.parse(w["tpvp:bak:pre_v2_8:meta"]).count, 3);
  assert.ok(out.log.some((l) => l.startsWith("[call] backupInfo -> {")), "backups can be listed");
});

test("admin log unreadable -> backup recovery is postponed (an admin reset can never be undone by it)", () => {
  const base = readWorld(FIX("v2.9.1"));
  const w0 = { ...base, "tpvp:adminlog": JSON.stringify([{ id: HOST[0], op: "reset", t: 1 }]) };
  const good = prof(base, HOST[0]);
  w0["tpvp:bak:pre_v2_9_test:0"] = JSON.stringify([good]);
  w0["tpvp:bak:pre_v2_9_test:meta"] = JSON.stringify({ label: "pre_v2_9_test", count: 1, chunks: 1, time: Date.now() });
  const blankP = { ...good, elo: START, peak: START, kills: 0, deaths: 0, wins: 0, losses: 0, games: 0, streak: 0, bestStreak: 0, kits: {}, cos: { title: "", flash: "", titles: [], flashes: [], companion: "", companions: [] }, quests: { active: "", prog: {}, done: [], claimed: [], started: {} }, feats: undefined, mace: undefined, spear: undefined, vows: undefined, clutch: undefined };
  delete blankP.resetAt;
  w0[P(HOST[0])] = JSON.stringify(blankP);
  const f = tmpWorld(undefined, w0);
  play(f, joinPlayLeave(GUEST), { failKeysAtStart: ["tpvp:adminlog"] });
  assert.equal(prof(readWorld(f), HOST[0]).elo, START, "not restored while the admin log is unknown");
});

// ---------------------------------------------------------------------------
//  Unit tests (pure helpers)
// ---------------------------------------------------------------------------
test("moveBoardEntry merges best times, sums runs, keeps the newest time stamp", async () => {
  const L = await import("../packs/TierPVP_BP/scripts/iceboatlogic.js");
  const b = { a: { n: "X", runs: 2, run: 500, lap: 200, at: 5 }, c: { n: "Y", runs: 1, run: 600, lap: 150, at: 9 } };
  assert.equal(L.moveBoardEntry(b, "a", "c"), true);
  assert.deepEqual(b, { c: { n: "Y", runs: 3, run: 500, lap: 150, at: 9 } });
  assert.equal(L.moveBoardEntry(b, "zz", "c"), false);
  assert.equal(L.moveBoardEntry(b, "c", "c"), false);
  assert.equal(L.moveBoardEntry(b, "c", "d"), true);
  assert.deepEqual(Object.keys(b), ["d"]);
});

test("safestore: unreadable -> not ok; damaged -> backed up once (older copy never overwritten); good -> parsed", async () => {
  const { world } = await import("@minecraft/server");
  const store = new Map();
  let fail = false;
  const w = /** @type {any} */ (world);
  const saved = [w.getDynamicProperty, w.setDynamicProperty];
  w.getDynamicProperty = (k) => {
    if (fail) throw new Error("x");
    return store.get(k);
  };
  w.setDynamicProperty = (k, v) => (v === undefined ? store.delete(k) : store.set(k, v));
  try {
    const S = await import("../packs/TierPVP_BP/scripts/safestore.js");
    fail = true;
    assert.equal(S.readJsonProp("k").ok, false);
    fail = false;
    assert.deepEqual(S.readJsonProp("k"), { ok: true, raw: undefined });
    store.set("k", '{"a":1}');
    assert.deepEqual(S.readJsonProp("k").obj, { a: 1 });
    store.set("k", "[1]");
    const r = S.readJsonProp("k");
    assert.deepEqual([r.ok, r.damaged, r.obj], [true, true, undefined]);
    assert.equal(store.get("tpvp:bak:damaged:k"), "[1]");
    assert.equal(S.readJsonProp("k", Array.isArray).obj[0], 1, "custom shape");
    store.set("k", "{bad");
    S.readJsonProp("k");
    assert.equal(store.get("tpvp:bak:damaged:k"), "[1]", "older copy kept");
    assert.ok([...store.entries()].some(([key, v]) => key.startsWith("tpvp:bak:damaged:k:") && v === "{bad"));
    // backup impossible -> not ok (caller must not write)
    w.setDynamicProperty = () => {
      throw new Error("full");
    };
    store.set("j", "{bad");
    assert.equal(S.readJsonProp("j").ok, false);
  } finally {
    [w.getDynamicProperty, w.setDynamicProperty] = saved;
  }
});

test("server settings: an unreadable value is never cached or saved over", async () => {
  const src = readFileSync(path.join(SCRIPTS, "settings.js"), "utf8");
  assert.match(src, /not cached, read again, never saved over/);
  assert.match(src, /if \(s !== cache\)/);
});

test("V2.9.2: the world closes while players are still in it (no leave event) -> their last progress is written", () => {
  const f = tmpWorld(FIX("v2.9.1"));
  const before = readWorld(f);
  // joined, played < 60 s (no autosave yet), world closed without leave events
  play(f, [{ tick: 30 }, { join: HOST }, { join: GUEST }, { tick: 100 }, kill(HOST, GUEST), kill(HOST, GUEST), { mutate: { id: HOST[0], set: { "cos.title": "rookie" }, nosave: true } }, { tick: 100 }, { shutdown: 1 }]);
  const w = readWorld(f);
  assert.equal(prof(w, HOST[0]).kills, prof(before, HOST[0]).kills + 2);
  assert.equal(prof(w, GUEST[0]).deaths, prof(before, GUEST[0]).deaths + 2);
  assert.equal(prof(w, HOST[0]).cos.title, "rookie", "a change still waiting for the autosave is written at shutdown");
  play(f, joinPlayLeave(HOST));
  assert.equal(prof(readWorld(f), HOST[0]).kills, prof(before, HOST[0]).kills + 2);
});
