// =============================================================================
//  PRACTICE: fight AI opponents in a private pit. Never touches Elo.
//
//  The opponent is a data-driven custom mob (tpvp:netherite_boss, tpvp:bot_*)
//  using vanilla melee / ranged AI. This script layers a "PvP brain" on top:
//    strafing, jump-crits, W-tap spacing, self-heals (gapples / splash pots),
//    pearl-style gap closing, totem pops, and the boss's ground slam + enrage.
//  Everything here is honest scripted behaviour on a mob — Minecraft
//  Education has no API for real player bots (SimulatedPlayer is GameTest-only).
// =============================================================================
import { world, system, EntityDamageCause } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { session } from "./state.js";
import { BOT_TYPES, BOT_ENTITY_IDS, DIFFICULTIES, botTypeByEntity, botHitDamage, wouldBeLethal, difficultyLabel, gearItems, weaponOf } from "./practicedefs.js";
import { reservePracticeArena, releasePracticeArena, PRACTICE_ARENAS } from "./arenas.js";
import { leaveQueue } from "./duels.js";
import { sendToLobby } from "./lobby.js";
import { applyKit, heal } from "./kitapply.js";
import { dim, msg, now, teleport, actionbar, title, sound, isValid, playerById, dist2 } from "./util.js";
import { profileOf, save } from "./data.js";
import { getKit } from "./kits.js";
import { settings } from "./settings.js";
import { bar } from "./format.js";
import { emitV24 } from "./v24hooks.js";
import { protectSession, protectionTicks } from "./spawnprot.js";

const BOT_TAG = "tpvp_bot";
const FREE_TAG = "tpvp_freebot";
const BOT_SET = new Set(BOT_ENTITY_IDS);
/** Damage causes that ignore armour (totem check must not assume armour). */
const BYPASS = new Set([EntityDamageCause.magic, EntityDamageCause.wither, EntityDamageCause.fire, EntityDamageCause.fireTick, EntityDamageCause.lava, EntityDamageCause.override, EntityDamageCause.selfDestruct]);

/**
 * @typedef {object} PracticeRun
 * @property {string} playerId
 * @property {string} playerName
 * @property {import("./arenas.js").Arena} arena
 * @property {string} typeId
 * @property {string} diffId
 * @property {string} gear
 * @property {string} kitId
 * @property {"countdown"|"fighting"|"respawning"} state
 * @property {any} [bot]
 * @property {string} [botId]
 * @property {number} spawnTick
 * @property {number} heals
 * @property {number} totems
 * @property {number} nextHeal
 * @property {number} nextPearl
 * @property {number} nextSlam
 * @property {number} slamAt      tick when the telegraphed slam lands (0 = none)
 * @property {number} strafeDir
 * @property {number} strafeUntil
 * @property {boolean} enraged
 * @property {number} lastHpShown
 * @property {number} wins
 * @property {number} losses
 * @property {boolean} dirty      player changed blocks -> rebuild pit on release
 * @property {number} gen         incremented on every (re)spawn; stale timers check it
 * @property {boolean} [keepEffects] V2.4: the next round follows a won round (potion effects are kept)
 */

/** @type {Map<string, PracticeRun>} */
const runs = new Map();
/** botId -> run */
const byBot = new Map();

export const isPracticeBot = (e) => {
  try {
    return BOT_SET.has(e.typeId);
  } catch {
    return false;
  }
};
export const runOf = (playerOrId) => runs.get(typeof playerOrId === "string" ? playerOrId : playerOrId.id);
export const runByBot = (bot) => byBot.get(bot.id);
export const activePracticeCount = () => runs.size;
export const practiceSlotsFree = () => PRACTICE_ARENAS.filter((a) => !a.busy && !a.building).length;

// ---------------------------------------------------------------------------
//  Start / stop
// ---------------------------------------------------------------------------
/**
 * @param {import("@minecraft/server").Player} player
 * @param {{typeId:string, diffId:string, kitId?:string, gear?:string}} opts
 */
