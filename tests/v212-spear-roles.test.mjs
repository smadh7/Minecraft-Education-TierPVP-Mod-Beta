// V2.12: Spear kit buff + kit-pick vow step, staff roles (DEV / MODERATOR),
// Custom Kits (validation, ADMIN-only approval, codes, storage). Pure rules +
// the real scripts against a SIMULATED engine (fake players, a Map as world
// storage, scripted form answers). Not an in-game test.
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
system.run = () => 0;
let players = [];
world.getAllPlayers = () => players;
world.getDimension = () => ({ getEntities: () => [], spawnParticle() {}, runCommand: () => ({ successCount: 1 }), getPlayers: () => players, getBlock: () => ({ isAir: false }), setBlockType() {}, playSound() {} });
/** @type {any} */ (ItemStack.prototype).getComponent = () => undefined;

const K = await import("../packs/TierPVP_BP/scripts/kits.js");
const V = await import("../packs/TierPVP_BP/scripts/vowlogic.js");
const R = await import("../packs/TierPVP_BP/scripts/roleslogic.js");
const RT = await import("../packs/TierPVP_BP/scripts/roles.js");
const { CONFIG } = await import("../packs/TierPVP_BP/scripts/config.js");
const { session } = await import("../packs/TierPVP_BP/scripts/state.js");
const { canAdmin } = await import("../packs/TierPVP_BP/scripts/admin.js");
const data = await import("../packs/TierPVP_BP/scripts/data.js");
const VW = await import("../packs/TierPVP_BP/scripts/vows.js");
const C = await import("../packs/TierPVP_BP/scripts/customkitlogic.js");
const CK = await import("../packs/TierPVP_BP/scripts/customkits.js");
const MP = await import("../packs/TierPVP_BP/scripts/modpanel.js");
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

function fakePlayer(name) {
  const p = Object.create(Player.prototype);
  Object.assign(p, {
    id: `id-${name}`,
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
    removeEffect() {},
    addEffect() {},
    runCommand: () => ({ successCount: 1 }),
    playSound() {},
    onScreenDisplay: { setActionBar() {}, setTitle() {}, updateSubtitle() {} },
    camera: { clear() {}, fade() {} },
    inputPermissions: { setPermissionCategory() {}, isPermissionCategoryEnabled: () => true },
    getDynamicProperty: () => undefined,
    setDynamicProperty() {},
  });
  session(p).mode = "lobby";
  return p;
}
const admin = fakePlayer("MADHUP");
const dev = fakePlayer("DevDan");
const mod = fakePlayer("ModMia");
const kid = fakePlayer("Steve");
players = [admin, dev, mod, kid];

// ---- 12. Spear ------------------------------------------------------------------
const epf = (k) => Object.values(k.armor ?? {}).reduce((s, a) => s + (a.ench?.protection ?? 0), 0);
const weapon = (k, id) => k.items.find((i) => i.id === id);

test("Spear buff: P4/P4/P3/P3 + Feather Falling IV, Sharpness IV spear + sword; still below the S5 / EPF 16 kits", () => {
  const sp = K.getKit("spear");
  assert.deepEqual([sp.armor.head.ench.protection, sp.armor.chest.ench.protection, sp.armor.legs.ench.protection, sp.armor.feet.ench.protection], [4, 4, 3, 3]);
  assert.equal(sp.armor.feet.ench.feather_falling, 4, "mobility: lunges / falls hurt less");
  assert.equal(epf(sp), 14);
  const spear = weapon(sp, "minecraft:netherite_spear");
  assert.deepEqual([spear.ench.sharpness, spear.ench.lunge], [4, 3], "spear identity kept: Lunge III");
  assert.equal(weapon(sp, "minecraft:diamond_sword").ench.sharpness, 4);
  // not OP: the top melee kits keep more protection and/or Sharpness V
  for (const id of ["diasmp", "smp"]) {
    const k = K.getKit(id);
    if (!k) continue;
    const sharp = Math.max(...k.items.map((i) => i.ench?.sharpness ?? 0));
    assert.ok(epf(k) >= epf(sp) || sharp > 4, `${id} stays at least as strong somewhere`);
  }
  assert.ok(epf(sp) < 16, "never full Protection IV by default");
});

