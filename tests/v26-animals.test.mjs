// V2.6 Animal kit: one regression test per bug found in the audit
// (docs/KIT_AUDIT_V2.6.md, "Animals" A1-A9). The runtime part drives the
// add-on's own handlers (kitrules.js + combat.js) against a SIMULATED engine:
// fake players, fake mobs and recorded event subscriptions. It proves the
// wiring and the bookkeeping, NOT real mob AI - whether a provoked mob really
// switches target is vanilla behaviour that needs an in-game check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world, system, Player, GameMode } from "@minecraft/server";

// ---- engine stand-ins (installed before the add-on modules load) -------------
const subs = { after: {}, before: {} };
const signal = (bucket, name) => ({
  subscribe: (f) => ((subs[bucket][name] ??= []).push(f), f),
  unsubscribe: () => {},
});
world.afterEvents = new Proxy({}, { get: (_t, n) => signal("after", String(n)) });
world.beforeEvents = new Proxy({}, { get: (_t, n) => signal("before", String(n)) });
const loops = [];
const timeouts = [];
system.runInterval = (f, n = 1) => (loops.push({ f, n }), loops.length);
system.runTimeout = (f, n = 1) => (timeouts.push({ f, at: system.currentTick + n }), timeouts.length);
system.run = (f) => (timeouts.push({ f, at: system.currentTick + 1 }), timeouts.length);
system.clearRun = () => {};
const store = new Map();
world.getDynamicPropertyIds = () => [...store.keys()];
world.getDynamicProperty = (k) => store.get(k);
world.setDynamicProperty = (k, v) => (v === undefined ? store.delete(k) : store.set(k, v));

let mobs = [];
let players = [];
const matches = (e, q) => {
  if (q.tags && !q.tags.every((t) => e.tags.has(t))) return false;
  if (q.excludeTags && q.excludeTags.some((t) => e.tags.has(t))) return false;
  if (q.excludeTypes && q.excludeTypes.includes(e.typeId)) return false;
  if (q.location && q.maxDistance !== undefined) {
    const d = Math.hypot(e.location.x - q.location.x, e.location.y - q.location.y, e.location.z - q.location.z);
    if (d > q.maxDistance) return false;
  }
  return true;
};
const fakeDim = {
  getEntities: (q = {}) => mobs.filter((e) => e.isValid && matches(e, q)),
  getPlayers: () => players,
  spawnParticle: () => {},
  runCommand: () => ({ successCount: 1 }),
  getBlock: () => undefined,
  playSound: () => {},
  fillBlocks: () => 1,
};
world.getDimension = () => fakeDim;
world.getAllPlayers = () => players;

const { CONFIG } = await import("../packs/TierPVP_BP/scripts/config.js");
const arenas = await import("../packs/TierPVP_BP/scripts/arenas.js");
const AL = await import("../packs/TierPVP_BP/scripts/animallogic.js");
const KR = await import("../packs/TierPVP_BP/scripts/kitrules.js");
await import("../packs/TierPVP_BP/scripts/combat.js");
const { session } = await import("../packs/TierPVP_BP/scripts/state.js");
const { ANIMALS, animalById } = await import("../packs/TierPVP_BP/scripts/kits.js");

const ffa = arenas.FFA_ARENAS[0];
const C = ffa.center;
const at = (dx, dz = 0) => ({ x: C.x + dx + 0.5, y: C.y + 1, z: C.z + dz + 0.5 });
const safetyLoop = loops.find((l) => l.n === 40 && String(l.f).includes("ARENA_PROP"));
assert.ok(safetyLoop, "found the pet safety-net loop");

function tick(n = 1) {
  for (let i = 0; i < n; i++) {
    system.currentTick++;
    for (const t of timeouts.filter((x) => x.at <= system.currentTick)) {
      timeouts.splice(timeouts.indexOf(t), 1);
      t.f();
    }
  }
}
const fire = (bucket, name, ev) => {
  for (const f of subs[bucket][name] ?? []) f(ev);
  return ev;
};

