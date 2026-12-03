// V2.8 events: RED VS BLUE, AMERICAN SHENANIGANS, WAR, CHAOS, HUSS EM, RED
// LIGHT GREEN LIGHT, ZOMBIE APOCALYPSE and the admin-only ELO RAIN. Pure rules
// + the REAL events.js / events28.js / ffa.js against a SIMULATED engine (fake
// players, a Map as world storage). Not an in-game test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world, system, Player, ItemStack } from "@minecraft/server";

const handlers = {};
const capture = (scope) => new Proxy({}, { get: (_t, name) => ({ subscribe: (f) => ((handlers[`${scope}.${String(name)}`] ??= []).push(f), f), unsubscribe: () => {} }) });
world.beforeEvents = capture("before");
world.afterEvents = capture("after");
const store = new Map();
world.getDynamicPropertyIds = () => [...store.keys()];
world.getDynamicProperty = (k) => store.get(k);
world.setDynamicProperty = (k, v) => (v === undefined ? store.delete(k) : store.set(k, v));
world.sendMessage = () => {};
const loops = [];
system.runInterval = (f, n) => (loops.push({ f, n }), loops.length);
system.runTimeout = () => 0;
system.run = (f) => (f(), 0);
let tick = 5000;
Object.defineProperty(system, "currentTick", { get: () => tick, configurable: true });
let players = [];
world.getAllPlayers = () => players;
let ents = [];
let FLOOR = 140;
const fakeEntity = (typeId, loc) => {
  const e = { id: `e${Math.random()}`, typeId, location: loc, tags: new Set(), nameTag: "", isValid: true, addTag: (t) => e.tags.add(t), hasTag: (t) => e.tags.has(t), addEffect() {}, getComponent: () => undefined, teleport() {}, applyKnockback() {}, kill() {}, remove: () => (ents = ents.filter((x) => x !== e)) };
  return e;
};
world.getDimension = () => ({
  getEntities: (q) => ents.filter((e) => (!q?.type || e.typeId === q.type) && (!q?.tags || q.tags.every((t) => e.tags.has(t)))),
  spawnEntity: (type, loc) => {
    const e = fakeEntity(type, loc);
    ents.push(e);
    return e;
  },
  spawnParticle() {},
  runCommand: () => ({ successCount: 1 }),
  getPlayers: () => players,
  getBlock: (l) => ({ typeId: l.y <= FLOOR ? "minecraft:stone" : "minecraft:air" }),
  playSound() {},
  isChunkLoaded: () => true,
  fillBlocks() {},
  setBlockType() {},
});
/** @type {any} */ (world).structureManager = { delete() {}, createFromWorld() {}, place() {}, get: () => ({}) };
/** @type {any} */ (ItemStack.prototype).getComponent = () => undefined;
/** @type {any} */ (ItemStack.prototype).clone = function () {
  return Object.assign(Object.create(ItemStack.prototype), this);
};

const L = await import("../packs/TierPVP_BP/scripts/eventlogic.js");
const KITS_MOD = await import("../packs/TierPVP_BP/scripts/kits.js");
const { CONFIG } = await import("../packs/TierPVP_BP/scripts/config.js");
const { session } = await import("../packs/TierPVP_BP/scripts/state.js");
const { FFA_ARENAS } = await import("../packs/TierPVP_BP/scripts/arenas.js");
const KA = await import("../packs/TierPVP_BP/scripts/kitapply.js");
const data = await import("../packs/TierPVP_BP/scripts/data.js");
const EV = await import("../packs/TierPVP_BP/scripts/events.js");
const { onFfaDeath } = await import("../packs/TierPVP_BP/scripts/ffa.js");
const loop = loops.find((l) => String(l.f).includes("maxEventSeconds"))?.f;
assert.ok(loop, "found the event loop");
const beforeHurt = handlers["before.entityHurt"].find((f) => String(f).includes("k.beforeHurt"));
const afterHurt = handlers["after.entityHurt"].find((f) => String(f).includes("afterHurt"));
const entityDie = handlers["after.entityDie"].find((f) => String(f).includes("KINDS[e.kind].entityDie"));
assert.ok(beforeHurt && afterHurt && entityDie);
const E = CONFIG.events;
const arena = FFA_ARENAS[0];
arena.ready = true;
FLOOR = arena.floorY;

