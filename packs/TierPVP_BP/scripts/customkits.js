// =============================================================================
//  V2.12 CUSTOM KITS - storage, ADMIN approval inbox, staff Kit Lab, codes.
//
//  Storage: one world property per kit, `tpvp:ck:<id>` (no shared index to
//  lose: the list is rebuilt from the property ids). Every read goes through
//  safestore.readJsonProp: a kit that can't be read right now is never
//  written over; a damaged one is backed up (tpvp:bak:damaged:...) and
//  skipped. A new kit always gets a NEW id, so creating one can't replace
//  another. Rules (pure, tested): customkitlogic.js. Permission is checked
//  again, server-side, on EVERY action (after every form).
// =============================================================================

import { world, system } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import * as C from "./customkitlogic.js";
import { readJsonProp } from "./safestore.js";
import { setCustomKitResolver } from "./kits.js";
import { isAdminPlayer, isStaff, canProposeKits } from "./roles.js";
import { msg, showForm, sound } from "./util.js";

export const CK_KEY_PREFIX = "tpvp:ck:";
const keyOf = (id) => `${CK_KEY_PREFIX}${id}`;

/** @type {Map<string, any>|undefined} id -> stored kit (cache) */
let cache;
/** ids that could not be read (never written until a later good read) */
const unreadable = new Set();

function load() {
  if (cache) return cache;
  const m = new Map();
  let ids = [];
  try {
    ids = world.getDynamicPropertyIds().filter((k) => k.startsWith(CK_KEY_PREFIX));
  } catch {
    return m; // world not ready: show nothing, cache nothing, write nothing
  }
  let complete = true;
  for (const key of ids) {
    const id = key.slice(CK_KEY_PREFIX.length);
    const r = readJsonProp(key);
    if (!r.ok) {
      unreadable.add(id);
      complete = false;
      continue;
    }
    unreadable.delete(id);
    const k = r.obj ? C.parseStored(r.obj) : undefined;
    if (k && k.id === id) m.set(id, k);
    else if (r.obj) console.warn(`[TierPvP] custom kit ${id}: stored value is not a valid kit - left untouched (not loaded).`);
  }
  if (complete) cache = m; // retry next time if anything was unreadable
  return m;
}

/** Test hook: forget the cache (simulates a restart). */
export function _reloadCustomKitsForTest() {
  cache = undefined;
  unreadable.clear();
}

export function allCustomKits() {
  return [...load().values()];
}
export function customKit(id) {
  return load().get(id);
}

/** Write one kit (never over a value that could not be read). @returns {string|undefined} problem */
function store(k) {
  load();
  if (unreadable.has(k.id)) return "That kit could not be read from the world right now - nothing was saved. Try again in a moment.";
  const prev = readJsonProp(keyOf(k.id));
  if (!prev.ok) return "World storage error - nothing was saved.";
  try {
    world.setDynamicProperty(keyOf(k.id), JSON.stringify(k));
  } catch (e) {
    console.warn(`[TierPvP] custom kit ${k.id}: could not save: ${e}`);
    return "Could not save (world storage error) - nothing changed.";
  }
  (cache ?? load()).set(k.id, k);
  return undefined;
}

function erase(id) {
  try {
    world.setDynamicProperty(keyOf(id), undefined);
  } catch (e) {
    return `Could not remove (world storage error): ${e}`;
  }
  cache?.delete(id);
  return undefined;
}

/** The live actor (roles re-read every time). */
function actorOf(player) {
  return { name: player.name, admin: isAdminPlayer(player), staff: isStaff(player) };
}

// Published (and disabled-but-in-use) kits as kits.js kit definitions.
const defCache = new Map();
function defOf(k) {
  const hit = defCache.get(k.id);
  if (hit && hit.rev === k.rev) return hit.def;
  const def = C.toKitDef(k);
  defCache.set(k.id, { rev: k.rev, def });
  return def;
}
setCustomKitResolver((id) => {
  const k = customKit(id);
  return C.servable(k) ? defOf(k) : undefined;
});

/** May a player JOIN with this custom kit now? (published only) */
export function customKitPlayable(id) {
  try {
    return customKit(id)?.status === "published";
  } catch {
    return false;
  }
}

