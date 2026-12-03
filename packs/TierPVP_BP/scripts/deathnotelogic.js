// =============================================================================
//  V2.12 ADMIN DEATH NOTE - pure rules (no Minecraft APIs; unit-tested).
//
//  A fictional, ADMIN-only moderation / fun tool (item tierpvp:deathnote).
//  The admin picks an online player, a damage amount and a cause, reviews it
//  and confirms. Nothing happens on selection alone.
//
//  Causes:
//   * native: passed to Entity.applyDamage({cause}) - the real Minecraft
//     damage type (stable API 2.6.0 EntityDamageCause), so armour / resistance
//     rules and the vanilla death message apply as they normally would.
//   * styled: a fictional cause = a native cause underneath (listed in the
//     menu as "uses: ...") plus harmless visuals / sounds - Minecraft has no
//     "car" damage, so this is a documented APPROXIMATION, never a fake.
//   Some causes play a short victim-only scene first (titles, a slow fade,
//   sounds; movement held by the owner-based input registry with a hard
//   expiry). Nobody else's screen is touched; the scene never hides the HUD
//   or moves the camera, so there is nothing left to restore if it is cut.
// =============================================================================

export const DN_ITEM = "tierpvp:deathnote";
export const DN_LOG_KEY = "tpvp:dnlog"; // NOT tpvp:adminlog (that is the Elo edit log)
export const DN_LOG_MAX = 60;
export const LETHAL_DAMAGE = 1000;

/**
 * @typedef {object} DnCause
 * @property {string} id
 * @property {string} label
 * @property {string} native     EntityDamageCause value used underneath
 * @property {boolean} [styled]  fictional cause (approximated)
 * @property {string} [scene]    victim-only scene id ("heart" | "car" | "storm")
 * @property {string} [sound]    vanilla sound played at the target
 * @property {string} [particle] vanilla particle at the target
 * @property {string} desc
 */