function fakePlayer(id, kitId = "sword") {
  const items = new Array(36).fill(undefined);
  const equip = {};
  const container = { size: 36, getItem: (i) => items[i], setItem: (i, it) => (items[i] = it), clearAll: () => items.fill(undefined), addItem: (it) => (items[items.indexOf(undefined)] = it) };
  const p = Object.create(Player.prototype);
  Object.assign(p, {
    id,
    name: id,
    nameTag: id,
    isValid: true,
    typeId: "minecraft:player",
    location: { x: arena.center.x, y: arena.floorY + 1, z: arena.center.z },
    items,
    equip,
    effects: {},
    removed: [],
    killed: 0,
    knock: 0,
    msgs: [],
    titles: [],
    subs: [],
    getComponent: (c) =>
      c === "minecraft:inventory" ? { container } : c === "minecraft:equippable" ? { setEquipment: (s, it) => (equip[s] = it), getEquipment: (s) => equip[s] } : c === "minecraft:health" ? { resetToMaxValue() {}, setCurrentValue() {}, currentValue: 20, effectiveMax: 20 } : undefined,
    getEffects: () => [],
    getEffect: (id) => p.effects[id],
    removeEffect: (id) => (p.removed.push(id), delete p.effects[id]),
    addEffect: (id, d, o) => (p.effects[id] = { d, amp: o?.amplifier ?? 0 }),
    extinguishFire() {},
    getGameMode: () => "Survival",
    setGameMode() {},
    hasTag: () => false,
    addTag() {},
    removeTag() {},
    runCommand: () => ({ successCount: 1 }),
    sendMessage(t) {
      this.msgs.push(String(t));
    },
    playSound() {},
    camera: { fade() {}, clear() {} },
    onScreenDisplay: { setActionBar() {}, setTitle: (t, o) => (p.titles.push(String(t)), p.subs.push(String(o?.subtitle ?? ""))), updateSubtitle() {} },
    teleport: (loc) => (p.location = { ...loc }),
    getViewDirection: () => ({ x: 0, y: 0, z: 1 }),
    applyKnockback: () => p.knock++,
    applyDamage: () => p.killed++,
    kill: () => p.killed++,
    getDynamicProperty: () => undefined,
    setDynamicProperty() {},
  });
  const s = session(p);
  s.mode = "ffa";
  s.arenaId = arena.id;
  s.kitId = kitId;
  KA.applyKit(p, kitId, { mode: "ffa" });
  const pr = data.profileOf(p);
  pr.elo = 1200;
  pr.peak = 1200;
  pr.placed = true;
  data.save(pr);
  return p;
}
function run(ticks) {
  for (let i = 0; i < ticks; i += 2) {
    tick += 2;
    loop();
  }
}
const elo = (p) => data.profileOf(p).elo;
function start(kind, opts) {
  if (EV.eventStatus().state !== "idle") EV.stopEvent();
  assert.equal(EV.forceEvent(kind, arena.id, opts), undefined, `${kind} announced`);
  run(E.warningSeconds * 20 + 4);
  assert.equal(EV.eventStatus().state, "running", `${kind} running`);
  assert.equal(EV.eventStatus().kind, kind);
}
function finish() {
  run(20 * 200);
  assert.notEqual(EV.eventStatus().state, "running");
  EV.stopEvent();
}
const hurt = (victim, attacker, cause = "entityAttack") => {
  const ev = { hurtEntity: victim, damageSource: { cause, damagingEntity: attacker }, cancel: false };
  beforeHurt(ev);
  return ev.cancel;
};

// ---- pure rules -------------------------------------------------------------------
test("rules: balanced snake-draft teams, friendly fire check, late joiners to the smaller side, winner", () => {
  const ps = [1500, 1400, 1300, 1200, 1100, 1000].map((e, i) => ({ id: `p${i}`, elo: e }));
  const t = L.splitTeams(ps);
  assert.deepEqual(t, { red: ["p0", "p3", "p4"], blue: ["p1", "p2", "p5"] });
  const sum = (ids) => ids.reduce((n, id) => n + ps.find((p) => p.id === id).elo, 0);
  assert.ok(Math.abs(sum(t.red) - sum(t.blue)) <= 100, "equal strength");
  assert.ok(L.sameTeam(t, "p0", "p3") && !L.sameTeam(t, "p0", "p1") && !L.sameTeam(t, "p0", "zz"));
  assert.equal(L.smallerTeam({ red: ["a", "b"], blue: ["c"] }), "blue");
  assert.equal(L.teamWinner({ red: 3, blue: 3 }), undefined);
  assert.equal(L.teamWinner({ red: 1, blue: 3 }), "blue");
});

test("rules: RLGL phases alternate inside the ranges, movement tolerance; HUSS passes; ELO RAIN never exceeds the pool", () => {
  let s = 1;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const ph = L.rlglPhases(r, 900, E.rlgl);
  assert.equal(ph[0].light, "green");
  for (let i = 1; i < ph.length; i++) {
    assert.notEqual(ph[i].light, ph[i - 1].light);
    const len = ph[i].at - ph[i - 1].at;
    const [lo, hi] = ph[i - 1].light === "green" ? [E.rlgl.greenMin, E.rlgl.greenMax] : [E.rlgl.redMin, E.rlgl.redMax];
    assert.ok(len >= lo && len <= hi);
  }
  assert.equal(L.lightAt(ph, 0).light, "green");
  assert.ok(!L.rlglMoved({ x: 0, y: 0, z: 0 }, { x: 0.2, y: 3, z: 0.2 }, 0.4), "jumping / tiny drift is fine");
  assert.ok(L.rlglMoved({ x: 0, y: 0, z: 0 }, { x: 0.5, y: 0, z: 0 }, 0.4));
  assert.ok(L.hussPasses("h", "v", "h", 0, 100, 20));
  assert.ok(!L.hussPasses("h", "v", "x", 0, 100, 20), "only the holder passes it");
  assert.ok(!L.hussPasses("h", "v", "h", 90, 100, 20), "cooldown");
  for (const [pool, n] of [[100, 20], [7, 20], [505, 20], [0, 5], [33, 4]]) {
    const d = L.rainDrops(pool, n);
    assert.equal(d.reduce((a, b) => a + b, 0), Math.max(0, pool), `${pool}/${n}`);
    assert.ok(d.length <= n && d.every((x) => x >= 1));
  }
  assert.equal(L.clampPool(99999, E.elo_rain), E.elo_rain.maxPool);
  assert.equal(L.clampPool("abc", E.elo_rain), E.elo_rain.pool);
  assert.equal(L.zombieWave(14, 16, 4), 2);
  assert.equal(L.zombieWave(20, 16, 4), 0);
  // deaths caused by the events themselves are unrated
  for (const f of ["rlgl", "huss"]) assert.equal(L.resolveKill({ kind: f, deathFlags: { v: f } }, "v", "k", E).unrated, true);
  assert.equal(L.resolveKill({ kind: "zombies", deathFlags: {} }, "v", undefined, E).unrated, true);
  assert.equal(L.resolveKill({ kind: "american", deathFlags: {} }, "v", "k", E).winnerScale, E.american.killScale);
  assert.equal(L.resolveKill({ kind: "red_blue", deathFlags: {} }, "v", "k", E), undefined, "team kills are normal rated kills");
});

