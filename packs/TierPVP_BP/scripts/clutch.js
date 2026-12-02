// =============================================================================
//  V2.5 WATER CLUTCH - runtime (queue, matches, training) on the annex towers.
//
//  Every rule that decides a result or a rating lives in clutchlogic.js (unit
//  tested); this file only talks to the engine:
//
//   * Queue (NPC / menu / /wc) -> a match starts on a free tower (2 towers =
//     2 matches at once) once enough players are queued.
//   * Each player gets their OWN sealed 5x5 glass lane of that tower (equal
//     height, equal pad, nobody can touch anybody), stands on a glass start
//     platform, frozen (Movement + Jump input off), inventory cleared,
//     exactly ONE water bucket, Survival mode (Bedrock deletes liquids that
//     are placed in Adventure mode). V2.8: the bucket is a plain stack (a
//     locked one made the server refuse the use: water vanished = FAIL) and
//     every allowed use is confirmed server-side (confirmClutchWater).
//   * Countdown, then ALL platforms are removed in the same tick = release.
//   * Landing is judged every tick (judgeLanding): down at the pad, in water,
//     no fall damage for a few ticks = success; fall damage / dry landing =
//     fail. Fall damage in this mode is always cancelled (nobody dies).
//   * Results are decided once and paid once (settleMatch); then everybody
//     returns to the annex, lanes are reset (water removed, platforms back).
//   * Training tower: pick a height, endless quick drops, never rated.
//
//  Limitations (engine): there is no event for "a liquid was placed", so a
//  success is judged from the player's state (isInWater / isOnGround / fall
//  damage), which is what decides it in vanilla too.
// =============================================================================
import { world, system, GameMode, ItemStack, ItemLockMode, BlockVolume, BlockPermutation, EntityDamageCause } from "@minecraft/server";
import { holdInput, releaseInput, OWNERS } from "./inputlock.js";
import { ActionFormData } from "@minecraft/server-ui";
import { CONFIG } from "./config.js";
import { session } from "./state.js";
import { dim, msg, title, actionbar, sound, teleport, isValid, playerById, showForm, now } from "./util.js";
import { profileOf, getProfile, save, allProfiles } from "./data.js";
import { settings } from "./settings.js";
import { resetPlayer } from "./kitapply.js";
import { sendToLobby, addHoloText, addLiveHolos, requestLeaderboardRefresh } from "./lobby.js";
import { leaveQueue } from "./duels.js";
import { isAnnexBuilt, annexBuildRunning, inAnnex } from "./arenas.js";
import { onAnnexReady } from "./setup.js";
import { WC_TOWERS, TRAIN_TOWER, ALL_TOWERS, towerLanes, laneStart, laneLook, MAX_DROP, TOWER_ROOF, PLATFORM_BLOCK, ANNEX_SPOTS } from "./annexmap.js";
import { checkAchievements, feedClutch } from "./quests.js";
import * as WC from "./clutchlogic.js";

const cfg = () => CONFIG.clutch;
const LC = () => CONFIG.world.lobby;
const abs = (r) => ({ x: LC().x + r.x, y: LC().y + r.y, z: LC().z + r.z });
const spot = (s) => ({ pos: abs(s), look: abs(s.look) });
const padTop = () => LC().y + 1;

/** Competitive drop height (same for everyone, clamped to the tower). */
export function matchHeight() {
  return Math.max(4, Math.min(MAX_DROP, Math.round(Number(cfg().height) || MAX_DROP)));
}
/** Training heights the tower supports. */
export function trainHeights() {
  const hs = (cfg().trainingHeights ?? []).filter((h) => Number.isInteger(h) && h >= 4 && h <= MAX_DROP);
  return hs.length ? hs : [MAX_DROP];
}

/** Training hotbar (the bucket is slot 0). None of these can be placed. */
export const TRAIN_ITEMS = {
  height: { slot: 4, id: "minecraft:compass", name: "§e§lChange height §r§7(use)" },
  again: { slot: 6, id: "minecraft:feather", name: "§b§lDrop again §r§7(use)" },
  leave: { slot: 8, id: "minecraft:red_dye", name: "§c§lLeave training §r§7(use)" },
};

// -----------------------------------------------------------------------------
//  State
// -----------------------------------------------------------------------------
/**
 * One drop (match player or trainee).
 * @typedef {object} Drop
 * @property {"match"|"train"} kind
 * @property {string} towerId
 * @property {import("./annexmap.js").Lane} lane
 * @property {number} height
 * @property {"ready"|"falling"|"landed"} phase
 * @property {number} readyAt        release tick (training) / unused for matches
 * @property {number} releaseTick
 * @property {number} [waterSince]
 * @property {boolean} fallHurt
 * @property {boolean} usedBucket
 * @property {boolean} wasCreative   admin who was building in Creative (restored afterwards)
 * @property {number} [nextAt]       training: next drop
 * @property {number} misses         training: drops in a row without using the bucket
 * @property {number} [errors]       training: script errors in a row (see TICK_ERROR_LIMIT)
 */
/** @type {Map<string, Drop>} playerId -> drop */
const drops = new Map();
/** @type {{id:string, since:number}[]} */
let queue = [];
/**
 * @typedef {object} MatchRT
 * @property {import("./clutchlogic.js").Match} m
 * @property {import("./annexmap.js").TowerDef} tower
 * @property {number} releaseAt
 * @property {number} [returnAt]
 * @property {string[]} lines   result lines (live board)
 * @property {number} [errors]   script errors in a row (see TICK_ERROR_LIMIT)
 */
/** @type {Map<string, MatchRT>} towerId -> running match */
const matches = new Map();
let nextMatchId = 1;

let permAir;
let permPlatform;
function perms() {
  if (!permAir) {
    permAir = BlockPermutation.resolve("minecraft:air");
    permPlatform = BlockPermutation.resolve(PLATFORM_BLOCK);
  }
  return { air: permAir, platform: permPlatform };
}

// -----------------------------------------------------------------------------
//  Lanes
// -----------------------------------------------------------------------------
/**
 * Reset a lane: interior back to air (removes every bit of water), plus the
 * start platform at `platformDy` (0 = none). Synchronous, ~1100 blocks.
 */
function resetLane(lane, platformDy = 0) {
  const c = LC();
  try {
    const { air, platform } = perms();
    const d = dim();
    d.fillBlocks(new BlockVolume({ x: c.x + lane.min.x, y: c.y + 1, z: c.z + lane.min.z }, { x: c.x + lane.max.x, y: c.y + TOWER_ROOF - 1, z: c.z + lane.max.z }), air, { ignoreChunkBoundErrors: true });
    if (platformDy > 0) setPlatform(lane, platformDy, true, platform);
    return true;
  } catch (e) {
    console.warn(`[TierPvP] water clutch lane ${lane.id} reset failed: ${e}`);
    return false;
  }
}

