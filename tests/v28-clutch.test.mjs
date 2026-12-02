// V2.8 Water Clutch fix ("placed water vanishes immediately -> FAIL") against a
// SIMULATED engine. The simulated engine can be told to REJECT a bucket use
// the way Bedrock does (no water appears, the bucket stays full) - which is
// what the server did with the V2.5-V2.7.1 locked clutch bucket. The real
// physics / client prediction are NOT simulated: this proves the wiring and
// the server-side guarantee, not the in-game feel (see docs/CHANGELOG.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { world, system, InputPermissionCategory, GameMode, ItemLockMode } from "@minecraft/server";

// ---- engine stand-ins (installed before the add-on modules load) -------------
const handlers = {};
const capture = (scope) => new Proxy({}, { get: (_t, name) => ({ subscribe: (f) => ((handlers[`${scope}.${String(name)}`] ??= []).push(f), f), unsubscribe: () => {} }) });
world.beforeEvents = capture("before");
world.afterEvents = capture("after");
const loops = [];
const timeouts = [];
const soon = [];
system.runInterval = (f, n = 1) => (loops.push({ f, n }), loops.length);
system.runTimeout = (f, n = 1) => (timeouts.push({ f, at: system.currentTick + n }), timeouts.length);
system.run = (f) => (soon.push(f), soon.length);
system.clearRun = () => {};
const store = new Map();
world.getDynamicPropertyIds = () => [...store.keys()];
world.getDynamicProperty = (k) => store.get(k);
world.setDynamicProperty = (k, v) => (v === undefined ? store.delete(k) : store.set(k, v));

/** The simulated world: only non-air blocks are stored. */
const blocks = new Map();
const bk = (v) => `${Math.floor(v.x)},${Math.floor(v.y)},${Math.floor(v.z)}`;
const blockAt = (v) => blocks.get(bk(v)) ?? "minecraft:air";
const fills = [];
const fakeDim = {
  fillBlocks: (vol, perm) => {
    const id = perm.id ?? perm;
    fills.push({ a: vol.a, b: vol.b, id, t: system.currentTick });
    for (let x = vol.a.x; x <= vol.b.x; x++) for (let y = vol.a.y; y <= vol.b.y; y++) for (let z = vol.a.z; z <= vol.b.z; z++) id === "minecraft:air" ? blocks.delete(`${x},${y},${z}`) : blocks.set(`${x},${y},${z}`, id);
    return 1;
  },
  getBlock: (v) => ({ typeId: blockAt(v), isWaterlogged: false, x: Math.floor(v.x), y: Math.floor(v.y), z: Math.floor(v.z), location: { x: Math.floor(v.x), y: Math.floor(v.y), z: Math.floor(v.z) } }),
  setBlockType: (v, id) => (id === "minecraft:air" ? blocks.delete(bk(v)) : blocks.set(bk(v), id)),
  isChunkLoaded: () => true,
  spawnParticle: () => {},
  runCommand: () => ({ successCount: 1 }),
  getEntities: () => [],
  getPlayers: () => players,
  getBlocks: () => ({ getBlockLocationIterator: () => [][Symbol.iterator]() }),
  playSound: () => {},
};
world.getDimension = () => fakeDim;
let players = [];
world.getAllPlayers = () => players;

const { CONFIG } = await import("../packs/TierPVP_BP/scripts/config.js");
store.set(`${CONFIG.ns}:arenas`, JSON.stringify({ v: CONFIG.world.buildVersion, lv: CONFIG.world.lobbyVersion, av: CONFIG.world.afkVersion, xv: CONFIG.world.annexVersion, ready: {}, lobby: true }));
const arenas = await import("../packs/TierPVP_BP/scripts/arenas.js");
arenas.initArenaState();
const C = await import("../packs/TierPVP_BP/scripts/clutch.js");
await import("../packs/TierPVP_BP/scripts/protection.js");
const { session } = await import("../packs/TierPVP_BP/scripts/state.js");
const { profileOf } = await import("../packs/TierPVP_BP/scripts/data.js");
const AM = await import("../packs/TierPVP_BP/scripts/annexmap.js");
const KR = await import("../packs/TierPVP_BP/scripts/kitrules.js");

const fast = loops.find((l) => l.n === 1 && String(l.f).includes("matchTick"));
const slow = loops.find((l) => l.n === 20 && String(l.f).includes("planMatch"));
const interact = handlers["before.playerInteractWithBlock"]?.find((f) => String(f).includes("clutchBucketVerdict"));
assert.ok(fast && slow && interact, "found the Water Clutch loops and the bucket handler");
const CC = CONFIG.clutch;
const L = CONFIG.world.lobby;
const MOVE = InputPermissionCategory.Movement;

