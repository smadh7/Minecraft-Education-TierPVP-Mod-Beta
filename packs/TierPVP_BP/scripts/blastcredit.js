// =============================================================================
//  Explosion kill credit (V2.6, Crystal kit audit C1).
//
//  The engine reports an end-crystal explosion as damage FROM THE CRYSTAL
//  ENTITY, and a respawn-anchor explosion as damage from nobody. V2.5's
//  attackerOf() only knew players, projectiles and Animal pets, so a pure
//  crystal / anchor kill had no killer: no Elo, no kill, no refill, no Victory
//  Flash (unless the victim had also been hit by a sword within the combat
//  tag). Now:
//   * crystal -> the player who last hit it (sword, bow, another crystal's
//     blast inherits that crystal's owner), else the player who placed it;
//   * anchor  -> the player who detonated an anchor nearby a moment ago.
//  V2.8 CART PVP: a TNT minecart blast is credited the same way as a crystal:
//  whoever lit it (hit it / shot it - a Flame arrow) beats whoever placed it
//  on the rail. The same ledger tracks both entity types.
//  Stable APIs only. The pure rules below are unit tested; whether the engine
//  really reports the crystal as damagingEntity is an in-game check.
// =============================================================================
import { world, system, Player } from "@minecraft/server";

/** A placed crystal may be adopted this many ticks after the click. */
export const PLACE_TICKS = 5;
/** Credit an anchor blast this long after the detonating click (ticks). */
export const ANCHOR_TICKS = 4;
/** Anchor blasts reach about 10 blocks (power 5). */
export const ANCHOR_DIST2 = 12 * 12;
/** Forget crystals after this long (ticks); they are swept long before. */
export const CRYSTAL_TTL = 20 * 60 * 5;

/**
 * @typedef {{placer?:string, hitter?:string, tick:number}} CrystalInfo
 * @typedef {{playerId:string, loc:{x:number,y:number,z:number}, tick:number}} Mark
 */
export function createLedger() {
  return {
    /** @type {Map<string, CrystalInfo>} crystal entity id -> who owns it */
    crystals: new Map(),
    /** @type {Mark[]} crystal placements waiting for their entity */
    placements: [],
    /** @type {Mark[]} recent anchor detonations */
    anchors: [],
  };
}

const d2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;

export function notePlacement(L, playerId, loc, tick) {
  L.placements = L.placements.filter((m) => tick - m.tick <= PLACE_TICKS);
  L.placements.push({ playerId, loc, tick });
}

/** A crystal entity appeared: whose click was it? */
export function adoptCrystal(L, crystalId, loc, tick) {
  let best;
  let bestD = 9;
  for (const m of L.placements) {
    if (tick - m.tick > PLACE_TICKS || tick < m.tick) continue;
    const d = d2(m.loc, loc);
    if (d <= bestD) {
      bestD = d;
      best = m;
    }
  }
  if (!best) return undefined;
  L.placements.splice(L.placements.indexOf(best), 1);
  const info = L.crystals.get(crystalId) ?? { tick };
  info.placer = best.playerId;
  info.tick = tick;
  L.crystals.set(crystalId, info);
  return best.playerId;
}

/** Someone hit a crystal (it is about to blow up): they own the blast. */
export function noteCrystalHit(L, crystalId, playerId, tick) {
  if (!playerId) return;
  const info = L.crystals.get(crystalId) ?? { tick };
  info.hitter = playerId;
  info.tick = tick;
  L.crystals.set(crystalId, info);
}

/** Player credited for this crystal's blast (hitter beats placer). */
export function crystalCredit(L, crystalId) {
  const info = L.crystals.get(crystalId);
  return info ? (info.hitter ?? info.placer) : undefined;
}

export function noteAnchorUse(L, playerId, loc, tick) {
  L.anchors = L.anchors.filter((m) => tick - m.tick <= ANCHOR_TICKS);
  L.anchors.push({ playerId, loc, tick });
}

/** Player who set off an anchor close to `loc` just now. */
export function anchorCredit(L, loc, tick) {
  let best;
  let bestD = ANCHOR_DIST2;
  for (const m of L.anchors) {
    if (tick - m.tick > ANCHOR_TICKS || tick < m.tick) continue;
    const d = d2(m.loc, loc);
    if (d <= bestD) {
      bestD = d;
      best = m.playerId;
    }
  }
  return best;
}

