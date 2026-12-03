// =============================================================================
//  V2.11 Victory Flash screen effects + SKIP (pure, unit tested).
//
//  Minecraft cannot show HTML / CSS / video. Every flash's "anime edit" is a
//  storyboard of pre-rendered resource-pack frames (tools/gen-flash-fx.py ->
//  packs/TierPVP_RP/textures/tpvp_fx/{flash}_{frame}.png): its own palette,
//  its own background, a silhouette that acts out THAT flash's choreography,
//  its own impact-frame style and its own finish card. The frames are shown
//  FULL SCREEN by the resource-pack HUD (ui/hud_screen.json, "tpvp_flash_fx")
//  and picked through the title channel: the title carries invisible colour
//  code tokens the HUD tests for (the V2.4.1 / V2.10 technique). No per-tick
//  loop: one title per frame change (~12-16 per flash).
//
//  Each storyboard is timed against the flash's own flashscript.js ticks
//  (the hits, the launch, the fades), so the cuts land on the real impacts.
//  The real in-game action (camera, actors, particles, the TRAIN) plays in
//  the gaps between the cut-ins; TRAIN CHOKE's overlay is over before the
//  real train arrives (tick 22) and only returns after it has passed.
//
//  Token layout:  FX_MARK + "§" + <flash char> + "§" + <frame char>
//  The HUD nests one panel per flash (gated on FX_MARK§<flash char>) so only
//  ~9 bindings are evaluated while no flash of that kind is showing.
// =============================================================================

/** Every overlay title starts with this (hidden from the vanilla centre title). */
export const FX_MARK = "§j§f§u";
/** Letterbox bars on. */
export const FX_BARS = "§j§u§b";
/** SKIP label on (the visible label text follows after §r). */
export const FX_SKIP = "§j§u§s";
/** V2.11: dark-red vignette - the VICTIM's own view at the impact (non-gore, a few ticks). */
export const FX_CRIMSON = "§j§u§m";
/** Empty overlay title: everything hidden (used to clear). */
export const FX_CLEAR = FX_MARK;

/** Viewer setting (profile.settings.flashFx). Absent = "full". */
export const FX_INTENSITIES = Object.freeze(["full", "soft", "off"]);

/**
 * Ticks after the start before SKIP is shown / accepted. V2.11: ~1 s - the
 * press that STARTED the flash never skips it, and a flash that was skipped
 * was still watched for 1 s (Flash Elo).
 */
export const SKIP_GRACE = 20;

/** Ticks a flash must have been watched for to count as "watched" (Flash Elo). */
export const WATCHED_TICKS = 20;

export const FX_TEXTURE_DIR = "textures/tpvp_fx";

// Colour-code chars that are safe as token chars (never j/u = the markers,
// never k/l/o/r = formatting codes).
const CHARS = "0123456789abcdefghimnpqstv";
const SOFT_BASE = 13; // soft variant of frame i uses CHARS[13 + i]

/** Flash -> token char. */
export const FX_FLASH_CODE = Object.freeze({
  spark: "1",
  blitz: "2",
  clash: "3",
  domain: "4",
  ratio: "5",
  collapse: "6",
  four_black: "7",
  train_choke: "8",
  button: "9",
  jesus: "a", // V2.12
  cape_aura: "b", // V2.12
});

/**
 * V2.12: flashes told from the VICTIM's eyes. Their overlay frames are shown
 * only on the victim's screen - the killer (and nobody else) keeps their own
 * view of the 3D scene, never the victim's.
 */
export const FX_VICTIM_POV = Object.freeze(["jesus"]);

/**
 * Frame kinds:
 *   wipe  diagonal transition card (full screen)        - SOFT: dropped
 *   scene opaque cut-in (background + silhouette)        - SOFT: 40% alpha
 *   over  transparent overlay on top of the real world  - SOFT: 50% alpha
 *   hit   manga impact frame (high contrast)            - SOFT: dropped
 *   fin   finish card (vignette + title, world visible)  - SOFT: 60% alpha
 * `flash` = counts against the photosensitivity budget (impact frames, very
 * bright frames, saturated red full-screen frames - see the stats fixture).
 */
