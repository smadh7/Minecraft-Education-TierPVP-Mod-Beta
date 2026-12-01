// =============================================================================
//  World protection + special item rules.
//   * Lobby: adventure mode, no block changes, no item drops.
//   * Arenas: you can only break blocks that players placed.
//   * FFA: placed blocks decay after 20s; liquids / fire / webs are swept.
//   * Duel arenas are fully rebuilt after each match, so anything goes.
//   * Trapper (V2.1): may also mine map blocks inside their arena; every
//     change is journaled (kitrules.js) and restored when their life ends.
//   * Buckets (V2.1): only kits that allow liquids, never in the lobby / AFK
//     garden; liquids are tracked and swept like placed blocks. Water can't
//     leave an arena: the sealed barrier box is liquid-tight.
//   * Spawn eggs (V2.1): only the Animal kit's own egg, in its arena.
//   * AFK garden: protected exactly like the lobby.
//   * Soup kit: right-click stew = instant 3.5 hearts. Golden Heads: extra regen.
//   * Lobby hotbar items open menus.
// =============================================================================
import { world, system, BlockVolume, GameMode } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { session } from "./state.js";
import { getKit } from "./kits.js";
import { MAPS } from "./maps.js";
import { arenaAt, inLobby, inAfk, FFA_ARENAS, arenaBounds, innerBounds, onArenaRebuild } from "./arenas.js";
import { isTrapper, trapperMayEdit, journalChange, trackTrapperBucket, trapperKeeps, BUCKETS, bucketTarget, bucketCandidates, bucketBlockReason, spawnEggBlockReason, noteEggUse, setPlacedGuard, GRAVITY_BLOCKS, trackFallingBlock } from "./kitrules.js";
import { isAfkLeaveItem, leaveAfk } from "./afk.js";
import { key, now, dim, isValid, msg } from "./util.js";
import { lobbyActionFor } from "./kitapply.js";
import { openLobbyMenu, showProfileOf } from "./ui.js";
import { ffaPlayers } from "./ffa.js";
import { markPracticeDirty } from "./practice.js";
import { eventProtects, eventHoldsLiquids } from "./eventhooks.js";
import { clutchBucketVerdict, clutchBucketUsed, clutchPickupVerdict, EMPTY_BUCKET } from "./clutch.js";
import { buildVerdict } from "./roles.js";

/** Direction enum value -> the neighbouring cell (blockFace of an interaction). */
const FACE_OFFSET = { Up: { x: 0, y: 1, z: 0 }, Down: { x: 0, y: -1, z: 0 }, North: { x: 0, y: 0, z: -1 }, South: { x: 0, y: 0, z: 1 }, West: { x: -1, y: 0, z: 0 }, East: { x: 1, y: 0, z: 0 } };

/** Player-placed blocks: key -> {tick, arenaId, x,y,z, liquid?, owner?, trapper?} */
const placed = new Map();

/**
 * V2.4 bucket fix (part 2): a Trapper's cleanup / blueprint repair must not
 * delete what OTHER living players just placed (their water clutch, their
 * blocks). Trapper placements are excluded here - the journal owns those.
 */
function freshFor(info, arenaId, exceptOwner) {
  if (!info || info.arenaId !== arenaId || info.trapper || !info.owner || info.owner === exceptOwner) return false;
  if (session(info.owner).arenaId !== arenaId) return false; // that player's life there is over
  return !arenaId.startsWith("ffa_") || now() - info.tick < CONFIG.combat.ffaBlockDecayTicks;
}
setPlacedGuard({
  guard: (k, arenaId, exceptOwner) => freshFor(placed.get(k), arenaId, exceptOwner),
  liquids: (arenaId, exceptOwner) => {
    const out = [];
    for (const info of placed.values()) if (info.liquid && freshFor(info, arenaId, exceptOwner)) out.push({ x: info.x, y: info.y, z: info.z });
    return out;
  },
});

