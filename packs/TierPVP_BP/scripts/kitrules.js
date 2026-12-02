// =============================================================================
//  Kit mechanics added in V2.1:
//   * Mace kit elytra (V2.4 variants): PERMA ELY repaired, FIREWORKS wears
//     out after ~25 s of flight (restored by legit kills), NO ELY none.
//     The old ~20 s budget (enforceElytra) stays for any other elytra kit.
//   * Animal kits: spawn-egg ownership, owner safety, kill credit, cleanup.
//   * Trapper: a block journal so every block a Trapper places or mines is
//     restored when the Trapper's life in that arena ends (death, /spawn,
//     disconnect, combat log, server restart).
//   * Water / lava bucket rules.
//   * V2.2: Trapper blueprint repair. Pistons, observers and lava + water
//     (cobblestone / obsidian) change blocks without any player event, so
//     the journal alone can't see them. When a Trapper's life ends in an
//     FFA arena (which is never rebuilt), the area around everything they
//     touched is compared with the map's own build plan and every block that
//     differs is put back. This is what makes pistons / observers safe in FFA.
//   * V2.2.1: exact bucket tracking + immediate, owner-aware liquid cleanup
//     in EVERY mode (FFA, Duels, Practice) when a Trapper's life ends, so a
//     dead Trapper's lava never stays in the arena, while a living Trapper's
//     traps are left alone.
//  Stable @minecraft/server APIs only (Education 26.32, no experiments).
// =============================================================================
import { world, system, Player, BlockPermutation, BlockVolume, EquipmentSlot, GameMode, EntityDamageCause, EntityInitializationCause } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { session, fightKitId } from "./state.js";
import { getKit, fightKit, animalById, ANIMALS } from "./kits.js";
import { arenaById, innerBounds, onArenaRebuild, arenaPlan, arenaAt } from "./arenas.js";
import { blueprintRegion, specId, sameBlockFamily, padBox, inBox, growBox } from "./blueprint.js";
import { onArenaExit } from "./hooks.js";
import { eventProtects, eventHoldsLiquids } from "./eventhooks.js";
import { key, now, dim, isValid, playerById } from "./util.js";
import { elytraDurabilityLeft, setEggBudget } from "./kitapply.js";
import { flashBusy } from "./v24hooks.js";
import { eggEntityTypes, animalIdOfEntity, arenaMobTypes, prunePending, matchPending, capReached, eggRefill, pickTarget, isPetOpponent, ownWitchSplash, WITCH_EFFECTS, TARGET_RANGE, RETARGET_COOLDOWN, matchTransform, pruneTransform } from "./animallogic.js";

const K = CONFIG.kits;
const COMBAT_MODES = new Set(["ffa", "duel", "practice"]);

/** Kit of a player who is currently fighting in an arena (else undefined). */
export function activeKit(player) {
  const s = session(player);
  if (!COMBAT_MODES.has(s.mode) || !s.arenaId) return undefined;
  return fightKit(fightKitId(s) ?? "");
}

// =============================================================================
//  Elytra budget
// =============================================================================
/**
 * Durability that must remain on the elytra after `glideTicks` of gliding.
 * Vanilla elytras lose 1 durability per second of gliding and stop working
 * at 1, so "seconds left + 1" is exactly the remaining flight time. The
 * script only ever *lowers* durability to this value, so repairs (anvils,
 * mending, XP) and elytra swapping can never extend a life's budget.
 */
export function elytraAllowedLeft(glideTicks, seconds = K.elytraSeconds) {
  const left = Math.max(0, seconds * 20 - glideTicks);
  return Math.max(1, Math.ceil(left / 20) + 1);
}

function enforceElytra(player, s) {
  try {
    const eq = player.getComponent("minecraft:equippable");
    const chest = eq?.getEquipment(EquipmentSlot.Chest);
    if (chest?.typeId !== "minecraft:elytra") return;
    const dur = chest.getComponent("minecraft:durability");
    if (!dur) return;
    const allowed = Math.min(elytraAllowedLeft(s.glideTicks ?? 0), elytraDurabilityLeft());
    const left = dur.maxDurability - dur.damage;
    if (left > allowed) {
      dur.damage = dur.maxDurability - allowed;
      eq.setEquipment(EquipmentSlot.Chest, chest);
    }
  } catch {}
}

/**
 * V2.4 FIREWORKS variant: durability that must remain after `glideTicks` of
 * gliding so a FULL elytra lasts `seconds` of continuous flight.
 * Real numbers: vanilla elytra max durability 432, -1 per second of gliding,
 * unusable at 1 left -> 431 usable points. 431 / 25 s = 17.24 per second in
 * total (vanilla's 1 + 16.24 from the script). Like the old budget this only
 * ever LOWERS durability, so vanilla wear is part of the total, not added
 * on top of it.
 */
export function fireworkAllowedLeft(glideTicks, maxDurability = 432, seconds = CONFIG.v24.mace.fireworksFlightSeconds) {
  const perSecond = (maxDurability - 1) / seconds;
  const used = Math.ceil((Math.max(0, glideTicks) / 20) * perSecond - 1e-9);
  return Math.max(1, maxDurability - used);
}

/** PERMA ELY: repair once this much wear has built up (rare re-equips). */
export const PERMA_REPAIR_AT = 60;

function wearElytra(player, s, variant) {
  try {
    const eq = player.getComponent("minecraft:equippable");
    const chest = eq?.getEquipment(EquipmentSlot.Chest);
    if (chest?.typeId !== "minecraft:elytra") return;
    const dur = chest.getComponent("minecraft:durability");
    if (!dur) return;
    if (variant === "perma") {
      if (dur.damage >= PERMA_REPAIR_AT) {
        dur.damage = 0;
        eq.setEquipment(EquipmentSlot.Chest, chest);
      }
      return;
    }
    const allowed = fireworkAllowedLeft(s.glideTicks ?? 0, dur.maxDurability);
    if (dur.maxDurability - dur.damage > allowed) {
      dur.damage = dur.maxDurability - allowed;
      eq.setEquipment(EquipmentSlot.Chest, chest);
    }
  } catch {}
}

system.runInterval(() => {
  for (const p of world.getAllPlayers()) {
    const kit = activeKit(p);
    if (!kit?.rules.elytra) continue;
    const s = session(p);
    let gliding = false;
    try {
      gliding = p.isGliding;
    } catch {}
    if (gliding) s.glideTicks = (s.glideTicks ?? 0) + 4;
    if (kit.rules.maceVariants || kit.rules.spearVariants) {
      // V2.4 variants (s.maceVariant = variant of the kit given last, set by
      // applyKit from the profile; V2.4.1: the Spear kit shares this code).
      const v = s.maceVariant ?? CONFIG.v24.mace.defaultVariant;
      if (v === "perma" || v === "fireworks") wearElytra(p, s, v);
    } else enforceElytra(p, s);
  }
}, 4);