export async function startPractice(player, opts) {
  if (!settings().practiceEnabled) return msg(player, "§cPractice is currently disabled by an admin.");
  const type = BOT_TYPES[opts.typeId];
  const diff = DIFFICULTIES[opts.diffId];
  if (!type || !diff) return msg(player, "§cUnknown opponent or difficulty.");
  const s = session(player);
  if (s.mode === "duel" || s.duelId !== undefined) return msg(player, "§cFinish your duel first.");
  if (s.mode === "ffa") return msg(player, "§cLeave FFA first (§e/spawn§c).");
  if (s.mode === "clutch") return msg(player, "§cFinish your Water Clutch drop first (§e/spawn§c).");
  if (s.mode === "afk") return msg(player, "§cLeave the AFK garden first (§e/afk§c).");
  // 2.8.1 hardening: build mode was only refused after a pit had been reserved
  // (the post-reserve "left the lobby" check); refuse it up front like FFA does.
  if (s.mode === "build") return msg(player, "§cLeave build mode first (§e/spawn§c).");
  if (s.mode === "boat") return msg(player, "§cLeave Ice Boat Racing first (§e/spawn§c).");
  if (s.queueKit) leaveQueue(player, true);
  const kitId = opts.kitId && getKit(opts.kitId) ? opts.kitId : type.kit;
  const existing = runs.get(player.id);
  if (existing) {
    // Already practising: swap opponent in place.
    Object.assign(existing, { typeId: type.id, diffId: diff.id, gear: opts.gear ?? "default", kitId });
    existing.wins = 0;
    existing.losses = 0;
    resetRound(existing, "§7New opponent selected.");
    return;
  }
  msg(player, "§7Preparing your training pit...");
  const arena = await reservePracticeArena();
  if (!isValid(player)) {
    if (arena) releasePracticeArena(arena);
    return;
  }
  if (!arena) return msg(player, `§cAll ${PRACTICE_ARENAS.length} practice pits are busy. Try again in a moment.`);
  if (session(player).mode !== "lobby") {
    releasePracticeArena(arena);
    return msg(player, "§cYou left the lobby; practice cancelled.");
  }
  /** @type {PracticeRun} */
  const run = {
    playerId: player.id,
    playerName: player.name,
    arena,
    typeId: type.id,
    diffId: diff.id,
    gear: opts.gear ?? "default",
    kitId,
    state: "countdown",
    spawnTick: 0,
    heals: 0,
    totems: 0,
    nextHeal: 0,
    nextPearl: 0,
    nextSlam: 0,
    slamAt: 0,
    strafeDir: 1,
    strafeUntil: 0,
    enraged: false,
    lastHpShown: -1,
    wins: 0,
    losses: 0,
    dirty: false,
    gen: 0,
    keepEffects: false,
  };
  runs.set(player.id, run);
  s.mode = "practice";
  s.arenaId = arena.id;
  s.kitId = kitId;
  s.lastAttacker = undefined;
  placePlayer(player, run);
  msg(player, `§dPractice: §f${type.name} §7(${difficultyLabel(diff.id)}§7) §8| §7kit §f${getKit(kitId)?.name}§7. §8Practice never changes Elo. §7Leave with §e/spawn§7.`);
  beginCountdown(run);
}

function placePlayer(player, run) {
  // V2.4: after a WON round (a kill) potion effects keep their remaining time.
  const keepEffects = run.keepEffects === true;
  run.keepEffects = false;
  applyKit(player, run.kitId, { mode: "practice", keepEffects });
  heal(player);
  const sp = run.arena.duelSpawns[0];
  teleport(player, sp.pos, sp.look);
}

/** Stop practising and return the player to spawn (if online). */
/** V2.8 softlock watchdog: does this player have a practice run? */
export function practiceLive(playerId) {
  return runs.has(playerId);
}

export function leavePractice(playerId, toLobby = true) {
  const run = runs.get(playerId);
  if (!run) return;
  runs.delete(playerId);
  removeBot(run);
  releasePracticeArena(run.arena, run.dirty);
  const p = playerById(playerId);
  if (p && toLobby) {
    sendToLobby(p);
    msg(p, `§7Practice over. §aWon ${run.wins} §8| §cLost ${run.losses}`);
  }
}

/** Blocks were placed / broken inside this player's pit. */
export function markPracticeDirty(arenaId) {
  for (const run of runs.values()) if (run.arena.id === arenaId) run.dirty = true;
}

function removeBot(run) {
  if (run.botId) byBot.delete(run.botId);
  if (isValid(run.bot)) {
    try {
      run.bot.remove();
    } catch {}
  }
  run.bot = undefined;
  run.botId = undefined;
}

