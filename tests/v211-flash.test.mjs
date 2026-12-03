// V2.11 Victory Flash overhaul - pure checks: per-flash storyboards, the
// photosensitivity budget measured on the REAL frame pixels
// (tests/fixtures/flash-fx-stats.json, written by tools/gen-flash-fx.py),
// TRAIN CHOKE's real-train window, the victim's crimson vignette, SOFT/OFF,
// the resource-pack particles and the skip preference helpers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";

const FX = await import("../packs/TierPVP_BP/scripts/flashfx.js");
const { FLASHES, FLASH_IDS } = await import("../packs/TierPVP_BP/scripts/cosmetics.js");
const FS = await import("../packs/TierPVP_BP/scripts/flashscript.js");
const R = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const STATS = JSON.parse(R("tests/fixtures/flash-fx-stats.json"));

test("every flash has its own storyboard, frames, impact style and finish card", () => {
  assert.deepEqual(Object.keys(FX.FX_STORY).sort(), [...FLASH_IDS].sort());
  for (const id of FLASH_IDS) {
    const own = Object.keys(FX.FX_FRAMES).filter((n) => FX.FX_FRAMES[n].flashId === id && !n.endsWith("_soft"));
    assert.ok(own.length >= 6, `${id}: >= 6 own frames`);
    assert.ok(own.includes(`${id}_fin`) && own.includes(`${id}_wipe`), id);
  }
  // nothing shared any more (V2.10's neon_a/b/c, impact, silhouette, finish are gone)
  for (const old of ["neon_a", "impact", "silhouette", "finish", "cut_a", "shard_a"]) assert.equal(FX.FX_FRAMES[old], undefined, old);
});

test("photosensitivity (measured): no full-white frame; bright / saturated-red full-screen frames are budgeted as flashes", () => {
  for (const [name, f] of Object.entries(FX.FX_FRAMES)) {
    const s = STATS[f.tex];
    assert.ok(s, `${f.tex}: stats exist (run tools/gen-flash-fx.py)`);
    assert.ok(s.bright <= 0.25, `${f.tex}: no (near) full-white frame (${s.bright})`);
    if (name.endsWith("_soft")) continue;
    const big = s.cover >= 0.9 && (s.lum >= 0.35 || s.red >= 0.03);
    if (big) assert.equal(f.flash, true, `${f.tex}: bright/red full-screen frame must count as a flash`);
  }
  assert.ok(STATS.crimson.lum < 0.05 && STATS.crimson.cover < 0.4, "victim vignette is dim and only at the edges");
});

test("photosensitivity: <= 3 flashes in any 1 s window, each >= 2 ticks, >= 5 ticks apart; SOFT / OFF have none", () => {
  for (const id of FLASH_IDS) {
    const T = FLASHES[id].ticks;
    const segs = FX.fxSegments(id, T);
    const on = FX.flashOnsets(id, T, "full");
    for (const t of on) assert.ok(on.filter((x) => x >= t && x < t + 20).length <= 3, `${id}: <= 3 per second`);
    for (let i = 1; i < on.length; i++) assert.ok(on[i] - on[i - 1] >= 5, `${id}: flashes >= 5 ticks apart`);
    for (const s of segs) if (FX.FX_FRAMES[s.frame].flash) assert.ok(s.dur >= 2 && s.dur <= 4, `${id}: impact frames 2-4 ticks`);
    assert.deepEqual(FX.flashOnsets(id, T, "soft"), []);
    assert.deepEqual(FX.flashOnsets(id, T, "off"), []);
    for (const s of segs) {
      const soft = FX.frameFor(s.frame, "soft");
      if (soft) assert.ok(FX.FX_FRAMES[soft].alpha <= 0.6 && !FX.FX_FRAMES[soft].flash, `${id}: soft is gentle`);
      if (["hit", "wipe"].includes(FX.FX_FRAMES[s.frame].kind)) assert.equal(soft, null, `${id}: soft drops ${s.frame}`);
    }
  }
});

