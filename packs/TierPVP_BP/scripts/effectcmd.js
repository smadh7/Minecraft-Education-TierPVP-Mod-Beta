// =============================================================================
//  V2.9.1 /tpvp:effect (alias /eff) - admin-only effect command that finds
//  players by their REAL name (see effectlogic.js for why vanilla /effect
//  could not: TierPvP's tier name tags).
//    /tpvp:effect MADHUP speed 30 2
//    /tpvp:effect @a strength 15 1
//    /tpvp:effect "Some Name" clear
// =============================================================================
import { world, EffectTypes } from "@minecraft/server";
import { msg, isValid } from "./util.js";
import { canAdmin } from "./admin.js";
import { allProfiles } from "./data.js";
import * as E from "./effectlogic.js";

/** Readable effect list for the error message (first few). */
function knownEffects() {
  try {
    return EffectTypes.getAll()
      .map((t) => t.getName?.() ?? "")
      .map((n) => String(n).replace(/^minecraft:/, ""))
      .filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * Run the command for `player` (already deferred to a writable tick).
 * Returns the number of players affected (tests / log).
 */
export function effectCommand(player, target, effect, seconds, amplifier, hideParticles) {
  if (!canAdmin(player)) {
    msg(player, "§cOnly admins can use /tpvp:effect.");
    return 0;
  }
  const usage = "§7Usage: §f/tpvp:effect <player|@a|@p|@r|@s> <effect|clear> [seconds] [amplifier] [hideParticles]";
  const t = E.parseTarget(target);
  let known = [];
  if (t.kind === "name") {
    try {
      known = allProfiles().map((p) => p?.name).filter((n) => typeof n === "string");
    } catch {}
  }
  const online = world.getAllPlayers().filter(isValid);
  const view = online.map((p) => ({ id: p.id, name: p.name, location: p.location, tags: safeTags(p), p }));
  const me = view.find((v) => v.id === player.id);
  const r = E.resolveTargets(t, view, me, { known });
  if (!r.targets.length) {
    msg(player, `§c${r.why ?? "No target."}`);
    if (t.kind === "error") msg(player, usage);
    return 0;
  }
  const raw = typeof effect === "string" ? effect : "";
  if (E.normTarget(raw) === "clear") {
    let n = 0;
    for (const v of r.targets) {
      try {
        for (const e of v.p.getEffects()) v.p.removeEffect(e.typeId);
        n++;
      } catch {}
    }
    msg(player, `§aCleared all effects from §f${names(r.targets)}§a.`);
    return n;
  }
  const id = E.normEffect(raw);
  let type;
  try {
    type = id ? EffectTypes.get(id) : undefined;
  } catch {}
  if (!type) {
    const list = knownEffects();
    msg(player, `§cUnknown effect '${raw || "?"}'.${list.length ? ` §7Try: §f${list.slice(0, 12).join(", ")}${list.length > 12 ? "..." : ""}` : ""}`);
    msg(player, usage);
    return 0;
  }
  const a = E.effectArgs(seconds, amplifier);
  if ("why" in a) {
    msg(player, `§c${a.why}`);
    return 0;
  }
  let n = 0;
  const failed = [];
  for (const v of r.targets) {
    try {
      if (!isValid(v.p)) throw new Error("gone");
      v.p.addEffect(type, a.ticks, { amplifier: a.amplifier, showParticles: hideParticles !== true });
      n++;
    } catch {
      failed.push(v.name);
    }
  }
  if (n) msg(player, `§aGave §f${id} ${E.levelText(a.amplifier)} §afor §f${a.seconds}s §ato §f${names(r.targets.filter((v) => !failed.includes(v.name)))}§a.`);
  if (failed.length) msg(player, `§cCould not affect: §f${failed.join(", ")} §7(left or not loaded).`);
  console.log(`[TierPvP] effect: ${player.name} -> ${id} ${a.seconds}s amp ${a.amplifier} on ${n} player(s)`);
  return n;
}

function safeTags(p) {
  try {
    return p.getTags();
  } catch {
    return [];
  }
}
function names(list) {
  return list.length > 4 ? `${list.length} players` : list.map((v) => v.name).join(", ");
}
