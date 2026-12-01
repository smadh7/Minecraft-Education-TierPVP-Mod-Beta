// =============================================================================
//  Persistence harness: a permissive stand-in for @minecraft/* (like
//  stubs/mock-any.mjs) whose WORLD DYNAMIC PROPERTIES are real and persist
//  across processes (= world reloads) in a JSON file, and whose events and
//  timers can be driven. Used by tests/persistence.test.mjs to load the
//  COMPLETE add-on (main.js) of any release against the same "world".
//
//  Env:
//    TPVP_WORLD   path of the JSON store (read on import, written by save()).
// =============================================================================
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const H = (globalThis.__harness ??= {
  store: new Map(),
  handlers: {},
  timers: [],
  tick: 0,
  players: [],
  log: [],
  writes: 0,
  failReads: false,
  failWrites: false,
});
const file = process.env.TPVP_WORLD;
if (file && existsSync(file)) {
  const raw = JSON.parse(readFileSync(file, "utf8"));
  H.store = new Map(Object.entries(raw));
}
export function saveWorld() {
  if (file) writeFileSync(file, JSON.stringify(Object.fromEntries(H.store), null, 1));
}

// Console capture (tests read the add-on's own log lines).
for (const k of ["log", "warn", "error"]) {
  const orig = console[k].bind(console);
  console[k] = (...a) => {
    H.log.push(`[${k}] ${a.join(" ")}`);
    if (process.env.TPVP_ECHO) orig(...a);
  };
}

const MAX_STRING = 32767;
const dyn = {
  getDynamicProperty(k) {
    if (H.failReads || H.failKeys?.some((p) => k.startsWith(p))) throw new Error("simulated read failure");
    return H.store.get(k);
  },
  setDynamicProperty(k, v) {
    if (H.failWrites) throw new Error("simulated write failure");
    if (H.profile) H.calls.set("world.setDynamicProperty", (H.calls.get("world.setDynamicProperty") ?? 0) + 1);
    if (typeof v === "string" && v.length > MAX_STRING) throw new Error(`dynamic property ${k} too long (${v.length})`);
    H.writes++;
    if (v === undefined) H.store.delete(k);
    else H.store.set(k, v);
  },
  getDynamicPropertyIds() {
    if (H.failReads) throw new Error("simulated read failure");
    return [...H.store.keys()];
  },
  getDynamicPropertyTotalByteCount() {
    let n = 0;
    for (const [k, v] of H.store) n += k.length + String(v).length;
    return n;
  },
  clearDynamicProperties() {
    throw new Error("harness: clearDynamicProperties is never allowed");
  },
};

// Optional profiling (tools/profile.mjs): API call counts + time per timer.
H.calls ??= new Map();
H.timerStats ??= new Map();
H.callSites ??= new Map();
function siteOf() {
  const line = (new Error().stack ?? "").split("\n").find((l) => l.includes("/scripts/"));
  const m = line?.match(/scripts\/([^:]+:\d+)/);
  return m ? m[1] : "?";
}
function schedule(cb, delay, every) {
  const t = { id: H.timers.length + 1, cb, at: H.tick + Math.max(1, delay | 0), every, site: every ? siteOf() : "" };
  H.timers.push(t);
  return t.id;
}
const sys = {
  runTimeout: (cb, d = 1) => schedule(cb, d, 0),
  runInterval: (cb, d = 1) => schedule(cb, d, Math.max(1, d | 0)),
  run: (cb) => schedule(cb, 1, 0),
  runJob: () => 0,
  clearRun: (id) => {
    const t = H.timers.find((x) => x.id === id);
    if (t) t.dead = true;
  },
  get currentTick() {
    return H.tick;
  },
};

