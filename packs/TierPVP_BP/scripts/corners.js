// =============================================================================
//  V2.8 lobby corners runtime (rules: cornerlogic.js). Spawns / keeps the
//  corner entities (statues + billboard), rotates the billboard pictures,
//  tracks who watched them, handles the statues being tapped / hit.
//  Nothing here touches blocks: the built lobby is never cleared or rebuilt.
// =============================================================================
import { readJsonProp } from "./safestore.js";
import { world, system } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { dim, isValid, msg, sound, now, title } from "./util.js";
import { session } from "./state.js";
import { profileOf, save } from "./data.js";
import { grantUnlocks, hasTitle, hasCompanion } from "./cosmetics.js";
import { giveTempCompanions } from "./companion.js";
import { addHoloText, addLiveHolos } from "./lobby.js";
import { announceUnlocks } from "./quests.js";
import { CORNER_ENTITIES, BRAINROT_BOX, inCorner, boardAt, noteSeen, knock, duoLine, BOARD_COUNT } from "./cornerlogic.js";

const W = CONFIG.world;
const C = () => CONFIG.v28.corners;
export const CORNER_TAG = "tpvp_corner";
const VOTES_KEY = "tpvp:duovotes";
const PET = "tpvp:pet";
const BOARD = "tpvp:billboard";

function rel(loc) {
  return { x: loc.x - W.lobby.x, y: loc.y - W.lobby.y, z: loc.z - W.lobby.z };
}
function lobbyLoaded() {
  try {
    return dim().isChunkLoaded({ x: W.lobby.x, y: W.lobby.y, z: W.lobby.z });
  } catch {
    return false;
  }
}

function readVotes() {
  try {
    const v = JSON.parse(String(world.getDynamicProperty(VOTES_KEY) ?? "{}"));
    return { a: Number.isInteger(v.a) ? v.a : 0, b: Number.isInteger(v.b) ? v.b : 0 };
  } catch {
    return { a: 0, b: 0 };
  }
}

addHoloText((id) => {
  if (id === "brainrot") return ["§d§lBRAINROT", "§7Watch every picture on the board", "§7...then knock on the log statue §e3x", "§8(lobby corner - just for fun)"].join("\n");
  if (id === "duo") return ["§6§lTRUMP §fvs §9§lNETANYAHU", "§7Tap a statue: both follow you for a while", duoLine(readVotes()), "§8(lobby only, temporary)"].join("\n");
  if (id === "vows") return ["§6§lKING OF VOWS", "§7Binding Vows"].join("\n");
  return undefined;
});
addLiveHolos(["duo"]);

let boardIdx = -1;
/** Keep exactly one of each corner entity, at its place; rotate the board. */
function refreshCorners() {
  if (!lobbyLoaded()) return;
  const d = dim();
  const centre = { x: W.lobby.x, y: W.lobby.y, z: W.lobby.z };
  let existing = [];
  try {
    existing = [...d.getEntities({ type: PET, location: centre, maxDistance: 80, tags: [CORNER_TAG] }), ...d.getEntities({ type: BOARD, location: centre, maxDistance: 80, tags: [CORNER_TAG] })];
  } catch {
    return;
  }
  const idx = boardAt(system.currentTick, C().rotateSeconds * 20);
  for (const def of CORNER_ENTITIES) {
    const tag = `${CORNER_TAG}_${def.id}`;
    const mine = existing.filter((e) => isValid(e) && e.hasTag(tag));
    for (const extra of mine.slice(1)) {
      try {
        extra.remove();
      } catch {}
    }
    const loc = { x: W.lobby.x + def.x, y: W.lobby.y + def.y, z: W.lobby.z + def.z };
    const face = { x: W.lobby.x + def.face.x, y: loc.y, z: W.lobby.z + def.face.z };
    let e = mine[0];
    if (!e) {
      try {
        e = d.spawnEntity(def.kind === "board" ? BOARD : PET, loc);
        e.addTag(CORNER_TAG);
        e.addTag(tag);
        if (def.kind === "pet") {
          e.triggerEvent(`tpvp:variant_${def.variant}`);
          e.triggerEvent("tpvp:statue");
          if (def.action) e.setDynamicProperty("tpvp:corner", def.action);
        } else e.triggerEvent("tpvp:big");
        e.teleport(loc, { facingLocation: face });
      } catch {
        continue;
      }
    }
    try {
      if (def.name && e.nameTag !== def.name) e.nameTag = def.name;
      const l = e.location;
      if ((l.x - loc.x) ** 2 + (l.y - loc.y) ** 2 + (l.z - loc.z) ** 2 > 0.5) e.teleport(loc, { facingLocation: face });
      if (def.kind === "board" && idx !== boardIdx) e.triggerEvent(`tpvp:variant_${idx}`);
    } catch {}
  }
  boardIdx = idx;
}
system.runInterval(refreshCorners, 20);

