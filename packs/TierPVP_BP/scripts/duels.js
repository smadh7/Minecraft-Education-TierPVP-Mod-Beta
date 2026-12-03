// =============================================================================
//  Duels: challenge a player (/duel <name>) or join the ranked queue for a kit
//  (random opponent, Elo-based matchmaking). Both players are teleported to a
//  private copy of a map, frozen for a countdown, and the winner gets 1.2x Elo.
// =============================================================================
import { isDown } from "./deathtrack.js";
import { system } from "@minecraft/server";
import { holdInput, releaseInput, OWNERS } from "./inputlock.js";
import { CONFIG } from "./config.js";
import { session } from "./state.js";
import { getKit, ALL_KITS } from "./kits.js";
import { MAPS } from "./maps.js";
import { reserveDuelArena, releaseDuelArena } from "./arenas.js";
import { applyKit, giveLobbyItems } from "./kitapply.js";
import { msg, now, teleport, title, sound, actionbar, playerById, fmtDelta, isValid, healthFraction, heldItemId } from "./util.js";
import { emitV24, flashBusy } from "./v24hooks.js";
import { recordResult } from "./ranking.js";
import { sendToLobby } from "./lobby.js";
import { profileOf } from "./data.js";
import { tierOf } from "./tiers.js";
import { profileBadge } from "./titles.js";
import { settings } from "./settings.js";
import { celebrate } from "./fx.js";
import { protectSession } from "./spawnprot.js";

const D = CONFIG.duels;

/**
 * @typedef {object} Duel
 * @property {number} id
 * @property {string[]} ids
 * @property {string[]} names
 * @property {string} kitId
 * @property {string} mapId
 * @property {import("./arenas.js").Arena} [arena]
 * @property {"preparing"|"countdown"|"fighting"|"ended"} state
 * @property {number} startTick
 * @property {Record<string,number>} hits
 * @property {Record<string,number>} [lastHitTick]  boxing: last counted hit per attacker (dedupe)
 * @property {number} [hitsToWin]   boxing target, fixed when the duel starts
 * @property {Record<string,number>} [rounds]  sumo: rounds won
 * @property {number} [round]       sumo: current round number
 * @property {boolean} [roundLock]  sumo: a fall was already registered this round
 * @property {boolean} [rewarded]   Elo already paid out (guards double rewards)
 * @property {Record<string,boolean>} [hurt] V2.7: players who took damage during the fight (Flawless Victory)
 */

let nextId = 1;
/** @type {Map<number, Duel>} */
export const duels = new Map();
/** @type {{from:string, fromName:string, to:string, kitId:string, mapId:string, expires:number}[]} */
export let requests = [];
/** @type {Map<string, {id:string, since:number}[]>} */
const queues = new Map(ALL_KITS.map((k) => [k.id, []]));

export function duelOf(player) {
  const s = session(player);
  return s.duelId !== undefined ? duels.get(s.duelId) : undefined;
}

export function isBusy(player) {
  const s = session(player);
  return s.mode !== "lobby" || s.duelId !== undefined;
}

// ---------------------------------------------------------------------------
//  Challenges
// ---------------------------------------------------------------------------
export function sendRequest(from, target, kitId, mapId = "random") {
  const kit = getKit(kitId);
  if (!kit) return msg(from, `§cUnknown kit '${kitId}'.`);
  if (!settings().duelsEnabled) return msg(from, "§cDuels are currently disabled by an admin.");
  if (target.id === from.id) return msg(from, "§cYou can't duel yourself.");
  if (isBusy(from)) return msg(from, "§cLeave your current game first (/spawn).");
  if (isBusy(target)) return msg(from, `§c${target.name} is busy right now.`);
  if (mapId !== "random" && !MAPS[mapId]) mapId = "random";
  requests = requests.filter((r) => !(r.from === from.id && r.to === target.id));
  requests.push({ from: from.id, fromName: from.name, to: target.id, kitId, mapId, expires: now() + D.requestExpiryTicks });
  const mapName = mapId === "random" ? "Random map" : MAPS[mapId].name;
  const tier = profileBadge(profileOf(from), tierOf(profileOf(from)));
  msg(from, `§aDuel request sent to §f${target.name} §7(${kit.name}, ${mapName})`);
  msg(target, `§f${from.name} ${tier} §echallenged you to a §f${kit.name} §eduel §7(${mapName})§e!`);
  msg(target, `§7Type §a/accept ${from.name} §7or §c/deny ${from.name} §7- or use the Duels menu. Expires in 60s.`);
  sound(target, "random.orb", 0.8);
}

