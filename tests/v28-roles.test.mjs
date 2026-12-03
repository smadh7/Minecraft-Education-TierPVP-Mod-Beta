// V2.8 roles: BUILD (JIA_E, construction zones, build mode, Build Panel) and
// DEV (exclusive title, /dev add|remove|list, Admin Panel). Pure rules + the
// real roles.js / protection.js / cosmetics.js against a SIMULATED engine
// (fake players, a Map as world storage). Not an in-game test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { world, system, Player, GameMode, ItemStack } from "@minecraft/server";

const handlers = {};
const capture = (scope) => new Proxy({}, { get: (_t, name) => ({ subscribe: (f) => ((handlers[`${scope}.${String(name)}`] ??= []).push(f), f), unsubscribe: () => {} }) });
world.beforeEvents = capture("before");
world.afterEvents = capture("after");
const store = new Map();
world.getDynamicPropertyIds = () => [...store.keys()];
world.getDynamicProperty = (k) => store.get(k);
world.setDynamicProperty = (k, v) => (v === undefined ? store.delete(k) : store.set(k, v));
world.sendMessage = () => {};
system.runInterval = () => 0;
system.runTimeout = () => 0;
const later = [];
system.run = (f) => (later.push(f), 0);
let players = [];
world.getAllPlayers = () => players;
const placedBlocks = [];
world.getDimension = () => ({ getEntities: () => [], spawnParticle() {}, runCommand: () => ({ successCount: 1 }), getPlayers: () => players, getBlock: () => ({ isAir: false }), setBlockType: (at, id) => placedBlocks.push({ at, id }), playSound() {} });
/** @type {any} */ (ItemStack.prototype).getComponent = () => undefined;

const R = await import("../packs/TierPVP_BP/scripts/roleslogic.js");
const RT = await import("../packs/TierPVP_BP/scripts/roles.js");
const { CONFIG } = await import("../packs/TierPVP_BP/scripts/config.js");
const { session } = await import("../packs/TierPVP_BP/scripts/state.js");
const C = await import("../packs/TierPVP_BP/scripts/cosmetics.js");
const { titleOrder } = await import("../packs/TierPVP_BP/scripts/v24ui.js");
const { canAdmin } = await import("../packs/TierPVP_BP/scripts/admin.js");
const data = await import("../packs/TierPVP_BP/scripts/data.js");
await import("../packs/TierPVP_BP/scripts/protection.js");
const src = (f) => readFileSync(new URL(`../packs/TierPVP_BP/scripts/${f}`, import.meta.url), "utf8");
const breakBefore = handlers["before.playerBreakBlock"].find((f) => String(f).includes("buildVerdict"));
const interactBefore = handlers["before.playerInteractWithBlock"].find((f) => String(f).includes("buildVerdict"));
const placeAfter = handlers["after.playerPlaceBlock"].find((f) => String(f).includes("buildVerdict"));
assert.ok(breakBefore && interactBefore && placeAfter, "found the protection handlers");
const flush = () => {
  while (later.length) later.shift()();
};

function fakePlayer(name, mode = "lobby") {
  const items = new Array(36).fill(undefined);
  const p = Object.create(Player.prototype);
  Object.assign(p, {
    id: `id-${name}`,
    name,
    nameTag: name,
    isValid: true,
    location: { x: 0, y: 151, z: 11 },
    gm: GameMode.Adventure,
    msgs: [],
    tps: [],
    playerPermissionLevel: 0,
    getComponent: (c) => (c === "minecraft:inventory" ? { container: { size: 36, getItem: (i) => items[i], setItem: (i, it) => (items[i] = it), clearAll: () => items.fill(undefined) } } : c === "minecraft:equippable" ? { setEquipment() {}, getEquipment() {} } : c === "minecraft:health" ? { resetToMaxValue() {}, currentValue: 20, effectiveMax: 20 } : undefined),
    getGameMode() {
      return this.gm;
    },
    setGameMode(m) {
      this.gm = m;
    },
    teleport(loc) {
      this.location = { x: loc.x, y: loc.y, z: loc.z };
      this.tps.push(loc);
    },
    sendMessage(t) {
      this.msgs.push(String(t));
    },
    hasTag: () => false,
    addTag() {},
    removeTag() {},
    getEffects: () => [],
    removeEffect() {},
    addEffect() {},
    extinguishFire() {},
    runCommand: () => ({ successCount: 1 }),
    playSound() {},
    setSpawnPoint() {},
    onScreenDisplay: { setActionBar() {}, setTitle() {}, updateSubtitle() {} },
    camera: { clear() {}, fade() {} },
    inputPermissions: { setPermissionCategory() {}, isPermissionCategoryEnabled: () => true },
    getDynamicProperty: () => undefined,
    setDynamicProperty() {},
  });
  session(p).mode = mode;
  return p;
}
const admin = fakePlayer("MADHUP");
const jia = fakePlayer("JIA_E");
const dev = fakePlayer("DevDan");
const kid = fakePlayer("Steve");
players = [admin, jia, dev, kid];
const zone = () => RT.zones()[0];
const inside = () => ({ x: zone().spawn.x, y: zone().spawn.y + 2, z: zone().spawn.z });

