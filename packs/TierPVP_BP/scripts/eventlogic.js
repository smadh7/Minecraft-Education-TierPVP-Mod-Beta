// =============================================================================
//  Minigame events (V2.3) - pure rules, unit tested in Node (no @minecraft
//  imports). events.js does the world work.
//
//  Block ids in this file are checked by tools/validate.mjs.
// =============================================================================

export const EVENT_KINDS = ["nuke", "elo_nuke", "murderer", "sniper", "lava", "warden", "bounty", "cosmic", "og_netherite", "red_blue", "american", "war", "chaos", "huss", "rlgl", "zombies", "elo_rain", "death_note"];
/** V2.8: started by an admin only (never in the random rotation). */
export const ADMIN_ONLY_EVENTS = ["elo_rain"];

export const EVENT_NAMES = {
  nuke: "NUKE",
  elo_nuke: "ELO NUKE",
  murderer: "MURDERER",
  sniper: "SNIPER",
  lava: "FLOOR IS LAVA",
  warden: "WARDEN BOBBY",
  bounty: "BOUNTY",
  cosmic: "COSMIC TRANSFORMATION",
  og_netherite: "OG NETHERITE",
  // V2.8
  red_blue: "RED VS BLUE",
  american: "AMERICAN SHENANIGANS",
  war: "WAR",
  chaos: "CHAOS",
  huss: "HUSS EM",
  rlgl: "RED LIGHT GREEN LIGHT",
  zombies: "ZOMBIE APOCALYPSE",
  elo_rain: "ELO RAIN",
  // V2.12
  death_note: "DEATH NOTE",
};

// -----------------------------------------------------------------------------
//  Scheduling
// -----------------------------------------------------------------------------
/** Random gap until the next event, in ticks (inclusive range). */
export function nextGapTicks(rand, minSeconds, maxSeconds) {
  const lo = Math.max(1, Math.min(minSeconds, maxSeconds));
  const hi = Math.max(lo, maxSeconds);
  return Math.round((lo + rand() * (hi - lo)) * 20);
}

/**
 * Weighted random event kind, never the same as the previous one (when
 * there is any other choice).
 * @param {Record<string, number>} weights
 * @param {() => number} rand
 * @param {string} [last]
 */
export function pickKind(weights, rand, last) {
  let kinds = EVENT_KINDS.filter((k) => (weights[k] ?? 0) > 0 && !ADMIN_ONLY_EVENTS.includes(k));
  if (kinds.length > 1 && last) kinds = kinds.filter((k) => k !== last);
  if (!kinds.length) return undefined;
  const total = kinds.reduce((n, k) => n + weights[k], 0);
  let r = rand() * total;
  for (const k of kinds) {
    r -= weights[k];
    if (r < 0) return k;
  }
  return kinds[kinds.length - 1];
}

/**
 * V2.8: event weights for one map - kinds the map opts out of (MapDef
 * noEvents, e.g. FLOOR IS LAVA on Ocean Island) get weight 0.
 * @param {Record<string, number>} weights
 * @param {string[]|undefined} noEvents
 */
export function weightsForMap(weights, noEvents) {
  const out = { ...weights };
  for (const k of noEvents ?? []) out[k] = 0;
  return out;
}

/**
 * The FFA arena with the most players (ties: first listed), if it has at
 * least `min`. Duels / practice are never candidates.
 * @param {{id:string, count:number, ready:boolean}[]} arenas
 */
export function pickArena(arenas, min) {
  let best;
  for (const a of arenas) if (a.ready && a.count >= min && (!best || a.count > best.count)) best = a;
  return best?.id;
}

/** Random element (undefined for an empty list). */
export function pickOne(list, rand) {
  return list.length ? list[Math.min(list.length - 1, Math.floor(rand() * list.length))] : undefined;
}

// -----------------------------------------------------------------------------
//  NUKE bunker
// -----------------------------------------------------------------------------
export const BUNKER_BLOCKS = {
  wall: "minecraft:obsidian",
  roof: "minecraft:obsidian",
  floor: "minecraft:polished_blackstone",
  light: "minecraft:glowstone",
  stripeA: "minecraft:yellow_concrete",
  stripeB: "minecraft:black_concrete",
  air: "minecraft:air",
};

