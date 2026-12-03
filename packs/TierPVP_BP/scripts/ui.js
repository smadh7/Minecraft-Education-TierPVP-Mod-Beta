// =============================================================================
//  Menus (server-ui forms): Duels, FFA, profile, leaderboards, help/settings.
// =============================================================================
import { ogStatsLine } from "./events.js";
import { vowsMenu, kitVowStep } from "./vows.js";
import { world } from "@minecraft/server";
import { ActionFormData, MessageFormData } from "@minecraft/server-ui";
import { CONFIG } from "./config.js";
import { KITS, FFA_KITS, getKit, ANIMALS, SPECIAL_KITS, kitPreview, kitPage, kitGroup, KIT_GROUPS } from "./kits.js";
import { PERKS } from "./kitperks.js";
import { recentText, totalMilestones } from "./streaklogic.js";
import { toggleAfk } from "./afk.js";
import { MAPS, MAP_IDS } from "./maps.js";
import { session } from "./state.js";
import { showForm, msg, kd } from "./util.js";
import { profileOf, topByElo, topByKills, topByKit, rankPosition, save, findProfileByName } from "./data.js";
import { tierOf, kitTierOf, isPlaced, tierLabel, tierBadge, nextTier, TIERS } from "./tiers.js";
import { joinFfa, ffaCount } from "./ffa.js";
import { joinQueue, leaveQueue, queueSize, sendRequest, pendingFor, acceptRequest, denyRequest, isBusy, activeDuelCount } from "./duels.js";
import { BOT_TYPES, BOT_TYPE_IDS, DIFFICULTIES, DIFFICULTY_IDS, GEAR_PRESETS } from "./practicedefs.js";
import { startPractice, leavePractice, runOf, practiceSlotsFree, practiceStats } from "./practice.js";
import { settings } from "./settings.js";
import { playtimeText } from "./playtime.js";
import { profileBadge } from "./titles.js";
import { hudEnabled, toggleHud } from "./lobby.js";
import { v24Menu, pickKitVariant, toggleQuestHud } from "./v24ui.js";
import { hasVariants } from "./loadout.js";
import { questHudOn } from "./quests.js";
import { titleTag, equippedFlash } from "./cosmetics.js";
import { dynHolders } from "./titlefx.js";
import { questsOf, QUESTS } from "./questlogic.js";
import { clutchMenu, trainMenu, clutchProfileLine } from "./clutch.js";
import { parkourMenu, parkourTimesText } from "./annex.js";
import { cosmeticsMenu } from "./v24ui.js";
import { iceBoatMenu } from "./iceboat.js";
import { publishedKitDefs } from "./customkits.js";

export async function openLobbyMenu(player, action) {
  switch (action) {
    case "duels":
      return duelMenu(player);
    case "ffa":
      return ffaMenu(player);
    case "rejoin": {
      const s = session(player);
      if (s.lastFfa) joinFfa(player, s.lastFfa.mapId, s.lastFfa.kitId);
      return;
    }
    case "profile":
      return profileMenu(player);
    case "leave":
      return leaveQueue(player);
    case "help":
      // V2.4: the book opens the Quests & Cosmetics hub (Help & Settings is inside).
      return v24Menu(player, () => helpMenu(player));
    case "practice":
      return practiceMenu(player);
    case "afk":
      return toggleAfk(player);
    case "hud":
      return toggleHud(player);
    // V2.5 annex NPCs
    case "wc":
      return clutchMenu(player);
    case "wctrain":
      return trainMenu(player);
    case "cosmetics":
      return cosmeticsMenu(player);
    case "parkour":
      return parkourMenu(player);
    // V2.8
    case "vows":
      return vowsMenu(player);
    // 2.9
    case "iceboat":
      return iceBoatMenu(player);
  }
}

// ---------------------------------------------------------------------------
//  Shared pickers
// ---------------------------------------------------------------------------
const PAGE_INFO = {
  animal: { label: "§2Animal Kits §8»", sub: "§8Diamond + sword + your own mob", icon: "textures/items/spawn_eggs/spawn_egg_wolf" },
  trapper: { label: "§4Trapper §8»", sub: "§8Build, dig & wire traps", icon: "textures/items/redstone_dust" },
};

