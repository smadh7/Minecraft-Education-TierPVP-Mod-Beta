// =============================================================================
//  Tier PvP — central configuration
//  Everything a server owner may want to tweak lives here.
//  NOTE: this file must stay free of @minecraft/* imports (it is unit-tested
//  in plain Node.js).
// =============================================================================

export const CONFIG = {
  /** Namespace used for commands, tags, dynamic properties and scoreboards. */
  ns: "tpvp",

  // ---------------------------------------------------------------------------
  //  Elo / ranking
  // ---------------------------------------------------------------------------
  elo: {
    /** Everyone starts here (Unranked — LT5 starts at 1100). */
    start: 1000,
    /** Rating can never go below this. */
    floor: 0,
    /** Standard Elo K-factor once a player is established. */
    k: 32,
    /** Higher K while a player is still "placing" (first N rated fights). */
    provisionalK: 40,
    provisionalGames: 10,
    /**
     * Losers drop this fraction of what an equivalent win would give.
     * 0.8 = deaths hurt, but not as much as kills help (light inflation keeps
     * the ladder climbable on small school servers).
     */
    lossFactor: 0.8,
    /** Mode multipliers requested: FFA 0.7x, Duels 1.2x. */
    multipliers: { ffa: 0.7, duel: 1.2 },
    /** Any rated kill moves at least this much (unless anti-farm zeroes it). */
    minChange: 1,
    /** Hard cap for one single fight. */
    maxChange: 60,
  },

  /**
   * FFA anti-farming: killing the same player repeatedly inside the window
   * gives diminishing Elo (1st kill 100%, 2nd 75%, ... 5th+ 0%).
   */
  antiFarm: {
    ffaWindowTicks: 20 * 60 * 10, // 10 minutes
    ffaFactors: [1, 0.75, 0.5, 0.25, 0],
    duelWindowTicks: 20 * 60 * 30, // 30 minutes
    duelFactors: [1, 1, 1, 0.75, 0.5, 0.25],
  },

  // ---------------------------------------------------------------------------
  //  Combat
  // ---------------------------------------------------------------------------
  combat: {
    /** Last-hit credit window (void / fall / lava / crystal kills, combat log). */
    tagTicks: 20 * 15,
    /** FFA spawn protection (cancelled as soon as you attack). */
    spawnProtectionTicks: 20 * 3,
    /** Below arena floor by this many blocks = void death. */
    voidDepth: 10,
    /** Placed blocks in FFA disappear after this long (BuildFFA style). */
    ffaBlockDecayTicks: 20 * 20,
    /** Sweep stray liquids / fire / webs from FFA maps this often. */
    ffaSweepTicks: 20 * 15,
  },

  /**
   * Java attribute swapping mirror.
   * In Java, switching hotbar slot and attacking in the SAME game tick makes
   * the hit use the stats (attack damage + cooldown charge) of the item you
   * LEFT, while enchantments / item behaviour (Breach, Density, smash, shield
   * disable) come from the item you SWITCHED TO.
   */
  attributeSwap: {
    enabled: true,
    /**
     * Max ticks between the hotbar switch and the hit.
     * 0 = must be the exact same server tick (harder than Java because of
     *     Bedrock packet jitter). 1 = same tick or the very next one
     *     (~50-100 ms), which matches Java's practical difficulty.
     */
    windowTicks: 1,
    /** Swapping to a weaker item and hitting immediately deals less (Java-faithful). */
    penalty: true,
    /** Show a small action-bar hint when a swap lands (players can toggle it). */
    defaultHints: true,
    /**
     * Optional Java-fidelity refinements (see docs/ATTRIBUTE_SWAPPING.md).
     * OFF by default so V1 timing and difficulty stay exactly as they are.
     *  resetChargeOnAttack: Java also resets the attack-strength timer when
     *    you swing, so the "from" item's charge counts from the later of
     *    "selected" and "last hit" (stops spam swap-hits getting full damage).
     *  scaleDeltaOnCrit: multiply the correction by 1.5 on a falling crit,
     *    because Java's crit multiplier applies to the swapped base damage.
     */
    resetChargeOnAttack: false,
    scaleDeltaOnCrit: false,
  },

  // ---------------------------------------------------------------------------
  //  Duels
  // ---------------------------------------------------------------------------
  duels: {
    requestExpiryTicks: 20 * 60,
    countdownSeconds: 3,
    maxDurationTicks: 20 * 60 * 6, // 6 min -> draw
    boxingHitsToWin: 100,
    /** Matchmaking range: start ± this, widen per second waited, unlimited after cap. */
    queueBaseRange: 100,
    queueRangePerSecond: 25,
    queueUnlimitedAfterSeconds: 20,
    /** Number of private arena copies per map (concurrent duels). */
    slotsPerMap: 5,
    sumoSlots: 5,
  },

  // ---------------------------------------------------------------------------
  //  World layout (all builds float in the sky — a Flat or Void world is best)
  // ---------------------------------------------------------------------------
  world: {
    dimension: "minecraft:overworld",
    lobby: { x: 0, y: 150, z: 0 },
    lobbySpawn: { x: 0.5, y: 151, z: 11.5 },
    ffaY: 140,
    ffaOrigins: {
      colosseum: { x: 1000, z: 0 },
      forest: { x: 1000, z: 200 },
      citadel: { x: 1000, z: 400 },
    },
    ffaRadius: 32,
    duelY: 140,
    duelBaseX: 2000,
    duelSpacing: 100,
    duelRadius: 21,
    sumoZ: 400,
    sumoSpacing: 60,
    /** Bump to force every arena to rebuild after an update. */
    buildVersion: 1,
    /** Bump to rebuild only the spawn lobby (V2 = network-style lobby). */
    lobbyVersion: 2,
    /** Practice wing: private training pits (one player + one AI opponent each). */
    practiceY: 140,
    practiceBaseX: 3000,
    practiceZ: 0,
    practiceSpacing: 60,
    practiceRadius: 14,
    practiceSlots: 8,
  },

  // ---------------------------------------------------------------------------
  //  Practice (AI opponents). Practice never changes Elo.
  // ---------------------------------------------------------------------------
  practice: {
    /** Seconds before a defeated bot respawns. */
    respawnSeconds: 3,
    /** Default difficulty for new players / admin spawns. */
    defaultDifficulty: "normal",
    /** Max number of admin-spawned "free" bots alive at once. */
    maxFreeBots: 12,
  },

  // ---------------------------------------------------------------------------
  //  Combat logging
  // ---------------------------------------------------------------------------
  combatLog: {
    /**
     * Winner's reward multiplier, interpolated on the logger's health:
     * at or below lowHealth (fraction of max) -> lowMult, at or above
     * highHealth -> highMult, linear in between.
     */
    lowHealth: 0.25,
    highHealth: 0.9,
    lowMult: 0.6,
    highMult: 0.3,
    /** The logger always loses at least what a real death would cost. */
    loserMinMult: 1.0,
    /** Every extra combat log inside the window costs +25% more. */
    repeatWindowTicks: 20 * 60 * 60,
    repeatPenaltyStep: 0.25,
    repeatPenaltyMax: 2.0,
    /** Drop the logger's inventory where they stood (FFA / duels). */
    dropLoot: true,
    /** Dropped combat-log loot despawns after this long. */
    lootLifetimeTicks: 20 * 45,
  },

  // ---------------------------------------------------------------------------
  //  Administration
  // ---------------------------------------------------------------------------
  admin: {
    /** Recognised admin usernames (case-insensitive). They get the ADMIN title. */
    names: ["MADHUP"],
    /**
     * Also let world operators open /admin. Off by default: only the names
     * above get the panel. (Operators keep the older /setup, /setelo,
     * /resetstats commands either way.)
     */
    allowOperators: false,
  },

  // ---------------------------------------------------------------------------
  //  Playtime tracker
  // ---------------------------------------------------------------------------
  playtime: {
    /** Flush in-memory counters to world storage this often. */
    saveEverySeconds: 60,
    /** Never credit more than this many seconds per update (protects against paused / frozen worlds). */
    maxStepSeconds: 5,
  },

  // ---------------------------------------------------------------------------
  //  Rank-up presentation
  // ---------------------------------------------------------------------------
  effects: {
    /** Show the Elo change toast after every rated fight. */
    eloToast: true,
    /** Play the camera "title unlocked" presentation (lobby only, never mid-fight). */
    cutscenes: true,
    /** Length of the title presentation in ticks. */
    cutsceneTicks: 100,
  },

  /** Global leaderboard size. */
  leaderboardSize: 10,
  /** Show a "TOP ELO" sidebar scoreboard for everyone (off = cleaner screen). */
  sidebarLeaderboard: false,
  /** Show health under name tags ("20 HP"). */
  healthBelowName: true,
};
