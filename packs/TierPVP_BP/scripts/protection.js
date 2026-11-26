// =============================================================================
//  World protection + special item rules.
//   * Lobby: adventure mode, no block changes, no item drops.
//   * Arenas: you can only break blocks that players placed.
//   * FFA: placed blocks decay after 20s; liquids / fire / webs are swept.
//   * Duel arenas are fully rebuilt after each match, so anything goes.
//   * Soup kit: right-click stew = instant 3.5 hearts. Golden Heads: extra regen.
//   * Lobby hotbar items open menus.
// =============================================================================
import { world, system, BlockVolume, GameMode } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { session } from "./state.js";
import { getKit } from "./kits.js";
import { arenaAt, inLobby, FFA_ARENAS, arenaBounds, onArenaRebuild } from "./arenas.js";
import { key, now, dim, isValid } from "./util.js";
import { lobbyActionFor } from "./kitapply.js";
import { openLobbyMenu } from "./ui.js";
import { ffaPlayers } from "./ffa.js";
import { markPracticeDirty } from "./practice.js";

/** Player-placed blocks: key -> {tick, arenaId, x,y,z} */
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
  if (inLobby(b.location)) {
    ev.cancel = true;
    return;
  }
  const arena = arenaAt(b.location);
  if (!arena) return;
  if (!placed.has(k)) ev.cancel = true;
});

world.afterEvents.playerBreakBlock.subscribe((ev) => {
  placed.delete(key(ev.block.x, ev.block.y, ev.block.z));
});

world.afterEvents.playerPlaceBlock.subscribe((ev) => {
  const b = ev.block;
  const arena = arenaAt(b.location);
  if (!arena) return;
  placed.set(key(b.x, b.y, b.z), { tick: now(), arenaId: arena.id, x: b.x, y: b.y, z: b.z });
  if (arena.kind === "practice") markPracticeDirty(arena.id);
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
    if (inLobby(loc) || arenaAt(loc)) system.runTimeout(() => isValid(e) && e.remove(), e.typeId === "minecraft:xp_orb" ? 1 : 2);
  } catch {}
});

// ---------------------------------------------------------------------------
//  FFA upkeep
// ---------------------------------------------------------------------------
const SWEEP_TYPES = ["minecraft:water", "minecraft:flowing_water", "minecraft:lava", "minecraft:flowing_lava", "minecraft:fire", "minecraft:soul_fire", "minecraft:web", "minecraft:respawn_anchor"];

system.runInterval(() => {
  const t = now();
  const d = dim();
  for (const [k, info] of placed) {
    if (!info.arenaId.startsWith("ffa_")) {
      if (t - info.tick > 20 * 60 * 10) placed.delete(k); // stale duel entries
      continue;
    }
    if (t - info.tick < CONFIG.combat.ffaBlockDecayTicks) continue;
    try {
      const loc = { x: info.x, y: info.y, z: info.z };
      if (!d.isChunkLoaded(loc)) continue;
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
    const b = arenaBounds(arena);
    try {
      const vol = new BlockVolume({ x: b.min.x, y: arena.floorY - 4, z: b.min.z }, { x: b.max.x, y: arena.floorY + 30, z: b.max.z });
      const found = d.getBlocks(vol, { includeTypes: SWEEP_TYPES }, false);
      for (const loc of found.getBlockLocationIterator()) {
        const k = key(loc.x, loc.y, loc.z);
        const info = placed.get(k);
        if (info && now() - info.tick < CONFIG.combat.ffaBlockDecayTicks) continue;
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
