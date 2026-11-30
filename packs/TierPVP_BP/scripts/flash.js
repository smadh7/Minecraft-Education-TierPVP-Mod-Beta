// =============================================================================
//  V2.4 Victory Flash runtime.
//
//  After a LEGIT kill (rated, not farmed) in FFA or Duels, a killer with an
//  equipped flash has CONFIG.v24.flash.windowTicks (V2.4.1: 3 s) to press
//  SNEAK (Shift / the controller's sneak button / the touch sneak button).
//  V2.4.1: "VICTORY FLASH AVAILABLE - SNEAK TO ACTIVATE" + a countdown is
//  shown at the BOTTOM of the screen (resource pack title marker) while the
//  window is open; it disappears on activation or expiry. Then a
//  short camera cinematic plays for the killer AND the victim; everybody
//  nearby sees / hears the particles and sounds in the world (their camera
//  is never taken over - that would hurt players who are still fighting).
//
//  Honest limits (stable APIs only):
//   - the victim really died (Bedrock death); on respawn they are held at
//     the scene for the window, movement-locked and untouchable (lobby
//     mode), and are the "actor" of the scene. Victims who disabled
//     "Watch Victory Flashes", left, or practice bots are replaced by a
//     plain mannequin stand-in (no player skins can be copied by scripts).
//   - the killer is frozen + untouchable and cannot hit anyone while it
//     plays (<= 4.5 s), so a flash is never an advantage.
//   - actors AND the killer are moved by staged teleports (one per tick,
//     blocked by walls - checkForBlocks); the killer is put back on the
//     exact spot + rotation they started from.
//   - V2.6: on top of that, REAL limb animations (arms, legs, head, body)
//     via the stable Entity.playAnimation and the add-on's own resource-pack
//     animations (flashanims.js). Every one starts and ends in the normal
//     pose, and restore() plays the empty "reset" animation on the same
//     controller, so an aborted flash never leaves anybody bent. If the
//     engine refuses an animation, the scene still plays without it.
//  Safety: every flash ends in restore() - camera clear, movement back,
//  invisibility removed, stand-in removed, temporary button restored - on
//  finish, death, disconnect, a hard timeout (maxTicks) and after a
//  restart (startup sweep + join cleanup).
// =============================================================================
import { world, system, InputButton, ButtonState, BlockPermutation, EasingType, MolangVariableMap } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { session } from "./state.js";
import { profileOf } from "./data.js";
import { onV24, setFlashBusy, setVictimHold } from "./v24hooks.js";
import { onArenaExit } from "./hooks.js";
import { holdInput, releaseInput, OWNERS } from "./inputlock.js";
import { dim, now, msg, sound, playerById, isValid, teleport, flashPromptTitle, clearFlashPrompt } from "./util.js";
import { equippedFlash, FLASHES } from "./cosmetics.js";
import { inCutscene } from "./rankfx.js";
import { FLASH_ANIMS, animId, ANIM_CONTROLLER, RESET_ANIM } from "./flashanims.js";
import { flashTimeline, flashTicks, flashFrame, at, point, particlePoints, linePoints, cameraShot, buttonCell, flashBlockReason, killerPath, actorPath, burstPoints, stepColor, RGBA_PARTICLES, DIRECTED_PARTICLES, frameShot, trainPath, TRAIN_TYPE } from "./flashscript.js";
import { pushSky, popSky, FLASH_SKY } from "./skyframe.js";

const F = CONFIG.v24.flash;
const STANDIN_TYPE = "tpvp:lobby_npc";
export const FLASH_TAG = "tpvp_flash";
const TMP_KEY = "tpvp:flashtmp";
/** V2.6: ticks between the teleport back and the camera release (inside the black end fade). */
export const END_CAMERA_DELAY = 3;

