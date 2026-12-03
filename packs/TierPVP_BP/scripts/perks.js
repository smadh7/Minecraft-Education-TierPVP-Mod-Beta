// =============================================================================
//  V2.7 kit perks runtime (rules: kitperks.js). Event-driven only: nothing
//  here scans players every tick. combat.js calls perkBeforeHurt /
//  perkAfterHurt from its existing hurt handlers; Valor listens to legit
//  kills. Effects owned by a running minigame event (eventhooks.js) are
//  never overwritten.
// =============================================================================
import { world, system, Player } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { session, fightKitId } from "./state.js";
import { getKit, fightKit } from "./kits.js";
import { now, isValid, sound, dim, heldItemId, playerById } from "./util.js";
import { perkOfKit, PERK_MODES, isBehind, backstabBonus, bloodlustTriggers, RANGED_PROJECTILES, isTridentHit } from "./kitperks.js";
import { eventOwnsEffect } from "./eventhooks.js";
import { onV24 } from "./v24hooks.js";
import { onArenaExit } from "./hooks.js";
import { onBeforeInventoryReset } from "./kitapply.js";
import { arenaById, arenaAt } from "./arenas.js";

const C = () => CONFIG.v27.perks;
/** attackerId -> tick of the last backstab */
const lastBackstab = new Map();
/** playerId -> tick Bloodlust was last (re)granted */
const lastBloodlust = new Map();

/** The perk a player's current kit gives, if they are in a fight. */
function activePerk(player) {
  if (!(player instanceof Player)) return undefined;
  const s = session(player);
  if (!PERK_MODES.has(s.mode)) return undefined;
  return perkOfKit(fightKit(fightKitId(s) ?? ""));
}

function addEffectSafe(entity, id, ticks, amp = 0) {
  try {
    if (entity instanceof Player && eventOwnsEffect(entity, id)) return false;
    // Never shorten / weaken an effect the target already has (a Paladin's
    // permanent kit Slowness must not become a 1.5 s one after an Undertow hit).
    const cur = entity.getEffect(id);
    if (cur && (cur.amplifier > amp || (cur.amplifier === amp && cur.duration > ticks))) return false;
    entity.addEffect(id, ticks, { amplifier: amp, showParticles: true });
    return true;
  } catch {
    return false;
  }
}

/**
 * BEFORE-hurt (damage can still be changed). Only Backstab changes damage.
 * @param {any} ev       the beforeEvents.entityHurt event
 * @param {any} victim   player or practice bot
 * @param {Player|undefined} attacker
 * @param {boolean} melee a direct melee hit (no projectile)
 */
export function perkBeforeHurt(ev, victim, attacker, melee) {
  if (!attacker || activePerk(attacker) !== "backstab" || !melee) return;
  let behind = false;
  try {
    behind = isBehind(victim.getViewDirection(), victim.location, attacker.location);
  } catch {
    return;
  }
  const t = now();
  const bonus = backstabBonus({ behind, melee, tick: t, lastTick: lastBackstab.get(attacker.id) });
  if (bonus <= 0) return;
  lastBackstab.set(attacker.id, t);
  ev.damage = ev.damage + bonus;
  const at = victim.location;
  system.run(() => {
    if (!isValid(attacker)) return;
    sound(attacker, "item.trident.hit", 1.6, 0.5);
    try {
      dim().spawnParticle("minecraft:critical_hit_emitter", { x: at.x, y: at.y + 1.2, z: at.z });
    } catch {}
  });
}

/**
 * AFTER-hurt: effect perks (Bloodlust on the victim; Fleet Foot and
 * Undertow for the attacker's hit).
 * @param {any} victim   player or practice bot
 * @param {Player|undefined} attacker
 * @param {any} source   damage source
 */