/** For the FFA kit picker: published kits only. */
export function publishedKitDefs() {
  try {
    return C.playable(allCustomKits()).map(defOf);
  } catch {
    return [];
  }
}

export function pendingCount() {
  try {
    return allCustomKits().filter((k) => k.status === "pending").length;
  } catch {
    return 0;
  }
}

function log(line) {
  console.log(`[TierPvP] custom kits: ${line}`);
}

function notifyAdmins(line) {
  for (const p of world.getAllPlayers()) {
    if (!isAdminPlayer(p)) continue;
    msg(p, line);
    sound(p, "random.orb", 1.4);
  }
}

function notifyCreator(k, line) {
  const p = world.getAllPlayers().find((q) => q.name.toLowerCase() === String(k.by).toLowerCase());
  if (p) msg(p, line);
}

// Admins hear about waiting proposals when they join.
world.afterEvents.playerSpawn.subscribe((ev) => {
  if (!ev.initialSpawn) return;
  const p = ev.player;
  system.runTimeout(() => {
    try {
      if (!isAdminPlayer(p)) return;
      const n = pendingCount();
      if (n) msg(p, `§d[Custom Kits] §f${n} §7proposal${n === 1 ? "" : "s"} waiting for you. §8/admin > Custom Kits`);
    } catch {}
  }, 100);
});

// -----------------------------------------------------------------------------
//  Editor (forms). Returns a validated configuration or undefined (cancelled).
// -----------------------------------------------------------------------------
const PROT_LABEL = ["none", "Protection", "Projectile Prot.", "Blast Prot.", "Fire Prot."];

async function editBasics(player, cfg) {
  const f = new ModalFormData()
    .title("§lKit basics")
    .textField("Kit name (2-24)", "Glass Cannon", { defaultValue: cfg.name ?? "" })
    .textField("Description", "What the kit is about", { defaultValue: cfg.desc ?? "" })
    .textField("Intended playstyle", "e.g. hit and run", { defaultValue: cfg.style ?? "" })
    .textField("Balance notes (for the ADMIN)", "Why it is fair", { defaultValue: cfg.notes ?? "" });
  const r = await showForm(player, f);
  if (!r || r.canceled) return;
  const v = r.formValues ?? [];
  cfg.name = C.cleanText(v[0], 24);
  cfg.desc = C.cleanText(v[1], 120);
  cfg.style = C.cleanText(v[2], 60);
  cfg.notes = C.cleanText(v[3], 200);
}

async function editArmor(player, cfg) {
  const f = new ModalFormData().title("§lArmour");
  for (const s of C.ARMOR_SLOTS) {
    const a = cfg.armor?.[s];
    const mat = a ? C.ARMOR_MATERIALS.findIndex((m) => a.id.startsWith(`${m}_`)) + 1 : 0;
    const pt = a?.ench ? C.PROT_TYPES.findIndex((t) => t in a.ench) + 1 : 0;
    const lvl = pt ? a.ench[C.PROT_TYPES[pt - 1]] : 4;
    f.dropdown(`${s}: material`, ["none", ...C.ARMOR_MATERIALS], { defaultValueIndex: Math.max(0, mat) });
    f.dropdown(`${s}: protection type`, PROT_LABEL, { defaultValueIndex: Math.max(0, pt) });
    f.slider(`${s}: protection level`, 1, 4, { valueStep: 1, defaultValue: lvl });
  }
  f.toggle("Unbreaking III on all armour", { defaultValue: !!cfg.armor?.chest?.ench?.unbreaking });
  f.slider("Boots: Feather Falling (0 = none)", 0, 4, { valueStep: 1, defaultValue: cfg.armor?.feet?.ench?.feather_falling ?? 0 });
  const r = await showForm(player, f);
  if (!r || r.canceled) return;
  const v = r.formValues ?? [];
  const PIECE = { head: "helmet", chest: "chestplate", legs: "leggings", feet: "boots" };
  const armor = {};
  C.ARMOR_SLOTS.forEach((s, i) => {
    const mat = Number(v[i * 3] ?? 0);
    if (!mat) return;
    /** @type {Record<string, number>} */
    const ench = {};
    const pt = Number(v[i * 3 + 1] ?? 0);
    if (pt) ench[C.PROT_TYPES[pt - 1]] = Number(v[i * 3 + 2] ?? 4);
    if (v[12]) ench.unbreaking = 3;
    if (s === "feet" && Number(v[13] ?? 0) > 0) ench.feather_falling = Number(v[13]);
    armor[s] = { id: `${C.ARMOR_MATERIALS[mat - 1]}_${PIECE[s]}`, ...(Object.keys(ench).length ? { ench } : {}) };
  });
  cfg.armor = armor;
}