/**
 * Bunker geometry. `size` is the outer width (odd, e.g. 5 or 7); the room is
 * (size-2)^2 by 3 high, the doorway (1 wide, 2 high; 3 wide for size >= 7)
 * faces `door` and a cleared corridor of `pathLen` blocks leads to it so it
 * is always reachable.
 * @param {{x:number,y:number,z:number}} c centre column; c.y = first air block above the ground
 * @param {number} size
 * @param {{dx:number,dz:number}} door one of (1,0) (-1,0) (0,1) (0,-1)
 * @param {number} pathLen
 */
export function bunkerLayout(c, size, door, pathLen = 4) {
  const h = Math.floor(size / 2);
  const y0 = c.y;
  const minX = c.x - h;
  const maxX = c.x + h;
  const minZ = c.z - h;
  const maxZ = c.z + h;
  /** @type {{x:number,y:number,z:number,b:string}[]} */
  const blocks = [];
  const doorHalf = size >= 7 ? 1 : 0;
  // the wall cell in the middle of the door side
  const doorWall = { x: c.x + door.dx * h, z: c.z + door.dz * h };
  const isDoor = (x, z, y) => {
    if (y > y0 + 1) return false;
    if (door.dx !== 0) return x === doorWall.x && Math.abs(z - c.z) <= doorHalf;
    return z === doorWall.z && Math.abs(x - c.x) <= doorHalf;
  };
  for (let x = minX; x <= maxX; x++)
    for (let z = minZ; z <= maxZ; z++) {
      const edge = x === minX || x === maxX || z === minZ || z === maxZ;
      blocks.push({ x, y: y0 - 1, z, b: BUNKER_BLOCKS.floor });
      for (let y = y0; y <= y0 + 2; y++) {
        if (edge && !isDoor(x, z, y)) {
          // hazard stripes around the doorway, obsidian elsewhere
          const nearDoor = door.dx !== 0 ? x === doorWall.x && Math.abs(z - c.z) === doorHalf + 1 : z === doorWall.z && Math.abs(x - c.x) === doorHalf + 1;
          blocks.push({ x, y, z, b: nearDoor ? ((y - y0) % 2 === 0 ? BUNKER_BLOCKS.stripeA : BUNKER_BLOCKS.stripeB) : BUNKER_BLOCKS.wall });
        } else blocks.push({ x, y, z, b: BUNKER_BLOCKS.air });
      }
      blocks.push({ x, y: y0 + 3, z, b: x === c.x && z === c.z ? BUNKER_BLOCKS.light : BUNKER_BLOCKS.roof });
    }
  function doorColumns() {
    const cols = [];
    for (let w = -doorHalf; w <= doorHalf; w++) cols.push(door.dx !== 0 ? { x: doorWall.x, y: y0, z: c.z + w } : { x: c.x + w, y: y0, z: doorWall.z });
    return cols;
  }
  // corridor in front of the door: floor + 3 high air
  for (let i = 1; i <= pathLen; i++)
    for (let w = -doorHalf; w <= doorHalf; w++) {
      const x = doorWall.x + door.dx * i + (door.dx === 0 ? w : 0);
      const z = doorWall.z + door.dz * i + (door.dz === 0 ? w : 0);
      blocks.push({ x, y: y0 - 1, z, b: BUNKER_BLOCKS.floor });
      for (let y = y0; y <= y0 + 2; y++) blocks.push({ x, y, z, b: BUNKER_BLOCKS.air });
    }
  const reach = h + pathLen;
  return {
    blocks,
    /** the room (feet positions that count as sheltered) */
    room: { min: { x: minX + 1, y: y0, z: minZ + 1 }, max: { x: maxX - 1, y: y0 + 2, z: maxZ - 1 } },
    /** the doorway columns also count: guarding the door is allowed */
    doorCells: doorColumns(),
    /** everything the bunker changes (snapshot / restore box) */
    box: { min: { x: c.x - reach, y: y0 - 1, z: c.z - reach }, max: { x: c.x + reach, y: y0 + 3, z: c.z + reach } },
    door: { x: doorWall.x + door.dx * (pathLen + 1) + 0.5, y: y0, z: doorWall.z + door.dz * (pathLen + 1) + 0.5 },
    center: { x: c.x + 0.5, y: y0, z: c.z + 0.5 },
    capacity: (size - 2) * (size - 2),
  };
}

