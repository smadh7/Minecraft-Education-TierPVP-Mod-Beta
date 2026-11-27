// =============================================================================
//  V2.4 Victory Flash runtime.
//
//  After a LEGIT kill (rated, not farmed) in FFA or Duels, a killer with an
//  equipped flash has CONFIG.v24.flash.windowTicks (2 s) to press SNEAK
//  (Shift / the controller's sneak button / the touch sneak button). Then a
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
//   - no custom animations: actors are moved by teleports.
//  Safety: every flash ends in restore() - camera clear, movement back,
//  invisibility removed, stand-in removed, temporary button restored - on
//  finish, death, disconnect, a hard timeout (maxTicks) and after a
//  restart (startup sweep + join cleanup).
// =============================================================================
import { world, system, InputPermissionCategory, InputButton, ButtonState, BlockPermutation, EasingType } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { session } from "./state.js";
import { profileOf } from "./data.js";
import { onV24, setFlashBusy, setVictimHold } from "./v24hooks.js";
import { onArenaExit } from "./hooks.js";
import { dim, now, msg, sound, playerById, isValid, teleport } from "./util.js";
import { equippedFlash, FLASHES } from "./cosmetics.js";
import { flashTimeline, flashTicks, flashFrame, at, point, particlePoints, linePoints, cameraShot, buttonCell, flashBlockReason } from "./flashscript.js";

const F = CONFIG.v24.flash;
const STANDIN_TYPE = "tpvp:lobby_npc";
export const FLASH_TAG = "tpvp_flash";
const TMP_KEY = "tpvp:flashtmp";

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
  try {
    killer.onScreenDisplay.setActionBar(`§d§lSNEAK §r§7for your Victory Flash: §d${def.name}`);
  } catch {}
  system.runTimeout(() => expireHold(e.victim.id, until + 5), F.windowTicks + 6);
});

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
    if (why === "too late" || why === "dead" || why === "left the arena") pending.delete(killer.id);
    return false;
  }
  pending.delete(killer.id);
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
function lock(player, on) {
  try {
    player.inputPermissions.setPermissionCategory(InputPermissionCategory.Movement, !on);
  } catch {}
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
  const run = { id, flashId: o.flashId, killerId: killer.id, victimId: o.victim?.id, arenaId: o.arenaId, t0, total, frame, steps, standin: undefined, button: undefined, done: false, timers: [], preview: o.preview };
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
  if (run.victimId) return playerById(run.victimId);
  return run.standin && isValid(run.standin) ? run.standin : undefined;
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
        const shot = cameraShot(fr, st);
        for (const p of viewers(run)) {
          try {
            p.camera.setCamera("minecraft:free", st.ease > 0 ? { ...shot, easeOptions: { easeTime: st.ease / 20, easeType: EasingType.InOutSine } } : shot);
          } catch {}
        }
        break;
      }
      case "p":
        for (const pt of particlePoints(fr, st)) {
          try {
            d.spawnParticle(st.id, pt);
          } catch {}
        }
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
    }
  } catch (e) {
    console.warn(`[TierPvP] flash step failed: ${e}`);
  }
}

function actorOp(run, op) {
  const a = actorOf(run);
  if (!a) return;
  const fr = run.frame;
  try {
    const l = a.location;
    switch (op) {
      case "face":
        a.teleport(l, { facingLocation: at(fr, "K", [0, 0, 1.6]) });
        break;
      case "back":
        a.teleport({ x: l.x + fr.f.x * 1.2, y: l.y, z: l.z + fr.f.z * 1.2 }, { facingLocation: at(fr, "K", [0, 0, 1.6]) });
        break;
      case "lift":
        a.teleport({ x: l.x + fr.f.x * 0.6, y: l.y + 0.8, z: l.z + fr.f.z * 0.6 }, { facingLocation: at(fr, "K", [0, 0, 1.6]) });
        break;
      case "drop":
        a.teleport({ x: l.x, y: Math.floor(fr.A.y), z: l.z }, { facingLocation: at(fr, "K", [0, 0, 1.6]) });
        break;
      case "shake": {
        // "no-no" head shake: look left, right, left, back
        const base = Math.atan2(fr.K.x - l.x, fr.K.z - l.z);
        [0.6, -0.6, 0.45, 0].forEach((dy, i) =>
          system.runTimeout(() => {
            try {
              if (run.done) return;
              const yaw = base + dy;
              a.teleport(a.location, { facingLocation: { x: a.location.x + Math.sin(yaw) * 3, y: a.location.y + 1.6, z: a.location.z + Math.cos(yaw) * 3 } });
            } catch {}
          }, i),
        );
        break;
      }
      case "vanish":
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
        break;
    }
  } catch {}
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
  if (run.standin) {
    try {
      run.standin.remove();
    } catch {}
    run.standin = undefined;
  }
  const k = playerById(run.killerId);
  if (k) {
    resetPlayer(k);
    if (why === "end" && !run.preview) sound(k, "random.orb", 1.4, 0.6);
  }
  if (run.victimId) {
    holds.delete(run.victimId);
    const v = playerById(run.victimId);
    if (v) {
      resetPlayer(v);
      try {
        v.removeEffect("invisibility");
      } catch {}
      sendHome(v);
    }
  }
}

/** Camera / movement / flags back to normal for one player. */
function resetPlayer(p) {
  const s = session(p);
  s.flashUntil = undefined;
  s.questHud = undefined;
  lock(p, false);
  try {
    p.camera.clear();
  } catch {}
}

// -----------------------------------------------------------------------------
//  Disconnect / death / restart
// -----------------------------------------------------------------------------
/** A participant left or died: end their flash, drop their pending flash. */
export function flashAbortFor(playerId) {
  pending.delete(playerId);
  for (const run of [...running.values()]) {
    if (run.killerId === playerId || run.victimId === playerId) {
      if (run.victimId === playerId) run.victimId = undefined; // never touch a player who left
      restore(run, "abort");
    }
  }
  const h = holds.get(playerId);
  if (h && !h.flashRun) holds.delete(playerId);
}

world.afterEvents.playerLeave.subscribe((ev) => flashAbortFor(ev.playerId));
// The killer left the arena some other way (/spawn, event cleanup...).
onArenaExit((e) => {
  for (const run of [...running.values()]) if (!run.preview && run.killerId === e.playerId) restore(run, "abort");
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
    const live = new Set([...running.values()].map((r) => r.standin?.id).filter(Boolean));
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
