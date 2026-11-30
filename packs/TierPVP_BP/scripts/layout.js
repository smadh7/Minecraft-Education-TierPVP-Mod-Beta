// =============================================================================
//  V2.4 kit layout editor (lobby only).
//
//  Two ways to edit, both saved per kit (Mace / Spear: per variant) in
//  profile.layouts and applied by applyKit() on EVERY give / refill:
//   1. Menu (V2.4.1 main way, works everywhere): select an item -> select a
//      slot -> confirm (swaps with what is there).
//   2. Drag & drop: the kit's items are put in your inventory (locked to the
//      inventory, so they can't be dropped), you arrange them like in a
//      chest. V2.4.1: saved after EVERY inventory change (+ every 2 s as a
//      safety net); items are found by a hidden lore tag and, if a client
//      strips lore, by item type. Finish with SNEAK twice, /layout done,
//      /spawn - or just join a game (it saves first).
//  RESTORE DEFAULTS deletes the layout. Only kit items move: armour, event
//  items and temporary items are never part of a layout.
//  V2.8: the OFFHAND is a layout slot (36). The kit's own offhand item
//  (shield / totem) can be moved into the inventory, and an offhand-capable
//  kit item (totem, shield, arrows, rockets) can be put into the offhand -
//  in the drag & drop editor (the real offhand slot is read on save) and in
//  the menu ("Offhand" in the slot list). Before V2.8 the editor never read
//  the offhand, so such a change was silently lost.
// =============================================================================
import { world, system, ItemLockMode, InputButton, ButtonState, EquipmentSlot } from "@minecraft/server";
import { session } from "./state.js";
import { profileOf, save } from "./data.js";
import { getKit } from "./kits.js";
import { makeItem, giveLobbyItems, onBeforeInventoryReset } from "./kitapply.js";
import { variantItems, variantOf, variantName, hasVariants, cleanVariant, layoutKey, resolveSlots, layoutFromEntries, isDefaultLayout, cleanLayout, OFFHAND_SLOT, offhandCapable } from "./loadout.js";
import { msg, sound, now, isValid } from "./util.js";

const MARK = "§8§o#layout:";

/** Items of a kit as the editor shows them (default slot, label). */
export function editorItems(kitId, variant) {
  const kit = getKit(kitId);
  if (!kit) return [];
  const pretty = (id) => id.replace("minecraft:", "").replace(/_/g, " ");
  const items = variantItems(kit, variant).map((i) => ({ from: i.slot, id: i.id, count: i.count ?? 1, name: (i.name ?? "").replace(/§./g, "") || pretty(i.id), data: i.data, ench: i.ench, src: i }));
  if (kit.rules.animal && !items.some((i) => i.from === 1)) items.push({ from: 1, id: "minecraft:wolf_spawn_egg", count: 1, name: "Animal egg", data: undefined, ench: undefined, src: { slot: 1, id: "minecraft:wolf_spawn_egg" } });
  // V2.8: the kit's offhand item is part of the layout (default slot 36).
  if (kit.offhand) items.push({ from: OFFHAND_SLOT, id: kit.offhand.id, count: kit.offhand.count ?? 1, name: pretty(kit.offhand.id), data: undefined, ench: kit.offhand.ench, src: { slot: OFFHAND_SLOT, id: kit.offhand.id, ench: kit.offhand.ench } });
  return items;
}

/** Default slots of a kit (+ the animal egg slot, + 36 for the kit's offhand item). */
export function defaultSlotsOf(kitId, variant) {
  return [...new Set(editorItems(kitId, variant).map((i) => i.from))];
}

/** V2.8: default slots whose item may sit in the offhand. */
export function offhandSlotsOf(kitId, variant) {
  return [...new Set(editorItems(kitId, variant).filter((i) => i.from === OFFHAND_SLOT || offhandCapable(i.id)).map((i) => i.from))];
}

/** The stored layout (cleaned) for a kit/variant. */
export function layoutOf(p, kitId, variant) {
  return cleanLayout(p.layouts?.[layoutKey(kitId, variant)], defaultSlotsOf(kitId, variant), offhandSlotsOf(kitId, variant));
}

