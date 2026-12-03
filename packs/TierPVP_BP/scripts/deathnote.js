// =============================================================================
//  V2.12 ADMIN DEATH NOTE (item tierpvp:deathnote) - runtime.
//
//  Get it (ADMIN only):  /give @s tierpvp:deathnote
//  Use it:   pick an online player -> damage -> cause -> review -> Confirm.
//
//  Security (server-side, every step):
//   * using the item re-checks isAdminPlayer(); anybody else's copy is taken
//     away at once (and by a slow round-robin inventory sweep), logged;
//   * every form result re-checks the admin; the confirm re-validates the
//     whole request (target still online / alive / hurtable / not in a duel,
//     flash or cutscene / no other entry in progress);
//   * one entry per target at a time and the damage is applied exactly once;
//   * no TierPvP command, kit or kit code can give it (customkitlogic.js
//     rejects every non-vanilla item).
//  The kill is never rated: no attacker is passed, and the death is flagged so
//  FFA treats it as an unrated death (no Elo / stats for anyone).
//  Rules + cause list: deathnotelogic.js. Log: world property tpvp:dnlog.
// =============================================================================

import { world, system, Player, EquipmentSlot, ItemStack } from "@minecraft/server";
import { ActionFormData, ModalFormData, MessageFormData } from "@minecraft/server-ui";
import { CONFIG } from "./config.js";
import * as D from "./deathnotelogic.js";
import { msg, showForm, sound, now, actionbar } from "./util.js";
import { isAdminPlayer } from "./roles.js";
import { session } from "./state.js";
import { readJsonProp } from "./safestore.js";
import { flashBusy } from "./v24hooks.js";
import { inCutscene } from "./rankfx.js";
import { holdInput, releaseInput, hasHold, OWNERS } from "./inputlock.js";
import { pendingDeath } from "./deathtrack.js";
import { atZeroHealth } from "./kitapply.js";

const cfg = () => CONFIG.deathNote;

/** target id -> entry in progress (one at a time per target). */
const pending = new Map();

/** For ffa.js: a death caused by the Death Note (unrated, no stats). */
export function deathNoteDeath(player) {
  const s = session(player);
  return typeof s.dnUntil === "number" && now() <= s.dnUntil;
}

/** Admin-action log (its own key; never written over an unreadable value). */
function logAction(admin, target, cause, amount, result) {
  console.log(`[TierPvP] DEATH NOTE: ${admin} -> ${target}: ${cause}, ${amount}, ${result}`);
  try {
    const r = readJsonProp(D.DN_LOG_KEY, (o) => Array.isArray(o));
    if (!r.ok) return;
    world.setDynamicProperty(D.DN_LOG_KEY, JSON.stringify(D.appendLog(r.obj, D.logEntry(Date.now(), admin, target, cause, amount, result))));
  } catch (e) {
    console.warn(`[TierPvP] death note log: ${e}`);
  }
}

/** The log for the admin panel (newest first). */
export function deathNoteLog() {
  const r = readJsonProp(D.DN_LOG_KEY, (o) => Array.isArray(o));
  return r.ok && Array.isArray(r.obj) ? [...r.obj].reverse() : [];
}

function infoOf(p) {
  const s = session(p);
  let alive = true;
  try {
    alive = !atZeroHealth(p) && !pendingDeath(p.id);
  } catch {}
  return {
    id: p.id,
    name: p.name,
    valid: !!p.isValid,
    mode: s.mode,
    alive,
    inDuel: s.duelId !== undefined,
    inFlash: flashBusy(p.id) || (typeof s.flashUntil === "number" && now() <= s.flashUntil),
    inScene: inCutscene(p) || hasHold(p.id, OWNERS.cosmic) || hasHold(p.id, OWNERS.rankfx),
    pending: pending.has(p.id),
  };
}