// ---- pure rules ----------------------------------------------------------------
test("BUILD: JIA_E holds it from config (any case); BUILD never includes admin capabilities", () => {
  assert.deepEqual(CONFIG.roles.build, ["JIA_E"]);
  const st = R.emptyRoles();
  for (const n of ["JIA_E", "jia_e", " Jia_E "]) assert.equal(R.holdsRole(st, CONFIG, "build", n), true, n);
  assert.equal(R.holdsRole(st, CONFIG, "dev", "JIA_E"), false);
  assert.equal(R.holdsRole(st, CONFIG, "admin", "JIA_E"), false);
  for (const k of ["editElo", "managePlayerData", "manageRoles", "manageZones", "adminPanel", "setupRebuild", "resetStats", "events", "softlockTools", "buildOutsideZones"]) assert.equal(R.BUILD_PERMS[k], false, k);
  for (const k of ["buildInZones", "breakInZones", "buildPanel", "creativeInZones"]) assert.equal(R.BUILD_PERMS[k], true, k);
  assert.equal(RT.canBuild(jia), true);
  assert.equal(canAdmin(jia), false, "BUILD never opens the admin panel");
});

test("roles: only admins grant / remove; ADMIN can never be granted; config names are fixed; damaged storage is dropped", () => {
  const st = R.emptyRoles();
  assert.equal(R.grantRole(st, CONFIG, "dev", "Alex", "DevDan", false).ok, false, "a non-admin can't grant");
  assert.equal(R.grantRole(st, CONFIG, "admin", "DevDan", "MADHUP", true).ok, false, "ADMIN is never grantable, not even by an admin");
  assert.equal(R.GRANTABLE.includes("admin"), false);
  const g = R.grantRole(st, CONFIG, "dev", "Alex", "MADHUP", true, 5);
  assert.equal(g.ok, true);
  assert.equal(R.holdsRole(g.state, CONFIG, "dev", "alex"), true);
  assert.equal(R.holdsRole(st, CONFIG, "dev", "alex"), false, "the old state is untouched");
  assert.equal(R.grantRole(g.state, CONFIG, "dev", "ALEX", "MADHUP", true).ok, false, "no duplicates");
  assert.equal(R.revokeRole(g.state, CONFIG, "build", "JIA_E", true).ok, false, "config BUILD can't be removed in game");
  assert.equal(R.revokeRole(g.state, CONFIG, "dev", "Alex", false).ok, false);
  const r = R.revokeRole(g.state, CONFIG, "dev", "alex", true);
  assert.equal(r.ok, true);
  assert.equal(R.holdsRole(r.state, CONFIG, "dev", "Alex"), false);
  assert.equal(R.grantRole(st, CONFIG, "dev", '"; drop', "MADHUP", true).ok, false, "invalid names refused");
  assert.deepEqual(R.parseRoles("{not json"), R.emptyRoles());
  const p = R.parseRoles(JSON.stringify({ dev: [{ n: "§cBob" }, { n: "bob" }, { n: 7 }, null], build: "x", admin: [{ n: "Eve" }] }));
  assert.deepEqual(p.dev.map((e) => e.n), ["Bob"]);
  assert.deepEqual(p.build, []);
  assert.equal(p.admin, undefined, "an 'admin' list in storage is ignored");
  assert.equal(R.holdsRole(p, CONFIG, "admin", "Eve"), false);
});

test("zones: the default plot is legal and far from every game area; zones near the lobby / an arena are refused", () => {
  const reserved = RT.reservedBoxes();
  assert.ok(reserved.length > 5);
  const plot = CONFIG.build.zones[0];
  assert.equal(R.zoneProblem(plot, reserved), undefined);
  assert.equal(zone().id, "plot");
  assert.match(R.zoneProblem(R.zoneAround("a", "a", { x: 0, y: 150, z: 0 }, 16), reserved), /lobby/);
  assert.match(R.zoneProblem(R.zoneAround("b", "b", { x: 1000, y: 140, z: 0 }, 16), reserved), /arena/);
  assert.match(R.zoneProblem(R.zoneAround("c", "c", { x: -300, y: 150, z: 0 }, 16), reserved), /AFK/);
  assert.match(R.zoneProblem({ ...plot, min: { ...plot.min, x: plot.max.x + 1 } }, reserved), /min > max/);
  // Item rules.
  const zs = [plot];
  const c = { x: -600, y: 150, z: 0 };
  assert.equal(R.buildUseProblem(zs, "minecraft:stone", [c]), undefined);
  assert.match(R.buildUseProblem(zs, "minecraft:stone", [{ x: -499, y: 150, z: 0 }]), /construction zone/);
  assert.match(R.buildUseProblem(zs, "minecraft:lava_bucket", [c]), /disabled/);
  assert.match(R.buildUseProblem(zs, "minecraft:tnt", [c]), /disabled/);
  assert.match(R.buildUseProblem(zs, "minecraft:zombie_spawn_egg", [c]), /disabled/);
  assert.equal(R.buildUseProblem(zs, "minecraft:water_bucket", [c]), undefined);
  assert.match(R.buildUseProblem(zs, "minecraft:water_bucket", [{ x: -503, y: 150, z: 0 }]), /edge/);
});

