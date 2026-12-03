// V2.9.1: /tpvp:effect (usernames + selectors), the developer role (DEV,
// title CREATIVE MIND, DEV panel) and the Water Clutch judge change. Pure
// rules + the real modules against a SIMULATED engine - not an in-game test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { world, system, Player, GameMode } from "@minecraft/server";

const handlers = {};
const capture = (scope) => new Proxy({}, { get: (_t, name) => ({ subscribe: (f) => ((handlers[`${scope}.${String(name)}`] ??= []).push(f), f), unsubscribe: () => {} }) });
world.beforeEvents = capture("before");
world.afterEvents = capture("after");
const store = new Map();
world.getDynamicPropertyIds = () => [...store.keys()];
world.getDynamicProperty = (k) => store.get(k);
world.setDynamicProperty = (k, v) => (v === undefined ? store.delete(k) : store.set(k, v));
world.getDynamicPropertyTotalByteCount = () => 4096;
world.sendMessage = () => {};
system.runInterval = () => 0;
system.runTimeout = () => 0;
system.run = (f) => (f(), 0);
let players = [];
world.getAllPlayers = () => players;
world.getDimension = () => ({ getEntities: () => [{ typeId: "minecraft:zombie" }, { typeId: "minecraft:zombie" }, { typeId: "minecraft:item" }], spawnParticle() {}, runCommand: () => ({ successCount: 1 }), getPlayers: () => players, getBlock: () => ({ isAir: false }), setBlockType() {}, playSound() {} });

const E = await import("../packs/TierPVP_BP/scripts/effectlogic.js");
const { effectCommand } = await import("../packs/TierPVP_BP/scripts/effectcmd.js");
const R = await import("../packs/TierPVP_BP/scripts/roleslogic.js");
const RT = await import("../packs/TierPVP_BP/scripts/roles.js");
const DP = await import("../packs/TierPVP_BP/scripts/devpanel.js");
const C = await import("../packs/TierPVP_BP/scripts/cosmetics.js");
const { canAdmin } = await import("../packs/TierPVP_BP/scripts/admin.js");
const { CONFIG } = await import("../packs/TierPVP_BP/scripts/config.js");
const { judgeLanding } = await import("../packs/TierPVP_BP/scripts/clutchlogic.js");
const data = await import("../packs/TierPVP_BP/scripts/data.js");

function fakePlayer(name, at = { x: 0, y: 151, z: 0 }) {
  const p = Object.create(Player.prototype);
  Object.assign(p, {
    id: `id-${name}`,
    name,
    nameTag: `§7[LT4] §f${name}\n§bTitle`, // the TierPvP tier tag (why vanilla /effect missed)
    isValid: true,
    location: at,
    msgs: [],
    effects: [],
    tags: [],
    playerPermissionLevel: 0,
    getTags() {
      return this.tags;
    },
    hasTag(t) {
      return this.tags.includes(t);
    },
    addEffect(type, ticks, opts) {
      this.effects.push({ typeId: type.id ?? type, ticks, amp: opts?.amplifier ?? 0, particles: opts?.showParticles });
    },
    getEffects() {
      return this.effects;
    },
    getEffect(id) {
      return this.effects.find((e) => e.typeId === id);
    },
    removeEffect(id) {
      this.effects = this.effects.filter((e) => e.typeId !== id);
    },
    getGameMode: () => GameMode.Adventure,
    sendMessage(t) {
      this.msgs.push(typeof t === "string" ? t : JSON.stringify(t));
    },
    getComponent: () => undefined,
    onScreenDisplay: { setActionBar() {}, setTitle() {} },
  });
  return p;
}
const adminName = CONFIG.admin.names[0];