function beginCountdown(run, seconds = CONFIG.practice.respawnSeconds) {
  // V2.8: >= 5 s, and the player is spawn-protected for all of it (the
  // opponent only appears at the end, so nothing can reach either side).
  seconds = Math.max(protectionTicks() / 20, seconds);
  run.state = "countdown";
  const gen = ++run.gen;
  const pp = playerById(run.playerId);
  if (pp) {
    session(pp).protectedUntil = 0;
    protectSession(session(pp), now(), seconds * 20);
  }
  for (let i = seconds; i >= 1; i--) {
    system.runTimeout(() => {
      if (run.gen !== gen || !runs.has(run.playerId)) return;
      const p = playerById(run.playerId);
      if (p) {
        title(p, `§d${i}`, `§7${BOT_TYPES[run.typeId].name} ${difficultyLabel(run.diffId)}`, 0, 18, 2);
        sound(p, "note.pling", 1 + (seconds - i) * 0.15);
      }
    }, (seconds - i) * 20);
  }
  system.runTimeout(() => {
    if (run.gen !== gen || !runs.has(run.playerId)) return;
    const p = playerById(run.playerId);
    if (p) session(p).protectedUntil = Math.min(session(p).protectedUntil, now()); // the round starts
    spawnBot(run);
  }, seconds * 20);
}

/** Respawn both sides after a round ended. */
function resetRound(run, note) {
  removeBot(run);
  const p = playerById(run.playerId);
  if (p) {
    placePlayer(p, run);
    if (note) actionbar(p, note);
  }
  beginCountdown(run, CONFIG.practice.respawnSeconds);
}

// ---------------------------------------------------------------------------
//  Bot spawning
// ---------------------------------------------------------------------------
/**
 * Spawn an opponent. Used for practice runs and for admin "free" bots.
 * @returns {any} the entity or undefined
 */
export function spawnOpponent(typeId, diffId, loc, gear = "default", ownerId = undefined) {
  const type = BOT_TYPES[typeId];
  const diff = DIFFICULTIES[diffId] ?? DIFFICULTIES.normal;
  if (!type) return undefined;
  let bot;
  try {
    bot = dim().spawnEntity(type.entity, loc);
  } catch (e) {
    console.warn(`[TierPvP] could not spawn ${type.entity}: ${e}`);
    return undefined;
  }
  try {
    bot.triggerEvent(`tpvp:set_${diff.id}`);
    bot.addTag(BOT_TAG);
    if (ownerId) bot.addTag(`tpvp_owner_${ownerId}`);
    else bot.addTag(FREE_TAG);
    bot.setDynamicProperty("tpvp:diff", diff.id);
  } catch {}
  // Equipment: the loot table already dressed it; presets override, offhand by script.
  system.runTimeout(() => {
    if (!isValid(bot)) return;
    for (const g of gearItems(type, gear)) {
      try {
        bot.runCommand(`replaceitem entity @s ${g.slot} 0 ${g.item}`);
      } catch {}
    }
    if (type.offhand) {
      try {
        bot.runCommand(`replaceitem entity @s slot.weapon.offhand 0 ${type.offhand.replace("minecraft:", "")}`);
      } catch {}
    }
    updateBotName(bot, type, diff, undefined, true);
  }, 2);
  try {
    dim().spawnParticle("minecraft:huge_explosion_emitter", { x: loc.x, y: loc.y + 1, z: loc.z });
    dim().playSound(type.style === "boss" ? "mob.wither.spawn" : "mob.zombie.say", loc, { volume: type.style === "boss" ? 0.5 : 1, pitch: type.style === "boss" ? 1.2 : 0.8 });
  } catch {}
  return bot;
}