// Watching the board: players inside the corner, looking roughly at it.
system.runInterval(() => {
  if (boardIdx < 0) return;
  for (const pl of world.getAllPlayers()) {
    try {
      const s = session(pl);
      if (s.mode !== "lobby") continue;
      const r = rel(pl.location);
      if (r.y < -2 || r.y > 12 || !inCorner(r, BRAINROT_BOX)) continue;
      const v = pl.getViewDirection();
      if (v.x > -0.3) continue; // the board hangs on the west wall
      const seen = (s.brainrotSeen ??= []);
      if (seen.includes(boardIdx)) continue;
      const all = noteSeen(seen, boardIdx);
      sound(pl, "random.pop", 1.4, 0.5);
      if (!all) continue;
      const p = profileOf(pl);
      if (hasTitle(p, "brainrot")) continue;
      const got = grantUnlocks(p, { titles: ["brainrot"] });
      if (got.titles.length) {
        save(p);
        title(pl, "§d§lBRAINROT", "§7every picture seen", 4, 40, 10);
        announceUnlocks(pl, got);
        msg(pl, "§7Now... §eknock on the log statue three times§7.");
      }
    } catch {}
  }
}, 20);

function useCorner(player, ent) {
  try {
    if (ent.typeId !== PET || !ent.hasTag(CORNER_TAG)) return;
    const action = ent.getDynamicProperty("tpvp:corner");
    const s = session(player);
    if (s.mode !== "lobby") return;
    if (action === "sahur") {
      sound(player, "note.bass", 0.6 + 0.2 * ((s.knocks?.length ?? 0) + 1));
      const k = knock(s.knocks ?? [], now(), C().knockWindowTicks);
      s.knocks = k.knocks;
      if (!k.done) return;
      const p = profileOf(player);
      if (!hasTitle(p, "brainrot")) return msg(player, `§7The log stares back. §8(watch all ${BOARD_COUNT} pictures on the board first)`);
      if (hasCompanion(p, "sahur")) return msg(player, "§6Tung tung tung... §7you already have this one.");
      const got = grantUnlocks(p, { companions: ["sahur"] });
      if (got.companions.length) {
        save(p);
        title(player, "§6TUNG TUNG TUNG", "§eSAHUR", 2, 40, 10);
        sound(player, "random.totem", 1.3, 0.6);
        announceUnlocks(player, got);
      }
      return;
    }
    if (action === "duo_a" || action === "duo_b") {
      if (now() - (s.duoTick ?? -1e9) < C().duoCooldownSeconds * 20) return;
      s.duoTick = now();
      // V2.11: never count over a tally that could not be read / backed up.
      const r = readJsonProp(VOTES_KEY);
      if (r.ok) {
        const v = { a: Number.isInteger(r.obj?.a) ? r.obj.a : 0, b: Number.isInteger(r.obj?.b) ? r.obj.b : 0 };
        if (action === "duo_a") v.a++;
        else v.b++;
        try {
          world.setDynamicProperty(VOTES_KEY, JSON.stringify(v));
        } catch {}
      }
      giveTempCompanions(player, ["leader_a", "leader_b"], C().duoSeconds * 20);
      msg(player, `§7The duo follows you for §f${Math.round(C().duoSeconds / 60)} min §8(lobby only). §7Vote counted for ${action === "duo_a" ? "§6Team Trump" : "§9Team Netanyahu"}§7.`);
      sound(player, "random.orb", 1);
    }
  } catch {}
}
world.afterEvents.playerInteractWithEntity.subscribe((ev) => useCorner(ev.player, ev.target));
world.afterEvents.entityHitEntity.subscribe((ev) => {
  if (ev.damagingEntity.typeId === "minecraft:player" && ev.hitEntity.typeId === PET) useCorner(ev.damagingEntity, ev.hitEntity);
});
