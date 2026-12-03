// =============================================================================
//  2.9 Ice Boat Racing - pure rules (no Minecraft API, unit-tested).
//
//  The track is a closed loop of straight segments between waypoints (track
//  coordinates are relative to the track centre). Every segment has one
//  checkpoint gate at its middle, perpendicular to the segment; gate 0 is the
//  start / finish line. A racer must cross the gates in order (a gate only
//  counts when it is the next one, and only when crossed forwards inside the
//  track width), so cutting across the infield never counts.
//
//  A run = `laps` laps. The clock starts when the start line is crossed
//  (rolling start from the grid behind it) and every finished run starts the
//  next one at once. Times are counted in game ticks (fair under lag).
//
//  Nothing here touches player profiles: personal bests live in their own
//  small board (see recordRun), never in Elo / stats / tiers.
// =============================================================================

/** Road half-width (cells whose centre is within this of the centre line are road). */
export const ROAD_HALF = 3.5;
/** Wall ring: non-road cells within this distance are walls. */
export const WALL_HALF = 4.5;
/** A gate counts within this lateral distance of the centre line. */
export const GATE_HALF = 6;

/**
 * Waypoints of the loop (x, z relative to the centre). Segment i goes from
 * point i to point i+1 (the last one back to point 0). Segment 0 is the long
 * start straight. `f` = feature of the segment (scenery only).
 * @type {{x:number, z:number, f?:string}[]}
 */
export const TRACK_POINTS = [
  { x: -90, z: 60, f: "start" },
  { x: 40, z: 60 },
  { x: 70, z: 70 },
  { x: 105, z: 45 },
  { x: 110, z: 0, f: "tunnel" },
  { x: 95, z: -30 },
  { x: 60, z: -40, f: "hairpin" },
  { x: 50, z: -15 },
  { x: 30, z: -5, f: "underwater" },
  { x: 20, z: -45 },
  { x: 40, z: -70 },
  { x: 0, z: -78, f: "bridge" },
  { x: -60, z: -75 },
  { x: -100, z: -60 },
  { x: -115, z: -25 },
  { x: -85, z: -5, f: "chicane" },
  { x: -110, z: 20 },
  { x: -115, z: 45 },
];

// -----------------------------------------------------------------------------
//  V2.9.1 difficulties: three separate routes, each on its own island.
//  MEDIUM is the ORIGINAL V2.9.0 route (same points, widths, board key
//  tpvp:iceboatpb), so every existing record stays exactly where it was.
//  EASY and HARD are new routes with their own island, timing, checkpoints,
//  personal bests and leaderboard (their own world properties).
// -----------------------------------------------------------------------------
/** Easy: a wide stadium oval (2 straights + 2 gentle 7-step arcs). */
function ovalPoints() {
  const out = [{ x: -50, z: 60, f: "start" }, { x: 45, z: 60 }];
  const arc = (cx, a0, a1) => {
    for (let k = 1; k <= 6; k++) {
      const a = ((a0 + ((a1 - a0) * k) / 7) * Math.PI) / 180;
      out.push({ x: Math.round(cx + 65 * Math.cos(a)), z: Math.round(-5 + 65 * Math.sin(a)) });
    }
  };
  arc(45, 90, -90);
  out.push({ x: 45, z: -70, f: "bridge" }, { x: -50, z: -70 });
  arc(-50, 270, 90);
  return out;
}
export const EASY_POINTS = ovalPoints();

