// V2.2 "Playtest Feedback & Improvements": admin Elo editing, podium
// mannequins, leaderboard placement, stats HUD, Trapper cleanup + redstone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { matchProfiles, parseAmount, computeElo, applyElo, describeEdit, ELO_MIN, ELO_MAX } from "../packs/TierPVP_BP/scripts/eloedit.js";
import { blueprintRegion, padBox, growBox, inBox, sameBlockFamily, specId } from "../packs/TierPVP_BP/scripts/blueprint.js";
import { applyV22Defaults } from "../packs/TierPVP_BP/scripts/migrate.js";
import { CONFIG } from "../packs/TierPVP_BP/scripts/config.js";
import { getKit } from "../packs/TierPVP_BP/scripts/kits.js";
import { LOBBY2_HOLOS, LOBBY2_PODIUMS, LOBBY2_NPCS, podiumSkin, buildLobbyV2, lobbyPatchV3Plan, LOBBY_V3_PATCH_BOXES } from "../packs/TierPVP_BP/scripts/lobbymap.js";
import { FFA_ARENAS, arenaPlan, innerBounds } from "../packs/TierPVP_BP/scripts/arenas.js";
import { LOBBY_ITEMS, TEMP_FIGHT_ITEMS, isAllowedOutsideFight } from "../packs/TierPVP_BP/scripts/kitapply.js";
import { hudDecision, podiumName } from "../packs/TierPVP_BP/scripts/lobby.js";
import { registerCommands } from "../packs/TierPVP_BP/scripts/commands.js";

const require = createRequire(import.meta.url);
const { MinecraftItemTypes } = require("@minecraft/vanilla-data");
const ITEM_IDS = new Set(Object.values(MinecraftItemTypes));

// ---------------------------------------------------------------------------
//  1. Admin Elo editing
// ---------------------------------------------------------------------------
const PROFILES = [
  { id: "1", name: "Steve", elo: 1200 },
  { id: "2", name: "SteveTheGreat", elo: 900 },
  { id: "3", name: "Alex", elo: 1500 },
  { id: "4", name: "MADHUP", elo: 2100 },
  { id: "5", name: "?", elo: 750 }, // never-named profile: never offered
];

test("Elo edit: search is exact first, then prefix, then contains; never guesses", () => {
  assert.deepEqual(matchProfiles("steve", PROFILES).map((p) => p.id), ["1"]); // exact beats prefix
  assert.deepEqual(matchProfiles("STEVEThe", PROFILES).map((p) => p.id), ["2"]);
  assert.deepEqual(matchProfiles("ste", PROFILES).map((p) => p.id), ["1", "2"]); // ambiguous -> caller shows a list
  assert.deepEqual(matchProfiles("lex", PROFILES).map((p) => p.id), ["3"]); // contains
  assert.deepEqual(matchProfiles("  §cmadhup ", PROFILES).map((p) => p.id), ["4"]); // trims + strips colour codes
  assert.deepEqual(matchProfiles("", PROFILES), []);
  assert.deepEqual(matchProfiles("?", PROFILES), []);
  assert.deepEqual(matchProfiles("nobody", PROFILES), []);
});

test("Elo edit: amount validation rejects anything that is not a whole number", () => {
  for (const ok of ["1200", " 50 ", "+50", "-50", "0", "5000"]) assert.equal(parseAmount(ok).ok, true, ok);
  for (const bad of ["", " ", "12.5", "1e3", "0x10", "abc", "50abc", "--5", "999999", undefined, null]) assert.equal(parseAmount(bad).ok, false, String(bad));
  assert.equal(parseAmount("+75").value, 75);
  assert.equal(parseAmount("-75").value, -75);
});