/** Is a player standing at `loc` (feet) sheltered by the bunker? */
export function inBunker(loc, layout) {
  const x = Math.floor(loc.x);
  const y = Math.floor(loc.y + 0.01);
  const z = Math.floor(loc.z);
  const r = layout.room;
  if (x >= r.min.x && x <= r.max.x && z >= r.min.z && z <= r.max.z && y >= r.min.y && y <= r.max.y) return true;
  return layout.doorCells.some((d) => d.x === x && d.z === z && y >= d.y && y <= d.y + 1);
}

/** Door direction that faces the arena centre from a bunker at `c`. */
export function doorTowards(c, arenaCenter) {
  const dx = arenaCenter.x - c.x;
  const dz = arenaCenter.z - c.z;
  if (Math.abs(dx) >= Math.abs(dz)) return { dx: dx >= 0 ? 1 : -1, dz: 0 };
  return { dx: 0, dz: dz >= 0 ? 1 : -1 };
}

/** Does the whole box lie inside the sealed arena box (with a margin)? */
export function boxInside(box, bounds, margin = 1) {
  return box.min.x >= bounds.min.x + margin && box.max.x <= bounds.max.x - margin && box.min.z >= bounds.min.z + margin && box.max.z <= bounds.max.z - margin && box.min.y >= bounds.min.y && box.max.y <= bounds.max.y - 1;
}

/**
 * Candidate bunker centres around the arena centre (distance minDist..maxDist,
 * random angle), already rounded to blocks.
 */
export function bunkerCandidates(center, rand, n, minDist, maxDist) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2;
    const d = minDist + rand() * (maxDist - minDist);
    out.push({ x: Math.round(center.x + Math.cos(a) * d), z: Math.round(center.z + Math.sin(a) * d) });
  }
  return out;
}

/** min..max Elo (V2.12 config: exactly 30), never below 0 afterwards. */
export function eloNukeLoss(rand, currentElo, min, max) {
  const roll = Math.round(min + rand() * (max - min));
  return Math.max(0, Math.min(roll, currentElo));
}

// -----------------------------------------------------------------------------
//  Elo rules for kills during events
// -----------------------------------------------------------------------------
/**
 * Highest damage dealer (> 0). Ties: whoever reached it first (insertion order).
 * @param {Record<string, number>} damage
 * @param {string[]} [exclude]
 */
export function topContributor(damage, exclude = []) {
  let best;
  let bestDmg = 0;
  for (const [id, d] of Object.entries(damage)) {
    if (exclude.includes(id)) continue;
    if (d > bestDmg) {
      best = id;
      bestDmg = d;
    }
  }
  return best;
}

/**
 * How an FFA death is rated while an event runs in that arena.
 * @param {object} st plain event state
 * @param {string} st.kind
 * @param {string} [st.special]        murderer / sniper / cosmic / bounty player id
 * @param {boolean} [st.cosmicPowered] cosmic player still transformed
 * @param {Record<string,string>} [st.deathFlags] victim id -> "nuke" | "elo_nuke"
 * @param {Record<string,number>} [st.damage]     damage dealt to the cosmic player
 * @param {Record<string,boolean>} [st.rewarded]
 * @param {string} victimId
 * @param {string|undefined} killerId
 * @param {Record<string, any>} cfg CONFIG.events
 * @returns {undefined | {unrated?:boolean, winnerScale?:number, loserScale?:number, loserFixed?:number, flatLoss?:number, note?:string, noRefill?:boolean, noStats?:boolean, slowKiller?:boolean, bonus?:{id:string, scale:number}, cosmicKilled?:boolean}}
 */
