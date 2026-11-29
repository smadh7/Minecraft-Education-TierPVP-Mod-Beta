// =============================================================================
//  Animal kit - pure rules (V2.6). No engine calls here, so every rule can be
//  unit tested in Node. kitrules.js does the engine work with these.
//
//  V2.6 fixes (see docs/KIT_AUDIT_V2.6.md, "Animals"):
//   A1 egg -> entity id: Bedrock's zombie villager egg spawns
//      minecraft:zombie_villager_v2, so the V2.5 exact-id match never adopted
//      it (an ownerless mob that could hurt its owner and was never removed).
//   A2 several eggs in flight per player (V2.5 kept one, a fast second use
//      overwrote the first and that mob was never adopted).
//   A3 the alive cap counts eggs that are still hatching.
//   A4 the closest pending egg wins when two owners hatch the same mob type
//      next to each other.
//   A5 pets are pointed at a real opponent (spawn, and every time a pet's hit
//      is refused: owner, spawn protection, countdown, other arena).
//   A6 the owner can't hit their own pet (a hurt mob turns on its attacker).
//   A7 a spawn egg used ON a mob (baby spawn: no owner, no cap) is refused
//      in fights.
//   A8 stray arena mobs (missed adoption, jockey chickens, mobs left by an
//      older version or lost by /reload) are recognised and swept.
//   A9 the owner's own witch potions don't debuff the owner.
//   Bug 10: a kit refill only hands out the eggs still allowed by the cap.
// =============================================================================

/** How long after an egg use the spawned mob may still be adopted (ticks). */
export const ADOPT_TICKS = 10;
/** Max squared distance between the clicked block and the new mob. */
export const ADOPT_DIST2 = 64;
/** Pets look for an opponent up to this far away (blocks). */
export const TARGET_RANGE = 24;
/** A pet is redirected at most this often (ticks). */
export const RETARGET_COOLDOWN = 20;

/** Entity ids a spawn egg can produce (Bedrock renamed a few mobs to _v2). */
const ALIASES = {
  "minecraft:zombie_villager": ["minecraft:zombie_villager", "minecraft:zombie_villager_v2"],
  "minecraft:villager": ["minecraft:villager", "minecraft:villager_v2"],
};

/** "minecraft:husk_spawn_egg" -> ["minecraft:husk"] */
export function eggEntityTypes(eggItemId) {
  const base = String(eggItemId).replace(/_spawn_egg$/, "");
  return ALIASES[base] ?? [base];
}

/** Entity id -> Animal-kit id ("minecraft:zombie_villager_v2" -> "zombie_villager"). */
export function animalIdOfEntity(typeId) {
  const id = String(typeId).replace(/^minecraft:/, "");
  return id.endsWith("_v2") ? id.slice(0, -3) : id;
}

/**
 * Every entity id that belongs to the Animal kit, plus the riders/mounts a
 * spawn egg may add (baby zombies can hatch on a chicken).
 * @param {{id:string}[]} animals
 */
export function arenaMobTypes(animals) {
  const set = new Set(["minecraft:chicken"]);
  for (const a of animals) for (const t of eggEntityTypes(`minecraft:${a.id}_spawn_egg`)) set.add(t);
  return set;
}

/**
 * Drop eggs that can no longer hatch.
 * @template {{tick:number}} T
 * @param {T[]} list
 * @returns {T[]}
 */
export function prunePending(list, tick) {
  return list.filter((p) => tick - p.tick <= ADOPT_TICKS);
}

/**
 * Which pending egg does a freshly spawned mob belong to?
 * @param {Map<string, {types:string[], tick:number, loc:{x:number,y:number,z:number}, arenaId?:string}[]>} pending
 * @returns {{ownerId:string, index:number}|undefined} the closest match
 */
export function matchPending(pending, typeId, loc, tick) {
  let best;
  let bestD = Infinity;
  for (const [ownerId, list] of pending) {
    list.forEach((p, index) => {
      if (!p.types.includes(typeId) || tick - p.tick > ADOPT_TICKS || tick < p.tick) return;
      const d = (loc.x - p.loc.x) ** 2 + (loc.y - p.loc.y) ** 2 + (loc.z - p.loc.z) ** 2;
      if (d > ADOPT_DIST2 || d >= bestD) return;
      bestD = d;
      best = { ownerId, index };
    });
  }
  return best;
}

/** Alive pets + eggs still hatching must stay under the cap. */
export function capReached(alive, hatching, max) {
  return alive + hatching >= max;
}