// ---- confiscation: nobody but the ADMIN keeps it -------------------------------
function confiscate(player, why) {
  let n = 0;
  try {
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (inv) {
      for (let i = 0; i < inv.size; i++) {
        if (inv.getItem(i)?.typeId === D.DN_ITEM) {
          inv.setItem(i, undefined);
          n++;
        }
      }
    }
    const eq = player.getComponent("minecraft:equippable");
    if (eq?.getEquipment(EquipmentSlot.Offhand)?.typeId === D.DN_ITEM) {
      eq.setEquipment(EquipmentSlot.Offhand, undefined);
      n++;
    }
  } catch {}
  if (n) {
    msg(player, "§cThe Death Note is an ADMIN-only item - it was removed from your inventory.");
    logAction(player.name, "-", "confiscated", 0, why);
  }
  return n;
}

// No polling (keeps the V2.9 performance budget): the engine only reports
// inventory changes that involve the Death Note (includeItems filter), plus one
// check when a player joins (covers a copy carried in from before).
world.afterEvents.playerInventoryItemChange.subscribe(
  (ev) => {
    if (ev.itemStack?.typeId !== D.DN_ITEM) return;
    const p = ev.player;
    system.run(() => {
      try {
        if (p.isValid && !isAdminPlayer(p)) confiscate(p, "picked up / given");
      } catch {}
    });
  },
  { includeItems: [D.DN_ITEM] }
);
world.afterEvents.playerSpawn.subscribe((ev) => {
  if (!ev.initialSpawn) return;
  const p = ev.player;
  system.runTimeout(() => {
    try {
      if (p.isValid && !isAdminPlayer(p)) confiscate(p, "joined with it");
    } catch {}
  }, 40);
});

world.afterEvents.itemUse.subscribe((ev) => {
  if (ev.itemStack?.typeId !== D.DN_ITEM) return;
  const player = ev.source;
  if (!(player instanceof Player)) return;
  if (!isAdminPlayer(player)) {
    confiscate(player, "used by a non-admin");
    return;
  }
  void openDeathNote(player);
});

// ---- the book ----------------------------------------------------------------
const guard = (admin) => isAdminPlayer(admin) && admin.isValid;

/** Page 1: who. @returns {Promise<Player|undefined>} */
async function pickTarget(admin) {
  const all = world.getAllPlayers().filter((p) => p.id !== admin.id);
  const ok = all.filter((p) => !D.targetProblem(infoOf(p), admin.id));
  const no = all.filter((p) => D.targetProblem(infoOf(p), admin.id));
  const f = new ActionFormData()
    .title("§0§lDEATH NOTE")
    .body(
      [
        "§0Page 1 / 4 - §4choose a player",
        "§8A fictional ADMIN tool. Nothing happens until you press Confirm on the last page.",
        no.length ? `\n§8Not available: ${no.map((p) => `${p.name} (${D.targetProblem(infoOf(p), admin.id)})`).join(", ").slice(0, 600)}` : "",
      ].join("\n")
    );
  for (const p of ok) f.button(`§0${p.name}\n§8${session(p).mode}`);
  f.button("§0Close the book");
  const r = await showForm(admin, f);
  if (!r || r.canceled || r.selection === undefined || r.selection >= ok.length || !guard(admin)) return undefined;
  return ok[r.selection];
}

/** Page 2: how much. @returns {Promise<{amount:number, lethal:boolean}|undefined>} */
async function pickAmount(admin, target) {
  const c = cfg();
  const f = new ModalFormData()
    .title("§0§lDEATH NOTE")
    .slider(`§0Page 2 / 4 - damage to §4${target.name}§0 (health points, 2 = one heart)`, c.minDamage, c.maxDamage, { valueStep: 1, defaultValue: c.defaultDamage })
    .toggle("§4Lethal §8(enough to defeat them, ignores the slider)", { defaultValue: false });
  const r = await showForm(admin, f);
  if (!r || r.canceled || !guard(admin)) return undefined;
  const v = r.formValues ?? [];
  return { amount: D.clampDamage(v[0], c), lethal: v[1] === true };
}

