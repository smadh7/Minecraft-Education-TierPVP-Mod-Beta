// V2.6 Victory Flash overhaul: limb animations (data, choreography, sync,
// resource-pack file) + runtime behaviour against a SIMULATED engine (fake
// tick queue, fake players / stand-in that record playAnimation, teleports and
// camera calls). This proves the wiring, timing and cleanup. It does NOT prove
// how the animations look in Minecraft Education - that needs a real test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { world, system } from "@minecraft/server";

// ---- simulated engine (before the add-on modules load) -----------------------
const queue = [];
let tick = 5000;
let runSeq = 0;
system.currentTick = tick;
system.runTimeout = (f, d = 1) => {
  const id = ++runSeq;
  queue.push({ id, at: tick + Math.max(1, d | 0), f });
  return id;
};
system.run = (f) => system.runTimeout(f, 1);
system.clearRun = (id) => {
  const i = queue.findIndex((q) => q.id === id);
  if (i >= 0) queue.splice(i, 1);
};
function advance(n) {
  const end = tick + n;
  for (;;) {
    queue.sort((a, b) => a.at - b.at || a.id - b.id);
    const q = queue[0];
    if (!q || q.at > end) break;
    queue.shift();
    tick = q.at;
    system.currentTick = tick;
    q.f();
  }
  tick = end;
  system.currentTick = tick;
}
let standins = [];
const fakeDim = {
  spawnParticle: () => {},
  spawnEntity: (_type, at) => {
    const e = mkEntity(`standin${++runSeq}`, at);
    standins.push(e);
    return e;
  },
  getBlock: () => undefined,
  getEntities: () => [],
  playSound: () => {},
  runCommand: () => ({ successCount: 0 }),
};
world.getDimension = () => fakeDim;
const players = [];
world.getAllPlayers = () => players;
let animThrows = false;

function mkEntity(id, at) {
  const e = {
    id,
    isValid: true,
    location: { ...at },
    moves: [],
    anims: [],
    teleport(pos, o = {}) {
      e.location = { ...pos };
      e.moves.push({ pos: { ...pos }, o, t: tick });
    },
    playAnimation(name, o) {
      if (animThrows) throw new Error("unknown animation");
      e.anims.push({ name, o, t: tick });
    },
    addTag: () => {},
    triggerEvent: () => {},
    remove: () => (e.isValid = false),
    addEffect: () => {},
    removeEffect: () => {},
  };
  return e;
}
function simPlayer(id, at, mode = "ffa", arenaId = "ffa_sim26") {
  const p = mkEntity(id, at);
  Object.assign(p, {
    name: `P${id}`,
    rot: { x: 3, y: 45 },
    titles: [],
    lock: [],
    cam: [],
    getRotation: () => ({ ...p.rot }),
    inputPermissions: { setPermissionCategory: (_c, on) => p.lock.push(on) },
    camera: { setCamera: () => p.cam.push({ k: "set", t: tick }), fade: () => p.cam.push({ k: "fade", t: tick }), clear: () => p.cam.push({ k: "clear", t: tick }) },
    onScreenDisplay: { setActionBar: () => {}, setTitle: (t) => p.titles.push(t) },
    getComponent: () => ({ currentValue: 20, effectiveMax: 20 }),
    sendMessage: () => {},
    playSound: () => {},
  });
  Object.assign(session(p), { mode, arenaId });
  players.push(p);
  return p;
}

const { CONFIG } = await import("../packs/TierPVP_BP/scripts/config.js");
const { FLASHES, FLASH_IDS, equipFlash, grantUnlocks } = await import("../packs/TierPVP_BP/scripts/cosmetics.js");
const FS = await import("../packs/TierPVP_BP/scripts/flashscript.js");
const FA = await import("../packs/TierPVP_BP/scripts/flashanims.js");
const FL = await import("../packs/TierPVP_BP/scripts/flash.js");
const { emitV24, victimHeld } = await import("../packs/TierPVP_BP/scripts/v24hooks.js");
const { session } = await import("../packs/TierPVP_BP/scripts/state.js");
const { profileOf } = await import("../packs/TierPVP_BP/scripts/data.js");
let sentHome = [];
FL.setFlashSendHome((p) => sentHome.push(p.id));