function setPlatform(lane, dy, on, platform = perms().platform) {
  const c = LC();
  try {
    dim().fillBlocks(new BlockVolume({ x: c.x + lane.min.x, y: c.y + dy, z: c.z + lane.min.z }, { x: c.x + lane.max.x, y: c.y + dy, z: c.z + lane.max.z }), on ? platform : perms().air, { ignoreChunkBoundErrors: true });
    return true;
  } catch {
    return false;
  }
}

/** Reset every lane of every tower (after a restart, a rebuild, a cancel-all). */
function resetAllLanes() {
  for (const t of ALL_TOWERS) {
    if (t.kind === "match" && matches.has(t.id)) continue;
    for (const l of towerLanes(t)) {
      if (t.kind === "train" && [...drops.values()].some((d) => d.kind === "train" && d.lane.id === l.id)) continue;
      resetLane(l, t.kind === "match" ? matchHeight() : 0);
    }
  }
}

function inLane(lane, loc, tol = 0.6) {
  const c = LC();
  return loc.x >= c.x + lane.min.x - tol && loc.x <= c.x + lane.max.x + 1 + tol && loc.z >= c.z + lane.min.z - tol && loc.z <= c.z + lane.max.z + 1 + tol;
}

// -----------------------------------------------------------------------------
//  Player prep / restore
// -----------------------------------------------------------------------------
// V2.8: an owned input hold (Movement + Jump, hard expiry) - see inputlock.js.
function freeze(player, frozen) {
  if (frozen) holdInput(player, OWNERS.clutch, { jump: true, ticks: Math.max(cfg().countdownSeconds * 20, cfg().trainCountdownTicks ?? 0) + 200, reason: "Water Clutch countdown" });
  else releaseInput(player, OWNERS.clutch);
}

/**
 * The Water Clutch bucket. V2.8 fix (water vanished + FAIL): up to V2.7.1 this
 * was the ONLY bucket in the add-on created with an item lock (lockMode slot +
 * keepOnDeath). Emptying a bucket replaces the stack in its slot; for a locked
 * stack the server refused that inventory change, rolled the use back (the
 * client shows the water for a tick, then it disappears and the bucket is
 * full again) and the player hit the pad dry = FAIL. Kit buckets (plain
 * stacks) always worked. It is now a plain stack like the kit buckets; a
 * dropped bucket is removed by the lobby drop sweep and the release audit
 * hands slot 0 a fresh one, so the lock was never needed for fairness.
 * confirmClutchWater() below is the server-side guarantee on top of it.
 */
export function waterBucket() {
  return new ItemStack("minecraft:water_bucket", 1);
}

function trainItem(def) {
  const it = new ItemStack(def.id, 1);
  it.nameTag = def.name;
  it.lockMode = ItemLockMode.slot;
  it.keepOnDeath = true;
  return it;
}

/** Which training item is this stack? */
function trainItemOf(item) {
  if (!item) return undefined;
  for (const [k, def] of Object.entries(TRAIN_ITEMS)) if (item.typeId === def.id && item.nameTag === def.name) return k;
  return undefined;
}

/** Clear everything, Survival, exactly one water bucket (+ training items). */
function equip(player, kind) {
  resetPlayer(player, GameMode.Survival);
  try {
    if (player.getGameMode() !== GameMode.Survival) player.setGameMode(GameMode.Survival);
  } catch {}
  const inv = player.getComponent("minecraft:inventory")?.container;
  if (!inv) return false;
  inv.setItem(0, waterBucket());
  if (kind === "train") for (const def of Object.values(TRAIN_ITEMS)) inv.setItem(def.slot, trainItem(def));
  try {
    player.selectedSlotIndex = 0;
  } catch {}
  return true;
}

/**
 * Fairness audit right before the release: one water bucket in slot 0, no
 * other items (training: its menu items), no armour, no effects.
 */
function audit(player, kind) {
  try {
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (!inv) return;
    for (let i = 0; i < inv.size; i++) {
      const it = inv.getItem(i);
      if (!it) continue;
      if (i === 0 && it.typeId === "minecraft:water_bucket" && it.amount === 1) continue;
      if (kind === "train" && trainItemOf(it) && TRAIN_ITEMS[trainItemOf(it)].slot === i) continue;
      inv.setItem(i, undefined);
    }
    if (inv.getItem(0)?.typeId !== "minecraft:water_bucket") inv.setItem(0, waterBucket());
    for (const e of player.getEffects()) player.removeEffect(e.typeId);
  } catch {}
}

function holdAt(player, d) {
  const st = abs(laneStart(d.lane, d.height));
  teleport(player, st, abs(laneLook(d.lane)));
  try {
    player.clearVelocity();
  } catch {}
}

function wasCreativeAdmin(player) {
  try {
    return player.hasTag("tpvp_admin") && player.getGameMode() === GameMode.Creative;
  } catch {
    return false;
  }
}

/** Back to the annex with the lobby hotbar, Adventure mode, movement restored. */
function restore(player, d, where) {
  drops.delete(player.id);
  if (!isValid(player)) return;
  freeze(player, false);
  const s = session(player);
  if (s.mode === "clutch") sendToLobby(player, true, where ? spot(where) : undefined);
  if (d?.wasCreative) {
    try {
      player.setGameMode(GameMode.Creative);
    } catch {}
  }
}

function fx(player, ok) {
  const l = player.location;
  const d = dim();
  try {
    if (ok) {
      for (let i = 0; i < 6; i++) d.spawnParticle("minecraft:water_splash_particle", { x: l.x + (Math.random() - 0.5) * 1.6, y: l.y + 0.4, z: l.z + (Math.random() - 0.5) * 1.6 });
      for (let i = 0; i < 3; i++) d.spawnParticle("minecraft:totem_particle", { x: l.x, y: l.y + 1 + i * 0.4, z: l.z });
    } else {
      for (let i = 0; i < 3; i++) d.spawnParticle("minecraft:villager_angry", { x: l.x + (Math.random() - 0.5), y: l.y + 1.2, z: l.z + (Math.random() - 0.5) });
      d.spawnParticle("minecraft:critical_hit_emitter", { x: l.x, y: l.y + 0.3, z: l.z });
    }
  } catch {}
  if (ok) {
    sound(player, "random.levelup", 1.3);
    sound(player, "random.splash", 1);
  } else {
    sound(player, "damage.fallbig", 1);
    sound(player, "mob.villager.no", 0.8);
  }
}

/** Players watching from the annex (lobby mode, inside it). */
function annexAudience(except = []) {
  return world.getAllPlayers().filter((p) => !except.includes(p.id) && session(p).mode === "lobby" && inAnnex(p.location));
}

// -----------------------------------------------------------------------------
//  Availability
// -----------------------------------------------------------------------------
/** Why this player can't start Water Clutch / training now (undefined = can). */
function blockReason(player) {
  if (!settings().clutchEnabled) return "§cWater Clutch is currently disabled by an admin.";
  if (!isAnnexBuilt() || annexBuildRunning()) return "§eThe Water Clutch park is still being built. Try again in a minute.";
  const s = session(player);
  if (s.mode === "clutch") return "§cYou are already dropping!";
  if (s.mode !== "lobby" || s.duelId !== undefined) return "§cLeave your current game first (/spawn).";
  if (s.layoutEdit) return "§cFinish the kit layout editor first.";
  return undefined;
}

