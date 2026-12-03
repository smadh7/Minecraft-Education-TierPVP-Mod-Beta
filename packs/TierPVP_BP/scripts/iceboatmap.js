// =============================================================================
//  2.9 Ice Boat Racing - the track build (pure: produces a builder Plan).
//
//  A floating winter island far from every PvP build (default centre
//  x -1500, y 140, z 0; FFA is at x 1000, duels 2000+, practice 3000+, the
//  AFK garden -300, the construction plot -700..-501). The track itself is a
//  constant-height loop (Bedrock boats can't climb blocks), so the "elevated"
//  feel comes from the island 20 blocks below it:
//    * packed-ice road (7 wide) with 2-high walls the whole way round,
//    * a long blue-ice boost bridge on stone pillars over a frozen lake,
//    * a tunnel through a snowy mountain (sea-lantern lit),
//    * an underwater glass tube through an aquarium,
//    * red / white kerbs in the hairpin and the chicane,
//    * a start / finish arch and a grandstand for spectators,
//    * spruce trees and ice spikes on the island.
//  The whole area is built in 8 sections (64 x 96 each) so a section's
//  ticking area stays small (same size class as an FFA map).
// =============================================================================
import { Plan } from "./builder.js";
import { rng } from "./util.js";
import { segments, nearest, distToSegment, trackDef, trackPlan, cornerBonus, filletPieces } from "./iceboatlogic.js";
// V2.9.1: every function takes a track id ("easy" | "medium" | "hard"; the
// default is "medium" = the original route, built exactly as in V2.9.0).

/** Track area relative to the centre (inclusive). */
export const ICE_AREA = { x1: -128, x2: 127, z1: -96, z2: 95 };
/** Island ground: this many blocks below the road level. */
export const GROUND_DROP = 20;
/** Section size (x, z). */
export const SECTION = { x: 64, z: 96 };

const B = {
  road: "minecraft:packed_ice",
  boost: "minecraft:blue_ice",
  base: "minecraft:stone_bricks",
  wall: "minecraft:polished_andesite",
  rail: "minecraft:light_blue_stained_glass",
  glass: "minecraft:glass",
  plank: "minecraft:spruce_planks",
  ground: "minecraft:snow",
  lake: "minecraft:packed_ice",
  stone: "minecraft:stone",
  snow: "minecraft:snow",
  light: "minecraft:sea_lantern",
  water: "minecraft:water",
  kerbA: "minecraft:red_concrete",
  kerbB: "minecraft:white_concrete",
  black: "minecraft:black_concrete",
  white: "minecraft:white_concrete",
  log: "minecraft:spruce_log",
  leaves: "minecraft:spruce_leaves",
  lantern: "minecraft:lantern",
};

const MOUNTAIN_R = 18;
const AQUA_R = 7;
const LAKE_R = 20;

/** Where spectators stand on the ORIGINAL (medium) track (relative). */
export const STANDS_SPOT = { x: -24.5, dy: 5, z: 70.5, yaw: 180 };
const STAND_ROWS = 7;
/** Grandstand box of a track: next to its start straight (z = 60), behind its wall. */
function standsOf(tk) {
  return { x1: tk.stands.x1, x2: tk.stands.x2, z0: Math.floor(59.5 + tk.wallHalf) + 1, rows: STAND_ROWS };
}

/** Absolute bounds of the whole build. */
export function iceTrackBounds(c) {
  return { min: { x: c.x + ICE_AREA.x1, y: c.y - GROUND_DROP - 1, z: c.z + ICE_AREA.z1 }, max: { x: c.x + ICE_AREA.x2, y: c.y + 10, z: c.z + ICE_AREA.z2 } };
}

/** The 8 build sections (absolute boxes). */
export function iceTrackSections(c) {
  const b = iceTrackBounds(c);
  const out = [];
  for (let x = ICE_AREA.x1; x <= ICE_AREA.x2; x += SECTION.x)
    for (let z = ICE_AREA.z1; z <= ICE_AREA.z2; z += SECTION.z)
      out.push({ min: { x: c.x + x, y: b.min.y, z: c.z + z }, max: { x: c.x + Math.min(ICE_AREA.x2, x + SECTION.x - 1), y: b.max.y, z: c.z + Math.min(ICE_AREA.z2, z + SECTION.z - 1) } });
  return out;
}

