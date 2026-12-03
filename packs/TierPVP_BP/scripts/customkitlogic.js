// =============================================================================
//  V2.12 CUSTOM KITS - pure logic (no Minecraft APIs; fully unit-tested).
//
//  * Staff (DEV / MODERATOR) and the ADMIN design kits. Only the ADMIN can
//    approve / publish / deny / disable / remove. Nothing reaches ordinary
//    players before an explicit ADMIN approval, and no path (editing, import,
//    a code, a resubmission) can skip that step: every staff action ends in
//    status "pending"; only adminDecide() / adminPublish() can set "published".
//  * Everything is validated against a WHITELIST (items, counts, enchantments
//    per item type, armour, abilities = permanent effects). Anything else is
//    rejected with a readable reason - a stored or imported kit can never hold
//    an admin item (Death Note), a command / spawn item, TNT, crystals, lava...
//  * Kit codes: "TPK1-<base64url JSON>-<checksum>". They carry the kit
//    configuration only (never a status, creator or approval), so importing a
//    code always creates a NEW proposal that waits for the ADMIN.
// =============================================================================

export const CK_SCHEMA = 1;
export const CODE_PREFIX = "TPK1";
export const MAX_CUSTOM_KITS = 40;
export const MAX_ITEMS = 27;
export const MAX_EFFECTS = 4;
export const MAX_HISTORY = 12;
export const MAX_CODE_LENGTH = 12000;
export const CUSTOM_ID_PREFIX = "ck_";

/** @typedef {{id:string, ench?:Record<string,number>}} CkArmorPiece */
/** @typedef {{id:string, count:number, ench?:Record<string,number>}} CkItem */
/** @typedef {{id:string, amp:number}} CkEffect */
/**
 * @typedef {object} CkConfig      what a kit IS (this is what a code carries)
 * @property {number} s
 * @property {string} name
 * @property {string} desc
 * @property {string} style        intended playstyle
 * @property {string} notes        balance notes
 * @property {{head?:CkArmorPiece|null, chest?:CkArmorPiece|null, legs?:CkArmorPiece|null, feet?:CkArmorPiece|null}} armor
 * @property {CkItem[]} items
 * @property {CkEffect[]} fx       abilities = permanent effects (whitelisted)
 */
/**
 * @typedef {CkConfig & {id:string, status:string, by:string, at:number, rev:number, hist:{r:number,a:string,by:string,at:number,note?:string}[], fb?:string}} CustomKit
 *   status: "pending" | "published" | "denied" | "disabled"
 */

/** @typedef {{ok:boolean, kit?:any, why?:string}} CkResult  ok=false -> why */

export const STATUSES = Object.freeze(["pending", "published", "denied", "disabled"]);

// -----------------------------------------------------------------------------
//  Whitelists
// -----------------------------------------------------------------------------
export const ARMOR_SLOTS = Object.freeze(["head", "chest", "legs", "feet"]);
const PIECE = { head: "helmet", chest: "chestplate", legs: "leggings", feet: "boots" };
export const ARMOR_MATERIALS = Object.freeze(["leather", "chainmail", "iron", "golden", "diamond", "netherite"]);
export const PROT_TYPES = Object.freeze(["protection", "projectile_protection", "blast_protection", "fire_protection"]);

/** Enchantments allowed per armour slot (max level). Only ONE protection type per piece. */
const ARMOR_ENCH = {
  head: { protection: 4, projectile_protection: 4, blast_protection: 4, fire_protection: 4, unbreaking: 3, mending: 1, respiration: 3, aqua_affinity: 1, thorns: 3 },
  chest: { protection: 4, projectile_protection: 4, blast_protection: 4, fire_protection: 4, unbreaking: 3, mending: 1, thorns: 3 },
  legs: { protection: 4, projectile_protection: 4, blast_protection: 4, fire_protection: 4, unbreaking: 3, mending: 1, thorns: 3 },
  feet: { protection: 4, projectile_protection: 4, blast_protection: 4, fire_protection: 4, unbreaking: 3, mending: 1, thorns: 3, feather_falling: 4, depth_strider: 3 },
};