// ---- DEV ------------------------------------------------------------------------
test("DEV: /dev add|remove|list are admin-only, apply at once, persist across a restart, never touch progress", () => {
  // progress first, so 'no profile key changes' compares real data
  for (const p of [dev, kid]) {
    const pr = data.profileOf(p);
    pr.elo = 1444;
    pr.kills = 9;
    data.save(pr);
  }
  const profileKeys = () => [...store.entries()].filter(([k]) => k !== R.ROLES_KEY).map(([k, v]) => `${k}=${v}`).sort();
  const before = profileKeys();

  RT.devCommand(kid, "add", "Steve");
  assert.match(kid.msgs.at(-1), /Only admins/);
  assert.equal(RT.isDev(kid), false, "a player can't make themself DEV");
  RT.devCommand(admin, "add", "DevDan", "dev"); // V2.12: no role -> DEV/MODERATOR menu
  assert.equal(RT.isDev(dev), true, "applies immediately");
  assert.match(dev.msgs.at(-1), /now a .*DEV/);
  RT.devCommand(admin, "list");
  assert.match(admin.msgs.at(-1), /DevDan/);

  // A DEV can't grant anything - least of all ADMIN.
  RT.devCommand(dev, "add", "DevDan");
  assert.match(dev.msgs.at(-1), /Only admins/);
  assert.equal(RT.changeRole(dev, "add", "admin", "DevDan").ok, false);
  assert.equal(RT.changeRole(admin, "add", "admin", "DevDan").ok, false, "not even an admin can grant ADMIN in game");
  assert.equal(canAdmin(dev), false);
  assert.equal(RT.canBuild(dev), true, "V2.9.1: developers get the approved build tools (construction zones only)");

  // Title: exclusive, equippable only while DEV.
  const pr = data.profileOf(dev);
  assert.equal(C.hasTitle(pr, "dev"), true);
  assert.ok(titleOrder(pr).includes("dev"));
  assert.ok(!titleOrder(data.profileOf(kid)).includes("dev"), "never listed for anyone else");
  assert.equal(C.hasTitle(data.profileOf(kid), "dev"), false);
  C.equipTitle(pr, "dev");
  assert.equal(C.titleTag(pr), "§b§lDEV§r");

  // Restart: the role is still there.
  RT._reloadRolesForTest();
  assert.equal(RT.isDev(dev), true, "persisted in the world");

  // Remove: the title stops showing, nothing else changes.
  RT.devCommand(admin, "remove", "devdan");
  assert.equal(RT.isDev(dev), false);
  assert.equal(C.shownTitle(pr), undefined);
  assert.equal(C.titleTag(pr), "");
  assert.equal(data.profileOf(dev).elo, 1444);
  assert.equal(data.profileOf(dev).kills, 9);
  RT._reloadRolesForTest();
  assert.equal(RT.isDev(dev), false, "removal persisted too");
  assert.deepEqual(profileKeys(), before, "no profile key was written by any role change");
});