// ---- simulated runs -------------------------------------------------------------------
test("simulated RED VS BLUE: teams tagged, no friendly fire, kills scored, winners paid once, no conflicts", () => {
  const ps = ["A1", "A2", "A3", "A4"].map((n) => fakePlayer(n));
  players = ps;
  start("red_blue");
  assert.match(EV.forceEvent("chaos", arena.id) ?? "", /already running/, "one event at a time");
  // the first player's teammates are protected, enemies are not
  const mates = ps.filter((p) => p !== ps[0] && hurt(p, ps[0]));
  const foes = ps.filter((p) => p !== ps[0] && !hurt(p, ps[0]));
  assert.equal(mates.length, 1, "one teammate (friendly fire off)");
  assert.equal(foes.length, 2);
  const before = Object.fromEntries(ps.map((p) => [p.id, elo(p)]));
  onFfaDeath(foes[0], ps[0]); // red-side kill
  const afterKill = elo(ps[0]);
  assert.ok(afterKill > before[ps[0].id], "a team kill is a normal rated kill");
  run(E.red_blue.seconds * 20 + 10);
  assert.notEqual(EV.eventStatus().state, "running");
  assert.equal(elo(ps[0]), afterKill + E.red_blue.winReward, "winner +3");
  assert.equal(elo(mates[0]), before[mates[0].id] + E.red_blue.winReward);
  assert.ok(elo(foes[1]) === before[foes[1].id], "losers get nothing");
  run(400);
  assert.equal(elo(ps[0]), afterKill + E.red_blue.winReward, "paid once");
  assert.equal(world.getDynamicProperty("tpvp:event"), undefined, "nothing persisted after the end");
});

test("simulated WAR: killing the enemy General ends it at once; winners + slayer bonus; General effects removed", () => {
  const ps = ["W1", "W2", "W3", "W4"].map((n) => fakePlayer(n));
  players = ps;
  start("war");
  const generals = ps.filter((p) => p.effects.strength && p.effects.resistance);
  assert.equal(generals.length, 2, "one General per army");
  const [g1, g2] = generals;
  const slayer = ps.find((p) => p !== g2 && !hurt(g2, p) && p !== g1) ?? g1; // someone on g1's side... or g1
  const before = Object.fromEntries(ps.map((p) => [p.id, elo(p)]));
  onFfaDeath(g2, slayer);
  assert.notEqual(EV.eventStatus().state, "running", "the war is over");
  const gain = elo(slayer) - before[slayer.id];
  assert.ok(gain >= E.war.winReward + E.war.generalBonus, `slayer got kill + win + bonus (${gain})`);
  assert.ok(g2.removed.includes("strength") && g1.removed.includes("strength"), "General buffs removed");
});

test("simulated RED LIGHT GREEN LIGHT: PvP off, moving on red = out (unrated), survivors paid", () => {
  const ps = ["R1", "R2", "R3"].map((n) => fakePlayer(n));
  players = ps;
  const eloBefore = Object.fromEntries(ps.map((p) => [p.id, elo(p)]));
  start("rlgl");
  assert.equal(hurt(ps[0], ps[1]), true, "PvP cancelled");
  // run until a red light is anchored
  let guard = 0;
  while (!ps[0].titles.includes("§c§lRED LIGHT") && guard++ < 400) run(2);
  assert.ok(guard < 400, "a red light came");
  run(E.rlgl.graceTicks + 4);
  ps[1].location = { ...ps[1].location, x: ps[1].location.x + 3 };
  run(4);
  assert.equal(ps[1].killed, 1, "R2 moved on red -> eliminated");
  onFfaDeath(ps[1], undefined);
  assert.equal(elo(ps[1]), eloBefore.R2, "no Elo lost");
  run(E.rlgl.seconds * 20);
  assert.notEqual(EV.eventStatus().state, "running");
  assert.equal(elo(ps[0]), eloBefore.R1 + E.rlgl.surviveReward, "survivor paid");
  assert.equal(elo(ps[1]), eloBefore.R2, "the eliminated player is not");
});

test("simulated HUSS EM: a hit from the holder passes it; the last holder is blown up before the end (no Elo lost); survivors paid", () => {
  const ps = ["H1", "H2", "H3"].map((n) => fakePlayer(n));
  players = ps;
  const before = Object.fromEntries(ps.map((p) => [p.id, elo(p)]));
  start("huss");
  // whoever holds it: everyone hits H2 - only the real holder's hit passes it on
  run(30);
  for (const a of ps) if (a !== ps[1]) afterHurt({ hurtEntity: ps[1], damageSource: { damagingEntity: a }, damage: 1 });
  run(E.huss.seconds * 20 + 10);
  const blown = ps.filter((p) => p.killed > 0);
  assert.equal(blown.length, 1, "exactly one player blown up");
  onFfaDeath(blown[0], undefined);
  assert.equal(elo(blown[0]), before[blown[0].id], "no Elo lost");
  for (const p of ps.filter((x) => x !== blown[0])) assert.equal(elo(p), before[p.id] + E.huss.surviveReward, `${p.name} survived`);
});

