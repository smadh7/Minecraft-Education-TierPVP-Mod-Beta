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
import { arenaAt, inLobby, inAfk, FFA_ARENAS, arenaBounds, innerBounds, onArenaRebuild } from "./arenas.js";
import { isTrapper, trapperMayEdit, journalChange, trackTrapperBucket, trapperKeeps, BUCKETS, bucketTarget, bucketBlockReason, spawnEggBlockReason, noteEggUse } from "./kitrules.js";
import { isAfkLeaveItem, leaveAfk } from "./afk.js";
import { key, now, dim, isValid, msg } from "./util.js";
import { lobbyActionFor } from "./kitapply.js";
import { openLobbyMenu, showProfileOf } from "./ui.js";
import { ffaPlayers } from "./ffa.js";
import { markPracticeDirty } from "./practice.js";
import { eventProtects, eventHoldsLiquids } from "./eventhooks.js";

/** Player-placed blocks: key -> {tick, arenaId, x,y,z, liquid?} */
const placed = new Map();

function canBuildHere(player) {
  try {
    return player.hasTag("tpvp_admin") && player.getGameMode() === GameMode.Creative;
  } catch {
    return false;
  }
}

world.beforeEvents.playerBreakBlock.subscribe((ev) => {
  if (canBuildHere(ev.player)) return;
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
  const arena = arenaAt(b.location);
  if (!arena) return;
  const k = key(b.x, b.y, b.z);
  // V2.3: the NUKE bunker area is restored from a snapshot afterwards; a
  // block placed there would later decay into a hole in the map.
  if (eventProtects(b.location, arena.id) && !canBuildHere(ev.player)) {
    system.run(() => dim().setBlockType(b.location, "minecraft:air"));
    return;
  }
  if (isTrapper(ev.player) && session(ev.player).arenaId === arena.id) {
    // Trapper blocks last until the Trapper's life ends (then restored).
    if (trapperMayEdit(ev.player, b.location, b.typeId)) journalChange(ev.player.id, arena.id, b.location, undefined);
    else system.run(() => dim().setBlockType(b.location, "minecraft:air"));
  }
  placed.set(k, { tick: now(), arenaId: arena.id, x: b.x, y: b.y, z: b.z });
  if (arena.kind === "practice") markPracticeDirty(arena.id);
});

// Buckets + spawn eggs + lobby / AFK protection for block interactions.
world.beforeEvents.playerInteractWithBlock.subscribe((ev) => {
  const item = ev.itemStack;
  if (!item || canBuildHere(ev.player)) return;
  const id = item.typeId;
  const player = ev.player;
  const loc = ev.block.location;
  if (BUCKETS.has(id)) {
    const why = inLobby(loc) || inAfk(loc) ? "§cNot here." : bucketBlockReason(player);
    const arena = arenaAt(loc);
    const s = session(player);
    if (why || !arena || arena.id !== s.arenaId) {
      ev.cancel = true;
      if (ev.isFirstEvent && why) system.run(() => msg(player, why));
      return;
    }
    const target = bucketTarget(ev.block, ev.blockFace);
    if (!target) return;
    if (eventProtects(target, arena.id)) {
      ev.cancel = true;
      return;
    }
    const ib = innerBounds(arena);
    if (target.x < ib.min.x || target.x > ib.max.x || target.z < ib.min.z || target.z > ib.max.z || target.y > ib.max.y - 1) {
      ev.cancel = true;
      return;
    }
    const k = key(target.x, target.y, target.z);
    if (isTrapper(player)) {
      if (!trapperMayEdit(player, target, "")) {
        ev.cancel = true;
        return;
      }
      let perm;
      try {
        perm = dim().getBlock(target)?.permutation;
      } catch {}
      journalChange(player.id, arena.id, target, perm);
      // V2.2.1: `target` is only a guess; journal the cell that really gets the liquid.
      trackTrapperBucket(player.id, arena.id, ev.block.location);
    }
    placed.set(k, { tick: now(), arenaId: arena.id, x: target.x, y: target.y, z: target.z, liquid: true });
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
  if (arena && arena.kind !== "duel") ev.setImpactedBlocks(blocks.filter((b) => placed.has(key(b.x, b.y, b.z))));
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
      d.setBlockType(loc, "minecraft:air");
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
      const vol = new BlockVolume({ x: b.min.x, y: ib.min.y, z: b.min.z }, { x: b.max.x, y: ib.max.y, z: b.max.z });
      const found = d.getBlocks(vol, { includeTypes: SWEEP_TYPES }, false);
      for (const loc of found.getBlockLocationIterator()) {
        const k = key(loc.x, loc.y, loc.z);
        if (trapperKeeps(k)) continue;
        const info = placed.get(k);
        if (info && now() - info.tick < CONFIG.combat.ffaBlockDecayTicks) continue;
        const block = d.getBlock(loc);
        if (block && !isLiquidSource(block)) continue;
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
