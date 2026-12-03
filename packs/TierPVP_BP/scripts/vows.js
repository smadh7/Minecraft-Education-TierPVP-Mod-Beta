// =============================================================================
//  V2.8 KING OF VOWS + Binding Vows runtime (rules: vowlogic.js).
//  The NPC stands in the lobby's north-west reading garden (lobbymap.js
//  LOBBY2_NPCS, action "vows"). Only legit events count: rated + not farmed
//  kills / duel wins (the same anti-farm factor quests use). Never gives Elo.
// =============================================================================
import { system, world } from "@minecraft/server";
import { ActionFormData, MessageFormData } from "@minecraft/server-ui";
import { onV24 } from "./v24hooks.js";
import { profileOf, save } from "./data.js";
import { grantUnlocks } from "./cosmetics.js";
import { msg, sound, title, isValid, showForm, playerById } from "./util.js";
import { session, fightKitId } from "./state.js";
import { VOWS, VOW_IDS, PACTS, PACT_IDS, vowsOf, bindVow, abandonVow, applyVowEvent, settleVow, acceptPact, renouncePact, hasPact, sacrificeExhaustion, vowBar, kitPacts, kitVowPrompt, setKitVowPrompt } from "./vowlogic.js";
import { announceUnlocks } from "./quests.js";

function announceKept(player, p, r) {
  const got = grantUnlocks(p, r.rewards ?? { titles: [], companions: [] });
  title(player, "§6§lVOW KEPT", `§e${VOWS[r.kept].name}`, 4, 50, 10);
  sound(player, "random.totem", 0.8);
  announceUnlocks(player, got);
}

/** Feed one event to the player's bound vow (saves at once, tells them). */
export function feedVow(player, ev) {
  if (!player || !isValid(player)) return undefined;
  const p = profileOf(player);
  const r = applyVowEvent(p, ev, Date.now());
  if (!r.changed) return r;
  if (r.broken) {
    msg(player, `§c§lVOW BROKEN: §r§c${VOWS[r.broken].name}§7. Its weight stays with you for 10 minutes.`);
    sound(player, "mob.wither.hurt", 0.8);
  } else if (r.kept) {
    announceKept(player, p, r);
  } else if (r.reset) {
    msg(player, `§6${VOWS[r.reset].name}§7: you died - progress back to §f0/${VOWS[r.reset].need}§7. The vow stays bound.`);
  } else {
    const v = vowsOf(p);
    if (v.active) {
      const d = VOWS[v.active];
      msg(player, `§6${d.name}§7: §f${v.prog}/${d.need} ${d.unit} ${vowBar(v.prog, d.need)}`);
      try {
        player.onScreenDisplay.setActionBar(`§6${d.name} §f${v.prog}/${d.need}`);
      } catch {}
    }
  }
  save(p);
  return r;
}

