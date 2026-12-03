// =============================================================================
//  Combat: damage rules per area, combat tagging (last-hit credit), kill
//  attribution, void deaths, and the Java attribute-swap mirror.
// =============================================================================
import { noteDeath, isDown, pendingDeath } from "./deathtrack.js";
import { world, system, Player, EquipmentSlot, EntityDamageCause } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { session } from "./state.js";
import { getKit } from "./kits.js";
import { arenaById, inLobby } from "./arenas.js";
import { now, playerById, actionbar, teleport, isValid, sound } from "./util.js";
import { swapDamageDelta, inSwapWindow, isSlotSpam, pruneSlotChanges } from "./swapmath.js";
import { flashBusy, emitV24 } from "./v24hooks.js";
import { onFfaDeath } from "./ffa.js";
import { duelOf, onDuelDeath, onBoxingHit, onSumoFall } from "./duels.js";
import { profileOf } from "./data.js";
import { sendToLobby } from "./lobby.js";
import { ownerIdOf, onPetHitRefused, isOwnPet } from "./kitrules.js";
import { blastOwnerId, onCrystalHurt } from "./blastcredit.js";
import { fireArenaExit } from "./hooks.js";
import { AFK_ARENA } from "./arenas.js";
import { isPracticeBot, beforeBotHurt, beforePlayerHurtByBot, afterBotHit, afterBotHurt, onPracticePlayerDeath } from "./practice.js";
import { onClutchHurt, onClutchDeath } from "./clutch.js";
import { perkBeforeHurt, perkAfterHurt } from "./perks.js";
import { protectionVerdict, secondsLeft } from "./spawnprot.js";
import { applyBowDamage } from "./bow.js";
import { swapInvalidReason, bankSwap, newSwapState } from "./swaplogic.js";
import { adjustElo } from "./ranking.js";
import { eventNoStats } from "./eventhooks.js";

const MELEE = new Set([EntityDamageCause.entityAttack, EntityDamageCause.maceSmash]);

function mainhandId(player) {
  try {
    return player.getComponent("minecraft:equippable")?.getEquipment(EquipmentSlot.Mainhand)?.typeId;
  } catch {
    return undefined;
  }
}

/**
 * Resolve the player responsible for damage: the direct attacker, the owner of
 * the projectile (the engine reports the shooter as damagingEntity), or the
 * owner of an Animal-kit mob.
 */
function attackerOf(source, victim) {
  const e = source?.damagingEntity;
  if (e instanceof Player) return e.id !== victim.id ? e : undefined;
  // V2.6: end crystals / respawn anchors credit whoever set them off.
  let owner = e ? ownerIdOf(e) : undefined;
  if (!owner) {
    try {
      owner = blastOwnerId(source, victim.location);
    } catch {}
  }
  if (owner && owner !== victim.id) {
    const p = playerById(owner);
    if (p) return p;
  }
  return undefined;
}

// ---------------------------------------------------------------------------
//  Attribute-swap tracking
// ---------------------------------------------------------------------------
/** Record what a player is holding; detects hotbar swaps. */
export function observeHeld(player, tick = now()) {
  const s = session(player).swap;
  let slot;
  try {
    slot = player.selectedSlotIndex;
  } catch {
    return;
  }
  const item = mainhandId(player);
  if (slot !== s.slot) {
    if (s.slot !== -1) {
      const ps = session(player);
      ps.slotChanges = pruneSlotChanges(ps.slotChanges ?? [], tick, CONFIG.attributeSwap.spamWindowTicks);
      ps.slotChanges.push(tick);
      s.swapFrom = s.item;
      s.swapFromHeld = tick - s.heldSince;
      s.swapTick = tick;
    }
    s.slot = slot;
    s.item = item;
    s.heldSince = tick;
  } else if (item !== s.item) {
    // Same slot, different item (ate the last gapple, threw the potion...):
    // Java resets the attack cooldown here, it is not a swap.
    s.item = item;
    s.heldSince = tick;
  }
}