/** Hard: narrow, two chicanes and three hairpins. */
export const HARD_POINTS = [
  { x: -90, z: 60, f: "start" },
  { x: 30, z: 60 },
  { x: 48, z: 48 },
  { x: 48, z: 20, f: "chicane" },
  { x: 58, z: 12 },
  { x: 58, z: 0, f: "chicane" },
  { x: 48, z: -8 },
  { x: 48, z: -55, f: "hairpin" },
  { x: 54, z: -66, f: "hairpin" },
  { x: 66, z: -66, f: "hairpin" },
  { x: 72, z: -55 },
  { x: 72, z: 30 },
  { x: 84, z: 40 },
  { x: 100, z: 30 },
  { x: 104, z: -70, f: "hairpin" },
  { x: 96, z: -82 },
  { x: 30, z: -82 },
  { x: -20, z: -82 },
  { x: -30, z: -70 },
  { x: -30, z: -40, f: "chicane" },
  { x: -40, z: -32 },
  { x: -40, z: -20, f: "chicane" },
  { x: -30, z: -12 },
  { x: -30, z: 20, f: "hairpin" },
  { x: -40, z: 32, f: "hairpin" },
  { x: -55, z: 32, f: "hairpin" },
  { x: -62, z: 20 },
  { x: -62, z: -60 },
  { x: -75, z: -75 },
  { x: -100, z: -75 },
  { x: -112, z: -60 },
  { x: -112, z: 40 },
  { x: -104, z: 54 },
];

/**
 * @typedef {object} TrackDef
 * @property {"easy"|"medium"|"hard"} id
 * @property {string} name
 * @property {string} color
 * @property {number} dz            island offset (z) from CONFIG.iceboat.center
 * @property {{x:number,z:number,f?:string}[]} points
 * @property {number} roadHalf
 * @property {number} wallHalf
 * @property {number} gateHalf
 * @property {number} [laps]        undefined = CONFIG.iceboat.laps
 * @property {string} boardKey      world property suffix (after "tpvp:")
 * @property {string} stateKey
 * @property {{tunnel:number, hairpin:number[], underwater:number, bridge:number, chicane:number[], kerbs:number[]}} seg
 * @property {{wall:string, rail:string, log:string, leaves:string}} look
 * @property {{x1:number, x2:number, spotX:number}} stands
 * @property {number} seed
 * @property {string} blurb
 */
/** @type {Record<"easy"|"medium"|"hard", TrackDef>} */
export const TRACKS = {
  easy: {
    id: "easy",
    name: "EASY",
    color: "§a",
    dz: -320,
    points: EASY_POINTS,
    roadHalf: 5.5,
    wallHalf: 6.5,
    gateHalf: 8,
    laps: 2,
    boardKey: "iceboatpb_easy",
    stateKey: "iceboat_easy",
    seg: { tunnel: -1, hairpin: [], underwater: -1, bridge: 8, chicane: [], kerbs: [] },
    look: { wall: "minecraft:smooth_quartz", rail: "minecraft:lime_stained_glass", log: "minecraft:birch_log", leaves: "minecraft:birch_leaves" },
    stands: { x1: -45, x2: 20, spotX: -12.5 },
    seed: 2911,
    blurb: "a wide 11-block road round a stadium oval with gentle bends and a blue-ice boost bridge over a frozen lake",
  },
  medium: {
    id: "medium",
    name: "MEDIUM",
    color: "§e",
    dz: 0,
    points: TRACK_POINTS,
    roadHalf: ROAD_HALF,
    wallHalf: WALL_HALF,
    gateHalf: GATE_HALF,
    laps: undefined,
    boardKey: "iceboatpb",
    stateKey: "iceboat",
    seg: { tunnel: 4, hairpin: [6, 7], underwater: 8, bridge: 11, chicane: [14, 15], kerbs: [6, 7, 14, 15] },
    look: { wall: "minecraft:polished_andesite", rail: "minecraft:light_blue_stained_glass", log: "minecraft:spruce_log", leaves: "minecraft:spruce_leaves" },
    stands: { x1: -75, x2: 15, spotX: -24.5 },
    seed: 2909,
    blurb: "the original circuit: a blue-ice boost bridge, a mountain tunnel, an underwater glass tube, a hairpin and a chicane",
  },
  hard: {
    id: "hard",
    name: "HARD",
    color: "§c",
    dz: 320,
    points: HARD_POINTS,
    roadHalf: 2.5,
    wallHalf: 3.5,
    gateHalf: 4.5,
    laps: 2,
    boardKey: "iceboatpb_hard",
    stateKey: "iceboat_hard",
    seg: { tunnel: -1, hairpin: [7, 8, 9, 13, 14, 23, 24, 25], underwater: -1, bridge: -1, chicane: [3, 4, 5, 19, 20, 21], kerbs: [3, 4, 5, 7, 8, 9, 13, 14, 19, 20, 21, 23, 24, 25] },
    look: { wall: "minecraft:polished_blackstone_bricks", rail: "minecraft:red_stained_glass", log: "minecraft:spruce_log", leaves: "minecraft:spruce_leaves" },
    stands: { x1: -75, x2: 15, spotX: -29.5 },
    seed: 2913,
    blurb: "a narrow 5-block road with three hairpins and two chicanes - every wall touch costs time",
  },
};
export const TRACK_IDS = /** @type {("easy"|"medium"|"hard")[]} */ (["easy", "medium", "hard"]);
/** The original V2.9.0 route (where every pre-2.9.1 record lives). */
/** @type {"easy"|"medium"|"hard"} */
export const ORIGINAL_TRACK = "medium";