// ---------------------------------------------------------------- effect: pure
test("effect parse: names (any case, spaces, quotes) and selectors with arguments", () => {
  assert.deepEqual(E.parseTarget("MADHUP"), { kind: "name", name: "MADHUP" });
  assert.deepEqual(E.parseTarget('"Some Name"'), { kind: "name", name: "Some Name" });
  assert.deepEqual(E.parseTarget("Some Name"), { kind: "name", name: "Some Name" });
  assert.deepEqual(E.parseTarget("@a"), { kind: "selector", sel: "a", args: {} });
  assert.deepEqual(E.parseTarget("@r[c=2]"), { kind: "selector", sel: "r", args: { c: "2" } });
  assert.deepEqual(E.parseTarget("@a[name=\"Bob X\",r=10]"), { kind: "selector", sel: "a", args: { name: "Bob X", r: "10" } });
  assert.equal(E.parseTarget("@e").kind, "error");
  assert.equal(E.parseTarget("@x").kind, "error");
  assert.equal(E.parseTarget("@a[foo=1]").kind, "error");
  assert.equal(E.parseTarget("@a[r=abc]").kind, "error");
  assert.equal(E.parseTarget("").kind, "error");
  assert.equal(E.normEffect("minecraft:Speed"), "speed");
  assert.equal(E.normEffect("fire_resistance"), "fire_resistance");
  assert.equal(E.normEffect("sp eed"), "");
});

test("effect resolve: exact name beats prefix; ambiguous / offline / unknown are clear errors; only online players", () => {
  const on = [
    { id: "1", name: "MADHUP", location: { x: 0, y: 0, z: 0 } },
    { id: "2", name: "Mad Max", location: { x: 5, y: 0, z: 0 } },
    { id: "3", name: "Steve", location: { x: 50, y: 0, z: 0 }, tags: ["vip"] },
  ];
  const r = (s, c, opts) => E.resolveTargets(E.parseTarget(s), on, c, opts);
  assert.deepEqual(r("madhup").targets.map((p) => p.id), ["1"], "case-insensitive exact");
  assert.deepEqual(r('"mad max"').targets.map((p) => p.id), ["2"], "spaces");
  assert.deepEqual(r("ste").targets.map((p) => p.id), ["3"], "unique prefix");
  assert.match(r("mad").why, /matches 2 players/);
  assert.match(r("Alex", undefined, { known: ["alex"] }).why, /offline/);
  assert.match(r("Nobody").why, /No online player/);
  assert.equal(r("@a").targets.length, 3);
  assert.deepEqual(r("@s", on[1]).targets.map((p) => p.id), ["2"]);
  assert.deepEqual(r("@p", on[2]).targets.map((p) => p.id), ["3"], "@p from Steve = Steve (distance 0)");
  assert.deepEqual(r("@p", { id: "x", name: "x", location: { x: 4, y: 0, z: 0 } }).targets.map((p) => p.id), ["2"]);
  assert.equal(r("@r", undefined, { rng: () => 0 }).targets.length, 1);
  assert.equal(r("@r[c=2]", undefined, { rng: () => 0 }).targets.length, 2);
  assert.deepEqual(r("@a[tag=vip]").targets.map((p) => p.id), ["3"]);
  assert.deepEqual(r("@a[tag=!vip]").targets.map((p) => p.id), ["1", "2"]);
  assert.deepEqual(r("@a[r=10]", on[0]).targets.map((p) => p.id), ["1", "2"]);
  assert.deepEqual(r("@a[name=steve]").targets.map((p) => p.id), ["3"]);
  assert.match(r("@s").why, /needs a player/);
  assert.match(r("@a[name=ghost]").why, /No online player/);
});

test("effect numbers: vanilla semantics and limits", () => {
  assert.deepEqual(E.effectArgs(30, 2), { ok: true, ticks: 600, amplifier: 2, seconds: 30 });
  assert.deepEqual(E.effectArgs(undefined, undefined), { ok: true, ticks: E.DEFAULT_SECONDS * 20, amplifier: 0, seconds: E.DEFAULT_SECONDS });
  assert.equal(E.effectArgs(0, 0).ok, false);
  assert.equal(E.effectArgs(30, 256).ok, false);
  assert.equal(E.effectArgs(30, -1).ok, false);
  assert.equal(E.effectArgs(E.MAX_SECONDS, 0).ticks, 20000000);
  assert.equal(E.levelText(2), "III");
});

// ------------------------------------------------------------ effect: runtime
test("/tpvp:effect MADHUP speed 30 2 works although the name tag is '[LT4] MADHUP' (the reported bug)", () => {
  const admin = fakePlayer(adminName);
  const kid = fakePlayer("Kid", { x: 3, y: 151, z: 0 });
  players = [admin, kid];
  assert.equal(effectCommand(admin, adminName.toLowerCase(), "speed", 30, 2), 1);
  assert.deepEqual(admin.effects[0], { typeId: "speed", ticks: 600, amp: 2, particles: true });
  assert.equal(kid.effects.length, 0, "only the intended target");
  assert.match(admin.msgs.at(-1), /Gave .*speed III.*30s/);
});