/**
 * Inspect a melee hit for an attribute swap. Returns the damage delta to apply.
 * Called from the *before* hurt event, where hotbar after-events of the same
 * tick have not been delivered yet, so we compare the live slot directly.
 */
function swapDelta(attacker) {
  if (!CONFIG.attributeSwap.enabled) return { delta: 0 };
  const s = session(attacker).swap;
  const t = now();
  const liveSlot = attacker.selectedSlotIndex;
  const liveItem = mainhandId(attacker);
  let from, fromHeld, swapTick;
  if (s.slot !== -1 && liveSlot !== s.slot) {
    // Swap happened this very tick (switch packet processed just before the attack).
    from = s.item;
    fromHeld = t - s.heldSince;
    swapTick = t;
  } else if (inSwapWindow(t, s.swapTick, CONFIG.attributeSwap.windowTicks) && s.consumedSwap !== s.swapTick) {
    from = s.swapFrom;
    fromHeld = s.swapFromHeld;
    swapTick = s.swapTick;
  } else {
    return { delta: 0 };
  }
  if (s.consumedSwap === swapTick) return { delta: 0 };
  s.consumedSwap = swapTick;
  const AS = CONFIG.attributeSwap;
  if (AS.resetChargeOnAttack && s.lastAttack !== undefined) {
    // Java resets the attack-strength ticker on every swing as well.
    fromHeld = Math.min(fromHeld, Math.max(0, swapTick - s.lastAttack));
  }
  let delta = swapDamageDelta(from, liveItem, fromHeld, AS.penalty);
  // Slot-spam guard: mashing the hotbar never earns a bonus (penalties still apply).
  const changes = [...(session(attacker).slotChanges ?? [])];
  if (liveSlot !== s.slot && !changes.includes(t)) changes.push(t);
  if (delta > 0 && isSlotSpam(changes, t, AS.spamWindowTicks, AS.spamMaxSwitches)) return { delta: 0, spam: true };
  if (AS.scaleDeltaOnCrit && delta !== 0) {
    let crit = false;
    try {
      crit = attacker.isFalling && !attacker.isOnGround && !attacker.isInWater && !attacker.isSprinting;
    } catch {}
    if (crit) delta = Math.round(delta * 1.5 * 100) / 100;
  }
  return { delta, from, to: liveItem };
}

// ---------------------------------------------------------------------------
//  Damage rules
// ---------------------------------------------------------------------------
/** @type {Map<string, {delta:number, from?:string, to?:string}>} */
const pendingHints = new Map();

/** A direct melee hit by `attacker` (no projectile, no pet). */
function isMeleeBy(ev, attacker) {
  return !!attacker && MELEE.has(ev.damageSource.cause) && !ev.damageSource.damagingProjectile && ev.damageSource.damagingEntity?.id === attacker.id;
}

/** Apply the attribute-swap mirror to a melee hit (players and practice bots). */
function applySwap(ev, attacker) {
  if (attacker && MELEE.has(ev.damageSource.cause) && !ev.damageSource.damagingProjectile) {
    const r = swapDelta(attacker);
    if (r.delta !== 0) {
      ev.damage = Math.max(0, ev.damage + r.delta);
      pendingHints.set(attacker.id, r);
    }
  }
}

world.beforeEvents.entityHurt.subscribe((ev) => {
  beforeHurt(ev);
  // V2.6 Animals: a pet whose hit was refused (its owner, a spawn-protected
  // player, a countdown, another arena...) is pointed at a real opponent.
  if (ev.cancel && ev.hurtEntity instanceof Player) {
    const src = ev.damageSource.damagingEntity;
    if (src && !(src instanceof Player) && ownerIdOf(src)) onPetHitRefused(src);
  }
});

/** "You can't attack while spawn-protected" (at most once per second). */
function noteProtected(player) {
  const s = session(player);
  const t = now();
  if (t - (s.protectNoteTick ?? -100) < 20) return;
  s.protectNoteTick = t;
  actionbar(player, `§eSpawn protection §f${secondsLeft(s, t)}s §7- you can't attack yet`);
}