function flushSoon() {
  while (soon.length) {
    const f = soon.shift();
    f();
  }
}
function tick(n = 1) {
  for (let i = 0; i < n; i++) {
    system.currentTick++;
    flushSoon();
    fast.f();
    if (system.currentTick % 20 === 0) slow.f();
    for (const t of timeouts.filter((x) => x.at <= system.currentTick)) {
      timeouts.splice(timeouts.indexOf(t), 1);
      try {
        t.f();
      } catch {}
    }
  }
}

function fakePlayer(id) {
  const items = new Array(36).fill(undefined);
  const container = { size: 36, getItem: (i) => items[i], setItem: (i, it) => (items[i] = it), clearAll: () => items.fill(undefined) };
  const p = {
    id,
    name: id,
    isValid: true,
    location: { x: L.x + 0.5, y: L.y + 1, z: L.z + 60.5 },
    isInWater: false,
    isOnGround: true,
    gm: GameMode.Adventure,
    perms: {},
    msgs: [],
    titles: [],
    selectedSlotIndex: 0,
    nameTag: id,
    items,
    getComponent: (c) => (c === "minecraft:inventory" ? { container } : c === "minecraft:health" ? { currentValue: 20, effectiveMax: 20, resetToMaxValue() {}, setCurrentValue() {} } : c === "minecraft:equippable" ? { setEquipment() {}, getEquipment() {} } : undefined),
    getEffects: () => [],
    removeEffect() {},
    addEffect() {},
    extinguishFire() {},
    getGameMode() {
      return this.gm;
    },
    setGameMode(m) {
      this.gm = m;
    },
    hasTag: () => false,
    addTag() {},
    removeTag() {},
    getTags: () => [],
    inputPermissions: { setPermissionCategory: (c, on) => (p.perms[c] = on), isPermissionCategoryEnabled: (c) => p.perms[c] !== false },
    teleport(loc) {
      this.location = { ...loc };
    },
    setSpawnPoint() {},
    clearVelocity() {},
    getRotation: () => ({ x: 0, y: 0 }),
    getVelocity: () => ({ x: 0, y: 0, z: 0 }),
    runCommand: () => ({ successCount: 1 }),
    playSound() {},
    sendMessage(t) {
      p.msgs.push(typeof t === "string" ? t : JSON.stringify(t));
    },
    onScreenDisplay: { setActionBar() {}, setTitle: (t) => p.titles.push(t), updateSubtitle() {}, setHudVisibility() {}, resetHudElements() {} },
    dimension: fakeDim,
  };
  return p;
}
const laneOf = (p) => {
  for (const t of AM.ALL_TOWERS) for (const l of AM.towerLanes(t)) if (Math.floor(p.location.x) === L.x + l.mx && Math.floor(p.location.z) === L.z + l.mz) return l;
  return undefined;
};
const rating = (p) => profileOf(p).clutch?.rating;
const padCell = (lane) => ({ x: L.x + lane.mx, y: L.y + 1, z: L.z + lane.mz });

/**
 * A player clicks the pad with the held bucket, the way the engine would run
 * it: the before-event (the add-on's protection handler), then - unless a
 * handler cancelled it or the engine REJECTS the use - the water appears and
 * the bucket empties. Returns the event (ev.cancel = refused by the add-on).
 */
