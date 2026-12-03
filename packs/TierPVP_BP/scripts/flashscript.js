// =============================================================================
//  V2.4 Victory Flash timelines (pure data + geometry, unit tested).
//
//  A flash is a list of timed steps played by flash.js:
//    cam    free camera shot      {pos:[right, forward, up], from, look, ease}
//    p      particle burst        {id, at, off:[r,f,u], ring?, n?, dome?, rgb?, rainbow?}
//    burst  V2.4.1 colour burst   {at, off, r, n, ids[], palette[]} (confetti: every direction)
//    line   particle line         {id, from, to, n}
//    s      sound (everybody near){id, pitch}
//    fade   camera fade           {rgb:[r,g,b], in, hold, out} (seconds)
//    sub    subtitle text         {text}
//    actor  stand-in / victim op  {op} - V2.4.1 staged reactions (one teleport
//           per tick): face, back, stepback, dodge, dodgeL, knock, launch,
//           lift, land, drop, stagger, spin, shake, surprised, lookup, vanish
//    killer V2.4.1 killer moves   {op: dash|glide|hop|face|pose|home, to, look, dur, h, trail}
//    button temporary red button  {op: "place"|"press"|"remove"}
//    anim   V2.6 limb animation   {who: "k"|"a", name} (flashanims.js, stable
//           Entity.playAnimation; the staged moves above still run)
//    train  V2.8 passing train    {lane, u, from, to, cars, gap, dur} (TRAIN CHOKE;
//           temporary tpvp:train_car props, removed at the end / by the sweep)
//    cam.sky V2.8 low-angle shot against the sky (frameShot + skyframe.js fog)
//  Points: "K" killer start, "A" actor start, "M" midpoint; V2.4.1 lower
//  case "k" / "a" = where the killer / actor is NOW (they move). Forms:
//  "A" (chest height), "A+up8", "A@r,f,u" (offset in the frame).
//  Frame: f = unit vector K -> A (flattened), r = right of f, u = up.
//
//  Everything is ORIGINAL: shapes, names and timings are made for TierPvP
//  (inspired by archetypes only - no copyrighted scenes, dialogue, models or
//  likenesses). Nothing here edits the world except the temporary button of
//  "OOH A BUTTON" (restored afterwards, also after a restart). The killer is
//  always put back on the exact spot (and rotation) they started from.
// =============================================================================
import { FLASHES } from "./cosmetics.js";

/** Particle ids used (all vanilla; checked by tools/validate.mjs against tools/vanilla-particles.txt). */
export const FLASH_PARTICLES = new Set([
  "tpvp:rubble", // V2.11 resource-pack particle (block-like debris, client-side, no entities)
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
  // V2.4.1 (coloured via the molang variable "variable.color")
  "minecraft:colored_flame_particle",
  "minecraft:sparkler_emitter",
  "minecraft:mobspell_emitter",
  "minecraft:falling_dust",
  "minecraft:glow_particle",
  "minecraft:note_particle",
  "minecraft:electric_spark_particle",
  "minecraft:magic_critical_hit_emitter",
  "minecraft:white_smoke_particle",
]);

/** Particles that read an RGBA colour (the rest read RGB). */
export const RGBA_PARTICLES = new Set(["minecraft:sparkler_emitter", "minecraft:mobspell_emitter"]);
/** Particles that need "variable.direction" (they fly that way). */
export const DIRECTED_PARTICLES = new Set(["minecraft:glow_particle", "minecraft:electric_spark_particle"]);
/** Particles that need a colour to be visible at all. */
export const COLOR_PARTICLES = new Set([
  "minecraft:colored_flame_particle",
  "minecraft:sparkler_emitter",
  "minecraft:mobspell_emitter",
  "minecraft:falling_dust",
  "minecraft:glow_particle",
]);

/** Sound ids used (vanilla Bedrock; checked by tools/validate.mjs against tools/vanilla-sounds.txt). */
export const FLASH_SOUNDS = new Set([
  // V2.12 JESUS
  "game.player.hurt",
  "mob.slime.big",
  "random.hurt",
  "note.chime",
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
  // V2.4.1
  "note.bit",
  "note.bell",
  "note.xylophone",
  "note.cow_bell",
  "random.toast",
  "mob.chicken.plop",
  "mob.villager.haggle",
  "item.trident.throw",
  "item.trident.riptide_1",
  "mob.phantom.swoop",
  "block.bell.hit",
  "armor.equip_netherite",
  "mob.warden.sonic_charge",
  "mob.shulker.teleport",
  "mob.irongolem.hit",
  "wind_charge.burst",
  "random.totem",
  // V2.8 TRAIN CHOKE
  "minecart.base",
  "note.didgeridoo",
  "random.anvil_use",
  "block.grindstone.use",
  "mob.irongolem.crack",
]);

/** V2.8: the train car prop of TRAIN CHOKE (BP entities/train_car.json, model from tools/gen-pets.mjs). */
export const TRAIN_TYPE = "tpvp:train_car";

const BLACK = [0, 0, 0];
const WHITE = [1, 1, 1];
/** Confetti palette. */
export const RAINBOW = [
  [1, 0.2, 0.25],
  [1, 0.6, 0.1],
  [1, 0.95, 0.2],
  [0.3, 1, 0.35],
  [0.2, 0.75, 1],
  [0.6, 0.35, 1],
  [1, 0.45, 0.85],
];

/** @param {number} t @param {[number,number,number]} pos @param {object} [o] */
const cam = (t, pos, o = {}) => ({ t, k: "cam", pos, from: o.from ?? "M", look: o.look ?? "A", ease: o.ease ?? 0, ...(o.sky ? { sky: true } : {}), ...(o.who ? { who: o.who } : {}) });
const p = (t, id, at = "A", o = {}) => ({ t, k: "p", id, at, off: o.off ?? [0, 0, 1], ring: o.ring ?? 0, n: o.n ?? 1, dome: !!o.dome, ...(o.rgb ? { rgb: o.rgb } : {}), ...(o.rainbow ? { rainbow: true } : {}) });
const line = (t, id, from, to, n = 12) => ({ t, k: "line", id, from, to, n });
const s = (t, id, pitch = 1) => ({ t, k: "s", id, pitch });
const fade = (t, rgb, i, h, o) => ({ t, k: "fade", rgb, in: i, hold: h, out: o });
const sub = (t, text) => ({ t, k: "sub", text });
const actor = (t, op) => ({ t, k: "actor", op });
const button = (t, op) => ({ t, k: "button", op });
/** V2.6 limb animation on the killer ("k") or the actor ("a"). */
const anim = (t, who, name) => ({ t, k: "anim", who, name });
/** Killer move. to: where (feet), look: what to face (default: the actor). */
const killer = (t, op, o = {}) => ({ t, k: "killer", op, to: o.to, look: o.look, dur: o.dur ?? 1, h: o.h ?? 0, trail: o.trail });
/** Colour burst in every direction (confetti / sparks). */
/**
 * V2.8 train: `cars` cars rush along the frame's right axis, `lane` blocks
 * behind the actor (f) at height `u`, from r = `from` to r = `to` in `dur` ticks.
 */
