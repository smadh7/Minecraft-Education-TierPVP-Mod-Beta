// =============================================================================
//  V2.4 kit layout editor (lobby only).
//
//  Two ways to edit, both saved per kit (Mace: per variant) in
//  profile.layouts and applied by applyKit() on EVERY give / refill:
//   1. Drag & drop: the kit's items are put in your inventory (locked to the
//      inventory, so they can't be dropped), you arrange them like in a
//      chest, it autosaves every 2 s. Finish with SNEAK twice, /layout done,
//      /spawn - or just join a game (it saves first).
//   2. Menu: pick an item, then pick its slot (swaps with what is there).
//  RESTORE DEFAULTS deletes the layout. Only kit items move: armour,
//  offhand, event items and temporary items are never part of a layout.
// =============================================================================
import { world, system, ItemLockMode, InputButton, ButtonState } from "@minecraft/server";
import { session } from "./state.js";
import { profileOf, save } from "./data.js";
import { getKit } from "./kits.js";
import { makeItem, giveLobbyItems, onBeforeInventoryReset } from "./kitapply.js";
import { variantItems, hasVariants, maceVariantOf, layoutKey, resolveSlots, layoutFromEntries, isDefaultLayout, cleanLayout, MACE_VARIANTS } from "./loadout.js";
import { msg, sound, now, isValid } from "./util.js";

const MARK = "§8§o#layout:";

/** Items of a kit as the editor shows them (default slot, label). */
export function editorItems(kitId, variant) {
  const kit = getKit(kitId);
  if (!kit) return [];
  const pretty = (id) => id.replace("minecraft:", "").replace(/_/g, " ");
  const items = variantItems(kit, variant).map((i) => ({ from: i.slot, id: i.id, count: i.count ?? 1, name: (i.name ?? "").replace(/§./g, "") || pretty(i.id), data: i.data, ench: i.ench, src: i }));
  if (kit.rules.animal && !items.some((i) => i.from === 1)) items.push({ from: 1, id: "minecraft:wolf_spawn_egg", count: 1, name: "Animal egg", data: undefined, ench: undefined, src: { slot: 1, id: "minecraft:wolf_spawn_egg" } });
  return items;
}

/** Default slots of a kit (+ the animal egg slot). */
export function defaultSlotsOf(kitId, variant) {
  return [...new Set(editorItems(kitId, variant).map((i) => i.from))];
}

/** The stored layout (cleaned) for a kit/variant. */
export function layoutOf(p, kitId, variant) {
  return cleanLayout(p.layouts?.[layoutKey(kitId, variant)], defaultSlotsOf(kitId, variant));
}

/** Save (or delete when it changes nothing). @returns {boolean} changed */
export function storeLayout(p, kitId, variant, layout) {
  if (!p.layouts || typeof p.layouts !== "object") p.layouts = {};
  const key = layoutKey(kitId, variant);
  const clean = cleanLayout(layout, defaultSlotsOf(kitId, variant));
  const before = JSON.stringify(p.layouts[key] ?? null);
  if (!clean || isDefaultLayout(clean)) delete p.layouts[key];
  else p.layouts[key] = clean;
  return before !== JSON.stringify(p.layouts[key] ?? null);
}

/**
 * Move one item (by default slot) to a target slot. Whatever sits in the
 * target slot swaps into the item's old slot - so no slot is ever used twice.
 * @returns {Record<string, number>} the new full layout
 */
export function moveItem(defaultSlots, layout, from, target) {
  const cur = resolveSlots(defaultSlots, layout);
  const oldSlot = cur.get(from);
  const out = /** @type {Record<string, number>} */ ({});
  for (const [f, s] of cur) out[String(f)] = s;
  if (oldSlot === undefined) return out;
  for (const [f, s] of cur) if (s === target && f !== from) out[String(f)] = oldSlot;
  out[String(from)] = target;
  return out;
}

export function slotLabel(s) {
  return s < 9 ? `Hotbar ${s + 1}` : `Inventory ${s - 8}`;
}

