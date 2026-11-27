// =============================================================================
//  Kit mechanics added in V2.1:
//   * Mace kit elytra budget (anti-running): ~20 s of gliding per life.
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
//  Stable @minecraft/server APIs only (Education 26.32, no experiments).
// =============================================================================
import { world, system, Player, BlockPermutation, EquipmentSlot } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { session } from "./state.js";
import { getKit, animalById } from "./kits.js";
import { arenaById, innerBounds, onArenaRebuild, arenaPlan } from "./arenas.js";
import { blueprintRegion, specId, sameBlockFamily, padBox, inBox, growBox } from "./blueprint.js";
import { onArenaExit } from "./hooks.js";
import { key, now, dim, isValid, playerById } from "./util.js";
import { elytraDurabilityLeft } from "./kitapply.js";

const K = CONFIG.kits;
const COMBAT_MODES = new Set(["ffa", "duel", "practice"]);

/** Kit of a player who is currently fighting in an arena (else undefined). */
export function activeKit(player) {
  const s = session(player);
  if (!COMBAT_MODES.has(s.mode) || !s.arenaId) return undefined;
  return getKit(s.kitId ?? "");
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
    enforceElytra(p, s);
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

/** Pending egg uses: playerId -> {type, tick, arenaId, loc} */
const pendingEggs = new Map();
/** Alive pets: playerId -> Set<Entity> */
const pets = new Map();

function petsOf(playerId) {
  let set = pets.get(playerId);
  if (!set) pets.set(playerId, (set = new Set()));
  for (const e of [...set]) if (!isValid(e)) set.delete(e);
  return set;
}

export function petCount(playerId) {
  return petsOf(playerId).size;
}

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
  if (petCount(player.id) >= K.animalMaxAlive) return `§cYou already have ${K.animalMaxAlive} mobs out.`;
  return undefined;
}

export function noteEggUse(player, itemTypeId, loc) {
  pendingEggs.set(player.id, { type: itemTypeId.replace("_spawn_egg", ""), tick: now(), arenaId: session(player).arenaId, loc });
}

world.afterEvents.entitySpawn.subscribe((ev) => {
  const e = ev.entity;
  if (pendingEggs.size === 0) return;
  let typeId;
  try {
    typeId = e.typeId;
  } catch {
    return;
  }
  for (const [pid, pend] of pendingEggs) {
    if (pend.type !== typeId || now() - pend.tick > 10) continue;
    const l = e.location;
    if ((l.x - pend.loc.x) ** 2 + (l.y - pend.loc.y) ** 2 + (l.z - pend.loc.z) ** 2 > 64) continue;
    pendingEggs.delete(pid);
    adoptPet(e, pid, pend.arenaId);
    return;
  }
});

function adoptPet(e, ownerId, arenaId) {
  const owner = playerById(ownerId);
  try {
    e.setDynamicProperty(OWNER_PROP, ownerId);
    e.setDynamicProperty(ARENA_PROP, arenaId ?? "");
    e.addTag(PET_TAG);
    const a = animalById(e.typeId.replace("minecraft:", ""));
    if (owner) e.nameTag = `§a${owner.name}'s ${a?.name ?? "mob"}`;
    // Arenas are at permanent noon: don't let undead pets burn.
    e.addEffect("fire_resistance", 20 * 60 * 30, { amplifier: 0, showParticles: false });
    if (owner && e.typeId === "minecraft:wolf") e.getComponent("minecraft:tameable")?.tame(owner);
  } catch {}
  petsOf(ownerId).add(e);
}

/** Remove all mobs of a player (their arena life ended). */
export function removePets(playerId) {
  for (const e of petsOf(playerId)) {
    try {
      if (isValid(e)) e.remove();
    } catch {}
  }
  pets.delete(playerId);
  pendingEggs.delete(playerId);
}

// Safety net (also covers server restarts): every pet whose owner is offline
// or no longer fighting in the pet's arena is removed.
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
        e.remove();
      } catch {}
    }
  }
}, 40);

// =============================================================================
//  Trapper block journal
// =============================================================================
/**
 * key -> {a: arenaId, x,y,z, t: original block type, s: original states, o: owner ids}
 * Original = the block before the FIRST Trapper change at that position.
 * A block is restored when its last owning Trapper's life ends, so two
 * Trappers in the same arena never undo each other's live traps.
 * @type {Map<string, {a:string,x:number,y:number,z:number,t:string,s:Record<string,any>,o:string[]}>}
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
function queueRepair(z) {
  const arena = arenaById(z.a);
  if (!arena) return;
  const box = repairBoxFor(z, arena);
  if (!box) return;
  repairQueue.push({ a: z.a, min: box.min, max: box.max });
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
  const r = repairQueue[0];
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
  for (const [k, j] of journal) {
    if (j.a !== arenaId || !j.o.includes(ownerId)) continue;
    j.o = j.o.filter((o) => o !== ownerId);
    if (j.o.length > 0) continue;
    journal.delete(k);
    if (restoreEntry(k, j)) restored.add(k);
  }
  if (restored.size) {
    journalDirty = true;
    unstickPlayers(arenaId, restored);
  }
  // V2.2: FFA arenas are never rebuilt, so repair what the journal can't see
  // (piston moves, lava/water cobblestone, observer clocks...). Duel and
  // practice arenas are rebuilt from the plan after the match anyway.
  const zk = zoneKey(ownerId, arenaId);
  const z = zones.get(zk);
  if (z) {
    zones.delete(zk);
    journalDirty = true;
    if (arenaId.startsWith("ffa_")) queueRepair(z);
  }
  return restored.size;
}

/** The arena is being rebuilt from scratch: the journal for it is moot. */
function forgetArena(arenaId) {
  for (const [k, j] of journal) if (j.a === arenaId) journal.delete(k);
  for (const [k, j] of pendingRestore) if (j.a === arenaId) pendingRestore.delete(k);
  for (const [zk, z] of zones) if (z.a === arenaId) zones.delete(zk);
  for (let i = repairQueue.length - 1; i >= 0; i--) if (repairQueue[i].a === arenaId) repairQueue.splice(i, 1);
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
    const zr = JSON.stringify({ z: [...zones.values()], r: repairQueue });
    world.setDynamicProperty(`${JOURNAL_KEY}:zr`, zr.length < 30000 ? zr : JSON.stringify({ z: [], r: repairQueue.slice(0, 200) }));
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
      for (const z of saved.z ?? []) if (z?.a && z.min && z.max) queueRepair(z);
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
const REPLACEABLE = /short_grass|tall_grass|fern|dead_bush|flower|tulip|poppy|dandelion|orchid|allium|azure|daisy|cornflower|lily_of|wither_rose|petals|wildflowers|leaf_litter|bush|sapling|torch|snow_layer|vine|seagrass|kelp/;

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

/** Why this player can't empty a bucket here (undefined = allowed). */
export function bucketBlockReason(player) {
  const kit = activeKit(player);
  if (!kit) return "§cBuckets can't be used here.";
  if (!kit.rules.water && !kit.rules.build) return "§cYour kit can't place liquids.";
  return undefined;
}

