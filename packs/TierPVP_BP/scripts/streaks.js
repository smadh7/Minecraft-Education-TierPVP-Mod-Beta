// =============================================================================
//  V2.7 killstreaks runtime (rules: streaklogic.js).
//   * Fed ONLY by the legit-kill events ffa.js already emits (rated FFA
//     kills; farmed ones are refused by registerKill). No per-tick work.
//   * The live counter is session memory: it ends on death, leaving the
//     arena (lobby / map switch / AFK), disconnect and server restart.
//   * Milestones (3, 5, 10, 15, 20, 25, 30, then every 5): small ones are
//     told to the killer only, 5+ to the server (one chat line), 10+ also
//     get a capped particle burst and the killer's celebration.
//   * Ending somebody's 5+ streak is announced once (this replaces the old
//     ranking.js call-outs, which also counted farmed kills).
//  Never touches Elo: ranking.js / elo.js are not called from here.
// =============================================================================
import { world, system } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { session } from "./state.js";
import { profileOf, getProfile, save } from "./data.js";
import { onV24 } from "./v24hooks.js";
import { onArenaExit } from "./hooks.js";
import { msg, broadcast, actionbar, sound, isValid, now, playerById, dim } from "./util.js";
import { newStreak, registerKill, recordStreakKill, endStreak, featsOf } from "./streaklogic.js";
import { feedStreak, checkAchievements } from "./quests.js";
import { getKit } from "./kits.js";
import { celebrate, burstPoints } from "./fx.js";

const C = () => CONFIG.v27.streaks;
/** victimId -> {n, tick, reason, claimed} : a streak that just ended (death -> the kill event names the killer) */
const justEnded = new Map();

/** The live streak of an online player (0 = none). */
export function liveStreak(player) {
  return session(player).ks?.n ?? 0;
}

function kitName(id) {
  return getKit(id ?? "")?.name ?? "";
}

/** Milestone presentation (chat / sound / capped particles / celebration). */
function presentMilestone(player, n, key) {
  const cfg = C();
  const kit = kitName(session(player).ks?.kit);
  const label = String(n); // 35, 40, ... are counted under the last milestone ("30+") but shown as they are
  void key;
  if (n >= cfg.broadcastFrom) {
    broadcast(`§6§lKILLSTREAK §r§f${player.name} §7is on a §e${label}§7 killstreak${kit ? ` §8(${kit})` : ""}§7!`);
  } else {
    msg(player, `§6§l» ${label} KILLSTREAK «`);
  }
  sound(player, "random.levelup", Math.min(2, 1 + n / 40), 0.8);
  if (n >= cfg.burstFrom) {
    // Celebration if one is equipped, else a small neutral burst. Both capped.
    if (!celebrate(player, cfg.maxParticles)) {
      const at = player.location;
      for (const pt of burstPoints(at, cfg.maxParticles, cfg.maxParticles)) {
        try {
          dim().spawnParticle("minecraft:totem_particle", pt);
        } catch {}
      }
    }
  }
}

/** Small "Streak xN" note after the Elo toast has been read. */
function streakNote(player, n, newBest) {
  if (n < 2) return;
  system.runTimeout(() => {
    if (!isValid(player) || liveStreak(player) !== n) return;
    actionbar(player, `§6§lKILLSTREAK §r§e${n}${newBest ? " §a(new best!)" : ""}`);
  }, C().noteDelayTicks);
}

onV24((e) => {
  if (e.type !== "kill" || !e.killer || !e.victim) return;
  const killer = e.killer;
  const t = now();
  // 1) The victim's streak ended this tick (fireArenaExit ran first): name the killer.
  const ended = justEnded.get(e.victim.id);
  if (ended && !ended.claimed && t - ended.tick <= 2) {
    ended.claimed = true;
    if (ended.n >= C().announceEndFrom) broadcast(`§f${killer.name} §7ended §f${ended.name}§7's §e${ended.n}§7 killstreak!`);
    // GIANT SLAYER (secret): ending a 10+ streak with a legit kill.
    if (ended.n >= 10 && typeof e.farm === "number" && e.farm > 0 && isValid(killer)) {
      featsOf(profileOf(killer)).slain++;
      save(profileOf(killer));
      checkAchievements(killer);
    }
  }
  // 2) The killer's own streak (V2.12: a dead killer - trade - starts none).
  if (!isValid(killer) || e.trade) return;
  const s = session(killer);
  if (s.mode !== "ffa") return;
  const st = (s.ks ??= newStreak());
  const r = registerKill(st, { killerId: killer.id, victimId: e.victim.id, tick: t, farm: e.farm, mode: e.mode, kitId: e.kitId ?? s.kitId });
  if (!r.counted) return;
  const p = profileOf(killer);
  const { newBest } = recordStreakKill(p, r.n, r.milestone);
  save(p);
  if (r.milestone !== undefined) presentMilestone(killer, r.n, r.milestone);
  streakNote(killer, r.n, newBest);
  feedStreak(killer, r.n); // quests (saves when something changed)
  checkAchievements(killer); // Warlord / Godlike / Streak Hunter
});

onArenaExit((e) => {
  const s = session(e.playerId);
  const st = s.ks;
  if (!st || st.n <= 0) return;
  const p = getProfile(e.playerId, e.playerName);
  const n = endStreak(p, st, Date.now());
  save(p);
  const entry = { n, name: e.playerName, tick: now(), reason: e.reason, claimed: false };
  justEnded.set(e.playerId, entry);
  const pl = playerById(e.playerId);
  if (pl && n >= 2) msg(pl, `§7Your killstreak ended at §e${n}§7. §8(best ${featsOf(p).best})`);
  // A death nobody gets credit for (void, lava, /kill): still announce a big streak ending.
  system.runTimeout(() => {
    const cur = justEnded.get(e.playerId);
    if (cur !== entry) return;
    justEnded.delete(e.playerId);
    if (!entry.claimed && entry.reason === "death" && n >= C().announceEndFrom) broadcast(`§f${entry.name}§7's §e${n}§7 killstreak ended.`);
  }, 3);
});

world.afterEvents.playerLeave.subscribe((ev) => {
  // (onArenaExit already ended a streak; this only frees memory.)
  justEnded.delete(ev.playerId);
});