/** @returns {TrackDef} */
export function trackDef(id) {
  return TRACKS[id] ?? TRACKS[ORIGINAL_TRACK];
}
/** Laps of a run on this track. */
export function lapsOf(id, cfgLaps = 2) {
  return trackDef(id).laps ?? cfgLaps;
}
/** Absolute centre of a track's island. */
export function trackCenter(id, base) {
  return { x: base.x, y: base.y, z: base.z + trackDef(id).dz };
}

/** @typedef {{a:{x:number,z:number}, b:{x:number,z:number}, len:number, d:{x:number,z:number}, mid:{x:number,z:number}, f?:string, i:number}} Segment */

/** @returns {Segment[]} */
export function segments(points = TRACK_POINTS) {
  const out = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    out.push({ a: { x: a.x, z: a.z }, b: { x: b.x, z: b.z }, len, d: { x: dx / len, z: dz / len }, mid: { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }, f: a.f, i });
  }
  return out;
}

/** Total centre-line length of one lap (blocks). */
export function lapLength(points = TRACK_POINTS) {
  return segments(points).reduce((s, g) => s + g.len, 0);
}

/** Distance from (x, z) to one segment. */
export function distToSegment(x, z, s) {
  const px = x - s.a.x;
  const pz = z - s.a.z;
  const t = Math.max(0, Math.min(s.len, px * s.d.x + pz * s.d.z));
  return Math.hypot(px - s.d.x * t, pz - s.d.z * t);
}

/** Distance to the nearest segment + its index. */
export function nearest(x, z, segs) {
  let best = Infinity;
  let idx = -1;
  for (const s of segs) {
    const d = distToSegment(x, z, s);
    if (d < best) {
      best = d;
      idx = s.i;
    }
  }
  return { dist: best, seg: idx };
}

/** Cell kind at integer cell (x, z) (cell centre = x + 0.5). */
export function cellKind(x, z, segs, roadHalf = ROAD_HALF, wallHalf = WALL_HALF) {
  const d = nearest(x + 0.5, z + 0.5, segs).dist;
  if (d <= roadHalf) return "road";
  if (d <= wallHalf) return "wall";
  return undefined;
}

