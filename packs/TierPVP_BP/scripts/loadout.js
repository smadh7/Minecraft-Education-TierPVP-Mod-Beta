// =============================================================================
//  V2.4 loadouts (pure module, unit tested in Node - no @minecraft imports).
//   * Mace kit variants: PERMA ELY / FIREWORKS / NO ELY.
//   * V2.4.1: the same three variants for the Spear kit (shared code).
//   * Per-kit hotbar / inventory layouts chosen by the player.
//   * Which potion effects survive a kill refill.
//  kitapply.js turns the result into real items.
// =============================================================================
import { CONFIG } from "./config.js";

const V = CONFIG.v24;

/** Inventory slots a layout may use (hotbar 0-8 + main inventory 9-35). */
export const MAX_SLOT = 35;
/**
 * V2.8: the offhand as a layout slot. Stored layouts use 36 for it (as a
 * target, and as the "default slot" key of the kit's own offhand item), so
 * V2.4-V2.7 layouts (0-35 only) stay valid unchanged.
 */
export const OFFHAND_SLOT = 36;
/** Highest slot number a stored layout may contain. */
export const LAYOUT_SLOT_MAX = OFFHAND_SLOT;

/** Items Bedrock accepts in the offhand (vanilla allow_off_hand items). */
const OFFHAND_ITEMS = new Set(["minecraft:shield", "minecraft:totem_of_undying", "minecraft:arrow", "minecraft:firework_rocket", "minecraft:nautilus_shell", "minecraft:map", "minecraft:filled_map", "minecraft:empty_map"]);
export function offhandCapable(id) {
  return OFFHAND_ITEMS.has(id);
}

/**
 * Default slots + which of them may go to the offhand, for a kit's items.
 * @param {{slot:number, id:string}[]} items variantItems() of the kit
 * @param {{offhand?:{id:string}, rules?:{animal?:boolean}}} kit
 * @returns {{defaults:number[], offhandOk:number[]}}
 */
export function layoutSlotsFor(kit, items) {
  const defaults = [...new Set([...items.map((i) => i.slot), ...(kit.rules?.animal ? [1] : []), ...(kit.offhand ? [OFFHAND_SLOT] : [])])];
  const offhandOk = [...new Set([...items.filter((i) => offhandCapable(i.id)).map((i) => i.slot), ...(kit.offhand ? [OFFHAND_SLOT] : [])])];
  return { defaults, offhandOk };
}

/** May the item whose default slot is `from` sit in `slot`? */
function slotAllowed(from, slot, offhandOk) {
  if (!Number.isInteger(slot) || slot < 0) return false;
  if (slot <= MAX_SLOT) return true;
  return slot === OFFHAND_SLOT && (from === OFFHAND_SLOT || offhandOk.includes(from));
}

/** @typedef {{id:string, name:string, short:string, desc:string, icon:string}} MaceVariant */
/** @type {Record<string, MaceVariant>} */
export const MACE_VARIANTS = {
  perma: { id: "perma", name: "PERMA ELY", short: "Perma Ely", desc: "Permanent elytra. No fireworks, no timer, never runs out.", icon: "textures/items/elytra" },
  fireworks: { id: "fireworks", name: "FIREWORKS", short: "Fireworks", desc: `64 rockets. Full elytra that wears out after ~${V.mace.fireworksFlightSeconds}s of flight; a legit kill restores it.`, icon: "textures/items/fireworks" },
  noely: { id: "noely", name: "NO ELY", short: "No Ely", desc: "No elytra, no fireworks. Maces, pearls, wind charges and everything else.", icon: "textures/items/mace" },
};
export const MACE_VARIANT_IDS = Object.keys(MACE_VARIANTS);

/**
 * V2.4.1: the Spear kit gets the same three variants (shared code). The
 * Spear never gets a mace and keeps its spears / enchantments in every variant;
 * NO ELY is the Spear kit exactly as it was before V2.4.1.
 * @type {Record<string, MaceVariant>}
 */
export const SPEAR_VARIANTS = {
  perma: { id: "perma", name: "PERMA ELY", short: "Perma Ely", desc: "Spear kit + a permanent elytra. No fireworks, no timer.", icon: "textures/items/elytra" },
  fireworks: { id: "fireworks", name: "FIREWORKS", short: "Fireworks", desc: `Spear kit + elytra + 64 rockets. The elytra wears out after ~${V.mace.fireworksFlightSeconds}s of flight; a legit kill restores it.`, icon: "textures/items/fireworks" },
  noely: { id: "noely", name: "NO ELY", short: "No Ely", desc: "The classic Spear kit: spears, sword, wind charges. No elytra.", icon: "textures/items/spear/diamond_spear" },
};
export const SPEAR_VARIANT_IDS = Object.keys(SPEAR_VARIANTS);

/** A valid variant id (unknown / missing -> the default). */
export function cleanVariant(v, fallback = V.mace.defaultVariant) {
  return typeof v === "string" && MACE_VARIANTS[v] ? v : fallback;
}

/** The Mace variant a profile uses. */
export function maceVariantOf(profile) {
  return cleanVariant(profile?.mace);
}

