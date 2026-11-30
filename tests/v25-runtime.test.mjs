// V2.5 Water Clutch runtime (clutch.js) against a SIMULATED engine: fake
// players, a fake dimension that records block fills, and the add-on's own
// tick loops driven by hand. This checks the wiring (queue -> match -> freeze
// -> one bucket -> simultaneous release -> verdict -> rating -> return), the
// cleanup and the edge cases. It is NOT an in-game test: real physics, real
// water placement and real fall damage are only reported here, not simulated.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world, system, InputPermissionCategory, GameMode } from "@minecraft/server";

// ---- engine stand-ins (installed before the add-on modules load) -------------
const loops = [];
const timeouts = [];
system.runInterval = (f, n = 1) => (loops.push({ f, n }), loops.length);
system.runTimeout = (f, n = 1) => (timeouts.push({ f, at: system.currentTick + n }), timeouts.length);
system.clearRun = () => {};
const store = new Map();
world.getDynamicPropertyIds = () => [...store.keys()];
world.getDynamicProperty = (k) => store.get(k);
world.setDynamicProperty = (k, v) => (v === undefined ? store.delete(k) : store.set(k, v));
const fills = [];
const fakeDim = {
  fillBlocks: (vol, perm) => (fills.push({ a: vol.a, b: vol.b, id: perm.id, t: system.currentTick }), 1),
  spawnParticle: () => {},
  runCommand: () => ({ successCount: 1 }),
  getEntities: () => [],
  getPlayers: () => players,
  getBlock: () => undefined,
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
const { session } = await import("../packs/TierPVP_BP/scripts/state.js");
const { profileOf } = await import("../packs/TierPVP_BP/scripts/data.js");
const { updateSettings } = await import("../packs/TierPVP_BP/scripts/settings.js");
const AM = await import("../packs/TierPVP_BP/scripts/annexmap.js");

const fast = loops.find((l) => l.n === 1 && String(l.f).includes("matchTick"));
const slow = loops.find((l) => l.n === 20 && String(l.f).includes("planMatch"));
assert.ok(fast && slow, "found the Water Clutch loops");
const CC = CONFIG.clutch;
const L = CONFIG.world.lobby;
const MOVE = InputPermissionCategory.Movement;

function tick(n = 1) {
  for (let i = 0; i < n; i++) {
    system.currentTick++;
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
/** Run until the slow loop has run at least once more. */
const second = () => tick(20);

function fakePlayer(id) {
  const items = new Array(36).fill(undefined);
  const container = {
    size: 36,
    getItem: (i) => items[i],
    setItem: (i, it) => (items[i] = it),
    clearAll: () => items.fill(undefined),
  };
  const p = {
    id,
    name: id,
    isValid: true,
    location: { x: L.x + 0.5, y: L.y + 1, z: L.z + 60.5 }, // standing in the annex
    isInWater: false,
    isOnGround: true,
    gm: GameMode.Adventure,
    perms: {},
    msgs: [],
    titles: [],
    sounds: [],
    tps: 0,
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
      this.tps++;
    },
    setSpawnPoint() {},
    clearVelocity() {},
    getRotation: () => ({ x: 0, y: 0 }),
    getVelocity: () => ({ x: 0, y: 0, z: 0 }),
    runCommand: () => ({ successCount: 1 }),
    playSound(sid) {
      p.sounds.push(sid);
    },
    sendMessage(t) {
      p.msgs.push(typeof t === "string" ? t : JSON.stringify(t));
    },
    onScreenDisplay: { setActionBar() {}, setTitle: (t) => p.titles.push(t), updateSubtitle() {}, setHudVisibility() {}, resetHudElements() {} },
    dimension: fakeDim,
  };
  return p;
}
const inv = (p) => p.items.map((it, i) => (it ? `${i}:${it.typeId}x${it.amount}` : "")).filter(Boolean);
const drop = (p) => session(p).mode;
/** Put a falling player onto the pad, in water (what the engine would report). */
function landInWater(p) {
  p.location = { ...p.location, y: L.y + 1.1 };
  p.isInWater = true;
  p.isOnGround = false;
}
function landDry(p) {
  p.location = { ...p.location, y: L.y + 1 };
  p.isInWater = false;
  p.isOnGround = true;
}
function laneOf(p) {
  for (const t of AM.ALL_TOWERS) for (const l of AM.towerLanes(t)) if (Math.floor(p.location.x) === L.x + l.mx && Math.floor(p.location.z) === L.z + l.mz) return l;
  return undefined;
}
const rating = (p) => profileOf(p).clutch?.rating;

// =============================================================================
test("full match: queue -> start -> frozen with ONE bucket -> simultaneous release -> verdicts -> +5 / -20 -> back to the lobby", () => {
  const a = fakePlayer("wa");
  const b = fakePlayer("wb");
  players = [a, b];
  for (const p of players) p.items[3] = { typeId: "minecraft:netherite_sword", amount: 1 }; // lobby hotbar stand-in
  C.joinClutchQueue(a);
  C.joinClutchQueue(b);
  assert.equal(C.clutchQueueSize(), 2);
  assert.equal(session(a).wcQueued, true);
  second();
  assert.equal(drop(a), "lobby", "waits for more players first");
  tick(CC.fillWaitSeconds * 20);
  // ---- started
  assert.equal(drop(a), "clutch");
  assert.equal(drop(b), "clutch");
  assert.equal(C.clutchQueueSize(), 0);
  assert.equal(session(a).wcQueued, false);
  for (const p of players) {
    assert.deepEqual(inv(p), ["0:minecraft:water_bucketx1"], "inventory cleared, exactly one water bucket");
    assert.equal(p.gm, GameMode.Survival, "Survival so the bucket works");
    assert.equal(p.perms[MOVE], false, "frozen until the release");
    assert.equal(p.location.y, L.y + C.matchHeight() + 1, "on the start platform");
  }
  const la = laneOf(a);
  const lb = laneOf(b);
  assert.ok(la && lb && la.id !== lb.id && la.tower === lb.tower, "own lane each, same tower");
  // ---- countdown: nobody can move; the bucket is refused
  assert.equal(C.clutchBucketVerdict(a, [{ x: L.x + la.mx, y: L.y + 1, z: L.z + la.mz }]), "§cWait for the drop!");
  a.location = { ...a.location, x: a.location.x + 3 };
  tick(5);
  assert.equal(laneOf(a)?.id, la.id, "pushed back onto the start");
  // Run up to the release.
  let released;
  for (let i = 0; i < CC.countdownSeconds * 20 + 5 && !released; i++) {
    tick();
    if (a.perms[MOVE] === true) released = system.currentTick;
  }
  assert.ok(released, "released");
  assert.equal(b.perms[MOVE], true, "both released in the same tick");
  const platformOff = fills.filter((f) => f.t === released && f.id === "minecraft:air" && f.a.y === L.y + C.matchHeight() && f.b.y === L.y + C.matchHeight());
  assert.equal(platformOff.length, 4, "all 4 platforms of the tower removed in the same tick");
  assert.ok(a.titles.some((t) => /DROP/.test(t)));
  // ---- the bucket: only inside your own lane, below the start
  assert.equal(C.clutchBucketVerdict(a, [{ x: L.x + la.mx, y: L.y + 1, z: L.z + la.mz }]), undefined, "allowed in own lane");
  assert.match(C.clutchBucketVerdict(a, [{ x: L.x + lb.mx, y: L.y + 1, z: L.z + lb.mz }]), /own lane/, "never into another lane");
  const outsider = fakePlayer("wout");
  assert.equal(C.clutchBucketVerdict(outsider, [{ x: 0, y: 0, z: 0 }]), null, "not a Water Clutch player: normal rules");
  // ---- landings: A in water, B hits the ground
  tick(10);
  landInWater(a);
  C.onClutchHurt(b, "fall");
  landDry(b);
  tick(CC.confirmTicks + 2);
  assert.equal(rating(a), CC.startRating + 5);
  assert.equal(rating(b), CC.startRating - 20);
  assert.equal(profileOf(a).clutch.wins, 1);
  assert.equal(profileOf(b).clutch.losses, 1);
  assert.ok(a.msgs.some((m) => /\+5/.test(m)) && b.msgs.some((m) => /-20/.test(m)), "results with the change");
  assert.ok(a.titles.some((t) => /CLUTCH/.test(t)) && b.titles.some((t) => /SPLAT/.test(t)));
  // ---- late reports change nothing (no double result, no double pay)
  C.onClutchHurt(a, "fall");
  tick(10);
  assert.equal(rating(a), CC.startRating + 5);
  assert.equal(rating(b), CC.startRating - 20);
  // ---- return: lobby mode, movement back, Adventure, no bucket left, lanes reset
  const before = fills.length;
  tick(CC.returnDelayTicks + 5);
  for (const p of players) {
    assert.equal(drop(p), "lobby");
    assert.equal(p.perms[MOVE], true);
    assert.equal(p.gm, GameMode.Adventure);
    assert.ok(!inv(p).some((s) => s.includes("water_bucket")), "no bucket left");
    assert.ok(inv(p).length >= 5, "lobby hotbar given back");
  }
  assert.ok(fills.length - before >= 4, "lanes reset (water removed, platform back)");
  assert.equal(C.activeClutchMatches(), 0);
  assert.equal(C.clutchRunning(), false);
  // ---- no second match from the same players
  tick(CC.fillWaitSeconds * 20 + 40);
  assert.equal(drop(a), "lobby");
  assert.equal(rating(a), CC.startRating + 5);
});

test("disconnects: before the release = not rated; after = a miss; the rest still finish", () => {
  const c = fakePlayer("dc");
  const d = fakePlayer("dd");
  const e = fakePlayer("de");
  players = [c, d, e];
  for (const p of players) C.joinClutchQueue(p);
  tick(CC.fillWaitSeconds * 20 + 20);
  assert.equal(drop(c), "clutch");
  // c leaves during the countdown.
  players = [d, e];
  C.clutchPlayerGone(c.id);
  tick(CC.countdownSeconds * 20 + 5);
  assert.equal(d.perms[MOVE], true, "released without c");
  // d leaves after the release.
  players = [e];
  C.clutchPlayerGone(d.id);
  landInWater(e);
  tick(CC.confirmTicks + 2);
  assert.equal(profileOf(c).clutch, undefined, "c: never rated");
  assert.equal(rating(d), CC.startRating - 20, "d: leaving after the drop = miss");
  assert.equal(rating(e), CC.startRating + 5);
  tick(CC.returnDelayTicks + 5);
  assert.equal(drop(e), "lobby");
  assert.equal(C.clutchRunning(), false);
});

test("/spawn during the countdown = not rated; admin cancel (disabled) mid-drop = nobody rated, everyone home", () => {
  const f = fakePlayer("sf");
  const g = fakePlayer("sg");
  players = [f, g];
  C.joinClutchQueue(f);
  C.joinClutchQueue(g);
  tick(CC.fillWaitSeconds * 20 + 20);
  assert.equal(C.leaveClutch(f, "spawn"), true);
  assert.equal(drop(f), "lobby");
  assert.equal(f.perms[MOVE], true);
  assert.equal(f.gm, GameMode.Adventure);
  tick(CC.countdownSeconds * 20 + 5);
  assert.equal(g.perms[MOVE], true, "g still drops");
  updateSettings({ clutchEnabled: false });
  second();
  updateSettings({ clutchEnabled: true });
  tick(40);
  assert.equal(profileOf(f).clutch, undefined);
  assert.equal(profileOf(g).clutch, undefined, "cancelled: nothing paid");
  assert.equal(drop(g), "lobby");
  assert.equal(g.perms[MOVE], true);
  assert.ok(!inv(g).some((s) => s.includes("water_bucket")));
  assert.equal(C.clutchRunning(), false);
});

test("a match whose tick keeps throwing is aborted after 1 s: nobody rated, everyone back in the lobby", () => {
  const e1 = fakePlayer("e1");
  const e2 = fakePlayer("e2");
  players = [e1, e2];
  C.joinClutchQueue(e1);
  C.joinClutchQueue(e2);
  tick(CC.fillWaitSeconds * 20 + 20);
  tick(CC.countdownSeconds * 20 + 5);
  assert.equal(drop(e1), "clutch", "dropping");
  // A persistent fault: reading the player's state throws every tick.
  let broken = true;
  Object.defineProperty(e1, "isInWater", { configurable: true, get: () => (broken ? (() => { throw new Error("injected fault"); })() : false) });
  const warn = console.warn;
  const warnings = [];
  console.warn = (m) => warnings.push(String(m));
  try {
    tick(25);
  } finally {
    console.warn = warn;
    broken = false;
  }
  assert.ok(warnings.some((w) => /aborted after/.test(w)), "the abort is logged");
  assert.equal(C.activeClutchMatches(), 0, "match removed");
  second(); // the safety net, in case the cleanup could not return someone
  for (const p of [e1, e2]) {
    assert.equal(drop(p), "lobby");
    assert.equal(p.perms[MOVE], true);
    assert.equal(p.gm, GameMode.Adventure);
    assert.ok(!inv(p).some((x) => x.includes("water_bucket")), "no bucket left");
    assert.equal(profileOf(p).clutch, undefined, "aborted = not rated");
  }
  assert.equal(C.clutchRunning(), false);
});

test("disabled by an admin: queue and training refuse with a reason", () => {
  const h = fakePlayer("dh");
  players = [h];
  updateSettings({ clutchEnabled: false });
  C.joinClutchQueue(h);
  C.startTraining(h, 16);
  updateSettings({ clutchEnabled: true });
  assert.equal(C.clutchQueueSize(), 0);
  assert.equal(drop(h), "lobby");
  assert.ok(h.msgs.filter((m) => /disabled/.test(m)).length >= 2);
});

test("training: selectable height, quick reset, feedback, repeatable, NEVER changes the rating", () => {
  const t = fakePlayer("tt");
  players = [t];
  C.startTraining(t, 16);
  assert.equal(drop(t), "clutch");
  assert.deepEqual(inv(t), ["0:minecraft:water_bucketx1", "4:minecraft:compassx1", "6:minecraft:featherx1", "8:minecraft:red_dyex1"]);
  assert.equal(t.location.y, L.y + 17, "16 blocks above the pad");
  assert.equal(laneOf(t)?.tower, "T", "on the training tower");
  assert.equal(t.perms[MOVE], false);
  tick(CC.trainCountdownTicks + 2);
  assert.equal(t.perms[MOVE], true, "dropped");
  landInWater(t);
  tick(CC.confirmTicks + 2);
  const c = profileOf(t).clutch;
  assert.deepEqual(c.train, { a: 1, s: 1, best: 16 });
  assert.equal(c.rating, CC.startRating, "rating untouched");
  assert.equal(WCattempts(c), 0, "no rated attempt");
  // Quick reset: back up on its own.
  t.isInWater = false;
  tick(CC.trainResetTicks + 2);
  assert.equal(t.location.y, L.y + 17, "reset to the top");
  assert.equal(t.perms[MOVE], false);
  // Height change while training.
  C.startTraining(t, 32);
  assert.equal(t.location.y, L.y + 33);
  tick(CC.trainCountdownTicks + 2);
  C.onClutchHurt(t, "fall");
  landDry(t);
  tick(3);
  assert.deepEqual(profileOf(t).clutch.train, { a: 2, s: 1, best: 16 });
  assert.equal(profileOf(t).clutch.rating, CC.startRating);
  assert.equal(C.leaveClutch(t, "spawn"), true);
  assert.equal(drop(t), "lobby");
  assert.equal(t.perms[MOVE], true);
  assert.ok(!inv(t).some((s) => /water_bucket|feather/.test(s)));
});
const WCattempts = (c) => (c.wins ?? 0) + (c.losses ?? 0);

test("safety net: Water Clutch mode without a drop, or a dropper teleported out of the park, is returned", async () => {
  const s = fakePlayer("ss");
  players = [s];
  session(s).mode = "clutch"; // e.g. left over after a script error
  // V2.8: frozen by Water Clutch's own (owned) hold - a freeze somebody else
  // set (no hold of ours) is deliberately left alone (inputlock.js).
  const IL = await import("../packs/TierPVP_BP/scripts/inputlock.js");
  IL.holdInput(s, IL.OWNERS.clutch, { jump: true, reason: "test leftover" });
  assert.equal(s.perms[MOVE], false);
  second();
  assert.equal(drop(s), "lobby");
  assert.equal(s.perms[MOVE], true);
  const u = fakePlayer("su");
  players = [u];
  C.startTraining(u, 8);
  // Before the release the start position is enforced (pulled back) ...
  u.location = { x: L.x + 0.5, y: L.y + 1, z: L.z + 0.5 };
  tick(5);
  assert.equal(laneOf(u)?.tower, "T", "held on the start platform");
  // ... after it, something else teleporting them out of the park ends the drop.
  tick(CONFIG.clutch.trainCountdownTicks + 2);
  const lane = laneOf(u);
  assert.equal(lane?.tower, "T", "dropping in a training lane");
  u.location = { x: L.x + 0.5, y: L.y + 1, z: L.z + 0.5 }; // teleported to the main lobby by something else
  const before = fills.length;
  second();
  assert.equal(drop(u), "lobby");
  assert.equal(C.clutchRunning(), false);
  const reset = fills.slice(before);
  assert.ok(
    reset.some((f) => f.id === "minecraft:air" && f.a.x === L.x + lane.min.x && f.b.z === L.z + lane.max.z && f.a.y === L.y + 1),
    "their training lane is cleared (no stale water for the next trainee)"
  );
});

test("two matches at once on the two towers (8 players)", () => {
  const ps = Array.from({ length: 8 }, (_, i) => fakePlayer(`m${i}`));
  players = ps;
  for (const p of ps) C.joinClutchQueue(p);
  second();
  second();
  assert.equal(ps.filter((p) => drop(p) === "clutch").length, 8);
  assert.equal(new Set(ps.map((p) => laneOf(p)?.id)).size, 8, "8 different lanes");
  assert.equal(C.activeClutchMatches(), 2);
  tick(CC.countdownSeconds * 20 + 5);
  for (const p of ps) landInWater(p);
  tick(CC.confirmTicks + 2);
  for (const p of ps) assert.equal(rating(p), CC.startRating + 5);
  tick(CC.returnDelayTicks + 5);
  assert.ok(ps.every((p) => drop(p) === "lobby"));
  assert.equal(C.clutchRunning(), false);
});

// =============================================================================
//  Annex runtime (annex.js): lifts, secrets, a full parkour run - simulated
// =============================================================================
const before = loops.length;
await import("../packs/TierPVP_BP/scripts/annex.js");
const scan = loops.slice(before).find((l) => l.n === 4 && String(l.f).includes("liftAt")) ?? loops.find((l) => l.n === 4 && String(l.f).includes("liftAt"));
const { cosOf } = await import("../packs/TierPVP_BP/scripts/cosmetics.js");
const AL = await import("../packs/TierPVP_BP/scripts/annexlogic.js");
/** Advance 4 ticks and run the annex scan once (what the engine does every 4 ticks). */
function scan4(p, rel, onGround = true) {
  if (rel) p.location = { x: L.x + rel.x, y: L.y + rel.y, z: L.z + rel.z };
  p.isOnGround = onGround;
  system.currentTick += 4;
  scan.f();
}

test("annex: standing on the lift pad moves you to the Sky Deck (after a short stand), with a cooldown", () => {
  assert.ok(scan, "found the annex scan loop");
  const p = fakePlayer("lift1");
  players = [p];
  const up = AM.ANNEX_LIFTS.find((l) => l.id === "deckUp");
  const pad = { x: up.pad.x + 0.5, y: up.pad.dy + 1, z: up.pad.z + 0.5 };
  scan4(p, pad);
  assert.equal(p.location.y, L.y + 1, "not instantly");
  scan4(p, pad);
  assert.equal(p.location.y, L.y + up.to.y, "on the deck");
  assert.equal(p.location.x, L.x + up.to.x);
  // Arriving next to the down pad never bounces straight back.
  const down = AM.ANNEX_LIFTS.find((l) => l.id === "deckDown");
  const dpad = { x: down.pad.x + 0.5, y: down.pad.dy + 1, z: down.pad.z + 0.5 };
  scan4(p, dpad);
  scan4(p, dpad);
  assert.equal(p.location.y, L.y + down.pad.dy + 1, "cooldown after arriving");
  const tps = p.tps;
  for (let i = 0; i < 8 && p.tps === tps; i++) scan4(p, dpad);
  assert.equal(p.location.y, L.y + down.to.y, "then down again");
});

test("annex: secrets are found once each; all three unlock the Explorer title", () => {
  const p = fakePlayer("egg1");
  players = [p];
  for (const e of AM.ANNEX_EGGS) {
    scan4(p, { x: e.x1 + 0.5, y: e.dy1, z: e.z1 + 0.5 });
    scan4(p, { x: e.x1 + 0.5, y: e.dy1, z: e.z1 + 0.5 });
  }
  const prof = profileOf(p);
  assert.deepEqual([...prof.secret.eggs].sort(), ["library", "nest", "vault"]);
  assert.equal(p.msgs.filter((m) => /SECRET FOUND/.test(m)).length, 3, "one message per secret, never repeated");
  assert.ok(cosOf(prof).titles.includes("explorer"), "Explorer title unlocked");
});

test("annex: a full Easy parkour run through the scan loop records a time; walking away just stops a run", () => {
  const p = fakePlayer("pk1");
  players = [p];
  const r = AL.routeById("e");
  scan4(p, { x: r.start.x1 + 0.5, y: 1, z: r.start.z1 + 0.5 });
  scan4(p, { x: r.start.x1 + 0.5, y: 1, z: r.start.z1 + 0.5 });
  for (const st of r.steps) {
    scan4(p, { x: st.x + 0.5, y: st.dy + 2, z: st.z + 0.5 }, false); // mid-air
    scan4(p, { x: st.x + 0.5, y: st.dy + 1, z: st.z + 0.5 });
  }
  scan4(p, { x: r.finish.x1 + 0.5, y: r.finish.dy + 1, z: r.finish.z1 + 0.5 });
  const t = profileOf(p).pk?.e;
  assert.ok(Number.isInteger(t) && t > 0, `time recorded (${t})`);
  assert.ok(p.msgs.some((m) => /PARKOUR.*completed/.test(m)));
  assert.equal(session(p).pk, undefined, "run closed");
  // New run, reach a checkpoint, then walk off to the far side: no teleport back.
  scan4(p, { x: r.start.x1 + 0.5, y: 1, z: r.start.z1 + 0.5 });
  scan4(p, { x: r.start.x1 + 0.5, y: 1, z: r.start.z1 + 0.5 });
  for (const st of r.steps.slice(0, 3)) scan4(p, { x: st.x + 0.5, y: st.dy + 1, z: st.z + 0.5 });
  assert.ok(session(p).pk && session(p).pk.cp >= 0);
  const tps = p.tps;
  scan4(p, { x: -20.5, y: 1, z: 60.5 });
  assert.equal(session(p).pk, undefined);
  assert.equal(p.tps, tps, "not pulled back");
  // Into a Water Clutch drop: any run is dropped.
  scan4(p, { x: r.start.x1 + 0.5, y: 1, z: r.start.z1 + 0.5 });
  session(p).mode = "clutch";
  scan4(p, undefined);
  assert.equal(session(p).pk, undefined);
  session(p).mode = "lobby";
});
