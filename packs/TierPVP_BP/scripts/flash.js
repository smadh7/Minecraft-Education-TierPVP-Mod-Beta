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
//   - V2.10: full-screen "anime edit" frames (resource-pack textures shown by
//     the HUD through title tokens, flashfx.js), letterbox bars, the HUD
//     hidden while it plays (and put back), an intensity setting
//     (full / soft / off) and a per-player SKIP: JUMP or SNEAK (keyboard,
//     controller, touch) or /tpvp:skip. Skipping ends only THAT player's
//     viewing; kill, rewards, Elo and the other participant are untouched.
//     Only flashes are skippable (cutscenepolicy.js) - never a cutscene.
//  Safety: every flash ends in restore() - camera clear, movement back,
//  invisibility removed, stand-in removed, temporary button restored - on
//  finish, death, disconnect, a hard timeout (maxTicks) and after a
//  restart (startup sweep + join cleanup).
// =============================================================================
import { isDown, genOf } from "./deathtrack.js";
import { world, system, InputButton, ButtonState, BlockPermutation, EasingType, MolangVariableMap, HudElement, HudVisibility } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { session } from "./state.js";
import { profileOf } from "./data.js";
import { onV24, setFlashBusy, setVictimHold } from "./v24hooks.js";
import { onArenaExit } from "./hooks.js";
import { holdInput, releaseInput, hasHold, OWNERS } from "./inputlock.js";
import { dim, now, msg, sound, playerById, isValid, teleport, flashPromptTitle, clearFlashPrompt } from "./util.js";
import { equippedFlash, FLASHES } from "./cosmetics.js";
import { inCutscene } from "./rankfx.js";
import { FLASH_ANIMS, animId, ANIM_CONTROLLER, RESET_ANIM } from "./flashanims.js";
import { flashTimeline, flashTicks, flashFrame, at, point, particlePoints, linePoints, cameraShot, buttonCell, flashBlockReason, killerPath, actorPath, burstPoints, stepColor, RGBA_PARTICLES, DIRECTED_PARTICLES, frameShot, trainPath, TRAIN_TYPE } from "./flashscript.js";
import { pushSky, popSky, FLASH_SKY } from "./skyframe.js";
import { fxUpdates, fxTitle, fxIntensity, skipAllowed, skipText, FX_CLEAR, SKIP_GRACE, FX_CRIMSON_AT, WATCHED_TICKS } from "./flashfx.js";
import { applyFlashDeduction } from "./ranking.js";
import { pickFlashDeduction, flashDeduction } from "./elo.js";
import { isSkippable, VICTORY_FLASH } from "./cutscenepolicy.js";

const F = CONFIG.v24.flash;
const STANDIN_TYPE = "tpvp:lobby_npc";
export const FLASH_TAG = "tpvp_flash";
const TMP_KEY = "tpvp:flashtmp";
/** V2.10: players whose HUD a flash hid (journal: a restart / reconnect mid-flash still puts it back). */
const HUD_KEY = "tpvp:flashhud";
/** HUD parts hidden while a flash plays. Touch controls stay (the touch JUMP / SNEAK buttons are the SKIP). */
export const FLASH_HIDDEN_HUD = [HudElement.PaperDoll, HudElement.Armor, HudElement.ToolTips, HudElement.Crosshair, HudElement.Hotbar, HudElement.Health, HudElement.ProgressBar, HudElement.Hunger, HudElement.AirBubbles, HudElement.HorseHealth, HudElement.StatusEffects, HudElement.ItemText];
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
/** V2.10: player ids with a flash overlay on screen */
const fxActive = new Set();
let seq = 0;

setFlashBusy((id) => busyPlayers.has(id) || holds.has(id));
setVictimHold((player) => holdVictim(player));

