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
export function cellKind(x, z, segs) {
  const d = nearest(x + 0.5, z + 0.5, segs).dist;
  if (d <= ROAD_HALF) return "road";
  if (d <= WALL_HALF) return "wall";
  return undefined;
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
export function crossed(seg, p, q) {
  return crossFraction(seg, p, q) !== undefined;
}

/** Where between p (0) and q (1) the gate was crossed forwards, or undefined. */
export function crossFraction(seg, p, q) {
  const a = gateSide(seg, p.x, p.z);
  const b = gateSide(seg, q.x, q.z);
  if (!(a.along < 0 && b.along >= 0 && b.lateral <= GATE_HALF && a.lateral <= GATE_HALF + 4)) return undefined;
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
 * @returns {{type:"start"|"gate"|"lap"|"finish", gate?:number, lapTicks?:number, runTicks?:number, lap?:number}[]}
 */
export function advanceRacer(r, pos, t, segs, laps) {
  /** @type {{type:"start"|"gate"|"lap"|"finish", gate?:number, lapTicks?:number, runTicks?:number, lap?:number}[]} */
  const ev = [];
  const prev = r.prev;
  const prevT = r.prevT ?? t;
  r.prev = { x: pos.x, z: pos.z };
  r.prevT = t;
  if (!prev) return ev;
  const g = r.next;
  const f = crossFraction(segs[g], prev, pos);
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
