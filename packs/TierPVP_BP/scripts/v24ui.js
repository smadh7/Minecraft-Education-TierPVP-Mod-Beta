// =============================================================================
//  V2.4 lobby menus: the "Quests & Cosmetics" book (hub).
//  V2.4.1 layout (every page has a Back button; nothing here works mid-fight):
//    Quests
//    Cosmetics -> Titles / Victory Flashes / Companions (+ what is equipped)
//    Kit Variants -> Mace Variant / Spear Variant
//    Kit Layouts (select item -> select slot -> confirm, or drag & drop)
//    Help & Settings
// =============================================================================
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { system } from "@minecraft/server";
import { session } from "./state.js";
import { profileOf, save } from "./data.js";
import { showForm, msg, sound } from "./util.js";
import { KITS, getKit } from "./kits.js";
import { QUESTS, LINES, questStatus, questName, questDesc, objectiveLine, questFraction, questsOf, questById, questEloLabel, questEloState } from "./questlogic.js";
import { startQuestFor, cancelQuestFor, questHudOn, setQuestHud } from "./quests.js";
import { TITLES, TITLE_IDS, FLASHES, FLASH_IDS, COMPANIONS, COMPANION_IDS, roleTitleHeld, hasTitle, hasFlash, hasCompanion, cosOf, equipTitle, equipFlash, equipCompanion, shownTitle, equippedFlash, equippedCompanion } from "./cosmetics.js";
import { TRAILS, TRAIL_IDS, CELEBRATIONS, CELEBRATION_IDS, hasTrail, hasCelebration, equipTrail, equipCelebration, equippedTrail, equippedCelebration } from "./cosmetics.js";
import { DIFFICULTY } from "./questlogic.js";
import { refreshCompanion } from "./companion.js";
import { dynHolders } from "./titlefx.js";
import { previewFlash, watchesFlashes } from "./flash.js";
import { fxIntensity, nextIntensity, skipAllowed } from "./flashfx.js";
import { MACE_VARIANTS, MACE_VARIANT_IDS, SPEAR_VARIANTS, maceVariantOf, spearVariantOf, hasVariants, variantOf, variantsFor, variantName, variantField, MAX_SLOT } from "./loadout.js";
import { editorItems, defaultSlotsOf, offhandSlotsOf, layoutOf, storeLayout, moveItem, slotLabel, startInventoryEdit } from "./layout.js";
import { resolveSlots, OFFHAND_SLOT } from "./loadout.js";
import { updateNameTag } from "./lobby.js";
import { CAPES, hasCape, capeOn, setCapeOn, applyCape } from "./cape.js";

const BACK = "§0« Back";
const ICON = {
  quests: "textures/items/book_writable",
  titles: "textures/items/name_tag",
  flashes: "textures/items/nether_star",
  mace: "textures/items/mace",
  spear: "textures/items/spear/diamond_spear",
  cosmetics: "textures/items/dye_powder_pink",
  variants: "textures/items/elytra",
  companion: "textures/items/slimeball",
  trail: "textures/items/blaze_powder",
  celebration: "textures/items/fireworks",
  layout: "textures/blocks/chest_front",
  help: "textures/items/book_written",
  done: "textures/items/emerald",
  active: "textures/items/clock_item",
  available: "textures/items/paper",
  locked: "textures/blocks/barrier",
  hidden: "textures/blocks/barrier",
  auto: "textures/items/compass_item",
};

const bar = (f, n = 10) => {
  const k = Math.round(Math.max(0, Math.min(1, f)) * n);
  return `§a${"|".repeat(k)}§8${"|".repeat(n - k)}`;
};

function inLobby(player) {
  const s = session(player);
  if (s.mode !== "lobby") {
    msg(player, "§cOpen this in the lobby (§e/spawn§c).");
    return false;
  }
  return true;
}