export function pendingFor(player) {
  const t = now();
  requests = requests.filter((r) => r.expires > t);
  return requests.filter((r) => r.to === player.id);
}

export function acceptRequest(player, fromName = undefined) {
  const list = pendingFor(player);
  const req = fromName ? list.find((r) => r.fromName.toLowerCase().startsWith(fromName.toLowerCase())) : list[list.length - 1];
  if (!req) return msg(player, "§cYou have no pending duel requests" + (fromName ? ` from ${fromName}.` : "."));
  const from = playerById(req.from);
  requests = requests.filter((r) => r !== req);
  if (!from) return msg(player, "§cThat player is no longer online.");
  if (isBusy(from)) return msg(player, `§c${from.name} is busy right now.`);
  startDuel(from, player, req.kitId, req.mapId, "challenge");
}

export function denyRequest(player, fromName = undefined) {
  const list = pendingFor(player);
  const req = fromName ? list.find((r) => r.fromName.toLowerCase().startsWith(fromName.toLowerCase())) : list[list.length - 1];
  if (!req) return msg(player, "§cNo pending duel requests.");
  requests = requests.filter((r) => r !== req);
  msg(player, `§7Denied ${req.fromName}'s duel.`);
  const from = playerById(req.from);
  if (from) msg(from, `§c${player.name} denied your duel request.`);
}

// ---------------------------------------------------------------------------
//  Ranked queue
// ---------------------------------------------------------------------------
export function joinQueue(player, kitId) {
  const kit = getKit(kitId);
  if (!kit) return msg(player, `§cUnknown kit '${kitId}'.`);
  if (!settings().duelsEnabled) return msg(player, "§cDuels are currently disabled by an admin.");
  if (isBusy(player)) return msg(player, "§cLeave your current game first (/spawn).");
  leaveQueue(player, true);
  const s = session(player);
  s.queueKit = kitId;
  s.queueSince = now();
  queues.get(kitId).push({ id: player.id, since: now() });
  giveLobbyItems(player);
  msg(player, `§aQueued for ranked §f${kit.name}§a. Searching for an opponent...`);
  sound(player, "random.click");
}

export function leaveQueue(player, silent = false) {
  const s = session(player);
  if (!s.queueKit) return;
  const q = queues.get(s.queueKit);
  if (q) queues.set(s.queueKit, q.filter((e) => e.id !== player.id));
  s.queueKit = undefined;
  s.queueSince = undefined;
  if (!silent) {
    msg(player, "§7Left the queue.");
    if (s.mode === "lobby") giveLobbyItems(player);
  }
}

export function queueSize(kitId) {
  return queues.get(kitId)?.length ?? 0;
}

function rangeFor(waitedTicks) {
  const sec = waitedTicks / 20;
  if (sec >= D.queueUnlimitedAfterSeconds) return Infinity;
  return D.queueBaseRange + sec * D.queueRangePerSecond;
}

/** Called every second: pair up queued players with compatible Elo. */
export function matchmakingTick() {
  const t = now();
  for (const [kitId, q] of queues) {
    // Drop players who went offline or busy.
    const alive = q.filter((e) => {
      const p = playerById(e.id);
      return p && session(p).mode === "lobby" && session(p).queueKit === kitId;
    });
    queues.set(kitId, alive);
    if (alive.length < 2) {
      for (const e of alive) {
        const p = playerById(e.id);
        if (p) actionbar(p, `§eSearching §f${getKit(kitId).name} §7(${Math.floor((t - e.since) / 20)}s) §8| §7range ±${isFinite(rangeFor(t - e.since)) ? Math.round(rangeFor(t - e.since)) : "any"}`);
      }
      continue;
    }
    const used = new Set();
    for (let i = 0; i < alive.length; i++) {
      if (used.has(alive[i].id)) continue;
      const a = playerById(alive[i].id);
      const ea = profileOf(a).elo;
      let best = -1;
      let bestDiff = Infinity;
      for (let j = i + 1; j < alive.length; j++) {
        if (used.has(alive[j].id)) continue;
        const b = playerById(alive[j].id);
        const diff = Math.abs(ea - profileOf(b).elo);
        if (diff <= rangeFor(t - alive[i].since) && diff <= rangeFor(t - alive[j].since) && diff < bestDiff) {
          best = j;
          bestDiff = diff;
        }
      }
      if (best >= 0) {
        used.add(alive[i].id);
        used.add(alive[best].id);
        const b = playerById(alive[best].id);
        leaveQueue(a, true);
        leaveQueue(b, true);
        startDuel(a, b, kitId, "random", "queue");
      } else {
        actionbar(a, `§eSearching §f${getKit(kitId).name} §7(${Math.floor((t - alive[i].since) / 20)}s)`);
      }
    }
  }
}

