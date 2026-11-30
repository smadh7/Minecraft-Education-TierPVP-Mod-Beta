// =============================================================================
//  V2.8 KING OF VOWS + Binding Vows runtime (rules: vowlogic.js).
//  The NPC stands in the lobby's north-west reading garden (lobbymap.js
//  LOBBY2_NPCS, action "vows"). Only legit events count: rated + not farmed
//  kills / duel wins (the same anti-farm factor quests use). Never gives Elo.
// =============================================================================
import { system } from "@minecraft/server";
import { ActionFormData, MessageFormData } from "@minecraft/server-ui";
import { onV24 } from "./v24hooks.js";
import { profileOf, save } from "./data.js";
import { grantUnlocks } from "./cosmetics.js";
import { msg, sound, title, isValid, showForm } from "./util.js";
import { VOWS, VOW_IDS, vowsOf, bindVow, abandonVow, applyVowEvent } from "./vowlogic.js";
import { announceUnlocks } from "./quests.js";

/** Feed one event to the player's bound vow (saves, tells them). */
export function feedVow(player, ev) {
  if (!player || !isValid(player)) return undefined;
  const p = profileOf(player);
  const r = applyVowEvent(p, ev, Date.now());
  if (!r.changed) return r;
  if (r.broken) {
    msg(player, `§c§lVOW BROKEN: §r§c${VOWS[r.broken].name}§7. Its weight stays with you for 10 minutes.`);
    sound(player, "mob.wither.hurt", 0.8);
  } else if (r.kept) {
    const got = grantUnlocks(p, r.rewards ?? { titles: [], companions: [] });
    title(player, "§6§lVOW KEPT", `§e${VOWS[r.kept].name}`, 4, 50, 10);
    sound(player, "random.totem", 0.8);
    announceUnlocks(player, got);
  } else {
    const v = vowsOf(p);
    if (v.active) msg(player, `§6${VOWS[v.active].name}§7: ${v.prog}/${VOWS[v.active].need}`);
  }
  save(p);
  return r;
}

onV24((e) => {
  const player = e.killer;
  if (!player || !isValid(player)) return;
  const legit = typeof e.farm === "number" && e.farm > 0;
  if (e.type === "kill") feedVow(player, { type: "kill", legit, health: e.health, weapon: e.weapon });
  else if (e.type === "duelWin") feedVow(player, { type: "duelWin", legit });
  else if (e.type === "duelLoss") feedVow(player, { type: "duelLoss" });
  else if (e.type === "death") feedVow(player, { type: "death" });
});

/** The KING OF VOWS menu. */
export async function vowsMenu(player) {
  const p = profileOf(player);
  const v = vowsOf(p);
  const form = new ActionFormData().title("§6§lKING OF VOWS");
  const lines = [
    "§7\"Power is never free. Bind yourself, and be rewarded.\"",
    "",
    "§fBind ONE vow. While it is bound, its rule is watched on every legit kill, death and duel.",
    "§fBreak it and it is gone §7(10 min before you may bind again)§f. Keep it and it is yours forever.",
    "",
    `§7Kept: §6${v.kept.length}/${VOW_IDS.length} §8| §7Rewards: §6Vow Keeper §7(1), §6BOUND BY VOWS §7+ §6VOW SPIRIT §7(all 3)`,
  ];
  if (v.active) lines.push("", `§eBound: §6${VOWS[v.active].name} §7${v.prog}/${VOWS[v.active].need}`);
  if (v.cd > Date.now()) lines.push(`§cA broken vow weighs on you: ${Math.ceil((v.cd - Date.now()) / 60000)} min.`);
  form.body(lines.join("\n"));
  const ids = [...VOW_IDS];
  for (const id of ids) {
    const d = VOWS[id];
    const state = v.kept.includes(id) ? "§2KEPT" : v.active === id ? `§e${v.prog}/${d.need}` : "§8not bound";
    form.button(`§0${d.name}\n${state}`);
  }
  if (v.active) form.button("§4Abandon my vow");
  const res = await showForm(player, form);
  if (!res || res.canceled || res.selection === undefined) return;
  if (res.selection === ids.length) {
    const ok = await showForm(player, new MessageFormData().title("§4Abandon").body("§7Abandoning counts as breaking the vow (10 min cooldown). Sure?").button1("§cAbandon").button2("§7Keep it"));
    if (ok?.selection !== 0) return;
    if (abandonVow(p, Date.now())) {
      save(p);
      msg(player, "§7You let the vow go. §8(10 min before you may bind again)");
    }
    return;
  }
  const id = ids[res.selection];
  const d = VOWS[id];
  if (!d) return;
  const conf = await showForm(player, new MessageFormData().title(`§6${d.name}`).body(`§f${d.desc}\n\n§c${d.rule}`).button1("§6Bind it").button2("§7Not now"));
  if (conf?.selection !== 0) return;
  const r = bindVow(p, id, Date.now());
  if (!r.ok) return msg(player, `§c${r.why}`);
  save(p);
  msg(player, `§6You are bound by ${d.name}. §7${d.rule}`);
  system.run(() => sound(player, "mob.evocation_illager.cast_spell", 0.8));
}