// -----------------------------------------------------------------------------
//  Queue
// -----------------------------------------------------------------------------
export function isClutchQueued(id) {
  return queue.some((e) => e.id === id);
}
export function clutchQueueSize() {
  return queue.length;
}

export function joinClutchQueue(player) {
  if (isClutchQueued(player.id)) return msg(player, "§7You are already in the Water Clutch queue. §8(/wc to leave)");
  const why = blockReason(player);
  if (why) return msg(player, why);
  if (session(player).queueKit) {
    leaveQueue(player, true);
    msg(player, "§7Left the duel queue.");
  }
  queue.push({ id: player.id, since: now() });
  session(player).wcQueued = true;
  msg(player, `§bQueued for §lWATER CLUTCH§r§b. §7${queue.length}/${cfg().maxPlayers} players - it starts with ${cfg().minPlayers}+. §8(/wc again to leave)`);
  sound(player, "random.click");
}

export function leaveClutchQueue(player, silent = false) {
  const was = isClutchQueued(player.id);
  queue = queue.filter((e) => e.id !== player.id);
  session(player).wcQueued = false;
  if (was && !silent) {
    msg(player, "§7Left the Water Clutch queue.");
    actionbar(player, " ");
  }
  return was;
}

function dropFromQueue(id) {
  queue = queue.filter((e) => e.id !== id);
  try {
    session(id).wcQueued = false;
  } catch {}
}

function pruneQueue() {
  for (const e of [...queue]) {
    const p = playerById(e.id);
    if (!p) {
      dropFromQueue(e.id);
      continue;
    }
    const s = session(p);
    if (s.mode !== "lobby" || s.duelId !== undefined || s.queueKit) {
      dropFromQueue(e.id);
      if (s.mode !== "clutch") msg(p, "§7You left the Water Clutch queue (you joined something else).");
    }
  }
}

// -----------------------------------------------------------------------------
//  Matches
// -----------------------------------------------------------------------------
function matchOf(id) {
  for (const rt of matches.values()) if (rt.m.players[id] && rt.m.state !== "done" && rt.m.state !== "cancelled") return rt;
  return undefined;
}
/** Any running match the player is part of (incl. the results screen). */
function anyMatchOf(id) {
  for (const rt of matches.values()) if (rt.m.players[id]) return rt;
  return undefined;
}

export function activeClutchMatches() {
  return [...matches.values()].filter((rt) => rt.m.state === "countdown" || rt.m.state === "falling").length;
}

function startMatch(tower, ids) {
  const players = ids.map((id) => playerById(id)).filter((p) => p && !blockReason(p));
  for (const id of ids) dropFromQueue(id);
  if (players.length < Math.max(1, cfg().minPlayers)) {
    // Somebody became unavailable at the last moment: the rest wait again.
    const t = now();
    for (const p of players) {
      queue.unshift({ id: p.id, since: t - cfg().fillWaitSeconds * 20 + 40 });
      session(p).wcQueued = true;
    }
    return;
  }
  const lanes = towerLanes(tower);
  const h = matchHeight();
  // Fresh lanes: no water left, platform at the competitive height.
  for (const l of lanes) resetLane(l, h);
  const m = WC.createMatch(
    nextMatchId++,
    tower.id,
    players.map((p, i) => ({ id: p.id, name: p.name, lane: i })),
    now()
  );
  /** @type {MatchRT} */
  const rt = { m, tower, releaseAt: now() + cfg().countdownSeconds * 20, lines: [] };
  matches.set(tower.id, rt);
  players.forEach((p, i) => {
    const s = session(p);
    /** @type {Drop} */
    const d = { kind: "match", towerId: tower.id, lane: lanes[i], height: h, phase: "ready", readyAt: rt.releaseAt, releaseTick: 0, waterSince: undefined, fallHurt: false, usedBucket: false, wasCreative: wasCreativeAdmin(p), misses: 0 };
    drops.set(p.id, d);
    s.mode = "clutch";
    s.arenaId = undefined;
    s.wcQueued = false;
    equip(p, "match");
    freeze(p, true);
    holdAt(p, d);
    title(p, "§b§lWATER CLUTCH", `§f${tower.name} §7- lane ${lanes[i].lane + 1} §8| §7${h} blocks`, 5, 50, 10);
    msg(p, `§b§lWATER CLUTCH §r§7- ${players.length} players, ${h} blocks, one water bucket each.`);
    msg(p, "§7Look down. When the platform vanishes, place your water on the pad §fjust before you land§7 - and land IN it.");
    msg(p, `§7Clean landing §a+${cfg().successDelta} §7| miss §c-${cfg().failDelta}§7 | leaving after the drop counts as a miss.`);
    sound(p, "raid.horn", 1.4, 0.5);
  });
  const names = players.map((p) => p.name).join("§7, §f");
  for (const p of annexAudience()) msg(p, `§b[Water Clutch] §7${tower.name}: §f${names} §7- watch from the stands or the Sky Deck!`);
}

/** Player out of a running match (spawn / disconnect / death / admin / external). */
function matchPlayerOut(id, reason) {
  const rt = anyMatchOf(id);
  if (!rt) return false;
  const out = WC.playerLeft(rt.m, id, reason, cfg());
  const pl = rt.m.players[id];
  if (out) {
    const txt = out === "fail" ? "§c(counts as a miss)" : "§8(not rated)";
    for (const oid of rt.m.order) {
      if (oid === id) continue;
      const op = playerById(oid);
      if (op && drops.get(oid)?.kind === "match") msg(op, `§7${pl.name} left the drop ${txt}`);
    }
  }
  const p = playerById(id);
  const d = drops.get(id);
  drops.delete(id);
  if (p) freeze(p, false);
  if (d?.wasCreative && p) {
    // restored by the caller's sendToLobby + this flag
    system.run(() => {
      try {
        if (isValid(p) && session(p).mode === "lobby") p.setGameMode(GameMode.Creative);
      } catch {}
    });
  }
  if (rt.m.state === "countdown" && WC.nobodyLeft(rt.m)) cancelMatch(rt, "everybody left");
  return true;
}

function cancelMatch(rt, why) {
  if (!WC.cancelMatch(rt.m, why)) return;
  rt.returnAt = now() + 20;
  for (const id of rt.m.order) {
    const p = playerById(id);
    if (p && drops.get(id)?.kind === "match") {
      msg(p, `§eWater Clutch match cancelled (${why}). §7Nothing was rated.`);
      title(p, "§e§lCANCELLED", "§7not rated", 0, 30, 10);
    }
  }
}

