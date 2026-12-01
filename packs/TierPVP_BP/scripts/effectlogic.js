// =============================================================================
//  V2.9.1 /tpvp:effect (alias /eff): pure parsing + target resolution
//  (no @minecraft imports; unit tested in Node).
//
//  Why the vanilla /effect failed with usernames ("target not found") while
//  @a / @r worked: Bedrock matches a typed player name against the player's
//  NAME TAG, and TierPvP rewrites every name tag to "[LT4] Name" + a title
//  line (lobby.js updateNameTag - the tier shown above the head). A plain
//  "MADHUP" no longer equals the tag, selectors never look at names, so only
//  @a / @r found anyone. The tier tag stays (it's a core feature); the add-on
//  command resolves names itself against the REAL player name.
// =============================================================================

export const MAX_SECONDS = 1000000; // vanilla /effect limit
export const MAX_AMPLIFIER = 255;
export const DEFAULT_SECONDS = 30;

/** Strip formatting codes, trim, lowercase. */
export function normTarget(s) {
  return typeof s === "string" ? s.replace(/§./g, "").trim().toLowerCase() : "";
}

/** "Speed", "minecraft:speed", "SPEED" -> "speed"; "" when unusable. */
export function normEffect(s) {
  if (typeof s !== "string") return "";
  const t = s.trim().toLowerCase().replace(/^minecraft:/, "");
  return /^[a-z_]{2,40}$/.test(t) ? t : "";
}

const SEL_ARGS = new Set(["name", "tag", "r", "rm", "c"]);

/**
 * Parse the target text: a selector (@a @p @r @s, optional [name=..,tag=..,r=..,rm=..,c=..])
 * or a player name (any case; spaces allowed when the name is quoted).
 * @returns {{kind:"selector", sel:string, args:Record<string,string>}|{kind:"name", name:string}|{kind:"error", why:string}}
 */
export function parseTarget(raw) {
  const s = typeof raw === "string" ? raw.replace(/§./g, "").trim().replace(/^"(.*)"$/, "$1").trim() : "";
  if (!s) return { kind: "error", why: "No target given. Use a player name or @a / @p / @r / @s." };
  if (!s.startsWith("@")) return { kind: "name", name: s };
  const m = /^@([a-z])(?:\[(.*)\])?$/i.exec(s);
  if (!m) return { kind: "error", why: `Bad selector '${s}'.` };
  const sel = m[1].toLowerCase();
  if (sel === "e") return { kind: "error", why: "@e is not supported (players only). Use @a, @p, @r or @s." };
  if (!["a", "p", "r", "s"].includes(sel)) return { kind: "error", why: `Unknown selector '@${sel}'. Use @a, @p, @r or @s.` };
  /** @type {Record<string,string>} */
  const args = {};
  if (m[2] !== undefined && m[2].trim()) {
    for (const part of m[2].split(",")) {
      const eq = part.indexOf("=");
      if (eq < 1) return { kind: "error", why: `Bad selector argument '${part.trim()}'.` };
      const k = part.slice(0, eq).trim().toLowerCase();
      const v = part.slice(eq + 1).trim().replace(/^"(.*)"$/, "$1");
      if (!SEL_ARGS.has(k)) return { kind: "error", why: `Selector argument '${k}' is not supported (name, tag, r, rm, c).` };
      if ((k === "r" || k === "rm" || k === "c") && !/^-?\d+(\.\d+)?$/.test(v)) return { kind: "error", why: `'${k}' needs a number.` };
      args[k] = v;
    }
  }
  return { kind: "selector", sel, args };
}

/**
 * @typedef {{id:string, name:string, location:{x:number,y:number,z:number}, tags?:string[]}} TargetLike
 */
const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;

/**
 * Who does the target text mean? Only ONLINE players (`online`) are ever
 * returned; `known` (saved profile names) only improves the error message.
 * @template {TargetLike} T
 * @param {ReturnType<typeof parseTarget>} t
 * @param {T[]} online
 * @param {T|undefined} caller
 * @param {{rng?:()=>number, known?:string[]}} [opts]
 * @returns {{targets:T[], why?:string}}
 */