/** killerId -> pending flash (after a legit kill) */
const pending = new Map();
/** victimId -> hold info (respawn waits at the scene) */
const holds = new Map();
/** flashId -> running flash */
const running = new Map();
/** player ids inside a running flash */
const busyPlayers = new Set();
/** arenaId -> running flash count */
const busyArenas = new Map();
let seq = 0;

setFlashBusy((id) => busyPlayers.has(id) || holds.has(id));
setVictimHold((player) => holdVictim(player));

export function flashState() {
  return { pending: pending.size, holds: holds.size, running: running.size, busyPlayers: busyPlayers.size };
}

/** "Watch Victory Flashes" preference (default on). */
export function watchesFlashes(p) {
  return p?.settings?.watchFlashes !== false;
}

// -----------------------------------------------------------------------------
//  Kill -> pending
// -----------------------------------------------------------------------------
onV24((e) => {
  if (e.type !== "kill" || !e.killer || !e.victim) return;
  if (e.mode !== "ffa" && e.mode !== "duel") return;
  if (!(typeof e.farm === "number" && e.farm > 0)) return; // legit kills only
  const killer = e.killer;
  const def = equippedFlash(profileOf(killer));
  if (!def) return;
  const ks = session(killer);
  const t = now();
  const until = t + F.windowTicks;
  pending.set(killer.id, { until, victimId: e.victim.id, victimName: e.victim.name, where: e.where, arenaId: ks.arenaId, flashId: def.id });
  if (watchesFlashes(profileOf(e.victim))) holds.set(e.victim.id, { until: until + 5, killerId: killer.id, where: e.where, arenaId: ks.arenaId, placed: false });
  drawPrompt(killer, pending.get(killer.id), t);
  system.runTimeout(() => expireHold(e.victim.id, until + 5), F.windowTicks + 6);
});

/** Bottom-screen prompt text (pure, unit tested). */
export function promptText(flashName, ticksLeft) {
  const secs = Math.max(0, ticksLeft) / 20;
  return `§d§lVICTORY FLASH AVAILABLE\n§r§fSNEAK §7TO ACTIVATE §8- §d${flashName} §8(§e${secs.toFixed(1)}s§8)`;
}

function drawPrompt(player, pd, t) {
  if (!pd) return;
  flashPromptTitle(player, promptText(FLASHES[pd.flashId]?.name ?? "", pd.until - t), CONFIG.v241.flash.promptEveryTicks + 4);
  if (!pd.prompted) {
    // Fallback line (V2.4.0 behaviour) in case a client ignores the resource-pack HUD.
    try {
      player.onScreenDisplay.setActionBar(`§d§lSNEAK §r§7for your Victory Flash: §d${FLASHES[pd.flashId]?.name ?? ""}`);
    } catch {}
  }
  pd.prompted = true;
}

/** Prompt refresh / expiry (only players with an open window are touched). */
system.runInterval(() => {
  if (!pending.size) return;
  const t = now();
  for (const [id, pd] of [...pending]) {
    const pl = playerById(id);
    if (!pl) {
      pending.delete(id);
      continue;
    }
    if (t > pd.until) {
      pending.delete(id);
      clearFlashPrompt(pl);
      continue;
    }
    drawPrompt(pl, pd, t);
  }
}, CONFIG.v241.flash.promptEveryTicks);

/** The victim respawned: wait at the scene if a flash may still start. */
function holdVictim(player) {
  const h = holds.get(player.id);
  if (!h || now() > h.until) {
    holds.delete(player.id);
    return false;
  }
  if (running.has(h.flashRun ?? "")) return true; // already placed by a running flash
  h.placed = true;
  const k = playerById(h.killerId);
  const spot = h.where ?? k?.location;
  if (!spot) {
    holds.delete(player.id);
    return false;
  }
  teleport(player, spot, k?.location);
  lock(player, true);
  try {
    player.onScreenDisplay.setActionBar(`§7${k?.name ?? "Your opponent"} may play a §dVictory Flash§7...`);
  } catch {}
  return true;
}