function useBucketOnPad(p, lane, engineRejects) {
  const pad = { x: L.x + lane.mx, y: L.y, z: L.z + lane.mz };
  const ev = {
    player: p,
    itemStack: p.items[p.selectedSlotIndex],
    block: { typeId: blockAt(pad), x: pad.x, y: pad.y, z: pad.z, location: pad },
    blockFace: "Up",
    isFirstEvent: true,
    cancel: false,
  };
  for (const f of handlers["before.playerInteractWithBlock"]) f(ev);
  if (!ev.cancel && !engineRejects) {
    blocks.set(bk(padCell(lane)), "minecraft:water");
    p.items[p.selectedSlotIndex] = { typeId: "minecraft:bucket", amount: 1 };
  }
  return ev;
}
/** The engine's view of a player who fell onto the pad: in water only if there is water. */
function landOnPad(p, lane, { lagInWater = false } = {}) {
  p.location = { x: L.x + lane.mx + 0.5, y: L.y + 1, z: L.z + lane.mz + 0.5 };
  const wet = /^minecraft:(flowing_)?water$/.test(blockAt(p.location));
  p.isInWater = wet && !lagInWater;
  p.isOnGround = true;
  if (!wet) C.onClutchHurt(p, "fall"); // the engine reports (and the add-on cancels) the fall damage
}
let buddies = [];
/** Let the buddies land (dry) and give the judge time to decide everybody. */
function decide() {
  for (const p of buddies) landOnPad(p, laneOf(p));
  tick(CC.confirmTicks + 2);
}
/** Queue these players (+ a buddy who lands in water, matches need 2) and run to the release. */
function startMatch(ids) {
  const ps = ids.map((id) => fakePlayer(id));
  const all = ps.length < CC.minPlayers ? [...ps, fakePlayer(`${ids[0]}_buddy`)] : ps;
  buddies = all.filter((p) => !ps.includes(p));
  players = [...players, ...all];
  for (const p of all) C.joinClutchQueue(p);
  for (let i = 0; i < 400 && !all.every((p) => session(p).mode === "clutch" && p.perms[MOVE] === true); i++) tick();
  for (const p of all) assert.equal(session(p).mode, "clutch", `${p.id} is in the drop`);
  for (const p of all) assert.equal(p.perms[MOVE], true, `${p.id} released`);
  tick(4); // falling
  return ps;
}
function finish() {
  tick(CC.returnDelayTicks + 25);
  for (const p of players) if (session(p).mode === "clutch") C.leaveClutch(p, "admin");
  tick(25);
  players = [];
  buddies = [];
}

// =============================================================================
test("root cause: the Water Clutch bucket is a plain stack (no item lock, like the working kit buckets)", () => {
  const b = C.waterBucket();
  assert.equal(b.typeId, "minecraft:water_bucket");
  assert.ok(b.lockMode === undefined || b.lockMode === ItemLockMode.none, "no lock mode");
  assert.notEqual(b.keepOnDeath, true, "no keep-on-death component");
  const [p] = startMatch(["lock1"]);
  assert.equal(p.items[0].typeId, "minecraft:water_bucket");
  assert.ok(p.items[0].lockMode === undefined, "the bucket handed out in a match is unlocked too");
  assert.equal(p.gm, GameMode.Survival);
  useBucketOnPad(p, laneOf(p), false);
  finish();
});

test("engine accepts the bucket: water stays, nothing is doubled, CLUTCH = success (+5)", () => {
  const [p] = startMatch(["ok1"]);
  const lane = laneOf(p);
  const warn = console.warn;
  const warnings = [];
  console.warn = (m) => warnings.push(String(m));
  try {
    const ev = useBucketOnPad(p, lane, false);
    assert.equal(ev.cancel, false, "allowed");
    tick(1);
  } finally {
    console.warn = warn;
  }
  assert.equal(blockAt(padCell(lane)), "minecraft:water");
  assert.equal(p.items[0].typeId, "minecraft:bucket", "bucket emptied by the engine, not refilled");
  assert.ok(!warnings.some((w) => /placed by the script/.test(w)), "no script placement when the engine did it");
  landOnPad(p, lane);
  decide();
  assert.equal(rating(p), CC.startRating + CC.successDelta);
  assert.equal(blockAt(padCell(lane)), "minecraft:water", "the water is still there after the verdict");
  finish();
  assert.equal(blockAt(padCell(lane)), "minecraft:air", "cleanup restored the lane");
});

test("V2.7.1 bug reproduced + fixed: the engine REJECTS the use -> the script places the water, empties the bucket, SUCCESS", () => {
  const [p] = startMatch(["rej1"]);
  const lane = laneOf(p);
  const warn = console.warn;
  const warnings = [];
  console.warn = (m) => warnings.push(String(m));
  try {
    useBucketOnPad(p, lane, true);
    // Before the follow-up runs, this is exactly the V2.7.1 state: no water, full bucket.
    assert.equal(blockAt(padCell(lane)), "minecraft:air");
    assert.equal(p.items[0].typeId, "minecraft:water_bucket");
    tick(1);
  } finally {
    console.warn = warn;
  }
  assert.equal(blockAt(padCell(lane)), "minecraft:water", "water placed server-side");
  assert.equal(p.items[0].typeId, "minecraft:bucket", "and the bucket is empty (one bucket = one water)");
  assert.ok(warnings.some((w) => /refused.*placed by the script/.test(w)), "logged with the reason");
  landOnPad(p, lane);
  decide();
  assert.equal(rating(p), CC.startRating + CC.successDelta, "a valid clutch is a SUCCESS");
  finish();
  assert.equal(blockAt(padCell(lane)), "minecraft:air", "cleanup removes the script's water too");
});