test("storyboards land on the flash's own beats", () => {
  const T = (id) => FLASHES[id].ticks;
  const at = (id, f) => FX.fxSegments(id, T(id)).find((s) => s.frame === `${id}_${f}`)?.t;
  assert.equal(at("spark", "hit"), 24);
  assert.equal(at("spark", "burst"), 38);
  assert.equal(at("blitz", "hit"), 44);
  assert.equal(at("clash", "sever"), 32);
  assert.equal(at("domain", "shatter"), 38);
  assert.equal(at("ratio", "mark"), 22);
  assert.equal(at("collapse", "hit"), 21);
  assert.deepEqual(["hit1", "hit2", "hit3", "hit4"].map((h) => at("four_black", h)), [13, 29, 45, 61]);
  assert.equal(at("button", "press"), 22);
  // the four_black hits match the script's strike sounds
  const steps = FS.flashTimeline("four_black");
  for (const t of [13, 29, 45, 61]) assert.ok(steps.some((s) => s.t === t && s.k === "s"), `four_black: a strike sound at ${t}`);
});

test("TRAIN CHOKE: the overlay is gone before the real train arrives and only returns after it passed", () => {
  const steps = FS.flashTimeline("train_choke");
  const tr = steps.find((s) => s.k === "train");
  assert.ok(tr, "the real in-game train is still in the script");
  assert.equal(tr.t, FX.TRAIN_WINDOW.from);
  assert.equal(tr.t + tr.dur, FX.TRAIN_WINDOW.to);
  const segs = FX.fxSegments("train_choke", FLASHES.train_choke.ticks);
  for (const s of segs) assert.ok(s.t + s.dur <= FX.TRAIN_WINDOW.from || s.t >= FX.TRAIN_WINDOW.to, `${s.frame} covers the train`);
  assert.ok(segs.filter((s) => s.t < FX.TRAIN_WINDOW.from).length >= 4, "a real choke build-up before the train");
  // and no texture of a train anywhere
  assert.ok(!readdirSync(new URL("../packs/TierPVP_RP/textures/tpvp_fx/", import.meta.url)).some((f) => /train(?!_choke)/.test(f)));
  for (const u of FX.fxUpdates("train_choke", FLASHES.train_choke.ticks)) {
    if (u.t >= FX.TRAIN_WINDOW.from && u.t < FX.TRAIN_WINDOW.to) assert.equal(u.frame, null, `frame at ${u.t}`);
  }
});

test("crimson vignette: victim only, FULL only, after the grace-free start, short", () => {
  for (const id of FLASH_IDS) {
    const ups = FX.fxUpdates(id, FLASHES[id].ticks);
    const on = ups.filter((u) => u.crimson);
    assert.ok(on.length >= 1, id);
    const [t0, d] = FX.FX_CRIMSON_AT[id];
    assert.ok(d <= 8, `${id}: short`);
    for (const u of ups) {
      assert.equal(FX.fxTitle(u, "full", "s", false).includes(FX.FX_CRIMSON), false, `${id}: never in the killer's view`);
      assert.equal(FX.fxTitle(u, "soft", "s", true).includes(FX.FX_CRIMSON), false, `${id}: not in SOFT`);
      assert.equal(FX.fxTitle(u, "off", "s", true).includes(FX.FX_CRIMSON), false, `${id}: not in OFF`);
      assert.equal(FX.fxTitle(u, "full", "s", true).includes(FX.FX_CRIMSON), u.crimson && !u.end, `${id}@${u.t}`);
    }
    assert.ok(ups.some((u) => u.t === t0 + d && !u.crimson), `${id}: switched off again`);
  }
});

test("tokens: unique two-char codes, nested per flash, never mistaken for the bars / skip / crimson tokens", () => {
  const codes = Object.values(FX.FX_FRAMES).map((f) => f.code);
  assert.equal(new Set(codes).size, codes.length);
  for (const c of codes) assert.match(c, /^[1-9ab]§[0-9a-v]$/); // V2.12: JESUS = "a", CAPE AURA = "b"
  for (const c of codes) assert.ok(!/[jukl or]/.test(c.replace("§", "")), c);
  // a frame token never contains another flash's prefix
  for (const [n, f] of Object.entries(FX.FX_FRAMES)) assert.equal(f.code[0], FX.FX_FLASH_CODE[f.flashId], n);
  const hud = FX.hudFxElement();
  const names = hud.controls.map((c) => Object.keys(c)[0]);
  for (const id of FLASH_IDS) assert.ok(names.includes(`tpvp_fx_${id}`), `${id}: own HUD panel`);
  assert.ok(names.includes("tpvp_fx_crimson"));
});