function release(rt, t) {
  if (!WC.releaseMatch(rt.m, t)) return;
  for (const id of rt.m.order) {
    const pl = rt.m.players[id];
    const d = drops.get(id);
    if (!d || pl.outcome !== undefined) continue;
    const p = playerById(id);
    if (!p) continue;
    audit(p, "match");
  }
  // Every platform of the tower goes in the same tick (also of lanes whose
  // player already left: nothing to stand on, nothing different).
  for (const l of towerLanes(rt.tower)) setPlatform(l, matchHeight(), false);
  for (const id of rt.m.order) {
    const d = drops.get(id);
    const p = playerById(id);
    if (!d || !p || rt.m.players[id].outcome !== undefined) continue;
    d.phase = "falling";
    d.releaseTick = t;
    freeze(p, false);
    title(p, "§b§lDROP!", "§7place your water!", 0, 20, 5);
    sound(p, "firework.launch", 1, 1);
  }
  for (const p of annexAudience()) sound(p, "firework.launch", 1.2, 0.6);
}

/** Water (source / flowing) or a waterlogged block at this cell? */
function waterAt(v) {
  try {
    const b = dim().getBlock({ x: Math.floor(v.x), y: Math.floor(v.y), z: Math.floor(v.z) });
    if (!b) return false;
    return WATER_IDS.has(b.typeId) || b.isWaterlogged === true;
  } catch {
    return false;
  }
}
const WATER_IDS = new Set(["minecraft:water", "minecraft:flowing_water"]);
export const EMPTY_BUCKET = "minecraft:bucket";

function judge(player, d, t) {
  const loc = player.location;
  const c = LC();
  return WC.judgeLanding(
    {
      feetY: loc.y,
      padTop: padTop(),
      // V2.8: isInWater can lag a tick behind a fast landing; the block the
      // feet are in is checked too (else "down + on ground + dry" = FAIL).
      inWater: !!player.isInWater || waterAt(loc) || waterAt({ x: loc.x, y: loc.y + 0.4, z: loc.z }),
      onGround: !!player.isOnGround,
      fallHurt: d.fallHurt,
      outOfLane: !inLane(d.lane, loc) || loc.y > c.y + d.height + 3 || loc.y < c.y - 1,
      sinceRelease: t - d.releaseTick,
      waterSince: d.waterSince,
    },
    cfg()
  );
}

function matchTick(rt, t) {
  const m = rt.m;
  if (m.state === "countdown") {
    const left = rt.releaseAt - t;
    for (const id of m.order) {
      const pl = m.players[id];
      if (pl.outcome !== undefined) continue;
      const p = playerById(id);
      const d = drops.get(id);
      if (!p || !d) {
        matchPlayerOut(id, "disconnect");
        continue;
      }
      // Nobody moves before the release (Movement is off; this catches
      // anything else, e.g. knockback from an explosion).
      if (t % 5 === 0) {
        const st = abs(laneStart(d.lane, d.height));
        const l = p.location;
        if (Math.abs(l.x - st.x) > 0.6 || Math.abs(l.z - st.z) > 0.6 || Math.abs(l.y - st.y) > 0.8) holdAt(p, d);
      }
      if (left > 0 && left % 20 === 0) {
        const n = left / 20;
        title(p, `${n <= 3 ? "§c" : "§e"}§l${n}`, n === Number(cfg().countdownSeconds) ? "§7look down - one bucket" : "§7get ready", 0, 22, 0);
        sound(p, "note.pling", n <= 3 ? 1.2 : 0.9);
      }
    }
    if (m.state === "countdown" && left <= 0) release(rt, t);
    return;
  }
  if (m.state === "falling") {
    for (const pl of WC.pendingPlayers(m)) {
      const p = playerById(pl.id);
      const d = drops.get(pl.id);
      if (!p || !d) {
        matchPlayerOut(pl.id, "disconnect");
        continue;
      }
      const r = judge(p, d, t);
      if (r.verdict === "wait") {
        d.waterSince = r.waterSince;
        continue;
      }
      if (!WC.setOutcome(m, pl.id, r.verdict, r.why)) continue;
      d.phase = "landed";
      if (r.verdict === "success") {
        fx(p, true);
        title(p, "§a§lCLUTCH!", `§7${d.height} blocks - §a+${cfg().successDelta}`, 0, 40, 10);
      } else if (r.verdict === "fail") {
        fx(p, false);
        title(p, "§c§lSPLAT!", `§7${r.why} - §c-${cfg().failDelta}`, 0, 40, 10);
      } else {
        title(p, "§7§lVOID", `§8${r.why} - not rated`, 0, 40, 10);
      }
    }
    if (WC.allDecided(m)) finishMatch(rt, t);
    return;
  }
  if ((m.state === "done" || m.state === "cancelled") && rt.returnAt !== undefined && t >= rt.returnAt) cleanupMatch(rt);
}

function finishMatch(rt, t) {
  const m = rt.m;
  const paid = WC.settleMatch(m, (id) => WC.clutchOf(getProfile(id), cfg()), cfg());
  for (const pl of paid) save(getProfile(pl.id));
  rt.returnAt = t + cfg().returnDelayTicks;
  rt.lines = m.order.map((id) => WC.resultLine(m.players[id]));
  const head = `§b§lWATER CLUTCH §r§7- ${rt.tower.name} results`;
  for (const id of m.order) {
    const p = playerById(id);
    if (!p || drops.get(id)?.kind !== "match") continue;
    msg(p, head);
    for (const line of rt.lines) msg(p, `  ${line}`);
    const c = WC.clutchOf(profileOf(p), cfg());
    const pl = m.players[id];
    const delta = pl.change ? ` ${pl.change.delta >= 0 ? "§a" : "§c"}(${WC.fmtDelta(pl.change.delta)})` : " §8(not rated)";
    msg(p, `§7Your Water Clutch rating: §b${c.rating}${delta} §8| §7W/L §f${c.wins}/${c.losses} §8| §7success §f${WC.successRate(c)}% §8| §7streak §f${c.streak}`);
    sound(p, "random.orb", 1);
    checkAchievements(p);
    // V2.7 Splashdown quest: rated successful landings only.
    if (pl.outcome === "success" && pl.change) feedClutch(p);
  }
  // Everybody else: one compact line.
  const short = m.order
    .map((id) => m.players[id])
    .map((pl) => (pl.outcome === "success" ? `§f${pl.name} §a✔ ${WC.fmtDelta(pl.change?.delta ?? 0)}` : pl.outcome === "fail" ? `§f${pl.name} §c✘ ${WC.fmtDelta(pl.change?.delta ?? 0)}` : `§7${pl.name} §8-`))
    .join("§8 · ");
  for (const p of world.getAllPlayers()) if (!m.players[p.id] || drops.get(p.id)?.kind !== "match") msg(p, `§b[Water Clutch] ${short}`);
  if (paid.length) requestLeaderboardRefresh();
}

function cleanupMatch(rt) {
  const back = [];
  for (const id of rt.m.order) {
    const p = playerById(id);
    const d = drops.get(id);
    if (!d || d.kind !== "match" || d.towerId !== rt.tower.id) continue;
    if (p) {
      restore(p, d, ANNEX_SPOTS.wcReturn);
      if (rt.m.state === "done") back.push(p);
    } else drops.delete(id);
  }
  for (const l of towerLanes(rt.tower)) resetLane(l, matchHeight());
  matches.delete(rt.tower.id);
  for (const p of back) system.runTimeout(() => isValid(p) && requeuePrompt(p, rt.m.players[p.id]), 15);
}

