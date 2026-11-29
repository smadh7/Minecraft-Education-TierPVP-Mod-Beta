// =============================================================================
//  V2.7 cosmetic effects runtime: lobby trails + celebrations.
//   * Trails: one particle behind each MOVING player who equipped one, in the
//     lobby and AFK garden only (never in a fight). One cheap loop every
//     CONFIG.v27.fx.trailEveryTicks over online players - no entity scans.
//   * Celebrations: a short capped burst + sound around a duel winner or a
//     player who hit a big killstreak milestone. Skipped while a Victory
//     Flash is playing (that already is the show).
//  Purely visual: no stats, no effects on anybody.
// =============================================================================
import { world, system } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { session } from "./state.js";
import { profileOf } from "./data.js";
import { dim, isValid } from "./util.js";
import { equippedTrail, equippedCelebration } from "./cosmetics.js";
import { flashBusy } from "./v24hooks.js";

const F = () => CONFIG.v27.fx;
/** playerId -> last position a trail particle was considered at */
const lastPos = new Map();

/**
 * Burst positions on a small ring (pure, unit tested): never more than `max`.
 * @returns {{x:number,y:number,z:number}[]}
 */
export function burstPoints(center, count, max = F().celebrationParticles, radius = 0.9) {
  const n = Math.max(0, Math.min(Math.floor(count), Math.floor(max)));
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (i / Math.max(1, n)) * Math.PI * 2;
    out.push({ x: center.x + Math.cos(a) * radius, y: center.y + 1 + (i % 3) * 0.35, z: center.z + Math.sin(a) * radius });
  }
  return out;
}

/**
 * Play the player's equipped celebration (if any). @returns {boolean} played
 * @param {import("@minecraft/server").Player} player
 * @param {number} [count] particles wanted (capped by the config)
 */
export function celebrate(player, count = F().celebrationParticles) {
  if (!isValid(player) || flashBusy(player.id)) return false;
  let c;
  try {
    c = equippedCelebration(profileOf(player));
  } catch {
    return false;
  }
  if (!c) return false;
  const at = player.location;
  const d = dim();
  for (const pt of burstPoints(at, count)) {
    try {
      d.spawnParticle(c.particle, pt);
    } catch {}
  }
  try {
    d.playSound(c.sound, at, { volume: 0.8, pitch: 1 });
  } catch {}
  return true;
}

// Trails (lobby + AFK garden only).
system.runInterval(() => {
  const min2 = F().trailMinMove ** 2;
  for (const pl of world.getAllPlayers()) {
    const s = session(pl);
    if (s.mode !== "lobby" && s.mode !== "afk") {
      lastPos.delete(pl.id);
      continue;
    }
    let trail;
    try {
      trail = equippedTrail(profileOf(pl));
    } catch {}
    if (!trail) continue;
    let l;
    try {
      l = pl.location;
    } catch {
      continue;
    }
    const prev = lastPos.get(pl.id);
    lastPos.set(pl.id, { x: l.x, y: l.y, z: l.z });
    if (!prev || (prev.x - l.x) ** 2 + (prev.y - l.y) ** 2 + (prev.z - l.z) ** 2 < min2) continue;
    try {
      dim().spawnParticle(trail.particle, { x: l.x, y: l.y + 0.15, z: l.z });
    } catch {}
  }
}, CONFIG.v27.fx.trailEveryTicks);

world.afterEvents.playerLeave.subscribe((ev) => lastPos.delete(ev.playerId));