function canBuildHere(player) {
  try {
    return player.hasTag("tpvp_admin") && player.getGameMode() === GameMode.Creative;
  } catch {
    return false;
  }
}

/** V2.8 BUILD: tell a builder why once in a while (not on every held-button event). */
const buildNoteTick = new Map();
function buildDeny(player, why) {
  const t = now();
  if (t - (buildNoteTick.get(player.id) ?? -100) < 20) return;
  buildNoteTick.set(player.id, t);
  system.run(() => msg(player, `§c${why}`));
}

world.beforeEvents.playerBreakBlock.subscribe((ev) => {
  if (canBuildHere(ev.player)) return;
  // V2.8 BUILD role: in build mode, ONLY inside a construction zone.
  const bv = buildVerdict(ev.player, [ev.block.location]);
  if (bv === "allow") return;
  if (bv) {
    ev.cancel = true;
    buildDeny(ev.player, bv);
    return;
  }
  const b = ev.block;
  const k = key(b.x, b.y, b.z);
  if (inLobby(b.location) || inAfk(b.location)) {
    ev.cancel = true;
    return;
  }
  const arena = arenaAt(b.location);
  if (!arena) return;
  const s = session(ev.player);
  if (s.arenaId !== arena.id) {
    ev.cancel = true;
    return;
  }
  if (isTrapper(ev.player)) {
    if (!trapperMayEdit(ev.player, b.location, b.typeId)) {
      ev.cancel = true;
      return;
    }
    journalChange(ev.player.id, arena.id, b.location, b.permutation);
    if (arena.kind === "practice") markPracticeDirty(arena.id);
    return;
  }
  if (!placed.has(k)) ev.cancel = true;
});

world.afterEvents.playerBreakBlock.subscribe((ev) => {
  placed.delete(key(ev.block.x, ev.block.y, ev.block.z));
});

world.afterEvents.playerPlaceBlock.subscribe((ev) => {
  const b = ev.block;
  // V2.8 BUILD safety net (the interact check below already refuses it): a
  // build-mode block outside every construction zone is removed at once.
  const bv = buildVerdict(ev.player, [b.location]);
  if (bv && bv !== "allow") {
    const at = b.location;
    system.run(() => dim().setBlockType(at, "minecraft:air"));
    return;
  }
  const arena = arenaAt(b.location);
  if (!arena) return;
  const k = key(b.x, b.y, b.z);
  // V2.3: the NUKE bunker area is restored from a snapshot afterwards; a
  // block placed there would later decay into a hole in the map.
  if (eventProtects(b.location, arena.id) && !canBuildHere(ev.player)) {
    system.run(() => dim().setBlockType(b.location, "minecraft:air"));
    return;
  }
  const trapper = isTrapper(ev.player) && session(ev.player).arenaId === arena.id;
  if (trapper) {
    // Trapper blocks last until the Trapper's life ends (then restored).
    if (trapperMayEdit(ev.player, b.location, b.typeId)) {
      journalChange(ev.player.id, arena.id, b.location, undefined);
      // V2.4: sand falls - journal the cell it lands in too.
      if (GRAVITY_BLOCKS.has(b.typeId)) trackFallingBlock(ev.player.id, arena.id, b.location);
    } else system.run(() => dim().setBlockType(b.location, "minecraft:air"));
  }
  placed.set(k, { tick: now(), arenaId: arena.id, x: b.x, y: b.y, z: b.z, owner: ev.player.id, trapper });
  if (arena.kind === "practice") markPracticeDirty(arena.id);
});