/** Is a relative point inside the build area (with a margin)? */
export function inIceArea(rel, margin = 0) {
  return rel.x >= ICE_AREA.x1 - margin && rel.x <= ICE_AREA.x2 + 1 + margin && rel.z >= ICE_AREA.z1 - margin && rel.z <= ICE_AREA.z2 + 1 + margin;
}

// -----------------------------------------------------------------------------
//  Cell classification (computed once, cached)
// -----------------------------------------------------------------------------
/** @type {Map<string, any>} */
const caches = new Map();
/**
 * Per cell (relative): track kind, nearest segment, distance; plus the
 * feature distances used for the scenery. Only cells near a segment are
 * measured (per-segment bounding boxes), the rest is "far".
 */
function cells(id = "medium") {
  const tk = trackDef(id);
  const hit = caches.get(tk.id);
  if (hit) return hit;
  const segs = segments(tk.points);
  const W = ICE_AREA.x2 - ICE_AREA.x1 + 1;
  const H = ICE_AREA.z2 - ICE_AREA.z1 + 1;
  const dist = new Float32Array(W * H).fill(1e9);
  const segOf = new Int16Array(W * H).fill(-1);
  // V2.11 wider turns: extra half-width per cell (0 on the straights).
  const plan = trackPlan(tk.id);
  const bon = new Float32Array(W * H);
  const R = Math.max(tk.wallHalf + 1 + Math.max(0, ...plan.map((c) => c.e)), 12);
  for (const s of segs) {
    const x1 = Math.max(ICE_AREA.x1, Math.floor(Math.min(s.a.x, s.b.x) - R));
    const x2 = Math.min(ICE_AREA.x2, Math.ceil(Math.max(s.a.x, s.b.x) + R));
    const z1 = Math.max(ICE_AREA.z1, Math.floor(Math.min(s.a.z, s.b.z) - R));
    const z2 = Math.min(ICE_AREA.z2, Math.ceil(Math.max(s.a.z, s.b.z) + R));
    for (let z = z1; z <= z2; z++)
      for (let x = x1; x <= x2; x++) {
        const d = distToSegment(x + 0.5, z + 0.5, s);
        const k = (z - ICE_AREA.z1) * W + (x - ICE_AREA.x1);
        if (d < dist[k]) {
          dist[k] = d;
          segOf[k] = s.i;
        }
      }
  }
  // V2.12 rounded problem turns: the inside arc is centre line too (distance
  // only; the cell keeps its original segment, so features / gates / the
  // nearest-segment logic are unchanged).
  for (const s of filletPieces(tk)) {
    const RR = tk.wallHalf + 2;
    for (let z = Math.max(ICE_AREA.z1, Math.floor(Math.min(s.a.z, s.b.z) - RR)); z <= Math.min(ICE_AREA.z2, Math.ceil(Math.max(s.a.z, s.b.z) + RR)); z++)
      for (let x = Math.max(ICE_AREA.x1, Math.floor(Math.min(s.a.x, s.b.x) - RR)); x <= Math.min(ICE_AREA.x2, Math.ceil(Math.max(s.a.x, s.b.x) + RR)); x++) {
        const d = distToSegment(x + 0.5, z + 0.5, s);
        const k = (z - ICE_AREA.z1) * W + (x - ICE_AREA.x1);
        if (d < dist[k]) dist[k] = d;
      }
  }
  for (const c of plan) {
    if (!c.e) continue;
    for (let z = Math.max(ICE_AREA.z1, Math.floor(c.z - c.f)); z <= Math.min(ICE_AREA.z2, Math.ceil(c.z + c.f)); z++)
      for (let x = Math.max(ICE_AREA.x1, Math.floor(c.x - c.f)); x <= Math.min(ICE_AREA.x2, Math.ceil(c.x + c.f)); x++) {
        const k = (z - ICE_AREA.z1) * W + (x - ICE_AREA.x1);
        bon[k] = cornerBonus(x + 0.5, z + 0.5, plan);
      }
  }
  // Wall ring: the largest bonus of the 3x3 neighbourhood, so a road cell's
  // neighbour (d' <= d + 1) is always at least a wall - never open to the void.
  const bonW = new Float32Array(W * H);
  for (let z = 0; z < H; z++)
    for (let x = 0; x < W; x++) {
      let m = 0;
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          const zz = z + dz;
          if (xx >= 0 && xx < W && zz >= 0 && zz < H) m = Math.max(m, bon[zz * W + xx]);
        }
      bonW[z * W + x] = m;
    }
  const cache = { segs, W, H, dist, segOf, bon, bonW, tk };
  caches.set(tk.id, cache);
  return cache;
}