const train = (t, o = {}) => ({ t, k: "train", lane: o.lane ?? 1.6, u: o.u ?? 0, from: o.from ?? -40, to: o.to ?? 40, cars: o.cars ?? 6, gap: o.gap ?? 7.4, dur: o.dur ?? 40 });
const burst = (t, at, o = {}) => ({ t, k: "burst", at, off: o.off ?? [0, 0, 1.2], r: o.r ?? 1.5, n: o.n ?? 36, ids: o.ids ?? ["minecraft:sparkler_emitter"], palette: o.palette ?? RAINBOW });

/** @type {Record<string, () => any[]>} */
const SCRIPTS = {
  // V2.8 TRAIN CHOKE (original staging of a "superhuman vs. passing train"
  // archetype - no copyrighted scene, dialogue or likeness).
  train_choke: () => {
    // V2.12 re-paced (90 -> 112 ticks): a slow, readable build-up - grab,
    // lift, hold, the glare of the oncoming headlight (4 calm cuts of 3-8
    // ticks instead of 4-tick flicker) - then the REAL 3D train passes for
    // 48 ticks with fewer cars / sparks (less clutter), a clear hurl, one
    // explosion as the impact, and a quiet ending on the killer.
    /** @type {any[]} */
    const out = [
      fade(0, BLACK, 0.1, 0.05, 0.3),
      cam(0, [4.2, -1.5, 1.2], { look: "A" }),
      sub(2, "§4§lTRAIN CHOKE"),
      actor(4, "face"),
      killer(6, "dash", { to: "a@0,-0.9,0", trail: "minecraft:white_smoke_particle" }),
      s(6, "mob.irongolem.hit", 0.7),
      p(8, "minecraft:critical_hit_emitter", "a@0,0,1.5"),
      actor(8, "lift"),
      killer(12, "glide", { to: "a@-0.3,-1,0", dur: 10 }),
      s(12, "note.didgeridoo", 0.5),
      cam(16, [2.6, 0.2, 0.2], { from: "A", look: "A@0,0,1.8", ease: 16, sky: true }),
      s(22, "note.didgeridoo", 0.5),
      sub(28, "§7*distant horn*"),
      s(28, "note.didgeridoo", 0.4),
      // The train arrives behind the victim.
      train(38, { lane: 1.6, from: -46, to: 40, cars: 5, dur: 48 }),
      s(38, "minecart.base", 0.8),
      cam(40, [-6, 1.2, 0.4], { from: "A", look: "A@0,1.6,1.6", ease: 16, sky: true }),
    ];
    // Grinding against the cars: sparks + grinding every 6 ticks (V2.11: every 4).
    for (let t = 46; t <= 76; t += 6) {
      out.push(p(t, "minecraft:lava_particle", "a@0,0.9,1.4", { ring: 0.35, n: 3 }));
      out.push(p(t, "minecraft:critical_hit_emitter", "a@0,0.8,1.5"));
      out.push(s(t, t % 12 === 10 ? "block.grindstone.use" : "random.anvil_use", 1.4 + ((t / 6) % 3) * 0.1));
      if (t % 12 === 4) out.push(actor(t, "shake"));
    }
    out.push(
      s(50, "note.didgeridoo", 0.6),
      cam(52, [1.8, -1.2, 0.8], { from: "A", look: "A@0,0,1.6", ease: 14 }),
      cam(66, [0, -5, 2.4], { from: "A", look: "A@0,0,1.2", ease: 12, sky: true }),
      // The hurl.
      s(81, "mob.irongolem.crack", 0.8),
      actor(84, "launch"),
      p(84, "minecraft:knockback_roar_particle", "a"),
      s(84, "wind_charge.burst", 0.7),
      line(84, "minecraft:white_smoke_particle", "a", "a+up6", 12),
      cam(86, [3.8, -2.6, 2.2], { from: "A", look: "a+up3", ease: 8, sky: true }),
      actor(92, "land"),
      p(94, "minecraft:huge_explosion_emitter", "a@0,0,0.2"),
      s(94, "random.explode", 1.1),
      killer(96, "pose", { look: "a" }),
      cam(98, [2.2, -0.8, 1.4], { from: "K", look: "K@0,0,1.4", ease: 12 }),
    );
    return out;
  },
  // V2.12 JESUS (LT2): an original parody of the "I send you to Jesus"
  // slipper meme, told from the VICTIM's eyes. Shots with who:"v" go to the
  // victim only (a first-person-style camera at their face), who:"k" to the
  // killer only (a normal third-person view) - the killer never gets the
  // victim's view. The flying figure is layered 2D art (flashfx.js), lit by
  // a few real particles high above the victim.
  jesus: () => {
    /** @type {any[]} */
    const out = [
      fade(0, BLACK, 0.1, 0.05, 0.3),
      cam(0, [0, -0.35, 1.58], { from: "A", look: "K@0,0,1.5", who: "v" }),
      cam(0, [3.0, 0, 1.5], { look: "A", who: "k" }),
      sub(2, "§6§lI SEND YOU TO JESUS"),
      actor(3, "face"),
      killer(3, "glide", { to: "A@0,-1.3,0", dur: 6 }),
      // Two quick impacts...
      s(5, "mob.irongolem.hit", 1.3),
      p(5, "minecraft:critical_hit_emitter", "a@0,0,1.5"),
      s(12, "game.player.hurt", 0.9),
      p(12, "minecraft:critical_hit_emitter", "a@0,0,1.6"),
      actor(12, "shake"),
      // ...the wind-up (slow, readable)...
      cam(16, [0, -0.6, 1.5], { from: "A", look: "K@0,0,1.7", ease: 12, who: "v" }),
      cam(16, [2.2, -0.4, 1.3], { look: "A@0,0,1.5", ease: 12, who: "k" }),
      s(18, "item.trident.throw", 0.6),
      s(24, "item.trident.throw", 0.8),
      // ...THE SLIPPER.
      s(30, "mob.slime.big", 0.6),
      s(30, "random.hurt", 0.7),
      p(30, "minecraft:critical_hit_emitter", "a@0,0,1.6"),
      p(30, "minecraft:knockback_roar_particle", "a"),
      actor(30, "stepback"),
      // Knocked flat: the victim's camera tips back to the sky.
      cam(34, [0, 0.4, 0.4], { from: "A", look: "A@0,0.8,6", ease: 14, sky: true, who: "v" }),
      s(36, "note.bell", 1.8),
      s(40, "note.bell", 1.6),
      // Wake up...
      s(48, "note.chime", 1.0),
      // ...and a robed figure flies over (2D frame + a few real lights above).
      s(58, "beacon.activate", 1.4),
      cam(58, [0, 0.4, 0.4], { from: "A", look: "A@1.5,1.2,7", ease: 18, sky: true, who: "v" }),
      cam(60, [2.6, -1, 1.4], { from: "K", look: "K@0,0,1.4", ease: 12, who: "k" }),
      killer(40, "hop", { h: 0.4, dur: 5 }),
      killer(62, "pose", { look: "a+up3" }),
      s(70, "note.chime", 1.4),
    ];
    for (let t = 58; t <= 74; t += 8) out.push(p(t, "minecraft:totem_particle", "a@0,0.8,6", { ring: 1, n: 5 }));
    out.push(p(66, "minecraft:endrod", "a@0,0.8,6", { ring: 1.4, n: 6 }));
    return out;
  },
  // V2.12 CAPE AURA (quest CAPED AURA): the winner jumps and lands on the
  // opponent's head, the cape swishes, arms folded - pure aura. The killer
  // is held up there by one teleport a tick (staged path, put back after).
  // The 3D killer keeps their fight armour (swapping it mid-fight could lose
  // items), so the cape itself is drawn in the 2D frames + a white wind line.
  cape_aura: () => {
    /** @type {any[]} */
    const out = [
      fade(0, BLACK, 0.1, 0.05, 0.3),
      cam(0, [3.4, -0.6, 1.4], { look: "A" }),
      sub(2, "§f§lCAPE AURA"),
      actor(3, "face"),
      killer(4, "glide", { to: "A@0,-1.2,0", dur: 5 }),
      s(9, "wind_charge.burst", 1.2),
      killer(10, "glide", { to: "a@0,0,1.95", dur: 4 }),
      // The landing on the head.
      s(14, "mob.irongolem.hit", 0.8),
      p(14, "minecraft:critical_hit_emitter", "a@0,0,1.9"),
      actor(14, "shake"),
      cam(16, [2.6, -1.2, 1.2], { from: "A", look: "a@0,0,2.8", ease: 12, sky: true }),
      // The cape swish (a soft white wind line behind the winner).
      s(34, "wind_charge.burst", 0.6),
      line(34, "minecraft:white_smoke_particle", "a@-0.8,0.4,3.2", "a@0.9,0.6,2.6", 8),
      line(40, "minecraft:white_smoke_particle", "a@0.9,0.5,3.3", "a@-0.8,0.7,2.7", 8),
      // Aura.
      s(48, "beacon.activate", 1.1),
      s(56, "note.didgeridoo", 0.5),
      cam(50, [0, -3.6, 1.6], { from: "A", look: "a@0,0,3", ease: 14, sky: true }),
      actor(60, "stepback"),
    ];
    // Hold the winner up there (one short glide after another, same spot).
    for (let t = 14; t <= 70; t += 8) out.push(killer(t, "glide", { to: "a@0,0,1.95", dur: 8 }));
    for (let t = 48; t <= 64; t += 8) out.push(p(t, "minecraft:endrod", "a@0,0,2.6", { ring: 0.8, n: 6 }));
    out.push(killer(72, "pose", { look: "a" }));
    return out;
  },
  // Free for everyone: short, but with a real little sequence.
  spark: () => [
    fade(0, BLACK, 0.1, 0.05, 0.3),
    cam(0, [3.2, 0, 1.6]),
    sub(2, "§eFinal Spark"),
    killer(3, "glide", { to: "A@-0.8,-1.6,0", dur: 6 }),
    actor(6, "face"),
    p(10, "minecraft:endrod", "a", { ring: 1.2, n: 12, off: [0, 0, 0.2] }),
    s(10, "note.pling", 1.2),
    actor(12, "stepback"),
    p(16, "minecraft:colored_flame_particle", "a", { ring: 0.9, n: 10, off: [0, 0, 1.1], rgb: [1, 0.85, 0.2] }),
    s(18, "note.pling", 1.6),
    killer(22, "dash", { to: "a@0,1.4,0", trail: "minecraft:endrod" }),
    s(22, "item.trident.throw", 1.4),
    p(24, "minecraft:critical_hit_emitter", "a"),
    actor(24, "stagger"),
    s(24, "block.bell.hit", 1.6),
    cam(26, [2.4, 0.6, 0.6], { ease: 20 }),
    line(30, "minecraft:endrod", "a", "a+up7", 14),
    s(30, "firework.launch", 1),
    actor(31, "launch"),
    burst(38, "a", { off: [0, 0, 6], r: 1.4, n: 24, ids: ["minecraft:sparkler_emitter"], palette: [[1, 0.9, 0.3], [1, 1, 1], [1, 0.6, 0.2]] }),
    p(38, "minecraft:totem_particle", "a", { off: [0, 0, 6] }),
    s(38, "firework.twinkle", 1),
    actor(42, "land"),
    killer(42, "pose", { look: "a+up6" }),
    p(44, "minecraft:critical_hit_emitter", "a"),
    fade(48, BLACK, 0.15, 0.05, 0.3),
  ],

  // THE ONE WHO LEFT IT ALL BEHIND
  blitz: () => {
    /** @type {any[]} */
    const out = [fade(0, BLACK, 0.05, 0.05, 0.2), cam(0, [4, -1, 1.2], { look: "A" }), sub(2, "§4Afterimage Blitz"), actor(3, "face")];
    for (let i = 0; i < 6; i++) {
      const t = 6 + i * 6;
      const a = (i / 6) * Math.PI * 2 + 0.5;
      const pos = `A@${(Math.cos(a) * 2.2).toFixed(2)},${(Math.sin(a) * 2.2).toFixed(2)},0`;
      out.push(killer(t, "dash", { to: pos, trail: "minecraft:portal_reverse_particle" }));
      out.push(p(t, "minecraft:portal_reverse_particle", "k", { off: [0, 0, 1], ring: 0.4, n: 5 }));
      out.push(p(t + 1, "minecraft:critical_hit_emitter", "a"));
      out.push(p(t + 1, "minecraft:colored_flame_particle", "a", { ring: 0.5, n: 6, off: [0, 0, 1.1], rgb: [0.85, 0.05, 0.1] }));
      out.push(s(t, "mob.blaze.shoot", 1.6 + i * 0.08));
      out.push(actor(t + 1, i % 2 === 0 ? "stagger" : "face"));
      if (i % 2 === 0) out.push(cam(t, [Math.cos(a + 1) * 3.4, Math.sin(a + 1) * 3.4, 1.4], { from: "A", look: "A", ease: 5 }));
    }
    out.push(
      killer(42, "dash", { to: "a@0,-1.2,0", trail: "minecraft:endrod" }),
      actor(44, "launch"),
      p(46, "minecraft:sonic_explosion", "a"),
      p(46, "minecraft:colored_flame_particle", "a", { ring: 1.4, n: 14, off: [0, 0, 1], rgb: [0.7, 0, 0.05] }),
      s(46, "random.explode", 1.4),
      cam(46, [2.8, -2.2, 2.6], { from: "A", ease: 8 }),
      killer(50, "pose", { look: "a+up3" }),
      actor(54, "land"),
      p(58, "minecraft:wind_explosion_emitter", "a", { off: [0, 0, 0.2] }),
      s(58, "wind_charge.burst", 0.8),
      fade(62, BLACK, 0.15, 0.05, 0.3),
    );
    return out;
  },
  clash: () => [
    fade(0, BLACK, 0.1, 0.05, 0.3),
    cam(0, [0.9, -1.6, 0.6], { from: "K", look: "A" }),
    sub(2, "§4Severing Clash"),
    p(4, "minecraft:sculk_soul_particle", "A", { ring: 2.6, n: 14, off: [0, 0, 0.4] }),
    s(4, "mob.wither.ambient", 0.6),
    actor(6, "face"),
    killer(8, "glide", { to: "K@0,1.2,0", dur: 10 }),
    s(8, "armor.equip_netherite", 0.8),
    p(10, "minecraft:sculk_soul_particle", "A", { ring: 2.2, n: 14, off: [0, 0, 1.6] }),
    p(16, "minecraft:sculk_soul_particle", "A", { ring: 1.8, n: 14, off: [0, 0, 2.8] }),
    s(16, "mob.wither.ambient", 0.5),
    killer(20, "pose", { look: "A+up4" }),
    p(22, "minecraft:sculk_soul_particle", "A", { ring: 1.2, n: 10, off: [0, 0, 4] }),
    cam(26, [4.2, 0, 1.4], { ease: 6 }),
    actor(28, "surprised"),
    line(32, "minecraft:endrod", "k", "A@0,2,1", 16),
    killer(32, "dash", { to: "A@0,2,0", look: "A" }),
    s(32, "random.anvil_land", 1.6),
    s(33, "mob.wither.shoot", 1.2),
    fade(36, WHITE, 0, 0.05, 0.15),
    p(36, "minecraft:sonic_explosion", "M"),
    p(37, "minecraft:critical_hit_emitter", "a"),
    killer(38, "face"),
    cam(40, [2.2, 1.4, 2.4], { from: "A", ease: 10 }),
    p(44, "minecraft:knockback_roar_particle", "a"),
    s(44, "random.explode", 0.9),
    actor(44, "knock"),
    p(50, "minecraft:colored_flame_particle", "a", { ring: 1.8, n: 14, off: [0, 0, 0.6], rgb: [0.3, 0.85, 1] }),
    actor(52, "stagger"),
    fade(64, BLACK, 0.15, 0.05, 0.3),
  ],
  domain: () => [
    fade(0, BLACK, 0.1, 0.05, 0.3),
    cam(0, [5.5, 0, 3], { look: "M" }),
    sub(2, "§4Domain Breaker"),
    p(6, "minecraft:portal_reverse_particle", "M", { dome: true, ring: 5, n: 24 }),
    s(6, "mob.enderdragon.growl", 0.5),
    actor(10, "spin"),
    p(14, "minecraft:portal_reverse_particle", "M", { dome: true, ring: 4, n: 24 }),
    cam(14, [3.6, 0, 1.6], { look: "M", ease: 8 }),
    killer(16, "pose", { look: "M+up4" }),
    p(22, "minecraft:portal_reverse_particle", "M", { dome: true, ring: 3.2, n: 24 }),
    s(22, "portal.portal", 0.6),
    fade(28, BLACK, 0.2, 0.3, 0.1),
    killer(32, "dash", { to: "a@0,-1.1,0" }),
    s(32, "mob.shulker.teleport", 0.8),
    cam(34, [0.6, -1.2, 1.7], { from: "K", look: "A" }),
    actor(36, "surprised"),
    p(38, "minecraft:huge_explosion_emitter", "M"),
    p(38, "minecraft:endrod", "M", { dome: true, ring: 3.4, n: 24 }),
    p(38, "minecraft:colored_flame_particle", "M", { dome: true, ring: 3, n: 20, rgb: [0.55, 0.2, 0.95] }),
    s(38, "random.glass", 0.7),
    s(39, "random.explode", 1.2),
    p(42, "minecraft:critical_hit_emitter", "a"),
    actor(42, "launch"),
    cam(44, [4.6, 0, 2.8], { look: "A", ease: 12 }),
    killer(48, "hop", { h: 1, dur: 8 }),
    actor(54, "land"),
    p(57, "minecraft:wind_explosion_emitter", "a", { off: [0, 0, 0.2] }),
    s(57, "random.explode", 0.7),
    killer(60, "face"),
    fade(72, BLACK, 0.15, 0.05, 0.3),
  ],

  // CLOCKED OUT
  ratio: () => [
    fade(0, BLACK, 0.1, 0.05, 0.3),
    cam(0, [0.7, -1.8, 1.0], { from: "K", look: "A" }),
    sub(2, "§eRATIO TECHNIQUE"),
    actor(4, "back"),
    s(4, "random.orb", 0.6),
    killer(8, "glide", { to: "K@0,1,0", dur: 4 }),
    actor(10, "dodge"),
    killer(14, "dash", { to: "a@0,-1.1,0", trail: "minecraft:endrod" }),
    s(14, "mob.blaze.shoot", 2),
    cam(14, [1.6, -1.0, 1.4], { from: "a", look: "a", ease: 2 }),
    line(20, "minecraft:redstone_wire_dust_particle", "a@-0.6,0,1.1", "a@0.6,0,1.1", 10),
    p(22, "minecraft:critical_hit_emitter", "a", { off: [0.24, 0, 1.1] }),
    sub(22, "§e§l7 : 3"),
    s(22, "note.pling", 2),
    actor(24, "stagger"),
    fade(32, WHITE, 0, 0.05, 0.12),
    p(32, "minecraft:sonic_explosion", "a", { off: [0.24, 0, 1.1] }),
    p(32, "minecraft:colored_flame_particle", "a", { ring: 1, n: 12, off: [0, 0, 1.1], rgb: [1, 0.85, 0.1] }),
    s(32, "random.anvil_land", 1.2),
    s(33, "random.explode", 1.3),
    p(34, "minecraft:lava_particle", "a", { ring: 1.4, n: 10, off: [0, 0, 1] }),
    actor(35, "knock"),
    cam(38, [3.2, 0.8, 2.2], { from: "a", ease: 10 }),
    killer(44, "pose", { look: "a" }),
    s(46, "random.click", 0.8),
    killer(50, "face"),
    fade(64, BLACK, 0.15, 0.05, 0.3),
  ],
  collapse: () => {
    /** @type {any[]} */
    const out = [
      fade(0, BLACK, 0.1, 0.05, 0.3),
      cam(0, [2.8, -1, 4.5], { look: "A" }),
      sub(2, "§eCOLLAPSE"),
      killer(4, "glide", { to: "A@0,-1.6,0", dur: 6 }),
      p(8, "minecraft:basic_flame_particle", "k", { ring: 0.6, n: 8, off: [0, 0, 2.2] }),
      s(8, "beacon.activate", 0.7),
      actor(11, "face"),
      killer(13, "hop", { h: 2.6, dur: 8 }),
      s(13, "mob.phantom.swoop", 0.8),
      line(17, "minecraft:endrod", "k", "a", 10),
      p(21, "minecraft:huge_explosion_emitter", "a", { off: [0, 0, 0] }),
      s(21, "random.explode", 0.6),
      s(21, "ambient.weather.thunder", 1.4),
      actor(21, "drop"),
      p(24, "minecraft:falling_dust", "a", { ring: 2.4, n: 18, off: [0, 0, 1.6], rgb: [0.45, 0.32, 0.18] }),
      // V2.11: block-like debris thrown up by the impact (resource-pack particle: ~9 bits per emitter, gone in < 2 s)
      p(21, "tpvp:rubble", "A", { ring: 1.1, n: 4, off: [0, 0, 0.3] }),
      p(25, "tpvp:rubble", "A", { ring: 2.4, n: 4, off: [0, 0, 0.2] }),
      p(29, "tpvp:rubble", "a", { off: [0, 0, 0.5] }),
      actor(25, "launch"),
    ];
    // crater rings + a camera shake (several tiny offsets)
    [1, 2, 3, 4].forEach((r, i) => out.push(p(22 + i * 2, "minecraft:knockback_roar_particle", "A", { ring: r, n: 5 + r * 3, off: [0, 0, 0.1] })));
    [0.3, -0.25, 0.2, -0.15, 0.1].forEach((d, i) => out.push(cam(22 + i * 2, [2.8 + d, -1, 4.5 - d], { look: "A" })));
    out.push(
      p(32, "minecraft:wind_explosion_emitter", "a"),
      actor(33, "land"),
      cam(34, [4, 1.5, 1.2], { look: "A", ease: 12 }),
      killer(40, "pose", { look: "a@0,0,0" }),
      s(42, "block.bell.hit", 0.5),
      fade(60, BLACK, 0.15, 0.05, 0.3),
    );
    return out;
  },
  four_black: () => {
    /** @type {any[]} */
    const out = [fade(0, BLACK, 0.1, 0.05, 0.3), cam(0, [3.4, -0.5, 1.4], { look: "A" }), sub(2, "§0§l■ §r§7FOUR BLACK FLASHES"), actor(4, "face")];
    const looks = [
      ["minecraft:redstone_wire_dust_particle", [2.2, -1.2, 1.2], "a@-1.1,-0.6,0", "stagger"],
      ["minecraft:sculk_soul_particle", [-2.4, 0.4, 1.6], "a@1.1,0.3,0", "knock"],
      ["minecraft:blue_flame_particle", [0.8, 2.6, 2.2], "a@0,1.3,0", "spin"],
      ["minecraft:sonic_explosion", [3.6, 0, 3], "a@0,-1.1,0", "launch"],
    ];
    looks.forEach(([id, pos, to, react], i) => {
      const t = 10 + i * 16;
      out.push(fade(t, BLACK, 0, 0.1, 0.1));
      out.push(killer(t + 1, "dash", { to }));
      out.push(cam(t + 2, /** @type {any} */ (pos), { from: "A", look: "A" }));
      out.push(p(t + 3, "minecraft:critical_hit_emitter", "a"));
      out.push(p(t + 3, /** @type {string} */ (id), "a", { ring: i === 3 ? 0 : 1 + i * 0.3, n: 10, off: [0, 0, 1] }));
      out.push(p(t + 3, "minecraft:colored_flame_particle", "a", { ring: 0.7 + i * 0.25, n: 8, off: [0, 0, 1], rgb: [0.85, 0.02, 0.05] }));
      out.push(p(t + 4, "minecraft:falling_dust", "a", { ring: 1.1, n: 8, off: [0, 0, 1.6], rgb: [0.04, 0.04, 0.06] }));
      out.push(s(t + 3, "random.anvil_land", 0.5 + i * 0.25));
      out.push(sub(t + 3, `§0§l■ §r§7BLACK FLASH §f×${i + 1}`));
      out.push(actor(t + 3, /** @type {string} */ (react)));
      if (i === 3) out.push(p(t + 4, "minecraft:huge_explosion_emitter", "a"), s(t + 4, "ambient.weather.thunder", 1.2));
    });
    out.push(actor(70, "land"), killer(72, "pose", { look: "a+up2" }), fade(80, BLACK, 0.15, 0.05, 0.3));
    return out;
  },

  // REDACTED
  button: () => [
    fade(0, BLACK, 0.1, 0.05, 0.3),
    cam(0, [3.6, 0, 1.4], { look: "M" }),
    killer(4, "pose", { look: "M@0.8,0,0" }),
    button(6, "place"),
    s(6, "random.pop", 0.8),
    p(7, "minecraft:villager_happy", "M", { off: [0.8, 0, 0.3] }),
    sub(8, "§c?"),
    actor(10, "surprised"),
    cam(12, [1.2, -0.3, 1.0], { look: "M", ease: 6 }),
    killer(14, "glide", { to: "M@0.2,-0.5,0", dur: 6 }),
    killer(21, "pose", { look: "M@0.8,0,0" }),
    button(22, "press"),
    s(22, "random.click", 1),
    s(23, "note.bit", 2),
    sub(22, "§c§lOOH A BUTTON"),
    cam(26, [1.8, 0.6, 1.4], { from: "A", look: "A", ease: 4 }),
    actor(27, "face"),
    actor(29, "shake"),
    s(29, "mob.villager.no", 1),
    actor(33, "shake"),
    actor(36, "stepback"),
    actor(39, "shake"),
    s(39, "mob.villager.no", 1.1),
    actor(42, "dodge"),
    s(42, "note.xylophone", 0.6),
    // The confetti: three bursts in every direction, all colours.
    burst(46, "a", { r: 1.6, n: 40, ids: ["minecraft:sparkler_emitter", "minecraft:falling_dust", "minecraft:mobspell_emitter"] }),
    s(46, "firework.blast", 1.2),
    s(46, "random.toast", 1.4),
    s(47, "mob.chicken.plop", 0.8),
    actor(47, "launch"),
    burst(49, "a", { off: [0, 0, 2.4], r: 2.2, n: 36, ids: ["minecraft:falling_dust", "minecraft:sparkler_emitter", "minecraft:glow_particle"] }),
    s(49, "firework.twinkle", 1),
    actor(51, "spin"),
    burst(53, "M", { off: [0, 0, 1.8], r: 2.8, n: 40, ids: ["minecraft:mobspell_emitter", "minecraft:falling_dust", "minecraft:sparkler_emitter"] }),
    p(53, "minecraft:totem_particle", "a"),
    p(54, "minecraft:heart_particle", "a", { off: [0, 0, 1.6] }),
    s(54, "note.bell", 1.6),
    actor(58, "vanish"),
    p(58, "minecraft:villager_happy", "a", { ring: 1, n: 8, off: [0, 0, 1] }),
    s(58, "random.pop", 1.2),
    killer(60, "pose", { look: "a+up3" }),
    killer(63, "hop", { h: 0.6, dur: 6 }),
    s(64, "random.levelup", 1.6),
    button(68, "remove"),
    fade(76, BLACK, 0.15, 0.05, 0.3),
  ],
};