export function flashState() {
  return { pending: pending.size, holds: holds.size, running: running.size, busyPlayers: busyPlayers.size, fx: fxActive.size, hudHidden: hudJournal().size };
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
  // V2.12: a killer who died in the same moment (mutual kill / trade) gets no
  // flash window and the victim is never held for it (V2.11 held BOTH players
  // of a crystal trade at their death spots, each waiting for a dead killer).
  // No window = no Flash Elo deduction either: the kill keeps its full Elo.
  if (e.trade || isDown(killer)) return;
  const def = equippedFlash(profileOf(killer));
  if (!def) return;
  const ks = session(killer);
  const t = now();
  const until = t + F.windowTicks;
  addDue(killer, e);
  pending.set(killer.id, { until, victimId: e.victim.id, victimName: e.victim.name, where: e.where, arenaId: ks.arenaId, flashId: def.id, gen: genOf(killer.id) });
  if (watchesFlashes(profileOf(e.victim))) holds.set(e.victim.id, { until: until + 5, killerId: killer.id, where: e.where, arenaId: ks.arenaId, placed: false, gen: genOf(e.victim.id) });
  drawPrompt(killer, pending.get(killer.id), t);
  system.runTimeout(() => expireHold(e.victim.id, until + 5), F.windowTicks + 6);
});

// -----------------------------------------------------------------------------
//  V2.11 Flash Elo
// -----------------------------------------------------------------------------
// The kill's full Elo is applied at once (ranking.js). If its Victory Flash
// is then NOT watched for >= 1 s, 1 or 2 (a 50/50 decided at the kill) is
// taken back from the killer's gain of that kill - never more than the gain,
// never anything from the victim. Settled exactly once per kill:
//   watched >= 1 s (skipping later is fine) ........ full Elo kept
//   window ran out / killer left or died first ...... deduction
//   flash blocked by the server (arena busy...) ..... full Elo kept
//   victim left in the first second (scene ended) ... full Elo kept
//   several kills in one window ....................... settled together
// Dues are in memory: a server restart in the 3 s window keeps the full gain.
/** @type {Map<string, {name:string, list:{d:number, g:number, kg:number, kit:string, pk:number}[]}>} */
const dues = new Map();
let pickD = () => pickFlashDeduction();
/** Tests: a deterministic 1 / 2 picker (undefined = the real 50/50). */
export function _setFlashDeductionPicker(fn) {
  pickD = fn ?? (() => pickFlashDeduction());
}
/** Tests / debug: open dues of a killer. */
export function flashDueOf(killerId) {
  return dues.get(killerId)?.list.map((d) => ({ ...d })) ?? [];
}
function addDue(killer, e) {
  if (typeof e.gain !== "number") return; // (a caller without the Elo result: no Flash Elo)
  const entry = { d: pickD(), g: e.gain, kg: typeof e.kitGain === "number" ? e.kitGain : 0, kit: e.eloKit ?? e.kitId ?? "", pk: e.peak };
  const cut = flashDeduction(entry);
  if (!cut.elo && !cut.kit) return; // nothing could be taken back (placement, 0 gain)
  const cur = dues.get(killer.id) ?? { name: killer.name, list: [] };
  cur.list.push(entry);
  dues.set(killer.id, cur);
}
/** @returns {number} Elo taken back */
function settleDues(killerId, keep) {
  const cur = dues.get(killerId);
  if (!cur) return 0;
  dues.delete(killerId);
  if (keep) return 0;
  try {
    return applyFlashDeduction(killerId, cur.name, cur.list);
  } catch {
    return 0;
  }
}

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
      settleDues(id, !!pd.blocked); // left during the window
      continue;
    }
    if (t > pd.until) {
      pending.delete(id);
      clearFlashPrompt(pl);
      settleDues(id, !!pd.blocked); // window over without a flash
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
  // V2.12: only wait for a flash that can still happen - the killer's window
  // is open (they are alive, online) and nobody recovered the victim since.
  const pd = pending.get(h.killerId);
  if (!pd || pd.victimId !== player.id || (h.gen ?? 0) !== genOf(player.id) || isDown(playerById(h.killerId))) {
    holds.delete(player.id);
    return false;
  }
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
  releaseHeld(victimId, h);
}