/** @type {readonly DnCause[]} */
export const CAUSES = Object.freeze([
  // ---- styled (fictional, approximated) --------------------------------------
  { id: "heartbreak", label: "Heartbreak Finale", native: "magic", styled: true, scene: "heart", sound: "note.bd", particle: "minecraft:heart_particle", desc: "A stylised cartoon heart beats, cracks and fades - then the damage (magic) lands. Victim-only scene." },
  { id: "car", label: "Cartoon Car Impact", native: "flyIntoWall", styled: true, scene: "car", sound: "minecart.base", particle: "minecraft:wind_explosion_emitter", desc: "A stylised honk-honk and a cartoon bump (kinetic damage + a small push). Victim-only scene. No vehicle is spawned." },
  { id: "storm", label: "Stylised Lightning", native: "lightning", styled: true, scene: "storm", sound: "ambient.weather.thunder", particle: "minecraft:electric_spark_particle", desc: "Thunder and sparks (lightning damage). No real bolt: no fire, nobody nearby is hit." },
  { id: "anvil_drop", label: "Anvil From the Sky", native: "anvil", styled: true, sound: "random.anvil_land", particle: "minecraft:critical_hit_emitter", desc: "The classic cartoon anvil (anvil damage). No block is placed." },
  { id: "confetti", label: "Confetti Cannon", native: "fireworks", styled: true, sound: "random.levelup", particle: "minecraft:totem_particle", desc: "A burst of colour (firework damage). No firework entity." },
  // ---- native Minecraft damage causes ----------------------------------------
  { id: "entityAttack", label: "Struck down", native: "entityAttack", desc: "Melee damage (no attacker - nobody gets the kill)." },
  { id: "projectile", label: "Arrow", native: "projectile", desc: "Projectile damage." },
  { id: "magic", label: "Magic", native: "magic", desc: "Magic damage." },
  { id: "override", label: "Unblockable", native: "override", desc: "Ignores armour and resistance." },
  { id: "fall", label: "Fall", native: "fall", desc: "Fall damage (Feather Falling reduces it)." },
  { id: "fire", label: "Fire", native: "fire", desc: "Fire damage (Fire Protection reduces it)." },
  { id: "fireTick", label: "Burning", native: "fireTick", desc: "Burning damage." },
  { id: "lava", label: "Lava", native: "lava", desc: "Lava damage (no lava placed)." },
  { id: "blockExplosion", label: "Explosion", native: "blockExplosion", sound: "random.explode", desc: "Explosion damage (no blocks broken, nobody else hit)." },
  { id: "lightning", label: "Lightning", native: "lightning", desc: "Lightning damage." },
  { id: "freezing", label: "Freezing", native: "freezing", desc: "Powder-snow freezing damage." },
  { id: "drowning", label: "Drowning", native: "drowning", desc: "Drowning damage (vanilla)." },
  { id: "suffocation", label: "In a wall", native: "suffocation", desc: "Suffocation (in a block) damage." },
  { id: "starve", label: "Hunger", native: "starve", desc: "Hunger damage (vanilla)." },
  { id: "wither", label: "Wither", native: "wither", desc: "Wither damage." },
  { id: "contact", label: "Cactus / berry bush", native: "contact", desc: "Contact damage." },
  { id: "magma", label: "Magma block", native: "magma", desc: "Magma block damage." },
  { id: "campfire", label: "Campfire", native: "campfire", desc: "Campfire damage." },
  { id: "soulCampfire", label: "Soul campfire", native: "soulCampfire", desc: "Soul campfire damage." },
  { id: "fallingBlock", label: "Falling block", native: "fallingBlock", desc: "Falling block damage." },
  { id: "anvil", label: "Anvil", native: "anvil", desc: "Anvil damage." },
  { id: "stalactite", label: "Stalactite", native: "stalactite", desc: "Falling stalactite damage." },
  { id: "stalagmite", label: "Stalagmite", native: "stalagmite", desc: "Stalagmite damage." },
  { id: "flyIntoWall", label: "Kinetic (into a wall)", native: "flyIntoWall", desc: "Elytra crash damage." },
  { id: "sonicBoom", label: "Sonic boom", native: "sonicBoom", desc: "Warden sonic boom damage." },
  { id: "maceSmash", label: "Mace smash", native: "maceSmash", desc: "Mace smash damage." },
  { id: "ramAttack", label: "Goat ram", native: "ramAttack", desc: "Goat ram damage." },
  { id: "thorns", label: "Thorns", native: "thorns", desc: "Thorns damage." },
  { id: "piston", label: "Piston", native: "piston", desc: "Piston damage." },
  { id: "temperature", label: "Temperature", native: "temperature", desc: "Temperature damage." },
  { id: "fireworks", label: "Fireworks", native: "fireworks", desc: "Firework damage." },
]);
/**
 * Causes deliberately NOT offered: selfDestruct (TierPvP's own void kill - it
 * bypasses the Victory Flash protection), none (no death message), charging /
 * entityExplosion (need a real attacking entity).
 */
export const NOT_OFFERED = Object.freeze(["selfDestruct", "none", "charging", "entityExplosion"]);

export function causeById(id) {
  return CAUSES.find((c) => c.id === id);
}

/** Modes where a target can be hurt at all (everything else cancels damage in combat.js). */
export const TARGET_MODES = Object.freeze(["ffa", "practice"]);

/**
 * Why `t` can't be a target right now ("" = eligible).
 * @param {{id:string, mode:string, alive:boolean, inDuel:boolean, inFlash:boolean, inScene:boolean, pending:boolean, valid:boolean}} t
 * @param {string} adminId
 */