/**
 * Eggs a kit (re)fill may hand out (V2.6, bug 10): never more than the room
 * left under the cap, so a kill refill with pets alive can't stockpile eggs.
 */
export function eggRefill(eggs, alive, hatching, max) {
  const room = Math.max(0, max - Math.max(0, alive) - Math.max(0, hatching));
  return Math.max(0, Math.min(Math.floor(eggs), room));
}

/**
 * Best opponent for a pet: the nearest candidate within range.
 * @template T
 * @param {{x:number,y:number,z:number}} petLoc
 * @param {{entity:T, loc:{x:number,y:number,z:number}}[]} candidates (already filtered: never the owner)
 * @returns {T|undefined}
 */
export function pickTarget(petLoc, candidates, range = TARGET_RANGE) {
  let best;
  let bestD = range * range;
  for (const c of candidates) {
    const d = (c.loc.x - petLoc.x) ** 2 + (c.loc.y - petLoc.y) ** 2 + (c.loc.z - petLoc.z) ** 2;
    if (d <= bestD) {
      bestD = d;
      best = c.entity;
    }
  }
  return best;
}

/**
 * May this player be targeted by the pets of `owner`?
 * @param {{id:string, mode:string, arenaId?:string, duelId?:string|number, protectedUntil?:number, flashBusy?:boolean, spectator?:boolean}} owner
 * @param {{id:string, mode:string, arenaId?:string, duelId?:string|number, protectedUntil?:number, flashBusy?:boolean, spectator?:boolean}} other
 */
export function isPetOpponent(owner, other, tick) {
  if (!owner || !other || other.id === owner.id) return false;
  if (!["ffa", "duel"].includes(owner.mode)) return false; // practice: only the owner's bot
  if (other.mode !== owner.mode || !owner.arenaId || other.arenaId !== owner.arenaId) return false;
  if (owner.mode === "duel" && (!owner.duelId || other.duelId !== owner.duelId)) return false;
  if ((other.protectedUntil ?? 0) > tick) return false;
  if (other.flashBusy || other.spectator) return false;
  return true;
}

/**
 * Splash/lingering potions thrown by an owner's witch must not debuff the
 * owner. True when a tracked potion of this owner was close to the owner.
 * @param {{ownerId:string, tick:number, loc:{x:number,y:number,z:number}}[]} potions
 */
export function ownWitchSplash(potions, ownerId, ownerLoc, tick, radius = 5, maxAge = 100) {
  return potions.some((p) => p.ownerId === ownerId && tick - p.tick <= maxAge && (p.loc.x - ownerLoc.x) ** 2 + (p.loc.y - ownerLoc.y) ** 2 + (p.loc.z - ownerLoc.z) ** 2 <= radius * radius);
}

/** Effects a witch throws (the owner keeps everything else). */
export const WITCH_EFFECTS = new Set(["poison", "slowness", "weakness", "instant_damage", "minecraft:poison", "minecraft:slowness", "minecraft:weakness", "minecraft:instant_damage"]);

// -----------------------------------------------------------------------------
//  V2.7 fix: transformed pets keep their owner.
//  A pet that transforms (zombie villager cured into a villager, villager or
//  pig struck by lightning, ...) is a brand-new entity in Bedrock: no tag, no
//  owner. It used to be swept as a stray (or, for types outside the kit,
//  left in the arena forever). The removed pet and the "Transformed" spawn
//  are paired by time and place (either may come first).
// -----------------------------------------------------------------------------
/** Max ticks between a pet's removal and the transformed mob's spawn. */
export const TRANSFORM_TICKS = 5;
/** Max squared distance between the old pet and the new mob. */
export const TRANSFORM_DIST2 = 9;

/**
 * Closest fresh record to `loc` (records: removed pets, or transformed spawns).
 * @template {{tick:number, loc:{x:number,y:number,z:number}}} T
 * @param {T[]} records
 * @returns {number} index, or -1
 */
export function matchTransform(records, loc, tick) {
  let best = -1;
  let bestD = Infinity;
  records.forEach((r, i) => {
    if (Math.abs(tick - r.tick) > TRANSFORM_TICKS) return;
    const d = (r.loc.x - loc.x) ** 2 + (r.loc.y - loc.y) ** 2 + (r.loc.z - loc.z) ** 2;
    if (d <= TRANSFORM_DIST2 && d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

/** Drop records older than TRANSFORM_TICKS. */
export function pruneTransform(records, tick) {
  return records.filter((r) => tick - r.tick <= TRANSFORM_TICKS);
}
