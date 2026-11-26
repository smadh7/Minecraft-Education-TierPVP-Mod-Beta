// Generates the data-driven entity files for practice bots and lobby NPCs
// from packs/TierPVP_BP/scripts/practicedefs.js, so health / speed / gear stay
// in one place. Output is committed; re-run after editing practicedefs.js:
//   node tools/gen-entities.mjs
//
// Everything generated here is stable, non-experimental add-on content:
// format_version 1.26.0 behaviour entities, vanilla AI components, vanilla
// textures/geometries/animations (no custom textures, no graphics.pbr).
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { BOT_TYPES, DIFFICULTIES, DIFFICULTY_IDS } from "../packs/TierPVP_BP/scripts/practicedefs.js";

const root = resolve(dirname(new URL(import.meta.url).pathname), "..");
const BP = join(root, "packs", "TierPVP_BP");
const RP = join(root, "packs", "TierPVP_RP");
const out = (path, obj) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(obj, null, 2) + "\n");
};

const SLOT_DROPS = ["slot.weapon.mainhand", "slot.weapon.offhand", "slot.armor.head", "slot.armor.chest", "slot.armor.legs", "slot.armor.feet"].map((slot) => ({ slot, drop_chance: 0 }));

// Skins: vanilla textures + matching vanilla geometry. Zombie/husk textures
// are 64x32 (geometry.zombie.v1.8); Steve/Alex are 64x64 player skins
// (geometry.humanoid.custom / customSlim, the same geometry players use).
const SKINS = [
  { tex: "textures/entity/zombie/zombie", geo: "geometry.zombie.v1.8" },
  { tex: "textures/entity/steve", geo: "geometry.humanoid.custom" },
  { tex: "textures/entity/zombie/husk", geo: "geometry.zombie.v1.8" },
  { tex: "textures/entity/alex", geo: "geometry.humanoid.customSlim" },
  { tex: "textures/entity/steve", geo: "geometry.humanoid.custom" },
];

// Animation set adapted from the vanilla zombie client entity
// (Mojang/bedrock-samples v1.26.30.5, resource_pack/entity/zombie.entity.json)
// with the baby / spear-specific parts removed. All ids exist in vanilla.
const ANIMATIONS = {
  look_at_target_default: "animation.humanoid.look_at_target.default",
  look_at_target_gliding: "animation.humanoid.look_at_target.gliding",
  look_at_target_swimming: "animation.humanoid.look_at_target.swimming",
  move: "animation.humanoid.move",
  "riding.arms": "animation.humanoid.riding.arms",
  "riding.legs": "animation.humanoid.riding.legs",
  "riding.body": "animation.humanoid.riding.body",
  holding: "animation.humanoid.holding",
  brandish_spear: "animation.humanoid.brandish_spear",
  charging: "animation.humanoid.charging",
  "attack.rotations": "animation.humanoid.attack.rotations",
  sneaking: "animation.humanoid.sneaking",
  bob: "animation.humanoid.bob",
  damage_nearby_mobs: "animation.humanoid.damage_nearby_mobs",
  bow_and_arrow: "animation.humanoid.bow_and_arrow",
  use_item_progress: "animation.humanoid.use_item_progress",
  swimming: "animation.zombie.swimming",
  look_at_target_controller: "controller.animation.humanoid.look_at_target",
  move_controller: "controller.animation.humanoid.move",
  riding_controller: "controller.animation.humanoid.riding",
  holding_controller: "controller.animation.humanoid.holding",
  brandish_spear_controller: "controller.animation.humanoid.brandish_spear",
  charging_controller: "controller.animation.humanoid.charging",
  attack_controller: "controller.animation.humanoid.attack",
  sneaking_controller: "controller.animation.humanoid.sneaking",
  bob_controller: "controller.animation.humanoid.bob",
  damage_nearby_mobs_controller: "controller.animation.humanoid.damage_nearby_mobs",
  bow_and_arrow_controller: "controller.animation.humanoid.bow_and_arrow",
  use_item_progress_controller: "controller.animation.humanoid.use_item_progress",
  swimming_controller: "controller.animation.zombie.swimming",
};
const ANIMATE = [
  "look_at_target_controller",
  "move_controller",
  "riding_controller",
  "holding_controller",
  "brandish_spear_controller",
  "charging_controller",
  "attack_controller",
  "sneaking_controller",
  "bob_controller",
  "damage_nearby_mobs_controller",
  "bow_and_arrow_controller",
  "use_item_progress_controller",
  "swimming_controller",
];
const PRE_ANIMATION = [
  "v.tcos0 = Math.cos(query.modified_distance_moved * 38.17) * query.modified_move_speed / v.gliding_speed_value * 57.3;",
  "v.riding_y_offset = 1.0;",
  "v.item_use_duration = query.is_using_item ? ((v.item_use_duration ?? 0.0) + query.delta_time * 20.0) : 0.0;",
  "v.item_use_normalized = v.item_use_duration / math.max(1.0, query.main_hand_item_max_duration);",
];

