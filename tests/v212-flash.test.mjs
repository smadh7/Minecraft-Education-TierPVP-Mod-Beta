// V2.12 Victory Flash work: JESUS (LT2, victim POV) and the re-paced TRAIN CHOKE.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const FX = await import("../packs/TierPVP_BP/scripts/flashfx.js");
const FS = await import("../packs/TierPVP_BP/scripts/flashscript.js");
const { FLASHES, grantTierFlashes, hasFlash, equipFlash, cosOf } = await import("../packs/TierPVP_BP/scripts/cosmetics.js");
const { CONFIG } = await import("../packs/TierPVP_BP/scripts/config.js");
const { FLASH_SKY } = await import("../packs/TierPVP_BP/scripts/skyframe.js");

const prof = (o = {}) => ({ id: "p1", name: "P", elo: 1000, peak: 1000, kills: 20, placed: true, ...o });

test("JESUS: a real flash with its own code, storyboard, sky, crimson and art", () => {
  const def = FLASHES.jesus;
  assert.ok(def && !def.free);
  assert.equal(def.tier, "LT2");
  assert.match(def.how, /LT2/, "the collection shows the requirement");
  assert.ok(def.ticks <= CONFIG.v24.flash.maxTicks);
  assert.equal(FX.FX_FLASH_CODE.jesus, "a");
  assert.equal(FLASH_SKY.jesus, "gold");
  const segs = FX.fxSegments("jesus", def.ticks).map((s) => s.frame);
  // beginning -> impacts -> the slipper -> wake up -> the flying figure -> finish
  const order = ["jesus_wipe", "jesus_smack1", "jesus_smack2", "jesus_slipper", "jesus_slap", "jesus_stars", "jesus_wake", "jesus_jesus", "jesus_fin"];
  // V2.13: the key beats still play in this order; the extra frames are the V2.13 in-betweens
  assert.deepEqual(segs.filter((f) => order.includes(f)), order);
  assert.deepEqual(segs.filter((f) => !order.includes(f)), ["jesus_reel", "jesus_glimpse", "jesus_swing", "jesus_dawn"]);
  assert.equal(FX.FX_FRAMES.jesus_slap.flash, true, "the slap counts against the photosensitivity budget");
  assert.ok(FX.FX_CRIMSON_AT.jesus);
});

test("JESUS: the victim's view only - the killer never gets the victim's overlay", () => {
  const ups = FX.fxUpdates("jesus", FLASHES.jesus.ticks).filter((u) => u.frame);
  assert.ok(ups.length >= 8);
  for (const u of ups) {
    const victim = FX.fxTitle(u, "full", "", true);
    const killer = FX.fxTitle(u, "full", "", false);
    const code = FX.FX_FRAMES[FX.frameFor(u.frame, "full")].code;
    assert.ok(victim.includes(`${FX.FX_MARK}§${code}`), `victim sees ${u.frame}`);
    assert.ok(!killer.includes(`§${code}`), `killer does not see ${u.frame}`);
  }
  // other flashes are unchanged: both sides see the frames
  const sp = FX.fxUpdates("spark", FLASHES.spark.ticks).find((u) => u.frame);
  assert.equal(FX.fxTitle(sp, "full", "", false), FX.fxTitle(sp, "full", "", true));
  // victim-only cameras for the POV, a killer-only camera for the killer; both from tick 0
  const tl = FS.flashTimeline("jesus");
  const cams = tl.filter((s) => s.k === "cam");
  assert.ok(cams.some((c) => c.t === 0 && c.who === "v" && c.from === "A"), "victim: first-person shot at their own face");
  assert.ok(cams.some((c) => c.t === 0 && c.who === "k"), "killer: own shot");
  assert.ok(cams.every((c) => c.who === "v" || c.who === "k"), "no shared shot hands the killer the victim's view");
  // flash.js honours the filter
  const src = readFileSync(new URL("../packs/TierPVP_BP/scripts/flash.js", import.meta.url), "utf8");
  assert.match(src, /st\.who === "v" && p\.id !== run\.victimId\) \|\| \(st\.who === "k" && p\.id === run\.victimId\)/);
});

test("JESUS: SOFT drops the impacts, OFF shows nothing", () => {
  for (const f of ["jesus_smack1", "jesus_smack2", "jesus_slap", "jesus_wipe"]) assert.equal(FX.frameFor(f, "soft"), null, f);
  assert.ok(FX.frameFor("jesus_jesus", "soft"));
  for (const u of FX.fxUpdates("jesus", FLASHES.jesus.ticks)) if (u.frame) assert.equal(FX.frameFor(u.frame, "off"), null);
});

