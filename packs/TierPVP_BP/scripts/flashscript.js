// =============================================================================
//  V2.4 Victory Flash timelines (pure data + geometry, unit tested).
//
//  A flash is a list of timed steps played by flash.js:
//    cam    free camera shot      {pos:[right, forward, up], from, look, ease}
//    p      particle burst        {id, at, off:[r,f,u], ring?, n?, dome?}
//    line   particle line         {id, from, to, n}
//    s      sound (everybody near){id, pitch}
//    fade   camera fade           {rgb:[r,g,b], in, hold, out} (seconds)
//    sub    subtitle text         {text}
//    actor  stand-in / victim op  {op: "face"|"back"|"lift"|"drop"|"shake"|"vanish"}
//    button temporary red button  {op: "place"|"press"|"remove"}
//  Points: "K" killer, "A" actor (victim or stand-in), "M" midpoint.
//  Frame: f = unit vector K -> A (flattened), r = right of f, u = up.
//
//  Everything is ORIGINAL: shapes, names and timings are made for TierPvP
//  (inspired by archetypes only - no copyrighted scenes, dialogue, models or
//  likenesses). Nothing here edits the world except the temporary button of
//  "OOH A BUTTON" (restored afterwards, also after a restart).
// =============================================================================
import { FLASHES } from "./cosmetics.js";

/** Particle ids used (all vanilla; the same ones V2.0-V2.3 already use). */
export const FLASH_PARTICLES = new Set([
  "minecraft:endrod",
  "minecraft:critical_hit_emitter",
  "minecraft:totem_particle",
  "minecraft:huge_explosion_emitter",
  "minecraft:sonic_explosion",
  "minecraft:knockback_roar_particle",
  "minecraft:wind_explosion_emitter",
  "minecraft:villager_happy",
  "minecraft:villager_angry",
  "minecraft:heart_particle",
  "minecraft:portal_reverse_particle",
  "minecraft:basic_portal_particle",
  "minecraft:sculk_soul_particle",
  "minecraft:blue_flame_particle",
  "minecraft:basic_flame_particle",
  "minecraft:lava_particle",
  "minecraft:redstone_wire_dust_particle",
]);

/** Sound ids used (vanilla Bedrock). */
export const FLASH_SOUNDS = new Set([
  "note.pling",
  "note.bass",
  "firework.launch",
  "firework.twinkle",
  "firework.blast",
  "firework.large_blast",
  "random.explode",
  "random.anvil_land",
  "random.orb",
  "random.levelup",
  "random.click",
  "random.pop",
  "random.glass",
  "mob.blaze.shoot",
  "mob.wither.shoot",
  "mob.wither.ambient",
  "mob.enderdragon.growl",
  "mob.villager.no",
  "item.trident.thunder",
  "ambient.weather.thunder",
  "beacon.activate",
  "portal.portal",
]);

const BLACK = [0, 0, 0];
const WHITE = [1, 1, 1];

/** @param {number} t @param {[number,number,number]} pos @param {object} [o] */
const cam = (t, pos, o = {}) => ({ t, k: "cam", pos, from: o.from ?? "M", look: o.look ?? "A", ease: o.ease ?? 0 });
const p = (t, id, at = "A", o = {}) => ({ t, k: "p", id, at, off: o.off ?? [0, 0, 1], ring: o.ring ?? 0, n: o.n ?? 1, dome: !!o.dome });
const line = (t, id, from, to, n = 12) => ({ t, k: "line", id, from, to, n });
const s = (t, id, pitch = 1) => ({ t, k: "s", id, pitch });
const fade = (t, rgb, i, h, o) => ({ t, k: "fade", rgb, in: i, hold: h, out: o });
const sub = (t, text) => ({ t, k: "sub", text });
const actor = (t, op) => ({ t, k: "actor", op });
const button = (t, op) => ({ t, k: "button", op });