export function resolveKill(st, victimId, killerId, cfg) {
  const flag = st.deathFlags?.[victimId];
  if (flag === "elo_nuke") return { unrated: true, note: "§cELO NUKE" };
  if (flag === "nuke") {
    const s = cfg.nuke.killScale;
    return killerId ? { winnerScale: s, loserScale: s, note: `§6NUKE ${s}x` } : { unrated: true, note: "§6NUKE" };
  }
  if (st.kind === "murderer" && killerId && killerId === st.special) {
    const s = cfg.murderer.killScale;
    return { winnerScale: s, loserScale: s, note: `§4MURDERER ${s}x` };
  }
  if (st.kind === "sniper" && killerId && killerId === st.special) {
    const s = cfg.sniper.killScale;
    return { winnerScale: s, loserScale: s, note: `§cSNIPER ${s}x` };
  }
  // V2.8 OG NETHERITE: everybody fights with the original (pre-nerf) NethOP
  // kit - a fun event, so no kill in that arena changes anybody's Elo.
  if (st.kind === "og_netherite") return { unrated: true, noStats: true, note: "§5OG NETHERITE" }; // V2.8: own event tally, no normal / per-kit stats either
  // V2.8 events. Eliminations by the event itself never cost Elo.
  if (flag === "rlgl") return { unrated: true, note: "§cRED LIGHT" };
  if (flag === "huss") return { unrated: true, note: "§6HUSSED" };
  if (st.kind === "zombies" && !killerId) return { unrated: true, note: "§2ZOMBIES" };
  // V2.12 DEATH NOTE: the note holder earns only a fraction of normal kill
  // Elo; every death in the arena costs a flat, small amount (killer or not).
  if (st.kind === "death_note") {
    const c = cfg.death_note ?? { holderScale: 0.3, deathLoss: 2 };
    if (killerId && killerId === st.special) return { winnerScale: c.holderScale, loserFixed: c.deathLoss, note: `§0DEATH NOTE ${c.holderScale}x` };
    if (killerId) return { loserFixed: c.deathLoss, note: `§0DEATH NOTE -${c.deathLoss}` };
    return { unrated: true, flatLoss: c.deathLoss, note: `§0DEATH NOTE -${c.deathLoss}` };
  }
  if (st.kind === "american" && killerId) {
    const s = cfg.american?.killScale ?? 1.25;
    return { winnerScale: s, note: `§9FREEDOM ${s}x` };
  }
  if (st.kind === "cosmic") {
    // The cosmic player never earns normal kill Elo during the event.
    // V2.8: no refill only WHILE transformed (the Cosmic kit is not a kit);
    // after the transformation ends (black hole still open) their own kit refills normally.
    if (killerId && killerId === st.special) return { unrated: true, noRefill: !!st.cosmicPowered, note: "§dCOSMIC (no Elo)" };
    if (victimId === st.special && st.cosmicPowered) {
      const c = cfg.cosmic;
      if (st.rewarded?.cosmicDeath) return { unrated: true, note: "§dCOSMIC" };
      if (!killerId) return { unrated: true, cosmicKilled: true, note: "§dCOSMIC" };
      const top = topContributor(st.damage ?? {}, [victimId]);
      if (!top || top === killerId) return { winnerScale: c.topScale, loserScale: c.loserScale, note: `§dCOSMIC SLAYER ${c.topScale}x`, cosmicKilled: true };
      return { winnerScale: c.killerScale, loserScale: c.loserScale, note: `§dKILLSTEAL ${c.killerScale}x`, slowKiller: true, bonus: { id: top, scale: c.topScale }, cosmicKilled: true };
    }
  }
  return undefined;
}

// -----------------------------------------------------------------------------
//  Bounty
// -----------------------------------------------------------------------------
/** Does a hit on the holder pass the bounty to the attacker? */
export function bountyPasses(holderId, victimId, attackerId, lastPassTick, nowTick, cooldown) {
  return !!attackerId && victimId === holderId && attackerId !== holderId && nowTick - lastPassTick >= cooldown;
}

