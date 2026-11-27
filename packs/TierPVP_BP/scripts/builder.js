// =============================================================================
//  World builder: a tiny "plan" DSL compiled into fillBlocks() calls that run
//  as a background job (system.runJob) so building never lags the server.
//  Regions are force-loaded with temporary ticking areas while building.
// =============================================================================
import { world, system, BlockPermutation, BlockVolume } from "@minecraft/server";
import { cmd, dim } from "./util.js";

const MAX_FILL = 32768; // same limit as /fill
export const SEAL_BLOCK = "minecraft:barrier";
const BLOCKS_PER_TICK = 48000;

/** @typedef {string | {id:string, states?:Record<string, string|number|boolean>}} BlockSpec */

export class Plan {
  constructor() {
    /** @type {{a:{x:number,y:number,z:number}, b:{x:number,y:number,z:number}, block:BlockSpec}[]} */
    this.ops = [];
    /**
     * Sealed barrier shells. Their blocks are placed AFTER every other op
     * (so decoration can never overwrite a barrier) and verified block by
     * block after the build (see verifySeals).
     * @type {{inner:{a:{x:number,y:number,z:number}, b:{x:number,y:number,z:number}}, t:number, parts:{a:{x:number,y:number,z:number}, b:{x:number,y:number,z:number}}[]}[]}
     */
    this.seals = [];
  }

  /**
   * Enclose the inner box (inclusive corners) in a closed barrier shell of
   * thickness `t`: floor, ceiling, four walls, and every edge and corner.
   * Six slabs that overlap at the edges, so there is no seam anywhere:
   *   - floor and ceiling cover the full outer footprint,
   *   - the two X walls span the full outer Z range (they own the corners),
   *   - the two Z walls fill between them.
   * Two blocks thick by default: an ender pearl landing flush against a
   * 1-thick wall can push the player through it; 2 thick cannot.
   */
  seal(x1, y1, z1, x2, y2, z2, t = 2) {
    const a = { x: Math.min(x1, x2), y: Math.min(y1, y2), z: Math.min(z1, z2) };
    const b = { x: Math.max(x1, x2), y: Math.max(y1, y2), z: Math.max(z1, z2) };
    const box = (ax, ay, az, bx, by, bz) => ({ a: { x: ax, y: ay, z: az }, b: { x: bx, y: by, z: bz } });
    const parts = [
      box(a.x - t, a.y - t, a.z - t, b.x + t, a.y - 1, b.z + t), // floor
      box(a.x - t, b.y + 1, a.z - t, b.x + t, b.y + t, b.z + t), // ceiling
      box(a.x - t, a.y, a.z - t, a.x - 1, b.y, b.z + t), // west (incl. corners)
      box(b.x + 1, a.y, a.z - t, b.x + t, b.y, b.z + t), // east (incl. corners)
      box(a.x, a.y, a.z - t, b.x, b.y, a.z - 1), // north
      box(a.x, a.y, b.z + 1, b.x, b.y, b.z + t), // south
    ];
    this.seals.push({ inner: { a, b }, t, parts });
    return this;
  }

  /** Every op in execution order: the plan, then the barrier shells. */
  allOps() {
    const out = [...this.ops];
    for (const s of this.seals) for (const part of s.parts) out.push({ a: part.a, b: part.b, block: SEAL_BLOCK });
    return out;
  }

  /** Fill an axis-aligned box (inclusive corners, any order). */
  box(x1, y1, z1, x2, y2, z2, block) {
    this.ops.push({
      a: { x: Math.min(x1, x2), y: Math.min(y1, y2), z: Math.min(z1, z2) },
      b: { x: Math.max(x1, x2), y: Math.max(y1, y2), z: Math.max(z1, z2) },
      block,
    });
    return this;
  }

  set(x, y, z, block) {
    return this.box(x, y, z, x, y, z, block);
  }

  /** Hollow box walls (no floor/ceiling). */
  walls(x1, y1, z1, x2, y2, z2, block) {
    this.box(x1, y1, z1, x2, y2, z1, block);
    this.box(x1, y1, z2, x2, y2, z2, block);
    this.box(x1, y1, z1, x1, y2, z2, block);
    this.box(x2, y1, z1, x2, y2, z2, block);
    return this;
  }

  /** Filled disc (cylinder) of radius r. */
  disc(cx, cz, y1, y2, r, block) {
    for (let dz = -r; dz <= r; dz++) {
      const w = Math.floor(Math.sqrt(r * r - dz * dz));
      this.box(cx - w, y1, cz + dz, cx + w, y2, cz + dz, block);
    }
    return this;
  }

  /** Ring between radii [rIn, rOut]. `blockFn(x,z)` may vary the block per cell. */
  ring(cx, cz, y1, y2, rIn, rOut, block) {
    for (let dz = -rOut; dz <= rOut; dz++) {
      const wOut = Math.floor(Math.sqrt(rOut * rOut - dz * dz));
      const inside = rIn * rIn - dz * dz;
      if (inside <= 0) {
        this._ringSeg(cx - wOut, cx + wOut, y1, y2, cz + dz, block);
      } else {
        const wIn = Math.ceil(Math.sqrt(inside)) - 1;
        this._ringSeg(cx - wOut, cx - wIn - 1, y1, y2, cz + dz, block);
        this._ringSeg(cx + wIn + 1, cx + wOut, y1, y2, cz + dz, block);
      }
    }
    return this;
  }