/** @type {Record<string, () => any[]>} */
const SCRIPTS = {
  // Free for everyone: short and simple.
  spark: () => [
    fade(0, BLACK, 0.1, 0.05, 0.3),
    cam(0, [3.2, 0, 1.6]),
    cam(2, [2.4, 0.6, 0.6], { ease: 30 }),
    sub(4, "§eFinal Spark"),
    p(8, "minecraft:endrod", "A", { ring: 1.2, n: 14, off: [0, 0, 0.2] }),
    s(10, "note.pling", 1.2),
    p(18, "minecraft:endrod", "A", { ring: 0.8, n: 10, off: [0, 0, 1.2] }),
    s(20, "note.pling", 1.6),
    line(26, "minecraft:endrod", "A", "A+up8", 16),
    s(26, "firework.launch", 1),
    p(36, "minecraft:totem_particle", "A", { off: [0, 0, 8] }),
    s(36, "firework.twinkle", 1),
    p(38, "minecraft:critical_hit_emitter", "A"),
    fade(44, BLACK, 0.15, 0.05, 0.3),
  ],

  // THE ONE WHO LEFT IT ALL BEHIND
  blitz: () => {
    /** @type {any[]} */
    const out = [fade(0, BLACK, 0.05, 0.05, 0.2), cam(0, [4, -1, 1.2], { look: "A" }), sub(2, "§4Afterimage Blitz")];
    for (let i = 0; i < 6; i++) {
      const t = 6 + i * 6;
      const a = (i / 6) * Math.PI * 2;
      const off = [Math.cos(a) * 2.2, Math.sin(a) * 2.2, 1];
      out.push(p(t, "minecraft:portal_reverse_particle", "A", { off: /** @type {any} */ (off) }));
      out.push(line(t, "minecraft:endrod", `A@${off.map((v) => v.toFixed(2)).join(",")}`, "A", 6));
      out.push(p(t + 1, "minecraft:critical_hit_emitter", "A"));
      out.push(s(t, "mob.blaze.shoot", 1.6 + i * 0.08));
      if (i % 2 === 0) out.push(cam(t, [Math.cos(a + 1) * 3.4, Math.sin(a + 1) * 3.4, 1.4], { from: "A", look: "A", ease: 5 }));
    }
    out.push(actor(44, "lift"), p(46, "minecraft:sonic_explosion", "A"), s(46, "random.explode", 1.4), cam(46, [2.8, -2.2, 2.6], { from: "A", ease: 8 }));
    out.push(fade(54, BLACK, 0.15, 0.05, 0.3));
    return out;
  },
  clash: () => [
    fade(0, BLACK, 0.1, 0.05, 0.3),
    cam(0, [0.9, -1.6, 0.6], { from: "K", look: "A" }),
    sub(2, "§4Severing Clash"),
    p(4, "minecraft:sculk_soul_particle", "A", { ring: 2.6, n: 16, off: [0, 0, 0.4] }),
    s(4, "mob.wither.ambient", 0.6),
    p(10, "minecraft:sculk_soul_particle", "A", { ring: 2.2, n: 16, off: [0, 0, 1.6] }),
    p(16, "minecraft:sculk_soul_particle", "A", { ring: 1.8, n: 16, off: [0, 0, 2.8] }),
    s(16, "mob.wither.ambient", 0.5),
    p(22, "minecraft:sculk_soul_particle", "A", { ring: 1.2, n: 12, off: [0, 0, 4] }),
    cam(26, [4.2, 0, 1.4], { ease: 6 }),
    line(32, "minecraft:endrod", "K", "A", 18),
    s(32, "random.anvil_land", 1.6),
    s(33, "mob.wither.shoot", 1.2),
    fade(36, WHITE, 0, 0.05, 0.15),
    p(36, "minecraft:sonic_explosion", "M"),
    p(37, "minecraft:critical_hit_emitter", "A"),
    p(44, "minecraft:knockback_roar_particle", "A"),
    s(44, "random.explode", 0.9),
    actor(44, "back"),
    cam(46, [2.2, 1.4, 2.4], { from: "A", ease: 10 }),
    fade(58, BLACK, 0.15, 0.05, 0.3),
  ],
  domain: () => [
    fade(0, BLACK, 0.1, 0.05, 0.3),
    cam(0, [5.5, 0, 3], { look: "M" }),
    sub(2, "§4Domain Breaker"),
    p(6, "minecraft:portal_reverse_particle", "M", { dome: true, ring: 5, n: 28 }),
    s(6, "mob.enderdragon.growl", 0.5),
    p(14, "minecraft:portal_reverse_particle", "M", { dome: true, ring: 4, n: 28 }),
    cam(14, [3.6, 0, 1.6], { look: "M", ease: 8 }),
    p(22, "minecraft:portal_reverse_particle", "M", { dome: true, ring: 3.2, n: 28 }),
    s(22, "portal.portal", 0.6),
    fade(28, BLACK, 0.2, 0.3, 0.1),
    cam(34, [0.6, -1.2, 1.7], { from: "K", look: "A" }),
    p(38, "minecraft:huge_explosion_emitter", "M"),
    p(38, "minecraft:endrod", "M", { dome: true, ring: 3.4, n: 32 }),
    s(38, "random.glass", 0.7),
    s(39, "random.explode", 1.2),
    p(42, "minecraft:critical_hit_emitter", "A"),
    actor(42, "lift"),
    cam(44, [4.6, 0, 2.8], { look: "A", ease: 12 }),
    fade(62, BLACK, 0.15, 0.05, 0.3),
  ],

  // CLOCKED OUT
  ratio: () => [
    fade(0, BLACK, 0.1, 0.05, 0.3),
    cam(0, [0.7, -1.8, 1.0], { from: "K", look: "A" }),
    sub(2, "§eRATIO TECHNIQUE"),
    actor(4, "back"),
    actor(8, "back"),
    s(8, "random.orb", 0.6),
    line(14, "minecraft:endrod", "K", "A", 16),
    s(14, "mob.blaze.shoot", 2),
    cam(14, [1.6, -1.0, 1.4], { from: "A", look: "A", ease: 2 }),
    line(20, "minecraft:redstone_wire_dust_particle", "A@-0.6,0,1.1", "A@0.6,0,1.1", 10),
    p(22, "minecraft:critical_hit_emitter", "A", { off: [0.24, 0, 1.1] }),
    sub(22, "§e§l7 : 3"),
    s(22, "note.pling", 2),
    fade(32, WHITE, 0, 0.05, 0.12),
    p(32, "minecraft:sonic_explosion", "A", { off: [0.24, 0, 1.1] }),
    s(32, "random.anvil_land", 1.2),
    s(33, "random.explode", 1.3),
    p(34, "minecraft:lava_particle", "A", { ring: 1.4, n: 14, off: [0, 0, 1] }),
    actor(36, "lift"),
    cam(38, [3.2, 0.8, 2.2], { from: "A", ease: 10 }),
    fade(54, BLACK, 0.15, 0.05, 0.3),
  ],
  collapse: () => {
    /** @type {any[]} */
    const out = [
      fade(0, BLACK, 0.1, 0.05, 0.3),
      cam(0, [2.8, -1, 4.5], { look: "A" }),
      sub(2, "§eCOLLAPSE"),
      p(8, "minecraft:basic_flame_particle", "K", { ring: 0.6, n: 8, off: [0, 0, 2.2] }),
      s(8, "beacon.activate", 0.7),
      line(16, "minecraft:endrod", "K+up3", "A", 12),
      p(20, "minecraft:huge_explosion_emitter", "A", { off: [0, 0, 0] }),
      s(20, "random.explode", 0.6),
      s(20, "ambient.weather.thunder", 1.4),
      actor(20, "drop"),
    ];
    // crater rings + a camera shake (several tiny offsets)
    [1, 2, 3, 4].forEach((r, i) => out.push(p(21 + i * 2, "minecraft:knockback_roar_particle", "A", { ring: r, n: 6 + r * 4, off: [0, 0, 0.1] })));
    [0.3, -0.25, 0.2, -0.15, 0.1].forEach((d, i) => out.push(cam(21 + i * 2, [2.8 + d, -1, 4.5 - d], { look: "A" })));
    out.push(p(32, "minecraft:wind_explosion_emitter", "A"), cam(34, [4, 1.5, 1.2], { look: "A", ease: 12 }), fade(52, BLACK, 0.15, 0.05, 0.3));
    return out;
  },
  four_black: () => {
    /** @type {any[]} */
    const out = [fade(0, BLACK, 0.1, 0.05, 0.3), cam(0, [3.4, -0.5, 1.4], { look: "A" }), sub(2, "§0§l■ §r§7FOUR BLACK FLASHES")];
    const looks = [
      ["minecraft:redstone_wire_dust_particle", [2.2, -1.2, 1.2]],
      ["minecraft:sculk_soul_particle", [-2.4, 0.4, 1.6]],
      ["minecraft:blue_flame_particle", [0.8, 2.6, 2.2]],
      ["minecraft:sonic_explosion", [3.6, 0, 3]],
    ];
    looks.forEach(([id, pos], i) => {
      const t = 12 + i * 14;
      out.push(fade(t, BLACK, 0, 0.1, 0.1));
      out.push(cam(t + 2, /** @type {any} */ (pos), { from: "A", look: "A" }));
      out.push(p(t + 3, "minecraft:critical_hit_emitter", "A"));
      out.push(p(t + 3, /** @type {string} */ (id), "A", { ring: i === 3 ? 0 : 1 + i * 0.3, n: 12, off: [0, 0, 1] }));
      out.push(s(t + 3, "random.anvil_land", 0.5 + i * 0.25));
      out.push(sub(t + 3, `§0§l■ §r§7BLACK FLASH §f×${i + 1}`));
      if (i === 3) out.push(p(t + 4, "minecraft:huge_explosion_emitter", "A"), s(t + 4, "ambient.weather.thunder", 1.2), actor(t + 4, "lift"));
    });
    out.push(fade(72, BLACK, 0.15, 0.05, 0.3));
    return out;
  },

  // REDACTED
  button: () => [
    fade(0, BLACK, 0.1, 0.05, 0.3),
    cam(0, [3.6, 0, 1.4], { look: "M" }),
    button(6, "place"),
    s(6, "random.pop", 0.8),
    p(7, "minecraft:villager_happy", "M", { off: [0, 0, 0.3] }),
    sub(8, "§c?"),
    cam(12, [1.2, -0.3, 1.0], { look: "M", ease: 6 }),
    button(22, "press"),
    s(22, "random.click", 1),
    sub(22, "§c§lOOH A BUTTON"),
    cam(28, [1.8, 0.6, 1.4], { from: "A", look: "A", ease: 4 }),
    actor(30, "face"),
    actor(32, "shake"),
    s(32, "mob.villager.no", 1),
    actor(36, "shake"),
    actor(40, "shake"),
    s(40, "mob.villager.no", 1.1),
    actor(44, "shake"),
    p(48, "minecraft:totem_particle", "A"),
    p(48, "minecraft:villager_happy", "A", { ring: 1, n: 10, off: [0, 0, 1] }),
    p(49, "minecraft:heart_particle", "A", { off: [0, 0, 1.6] }),
    s(48, "firework.blast", 1.2),
    s(50, "firework.twinkle", 1),
    actor(50, "vanish"),
    button(58, "remove"),
    fade(60, BLACK, 0.15, 0.05, 0.3),
  ],
};