// -----------------------------------------------------------------------------
//  V2.11 wider turns. Every waypoint gets extra half-width that depends on how
//  sharp its REAL turn is (the angle between the incoming and the outgoing
//  segment) and fades to 0 along the road (`fade` blocks from the corner).
//  The route, gate positions, start / finish and every straight stay where
//  they were. A corner is widened less (in 0.5 steps, down to 0) wherever the
//  extra width would come within wallHalf + 2 of a NON-adjacent part of the
//  loop, so walls between different parts of the circuit always stay.
// -----------------------------------------------------------------------------
/** @type {Record<string, {max:number, fade:number, full:number}>} max extra half-width, fade distance, angle (deg) that gets the full max */
export const CORNER_WIDEN = {
  easy: { max: 2, fade: 16, full: 30 },
  medium: { max: 3.5, fade: 16, full: 75 },
  hard: { max: 3.5, fade: 13, full: 55 },
};

/** Turn angle at waypoint i (0 = straight on, 180 = U-turn), degrees. */
export function turnAngle(segs, i) {
  const n = segs.length;
  const a = segs[(i - 1 + n) % n].d;
  const b = segs[i].d;
  const dot = Math.max(-1, Math.min(1, a.x * b.x + a.z * b.z));
  return (Math.acos(dot) * 180) / Math.PI;
}

/**
 * Per waypoint: {x, z, e (extra half-width at the corner), f (fade), want}.
 * Pure + deterministic (same points = same plan).
 * @returns {{x:number, z:number, e:number, f:number, want:number, angle:number}[]}
 */
export function cornerPlan(points, roadHalf, wallHalf, widen) {
  const segs = segments(points);
  const n = segs.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const angle = turnAngle(segs, i);
    const want = angle < 12 || !widen ? 0 : Math.round(Math.min(1, angle / widen.full) * widen.max * 2) / 2;
    const w = segs[i].a;
    const near = new Set([(i - 2 + n) % n, (i - 1 + n) % n, i, (i + 1) % n]);
    const others = segs.filter((s) => !near.has(s.i));
    let e = want;
    const f = widen?.fade ?? 1;
    const R = Math.ceil(f);
    const safe = (ee) => {
      for (let dz = -R; dz <= R; dz++)
        for (let dx = -R; dx <= R; dx++) {
          const x = w.x + dx + 0.5;
          const z = w.z + dz + 0.5;
          const r = Math.hypot(x - w.x, z - w.z);
          if (r >= f) continue;
          const b = ee * (1 - r / f);
          const dAdj = Math.min(distToSegment(x, z, segs[(i - 1 + n) % n]), distToSegment(x, z, segs[i]));
          if (dAdj > wallHalf + b) continue; // not touched by the widening
          for (const s of others) if (distToSegment(x, z, s) <= wallHalf + 2 + b) return false;
        }
      return true;
    };
    while (e > 0 && !safe(e)) e -= 0.5;
    out.push({ x: w.x, z: w.z, e, f, want, angle: Math.round(angle) });
  }
  return out;
}

/** Extra half-width at a point (0 away from every widened corner). */
export function cornerBonus(x, z, plan) {
  let b = 0;
  for (const c of plan) {
    if (!c.e) continue;
    const r = Math.hypot(x - c.x, z - c.z);
    if (r < c.f) b = Math.max(b, c.e * (1 - r / c.f));
  }
  return b;
}

/**
 * Gate half-widths: a gate always spans the full (possibly widened) road at
 * its segment's middle, so a wider corner can never be used to pass beside a
 * checkpoint. Never narrower than the track's own gateHalf.
 * @returns {number[]}
 */
export function gateHalves(segs, gateHalf, roadHalf, plan) {
  return segs.map((s) => Math.max(gateHalf, roadHalf + cornerBonus(s.mid.x, s.mid.z, plan) + 2.5));
}

/** The plan of a track (cached; pure). */
const planCache = new Map();
export function trackPlan(id) {
  const tk = trackDef(id);
  let p = planCache.get(tk.id);
  if (!p) {
    p = cornerPlan(tk.points, tk.roadHalf, tk.wallHalf, CORNER_WIDEN[tk.id]);
    planCache.set(tk.id, p);
  }
  return p;
}

