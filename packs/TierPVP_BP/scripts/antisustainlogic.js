// =============================================================================
//  V2.12 Combo kit anti-sustain (pure rules, unit-tested; antisustain.js wires
//  them to the engine).
//
//  A Combo player who keeps eating golden apples can stay on absorption hearts
//  forever: every hit only eats the yellow hearts. Rule: count the opponent's
//  hits that ONLY consumed absorption (health itself unchanged). After 3 such
//  hits in one encounter, the 4th one breaks through - the remaining
//  absorption is removed and that hit's damage lands on the red health,
//  never below 1 HP (it can't kill).
//
//    * qualifying hit: another player's melee / projectile hit, absorption
//      on, health unchanged (misses never fire a hurt event; self-damage and
//      environmental damage have no opponent and are ignored),
//    * reset: a hit that reached the red health, the bypass itself, a new
//      encounter (another attacker, or 10 s without a hit), death / leaving,
//    * dedupe: one count per attacker per tick (a hit reported twice in the
//      same tick counts once).
// =============================================================================

export const ANTI_SUSTAIN = Object.freeze({
  /** Absorption-only hits before the next one breaks through. */
  hits: 3,
  /** No hit from the same attacker for this long = a new encounter. */
  encounterTicks: 200,
  /** The bypass never leaves less than this (never kills). */
  minHealth: 1,
  /** Only the Combo kit (the target's fight kit). */
  kits: ["combo"],
});

/**
 * @typedef {{attacker:string, n:number, last:number}} SustainState
 * @typedef {{attackerId?:string, targetId:string, tick:number, absorbedOnly:boolean}} SustainHit
 */

/**
 * One hurt event for a Combo player.
 * @param {SustainState|undefined} st
 * @param {SustainHit} hit
 * @returns {{state: SustainState|undefined, action: "ignore"|"count"|"reset"|"bypass"}}
 */
export function sustainStep(st, hit, cfg = ANTI_SUSTAIN) {
  if (!hit.attackerId || hit.attackerId === hit.targetId) return { state: st, action: "ignore" };
  let cur = st;
  if (cur && (cur.attacker !== hit.attackerId || hit.tick - cur.last > cfg.encounterTicks || hit.tick < cur.last)) cur = undefined; // new encounter
  if (cur && cur.last === hit.tick) return { state: cur, action: "ignore" }; // same hit reported twice
  if (!hit.absorbedOnly) return { state: undefined, action: "reset" };
  const n = cur?.n ?? 0;
  if (n >= cfg.hits) return { state: undefined, action: "bypass" };
  return { state: { attacker: hit.attackerId, n: n + 1, last: hit.tick }, action: "count" };
}

/** Health after a bypass: the hit's damage on the red health, never below minHealth (never lethal). */
export function bypassHealth(health, damage, cfg = ANTI_SUSTAIN) {
  const h = Number.isFinite(health) ? health : cfg.minHealth;
  const d = Math.max(0, Number.isFinite(damage) ? damage : 0);
  return Math.max(cfg.minHealth, Math.min(h, h - d));
}

/** Did this hit only eat absorption? (health unchanged, absorption was on, real damage) */
export function absorbedOnly(pre, post, damage) {
  if (!pre || !pre.absorbing || !(damage > 0)) return false;
  if (!Number.isFinite(pre.health) || !Number.isFinite(post)) return false;
  return post >= pre.health - 0.001;
}
