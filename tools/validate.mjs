// Static validation of the add-on (runs in Node, no game needed):
//  * manifests parse, UUIDs are unique, dependencies line up
//  * every item / enchantment / effect used by kits exists in vanilla 1.26.32
//  * every block id referenced in map / lobby code exists
//  * every relative import in the scripts resolves
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { MinecraftItemTypes, MinecraftBlockTypes, MinecraftEnchantmentTypes, MinecraftEffectTypes } from "@minecraft/vanilla-data";
import { KITS, ALL_KITS, ANIMALS, spawnEggOf } from "../packs/TierPVP_BP/scripts/kits.js";

const root = resolve(dirname(new URL(import.meta.url).pathname), "..");
const errors = [];
const ok = (m) => console.log(`  ok  ${m}`);
const err = (m) => errors.push(m);

const items = new Set(Object.values(MinecraftItemTypes));
const blocks = new Set(Object.values(MinecraftBlockTypes));
const enchants = new Set(Object.values(MinecraftEnchantmentTypes).map((e) => e.replace("minecraft:", "")));
const effects = new Set(Object.values(MinecraftEffectTypes).map((e) => e.replace("minecraft:", "")));

// ---- manifests -----------------------------------------------------------------
const packs = readdirSync(join(root, "packs")).filter((d) => existsSync(join(root, "packs", d, "manifest.json")));
const uuids = new Map();
const headers = new Map();
for (const p of packs) {
  const m = JSON.parse(readFileSync(join(root, "packs", p, "manifest.json"), "utf8"));
  headers.set(m.header.uuid, p);
  for (const u of [m.header.uuid, ...m.modules.map((x) => x.uuid)]) {
    if (uuids.has(u)) err(`duplicate uuid ${u} in ${p} and ${uuids.get(u)}`);
    uuids.set(u, p);
  }
  for (const mod of m.modules) {
    if (mod.type === "script" && !existsSync(join(root, "packs", p, mod.entry))) err(`${p}: script entry ${mod.entry} missing`);
  }
  ok(`manifest ${p} (${m.modules.map((x) => x.type).join(", ")})`);
}
for (const p of packs) {
  const m = JSON.parse(readFileSync(join(root, "packs", p, "manifest.json"), "utf8"));
  for (const d of m.dependencies ?? []) {
    if (d.uuid && !headers.has(d.uuid)) err(`${p}: depends on unknown pack ${d.uuid}`);
    if (d.module_name === "@minecraft/server" && p === "TierPVP_BP" && d.version !== "2.6.0") err(`${p}: main pack must stay on stable @minecraft/server 2.6.0`);
  }
}