/** Readable item list for a kit's detail page. */
function kitContents(k) {
  const pretty = (id) => id.replace("minecraft:", "").replace(/_/g, " ");
  const counts = new Map();
  for (const i of k.items) {
    if (i.id === "minecraft:potion" || i.id === "minecraft:splash_potion") counts.set("potions", (counts.get("potions") ?? 0) + i.count);
    else counts.set(i.name ? i.name.replace(/§./g, "") : pretty(i.id), (counts.get(i.name ? i.name.replace(/§./g, "") : pretty(i.id)) ?? 0) + i.count);
  }
  const lines = [...counts].map(([n, c]) => `§7- §f${n}${c > 1 ? ` §7x${c}` : ""}`);
  return lines.join("\n");
}

/** Animal-kit mob picker. Stores the choice (session + profile). */
export async function pickAnimal(player) {
  const s = session(player);
  const p = profileOf(player);
  const current = s.animal ?? p.settings?.animal ?? "wolf";
  const form = new ActionFormData()
    .title("§l§2Animal Kits")
    .body("§7Unenchanted diamond armour, a diamond sword and §f" + CONFIG.kits.animalEggs + " §7spawn eggs of the mob you choose (max " + CONFIG.kits.animalMaxAlive + " alive).\n§7Your mobs never hurt you and their kills count as yours. Bosses and overpowered mobs are not available.");
  for (const a of ANIMALS) form.button(`${a.id === current ? "§2> " : "§0"}${a.name}\n§8${a.desc.slice(0, 40)}`, a.icon);
  form.button("§8« Back", "textures/ui/arrowLeft");
  const res = await showForm(player, form);
  if (!res || res.canceled || res.selection === undefined || res.selection >= ANIMALS.length) return undefined;
  const a = ANIMALS[res.selection];
  s.animal = a.id;
  if (p.settings) {
    p.settings.animal = a.id;
    save(p);
  }
  return a.id;
}

/** Detail page for one kit (used for Trapper). @returns {Promise<boolean>} picked */
async function kitDetail(player, k) {
  const form = new MessageFormData()
    .title(`§l${k.name}`)
    .body(`§e${k.role ?? ""}\n§7${k.desc}${k.perk && PERKS[k.perk] ? `\n\n§2Perk: §a${PERKS[k.perk].name} §7- ${PERKS[k.perk].desc}` : ""}\n\n§f${kitPreview(k)}\n\n${kitContents(k)}${k.custom ? "\n\n§dCustom Kit §7(approved by the ADMIN): FFA only, §fno Elo change§7 and no stats - kills and deaths with it are unrated." : ""}${k.rules.trapper ? "\n\n§7Pistons & observers only in Duels and Practice (those arenas are rebuilt). Everything you place or mine is restored when you die or leave." : ""}${k.rules.cart ? "\n\n§6How to cart: §7place a rail, put a TNT minecart on it, then light it - shoot it with the Flame bow, roll it over a powered activator rail (redstone torch next to it) or hit it. The blast is credited to you. Unused carts are cleared after a minute." : ""}`)
    .button1(`§aPick ${k.name}`)
    .button2("§8« Back");
  const r = await showForm(player, form);
  return !!r && !r.canceled && r.selection === 0;
}

/**
 * V2.8 kit picker: first MAIN KITS (MCTiers gamemodes) or EXTRA KITS (every
 * other kit), then the kits of that group. A list with only one group skips
 * the first step. Inside Extra Kits: the normal kits, then the Animal Kits and
 * Trapper pages. Back on the kit list returns to the group choice.
 * @returns {Promise<string|undefined>} kit id
 */
export async function pickKit(player, titleText, kits = KITS, extra = (k) => "") {
  const groups = ["main", "extra", "custom"].filter((g) => kits.some((k) => kitGroup(k) === g));
  for (;;) {
    let group = groups[0];
    if (groups.length > 1) {
      const gf = new ActionFormData().title(titleText).body("§7Which kits?\n§6Main Kits§7 = the MCTiers gamemodes of the tier ladder.\n§2Extra Kits§7 = practice styles, role kits, Cart PvP, Trapper and Animal kits.");
      for (const g of groups) {
        const n = kits.filter((k) => kitGroup(k) === g).length;
        gf.button(`${KIT_GROUPS[g].label} §8(${n})\n${KIT_GROUPS[g].sub}`, KIT_GROUPS[g].icon);
      }
      const gr = await showForm(player, gf);
      if (!gr || gr.canceled || gr.selection === undefined || gr.selection >= groups.length) return undefined;
      group = groups[gr.selection];
    }
    const picked = await pickKitIn(player, titleText, kits.filter((k) => kitGroup(k) === group), extra, groups.length > 1);
    if (picked === BACK) continue;
    return picked;
  }
}