let nextId = 1;
function fakeMob(typeId, loc) {
  const e = {
    id: `m${nextId++}`,
    typeId,
    location: { ...loc },
    isValid: true,
    tags: new Set(),
    props: {},
    nameTag: "",
    hp: 20,
    hurtBy: [],
    getDynamicProperty: (k) => e.props[k],
    setDynamicProperty: (k, v) => (e.props[k] = v),
    addTag: (t) => e.tags.add(t),
    hasTag: (t) => e.tags.has(t),
    addEffect() {},
    remove() {
      e.isValid = false;
    },
    applyDamage(n, o) {
      e.hp -= n;
      e.hurtBy.push(o.damagingEntity?.id);
      return true;
    },
    getComponent: (c) =>
      c === "minecraft:health"
        ? { get currentValue() { return e.hp; }, setCurrentValue: (v) => (e.hp = v) }
        : c === "minecraft:tameable"
          ? { tame: (p) => (e.tamedTo = p.id) }
          : c === "minecraft:projectile"
            ? { owner: e.shooter }
            : undefined,
  };
  mobs.push(e);
  return e;
}
function fakePlayer(id, loc) {
  const p = Object.create(Player.prototype);
  Object.assign(p, {
    id,
    name: id,
    isValid: true,
    location: { ...loc },
    gm: GameMode.Survival,
    msgs: [],
    getGameMode() {
      return this.gm;
    },
    sendMessage(t) {
      this.msgs.push(String(t));
    },
    dimension: fakeDim,
  });
  return p;
}
/** Owner fighting in FFA with the Animal kit and the given mob. */
function fighter(id, loc, animal = "zombie", mode = "ffa") {
  const p = fakePlayer(id, loc);
  const s = session(p);
  Object.assign(s, { mode, arenaId: ffa.id, kitId: "animal", animal, protectedUntil: 0 });
  return p;
}
/** Hatch an egg the way the engine does: itemUseOn note + entitySpawn. */
function hatch(owner, entityType, loc = owner.location, egg = `minecraft:${session(owner).animal}_spawn_egg`) {
  assert.equal(KR.spawnEggBlockReason(owner, egg), undefined, "egg allowed");
  KR.noteEggUse(owner, egg, loc);
  const m = fakeMob(entityType, { x: loc.x, y: loc.y + 1, z: loc.z });
  fire("after", "entitySpawn", { entity: m, cause: "Spawned" });
  return m;
}
const reset = () => {
  for (const p of players) KR.removePets(p.id);
  mobs = [];
  players = [];
  tick(1);
};

// ---- pure rules ---------------------------------------------------------------
test("A1 pure: every Animal egg maps to the entity it really spawns (zombie villager -> _v2)", () => {
  assert.deepEqual(AL.eggEntityTypes("minecraft:zombie_villager_spawn_egg"), ["minecraft:zombie_villager", "minecraft:zombie_villager_v2"]);
  for (const a of ANIMALS) {
    const types = AL.eggEntityTypes(`minecraft:${a.id}_spawn_egg`);
    assert.ok(types.includes(`minecraft:${a.id}`), a.id);
    for (const t of types) assert.equal(animalById(AL.animalIdOfEntity(t))?.id, a.id, `${t} names the right pet`);
  }
});

test("A2/A4 pure: closest pending egg wins; wrong type, too late or too far never match", () => {
  const pending = new Map([
    ["a", [{ types: ["minecraft:zombie"], tick: 100, loc: { x: 0, y: 0, z: 0 } }]],
    ["b", [{ types: ["minecraft:zombie"], tick: 100, loc: { x: 3, y: 0, z: 0 } }]],
  ]);
  assert.equal(AL.matchPending(pending, "minecraft:zombie", { x: 2.6, y: 1, z: 0 }, 101)?.ownerId, "b");
  assert.equal(AL.matchPending(pending, "minecraft:zombie", { x: 0.2, y: 1, z: 0 }, 101)?.ownerId, "a");
  assert.equal(AL.matchPending(pending, "minecraft:husk", { x: 0, y: 1, z: 0 }, 101), undefined);
  assert.equal(AL.matchPending(pending, "minecraft:zombie", { x: 0, y: 1, z: 0 }, 100 + AL.ADOPT_TICKS + 1), undefined);
  assert.equal(AL.matchPending(pending, "minecraft:zombie", { x: 20, y: 1, z: 0 }, 101), undefined);
});

