// Permissive mock of the engine API. Any property access returns another mock;
// `.subscribe(fn)` calls are recorded so tests can see which events are hooked.
export const subscriptions = (globalThis.__subs ??= []);
export const intervals = (globalThis.__intervals ??= []);
function mock(path) {
  const fn = function () {};
  return new Proxy(fn, {
    get(_t, prop) {
      if (prop === Symbol.toPrimitive) return () => 0;
      if (prop === "then") return undefined;
      if (prop === "subscribe") return (cb) => (subscriptions.push(path), cb);
      if (prop === "runInterval") return (cb, t) => (intervals.push(t), 1);
      if (prop === "currentTick") return 0;
      if (prop === "getAllPlayers" || prop === "getPlayers" || prop === "getEntities") return () => [];
      if (prop === "getDynamicProperty") return () => undefined;
      if (prop === "getDynamicPropertyIds") return () => [];
      return mock(`${path}.${String(prop)}`);
    },
    apply() { return mock(`${path}()`); },
    construct() { return mock(`new ${path}`); },
  });
}
const names = ["world", "system", "Player", "BlockVolume", "BlockPermutation", "ItemStack", "GameMode", "EntityDamageCause", "InputPermissionCategory",
  "CustomCommandStatus", "CustomCommandParamType", "CommandPermissionLevel", "DisplaySlotId", "ObjectiveSortOrder", "EquipmentSlot", "EntityComponentTypes",
  "ItemLockMode", "TicksPerSecond", "EntityInitializationCause", "ActionFormData", "ModalFormData", "MessageFormData", "FormCancelationReason", "ItemComponentTypes", "Entity", "HudElement", "HudVisibility", "LiquidType", "BlockComponentTypes", "EnchantmentTypes", "EffectTypes", "WeatherType", "EasingType", "StructureSaveMode", "InputButton", "ButtonState", "MolangVariableMap"];
const exportsObj = Object.fromEntries(names.map((n) => [n, mock(n)]));
export const { world, system, Player, BlockVolume, BlockPermutation, ItemStack, GameMode, EntityDamageCause, InputPermissionCategory, CustomCommandStatus,
  CustomCommandParamType, CommandPermissionLevel, DisplaySlotId, ObjectiveSortOrder, EquipmentSlot, EntityComponentTypes, ItemLockMode, TicksPerSecond,
  EntityInitializationCause, ActionFormData, ModalFormData, MessageFormData, FormCancelationReason, ItemComponentTypes, Entity, HudElement, HudVisibility, LiquidType, BlockComponentTypes, EnchantmentTypes, EffectTypes, WeatherType, EasingType, StructureSaveMode, InputButton, ButtonState, MolangVariableMap } = exportsObj;