const KINDS = {
  spark: [["wipe", "wipe"], ["charge", "over"], ["ready", "scene"], ["hit", "hit"], ["lines", "over"], ["launch", "scene"], ["burst", "hit"], ["fin", "fin"], ["gather", "scene"], ["dash", "scene"], ["rise", "scene"]],
  blitz: [["wipe", "wipe", 1], ["after1", "scene"], ["after2", "scene"], ["after3", "scene"], ["slashes", "over"], ["hit", "hit"], ["launch", "scene"], ["fin", "fin"], ["streak", "over"], ["converge", "scene"]],
  clash: [["wipe", "wipe"], ["aura", "scene"], ["stance", "scene"], ["eyes", "over"], ["sever", "hit"], ["split", "scene"], ["hit", "hit"], ["fin", "fin"], ["draw", "scene"], ["focus", "scene"], ["glint", "over"], ["recoil", "over"], ["topple", "scene"]],
  domain: [["wipe", "wipe"], ["dome1", "over"], ["dome2", "over"], ["dome3", "over"], ["shatter", "hit"], ["shards", "over"], ["hit", "hit"], ["fin", "fin"], ["crack", "over"], ["drift", "over"]],
  ratio: [["wipe", "wipe"], ["measure", "over"], ["mark", "scene", 1], ["crit", "hit"], ["split", "scene"], ["fin", "fin"], ["tick", "over"], ["line", "over"], ["drop", "over"]],
  collapse: [["wipe", "wipe"], ["rise", "scene"], ["dive", "over"], ["hit", "hit"], ["crack", "over"], ["bury", "over"], ["fin", "fin"], ["plunge", "over"], ["settle", "over"], ["dust", "over"]],
  four_black: [["wipe", "wipe", 1], ["hit1", "hit"], ["hit2", "hit"], ["hit3", "hit"], ["hit4", "hit"], ["spark", "over"], ["fin", "fin"], ["wind", "over"], ["wind2", "over"], ["after", "over"]],
  train_choke: [["wipe", "wipe"], ["grab", "hit"], ["lift", "scene"], ["hold", "scene"], ["glare", "scene"], ["slam", "hit"], ["fin", "fin"], ["settle", "over"]],
  jesus: [["wipe", "wipe"], ["smack1", "hit"], ["smack2", "hit"], ["slipper", "scene"], ["slap", "hit"], ["stars", "over"], ["wake", "over"], ["jesus", "scene"], ["fin", "fin"], ["reel", "over"], ["glimpse", "over"], ["swing", "scene"], ["dawn", "scene"]],
  cape_aura: [["wipe", "wipe"], ["rise", "scene"], ["stomp", "hit"], ["perch", "scene"], ["swish", "over"], ["aura", "over"], ["fin", "fin"], ["leap", "scene"], ["land", "scene"], ["flick", "over"], ["glow", "over"]],
  button: [["wipe", "wipe", 1], ["reveal", "scene", 1], ["press", "hit"], ["panic", "scene"], ["confetti", "scene", 1], ["party", "over"], ["fin", "fin"], ["zoom", "over"], ["oops", "over"], ["streamers", "over"]],
};

const ALPHA = { wipe: 1, scene: 1, over: 1, hit: 0.95, fin: 1 };
const SOFT_ALPHA = { scene: 0.4, over: 0.5, fin: 0.6 };

/**
 * Overlay frames, generated from KINDS. Name = "{flash}_{frame}" = texture.
 * `code` = the two token chars after FX_MARK. `soft` = the frame shown at
 * "soft" intensity (null = nothing).
 */
export const FX_FRAMES = (() => {
  /** @type {Record<string, {code:string, tex:string, alpha:number, flash:boolean, soft:string|null, kind:string, flashId:string}>} */
  const out = {};
  for (const [fid, list] of Object.entries(KINDS)) {
    const fc = FX_FLASH_CODE[fid];
    list.forEach(([name, kind, bright], i) => {
      const key = `${fid}_${name}`;
      const softKey = SOFT_ALPHA[kind] ? `${key}_soft` : null;
      out[key] = { code: `${fc}§${CHARS[i]}`, tex: key, alpha: ALPHA[kind], flash: kind === "hit" || !!bright, soft: softKey, kind, flashId: fid };
      if (softKey) out[softKey] = { code: `${fc}§${CHARS[SOFT_BASE + i]}`, tex: key, alpha: SOFT_ALPHA[kind], flash: false, soft: softKey, kind, flashId: fid };
    });
  }
  return Object.freeze(out);
})();

