// =============================================================================
//  V2.8 BINDING VOWS (pure, unit tested). The KING OF VOWS lobby NPC offers
//  three vows. A vow is a self-imposed restriction: you bind ONE at a time,
//  and while it is bound the restriction is checked on every legit kill /
//  death / duel. Break it and the vow is gone (progress lost, a cooldown
//  before you may bind again). Keep it to the end and it is kept forever.
//  V2.11: easier goals, a detail page before binding, the HEAVY SACRIFICE pact.
//  Rewards: the first kept vow -> title "Vow Keeper"; all three -> title
//  "BOUND BY VOWS" + the VOW SPIRIT companion. Never gives Elo.
//  Only LEGIT events count (the quest rules: rated, not farmed).
//  profile.vows = {active: "" | id, prog: n, kept: [ids], cd: epoch ms}
//  (created on demand; an absent field = nothing done yet).
// =============================================================================

/**
 * @typedef {{id:string, name:string, need:number, desc:string, rule:string, effect:string, benefits:string, drawbacks:string, requirements:string, reward:string, duration:string, restrictions:string, unit:string}} VowDef
 */
// V2.11: substantially easier (3/8/3 -> 2/5/2, Last Breath at 40% and dying
// only resets its progress), every field the detail page shows lives here.
// Progress already made is kept; a bound vow whose progress already reaches
// the new goal is kept at once (settleVow). Kept vows are never reset.
/** @type {Record<string, VowDef>} */
export const VOWS = {
  last_breath: {
    id: "last_breath",
    name: "Vow of the Last Breath",
    need: 2,
    unit: "low-health kills",
    desc: "Land 2 legit kills while at 40% health or less.",
    rule: "Dying while bound resets your progress to 0 (the vow stays bound).",
    effect: "Counts each legit FFA / Duel kill you land at 40% health (4 hearts of 10) or less.",
    benefits: "Kept forever once done. Counts towards Vow Keeper and BOUND BY VOWS.",
    drawbacks: "Dying sets the count back to 0.",
    requirements: "None. Any kit, FFA or Duels.",
    reward: "Title Vow Keeper (first kept vow); all three vows: title BOUND BY VOWS + the VOW SPIRIT companion.",
    duration: "Conditional: bound until you keep it or abandon it.",
    restrictions: "Only legit kills count (rated, not farmed). One vow at a time. Never gives Elo.",
  },
  single_blade: {
    id: "single_blade",
    name: "Vow of the Single Blade",
    need: 5,
    unit: "sword kills",
    desc: "Land 5 legit kills holding a sword.",
    rule: "A legit kill with anything that is not a sword breaks the vow.",
    effect: "Counts each legit FFA / Duel kill you land while holding any sword.",
    benefits: "Kept forever once done. Counts towards Vow Keeper and BOUND BY VOWS.",
    drawbacks: "A legit kill with another weapon breaks it (10 min before you may bind again).",
    requirements: "None. Any kit that has a sword.",
    reward: "Title Vow Keeper (first kept vow); all three vows: title BOUND BY VOWS + the VOW SPIRIT companion.",
    duration: "Conditional: bound until you keep it, break it or abandon it.",
    restrictions: "Only legit kills count (rated, not farmed). One vow at a time. Never gives Elo.",
  },
  restraint: {
    id: "restraint",
    name: "Vow of Restraint",
    need: 2,
    unit: "duel wins",
    desc: "Win 2 duels by finishing the fight.",
    rule: "Losing a finished duel breaks the vow.",
    effect: "Counts each duel you win by a kill, knock-off or boxing hits (not forfeits / disconnects / time limits).",
    benefits: "Kept forever once done. Counts towards Vow Keeper and BOUND BY VOWS.",
    drawbacks: "Losing a finished duel breaks it (10 min before you may bind again).",
    requirements: "None. Any duel kit.",
    reward: "Title Vow Keeper (first kept vow); all three vows: title BOUND BY VOWS + the VOW SPIRIT companion.",
    duration: "Conditional: bound until you keep it, break it or abandon it.",
    restrictions: "Only rated, non-farmed duel wins count. One vow at a time. Never gives Elo.",
  },
};