/** V2.12: drop a waiting victim's hold; a victim already placed at the scene is unfrozen and sent home. */
function releaseHeld(victimId, h) {
  holds.delete(victimId);
  if (!h.placed) return;
  const v = playerById(victimId);
  if (!v) return;
  lock(v, false);
  if ((h.gen ?? 0) !== genOf(victimId)) return; // recovered meanwhile: recovery already brought them home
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
      if (pd) settleDues(killer.id, !!pd.blocked);
    } else if (pd) pd.blocked = true; // V2.11: the server refused it (busy arena...) - never the player's fault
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
  const run = { id, flashId: o.flashId, killerId: killer.id, victimId: o.victim?.id, arenaId: o.arenaId, t0, total, frame, steps, standin: undefined, button: undefined, done: false, timers: [], preview: o.preview, home, killerMoved: false, props: [], kind: VICTORY_FLASH, skipped: new Set(), vanished: false, dueOpen: false };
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
  // V2.10: screen effects + SKIP label (one title per frame change, no per-tick loop).
  for (const p of viewers(run)) beginFx(run, p);
  for (const u of fxUpdates(o.flashId, total)) run.timers.push(system.runTimeout(() => fxStep(run, u), Math.max(1, u.t)));
  const cr = FX_CRIMSON_AT[o.flashId];
  if (cr && cr[0] < total - 4) run.timers.push(system.runTimeout(() => crimsonFx(run), cr[0]));
  // Steps
  // V2.11 Flash Elo: watched for 1 s = the kill keeps its full Elo.
  if (!o.preview && dues.has(killer.id)) {
    run.dueOpen = true;
    run.timers.push(
      system.runTimeout(() => {
        if (!run.dueOpen) return;
        run.dueOpen = false;
        settleDues(run.killerId, true);
      }, WATCHED_TICKS),
    );
  }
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

/** Players whose camera follows the scene: killer + victim only (V2.10: minus those who skipped). */
function viewers(run) {
  return [run.killerId, run.victimId].map((id) => (id && !run.skipped?.has(id) ? playerById(id) : undefined)).filter((p) => p && isValid(p));
}