test("A3 pure: hatching eggs count against the alive cap", () => {
  assert.equal(AL.capReached(2, 0, 3), false);
  assert.equal(AL.capReached(2, 1, 3), true);
  assert.equal(AL.capReached(3, 0, 3), true);
});

test("A5 pure: a pet's opponents are never its owner, other arenas, protected or other duels", () => {
  const owner = { id: "o", mode: "ffa", arenaId: "ffa1" };
  assert.equal(AL.isPetOpponent(owner, { id: "o", mode: "ffa", arenaId: "ffa1" }, 0), false);
  assert.equal(AL.isPetOpponent(owner, { id: "x", mode: "ffa", arenaId: "ffa1" }, 0), true);
  assert.equal(AL.isPetOpponent(owner, { id: "x", mode: "ffa", arenaId: "ffa2" }, 0), false);
  assert.equal(AL.isPetOpponent(owner, { id: "x", mode: "lobby" }, 0), false);
  assert.equal(AL.isPetOpponent(owner, { id: "x", mode: "ffa", arenaId: "ffa1", protectedUntil: 50 }, 10), false);
  assert.equal(AL.isPetOpponent(owner, { id: "x", mode: "ffa", arenaId: "ffa1", flashBusy: true }, 0), false);
  assert.equal(AL.isPetOpponent(owner, { id: "x", mode: "ffa", arenaId: "ffa1", spectator: true }, 0), false);
  const duelist = { id: "o", mode: "duel", arenaId: "d1", duelId: 4 };
  assert.equal(AL.isPetOpponent(duelist, { id: "x", mode: "duel", arenaId: "d1", duelId: 4 }, 0), true);
  assert.equal(AL.isPetOpponent(duelist, { id: "x", mode: "duel", arenaId: "d1", duelId: 5 }, 0), false);
  assert.equal(AL.isPetOpponent({ id: "o", mode: "practice", arenaId: "p1" }, { id: "x", mode: "practice", arenaId: "p1" }, 0), false);
  assert.equal(AL.pickTarget({ x: 0, y: 0, z: 0 }, [{ entity: "far", loc: { x: 10, y: 0, z: 0 } }, { entity: "near", loc: { x: 2, y: 0, z: 0 } }]), "near");
  assert.equal(AL.pickTarget({ x: 0, y: 0, z: 0 }, [{ entity: "out", loc: { x: 99, y: 0, z: 0 } }]), undefined);
});