const BACK = "\u0000back";

async function pickKitIn(player, titleText, kits, extra, withBack) {
  const normal = kits.filter((k) => kitPage(k) === "normal");
  const pages = kits.filter((k) => kitPage(k) !== "normal");
  for (;;) {
    const form = new ActionFormData().title(titleText).body("§7Choose a kit. §6Gold§7 = MCTiers gamemode. §2NEW§7 = kit added in V2.7 / V2.8." + (pages.length ? " §7Special kits are at the bottom." : ""));
    for (const k of normal) form.button(`${k.category === "tier" ? "§6" : "§0"}${k.name}${k.since === "2.7.0" || k.since === "2.8.0" ? " §2NEW" : ""}${k.role ? ` §8- ${k.role}` : ""}${extra(k)}\n§8${(k.perk && PERKS[k.perk] ? `Perk: ${PERKS[k.perk].name} · ${kitPreview(k)}` : kitPreview(k)).slice(0, 44)}`, k.icon);
    for (const k of pages) {
      const info = PAGE_INFO[kitPage(k)];
      form.button(`${info.label}${extra(k)}\n${info.sub}`, info.icon);
    }
    if (withBack) form.button("§8« Back", "textures/ui/arrowLeft");
    const res = await showForm(player, form);
    if (!res || res.canceled || res.selection === undefined) return undefined;
    if (withBack && res.selection === normal.length + pages.length) return BACK;
    if (res.selection < normal.length) {
      const k = normal[res.selection];
      // V2.4: the Mace kit asks for its variant (saved; Back = choose again).
      // V2.4.1: the Spear kit too (same picker, its own saved choice).
      if (hasVariants(k) && !(await pickKitVariant(player, k.id))) continue;
      // V2.12: kits with a Binding Vow pact offer it here (optional; Back = choose again).
      if (!(await kitVowStep(player, k))) continue;
      // V2.7: kits with a perk show what the perk does first (Back = choose again).
      // V2.8: so do the V2.8 kits (Cart PvP explains how carts are lit).
      if ((k.perk || k.since === "2.8.0" || k.custom) && !(await kitDetail(player, k))) continue; // V2.12: custom kits show their contents first
      return k.id;
    }
    const k = pages[res.selection - normal.length];
    if (!k) return undefined;
    if (kitPage(k) === "animal") {
      if (await pickAnimal(player)) return k.id;
    } else if (await kitDetail(player, k)) return k.id;
  }
}

/** @returns {Promise<string|undefined>} map id or "random" */
export async function pickMap(player, titleText, withRandom = true, extra = (id) => "") {
  const ids = withRandom ? ["random", ...MAP_IDS] : MAP_IDS;
  const form = new ActionFormData().title(titleText);
  for (const id of ids) {
    if (id === "random") form.button(`§0Random map\n§8Any of the ${MAP_IDS.length} arenas`, "textures/items/compass_item");
    else form.button(`§0${MAPS[id].name}${extra(id)}\n§8${MAPS[id].desc.slice(0, 40)}`, MAPS[id].icon);
  }
  const res = await showForm(player, form);
  if (!res || res.canceled || res.selection === undefined) return undefined;
  return ids[res.selection];
}

// ---------------------------------------------------------------------------
//  Duels
// ---------------------------------------------------------------------------
export async function duelMenu(player) {
  const s = session(player);
  const pending = pendingFor(player);
  const form = new ActionFormData()
    .title("§l§bDuels")
    .body(`§7Duel wins are worth §a1.2x§7 Elo. Active duels: §f${activeDuelCount()}`)
    .button("§0Ranked Queue\n§8Random opponent near your Elo", "textures/items/diamond_sword")
    .button("§0Challenge a Player\n§8Pick who, kit and map", "textures/items/name_tag")
    .button(`§0Pending Requests §8(${pending.length})\n§8Accept or deny`, "textures/items/paper");
  if (s.queueKit) form.button(`§cLeave Queue\n§8${getKit(s.queueKit)?.name}`, "textures/items/dye_powder_red");
  const res = await showForm(player, form);
  if (!res || res.canceled) return;
  if (res.selection === 0) {
    const kit = await pickKit(player, "§lRanked Queue", [...KITS, ...SPECIAL_KITS], (k) => (queueSize(k.id) > 0 ? ` §2(${queueSize(k.id)} queued)` : ""));
    if (kit) joinQueue(player, kit);
  } else if (res.selection === 1) {
    await challengeMenu(player);
  } else if (res.selection === 2) {
    await requestsMenu(player);
  } else if (res.selection === 3) {
    leaveQueue(player);
  }
}