function spawnBot(run) {
  const p = playerById(run.playerId);
  if (!p) return leavePractice(run.playerId, false);
  const sp = run.arena.duelSpawns[1];
  const bot = spawnOpponent(run.typeId, run.diffId, sp.pos, run.gear, run.playerId);
  if (!bot) {
    msg(p, "§cThe opponent failed to spawn. Try again.");
    return leavePractice(run.playerId);
  }
  try {
    bot.teleport(sp.pos, { facingLocation: p.location });
  } catch {}
  const type = BOT_TYPES[run.typeId];
  const diff = DIFFICULTIES[run.diffId];
  run.bot = bot;
  run.botId = bot.id;
  byBot.set(bot.id, run);
  run.state = "fighting";
  run.spawnTick = now();
  run.heals = diff.heals;
  run.totems = type.style === "boss" ? diff.totems : 0;
  run.nextHeal = now() + 60;
  run.nextPearl = now() + 100;
  run.nextSlam = now() + 120;
  run.slamAt = 0;
  run.enraged = false;
  run.lastHpShown = -1;
  title(p, "§c§lFIGHT!", `§7${type.desc}`, 0, 25, 8);
  sound(p, "raid.horn", 1.4, 0.6);
}

function hpInfo(bot) {
  const hp = bot.getComponent("minecraft:health");
  return hp ? { cur: hp.currentValue, max: hp.effectiveMax, comp: hp } : undefined;
}

function updateBotName(bot, type, diff, run, force = false) {
  if (!isValid(bot)) return;
  const h = hpInfo(bot);
  if (!h) return;
  const scale = settings().practiceHealthPct / 100;
  const shown = Math.ceil(h.cur * scale);
  if (!force && run && run.lastHpShown === shown) return;
  if (run) run.lastHpShown = shown;
  const totems = run && run.totems > 0 ? ` §e✦${run.totems}` : "";
  const rage = run?.enraged ? " §4§lENRAGED" : "";
  try {
    bot.nameTag = `§l${type.style === "boss" ? "§4" : "§c"}${type.name}§r ${difficultyLabel(diff.id)}${rage}\n${bar(h.cur / h.max, 12, "§c", "§8")} §f${shown}§7/${Math.round(h.max * scale)}${totems}`;
  } catch {}
}

// ---------------------------------------------------------------------------
//  Damage hooks (called from combat.js)
// ---------------------------------------------------------------------------
/**
 * A bot is about to be hurt. Returns false if the hit must be cancelled.
 * @param {import("@minecraft/server").EntityHurtBeforeEvent} ev
 * @param {import("@minecraft/server").Player|undefined} attacker
 */
export function beforeBotHurt(ev, attacker) {
  const bot = ev.hurtEntity;
  const run = byBot.get(bot.id);
  const type = botTypeByEntity(bot.typeId);
  if (!type) return true;
  if (run) {
    // Only the owner can hit their opponent.
    if (attacker && attacker.id !== run.playerId) return false;
    if (run.state !== "fighting") return false;
  }
  // Effective health scale (admin setting).
  const pct = settings().practiceHealthPct;
  if (pct !== 100) ev.damage = ev.damage * (100 / Math.max(10, pct));
  // Totem of undying (boss).
  if (run && run.totems > 0) {
    const h = hpInfo(bot);
    if (h && wouldBeLethal(ev.damage, h.cur, type, BYPASS.has(ev.damageSource.cause))) {
      run.totems--;
      const gen = run.gen;
      system.run(() => run.gen === gen && popTotem(run));
      return false;
    }
  }
  return true;
}

/**
 * A player in practice is about to be hurt by their bot: set the exact damage.
 * @returns {boolean} false to cancel
 */
export function beforePlayerHurtByBot(ev, victim, bot) {
  const run = byBot.get(bot.id);
  const type = botTypeByEntity(bot.typeId);
  if (!type) return true;
  if (run && run.playerId !== victim.id) return false;
  if (run && run.state !== "fighting") return false;
  let diffId = run?.diffId;
  if (!diffId) {
    try {
      diffId = /** @type {string} */ (bot.getDynamicProperty("tpvp:diff")) ?? "normal";
    } catch {
      diffId = "normal";
    }
  }
  const diff = DIFFICULTIES[diffId] ?? DIFFICULTIES.normal;
  const pct = settings().practiceDamagePct;
  if (ev.damageSource.damagingProjectile) {
    ev.damage = Math.max(0.5, diff.arrowDamage * (pct / 100));
    return true;
  }
  let crit = false;
  try {
    crit = bot.isFalling && !bot.isOnGround;
  } catch {}
  ev.damage = botHitDamage(type, diff, crit, pct);
  if (crit) system.run(() => particleAt(victim.location, "minecraft:critical_hit_emitter", 1));
  return true;
}

