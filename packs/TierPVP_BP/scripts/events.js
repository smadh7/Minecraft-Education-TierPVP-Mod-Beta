// =============================================================================
//  Timed minigame events (V2.3).
//
//  Every 5-10 minutes (random) ONE event starts in the busiest FFA arena
//  (at least CONFIG.events.minPlayers players), after a short announcement.
//  Duels, practice, lobby and the AFK garden are never touched. Only players
//  inside that FFA arena take part.
//
//  Safety rules followed by every event:
//   * all event items carry EVENT_LORE and are removed when the event ends,
//     when their holder leaves the arena, dies or disconnects (and the lobby
//     purge removes anything that slips through);
//   * effects given by an event are removed again; the Cosmic player's
//     inventory, armour and effects are snapshotted and restored;
//   * world changes (bunker, lava, Warden) are recorded in a world dynamic
//     property first, so a restart / script reload cleans them up;
//   * rewards are paid once per event (`rewarded` flags), event kills use the
//     normal anti-farm rules on top of the event multiplier.
// =============================================================================
import { pushSky, popSky } from "./skyframe.js";
import { world, system, Player, ItemStack, EquipmentSlot, EntityDamageCause, ItemLockMode, BlockVolume, StructureSaveMode, EasingType, MolangVariableMap } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { session, fightKitId } from "./state.js";
import { FFA_ARENAS, arenaById, innerBounds, mapOfArena } from "./arenas.js";
import { ffaPlayers } from "./ffa.js";
import { msg, broadcast, actionbar, title, sound, now, dim, playerById, isValid, teleport, showForm } from "./util.js";
import { ActionFormData, MessageFormData } from "@minecraft/server-ui";
import { flashBusy } from "./v24hooks.js";
import { makeItem, applyKit, heal, onBeforeInventoryReset } from "./kitapply.js";
import { OG_NETHERITE_KIT_ID, fightKit } from "./kits.js";
import { profileOf, save, onProfileLinked } from "./data.js";
import { grantUnlocks } from "./cosmetics.js";
import { adjustElo, bonusWin } from "./ranking.js";
import { updateNameTag } from "./lobby.js";
import { settings, updateSettings } from "./settings.js";
import { onArenaExit } from "./hooks.js";
import { setKillRule, setTagLine, setEventProtection, setLiquidHold, setEffectOwner, setNoStatsArena } from "./eventhooks.js";
import { liveTrapperCells } from "./kitrules.js";
import * as L from "./eventlogic.js";
import { protectSession } from "./spawnprot.js";
import { makeV28Kinds } from "./events28.js";
import { makeChaos } from "./chaos.js";
import * as CL from "./chaoslogic.js";
import { readJsonProp } from "./safestore.js";
import { holdInput, releaseInput, OWNERS } from "./inputlock.js";

const E = CONFIG.events;
const STATE_KEY = `${CONFIG.ns}:event`;
const BUNKER_ID = `${CONFIG.ns}:evt_bunker`;
const EVENT_TAG = "tpvp_event";
export const EVENT_LORE = "§8TierPvP event item";

/**
 * @typedef {object} Ev
 * @property {number} id
 * @property {string} kind
 * @property {string} arenaId
 * @property {any} arena
 * @property {{min:any,max:any}} bounds  sealed inner box of the arena
 * @property {number} start
 * @property {number} end
 * @property {Set<string>} participants
 * @property {string} [special]       murderer / sniper / bounty holder / cosmic player id
 * @property {string} [specialName]
 * @property {boolean} [cosmicPowered]
 * @property {Record<string,string>} deathFlags
 * @property {Record<string,number>} damage
 * @property {Record<string,boolean>} rewarded
 * @property {Record<string, any>} data
 */

/** @type {Ev|undefined} */
let cur;
/** @type {{kind:string, arenaId:string, at:number, forced?:boolean, opts?:any}|undefined} */
let warn;
let nextAt = 0;
let lastKind;
let seq = 0;

// -----------------------------------------------------------------------------
//  Small helpers
// -----------------------------------------------------------------------------
const rand = () => Math.random();
const ticksOf = (s) => Math.round(s * 20);
const name = (k) => L.EVENT_NAMES[k] ?? k;

function particle(id, loc) {
  try {
    dim().spawnParticle(id, loc);
  } catch {}
}

/** V2.4.1: coloured particle (colored_flame_particle / falling_dust read "variable.color"). */
function cparticle(id, loc, rgb) {
  try {
    const m = new MolangVariableMap();
    m.setColorRGB("variable.color", { red: rgb[0], green: rgb[1], blue: rgb[2] });
    dim().spawnParticle(id, loc, m);
  } catch {}
}
const C_VOID = [0.05, 0.02, 0.08];
const C_PURPLE = [0.62, 0.18, 1];
const C_TEAL = [0.2, 0.9, 0.95];

function playAt(id, loc, volume = 1, pitch = 1) {
  try {
    dim().playSound(id, loc, { volume, pitch });
  } catch {}
}

function flash(players, color, hold = 0.2) {
  for (const p of players) {
    try {
      p.camera.fade({ fadeColor: color, fadeTime: { fadeInTime: 0.1, holdTime: hold, fadeOutTime: 0.8 } });
    } catch {}
  }
}

const WHITE = { red: 1, green: 1, blue: 1 };
const RED = { red: 0.8, green: 0.05, blue: 0.05 };
const VIOLET = { red: 0.35, green: 0.05, blue: 0.6 };

/** Players currently fighting in the event arena. */
// V2.9.1 CHAOS: the orchestrator runs other kinds as CHILD events.
/** The live events right now: the running event, or CHAOS's live children. */
function evsNow() {
  if (!cur) return [];
  return cur.kind === "chaos" ? (cur.data.kids ?? []) : [cur];
}
/** The live event (or CHAOS child) of a kind. */
function evOfKind(kind) {
  return evsNow().find((e) => e.kind === kind);
}
/** Is this event (or CHAOS child) still running? (replaces `cur === ev` in deferred callbacks) */
function live(ev) {
  return !!ev && (cur === ev || (cur?.kind === "chaos" && (cur.data.kids ?? []).includes(ev)));
}
function isChaosChild(ev) {
  return !!ev?.data?.chaosParent;
}
/** An event ends itself (special left, warden dead, ...): a CHAOS child ends only itself. */
function finish(ev, reason) {
  if (isChaosChild(ev)) {
    if (live(ev)) KINDS.chaos.endChild(cur, ev, reason);
    return;
  }
  if (cur === ev) endEvent(reason);
}
function arenaPlayers(ev = cur) {
  return ev ? ffaPlayers(ev.arenaId) : [];
}

/** Arena players who were there when the event started. */
function participantsIn(ev) {
  return arenaPlayers(ev).filter((p) => ev.participants.has(p.id));
}

function isEventItem(item) {
  if (!item) return false;
  try {
    return item.getLore().includes(EVENT_LORE);
  } catch {
    return false;
  }
}

function eventItem(id, count, nameTag, lore = [], ench = undefined) {
  const item = makeItem(id, count, ench, nameTag, { lore: [...lore, EVENT_LORE] });
  try {
    item.lockMode = ItemLockMode.inventory; // cannot be dropped / moved out
  } catch {}
  // keepOnDeath stays default: with keepInventory on, the item is kept (never
  // dropped for someone else to pick up) and stripped on the arena exit.
  return item;
}

function giveItem(player, item, slot = undefined) {
  try {
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (!inv) return;
    if (slot !== undefined) inv.setItem(slot, item);
    else inv.addItem(item);
  } catch {}
}

/**
 * Event items in the hotbar / inventory (the FFA kit refill after a kill
 * wipes the inventory - these are handed back afterwards).
 * @returns {{slot:number, item:any}[]}
 */
function heldEventItems(player) {
  const out = [];
  try {
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (inv)
      for (let i = 0; i < inv.size; i++) {
        const it = inv.getItem(i);
        if (isEventItem(it)) out.push({ slot: i, item: it });
      }
  } catch {}
  return out;
}

function giveBack(player, held) {
  try {
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (!inv) return;
    for (const { slot, item } of held) {
      if (inv.getItem(slot)) inv.addItem(item);
      else inv.setItem(slot, item);
    }
  } catch {}
}

/** Re-apply an event effect for the time the event has left. */
function reEffect(player, ev, id, amplifier) {
  const left = ev.end - now();
  if (left <= 0) return;
  try {
    player.addEffect(id, left, { amplifier, showParticles: true });
  } catch {}
}

const ARMOR_SLOTS = [EquipmentSlot.Head, EquipmentSlot.Chest, EquipmentSlot.Legs, EquipmentSlot.Feet, EquipmentSlot.Offhand];

/** Remove every event item from a player (inventory + armour + offhand). */
export function stripEventItems(player) {
  if (!isValid(player)) return 0;
  let n = 0;
  try {
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (inv)
      for (let i = 0; i < inv.size; i++) {
        if (isEventItem(inv.getItem(i))) {
          inv.setItem(i, undefined);
          n++;
        }
      }
    const eq = player.getComponent("minecraft:equippable");
    if (eq)
      for (const s of ARMOR_SLOTS) {
        if (isEventItem(eq.getEquipment(s))) {
          eq.setEquipment(s, undefined);
          n++;
        }
      }
  } catch {}
  return n;
}

function removeEffects(player, ids) {
  for (const id of ids) {
    try {
      player.removeEffect(id);
    } catch {}
  }
}

/**
 * V2.8: after an event strips its buffs (Speed / Jump Boost ...), give back any
 * of those effects that the player's own fight kit grants permanently
 * (e.g. a kit with infinite Speed I keeps it after AMERICAN SHENANIGANS / CHAOS).
 */
function removeEventEffects(player, ids) {
  removeEffects(player, ids);
  try {
    const s = session(player);
    if (s.mode !== "ffa") return;
    const kit = fightKit(fightKitId(s));
    for (const e of kit?.effects ?? []) {
      if (!ids.includes(e.id)) continue;
      try {
        player.addEffect(e.id, e.dur, { amplifier: e.amp, showParticles: false });
      } catch {}
    }
  } catch {}
}