// -----------------------------------------------------------------------------
//  V2.6 limb choreography: real bone animations (flashanims.js, played with
//  the stable Entity.playAnimation) layered on the staged moves above.
//  [tick, who ("k" killer / "a" actor), animation]. A strike's CONTACT frame
//  (see STRIKES) lands on the tick the victim's reaction starts, so both
//  bodies move together. Every flash has its own moves and its own finale.
// -----------------------------------------------------------------------------
/** @type {Record<string, [number, "k"|"a", string][]>} */
export const LIMBS = {
  train_choke: [
    [4, "k", "k_grab"],
    [7, "a", "a_surprised"],
    [12, "k", "k_choke_lift"],
    [12, "a", "a_choked"],
    [32, "k", "k_choke_lift"], // V2.12: the hold lasts until the train - pose kept, no snap back
    [32, "a", "a_choked"],
    [48, "k", "k_grind"],
    [48, "a", "a_grind"],
    [80, "k", "k_hurl"],
    [84, "a", "a_hurled"],
    [98, "k", "k_dust_hands"],
    [98, "a", "a_crumple"],
  ],
  jesus: [
    [3, "k", "k_ready"],
    [4, "a", "a_surprised"],
    [26, "k", "k_slash_r"], // contact 26 + 0.18 s = the slap at 30
    [30, "a", "a_whip_l"],
    [36, "a", "a_crumple"],
    [64, "k", "k_send_up"],
  ],
  cape_aura: [
    [4, "k", "k_ready"],
    [5, "a", "a_surprised"],
    [14, "a", "a_whip_r"],
    [22, "a", "a_crumple"],
    [44, "k", "k_aurafarm"],
  ],
  spark: [
    [3, "k", "k_ready"],
    [12, "a", "a_surprised"],
    [20, "k", "k_thrust"],
    [24, "a", "a_jolt"],
    [31, "a", "a_flail"],
    [36, "k", "k_point_up"],
  ],
  blitz: [
    [5, "k", "k_slash_r"],
    [8, "a", "a_whip_l"],
    [11, "k", "k_slash_l"],
    [14, "a", "a_whip_r"],
    [17, "k", "k_slash_r"],
    [20, "a", "a_whip_l"],
    [23, "k", "k_slash_l"],
    [26, "a", "a_whip_r"],
    [29, "k", "k_slash_r"],
    [32, "a", "a_whip_l"],
    [35, "k", "k_slash_l"],
    [38, "a", "a_whip_r"],
    [40, "k", "k_thrust"],
    [44, "a", "a_flail"],
    [50, "k", "k_flourish"],
    [56, "a", "a_crumple"],
  ],
  clash: [
    [8, "k", "k_ready"],
    [20, "k", "k_raise"],
    [26, "a", "a_guard"],
    [31, "k", "k_cleave"],
    [44, "a", "a_guard_break"],
    [46, "k", "k_bow"],
    [52, "a", "a_reel"],
  ],
  domain: [
    [12, "a", "a_trapped"],
    [16, "k", "k_seal"],
    [34, "k", "k_palm"],
    [34, "a", "a_surprised"],
    [37, "a", "a_reel"],
    [42, "a", "a_flail"],
    [56, "k", "k_proud"],
    [58, "a", "a_crumple"],
  ],
  ratio: [
    [4, "a", "a_surprised"],
    [8, "k", "k_measure"],
    [10, "a", "a_duck"],
    [20, "k", "k_chop"],
    [22, "a", "a_hunch"],
    [30, "k", "k_chop"],
    [32, "a", "a_reel"],
    [46, "k", "k_crossarms"],
  ],
  collapse: [
    [4, "k", "k_ready"],
    [11, "a", "a_cover"],
    [13, "k", "k_leap"],
    [20, "k", "k_slam"],
    [22, "a", "a_reel"],
    [25, "a", "a_flail"],
    [34, "a", "a_crumple"],
    [42, "k", "k_roll"],
  ],
  four_black: [
    [10, "k", "k_jab"],
    [13, "a", "a_flinch"],
    [26, "k", "k_hook"],
    [29, "a", "a_twist"],
    [42, "k", "k_uppercut"],
    [46, "a", "a_headsnap"],
    [57, "k", "k_haymaker"],
    [61, "a", "a_flail"],
    [72, "k", "k_flex"],
    [72, "a", "a_crumple"],
  ],
  button: [
    [10, "a", "a_surprised"],
    [16, "k", "k_press"],
    [28, "a", "a_nono"],
    [47, "a", "a_flail"],
    [51, "a", "a_dizzy"],
    [60, "k", "k_cheer"],
  ],
};

