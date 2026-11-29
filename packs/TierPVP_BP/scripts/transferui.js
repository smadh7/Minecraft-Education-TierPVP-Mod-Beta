// =============================================================================
//  /export and /import (V2.3) - MADHUP only, re-checked on every step.
//
//  The stable Script API cannot write or read files, so an export is a text
//  code (see transfer.js). It can leave the world three ways:
//    1. Book & Quills holding the code (given to the admin). Put them in a
//       chest and save that chest to a real .mcstructure FILE with a vanilla
//       Structure Block (Export); in the other world load the file with a
//       Structure Block (Load -> Import) and run /import next to the chest.
//    2. Copy boxes (100 characters each - the vanilla text box limit) to copy
//       by hand / clipboard; paste them back with /import -> "Paste code",
//       or paste many at once into the pages of a Book & Quill.
//    3. The content log (Settings > Creator > Content Log File) - the code is
//       written there as text lines.
//
//  Export never changes any TierPvP data. Import shows a preview, needs
//  confirmation, backs up first, never adds to existing numbers (repeat-safe)
//  and can be undone.
// =============================================================================
import { world, system, ItemStack } from "@minecraft/server";
import { ActionFormData, ModalFormData, MessageFormData } from "@minecraft/server-ui";
import { CONFIG, ADDON_VERSION } from "./config.js";
import { showForm, msg, sound } from "./util.js";
import { canAdmin } from "./admin.js";
import { allProfiles, importProfile, deleteProfile, writeBackup, readBackup, restoreBackup, backupInfo } from "./data.js";
import { migrateProfile, applyV22Defaults, PROFILE_SCHEMA } from "./migrate.js";
import { settings, updateSettings } from "./settings.js";
import { storedPlaytime, setPlaytime, clearPlaytime, flushAll } from "./playtime.js";
import { updateNameTag, requestLeaderboardRefresh } from "./lobby.js";
import * as T from "./transfer.js";

const NS = CONFIG.ns;
const STAGE_KEY = `${NS}:imp:stage`;
const LEDGER_KEY = `${NS}:imports`;
const BOXES_PER_PAGE = 10;
const BOX_LEN = 100;
const SCAN_RADIUS = 6;

const guard = (player) => {
  if (canAdmin(player)) return true;
  msg(player, "§cOnly the admin (MADHUP) can export or import TierPvP data.");
  return false;
};
const dateText = (iso) => (iso ? String(iso).slice(0, 16).replace("T", " ") + " UTC" : "?");

