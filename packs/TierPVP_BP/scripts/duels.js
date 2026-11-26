// =============================================================================
//  Duels: challenge a player (/duel <name>) or join the ranked queue for a kit
//  (random opponent, Elo-based matchmaking). Both players are teleported to a
//  private copy of a map, frozen for a countdown, and the winner gets 1.2x Elo.
// =============================================================================
import { system, InputPermissionCategory } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { session } from "./state.js";
import { getKit, KITS } from "./kits.js";
import { MAPS } from "./maps.js";
import { reserveDuelArena, releaseDuelArena } from "./arenas.js";
import { applyKit, giveLobbyItems } from "./kitapply.js";
import { msg, now, teleport, title, sound, actionbar, playerById, fmtDelta, isValid } from "./util.js";
import { recordResult } from "./ranking.js";
import { sendToLobby } from "./lobby.js";
import { profileOf } from "./data.js";
import { tierForElo } from "./tiers.js";
import { displayBadge } from "./titles.js";
import { settings } from "./settings.js";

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
 */

let nextId = 1;
/** @type {Map<number, Duel>} */
export const duels = new Map();
/** @type {{from:string, fromName:string, to:string, kitId:string, mapId:string, expires:number}[]} */
export let requests = [];
/** @type {Map<string, {id:string, since:number}[]>} */
const queues = new Map(KITS.map((k) => [k.id, []]));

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
  const tier = displayBadge(from.name, tierForElo(profileOf(from).elo));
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
function freeze(player, frozen) {
  try {
    player.inputPermissions.setPermissionCategory(InputPermissionCategory.Movement, !frozen);
  } catch {}
}

export async function startDuel(a, b, kitId, mapId, source) {
  const kit = getKit(kitId);
  for (const p of [a, b]) {
    leaveQueue(p, true);
    requests = requests.filter((r) => r.from !== p.id && r.to !== p.id);
  }
  /** @type {Duel} */
  const duel = { id: nextId++, ids: [a.id, b.id], names: [a.name, b.name], kitId, mapId, state: "preparing", startTick: now(), hits: { [a.id]: 0, [b.id]: 0 } };
  duels.set(duel.id, duel);
  for (const p of [a, b]) session(p).duelId = duel.id;
  for (const p of [a, b]) msg(p, `§eMatch found! §f${a.name} §7vs §f${b.name} §7(${kit.name}) §8- preparing arena...`);

  const arena = await reserveDuelArena(kit.rules.sumo ? "sumo" : mapId);
  const pa = playerById(a.id);
  const pb = playerById(b.id);
  if (!arena || !pa || !pb || session(pa).mode !== "lobby" || session(pb).mode !== "lobby") {
    if (arena) releaseDuelArena(arena);
    duels.delete(duel.id);
    for (const p of [pa, pb]) {
      if (!p) continue;
      session(p).duelId = undefined;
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
    applyKit(p, kitId);
    const sp = arena.duelSpawns[i];
    teleport(p, sp.pos, sp.look);
    freeze(p, true);
  });
  const ta = displayBadge(pa.name, tierForElo(profileOf(pa).elo));
  const tb = displayBadge(pb.name, tierForElo(profileOf(pb).elo));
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
    freeze(p, false);
    title(p, "§a§lFIGHT!", kit.rules.boxing ? `§7First to ${D.boxingHitsToWin} hits` : kit.rules.sumo ? "§7Knock them off!" : "", 0, 20, 5);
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

  if (winnerId && wasFighting) {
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
    if (w) {
      msg(w, `§aVictory! ${fmtDelta(r.gain)} Elo${r.farm < 1 ? " §8(reduced: repeat opponent)" : ""}`);
      title(w, "§a§lVICTORY", `${fmtDelta(r.gain)} Elo`, 0, 50, 10);
      sound(w, "random.levelup");
    }
    if (l) {
      msg(l, `§cDefeat. ${fmtDelta(-r.loss)} Elo`);
      title(l, "§c§lDEFEAT", `${fmtDelta(-r.loss)} Elo`, 0, 50, 10);
    }
  } else {
    for (const p of players) if (p) msg(p, `§7Duel ended without a winner (${reason}). No Elo change.`);
  }

  // Send survivors home after a short celebration, then rebuild the arena.
  system.runTimeout(() => {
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
  }, 60);
}

/** A duel participant died. */
export function onDuelDeath(victim) {
  const duel = duelOf(victim);
  if (!duel) return;
  const other = duel.ids.find((id) => id !== victim.id);
  const s = session(victim);
  s.duelId = undefined; // respawn will send them to the lobby
  s.mode = "lobby";
  endDuel(duel, other, "kill");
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

/** Boxing: count registered hits; first to N wins. */
export function onBoxingHit(attacker, victim) {
  const duel = duelOf(attacker);
  if (!duel || duel.state !== "fighting" || !duel.ids.includes(victim.id)) return;
  duel.hits[attacker.id] = (duel.hits[attacker.id] ?? 0) + 1;
  const ha = duel.hits[attacker.id];
  const hv = duel.hits[victim.id] ?? 0;
  actionbar(attacker, `§aHits: §f${ha} §7/ ${D.boxingHitsToWin} §8| §cThem: §f${hv}`);
  actionbar(victim, `§aHits: §f${hv} §7/ ${D.boxingHitsToWin} §8| §cThem: §f${ha}`);
  if (ha >= D.boxingHitsToWin) endDuel(duel, attacker.id, `${D.boxingHitsToWin} hits`);
}

/** Every second: timeouts. */
export function duelTick() {
  const t = now();
  for (const duel of duels.values()) {
    if (duel.state === "fighting" && t - duel.startTick > D.maxDurationTicks) endDuel(duel, undefined, "time limit");
    if (duel.state === "preparing" && t - duel.startTick > 20 * 60) endDuel(duel, undefined, "arena timeout");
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
