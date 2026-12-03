// V2.11 Ice Boat: wider turns, measured on the REAL generated cell map.
import { test } from "node:test";
import assert from "node:assert/strict";
const L = await import("../packs/TierPVP_BP/scripts/iceboatlogic.js");
const M = await import("../packs/TierPVP_BP/scripts/iceboatmap.js");
const { CONFIG } = await import("../packs/TierPVP_BP/scripts/config.js");

const A = M.ICE_AREA;
function roadMap(id) {
  const road = new Set();
  for (let z = A.z1; z <= A.z2; z++) for (let x = A.x1; x <= A.x2; x++) if (M.trackCell(x, z, id) === "road") road.add(`${x},${z}`);
  return road;
}
/** Narrowest road width (cells) across each corner, measured perpendicular to the bisector. */
function cornerWidth(id, road, i) {
  const S = L.segments(L.trackDef(id).points);
  const n = S.length;
  const a = S[(i - 1 + n) % n].d;
  const b = S[i].d;
  let nx = a.x + b.x;
  let nz = a.z + b.z;
  const len = Math.hypot(nx, nz) || 1;
  [nx, nz] = [-nz / len, nx / len]; // across the road at the corner
  const w = S[i].a;
  let k = 0;
  for (let t = -20; t <= 20; t += 0.25) if (road.has(`${Math.floor(w.x + nx * t)},${Math.floor(w.z + nz * t)}`)) k++;
  return k / 4;
}

test("every track's turns are substantially wider; straights, start / finish and the route unchanged", () => {
  for (const id of L.TRACK_IDS) {
    const tk = L.trackDef(id);
    const plan = L.trackPlan(id);
    const sharp = plan.filter((c) => c.angle >= 40);
    for (const c of sharp) assert.ok(c.e >= 1.5, `${id}: ${c.angle}° corner +${c.e}`);
    assert.ok(plan.filter((c) => c.angle >= 20).every((c) => c.e >= 1), `${id}: every real bend widened`);
    const road = roadMap(id);
    // the straight at the start / finish keeps its width (no bonus at gate 0)
    const S = L.segments(tk.points);
    assert.equal(L.cornerBonus(S[0].mid.x, S[0].mid.z, plan), 0, `${id}: start / finish straight unchanged`);
    // measured on the map: the tightest corners gained at least 2 blocks of width
    const widest = Math.max(...plan.map((c) => c.e));
    assert.ok(widest >= 2, id);
    let gained = 0;
    for (let i = 0; i < S.length; i++) if (plan[i].e >= 2) gained += cornerWidth(id, road, i) >= 2 * tk.roadHalf + 2 ? 1 : 0;
    assert.ok(gained >= plan.filter((c) => c.e >= 2).length * 0.8, `${id}: ${gained} wide corners measured`);
    // same route: points are untouched
    assert.equal(tk.points, id === "medium" ? L.TRACK_POINTS : id === "easy" ? L.EASY_POINTS : L.HARD_POINTS);
  }
  assert.ok(CONFIG.iceboat.trackVersion >= 2, "islands rebuild once with the new geometry"); // V2.12: 3
  assert.deepEqual(L.TRACK_IDS.map((id) => L.trackDef(id).boardKey), ["iceboatpb_easy", "iceboatpb", "iceboatpb_hard"], "records stay where they were");
});

