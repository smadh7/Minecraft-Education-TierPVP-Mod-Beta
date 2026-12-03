// =============================================================================
//  V2.4 quests runtime: feeds kills / duel wins / practice wins / secret
//  buttons to questlogic.js, announces completions, draws the top-right
//  quest tracker and backs the /quest command.
//  Anti-exploit: only RATED, non-farmed results count (anti-farm factor > 0),
//  the same victim counts at most once every 2 minutes, kills during
//  unrated events never reach this file (ffa.js only reports rated kills),
//  practice wins are their own objective type (bots never count as kills).
// =============================================================================
import { world, system } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { session } from "./state.js";
import { profileOf, save } from "./data.js";
import { onV24, flashBusy } from "./v24hooks.js";
import { onArenaExit } from "./hooks.js";
import { msg, title, sound, now, trackerTitle, isValid } from "./util.js";
import { applyQuestEvent, questsOf, questById, startQuest, cancelQuest, objectiveLine, questName, QUESTS, questStatus, repairRewards, settleQuestElo, questEloLabel } from "./questlogic.js";
import { isPlaced, tierOf } from "./tiers.js";
import { updateNameTag, requestLeaderboardRefresh } from "./lobby.js";
import { eloToast, onTierChange } from "./rankfx.js";
import { grantAchievements, grantTierFlashes, TITLES, FLASHES, COMPANIONS, TRAILS, CELEBRATIONS } from "./cosmetics.js";
import { featsOf, noteKitKill } from "./streaklogic.js";
import { playtimeSeconds } from "./playtime.js";

/** Achievement context (Veteran needs the total playtime). */
const achCtx = (id) => ({ playtime: playtimeSeconds(id) });

const Q = CONFIG.v24.quests;
/** "killer|victim" -> tick the kill last counted */
const recent = new Map();

/** Did this victim already count for this killer recently? (and remember it) */
export function victimCooldownOk(killerId, victimId, tick, cooldownTicks = Q.sameVictimCooldownSeconds * 20) {
  const k = `${killerId}|${victimId}`;
  const last = recent.get(k);
  if (last !== undefined && tick - last < cooldownTicks) return false;
  recent.set(k, tick);
  if (recent.size > 2000) for (const [kk, t] of recent) if (tick - t > cooldownTicks) recent.delete(kk);
  return true;
}

/** Tell the player what they completed / unlocked. */
function announce(player, res) {
  if (!isValid(player)) return;
  for (const def of res.completed) {
    const due = res.elo?.find((x) => x.id === def.id);
    msg(player, `§6§lQUEST COMPLETE: §r§e${def.name}${due ? ` §a+${due.e} Elo` : ""}`);
    title(player, "§6§lQUEST COMPLETE", `§e${def.name}`, 4, 40, 10);
    sound(player, "random.levelup", 1.1);
    sound(player, "firework.twinkle", 1);
  }
  for (const t of res.unlocked.titles) msg(player, `§7Title unlocked: ${TITLES[t].color}${TITLES[t].name}§r §8(equip it: book > Cosmetics > Titles)`);
  for (const f of res.unlocked.flashes) msg(player, `§7Victory Flash unlocked: §d${FLASHES[f].name}§r §8(equip it: book > Cosmetics > Victory Flashes)`);
  for (const c of res.unlocked.companions ?? []) msg(player, `§7Companion unlocked: §6${COMPANIONS[c].name}§r §8(equip it: book > Cosmetics > Companions)`);
  // V2.7
  for (const t of res.unlocked.trails ?? []) msg(player, `§7Trail unlocked: §b${TRAILS[t].name}§r §8(equip it: book > Cosmetics > Trails & Celebrations)`);
  for (const _ of res.unlocked.capes ?? []) msg(player, "§7Cosmetic unlocked: §fCAPE§r §8(worn in the lobby + AFK garden; toggle: book > Cosmetics > Cape)");
  for (const c of res.unlocked.celebrations ?? []) msg(player, `§7Celebration unlocked: §e${CELEBRATIONS[c].name}§r §8(equip it: book > Cosmetics > Trails & Celebrations)`);
  if (res.completed.length || res.unlocked.titles.length || res.unlocked.flashes.length) session(player).questHud = undefined; // redraw
}

/** V2.8: announce unlocks earned outside the quest book (vows, corners, events). */
export function announceUnlocks(player, unlocked) {
  announce(player, { completed: [], unlocked: { titles: unlocked.titles ?? [], flashes: unlocked.flashes ?? [], companions: unlocked.companions ?? [] } });
}

/**
 * V2.13: pay earned quest Elo (in place, on the cached profile; the caller
 * saves it in the SAME write as the ledger). Returns what was paid.
 */
function payQuestElo(p) {
  const oldTier = tierOf(p);
  const r = settleQuestElo(p, isPlaced(p));
  return { ...r, oldTier };
}