export async function challengeMenu(player, target = undefined) {
  if (!target) {
    const others = world.getAllPlayers().filter((p) => p.id !== player.id);
    if (others.length === 0) return msg(player, "§cNobody else is online.");
    const form = new ActionFormData().title("§lChallenge").body("§7Who do you want to fight?");
    for (const o of others) {
      const t = tierOf(profileOf(o));
      form.button(`${tierBadge(t)} §0${o.name}\n§8${isBusy(o) ? "§cBusy" : "§2Available"} §8| ${profileOf(o).elo} Elo`);
    }
    const res = await showForm(player, form);
    if (!res || res.canceled || res.selection === undefined) return;
    target = others[res.selection];
  }
  const kit = await pickKit(player, `§lDuel ${target.name}`, [...KITS, ...SPECIAL_KITS]);
  if (!kit) return;
  const map = getKit(kit)?.rules.sumo ? "random" : await pickMap(player, "§lPick a map");
  if (!map) return;
  sendRequest(player, target, kit, map);
}

async function requestsMenu(player) {
  const pending = pendingFor(player);
  if (pending.length === 0) return msg(player, "§7No pending duel requests.");
  const form = new ActionFormData().title("§lDuel Requests");
  for (const r of pending) form.button(`§0${r.fromName}\n§8${getKit(r.kitId)?.name} | ${r.mapId === "random" ? "Random" : MAPS[r.mapId].name}`);
  const res = await showForm(player, form);
  if (!res || res.canceled || res.selection === undefined) return;
  const req = pending[res.selection];
  const confirm = new MessageFormData()
    .title(`§l${req.fromName}`)
    .body(`§f${req.fromName} §7wants a §f${getKit(req.kitId)?.name} §7duel.`)
    .button1("§aAccept")
    .button2("§cDeny");
  const c = await showForm(player, confirm);
  if (!c || c.canceled) return;
  if (c.selection === 0) acceptRequest(player, req.fromName);
  else denyRequest(player, req.fromName);
}

// ---------------------------------------------------------------------------
//  FFA
// ---------------------------------------------------------------------------
export async function ffaMenu(player) {
  const map = await pickMap(player, "§l§aFree For All", false, (id) => ` §2(${ffaCount(id)} playing)`);
  if (!map) return;
  const preferred = FFA_KITS.filter((k) => k.rules.preferMap === map);
  const rest = FFA_KITS.filter((k) => k.rules.preferMap !== map);
  const ordered = [...preferred, ...rest];
  const kit = await pickKit(player, `§l${MAPS[map].name} FFA`, [...ordered, ...publishedKitDefs()], (k) => (k.rules.preferMap === map ? " §2*" : ""));
  if (!kit) return;
  joinFfa(player, map, kit);
}

// ---------------------------------------------------------------------------
//  Profile & leaderboards
// ---------------------------------------------------------------------------
/** V2.7 profile line: best legit killstreak, milestones, recent streaks. */
export function killstreakLine(p) {
  const f = p?.feats;
  if (!f || typeof f !== "object" || !(f.best > 0)) return "§fKillstreaks §8none yet §7(legit FFA kills in one life)";
  const rec = recentText(p, 3);
  return `§fKillstreak best §6${f.best} §8| §fMilestones §e${totalMilestones(p)}${rec ? ` §8| §7recent ${rec}` : ""}`;
}

