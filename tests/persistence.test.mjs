// =============================================================================
//  V2.7.1 persistence tests. The COMPLETE add-on (main.js and everything it
//  imports) runs in tests/harness against a world whose dynamic properties
//  persist between processes: one process = one game session, so "leave,
//  close the world, open it again" is real module reloading. Worlds saved by
//  the real V2.3.0 / V2.6.0 / V2.7.0 code are in tests/fixtures (made by
//  tools/make-persistence-fixtures.mjs). Every test compares actual stored
//  values before and after and fails if anything is lost or lowered.
//  (Simulation only: the engine itself is not part of these tests.)
// =============================================================================
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const SCRIPTS = path.join(root, "packs/TierPVP_BP/scripts");
const SESSION = path.join(root, "tests/harness/session.mjs");
const FIX = (tag) => path.join(root, `tests/fixtures/world-${tag}.json`);
const HOST = ["-4294967295", "HostStudent"];
const GUEST = ["-8589934591", "GuestStudent"];
const OFFLINE = ["-12884901887", "OfflineStudent"];
const P = (id) => `tpvp:p:${id}`;
const T = (id) => `tpvp:t:${id}`;

function tmpWorld(from = undefined, content = undefined) {
  const dir = mkdtempSync(path.join(tmpdir(), "tpvp-test-"));
  const f = path.join(dir, "world.json");
  if (from) copyFileSync(from, f);
  else writeFileSync(f, JSON.stringify(content ?? {}));
  return f;
}
const readWorld = (f) => JSON.parse(readFileSync(f, "utf8"));
const prof = (w, id) => JSON.parse(w[P(id)]);