test("simulated ZOMBIE APOCALYPSE: waves (capped), tagged + removed at the end, top slayer paid, zombie deaths unrated", () => {
  ents = [];
  const ps = ["Z1", "Z2"].map((n) => fakePlayer(n));
  players = ps;
  const before = Object.fromEntries(ps.map((p) => [p.id, elo(p)]));
  start("zombies");
  const zs = () => ents.filter((e) => e.typeId === "minecraft:zombie" && e.hasTag("tpvp_event"));
  assert.equal(zs().length, E.zombies.perWave, "first wave");
  run(E.zombies.everyTicks + 4);
  assert.equal(zs().length, E.zombies.perWave * 2, "second wave");
  run(E.zombies.everyTicks * 4);
  assert.equal(EV.eventStatus().state, "running");
  assert.equal(zs().length, E.zombies.cap, "capped");
  entityDie({ deadEntity: zs()[0], damageSource: { damagingEntity: ps[0] } });
  entityDie({ deadEntity: zs()[1], damageSource: { damagingEntity: ps[0] } });
  entityDie({ deadEntity: zs()[2], damageSource: { damagingEntity: ps[1] } });
  onFfaDeath(ps[1], undefined); // killed by a zombie
  assert.equal(elo(ps[1]), before.Z2, "zombie death: no Elo lost");
  run(E.zombies.seconds * 20);
  assert.notEqual(EV.eventStatus().state, "running");
  assert.equal(zs().length, 0, "every event zombie removed");
  assert.equal(elo(ps[0]), before.Z1 + E.zombies.topReward, "top slayer");
  assert.equal(elo(ps[1]), before.Z2);
});

test("simulated AMERICAN SHENANIGANS: event items + effects are gone afterwards (kit effects kept)", async () => {
  const ps = ["C1", "C2"].map((n) => fakePlayer(n));
  players = ps;
  start("american");
  for (const p of ps) {
    assert.ok(p.effects.jump_boost && p.effects.speed);
    assert.ok(p.items.some((it) => it?.typeId === "minecraft:feather"), "Eagle Dash given");
  }
  const handler = handlers["before.itemUse"].find((f) => String(f).includes("isEventItem"));
  const feather = ps[0].items.find((it) => it?.typeId === "minecraft:feather");
  ps[0].knock = 0;
  handler({ itemStack: feather, source: ps[0], cancel: false });
  handler({ itemStack: feather, source: ps[0], cancel: false });
  assert.equal(ps[0].knock, 1, "dash + cooldown");
  run(E.american.seconds * 20 + 10);
  assert.notEqual(EV.eventStatus().state, "running");
  for (const p of ps) {
    assert.ok(!p.items.some((it) => it?.typeId === "minecraft:feather"), "event item stripped");
    assert.ok(p.removed.includes("jump_boost") && p.removed.includes("speed"));
  }
  // A kit with permanent Speed keeps it after the event strips its buffs.
  const speedKit = (await import("../packs/TierPVP_BP/scripts/kits.js")).KIT_IDS.find((k) => KITS_MOD.fightKit(k)?.rules?.ffa && KITS_MOD.fightKit(k)?.effects?.some((e) => e.id === "speed"));
  assert.ok(speedKit, "there is an FFA kit with permanent Speed");
  const sp = fakePlayer("Speedy", speedKit);
  players = [...ps, sp];
  start("american");
  run(E.american.seconds * 20 + 10);
  assert.ok(sp.removed.includes("speed"), "event Speed stripped");
  assert.equal(sp.effects.speed?.d, KITS_MOD.fightKit(speedKit).effects.find((e) => e.id === "speed").dur, "the kit's own Speed is back");
});

test("simulated ELO RAIN (admin pool): drops land, the first player there collects, never more than the pool, RAINING ELO title", () => {
  const ps = ["E1", "E2"].map((n) => fakePlayer(n));
  players = ps;
  const before = Object.fromEntries(ps.map((p) => [p.id, elo(p)]));
  assert.equal(L.pickKind({ ...E.weights }, Math.random, undefined) === "elo_rain", false);
  start("elo_rain", { pool: 50 });
  // E1 sweeps the arena on a grid (the drops are particle markers; we can't "see" them here).
  for (let i = 0; i < E.elo_rain.seconds * 10; i++) {
    run(2);
    // find a drop: the event announces drops with a sound at the drop - we just sweep E1 over the arena grid
    const r = arena.radius * 0.75;
    const k = i % 64;
    ps[0].location = { x: arena.center.x - r + (k % 8) * (r / 4), y: arena.floorY + 1, z: arena.center.z - r + Math.floor(k / 8) * (r / 4) };
  }
  run(200);
  assert.notEqual(EV.eventStatus().state, "running");
  const total = elo(ps[0]) - before.E1 + (elo(ps[1]) - before.E2);
  assert.ok(total > 0, `some Elo collected (${total})`);
  assert.ok(total <= 50, `never more than the pool (${total})`);
  const top = elo(ps[0]) - before.E1 >= elo(ps[1]) - before.E2 ? ps[0] : ps[1];
  assert.ok(data.profileOf(top).cos?.titles?.includes("raining_elo") || JSON.stringify(data.profileOf(top)).includes("raining_elo"), "RAINING ELO title");
});

