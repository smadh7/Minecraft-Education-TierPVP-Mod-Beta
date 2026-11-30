// =============================================================================
//  V2.8 CART PVP - TNT minecart housekeeping.
//
//  The Cart PvP kit hands out TNT minecarts. Placed carts are entities that
//  outlive the player who placed them, so they are cleaned up:
//    * in the lobby / AFK room they are removed at once (no griefing spawn);
//    * in an arena they are removed after CONFIG.kits.cartTtlTicks (unused
//      carts do not pile up), or as soon as no player of that arena is within
//      CONFIG.kits.cartNearby blocks (the placer died / left / moved on);
//    * when a duel / practice arena is rebuilt every cart inside it goes.
//  Kill credit for cart blasts lives in blastcredit.js. Carts outside the
//  lobby and every arena (e.g. admin builds) are never touched.
// =============================================================================
import { world, system } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { arenaAt, inLobby, inAfk, onArenaRebuild } from "./arenas.js";
import { dim, now } from "./util.js";

export const CART_TYPES = ["minecraft:tnt_minecart"];

/**
 * Pure: which carts must go.
 * @param {{id:string, loc:{x:number,y:number,z:number}, born:number, zone:"lobby"|"arena"|"none", arenaId?:string}[]} carts
 * @param {{loc:{x:number,y:number,z:number}, arenaId?:string}[]} players
 * @param {number} tick
 * @param {{ttl:number, nearby:number}} o
 * @returns {string[]} ids to remove
 */
export function cartsToRemove(carts, players, tick, o) {
  const out = [];
  for (const c of carts) {
    if (c.zone === "none") continue;
    if (c.zone === "lobby") {
      out.push(c.id);
      continue;
    }
    if (tick - c.born >= o.ttl) {
      out.push(c.id);
      continue;
    }
    const near = players.some((p) => p.arenaId === c.arenaId && (p.loc.x - c.loc.x) ** 2 + (p.loc.z - c.loc.z) ** 2 <= o.nearby * o.nearby);
    if (!near) out.push(c.id);
  }
  return out;
}

/** cart id -> tick it appeared */
const born = new Map();

function zoneOf(loc) {
  if (inLobby(loc) || inAfk(loc)) return { zone: /** @type {const} */ ("lobby") };
  const a = arenaAt(loc);
  return a ? { zone: /** @type {const} */ ("arena"), arenaId: a.id } : { zone: /** @type {const} */ ("none") };
}

world.afterEvents.entitySpawn.subscribe((ev) => {
  try {
    if (!CART_TYPES.includes(ev.entity.typeId)) return;
    born.set(ev.entity.id, now());
    if (zoneOf(ev.entity.location).zone === "lobby") ev.entity.remove();
  } catch {}
});

function allCarts() {
  const out = [];
  for (const type of CART_TYPES) {
    try {
      for (const e of dim().getEntities({ type })) out.push(e);
    } catch {}
  }
  return out;
}

/** One sweep (also used by tests). @returns {number} removed */
export function sweepCarts() {
  const t = now();
  const ents = allCarts();
  if (!ents.length) {
    born.clear();
    return 0;
  }
  const carts = ents.map((e) => {
    if (!born.has(e.id)) born.set(e.id, t); // e.g. left over from before a restart: the TTL starts now
    return { id: e.id, loc: e.location, born: born.get(e.id) ?? t, ...zoneOf(e.location) };
  });
  const players = world.getAllPlayers().map((p) => ({ loc: p.location, arenaId: arenaAt(p.location)?.id }));
  const kill = new Set(cartsToRemove(carts, players, t, { ttl: CONFIG.kits.cartTtlTicks, nearby: CONFIG.kits.cartNearby }));
  let n = 0;
  for (const e of ents) {
    if (!kill.has(e.id)) continue;
    try {
      e.remove();
      born.delete(e.id);
      n++;
    } catch {}
  }
  const live = new Set(ents.map((e) => e.id));
  for (const id of born.keys()) if (!live.has(id)) born.delete(id);
  return n;
}

system.runInterval(sweepCarts, 40);

// A rebuilt arena starts without carts.
onArenaRebuild((arenaId) => {
  for (const e of allCarts()) {
    try {
      if (arenaAt(e.location)?.id === arenaId) e.remove();
    } catch {}
  }
});

/** Test hook. */
export function _cartBorn() {
  return born;
}
