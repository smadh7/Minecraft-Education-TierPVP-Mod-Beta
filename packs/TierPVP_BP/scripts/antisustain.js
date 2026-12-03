// =============================================================================
//  V2.12 Combo kit anti-sustain - engine wiring (rules: antisustainlogic.js).
//  Cost: two hurt-event checks that leave at once unless the hurt player is
//  fighting with the Combo kit; no tick loop, state only while a Combo player
//  is being hit (dropped on death / leave / encounter end).
// =============================================================================

import { world, system, Player } from "@minecraft/server";
import { session, fightKitId } from "./state.js";
import { isValid, actionbar, sound } from "./util.js";
import { ANTI_SUSTAIN, sustainStep, bypassHealth, absorbedOnly } from "./antisustainlogic.js";

const PROJECTILE_OR_MELEE = new Set(["entityAttack", "projectile", "maceSmash"]);
/** @type {Map<string, {attacker:string, n:number, last:number}>} target id -> state */
const states = new Map();
/** @type {Map<string, {health:number, absorbing:boolean, tick:number}>} health just before the hit */
const pre = new Map();

function tick() {
  try {
    return system.currentTick;
  } catch {
    return 0;
  }
}

function comboTarget(p) {
  if (!(p instanceof Player)) return false;
  const s = session(p);
  if (s.mode !== "ffa" && s.mode !== "duel") return false;
  return ANTI_SUSTAIN.kits.includes(fightKitId(s) ?? "");
}

/** The opponent behind a hit (melee or their projectile); undefined = environment / self. */
function opponentOf(ev, target) {
  const src = ev.damageSource;
  if (!PROJECTILE_OR_MELEE.has(String(src?.cause))) return undefined;
  const e = src?.damagingEntity;
  if (e instanceof Player && e.id !== target.id) return e;
  return undefined;
}

world.beforeEvents.entityHurt.subscribe((ev) => {
  const t = ev.hurtEntity;
  if (!comboTarget(t)) return;
  try {
    const hp = t.getComponent("minecraft:health");
    pre.set(t.id, { health: hp?.currentValue ?? NaN, absorbing: !!t.getEffect("absorption"), tick: tick() });
  } catch {}
});

world.afterEvents.entityHurt.subscribe((ev) => {
  const target = ev.hurtEntity;
  if (!comboTarget(target) || !isValid(target)) return;
  const now = tick();
  const before = pre.get(target.id);
  pre.delete(target.id);
  const opp = opponentOf(ev, target);
  let post = NaN;
  try {
    post = target.getComponent("minecraft:health")?.currentValue ?? NaN;
  } catch {}
  if (post <= 0) {
    states.delete(target.id);
    return;
  }
  const fresh = before && now - before.tick <= 1 ? before : undefined;
  const r = sustainStep(states.get(target.id), { attackerId: opp?.id, targetId: target.id, tick: now, absorbedOnly: absorbedOnly(fresh, post, ev.damage) });
  if (r.state) states.set(target.id, r.state);
  else if (r.action !== "ignore") states.delete(target.id);
  if (r.action === "bypass") breakThrough(target, opp, post, ev.damage);
});

/** The 4th absorption-only hit: absorption gone, the hit lands on the red health (never lethal). */
function breakThrough(target, opp, health, damage) {
  try {
    target.removeEffect("absorption");
  } catch {}
  try {
    target.getComponent("minecraft:health")?.setCurrentValue(bypassHealth(health, damage));
  } catch {}
  try {
    target.dimension.spawnParticle("minecraft:critical_hit_emitter", { x: target.location.x, y: target.location.y + 1.2, z: target.location.z });
  } catch {}
  sound(target, "random.break", 1, 0.7);
  actionbar(target, "§6Your absorption shattered!");
  if (opp && isValid(opp)) {
    sound(opp, "random.break", 0.8, 1.2);
    actionbar(opp, "§6Absorption broken!");
  }
}

world.afterEvents.entityDie.subscribe((ev) => {
  try {
    states.delete(ev.deadEntity.id);
    pre.delete(ev.deadEntity.id);
  } catch {}
});
world.afterEvents.playerLeave.subscribe((ev) => {
  states.delete(ev.playerId);
  pre.delete(ev.playerId);
});

/** Tests / debug. */
export function sustainStateOf(id) {
  return states.get(id);
}