/** The Spear variant a profile uses (default NO ELY = the pre-V2.4.1 kit). */
export function spearVariantOf(profile) {
  return cleanVariant(profile?.spear, CONFIG.v241.spear.defaultVariant);
}

/** Which variant family a kit has: "mace", "spear" or "" (none). */
export function variantFamily(kit) {
  if (kit?.rules?.maceVariants) return "mace";
  if (kit?.rules?.spearVariants) return "spear";
  return "";
}

/** Does this kit have selectable variants? */
export function hasVariants(kit) {
  return !!variantFamily(kit);
}

/** The variant table of a kit (undefined = no variants). */
export function variantsFor(kit) {
  const f = variantFamily(kit);
  return f === "mace" ? MACE_VARIANTS : f === "spear" ? SPEAR_VARIANTS : undefined;
}

/** The variant a profile uses for this kit (undefined = the kit has none). */
export function variantOf(profile, kit) {
  const f = variantFamily(kit);
  return f === "mace" ? maceVariantOf(profile) : f === "spear" ? spearVariantOf(profile) : undefined;
}

/** Profile field that stores a family's choice. */
export function variantField(kit) {
  return /** @type {"mace"|"spear"|""} */ (variantFamily(kit));
}

/** Display name of a kit's variant ("" when the kit has none). */
export function variantName(kit, variant) {
  const t = variantsFor(kit);
  return t && variant ? t[cleanVariant(variant)].name : "";
}

/** First free inventory slot 9-35 (-1 = none). */
function firstFree(items) {
  const used = new Set(items.map((i) => i.slot));
  for (let s = 9; s <= MAX_SLOT; s++) if (!used.has(s)) return s;
  return -1;
}

/** Put `item` in `slot`; whatever was there moves to the first free inventory slot. */
function placeAt(items, slot, item) {
  const blocker = items.find((i) => i.slot === slot);
  if (blocker) {
    const free = firstFree(items);
    if (free < 0) return false;
    blocker.slot = free;
  }
  items.push({ ...item, slot });
  return true;
}

const SPEAR_ELYTRA = { id: "minecraft:elytra", count: 1 };

/**
 * The kit's items for one variant (copies; the kit itself is never changed).
 * Mace (V2.4, unchanged):
 *   PERMA ELY: the kit as defined (elytra in slot 4, full durability).
 *   FIREWORKS: elytra + 64 rockets in the hotbar (the hotbar totem moves to
 *              the first free inventory slot).
 *   NO ELY:    the elytra is removed, nothing else changes.
 * Spear (V2.4.1): the kit has no elytra of its own.
 *   PERMA ELY: + elytra in the hotbar (CONFIG.v241.spear.elytraSlot; the web
 *              moves to a free inventory slot).
 *   FIREWORKS: + elytra + 64 rockets in slot 8 (the steak moves).
 *   NO ELY:    the kit exactly as before.
 * @param {{items:any[], rules:any}} kit
 * @param {string} variant
 * @returns {any[]}
 */
export function variantItems(kit, variant) {
  const items = kit.items.map((i) => ({ ...i }));
  const family = variantFamily(kit);
  if (!family) return items;
  const v = cleanVariant(variant, family === "spear" ? CONFIG.v241.spear.defaultVariant : V.mace.defaultVariant);
  if (family === "spear") {
    if (v === "noely") return items;
    if (!items.some((i) => i.id === "minecraft:elytra")) placeAt(items, CONFIG.v241.spear.elytraSlot, SPEAR_ELYTRA);
  }
  const ely = items.find((i) => i.id === "minecraft:elytra");
  if (v === "noely") return items.filter((i) => i.id !== "minecraft:elytra");
  if (ely) {
    delete ely.durabilityLeft;
    if (v === "perma") {
      ely.name = "§bWinged Elytra §7(permanent)";
      ely.lore = ["§7Permanent flight.", "§7Never runs out."];
    } else {
      ely.name = "§bWinged Elytra §7(fireworks)";
      ely.lore = ["§7Full durability. Wears out after", `§7~${V.mace.fireworksFlightSeconds}s of flight. Legit kills restore it.`];
    }
  }
  if (v === "fireworks") placeAt(items, 8, { id: "minecraft:firework_rocket", count: V.mace.fireworkRockets, name: "§eRockets", lore: ["§7Boost while gliding."] });
  return items;
}

/** Storage key of a layout: one per kit; Mace / Spear one per variant (their items differ). */
export function layoutKey(kitId, variant = undefined) {
  return variant ? `${kitId}:${cleanVariant(variant)}` : kitId;
}

/**
 * Clean a stored layout against the item slots of the kit.
 * A layout maps an item's DEFAULT slot to the slot the player wants it in.
 * Invalid entries (unknown items, out-of-range or duplicate target slots)
 * are dropped; returns undefined if nothing valid is left.
 * @param {any} raw
 * @param {number[]} defaultSlots slots the kit's items use by default
 * @param {number[]} [offhandOk] V2.8: default slots whose item may go to the offhand (36)
 * @returns {Record<string, number>|undefined}
 */
