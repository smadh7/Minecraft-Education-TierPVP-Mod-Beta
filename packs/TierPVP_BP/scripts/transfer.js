// =============================================================================
//  Portable save transfer (V2.3) - pure module, unit tested in Node.
//
//  Minecraft Education 26.32's stable Script API (@minecraft/server 2.6.0,
//  @minecraft/server-ui 2.0.0) has NO file access: an add-on cannot create,
//  download or read a file. (@minecraft/server-net / -admin only exist as
//  beta modules for Bedrock Dedicated Server and are not available here.)
//  So the export is a portable TEXT code instead:
//
//    profiles + playtime + server settings  -> JSON
//    -> LZ compression (URL-safe 64-letter alphabet, no spaces, no dots)
//    -> split into PARTS, each self-describing and checksummed:
//
//         TP1.<exportId>.<part>.<parts>.<crc32>.<data>     (numbers base36)
//
//  Parts can be pasted in any order, in any number of form text boxes, over
//  several sessions; a cut-off or mistyped part is rejected by its checksum,
//  the whole payload carries a second checksum (`sum`). The same parts are
//  also written into item lore (20 lines x 50 chars = one 1000-char part per
//  paper) for the Structure-Block file route (transferui.js).
//
//  Nothing in here touches the world: transferui.js does the I/O.
// =============================================================================

import { vowsOf } from "./vowlogic.js";
import { TITLES, FLASHES, COMPANIONS, TRAILS, CELEBRATIONS, CAPES, roleTitleHeld } from "./cosmetics.js";
import { cleanFeats, mergeFeats } from "./streaklogic.js";
import { getKit } from "./kits.js";
import { QUESTS, QUEST_ELO_MAX } from "./questlogic.js";
import { MACE_VARIANTS, LAYOUT_SLOT_MAX } from "./loadout.js";
import { cleanClutch, clutchChoice, mergeClutch, sameClutch } from "./clutchlogic.js";
import { cleanPk, cleanEggs, mergePk } from "./annexlogic.js";
import { CONFIG as CFG25 } from "./config.js";

export const TRANSFER_FORMAT = "tierpvp-export";
/** Format version written by this build. Imports accept 1..TRANSFER_VERSION. */
export const TRANSFER_VERSION = 1;
export const PART_TAG = "TP1";
/** Hard cap for one import (characters of code), keeps world storage sane. */
export const MAX_IMPORT_CHARS = 3_000_000;
/** One paper's lore: 20 lines x 50 characters. */
export const LORE_LINES = 20;
export const LORE_LINE_LEN = 50;
export const PAPER_PART_LEN = LORE_LINES * LORE_LINE_LEN;