// ---------------------------------------------------------------------------
//  Match lifecycle
// ---------------------------------------------------------------------------
// V2.8: an owned input hold (inputlock.js) with a hard expiry - another
// system's unfreeze can't release it, a missed release can't keep it.
function freeze(player, frozen) {
  if (frozen) holdInput(player, OWNERS.duel, { ticks: Math.max(D.countdownSeconds * 20, D.sumoRoundDelayTicks) + 200, reason: "duel countdown / Sumo round pause" });
  else releaseInput(player, OWNERS.duel);
}

export async function startDuel(a, b, kitId, mapId, source) {
  const kit = getKit(kitId);
  for (const p of [a, b]) {
    leaveQueue(p, true);
    requests = requests.filter((r) => r.from !== p.id && r.to !== p.id);
  }
  /** @type {Duel} */
  const duel = {
    id: nextId++,
    ids: [a.id, b.id],
    names: [a.name, b.name],
    kitId,
    mapId,
    state: "preparing",
    startTick: now(),
    hits: { [a.id]: 0, [b.id]: 0 },
    lastHitTick: {},
    hitsToWin: boxingTarget(),
    rounds: { [a.id]: 0, [b.id]: 0 },
    round: 1,
    roundLock: false,
    rewarded: false,
  };
  duels.set(duel.id, duel);
  for (const p of [a, b]) session(p).duelId = duel.id;
  for (const p of [a, b]) msg(p, `§eMatch found! §f${a.name} §7vs §f${b.name} §7(${kit.name}) §8- preparing arena...`);

  const arena = await reserveDuelArena(kit.rules.sumo ? "sumo" : mapId);
  const pa = playerById(a.id);
  const pb = playerById(b.id);
  // V2.8.1: the arena rebuild takes a few seconds. If, meanwhile, the match
  // was called off (/spawn -> forfeit, an admin, the softlock recovery) or a
  // player's duel link was cleared (sendToLobby), the match must NOT start:
  // V2.8.0 still teleported both players into a duel nobody tracked any more
  // - no result, and the survivor stuck in "duel" mode until the watchdog.
  const stillOn = (p) => !!p && session(p).mode === "lobby" && session(p).duelId === duel.id;
  if (!arena || duel.state !== "preparing" || !stillOn(pa) || !stillOn(pb)) {
    if (arena) releaseDuelArena(arena);
    duels.delete(duel.id);
    const calledOff = duel.state !== "preparing";
    for (const p of [pa, pb]) {
      if (!p) continue;
      if (session(p).duelId === duel.id) session(p).duelId = undefined;
      if (calledOff) continue; // endDuel already told them
      msg(p, arena ? "§cDuel cancelled (opponent unavailable)." : "§cAll duel arenas are busy, please try again in a moment.");
      if (!arena && source === "queue") joinQueue(p, kitId);
    }
    return;
  }
  duel.arena = arena;
  duel.state = "countdown";
  const players = [pa, pb];
  players.forEach((p, i) => {
    const s = session(p);
    s.mode = "duel";
    s.arenaId = arena.id;
    s.kitId = kitId;
    s.lastAttacker = undefined;
    // V2.8: spawn protection covers the (5 s) countdown - nobody is hurt
    // and nobody can attack until FIGHT!, whatever reaches them.
    s.protectedUntil = 0;
    protectSession(s, now(), D.countdownSeconds * 20);
    applyKit(p, kitId, { mode: "duel" });
    const sp = arena.duelSpawns[i];
    teleport(p, sp.pos, sp.look);
    freeze(p, true);
  });
  const ta = profileBadge(profileOf(pa), tierOf(profileOf(pa)));
  const tb = profileBadge(profileOf(pb), tierOf(profileOf(pb)));
  for (const p of players) msg(p, `§6Duel §8| §f${pa.name} ${ta} §7vs §f${pb.name} ${tb} §8| §e${kit.name} §7on §e${arena.name}`);

  for (let n = D.countdownSeconds; n > 0; n--) {
    for (const p of players) {
      if (!isValid(p)) continue;
      title(p, `§e${n}`, `§7${kit.name} §8| §7${arena.name}`, 0, 22, 0);
      sound(p, "note.pling", 1 + (D.countdownSeconds - n) * 0.2);
    }
    await system.waitTicks(20);
    if (duel.state !== "countdown") return; // someone left
  }
  duel.state = "fighting";
  duel.startTick = now();
  for (const p of players) {
    if (!isValid(p)) continue;
    session(p).protectedUntil = Math.min(session(p).protectedUntil, now()); // FIGHT! = protection over
    freeze(p, false);
    title(p, "§a§lFIGHT!", kit.rules.boxing ? `§7First to ${duel.hitsToWin} hits` : kit.rules.sumo ? `§7Knock them off! §8(first to ${D.sumoRoundsToWin})` : "", 0, 20, 5);
    if (kit.rules.boxing) actionbar(p, `§aHits: §f0 §7/ ${duel.hitsToWin} §8| §cThem: §f0`);
    sound(p, "mob.wither.spawn", 1.6, 0.4);
  }
}