// -----------------------------------------------------------------------------
//  V2.12 rounded problem turns (MEDIUM + HARD). The V2.11 widening is radial
//  round the waypoint, so a sharp turn was still a sharp kink with a blob of
//  extra ice. Now every sharp turn also gets an inside FILLET: a circular arc
//  tangent to both legs; road cells within roadHalf of the arc are road too.
//  The boat can carry a real curve through the corner. The waypoints, every
//  gate (segment middles), the start / finish, the checkpoints and the records
//  are unchanged:
//    * the tangent length is at most 40 % of the shorter leg, so the arc never
//      reaches a gate (segment middle) and two arcs never meet;
//    * a radius is reduced (1-block steps) until the arc keeps 2 x wallHalf + 2
//      blocks from every NON-adjacent part of the loop (walls between
//      different parts of the circuit always stay - no shortcuts);
//    * turns next to the tunnel / underwater tube / bridge keep their shape
//      (their builders follow the straight centre line).
//  EASY is unchanged (its oval is already made of gentle arcs).
// -----------------------------------------------------------------------------
/** @type {Record<string, {minAngle:number, rMax:number, rMin:number}>} */
export const TURN_FILLET = {
  medium: { minAngle: 60, rMax: 10, rMin: 4 },
  hard: { minAngle: 45, rMax: 7, rMin: 3 },
};

/**
 * Per waypoint: undefined (kept) or {i, r, pts} - the arc as a short polyline
 * from the incoming tangent point to the outgoing one. Pure + deterministic.
 * @returns {({i:number, r:number, angle:number, pts:{x:number,z:number}[]}|undefined)[]}
 */
export function filletPlan(tk) {
  const cfg = TURN_FILLET[tk.id];
  const segs = segments(tk.points);
  const n = segs.length;
  if (!cfg) return segs.map(() => undefined);
  const special = new Set([tk.seg.tunnel, tk.seg.underwater, tk.seg.bridge].filter((x) => x >= 0));
  return segs.map((_, i) => {
    const sin = segs[(i - 1 + n) % n];
    const sout = segs[i];
    if (special.has(sin.i) || special.has(sout.i)) return undefined;
    const angle = turnAngle(segs, i);
    if (angle < cfg.minAngle || angle > 170) return undefined;
    const half = (angle * Math.PI) / 360; // half the deflection
    const tanH = Math.tan(half);
    const near = new Set([(i - 2 + n) % n, (i - 1 + n) % n, i, (i + 1) % n]);
    const others = segs.filter((s) => !near.has(s.i));
    const V = sout.a;
    let r = Math.min(cfg.rMax, Math.floor((0.4 * Math.min(sin.len, sout.len)) / tanH));
    for (; r >= cfg.rMin; r--) {
      const t = r * tanH;
      const T1 = { x: V.x - sin.d.x * t, z: V.z - sin.d.z * t };
      // centre: from T1, perpendicular to the incoming leg, towards the inside of the turn
      const cross = sin.d.x * sout.d.z - sin.d.z * sout.d.x; // > 0 = turning one way, < 0 the other
      const nx = cross > 0 ? -sin.d.z : sin.d.z;
      const nz = cross > 0 ? sin.d.x : -sin.d.x;
      const C = { x: T1.x + nx * r, z: T1.z + nz * r };
      const a0 = Math.atan2(T1.z - C.z, T1.x - C.x);
      const sweep = ((cross > 0 ? 1 : -1) * angle * Math.PI) / 180;
      const k = Math.max(4, Math.ceil(angle / 15));
      const pts = [];
      for (let j = 0; j <= k; j++) {
        const a = a0 + (sweep * j) / k;
        pts.push({ x: C.x + Math.cos(a) * r, z: C.z + Math.sin(a) * r });
      }
      const ok = pts.every((p) => others.every((s) => distToSegment(p.x, p.z, s) >= 2 * tk.wallHalf + 2));
      if (ok) return { i, r, angle: Math.round(angle), pts };
    }
    return undefined;
  });
}