function clientEntity(identifier, textures, geometry, renderController, extra = {}) {
  return {
    format_version: "1.10.0",
    "minecraft:client_entity": {
      description: {
        identifier,
        materials: { default: "entity_alphatest" },
        textures,
        geometry,
        scripts: {
          pre_animation: PRE_ANIMATION,
          variables: { "variable.item_use_normalized": "public" },
          initialize: ["v.gliding_speed_value = 1.0;", "v.tp_melee_spear_base_arm_rotation_x = -30.0;"],
          animate: ANIMATE,
          should_update_effects_offscreen: "1.0",
          ...(extra.scale ? { scale: String(extra.scale) } : {}),
        },
        animations: ANIMATIONS,
        render_controllers: [renderController],
        enable_attachables: true,
      },
    },
  };
}

// ---------------------------------------------------------------------------
//  Practice bots
// ---------------------------------------------------------------------------
for (const type of Object.values(BOT_TYPES)) {
  const short = type.entity.split(":")[1];
  const groups = {};
  for (const id of DIFFICULTY_IDS) {
    const d = DIFFICULTIES[id];
    const hp = type.health[id];
    const g = {
      "minecraft:health": { value: hp, max: hp },
      "minecraft:movement": { value: Math.round(d.speed * (type.style === "brute" ? 0.9 : 1) * 1000) / 1000 },
      "minecraft:knockback_resistance": { value: Math.min(1, d.kbResist + (type.style === "boss" ? 0.2 : type.style === "brute" ? 0.1 : 0)) },
    };
    if (type.attack === "ranged") {
      const base = Math.max(0.8, d.attackInterval * 1.8);
      g["minecraft:behavior.ranged_attack"] = { priority: 2, attack_interval_min: Math.round(base * 100) / 100, attack_interval_max: Math.round(base * 1.4 * 100) / 100, attack_radius: 18 };
    } else {
      g["minecraft:behavior.melee_attack"] = { priority: 2, speed_multiplier: 1.2, track_target: true, require_complete_path: false, cooldown_time: d.attackInterval };
    }
    groups[`tpvp:${id}`] = g;
  }
  const components = {
    "minecraft:type_family": { family: ["tpvp_bot", "mob"] },
    "minecraft:health": { value: type.health.normal, max: type.health.normal },
    "minecraft:attack": { damage: 1 },
    "minecraft:collision_box": { width: 0.6, height: 1.8 },
    "minecraft:movement": { value: 0.3 },
    "minecraft:movement.basic": {},
    "minecraft:jump.static": {},
    "minecraft:navigation.walk": { can_walk: true, avoid_water: true, avoid_damage_blocks: true, can_path_over_water: false },
    "minecraft:physics": {},
    "minecraft:pushable": { is_pushable: true, is_pushable_by_piston: false },
    "minecraft:nameable": { always_show: true, allow_name_tag_renaming: false },
    "minecraft:persistent": {},
    "minecraft:breathable": { total_supply: 15, suffocate_time: 0, breathes_air: true, breathes_water: true },
    "minecraft:equipment": { table: `loot_tables/tpvp/${short}_gear.json`, slot_drop_chance: SLOT_DROPS },
    "minecraft:loot": { table: "loot_tables/tpvp/empty.json" },
    "minecraft:experience_reward": { on_death: "0" },
    "minecraft:damage_sensor": { triggers: [{ cause: "fall", deals_damage: "no" }, { cause: "suffocation", deals_damage: "no" }] },
    "minecraft:behavior.float": { priority: 0 },
    "minecraft:behavior.hurt_by_target": { priority: 1 },
    "minecraft:behavior.nearest_attackable_target": {
      priority: 1,
      must_see: false,
      reselect_targets: true,
      within_radius: 24,
      entity_types: [{ filters: { test: "is_family", subject: "other", value: "player" }, max_dist: 24 }],
    },
    "minecraft:behavior.look_at_player": { priority: 8, look_distance: 8 },
    "minecraft:behavior.random_look_around": { priority: 9 },
    "minecraft:conditional_bandwidth_optimization": {},
    "minecraft:is_hidden_when_invisible": {},
  };
  if (type.attack === "ranged") components["minecraft:shooter"] = { def: "minecraft:arrow" };
  if (type.scale) components["minecraft:scale"] = { value: type.scale };
  if (type.style === "boss") components["minecraft:fire_immune"] = {};

  const events = { "minecraft:entity_spawned": { add: { component_groups: ["tpvp:normal"] } } };
  for (const id of DIFFICULTY_IDS) {
    events[`tpvp:set_${id}`] = { remove: { component_groups: DIFFICULTY_IDS.filter((x) => x !== id).map((x) => `tpvp:${x}`) }, add: { component_groups: [`tpvp:${id}`] } };
  }

  out(join(BP, "entities", "practice", `${short}.json`), {
    format_version: "1.26.0",
    "minecraft:entity": {
      description: { identifier: type.entity, is_spawnable: false, is_summonable: true, is_experimental: false },
      component_groups: groups,
      components,
      events,
    },
  });

  out(join(BP, "loot_tables", "tpvp", `${short}_gear.json`), {
    pools: type.gear.map((g) => ({
      rolls: 1,
      entries: [
        {
          type: "item",
          name: g.item,
          weight: 1,
          ...(g.ench ? { functions: [{ function: "specific_enchants", enchants: Object.entries(g.ench).map(([id, level]) => ({ id, level })) }] } : {}),
        },
      ],
    })),
  });

  const skin = SKINS[type.skin];
  out(join(RP, "entity", "practice", `${short}.entity.json`), clientEntity(type.entity, { default: skin.tex }, { default: skin.geo }, "controller.render.tpvp_humanoid", { scale: type.scale }));
}
out(join(BP, "loot_tables", "tpvp", "empty.json"), { pools: [] });

