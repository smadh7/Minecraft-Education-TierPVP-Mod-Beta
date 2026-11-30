// =============================================================================
//  V2.8 BINDING VOWS (pure, unit tested). The KING OF VOWS lobby NPC offers
//  three vows. A vow is a self-imposed restriction: you bind ONE at a time,
//  and while it is bound the restriction is checked on every legit kill /
//  death / duel. Break it and the vow is gone (progress lost, a cooldown
//  before you may bind again). Keep it to the end and it is kept forever.
//  Rewards: the first kept vow -> title "Vow Keeper"; all three -> title
//  "BOUND BY VOWS" + the VOW SPIRIT companion. Never gives Elo.
//  Only LEGIT events count (the quest rules: rated, not farmed).
//  profile.vows = {active: "" | id, prog: n, kept: [ids], cd: epoch ms}
//  (created on demand; an absent field = nothing done yet).
// =============================================================================

/**
 * @typedef {{id:string, name:string, need:number, desc:string, rule:string}} VowDef
 */
/** @type {Record<string, VowDef>} */
export const VOWS = {
  last_breath: { id: "last_breath", name: "Vow of the Last Breath", need: 3, desc: "Land 3 legit kills while at 30% health or less.", rule: "Dying while bound breaks the vow." },
  single_blade: { id: "single_blade", name: "Vow of the Single Blade", need: 8, desc: "Land 8 legit kills holding a sword.", rule: "A kill with anything that is not a sword breaks the vow." },
  restraint: { id: "restraint", name: "Vow of Restraint", need: 3, desc: "Win 3 duels by finishing the fight.", rule: "Losing a duel breaks the vow." },
};
export const VOW_IDS = Object.keys(VOWS);
/** Cooldown after a broken vow before another may be bound. */
export const BROKEN_COOLDOWN_MS = 10 * 60 * 1000;

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** The (sanitised) vow record of a profile; never throws, never invents progress. */
export function vowsOf(p) {
  if (!isObj(p.vows)) p.vows = { active: "", prog: 0, kept: [], cd: 0 };
  const v = p.vows;
  if (typeof v.active !== "string" || (v.active && !VOWS[v.active])) v.active = "";
  if (!Number.isInteger(v.prog) || v.prog < 0) v.prog = 0;
  if (!Array.isArray(v.kept)) v.kept = [];
  v.kept = [...new Set(v.kept.filter((id) => VOWS[id]))];
  if (typeof v.cd !== "number" || !Number.isFinite(v.cd) || v.cd < 0) v.cd = 0;
  return v;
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
 * @returns {{changed:boolean, broken?:string, kept?:string, rewards?:{titles:string[], companions:string[]}}}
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
    if (ev.type === "death") return breakIt();
    if (ev.type === "kill" && ev.legit && typeof ev.health === "number" && ev.health <= 0.3) add = 1;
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
  // Kept.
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