// Buckets + spawn eggs + lobby / AFK protection for block interactions.
world.beforeEvents.playerInteractWithBlock.subscribe((ev) => {
  const item = ev.itemStack;
  if (!item || canBuildHere(ev.player)) return;
  // V2.8 BUILD: the clicked block AND the cell in front of the clicked face
  // (where a block / liquid would go) must both be inside a construction zone.
  if (session(ev.player).mode === "build") {
    const f = FACE_OFFSET[String(ev.blockFace)] ?? { x: 0, y: 0, z: 0 };
    const c = ev.block.location;
    const bv = buildVerdict(ev.player, [c, { x: c.x + f.x, y: c.y + f.y, z: c.z + f.z }], item.typeId);
    if (bv && bv !== "allow") {
      ev.cancel = true;
      buildDeny(ev.player, bv);
    }
    return;
  }
  const id = item.typeId;
  const player = ev.player;
  const loc = ev.block.location;
  // V2.9.1 Water Clutch root cause: an EMPTY bucket scooped the clutch water
  // back up (held use button / double tap) - see clutch.js clutchPickupVerdict.
  if (id === EMPTY_BUCKET && clutchPickupVerdict(player)) {
    ev.cancel = true;
    return;
  }
  if (BUCKETS.has(id)) {
    // V2.4 bucket fix. Every refusal now tells the player why (before, a
    // few refusals were silent and looked like the liquid "vanished"), and
    // the placement is judged on every cell Bedrock may really fill (the
    // clicked block for waterloggable / replaceable blocks, else the cell
    // in front of the clicked face) instead of a single guess.
    const s = session(player);
    const deny = (why) => {
      ev.cancel = true;
      if (ev.isFirstEvent) system.run(() => msg(player, why));
    };
    // V2.5 Water Clutch: only during the drop, only in the player's own lane.
    const wcCells = bucketCandidates(ev.block, ev.blockFace, id);
    const wc = clutchBucketVerdict(player, wcCells);
    if (wc !== null) {
      if (wc) return deny(wc);
      // V2.8: make sure the water really exists (placed by the script if the
      // engine refused the use) - see clutch.js confirmClutchWater.
      if (ev.isFirstEvent) clutchBucketUsed(player, wcCells, id);
      return;
    }
    if (inLobby(loc) || inAfk(loc)) return deny("§cNot here.");
    const kitWhy = bucketBlockReason(player);
    if (kitWhy) return deny(kitWhy);
    const arena = arenaAt(loc);
    if (!arena || arena.id !== s.arenaId) return deny("§cBuckets only work inside your own arena.");
    const ib = innerBounds(arena);
    const trapper = isTrapper(player);
    const inBox = (c) => c.x >= ib.min.x && c.x <= ib.max.x && c.z >= ib.min.z && c.z <= ib.max.z && c.y <= ib.max.y - 1;
    const cands = bucketCandidates(ev.block, ev.blockFace, id);
    if (cands.length === 0) return;
    const legal = cands.filter((c) => inBox(c) && !eventProtects(c, arena.id) && (!trapper || trapperMayEdit(player, c, "")));
    if (legal.length === 0) {
      if (cands.some((c) => eventProtects(c, arena.id))) return deny("§cThe event structure is protected.");
      if (trapper && cands.some(inBox)) return deny("§cToo deep / outside your trap area.");
      return deny("§cNo liquids at the arena wall.");
    }
    if (!ev.isFirstEvent) return; // held button: the first event already tracked it
    if (trapper) {
      for (const c of legal) {
        let perm;
        try {
          perm = dim().getBlock(c)?.permutation;
        } catch {}
        journalChange(player.id, arena.id, c, perm);
      }
      // V2.2.1: journal the cell that REALLY gets the liquid.
      trackTrapperBucket(player.id, arena.id, ev.block.location);
    }
    for (const c of legal) placed.set(key(c.x, c.y, c.z), { tick: now(), arenaId: arena.id, x: c.x, y: c.y, z: c.z, liquid: true, owner: player.id, trapper });
    if (arena.kind === "practice") markPracticeDirty(arena.id);
    return;
  }
  if (id.endsWith("_spawn_egg")) {
    const why = inLobby(loc) || inAfk(loc) ? "§cNot here." : spawnEggBlockReason(player, id);
    if (why) {
      ev.cancel = true;
      if (ev.isFirstEvent) system.run(() => msg(player, why));
      return;
    }
    if (ev.isFirstEvent) noteEggUse(player, id, loc);
  }
});