/** Page 3: cause. @returns {Promise<D.DnCause|undefined>} */
async function pickCause(admin) {
  const f = new ActionFormData().title("§0§lDEATH NOTE").body("§0Page 3 / 4 - §4choose a cause\n§8Styled causes are fictional: a real Minecraft damage type + harmless effects. Causes with a scene show it only to the victim.");
  for (const c of D.CAUSES) f.button(`§0${c.styled ? "§5" : ""}${c.label}${c.scene ? " §8(scene)" : ""}\n§8${c.styled ? `uses ${c.native}` : "native"}`);
  f.button("§0« Back");
  const r = await showForm(admin, f);
  if (!r || r.canceled || r.selection === undefined || r.selection >= D.CAUSES.length || !guard(admin)) return undefined;
  return D.CAUSES[r.selection];
}

export async function openDeathNote(admin) {
  if (!guard(admin)) return msg(admin, "§cOnly the ADMIN can use the Death Note.");
  if (cfg().enabled === false) return msg(admin, "§7The Death Note is turned off in config.js.");
  for (;;) {
    const target = await pickTarget(admin);
    if (!target) return;
    const amt = await pickAmount(admin, target);
    if (!amt) continue; // back to page 1
    const cause = await pickCause(admin);
    if (!cause) continue;
    const req = { isAdmin: guard(admin), adminId: admin.id, target: infoOf(target), causeId: cause.id, amount: amt.amount, lethal: amt.lethal };
    const pre = D.checkRequest(req, cfg());
    if (!pre.ok) {
      msg(admin, `§c${pre.why}`);
      continue;
    }
    const rv = await showForm(admin, new MessageFormData().title("§0§lDEATH NOTE - review").body(`§0Page 4 / 4\n\n${D.reviewText(req, pre.cause, pre.amount)}`).button1("§4Confirm").button2("§0Cancel"));
    if (!rv || rv.canceled || rv.selection !== 0) {
      msg(admin, "§7Cancelled - nothing happened.");
      return;
    }
    // CONFIRM: everything checked again, right now.
    const fin = D.checkRequest({ ...req, isAdmin: guard(admin), target: infoOf(target) }, cfg());
    if (!fin.ok) return msg(admin, `§c${fin.why} §7Nothing happened.`);
    return execute(admin, target, fin.cause, fin.amount);
  }
}

/** Visuals at the target for styled causes (everyone nearby sees particles; only the victim gets the scene). */
function causeFx(target, cause) {
  try {
    if (cause.particle) target.dimension.spawnParticle(cause.particle, { x: target.location.x, y: target.location.y + 1, z: target.location.z });
  } catch {}
  try {
    if (cause.sound) target.dimension.playSound(cause.sound, target.location, { volume: 0.8 });
  } catch {}
}

function applyNow(admin, target, cause, amount) {
  const id = target.id;
  try {
    if (!target.isValid || atZeroHealth(target)) return logAction(admin.name, target.name, cause.id, amount, "target gone - nothing applied");
    causeFx(target, cause);
    if (cause.id === "car") {
      try {
        const d = target.getViewDirection();
        target.applyKnockback({ x: -d.x * 1.2, z: -d.z * 1.2 }, 0.35);
      } catch {}
    }
    session(target).dnUntil = now() + 60; // this death is unrated (ffa.js)
    const ok = target.applyDamage(amount, { cause: /** @type {any} */ (cause.native) });
    const result = ok ? (atZeroHealth(target) ? "defeated" : "damaged") : "blocked (protected)";
    if (!ok) session(target).dnUntil = undefined;
    logAction(admin.name, target.name, cause.id, amount, result);
    if (admin.isValid) msg(admin, `§0[DEATH NOTE] §f${target.name}: §7${cause.label}, ${amount >= D.LETHAL_DAMAGE ? "lethal" : amount} -> §f${result}`);
  } catch (e) {
    console.warn(`[TierPvP] death note apply: ${e}`);
  } finally {
    pending.delete(id);
  }
}

function execute(admin, target, cause, amount) {
  const id = target.id;
  if (pending.has(id)) return msg(admin, "§cAn entry for that player is already in progress.");
  pending.set(id, { by: admin.name, at: now() });
  if (!cause.scene) return applyNow(admin, target, cause, amount);
  playScene(target, cause.scene, () => applyNow(admin, target, cause, amount));
}