/** Window over without a flash: send the held victim home. */
function expireHold(victimId, until) {
  const h = holds.get(victimId);
  if (!h || h.until !== until || h.flashRun) return;
  holds.delete(victimId);
  if (!h.placed) return;
  const v = playerById(victimId);
  if (!v) return;
  lock(v, false);
  sendHome(v);
}

let sendHomeFn = (/** @type {any} */ _p) => {};
/** lobby.js sendToLobby (injected by main.js to avoid an import cycle). */
export function setFlashSendHome(fn) {
  sendHomeFn = fn;
}
function sendHome(player) {
  try {
    sendHomeFn(player);
  } catch {}
}

// -----------------------------------------------------------------------------
//  Trigger
// -----------------------------------------------------------------------------
world.afterEvents.playerButtonInput.subscribe(
  (ev) => {
    const pd = pending.get(ev.player.id);
    if (!pd) return;
    tryStart(ev.player);
  },
  { buttons: [InputButton.Sneak], state: ButtonState.Pressed },
);

/** @returns {boolean} started */
export function tryStart(killer) {
  const pd = pending.get(killer.id);
  const ks = session(killer);
  const why = flashBlockReason({
    pending: pd,
    tick: now(),
    busyPlayers,
    busyArenas,
    perArena: F.perArena,
    killer: { id: killer.id, arenaId: ks.arenaId, alive: isValid(killer) && aliveOf(killer) },
  });
  if (why) {
    if (pd && why !== "too late" && why !== "no recent kill") msg(killer, `§7Victory Flash skipped: ${why}.`);
    if (why === "too late" || why === "dead" || why === "left the arena") {
      pending.delete(killer.id);
      if (pd) clearFlashPrompt(killer);
    }
    return false;
  }
  pending.delete(killer.id);
  clearFlashPrompt(killer);
  const victim = pd.victimId ? playerById(pd.victimId) : undefined;
  const hold = pd.victimId ? holds.get(pd.victimId) : undefined;
  const useVictim = victim && hold && hold.placed && aliveOf(victim);
  start({ flashId: pd.flashId, killer, victim: useVictim ? victim : undefined, victimName: pd.victimName, where: pd.where, arenaId: pd.arenaId, preview: false });
  return true;
}

function aliveOf(p) {
  try {
    return (p.getComponent("minecraft:health")?.currentValue ?? 1) > 0;
  } catch {
    return false;
  }
}

/** Lobby menu "Preview": the player is the killer, a stand-in is the victim. */
export function previewFlash(player, flashId) {
  if (!FLASHES[flashId]) return false;
  if (busyPlayers.has(player.id)) return false;
  if (session(player).mode !== "lobby") {
    msg(player, "§cPreviews only work in the lobby.");
    return false;
  }
  start({ flashId, killer: player, victim: undefined, victimName: "Stand-in", where: undefined, arenaId: `preview:${player.id}`, preview: true });
  return true;
}

// -----------------------------------------------------------------------------
//  Playback
// -----------------------------------------------------------------------------
// V2.8: an owned input hold (inputlock.js): ending a flash never releases a
// duel / clutch / cutscene freeze, and a missed restore expires by itself.
function lock(player, on) {
  if (on) holdInput(player, OWNERS.flash, { camera: true, ticks: F.windowTicks + F.maxTicks + 200, reason: "Victory Flash" });
  else releaseInput(player, OWNERS.flash);
}