/**
 * V2.11 pacts: a permanent trade-off you accept (not a goal). Own slot
 * (profile.vows.pact), so it never blocks or replaces a bound vow.
 * @typedef {{id:string, name:string, kit:string, desc:string, effect:string, benefits:string, drawbacks:string, requirements:string, reward:string, duration:string, restrictions:string}} PactDef
 */
/** @type {Record<string, PactDef>} */
export const PACTS = {
  heavy_sacrifice: {
    id: "heavy_sacrifice",
    name: "HEAVY SACRIFICE",
    kit: "spear",
    desc: "Trade the Spear kit's edge for endurance.",
    effect: "Spear kit only: your leggings and boots get Protection IV (instead of III), hunger drains 2.5x slower, and your Netherite Spear is replaced by a Diamond Spear with Sharpness one level lower (IV -> III).",
    benefits: "V2.12: leggings + boots Protection IV (full Protection IV set: about 18 % less damage taken than the normal Spear kit). Also food and saturation drain 2.5x slower (mostly hidden by the kit's permanent Saturation).",
    drawbacks: "Main spear: Diamond instead of Netherite, Sharpness III instead of IV (Lunge / Unbreaking unchanged).",
    requirements: "None to accept. Only does anything while you use the Spear kit (every variant, your own layout).",
    reward: "The effect itself (no title, no Elo).",
    duration: "Permanent: stays on after death, refills and restarts until you renounce it in this menu.",
    restrictions: "Never stacks (one pact). Other kits and other players are never affected.",
  },
};
export const PACT_IDS = Object.keys(PACTS);
/** Hunger drains this many times slower under HEAVY SACRIFICE. */
export const SACRIFICE_HUNGER_SLOWDOWN = 2.5;
export const VOW_IDS = Object.keys(VOWS);
/** Cooldown after a broken vow before another may be bound. */
export const BROKEN_COOLDOWN_MS = 10 * 60 * 1000;

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** The (sanitised) vow record of a profile; never throws, never invents progress. */
export function vowsOf(p) {
  if (!isObj(p.vows)) p.vows = { active: "", prog: 0, kept: [], cd: 0 };
  const v = p.vows;
  // V2.11 save safety: an unknown value (damaged, or from a newer version) is
  // kept aside under legacy_* - never silently dropped on the next save.
  if (typeof v.active !== "string" || (v.active && !VOWS[v.active])) {
    if (v.active !== "" && v.active !== undefined && v.legacy_active === undefined) v.legacy_active = v.active;
    v.active = "";
  }
  if (!Number.isInteger(v.prog) || v.prog < 0) v.prog = 0;
  if (!Array.isArray(v.kept)) v.kept = [];
  const unknown = v.kept.filter((id) => !VOWS[id] && !PACTS[id]);
  if (unknown.length) v.legacy_kept = [...new Set([...(Array.isArray(v.legacy_kept) ? v.legacy_kept : []), ...unknown])];
  v.kept = [...new Set(v.kept.filter((id) => VOWS[id]))];
  if (typeof v.cd !== "number" || !Number.isFinite(v.cd) || v.cd < 0) v.cd = 0;
  // V2.11 pact slot: an unknown value is kept aside, never silently lost.
  // (absent = no pact; the field is only written once a pact is accepted)
  if (v.pact !== undefined && (typeof v.pact !== "string" || (v.pact && !PACTS[v.pact]))) {
    if (v.legacy_pact === undefined) v.legacy_pact = v.pact;
    v.pact = "";
  }
  return v;
}

/**
 * V2.11: a bound vow whose stored progress already reaches its (lowered)
 * goal is kept now. @returns {{changed:boolean, kept?:string, rewards?:{titles:string[], companions:string[]}}}
 */
export function settleVow(p) {
  // read-only check first: a join never rewrites a vow record it doesn't need to
  const raw = p?.vows;
  if (!raw || typeof raw !== "object" || !VOWS[raw.active] || !Number.isInteger(raw.prog) || raw.prog < VOWS[raw.active].need) return { changed: false };
  const v = vowsOf(p);
  if (!v.active || v.prog < VOWS[v.active].need) return { changed: false };
  return keep(v, v.active);
}