/** After a bot hit its player: W-tap style spacing. */
export function afterBotHit(bot, victim) {
  const run = byBot.get(bot.id);
  if (!run) return;
  const diff = DIFFICULTIES[run.diffId];
  if (Math.random() < diff.wtap) push(bot, victim.location, -0.45, 0.05);
}

/** After the player hit their bot: refresh the health bar. */
export function afterBotHurt(bot) {
  const run = byBot.get(bot.id);
  const type = botTypeByEntity(bot.typeId);
  if (!type) return;
  updateBotName(bot, type, DIFFICULTIES[run?.diffId ?? "normal"], run);
}

// ---------------------------------------------------------------------------
//  Deaths
// ---------------------------------------------------------------------------
/** The practising player died. Round lost -> fresh round. */
export function onPracticePlayerDeath(player) {
  const run = runs.get(player.id);
  if (!run) return false;
  run.losses++;
  const pr = practiceStats(profileOf(player));
  pr.l++;
  save(profileOf(player));
  const type = BOT_TYPES[run.typeId];
  let left = "";
  if (isValid(run.bot)) {
    const h = hpInfo(run.bot);
    if (h) left = ` §7(it had §c${Math.ceil(h.cur * (settings().practiceHealthPct / 100))} HP§7 left)`;
  }
  msg(player, `§c${type.name} won this round${left}. §7Next round in ${CONFIG.practice.respawnSeconds}s...`);
  removeBot(run);
  run.state = "respawning";
  run.keepEffects = false; // a lost round starts clean
  run.gen++;
  return true;
}

/** Called on respawn: put the player back into their pit. */
export function respawnInPractice(player) {
  const run = runs.get(player.id);
  if (!run) return false;
  placePlayer(player, run);
  beginCountdown(run, CONFIG.practice.respawnSeconds);
  return true;
}

function onBotDeath(bot) {
  const run = byBot.get(bot.id);
  byBot.delete(bot.id);
  if (!run || run.botId !== bot.id) return;
  run.bot = undefined;
  run.botId = undefined;
  run.wins++;
  const p = playerById(run.playerId);
  const type = BOT_TYPES[run.typeId];
  const secs = Math.round(((now() - run.spawnTick) / 20) * 10) / 10;
  if (p) {
    const prof = profileOf(p);
    const pr = practiceStats(prof);
    pr.w++;
    if (type.style === "boss") pr.boss++;
    const k = `${run.typeId}_${run.diffId}`;
    const best = pr.best[k];
    const record = best === undefined || secs < best;
    if (record) pr.best[k] = secs;
    save(prof);
    title(p, "§a§lVICTORY", `§7${type.name} down in §f${secs}s${record ? " §6(new best!)" : ""}`, 0, 40, 10);
    sound(p, "random.levelup", 1.2);
    if (type.style === "boss") {
      sound(p, "mob.wither.death", 1.4, 0.4);
      particleAt(p.location, "minecraft:totem_particle", 3);
    }
    msg(p, `§aYou beat §f${type.name} ${difficultyLabel(run.diffId)} §ain §f${secs}s§a! §8(${run.wins}W/${run.losses}L this session, no Elo change)`);
    emitV24({ type: "practiceWin", killer: p, mode: "practice", kitId: run.kitId, boss: type.style === "boss" });
  }
  run.state = "respawning";
  run.keepEffects = true;
  const gen = ++run.gen;
  system.runTimeout(() => {
    if (run.gen !== gen || !runs.has(run.playerId)) return;
    resetRound(run, `§7Next ${type.name} incoming...`);
  }, 40);
}

world.afterEvents.entityDie.subscribe(
  (ev) => {
    try {
      if (BOT_SET.has(ev.deadEntity.typeId)) onBotDeath(ev.deadEntity);
    } catch {}
  },
  { entityTypes: BOT_ENTITY_IDS }
);

// ---------------------------------------------------------------------------
//  Abilities
// ---------------------------------------------------------------------------
function particleAt(loc, id, count = 1) {
  try {
    for (let i = 0; i < count; i++) dim().spawnParticle(id, { x: loc.x + (Math.random() - 0.5) * 0.6, y: loc.y + 1 + Math.random() * 0.6, z: loc.z + (Math.random() - 0.5) * 0.6 });
  } catch {}
}

function soundAt(loc, id, pitch = 1, volume = 1) {
  try {
    dim().playSound(id, loc, { pitch, volume });
  } catch {}
}