// Explosions (crystals, anchors): FFA maps only lose player-placed blocks.
world.beforeEvents.explosion.subscribe((ev) => {
  const blocks = ev.getImpactedBlocks();
  if (blocks.length === 0) return;
  const first = blocks[0].location;
  if (inLobby(first)) {
    ev.setImpactedBlocks([]);
    return;
  }
  if (inAfk(first)) {
    ev.setImpactedBlocks([]);
    return;
  }
  const arena = arenaAt(first);
  if (!arena) return;
  // V2.6: a practice pit is only rebuilt when it is marked dirty; a crystal
  // on obsidian / bedrock that came with the map placed no block, so the
  // blast itself must mark it (else the next player gets the crater).
  // Duel arenas are rebuilt after every match, so their blasts stay unfiltered.
  if (arena.kind === "practice") {
    markPracticeDirty(arena.id);
    return;
  }
  if (arena.kind !== "duel") ev.setImpactedBlocks(blocks.filter((b) => placed.has(key(b.x, b.y, b.z))));
});

// No loose items in spawn or arenas (keepInventory is on; drops = clutter).
const DROP_TYPES = new Set(["minecraft:item", "minecraft:xp_orb"]);
/** Item entities that must NOT be auto-removed (combat-log loot). */
export const exemptDrops = new Set();

world.afterEvents.entitySpawn.subscribe((ev) => {
  const e = ev.entity;
  try {
    if (!DROP_TYPES.has(e.typeId)) return;
    if (exemptDrops.has(e.id)) return;
    const loc = e.location;
    if (inLobby(loc) || inAfk(loc) || arenaAt(loc)) system.runTimeout(() => isValid(e) && e.remove(), e.typeId === "minecraft:xp_orb" ? 1 : 2);
  } catch {}
});

// ---------------------------------------------------------------------------
//  FFA upkeep
// ---------------------------------------------------------------------------
const SWEEP_TYPES = ["minecraft:water", "minecraft:flowing_water", "minecraft:lava", "minecraft:flowing_lava", "minecraft:fire", "minecraft:soul_fire", "minecraft:web", "minecraft:respawn_anchor", "minecraft:powder_snow"];
const LIQUIDS = new Set(["minecraft:water", "minecraft:flowing_water", "minecraft:lava", "minecraft:flowing_lava"]);

/**
 * V2.8: map water on a sea map (Ocean Island) at or below the floor level is
 * part of the map and never swept; anything above it (player buckets) is.
 */
export function seaKeeps(arena, loc, block) {
  if (!MAPS[arena?.mapId]?.sea) return false;
  const t = block?.typeId ?? "";
  return (t === "minecraft:water" || t === "minecraft:flowing_water") && loc.y <= arena.floorY;
}

/**
 * V2.8: a decayed player block / bucket cell inside the lagoon of a sea map
 * (floor level and the 3 water layers below it) goes back to sea water, not air.
 */
export function seaRefill(arena, loc) {
  const m = MAPS[arena?.mapId];
  if (!m?.sea) return false;
  return loc.y <= arena.floorY && loc.y >= arena.floorY - ((m.seaDepth ?? 4) - 1);
}

/** Liquids / hazards the sweeper looks for BELOW the sea level of a sea map (its own water is never a candidate). */
const SWEEP_UNDER_SEA = SWEEP_TYPES.filter((t) => t !== "minecraft:water" && t !== "minecraft:flowing_water");

/**
 * V2.9.1 perf: the sweep volumes of an FFA arena. A sea map's water at or
 * below the floor is part of the map (seaKeeps), so asking the engine for
 * every water block of the whole sea each sweep only to skip them all cost
 * one JS iteration per sea block (~19k on the old lagoon, ~120k on the
 * bigger archipelago). Sea maps are split: above the floor every sweep type,
 * at/below the floor everything except water. Same result, a few blocks
 * iterated instead of the whole sea.
 * @returns {{min:{x:number,y:number,z:number}, max:{x:number,y:number,z:number}, types:string[]}[]}
 */
