// =============================================================================
//  V2.4 dynamic titles: #1 Champion / #2 Contender / #3 Challenger (Elo
//  leaderboard order, same tie-break as the board) and Veteran (most
//  playtime). Recomputed every 10 s; a player keeps a dynamic title only
//  while they hold the position. Equipping happens in the cosmetics menu.
// =============================================================================
import { world, system } from "@minecraft/server";
import { allProfiles } from "./data.js";
import { playtimeSeconds } from "./playtime.js";
import { computeDynamic, TITLES } from "./cosmetics.js";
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
  return ["elo1", "elo2", "elo3", "playtime1"].filter((k) => a[k] !== b[k]);
}

export function refreshDynamicTitles() {
  let next;
  try {
    const profiles = allProfiles();
    /** @type {Record<string, number>} */
    const pt = {};
    for (const p of profiles) pt[p.id] = playtimeSeconds(p.id);
    next = computeDynamic(profiles, pt);
  } catch (e) {
    console.warn(`[TierPvP] dynamic titles failed: ${e}`);
    return;
  }
  const changed = changedKeys(holders, next);
  const prev = holders;
  holders = next;
  if (!changed.length) return;
  const name = (k) => Object.values(TITLES).find((t) => t.dynamic === k);
  for (const k of changed) {
    const t = name(k);
    if (!t) continue;
    const gained = next[k] ? playerById(next[k]) : undefined;
    const lost = prev[k] ? playerById(prev[k]) : undefined;
    if (gained) msg(gained, `§7You now hold the title ${t.color}${t.name}§r§7. Equip it in the §6Quests & Cosmetics§7 book.`);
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