/**
 * Seconds from the start of a killer strike animation to its contact frame
 * (the keyframe where the blow lands). Used by the sync test.
 */
export const STRIKES = { k_grab: 0.14, k_hurl: 0.18, k_thrust: 0.18, k_slash_r: 0.18, k_slash_l: 0.18, k_cleave: 0.12, k_palm: 0.14, k_chop: 0.12, k_slam: 0.1, k_jab: 0.11, k_hook: 0.16, k_uppercut: 0.18, k_haymaker: 0.22 };

/** Every flash ends the same way: black while everyone is put back. */
export const END_FADE_LEAD = 4;
const endFade = (ticks) => fade(ticks - END_FADE_LEAD, BLACK, 0.15, 0.25, 0.35);

/** Steps of a flash, sorted by time (undefined = unknown flash). */
export function flashTimeline(id) {
  const make = SCRIPTS[id];
  if (!make || !FLASHES[id]) return undefined;
  const ticks = FLASHES[id].ticks;
  const steps = make();
  // V2.6: the script's own closing fade is replaced by the standard ending,
  // timed so the screen is black on the tick restore() teleports people back.
  const fades = steps.filter((x) => x.k === "fade" && x.t > 0);
  const last = fades.reduce((m, x) => (!m || x.t > m.t ? x : m), undefined);
  const out = last && last.t >= ticks - 30 ? steps.filter((x) => x !== last) : steps;
  out.push(endFade(ticks));
  for (const [t, who, name] of LIMBS[id] ?? []) out.push(anim(t, who, name));
  return out.sort((a, b) => a.t - b.t);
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
  // k / a: where killer and actor are NOW (flash.js updates them as they move).
  return { K: { x: K.x, y: K.y, z: K.z }, A, M, f, r, k: { x: K.x, y: K.y, z: K.z }, a: { ...A } };
}