/**
 * Finish a duel.
 * @param {Duel} duel
 * @param {string|undefined} winnerId undefined = draw
 * @param {string} reason
 */
/**
 * @param {object} [opts] extra recordResult options (combat log scaling)
 */
export function endDuel(duel, winnerId, reason, opts = {}) {
  if (duel.state === "ended") return;
  const wasFighting = duel.state === "fighting" || duel.state === "countdown";
  duel.state = "ended";
  const kit = getKit(duel.kitId);
  const players = duel.ids.map((id) => playerById(id));
  for (const p of players) if (p) freeze(p, false);

  if (winnerId && wasFighting && !duel.rewarded) {
    duel.rewarded = true;
    const wi = duel.ids.indexOf(winnerId);
    const li = 1 - wi;
    const r = recordResult({
      winnerId,
      winnerName: duel.names[wi],
      loserId: duel.ids[li],
      loserName: duel.names[li],
      mode: "duel",
      kitId: duel.kitId,
      ...opts,
    });
    const w = players[wi];
    const l = players[li];
    const secs = Math.max(0, Math.round((now() - duel.startTick) / 20));
    const summary = `§6Duel over §8| §a${duel.names[wi]} §7beat §c${duel.names[li]} §7in §f${kit.name} §8(${reason}, ${secs}s)`;
    for (const p of players) if (p) p.sendMessage(summary);
    // V2.4: quests count duels won by finishing the fight (kill, knock-off,
    // boxing hits - never forfeits / disconnects / time limits); the Victory
    // Flash needs a real kill (the loser died).
    const finished = reason === "kill" || reason === "knocked off" || / hits$/.test(String(reason));
    // V2.7: flawless = the winner took no damage at all in this match (combat.js marks duel.hurt).
    if (w && finished) emitV24({ type: "duelWin", killer: w, mode: "duel", kitId: duel.kitId, farm: r.farm, flawless: !duel.hurt?.[winnerId] });
    // V2.8: Binding Vows (vows.js) - a finished duel the player LOST.
    if (l && finished) emitV24({ type: "duelLoss", killer: l, mode: "duel", kitId: duel.kitId, farm: r.farm });
    if (w && l && reason === "kill") emitV24({ type: "kill", killer: w, victim: l, mode: "duel", kitId: duel.kitId, eloKit: duel.kitId, farm: r.farm, gain: r.gain, kitGain: r.kitGain, peak: r.peakBefore, health: healthFraction(w), weapon: heldItemId(w), where: l.location });
    if (w) {
      msg(w, `§aVictory! ${fmtDelta(r.gain)} Elo${r.farm < 1 ? " §8(reduced: repeat opponent)" : ""}`);
      title(w, "§a§lVICTORY", `${fmtDelta(r.gain)} Elo`, 0, 50, 10);
      sound(w, "random.levelup");
      // V2.7: the winner's equipped celebration (cosmetic; skipped during a Victory Flash).
      if (finished) system.runTimeout(() => celebrate(w), 20);
    }
    if (l) {
      msg(l, `§cDefeat. ${fmtDelta(-r.loss)} Elo`);
      title(l, "§c§lDEFEAT", `${fmtDelta(-r.loss)} Elo`, 0, 50, 10);
    }
  } else {
    for (const p of players) if (p) msg(p, `§7Duel ended without a winner (${reason}). No Elo change.`);
  }

  // Send survivors home after a short celebration, then rebuild the arena.
  // V2.4: a winner inside a Victory Flash goes home right after it.
  const sendHome = (tries) => {
    if (tries > 0 && duel.ids.some((id) => flashBusy(id))) {
      system.runTimeout(() => sendHome(tries - 1), 10);
      return;
    }
    for (const id of duel.ids) {
      const p = playerById(id);
      if (!p) continue;
      const s = session(p);
      if (s.duelId === duel.id) {
        s.duelId = undefined;
        if (s.mode === "duel") sendToLobby(p, true);
      }
    }
    duels.delete(duel.id);
    if (duel.arena) system.runTimeout(() => releaseDuelArena(duel.arena), 20);
  };
  system.runTimeout(() => sendHome(16), 60);
}

