// =============================================================================
//  V2.6 Victory Flash LIMB animations (pure data).
//
//  Real bone animations for the killer (a player) and the actor (the victim
//  player or the mannequin stand-in). They are played with the STABLE
//  Entity.playAnimation() (= /playanimation) and live in the resource pack:
//  packs/TierPVP_RP/animations/flash.animation.json is GENERATED from this
//  file by `node tools/gen-flash-anims.mjs` (tests check both match).
//
//  Bones: the 6 limbs every humanoid / player model shares - head, body,
//  rightArm, leftArm, rightLeg, leftLeg (sleeves / pants / items follow their
//  parent bone) - plus V2.8 "rightItem", the held-item bone under the right
//  arm (the wrist: blade angle, fist roll). V2.8 also writes every key as
//  catmull-rom (smooth arcs) and gives strikes anticipation, contact,
//  follow-through and an off-arm counter-swing. Rotations are in degrees and are ADDED to the normal pose
//  (Bedrock humanoid convention: arm/leg x < 0 swings forward/up, head x < 0
//  looks up, y twists). Every animation starts and ends at [0,0,0], so if
//  one is cut short (death, disconnect, flash aborted) nothing stays bent.
//
//  Honest limits: this is the add-on's own animation layer on top of the
//  vanilla one. It needs a real in-game check on Education 26.32 (the unit
//  tests only prove the data and the wiring). If the engine refuses an
//  animation, playAnimation throws, flash.js catches it and the scene still
//  plays with the staged teleports + particles (the V2.4.1 behaviour).
// =============================================================================

/** Animation id prefix (RP). */
export const ANIM_PREFIX = "animation.tpvp.flash.";
/** Animation controller name used for every flash animation (one per entity). */
export const ANIM_CONTROLLER = "tpvp_flash";
/** Played on restore so nobody keeps a pose. */
export const RESET_ANIM = "reset";

/**
 * @typedef {[number, [number, number, number]][]} Track  [time s, rotation]
 * @typedef {{len:number, who:"k"|"a"|"any", bones:Record<string, Track>, desc:string}} FlashAnim
 */

const Z = /** @type {[number,number,number]} */ ([0, 0, 0]);
/** Track helper: always starts and ends at rest. */
const tr = (len, ...keys) => /** @type {Track} */ ([[0, Z], ...keys, [len, Z]]);