/** Frame offset [right, forward, up] from a base point. */
export function at(frame, base, off = [0, 0, 0]) {
  const b = frame[base] ?? frame.A;
  return { x: b.x + frame.r.x * off[0] + frame.f.x * off[1], y: b.y + off[2], z: b.z + frame.r.z * off[0] + frame.f.z * off[1] };
}

const REF_RE = /^([KAMka])(?:\+up([\d.]+)|@(-?[\d.]+),(-?[\d.]+),(-?[\d.]+))?$/;

/** Resolve "K", "A", "M", "k", "a", "A+up8", "A@r,f,u" to a point (bare = chest height). */
export function point(frame, ref) {
  const m = REF_RE.exec(ref);
  if (!m) return frame.A;
  if (m[2]) return at(frame, m[1], [0, 0, Number(m[2])]);
  if (m[3] !== undefined) return at(frame, m[1], [Number(m[3]), Number(m[4]), Number(m[5])]);
  return at(frame, m[1], [0, 0, 1]); // chest height
}

/** Same, but a bare ref means the FEET (where someone stands). */
export function place(frame, ref) {
  const m = REF_RE.exec(ref ?? "");
  if (m && !m[2] && m[3] === undefined) return at(frame, m[1], [0, 0, 0]);
  return point(frame, ref);
}