export function profileText(p) {
  const t = tierOf(p);
  const nt = nextTier(p.elo);
  const lines = [
    `§fTier: ${tierLabel(t)} ${profileBadge(p, t) !== tierBadge(t) ? profileBadge(p, t) : ""}`,
    `§fElo: §e${p.elo} §7(peak ${p.peak}) §8| §fRank: §e#${rankPosition(p)}`,
    !isPlaced(p)
      ? `§ePlacement: §f${p.kills}§7/${CONFIG.elo.placementKills} kills §8(tier shows after placement, rating starts at ${CONFIG.elo.start})`
      : nt
        ? `§7Next: ${nt.tier.color}${nt.tier.id} §7in §e${nt.needed} §7Elo`
        : "§6Top tier reached!",
    "",
    `§fKills §a${p.kills} §8| §fDeaths §c${p.deaths} §8| §fK/D §e${kd(p.kills, p.deaths)}`,
    `§fDuels §a${p.wins}W §c${p.losses}L §8| §fStreak §e${p.streak} §7(best ${p.bestStreak})`,
    // V2.7: legit FFA killstreaks (validated: no farmed / unrated / combat-log kills)
    killstreakLine(p),
    `§fPlaytime §b${playtimeText(p.id)}${p.combatLogs ? ` §8| §cCombat logs ${p.combatLogs}` : ""}`,
    `§fPractice §a${p.practice?.w ?? 0}W §c${p.practice?.l ?? 0}L §8| §fBoss kills §4${p.practice?.boss ?? 0}`,
    // V2.4: title, quests, flash
    `§fTitle ${titleTag(p, dynHolders()) || "§8none"} §8| §fQuests §e${questsOf(p).done.length}§7/${QUESTS.length} §8| §fFlash §d${equippedFlash(p)?.name ?? "§8none"}`,
    // V2.5: Water Clutch (separate rating) + parkour bests
    clutchProfileLine(p),
    ...[ogStatsLine(p.id)].filter(Boolean), // V2.8 OG NETHERITE event-only totals
    parkourTimesText(p).split("\n").slice(1).join(" §8| "),
    "",
    "§6Per-kit tiers:",
  ];
  const played = [...KITS, ...SPECIAL_KITS].filter((k) => p.kits[k.id]?.g > 0);
  if (played.length === 0) lines.push("§7  Play some rated fights!");
  for (const k of played) {
    const ks = p.kits[k.id];
    lines.push(`  ${tierBadge(kitTierOf(p, ks.e))} §f${k.name} §7- ${ks.e} §8(${ks.w}W/${ks.l}L, ${ks.k}K/${ks.d}D)`);
  }
  return lines.join("\n");
}

export async function profileMenu(player) {
  const p = profileOf(player);
  const form = new ActionFormData()
    .title(`§l${player.name}`)
    .body(profileText(p))
    .button("§0Top Elo\n§8Overall leaderboard", "textures/items/nether_star")
    .button("§0Top Kills", "textures/items/iron_sword")
    .button("§0Kit Leaderboards\n§8Best player per kit", "textures/items/book_enchanted")
    .button("§0Look up a player", "textures/items/name_tag")
    .button("§0Tier Ladder", "textures/items/emerald");
  const res = await showForm(player, form);
  if (!res || res.canceled) return;
  if (res.selection === 0) return listForm(player, "§lTop Elo", topByElo(), (q) => `${tierBadge(tierOf(q))} §f${q.name} §7- §e${q.elo}`);
  if (res.selection === 1) return listForm(player, "§lTop Kills", topByKills(), (q) => `§f${q.name} §7- §b${q.kills} kills §8(K/D ${kd(q.kills, q.deaths)})`);
  if (res.selection === 2) {
    const kit = await pickKit(player, "§lKit Leaderboard");
    if (!kit) return;
    return listForm(player, `§l${getKit(kit).name} Top`, topByKit(kit), (q) => `${tierBadge(kitTierOf(q, q.kits[kit].e))} §f${q.name} §7- §e${q.kits[kit].e}`);
  }
  if (res.selection === 3) {
    const others = world.getAllPlayers();
    const form2 = new ActionFormData().title("§lPlayers");
    for (const o of others) form2.button(`§0${o.name}`);
    const r2 = await showForm(player, form2);
    if (!r2 || r2.canceled || r2.selection === undefined) return;
    return showProfileOf(player, others[r2.selection].name);
  }
  if (res.selection === 4) return tierLadderForm(player);
}

export async function showProfileOf(viewer, name) {
  const p = findProfileByName(name);
  if (!p) return msg(viewer, `§cNo profile found for '${name}'.`);
  await showForm(viewer, new ActionFormData().title(`§l${p.name}`).body(profileText(p)).button("§0Close"));
}

async function listForm(player, titleText, list, fmt) {
  const body = list.length === 0 ? "§7Nobody here yet." : list.map((q, i) => `§7#${i + 1} ${fmt(q)}`).join("\n");
  await showForm(player, new ActionFormData().title(titleText).body(body).button("§0Close"));
}