function beforeHurt(ev) {
  const victim = ev.hurtEntity;
  if (!(victim instanceof Player)) {
    // V2.6 Animals: you can't hurt your own pet (a hurt hostile mob turns on
    // whoever hit it - that was the owner).
    const hitter = ev.damageSource.damagingEntity;
    if (victim.typeId === "minecraft:end_crystal" || victim.typeId === "minecraft:tnt_minecart") {
      onCrystalHurt(victim, ev.damageSource);
      return;
    }
    if (hitter instanceof Player && isOwnPet(victim, hitter.id)) {
      ev.cancel = true;
      return;
    }
    // Practice opponents: owner-only hits, totems, health scale, swap mirror.
    if (isPracticeBot(victim)) {
      const attacker = attackerOf(ev.damageSource, victim);
      // V2.8: a spawn-protected player can't hit the opponent either.
      if (attacker && protectionVerdict({ attackerUntil: session(attacker).protectedUntil, now: now(), hasAttacker: true, cause: ev.damageSource.cause }) === "attacker") {
        ev.cancel = true;
        noteProtected(attacker);
        return;
      }
      if (!beforeBotHurt(ev, attacker)) {
        ev.cancel = true;
        return;
      }
      applySwap(ev, attacker);
      // V2.7 kit perks (Assassin backstab) work on practice opponents too.
      perkBeforeHurt(ev, victim, attacker, isMeleeBy(ev, attacker));
      applyBowDamage(ev); // V2.8
    }
    return;
  }
  const vs = session(victim);
  const attacker = attackerOf(ev.damageSource, victim);

  // V2.5 Water Clutch: nobody is ever hurt on a tower; a fall is recorded
  // (= a failed landing) and cancelled, so nobody dies from the drop.
  if (vs.mode === "clutch") {
    onClutchHurt(victim, ev.damageSource.cause);
    ev.cancel = true;
    return;
  }
  // V2.8 BUILD mode: builders are never hurt and never hurt anybody.
  if (vs.mode === "build" || (attacker && session(attacker).mode === "build")) {
    ev.cancel = true;
    return;
  }
  // 2.9 Ice Boat Racing: nobody racing is ever hurt or hurts anybody.
  if (vs.mode === "boat" || (attacker && session(attacker).mode === "boat")) {
    ev.cancel = true;
    return;
  }
  // Lobby + AFK garden: nobody gets hurt (void handled separately).
  if (vs.mode === "lobby" || vs.mode === "afk") {
    ev.cancel = true;
    return;
  }
  // V2.4 Victory Flash: the killer is frozen for <= 4.5 s - they can't be
  // hurt and can't hurt anyone (no advantage either way). Our own void kill
  // (selfDestruct) still goes through.
  if ((flashBusy(victim.id) || (attacker && flashBusy(attacker.id))) && ev.damageSource.cause !== EntityDamageCause.selfDestruct) {
    ev.cancel = true;
    return;
  }
  // Your own Animal-kit mobs never hurt you.
  const srcEntity = ev.damageSource.damagingEntity;
  if (srcEntity && !(srcEntity instanceof Player) && ownerIdOf(srcEntity) === victim.id) {
    ev.cancel = true;
    return;
  }
  if (attacker) {
    const as = session(attacker);
    // Must be in the same arena to fight.
    if (as.mode !== vs.mode || as.arenaId !== vs.arenaId) {
      ev.cancel = true;
      return;
    }
  }
  // V2.8 spawn protection (FFA, duels, Sumo rounds, practice, events): a
  // protected player is never hurt and can't hurt anyone; it ends by itself.
  // (Before V2.8: FFA only, 3 s, and attacking removed your own protection.)
  const pv = protectionVerdict({ victimUntil: vs.protectedUntil, attackerUntil: attacker ? session(attacker).protectedUntil : 0, now: now(), hasAttacker: !!attacker, cause: ev.damageSource.cause });
  if (pv !== "ok") {
    ev.cancel = true;
    if (pv === "attacker" && attacker) noteProtected(attacker);
    return;
  }
  if (vs.mode === "duel") {
    const duel = duelOf(victim);
    if (!duel || duel.state !== "fighting") {
      ev.cancel = true;
      return;
    }
  }

  // Attribute swap (melee only).
  applySwap(ev, attacker);
  // V2.7 kit perks that change damage (Assassin backstab).
  perkBeforeHurt(ev, victim, attacker, isMeleeBy(ev, attacker));
  // V2.8: bow arrows x2.5 (bow.js).
  applyBowDamage(ev);

  // Hit by a practice opponent: exact, difficulty-based damage.
  const src = ev.damageSource.damagingEntity;
  if (src && !attacker && isPracticeBot(src)) {
    if (!beforePlayerHurtByBot(ev, victim, src)) {
      ev.cancel = true;
      return;
    }
  }

  // V2.6: blast credit is remembered now - by the time the after-events run
  // the crystal is gone, and the kill falls back to this combat tag.
  if (attacker && !(src instanceof Player)) vs.lastAttacker = { id: attacker.id, name: attacker.name, tick: now() };

  // Sumo / Boxing: knockback only — keep the hit, heal right after.
  // (selfDestruct = our own void kill, which must always go through.)
  const kit = getKit(vs.kitId ?? "");
  if (kit?.rules.noDamage && ev.damageSource.cause !== EntityDamageCause.selfDestruct) ev.damage = Math.min(ev.damage, 1);
}