// =============================================================================
//  Animal kits
// =============================================================================
const OWNER_PROP = "tpvp:owner";
const ARENA_PROP = "tpvp:arena";
const PET_TAG = "tpvp_pet";

/** Owner player id of an Animal-kit mob (undefined for anything else). */
export function ownerIdOf(entity) {
  try {
    if (!entity || entity instanceof Player) return undefined;
    const v = entity.getDynamicProperty(OWNER_PROP);
    return typeof v === "string" ? v : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Eggs still hatching: playerId -> [{types, tick, arenaId, loc}]
 * (V2.6: a list, a fast second egg no longer overwrites the first).
 * @type {Map<string, {types:string[], tick:number, arenaId?:string, loc:{x:number,y:number,z:number}}[]>}
 */
const pendingEggs = new Map();
/** Alive pets: playerId -> Set<Entity> */
const pets = new Map();
/** petId -> last tick it was redirected (V2.6). */
const lastRetarget = new Map();
/** Tracked witch potions: [{entity, ownerId, tick, loc}] (V2.6). */
let witchPotions = [];
/** Last egg use anywhere (the stray sweep only runs around Animal fights). */
let lastEggTick = -100000;
const ARENA_MOBS = arenaMobTypes(ANIMALS);

function petsOf(playerId) {
  let set = pets.get(playerId);
  if (!set) pets.set(playerId, (set = new Set()));
  for (const e of [...set]) if (!isValid(e)) set.delete(e);
  return set;
}

export function petCount(playerId) {
  return petsOf(playerId).size;
}

function hatching(playerId) {
  const list = prunePending(pendingEggs.get(playerId) ?? [], now());
  if (list.length) pendingEggs.set(playerId, list);
  else pendingEggs.delete(playerId);
  return list.length;
}

// V2.6 (bug 10): a kit refill tops eggs up only to the room left under the cap.
setEggBudget((player) => eggRefill(K.animalEggs, petCount(player.id), hatching(player.id), K.animalMaxAlive));

/** Can this player use a spawn egg right now? Returns an error text or undefined. */
export function spawnEggBlockReason(player, itemTypeId) {
  const kit = activeKit(player);
  if (!kit?.rules.animal) return "§cSpawn eggs only work with an Animal kit.";
  const s = session(player);
  const want = `minecraft:${s.animal}_spawn_egg`;
  if (itemTypeId !== want) return "§cThat egg doesn't belong to your kit.";
  if (s.mode === "duel") {
    // Only once the fight started (no pets during the countdown).
    if (s.protectedUntil > now()) return "§cWait for the fight to start.";
  }
  if (capReached(petCount(player.id), hatching(player.id), K.animalMaxAlive)) return `§cYou already have ${K.animalMaxAlive} mobs out.`;
  return undefined;
}

export function noteEggUse(player, itemTypeId, loc) {
  const list = prunePending(pendingEggs.get(player.id) ?? [], now());
  list.push({ types: eggEntityTypes(itemTypeId), tick: now(), arenaId: session(player).arenaId, loc });
  pendingEggs.set(player.id, list);
  lastEggTick = now();
}

// V2.7 fix: transformed pets keep their owner (animallogic.js matchTransform).
/** Pets that just left the world: [{ownerId, arenaId, tick, loc}] */
let goneP = [];
/** Transformed spawns nobody claimed yet: [{entity, tick, loc}] */
let freshT = [];
world.beforeEvents.entityRemove.subscribe((ev) => {
  const e = ev.removedEntity;
  try {
    if (!e.hasTag(PET_TAG)) return;
    const ownerId = ownerIdOf(e);
    if (!ownerId) return;
    const l = e.location;
    const rec = { ownerId, arenaId: String(e.getDynamicProperty(ARENA_PROP) ?? ""), tick: now(), loc: { x: l.x, y: l.y, z: l.z } };
    // Read-only here (before event): pair / adopt a tick later.
    system.run(() => {
      freshT = pruneTransform(freshT, now()).filter((t) => isValid(t.entity));
      const i = matchTransform(freshT, rec.loc, rec.tick);
      if (i >= 0) {
        const [t] = freshT.splice(i, 1);
        adoptTransformed(t.entity, rec);
      } else {
        goneP = pruneTransform(goneP, now());
        goneP.push(rec);
      }
    });
  } catch {}
});

function adoptTransformed(e, rec) {
  const owner = playerById(rec.ownerId);
  const s = owner ? session(owner) : undefined;
  // Owner gone or out of that arena: nobody to give it back to, remove it.
  if (!owner || !s || !COMBAT_MODES.has(s.mode) || s.arenaId !== rec.arenaId) {
    try {
      e.remove();
    } catch {}
    return;
  }
  adoptPet(e, rec.ownerId, rec.arenaId);
}

world.afterEvents.entitySpawn.subscribe((ev) => {
  const e = ev.entity;
  let typeId;
  try {
    typeId = e.typeId;
  } catch {
    return;
  }
  if (typeId === "minecraft:splash_potion" || typeId === "minecraft:lingering_potion") {
    noteWitchPotion(e);
    return;
  }
  if (ev.cause === EntityInitializationCause.Transformed) {
    try {
      const l = e.location;
      const t = now();
      goneP = pruneTransform(goneP, t);
      const i = matchTransform(goneP, l, t);
      if (i >= 0) {
        const [rec] = goneP.splice(i, 1);
        adoptTransformed(e, rec);
      } else if (arenaAt(l)) {
        freshT = pruneTransform(freshT, t);
        freshT.push({ entity: e, tick: t, loc: { x: l.x, y: l.y, z: l.z } });
      }
    } catch {}
    return;
  }
  if (pendingEggs.size === 0) return;
  let l;
  try {
    l = e.location;
  } catch {
    return;
  }
  const m = matchPending(pendingEggs, typeId, l, now());
  if (!m) return;
  const list = pendingEggs.get(m.ownerId) ?? [];
  const [pend] = list.splice(m.index, 1);
  if (list.length === 0) pendingEggs.delete(m.ownerId);
  adoptPet(e, m.ownerId, pend.arenaId);
});

function adoptPet(e, ownerId, arenaId) {
  const owner = playerById(ownerId);
  try {
    e.setDynamicProperty(OWNER_PROP, ownerId);
    e.setDynamicProperty(ARENA_PROP, arenaId ?? "");
    e.addTag(PET_TAG);
    const a = animalById(animalIdOfEntity(e.typeId));
    if (owner) e.nameTag = `§a${owner.name}'s ${a?.name ?? "mob"}`;
    // Arenas are at permanent noon: don't let undead pets burn.
    e.addEffect("fire_resistance", 20 * 60 * 30, { amplifier: 0, showParticles: false });
    if (owner && e.typeId === "minecraft:wolf") e.getComponent("minecraft:tameable")?.tame(owner);
  } catch {}
  petsOf(ownerId).add(e);
  // V2.6: point it at an opponent straight away (hostile mobs otherwise go
  // for the nearest player, which is usually the owner who just hatched it).
  system.runTimeout(() => redirectPet(e), 2);
}

/** Candidates (never the owner) a pet of `owner` may be pointed at. */
function opponentsFor(owner, pet) {
  const s = session(owner);
  const me = { id: owner.id, mode: s.mode, arenaId: s.arenaId, duelId: s.duelId };
  const out = [];
  if (s.mode === "practice") {
    // The owner's own practice opponent only.
    try {
      for (const b of dim().getEntities({ tags: [`tpvp_owner_${owner.id}`], location: pet.location, maxDistance: TARGET_RANGE })) out.push({ entity: b, loc: b.location });
    } catch {}
    return out;
  }
  for (const p of world.getAllPlayers()) {
    if (p.id === owner.id) continue;
    const ps = session(p);
    let spectator = false;
    try {
      spectator = p.getGameMode() === GameMode.Spectator;
    } catch {}
    const other = { id: p.id, mode: ps.mode, arenaId: ps.arenaId, duelId: ps.duelId, protectedUntil: ps.protectedUntil, flashBusy: flashBusy(p.id), spectator };
    if (isPetOpponent(me, other, now())) out.push({ entity: p, loc: p.location });
  }
  return out;
}

/**
 * V2.6: make a pet go after a real opponent. There is no stable "set target"
 * API, so the pet is provoked: a 1-damage hit credited to the opponent (the
 * vanilla hurt-by-target behaviour then picks that opponent), and the pet's
 * health is put straight back. Rate-limited per pet. Returns the new target.
 */
export function redirectPet(pet, force = false) {
  if (!isValid(pet)) return undefined;
  const ownerId = ownerIdOf(pet);
  const owner = ownerId ? playerById(ownerId) : undefined;
  if (!owner) return undefined;
  const t = now();
  if (!force && t - (lastRetarget.get(pet.id) ?? -1000) < RETARGET_COOLDOWN) return undefined;
  lastRetarget.set(pet.id, t);
  let target;
  try {
    target = pickTarget(pet.location, opponentsFor(owner, pet));
  } catch {}
  if (!target) return undefined;
  if (pet.typeId === "minecraft:wolf") return target; // tamed: follows its owner's fights
  try {
    const hp = pet.getComponent("minecraft:health");
    const before = hp?.currentValue ?? 0;
    if (before <= 2) return undefined;
    pet.applyDamage(1, { cause: EntityDamageCause.entityAttack, damagingEntity: target });
    if (isValid(pet)) hp?.setCurrentValue(before);
  } catch {}
  return target;
}

/** combat.js: a pet's hit on a player was refused (owner, protection, ...). */
export function onPetHitRefused(pet) {
  system.run(() => redirectPet(pet));
}

/** Can an owner's attack on their own pet be refused? (V2.6: stops pets turning on their owner.) */
export function isOwnPet(entity, playerId) {
  return !!playerId && ownerIdOf(entity) === playerId;
}

// ---- witch potions (V2.6) ---------------------------------------------------
function noteWitchPotion(e) {
  let src;
  try {
    src = e.getComponent("minecraft:projectile")?.owner;
  } catch {}
  const ownerId = src ? ownerIdOf(src) : undefined;
  if (!ownerId) return;
  witchPotions.push({ entity: e, ownerId, tick: now(), loc: e.location });
}

system.runInterval(() => {
  if (witchPotions.length === 0) return;
  const t = now();
  witchPotions = witchPotions.filter((p) => t - p.tick <= 100);
  for (const p of witchPotions) {
    try {
      if (isValid(p.entity)) p.loc = p.entity.location;
    } catch {}
  }
}, 1);

world.beforeEvents.effectAdd.subscribe((ev) => {
  if (witchPotions.length === 0 || !WITCH_EFFECTS.has(ev.effectType)) return;
  const p = ev.entity;
  if (!(p instanceof Player)) return;
  let loc;
  try {
    loc = p.location;
  } catch {
    return;
  }
  if (ownWitchSplash(witchPotions, p.id, loc, now())) ev.cancel = true;
});

// ---- spawn eggs on mobs (V2.6) ----------------------------------------------
// Using a spawn egg ON a mob of the same type hatches a baby without any
// itemUseOn event: no ownership, no cap, never cleaned up. Refused (except
// for Creative builders outside the arenas).
world.beforeEvents.playerInteractWithEntity.subscribe((ev) => {
  const id = ev.itemStack?.typeId ?? "";
  if (!id.endsWith("_spawn_egg")) return;
  let creative = false;
  try {
    creative = ev.player.getGameMode() === GameMode.Creative && !COMBAT_MODES.has(session(ev.player).mode);
  } catch {}
  if (!creative) ev.cancel = true;
});

/** Every tagged pet of this player (in memory AND in the world: survives /reload). */
function allPetsOf(playerId) {
  const set = new Set(petsOf(playerId));
  try {
    for (const e of dim().getEntities({ tags: [PET_TAG] })) if (ownerIdOf(e) === playerId) set.add(e);
  } catch {}
  return set;
}

/** Remove all mobs of a player (their arena life ended). */
export function removePets(playerId) {
  for (const e of allPetsOf(playerId)) {
    try {
      lastRetarget.delete(e.id);
      if (isValid(e)) e.remove();
    } catch {}
  }
  pets.delete(playerId);
  pendingEggs.delete(playerId);
  witchPotions = witchPotions.filter((p) => p.ownerId !== playerId);
}

/** Stray Animal-kit mobs inside a fighting arena (never adopted / old versions). */
function sweepStrays() {
  let list = [];
  try {
    list = dim().getEntities({ excludeTags: [PET_TAG], excludeTypes: ["minecraft:player", "minecraft:item", "minecraft:xp_orb"] });
  } catch {}
  let removed = 0;
  for (const e of list) {
    try {
      if (!ARENA_MOBS.has(e.typeId)) continue;
      // Just hatched: give the adoption a moment.
      if (pendingEggs.size > 0 && matchPending(pendingEggs, e.typeId, e.location, now())) continue;
      if (!arenaAt(e.location)) continue;
      e.remove();
      removed++;
    } catch {}
  }
  return removed;
}

// Safety net (also covers server restarts): every pet whose owner is offline
// or no longer fighting in the pet's arena is removed. V2.6: stray mobs in an
// arena are swept while Animal fights are going on (and once after start-up).
let strayCheckAt = 200;
system.runInterval(() => {
  let list = [];
  try {
    list = dim().getEntities({ tags: [PET_TAG] });
  } catch {}
  for (const e of list) {
    const owner = playerById(ownerIdOf(e) ?? "");
    let arenaId = "";
    try {
      arenaId = String(e.getDynamicProperty(ARENA_PROP) ?? "");
    } catch {}
    const s = owner ? session(owner) : undefined;
    if (!owner || !s || !COMBAT_MODES.has(s.mode) || s.arenaId !== arenaId) {
      try {
        lastRetarget.delete(e.id);
        e.remove();
      } catch {}
    }
  }
  for (const id of [...lastRetarget.keys()]) if (now() - (lastRetarget.get(id) ?? 0) > 6000) lastRetarget.delete(id);
  const t = now();
  if (list.length > 0 || t - lastEggTick < 20 * 60 || t >= strayCheckAt) {
    if (t >= strayCheckAt) strayCheckAt = Infinity;
    sweepStrays();
  }
}, 40);

/** Test hook: internal state sizes. */
export function _animalState() {
  return { pending: pendingEggs, pets, lastRetarget, witchPotions };
}

// =============================================================================
//  Trapper block journal
// =============================================================================
/**
 * key -> {a: arenaId, x,y,z, t: original block type, s: original states, o: owner ids}
 * Original = the block before the FIRST Trapper change at that position.
 * A block is restored when its last owning Trapper's life ends, so two
 * Trappers in the same arena never undo each other's live traps.
 * l = the owner who changed it last (V2.2).
 * @type {Map<string, {a:string,x:number,y:number,z:number,t:string,s:Record<string,any>,o:string[],l?:string}>}
 */
const journal = new Map();
const JOURNAL_KEY = "tpvp:trapj";
let journalDirty = false;
/** Restores that could not run yet (chunk unloaded). */
const pendingRestore = new Map();

export function isTrapper(player) {
  return !!activeKit(player)?.rules.trapper;
}

/** Is this position one a Trapper is keeping (no decay / sweep while they live)? */
export function trapperKeeps(k) {
  const j = journal.get(k);
  return !!j && j.o.length > 0;
}

export function journalSize(ownerId) {
  let n = 0;
  for (const j of journal.values()) if (j.o.includes(ownerId)) n++;
  return n;
}

/**
 * May a Trapper change the block at `loc` in their arena?
 * Inside the sealed box only, never deeper than CONFIG.kits.trapperDigDepth
 * below the arena floor, never a barrier.
 */
export function trapperMayEdit(player, loc, typeId) {
  const s = session(player);
  const arena = arenaById(s.arenaId ?? "");
  if (!arena) return false;
  if (typeId === "minecraft:barrier" || typeId === "minecraft:bedrock") return false;
  if (eventProtects(loc, arena.id)) return false; // V2.3: the NUKE bunker
  const b = innerBounds(arena);
  if (loc.x < b.min.x || loc.x > b.max.x || loc.z < b.min.z || loc.z > b.max.z) return false;
  if (loc.y < arena.floorY - K.trapperDigDepth || loc.y > b.max.y - 1) return false;
  return journalSize(player.id) < K.trapperMaxBlocks || journal.has(key(loc.x, loc.y, loc.z));
}

/**
 * Record the original block at `loc` before a Trapper changes it.
 * Safe to call from before-events (only reads the world).
 * @param {import("@minecraft/server").BlockPermutation|undefined} perm original block (undefined = air)
 */
export function journalChange(ownerId, arenaId, loc, perm) {
  const k = key(loc.x, loc.y, loc.z);
  let j = journal.get(k);
  if (!j) {
    let t = "minecraft:air";
    let st = {};
    try {
      if (perm) {
        t = perm.type.id;
        st = perm.getAllStates();
      }
    } catch {}
    j = { a: arenaId, x: loc.x, y: loc.y, z: loc.z, t, s: st, o: [] };
    journal.set(k, j);
  }
  if (!j.o.includes(ownerId)) j.o.push(ownerId);
  j.l = ownerId; // who changed it last (V2.2: owner-aware liquid cleanup)
  noteZone(ownerId, arenaId, loc);
  journalDirty = true;
}

// =============================================================================
//  Trapper zones + blueprint repair (V2.2)
// =============================================================================
/**
 * Bounding box of everything one Trapper changed in one arena this life.
 * `pp` = they activated a piston (bigger repair padding).
 * @type {Map<string, {o:string, a:string, min:{x:number,y:number,z:number}, max:{x:number,y:number,z:number}, pp?:boolean}>}
 */
const zones = new Map();
/** Repairs waiting to run / running: {a, min, max} (already padded + clipped). */
const repairQueue = [];
let repairRunning = false;
let repairRetryTick = 0;

function zoneKey(ownerId, arenaId) {
  return `${ownerId}|${arenaId}`;
}

function noteZone(ownerId, arenaId, loc) {
  const zk = zoneKey(ownerId, arenaId);
  const z = zones.get(zk);
  if (z) growBox(z, loc.x, loc.y, loc.z);
  else zones.set(zk, { o: ownerId, a: arenaId, ...growBox(undefined, loc.x, loc.y, loc.z) });
}

/** Repair padding for a zone: liquids flow ~7, pistons reach 13 (+13 chained). */
function zonePad(z) {
  return z.pp ? K.trapperRepairPistonPad : K.trapperRepairPad;
}

/** The box a zone's repair covers (padded, clipped to the arena's sealed interior). */
export function repairBoxFor(z, arena) {
  return padBox(z, zonePad(z), innerBounds(arena));
}

/** Queue a blueprint repair for one ended Trapper life. */
// -----------------------------------------------------------------------------
//  V2.4: fresh blocks / liquids of OTHER living players (bucket bug part 2)
// -----------------------------------------------------------------------------
/**
 * protection.js registers its placed-block tracker here (no import cycle).
 * guard(key, arenaId, exceptOwnerId) -> true if a living player (other than
 * the Trapper whose life ended) placed something there recently: the
 * Trapper cleanup / blueprint repair must not delete it.
 * liquids(arenaId, exceptOwnerId) -> those players' fresh liquid sources.
 * @type {{guard:(k:string, a:string, o?:string)=>boolean, liquids:(a:string, o?:string)=>{x:number,y:number,z:number}[]} | undefined}
 */
let placedGuard;
export function setPlacedGuard(g) {
  placedGuard = g;
}
function guarded(k, arenaId, exceptOwner) {
  try {
    return !!placedGuard?.guard(k, arenaId, exceptOwner);
  } catch {
    return false;
  }
}

function queueRepair(z) {
  const arena = arenaById(z.a);
  if (!arena) return;
  const box = repairBoxFor(z, arena);
  if (!box) return;
  repairQueue.push({ a: z.a, min: box.min, max: box.max, o: z.o });
  journalDirty = true;
}

/** Cells another LIVE Trapper's traps may occupy (repaired when they die instead). */
function liveZonesIn(arenaId) {
  const out = [];
  for (const z of zones.values()) {
    if (z.a !== arenaId) continue;
    const arena = arenaById(z.a);
    const box = arena && repairBoxFor(z, arena);
    if (box) out.push(box);
  }
  return out;
}

function matchesSpec(block, spec) {
  if (!sameBlockFamily(block.typeId, specId(spec))) return false;
  if (typeof spec === "string" || !spec.states) return true;
  try {
    for (const [k, v] of Object.entries(spec.states)) if (block.permutation.getState(k) !== v) return false;
  } catch {}
  return true;
}

function permOf(spec) {
  try {
    return typeof spec === "string" ? BlockPermutation.resolve(spec) : BlockPermutation.resolve(spec.id, spec.states ?? {});
  } catch {
    return BlockPermutation.resolve(specId(spec));
  }
}

/**
 * Compare one box with the arena's build plan and put back every block that
 * differs. Generator for system.runJob (spread over ticks, never a spike).
 * Skips positions a live Trapper is still keeping. Returns via `done`.
 */
function* repairJob(r, done) {
  const arena = arenaById(r.a);
  if (!arena || arena.building) return done(true, 0);
  const d = dim();
  if (!d.isChunkLoaded(r.min) || !d.isChunkLoaded(r.max) || !d.isChunkLoaded({ x: r.min.x, y: r.min.y, z: r.max.z }) || !d.isChunkLoaded({ x: r.max.x, y: r.min.y, z: r.min.z })) return done(false, 0);
  const bp = blueprintRegion(arenaPlan(arena), r.min, r.max);
  yield;
  let live = liveZonesIn(r.a);
  const changed = new Set();
  let n = 0;
  for (let y = r.min.y; y <= r.max.y; y++) {
    for (let z = r.min.z; z <= r.max.z; z++) {
      for (let x = r.min.x; x <= r.max.x; x++) {
        if (++n % 400 === 0) {
          yield;
          live = liveZonesIn(r.a); // a Trapper may have started building meanwhile
        }
        const spec = bp.at(x, y, z);
        if (spec === undefined) continue; // the plan never touches this cell
        const k = key(x, y, z);
        if (trapperKeeps(k)) continue;
        if (live.some((b) => inBox(b, x, y, z))) continue;
        if (guarded(k, r.a, r.o)) continue; // V2.4: another living player's fresh block / liquid
        let block;
        try {
          block = d.getBlock({ x, y, z });
        } catch {
          block = undefined;
        }
        if (!block) {
          // Chunk unloaded meanwhile: stop; the whole box is retried later
          // (repairs are idempotent: matching blocks are left alone).
          unstickPlayers(r.a, changed);
          return done(false, changed.size);
        }
        if (matchesSpec(block, spec)) continue;
        try {
          d.setBlockPermutation({ x, y, z }, permOf(spec));
          changed.add(k);
        } catch {}
      }
    }
  }
  unstickPlayers(r.a, changed);
  return done(true, changed.size);
}

function pumpRepairs() {
  if (repairRunning || repairQueue.length === 0 || system.currentTick < repairRetryTick) return;
  const r = repairQueue.find((j) => !eventHoldsLiquids(j.a)); // V2.3: wait for FLOOR IS LAVA to end
  if (!r) return;
  repairRunning = true;
  let reported = false;
  const finish = (finished, count) => {
    if (reported) return;
    reported = true;
    onRepairDone(r, finished, count);
  };
  function* guarded() {
    try {
      yield* repairJob(r, finish);
    } catch (e) {
      console.warn(`[TierPvP] Trapper repair failed in ${r.a}: ${e}`);
      finish(false, 0);
    }
  }
  system.runJob(guarded());
}

function onRepairDone(r, finished, count) {
  repairRunning = false;
  const i = repairQueue.indexOf(r);
  if (finished) {
    if (i >= 0) repairQueue.splice(i, 1);
    if (count) console.log(`[TierPvP] Trapper repair: ${count} block(s) restored in ${r.a}`);
  } else {
    // Chunk not loaded (nobody nearby) or an error: move it to the back, retry later.
    if (i >= 0) repairQueue.push(...repairQueue.splice(i, 1));
    repairRetryTick = system.currentTick + 100;
  }
  journalDirty = true;
}
system.runInterval(pumpRepairs, 5);

/** Pending repairs (admin / tests). */
export function pendingRepairs() {
  return repairQueue.length;
}

// Pistons (incl. sticky) move blocks without any break / place event: mark the
// owner's zone so its repair gets the bigger piston padding. Observers and
// other redstone only change their own block state, which the journal and the
// repair already cover.
world.afterEvents.pistonActivate.subscribe((ev) => {
  try {
    const j = journal.get(key(ev.block.x, ev.block.y, ev.block.z));
    if (!j) return;
    for (const o of j.o) {
      const z = zones.get(zoneKey(o, j.a));
      if (z && !z.pp) {
        z.pp = true;
        journalDirty = true;
      }
    }
  } catch {}
});

function restoreEntry(k, j) {
  const d = dim();
  const loc = { x: j.x, y: j.y, z: j.z };
  try {
    if (!d.isChunkLoaded(loc)) {
      pendingRestore.set(k, j);
      return false;
    }
    let perm;
    try {
      perm = BlockPermutation.resolve(j.t, j.s);
    } catch {
      perm = BlockPermutation.resolve(j.t);
    }
    d.setBlockPermutation(loc, perm);
  } catch (e) {
    console.warn(`[TierPvP] trapper restore failed at ${k}: ${e}`);
  }
  pendingRestore.delete(k);
  return true;
}

/** Push players out of blocks that were just restored around them. */
function unstickPlayers(arenaId, keys) {
  if (keys.size === 0) return;
  const d = dim();
  for (const p of world.getAllPlayers()) {
    if (session(p).arenaId !== arenaId) continue;
    const l = p.location;
    const fx = Math.floor(l.x);
    const fy = Math.floor(l.y);
    const fz = Math.floor(l.z);
    if (!keys.has(key(fx, fy, fz)) && !keys.has(key(fx, fy + 1, fz))) continue;
    for (let y = fy + 1; y < fy + 8; y++) {
      try {
        const a = d.getBlock({ x: fx, y, z: fz });
        const b = d.getBlock({ x: fx, y: y + 1, z: fz });
        if (a?.isAir && b?.isAir) {
          p.teleport({ x: l.x, y, z: l.z });
          break;
        }
      } catch {}
    }
  }
}

/** A Trapper's life in an arena ended: restore everything only they were keeping. */
export function releaseTrapper(ownerId, arenaId) {
  const restored = new Set();
  const d = dim();
  for (const [k, j] of journal) {
    if (j.a !== arenaId || !j.o.includes(ownerId)) continue;
    j.o = j.o.filter((o) => o !== ownerId);
    journalDirty = true;
    if (j.o.length > 0) {
      // Another LIVING Trapper also changed this cell: it stays theirs. But if
      // what is there now is THIS Trapper's liquid (they changed it last),
      // that liquid goes now (V2.2).
      if (j.l === ownerId) {
        j.l = undefined;
        try {
          if (LIQUID_FAMILY.has(d.getBlock({ x: j.x, y: j.y, z: j.z })?.typeId ?? "")) {
            d.setBlockType({ x: j.x, y: j.y, z: j.z }, "minecraft:air");
            restored.add(k);
          }
        } catch {}
      }
      continue;
    }
    journal.delete(k);
    if (restoreEntry(k, j)) restored.add(k);
  }
  if (restored.size) unstickPlayers(arenaId, restored);
  const zk = zoneKey(ownerId, arenaId);
  const z = zones.get(zk);
  if (z) {
    zones.delete(zk);
    journalDirty = true;
    endedZone(z);
  }
  return restored.size;
}

/**
 * One Trapper life in one arena is over: clean up the area around everything
 * they touched (V2.2).
 *  * Every mode, immediately: lava / water / powder snow that isn't the map's
 *    own and isn't a living Trapper's (cleanLiquids).
 *  * FFA (never rebuilt) and practice (next round is in the same pit): full
 *    blueprint repair for what liquids / pistons left behind (cobblestone,
 *    obsidian, moved blocks). Duel arenas are rebuilt from the plan right
 *    after the match anyway.
 */
function endedZone(z) {
  const arena = arenaById(z.a);
  const box = arena && padBox(z, K.trapperRepairPad, innerBounds(arena));
  if (box) {
    const job = { a: z.a, min: box.min, max: box.max, o: z.o };
    let ok = false;
    try {
      ok = cleanLiquids(job);
    } catch (e) {
      console.warn(`[TierPvP] Trapper liquid cleanup failed in ${z.a}: ${e}`);
    }
    if (!ok) {
      liquidQueue.push(job);
      journalDirty = true;
    }
  }
  if (z.a.startsWith("ffa_") || z.a.startsWith("practice_")) queueRepair(z);
}

// =============================================================================
//  Liquid cleanup (V2.2): lava / water / powder snow left by a Trapper
// =============================================================================
const CLEAN_TYPES = ["minecraft:lava", "minecraft:flowing_lava", "minecraft:water", "minecraft:flowing_water", "minecraft:powder_snow"];
const LIQUID_FAMILY = new Set(CLEAN_TYPES);
/** Cleanups waiting for their chunks to load: {a, min, max}. */
const liquidQueue = [];

/** Liquid cleanups still waiting (admin / tests). */
export function pendingLiquidCleanups() {
  return liquidQueue.length;
}

/**
 * Should the cleanup keep this liquid block? Pure (unit tested).
 * `live` = journal entries in this arena that a LIVING Trapper owns.
 *  * Exact owner check for sources: kept only if a living Trapper's journal
 *    entry is at this very cell and they are the one who changed it last.
 *  * Water can make new sources next to a live water source: kept within 2.
 *  * Flowing liquid is kept only if it can be coming from a living
 *    Trapper's cell (within 8 sideways, at or above it); everything else is
 *    a dead Trapper's leftover flow and goes at once.
 * @param {{x:number,y:number,z:number}} loc
 * @param {boolean} source
 * @param {string} typeId
 * @param {Map<string, {x:number,y:number,z:number,o:string[],l?:string}>} liveAt key -> live entry
 * @param {{x:number,y:number,z:number,o:string[],l?:string}[]} live
 */
export function keepLiquid(loc, source, typeId, liveAt, live) {
  const own = liveAt.get(`${loc.x},${loc.y},${loc.z}`);
  if (own && (own.l === undefined || own.o.includes(own.l))) return true;
  const water = typeId.endsWith("water");
  for (const e of live) {
    const dx = Math.abs(e.x - loc.x);
    const dz = Math.abs(e.z - loc.z);
    const dy = e.y - loc.y;
    if (source) {
      if (water && dx <= 2 && dz <= 2 && Math.abs(dy) <= 1) return true;
    } else if (dx <= 8 && dz <= 8 && dy >= 0 && dy <= 24) return true;
  }
  return false;
}

/**
 * Remove every lava / water / powder-snow block in the box that is not part
 * of the map and not a living Trapper's (sources AND flowing blocks, so the
 * lava is gone at once instead of slowly drying up). Synchronous; returns
 * false if part of the box isn't loaded (the whole box is retried: idempotent).
 */
function cleanLiquids(r) {
  const arena = arenaById(r.a);
  if (!arena || arena.building) return !arena;
  // V2.3 FLOOR IS LAVA: the event owns the arena's lava until it drains it.
  // Not done yet -> the job stays queued and runs right after the event.
  if (eventHoldsLiquids(r.a)) return false;
  const d = dim();
  const corners = [r.min, r.max, { x: r.min.x, y: r.min.y, z: r.max.z }, { x: r.max.x, y: r.min.y, z: r.min.z }];
  if (!corners.every((c) => d.isChunkLoaded(c))) return false;
  /** @type {{x:number,y:number,z:number,o:string[],l?:string}[]} */
  const live = [];
  const liveAt = new Map();
  for (const [k, j] of journal) {
    if (j.a !== r.a || j.o.length === 0) continue;
    live.push(j);
    liveAt.set(k, j);
  }
  // V2.4 bucket fix: liquids other LIVING players just placed with a bucket
  // (not journaled - they are not Trappers) count as "live" too, so a
  // Trapper dying nearby never deletes them (or their flow).
  try {
    for (const c of placedGuard?.liquids(r.a, r.o) ?? []) {
      const k = key(c.x, c.y, c.z);
      if (liveAt.has(k)) continue;
      const e = { x: c.x, y: c.y, z: c.z, o: ["placer"], l: "placer" };
      live.push(e);
      liveAt.set(k, e);
    }
  } catch {}
  const area = (r.max.x - r.min.x + 1) * (r.max.z - r.min.z + 1);
  const step = Math.max(1, Math.floor(32768 / Math.max(1, area)));
  let bp;
  let removed = 0;
  const changed = new Set();
  for (let y0 = r.min.y; y0 <= r.max.y; y0 += step) {
    let found;
    try {
      const vol = new BlockVolume({ x: r.min.x, y: y0, z: r.min.z }, { x: r.max.x, y: Math.min(r.max.y, y0 + step - 1), z: r.max.z });
      found = d.getBlocks(vol, { includeTypes: CLEAN_TYPES }, true);
    } catch {
      return false;
    }
    for (const loc of found.getBlockLocationIterator()) {
      try {
        const block = d.getBlock(loc);
        if (!block || !LIQUID_FAMILY.has(block.typeId)) continue;
        if (keepLiquid(loc, isSource(block), block.typeId, liveAt, live)) continue;
        bp ??= blueprintRegion(arenaPlan(arena), r.min, r.max);
        const spec = bp.at(loc.x, loc.y, loc.z);
        if (spec !== undefined && sameBlockFamily(specId(spec), block.typeId)) continue; // the map's own water (a pond...)
        d.setBlockType(loc, "minecraft:air");
        changed.add(key(loc.x, loc.y, loc.z));
        removed++;
      } catch {}
    }
  }
  if (changed.size) unstickPlayers(r.a, changed);
  if (removed) console.log(`[TierPvP] Trapper cleanup: removed ${removed} liquid block(s) in ${r.a}`);
  return true;
}

function isSource(block) {
  try {
    if (block.typeId === "minecraft:powder_snow") return true;
    const depth = block.permutation.getState("liquid_depth");
    return depth === undefined || depth === 0;
  } catch {
    return true;
  }
}

/**
 * Exact bucket tracking (V2.2). The bucket before-event can only GUESS where
 * Bedrock will put the liquid (waterloggable blocks, plants, odd faces...).
 * This remembers the clicked block and its 6 neighbours, and right after the
 * placement journals whichever of them really became a new lava / water /
 * powder-snow source - so the Trapper's lava is always restored when their
 * life ends, and the FFA sweeper never eats a living Trapper's lava.
 * @param {string} ownerId
 * @param {string} arenaId
 * @param {{x:number,y:number,z:number}} c clicked block location
 */
export function trackTrapperBucket(ownerId, arenaId, c) {
  const d = dim();
  const cand = [];
  for (const [dx, dy, dz] of [[0, 0, 0], [0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]) {
    const loc = { x: c.x + dx, y: c.y + dy, z: c.z + dz };
    try {
      const b = d.getBlock(loc);
      if (b) cand.push({ loc, perm: b.permutation, id: b.typeId, src: LIQUID_FAMILY.has(b.typeId) && isSource(b) });
    } catch {}
  }
  const check = () => {
    for (const cd of cand) {
      try {
        const b = d.getBlock(cd.loc);
        if (!b || !LIQUID_FAMILY.has(b.typeId) || !isSource(b)) continue;
        if (cd.src && sameBlockFamily(cd.id, b.typeId)) continue; // it already was this liquid
        cd.src = true;
        cd.id = b.typeId;
        const k = key(cd.loc.x, cd.loc.y, cd.loc.z);
        if (zones.has(zoneKey(ownerId, arenaId))) {
          const j = journal.get(k);
          if (j?.o.includes(ownerId)) {
            j.l = ownerId;
            journalDirty = true;
          } else journalChange(ownerId, arenaId, cd.loc, cd.perm);
        } else if (!trapperKeeps(k)) {
          // Their life ended in the meantime: undo it right away.
          d.setBlockPermutation(cd.loc, cd.perm);
        }
      } catch {}
    }
  };
  system.run(check);
  system.runTimeout(check, 4);
}

/** Blocks with gravity a Trapper can place (V2.4: sand). */
export const GRAVITY_BLOCKS = new Set(["minecraft:sand", "minecraft:red_sand", "minecraft:gravel"]);
const FALL_CHECKS = [2, 6, 12, 25, 50, 100];

/**
 * V2.4 sand: a placed gravity block may fall. The cells of the column below
 * are remembered as they are now; whenever one of them later turns into the
 * falling block, that cell is journaled with its ORIGINAL state, so the
 * restore removes the sand where it landed (not just where it was placed).
 * @returns {{x:number,y:number,z:number}[]} the column that is watched
 */
export function trackFallingBlock(ownerId, arenaId, loc) {
  const d = dim();
  const arena = arenaById(arenaId);
  const bottom = arena ? arena.floorY - K.trapperDigDepth : loc.y - 40;
  const col = [];
  for (let y = loc.y - 1; y >= bottom && col.length < 48; y--) {
    const c = { x: loc.x, y, z: loc.z };
    let b;
    try {
      b = d.getBlock(c);
    } catch {}
    if (!b) break;
    col.push({ loc: c, perm: b.permutation, id: b.typeId });
    if (!b.isAir && !b.isLiquid && !/grass|fern|flower|torch|snow_layer|vine|bush|sapling/.test(b.typeId)) break; // it cannot fall further
  }
  const check = () => {
    for (const cd of col) {
      try {
        const b = d.getBlock(cd.loc);
        if (!b || !GRAVITY_BLOCKS.has(b.typeId) || GRAVITY_BLOCKS.has(cd.id)) continue;
        const k = key(cd.loc.x, cd.loc.y, cd.loc.z);
        if (zones.has(zoneKey(ownerId, arenaId))) {
          if (!journal.get(k)?.o.includes(ownerId)) journalChange(ownerId, arenaId, cd.loc, cd.perm);
          cd.id = b.typeId;
        } else if (!trapperKeeps(k)) {
          d.setBlockPermutation(cd.loc, cd.perm); // their life already ended
          cd.id = cd.perm?.type?.id ?? cd.id;
        }
      } catch {}
    }
  };
  for (const t of FALL_CHECKS) system.runTimeout(check, t);
  return col.map((c) => c.loc);
}

/**
 * V2.3 (FLOOR IS LAVA cleanup): journal cells in this arena that a LIVING
 * Trapper owns, so the event can put their liquids back after draining.
 * @returns {{x:number,y:number,z:number}[]}
 */
export function liveTrapperCells(arenaId) {
  const out = [];
  for (const j of journal.values()) if (j.a === arenaId && j.o.length > 0 && (j.l === undefined || j.o.includes(j.l))) out.push({ x: j.x, y: j.y, z: j.z });
  return out;
}

/** The arena is being rebuilt from scratch: the journal for it is moot. */
function forgetArena(arenaId) {
  for (const [k, j] of journal) if (j.a === arenaId) journal.delete(k);
  for (const [k, j] of pendingRestore) if (j.a === arenaId) pendingRestore.delete(k);
  for (const [zk, z] of zones) if (z.a === arenaId) zones.delete(zk);
  for (let i = repairQueue.length - 1; i >= 0; i--) if (repairQueue[i].a === arenaId) repairQueue.splice(i, 1);
  for (let i = liquidQueue.length - 1; i >= 0; i--) if (liquidQueue[i].a === arenaId) liquidQueue.splice(i, 1);
  journalDirty = true;
}
onArenaRebuild(forgetArena);

function saveJournal() {
  if (!journalDirty) return;
  journalDirty = false;
  try {
    const all = [...journal.values(), ...pendingRestore.values()].map((j) => JSON.stringify(j));
    // Chunk under the 32 KB dynamic-property string limit.
    const chunks = [];
    let cur = [];
    let len = 2;
    for (const s of all) {
      if (len + s.length + 1 > 30000 && cur.length) {
        chunks.push(`[${cur.join(",")}]`);
        cur = [];
        len = 2;
      }
      cur.push(s);
      len += s.length + 1;
    }
    if (cur.length) chunks.push(`[${cur.join(",")}]`);
    const old = Number(world.getDynamicProperty(`${JOURNAL_KEY}:n`) ?? 0);
    chunks.forEach((c, i) => world.setDynamicProperty(`${JOURNAL_KEY}:${i}`, c));
    for (let i = chunks.length; i < old; i++) world.setDynamicProperty(`${JOURNAL_KEY}:${i}`, undefined);
    world.setDynamicProperty(`${JOURNAL_KEY}:n`, chunks.length);
    // Zones + queued repairs (small: one box per Trapper life).
    const zr = JSON.stringify({ z: [...zones.values()], r: repairQueue, l: liquidQueue });
    world.setDynamicProperty(`${JOURNAL_KEY}:zr`, zr.length < 30000 ? zr : JSON.stringify({ z: [], r: repairQueue.slice(0, 150), l: liquidQueue.slice(0, 50) }));
  } catch (e) {
    console.warn(`[TierPvP] trapper journal save failed: ${e}`);
  }
}

/** After a restart nobody is mid-life any more: restore everything that was saved. */
export function restoreSavedJournal() {
  try {
    const n = Number(world.getDynamicProperty(`${JOURNAL_KEY}:n`) ?? 0);
    let count = 0;
    for (let i = 0; i < n; i++) {
      const raw = world.getDynamicProperty(`${JOURNAL_KEY}:${i}`);
      if (typeof raw !== "string") continue;
      for (const j of JSON.parse(raw)) {
        const k = key(j.x, j.y, j.z);
        if (!journal.has(k)) {
          pendingRestore.set(k, j);
          count++;
        }
      }
    }
    if (count) console.log(`[TierPvP] restoring ${count} Trapper block(s) left over from the last session`);
    // V2.2: every Trapper life from the last session has ended -> repair
    // their zones too (any arena kind: a duel / practice arena that was
    // mid-match at shutdown is not necessarily rebuilt).
    const zr = world.getDynamicProperty(`${JOURNAL_KEY}:zr`);
    if (typeof zr === "string") {
      const saved = JSON.parse(zr);
      for (const r of saved.r ?? []) if (r?.a && r.min && r.max) repairQueue.push(r);
      for (const r of saved.l ?? []) if (r?.a && r.min && r.max) liquidQueue.push(r);
      for (const z of saved.z ?? []) if (z?.a && z.min && z.max) endedZone(z);
      if (repairQueue.length) console.log(`[TierPvP] ${repairQueue.length} Trapper area repair(s) queued from the last session`);
    }
    journalDirty = true;
  } catch (e) {
    console.warn(`[TierPvP] trapper journal load failed: ${e}`);
  }
}

system.runInterval(() => {
  for (const [k, j] of [...pendingRestore]) {
    if (journal.has(k)) {
      pendingRestore.delete(k);
      continue;
    }
    if (restoreEntry(k, j)) journalDirty = true;
  }
  for (const job of [...liquidQueue]) {
    if (cleanLiquids(job)) {
      liquidQueue.splice(liquidQueue.indexOf(job), 1);
      journalDirty = true;
    }
  }
  saveJournal();
}, 100);

// =============================================================================
//  Arena exit -> cleanup
// =============================================================================
onArenaExit((e) => {
  removePets(e.playerId);
  releaseTrapper(e.playerId, e.arenaId);
});

// =============================================================================
//  Buckets
// =============================================================================
export const BUCKETS = new Set(["minecraft:water_bucket", "minecraft:lava_bucket", "minecraft:powder_snow_bucket"]);
// V2.11: full blocks whose names contain a plant word (dried_kelp_block,
// flowering_azalea is a real plant and stays) are excluded.
const REPLACEABLE = /short_grass|tall_grass|fern|dead_bush|flower(?!_pot)|tulip|poppy|dandelion|orchid|allium|azure|daisy|cornflower|lily_of|wither_rose|petals|wildflowers|leaf_litter|bush|sapling|torch|snow_layer|vine|seagrass|kelp(?!_block)/;

/** Where an emptied bucket will put its liquid. */
export function bucketTarget(block, face) {
  try {
    if (REPLACEABLE.test(block.typeId)) return block.location;
    const off = { Up: [0, 1, 0], Down: [0, -1, 0], North: [0, 0, -1], South: [0, 0, 1], West: [-1, 0, 0], East: [1, 0, 0] }[face] ?? [0, 1, 0];
    return { x: block.x + off[0], y: block.y + off[1], z: block.z + off[2] };
  } catch {
    return undefined;
  }
}

/** Blocks a water bucket waterlogs instead of filling the cell in front (V2.4). */
// V2.11 WATER CLUTCH ROOT CAUSE: /lantern/ matched "sea_lantern" (a full block,
// and the aim mark in the middle of every Water Clutch pad), /coral/ matched
// "coral_block" - those were judged "waterlogged in place" and the Water
// Clutch lane check refused the whole bucket use. Full blocks are excluded.
const WATERLOGGABLE = /stairs|_slab|fence|_wall$|leaves|trapdoor|glass_pane|iron_bars|chain(?!_command)|(?<!sea_)lantern|scaffolding|_sign|ladder|coral(?!_block)|kelp(?!_block)|seagrass|lightning_rod|campfire|hopper|cauldron|copper_grate|dripleaf|_door$/;

/**
 * Every cell an emptied bucket may fill (V2.4): the clicked block when it is
 * replaceable (plants...) or - for water - waterloggable, and the cell in
 * front of the clicked face. The first entry is the most likely one.
 * @returns {{x:number,y:number,z:number}[]}
 */
export function bucketCandidates(block, face, bucketId = "minecraft:water_bucket") {
  const out = [];
  try {
    const t = block.typeId;
    if (REPLACEABLE.test(t)) return [block.location];
    const water = bucketId === "minecraft:water_bucket";
    const front = bucketTarget(block, face);
    if (water && WATERLOGGABLE.test(t)) out.push({ x: block.x, y: block.y, z: block.z });
    if (front) out.push(front);
  } catch {}
  return out;
}

/** Why this player can't empty a bucket here (undefined = allowed). */
export function bucketBlockReason(player) {
  const kit = activeKit(player);
  if (!kit) return "§cBuckets can't be used here.";
  if (!kit.rules.water && !kit.rules.build) return "§cYour kit can't place liquids.";
  return undefined;
}