const K0 = { x: 2000.5, y: 120, z: 0.5 };
const A0 = { x: 2004.5, y: 120, z: 0.5 };
// V2.8: + "rightItem" (the held-item / wrist bone under the right arm, present on every humanoid model)
const BONES = new Set(["head", "body", "rightArm", "leftArm", "rightLeg", "leftLeg", "rightItem"]);

// =============================================================================
//  Data + choreography
// =============================================================================
test("animations: only the 6 shared humanoid bones, start and end at rest, sane angles", () => {
  for (const [key, a] of Object.entries(FA.FLASH_ANIMS)) {
    assert.ok(a.len > 0 && a.len <= 1.5, `${key}: length`);
    assert.ok(a.desc.length > 5, `${key}: described`);
    for (const [bone, track] of Object.entries(a.bones)) {
      assert.ok(BONES.has(bone), `${key}: bone ${bone}`);
      assert.deepEqual(track[0], [0, [0, 0, 0]], `${key}.${bone} starts at rest`);
      assert.deepEqual(track.at(-1), [a.len, [0, 0, 0]], `${key}.${bone} ends at rest (an aborted flash never leaves a pose)`);
      for (let i = 1; i < track.length; i++) assert.ok(track[i][0] > track[i - 1][0], `${key}.${bone}: times increase`);
      for (const [, r] of track) assert.ok(r.every((v) => Number.isFinite(v) && Math.abs(v) <= 180), `${key}.${bone}: angle`);
    }
  }
  assert.deepEqual(FA.FLASH_ANIMS.reset.bones, {}, "reset = empty pose");
});

test("resource pack: flash.animation.json is exactly what flashanims.js generates", () => {
  const file = JSON.parse(readFileSync(new URL("../packs/TierPVP_RP/animations/flash.animation.json", import.meta.url), "utf8"));
  assert.deepEqual(file, FA.animationFile());
  for (const key of Object.keys(FA.FLASH_ANIMS)) assert.ok(file.animations[FA.animId(key)], key);
  assert.ok(Object.keys(file.animations).every((id) => id.startsWith("animation.tpvp.flash.")));
});

test("every flash: killer AND actor have real limb animations, all different from the other flashes", () => {
  const sigs = new Set();
  const finales = new Set();
  for (const id of FLASH_IDS) {
    const tl = FS.flashTimeline(id);
    const anims = tl.filter((s) => s.k === "anim");
    const k = anims.filter((s) => s.who === "k");
    const a = anims.filter((s) => s.who === "a");
    assert.ok(k.length >= 2, `${id}: >= 2 killer animations`);
    assert.ok(a.length >= 2, `${id}: >= 2 victim animations`);
    assert.ok(new Set(a.map((s) => s.name)).size >= 2, `${id}: different victim reactions`);
    for (const s of anims) {
      const def = FA.FLASH_ANIMS[s.name];
      assert.ok(def, `${id}: ${s.name} exists`);
      assert.equal(def.who, s.who, `${id}: ${s.name} is a ${def.who} animation`);
      assert.ok(s.t < FLASHES[id].ticks - FS.END_FADE_LEAD, `${id}: ${s.name} starts before the end fade`);
    }
    sigs.add(JSON.stringify(anims.map((s) => s.name)));
    finales.add(k.at(-1).name);
    // The staged moves are still there (fallback when animations are refused).
    assert.ok(tl.some((s) => s.k === "killer" && ["dash", "glide", "hop"].includes(s.op)), `${id}: killer moves`);
    assert.ok(tl.some((s) => s.k === "actor"), `${id}: actor moves`);
  }
  assert.equal(sigs.size, FLASH_IDS.length, "8 different choreographies");
  assert.equal(finales.size, FLASH_IDS.length, "8 different finales");
});

test("sync: every strike's contact frame meets a victim reaction (starting then, or already playing)", () => {
  for (const id of FLASH_IDS) {
    const tl = FS.flashTimeline(id);
    const actorAnims = tl.filter((s) => s.k === "anim" && s.who === "a");
    for (const s of tl.filter((x) => x.k === "anim" && x.who === "k" && FS.STRIKES[x.name] !== undefined)) {
      const contact = s.t + FS.STRIKES[s.name] * 20;
      const starts = actorAnims.some((a) => Math.abs(a.t - contact) <= 1.5);
      const playing = actorAnims.some((a) => a.t <= contact && a.t + FA.animTicks(a.name) >= contact);
      assert.ok(starts || playing, `${id}: ${s.name} at ${s.t} (contact ${contact.toFixed(1)}) has no victim reaction`);
    }
    // the contact frame of each strike really is a keyframe of that animation
    for (const [name, sec] of Object.entries(FS.STRIKES)) {
      const times = Object.values(FA.FLASH_ANIMS[name].bones).flatMap((t) => t.map((k) => k[0]));
      assert.ok(times.includes(sec), `${name}: contact ${sec}s is a keyframe`);
    }
  }
});