/** V2.8: attacker id -> banked swap-Elo state (server session; a relog keeps the caps). */
const swapElo = new Map();

/**
 * V2.8: a landed swap-hit on a real player: VFX for every bonus swap, and
 * 0.5 Elo per VALID swap (swaplogic.js rules + anti-farm caps).
 */
function rewardSwap(attacker, victim, hint) {
  if (!hint || !(hint.delta > 0)) return;
  try {
    const l = victim.location;
    const at = { x: l.x, y: l.y + 1.1, z: l.z };
    victim.dimension.spawnParticle("minecraft:magic_critical_hit_emitter", at);
    victim.dimension.spawnParticle("minecraft:electric_spark_particle", at);
  } catch {}
  const as = session(attacker);
  const vs = session(victim);
  const why = swapInvalidReason({
    delta: hint.delta,
    victimIsPlayer: victim instanceof Player,
    victimId: victim.id,
    attackerId: attacker.id,
    mode: as.mode,
    unratedArena: eventNoStats(vs.arenaId),
    noDamageKit: !!getKit(vs.kitId ?? "")?.rules.noDamage,
  });
  if (why || as.mode !== vs.mode || as.arenaId !== vs.arenaId) return;
  let st = swapElo.get(attacker.id);
  if (!st) swapElo.set(attacker.id, (st = newSwapState()));
  const r = bankSwap(st, victim.id, now(), CONFIG.attributeSwap.elo);
  if (r.credit > 0) adjustElo(attacker.id, attacker.name, r.credit, "§bATTRIBUTE SWAP");
}

/** Show the "Attribute swap" action-bar note for a landed swap-hit. */
function showSwapHint(attacker) {
  const hint = pendingHints.get(attacker.id);
  if (!hint) return undefined;
  pendingHints.delete(attacker.id);
  if (profileOf(attacker).settings.hints) {
    const pretty = (id) => (id ?? "hand").replace("minecraft:", "").replace(/_/g, " ");
    const sign = hint.delta > 0 ? `§a+${hint.delta.toFixed(1)}` : `§c${hint.delta.toFixed(1)}`;
    actionbar(attacker, `§bAttribute swap §7${pretty(hint.from)} §8> §7${pretty(hint.to)} ${sign}`);
  }
  if (hint.delta > 0) sound(attacker, "random.anvil_land", 2, 0.15);
  return hint;
}