// -----------------------------------------------------------------------------
//  Floor is lava
// -----------------------------------------------------------------------------
/** How many lava layers should exist `elapsed` ticks after the start. */
export function lavaLayers(elapsed, everyTicks, maxLayers) {
  if (elapsed < 0) return 0;
  return Math.min(maxLayers, 1 + Math.floor(elapsed / everyTicks));
}

/** Split a box into y-slabs of at most `maxVolume` blocks (fillBlocks limit). */
export function slabs(min, max, maxVolume = 32768) {
  const area = (max.x - min.x + 1) * (max.z - min.z + 1);
  const step = Math.max(1, Math.floor(maxVolume / Math.max(1, area)));
  const out = [];
  for (let y = min.y; y <= max.y; y += step) out.push({ min: { x: min.x, y, z: min.z }, max: { x: max.x, y: Math.min(max.y, y + step - 1), z: max.z } });
  return out;
}

// -----------------------------------------------------------------------------
//  Cosmic physics helpers
// -----------------------------------------------------------------------------
/** Horizontal unit vector from a to b (random-ish fallback when on top). */
export function flatDir(a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-3) return { x: 1, z: 0 };
  return { x: dx / d, z: dz / d };
}

/**
 * Black-hole pull for a player at `p`: horizontal force towards the centre
 * (stronger when closer), small vertical correction. Undefined = out of range.
 */
export function blackHolePull(p, center, radius, strength) {
  const d = Math.hypot(p.x - center.x, p.y - center.y, p.z - center.z);
  if (d > radius) return undefined;
  const dir = flatDir(p, center);
  const k = strength * (0.35 + 0.65 * (1 - d / radius));
  return { x: dir.x * k, z: dir.z * k, y: p.y > center.y + 1 ? -0.05 : 0.12, dist: d };
}

/** Is a point inside a box (inclusive, block coordinates)? */
export function insideBox(loc, box) {
  return loc.x >= box.min.x && loc.x <= box.max.x + 1 && loc.y >= box.min.y && loc.y <= box.max.y + 1 && loc.z >= box.min.z && loc.z <= box.max.z + 1;
}

/** Clamp a point into a box (keeps black holes inside the arena). */
export function clampInto(loc, box, margin = 1) {
  const c = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  return { x: c(loc.x, box.min.x + margin, box.max.x - margin), y: c(loc.y, box.min.y + margin, box.max.y - margin), z: c(loc.z, box.min.z + margin, box.max.z - margin) };
}

/** Points on a circle (particles). */
export function ring(center, radius, n, dy = 0, phase = 0) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = phase + (i / n) * Math.PI * 2;
    out.push({ x: center.x + Math.cos(a) * radius, y: center.y + dy, z: center.z + Math.sin(a) * radius });
  }
  return out;
}

// -----------------------------------------------------------------------------
//  V2.8 Cosmic Garou rework (pure, unit tested)
// -----------------------------------------------------------------------------
/**
 * Health Boost amplifier for `hearts` total hearts (every level adds 2
 * hearts on top of the normal 10). -1 = no effect needed.
 * @param {number} hearts
 */
export function cosmicHealthBoostAmp(hearts) {
  const extra = Math.ceil((Math.max(10, hearts) - 10) / 2);
  return extra - 1;
}

/**
 * Health after the transformation ends: the same FRACTION of the bar the
 * player had (60/60 -> 20/20, 15/60 -> 5/20), never 0, never above max.
 * @param {number} current  @param {number} boostedMax  @param {number} normalMax
 */
export function cosmicHealthAfter(current, boostedMax, normalMax = 20) {
  if (!(boostedMax > 0) || !(current > 0)) return 1;
  return Math.max(1, Math.min(normalMax, Math.round((current / boostedMax) * normalMax)));
}

/**
 * God Counter: the window opens now; the cooldown starts when it CLOSES.
 * @param {number} t @param {{windowTicks:number, cooldownTicks:number}} c
 */