/** After the save: name tag, toast, tier change, leaderboards (only when Elo was paid). */
function afterQuestElo(player, p, r) {
  if (!r.total) return;
  try {
    updateNameTag(player);
    eloToast(player, r.before, r.after, "quest reward");
    onTierChange(player, p.name, r.oldTier, tierOf(p));
    requestLeaderboardRefresh();
    console.log(`[TierPvP] quest Elo: ${p.name} +${r.total} (${r.keys.join(", ")}) ${r.before} -> ${r.after}`);
  } catch {}
}

/** Feed one event to a player's profile; saves + announces. */
export function feed(player, ev) {
  const p = profileOf(player);
  const res = applyQuestEvent(p, ev);
  const ach = grantAchievements(p, achCtx(p.id));
  if (ach.length) res.unlocked.titles.push(...ach);
  const tf = grantTierFlashes(p); // V2.12 JESUS at LT2
  if (tf.length) res.unlocked.flashes.push(...tf);
  const paid = payQuestElo(p); // V2.13 (also pays rewards that waited for placement)
  if (res.changed || ach.length || tf.length || paid.total) save(p);
  announce(player, res);
  if (res.elo?.length && !paid.total) msg(player, "§7Quest Elo is waiting: it is added when your placement ends (10 kills).");
  afterQuestElo(player, p, paid);
  return res;
}

onV24((e) => {
  const player = e.killer;
  if (!player || !isValid(player)) return;
  if (e.type === "practiceWin") {
    feed(player, { type: "practiceWin", boss: e.boss === true });
    return;
  }
  if (!(typeof e.farm === "number" && e.farm > 0)) return; // farmed / unrated: never counts
  if (e.type === "duelWin") {
    // V2.7: a duel won without taking any damage (duels.js tracks it per match).
    const flawless = e.flawless === true;
    if (flawless) featsOf(profileOf(player)).flawless++;
    feed(player, { type: "duelWin", flawless });
    return;
  }
  if (e.type !== "kill" || !e.victim) return;
  const s = session(player);
  const t = now();
  const ticks = (s.lifeKillTicks ??= []);
  const sinceLast = ticks.length ? t - ticks[ticks.length - 1] : undefined;
  ticks.push(t);
  if (ticks.length > 50) ticks.splice(0, ticks.length - 50);
  if (!victimCooldownOk(player.id, e.victim.id, t)) {
    // Same victim again too soon: the life streak still grows (it is real),
    // but nothing is counted for quests.
    return;
  }
  // V2.7: kits with a legit kill (Kit Explorer, Legend of the Arena, Full Arsenal).
  const kits = typeof e.kitId === "string" ? noteKitKill(profileOf(player), e.kitId) : featsOf(profileOf(player)).kits.length;
  feed(player, { type: "kill", mode: e.mode, health: e.health, weapon: e.weapon, sinceLast, lifeKills: ticks.length, killTicks: [...ticks], kitId: e.kitId, kits });
});

/** V2.7: the live killstreak grew (streaks.js; already validated there). */
export function feedStreak(player, n) {
  if (!isValid(player) || !Number.isInteger(n) || n <= 0) return undefined;
  return feed(player, { type: "streak", n });
}

/** V2.7: a RATED successful Water Clutch landing (clutch.js; training never calls this). */
export function feedClutch(player) {
  if (!isValid(player)) return undefined;
  return feed(player, { type: "clutch" });
}

/** V2.12: standing next to the Piccolo statue (cape.js proximity; only until CAPED AURA is done). */
export function feedPiccolo(player) {
  if (!isValid(player)) return undefined;
  return feed(player, { type: "piccolo" });
}

/** V2.7: a complete parkour run (annex.js; only real finishes with a time). */
export function feedParkour(player, routeId) {
  if (!isValid(player) || typeof routeId !== "string") return undefined;
  return feed(player, { type: "parkour", route: routeId });
}

// A new arena life starts from zero (chains / "kills in one life").
onArenaExit((e) => {
  const s = session(e.playerId);
  s.lifeKillTicks = [];
});

/** Secret buttons (buttons.js). @returns {boolean} new button */
export function pressSecretButton(player, color) {
  const p = profileOf(player);
  if (!p.secret || typeof p.secret !== "object") p.secret = { buttons: [] };
  if (!Array.isArray(p.secret.buttons)) p.secret.buttons = [];
  const isNew = !p.secret.buttons.includes(color);
  if (isNew) p.secret.buttons.push(color);
  save(p);
  feed(player, { type: "buttons", buttons: p.secret.buttons.length });
  return isNew;
}

/** V2.5: re-check the achievement titles now (Water Clutch, annex secrets) and announce new ones. */
export function checkAchievements(player) {
  if (!isValid(player)) return [];
  const p = profileOf(player);
  const ach = grantAchievements(p, achCtx(p.id));
  const tf = grantTierFlashes(p);
  if (ach.length || tf.length) {
    save(p);
    announce(player, { completed: [], unlocked: { titles: ach, flashes: tf, companions: [] } });
  }
  return ach;
}