// -----------------------------------------------------------------------------
//  Hub
// -----------------------------------------------------------------------------
/** @param {() => any} [helpMenu] the existing Help & Settings menu */
export async function v24Menu(player, helpMenu = undefined) {
  for (;;) {
    const p = profileOf(player);
    const q = questsOf(p);
    const active = q.active ? questById(q.active) : undefined;
    const form = new ActionFormData()
      .title("§l§6Quests & Cosmetics")
      .body(
        [
          `§7Active quest: ${active ? `§e${active.name}` : "§8none"}`,
          equippedLine(p),
          `§7Mace: §f${MACE_VARIANTS[maceVariantOf(p)].name}§7  Spear: §f${SPEAR_VARIANTS[spearVariantOf(p)].name}`,
        ].join("\n"),
      )
      .button(`§0Quests\n§8${q.done.length}/${QUESTS.length} done`, ICON.quests)
      .button("§0Cosmetics\n§8Titles, flashes, trails & more", ICON.cosmetics)
      .button("§0Kit Variants\n§8Mace + Spear elytra", ICON.variants)
      .button("§0Kit Layouts\n§8Move your kit items", ICON.layout)
      .button("§0Help & Settings", ICON.help);
    const res = await showForm(player, form);
    if (!res || res.canceled || res.selection === undefined) return;
    let r = "";
    if (res.selection === 0) await questMenu(player);
    else if (res.selection === 1) r = await cosmeticsMenu(player);
    else if (res.selection === 2) await variantsMenu(player);
    else if (res.selection === 3) r = await layoutsMenu(player);
    else if (res.selection === 4) return helpMenu?.();
    // A flash preview or the drag & drop editor is running: don't cover it with the hub.
    if (r === "preview" || r === "editor") return;
    if ((session(player).flashUntil ?? 0) > system.currentTick) return;
  }
}

/** "Title: X  Flash: Y  Companion: Z" (what is equipped). */
function equippedLine(p) {
  const t = shownTitle(p, dynHolders());
  const f = equippedFlash(p);
  const c = equippedCompanion(p);
  return `§7Title: ${t ? `${t.color}${t.name}` : "§8none"}§r  §7Flash: ${f ? `§d${f.name}` : "§8none"}§r  §7Companion: ${c ? `§6${c.name}` : "§8none"}`;
}

// -----------------------------------------------------------------------------
//  Cosmetics (V2.4.1 tab: titles, flashes, companions in one place)
// -----------------------------------------------------------------------------
/** @returns {Promise<string>} "preview" when a flash preview started */
export async function cosmeticsMenu(player) {
  for (;;) {
    const p = profileOf(player);
    const dyn = dynHolders();
    const c = cosOf(p);
    const nTitles = TITLE_IDS.filter((id) => hasTitle(p, id, dyn)).length;
    const nFlashes = FLASH_IDS.filter((id) => hasFlash(p, id)).length;
    const nComp = COMPANION_IDS.filter((id) => hasCompanion(p, id)).length;
    const form = new ActionFormData()
      .title("§l§dCosmetics")
      .body([equippedLine(p), "§8Cosmetics never change combat: no stats, no advantage."].join("\n"))
      .button(`§0Titles\n§8${nTitles} available`, ICON.titles)
      .button(`§0Victory Flashes\n§8${nFlashes}/${FLASH_IDS.length} unlocked`, ICON.flashes)
      .button(`§0Companions\n§8${nComp}/${COMPANION_IDS.length} unlocked${c.companion ? " - 1 out" : ""}`, ICON.companion)
      .button(`§0Trails & Celebrations\n§8${TRAIL_IDS.filter((id) => hasTrail(p, id)).length + CELEBRATION_IDS.filter((id) => hasCelebration(p, id)).length}/${TRAIL_IDS.length + CELEBRATION_IDS.length} unlocked`, ICON.trail)
      .button(`§0Cape\n§8${hasCape(p) ? (capeOn(p) ? "ON (lobby + AFK)" : "OFF") : `Locked - ${CAPES.piccolo.how}`.slice(0, 40)}`, ICON.trail)
      .button(BACK);
    const res = await showForm(player, form);
    if (!res || res.canceled || res.selection === undefined || res.selection > 4) return "";
    if (res.selection === 4) {
      // V2.12 cape toggle (owners only); saved at once, shown / hidden at once.
      if (!hasCape(p)) {
        msg(player, `§cLocked. §7${CAPES.piccolo.how}`);
        continue;
      }
      setCapeOn(p, !capeOn(p));
      save(p);
      applyCape(player, p);
      msg(player, capeOn(p) ? "§fCAPE §aON §7(lobby + AFK garden; it swishes when you stand still)" : "§fCAPE §cOFF");
      continue;
    }
    if (res.selection === 0) await titlesMenu(player);
    else if (res.selection === 1) {
      if ((await flashesMenu(player)) === "preview") return "preview";
    } else if (res.selection === 2) await companionsMenu(player);
    else if (res.selection === 3) await fxMenu(player);
  }
}

// -----------------------------------------------------------------------------
//  Quests
// -----------------------------------------------------------------------------
const STATUS_TXT = { done: "§2DONE", active: "§6ACTIVE", available: "§1AVAILABLE", locked: "§8LOCKED", hidden: "§8???", auto: "§3AUTO" };

