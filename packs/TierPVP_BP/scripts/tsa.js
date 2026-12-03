// =============================================================================
//  V2.13 TEMP SUBSTITUTE ADMIN (see tsalogic.js for the rules).
//  /tsa panel: recover stuck players, send a player to the lobby, the safe
//  world reset (rebuild lobby + arenas). Nothing else. Every action re-checks
//  the permission in its handler (after every form), not only the buttons.
//  ADMIN management (revoke / enable / re-bind / assign): admin panel only.
// =============================================================================
import { world, system } from "@minecraft/server";
import { ActionFormData, MessageFormData, ModalFormData } from "@minecraft/server-ui";
import { CONFIG } from "./config.js";
import { msg, showForm } from "./util.js";
import { isAdminPlayer } from "./roles.js";
import { keepDamaged } from "./safestore.js";
import { allProfiles } from "./data.js";
import { session } from "./state.js";
import { softlockMenu, sendHomeNoElo } from "./softlock.js";
import { setupWorld, setupRunning } from "./setup.js";
import { anyBuilding } from "./arenas.js";
import * as T from "./tsalogic.js";

let loaded = false;
/** @type {T.TsaRecord} */
let rec = T.defaultTsa(CONFIG);

/** Read the stored record. A damaged value is backed up and NEVER overwritten (the role stays off until fixed). */
function load() {
  let raw;
  try {
    raw = world.getDynamicProperty(T.TSA_KEY);
  } catch {
    return false;
  }
  const r = T.parseTsa(raw, CONFIG);
  if (!r.ok || !r.rec) {
    keepDamaged(T.TSA_KEY, raw);
    rec = { v: 1, name: "", on: false };
    T.setLiveTsa(rec);
    return false;
  }
  rec = r.rec;
  loaded = true;
  T.setLiveTsa(rec);
  return true;
}

function ensure() {
  if (!loaded) load();
  return loaded;
}

function store(next) {
  if (!ensure()) throw new Error("the stored TEMP SUBSTITUTE ADMIN record could not be read");
  world.setDynamicProperty(T.TSA_KEY, T.serializeTsa(next));
  rec = next;
  T.setLiveTsa(rec);
}

/** Current record (read on demand). */
export function tsaRecord() {
  ensure();
  return rec;
}

/** Bind the configured name to its EXISTING profile id (the real player), when exactly one matches. */
function bindFromProfiles() {
  if (!ensure() || !rec.on || rec.id || !rec.name) return;
  const n = rec.name.toLowerCase();
  const hits = allProfiles().filter((p) => typeof p.name === "string" && p.name.toLowerCase() === n && typeof p.id === "string" && !p.id.startsWith("imp-"));
  if (hits.length !== 1) return;
  const next = T.bindTsa(rec, { name: hits[0].name, id: hits[0].id }, Date.now());
  if (next) {
    store({ ...next, by: "auto-bind (existing profile)" });
    console.log(`[TierPvP] TEMP SUBSTITUTE ADMIN bound to the existing profile of ${hits[0].name}`);
  }
}

/** On join: first sight of the configured player binds the role to them. */
export function tsaOnJoin(player) {
  try {
    if (!ensure()) return;
    const next = T.bindTsa(rec, { name: player.name, id: player.id }, Date.now());
    if (next) {
      store(next);
      console.log(`[TierPvP] TEMP SUBSTITUTE ADMIN bound to ${player.name} (${player.id})`);
    }
    if (isTsa(player)) msg(player, `§6§l${T.TSA_TITLE}§r §7- §f/tsa§7: recover stuck players, send players to the lobby, rebuild the world. §8No other admin rights.`);
  } catch (e) {
    console.warn(`[TierPvP] tsa join: ${e}`);
  }
}

/** Does this player hold TEMP SUBSTITUTE ADMIN (identity-checked)? */
export function isTsa(player) {
  try {
    return !!player && ensure() && T.holdsTsa(rec, { name: player.name, id: player.id });
  } catch {
    return false;
  }
}

/** Server-side check for one TSA action. The ADMIN may always. */
export function mayTsa(player, action) {
  try {
    if (!player || !T.TSA_ACTIONS.includes(action)) return false;
    if (isAdminPlayer(player)) return true;
    return ensure() && T.tsaMay(rec, { name: player.name, id: player.id }, action);
  } catch {
    return false;
  }
}

function deny(player) {
  msg(player, `§cOnly the ADMIN or the ${T.TSA_TITLE} can do that.`);
  console.warn(`[TierPvP] ${player?.name} tried a TEMP SUBSTITUTE ADMIN action without permission`);
  return false;
}

/** Send one online player safely to the lobby (no Elo change). Handler-level check. */
export function tsaSendToLobby(actor, target) {
  if (!mayTsa(actor, "lobby")) return deny(actor);
  if (!target?.isValid) return msg(actor, "§cThat player left."), false;
  sendHomeNoElo(target, actor.name);
  msg(actor, `§aSent ${target.name} to the lobby (no Elo change).`);
  return true;
}