/** The killer as a performer (undefined once they skipped: they are back in the game). */
function killerOf(run) {
  return run.skipped?.has(run.killerId) ? undefined : playerById(run.killerId);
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
          // V2.12: a shot meant for one side only (victim POV / killer view).
          if ((st.who === "v" && p.id !== run.victimId) || (st.who === "k" && p.id === run.victimId)) continue;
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
        animOp(st.who === "k" ? killerOf(run) : actorOf(run), st.name);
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
  const k = killerOf(run);
  if (!k) return;
  const before = { ...(fr.k ?? fr.K) };
  const path = killerPath(fr, st);
  playPath(run, () => killerOf(run), path, (pos) => {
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
    run.vanished = true;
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
  if (run.dueOpen) {
    // Ended inside the first second: the killer leaving / dying costs the
    // deduction, the victim leaving (or a timeout) does not.
    run.dueOpen = false;
    settleDues(run.killerId, why !== "killer");
  }
  for (const t of run.timers) {
    try {
      system.clearRun(t);
    } catch {}
  }
  running.delete(run.id);
  // V2.10: a killer who skipped is no longer part of this run (they may be in a new one).
  const killerSkipped = run.skipped?.has(run.killerId);
  if (!killerSkipped) busyPlayers.delete(run.killerId);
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
  const k = killerSkipped ? undefined : playerById(run.killerId);
  if (k) {
    // V2.4.1: the killer moved during the scene - put them back exactly where
    // (and how) they stood, so a flash never repositions anyone. Not when
    // the killer themselves left / died / was sent elsewhere ("killer").
    if (why !== "killer") sendKillerBack(run, k);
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

/** Put the killer back exactly where (and how) they stood, if the scene moved them and they are still in that game. */
function sendKillerBack(run, k) {
  if (!run.killerMoved || !run.home) return;
  const ks = session(k);
  const same = run.preview ? ks.mode === "lobby" : ks.arenaId === run.arenaId;
  if (!same) return;
  try {
    k.teleport(run.home.loc, { rotation: run.home.rot });
  } catch {}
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
  endFx(p); // V2.10 overlay + HUD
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
//  V2.10 screen effects (resource-pack overlay + hidden HUD) and SKIP
// -----------------------------------------------------------------------------
/** @type {Set<string>|undefined} */
let hudSet;
function hudJournal() {
  if (!hudSet) {
    hudSet = new Set();
    try {
      const raw = world.getDynamicProperty(HUD_KEY);
      if (typeof raw === "string") for (const id of JSON.parse(raw)) if (typeof id === "string") hudSet.add(id);
    } catch {}
  }
  return hudSet;
}
/** Tests: forget the cached journal (= a fresh boot reads it again). */
export function _reloadHudJournalForTest() {
  hudSet = undefined;
}
function hudJournalWrite() {
  try {
    world.setDynamicProperty(HUD_KEY, hudSet && hudSet.size ? JSON.stringify([...hudSet]) : undefined);
  } catch {}
}

function fxTitleOptions() {
  return { fadeInDuration: 0, stayDuration: 40, fadeOutDuration: 0, subtitle: "" };
}

/** A viewer's flash starts: remember their intensity, hide the HUD (not touch controls). */
function beginFx(run, p) {
  const s = session(p);
  const prof = profileOf(p);
  const fx = fxIntensity(prof);
  s.flashFx = fx;
  s.flashSkip = skipAllowed(prof); // V2.11 per-player "ALLOW SKIPPING VICTORY FLASHES"
  s.titleBusyUntil = run.t0 + run.total + 5; // the quest tracker waits
  fxActive.add(p.id);
  if (fx === "off") return;
  try {
    p.onScreenDisplay.setHudVisibility(HudVisibility.Hide, FLASH_HIDDEN_HUD);
    hudJournal().add(p.id);
    hudJournalWrite();
  } catch {}
}

/**
 * V2.11 dark-red impact at the victim's death spot (the flash's actor spot):
 * a flat stylised splat that fades out in 3 s + a few flecks. Non-gore,
 * client-side particles only (no blocks, no entities, nothing to clean up,
 * arena resets unaffected), spawned per viewer - so only the two
 * participants who chose FULL effects see it, never other players.
 */
function crimsonFx(run) {
  let ground;
  let chest;
  try {
    ground = at(run.frame, "A", [0, 0, 0.06]);
    chest = at(run.frame, "A", [0, 0, 1.0]);
  } catch {
    return;
  }
  for (const p of viewers(run)) {
    if (session(p).flashFx !== "full") continue;
    try {
      p.spawnParticle("tpvp:crimson_splat", ground);
      p.spawnParticle("tpvp:crimson_burst", chest);
    } catch {}
  }
}

/** One overlay frame change for every (non-skipped) viewer. */
function fxStep(run, u) {
  for (const p of viewers(run)) {
    const s = session(p);
    let mode;
    try {
      mode = p.inputInfo?.lastInputModeUsed;
    } catch {}
    try {
      // V2.11: the SKIP label only for a viewer who allows skipping; the dark-red vignette only in the victim's view.
      const label = s.flashSkip === false ? "" : skipText(mode);
      p.onScreenDisplay.setTitle(fxTitle(u, s.flashFx ?? "full", label, p.id === run.victimId), fxTitleOptions());
    } catch {}
  }
}

/** Overlay off + HUD back (idempotent; only undoes what a flash did). */
function endFx(p) {
  const s = session(p);
  if (fxActive.delete(p.id) || s.flashFx) {
    try {
      p.onScreenDisplay.setTitle(FX_CLEAR, { fadeInDuration: 0, stayDuration: 1, fadeOutDuration: 0, subtitle: "" });
    } catch {}
    s.flashFx = undefined;
    s.flashSkip = undefined;
    s.titleBusyUntil = 0;
    s.questHud = undefined;
  }
  if (hudJournal().has(p.id)) {
    try {
      p.onScreenDisplay.setHudVisibility(HudVisibility.Reset, FLASH_HIDDEN_HUD);
    } catch {}
    hudJournal().delete(p.id);
    hudJournalWrite();
  }
}

/**
 * SKIP: ends THIS player's viewing only. The kill, rewards and Elo were
 * settled before the flash started; the other participant keeps watching.
 * Never acts on anything but a Victory Flash (cutscenepolicy.js), never
 * during another cinematic (rank-up scene, Cosmic scene).
 * @returns {boolean} skipped
 */
export function skipFlash(player) {
  if (!player) return false;
  const id = player.id;
  const run = [...running.values()].find((r) => !r.done && (r.killerId === id || r.victimId === id) && !r.skipped.has(id));
  if (!run || !isSkippable(run.kind)) return false;
  if (now() - run.t0 < SKIP_GRACE) return false; // the press that started it / a jump still held from the fight
  if (!skipAllowed(profileOf(player))) return false; // V2.11: this player chose to always watch the whole flash
  if (inCutscene(player) || hasHold(id, OWNERS.cosmic)) return false; // another cinematic owns the screen
  run.skipped.add(id);
  try {
    player.camera.fade({ fadeColor: { red: 0, green: 0, blue: 0 }, fadeTime: { fadeInTime: 0.05, holdTime: 0.1, fadeOutTime: 0.3 } });
  } catch {}
  if (id === run.killerId) {
    busyPlayers.delete(id);
    sendKillerBack(run, player);
    resetPlayer(player, true);
  } else {
    run.victimId = undefined;
    busyPlayers.delete(id);
    holds.delete(id);
    resetPlayer(player, true);
    try {
      player.removeEffect("invisibility");
    } catch {}
    sendHome(player);
    // The killer still watching gets a stand-in to finish the scene on.
    if (!run.vanished && !run.standin && viewers(run).length) {
      const at = run.frame.a ?? run.frame.A;
      run.standin = spawnStandin({ ...run.frame, A: at }, player.name);
    }
  }
  try {
    player.onScreenDisplay.setActionBar("§7Victory Flash skipped.");
  } catch {}
  if (!viewers(run).length) restore(run, "skip");
  return true;
}

// JUMP or SNEAK (keyboard, controller or the touch buttons). The input API is
// readable while input permissions are off (the flash freezes movement).
world.afterEvents.playerButtonInput.subscribe(
  (ev) => {
    if (busyPlayers.has(ev.player.id)) skipFlash(ev.player);
  },
  { buttons: [InputButton.Jump, InputButton.Sneak], state: ButtonState.Pressed },
);

// -----------------------------------------------------------------------------
//  Disconnect / death / restart
// -----------------------------------------------------------------------------
/** A participant left or died: end their flash, drop their pending flash. */
export function flashAbortFor(playerId) {
  const pd = pending.get(playerId);
  if (pending.delete(playerId)) {
    const pl = playerById(playerId);
    if (pl) clearFlashPrompt(pl);
    settleDues(playerId, !!pd?.blocked);
  }
  for (const run of [...running.values()]) {
    // V2.10: a killer who skipped is already out of the scene - the victim keeps watching.
    if (run.killerId === playerId && run.skipped?.has(playerId)) continue;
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
  for (const run of [...running.values()]) if (!run.preview && run.killerId === e.playerId && !run.skipped?.has(e.playerId)) restore(run, "killer");
});
world.afterEvents.entityDie.subscribe((ev) => {
  try {
    if (ev.deadEntity.typeId !== "minecraft:player") return;
    const id = ev.deadEntity.id;
    // The killer's own pending flash dies with them; a running flash ends.
    if (busyPlayers.has(id) || pending.has(id)) flashAbortFor(id);
    // V2.12: a victim waiting for THIS player's flash is let go at once
    // (V2.11 kept them waiting at the death spot for a killer who was dead).
    for (const [vid, h] of [...holds]) if (h.killerId === id && !h.flashRun) releaseHeld(vid, h);
  } catch {}
});

/**
 * V2.12 watchdog: flash state that can no longer end by itself - a busy flag
 * with no running scene, a victim hold whose killer has no window and no
 * scene, or a flash input freeze with none of those behind it.
 */
export function flashStateStuck(id) {
  const inRun = [...running.values()].some((r) => r.victimId === id || (r.killerId === id && !r.skipped?.has(id)));
  if (busyPlayers.has(id) && !inRun) return true;
  const h = holds.get(id);
  if (h && h.placed && !running.has(h.flashRun ?? "") && pending.get(h.killerId)?.victimId !== id) return true;
  if (hasHold(id, OWNERS.flash) && !inRun && !h && !pending.has(id)) return true;
  return false;
}

/**
 * V2.12 central recovery hook (recovery.js): this player is in NO Victory
 * Flash state afterwards - window, victim hold, running scene (as killer the
 * scene ends for both; as victim they are let go), busy flag, flash input
 * hold, sky, overlay title and hidden HUD. Never charges Flash Elo (a
 * recovery is never the player's fault). Idempotent.
 * @returns {string[]} what was cleared (for the recovery log)
 */
export function flashRecover(player) {
  const id = player.id;
  const done = [];
  if (pending.delete(id)) {
    settleDues(id, true);
    clearFlashPrompt(player);
    done.push("flash window");
  }
  for (const [vid, h] of [...holds]) {
    if (vid === id) {
      holds.delete(vid);
      done.push("victim hold");
    } else if (h.killerId === id && !h.flashRun) {
      releaseHeld(vid, h); // the other player waiting for our (now cancelled) flash
    }
  }
  for (const run of [...running.values()]) {
    if (run.victimId === id) {
      releaseVictim(run, player); // the killer's scene goes on without them
      done.push("flash scene (victim)");
    } else if (run.killerId === id && !run.skipped?.has(id)) {
      restore(run, "abort");
      done.push("flash scene (killer)");
    }
  }
  if (busyPlayers.delete(id)) done.push("flash busy flag");
  const s = session(player);
  s.flashUntil = undefined;
  s.questHud = undefined;
  if (releaseInput(player, OWNERS.flash)) done.push("flash freeze");
  try {
    animOp(player, RESET_ANIM);
  } catch {}
  popSky(player);
  // Overlay + HUD: always cleared here (not only when our journal says so) -
  // a recovery must never leave an overlay title or a hidden HUD behind.
  fxActive.delete(id);
  try {
    player.onScreenDisplay.setTitle(FX_CLEAR, { fadeInDuration: 0, stayDuration: 1, fadeOutDuration: 0, subtitle: "" });
  } catch {}
  s.flashFx = undefined;
  s.flashSkip = undefined;
  s.titleBusyUntil = 0;
  try {
    player.onScreenDisplay.setHudVisibility(HudVisibility.Reset);
  } catch {}
  if (hudJournal().delete(id)) {
    hudJournalWrite();
    done.push("hidden HUD");
  }
  return done;
}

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
  // V2.10: an overlay / hidden HUD never outlives the flash (only players who had one are looked at).
  for (const id of [...fxActive]) {
    if (busyPlayers.has(id)) continue;
    const pl = playerById(id);
    if (pl) endFx(pl);
    else fxActive.delete(id);
  }
}, 100);

/** For combat.js: a flash participant can neither hurt nor be hurt. */
export function inFlash(playerId) {
  return busyPlayers.has(playerId);
}

/** Point helper re-export for tests. */
export { point };
