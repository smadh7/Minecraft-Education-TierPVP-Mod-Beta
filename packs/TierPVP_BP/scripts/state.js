// =============================================================================
//  In-memory player sessions (where a player is and what they're doing).
//  Not persisted: on reload / rejoin everybody is safely returned to spawn.
// =============================================================================

/**
 * @typedef {object} SwapTrack
 * @property {number} slot
 * @property {string|undefined} item
 * @property {number} heldSince
 * @property {number} swapTick        tick of the last hotbar change
 * @property {string|undefined} swapFrom
 * @property {number} swapFromHeld    ticks the previous item was held
 * @property {number} consumedSwap    swapTick already used for a swap-hit
 * @property {number} [lastAttack]    tick of the last landed melee/ranged hit (optional Java charge reset)
 *
 * @typedef {object} Session
 * @property {"lobby"|"ffa"|"duel"|"practice"|"afk"|"clutch"|"build"|"boat"} mode  V2.5: "clutch" = on a Water Clutch tower (match or training); V2.8: "build" = BUILD role in a construction zone; 2.9: "boat" = Ice Boat Racing (racing or spectating)
 * @property {string} [buildZone]    V2.8: construction zone the builder is in
 * @property {{x:number,y:number,z:number}} [buildSafe] V2.8: last position inside a zone
 * @property {string} [arenaId]
 * @property {string} [kitId]
 * @property {string} [eventKitId]   V2.8: kit an FFA event lends for its duration (OG NETHERITE); refills / perks / kit rules use it, ratings and stats keep kitId
 * @property {number} [duelId]
 * @property {number} protectedUntil
 * @property {boolean} [protectNoted]  V2.8: "spawn protection over" shown
 * @property {number} [protectNoteTick] V2.8: last "can't attack yet" note
 * @property {{mapId:string, kitId:string}} [lastFfa]
 * @property {string} [queueKit]
 * @property {number} [queueSince]
 * @property {{id:string, name:string, tick:number}} [lastAttacker]
 * @property {SwapTrack} swap
 * @property {number} [wcPickupNote] V2.9.1: last "keep your water" hint (Water Clutch empty-bucket guard)
 * @property {number} lastMenuTick
 * @property {number} [lastChatTick]
 * @property {number} [glideTicks]   elytra ticks used this life (Mace kit budget)
 * @property {number} [kitGive]      V2.13: bumped by every inventory wipe (cancels a pending elytra hand-out)
 * @property {string} [animal]       chosen Animal-kit mob
 * @property {number[]} [slotChanges] recent hotbar-change ticks (swap spam guard)
 * @property {{x:number,y:number,z:number}} [lastSafe] last position inside the arena shell
 * @property {number} [afkSince]
 * @property {number} [hudHoldUntil] V2.2: stats HUD paused until this tick (a notice / item name is showing)
 * @property {number} [hudSlot]      V2.2: hotbar slot seen by the HUD loop (item-name popup detection)
 * @property {number} [hudShownTick] V2.2: last tick the stats line was sent
 * @property {boolean} [piccoloDone] V2.12: CAPED AURA done (the AFK proximity check stops)
 * @property {string} [purgeMode]    2.8.1: mode seen by the lobby inventory guard (arrival detection)
 * @property {number} [purgeSince]   2.8.1: tick the player arrived in the lobby / AFK garden
 * @property {number} [formsOpen]    V2.2: server forms currently open for this player
 * @property {string} [maceVariant]  V2.4: variant of the kit given last (perma | fireworks | noely); V2.4.1: Mace or Spear
 * @property {number[]} [lifeKillTicks] V2.4: ticks of the kills in this arena life (quests: chains / streaks)
 * @property {number} [flashUntil]   V2.4: inside a Victory Flash until this tick (protected, frozen)
 * @property {number} [dnUntil]  V2.12: hit by the ADMIN Death Note until this tick (that death is unrated)
 * @property {{kitId:string, variant?:string, since:number}} [layoutEdit] V2.4: kit layout editor open
 * @property {number} [titleBusyUntil] V2.4: a real title is on screen until this tick (quest tracker waits)
 * @property {string} [flashFx] V2.10: Victory Flash overlay on screen at this intensity ("full"|"soft"|"off")
 * @property {boolean} [flashSkip] V2.11: this viewer allows skipping the flash on screen (SKIP label shown)
 * @property {string} [questHud]     V2.4: last quest tracker text sent
 * @property {number} [questHudTick] V2.4: tick it was sent
 * @property {boolean} [wcQueued]    V2.5: waiting in the Water Clutch queue (still in the lobby)
 * @property {{route:string, start:number, cp:number, lastCp?:{x:number,y:number,z:number}}} [pk] V2.5: parkour run in progress
 * @property {number} [liftTicks]    V2.5: ticks standing on an annex lift pad
 * @property {boolean} [annexHint]   V2.5: saw the annex orientation line this session
 * @property {{n:number, victims:Record<string,number>, lastKill?:{victim:string,tick:number}, kit?:string}} [ks] V2.7: live killstreak (session only: ends with the life / a restart)
 * @property {number[]} [brainrotSeen] V2.8: billboard pictures seen this session (corners.js)
 * @property {number[]} [knocks]      V2.8: recent knocks on the log statue
 * @property {number} [duoTick]       V2.8: last duo statue tap
 * @property {number} [recoveryKill]  V2.12: tick of a clean respawn forced by the recovery (that death is not counted)
 * @property {number} [selfRecoverTick] V2.12: last /tpvp:recover used on themselves
 */

/** @type {Map<string, Session>} */
export const sessions = new Map();

/** @returns {Session} */
export function session(playerOrId) {
  const id = typeof playerOrId === "string" ? playerOrId : playerOrId.id;
  let s = sessions.get(id);
  if (!s) {
    s = {
      mode: "lobby",
      protectedUntil: 0,
      swap: { slot: -1, item: undefined, heldSince: 0, swapTick: -100, swapFrom: undefined, swapFromHeld: 0, consumedSwap: -1 },
      lastMenuTick: 0,
    };
    sessions.set(id, s);
  }
  return s;
}

/** V2.8: the kit a player is actually fighting with (an event's loan kit first). */
export function fightKitId(s) {
  return s?.eventKitId ?? s?.kitId;
}

export function dropSession(id) {
  sessions.delete(id);
}