export function sweepVolumes(arena, b, ib) {
  const lo = { x: b.min.x, y: ib.min.y, z: b.min.z };
  const hi = { x: b.max.x, y: ib.max.y, z: b.max.z };
  if (!MAPS[arena?.mapId]?.sea) return [{ min: lo, max: hi, types: SWEEP_TYPES }];
  const f = arena.floorY;
  return [
    { min: { ...lo, y: f + 1 }, max: hi, types: SWEEP_TYPES },
    { min: lo, max: { ...hi, y: f }, types: SWEEP_UNDER_SEA },
  ];
}

/**
 * Should the sweeper remove this liquid block? Only sources: flowing
 * liquid dries up by itself once its source is gone (removing flowing
 * blocks under a live source just makes them flicker back).
 */
function isLiquidSource(block) {
  try {
    if (!LIQUIDS.has(block.typeId)) return true;
    const depth = block.permutation.getState("liquid_depth");
    return depth === undefined || depth === 0;
  } catch {
    return true;
  }
}

system.runInterval(() => {
  const t = now();
  const d = dim();
  for (const [k, info] of placed) {
    if (trapperKeeps(k)) continue; // restored when the Trapper's life ends
    if (!info.arenaId.startsWith("ffa_")) {
      if (t - info.tick > 20 * 60 * 10) placed.delete(k); // stale duel entries
      continue;
    }
    if (t - info.tick < CONFIG.combat.ffaBlockDecayTicks) continue;
    try {
      const loc = { x: info.x, y: info.y, z: info.z };
      if (!d.isChunkLoaded(loc)) continue;
      // Liquid entries are a best guess of where the bucket emptied: only
      // ever clear them if there really is liquid there.
      if (info.liquid && !LIQUIDS.has(d.getBlock(loc)?.typeId ?? "") && d.getBlock(loc)?.typeId !== "minecraft:powder_snow") {
        placed.delete(k);
        continue;
      }
      d.setBlockType(loc, seaRefill(arenaAt(loc), loc) ? "minecraft:water" : "minecraft:air");
      placed.delete(k);
    } catch {
      placed.delete(k);
    }
  }
}, 20);

system.runInterval(() => {
  const d = dim();
  for (const arena of FFA_ARENAS) {
    if (ffaPlayers(arena.id).length === 0) continue;
    if (eventHoldsLiquids(arena.id)) continue; // V2.3 FLOOR IS LAVA (drained by the event itself)
    const b = arenaBounds(arena);
    try {
      const ib = innerBounds(arena);
      const locs = [];
      for (const v of sweepVolumes(arena, b, ib)) for (const loc of d.getBlocks(new BlockVolume(v.min, v.max), { includeTypes: v.types }, false).getBlockLocationIterator()) locs.push(loc);
      for (const loc of locs) {
        const k = key(loc.x, loc.y, loc.z);
        if (trapperKeeps(k)) continue;
        const info = placed.get(k);
        if (info && now() - info.tick < CONFIG.combat.ffaBlockDecayTicks) continue;
        const block = d.getBlock(loc);
        if (block && !isLiquidSource(block)) continue;
        if (seaKeeps(arena, loc, block)) continue; // V2.8 Ocean Island: the lagoon is part of the map
        d.setBlockType(loc, "minecraft:air");
        placed.delete(k);
      }
      for (const e of d.getEntities({ type: "minecraft:end_crystal", location: arena.center, maxDistance: arena.radius + 10 })) {
        if (ffaPlayers(arena.id).every((p) => (p.location.x - e.location.x) ** 2 + (p.location.z - e.location.z) ** 2 > 400)) e.remove();
      }
    } catch {}
  }
}, CONFIG.combat.ffaSweepTicks);

/** Forget placed blocks of an arena (it is being rebuilt). */
export function clearPlacedFor(arenaId) {
  for (const [k, info] of placed) if (info.arenaId === arenaId) placed.delete(k);
}
onArenaRebuild(clearPlacedFor);