async function itemForm(player, cfg, index) {
  const cur = index === undefined ? undefined : cfg.items[index];
  const f = new ModalFormData()
    .title(cur ? "§lEdit item" : "§lAdd item")
    .dropdown("Item", C.ITEM_IDS.map((id) => `${C.ITEMS[id][2]} (max ${C.ITEMS[id][1]})`), { defaultValueIndex: cur ? Math.max(0, C.ITEM_IDS.indexOf(cur.id)) : 0 })
    .slider("Amount", 1, 64, { valueStep: 1, defaultValue: cur?.count ?? 1 })
    .textField("Enchantments (name:level, comma separated)", "sharpness:5, unbreaking:3", { defaultValue: cur?.ench ? Object.entries(cur.ench).map(([k, l]) => `${k}:${l}`).join(", ") : "" });
  const r = await showForm(player, f);
  if (!r || r.canceled) return;
  const v = r.formValues ?? [];
  const id = C.ITEM_IDS[Number(v[0] ?? 0)];
  const max = C.ITEMS[id][1];
  const count = Math.min(max, Math.max(1, Number(v[1] ?? 1)));
  const ench = C.parseEnchText(v[2]);
  if (typeof ench === "string") return msg(player, `§c${ench}`);
  const item = { id, count, ...(Object.keys(ench).length ? { ench } : {}) };
  const items = [...cfg.items];
  if (index === undefined) items.push(item);
  else items[index] = item;
  const chk = C.validateConfig({ ...cfg, name: cfg.name || "Draft", items });
  if (!chk.ok && !/^The kit needs a name|^Name:/.test(chk.why)) return msg(player, `§c${chk.why}`);
  if (Number(v[1]) > max) msg(player, `§7${C.ITEMS[id][2]}: amount capped at ${max}.`);
  cfg.items = items;
}

async function editItems(player, cfg) {
  for (;;) {
    const f = new ActionFormData().title("§lItems").body(`§7${cfg.items.length}/${C.MAX_ITEMS} stacks. Hotbar first (slot order = list order). Tap a stack to edit / remove it.`);
    f.button("§2+ Add item", "textures/ui/color_plus");
    for (const it of cfg.items) f.button(`§0${it.count}x ${C.ITEMS[it.id]?.[2] ?? it.id}\n§8${it.ench ? Object.entries(it.ench).map(([k, l]) => `${k} ${l}`).join(", ").slice(0, 40) : "no enchantments"}`);
    f.button("§0Done");
    const r = await showForm(player, f);
    if (!r || r.canceled || r.selection === undefined) return;
    if (r.selection === 0) {
      if (cfg.items.length >= C.MAX_ITEMS) msg(player, `§cAt most ${C.MAX_ITEMS} stacks.`);
      else await itemForm(player, cfg, undefined);
      continue;
    }
    const i = r.selection - 1;
    if (i >= cfg.items.length) return;
    const a = await showForm(player, new ActionFormData().title("§lItem").button("§0Edit").button("§0Move up").button("§4Remove").button("§0Back"));
    if (!a || a.canceled) continue;
    if (a.selection === 0) await itemForm(player, cfg, i);
    else if (a.selection === 1 && i > 0) [cfg.items[i - 1], cfg.items[i]] = [cfg.items[i], cfg.items[i - 1]];
    else if (a.selection === 2) cfg.items.splice(i, 1);
  }
}

async function editAbilities(player, cfg) {
  const f = new ModalFormData().title("§lAbilities (permanent effects)");
  for (const id of C.EFFECT_IDS) {
    const cur = cfg.fx.find((e) => e.id === id);
    const opts = ["off", "I", ...(C.EFFECTS[id] >= 1 ? ["II"] : [])];
    f.dropdown(id.replace(/_/g, " "), opts, { defaultValueIndex: cur ? cur.amp + 1 : 0 });
  }
  const r = await showForm(player, f);
  if (!r || r.canceled) return;
  const v = r.formValues ?? [];
  const fx = [];
  C.EFFECT_IDS.forEach((id, i) => {
    const n = Number(v[i] ?? 0);
    if (n > 0) fx.push({ id, amp: n - 1 });
  });
  if (fx.length > C.MAX_EFFECTS) return msg(player, `§cAt most ${C.MAX_EFFECTS} abilities - nothing changed.`);
  cfg.fx = fx;
}