test("admin: ELO RAIN asks for the pool (slider, clamped) and starts with it; non-admins can't; FLOOR IS LAVA refused on Ocean Island", async () => {
  if (EV.eventStatus().state === "running" || EV.eventStatus().state === "warning") EV.stopEvent();
  const { eventsMenu } = await import("../packs/TierPVP_BP/scripts/admin.js");
  const admin = fakePlayer("MADHUP"); // the configured admin name
  const ps = [admin, fakePlayer("Rain2")];
  players = ps;
  const idx = L.EVENT_KINDS.indexOf("elo_rain") + 2;
  globalThis.__forms = [];
  globalThis.__formAnswers = [idx, [9999]];
  await eventsMenu(admin);
  const modal = globalThis.__forms.at(-1);
  assert.equal(modal.controls?.[0]?.[0], "slider", "a pool slider is shown");
  assert.equal(EV.eventStatus().state, "warning");
  assert.equal(EV.eventStatus().kind, "elo_rain");
  assert.ok(admin.msgs.some((m) => m.includes(`${E.elo_rain.maxPool} Elo`)), "pool clamped to the max");
  EV.stopEvent();
  // a non-admin gets nothing
  const pleb = fakePlayer("Pleb");
  pleb.playerPermissionLevel = 4; // operators don't get /admin by default either
  globalThis.__formAnswers = [idx, [100]];
  await eventsMenu(pleb);
  assert.notEqual(EV.eventStatus().state, "warning");
  globalThis.__formAnswers = [];
  assert.deepEqual(L.ADMIN_ONLY_EVENTS, ["elo_rain"]);
  const ocean = FFA_ARENAS.find((a) => a.mapId === "ocean");
  ocean.ready = true;
  assert.match(EV.forceEvent("lava", ocean.id) ?? "", /opts out/);
});

test("regression: every event kind back to back (admin stop AND natural end): one at a time, no leftover tag lines / event items / state, no Elo from an admin stop", async () => {
  const { tagLineOf } = await import("../packs/TierPVP_BP/scripts/eventhooks.js");
  const { EVENT_LORE } = EV;
  ents = [];
  const ps = ["Q1", "Q2", "Q3", "Q4"].map((n) => fakePlayer(n));
  players = ps;
  const lore = (it) => {
    try {
      return it.getLore?.() ?? it.lore ?? [];
    } catch {
      return [];
    }
  };
  const leftovers = (p) => [...p.items, ...Object.values(p.equip)].filter((it) => it && lore(it).includes(EVENT_LORE)).map((it) => it.typeId);
  for (const mode of ["admin", "time"]) {
    for (const kind of L.EVENT_KINDS) {
      for (const p of ps) {
        session(p).mode = "ffa";
        session(p).arenaId = arena.id;
        p.killed = 0;
      }
      const elo0 = ps.map(elo);
      start(kind, kind === "elo_rain" ? { pool: 20 } : undefined);
      run(60);
      if (mode === "admin") {
        assert.equal(EV.stopEvent(), true, `${kind}: admin stop`);
        assert.deepEqual(ps.map(elo), elo0, `${kind}: an admin stop pays nobody`);
      } else run(20 * (kind === "chaos" ? 600 : 200)); // V2.9.1: CHAOS runs every event (minutes)
      assert.notEqual(EV.eventStatus().state, "running", `${kind} (${mode}) ended`);
      for (const p of ps) {
        assert.equal(tagLineOf(p.id), undefined, `${kind} (${mode}): ${p.name} tag line cleared`);
        assert.deepEqual(leftovers(p), [], `${kind} (${mode}): ${p.name} has no event items`);
        assert.equal(session(p).eventKitId, undefined, `${kind} (${mode}): no loan kit`);
      }
      assert.equal(ents.filter((e) => e.hasTag("tpvp_event")).length, 0, `${kind} (${mode}): event mobs removed`);
      const st = world.getDynamicProperty("tpvp:event") ?? [...store.keys()].filter((k) => /event_state|evstate/.test(k)).map((k) => store.get(k))[0];
      assert.ok(st === undefined || !/"mobs":true|"bunker"|"lava"/.test(String(st)), `${kind} (${mode}): no cleanup left pending (${st})`);
    }
  }
});

test("regression: a WAR General who logs out is replaced (buff moves); the last one of an army leaving ends it for the other side; rejoin is a fresh late joiner", async () => {
  const { fireArenaExit } = await import("../packs/TierPVP_BP/scripts/hooks.js");
  const ps = ["G1", "G2", "G3", "G4"].map((n) => fakePlayer(n));
  players = ps;
  start("war");
  const g = ps.find((p) => p.effects.strength);
  const mate = ps.find((p) => p !== g && hurt(p, g)); // friendly fire is blocked -> same army
  assert.ok(mate, "the General has a teammate");
  // logout (main.js playerLeave -> fireArenaExit "leave")
  players = ps.filter((p) => p !== g);
  session(g).mode = "lobby";
  session(g).arenaId = undefined;
  fireArenaExit({ playerId: g.id, playerName: g.name, arenaId: arena.id, kitId: "sword", reason: "leave" });
  assert.equal(EV.eventStatus().state, "running", "the war goes on");
  assert.ok(mate.effects.strength && mate.effects.resistance, "the teammate is the new General");
  // the new General leaves too: that army is empty -> the other army wins
  const before = Object.fromEntries(ps.map((p) => [p.id, elo(p)]));
  players = players.filter((p) => p !== mate);
  session(mate).mode = "lobby";
  session(mate).arenaId = undefined;
  fireArenaExit({ playerId: mate.id, playerName: mate.name, arenaId: arena.id, kitId: "sword", reason: "leave" });
  assert.notEqual(EV.eventStatus().state, "running", "army empty -> over");
  for (const p of players) assert.equal(elo(p), before[p.id] + E.war.winReward, `${p.name} (winning army, still there) paid`);
  assert.equal(elo(g), before[g.id], "left: not paid");
  assert.equal(elo(mate), before[mate.id]);
});

test("regression: the HUSS holder logging out passes it on (nobody is blown up for someone else's logout)", async () => {
  const { fireArenaExit } = await import("../packs/TierPVP_BP/scripts/hooks.js");
  const ps = ["P1", "P2", "P3"].map((n) => fakePlayer(n));
  players = ps;
  start("huss");
  const leaver = ps.find((p) => p.subs.some((t) => t.includes("You have it")));
  assert.ok(leaver, "found the holder");
  players = ps.slice(1);
  session(leaver).mode = "lobby";
  session(leaver).arenaId = undefined;
  fireArenaExit({ playerId: leaver.id, playerName: leaver.name, arenaId: arena.id, kitId: "sword", reason: "leave" });
  run(E.huss.seconds * 20 + 10);
  assert.equal(leaver.killed, 0, "the leaver is not blown up");
  assert.equal(players.filter((p) => p.killed > 0).length, 1, "exactly one remaining holder blown up");
});