function start(o) {
  const steps = flashTimeline(o.flashId);
  if (!steps) return;
  const id = `f${++seq}`;
  const t0 = now();
  const total = Math.min(flashTicks(o.flashId), F.maxTicks);
  const killer = o.killer;
  const yaw = (() => {
    try {
      return killer.getRotation().y;
    } catch {
      return 0;
    }
  })();
  const frame = flashFrame(killer.location, o.where, yaw);
  let rot = { x: 0, y: yaw };
  try {
    rot = killer.getRotation();
  } catch {}
  const home = { loc: { ...killer.location }, rot };
  const run = { id, flashId: o.flashId, killerId: killer.id, victimId: o.victim?.id, arenaId: o.arenaId, t0, total, frame, steps, standin: undefined, button: undefined, done: false, timers: [], preview: o.preview, home, killerMoved: false, props: [] };
  running.set(id, run);
  busyPlayers.add(killer.id);
  if (o.victim) {
    busyPlayers.add(o.victim.id);
    const h = holds.get(o.victim.id);
    if (h) h.flashRun = id;
  }
  busyArenas.set(o.arenaId, (busyArenas.get(o.arenaId) ?? 0) + 1);
  const ks = session(killer);
  ks.flashUntil = t0 + total + 2;
  lock(killer, true);
  // Actor
  if (o.victim) {
    session(o.victim).flashUntil = t0 + total + 2;
    teleport(o.victim, frame.A, frame.K);
    lock(o.victim, true);
  } else {
    run.standin = spawnStandin(frame, o.victimName);
  }
  // V2.8: cutscene backdrop (per-player fog) for the viewers.
  for (const p of viewers(run)) pushSky(p, FLASH_SKY[o.flashId] ?? "night");
  // Steps
  for (const st of steps) {
    if (st.t > total) continue;
    run.timers.push(system.runTimeout(() => play(run, st), Math.max(1, st.t)));
  }
  run.timers.push(system.runTimeout(() => restore(run, "end"), total));
  // Hard safety net, independent of the step timers.
  system.runTimeout(() => restore(run, "timeout"), F.maxTicks + 10);
  const def = FLASHES[o.flashId];
  if (!o.preview) {
    for (const p of audience(run)) msg(p, `§d${killer.name} §7played the Victory Flash §d${def.name}§7.`);
  }
}

function audience(run) {
  const out = [];
  const c = run.frame.M;
  const r2 = F.audienceRadius * F.audienceRadius;
  for (const p of world.getAllPlayers()) {
    try {
      const l = p.location;
      if (p.id === run.killerId || p.id === run.victimId || (l.x - c.x) ** 2 + (l.y - c.y) ** 2 + (l.z - c.z) ** 2 <= r2) out.push(p);
    } catch {}
  }
  return out;
}

/** Players whose camera follows the scene: killer + victim only. */
function viewers(run) {
  return [run.killerId, run.victimId].map((id) => (id ? playerById(id) : undefined)).filter((p) => p && isValid(p));
}

function actorOf(run) {
  if (run.victimId) {
    const v = playerById(run.victimId);
    if (v && !victimStillHere(run, v)) {
      releaseVictim(run, v);
      return undefined;
    }
    return v;
  }
  return run.standin && isValid(run.standin) ? run.standin : undefined;
}

/**
 * V2.6: is the held victim still at the scene? A victim who joined a game
 * (/ffa, a duel...) or was sent somewhere else (/spawn) mid-flash is let go:
 * V2.5 kept teleporting them back and then sent them to the lobby - out of
 * the game they had just joined.
 */
export function victimStillHere(run, v) {
  const s = session(v);
  if (s.mode !== "lobby" || s.arenaId) return false;
  try {
    const a = run.frame.a ?? run.frame.A;
    const l = v.location;
    return (l.x - a.x) ** 2 + (l.y - a.y) ** 2 + (l.z - a.z) ** 2 <= 12 * 12;
  } catch {
    return false;
  }
}

/** Let the victim go (no teleport, no sendHome); the scene goes on without them. */
function releaseVictim(run, v) {
  run.victimId = undefined;
  busyPlayers.delete(v.id);
  holds.delete(v.id);
  resetPlayer(v);
  try {
    v.removeEffect("invisibility");
  } catch {}
}