/** Quick re-queue right after a match. */
async function requeuePrompt(player, pl) {
  if (session(player).mode !== "lobby" || isClutchQueued(player.id)) return;
  const c = WC.clutchOf(profileOf(player), cfg());
  const res = pl?.outcome === "success" ? "§a§lCLUTCH!" : pl?.outcome === "fail" ? "§c§lMISSED" : "§7Not rated";
  const r = await showForm(
    player,
    new ActionFormData()
      .title("§lWater Clutch")
      .body(`${res}§r\n§7Rating: §b${c.rating} §8| §7success §f${WC.successRate(c)}%§7 of §f${WC.attemptsOf(c)}`)
      .button("§b§lQueue again", "textures/items/bucket_water")
      .button("§aTraining tower", "textures/items/bucket_empty")
      .button("§7Close")
  );
  if (!r || r.canceled || !isValid(player)) return;
  if (r.selection === 0) joinClutchQueue(player);
  else if (r.selection === 1) await trainMenu(player);
}

// -----------------------------------------------------------------------------
//  Training
// -----------------------------------------------------------------------------
function freeTrainLane() {
  const used = new Set([...drops.values()].filter((d) => d.kind === "train").map((d) => d.lane.id));
  return towerLanes(TRAIN_TOWER).find((l) => !used.has(l.id));
}

export function startTraining(player, height) {
  const hs = trainHeights();
  const h = hs.includes(height) ? height : hs[0];
  const cur = drops.get(player.id);
  if (cur?.kind === "train") {
    cur.height = h;
    beginTrainDrop(player, cur);
    msg(player, `§aTraining height: §f${h} blocks`);
    return;
  }
  const why = blockReason(player);
  if (why) return msg(player, why);
  const lane = freeTrainLane();
  if (!lane) return msg(player, "§cAll 4 training lanes are busy. Try again in a moment.");
  leaveClutchQueue(player, true);
  if (session(player).queueKit) leaveQueue(player, true);
  const s = session(player);
  /** @type {Drop} */
  const d = { kind: "train", towerId: TRAIN_TOWER.id, lane, height: h, phase: "ready", readyAt: 0, releaseTick: 0, waterSince: undefined, fallHurt: false, usedBucket: false, wasCreative: wasCreativeAdmin(player), misses: 0 };
  drops.set(player.id, d);
  s.mode = "clutch";
  s.arenaId = undefined;
  equip(player, "train");
  msg(player, `§a§lWC TRAINING §r§7- lane ${lane.lane + 1}, ${h} blocks. Never rated. §8Compass: height · Feather: drop again · Red dye or /spawn: leave`);
  beginTrainDrop(player, d);
}

function beginTrainDrop(player, d) {
  resetLane(d.lane, d.height);
  d.phase = "ready";
  d.fallHurt = false;
  d.waterSince = undefined;
  d.usedBucket = false;
  d.nextAt = undefined;
  d.readyAt = now() + Math.max(10, cfg().trainCountdownTicks);
  audit(player, "train");
  freeze(player, true);
  holdAt(player, d);
  title(player, `§a${d.height} blocks`, "§7ready...", 0, Math.max(10, cfg().trainCountdownTicks), 4);
  sound(player, "note.bass", 1);
}

function endTraining(player, why = "") {
  const d = drops.get(player.id);
  if (!d || d.kind !== "train") return false;
  restore(player, d, ANNEX_SPOTS.trainReturn);
  resetLane(d.lane, 0);
  if (why) msg(player, why);
  return true;
}

function trainTick(player, d, t) {
  if (d.phase === "ready") {
    if (t % 5 === 0) {
      const st = abs(laneStart(d.lane, d.height));
      const l = player.location;
      if (Math.abs(l.x - st.x) > 0.6 || Math.abs(l.z - st.z) > 0.6 || Math.abs(l.y - st.y) > 0.8) holdAt(player, d);
    }
    if (t >= d.readyAt) {
      audit(player, "train");
      setPlatform(d.lane, d.height, false);
      d.phase = "falling";
      d.releaseTick = t;
      freeze(player, false);
      title(player, "§a§lDROP!", "", 0, 12, 4);
      sound(player, "random.click", 1.4);
    }
    return;
  }
  if (d.phase === "falling") {
    const r = judge(player, d, t);
    if (r.verdict === "wait") {
      d.waterSince = r.waterSince;
      return;
    }
    d.phase = "landed";
    d.nextAt = t + Math.max(10, cfg().trainResetTicks);
    const p = profileOf(player);
    const c = WC.clutchOf(p, cfg());
    if (r.verdict === "void") {
      title(player, "§7§lRESET", `§8${r.why}`, 0, 25, 5);
    } else {
      const ok = r.verdict === "success";
      const before = c.train.best;
      WC.applyTrainResult(c, ok, d.height);
      save(p);
      fx(player, ok);
      const rate = c.train.a ? Math.round((c.train.s / c.train.a) * 100) : 0;
      if (ok) title(player, "§a§lCLUTCH!", `§7${d.height} blocks${c.train.best > before ? " §6- new best!" : ""}`, 0, 25, 5);
      else title(player, "§c§lSPLAT!", d.usedBucket ? "§7water too late / missed the pad" : "§7no water placed", 0, 25, 5);
      actionbar(player, `§7Training: §f${c.train.s}/${c.train.a} §8(${rate}%) §8| §7best §f${c.train.best} blocks §8| §7never rated`);
    }
    d.misses = d.usedBucket ? 0 : d.misses + 1;
    if (d.misses >= Math.max(1, cfg().trainAfkLimit)) endTraining(player, "§7Training ended (no water used for a few drops).");
    return;
  }
  if (d.phase === "landed" && d.nextAt !== undefined && t >= d.nextAt) beginTrainDrop(player, d);
}

export async function trainMenu(player) {
  const cur = drops.get(player.id);
  const c = WC.clutchOf(profileOf(player), cfg());
  const hs = trainHeights();
  const f = new ActionFormData()
    .title("§lWater Clutch Training")
    .body(`§7Pick a drop height. Endless drops, quick resets, §anever rated§7.\n§7Your record: §f${c.train.s}/${c.train.a} §7clutches, best §f${c.train.best} §7blocks.`);
  for (const h of hs) f.button(`${h === cur?.height ? "§2» " : ""}§f${h} blocks${h >= 32 ? " §c(hard)" : h <= 8 ? " §a(easy)" : ""}`);
  if (cur?.kind === "train") f.button("§cLeave training");
  const r = await showForm(player, f);
  if (!r || r.canceled || r.selection === undefined || !isValid(player)) return;
  if (r.selection < hs.length) startTraining(player, hs[r.selection]);
  else endTraining(player, "§7Left the training tower.");
}

