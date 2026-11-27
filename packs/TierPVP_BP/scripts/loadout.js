// =============================================================================
//  V2.4 loadouts (pure module, unit tested in Node - no @minecraft imports).
//   * Mace kit variants: PERMA ELY / FIREWORKS / NO ELY.
//   * Per-kit hotbar / inventory layouts chosen by the player.
//   * Which potion effects survive a kill refill.
//  kitapply.js turns the result into real items.
// =============================================================================
import { CONFIG } from "./config.js";

const V = CONFIG.v24;

/** Inventory slots a layout may use (hotbar 0-8 + main inventory 9-35). */
export const MAX_SLOT = 35;

/** @typedef {{id:string, name:string, short:string, desc:string, icon:string}} MaceVariant */
/** @type {Record<string, MaceVariant>} */
export const MACE_VARIANTS = {
  perma: { id: "perma", name: "PERMA ELY", short: "Perma Ely", desc: "Permanent elytra. No fireworks, no timer, never runs out.", icon: "textures/items/elytra" },
  fireworks: { id: "fireworks", name: "FIREWORKS", short: "Fireworks", desc: `64 rockets. Full elytra that wears out after ~${V.mace.fireworksFlightSeconds}s of flight; a legit kill restores it.`, icon: "textures/items/fireworks" },
  noely: { id: "noely", name: "NO ELY", short: "No Ely", desc: "No elytra, no fireworks. Maces, pearls, wind charges and everything else.", icon: "textures/items/mace" },
};
export const MACE_VARIANT_IDS = Object.keys(MACE_VARIANTS);

/** A valid variant id (unknown / missing -> the default). */
export function cleanVariant(v) {
  return typeof v === "string" && MACE_VARIANTS[v] ? v : V.mace.defaultVariant;
}

/** The Mace variant a profile uses. */
export function maceVariantOf(profile) {
  return cleanVariant(profile?.mace);
}

/** Does this kit have selectable variants? */
export function hasVariants(kit) {
  return !!kit?.rules?.maceVariants;
}

/**
 * The kit's items for one variant (copies; the kit itself is never changed).
 * PERMA ELY: the kit as defined (elytra in slot 4, full durability).
 * FIREWORKS: elytra + 64 rockets in the hotbar (the hotbar totem moves to
 *            the first free inventory slot).
 * NO ELY:    the elytra is removed, nothing else changes.
 * @param {{items:any[], rules:any}} kit
 * @param {string} variant
 * @returns {any[]}
 */
export function variantItems(kit, variant) {
  const items = kit.items.map((i) => ({ ...i }));
  if (!hasVariants(kit)) return items;
  const v = cleanVariant(variant);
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
  if (v === "fireworks") {
    const used = new Set(items.map((i) => i.slot));
    let rocketSlot = 8;
    const blocker = items.find((i) => i.slot === rocketSlot);
    if (blocker) {
      let free = -1;
      for (let s = 9; s <= MAX_SLOT; s++) if (!used.has(s)) {
        free = s;
        break;
      }
      if (free >= 0) blocker.slot = free;
      else rocketSlot = -1;
    }
    if (rocketSlot >= 0) items.push({ slot: rocketSlot, id: "minecraft:firework_rocket", count: V.mace.fireworkRockets, name: "§eRockets", lore: ["§7Boost while gliding."] });
  }
  return items;
}

/** Storage key of a layout: one per kit, Mace one per variant (their items differ). */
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
 * @returns {Record<string, number>|undefined}
 */
export function cleanLayout(raw, defaultSlots) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const known = new Set(defaultSlots);
  /** @type {Record<string, number>} */
  const out = {};
  const taken = new Set();
  for (const [k, v] of Object.entries(raw)) {
    const from = Number(k);
    if (!Number.isInteger(from) || !known.has(from)) continue;
    if (!Number.isInteger(v) || v < 0 || v > MAX_SLOT || taken.has(v)) continue;
    out[String(from)] = v;
    taken.add(v);
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * Resolve the final slot of every default slot. Items the layout doesn't
 * mention keep their default slot unless a moved item took it; then they go
 * to the first free slot (hotbar first). Never two items in one slot.
 * @param {number[]} defaultSlots
 * @param {Record<string, number>|undefined} layout
 * @returns {Map<number, number>} default slot -> final slot
 */
export function resolveSlots(defaultSlots, layout) {
  const clean = cleanLayout(layout, defaultSlots) ?? {};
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
 * @param {{slot:number, from:number, count:number}[]} entries one per stack found (from = default slot)
 * @param {number[]} defaultSlots
 * @returns {{layout: Record<string, number>, missing: number[]}}
 */
export function layoutFromEntries(entries, defaultSlots) {
  const known = new Set(defaultSlots);
  /** @type {Map<number, {slot:number,count:number}>} */
  const best = new Map();
  for (const e of entries) {
    if (!known.has(e.from) || !Number.isInteger(e.slot) || e.slot < 0 || e.slot > MAX_SLOT) continue;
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