function at(x, z, id = "medium") {
  const c = cells(id);
  if (x < ICE_AREA.x1 || x > ICE_AREA.x2 || z < ICE_AREA.z1 || z > ICE_AREA.z2) return { d: 1e9, seg: -1, b: 0, bw: 0 };
  const k = (z - ICE_AREA.z1) * c.W + (x - ICE_AREA.x1);
  return { d: c.dist[k], seg: c.segOf[k], b: c.bon[k], bw: c.bonW[k] };
}

/** "road" | "wall" | undefined for a relative cell. */
export function trackCell(x, z, id = "medium") {
  const { d, b, bw } = at(x, z, id);
  const tk = trackDef(id);
  if (d <= tk.roadHalf + b) return "road"; // V2.11: + the corner widening
  if (d <= tk.wallHalf + bw) return "wall";
  return undefined;
}

/** Distance to feature segment `i` of track `id` (no such feature = far away). */
const dSeg = (x, z, i, id = "medium") => (i < 0 ? 1e9 : distToSegment(x + 0.5, z + 0.5, cells(id).segs[i]));
const inAqua = (x, z, id = "medium") => dSeg(x, z, trackDef(id).seg.underwater, id) <= AQUA_R;
const mountainTop = (y0, x, z, id = "medium") => {
  const d = dSeg(x, z, trackDef(id).seg.tunnel, id);
  if (d > MOUNTAIN_R) return undefined;
  return y0 + 8 - Math.round(Math.max(0, d - 4) * 1.8);
};
const inStands = (x, z, id = "medium") => {
  const S = standsOf(trackDef(id));
  return x >= S.x1 && x <= S.x2 && z >= S.z0 && z < S.z0 + S.rows + 1;
};

/**
 * Column recipe for one relative cell: disjoint [y1, y2, block] ranges
 * (absolute y). Air ranges clear whatever was there.
 * @returns {[number, number, string][]}
 */
export function columnOf(x, z, T, id = "medium") {
  const tk = trackDef(id);
  const SEG = tk.seg;
  const G = T - GROUND_DROP;
  /** @type {[number, number, string][]} */
  const col = [];
  const kind = trackCell(x, z, id);
  const { seg } = at(x, z, id);
  // --- Aquarium (underwater tube) ---------------------------------------
  if (inAqua(x, z, id)) {
    const edge = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].some(([dx, dz]) => !inAqua(x + dx, z + dz, id));
    col.push([G, G, B.ground], [T - 3, T - 3, B.glass], [T + 7, T + 7, B.glass]);
    col.push([G + 1, T - 4, B.base]); // a solid foundation under the tank
    if (kind) {
      col.push([T - 2, T - 2, B.glass]);
      if (kind === "road") col.push([T - 1, T - 1, B.road], [T, T + 3, "minecraft:air"], [T + 4, T + 4, B.glass]);
      else col.push([T - 1, T + 4, B.glass]);
      col.push([T + 5, T + 6, edge ? B.glass : B.water]);
    } else col.push([T - 2, T + 6, edge ? B.glass : B.water]);
    return col;
  }
  // --- Mountain (tunnel) ------------------------------------------------
  const top = mountainTop(T, x, z, id);
  if (top !== undefined && top > G + 1) {
    col.push([G, G, B.ground]);
    if (kind) {
      col.push([G + 1, T - 3, B.stone], ...trackColumn(x, z, T, kind, seg, id));
      if (top >= T + 5) {
        // tunnel: ceiling + rock above (the track column ends at T + 1 / air to T + 6)
        strip(col, T, T + 6);
        if (kind === "road") col.push([T, T + 3, "minecraft:air"], [T + 4, T + 4, (x + z) % 6 === 0 && at(x, z, id).d <= 1.5 ? B.light : B.stone]);
        else col.push([T, T + 4, B.stone]);
        if (top > T + 5) col.push([T + 5, top - 1, B.stone]);
        col.push([top, top, B.snow]);
      }
    } else {
      col.push([G + 1, top - 1, B.stone], [top, top, B.snow]);
    }
    return col;
  }
  // --- Island ground ------------------------------------------------------
  const lake = dSeg(x, z, SEG.bridge, id) <= LAKE_R;
  col.push([G, G, lake ? B.lake : B.ground]);
  // --- Grandstand -------------------------------------------------------
  if (!kind && inStands(x, z, id)) {
    const STANDS = standsOf(tk);
    const row = z - STANDS.z0; // 0 = floor next to the wall
    col.push([G + 1, T - 2, B.base]);
    if (row === 0) col.push([T - 1, T - 1, B.base], [T, T + 6, "minecraft:air"]);
    else if (row < STANDS.rows) col.push([T - 1, T - 1 + row, B.base], [T + row, T + 7, "minecraft:air"]);
    else col.push([T - 1, T + 6, B.base], [T + 7, T + 7, (x % 6 === 0) ? B.lantern : "minecraft:air"]);
    return col;
  }
  if (!kind) return col;
  col.push(...trackColumn(x, z, T, kind, seg, id));
  // Bridge pillars every 12 blocks under the walls.
  if (seg === SEG.bridge && kind === "wall") {
    const s = cells(id).segs[SEG.bridge];
    const t = (x + 0.5 - s.a.x) * s.d.x + (z + 0.5 - s.a.z) * s.d.z;
    if (Math.round(t) % 12 === 0) col.push([G + 1, T - 3, B.base]);
  }
  return col;
}