test("regression: all kits (25 from V2.7.1 + V2.8 additions) still apply in every mode they allow, with gear, and are unaffected by events", () => {
  if (EV.eventStatus().state === "running" || EV.eventStatus().state === "warning") EV.stopEvent();
  assert.ok(KITS_MOD.KIT_IDS.length >= 27, `kit count ${KITS_MOD.KIT_IDS.length}`);
  const p = fakePlayer("KitTester");
  players = [p];
  for (const id of KITS_MOD.KIT_IDS) {
    const kit = KITS_MOD.fightKit(id);
    assert.ok(kit, `${id} resolves`);
    for (const mode of ["ffa", "duel", "practice"]) {
      if (mode === "ffa" && !kit.rules?.ffa) continue;
      assert.notEqual(KA.applyKit(p, id, { mode }), false, `${id} (${mode}) applies`);
      const gear = p.items.filter(Boolean).length + Object.values(p.equip).filter(Boolean).length;
      assert.ok(gear > 0 || (p.cmds?.length ?? 0) > 0 || id === "boxing", `${id} (${mode}) gives gear (${gear})`);
      assert.ok(!p.items.some((it) => it?.getLore?.().includes(EV.EVENT_LORE)), `${id}: no event item`);
    }
  }
});

// -----------------------------------------------------------------------------
//  V2.9.1 CHAOS = every event, coordinated (chaoslogic.js + chaos.js).
// -----------------------------------------------------------------------------
const CL = await import("../packs/TierPVP_BP/scripts/chaoslogic.js");

test("V2.9.1 CHAOS rules: every other kind exactly once, no recursion, no clashing pair, fits the watchdog; lava half height + 3 s hold; one kill rule", () => {
  const kinds = CL.chaosKinds();
  assert.deepEqual([...kinds].sort(), L.EVENT_KINDS.filter((k) => k !== "chaos" && !CL.CHAOS_EXCLUDED.includes(k)).sort(), "every registry event except CHAOS (and the V2.12 standalone DEATH NOTE), once");
  assert.ok(!kinds.includes("chaos"), "no recursive CHAOS");
  assert.deepEqual(CL.planProblems(CL.CHAOS_PHASES, L.EVENT_KINDS), []);
  assert.ok(CL.planProblems([{ id: "x", kinds: ["lava", "nuke"] }], ["lava", "nuke"]).length, "the checker catches a clash");
  assert.ok(CL.planProblems([{ id: "x", kinds: ["bounty", "huss"] }], ["bounty", "huss"]).some((p) => /name-tag/.test(p)));
  assert.ok(CL.planTicks(CL.chaosPlan([])) < E.maxEventSeconds * 20, "the whole run fits under the event watchdog");
  const plan = CL.chaosPlan(["lava"]);
  assert.ok(plan.find((p) => p.id === "inferno").skipped.includes("lava"), "a map opt-out is reported, not silently dropped");
  assert.equal(CL.CHAOS_RAIN_POOL, 5);
  // Lava: rises to half the normal height, holds 3 s, drains to 0.
  const peak = CL.chaosLavaPeak(E.lava.maxLayers);
  assert.equal(peak, Math.ceil(E.lava.maxLayers / 2));
  const c = { peak, ...CL.CHAOS_LAVA };
  let max = 0;
  let holdTicks = 0;
  let last;
  for (let t = 0; t <= CL.chaosLavaTicks(c) + 40; t += 2) {
    last = CL.chaosLavaLevel(t, c);
    max = Math.max(max, last.level);
    if (last.phase === "hold") holdTicks += 2;
  }
  assert.equal(max, peak);
  assert.equal(holdTicks, 60, "3 second hold");
  assert.ok(last.done && last.level === 0, "fully drained");
  // Kills: one rule only, scales never multiply; stats / refill switches are kept.
  const m = CL.mergeKill([
    { kind: "american", r: { winnerScale: 1.25 } },
    { kind: "murderer", r: { winnerScale: 0.4, note: "MURDERER" } },
    { kind: "elo_rain", r: undefined },
  ]);
  assert.equal(m.kind, "murderer");
  assert.equal(m.r.winnerScale, 0.4);
  const n = CL.mergeKill([
    { kind: "bounty", r: {} },
    { kind: "huss", r: { unrated: true, note: "HUSSED" } },
  ]);
  assert.ok(n.r.unrated);
  assert.ok(CL.mergeKill([{ kind: "og_netherite", r: { unrated: true, noStats: true } }]).r.noStats);
  assert.equal(CL.mergeKill([]).r, undefined);
});