test("/tpvp:effect @a strength 15 1, @s, @p, @r; clear; hideParticles", () => {
  const admin = fakePlayer(adminName);
  const a = fakePlayer("Alpha", { x: 2, y: 151, z: 0 });
  const b = fakePlayer("Beta Two", { x: 40, y: 151, z: 0 });
  players = [admin, a, b];
  assert.equal(effectCommand(admin, "@a", "strength", 15, 1), 3);
  for (const p of players) assert.deepEqual(p.effects.at(-1), { typeId: "strength", ticks: 300, amp: 1, particles: true });
  assert.equal(effectCommand(admin, "@s", "regeneration", 5, 0, true), 1);
  assert.equal(admin.effects.at(-1).particles, false);
  assert.equal(effectCommand(admin, "@p[rm=1]", "haste", 10, 0), 1);
  assert.equal(a.effects.at(-1).typeId, "haste", "@p[rm=1] = nearest other player");
  assert.equal(effectCommand(admin, "@r", "jump_boost", 10, 0), 1);
  assert.equal(effectCommand(admin, '"beta two"', "clear"), 1);
  assert.equal(b.effects.length, 0, "clear removes every effect of the target only");
  assert.ok(a.effects.length > 0);
});

test("/tpvp:effect errors: non-admin, unknown target, offline player, bad effect, bad numbers - nobody affected", () => {
  const admin = fakePlayer(adminName);
  const kid = fakePlayer("Kid");
  players = [admin, kid];
  data.profileOf(kid); // known profile
  assert.equal(effectCommand(kid, "@a", "speed", 30, 1), 0);
  assert.match(kid.msgs.at(-1), /Only admins/);
  assert.equal(effectCommand(admin, "Ghost", "speed", 30, 1), 0);
  assert.match(admin.msgs.at(-1), /No online player named 'Ghost'/);
  players = [admin]; // Kid goes offline
  assert.equal(effectCommand(admin, "Kid", "speed", 30, 1), 0);
  assert.match(admin.msgs.at(-1), /offline/);
  assert.equal(effectCommand(admin, "@a", "nope_effect", 30, 1), 0);
  assert.ok(admin.msgs.some((m) => /Unknown effect 'nope_effect'/.test(m)));
  assert.equal(effectCommand(admin, "@a", "speed", 0, 1), 0);
  assert.equal(effectCommand(admin, "@a", "speed", 30, 999), 0);
  assert.equal(admin.effects.length + kid.effects.length, 0);
});

test("/tpvp:effect and /tpvp:eff are registered (admin, no cheats, String target so names with spaces work)", async () => {
  const { registerCommands } = await import("../packs/TierPVP_BP/scripts/commands.js");
  const defs = [];
  registerCommands({ registerEnum() {}, registerCommand: (d) => defs.push(d) });
  for (const n of ["tpvp:effect", "tpvp:eff"]) {
    const d = defs.find((x) => x.name === n);
    assert.ok(d, n);
    assert.equal(d.mandatoryParameters[0].type, "String");
    assert.equal(d.cheatsRequired, false);
  }
});

// ------------------------------------------------------------- developer role
test("developer role: CREATIVE MIND is exclusive to DEV holders; existing DEV title + developers preserved", () => {
  RT._reloadRolesForTest();
  const admin = fakePlayer(adminName);
  const dev = fakePlayer("OldDev");
  const kid = fakePlayer("Kid2");
  players = [admin, dev, kid];
  // An existing V2.8 developer (stored the V2.8 way) keeps the role.
  store.set(R.ROLES_KEY, JSON.stringify({ v: 1, dev: [{ n: "OldDev", by: adminName, at: 1 }], build: [] }));
  RT._reloadRolesForTest();
  assert.equal(RT.isDev(dev), true, "existing developer preserved");
  assert.equal(C.TITLES.creative_mind.name, "CREATIVE MIND");
  assert.equal(C.TITLES.creative_mind.role, "dev");
  assert.ok(C.TITLES.dev, "the V2.8 DEV title is still there");
  assert.equal(C.hasTitle(data.profileOf(dev), "creative_mind"), true);
  assert.equal(C.hasTitle(data.profileOf(kid), "creative_mind"), false);
  assert.ok(!C.UNLOCKABLE_TITLE_IDS.includes("creative_mind"), "can't be granted / imported as an unlock");
  assert.equal((CONFIG.roles.dev ?? []).length, 0, "nobody is pre-assigned (the username is not guessed)");
});

