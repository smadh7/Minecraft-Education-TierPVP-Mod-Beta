// =============================================================================
//  Combat: damage rules per area, combat tagging (last-hit credit), kill
//  attribution, void deaths, and the Java attribute-swap mirror.
// =============================================================================
import { world, system, Player, EquipmentSlot, EntityDamageCause } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { session } from "./state.js";
import { getKit } from "./kits.js";
import { arenaById, inLobby } from "./arenas.js";
import { now, playerById, actionbar, teleport, isValid, sound } from "./util.js";
import { swapDamageDelta, inSwapWindow } from "./swapmath.js";
import { onFfaDeath } from "./ffa.js";
import { duelOf, onDuelDeath, onBoxingHit } from "./duels.js";
import { profileOf } from "./data.js";
import { sendToLobby } from "./lobby.js";
import { isPracticeBot, beforeBotHurt, beforePlayerHurtByBot, afterBotHit, afterBotHurt, onPracticePlayerDeath } from "./practice.js";

const MELEE = new Set([EntityDamageCause.entityAttack, EntityDamageCause.maceSmash]);

function mainhandId(player) {
  try {
    return player.getComponent("minecraft:equippable")?.getEquipment(EquipmentSlot.Mainhand)?.typeId;
  } catch {
    return undefined;
  }
}

/** Resolve the player responsible for damage (direct, projectile owner, or combat tag). */
function attackerOf(source, victim) {
  const e = source?.damagingEntity;
  if (e instanceof Player && e.id !== victim.id) return e;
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
  const victim = ev.hurtEntity;
  if (!(victim instanceof Player)) {
    // Practice opponents: owner-only hits, totems, health scale, swap mirror.
    if (isPracticeBot(victim)) {
      const attacker = attackerOf(ev.damageSource, victim);
      if (!beforeBotHurt(ev, attacker)) {
        ev.cancel = true;
        return;
      }
      applySwap(ev, attacker);
    }
    return;
  }
  const vs = session(victim);
  const attacker = attackerOf(ev.damageSource, victim);

  // Lobby: nobody gets hurt (void handled separately).
  if (vs.mode === "lobby") {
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
    // Attacking removes your own spawn protection.
    if (as.protectedUntil > now()) as.protectedUntil = 0;
  }
  if (vs.mode === "ffa" && vs.protectedUntil > now()) {
    ev.cancel = true;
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

  // Hit by a practice opponent: exact, difficulty-based damage.
  const src = ev.damageSource.damagingEntity;
  if (src && !attacker && isPracticeBot(src)) {
    if (!beforePlayerHurtByBot(ev, victim, src)) {
      ev.cancel = true;
      return;
    }
  }

  // Sumo / Boxing: knockback only — keep the hit, heal right after.
  const kit = getKit(vs.kitId ?? "");
  if (kit?.rules.noDamage) ev.damage = Math.min(ev.damage, 1);
});

/** Show the "Attribute swap" action-bar note for a landed swap-hit. */
function showSwapHint(attacker) {
  const hint = pendingHints.get(attacker.id);
  if (!hint) return;
  pendingHints.delete(attacker.id);
  if (profileOf(attacker).settings.hints) {
    const pretty = (id) => (id ?? "hand").replace("minecraft:", "").replace(/_/g, " ");
    const sign = hint.delta > 0 ? `§a+${hint.delta.toFixed(1)}` : `§c${hint.delta.toFixed(1)}`;
    actionbar(attacker, `§bAttribute swap §7${pretty(hint.from)} §8> §7${pretty(hint.to)} ${sign}`);
  }
  if (hint.delta > 0) sound(attacker, "random.anvil_land", 2, 0.15);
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
    showSwapHint(attacker);
  }
  const kit = getKit(vs.kitId ?? "");
  if (kit?.rules.noDamage) {
    system.run(() => {
      if (isValid(victim)) victim.getComponent("minecraft:health")?.resetToMaxValue();
    });
    if (kit.rules.boxing && attacker) onBoxingHit(attacker, victim);
  }
});

// ---------------------------------------------------------------------------
//  Deaths
// ---------------------------------------------------------------------------
world.afterEvents.entityDie.subscribe((ev) => {
  const victim = ev.deadEntity;
  if (!(victim instanceof Player)) return;
  const vs = session(victim);
  if (vs.mode === "practice") {
    // Practice deaths never touch Elo / kills / deaths: just start a new round.
    onPracticePlayerDeath(victim);
    vs.lastAttacker = undefined;
    return;
  }
  let killer = attackerOf(ev.damageSource, victim);
  if (!killer && vs.lastAttacker && now() - vs.lastAttacker.tick < CONFIG.combat.tagTicks) {
    killer = playerById(vs.lastAttacker.id);
  }
  if (vs.mode === "duel") onDuelDeath(victim);
  else if (vs.mode === "ffa") onFfaDeath(victim, killer);
  vs.mode = "lobby";
  vs.arenaId = undefined;
  vs.lastAttacker = undefined;
});

// ---------------------------------------------------------------------------
//  Per-tick: swap tracking + void / bounds checks
// ---------------------------------------------------------------------------
system.runInterval(() => {
  const t = now();
  for (const p of world.getAllPlayers()) {
    const s = session(p);
    if (s.mode !== "lobby") observeHeld(p, t);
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
    const arena = arenaById(s.arenaId ?? "");
    if (!arena) {
      sendToLobby(p);
      continue;
    }
    const depth = arena.mapId === "sumo" ? 3 : CONFIG.combat.voidDepth;
    if (loc.y < arena.floorY - depth) {
      try {
        p.kill();
      } catch {}
    }
  }
}, 4);

world.afterEvents.playerHotbarSelectedSlotChange.subscribe((ev) => {
  if (session(ev.player).mode !== "lobby") observeHeld(ev.player);
});