export function pruneLedger(L, tick) {
  for (const [id, info] of L.crystals) if (tick - info.tick > CRYSTAL_TTL) L.crystals.delete(id);
  L.placements = L.placements.filter((m) => tick - m.tick <= PLACE_TICKS);
  L.anchors = L.anchors.filter((m) => tick - m.tick <= ANCHOR_TICKS);
}

// ---- engine wiring --------------------------------------------------------------
const ledger = createLedger();
const CRYSTAL = "minecraft:end_crystal";
/** V2.8 CART PVP. */
export const TNT_CART = "minecraft:tnt_minecart";
const BLAST_ENTITIES = new Set([CRYSTAL, TNT_CART]);
const RAILS = new Set(["minecraft:rail", "minecraft:golden_rail", "minecraft:activator_rail", "minecraft:detector_rail"]);
const now = () => system.currentTick;

/**
 * Player id responsible for an explosion hurting `victim`, or undefined.
 * @param {any} source EntityDamageSource
 * @param {{x:number,y:number,z:number}} victimLoc
 */
export function blastOwnerId(source, victimLoc) {
  const e = source?.damagingEntity;
  if (e) {
    let typeId;
    let id;
    try {
      typeId = e.typeId;
      id = e.id;
    } catch {
      return undefined;
    }
    return BLAST_ENTITIES.has(typeId) ? crystalCredit(ledger, id) : undefined;
  }
  if (String(source?.cause) === "blockExplosion") return anchorCredit(ledger, victimLoc, now());
  return undefined;
}

/** combat.js: a crystal got hurt (= is exploding). */
export function onCrystalHurt(crystal, source) {
  try {
    const by = source?.damagingEntity;
    if (by instanceof Player) noteCrystalHit(ledger, crystal.id, by.id, now());
    else if (BLAST_ENTITIES.has(by?.typeId)) noteCrystalHit(ledger, crystal.id, crystalCredit(ledger, by.id), now()); // chain reaction
    else {
      // V2.8: a Flame arrow / any projectile: its shooter lit it.
      const owner = by?.getComponent?.("minecraft:projectile")?.owner;
      if (owner instanceof Player) noteCrystalHit(ledger, crystal.id, owner.id, now());
    }
  } catch {}
}

world.beforeEvents.playerInteractWithBlock.subscribe((ev) => {
  if (!ev.isFirstEvent) return;
  const item = ev.itemStack?.typeId;
  let blockId;
  try {
    blockId = ev.block.typeId;
  } catch {
    return;
  }
  const b = ev.block.location;
  if (item === CRYSTAL && (blockId === "minecraft:obsidian" || blockId === "minecraft:bedrock")) {
    notePlacement(ledger, ev.player.id, { x: b.x + 0.5, y: b.y + 1, z: b.z + 0.5 }, now());
  } else if (item === TNT_CART && RAILS.has(blockId)) {
    notePlacement(ledger, ev.player.id, { x: b.x + 0.5, y: b.y + 0.3, z: b.z + 0.5 }, now()); // V2.8 cart on its rail
  } else if (blockId === "minecraft:respawn_anchor" && item !== "minecraft:glowstone") {
    let charge = 0;
    try {
      charge = Number(ev.block.permutation.getState("respawn_anchor_charge") ?? 0);
    } catch {}
    if (charge > 0) noteAnchorUse(ledger, ev.player.id, { x: b.x + 0.5, y: b.y + 0.5, z: b.z + 0.5 }, now());
  }
});

world.afterEvents.entitySpawn.subscribe((ev) => {
  try {
    if (BLAST_ENTITIES.has(ev.entity.typeId)) adoptCrystal(ledger, ev.entity.id, ev.entity.location, now());
  } catch {}
});

// Backup for the hit (the hurt before-event is the main path).
world.afterEvents.entityHitEntity.subscribe((ev) => {
  try {
    if (BLAST_ENTITIES.has(ev.hitEntity?.typeId) && ev.damagingEntity instanceof Player) noteCrystalHit(ledger, ev.hitEntity.id, ev.damagingEntity.id, now());
  } catch {}
});
world.afterEvents.projectileHitEntity.subscribe((ev) => {
  try {
    const hit = ev.getEntityHit()?.entity;
    if (BLAST_ENTITIES.has(hit?.typeId) && ev.source instanceof Player) noteCrystalHit(ledger, hit.id, ev.source.id, now());
  } catch {}
});

system.runInterval(() => pruneLedger(ledger, now()), 200);

/** Test hook. */
export function _blastLedger() {
  return ledger;
}