test("isInWater lagging one tick behind the landing is not a FAIL any more (block check)", () => {
  const [p] = startMatch(["lag1"]);
  const lane = laneOf(p);
  useBucketOnPad(p, lane, false);
  tick(1);
  landOnPad(p, lane, { lagInWater: true });
  tick(1);
  p.isInWater = true;
  decide();
  assert.equal(rating(p), CC.startRating + CC.successDelta);
  finish();
});

test("fails still register: no water at all, and water outside the lane is refused (never placed)", () => {
  const [a, b] = startMatch(["f1", "f2"]);
  const la = laneOf(a);
  const lb = laneOf(b);
  // b tries to put water into a's lane: refused, nothing placed by anyone.
  const pad = { x: L.x + la.mx, y: L.y, z: L.z + la.mz };
  const ev = { player: b, itemStack: b.items[0], block: { typeId: "minecraft:light_blue_concrete", x: pad.x, y: pad.y, z: pad.z, location: pad }, blockFace: "Up", isFirstEvent: true, cancel: false };
  for (const f of handlers["before.playerInteractWithBlock"]) f(ev);
  tick(1);
  assert.equal(ev.cancel, true);
  assert.equal(blockAt(padCell(la)), "minecraft:air");
  assert.equal(b.items[0].typeId, "minecraft:water_bucket", "refused use keeps the bucket");
  landOnPad(a, la);
  landOnPad(b, lb);
  tick(CC.confirmTicks + 2);
  assert.equal(rating(a), CC.startRating - CC.failDelta);
  assert.equal(rating(b), CC.startRating - CC.failDelta);
  finish();
});

test("bucket before the release is refused and never placed by the script", () => {
  const ps = [fakePlayer("early1"), fakePlayer("early2")];
  players = ps;
  for (const p of ps) C.joinClutchQueue(p);
  for (let i = 0; i < 400 && session(ps[0]).mode !== "clutch"; i++) tick();
  assert.equal(session(ps[0]).mode, "clutch");
  assert.equal(ps[0].perms[MOVE], false, "still in the countdown");
  const lane = laneOf(ps[0]);
  const ev = useBucketOnPad(ps[0], lane, false);
  tick(1);
  assert.equal(ev.cancel, true);
  assert.equal(blockAt(padCell(lane)), "minecraft:air");
  assert.equal(ps[0].items[0].typeId, "minecraft:water_bucket");
  for (const p of ps) C.leaveClutch(p, "spawn");
  tick(40);
  players = [];
});

test("multiple players + two simultaneous matches (8 lanes), some uses rejected: every lane gets exactly its own water", () => {
  const ps = startMatch(["s0", "s1", "s2", "s3", "s4", "s5", "s6", "s7"]);
  assert.equal(C.activeClutchMatches(), 2);
  const lanes = ps.map(laneOf);
  assert.equal(new Set(lanes.map((l) => l.id)).size, 8);
  ps.forEach((p, i) => useBucketOnPad(p, lanes[i], i % 2 === 0));
  tick(1);
  ps.forEach((p, i) => {
    assert.equal(blockAt(padCell(lanes[i])), "minecraft:water", `${p.id}: water in own lane`);
    assert.equal(p.items[0].typeId, "minecraft:bucket");
  });
  const water = [...blocks.entries()].filter(([, id]) => id === "minecraft:water").length;
  assert.equal(water, 8, "no extra water anywhere");
  ps.forEach((p, i) => landOnPad(p, lanes[i]));
  tick(CC.confirmTicks + 2);
  for (const p of ps) assert.equal(rating(p), CC.startRating + CC.successDelta);
  finish();
  assert.equal([...blocks.values()].filter((id) => id === "minecraft:water").length, 0, "all lanes cleaned");
  assert.equal(C.clutchRunning(), false);
});

test("disconnect right after the bucket use: no script placement for a gone player, lane cleaned, counted as a miss", () => {
  const [a, b] = startMatch(["dc1", "dc2"]);
  const la = laneOf(a);
  const lb = laneOf(b);
  useBucketOnPad(a, la, true); // rejected, then a leaves before the follow-up runs
  players = players.filter((p) => p !== a);
  a.isValid = false;
  C.clutchPlayerGone(a.id);
  useBucketOnPad(b, lb, false);
  tick(1);
  assert.equal(blockAt(padCell(la)), "minecraft:air", "nothing placed for the player who left");
  landOnPad(b, lb);
  tick(CC.confirmTicks + 2);
  assert.equal(rating(a), CC.startRating - CC.failDelta, "leaving after the drop = miss");
  assert.equal(rating(b), CC.startRating + CC.successDelta);
  finish();
  assert.equal(blockAt(padCell(lb)), "minecraft:air");
});

