// =============================================================================
//  V2.4 lobby menus: the "Quests & Cosmetics" book (hub) with
//  Quests, Titles, Victory Flashes, Mace variant and the kit layout editor.
//  Every page has a Back button; nothing here works mid-fight.
// =============================================================================
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { system } from "@minecraft/server";
import { session } from "./state.js";
import { profileOf, save } from "./data.js";
import { showForm, msg, sound } from "./util.js";
import { KITS, getKit } from "./kits.js";
import { QUESTS, LINES, questStatus, questName, questDesc, objectiveLine, questFraction, questsOf, questById } from "./questlogic.js";
import { startQuestFor, cancelQuestFor, questHudOn, setQuestHud } from "./quests.js";
import { TITLES, TITLE_IDS, FLASHES, FLASH_IDS, hasTitle, hasFlash, cosOf, equipTitle, equipFlash, shownTitle, equippedFlash } from "./cosmetics.js";
import { dynHolders } from "./titlefx.js";
import { previewFlash, watchesFlashes } from "./flash.js";
import { MACE_VARIANTS, MACE_VARIANT_IDS, maceVariantOf, hasVariants, MAX_SLOT } from "./loadout.js";
import { editorItems, defaultSlotsOf, layoutOf, storeLayout, moveItem, slotLabel, startInventoryEdit } from "./layout.js";
import { resolveSlots } from "./loadout.js";
import { updateNameTag } from "./lobby.js";

const BACK = "§0« Back";
const ICON = {
  quests: "textures/items/book_writable",
  titles: "textures/items/name_tag",
  flashes: "textures/items/nether_star",
  mace: "textures/items/mace",
  layout: "textures/blocks/chest_front",
  help: "textures/items/book_written",
  done: "textures/items/emerald",
  active: "textures/items/clock_item",
  available: "textures/items/paper",
  locked: "textures/blocks/barrier",
  hidden: "textures/blocks/barrier",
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
    const t = shownTitle(p, dynHolders());
    const f = equippedFlash(p);
    const form = new ActionFormData()
      .title("§l§6Quests & Cosmetics")
      .body(
        [
          `§7Active quest: ${active ? `§e${active.name}` : "§8none"}`,
          `§7Title: ${t ? `${t.color}${t.name}` : "§8none"}§r  §7Flash: ${f ? `§d${f.name}` : "§8none"}`,
          `§7Mace: §f${MACE_VARIANTS[maceVariantOf(p)].name}`,
        ].join("\n"),
      )
      .button(`§0Quests\n§8${q.done.length}/${QUESTS.length} done`, ICON.quests)
      .button("§0Titles\n§8Equip a title", ICON.titles)
      .button("§0Victory Flashes\n§8View, preview, equip", ICON.flashes)
      .button(`§0Mace Variant\n§8${MACE_VARIANTS[maceVariantOf(p)].name}`, ICON.mace)
      .button("§0Kit Layouts\n§8Move your kit items", ICON.layout)
      .button("§0Help & Settings", ICON.help);
    const res = await showForm(player, form);
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection === 0) await questMenu(player);
    else if (res.selection === 1) await titlesMenu(player);
    else if (res.selection === 2) await flashesMenu(player);
    else if (res.selection === 3) await pickMaceVariant(player, true);
    else if (res.selection === 4) await layoutsMenu(player);
    else if (res.selection === 5) return helpMenu?.();
    // Back from a page -> show the hub again.
    if (res.selection === 2 && (session(player).flashUntil ?? 0) > system.currentTick) return; // a preview is playing: don't cover it with the hub
  }
}

// -----------------------------------------------------------------------------
//  Quests
// -----------------------------------------------------------------------------
const STATUS_TXT = { done: "§2DONE", active: "§6ACTIVE", available: "§1AVAILABLE", locked: "§8LOCKED", hidden: "§8???" };