/**
 * Victim-only scene: titles + sounds + one slow fade. Movement is held by the
 * input registry (owner "deathnote", hard expiry) and ALWAYS released before
 * the damage. If the target becomes busy / leaves, the scene stops and the
 * damage is NOT applied (logged), so nobody dies inside another cutscene.
 */
function playScene(target, sceneId, done) {
  const steps = D.SCENES[sceneId] ?? [];
  const len = D.sceneTicks(sceneId);
  const id = target.id;
  try {
    holdInput(target, OWNERS.deathnote, { ticks: len + 40, reason: "DEATH NOTE scene" });
    target.camera.fade({ fadeTime: { fadeInTime: 1.0, holdTime: Math.max(0.5, len / 20 - 1.5), fadeOutTime: 0.8 }, fadeColor: { red: 0.12, green: 0.02, blue: 0.04 } });
  } catch {}
  const busy = () => !target.isValid || flashBusy(id) || inCutscene(target) || atZeroHealth(target);
  for (const [t, title, sub, snd] of steps) {
    system.runTimeout(() => {
      if (busy()) return;
      try {
        if (title) target.onScreenDisplay.setTitle(title, { fadeInDuration: 2, stayDuration: 12, fadeOutDuration: 4, subtitle: sub || undefined });
        else if (sub) actionbar(target, sub);
        if (snd) sound(target, snd, 1, 0.9);
      } catch {}
    }, Math.max(1, t));
  }
  system.runTimeout(() => {
    try {
      releaseInput(target, OWNERS.deathnote);
    } catch {}
    if (busy() && target.isValid && !atZeroHealth(target)) {
      pending.delete(id);
      logAction("scene", target.name, sceneId, 0, "stopped (target busy) - nothing applied");
      return;
    }
    done();
  }, len);
}

/** Leaving mid-scene: drop the entry (the input registry forgets the hold on its own expiry / rejoin cleanup). */
world.afterEvents.playerLeave.subscribe((ev) => {
  pending.delete(ev.playerId);
});

/** Admin panel > Death Note. `guard` re-checks admin after every form. */
export async function deathNoteAdminMenu(admin, guardFn = () => true) {
  if (!guard(admin) || !guardFn()) return;
  const log = deathNoteLog().slice(0, 12);
  const f = new ActionFormData()
    .title("§0§lDEATH NOTE")
    .body(
      [
        "§7A fictional ADMIN tool. Use the item: pick a player -> damage -> cause -> review -> Confirm.",
        "§8DEV, MODERATOR and players can't keep or use it (removed automatically). Deaths from it are unrated.",
        "",
        "§fRecent actions:",
        log.length ? log.map((e) => `§8${new Date(e.t).toISOString().slice(5, 16).replace("T", " ")} §7${e.a} -> §f${e.v}§7: ${e.c} ${e.d || ""} §8${e.r}`).join("\n") : "§8none",
      ].join("\n")
    )
    .button("§0Get the Death Note", "textures/items/book_written")
    .button("§0Back");
  const r = await showForm(admin, f);
  if (!r || r.canceled || r.selection !== 0) return r?.selection === 1 ? "back" : undefined;
  if (!guard(admin) || !guardFn()) return;
  try {
    const inv = admin.getComponent("minecraft:inventory")?.container;
    for (let i = 0; i < (inv?.size ?? 0); i++) if (inv?.getItem(i)?.typeId === D.DN_ITEM) return msg(admin, "§7You already carry the Death Note.");
    const left = inv?.addItem(new ItemStack(D.DN_ITEM, 1));
    if (left) return msg(admin, "§cYour inventory is full.");
    logAction(admin.name, "-", "given", 0, "admin panel");
    msg(admin, "§0[DEATH NOTE] §7In your inventory. Use it to open the book.");
  } catch (e) {
    msg(admin, `§cCould not give the item (is the behaviour pack item loaded?): ${e}`);
  }
}

/** Test hook. */
export function _deathNotePendingForTest() {
  return pending;
}