test("training: rejected use is fixed too, never rated; leaving cleans the lane", () => {
  const t = fakePlayer("tr1");
  players = [t];
  C.startTraining(t, C.trainHeights()[0]);
  tick(CC.trainCountdownTicks + 4);
  const lane = laneOf(t);
  assert.equal(lane.tower, "T");
  useBucketOnPad(t, lane, true);
  tick(1);
  assert.equal(blockAt(padCell(lane)), "minecraft:water");
  landOnPad(t, lane);
  tick(CC.confirmTicks + 2);
  assert.equal(profileOf(t).clutch.train.s, 1, "training success recorded");
  assert.equal(profileOf(t).clutch.rating, CC.startRating, "never rated");
  C.leaveClutch(t, "spawn");
  assert.equal(blockAt(padCell(lane)), "minecraft:air");
  players = [];
});

test("normal (non-clutch) buckets are untouched: the clutch hooks return null / do nothing", () => {
  const p = fakePlayer("ffa1");
  players = [p];
  assert.equal(C.clutchBucketVerdict(p, [{ x: 0, y: 0, z: 0 }]), null);
  const before = soon.length;
  C.clutchBucketUsed(p, [{ x: 0, y: 0, z: 0 }]);
  assert.equal(soon.length, before, "no follow-up scheduled for players outside Water Clutch");
  players = [];
});

// =============================================================================
//  2.8.1 stability audit: disconnects, duplicate settlement, cancel, lane isolation
// =============================================================================
const ratingOr = (p) => profileOf(p).clutch?.rating ?? CC.startRating;

test("2.8.1: disconnect during the COUNTDOWN = not rated; the others still drop and are rated once", () => {
  const ps = ["cd1", "cd2", "cd3"].map((id) => fakePlayer(id));
  players = [...ps];
  for (const p of ps) C.joinClutchQueue(p);
  for (let i = 0; i < 400 && !ps.every((p) => session(p).mode === "clutch"); i++) tick();
  for (const p of ps) assert.equal(session(p).mode, "clutch");
  assert.equal(ps[0].perms[MOVE], false, "still frozen = countdown");
  const [gone, a, b] = ps;
  players = players.filter((p) => p !== gone);
  gone.isValid = false;
  C.clutchPlayerGone(gone.id);
  C.clutchPlayerGone(gone.id); // a second leave report changes nothing
  for (let i = 0; i < 400 && a.perms[MOVE] !== true; i++) tick();
  tick(4);
  useBucketOnPad(a, laneOf(a), false);
  landOnPad(a, laneOf(a));
  landOnPad(b, laneOf(b));
  tick(CC.confirmTicks + 2);
  assert.equal(ratingOr(gone), CC.startRating, "left before the drop: not rated");
  assert.equal(rating(a), CC.startRating + CC.successDelta);
  assert.equal(rating(b), CC.startRating - CC.failDelta);
  tick(40);
  assert.equal(rating(a), CC.startRating + CC.successDelta, "never paid twice");
  finish();
});

test("2.8.1: everybody disconnects during the countdown -> match cancelled, lanes reset, nothing rated", () => {
  const ps = ["ce1", "ce2"].map((id) => fakePlayer(id));
  players = [...ps];
  for (const p of ps) C.joinClutchQueue(p);
  for (let i = 0; i < 400 && !ps.every((p) => session(p).mode === "clutch"); i++) tick();
  for (const p of ps) {
    p.isValid = false;
    C.clutchPlayerGone(p.id);
  }
  players = [];
  tick(60);
  assert.equal(C.activeClutchMatches(), 0);
  assert.equal(C.clutchRunning(), false, "no unfinished match is left behind");
  for (const p of ps) assert.equal(ratingOr(p), CC.startRating);
});

test("2.8.1: disconnect + /spawn + death reports for the same faller = exactly one miss", () => {
  const [a, b] = startMatch(["dd1", "dd2"]);
  C.leaveClutch(a, "spawn");
  C.onClutchDeath(a);
  C.clutchPlayerGone(a.id);
  useBucketOnPad(b, laneOf(b), false);
  landOnPad(b, laneOf(b));
  tick(CC.confirmTicks + 2);
  tick(40);
  assert.equal(rating(a), CC.startRating - CC.failDelta, "one miss, not three");
  assert.equal(rating(b), CC.startRating + CC.successDelta);
  finish();
});