export function resolveTargets(t, online, caller, opts = {}) {
  const rng = opts.rng ?? Math.random;
  if (t.kind === "error") return { targets: [], why: t.why };
  if (t.kind === "name") {
    const q = normTarget(t.name);
    const exact = online.filter((p) => normTarget(p.name) === q);
    if (exact.length) return { targets: [exact[0]] };
    const pre = online.filter((p) => normTarget(p.name).startsWith(q));
    if (pre.length === 1) return { targets: pre };
    if (pre.length > 1) return { targets: [], why: `'${t.name}' matches ${pre.length} players (${pre.map((p) => p.name).join(", ")}). Type more of the name.` };
    if ((opts.known ?? []).some((n) => normTarget(n) === q)) return { targets: [], why: `${t.name} is offline. Effects can only be given to online players.` };
    return { targets: [], why: `No online player named '${t.name}'.` };
  }
  let pool = [...online];
  const a = t.args;
  if (a.name !== undefined) {
    const neg = a.name.startsWith("!");
    const n = normTarget(neg ? a.name.slice(1) : a.name);
    pool = pool.filter((p) => (normTarget(p.name) === n) !== neg);
  }
  if (a.tag !== undefined) {
    const neg = a.tag.startsWith("!");
    const tg = neg ? a.tag.slice(1) : a.tag;
    pool = pool.filter((p) => (p.tags ?? []).includes(tg) !== neg);
  }
  if ((a.r !== undefined || a.rm !== undefined) && !caller) return { targets: [], why: "r= / rm= need a player running the command." };
  if (a.r !== undefined) pool = pool.filter((p) => dist2(p.location, caller.location) <= Number(a.r) ** 2);
  if (a.rm !== undefined) pool = pool.filter((p) => dist2(p.location, caller.location) >= Number(a.rm) ** 2);
  if (t.sel === "s") {
    if (!caller) return { targets: [], why: "@s needs a player running the command." };
    pool = pool.filter((p) => p.id === caller.id);
  } else if (t.sel === "p") {
    if (caller) pool.sort((x, y) => dist2(x.location, caller.location) - dist2(y.location, caller.location));
    pool = pool.slice(0, 1);
  } else if (t.sel === "r") {
    const pick = [];
    const c = a.c !== undefined ? Math.max(1, Math.floor(Math.abs(Number(a.c)))) : 1;
    while (pool.length && pick.length < c) pick.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
    pool = pick;
  }
  if (t.sel === "a" && a.c !== undefined) {
    const c = Math.floor(Number(a.c));
    if (caller) pool.sort((x, y) => dist2(x.location, caller.location) - dist2(y.location, caller.location));
    pool = c >= 0 ? pool.slice(0, c) : pool.reverse().slice(0, -c);
  }
  if (!pool.length) return { targets: [], why: "No online player matches that selector." };
  return { targets: pool };
}

/**
 * Validate the numbers (vanilla semantics: seconds, amplifier 0 = level I).
 * @returns {{ok:true, ticks:number, amplifier:number, seconds:number}|{ok:false, why:string}}
 */
export function effectArgs(seconds, amplifier) {
  const sec = seconds === undefined ? DEFAULT_SECONDS : seconds;
  const amp = amplifier === undefined ? 0 : amplifier;
  if (!Number.isInteger(sec) || sec < 1 || sec > MAX_SECONDS) return { ok: false, why: `Duration must be 1-${MAX_SECONDS} seconds.` };
  if (!Number.isInteger(amp) || amp < 0 || amp > MAX_AMPLIFIER) return { ok: false, why: `Amplifier must be 0-${MAX_AMPLIFIER} (0 = level I).` };
  return { ok: true, ticks: Math.min(20000000, sec * 20), amplifier: amp, seconds: sec };
}

/** Roman level for messages (amplifier 0 -> I). */
export function levelText(amplifier) {
  const n = amplifier + 1;
  const r = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
  return r[n] ?? String(n);
}