// -----------------------------------------------------------------------------
//  V2.4.1 staged movement (one teleport per tick, played by flash.js)
// -----------------------------------------------------------------------------
/** Max distance the killer may travel from their start (they are put back afterwards). */
export const KILLER_RANGE = { h: 6, up: 3.2, down: 1 };
/** Max distance the actor may travel from its start. */
export const ACTOR_RANGE = { h: 4, up: 3.2, down: 0.5 };

function clampTo(origin, pt, range) {
  let dx = pt.x - origin.x;
  let dz = pt.z - origin.z;
  const d = Math.hypot(dx, dz);
  if (d > range.h) {
    dx *= range.h / d;
    dz *= range.h / d;
  }
  const dy = Math.max(-range.down, Math.min(range.up, pt.y - origin.y));
  return { x: origin.x + dx, y: origin.y + dy, z: origin.z + dz };
}

const lerp = (a, b, k) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k });
const easeInOut = (k) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
const chest = (pt, h = 1.2) => ({ x: pt.x, y: pt.y + h, z: pt.z });

/** Horizontal unit vector from `from` to `to` (fallback: the frame axis). */
function dirXZ(frame, from, to) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const d = Math.hypot(dx, dz);
  return d > 0.05 ? { x: dx / d, z: dz / d } : { x: frame.f.x, z: frame.f.z };
}