// -----------------------------------------------------------------------------
//  Small persistent helpers (chunked JSON in world dynamic properties)
// -----------------------------------------------------------------------------
function readJson(key, fallback) {
  try {
    const meta = world.getDynamicProperty(`${key}:n`);
    if (typeof meta !== "number") return fallback;
    let s = "";
    for (let i = 0; i < meta; i++) {
      const c = world.getDynamicProperty(`${key}:${i}`);
      if (typeof c !== "string") return fallback;
      s += c;
    }
    return JSON.parse(s);
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  const old = world.getDynamicProperty(`${key}:n`);
  if (value === undefined) {
    for (let i = 0; i < (typeof old === "number" ? old : 0); i++) world.setDynamicProperty(`${key}:${i}`, undefined);
    world.setDynamicProperty(`${key}:n`, undefined);
    return;
  }
  const s = JSON.stringify(value);
  const size = 30000;
  const n = Math.max(1, Math.ceil(s.length / size));
  for (let i = 0; i < n; i++) world.setDynamicProperty(`${key}:${i}`, s.slice(i * size, (i + 1) * size));
  for (let i = n; i < (typeof old === "number" ? old : 0); i++) world.setDynamicProperty(`${key}:${i}`, undefined);
  world.setDynamicProperty(`${key}:n`, n);
}

/** @returns {T.Stage|undefined} */
const loadStage = () => readJson(STAGE_KEY, undefined);
const saveStage = (st) => writeJson(STAGE_KEY, st);

/**
 * @typedef {{x:string, at:string, t:number, by:string, counts:Record<string,number>, policy:string, settingsBefore?:Record<string,any>, undone?:number}} LedgerEntry
 * @returns {LedgerEntry[]}
 */
export function importLedger() {
  return readJson(LEDGER_KEY, []);
}
const saveLedger = (l) => writeJson(LEDGER_KEY, l.slice(-20));

// -----------------------------------------------------------------------------
//  Export
// -----------------------------------------------------------------------------
/** Build the export from world storage (read-only). */
export function collectExport(by, label) {
  flushAll(); // playtime counters -> storage (the same thing the autosave does)
  const profiles = allProfiles();
  /** @type {Record<string, number>} */
  const playtime = {};
  for (const p of profiles) playtime[p.id] = storedPlaytime(p.id);
  return T.buildExport({ profiles, playtime, settings: settings(), id: T.newExportId(), app: ADDON_VERSION, schema: PROFILE_SCHEMA, label, by });
}

export async function exportMenu(player, label = "") {
  if (!guard(player)) return;
  const exp = collectExport(player.name, label);
  const payload = T.lzCompress(JSON.stringify(exp));
  const bookParts = T.makeParts(payload, exp.id, T.BOOK_PART_LEN);
  const boxParts = T.makeParts(payload, exp.id, BOX_LEN);
  const books = T.partsToBooks(bookParts);
  const pages = Math.ceil(boxParts.length / BOXES_PER_PAGE);
  const body = [
    `§fExport §e${exp.id}§f, ${dateText(exp.at)}${exp.label ? ` §7(${exp.label})` : ""}`,
    `§f${exp.profiles.length} §7player profiles (Elo, kit Elo, tiers, K/D, W/L, streaks, practice, preferences), §f${Object.keys(exp.playtime).length} §7playtimes, server settings.`,
    `§7Format v${exp.v}, add-on ${exp.app}. Code: §f${payload.length.toLocaleString()} §7characters.`,
    "",
    "§aNothing in this world is changed by exporting.",
    "§7Minecraft add-ons cannot save files directly, so the data is a text code. Pick how to take it out:",
  ].join("\n");
  const form = new ActionFormData()
    .title("§lExport TierPvP data")
    .body(body)
    .button(`§0Give me ${books.length} Book & Quill${books.length === 1 ? "" : "s"}\n§8For a Structure Block file (best)`, "textures/items/book_writable")
    .button(`§0Show copy boxes\n§8${boxParts.length} boxes on ${pages} page${pages === 1 ? "" : "s"}`, "textures/items/paper")
    .button("§0Write to content log\n§8Text lines in the log file", "textures/items/book_portfolio")
    .button("§0How do I move it?", "textures/items/compass_item")
    .button("§0Close");
  const res = await showForm(player, form);
  if (!res || res.canceled || res.selection === undefined || !guard(player)) return;
  if (res.selection === 0) return giveBooks(player, exp, books);
  if (res.selection === 1) return showBoxes(player, exp, boxParts, 0);
  if (res.selection === 2) {
    console.warn(`[TierPvP-export] BEGIN ${exp.id} ${exp.profiles.length} profiles ${exp.at} format v${exp.v} parts ${bookParts.length}`);
    for (const p of bookParts) console.warn(`[TierPvP-export] ${p}`);
    console.warn(`[TierPvP-export] END ${exp.id}`);
    msg(player, `§aWrote export §e${exp.id}§a (${bookParts.length} lines starting with TP1.) to the content log. §7Turn on Settings > Creator > Content Log File to get it as a .txt file; paste the TP1. lines into Book & Quill pages in the other world.`);
    return;
  }
  if (res.selection === 3) {
    await showForm(player, new ActionFormData().title("§lMoving data between worlds").body(HELP_TEXT).button("§0Back"));
    return exportMenu(player, label);
  }
}

export const HELP_TEXT = [
  "§6Best: Structure Block file",
  "§71. /export -> Give me Book & Quills.",
  "§72. Put the books in a chest. Place a Structure Block, Export mode, box only that chest, press Export -> you get a .mcstructure file.",
  "§73. Other world: Structure Block, Load mode -> Import the file -> Load. Stand next to the chest (or hold the books) and run /import.",
  "",
  "§6Copy & paste",
  "§7Copy boxes hold 100 characters (game limit). Paste them into /import -> Paste code, or paste many parts into the pages of a Book & Quill and hold it while running /import. Parts can be pasted in any order and over several sessions. To keep a code outside the game, paste every box into Notepad (one per line) and save it as a .txt file - Minecraft Education cannot create files itself.",
  "",
  "§6Content log",
  "§7With Settings > Creator > Content Log File on, 'Write to content log' puts the code in the log .txt file.",
  "",
  "§7Every part has its own checksum: a cut-off or mistyped part is rejected and listed as missing, never imported damaged.",
].join("\n");

function giveBooks(player, exp, books) {
  if (!guard(player)) return;
  const inv = /** @type {any} */ (player.getComponent("minecraft:inventory"))?.container;
  if (!inv) return msg(player, "§cCould not open your inventory.");
  if (inv.emptySlotsCount < books.length) return msg(player, `§cYou need ${books.length} free inventory slot(s) (you have ${inv.emptySlotsCount}).`);
  let given = 0;
  for (let i = 0; i < books.length; i++) {
    try {
      const item = new ItemStack("minecraft:writable_book", 1);
      const book = /** @type {any} */ (item.getComponent("minecraft:book"));
      book.setContents(books[i]);
      item.nameTag = `§6TierPvP export ${exp.id} §7(${i + 1}/${books.length})`;
      item.setLore([`§7${dateText(exp.at)}`, `§7${exp.profiles.length} players, format v${exp.v}`, "§8Keep all books together.", "§8Import with /import"]);
      inv.addItem(item);
      given++;
    } catch (e) {
      console.warn(`[TierPvP] export book ${i + 1} failed: ${e}`);
    }
  }
  console.log(`[TierPvP] ${player.name} exported ${exp.profiles.length} profiles as ${given} book(s) (export ${exp.id})`);
  if (given === books.length) {
    sound(player, "random.orb");
    msg(player, `§aGave you ${given} Book & Quill(s) with export §e${exp.id}§a. §7Do not edit them. Put them in a chest and save it with a Structure Block (Export) to get a file. /export -> How do I move it? explains every step.`);
  } else msg(player, `§cOnly ${given}/${books.length} books could be written (see content log). Use the copy boxes instead.`);
}

async function showBoxes(player, exp, parts, page) {
  if (!guard(player)) return;
  const pages = Math.ceil(parts.length / BOXES_PER_PAGE);
  const form = new ModalFormData().title(`§lExport ${exp.id} - page ${page + 1}/${pages}`);
  const from = page * BOXES_PER_PAGE;
  for (let i = from; i < Math.min(parts.length, from + BOXES_PER_PAGE); i++) {
    form.textField(i === from ? `§7Copy every box (select all, copy). Order does not matter.\n§fPart ${i + 1}/${parts.length}` : `§fPart ${i + 1}/${parts.length}`, "", { defaultValue: parts[i] });
  }
  form.submitButton(page + 1 < pages ? "Next page" : "Done");
  const res = await showForm(player, form);
  if (!res || res.canceled) return msg(player, `§7Export code closed at page ${page + 1}/${pages}. Run /export again to see it (a new export gets a new code).`);
  if (page + 1 < pages) return showBoxes(player, exp, parts, page + 1);
  msg(player, `§aThat was all ${parts.length} parts of export §e${exp.id}§a.`);
}

// -----------------------------------------------------------------------------
//  Import: finding parts
// -----------------------------------------------------------------------------
/** Text found on one item (Book & Quill / written book pages, or lore). */
export function itemText(item) {
  if (!item) return "";
  let text = "";
  try {
    const book = /** @type {any} */ (item.getComponent("minecraft:book"));
    if (book) text += (book.contents ?? []).map((p) => (typeof p === "string" ? p : "")).join("");
  } catch {}
  try {
    const lore = item.getLore();
    if (lore?.length) text += " " + T.loreToText(lore);
  } catch {}
  return text;
}

function containerTexts(container, out) {
  if (!container) return;
  for (let i = 0; i < container.size; i++) {
    let item;
    try {
      item = container.getItem(i);
    } catch {}
    if (!item) continue;
    const t = itemText(item);
    if (t.includes("TP1.")) out.push(t);
  }
}

/** Every TP1 text in the admin's inventory and in containers close by. */
function scanTexts(player) {
  const texts = [];
  containerTexts(/** @type {any} */ (player.getComponent("minecraft:inventory"))?.container, texts);
  const c = player.location;
  const d = player.dimension;
  for (let x = -SCAN_RADIUS; x <= SCAN_RADIUS; x++)
    for (let y = -3; y <= 3; y++)
      for (let z = -SCAN_RADIUS; z <= SCAN_RADIUS; z++) {
        let b;
        try {
          b = d.getBlock({ x: Math.floor(c.x) + x, y: Math.floor(c.y) + y, z: Math.floor(c.z) + z });
        } catch {}
        if (!b || !/chest|barrel|shulker|hopper|dispenser|dropper/.test(b.typeId)) continue;
        try {
          containerTexts(/** @type {any} */ (b.getComponent("minecraft:inventory"))?.container, texts);
        } catch {}
      }
  return texts;
}

/**
 * Group parts (from items + the pasted stage) by export.
 * @returns {{groups: T.Stage[], bad:number}}
 */
export function groupParts(texts, stage) {
  /** @type {Map<string, T.Stage>} */
  const groups = new Map();
  let bad = 0;
  const add = (parts) => {
    for (const p of parts) {
      const k = `${p.id}/${p.n}`;
      const r = T.addToStage(groups.get(k), [p]);
      if (r.stage) groups.set(k, r.stage);
    }
  };
  for (const t of texts) {
    const r = T.parseParts(t);
    bad += r.bad;
    add(r.parts);
  }
  if (stage) for (const [i, data] of Object.entries(stage.got)) add([{ id: stage.id, n: stage.n, i: Number(i), data }]);
  return { groups: [...groups.values()].sort((a, b) => T.missingParts(a).length - T.missingParts(b).length), bad };
}

// -----------------------------------------------------------------------------
//  Import: menu
// -----------------------------------------------------------------------------
export async function importMenu(player) {
  if (!guard(player)) return;
  const stage = loadStage();
  const { groups, bad } = groupParts(scanTexts(player), stage);
  const complete = groups.filter((g) => T.missingParts(g).length === 0);
  const ledger = importLedger();
  const last = [...ledger].reverse().find((e) => !e.undone);
  const lines = ["§7Looks in your inventory, chests within " + SCAN_RADIUS + " blocks and the code you pasted."];
  if (!groups.length) lines.push("", "§eNo export found yet.", "§7Hold the export books / stand at their chest, or paste the code.");
  for (const g of groups.slice(0, 4)) {
    const miss = T.missingParts(g);
    lines.push(`§fExport §e${g.id}§f: ${g.n - miss.length}/${g.n} parts ${miss.length ? `§c(missing ${miss.slice(0, 12).join(", ")}${miss.length > 12 ? "..." : ""})` : "§a(complete)"}`);
  }
  if (bad) lines.push(`§c${bad} damaged / cut-off part(s) ignored.`);
  if (stage) lines.push(`§7Pasted so far: ${Object.keys(stage.got).length}/${stage.n} parts of ${stage.id}.`);
  if (last) lines.push("", `§7Last import: §f${last.x} §7on ${new Date(last.t).toISOString().slice(0, 16).replace("T", " ")} UTC by ${last.by}.`);
  const buttons = [];
  const form = new ActionFormData().title("§lImport TierPvP data").body(lines.join("\n"));
  for (const g of complete.slice(0, 3)) {
    form.button(`§2Preview import ${g.id}\n§8Nothing changes until you confirm`, "textures/items/book_enchanted");
    buttons.push(() => previewImport(player, g));
  }
  form.button(`§0Paste code...\n§8${BOXES_PER_PAGE} boxes at a time`, "textures/items/paper");
  buttons.push(() => pasteMenu(player));
  if (stage) {
    form.button("§0Clear pasted code", "textures/blocks/barrier");
    buttons.push(() => {
      saveStage(undefined);
      msg(player, "§7Pasted code cleared.");
      return importMenu(player);
    });
  }
  if (last && backupInfo("before_import")) {
    form.button(`§cUndo last import (${last.x})\n§8Restores the backup made before it`, "textures/items/clock_item");
    buttons.push(() => undoImport(player, last));
  }
  form.button("§0How do I move data?", "textures/items/compass_item");
  buttons.push(async () => {
    await showForm(player, new ActionFormData().title("§lMoving data between worlds").body(HELP_TEXT).button("§0Back"));
    return importMenu(player);
  });
  form.button("§0Close");
  const res = await showForm(player, form);
  if (!res || res.canceled || res.selection === undefined || !guard(player)) return;
  const fn = buttons[res.selection];
  if (fn) return fn();
}

async function pasteMenu(player) {
  if (!guard(player)) return;
  const form = new ModalFormData().title("§lPaste export code");
  for (let i = 0; i < BOXES_PER_PAGE; i++) form.textField(i === 0 ? "§7Paste one part (TP1.....) per box, any order. Empty boxes are fine." : "", "TP1.");
  form.submitButton("Add");
  const res = await showForm(player, form);
  if (!res || res.canceled || !guard(player)) return importMenu(player);
  const text = (res.formValues ?? []).filter((v) => typeof v === "string").join(" ");
  const { parts, bad } = T.parseParts(text);
  let stage = loadStage();
  let r = T.addToStage(stage, parts, false);
  if (r.other.length) {
    const c = await showForm(
      player,
      new MessageFormData()
        .title("§lA different export")
        .body(`§eThese parts belong to export ${r.other[0]}, but you were pasting ${stage?.id}/${stage?.n}.\n§7Start over with the new export? (The old pasted parts are thrown away.)`)
        .button1("§cStart over")
        .button2("§0Keep the old one")
    );
    if (c && !c.canceled && c.selection === 0) r = T.addToStage(undefined, parts.filter((p) => `${p.id}/${p.n}` === r.other[0]), false);
  }
  stage = r.stage;
  if (stage) saveStage(stage);
  const miss = T.missingParts(stage);
  msg(player, `§7Added §a${r.added}§7, already had §f${r.dup}§7${bad ? `, §c${bad} damaged (cut off / mistyped - copy them again)` : ""}§7. ${stage ? (miss.length ? `Still missing ${miss.length}: ${miss.slice(0, 15).join(", ")}${miss.length > 15 ? "..." : ""}` : "§aAll parts are here!") : ""}`);
  if (stage && miss.length && r.added > 0) return pasteMenu(player);
  return importMenu(player);
}

// -----------------------------------------------------------------------------
//  Import: preview -> options -> confirm -> apply
// -----------------------------------------------------------------------------
const migrateForImport = (raw) => {
  const r = migrateProfile(raw, CONFIG.elo).profile;
  if (r && typeof r === "object") applyV22Defaults(r);
  return r;
};

/** Decode + validate a complete group. */
export function readGroup(g) {
  const payload = T.assemble(g);
  if (payload === undefined) return { ok: false, errors: ["Parts are missing."] };
  const d = T.decodePayload(payload);
  if (!d.ok) return { ok: false, errors: [/** @type {any} */ (d).error] };
  if (d.data?.id !== g.id) return { ok: false, errors: ["The parts do not match their export id."] };
  return T.validateExport(d.data, { migrate: migrateForImport, eloCfg: CONFIG.elo });
}

const POLICIES = [
  { id: "skip", label: "Keep this world's data (safest)" },
  { id: "replace", label: "Use the imported data" },
  { id: "higher", label: "Whichever has the higher Elo" },
];

async function previewImport(player, g) {
  if (!guard(player)) return;
  const v = readGroup(g);
  if (!v.ok || !v.export) {
    msg(player, `§cThis export cannot be imported: ${(v.errors ?? []).join(" ")}`);
    return;
  }
  const exp = v.export;
  flushAll();
  const dest = destination();
  const plan = T.planImport(exp, dest, { policy: "skip", eloCfg: CONFIG.elo });
  const conflicts = plan.items.filter((i) => i.action === "keep");
  const again = importLedger().find((e) => e.x === exp.id && !e.undone);
  const body = [
    `§fExport §e${exp.id}§f from ${dateText(exp.at)}${exp.label ? ` (${exp.label})` : ""}${exp.by ? ` by ${exp.by}` : ""}`,
    `§7Format v${exp.v}, made with TierPvP ${exp.app}. ${exp.profiles.length} valid profiles${v.invalid ? `, §c${v.invalid} damaged skipped§7` : ""}.`,
    again ? `§e! Already imported on ${new Date(again.t).toISOString().slice(0, 10)}. Importing again only changes what differs - stats are never added twice.` : "",
    "",
    `§a+ ${plan.counts.new} §fnew players §7(linked by name when they join this world)`,
    `§a+ ${plan.counts.fill} §fknown here but never played §7(get their imported stats)`,
    `§7= ${plan.counts.same} identical §7(nothing to do)`,
    `§e! ${conflicts.length} §fplayers have different stats in both worlds`,
    ...conflicts.slice(0, 8).map((i) => `§7  ${i.incoming.name}: here §f${i.existing?.elo} Elo/${i.existing?.games ?? 0} games§7, import §f${i.incoming.elo} Elo/${i.incoming.games} games`),
    conflicts.length > 8 ? `§7  ...and ${conflicts.length - 8} more` : "",
    `§7Playtime: ${plan.counts.playtime} player(s) get more time (the larger value is kept, never lowered).`,
    plan.counts.unlocks ? `§7Quests / titles / flashes: ${plan.counts.unlocks} kept player(s) get unlocks merged in (union - nothing removed, stats untouched).` : "",
    "",
    "§7Arenas, maps and this world's other settings are not touched.",
    ...(v.warnings ?? []).slice(0, 6).map((w) => `§8${w}`),
  ]
    .filter((l) => l !== "")
    .join("\n");
  const res = await showForm(player, new ActionFormData().title(`§lImport preview ${exp.id}`).body(body).button("§2Continue...\n§8Choose options, then confirm").button("§0Cancel"));
  if (!res || res.canceled || res.selection !== 0 || !guard(player)) return;
  const st = Object.keys(exp.settings).length;
  const opts = new ModalFormData()
    .title("§lImport options")
    .dropdown(`§fPlayers with different stats in both worlds (${conflicts.length})`, POLICIES.map((p) => p.label), { defaultValueIndex: 0 })
    .toggle(st ? `§fAlso import the server settings (${st}: game modes on/off, practice AI)` : "§8The export has no server settings", { defaultValue: false })
    .toggle("§fI understand: a backup is saved first and the import can be undone", { defaultValue: false })
    .submitButton("Next");
  const o = await showForm(player, opts);
  if (!o || o.canceled || !guard(player)) return;
  const [pi, withSettings, ok] = o.formValues ?? [];
  if (ok !== true) return msg(player, "§eImport cancelled: tick the backup box to continue.");
  /** @type {any} */
  const policy = POLICIES[typeof pi === "number" ? pi : 0]?.id ?? "skip";
  const final = T.planImport(exp, destination(), { policy, eloCfg: CONFIG.elo });
  const writes = final.items.filter((i) => i.action === "new" || i.action === "fill" || i.action === "replace" || i.unlocks).length;
  const c = await showForm(
    player,
    new MessageFormData()
      .title("§lConfirm import")
      .body(`§fWrite §e${writes}§f profile(s): ${final.counts.new} new, ${final.counts.fill} filled, ${final.counts.replace} replaced. ${final.counts.keep} kept as they are here${final.counts.unlocks ? ` (${final.counts.unlocks} get V2.4 unlocks merged)` : ""}.\n§fPlaytime raised for ${final.counts.playtime}.${withSettings && st ? "\n§fServer settings: imported." : ""}\n\n§7A backup ('Before last import') is saved first.`)
      .button1("§2Import")
      .button2("§0Cancel")
  );
  if (!c || c.canceled || c.selection !== 0 || !guard(player)) return;
  const done = applyImport(player.name, exp, final, withSettings === true && st > 0);
  sound(player, "random.levelup");
  msg(player, `§aImported export §e${exp.id}§a: ${done.written} profile(s) written, ${done.playtime} playtime(s) raised. §7Undo from /import if needed.`);
}

function destination() {
  const profiles = allProfiles();
  /** @type {Record<string, number>} */
  const playtime = {};
  for (const p of profiles) playtime[p.id] = storedPlaytime(p.id);
  return { profiles, playtime };
}

/**
 * Apply a confirmed plan. Backup first (profiles + playtime + settings).
 * @returns {{written:number, playtime:number}}
 */
export function applyImport(by, exp, plan, withSettings) {
  const t = Date.now();
  writeBackup("before_import");
  // Only the playtimes this import raises (undo takes exactly that amount back off).
  writeBackup(
    "before_import_pt",
    plan.items.filter((i) => (i.playtimeTo ?? 0) > (i.playtimeFrom ?? 0)).map((i) => JSON.stringify({ id: i.targetId, s: i.playtimeFrom ?? 0, to: i.playtimeTo }))
  );
  const settingsBefore = withSettings ? { ...settings() } : undefined;
  let written = 0;
  let pt = 0;
  for (const item of plan.items) {
    const p = T.profileToWrite(item, exp.id, new Date(t).toISOString());
    if (p) {
      if (item.action === "new" && p.imp) p.imp.created = true;
      importProfile(p);
      written++;
    }
    if ((item.playtimeTo ?? 0) > (item.playtimeFrom ?? 0)) {
      setPlaytime(item.targetId, item.playtimeTo ?? 0);
      pt++;
    }
  }
  if (withSettings) updateSettings(exp.settings);
  const ledger = importLedger();
  ledger.push({ x: exp.id, at: exp.at, t, by, counts: plan.counts, policy: plan.policy, settingsBefore });
  saveLedger(ledger);
  const stage = loadStage();
  if (stage?.id === exp.id) saveStage(undefined);
  console.log(`[TierPvP] ${by} imported export ${exp.id}: ${written} profiles written (${JSON.stringify(plan.counts)})`);
  for (const p of world.getAllPlayers()) updateNameTag(p);
  requestLeaderboardRefresh();
  return { written, playtime: pt };
}

async function undoImport(player, entry) {
  if (!guard(player)) return;
  const mins = Math.round((Date.now() - entry.t) / 60000);
  const c = await showForm(
    player,
    new MessageFormData()
      .title(`§lUndo import ${entry.x}?`)
      .body(`§fRestores every profile from the backup made ${mins} minute(s) ago, removes the players the import created (unless they have joined since) and puts playtime${entry.settingsBefore ? " and server settings" : ""} back.\n§cGames played since the import are lost for restored players.`)
      .button1("§cUndo import")
      .button2("§0Cancel")
  );
  if (!c || c.canceled || c.selection !== 0 || !guard(player)) return;
  const restored = restoreBackup("before_import");
  let removed = 0;
  let kept = 0;
  for (const p of allProfiles()) {
    if (p.imp?.x !== entry.x || !p.imp.created) continue;
    if (p.imp.link) {
      deleteProfile(p.id);
      clearPlaytime(p.id);
      removed++;
    } else kept++;
  }
  // Take back exactly what the import added; time played since is kept.
  for (const r of readBackup("before_import_pt")) {
    if (!r || typeof r.id !== "string" || typeof r.s !== "number" || typeof r.to !== "number") continue;
    if (!allProfiles().some((p) => p.id === r.id)) continue;
    setPlaytime(r.id, Math.max(r.s, storedPlaytime(r.id) - (r.to - r.s)));
  }
  if (entry.settingsBefore) updateSettings(entry.settingsBefore);
  const ledger = importLedger();
  const e = ledger.find((x) => x.t === entry.t && x.x === entry.x);
  if (e) e.undone = Date.now();
  saveLedger(ledger);
  for (const p of world.getAllPlayers()) updateNameTag(p);
  requestLeaderboardRefresh();
  console.log(`[TierPvP] ${player.name} undid import ${entry.x}: ${restored} restored, ${removed} removed, ${kept} kept (already joined)`);
  msg(player, `§aUndone: ${restored} profile(s) restored, ${removed} imported player(s) removed${kept ? `, ${kept} kept (they joined since - remove with /resetstats if needed)` : ""}.`);
}