// -----------------------------------------------------------------------------
//  CRC-32 (IEEE)
// -----------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** CRC-32 of a string's UTF-16 code units (both sides use the same rule). */
export function crc32(str) {
  let c = 0xffffffff;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    c = CRC_TABLE[(c ^ (code & 0xff)) & 0xff] ^ (c >>> 8);
    if (code > 0xff) c = CRC_TABLE[(c ^ (code >>> 8)) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

// -----------------------------------------------------------------------------
//  LZ compression (the LZ-string algorithm, 6 bits per output letter)
// -----------------------------------------------------------------------------
export const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const REVERSE = new Map([...ALPHABET].map((c, i) => [c, i]));

/** Compress any string to letters of ALPHABET only. */
export function lzCompress(input) {
  if (typeof input !== "string" || input.length === 0) return "";
  const bitsPerChar = 6;
  const dict = new Map();
  const toCreate = new Set();
  let w = "";
  let enlargeIn = 2;
  let dictSize = 3;
  let numBits = 2;
  const out = [];
  let val = 0;
  let pos = 0;
  const bit = (b) => {
    val = (val << 1) | b;
    if (pos === bitsPerChar - 1) {
      pos = 0;
      out.push(ALPHABET.charAt(val));
      val = 0;
    } else pos++;
  };
  const bits = (value, n) => {
    for (let i = 0; i < n; i++) {
      bit(value & 1);
      value >>= 1;
    }
  };
  const emitW = () => {
    if (toCreate.has(w)) {
      const code = w.charCodeAt(0);
      if (code < 256) {
        bits(0, numBits);
        bits(code, 8);
      } else {
        bits(1, numBits);
        bits(code, 16);
      }
      enlargeIn--;
      if (enlargeIn === 0) {
        enlargeIn = 2 ** numBits;
        numBits++;
      }
      toCreate.delete(w);
    } else {
      bits(/** @type {number} */ (dict.get(w)), numBits);
    }
    enlargeIn--;
    if (enlargeIn === 0) {
      enlargeIn = 2 ** numBits;
      numBits++;
    }
  };
  for (let i = 0; i < input.length; i++) {
    const c = input.charAt(i);
    if (!dict.has(c)) {
      dict.set(c, dictSize++);
      toCreate.add(c);
    }
    const wc = w + c;
    if (dict.has(wc)) {
      w = wc;
    } else {
      emitW();
      dict.set(wc, dictSize++);
      w = c;
    }
  }
  if (w !== "") emitW();
  bits(2, numBits); // end of stream
  for (;;) {
    val <<= 1;
    if (pos === bitsPerChar - 1) {
      out.push(ALPHABET.charAt(val));
      break;
    }
    pos++;
  }
  return out.join("");
}

/** Inverse of lzCompress. Returns null for corrupt input. */
export function lzDecompress(input) {
  if (typeof input !== "string") return null;
  if (input.length === 0) return "";
  for (const ch of input) if (!REVERSE.has(ch)) return null;
  const resetValue = 32;
  const next = (i) => REVERSE.get(input.charAt(i)) ?? 0;
  const data = { val: next(0), position: resetValue, index: 1 };
  const read = (n) => {
    let b = 0;
    let power = 1;
    const max = 2 ** n;
    while (power !== max) {
      const resb = data.val & data.position;
      data.position >>= 1;
      if (data.position === 0) {
        data.position = resetValue;
        data.val = next(data.index++);
      }
      b |= (resb > 0 ? 1 : 0) * power;
      power *= 2;
    }
    return b;
  };
  /** @type {(string|number)[]} */
  const dict = [0, 1, 2];
  let enlargeIn = 4;
  let dictSize = 4;
  let numBits = 3;
  let c;
  switch (read(2)) {
    case 0:
      c = String.fromCharCode(read(8));
      break;
    case 1:
      c = String.fromCharCode(read(16));
      break;
    default:
      return "";
  }
  dict[3] = c;
  let w = c;
  const result = [c];
  for (;;) {
    if (data.index > input.length + 1) return null;
    let code = read(numBits);
    if (code === 0 || code === 1) {
      dict[dictSize++] = String.fromCharCode(read(code === 0 ? 8 : 16));
      code = dictSize - 1;
      enlargeIn--;
    } else if (code === 2) {
      return result.join("");
    }
    if (enlargeIn === 0) {
      enlargeIn = 2 ** numBits;
      numBits++;
    }
    let entry;
    if (typeof dict[code] === "string") entry = /** @type {string} */ (dict[code]);
    else if (code === dictSize) entry = w + w.charAt(0);
    else return null;
    result.push(entry);
    dict[dictSize++] = w + entry.charAt(0);
    enlargeIn--;
    w = entry;
    if (enlargeIn === 0) {
      enlargeIn = 2 ** numBits;
      numBits++;
    }
    if (result.length > MAX_IMPORT_CHARS * 8) return null;
  }
}

// -----------------------------------------------------------------------------
//  Parts
// -----------------------------------------------------------------------------
/** 5-letter export id (base36). */
export function newExportId(rand = Math.random) {
  return Math.floor(rand() * 36 ** 5)
    .toString(36)
    .padStart(5, "0")
    .slice(-5);
}

function header(id, i, n, data) {
  return `${PART_TAG}.${id}.${i.toString(36)}.${n.toString(36)}.${crc32(data).toString(36)}.`;
}

/**
 * Split a compressed payload into self-checking parts of at most `maxLen`
 * characters each (header included).
 * @param {string} payload compressed text (ALPHABET letters only)
 * @param {string} id
 * @param {number} maxLen total length of one part, >= 40
 * @returns {string[]}
 */
export function makeParts(payload, id, maxLen) {
  if (maxLen < 40) throw new Error("part length too small");
  // The header grows with the part count; size the data for the longest
  // header the count can produce (checksum <= 7 base36 digits) and iterate.
  let n = 1;
  for (let guard = 0; guard < 8; guard++) {
    const headLen = PART_TAG.length + 1 + id.length + 1 + n.toString(36).length * 2 + 2 + 7 + 1;
    const dataLen = maxLen - headLen;
    const need = Math.max(1, Math.ceil(payload.length / dataLen));
    if (need.toString(36).length <= n.toString(36).length) {
      const parts = [];
      for (let i = 0; i < need; i++) {
        const data = payload.slice(i * dataLen, (i + 1) * dataLen);
        parts.push(header(id, i + 1, need, data) + data);
      }
      return parts;
    }
    n = need;
  }
  throw new Error("could not size the parts");
}

/**
 * Put parts into text boxes of `boxLen` characters (parts joined by a space).
 * @param {string[]} parts
 * @param {number} boxLen
 * @returns {string[]}
 */
export function packBoxes(parts, boxLen) {
  const boxes = [];
  let cur = "";
  for (const p of parts) {
    if (cur && cur.length + 1 + p.length > boxLen) {
      boxes.push(cur);
      cur = "";
    }
    cur = cur ? `${cur} ${p}` : p;
  }
  if (cur) boxes.push(cur);
  return boxes;
}

/** Book & Quill limits (stable ItemBookComponent: 256 chars per page, 50 pages). */
export const BOOK_PAGE_LEN = 256;
export const BOOK_PAGES = 50;
/** Part length used for books / content log (a part may span pages). */
export const BOOK_PART_LEN = 1000;

/**
 * Lay parts out on book pages. Every book holds WHOLE parts only (joined
 * with a space, cut into 256-character pages, max 50 pages), so books can
 * be read in any order. A part may continue from one page to the next
 * inside a book; bookText joins the pages again.
 * @returns {string[][]} books -> pages
 */
export function partsToBooks(parts) {
  const cap = BOOK_PAGE_LEN * BOOK_PAGES;
  const books = [];
  let cur = "";
  const flush = () => {
    if (!cur) return;
    const pages = [];
    for (let i = 0; i < cur.length; i += BOOK_PAGE_LEN) pages.push(cur.slice(i, i + BOOK_PAGE_LEN));
    books.push(pages);
    cur = "";
  };
  for (const p of parts) {
    if (p.length > cap) throw new Error("part longer than a book");
    if (cur && cur.length + 1 + p.length > cap) flush();
    cur = cur ? `${cur} ${p}` : p;
  }
  flush();
  return books;
}

/** All pages of several books, in order, back to one text. */
export function bookText(books) {
  return books.map((pages) => pages.map((p) => p ?? "").join("")).join("");
}

/** Split one part into lore lines (paper items). */
export function partToLore(part) {
  const lines = [];
  for (let i = 0; i < part.length; i += LORE_LINE_LEN) lines.push(part.slice(i, i + LORE_LINE_LEN));
  return lines.slice(0, LORE_LINES);
}

/** Lore lines back to the part text (strips formatting codes a client may add). */
export function loreToText(lines) {
  return (lines ?? []).map((l) => String(l).replace(/§./g, "")).join("");
}

const PART_RE = /^TP1\.([0-9a-z]{5})\.([0-9a-z]{1,4})\.([0-9a-z]{1,4})\.([0-9a-z]{1,7})\.([A-Za-z0-9_-]*)$/;

/**
 * Find every part in free text (any whitespace / line breaks between them,
 * parts glued together, formatting codes...).
 * @returns {{parts: {id:string, i:number, n:number, data:string}[], bad: number}}
 *   bad = things that look like parts but fail the checksum / format (cut off, mistyped)
 */
export function parseParts(text) {
  const parts = [];
  let bad = 0;
  if (typeof text !== "string") return { parts, bad };
  const clean = text.replace(/§./g, "");
  for (const token of clean.split(/\s+/)) {
    if (!token) continue;
    for (const piece of token.split(/(?=TP1\.)/)) {
      if (!piece.startsWith("TP1.")) continue;
      const m = PART_RE.exec(piece);
      if (!m) {
        bad++;
        continue;
      }
      const i = parseInt(m[2], 36);
      const n = parseInt(m[3], 36);
      const crc = parseInt(m[4], 36);
      const data = m[5];
      if (!(i >= 1 && n >= 1 && i <= n) || crc32(data) !== crc) {
        bad++;
        continue;
      }
      parts.push({ id: m[1], i, n, data });
    }
  }
  return { parts, bad };
}

/**
 * Collection of received parts (persisted between form submissions).
 * @typedef {{id:string, n:number, got:Record<string,string>}} Stage
 */

/**
 * Add parsed parts to a stage. A part of a DIFFERENT export replaces the
 * stage only if `allowSwitch` (the UI asks first).
 * @param {Stage|undefined} stage
 * @param {{id:string,i:number,n:number,data:string}[]} parts
 * @returns {{stage: Stage|undefined, added:number, dup:number, other:string[]}}
 */
export function addToStage(stage, parts, allowSwitch = false) {
  let st = stage ? { id: stage.id, n: stage.n, got: { ...stage.got } } : undefined;
  let added = 0;
  let dup = 0;
  const other = new Set();
  for (const p of parts) {
    if (!st || ((st.id !== p.id || st.n !== p.n) && !Object.keys(st.got).length)) st = { id: p.id, n: p.n, got: {} };
    if (st.id !== p.id || st.n !== p.n) {
      if (allowSwitch) {
        st = { id: p.id, n: p.n, got: {} };
        other.clear();
      } else {
        other.add(`${p.id}/${p.n}`);
        continue;
      }
    }
    const k = String(p.i);
    if (st.got[k] === p.data) {
      dup++;
      continue;
    }
    st.got[k] = p.data;
    added++;
  }
  return { stage: st, added, dup, other: [...other] };
}

/** Part numbers still missing (1-based). */
export function missingParts(stage) {
  if (!stage) return [];
  const out = [];
  for (let i = 1; i <= stage.n; i++) if (stage.got[String(i)] === undefined) out.push(i);
  return out;
}

/** Joined payload if complete, else undefined. */
export function assemble(stage) {
  if (!stage || missingParts(stage).length) return undefined;
  let s = "";
  for (let i = 1; i <= stage.n; i++) s += stage.got[String(i)];
  return s;
}

// -----------------------------------------------------------------------------
//  Export object
// -----------------------------------------------------------------------------
/**
 * @typedef {object} ExportData
 * @property {string} f        TRANSFER_FORMAT
 * @property {number} v        format version
 * @property {string} app      add-on version that wrote it
 * @property {number} schema   profile schema at export time
 * @property {string} at       ISO date/time of the export
 * @property {string} id       export id (also in every part)
 * @property {string} [label]  free text the admin typed (e.g. "Main server")
 * @property {string} [by]     admin who exported
 * @property {Record<string, any>[]} profiles  stored profiles, exactly as saved
 * @property {Record<string, number>} playtime player id -> seconds
 * @property {Record<string, any>} [settings] server settings (reference; only imported on request)
 * @property {number} sum      crc32 of the body (profiles, playtime, settings)
 */

function bodyString(profiles, playtime, settings) {
  return JSON.stringify({ profiles, playtime, settings: settings ?? null });
}

/**
 * Build the export object (read-only: copies, never touches the inputs).
 * @returns {ExportData}
 */
export function buildExport({ profiles, playtime, settings, id, app, schema, label = "", by = "", at = new Date().toISOString() }) {
  const ps = profiles.map((p) => JSON.parse(JSON.stringify(p)));
  /** @type {Record<string, number>} */
  const pt = {};
  for (const [k, v] of Object.entries(playtime ?? {})) if (typeof v === "number" && Number.isFinite(v) && v > 0) pt[k] = Math.floor(v);
  const st = settings ? JSON.parse(JSON.stringify(settings)) : undefined;
  return { f: TRANSFER_FORMAT, v: TRANSFER_VERSION, app, schema, at, id, label: String(label).slice(0, 40), by, profiles: ps, playtime: pt, settings: st, sum: crc32(bodyString(ps, pt, st)) };
}

/** Export object -> compressed payload -> parts. */
export function encodeExport(exp, partLen) {
  const payload = lzCompress(JSON.stringify(exp));
  return { payload, parts: makeParts(payload, exp.id, partLen) };
}

/**
 * Payload -> export object (no validation of the content yet).
 * @returns {{ok:true, data:any} | {ok:false, error:string}}
 */
export function decodePayload(payload) {
  if (typeof payload !== "string" || payload.length > MAX_IMPORT_CHARS) return { ok: false, error: "The code is too large." };
  const json = lzDecompress(payload);
  if (json === null || json === "") return { ok: false, error: "The code is damaged (could not be decompressed)." };
  try {
    return { ok: true, data: JSON.parse(json) };
  } catch {
    return { ok: false, error: "The code is damaged (not valid data)." };
  }
}

// -----------------------------------------------------------------------------
//  Validation
// -----------------------------------------------------------------------------
const MAX_ELO = 10000;
const MAX_COUNT = 10_000_000;
const ID_RE = /^[A-Za-z0-9_:-]{1,64}$/;
const COUNTERS = ["kills", "deaths", "wins", "losses", "games", "streak", "bestStreak"];
const KIT_KEYS = ["k", "d", "w", "l", "g"];

const isCount = (v) => Number.isInteger(v) && v >= 0 && v <= MAX_COUNT;
const isElo = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= MAX_ELO;

/** Clean a player name: no formatting codes / control chars, 1..32 chars. */
export function cleanName(name) {
  if (typeof name !== "string") return "";
  return name
    .replace(/§./g, "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 32);
}

/**
 * Validate + normalise one imported profile. Unknown fields are dropped,
 * missing counters become 0, anything of the wrong type rejects the profile.
 * Runs AFTER migrateProfile, so old-schema exports are brought up to date first.
 * @param {any} raw
 * @param {{floor:number,start:number}} eloCfg
 * @returns {{ok:true, profile:Record<string,any>, notes:string[]} | {ok:false, error:string}}
 */
export function validateProfile(raw, eloCfg) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "not an object" };
  const id = typeof raw.id === "string" ? raw.id : typeof raw.id === "number" ? String(raw.id) : "";
  if (!ID_RE.test(id)) return { ok: false, error: "bad player id" };
  const name = cleanName(raw.name);
  if (!name || name === "?") return { ok: false, error: `no name (id ${id})` };
  if (!isElo(raw.elo)) return { ok: false, error: `${name}: Elo is not a number between 0 and ${MAX_ELO}` };
  const notes = [];
  const p = { id, name, elo: Math.round(Math.max(eloCfg.floor, raw.elo)) };
  p.peak = isElo(raw.peak) ? Math.round(Math.max(raw.peak, p.elo)) : p.elo;
  for (const k of COUNTERS) {
    const v = raw[k];
    if (v === undefined || v === null) p[k] = 0;
    else if (isCount(v)) p[k] = v;
    else return { ok: false, error: `${name}: ${k} is not a whole number >= 0` };
  }
  p.bestStreak = Math.max(p.bestStreak, p.streak);
  p.kits = {};
  if (raw.kits !== undefined) {
    if (!raw.kits || typeof raw.kits !== "object" || Array.isArray(raw.kits)) return { ok: false, error: `${name}: kit stats are damaged` };
    for (const [kid, ks] of Object.entries(raw.kits)) {
      if (!/^[a-z0-9_]{1,32}$/.test(kid) || !ks || typeof ks !== "object" || !isElo(ks.e) || !KIT_KEYS.every((k) => ks[k] === undefined || isCount(ks[k]))) {
        notes.push(`${name}: dropped damaged kit entry '${String(kid).slice(0, 20)}'`);
        continue;
      }
      p.kits[kid] = { e: Math.round(ks.e), k: ks.k ?? 0, d: ks.d ?? 0, w: ks.w ?? 0, l: ks.l ?? 0, g: ks.g ?? 0 };
    }
  }
  const st = raw.settings && typeof raw.settings === "object" ? raw.settings : {};
  p.settings = { hints: typeof st.hints === "boolean" ? st.hints : true, hud: typeof st.hud === "boolean" ? st.hud : true };
  // V2.4 settings (optional: V2.3 exports simply don't have them).
  if (typeof st.questHud === "boolean") p.settings.questHud = st.questHud;
  if (typeof st.watchFlashes === "boolean") p.settings.watchFlashes = st.watchFlashes;
  if (st.flashFx === "full" || st.flashFx === "soft" || st.flashFx === "off") p.settings.flashFx = st.flashFx; // V2.10
  if (typeof st.flashSkip === "boolean") p.settings.flashSkip = st.flashSkip; // V2.11 ALLOW SKIPPING VICTORY FLASHES
  const va = cleanVowAsk(st.vowAsk); // V2.12 per-kit "don't ask again" for the vow step
  if (va) p.settings.vowAsk = va;
  if (typeof st.animal === "string" && /^[a-z0-9_]{1,32}$/.test(st.animal)) p.settings.animal = st.animal;
  if (isCount(raw.combatLogs)) p.combatLogs = raw.combatLogs;
  if (Array.isArray(raw.clTimes)) p.clTimes = raw.clTimes.filter((t) => typeof t === "number" && Number.isFinite(t)).slice(-20);
  if (raw.practice && typeof raw.practice === "object") {
    const pr = raw.practice;
    const best = {};
    if (pr.best && typeof pr.best === "object") for (const [k, v] of Object.entries(pr.best)) if (/^[a-z0-9_]{1,32}$/.test(k) && typeof v === "number" && Number.isFinite(v) && v >= 0) best[k] = v;
    p.practice = { w: isCount(pr.w) ? pr.w : 0, l: isCount(pr.l) ? pr.l : 0, boss: isCount(pr.boss) ? pr.boss : 0, best };
  }
  if (Number.isInteger(raw.bestRank) && raw.bestRank >= 0 && raw.bestRank <= 20) p.bestRank = raw.bestRank;
  p.schema = Number.isInteger(raw.schema) ? raw.schema : 2;
  p.placed = typeof raw.placed === "boolean" ? raw.placed : true;
  for (const k of ["seenV21", "seenV22", "seenV23", "seenV24", "seenV25", "seenV27", "seenV28", "seenV291"]) if (raw[k] === true) p[k] = true;
  Object.assign(p, cleanV24Fields(raw, name, notes));
  Object.assign(p, cleanV25Fields(raw, name, notes));
  Object.assign(p, cleanV27Fields(raw, name, notes, { kills: p.kills, wins: p.wins }));
  if (typeof raw.legacyStartElo === "number") p.legacyStartElo = raw.legacyStartElo;
  if (typeof raw.migratedFrom === "string") p.migratedFrom = raw.migratedFrom.slice(0, 16);
  return { ok: true, profile: p, notes };
}

const QUEST_BY_ID = new Map(QUESTS.map((q) => [q.id, q]));
const uniqStr = (v, ok) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === "string" && ok(x)))] : []);