/**
 * Killer movement of a `killer` step: one entry per tick.
 * dash = instant; glide = smooth walk over `dur`; hop = jump of height `h`
 * over `dur`; face / pose = turn to `look`; home = glide back to the start.
 * @returns {{pos:{x:number,y:number,z:number}, face:{x:number,y:number,z:number}}[]}
 */
export function killerPath(frame, step) {
  const cur = frame.k ?? frame.K;
  const look = () => (step.look ? point(frame, step.look) : chest(frame.a ?? frame.A));
  const n = Math.max(1, Math.min(20, Math.round(step.dur ?? 1)));
  switch (step.op) {
    case "dash": {
      const to = clampTo(frame.K, place(frame, step.to), KILLER_RANGE);
      return [{ pos: to, face: step.look ? point(frame, step.look) : chest(frame.a ?? frame.A) }];
    }
    case "glide":
    case "home": {
      const to = step.op === "home" ? { ...frame.K } : clampTo(frame.K, place(frame, step.to), KILLER_RANGE);
      const out = [];
      for (let i = 1; i <= n; i++) out.push({ pos: lerp(cur, to, easeInOut(i / n)), face: look() });
      return out;
    }
    case "hop": {
      const h = Math.max(0, Math.min(KILLER_RANGE.up, step.h ?? 1));
      const out = [];
      for (let i = 1; i <= n; i++) out.push({ pos: { x: cur.x, y: cur.y + Math.sin((i / n) * Math.PI) * h, z: cur.z }, face: look() });
      out[out.length - 1].pos.y = cur.y; // always lands where it took off
      return out;
    }
    case "face":
    case "pose":
    default:
      return [{ pos: { ...cur }, face: look() }];
  }
}

/**
 * Actor reaction of an `actor` step: one entry per tick (empty for
 * "vanish", which flash.js handles). Directions are relative to where the
 * killer is NOW (k), so "knock" always sends the actor away from the hit.
 * @returns {{pos:{x:number,y:number,z:number}, face:{x:number,y:number,z:number}}[]}
 */
export function actorPath(frame, op) {
  const a = frame.a ?? frame.A;
  const k = frame.k ?? frame.K;
  const away = dirXZ(frame, k, a); // from killer to actor
  const side = { x: -away.z, z: away.x };
  const ground = frame.A.y;
  const faceK = chest(k, 1.6);
  const clamp = (pt) => clampTo(frame.A, pt, ACTOR_RANGE);
  const move = (n, fn) => {
    const out = [];
    for (let i = 1; i <= n; i++) out.push(fn(i / n, i));
    return out.map((e) => ({ pos: clamp(e.pos), face: e.face ?? faceK }));
  };
  const off = (dx, dy, dz) => ({ x: a.x + dx, y: a.y + dy, z: a.z + dz });
  const yawFace = (yaw) => {
    const base = Math.atan2(k.x - a.x, k.z - a.z);
    return { x: a.x + Math.sin(base + yaw) * 3, y: a.y + 1.6, z: a.z + Math.cos(base + yaw) * 3 };
  };
  switch (op) {
    case "face":
      return [{ pos: { ...a }, face: faceK }];
    case "lookup":
      return [{ pos: { ...a }, face: { x: a.x - away.x * 0.5, y: a.y + 6, z: a.z - away.z * 0.5 } }];
    case "back":
      return move(3, (q) => ({ pos: off(away.x * 1.2 * easeInOut(q), 0, away.z * 1.2 * easeInOut(q)) }));
    case "stepback":
      return move(2, (q) => ({ pos: off(away.x * 0.6 * q, 0, away.z * 0.6 * q) }));
    case "dodge":
    case "dodgeL": {
      const sgn = op === "dodge" ? 1 : -1;
      return move(3, (q) => ({ pos: off(side.x * sgn * q, Math.sin(q * Math.PI) * 0.3, side.z * sgn * q) }));
    }
    case "knock":
      return move(6, (q) => ({ pos: off(away.x * 2 * q, 4 * 0.9 * q * (1 - q) + Math.max(0, ground - a.y) * (1 - q), away.z * 2 * q) }));
    case "launch":
      return move(5, (q) => ({ pos: off(0, 2.4 * (1 - (1 - q) ** 2), 0) }));
    case "lift":
      return move(3, (q) => ({ pos: off(away.x * 0.6 * q, 0.8 * q, away.z * 0.6 * q) }));
    case "land":
    case "drop":
      return move(op === "drop" ? 2 : 4, (q) => ({ pos: { x: a.x, y: a.y + (ground - a.y) * q * q, z: a.z } }));
    case "surprised":
      return move(4, (q) => ({ pos: off(0, Math.sin(q * Math.PI) * 0.5, 0) }));
    case "stagger":
      return move(4, (_q, i) => ({ pos: off(side.x * (i % 2 ? 0.15 : -0.15), 0, side.z * (i % 2 ? 0.15 : -0.15)), face: yawFace(i % 2 ? 0.45 : -0.45) }));
    case "shake":
      return [0.6, -0.6, 0.45, 0].map((y) => ({ pos: { ...a }, face: yawFace(y) }));
    case "spin":
      return move(8, (q) => ({ pos: { ...a }, face: yawFace(q * Math.PI * 2) }));
    default:
      return [];
  }
}