// -----------------------------------------------------------------------------
//  Drag & drop editor
// -----------------------------------------------------------------------------
/** Start editing a kit's layout in the real inventory. */
export function startInventoryEdit(player, kitId, variant) {
  const s = session(player);
  if (s.mode !== "lobby" || s.queueKit) {
    msg(player, "§cThe layout editor works in the lobby, when you are not queued.");
    return false;
  }
  const kit = getKit(kitId);
  if (!kit) return false;
  const v = hasVariants(kit) ? variant ?? maceVariantOf(profileOf(player)) : undefined;
  giveLobbyItems(player); // clean inventory (saves an editor that was open)
  const inv = player.getComponent("minecraft:inventory")?.container;
  if (!inv) return false;
  inv.clearAll();
  const items = editorItems(kitId, v);
  const slots = resolveSlots(defaultSlotsOf(kitId, v), layoutOf(profileOf(player), kitId, v));
  for (const it of items) {
    const label = it.data !== undefined ? `§d${it.name}` : it.src.name ?? undefined;
    try {
      const stack = makeItem(it.data !== undefined ? "minecraft:potion" : it.id, it.count, undefined, label, { lore: [...(it.src.lore ?? []), `${MARK}${it.from}`] });
      stack.lockMode = ItemLockMode.inventory;
      inv.setItem(slots.get(it.from) ?? it.from, stack);
    } catch (e) {
      console.warn(`[TierPvP] layout editor: ${it.id}: ${e}`);
    }
  }
  s.layoutEdit = { kitId, variant: v, since: now() };
  msg(player, `§aLayout editor: §f${kit.name}${v ? ` §7(${MACE_VARIANTS[v].name})` : ""}§a. Move the items where you want them - it §fautosaves§a.`);
  msg(player, "§7Finish: §fSNEAK twice§7, §e/layout done§7 or §e/spawn§7. Joining a game also saves first.");
  sound(player, "random.orb", 1.2);
  return true;
}

/** Read the arrangement from the inventory and save it. @returns {boolean} changed */
export function saveInventoryEdit(player) {
  const s = session(player);
  const ed = s.layoutEdit;
  if (!ed) return false;
  const inv = player.getComponent("minecraft:inventory")?.container;
  if (!inv) return false;
  const entries = [];
  for (let i = 0; i < Math.min(inv.size, 36); i++) {
    const it = inv.getItem(i);
    if (!it) continue;
    let lore = [];
    try {
      lore = it.getLore();
    } catch {}
    const tag = lore.find((l) => l.startsWith(MARK));
    if (!tag) continue;
    entries.push({ slot: i, from: Number(tag.slice(MARK.length)), count: it.amount });
  }
  const defaults = defaultSlotsOf(ed.kitId, ed.variant);
  const { layout } = layoutFromEntries(entries, defaults);
  // Items missing (e.g. still on the cursor) keep their saved slot.
  const prev = layoutOf(profileOf(player), ed.kitId, ed.variant) ?? {};
  const merged = { ...layout };
  const used = new Set(Object.values(layout));
  for (const [f, sl] of Object.entries(prev)) if (merged[f] === undefined && !used.has(sl)) merged[f] = sl;
  const p = profileOf(player);
  const changed = storeLayout(p, ed.kitId, ed.variant, merged);
  if (changed) save(p);
  return changed;
}

/** End the drag & drop editor. */
export function finishInventoryEdit(player, silent = false) {
  const s = session(player);
  if (!s.layoutEdit) {
    if (!silent) msg(player, "§7The layout editor is not open.");
    return false;
  }
  saveInventoryEdit(player);
  const kit = getKit(s.layoutEdit.kitId);
  s.layoutEdit = undefined;
  if (isValid(player)) {
    giveLobbyItems(player);
    if (!silent) {
      msg(player, `§aLayout saved for §f${kit?.name ?? "the kit"}§a. It is used every time you get the kit.`);
      sound(player, "random.levelup", 1.4, 0.5);
    }
  }
  return true;
}

// Saves before ANY inventory wipe (joining a game, /spawn, death...).
onBeforeInventoryReset((player) => {
  const s = session(player);
  if (!s.layoutEdit) return;
  saveInventoryEdit(player);
  s.layoutEdit = undefined;
});

// Autosave + timeout + "left the lobby" safety.
system.runInterval(() => {
  const t = now();
  for (const pl of world.getAllPlayers()) {
    const s = session(pl);
    if (!s.layoutEdit) continue;
    if (s.mode !== "lobby") {
      s.layoutEdit = undefined;
      continue;
    }
    if (saveInventoryEdit(pl)) {
      try {
        pl.onScreenDisplay.setActionBar("§aLayout autosaved §7- SNEAK twice to finish");
      } catch {}
    }
    if (t - s.layoutEdit.since > 20 * 60 * 5) finishInventoryEdit(pl);
  }
}, 40);

/** Double-sneak to finish. */
const lastSneak = new Map();
world.afterEvents.playerButtonInput.subscribe(
  (ev) => {
    const s = session(ev.player);
    if (!s.layoutEdit) return;
    const t = now();
    const prev = lastSneak.get(ev.player.id) ?? -100;
    lastSneak.set(ev.player.id, t);
    if (t - prev <= 12) {
      lastSneak.delete(ev.player.id);
      finishInventoryEdit(ev.player);
    }
  },
  { buttons: [InputButton.Sneak], state: ButtonState.Pressed },
);
