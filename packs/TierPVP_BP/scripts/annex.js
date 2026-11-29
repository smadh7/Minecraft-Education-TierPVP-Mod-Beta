// =============================================================================
//  V2.5 lobby annex runtime (the Water Clutch park south of spawn):
//   * lift pads (lodestone): Sky Deck up / down, the vault exit
//   * parkour: 3 routes with a timer, checkpoints, personal bests, records
//   * secrets: 3 hidden spots (-> the Explorer title)
//   * showcase: a static TOJI WORM on its pedestal, light flash wisps
//   * texts of the annex boards (Hall of Fame, parkour, showcase, gates)
//  Water Clutch itself is clutch.js. Everybody here is in the "lobby" mode
//  (protected, no damage, Adventure). One cheap scan every 4 ticks, only for
//  players standing inside the annex.
// =============================================================================
import { world, system } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { CONFIG } from "./config.js";
import { session } from "./state.js";
import { dim, msg, actionbar, sound, teleport, isValid, showForm, now } from "./util.js";
import { profileOf, save, allProfiles } from "./data.js";
import { addHoloText, requestLeaderboardRefresh } from "./lobby.js";
import { inAnnex, isAnnexBuilt } from "./arenas.js";
import { PARKOUR_ROUTES, FLASH_PEDESTALS, SHOWCASE_COMPANION, routeCheckpoints } from "./annexmap.js";
import { parkourStep, recordRun, pkOf, pkOrder, fmtTicks, eggAt, markEgg, liftAt, routeById } from "./annexlogic.js";
import { TITLES, FLASHES, FLASH_IDS, COMPANIONS, SECRET_EGG_IDS } from "./cosmetics.js";
import { WORM_TYPE, SHOWCASE_TAG } from "./companion.js";
import { checkAchievements, feedParkour } from "./quests.js";
import { attemptsOf } from "./clutchlogic.js";

const LC = () => CONFIG.world.lobby;
const abs = (r) => ({ x: LC().x + r.x, y: LC().y + r.y, z: LC().z + r.z });
/** Ticks on a lift pad before it moves you (a short, deliberate stand). */
const LIFT_TICKS = 8;

// -----------------------------------------------------------------------------
//  Parkour
// -----------------------------------------------------------------------------
export function quitParkour(player, verbose = false) {
  const s = session(player);
  const had = !!s.pk;
  s.pk = undefined;
  if (verbose) msg(player, had ? "§7Parkour run stopped." : "§7You are not on a parkour run.");
  if (had) actionbar(player, " ");
  return had;
}

/** Best time of a route on this server: {name, ticks} | undefined. */
function serverBest(routeId) {
  const top = pkOrder(allProfiles(), routeId)[0];
  return top ? { name: top.name, ticks: top.pk[routeId] } : undefined;
}

function onFinish(player, route, ticks) {
  const before = serverBest(route.id);
  const p = profileOf(player);
  const r = recordRun(p, route.id, ticks);
  if (r.improved) save(p);
  sound(player, "random.levelup", 1.1);
  sound(player, "firework.twinkle", 1);
  try {
    const l = player.location;
    for (let i = 0; i < 4; i++) dim().spawnParticle("minecraft:totem_particle", { x: l.x, y: l.y + 0.5 + i * 0.4, z: l.z });
  } catch {}
  const pb = r.first ? "§a(first finish!)" : r.improved ? "§a(new personal best!)" : `§7(best ${fmtTicks(r.best)})`;
  msg(player, `${route.color}§l${route.name.toUpperCase()} PARKOUR §r§fcompleted in §e${fmtTicks(ticks)} ${pb}`);
  feedParkour(player, route.id); // V2.7 quests (Free Runner, Sky Walker)
  if (r.improved && (!before || r.best < before.ticks)) {
    for (const pl of world.getAllPlayers()) msg(pl, `§e[Parkour] §f${player.name} §7set the §6server record §7on ${route.color}${route.name}§7: §e${fmtTicks(r.best)}`);
    requestLeaderboardRefresh();
  } else if (r.improved) requestLeaderboardRefresh();
}