// ---- kits ---------------------------------------------------------------------
if (KITS.length !== 26) err(`expected 26 normal kits (20 + 5 from V2.7 + Cart PvP from V2.8), found ${KITS.length}`);
const kitIds = new Set();
for (const k of ALL_KITS) {
  if (kitIds.has(k.id)) err(`duplicate kit id ${k.id}`);
  kitIds.add(k.id);
  const slots = new Set();
  const all = [...k.items];
  for (const a of Object.values(k.armor ?? {})) all.push({ ...a, slot: -1 });
  if (k.offhand) all.push({ ...k.offhand, slot: -2 });
  for (const it of all) {
    if (!items.has(it.id)) err(`kit ${k.id}: unknown item ${it.id}`);
    for (const e of Object.keys(it.ench ?? {})) if (!enchants.has(e)) err(`kit ${k.id}: unknown enchantment ${e}`);
    if (it.slot >= 0) {
      if (it.slot > 35) err(`kit ${k.id}: slot ${it.slot} out of range`);
      if (slots.has(it.slot)) err(`kit ${k.id}: slot ${it.slot} used twice`);
      slots.add(it.slot);
    }
    if (it.data !== undefined && (it.data < 0 || it.data > 46)) err(`kit ${k.id}: bad potion data ${it.data}`);
  }
  for (const e of k.effects ?? []) if (!effects.has(e.id)) err(`kit ${k.id}: unknown effect ${e.id}`);
  // V2.1 kit rules.
  const armour = [...Object.values(k.armor ?? {}), ...k.items.filter((i) => /_(helmet|chestplate|leggings|boots)$/.test(i.id))];
  for (const a of armour) {
    const enchanted = Object.keys(a.ench ?? {}).length > 0;
    if (a.id.includes("netherite_") && enchanted) err(`kit ${k.id}: netherite armour must never be enchanted (${a.id})`);
    if (a.id.includes("diamond_") && !enchanted && k.page !== "animal") err(`kit ${k.id}: diamond armour must be enchanted (${a.id})`);
  }
  if (!k.items.some((i) => i.id === "minecraft:wind_charge")) err(`kit ${k.id}: every kit needs wind charges`);
}
for (const a of ANIMALS) if (!items.has(spawnEggOf(a.id))) err(`animal kit: unknown spawn egg ${spawnEggOf(a.id)}`);
// V2.12 Custom Kits: every whitelisted item / armour piece / enchantment / effect exists in vanilla
{
  const CK = await import("../packs/TierPVP_BP/scripts/customkitlogic.js");
  for (const id of CK.ITEM_IDS) if (!items.has(`minecraft:${id}`)) err(`custom kits: unknown item minecraft:${id}`);
  const PIECES = ["helmet", "chestplate", "leggings", "boots"];
  for (const m of CK.ARMOR_MATERIALS) for (const p of PIECES) if (!items.has(`minecraft:${m}_${p}`)) err(`custom kits: unknown armour minecraft:${m}_${p}`);
  for (const e of CK.EFFECT_IDS) if (!effects.has(e)) err(`custom kits: unknown effect ${e}`);
  const probe = (cfg) => CK.validateConfig({ name: "Probe", ...cfg });
  for (const e of [...CK.PROT_TYPES, "unbreaking", "mending", "thorns", "feather_falling", "depth_strider", "respiration", "aqua_affinity", "sharpness", "smite", "bane_of_arthropods", "knockback", "fire_aspect", "looting", "efficiency", "density", "breach", "wind_burst", "lunge", "impaling", "loyalty", "riptide", "channeling", "power", "punch", "flame", "infinity", "quick_charge", "multishot", "piercing"]) if (!enchants.has(e)) err(`custom kits: unknown enchantment ${e}`);
  if (probe({ items: [{ id: "tierpvp:deathnote", count: 1 }] }).ok) err("custom kits: the Death Note must never be allowed");
  ok(`custom kits: ${CK.ITEM_IDS.length} items, ${CK.EFFECT_IDS.length} abilities, all vanilla; admin items rejected`);
}
ok(`${KITS.length} kits + ${ALL_KITS.length - KITS.length} special kits + ${ANIMALS.length} animals, all items/enchants/effects exist in vanilla 1.26.32; armour + wind-charge rules hold`);

