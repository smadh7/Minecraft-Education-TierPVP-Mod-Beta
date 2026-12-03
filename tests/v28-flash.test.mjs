// V2.8 Victory Flash overhaul: smoother arm / hand animation data, the new
// TRAIN CHOKE flash (train props, choreography, unlock), and cutscene sky
// framing (per-player fog backdrop + camera framing). Pure data / geometry +
// wiring checks - the look of it MUST still be checked in Minecraft Education.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { world } from "@minecraft/server";

const handlers = {};
const capture = (scope) => new Proxy({}, { get: (_t, name) => ({ subscribe: (f) => ((handlers[`${scope}.${String(name)}`] ??= []).push(f), f), unsubscribe: () => {} }) });
world.beforeEvents = capture("before");
world.afterEvents = capture("after");

const FA = await import("../packs/TierPVP_BP/scripts/flashanims.js");
const FS = await import("../packs/TierPVP_BP/scripts/flashscript.js");
const SK = await import("../packs/TierPVP_BP/scripts/skyframe.js");
const { FLASHES, FLASH_IDS } = await import("../packs/TierPVP_BP/scripts/cosmetics.js");
const { QUESTS } = await import("../packs/TierPVP_BP/scripts/questlogic.js");
const { CONFIG } = await import("../packs/TierPVP_BP/scripts/config.js");
const R = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const src = (f) => R(`packs/TierPVP_BP/scripts/${f}`);

test("animation overhaul: smooth catmull-rom keys, strikes have anticipation + follow-through + wrist", () => {
  const file = JSON.parse(R("packs/TierPVP_RP/animations/flash.animation.json"));
  for (const a of Object.values(file.animations))
    for (const b of Object.values(a.bones)) for (const k of Object.values(b.rotation)) assert.equal(k.lerp_mode, "catmullrom");
  for (const name of Object.keys(FS.STRIKES)) {
    const a = FA.FLASH_ANIMS[name];
    const arm = [a.bones.rightArm, a.bones.leftArm].filter(Boolean).sort((x, y) => y.length - x.length)[0]; // the striking arm
    assert.ok(arm.length >= 5, `${name}: rest, wind-up, contact, follow-through, rest (${arm.length} keys)`);
    const contact = FS.STRIKES[name];
    assert.ok(arm.some((k) => k[0] < contact && k[0] > 0), `${name}: anticipation before contact`);
    assert.ok(arm.some((k) => k[0] > contact && k[0] < a.len), `${name}: follow-through after contact`);
    assert.ok(Object.keys(a.bones).length >= 3, `${name}: more than just the striking arm moves`);
  }
  const wrists = Object.entries(FA.FLASH_ANIMS).filter(([, a]) => a.bones.rightItem);
  assert.ok(wrists.length >= 12, "hand / wrist movement on the weapon strikes");
  for (const [k, a] of wrists) assert.equal(a.who, "k", `${k}: only the killer's held item is animated`);
});

test("TRAIN CHOKE: a real flash (unlockable, inside the cap, killer + victim choreography, contact sync)", () => {
  const def = FLASHES.train_choke;
  assert.ok(def && !def.free);
  assert.ok(def.ticks <= CONFIG.v24.flash.maxTicks);
  assert.equal(FLASH_IDS.length, 11); // V2.12: + JESUS, CAPE AURA
  const q = QUESTS.find((x) => x.id === "express_line");
  assert.deepEqual(q.rewards.flashes, ["train_choke"]);
  const tl = FS.flashTimeline("train_choke");
  const tr = tl.filter((s) => s.k === "train");
  assert.equal(tr.length, 1);
  assert.ok(tr[0].t + tr[0].dur < def.ticks - FS.END_FADE_LEAD, "the train is gone before the end fade");
  for (const n of ["k_grab", "k_choke_lift", "k_grind", "k_hurl", "k_dust_hands", "a_choked", "a_grind", "a_hurled"]) assert.ok(tl.some((s) => s.k === "anim" && s.name === n), n);
  assert.ok(tl.filter((s) => s.k === "cam" && s.sky).length >= 3, "sky-framed shots");
  for (const s of tl) if (s.k === "s") assert.ok(FS.FLASH_SOUNDS.has(s.id), s.id);
  // no copyrighted dialogue: subtitles are the flash name / a stage direction only
  for (const s of tl.filter((x) => x.k === "sub")) assert.match(s.text, /TRAIN CHOKE|\*distant horn\*/);
});