test("2.8.1: admin cancel mid-drop (after one result is already decided) rates nobody and cleans every lane", () => {
  const [a, b] = startMatch(["ca1", "ca2"]);
  const la = laneOf(a);
  useBucketOnPad(a, la, false);
  landOnPad(a, la);
  tick(CC.confirmTicks + 2); // a is decided, b is still falling
  C.cancelAllClutch("test");
  tick(60);
  for (const p of players) if (session(p).mode === "clutch") C.leaveClutch(p, "admin");
  tick(5);
  assert.equal(ratingOr(a), CC.startRating, "cancel = nothing paid, even decided results");
  assert.equal(ratingOr(b), CC.startRating);
  assert.equal([...blocks.values()].filter((id) => id === "minecraft:water").length, 0);
  assert.equal(C.clutchRunning(), false);
  players = [];
  buddies = [];
});

test("2.8.1: one trainee's reset never touches another trainee's water", () => {
  const t1 = fakePlayer("ti1");
  const t2 = fakePlayer("ti2");
  players = [t1, t2];
  C.startTraining(t1, C.trainHeights()[0]);
  C.startTraining(t2, C.trainHeights()[0]);
  tick(CC.trainCountdownTicks + 4);
  const l1 = laneOf(t1);
  const l2 = laneOf(t2);
  assert.notEqual(l1.id, l2.id);
  useBucketOnPad(t1, l1, false);
  tick(1);
  assert.equal(blockAt(padCell(l1)), "minecraft:water");
  C.startTraining(t2, C.trainHeights()[1]); // t2 restarts (lane reset)
  C.leaveClutch(t2, "spawn"); // and leaves (lane reset again)
  assert.equal(blockAt(padCell(l1)), "minecraft:water", "t1's water is still there");
  landOnPad(t1, l1);
  tick(CC.confirmTicks + 2);
  assert.equal(profileOf(t1).clutch.train.s >= 1, true, "t1's clutch counted");
  C.leaveClutch(t1, "spawn");
  players = [];
});

// =============================================================================
//  V2.9.1 P0: "the water is placed, removed almost immediately, no credit"
//  Root cause: the EMPTY bucket (slot 0 after the water is placed) was never
//  guarded, so a held use button / double tap / reflex pickup scooped the
//  clutch water back up. These tests fail on V2.9.0 and pass on V2.9.1.
// =============================================================================
/**
 * The engine's empty-bucket pickup, both ways Bedrock can route it: the
 * block-interaction before-event (aiming at the water block) and the plain
 * item-use before-event. If no handler cancels it the water is gone and the
 * bucket is full again - exactly the reported symptom.
 */
function scoopWater(p, lane, via = "block") {
  const cell = padCell(lane);
  const item = p.items[p.selectedSlotIndex];
  const ev =
    via === "block"
      ? { player: p, itemStack: item, block: { typeId: blockAt(cell), x: cell.x, y: cell.y, z: cell.z, location: cell }, blockFace: "Up", isFirstEvent: false, cancel: false }
      : { source: p, itemStack: item, cancel: false };
  for (const f of handlers[via === "block" ? "before.playerInteractWithBlock" : "before.itemUse"]) f(ev);
  if (!ev.cancel && item?.typeId === "minecraft:bucket" && blockAt(cell) === "minecraft:water") {
    blocks.delete(bk(cell));
    p.items[p.selectedSlotIndex] = { typeId: "minecraft:water_bucket", amount: 1 };
  }
  return ev;
}
const attempts = (p) => (profileOf(p).clutch?.wins ?? 0) + (profileOf(p).clutch?.losses ?? 0);