function spawnStandin(frame, name) {
  try {
    const e = dim().spawnEntity(STANDIN_TYPE, frame.A);
    e.addTag(FLASH_TAG);
    e.nameTag = `§7${name ?? ""}`;
    try {
      e.triggerEvent("tpvp:variant_0");
    } catch {}
    try {
      e.teleport(frame.A, { facingLocation: frame.K });
    } catch {}
    return e;
  } catch {
    return undefined;
  }
}

function play(run, st) {
  if (run.done) return;
  const d = dim();
  const fr = run.frame;
  try {
    switch (st.k) {
      case "cam": {
        // V2.8: framed - never under the floor, never behind a wall; sky shots look up.
        const shot = frameShot(cameraShot(fr, st), fr.a ?? fr.A, solidAt, !!st.sky);
        for (const p of viewers(run)) {
          try {
            p.camera.setCamera("minecraft:free", st.ease > 0 ? { ...shot, easeOptions: { easeTime: st.ease / 20, easeType: EasingType.InOutSine } } : shot);
          } catch {}
        }
        break;
      }
      case "p": {
        let i = 0;
        for (const pt of particlePoints(fr, st)) {
          const rgb = stepColor(st, i++);
          try {
            if (rgb) d.spawnParticle(st.id, pt, colorVars(st.id, rgb));
            else d.spawnParticle(st.id, pt);
          } catch {}
        }
        break;
      }
      case "burst":
        for (const b of burstPoints(fr, st)) {
          try {
            d.spawnParticle(b.id, b.pos, colorVars(b.id, b.rgb, b.dir));
          } catch {}
        }
        break;
      case "killer":
        killerOp(run, st);
        break;
      case "line":
        for (const pt of linePoints(fr, st)) {
          try {
            d.spawnParticle(st.id, pt);
          } catch {}
        }
        break;
      case "s":
        for (const p of audience(run)) sound(p, st.id, st.pitch, 0.8);
        break;
      case "fade":
        for (const p of viewers(run)) {
          try {
            p.camera.fade({ fadeColor: { red: st.rgb[0], green: st.rgb[1], blue: st.rgb[2] }, fadeTime: { fadeInTime: st.in, holdTime: st.hold, fadeOutTime: st.out } });
          } catch {}
        }
        break;
      case "sub":
        for (const p of viewers(run)) {
          try {
            p.onScreenDisplay.setActionBar(st.text);
          } catch {}
        }
        break;
      case "actor":
        actorOp(run, st.op);
        break;
      case "button":
        buttonOp(run, st.op);
        break;
      case "anim":
        animOp(st.who === "k" ? playerById(run.killerId) : actorOf(run), st.name);
        break;
      case "train":
        trainOp(run, st);
        break;
    }
  } catch (e) {
    console.warn(`[TierPvP] flash step failed: ${e}`);
  }
}

/** V2.8: is this block cell solid (camera framing)? Unknown / unloaded = not solid. */
function solidAt(x, y, z) {
  try {
    const b = dim().getBlock({ x, y, z });
    return !!b && !b.isAir && !b.isLiquid;
  } catch {
    return false;
  }
}

/**
 * V2.8 TRAIN CHOKE: temporary train cars rush past (no gravity, no collision,
 * no damage - tpvp:train_car). Tagged + tracked in run.props, so restore()
 * and the orphan sweep remove them whatever happens.
 */
function trainOp(run, st) {
  const path = trainPath(run.frame, st);
  if (!path.length) return;
  const cars = path[0].map((c) => {
    try {
      const e = dim().spawnEntity(TRAIN_TYPE, c.pos);
      e.addTag(FLASH_TAG);
      e.teleport(c.pos, { facingLocation: c.face });
      run.props.push(e);
      return e;
    } catch {
      return undefined;
    }
  });
  path.forEach((row, i) => {
    if (i === 0) return;
    run.timers.push(
      system.runTimeout(() => {
        if (run.done) return;
        row.forEach((c, j) => {
          const e = cars[j];
          if (!e || !isValid(e)) return;
          try {
            e.teleport(c.pos, { facingLocation: c.face });
          } catch {}
        });
        if (i === path.length - 1) removeProps(run);
      }, i),
    );
  });
}

