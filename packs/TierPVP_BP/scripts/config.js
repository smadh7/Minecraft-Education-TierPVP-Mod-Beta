// =============================================================================
//  Tier PvP — central configuration
//  Everything a server owner may want to tweak lives here.
//  NOTE: this file must stay free of @minecraft/* imports (it is unit-tested
//  in plain Node.js).
// =============================================================================

/** Add-on version (written into exports; checked against the manifests by the tests). */
export const ADDON_VERSION = "2.13.1";

export const CONFIG = {
  /** Namespace used for commands, tags, dynamic properties and scoreboards. */
  ns: "tpvp",

  // ---------------------------------------------------------------------------
  //  Elo / ranking
  // ---------------------------------------------------------------------------
  elo: {
    /**
     * New players start here (V2.1: 750, Unranked — LT5 starts at 900).
     * Only used for brand-new profiles and kits a player has never played;
     * existing ratings are never changed.
     */
    start: 750,
    /**
     * Placement: a new player stays Unranked and their Elo is frozen at
     * `start` until they reach this many kills. Afterwards their tier comes
     * from Elo. Profiles that existed before V2.1 are already placed.
     */
    placementKills: 10,
    /** Established players fighting someone still in placement get this share of the usual Elo swing. */
    placementOpponentScale: 0.5,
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
    // V2.11 FFA repeat kills: per killer-victim pair, rolling window. Kills
    // 1-2 of the same player inside 60 s are rated in full, the 3rd+ give 0.
    // (Replaces the 10-minute diminishing ffaFactors above for FFA kills;
    // duels keep their anti win-trading factors.)
    pairWindowMs: 60 * 1000,
    pairFullKills: 2,
  },

  // ---------------------------------------------------------------------------
  //  Combat
  // ---------------------------------------------------------------------------
  combat: {
    /** Last-hit credit window (void / fall / lava / crystal kills, combat log). */
    tagTicks: 20 * 15,
    /**
     * V2.8 spawn protection after every spawn into a fight (FFA, duels, Sumo
     * rounds, practice rounds, event spawns): no damage either way, you
     * can't attack either; ends by itself. Never below 5 s (spawnprot.js).
     */
    spawnProtectionTicks: 20 * 5,
    /**
     * V2.8: arrows shot from a BOW by a player deal this many times their
     * vanilla damage (crossbows, tridents, practice-bot arrows unchanged).
     */
    bowDamageMult: 2.5,
    /** Below arena floor by this many blocks = void death. */
    voidDepth: 10,
    /** Sumo: falling this far below the platform top loses the round. */
    sumoFallDepth: 2,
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
     *     Bedrock packet jitter). 1 = same tick or the very next one (V1/V2).
     * 2 = V2.1 default: up to 2 ticks (~100-150 ms) after the switch, a modest
     *     widening requested by playtesters (see docs/ATTRIBUTE_SWAPPING.md).
     *     Damage maths are unchanged and each switch still powers one hit.
     */
    windowTicks: 2,
    /**
     * Slot-spam guard (V2.1). More than `spamMaxSwitches` hotbar changes
     * inside `spamWindowTicks` before a hit = no swap bonus for that hit.
     * Players who mash the number keys / scroll wheel to hit the window by
     * luck get no advantage; one clean switch still works.
     */
    spamWindowTicks: 6,
    spamMaxSwitches: 2,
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
    /**
     * V2.8: a VALID swap (a real bonus-earning swap-hit that landed on a real
     * player in rated FFA / duels) earns 0.5 Elo. Elo is a whole number, so
     * halves are banked and credited as +1 every second valid swap.
     * Anti-farm caps (per attacker, kept for the whole server session, a
     * relog does not reset them).
     */
    elo: {
      perSwap: 0.5,
      minGapTicks: 20,
      maxPerVictimPerMinute: 4,
      maxPerVictimPerHour: 12,
      maxPerHour: 30,
    },
  },

  // ---------------------------------------------------------------------------
  //  Duels
  // ---------------------------------------------------------------------------
  duels: {
    requestExpiryTicks: 20 * 60,
    /** V2.8: 5 s (frozen + spawn-protected) = the duel spawn protection. */
    countdownSeconds: 5,
    maxDurationTicks: 20 * 60 * 6, // 6 min -> draw
    /** Boxing ("punch mode"): first to this many hits wins. Admins can switch between the allowed values. */
    boxingHitsToWin: 50,
    boxingHitOptions: [30, 50],
    /** Each landed punch only counts once: a second hit on the same victim inside this many ticks is ignored (vanilla hurt cooldown). */
    boxingHitCooldownTicks: 9,
    /** Sumo: round wins needed to take the match (1 = single round). */
    sumoRoundsToWin: 2,
    /** Pause between sumo rounds (players frozen + spawn-protected at their spawns; V2.8: 5 s). */
    sumoRoundDelayTicks: 100,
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
      // V2.8 maps (built on first use / by /tpvp setup; nothing existing moves)
      sift: { x: 1000, z: 600 },
      ocean: { x: 1000, z: 800 },
      end: { x: 1000, z: 1000 },
      // V2.9.1: the new THE SIFT (the copper map keeps id "sift" + z 600)
      thesift: { x: 1000, z: 1200 },
    },
    ffaRadius: 32,
    /**
     * V2.9.1: per-map radius overrides (bigger maps). FFA origins are 200
     * apart and duel copies 100 apart, so these never overlap a neighbour
     * (tests/maps.test.mjs). Ocean Island grew from 32 / 21.
     */
    mapRadius: { ffa: { ocean: 56, thesift: 48 }, duel: { ocean: 30, thesift: 28 } },
    duelY: 140,
    duelBaseX: 2000,
    duelSpacing: 100,
    duelRadius: 21,
    sumoZ: 400,
    /** V2.8: duel rows (z) of the new maps - row 4 (z 400) is the sumo row, so they continue at 500+. */
    duelRows: { sift: 500, ocean: 600, end: 700, thesift: 800 },
    sumoSpacing: 60,
    /** Bump to force every arena to rebuild after an update. */
    buildVersion: 2,
    /**
     * Bump to rebuild only the spawn lobby. 1 = V1 lobby, 2+ = network-style
     * hub. V2.2 = 3: lower leaderboard boards, podium mannequins.
     * V2.5 = 4: two gates in the south wall to the new annex (patched in
     * place from 2 / 3: only the gate + corridor cells are re-placed).
     */
    lobbyVersion: 5, // V2.9.1: 5 = the KING OF VOWS shrine (patched in place from 2 / 3 / 4)
    /** Practice wing: private training pits (one player + one AI opponent each). */
    practiceY: 140,
    practiceBaseX: 3000,
    practiceZ: 0,
    practiceSpacing: 60,
    practiceRadius: 14,
    practiceSlots: 8,
    /** AFK garden: small protected island for /afk. */
    afk: { x: -300, y: 150, z: 0 },
    afkRadius: 9,
    afkVersion: 2, // V2.12: + the Piccolo mountain (rebuilds only the AFK garden)
    /**
     * V2.5 lobby annex (south of the spawn lobby, through two new gates in
     * its south wall): Water Clutch towers + training tower, spectator
     * stands, Sky Deck, parkour, cosmetic showcase, Hall of Fame and a
     * secret room. Built as its own unit: the spawn lobby itself is never
     * cleared or rebuilt for it. Bump to rebuild only the annex.
     */
    annexVersion: 1,
  },

  // ---------------------------------------------------------------------------
  //  Kit rules (V2.1)
  // ---------------------------------------------------------------------------
  kits: {
    /**
     * Elytra (Mace kit): seconds of gliding per life. Vanilla elytra lose
     * 1 durability per second of gliding and stop working at 1 durability
     * left, so the elytra is handed out with exactly (seconds + 1) durability
     * left, and the script also counts gliding ticks as a backup so nothing
     * (repair, unbreaking, swapping elytras) can extend it.
     */
    elytraSeconds: 20,
    /** Spawn eggs given by Animal kits, and the max of your mobs alive at once. */
    animalEggs: 2,
    /** V2.8 Cart PvP: unused TNT minecarts are removed after this (ticks), or when no player of that arena is within cartNearby blocks. */
    cartTtlTicks: 20 * 60,
    cartNearby: 24,
    animalMaxAlive: 3,
    /** Trapper: deepest a Trapper may dig below the arena floor surface (0 = floor surface only). */
    trapperDigDepth: 1,
    /** Trapper: max blocks one Trapper can change per life (bounds the restore journal). */
    trapperMaxBlocks: 600,
    /**
     * Trapper blueprint repair (V2.2, FFA only). When a Trapper's life ends,
     * the area around everything they changed is compared with the map's own
     * build plan and every block that differs is put back (lava + water
     * cobblestone / obsidian, blocks moved by pistons, ...). Padding around
     * the Trapper's changes, in blocks: liquids flow up to ~7, a piston line
     * reaches 13 (and a piston pushed by another piston 13 further).
     */
    trapperRepairPad: 8,
    trapperRepairPistonPad: 27,
    /** Blocks compared per tick by the repair job (spread over ticks: no lag spike). */
    trapperRepairPerTick: 3000,
  },

  // ---------------------------------------------------------------------------
  //  Practice (AI opponents). Practice never changes Elo.
  // ---------------------------------------------------------------------------
  practice: {
    /** Seconds before a defeated bot respawns. */
    /** V2.8: 5 s = the practice spawn protection (the opponent appears after it). */
    respawnSeconds: 5,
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
     * above get the panel. Since V2.2 /setelo, /addelo and /resetstats
     * follow the same rule (MADHUP only); operators keep /setup.
     */
    allowOperators: false,
  },

  // ---------------------------------------------------------------------------
  //  V2.13 TEMP SUBSTITUTE ADMIN (tsalogic.js): a LIMITED recovery role, not an
  //  admin - recover stuck players, send players to the lobby, rebuild the
  //  world. Bound to the player's world id on first sight; the ADMIN can
  //  revoke / re-bind / reassign it in /admin (stored in the world).
  // ---------------------------------------------------------------------------
  tempAdmin: { name: "CHIANG_O", enabled: true },

  // ---------------------------------------------------------------------------
  //  V2.8 roles (see roleslogic.js). ADMIN stays config-only (admin.names).
  // ---------------------------------------------------------------------------
  roles: {
    /** Always BUILD (can't be removed in game). Admins can add / remove more. */
    build: ["JIA_E"],
    /** Always DEV (can't be removed in game). Admins add more with /dev add. */
    dev: [],
    /** V2.12: always MODERATOR (can't be removed in game). Admins add more with /dev add <name> mod. */
    mod: [],
  },

  // ---------------------------------------------------------------------------
  //  V2.12 ADMIN Death Note (deathnote.js). Damage in health points (2 = one heart).
  // ---------------------------------------------------------------------------
  deathNote: {
    enabled: true,
    minDamage: 1,
    maxDamage: 40,
    defaultDamage: 20,
  },
  // ---------------------------------------------------------------------------
  //  V2.8 features
  // ---------------------------------------------------------------------------
  v28: {
    corners: {
      /** Brainrot corner: seconds per picture on the rotating billboard (5 pictures). */
      rotateSeconds: 6,
      /** Trump vs Netanyahu corner: how long the paired companions follow you. */
      duoSeconds: 180,
      duoCooldownSeconds: 30,
      /** Knock three times on the log statue within this many ticks. */
      knockWindowTicks: 60,
    },
  },

  build: {
    /**
     * Designated construction zones (fixed). Far away from the lobby (0,150,0),
     * the AFK garden (-300,150,0) and every arena (x >= 1000): builders can
     * never touch the game areas. Admins can add more zones in game
     * (Admin Panel > Roles > Construction zones), never overlapping these.
     */
    zones: [{ id: "plot", name: "Construction plot", min: { x: -700, y: 100, z: -100 }, max: { x: -501, y: 220, z: 99 }, spawn: { x: -599.5, y: 141, z: 0.5 } }],
    /** How often build mode is checked (zone fence, Creative, role still held). */
    checkTicks: 10,
  },

  // ---------------------------------------------------------------------------
  //  Timed minigame events (V2.3) - FFA arenas only, never in duels/practice
  // ---------------------------------------------------------------------------
  events: {
    /** V2.8 softlock guard: hard cap for any event (seconds), whatever it extends itself to. */
    maxEventSeconds: 600,
    /** Default for the admin toggle (Admin panel > Events). */
    enabled: true,
    /** Random gap between events (one at a time). */
    minGapSeconds: 300,
    maxGapSeconds: 600,
    /** Announcement before an event starts. */
    warningSeconds: 5,
    /** Players needed in one FFA arena; otherwise retry later. */
    minPlayers: 2,
    retrySeconds: 30,
    /** Relative chance of each event (0 = never). */
    weights: { nuke: 1, elo_nuke: 1, murderer: 1, sniper: 1, lava: 1, warden: 1, bounty: 1, cosmic: 1, og_netherite: 1, red_blue: 1, american: 1, war: 1, chaos: 1, huss: 1, rlgl: 1, zombies: 1, elo_rain: 0, death_note: 1 },
    /** V2.12 DEATH NOTE: one random holder gets a one-use note (fixed damage to one player). Holder kills: holderScale x Elo; every death: -deathLoss Elo. */
    death_note: { seconds: 90, holderScale: 0.3, deathLoss: 2, noteDamage: 14 },
    // ---- V2.8 events (rewards are paid once per event, to players still in the arena) ----
    /** Two balanced teams, no friendly fire; the team with more kills wins (+winReward Elo each). */
    red_blue: { seconds: 90, winReward: 3 },
    /** Fireworks, Jump Boost + Speed, an Eagle Dash feather; kills give killScale x Elo. */
    american: { seconds: 45, killScale: 1.25, dashCooldownTicks: 80, dashPower: 2.2, dashLift: 0.75 },
    /** Two armies with a General each (Strength I + Resistance I). Kill the enemy General to win at once (+winReward each, +generalBonus for the slayer). */
    war: { seconds: 120, winReward: 4, generalBonus: 5 },
    /** A random modifier hits the whole arena every everyTicks. */
    // V2.9.1: CHAOS runs every event in phases (chaoslogic.CHAOS_PHASES); the phase table lives there.
    chaos: { phases: true },
    /** Hot potato: hit someone to pass it on. Whoever holds it when the fuse ends is blown up (no Elo lost); the rest get +surviveReward. */
    huss: { seconds: 30, passCooldownTicks: 20, surviveReward: 2 },
    /** PvP off. Move during a red light = out (no Elo lost). Survivors get +surviveReward. Ranges in ticks. */
    rlgl: { seconds: 45, greenMin: 60, greenMax: 120, redMin: 40, redMax: 70, graceTicks: 10, tolerance: 0.4, surviveReward: 3 },
    /** Zombie waves (fire-resistant, removed at the end). Deaths to zombies cost no Elo; the top zombie slayer gets +topReward. */
    zombies: { seconds: 60, everyTicks: 160, perWave: 4, cap: 16, topReward: 5 },
    /** ADMIN ONLY. The pool (Elo) is split into drops that rain on the arena; walk into one to collect it. Never pays more than the pool. */
    elo_rain: { seconds: 30, pool: 100, minPool: 10, maxPool: 500, drops: 20, pickupRadius: 2, dropLifeTicks: 120 },
    /** V2.8: everyone in the arena gets the original NethOP kit; unrated; kits restored after. */
    og_netherite: { seconds: 60 },
    nuke: { seconds: 10, size: 5, eloNukeSize: 7, minDist: 6, maxDist: 13, killScale: 0.3, eloLossMin: 30, eloLossMax: 30 }, // V2.12: ELO NUKE = exactly 30 Elo (was a 50-100 roll)
    murderer: { seconds: 20, strengthLevel: 5, killScale: 0.4 },
    sniper: { seconds: 30, jumpLevel: 5, killScale: 0.35 },
    lava: { seconds: 40, layerEveryTicks: 50, maxLayers: 7, damagePerSecond: 4, windCharges: 5 },
    warden: { seconds: 20, health: 150, reward: 30 },
    bounty: { seconds: 30, reward: 20, passCooldownTicks: 20 },
    cosmic: {
      seconds: 20,
      cutsceneTicks: 70,
      completeReward: 2,
      /** whoever kills the Cosmic player without being the top damage dealer */
      killerScale: 0.3,
      /** top damage dealer on the Cosmic player */
      topScale: 0.6,
      /** the Cosmic player's own loss when killed */
      loserScale: 0.3,
      /**
       * V2.8 Cosmic Garou rework. 30 hearts (Health Boost X while
       * transformed; on the way out the health is scaled back down so a
       * badly hurt Cosmic player does NOT come back at full health).
       * Netherite gear instead of the old dyed leather; the old Resistance II
       * is gone (30 hearts + netherite is tanky enough - powerful, not
       * invincible: a group still takes them down within the 20 s).
       */
      hearts: 30,
      /** Resistance amplifier while transformed (-1 = none). */
      resistanceAmp: -1,
      gear: { armorEnchants: { unbreaking: 3 }, swordEnchants: { sharpness: 2, unbreaking: 3 } },
      massSink: { cooldownTicks: 60, damage: 6, radius: 2.5, push: 4.5, lift: 1.0 },
      /** fallTicks: the blade is visible falling first; a target that got more than hitRadius blocks away dodges it. */
      orbital: { range: 24, damage: 12, lift: 2.2, fallTicks: 8, hitRadius: 2.5 },
      /** cooldownTicks counts from the END of the 3 s window (3 s on, 8 s off). */
      counter: { windowTicks: 60, cooldownTicks: 160, push: 3.5, lift: 0.9 },
      supernova: { flightTicks: 60, holeTicks: 80, radius: 10, pull: 0.7, coreDamage: 2 },
    },
  },

  // ---------------------------------------------------------------------------
  //  V2.7.1 save-data safety (data.js)
  // ---------------------------------------------------------------------------
  data: {
    /** Retry reading the player data this often (ticks) while it cannot be read. */
    retryTicks: 40,
    /** Save every online player's profile this often (seconds), on top of the saves after every change. */
    autosaveSeconds: 60,
    /** Retry failed saves this often (ticks). */
    pendingRetryTicks: 100,
    /**
     * A player joins with a NEW player id but exactly one saved profile has
     * the same name (and its owner is not online): that profile is moved to
     * the new id instead of creating an empty one (a copy of the old entry
     * is kept as backup "idchange:<old id>"). Two or more matches: nothing is
     * guessed, the admin is told.
     */
    recoverByName: true,
    /**
     * An EMPTY saved profile (no stats, no unlocks) whose player still has
     * progress in one of the automatic backups gets that progress back on
     * load (newest backup first; unlocks earned since are kept). Players
     * whose stats an admin reset (admin log / reset marker) are skipped.
     */
    recoverFromBackups: true,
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

  // ---------------------------------------------------------------------------
  //  V2.4: Mace variants, quests, Victory Flashes, titles, kit layouts
  // ---------------------------------------------------------------------------
  v24: {
    mace: {
      /** Variant used until a player picks one ("perma" | "fireworks" | "noely"). */
      defaultVariant: "perma",
      /**
       * FIREWORKS variant: seconds of continuous flight from a full elytra.
       * Vanilla elytra: 432 durability, -1 per second of gliding, stops at 1
       * left. The script adds wear so the whole bar lasts this long:
       * total wear = (432 - 1) / 25 = 17.24 per second (vanilla 1 + script
       * 16.24), i.e. ~3.45 per 4-tick check. See kitrules.js fireworkWear().
       */
      fireworksFlightSeconds: 25,
      fireworkRockets: 64,
    },
    flash: {
      /**
       * Ticks the killer has to press SNEAK after a legit kill (V2.4.1: 3 s,
       * was 2 s - long enough to read the bottom-screen prompt + countdown).
       * Only Sneak is supported; a controller's B button is NOT claimed.
       */
      windowTicks: 60,
      /** Hard cap for any Victory Flash (safety restore after this many ticks). */
      maxTicks: 112, // V2.12: TRAIN CHOKE re-paced to 112 ticks (the longest flash)
      /** Players within this many blocks also see / hear the flash (they are in the same world anyway). */
      audienceRadius: 32,
      /** Only one flash per arena at a time (keeps fights readable). */
      perArena: 1,
    },
    quests: {
      /** A kill only counts for quests if the same victim was not counted in the last N seconds. */
      sameVictimCooldownSeconds: 120,
      /** Top-right quest tracker refresh (ticks). */
      hudEveryTicks: 40,
    },
    buttons: {
      /** Secret lobby buttons (BUTTON LOVER). Positions are picked from these offsets around the lobby centre. */
      count: 3,
    },
  },

  // ---------------------------------------------------------------------------
  //  V2.4.1 polish
  // ---------------------------------------------------------------------------
  v241: {
    spear: {
      /** Spear variant until a player picks one. NO ELY = the Spear kit exactly as before V2.4.1. */
      defaultVariant: "noely",
      /** Where the elytra goes in the PERMA ELY / FIREWORKS variants (the web moves to a free inventory slot). */
      elytraSlot: 7,
    },
    titles: {
      /** FORMER GOD: permanent, earned by holding a Top 3 Elo spot once ... */
      formerGod: {
        /** ... with a leaderboard of at least this many players (no "3 players = 3 gods") ... */
        minBoard: 5,
        /** ... after placement and at least this many games. */
        minGames: 10,
      },
      /** Veteran (permanent achievement): total playtime in hours. */
      veteranHours: 10,
    },
    flash: {
      /** Bottom "VICTORY FLASH AVAILABLE" prompt refresh (ticks). */
      promptEveryTicks: 4,
    },
    companion: {
      /** TOJI WORM follows its owner in the lobby / AFK garden only (never in fights). */
      followEveryTicks: 2,
    },
  },

  // ---------------------------------------------------------------------------
  //  V2.7: killstreaks, kit perks, trails + celebrations
  // ---------------------------------------------------------------------------
  v27: {
    streaks: {
      /**
       * Killstreak milestones (legit FFA kills in one life). Past the last
       * one, every `repeatEvery` kills is a milestone too (35, 40, ...),
       * counted under the last milestone ("30+").
       */
      milestones: [3, 5, 10, 15, 20, 25, 30],
      repeatEvery: 5,
      /** Milestones from this size on are announced to the whole server (smaller ones only to the killer). */
      broadcastFrom: 5,
      /** Milestones from this size on also get the particle burst + the equipped celebration. */
      burstFrom: 10,
      /** Ending somebody's streak of at least this size is announced to everybody. */
      announceEndFrom: 5,
      /** The same victim adds to your streak at most once per this many seconds (no farming one player). */
      sameVictimSeconds: 90,
      /** Ended streaks of at least this size are kept in the "recent streaks" list ... */
      recordFrom: 3,
      /** ... which keeps this many entries. */
      recentMax: 5,
      /** Hard cap on particles spawned for one milestone burst. */
      maxParticles: 12,
      /** Delay (ticks) before the small "Streak xN" note, so it never covers the Elo toast. */
      noteDelayTicks: 30,
    },
    perks: {
      /** Assassin BACKSTAB: extra damage for a melee hit from behind ... */
      backstabBonus: 2,
      /** ... when the attacker stands at least this many degrees off the victim's facing (180 = straight behind) ... */
      backstabAngle: 110,
      /** ... at most once per this many ticks per attacker. */
      backstabCooldownTicks: 40,
      /** Berserker BLOODLUST: at or below this health fraction, Strength I ... */
      bloodlustHealth: 0.4,
      /** ... for this many ticks (refreshed by further hits while low, at most every 40 ticks). */
      bloodlustTicks: 100,
      bloodlustRefreshTicks: 40,
      /** Paladin VALOR: Absorption I for this many ticks after a legit kill. */
      valorTicks: 160,
      /** Tidecaller UNDERTOW: a trident hit gives Slowness I for this many ticks. */
      undertowTicks: 30,
      /** Ranger FLEET FOOT: a ranged hit gives Speed I for this many ticks. */
      fleetFootTicks: 60,
    },
    fx: {
      /** Lobby trails: one particle per moving player every this many ticks (lobby + AFK garden only). */
      trailEveryTicks: 8,
      /** A player must have moved at least this far (blocks) since the last check to leave a trail particle. */
      trailMinMove: 0.15,
      /** Celebrations (duel wins, big killstreaks): particles per burst (hard cap). */
      celebrationParticles: 10,
    },
    titles: {
      /** KIT MASTER: rated games in at least this many different kits ... */
      kitMasterKits: 12,
      /** ... with at least this many games each. */
      kitMasterGames: 5,
      /** STREAK HUNTER: killstreak milestones reached in total. */
      streakHunterMilestones: 25,
    },
  },

  // ---------------------------------------------------------------------------
  //  Water Clutch (V2.5). Its rating is separate from every kit / overall Elo.
  // ---------------------------------------------------------------------------
  clutch: {
    /** Default for the admin toggle (Admin panel > Game modes). */
    enabled: true,
    /** Water Clutch rating every player starts with (separate from Elo). */
    startRating: 1000,
    /** Rating change for a clean landing / a failed landing. */
    successDelta: 5,
    failDelta: 20,
    /** The rating never goes below this. */
    floor: 0,
    /** Players per match (one per lane; a tower has 4 lanes). */
    minPlayers: 2,
    maxPlayers: 4,
    /** With at least minPlayers queued, wait this long for more before starting. */
    fillWaitSeconds: 10,
    /** Frozen on the start platform for this long before the release. */
    countdownSeconds: 5,
    /** Competitive drop height (blocks above the landing pad; same for everyone). */
    height: 40,
    /** Training tower heights the player can pick from. */
    trainingHeights: [8, 16, 24, 32, 40],
    /** A landing in water is confirmed after this many ticks without fall damage. */
    confirmTicks: 6,
    /** No landing this long after the release = attempt voided (never rated). */
    timeoutTicks: 200,
    /** Results stay on screen this long before everybody returns to spawn. */
    returnDelayTicks: 70,
    /**
     * Leaving (/spawn, disconnect) AFTER the release counts as a failed
     * landing, so the -20 can't be dodged (like a duel forfeit). Leaving
     * before the release, an admin cancel or a server stop is never rated.
     */
    leaveAfterReleaseIsFail: true,
    /** Training: ticks between a landing and the next automatic drop. */
    trainResetTicks: 30,
    /** Training: short "ready... drop" freeze on the platform. */
    trainCountdownTicks: 30,
    /** Training ends after this many drops in a row without using the bucket (AFK guard). */
    trainAfkLimit: 5,
    /** Water Clutch Champion title: rated successful clutches needed. */
    titleSuccesses: 25,
  },

  /**
   * V2.8 softlock watchdog (softlock.js): once a second every online player
   * is checked for stuck states (input frozen with no owner, a freeze past
   * its hard expiry, a game mode / session state with nothing behind it...).
   * Repairs are per player, logged, and never change Elo / stats / progress.
   */
  softlock: {
    watchdog: true,
  },

  /**
   * 2.9 Ice Boat Racing: an isolated attraction (session mode "boat") on a
   * floating winter island far from every PvP build. Time trials on a shared
   * track; best times live in their own world property (never in profiles,
   * Elo, stats or tiers). The track is built once in the background (after
   * the normal world setup is idle); bump trackVersion to rebuild it.
   */
  iceboat: {
    enabled: true,
    autoBuild: true,
    center: { x: -1500, y: 140, z: 0 },
    trackVersion: 3, // V2.11: wider turns; V2.12: rounded problem turns on MEDIUM + HARD (rebuilds every island once)
    laps: 2,
    gridSlots: 8,
  },

  /** Global leaderboard size. */
  leaderboardSize: 10,
  /** Show a "TOP ELO" sidebar scoreboard for everyone (off = cleaner screen). */
  sidebarLeaderboard: false,
  /** Show health under name tags ("20 HP"). */
  healthBelowName: true,
};