test("2.9.1 ROOT CAUSE: held use button right after placing (empty bucket) can't scoop the water back up -> SUCCESS once", () => {
  const [a, b] = startMatch(["sc1", "sc2"]);
  const la = laneOf(a);
  const lb = laneOf(b);
  useBucketOnPad(a, la, false);
  useBucketOnPad(b, lb, false);
  // The button is still held: the engine repeats the use with the now-empty bucket.
  for (let i = 0; i < 3; i++) {
    assert.equal(scoopWater(a, la, "block").cancel, true, "block path refused");
    assert.equal(scoopWater(b, lb, "item").cancel, true, "item-use path refused");
    tick(1);
  }
  assert.equal(blockAt(padCell(la)), "minecraft:water", "a's water persists");
  assert.equal(blockAt(padCell(lb)), "minecraft:water", "b's water persists");
  assert.equal(a.items[0].typeId, "minecraft:bucket", "bucket stays empty (no refill)");
  landOnPad(a, la);
  landOnPad(b, lb);
  tick(CC.confirmTicks + 2);
  assert.equal(rating(a), CC.startRating + CC.successDelta);
  assert.equal(rating(b), CC.startRating + CC.successDelta);
  assert.equal(attempts(a), 1, "exactly one rating for the attempt");
  assert.equal(blockAt(padCell(la)), "minecraft:water", "no cleanup before the result screen ends");
  tick(30);
  assert.equal(attempts(a), 1, "never rated twice");
  finish();
  assert.equal(blockAt(padCell(la)), "minecraft:air", "cleaned after the result");
  assert.equal(blockAt(padCell(lb)), "minecraft:air");
});

test("2.9.1: the guard is scoped - an empty bucket outside Water Clutch is not touched", () => {
  const p = fakePlayer("out1");
  players = [p];
  assert.equal(C.clutchPickupVerdict(p), null);
  p.items[0] = { typeId: "minecraft:bucket", amount: 1 };
  const ev = { source: p, itemStack: p.items[0], cancel: false };
  for (const f of handlers["before.itemUse"]) f(ev);
  assert.equal(ev.cancel, false);
  players = [];
});

test("2.9.1: water placed on the landing tick, and a few ticks earlier, both count", () => {
  const [a, b] = startMatch(["tm1", "tm2"]);
  const la = laneOf(a);
  const lb = laneOf(b);
  useBucketOnPad(b, lb, false);
  tick(3); // b: slightly earlier
  useBucketOnPad(a, la, false); // a: the very last moment, same tick as the landing
  landOnPad(a, la);
  landOnPad(b, lb);
  tick(CC.confirmTicks + 2);
  assert.equal(rating(a), CC.startRating + CC.successDelta);
  assert.equal(rating(b), CC.startRating + CC.successDelta);
  finish();
});

test("2.9.1: flowing water under the feet counts as a water landing (source and flowing)", () => {
  const [a] = startMatch(["fw1"]);
  const la = laneOf(a);
  d_markBucket(a, la);
  blocks.set(bk(padCell(la)), "minecraft:flowing_water");
  landOnPad(a, la);
  a.isInWater = true;
  decide();
  assert.equal(rating(a), CC.startRating + CC.successDelta);
  finish();
});
/** A legal bucket use whose water the engine spreads somewhere we decide (flowing test). */
function d_markBucket(p, lane) {
  const ev = useBucketOnPad(p, lane, true);
  assert.equal(ev.cancel, false);
  tick(1); // the script follow-up places the source
  blocks.delete(bk(padCell(lane)));
}

test("2.9.1: a water landing whose water disappears before the confirm window ends is still a SUCCESS (not 'left the water')", () => {
  const [a, b] = startMatch(["gw1", "gw2"]);
  const la = laneOf(a);
  useBucketOnPad(a, la, false);
  landOnPad(a, la);
  tick(2); // in water, waiting for the confirm window
  blocks.delete(bk(padCell(la))); // the water goes (any reason)
  a.isInWater = false;
  landOnPad(b, laneOf(b)); // b: dry = FAIL still counts
  tick(CC.confirmTicks + 2);
  assert.equal(rating(a), CC.startRating + CC.successDelta);
  assert.equal(rating(b), CC.startRating - CC.failDelta, "failures still count");
  assert.equal(attempts(a) + attempts(b), 2, "one rating each");
  finish();
});

test("2.9.1: training - the empty-bucket guard works, repeats each count once, never rated", () => {
  const t = fakePlayer("trr1");
  players = [t];
  C.startTraining(t, C.trainHeights()[0]);
  for (let drop = 1; drop <= 3; drop++) {
    for (let i = 0; i < 200 && C.clutchPhase?.(t) !== "falling" && t.perms[MOVE] !== true; i++) tick();
    tick(CC.trainCountdownTicks + 4);
    const lane = laneOf(t);
    if (!lane) break;
    t.items[0] = { typeId: "minecraft:water_bucket", amount: 1 };
    const ev = useBucketOnPad(t, lane, false);
    if (ev.cancel) break; // not falling yet in this simulated cycle
    assert.equal(scoopWater(t, lane, "block").cancel, true);
    landOnPad(t, lane);
    tick(CC.confirmTicks + 2);
    assert.equal(profileOf(t).clutch.train.s, drop, `drop ${drop} counted exactly once`);
  }
  assert.ok(profileOf(t).clutch.train.s >= 1);
  assert.equal(profileOf(t).clutch.rating ?? CC.startRating, CC.startRating, "never rated");
  C.leaveClutch(t, "spawn");
  players = [];
});