function removeProps(run) {
  for (const e of run.props ?? []) {
    try {
      if (isValid(e)) e.remove();
    } catch {}
  }
  run.props = [];
}

let animFailures = 0;
/**
 * V2.6: play a limb animation (stable Entity.playAnimation). One controller
 * per entity, so the next animation of the scene replaces the previous one.
 * @returns {boolean} played
 */
export function animOp(ent, name) {
  if (!ent || !isValid(ent) || !FLASH_ANIMS[name] || typeof ent.playAnimation !== "function") return false;
  try {
    ent.playAnimation(animId(name), { controller: ANIM_CONTROLLER, blendOutTime: name === RESET_ANIM ? 0.1 : 0.15, stopExpression: "query.any_animation_finished" });
    return true;
  } catch (e) {
    // Report once per session (no log spam); the staged moves still play.
    if (animFailures++ === 0) console.warn(`[TierPvP] flash animation not played (${name}): ${e}`);
    return false;
  }
}

/** Molang colour (+ direction) for a coloured particle. */
function colorVars(id, rgb, dir = undefined) {
  const m = new MolangVariableMap();
  const [red, green, blue] = rgb;
  if (RGBA_PARTICLES.has(id)) m.setColorRGBA("variable.color", { red, green, blue, alpha: 1 });
  else m.setColorRGB("variable.color", { red, green, blue });
  if (DIRECTED_PARTICLES.has(id)) m.setVector3("variable.direction", dir ?? { x: 0, y: 1, z: 0 });
  return m;
}

/**
 * Move an entity one step. Players / stand-ins never go into walls:
 * tryTeleport with checkForBlocks refuses a blocked spot (the move stops).
 * @returns {boolean} moved
 */
function moveEnt(ent, pos, face) {
  try {
    if (typeof ent.tryTeleport === "function") return ent.tryTeleport(pos, { facingLocation: face, checkForBlocks: true });
    ent.teleport(pos, { facingLocation: face });
    return true;
  } catch {
    return false;
  }
}

/**
 * Play a staged path: entry 0 now, entry i after i ticks. `onMove` keeps the
 * frame's live position in sync; a blocked step ends the path.
 */
function playPath(run, getEnt, path, onMove) {
  let stopped = false;
  path.forEach((e, i) => {
    const go = () => {
      if (run.done || stopped) return;
      const ent = getEnt();
      if (!ent) return;
      if (moveEnt(ent, e.pos, e.face)) onMove(e.pos);
      else stopped = true;
    };
    if (i === 0) go();
    else run.timers.push(system.runTimeout(go, i));
  });
}

function killerOp(run, st) {
  const fr = run.frame;
  const k = playerById(run.killerId);
  if (!k) return;
  const before = { ...(fr.k ?? fr.K) };
  const path = killerPath(fr, st);
  playPath(run, () => playerById(run.killerId), path, (pos) => {
    fr.k = { ...pos };
    run.killerMoved = true;
  });
  // Dash trail (afterimage line from where the killer was).
  if (st.trail && st.op === "dash" && path.length) {
    const to = path[path.length - 1].pos;
    const d = dim();
    for (let i = 0; i <= 8; i++) {
      const q = i / 8;
      try {
        d.spawnParticle(st.trail, { x: before.x + (to.x - before.x) * q, y: before.y + 1 + (to.y - before.y) * q, z: before.z + (to.z - before.z) * q });
      } catch {}
    }
  }
}

function actorOp(run, op) {
  const a = actorOf(run);
  if (!a) return;
  const fr = run.frame;
  if (op === "vanish") {
    if (run.victimId) {
      try {
        a.addEffect("invisibility", 60, { amplifier: 0, showParticles: false });
      } catch {}
    } else {
      try {
        a.remove();
      } catch {}
      run.standin = undefined;
    }
    return;
  }
  try {
    fr.a = { ...a.location };
  } catch {}
  playPath(run, () => actorOf(run), actorPath(fr, op), (pos) => {
    fr.a = { ...pos };
  });
}