test("Elo edit: set / add / subtract with range checks and clamping", () => {
  assert.deepEqual(computeElo(1000, "set", 1234), { ok: true, before: 1000, after: 1234, clamped: false });
  assert.equal(computeElo(1000, "set", -1).ok, false);
  assert.equal(computeElo(1000, "set", ELO_MAX + 1).ok, false);
  assert.equal(computeElo(1000, "set", ELO_MIN).after, 0);
  assert.equal(computeElo(1000, "add", 50).after, 1050);
  assert.equal(computeElo(1000, "sub", 50).after, 950);
  assert.equal(computeElo(1000, "sub", -50).after, 950, "subtract always subtracts");
  assert.equal(computeElo(1000, "add", 0).ok, false);
  assert.equal(computeElo(1000, "add", ELO_MAX + 1).ok, false);
  const low = computeElo(30, "sub", 100);
  assert.deepEqual([low.after, low.clamped], [0, true]);
  const high = computeElo(4990, "add", 100);
  assert.deepEqual([high.after, high.clamped], [ELO_MAX, true]);
  assert.equal(computeElo(1000, "nope", 1).ok, false);
});

test("Elo edit: overall edit sets peak + ends placement; kit edit only touches that kit", () => {
  const p = { elo: 750, peak: 800, placed: false, kits: { sword: { e: 1000 } } };
  const kitStats = (pr, id) => (pr.kits[id] ??= { e: 1000 });
  applyElo(p, undefined, 1300, kitStats);
  assert.deepEqual([p.elo, p.peak, p.placed], [1300, 1300, true]);
  applyElo(p, undefined, 1100, kitStats);
  assert.deepEqual([p.elo, p.peak], [1100, 1300], "peak never goes down");
  applyElo(p, "sword", 1777, kitStats);
  assert.equal(p.kits.sword.e, 1777);
  assert.equal(p.elo, 1100);
  assert.match(describeEdit({ target: "Steve", op: "add", amount: 50, before: 1000, after: 1050 }), /Steve Elo \+50: 1000 -> 1050/);
});

test("Elo commands: /setelo, /addelo, /resetstats, /hud registered without operator level", () => {
  const cmds = new Map();
  registerCommands({ registerEnum() {}, registerCommand: (def, cb) => cmds.set(def.name, def) });
  for (const c of ["setelo", "addelo", "resetstats", "hud", "admin"]) assert.ok(cmds.has(`tpvp:${c}`), `missing /${c}`);
  // Permission is checked in the script (MADHUP only, works without op).
  const src = readFileSync(new URL("../packs/TierPVP_BP/scripts/commands.js", import.meta.url), "utf8");
  for (const c of ["setelo", "addelo", "resetstats"]) {
    const body = src.slice(src.indexOf(`def("${c}"`), src.indexOf(`def("${c}"`) + 700);
    assert.match(body, /canAdmin\(player\)/, `/${c} must check canAdmin`);
    assert.match(body, /pickProfile/, `/${c} must resolve saved (offline) profiles`);
  }
  assert.deepEqual(CONFIG.admin.names, ["MADHUP"]);
  assert.equal(CONFIG.admin.allowOperators, false);
});

// ---------------------------------------------------------------------------
//  2/3. Lobby: podium mannequins + readable boards
// ---------------------------------------------------------------------------
const C = { x: 0, y: 150, z: 0 };
const lobbyBp = (() => {
  const plan = buildLobbyV2(C);
  return blueprintRegion(plan, { x: -50, y: 144, z: -50 }, { x: 50, y: 180, z: 50 });
})();
const blockAt = (x, dy, z) => specId(lobbyBp.at(Math.floor(C.x + x), C.y + Math.floor(dy), Math.floor(C.z + z)) ?? "minecraft:air");
const isAir = (id) => id === "minecraft:air";

test("lobby revision bumped so the new layout is built once (data untouched)", () => {
  // V2.5 bumped it again (4: annex gates); still patched in place from 3.
  assert.ok(CONFIG.world.lobbyVersion >= 3);
});

test("podium mannequins stand ON their podium blocks, with room for the body", () => {
  assert.equal(LOBBY2_PODIUMS.length, 3);
  assert.deepEqual(LOBBY2_PODIUMS.map((p) => p.rank), [1, 2, 3]);
  for (const sp of LOBBY2_PODIUMS) {
    assert.ok(!isAir(blockAt(sp.x, sp.y - 1, sp.z)), `#${sp.rank}: needs a block below`);
    assert.ok(isAir(blockAt(sp.x, sp.y, sp.z)) && isAir(blockAt(sp.x, sp.y + 1, sp.z)), `#${sp.rank}: body space must be air`);
  }
  // #1 highest, then #2, then #3
  const [a, b, c] = LOBBY2_PODIUMS;
  assert.ok(a.y > b.y && b.y > c.y);
});