test("TRAIN CHOKE: train path runs along the track behind the actor, cars spaced and facing the frame", () => {
  const frame = FS.flashFrame({ x: 0, y: 64, z: 0 }, { x: 0, y: 64, z: 4 }, 0);
  const st = { lane: 1.6, u: 0, from: -40, to: 40, cars: 5, gap: 7.4, dur: 40 };
  const path = FS.trainPath(frame, st);
  assert.equal(path.length, 41);
  assert.equal(path[0].length, 5);
  const A = frame.A;
  for (const row of path)
    for (const c of row) {
      // always `lane` blocks behind the actor along f
      const df = (c.pos.x - A.x) * frame.f.x + (c.pos.z - A.z) * frame.f.z;
      assert.ok(Math.abs(df - 1.6) < 1e-6);
      assert.equal(c.pos.y, A.y);
    }
  const r = (c) => (c.pos.x - A.x) * frame.r.x + (c.pos.z - A.z) * frame.r.z;
  assert.ok(Math.abs(r(path[0][0]) + 40) < 1e-6 && Math.abs(r(path[40][0]) - 40) < 1e-6, "head car crosses from -40 to +40");
  assert.ok(Math.abs(r(path[10][0]) - r(path[10][1]) - 7.4) < 1e-6, "cars follow 7.4 blocks apart");
  // entity + client entity + model + texture exist
  const bp = JSON.parse(R("packs/TierPVP_BP/entities/train_car.json"))["minecraft:entity"];
  assert.equal(bp.description.identifier, FS.TRAIN_TYPE);
  assert.equal(bp.components["minecraft:physics"].has_collision, false);
  assert.equal(bp.components["minecraft:damage_sensor"].triggers[0].deals_damage, "no");
  assert.ok(R("packs/TierPVP_RP/entity/train_car.entity.json").includes("geometry.tpvp.train_car"));
  assert.ok(R("packs/TierPVP_RP/models/entity/tpvp_pets.geo.json").includes("geometry.tpvp.train_car"));
  assert.ok(existsSync(new URL("../packs/TierPVP_RP/textures/entity/tpvp/train_car.png", import.meta.url)));
});

test("TRAIN CHOKE props are always cleaned up (restore, end of path, orphan sweep)", () => {
  const f = src("flash.js");
  assert.match(f, /removeProps\(run\); \/\/ V2\.8 train cars/, "restore removes them");
  assert.match(f, /if \(i === path\.length - 1\) removeProps\(run\)/, "removed when the train has passed");
  assert.match(f, /e\.addTag\(FLASH_TAG\)/);
  assert.match(f, /\(r\.props \?\? \[\]\)\.map/, "the sweep keeps only live props; leftovers (restart) are removed");
});

test("sky framing: fog backdrop per viewer, popped on every ending; shots framed (floor, walls, sky)", () => {
  for (const id of Object.values(SK.SKY_FOGS)) {
    const file = `packs/TierPVP_RP/fogs/${id.replace("tpvp:", "tpvp_")}.json`;
    const j = JSON.parse(R(file));
    assert.equal(j["minecraft:fog_settings"].description.identifier, id);
    assert.ok(j["minecraft:fog_settings"].distance.air.fog_start >= 12, "subjects stay sharp");
  }
  for (const id of FLASH_IDS) assert.ok(SK.SKY_FOGS[SK.FLASH_SKY[id]], `${id}: has a sky`);
  const cmds = [];
  const p = { runCommand: (c) => (cmds.push(c), { successCount: 1 }) };
  assert.equal(SK.pushSky(p, "dusk"), true);
  SK.popSky(p);
  assert.deepEqual(cmds, ["fog @s remove tpvp_cutscene", "fog @s push tpvp:cutscene_dusk tpvp_cutscene", "fog @s remove tpvp_cutscene"]);
  assert.equal(SK.pushSky({ runCommand() { throw new Error("no fog"); } }, "dusk"), false, "never throws");
  // wiring: flash push/pop, rank-up cutscene, Cosmic cutscene
  assert.match(src("flash.js"), /pushSky\(p, FLASH_SKY\[o\.flashId\]/);
  assert.match(src("flash.js"), /popSky\(p\); \/\/ V2\.8 cutscene backdrop/);
  assert.match(src("rankfx.js"), /pushSky\(player, "gold"\)/);
  assert.match(src("rankfx.js"), /popSky\(p\)/);
  assert.match(src("events.js"), /pushSky\(p, "night"\)/);
  assert.match(src("events.js"), /releaseInput\(p, OWNERS\.cosmic\);\n  popSky\(p\)/);

  // frameShot
  const feet = { x: 0, y: 64, z: 0 };
  const none = () => false;
  const under = FS.frameShot({ location: { x: 3, y: 60, z: 0 }, facingLocation: { x: 0, y: 65, z: 0 } }, feet, none);
  assert.ok(under.location.y >= 63.7, "never under the floor");
  const wall = (x) => x === 2; // a wall at x = 2
  const pulled = FS.frameShot({ location: { x: 5, y: 65, z: 0.5 }, facingLocation: { x: 0, y: 65, z: 0.5 } }, feet, wall);
  assert.ok(pulled.location.x < 2, `pulled in front of the wall (${pulled.location.x})`);
  assert.ok(Math.hypot(pulled.location.x, pulled.location.z - 0.5) >= 1.19, "but not into the face");
  const sky = FS.frameShot({ location: { x: 3, y: 67, z: 0 }, facingLocation: { x: 0, y: 65, z: 0 } }, feet, none, true);
  assert.ok(sky.location.y <= 64.6 && sky.facingLocation.y >= 66.2, "low camera, looking up into the sky");
  const free = FS.frameShot({ location: { x: 3, y: 65, z: 0 }, facingLocation: { x: 0, y: 65, z: 0 } }, feet, none);
  assert.deepEqual(free.location, { x: 3, y: 65, z: 0 }, "a clear shot is untouched");
});
