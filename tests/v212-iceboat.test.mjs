// V2.12 Ice Boat: rounded problem turns on MEDIUM + HARD (EASY unchanged).
// Gate / corner-cutting / flood-fill checks of v211-iceboat.test.mjs run on the
// same real map (trackCell) and still pass with the arcs.
import { test } from "node:test";
import assert from "node:assert/strict";

const L = await import("../packs/TierPVP_BP/scripts/iceboatlogic.js");
const M = await import("../packs/TierPVP_BP/scripts/iceboatmap.js");
const { CONFIG } = await import("../packs/TierPVP_BP/scripts/config.js");

test("sharp turns get an inside arc; easy and feature turns are untouched", () => {
  assert.ok(L.filletPlan(L.trackDef("easy")).every((f) => !f), "EASY unchanged");
  for (const id of ["medium", "hard"]) {
    const tk = L.trackDef(id);
    const plan = L.filletPlan(tk);
    const segs = L.segments(tk.points);
    const cfg = L.TURN_FILLET[id];
    const special = new Set([tk.seg.tunnel, tk.seg.underwater, tk.seg.bridge].filter((x) => x >= 0));
    let rounded = 0;
    let sharp = 0;
    segs.forEach((s, i) => {
      const ang = L.turnAngle(segs, i);
      const feature = special.has(s.i) || special.has(segs[(i - 1 + segs.length) % segs.length].i);
      if (feature) assert.equal(plan[i], undefined, `${id}: feature turn ${i} kept`);
      if (ang >= cfg.minAngle && !feature) {
        sharp++;
        if (plan[i]) rounded++;
      }
      if (ang < cfg.minAngle) assert.equal(plan[i], undefined);
    });
    assert.ok(sharp > 0 && rounded === sharp, `${id}: ${rounded}/${sharp} problem turns rounded`);
  }
});

test("arcs: tangent to both legs, never reach a gate, keep away from other parts of the loop", () => {
  for (const id of ["medium", "hard"]) {
    const tk = L.trackDef(id);
    const segs = L.segments(tk.points);
    const n = segs.length;
    for (const f of L.filletPlan(tk)) {
      if (!f) continue;
      const sin = segs[(f.i - 1 + n) % n];
      const sout = segs[f.i];
      assert.ok(L.distToSegment(f.pts[0].x, f.pts[0].z, sin) < 0.05, "starts on the incoming leg");
      assert.ok(L.distToSegment(f.pts.at(-1).x, f.pts.at(-1).z, sout) < 0.1, "ends on the outgoing leg");
      const t = Math.hypot(f.pts[0].x - sout.a.x, f.pts[0].z - sout.a.z);
      assert.ok(t <= 0.4 * Math.min(sin.len, sout.len) + 0.01, "tangent length <= 40 % of the shorter leg (gates sit at the middles)");
      assert.ok(f.r <= L.TURN_FILLET[id].rMax && f.r >= L.TURN_FILLET[id].rMin);
      const near = new Set([(f.i - 2 + n) % n, (f.i - 1 + n) % n, f.i, (f.i + 1) % n]);
      for (const p of f.pts) for (const s of segs) if (!near.has(s.i)) assert.ok(L.distToSegment(p.x, p.z, s) >= 2 * tk.wallHalf + 2, `${id}: arc ${f.i} keeps its distance from segment ${s.i}`);
    }
  }
});

test("on the real map the arc is drivable road, and the difficulty gap stays", () => {
  for (const id of ["medium", "hard"]) {
    const tk = L.trackDef(id);
    for (const f of L.filletPlan(tk)) {
      if (!f) continue;
      for (const p of f.pts) assert.equal(M.trackCell(Math.floor(p.x), Math.floor(p.z), id), "road", `${id}: arc ${f.i} at ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
    }
  }
  assert.ok(L.trackDef("hard").roadHalf < L.trackDef("medium").roadHalf && L.trackDef("medium").roadHalf < L.trackDef("easy").roadHalf, "road widths keep the gap");
  assert.ok(L.TURN_FILLET.hard.rMax < L.TURN_FILLET.medium.rMax, "hard keeps tighter turns");
  assert.equal(CONFIG.iceboat.trackVersion, 3, "every island rebuilds once with the new turns");
});
