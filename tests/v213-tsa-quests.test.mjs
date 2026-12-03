// V2.13: TEMP SUBSTITUTE ADMIN (limited recovery role for CHIANG_O) and quest
// Elo rewards. Pure rules + the real scripts against a SIMULATED engine (fake
// players, a Map as world storage, scripted form answers). Not an in-game test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { world, system, Player, GameMode, ItemStack } from "@minecraft/server";

const capture = () => new Proxy({}, { get: () => ({ subscribe: (f) => f, unsubscribe: () => {} }) });
world.beforeEvents = capture();
world.afterEvents = capture();
const store = new Map();
world.getDynamicPropertyIds = () => [...store.keys()];
world.getDynamicProperty = (k) => store.get(k);
world.setDynamicProperty = (k, v) => (v === undefined ? store.delete(k) : store.set(k, v));
const broadcasts = [];
world.sendMessage = (t) => broadcasts.push(String(t));
system.runInterval = () => 0;
system.runTimeout = () => 0;
system.run = (f) => (f(), 0); // commands run their handler at once
let players = [];
world.getAllPlayers = () => players;
world.getDimension = () => ({ getEntities: () => [], spawnParticle() {}, runCommand: () => ({ successCount: 1 }), getPlayers: () => players, getBlock: () => ({ isAir: false }), setBlockType() {}, playSound() {} });
/** @type {any} */ (ItemStack.prototype).getComponent = () => undefined;

const T = await import("../packs/TierPVP_BP/scripts/tsalogic.js");
const TSA = await import("../packs/TierPVP_BP/scripts/tsa.js");
const { CONFIG } = await import("../packs/TierPVP_BP/scripts/config.js");
const { session } = await import("../packs/TierPVP_BP/scripts/state.js");
const A = await import("../packs/TierPVP_BP/scripts/admin.js");
const RT = await import("../packs/TierPVP_BP/scripts/roles.js");
const data = await import("../packs/TierPVP_BP/scripts/data.js");
const CK = await import("../packs/TierPVP_BP/scripts/customkits.js");
const DN = await import("../packs/TierPVP_BP/scripts/deathnote.js");
const TU = await import("../packs/TierPVP_BP/scripts/transferui.js");
const COS = await import("../packs/TierPVP_BP/scripts/cosmetics.js");
const { registerCommands } = await import("../packs/TierPVP_BP/scripts/commands.js");
const Q = await import("../packs/TierPVP_BP/scripts/questlogic.js");
const QS = await import("../packs/TierPVP_BP/scripts/quests.js");
const TR = await import("../packs/TierPVP_BP/scripts/transfer.js");
const { migrateProfile } = await import("../packs/TierPVP_BP/scripts/migrate.js");
const { computeElo } = await import("../packs/TierPVP_BP/scripts/elo.js");
const { tierOf } = await import("../packs/TierPVP_BP/scripts/tiers.js");
const src = (f) => readFileSync(new URL(`../packs/TierPVP_BP/scripts/${f}`, import.meta.url), "utf8");
const settle = () => new Promise((r) => setTimeout(r, 0));
async function answer(list, run) {
  globalThis.__formAnswers = [...list];
  globalThis.__forms = [];
  const out = await run();
  for (let i = 0; i < 5; i++) await settle();
  globalThis.__formAnswers = [];
  return out;
}

function fakePlayer(name, id = `id-${name}`) {
  const p = Object.create(Player.prototype);
  Object.assign(p, {
    id,
    name,
    nameTag: name,
    isValid: true,
    location: { x: 0, y: 151, z: 11 },
    gm: GameMode.Adventure,
    msgs: [],
    playerPermissionLevel: 0,
    getComponent: () => undefined,
    getGameMode() {
      return this.gm;
    },
    setGameMode(m) {
      this.gm = m;
    },
    teleport() {},
    sendMessage(t) {
      this.msgs.push(String(t));
    },
    hasTag: () => false,
    addTag() {},
    removeTag() {},
    getEffects: () => [],
    getEffect: () => undefined,
    removeEffect() {},
    addEffect() {},
    runCommand: () => ({ successCount: 1 }),
    playSound() {},
    onScreenDisplay: { setActionBar() {}, setTitle() {}, updateSubtitle() {}, setHudVisibility() {}, resetHudElements() {} },
    camera: { clear() {}, fade() {} },
    inputPermissions: { setPermissionCategory() {}, isPermissionCategoryEnabled: () => true },
    getDynamicProperty: () => undefined,
    setDynamicProperty() {},
    getVelocity: () => ({ x: 0, y: 0, z: 0 }),
    clearVelocity() {},
    extinguishFire() {},
    getRotation: () => ({ x: 0, y: 0 }),
  });
  session(p).mode = "lobby";
  return p;
}
const owner = fakePlayer("MADHUP");
const chiang = fakePlayer("CHIANG_O");
const impostor = fakePlayer("CHIANG_O", "id-somebody-else");
const steve = fakePlayer("Steve");
players = [owner, chiang, steve];