test("JESUS unlock: at LT2+, retroactive, once, never before placement, kept after an Elo drop", () => {
  const low = prof({ elo: 1100, peak: 1100 });
  assert.deepEqual(grantTierFlashes(low), []);
  assert.equal(hasFlash(low, "jesus"), false);
  const lt2 = prof({ elo: 1150, peak: 1150 });
  assert.deepEqual(grantTierFlashes(lt2), ["jesus"]);
  assert.deepEqual(grantTierFlashes(lt2), [], "never granted twice");
  assert.equal(cosOf(lt2).flashes.filter((f) => f === "jesus").length, 1);
  assert.ok(equipFlash(lt2, "jesus"));
  // retroactive for a high-tier player (an old V2.11 profile with other flashes kept)
  const old = prof({ elo: 1900, peak: 2050, cos: { title: "x", flash: "train_choke", titles: ["x"], flashes: ["train_choke"], companion: "", companions: [] } });
  assert.deepEqual(grantTierFlashes(old), ["jesus"]);
  assert.deepEqual(cosOf(old).flashes, ["train_choke", "jesus"], "nothing overwritten");
  assert.equal(cosOf(old).flash, "train_choke", "equipped flash untouched");
  // peak counts: dropped below LT2 after reaching it
  assert.deepEqual(grantTierFlashes(prof({ elo: 1000, peak: 1200 })), ["jesus"]);
  // placement players never get it
  assert.deepEqual(grantTierFlashes(prof({ elo: 1300, peak: 1300, placed: false, kills: 0 })), []);
  // a damaged profile never throws
  assert.deepEqual(grantTierFlashes(undefined), []);
  assert.deepEqual(grantTierFlashes(prof({ elo: "bad", peak: null })), []);
});

test("JESUS unlock is wired into join, kills (feed), the achievement check and the minute check", () => {
  const src = readFileSync(new URL("../packs/TierPVP_BP/scripts/quests.js", import.meta.url), "utf8");
  assert.equal((src.match(/grantTierFlashes\(p\)/g) ?? []).length, 4);
  assert.match(src, /if \(res\.changed \|\| ach\.length \|\| tf\.length(?: \|\| paid\.total)?\) save\(p\);/ /* V2.13: + quest Elo in the same write */);
});

test("TRAIN CHOKE V2.12 pacing: slower build-up, real train untouched by overlays, one clear impact", () => {
  const def = FLASHES.train_choke;
  assert.equal(def.ticks, 112);
  const tl = FS.flashTimeline("train_choke");
  const tr = tl.find((s) => s.k === "train");
  assert.equal(tr.t, FX.TRAIN_WINDOW.from);
  assert.equal(tr.t + tr.dur, FX.TRAIN_WINDOW.to);
  assert.ok(tr.t >= 36, "at least 1.8 s of build-up before the train");
  assert.ok(tr.cars <= 5, "less clutter");
  const segs = FX.fxSegments("train_choke", def.ticks);
  const pre = segs.filter((s) => s.t < FX.TRAIN_WINDOW.from && !/wipe/.test(s.frame));
  assert.ok(pre.filter((s) => !FX.FX_FRAMES[s.frame].flash).every((s) => s.dur >= 6), "calm build-up cuts (>= 6 ticks)");
  assert.equal(tl.filter((s) => s.k === "p" && s.id === "minecraft:huge_explosion_emitter").length, 1, "one impact");
  const blast = tl.find((s) => s.k === "p" && s.id === "minecraft:huge_explosion_emitter");
  const slam = segs.find((s) => s.frame === "train_choke_slam");
  assert.ok(slam.t > FX.TRAIN_WINDOW.to && slam.t < blast.t, "the slam frame lands between the hurl and the blast");
  assert.ok(blast.t < def.ticks - FS.END_FADE_LEAD - 10, "time to breathe before the end fade");
});

test("V2.12 pacing pass: no overlapping frames, a held build-up before the first impact, hit ticks unchanged", async () => {
  const FX = await import("../packs/TierPVP_BP/scripts/flashfx.js");
  const HIT_TICKS = { spark: 24, blitz: 44, clash: 32, domain: 38, ratio: 33, collapse: 21, four_black: 13, button: 22, train_choke: 6, jesus: 5, cape_aura: 14 };
  for (const [id, story] of Object.entries(FX.FX_STORY)) {
    for (let i = 0; i + 1 < story.length; i++) assert.ok(story[i][0] + story[i][2] <= story[i + 1][0], `${id}: ${story[i][1]} ends before ${story[i + 1][1]}`);
    const firstHit = story.find(([, f]) => FX.FX_FRAMES[`${id}:${f}`]?.kind === "hit" || /hit|smack|grab|stomp|press|sever|shatter|crit/.test(f));
    if (HIT_TICKS[id] !== undefined) assert.equal(firstHit?.[0], HIT_TICKS[id], `${id}: first impact still on its script tick`);
    // build-up: the longest non-wipe frame before the first impact holds >= 6 ticks (slower, readable anticipation)
    // (flash-flagged frames - e.g. BUTTON's reveal - must stay 2-4 ticks for photosensitivity: not counted)
    const flagged = new Set((FX.FX_FRAME_KINDS?.[id] ?? []).filter((k) => k[2]).map((k) => k[0]));
    const pre = story.filter(([t, f]) => t < firstHit[0] && f !== "wipe" && !flagged.has(f) && !(id === "button" && f === "reveal"));
    if (pre.length) assert.ok(Math.max(...pre.map((x) => x[2])) >= 6, `${id}: held build-up frame`);
  }
});