test("HEAVY SACRIFICE (kit pact): legs + boots P4, Diamond spear one Sharpness lower; other kits / no pact untouched", () => {
  const sp = K.getKit("spear");
  const none = { vows: { pact: "" } };
  const pact = { vows: { pact: "heavy_sacrifice" } };
  assert.equal(V.pactKitArmor(sp.armor, none, "spear"), sp.armor, "no pact: same object");
  assert.equal(V.pactKitArmor(sp.armor, pact, "mace"), sp.armor, "other kit: untouched");
  const a = V.pactKitArmor(sp.armor, pact, "spear");
  assert.deepEqual([a.head.ench.protection, a.chest.ench.protection, a.legs.ench.protection, a.feet.ench.protection], [4, 4, 4, 4]);
  assert.equal(a.feet.ench.feather_falling, 4, "other enchantments kept");
  assert.equal(sp.armor.legs.ench.protection, 3, "the kit definition is never mutated");
  const it = V.pactKitItems(sp.items, pact, "spear");
  const ds = it.find((i) => i.id === "minecraft:diamond_spear");
  assert.ok(ds && ds.ench.sharpness === 3 && ds.ench.lunge === 3);
  assert.ok(!it.some((i) => i.id === "minecraft:netherite_spear"));
  assert.match(src("kitapply.js"), /pactKitArmor\(kit\.armor, profile, kit\.id\)/);
});