/** One game session of the CURRENT add-on on world file `f`. */
function play(f, steps, extra = {}) {
  const scen = path.join(path.dirname(f), `scenario-${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(scen, JSON.stringify({ steps, ...extra }));
  const r = spawnSync(process.execPath, [SESSION, SCRIPTS, scen], { env: { ...process.env, TPVP_WORLD: f }, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout.trim().split("\n").pop());
  const crashes = out.log.filter((l) => /^\[(timer|event)-error\].*(data\.js|playtime\.js|datadiag\.js)/.test(l));
  assert.deepEqual(crashes, [], "data code threw during the session");
  return out;
}
const joinPlayLeave = (...players) => [
  { tick: 30 },
  ...players.map((p) => ({ join: p })),
  { tick: 400 },
  ...players.map((p) => ({ leave: p[0] })),
  { tick: 5 },
];

/**
 * Every value in `before` must still be in `after`: numbers / strings /
 * booleans equal, arrays keep every element, objects recursively. Only the
 * data version may go up. Returns the list of problems.
 */
function lost(before, after, at = "") {
  const out = [];
  if (Array.isArray(before)) {
    if (!Array.isArray(after)) return [`${at}: was a list, now ${JSON.stringify(after)}`];
    const have = new Set(after.map((x) => JSON.stringify(x)));
    for (const x of before) if (!have.has(JSON.stringify(x))) out.push(`${at}: lost element ${JSON.stringify(x)}`);
    return out;
  }
  if (before && typeof before === "object") {
    if (!after || typeof after !== "object") return [`${at}: was an object, now ${JSON.stringify(after)}`];
    for (const k of Object.keys(before)) out.push(...lost(before[k], after[k], at ? `${at}.${k}` : k));
    return out;
  }
  if (at === "dataVersion") return typeof after === "number" && after >= before ? [] : [`dataVersion lowered ${before} -> ${after}`];
  return Object.is(before, after) ? [] : [`${at}: ${JSON.stringify(before)} -> ${JSON.stringify(after)}`];
}
function assertKept(wBefore, wAfter, ids = [HOST[0], GUEST[0], OFFLINE[0]]) {
  for (const id of ids) {
    const problems = lost(prof(wBefore, id), prof(wAfter, id));
    assert.deepEqual(problems, [], `profile ${id} lost data`);
    assert.equal(wAfter[T(id)], wBefore[T(id)], `playtime of ${id} changed`);
  }
}
const profileKeys = (w) => Object.keys(w).filter((k) => k.startsWith("tpvp:p:")).sort();

// ---------------------------------------------------------------------------
//  Upgrade paths (worlds saved by the real older releases)
// ---------------------------------------------------------------------------
for (const tag of ["v2.3.0", "v2.6.0", "v2.7.0"]) {
  test(`${tag} world -> V2.7.1 / V2.8: every stored value kept, pre_v2_7_1 + pre_v2_8 backups = exact copies`, () => {
    const before = readWorld(FIX(tag));
    const f = tmpWorld(FIX(tag));
    const out = play(f, joinPlayLeave(HOST, GUEST));
    const after = readWorld(f);
    assertKept(before, after);
    assert.deepEqual(profileKeys(after), profileKeys(before), "no profile created, removed or duplicated");
    // The backup holds the profiles exactly as they were stored.
    const meta = JSON.parse(after["tpvp:bak:pre_v2_7_1:meta"]);
    assert.equal(meta.count, 3);
    const backed = JSON.parse(after["tpvp:bak:pre_v2_7_1:0"]);
    for (const id of [HOST[0], GUEST[0], OFFLINE[0]]) assert.deepEqual(backed.find((p) => p.id === id), JSON.parse(before[P(id)]));
    const times = JSON.parse(after["tpvp:bak:pre_v2_7_1_playtime:0"]);
    assert.deepEqual(Object.fromEntries(times.map((t) => [t.pid, t.s])), { [HOST[0]]: before[T(HOST[0])], [GUEST[0]]: before[T(GUEST[0])], [OFFLINE[0]]: before[T(OFFLINE[0])] });
    // V2.8: the same exact copy under pre_v2_8 (+ playtimes).
    const meta8 = JSON.parse(after["tpvp:bak:pre_v2_8:meta"]);
    assert.equal(meta8.count, 3);
    const backed8 = JSON.parse(after["tpvp:bak:pre_v2_8:0"]);
    for (const id of [HOST[0], GUEST[0], OFFLINE[0]]) assert.deepEqual(backed8.find((p) => p.id === id), JSON.parse(before[P(id)]), `pre_v2_8 ${id}`);
    assert.deepEqual(JSON.parse(after["tpvp:bak:pre_v2_8_playtime:0"]), times);
    // Older backups are never touched.
    for (const k of Object.keys(before)) if (k.startsWith("tpvp:bak:")) assert.equal(after[k], before[k], `${k} changed`);
    assert.ok(!out.log.some((l) => /DATA:/.test(l)), `unexpected data alert:\n${out.log.filter((l) => /DATA:/.test(l)).join("\n")}`);
  });
}

test("V2.7.0 world: killstreak records, trails, cosmetics, quests, layouts, variants, Water Clutch survive", () => {
  const f = tmpWorld(FIX("v2.7.0"));
  play(f, joinPlayLeave(HOST));
  const h = prof(readWorld(f), HOST[0]);
  assert.equal(h.elo, 1234);
  assert.equal(h.kits.sword.e, 1100);
  assert.equal(h.feats.best, 12);
  assert.deepEqual(h.fx.trails, ["ember"]);
  assert.equal(h.cos.title, "unstoppable");
  assert.ok(h.cos.titles.includes("hired_killer"));
  assert.deepEqual(h.quests.done, ["first_blood"]);
  assert.deepEqual(h.layouts.sword, { 0: 1, 1: 0 });
  assert.equal(h.mace, "noely");
  assert.equal(h.spear, "fireworks");
  assert.equal(h.clutch.rating, 1040);
  assert.deepEqual(h.pk, { e: 900, m: 1500 });
});

test("repeated reloads are idempotent (5 sessions, no drift, backups written once)", () => {
  const f = tmpWorld(FIX("v2.6.0"));
  play(f, joinPlayLeave(HOST, GUEST));
  const second = readWorld(f);
  for (let i = 0; i < 4; i++) play(f, joinPlayLeave(HOST, GUEST));
  const last = readWorld(f);
  for (const id of [HOST[0], GUEST[0], OFFLINE[0]]) assert.deepEqual(prof(last, id), prof(second, id), `profile ${id} drifted`);
  for (const k of Object.keys(second)) if (k.includes(":bak:")) assert.equal(last[k], second[k], `${k} rewritten`);
  assert.deepEqual(profileKeys(last), profileKeys(second));
});

// ---------------------------------------------------------------------------
//  Gameplay persistence
// ---------------------------------------------------------------------------
test("create, change Elo, save, leave, reload: every field comes back", () => {
  const f = tmpWorld();
  play(f, [
    { tick: 30 },
    { join: HOST },
    { tick: 60 },
    { mutate: { id: HOST[0], set: { elo: 1111, peak: 1200, kills: 9, deaths: 4, games: 5, wins: 3, losses: 2, "kits.sword": { e: 1111, k: 9, d: 4, w: 3, l: 2, g: 5 }, mace: "perma", "cos.titles": ["rookie"], "quests.done": ["first_blood"] } } },
    { call: { module: "playtime.js", fn: "setPlaytime", args: [HOST[0], 1234] } },
    { tick: 40 },
    { leave: HOST[0] },
    { tick: 5 },
  ]);
  const saved = readWorld(f);
  assert.equal(prof(saved, HOST[0]).elo, 1111);
  // Reload, change Elo again, reload again.
  play(f, [{ tick: 30 }, { join: HOST }, { tick: 60 }, { mutate: { id: HOST[0], set: { elo: 1180, kills: 10 } } }, { tick: 20 }, { leave: HOST[0] }, { tick: 5 }]);
  play(f, joinPlayLeave(HOST));
  const after = readWorld(f);
  const h = prof(after, HOST[0]);
  assert.equal(h.elo, 1180);
  assert.equal(h.kills, 10);
  assert.equal(h.peak, 1200);
  assert.deepEqual(h.kits.sword, { e: 1111, k: 9, d: 4, w: 3, l: 2, g: 5 });
  assert.equal(h.mace, "perma");
  assert.ok(h.cos.titles.includes("rookie"));
  assert.deepEqual(h.quests.done, ["first_blood"]);
  assert.ok(after[T(HOST[0])] >= 1234, "playtime kept");
});

test("two players in one session never overwrite each other", () => {
  const f = tmpWorld();
  play(f, [
    { tick: 30 },
    { join: HOST },
    { join: GUEST },
    { tick: 60 },
    { mutate: { id: HOST[0], set: { elo: 1300, kills: 50 } } },
    { mutate: { id: GUEST[0], set: { elo: 820, kills: 3 } } },
    { mutate: { id: HOST[0], set: { deaths: 7 } } },
    { tick: 30 },
    { leave: GUEST[0] },
    { mutate: { id: HOST[0], set: { wins: 4 } } },
    { leave: HOST[0] },
    { tick: 5 },
  ]);
  play(f, joinPlayLeave(GUEST, HOST));
  const w = readWorld(f);
  const h = prof(w, HOST[0]);
  const g = prof(w, GUEST[0]);
  assert.deepEqual([h.name, h.elo, h.kills, h.deaths, h.wins], ["HostStudent", 1300, 50, 7, 4]);
  assert.deepEqual([g.name, g.elo, g.kills, g.deaths], ["GuestStudent", 820, 3, 0]);
  assert.equal(profileKeys(w).length, 2);
});

test("disconnect and rejoin in the same session keeps progress", () => {
  const f = tmpWorld(FIX("v2.7.0"));
  play(f, [
    { tick: 30 },
    { join: HOST },
    { tick: 60 },
    { mutate: { id: HOST[0], set: { kills: 88 } } },
    { leave: HOST[0] },
    { tick: 100 },
    { join: HOST },
    { tick: 60 },
    { mutate: { id: HOST[0], set: { deaths: 41 } } },
    { leave: HOST[0] },
    { tick: 5 },
  ]);
  play(f, joinPlayLeave(HOST));
  const h = prof(readWorld(f), HOST[0]);
  assert.equal(h.kills, 88);
  assert.equal(h.deaths, 41);
  assert.equal(h.elo, 1234);
});

// ---------------------------------------------------------------------------
//  Safety: failed reads, failed writes, damaged data, id changes
// ---------------------------------------------------------------------------
test("REPRODUCTION: storage unreadable at first lookup -> nothing overwritten, data loads once readable", () => {
  // V2.7.0 (and every version since V2.1) wrote 750-Elo blanks over every
  // profile in exactly this situation (loaded flag set before the read).
  const before = readWorld(FIX("v2.7.0"));
  const f = tmpWorld(FIX("v2.7.0"));
  const out = play(
    f,
    [
      { join: HOST },
      { tick: 30 }, // init + join happen while reads fail
      { mutate: { id: GUEST[0], set: { kills: 999 } } }, // a stand-in: must NOT be written
      { failReads: false },
      { tick: 150 }, // retry
      { join: GUEST },
      { tick: 200 },
      { leave: GUEST[0] },
      { leave: HOST[0] },
      { tick: 5 },
    ],
    { failReadsAtStart: true }
  );
  const after = readWorld(f);
  assertKept(before, after);
  assert.notEqual(prof(after, GUEST[0]).kills, 999, "a stand-in profile was saved");
  assert.ok(out.log.some((l) => /DATA: the saved player data could not be read yet/.test(l)), "admin was told");
});

test("write failures are retried; nothing is lost", () => {
  const f = tmpWorld(FIX("v2.7.0"));
  play(f, [
    { tick: 30 },
    { join: HOST },
    { tick: 60 },
    { failWrites: true },
    { mutate: { id: HOST[0], set: { elo: 1250 } } },
    { tick: 20 },
    { failWrites: false },
    { tick: 120 }, // retry interval
    { leave: HOST[0] },
    { tick: 5 },
  ]);
  assert.equal(prof(readWorld(f), HOST[0]).elo, 1250);
});

test("damaged / unreadable profiles are backed up before anything replaces them; neighbours untouched", () => {
  const base = readWorld(FIX("v2.7.0"));
  const w = { ...base };
  const A = "-100", B = "-200", C = "-300", Dm = "-400";
  w[P(A)] = '{"id":"-100","name":"Trunc","elo":1400,"kil'; // truncated JSON
  w[P(B)] = "42"; // not an object
  w[P(C)] = '["a",1]'; // a list
  const damaged = { ...JSON.parse(base[P(HOST[0])]), id: Dm, name: "Damaged", kits: null, cos: "oops", settings: null, mace: 7 };
  w[P(Dm)] = JSON.stringify(damaged);
  const f = tmpWorld(undefined, w);
  play(f, joinPlayLeave(HOST, GUEST, [A, "Trunc"], [B, "Num"], [C, "List"], [Dm, "Damaged"]));
  const after = readWorld(f);
  assertKept(base, after);
  assert.equal(after[`tpvp:bak:unreadable:${A}`], w[P(A)]);
  assert.equal(after[`tpvp:bak:unreadable:${B}`], "42");
  assert.equal(after[`tpvp:bak:unreadable:${C}`], '["a",1]');
  const d = prof(after, Dm);
  assert.equal(d.elo, 1234, "stats of a shape-damaged profile kept");
  assert.equal(d.legacy_kits, null, "the damaged value is kept");
  assert.deepEqual(d.kits, {}, "and kits is usable again");
  assert.equal(d.legacy_settings, null);
  assert.equal(typeof d.settings, "object");
  assert.equal(d.legacy_cos, "oops");
  assert.equal(d.legacy_mace, 7);
  assert.deepEqual(d.feats, damaged.feats);
});

test("player id changed (world re-hosted / copied): the profile is moved, not restarted", () => {
  const before = readWorld(FIX("v2.7.0"));
  const f = tmpWorld(FIX("v2.7.0"));
  const NEW = "-99999";
  const out = play(f, joinPlayLeave([NEW, "HostStudent"]));
  const after = readWorld(f);
  assert.equal(after[P(HOST[0])], undefined, "no duplicate left behind");
  const moved = prof(after, NEW);
  assert.deepEqual(lost({ ...prof(before, HOST[0]), id: NEW }, moved), []);
  assert.deepEqual(moved.prevIds, [HOST[0]]);
  assert.equal(after[`tpvp:bak:idchange:${HOST[0]}`] !== undefined, true, "copy kept");
  assert.ok(after[T(NEW)] >= before[T(HOST[0])], "playtime moved");
  assert.ok(out.log.some((l) => /joined with a new player id/.test(l)));
});

test("player id changed but two saved profiles share the name: nothing guessed", () => {
  const base = readWorld(FIX("v2.7.0"));
  const w = { ...base };
  w[P("-555")] = JSON.stringify({ ...JSON.parse(base[P(GUEST[0])]), id: "-555", name: "HostStudent" });
  const f = tmpWorld(undefined, w);
  const out = play(f, joinPlayLeave(["-99999", "HostStudent"]));
  const after = readWorld(f);
  assert.equal(after[P(HOST[0])], w[P(HOST[0])]);
  assert.equal(after[P("-555")], w[P("-555")]);
  assert.ok(out.log.some((l) => /none was moved automatically/.test(l)));
});

test("an empty profile gets its progress back from an automatic backup (repairs V2.7.0 blank overwrites)", () => {
  const base = readWorld(FIX("v2.7.0"));
  const w = { ...base };
  const good = JSON.parse(base[P(HOST[0])]);
  // Backup made before the blank overwrite (as V2.4+ write on update).
  w["tpvp:bak:pre_v2_7:0"] = JSON.stringify([good]);
  w["tpvp:bak:pre_v2_7:meta"] = JSON.stringify({ label: "pre_v2_7", count: 1, chunks: 1, time: 1700000000000 });
  // The live profile was overwritten with a blank by the old code.
  w[P(HOST[0])] = JSON.stringify({ id: HOST[0], name: "HostStudent", elo: 750, peak: 750, kills: 0, deaths: 0, wins: 0, losses: 0, games: 0, streak: 0, bestStreak: 0, kits: {}, settings: { hints: true, hud: true }, placed: false, schema: 2, cos: { title: "", flash: "", titles: [], flashes: [], companion: "", companions: [] }, quests: { active: "", prog: {}, done: [], claimed: [], started: {} }, layouts: {}, secret: { buttons: [], eggs: [] }, dataVersion: 28 });
  const f = tmpWorld(undefined, w);
  play(f, joinPlayLeave(HOST));
  const h = prof(readWorld(f), HOST[0]);
  assert.deepEqual(lost(good, h), []);
  assert.equal(h.recovered.from, "pre_v2_7");
});

test("an admin reset is never undone by backup recovery", () => {
  const base = readWorld(FIX("v2.7.0"));
  const w = { ...base };
  w["tpvp:bak:pre_v2_7:0"] = JSON.stringify([JSON.parse(base[P(HOST[0])])]);
  w["tpvp:bak:pre_v2_7:meta"] = JSON.stringify({ label: "pre_v2_7", count: 1, chunks: 1, time: 1700000000000 });
  w[P(HOST[0])] = JSON.stringify({ id: HOST[0], name: "HostStudent", elo: 750, peak: 750, kills: 0, deaths: 0, wins: 0, losses: 0, games: 0, streak: 0, bestStreak: 0, kits: {}, settings: {}, placed: false, schema: 2, dataVersion: 28 });
  w["tpvp:adminlog"] = JSON.stringify([{ t: 1, admin: "MADHUP", target: "HostStudent", id: HOST[0], op: "reset", amount: 0, before: 1234, after: 750 }]);
  const f = tmpWorld(undefined, w);
  play(f, joinPlayLeave(HOST));
  assert.equal(prof(readWorld(f), HOST[0]).elo, 750);
});
