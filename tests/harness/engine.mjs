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
    if (H.failReads) throw new Error("simulated read failure");
    return H.store.get(k);
  },
  setDynamicProperty(k, v) {
    if (H.failWrites) throw new Error("simulated write failure");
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

function schedule(cb, delay, every) {
  const t = { id: H.timers.length + 1, cb, at: H.tick + Math.max(1, delay | 0), every };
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
      try {
        t.cb();
      } catch (e) {
        H.log.push(`[timer-error] ${e?.stack ?? e}`);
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
      if (prop === "subscribe")
        return (cb) => {
          (H.handlers[path] ??= []).push(cb);
          return cb;
        };
      if (prop === "unsubscribe") return () => {};
      if (prop === "getAllPlayers" || prop === "getPlayers") return () => [...H.players];
      if (prop === "getEntities" || prop === "getParticipants") return () => [];
      if (prop in dyn && path === "world") return dyn[prop];
      if (prop === "currentTick") return H.tick;
      return mock(`${path}.${String(prop)}`);
    },
    apply() {
      return mock(`${path}()`);
    },
    construct() {
      return mock(`new ${path}`);
    },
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
  "ItemLockMode", "TicksPerSecond", "EntityInitializationCause", "ActionFormData", "ModalFormData", "MessageFormData", "FormCancelationReason", "ItemComponentTypes", "Entity", "HudElement", "HudVisibility", "LiquidType", "BlockComponentTypes", "EnchantmentTypes", "WeatherType", "EasingType", "StructureSaveMode", "InputButton", "ButtonState", "MolangVariableMap", "Direction", "Dimension", "TimeOfDay", "ScriptEventSource", "PlayerPermissionLevel"];
const ex = Object.fromEntries(names.map((n) => [n, mock(n)]));
export const world = worldMock;
export const system = systemProxy;
export const { Player, BlockVolume, BlockPermutation, ItemStack, GameMode, EntityDamageCause, InputPermissionCategory, CustomCommandStatus,
  CustomCommandParamType, CommandPermissionLevel, DisplaySlotId, ObjectiveSortOrder, EquipmentSlot, EntityComponentTypes, ItemLockMode, TicksPerSecond,
  EntityInitializationCause, ActionFormData, ModalFormData, MessageFormData, FormCancelationReason, ItemComponentTypes, Entity, HudElement, HudVisibility, LiquidType, BlockComponentTypes, EnchantmentTypes, WeatherType, EasingType, StructureSaveMode, InputButton, ButtonState, MolangVariableMap, Direction, Dimension, TimeOfDay, ScriptEventSource, PlayerPermissionLevel } = ex;