export async function questMenu(player) {
  for (;;) {
    const p = profileOf(player);
    const form = new ActionFormData().title("§l§6Quest Book").body("§7Pick a quest to see its objectives. One quest is active at a time; progress is kept when you switch.\n§8Secret quests only count when you find them.");
    const list = QUESTS; // secret quests are listed as REDACTED until done
    for (const d of list) {
      const st = questStatus(p, d);
      const line = LINES[d.line];
      form.button(`§0${questName(p, d)} ${STATUS_TXT[st]}\n§8${d.secret && st !== "done" ? "REDACTED" : `${line.name.slice(0, 26)} ${bar(questFraction(p, d), 8)}`}`, ICON[st]);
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
  const rewards = [...(def.rewards.titles ?? []).map((t) => `§7Title: ${TITLES[t].color}${TITLES[t].name}`), ...(def.rewards.flashes ?? []).map((f) => `§7Flash: §d${FLASHES[f].name}`)];
  const body = [
    `${line.color}§l${line.name}`,
    line.blurb && !secret ? `§8${line.blurb}` : "",
    "",
    `§f${questName(p, def)} ${STATUS_TXT[st]}`,
    `§7${questDesc(p, def)}`,
    "",
    "§6Objectives",
    ...(secret ? ["§8REDACTED"] : def.objectives.map((o) => `§8- §7${objectiveLine(p, def, o)}`)),
    "",
    "§6Rewards",
    ...(secret ? ["§8REDACTED"] : rewards),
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
export async function titlesMenu(player) {
  for (;;) {
    const p = profileOf(player);
    const dyn = dynHolders();
    const cur = cosOf(p).title;
    const form = new ActionFormData().title("§l§6Titles").body("§7Your title shows above your head, on the boards and in your profile.\n§8#1-#3 / Veteran titles are held only while you hold that spot.");
    form.button(`§0None${!cur ? " §2(equipped)" : ""}`);
    for (const id of TITLE_IDS) {
      const t = TITLES[id];
      const have = hasTitle(p, id, dyn);
      const hidden = id === "button_man" && !have;
      form.button(`${have ? t.color : "§8"}${hidden ? "REDACTED" : t.name}§r${cur === id && have ? " §2(equipped)" : ""}\n§8${have ? "Unlocked - tap to equip" : hidden ? "REDACTED" : t.how}`, have ? ICON.titles : ICON.locked);
    }
    form.button(BACK);
    const res = await showForm(player, form);
    if (!res || res.canceled || res.selection === undefined || res.selection > TITLE_IDS.length) return;
    const id = res.selection === 0 ? "" : TITLE_IDS[res.selection - 1];
    if (equipTitle(p, id, dyn)) {
      save(p);
      updateNameTag(player);
      msg(player, id ? `§7Title equipped: ${TITLES[id].color}${TITLES[id].name}` : "§7Title removed.");
      sound(player, "random.orb", 1.3);
    } else msg(player, `§cLocked. §7${TITLES[id].how === "REDACTED" ? "REDACTED" : TITLES[id].how}`);
  }
}

// -----------------------------------------------------------------------------
//  Victory Flashes
// -----------------------------------------------------------------------------
export async function flashesMenu(player) {
  for (;;) {
    const p = profileOf(player);
    const cur = cosOf(p).flash;
    const form = new ActionFormData()
      .title("§l§dVictory Flashes")
      .body(
        [
          "§7After a §flegit kill§7 in FFA or Duels, press §fSNEAK§7 within 2 seconds to play your equipped flash.",
          "§7Purely cosmetic: you are frozen and untouchable while it plays (max 4.5 s) and can't hit anyone.",
          "§8Your victim watches it from the scene unless they turned that off below.",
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
    form.button(BACK);
    const res = await showForm(player, form);
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection === FLASH_IDS.length + 1) {
      p.settings = { ...(p.settings ?? { hints: true }), watchFlashes: !watchesFlashes(p) };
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
    if (r === "preview") return;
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
      msg(player, `§7Victory Flash equipped: §d${f.name}§7. SNEAK within 2 s after a legit kill.`);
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
//  Mace variant
// -----------------------------------------------------------------------------
/**
 * Pick the Mace variant (also shown when choosing the Mace kit).
 * @returns {Promise<boolean>} false = cancelled
 */
export async function pickMaceVariant(player, fromLobby = false) {
  const p = profileOf(player);
  const cur = maceVariantOf(p);
  const form = new ActionFormData().title("§l§6Mace Variant").body("§7All variants: enchanted diamond armour, the same maces and abilities.\n§8Saved for you; change it any time in the Quests & Cosmetics book.");
  for (const id of MACE_VARIANT_IDS) {
    const v = MACE_VARIANTS[id];
    form.button(`§0${v.name}${id === cur ? " §2(current)" : ""}\n§8${v.desc.slice(0, 44)}`, v.icon);
  }
  form.button(BACK);
  const res = await showForm(player, form);
  if (!res || res.canceled || res.selection === undefined || res.selection >= MACE_VARIANT_IDS.length) return false;
  const id = MACE_VARIANT_IDS[res.selection];
  if (p.mace !== id) {
    p.mace = id;
    save(p);
  }
  if (fromLobby) msg(player, `§7Mace variant: §f${MACE_VARIANTS[id].name}§7. Used the next time you get the Mace kit.`);
  return true;
}

// -----------------------------------------------------------------------------
//  Kit layouts
// -----------------------------------------------------------------------------
export async function layoutsMenu(player) {
  if (!inLobby(player)) return;
  for (;;) {
    const p = profileOf(player);
    const form = new ActionFormData().title("§l§6Kit Layouts").body("§7Choose a kit. Your layout is used every time you get that kit (also after kill refills).\n§8Armour, offhand and event items never move.");
    const kits = KITS.filter((k) => k.items?.length);
    for (const k of kits) {
      const v = hasVariants(k) ? maceVariantOf(p) : undefined;
      const custom = !!layoutOf(p, k.id, v);
      form.button(`§0${k.name}${custom ? " §2(custom)" : ""}${v ? ` §8${MACE_VARIANTS[v].short}` : ""}`, k.icon);
    }
    form.button(BACK);
    const res = await showForm(player, form);
    if (!res || res.canceled || res.selection === undefined || res.selection >= kits.length) return;
    const k = kits[res.selection];
    const r = await kitLayoutMenu(player, k.id, hasVariants(k) ? maceVariantOf(p) : undefined);
    if (r === "editor") return;
  }
}

async function kitLayoutMenu(player, kitId, variant) {
  for (;;) {
    const p = profileOf(player);
    const kit = getKit(kitId);
    if (!kit) return "";
    const items = editorItems(kitId, variant);
    const defaults = defaultSlotsOf(kitId, variant);
    const slots = resolveSlots(defaults, layoutOf(p, kitId, variant));
    const sorted = [...items].sort((a, b) => (slots.get(a.from) ?? 0) - (slots.get(b.from) ?? 0));
    const form = new ActionFormData()
      .title(`§l${kit.name}${variant ? ` §8(${MACE_VARIANTS[variant].short})` : ""}`)
      .body("§7Drag & drop in your inventory, or pick an item here and choose its slot. Saved instantly.");
    form.button("§2Drag & drop editor\n§8Arrange the real items");
    form.button("§4RESTORE DEFAULTS");
    for (const it of sorted) form.button(`§0${it.name}${it.count > 1 ? ` x${it.count}` : ""}\n§8${slotLabel(slots.get(it.from) ?? it.from)}`);
    form.button(BACK);
    const res = await showForm(player, form);
    if (!res || res.canceled || res.selection === undefined) return "";
    if (res.selection === 0) {
      startInventoryEdit(player, kitId, variant);
      return "editor";
    }
    if (res.selection === 1) {
      if (storeLayout(p, kitId, variant, undefined)) save(p);
      msg(player, `§7${kit.name}: default layout restored.`);
      continue;
    }
    const it = sorted[res.selection - 2];
    if (!it) return "";
    const target = await pickSlot(player, it, slots, items);
    if (target === undefined) continue;
    const next = moveItem(defaults, layoutOf(p, kitId, variant), it.from, target);
    if (storeLayout(p, kitId, variant, next)) save(p);
    msg(player, `§7${it.name} §8-> §f${slotLabel(target)}`);
  }
}

async function pickSlot(player, it, slots, items) {
  const byTarget = new Map();
  for (const x of items) byTarget.set(slots.get(x.from), x.name);
  const opts = [];
  for (let s = 0; s <= MAX_SLOT; s++) opts.push(`${slotLabel(s)}${byTarget.has(s) ? ` §8(${byTarget.get(s)})` : ""}`);
  const cur = slots.get(it.from) ?? it.from;
  const form = new ModalFormData().title(`§lMove: ${it.name}`).dropdown("§7New slot §8(an item already there swaps places)", opts, { defaultValueIndex: cur });
  const res = await showForm(player, form);
  if (!res || res.canceled || !res.formValues) return undefined;
  const v = Number(res.formValues[0]);
  return Number.isInteger(v) && v >= 0 && v <= MAX_SLOT ? v : undefined;
}

/** /quest tracker toggle (also in Help & Settings). */
export function toggleQuestHud(player) {
  return setQuestHud(player, !questHudOn(profileOf(player)));
}
