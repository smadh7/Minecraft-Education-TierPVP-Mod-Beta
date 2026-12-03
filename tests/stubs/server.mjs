// Minimal stand-in for @minecraft/server so pure-ish modules can be imported in Node.
const events = new Proxy({}, { get: () => ({ subscribe: (f) => f, unsubscribe: () => {} }) });
export const world = { afterEvents: events, beforeEvents: events, getDimension: () => ({}), getAllPlayers: () => [], getDynamicPropertyIds: () => [], getDynamicProperty: () => undefined, setDynamicProperty: () => {}, scoreboard: {} };
export const system = { afterEvents: events, beforeEvents: events, currentTick: 0, run: (f) => f(), runTimeout: () => 0, runInterval: () => 0, runJob: () => 0, waitTicks: async () => {} };
export class Player {}
export class BlockVolume { constructor(a, b) { this.a = a; this.b = b; } }
export const BlockPermutation = { resolve: (id) => ({ id }) };
export const DisplaySlotId = { BelowName: "BelowName", Sidebar: "Sidebar", List: "List" };
export const ObjectiveSortOrder = { Ascending: 0, Descending: 1 };
export const CustomCommandParamType = { Boolean: "Boolean", Integer: "Integer", Float: "Float", String: "String", EntitySelector: "EntitySelector", PlayerSelector: "PlayerSelector", Location: "Location", BlockType: "BlockType", ItemType: "ItemType", Enum: "Enum" };
export const CustomCommandStatus = { Success: 0, Failure: 1 };
export const CommandPermissionLevel = { Any: 0, GameDirectors: 1, Admin: 2, Host: 3, Owner: 4 };
export const GameMode = { Adventure: "Adventure", Survival: "Survival", Creative: "Creative", Spectator: "Spectator" };
export const InputPermissionCategory = { Camera: 1, Movement: 2, LateralMovement: 4, Sneak: 5, Jump: 6, Mount: 7, Dismount: 8, MoveForward: 9, MoveBackward: 10, MoveLeft: 11, MoveRight: 12 };
export const EntityDamageCause = new Proxy({}, { get: (_t, p) => String(p) });
export const EquipmentSlot = { Head: "Head", Chest: "Chest", Legs: "Legs", Feet: "Feet", Offhand: "Offhand", Mainhand: "Mainhand" };
export const ItemLockMode = { inventory: "inventory", none: "none", slot: "slot" };
export class ItemStack { constructor(typeId, amount = 1) { this.typeId = typeId; this.amount = amount; } setLore(l) { this.lore = l; } getLore() { return this.lore ?? []; } }
export const EnchantmentTypes = { get: () => undefined };
export const EffectTypes = { get: (id) => (/^[a-z_]+$/.test(String(id).replace(/^minecraft:/, "")) && !/^(nope|bogus)/.test(String(id)) ? { id, getName: () => id } : undefined), getAll: () => [] };
export const WeatherType = { Clear: "Clear" };
export const EasingType = new Proxy({}, { get: (_t, p) => String(p) });
export const InputButton = { Jump: "Jump", Sneak: "Sneak" };
export const ButtonState = { Pressed: "Pressed", Released: "Released" };
export const StructureSaveMode = { World: "World", Memory: "Memory" };
export class MolangVariableMap { constructor() { this.v = {}; } setColorRGB(n, c) { this.v[n] = c; } setColorRGBA(n, c) { this.v[n] = c; } setFloat(n, f) { this.v[n] = f; } setVector3(n, x) { this.v[n] = x; } }
export const EntityInitializationCause = { Born: "Born", Event: "Event", Loaded: "Loaded", Spawned: "Spawned", Transformed: "Transformed" };
export const HudElement = { PaperDoll: 0, Armor: 1, ToolTips: 2, TouchControls: 3, Crosshair: 4, Hotbar: 5, Health: 6, ProgressBar: 7, Hunger: 8, AirBubbles: 9, HorseHealth: 10, StatusEffects: 11, ItemText: 12 };
export const HudVisibility = { Hide: 0, Reset: 1 };