// Commands through the real registry callbacks (handler-level checks).
const cmds = new Map();
registerCommands({ registerEnum() {}, registerCommand: (def, cb) => cmds.set(def.name.replace("tpvp:", ""), cb) });
const run = async (name, player, ...args) => {
  globalThis.__forms = [];
  cmds.get(name)({ initiator: player }, ...args);
  for (let i = 0; i < 5; i++) await settle();
  return globalThis.__forms.length;
};

// =============================================================================
//  1. TEMP SUBSTITUTE ADMIN
// =============================================================================
test("TSA (pure): only 3 actions; tied to the player id; impostors, unbound and revoked records hold nothing", () => {
  assert.deepEqual([...T.TSA_ACTIONS], ["recover", "lobby", "rebuild"]);
  assert.equal(T.TSA_TITLE, "TEMP SUBSTITUTE ADMIN");
  const d = T.defaultTsa(CONFIG);
  assert.equal(d.name, "CHIANG_O");
  assert.equal(d.id, undefined, "nothing bound by default");
  assert.equal(T.holdsTsa(d, { name: "CHIANG_O", id: "x" }), false, "an unbound record grants nothing");
  const b = T.bindTsa(d, { name: "chiang_o", id: "id-1" }, 5);
  assert.equal(b.id, "id-1");
  assert.equal(T.bindTsa(d, { name: "Steve", id: "id-2" }), undefined, "only the configured name binds");
  assert.equal(T.bindTsa(b, { name: "CHIANG_O", id: "id-9" }), undefined, "a bound record never re-binds by itself");
  assert.equal(T.holdsTsa(b, { name: "CHIANG_O", id: "id-1" }), true);
  assert.equal(T.holdsTsa(b, { name: "CHIANG_O", id: "id-9" }), false, "same name, different player id");
  assert.equal(T.holdsTsa(b, { name: "Steve", id: "id-1" }), false, "renamed / other name");
  for (const a of ["elo", "resetElo", "roles", "kits", "deathnote", "settings", "events", "import", "admin"]) assert.equal(T.tsaMay(b, { name: "CHIANG_O", id: "id-1" }, a), false, a);
  for (const a of T.TSA_ACTIONS) assert.equal(T.tsaMay(b, { name: "CHIANG_O", id: "id-1" }, a), true, a);
  // management: owner only
  assert.equal(T.manageTsa(b, "revoke", false, "CHIANG_O").ok, false, "the holder can't manage his own role");
  const rv = T.manageTsa(b, "revoke", true, "MADHUP", 9);
  assert.equal(T.holdsTsa(rv.rec, { name: "CHIANG_O", id: "id-1" }), false);
  assert.equal(T.manageTsa(rv.rec, "enable", true, "MADHUP").rec.on, true);
  assert.equal(T.manageTsa(b, "rebind", true, "MADHUP").rec.id, undefined);
  const as = T.manageTsa(b, "assign", true, "MADHUP", 1, "Alex");
  assert.equal(as.rec.name, "Alex");
  assert.equal(as.rec.id, undefined, "a new holder binds on first join");
  assert.equal(T.manageTsa(b, "assign", true, "MADHUP", 1, "bad\nname").ok, false);
  // storage: damaged values are not records; unknown fields survive
  assert.equal(T.parseTsa("{oops", CONFIG).ok, false);
  assert.equal(T.parseTsa("[1]", CONFIG).ok, false);
  assert.deepEqual(T.parseTsa(undefined, CONFIG).rec, d);
  const round = T.parseTsa(JSON.stringify({ v: 1, name: "CHIANG_O", id: "id-1", on: true, future: { a: 1 } }), CONFIG).rec;
  assert.deepEqual(JSON.parse(T.serializeTsa(round)).future, { a: 1 });
});