function parkourTick(player, s, rx, rz, fy, t) {
  let onGround = false;
  try {
    onGround = player.isOnGround;
  } catch {}
  const prev = s.pk;
  const res = parkourStep(prev, { rx, rz, fy, onGround }, t);
  s.pk = res.run;
  const ev = res.ev;
  const route = s.pk ? routeById(s.pk.route) : undefined;
  if (ev.type === "arm" && route) {
    actionbar(player, `${route.color}§l${route.name} parkour §r§7- jump off the pad to start the clock`);
    sound(player, "note.pling", 0.8, 0.6);
  } else if (ev.type === "checkpoint" && route) {
    sound(player, "note.chime", 1.4);
    msg(player, `${route.color}Checkpoint ${ev.n}/${ev.of} §8- §7${fmtTicks(t - s.pk.start)}`);
  } else if (ev.type === "finish" && prev && ev.ticks) {
    const done = routeById(prev.route);
    if (done) onFinish(player, done, ev.ticks);
  } else if (ev.type === "fell" && route && ev.back) {
    teleport(player, abs({ x: ev.back.x, y: ev.back.dy, z: ev.back.z }), abs({ x: ev.back.x, y: ev.back.dy, z: ev.back.z + 5 }));
    sound(player, "note.bass", 0.8);
    actionbar(player, "§7Back to your last checkpoint §8(/parkour quit to stop)");
  } else if (ev.type === "left") {
    actionbar(player, "§7Parkour run stopped §8(you left the route)");
  } else if (ev.type === "incomplete") {
    msg(player, "§7No time: start on a start pad and do every jump to set a time.");
  }
  if (s.pk && route) {
    s.hudHoldUntil = t + 25; // the stats HUD waits while the clock is shown
    const cps = routeCheckpoints(route);
    const done = cps.filter((i) => i <= s.pk.cp).length;
    if (t - s.pk.start > 0 && ev.type !== "arm") actionbar(player, `§e⏱ ${fmtTicks(t - s.pk.start)} §8| ${route.color}${route.name} §8| §7checkpoints ${done}/${cps.length}`);
  }
}

// -----------------------------------------------------------------------------
//  Scan loop (lifts, parkour, secrets)
// -----------------------------------------------------------------------------
system.runInterval(() => {
  if (!isAnnexBuilt()) return;
  const t = now();
  const c = LC();
  for (const player of world.getAllPlayers()) {
    const s = session(player);
    if (s.mode !== "lobby") {
      if (s.pk) s.pk = undefined;
      s.liftTicks = 0;
      continue;
    }
    const loc = player.location;
    if (!inAnnex(loc)) {
      if (s.pk) quitParkour(player);
      s.liftTicks = 0;
      continue;
    }
    const rx = loc.x - c.x;
    const rz = loc.z - c.z;
    const fy = loc.y - c.y;
    // Lifts.
    const lift = liftAt(rx, rz, fy);
    if (lift) {
      s.liftTicks = (s.liftTicks ?? 0) + 4;
      if (s.liftTicks >= LIFT_TICKS) {
        s.liftTicks = -20; // short cooldown after arriving
        if (s.pk) quitParkour(player);
        teleport(player, abs(lift.to), abs(lift.look));
        sound(player, "note.chime", 1.2);
        try {
          dim().spawnParticle("minecraft:endrod", abs({ x: lift.to.x, y: lift.to.y + 1, z: lift.to.z }));
        } catch {}
        continue;
      } else if (s.liftTicks > 0 && lift.label) actionbar(player, `${lift.label} §8- stand still...`);
    } else if ((s.liftTicks ?? 0) > 0) s.liftTicks = 0;
    else if ((s.liftTicks ?? 0) < 0) s.liftTicks += 4;
    // Secrets.
    const egg = eggAt(rx, rz, fy);
    if (egg) {
      const p = profileOf(player);
      if (markEgg(p, egg.id)) {
        save(p);
        const n = SECRET_EGG_IDS.filter((id) => p.secret.eggs.includes(id)).length;
        msg(player, `§2§lSECRET FOUND §r§a${egg.name} §7(${n}/${SECRET_EGG_IDS.length})`);
        sound(player, "random.toast", 1.2);
        try {
          for (let i = 0; i < 4; i++) dim().spawnParticle("minecraft:villager_happy", { x: loc.x + (Math.random() - 0.5) * 1.5, y: loc.y + 1, z: loc.z + (Math.random() - 0.5) * 1.5 });
        } catch {}
        checkAchievements(player);
      }
    }
    // Parkour.
    parkourTick(player, s, rx, rz, fy, t);
  }
}, 4);