export function targetProblem(t, adminId) {
  if (!t || !t.valid) return "is not online";
  if (t.id === adminId) return "is you";
  if (!t.alive) return "is dead / respawning";
  if (t.inDuel || t.mode === "duel") return "is in a duel (ranked results can't be forced)";
  if (!TARGET_MODES.includes(t.mode)) return `is in ${t.mode === "lobby" ? "the lobby" : t.mode} (no damage there)`;
  if (t.inFlash) return "is in a Victory Flash";
  if (t.inScene) return "is in a cutscene";
  if (t.pending) return "already has a Death Note entry in progress";
  return "";
}

/** Clamp the chosen amount (health points; 2 = one heart). */
export function clampDamage(v, cfg) {
  const lo = cfg?.minDamage ?? 1;
  const hi = cfg?.maxDamage ?? 40;
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return cfg?.defaultDamage ?? 20;
  return Math.min(hi, Math.max(lo, n));
}

/**
 * Validate a full request at CONFIRM time (everything re-checked).
 * @returns {{ok:boolean, why?:string, amount?:number, cause?:DnCause}}
 */
export function checkRequest(req, cfg) {
  if (!req?.isAdmin) return { ok: false, why: "Only the ADMIN can use the Death Note." };
  if (cfg && cfg.enabled === false) return { ok: false, why: "The Death Note is turned off in config.js." };
  const cause = causeById(req.causeId);
  if (!cause) return { ok: false, why: "Unknown cause." };
  const why = targetProblem(req.target, req.adminId);
  if (why) return { ok: false, why: `${req.target?.name ?? "That player"} ${why}.` };
  const amount = req.lethal ? LETHAL_DAMAGE : clampDamage(req.amount, cfg);
  return { ok: true, amount, cause };
}

/** Review text (the last page before Confirm). */
export function reviewText(req, cause, amount) {
  return [
    `§0Target: §4${req.target.name}`,
    `§0Damage: §4${amount >= LETHAL_DAMAGE ? "LETHAL" : `${amount} (${(amount / 2).toFixed(1)} hearts)`}`,
    `§0Cause: §4${cause.label}${cause.styled ? ` §8(uses ${cause.native})` : ""}`,
    cause.scene ? "§8A short victim-only scene plays first; only they see it." : "§8Applied at once.",
    "",
    "§8Armour, resistance and spawn protection apply like any damage. A Death Note death is never rated: no Elo or stats for anyone.",
    "§8This action is logged.",
  ].join("\n");
}

/** One log entry (short keys, capped strings). */
export function logEntry(at, admin, target, cause, amount, result) {
  return { t: at, a: String(admin).slice(0, 32), v: String(target).slice(0, 32), c: String(cause).slice(0, 24), d: amount, r: String(result).slice(0, 60) };
}

/** Append to a log list, newest last, capped. Never mutates the input. */
export function appendLog(list, entry, max = DN_LOG_MAX) {
  return [...(Array.isArray(list) ? list : []), entry].slice(-max);
}

/** Victim-only scene steps: [tick offset, title, subtitle, sound] (no flashes; one slow fade). */
export const SCENES = Object.freeze({
  heart: [
    [0, "§c❤", "", "note.bd"],
    [10, "§c§l❤", "", "note.bd"],
    [20, "§4§l❤", "", "note.bd"],
    [30, "§4§l❤ §r§8/ §4§l❤", "§7...", "random.glass"],
    [42, "§8❤", "§7The End", "beacon.deactivate"],
  ],
  car: [
    [0, "", "§eHONK HONK!", "note.bass"],
    [8, "", "§e§lHONK!", "note.bass"],
    [16, "§e§lBONK!", "", "mob.irongolem.hit"],
  ],
  storm: [
    [0, "", "§7The sky rumbles...", "ambient.weather.thunder"],
    [14, "§e§l⚡", "", "item.trident.thunder"],
  ],
});

/** Scene length in ticks (last step + a short hold). */
export function sceneTicks(id) {
  const s = SCENES[id];
  return s ? s[s.length - 1][0] + 14 : 0;
}