// Temporary button (journaled in a world property so a restart restores it).
function buttonOp(run, op) {
  const d = dim();
  try {
    if (op === "place") {
      const c = buttonCell(run.frame);
      const blk = d.getBlock(c);
      const below = d.getBlock({ x: c.x, y: c.y - 1, z: c.z });
      if (!blk || !blk.isAir || !below || below.isAir || below.isLiquid) return;
      blk.setPermutation(BlockPermutation.resolve("minecraft:mangrove_button", { facing_direction: 1 }));
      run.button = c;
      tmpSave();
    } else if (op === "press" && run.button) {
      const blk = d.getBlock(run.button);
      if (blk?.typeId === "minecraft:mangrove_button") blk.setPermutation(blk.permutation.withState("button_pressed_bit", true));
    } else if (op === "remove") removeButton(run);
  } catch {}
}

function removeButton(run) {
  if (!run.button) return;
  try {
    const blk = dim().getBlock(run.button);
    if (blk?.typeId === "minecraft:mangrove_button") blk.setPermutation(BlockPermutation.resolve("minecraft:air"));
  } catch {}
  run.button = undefined;
  tmpSave();
}

function tmpSave() {
  const cells = [...running.values()].map((r) => r.button).filter(Boolean);
  try {
    world.setDynamicProperty(TMP_KEY, cells.length ? JSON.stringify(cells) : undefined);
  } catch {}
}

/** Ends a flash (idempotent): everything goes back to normal. */
function restore(run, why) {
  if (run.done) return;
  run.done = true;
  for (const t of run.timers) {
    try {
      system.clearRun(t);
    } catch {}
  }
  running.delete(run.id);
  busyPlayers.delete(run.killerId);
  if (run.victimId) busyPlayers.delete(run.victimId);
  const n = (busyArenas.get(run.arenaId) ?? 1) - 1;
  if (n > 0) busyArenas.set(run.arenaId, n);
  else busyArenas.delete(run.arenaId);
  removeButton(run);
  removeProps(run); // V2.8 train cars
  if (run.standin) {
    try {
      run.standin.remove();
    } catch {}
    run.standin = undefined;
  }
  const k = playerById(run.killerId);
  if (k) {
    // V2.4.1: the killer moved during the scene - put them back exactly where
    // (and how) they stood, so a flash never repositions anyone. Not when
    // the killer themselves left / died / was sent elsewhere ("killer").
    if (run.killerMoved && run.home && why !== "killer") {
      const ks = session(k);
      const same = run.preview ? ks.mode === "lobby" : ks.arenaId === run.arenaId;
      if (same) {
        try {
          k.teleport(run.home.loc, { rotation: run.home.rot });
        } catch {}
      }
    }
    resetPlayer(k, why === "end");
    clearFlashPrompt(k);
    if (why === "end" && !run.preview) sound(k, "random.orb", 1.4, 0.6);
  }
  if (run.victimId) {
    holds.delete(run.victimId);
    const v = playerById(run.victimId);
    if (v) {
      resetPlayer(v, why === "end");
      try {
        v.removeEffect("invisibility");
      } catch {}
      sendHome(v);
    }
  }
}

/**
 * Camera / movement / flags / pose back to normal for one player.
 * @param {boolean} [underFade] V2.6: normal ending - the screen is black
 *   (standard end fade), so the camera is released a moment later and the
 *   teleport back happens out of sight. Aborts release it at once.
 */