test("ending: one standard fade, black on the tick everyone is put back; camera released inside it", () => {
  for (const id of FLASH_IDS) {
    const ticks = FLASHES[id].ticks;
    const fades = FS.flashTimeline(id).filter((s) => s.k === "fade");
    const end = fades.at(-1);
    assert.equal(end.t, ticks - FS.END_FADE_LEAD, `${id}: end fade`);
    const blackFrom = end.t + end.in * 20;
    const blackTo = blackFrom + end.hold * 20;
    assert.ok(blackFrom <= ticks && ticks + FL.END_CAMERA_DELAY <= blackTo + 1e-9, `${id}: restore + camera release happen while black (${blackFrom}-${blackTo})`);
    for (const f of fades.slice(0, -1)) assert.ok(f.t + (f.in + f.hold + f.out) * 20 <= end.t, `${id}: fade at ${f.t} is over before the ending (no double closing fade)`);
  }
});

// =============================================================================
//  Runtime (simulated ticks)
// =============================================================================
function setupKill(flashId, opts = {}) {
  const k = simPlayer(`k_${flashId}_${++runSeq}`, K0);
  const v = simPlayer(`v_${flashId}_${runSeq}`, A0);
  grantUnlocks(profileOf(k), { flashes: [flashId] });
  equipFlash(profileOf(k), flashId);
  if (!opts.realVictim) profileOf(v).settings = { ...(profileOf(v).settings ?? {}), watchFlashes: false };
  emitV24({ type: "kill", killer: k, victim: v, mode: "ffa", farm: 1, where: A0 });
  if (opts.realVictim) {
    Object.assign(session(v), { mode: "lobby", arenaId: undefined }); // (combat.js entityDie)
    assert.equal(victimHeld(v), true);
  }
  return { k, v };
}

test("runtime: all 8 flashes play limb animations on the killer and the actor, in order, then reset", () => {
  for (const id of FLASH_IDS) {
    standins = [];
    const { k } = setupKill(id);
    assert.equal(FL.tryStart(k), true, id);
    const st = standins[0];
    assert.ok(st, `${id}: stand-in`);
    advance(FLASHES[id].ticks + 10);
    const want = FS.flashTimeline(id).filter((s) => s.k === "anim");
    const kNames = k.anims.map((x) => x.name);
    for (const w of want.filter((s) => s.who === "k")) assert.ok(kNames.includes(FA.animId(w.name)), `${id}: killer played ${w.name}`);
    const aNames = st.anims.map((x) => x.name);
    for (const w of want.filter((s) => s.who === "a")) assert.ok(aNames.includes(FA.animId(w.name)), `${id}: actor played ${w.name}`);
    assert.ok(k.anims.every((x) => x.o.controller === FA.ANIM_CONTROLLER), "one controller");
    assert.equal(k.anims.at(-1).name, FA.animId("reset"), `${id}: killer back in the normal pose`);
    assert.deepEqual(k.location, K0, `${id}: killer back on the exact spot`);
    assert.deepEqual(k.moves.at(-1).o.rotation, { x: 3, y: 45 }, `${id}: and rotation`);
    assert.equal(k.lock.at(-1), true, `${id}: can move again`);
    assert.equal(st.isValid, false, `${id}: stand-in removed`);
    assert.equal(FL.flashState().running, 0);
    assert.equal(FL.flashState().busyPlayers, 0);
  }
});

test("runtime: animation timing follows the timeline (tick-exact in the simulation)", () => {
  standins = [];
  const { k } = setupKill("four_black");
  const t0 = tick;
  FL.tryStart(k);
  advance(FLASHES.four_black.ticks + 5);
  const want = FS.flashTimeline("four_black").filter((s) => s.k === "anim" && s.who === "k");
  for (const w of want) assert.ok(k.anims.some((x) => x.name === FA.animId(w.name) && x.t === t0 + w.t), `${w.name} at +${w.t}`);
});