export function cleanLayout(raw, defaultSlots, offhandOk = []) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const known = new Set(defaultSlots);
  /** @type {Record<string, number>} */
  const out = {};
  const taken = new Set();
  for (const [k, v] of Object.entries(raw)) {
    const from = Number(k);
    if (!Number.isInteger(from) || !known.has(from)) continue;
    if (!slotAllowed(from, v, offhandOk) || taken.has(v)) continue;
    out[String(from)] = v;
    taken.add(v);
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * Resolve the final slot of every default slot. Items the layout doesn't
 * mention keep their default slot unless a moved item took it; then they go
 * to the first free slot (hotbar first). Never two items in one slot.
 * The offhand (36) is only ever used by the kit's own offhand item (default)
 * or an offhand-capable item the player put there - never as a fallback.
 * @param {number[]} defaultSlots
 * @param {Record<string, number>|undefined} layout
 * @param {number[]} [offhandOk]
 * @returns {Map<number, number>} default slot -> final slot
 */
export function resolveSlots(defaultSlots, layout, offhandOk = []) {
  const clean = cleanLayout(layout, defaultSlots, offhandOk) ?? {};
  const map = new Map();
  const used = new Set();
  for (const from of defaultSlots) {
    const to = clean[String(from)];
    if (to !== undefined) {
      map.set(from, to);
      used.add(to);
    }
  }
  const rest = defaultSlots.filter((s) => !map.has(s));
  // First pass: unmoved items keep their default slot when it is still free.
  const homeless = [];
  for (const from of rest) {
    if (!used.has(from)) {
      map.set(from, from);
      used.add(from);
    } else homeless.push(from);
  }
  for (const from of homeless) {
    let free = 0;
    while (used.has(free) && free <= MAX_SLOT) free++;
    if (free > MAX_SLOT) continue; // cannot happen with <= 36 items
    map.set(from, free);
    used.add(free);
  }
  return map;
}

/**
 * Turn what the player arranged in the editor into a layout.
 * @param {{slot:number, from:number, count:number}[]} entries one per stack found (from = default slot; slot 36 = offhand)
 * @param {number[]} defaultSlots
 * @param {number[]} [offhandOk]
 * @returns {{layout: Record<string, number>, missing: number[]}}
 */
export function layoutFromEntries(entries, defaultSlots, offhandOk = []) {
  const known = new Set(defaultSlots);
  /** @type {Map<number, {slot:number,count:number}>} */
  const best = new Map();
  for (const e of entries) {
    if (!known.has(e.from) || !slotAllowed(e.from, e.slot, offhandOk)) continue;
    const prev = best.get(e.from);
    // A split stack: the biggest part decides (ties: the lower slot).
    if (!prev || e.count > prev.count || (e.count === prev.count && e.slot < prev.slot)) best.set(e.from, { slot: e.slot, count: e.count });
  }
  /** @type {Record<string, number>} */
  const layout = {};
  const taken = new Set();
  for (const from of defaultSlots) {
    const b = best.get(from);
    if (!b || taken.has(b.slot)) continue;
    layout[String(from)] = b.slot;
    taken.add(b.slot);
  }
  const missing = defaultSlots.filter((s) => layout[String(s)] === undefined);
  return { layout, missing };
}

/** True if the layout changes nothing (all items in their default slots). */
export function isDefaultLayout(layout) {
  if (!layout) return true;
  return Object.entries(layout).every(([k, v]) => Number(k) === v);
}

// -----------------------------------------------------------------------------
//  Potion effects across a kill refill
// -----------------------------------------------------------------------------
/**
 * Effects that must NOT be carried over:
 *  - instant / saturation: one-shot effects (nothing to keep),
 *  - absorption: re-adding it would refill the golden hearts (a free heal).
 */
export const NEVER_KEEP = new Set(["instant_health", "instant_damage", "saturation", "absorption"]);

/**
 * Which effects to put back after the kit refill, with their EXACT remaining
 * time and level (never extended, never stacked).
 * @param {{id:string, duration:number, amplifier:number}[]} effects snapshot taken right before the refill
 * @param {{kitEffects?: Iterable<string>, eventOwned?: (id:string) => boolean}} opts
 */
export function effectsToKeep(effects, opts = {}) {
  const kit = new Set([...(opts.kitEffects ?? [])].map(shortId));
  const out = [];
  const seen = new Set();
  for (const e of effects ?? []) {
    const id = shortId(e?.id);
    if (!id || seen.has(id)) continue;
    if (NEVER_KEEP.has(id)) continue;
    if (kit.has(id)) continue; // the kit hands it out again itself
    if (opts.eventOwned?.(id)) continue; // the event re-grants it (Murderer, Sniper, Cosmic...)
    const duration = Math.floor(Number(e.duration));
    if (!Number.isFinite(duration) || duration <= 1) continue;
    const amplifier = Math.max(0, Math.floor(Number(e.amplifier) || 0));
    seen.add(id);
    out.push({ id, duration, amplifier });
  }
  return out;
}

export function shortId(id) {
  return typeof id === "string" ? id.replace(/^minecraft:/, "") : "";
}
