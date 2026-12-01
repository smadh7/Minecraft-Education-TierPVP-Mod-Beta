// V2.10 Victory Flash: full-screen effect frames (resource-pack HUD overlay),
// hidden HUD, intensity setting and the per-player SKIP. Simulated engine with
// a real tick queue - the LOOK and the input handling MUST still be checked in
// Minecraft Education (docs/VICTORY_FLASH_RESEARCH.md, in-game test list).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { world, system } from "@minecraft/server";

// ---- simulated engine (before the add-on modules load) -----------------------
const handlers = {};
const capture = (scope) => new Proxy({}, { get: (_t, name) => ({ subscribe: (f) => ((handlers[`${scope}.${String(name)}`] ??= []).push(f), f), unsubscribe: () => {} }) });
world.beforeEvents = capture("before");
world.afterEvents = capture("after");
const store = new Map();
world.getDynamicProperty = (k) => store.get(k);
world.setDynamicProperty = (k, v) => (v === undefined ? store.delete(k) : store.set(k, v));

const queue = [];
let tick = 9000;
let runSeq = 0;
system.currentTick = tick;
system.runTimeout = (f, d = 1) => {
  const id = ++runSeq;
  queue.push({ id, at: tick + Math.max(1, d | 0), f });
  return id;
};
system.run = (f) => system.runTimeout(f, 1);
system.runInterval = () => 0; // housekeeping intervals are called directly where needed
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
world.getPlayers = () => players;

