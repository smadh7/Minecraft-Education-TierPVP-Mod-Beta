// =============================================================================
//  V2.10 Victory Flash screen effects + SKIP (pure, unit tested).
//
//  Minecraft cannot show HTML / CSS. The "anime edit" look (neon strips,
//  impact frame, silhouette, geometric shards, finish frame) is pre-rendered
//  into resource-pack textures (tools/gen-flash-fx.py ->
//  packs/TierPVP_RP/textures/tpvp_fx/) and shown FULL SCREEN by the resource
//  pack HUD (ui/hud_screen.json, "tpvp_flash_fx"). The script picks the frame
//  through the title channel: the title string carries invisible colour-code
//  tokens that the HUD tests for (the same technique as the V2.4.1 flash
//  prompt). No per-tick loop: one title per frame change, ~15 per flash.
//
//  This module only knows WHAT to show WHEN (pure data); flash.js sends it.
//  The resource-pack HUD is generated from FX_FRAMES (hudFxControls), so
//  the tokens can never drift apart (tests compare the file to it).
// =============================================================================

/** Every overlay title starts with this (hidden from the vanilla centre title). */
export const FX_MARK = "§j§f§u";
/** Letterbox bars on. */
export const FX_BARS = "§j§u§b";
/** SKIP label on (the visible label text follows after §r). */
export const FX_SKIP = "§j§u§s";
/** Empty overlay title: everything hidden (used to clear). */
export const FX_CLEAR = FX_MARK;

/** Viewer setting (profile.settings.flashFx). Absent = "full". */
export const FX_INTENSITIES = Object.freeze(["full", "soft", "off"]);

/** Ticks after the start before SKIP is shown / accepted (the press that STARTED the flash never skips it). */
export const SKIP_GRACE = 10;

/**
 * Overlay frames. `code` = the single colour-code char after FX_MARK (never
 * "j"/"u", so FX_BARS / FX_SKIP can't be mistaken for a frame).
 * `flash` = a high-contrast full-screen frame (photosensitivity budget).
 * `soft` = the frame used at "soft" intensity (null = none).
 */
export const FX_FRAMES = Object.freeze({
  cut_a: { code: "1", tex: "cut_a", alpha: 1, flash: false, soft: null },
  cut_b: { code: "2", tex: "cut_b", alpha: 1, flash: false, soft: null },
  impact: { code: "3", tex: "impact", alpha: 0.9, flash: true, soft: null },
  neon_a: { code: "4", tex: "neon_a", alpha: 0.95, flash: false, soft: "neon_a_soft" },
  neon_b: { code: "5", tex: "neon_b", alpha: 0.95, flash: false, soft: "neon_b_soft" },
  neon_c: { code: "6", tex: "neon_c", alpha: 0.95, flash: false, soft: "neon_c_soft" },
  silhouette: { code: "7", tex: "silhouette", alpha: 0.95, flash: true, soft: null },
  shard_a: { code: "8", tex: "shard_a", alpha: 1, flash: false, soft: null },
  shard_b: { code: "9", tex: "shard_b", alpha: 1, flash: false, soft: null },
  finish: { code: "a", tex: "finish", alpha: 1, flash: false, soft: "finish_soft" },
  neon_a_soft: { code: "b", tex: "neon_a", alpha: 0.4, flash: false, soft: "neon_a_soft" },
  neon_b_soft: { code: "c", tex: "neon_b", alpha: 0.4, flash: false, soft: "neon_b_soft" },
  neon_c_soft: { code: "d", tex: "neon_c", alpha: 0.4, flash: false, soft: "neon_c_soft" },
  finish_soft: { code: "e", tex: "finish", alpha: 0.55, flash: false, soft: "finish_soft" },
});
export const FX_TEXTURE_DIR = "textures/tpvp_fx";

/**
 * Impact cues per flash (ticks): `hit` = first big contact, `big` = the
 * finishing blow, `extra` = further impact frames. Taken from each flash's
 * own timeline (the strike sounds / launch), so the frames land on the hits.
 */