export async function questMenu(player) {
  for (;;) {
    const p = profileOf(player);
    const form = new ActionFormData().title("§l§6Quest Book").body("§7Pick a quest to see its objectives. One quest is active at a time; progress is kept when you switch.\n§8Secret quests only count when you find them.");
    const list = QUESTS; // secret quests are listed as REDACTED until done
    for (const d of list) {
      const st = questStatus(p, d);
      const line = LINES[d.line];
      const diff = d.diff && DIFFICULTY[d.diff] ? ` ${DIFFICULTY[d.diff].color}${DIFFICULTY[d.diff].name}§r§8` : "";
      form.button(`§0${questName(p, d)} ${STATUS_TXT[st]}\n§8${d.secret && st !== "done" ? "REDACTED" : `${line.name.slice(0, 22)}${diff} ${bar(questFraction(p, d), 8)} §2${questEloLabel(d)}`}`, ICON[st]);
    }
    form.button(BACK);
    const res = await showForm(player, form);
    if (!res || res.canceled || res.selection === undefined || res.selection >= list.length) return;
    await questDetail(player, list[res.selection]);
  }
}

async function questDetail(player, def) {
  const p = profileOf(player);
  const st = questStatus(p, def);
  const line = LINES[def.line];
  const secret = def.secret && st !== "done";
  const rewards = [
    ...(def.rewards.titles ?? []).map((t) => `§7Title: ${TITLES[t].color}${TITLES[t].name}`),
    ...(def.rewards.flashes ?? []).map((f) => `§7Flash: §d${FLASHES[f].name}`),
    ...(def.rewards.companions ?? []).map((c) => `§7Companion: §6${COMPANIONS[c].name}`),
    ...(def.rewards.trails ?? []).map((t) => `§7Trail: §b${TRAILS[t].name}`),
    ...(def.rewards.celebrations ?? []).map((c) => `§7Celebration: §e${CELEBRATIONS[c].name}`),
    ...(def.rewards.capes ?? []).map((c) => `§7Cosmetic: §a${CAPES[c]?.name ?? c}`),
  ];
  // V2.13 quest Elo (one-time; paid once, after the quest is really completed)
  const eloSt = questEloState(p, def);
  if (questEloLabel(def)) rewards.unshift(`§7Elo: §a${questEloLabel(def)} ${{ paid: "§2(received)", due: "§e(added when your placement ends)", none: "§8(completed before quest Elo existed)", open: "§8(once)" }[eloSt]}`);
  const diff = def.diff && DIFFICULTY[def.diff] ? `${DIFFICULTY[def.diff].color}${DIFFICULTY[def.diff].name}§r` : "";
  const body = [
    `${line.color}§l${line.name}`,
    line.blurb && !secret ? `§8${line.blurb}` : "",
    "",
    `§f${questName(p, def)} ${STATUS_TXT[st]}${diff && !secret ? ` §8- ${diff}` : ""}`,
    `§7${questDesc(p, def)}`,
    "",
    "§6Objectives",
    ...(secret ? ["§8REDACTED"] : def.objectives.map((o) => `§8- §7${objectiveLine(p, def, o)}`)),
    "",
    "§6Rewards",
    ...(secret ? ["§8REDACTED"] : rewards),
    st === "auto" ? "\n§3Tracks itself: no need to start it (your active quest stays)." : "",
    def.requires?.length && st === "locked" ? `\n§cRequires: ${def.requires.map((r) => questById(r)?.name ?? r).join(", ")}` : "",
    "",
    "§8Only legit kills count: rated, not farmed, and the same victim at most once every 2 minutes.",
  ]
    .filter((l) => l !== undefined)
    .join("\n");
  const form = new ActionFormData().title(`§l${questName(p, def)}`).body(body);
  const acts = [];
  if (st === "available") {
    form.button("§2Start quest");
    acts.push("start");
  }
  if (st === "active") {
    form.button("§4Stop quest §8(progress kept)");
    acts.push("stop");
  }
  form.button(BACK);
  const res = await showForm(player, form);
  if (!res || res.canceled || res.selection === undefined) return;
  const a = acts[res.selection];
  if (a === "start") startQuestFor(player, def.id);
  else if (a === "stop") cancelQuestFor(player);
}

// -----------------------------------------------------------------------------
//  Titles
// -----------------------------------------------------------------------------
/**
 * V2.4.1 Titles page: grouped by kind, one equipped title at a time.
 *   ROLE: ADMIN (real admins only; equipping it changes no permissions)
 *   LIVE: #1/#2/#3 - held only while you hold the spot
 *   PERMANENT: quests, achievements, FORMER GOD - kept forever
 *   LOCKED: with how to get them
 */