// ---- runtime (simulated engine) -----------------------------------------------
test("A1 runtime: a zombie villager egg hatches a _v2 mob and it IS adopted (owner tag, name, never hurts its owner)", () => {
  reset();
  const o = fighter("Owner", at(0), "zombie_villager");
  players = [o];
  const m = hatch(o, "minecraft:zombie_villager_v2");
  assert.ok(m.tags.has("tpvp_pet"));
  assert.equal(KR.ownerIdOf(m), "Owner");
  assert.match(m.nameTag, /Owner's Zombie Villager/);
  assert.equal(KR.petCount("Owner"), 1);
  const ev = fire("before", "entityHurt", { hurtEntity: o, damage: 4, cancel: false, damageSource: { cause: "entityAttack", damagingEntity: m } });
  assert.equal(ev.cancel, true, "own pet can't hurt its owner");
});

test("A2 runtime: two eggs used back to back are both adopted", () => {
  reset();
  const o = fighter("Owner", at(0));
  players = [o];
  KR.noteEggUse(o, "minecraft:zombie_spawn_egg", at(0));
  KR.noteEggUse(o, "minecraft:zombie_spawn_egg", at(2));
  const a = fakeMob("minecraft:zombie", at(0));
  const b = fakeMob("minecraft:zombie", at(2));
  fire("after", "entitySpawn", { entity: a });
  fire("after", "entitySpawn", { entity: b });
  assert.equal(KR.ownerIdOf(a), "Owner");
  assert.equal(KR.ownerIdOf(b), "Owner");
  assert.equal(KR.petCount("Owner"), 2);
});

test("A3 runtime: the cap counts eggs still hatching (no 4th mob)", () => {
  reset();
  const o = fighter("Owner", at(0));
  players = [o];
  hatch(o, "minecraft:zombie");
  hatch(o, "minecraft:zombie");
  KR.noteEggUse(o, "minecraft:zombie_spawn_egg", at(1)); // third still hatching
  assert.match(KR.spawnEggBlockReason(o, "minecraft:zombie_spawn_egg") ?? "", /already have 3/);
  tick(AL.ADOPT_TICKS + 1); // that egg never produced a mob: the slot frees up again
  assert.equal(KR.spawnEggBlockReason(o, "minecraft:zombie_spawn_egg"), undefined);
});

test("bug 10 pure: a refill never hands out more eggs than the room left under the cap", () => {
  assert.equal(AL.eggRefill(2, 0, 0, 3), 2);
  assert.equal(AL.eggRefill(2, 1, 0, 3), 2);
  assert.equal(AL.eggRefill(2, 2, 0, 3), 1);
  assert.equal(AL.eggRefill(2, 1, 1, 3), 1);
  assert.equal(AL.eggRefill(2, 3, 0, 3), 0);
  assert.equal(AL.eggRefill(2, 5, 2, 3), 0, "never negative");
});

test("bug 10 runtime: a kill refill with pets out tops eggs up only to the cap (kitrules registers the budget)", async () => {
  reset();
  const KA = await import("../packs/TierPVP_BP/scripts/kitapply.js");
  const o = fighter("Owner", at(0));
  players = [o];
  assert.equal(KA._eggsFor(o), CONFIG.kits.animalEggs, "no pets: the full egg count");
  hatch(o, "minecraft:zombie");
  hatch(o, "minecraft:zombie");
  assert.equal(KA._eggsFor(o), CONFIG.kits.animalMaxAlive - 2);
  KR.noteEggUse(o, "minecraft:zombie_spawn_egg", at(1)); // third still hatching
  assert.equal(KA._eggsFor(o), 0, "2 alive + 1 hatching = cap: no eggs to stockpile");
  KR.removePets(o.id);
  tick(AL.ADOPT_TICKS + 1);
  assert.equal(KA._eggsFor(o), CONFIG.kits.animalEggs, "after death / cleanup: full again");
});

test("A4 runtime: two owners hatching the same mob side by side each get their own", () => {
  reset();
  const a = fighter("Ann", at(0));
  const b = fighter("Ben", at(3));
  players = [a, b];
  KR.noteEggUse(a, "minecraft:zombie_spawn_egg", at(0));
  KR.noteEggUse(b, "minecraft:zombie_spawn_egg", at(3));
  const mb = fakeMob("minecraft:zombie", at(3));
  const ma = fakeMob("minecraft:zombie", at(0));
  fire("after", "entitySpawn", { entity: mb }); // Ben's spawns first: Ann's egg must not steal it
  fire("after", "entitySpawn", { entity: ma });
  assert.equal(KR.ownerIdOf(mb), "Ben");
  assert.equal(KR.ownerIdOf(ma), "Ann");
});

test("A5 runtime: a new pet and a refused hit point the pet at a real opponent, never the owner or a protected player", () => {
  reset();
  const o = fighter("Owner", at(0));
  const enemy = fighter("Enemy", at(6), "wolf");
  session(enemy).kitId = "sword";
  const fresh = fighter("Fresh", at(2), "wolf");
  session(fresh).kitId = "sword";
  session(fresh).protectedUntil = system.currentTick + 10000; // spawn protection: off limits
  players = [o, enemy, fresh];
  const m = hatch(o, "minecraft:zombie");
  tick(3); // adoption redirect runs 2 ticks later
  assert.deepEqual(m.hurtBy, ["Enemy"], "provoked by the unprotected enemy");
  assert.equal(m.hp, 20, "provocation costs no health");
  // The pet swings at its owner anyway: refused, and redirected again.
  tick(AL.RETARGET_COOLDOWN);
  const ev = fire("before", "entityHurt", { hurtEntity: o, damage: 3, cancel: false, damageSource: { cause: "entityAttack", damagingEntity: m } });
  assert.equal(ev.cancel, true);
  tick(1);
  assert.deepEqual(m.hurtBy, ["Enemy", "Enemy"]);
  // Nobody valid around: nothing happens (no self-provocation).
  players = [o, fresh];
  tick(AL.RETARGET_COOLDOWN);
  assert.equal(KR.redirectPet(m), undefined);
  assert.equal(m.hurtBy.length, 2);
});

test("A5 runtime: in Practice a pet is pointed at the owner's own bot only", () => {
  reset();
  const o = fighter("Owner", at(0), "zombie", "practice");
  players = [o];
  const mine = fakeMob("tpvp:bot_sword", at(5));
  mine.addTag("tpvp_owner_Owner");
  const other = fakeMob("tpvp:bot_sword", at(1));
  other.addTag("tpvp_owner_Someone");
  const m = hatch(o, "minecraft:zombie");
  tick(3);
  assert.deepEqual(m.hurtBy, [mine.id]);
});

test("A6 runtime: the owner can't hit their own pet (a hurt mob turns on its attacker); enemies still can", () => {
  reset();
  const o = fighter("Owner", at(0));
  const enemy = fighter("Enemy", at(4), "wolf");
  players = [o, enemy];
  const m = hatch(o, "minecraft:zombie");
  assert.equal(fire("before", "entityHurt", { hurtEntity: m, damage: 7, cancel: false, damageSource: { cause: "entityAttack", damagingEntity: o } }).cancel, true);
  assert.equal(fire("before", "entityHurt", { hurtEntity: m, damage: 7, cancel: false, damageSource: { cause: "entityAttack", damagingEntity: enemy } }).cancel, false);
});

test("A7 runtime: a spawn egg used ON a mob (baby, no ownership, no cap) is refused; Creative builders outside fights may", () => {
  reset();
  const o = fighter("Owner", at(0));
  players = [o];
  const m = hatch(o, "minecraft:zombie");
  const ev = fire("before", "playerInteractWithEntity", { player: o, target: m, itemStack: { typeId: "minecraft:zombie_spawn_egg" }, cancel: false });
  assert.equal(ev.cancel, true);
  const builder = fakePlayer("Builder", { x: 0, y: 0, z: 0 });
  builder.gm = GameMode.Creative;
  assert.equal(fire("before", "playerInteractWithEntity", { player: builder, target: m, itemStack: { typeId: "minecraft:zombie_spawn_egg" }, cancel: false }).cancel, false);
  assert.equal(fire("before", "playerInteractWithEntity", { player: o, target: m, itemStack: { typeId: "minecraft:diamond_sword" }, cancel: false }).cancel, false);
});

test("A8 runtime: cleanup finds pets the in-memory list lost (/reload) and sweeps stray arena mobs, never lobby mobs", () => {
  reset();
  const o = fighter("Owner", at(0));
  players = [o];
  // A pet from before a /reload: tagged in the world, unknown to memory.
  const old = fakeMob("minecraft:zombie", at(1));
  old.addTag("tpvp_pet");
  old.props["tpvp:owner"] = "Owner";
  old.props["tpvp:arena"] = ffa.id;
  KR.removePets("Owner");
  assert.equal(old.isValid, false, "death/leave removes it too");
  // Stray mobs: a never-adopted zombie villager (V2.5 leak) + a jockey chicken.
  const stray = fakeMob("minecraft:zombie_villager_v2", at(2));
  const chicken = fakeMob("minecraft:chicken", at(3));
  const lobbyMob = fakeMob("minecraft:zombie", { x: CONFIG.world.lobbySpawn.x, y: CONFIG.world.lobbySpawn.y, z: CONFIG.world.lobbySpawn.z });
  const bot = fakeMob("tpvp:bot_sword", at(4));
  KR.noteEggUse(o, "minecraft:zombie_spawn_egg", at(9)); // Animal fight going on -> sweep runs
  tick(AL.ADOPT_TICKS + 1);
  safetyLoop.f();
  assert.equal(stray.isValid, false);
  assert.equal(chicken.isValid, false);
  assert.equal(lobbyMob.isValid, true, "outside the arenas: untouched");
  assert.equal(bot.isValid, true, "practice bots are never swept");
});

test("A8 runtime: a just-hatched mob is not swept before it is adopted; owner offline -> pets removed", () => {
  reset();
  const o = fighter("Owner", at(0));
  players = [o];
  KR.noteEggUse(o, "minecraft:zombie_spawn_egg", at(0));
  const m = fakeMob("minecraft:zombie", at(0)); // spawned, entitySpawn not delivered yet
  safetyLoop.f();
  assert.equal(m.isValid, true);
  fire("after", "entitySpawn", { entity: m });
  assert.equal(KR.ownerIdOf(m), "Owner");
  safetyLoop.f();
  assert.equal(m.isValid, true, "owner still fighting");
  players = [];
  safetyLoop.f();
  assert.equal(m.isValid, false, "owner gone");
});

test("A9 runtime: the owner's own witch can't debuff them; the same potion still works on enemies", () => {
  reset();
  const o = fighter("Owner", at(0), "witch");
  const enemy = fighter("Enemy", at(2), "wolf");
  players = [o, enemy];
  const w = hatch(o, "minecraft:witch");
  const potion = fakeMob("minecraft:splash_potion", at(1));
  potion.shooter = w;
  fire("after", "entitySpawn", { entity: potion });
  assert.equal(fire("before", "effectAdd", { entity: o, effectType: "slowness", duration: 200, cancel: false }).cancel, true);
  assert.equal(fire("before", "effectAdd", { entity: o, effectType: "speed", duration: 200, cancel: false }).cancel, false, "other effects untouched");
  assert.equal(fire("before", "effectAdd", { entity: enemy, effectType: "slowness", duration: 200, cancel: false }).cancel, false);
  // An enemy's potion on the owner is NOT blocked.
  KR.removePets("Owner");
  assert.equal(fire("before", "effectAdd", { entity: o, effectType: "slowness", duration: 200, cancel: false }).cancel, false);
});

test("death, /spawn, leave and duel end all reach removePets (arena-exit hook)", async () => {
  const fs = await import("node:fs");
  const read = (f) => fs.readFileSync(new URL(`../packs/TierPVP_BP/scripts/${f}`, import.meta.url), "utf8");
  assert.match(read("combat.js"), /fireArenaExit\(\{[^}]*reason: "death"/);
  assert.match(read("lobby.js"), /fireArenaExit\(\{[^}]*reason: "lobby"/); // duel end + practice end go through sendToLobby
  assert.match(read("main.js"), /fireArenaExit\(\{[^}]*reason: "leave"/);
  assert.match(read("ffa.js"), /fireArenaExit\(\{[^}]*reason: "switch"/);
  assert.match(read("kitrules.js"), /onArenaExit\([^)]*\)\s*=>\s*\{[\s\S]{0,200}removePets/);
});