// =============================================================================
//  V2.11 ROOT CAUSE ("Water Clutch is still broken in the real game"): every
//  lane's landing pad has a SEA LANTERN aim mark in its middle - exactly where
//  a player who starts in the lane centre and looks straight down clicks. The
//  bucket helper's "waterloggable" regex /lantern/ matched "sea_lantern", so
//  the clicked pad block itself (y = pad, below the lane) became a candidate
//  cell, clutchBucketVerdict demanded EVERY candidate be inside the lane above
//  the pad -> "Only inside your own lane." -> the bucket use was CANCELLED ->
//  dry landing -> SPLAT (-20). Aiming at the concrete around the lantern
//  worked, which is why it looked random. The V2.4-V2.10 tests clicked an
//  empty (air) pad, never the real blocks.
// =============================================================================
function buildRealPad(lane) {
  for (let x = lane.min.x; x <= lane.max.x; x++) for (let z = lane.min.z; z <= lane.max.z; z++) blocks.set(`${L.x + x},${L.y},${L.z + z}`, "minecraft:light_blue_concrete");
  blocks.set(`${L.x + lane.mx},${L.y},${L.z + lane.mz}`, "minecraft:sea_lantern");
}

test("V2.11 root cause: clicking the real sea-lantern aim mark (straight down from the start) is ALLOWED and lands in water: CLUTCH +5", () => {
  const [p] = startMatch(["lantern1"]);
  const lane = laneOf(p);
  buildRealPad(lane);
  assert.equal(blockAt({ x: L.x + lane.mx, y: L.y, z: L.z + lane.mz }), "minecraft:sea_lantern");
  const ev = useBucketOnPad(p, lane, false);
  assert.equal(ev.cancel, false, "the bucket use on the sea lantern is no longer cancelled");
  assert.ok(!p.msgs.some((m) => /own lane/.test(m)), "no false 'Only inside your own lane'");
  tick(1);
  assert.equal(blockAt(padCell(lane)), "minecraft:water");
  landOnPad(p, lane);
  decide();
  assert.equal(rating(p), CC.startRating + CC.successDelta, "+5 exactly once");
  finish();
  for (const t of AM.ALL_TOWERS) for (const l of AM.towerLanes(t)) blocks.delete(`${L.x + l.mx},${L.y},${L.z + l.mz}`);
});

test("V2.11: the engine rejects a sea-lantern click -> the script still places the water in the lane (never in the pad)", () => {
  const [p] = startMatch(["lantern2"]);
  const lane = laneOf(p);
  buildRealPad(lane);
  useBucketOnPad(p, lane, true);
  tick(1);
  assert.equal(blockAt(padCell(lane)), "minecraft:water", "placed above the pad");
  assert.equal(blockAt({ x: L.x + lane.mx, y: L.y, z: L.z + lane.mz }), "minecraft:sea_lantern", "the pad block is never replaced");
  landOnPad(p, lane);
  decide();
  assert.equal(rating(p), CC.startRating + CC.successDelta);
  finish();
});

test("V2.11: every pad block of every lane (concrete + lantern, every face a falling player can click) is accepted; other lanes still refused", () => {
  const [p] = startMatch(["lantern3"]);
  const lane = laneOf(p);
  buildRealPad(lane);
  const { bucketCandidates } = KR;
  for (let x = lane.min.x; x <= lane.max.x; x++)
    for (let z = lane.min.z; z <= lane.max.z; z++) {
      const loc = { x: L.x + x, y: L.y, z: L.z + z };
      const cells = bucketCandidates({ typeId: blockAt(loc), x: loc.x, y: loc.y, z: loc.z, location: loc }, "Up", "minecraft:water_bucket");
      assert.equal(C.clutchBucketVerdict(p, cells), undefined, `${blockAt(loc)} at ${x},${z}`);
    }
  const other = AM.towerLanes(AM.ALL_TOWERS.find((t) => t.id === lane.tower)).find((l) => l.id !== lane.id);
  assert.match(C.clutchBucketVerdict(p, [{ x: L.x + other.mx, y: L.y + 1, z: L.z + other.mz }]), /own lane/);
  finish();
});