export async function titlesMenu(player) {
  for (;;) {
    const p = profileOf(player);
    const dyn = dynHolders();
    const cur = cosOf(p).title;
    const curDef = cur && hasTitle(p, cur, dyn) ? TITLES[cur] : undefined;
    const ids = titleOrder(p, dyn);
    const form = new ActionFormData()
      .title("§l§6Titles")
      .body(
        [
          `§7Equipped: ${curDef ? `${curDef.color}${curDef.name}` : "§8none"}`,
          "§7One title at a time. It shows under your name tag (ADMIN shows in front of it).",
          "§8LIVE = only while you hold that leaderboard spot.  PERMANENT = yours forever.",
        ].join("\n"),
      );
    form.button(`§0No title${!curDef ? " §2(equipped)" : ""}\n§8Unequip your title`);
    for (const id of ids) {
      const t = TITLES[id];
      const have = hasTitle(p, id, dyn);
      const hidden = t.cat === "secret" && !have;
      const kind = t.role ? "ROLE" : t.dynamic ? "LIVE" : "PERMANENT";
      const state = cur === id && have ? "§2EQUIPPED" : have ? `§1${kind} - tap to equip` : `§8LOCKED - ${hidden ? "REDACTED" : t.how}`;
      form.button(`${have ? t.color : "§8"}${hidden ? "REDACTED" : t.name}§r\n${state.slice(0, 52)}`, have ? ICON.titles : ICON.locked);
    }
    form.button(BACK);
    const res = await showForm(player, form);
    if (!res || res.canceled || res.selection === undefined || res.selection > ids.length) return;
    const id = res.selection === 0 ? "" : ids[res.selection - 1];
    const r = setTitle(player, p, id, dyn);
    if (r === "locked") msg(player, `§cLocked. §7${TITLES[id].cat === "secret" ? "REDACTED" : TITLES[id].how}`);
  }
}

/**
 * Titles in menu order: role (ADMIN / DEV: only listed for holders of that role),
 * live, unlocked permanent, then locked.
 */
export function titleOrder(p, dyn = {}) {
  const ids = TITLE_IDS.filter((id) => !TITLES[id].role || roleTitleHeld(TITLES[id].role, p?.name, p?.id));
  const rank = (id) => {
    const t = TITLES[id];
    if (t.role) return 0;
    if (t.dynamic) return 1;
    return hasTitle(p, id, dyn) ? 2 : 3;
  };
  return ids.map((id, i) => ({ id, i })).sort((a, b) => rank(a.id) - rank(b.id) || a.i - b.i).map((x) => x.id);
}

/**
 * Equip / unequip a title ("" = none). Tapping the equipped title takes it off.
 * @returns {"equipped"|"removed"|"locked"}
 */
export function setTitle(player, p, id, dyn = dynHolders()) {
  const take = id && cosOf(p).title === id && hasTitle(p, id, dyn) ? "" : id;
  if (!equipTitle(p, take, dyn)) return "locked";
  save(p);
  try {
    updateNameTag(player);
  } catch {}
  msg(player, take ? `§7Title equipped: ${TITLES[take].color}${TITLES[take].name}` : "§7Title removed.");
  sound(player, "random.orb", 1.3);
  return take ? "equipped" : "removed";
}

// -----------------------------------------------------------------------------
//  Companions (V2.4.1)
// -----------------------------------------------------------------------------
export async function companionsMenu(player) {
  for (;;) {
    const p = profileOf(player);
    const cur = cosOf(p).companion;
    const form = new ActionFormData()
      .title("§l§6Companions")
      .body("§7A companion follows you around the §flobby§7 and AFK garden only. It never enters a fight, can't be hit and gives no advantage.");
    form.button(`§0None${!cur ? " §2(equipped)" : ""}`);
    for (const id of COMPANION_IDS) {
      const c = COMPANIONS[id];
      const have = hasCompanion(p, id);
      form.button(`${have ? "§6" : "§8"}${c.name}§r${cur === id && have ? " §2(out)" : ""}\n§8${have ? c.desc.slice(0, 48) : `LOCKED - ${c.how}`.slice(0, 52)}`, have ? ICON.companion : ICON.locked);
    }
    form.button(BACK);
    const res = await showForm(player, form);
    if (!res || res.canceled || res.selection === undefined || res.selection > COMPANION_IDS.length) return;
    const id = res.selection === 0 ? "" : COMPANION_IDS[res.selection - 1];
    if (equipCompanion(p, id === cur ? "" : id)) {
      save(p);
      refreshCompanion(player);
      const now2 = cosOf(p).companion;
      msg(player, now2 ? `§7Companion: §6${COMPANIONS[now2].name}§7 is following you.` : "§7Companion put away.");
      sound(player, "random.orb", 1.2);
    } else msg(player, `§cLocked. §7${COMPANIONS[id].how}`);
  }
}

