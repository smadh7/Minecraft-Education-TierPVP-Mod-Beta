// =============================================================================
//  V2.5 lobby annex - pure logic (no @minecraft imports: unit tested in Node).
//  Parkour run tracking + records, secret spots, lift pads; plus the
//  validation / merge rules export-import uses for these profile fields.
//
//  Profile fields (both optional, written on first use):
//    pk          {e?:number, m?:number, h?:number}  best parkour time per route, in ticks
//    secret.eggs string[]                           annex secrets found (secret.buttons is V2.4)
// =============================================================================
import { PARKOUR_ROUTES, ANNEX_EGGS, ANNEX_LIFTS, routeCheckpoints, stepHas } from "./annexmap.js";

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
/** A plausible parkour time: 1 s .. 1 h, whole ticks. */
const isTime = (v) => Number.isInteger(v) && v >= 20 && v <= 72000;
export const ROUTE_IDS = PARKOUR_ROUTES.map((r) => r.id);
export const routeById = (id) => PARKOUR_ROUTES.find((r) => r.id === id);
export const EGG_IDS = ANNEX_EGGS.map((e) => e.id);

/** "12.35s" / "1:04.20" from ticks. */
export function fmtTicks(t) {
  const s = Math.max(0, t) / 20;
  if (s < 60) return `${s.toFixed(2)}s`;
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(2).padStart(5, "0")}`;
}

// -----------------------------------------------------------------------------
//  Where on a route is a player standing?
// -----------------------------------------------------------------------------
/** Cells under a player's feet (their hitbox can rest on a neighbouring block edge). */
export function feetCells(rx, rz, r = 0.3) {
  const out = [];
  const seen = new Set();
  for (const dx of [-r, 0, r]) {
    for (const dz of [-r, 0, r]) {
      const x = Math.floor(rx + dx);
      const z = Math.floor(rz + dz);
      const k = `${x},${z}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ x, z });
    }
  }
  return out;
}

/** Standing on a surface whose block is at `dy` (feet at dy + 1)? */
const onTop = (fy, dy) => Math.abs(fy - (dy + 1)) < 0.3;

/**
 * Spot of one route under the player (relative coords, feet y relative to the floor).
 * @returns {{kind:"start"}|{kind:"finish"}|{kind:"step", i:number}|undefined}
 */
export function routeSpot(route, rx, rz, fy) {
  const cells = feetCells(rx, rz);
  const inBox = (b) => cells.some((c) => c.x >= b.x1 && c.x <= b.x2 && c.z >= b.z1 && c.z <= b.z2);
  if (onTop(fy, 0) && inBox(route.start)) return { kind: "start" };
  if (onTop(fy, route.finish.dy) && inBox(route.finish)) return { kind: "finish" };
  for (let i = route.steps.length - 1; i >= 0; i--) {
    const st = route.steps[i];
    if (onTop(fy, st.dy) && cells.some((c) => stepHas(st, c.x, c.z))) return { kind: "step", i };
  }
  return undefined;
}

/** First route the player is on (any part of it). */
export function anyRouteSpot(rx, rz, fy) {
  for (const r of PARKOUR_ROUTES) {
    const s = routeSpot(r, rx, rz, fy);
    if (s) return { route: r, spot: s };
  }
  return undefined;
}

/**
 * @typedef {{route:string, start:number, cp:number}} Run  cp = last checkpoint step index reached (-1 none)
 * @typedef {{type:"arm"|"checkpoint"|"finish"|"incomplete"|"fell"|"left"|"reset"|"none", n?:number, of?:number, ticks?:number, back?:{x:number,dy:number,z:number}}} RunEvent
 */

/** Margin (blocks) around a route inside which a fall counts as "fell off this route". */
export const ROUTE_MARGIN = 3;
/** Floor area of a route (start, steps, finish) + ROUTE_MARGIN, relative. */
export function routeZone(route) {
  const xs = [route.start.x1, route.start.x2, route.finish.x1, route.finish.x2];
  const zs = [route.start.z1, route.start.z2, route.finish.z1, route.finish.z2];
  for (const st of route.steps) {
    const w = st.w ?? 1;
    xs.push(st.x, st.x + w - 1);
    zs.push(st.z, st.z + w - 1);
  }
  return { x1: Math.min(...xs) - ROUTE_MARGIN, x2: Math.max(...xs) + ROUTE_MARGIN, z1: Math.min(...zs) - ROUTE_MARGIN, z2: Math.max(...zs) + ROUTE_MARGIN };
}
const ZONES = new Map(PARKOUR_ROUTES.map((r) => [r.id, routeZone(r)]));
const inZone = (z, rx, rz) => rx >= z.x1 && rx < z.x2 + 1 && rz >= z.z1 && rz < z.z2 + 1;
/**
 * One parkour sample (pure state machine). Returns the new run and what happened.
 *  * on a start pad: (re)armed - the clock starts when they step off it
 *  * a checkpoint step (in order or skipping ahead) is remembered
 *  * the finish only counts with the LAST step reached (no shortcuts from
 *    the Sky Deck / bridge onto the Hard finish)
 *  * back on the floor next to the route: to the last checkpoint (or the
 *    run ends before the first one); anywhere else in the annex the run
 *    simply stops ("left") - walking away never pulls a player back
 * @param {Run|undefined} run
 * @param {{rx:number, rz:number, fy:number, onGround:boolean}} s
 * @param {number} t tick
 * @returns {{run: Run|undefined, ev: RunEvent}}
 */