/** Remove (or trim) ranges that overlap [y1, y2]. */
function strip(col, y1, y2) {
  for (let i = col.length - 1; i >= 0; i--) {
    const [a, b, id] = col[i];
    if (b < y1 || a > y2) continue;
    col.splice(i, 1);
    if (a < y1) col.push([a, y1 - 1, id]);
    if (b > y2) col.push([y2 + 1, b, id]);
  }
}

/**
 * The road / wall column at the road level (T - 2 .. T + 6).
 * @returns {[number, number, string][]}
 */
function trackColumn(x, z, T, kind, seg, id = "medium") {
  const tk = trackDef(id);
  const bridge = seg >= 0 && seg === tk.seg.bridge;
  const base = bridge ? B.plank : B.base;
  if (kind === "road") {
    const boost = bridge && at(x, z, id).d <= 1.5;
    return [
      [T - 2, T - 2, base],
      [T - 1, T - 1, boost ? B.boost : B.road],
      [T, T + 6, "minecraft:air"],
    ];
  }
  const kerb = tk.seg.kerbs.includes(seg);
  const low = bridge ? B.glass : kerb ? (((x + z) >> 1) & 1 ? B.kerbA : B.kerbB) : tk.look.wall;
  return [
    [T - 2, T - 1, base],
    [T, T, low],
    [T + 1, T + 1, tk.look.rail],
    [T + 2, T + 6, "minecraft:air"],
  ];
}

// -----------------------------------------------------------------------------
//  Plan
// -----------------------------------------------------------------------------
/**
 * The plan for one section (absolute box) - or the whole track (no box).
 * Columns with the same recipe next to each other in a row are merged into
 * one fill per range.
 * @param {{x:number,y:number,z:number}} c centre
 * @param {{min:{x:number,z:number}, max:{x:number,z:number}}} [box]
 */
export function buildIceTrack(c, box = undefined, id = "medium") {
  const p = new Plan();
  const T = c.y;
  const x1 = box ? box.min.x - c.x : ICE_AREA.x1;
  const x2 = box ? box.max.x - c.x : ICE_AREA.x2;
  const z1 = box ? box.min.z - c.z : ICE_AREA.z1;
  const z2 = box ? box.max.z - c.z : ICE_AREA.z2;
  for (let z = z1; z <= z2; z++) {
    let runStart = x1;
    let cur = columnOf(x1, z, T, id);
    let curKey = JSON.stringify(cur);
    for (let x = x1 + 1; x <= x2 + 1; x++) {
      const next = x <= x2 ? columnOf(x, z, T, id) : undefined;
      const k = next ? JSON.stringify(next) : "";
      if (x > x2 || k !== curKey) {
        for (const [ya, yb, id] of cur) if (yb >= ya) p.box(c.x + runStart, ya, c.z + z, c.x + x - 1, yb, c.z + z, id);
        runStart = x;
        cur = next;
        curKey = k;
      }
    }
  }
  decorate(p, c, { x1, x2, z1, z2 }, id);
  arch(p, c, { x1, x2, z1, z2 }, id);
  return p;
}

