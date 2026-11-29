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
//  parent bone). Rotations are in degrees and are ADDED to the normal pose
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
    desc: "Guard stance: blade up, weight on the back foot.",
    bones: {
      rightArm: tr(0.8, [0.15, [-45, 10, 0]], [0.65, [-45, 10, 0]]),
      leftArm: tr(0.8, [0.15, [-30, -20, 0]], [0.65, [-30, -20, 0]]),
      body: tr(0.8, [0.15, [0, 15, 0]], [0.65, [0, 15, 0]]),
      rightLeg: tr(0.8, [0.15, [12, 0, 0]], [0.65, [12, 0, 0]]),
      leftLeg: tr(0.8, [0.15, [-12, 0, 0]], [0.65, [-12, 0, 0]]),
    },
  },
  k_thrust: {
    len: 0.6,
    who: "k",
    desc: "Wind-up and a straight thrust.",
    bones: {
      rightArm: tr(0.6, [0.08, [35, 0, 0]], [0.18, [-95, 0, 0]], [0.4, [-90, 0, 0]]),
      body: tr(0.6, [0.08, [0, -20, 0]], [0.18, [0, 18, 0]], [0.4, [0, 15, 0]]),
      leftLeg: tr(0.6, [0.18, [-25, 0, 0]], [0.4, [-25, 0, 0]]),
      rightLeg: tr(0.6, [0.18, [15, 0, 0]], [0.4, [15, 0, 0]]),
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
    desc: "Right-hand diagonal slash (afterimage strike).",
    bones: {
      rightArm: tr(0.3, [0.06, [-160, 30, 0]], [0.18, [-25, -40, 0]]),
      body: tr(0.3, [0.06, [0, 25, 0]], [0.18, [0, -25, 0]]),
    },
  },
  k_slash_l: {
    len: 0.3,
    who: "k",
    desc: "Left-hand diagonal slash (afterimage strike).",
    bones: {
      leftArm: tr(0.3, [0.06, [-160, -30, 0]], [0.18, [-25, 40, 0]]),
      body: tr(0.3, [0.06, [0, -25, 0]], [0.18, [0, 25, 0]]),
    },
  },
  k_flourish: {
    len: 0.9,
    who: "k",
    desc: "Finale: blade twirl, then lowered.",
    bones: {
      rightArm: tr(0.9, [0.15, [-90, 0, 0]], [0.35, [-95, -80, 0]], [0.55, [-95, 60, 0]], [0.7, [-20, 0, 0]]),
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
    desc: "Two-handed downward cleave, follow-through low.",
    bones: {
      rightArm: tr(0.7, [0.02, [-172, 10, 0]], [0.12, [-20, 10, 0]], [0.5, [-25, 10, 0]]),
      leftArm: tr(0.7, [0.02, [-172, -10, 0]], [0.12, [-20, -10, 0]], [0.5, [-25, -10, 0]]),
      body: tr(0.7, [0.12, [25, 0, 0]], [0.5, [22, 0, 0]]),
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
    desc: "Open-palm strike from inside the dome.",
    bones: {
      rightArm: tr(0.6, [0.06, [-40, 0, 0]], [0.14, [-95, 0, 0]], [0.4, [-90, 0, 0]]),
      leftArm: tr(0.6, [0.14, [35, 0, 0]], [0.4, [30, 0, 0]]),
      body: tr(0.6, [0.06, [0, -25, 0]], [0.14, [0, 25, 0]], [0.4, [0, 20, 0]]),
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
    desc: "Short precise chop.",
    bones: {
      rightArm: tr(0.5, [0.04, [-150, 20, 0]], [0.12, [-40, -10, 0]], [0.3, [-40, -10, 0]]),
      body: tr(0.5, [0.12, [15, 10, 0]], [0.3, [12, 10, 0]]),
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
    desc: "Both fists slam down into the ground.",
    bones: {
      rightArm: tr(0.7, [0.02, [-172, 0, 0]], [0.1, [-10, 0, 0]], [0.5, [-15, 0, 0]]),
      leftArm: tr(0.7, [0.02, [-172, 0, 0]], [0.1, [-10, 0, 0]], [0.5, [-15, 0, 0]]),
      body: tr(0.7, [0.1, [38, 0, 0]], [0.5, [35, 0, 0]]),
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
    desc: "Black flash 1: quick lead jab.",
    bones: {
      leftArm: tr(0.35, [0.05, [-20, 0, 0]], [0.11, [-95, 0, 0]], [0.22, [-80, 0, 0]]),
      body: tr(0.35, [0.11, [0, -18, 0]], [0.22, [0, -15, 0]]),
    },
  },
  k_hook: {
    len: 0.4,
    who: "k",
    desc: "Black flash 2: wide right hook.",
    bones: {
      rightArm: tr(0.4, [0.06, [-90, 60, 0]], [0.16, [-90, -45, 0]], [0.28, [-85, -50, 0]]),
      body: tr(0.4, [0.06, [0, 30, 0]], [0.16, [0, -30, 0]], [0.28, [0, -28, 0]]),
    },
  },
  k_uppercut: {
    len: 0.45,
    who: "k",
    desc: "Black flash 3: rising uppercut.",
    bones: {
      rightArm: tr(0.45, [0.06, [30, 0, 0]], [0.18, [-160, 0, 0]], [0.32, [-155, 0, 0]]),
      body: tr(0.45, [0.06, [15, 0, 0]], [0.18, [-12, 0, 0]], [0.32, [-10, 0, 0]]),
      head: tr(0.45, [0.18, [-20, 0, 0]], [0.32, [-18, 0, 0]]),
      rightLeg: tr(0.45, [0.06, [-20, 0, 0]], [0.18, [10, 0, 0]]),
    },
  },
  k_haymaker: {
    len: 0.55,
    who: "k",
    desc: "Black flash 4: full-body haymaker.",
    bones: {
      rightArm: tr(0.55, [0.1, [-60, 70, 0]], [0.22, [-95, -55, 0]], [0.4, [-90, -60, 0]]),
      body: tr(0.55, [0.1, [5, 45, 0]], [0.22, [10, -40, 0]], [0.4, [8, -38, 0]]),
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
      /** @type {Record<string, number[]>} */
      const rotation = {};
      for (const [t, r] of track) rotation[t.toFixed(2)] = [...r];
      bones[bone] = { rotation };
    }
    animations[animId(key)] = { animation_length: a.len, bones };
  }
  return { format_version: "1.8.0", animations };
}