/**
 * Storyboards: [tick, frame, duration]. Timed to flashscript.js:
 *   spark       hit 24, launch 31, burst 38
 *   blitz       dashes 6-36, launch 44
 *   clash       rings 4-22, slash 32, knock 44
 *   domain      dome 6/14/22, shatter 38, launch 42
 *   ratio       "7:3" 22, knock 33-35
 *   collapse    hop 13, impact 21, shake 22-30
 *   four_black  hits 13/29/45/61
 *   train_choke dash 6, lift 8, REAL TRAIN 38-86 (no overlay), hurl 84, blast 94 (V2.12: slower)
 *   button      press 22, confetti 46-53
 *   jesus       (victim POV) impacts 5/12, wind-up 16, SLIPPER 30, stars 33,
 *               wake 46, the flying figure 58, finish 80
 *   cape_aura   jump 10, lands on the head 14, cape swish 34-44, aura 48+, finish 68
 * V2.13 polish: in-between frames fill the short gaps between key frames
 * (pose-interpolated silhouettes at the same place, with a ghost trail), and
 * the old 1-tick gaps (a one-tick flicker back to the world) are closed by
 * holding the key frame a tick longer. Hit ticks, flash lengths and the
 * TRAIN window are unchanged. The longer gaps still show the real 3D action.
 */
export const FX_STORY = Object.freeze({
  spark: [[1, "wipe", 2], [3, "charge", 9], [12, "gather", 2], [14, "ready", 8], [22, "dash", 2], [24, "hit", 2], [26, "lines", 5], [31, "launch", 5], [36, "rise", 2], [38, "burst", 2], [40, "fin", 10]],
  blitz: [[1, "wipe", 2], [6, "after1", 3], [14, "after2", 3], [24, "after3", 3], [27, "streak", 3], [30, "slashes", 10], [40, "converge", 4], [44, "hit", 2], [46, "launch", 6], [52, "fin", 14]],
  clash: [[1, "wipe", 2], [6, "aura", 6], [12, "draw", 2], [14, "stance", 6], [20, "focus", 2], [22, "eyes", 8], [30, "glint", 2], [32, "sever", 3], [35, "recoil", 2], [37, "split", 5], [42, "topple", 2], [44, "hit", 2], [50, "fin", 18]],
  domain: [[1, "wipe", 2], [6, "dome1", 8], [14, "dome2", 8], [22, "dome3", 8], [34, "crack", 4], [38, "shatter", 3], [41, "shards", 10], [51, "drift", 3], [57, "hit", 3], [60, "fin", 16]],
  ratio: [[1, "wipe", 2], [8, "measure", 12], [20, "tick", 2], [22, "mark", 4], [30, "line", 3], [33, "crit", 2], [35, "split", 8], [43, "drop", 3], [50, "fin", 18]],
  collapse: [[1, "wipe", 2], [9, "rise", 4], [13, "dive", 6], [19, "plunge", 2], [21, "hit", 2], [23, "crack", 8], [31, "settle", 3], [34, "bury", 10], [44, "dust", 2], [46, "fin", 18]],
  four_black: [[1, "wipe", 2], [13, "hit1", 2], [15, "spark", 4], [26, "wind", 3], [29, "hit2", 2], [31, "spark", 4], [42, "wind2", 3], [45, "hit3", 2], [47, "spark", 4], [58, "wind", 3], [61, "hit4", 2], [63, "spark", 5], [68, "after", 2], [70, "fin", 14]],
  train_choke: [[1, "wipe", 2], [6, "grab", 3], [9, "lift", 8], [17, "hold", 8], [25, "glare", 9], [88, "slam", 3], [91, "settle", 7], [98, "fin", 12]],
  jesus: [[1, "wipe", 2], [5, "smack1", 2], [7, "reel", 5], [12, "smack2", 2], [14, "glimpse", 2], [16, "slipper", 12], [28, "swing", 2], [30, "slap", 3], [33, "stars", 10], [46, "wake", 10], [56, "dawn", 2], [58, "jesus", 18], [80, "fin", 14]],
  cape_aura: [[1, "wipe", 2], [6, "rise", 6], [12, "leap", 2], [14, "stomp", 3], [17, "land", 2], [19, "perch", 12], [31, "flick", 3], [34, "swish", 10], [44, "glow", 4], [48, "aura", 16], [68, "fin", 16]],
  button: [[1, "wipe", 2], [6, "reveal", 4], [14, "zoom", 8], [22, "press", 4], [26, "oops", 4], [30, "panic", 10], [46, "confetti", 4], [50, "party", 8], [58, "streamers", 4], [62, "fin", 18]],
});

/** TRAIN CHOKE: the real train is on screen from here - no overlay frame may cover it. */
export const TRAIN_WINDOW = Object.freeze({ from: 38, to: 86 });

/** Victim-only crimson vignette: [tick, duration] per flash (the first real contact). */
export const FX_CRIMSON_AT = Object.freeze({
  spark: [26, 6],
  blitz: [8, 6],
  clash: [40, 6],
  domain: [48, 6],
  ratio: [39, 6],
  collapse: [31, 6],
  four_black: [17, 6],
  train_choke: [8, 6],
  button: [58, 6],
  jesus: [31, 6],
  cape_aura: [15, 6],
});

