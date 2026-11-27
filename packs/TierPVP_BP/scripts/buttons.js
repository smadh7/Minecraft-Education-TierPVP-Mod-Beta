// =============================================================================
//  V2.4 secret quest "BUTTON LOVER": a red, a green and a blue button hidden
//  in the lobby. Positions are picked at random (from the gardens / corner
//  areas, only on free cells) every time the world starts. Pressing all
//  three (any order, any number of sessions) completes the secret quest.
//  The buttons are small coloured pedestals + a vanilla button; their cells
//  are journaled in a world property so the next start removes them first.
// =============================================================================
import { world, system, BlockPermutation } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { dim, sound, msg } from "./util.js";
import { pressSecretButton } from "./quests.js";

const KEY = "tpvp:buttons";

/** Colour -> pedestal + button blocks. */
export const SECRET_BUTTONS = [
  { color: "red", pedestal: "minecraft:red_concrete", button: "minecraft:mangrove_button" },
  { color: "green", pedestal: "minecraft:lime_concrete", button: "minecraft:warped_button" },
  { color: "blue", pedestal: "minecraft:blue_concrete", button: "minecraft:stone_button" },
];

/** Candidate areas (relative to the lobby centre, floor = lobby y). */
export const BUTTON_AREAS = [
  { name: "sw garden", x: [-43, -25], z: [25, 43] },
  { name: "se garden", x: [25, 43], z: [25, 43] },
  { name: "nw garden", x: [-42, -25], z: [-40, -25] },
  { name: "ne corner", x: [25, 42], z: [-32, -25] },
];

/**
 * Pick one random cell per button, each in a different area (pure).
 * @param {() => number} rnd
 * @param {(x:number, z:number) => boolean} free cell test (relative coords)
 * @returns {{color:string, x:number, z:number}[]}
 */
export function pickButtonCells(rnd, free, count = SECRET_BUTTONS.length) {
  const areas = [...BUTTON_AREAS];
  for (let i = areas.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [areas[i], areas[j]] = [areas[j], areas[i]];
  }
  const out = [];
  for (const b of SECRET_BUTTONS.slice(0, count)) {
    for (const a of areas.splice(0, 1)) {
      for (let tries = 0; tries < 30; tries++) {
        const x = a.x[0] + Math.floor(rnd() * (a.x[1] - a.x[0] + 1));
        const z = a.z[0] + Math.floor(rnd() * (a.z[1] - a.z[0] + 1));
        if (out.some((o) => Math.abs(o.x - x) < 3 && Math.abs(o.z - z) < 3)) continue;
        if (!free(x, z)) continue;
        out.push({ color: b.color, x, z });
        break;
      }
    }
  }
  return out;
}

function loadCells() {
  try {
    const raw = world.getDynamicProperty(KEY);
    const v = typeof raw === "string" ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** Remove the old buttons (only blocks we placed), place new ones. */
export function refreshSecretButtons() {
  const d = dim();
  const L = CONFIG.world.lobby;
  try {
    if (!d.isChunkLoaded({ x: L.x, y: L.y, z: L.z })) {
      system.runTimeout(() => refreshSecretButtons(), 200);
      return;
    }
  } catch {
    return;
  }
  for (const c of loadCells()) {
    try {
      const top = d.getBlock({ x: c.x, y: c.y + 1, z: c.z });
      const ped = d.getBlock({ x: c.x, y: c.y, z: c.z });
      const def = SECRET_BUTTONS.find((b) => b.color === c.color);
      if (def && top?.typeId === def.button) top.setPermutation(BlockPermutation.resolve("minecraft:air"));
      if (def && ped?.typeId === def.pedestal) ped.setPermutation(BlockPermutation.resolve("minecraft:air"));
    } catch {}
  }
  const y = L.y + 1; // pedestal cell (floor is L.y)
  const free = (rx, rz) => {
    try {
      const x = L.x + rx;
      const z = L.z + rz;
      const floor = d.getBlock({ x, y: L.y, z });
      const a = d.getBlock({ x, y, z });
      const b = d.getBlock({ x, y: y + 1, z });
      return !!floor && !floor.isAir && !floor.isLiquid && !!a?.isAir && !!b?.isAir;
    } catch {
      return false;
    }
  };
  const cells = pickButtonCells(Math.random, free).map((c) => ({ color: c.color, x: L.x + c.x, y, z: L.z + c.z }));
  const placed = [];
  for (const c of cells) {
    const def = SECRET_BUTTONS.find((b) => b.color === c.color);
    if (!def) continue;
    try {
      d.getBlock(c)?.setPermutation(BlockPermutation.resolve(def.pedestal));
      d.getBlock({ x: c.x, y: c.y + 1, z: c.z })?.setPermutation(BlockPermutation.resolve(def.button, { facing_direction: 1 }));
      placed.push(c);
    } catch {}
  }
  try {
    world.setDynamicProperty(KEY, placed.length ? JSON.stringify(placed) : undefined);
  } catch {}
}

world.afterEvents.buttonPush.subscribe((ev) => {
  const src = ev.source;
  if (!src || src.typeId !== "minecraft:player") return;
  const l = ev.block.location;
  const c = loadCells().find((b) => b.x === l.x && b.y + 1 === l.y && b.z === l.z);
  if (!c) return;
  const player = /** @type {any} */ (src);
  const isNew = pressSecretButton(player, c.color);
  sound(player, "random.orb", isNew ? 1.6 : 0.8, 0.6);
  if (isNew) {
    try {
      dim().spawnParticle("minecraft:villager_happy", { x: l.x + 0.5, y: l.y + 0.6, z: l.z + 0.5 });
    } catch {}
    msg(player, "§8*click* ...something, somewhere, was noted.");
  }
});