export function counterTimes(t, c) {
  return { until: t + c.windowTicks, ready: t + c.windowTicks + c.cooldownTicks };
}

/**
 * May a Cosmic ability (Mass Sink, Orbital Sword, Supernova, black hole)
 * touch this player? Only FFA players of that arena who are not spawn
 * protected (V2.8 protection holds even against event abilities).
 * @param {{mode?:string, arenaId?:string, protectedUntil?:number, spectator?:boolean}} s
 * @param {string} arenaId @param {number} tick
 */
export function cosmicTargetable(s, arenaId, tick) {
  if (!s || s.mode !== "ffa" || s.arenaId !== arenaId || s.spectator) return false;
  return !((s.protectedUntil ?? 0) > tick);
}

/**
 * Orbital Sword: does the blade, locked onto `locked`, still hit a target now at `now`?
 * @param {{x:number,z:number}} locked @param {{x:number,z:number}} at @param {number} radius
 */
export function orbitalHits(locked, at, radius) {
  return Math.hypot(at.x - locked.x, at.z - locked.z) <= radius;
}

/** Height of the falling Orbital blade tip at tick `t` of `fall` (18 -> 0). */
export function orbitalBladeY(t, fall, top = 18) {
  if (fall <= 0) return 0;
  const k = Math.min(1, Math.max(0, t / fall));
  return top * (1 - k * k);
}

/** @deprecated V2.8: the Cosmic gear is netherite now (kept for old imports). */
export const COSMIC_COLORS = {
  helmet: { red: 0.1, green: 0.05, blue: 0.3 },
  chest: { red: 0.25, green: 0.05, blue: 0.45 },
  legs: { red: 0.1, green: 0.05, blue: 0.3 },
  boots: { red: 0.05, green: 0.55, blue: 0.6 },
};

// -----------------------------------------------------------------------------
//  V2.4.1 Cosmic transformation stages (pure, unit tested)
// -----------------------------------------------------------------------------
/** Fraction of the cutscene spent in each stage. */
export const COSMIC_STAGES = { gather: 0.3, rise: 0.8 };
/** Highest the transforming player is lifted (blocks; tryTeleport refuses a ceiling). */
export const COSMIC_RISE = 2.2;

/** Stage name at cutscene tick t of `total`: gather -> rise -> charge -> burst (at total). */
export function cosmicStage(t, total) {
  const k = t / Math.max(1, total);
  if (k >= 1) return "burst";
  if (k < COSMIC_STAGES.gather) return "gather";
  if (k < COSMIC_STAGES.rise) return "rise";
  return "charge";
}

/** Height above the start at tick t: 0 while gathering, eased rise, hovering while charging. */
export function cosmicRiseHeight(t, total, max = COSMIC_RISE) {
  const k = Math.max(0, Math.min(1, t / Math.max(1, total)));
  const { gather, rise } = COSMIC_STAGES;
  if (k <= gather) return 0;
  if (k >= rise) return max + Math.sin(t / 3) * 0.08; // small hover bob
  const q = (k - gather) / (rise - gather);
  return max * (q < 0.5 ? 2 * q * q : 1 - (-2 * q + 2) ** 2 / 2);
}

/** Energy motes flying INTO the player while gathering (n points on a shrinking ring). */
export function cosmicGatherPoints(base, t, total, n = 8) {
  const k = Math.min(1, t / Math.max(1, total * COSMIC_STAGES.gather));
  const r = 4.5 - k * 3.6;
  return ring({ x: base.x, y: base.y, z: base.z }, r, n, 0.4 + k * 1.2, t / 3);
}

// -----------------------------------------------------------------------------
//  V2.4.1 Black hole visual (pure, unit tested). Purely cosmetic: the pull,
//  damage, radius and duration are unchanged (blackHolePull + CONFIG).
// -----------------------------------------------------------------------------
/** Visual size of the hole at `age` of `total` ticks: grows, pulses, collapses. */
export function blackHoleScale(age, total) {
  const grow = Math.min(1, age / 10);
  const collapse = Math.min(1, Math.max(0, (total - age) / 10));
  return Math.max(0, grow * collapse * (1 + Math.sin(age / 4) * 0.12));
}