  _ringSeg(x1, x2, y1, y2, z, block) {
    if (x2 < x1) return;
    if (typeof block === "function") {
      for (let x = x1; x <= x2; x++) this.box(x, y1, z, x, y2, z, block(x, z));
    } else this.box(x1, y1, z, x2, y2, z, block);
  }

  /** Row-run helper: per-cell block function over a square, merged into runs. */
  grid(x1, z1, x2, z2, y1, y2, cellFn) {
    for (let z = z1; z <= z2; z++) {
      let runStart = x1;
      let cur = cellFn(x1, z);
      for (let x = x1 + 1; x <= x2 + 1; x++) {
        const b = x <= x2 ? cellFn(x, z) : undefined;
        if (x > x2 || specKey(b) !== specKey(cur)) {
          if (cur) this.box(runStart, y1, z, x - 1, y2, z, cur);
          runStart = x;
          cur = b;
        }
      }
    }
    return this;
  }

  get volume() {
    let v = 0;
    for (const o of this.allOps()) v += (o.b.x - o.a.x + 1) * (o.b.y - o.a.y + 1) * (o.b.z - o.a.z + 1);
    return v;
  }
}

function specKey(b) {
  if (!b) return "";
  return typeof b === "string" ? b : b.id + JSON.stringify(b.states ?? {});
}

const permCache = new Map();
function perm(spec) {
  const k = specKey(spec);
  let p = permCache.get(k);
  if (!p) {
    p = typeof spec === "string" ? BlockPermutation.resolve(spec) : BlockPermutation.resolve(spec.id, spec.states ?? {});
    permCache.set(k, p);
  }
  return p;
}

/** Split a box into pieces of at most MAX_FILL blocks. */
export function splitBox(a, b) {
  const sx = b.x - a.x + 1,
    sy = b.y - a.y + 1,
    sz = b.z - a.z + 1;
  if (sx * sy * sz <= MAX_FILL) return [{ a, b }];
  if (sx >= sy && sx >= sz) {
    const m = a.x + Math.floor(sx / 2) - 1;
    return [...splitBox(a, { ...b, x: m }), ...splitBox({ ...a, x: m + 1 }, b)];
  }
  if (sz >= sy) {
    const m = a.z + Math.floor(sz / 2) - 1;
    return [...splitBox(a, { ...b, z: m }), ...splitBox({ ...a, z: m + 1 }, b)];
  }
  const m = a.y + Math.floor(sy / 2) - 1;
  return [...splitBox(a, { ...b, y: m }), ...splitBox({ ...a, y: m + 1 }, b)];
}

/** Execute a plan as a background job. Resolves with the number of failed ops. */
export function runPlan(plan, onProgress = undefined) {
  return new Promise((resolve) => {
    const d = dim();
    let failed = 0;
    function* job() {
      let budget = 0;
      let i = 0;
      const ops = plan.allOps();
      for (const op of ops) {
        i++;
        let p;
        try {
          p = perm(op.block);
        } catch (e) {
          failed++;
          console.warn(`[TierPvP] unknown block ${specKey(op.block)}: ${e}`);
          continue;
        }
        for (const piece of splitBox(op.a, op.b)) {
          try {
            d.fillBlocks(new BlockVolume(piece.a, piece.b), p, { ignoreChunkBoundErrors: true });
          } catch {
            failed++;
          }
          budget += (piece.b.x - piece.a.x + 1) * (piece.b.y - piece.a.y + 1) * (piece.b.z - piece.a.z + 1);
          if (budget >= BLOCKS_PER_TICK) {
            budget = 0;
            if (onProgress) onProgress(i / ops.length);
            yield;
          }
        }
        if (i % 200 === 0) yield;
      }
      resolve(failed);
    }
    system.runJob(job());
  });
}

/**
 * Check every barrier shell of a plan block by block and patch any hole
 * (a chunk that was not loaded during the fill, a block replaced by
 * something else, ...). Resolves with the number of holes that could NOT be
 * fixed (0 = sealed), or -1 when part of a shell is in an unloaded chunk.
 * @param {Plan} plan
 * @returns {Promise<{holes:number, fixed:number, unloaded:boolean}>}
 */
export function verifySeals(plan) {
  return new Promise((resolve) => {
    const d = dim();
    let holes = 0;
    let fixed = 0;
    let unloaded = false;
    function* job() {
      for (const s of plan.seals) {
        for (const part of s.parts) {
          for (const piece of splitBox(part.a, part.b)) {
            let found;
            try {
              found = d.getBlocks(new BlockVolume(piece.a, piece.b), { excludeTypes: [SEAL_BLOCK] }, false);
            } catch {
              unloaded = true;
              continue;
            }
            for (const loc of found.getBlockLocationIterator()) {
              try {
                d.setBlockType(loc, SEAL_BLOCK);
                fixed++;
              } catch {
                holes++;
              }
            }
            yield;
          }
        }
      }
      resolve({ holes, fixed, unloaded });
    }
    system.runJob(job());
  });
}