function keep(v, id) {
  v.active = "";
  v.prog = 0;
  if (!v.kept.includes(id)) v.kept.push(id);
  const rewards = { titles: ["vow_keeper"], companions: [] };
  if (VOW_IDS.every((x) => v.kept.includes(x))) {
    rewards.titles.push("bound_by_vows");
    rewards.companions.push("vow_spirit");
  }
  return { changed: true, kept: id, rewards };
}

/** Accept a pact (own slot; never stacks). @returns {{ok:boolean, why?:string}} */
export function acceptPact(p, id) {
  const v = vowsOf(p);
  if (!PACTS[id]) return { ok: false, why: "Unknown pact." };
  if (!v.pact) v.pact = "";
  if (v.pact === id) return { ok: false, why: `You already carry ${PACTS[id].name}.` };
  if (v.pact) return { ok: false, why: `You already carry ${PACTS[v.pact].name}. Renounce it first.` };
  v.pact = id;
  return { ok: true };
}

/** Renounce the pact (no cooldown: it is a trade-off, not a promise). */
export function renouncePact(p) {
  const v = vowsOf(p);
  if (!v.pact) return false;
  v.pact = "";
  return true;
}

/** V2.12: pacts that belong to a kit (the kit picker offers them; data-driven - a new pact with `kit` gets the step automatically). */
export function kitPacts(kitId) {
  return PACT_IDS.filter((id) => PACTS[id].kit === kitId);
}

/** V2.12: should picking `kitId` show the vow step? (kit has a pact and the player did not turn the prompt off) */
export function kitVowPrompt(p, kitId) {
  if (!kitPacts(kitId).length) return false;
  const ask = p?.settings?.vowAsk;
  return !(ask && typeof ask === "object" && ask[kitId] === false);
}

/** V2.12: "don't ask again" per kit (lazy field: only written when used; true = ask again). */
export function setKitVowPrompt(p, kitId, on) {
  if (!p.settings || typeof p.settings !== "object") p.settings = {};
  const ask = p.settings.vowAsk && typeof p.settings.vowAsk === "object" ? p.settings.vowAsk : (p.settings.vowAsk = {});
  if (on) delete ask[kitId];
  else ask[kitId] = false;
  if (!Object.keys(ask).length) delete p.settings.vowAsk;
}

/** Does this profile carry that pact? (never throws) */
export function hasPact(p, id) {
  const raw = p?.vows?.pact;
  return typeof raw === "string" && raw === id && !!PACTS[id];
}

/**
 * HEAVY SACRIFICE on the Spear kit's items: every Netherite Spear becomes a
 * Diamond Spear with Sharpness exactly one level lower (other enchantments,
 * slots, counts unchanged - so layouts and variants keep working). Returns
 * the same array when nothing applies; never mutates the kit definition.
 * @template {{id:string, ench?:Record<string, number>}} T
 * @param {T[]} items @param {any} profile @param {string} kitId
 * @returns {T[]}
 */
export function pactKitItems(items, profile, kitId) {
  if (kitId !== PACTS.heavy_sacrifice.kit || !hasPact(profile, "heavy_sacrifice")) return items;
  return items.map((it) => {
    if (it.id !== "minecraft:netherite_spear") return it;
    const ench = { ...(it.ench ?? {}) };
    if (typeof ench.sharpness === "number") {
      if (ench.sharpness > 1) ench.sharpness -= 1;
      else delete ench.sharpness;
    }
    return { ...it, id: "minecraft:diamond_spear", ench };
  });
}

/**
 * V2.12 HEAVY SACRIFICE on the Spear kit's armour: leggings + boots get
 * Protection IV (other enchantments kept). Same array/object when nothing
 * applies; never mutates the kit definition.
 * @param {Record<string, {id:string, ench?:Record<string, number>}>|undefined} armor
 */