/** Advance the world by n ticks (timers fire in order; errors are logged, like the engine). */
export function advance(n) {
  for (let i = 0; i < n; i++) {
    H.tick++;
    for (const t of [...H.timers]) {
      if (t.dead || t.at !== H.tick) continue;
      if (t.every) t.at += t.every;
      else t.dead = true;
      const t0 = H.profile ? performance.now() : 0;
      try {
        t.cb();
      } catch (e) {
        H.log.push(`[timer-error] ${e?.stack ?? e}`);
      }
      if (H.profile && t.every) {
        const st = H.timerStats.get(t.site) ?? { runs: 0, ms: 0, every: t.every };
        st.runs++;
        st.ms += performance.now() - t0;
        H.timerStats.set(t.site, st);
      }
    }
  }
}

/** Fire an event to every subscriber of `path` (e.g. "world.afterEvents.playerSpawn"). */
export function fire(path, ev) {
  for (const cb of H.handlers[path] ?? []) {
    try {
      cb(ev);
    } catch (e) {
      H.log.push(`[event-error] ${path}: ${e?.stack ?? e}`);
    }
  }
}

function mock(path) {
  const fn = function () {};
  return new Proxy(fn, {
    get(_t, prop) {
      if (prop === Symbol.toPrimitive) return () => 0;
      if (prop === Symbol.iterator) return function* () {};
      if (prop === "then") return undefined;
      // entity simulation (tools/*): only real fake players are Players
      if (prop === Symbol.hasInstance && H.entitySim && path === "Player") return (o) => !!o && o.typeId === "minecraft:player";
      if (prop === "subscribe")
        return (cb) => {
          (H.handlers[path] ??= []).push(cb);
          return cb;
        };
      if (prop === "unsubscribe") return () => {};
      if (prop === "getAllPlayers" || prop === "getPlayers")
        return () => {
          if (H.profile) {
            H.calls.set(prop, (H.calls.get(prop) ?? 0) + 1);
            if (H.attribute) H.callSites.set(`${prop} @ ${siteOf()}`, (H.callSites.get(`${prop} @ ${siteOf()}`) ?? 0) + 1);
          }
          return [...H.players];
        };
      if (prop === "getParticipants") return () => [];
      if (prop === "getEntities") return (q) => (H.profile && H.calls.set(prop, (H.calls.get(prop) ?? 0) + 1), H.entitySim ? queryEntities(q) : []);
      if (prop === "spawnEntity" && H.entitySim) return (type, loc) => (countCall(prop), spawnSimEntity(type, loc));
      if (prop in dyn && path === "world") return dyn[prop];
      if (prop === "currentTick") return H.tick;
      return mock(`${path}.${String(prop)}`);
    },
    apply() {
      if (H.profile) {
        const name = path.slice(path.lastIndexOf(".") + 1);
        H.calls.set(name, (H.calls.get(name) ?? 0) + 1);
        if (H.attribute) {
          const k = `${name} @ ${siteOf()}`;
          H.callSites.set(k, (H.callSites.get(k) ?? 0) + 1);
        }
      }
      return mock(`${path}()`);
    },
    construct(_t, args) {
      // entity simulation: real-ish item stacks (type, amount, name, lore) so
      // code that compares typeId / nameTag behaves like in game
      if (H.entitySim && path === "ItemStack") return simItem(args[0], args[1]);
      return mock(`new ${path}`);
    },
  });
}

function simItem(type, amount = 1) {
  const id = String(type ?? "minecraft:air");
  const base = { typeId: id.includes(":") ? id : `minecraft:${id}`, amount, nameTag: undefined, lockMode: "none", keepOnDeath: false, maxAmount: 64, lore: [] };
  base.getLore = () => [...base.lore];
  base.setLore = (l) => (base.lore = [...(l ?? [])]);
  base.clone = () => {
    const c = simItem(base.typeId, base.amount);
    c.nameTag = base.nameTag;
    c.lockMode = base.lockMode;
    c.keepOnDeath = base.keepOnDeath;
    c.setLore(base.lore);
    return c;
  };
  base.isStackableWith = (o) => !!o && o.typeId === base.typeId && o.nameTag === base.nameTag;
  return new Proxy(base, {
    get(t, prop) {
      if (prop in t) return t[prop];
      if (prop === "then") return undefined;
      return mock(`item.${String(prop)}`);
    },
    set(t, prop, v) {
      t[prop] = v;
      return true;
    },
  });
}