/**
 * V2.4 fields of an imported profile (all optional; V2.3 exports have none).
 * Only known ids survive; anything damaged is dropped with a note, never
 * guessed. Live titles (#1-#3) are never imported - they are recomputed
 * from this world's leaderboard. V2.4.1: the ADMIN role title is never an
 * unlock and is only kept as the equipped choice of a real admin name;
 * companions and the Spear variant are imported like the other unlocks.
 * @returns {Record<string, any>}
 */
export function cleanV24Fields(raw, name = "?", notes = []) {
  const out = {};
  if (raw.mace !== undefined) {
    if (typeof raw.mace === "string" && MACE_VARIANTS[raw.mace]) out.mace = raw.mace;
    else notes.push(`${name}: unknown Mace variant dropped`);
  }
  if (raw.spear !== undefined) {
    if (typeof raw.spear === "string" && MACE_VARIANTS[raw.spear]) out.spear = raw.spear;
    else notes.push(`${name}: unknown Spear variant dropped`);
  }
  if (raw.cos && typeof raw.cos === "object" && !Array.isArray(raw.cos)) {
    const c = raw.cos;
    // V2.7 "earned" titles are never copied: they come back from this world's
    // achievements / completed quests (repairRewards) on the next join.
    const titles = uniqStr(c.titles, (t) => !!TITLES[t] && !TITLES[t].dynamic && !TITLES[t].role && !TITLES[t].earned);
    const dropped = Array.isArray(c.titles) ? c.titles.filter((t) => typeof t === "string" && TITLES[t]?.earned).length : 0;
    if (dropped) notes.push(`${name}: ${dropped} V2.7 title(s) not copied (re-earned from quests / achievements here)`);
    const flashes = uniqStr(c.flashes, (f) => !!FLASHES[f] && !FLASHES[f].free);
    const companions = uniqStr(c.companions, (x) => !!COMPANIONS[x]);
    const okTitle = (t) => typeof t === "string" && !!TITLES[t] && (!TITLES[t].role || roleTitleHeld(TITLES[t].role, raw.name ?? name, raw.id)) && !TITLES[t].earned;
    out.cos = {
      title: okTitle(c.title) ? c.title : "",
      flash: typeof c.flash === "string" && FLASHES[c.flash] ? c.flash : "",
      titles,
      flashes,
    };
    if (companions.length || c.companion !== undefined) {
      out.cos.companions = companions;
      out.cos.companion = typeof c.companion === "string" && companions.includes(c.companion) ? c.companion : "";
    }
    // V2.12 capes (only written when the export has one)
    const capes = uniqStr(c.capes, (x) => !!CAPES[x]);
    if (capes.length) {
      out.cos.capes = capes;
      if (c.cape === "" || (typeof c.cape === "string" && capes.includes(c.cape))) out.cos.cape = c.cape;
    }
  }
  if (raw.quests && typeof raw.quests === "object" && !Array.isArray(raw.quests)) {
    const q = raw.quests;
    const known = (id) => QUEST_BY_ID.has(id);
    const prog = {};
    if (q.prog && typeof q.prog === "object") {
      for (const [qid, obj] of Object.entries(q.prog)) {
        const def = QUEST_BY_ID.get(qid);
        if (!def || !obj || typeof obj !== "object") continue;
        const keys = new Set(def.objectives.map((o) => o.key));
        const clean = {};
        for (const [k, v] of Object.entries(obj)) if (keys.has(k) && isCount(v)) clean[k] = v;
        if (Object.keys(clean).length) prog[qid] = clean;
      }
    }
    const started = {};
    if (q.started && typeof q.started === "object") for (const [qid, t] of Object.entries(q.started)) if (known(qid) && typeof t === "number" && Number.isFinite(t)) started[qid] = t;
    const done = uniqStr(q.done, known);
    out.quests = {
      active: typeof q.active === "string" && known(q.active) && !QUEST_BY_ID.get(q.active).secret && !done.includes(q.active) ? q.active : "",
      prog,
      done,
      claimed: uniqStr(q.claimed, known).filter((id) => done.includes(id)),
      started,
    };
    // V2.13 quest Elo ledgers (paid / waiting for placement): only for claimed
    // quests, only sane amounts, and only written when present.
    const claimedSet = new Set(out.quests.claimed);
    const ledger = (obj) => {
      const o = {};
      if (obj && typeof obj === "object" && !Array.isArray(obj))
        for (const [k, v] of Object.entries(obj)) if (claimedSet.has(k.split("@")[0]) && Number.isInteger(v) && v > 0 && v <= QUEST_ELO_MAX) o[k] = v;
      return o;
    };
    const paid = ledger(q.elo);
    const due = ledger(q.eloDue);
    for (const k of Object.keys(paid)) delete due[k];
    if (Object.keys(paid).length) out.quests.elo = paid;
    if (Object.keys(due).length) out.quests.eloDue = due;
  }
  if (raw.layouts && typeof raw.layouts === "object" && !Array.isArray(raw.layouts)) {
    const layouts = {};
    for (const [key, lay] of Object.entries(raw.layouts)) {
      if (!/^[a-z0-9_]{1,32}(:[a-z]{1,16})?$/.test(key) || !lay || typeof lay !== "object" || Array.isArray(lay)) continue;
      const clean = {};
      const used = new Set();
      for (const [from, to] of Object.entries(lay)) {
        const f = Number(from);
        // V2.8: 36 = the offhand (older exports only use 0-35 and import unchanged).
        if (!Number.isInteger(f) || f < 0 || f > LAYOUT_SLOT_MAX || !Number.isInteger(to) || to < 0 || to > LAYOUT_SLOT_MAX || used.has(to)) continue;
        clean[String(f)] = to;
        used.add(to);
      }
      if (Object.keys(clean).length) layouts[key] = clean;
    }
    out.layouts = layouts;
  }
  if (raw.secret && typeof raw.secret === "object" && !Array.isArray(raw.secret)) {
    out.secret = { buttons: uniqStr(raw.secret.buttons, (b) => ["red", "green", "blue"].includes(b)) };
    // V2.5 annex secrets (only written when the export has them, so V2.4 data compares unchanged).
    if (Array.isArray(raw.secret.eggs)) out.secret.eggs = cleanEggs(raw.secret.eggs);
  }
  if (Number.isInteger(raw.dataVersion) && raw.dataVersion > 0 && raw.dataVersion < 1000) out.dataVersion = raw.dataVersion;
  return out;
}