// Training hotbar items (+ V2.9.1: the empty bucket never scoops the clutch water).
world.beforeEvents.itemUse.subscribe((ev) => {
  const player = ev.source;
  const s = session(player);
  if (s.mode !== "clutch") return;
  if (ev.itemStack?.typeId === EMPTY_BUCKET) {
    if (clutchPickupVerdict(player)) ev.cancel = true;
    return;
  }
  const which = trainItemOf(ev.itemStack);
  if (!which) return;
  ev.cancel = true;
  if (now() - s.lastMenuTick < 10) return;
  s.lastMenuTick = now();
  system.run(() => {
    const d = drops.get(player.id);
    if (!d || d.kind !== "train" || !isValid(player)) return;
    if (which === "leave") endTraining(player, "§7Left the training tower.");
    else if (which === "again") beginTrainDrop(player, d);
    else trainMenu(player);
  });
});

// -----------------------------------------------------------------------------
//  Hooks for other modules
// -----------------------------------------------------------------------------
/**
 * Bucket exception (protection.js). null = not a Water Clutch player
 * (normal rules apply); undefined = allowed; string = refused (why).
 * Water only during the drop, only inside the player's own lane, below
 * the start height (never on the start platform before the release).
 * @param {import("@minecraft/server").Player} player
 * @param {{x:number,y:number,z:number}[]} cells
 */
export function clutchBucketVerdict(player, cells) {
  const s = session(player);
  if (s.mode !== "clutch") return null;
  const d = drops.get(player.id);
  if (!d) return "§cNot now.";
  if (d.phase === "ready") return "§cWait for the drop!";
  if (d.phase !== "falling") return "§cNot now.";
  const c = LC();
  const inside = (v) => v.x >= c.x + d.lane.min.x && v.x <= c.x + d.lane.max.x && v.z >= c.z + d.lane.min.z && v.z <= c.z + d.lane.max.z && v.y >= c.y + 1 && v.y < c.y + d.height;
  // V2.11 ROOT CAUSE FIX: up to V2.10 EVERY candidate cell had to be inside -
  // a clicked pad block judged "waterloggable" (the sea-lantern aim mark) is
  // a candidate at pad level, so the most natural clutch (look straight down,
  // click) was refused. Now one candidate inside the lane is enough; a cell
  // in ANOTHER lane is still refused. The pad / walls themselves can't hold
  // water (full blocks) and confirmClutchWater() only ever fills air inside.
  if (!cells.some(inside)) return "§cOnly inside your own lane.";
  const otherLane = (v) => !inside(v) && v.y >= c.y + 1 && ALL_TOWERS.some((t) => towerLanes(t).some((l) => l.id !== d.lane.id && v.x >= c.x + l.min.x && v.x <= c.x + l.max.x && v.z >= c.z + l.min.z && v.z <= c.z + l.max.z));
  if (cells.some(otherLane)) return "§cOnly inside your own lane.";
  d.usedBucket = true;
  return undefined;
}

/**
 * V2.9.1 ROOT CAUSE FIX ("the water is removed almost immediately and the
 * clutch is not credited"). Once the water bucket is emptied, slot 0 holds an
 * EMPTY bucket - and nothing in the add-on ever guarded the empty bucket
 * (protection.js only knew water / lava / powder-snow buckets). Every further
 * use - the use button still held (touch, controller and mouse repeat the
 * use while held), a double tap, the vanilla "MLG and pick it back up"
 * reflex - scooped the clutch water straight back up: the water vanished,
 * the bucket was full again, the player hit the pad dry (FAIL) or stood in
 * it for less than the confirm window ("left the water" = FAIL).
 * Now an empty bucket can't pick up anything while the player is on a
 * Water Clutch tower; the lane is cleaned by the script AFTER the result.
 * Returns true = cancel this use (null = not a Water Clutch player).
 * @param {import("@minecraft/server").Player} player
 * @returns {boolean|null}
 */
export function clutchPickupVerdict(player) {
  if (session(player).mode !== "clutch" && !drops.has(player.id)) return null;
  const s = session(player);
  if (now() - (s.wcPickupNote ?? -100) >= 40) {
    s.wcPickupNote = now();
    system.run(() => isValid(player) && actionbar(player, "§bYour water stays until the result - no need to pick it up."));
  }
  return true;
}

/**
 * protection.js, right after an ALLOWED clutch water-bucket use (first event
 * of a click only). The before-event can't touch blocks, so the check runs
 * right after the engine has handled the use (same tick).
 * @param {import("@minecraft/server").Player} player
 * @param {{x:number,y:number,z:number}[]} cells candidates from bucketCandidates()
 * @param {string} [itemId] the bucket used (only a water bucket is confirmed)
 */
export function clutchBucketUsed(player, cells, itemId = "minecraft:water_bucket") {
  if (itemId !== "minecraft:water_bucket") return;
  const d = drops.get(player.id);
  if (!d || d.phase !== "falling" || !cells.length) return;
  const list = cells.map((c) => ({ x: c.x, y: c.y, z: c.z }));
  system.run(() => confirmClutchWater(player, d, list));
}

/**
 * V2.8 server-side guarantee: if the engine rejected the bucket use for ANY
 * reason (an item lock, a game-mode glitch, an inventory desync) the water is
 * missing while the bucket is still full. Then the script places the water
 * itself (authoritative: the client can't roll it back) in the first legal
 * candidate cell of the player's own lane and empties the bucket - exactly
 * what a vanilla use does. Water that is already there is never doubled.
 * Returns what happened (for the tests / the log).
 * @returns {"ok"|"placed"|"gone"|"none"}
 */
export function confirmClutchWater(player, d, cells) {
  if (!isValid(player) || drops.get(player.id) !== d || d.phase !== "falling") return "gone";
  if (cells.some((c) => waterAt(c))) {
    d.waterOk = true;
    return "ok";
  }
  const inv = player.getComponent("minecraft:inventory")?.container;
  if (!inv) return "none";
  let slot = -1;
  try {
    const sel = player.selectedSlotIndex;
    if (inv.getItem(sel)?.typeId === "minecraft:water_bucket") slot = sel;
  } catch {}
  if (slot < 0) for (let i = 0; i < inv.size && slot < 0; i++) if (inv.getItem(i)?.typeId === "minecraft:water_bucket") slot = i;
  if (slot < 0) return "none"; // the bucket was emptied: the engine handled it
  const c0 = LC();
  const inside = (v) => v.x >= c0.x + d.lane.min.x && v.x <= c0.x + d.lane.max.x && v.z >= c0.z + d.lane.min.z && v.z <= c0.z + d.lane.max.z && v.y >= c0.y + 1 && v.y < c0.y + d.height;
  for (const c of cells) {
    if (!inside(c)) continue;
    let b;
    try {
      b = dim().getBlock(c);
    } catch {}
    if (!b || b.typeId !== "minecraft:air") continue;
    try {
      dim().setBlockType(c, "minecraft:water");
      inv.setItem(slot, new ItemStack("minecraft:bucket", 1));
    } catch (e) {
      console.warn(`[TierPvP] water clutch: could not place the water for ${player.name}: ${e}`);
      return "none";
    }
    d.waterOk = true;
    d.scriptWater = true;
    console.warn(`[TierPvP] water clutch: the engine refused ${player.name}'s bucket - water placed by the script at ${c.x} ${c.y} ${c.z}`);
    return "placed";
  }
  return "none";
}