test("TSA (runtime): binds to CHIANG_O's id on join, persists, impostor denied, title only for the real player", () => {
  assert.equal(TSA.isTsa(chiang), false, "not bound before he joins");
  TSA.tsaOnJoin(chiang);
  assert.equal(TSA.isTsa(chiang), true);
  assert.match(chiang.msgs.at(-1), /TEMP SUBSTITUTE ADMIN/);
  const stored = JSON.parse(store.get("tpvp:tsa"));
  assert.equal(stored.id, "id-CHIANG_O");
  assert.equal(stored.on, true);
  TSA.tsaOnJoin(impostor);
  assert.equal(TSA.isTsa(impostor), false, "same name, another player: nothing");
  assert.equal(JSON.parse(store.get("tpvp:tsa")).id, "id-CHIANG_O", "the impostor never re-binds");
  for (const p of [steve, owner]) assert.equal(TSA.isTsa(p), false);
  // world restart / rejoin: the stored record alone decides
  const again = T.parseTsa(store.get("tpvp:tsa"), CONFIG).rec;
  assert.equal(T.holdsTsa(again, chiang), true);
  assert.equal(T.holdsTsa(again, impostor), false);
  // title + lists
  assert.equal(COS.roleTitleHeld("tsa", "CHIANG_O", "id-CHIANG_O"), true);
  assert.equal(COS.roleTitleHeld("tsa", "CHIANG_O", "id-somebody-else"), false);
  assert.equal(COS.TITLES.tsa.name, "TEMP SUBSTITUTE ADMIN");
  assert.match(TSA.tsaListText(), /TEMP SUBSTITUTE ADMIN: §fCHIANG_O §2\(active\)/);
  // NOT an admin anywhere
  assert.equal(A.canAdmin(chiang), false);
  assert.equal(RT.isAdminPlayer(chiang), false);
  assert.equal(RT.isStaff(chiang), false);
});

test("TSA: every Elo reset / edit route refuses CHIANG_O (commands, panels, lower-level handlers, import)", async () => {
  const P = data.profileOf(chiang);
  const S = data.profileOf(steve);
  S.elo = 1300;
  S.placed = true;
  data.save(S);
  const before = JSON.stringify(data.getProfile(steve.id));
  chiang.msgs.length = 0;
  // commands
  assert.equal(await run("setelo", chiang, "Steve", 750), 0);
  assert.equal(await run("addelo", chiang, "Steve", -550), 0);
  assert.equal(await run("resetstats", chiang, "Steve"), 0);
  assert.equal(await run("import", chiang), 0);
  assert.equal(await run("export", chiang), 0);
  assert.equal(await run("event", chiang), 0);
  assert.equal(await run("admin", chiang), 0);
  assert.ok(chiang.msgs.filter((m) => /Only the admin|do not have permission/.test(m)).length >= 7, chiang.msgs.join("\n"));
  // lower-level handlers called directly (no form is even shown)
  globalThis.__forms = [];
  assert.equal(await A.confirmEloEdit(chiang, steve.id, "set", 750, undefined), false);
  assert.equal(await A.confirmEloEdit(chiang, steve.id, "sub", 550, undefined), false);
  assert.equal(await A.confirmReset(chiang, steve.id), false);
  await A.adminPanel(chiang);
  await A.eventsMenu(chiang);
  await TU.importMenu(chiang);
  await TU.exportMenu(chiang);
  assert.equal(globalThis.__forms.length, 0, "no admin form opens for CHIANG_O");
  // even with a confirmation scripted, nothing changes
  await answer([0, 0, 0], () => A.confirmReset(chiang, steve.id));
  await answer([0, 0, 0], () => A.confirmEloEdit(chiang, steve.id, "set", 750, undefined));
  assert.equal(JSON.stringify(data.getProfile(steve.id)), before, "Steve's Elo and stats untouched");
  assert.equal(P.elo, data.profileOf(chiang).elo);
  // the owner still can (unchanged ADMIN)
  assert.equal(await answer([0], () => A.confirmEloEdit(owner, steve.id, "add", 5, undefined)), true);
  assert.equal(data.getProfile(steve.id).elo, 1305);
});