test("podium mannequins look different: own armour per place, valid vanilla items", () => {
  const chests = LOBBY2_PODIUMS.map((p) => p.gear["slot.armor.chest"]);
  assert.equal(new Set(chests).size, 3, "each place wears different armour");
  for (const sp of LOBBY2_PODIUMS) for (const item of Object.values(sp.gear)) assert.ok(ITEM_IDS.has(`minecraft:${item}`), `unknown item ${item}`);
  // Skin: built-in Steve (0) / Alex (1) only, stable per name, both used.
  const names = ["MADHUP", "Steve", "Alex", "Notch", "Dream", "Technoblade", "a", "bb"];
  for (const n of names) {
    assert.ok([0, 1].includes(podiumSkin(n)));
    assert.equal(podiumSkin(n), podiumSkin(n));
  }
  assert.equal(new Set(names.map(podiumSkin)).size, 2);
});

test("podium name tags follow the leaderboard (and show ??? when the place is empty)", () => {
  assert.match(podiumName(1, undefined), /#1[\s\S]*\?\?\?/);
  const t = podiumName(2, { name: "Alex", elo: 1600, placed: true, kills: 20 });
  assert.match(t, /#2/);
  assert.match(t, /Alex/);
  assert.match(t, /1600 Elo/);
});

test("every board's text sits low enough to read from the floor and is not inside blocks", () => {
  const LINE = 0.28;
  for (const [id, h] of Object.entries(LOBBY2_HOLOS)) {
    assert.ok(h.lines > 0, `${id}: lines`);
    assert.ok(h.y >= 2.2, `${id}: lowest line must clear players' heads (y=${h.y})`);
    const top = h.y + h.lines * LINE;
    assert.ok(top <= 7.5, `${id}: top line at ${top.toFixed(1)} blocks is too high to read`);
    assert.ok(isAir(blockAt(h.x, h.y, h.z)), `${id}: anchor is inside ${blockAt(h.x, h.y, h.z)}`);
  }
  for (const id of ["topElo", "topKills", "topPlaytime", "ffaInfo", "kitsA", "kitsB", "rules", "tiers", "practiceTop", "practiceDiff", "welcome"]) assert.ok(LOBBY2_HOLOS[id], `board ${id} missing`);
});

test("leaderboard backdrops were lowered to match the text (V2.2)", () => {
  // Top Elo board: black backing must end at dy 8 (was 13) and exist at dy 3.
  assert.equal(blockAt(0, 3, -42), "minecraft:black_concrete");
  assert.equal(blockAt(0, 8, -42), "minecraft:black_concrete");
  assert.notEqual(blockAt(0, 11, -42), "minecraft:black_concrete");
  // FFA / kits / rules backdrops too.
  assert.notEqual(blockAt(43, 10, 0), "minecraft:black_concrete");
  assert.notEqual(blockAt(-43, 10, -8), "minecraft:black_concrete");
  assert.notEqual(blockAt(-30, 9, -43), "minecraft:black_concrete");
  // Menu NPCs still stand where they did.
  for (const n of LOBBY2_NPCS) assert.ok(!isAir(blockAt(n.x, n.y - 1, n.z)), `${n.id} floor`);
});

test("lobby update is applied in place: patch = the new build inside its boxes, floors never cleared", () => {
  const patch = lobbyPatchV3Plan(C);
  const pb = blueprintRegion(patch, { x: -50, y: 144, z: -50 }, { x: 50, y: 180, z: 50 });
  let cells = 0;
  for (const bx of LOBBY_V3_PATCH_BOXES) {
    for (let y = bx.a[1]; y <= bx.b[1]; y++) for (let z = bx.a[2]; z <= bx.b[2]; z++) for (let x = bx.a[0]; x <= bx.b[0]; x++) {
      assert.deepEqual(pb.at(x, C.y + y, z), lobbyBp.at(x, C.y + y, z), `${x},${y},${z}`);
      cells++;
    }
  }
  assert.ok(cells < 4000, "small patch, not a rebuild");
  // Nothing outside the boxes, and no floor cell (dy 0) is ever set to air.
  for (const op of patch.allOps()) {
    assert.ok(LOBBY_V3_PATCH_BOXES.some((bx) => op.a.x >= bx.a[0] && op.b.x <= bx.b[0] && op.a.z >= bx.a[2] && op.b.z <= bx.b[2] && op.a.y >= C.y + bx.a[1] && op.b.y <= C.y + bx.b[1]));
    if (op.a.y === C.y) assert.notEqual(specId(op.block), "minecraft:air", "floor stays solid");
  }
  const src = readFileSync(new URL("../packs/TierPVP_BP/scripts/setup.js", import.meta.url), "utf8");
  assert.match(src, /lobbyPatchable\(\)/);
});

// ---------------------------------------------------------------------------
//  4. Stats HUD
// ---------------------------------------------------------------------------
test("stats HUD: resource pack moves the action bar to the top of the screen", () => {
  const raw = readFileSync(new URL("../packs/TierPVP_RP/ui/hud_screen.json", import.meta.url), "utf8");
  const ui = JSON.parse(raw);
  assert.equal(ui.namespace, "hud");
  const el = ui.hud_actionbar_text;
  assert.equal(el.anchor_from, "top_middle");
  assert.equal(el.anchor_to, "top_middle");
  assert.ok(el.offset[1] >= 10 && el.offset[1] <= 40);
  // Only the position is overridden: the vanilla text, background and fade stay.
  assert.deepEqual(Object.keys(el).sort(), ["anchor_from", "anchor_to", "offset"]);
});

test("stats HUD: hidden when off, in menus, after a hotbar change, during notices", () => {
  const base = { enabled: true, mode: "lobby", queued: false, cutscene: false, formsOpen: 0, tick: 1000, holdUntil: 0, slotChanged: false, shownTick: undefined };
  assert.equal(hudDecision(base), "show");
  assert.equal(hudDecision({ ...base, enabled: false }), "hide");
  assert.equal(hudDecision({ ...base, mode: "ffa" }), "hide");
  assert.equal(hudDecision({ ...base, queued: true }), "hide");
  assert.equal(hudDecision({ ...base, cutscene: true }), "hide");
  assert.equal(hudDecision({ ...base, holdUntil: 1040 }), "hide");
  assert.equal(hudDecision({ ...base, formsOpen: 1 }), "hide");
  assert.equal(hudDecision({ ...base, formsOpen: 1, shownTick: 990 }), "clear", "menu opened while it was showing -> clear it now");
  assert.equal(hudDecision({ ...base, slotChanged: true, shownTick: 990 }), "clear", "item name pops up -> clear");
  assert.equal(hudDecision({ ...base, slotChanged: true, shownTick: 500 }), "hide");
});

test("stats HUD preference: additive, idempotent default; an existing choice is kept", () => {
  const p = { elo: 1400, kills: 9, settings: { hints: false } };
  assert.equal(applyV22Defaults(p), true);
  assert.deepEqual(p.settings, { hints: false, hud: true });
  assert.equal(applyV22Defaults(p), false, "second run changes nothing");
  const off = { settings: { hints: true, hud: false } };
  assert.equal(applyV22Defaults(off), false);
  assert.equal(off.settings.hud, false, "a player's 'off' is never reset");
  const none = { elo: 1 };
  applyV22Defaults(none);
  assert.equal(none.settings.hud, true);
  assert.equal(none.elo, 1);
});

test("lobby hotbar: HUD toggle in the free slot 6, no slot clashes", () => {
  assert.equal(LOBBY_ITEMS.hud.slot, 6);
  assert.ok(ITEM_IDS.has(LOBBY_ITEMS.hud.id));
  const slots = Object.values(LOBBY_ITEMS).map((d) => d.slot);
  assert.equal(new Set(slots).size, slots.length);
});

// ---------------------------------------------------------------------------
//  5. Temporary Trapper items never survive into the lobby / AFK garden
// ---------------------------------------------------------------------------
test("lobby inventory guard: kit items (lava bucket...) are not allowed outside a fight", () => {
  const stack = (typeId, nameTag = undefined) => ({ typeId, nameTag });
  for (const id of ["minecraft:lava_bucket", "minecraft:water_bucket", "minecraft:powder_snow_bucket", "minecraft:bucket", "minecraft:cobblestone", "minecraft:sticky_piston", "minecraft:diamond_sword"]) {
    assert.equal(isAllowedOutsideFight(stack(id), "lobby"), false, id);
    assert.equal(isAllowedOutsideFight(stack(id), "afk"), false, id);
  }
  // A real lobby item is kept; the same item WITHOUT the lobby name is not.
  const d = LOBBY_ITEMS.duels;
  assert.equal(isAllowedOutsideFight(stack(d.id, d.name), "lobby"), true);
  assert.equal(isAllowedOutsideFight(stack(d.id), "lobby"), false);
  assert.equal(isAllowedOutsideFight(stack("minecraft:clock", "§e§lLeave AFK §r§7(use)"), "afk"), true);
  assert.equal(isAllowedOutsideFight(stack("minecraft:clock", "§e§lLeave AFK §r§7(use)"), "lobby"), false);
  for (const id of ["minecraft:lava_bucket", "minecraft:water_bucket", "minecraft:powder_snow_bucket", "minecraft:bucket"]) assert.ok(TEMP_FIGHT_ITEMS.includes(id));
  for (const id of TEMP_FIGHT_ITEMS) assert.ok(ITEM_IDS.has(id), id);
});

test("every exit path schedules the cleanup (death respawn, /spawn, join after restart/logout)", () => {
  const lobby = readFileSync(new URL("../packs/TierPVP_BP/scripts/lobby.js", import.meta.url), "utf8");
  const main = readFileSync(new URL("../packs/TierPVP_BP/scripts/main.js", import.meta.url), "utf8");
  const send = lobby.slice(lobby.indexOf("export function sendToLobby"), lobby.indexOf("export function sendToLobby") + 1400);
  assert.match(send, /giveLobbyItems\(player\)/);
  assert.match(send, /purgeFightItems\(player, true\)/, "delayed re-check after arriving");
  // 2.8.1: the periodic sweep is throttled (every second for 15 s after arriving, then every 4 s; see tests/v281 lobby-purge)
  assert.match(lobby, /s\.mode === "lobby" \|\| s\.mode === "afk"/, "periodic sweep");
  assert.match(lobby, /PURGE_FAST_TICKS \|\| \(purgeRound \+ idx\) % PURGE_EVERY === 0\) purgeFightItems\(pl\)/, "periodic sweep (throttled)");
  const join = main.slice(main.indexOf("function onJoin"), main.indexOf("function onJoin") + 1500);
  assert.match(join, /giveLobbyItems\(player\)/, "join while the lobby is (re)building still cleans the inventory");
});

// ---------------------------------------------------------------------------
//  6. Trapper redstone + blueprint repair
// ---------------------------------------------------------------------------
test("Trapper: pistons, sticky pistons and observers in every mode, plus more redstone", () => {
  const t = getKit("trapper");
  const byId = new Map(t.items.map((i) => [i.id.replace("minecraft:", ""), i]));
  for (const id of ["sticky_piston", "piston", "observer", "redstone", "redstone_torch", "repeater", "comparator", "lever", "stone_button", "stone_pressure_plate", "tripwire_hook", "target", "redstone_block", "dispenser", "trapdoor"]) {
    assert.ok(byId.has(id), `trapper needs ${id}`);
    assert.equal(byId.get(id).modes, undefined, `${id} must work in FFA, duels and practice`);
    assert.ok(ITEM_IDS.has(`minecraft:${id}`), `${id} must be a vanilla item`);
  }
  for (const id of ["slime", "honey_block", "tnt"]) assert.ok(!byId.has(id), `${id} is deliberately not in the kit (see docs)`);
  assert.ok(t.items.every((i) => i.slot >= 0 && i.slot <= 35));
});

test("blueprint: rasterising a real FFA map gives exactly the block the build would place", () => {
  const arena = FFA_ARENAS[0];
  const plan = arenaPlan(arena);
  const ib = innerBounds(arena);
  const c = arena.center;
  const box = { min: { x: c.x - 6, y: ib.min.y, z: c.z - 6 }, max: { x: c.x + 6, y: c.y + 6, z: c.z + 6 } };
  const bp = blueprintRegion(plan, box.min, box.max);
  const ops = plan.allOps();
  // Naive reference: last op covering the cell wins (that's how runPlan works).
  const naive = (x, y, z) => {
    let found;
    for (const op of ops) if (x >= op.a.x && x <= op.b.x && y >= op.a.y && y <= op.b.y && z >= op.a.z && z <= op.b.z) found = op.block;
    return found;
  };
  let checked = 0;
  for (let y = box.min.y; y <= box.max.y; y += 1) {
    for (let z = box.min.z; z <= box.max.z; z += 3) {
      for (let x = box.min.x; x <= box.max.x; x += 3) {
        assert.deepEqual(bp.at(x, y, z), naive(x, y, z), `${x},${y},${z}`);
        assert.notEqual(bp.at(x, y, z), undefined, "the arena shell clears everything first, so every cell is known");
        checked++;
      }
    }
  }
  assert.ok(checked > 300);
  assert.notEqual(specId(bp.at(c.x, arena.floorY - 1, c.z)), "minecraft:air", "floor below the centre is solid");
  assert.equal(bp.at(box.max.x + 1, c.y, c.z), undefined, "outside the region");
});

test("blueprint helpers: padding is clipped to the arena; families treat flowing = source", () => {
  const bounds = { min: { x: 0, y: 0, z: 0 }, max: { x: 100, y: 50, z: 100 } };
  let z = growBox(undefined, 10, 5, 10);
  z = growBox(z, 12, 7, 3);
  assert.deepEqual(z, { min: { x: 10, y: 5, z: 3 }, max: { x: 12, y: 7, z: 10 } });
  const p = padBox(z, 8, bounds);
  assert.deepEqual(p, { min: { x: 2, y: 0, z: 0 }, max: { x: 20, y: 15, z: 18 } });
  assert.ok(inBox(p, 2, 0, 0) && !inBox(p, 21, 0, 0));
  assert.equal(padBox({ min: { x: 200, y: 0, z: 0 }, max: { x: 201, y: 0, z: 0 } }, 1, bounds), undefined);
  assert.ok(sameBlockFamily("minecraft:flowing_water", "minecraft:water"));
  assert.ok(!sameBlockFamily("minecraft:water", "minecraft:lava"));
  assert.ok(CONFIG.kits.trapperRepairPistonPad >= 26, "covers a full piston push (12 + head) chained once");
  assert.ok(CONFIG.kits.trapperRepairPad >= 7, "covers lava/water flow");
});

test("the repair never runs against a live Trapper and is persisted for restarts", () => {
  const src = readFileSync(new URL("../packs/TierPVP_BP/scripts/kitrules.js", import.meta.url), "utf8");
  assert.match(src, /if \(trapperKeeps\(k\)\) continue;/, "positions a live Trapper keeps are skipped");
  assert.match(src, /live\.some\(\(b\) => inBox\(b, x, y, z\)\)/, "other live Trappers' zones are skipped");
  assert.match(src, /JOURNAL_KEY\}:zr/, "zones + queued repairs are saved");
  assert.match(src, /world\.afterEvents\.pistonActivate\.subscribe/, "piston activity is tracked (stable event)");
  assert.match(src, /z\.a\.startsWith\("ffa_"\) \|\| z\.a\.startsWith\("practice_"\)\) queueRepair/, "FFA (and practice) arenas are repaired on every Trapper life end");
});