/** Horizontal push towards (+) / away from (-) a target. */
function push(bot, target, strength, up = 0) {
  try {
    const b = bot.location;
    const dx = target.x - b.x;
    const dz = target.z - b.z;
    const len = Math.hypot(dx, dz) || 1;
    bot.applyImpulse({ x: (dx / len) * strength, y: up, z: (dz / len) * strength });
  } catch {}
}

function popTotem(run) {
  const bot = run.bot;
  if (!isValid(bot)) return;
  const h = hpInfo(bot);
  if (!h) return;
  h.comp.setCurrentValue(Math.max(4, Math.round(h.max * 0.3)));
  try {
    bot.addEffect("regeneration", 100, { amplifier: 1, showParticles: true });
    bot.addEffect("fire_resistance", 800, { amplifier: 0, showParticles: false });
  } catch {}
  particleAt(bot.location, "minecraft:totem_particle", 6);
  soundAt(bot.location, "random.totem");
  if (run.totems <= 0) {
    try {
      bot.runCommand("replaceitem entity @s slot.weapon.offhand 0 air");
    } catch {}
  }
  const p = playerById(run.playerId);
  if (p) actionbar(p, `§e✦ ${BOT_TYPES[run.typeId].name} popped a totem! §7(${run.totems} left)`);
  updateBotName(bot, BOT_TYPES[run.typeId], DIFFICULTIES[run.diffId], run, true);
}

function doHeal(run, bot, type) {
  run.heals--;
  const gen = run.gen;
  if (type.style === "healer") {
    // Splash potion of healing II: instant.
    soundAt(bot.location, "random.glass", 1);
    particleAt(bot.location, "minecraft:villager_happy", 6);
    particleAt(bot.location, "minecraft:heart_particle", 2);
    const h = hpInfo(bot);
    if (h) h.comp.setCurrentValue(Math.min(h.max, h.cur + 8));
    return;
  }
  // Golden apple: hold it for 1.6 s (eating sounds), then regen + heal.
  const weapon = weaponOf(type, run.gear);
  try {
    bot.runCommand("replaceitem entity @s slot.weapon.mainhand 0 golden_apple");
  } catch {}
  for (let t = 0; t < 32; t += 6) system.runTimeout(() => run.gen === gen && isValid(bot) && soundAt(bot.location, "random.eat", 1, 0.8), t);
  system.runTimeout(() => {
    if (run.gen !== gen || !isValid(bot)) return;
    soundAt(bot.location, "random.burp");
    const h = hpInfo(bot);
    if (h) h.comp.setCurrentValue(Math.min(h.max, h.cur + 4));
    try {
      bot.addEffect("regeneration", 100, { amplifier: 1, showParticles: true });
      bot.runCommand(`replaceitem entity @s slot.weapon.mainhand 0 ${weapon}`);
    } catch {}
  }, 32);
}

function pearlTo(run, bot, player) {
  const b = bot.location;
  const t = player.location;
  const dx = b.x - t.x;
  const dz = b.z - t.z;
  const len = Math.hypot(dx, dz) || 1;
  const dest = { x: t.x + (dx / len) * 2.5, y: t.y + 0.1, z: t.z + (dz / len) * 2.5 };
  // Keep the landing spot inside the pit.
  const c = run.arena.center;
  const R = run.arena.radius - 1;
  const ox = dest.x - c.x;
  const oz = dest.z - c.z;
  const ol = Math.hypot(ox, oz);
  if (ol > R) {
    dest.x = c.x + (ox / ol) * R;
    dest.z = c.z + (oz / ol) * R;
  }
  dest.y = run.arena.floorY + 1;
  particleAt(b, "minecraft:basic_portal_particle", 8);
  soundAt(b, "mob.endermen.portal", 1.1);
  try {
    bot.teleport(dest, { facingLocation: t });
  } catch {}
  particleAt(dest, "minecraft:basic_portal_particle", 8);
  soundAt(dest, "mob.endermen.portal", 1.3);
  actionbar(player, "§5The opponent pearled to you!");
}

function slamWindup(run, bot, player) {
  run.slamAt = now() + 24;
  soundAt(bot.location, "mob.warden.sonic_charge", 1.2, 1);
  actionbar(player, "§c§l! §r§cGROUND SLAM incoming — get away! §c§l!");
  try {
    bot.addEffect("slowness", 24, { amplifier: 3, showParticles: false });
  } catch {}
}