/** Join: grant anything a completed quest / achievement should have given (never twice). */
export function questJoinCheck(player) {
  const p = profileOf(player);
  const r = repairRewards(p);
  const ach = grantAchievements(p, achCtx(p.id));
  const tf = grantTierFlashes(p); // V2.12: retroactive JESUS for players already at LT2+
  const paid = payQuestElo(p); // V2.13: rewards that waited for placement (never twice)
  if (paid.total) save(p);
  afterQuestElo(player, p, paid);
  if (r.titles.length || r.flashes.length || (r.companions ?? []).length || ach.length || tf.length || r.trails?.length || r.celebrations?.length) {
    save(p);
    announce(player, { completed: [], unlocked: { titles: [...r.titles, ...ach], flashes: [...r.flashes, ...tf], companions: r.companions ?? [], trails: r.trails ?? [], celebrations: r.celebrations ?? [] } });
  }
  session(player).questHud = undefined;
}

// Playtime grows without any event: check the Veteran achievement every minute.
system.runInterval(() => {
  for (const pl of world.getAllPlayers()) {
    try {
      const p = profileOf(pl);
      const ach = grantAchievements(p, achCtx(p.id));
      const tf = grantTierFlashes(p);
      if (ach.length || tf.length) {
        save(p);
        announce(pl, { completed: [], unlocked: { titles: ach, flashes: tf, companions: [] } });
      }
    } catch {}
  }
}, 1200);

// -----------------------------------------------------------------------------
//  Commands / menus
// -----------------------------------------------------------------------------
export function startQuestFor(player, id) {
  const p = profileOf(player);
  const r = startQuest(p, id, now());
  if (!r.ok) {
    msg(player, `§c${r.error}`);
    return false;
  }
  save(p);
  const def = questById(id);
  msg(player, `§aQuest started: §e${def.name}§a. §7${def.desc}`);
  for (const o of def.objectives) msg(player, `§8- §7${objectiveLine(p, def, o)}`);
  sound(player, "random.orb", 1.2);
  session(player).questHud = undefined;
  return true;
}

export function cancelQuestFor(player) {
  const p = profileOf(player);
  const was = cancelQuest(p);
  if (!was) {
    msg(player, "§7You have no active quest.");
    return false;
  }
  save(p);
  msg(player, `§7Stopped §e${questById(was)?.name ?? was}§7. Your progress is kept - start it again any time.`);
  session(player).questHud = undefined;
  return true;
}

/** Text for /quest progress. */
export function progressText(p) {
  const q = questsOf(p);
  const def = q.active ? questById(q.active) : undefined;
  const lines = [];
  if (def) {
    lines.push(`§6Active: §e${def.name}`);
    for (const o of def.objectives) lines.push(`§8- §7${objectiveLine(p, def, o)}`);
  } else lines.push("§7No active quest. §8(/quest start <id> or the Quests & Cosmetics book)");
  lines.push(`§7Completed: §f${q.done.filter((id) => questById(id)).length}§7/${QUESTS.length}`);
  return lines.join("\n");
}

/** Short list for /quest. */
export function questListText(p) {
  const icon = { done: "§a✔", active: "§e►", available: "§f○", locked: "§8✖", hidden: "§8?", auto: "§b◎" };
  return QUESTS.map((d) => {
    const st = questStatus(p, d);
    return `${icon[st]} §7${d.secret && st !== "done" ? "§8REDACTED" : `§f${d.name} §8(${d.id}) §a${questEloLabel(d)}`}`;
  }).join("\n");
}

export function questHudOn(p) {
  return p?.settings?.questHud !== false;
}

export function setQuestHud(player, on) {
  const p = profileOf(player);
  p.settings = { ...(p.settings ?? { hints: true }), questHud: !!on };
  save(p);
  if (!on) trackerTitle(player, "");
  session(player).questHud = undefined;
  return !!on;
}

// -----------------------------------------------------------------------------
//  Top-right quest tracker (resource pack: ui/hud_screen.json)
// -----------------------------------------------------------------------------
/** Tracker text for a profile ("" = nothing to show). */
export function trackerText(p) {
  const q = questsOf(p);
  const def = q.active ? questById(q.active) : undefined;
  if (!def || !questHudOn(p)) return "";
  const lines = [`§6§l${questName(p, def)}`];
  for (const o of def.objectives) lines.push(`§7${objectiveLine(p, def, o)}`);
  return lines.join("\n");
}

system.runInterval(() => {
  const t = now();
  for (const pl of world.getAllPlayers()) {
    const s = session(pl);
    if ((s.titleBusyUntil ?? 0) > t || flashBusy(pl.id) || (s.flashUntil ?? 0) > t) {
      if (s.questHud) s.questHud = undefined; // redraw as soon as the screen is free
      continue;
    }
    let text = "";
    try {
      text = trackerText(profileOf(pl));
    } catch {}
    if (!text) {
      if (s.questHud) {
        trackerTitle(pl, "");
        s.questHud = "";
      }
      continue;
    }
    // Redraw when it changed, and every ~5 s (the title channel may have been reused).
    if (text !== s.questHud || t - (s.questHudTick ?? 0) >= 100) {
      trackerTitle(pl, text);
      s.questHud = text;
      s.questHudTick = t;
    }
  }
}, Q.hudEveryTicks);