function countCall(name) {
  if (!H.profile) return;
  H.calls.set(name, (H.calls.get(name) ?? 0) + 1);
  if (H.attribute) {
    const k = `${name} @ ${siteOf()}`;
    H.callSites.set(k, (H.callSites.get(k) ?? 0) + 1);
  }
}
// Optional entity simulation (tools/profile.mjs): spawned entities exist and
// can be found again, so "keep N entities alive" systems behave like in game.
H.entities ??= [];
let entSeq = 0;
function spawnSimEntity(type, loc) {
  const tags = new Set();
  const base = { id: `sim${++entSeq}`, typeId: String(type), location: { ...(loc ?? { x: 0, y: 0, z: 0 }) }, nameTag: "", isValid: true };
  base.addTag = (t) => (tags.add(t), true);
  base.removeTag = (t) => tags.delete(t);
  base.hasTag = (t) => tags.has(t);
  base.getTags = () => [...tags];
  base.teleport = (l) => {
    if (l) base.location = { ...l };
  };
  const gone = () => {
    base.isValid = false;
    H.entities = H.entities.filter((e) => e !== proxy);
  };
  base.remove = gone;
  const props = new Map();
  base.getDynamicProperty = (k) => props.get(k);
  base.setDynamicProperty = (k, v) => (countCall("entity.setDynamicProperty"), v === undefined ? props.delete(k) : props.set(k, v));
  base.triggerEvent = () => countCall("entity.triggerEvent");
  base.dimension = new Proxy({ id: "minecraft:overworld" }, { get: (t, k) => (k in t ? t[k] : k === "then" ? undefined : mock(`dimension.${String(k)}`)) });
  base.kill = () => (gone(), true);
  const proxy = new Proxy(base, {
    get(t, prop) {
      if (prop in t) return t[prop];
      if (prop === "then") return undefined;
      return mock(`entity.${String(prop)}`);
    },
    set(t, prop, v) {
      t[prop] = v;
      return true;
    },
  });
  H.entities.push(proxy);
  return proxy;
}
function queryEntities(q = {}) {
  return H.entities.filter((e) => {
    if (q.type && e.typeId !== q.type && e.typeId !== `minecraft:${q.type}`) return false;
    if (q.excludeTypes && q.excludeTypes.includes(e.typeId)) return false;
    if (q.tags && !q.tags.every((t) => e.hasTag(t))) return false;
    if (q.excludeTags && q.excludeTags.some((t) => e.hasTag(t))) return false;
    if (q.name && e.nameTag !== q.name) return false;
    if (q.location && q.maxDistance !== undefined) {
      const d = Math.hypot(e.location.x - q.location.x, e.location.y - q.location.y, e.location.z - q.location.z);
      if (d > q.maxDistance) return false;
    }
    return true;
  });
}