// -----------------------------------------------------------------------------
//  Showcase: static companion + flash wisps
// -----------------------------------------------------------------------------
const WISPS = ["minecraft:endrod", "minecraft:portal_reverse_particle", "minecraft:critical_hit_emitter", "minecraft:sculk_soul_particle", "minecraft:magic_critical_hit_emitter", "minecraft:lava_particle", "minecraft:basic_portal_particle", "minecraft:note_particle"];
let wispTick = 0;

function annexLoaded() {
  try {
    return dim().isChunkLoaded(abs({ x: SHOWCASE_COMPANION.x, y: 1, z: SHOWCASE_COMPANION.z }));
  } catch {
    return false;
  }
}

function showcaseAudience() {
  const centre = abs({ x: -34, y: 1, z: 65 });
  return world.getAllPlayers().some((p) => {
    const l = p.location;
    return session(p).mode === "lobby" && Math.abs(l.x - centre.x) < 14 && Math.abs(l.z - centre.z) < 12 && Math.abs(l.y - centre.y) < 8;
  });
}

// Flash wisps: one tiny particle per pedestal every 2 s, only while someone is there.
system.runInterval(() => {
  if (!isAnnexBuilt() || !showcaseAudience()) return;
  wispTick++;
  const d = dim();
  FLASH_PEDESTALS.forEach((f, i) => {
    const id = WISPS[i % WISPS.length];
    try {
      d.spawnParticle(id, abs({ x: f.x + 0.5, y: 3.2 + ((wispTick + i) % 3) * 0.15, z: f.z + 0.5 }));
    } catch {}
  });
}, 40);

// Showcase worm: exactly one, on its pedestal, slowly turning.
let wormAngle = 0;
system.runInterval(() => {
  if (!isAnnexBuilt() || !annexLoaded()) return;
  const pos = abs(SHOWCASE_COMPANION);
  let mine = [];
  try {
    mine = dim().getEntities({ type: WORM_TYPE, tags: [SHOWCASE_TAG] });
  } catch {
    return;
  }
  let worm = mine[0];
  for (const extra of mine.slice(1)) {
    try {
      extra.remove();
    } catch {}
  }
  if (!worm) {
    try {
      worm = dim().spawnEntity(WORM_TYPE, pos);
      worm.addTag(SHOWCASE_TAG);
      worm.nameTag = "";
    } catch {
      return;
    }
  }
  wormAngle = (wormAngle + 0.6) % (Math.PI * 2);
  try {
    worm.teleport(pos, { facingLocation: { x: pos.x + Math.cos(wormAngle), y: pos.y, z: pos.z + Math.sin(wormAngle) } });
  } catch {}
}, 40);

// -----------------------------------------------------------------------------
//  Menu
// -----------------------------------------------------------------------------
export function parkourTimesText(p) {
  const pk = pkOf(p);
  return [`§e§lYour parkour times`, ...PARKOUR_ROUTES.map((r) => `${r.color}${r.name}: §f${pk[r.id] ? fmtTicks(pk[r.id]) : "§8-"}`)].join("\n");
}