/** @type {Record<string, FlashAnim>} */
export const FLASH_ANIMS = {
  // Restore pose
  reset: { len: 0.05, who: "any", desc: "Back to the normal pose.", bones: {} },

  // ---------------------------------------------------------------- killer --
  k_ready: {
    len: 0.8,
    who: "k",
    desc: "Guard stance: blade up and angled, off-hand open in front, weight on the back foot.",
    bones: {
      rightArm: tr(0.8, [0.15, [-45, 10, 8]], [0.4, [-48, 12, 8]], [0.65, [-45, 10, 8]]),
      rightItem: tr(0.8, [0.15, [-20, 0, 0]], [0.65, [-20, 0, 0]]),
      leftArm: tr(0.8, [0.15, [-30, -20, -10]], [0.4, [-34, -22, -10]], [0.65, [-30, -20, -10]]),
      body: tr(0.8, [0.15, [0, 15, 0]], [0.65, [0, 15, 0]]),
      rightLeg: tr(0.8, [0.15, [12, 0, 0]], [0.65, [12, 0, 0]]),
      leftLeg: tr(0.8, [0.15, [-12, 0, 0]], [0.65, [-12, 0, 0]]),
    },
  },
  k_thrust: {
    len: 0.6,
    who: "k",
    desc: "Wind-up (blade drawn back at the hip), straight thrust with the wrist locked, recoil.",
    bones: {
      rightArm: tr(0.6, [0.08, [35, 8, 12]], [0.18, [-95, -4, -6]], [0.28, [-100, -4, -4]], [0.42, [-82, 0, 0]]),
      rightItem: tr(0.6, [0.08, [25, 0, 0]], [0.18, [-12, 0, 0]], [0.42, [-6, 0, 0]]),
      leftArm: tr(0.6, [0.08, [-35, 0, -8]], [0.18, [28, 0, 6]], [0.42, [18, 0, 0]]),
      body: tr(0.6, [0.08, [0, -20, 0]], [0.18, [6, 18, 0]], [0.42, [3, 14, 0]]),
      head: tr(0.6, [0.08, [6, 12, 0]], [0.18, [0, -10, 0]], [0.42, [0, -8, 0]]),
      leftLeg: tr(0.6, [0.18, [-25, 0, 0]], [0.42, [-22, 0, 0]]),
      rightLeg: tr(0.6, [0.18, [15, 0, 0]], [0.42, [12, 0, 0]]),
    },
  },
  k_point_up: {
    len: 1.2,
    who: "k",
    desc: "Finale: one arm straight at the sky.",
    bones: {
      rightArm: tr(1.2, [0.25, [-175, 0, 0]], [0.95, [-175, 0, 0]]),
      head: tr(1.2, [0.25, [-25, 0, 0]], [0.95, [-25, 0, 0]]),
      leftArm: tr(1.2, [0.25, [10, 0, 0]], [0.95, [10, 0, 0]]),
    },
  },
  k_slash_r: {
    len: 0.3,
    who: "k",
    desc: "Right-hand diagonal slash: shoulder-high cock, wrist snap through, off-arm counter-swing.",
    bones: {
      rightArm: tr(0.3, [0.06, [-160, 30, 18]], [0.18, [-25, -40, -12]], [0.24, [-18, -44, -8]]),
      rightItem: tr(0.3, [0.06, [30, 0, 0]], [0.18, [-35, 0, 0]], [0.24, [-20, 0, 0]]),
      leftArm: tr(0.3, [0.06, [-20, 0, -15]], [0.18, [-50, 0, 10]]),
      body: tr(0.3, [0.06, [0, 25, 0]], [0.18, [4, -25, 0]], [0.24, [3, -22, 0]]),
    },
  },
  k_slash_l: {
    len: 0.3,
    who: "k",
    desc: "Left-hand diagonal slash: mirrored cock and snap, right arm pulls back.",
    bones: {
      leftArm: tr(0.3, [0.06, [-160, -30, -18]], [0.18, [-25, 40, 12]], [0.24, [-18, 44, 8]]),
      rightArm: tr(0.3, [0.06, [-20, 0, 15]], [0.18, [-50, 0, -10]]),
      body: tr(0.3, [0.06, [0, -25, 0]], [0.18, [4, 25, 0]], [0.24, [3, 22, 0]]),
    },
  },
  k_flourish: {
    len: 0.9,
    who: "k",
    desc: "Finale: blade twirl from the wrist, flick, then lowered.",
    bones: {
      rightArm: tr(0.9, [0.15, [-90, 0, 0]], [0.35, [-95, -80, 10]], [0.55, [-95, 60, -10]], [0.7, [-20, 0, 0]]),
      rightItem: tr(0.9, [0.2, [0, 0, 90]], [0.35, [0, 0, 180]], [0.5, [0, 0, -90]], [0.7, [-30, 0, 0]]),
      leftArm: tr(0.9, [0.3, [10, 0, -10]], [0.7, [10, 0, -10]]),
      head: tr(0.9, [0.3, [15, 0, 0]], [0.7, [15, 0, 0]]),
    },
  },
  k_raise: {
    len: 0.75,
    who: "k",
    desc: "Both hands raise the blade over the head (charging).",
    bones: {
      rightArm: tr(0.75, [0.25, [-170, 10, 0]], [0.7, [-172, 10, 0]]),
      leftArm: tr(0.75, [0.25, [-170, -10, 0]], [0.7, [-172, -10, 0]]),
      head: tr(0.75, [0.25, [-15, 0, 0]], [0.7, [-15, 0, 0]]),
      body: tr(0.75, [0.25, [-8, 0, 0]], [0.7, [-8, 0, 0]]),
    },
  },
  k_cleave: {
    len: 0.7,
    who: "k",
    desc: "Two-handed downward cleave: hands locked on the grip, wrists roll over, follow-through low.",
    bones: {
      rightArm: tr(0.7, [0.02, [-172, 10, 8]], [0.12, [-20, 10, -4]], [0.22, [-12, 10, -2]], [0.5, [-25, 10, 0]]),
      leftArm: tr(0.7, [0.02, [-172, -10, -8]], [0.12, [-20, -10, 4]], [0.22, [-12, -10, 2]], [0.5, [-25, -10, 0]]),
      rightItem: tr(0.7, [0.02, [20, 0, 0]], [0.12, [-40, 0, 0]], [0.5, [-25, 0, 0]]),
      body: tr(0.7, [0.12, [25, 0, 0]], [0.22, [30, 0, 0]], [0.5, [22, 0, 0]]),
      head: tr(0.7, [0.02, [-12, 0, 0]], [0.12, [-18, 0, 0]], [0.5, [-12, 0, 0]]),
      leftLeg: tr(0.7, [0.12, [-30, 0, 0]], [0.5, [-30, 0, 0]]),
      rightLeg: tr(0.7, [0.12, [20, 0, 0]], [0.5, [20, 0, 0]]),
    },
  },
  k_bow: {
    len: 1.1,
    who: "k",
    desc: "Finale: a calm bow.",
    bones: {
      body: tr(1.1, [0.3, [30, 0, 0]], [0.8, [30, 0, 0]]),
      head: tr(1.1, [0.3, [20, 0, 0]], [0.8, [20, 0, 0]]),
      rightArm: tr(1.1, [0.3, [-15, 0, 0]], [0.8, [-15, 0, 0]]),
    },
  },
  k_seal: {
    len: 1.0,
    who: "k",
    desc: "Hand sign: both hands meet in front of the chest.",
    bones: {
      rightArm: tr(1.0, [0.2, [-80, 35, 0]], [0.8, [-80, 35, 0]]),
      leftArm: tr(1.0, [0.2, [-80, -35, 0]], [0.8, [-80, -35, 0]]),
      head: tr(1.0, [0.2, [10, 0, 0]], [0.8, [10, 0, 0]]),
    },
  },
  k_palm: {
    len: 0.6,
    who: "k",
    desc: "Open-palm strike: hand cocked at the ribs, heel of the palm drives out, fingers up.",
    bones: {
      rightArm: tr(0.6, [0.06, [-40, 10, 20]], [0.14, [-95, 0, -10]], [0.24, [-98, 0, -8]], [0.4, [-88, 0, 0]]),
      rightItem: tr(0.6, [0.06, [10, 0, 0]], [0.14, [-30, 0, 0]], [0.4, [-15, 0, 0]]),
      leftArm: tr(0.6, [0.06, [-30, 0, -10]], [0.14, [35, 0, 8]], [0.4, [30, 0, 0]]),
      body: tr(0.6, [0.06, [0, -25, 0]], [0.14, [4, 25, 0]], [0.4, [2, 20, 0]]),
      leftLeg: tr(0.6, [0.14, [-25, 0, 0]], [0.4, [-25, 0, 0]]),
    },
  },
  k_proud: {
    len: 1.2,
    who: "k",
    desc: "Finale: chin up, arms relaxed back.",
    bones: {
      head: tr(1.2, [0.3, [-20, 0, 0]], [0.9, [-20, 0, 0]]),
      rightArm: tr(1.2, [0.3, [15, 0, 0]], [0.9, [15, 0, 0]]),
      leftArm: tr(1.2, [0.3, [15, 0, 0]], [0.9, [15, 0, 0]]),
      body: tr(1.2, [0.3, [-5, 0, 0]], [0.9, [-5, 0, 0]]),
    },
  },
  k_measure: {
    len: 0.9,
    who: "k",
    desc: "One arm measures the target (7:3), blade cocked back.",
    bones: {
      leftArm: tr(0.9, [0.15, [-90, 0, 0]], [0.75, [-90, 0, 0]]),
      rightArm: tr(0.9, [0.15, [-125, 25, 0]], [0.75, [-125, 25, 0]]),
      head: tr(0.9, [0.15, [5, -10, 0]], [0.75, [5, -10, 0]]),
      body: tr(0.9, [0.15, [0, -15, 0]], [0.75, [0, -15, 0]]),
    },
  },
  k_chop: {
    len: 0.5,
    who: "k",
    desc: "Short precise chop: elbow high, wrist breaks at the end, off-hand guards the chest.",
    bones: {
      rightArm: tr(0.5, [0.04, [-150, 20, 15]], [0.12, [-40, -10, -6]], [0.2, [-34, -12, -4]], [0.3, [-40, -10, 0]]),
      rightItem: tr(0.5, [0.04, [25, 0, 0]], [0.12, [-30, 0, 0]], [0.3, [-15, 0, 0]]),
      leftArm: tr(0.5, [0.04, [-55, -20, 0]], [0.3, [-45, -25, 0]]),
      body: tr(0.5, [0.04, [-4, -8, 0]], [0.12, [15, 10, 0]], [0.3, [12, 10, 0]]),
    },
  },
  k_crossarms: {
    len: 1.2,
    who: "k",
    desc: "Finale: arms crossed, unimpressed.",
    bones: {
      rightArm: tr(1.2, [0.25, [-60, 50, 0]], [0.95, [-60, 50, 0]]),
      leftArm: tr(1.2, [0.25, [-60, -50, 0]], [0.95, [-60, -50, 0]]),
      head: tr(1.2, [0.25, [8, 12, 0]], [0.95, [8, 12, 0]]),
    },
  },
  k_leap: {
    len: 0.45,
    who: "k",
    desc: "Airborne: both fists high, knees tucked.",
    bones: {
      rightArm: tr(0.45, [0.12, [-170, 0, 0]], [0.4, [-172, 0, 0]]),
      leftArm: tr(0.45, [0.12, [-170, 0, 0]], [0.4, [-172, 0, 0]]),
      rightLeg: tr(0.45, [0.12, [-40, 0, 0]], [0.4, [-40, 0, 0]]),
      leftLeg: tr(0.45, [0.12, [-25, 0, 0]], [0.4, [-25, 0, 0]]),
    },
  },
  k_slam: {
    len: 0.7,
    who: "k",
    desc: "Both fists slam down: arms whip over the head, knuckles drive into the ground, shock in the shoulders.",
    bones: {
      rightArm: tr(0.7, [0.02, [-172, 0, 10]], [0.1, [-10, 0, -6]], [0.16, [-2, 0, -4]], [0.5, [-15, 0, 0]]),
      leftArm: tr(0.7, [0.02, [-172, 0, -10]], [0.1, [-10, 0, 6]], [0.16, [-2, 0, 4]], [0.5, [-15, 0, 0]]),
      body: tr(0.7, [0.1, [38, 0, 0]], [0.16, [42, 0, 0]], [0.5, [35, 0, 0]]),
      head: tr(0.7, [0.1, [-20, 0, 0]], [0.5, [-20, 0, 0]]),
      rightLeg: tr(0.7, [0.1, [-25, 0, 0]], [0.5, [-25, 0, 0]]),
      leftLeg: tr(0.7, [0.1, [20, 0, 0]], [0.5, [20, 0, 0]]),
    },
  },
  k_roll: {
    len: 1.0,
    who: "k",
    desc: "Finale: shoulder roll, dusting off.",
    bones: {
      body: tr(1.0, [0.25, [0, 12, 0]], [0.5, [0, -12, 0]], [0.75, [0, 8, 0]]),
      head: tr(1.0, [0.25, [0, -15, 0]], [0.5, [0, 15, 0]], [0.75, [0, -8, 0]]),
      rightArm: tr(1.0, [0.25, [-15, 0, 0]], [0.5, [10, 0, 0]], [0.75, [-10, 0, 0]]),
    },
  },
  k_jab: {
    len: 0.35,
    who: "k",
    desc: "Black flash 1: quick lead jab - fist turns over on impact, rear hand stays home.",
    bones: {
      leftArm: tr(0.35, [0.05, [-20, 0, -10]], [0.11, [-95, 0, 12]], [0.16, [-98, 0, 10]], [0.22, [-80, 0, 0]]),
      rightArm: tr(0.35, [0.05, [-60, 20, 0]], [0.22, [-65, 25, 0]]),
      body: tr(0.35, [0.11, [0, -18, 0]], [0.22, [0, -15, 0]]),
    },
  },
  k_hook: {
    len: 0.4,
    who: "k",
    desc: "Black flash 2: wide right hook - elbow up, fist rolls in, hips turn through.",
    bones: {
      rightArm: tr(0.4, [0.06, [-90, 60, 30]], [0.16, [-90, -45, -15]], [0.22, [-88, -52, -12]], [0.28, [-85, -50, 0]]),
      rightItem: tr(0.4, [0.06, [0, 0, 20]], [0.16, [0, 0, -20]], [0.28, [0, 0, -10]]),
      leftArm: tr(0.4, [0.06, [-60, -10, 0]], [0.16, [-40, -30, 0]], [0.28, [-45, -25, 0]]),
      body: tr(0.4, [0.06, [0, 30, 0]], [0.16, [0, -30, 0]], [0.28, [0, -28, 0]]),
    },
  },
  k_uppercut: {
    len: 0.45,
    who: "k",
    desc: "Black flash 3: rising uppercut - dip at the knees, fist drives up, wrist turned in.",
    bones: {
      rightArm: tr(0.45, [0.06, [30, 0, 10]], [0.18, [-160, 0, -8]], [0.25, [-165, 0, -6]], [0.32, [-155, 0, 0]]),
      rightItem: tr(0.45, [0.06, [20, 0, 0]], [0.18, [-25, 0, 0]], [0.32, [-10, 0, 0]]),
      leftArm: tr(0.45, [0.06, [-50, -20, 0]], [0.18, [15, 0, 0]], [0.32, [10, 0, 0]]),
      body: tr(0.45, [0.06, [15, 0, 0]], [0.18, [-12, 0, 0]], [0.32, [-10, 0, 0]]),
      head: tr(0.45, [0.06, [10, 0, 0]], [0.18, [-20, 0, 0]], [0.32, [-18, 0, 0]]),
      rightLeg: tr(0.45, [0.06, [-20, 0, 0]], [0.18, [10, 0, 0]]),
    },
  },
  k_haymaker: {
    len: 0.55,
    who: "k",
    desc: "Black flash 4: full-body haymaker - huge wind-up, the whole back turns into it, fist rolls over.",
    bones: {
      rightArm: tr(0.55, [0.1, [-60, 70, 35]], [0.22, [-95, -55, -20]], [0.3, [-98, -62, -15]], [0.4, [-90, -60, 0]]),
      rightItem: tr(0.55, [0.1, [0, 0, 25]], [0.22, [0, 0, -25]], [0.4, [0, 0, -10]]),
      leftArm: tr(0.55, [0.1, [-80, -30, 0]], [0.22, [10, 0, 0]], [0.4, [5, 0, 0]]),
      body: tr(0.55, [0.1, [5, 45, 0]], [0.22, [10, -40, 0]], [0.4, [8, -38, 0]]),
      head: tr(0.55, [0.1, [0, -20, 0]], [0.22, [0, 15, 0]], [0.4, [0, 12, 0]]),
      leftLeg: tr(0.55, [0.22, [-30, 0, 0]], [0.4, [-30, 0, 0]]),
      rightLeg: tr(0.55, [0.22, [20, 0, 0]], [0.4, [20, 0, 0]]),
    },
  },
  k_flex: {
    len: 1.2,
    who: "k",
    desc: "Finale: fist raised, head high.",
    bones: {
      rightArm: tr(1.2, [0.2, [-150, 0, 0]], [0.95, [-150, 0, 0]]),
      leftArm: tr(1.2, [0.2, [-35, 0, 0]], [0.95, [-35, 0, 0]]),
      head: tr(1.2, [0.2, [-15, 0, 0]], [0.95, [-15, 0, 0]]),
    },
  },
  k_press: {
    len: 0.7,
    who: "k",
    desc: "Leans over and presses the button.",
    bones: {
      body: tr(0.7, [0.2, [30, 0, 0]], [0.5, [30, 0, 0]]),
      rightArm: tr(0.7, [0.2, [-50, 0, 0]], [0.3, [-35, 0, 0]], [0.38, [-50, 0, 0]], [0.5, [-50, 0, 0]]),
      head: tr(0.7, [0.2, [20, 0, 0]], [0.5, [20, 0, 0]]),
    },
  },
  k_cheer: {
    len: 1.0,
    who: "k",
    desc: "Finale: both arms pump the air.",
    bones: {
      rightArm: tr(1.0, [0.15, [-170, 0, 0]], [0.35, [-120, 0, 0]], [0.55, [-170, 0, 0]], [0.75, [-120, 0, 0]]),
      leftArm: tr(1.0, [0.15, [-120, 0, 0]], [0.35, [-170, 0, 0]], [0.55, [-120, 0, 0]], [0.75, [-170, 0, 0]]),
      head: tr(1.0, [0.15, [-15, 0, 0]], [0.75, [-15, 0, 0]]),
    },
  },
  // ---------------------------------------------------------- V2.12 JESUS --
  k_send_up: {
    len: 1.1,
    who: "k",
    desc: "Finale: taps the slipper on the open palm twice, then points to the sky.",
    bones: {
      rightArm: tr(1.1, [0.15, [-70, -20, 0]], [0.3, [-50, -25, 0]], [0.45, [-70, -20, 0]], [0.6, [-50, -25, 0]], [0.8, [-175, 0, -8]], [1.0, [-175, 0, -8]]),
      rightItem: tr(1.1, [0.15, [-20, 0, 0]], [0.6, [-20, 0, 0]], [0.8, [0, 0, 0]]),
      leftArm: tr(1.1, [0.15, [-60, 25, 0]], [0.6, [-60, 25, 0]], [0.8, [10, 0, -10]], [1.0, [10, 0, -10]]),
      head: tr(1.1, [0.15, [10, 0, 0]], [0.6, [10, 0, 0]], [0.8, [-25, 0, 0]], [1.0, [-25, 0, 0]]),
    },
  },

  k_aurafarm: {
    len: 1.5,
    who: "k",
    desc: "Finale (CAPE AURA): arms folded high, chin up, a slow confident sway.",
    bones: {
      rightArm: tr(1.5, [0.2, [-80, -40, 0]], [1.3, [-80, -40, 0]]),
      leftArm: tr(1.5, [0.2, [-75, 40, 0]], [1.3, [-75, 40, 0]]),
      body: tr(1.5, [0.2, [-4, 0, 2]], [0.7, [-4, 0, -2]], [1.1, [-4, 0, 2]], [1.3, [-4, 0, 0]]),
      head: tr(1.5, [0.2, [-18, 10, 0]], [0.8, [-18, -6, 0]], [1.3, [-18, 0, 0]]),
    },
  },

  // ---------------------------------------------------- V2.8 TRAIN CHOKE --
  k_grab: {
    len: 0.5,
    who: "k",
    desc: "Lunging grab: arm shoots out, the hand clamps shut, the other arm braces back.",
    bones: {
      rightArm: tr(0.5, [0.06, [-40, 15, 15]], [0.14, [-100, 0, -8]], [0.24, [-105, 0, -10]], [0.4, [-100, 0, -8]]),
      rightItem: tr(0.5, [0.14, [-30, 0, 0]], [0.4, [-30, 0, 0]]),
      leftArm: tr(0.5, [0.14, [30, 0, 15]], [0.4, [25, 0, 12]]),
      body: tr(0.5, [0.06, [0, -15, 0]], [0.14, [15, 15, 0]], [0.4, [12, 12, 0]]),
      head: tr(0.5, [0.14, [10, -10, 0]], [0.4, [8, -8, 0]]),
      leftLeg: tr(0.5, [0.14, [-30, 0, 0]], [0.4, [-28, 0, 0]]),
      rightLeg: tr(0.5, [0.14, [20, 0, 0]], [0.4, [18, 0, 0]]),
    },
  },
  k_choke_lift: {
    len: 1.4,
    who: "k",
    desc: "Lifts them by the throat: arm locked high, shoulder trembling with the strain, chin up.",
    bones: {
      rightArm: tr(1.4, [0.2, [-150, 0, -6]], [0.4, [-154, 2, -8]], [0.6, [-149, -2, -6]], [0.8, [-154, 2, -8]], [1.0, [-150, -2, -6]], [1.2, [-150, 0, -6]]),
      rightItem: tr(1.4, [0.2, [-40, 0, 0]], [1.2, [-40, 0, 0]]),
      leftArm: tr(1.4, [0.2, [15, 0, 20]], [1.2, [15, 0, 20]]),
      body: tr(1.4, [0.2, [-10, 10, 0]], [1.2, [-10, 10, 0]]),
      head: tr(1.4, [0.2, [-20, 0, 0]], [1.2, [-20, 0, 0]]),
    },
  },
  k_grind: {
    len: 1.5,
    who: "k",
    desc: "Grinds them against the passing train: arm shoves sideways in bursts, body leans in.",
    bones: {
      rightArm: tr(1.5, [0.15, [-100, -30, -10]], [0.35, [-104, -36, -14]], [0.55, [-100, -30, -10]], [0.75, [-104, -36, -14]], [0.95, [-100, -30, -10]], [1.15, [-104, -36, -14]], [1.35, [-100, -30, -10]]),
      rightItem: tr(1.5, [0.15, [-35, 0, 0]], [1.35, [-35, 0, 0]]),
      leftArm: tr(1.5, [0.15, [-30, 0, 25]], [1.35, [-30, 0, 25]]),
      body: tr(1.5, [0.15, [12, -20, 0]], [1.35, [12, -20, 0]]),
      head: tr(1.5, [0.15, [5, -15, 0]], [1.35, [5, -15, 0]]),
      leftLeg: tr(1.5, [0.15, [-20, 0, 0]], [1.35, [-20, 0, 0]]),
      rightLeg: tr(1.5, [0.15, [15, 0, 0]], [1.35, [15, 0, 0]]),
    },
  },
  k_hurl: {
    len: 0.6,
    who: "k",
    desc: "Hurls them away: arm swings back then flings through, hand opens, full follow-through.",
    bones: {
      rightArm: tr(0.6, [0.08, [-60, 50, 20]], [0.18, [-120, -40, -15]], [0.26, [-110, -50, -10]], [0.45, [-60, -30, 0]]),
      rightItem: tr(0.6, [0.08, [0, 0, 20]], [0.18, [20, 0, -15]], [0.45, [10, 0, 0]]),
      leftArm: tr(0.6, [0.08, [-50, 0, -10]], [0.18, [30, 0, 15]], [0.45, [20, 0, 10]]),
      body: tr(0.6, [0.08, [0, 35, 0]], [0.18, [8, -35, 0]], [0.45, [5, -25, 0]]),
      leftLeg: tr(0.6, [0.18, [-30, 0, 0]], [0.45, [-25, 0, 0]]),
      rightLeg: tr(0.6, [0.18, [20, 0, 0]], [0.45, [15, 0, 0]]),
    },
  },
  k_dust_hands: {
    len: 1.2,
    who: "k",
    desc: "Finale: claps the dust off both hands, then a slow look down.",
    bones: {
      rightArm: tr(1.2, [0.15, [-60, 25, 0]], [0.3, [-60, 10, 0]], [0.45, [-60, 25, 0]], [0.6, [-60, 10, 0]], [0.8, [-10, 0, 0]], [1.0, [-10, 0, 0]]),
      leftArm: tr(1.2, [0.15, [-60, -25, 0]], [0.3, [-60, -10, 0]], [0.45, [-60, -25, 0]], [0.6, [-60, -10, 0]], [0.8, [-10, 0, 0]], [1.0, [-10, 0, 0]]),
      head: tr(1.2, [0.6, [10, 0, 0]], [0.8, [25, 0, 0]], [1.0, [25, 0, 0]]),
    },
  },

  // ----------------------------------------------------------------- actor --
  a_jolt: {
    len: 0.5,
    who: "a",
    desc: "Electrified jolt: arms fly out, leans back.",
    bones: {
      rightArm: tr(0.5, [0.05, [-45, 0, 0]], [0.12, [-30, 0, 0]], [0.2, [-45, 0, 0]]),
      leftArm: tr(0.5, [0.05, [-45, 0, 0]], [0.12, [-30, 0, 0]], [0.2, [-45, 0, 0]]),
      body: tr(0.5, [0.05, [-15, 0, 0]], [0.3, [-12, 0, 0]]),
      head: tr(0.5, [0.05, [-25, 0, 0]], [0.3, [-20, 0, 0]]),
    },
  },
  a_flail: {
    len: 0.8,
    who: "a",
    desc: "Airborne flailing: arms wave, legs kick.",
    bones: {
      rightArm: tr(0.8, [0.1, [-150, 0, 0]], [0.25, [-100, 0, 0]], [0.4, [-155, 0, 0]], [0.55, [-100, 0, 0]]),
      leftArm: tr(0.8, [0.1, [-100, 0, 0]], [0.25, [-150, 0, 0]], [0.4, [-100, 0, 0]], [0.55, [-155, 0, 0]]),
      rightLeg: tr(0.8, [0.15, [-30, 0, 0]], [0.35, [25, 0, 0]], [0.55, [-25, 0, 0]]),
      leftLeg: tr(0.8, [0.15, [25, 0, 0]], [0.35, [-30, 0, 0]], [0.55, [25, 0, 0]]),
      head: tr(0.8, [0.2, [-20, 0, 0]], [0.6, [-20, 0, 0]]),
    },
  },
  a_whip_l: {
    len: 0.25,
    who: "a",
    desc: "Hit from the right: head and body whip left.",
    bones: {
      head: tr(0.25, [0.05, [5, -38, 0]], [0.15, [5, -30, 0]]),
      body: tr(0.25, [0.05, [0, -20, 0]], [0.15, [0, -15, 0]]),
      rightArm: tr(0.25, [0.05, [-35, 0, 0]]),
    },
  },
  a_whip_r: {
    len: 0.25,
    who: "a",
    desc: "Hit from the left: head and body whip right.",
    bones: {
      head: tr(0.25, [0.05, [5, 38, 0]], [0.15, [5, 30, 0]]),
      body: tr(0.25, [0.05, [0, 20, 0]], [0.15, [0, 15, 0]]),
      leftArm: tr(0.25, [0.05, [-35, 0, 0]]),
    },
  },
  a_guard: {
    len: 1.0,
    who: "a",
    desc: "Braces: forearms crossed in front of the face.",
    bones: {
      rightArm: tr(1.0, [0.15, [-110, 40, 0]], [0.85, [-110, 40, 0]]),
      leftArm: tr(1.0, [0.15, [-110, -40, 0]], [0.85, [-110, -40, 0]]),
      head: tr(1.0, [0.15, [12, 0, 0]], [0.85, [12, 0, 0]]),
      body: tr(1.0, [0.15, [8, 0, 0]], [0.85, [8, 0, 0]]),
    },
  },
  a_guard_break: {
    len: 0.7,
    who: "a",
    desc: "Guard broken: arms flung apart, staggers back.",
    bones: {
      rightArm: tr(0.7, [0.02, [-110, 40, 0]], [0.12, [-160, -20, 0]], [0.45, [-140, -20, 0]]),
      leftArm: tr(0.7, [0.02, [-110, -40, 0]], [0.12, [-160, 20, 0]], [0.45, [-140, 20, 0]]),
      body: tr(0.7, [0.12, [-25, 0, 0]], [0.45, [-20, 0, 0]]),
      head: tr(0.7, [0.12, [-30, 0, 0]], [0.45, [-25, 0, 0]]),
    },
  },
  a_trapped: {
    len: 1.2,
    who: "a",
    desc: "Trapped in the dome: nervous looks left and right.",
    bones: {
      head: tr(1.2, [0.2, [0, -40, 0]], [0.5, [0, 40, 0]], [0.8, [-15, -30, 0]]),
      rightArm: tr(1.2, [0.2, [-25, 0, 0]], [1.0, [-25, 0, 0]]),
      leftArm: tr(1.2, [0.2, [-25, 0, 0]], [1.0, [-25, 0, 0]]),
      body: tr(1.2, [0.5, [0, 10, 0]], [0.8, [0, -10, 0]]),
    },
  },
  a_reel: {
    len: 0.6,
    who: "a",
    desc: "Heavy hit: reels back, arms thrown behind.",
    bones: {
      body: tr(0.6, [0.06, [-25, 0, 0]], [0.35, [-20, 0, 0]]),
      head: tr(0.6, [0.06, [-30, 0, 0]], [0.35, [-25, 0, 0]]),
      rightArm: tr(0.6, [0.06, [40, 0, 0]], [0.35, [35, 0, 0]]),
      leftArm: tr(0.6, [0.06, [40, 0, 0]], [0.35, [35, 0, 0]]),
    },
  },
  a_duck: {
    len: 0.5,
    who: "a",
    desc: "Ducks away, arms up.",
    bones: {
      body: tr(0.5, [0.1, [30, 0, 0]], [0.35, [28, 0, 0]]),
      rightArm: tr(0.5, [0.1, [-100, 20, 0]], [0.35, [-95, 20, 0]]),
      leftArm: tr(0.5, [0.1, [-100, -20, 0]], [0.35, [-95, -20, 0]]),
      head: tr(0.5, [0.1, [15, 0, 0]], [0.35, [15, 0, 0]]),
    },
  },
  a_hunch: {
    len: 0.8,
    who: "a",
    desc: "Critical hit to the chest: doubles over.",
    bones: {
      body: tr(0.8, [0.08, [38, 0, 0]], [0.6, [35, 0, 0]]),
      rightArm: tr(0.8, [0.08, [-50, 25, 0]], [0.6, [-48, 25, 0]]),
      leftArm: tr(0.8, [0.08, [-50, -25, 0]], [0.6, [-48, -25, 0]]),
      head: tr(0.8, [0.08, [25, 0, 0]], [0.6, [22, 0, 0]]),
    },
  },
  a_cover: {
    len: 0.8,
    who: "a",
    desc: "Sees it coming: arms over the head, crouches.",
    bones: {
      rightArm: tr(0.8, [0.12, [-160, 20, 0]], [0.65, [-160, 20, 0]]),
      leftArm: tr(0.8, [0.12, [-160, -20, 0]], [0.65, [-160, -20, 0]]),
      body: tr(0.8, [0.12, [20, 0, 0]], [0.65, [20, 0, 0]]),
      head: tr(0.8, [0.12, [20, 0, 0]], [0.65, [20, 0, 0]]),
    },
  },
  a_crumple: {
    len: 1.0,
    who: "a",
    desc: "Lands and crumples: slumped, arms limp.",
    bones: {
      body: tr(1.0, [0.15, [40, 0, 0]], [0.8, [38, 0, 0]]),
      head: tr(1.0, [0.15, [30, 0, 0]], [0.8, [30, 0, 0]]),
      rightArm: tr(1.0, [0.15, [-20, 0, 0]], [0.8, [-20, 0, 0]]),
      leftArm: tr(1.0, [0.15, [-20, 0, 0]], [0.8, [-20, 0, 0]]),
    },
  },
  a_flinch: {
    len: 0.3,
    who: "a",
    desc: "Black flash 1: sharp flinch, guard half up.",
    bones: {
      head: tr(0.3, [0.04, [-18, 0, 0]], [0.18, [-12, 0, 0]]),
      body: tr(0.3, [0.04, [-10, 0, 0]], [0.18, [-8, 0, 0]]),
      leftArm: tr(0.3, [0.04, [-70, 0, 0]], [0.18, [-60, 0, 0]]),
    },
  },
  a_twist: {
    len: 0.4,
    who: "a",
    desc: "Black flash 2: twisted round by the hook.",
    bones: {
      body: tr(0.4, [0.05, [0, -40, 0]], [0.25, [0, -35, 0]]),
      head: tr(0.4, [0.05, [10, -50, 0]], [0.25, [10, -45, 0]]),
      rightArm: tr(0.4, [0.05, [-60, 0, 0]], [0.25, [-50, 0, 0]]),
      leftArm: tr(0.4, [0.05, [30, 0, 0]], [0.25, [25, 0, 0]]),
    },
  },
  a_headsnap: {
    len: 0.45,
    who: "a",
    desc: "Black flash 3: head snaps up from the uppercut.",
    bones: {
      head: tr(0.45, [0.05, [-55, 0, 0]], [0.3, [-48, 0, 0]]),
      body: tr(0.45, [0.05, [-20, 0, 0]], [0.3, [-18, 0, 0]]),
      rightArm: tr(0.45, [0.05, [30, 0, 0]], [0.3, [25, 0, 0]]),
      leftArm: tr(0.45, [0.05, [30, 0, 0]], [0.3, [25, 0, 0]]),
    },
  },
  a_surprised: {
    len: 0.5,
    who: "a",
    desc: "Startled: arms jump up, head back.",
    bones: {
      rightArm: tr(0.5, [0.08, [-60, 0, 0]], [0.35, [-55, 0, 0]]),
      leftArm: tr(0.5, [0.08, [-60, 0, 0]], [0.35, [-55, 0, 0]]),
      head: tr(0.5, [0.08, [-15, 0, 0]], [0.35, [-12, 0, 0]]),
    },
  },
  a_nono: {
    len: 1.0,
    who: "a",
    desc: "\"No no no\": arms wave in front, crossing.",
    bones: {
      rightArm: tr(1.0, [0.12, [-90, 40, 0]], [0.3, [-90, -20, 0]], [0.5, [-90, 40, 0]], [0.7, [-90, -20, 0]], [0.85, [-90, 30, 0]]),
      leftArm: tr(1.0, [0.12, [-90, -40, 0]], [0.3, [-90, 20, 0]], [0.5, [-90, -40, 0]], [0.7, [-90, 20, 0]], [0.85, [-90, -30, 0]]),
    },
  },
  a_dizzy: {
    len: 1.2,
    who: "a",
    desc: "Dazed: head circles, body sways.",
    bones: {
      head: tr(1.2, [0.2, [12, 25, 0]], [0.4, [-10, 0, 0]], [0.6, [12, -25, 0]], [0.8, [-10, 0, 0]], [1.0, [10, 20, 0]]),
      body: tr(1.2, [0.3, [0, 10, 0]], [0.6, [0, -10, 0]], [0.9, [0, 8, 0]]),
      rightArm: tr(1.2, [0.3, [-25, 0, 0]], [0.9, [-15, 0, 0]]),
      leftArm: tr(1.2, [0.3, [-15, 0, 0]], [0.9, [-25, 0, 0]]),
    },
  },
  // ---------------------------------------------------- V2.8 TRAIN CHOKE --
  a_choked: {
    len: 1.4,
    who: "a",
    desc: "Held up by the throat: both hands claw at the grip, legs kick in the air.",
    bones: {
      rightArm: tr(1.4, [0.15, [-130, 25, 0]], [0.4, [-120, 15, 0]], [0.65, [-135, 28, 0]], [0.9, [-120, 15, 0]], [1.2, [-130, 25, 0]]),
      leftArm: tr(1.4, [0.15, [-130, -25, 0]], [0.4, [-138, -30, 0]], [0.65, [-120, -15, 0]], [0.9, [-138, -30, 0]], [1.2, [-130, -25, 0]]),
      head: tr(1.4, [0.15, [-30, 0, 0]], [1.2, [-30, 0, 0]]),
      rightLeg: tr(1.4, [0.2, [-25, 0, 0]], [0.45, [20, 0, 0]], [0.7, [-25, 0, 0]], [0.95, [20, 0, 0]], [1.2, [-10, 0, 0]]),
      leftLeg: tr(1.4, [0.2, [20, 0, 0]], [0.45, [-25, 0, 0]], [0.7, [20, 0, 0]], [0.95, [-25, 0, 0]], [1.2, [10, 0, 0]]),
    },
  },
  a_grind: {
    len: 1.5,
    who: "a",
    desc: "Against the train: head turned away, body jolting with every car, arms pinned and flapping.",
    bones: {
      head: tr(1.5, [0.15, [-10, 50, 0]], [1.35, [-10, 50, 0]]),
      body: tr(1.5, [0.15, [0, 12, 8]], [0.35, [0, 12, -6]], [0.55, [0, 12, 8]], [0.75, [0, 12, -6]], [0.95, [0, 12, 8]], [1.15, [0, 12, -6]], [1.35, [0, 12, 0]]),
      rightArm: tr(1.5, [0.15, [-20, 0, 60]], [0.45, [-40, 0, 80]], [0.75, [-20, 0, 60]], [1.05, [-40, 0, 80]], [1.35, [-20, 0, 60]]),
      leftArm: tr(1.5, [0.15, [-110, 0, 0]], [1.35, [-110, 0, 0]]),
      rightLeg: tr(1.5, [0.3, [15, 0, 0]], [0.9, [-10, 0, 0]], [1.35, [10, 0, 0]]),
      leftLeg: tr(1.5, [0.3, [-10, 0, 0]], [0.9, [15, 0, 0]], [1.35, [-5, 0, 0]]),
    },
  },
  a_hurled: {
    len: 0.9,
    who: "a",
    desc: "Thrown: tumbling spread-eagle, limbs trailing behind.",
    bones: {
      body: tr(0.9, [0.1, [-30, 0, 0]], [0.4, [-60, 0, 20]], [0.7, [-40, 0, -10]]),
      head: tr(0.9, [0.1, [-40, 0, 0]], [0.7, [-30, 0, 0]]),
      rightArm: tr(0.9, [0.1, [-160, 0, 40]], [0.4, [-170, 0, 60]], [0.7, [-150, 0, 40]]),
      leftArm: tr(0.9, [0.1, [-160, 0, -40]], [0.4, [-170, 0, -60]], [0.7, [-150, 0, -40]]),
      rightLeg: tr(0.9, [0.1, [30, 0, 20]], [0.7, [25, 0, 15]]),
      leftLeg: tr(0.9, [0.1, [-20, 0, -20]], [0.7, [-15, 0, -15]]),
    },
  },
};

/** Full RP id of an animation key. */
export const animId = (key) => `${ANIM_PREFIX}${key}`;

/** Ticks an animation lasts (rounded up). */
export const animTicks = (key) => Math.ceil((FLASH_ANIMS[key]?.len ?? 0) * 20);

/** The resource-pack animation file (generated; see tools/gen-flash-anims.mjs). */
export function animationFile() {
  /** @type {Record<string, any>} */
  const animations = {};
  for (const [key, a] of Object.entries(FLASH_ANIMS)) {
    /** @type {Record<string, any>} */
    const bones = {};
    for (const [bone, track] of Object.entries(a.bones)) {
      /** @type {Record<string, {post:number[], lerp_mode:string}>} */
      const rotation = {};
      // V2.8: catmull-rom keys = smooth arcs through every pose instead of
      // straight lines between them (arms and hands no longer move robotically).
      for (const [t, r] of track) rotation[t.toFixed(2)] = { post: [...r], lerp_mode: "catmullrom" };
      bones[bone] = { rotation };
    }
    animations[animId(key)] = { animation_length: a.len, bones };
  }
  return { format_version: "1.8.0", animations };
}