function slamImpact(run, bot, player) {
  run.slamAt = 0;
  const diff = DIFFICULTIES[run.diffId];
  run.nextSlam = now() + (diff.id === "nightmare" ? 20 * 7 : 20 * 10);
  const b = bot.location;
  try {
    dim().spawnParticle("minecraft:wind_explosion_emitter", b);
    dim().spawnParticle("minecraft:huge_explosion_emitter", { x: b.x, y: b.y + 0.2, z: b.z });
  } catch {}
  soundAt(b, "random.explode", 0.7, 1);
  if (!isValid(player)) return;
  const d = Math.sqrt(dist2(b, player.location));
  if (d > 5) {
    actionbar(player, "§aDodged the slam!");
    return;
  }
  const dmg = (diff.id === "nightmare" ? 8 : 6) * (settings().practiceDamagePct / 100) * (1 - d / 7);
  try {
    player.applyDamage(Math.max(1, dmg), { cause: EntityDamageCause.entityAttack, damagingEntity: bot });
  } catch {}
  try {
    const dx = player.location.x - b.x;
    const dz = player.location.z - b.z;
    const len = Math.hypot(dx, dz) || 1;
    player.applyKnockback({ x: (dx / len) * 1.6, z: (dz / len) * 1.6 }, 0.55);
  } catch {}
}

// ---------------------------------------------------------------------------
//  Brain: runs every 2 ticks for each active fight (max = practice slots)
// ---------------------------------------------------------------------------
let brainTick = 0;
system.runInterval(() => {
  brainTick++;
  const t = now();
  for (const run of runs.values()) {
    if (run.state !== "fighting") continue;
    const bot = run.bot;
    const player = playerById(run.playerId);
    if (!player) continue;
    if (!isValid(bot)) {
      // Despawned / unloaded somehow: start a new round.
      run.bot = undefined;
      run.state = "respawning";
      resetRound(run, "§7Opponent reset.");
      continue;
    }
    const type = BOT_TYPES[run.typeId];
    const diff = DIFFICULTIES[run.diffId];
    let b, pl;
    try {
      b = bot.location;
      pl = player.location;
    } catch {
      continue;
    }
    // Fell out / left the pit: put it back.
    if (b.y < run.arena.floorY - 4 || Math.hypot(b.x - run.arena.center.x, b.z - run.arena.center.z) > run.arena.radius + 3) {
      try {
        bot.teleport(run.arena.duelSpawns[1].pos);
      } catch {}
      continue;
    }
    const d = Math.sqrt(dist2(b, pl));
    let onGround = true;
    try {
      onGround = bot.isOnGround;
    } catch {}

    // Boss: telegraphed slam.
    if (run.slamAt > 0) {
      if (t >= run.slamAt) slamImpact(run, bot, player);
      else {
        if ((run.slamAt - t) % 4 === 0) particleAt(b, "minecraft:villager_angry", 2);
        if (run.slamAt - t === 10) {
          try {
            bot.applyImpulse({ x: 0, y: 0.75, z: 0 });
          } catch {}
        }
      }
      continue;
    }
    if (diff.slam && type.style === "boss" && t >= run.nextSlam && d < 6.5 && onGround) {
      slamWindup(run, bot, player);
      continue;
    }

    const h = hpInfo(bot);
    // Boss enrage at half health.
    if (type.style === "boss" && !run.enraged && h && h.cur / h.max <= 0.5) {
      run.enraged = true;
      try {
        bot.addEffect("speed", 20 * 600, { amplifier: 0, showParticles: false });
        bot.addEffect("strength", 20 * 600, { amplifier: 0, showParticles: false });
      } catch {}
      soundAt(b, "mob.ravager.roar", 0.9);
      particleAt(b, "minecraft:lava_particle", 8);
      title(player, "", "§4§lTHE BOSS IS ENRAGED", 0, 30, 10);
      updateBotName(bot, type, diff, run, true);
    }
    // Heal when low.
    if (h && run.heals > 0 && t >= run.nextHeal && h.cur / h.max < 0.35) {
      run.nextHeal = t + 20 * 7;
      doHeal(run, bot, type);
      continue;
    }
    // Pearl / gap close.
    if (diff.pearl && t >= run.nextPearl && d > 11 && type.attack === "melee") {
      run.nextPearl = t + 20 * 9;
      pearlTo(run, bot, player);
      continue;
    }
    if (brainTick % 2 !== 0) continue; // movement tweaks every 4 ticks
    if (type.attack === "ranged") {
      // Archer kites: back off when the player gets close.
      if (d < 5 && onGround) push(bot, pl, -0.32, 0.2);
      continue;
    }
    if (!onGround) continue;
    // Jump crit when in range.
    if (d < 3.4 && Math.random() < diff.crit * 0.35) {
      push(bot, pl, 0.08, 0.42);
      continue;
    }
    // Strafe around the player when close.
    if (d < 5 && diff.strafe > 0) {
      if (t >= run.strafeUntil && Math.random() < diff.strafe * 0.3) {
        run.strafeDir = Math.random() < 0.5 ? -1 : 1;
        run.strafeUntil = t + 10 + Math.floor(Math.random() * 14);
      }
      if (t < run.strafeUntil) {
        const dx = pl.x - b.x;
        const dz = pl.z - b.z;
        const len = Math.hypot(dx, dz) || 1;
        try {
          bot.applyImpulse({ x: (-dz / len) * 0.11 * run.strafeDir, y: 0, z: (dx / len) * 0.11 * run.strafeDir });
        } catch {}
      }
    }
  }
}, 2);