/** Steps of a flash, sorted by time (undefined = unknown flash). */
export function flashTimeline(id) {
  const make = SCRIPTS[id];
  if (!make || !FLASHES[id]) return undefined;
  return make().sort((a, b) => a.t - b.t);
}

/** Length in ticks (from cosmetics.js; the timeline must fit inside it). */
export function flashTicks(id) {
  return FLASHES[id]?.ticks ?? 0;
}

// -----------------------------------------------------------------------------
//  Geometry
// -----------------------------------------------------------------------------
/**
 * Frame of a flash: where the actor stands and the K->A axis.
 * The actor uses the victim's death spot when it is a sensible distance
 * away (2-8 blocks, at most 3 up/down), otherwise a spot 3.5 blocks in
 * front of the killer - so bow kills or void deaths still look right.
 * @param {{x:number,y:number,z:number}} K killer feet
 * @param {{x:number,y:number,z:number}|undefined} where victim death spot
 * @param {number} yawDeg killer view yaw (degrees, Minecraft convention)
 */
export function flashFrame(K, where, yawDeg = 0) {
  let A;
  if (where) {
    const dx = where.x - K.x;
    const dz = where.z - K.z;
    const d = Math.hypot(dx, dz);
    if (d >= 2 && d <= 8 && Math.abs(where.y - K.y) <= 3) A = { x: where.x, y: where.y, z: where.z };
  }
  if (!A) {
    const yaw = (yawDeg * Math.PI) / 180;
    A = { x: K.x - Math.sin(yaw) * 3.5, y: K.y, z: K.z + Math.cos(yaw) * 3.5 };
  }
  let fx = A.x - K.x;
  let fz = A.z - K.z;
  const len = Math.hypot(fx, fz) || 1;
  fx /= len;
  fz /= len;
  const f = { x: fx, z: fz };
  const r = { x: -fz, z: fx };
  const M = { x: (K.x + A.x) / 2, y: (K.y + A.y) / 2, z: (K.z + A.z) / 2 };
  return { K: { x: K.x, y: K.y, z: K.z }, A, M, f, r };
}