function mkEntity(id, at) {
  const e = {
    id,
    isValid: true,
    location: { ...at },
    moves: [],
    anims: [],
    nameTag: "",
    teleport(pos, o = {}) {
      e.location = { ...pos };
      e.moves.push({ pos: { ...pos }, o, t: tick });
    },
    tryTeleport(pos, o = {}) {
      e.teleport(pos, o);
      return true;
    },
    playAnimation(name, o) {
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
function simPlayer(id, at, mode = "ffa", arenaId = "ffa_sim210", input = "KeyboardAndMouse") {
  const p = mkEntity(id, at);
  Object.assign(p, {
    name: `P${id}`,
    typeId: "minecraft:player",
    rot: { x: 3, y: 45 },
    titles: [],
    hud: [],
    bar: [],
    lock: [],
    cam: [],
    getRotation: () => ({ ...p.rot }),
    inputPermissions: { setPermissionCategory: (_c, on) => p.lock.push(on) },
    inputInfo: { lastInputModeUsed: input },
    camera: { setCamera: () => p.cam.push({ k: "set", t: tick }), fade: () => p.cam.push({ k: "fade", t: tick }), clear: () => p.cam.push({ k: "clear", t: tick }) },
    onScreenDisplay: {
      setActionBar: (t) => p.bar.push(t),
      setTitle: (t) => p.titles.push({ t, at: tick }),
      setHudVisibility: (vis, els) => p.hud.push({ vis, els: [...els], t: tick }),
    },
    getComponent: () => ({ currentValue: 20, effectiveMax: 20 }),
    sendMessage: () => {},
    playSound: () => {},
    runCommand: () => ({ successCount: 1 }),
  });
  Object.assign(session(p), { mode, arenaId });
  players.push(p);
  return p;
}
function press(p, button = "Jump") {
  for (const f of handlers["after.playerButtonInput"] ?? []) f({ player: p, button, newButtonState: "Pressed" });
}

const { CONFIG } = await import("../packs/TierPVP_BP/scripts/config.js");
const { FLASHES, FLASH_IDS, equipFlash, grantUnlocks } = await import("../packs/TierPVP_BP/scripts/cosmetics.js");
const FX = await import("../packs/TierPVP_BP/scripts/flashfx.js");
const POL = await import("../packs/TierPVP_BP/scripts/cutscenepolicy.js");
const FL = await import("../packs/TierPVP_BP/scripts/flash.js");
const IL = await import("../packs/TierPVP_BP/scripts/inputlock.js");
const { emitV24, victimHeld } = await import("../packs/TierPVP_BP/scripts/v24hooks.js");
const { session } = await import("../packs/TierPVP_BP/scripts/state.js");
const { profileOf } = await import("../packs/TierPVP_BP/scripts/data.js");
const { buildHud } = await import("../tools/gen-flash-hud.mjs");
let sentHome = [];
FL.setFlashSendHome((p) => sentHome.push(p.id));

const R = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const src = (f) => R(`packs/TierPVP_BP/scripts/${f}`);
let base = 3000;
function setupKill(flashId, opts = {}) {
  base += 100;
  const K0 = { x: base + 0.5, y: 120, z: 0.5 };
  const A0 = { x: base + 4.5, y: 120, z: 0.5 };
  const k = simPlayer(`k_${flashId}_${++runSeq}`, K0, "ffa", opts.arena ?? `ffa_${base}`);
  const v = simPlayer(`v_${flashId}_${runSeq}`, A0, "ffa", opts.arena ?? `ffa_${base}`, opts.input);
  grantUnlocks(profileOf(k), { flashes: [flashId] });
  equipFlash(profileOf(k), flashId);
  if (opts.kFx) profileOf(k).settings = { ...(profileOf(k).settings ?? {}), flashFx: opts.kFx };
  if (opts.vFx) profileOf(v).settings = { ...(profileOf(v).settings ?? {}), flashFx: opts.vFx };
  if (!opts.realVictim) profileOf(v).settings = { ...(profileOf(v).settings ?? {}), watchFlashes: false };
  emitV24({ type: "kill", killer: k, victim: v, mode: "ffa", farm: 1, where: A0 });
  if (opts.realVictim) {
    Object.assign(session(v), { mode: "lobby", arenaId: undefined }); // (combat.js entityDie)
    assert.equal(victimHeld(v), true);
  }
  return { k, v, K0, A0 };
}
const fxTitles = (p) => p.titles.filter((x) => x.t.startsWith(FX.FX_MARK));
const hidden = (p) => p.hud.filter((h) => h.vis === 0).length;
const resets = (p) => p.hud.filter((h) => h.vis === 1).length;

// =============================================================================
//  Storyboard (pure)
// =============================================================================
test("storyboard: every flash gets transition, impact, neon sweep, silhouette, shards and finish - in order, no overlaps", () => {
  for (const id of FLASH_IDS) {
    const T = FLASHES[id].ticks;
    const segs = FX.fxSegments(id, T);
    const names = segs.map((s) => s.frame);
    for (const n of ["impact", "neon_a", "neon_b", "neon_c", "silhouette", "shard_a", "finish"]) assert.ok(names.includes(n), `${id}: ${n}`);
    for (let i = 0; i < segs.length; i++) {
      assert.ok(segs[i].dur >= 2, `${id}: frames last >= 2 ticks`);
      if (i) assert.ok(segs[i].t >= segs[i - 1].t + segs[i - 1].dur, `${id}: no overlap`);
    }
    assert.ok(segs.at(-1).t + segs.at(-1).dur <= FX.fxEndTick(T), `${id}: over before the end fade is black`);
    assert.ok(names.indexOf("neon_a") > names.indexOf("impact") && names.indexOf("finish") === names.length - 1, `${id}: order`);
    // the first impact frame lands on the flash's first hit
    assert.equal(segs.find((s) => s.frame === "impact").t, FX.FX_CUES[id].hit, `${id}: synced to the hit`);
    assert.ok(FX.fxUpdates(id, T).length <= 24, `${id}: a handful of title updates, no per-tick loop`);
  }
});

test("photosensitivity: at most 3 high-contrast frames in any 1 s window; soft and off have none", () => {
  for (const id of FLASH_IDS) {
    const T = FLASHES[id].ticks;
    const on = FX.flashOnsets(id, T, "full");
    for (const t of on) assert.ok(on.filter((x) => x >= t && x < t + 20).length <= 3, `${id}: <= 3 per second`);
    assert.deepEqual(FX.flashOnsets(id, T, "soft"), [], `${id}: soft has no impact / silhouette frames`);
    assert.deepEqual(FX.flashOnsets(id, T, "off"), []);
  }
  // no full-white frame anywhere (impact frames keep the centre clear)
  assert.ok(Object.values(FX.FX_FRAMES).every((f) => f.alpha <= 1));
});

test("titles: frame tokens are unique, SKIP only after the grace, the last update clears everything", () => {
  const codes = Object.values(FX.FX_FRAMES).map((f) => f.code);
  assert.equal(new Set(codes).size, codes.length);
  assert.ok(!codes.includes("j") && !codes.includes("u"), "bars / skip tokens can't look like a frame");
  for (const id of FLASH_IDS) {
    const ups = FX.fxUpdates(id, FLASHES[id].ticks);
    assert.equal(ups.at(-1).end, true);
    assert.equal(FX.fxTitle(ups.at(-1), "full", "x"), FX.FX_CLEAR);
    for (const u of ups) {
      assert.equal(u.skip, u.t >= FX.SKIP_GRACE && !u.end, `${id}@${u.t}`);
      const full = FX.fxTitle(u, "full", "SKIPTXT");
      const fr = FX.frameFor(u.frame, "full");
      for (const [name, f] of Object.entries(FX.FX_FRAMES)) assert.equal(full.includes(`${FX.FX_MARK}§${f.code}`), name === fr, `${id}@${u.t} ${name}`);
      const off = FX.fxTitle(u, "off", "SKIPTXT");
      assert.ok(!off.includes(FX.FX_BARS) && Object.values(FX.FX_FRAMES).every((f) => !off.includes(`${FX.FX_MARK}§${f.code}`)), "off: no overlay");
      assert.equal(off.includes("SKIPTXT"), u.skip, "off: SKIP label still shown");
    }
  }
  assert.match(FX.skipText("KeyboardAndMouse"), /SPACE.*SHIFT.*SKIP/);
  assert.match(FX.skipText("Touch"), /JUMP.*SNEAK.*SKIP/);
  assert.match(FX.skipText(undefined), /JUMP.*SNEAK.*SKIP/);
  assert.equal(FX.fxIntensity({ settings: {} }), "full");
  assert.equal(FX.fxIntensity({ settings: { flashFx: "bogus" } }), "full");
  assert.deepEqual(["full", "soft", "off"].map(FX.nextIntensity), ["soft", "off", "full"]);
});

test("resource pack: hud_screen.json is exactly what flashfx.js generates; textures exist; vanilla title hidden; bottom SKIP label", () => {
  const hud = JSON.parse(R("packs/TierPVP_RP/ui/hud_screen.json"));
  assert.deepEqual(buildHud(hud), hud, "generator is idempotent and the file is up to date");
  assert.deepEqual(hud.tpvp_flash_fx, FX.hudFxElement());
  assert.match(hud.hud_title_text.bindings[1].source_property_name, /§j§f§u/);
  assert.match(hud.hud_title_text.bindings[1].source_property_name, /§j§f§p/, "V2.4.1 prompt still hidden");
  assert.match(hud.hud_title_text.bindings[1].source_property_name, /§j§t§q/, "quest tracker still hidden");
  assert.ok(hud.root_panel.modifications[0].value.some((v) => "tpvp_flash_fx@hud.tpvp_flash_fx" in v));
  for (const k of ["tpvp_quest_tracker", "tpvp_flash_prompt"]) assert.ok(hud[k], `${k} untouched`);
  const tex = new Set(["solid_black", ...Object.values(FX.FX_FRAMES).map((f) => f.tex)]);
  for (const t of tex) assert.ok(existsSync(new URL(`../packs/TierPVP_RP/textures/tpvp_fx/${t}.png`, import.meta.url)), t);
  const skip = hud.tpvp_flash_fx.controls.find((c) => c.tpvp_fx_skip).tpvp_fx_skip;
  assert.equal(skip.anchor_from, "bottom_middle", "SKIP at the bottom");
  assert.ok(!FL.FLASH_HIDDEN_HUD.includes(3), "touch controls stay visible (touch JUMP / SNEAK = SKIP)");
});

test("policy: only the Victory Flash is skippable; cutscenes (incl. future exclusive ones) never are", () => {
  assert.equal(POL.isSkippable(POL.VICTORY_FLASH), true);
  for (const k of [...POL.NEVER_SKIPPABLE, "exclusive_cutscene", undefined, "", "VICTORY_FLASH"]) assert.equal(POL.isSkippable(k), false, String(k));
  // the cutscene systems are untouched: no skip import, no button handler
  for (const f of ["rankfx.js", "events.js"]) {
    const s = src(f);
    assert.doesNotMatch(s, /skipFlash|cutscenepolicy|flashfx|playerButtonInput/, f);
  }
  assert.match(src("flash.js"), /isSkippable\(run\.kind\)/);
  assert.match(src("flash.js"), /inCutscene\(player\) \|\| hasHold\(id, OWNERS\.cosmic\)/);
  assert.match(src("commands.js"), /def\("skip"/);
});

// =============================================================================
//  Runtime
// =============================================================================
test("neither skips: overlay frames + bars + SKIP label, HUD hidden then restored, everything cleared at the end", () => {
  const { k, v, K0 } = setupKill("spark", { realVictim: true, input: "Touch" });
  FL.tryStart(k);
  advance(5);
  assert.equal(hidden(k), 1, "killer HUD hidden");
  assert.equal(hidden(v), 1, "victim HUD hidden");
  advance(FLASHES.spark.ticks + 5);
  for (const p of [k, v]) {
    const ts = fxTitles(p);
    assert.ok(ts.some((x) => x.t.includes(`${FX.FX_MARK}§${FX.FX_FRAMES.impact.code}`)), "impact frame shown");
    assert.ok(ts.some((x) => x.t.includes(`${FX.FX_MARK}§${FX.FX_FRAMES.finish.code}`)), "finish frame shown");
    assert.ok(ts.some((x) => x.t.includes(FX.FX_SKIP)), "SKIP label shown");
    assert.equal(ts.at(-1).t, FX.FX_CLEAR, "overlay cleared");
    assert.equal(resets(p), 1, "HUD restored once");
    assert.equal(p.lock.at(-1), true);
  }
  assert.ok(fxTitles(v).some((x) => /Tap §fJUMP/.test(x.t)), "touch hint for a touch player");
  assert.ok(!fxTitles(k).some((x) => x.t.includes(FX.FX_SKIP) && x.at < tick - FLASHES.spark.ticks - 10 + FX.SKIP_GRACE), "no SKIP during the grace");
  assert.deepEqual(k.location, K0);
  assert.ok(sentHome.includes(v.id));
  assert.equal(FL.flashState().running, 0);
  assert.equal(FL.flashState().fx, 0);
  assert.equal(FL.flashState().hudHidden, 0, "HUD journal empty");
});

test("press inside the grace (the SNEAK that started it, a held jump) never skips", () => {
  const { k } = setupKill("ratio");
  FL.tryStart(k);
  press(k, "Sneak");
  press(k, "Jump");
  advance(FX.SKIP_GRACE - 2);
  press(k, "Jump");
  assert.equal(FL.inFlash(k.id), true, "still playing");
  assert.equal(FL.flashState().running, 1);
  advance(FLASHES.ratio.ticks + 5);
  assert.equal(FL.flashState().running, 0);
});

test("killer skips: only the killer is released (camera, input, HUD, overlay, spot); the victim keeps watching to the end", () => {
  sentHome = [];
  const { k, v, K0 } = setupKill("train_choke", { realVictim: true });
  FL.tryStart(k);
  advance(20); // the killer has been moved by the scene by now
  const vt = fxTitles(v).length;
  press(k, "Jump");
  assert.equal(FL.inFlash(k.id), false, "killer can fight / be hit again");
  assert.equal(FL.inFlash(v.id), true, "victim still in the scene");
  assert.equal(k.lock.at(-1), true, "killer input back");
  assert.deepEqual(k.location, K0, "killer back on their spot");
  assert.equal(fxTitles(k).at(-1).t, FX.FX_CLEAR, "killer overlay cleared at once");
  assert.equal(resets(k), 1, "killer HUD back");
  advance(FL.END_CAMERA_DELAY);
  assert.ok(k.cam.some((c) => c.k === "clear"), "killer camera released under a short fade");
  const kTitles = k.titles.length;
  const kMoves = k.moves.length;
  advance(FLASHES.train_choke.ticks);
  assert.equal(k.titles.length, kTitles, "no more frames for the killer");
  assert.equal(k.moves.length, kMoves, "the scene never moves the killer again");
  assert.ok(fxTitles(v).length > vt + 3, "victim kept getting frames");
  assert.equal(fxTitles(v).at(-1).t, FX.FX_CLEAR);
  assert.ok(sentHome.includes(v.id), "victim sent home at the normal end");
  assert.ok(!sentHome.includes(k.id));
  assert.equal(FL.flashState().running, 0);
  assert.equal(FL.flashState().busyPlayers, 0);
  assert.equal(FL.flashState().hudHidden, 0);
});

test("victim skips: the victim goes home at once; the killer's scene goes on with a stand-in", () => {
  sentHome = [];
  standins = [];
  const { k, v } = setupKill("domain", { realVictim: true });
  FL.tryStart(k);
  advance(25);
  press(v, "Sneak");
  assert.ok(sentHome.includes(v.id), "victim sent home now");
  assert.equal(FL.inFlash(v.id), false);
  assert.equal(v.lock.at(-1), true);
  assert.equal(fxTitles(v).at(-1).t, FX.FX_CLEAR);
  assert.equal(standins.length, 1, "stand-in takes over the part");
  assert.equal(FL.inFlash(k.id), true, "killer still watching");
  const vTitles = v.titles.length;
  advance(FLASHES.domain.ticks);
  assert.equal(v.titles.length, vTitles, "no frames for the victim after skipping");
  assert.equal(fxTitles(k).at(-1).t, FX.FX_CLEAR);
  assert.equal(standins[0].isValid, false, "stand-in removed at the end");
  assert.equal(FL.flashState().running, 0);
  assert.equal(sentHome.filter((x) => x === v.id).length, 1, "sent home exactly once");
});

test("both skip: the flash ends at once and cleans up (stand-in, props, flags)", () => {
  standins = [];
  const { k, v } = setupKill("train_choke", { realVictim: true });
  FL.tryStart(k);
  advance(30);
  press(v, "Jump");
  assert.equal(FL.flashState().running, 1);
  press(k, "Jump");
  assert.equal(FL.flashState().running, 0, "no viewer left -> ended");
  assert.equal(FL.flashState().busyPlayers, 0);
  assert.ok(standins.every((s) => !s.isValid), "stand-in gone");
  press(k, "Jump"); // a late press does nothing
  advance(100);
  assert.equal(FL.flashState().fx, 0);
});

test("killer alone (victim not watching) skips: the whole flash ends; a second press / command does nothing", () => {
  standins = [];
  const { k } = setupKill("blitz");
  FL.tryStart(k);
  advance(15);
  assert.equal(FL.skipFlash(k), true, "/tpvp:skip path");
  assert.equal(FL.flashState().running, 0);
  assert.equal(FL.skipFlash(k), false);
  assert.ok(standins.every((s) => !s.isValid));
});

test("disconnect / death mid-sequence: victim leaves -> ends cleanly as before; killer who skipped then dies -> victim keeps watching", () => {
  let { k, v } = setupKill("collapse", { realVictim: true });
  FL.tryStart(k);
  advance(20);
  players.splice(players.indexOf(v), 1);
  for (const f of handlers["after.playerLeave"] ?? []) f({ playerId: v.id });
  assert.equal(FL.flashState().running, 0, "V2.4.1 behaviour kept: the flash ends");
  assert.equal(FL.flashState().busyPlayers, 0);
  assert.equal(fxTitles(k).at(-1).t, FX.FX_CLEAR, "killer overlay cleared");
  assert.equal(resets(k), 1, "killer HUD back");
  assert.equal(k.lock.at(-1), true);
  ({ k, v } = setupKill("four_black", { realVictim: true }));
  FL.tryStart(k);
  advance(20);
  press(k, "Jump");
  for (const f of handlers["after.entityDie"] ?? []) f({ deadEntity: k });
  FL.flashAbortFor(k.id); // (also a leave)
  assert.equal(FL.inFlash(v.id), true, "the victim's viewing is not cut by the killer's later death");
  advance(FLASHES.four_black.ticks);
  assert.equal(FL.flashState().running, 0);
  // killer dies WITHOUT skipping -> flash ends for both (V2.4 behaviour)
  ({ k, v } = setupKill("clash", { realVictim: true }));
  FL.tryStart(k);
  advance(20);
  FL.flashAbortFor(k.id);
  assert.equal(FL.flashState().running, 0);
  assert.equal(fxTitles(v).at(-1).t, FX.FX_CLEAR, "victim overlay cleared on abort");
  assert.equal(resets(v), 1);
});

test("join mid-sequence: a newcomer is untouched; a player whose HUD was hidden when the world restarted gets it back", () => {
  const { k } = setupKill("spark");
  FL.tryStart(k);
  advance(15);
  const n = simPlayer("newcomer", { x: 0, y: 64, z: 0 }, "lobby", undefined);
  FL.flashJoinCleanup(n);
  assert.equal(n.hud.length, 0, "no HUD call for a player the flash never touched");
  assert.equal(fxTitles(n).length, 0);
  FL.flashJoinCleanup(k); // participant: ignored while busy
  assert.equal(FL.inFlash(k.id), true);
  advance(FLASHES.spark.ticks);
  // restart mid-flash: the journal says p's HUD is hidden -> put back on join
  store.set("tpvp:flashhud", JSON.stringify(["ghost"]));
  const g = simPlayer("ghost", { x: 0, y: 64, z: 0 }, "lobby", undefined);
  // (the journal is cached; a fresh boot reads it - simulate by asking the module after a reload-equivalent)
  FL._reloadHudJournalForTest();
  FL.flashJoinCleanup(g);
  assert.equal(resets(g), 1, "HUD reset after the restart");
  assert.equal(store.has("tpvp:flashhud"), false, "journal cleaned");
});

test("two arenas flashing at once: a skip in one never touches the other", () => {
  const a = setupKill("ratio", { realVictim: true, arena: "ffa_A" });
  const b = setupKill("domain", { realVictim: true, arena: "ffa_B" });
  FL.tryStart(a.k);
  FL.tryStart(b.k);
  assert.equal(FL.flashState().running, 2);
  advance(15);
  press(a.k, "Jump");
  press(a.v, "Jump");
  assert.equal(FL.flashState().running, 1);
  assert.equal(FL.inFlash(b.k.id), true, "other arena: killer still playing");
  assert.equal(FL.inFlash(b.v.id), true, "other arena: victim still playing");
  const bt = fxTitles(b.k).length;
  advance(30);
  assert.ok(fxTitles(b.k).length > bt);
  advance(100);
  assert.equal(FL.flashState().running, 0);
});

test("next activity: after a skip the killer is a normal player at once (hittable, can earn a new flash)", () => {
  const { k } = setupKill("spark", { realVictim: true });
  FL.tryStart(k);
  advance(12);
  press(k, "Jump");
  assert.equal(FL.inFlash(k.id), false, "combat.js sees no flash protection");
  assert.equal(session(k).flashUntil, undefined);
  assert.equal(IL.hasHold(k.id, IL.OWNERS.flash), false, "flash input hold released");
  advance(80);
  // a new legit kill opens a new window and plays
  const v2 = simPlayer("v_next", { x: k.location.x + 4, y: 120, z: k.location.z }, "ffa", session(k).arenaId);
  profileOf(v2).settings = { watchFlashes: false };
  emitV24({ type: "kill", killer: k, victim: v2, mode: "ffa", farm: 1, where: v2.location });
  assert.equal(FL.tryStart(k), true);
  advance(80);
  assert.equal(FL.flashState().running, 0);
});

test("cutscenes are never skipped: a press during a Cosmic scene / with no flash does nothing", () => {
  const p = simPlayer("cos", { x: 0, y: 64, z: 0 }, "ffa", "ffa_cos");
  IL.holdInput(p, IL.OWNERS.cosmic, { camera: true, ticks: 200 });
  press(p, "Jump");
  press(p, "Sneak");
  assert.equal(p.cam.length, 0, "camera untouched");
  assert.equal(IL.hasHold(p.id, IL.OWNERS.cosmic), true, "cutscene hold untouched");
  assert.equal(FL.skipFlash(p), false);
  IL.releaseInput(p, IL.OWNERS.cosmic);
  // a flash participant who is ALSO inside a Cosmic scene: the press is refused
  const { k } = setupKill("spark");
  FL.tryStart(k);
  advance(12);
  IL.holdInput(k, IL.OWNERS.cosmic, { camera: true, ticks: 200 });
  press(k, "Jump");
  assert.equal(FL.inFlash(k.id), true, "not skipped while another cinematic owns the screen");
  IL.releaseInput(k, IL.OWNERS.cosmic);
  advance(80);
});

test("intensity: off = no overlay and no HUD change (SKIP label only); soft = gentle frames only; victims who disabled flashes see nothing", () => {
  const { k, v } = setupKill("four_black", { realVictim: true, kFx: "off", vFx: "soft" });
  FL.tryStart(k);
  advance(FLASHES.four_black.ticks + 5);
  assert.equal(k.hud.length, 0, "off: HUD never touched");
  assert.ok(fxTitles(k).every((x) => !x.t.includes(FX.FX_BARS)), "off: no bars / frames");
  assert.ok(fxTitles(k).some((x) => x.t.includes(FX.FX_SKIP)), "off: SKIP still offered");
  const soft = fxTitles(v).map((x) => x.t);
  assert.ok(!soft.some((t) => t.includes(`${FX.FX_MARK}§${FX.FX_FRAMES.impact.code}`) || t.includes(`${FX.FX_MARK}§${FX.FX_FRAMES.silhouette.code}`)), "soft: no impact / silhouette");
  assert.ok(soft.some((t) => t.includes(`${FX.FX_MARK}§${FX.FX_FRAMES.neon_a_soft.code}`)), "soft: gentle strips");
  const o = setupKill("spark"); // victim has watchFlashes off
  FL.tryStart(o.k);
  advance(70);
  assert.equal(fxTitles(o.v).length, 0, "non-watching victim: unchanged behaviour");
  assert.equal(o.v.hud.length, 0);
});

test("preview: SKIP ends the lobby preview cleanly", () => {
  standins = [];
  const p = simPlayer("prev", { x: 50, y: 64, z: 50 }, "lobby", undefined);
  grantUnlocks(profileOf(p), { flashes: ["spark"] });
  assert.equal(FL.previewFlash(p, "spark"), true);
  advance(12);
  press(p, "Jump");
  assert.equal(FL.flashState().running, 0);
  assert.ok(standins.every((s) => !s.isValid));
  assert.equal(fxTitles(p).at(-1).t, FX.FX_CLEAR);
});

test("settings: flashFx survives export / import and never replaces other settings", async () => {
  const T = await import("../packs/TierPVP_BP/scripts/transfer.js");
  assert.match(src("transfer.js"), /st\.flashFx === "full" \|\| st\.flashFx === "soft" \|\| st\.flashFx === "off"/);
  assert.ok(T, "module loads");
  assert.match(src("v24ui.js"), /flashFx: nextIntensity\(fxIntensity\(p\)\)/);
});