export function pactKitArmor(armor, profile, kitId) {
  if (!armor || kitId !== PACTS.heavy_sacrifice.kit || !hasPact(profile, "heavy_sacrifice")) return armor;
  const out = { ...armor };
  for (const k of ["legs", "feet"]) {
    const a = armor[k];
    if (a && typeof a.ench?.protection === "number" && a.ench.protection < 4) out[k] = { ...a, ench: { ...a.ench, protection: 4 } };
  }
  return out;
}

/**
 * One exhaustion sample under HEAVY SACRIFICE. Vanilla adds exhaustion for
 * sprinting / jumping / attacking / taking damage; every 4.0 it drains one
 * point of saturation (then food). Keeping only 1/2.5 of what was added since
 * the last sample makes saturation and food drain 2.5x slower.
 * @param {number|undefined} last value written / seen at the last sample
 * @param {number} cur value now
 * @returns {number|undefined} value to write (undefined = leave it)
 */
export function sacrificeExhaustion(last, cur) {
  if (typeof cur !== "number" || !Number.isFinite(cur)) return undefined;
  if (typeof last !== "number" || !Number.isFinite(last) || cur < last) return undefined; // first sample / a drain just happened: just remember
  const add = cur - last;
  if (add <= 0) return undefined;
  return last + add / SACRIFICE_HUNGER_SLOWDOWN;
}

/**
 * Bind a vow. @returns {{ok:boolean, why?:string}}
 * @param {any} p profile @param {string} id @param {number} nowMs
 */
export function bindVow(p, id, nowMs) {
  const v = vowsOf(p);
  if (!VOWS[id]) return { ok: false, why: "Unknown vow." };
  if (v.kept.includes(id)) return { ok: false, why: "You already kept this vow." };
  if (v.active) return { ok: false, why: `You are already bound by ${VOWS[v.active].name}.` };
  if (v.cd > nowMs) return { ok: false, why: `A broken vow still weighs on you: ${Math.ceil((v.cd - nowMs) / 60000)} min.` };
  v.active = id;
  v.prog = 0;
  return { ok: true };
}

/** Give up the bound vow on purpose (counts as broken: cooldown). */
export function abandonVow(p, nowMs) {
  const v = vowsOf(p);
  if (!v.active) return false;
  v.active = "";
  v.prog = 0;
  v.cd = nowMs + BROKEN_COOLDOWN_MS;
  return true;
}

/**
 * Apply a game event to the bound vow.
 * ev: {type:"kill", legit, health, weapon} | {type:"death"} | {type:"duelWin", legit} | {type:"duelLoss"}
 * @returns {{changed:boolean, broken?:string, kept?:string, reset?:string, rewards?:{titles:string[], companions:string[]}}}
 */
export function applyVowEvent(p, ev, nowMs) {
  const v = vowsOf(p);
  const id = v.active;
  if (!id) return { changed: false };
  const def = VOWS[id];
  const breakIt = () => {
    v.active = "";
    v.prog = 0;
    v.cd = nowMs + BROKEN_COOLDOWN_MS;
    return { changed: true, broken: id };
  };
  let add = 0;
  if (id === "last_breath") {
    if (ev.type === "death") {
      if (!v.prog) return { changed: false };
      v.prog = 0; // V2.11: a reset, not a break
      return { changed: true, reset: id };
    }
    if (ev.type === "kill" && ev.legit && typeof ev.health === "number" && ev.health > 0 && ev.health <= 0.4) add = 1;
  } else if (id === "single_blade") {
    if (ev.type === "kill" && ev.legit) {
      if (!/_sword$/.test(String(ev.weapon ?? ""))) return breakIt();
      add = 1;
    }
  } else if (id === "restraint") {
    if (ev.type === "duelLoss") return breakIt();
    if (ev.type === "duelWin" && ev.legit) add = 1;
  }
  if (!add) return { changed: false };
  v.prog = Math.min(def.need, v.prog + add);
  if (v.prog < def.need) return { changed: true };
  return keep(v, id);
}

/** Text progress bar for menus / chat. */
export function vowBar(prog, need) {
  const n = Math.max(1, need);
  const k = Math.max(0, Math.min(n, prog));
  return `§a${"|".repeat(k * 2)}§8${"|".repeat((n - k) * 2)}`;
}