/**
 * Points of a colour burst: spread evenly over a sphere (golden spiral) so
 * it goes off in EVERY direction; each point gets a particle id, a colour
 * and the outward direction.
 * @returns {{pos:{x:number,y:number,z:number}, id:string, rgb:number[], dir:{x:number,y:number,z:number}}[]}
 */
export function burstPoints(frame, step) {
  const c = at(frame, step.at, step.off);
  const n = Math.max(1, Math.min(64, step.n | 0));
  const ids = step.ids?.length ? step.ids : ["minecraft:sparkler_emitter"];
  const pal = step.palette?.length ? step.palette : RAINBOW;
  const out = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n;
    const rr = Math.sqrt(1 - y * y);
    const a = i * golden;
    const dir = { x: Math.cos(a) * rr, y, z: Math.sin(a) * rr };
    // Inner + outer shell, so it reads as a burst rather than a hollow ball.
    const rad = step.r * (i % 3 === 0 ? 0.55 : 1);
    out.push({ pos: { x: c.x + dir.x * rad, y: c.y + dir.y * rad, z: c.z + dir.z * rad }, id: ids[i % ids.length], rgb: pal[i % pal.length], dir });
  }
  return out;
}

/** Colour of point i of a particle step (single colour or rainbow), or undefined. */
export function stepColor(step, i = 0) {
  if (step.rainbow) return RAINBOW[i % RAINBOW.length];
  return step.rgb;
}

/**
 * Particle count of a whole flash and its busiest tick (performance budget,
 * unit tested: no particle spam).
 */
export function particleBudget(id) {
  const tl = flashTimeline(id) ?? [];
  const fr = flashFrame({ x: 0, y: 100, z: 0 }, { x: 3.5, y: 100, z: 0 }, 0);
  const perTick = new Map();
  let total = 0;
  for (const st of tl) {
    let n = 0;
    if (st.k === "p") n = particlePoints(fr, st).length;
    else if (st.k === "line") n = linePoints(fr, st).length;
    else if (st.k === "burst") n = burstPoints(fr, st).length;
    else if (st.k === "killer" && st.trail) n = 9;
    if (!n) continue;
    total += n;
    perTick.set(st.t, (perTick.get(st.t) ?? 0) + n);
  }
  return { total, peak: Math.max(0, ...perTick.values()) };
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

/**
 * V2.8 TRAIN CHOKE: positions of every car, one entry per tick.
 * Cars face along the frame's forward axis, so the model's long side (x)
 * runs along the track (the right axis).
 * @returns {{pos:{x:number,y:number,z:number}, face:{x:number,y:number,z:number}}[][]} [tick][car]
 */
export function trainPath(frame, step) {
  const n = Math.max(1, Math.min(120, Math.round(step.dur ?? 40)));
  const cars = Math.max(1, Math.min(10, step.cars ?? 6));
  const gap = step.gap ?? 7.4;
  const out = [];
  for (let i = 0; i <= n; i++) {
    const q = i / n;
    const head = step.from + (step.to - step.from) * q;
    const row = [];
    for (let c = 0; c < cars; c++) {
      const r = head - c * gap * Math.sign(step.to - step.from || 1);
      const pos = at(frame, "A", [r, step.lane, step.u ?? 0]);
      row.push({ pos, face: { x: pos.x + frame.f.x, y: pos.y, z: pos.z + frame.f.z } });
    }
    out.push(row);
  }
  return out;
}

/**
 * V2.8 cutscene framing (pure). Keeps a camera shot clean:
 *  - never below the subject's feet - 0.3 (no shots from under the floor),
 *  - pulled in along the line of sight until nothing solid blocks the view
 *    (isSolid(x,y,z) is asked for block cells; the camera stays >= 1.2 away),
 *  - `sky` shots: the camera sits low and looks up past the subject, so the
 *    open sky (and the cutscene fog colour, skyframe.js) is the backdrop.
 * @param {{location:{x:number,y:number,z:number}, facingLocation:{x:number,y:number,z:number}}} shot
 * @param {{x:number,y:number,z:number}} feet subject's feet (floor reference)
 * @param {(x:number,y:number,z:number)=>boolean} isSolid
 * @param {boolean} [sky]
 */
export function frameShot(shot, feet, isSolid, sky = false) {
  let cam = { ...shot.location };
  let look = { ...shot.facingLocation };
  if (sky) {
    cam.y = Math.min(cam.y, feet.y + 0.6);
    look = { x: look.x, y: Math.max(look.y, feet.y + 2.2), z: look.z };
  }
  cam.y = Math.max(cam.y, feet.y - 0.3);
  const d = Math.hypot(cam.x - look.x, cam.y - look.y, cam.z - look.z);
  if (d > 0.01) {
    const steps = Math.ceil(d / 0.25);
    let clear = cam;
    for (let i = 1; i <= steps; i++) {
      const k = i / steps; // from the subject outwards
      const pt = { x: look.x + (cam.x - look.x) * k, y: look.y + (cam.y - look.y) * k, z: look.z + (cam.z - look.z) * k };
      if (isSolid(Math.floor(pt.x), Math.floor(pt.y), Math.floor(pt.z))) {
        const back = Math.max(1.2 / d, (i - 2) / steps);
        clear = { x: look.x + (cam.x - look.x) * back, y: look.y + (cam.y - look.y) * back, z: look.z + (cam.z - look.z) * back };
        break;
      }
    }
    cam = clear;
  }
  return { location: cam, facingLocation: look };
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