/** Save (or delete when it changes nothing). @returns {boolean} changed */
export function storeLayout(p, kitId, variant, layout) {
  if (!p.layouts || typeof p.layouts !== "object") p.layouts = {};
  const key = layoutKey(kitId, variant);
  const clean = cleanLayout(layout, defaultSlotsOf(kitId, variant), offhandSlotsOf(kitId, variant));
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
export function moveItem(defaultSlots, layout, from, target, offhandOk = []) {
  const cur = resolveSlots(defaultSlots, layout, offhandOk);
  const oldSlot = cur.get(from);
  const out = /** @type {Record<string, number>} */ ({});
  for (const [f, s] of cur) out[String(f)] = s;
  if (oldSlot === undefined) return out;
  const okOff = (f) => f === OFFHAND_SLOT || offhandOk.includes(f);
  if (target === OFFHAND_SLOT && !okOff(from)) return out; // Bedrock won't hold it there
  for (const [f, s] of cur) {
    if (s !== target || f === from) continue;
    // V2.8: an item that can't be held in the offhand never swaps into it;
    // it takes the first free inventory slot instead.
    if (oldSlot === OFFHAND_SLOT && !okOff(f)) delete out[String(f)];
    else out[String(f)] = oldSlot;
  }
  out[String(from)] = target;
  return out;
}

export function slotLabel(s) {
  if (s === OFFHAND_SLOT) return "Offhand";
  return s < 9 ? `Hotbar ${s + 1}` : `Inventory ${s - 8}`;
}

/** Item id the editor puts in the inventory for an editor item (potions show as plain potions). */
export function editorStackId(it) {
  // V2.7: only potions are shown as plain potions; other aux-data items
  // (the Ranger's tipped arrows) keep their own item id.
  return it.data !== undefined && /potion$/.test(it.id) ? "minecraft:potion" : it.id;
}

/**
 * Work out which editor item each inventory stack is (pure, unit tested).
 * 1. Stacks with the hidden lore tag (`from`) are taken as they are.
 * 2. V2.4.1 fallback: stacks WITHOUT the tag (a client that strips lore)
 *    are matched by item id to editor items not found yet - the stack
 *    closest to that item's previous slot wins, so swapping two identical
 *    items can't scramble the layout.
 * @param {{slot:number, id:string, count:number, from?:number}[]} stacks
 * @param {{from:number, id:string, data?:number}[]} items editor items
 * @param {Map<number, number>} prevSlots default slot -> slot before this change
 * @returns {{slot:number, from:number, count:number}[]}
 */
export function identifyStacks(stacks, items, prevSlots = new Map()) {
  const out = [];
  const found = new Set();
  for (const st of stacks) {
    if (st.from === undefined || !items.some((i) => i.from === st.from)) continue;
    out.push({ slot: st.slot, from: st.from, count: st.count });
    found.add(st.from);
  }
  const loose = stacks.filter((st) => st.from === undefined);
  const open = items.filter((i) => !found.has(i.from));
  for (const it of open) {
    const want = editorStackId(it);
    const prev = prevSlots.get(it.from) ?? it.from;
    let best = -1;
    for (let k = 0; k < loose.length; k++) {
      if (loose[k].id !== want) continue;
      if (best < 0 || Math.abs(loose[k].slot - prev) < Math.abs(loose[best].slot - prev)) best = k;
    }
    if (best < 0) continue;
    const [st] = loose.splice(best, 1);
    out.push({ slot: st.slot, from: it.from, count: st.count });
  }
  return out;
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
  const v = hasVariants(kit) ? (variant ? cleanVariant(variant) : variantOf(profileOf(player), kit)) : undefined;
  giveLobbyItems(player); // clean inventory (saves an editor that was open)
  const inv = player.getComponent("minecraft:inventory")?.container;
  if (!inv) return false;
  inv.clearAll();
  const items = editorItems(kitId, v);
  const slots = resolveSlots(defaultSlotsOf(kitId, v), layoutOf(profileOf(player), kitId, v), offhandSlotsOf(kitId, v));
  const eq = player.getComponent("minecraft:equippable");
  try {
    eq?.setEquipment(EquipmentSlot.Offhand, undefined);
  } catch {}
  for (const it of items) {
    const label = it.data !== undefined ? `§d${it.name}` : it.src.name ?? undefined;
    try {
      const stack = makeItem(editorStackId(it), it.count, undefined, label, { lore: [...(it.src.lore ?? []), `${MARK}${it.from}`] });
      // V2.8: offhand-capable items are not locked, so they can be put into
      // (and taken out of) the offhand slot; the rest stay inventory-locked.
      // A dropped editor item is removed by the lobby drop sweep (it is only
      // an editor copy) and keeps its saved slot.
      stack.lockMode = it.from === OFFHAND_SLOT || offhandCapable(editorStackId(it)) ? ItemLockMode.none : ItemLockMode.inventory;
      const to = slots.get(it.from) ?? it.from;
      if (to === OFFHAND_SLOT) eq?.setEquipment(EquipmentSlot.Offhand, stack);
      else inv.setItem(to, stack);
    } catch (e) {
      console.warn(`[TierPvP] layout editor: ${it.id}: ${e}`);
    }
  }
  s.layoutEdit = { kitId, variant: v, since: now() };
  msg(player, `§aLayout editor: §f${kit.name}${v ? ` §7(${variantName(kit, v)})` : ""}§a. Move the items where you want them - every move is §fsaved§a.`);
  msg(player, "§7Finish: §fSNEAK twice§7, §e/layout done§7 or §e/spawn§7. Joining a game also saves first.");
  sound(player, "random.orb", 1.2);
  return true;
}

/** One editor stack as identifyStacks() wants it. */
function readStack(it, slot) {
  let lore = [];
  try {
    lore = it.getLore();
  } catch {}
  const tag = lore.find((l) => l.startsWith(MARK));
  const from = tag ? Number(tag.slice(MARK.length)) : undefined;
  return { slot, id: it.typeId, count: it.amount, from: Number.isInteger(from) ? from : undefined };
}

/** Read the arrangement from the inventory (+ offhand) and save it. @returns {boolean} changed */
export function saveInventoryEdit(player) {
  const s = session(player);
  const ed = s.layoutEdit;
  if (!ed) return false;
  const inv = player.getComponent("minecraft:inventory")?.container;
  if (!inv) return false;
  const stacks = [];
  for (let i = 0; i < Math.min(inv.size, 36); i++) {
    const it = inv.getItem(i);
    if (!it) continue;
    let lore = [];
    try {
      lore = it.getLore();
    } catch {}
    const tag = lore.find((l) => l.startsWith(MARK));
    const from = tag ? Number(tag.slice(MARK.length)) : undefined;
    stacks.push({ slot: i, id: it.typeId, count: it.amount, from: Number.isInteger(from) ? from : undefined });
  }
  // V2.8: the offhand slot is part of the layout too.
  try {
    const off = player.getComponent("minecraft:equippable")?.getEquipment(EquipmentSlot.Offhand);
    if (off) stacks.push(readStack(off, OFFHAND_SLOT));
  } catch {}
  const defaults = defaultSlotsOf(ed.kitId, ed.variant);
  const offOk = offhandSlotsOf(ed.kitId, ed.variant);
  const prev = layoutOf(profileOf(player), ed.kitId, ed.variant) ?? {};
  const entries = identifyStacks(stacks, editorItems(ed.kitId, ed.variant), resolveSlots(defaults, prev, offOk));
  const { layout } = layoutFromEntries(entries, defaults, offOk);
  // Items missing (e.g. still on the cursor) keep their saved slot.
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

// V2.4.1: save right after every inventory change (debounced: one save per
// player per few ticks, so dragging a stack around doesn't spam saves).
const pendingSave = new Set();
world.afterEvents.playerInventoryItemChange.subscribe((ev) => {
  const pl = ev.player;
  if (!session(pl).layoutEdit || pendingSave.has(pl.id)) return;
  pendingSave.add(pl.id);
  system.runTimeout(() => {
    pendingSave.delete(pl.id);
    if (!isValid(pl) || !session(pl).layoutEdit || session(pl).mode !== "lobby") return;
    if (saveInventoryEdit(pl)) {
      try {
        pl.onScreenDisplay.setActionBar("§aLayout saved §7- SNEAK twice or §e/layout done§7 to finish");
      } catch {}
    }
  }, 3);
});

// Autosave (safety net) + timeout + "left the lobby" safety.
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