export async function tierLadderForm(player) {
  const lines = TIERS.map((t) => `${t.color}§l${t.id}§r ${t.color}${t.title} §7- ${t.min}+ Elo`);
  lines.push(`§7Unranked - below ${TIERS[TIERS.length - 1].min}`, "", `§fNew players start at §e${CONFIG.elo.start} Elo§f and stay Unranked for §e${CONFIG.elo.placementKills} placement kills§f.`, "§fLT5 and above earn a title over your head and in chat.", `§fFFA kills: §a${CONFIG.elo.multipliers.ffa}x§f, duel wins: §a${CONFIG.elo.multipliers.duel}x§f.`, "§fDeaths cost a bit less than kills give.");
  await showForm(player, new ActionFormData().title("§lTier Ladder").body(lines.join("\n")).button("§0Close"));
}

// ---------------------------------------------------------------------------
//  Help & settings
// ---------------------------------------------------------------------------
export async function helpMenu(player) {
  const p = profileOf(player);
  const body = [
    "§6§lCommands",
    "§e/duel <player> [kit] [map] §7- challenge someone",
    "§e/accept [player] §7/ §e/deny §7- answer a challenge",
    "§e/queue <kit> §7- ranked queue (random opponent)",
    "§e/ffa [map] [kit] §7- join Free For All",
    "§e/spawn §7- back to spawn (forfeits duels)",
    "§e/afk §7- relax in the protected AFK garden (again to leave)",
    "§e/stats [player] §7/ §e/leaderboard [kit] §7/ §e/tiers",
    "§e/c <message> §7- chat with your tier tag",
    "§e/hud §7- show / hide your stats bar (top of the screen)",
    "§e/quest §7[start <id> | progress | cancel | hud] §7- quests",
    "§e/layout §7[done] §7- kit layout editor",
    "§e/wc §7[join | leave | train] §7- Water Clutch (separate rating)",
    "§e/wctrain §7[height] §7- Water Clutch training (never rated)",
    "§e/parkour §7[quit | times] §7- annex parkour",
    "",
    "§6§lV2.5 - the Annex §7(through the south gates of the lobby)",
    "§bWater Clutch: §7one water bucket, one drop. Place the water and land",
    "§7in it: §a+5 §7rating. Miss: §c-20§7. Training never changes it.",
    "§7Also: 3 parkour routes, a cosmetic showcase, the Sky Deck and secrets.",
    "",
    "§6§lV2.4",
    "§7Victory Flash: §fSNEAK§7 within 2 s after a legit kill.",
    "§7Quests, cosmetics, Mace/Spear variants, layouts: the §6Quests & Cosmetics§7 book.",
    "",
    "§6§lAttribute swapping",
    "§7Like Java: switch hotbar slot and hit within ~1 tick.",
    "§7The hit uses the §fdamage§7 of the item you came FROM,",
    "§7but the §fenchants/abilities§7 of the item you swapped TO",
    "§7(e.g. sword > Breach mace). Hold the first item long enough",
    "§7to charge it (sword 0.65s, axe 1s). Mis-timed swaps hit weaker.",
  ].join("\n");
  const form = new ActionFormData()
    .title("§lHelp & Settings")
    .body(body)
    .button(`§0Swap hints: ${p.settings.hints ? "§2ON" : "§4OFF"}\n§8Action-bar note when a swap lands`)
    .button(`§0Stats HUD: ${hudEnabled(player) ? "§2ON" : "§4OFF"}\n§8Rank, Elo, K/D at the top of the screen`)
    .button("§0Tier Ladder")
    .button(`§0Quest tracker: ${questHudOn(p) ? "§2ON" : "§4OFF"}\n§8Active quest, top right of the screen`)
    .button("§0Close");
  const res = await showForm(player, form);
  if (!res || res.canceled) return;
  if (res.selection === 0) {
    p.settings.hints = !p.settings.hints;
    save(p);
    msg(player, `§7Attribute swap hints ${p.settings.hints ? "§aenabled" : "§cdisabled"}§7.`);
  } else if (res.selection === 1) {
    const on = toggleHud(player);
    msg(player, `§7Stats HUD ${on ? "§aon" : "§coff"}§7. (Also: /hud or the spyglass in your hotbar.)`);
  } else if (res.selection === 2) await tierLadderForm(player);
  else if (res.selection === 3) {
    const on = toggleQuestHud(player);
    msg(player, `§7Quest tracker ${on ? "§aon" : "§coff"}§7.`);
  }
}