// -----------------------------------------------------------------------------
//  Trails & Celebrations (V2.7)
// -----------------------------------------------------------------------------
export async function fxMenu(player) {
  for (;;) {
    const p = profileOf(player);
    const t = equippedTrail(p);
    const c = equippedCelebration(p);
    const form = new ActionFormData()
      .title("§l§bTrails & Celebrations")
      .body(
        [
          `§7Trail: ${t ? `§b${t.name}` : "§8none"}§r  §7Celebration: ${c ? `§e${c.name}` : "§8none"}`,
          "§7A §ftrail§7 follows your steps in the §flobby§7 and AFK garden only (never in a fight).",
          "§7A §fcelebration§7 plays when you win a duel by finishing the fight, and on 10+ killstreaks.",
          "§8Both are purely cosmetic: no stats, no advantage.",
        ].join("\n"),
      );
    const rows = [];
    form.button(`§0No trail${!t ? " §2(equipped)" : ""}`);
    rows.push({ kind: "trail", id: "" });
    for (const id of TRAIL_IDS) {
      const d = TRAILS[id];
      const have = hasTrail(p, id);
      form.button(`${have ? "§3" : "§8"}${d.name}§r${t?.id === id ? " §2(equipped)" : ""}\n§8${(have ? d.desc : `LOCKED - ${d.how}`).slice(0, 48)}`, have ? ICON.trail : ICON.locked);
      rows.push({ kind: "trail", id });
    }
    form.button(`§0No celebration${!c ? " §2(equipped)" : ""}`);
    rows.push({ kind: "celebration", id: "" });
    for (const id of CELEBRATION_IDS) {
      const d = CELEBRATIONS[id];
      const have = hasCelebration(p, id);
      form.button(`${have ? "§6" : "§8"}${d.name}§r${c?.id === id ? " §2(equipped)" : ""}\n§8${(have ? d.desc : `LOCKED - ${d.how}`).slice(0, 48)}`, have ? ICON.celebration : ICON.locked);
      rows.push({ kind: "celebration", id });
    }
    form.button(BACK);
    const res = await showForm(player, form);
    if (!res || res.canceled || res.selection === undefined || res.selection >= rows.length) return;
    const row = rows[res.selection];
    if (row.kind === "trail") {
      const id = row.id && t?.id === row.id ? "" : row.id;
      if (!equipTrail(p, id)) {
        msg(player, `§cLocked. §7${TRAILS[row.id].how}`);
        continue;
      }
      save(p);
      msg(player, id ? `§7Trail equipped: §b${TRAILS[id].name}` : "§7Trail removed.");
    } else {
      const id = row.id && c?.id === row.id ? "" : row.id;
      if (!equipCelebration(p, id)) {
        msg(player, `§cLocked. §7${CELEBRATIONS[row.id].how}`);
        continue;
      }
      save(p);
      msg(player, id ? `§7Celebration equipped: §e${CELEBRATIONS[id].name}` : "§7Celebration removed.");
    }
    sound(player, "random.orb", 1.2);
  }
}