/**
 * V2.5 fields of an imported profile (optional; older exports have none):
 * the Water Clutch block (separate rating + training record) and the
 * parkour times. Damaged values are dropped with a note, never guessed.
 * @returns {Record<string, any>}
 */
export function cleanV25Fields(raw, name = "?", notes = []) {
  const out = {};
  if (raw.clutch !== undefined) {
    const c = cleanClutch(raw.clutch, CFG25.clutch);
    if (c) out.clutch = c;
    else notes.push(`${name}: damaged Water Clutch stats dropped`);
  }
  if (raw.pk !== undefined) {
    const pk = cleanPk(raw.pk);
    if (pk) out.pk = pk;
    else if (raw.pk && typeof raw.pk === "object" && Object.keys(raw.pk).length) notes.push(`${name}: damaged parkour times dropped`);
  }
  return out;
}

/**
 * V2.7 fields of an imported profile (optional; older exports have none):
 * killstreak / feat records (capped by the imported kills and wins, so a
 * hand-edited export cannot claim a 30-streak with 5 kills) and trails +
 * celebrations (known ids only; free ones are never stored).
 * @param {{kills?:number, wins?:number}} ctx
 * @returns {Record<string, any>}
 */
export function cleanV27Fields(raw, name = "?", notes = [], ctx = {}) {
  const out = {};
  if (raw.feats !== undefined) {
    const f = cleanFeats(raw.feats, { kills: ctx.kills, wins: ctx.wins, knownKit: (id) => !!getKit(id) });
    if (f) out.feats = f;
    else notes.push(`${name}: damaged killstreak records dropped`);
  }
  // V2.8: Binding Vows (vowlogic.js sanitises; an empty record is dropped).
  if (raw.vows !== undefined) {
    if (raw.vows && typeof raw.vows === "object" && !Array.isArray(raw.vows)) {
      const tmp = { vows: JSON.parse(JSON.stringify(raw.vows)) };
      const v = vowsOf(tmp);
      if (v.active || v.kept.length || v.cd || v.pact) out.vows = v; // V2.11: + the HEAVY SACRIFICE pact
    } else notes.push(`${name}: damaged vow record dropped`);
  }
  if (raw.fx !== undefined) {
    const x = raw.fx;
    if (x && typeof x === "object" && !Array.isArray(x)) {
      const trails = uniqStr(x.trails, (t) => !!TRAILS[t] && !TRAILS[t].free);
      const celebrations = uniqStr(x.celebrations, (c) => !!CELEBRATIONS[c] && !CELEBRATIONS[c].free);
      const okT = (t) => typeof t === "string" && !!TRAILS[t] && (TRAILS[t].free || trails.includes(t));
      const okC = (c) => typeof c === "string" && !!CELEBRATIONS[c] && (CELEBRATIONS[c].free || celebrations.includes(c));
      out.fx = { trail: okT(x.trail) ? x.trail : "", trails, celebration: okC(x.celebration) ? x.celebration : "", celebrations };
    } else notes.push(`${name}: damaged trails / celebrations dropped`);
  }
  return out;
}