/** Frame offset [right, forward, up] from a base point. */
export function at(frame, base, off = [0, 0, 0]) {
  const b = frame[base] ?? frame.A;
  return { x: b.x + frame.r.x * off[0] + frame.f.x * off[1], y: b.y + off[2], z: b.z + frame.r.z * off[0] + frame.f.z * off[1] };
}

/** Resolve "K", "A", "M", "A+up8", "A@r,f,u" to a point. */
export function point(frame, ref) {
  const m = /^([KAM])(?:\+up([\d.]+)|@(-?[\d.]+),(-?[\d.]+),(-?[\d.]+))?$/.exec(ref);
  if (!m) return frame.A;
  if (m[2]) return at(frame, m[1], [0, 0, Number(m[2])]);
  if (m[3] !== undefined) return at(frame, m[1], [Number(m[3]), Number(m[4]), Number(m[5])]);
  return at(frame, m[1], [0, 0, 1]); // chest height
}

/** Points of a particle step (single, ring or dome). */
export function particlePoints(frame, step) {
  const c = at(frame, step.at, step.off);
  if (step.dome) {
    const out = [];
    const rows = 4;
    const per = Math.max(4, Math.round(step.n / rows));
    for (let i = 0; i < rows; i++) {
      const phi = (i / rows) * (Math.PI / 2);
      const rr = Math.cos(phi) * step.ring;
      const y = Math.sin(phi) * step.ring;
      for (let j = 0; j < per; j++) {
        const a = (j / per) * Math.PI * 2 + i * 0.4;
        out.push({ x: c.x + Math.cos(a) * rr, y: c.y + y, z: c.z + Math.sin(a) * rr });
      }
    }
    out.push({ x: c.x, y: c.y + step.ring, z: c.z });
    return out;
  }
  if (step.ring > 0) {
    const out = [];
    for (let j = 0; j < step.n; j++) {
      const a = (j / step.n) * Math.PI * 2;
      out.push({ x: c.x + Math.cos(a) * step.ring, y: c.y, z: c.z + Math.sin(a) * step.ring });
    }
    return out;
  }
  return [c];
}