/** The existing safe world reset: lobby + arenas rebuilt, players sent home first. Player data is never touched. */
export async function tsaRebuild(actor) {
  if (!mayTsa(actor, "rebuild")) return deny(actor);
  if (setupRunning() || anyBuilding()) return msg(actor, "§eA build is already running. Try again when it finishes."), false;
  const c = await showForm(
    actor,
    new MessageFormData()
      .title("§lRebuild the world")
      .body("§fRebuild the lobby and every arena from scratch?\n§7Takes 1-2 minutes. Players in games are sent to the lobby first (duels end without a winner, no Elo change). Player data is never touched.")
      .button1("§cRebuild")
      .button2("§0Cancel")
  );
  if (!c || c.canceled || c.selection !== 0) return false;
  if (!mayTsa(actor, "rebuild")) return deny(actor);
  if (setupRunning() || anyBuilding()) return msg(actor, "§eA build is already running."), false;
  for (const p of world.getAllPlayers()) if (session(p).mode !== "lobby") sendHomeNoElo(p, actor.name);
  world.sendMessage("§eRebuilding the maps. Joining games is paused for a minute...");
  console.log(`[TierPvP] ${actor.name} (${isAdminPlayer(actor) ? "ADMIN" : T.TSA_TITLE}) started a full rebuild`);
  setupWorld(true);
  return true;
}

/** /tsa */
export async function tsaPanel(player) {
  if (!isTsa(player) && !isAdminPlayer(player)) return msg(player, `§cOnly the ${T.TSA_TITLE} (or the ADMIN) can use /tsa.`);
  for (;;) {
    const f = new ActionFormData()
      .title(`§6§l${T.TSA_TITLE}`)
      .body("§7Troubleshooting only: recover stuck players, send players to the lobby, rebuild the world.\n§8No Elo, roles, kits, Custom Kit approval, Death Note, events or server settings.")
      .button("§0Recover a player\n§8Stuck / frozen / camera / HUD: diagnose + recover", "textures/items/compass_item")
      .button("§0Send a player to the lobby\n§8Leaves the game, no Elo change", "textures/items/bed_red")
      .button("§0Rebuild the world\n§8Safe reset: lobby + arenas", "textures/items/iron_pickaxe")
      .button("§0Close");
    const r = await showForm(player, f);
    if (!r || r.canceled || r.selection === undefined) return;
    if (r.selection === 0) {
      if (!mayTsa(player, "recover")) return deny(player);
      const back = await softlockMenu(player, () => mayTsa(player, "recover"));
      if (back === "back") continue;
      return;
    }
    if (r.selection === 1) {
      if (!mayTsa(player, "lobby")) return deny(player);
      const others = world.getAllPlayers();
      const m = new ActionFormData().title("§lSend to lobby").body("§7Pick a player.");
      for (const p of others) m.button(`§0${p.name}\n§8${session(p).mode}`);
      m.button("§0Back");
      const pr = await showForm(player, m);
      if (!pr || pr.canceled || pr.selection === undefined) return;
      if (pr.selection >= others.length) continue;
      tsaSendToLobby(player, others[pr.selection]);
      return;
    }
    if (r.selection === 2) return tsaRebuild(player);
    return;
  }
}

/** Text for role lists. */
export function tsaListText() {
  return T.tsaListLine(tsaRecord());
}

/** Admin panel > TEMP SUBSTITUTE ADMIN (owner only; re-checked after every form). */
export async function tsaAdminMenu(admin, guard = () => true) {
  if (!isAdminPlayer(admin) || !guard()) return;
  const r = tsaRecord();
  const f = new ActionFormData()
    .title(`§6§l${T.TSA_TITLE}`)
    .body(
      [
        tsaListText(),
        r.id ? `§7Bound player id: §8${r.id}` : "",
        r.by ? `§7Last change: §f${r.by}${r.at ? ` §8${new Date(r.at).toISOString().slice(0, 16).replace("T", " ")} UTC` : ""}` : "",
        "",
        "§7May ONLY: recover stuck players, send players to the lobby, rebuild the world (/tsa).",
        "§7Never: Elo, roles, kits, Custom Kit approval, Death Note, events, settings, data.",
        loaded ? "" : "§cThe stored record could not be read: changes are blocked (it is backed up).",
      ]
        .filter(Boolean)
        .join("\n")
    )
    .button(r.on ? "§cRevoke" : "§2Re-enable")
    .button("§0Re-bind\n§8Next player joining with the name gets it")
    .button("§0Give to another player...")
    .button("§0Back");
  const res = await showForm(admin, f);
  if (!res || res.canceled || res.selection === undefined || !guard() || !isAdminPlayer(admin)) return;
  let out;
  if (res.selection === 0) out = T.manageTsa(r, r.on ? "revoke" : "enable", true, admin.name, Date.now());
  else if (res.selection === 1) out = T.manageTsa(r, "rebind", true, admin.name, Date.now());
  else if (res.selection === 2) {
    const m = await showForm(admin, new ModalFormData().title(`§l${T.TSA_TITLE}`).textField("Player name (exact)", "CHIANG_O", { defaultValue: r.name }));
    if (!m || m.canceled || !guard() || !isAdminPlayer(admin)) return;
    out = T.manageTsa(r, "assign", true, admin.name, Date.now(), String(m.formValues?.[0] ?? ""));
  } else return "back";
  if (!out.ok || !out.rec) return msg(admin, `§c${out.why}`);
  try {
    store(out.rec);
  } catch (e) {
    return msg(admin, `§cNot saved: ${e}`);
  }
  // A re-bound / newly assigned name that is online right now is bound at once.
  for (const p of world.getAllPlayers()) tsaOnJoin(p);
  msg(admin, `§aSaved. ${tsaListText()}`);
  return tsaAdminMenu(admin, guard);
}

system.run(() => {
  try {
    if (ensure()) bindFromProfiles();
  } catch (e) {
    console.warn(`[TierPvP] tsa load: ${e}`);
  }
});