// ---------------------------------------------------------------------------
//  Item use: lobby menus + soup
// ---------------------------------------------------------------------------
world.beforeEvents.itemUse.subscribe((ev) => {
  const player = ev.source;
  const item = ev.itemStack;
  const s = session(player);
  if (s.mode === "build") {
    // V2.8 BUILD: projectiles / explosives / spawn eggs are disabled in build mode.
    const bv = buildVerdict(player, [player.location], item?.typeId);
    if (bv && bv !== "allow") {
      ev.cancel = true;
      buildDeny(player, bv);
    }
    return;
  }
  if (s.mode === "afk") {
    ev.cancel = true;
    if (isAfkLeaveItem(item) && now() - s.lastMenuTick >= 10) {
      s.lastMenuTick = now();
      system.run(() => leaveAfk(player));
    }
    return;
  }
  if (s.mode === "lobby") {
    const action = lobbyActionFor(item);
    if (!action) return;
    ev.cancel = true;
    if (now() - s.lastMenuTick < 10) return;
    s.lastMenuTick = now();
    system.run(() => openLobbyMenu(player, action));
    return;
  }
  if (item.typeId === "minecraft:mushroom_stew") {
    const kit = getKit(s.kitId ?? "");
    if (!kit?.rules.soup) return;
    ev.cancel = true;
    system.run(() => {
      const hp = player.getComponent("minecraft:health");
      if (!hp || hp.currentValue >= hp.effectiveMax) return;
      hp.setCurrentValue(Math.min(hp.effectiveMax, hp.currentValue + 7));
      const inv = player.getComponent("minecraft:inventory")?.container;
      const slot = player.selectedSlotIndex;
      if (inv?.getItem(slot)?.typeId === "minecraft:mushroom_stew") inv.setItem(slot, undefined);
      player.playSound("random.burp", { pitch: 1.3, volume: 0.6 });
    });
  }
});

// ---------------------------------------------------------------------------
//  Lobby NPCs: clicking one opens its menu
// ---------------------------------------------------------------------------
function useNpc(player, npc) {
  try {
    if (npc.typeId !== "tpvp:lobby_npc") return;
    // V2.2 podium mannequins: show the profile of the player standing there.
    const podium = npc.getDynamicProperty("tpvp:podium");
    if (typeof podium === "string") {
      const s = session(player);
      if (!podium || s.mode !== "lobby" || now() - s.lastMenuTick < 10) return;
      s.lastMenuTick = now();
      player.playSound("random.click", { pitch: 1.2 });
      system.run(() => showProfileOf(player, podium));
      return;
    }
    const action = npc.getDynamicProperty("tpvp:action");
    if (typeof action !== "string") return;
    const s = session(player);
    if (s.mode !== "lobby" || now() - s.lastMenuTick < 10) return;
    s.lastMenuTick = now();
    player.playSound("random.click", { pitch: 1.2 });
    system.run(() => openLobbyMenu(player, action));
  } catch {}
}
// Right-click / tap (interact button) ...
world.afterEvents.playerInteractWithEntity.subscribe((ev) => useNpc(ev.player, ev.target));
// ... or punch it, like on Java servers.
world.afterEvents.entityHitEntity.subscribe((ev) => {
  if (ev.damagingEntity.typeId === "minecraft:player" && ev.hitEntity.typeId === "tpvp:lobby_npc") useNpc(ev.damagingEntity, ev.hitEntity);
});

// Golden Head (UHC): regeneration II 9s + absorption, like Java UHC servers.
world.afterEvents.itemCompleteUse.subscribe((ev) => {
  if (ev.itemStack?.typeId !== "minecraft:golden_apple" || ev.itemStack?.nameTag !== "§6Golden Head") return;
  try {
    ev.source.addEffect("regeneration", 180, { amplifier: 1 });
    ev.source.addEffect("absorption", 2400, { amplifier: 0 });
  } catch {}
});