/** V2.11: a bound vow already at its (lowered) goal is kept (join / menu). */
export function settleVowFor(player) {
  if (!player || !isValid(player)) return;
  const p = profileOf(player);
  const r = settleVow(p);
  if (!r.changed) return;
  save(p);
  msg(player, `§7Binding Vows got easier in V2.11 - your progress already reaches the goal.`);
  announceKept(player, p, r);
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

// -----------------------------------------------------------------------------
//  V2.11 HEAVY SACRIFICE: hunger drains 2.5x slower in the Spear kit.
//  The kit's spear swap happens in kitapply.js (pactKitItems). Here: only
//  online pact holders are looked at (an empty set = an instant return), every
//  10 ticks, and only while they fight with the Spear kit.
// -----------------------------------------------------------------------------
const pactOnline = new Set();
/** @type {Map<string, number>} */
const lastEx = new Map();
export const SACRIFICE_EVERY = 10;

/** Re-check one player's pact membership (join / accept / renounce). */
export function trackPact(player) {
  try {
    if (hasPact(profileOf(player), "heavy_sacrifice")) pactOnline.add(player.id);
    else {
      pactOnline.delete(player.id);
      lastEx.delete(player.id);
    }
  } catch {}
}

/** One sample (exported for tests). */
export function sacrificeTick() {
  if (!pactOnline.size) return;
  for (const id of [...pactOnline]) {
    const pl = playerById(id);
    if (!pl) {
      pactOnline.delete(id);
      lastEx.delete(id);
      continue;
    }
    const s = session(pl);
    if (fightKitId(s) !== PACTS.heavy_sacrifice.kit || (s.mode !== "ffa" && s.mode !== "duel")) {
      lastEx.delete(id);
      continue;
    }
    try {
      const c = pl.getComponent("minecraft:player.exhaustion");
      if (!c) continue;
      const cur = c.currentValue;
      const next = sacrificeExhaustion(lastEx.get(id), cur);
      if (next === undefined) lastEx.set(id, cur);
      else {
        c.setCurrentValue(Math.max(0, Math.min(c.effectiveMax, next)));
        lastEx.set(id, next);
      }
    } catch {}
  }
}
system.runInterval(sacrificeTick, SACRIFICE_EVERY);
world.afterEvents.playerSpawn.subscribe((ev) => {
  if (!ev.initialSpawn) return;
  trackPact(ev.player);
  system.runTimeout(() => settleVowFor(ev.player), 40);
});
world.afterEvents.playerLeave.subscribe((ev) => {
  pactOnline.delete(ev.playerId);
  lastEx.delete(ev.playerId);
});

// -----------------------------------------------------------------------------
//  Menus: list -> detail page -> Accept / Back (viewing never binds anything)
// -----------------------------------------------------------------------------
/** Detail page text of a vow or pact (pure; tests). */
export function detailText(d, state) {
  return [
    `§7${d.desc}`,
    "",
    `§6Exact effect: §f${d.effect}`,
    `§aBenefits: §f${d.benefits}`,
    `§cDrawbacks: §f${d.drawbacks}`,
    `§eRequirements: §f${d.requirements}`,
    `§dReward: §f${d.reward}`,
    `§bPermanent / conditional: §f${d.duration}`,
    `§8Restrictions: §7${d.restrictions}`,
    ...(state ? ["", state] : []),
  ].join("\n");
}

/** The KING OF VOWS menu. */
export async function vowsMenu(player) {
  settleVowFor(player);
  for (;;) {
    const p = profileOf(player);
    const v = vowsOf(p);
    const form = new ActionFormData().title("§6§lKING OF VOWS");
    const lines = [
      '§7"Power is never free. Bind yourself, and be rewarded."',
      "",
      "§fPick a vow to READ it first - nothing is bound until you press §6Accept§f on its page.",
      "§fBind ONE vow at a time. Keep it and it is yours forever.",
      "",
      `§7Kept: §6${v.kept.length}/${VOW_IDS.length} §8| §7Rewards: §6Vow Keeper §7(1), §6BOUND BY VOWS §7+ §6VOW SPIRIT §7(all 3)`,
    ];
    if (v.active) lines.push("", `§eBound: §6${VOWS[v.active].name} §f${v.prog}/${VOWS[v.active].need} ${VOWS[v.active].unit} ${vowBar(v.prog, VOWS[v.active].need)}`);
    if (v.pact) lines.push(`§5Pact: §d${PACTS[v.pact].name} §7(active)`);
    if (v.cd > Date.now()) lines.push(`§cA broken vow weighs on you: ${Math.ceil((v.cd - Date.now()) / 60000)} min.`);
    form.body(lines.join("\n"));
    const entries = [];
    for (const id of VOW_IDS) {
      const d = VOWS[id];
      const state = v.kept.includes(id) ? "§2KEPT" : v.active === id ? `§e${v.prog}/${d.need} ${d.unit}` : `§8goal: ${d.need} ${d.unit}`;
      form.button(`§0${d.name}\n${state}`);
      entries.push({ kind: "vow", id });
    }
    for (const id of PACT_IDS) {
      const d = PACTS[id];
      form.button(`§5PACT: ${d.name}\n${v.pact === id ? "§2ACTIVE" : "§8Spear kit trade-off"}`);
      entries.push({ kind: "pact", id });
    }
    if (v.active) {
      form.button("§4Abandon my vow");
      entries.push({ kind: "abandon", id: "" });
    }
    if (p.settings?.vowAsk && Object.keys(p.settings.vowAsk).length) {
      form.button("§0Show the vow step when picking kits\n§8(you turned it off for some kits)");
      entries.push({ kind: "ask", id: "" });
    }
    const res = await showForm(player, form);
    if (!res || res.canceled || res.selection === undefined) return;
    const e = entries[res.selection];
    if (!e) return;
    if (e.kind === "abandon") {
      const ok = await showForm(player, new MessageFormData().title("§4Abandon").body("§7Abandoning counts as breaking the vow (10 min cooldown). Sure?").button1("§cAbandon").button2("§7Keep it"));
      if (ok?.selection === 0 && abandonVow(p, Date.now())) {
        save(p);
        msg(player, "§7You let the vow go. §8(10 min before you may bind again)");
      }
      continue;
    }
    if (e.kind === "pact") {
      await pactPage(player, e.id);
      continue;
    }
    if (e.kind === "ask") {
      for (const k of Object.keys(p.settings?.vowAsk ?? {})) setKitVowPrompt(p, k, true);
      save(p);
      msg(player, "§7The vow step is shown again when you pick a kit with a pact.");
      continue;
    }
    await vowPage(player, e.id);
  }
}

async function vowPage(player, id) {
  const p = profileOf(player);
  const v = vowsOf(p);
  const d = VOWS[id];
  const state = v.kept.includes(id) ? "§2You kept this vow." : v.active === id ? `§eBound: ${v.prog}/${d.need} ${d.unit}` : v.active ? `§7You are bound by ${VOWS[v.active].name} - one vow at a time.` : "";
  const canAccept = !v.kept.includes(id) && !v.active;
  const f = new MessageFormData().title(`§6${d.name}`).body(detailText(d, state));
  f.button1(canAccept ? "§6Accept this vow" : "§7OK").button2("§7Back");
  const res = await showForm(player, f);
  if (!canAccept || res?.selection !== 0) return; // Back / closed / view-only: nothing bound
  const r = bindVow(p, id, Date.now());
  if (!r.ok) return msg(player, `§c${r.why}`);
  save(p);
  msg(player, `§6You are bound by ${d.name}. §7Goal: ${d.need} ${d.unit}. ${d.rule}`);
  system.run(() => sound(player, "mob.evocation_illager.cast_spell", 0.8));
}

async function pactPage(player, id) {
  const p = profileOf(player);
  const v = vowsOf(p);
  const d = PACTS[id];
  const mine = v.pact === id;
  const state = mine ? "§2This pact is active. Renouncing it gives you the Netherite Spear back (no cooldown)." : v.pact ? `§7You already carry ${PACTS[v.pact].name}.` : "";
  const f = new MessageFormData().title(`§5${d.name}`).body(detailText(d, state));
  f.button1(mine ? "§cRenounce the pact" : v.pact ? "§7OK" : "§5Accept the pact").button2("§7Back");
  const res = await showForm(player, f);
  if (res?.selection !== 0) return undefined;
  if (mine) {
    if (renouncePact(p)) {
      save(p);
      trackPact(player);
      msg(player, `§7You renounced §d${d.name}§7. Your next Spear kit has the Netherite Spear again.`);
      return "renounced";
    }
    return undefined;
  }
  if (v.pact) return undefined; // never replaces / stacks
  const r = acceptPact(p, id);
  if (!r.ok) {
    msg(player, `§c${r.why}`);
    return undefined;
  }
  save(p);
  trackPact(player);
  msg(player, `§5You accepted ${d.name}. §7From your next Spear kit (refill / respawn): leggings + boots Protection IV, Diamond Spear with Sharpness -1, hunger drains 2.5x slower.`);
  system.run(() => sound(player, "mob.evocation_illager.prepare_summon", 0.8));
  return "accepted";
}

/**
 * V2.12 kit picker step for kits with a Binding Vow pact (Spear). Choosing the
 * kit and accepting a vow are separate: "Use the kit" never binds anything,
 * an active pact / vow is never replaced, closing the form = back to the kit
 * list. @returns {Promise<boolean>} true = go on with this kit
 */
export async function kitVowStep(player, kit) {
  const p0 = profileOf(player);
  if (!kitVowPrompt(p0, kit.id)) return true;
  for (;;) {
    const p = profileOf(player);
    const v = vowsOf(p);
    const pacts = kitPacts(kit.id);
    const lines = [
      `§7You picked §f${kit.name}§7. This kit has an optional Binding Vow pact.`,
      "§8Picking the kit never binds you. Read a pact first; nothing changes unless you press Accept on its page.",
      "",
      v.pact ? `§5Your pact: §d${PACTS[v.pact].name}${PACTS[v.pact].kit === kit.id ? " §2(applies to this kit)" : " §8(another kit)"}` : "§7Your pact: §8none",
      v.active ? `§eBound vow: §6${VOWS[v.active].name} §8(kept as it is)` : "",
    ];
    const f = new ActionFormData().title(`§5§l${kit.name} §r§5- Binding Vows`).body(lines.filter(Boolean).join("\n"));
    for (const id of pacts) f.button(`§5${PACTS[id].name}\n${v.pact === id ? "§2ACTIVE - view / renounce" : v.pact ? "§8view (one pact at a time)" : "§8benefits + drawbacks, accept"}`);
    f.button(`§2Use ${kit.name}${v.pact && PACTS[v.pact].kit === kit.id ? ` §8(with ${PACTS[v.pact].name})` : " §8(no new vow)"}`);
    f.button("§8Use it + don't ask again\n§8for this kit (KING OF VOWS turns it back on)");
    f.button("§8« Back to the kits");
    const res = await showForm(player, f);
    if (!res || res.canceled || res.selection === undefined) return false;
    const i = res.selection;
    if (i < pacts.length) {
      await pactPage(player, pacts[i]);
      continue; // back to this step (Accept / Renounce / Back) - the player then picks "Use"
    }
    if (i === pacts.length) return true;
    if (i === pacts.length + 1) {
      setKitVowPrompt(p, kit.id, false);
      save(p);
      msg(player, `§7The vow step for §f${kit.name} §7is off. §8Turn it back on in KING OF VOWS.`);
      return true;
    }
    return false;
  }
}