test("V2.9.1 simulated CHAOS run: all 16 events start as phases, clashing events never overlap, ELO RAIN pool 5, lava half height then drained, everything cleaned up", async () => {
  const { tagLineOf } = await import("../packs/TierPVP_BP/scripts/eventhooks.js");
  ents = [];
  const ps = ["X1", "X2", "X3", "X4"].map((n) => fakePlayer(n));
  players = ps;
  for (const p of ps) {
    session(p).mode = "ffa";
    session(p).arenaId = arena.id;
  }
  const realDim = world.getDimension;
  const fills = [];
  world.getDimension = () => ({ ...realDim(), fillBlocks: (vol, type) => fills.push({ y: vol.a?.y, y2: vol.b?.y, type }) });
  try {
    start("chaos");
    const seen = new Set();
    let pool;
    let maxLayers = 0;
    let ticks = 0;
    const tagKinds = new Set(CL.TAG_LINE_KINDS);
    while (EV.eventStatus().state === "running" && ticks < 20 * 700) {
      tick += 2;
      ticks += 2;
      loop();
      const st = EV.eventStatus();
      if (st.state !== "running") break;
      const kids = st.chaos.kids.map((k) => k.kind);
      for (const k of kids) seen.add(k);
      assert.ok(kids.filter((k) => tagKinds.has(k)).length <= 1, `one name-tag event at a time (${kids})`);
      for (const [a, b] of CL.CONFLICTS) if (kids.includes(a)) assert.ok(b === "*" ? kids.length === 1 : !kids.includes(b), `${a} never with ${b}`);
      const rain = st.chaos.kids.find((k) => k.kind === "elo_rain");
      if (rain) pool = rain.pool;
      const lv = st.chaos.kids.find((k) => k.kind === "lava");
      if (lv) maxLayers = Math.max(maxLayers, lv.layers ?? 0);
    }
    assert.notEqual(EV.eventStatus().state, "running", "CHAOS ended by itself");
    assert.ok(ticks < E.maxEventSeconds * 20, `ended before the watchdog (${ticks / 20}s)`);
    assert.deepEqual([...seen].sort(), CL.chaosKinds().sort(), "every event ran");
    assert.equal(pool, CL.CHAOS_RAIN_POOL, "ELO RAIN pays 5 in total");
    assert.equal(maxLayers, CL.chaosLavaPeak(E.lava.maxLayers), "lava stopped at half height");
    const lavaFills = fills.filter((f) => f.type === "minecraft:lava");
    assert.equal(lavaFills.length, CL.chaosLavaPeak(E.lava.maxLayers), "one fill per layer");
    assert.ok(Math.max(...lavaFills.map((f) => f.y)) <= arena.floorY + CL.chaosLavaPeak(E.lava.maxLayers));
    assert.ok(fills.filter((f) => f.type === "minecraft:air").length >= CL.chaosLavaPeak(E.lava.maxLayers), "drained layer by layer");
    for (const p of ps) {
      assert.equal(tagLineOf(p.id), undefined);
      assert.equal(session(p).eventKitId, undefined, "OG kit returned");
      assert.ok(!p.items.some((it) => it?.nameTag && /Event|Bounty|HUSS|Eagle/.test(it.nameTag)), `${p.name}: no event items`);
    }
    assert.equal(ents.filter((e) => e.hasTag("tpvp_event")).length, 0, "no abandoned mobs");
    const st = world.getDynamicProperty("tpvp:event");
    assert.ok(st === undefined || !/"bunker"|"lava"|"mobs":true/.test(String(st)), `no pending cleanup (${st})`);
  } finally {
    world.getDimension = realDim;
  }
});

test("V2.9.1 simulated CHAOS: an admin stop in ANY phase ends every child, pays nobody, leaves nothing behind", async () => {
  const { tagLineOf } = await import("../packs/TierPVP_BP/scripts/eventhooks.js");
  ents = [];
  const ps = ["Y1", "Y2", "Y3"].map((n) => fakePlayer(n));
  players = ps;
  const phases = CL.chaosPlan([]).length; // the test arena (Colosseum) opts out of nothing
  for (let i = 1; i <= phases; i++) {
    for (const p of ps) {
      session(p).mode = "ffa";
      session(p).arenaId = arena.id;
    }
    start("chaos");
    let guard = 0;
    while (guard++ < 20000) {
      tick += 2;
      loop();
      const st = EV.eventStatus();
      if (st.state !== "running" || (st.chaos.phase === i && st.chaos.mode === "phase")) break;
    }
    const st = EV.eventStatus();
    assert.equal(st.chaos?.phase, i, `reached phase ${i}`);
    const elo0 = ps.map(elo);
    assert.equal(EV.stopEvent(), true);
    assert.deepEqual(ps.map(elo), elo0, `phase ${i}: an admin stop pays nobody`);
    assert.equal(EV.eventStatus().state === "running", false);
    for (const p of ps) {
      assert.equal(tagLineOf(p.id), undefined, `phase ${i}: tag line`);
      assert.equal(session(p).eventKitId, undefined, `phase ${i}: loan kit`);
    }
    assert.equal(ents.filter((e) => e.hasTag("tpvp_event")).length, 0, `phase ${i}: mobs`);
    const ps2 = world.getDynamicProperty("tpvp:event");
    assert.ok(ps2 === undefined || !/"bunker"|"lava"|"mobs":true/.test(String(ps2)), `phase ${i}: pending cleanup (${ps2})`);
  }
});

test("V2.9.1 simulated CHAOS kill: the kill rule goes through the live children once (AMERICAN 1.25x, not stacked with the Murderer)", async () => {
  const ps = ["K1", "K2", "K3"].map((n) => fakePlayer(n));
  players = ps;
  for (const p of ps) {
    session(p).mode = "ffa";
    session(p).arenaId = arena.id;
  }
  start("chaos");
  while (EV.eventStatus().chaos?.mode !== "phase") {
    tick += 2;
    loop();
  }
  assert.deepEqual(EV.eventStatus().chaos.kids.map((k) => k.kind).sort(), ["american", "elo_rain", "murderer"]);
  const hooks = await import("../packs/TierPVP_BP/scripts/eventhooks.js");
  // Whoever is not the murderer kills another non-murderer: AMERICAN's 1.25x only.
  const tagged = ps.find((p) => /MURDERER/.test(hooks.tagLineOf(p.id) ?? ""));
  const [a, b] = ps.filter((p) => p !== tagged);
  const r = hooks.eventKillRule(b, a);
  assert.equal(r.winnerScale, E.american.killScale);
  assert.ok(!r.unrated);
  if (tagged) {
    const m = hooks.eventKillRule(a, tagged);
    assert.equal(m.winnerScale, E.murderer.killScale, "the murderer's own scale, not x1.25 on top");
  }
  EV.stopEvent();
});