/**
 * Particle points for one visual frame of the hole at `center`:
 *   sphere - dark shell (dark dust), rings - two tilted rotating rings
 *   (purple), swirl - spiral arms falling inward (portal particles).
 * Budget: at most 12 + 2*10 + 12 = 44 points per frame (drawn every 2 ticks,
 * the shell only every 4) - see tests.
 */
export function blackHoleVisual(center, age, total, opts = {}) {
  const sc = blackHoleScale(age, total);
  const core = (opts.core ?? 1.3) * sc;
  const out = { scale: sc, sphere: [], rings: [], swirl: [] };
  if (sc <= 0) return out;
  const golden = Math.PI * (3 - Math.sqrt(5));
  const spin = age / 5;
  if (age % 4 === 0) {
    for (let i = 0; i < 12; i++) {
      const y = 1 - (2 * (i + 0.5)) / 12;
      const r = Math.sqrt(1 - y * y);
      const a = i * golden + spin;
      out.sphere.push({ x: center.x + Math.cos(a) * r * core, y: center.y + y * core, z: center.z + Math.sin(a) * r * core });
    }
  }
  // Two rings, tilted against each other, rotating in opposite directions.
  const ringR = core * 1.9;
  for (const [tilt, dir] of [[0.45, 1], [-0.35, -1]]) {
    for (let i = 0; i < 10; i++) {
      const a = dir * spin * 1.6 + (i / 10) * Math.PI * 2;
      const x = Math.cos(a) * ringR;
      const z = Math.sin(a) * ringR;
      out.rings.push({ x: center.x + x, y: center.y + z * Math.sin(tilt), z: center.z + z * Math.cos(tilt) });
    }
  }
  // Spiral arms: 4 arms, 3 points each, radius shrinking with time = inward pull.
  for (let arm = 0; arm < 4; arm++) {
    for (let j = 0; j < 3; j++) {
      // Each mote starts at the rim and falls toward the core, then respawns at the rim.
      const r = (4.6 - ((age * 0.35 + j * 1.4) % 4.2)) * Math.max(0.4, sc) * 1.2;
      const a = spin * 2 + (arm * Math.PI) / 2 + (4.6 - r) * 0.9;
      out.swirl.push({ x: center.x + Math.cos(a) * r, y: center.y + Math.sin(age / 6 + arm) * 0.15, z: center.z + Math.sin(a) * r });
    }
  }
  return out;
}

// =============================================================================
//  V2.8 events - pure rules
// =============================================================================
/**
 * Two balanced teams: snake draft by Elo (best, then the next two to the
 * other team, ...), so both sides get the same strength within one pick.
 * @param {{id:string, elo:number}[]} players
 * @returns {{red:string[], blue:string[]}}
 */
export function splitTeams(players) {
  const sorted = [...players].sort((a, b) => b.elo - a.elo || (a.id < b.id ? -1 : 1));
  const red = [];
  const blue = [];
  sorted.forEach((p, i) => ((i % 4 === 0 || i % 4 === 3 ? red : blue).push(p.id)));
  return { red, blue };
}
/** Team of a player id (undefined = none). */
export function teamOf(teams, id) {
  if (teams.red.includes(id)) return "red";
  if (teams.blue.includes(id)) return "blue";
  return undefined;
}
/** Same team (friendly fire is off)? */
export function sameTeam(teams, a, b) {
  const ta = teamOf(teams, a);
  return !!ta && ta === teamOf(teams, b);
}
/** The side a late joiner goes to (the smaller one; ties: red). */
export function smallerTeam(teams) {
  return teams.blue.length < teams.red.length ? "blue" : "red";
}
/** Winner by score, undefined on a tie. */
export function teamWinner(scores) {
  if (scores.red === scores.blue) return undefined;
  return scores.red > scores.blue ? "red" : "blue";
}