// ---------------------------------------------------------------------------
//  Lobby NPCs (interactive, invulnerable, don't move, look at players)
// ---------------------------------------------------------------------------
const NPC_SKINS = [SKINS[1], SKINS[3], SKINS[0], SKINS[2]]; // steve, alex, zombie, husk
const npcGroups = {};
const npcEvents = {
  "minecraft:entity_spawned": { add: { component_groups: ["tpvp:v0"] } },
  "tpvp:npc_interact": {},
};
NPC_SKINS.forEach((_, i) => {
  npcGroups[`tpvp:v${i}`] = { "minecraft:variant": { value: i } };
  npcEvents[`tpvp:variant_${i}`] = { remove: { component_groups: NPC_SKINS.map((__, j) => `tpvp:v${j}`).filter((g) => g !== `tpvp:v${i}`) }, add: { component_groups: [`tpvp:v${i}`] } };
});
out(join(BP, "entities", "lobby_npc.json"), {
  format_version: "1.26.0",
  "minecraft:entity": {
    description: { identifier: "tpvp:lobby_npc", is_spawnable: false, is_summonable: true, is_experimental: false },
    component_groups: npcGroups,
    components: {
      "minecraft:type_family": { family: ["tpvp_npc", "inanimate"] },
      "minecraft:health": { value: 20, max: 20 },
      "minecraft:damage_sensor": { triggers: [{ cause: "all", deals_damage: "no" }] },
      "minecraft:collision_box": { width: 0.6, height: 1.8 },
      "minecraft:nameable": { always_show: true, allow_name_tag_renaming: false },
      "minecraft:persistent": {},
      "minecraft:physics": {},
      "minecraft:pushable": { is_pushable: false, is_pushable_by_piston: false },
      "minecraft:knockback_resistance": { value: 1 },
      "minecraft:movement": { value: 0 },
      "minecraft:movement.basic": {},
      "minecraft:jump.static": {},
      "minecraft:fire_immune": {},
      "minecraft:breathable": { total_supply: 15, suffocate_time: 0, breathes_air: true, breathes_water: true },
      "minecraft:loot": { table: "loot_tables/tpvp/empty.json" },
      "minecraft:behavior.look_at_player": { priority: 0, look_distance: 10, probability: 1, angle_of_view_horizontal: 360 },
      "minecraft:interact": {
        interactions: [{ on_interact: { filters: { test: "is_family", subject: "other", value: "player" }, event: "tpvp:npc_interact", target: "self" }, interact_text: "action.interact.tpvp_open" }],
      },
    },
    events: npcEvents,
  },
});

const npcClient = clientEntity("tpvp:lobby_npc", { steve: SKINS[1].tex, alex: SKINS[3].tex, zombie: SKINS[0].tex, husk: SKINS[2].tex }, { custom: SKINS[1].geo, slim: SKINS[3].geo, zombie: SKINS[0].geo }, "controller.render.tpvp_npc");
out(join(RP, "entity", "lobby_npc.entity.json"), npcClient);

out(join(RP, "render_controllers", "tpvp.render_controllers.json"), {
  format_version: "1.8.0",
  render_controllers: {
    "controller.render.tpvp_humanoid": {
      geometry: "Geometry.default",
      materials: [{ "*": "Material.default" }],
      textures: ["Texture.default"],
    },
    "controller.render.tpvp_npc": {
      arrays: {
        textures: { "Array.skins": ["Texture.steve", "Texture.alex", "Texture.zombie", "Texture.husk"] },
        geometries: { "Array.geos": ["Geometry.custom", "Geometry.slim", "Geometry.zombie", "Geometry.zombie"] },
      },
      geometry: "Array.geos[query.variant]",
      materials: [{ "*": "Material.default" }],
      textures: ["Array.skins[query.variant]"],
    },
  },
});

console.log(`Generated ${Object.keys(BOT_TYPES).length} practice bots + lobby NPC.`);