/**
 * Import merge for V2.4 data (destination player already exists): unlocks,
 * completed quests, claimed rewards and secret progress are UNIONED (nothing
 * a player earned in either world is lost, nothing is granted twice);
 * quest progress takes the higher count; the destination's own choices
 * (equipped title / flash, Mace variant, layouts, active quest) win.
 */
export function mergeV24(incoming, existing, policy = "skip") {
  const p = incoming;
  const e = existing ?? {};
  const union = (a, b) => [...new Set([...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])])];
  if (e.cos || p.cos) {
    const ec = e.cos ?? {};
    const ic = p.cos ?? {};
    // V2.12: start from both objects (existing wins) so no field is ever dropped
    // (capes / the cape toggle / anything a newer version adds).
    p.cos = { ...ic, ...ec, title: ec.title || ic.title || "", flash: ec.flash || ic.flash || "", titles: union(ec.titles, ic.titles), flashes: union(ec.flashes, ic.flashes) };
    const capes = union(ec.capes, ic.capes);
    if (capes.length) p.cos.capes = capes;
    if (ec.cape !== undefined || ic.cape !== undefined) p.cos.cape = ec.cape ?? ic.cape;
    // V2.4.1 companions (only written when either side has them, so V2.4.0 data compares unchanged).
    const comps = union(ec.companions, ic.companions);
    if (comps.length || ec.companion !== undefined || ic.companion !== undefined) {
      p.cos.companions = comps;
      p.cos.companion = ec.companion || ic.companion || "";
    }
  }
  if (e.quests || p.quests) {
    const eq = e.quests ?? {};
    const iq = p.quests ?? {};
    const prog = JSON.parse(JSON.stringify(iq.prog ?? {}));
    for (const [qid, obj] of Object.entries(eq.prog ?? {})) {
      prog[qid] = prog[qid] ?? {};
      for (const [k, v] of Object.entries(obj ?? {})) if (typeof v === "number") prog[qid][k] = Math.max(prog[qid][k] ?? 0, v);
    }
    const done = union(eq.done, iq.done);
    p.quests = { active: eq.active || iq.active || "", prog, done, claimed: union(eq.claimed, iq.claimed).filter((id) => done.includes(id)), started: { ...(iq.started ?? {}), ...(eq.started ?? {}) } };
    if (p.quests.active && done.includes(p.quests.active)) p.quests.active = "";
    // V2.13: a reward paid on either side stays paid (never paid again);
    // earned-but-waiting ones are kept unless already paid.
    const paid = { ...(iq.elo ?? {}), ...(eq.elo ?? {}) };
    const due = { ...(iq.eloDue ?? {}), ...(eq.eloDue ?? {}) };
    for (const k of Object.keys(paid)) delete due[k];
    if (Object.keys(paid).length) p.quests.elo = paid;
    if (Object.keys(due).length) p.quests.eloDue = due;
  }
  if (e.layouts || p.layouts) p.layouts = { ...(p.layouts ?? {}), ...(e.layouts ?? {}) };
  if (typeof e.mace === "string") p.mace = e.mace;
  if (typeof e.spear === "string") p.spear = e.spear;
  if (e.secret || p.secret) {
    const eggs = Array.isArray(e.secret?.eggs) || Array.isArray(p.secret?.eggs) ? union(e.secret?.eggs, p.secret?.eggs) : undefined;
    p.secret = { buttons: union(e.secret?.buttons, p.secret?.buttons) };
    if (eggs) p.secret.eggs = eggs;
  }
  // V2.5 Water Clutch: the RATED block is chosen as a whole (a side that
  // never played loses nothing; otherwise the import policy decides); the
  // training record and parkour times keep the best of both. Repeat-safe.
  if (e.clutch || p.clutch) {
    const m = mergeClutch(e.clutch, p.clutch, clutchChoice(e.clutch, p.clutch, policy), CFG25.clutch);
    if (m) p.clutch = m;
  }
  if (e.pk || p.pk) {
    const pk = mergePk(e.pk, p.pk);
    if (pk) p.pk = pk;
    else delete p.pk;
  }
  // V2.7: killstreak records keep the best of both; trails / celebrations are
  // unioned (the destination's equipped choice wins). Only written when either
  // side has them, so V2.4-V2.6 data compares unchanged. Repeat-safe.
  if (e.feats || p.feats) {
    const f = mergeFeats(e.feats, p.feats);
    if (f) p.feats = f;
  }
  // V2.8: kept vows are unioned; the destination's bound vow wins.
  if (e.vows || p.vows) {
    const ev = vowsOf({ vows: e.vows });
    const pv = vowsOf({ vows: p.vows });
    p.vows = { active: pv.active || ev.active, prog: pv.active ? pv.prog : ev.prog, kept: union(ev.kept, pv.kept), cd: Math.max(ev.cd, pv.cd) };
    // V2.11: the destination's own pact choice wins; otherwise the imported one.
    const pact = pv.pact !== undefined ? pv.pact : ev.pact;
    if (pact) p.vows.pact = pact;
    else if (pv.pact !== undefined) p.vows.pact = "";
  }
  if (e.fx || p.fx) {
    const ef = e.fx ?? {};
    const pf = p.fx ?? {};
    p.fx = { trail: ef.trail || pf.trail || "", trails: union(ef.trails, pf.trails), celebration: ef.celebration || pf.celebration || "", celebrations: union(ef.celebrations, pf.celebrations) };
  }
  if (e.settings && p.settings) {
    for (const k of ["questHud", "watchFlashes", "flashSkip"]) if (typeof e.settings[k] === "boolean") p.settings[k] = e.settings[k];
    if (e.settings.flashFx === "full" || e.settings.flashFx === "soft" || e.settings.flashFx === "off") p.settings.flashFx = e.settings.flashFx;
    const va = cleanVowAsk(e.settings.vowAsk);
    if (va) p.settings.vowAsk = { ...(p.settings.vowAsk ?? {}), ...va };
  }
  if (typeof e.dataVersion === "number") p.dataVersion = Math.max(e.dataVersion, p.dataVersion ?? 0);
  return p;
}