// ---- block ids in scripts ------------------------------------------------------
const scriptsDir = join(root, "packs", "TierPVP_BP", "scripts");
const files = readdirSync(scriptsDir).filter((f) => f.endsWith(".js"));
let blockRefs = 0;
for (const f of ["maps.js", "lobbymap.js", "protection.js", "eventlogic.js", "annexmap.js"]) {
  const src = readFileSync(join(scriptsDir, f), "utf8");
  for (const m of src.matchAll(/(getComponent\()?"minecraft:([a-z_]+)"/g)) {
    if (m[1]) continue; // component ids, not blocks
    const id = `minecraft:${m[2]}`;
    if (["minecraft:item", "minecraft:xp_orb", "minecraft:end_crystal", "minecraft:mushroom_stew", "minecraft:golden_apple", "minecraft:player", "minecraft:arrow", "minecraft:splash_potion", "minecraft:ender_pearl"].includes(id)) continue;
    blockRefs++;
    if (!blocks.has(id)) err(`${f}: unknown block ${id}`);
  }
  // template ids like `minecraft:${kind}_log`
  for (const kind of ["oak", "spruce"]) for (const suf of ["_log", "_leaves"]) if (!blocks.has(`minecraft:${kind}${suf}`)) err(`unknown block minecraft:${kind}${suf}`);
  for (const col of ["red", "orange", "magenta", "purple", "light_blue", "cyan", "lime", "green", "yellow", "white"]) if (!blocks.has(`minecraft:${col}_concrete`)) err(`unknown block ${col}_concrete`);
}
ok(`${blockRefs} block references valid`);

// ---- V2.3 event items / mobs ---------------------------------------------------
{
  const src = readFileSync(join(scriptsDir, "events.js"), "utf8");
  let n = 0;
  for (const m of src.matchAll(/(?:eventItem|cosmicArmor)\("(minecraft:[a-z_]+)"/g)) {
    n++;
    if (!items.has(m[1])) err(`events.js: unknown item ${m[1]}`);
  }
  for (const m of src.matchAll(/fillBlocks\([^)]*?"(minecraft:[a-z_]+)"/g)) if (!blocks.has(m[1])) err(`events.js: unknown block ${m[1]}`);
  if (n < 8) err(`events.js: expected the event items to be checked (found ${n})`);
  ok(`${n} event items valid`);
}

// ---- lobby items ------------------------------------------------------------
const kitapply = readFileSync(join(scriptsDir, "kitapply.js"), "utf8");
for (const m of kitapply.matchAll(/id: "(minecraft:[a-z_]+)"/g)) if (!items.has(m[1])) err(`lobby item ${m[1]} unknown`);
ok("lobby items valid");

// ---- imports -----------------------------------------------------------------
for (const f of files) {
  const src = readFileSync(join(scriptsDir, f), "utf8");
  for (const m of src.matchAll(/from "(\.[^"]+)"|import "(\.[^"]+)"/g)) {
    const rel = m[1] ?? m[2];
    const target = join(scriptsDir, rel);
    if (!existsSync(target) || !statSync(target).isFile()) err(`${f}: import ${rel} does not resolve`);
  }
  for (const m of src.matchAll(/from "(@minecraft\/[^"]+)"/g)) {
    if (!["@minecraft/server", "@minecraft/server-ui"].includes(m[1])) err(`${f}: unexpected module ${m[1]}`);
  }
}
ok(`${files.length} script files, imports resolve, only stable modules used`);

// ---- textures (menu icons, entity skins) ---------------------------------------
// A texture path that does not exist in vanilla renders as the purple/black
// "missing texture" checkerboard. Lists come from Mojang/bedrock-samples v1.26.30.5.
{
  const tex = new Set([
    ...readFileSync(join(root, "tools", "vanilla-textures.txt"), "utf8").split(/\r?\n/),
    ...readFileSync(join(root, "tools", "vanilla-entity-textures.txt"), "utf8").split(/\r?\n/),
  ].filter(Boolean));
  let n = 0;
  const check = (where, t) => {
    n++;
    if (!tex.has(t)) err(`${where}: texture ${t} does not exist in vanilla (would show purple/black)`);
  };
  for (const f of files) {
    const src = readFileSync(join(scriptsDir, f), "utf8");
    for (const m of src.matchAll(/"(textures\/[a-z0-9_\/]+)"/g)) {
      const rp = join(root, "packs", "TierPVP_RP", m[1]);
      if (existsSync(rp) || existsSync(`${rp}.png`)) continue; // V2.10: the add-on's own texture folder / file
      check(f, m[1]);
    }
  }
  for (const k of KITS) check(`kit ${k.id} icon`, k.icon);
  const walk = (dir) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)])) : []);
  for (const f of walk(join(root, "packs", "TierPVP_RP")).filter((x) => x.endsWith(".json"))) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/"(textures\/(?:entity|items|blocks)\/[a-z0-9_\/]+)"/g)) {
      const own = ["png", "tga"].some((e) => existsSync(join(root, "packs", "TierPVP_RP", `${m[1]}.${e}`)));
      if (!own) check(f.slice(root.length + 1), m[1]);
    }
  }
  // V2.10: resource-pack UI images (flash screen effects) - own file or vanilla.
  for (const f of walk(join(root, "packs", "TierPVP_RP", "ui")).filter((x) => x.endsWith(".json"))) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/"texture": "(textures\/[a-z0-9_\/]+)"/g)) {
      const own = ["png", "tga"].some((e) => existsSync(join(root, "packs", "TierPVP_RP", `${m[1]}.${e}`)));
      if (!own) check(f.slice(root.length + 1), m[1]);
      else n++;
    }
  }
  ok(`${n} texture references exist`);
}