world.afterEvents.entityHurt.subscribe((ev) => {
  const victim = ev.hurtEntity;
  if (!(victim instanceof Player)) {
    if (isValid(victim) && isPracticeBot(victim)) {
      afterBotHurt(victim);
      const attacker = attackerOf(ev.damageSource, victim);
      if (attacker) {
        session(attacker).swap.lastAttack = now();
        showSwapHint(attacker);
        perkAfterHurt(victim, attacker, ev.damageSource);
      }
    }
    return;
  }
  const vs = session(victim);
  const src = ev.damageSource.damagingEntity;
  if (src && isValid(src) && isPracticeBot(src)) afterBotHit(src, victim);
  const attacker = attackerOf(ev.damageSource, victim);
  if (attacker) {
    session(attacker).swap.lastAttack = now();
    vs.lastAttacker = { id: attacker.id, name: attacker.name, tick: now() };
    const as = session(attacker);
    as.lastAttacker = as.lastAttacker && now() - as.lastAttacker.tick < CONFIG.combat.tagTicks ? as.lastAttacker : { id: victim.id, name: victim.name, tick: now() };
    rewardSwap(attacker, victim, showSwapHint(attacker));
  }
  // V2.7 Flawless Victory: remember who took damage in this duel (any damage counts).
  if (vs.mode === "duel" && ev.damage > 0) {
    const duel = duelOf(victim);
    if (duel && duel.state === "fighting") (duel.hurt ??= {})[victim.id] = true;
  }
  // V2.7 kit perks (Bloodlust, Fleet Foot, Undertow).
  if (vs.mode !== "lobby" && vs.mode !== "afk" && vs.mode !== "clutch") perkAfterHurt(victim, attacker, ev.damageSource);
  const kit = getKit(vs.kitId ?? "");
  if (kit?.rules.noDamage) {
    system.run(() => {
      if (isValid(victim)) victim.getComponent("minecraft:health")?.resetToMaxValue();
    });
    // Boxing counts landed melee punches only (no wind charges / projectiles).
    const melee = MELEE.has(ev.damageSource.cause) && !ev.damageSource.damagingProjectile && ev.damageSource.damagingEntity?.id === attacker?.id;
    if (kit.rules.boxing && attacker && melee && vs.mode === "duel") onBoxingHit(attacker, victim);
  }
});

// ---------------------------------------------------------------------------
//  Deaths
// ---------------------------------------------------------------------------
world.afterEvents.entityDie.subscribe((ev) => {
  const victim = ev.deadEntity;
  if (!(victim instanceof Player)) return;
  const vs = session(victim);
  // V2.12: one death per life. A second entityDie for the same player before
  // they respawned (duplicate / out-of-order callback) is ignored: no second
  // Elo loss, no second kill for anyone, no second arena exit.
  if (!noteDeath(victim.id, { mode: vs.mode, arenaId: vs.arenaId })) return;
  // V2.12: a clean respawn forced by the recovery (recovery.js forceRespawn) is never a death in the stats.
  if (vs.recoveryKill !== undefined && now() - vs.recoveryKill <= 10) {
    vs.recoveryKill = undefined;
    vs.mode = "lobby";
    vs.arenaId = undefined;
    vs.lastAttacker = undefined;
    return;
  }
  // Arena life over: remove Animal-kit mobs, restore Trapper changes.
  if (vs.arenaId) fireArenaExit({ playerId: victim.id, playerName: victim.name, arenaId: vs.arenaId, kitId: vs.kitId, reason: "death" });
  if (vs.mode === "clutch") {
    // Only possible via /kill and the like: never a PvP death.
    onClutchDeath(victim);
    vs.lastAttacker = undefined;
    return;
  }
  if (vs.mode === "practice") {
    // Practice deaths never touch Elo / kills / deaths: just start a new round.
    onPracticePlayerDeath(victim);
    vs.lastAttacker = undefined;
    return;
  }
  let killer = attackerOf(ev.damageSource, victim);
  // V2.12: self-elimination (own crystal / anchor / fall) is never a kill of
  // yourself: the last opponent who hit you gets it, or nobody.
  if (killer && killer.id === victim.id) killer = undefined;
  if (!killer && vs.lastAttacker && now() - vs.lastAttacker.tick < CONFIG.combat.tagTicks && vs.lastAttacker.id !== victim.id) {
    killer = playerById(vs.lastAttacker.id);
  }
  // V2.12: a killer who is dead too (same-tick mutual kill) is "down": the
  // kill still counts, but they are never healed / refilled / flashed.
  const killerDown = !!killer && isDown(killer);
  // V2.8: Binding Vows (vows.js) - a real fight death.
  if (vs.mode === "duel" || vs.mode === "ffa") emitV24({ type: "death", killer: victim, mode: vs.mode });
  if (vs.mode === "duel") onDuelDeath(victim, { killerDown });
  else if (vs.mode === "ffa") onFfaDeath(victim, killer, { killerDown, killerArenaId: killerDown && killer ? pendingDeath(killer.id)?.arenaId : undefined });
  vs.mode = "lobby";
  vs.arenaId = undefined;
  vs.lastAttacker = undefined;
});