export async function parkourMenu(player) {
  const p = profileOf(player);
  const body = [
    "§7Three routes in the east garden. Step on a start pad, jump off to start the clock.",
    "§7Checkpoints: falling puts you back on the last one. §8/parkour quit stops a run.",
    "",
    ...PARKOUR_ROUTES.map((r) => {
      const best = serverBest(r.id);
      const mine = pkOf(p)[r.id];
      return `${r.color}§l${r.name}§r §7${r.steps.length} jumps §8| §7you ${mine ? `§f${fmtTicks(mine)}` : "§8-"} §8| §7record ${best ? `§e${fmtTicks(best.ticks)} §8(${best.name})` : "§8-"}`;
    }),
  ].join("\n");
  const f = new ActionFormData().title("§e§lPARKOUR").body(body);
  for (const r of PARKOUR_ROUTES) f.button(`${r.color}§lGo to ${r.name}`, "textures/items/feather");
  if (session(player).pk) f.button("§cStop my run");
  f.button("§7Close");
  const res = await showForm(player, f);
  if (!res || res.canceled || res.selection === undefined || !isValid(player)) return;
  if (res.selection < PARKOUR_ROUTES.length) {
    if (session(player).mode !== "lobby") return msg(player, "§cGo to the lobby first.");
    if (!isAnnexBuilt()) return msg(player, "§eThe park is still being built.");
    const r = PARKOUR_ROUTES[res.selection];
    const s = r.start;
    const cx = (s.x1 + s.x2 + 1) / 2;
    const cz = (s.z1 + s.z2 + 1) / 2;
    const first = r.steps[0];
    quitParkour(player);
    teleport(player, abs({ x: cx, y: 1, z: cz }), abs({ x: first.x + 0.5, y: 1, z: first.z + 0.5 }));
    return;
  }
  if (session(player).pk && res.selection === PARKOUR_ROUTES.length) quitParkour(player, true);
}

// -----------------------------------------------------------------------------
//  Board texts
// -----------------------------------------------------------------------------
const SEP = "§8------------------------";
const medal = (i) => (i === 0 ? "§6#1" : i === 1 ? "§f#2" : i === 2 ? "§c#3" : `§7#${i + 1}`);

function hofText() {
  const all = allProfiles();
  const lines = ["§a§lHALL OF FAME", SEP];
  const rated = all.filter((p) => p.clutch && attemptsOf(p.clutch) > 0);
  const best = (arr, f) => arr.reduce((a, b) => (f(b) > f(a) ? b : a), arr[0]);
  if (rated.length) {
    const peak = best(rated, (p) => p.clutch.peak ?? 0);
    const streak = best(rated, (p) => p.clutch.bestStreak ?? 0);
    const wins = best(rated, (p) => p.clutch.wins ?? 0);
    lines.push(`§7Highest WC rating: §f${peak.name} §b${peak.clutch.peak}`);
    lines.push(`§7Longest clutch streak: §f${streak.name} §b${streak.clutch.bestStreak}`);
    lines.push(`§7Most clutches: §f${wins.name} §b${wins.clutch.wins}`);
  } else lines.push("§7Water Clutch: no rated drops yet");
  const trained = all.filter((p) => (p.clutch?.train?.s ?? 0) > 0);
  if (trained.length) {
    const t = best(trained, (p) => p.clutch.train.s);
    lines.push(`§7Most training clutches: §f${t.name} §a${t.clutch.train.s}`);
  }
  lines.push(SEP);
  for (const r of PARKOUR_ROUTES) {
    const b = serverBest(r.id);
    lines.push(`${r.color}${r.name} parkour: ${b ? `§f${b.name} §e${fmtTicks(b.ticks)}` : "§8no time yet"}`);
  }
  const finders = all.filter((p) => Array.isArray(p.secret?.eggs) && SECRET_EGG_IDS.every((e) => p.secret.eggs.includes(e))).length;
  lines.push(SEP, `§2Explorers §7(all secrets): §f${finders}`);
  return lines.join("\n");
}

function pkTopText() {
  const all = allProfiles();
  const lines = ["§e§lPARKOUR RECORDS"];
  for (const r of PARKOUR_ROUTES) {
    lines.push(`${r.color}§l${r.name}`);
    const top = pkOrder(all, r.id).slice(0, 3);
    if (!top.length) lines.push("§8  no times yet");
    top.forEach((p, i) => lines.push(`${medal(i)} §f${p.name} §7- §e${fmtTicks(p.pk[r.id])}`));
  }
  return lines.join("\n");
}