// ---- particles + sounds (V2.4.1) ----------------------------------------------
// A wrong particle id silently shows nothing and a wrong sound id is silent,
// so every id used is checked against the vanilla lists (bedrock-samples main).
{
  const list = (f) => new Set(readFileSync(join(root, "tools", f), "utf8").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#")));
  const particles = list("vanilla-particles.txt");
  const sounds = list("vanilla-sounds.txt");
  let np = 0;
  let ns = 0;
  // V2.11: our own resource-pack particles (packs/TierPVP_RP/particles/*.json).
  const custom = new Set();
  const pdir = join(root, "packs", "TierPVP_RP", "particles");
  if (existsSync(pdir)) {
    for (const f of readdirSync(pdir).filter((x) => x.endsWith(".json"))) {
      try {
        const j = JSON.parse(readFileSync(join(pdir, f), "utf8"));
        const d = j.particle_effect.description;
        custom.add(d.identifier);
        const tex = d.basic_render_parameters?.texture;
        if (!tex || !existsSync(join(root, "packs", "TierPVP_RP", `${tex}.png`))) err(`particles/${f}: texture ${tex} missing`);
      } catch (e) {
        err(`particles/${f}: invalid particle JSON (${e})`);
      }
    }
  }
  const P = (where, id) => {
    np++;
    if (id.startsWith("tpvp:")) {
      if (!custom.has(id)) err(`${where}: particle ${id} is not defined in packs/TierPVP_RP/particles`);
    } else if (!particles.has(id)) err(`${where}: particle ${id} does not exist in vanilla`);
  };
  const S = (where, id) => {
    ns++;
    if (!sounds.has(id)) err(`${where}: sound ${id} does not exist in vanilla`);
  };
  try {
    const fs = await import("../packs/TierPVP_BP/scripts/flashscript.js");
    for (const id of fs.FLASH_PARTICLES) P("flashscript FLASH_PARTICLES", id);
    for (const id of fs.FLASH_SOUNDS) S("flashscript FLASH_SOUNDS", id);
    for (const id of [...fs.RGBA_PARTICLES, ...fs.DIRECTED_PARTICLES, ...fs.COLOR_PARTICLES]) if (!fs.FLASH_PARTICLES.has(id)) err(`flashscript: ${id} is not in FLASH_PARTICLES`);
  } catch (e) {
    err(`flashscript.js could not be loaded for validation: ${e}`);
  }
  // V2.7 trails + celebrations (ids live in data tables, not literal calls).
  try {
    const cos = await import("../packs/TierPVP_BP/scripts/cosmetics.js");
    for (const t of Object.values(cos.TRAILS)) P(`trail ${t.id}`, t.particle);
    for (const c of Object.values(cos.CELEBRATIONS)) {
      P(`celebration ${c.id}`, c.particle);
      S(`celebration ${c.id}`, c.sound);
    }
  } catch (e) {
    err(`cosmetics.js could not be loaded for validation: ${e}`);
  }
  // Literal ids passed straight to the helpers in every script.
  for (const f of files) {
    const src = readFileSync(join(scriptsDir, f), "utf8");
    for (const m of src.matchAll(/\b(?:particle|cparticle|spawnParticle)\(\s*"([a-z0-9_:]+)"/g)) P(f, m[1]);
    for (const m of src.matchAll(/\bplayAt\(\s*"([a-z0-9_.]+)"/g)) S(f, m[1]);
    for (const m of src.matchAll(/\bsound\(\s*[a-zA-Z_.]+\s*,\s*"([a-z0-9_.]+)"/g)) S(f, m[1]);
    for (const m of src.matchAll(/\bplaySound\(\s*"([a-z0-9_.]+)"/g)) S(f, m[1]);
  }
  ok(`${np} particle + ${ns} sound references exist in vanilla`);
}

// ---- V2.5 Water Clutch + annex runtime ------------------------------------------
// Every "minecraft:..." literal in the runtime files must be a real block,
// item, particle or a component id; the annex NPCs' gear must be real items.
{
  const list = (f) => new Set(readFileSync(join(root, "tools", f), "utf8").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#")));
  const particles = list("vanilla-particles.txt");
  const COMPONENTS = new Set(["minecraft:inventory", "minecraft:health", "minecraft:equippable"]);
  let n = 0;
  for (const f of ["clutch.js", "annex.js", "annexlogic.js", "clutchlogic.js"]) {
    const src = readFileSync(join(scriptsDir, f), "utf8");
    for (const m of src.matchAll(/"(minecraft:[a-z_]+)"/g)) {
      n++;
      const id = m[1];
      if (!blocks.has(id) && !items.has(id) && !particles.has(id) && !COMPONENTS.has(id)) err(`${f}: ${id} is not a vanilla block, item, particle or component`);
    }
  }
  // annexmap.js needs the game runtime to load, so its NPC gear is read as text.
  {
    const src = readFileSync(join(scriptsDir, "annexmap.js"), "utf8");
    const gears = [...src.matchAll(/gear:\s*\{([^}]*)\}/g)];
    if (gears.length < 4) err(`annexmap.js: expected the 4 annex NPCs' gear (found ${gears.length})`);
    for (const g of gears) for (const m of g[1].matchAll(/"slot\.[a-z.]+"\s*:\s*"([a-z_]+)"/g)) {
      n++;
      if (!items.has(`minecraft:${m[1]}`)) err(`annexmap.js: NPC gear item ${m[1]} does not exist`);
    }
  }
  ok(`${n} Water Clutch / annex ids valid`);
}

if (errors.length) {
  console.error(`\n${errors.length} problem(s):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log("\nValidation passed.");