const V24_KEYS = ["cos", "quests", "layouts", "secret", "mace", "spear", "clutch", "pk", "feats", "fx", "vows"];

/** JSON with sorted object keys and sorted string arrays (order-insensitive compare). */
function canon(v) {
  if (Array.isArray(v)) return `[${(v.every((x) => typeof x === "string") ? [...v].sort() : v).map(canon).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}

/**
 * For a player whose stats are NOT replaced (identical / kept): the V2.4
 * unlocks and quest completions from the import that this world's profile
 * lacks, merged in (union - nothing removed, stats untouched).
 * @returns {Record<string, any>|undefined} the profile to write, or undefined if nothing is new
 */
export function v24Additions(existing, incoming, policy = "skip") {
  if (!existing || !incoming) return undefined;
  const inc = {};
  for (const k of V24_KEYS) if (incoming[k] !== undefined) inc[k] = JSON.parse(JSON.stringify(incoming[k]));
  if (!Object.keys(inc).length) return undefined;
  const merged = mergeV24(inc, existing, policy);
  // A kept player's own choices never change (only unlocks / progress are added).
  if (merged.cos && existing.cos) {
    merged.cos.title = existing.cos.title ?? "";
    merged.cos.flash = existing.cos.flash ?? "";
    if (merged.cos.companion !== undefined) merged.cos.companion = existing.cos.companion ?? "";
    if (existing.cos.cape !== undefined) merged.cos.cape = existing.cos.cape; // V2.12
  }
  if (merged.fx && existing.fx) {
    merged.fx.trail = existing.fx.trail ?? "";
    merged.fx.celebration = existing.fx.celebration ?? "";
  }
  if (merged.quests && existing.quests) {
    const act = existing.quests.active ?? "";
    merged.quests.active = act && !merged.quests.done.includes(act) ? act : "";
  }
  const out = JSON.parse(JSON.stringify(existing));
  let changed = false;
  for (const k of V24_KEYS) {
    if (merged[k] === undefined) continue;
    // V2.5: an unplayed Water Clutch block on both sides is "the same".
    if (k === "clutch" && existing.clutch && sameClutch(merged.clutch, existing.clutch) && canon(merged.clutch.train) === canon(existing.clutch.train)) continue;
    if (canon(merged[k]) !== canon(existing[k])) {
      out[k] = merged[k];
      changed = true;
    }
  }
  return changed ? out : undefined;
}

const SETTINGS_SPEC = {
  ffaEnabled: "boolean",
  duelsEnabled: "boolean",
  practiceEnabled: "boolean",
  practiceDifficulty: "string",
  practiceDamagePct: "number",
  practiceHealthPct: "number",
  boxingHits: "number",
  eventsEnabled: "boolean",
  clutchEnabled: "boolean",
};

/** Only known server settings with the right type survive. */
export function cleanSettings(raw) {
  const out = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [k, t] of Object.entries(SETTINGS_SPEC)) {
    const v = raw[k];
    if (typeof v !== t) continue;
    if (t === "number" && !(Number.isFinite(v) && v >= 0 && v <= 1000)) continue;
    if (t === "string" && !/^[a-z0-9_]{1,24}$/.test(v)) continue;
    out[k] = v;
  }
  return out;
}

/**
 * Validate a decoded export. Profiles are migrated (old schemas) with
 * `migrate`, then validated one by one: a damaged profile is skipped and
 * reported, it never blocks the rest.
 * @param {any} data
 * @param {{migrate:(raw:any)=>any, eloCfg:{floor:number,start:number}}} env
 */
export function validateExport(data, env) {
  const errors = [];
  const warnings = [];
  if (!data || typeof data !== "object" || data.f !== TRANSFER_FORMAT) return { ok: false, errors: ["This is not a TierPvP export."], warnings };
  if (!Number.isInteger(data.v) || data.v < 1) return { ok: false, errors: ["Unknown export format version."], warnings };
  if (data.v > TRANSFER_VERSION) return { ok: false, errors: [`This export was made by a newer TierPvP (format v${data.v}, app ${String(data.app ?? "?")}). Update this world's add-on first.`], warnings };
  if (!Array.isArray(data.profiles)) return { ok: false, errors: ["The export has no player list."], warnings };
  const pt = data.playtime && typeof data.playtime === "object" ? data.playtime : {};
  if (typeof data.sum === "number" && crc32(bodyString(data.profiles, pt, data.settings)) !== data.sum) return { ok: false, errors: ["The export's checksum does not match (the data was changed or damaged)."], warnings };
  if (typeof data.sum !== "number") warnings.push("The export has no checksum.");
  const profiles = [];
  let invalid = 0;
  for (const raw of data.profiles) {
    let migrated = raw;
    try {
      migrated = env.migrate(raw);
    } catch {}
    const r = validateProfile(migrated, env.eloCfg);
    if (!r.ok) {
      invalid++;
      if (warnings.length < 40) warnings.push(`Skipped a damaged profile: ${/** @type {any} */ (r).error}`);
      continue;
    }
    for (const n of r.notes) if (warnings.length < 40) warnings.push(n);
    profiles.push(r.profile);
  }
  // Duplicates inside the export (same id or same name): keep the most played.
  const byKey = new Map();
  let dups = 0;
  for (const p of profiles) {
    const keys = [`id:${p.id}`, `n:${p.name.toLowerCase()}`];
    const prev = keys.map((k) => byKey.get(k)).find(Boolean);
    if (prev) {
      dups++;
      const better = p.games > prev.games || (p.games === prev.games && p.elo > prev.elo) ? p : prev;
      for (const k of [`id:${prev.id}`, `n:${prev.name.toLowerCase()}`, ...keys]) byKey.set(k, better);
      continue;
    }
    for (const k of keys) byKey.set(k, p);
  }
  const unique = [...new Set(byKey.values())];
  if (dups) warnings.push(`${dups} duplicate entr${dups === 1 ? "y" : "ies"} inside the export merged (kept the most played).`);
  const playtime = {};
  for (const [k, v] of Object.entries(pt)) if (ID_RE.test(k) && typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1e9) playtime[k] = Math.floor(v);
  return {
    ok: true,
    errors,
    warnings,
    invalid,
    export: { id: String(data.id ?? "?????"), v: data.v, app: String(data.app ?? "?"), at: String(data.at ?? ""), label: cleanName(data.label ?? ""), by: cleanName(data.by ?? ""), profiles: unique, playtime, settings: cleanSettings(data.settings) },
  };
}