test("developer role: DEV panel + build tools, and NO admin capability; only admins manage developers", () => {
  RT._reloadRolesForTest();
  const admin = fakePlayer(adminName);
  const dev = fakePlayer("NewDev");
  const kid = fakePlayer("Kid3");
  players = [admin, dev, kid];
  DP.devCommand(kid, "add", "Kid3");
  assert.match(kid.msgs.at(-1), /Only admins/, "no self-promotion");
  DP.devCommand(dev, undefined);
  assert.match(dev.msgs.at(-1) ?? "", /DEV only/, "not a developer yet");
  DP.devCommand(admin, "add", "NewDev", "dev"); // V2.12: no role -> DEV/MODERATOR menu
  assert.equal(RT.isDev(dev), true);
  assert.match(dev.msgs.at(-1), /CREATIVE MIND/);
  assert.equal(DP.canDev(dev), true);
  assert.equal(RT.canBuild(dev), true, "approved build tools");
  assert.equal(canAdmin(dev), false, "never an admin");
  DP.devCommand(dev, "add", "Kid3");
  assert.match(dev.msgs.at(-1), /Only admins/, "a developer can't add developers");
  assert.equal(RT.changeRole(dev, "add", "build", "Kid3").ok, false);
  assert.equal(RT.changeRole(dev, "add", "admin", "NewDev").ok, false);
  assert.equal(effectCommand(dev, "@a", "speed", 30, 1), 0, "no admin commands");
  for (const k of ["adminPanel", "editElo", "managePlayerData", "bans", "backups", "manageRoles", "addAdmins", "selfPromote"]) assert.equal(R.DEV_PERMS[k], false, k);
  DP.devCommand(admin, "list");
  assert.match(admin.msgs.at(-1), /NewDev/);
  DP.devCommand(admin, "remove", "NewDev");
  assert.equal(RT.isDev(dev), false);
  assert.equal(RT.canBuild(dev), false);
});

test("developer role: diagnostics text and census are read-only and safe", () => {
  players = [fakePlayer("A"), fakePlayer("B")];
  const t = DP.diagnosticsText(19.6);
  assert.match(t, /Ticks\/s: §a19\.6/);
  assert.match(t, /Online: §f2/);
  assert.match(t, /World data: §f4 KB/);
  assert.equal(DP.censusText(players[0]), "zombie 2, item 1");
});

// --------------------------------------------------------------- Water Clutch
test("Water Clutch judge (V2.9.1): a started water landing is not undone by a dry tick; fall damage still fails it", () => {
  const CC = CONFIG.clutch;
  const base = { feetY: 151.1, padTop: 151, inWater: false, onGround: true, fallHurt: false, outOfLane: false, sinceRelease: 32, waterSince: 30 };
  assert.equal(judgeLanding(base, CC).verdict, "wait", "dry tick inside the window: keep waiting");
  assert.equal(judgeLanding({ ...base, sinceRelease: 30 + CC.confirmTicks }, CC).verdict, "success");
  assert.equal(judgeLanding({ ...base, fallHurt: true }, CC).verdict, "fail", "fall damage = fail");
  assert.equal(judgeLanding({ ...base, waterSince: undefined }, CC).verdict, "fail", "never in water = fail");
  assert.equal(judgeLanding({ ...base, outOfLane: true }, CC).verdict, "void");
});