// -----------------------------------------------------------------------------
//  V2.12 DEATH NOTE event (eventlogic.js + events.js deathNoteEvent).
// -----------------------------------------------------------------------------
test("V2.12 DEATH NOTE event: one holder, one use, no self-target; holder kills 0.3x; every death -2; normal Elo after", async () => {
  if (EV.eventStatus().state !== "idle") EV.stopEvent();
  const settle = async () => {
    for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
  };
  const ps = ["DN1", "DN2", "DN3", "DN4"].map((n) => fakePlayer(n));
  players = ps;
  const back = (p) => {
    session(p).mode = "ffa";
    session(p).arenaId = arena.id;
  };
  const notes = (p) => p.items.filter((it) => it?.typeId === "minecraft:book");
  start("death_note");
  const holders = ps.filter((p) => notes(p).length);
  assert.equal(holders.length, 1, "exactly one note per event");
  const holder = holders[0];
  const [a, b, c] = ps.filter((p) => p !== holder);
  assert.ok(ps.every((p) => p.titles.some((t) => /DEATH NOTE/.test(t))), "everyone is told who holds it");
  // rated kill by a non-holder: the victim loses exactly 2, the killer gains normally
  let e = [elo(a), elo(b)];
  onFfaDeath(b, a);
  const normalGain = elo(a) - e[0];
  assert.equal(elo(b), e[1] - E.death_note.deathLoss, "a death costs exactly 2");
  assert.ok(normalGain > 0);
  back(b);
  // holder kill: 0.3x of a normal gain (same Elo pair situation), victim -2
  e = [elo(holder), elo(c)];
  onFfaDeath(c, holder);
  const holderGain = elo(holder) - e[0];
  assert.ok(holderGain > 0 && holderGain < normalGain, `holder gain ${holderGain} < normal ${normalGain}`);
  assert.ok(holderGain <= Math.ceil(normalGain * E.death_note.holderScale) + 1);
  assert.equal(elo(c), e[1] - E.death_note.deathLoss);
  back(c);
  // a death with no killer also costs 2 (exactly once)
  e = [elo(a)];
  onFfaDeath(a, undefined);
  assert.equal(elo(a), e[0] - E.death_note.deathLoss);
  back(a);
  // the note: pick a target (never the holder) -> confirm -> fixed damage, the note is gone
  const handler = handlers["before.itemUse"].find((f) => String(f).includes("isEventItem"));
  globalThis.__forms = [];
  globalThis.__formAnswers = [0, 0];
  handler({ itemStack: notes(holder)[0], source: holder, cancel: false });
  await settle();
  const listForm = globalThis.__forms[0];
  assert.ok(!listForm.buttons.some((t) => t.includes(holder.name)), "no self-target");
  const hit = [a, b, c].filter((p) => p.killed > 0);
  assert.equal(hit.length, 1, "one target hit, once");
  assert.equal(notes(holder).length, 0, "consumed");
  // a second use (e.g. a duplicated stack) is refused
  globalThis.__formAnswers = [0, 0];
  handler({ itemStack: { typeId: "minecraft:book", nameTag: "§0§lDEATH NOTE §r§7(event, one use)", getLore: () => [EV.EVENT_LORE] }, source: holder, cancel: false });
  await settle();
  assert.equal(hit[0].killed, 1, "never twice");
  assert.match(holder.msgs.at(-1), /already used/);
  globalThis.__formAnswers = [];
  // end: normal Elo again
  run(E.death_note.seconds * 20 + 10);
  assert.notEqual(EV.eventStatus().state, "running");
  e = [elo(b)];
  back(b);
  back(c);
  onFfaDeath(b, c);
  assert.notEqual(e[0] - elo(b), E.death_note.deathLoss, "the flat -2 only exists while the event runs");
  assert.ok(ps.every((p) => notes(p).length === 0), "no note survives the event");
});

test("V2.12 DEATH NOTE rules (pure): fair holder pick, use problems, kill rule", () => {
  const ps = [{ id: "a" }, { id: "b" }, { id: "c" }];
  for (let i = 0; i < 20; i++) assert.equal(L.pickNoteHolder(ps, ["a", "b"], Math.random).id, "c", "recent holders go last");
  assert.ok(L.pickNoteHolder(ps, ["a", "b", "c"], () => 0), "falls back to everyone");
  assert.equal(L.pickNoteHolder([], [], Math.random), undefined);
  const st = { kind: "death_note", special: "h", data: { used: false } };
  assert.equal(L.noteUseProblem(st, "h", "h", true), "You can't write your own name.");
  assert.match(L.noteUseProblem(st, "x", "a", true), /Only the note holder/);
  assert.match(L.noteUseProblem(st, "h", "a", false), /not in the arena/);
  assert.equal(L.noteUseProblem(st, "h", "a", true), "");
  st.data.used = true;
  assert.match(L.noteUseProblem(st, "h", "a", true), /already used/);
  assert.deepEqual(L.resolveKill(st, "v", "h", E), { winnerScale: 0.3, loserFixed: 2, note: "§0DEATH NOTE 0.3x" });
  assert.equal(L.resolveKill(st, "v", "k", E).loserFixed, 2);
  assert.deepEqual(L.resolveKill(st, "v", undefined, E), { unrated: true, flatLoss: 2, note: "§0DEATH NOTE -2" });
  assert.equal(E.weights.death_note > 0, true, "in the random rotation");
});