// -----------------------------------------------------------------------------
//  Import planning (what will happen - shown in the preview, then applied)
// -----------------------------------------------------------------------------
const STAT_FIELDS = ["elo", "peak", "kills", "deaths", "wins", "losses", "games", "streak", "bestStreak"];

/** Same competitive data? (settings / flags don't count) */
export function sameStats(a, b) {
  if (!a || !b) return false;
  for (const k of STAT_FIELDS) if ((a[k] ?? 0) !== (b[k] ?? 0)) return false;
  const ka = a.kits ?? {};
  const kb = b.kits ?? {};
  const ids = new Set([...Object.keys(ka), ...Object.keys(kb)]);
  for (const id of ids) {
    const x = ka[id];
    const y = kb[id];
    if (!x || !y) {
      const z = x ?? y;
      if (z && (z.g || z.k || z.d || z.w || z.l)) return false;
      continue;
    }
    for (const k of ["e", "k", "d", "w", "l", "g"]) if ((x[k] ?? 0) !== (y[k] ?? 0)) return false;
  }
  return true;
}

/** A profile that never took part in anything (joined, never fought). */
export function isEmptyProfile(p, eloCfg) {
  if (!p) return true;
  const kitsPlayed = Object.values(p.kits ?? {}).some((k) => k && (k.g || k.k || k.d || k.w || k.l));
  return !p.games && !p.kills && !p.deaths && !p.wins && !p.losses && !kitsPlayed && (p.elo === eloCfg.start || p.elo === undefined);
}