// --- P4: KING OF VOWS shrine (lobby revision 5, patched in place) -------------
test("2.9.1 KING OF VOWS shrine: dark/red build around the unchanged NPC spot; patched in place, rules board kept", async () => {
  const LM = await import("../packs/TierPVP_BP/scripts/lobbymap.js");
  const { Plan } = await import("../packs/TierPVP_BP/scripts/builder.js");
  const { CONFIG } = await import("../packs/TierPVP_BP/scripts/config.js");
  const C = { x: 0, y: 150, z: 0 };
  const full = LM.buildLobbyV2(C);
  const w = new Map();
  for (const op of full.allOps()) {
    const id = typeof op.block === "string" ? op.block : op.block.id;
    for (let x = op.a.x; x <= op.b.x; x++) for (let y = op.a.y; y <= op.b.y; y++) for (let z = op.a.z; z <= op.b.z; z++) (id === "minecraft:air" ? w.delete(`${x},${y},${z}`) : w.set(`${x},${y},${z}`, id));
  }
  const at = (x, y, z) => w.get(`${C.x + x},${C.y + y},${C.z + z}`);
  // the NPC (unchanged entry) stands in a clear cell on a solid floor, under the roof
  const npc = LM.LOBBY2_NPCS.find((n) => n.id === "vows");
  assert.deepEqual([npc.x, npc.y, npc.z, npc.action], [-31.5, 1, -35.5, "vows"]);
  const n = LM.SHRINE_NPC_CELL;
  assert.equal(at(n.x, n.y, n.z), undefined);
  assert.equal(at(n.x, n.y + 1, n.z), undefined);
  assert.ok(at(n.x, 0, n.z));
  assert.ok(at(n.x, 6, n.z), "under the shrine roof");
  // walkable mouth entrance + path from the gate
  for (let z = -33; z >= -25; z--) assert.equal(at(-32, 1, z), undefined, `entrance path z ${z}`);
  // palette: dark + red, pillars, platform, vow stones, bones
  const ids = new Set();
  const b = LM.SHRINE_BOX;
  for (let x = b.a[0]; x <= b.b[0]; x++) for (let y = b.a[1]; y <= b.b[1]; y++) for (let z = b.a[2]; z <= b.b[2]; z++) if (at(x, y, z)) ids.add(at(x, y, z));
  for (const id of ["minecraft:crimson_hyphae", "minecraft:red_nether_brick", "minecraft:blackstone", "minecraft:bone_block", "minecraft:crying_obsidian", "minecraft:dark_oak_planks"]) assert.ok(ids.has(id), id);
  assert.ok(!ids.has("minecraft:bookshelf"), "the old reading-garden bookshelves are gone");
  const vanilla = readFileSync(new URL("../node_modules/@minecraft/vanilla-data/lib/index.js", import.meta.url), "utf8");
  for (const id of ids) assert.ok(vanilla.includes(`"${id}"`), `${id} is vanilla`);
  // rules board untouched + a walkway in front of it
  assert.equal(at(-30, 3, -43), "minecraft:black_concrete");
  for (const z of [-42, -41]) assert.equal(at(-32, 1, z), undefined, `walkway in front of the rules board (z ${z})`);
  // revision 5: patched in place from 2 / 3 / 4, only the shrine box added
  assert.equal(CONFIG.world.lobbyVersion, 5);
  assert.deepEqual(LM.lobbyPatchBoxes(4, 5), [LM.LOBBY_V5_PATCH_BOX]);
  assert.equal(LM.lobbyPatchBoxes(3, 5).length, LM.lobbyPatchBoxes(3, 4).length + 1);
  assert.equal(LM.lobbyPatchBoxes(2, 5).length, LM.lobbyPatchBoxes(2, 4).length + 1);
  assert.equal(LM.lobbyPatchBoxes(1, 5), undefined, "a V1 lobby is rebuilt, as before");
  const patch = LM.lobbyPatchPlan(C, 4, 5);
  assert.ok(patch instanceof Plan && patch.ops.length > 50);
  for (const op of patch.ops) {
    assert.ok(op.a.x >= C.x + b.a[0] && op.b.x <= C.x + b.b[0] && op.a.z >= C.z + b.a[2] && op.b.z <= C.z + b.b[2], "patch stays in the shrine box");
    assert.ok(op.a.y >= C.y && op.b.y <= C.y + b.b[1], "never below the floor (nobody falls)");
  }
  // vows / quests / kits untouched (no source changes in vows.js + vowlogic.js needed for the area)
  assert.match(readFileSync(new URL("../packs/TierPVP_BP/scripts/vows.js", import.meta.url), "utf8"), /KING OF VOWS/);
});