export function perkAfterHurt(victim, attacker, source) {
  const t = now();
  const cfg = C();
  // Bloodlust: the Berserker was hit and is low.
  if (victim instanceof Player && activePerk(victim) === "bloodlust" && isValid(victim)) {
    let frac = 1;
    try {
      const hp = victim.getComponent("minecraft:health");
      frac = hp ? hp.currentValue / Math.max(1, hp.effectiveMax) : 1;
    } catch {}
    if (bloodlustTriggers({ healthFraction: frac, tick: t, lastTick: lastBloodlust.get(victim.id) })) {
      if (addEffectSafe(victim, "strength", cfg.bloodlustTicks, 0)) {
        if (!lastBloodlust.has(victim.id) || t - (lastBloodlust.get(victim.id) ?? 0) > cfg.bloodlustTicks) sound(victim, "mob.enderdragon.growl", 1.8, 0.35);
        lastBloodlust.set(victim.id, t);
      }
    }
  }
  if (!attacker || !isValid(attacker)) return;
  const perk = activePerk(attacker);
  if (!perk) return;
  let projType;
  try {
    projType = source?.damagingProjectile?.typeId;
  } catch {}
  if (perk === "fleetfoot" && projType && RANGED_PROJECTILES.has(projType)) {
    addEffectSafe(attacker, "speed", cfg.fleetFootTicks, 0);
  } else if (perk === "undertow" && isValid(victim) && isTridentHit(projType, projType ? undefined : heldItemId(attacker))) {
    addEffectSafe(victim, "slowness", cfg.undertowTicks, 0);
  }
}

// Valor: Absorption I after a legit kill (after the kit refill, which wipes effects).
onV24((e) => {
  if (e.type !== "kill" || !(typeof e.farm === "number" && e.farm > 0) || e.trade) return; // V2.12: never on a dead killer (trade)
  const killer = e.killer;
  if (!killer || e.kitId !== "paladin") return;
  system.runTimeout(() => {
    if (!isValid(killer) || activePerk(killer) !== "valor") return;
    if (addEffectSafe(killer, "absorption", C().valorTicks, 0)) sound(killer, "beacon.power", 1.4, 0.5);
  }, 2);
});

// ---------------------------------------------------------------------------
//  Tidecaller: thrown tridents never outlive their owner's life / refill
//  (a loyalty trident flying back after a refill would be a second copy,
//  one left behind after a death would be loot for somebody else).
// ---------------------------------------------------------------------------
function removeOwnedTridents(playerId, near) {
  let list = [];
  try {
    list = near ? dim().getEntities({ type: "minecraft:thrown_trident", location: near, maxDistance: 96 }) : dim().getEntities({ type: "minecraft:thrown_trident" });
  } catch {
    return 0;
  }
  let n = 0;
  for (const e of list) {
    try {
      const owner = e.getComponent("minecraft:projectile")?.owner;
      if (owner && owner.id !== playerId) continue;
      if (!owner && near === undefined) continue; // ownerless ones are left to the sweep below
      e.remove();
      n++;
    } catch {}
  }
  return n;
}

onBeforeInventoryReset((player) => {
  const s = session(player);
  if (s.kitId !== "tidecaller") return;
  let loc;
  try {
    loc = player.location;
  } catch {}
  removeOwnedTridents(player.id, loc);
});

onArenaExit((e) => {
  lastBloodlust.delete(e.playerId);
  lastBackstab.delete(e.playerId);
  if (e.kitId !== "tidecaller") return;
  const arena = arenaById(e.arenaId);
  removeOwnedTridents(e.playerId, arena?.center);
});

// Safety sweep (every 15 s): a thrown trident inside an arena whose owner is
// gone or no longer fighting there is removed. One filtered entity query.
system.runInterval(() => {
  let list = [];
  try {
    list = dim().getEntities({ type: "minecraft:thrown_trident" });
  } catch {
    return;
  }
  for (const e of list) {
    try {
      if (!arenaAt(e.location)) continue; // lobby / annex / builders: not ours
      const owner = e.getComponent("minecraft:projectile")?.owner;
      if (owner && !(owner instanceof Player)) continue; // a Drowned's trident (Animal kit) is its own business
      const live = owner && owner instanceof Player ? playerById(owner.id) : undefined;
      const s = live ? session(live) : undefined;
      if (live && s && PERK_MODES.has(s.mode) && s.kitId === "tidecaller") continue;
      e.remove();
    } catch {}
  }
}, CONFIG.combat.ffaSweepTicks);

// Forget players who left.
world.afterEvents.playerLeave.subscribe((ev) => {
  lastBloodlust.delete(ev.playerId);
  lastBackstab.delete(ev.playerId);
});