// -----------------------------------------------------------------------------
//  Victory Flashes
// -----------------------------------------------------------------------------
/** @returns {Promise<string|undefined>} "preview" when a preview started */
export async function flashesMenu(player) {
  for (;;) {
    const p = profileOf(player);
    const cur = cosOf(p).flash;
    const form = new ActionFormData()
      .title("§l§dVictory Flashes")
      .body(
        [
          "§7After a §flegit kill§7 in FFA or Duels, §fVICTORY FLASH AVAILABLE§7 appears at the bottom of your screen: press §fSNEAK§7 before the countdown ends.",
          "§7Purely cosmetic: you are frozen and untouchable while it plays (max 4.5 s) and can't hit anyone.",
          "§8Your victim watches it from the scene unless they turned that off below.",
          "§8ALLOW SKIPPING VICTORY FLASHES (below): when ON, after ~1 s you can press §7JUMP§8 or §7SNEAK§8 (or §7/tpvp:skip§8) to skip YOUR view only. When OFF you always watch the whole flash. Cutscenes are never skippable.",
        ].join("\n"),
      );
    form.button(`§0None${!cur ? " §2(equipped)" : ""}`);
    for (const id of FLASH_IDS) {
      const f = FLASHES[id];
      const have = hasFlash(p, id);
      const hidden = id === "button" && !have;
      form.button(`${have ? "§5" : "§8"}${hidden ? "REDACTED" : f.name}§r${cur === id && have ? " §2(equipped)" : ""}\n§8${have ? f.desc.slice(0, 40) : hidden ? "REDACTED" : f.how.slice(0, 40)}`, have ? ICON.flashes : ICON.locked);
    }
    form.button(`§0Watch flashes as victim: ${watchesFlashes(p) ? "§2ON" : "§4OFF"}`);
    const fx = fxIntensity(p);
    form.button(`§0Screen effects: ${fx === "full" ? "§5FULL" : fx === "soft" ? "§1SOFT" : "§4OFF"}\n§8${fx === "full" ? "anime frames + impact frames" : fx === "soft" ? "gentle frames, no impact frames" : "camera only, no overlay"}`);
    const sk = skipAllowed(p);
    form.button(`§0ALLOW SKIPPING VICTORY FLASHES: ${sk ? "§2ON" : "§4OFF"}\n§8${sk ? "JUMP/SNEAK skips your view after ~1 s" : "you always watch the whole flash"}`);
    form.button(BACK);
    const res = await showForm(player, form);
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection === FLASH_IDS.length + 1) {
      p.settings = { ...(p.settings ?? { hints: true }), watchFlashes: !watchesFlashes(p) };
      save(p);
      continue;
    }
    if (res.selection === FLASH_IDS.length + 2) {
      // V2.10: intensity of YOUR screen effects (as killer and as victim). Absent = full.
      p.settings = { ...(p.settings ?? { hints: true }), flashFx: nextIntensity(fxIntensity(p)) };
      save(p);
      continue;
    }
    if (res.selection === FLASH_IDS.length + 3) {
      // V2.11: per player, only YOUR view; separate from the screen-effect intensity. Absent = ON.
      p.settings = { ...(p.settings ?? { hints: true }), flashSkip: !skipAllowed(p) };
      save(p);
      continue;
    }
    if (res.selection > FLASH_IDS.length) return;
    if (res.selection === 0) {
      equipFlash(p, "");
      save(p);
      msg(player, "§7Victory Flash removed.");
      continue;
    }
    const id = FLASH_IDS[res.selection - 1];
    const r = await flashDetail(player, id);
    if (r === "preview") return "preview";
  }
}

async function flashDetail(player, id) {
  const p = profileOf(player);
  const f = FLASHES[id];
  const have = hasFlash(p, id);
  const hidden = id === "button" && !have;
  const form = new ActionFormData()
    .title(`§l§d${hidden ? "REDACTED" : f.name}`)
    .body([`§7${hidden ? "REDACTED" : f.desc}`, `§8Length: ${(f.ticks / 20).toFixed(1)} s`, have ? "§aUnlocked" : `§cLocked §7- ${hidden ? "REDACTED" : f.how}`].join("\n"));
  const acts = [];
  if (have) {
    form.button(cosOf(p).flash === id ? "§2Equipped" : "§0Equip");
    acts.push("equip");
  }
  if (!hidden) {
    form.button("§0Preview §8(lobby, with a stand-in)");
    acts.push("preview");
  }
  form.button(BACK);
  const res = await showForm(player, form);
  if (!res || res.canceled || res.selection === undefined) return "";
  const a = acts[res.selection];
  if (a === "equip") {
    if (equipFlash(p, id)) {
      save(p);
      msg(player, `§7Victory Flash equipped: §d${f.name}§7. SNEAK when the prompt appears after a legit kill.`);
      sound(player, "random.orb", 1.3);
    }
    return "equip";
  }
  if (a === "preview") {
    if (!inLobby(player)) return "";
    previewFlash(player, id);
    return "preview";
  }
  return "";
}

// -----------------------------------------------------------------------------
//  Kit variants (Mace V2.4, Spear V2.4.1 - one shared picker)
// -----------------------------------------------------------------------------
export async function variantsMenu(player) {
  for (;;) {
    const p = profileOf(player);
    const form = new ActionFormData()
      .title("§l§6Kit Variants")
      .body("§7Elytra variants for the kits that have them. Each kit remembers its own choice (and its own layout per variant).")
      .button(`§0Mace Variant\n§8${MACE_VARIANTS[maceVariantOf(p)].name}`, ICON.mace)
      .button(`§0Spear Variant\n§8${SPEAR_VARIANTS[spearVariantOf(p)].name}`, ICON.spear)
      .button(BACK);
    const res = await showForm(player, form);
    if (!res || res.canceled || res.selection === undefined || res.selection > 1) return;
    await pickKitVariant(player, res.selection === 0 ? "mace" : "spear", true);
  }
}

/**
 * Pick the Mace variant (also shown when choosing the Mace kit).
 * @returns {Promise<boolean>} false = cancelled
 */
export async function pickMaceVariant(player, fromLobby = false) {
  return pickKitVariant(player, "mace", fromLobby);
}

/**
 * Pick a kit's variant (shown when choosing the Mace / Spear kit, and in the
 * Kit Variants page). Saved on the profile (profile.mace / profile.spear).
 * @param {string} kitId "mace" | "spear" (or any kit with variants)
 * @returns {Promise<boolean>} false = cancelled
 */