/** combat.js: every hurt of a Water Clutch player is cancelled; a fall is recorded. */
export function onClutchHurt(player, cause) {
  const d = drops.get(player.id);
  if (d && d.phase === "falling" && cause === EntityDamageCause.fall) d.fallHurt = true;
}

/** combat.js: died while in Water Clutch (only possible via /kill and similar). */
export function onClutchDeath(player) {
  const s = session(player);
  const d = drops.get(player.id);
  if (d?.kind === "match") matchPlayerOut(player.id, "death");
  else if (d?.kind === "train") {
    drops.delete(player.id);
    resetLane(d.lane, 0);
  }
  freeze(player, false);
  s.mode = "lobby";
}

/** main.js: disconnected. */
export function clutchPlayerGone(id) {
  dropFromQueue(id);
  const d = drops.get(id);
  if (!d) return;
  if (d.kind === "match") matchPlayerOut(id, "disconnect");
  else {
    drops.delete(id);
    resetLane(d.lane, 0);
  }
}

/**
 * /spawn, admin "send home": leave Water Clutch safely. Returns true when
 * the player was in it (and is now back in the lobby).
 * @param {"spawn"|"admin"} reason
 */
export function leaveClutch(player, reason = "spawn") {
  leaveClutchQueue(player, true);
  const d = drops.get(player.id);
  if (!d) {
    if (session(player).mode === "clutch") {
      freeze(player, false);
      sendToLobby(player);
      return true;
    }
    return false;
  }
  if (d.kind === "train") return endTraining(player, "§7Left the training tower.");
  const rt = anyMatchOf(player.id);
  const out = rt && rt.m.state === "falling" && rt.m.players[player.id].outcome === undefined && reason !== "admin" && cfg().leaveAfterReleaseIsFail;
  matchPlayerOut(player.id, reason);
  freeze(player, false);
  sendToLobby(player, false, spot(ANNEX_SPOTS.wcReturn));
  if (d.wasCreative) {
    try {
      player.setGameMode(GameMode.Creative);
    } catch {}
  }
  if (out) msg(player, `§cYou left during the drop - counted as a miss (§f-${cfg().failDelta}§c).`);
  return true;
}

/** Admin toggle / rebuild: end everything, nobody is rated. */
export function cancelAllClutch(why) {
  for (const rt of matches.values()) cancelMatch(rt, why);
  for (const [id, d] of [...drops]) {
    if (d.kind !== "train") continue;
    const p = playerById(id);
    if (p) endTraining(p, `§7Training ended (${why}).`);
    else drops.delete(id);
  }
  for (const e of [...queue]) {
    const p = playerById(e.id);
    dropFromQueue(e.id);
    if (p) msg(p, `§7The Water Clutch queue was cleared (${why}).`);
  }
}

/** V2.8 softlock watchdog: is this player on a tower (match or training)? */
export function clutchLive(playerId) {
  return drops.has(playerId);
}

export function clutchRunning() {
  return matches.size > 0 || drops.size > 0;
}

// -----------------------------------------------------------------------------
//  Loops
// -----------------------------------------------------------------------------
/**
 * A match / training drop whose tick keeps throwing (a bug, a broken world)
 * is ended after this many errors in a row (1 s): a match is cancelled = NOT
 * rated (a settled match keeps its results), everyone is sent back. If even
 * that throws, the drops are forgotten and the once-a-second safety net below
 * returns the players (lobby mode, lobby hotbar, Adventure).
 */
const TICK_ERROR_LIMIT = 20;

/** @param {MatchRT} rt */
function abortMatch(rt) {
  console.warn(`[TierPvP] water clutch: ${rt.tower.name} aborted after ${TICK_ERROR_LIMIT} errors in a row`);
  try {
    cancelMatch(rt, "internal error");
    cleanupMatch(rt);
  } catch (e) {
    console.warn(`[TierPvP] water clutch abort cleanup: ${e}`);
    for (const id of rt.m.order) if (drops.get(id)?.towerId === rt.tower.id) drops.delete(id);
    matches.delete(rt.tower.id);
  }
}

// Per tick, only while somebody is dropping (cheap no-op otherwise).
system.runInterval(() => {
  if (drops.size === 0 && matches.size === 0) return;
  const t = now();
  for (const rt of [...matches.values()]) {
    try {
      matchTick(rt, t);
      rt.errors = 0;
    } catch (e) {
      console.warn(`[TierPvP] water clutch match tick: ${e}`);
      rt.errors = (rt.errors ?? 0) + 1;
      if (rt.errors >= TICK_ERROR_LIMIT) abortMatch(rt);
    }
  }
  for (const [id, d] of [...drops]) {
    if (d.kind !== "train") continue;
    const p = playerById(id);
    if (!p) {
      clutchPlayerGone(id);
      continue;
    }
    try {
      trainTick(p, d, t);
      d.errors = 0;
    } catch (e) {
      console.warn(`[TierPvP] water clutch training tick: ${e}`);
      d.errors = (d.errors ?? 0) + 1;
      if (d.errors >= TICK_ERROR_LIMIT) {
        drops.delete(id); // the safety net returns them (training is never rated)
        resetLane(d.lane, 0);
      }
    }
  }
}, 1);

// Once a second: queue, matchmaking, safety checks.
system.runInterval(() => {
  const t = now();
  const disabled = !settings().clutchEnabled;
  const rebuilding = annexBuildRunning() || !isAnnexBuilt();
  if ((disabled || rebuilding) && (matches.size || drops.size || queue.length)) {
    cancelAllClutch(disabled ? "disabled by an admin" : "the park is being rebuilt");
  }
  // Safety: Water Clutch mode without a drop, or a dropper outside the park.
  for (const p of world.getAllPlayers()) {
    const s = session(p);
    const d = drops.get(p.id);
    if (s.mode === "clutch" && !d) {
      freeze(p, false);
      sendToLobby(p, true);
      continue;
    }
    if (d && s.mode !== "clutch") {
      // Something else moved them (an event, an admin teleport + mode change).
      if (d.kind === "match") matchPlayerOut(p.id, "external");
      else {
        drops.delete(p.id);
        resetLane(d.lane, 0);
      }
      freeze(p, false);
      continue;
    }
    if (d && !inAnnex(p.location)) {
      if (d.kind === "match") matchPlayerOut(p.id, "external");
      else {
        drops.delete(p.id);
        resetLane(d.lane, 0); // no stale water left for the next trainee
      }
      restore(p, d, d.kind === "match" ? ANNEX_SPOTS.wcReturn : ANNEX_SPOTS.trainReturn);
    }
  }
  pruneQueue();
  if (disabled || rebuilding) return;
  const free = WC_TOWERS.filter((tw) => !matches.has(tw.id));
  const ids = WC.planMatch(queue, t, free.length, cfg());
  if (ids && free[0]) startMatch(free[0], ids);
  // Queue status for the players still waiting.
  const secs = WC.secondsUntilStart(queue, t, cfg());
  for (const e of queue) {
    const p = playerById(e.id);
    if (!p) continue;
    const status = free.length === 0 ? "§7both towers busy - you're next" : secs === undefined ? `§7waiting for players §8(${cfg().minPlayers} needed)` : `§fstarting in ${secs}s`;
    actionbar(p, `§b§lWATER CLUTCH §r§7queue ${queue.length}/${cfg().maxPlayers} §8| ${status} §8| §7/wc to leave`);
  }
}, 20);