/**
 * RED LIGHT GREEN LIGHT phases: starts green, then alternates; random
 * lengths inside the configured ranges. Covers [0, totalTicks).
 * @returns {{at:number, light:"green"|"red"}[]}
 */
export function rlglPhases(rand, totalTicks, c) {
  const out = [];
  let t = 0;
  let light = /** @type {"green"|"red"} */ ("green");
  while (t < totalTicks) {
    out.push({ at: t, light });
    const [lo, hi] = light === "green" ? [c.greenMin, c.greenMax] : [c.redMin, c.redMax];
    t += Math.round(lo + rand() * (hi - lo));
    light = light === "green" ? "red" : "green";
  }
  return out;
}
/** The light at tick `t` (relative to the event start). */
export function lightAt(phases, t) {
  let cur = phases[0];
  for (const p of phases) if (p.at <= t) cur = p;
  return cur;
}
/** Moved during a red light? Horizontal distance only (turning the camera / jumping in place is fine). */
export function rlglMoved(from, to, tolerance) {
  return Math.hypot(to.x - from.x, to.z - from.z) > tolerance;
}

// V2.9.1: the old CHAOS random modifiers (CHAOS_MODS / chaosSequence) are gone -
// CHAOS now runs every event (chaoslogic.js + chaos.js).
/** Shuffle partners: pairs of distinct ids (odd one out stays). */
export function shufflePairs(ids, rand) {
  const a = [...ids];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  const out = [];
  for (let i = 0; i + 1 < a.length; i += 2) out.push([a[i], a[i + 1]]);
  return out;
}

/** HUSS EM: a hit FROM the holder on someone else passes the hot potato (cooldown against ping-pong). */
export function hussPasses(holderId, victimId, attackerId, lastPassTick, nowTick, cooldown) {
  return !!attackerId && attackerId === holderId && victimId !== holderId && nowTick - lastPassTick >= cooldown;
}

/** ZOMBIE APOCALYPSE: how many zombies the next wave adds. */
export function zombieWave(alive, cap, perWave) {
  return Math.max(0, Math.min(perWave, cap - alive));
}

/**
 * ELO RAIN: split the pool into whole-Elo drops that add up to EXACTLY the
 * pool (never more). Fewer drops when the pool is smaller than the count.
 * @returns {number[]}
 */
export function rainDrops(pool, count) {
  const total = Math.max(0, Math.floor(pool));
  const n = Math.max(0, Math.min(Math.floor(count), total));
  if (!n) return [];
  const base = Math.floor(total / n);
  const out = new Array(n).fill(base);
  for (let i = 0; i < total - base * n; i++) out[i]++;
  return out;
}
/** Clamp an admin pool to the allowed range. */
export function clampPool(v, c) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return c.pool;
  return Math.max(c.minPool ?? 1, Math.min(c.maxPool, n));
}

// -----------------------------------------------------------------------------
//  V2.12 DEATH NOTE event
// -----------------------------------------------------------------------------
/**
 * Fair holder pick: someone in the arena who is not busy, preferring players
 * who did not hold the note in the recent events (falls back to everyone).
 * @template {{id:string, name?:string}} T
 * @param {T[]} candidates eligible players
 * @param {string[]} recent ids of the last holders
 * @param {() => number} rand
 * @returns {T|undefined}
 */
export function pickNoteHolder(candidates, recent, rand) {
  if (!candidates.length) return undefined;
  const fresh = candidates.filter((p) => !recent.includes(p.id));
  return pickOne(fresh.length ? fresh : candidates, rand);
}

/**
 * Can `holderId` write `targetId` now? ("" = yes)
 * @param {{special?:string, data:{used?:boolean}}} st
 */
export function noteUseProblem(st, holderId, targetId, targetOk) {
  if (!st || st.special !== holderId) return "Only the note holder can use it.";
  if (st.data?.used) return "The note was already used.";
  if (!targetId) return "Choose a player.";
  if (targetId === holderId) return "You can't write your own name.";
  if (!targetOk) return "That player is not in the arena any more.";
  return "";
}