/** A player object: real id / name, everything else permissive. */
export function makePlayer(id, name) {
  const base = { id, name, nameTag: name, typeId: "minecraft:player", isValid: true, location: { x: 0, y: 64, z: 0 } };
  const props = new Map();
  base.getDynamicProperty = (k) => props.get(k);
  base.setDynamicProperty = (k, v) => (v === undefined ? props.delete(k) : props.set(k, v));
  base.getDynamicPropertyIds = () => [...props.keys()];
  base.isValid = true;
  if (H.entitySim) {
    // profiling: teleports move the player (so arena / void checks see where they are)
    base.teleport = (l) => {
      if (H.profile) H.calls.set("teleport", (H.calls.get("teleport") ?? 0) + 1);
      if (l) base.location = { ...l };
    };
    base.tryTeleport = (l) => (base.teleport(l), true);
    base.dimension = new Proxy({ id: "minecraft:overworld" }, { get: (t, k) => (k in t ? t[k] : k === "then" ? undefined : mock(`dimension.${String(k)}`)) });
    // realistic components: a 36-slot inventory, 6 equipment slots, health
    const slots = new Array(36).fill(undefined);
    const equip = {};
    const container = {
      size: 36,
      emptySlotsCount: 36,
      getItem: (i) => (countCall("getItem"), slots[i]),
      setItem: (i, it) => (countCall("setItem"), (slots[i] = it)),
      clearAll: () => (countCall("clearAll"), slots.fill(undefined)),
      addItem: (it) => (countCall("addItem"), (slots[slots.indexOf(undefined)] = it)),
      getSlot: (i) => ({ getItem: () => slots[i], setItem: (it) => (slots[i] = it), hasItem: () => !!slots[i] }),
    };
    const comps = {
      "minecraft:inventory": { container },
      inventory: { container },
      "minecraft:equippable": { getEquipment: (k) => (countCall("getEquipment"), equip[k]), setEquipment: (k, it) => (countCall("setEquipment"), (equip[k] = it)), getEquipmentSlot: (k) => ({ getItem: () => equip[k], setItem: (it) => (equip[k] = it) }) },
      "minecraft:health": { currentValue: 20, effectiveMax: 20, defaultValue: 20, resetToMaxValue() {}, setCurrentValue(v) { this.currentValue = v; } },
    };
    base.getComponent = (c) => (countCall("getComponent"), comps[c] ?? comps[`minecraft:${c}`] ?? mock(`player.component.${c}`));
    base.selectedSlotIndex = 0;
  }
  return new Proxy(base, {
    get(t, prop) {
      if (prop in t) return t[prop];
      if (prop === "then") return undefined;
      return mock(`player.${String(prop)}`);
    },
  });
}

const worldMock = mock("world");
const systemProxy = new Proxy(mock("system"), {
  get(t, prop) {
    if (prop in sys) return sys[prop];
    return t[prop];
  },
});

export const harness = H;
const names = ["Player", "BlockVolume", "BlockPermutation", "ItemStack", "GameMode", "EntityDamageCause", "InputPermissionCategory",
  "CustomCommandStatus", "CustomCommandParamType", "CommandPermissionLevel", "DisplaySlotId", "ObjectiveSortOrder", "EquipmentSlot", "EntityComponentTypes",
  "ItemLockMode", "TicksPerSecond", "EntityInitializationCause", "ActionFormData", "ModalFormData", "MessageFormData", "FormCancelationReason", "ItemComponentTypes", "Entity", "HudElement", "HudVisibility", "LiquidType", "BlockComponentTypes", "EnchantmentTypes", "EffectTypes", "WeatherType", "EasingType", "StructureSaveMode", "InputButton", "ButtonState", "MolangVariableMap", "Direction", "Dimension", "TimeOfDay", "ScriptEventSource", "PlayerPermissionLevel"];
const ex = Object.fromEntries(names.map((n) => [n, mock(n)]));
export const world = worldMock;
export const system = systemProxy;
export const { Player, BlockVolume, BlockPermutation, ItemStack, GameMode, EntityDamageCause, InputPermissionCategory, CustomCommandStatus,
  CustomCommandParamType, CommandPermissionLevel, DisplaySlotId, ObjectiveSortOrder, EquipmentSlot, EntityComponentTypes, ItemLockMode, TicksPerSecond,
  EntityInitializationCause, ActionFormData, ModalFormData, MessageFormData, FormCancelationReason, ItemComponentTypes, Entity, HudElement, HudVisibility, LiquidType, BlockComponentTypes, EnchantmentTypes, EffectTypes, WeatherType, EasingType, StructureSaveMode, InputButton, ButtonState, MolangVariableMap, Direction, Dimension, TimeOfDay, ScriptEventSource, PlayerPermissionLevel } = ex;