/**
 * The kit editor. @param {any} start a configuration to start from
 * @returns {Promise<C.CkConfig|undefined>}
 */
async function editor(player, start, submitLabel) {
  const cfg = { name: "", desc: "", style: "", notes: "", armor: {}, items: [], fx: [], ...JSON.parse(JSON.stringify(C.configOf({ name: "", ...start }))) };
  for (;;) {
    if (!canProposeKits(player)) return undefined;
    const v = C.validateConfig(cfg);
    const f = new ActionFormData()
      .title(`§d§lKit Lab §r§8- ${cfg.name || "new kit"}`)
      .body(`${C.describe(cfg)}\n\n${v.ok ? "§2Valid." : `§c${v.why}`}`)
      .button("§0Name, description, notes", "textures/items/book_writable")
      .button("§0Armour", "textures/items/diamond_chestplate")
      .button(`§0Items §8(${cfg.items.length})`, "textures/items/diamond_sword")
      .button(`§0Abilities §8(${cfg.fx.length})`, "textures/items/potion_bottle_splash_moveSpeed")
      .button(v.ok ? `§2${submitLabel}` : "§8(fix the kit to continue)", "textures/ui/confirm")
      .button("§0Cancel (nothing saved)");
    const r = await showForm(player, f);
    if (!r || r.canceled || r.selection === undefined || r.selection === 5) return undefined;
    if (r.selection === 0) await editBasics(player, cfg);
    else if (r.selection === 1) await editArmor(player, cfg);
    else if (r.selection === 2) await editItems(player, cfg);
    else if (r.selection === 3) await editAbilities(player, cfg);
    else if (r.selection === 4 && v.ok) return v.kit;
  }
}

// -----------------------------------------------------------------------------
//  Actions (each re-checks permission with the live roles)
// -----------------------------------------------------------------------------
function submitNew(player, config, source) {
  const r = C.propose(actorOf(player), config, [...load().keys(), ...unreadable], Date.now(), source);
  if (!r.ok) return msg(player, `§c${r.why}`);
  const why = store(r.kit);
  if (why) return msg(player, `§c${why}`);
  log(`${player.name} proposed ${r.kit.id} (${source})`);
  msg(player, `§aSubmitted §f${r.kit.name}§a. §7It is §ePENDING§7 - only the ADMIN can approve and publish it. §8Nobody can use it before that.`);
  notifyAdmins(`§d[Custom Kits] §f${player.name} §7submitted §f${r.kit.name}§7. §8/admin > Custom Kits`);
}

function applyEdit(player, k, config) {
  const r = C.edit(actorOf(player), k, config, Date.now());
  if (!r.ok) return msg(player, `§c${r.why}`);
  const why = store(r.kit);
  if (why) return msg(player, `§c${why}`);
  log(`${player.name} edited ${k.id} -> rev ${r.kit.rev} (${r.kit.status})`);
  msg(player, r.kit.status === "pending" && !isAdminPlayer(player) ? `§aSaved §f${r.kit.name}§a (rev ${r.kit.rev}) and sent back to the ADMIN for approval.` : `§aSaved §f${r.kit.name}§a (rev ${r.kit.rev}).`);
  if (!isAdminPlayer(player)) notifyAdmins(`§d[Custom Kits] §f${player.name} §7updated §f${r.kit.name}§7 (rev ${r.kit.rev}) - waiting for you.`);
}