/** A duel participant died. */
/**
 * @param {{killerDown?:boolean}} [opts] V2.12: the opponent is dead too (same-tick
 *   double KO, e.g. one crystal kills both): a draw - no Elo for anyone, no
 *   Victory Flash, nobody frozen. V2.11 made the dead opponent the "winner"
 *   (Elo + flash hold) while they were dying themselves.
 */
export function onDuelDeath(victim, opts = {}) {
  const duel = duelOf(victim);
  if (!duel) return;
  const other = duel.ids.find((id) => id !== victim.id);
  const s = session(victim);
  s.duelId = undefined; // respawn will send them to the lobby
  s.mode = "lobby";
  const op = other ? playerById(other) : undefined;
  if (opts.killerDown || (op && isDown(op))) endDuel(duel, undefined, "double KO");
  else endDuel(duel, other, "kill");
}

/** Participant disconnected or typed /spawn: forfeit. */
export function forfeit(playerId, reason = "forfeit", opts = {}) {
  for (const duel of duels.values()) {
    if (!duel.ids.includes(playerId) || duel.state === "ended") continue;
    const other = duel.ids.find((id) => id !== playerId);
    endDuel(duel, duel.state === "preparing" ? undefined : other, reason, opts);
  }
}

/** Is this player in a duel that is past the "preparing" stage? */
export function inLiveDuel(playerId) {
  for (const duel of duels.values()) if (duel.ids.includes(playerId) && (duel.state === "fighting" || duel.state === "countdown")) return true;
  return false;
}

/** Boxing target for new duels (admin setting, 30 or 50; default 50). */
export function boxingTarget() {
  const v = Number(settings().boxingHits ?? D.boxingHitsToWin);
  return D.boxingHitOptions.includes(v) ? v : D.boxingHitsToWin;
}

/**
 * Boxing ("punch mode"): count landed hits; first to N wins.
 * Called once per *damage* event (entityHurt after-event), so swings that
 * miss or land during the victim's hurt cooldown never count. A per-attacker
 * cooldown on top makes sure one punch can never count twice, even if the
 * game reports two hurt events for it.
 * @returns {boolean} true if the hit was counted
 */