/** Last tick with any overlay (the standard end fade is fully black from here on). */
export function fxEndTick(total) {
  return Math.max(SKIP_GRACE + 1, total - 2);
}

/**
 * Storyboard of one flash, clipped to its length: segments never overlap,
 * are at least 2 ticks long and end before the end fade turns black.
 * @param {string} flashId
 * @param {number} total flash length in ticks
 * @returns {{t:number, dur:number, frame:string}[]}
 */
export function fxSegments(flashId, total) {
  const story = FX_STORY[flashId];
  if (!story) return [];
  const end = fxEndTick(total) - 2;
  /** @type {{t:number, dur:number, frame:string}[]} */
  const out = [];
  let cur = 1;
  for (const [t, name, d] of story) {
    const at = Math.max(t, cur);
    const dur = Math.min(d, end - at);
    const frame = `${flashId}_${name}`;
    if (dur < 2 || !FX_FRAMES[frame]) continue;
    out.push({ t: at, dur, frame });
    cur = at + dur;
  }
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
 * `crimson` = the victim's dark-red vignette is on at this tick.
 * @returns {{t:number, frame:string|null, skip:boolean, end:boolean, crimson:boolean}[]}
 */
export function fxUpdates(flashId, total) {
  const segs = fxSegments(flashId, total);
  const last = fxEndTick(total);
  const ticks = new Set([1, SKIP_GRACE, last]);
  for (const s of segs) {
    ticks.add(s.t);
    ticks.add(s.t + s.dur);
  }
  const cr = FX_CRIMSON_AT[flashId];
  const crOn = cr && cr[0] + cr[1] < last;
  if (crOn) {
    ticks.add(cr[0]);
    ticks.add(cr[0] + cr[1]);
  }
  const frameAt = (t) => segs.find((s) => t >= s.t && t < s.t + s.dur)?.frame ?? null;
  return [...ticks]
    .filter((t) => t >= 1 && t <= last)
    .sort((a, b) => a - b)
    .map((t) => ({ t, frame: t >= last ? null : frameAt(t), skip: t >= SKIP_GRACE && t < last, end: t >= last, crimson: !!crOn && t >= cr[0] && t < cr[0] + cr[1] }));
}

/**
 * The title string for one viewer.
 * @param {{frame:string|null, skip:boolean, end:boolean, crimson?:boolean}} u
 * @param {string} intensity
 * @param {string} skipText visible SKIP label ("" = this viewer may not skip: no label)
 * @param {boolean} [victim] the victim's view (dark-red vignette at the impact)
 */
export function fxTitle(u, intensity, skipText, victim = false) {
  if (u.end) return FX_CLEAR;
  let f = frameFor(u.frame, intensity);
  if (f && !victim && FX_VICTIM_POV.includes(FX_FRAMES[f]?.flashId)) f = null; // V2.12: the victim's eyes only
  let s = FX_MARK;
  if (f) s += `§${FX_FRAMES[f].code}`;
  if (intensity !== "off") s += FX_BARS;
  if (victim && u.crimson && intensity === "full") s += FX_CRIMSON;
  // (V2.12 POV flashes: the frame itself was dropped above for non-victims.)
  if (u.skip && skipText) s += `${FX_SKIP}§r${skipText}`;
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
 * V2.11 "ALLOW SKIPPING VICTORY FLASHES" (profile.settings.flashSkip).
 * Absent = ON (V2.10 behaviour: everyone could skip) - so existing players
 * keep what they had without any migration write.
 */
export function skipAllowed(profile) {
  return profile?.settings?.flashSkip !== false;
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

const full = (extra) => ({ type: "image", size: ["100%", "100%"], ...extra });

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
        layer: 3,
        bindings: visible(has(FX_BARS)),
      },
    });
  }
  controls.push({ tpvp_fx_crimson: full({ texture: `${FX_TEXTURE_DIR}/crimson`, alpha: 0.85, layer: 1, bindings: visible(has(FX_CRIMSON)) }) });
  for (const [fid, fc] of Object.entries(FX_FLASH_CODE)) {
    const frames = [];
    for (const [name, f] of Object.entries(FX_FRAMES)) {
      if (f.flashId !== fid) continue;
      frames.push({ [`tpvp_fx_${name}`]: full({ texture: `${FX_TEXTURE_DIR}/${f.tex}`, alpha: f.alpha, layer: 1, bindings: visible(has(`${FX_MARK}§${f.code}`)) }) });
    }
    controls.push({
      [`tpvp_fx_${fid}`]: { type: "panel", size: ["100%", "100%"], layer: 2, bindings: visible(has(`${FX_MARK}§${fc}§`)), controls: frames },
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