test("TSA: no roles, kits, Custom Kit approval, Death Note, TSA management or settings", async () => {
  globalThis.__forms = [];
  chiang.msgs.length = 0;
  RT.devCommand(chiang, "add", "Steve", "dev");
  RT.devCommand(chiang, "remove", "Steve");
  assert.equal(RT.isDev(steve), false);
  assert.equal(await CK.adminKitInbox(chiang), undefined);
  await CK.openKitLab(chiang);
  await DN.openDeathNote(chiang);
  assert.equal(await DN.deathNoteAdminMenu(chiang), undefined);
  assert.equal(await TSA.tsaAdminMenu(chiang), undefined);
  await RT.rolesMenu(chiang);
  assert.equal(globalThis.__forms.length, 0, "none of these opens a form");
  assert.equal(await run("dev", chiang, "add", "Steve", "mod"), 0);
  assert.equal(RT.isMod(steve), false);
  assert.equal(JSON.parse(store.get("tpvp:tsa")).id, "id-CHIANG_O", "can't touch his own role either");
  // the source keeps the TSA out of every admin check
  for (const f of ["admin.js", "roles.js", "customkits.js", "deathnote.js", "transferui.js"]) assert.doesNotMatch(src(f), /isTsa\(|mayTsa\(/, `${f} must not accept the TSA`);
});

test("TSA: may recover stuck players, send them to the lobby and open the safe world rebuild (handler checks)", async () => {
  // /tsa panel opens for him, not for the impostor / players
  globalThis.__forms = [];
  await TSA.tsaPanel(impostor);
  await TSA.tsaPanel(steve);
  assert.equal(globalThis.__forms.length, 0);
  // Send to lobby: panel (1) -> Steve (index 2)
  session(steve).mode = "ffa";
  const eloBefore = data.getProfile(steve.id).elo;
  await answer([1, 2], () => TSA.tsaPanel(chiang));
  assert.equal(session(steve).mode, "lobby");
  assert.equal(data.getProfile(steve.id).elo, eloBefore, "no Elo change");
  // the handler itself refuses others even when called directly
  session(steve).mode = "ffa";
  assert.equal(TSA.tsaSendToLobby(impostor, steve), false);
  assert.equal(session(steve).mode, "ffa");
  assert.equal(TSA.tsaSendToLobby(chiang, steve), true);
  // /tpvp:recover <player> and /tpvp:unstuck
  steve.msgs.length = 0;
  await run("recover", chiang, "Steve");
  assert.ok(steve.msgs.some((m) => /recovered you/.test(m)), steve.msgs.join("\n"));
  impostor.msgs.length = 0;
  await run("recover", impostor, "Steve");
  assert.match(impostor.msgs.at(-1), /Only the admin/);
  assert.equal(await run("unstuck", chiang), 1, "softlock check opens");
  assert.equal(await run("unstuck", steve), 0);
  // rebuild: asks first (cancel here), impostor refused before any form
  assert.equal(await answer([1], () => TSA.tsaRebuild(chiang)), false);
  assert.equal(globalThis.__forms.length, 1);
  globalThis.__forms = [];
  assert.equal(await TSA.tsaRebuild(impostor), false);
  assert.equal(globalThis.__forms.length, 0);
  assert.match(src("tsa.js"), /if \(!mayTsa\(actor, "rebuild"\)\) return deny\(actor\);[\s\S]*setupWorld\(true\)/, "re-checked after the confirmation");
});

test("TSA: the owner revokes / re-enables (persisted); a revoked TSA can do nothing", async () => {
  await answer([0], () => TSA.tsaAdminMenu(owner)); // Revoke, then the menu re-opens (no answer = closed)
  assert.equal(JSON.parse(store.get("tpvp:tsa")).on, false);
  assert.equal(TSA.isTsa(chiang), false);
  assert.equal(TSA.mayTsa(chiang, "recover"), false);
  globalThis.__forms = [];
  await TSA.tsaPanel(chiang);
  assert.equal(globalThis.__forms.length, 0);
  await answer([0], () => TSA.tsaAdminMenu(owner)); // Re-enable
  assert.equal(TSA.isTsa(chiang), true);
  assert.equal(JSON.parse(store.get("tpvp:tsa")).id, "id-CHIANG_O", "binding kept");
});

// =============================================================================
//  2. Quest Elo rewards
// =============================================================================
const even = (mode) => computeElo({ winnerElo: 1200, loserElo: 1200, winnerGames: 50, loserGames: 50, mode, farm: 1 });
const KILL = even("ffa").newWinner - 1200;
const DUEL = even("duel").newWinner - 1200;

test("quest Elo: every quest has a reward; harder = more; total 286; never more than half the PvP it needs", () => {
  assert.deepEqual(Object.keys(Q.QUEST_ELO).sort(), [...Q.QUEST_IDS].sort(), "exactly the existing quests");
  let total = 0;
  for (const d of Q.QUESTS) {
    const e = Q.questElo(d);
    assert.ok(Number.isInteger(e) && e > 0 && e <= Q.QUEST_ELO_MAX, d.id);
    total += e;
  }
  assert.equal(total, 286);
  const byDiff = { easy: 5, medium: 10, hard: 20, legendary: 40 };
  for (const d of Q.QUESTS) if (d.diff && ["kill", "duelWin", "streak", "kitVariety", "flawlessWin", "lifeKills", "chain"].includes(d.objectives[0].type)) assert.ok(Q.questElo(d) <= byDiff[d.diff], `${d.id} within its difficulty cap`);
  const avg = (k) => { const l = Q.QUESTS.filter((d) => d.diff === k).map(Q.questElo); return l.reduce((a, b) => a + b, 0) / l.length; };
  assert.ok(avg("easy") < avg("medium") && avg("medium") < avg("hard") && avg("hard") < avg("legendary"), "harder quests pay more on average");
  assert.ok(KILL >= 10 && DUEL >= 18, `kill ${KILL}, duel ${DUEL}`);
  const pvpValue = (d) =>
    d.objectives.reduce((s, o) => s + (["kill", "lifeKills", "chain", "streak", "kitVariety"].includes(o.type) ? o.n * KILL : ["duelWin", "flawlessWin"].includes(o.type) ? o.n * DUEL : 0), 0);
  for (const d of Q.QUESTS) {
    const v = pvpValue(d);
    if (v) assert.ok(Q.questElo(d) <= v / 2, `${d.id}: ${Q.questElo(d)} Elo vs ${v} from the PvP it needs`);
    else assert.ok(Q.questElo(d) <= 10, `${d.id}: non-PvP quests stay small`);
  }
  assert.equal(Q.questEloLabel(Q.questById("arena_legend")), "+40 Elo");
});

const placedProfile = (over = {}) => ({ id: "q1", name: "Quester", elo: 1000, peak: 1000, kills: 20, placed: true, ...over });
const killEv = (over = {}) => ({ type: "kill", mode: "ffa", health: 1, weapon: "minecraft:diamond_sword", lifeKills: 1, killTicks: [0], kits: 1, ...over });

test("quest Elo: paid once after real completion; duplicates, re-feeds, repairs and menus never pay again", () => {
  const p = placedProfile();
  Q.startQuest(p, "first_blood");
  const r = Q.applyQuestEvent(p, killEv());
  assert.deepEqual(r.elo, [{ id: "first_blood", e: 5 }]);
  assert.equal(p.elo, 1000, "not paid before settle (same write)");
  const s = Q.settleQuestElo(p, true);
  assert.equal(s.total, 5);
  assert.equal(p.elo, 1005);
  assert.equal(p.peak, 1005);
  assert.deepEqual(p.quests.elo, { first_blood: 5 });
  assert.deepEqual(p.quests.eloDue, {});
  // duplicates
  assert.equal(Q.applyQuestEvent(p, killEv()).elo, undefined);
  Q.completeQuest(p, Q.questById("first_blood"));
  Q.repairRewards(p);
  Q.startQuest(p, "first_blood");
  assert.equal(Q.creditQuestElo(p, Q.questById("first_blood")), 0);
  assert.equal(Q.settleQuestElo(p, true).total, 0);
  assert.equal(p.elo, 1005);
  assert.equal(Q.questEloState(p, Q.questById("first_blood")), "paid");
  // a quest with several objectives pays only when ALL are met
  Q.startQuest(p, "express_line");
  for (let i = 0; i < 10; i++) Q.applyQuestEvent(p, { type: "duelWin" });
  assert.equal(Q.settleQuestElo(p, true).total, 0, "kill objective still open");
  Q.applyQuestEvent(p, killEv());
  assert.equal(Q.isDone(p, "express_line"), false, "needs a Mace / Axe kit kill");
});

test("quest Elo: quests finished before V2.13 give nothing; imports / repairs never pay; no free Elo on update", () => {
  const p = placedProfile({ quests: { active: "", prog: {}, done: ["first_blood", "rampage"], claimed: ["first_blood"], started: {} } });
  const json = JSON.stringify(p);
  Q.repairRewards(p); // rampage gets claimed (its unlocks) - but no Elo
  assert.equal(Q.settleQuestElo(p, true).total, 0);
  assert.equal(p.elo, 1000);
  assert.equal(Q.questEloState(p, Q.questById("first_blood")), "none");
  assert.equal(p.quests.elo, undefined, "no ledger written for old completions");
  // upgrade path: a V2.12 profile keeps every field
  const v212 = JSON.parse(json);
  Object.assign(v212, { vows: { bound: ["last_breath"], prog: { last_breath: 1 }, pact: "heavy_sacrifice" }, cos: { title: "rookie", flash: "spark", titles: ["rookie"], flashes: ["spark"], companions: [], capes: ["tpvp_cape"], cape: "tpvp_cape" }, settings: { hints: true, vowAsk: { spear: false } }, futureField: { keep: 1 } });
  const m = migrateProfile(JSON.parse(JSON.stringify(v212)), CONFIG.elo).profile;
  for (const k of ["vows", "cos", "settings", "futureField", "quests", "elo", "peak", "kills"]) assert.deepEqual(m[k], v212[k], k);
});

test("quest Elo: placement holds the reward until placed; then paid exactly once", () => {
  const p = placedProfile({ placed: false, kills: 0, elo: 750, peak: 750 });
  Q.startQuest(p, "first_blood");
  Q.applyQuestEvent(p, killEv());
  assert.equal(Q.settleQuestElo(p, false).total, 0);
  assert.equal(p.elo, 750, "frozen during placement");
  assert.deepEqual(p.quests.eloDue, { first_blood: 5 });
  assert.equal(Q.questEloState(p, Q.questById("first_blood")), "due");
  assert.equal(Q.settleQuestElo(p, true).total, 5);
  assert.equal(Q.settleQuestElo(p, true).total, 0);
  assert.equal(p.elo, 755);
  // tampered due amounts are dropped, never paid
  p.quests.eloDue = { warm_up: 999, toji_1: -3 };
  assert.equal(Q.settleQuestElo(p, true).total, 0);
  assert.deepEqual(p.quests.eloDue, {});
});

test("quest Elo: rejoin / restart / interrupted saves can't duplicate; repeat cycles pay once per cycle", () => {
  const p = placedProfile();
  Q.startQuest(p, "warm_up");
  Q.applyQuestEvent(p, killEv());
  Q.applyQuestEvent(p, killEv());
  const savedBefore = JSON.stringify(p); // last write before the completing kill
  Q.applyQuestEvent(p, killEv());
  Q.settleQuestElo(p, true);
  const savedAfter = JSON.stringify(p);
  // crash before the save: the completion is lost with its Elo - the next kill completes it once
  const lost = JSON.parse(savedBefore);
  assert.equal(lost.elo, 1000);
  Q.applyQuestEvent(lost, killEv());
  assert.equal(Q.settleQuestElo(lost, true).total, 5);
  assert.equal(lost.elo, 1005);
  // saved after: rejoin / restart (migrate on load) pays nothing more
  const back = migrateProfile(JSON.parse(savedAfter), CONFIG.elo).profile;
  Q.repairRewards(back);
  Q.applyQuestEvent(back, killEv());
  assert.equal(Q.settleQuestElo(back, true).total, 0);
  assert.equal(back.elo, 1005);
  // repeatable (no current quest is repeatable): one reward per cycle
  const daily = { id: "daily_test", name: "Daily", line: "starter", desc: "", repeat: "daily", elo: 4, objectives: [], rewards: {} };
  assert.equal(Q.creditQuestElo(back, daily, "2026-12-03"), 4);
  assert.equal(Q.creditQuestElo(back, daily, "2026-12-03"), 0, "same cycle");
  assert.equal(Q.settleQuestElo(back, true).total, 4);
  assert.equal(Q.creditQuestElo(back, daily, "2026-12-03"), 0, "same cycle, after payment");
  assert.equal(Q.creditQuestElo(back, daily, "2026-12-04"), 4, "next cycle");
  assert.equal(Q.settleQuestElo(back, true).total, 4);
  assert.deepEqual(Object.keys(back.quests.elo).sort(), ["daily_test@2026-12-03", "daily_test@2026-12-04", "warm_up"]);
});

test("quest Elo (runtime): feed pays + saves in one write, updates tier and the Elo leaderboard", () => {
  const pl = fakePlayer("Climber");
  players = [owner, chiang, steve, pl];
  const P = data.profileOf(pl);
  Object.assign(P, { elo: 1147, peak: 1147, kills: 30, placed: true });
  data.save(P);
  assert.equal(tierOf(P).id, "LT3");
  QS.startQuestFor(pl, "first_blood");
  QS.feed(pl, killEv());
  const stored = data.getProfile(pl.id);
  assert.equal(stored.elo, 1152, "+5");
  assert.equal(tierOf(stored).id, "LT2", "tier follows the new Elo");
  assert.deepEqual(stored.quests.elo, { first_blood: 5 });
  assert.ok(pl.msgs.some((m) => /QUEST COMPLETE: .*First Blood.*\+5 Elo/.test(m)), pl.msgs.join("\n"));
  const top = data.topByElo(50);
  assert.equal(top.find((p) => p.name === "Climber")?.elo, 1152, "leaderboard reads the paid Elo");
  assert.ok(top.findIndex((p) => p.name === "Steve") < top.findIndex((p) => p.name === "Climber"), "ordered by Elo (Steve 1305 > 1152)");
  // join check after a restart: nothing more
  QS.questJoinCheck(pl);
  QS.feed(pl, killEv());
  assert.equal(data.getProfile(pl.id).elo, 1152);
});

test("quest Elo: export / import carries the ledgers, merges without paying twice, drops tampered values", () => {
  const raw = placedProfile({ quests: { active: "", prog: {}, done: ["warm_up", "toji_1"], claimed: ["warm_up", "toji_1"], started: {}, elo: { warm_up: 5, fake: 40 }, eloDue: { toji_1: 10, warm_up: 5, comeback: 500 } } });
  const out = TR.cleanV24Fields(raw, "Quester", []);
  assert.deepEqual(out.quests.elo, { warm_up: 5 }, "unknown / unclaimed keys dropped");
  assert.deepEqual(out.quests.eloDue, { toji_1: 10 }, "already paid + oversized dropped");
  const existing = placedProfile({ quests: { active: "", prog: {}, done: ["warm_up"], claimed: ["warm_up"], started: {}, elo: { warm_up: 5 } } });
  const merged = TR.mergeV24(JSON.parse(JSON.stringify(out)), existing);
  assert.deepEqual(merged.quests.elo, { warm_up: 5 });
  assert.deepEqual(merged.quests.eloDue, { toji_1: 10 });
  const p = { ...existing, ...merged, elo: 1000 };
  assert.equal(Q.settleQuestElo(p, true).total, 10, "only the reward never paid anywhere");
  assert.equal(Q.settleQuestElo(p, true).total, 0);
});

// ---------------------------------------------------------------------------
// V2.13 Victory Flash polish (pure storyboard / frame checks; the runtime
// skip / restore / FULL-SOFT-OFF / interrupt paths are covered by v210-v212)
// ---------------------------------------------------------------------------
test("V2.13 flash polish: in-betweens, no 1-tick flicker, same lengths / hits / tokens, gentle in SOFT, nothing in OFF", async () => {
  const FX = await import("../packs/TierPVP_BP/scripts/flashfx.js");
  const { FLASHES, FLASH_IDS } = await import("../packs/TierPVP_BP/scripts/cosmetics.js");
  // lengths unchanged from V2.12 - no flash got longer
  const V212_TICKS = { spark: 54, blitz: 70, clash: 72, domain: 80, ratio: 72, collapse: 68, four_black: 88, train_choke: 112, jesus: 100, cape_aura: 90, button: 84 };
  const V212_FRAMES = { spark: 8, blitz: 8, clash: 8, domain: 8, ratio: 6, collapse: 7, four_black: 7, train_choke: 7, jesus: 9, cape_aura: 7, button: 7 };
  const V212_UPDATES = { spark: 16, blitz: 18, clash: 18, domain: 19, ratio: 14, collapse: 15, four_black: 20, train_choke: 18, jesus: 21, cape_aura: 18, button: 16 };
  assert.equal(FLASH_IDS.length, 11);
  for (const id of FLASH_IDS) {
    const T = FLASHES[id].ticks;
    assert.equal(T, V212_TICKS[id], `${id}: same length`);
    const own = Object.keys(FX.FX_FRAMES).filter((n) => FX.FX_FRAMES[n].flashId === id && !n.endsWith("_soft"));
    assert.ok(own.length > V212_FRAMES[id] && own.length <= 13, `${id}: more frames (${own.length}), within the token space`);
    const segs = FX.fxSegments(id, T);
    assert.equal(segs.length, FX.FX_STORY[id].length, `${id}: nothing clipped`);
    for (let i = 1; i < segs.length; i++) {
      const gap = segs[i].t - (segs[i - 1].t + segs[i - 1].dur);
      assert.ok(gap === 0 || gap >= 2, `${id}: no 1-tick flicker gap before ${segs[i].frame}`);
    }
    const ups = FX.fxUpdates(id, T).length;
    assert.ok(ups <= 24 && ups <= V212_UPDATES[id] + 3, `${id}: still a handful of title updates (${ups})`);
    // the new frames: never a photosensitivity flash, gentle in SOFT, gone in OFF
    const added = own.slice(V212_FRAMES[id]);
    assert.ok(added.length >= 1);
    for (const n of added) {
      const f = FX.FX_FRAMES[n];
      assert.equal(f.flash, false, `${n}: not a flash`);
      assert.ok(["scene", "over"].includes(f.kind), n);
      assert.ok(FX.FX_FRAMES[f.soft].alpha <= 0.6, `${n}: soft variant`);
      assert.equal(FX.frameFor(n, "off"), null);
      assert.ok(segs.some((s) => s.frame === n), `${n}: used in the storyboard`);
    }
  }
  // existing token codes kept (new frames were appended)
  assert.equal(FX.FX_FRAMES.spark_hit.code, "1§3");
  assert.equal(FX.FX_FRAMES.train_choke_fin.code, "8§6");
  assert.equal(FX.FX_FRAMES.jesus_fin.code, "a§8");
  assert.equal(FX.FX_FRAMES.button_fin.code, "9§6");
  // TRAIN: nothing over the real train; JESUS in-betweens stay victim-only
  for (const s of FX.fxSegments("train_choke", 112)) assert.ok(s.t + s.dur <= FX.TRAIN_WINDOW.from || s.t >= FX.TRAIN_WINDOW.to, s.frame);
  const sw = FX.fxUpdates("jesus", 100).find((u) => u.frame === "jesus_swing");
  assert.ok(!FX.fxTitle(sw, "full", "", false).includes(FX.FX_FRAMES.jesus_swing.code), "killer never sees the victim POV in-between");
  assert.ok(FX.fxTitle(sw, "full", "", true).includes(FX.FX_FRAMES.jesus_swing.code));
  // Flash Elo / skip timing untouched
  assert.equal(FX.SKIP_GRACE, 20);
  assert.equal(FX.WATCHED_TICKS, 20);
});

test("V2.13 final save export/import: full book pipeline keeps a V2.13 profile (Elo, quests + reward ledgers, vows, settings); no double pay after import", async () => {
  const T = await import("../packs/TierPVP_BP/scripts/transfer.js");
  const QL = await import("../packs/TierPVP_BP/scripts/questlogic.js");
  const { CONFIG, ADDON_VERSION } = await import("../packs/TierPVP_BP/scripts/config.js");
  const { migrateProfile, applyV22Defaults } = await import("../packs/TierPVP_BP/scripts/migrate.js");
  const ENV = { migrate: (r) => { const p = migrateProfile(r, CONFIG.elo).profile; applyV22Defaults(p); return p; }, eloCfg: CONFIG.elo };
  const src = {
    id: "-4294967295", name: "CHIANG_O", elo: 1405, peak: 1460, kills: 220, deaths: 140, wins: 18, losses: 11, games: 389, streak: 2, bestStreak: 9,
    kits: { sword: { e: 1400, k: 200, d: 130, w: 18, l: 11, g: 359 } }, settings: { hints: false, hud: true, flashFx: "soft" }, schema: 2, placed: true, bestRank: 7,
    quests: { active: "toji_2", prog: { toji_2: 3 }, done: ["first_blood", "duelist", "toji_1"], claimed: ["first_blood", "duelist", "toji_1"], started: { toji_2: 1700000000000 }, elo: { first_blood: 5, toji_1: 10 }, eloDue: { duelist: 5 } },
  };
  const exp = T.buildExport({ profiles: [src], playtime: { [src.id]: 36000 }, settings: {}, id: "v213x", app: ADDON_VERSION, schema: 2, label: "V2.13 check", by: "MADHUP", at: "2026-11-26T10:00:00.000Z" });
  const { payload, parts } = T.encodeExport(exp, 120);
  const st = T.addToStage(undefined, T.parseParts(parts.join(" ")).parts).stage;
  assert.equal(T.assemble(st), payload, "book parts reassemble exactly");
  const dec = T.decodePayload(payload);
  assert.ok(dec.ok);
  const v = T.validateExport(dec.data, ENV);
  assert.ok(v.ok, JSON.stringify(v.errors));
  const plan = T.planImport(v.export, { profiles: [], playtime: {} }, { policy: "skip", eloCfg: CONFIG.elo });
  const item = plan.items.find((i) => i.incoming.name === "CHIANG_O");
  assert.equal(item.action, "new");
  const w = T.profileToWrite(item, "v213x", "t");
  for (const k of ["elo", "peak", "kills", "deaths", "wins", "losses", "bestStreak"]) assert.equal(w[k], src[k], k);
  assert.equal(w.settings.flashFx, "soft", "flash preference survives");
  assert.deepEqual([...w.quests.claimed].sort(), ["duelist", "first_blood", "toji_1"]);
  assert.deepEqual(w.quests.elo, { first_blood: 5, toji_1: 10 });
  assert.deepEqual(w.quests.eloDue, { duelist: 5 });
  // after import: settling pays only the waiting reward, once; paid ones never again
  const before = w.elo;
  QL.settleQuestElo(w, true);
  assert.equal(w.elo, before + 5);
  QL.settleQuestElo(w, true);
  assert.equal(w.elo, before + 5, "never twice");
});