test("runtime: normal end releases the camera a few ticks later (under the black fade); an abort releases it at once", () => {
  standins = [];
  let { k } = setupKill("spark");
  const t0 = tick;
  FL.tryStart(k);
  advance(FLASHES.spark.ticks);
  assert.equal(k.cam.filter((c) => c.k === "clear" && c.t > t0).length, 0, "not yet: still black");
  advance(FL.END_CAMERA_DELAY);
  assert.ok(k.cam.some((c) => c.k === "clear" && c.t === t0 + FLASHES.spark.ticks + FL.END_CAMERA_DELAY), "released under the fade");
  // Abort: the killer dies mid-flash -> immediate release + reset pose.
  ({ k } = setupKill("clash"));
  FL.tryStart(k);
  advance(30);
  const before = k.cam.length;
  FL.flashAbortFor(k.id);
  assert.ok(k.cam.slice(before).some((c) => c.k === "clear" && c.t === tick), "camera released immediately");
  assert.equal(k.anims.at(-1).name, FA.animId("reset"));
  assert.equal(k.lock.at(-1), true);
  const n = k.anims.length;
  advance(100);
  assert.equal(k.anims.length, n, "no animation after the abort");
});

test("runtime: if the engine refuses animations the scene still plays and restores (one warning only)", () => {
  standins = [];
  const warns = [];
  const ow = console.warn;
  console.warn = (m) => warns.push(String(m));
  animThrows = true;
  try {
    const { k } = setupKill("collapse");
    FL.tryStart(k);
    advance(FLASHES.collapse.ticks + 5);
    assert.ok(k.moves.length >= 3, "staged moves still ran");
    assert.deepEqual(k.location, K0);
    assert.equal(k.lock.at(-1), true);
    assert.equal(FL.flashState().running, 0);
  } finally {
    animThrows = false;
    console.warn = ow;
  }
  assert.ok(warns.filter((w) => /flash animation not played/.test(w)).length <= 1, "no log spam");
});

test("runtime: the real victim acts with limb animations; one who leaves mid-flash is let go (no yank back, no lobby kick)", () => {
  standins = [];
  const { k, v } = setupKill("ratio", { realVictim: true });
  FL.tryStart(k);
  assert.equal(standins.length, 0, "the real victim plays the part");
  advance(12);
  assert.ok(v.anims.some((x) => x.name === FA.animId("a_surprised")), "victim animated");
  // The victim joins FFA mid-flash (a command / menu).
  Object.assign(session(v), { mode: "ffa", arenaId: "ffa_other" });
  v.location = { x: 9000, y: 100, z: 9000 };
  const moves = v.moves.length;
  sentHome = [];
  advance(FLASHES.ratio.ticks);
  assert.equal(v.moves.length, moves, "never teleported back to the scene");
  assert.ok(!sentHome.includes(v.id), "not sent to the lobby out of their new game");
  assert.equal(v.lock.at(-1), true, "can move");
  assert.deepEqual(k.location, K0, "killer still restored");
  assert.equal(FL.flashState().running, 0);
  assert.equal(FL.flashState().busyPlayers, 0);
});

test("runtime: a victim who stays is sent home at the end as before", () => {
  standins = [];
  const { k, v } = setupKill("domain", { realVictim: true });
  FL.tryStart(k);
  sentHome = [];
  advance(FLASHES.domain.ticks + 2);
  assert.ok(sentHome.includes(v.id));
  assert.equal(v.anims.at(-1).name, FA.animId("reset"), "victim back in the normal pose");
});

test("source: flash animations use the stable playAnimation only (no experimental APIs, no commands)", () => {
  const src = readFileSync(new URL("../packs/TierPVP_BP/scripts/flash.js", import.meta.url), "utf8");
  assert.match(src, /\.playAnimation\(animId\(name\)/);
  assert.ok(!/playanimation/.test(src), "no /playanimation command strings");
  const manifest = JSON.parse(readFileSync(new URL("../packs/TierPVP_BP/manifest.json", import.meta.url), "utf8"));
  assert.ok(manifest.dependencies.every((d) => !String(d.version).includes("beta")), "stable modules only");
});