/** Find the highest non-passable block in a column (the ground). */
const PASSABLE = /air|leaves|short_grass|tall_grass|fern|flower|sapling|vine|snow_layer|mushroom|bush|torch|carpet|button|lantern|rose|tulip|orchid|dandelion|poppy|allium|bluet|daisy|lilac|peony|cornflower|lily|deadbush|seagrass|kelp|web|light_block|structure_void|lava|water/;
function groundY(x, z, top, bottom) {
  const d = dim();
  for (let y = top; y >= bottom; y--) {
    try {
      const b = d.getBlock({ x, y, z });
      if (!b) return undefined;
      if (!PASSABLE.test(b.typeId)) return y + 1;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

// -----------------------------------------------------------------------------
//  Persistence (restart / reload cleanup)
// -----------------------------------------------------------------------------
function persist(extra) {
  try {
    const prev = readPersisted() ?? {};
    world.setDynamicProperty(STATE_KEY, JSON.stringify({ ...prev, ...extra }));
  } catch (e) {
    console.warn(`[TierPvP] event state save failed: ${e}`);
  }
}

function readPersisted() {
  try {
    const raw = world.getDynamicProperty(STATE_KEY);
    return typeof raw === "string" ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

function clearPersisted() {
  try {
    world.setDynamicProperty(STATE_KEY, undefined);
  } catch {}
}

/**
 * Undo whatever a (possibly interrupted) event left in the world. Returns
 * true when everything is clean. Idempotent; parts that need an unloaded
 * chunk stay pending and are retried.
 */
function cleanupWorld(st) {
  let clean = true;
  if (st.bunker) {
    if (restoreBunker(st.bunker)) delete st.bunker;
    else clean = false;
  }
  if (st.lava) {
    if (drainLava(st.lava)) delete st.lava;
    else clean = false;
  }
  if (st.mobs) {
    removeEventEntities();
    delete st.mobs;
  }
  return clean;
}

let pendingCleanup = false;
function tryPendingCleanup() {
  const st = readPersisted();
  if (!st || cur) {
    pendingCleanup = !!st && !cur;
    return;
  }
  if (cleanupWorld(st)) {
    clearPersisted();
    pendingCleanup = false;
    console.log("[TierPvP] event leftovers cleaned up");
  } else {
    try {
      world.setDynamicProperty(STATE_KEY, JSON.stringify(st));
    } catch {}
  }
}

function removeEventEntities() {
  try {
    for (const e of dim().getEntities({ tags: [EVENT_TAG] })) {
      try {
        e.remove();
      } catch {}
    }
  } catch {}
}

// -----------------------------------------------------------------------------
//  Scheduler
// -----------------------------------------------------------------------------
function scheduleNext(t = now()) {
  nextAt = t + L.nextGapTicks(rand, E.minGapSeconds, E.maxGapSeconds);
}

function candidateArenas() {
  return FFA_ARENAS.map((a) => ({ id: a.id, count: ffaPlayers(a.id).length, ready: !!a.ready && !a.building }));
}

/** Announce, then start `kind` in `arenaId` after the warning. */
function announce(kind, arenaId, forced = false, opts = undefined) {
  const arena = arenaById(arenaId);
  if (!arena) return false;
  const secs = E.warningSeconds;
  warn = { kind, arenaId, at: now() + ticksOf(secs), forced, opts };
  broadcast(`§6[Event] §e§l${name(kind)}§r §7starts in §f${secs}s §7in §f${arena.name} FFA§7! ${BLURB[kind] ?? ""}`);
  for (const p of ffaPlayers(arenaId)) {
    title(p, `§e§l${name(kind)}`, `§7Event in §f${secs}s§7 - ${BLURB[kind] ?? ""}`, 5, 50, 10);
    sound(p, "note.pling", 0.6);
  }
  return true;
}

const BLURB = {
  nuke: "§7Reach the bunker or be eliminated.",
  elo_nuke: "§7Outside the bunker = lose 30 Elo.",
  murderer: "§7Someone gets Strength V.",
  sniper: "§7Someone gets a one-shot bow.",
  lava: "§7The floor turns to lava. Get high!",
  warden: "§7Kill BOBBY for +30 Elo.",
  bounty: "§7Hit the bounty holder to steal it.",
  cosmic: "§7Someone ascends. Survive.",
  og_netherite: "§7Everyone gets the ORIGINAL NethOP kit for 60s. No Elo.",
  red_blue: "§7Two teams, no friendly fire. Most kills wins.",
  american: "§7Fireworks, Jump Boost and Eagle Dashes.",
  war: "§7Two armies. Kill the enemy General.",
  chaos: "§7EVERY event, one phase after another.",
  huss: "§7Hot potato - don't hold it at the end.",
  rlgl: "§7Move on red = out. PvP off.",
  zombies: "§7Survive the zombie waves.",
  elo_rain: "§aElo drops rain from the sky!",
  death_note: "§7One player gets a one-use note. Deaths cost 2 Elo.",
};

function loop() {
  // The loop runs every 2 ticks; round down to an even tick so every
  // "t % N === 0" (N even) check fires even if the interval began on an odd tick.
  const t = now() & ~1;
  if (pendingCleanup && t % 100 < 2) tryPendingCleanup();
  if (cur) {
    // V2.8 softlock guard: no event can run (and hold its players) forever,
    // whatever its own end time says.
    if (t - cur.start > ticksOf(E.maxEventSeconds ?? 600)) {
      console.warn(`[TierPvP] softlock recovery (auto): event ${cur.kind} ran over ${E.maxEventSeconds ?? 600}s - ended`);
      endEvent("watchdog");
      return;
    }
    try {
      KINDS[cur.kind].tick?.(cur, t);
    } catch (e) {
      console.warn(`[TierPvP] event ${cur?.kind} tick: ${e}`);
    }
    if (cur && t >= cur.end) endEvent("time");
    return;
  }
  if (warn) {
    if (t < warn.at) {
      const left = Math.ceil((warn.at - t) / 20);
      if ((warn.at - t) % 20 < 2) for (const p of ffaPlayers(warn.arenaId)) actionbar(p, `§e${name(warn.kind)} §7in §f${left}s`);
      return;
    }
    const w = warn;
    warn = undefined;
    beginEvent(w);
    return;
  }
  if (!settings().eventsEnabled || pendingCleanup) return;
  if (nextAt === 0) scheduleNext(t);
  if (t < nextAt) return;
  const arenaId = L.pickArena(candidateArenas(), E.minPlayers);
  if (!arenaId) {
    nextAt = t + ticksOf(E.retrySeconds);
    return;
  }
  const kind = L.pickKind(L.weightsForMap(E.weights, mapOfArena(arenaById(arenaId))?.noEvents), rand, lastKind);
  if (!kind || !announce(kind, arenaId)) nextAt = t + ticksOf(E.retrySeconds);
}

function beginEvent(w) {
  const arena = arenaById(w.arenaId);
  const players = ffaPlayers(w.arenaId);
  if (!arena || !arena.ready || players.length < (w.forced ? 1 : E.minPlayers)) {
    broadcast(`§6[Event] §7${name(w.kind)} cancelled - not enough players.`);
    nextAt = now() + ticksOf(E.retrySeconds);
    return;
  }
  /** @type {Ev} */
  const ev = {
    id: ++seq,
    kind: w.kind,
    arenaId: arena.id,
    arena,
    bounds: innerBounds(arena),
    start: now(),
    end: now() + 20,
    participants: new Set(players.map((p) => p.id)),
    deathFlags: {},
    damage: {},
    rewarded: {},
    data: { opts: w.opts },
  };
  cur = ev;
  persist({ kind: ev.kind, arenaId: ev.arenaId, t: Date.now() });
  let ok = false;
  try {
    ok = KINDS[ev.kind].start(ev, players) !== false;
  } catch (e) {
    console.warn(`[TierPvP] event ${ev.kind} start failed: ${e}`);
  }
  if (!ok) {
    endEvent("failed");
    return;
  }
  console.log(`[TierPvP] event ${ev.kind} started in ${ev.arenaId} (${players.length} players)`);
}

/** End the running event (any reason). Always cleans up. */
export function endEvent(reason = "time") {
  const ev = cur;
  if (!ev) return;
  try {
    KINDS[ev.kind].end?.(ev, reason);
  } catch (e) {
    console.warn(`[TierPvP] event ${ev.kind} end: ${e}`);
  }
  // Common safety net: no event item / name line survives the event.
  for (const p of world.getAllPlayers()) {
    if (ev.participants.has(p.id) || p.id === ev.special) stripEventItems(p);
    setTagLine(p.id, undefined);
  }
  for (const id of ev.participants) {
    const p = playerById(id);
    if (p) updateNameTag(p);
  }
  cur = undefined;
  lastKind = ev.kind;
  const st = readPersisted();
  if (st && (st.bunker || st.lava)) {
    pendingCleanup = true; // something could not be undone yet (unloaded chunk)
    tryPendingCleanup();
  } else {
    if (st?.mobs) removeEventEntities();
    clearPersisted();
  }
  scheduleNext();
  if (reason !== "failed") for (const p of ffaPlayers(ev.arenaId)) actionbar(p, `§7${name(ev.kind)} §8ended`);
  console.log(`[TierPvP] event ${ev.kind} ended (${reason})`);
}

// -----------------------------------------------------------------------------
//  Shared hooks
// -----------------------------------------------------------------------------
setKillRule((victim, killer) => {
  const ev = cur;
  if (!ev || session(victim).arenaId !== ev.arenaId) return undefined;
  // V2.9.1 CHAOS: every live child event is asked, exactly ONE rule rates the
  // kill (chaoslogic.mergeKill) - scales never stack, nothing is paid twice.
  const evs = evsNow();
  let r;
  let src = ev;
  if (ev.kind === "chaos") {
    const m = CL.mergeKill(evs.map((k) => ({ kind: k.kind, r: L.resolveKill(k, victim.id, killer?.id, E) })));
    r = m.r ?? {};
    src = evs.find((k) => k.kind === m.kind) ?? ev;
  } else r = L.resolveKill(ev, victim.id, killer?.id, E) ?? {};
  for (const k of evs) delete k.deathFlags[victim.id];
  delete ev.deathFlags[victim.id];
  // The kit refill after a kill clears the killer's inventory and effects:
  // remember their event items / powers and hand them back right after.
  const killerHeld = killer && isValid(killer) && ev.participants.has(killer.id) ? heldEventItems(killer) : [];
  const regrant = () => {
    if (cur !== ev || !killer || !isValid(killer) || session(killer).arenaId !== ev.arenaId) return;
    if (killerHeld.length) giveBack(killer, killerHeld.filter((h) => !heldEventItems(killer).some((x) => x.item.nameTag === h.item.nameTag)));
    for (const k of evsNow()) KINDS[k.kind].regrant?.(k, killer);
  };
  return {
    unrated: r.unrated,
    winnerScale: r.winnerScale,
    loserScale: r.loserScale,
    loserFixed: r.loserFixed, // V2.12 DEATH NOTE
    flatLoss: r.flatLoss,
    note: r.note,
    noRefill: r.noRefill,
    noStats: r.noStats,
    after: () => {
      regrant();
      for (const k of evsNow()) KINDS[k.kind].onKill?.(k, victim, killer);
      if (!r.cosmicKilled || !live(src) || src.rewarded.cosmicDeath) return;
      src.rewarded.cosmicDeath = true;
      const killerName = killer?.name ?? "the arena";
      for (const p of arenaPlayers(ev)) p.sendMessage(`§d§l* §r§d${src.specialName} §7fell to §f${killerName}§7!`);
      if (r.slowKiller && isValid(killer)) {
        try {
          killer.addEffect("slowness", 200, { amplifier: 1, showParticles: true });
        } catch {}
        msg(killer, "§dKillsteal! §7Slowness II for 10s.");
      }
      if (r.bonus) {
        const top = playerById(r.bonus.id);
        const gain = bonusWin({ winnerId: r.bonus.id, winnerName: top?.name ?? "?", loserId: victim.id, loserName: victim.name, kitId: session(victim).kitId ?? "sword", scale: r.bonus.scale, note: `§dTOP DAMAGE ${r.bonus.scale}x` });
        if (top) msg(top, `§dMost damage on the Cosmic player: §a+${gain} Elo`);
      }
    },
  };
});

setEventProtection((loc, arenaId) => {
  if (cur?.arenaId !== arenaId) return false;
  return evsNow().some((k) => !!k.data?.layout && L.insideBox(loc, k.data.layout.box));
});

setLiquidHold((arenaId) => !!cur && cur.arenaId === arenaId && !!evOfKind("lava"));

// V2.8: OG NETHERITE arena = no normal stats, no rated combat logs (V2.9.1: also as a CHAOS phase).
setNoStatsArena((arenaId) => !!cur && cur.arenaId === arenaId && !!evOfKind("og_netherite"));

// V2.4: effects an event grants itself are left to the event on a kill
// refill (it re-applies them for exactly the time the event has left).
setEffectOwner((player, effectId) => !!player && evsNow().some((ev) => ownsEffectIn(ev, player, effectId)));

/** Does event `ev` (a plain event or a CHAOS child) own this effect of the player? */
function ownsEffectIn(ev, player, effectId) {
  if (KINDS[ev.kind]?.ownsEffect) return !!KINDS[ev.kind].ownsEffect(ev, player, effectId); // V2.8 (WAR Generals)
  if (player.id !== ev.special) return false;
  if (ev.kind === "murderer") return effectId === "strength";
  if (ev.kind === "sniper") return effectId === "jump_boost";
  if (ev.kind === "cosmic") return COSMIC_EFFECTS.includes(effectId);
  return false;
}

onArenaExit((e) => {
  const ev = cur;
  if (!ev || e.arenaId !== ev.arenaId) return;
  // Deferred: on a death the kill rule (ffa.js) must still see the event state.
  system.run(() => {
    if (cur !== ev) return;
    const p = playerById(e.playerId);
    if (p) {
      stripEventItems(p);
      setTagLine(p.id, undefined);
      updateNameTag(p);
    }
    try {
      KINDS[ev.kind].exit?.(ev, e.playerId, e.reason);
    } catch (err) {
      console.warn(`[TierPvP] event exit: ${err}`);
    }
    ev.participants.delete(e.playerId);
  });
});

world.afterEvents.playerLeave.subscribe((ev) => {
  if (cur && (cur.participants.has(ev.playerId) || cur.special === ev.playerId)) {
    const e = cur;
    try {
      KINDS[e.kind].exit?.(e, ev.playerId, "leave");
    } catch {}
    e.participants.delete(ev.playerId);
  }
});

// Safety: never stay frozen / with a camera override after a restart,
// reload or disconnect during the Cosmic cutscene.
const FROZEN_KEY = `${CONFIG.ns}:event:frozen`;
function setFrozenRecord(id) {
  try {
    world.setDynamicProperty(FROZEN_KEY, id);
  } catch {}
}
function checkFrozen(p) {
  try {
    if (world.getDynamicProperty(FROZEN_KEY) !== p.id) return;
  } catch {
    return;
  }
  const ce = evOfKind("cosmic");
  if (ce && ce.special === p.id && ce.data.phase === "cutscene") return;
  unfreeze(p);
  setFrozenRecord(undefined);
}
world.afterEvents.playerSpawn.subscribe((ev) => {
  checkFrozen(ev.player);
  // Leftover event gear (restart / reload mid-event, a death): never outside a live event.
  if (!(cur && cur.participants.has(ev.player.id) && session(ev.player).arenaId === cur.arenaId)) stripEventItems(ev.player);
});

world.beforeEvents.entityHurt.subscribe((ev) => {
  const e = cur;
  if (!e) return;
  const victim = ev.hurtEntity;
  if (!(victim instanceof Player)) return;
  const vs = session(victim);
  if (vs.mode !== "ffa" || vs.arenaId !== e.arenaId) return;
  const cause = ev.damageSource.cause;
  const src = ev.damageSource.damagingEntity;
  const attacker = src instanceof Player ? src : undefined;
  const k = KINDS[e.kind];
  if (k.beforeHurt && k.beforeHurt(e, ev, victim, attacker, cause) === false) ev.cancel = true;
});

world.afterEvents.entityHurt.subscribe((ev) => {
  const e = cur;
  if (!e) return;
  const victim = ev.hurtEntity;
  const src = ev.damageSource.damagingEntity;
  const attacker = src instanceof Player ? src : undefined;
  KINDS[e.kind].afterHurt?.(e, victim, attacker, ev.damage, ev.damageSource);
});

world.afterEvents.entityDie.subscribe((ev) => {
  const e = cur;
  if (!e) return;
  KINDS[e.kind].entityDie?.(e, ev.deadEntity, ev.damageSource);
});

world.beforeEvents.itemUse.subscribe((ev) => {
  const e = cur;
  if (!e || !KINDS[e.kind].itemUse) return;
  if (!isEventItem(ev.itemStack)) return;
  ev.cancel = true;
  const player = ev.source;
  const item = ev.itemStack;
  system.run(() => {
    if (cur === e) KINDS[e.kind].itemUse?.(e, player, item); // CHAOS fans this out to its children
  });
});

world.afterEvents.projectileHitEntity.subscribe((ev) => {
  const e = cur;
  if (!e) return;
  let hit;
  try {
    hit = ev.getEntityHit()?.entity;
  } catch {}
  KINDS[e.kind].projectileHit?.(e, ev.projectile, ev.source, ev.location, hit);
});

world.afterEvents.projectileHitBlock.subscribe((ev) => {
  const e = cur;
  if (!e) return;
  KINDS[e.kind].projectileHit?.(e, ev.projectile, ev.source, ev.location, undefined);
});

/** Eliminate a participant (counts as a death in FFA). */
function eliminate(ev, p, flag, source = undefined) {
  const s = session(p);
  s.protectedUntil = 0;
  if (flag) ev.deathFlags[p.id] = flag;
  // A totem in either hand would cancel the elimination: the blast takes it.
  try {
    const eq = p.getComponent("minecraft:equippable");
    for (const slot of [EquipmentSlot.Offhand, EquipmentSlot.Mainhand]) if (eq?.getEquipment(slot)?.typeId === "minecraft:totem_of_undying") eq.setEquipment(slot, undefined);
  } catch {}
  try {
    if (source && isValid(source)) p.applyDamage(100000, { cause: EntityDamageCause.override, damagingEntity: source });
    else p.kill();
  } catch {
    try {
      p.kill();
    } catch {}
  }
}

/** Pick the special player at random. */
function pickSpecial(ev, players) {
  const p = L.pickOne(players, rand);
  if (!p) return undefined;
  ev.special = p.id;
  ev.specialName = p.name;
  return p;
}

function shout(ev, line) {
  for (const p of arenaPlayers(ev)) p.sendMessage(line);
}

// =============================================================================
//  A + B. NUKE / ELO NUKE
// =============================================================================
function findBunkerSite(ev, size) {
  const a = ev.arena;
  const c = a.center;
  const cands = L.bunkerCandidates(c, rand, 16, E.nuke.minDist, E.nuke.maxDist);
  let fallback;
  for (const cand of cands) {
    const g = groundY(cand.x, cand.z, a.floorY + 8, a.floorY - 2);
    if (g === undefined || g > a.floorY + 4) continue;
    const door = L.doorTowards(cand, c);
    const lay = L.bunkerLayout({ x: cand.x, y: g, z: cand.z }, size, door, 4);
    if (!L.boxInside(lay.box, ev.bounds, 1)) continue;
    fallback ??= lay;
    const gEnd = groundY(Math.floor(lay.door.x), Math.floor(lay.door.z), g + 4, g - 4);
    if (gEnd !== undefined && Math.abs(gEnd - g) <= 1) return lay;
  }
  return fallback;
}

function buildBunker(lay) {
  const d = dim();
  try {
    world.structureManager.delete(BUNKER_ID);
  } catch {}
  world.structureManager.createFromWorld(BUNKER_ID, d, lay.box.min, lay.box.max, { saveMode: StructureSaveMode.World, includeEntities: false, includeBlocks: true });
  persist({ bunker: { min: lay.box.min, max: lay.box.max }, mobs: false });
  for (const b of lay.blocks) {
    try {
      d.setBlockType({ x: b.x, y: b.y, z: b.z }, b.b);
    } catch {}
  }
}

/** Put the snapshot back. False = not loaded yet (retry later). */
function restoreBunker(info) {
  const d = dim();
  try {
    if (!d.isChunkLoaded(info.min) || !d.isChunkLoaded(info.max)) return false;
    if (!world.structureManager.get(BUNKER_ID)) return true; // nothing to restore
    world.structureManager.place(BUNKER_ID, d, info.min);
    world.structureManager.delete(BUNKER_ID);
  } catch (e) {
    console.warn(`[TierPvP] bunker restore failed: ${e}`);
    return false;
  }
  // Anyone now inside restored blocks goes to a free spawn.
  for (const p of world.getAllPlayers()) {
    if (!L.insideBox(p.location, info)) continue;
    try {
      const head = d.getBlock({ x: Math.floor(p.location.x), y: Math.floor(p.location.y + 1), z: Math.floor(p.location.z) });
      const feet = d.getBlock({ x: Math.floor(p.location.x), y: Math.floor(p.location.y), z: Math.floor(p.location.z) });
      if ((head && !PASSABLE.test(head.typeId)) || (feet && !PASSABLE.test(feet.typeId))) {
        const a = arenaById(session(p).arenaId ?? "");
        const sp = a?.ffaSpawns?.[0];
        if (sp) {
          teleport(p, sp.pos, sp.look);
          protectSession(session(p), now()); // V2.8: a re-spawn = spawn protection
        }
      }
    } catch {}
  }
  return true;
}

function nukeKind(elo) {
  return {
    start(ev) {
      const size = elo ? E.nuke.eloNukeSize : E.nuke.size;
      const lay = findBunkerSite(ev, size);
      if (!lay) {
        broadcast("§6[Event] §7No safe bunker spot found, event skipped.");
        return false;
      }
      buildBunker(lay);
      ev.data.layout = lay;
      ev.data.boomAt = ev.start + ticksOf(E.nuke.seconds);
      ev.end = ev.data.boomAt + 60;
      const players = arenaPlayers(ev);
      // anyone standing where a wall went: out to the door
      for (const p of players) {
        try {
          const b = dim().getBlock({ x: Math.floor(p.location.x), y: Math.floor(p.location.y), z: Math.floor(p.location.z) });
          if (b && !PASSABLE.test(b.typeId)) teleport(p, lay.door);
        } catch {}
      }
      flash(players, RED, 0.15);
      for (const p of players) {
        title(p, elo ? "§5§l! ELO NUKE !" : "§4§l! NUKE !", `§fGet into the bunker! §e${E.nuke.seconds}s`, 0, 50, 10);
        sound(p, "mob.wither.spawn", 1, 0.7);
      }
      shout(ev, elo ? `§5§lELO NUKE! §r§7Outside the bunker when it hits = eliminated and §c-${E.nuke.eloLossMin === E.nuke.eloLossMax ? E.nuke.eloLossMin : `${E.nuke.eloLossMin}-${E.nuke.eloLossMax}`} Elo§7. Bunker fits ~${lay.capacity}.` : `§4§lNUKE! §r§7Anyone outside the bunker is eliminated (last damager gets ${E.nuke.killScale}x Elo). Bunker fits ~${lay.capacity}.`);
    },
    tick(ev, t) {
      const lay = ev.data.layout;
      if (!ev.data.boomed) {
        if (t % 6 === 0) for (let y = 4; y <= 14; y += 2) particle("minecraft:endrod", { x: lay.center.x, y: lay.center.y + y, z: lay.center.z });
        if ((ev.data.boomAt - t) % 20 < 2) {
          const left = Math.ceil((ev.data.boomAt - t) / 20);
          for (const p of arenaPlayers(ev)) {
            const safe = L.inBunker(p.location, lay);
            const dist = Math.round(Math.hypot(p.location.x - lay.center.x, p.location.z - lay.center.z));
            actionbar(p, safe ? `§a§lSAFE §r§7- impact in §f${left}s` : `§c§l${left}s §r§7- bunker §f${dist}m §7away (follow the light beam)`);
            sound(p, left <= 3 ? "note.bass" : "note.pling", left <= 3 ? 0.5 : 1.2, left <= 3 ? 1 : 0.6);
          }
        }
        if (t >= ev.data.boomAt) detonate(ev, elo);
      }
    },
    end(ev) {
      const st = readPersisted();
      if (st?.bunker && restoreBunker(st.bunker)) persist({ bunker: undefined });
      ev.data.layout = undefined;
    },
  };
}

function detonate(ev, elo) {
  if (ev.data.boomed) return; // V2.12: one blast per event, ever
  ev.data.boomed = true;
  const lay = ev.data.layout;
  const players = arenaPlayers(ev);
  flash(players, WHITE, 0.6);
  const c = ev.arena.center;
  for (let i = 0; i < 6; i++) particle("minecraft:huge_explosion_emitter", { x: c.x + (rand() - 0.5) * 40, y: ev.arena.floorY + 3 + rand() * 6, z: c.z + (rand() - 0.5) * 40 });
  for (const p of players) sound(p, "random.explode", 0.6, 1);
  let out = 0;
  let safe = 0;
  for (const p of players) {
    if (!ev.participants.has(p.id)) continue; // joined after the warning: spared
    if (L.inBunker(p.location, lay)) {
      safe++;
      msg(p, "§aYou survived the blast!");
      continue;
    }
    out++;
    if (elo) {
      // V2.12: the Elo loss is applied at most once per player per event.
      const hit = (ev.data.nuked ??= []);
      if (hit.includes(p.id)) continue;
      hit.push(p.id);
      const prof = adjustLoss(p);
      eliminate(ev, p, "elo_nuke");
      msg(p, prof.placed ? `§5ELO NUKE: §c-${-prof.applied} Elo` : "§5ELO NUKE §7(no Elo lost during placement)");
    } else eliminate(ev, p, "nuke");
  }
  shout(ev, `§6${elo ? "ELO NUKE" : "NUKE"}: §f${out} §7eliminated, §f${safe} §7survived in the bunker.`);
}

/** ELO NUKE: exactly 30 Elo (V2.12; config nuke.eloLossMin/Max), never below 0. */
function adjustLoss(p) {
  const loss = L.eloNukeLoss(rand, profileOf(p).elo, E.nuke.eloLossMin, E.nuke.eloLossMax);
  return adjustElo(p.id, p.name, -loss, "§5ELO NUKE");
}

// =============================================================================
//  C. MURDERER
// =============================================================================
const murderer = {
  start(ev, players) {
    const m = pickSpecial(ev, players);
    if (!m) return false;
    ev.end = ev.start + ticksOf(E.murderer.seconds);
    try {
      m.addEffect("strength", ticksOf(E.murderer.seconds), { amplifier: E.murderer.strengthLevel - 1, showParticles: true });
    } catch {}
    setTagLine(m.id, "§4§l[MURDERER]");
    updateNameTag(m);
    for (const p of arenaPlayers(ev)) {
      title(p, "§4§lMURDERER", p.id === m.id ? "§fYou have §cStrength V §ffor 20s!" : `§c${m.name} §fhas Strength V - run!`, 0, 50, 10);
      sound(p, "mob.wither.ambient", 1, 0.8);
    }
    shout(ev, `§4§lMURDERER: §r§c${m.name} §7has Strength V for ${E.murderer.seconds}s. Their kills give ${E.murderer.killScale}x Elo.`);
  },
  tick(ev, t) {
    const m = playerById(ev.special ?? "");
    if (m && t % 10 === 0) particle("minecraft:villager_angry", { x: m.location.x, y: m.location.y + 2.3, z: m.location.z });
  },
  regrant(ev, p) {
    if (p.id === ev.special) reEffect(p, ev, "strength", E.murderer.strengthLevel - 1);
  },
  exit(ev, id) {
    if (id === ev.special) {
      const m = playerById(id);
      if (m) removeEffects(m, ["strength"]);
      shout(ev, "§7The murderer is gone.");
      finish(ev, "special-left");
    }
  },
  end(ev) {
    const m = playerById(ev.special ?? "");
    if (m) {
      removeEffects(m, ["strength"]);
      msg(m, "§7Your Strength V wore off.");
    }
  },
};

/** Sneaking with a shield in a hand = shield raised (Bedrock). */
function holdsRaisedShield(p) {
  try {
    if (!p.isSneaking) return false;
    const eq = p.getComponent("minecraft:equippable");
    return [EquipmentSlot.Offhand, EquipmentSlot.Mainhand].some((s) => eq?.getEquipment(s)?.typeId === "minecraft:shield");
  } catch {
    return false;
  }
}

// =============================================================================
//  D. SNIPER
// =============================================================================
const sniper = {
  start(ev, players) {
    const s = pickSpecial(ev, players);
    if (!s) return false;
    ev.end = ev.start + ticksOf(E.sniper.seconds);
    giveItem(s, eventItem("minecraft:bow", 1, "§c§lSNIPER BOW", ["§7One shot, one kill.", "§7Breaks shields."], { infinity: 1, power: 5 }));
    giveItem(s, eventItem("minecraft:arrow", 1, "§cSniper Arrow"));
    try {
      s.addEffect("jump_boost", ticksOf(E.sniper.seconds), { amplifier: E.sniper.jumpLevel - 1, showParticles: true });
    } catch {}
    setTagLine(s.id, "§c§l[SNIPER]");
    updateNameTag(s);
    for (const p of arenaPlayers(ev)) {
      title(p, "§c§lSNIPER", p.id === s.id ? "§fOne-shot bow + Jump Boost V for 30s" : `§c${s.name} §fhas a one-shot bow!`, 0, 50, 10);
      sound(p, "random.bow", 1, 0.6);
    }
    shout(ev, `§c§lSNIPER: §r§f${s.name} §7has a one-shot bow that breaks shields (${E.sniper.seconds}s). Their kills give ${E.sniper.killScale}x Elo.`);
  },
  beforeHurt(ev, hurt, victim, attacker) {
    // One shot: any arrow from the sniper is lethal.
    const proj = hurt.damageSource.damagingProjectile;
    if (!attacker || attacker.id !== ev.special || !proj || proj.typeId !== "minecraft:arrow" || victim.id === attacker.id) return;
    if (holdsRaisedShield(victim)) return; // the shot breaks the shield instead (projectileHit)
    hurt.damage = 1000;
  },
  projectileHit(ev, projectile, source, loc, hit) {
    if (!(hit instanceof Player) || !source || source.id !== ev.special || hit.id === source.id) return;
    if (projectile?.typeId !== "minecraft:arrow") return;
    // A raised shield blocks the arrow - the sniper shot breaks it.
    try {
      if (!holdsRaisedShield(hit)) return;
      const eq = hit.getComponent("minecraft:equippable");
      for (const slot of [EquipmentSlot.Offhand, EquipmentSlot.Mainhand]) {
        if (eq?.getEquipment(slot)?.typeId === "minecraft:shield") {
          eq.setEquipment(slot, undefined);
          sound(hit, "random.break", 0.8);
          playAt("random.break", hit.location);
          msg(hit, "§cThe sniper shot broke your shield!");
          break;
        }
      }
    } catch {}
  },
  regrant(ev, p) {
    if (p.id === ev.special) reEffect(p, ev, "jump_boost", E.sniper.jumpLevel - 1);
  },
  exit(ev, id) {
    if (id === ev.special) {
      const s = playerById(id);
      if (s) removeEffects(s, ["jump_boost"]);
      shout(ev, "§7The sniper is gone.");
      finish(ev, "special-left");
    }
  },
  end(ev) {
    const s = playerById(ev.special ?? "");
    if (s) {
      stripEventItems(s);
      removeEffects(s, ["jump_boost"]);
      msg(s, "§7The sniper bow is gone.");
    }
  },
};

// =============================================================================
//  E. FLOOR IS LAVA
// =============================================================================
function lavaBox(ev, layers) {
  const b = ev.bounds;
  return { min: { x: b.min.x, y: b.min.y, z: b.min.z }, max: { x: b.max.x, y: Math.min(b.max.y - 2, ev.arena.floorY + layers + 1), z: b.max.z } };
}

function placeLavaLayer(ev, y) {
  const b = ev.bounds;
  const vol = new BlockVolume({ x: b.min.x, y, z: b.min.z }, { x: b.max.x, y, z: b.max.z });
  try {
    dim().fillBlocks(vol, "minecraft:lava", { blockFilter: { includeTypes: ["minecraft:air"] }, ignoreChunkBoundErrors: true });
  } catch (e) {
    console.warn(`[TierPvP] lava layer failed: ${e}`);
  }
}

/** Remove all lava in the box, then put living Trappers' liquids back. */
function drainLava(info) {
  const d = dim();
  try {
    if (!d.isChunkLoaded(info.min) || !d.isChunkLoaded(info.max)) return false;
  } catch {
    return false;
  }
  const keep = [];
  for (const c of liveTrapperCells(info.arenaId ?? "")) {
    try {
      const b = d.getBlock(c);
      if (b && (b.typeId === "minecraft:lava" || b.typeId === "minecraft:water")) {
        const depth = b.permutation.getState("liquid_depth");
        if (depth === undefined || depth === 0) keep.push({ c, t: b.typeId });
      }
    } catch {}
  }
  try {
    for (const s of L.slabs(info.min, info.max)) d.fillBlocks(new BlockVolume(s.min, s.max), "minecraft:air", { blockFilter: { includeTypes: ["minecraft:lava", "minecraft:flowing_lava"] }, ignoreChunkBoundErrors: true });
  } catch (e) {
    console.warn(`[TierPvP] lava drain failed: ${e}`);
    return false;
  }
  for (const k of keep) {
    if (k.t !== "minecraft:lava") continue;
    try {
      d.setBlockType(k.c, k.t);
    } catch {}
  }
  return true;
}

function inLava(p) {
  try {
    const d = dim();
    const x = Math.floor(p.location.x);
    const z = Math.floor(p.location.z);
    const y = Math.floor(p.location.y);
    for (const dy of [0, 1]) {
      const t = d.getBlock({ x, y: y + dy, z })?.typeId ?? "";
      if (t === "minecraft:lava" || t === "minecraft:flowing_lava") return true;
    }
  } catch {}
  return false;
}

/** V2.9.1 CHAOS lava: half height, 3 s hold, drains layer by layer, no damage. */
function chaosLavaCfg(ev) {
  return { peak: ev.data.peak, ...CL.CHAOS_LAVA };
}
function chaosLavaStart(ev, players) {
  const c = E.lava;
  ev.data.peak = CL.chaosLavaPeak(c.maxLayers);
  ev.data.layers = 0;
  ev.end = ev.start + CL.chaosLavaTicks(chaosLavaCfg(ev)) + 20;
  persist({ lava: { ...lavaBox(ev, ev.data.peak), arenaId: ev.arenaId } });
  for (const p of players) giveItem(p, eventItem("minecraft:wind_charge", c.windCharges, "§bEvent Wind Charge"));
  for (const p of arenaPlayers(ev)) {
    title(p, "§6§lFLOOR IS LAVA", `§fRises ${ev.data.peak} blocks, holds 3s, drains - no lava damage`, 0, 50, 10);
    sound(p, "bucket.empty_lava", 1, 1);
  }
}
function chaosLavaTick(ev, t) {
  const s = CL.chaosLavaLevel(t - ev.start, chaosLavaCfg(ev));
  while (ev.data.layers < s.level) {
    ev.data.layers++;
    placeLavaLayer(ev, ev.arena.floorY + ev.data.layers);
    for (const p of arenaPlayers(ev)) actionbar(p, `§6Lava level §f${ev.data.layers}§7/${ev.data.peak}`);
    playAt("bucket.fill_lava", ev.arena.center, 2, 0.6);
  }
  while (ev.data.layers > s.level) {
    const y = ev.arena.floorY + ev.data.layers;
    const b = ev.bounds;
    // One layer at a time from the top; a layer that cannot be drained yet stays in the persisted box (end / restart cleanup).
    drainLava({ min: { x: b.min.x, y, z: b.min.z }, max: { x: b.max.x, y, z: b.max.z }, arenaId: ev.arenaId });
    ev.data.layers--;
    if (ev.data.layers) for (const p of arenaPlayers(ev)) actionbar(p, `§aLava draining §f${ev.data.layers}§7/${ev.data.peak}`);
  }
  if (s.done) finish(ev, "time");
}

const lava = {
  start(ev, players) {
    const c = E.lava;
    if (ev.data.chaosLava) return chaosLavaStart(ev, players);
    ev.end = ev.start + ticksOf(c.seconds);
    ev.data.layers = 0;
    persist({ lava: { ...lavaBox(ev, c.maxLayers), arenaId: ev.arenaId } });
    for (const p of players) giveItem(p, eventItem("minecraft:wind_charge", c.windCharges, "§bEvent Wind Charge"));
    for (const p of arenaPlayers(ev)) {
      title(p, "§6§lFLOOR IS LAVA", "§fThe lava rises - get high! §b+5 wind charges", 0, 50, 10);
      sound(p, "bucket.empty_lava", 1, 1);
    }
    shout(ev, `§6§lFLOOR IS LAVA: §r§7lava rises ${c.maxLayers} blocks over ${Math.round((c.layerEveryTicks * c.maxLayers) / 20)}s. Lava deals 2 hearts per second.`);
  },
  tick(ev, t) {
    if (ev.data.chaosLava) return chaosLavaTick(ev, t); // no damage tick inside CHAOS
    const c = E.lava;
    const want = L.lavaLayers(t - ev.start, c.layerEveryTicks, c.maxLayers);
    while (ev.data.layers < want) {
      ev.data.layers++;
      placeLavaLayer(ev, ev.arena.floorY + ev.data.layers);
      for (const p of arenaPlayers(ev)) actionbar(p, `§6Lava level §f${ev.data.layers}§7/${c.maxLayers}`);
      playAt("bucket.fill_lava", ev.arena.center, 2, 0.6);
    }
    if ((t - ev.start) % 20 < 2) {
      for (const p of arenaPlayers(ev)) {
        if (!inLava(p)) continue;
        try {
          p.extinguishFire();
        } catch {}
        try {
          p.applyDamage(c.damagePerSecond, { cause: EntityDamageCause.magic });
        } catch {}
      }
    }
  },
  beforeHurt(ev, hurt, victim, attacker, cause) {
    // Vanilla lava / burn damage is replaced by the controlled 2 hearts per second.
    if (cause === EntityDamageCause.lava || cause === EntityDamageCause.fire || cause === EntityDamageCause.fireTick) {
      system.run(() => {
        try {
          victim.extinguishFire();
        } catch {}
      });
      return false;
    }
  },
  end(ev) {
    const st = readPersisted();
    if (st?.lava && drainLava(st.lava)) persist({ lava: undefined });
    for (const p of arenaPlayers(ev)) {
      try {
        p.extinguishFire();
      } catch {}
      title(p, "§a§lLava gone", "", 0, 30, 10);
    }
  },
};

// =============================================================================
//  F. WARDEN "BOBBY"
// =============================================================================
const warden = {
  start(ev) {
    const c = ev.arena.center;
    const g = groundY(Math.floor(c.x), Math.floor(c.z), ev.arena.floorY + 8, ev.arena.floorY - 2) ?? ev.arena.floorY + 1;
    persist({ mobs: true });
    let w;
    try {
      w = dim().spawnEntity("minecraft:warden", { x: Math.floor(c.x) + 0.5, y: g, z: Math.floor(c.z) + 0.5 });
      w.addTag(EVENT_TAG);
      w.nameTag = "§4§lBOBBY";
      const h = w.getComponent("minecraft:health");
      h?.setCurrentValue(Math.min(h.effectiveMax ?? 500, E.warden.health));
    } catch (e) {
      console.warn(`[TierPvP] warden spawn failed: ${e}`);
      return false;
    }
    ev.data.warden = w.id;
    ev.data.lastHit = undefined;
    ev.end = ev.start + ticksOf(E.warden.seconds);
    for (const p of arenaPlayers(ev)) {
      title(p, "§4§lBOBBY", `§fKill the Warden for §a+${E.warden.reward} Elo §f(20s)`, 0, 50, 10);
      sound(p, "mob.warden.emerge", 1, 1);
    }
    shout(ev, `§4§lWARDEN BOBBY §r§7spawned at the centre for ${E.warden.seconds}s. The killing blow gets §a+${E.warden.reward} Elo§7.`);
  },
  afterHurt(ev, victim, attacker) {
    if (attacker && victim.id === ev.data.warden && session(attacker).arenaId === ev.arenaId) ev.data.lastHit = { id: attacker.id, name: attacker.name, t: now() };
  },
  entityDie(ev, dead, src) {
    if (dead.id !== ev.data.warden || ev.rewarded.warden) return;
    ev.rewarded.warden = true;
    const e = src?.damagingEntity;
    let killer = e instanceof Player ? e : undefined;
    if (!killer && ev.data.lastHit && now() - ev.data.lastHit.t < 100) killer = playerById(ev.data.lastHit.id);
    const loc = dead.location;
    system.run(() => {
      try {
        for (const it of dim().getEntities({ location: loc, maxDistance: 8 })) if (it.typeId === "minecraft:item" || it.typeId === "minecraft:xp_orb") it.remove();
      } catch {}
    });
    if (killer && session(killer).arenaId === ev.arenaId) {
      const r = adjustElo(killer.id, killer.name, E.warden.reward, "§4BOBBY");
      shout(ev, `§4BOBBY §7was slain by §f${killer.name}§7! ${r.placed ? `§a+${r.applied} Elo` : "§8(placement: no Elo yet)"}`);
    } else shout(ev, "§4BOBBY §7died. No reward.");
    ev.data.warden = undefined;
    finish(ev, "warden-dead");
  },
  end(ev) {
    if (ev.data.warden) {
      try {
        const w = world.getEntity(ev.data.warden);
        if (w) {
          particle("minecraft:sculk_soul_particle", w.location);
          w.remove();
        }
      } catch {}
      shout(ev, "§4BOBBY §7dug back underground.");
    }
    if (!isChaosChild(ev)) removeEventEntities(); // V2.9.1: inside CHAOS the zombie horde may still be running
  },
};

// =============================================================================
//  G. BOUNTY
// =============================================================================
function setHolder(ev, p) {
  const old = ev.special ? playerById(ev.special) : undefined;
  if (old) {
    setTagLine(old.id, undefined);
    updateNameTag(old);
  }
  ev.special = p.id;
  ev.specialName = p.name;
  ev.data.lastPass = now();
  setTagLine(p.id, "§a§l$$ §c§lBOUNTY §a§l$$");
  updateNameTag(p);
}

const bounty = {
  start(ev, players) {
    const p = L.pickOne(players, rand);
    if (!p) return false;
    setHolder(ev, p);
    ev.end = ev.start + ticksOf(E.bounty.seconds);
    for (const q of arenaPlayers(ev)) {
      title(q, "§a§l$ BOUNTY $", q.id === p.id ? `§fSurvive 30s with it for §a+${E.bounty.reward} Elo` : `§c${p.name} §fhas the bounty - hit them to steal it!`, 0, 50, 10);
      sound(q, "random.orb", 0.7);
    }
    shout(ev, `§a§lBOUNTY: §r§c${p.name} §7holds it. Hit the holder to take it. Whoever holds it after ${E.bounty.seconds}s gets §a+${E.bounty.reward} Elo§7 (one reward).`);
  },
  tick(ev, t) {
    const h = playerById(ev.special ?? "");
    if (!h) return;
    if (t % 6 === 0) {
      particle("minecraft:villager_happy", { x: h.location.x, y: h.location.y + 2.4, z: h.location.z });
      particle("minecraft:redstone_wire_dust_particle", { x: h.location.x, y: h.location.y + 1, z: h.location.z });
    }
    if ((ev.end - t) % 20 < 2) actionbar(h, `§a$ §fHold the bounty: §e${Math.ceil((ev.end - t) / 20)}s`);
  },
  afterHurt(ev, victim, attacker) {
    if (!(victim instanceof Player) || !attacker) return;
    if (session(attacker).arenaId !== ev.arenaId) return;
    if (!L.bountyPasses(ev.special, victim.id, attacker.id, ev.data.lastPass ?? 0, now(), E.bounty.passCooldownTicks)) return;
    setHolder(ev, attacker);
    sound(attacker, "random.orb", 1.2);
    shout(ev, `§a$ §f${attacker.name} §7stole the bounty from §f${victim.name}§7!`);
  },
  exit(ev, id) {
    if (id !== ev.special) return;
    // Died / left with it and nobody took it with the killing hit: bounty lost.
    system.runTimeout(() => {
      if (live(ev) && ev.special === id) {
        shout(ev, `§7The bounty holder §f${ev.specialName} §7is gone - no reward.`);
        ev.rewarded.bounty = true;
        finish(ev, "special-left");
      }
    }, 2);
  },
  end(ev, reason) {
    if (reason !== "time" || ev.rewarded.bounty) return;
    ev.rewarded.bounty = true;
    const h = playerById(ev.special ?? "");
    if (h && session(h).arenaId === ev.arenaId) {
      const r = adjustElo(h.id, h.name, E.bounty.reward, "§aBOUNTY");
      shout(ev, `§a$ §f${h.name} §7kept the bounty! ${r.placed ? `§a+${r.applied} Elo` : "§8(placement: no Elo yet)"}`);
    }
  },
};

// =============================================================================
//  V2.12 DEATH NOTE (event). One fair random holder gets a ONE-USE event note
//  (a plain book with the event lore - not the ADMIN item, no admin powers).
//  Using it: pick another player in the arena -> confirm -> a fixed amount of
//  magic damage from the holder (a kill counts as the holder's kill).
//  Elo while it runs (eventlogic.resolveKill): the holder's kills earn
//  holderScale x normal; every death in the arena costs exactly deathLoss.
//  Normal Elo returns the moment the event ends (the rule only exists while
//  the event runs). At most one note per event, one successful use.
// =============================================================================
const NOTE_NAME = "§0§lDEATH NOTE §r§7(event, one use)";
/** Last holders (fair pick: recent holders go last). In memory only. */
const recentNoteHolders = [];

function noteTargets(ev, holder) {
  return arenaPlayers(ev).filter((p) => p.id !== holder.id && isValid(p) && !flashBusy(p.id));
}

function dropNote(ev, holder) {
  try {
    const inv = holder.getComponent("minecraft:inventory")?.container;
    if (!inv) return;
    for (let i = 0; i < inv.size; i++) if (inv.getItem(i)?.nameTag === NOTE_NAME) inv.setItem(i, undefined);
  } catch {}
}

const deathNoteEvent = {
  start(ev, players) {
    const c = E.death_note;
    const cands = players.filter((p) => isValid(p) && !flashBusy(p.id));
    const h = L.pickNoteHolder(cands, recentNoteHolders, rand);
    if (!h) return false;
    ev.special = h.id;
    ev.specialName = h.name;
    ev.data.used = false;
    recentNoteHolders.push(h.id);
    while (recentNoteHolders.length > 3) recentNoteHolders.shift();
    ev.end = ev.start + ticksOf(c.seconds);
    setTagLine(h.id, "§0§l✎ §fDEATH NOTE §0§l✎");
    updateNameTag(h);
    giveItem(h, eventItem("minecraft:book", 1, NOTE_NAME, ["§7Use: write ONE player's name.", `§7They take ${c.noteDamage / 2} hearts from you.`, "§7One use. Not yourself."]));
    for (const q of arenaPlayers(ev)) {
      title(q, "§0§l✎ DEATH NOTE ✎", q.id === h.id ? "§fYou hold the note - one use" : `§f${h.name} §7holds the note`, 5, 60, 10);
      sound(q, "beacon.deactivate", 0.8);
    }
    shout(ev, `§0§l✎ DEATH NOTE §r§7(${c.seconds}s): §f${h.name} §7holds a one-use note. §7Rules while it runs: §fevery death costs ${c.deathLoss} Elo§7, the holder's kills earn §f${c.holderScale}x§7 Elo. Normal Elo returns at the end.`);
  },
  tick(ev, t) {
    const h = playerById(ev.special ?? "");
    if (h && t % 10 === 0) particle("minecraft:soul_particle", { x: h.location.x, y: h.location.y + 2.3, z: h.location.z });
    if ((ev.end - t) % 20 < 2) {
      const left = Math.ceil((ev.end - t) / 20);
      for (const p of arenaPlayers(ev)) actionbar(p, `§0✎ §fDEATH NOTE §7${left}s §8| ${ev.data.used ? "§8note used" : `§fholder: ${ev.specialName}`} §8| §7death = -${E.death_note.deathLoss} Elo`);
    }
  },
  itemUse(ev, player, item) {
    if (item?.nameTag !== NOTE_NAME) return;
    void useEventNote(ev, player);
  },
  exit(ev, id) {
    if (id !== ev.special || ev.data.used) return;
    ev.data.used = true; // at most one note per event: it is never handed to anybody else
    shout(ev, `§0✎ §7The note crumbles - §f${ev.specialName} §7left without using it.`);
    setTagLine(id, undefined);
  },
  end(ev, reason) {
    const h = playerById(ev.special ?? "");
    if (h) {
      dropNote(ev, h);
      setTagLine(h.id, undefined);
      updateNameTag(h);
    }
    if (reason !== "failed") shout(ev, "§0✎ §7DEATH NOTE ended - §fnormal Elo §7again.");
  },
};

async function useEventNote(ev, player) {
  const c = E.death_note;
  const pre = L.noteUseProblem(ev, player.id, "x", true);
  if (pre && pre !== "Choose a player.") return msg(player, `§c${pre}`);
  const list = noteTargets(ev, player);
  if (!list.length) return msg(player, "§7Nobody else is in the arena.");
  const f = new ActionFormData().title("§0§lDEATH NOTE §r§8(event)").body(`§7Write one name. They take §f${c.noteDamage / 2} hearts§7 from you. §8One use - the note is gone afterwards.`);
  for (const p of list) f.button(`§0${p.name}`);
  f.button("§0Close");
  const r = await showForm(player, f);
  if (!r || r.canceled || r.selection === undefined || r.selection >= list.length) return;
  const target = list[r.selection];
  const ok = await showForm(player, new MessageFormData().title("§0§lDEATH NOTE").body(`§7Write §f${target.name}§7?\n§8${c.noteDamage / 2} hearts of magic damage from you. This uses the note.`).button1("§4Write it").button2("§0Cancel"));
  if (!ok || ok.canceled || ok.selection !== 0) return;
  // Everything again, right now (the event may have ended / the note been used meanwhile).
  const still = live(ev) && isValid(target) && session(target).arenaId === ev.arenaId && session(target).mode === "ffa" && !flashBusy(target.id);
  const why = !live(ev) ? "The event is over." : L.noteUseProblem(ev, player.id, target.id, still);
  if (why) return msg(player, `§c${why}`);
  ev.data.used = true; // before the damage: never twice
  dropNote(ev, player);
  setTagLine(player.id, undefined);
  updateNameTag(player);
  particle("minecraft:soul_particle", { x: target.location.x, y: target.location.y + 1.2, z: target.location.z });
  sound(target, "beacon.deactivate", 1.2);
  shout(ev, `§0✎ §f${player.name} §7wrote §f${target.name}§7's name.`);
  try {
    target.applyDamage(c.noteDamage, { cause: EntityDamageCause.magic, damagingEntity: player });
  } catch (e) {
    console.warn(`[TierPvP] death note event: ${e}`);
  }
}

// =============================================================================
//  H. COSMIC TRANSFORMATION
// =============================================================================
const COSMIC = {
  sink: "§5§lMASS SINK",
  orbital: "§d§lORBITAL SWORD",
  counter: "§b§lGOD COUNTER",
  nova: "§0§l§kX§r §5§lSUPERNOVA §0§l§kX",
  /** V2.8: the Orbital Sword after its one strike - still a real sword. */
  blade: "§5§lSTARFALL BLADE",
};
// V2.8: health_boost = the 30 hearts. Everything here is removed on the way out.
const COSMIC_EFFECTS = ["resistance", "speed", "slow_falling", "health_boost"];
/** projectile id -> kind */
const projectiles = new Map();

// V2.8: an owned input hold (inputlock.js, hard expiry) instead of a raw flag.
function freeze(p) {
  holdInput(p, OWNERS.cosmic, { camera: true, ticks: E.cosmic.cutsceneTicks + 200, reason: "Cosmic cutscene" });
}

function unfreeze(p) {
  releaseInput(p, OWNERS.cosmic);
  popSky(p); // V2.8
  try {
    p.camera.clear();
  } catch {}
}

/** Inventory + armour + effects snapshot (ItemStack clones, in memory). */
function snapshot(p) {
  const snap = { items: [], armor: [], effects: [] };
  try {
    const inv = p.getComponent("minecraft:inventory")?.container;
    if (inv) for (let i = 0; i < inv.size; i++) snap.items.push(inv.getItem(i)?.clone());
    const eq = p.getComponent("minecraft:equippable");
    if (eq) for (const s of ARMOR_SLOTS) snap.armor.push(eq.getEquipment(s)?.clone());
    for (const e of p.getEffects()) snap.effects.push({ id: e.typeId, duration: e.duration, amplifier: e.amplifier });
  } catch {}
  return snap;
}

function clearKit(p) {
  try {
    p.getComponent("minecraft:inventory")?.container?.clearAll();
    const eq = p.getComponent("minecraft:equippable");
    if (eq) for (const s of ARMOR_SLOTS) eq.setEquipment(s, undefined);
    for (const e of p.getEffects()) p.removeEffect(e.typeId);
  } catch {}
}

function restoreSnapshot(p, snap) {
  if (!snap) return;
  try {
    const inv = p.getComponent("minecraft:inventory")?.container;
    if (inv) {
      inv.clearAll();
      snap.items.forEach((it, i) => {
        if (it && i < inv.size) inv.setItem(i, it);
      });
    }
    const eq = p.getComponent("minecraft:equippable");
    if (eq) ARMOR_SLOTS.forEach((s, i) => eq.setEquipment(s, snap.armor[i]));
    removeEffects(p, COSMIC_EFFECTS);
    for (const e of snap.effects) {
      try {
        p.addEffect(e.id, Math.max(1, e.duration), { amplifier: e.amplifier, showParticles: false });
      } catch {}
    }
  } catch (e) {
    console.warn(`[TierPvP] cosmic restore failed: ${e}`);
  }
}

/** V2.8: netherite gear (the old dyed leather looked wrong and protected too little). */
function cosmicGear(id, label, line, ench) {
  return eventItem(id, 1, `§5${label}`, [line], ench);
}

function giveCosmicKit(p) {
  const c = E.cosmic;
  const ae = c.gear?.armorEnchants ?? { unbreaking: 3 };
  const eq = p.getComponent("minecraft:equippable");
  try {
    eq?.setEquipment(EquipmentSlot.Head, cosmicGear("minecraft:netherite_helmet", "Starborn Crown", "§dForged in a dying star.", ae));
    eq?.setEquipment(EquipmentSlot.Chest, cosmicGear("minecraft:netherite_chestplate", "Nebula Plate", "§dForged in a dying star.", ae));
    eq?.setEquipment(EquipmentSlot.Legs, cosmicGear("minecraft:netherite_leggings", "Void Greaves", "§dForged in a dying star.", ae));
    eq?.setEquipment(EquipmentSlot.Feet, cosmicGear("minecraft:netherite_boots", "Comet Treads", "§dForged in a dying star.", ae));
  } catch {}
  giveItem(p, eventItem("minecraft:heart_of_the_sea", 1, COSMIC.sink, ["§7Use: hurl a collapsing mass.", `§7Damage + extreme knockback. ${c.massSink.cooldownTicks / 20}s cooldown.`]), 0);
  giveItem(p, eventItem("minecraft:netherite_sword", 1, COSMIC.orbital, ["§7Use while looking at a player:", "§7a blade falls from orbit (dodgeable).", "§76 hearts. One strike, then a normal sword."], c.gear?.swordEnchants), 1);
  giveItem(p, eventItem("minecraft:amethyst_shard", 1, COSMIC.counter, [`§7Use: ${c.counter.windowTicks / 20}s window, attackers`, `§7get flung away. ${c.counter.cooldownTicks / 20}s cooldown after it.`]), 2);
  giveItem(p, eventItem("minecraft:nether_star", 1, COSMIC.nova, ["§7Use: throw a black hole.", "§7Ends Cosmic Mode."]), 3);
  try {
    p.selectedSlotIndex = 1;
  } catch {}
  const secs = ticksOf(c.seconds) + 40;
  try {
    if ((c.resistanceAmp ?? -1) >= 0) p.addEffect("resistance", secs, { amplifier: c.resistanceAmp, showParticles: false });
    p.addEffect("speed", secs, { amplifier: 0, showParticles: false });
  } catch {}
  applyCosmicHearts(p, secs);
}

/** V2.8: 30 hearts (Health Boost), filled up once the new maximum exists. */
function applyCosmicHearts(p, ticks) {
  const amp = L.cosmicHealthBoostAmp(E.cosmic.hearts ?? 30);
  if (amp < 0) return;
  try {
    p.addEffect("health_boost", ticks, { amplifier: amp, showParticles: false });
  } catch {}
  const fill = () => {
    const ce = evOfKind("cosmic");
    if (!isValid(p) || !ce || ce.special !== p.id || !ce.cosmicPowered) return;
    try {
      p.getComponent("minecraft:health")?.resetToMaxValue();
    } catch {}
  };
  fill();
  system.runTimeout(fill, 1);
  system.runTimeout(fill, 3);
}

/**
 * V2.8: take the 30 hearts away again - the player keeps the same FRACTION
 * of their health (a nearly dead Cosmic player is not fully healed by the
 * transformation ending).
 */
function dropCosmicHearts(p) {
  let hp = 0;
  let max = 0;
  try {
    const h = p.getComponent("minecraft:health");
    hp = h?.currentValue ?? 0;
    max = h?.effectiveMax ?? 0;
  } catch {}
  removeEffects(p, ["health_boost"]);
  if (!(max > 20) || !(hp > 0)) return;
  const v = L.cosmicHealthAfter(hp, max, 20);
  const set = () => {
    try {
      if (isValid(p)) p.getComponent("minecraft:health")?.setCurrentValue(v);
    } catch {}
  };
  set();
  system.run(set);
}

function cosmicPlayer(ev) {
  return ev.special ? playerById(ev.special) : undefined;
}

/**
 * V2.4.1 staged transformation (cutsceneTicks, default 3.5 s):
 *   gather  - energy motes fly in from a wide ring, charging hum
 *   rise    - the player is lifted ~2 blocks (one tryTeleport every 2 ticks,
 *             a ceiling just stops the rise), slowly turning, helix around them
 *   charge  - hovering, rings tighten, violet flash
 *   burst   - startCosmicPower: shockwave + coloured burst, control restored.
 * Movement input stays locked only for the cutscene and is ALWAYS given back
 * (startCosmicPower / exit / end / restart recovery via the frozen record).
 */
function cutscene(ev, p) {
  const base = { x: p.location.x, y: p.location.y, z: p.location.z };
  const head = { x: base.x, y: base.y + 1.4, z: base.z };
  const total = E.cosmic.cutsceneTicks;
  let yaw0 = 0;
  try {
    yaw0 = p.getRotation().y;
  } catch {}
  pushSky(p, "night"); // V2.8 cutscene backdrop (popped with the camera)
  try {
    p.camera.setCamera("minecraft:free", { location: { x: base.x + 5, y: base.y + 1.6, z: base.z }, facingLocation: head });
    p.camera.setCamera("minecraft:free", { location: { x: base.x - 3.5, y: base.y + 4.6, z: base.z + 3.5 }, facingLocation: { x: base.x, y: base.y + 1.4 + L.COSMIC_RISE, z: base.z }, easeOptions: { easeTime: (total - 10) / 20, easeType: EasingType.InOutSine } });
  } catch {}
  let blocked = false;
  for (let t = 0; t < total; t += 2) {
    system.runTimeout(() => {
      if (!live(ev) || ev.data.phase !== "cutscene") return;
      const k = t / total;
      const stage = L.cosmicStage(t, total);
      const h = blocked ? undefined : L.cosmicRiseHeight(t, total);
      const pl = cosmicPlayer(ev);
      // Visible rise: staged teleports (slow falling keeps it smooth between them).
      if (pl && h !== undefined && stage !== "gather") {
        const yaw = yaw0 + k * 180;
        try {
          const ok = pl.tryTeleport({ x: base.x, y: base.y + h, z: base.z }, { rotation: { x: -10, y: yaw }, checkForBlocks: true });
          if (!ok) blocked = true;
        } catch {
          blocked = true;
        }
      }
      const at = pl ? pl.location : base;
      if (stage === "gather") {
        for (const q of L.cosmicGatherPoints(base, t, total)) cparticle("minecraft:colored_flame_particle", q, t % 4 ? C_PURPLE : C_TEAL);
        if (t % 6 === 0) playAt("note.pling", base, 1.5, 0.5 + k * 2);
      } else {
        // Rising helix of starlight around the player.
        for (let arm = 0; arm < 3; arm++) {
          const a = k * Math.PI * 8 + (arm * Math.PI * 2) / 3;
          const r = stage === "charge" ? 1.0 : 2 - k * 1.2;
          const y = at.y + ((t * 0.25 + arm) % 3);
          if (arm === 0) particle("minecraft:endrod", { x: at.x + Math.cos(a) * r, y, z: at.z + Math.sin(a) * r });
          else cparticle("minecraft:colored_flame_particle", { x: at.x + Math.cos(a) * r, y, z: at.z + Math.sin(a) * r }, arm === 1 ? C_PURPLE : C_TEAL);
        }
        // Energy column under the rising player.
        if (t % 4 === 0) particle("minecraft:portal_reverse_particle", { x: base.x, y: base.y + 0.2, z: base.z });
      }
      if (stage === "charge" && t % 4 === 0) for (const q of L.ring(at, 1.6 - (k - L.COSMIC_STAGES.rise) * 4, 10, 1, -t / 3)) cparticle("minecraft:colored_flame_particle", q, C_PURPLE);
      if (t % 10 === 0) for (const q of L.ring(base, 3.5, 12, 0.1, k * 6)) particle("minecraft:dragon_breath_trail", q);
    }, t);
  }
  system.runTimeout(() => {
    if (!live(ev)) return;
    playAt("beacon.activate", base, 3, 0.6);
    playAt("mob.evocation_illager.prepare_summon", base, 3, 0.8);
  }, 5);
  system.runTimeout(() => {
    if (!live(ev)) return;
    playAt("mob.warden.sonic_charge", base, 3, 1.2);
  }, Math.round(total * L.COSMIC_STAGES.gather));
  system.runTimeout(() => {
    if (!live(ev)) return;
    playAt("ambient.weather.thunder", base, 4, 1.2);
    flash(arenaPlayers(ev).filter((q) => Math.hypot(q.location.x - base.x, q.location.z - base.z) < 24), VIOLET, 0.25);
  }, total - 12);
}

function startCosmicPower(ev) {
  const p = cosmicPlayer(ev);
  if (!p || session(p).arenaId !== ev.arenaId) return finish(ev, "special-left");
  unfreeze(p);
  setFrozenRecord(undefined);
  ev.data.phase = "power";
  ev.cosmicPowered = true;
  giveCosmicKit(p);
  setTagLine(p.id, "§5§l<< §dCOSMIC §5§l>>");
  updateNameTag(p);
  ev.data.powerEnd = now() + ticksOf(E.cosmic.seconds);
  ev.end = ev.data.powerEnd + 2;
  const base = p.location;
  particle("minecraft:sonic_explosion", { x: base.x, y: base.y + 1, z: base.z });
  // V2.4.1 final burst: a star of coloured sparks in every direction.
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < 28; i++) {
    const y = 1 - (2 * (i + 0.5)) / 28;
    const r = Math.sqrt(1 - y * y);
    const a = i * golden;
    const rad = i % 2 ? 2.4 : 1.4;
    cparticle("minecraft:colored_flame_particle", { x: base.x + Math.cos(a) * r * rad, y: base.y + 1 + y * rad, z: base.z + Math.sin(a) * r * rad }, i % 3 ? C_PURPLE : C_TEAL);
  }
  for (const q of L.ring(base, 3, 14, 0.2)) particle("minecraft:wind_explosion_emitter", q);
  playAt("mob.wither.spawn", base, 4, 1.4);
  try {
    p.camera.fade({ fadeColor: WHITE, fadeTime: { fadeInTime: 0, holdTime: 0.05, fadeOutTime: 0.4 } });
  } catch {}
  // Shockwave: push everyone nearby back a little (no damage).
  for (const q of arenaPlayers(ev)) {
    if (q.id === p.id) continue;
    const d = Math.hypot(q.location.x - base.x, q.location.z - base.z);
    if (d > 6) continue;
    const dir = L.flatDir(base, q.location);
    try {
      q.applyKnockback({ x: dir.x * 1.6, z: dir.z * 1.6 }, 0.4);
    } catch {}
  }
  title(p, "§d§lCOSMIC MODE", "§7Mass Sink | Orbital Sword | God Counter | Supernova", 0, 50, 10);
  shout(ev, `§5§l* §r§d${p.name} §7is §dCOSMIC §7for ${E.cosmic.seconds}s! Their kills give no Elo. Kill them: killer ${E.cosmic.killerScale}x (+Slowness II), top damage dealer ${E.cosmic.topScale}x.`);
}

function finishCosmic(ev, completed) {
  if (!ev.cosmicPowered) return;
  ev.cosmicPowered = false;
  const p = cosmicPlayer(ev);
  if (!p) return;
  stripEventItems(p);
  dropCosmicHearts(p);
  removeEffects(p, COSMIC_EFFECTS);
  if (session(p).arenaId === ev.arenaId) restoreSnapshot(p, ev.data.snap);
  ev.data.snap = undefined;
  setTagLine(p.id, undefined);
  updateNameTag(p);
  if (completed && !ev.rewarded.cosmicDone && session(p).arenaId === ev.arenaId) {
    ev.rewarded.cosmicDone = true;
    const r = adjustElo(p.id, p.name, E.cosmic.completeReward, "§dCOSMIC");
    msg(p, `§dCosmic Mode complete. ${r.placed ? `§a+${r.applied} Elo` : "§8(placement: no Elo yet)"} §7Your kit is back.`);
    // V2.8: the COSMIC SHARD companion (once).
    try {
      const P = profileOf(p);
      if (grantUnlocks(P, { companions: ["cosmic_orb"] }).companions.length) {
        save(P);
        msg(p, "§7Companion unlocked: §dCOSMIC SHARD §8(equip it: book > Cosmetics > Companions)");
      }
    } catch {}
  }
}

/** @returns {any} the projectile, or undefined if it could not be spawned (V2.8: never throws). */
function throwOrb(p, kind, speed) {
  let e;
  let v;
  let at;
  try {
    v = p.getViewDirection();
    const head = p.getHeadLocation();
    at = { x: head.x + v.x * 1.2, y: head.y + v.y * 1.2, z: head.z + v.z * 1.2 };
    e = dim().spawnEntity("minecraft:snowball", at);
  } catch {
    return undefined;
  }
  try {
    e.addTag(EVENT_TAG);
  } catch {}
  const pc = e.getComponent("minecraft:projectile");
  if (pc) {
    pc.owner = p;
    pc.shoot({ x: v.x * speed, y: v.y * speed, z: v.z * speed });
  }
  projectiles.set(e.id, { kind, owner: p.id, t: now(), last: at });
  return e;
}

/** Hit every other arena player near `loc` with the Mass Sink. */
function massSinkBlast(ev, owner, loc) {
  const c = E.cosmic.massSink;
  particle("minecraft:knockback_roar_particle", loc);
  particle("minecraft:huge_explosion_emitter", loc);
  playAt("random.explode", loc, 2, 0.6);
  for (const q of arenaPlayers(ev)) {
    if (q.id === owner?.id || !L.cosmicTargetable(session(q), ev.arenaId, now())) continue;
    const d = Math.hypot(q.location.x - loc.x, q.location.y + 0.9 - loc.y, q.location.z - loc.z);
    if (d > c.radius) continue;
    try {
      q.applyDamage(c.damage, owner && isValid(owner) ? { cause: EntityDamageCause.entityAttack, damagingEntity: owner } : { cause: EntityDamageCause.entityAttack });
    } catch {}
    const dir = L.flatDir(loc, q.location);
    system.run(() => {
      try {
        q.applyKnockback({ x: dir.x * c.push, z: dir.z * c.push }, c.lift);
      } catch {}
    });
  }
}

/** V2.4.1 black hole look (cosmetic only - the pull / damage below are unchanged). */
function drawBlackHole(center, age, total) {
  const v = L.blackHoleVisual(center, age, total);
  for (const q of v.sphere) cparticle("minecraft:falling_dust", q, C_VOID);
  v.rings.forEach((q, i) => cparticle("minecraft:colored_flame_particle", q, i < 10 ? C_PURPLE : [0.35, 0.05, 0.55]));
  for (const q of v.swirl) particle("minecraft:portal_reverse_particle", q);
  if (age % 6 === 0) particle("minecraft:dragon_breath_trail", center);
  // V2.11: layered "3D" look - a camera-facing dark core with a photon ring
  // plus a flat, rotating accretion disc (resource-pack particles, 2 per
  // 4 ticks, each lives 5 ticks). Still layered 2D billboards, not a mesh.
  if (age % 4 === 0 && v.scale > 0) bhLayers(center, v.scale, age);
}

function bhLayers(center, scale, age) {
  try {
    const m = new MolangVariableMap();
    m.setFloat("variable.size", 1.3 * scale);
    m.setFloat("variable.spin", age * 6);
    dim().spawnParticle("tpvp:bh_disc", center, m);
    dim().spawnParticle("tpvp:bh_core", center, m);
  } catch {}
}

/**
 * A Supernova that misses OUTSIDE the arena box: no pull and no damage there
 * (unchanged rules), but the collapse is still SHOWN at the final location.
 */
function ghostBlackHole(ev, loc) {
  const total = 30;
  const center = { x: loc.x, y: loc.y, z: loc.z };
  particle("minecraft:sonic_explosion", center);
  playAt("mob.enderdragon.growl", center, 3, 0.6);
  for (let t = 0; t <= total; t += 2)
    system.runTimeout(() => {
      if (!live(ev)) return;
      drawBlackHole(center, t, total);
    }, t);
}

function openBlackHole(ev, ownerId, loc) {
  if (ev.data.hole) return;
  const center = L.clampInto(loc, ev.bounds, 2);
  ev.data.hole = { center, until: now() + E.cosmic.supernova.holeTicks, owner: ownerId, t0: now() };
  ev.end = Math.max(ev.end, ev.data.hole.until + 4);
  particle("minecraft:sonic_explosion", center);
  playAt("mob.enderdragon.growl", center, 4, 0.5);
  shout(ev, "§5§lA black hole opens!");
}

const cosmic = {
  start(ev, players) {
    const p = pickSpecial(ev, players);
    if (!p) return false;
    ev.data.snap = snapshot(p);
    ev.data.phase = "cutscene";
    ev.data.cd = { sink: 0, counter: 0 };
    ev.end = ev.start + E.cosmic.cutsceneTicks + ticksOf(E.cosmic.seconds) + 40;
    setFrozenRecord(p.id);
    freeze(p);
    clearKit(p);
    try {
      p.addEffect("slow_falling", E.cosmic.cutsceneTicks + 20, { amplifier: 0, showParticles: false });
    } catch {}
    for (const q of arenaPlayers(ev)) {
      title(q, "§5§l* COSMIC TRANSFORMATION *", q.id === p.id ? "§dYou are ascending..." : `§d${p.name} §7is ascending...`, 0, E.cosmic.cutsceneTicks, 10);
      sound(q, "beacon.power", 1, 0.5);
    }
    cutscene(ev, p);
    ev.data.powerAt = now() + E.cosmic.cutsceneTicks;
  },
  tick(ev, t) {
    const p = cosmicPlayer(ev);
    if (ev.data.phase === "cutscene" && t >= ev.data.powerAt) startCosmicPower(ev);
    if (ev.data.phase === "power" && p) {
      if (t % 4 === 0) {
        const base = p.location;
        for (const q of L.ring(base, 0.9, 3, 1 + Math.sin(t / 6) * 0.8, t / 5)) particle("minecraft:endrod", q);
        particle("minecraft:portal_reverse_particle", { x: base.x, y: base.y + 2.2, z: base.z });
      }
      if (ev.data.counterUntil > t && t % 2 === 0) for (const q of L.ring(p.location, 1.4, 10, 1, t / 3)) particle("minecraft:totem_particle", q);
      // V2.8: the God Counter window closing is visible + audible.
      if (ev.data.counterUntil && ev.data.counterUntil <= t && !ev.data.counterClosed) {
        ev.data.counterClosed = true;
        playAt("beacon.deactivate", p.location, 1.5, 1.4);
        actionbar(p, `§bGod Counter §7closed - ready again in ${Math.ceil((ev.data.cd.counter - t) / 20)}s`);
      }
      if ((ev.data.powerEnd - t) % 20 < 2) {
        const cd = (n) => (n > t ? `§c${Math.ceil((n - t) / 20)}s` : "§aready");
        const counter = ev.data.counterUntil > t ? "§b§lACTIVE" : cd(ev.data.cd.counter);
        const orbital = ev.data.orbitalUsed ? "§8used" : "§aready";
        actionbar(p, `§d§lCOSMIC §r§f${Math.ceil((ev.data.powerEnd - t) / 20)}s §8| §5Sink ${cd(ev.data.cd.sink)} §8| §dOrbital ${orbital} §8| §bCounter ${counter}`);
      }
      if (t >= ev.data.powerEnd) {
        finishCosmic(ev, true);
        ev.data.phase = ev.data.hole || projectiles.size ? "nova" : "done";
        if (!ev.data.hole && !projectiles.size) ev.end = t;
      }
    }
    // Projectile trails + supernova timeout.
    for (const [id, info] of projectiles) {
      let e;
      try {
        e = world.getEntity(id);
      } catch {}
      if (!e || !isValid(e)) {
        projectiles.delete(id);
        if (info.kind === "nova" && !ev.data.hole) openBlackHole(ev, info.owner, info.last);
        continue;
      }
      info.last = e.location;
      particle(info.kind === "nova" ? "minecraft:dragon_breath_trail" : "minecraft:portal_reverse_particle", e.location);
      if (info.kind === "nova" && t - info.t > E.cosmic.supernova.flightTicks) {
        projectiles.delete(id);
        try {
          e.remove();
        } catch {}
        if (L.insideBox(info.last, ev.bounds)) openBlackHole(ev, info.owner, info.last);
        else if (!ev.data.hole) ghostBlackHole(ev, info.last);
      }
      if (info.kind === "sink" && t - info.t > 100) {
        projectiles.delete(id);
        try {
          e.remove();
        } catch {}
      }
    }
    // Black hole: pulls arena players only (never anyone outside the arena box).
    const h = ev.data.hole;
    if (h) {
      if (t % 2 === 0) {
        drawBlackHole({ x: h.center.x, y: h.center.y + 0.6, z: h.center.z }, t - (h.t0 ?? t), E.cosmic.supernova.holeTicks);
        const S = E.cosmic.supernova;
        for (const q of arenaPlayers(ev)) {
          if (q.id === h.owner || !L.insideBox(q.location, ev.bounds) || !L.cosmicTargetable(session(q), ev.arenaId, t)) continue;
          const pull = L.blackHolePull(q.location, h.center, S.radius, S.pull);
          if (!pull) continue;
          try {
            q.applyKnockback({ x: pull.x, z: pull.z }, pull.y);
          } catch {}
          if (pull.dist < 1.8 && t % 10 === 0) {
            const owner = playerById(h.owner);
            try {
              q.applyDamage(S.coreDamage, owner ? { cause: EntityDamageCause.magic, damagingEntity: owner } : { cause: EntityDamageCause.magic });
            } catch {}
          }
        }
      }
      if (t % 20 === 0) playAt("portal.portal", h.center, 2, 0.5);
      if (t >= h.until) {
        particle("minecraft:huge_explosion_emitter", h.center);
        playAt("random.explode", h.center, 3, 0.5);
        ev.data.hole = undefined;
        ev.end = Math.min(ev.end, t + 2);
      }
    }
  },
  beforeHurt(ev, hurt, victim, attacker) {
    const t = now();
    // Cinematic: nobody hurts the transforming player, they hurt nobody.
    if (ev.data.phase === "cutscene" && (victim.id === ev.special || attacker?.id === ev.special)) return false;
    if (victim.id === ev.special && ev.cosmicPowered && attacker && attacker.id !== victim.id && ev.data.counterUntil > t) {
      system.run(() => {
        const dir = L.flatDir(victim.location, attacker.location);
        try {
          attacker.applyKnockback({ x: dir.x * E.cosmic.counter.push, z: dir.z * E.cosmic.counter.push }, E.cosmic.counter.lift);
        } catch {}
        particle("minecraft:knockback_roar_particle", attacker.location);
        sound(attacker, "random.anvil_land", 0.6);
        msg(attacker, "§bGOD COUNTER! §7You were flung away.");
      });
      return false;
    }
  },
  afterHurt(ev, victim, attacker, damage) {
    if (!attacker || victim.id !== ev.special || !ev.cosmicPowered || attacker.id === victim.id) return;
    ev.damage[attacker.id] = (ev.damage[attacker.id] ?? 0) + damage;
  },
  itemUse(ev, p, item) {
    if (p.id !== ev.special || !ev.cosmicPowered || ev.data.phase !== "power") return;
    const t = now();
    const label = item.nameTag;
    const c = E.cosmic;
    if (label === COSMIC.sink) {
      if (ev.data.cd.sink > t) return actionbar(p, `§5Mass Sink §7recharging: ${Math.ceil((ev.data.cd.sink - t) / 20)}s`);
      if (!throwOrb(p, "sink", 1.8)) return actionbar(p, "§5Mass Sink §7fizzled - try again."); // no cooldown spent
      ev.data.cd.sink = t + c.massSink.cooldownTicks;
      playAt("mob.blaze.shoot", p.location, 1.5, 0.5);
      for (const q of L.ring(p.location, 0.8, 8, 1.2, t / 2)) cparticle("minecraft:colored_flame_particle", q, C_PURPLE);
    } else if (label === COSMIC.orbital) {
      if (ev.data.orbitalUsed) return;
      let target;
      try {
        target = p
          .getEntitiesFromViewDirection({ maxDistance: c.orbital.range })
          .map((h) => h.entity)
          .find((e) => e instanceof Player && e.id !== p.id && L.cosmicTargetable(session(e), ev.arenaId, t));
      } catch {}
      if (!target) return actionbar(p, "§dOrbital Sword §7needs an unprotected player in your sights.");
      ev.data.orbitalUsed = true;
      convertOrbital(p);
      orbitalStrike(ev, p, target);
    } else if (label === COSMIC.counter) {
      if (ev.data.counterUntil > t) return actionbar(p, "§bGod Counter §7is already active.");
      if (ev.data.cd.counter > t) return actionbar(p, `§bGod Counter §7recharging: ${Math.ceil((ev.data.cd.counter - t) / 20)}s`);
      const ct = L.counterTimes(t, c.counter);
      ev.data.counterUntil = ct.until;
      ev.data.cd.counter = ct.ready;
      ev.data.counterClosed = false;
      playAt("beacon.activate", p.location, 2, 1.6);
      for (const q of L.ring(p.location, 1.6, 16, 1, 0)) particle("minecraft:totem_particle", q);
      actionbar(p, `§b§lGOD COUNTER §r§7active for ${c.counter.windowTicks / 20}s`);
    } else if (label === COSMIC.nova) {
      if (!throwOrb(p, "nova", 1.6)) return actionbar(p, "§5Supernova §7fizzled - try again.");
      playAt("mob.wither.shoot", p.location, 2, 0.4);
      shout(ev, `§5${p.name} §7unleashed §5§lSUPERNOVA§r§7!`);
      ev.data.phase = "nova";
      finishCosmic(ev, true);
      ev.end = Math.max(ev.end, now() + c.supernova.flightTicks + c.supernova.holeTicks + 10);
    }
  },
  projectileHit(ev, projectile, source, loc, hit) {
    const info = projectile ? projectiles.get(projectile.id) : undefined;
    if (!info) return;
    projectiles.delete(projectile.id);
    const owner = playerById(info.owner);
    if (info.kind === "sink") {
      massSinkBlast(ev, owner, loc);
    } else if (info.kind === "nova") {
      if (hit instanceof Player && hit.id !== info.owner && L.cosmicTargetable(session(hit), ev.arenaId, now())) {
        particle("minecraft:huge_explosion_emitter", hit.location);
        shout(ev, `§5SUPERNOVA §7erased §f${hit.name}§7!`);
        eliminate(ev, hit, undefined, owner);
      }
      openBlackHole(ev, info.owner, loc);
    }
    try {
      projectile.remove();
    } catch {}
  },
  exit(ev, id, reason) {
    if (id !== ev.special) return;
    dropCosmic(ev, playerById(id), reason);
  },
  end(ev) {
    const p = cosmicPlayer(ev);
    if (p) {
      unfreeze(p);
      setFrozenRecord(undefined);
    }
    finishCosmic(ev, ev.data.phase === "power" && !!p && session(p).arenaId === ev.arenaId);
    for (const id of projectiles.keys()) {
      try {
        world.getEntity(id)?.remove();
      } catch {}
    }
    projectiles.clear();
    ev.data.hole = undefined;
  },
};

/**
 * V2.8: the Cosmic player's transformation is over early (death, leaving,
 * /spawn, a kit switch, any inventory reset). Idempotent. Gives control
 * back, takes the 30 hearts / effects / event gear away and ends the event
 * (a black hole already open keeps running out). Their old kit snapshot is
 * dropped: their arena life is over (a death / leave) or they just picked a
 * new kit (a switch) - restoring it would overwrite the new one.
 */
function dropCosmic(ev, p, reason) {
  if (p) {
    unfreeze(p);
    setFrozenRecord(undefined);
  }
  if (!(ev.cosmicPowered || ev.data.phase === "cutscene")) return;
  ev.cosmicPowered = false;
  ev.data.snap = undefined;
  ev.data.counterUntil = 0;
  ev.data.phase = ev.data.hole ? "nova" : "done";
  if (p && isValid(p)) {
    stripEventItems(p);
    if (reason !== "death") dropCosmicHearts(p);
    removeEffects(p, COSMIC_EFFECTS);
    setTagLine(p.id, undefined);
    try {
      updateNameTag(p);
    } catch {}
  }
  if (reason !== "death") shout(ev, "§7The Cosmic player left.");
  if (!ev.data.hole && live(ev)) finish(ev, "special-left");
}

// V2.8: any inventory reset of the transformed player (kit switch, /spawn,
// lobby) ends the transformation first - before the new kit goes on, so the
// 30 hearts / Cosmic effects never leak into it and are never stripped from it.
onBeforeInventoryReset((player) => {
  const ev = evOfKind("cosmic"); // V2.9.1: also the Cosmic phase of CHAOS
  if (!ev || !player || player.id !== ev.special) return;
  if (!(ev.cosmicPowered || ev.data.phase === "cutscene")) return;
  dropCosmic(ev, player, "reset");
});

/** V2.8: the Orbital Sword stays a (normal) sword after its one strike. */
function convertOrbital(p) {
  try {
    const inv = p.getComponent("minecraft:inventory")?.container;
    if (!inv) return;
    for (let i = 0; i < inv.size; i++)
      if (inv.getItem(i)?.nameTag === COSMIC.orbital) {
        inv.setItem(i, eventItem("minecraft:netherite_sword", 1, COSMIC.blade, ["§7The orbit is spent.", "§7Still a fine blade."], E.cosmic.gear?.swordEnchants));
        return;
      }
  } catch {}
}

/**
 * V2.8 Orbital Sword animation: the target is warned, the blade visibly
 * falls for fallTicks, then strikes where the target was locked. Moving more
 * than hitRadius blocks away in that time dodges it (counterplay).
 */
function orbitalStrike(ev, owner, target) {
  const c = E.cosmic.orbital;
  const locked = { x: target.location.x, y: target.location.y, z: target.location.z };
  const fall = Math.max(1, c.fallTicks ?? 8);
  const radius = c.hitRadius ?? 2.5;
  playAt("item.trident.thunder", locked, 2, 1.6);
  msg(target, "§d§lLOOK UP! §7An Orbital Sword is falling on you - move!");
  sound(target, "note.bell", 1, 0.6);
  for (let t = 0; t <= fall; t += 2)
    system.runTimeout(() => {
      if (!live(ev)) return;
      const y = L.orbitalBladeY(t, fall);
      for (let k = 0; k < 4; k++) particle("minecraft:endrod", { x: locked.x, y: locked.y + y + k * 0.6, z: locked.z });
      for (const q of L.ring(locked, radius, 12, 0.1, t / 3)) cparticle("minecraft:colored_flame_particle", q, C_PURPLE);
    }, t);
  system.runTimeout(() => {
    if (!live(ev)) return;
    particle("minecraft:sonic_explosion", { x: locked.x, y: locked.y + 1, z: locked.z });
    for (let y = 0; y < 6; y += 0.75) particle("minecraft:endrod", { x: locked.x, y: locked.y + y, z: locked.z });
    playAt("item.trident.thunder", locked, 3, 1.2);
    if (!isValid(target) || !L.cosmicTargetable(session(target), ev.arenaId, now()) || !L.orbitalHits(locked, target.location, radius)) {
      if (isValid(owner)) msg(owner, `§dThe Orbital Sword missed §f${target.name}§d.`);
      return;
    }
    try {
      target.applyDamage(c.damage, isValid(owner) ? { cause: EntityDamageCause.magic, damagingEntity: owner } : { cause: EntityDamageCause.magic });
    } catch {}
    system.run(() => {
      try {
        target.applyKnockback({ x: 0, z: 0 }, c.lift);
      } catch {}
    });
    if (isValid(owner)) msg(owner, `§dThe Orbital Sword struck §f${target.name}§d.`);
  }, fall);
}

// -----------------------------------------------------------------------------
//  Registry + admin API
// -----------------------------------------------------------------------------
/** @type {Record<string, any>} */
// -----------------------------------------------------------------------------
//  OG NETHERITE (V2.8): the pre-nerf NethOP kit for everybody, 60 s, unrated
// -----------------------------------------------------------------------------
/**
 * Lend the OG kit. The FIRST time a player is lent the kit in this event
 * their exact inventory / armour / offhand / effects / health are kept
 * (consumed items included). Dying or leaving and coming back during the
 * event does NOT replace that snapshot, so the end always hands back what the
 * player had when the event began (if they are still in that arena).
 */
function lendOgKit(ev, p) {
  const s = session(p);
  if (s.mode !== "ffa" || s.arenaId !== ev.arenaId) return;
  if (!ev.data.snaps[p.id]) {
    const snap = snapshot(p);
    snap.kitId = s.kitId;
    try {
      const h = p.getComponent("minecraft:health");
      snap.hp = h?.currentValue;
    } catch {}
    ev.data.snaps[p.id] = snap;
  }
  ogTally(ev, p);
  s.eventKitId = OG_NETHERITE_KIT_ID;
  applyKit(p, OG_NETHERITE_KIT_ID, { mode: "ffa", keepGlide: true });
  heal(p);
  title(p, "§5§lOG NETHERITE", "§7The original NethOP kit - no Elo for 60s", 0, 50, 10);
  sound(p, "armor.equip_netherite", 1, 0.8);
}

/** V2.8: the event's own kill / death tally (never the normal stats). */
function ogTally(ev, p) {
  return (ev.data.tally[p.id] ??= { name: p.name, k: 0, d: 0, life: 0, best: 0 });
}

/** Give the player's own kit back exactly as it was when the event lent the OG one. */
function returnOgKit(ev, p) {
  const s = session(p);
  const snap = ev.data.snaps[p.id];
  delete ev.data.snaps[p.id];
  const had = s.eventKitId === OG_NETHERITE_KIT_ID;
  s.eventKitId = undefined;
  if (!had || s.mode !== "ffa" || s.arenaId !== ev.arenaId) return; // in the lobby: the lobby reset already removed the loan kit
  clearKit(p);
  if (snap && snap.kitId === s.kitId) {
    restoreSnapshot(p, snap);
    try {
      const h = p.getComponent("minecraft:health");
      if (h && typeof snap.hp === "number") h.setCurrentValue(Math.max(1, Math.min(snap.hp, h.effectiveMax)));
    } catch {}
  } else if (s.kitId) applyKit(p, s.kitId, { mode: "ffa", keepGlide: true }); // came back with another kit: that kit, fresh
  msg(p, "§7OG NETHERITE is over - §fyour own kit is back§7.");
}

const OG_STATS_KEY = "tpvp:evstats";
/** V2.8: persistent OG NETHERITE totals (separate world key - profiles untouched). */
export function readEventStats() {
  try {
    const v = JSON.parse(String(world.getDynamicProperty(OG_STATS_KEY) ?? "{}"));
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}
function storeOgTally(ev) {
  // V2.9.2: never write the totals over a value that could not be read (or a damaged one that could not be backed up).
  const r = readJsonProp(OG_STATS_KEY);
  if (!r.ok) {
    console.warn("[TierPvP] DATA: the OG NETHERITE totals could not be read; this event's tally is not stored (the saved totals are untouched).");
    return;
  }
  const all = r.obj ?? {};
  const og = (all.og_netherite ??= {});
  for (const [id, t] of Object.entries(ev.data.tally ?? {})) {
    const o = (og[id] ??= { name: t.name, k: 0, d: 0, n: 0, best: 0 });
    o.name = t.name;
    o.k += t.k;
    o.d += t.d;
    o.n += 1;
    o.best = Math.max(o.best, t.k);
  }
  // keep the 300 most active players (one world property stays small)
  const ids = Object.keys(og);
  if (ids.length > 300) for (const id of ids.sort((x, y) => og[x].k + og[x].n - (og[y].k + og[y].n)).slice(0, ids.length - 300)) delete og[id];
  try {
    world.setDynamicProperty(OG_STATS_KEY, JSON.stringify(all));
  } catch (e) {
    console.warn(`[TierPvP] OG stats save failed: ${e}`);
  }
}
// V2.9.2: a profile moved to a new player id -> its OG NETHERITE totals follow.
onProfileLinked((oldId, newId) => {
  const r = readJsonProp(OG_STATS_KEY);
  const og = r.ok ? r.obj?.og_netherite : undefined;
  if (!og || typeof og !== "object" || !og[oldId] || oldId === newId) return;
  const a = og[oldId];
  const b = og[newId];
  og[newId] = b ? { name: b.name ?? a.name, k: (b.k ?? 0) + (a.k ?? 0), d: (b.d ?? 0) + (a.d ?? 0), n: (b.n ?? 0) + (a.n ?? 0), best: Math.max(b.best ?? 0, a.best ?? 0) } : a;
  delete og[oldId];
  try {
    world.setDynamicProperty(OG_STATS_KEY, JSON.stringify(r.obj));
  } catch {}
});

/** One profile line (empty when the player never played it). */
export function ogStatsLine(id) {
  const o = readEventStats().og_netherite?.[id];
  return o ? `§5OG NETHERITE §f${o.k} §7kills §8/ §f${o.d} §7deaths §8(${o.n} events, best ${o.best})` : "";
}

const ogNetherite = {
  start(ev, players) {
    ev.end = ev.start + ticksOf(E.og_netherite?.seconds ?? 60);
    ev.data.snaps = {};
    ev.data.tally = {};
    for (const p of players) lendOgKit(ev, p);
    shout(ev, `§5§lOG NETHERITE: §r§7everyone has the §foriginal NethOP kit §7for ${E.og_netherite?.seconds ?? 60}s. Kills count for the §5event only §7(no Elo, no stats).`);
  },
  tick(ev, t) {
    if (t % 20 !== 0) return;
    // Late joiners / players back from a death get the OG kit too (one rule for the whole arena).
    for (const p of arenaPlayers(ev)) {
      if (session(p).eventKitId === OG_NETHERITE_KIT_ID) continue;
      ev.participants.add(p.id);
      lendOgKit(ev, p);
    }
    const left = Math.ceil((ev.end - t) / 20);
    if (left <= 5 || left % 15 === 0) for (const p of arenaPlayers(ev)) actionbar(p, `§5§lOG NETHERITE §r§f${left}s §8| §7kills §f${ogTally(ev, p).k} §8| §7no Elo`);
  },
  onKill(ev, victim, killer) {
    const v = ogTally(ev, victim);
    v.d++;
    v.life = 0;
    if (killer && killer.id !== victim.id && session(killer).arenaId === ev.arenaId) {
      const k = ogTally(ev, killer);
      k.k++;
      k.life++;
      k.best = Math.max(k.best, k.life);
    }
  },
  exit(ev, id) {
    // The snapshot is KEPT (a death / leave and a return during the event still gets the original back).
    const p = playerById(id);
    if (p && session(p).eventKitId === OG_NETHERITE_KIT_ID) session(p).eventKitId = undefined;
  },
  end(ev) {
    for (const id of Object.keys(ev.data.snaps ?? {})) {
      const p = playerById(id);
      if (p) returnOgKit(ev, p);
    }
    ev.data.snaps = {};
    // Safety: nobody keeps the loan kit id, whatever happened.
    for (const p of world.getAllPlayers()) if (session(p).eventKitId === OG_NETHERITE_KIT_ID) session(p).eventKitId = undefined;
    // Event-only results.
    const rows = Object.entries(ev.data.tally ?? {}).sort((x, y) => y[1].k - x[1].k || x[1].d - y[1].d);
    if (rows.length) {
      const top = rows.slice(0, 3).map(([, t], i) => `§e#${i + 1} §f${t.name} §7${t.k} kills`).join(" §8| ");
      for (const [id, t] of rows) {
        const p = playerById(id);
        if (p) msg(p, `§5§lOG NETHERITE results: §r${top}\n§7You: §f${t.k} §7kills, §f${t.d} §7deaths §8(event only - your Elo and stats are untouched)`);
      }
      storeOgTally(ev);
    }
  },
};

// V2.8: RED VS BLUE, AMERICAN SHENANIGANS, WAR, CHAOS, HUSS EM, RED LIGHT
// GREEN LIGHT, ZOMBIE APOCALYPSE, ELO RAIN (events28.js, same framework).
const V28_KINDS = makeV28Kinds({
  E,
  rand,
  ticksOf,
  particle,
  cparticle,
  playAt,
  arenaPlayers,
  eventItem,
  giveItem,
  removeEffects: removeEventEffects,
  groundY,
  persist,
  eliminate,
  shout,
  endEvent: (reason, ev) => (ev ? finish(ev, reason) : endEvent(reason)),
  title,
  sound,
  actionbar,
  msg,
  playerById,
  isValid,
  session,
  setTagLine,
  updateNameTag,
  profileOf,
  adjustElo,
  grantUnlocks,
  save,
  dim,
  now,
  teleport,
  EVENT_TAG,
  reEffect,
  isEventItem,
  pickSpecial,
});
/** @type {Record<string, any>} */
const KINDS = { nuke: nukeKind(false), elo_nuke: nukeKind(true), murderer, sniper, lava, warden, bounty, cosmic, og_netherite: ogNetherite, ...V28_KINDS, death_note: deathNoteEvent };
// V2.9.1: CHAOS = the orchestrator that runs every kind above as child events.
KINDS.chaos = makeChaos({
  KINDS,
  E,
  ticksOf,
  name,
  seq: () => ++seq,
  arenaPlayers,
  mapOfArena,
  shout,
  title,
  sound,
  actionbar,
  playerById,
  stripEventItems,
  setTagLine,
  updateNameTag,
  readPersisted,
  removeEventEntities,
});

/** For the admin panel. */
/** V2.9.1: what CHAOS is doing right now (admin menu, DEV panel, tests). */
function chaosStatus(ev) {
  const d = ev.data;
  return { phase: (d.phaseIdx ?? -1) + 1, phases: d.plan?.length ?? 0, mode: d.mode, kids: (d.kids ?? []).map((k) => ({ kind: k.kind, pool: k.data.pool, layers: k.data.layers, peak: k.data.peak })), done: [...(d.done ?? [])], skipped: [...(d.skipped ?? [])] };
}

export function eventStatus() {
  const t = now();
  if (cur) return { state: "running", kind: cur.kind, arenaId: cur.arenaId, left: Math.max(0, Math.ceil((cur.end - t) / 20)), chaos: cur.kind === "chaos" ? chaosStatus(cur) : undefined };
  if (warn) return { state: "warning", kind: warn.kind, arenaId: warn.arenaId, left: Math.max(0, Math.ceil((warn.at - t) / 20)) };
  return { state: settings().eventsEnabled ? "waiting" : "off", next: nextAt ? Math.max(0, Math.ceil((nextAt - t) / 20)) : undefined, pendingCleanup };
}

/** Admin: start an event now (still announced). */
export function forceEvent(kind, arenaId = undefined, opts = undefined) {
  if (cur || warn) return "An event is already running or announced.";
  if (!KINDS[kind]) return "Unknown event.";
  const id = arenaId ?? L.pickArena(candidateArenas(), 1);
  if (!id) return "Nobody is in an FFA arena.";
  if (mapOfArena(arenaById(id))?.noEvents?.includes(kind)) return `${name(kind)} can't run on ${arenaById(id)?.name} (the map opts out of it).`;
  announce(kind, id, true, opts);
  return undefined;
}

/** Admin: stop the running / announced event. */
export function stopEvent() {
  if (warn) {
    broadcast(`§6[Event] §7${name(warn.kind)} cancelled by an admin.`);
    warn = undefined;
    scheduleNext();
    return true;
  }
  if (cur) {
    shout(cur, "§7Event stopped by an admin.");
    endEvent("admin");
    return true;
  }
  return false;
}

export function setEventsEnabled(on) {
  updateSettings({ eventsEnabled: !!on });
  if (!on) stopEvent();
  else scheduleNext();
}

system.runInterval(loop, 2);
// Leftovers from before a restart / reload: clean them up first.
system.runTimeout(() => {
  if (readPersisted()) {
    pendingCleanup = true;
    tryPendingCleanup();
  }
  removeEventEntities();
  for (const p of world.getAllPlayers()) {
    checkFrozen(p);
    if (!cur) stripEventItems(p);
  }
}, 40);