/** The arc pieces of a track as segment-like objects (for distance maps). */
export function filletPieces(tk) {
  /** @type {{a:{x:number,z:number}, b:{x:number,z:number}, len:number, d:{x:number,z:number}}[]} */
  const out = [];
  for (const f of filletPlan(tk)) {
    if (!f) continue;
    for (let j = 0; j + 1 < f.pts.length; j++) {
      const a = f.pts[j];
      const b = f.pts[j + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1e-9;
      out.push({ a, b, len, d: { x: (b.x - a.x) / len, z: (b.z - a.z) / len } });
    }
  }
  return out;
}

/** Minecraft yaw for a horizontal direction (0 = +z / south, -90 = +x / east). */
export function yawOf(d) {
  return (Math.atan2(-d.x, d.z) * 180) / Math.PI;
}

/** Signed distance past gate `g` along its segment + lateral offset. */
export function gateSide(seg, x, z) {
  const px = x - seg.mid.x;
  const pz = z - seg.mid.z;
  return { along: px * seg.d.x + pz * seg.d.z, lateral: Math.abs(-px * seg.d.z + pz * seg.d.x) };
}

/** Did a move from p to q cross gate `seg` forwards inside the track? */
/** @param {number|number[]} [gateHalf] */
export function crossed(seg, p, q, gateHalf = GATE_HALF) {
  return crossFraction(seg, p, q, gateHalf) !== undefined;
}

/** Where between p (0) and q (1) the gate was crossed forwards, or undefined. */
/** @param {number|number[]} [gateHalf] */
export function crossFraction(seg, p, q, gateHalf = GATE_HALF) {
  if (typeof gateHalf !== "number") gateHalf = gateHalf?.[seg.i] ?? GATE_HALF; // V2.11: per-gate widths
  const a = gateSide(seg, p.x, p.z);
  const b = gateSide(seg, q.x, q.z);
  if (!(a.along < 0 && b.along >= 0 && b.lateral <= gateHalf && a.lateral <= gateHalf + 4)) return undefined;
  return -a.along / (b.along - a.along);
}

/**
 * Grid slot `i` behind the start line (2 columns, rows 5 blocks apart).
 * @returns {{x:number, z:number, yaw:number}}
 */
export function gridSlot(i, segs, slots = 8) {
  const s = segs[0];
  const k = ((i % slots) + slots) % slots;
  const back = 8 + Math.floor(k / 2) * 5;
  const side = k % 2 === 0 ? -1.5 : 1.5;
  const perp = { x: -s.d.z, z: s.d.x };
  return { x: s.mid.x - s.d.x * back + perp.x * side, z: s.mid.z - s.d.z * back + perp.z * side, yaw: yawOf(s.d) };
}

/** Respawn spot just past gate `g` (its segment's middle, facing forwards). */
export function gateSpot(g, segs) {
  const s = segs[((g % segs.length) + segs.length) % segs.length];
  return { x: s.mid.x + s.d.x * 2, z: s.mid.z + s.d.z * 2, yaw: yawOf(s.d) };
}

// -----------------------------------------------------------------------------
//  Race state
// -----------------------------------------------------------------------------
/**
 * @typedef {object} Racer
 * @property {"grid"|"racing"} state
 * @property {number} next        next gate to cross
 * @property {number} lap         current lap (1-based while racing)
 * @property {number} [runStart]  tick the run started
 * @property {number} [lapStart]  tick the lap started
 * @property {number} [bestLap]   best lap this session (ticks)
 * @property {number} [bestRun]   best run this session (ticks)
 * @property {number} runs        finished runs this session
 * @property {number} lastGate    last gate crossed (respawn point); -1 = grid
 * @property {{x:number,z:number}} [prev] last sampled position
 * @property {number} [prevT]   tick of the last sample
 */

/** @returns {Racer} */
export function newRacer() {
  return { state: "grid", next: 0, lap: 0, runs: 0, lastGate: -1 };
}

/**
 * Advance a racer with a new position sample. Returns what happened.
 * @param {Racer} r
 * @param {{x:number,z:number}} pos
 * @param {number} t tick
 * @param {Segment[]} segs
 * @param {number} laps
 * @param {number|number[]} [gateHalf] the track's gate half-width (V2.9.1 difficulties); V2.11: one per gate
 * @returns {{type:"start"|"gate"|"lap"|"finish", gate?:number, lapTicks?:number, runTicks?:number, lap?:number}[]}
 */
export function advanceRacer(r, pos, t, segs, laps, gateHalf = GATE_HALF) {
  /** @type {{type:"start"|"gate"|"lap"|"finish", gate?:number, lapTicks?:number, runTicks?:number, lap?:number}[]} */
  const ev = [];
  const prev = r.prev;
  const prevT = r.prevT ?? t;
  r.prev = { x: pos.x, z: pos.z };
  r.prevT = t;
  if (!prev) return ev;
  const g = r.next;
  const f = crossFraction(segs[g], prev, pos, gateHalf);
  if (f === undefined) return ev;
  // The exact crossing moment between the two samples (fair timing at any sample rate).
  t = prevT + (t - prevT) * f;
  r.lastGate = g;
  if (r.state === "grid") {
    if (g !== 0) return ev;
    r.state = "racing";
    r.lap = 1;
    r.runStart = t;
    r.lapStart = t;
    r.next = 1 % segs.length;
    ev.push({ type: "start" });
    return ev;
  }
  if (g !== 0) {
    r.next = (g + 1) % segs.length;
    ev.push({ type: "gate", gate: g });
    return ev;
  }
  // Start / finish line with every gate of the lap done.
  const lapTicks = t - (r.lapStart ?? t);
  if (r.bestLap === undefined || lapTicks < r.bestLap) r.bestLap = lapTicks;
  ev.push({ type: "lap", lap: r.lap, lapTicks });
  if (r.lap >= laps) {
    const runTicks = t - (r.runStart ?? t);
    if (r.bestRun === undefined || runTicks < r.bestRun) r.bestRun = runTicks;
    r.runs++;
    ev.push({ type: "finish", runTicks, lapTicks });
    // Rolling: the next run starts on this very crossing.
    r.lap = 1;
    r.runStart = t;
  } else r.lap++;
  r.lapStart = t;
  r.next = 1 % segs.length;
  return ev;
}

/** Back on the grid (a restart): the clock stops, nothing is recorded. */
export function resetRacer(r) {
  r.state = "grid";
  r.next = 0;
  r.lap = 0;
  r.runStart = undefined;
  r.lapStart = undefined;
  r.lastGate = -1;
  r.prev = undefined;
  r.prevT = undefined;
}

// -----------------------------------------------------------------------------
//  Times + personal-best board
// -----------------------------------------------------------------------------
/** "1:02.35" from ticks (20 per second). */
export function fmtTicks(ticks) {
  if (ticks === undefined || !Number.isFinite(ticks) || ticks < 0) return "-";
  const cs = Math.round(ticks * 5); // centiseconds
  const m = Math.floor(cs / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const c = cs % 100;
  return `${m}:${String(s).padStart(2, "0")}.${String(c).padStart(2, "0")}`;
}

/**
 * @typedef {{n:string, run?:number, lap?:number, runs:number, at?:number}} BoardEntry
 * @typedef {Record<string, BoardEntry>} Board  player id -> entry
 */

/** Board entries kept (the slowest are dropped beyond this). */
export const BOARD_MAX = 300;

/**
 * Parse a stored board; anything malformed is dropped (never throws).
 * @returns {Board}
 */
export function parseBoard(raw) {
  /** @type {Board} */
  const out = {};
  if (typeof raw !== "string") return out;
  let o;
  try {
    o = JSON.parse(raw);
  } catch {
    return out;
  }
  if (!o || typeof o !== "object") return out;
  for (const [id, e] of Object.entries(o)) {
    if (!e || typeof e !== "object" || typeof e.n !== "string") continue;
    const ok = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
    out[id] = { n: e.n.slice(0, 32), runs: Number.isFinite(e.runs) && e.runs > 0 ? Math.floor(e.runs) : 0 };
    if (ok(e.run)) out[id].run = e.run;
    if (ok(e.lap)) out[id].lap = e.lap;
    if (typeof e.at === "number") out[id].at = e.at;
  }
  return out;
}

/**
 * Record a finished run. Returns which bests improved. Mutates `board`.
 * @param {Board} board
 * @returns {{run:boolean, lap:boolean, entry:BoardEntry}}
 */
export function recordRun(board, id, name, runTicks, lapTicks, at = 0) {
  /** @type {BoardEntry} */
  const e = board[id] ?? { n: name, runs: 0 };
  e.n = String(name).slice(0, 32);
  e.runs = (e.runs ?? 0) + 1;
  const run = runTicks > 0 && (e.run === undefined || runTicks < e.run);
  const lap = lapTicks > 0 && (e.lap === undefined || lapTicks < e.lap);
  if (run) e.run = runTicks;
  if (lap) e.lap = lapTicks;
  e.at = at;
  board[id] = e;
  trimBoard(board);
  return { run, lap, entry: e };
}

/** A lap best outside a finished run (e.g. lap 1 of an unfinished run). */
export function recordLap(board, id, name, lapTicks, at = 0) {
  /** @type {BoardEntry} */
  const e = board[id] ?? { n: name, runs: 0 };
  e.n = String(name).slice(0, 32);
  const lap = lapTicks > 0 && (e.lap === undefined || lapTicks < e.lap);
  if (lap) e.lap = lapTicks;
  e.at = at;
  board[id] = e;
  trimBoard(board);
  return lap;
}

/**
 * V2.9.2: move a player's entry to their new player id. If both exist, the
 * better times and the run count are combined. Mutates `board`.
 * @param {Board} board
 * @returns {boolean} changed
 */
export function moveBoardEntry(board, oldId, newId) {
  const a = board[oldId];
  if (!a || oldId === newId) return false;
  const b = board[newId];
  if (!b) board[newId] = a;
  else {
    b.runs = (b.runs ?? 0) + (a.runs ?? 0);
    if (a.run !== undefined && (b.run === undefined || a.run < b.run)) b.run = a.run;
    if (a.lap !== undefined && (b.lap === undefined || a.lap < b.lap)) b.lap = a.lap;
    b.at = Math.max(b.at ?? 0, a.at ?? 0);
  }
  delete board[oldId];
  return true;
}

function trimBoard(board) {
  const ids = Object.keys(board);
  if (ids.length <= BOARD_MAX) return;
  ids.sort((a, b) => (board[a].run ?? Infinity) - (board[b].run ?? Infinity) || (board[a].lap ?? Infinity) - (board[b].lap ?? Infinity));
  for (const id of ids.slice(BOARD_MAX)) delete board[id];
}

/** Top runs: [{id, n, run}] fastest first. */
export function topRuns(board, n = 10) {
  return Object.entries(board)
    .filter(([, e]) => e.run !== undefined)
    .sort((a, b) => a[1].run - b[1].run)
    .slice(0, n)
    .map(([id, e]) => ({ id, n: e.n, run: e.run, lap: e.lap }));
}

/** 1-based position of a player's best run, or 0. */
export function runPosition(board, id) {
  if (board[id]?.run === undefined) return 0;
  const mine = board[id].run;
  return 1 + Object.values(board).filter((e) => e.run !== undefined && e.run < mine).length;
}