test("no corner cutting / checkpoint skipping: every gate cuts the road graph (flood fill on the real map)", () => {
  for (const id of L.TRACK_IDS) {
    const tk = L.trackDef(id);
    const S = L.segments(tk.points);
    const gh = L.gateHalves(S, tk.gateHalf, tk.roadHalf, L.trackPlan(id));
    const road = roadMap(id);
    for (const s of S) {
      // the gate's crossing line, widened to a 2-cell band so diagonal steps can't slip through
      const onGate = (x, z) => {
        const g = L.gateSide(s, x + 0.5, z + 0.5);
        return Math.abs(g.along) <= 1.0 && g.lateral <= gh[s.i];
      };
      // every road cell on the gate's line is inside the gate's width
      for (const k of road) {
        const [x, z] = k.split(",").map(Number);
        const g = L.gateSide(s, x + 0.5, z + 0.5);
        if (Math.abs(g.along) <= 0.5 && M.nearestSeg(x + 0.5, z + 0.5, id).seg === s.i) assert.ok(g.lateral <= gh[s.i], `${id}: gate ${s.i} spans the road (${g.lateral.toFixed(1)} > ${gh[s.i]})`);
      }
      const startCell = `${Math.floor(s.mid.x - s.d.x * 3)},${Math.floor(s.mid.z - s.d.z * 3)}`;
      const goal = `${Math.floor(s.mid.x + s.d.x * 3)},${Math.floor(s.mid.z + s.d.z * 3)}`;
      assert.ok(road.has(startCell) && road.has(goal), `${id}: gate ${s.i} probe cells on the road`);
      // flood fill the road without the gate band: the cell just behind the gate may only reach the
      // cell just past it the long way round the loop - i.e. not within the local area of this gate
      const seen = new Set([startCell]);
      const q = [startCell];
      let reachedLocally = false;
      while (q.length) {
        const k = q.pop();
        const [x, z] = k.split(",").map(Number);
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nk = `${x + dx},${z + dz}`;
          if (seen.has(nk) || !road.has(nk) || onGate(x + dx, z + dz)) continue;
          // stay near this gate (the loop's way round is far away): a local path = a bypass
          if (Math.hypot(x + dx - s.mid.x, z + dz - s.mid.z) > Math.max(25, s.len / 2 + 14)) continue;
          if (nk === goal) reachedLocally = true;
          seen.add(nk);
          q.push(nk);
        }
      }
      assert.equal(reachedLocally, false, `${id}: gate ${s.i} can be bypassed locally`);
    }
  }
});

test("walls stay closed: no road cell touches a road cell of a non-adjacent part of the loop", () => {
  for (const id of L.TRACK_IDS) {
    const S = L.segments(L.trackDef(id).points);
    const n = S.length;
    const road = roadMap(id);
    for (const k of road) {
      const [x, z] = k.split(",").map(Number);
      const a = M.nearestSeg(x + 0.5, z + 0.5, id).seg;
      for (const [dx, dz] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
        if (!road.has(`${x + dx},${z + dz}`)) continue;
        const b = M.nearestSeg(x + dx + 0.5, z + dz + 0.5, id).seg;
        const gap = Math.min(Math.abs(a - b), n - Math.abs(a - b));
        assert.ok(gap <= 2, `${id}: road ${x},${z} (seg ${a}) touches seg ${b}`);
      }
      // every road cell is ringed by track (road or wall), never open to the void
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) assert.ok(M.trackCell(x + dx, z + dz, id), `${id}: road ${x},${z} open to the void`);
    }
  }
});

test("gates: a racer driving the widened corner line still counts every checkpoint, laps complete", () => {
  for (const id of L.TRACK_IDS) {
    const tk = L.trackDef(id);
    const S = L.segments(tk.points);
    const gh = L.gateHalves(S, tk.gateHalf, tk.roadHalf, L.trackPlan(id));
    // drive the loop offset towards the outside of every corner (the wide line), 2 laps
    let ok = 0;
    for (const s of S) {
      const perp = { x: -s.d.z, z: s.d.x };
      const off = Math.min(gh[s.i] - 0.5, tk.roadHalf + L.cornerBonus(s.mid.x, s.mid.z, L.trackPlan(id)) - 0.5);
      for (const side of [-1, 1]) {
        const p = { x: s.mid.x - s.d.x + perp.x * off * side, z: s.mid.z - s.d.z + perp.z * off * side };
        const q = { x: s.mid.x + s.d.x + perp.x * off * side, z: s.mid.z + s.d.z + perp.z * off * side };
        assert.ok(L.crossed(s, p, q, gh), `${id}: gate ${s.i} counted at the road edge (${side})`);
        ok++;
      }
    }
    assert.equal(ok, S.length * 2);
    assert.equal(L.crossed(S[1], { x: S[1].mid.x - S[1].d.x, z: S[1].mid.z - S[1].d.z }, { x: S[1].mid.x + S[1].d.x, z: S[1].mid.z + S[1].d.z }, tk.gateHalf), true, "a plain number still works");
  }
});