export const FX_CUES = Object.freeze({
  spark: { hit: 24, big: 38 },
  blitz: { hit: 7, big: 44 },
  clash: { hit: 32, big: 44 },
  domain: { hit: 39, big: 57 },
  ratio: { hit: 24, big: 33 },
  collapse: { hit: 21, big: 42 },
  four_black: { hit: 13, extra: [29, 45], big: 61 },
  train_choke: { hit: 6, big: 60 },
  button: { hit: 46, big: 54 },
});

/** Last tick with any overlay (the standard end fade is fully black from here on). */
export function fxEndTick(total) {
  return Math.max(SKIP_GRACE + 1, total - 2);
}

/**
 * Storyboard: transition -> impact -> neon sweeps -> silhouette -> impact ->
 * geometric shards -> finish -> (end fade). Segments never overlap and are
 * at least 2 ticks long; between segments only the letterbox bars show.
 * @param {string} flashId
 * @param {number} total flash length in ticks
 * @returns {{t:number, dur:number, frame:string}[]}
 */
export function fxSegments(flashId, total) {
  const cue = FX_CUES[flashId] ?? { hit: Math.round(total * 0.35), big: Math.round(total * 0.6) };
  const end = fxEndTick(total) - 2; // segments end before the end fade turns black
  /** @type {{t:number, dur:number, frame:string}[]} */
  const out = [];
  let cur = 1;
  let silDone = false;
  const put = (t, frame, dur) => {
    const at = Math.max(t, cur);
    if (at + dur > end) return false;
    out.push({ t: at, dur, frame });
    cur = at + dur;
    return true;
  };
  const silhouette = (before) => {
    if (silDone) return;
    const room = before - cur;
    const dur = Math.min(8, room - 2);
    if (dur >= 4 && put(cur + 1, "silhouette", dur)) silDone = true;
  };
  // 1. transition in (diagonal wipe), only if the first hit isn't immediate
  if (cue.hit >= 6) {
    put(1, "cut_a", 2);
    put(3, "cut_b", 2);
  }
  // 2. first hit: impact + the neon sweep
  if (put(cue.hit, "impact", 2)) {
    put(cur, "neon_a", 2);
    put(cur, "neon_b", 2);
    put(cur, "neon_c", 2);
  }
  // 3. extra hits (FOUR BLACK FLASHES) - silhouette goes in the first gap that fits
  for (const x of cue.extra ?? []) {
    silhouette(x);
    put(x, "impact", 2);
  }
  // 4. silhouette before the finishing blow if there is room
  silhouette(cue.big);
  // 5. the finishing blow + geometric shards
  if (put(cue.big, "impact", 2)) {
    put(cur, "shard_a", 3);
    put(cur, "shard_b", 2);
  }
  // 6. otherwise the silhouette right after it (the finish frame keeps >= 5 ticks)
  silhouette(end - 6);
  // 7. finish frame until just before the end fade
  const fStart = Math.max(cur + 1, total - 18);
  if (end - fStart >= 4) put(fStart, "finish", end - fStart);
  return out;
}

/** Frame shown at a given intensity (null = only bars / nothing). */
export function frameFor(frame, intensity) {
  if (!frame) return null;
  if (intensity === "off") return null;
  if (intensity === "soft") return FX_FRAMES[frame]?.soft ?? null;
  return FX_FRAMES[frame] ? frame : null;
}

/**
 * Title updates of one flash: every tick where what a viewer sees changes.
 * @returns {{t:number, frame:string|null, skip:boolean, end:boolean}[]}
 */
export function fxUpdates(flashId, total) {
  const segs = fxSegments(flashId, total);
  const last = fxEndTick(total);
  const ticks = new Set([1, SKIP_GRACE, last]);
  for (const s of segs) {
    ticks.add(s.t);
    ticks.add(s.t + s.dur);
  }
  const frameAt = (t) => segs.find((s) => t >= s.t && t < s.t + s.dur)?.frame ?? null;
  return [...ticks]
    .filter((t) => t >= 1 && t <= last)
    .sort((a, b) => a - b)
    .map((t) => ({ t, frame: t >= last ? null : frameAt(t), skip: t >= SKIP_GRACE && t < last, end: t >= last }));
}

/**
 * The title string for one viewer.
 * @param {{frame:string|null, skip:boolean, end:boolean}} u
 * @param {string} intensity
 * @param {string} skipText visible SKIP label
 */