/** Points of a line step. */
export function linePoints(frame, step) {
  const a = point(frame, step.from);
  const b = point(frame, step.to);
  const out = [];
  for (let i = 0; i <= step.n; i++) {
    const k = i / step.n;
    out.push({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k });
  }
  return out;
}

/** Camera location + facing point of a cam step. */
export function cameraShot(frame, step) {
  const look = at(frame, step.look, [0, 0, step.look === "M" ? 1 : 1.2]);
  return { location: at(frame, step.from, step.pos), facingLocation: look };
}

/** Where the "OOH A BUTTON" button goes: the block cell between K and A. */
export function buttonCell(frame) {
  const c = at(frame, "M", [0.8, 0, 0]);
  return { x: Math.floor(c.x), y: Math.floor(frame.K.y), z: Math.floor(c.z) };
}

// -----------------------------------------------------------------------------
//  Trigger rules (pure)
// -----------------------------------------------------------------------------
/**
 * May a pending flash start now?
 * @param {{pending:any, tick:number, busyPlayers:Set<string>, busyArenas:Map<string,number>, perArena:number,
 *   killer:{id:string, arenaId?:string, alive:boolean}}} c
 * @returns {string} "" = yes, else the reason
 */
export function flashBlockReason(c) {
  const pd = c.pending;
  if (!pd) return "no recent kill";
  if (c.tick > pd.until) return "too late";
  if (!c.killer.alive) return "dead";
  if (c.killer.arenaId !== pd.arenaId) return "left the arena";
  if (c.busyPlayers.has(c.killer.id)) return "already playing";
  if (pd.victimId && c.busyPlayers.has(pd.victimId)) return "victim busy";
  if ((c.busyArenas.get(pd.arenaId) ?? 0) >= c.perArena) return "another flash is playing here";
  return "";
}