// ---------------------------------------------------------------------------
//  Region loading with ticking areas
// ---------------------------------------------------------------------------
function chunksLoaded(min, max, y) {
  const d = dim();
  for (let x = min.x; x <= max.x + 15; x += 16) {
    for (let z = min.z; z <= max.z + 15; z += 16) {
      const p = { x: Math.min(x, max.x), y, z: Math.min(z, max.z) };
      try {
        if (!d.isChunkLoaded(p)) return false;
      } catch {
        return false;
      }
    }
  }
  return true;
}

/** Resolve after `ticks` or when the promise settles, whichever is first. */
function withTimeout(promise, ticks) {
  return Promise.race([promise.then(() => true, () => false), system.waitTicks(ticks).then(() => false)]);
}

/**
 * Force-load a region, wait until every chunk is ready.
 * Uses the stable pack-scoped TickingAreaManager (does not count against the
 * 10 ticking-area command limit). Falls back to /tickingarea if it has no
 * capacity left.
 * @returns {Promise<boolean>}
 */
export async function loadRegion(name, min, max, timeoutTicks = 600) {
  const y = Math.floor((min.y + max.y) / 2);
  const tam = world.tickingAreaManager;
  try {
    if (tam.hasTickingArea(name)) tam.removeTickingArea(name);
    const opts = { dimension: dim(), from: min, to: max };
    if (tam.hasCapacity(opts)) {
      const ok = await withTimeout(tam.createTickingArea(name, opts), timeoutTicks);
      if (ok || chunksLoaded(min, max, y)) return true;
    }
  } catch (e) {
    console.warn(`[TierPvP] TickingAreaManager failed for ${name}: ${e}`);
  }
  // Fallback: command ticking areas.
  cmd(`tickingarea remove ${name}`);
  const ok = cmd(`tickingarea add ${min.x} ${min.y} ${min.z} ${max.x} ${max.y} ${max.z} ${name} true`);
  if (!ok) console.warn(`[TierPvP] could not add ticking area ${name} (limit reached?)`);
  for (let t = 0; t < timeoutTicks; t += 5) {
    if (chunksLoaded(min, max, y)) return true;
    await system.waitTicks(5);
  }
  return false;
}

export function unloadRegion(name) {
  try {
    const tam = world.tickingAreaManager;
    if (tam.hasTickingArea(name)) tam.removeTickingArea(name);
  } catch {}
  cmd(`tickingarea remove ${name}`);
}

// ---------------------------------------------------------------------------
//  Serial build queue (one region at a time keeps ticking-area use low)
// ---------------------------------------------------------------------------
let chain = Promise.resolve();
let pending = 0;

export function buildsPending() {
  return pending;
}

/**
 * Queue a build.
 * @param {object} job
 * @param {string} job.label
 * @param {{x:number,y:number,z:number}} job.min
 * @param {{x:number,y:number,z:number}} job.max
 * @param {() => Plan} job.plan
 * @param {boolean} [job.keepLoaded] keep the ticking area afterwards (lobby)
 * @param {string} [job.area] ticking area name
 * @param {boolean} [job.verifyOnly] only check / patch the barrier shell (no rebuild)
 * @returns {Promise<boolean>}
 */
export function queueBuild(job) {
  pending++;
  const run = chain.then(async () => {
    const area = job.area ?? "tpvp_build";
    try {
      const loaded = await loadRegion(area, job.min, job.max);
      if (!loaded) {
        console.warn(`[TierPvP] region for ${job.label} did not load in time`);
        if (!job.keepLoaded) unloadRegion(area);
        return false;
      }
      const plan = job.plan();
      const failed = job.verifyOnly ? 0 : await runPlan(plan);
      if (failed > 0) console.warn(`[TierPvP] ${job.label}: ${failed} fill operations failed`);
      // Barrier integrity: verify the sealed shell, patch holes, retry while
      // chunks finish loading. An arena whose shell cannot be proven closed
      // is NOT marked ready (players are never sent into a leaky arena).
      let sealed = plan.seals.length === 0;
      for (let attempt = 0; attempt < 4 && !sealed; attempt++) {
        if (attempt > 0) {
          await system.waitTicks(20);
          await loadRegion(area, job.min, job.max, 200);
        }
        const r = await verifySeals(plan);
        if (r.fixed > 0) console.warn(`[TierPvP] ${job.label}: patched ${r.fixed} barrier hole(s)`);
        sealed = !r.unloaded && r.holes === 0;
      }
      if (!sealed) console.warn(`[TierPvP] ${job.label}: barrier shell could not be verified, arena disabled until the next rebuild`);
      if (!job.keepLoaded) unloadRegion(area);
      return sealed;
    } catch (e) {
      console.warn(`[TierPvP] build ${job.label} crashed: ${e}`);
      if (!job.keepLoaded) unloadRegion(area);
      return false;
    } finally {
      pending--;
    }
  });
  chain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}