export function fxTitle(u, intensity, skipText) {
  if (u.end) return FX_CLEAR;
  const f = frameFor(u.frame, intensity);
  let s = FX_MARK;
  if (f) s += `§${FX_FRAMES[f].code}`;
  if (intensity !== "off") s += FX_BARS;
  if (u.skip) s += `${FX_SKIP}§r${skipText}`;
  return s;
}

/** Viewer setting with a safe default (unknown / missing = "full"). */
export function fxIntensity(profile) {
  const v = profile?.settings?.flashFx;
  return FX_INTENSITIES.includes(v) ? v : "full";
}

/** Next value for the menu toggle. */
export function nextIntensity(cur) {
  const i = FX_INTENSITIES.indexOf(cur);
  return FX_INTENSITIES[(i + 1) % FX_INTENSITIES.length];
}

/**
 * Bottom label. The keys are the engine's own Jump / Sneak buttons, so this
 * works with keyboard, controller and touch (the touch jump / sneak buttons).
 * @param {string|undefined} inputMode player.inputInfo.lastInputModeUsed
 */
export function skipText(inputMode) {
  if (inputMode === "KeyboardAndMouse") return "§fSPACE §7or §fSHIFT §8- §fSKIP";
  if (inputMode === "Touch") return "§7Tap §fJUMP §7or §fSNEAK §8- §fSKIP";
  return "§fJUMP §7or §fSNEAK §8- §fSKIP";
}

/** Onsets of high-contrast frames (tests: never more than 3 per second). */
export function flashOnsets(flashId, total, intensity = "full") {
  return fxSegments(flashId, total)
    .map((s) => ({ t: s.t, f: frameFor(s.frame, intensity) }))
    .filter((x) => x.f && FX_FRAMES[x.f].flash)
    .map((x) => x.t);
}

// -----------------------------------------------------------------------------
//  Resource-pack HUD (generated - see tools/gen-flash-hud.mjs)
// -----------------------------------------------------------------------------
const TITLE = "#hud_title_text_string";
const has = (tok) => `(not ((${TITLE} - '${tok}') = ${TITLE}))`;

function visible(expr) {
  return [{ binding_name: TITLE }, { binding_type: "view", source_property_name: expr, target_property_name: "#visible" }];
}

/** The "tpvp_flash_fx" HUD element (full-screen overlay + bottom SKIP label). */
export function hudFxElement() {
  const controls = [];
  for (const side of ["top", "bottom"]) {
    controls.push({
      [`tpvp_fx_bar_${side}`]: {
        type: "image",
        texture: `${FX_TEXTURE_DIR}/solid_black`,
        size: ["100%", "9%"],
        anchor_from: side === "top" ? "top_middle" : "bottom_middle",
        anchor_to: side === "top" ? "top_middle" : "bottom_middle",
        layer: 2,
        bindings: visible(has(FX_BARS)),
      },
    });
  }
  for (const [name, f] of Object.entries(FX_FRAMES)) {
    controls.push({
      [`tpvp_fx_${name}`]: {
        type: "image",
        texture: `${FX_TEXTURE_DIR}/${f.tex}`,
        size: ["100%", "100%"],
        alpha: f.alpha,
        layer: 1,
        bindings: visible(has(`${FX_MARK}§${f.code}`)),
      },
    });
  }
  controls.push({
    tpvp_fx_skip: {
      type: "panel",
      size: ["100%c + 10px", "100%c + 4px"],
      anchor_from: "bottom_middle",
      anchor_to: "bottom_middle",
      offset: [0, -4],
      layer: 5,
      bindings: visible(has(FX_SKIP)),
      controls: [
        { tpvp_fx_skip_bg: { type: "image", texture: "textures/ui/hud_tip_text_background", size: ["100%", "100%"], alpha: 0.7, layer: 1 } },
        { tpvp_fx_skip_text: { type: "label", size: ["default", "default"], text_alignment: "center", shadow: true, layer: 2, text: TITLE, bindings: [{ binding_name: TITLE }] } },
      ],
    },
  });
  return {
    type: "panel",
    size: ["100%", "100%"],
    anchor_from: "center",
    anchor_to: "center",
    layer: 30,
    bindings: visible(`(${has(FX_MARK)} and (not (${TITLE} = '${FX_MARK}')))`),
    controls,
  };
}
