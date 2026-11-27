// =============================================================================
//  Live titles: #1 Champion / #2 Contender / #3 Challenger (Elo leaderboard
//  order, same tie-break as the board). Recomputed every 10 s; a player keeps
//  a live title only while they hold the position.
//  V2.4.1: reaching the Top 3 also unlocks the PERMANENT title FORMER GOD
//  (board of >= 5 players, after placement, >= 10 games). The old live
//  "Veteran = most playtime" title is now a permanent playtime achievement.
// =============================================================================
import { world, system } from "@minecraft/server";
import { allProfiles, save } from "./data.js";
import { computeDynamic, grantFormerGod, TITLES } from "./cosmetics.js";
import { msg, playerById } from "./util.js";

/** @type {import("./cosmetics.js").DynHolders} */
let holders = {};
/** @type {(() => void)[]} */
const listeners = [];

/** Current holders ({elo1: id, ...}). */
export function dynHolders() {
  return holders;
}

/** lobby.js: redraw name tags / boards when a holder changes. */
export function onDynamicChange(fn) {
  listeners.push(fn);
}

/** Which keys changed between two holder maps (pure). */
export function changedKeys(a, b) {
  return ["elo1", "elo2", "elo3"].filter((k) => a[k] !== b[k]);
}

export function refreshDynamicTitles() {
  let next;
  /** @type {string[]} */
  let gods = [];
  try {
    const profiles = allProfiles();
    next = computeDynamic(profiles);
    gods = grantFormerGod(profiles, next);
    for (const id of gods) {
      const p = profiles.find((x) => x.id === id);
      if (p) save(p);
      const pl = playerById(id);
      if (pl) msg(pl, `§5§lFORMER GOD §r§7unlocked: you reached the Top 3. It is yours forever - equip it in §6Cosmetics > Titles§7.`);
    }
  } catch (e) {
    console.warn(`[TierPvP] dynamic titles failed: ${e}`);
    return;
  }
  const changed = changedKeys(holders, next);
  const prev = holders;
  holders = next;
  if (!changed.length && !gods.length) return;
  const name = (k) => Object.values(TITLES).find((t) => t.dynamic === k);
  for (const k of changed) {
    const t = name(k);
    if (!t) continue;
    const gained = next[k] ? playerById(next[k]) : undefined;
    const lost = prev[k] ? playerById(prev[k]) : undefined;
    if (gained) msg(gained, `§7You now hold the title ${t.color}${t.name}§r§7. Equip it in §6Cosmetics > Titles§7 (live: only while you hold the spot).`);
    if (lost && lost !== gained) msg(lost, `§7You lost the title ${t.color}${t.name}§r§7 (someone took your spot).`);
  }
  for (const fn of listeners) {
    try {
      fn();
    } catch {}
  }
}

system.runInterval(() => {
  if (world.getAllPlayers().length) refreshDynamicTitles();
}, 200);