test("DEV / ADMIN: no code path adds an admin at runtime", () => {
  for (const f of ["roles.js", "roleslogic.js", "admin.js", "commands.js"]) {
    assert.doesNotMatch(src(f), /admin\.names\s*\.push|admin\.names\s*=|names\.push\(/, `${f} never edits the admin list`);
  }
  assert.match(src("commands.js"), /def\("dev"/);
  assert.match(src("commands.js"), /tpvp:devaction", \["add", "remove", "list", "role"\]/); // V2.12: + role
  assert.match(src("admin.js"), /rolesMenu\(player, \(\) => guard\(player\)\)/, "Admin Panel > Roles re-checks admin after every form");
});

// ---- BUILD mode ------------------------------------------------------------------
test("BUILD mode: JIA_E enters from the lobby in Creative; others / players in a game can't", () => {
  assert.match(RT.enterBuild(kid), /BUILD/);
  assert.equal(session(kid).mode, "lobby");
  session(jia).mode = "ffa";
  assert.match(RT.enterBuild(jia), /Leave your game/);
  session(jia).mode = "lobby";
  assert.equal(RT.enterBuild(jia), undefined);
  assert.equal(session(jia).mode, "build");
  assert.equal(jia.gm, GameMode.Creative, "never stuck in Adventure");
  assert.ok(R.zoneAt(RT.zones(), jia.location), "teleported into the zone");
});

test("BUILD mode: blocks only inside zones (break / place / items), never in the lobby or an arena", () => {
  jia.location = inside();
  const brk = (at) => {
    const ev = { player: jia, block: { location: at, x: at.x, y: at.y, z: at.z, typeId: "minecraft:stone" }, cancel: false };
    breakBefore(ev);
    return ev.cancel;
  };
  const use = (at, item = "minecraft:stone", face = "Up") => {
    const ev = { player: jia, block: { location: at, x: at.x, y: at.y, z: at.z, typeId: "minecraft:stone" }, blockFace: face, itemStack: { typeId: item }, isFirstEvent: true, cancel: false };
    interactBefore(ev);
    return ev.cancel;
  };
  const c = { x: -600, y: 150, z: 0 };
  assert.equal(brk(c), false, "break inside a zone");
  assert.equal(use(c), false, "place inside a zone");
  assert.equal(brk({ x: 0, y: 150, z: 0 }), true, "lobby");
  assert.equal(brk({ x: 1000, y: 140, z: 0 }), true, "FFA arena");
  assert.equal(brk({ x: -400, y: 150, z: 0 }), true, "empty space outside zones");
  assert.equal(use({ x: -501, y: 150, z: 0 }, "minecraft:stone", "East"), true, "placing across the zone edge");
  assert.equal(use(c, "minecraft:lava_bucket"), true, "lava disabled");
  assert.equal(use(c, "minecraft:tnt"), true, "TNT disabled");
  // Safety net: a block that got placed outside anyway is removed.
  placedBlocks.length = 0;
  placeAfter({ player: jia, block: { location: { x: -400, y: 150, z: 0 }, x: -400, y: 150, z: 0, typeId: "minecraft:stone" } });
  flush();
  assert.deepEqual(placedBlocks.map((b) => b.id), ["minecraft:air"]);
  // A normal player in the lobby is unaffected by the build rules (lobby protection).
  const ev = { player: kid, block: { location: c, x: c.x, y: c.y, z: c.z, typeId: "minecraft:stone" }, cancel: false };
  breakBefore(ev);
  assert.equal(RT.buildVerdict(kid, [c]), undefined, "not in build mode = normal rules");
});

test("BUILD mode: the fence, Creative is restored, losing the role / leaving resets to the lobby", () => {
  jia.location = { x: -400, y: 150, z: 0 }; // flew out
  jia.gm = GameMode.Adventure; // something set Adventure
  RT.checkBuilder(jia);
  assert.ok(R.zoneAt(RT.zones(), jia.location), "put back inside");
  assert.equal(jia.gm, GameMode.Creative, "Creative restored - not stuck in Adventure");
  // An admin-added builder loses the role while building.
  const ann = fakePlayer("Ann");
  players.push(ann);
  assert.equal(RT.changeRole(admin, "add", "build", "Ann").ok, true);
  assert.equal(RT.enterBuild(ann), undefined);
  assert.equal(RT.changeRole(admin, "remove", "build", "Ann").ok, true);
  assert.equal(session(ann).mode, "lobby", "back to the lobby at once");
  assert.equal(RT.changeRole(admin, "remove", "build", "JIA_E").ok, false, "JIA_E is fixed");
  RT.exitBuild(jia);
  assert.equal(session(jia).mode, "lobby");
  assert.equal(jia.gm, GameMode.Adventure, "normal lobby reset");
});

test("zones: admins add / remove (persisted); builders and devs can't", () => {
  const far = { x: -1000, y: 150, z: 600 };
  assert.match(RT.addZone(jia, "x", far, 16), /Only admins/);
  assert.match(RT.addZone(dev, "x", far, 16), /Only admins/);
  assert.match(RT.addZone(admin, "x", { x: 5, y: 150, z: 5 }, 16), /lobby/);
  assert.equal(RT.addZone(admin, "Far site", far, 16), undefined);
  assert.equal(RT.zones().length, 2);
  RT._reloadRolesForTest();
  assert.equal(RT.zones().length, 2, "persisted");
  const added = RT.zones().find((z) => !z.fixed);
  assert.match(RT.removeZone(jia, added.id), /Only admins/);
  assert.match(RT.removeZone(admin, "plot"), /config/);
  assert.equal(RT.removeZone(admin, added.id), undefined);
  assert.equal(RT.zones().length, 1);
});