// V2.8: FFA spawn-protection countdown on the action bar + "over" note.
// (Duels / practice show their own countdown titles.) Purely cosmetic: the
// protection itself is a tick number and ends by itself.
system.runInterval(() => {
  const t = now();
  for (const p of world.getAllPlayers()) {
    const s = session(p);
    if (s.mode !== "ffa" || !s.protectedUntil) continue;
    const left = secondsLeft(s, t);
    if (left > 0) actionbar(p, `§aSpawn protection §f${left}s`);
    else if (!s.protectNoted) {
      s.protectNoted = true;
      actionbar(p, "§7Spawn protection over - §cfight!");
    }
  }
}, 20);

// ---------------------------------------------------------------------------
//  Per-tick: swap tracking + void / bounds checks
// ---------------------------------------------------------------------------
system.runInterval(() => {
  const t = now();
  for (const p of world.getAllPlayers()) {
    const s = session(p);
    if (s.mode !== "lobby" && s.mode !== "boat") observeHeld(p, t);
  }
}, 1);

system.runInterval(() => {
  for (const p of world.getAllPlayers()) {
    const s = session(p);
    const loc = p.location;
    if (s.mode === "lobby") {
      if (p.hasTag("tpvp_admin")) continue;
      if (inLobby(loc) && loc.y < CONFIG.world.lobby.y - 6) teleport(p, CONFIG.world.lobbySpawn);
      continue;
    }
    if (s.mode === "clutch") continue; // clutch.js watches its own players (lanes are sealed)
    if (s.mode === "build") continue; // V2.8: roles.js keeps builders inside their construction zone
    if (s.mode === "boat") continue; // 2.9: iceboat.js watches its racers (track, falls, boats)
    if (s.mode === "afk") {
      if (loc.y < AFK_ARENA.floorY - 4) teleport(p, AFK_ARENA.ffaSpawns[0].pos, AFK_ARENA.ffaSpawns[0].look);
      continue;
    }
    const arena = arenaById(s.arenaId ?? "");
    if (!arena) {
      sendToLobby(p);
      continue;
    }
    if (arena.mapId === "sumo") {
      // Sumo: falling below the platform loses the round. Sumo players take
      // no damage, so this is registered directly instead of via a death.
      if (loc.y < arena.floorY - CONFIG.combat.sumoFallDepth) {
        if (s.mode === "duel" && getKit(s.kitId ?? "")?.rules.sumo) {
          if (!onSumoFall(p)) {
            const duel = duelOf(p);
            // Fell during the round reset / countdown: just put them back.
            if (duel?.arena && duel.state !== "ended") {
              const i = duel.ids.indexOf(p.id);
              const sp = duel.arena.duelSpawns[Math.max(0, i)];
              teleport(p, sp.pos, sp.look);
            }
          }
        } else if (loc.y < arena.floorY - 6) {
          try {
            p.kill();
          } catch {}
        }
      }
      continue;
    }
    if (loc.y < arena.floorY - CONFIG.combat.voidDepth) {
      try {
        p.kill();
      } catch {}
    }
  }
}, 4);

world.afterEvents.playerHotbarSelectedSlotChange.subscribe((ev) => {
  if (session(ev.player).mode !== "lobby") observeHeld(ev.player);
});