// Periodic HUD + orphan cleanup.
system.runInterval(() => {
  const live = new Set([...byBot.keys()]);
  try {
    for (const e of dim().getEntities({ tags: [BOT_TAG] })) {
      if (live.has(e.id) || e.hasTag(FREE_TAG)) continue;
      try {
        e.remove();
      } catch {}
    }
  } catch {}
  for (const run of runs.values()) {
    const p = playerById(run.playerId);
    if (!p) continue;
    if (run.state === "fighting") {
      const type = BOT_TYPES[run.typeId];
      actionbar(p, `§d${type.name} ${difficultyLabel(run.diffId)} §8| §a${run.wins}W §c${run.losses}L §8| §7/spawn to leave · /practice to change`);
    }
  }
}, 40);

// ---------------------------------------------------------------------------
//  Stats & admin helpers
// ---------------------------------------------------------------------------
/** @returns {{w:number,l:number,boss:number,best:Record<string,number>}} */
export function practiceStats(profile) {
  if (!profile.practice) profile.practice = { w: 0, l: 0, boss: 0, best: {} };
  if (!profile.practice.best) profile.practice.best = {};
  return profile.practice;
}

/** Admin: spawn a free (ownerless) opponent. */
export function spawnFreeBot(admin, typeId, diffId, gear = "default") {
  let count = 0;
  try {
    count = dim().getEntities({ tags: [FREE_TAG] }).length;
  } catch {}
  if (count >= CONFIG.practice.maxFreeBots) return msg(admin, `§cThere are already ${count} free bots (max ${CONFIG.practice.maxFreeBots}). Clear some first.`);
  const loc = admin.location;
  const view = admin.getViewDirection();
  const at = { x: loc.x + view.x * 3, y: loc.y, z: loc.z + view.z * 3 };
  const bot = spawnOpponent(typeId, diffId, at, gear);
  if (bot) msg(admin, `§aSpawned ${BOT_TYPES[typeId].name} ${difficultyLabel(diffId)}§a. §7(no Elo effects, does not respawn)`);
}

/** Admin: remove every free bot. */
export function clearFreeBots() {
  let n = 0;
  try {
    for (const e of dim().getEntities({ tags: [FREE_TAG] })) {
      try {
        e.remove();
        n++;
      } catch {}
    }
  } catch {}
  return n;
}

export function freeBotCount() {
  try {
    return dim().getEntities({ tags: [FREE_TAG] }).length;
  } catch {
    return 0;
  }
}

/** For the admin panel / menus. */
export function practiceSummary() {
  return [...runs.values()].map((r) => ({ name: r.playerName, type: BOT_TYPES[r.typeId].name, diff: r.diffId, w: r.wins, l: r.losses }));
}

world.afterEvents.playerLeave.subscribe((ev) => {
  if (runs.has(ev.playerId)) leavePractice(ev.playerId, false);
});