/** Enchantments per item category (max level) + groups of which only one may be used. */
const ENCH = {
  sword: { max: { sharpness: 5, smite: 5, bane_of_arthropods: 5, knockback: 2, fire_aspect: 2, looting: 3, unbreaking: 3, mending: 1 }, excl: [["sharpness", "smite", "bane_of_arthropods"]] },
  axe: { max: { sharpness: 5, smite: 5, bane_of_arthropods: 5, efficiency: 5, unbreaking: 3, mending: 1 }, excl: [["sharpness", "smite", "bane_of_arthropods"]] },
  mace: { max: { density: 5, breach: 4, smite: 5, bane_of_arthropods: 5, wind_burst: 3, fire_aspect: 2, unbreaking: 3, mending: 1 }, excl: [["density", "breach", "smite", "bane_of_arthropods"]] },
  spear: { max: { sharpness: 5, smite: 5, bane_of_arthropods: 5, lunge: 3, knockback: 2, fire_aspect: 2, looting: 3, unbreaking: 3, mending: 1 }, excl: [["sharpness", "smite", "bane_of_arthropods"]] },
  trident: { max: { impaling: 5, loyalty: 3, riptide: 3, channeling: 1, unbreaking: 3, mending: 1 }, excl: [["riptide", "loyalty"], ["riptide", "channeling"]] },
  bow: { max: { power: 5, punch: 2, flame: 1, infinity: 1, unbreaking: 3 }, excl: [] },
  crossbow: { max: { quick_charge: 3, multishot: 1, piercing: 4, unbreaking: 3 }, excl: [["multishot", "piercing"]] },
  tool: { max: { efficiency: 5, unbreaking: 3 }, excl: [] },
  plain: { max: { unbreaking: 3 }, excl: [] },
  none: { max: {}, excl: [] },
};

/**
 * Item whitelist: id (no namespace) -> [category, max count, label].
 * @type {Record<string, [string, number, string]>}
 */
export const ITEMS = Object.freeze({
  wooden_sword: ["sword", 1, "Wooden Sword"],
  stone_sword: ["sword", 1, "Stone Sword"],
  iron_sword: ["sword", 1, "Iron Sword"],
  golden_sword: ["sword", 1, "Golden Sword"],
  diamond_sword: ["sword", 1, "Diamond Sword"],
  netherite_sword: ["sword", 1, "Netherite Sword"],
  stone_axe: ["axe", 1, "Stone Axe"],
  iron_axe: ["axe", 1, "Iron Axe"],
  diamond_axe: ["axe", 1, "Diamond Axe"],
  netherite_axe: ["axe", 1, "Netherite Axe"],
  mace: ["mace", 1, "Mace"],
  iron_spear: ["spear", 1, "Iron Spear"],
  diamond_spear: ["spear", 1, "Diamond Spear"],
  netherite_spear: ["spear", 1, "Netherite Spear"],
  trident: ["trident", 1, "Trident"],
  bow: ["bow", 1, "Bow"],
  crossbow: ["crossbow", 1, "Crossbow"],
  shield: ["plain", 1, "Shield"],
  fishing_rod: ["plain", 1, "Fishing Rod"],
  diamond_pickaxe: ["tool", 1, "Diamond Pickaxe"],
  arrow: ["none", 64, "Arrows"],
  golden_apple: ["none", 64, "Golden Apples"],
  enchanted_golden_apple: ["none", 8, "Enchanted Golden Apples"],
  cooked_beef: ["none", 64, "Steak"],
  bread: ["none", 64, "Bread"],
  golden_carrot: ["none", 64, "Golden Carrots"],
  ender_pearl: ["none", 16, "Ender Pearls"],
  wind_charge: ["none", 64, "Wind Charges"],
  snowball: ["none", 16, "Snowballs"],
  egg: ["none", 16, "Eggs"],
  web: ["none", 16, "Cobwebs"],
  cobblestone: ["none", 64, "Cobblestone"],
  oak_planks: ["none", 64, "Oak Planks"],
  water_bucket: ["none", 1, "Water Bucket"],
});
export const ITEM_IDS = Object.freeze(Object.keys(ITEMS));

/** Never allowed - named explicitly so the reason is clear (everything not whitelisted is rejected anyway). */
export const FORBIDDEN = Object.freeze([
  "tierpvp:deathnote",
  "tpvp:event_note",
  "command_block",
  "chain_command_block",
  "repeating_command_block",
  "structure_block",
  "barrier",
  "tnt",
  "tnt_minecart",
  "end_crystal",
  "respawn_anchor",
  "lava_bucket",
  "flint_and_steel",
  "fire_charge",
  "elytra",
  "totem_of_undying",
  "bedrock",
  "spawn_egg",
]);