/**
 * @typedef {"skip"|"replace"|"higher"} ConflictPolicy
 *   skip    keep the destination's data for players who exist on both sides (default, safest)
 *   replace use the imported data for them
 *   higher  use whichever side has the higher overall Elo
 *
 * @typedef {object} PlanItem
 * @property {"new"|"fill"|"same"|"keep"|"replace"} action
 *   new     player unknown here -> created
 *   fill    known here but never played (empty profile) -> filled with the imported stats
 *   same    already identical (imported before) -> nothing to do
 *   keep    conflict, destination kept (policy)
 *   replace conflict, imported data written
 * @property {Record<string,any>} incoming   validated imported profile
 * @property {Record<string,any>} [existing] destination profile it matched
 * @property {"id"|"name"} [matchedBy]
 * @property {string} targetId     destination storage id that will be written / kept
 * @property {number} [playtimeFrom] current destination seconds
 * @property {number} [playtimeTo]   seconds after the import (max of both, never lowered)
 * @property {boolean} [unlocks]    V2.4: identical / kept player who gets quest + cosmetic unlocks merged in
 * @property {ConflictPolicy} [policy] V2.5: the import policy (decides the Water Clutch block separately)
 */

/**
 * Work out what an import would do. Pure; never mutates its inputs.
 * Repeat-safe by construction: nothing is ever ADDED to existing numbers -
 * profiles are either kept or replaced as a whole, and playtime is the
 * larger of both sides. Importing the same export twice changes nothing
 * the second time.
 * @param {ReturnType<typeof validateExport>["export"]} exp
 * @param {{profiles: Record<string,any>[], playtime: Record<string,number>}} dest
 * @param {{policy?: ConflictPolicy, eloCfg:{start:number}}} opts
 */
export function planImport(exp, dest, opts) {
  const policy = opts.policy ?? "skip";
  // Player ids are per world (the first player of many worlds is
  // "-4294967295"), so players are matched by NAME. An id match only counts
  // when the stored name agrees (or is unknown).
  const byId = new Map(dest.profiles.map((p) => [p.id, p]));
  const byName = new Map();
  for (const p of dest.profiles) {
    const n = String(p.name ?? "").toLowerCase();
    if (n && n !== "?" && !byName.has(n)) byName.set(n, p);
  }
  const taken = new Set(dest.profiles.map((p) => p.id));
  /** @type {PlanItem[]} */
  const items = [];
  const usedTargets = new Set();
  let seq = 0;
  for (const inc of exp.profiles) {
    let existing = byName.get(inc.name.toLowerCase());
    /** @type {"id"|"name"|undefined} */
    let matchedBy = existing ? "name" : undefined;
    if (!existing) {
      const sameId = byId.get(inc.id);
      if (sameId && (!sameId.name || sameId.name === "?")) {
        existing = sameId;
        matchedBy = "id";
      }
    }
    let targetId;
    if (existing) targetId = existing.id;
    else {
      do targetId = `imp-${exp.id}-${(seq++).toString(36)}`;
      while (taken.has(targetId));
      taken.add(targetId);
    }
    if (usedTargets.has(targetId)) continue; // two imported entries resolved to one destination player
    usedTargets.add(targetId);
    /** @type {PlanItem["action"]} */
    let action;
    if (!existing) action = "new";
    else if (sameStats(existing, inc)) action = "same";
    else if (isEmptyProfile(existing, opts.eloCfg)) action = "fill";
    else if (policy === "replace") action = "replace";
    else if (policy === "higher") action = inc.elo > (existing.elo ?? 0) ? "replace" : "keep";
    else action = "keep";
    const ptFrom = Math.floor(dest.playtime[targetId] ?? 0);
    const ptIn = Math.floor(exp.playtime[inc.id] ?? 0);
    const unlocks = (action === "same" || action === "keep") && !!v24Additions(existing, inc, policy);
    items.push({ action, incoming: inc, existing, matchedBy, targetId, playtimeFrom: ptFrom, playtimeTo: Math.max(ptFrom, ptIn), unlocks, policy });
  }
  const count = (a) => items.filter((i) => i.action === a).length;
  return {
    items,
    counts: { new: count("new"), fill: count("fill"), same: count("same"), keep: count("keep"), replace: count("replace"), playtime: items.filter((i) => (i.playtimeTo ?? 0) > (i.playtimeFrom ?? 0)).length, unlocks: items.filter((i) => i.unlocks).length },
    policy,
  };
}

/**
 * The profile object to store for one plan item (undefined = leave as is).
 * Keeps the destination's storage id and current name for matched players,
 * marks brand-new players so they are linked by name when they first join
 * this world (their player id here may differ from the source world).
 */
export function profileToWrite(item, exportId, at) {
  // V2.4: stats stay as they are here, but unlocks / completed quests from
  // the other world are merged in (union; repeat imports add nothing).
  if (item.action === "same" || item.action === "keep") return v24Additions(item.existing, item.incoming, item.policy ?? "skip");
  const p = JSON.parse(JSON.stringify(item.incoming));
  p.id = item.targetId;
  if (item.existing) {
    if (item.existing.name && item.existing.name !== "?") p.name = item.existing.name;
    // Destination keeps its own once-only flags (welcome notes, celebrated titles).
    for (const k of ["seenV21", "seenV22", "seenV23", "seenV24", "seenV25", "seenV27", "seenV28", "seenV291"]) if (item.existing[k]) p[k] = true;
    mergeV24(p, item.existing, item.policy ?? "skip"); // V2.4: unlocks / quests unioned, the destination's own choices kept (V2.5: + Water Clutch / parkour)
    if (typeof item.existing.bestRank === "number") p.bestRank = Math.max(item.existing.bestRank, p.bestRank ?? 0);
    p.imp = { x: exportId, t: at };
  } else {
    p.imp = { x: exportId, t: at, link: true };
  }
  return p;
}

/** Should a player joining with (id, name) take over this imported profile? */
export function shouldLink(profile, joiningId, joiningName) {
  return !!profile && profile.imp?.link === true && profile.id !== joiningId && typeof profile.name === "string" && profile.name.toLowerCase() === String(joiningName).toLowerCase();
}

/** V2.12: `settings.vowAsk` = {kitId: false}; anything else is ignored (never trusted). */
function cleanVowAsk(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out = {};
  for (const [k, v] of Object.entries(raw)) if (v === false && /^[a-z0-9_]{1,32}$/.test(k)) out[k] = false;
  return Object.keys(out).length ? out : undefined;
}