// ---------------------------------------------------------------------------
//  Practice (vs AI)
// ---------------------------------------------------------------------------
const GEAR_LABEL = { default: "Default gear", iron: "Iron", diamond: "Diamond", netherite: "Netherite" };
const GEAR_ICON = { default: "textures/items/chainmail_chestplate", iron: "textures/items/iron_chestplate", diamond: "textures/items/diamond_chestplate", netherite: "textures/items/netherite_chestplate" };

export async function practiceMenu(player) {
  if (!settings().practiceEnabled) return msg(player, "§cPractice is currently disabled by an admin.");
  const s = session(player);
  if (s.mode !== "lobby" && s.mode !== "practice") return msg(player, "§cLeave your current game first (§e/spawn§c).");
  const run = runOf(player);
  const pr = practiceStats(profileOf(player));
  // 1) opponent
  const types = BOT_TYPE_IDS.map((id) => BOT_TYPES[id]);
  const form = new ActionFormData()
    .title("§l§dPractice vs AI")
    .body(
      [
        "§7Train against AI opponents in a private pit.",
        "§aPractice never changes your Elo or tier.",
        `§7Your record: §a${pr.w}W §c${pr.l}L §8| §4Boss kills ${pr.boss}`,
        `§7Free pits: §f${practiceSlotsFree()}`,
        "§8AI opponents are scripted mobs, not real players.",
      ].join("\n")
    );
  for (const t of types) form.button(`${t.id === "boss" ? "§4" : "§0"}${t.name}\n§8${t.desc.slice(0, 40)}`, t.icon);
  if (run) form.button("§cStop practising\n§8Back to spawn", "textures/items/dye_powder_red");
  const r1 = await showForm(player, form);
  if (!r1 || r1.canceled || r1.selection === undefined) return;
  if (run && r1.selection === types.length) return leavePractice(player.id, true);
  const type = types[r1.selection];
  if (!type) return;

  // 2) difficulty
  const def = settings().practiceDifficulty;
  const f2 = new ActionFormData().title(`§l${type.name}`).body("§7Pick a difficulty. Higher = more damage, faster attacks, more heals and totems.");
  for (const id of DIFFICULTY_IDS) {
    const d = DIFFICULTIES[id];
    const hp = type.health[id];
    const best = pr.best?.[`${type.id}_${id}`];
    f2.button(`${d.color}§l${d.name}${id === def ? " §r§8(default)" : ""}\n§8${hp} HP, ${d.damage} dmg${type.id === "boss" ? `, ${d.totems} totems` : ""}${best ? ` | best ${best}s` : ""}`);
  }
  const r2 = await showForm(player, f2);
  if (!r2 || r2.canceled || r2.selection === undefined) return;
  const diffId = DIFFICULTY_IDS[r2.selection];

  // 3) your kit
  const recommended = getKit(type.kit);
  const f3 = new ActionFormData()
    .title("§lYour kit")
    .body(`§7Recommended: §f${recommended?.name ?? type.kit}`)
    .button(`§2Recommended: ${recommended?.name ?? type.kit}\n§8Balanced for this opponent`, recommended?.icon)
    .button("§0Choose another kit...", "textures/items/book_enchanted");
  const r3 = await showForm(player, f3);
  if (!r3 || r3.canceled || r3.selection === undefined) return;
  let kitId = type.kit;
  if (r3.selection === 1) {
    const k = await pickKit(player, "§lPractice kit", [...KITS, ...SPECIAL_KITS].filter((k) => !k.rules.sumo && !k.rules.boxing));
    if (!k) return;
    kitId = k;
  }

  // 4) opponent gear
  const f4 = new ActionFormData().title("§lOpponent gear").body("§7What should your opponent wear?");
  for (const g of GEAR_PRESETS) f4.button(`§0${GEAR_LABEL[g]}${g === "default" ? `\n§8${type.name}'s own gear` : ""}`, GEAR_ICON[g]);
  const r4 = await showForm(player, f4);
  if (!r4 || r4.canceled || r4.selection === undefined) return;
  const gear = GEAR_PRESETS[r4.selection];
  await startPractice(player, { typeId: type.id, diffId, kitId, gear });
}