function applyDecision(admin, k, action, feedback = "") {
  const r = C.decide(actorOf(admin), k, action, Date.now(), feedback);
  if (!r.ok) return msg(admin, `§c${r.why}`);
  const why = store(r.kit);
  if (why) return msg(admin, `§c${why}`);
  log(`ADMIN ${admin.name}: ${action} ${k.id} (rev ${k.rev})${feedback ? ` - "${feedback}"` : ""}`);
  const label = { approve: "§aapproved and PUBLISHED", deny: "§cdenied", disable: "§8disabled", enable: "§aenabled again" }[action];
  msg(admin, `§f${k.name} ${label}§7.`);
  if (action === "approve") world.sendMessage(`§d[Custom Kits] §f${k.name} §7is now available in FFA §8(Custom Kits · no Elo)`);
  notifyCreator(k, action === "deny" ? `§d[Custom Kits] §7Your kit §f${k.name} §7was §cdenied§7.${feedback ? ` §7ADMIN: §f${C.cleanText(feedback, 200)}` : ""} §8Edit it in the Kit Lab to resubmit.` : `§d[Custom Kits] §7Your kit §f${k.name} §7was ${label}§7.`);
}

async function showCode(player, k) {
  const code = C.encodeKit(k);
  log(`code for ${k.id}: ${code}`);
  await showForm(player, new ModalFormData().title(`§lCode: ${k.name}`).textField("Select all and copy. A code holds the kit configuration only - importing it always creates a NEW proposal for the ADMIN.", "", { defaultValue: code }));
}

/** Import a code -> a NEW pending proposal by the importer (never published directly). */
async function importCode(player) {
  if (!canProposeKits(player)) return msg(player, "§cOnly DEV, MODERATOR or the ADMIN can import kit codes.");
  const r = await showForm(player, new ModalFormData().title("§lImport a kit code").textField("Paste the code (TPK1-...)", "TPK1-..."));
  if (!r || r.canceled || !canProposeKits(player)) return;
  const d = C.decodeKit(r.formValues?.[0]);
  if (!d.ok) return msg(player, `§c${d.why}`);
  const edited = await editor(player, d.kit, "Submit for ADMIN approval");
  if (!edited) return msg(player, "§7Import cancelled - nothing saved.");
  submitNew(player, edited, "imported");
}

async function kitView(player, k) {
  for (;;) {
    k = customKit(k.id) ?? k;
    const a = actorOf(player);
    if (!C.canCreate(a)) return;
    const f = new ActionFormData().title(`§l${k.name}`).body(C.describe(k) + (k.hist?.length ? `\n\n§8History: ${k.hist.map((h) => `r${h.r} ${h.a} (${h.by})`).join(" · ").slice(0, 400)}` : ""));
    const acts = [];
    const add = (label, act) => {
      f.button(label);
      acts.push(act);
    };
    if (a.admin) {
      if (k.status === "pending" || k.status === "denied") add("§2Approve + publish", "approve");
      if (k.status === "pending") add("§cDeny (with feedback)", "deny");
      if (k.status === "published") add("§8Disable (hide from players)", "disable");
      if (k.status === "disabled") add("§2Enable again", "enable");
    }
    if (C.canEdit(a, k)) add(a.admin ? "§0Edit" : "§0Edit + resubmit", "edit");
    add("§0Export code", "code");
    if ((a.admin && k.status !== "published") || (!a.admin && C.canEdit(a, k))) add(a.admin ? "§4Remove permanently" : "§4Withdraw my proposal", "remove");
    add("§0Back", "back");
    const r = await showForm(player, f);
    if (!r || r.canceled || r.selection === undefined) return;
    const act = acts[r.selection];
    if (act === "back" || !act) return;
    if (act === "code") await showCode(player, k);
    else if (act === "edit") {
      const cfg = await editor(player, k, "Save");
      if (cfg) applyEdit(player, k, cfg);
    } else if (act === "deny") {
      const fr = await showForm(player, new ModalFormData().title(`§lDeny ${k.name}`).textField("Feedback for the creator (optional)", "Too much healing..."));
      if (!fr || fr.canceled) continue;
      applyDecision(player, k, "deny", String(fr.formValues?.[0] ?? ""));
    } else if (act === "remove") {
      const c = await showForm(player, new ActionFormData().title(`§lRemove ${k.name}?`).body("§7The kit and its history are deleted from the world. Export its code first if you want a backup.").button("§4Remove").button("§0Cancel"));
      if (!c || c.canceled || c.selection !== 0) continue;
      const again = actorOf(player);
      const now = customKit(k.id);
      if (!now || (again.admin ? now.status === "published" : !C.canEdit(again, now))) return msg(player, "§cNot allowed (a published kit must be disabled first).");
      const why = erase(k.id);
      if (why) return msg(player, `§c${why}`);
      log(`${player.name} removed ${k.id}`);
      return msg(player, `§7${k.name} removed.`);
    } else applyDecision(player, k, act);
  }
}

