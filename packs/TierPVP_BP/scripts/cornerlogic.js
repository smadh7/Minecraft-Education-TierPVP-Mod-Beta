// =============================================================================
//  V2.8 lobby corners (pure, unit tested). Entities + holograms only: the
//  built lobby is never cleared or rebuilt for them.
//   - BRAINROT corner (SW garden): a rotating billboard of five ORIGINAL
//     absurd-creature pictures. Watch all five in the corner -> BRAINROT
//     title. Then knock on the log statue three times -> the TUNG TUNG TUNG
//     SAHUR companion (original log-critter design).
//   - TRUMP vs NETANYAHU corner (SE garden): two statues facing each other.
//     Tap one: BOTH follow you as a paired temporary duo for a few minutes
//     (lobby only, never stored). The tap counts as a vote on the sign.
//  All positions are relative to the lobby centre (floor = y 0).
// =============================================================================

export const BOARD_COUNT = 5;
export const BRAINROT_BOX = { x1: -44, x2: -24, z1: 24, z2: 44 };
export const DUO_BOX = { x1: 24, x2: 44, z1: 24, z2: 44 };

/**
 * Corner entities. kind "pet" = tpvp:pet variant (statue scale), "board" = tpvp:billboard.
 * face = the point it looks at.
 */
export const CORNER_ENTITIES = [
  { id: "board", kind: "board", x: -43.4, y: 1.2, z: 34.5, face: { x: 0, z: 34.5 } },
  { id: "sahur", kind: "pet", variant: 1, action: "sahur", x: -36.5, y: 1, z: 31.5, face: { x: -30, z: 24 }, name: "§6Log Statue\n§7knock knock knock" },
  { id: "lead_a", kind: "pet", variant: 2, action: "duo_a", x: 35.5, y: 1, z: 30.5, face: { x: 40.5, z: 30.5 }, name: "§6§lTRUMP" },
  { id: "lead_b", kind: "pet", variant: 3, action: "duo_b", x: 40.5, y: 1, z: 30.5, face: { x: 35.5, z: 30.5 }, name: "§9§lNETANYAHU" },
];

/** Is a lobby-relative position inside a corner box? */
export function inCorner(rel, box) {
  return rel.x >= box.x1 && rel.x <= box.x2 + 1 && rel.z >= box.z1 && rel.z <= box.z2 + 1;
}

/** Picture shown at tick t (rotates every `every` ticks). */
export function boardAt(t, every, n = BOARD_COUNT) {
  return Math.floor(Math.max(0, t) / Math.max(1, every)) % n;
}

/** Add the picture a viewer saw; true when all pictures have been seen. */
export function noteSeen(seen, idx, n = BOARD_COUNT) {
  if (Number.isInteger(idx) && idx >= 0 && idx < n && !seen.includes(idx)) seen.push(idx);
  return seen.length >= n;
}

/**
 * Knock on the log statue: keeps the knocks inside the window.
 * @returns {{knocks:number[], done:boolean}}
 */
export function knock(knocks, tick, windowTicks, need = 3) {
  const k = [...knocks.filter((t) => tick - t <= windowTicks), tick];
  return k.length >= need ? { knocks: [], done: true } : { knocks: k, done: false };
}

/** Vote tally text for the duo sign. */
export function duoLine(votes) {
  const a = Number.isInteger(votes?.a) ? votes.a : 0;
  const b = Number.isInteger(votes?.b) ? votes.b : 0;
  return `§6Team Trump §f${a} §8| §9Team Netanyahu §f${b}`;
}