export async function pickKitVariant(player, kitId, fromLobby = false) {
  const kit = getKit(kitId);
  const table = variantsFor(kit);
  const field = variantField(kit);
  if (!kit || !table || !field) return true;
  const p = profileOf(player);
  const cur = variantOf(p, kit);
  const ids = Object.keys(table);
  const body =
    field === "mace"
      ? "§7All variants: enchanted diamond armour, the same maces and abilities."
      : "§7All variants: the same spears, enchantments and abilities. The Spear never gets a mace.";
  const form = new ActionFormData().title(`§l§6${kit.name} Variant`).body(`${body}\n§8Saved for you; change it any time: book > Kit Variants.`);
  for (const id of ids) {
    const v = table[id];
    form.button(`§0${v.name}${id === cur ? " §2(current)" : ""}\n§8${v.desc.slice(0, 44)}`, v.icon);
  }
  form.button(BACK);
  const res = await showForm(player, form);
  if (!res || res.canceled || res.selection === undefined || res.selection >= ids.length) return false;
  const id = ids[res.selection];
  if (p[field] !== id) {
    p[field] = id;
    save(p);
  }
  if (fromLobby) msg(player, `§7${kit.name} variant: §f${table[id].name}§7. Used the next time you get the ${kit.name} kit.`);
  return true;
}

// -----------------------------------------------------------------------------
//  Kit layouts
// -----------------------------------------------------------------------------
/** @returns {Promise<string>} "editor" when the drag & drop editor started */
export async function layoutsMenu(player) {
  if (!inLobby(player)) return "";
  for (;;) {
    const p = profileOf(player);
    const form = new ActionFormData()
      .title("§l§6Kit Layouts")
      .body("§7Choose a kit. Your layout is used every time you get that kit (also after deaths and kill refills).\n§8Mace / Spear: one layout per variant. Armour, offhand and event items never move.");
    const kits = KITS.filter((k) => k.items?.length);
    for (const k of kits) {
      const v = variantOf(p, k);
      const custom = hasVariants(k) ? Object.keys(variantsFor(k) ?? {}).filter((id) => !!layoutOf(p, k.id, id)).length : layoutOf(p, k.id, undefined) ? 1 : 0;
      form.button(`§0${k.name}${custom ? ` §2(custom${hasVariants(k) ? ` x${custom}` : ""})` : ""}${v ? ` §8${variantName(k, v)}` : ""}`, k.icon);
    }
    form.button(BACK);
    const res = await showForm(player, form);
    if (!res || res.canceled || res.selection === undefined || res.selection >= kits.length) return "";
    const k = kits[res.selection];
    let variant;
    if (hasVariants(k)) {
      variant = await pickLayoutVariant(player, k);
      if (!variant) continue;
    }
    const r = await kitLayoutMenu(player, k.id, variant);
    if (r === "editor") return "editor";
  }
}

/** Which variant's layout to edit (each has its own). @returns {Promise<string|undefined>} */
async function pickLayoutVariant(player, kit) {
  const p = profileOf(player);
  const table = variantsFor(kit) ?? {};
  const ids = Object.keys(table);
  const cur = variantOf(p, kit);
  const form = new ActionFormData().title(`§l${kit.name} Layouts`).body("§7Each variant has its own layout (their items differ). Pick the one to edit.");
  for (const id of ids) form.button(`§0${table[id].name}${id === cur ? " §1(you use this)" : ""}\n§8${layoutOf(p, kit.id, id) ? "§2custom layout" : "default layout"}`, table[id].icon);
  form.button(BACK);
  const res = await showForm(player, form);
  if (!res || res.canceled || res.selection === undefined || res.selection >= ids.length) return undefined;
  return ids[res.selection];
}

/** Current layout as text: "1 Sword  2 Mace ..." for the hotbar + count of the rest. */
export function layoutSummary(items, slots) {
  const bySlot = new Map();
  for (const it of items) bySlot.set(slots.get(it.from) ?? it.from, it.name);
  const hot = [];
  for (let i = 0; i < 9; i++) if (bySlot.has(i)) hot.push(`§f${i + 1}§7 ${String(bySlot.get(i)).slice(0, 14)}`);
  const inv = [...bySlot.keys()].filter((k) => k >= 9 && k !== OFFHAND_SLOT).length;
  const off = bySlot.has(OFFHAND_SLOT) ? `\n§7Offhand: §f${String(bySlot.get(OFFHAND_SLOT)).slice(0, 18)}` : "";
  return `§7Hotbar: ${hot.join("§8 | ") || "§8empty"}\n§7+ ${inv} item${inv === 1 ? "" : "s"} in the inventory${off}`;
}