/** Trees + ice spikes on free island cells (deterministic). */
function decorate(p, c, r, id = "medium") {
  const tk = trackDef(id);
  const S = standsOf(tk);
  const G = c.y - GROUND_DROP;
  const rand = rng(tk.seed);
  for (let i = 0; i < 160; i++) {
    const x = Math.floor(ICE_AREA.x1 + 4 + rand() * (ICE_AREA.x2 - ICE_AREA.x1 - 8));
    const z = Math.floor(ICE_AREA.z1 + 4 + rand() * (ICE_AREA.z2 - ICE_AREA.z1 - 8));
    const spike = rand() < 0.3;
    const h = spike ? 5 + Math.floor(rand() * 9) : 6;
    if (x - 2 < r.x1 || x + 2 > r.x2 || z - 2 < r.z1 || z + 2 > r.z2) continue; // another section's (or on a border)
    if (at(x, z, id).d - at(x, z, id).bw < tk.wallHalf + 4.5 || inAqua(x, z, id) || mountainTop(c.y, x, z, id) !== undefined || dSeg(x, z, tk.seg.bridge, id) <= LAKE_R || inStands(x, z, id) || (Math.abs(z - (S.z0 + 3)) < 7 && x > S.x1 - 4 && x < S.x2 + 4)) continue;
    const ax = c.x + x;
    const az = c.z + z;
    if (spike) {
      p.box(ax, G + 1, az, ax, G + h, az, B.lake);
      p.box(ax - 1, G + 1, az, ax + 1, G + 2, az, B.lake);
      p.box(ax, G + 1, az - 1, ax, G + 2, az + 1, B.lake);
    } else {
      p.box(ax - 2, G + 3, az - 2, ax + 2, G + 4, az + 2, tk.look.leaves);
      p.box(ax - 1, G + 5, az - 1, ax + 1, G + 6, az + 1, tk.look.leaves);
      p.set(ax, G + 7, az, tk.look.leaves);
      p.box(ax, G + 1, az, ax, G + h, az, tk.look.log);
    }
  }
}

/** Start / finish arch over gate 0 (checkered beam). */
function arch(p, c, r, id = "medium") {
  const s = cells(id).segs[0];
  const T = c.y;
  const gx = Math.floor(s.mid.x);
  if (gx < r.x1 || gx > r.x2) return;
  const perp = { x: -s.d.z, z: s.d.x };
  // walls are the cells at lateral -(h+1) and +h (the road is cells -h..h-1);
  // h = 4 on the original track (8-wide road, walls at -5 / +4)
  const h = Math.ceil(trackDef(id).roadHalf);
  for (let k = -h - 1; k <= h; k++) {
    const x = Math.floor(s.mid.x + perp.x * k);
    const z = Math.floor(s.mid.z + perp.z * k);
    if (z < r.z1 || z > r.z2) continue;
    const pillar = k === -h - 1 || k === h;
    if (pillar) for (let y = T; y <= T + 6; y++) p.set(c.x + x, y, c.z + z, (y + k) % 2 === 0 ? B.black : B.white);
    p.set(c.x + x, T + 6, c.z + z, k % 2 === 0 ? B.black : B.white);
    p.set(c.x + x, T + 7, c.z + z, k % 2 === 0 ? B.white : B.black);
  }
}

/** Absolute spectator spot. */
export function standsSpot(c, id = "medium") {
  const tk = trackDef(id);
  const S = standsOf(tk);
  const sx = tk.stands.spotX;
  const sz = S.z0 + 5.5;
  return { pos: { x: c.x + sx, y: c.y + STANDS_SPOT.dy, z: c.z + sz }, look: { x: c.x + sx, y: c.y + 2, z: c.z + 60 } };
}

/** Test helper: nearest segment for a relative point. */
export function nearestSeg(x, z, id = "medium") {
  return nearest(x, z, cells(id).segs);
}