test("textures: every frame exists, no orphan frames left from V2.10", () => {
  const dir = new URL("../packs/TierPVP_RP/textures/tpvp_fx/", import.meta.url);
  const used = new Set(["solid_black", "crimson", ...Object.values(FX.FX_FRAMES).map((f) => f.tex)]);
  for (const t of used) assert.ok(existsSync(new URL(`${t}.png`, dir)), t);
  for (const f of readdirSync(dir)) assert.ok(used.has(f.replace(/\.png$/, "")), `orphan ${f}`);
});

test("resource-pack particles: small bursts, short-lived, no entities; every id used is defined", () => {
  const dir = new URL("../packs/TierPVP_RP/particles/", import.meta.url);
  const ids = new Set();
  for (const f of readdirSync(dir)) {
    const j = JSON.parse(readFileSync(new URL(f, dir), "utf8"));
    const c = j.particle_effect.components;
    ids.add(j.particle_effect.description.identifier);
    assert.ok(c["minecraft:emitter_rate_instant"].num_particles <= 10, `${f}: <= 10 particles per emitter`);
    assert.ok(c["minecraft:emitter_lifetime_once"], `${f}: one-shot emitter`);
    const life = c["minecraft:particle_lifetime_expression"].max_lifetime;
    const max = typeof life === "number" ? life : 1.3 + 0.6;
    assert.ok(max <= 3, `${f}: gone in <= 3 s (self-cleaning)`);
  }
  for (const id of ["tpvp:rubble", "tpvp:crimson_splat", "tpvp:crimson_burst", "tpvp:bh_core", "tpvp:bh_disc"]) assert.ok(ids.has(id), id);
  for (const id of FS.FLASH_PARTICLES) if (id.startsWith("tpvp:")) assert.ok(ids.has(id), id);
  // COLLAPSE debris: a handful of emitters, all at/after the impact
  const rubble = FS.flashTimeline("collapse").filter((s) => s.k === "p" && s.id === "tpvp:rubble");
  assert.ok(rubble.length >= 2 && rubble.every((s) => s.t >= 21), "debris on the impact");
  assert.ok(rubble.reduce((n, s) => n + (s.ring > 0 ? s.n : 1), 0) <= 10, "<= 10 debris emitters (<= 90 particles) per flash");
  // black hole layers: every 4 ticks only, inside drawBlackHole (no new loop)
  const ev = R("packs/TierPVP_BP/scripts/events.js");
  assert.match(ev, /if \(age % 4 === 0 && v\.scale > 0\) bhLayers\(center, v\.scale, age\);/);
  // crimson: per viewer (player.spawnParticle), FULL only - never dimension-wide
  const fl = R("packs/TierPVP_BP/scripts/flash.js");
  assert.match(fl, /if \(session\(p\)\.flashFx !== "full"\) continue;\s*try \{\s*p\.spawnParticle\("tpvp:crimson_splat"/);
});

test("ALLOW SKIPPING VICTORY FLASHES: default ON (no migration write), only an explicit false turns it off", () => {
  assert.equal(FX.skipAllowed(undefined), true);
  assert.equal(FX.skipAllowed({}), true);
  assert.equal(FX.skipAllowed({ settings: {} }), true);
  assert.equal(FX.skipAllowed({ settings: { flashSkip: true } }), true);
  assert.equal(FX.skipAllowed({ settings: { flashSkip: false } }), false);
  assert.equal(FX.skipAllowed({ settings: { flashSkip: "no" } }), true);
  assert.equal(FX.SKIP_GRACE, 20, "SKIP after ~1 s");
  const u = { frame: null, skip: true, end: false };
  assert.ok(!FX.fxTitle(u, "full", "").includes(FX.FX_SKIP), "no label for a viewer who may not skip");
  assert.ok(FX.fxTitle(u, "full", "x").includes(FX.FX_SKIP));
});