async function kitList(player, title, kits) {
  for (;;) {
    const f = new ActionFormData().title(title).body(kits().length ? "§7Tap a kit to view it." : "§7Nothing here.");
    const list = kits();
    for (const k of list) f.button(`§0${k.name} §8rev ${k.rev}\n${({ pending: "§6PENDING", published: "§2PUBLISHED", denied: "§4DENIED", disabled: "§8DISABLED" })[k.status]} §8by ${k.by}`, C.iconOf(k));
    f.button("§0Back");
    const r = await showForm(player, f);
    if (!r || r.canceled || r.selection === undefined || r.selection >= list.length) return;
    await kitView(player, list[r.selection]);
  }
}

/** Staff + ADMIN: the Kit Lab (create / my kits / import). */
export async function openKitLab(player) {
  if (!canProposeKits(player)) return msg(player, "§cThe Kit Lab is for DEV, MODERATOR and the ADMIN.");
  for (;;) {
    const mine = () => allCustomKits().filter((k) => k.by.toLowerCase() === player.name.toLowerCase());
    const f = new ActionFormData()
      .title("§d§lCustom Kit Lab")
      .body("§7Design a kit and submit it. §fOnly the ADMIN can approve and publish it§7 - nothing is playable before that. Published kits: FFA, no Elo.")
      .button("§2Create a new kit", "textures/ui/color_plus")
      .button(`§0My kits §8(${mine().length})`, "textures/items/book_writable")
      .button("§0Import a kit code", "textures/items/paper")
      .button("§0Close");
    const r = await showForm(player, f);
    if (!r || r.canceled || r.selection === undefined || !canProposeKits(player)) return;
    if (r.selection === 0) {
      const cfg = await editor(player, {}, "Submit for ADMIN approval");
      if (cfg) submitNew(player, cfg, "created");
    } else if (r.selection === 1) await kitList(player, "§lMy kits", mine);
    else if (r.selection === 2) await importCode(player);
    else return;
  }
}

/** ADMIN panel > Custom Kits (the approval inbox). `guard` re-checks admin after every form. */
export async function adminKitInbox(admin, guard = () => true) {
  for (;;) {
    if (!isAdminPlayer(admin) || !guard()) return;
    const all = allCustomKits();
    const pend = all.filter((k) => k.status === "pending");
    const f = new ActionFormData()
      .title("§d§lCustom Kits")
      .body(`§7You are the final decision-maker: nothing is playable until you approve it. §8Staff can never approve or publish.${unreadable.size ? `\n§c${unreadable.size} kit(s) could not be read right now - left untouched.` : ""}`)
      .button(`§0Inbox §8- waiting ${pend.length ? `§c(${pend.length} NEW)` : "§8(0)"}`, "textures/items/book_writable")
      .button(`§0Published §8(${all.filter((k) => k.status === "published").length})`, "textures/items/book_enchanted")
      .button(`§0Denied / disabled §8(${all.filter((k) => k.status === "denied" || k.status === "disabled").length})`, "textures/items/book_written")
      .button("§0Create a kit", "textures/ui/color_plus")
      .button("§0Import a kit code", "textures/items/paper")
      .button("§0Back");
    const r = await showForm(admin, f);
    if (!r || r.canceled || r.selection === undefined || !guard()) return;
    if (r.selection === 0) await kitList(admin, "§lInbox", () => allCustomKits().filter((k) => k.status === "pending"));
    else if (r.selection === 1) await kitList(admin, "§lPublished", () => allCustomKits().filter((k) => k.status === "published"));
    else if (r.selection === 2) await kitList(admin, "§lDenied / disabled", () => allCustomKits().filter((k) => k.status === "denied" || k.status === "disabled"));
    else if (r.selection === 3) {
      const cfg = await editor(admin, {}, "Save as proposal (publish it from the inbox)");
      if (cfg) submitNew(admin, cfg, "created");
    } else if (r.selection === 4) await importCode(admin);
    else return "back";
  }
}