// After a restart / rebuild: no stale water, platforms back (nobody is
// dropping at that point: sessions are not persisted).
onAnnexReady(() => resetAllLanes());

// -----------------------------------------------------------------------------
//  Menus
// -----------------------------------------------------------------------------
export async function clutchMenu(player) {
  const p = profileOf(player);
  const c = WC.clutchOf(p, cfg());
  const queued = isClutchQueued(player.id);
  const f = new ActionFormData()
    .title("§b§lWATER CLUTCH")
    .body(
      [
        `§7Drop §f${matchHeight()} blocks§7 with ONE water bucket. Place it just before the ground and land in it.`,
        `§7Clean landing §a+${cfg().successDelta}§7, miss §c-${cfg().failDelta}§7. Separate rating - your Elo is never touched.`,
        "",
        `§fYour rating: §b${c.rating} §8(peak ${c.peak})`,
        `§7W/L §f${c.wins}/${c.losses} §8| §7success §f${WC.successRate(c)}% §8| §7best streak §f${c.bestStreak}`,
        `§7Queue: §f${queue.length} §8| §7matches running: §f${activeClutchMatches()}`,
      ].join("\n")
    )
    .button(queued ? "§cLeave the queue" : "§b§lJoin the queue", "textures/items/bucket_water")
    .button("§aTraining tower §8(never rated)", "textures/items/bucket_empty")
    .button("§eWatch from the Sky Deck", "textures/items/spyglass")
    .button("§6Top 10", "textures/items/gold_ingot");
  const r = await showForm(player, f);
  if (!r || r.canceled || !isValid(player)) return;
  if (r.selection === 0) return queued ? leaveClutchQueue(player) : joinClutchQueue(player);
  if (r.selection === 1) return trainMenu(player);
  if (r.selection === 2) {
    if (session(player).mode !== "lobby") return msg(player, "§cGo to the lobby first.");
    if (!isAnnexBuilt()) return msg(player, "§eThe park is still being built.");
    teleport(player, abs(ANNEX_SPOTS.deck), abs(ANNEX_SPOTS.deck.look));
    return msg(player, "§7Sky Deck - the lift pad (lodestone) takes you down again.");
  }
  if (r.selection === 3) {
    await showForm(player, new ActionFormData().title("§6Water Clutch - Top 10").body(topText()).button("§7Close"));
  }
}

// -----------------------------------------------------------------------------
//  Boards (holograms) + profile line
// -----------------------------------------------------------------------------
const SEP = "§8------------------------";
const medal = (i) => (i === 0 ? "§6#1" : i === 1 ? "§f#2" : i === 2 ? "§c#3" : `§7#${i + 1}`);

/** Water Clutch leaderboard (players with rated drops), best first. */
export function clutchTop(n = CONFIG.leaderboardSize) {
  return WC.clutchOrder(allProfiles()).slice(0, n);
}

function topText() {
  const top = clutchTop();
  if (!top.length) return "§7Nobody has a rated drop yet - be the first!";
  return top.map((p, i) => `${medal(i)} §f${p.name} §7- §b${p.clutch.rating} §8(${WC.successRate(p.clutch)}%, ${p.clutch.wins} clutches)`).join("\n");
}

/** One profile line (ui.js profile). */
export function clutchProfileLine(p) {
  const c = p?.clutch;
  if (!c || WC.attemptsOf(c) === 0) return `§bWater Clutch: §7unrated §8(training best ${c?.train?.best ?? 0} blocks)`;
  return `§bWater Clutch: §f${c.rating} §8(peak ${c.peak}) §7W/L §f${c.wins}/${c.losses} §8(${WC.successRate(c)}%) §7best streak §f${c.bestStreak}`;
}

function liveText() {
  const lines = ["§b§lLIVE §r§7- Water Clutch", SEP];
  for (const tw of WC_TOWERS) {
    const rt = matches.get(tw.id);
    if (!rt) {
      lines.push(`§f${tw.name}: §8free`);
      continue;
    }
    const m = rt.m;
    const st = m.state === "countdown" ? `§edrop in ${Math.max(0, Math.ceil((rt.releaseAt - now()) / 20))}s` : m.state === "falling" ? "§b§lDROPPING" : m.state === "done" ? "§aresults" : "§7cancelled";
    lines.push(`§f${tw.name}: ${st}`);
    lines.push(
      m.order
        .map((id) => m.players[id])
        .map((pl) => (pl.outcome === "success" ? `§a✔${pl.name}` : pl.outcome === "fail" ? `§c✘${pl.name}` : pl.outcome ? `§8${pl.name}` : `§f${pl.name}`))
        .join(" §8· ")
    );
  }
  const training = [...drops.values()].filter((d) => d.kind === "train").length;
  lines.push(SEP, `§7Queue §f${queue.length} §8· §7Training §f${training}/4`);
  return lines.join("\n");
}

addHoloText((id) => {
  switch (id) {
    case "wcLive":
      return liveText();
    case "wcTop": {
      const lines = ["§b§lWATER CLUTCH §r§7Top 10", SEP];
      const top = clutchTop();
      if (!top.length) lines.push("§7No rated drops yet - be the first!");
      top.forEach((p, i) => lines.push(`${medal(i)} §f${p.name} §7- §b${p.clutch.rating} §8(${WC.successRate(p.clutch)}%)`));
      lines.push(SEP, `§7Clutch §a+${cfg().successDelta} §8· §7Miss §c-${cfg().failDelta}`);
      return lines.join("\n");
    }
    case "wcInfo":
      return [
        "§b§lWATER CLUTCH",
        `§7Same height (§f${matchHeight()}§7), one water bucket each`,
        "§7Frozen until the countdown ends",
        `§7Water + land in it = §a+${cfg().successDelta} §8| §7miss = §c-${cfg().failDelta}`,
        "§7Separate rating - Elo is never touched",
        "§8Click the NPC or type /wc",
      ].join("\n");
    case "trainInfo":
      return [
        "§a§lTRAINING TOWER",
        SEP,
        `§7Heights: §f${trainHeights().join(", ")} §7blocks`,
        "§7Endless drops, instant resets",
        "§aNever changes your rating",
        SEP,
        "§8Click the NPC or type /wctrain",
      ].join("\n");
  }
  return undefined;
});
addLiveHolos(["wcLive"]);