function titlesText() {
  const lines = ["§d§lTITLES §r§7- earn them, equip them", SEP];
  for (const id of ["rookie", "duelist", "sparring", "hired_killer", "overtime", "button_man", "centurion", "gladiator", "unstoppable", "veteran", "clutch_master", "explorer", "former_god"]) {
    const t = TITLES[id];
    if (!t) continue;
    const how = t.cat === "secret" ? "§8???" : `§8${t.how.length > 34 ? t.how.slice(0, 33) + "…" : t.how}`;
    lines.push(`${t.color}${t.name}§r ${how}`);
  }
  lines.push(`§6§l#1 §f§l#2 §c§l#3 §r§7live Elo titles`);
  return lines.join("\n");
}

function flashesText() {
  const lines = ["§d§lVICTORY FLASHES", SEP];
  for (const id of FLASH_IDS) {
    const f = FLASHES[id];
    lines.push(`§d${f.name} §8${f.how === "REDACTED" ? "???" : f.free ? "free" : f.how.length > 30 ? f.how.slice(0, 29) + "…" : f.how}`);
  }
  lines.push("§8Preview them: Cosmetics NPC");
  return lines.join("\n");
}

addHoloText((id) => {
  if (id.startsWith("pkStart_")) {
    const r = routeById(id.slice(8));
    return r ? `${r.color}§l${r.name.toUpperCase()} §r§7start\n§8step on, jump off = clock runs` : undefined;
  }
  if (id.startsWith("pkEnd_")) {
    const r = routeById(id.slice(6));
    if (!r) return undefined;
    const b = serverBest(r.id);
    return `§6§lFINISH §r${r.color}${r.name}\n§7record: ${b ? `§f${b.name} §e${fmtTicks(b.ticks)}` : "§8none yet"}`;
  }
  switch (id) {
    case "annexGateW":
    case "annexGateE":
      return isAnnexBuilt() ? "§b§lWATER CLUTCH PARK §r§8»\n§7Clutch · Parkour · Showcase · Sky Deck" : "§b§lWATER CLUTCH PARK\n§7opening soon...";
    case "hofRecords":
      return hofText();
    case "pkTop":
      return pkTopText();
    case "deckSign":
      return "§b§lSKY DECK\n§7best view of both towers";
    case "showcaseHead":
      return "§d§lCOSMETIC SHOWCASE\n§7titles · companion · victory flashes";
    case "showcaseTitles":
      return titlesText();
    case "showcaseCompanion": {
      const c = COMPANIONS.toji_worm;
      return c ? `§6§l${c.name}\n§7companion - follows you in the lobby\n§8${c.how}` : "";
    }
    case "showcaseFlashes":
      return flashesText();
    case "pkInfo":
      return [
        "§e§lPARKOUR",
        SEP,
        ...PARKOUR_ROUTES.map((r) => `${r.color}${r.name} §7- ${r.steps.length} jumps${r.id === "h" ? ", ends on the Sky Deck" : ""}`),
        "§7Fall = back to your last checkpoint",
        SEP,
        "§8/parkour · /parkour quit",
      ].join("\n");
    case "liftUp":
      return "§b§lSKY DECK §r§7lift - stand on the lodestone";
  }
  return undefined;
});

// Arriving through a gate for the first time: a short orientation (once per session).
system.runInterval(() => {
  if (!isAnnexBuilt()) return;
  for (const p of world.getAllPlayers()) {
    const s = session(p);
    if (s.mode !== "lobby" || s.annexHint) continue;
    if (!inAnnex(p.location)) continue;
    s.annexHint = true;
    msg(p, "§b§lWATER CLUTCH PARK §r§7- §bWater Clutch §7towers ahead, §atraining §7+ §dshowcase §7west, §eparkour §7east, §fSky Deck §7lift by the stands. Three §2secrets §7hide here...");
  }
}, 40);