export function onBoxingHit(attacker, victim, tick = now()) {
  const duel = duelOf(attacker);
  if (!duel || duel.state !== "fighting" || !duel.ids.includes(victim.id) || attacker.id === victim.id) return false;
  const last = duel.lastHitTick?.[attacker.id];
  if (last !== undefined && tick - last < D.boxingHitCooldownTicks) return false;
  if (!duel.lastHitTick) duel.lastHitTick = {};
  duel.lastHitTick[attacker.id] = tick;
  const target = duel.hitsToWin ?? D.boxingHitsToWin;
  duel.hits[attacker.id] = (duel.hits[attacker.id] ?? 0) + 1;
  const ha = duel.hits[attacker.id];
  const hv = duel.hits[victim.id] ?? 0;
  actionbar(attacker, `§aHits: §f${ha} §7/ ${target} §8| §cThem: §f${hv}`);
  actionbar(victim, `§aHits: §f${hv} §7/ ${target} §8| §cThem: §f${ha}`);
  if (ha >= target) endDuel(duel, attacker.id, `${target} hits`);
  else if (ha >= target - 5) sound(attacker, "note.pling", 1 + (ha - (target - 5)) * 0.1, 0.5);
  return true;
}

/**
 * Sumo: a player fell off the platform. Registers the round exactly once
 * (roundLock), gives the round to the opponent, and either ends the match
 * (rated, via endDuel which pays Elo once) or resets both players for the
 * next round. Never relies on damage/death (Sumo players take no damage).
 */
export function onSumoFall(player) {
  const duel = duelOf(player);
  if (!duel || duel.state !== "fighting" || duel.roundLock) return false;
  const other = duel.ids.find((id) => id !== player.id);
  if (!other) return false;
  duel.roundLock = true;
  if (!duel.rounds) duel.rounds = {};
  duel.rounds[other] = (duel.rounds[other] ?? 0) + 1;
  const wi = duel.ids.indexOf(other);
  const score = `§a${duel.rounds[duel.ids[0]] ?? 0} §7- §a${duel.rounds[duel.ids[1]] ?? 0}`;
  const players = duel.ids.map((id) => playerById(id));
  // Get the faller out of the void right away (they never die in Sumo).
  if (duel.arena) {
    players.forEach((p, i) => {
      if (!p) return;
      const sp = duel.arena.duelSpawns[i];
      // V2.8: frozen + spawn-protected for the whole pause before the next round.
      protectSession(session(p), now(), D.sumoRoundDelayTicks);
      teleport(p, sp.pos, sp.look);
      freeze(p, true);
      try {
        p.getComponent("minecraft:health")?.resetToMaxValue();
      } catch {}
    });
  }
  if (duel.rounds[other] >= D.sumoRoundsToWin) {
    endDuel(duel, other, "knocked off");
    return true;
  }
  for (const p of players) if (p) title(p, `§e${duel.names[wi]} §fwins the round`, score, 0, 30, 10);
  duel.round = (duel.round ?? 1) + 1;
  const thisRound = duel.round;
  system.runTimeout(() => {
    if (duel.state !== "fighting" || duel.round !== thisRound) return;
    duel.ids.forEach((id) => {
      const p = playerById(id);
      if (!p) return;
      applyKit(p, duel.kitId, { mode: "duel" });
      session(p).protectedUntil = Math.min(session(p).protectedUntil, now()); // round starts = protection over
      freeze(p, false);
      title(p, `§a§lROUND ${thisRound}`, score, 0, 20, 5);
      sound(p, "note.pling", 1.4);
    });
    duel.roundLock = false;
  }, D.sumoRoundDelayTicks);
  return true;
}

/** Every second: timeouts. */
export function duelTick() {
  const t = now();
  for (const duel of duels.values()) {
    if (duel.state === "fighting" && t - duel.startTick > D.maxDurationTicks) endDuel(duel, undefined, "time limit");
    if (duel.state === "preparing" && t - duel.startTick > 20 * 60) endDuel(duel, undefined, "arena timeout");
  }
}

/** Unit-test hook: register a hand-made duel (never used by the add-on itself). */
export function _registerDuelForTest(duel) {
  duels.set(duel.id, duel);
  for (const id of duel.ids) {
    const p = playerById(id);
    if (p) session(p).duelId = duel.id;
  }
}

export function activeDuelCount() {
  let n = 0;
  for (const d of duels.values()) if (d.state !== "ended") n++;
  return n;
}


/** Players waiting in any ranked queue. */
export function totalQueued() {
  let n = 0;
  for (const q of queues.values()) n += q.length;
  return n;
}