function resetPlayer(p, underFade = false) {
  const s = session(p);
  s.flashUntil = undefined;
  s.questHud = undefined;
  lock(p, false);
  animOp(p, RESET_ANIM);
  popSky(p); // V2.8 cutscene backdrop
  const clear = () => {
    try {
      // Never cut another cinematic that started meanwhile (rank-up scene).
      if (!busyPlayers.has(p.id) && !(underFade && inCutscene(p))) p.camera.clear();
    } catch {}
  };
  // (A restart inside those 3 ticks is covered by flashJoinCleanup.)
  if (underFade) system.runTimeout(clear, END_CAMERA_DELAY);
  else clear();
}

// -----------------------------------------------------------------------------
//  Disconnect / death / restart
// -----------------------------------------------------------------------------
/** A participant left or died: end their flash, drop their pending flash. */
export function flashAbortFor(playerId) {
  if (pending.delete(playerId)) {
    const pl = playerById(playerId);
    if (pl) clearFlashPrompt(pl);
  }
  for (const run of [...running.values()]) {
    if (run.killerId === playerId || run.victimId === playerId) {
      if (run.victimId === playerId) {
        // Never touch a player who left - but DO release their flags
        // (V2.4.1 fix: they used to stay "busy" = unhittable after rejoining).
        run.victimId = undefined;
        busyPlayers.delete(playerId);
        holds.delete(playerId);
      }
      restore(run, run.killerId === playerId ? "killer" : "abort");
    }
  }
  const h = holds.get(playerId);
  if (h && (!h.flashRun || !running.has(h.flashRun))) holds.delete(playerId);
}

world.afterEvents.playerLeave.subscribe((ev) => flashAbortFor(ev.playerId));
// The killer left the arena some other way (/spawn, event cleanup...).
onArenaExit((e) => {
  for (const run of [...running.values()]) if (!run.preview && run.killerId === e.playerId) restore(run, "killer");
});
world.afterEvents.entityDie.subscribe((ev) => {
  try {
    if (ev.deadEntity.typeId !== "minecraft:player") return;
    const id = ev.deadEntity.id;
    // The killer's own pending flash dies with them; a running flash ends.
    if (busyPlayers.has(id) || pending.has(id)) flashAbortFor(id);
  } catch {}
});

/**
 * Join cleanup (also after a restart in the middle of a flash): camera,
 * movement and invisibility are put back. Nobody can be stuck.
 */
export function flashJoinCleanup(player) {
  if (busyPlayers.has(player.id)) return;
  resetPlayer(player);
}

/** Startup: remove stand-ins / buttons left by a restart mid-flash. */
export function flashStartupSweep() {
  try {
    const raw = world.getDynamicProperty(TMP_KEY);
    if (typeof raw === "string") {
      for (const c of JSON.parse(raw)) {
        try {
          const blk = dim().getBlock(c);
          if (blk?.typeId === "minecraft:mangrove_button") blk.setPermutation(BlockPermutation.resolve("minecraft:air"));
        } catch {}
      }
    }
    world.setDynamicProperty(TMP_KEY, undefined);
  } catch {}
  sweepStandins();
  for (const p of world.getAllPlayers()) flashJoinCleanup(p);
}

function sweepStandins() {
  try {
    const live = new Set([...running.values()].flatMap((r) => [r.standin?.id, ...(r.props ?? []).map((e) => e?.id)]).filter(Boolean));
    for (const e of dim().getEntities({ tags: [FLASH_TAG] })) {
      if (!live.has(e.id)) e.remove();
    }
  } catch {}
}

// Housekeeping: stale pendings, orphan stand-ins (unloaded chunks at startup).
system.runInterval(() => {
  const t = now();
  for (const [id, pd] of pending) if (t > pd.until) pending.delete(id);
  for (const run of running.values()) if (t - run.t0 > F.maxTicks + 20) restore(run, "timeout");
  sweepStandins();
}, 100);

/** For combat.js: a flash participant can neither hurt nor be hurt. */
export function inFlash(playerId) {
  return busyPlayers.has(playerId);
}

/** Point helper re-export for tests. */
export { point };