export function parkourStep(run, s, t) {
  if (!s.onGround) return { run, ev: { type: "none" } };
  const hit = anyRouteSpot(s.rx, s.rz, s.fy);
  if (hit && hit.spot.kind === "start") {
    const fresh = !run || run.route !== hit.route.id || run.cp >= 0;
    return { run: { route: hit.route.id, start: t, cp: -1 }, ev: fresh ? { type: "arm" } : { type: "none" } };
  }
  if (!run) return { run, ev: { type: "none" } };
  const route = routeById(run.route);
  if (!route) return { run: undefined, ev: { type: "reset" } };
  if (hit && hit.route.id === run.route) {
    if (hit.spot.kind === "step") {
      const cps = routeCheckpoints(route);
      const i = hit.spot.i;
      if (cps.includes(i) && i > run.cp) {
        return { run: { ...run, cp: i }, ev: { type: "checkpoint", n: cps.indexOf(i) + 1, of: cps.length } };
      }
      return { run, ev: { type: "none" } };
    }
    if (hit.spot.kind === "finish") {
      if (run.cp !== route.steps.length - 1) return { run: undefined, ev: { type: "incomplete" } };
      return { run: undefined, ev: { type: "finish", ticks: Math.max(1, t - run.start) } };
    }
  }
  // Down on the floor (not on any start pad): checkpoint or end.
  if (s.fy < 1.4) {
    if (!inZone(ZONES.get(route.id) ?? routeZone(route), s.rx, s.rz)) return { run: undefined, ev: { type: run.cp >= 0 ? "left" : "reset" } };
    if (run.cp >= 0) {
      const st = route.steps[run.cp];
      const w = st.w ?? 1;
      return { run, ev: { type: "fell", back: { x: st.x + w / 2, dy: st.dy + 1, z: st.z + w / 2 } } };
    }
    return { run: undefined, ev: { type: "reset" } };
  }
  return { run, ev: { type: "none" } };
}

// -----------------------------------------------------------------------------
//  Records
// -----------------------------------------------------------------------------
/** profile.pk (created / repaired on demand). */
export function pkOf(p) {
  if (!isObj(p.pk)) p.pk = {};
  for (const k of Object.keys(p.pk)) if (!ROUTE_IDS.includes(k) || !isTime(p.pk[k])) delete p.pk[k];
  return p.pk;
}

/**
 * Store a finished run.
 * @returns {{best:number, improved:boolean, first:boolean}}
 */
export function recordRun(p, routeId, ticks) {
  const pk = pkOf(p);
  const t = Math.max(20, Math.round(ticks));
  const old = pk[routeId];
  if (old === undefined || t < old) {
    pk[routeId] = t;
    return { best: t, improved: true, first: old === undefined };
  }
  return { best: old, improved: false, first: false };
}

/** Fastest players of a route (ties: who is listed first by id). */
export function pkOrder(profiles, routeId) {
  return profiles
    .filter((p) => p && isObj(p.pk) && isTime(p.pk[routeId]))
    .sort((a, b) => a.pk[routeId] - b.pk[routeId] || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

// -----------------------------------------------------------------------------
//  Secrets + lifts
// -----------------------------------------------------------------------------
/** Secret spot the player stands in (feet cell). */
export function eggAt(rx, rz, fy) {
  const x = Math.floor(rx);
  const z = Math.floor(rz);
  const y = Math.floor(fy + 0.01);
  return ANNEX_EGGS.find((e) => x >= e.x1 && x <= e.x2 && z >= e.z1 && z <= e.z2 && y >= e.dy1 && y <= e.dy2);
}

/** Add a found secret. @returns {boolean} new */
export function markEgg(p, id) {
  if (!EGG_IDS.includes(id)) return false;
  if (!isObj(p.secret)) p.secret = { buttons: [] };
  if (!Array.isArray(p.secret.eggs)) p.secret.eggs = [];
  if (p.secret.eggs.includes(id)) return false;
  p.secret.eggs.push(id);
  return true;
}

/** Lift pad under the player (standing on the lodestone). */
export function liftAt(rx, rz, fy) {
  const x = Math.floor(rx);
  const z = Math.floor(rz);
  return ANNEX_LIFTS.find((l) => l.pad.x === x && l.pad.z === z && onTop(fy, l.pad.dy));
}

// -----------------------------------------------------------------------------
//  Export / import
// -----------------------------------------------------------------------------
/** Validated copy of an imported pk block (undefined = nothing valid). */
export function cleanPk(raw) {
  if (!isObj(raw)) return undefined;
  const out = {};
  for (const id of ROUTE_IDS) if (isTime(raw[id])) out[id] = raw[id];
  return Object.keys(out).length ? out : undefined;
}

/** Valid, unique egg ids. */
export function cleanEggs(raw) {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((e) => typeof e === "string" && EGG_IDS.includes(e)))];
}

/** Merge two pk blocks: the faster time per route (never slower, repeat-safe). */
export function mergePk(a, b) {
  const x = cleanPk(a) ?? {};
  const y = cleanPk(b) ?? {};
  const out = {};
  for (const id of ROUTE_IDS) {
    const v = [x[id], y[id]].filter((t) => t !== undefined);
    if (v.length) out[id] = Math.min(...v);
  }
  return Object.keys(out).length ? out : undefined;
}