/** Kit totals (whole kit, all stacks): balance caps. */
export const TOTAL_CAPS = Object.freeze({ golden_apple: 64, enchanted_golden_apple: 8, ender_pearl: 16, wind_charge: 128, web: 16 });

/** Abilities = permanent effects for the whole fight: id -> max amplifier (0 = level I). */
export const EFFECTS = Object.freeze({ speed: 1, jump_boost: 1, haste: 1, strength: 0, resistance: 0, fire_resistance: 0, night_vision: 0, water_breathing: 0, slow_falling: 0, saturation: 0 });
export const EFFECT_IDS = Object.freeze(Object.keys(EFFECTS));

// -----------------------------------------------------------------------------
//  Normalising + validation
// -----------------------------------------------------------------------------
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const bare = (id) => String(id ?? "").trim().toLowerCase().replace(/^minecraft:/, "");

/** Text field: strip colour codes / control characters, trim, cut. */
export function cleanText(s, max) {
  return String(s ?? "")
    .replace(/§./g, "")
    .replace(/[\u0000-\u001f\u007f"\\]/g, "")
    .trim()
    .slice(0, max);
}

function isForbidden(id) {
  const b = bare(id);
  return FORBIDDEN.some((f) => b === f || b === bare(f)) || b.endsWith("_spawn_egg") || b.includes("command_block") || b.includes(":"); // any other namespace (custom / admin items) is never allowed
}

/** Check an enchantment map against an allowed table. @returns {string|undefined} problem */
function checkEnch(ench, table, excl, what) {
  if (ench === undefined) return undefined;
  if (!isObj(ench)) return `${what}: enchantments must be a list of name:level.`;
  for (const [k, v] of Object.entries(ench)) {
    if (!(k in table)) return `${what}: '${k}' is not allowed on this item.`;
    if (!Number.isInteger(v) || v < 1 || v > table[k]) return `${what}: ${k} level must be 1-${table[k]}.`;
  }
  for (const g of excl) if (g.filter((e) => e in ench).length > 1) return `${what}: ${g.filter((e) => e in ench).join(" + ")} can't be combined.`;
  return undefined;
}

/**
 * Validate + normalise a kit configuration (from the editor, storage or a code).
 * @returns {CkResult}
 */
export function validateConfig(raw) {
  if (!isObj(raw)) return { ok: false, why: "Not a kit." };
  if (raw.s !== undefined && raw.s !== CK_SCHEMA) return { ok: false, why: `Unsupported kit version ${raw.s} (this server reads version ${CK_SCHEMA}).` };
  const name = cleanText(raw.name, 24);
  if (name.length < 2) return { ok: false, why: "The kit needs a name (2-24 characters)." };
  if (!/^[A-Za-z0-9 _'!.-]+$/.test(name)) return { ok: false, why: "Name: letters, numbers, spaces and _ ' ! . - only." };
  /** @type {CkConfig} */
  const kit = { s: CK_SCHEMA, name, desc: cleanText(raw.desc, 120), style: cleanText(raw.style, 60), notes: cleanText(raw.notes, 200), armor: {}, items: [], fx: [] };
  // armour
  const armor = raw.armor === undefined ? {} : raw.armor;
  if (!isObj(armor)) return { ok: false, why: "Armour must be an object." };
  for (const k of Object.keys(armor)) if (!ARMOR_SLOTS.includes(k)) return { ok: false, why: `Unknown armour slot '${k}'.` };
  for (const slot of ARMOR_SLOTS) {
    const a = armor[slot];
    if (a === undefined || a === null) continue;
    if (!isObj(a)) return { ok: false, why: `Armour ${slot}: invalid.` };
    const id = bare(a.id);
    if (isForbidden(a.id)) return { ok: false, why: `Armour ${slot}: '${a.id}' is not allowed.` };
    const mat = ARMOR_MATERIALS.find((m) => id === `${m}_${PIECE[slot]}`);
    if (!mat) return { ok: false, why: `Armour ${slot}: '${a.id}' is not a ${PIECE[slot]} this server allows.` };
    const why = checkEnch(a.ench, ARMOR_ENCH[slot], [PROT_TYPES], `Armour ${slot}`);
    if (why) return { ok: false, why };
    // same house rule as the built-in kits (tools/validate.mjs): netherite armour is never enchanted
    if (mat === "netherite" && a.ench && Object.keys(a.ench).length) return { ok: false, why: `Armour ${slot}: netherite armour can't be enchanted on this server.` };
    kit.armor[slot] = a.ench && Object.keys(a.ench).length ? { id, ench: { ...a.ench } } : { id };
  }
  // items
  if (raw.items !== undefined && !Array.isArray(raw.items)) return { ok: false, why: "Items must be a list." };
  const items = raw.items ?? [];
  if (items.length > MAX_ITEMS) return { ok: false, why: `At most ${MAX_ITEMS} item stacks.` };
  const totals = {};
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!isObj(it)) return { ok: false, why: `Item ${i + 1}: invalid.` };
    if (isForbidden(it.id)) return { ok: false, why: `Item ${i + 1}: '${it.id}' is never allowed in a custom kit.` };
    const id = bare(it.id);
    const def = ITEMS[id];
    if (!def) return { ok: false, why: `Item ${i + 1}: '${it.id}' is not on the custom kit item list.` };
    const count = it.count === undefined ? 1 : it.count;
    if (!Number.isInteger(count) || count < 1 || count > def[1]) return { ok: false, why: `${def[2]}: amount must be 1-${def[1]}.` };
    const e = ENCH[def[0]];
    const why = checkEnch(it.ench, e.max, e.excl, def[2]);
    if (why) return { ok: false, why };
    totals[id] = (totals[id] ?? 0) + count;
    kit.items.push(it.ench && Object.keys(it.ench).length ? { id, count, ench: { ...it.ench } } : { id, count });
  }
  for (const [id, cap] of Object.entries(TOTAL_CAPS)) if ((totals[id] ?? 0) > cap) return { ok: false, why: `Too many ${ITEMS[id][2]} in total (max ${cap}).` };
  // abilities (effects)
  if (raw.fx !== undefined && !Array.isArray(raw.fx)) return { ok: false, why: "Abilities must be a list." };
  const fx = raw.fx ?? [];
  if (fx.length > MAX_EFFECTS) return { ok: false, why: `At most ${MAX_EFFECTS} abilities.` };
  const seen = new Set();
  for (const f of fx) {
    if (!isObj(f)) return { ok: false, why: "Ability: invalid." };
    const id = bare(f.id);
    if (!(id in EFFECTS)) return { ok: false, why: `Ability '${f.id}' is not supported.` };
    if (seen.has(id)) return { ok: false, why: `Ability '${id}' twice.` };
    seen.add(id);
    const amp = f.amp === undefined ? 0 : f.amp;
    if (!Number.isInteger(amp) || amp < 0 || amp > EFFECTS[id]) return { ok: false, why: `${id}: level must be I${EFFECTS[id] ? "-II" : " only"}.` };
    kit.fx.push({ id, amp });
  }
  if (!kit.items.length && !Object.keys(kit.armor).length) return { ok: false, why: "An empty kit can't be saved (add armour or items)." };
  return { ok: true, kit };
}

/** The configuration part of a stored kit (what a code carries). */
export function configOf(k) {
  return { s: CK_SCHEMA, name: k.name, desc: k.desc ?? "", style: k.style ?? "", notes: k.notes ?? "", armor: k.armor ?? {}, items: k.items ?? [], fx: k.fx ?? [] };
}

/**
 * Validate a STORED kit (config + workflow fields). Unknown extra fields are
 * kept as they are (never dropped). @returns {CustomKit|undefined}
 */
export function parseStored(raw) {
  if (!isObj(raw) || typeof raw.id !== "string" || !raw.id.startsWith(CUSTOM_ID_PREFIX)) return undefined;
  const v = validateConfig(raw);
  if (!v.ok) return undefined;
  const status = STATUSES.includes(raw.status) ? raw.status : "pending"; // unknown status = NOT published
  return { ...raw, ...v.kit, id: raw.id, status, by: cleanText(raw.by, 32) || "?", at: Number.isFinite(raw.at) ? raw.at : 0, rev: Number.isInteger(raw.rev) && raw.rev > 0 ? raw.rev : 1, hist: Array.isArray(raw.hist) ? raw.hist.slice(-MAX_HISTORY) : [], fb: typeof raw.fb === "string" ? cleanText(raw.fb, 200) : undefined };
}

// -----------------------------------------------------------------------------
//  Codes
// -----------------------------------------------------------------------------
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** UTF-8 bytes (the script runtime has no TextEncoder guarantee). */
function utf8(s) {
  const out = [];
  for (const ch of s) {
    let c = /** @type {number} */ (ch.codePointAt(0));
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}
function fromUtf8(b) {
  let s = "";
  for (let i = 0; i < b.length; ) {
    const c = b[i++];
    if (c < 0x80) s += String.fromCodePoint(c);
    else if (c < 0xe0) s += String.fromCodePoint(((c & 31) << 6) | (b[i++] & 63));
    else if (c < 0xf0) s += String.fromCodePoint(((c & 15) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63));
    else s += String.fromCodePoint(((c & 7) << 18) | ((b[i++] & 63) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63));
  }
  return s;
}
export function b64encode(str) {
  const b = utf8(str);
  let out = "";
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < b.length ? B64[(n >> 6) & 63] : "") + (i + 2 < b.length ? B64[n & 63] : "");
  }
  return out;
}
/** @returns {string|undefined} */
export function b64decode(s) {
  if (!/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) return undefined;
  const b = [];
  for (let i = 0; i < s.length; i += 4) {
    const v = [0, 1, 2, 3].map((j) => (i + j < s.length ? B64.indexOf(s[i + j]) : 0));
    const n = (v[0] << 18) | (v[1] << 12) | (v[2] << 6) | v[3];
    b.push((n >> 16) & 255);
    if (i + 2 < s.length) b.push((n >> 8) & 255);
    if (i + 3 < s.length) b.push(n & 255);
  }
  try {
    return fromUtf8(b);
  } catch {
    return undefined;
  }
}
/** FNV-1a 32-bit, hex (tamper / copy-error check - not security; the ADMIN review is). */
export function checksum(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** Kit -> copyable code (configuration only). */
export function encodeKit(k) {
  const body = b64encode(JSON.stringify(configOf(k)));
  return `${CODE_PREFIX}-${body}-${checksum(body)}`;
}

/**
 * Code -> validated configuration. Never carries a status / creator.
 * @returns {CkResult}
 */
export function decodeKit(code) {
  const c = String(code ?? "").replace(/\s+/g, "");
  if (!c) return { ok: false, why: "Paste a kit code first." };
  if (c.length > MAX_CODE_LENGTH) return { ok: false, why: "That code is too long." };
  const m = /^([A-Z0-9]+)-([A-Za-z0-9_-]+)-([0-9a-f]{8})$/.exec(c);
  if (!m) return { ok: false, why: "That is not a kit code (TPK1-...-checksum)." };
  if (m[1] !== CODE_PREFIX) return { ok: false, why: `Unsupported code version '${m[1]}'.` };
  if (checksum(m[2]) !== m[3]) return { ok: false, why: "The code is damaged or incomplete (checksum mismatch) - copy it again." };
  const json = b64decode(m[2]);
  if (json === undefined) return { ok: false, why: "The code is damaged (bad characters)." };
  let obj;
  try {
    obj = JSON.parse(json);
  } catch {
    return { ok: false, why: "The code is damaged (not a kit)." };
  }
  return validateConfig(obj);
}

// -----------------------------------------------------------------------------
//  Workflow (who may do what) - pure; customkits.js re-checks the live roles
// -----------------------------------------------------------------------------
/** @typedef {{name:string, admin:boolean, staff:boolean}} Actor */

export function canCreate(actor) {
  return !!actor && (actor.admin || actor.staff);
}
/** Only the ADMIN approves / publishes / denies / disables / removes - never staff (not even their own kit). */
export function canDecide(actor) {
  return !!actor && actor.admin === true;
}
/** Staff may edit their OWN kit while it is not published; the ADMIN may edit any kit. */
export function canEdit(actor, k) {
  if (!actor || !k) return false;
  if (actor.admin) return true;
  return actor.staff && cleanText(k.by, 32).toLowerCase() === cleanText(actor.name, 32).toLowerCase() && (k.status === "pending" || k.status === "denied");
}

/** Readable unique id: ck_<slug>_<base36 time>. */
export function newKitId(name, existing, at) {
  const slug = cleanText(name, 24).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 16) || "kit";
  let n = Math.max(0, Math.floor(at)) % 2176782336;
  let id = `${CUSTOM_ID_PREFIX}${slug}_${n.toString(36)}`;
  while (existing.includes(id)) id = `${CUSTOM_ID_PREFIX}${slug}_${(++n % 2176782336).toString(36)}`;
  return id;
}

const histPush = (k, a, by, at, note) => [...(k.hist ?? []), { r: k.rev, a, by: cleanText(by, 32), at, ...(note ? { note: cleanText(note, 200) } : {}) }].slice(-MAX_HISTORY);

/**
 * A NEW proposal (editor or imported code). Always "pending" - even when the
 * ADMIN creates it (the ADMIN then publishes it in a separate, explicit step).
 * @returns {CkResult}
 */
export function propose(actor, config, existingIds, at, source = "created") {
  if (!canCreate(actor)) return { ok: false, why: "Only DEV, MODERATOR or the ADMIN can create custom kits." };
  if (existingIds.length >= MAX_CUSTOM_KITS) return { ok: false, why: `The kit list is full (${MAX_CUSTOM_KITS}). The ADMIN can remove old kits.` };
  const v = validateConfig(config);
  if (!v.ok) return v;
  const id = newKitId(v.kit.name, existingIds, at);
  /** @type {CustomKit} */
  const kit = { ...v.kit, id, status: "pending", by: cleanText(actor.name, 32), at, rev: 1, hist: [] };
  kit.hist = histPush(kit, source, actor.name, at);
  return { ok: true, kit };
}

/**
 * Edit a kit's configuration. Staff edits keep / put it back to "pending"
 * (a denied kit can be fixed and resubmitted). An ADMIN edit keeps the status
 * (a published kit stays published with the new revision).
 * @returns {CkResult}
 */
export function edit(actor, k, config, at) {
  if (!canEdit(actor, k)) return { ok: false, why: actor?.admin ? "Not allowed." : "Staff can only edit their own kits that are not published." };
  const v = validateConfig(config);
  if (!v.ok) return v;
  const status = actor.admin ? k.status : "pending";
  const next = { ...k, ...v.kit, id: k.id, status, rev: k.rev + 1, fb: actor.admin ? k.fb : undefined };
  next.hist = histPush(next, actor.admin ? "admin edit" : "edited + resubmitted", actor.name, at);
  return { ok: true, kit: next };
}

/**
 * ADMIN decision. action: "approve" (publish) | "deny" | "disable" | "enable".
 * @returns {CkResult}
 */
export function decide(actor, k, action, at, feedback = "") {
  if (!canDecide(actor)) return { ok: false, why: "Only the ADMIN can approve, publish, deny or disable custom kits." };
  if (!k) return { ok: false, why: "Unknown kit." };
  const v = validateConfig(k); // a kit is re-validated at the moment it is published
  if (!v.ok) return { ok: false, why: `This kit is not valid any more: ${v.why}` };
  const to = { approve: "published", deny: "denied", disable: "disabled", enable: "published" }[action];
  if (!to) return { ok: false, why: "Unknown action." };
  if (action === "approve" && k.status === "published") return { ok: false, why: "Already published." };
  if (action === "enable" && k.status !== "disabled") return { ok: false, why: "Only a disabled kit can be enabled." };
  if (action === "disable" && k.status !== "published") return { ok: false, why: "Only a published kit can be disabled." };
  if (action === "deny" && k.status !== "pending") return { ok: false, why: "Only a pending proposal can be denied." };
  const next = { ...k, status: to, fb: action === "deny" ? cleanText(feedback, 200) || undefined : k.fb };
  next.hist = histPush(next, action, actor.name, at, action === "deny" ? feedback : "");
  return { ok: true, kit: next };
}

/** Kits players may pick (published only). */
export function playable(kits) {
  return kits.filter((k) => k.status === "published");
}

/** A kit that may still be HANDED OUT to someone already using it (published, or disabled mid-fight). */
export function servable(k) {
  return !!k && (k.status === "published" || k.status === "disabled");
}

/** Full readable description for review screens. */
export function describe(k) {
  const ench = (e) => (e && Object.keys(e).length ? ` §8(${Object.entries(e).map(([n, l]) => `${n.replace(/_/g, " ")} ${l}`).join(", ")})` : "");
  const lines = [`§f${k.name}${k.id ? ` §8${k.id}` : ""}`];
  if (k.status) lines.push(`§7Status: ${({ pending: "§ePENDING (waiting for the ADMIN)", published: "§aPUBLISHED", denied: "§cDENIED", disabled: "§8DISABLED" })[k.status] ?? k.status}${k.rev ? ` §8rev ${k.rev}` : ""}${k.by ? ` §8by ${k.by}` : ""}`);
  if (k.fb) lines.push(`§cADMIN feedback: §f${k.fb}`);
  if (k.desc) lines.push(`§7${k.desc}`);
  if (k.style) lines.push(`§6Playstyle: §f${k.style}`);
  if (k.notes) lines.push(`§eBalance notes: §f${k.notes}`);
  lines.push("", "§bArmour");
  for (const s of ARMOR_SLOTS) lines.push(`§8- §7${s}: ${k.armor?.[s] ? `§f${k.armor[s].id.replace(/_/g, " ")}${ench(k.armor[s].ench)}` : "§8none"}`);
  lines.push("", `§bItems (${k.items?.length ?? 0})`);
  for (const it of k.items ?? []) lines.push(`§8- §f${it.count}x ${ITEMS[it.id]?.[2] ?? it.id}${ench(it.ench)}`);
  lines.push("", "§bAbilities (permanent effects)");
  lines.push((k.fx ?? []).length ? (k.fx ?? []).map((f) => `§f${f.id.replace(/_/g, " ")} ${["I", "II", "III"][f.amp] ?? f.amp + 1}`).join("§7, ") : "§8none");
  return lines.join("\n");
}

/** Parse "sharpness:5, unbreaking 3" -> {sharpness:5, unbreaking:3}. @returns {Record<string,number>|string} map or a problem */
export function parseEnchText(s) {
  const t = String(s ?? "").trim();
  if (!t) return {};
  /** @type {Record<string, number>} */
  const out = {};
  for (const part of t.split(/[,;]+/)) {
    const m = /^\s*([a-z_ ]+?)\s*[: =]\s*(\d+)\s*$/i.exec(part);
    if (!m) return `Could not read '${part.trim()}' (use name:level, e.g. sharpness:5).`;
    out[m[1].trim().toLowerCase().replace(/\s+/g, "_")] = Number(m[2]);
  }
  return out;
}

/** Icon for menus (the first weapon). */
export function iconOf(k) {
  const w = (k.items ?? []).find((i) => ["sword", "axe", "mace", "spear", "trident", "bow", "crossbow"].includes(ITEMS[i.id]?.[0]));
  if (!w) return "textures/items/book_enchanted";
  if (w.id.endsWith("_spear")) return `textures/items/spear/${w.id}`;
  const map = { golden_sword: "gold_sword", wooden_sword: "wood_sword", bow: "bow_standby", crossbow: "crossbow_standby" };
  return `textures/items/${map[w.id] ?? w.id}`;
}

/**
 * The kit in the shape kits.js / kitapply.js use. Custom kits are FFA-only,
 * unrated (ffa.js) and get no perks or variants.
 */
export function toKitDef(k, inf = 20000000) {
  /** @type {Record<string, any>} */
  const armor = {};
  for (const s of ARMOR_SLOTS) if (k.armor?.[s]) armor[s] = { id: `minecraft:${k.armor[s].id}`, ench: k.armor[s].ench ? { ...k.armor[s].ench } : undefined };
  return {
    id: k.id,
    name: k.name,
    icon: iconOf(k),
    category: "custom",
    role: "Custom",
    desc: k.desc || "A custom kit approved by the ADMIN.",
    armor,
    items: (k.items ?? []).map((it, slot) => ({ slot, id: `minecraft:${it.id}`, count: it.count, ench: it.ench ? { ...it.ench } : undefined })),
    effects: (k.fx ?? []).map((f) => ({ id: f.id, amp: f.amp, dur: inf })),
    rules: { ffa: true, custom: true },
    custom: true,
  };
}

/** Is this a custom kit id? */
export function isCustomKitId(id) {
  return typeof id === "string" && id.startsWith(CUSTOM_ID_PREFIX);
}