async function kitLayoutMenu(player, kitId, variant) {
  for (;;) {
    const p = profileOf(player);
    const kit = getKit(kitId);
    if (!kit) return "";
    const items = editorItems(kitId, variant);
    const defaults = defaultSlotsOf(kitId, variant);
    const offOk = offhandSlotsOf(kitId, variant);
    const slots = resolveSlots(defaults, layoutOf(p, kitId, variant), offOk);
    const sorted = [...items].sort((a, b) => (slots.get(a.from) ?? 0) - (slots.get(b.from) ?? 0));
    const vName = variant ? variantName(kit, variant) : "";
    const form = new ActionFormData()
      .title(`§l${kit.name}${vName ? ` §8(${vName})` : ""}`)
      .body(
        [
          layoutSummary(items, slots),
          "§7Tap an item below, choose its new slot, confirm. §8(An item already in that slot swaps places. Saved instantly.)",
        ].join("\n"),
      );
    form.button(`§4RESTORE DEFAULTS\n§8${vName ? `${vName} layout only` : "this kit"}`);
    form.button("§0Drag & drop editor\n§8Arrange the real items (optional)");
    for (const it of sorted) form.button(`§0${it.name}${it.count > 1 ? ` x${it.count}` : ""}\n§8${slotLabel(slots.get(it.from) ?? it.from)} - tap to move`);
    form.button(BACK);
    const res = await showForm(player, form);
    if (!res || res.canceled || res.selection === undefined) return "";
    if (res.selection === 0) {
      if (storeLayout(p, kitId, variant, undefined)) save(p);
      msg(player, `§7${kit.name}${vName ? ` (${vName})` : ""}: default layout restored.`);
      continue;
    }
    if (res.selection === 1) {
      startInventoryEdit(player, kitId, variant);
      return "editor";
    }
    const it = sorted[res.selection - 2];
    if (!it) return "";
    const target = await pickSlot(player, it, slots, items, offOk.includes(it.from));
    if (target === undefined) continue;
    const from = slots.get(it.from) ?? it.from;
    if (target === from) continue;
    const other = items.find((x) => (slots.get(x.from) ?? x.from) === target);
    if (!(await confirmMove(player, it, from, target, other && (from !== OFFHAND_SLOT || offOk.includes(other.from)) ? other : undefined))) continue;
    // Re-read: the layout may have changed while the form was open.
    const fresh = profileOf(player);
    const next = moveItem(defaults, layoutOf(fresh, kitId, variant), it.from, target, offOk);
    if (storeLayout(fresh, kitId, variant, next)) save(fresh);
    msg(player, `§7${it.name} §8-> §f${slotLabel(target)}${other ? ` §8(${other.name} -> ${slotLabel(from)})` : ""}`);
    sound(player, "random.click", 1.2);
  }
}

/** Slot picker. V2.8: offhand-capable items also get "Offhand" (index 36). */
async function pickSlot(player, it, slots, items, offhandOk = false) {
  const byTarget = new Map();
  for (const x of items) byTarget.set(slots.get(x.from), x.name);
  const opts = [];
  const last = offhandOk ? OFFHAND_SLOT : MAX_SLOT;
  for (let s = 0; s <= last; s++) opts.push(`${slotLabel(s)}${byTarget.has(s) ? ` §8(${byTarget.get(s)})` : " §2(empty)"}`);
  const cur = slots.get(it.from) ?? it.from;
  const form = new ModalFormData().title(`§lMove: ${it.name}`).dropdown(`§7Now in §f${slotLabel(cur)}§7. Choose the new slot:`, opts, { defaultValueIndex: Math.min(cur, last) });
  const res = await showForm(player, form);
  if (!res || res.canceled || !res.formValues) return undefined;
  const v = Number(res.formValues[0]);
  return Number.isInteger(v) && v >= 0 && v <= last ? v : undefined;
}

async function confirmMove(player, it, from, target, other) {
  const form = new ActionFormData()
    .title("§lConfirm move")
    .body(
      [
        `§f${it.name}§7: ${slotLabel(from)} §8-> §f${slotLabel(target)}`,
        other ? `§f${other.name}§7: ${slotLabel(target)} §8-> §f${slotLabel(from)} §8(swap)` : "§8The new slot is empty.",
      ].join("\n"),
    )
    .button("§2Confirm")
    .button("§0Cancel");
  const res = await showForm(player, form);
  return !!res && !res.canceled && res.selection === 0;
}

/** /quest tracker toggle (also in Help & Settings). */
export function toggleQuestHud(player) {
  return setQuestHud(player, !questHudOn(profileOf(player)));
}