test("vow step: only kits with a kit pact; 'don't ask again' is per kit, lazy and reversible; pacts never stack", () => {
  assert.deepEqual(V.kitPacts("spear"), ["heavy_sacrifice"]);
  for (const id of ["mace", "sword", "gapple", "combo"]) assert.deepEqual(V.kitPacts(id), [], id);
  const p = { settings: { hints: true }, vows: { pact: "" } };
  assert.equal(V.kitVowPrompt(p, "spear"), true);
  assert.equal(V.kitVowPrompt(p, "mace"), false, "no pact -> no step");
  V.setKitVowPrompt(p, "spear", false);
  assert.deepEqual(p.settings.vowAsk, { spear: false });
  assert.equal(V.kitVowPrompt(p, "spear"), false);
  V.setKitVowPrompt(p, "spear", true);
  assert.equal(p.settings.vowAsk, undefined, "removed again when empty (no new saved field for most players)");
  assert.equal(V.acceptPact(p, "heavy_sacrifice").ok, true);
  assert.equal(V.acceptPact(p, "heavy_sacrifice").ok, false, "never twice");
  assert.equal(p.vows.pact, "heavy_sacrifice");
  // the picker runs the step for EVERY kit choice, after the variant, and Back returns to the kit list
  assert.match(src("ui.js"), /if \(!\(await kitVowStep\(player, k\)\)\) continue;/);
  // transfer keeps the setting on import AND merge
  assert.ok((src("transfer.js").match(/cleanVowAsk\(/g) ?? []).length >= 3);
});

test("vow step (runtime): Back/close = no kit + nothing bound; Use = kit without a vow; Accept only on the pact page", async () => {
  const sp = K.getKit("spear");
  const pr = data.profileOf(kid);
  pr.vows = { ...(pr.vows ?? {}), pact: "", active: "", kept: pr.vows?.kept ?? [] };
  data.save(pr);
  assert.equal(await answer([], () => VW.kitVowStep(kid, sp)), false, "closing the menu = back to the kits");
  assert.equal(await answer([3], () => VW.kitVowStep(kid, sp)), false, "Back");
  assert.equal(data.profileOf(kid).vows.pact, "", "nothing bound");
  assert.equal(await answer([1], () => VW.kitVowStep(kid, sp)), true, "Use the kit with no vow");
  assert.equal(data.profileOf(kid).vows.pact, "");
  // view the pact, accept on its page, then Use
  assert.equal(await answer([0, 0, 1], () => VW.kitVowStep(kid, sp)), true);
  assert.equal(data.profileOf(kid).vows.pact, "heavy_sacrifice");
  // viewing again never re-binds / stacks; pressing the page's first button now RENOUNCES (explicit)
  assert.equal(await answer([1], () => VW.kitVowStep(kid, sp)), true);
  assert.equal(data.profileOf(kid).vows.pact, "heavy_sacrifice", "kept across picks");
  // "don't ask again"
  assert.equal(await answer([2], () => VW.kitVowStep(kid, sp)), true);
  assert.equal(await answer([], () => VW.kitVowStep(kid, sp)), true, "no step any more -> straight to the kit");
  assert.equal(await answer([], () => VW.kitVowStep(kid, K.getKit("mace"))), true, "kits without a pact never ask");
});

// ---- 13. Staff roles ------------------------------------------------------------
test("roles (pure): DEV <-> MODERATOR change, one staff role, unknown fields kept, no admin powers", () => {
  let st = R.emptyRoles();
  assert.deepEqual(st.mod, []);
  assert.equal(R.setStaffRole(st, CONFIG, "Ann", "mod", "Kid", false).ok, false, "admins only");
  assert.equal(R.setStaffRole(st, CONFIG, "Ann", "admin", "MADHUP", true).ok, false, "never ADMIN");
  let r = R.setStaffRole(st, CONFIG, "Ann", "mod", "MADHUP", true, 5);
  assert.ok(r.ok);
  st = r.state;
  assert.equal(R.staffRoleOf(st, CONFIG, "ann"), "mod");
  assert.equal(R.grantRole(st, CONFIG, "dev", "Ann", "MADHUP", true).ok, false, "a second staff role is refused");
  r = R.setStaffRole(st, CONFIG, "Ann", "dev", "MADHUP", true, 6);
  assert.ok(r.ok && /was MODERATOR/i.test(r.msg));
  st = r.state;
  assert.equal(R.staffRoleOf(st, CONFIG, "Ann"), "dev");
  assert.equal(R.listed(st, "mod", "Ann"), false, "the old role is removed in the same step");
  // persistence: V2.8 records (no mod list) still load; unknown fields survive a save
  const old = R.parseRoles(JSON.stringify({ v: 1, dev: [{ n: "Old", by: "MADHUP", at: 1 }], build: [], future: { x: 1 } }));
  assert.deepEqual(old.dev.map((e) => e.n), ["Old"]);
  assert.deepEqual(old.mod, []);
  const back = JSON.parse(R.serializeRoles(old));
  assert.deepEqual(back.future, { x: 1 }, "never dropped");
  assert.deepEqual(back.dev, [{ n: "Old", by: "MADHUP", at: 1 }]);
  for (const k of ["adminPanel", "editElo", "managePlayerData", "manageRoles", "addAdmins", "selfPromote", "approveCustomKits", "publishCustomKits", "deathNote"]) {
    assert.equal(R.MOD_PERMS[k], false, `MOD ${k}`);
    assert.equal(R.DEV_PERMS[k], false, `DEV ${k}`);
  }
  assert.equal(R.MOD_PERMS.proposeCustomKits, true);
  assert.equal(R.DEV_PERMS.proposeCustomKits, true);
  assert.ok(Object.isFrozen(R.MOD_PERMS) && Object.isFrozen(R.DEV_PERMS));
});

test("roles (runtime): /dev add NAME mod|dev, /dev role, list with roles, remove; restart-safe; no admin for staff", async () => {
  RT._reloadRolesForTest();
  RT.devCommand(kid, "add", "Steve", "mod");
  assert.match(kid.msgs.at(-1), /Only admins/);
  RT.devCommand(admin, "add", "ModMia", "mod");
  assert.equal(RT.isMod(mod), true);
  assert.equal(RT.isDev(mod), false);
  RT.devCommand(admin, "add", "DevDan", "dev");
  assert.equal(RT.isDev(dev), true);
  RT.devCommand(admin, "list");
  assert.match(admin.msgs.at(-1), /ModMia.*MODERATOR|DevDan.*DEV/);
  // no role -> the DEV / MODERATOR menu (scripted: MODERATOR)
  await answer([1], async () => RT.devCommand(admin, "add", "Steve"));
  assert.equal(RT.isMod(kid), true, "menu choice applied");
  await answer([], async () => RT.devCommand(admin, "add", "Nobody"));
  assert.equal(R.staffRoleOf(RT.roleState(), CONFIG, "Nobody"), "", "cancelled menu = nothing granted");
  RT.devCommand(admin, "role", "Steve", "dev");
  assert.equal(RT.isDev(kid) && !RT.isMod(kid), true, "role changed");
  RT._reloadRolesForTest();
  assert.equal(RT.isMod(mod), true, "persisted");
  assert.equal(RT.isDev(kid), true);
  RT.devCommand(admin, "remove", "Steve");
  assert.equal(RT.isStaff(kid), false);
  for (const p of [dev, mod]) {
    assert.equal(canAdmin(p), false, `${p.name}: never an admin`);
    assert.equal(RT.canProposeKits(p), true);
    assert.equal(RT.canBuild(p), true);
  }
  assert.equal(RT.canProposeKits(kid), false);
  assert.equal(MP.canModerate(mod), true);
  assert.equal(MP.canModerate(dev), false, "DEV has no moderator panel");
  await MP.modPanel(kid);
  assert.match(kid.msgs.at(-1), /MODERATOR only/);
  // staff can't manage staff (the menu is never shown to them)
  RT.devCommand(mod, "add", "Steve", "dev");
  assert.match(mod.msgs.at(-1), /Only admins/);
  assert.match(src("commands.js"), /registerEnum\("tpvp:staffrole", \["dev", "mod"\]\)/);
  assert.match(src("commands.js"), /def\("mod",/);
});

// ---- 14. Custom Kits (pure) --------------------------------------------------------
const goodCfg = () => ({
  name: "Glass Cannon",
  desc: "Hits hard, breaks fast",
  style: "hit and run",
  notes: "iron armour balances Sharpness V",
  armor: { head: { id: "iron_helmet", ench: { protection: 2 } }, chest: { id: "iron_chestplate" }, legs: null, feet: { id: "iron_boots", ench: { feather_falling: 4 } } },
  items: [
    { id: "diamond_sword", count: 1, ench: { sharpness: 5 } },
    { id: "golden_apple", count: 8 },
    { id: "ender_pearl", count: 4 },
  ],
  fx: [{ id: "speed", amp: 0 }],
});
const staffA = { name: "DevDan", admin: false, staff: true };
const staffB = { name: "ModMia", admin: false, staff: true };
const adminA = { name: "MADHUP", admin: true, staff: false };
const playerA = { name: "Steve", admin: false, staff: false };

test("custom kits: strict validation (whitelist, levels, combos, caps, forbidden items)", () => {
  const ok = C.validateConfig(goodCfg());
  assert.ok(ok.ok, ok.why);
  assert.equal(ok.kit.armor.legs, undefined);
  const bad = (patch, re) => {
    const cfg = { ...goodCfg(), ...patch };
    const r = C.validateConfig(cfg);
    assert.equal(r.ok, false, JSON.stringify(patch));
    if (re) assert.match(r.why, re);
  };
  for (const id of ["tierpvp:deathnote", "minecraft:command_block", "tnt", "minecraft:end_crystal", "lava_bucket", "pig_spawn_egg", "tpvp:cape", "minecraft:elytra", "totem_of_undying", "bedrock"]) bad({ items: [{ id, count: 1 }] }, /never allowed|not on the/);
  bad({ items: [{ id: "diamond_sword", count: 1, ench: { sharpness: 6 } }] }, /1-5/);
  bad({ items: [{ id: "diamond_sword", count: 1, ench: { sharpness: 5, smite: 5 } }] }, /can't be combined/);
  bad({ items: [{ id: "bow", count: 1, ench: { sharpness: 1 } }] }, /not allowed on this item/);
  bad({ items: [{ id: "diamond_sword", count: 2 }] }, /amount/);
  bad({ items: [{ id: "golden_apple", count: 64 }, { id: "golden_apple", count: 1 }] }, /in total/);
  bad({ items: [{ id: "diamond_sword", count: 1.5 }] });
  bad({ armor: { head: { id: "diamond_chestplate" } } }, /helmet/);
  bad({ armor: { head: { id: "iron_helmet", ench: { protection: 4, blast_protection: 4 } } } }, /can't be combined/);
  bad({ armor: { wings: { id: "elytra" } } }, /Unknown armour slot/);
  bad({ fx: [{ id: "strength", amp: 1 }] }, /level/);
  bad({ fx: [{ id: "instant_health", amp: 0 }] }, /not supported/);
  bad({ fx: [{ id: "speed", amp: 0 }, { id: "speed", amp: 0 }] }, /twice/);
  bad({ name: "x" }, /name/);
  bad({ name: "Cool§ckit<script>" });
  bad({ armor: {}, items: [] }, /empty/);
  bad({ items: new Array(28).fill({ id: "arrow", count: 1 }) }, /27/);
  bad({ s: 99 }, /version/);
  assert.equal(C.validateConfig({ ...goodCfg(), desc: "§kred\u0000 text" }).kit.desc, "red text", "colour / control chars stripped");
});

test("custom kits: only the ADMIN approves/publishes; staff edits always go back to PENDING; history + feedback kept", () => {
  assert.equal(C.propose(playerA, goodCfg(), [], 1).ok, false, "players can't create");
  const p = C.propose(staffA, goodCfg(), [], 1000);
  assert.ok(p.ok);
  let k = p.kit;
  assert.equal(k.status, "pending");
  assert.ok(k.id.startsWith("ck_glass_cannon_"));
  assert.equal(C.playable([k]).length, 0, "nothing is available before approval");
  // nobody but the ADMIN decides - not even the creator, not another staff member
  for (const a of [staffA, staffB, playerA]) for (const act of ["approve", "deny", "disable", "enable"]) assert.equal(C.decide(a, k, act, 2).ok, false, `${a.name} ${act}`);
  assert.equal(C.edit(staffB, k, goodCfg(), 2).ok, false, "staff can't edit someone else's kit");
  assert.equal(C.edit(playerA, k, goodCfg(), 2).ok, false);
  // deny with feedback -> creator fixes -> back to pending (never published by the edit)
  let d = C.decide(adminA, k, "deny", 3, "too many pearls");
  assert.ok(d.ok);
  k = d.kit;
  assert.equal(k.status, "denied");
  assert.equal(k.fb, "too many pearls");
  const e = C.edit(staffA, k, { ...goodCfg(), items: goodCfg().items.slice(0, 2) }, 4);
  assert.ok(e.ok);
  k = e.kit;
  assert.equal(k.status, "pending");
  assert.equal(k.rev, 2);
  assert.equal(k.fb, undefined, "old feedback cleared on resubmit");
  d = C.decide(adminA, k, "approve", 5);
  assert.ok(d.ok);
  k = d.kit;
  assert.equal(k.status, "published");
  assert.equal(C.playable([k]).length, 1);
  assert.equal(C.edit(staffA, k, goodCfg(), 6).ok, false, "a published kit can't be changed by staff");
  const ae = C.edit(adminA, k, goodCfg(), 7);
  assert.ok(ae.ok && ae.kit.status === "published" && ae.kit.rev === 3, "ADMIN edits keep the status");
  k = C.decide(adminA, ae.kit, "disable", 8).kit;
  assert.equal(k.status, "disabled");
  assert.equal(C.playable([k]).length, 0);
  assert.equal(C.servable(k), true, "players already using it still get refills");
  assert.equal(C.decide(adminA, k, "deny", 9).ok, false, "only pending proposals are denied");
  assert.equal(C.decide(adminA, k, "enable", 9).kit.status, "published");
  assert.deepEqual(k.hist.map((h) => h.a), ["created", "deny", "edited + resubmitted", "approve", "admin edit", "disable"]);
  // even the ADMIN's own new kit starts PENDING (published in a separate, explicit step)
  assert.equal(C.propose(adminA, goodCfg(), [], 10).kit.status, "pending");
  // the list cap
  assert.equal(C.propose(staffA, goodCfg(), new Array(C.MAX_CUSTOM_KITS).fill("ck_x"), 11).ok, false);
});

test("kit codes: round trip with schema version; tampered / malformed / unsafe codes rejected; never carry a status", () => {
  const k = { ...C.propose(staffA, goodCfg(), [], 1).kit, status: "published", desc: "Unicode é ✓ test" };
  const code = C.encodeKit(k);
  assert.match(code, /^TPK1-[A-Za-z0-9_-]+-[0-9a-f]{8}$/);
  const d = C.decodeKit(code);
  assert.ok(d.ok, d.why);
  assert.equal(d.kit.s, C.CK_SCHEMA);
  assert.equal(d.kit.desc, "Unicode é ✓ test");
  assert.deepEqual(d.kit.items, C.configOf(k).items);
  for (const f of ["status", "by", "id", "rev", "hist"]) assert.equal(d.kit[f], undefined, `${f} never travels in a code`);
  assert.equal(C.decodeKit(` ${code.slice(0, 20)}\n${code.slice(20)} `).ok, true, "line breaks / spaces from copying are ignored");
  // importing always makes a NEW pending proposal by the importer
  const imp = C.propose(staffB, d.kit, [k.id], 2, "imported");
  assert.equal(imp.kit.status, "pending");
  assert.equal(imp.kit.by, "ModMia");
  assert.notEqual(imp.kit.id, k.id, "never replaces the original");
  const body = code.split("-")[1];
  const flip = body.slice(0, 5) + (body[5] === "A" ? "B" : "A") + body.slice(6);
  assert.match(C.decodeKit(code.replace(body, flip)).why, /checksum/);
  for (const c of ["", "hello", "TPK2-abc-00000000", "TPK1-!!!-00000000", `TPK1-${"A".repeat(13000)}-00000000`]) assert.equal(C.decodeKit(c).ok, false, c.slice(0, 20));
  // valid checksum, unsafe content -> still rejected by validation
  const evil = C.b64encode(JSON.stringify({ ...C.configOf(k), items: [{ id: "tierpvp:deathnote", count: 1 }], status: "published" }));
  assert.match(C.decodeKit(`TPK1-${evil}-${C.checksum(evil)}`).why, /never allowed/);
  const notJson = C.b64encode("{oops");
  assert.equal(C.decodeKit(`TPK1-${notJson}-${C.checksum(notJson)}`).ok, false);
});

test("custom kits: stored values are re-validated; unknown status = not published; extra fields kept; kit def shape", () => {
  const k = C.propose(staffA, goodCfg(), [], 1).kit;
  assert.equal(C.parseStored({ ...k, status: "weird" }).status, "pending");
  assert.equal(C.parseStored({ ...k, items: [{ id: "tnt", count: 1 }] }), undefined, "an unsafe stored kit is never loaded");
  assert.equal(C.parseStored({ ...k, id: "spear" }), undefined, "can't shadow a built-in kit id");
  assert.deepEqual(C.parseStored({ ...k, future: 7 }).future, 7);
  const def = C.toKitDef({ ...k, status: "published" });
  assert.equal(def.rules.ffa, true);
  assert.equal(def.custom, true);
  assert.equal(def.armor.head.id, "minecraft:iron_helmet");
  assert.deepEqual(def.items.map((i) => [i.slot, i.id]), [[0, "minecraft:diamond_sword"], [1, "minecraft:golden_apple"], [2, "minecraft:ender_pearl"]]);
  assert.deepEqual(def.effects, [{ id: "speed", amp: 0, dur: 20000000 }]);
  assert.equal(C.isCustomKitId(def.id), true);
  assert.equal(C.isCustomKitId("spear"), false);
});

// ---- 14. Custom Kits (runtime) ------------------------------------------------------
test("custom kits (runtime): storage per kit, only PUBLISHED kits are joinable, damaged values never loaded or overwritten", () => {
  const mk = (id, status) => ({ ...C.propose(staffA, goodCfg(), [], 1).kit, id, status });
  store.set("tpvp:ck:ck_pub_1", JSON.stringify(mk("ck_pub_1", "published")));
  store.set("tpvp:ck:ck_pend_1", JSON.stringify(mk("ck_pend_1", "pending")));
  store.set("tpvp:ck:ck_dis_1", JSON.stringify(mk("ck_dis_1", "disabled")));
  store.set("tpvp:ck:ck_bad_1", "{not json");
  CK._reloadCustomKitsForTest();
  assert.equal(K.getKit("ck_pub_1")?.rules.ffa, true, "published -> resolvable");
  assert.equal(K.getKit("ck_pend_1"), undefined, "pending -> never resolvable");
  assert.ok(K.getKit("ck_dis_1"), "disabled -> refills only");
  assert.equal(CK.customKitPlayable("ck_dis_1"), false, "...but can't be joined");
  assert.equal(CK.customKitPlayable("ck_pub_1"), true);
  assert.deepEqual(CK.publishedKitDefs().map((k) => k.id), ["ck_pub_1"]);
  assert.equal(CK.pendingCount(), 1);
  assert.equal(CK.customKit("ck_bad_1"), undefined, "damaged value not loaded");
  assert.equal(K.getKit("spear").id, "spear", "built-in kits unaffected");
  // Custom kits are unrated everywhere a result could be recorded
  assert.match(src("ffa.js"), /isCustomKitId\(kitId\) \|\| isCustomKitId\(ks\?\.kitId\)\) rule = \{ \.\.\.rule, unrated: true, noStats: true/);
  assert.match(src("ffa.js"), /if \(isCustomKitId\(s\.kitId\)\) return; \/\/ V2\.12/);
  assert.match(src("logout.js"), /isCustomKitId\(s\.kitId\)\) return true/);
  assert.match(src("ffa.js"), /kit\.custom && !customKitPlayable\(kit\.id\)/);
});

test("custom kits (runtime): players can't open the lab; the ADMIN inbox approves; staff can't reach the inbox", async () => {
  await CK.openKitLab(kid);
  assert.match(kid.msgs.at(-1), /DEV, MODERATOR and the ADMIN/);
  RT.devCommand(admin, "add", "Steve", "dev");
  RT.devCommand(admin, "remove", "Steve");
  assert.equal(await CK.adminKitInbox(mod), undefined, "a moderator gets nothing from the admin inbox");
  assert.equal(CK.customKit("ck_pend_1").status, "pending");
  // ADMIN: Inbox (0) -> first kit (0) -> "Approve + publish" (0) -> closes
  players = [admin, dev, mod, kid];
  await answer([0, 0, 0], () => CK.adminKitInbox(admin));
  assert.equal(CK.customKit("ck_pend_1").status, "published");
  assert.equal(JSON.parse(store.get("tpvp:ck:ck_pend_1")).status, "published", "persisted");
  assert.ok(broadcasts.some((b) => /now available in FFA/.test(b)));
  assert.match(dev.msgs.at(-1), /approved and PUBLISHED/, "creator notified");
  CK._reloadCustomKitsForTest();
  assert.equal(CK.customKitPlayable("ck_pend_1"), true, "survives a restart");
  // the MOD panel never offers approval (source check: admin-only inbox is not imported there)
  assert.doesNotMatch(src("modpanel.js"), /adminKitInbox|decide\(/);
  assert.match(src("admin.js"), /adminKitInbox\(player, \(\) => guard\(player\)\)/);
});

// ---- 17. Balance regression guard ---------------------------------------------------
// [armour enchant levels, best item enchant levels, golden apples, enchanted
// golden apples, totems, ender pearls] per kit. V2.12 balance review: only
// Combo (silent nerf) and Spear (buff) changed. Any other change must be
// deliberate: update this table AND document it in docs/CHANGELOG.md.
const BALANCE_V212 = {"sword":[20,5,8,0,0,8],"axe":[20,5,8,0,0,4],"uhc":[23,7,9,0,0,0],"pot":[28,8,0,0,0,16],"nethop":[0,8,12,0,1,8],"smp":[0,8,32,0,4,16],"crystal":[0,8,64,0,11,16],"mace":[28,9,32,0,4,8],"nodebuff":[20,8,0,0,0,16],"debuff":[20,8,0,0,0,16],"builduhc":[12,3,9,0,0,0],"gapple":[28,8,64,0,0,2],"combo":[26,8,16,4,0,2],"sumo":[0,0,0,0,0,0],"boxing":[0,4,0,0,0,0],"archer":[20,8,8,0,0,4],"soup":[16,4,0,0,0,0],"diasmp":[28,8,32,0,3,16],"spear":[30,10,24,0,0,12],"classic":[4,1,4,0,0,0],"assassin":[20,7,10,0,0,12],"paladin":[20,5,10,0,0,2],"berserker":[16,6,12,0,0,8],"tidecaller":[25,8,10,0,0,6],"ranger":[20,9,8,0,0,5],"cart":[23,6,6,0,0,4]};
test("balance guard: kit power numbers only change on purpose (V2.12: Combo nerf + Spear buff)", () => {
  const ench = (e) => Object.values(e ?? {}).reduce((s, v) => s + v, 0);
  const cnt = (k, id) => k.items.filter((i) => i.id === `minecraft:${id}`).reduce((s, i) => s + i.count, 0);
  const now = {};
  for (const k of K.KITS) now[k.id] = [Object.values(k.armor ?? {}).reduce((s, a) => s + ench(a.ench), 0), Math.max(0, ...k.items.map((i) => ench(i.ench))), cnt(k, "golden_apple"), cnt(k, "enchanted_golden_apple"), cnt(k, "totem_of_undying"), cnt(k, "ender_pearl")];
  assert.deepEqual(now, BALANCE_V212);
  assert.equal(K.KITS.length, 26, "no kit removed");
  assert.equal(BALANCE_V212.combo[3], 4, "Combo: 4 enchanted golden apples");
});
