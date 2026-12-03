// =============================================================================
//  V2.8 roles runtime: BUILD (construction zones, build mode, Build Panel)
//  and DEV (title + read-only Dev panel), managed by admins with
//  /dev add|remove|list, /build and Admin Panel > Roles & construction.
//  Rules live in roleslogic.js (pure, unit tested).
//
//  Storage: two world dynamic properties (tpvp:roles, tpvp:buildzones).
//  Never a profile: granting / removing a role can't change anybody's Elo,
//  stats, quests or cosmetics (an equipped DEV title simply stops showing).
//
//  Build mode (session mode "build"):
//   * only from the lobby; teleports to a construction zone and sets Creative;
//   * every CONFIG.build.checkTicks: still a builder? inside a zone? Creative?
//     (a builder can never be stuck in Adventure inside a zone; one who flies
//     out is put back at the nearest point inside);
//   * blocks can be placed / broken ONLY inside zones (protection.js asks
//     buildVerdict); griefing / explosive / mob items are disabled;
//   * leaving (Build Panel, /spawn, losing the role, logging out) = the normal
//     lobby reset: Adventure, lobby items, the Creative inventory is cleared.
// =============================================================================
import { world, system, GameMode } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { CONFIG, ADDON_VERSION } from "./config.js";
import * as R from "./roleslogic.js";
import { readJsonProp } from "./safestore.js";
import { session } from "./state.js";
import { msg, actionbar, sound, isValid, teleport, showForm, dim } from "./util.js";
import { tsaListLine, liveTsa } from "./tsalogic.js";
import { isAdminName } from "./titles.js";
import { sendToLobby, updateNameTag } from "./lobby.js";
import { ALL_ARENAS, AFK_ARENA, arenaBounds } from "./arenas.js";
import { lobbyBounds } from "./maps.js";
import { annexBounds } from "./annexmap.js";

const W = CONFIG.world;
const B = /** @type {any} */ (CONFIG).build ?? { zones: [], checkTicks: 10 };

// -----------------------------------------------------------------------------
//  Role state (loaded lazily: dynamic properties are only readable after load)
// -----------------------------------------------------------------------------
let loaded = false;

function ensureLoaded() {
  if (loaded) return;
  // V2.9.2 save safety: unreadable right now -> not loaded (and never written,
  // see persistRoles); damaged -> the raw text is backed up first.
  const r = readJsonProp(R.ROLES_KEY);
  if (!r.ok) return; // world not ready yet: config roles still work (liveRoles = empty list)
  R.setLiveRoles(R.parseRoles(r.obj ? r.raw : ""));
  loaded = true;
}

/** Test hook: forget the cache (simulates a restart). */
export function _reloadRolesForTest() {
  loaded = false;
  R.setLiveRoles(R.emptyRoles());
  zoneCache = undefined;
}

export function roleState() {
  ensureLoaded();
  return R.liveRoles();
}

function persistRoles(st) {
  // Never write a list built on top of a failed read (it would erase every stored DEV / BUILD entry).
  // `st` was computed from roleState(): if that read had failed, `loaded` is still false here
  // (no fresh read in between - a read that succeeds only now would be overwritten by `st`).
  if (!loaded) throw new Error("the stored roles could not be read yet");
  world.setDynamicProperty(R.ROLES_KEY, R.serializeRoles(st));
  R.setLiveRoles(st);
}

/** Same rule as admin.canAdmin (kept here to avoid an import cycle). */
export function isAdminPlayer(player) {
  try {
    if (isAdminName(player.name)) return true;
    return CONFIG.admin.allowOperators && player.playerPermissionLevel >= 2;
  } catch {
    return false;
  }
}

export function isDev(player) {
  return !!player && R.holdsRole(roleState(), CONFIG, "dev", player.name);
}
export function isBuilder(player) {
  return !!player && R.holdsRole(roleState(), CONFIG, "build", player.name);
}
/** V2.12: MODERATOR (staff role; config or stored). */
export function isMod(player) {
  return !!player && R.holdsRole(roleState(), CONFIG, "mod", player.name);
}
/** V2.12: DEV or MODERATOR. */
export function isStaff(player) {
  return isDev(player) || isMod(player);
}
/** V2.12: who may create / edit Custom Kit PROPOSALS (never approve or publish - admin only). */
export function canProposeKits(player) {
  return isStaff(player) || isAdminPlayer(player);
}
/** Build Panel + build mode: builders, developers (V2.9.1 approved build tools), moderators (V2.12) and admins. */
export function canBuild(player) {
  return isBuilder(player) || isDev(player) || isMod(player) || isAdminPlayer(player);
}

/** Save a new role state (never on top of a failed read) + tell the target. */
function commitRoles(actor, r, role, op, name) {
  try {
    persistRoles(r.state);
  } catch (e) {
    console.warn(`[TierPvP] roles: could not save: ${e}`);
    return { ok: false, text: "Could not save the change (world storage error) - nothing changed." };
  }
  console.log(`[TierPvP] roles: ${actor?.name} ${op} ${R.ROLE_LABEL[role] ?? role} ${name}`);
  const k = R.normName(name);
  const target = world.getAllPlayers().find((p) => R.normName(p.name) === k);
  if (target) {
    try {
      updateNameTag(target);
    } catch {}
    if (op !== "removed") msg(target, role === "dev" ? "§bYou are now a §lDEV§r§b (developer). §7Equip §d§lCREATIVE MIND§r§7 or DEV in Cosmetics > Titles. §8/dev opens the DEV panel (Custom Kit Lab), /build the build tools." : role === "mod" ? "§3You are now a §lMODERATOR§r§3. §8/mod opens the moderator panel (player recovery, Custom Kit Lab), /build the build tools." : "§aYou can now build. §7Use §f/build §7to open the Build Panel.");
    else {
      msg(target, `§7Your ${R.ROLE_LABEL[role] ?? role} role was removed. §8Your stats and progress are unchanged.`);
      if (session(target).mode === "build" && !canBuild(target)) exitBuild(target, "role removed");
    }
  }
  return { ok: true, text: r.msg };
}

/**
 * V2.12: make `name` DEV or MODERATOR (changes the other staff role in one
 * step). Admins only - checked here, server-side.
 * @returns {{ok:boolean, text:string}}
 */
export function changeStaffRole(actor, name, role) {
  const st = roleState();
  if (!loaded) return { ok: false, text: "Could not read the saved roles yet (world storage error) - nothing changed. Try again in a moment." };
  const r = R.setStaffRole(st, CONFIG, name, role, actor?.name, isAdminPlayer(actor), Date.now());
  if (!r.ok) return { ok: false, text: r.why ?? "Nothing changed." };
  return commitRoles(actor, r, role, "made", name);
}

/**
 * Grant / revoke a role (admins only - checked here, server-side, again).
 * Applies at once (name tags, build mode) and persists (world property).
 * @returns {{ok:boolean, text:string}}
 */
export function changeRole(actor, op, role, name) {
  const st = roleState();
  // V2.9.2: the stored list could not be read -> change nothing (st would be an empty list).
  if (!loaded) return { ok: false, text: "Could not read the saved roles yet (world storage error) - nothing changed. Try again in a moment." };
  const admin = isAdminPlayer(actor);
  const r = op === "add" ? R.grantRole(st, CONFIG, role, name, actor?.name, admin, Date.now()) : R.revokeRole(st, CONFIG, role, name, admin);
  if (!r.ok) return { ok: false, text: r.why ?? "Nothing changed." };
  return commitRoles(actor, r, role, op === "add" ? "gave" : "removed", name);
}

// -----------------------------------------------------------------------------
//  Construction zones
// -----------------------------------------------------------------------------
/** Game areas no zone may touch (lobby + annex, AFK garden, every arena). */
export function reservedBoxes() {
  const pad = (b) => ({ min: { x: b.min.x, y: b.min.y - 40, z: b.min.z }, max: { x: b.max.x, y: b.max.y + 40, z: b.max.z } });
  const out = [
    { name: "the lobby", box: pad(lobbyBounds(W.lobby)) },
    { name: "the lobby annex", box: pad(annexBounds(W.lobby)) },
    { name: "the AFK garden", box: pad(arenaBounds(AFK_ARENA)) },
  ];
  for (const a of ALL_ARENAS) out.push({ name: `arena ${a.id}`, box: pad(arenaBounds(a)) });
  return out;
}

/** @type {import("./roleslogic.js").Zone[]|undefined} */
let zoneCache;
export function zones() {
  if (zoneCache) return zoneCache;
  let raw = "";
  try {
    const v = world.getDynamicProperty(R.ZONES_KEY);
    raw = typeof v === "string" ? v : "";
  } catch {
    return R.parseZones("", B.zones, reservedBoxes());
  }
  zoneCache = R.parseZones(raw, B.zones, reservedBoxes());
  return zoneCache;
}

/** Admin: add a zone centred on `at`. @returns {string|undefined} problem */
export function addZone(actor, name, at, half) {
  if (!isAdminPlayer(actor)) return "Only admins can manage construction zones.";
  const list = zones();
  if (!zoneCache) return "Could not read the saved zones (world storage error) - nothing changed."; // V2.9.2: never write over a failed read
  if (list.length >= R.MAX_ZONES) return `At most ${R.MAX_ZONES} zones.`;
  const id = `z${Date.now().toString(36)}`;
  const z = R.zoneAround(id, name || `Zone ${list.length + 1}`, at, half);
  const why = R.zoneProblem(z, reservedBoxes());
  if (why) return `Not here: ${why}.`;
  if (list.some((o) => R.boxesOverlap(o, z))) return "Not here: it overlaps another construction zone.";
  try {
    world.setDynamicProperty(R.ZONES_KEY, R.serializeZones([...list, z]));
  } catch (e) {
    return `Could not save (${e}).`;
  }
  zoneCache = undefined;
  console.log(`[TierPvP] roles: ${actor.name} added construction zone ${z.name}`);
  return undefined;
}

/** Admin: remove an added zone (config zones are fixed). Builders inside are moved to the lobby. */
export function removeZone(actor, id) {
  if (!isAdminPlayer(actor)) return "Only admins can manage construction zones.";
  const list = zones();
  if (!zoneCache) return "Could not read the saved zones (world storage error) - nothing changed."; // V2.9.2: never write over a failed read
  const z = list.find((x) => x.id === id);
  if (!z) return "No such zone.";
  if (z.fixed) return "This zone comes from config.js and can't be removed in game.";
  try {
    world.setDynamicProperty(R.ZONES_KEY, R.serializeZones(list.filter((x) => x.id !== id)));
  } catch (e) {
    return `Could not save (${e}).`;
  }
  zoneCache = undefined;
  for (const p of world.getAllPlayers()) if (session(p).mode === "build" && R.inBox(p.location, z) && !R.zoneAt(zones(), p.location)) exitBuild(p, "zone removed");
  return undefined;
}

/**
 * protection.js hook. undefined = not a builder in build mode (normal rules).
 * "allow" = inside a zone. A string = refused (why).
 * @param {any} player
 * @param {{x:number,y:number,z:number}[]} cells
 * @param {string} [itemId]
 */
export function buildVerdict(player, cells, itemId = undefined) {
  if (session(player).mode !== "build") return undefined;
  if (!canBuild(player)) return "You no longer have the BUILD role.";
  return R.buildUseProblem(zones(), itemId, cells) ?? "allow";
}

// -----------------------------------------------------------------------------
//  Build mode
// -----------------------------------------------------------------------------
/** @returns {string|undefined} why not */
export function enterBuild(player, zoneId = undefined) {
  if (!canBuild(player)) return "You don't have the BUILD role.";
  const s = session(player);
  if (s.mode === "build") return undefined;
  if (s.mode !== "lobby") return "Leave your game first (build mode starts from the lobby).";
  if (s.queueKit || s.wcQueued) return "Leave the queue first.";
  if (s.layoutEdit) return "Close the kit layout editor first.";
  const list = zones();
  const z = list.find((x) => x.id === zoneId) ?? list[0];
  if (!z) return "There is no construction zone. Ask an admin to add one.";
  s.mode = "build";
  s.buildZone = z.id;
  s.buildSafe = { ...z.spawn };
  try {
    player.getComponent("minecraft:inventory")?.container?.clearAll();
  } catch {}
  ensurePad(z);
  teleport(player, z.spawn);
  try {
    player.setGameMode(GameMode.Creative);
  } catch {}
  updateNameTag(player);
  msg(player, `§aBuild mode ON §7- §f${z.name}§7. You can build and break blocks inside the zone only. §8/build = Build Panel, /spawn = back to the lobby.`);
  sound(player, "random.levelup", 1.4);
  console.log(`[TierPvP] build: ${player.name} entered build mode (${z.name})`);
  return undefined;
}

/** Back to the lobby the normal way (Adventure, lobby items, Creative inventory cleared). */
export function exitBuild(player, why = "left") {
  const s = session(player);
  if (s.mode !== "build") return;
  s.buildZone = undefined;
  s.buildSafe = undefined;
  sendToLobby(player, true);
  msg(player, `§7Build mode §cOFF§7${why === "left" ? "" : ` (${why})`}. §8Back at spawn.`);
  console.log(`[TierPvP] build: ${player.name} left build mode (${why})`);
}

/** A 3x3 glass pad under a zone's spawn point, only if that spot is air (void worlds). */
function ensurePad(z) {
  try {
    const d = dim();
    const y = Math.floor(z.spawn.y) - 1;
    const below = d.getBlock({ x: Math.floor(z.spawn.x), y, z: Math.floor(z.spawn.z) });
    if (!below || !below.isAir) return;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const at = { x: Math.floor(z.spawn.x) + dx, y, z: Math.floor(z.spawn.z) + dz };
      if (R.inBox(at, z) && d.getBlock(at)?.isAir) d.setBlockType(at, "minecraft:glass");
    }
  } catch {}
}

/** One build-mode check for one player (exported for tests). */
export function checkBuilder(player) {
  const s = session(player);
  if (s.mode !== "build" || !isValid(player)) return;
  if (!canBuild(player)) return exitBuild(player, "BUILD role removed");
  const list = zones();
  if (!list.length) return exitBuild(player, "no construction zone");
  const loc = player.location;
  const z = R.zoneAt(list, loc);
  if (!z) {
    const home = list.find((x) => x.id === s.buildZone) ?? list[0];
    const back = s.buildSafe && R.zoneAt(list, s.buildSafe) ? s.buildSafe : R.clampInto(home, loc, 2);
    teleport(player, back);
    actionbar(player, "§eConstruction zone edge §7- use §f/spawn §7to leave build mode");
  } else {
    s.buildZone = z.id;
    s.buildSafe = { x: loc.x, y: loc.y, z: loc.z };
  }
  try {
    if (player.getGameMode() !== GameMode.Creative) player.setGameMode(GameMode.Creative);
  } catch {}
}

system.runInterval(() => {
  for (const p of world.getAllPlayers()) {
    try {
      if (session(p).mode === "build") checkBuilder(p);
    } catch (e) {
      console.warn(`[TierPvP] build check: ${e}`);
    }
  }
}, Math.max(2, B.checkTicks ?? 10));

// -----------------------------------------------------------------------------
//  Menus
// -----------------------------------------------------------------------------
/** /build: the limited Build Panel (builders + admins). */
export async function buildPanel(player) {
  if (!canBuild(player)) return msg(player, "§cYou don't have the BUILD role.");
  const s = session(player);
  const list = zones();
  const inBuild = s.mode === "build";
  const here = R.zoneAt(list, player.location);
  const form = new ActionFormData()
    .title("§lBuild Panel")
    .body(`§7Build mode: ${inBuild ? "§2ON" : "§4OFF"}${here ? ` §8| §7zone: §f${here.name}` : ""}\n§7You can build and break blocks inside construction zones only. Elo, player data and admin tools are not part of BUILD.`);
  const actions = [];
  if (inBuild) {
    form.button("§0Leave build mode\n§8Back to the lobby (inventory cleared)", "textures/items/door_wood");
    actions.push(() => exitBuild(player));
  }
  for (const z of list) {
    form.button(`§0${inBuild ? "Go to" : "Build in"} ${z.name}\n§8${z.max.x - z.min.x + 1}x${z.max.z - z.min.z + 1} blocks${z.fixed ? "" : " (added by an admin)"}`, "textures/items/brick");
    actions.push(() => {
      if (!inBuild) {
        const why = enterBuild(player, z.id);
        if (why) msg(player, `§c${why}`);
        return;
      }
      if (!canBuild(player)) return;
      s.buildZone = z.id;
      s.buildSafe = { ...z.spawn };
      ensurePad(z);
      teleport(player, z.spawn);
    });
  }
  form.button("§0Zone info\n§8Bounds of every construction zone", "textures/items/map_filled");
  actions.push(() => zoneInfo(player));
  form.button("§0Close");
  actions.push(() => {});
  const res = await showForm(player, form);
  if (!res || res.canceled || res.selection === undefined) return;
  if (!canBuild(player)) return; // re-checked after the form (role may have changed)
  actions[res.selection]?.();
}

async function zoneInfo(player) {
  const lines = zones().map((z) => `§f${z.name}${z.fixed ? "" : " §8(admin)"}\n§7  ${z.min.x},${z.min.y},${z.min.z} §8-> §7${z.max.x},${z.max.y},${z.max.z}`);
  await showForm(player, new ActionFormData().title("§lConstruction zones").body(lines.join("\n") || "§7None.").button("§0OK"));
}

/** V2.8 read-only status (V2.9.1: the "Roles & status" page of the DEV panel in devpanel.js). */
export async function devPanel(player) {
  if (!isDev(player) && !isAdminPlayer(player)) return msg(player, "§cDEV only.");
  const st = roleState();
  const body = [
    `§bTierPvP §f${ADDON_VERSION} §8(Script API stable)`,
    `§7Online: §f${world.getAllPlayers().length}`,
    `§7Construction zones: §f${zones().length}`,
    `§7DEV: §f${R.roleList(st, CONFIG, "dev").map((e) => e.n).join(", ") || "-"}`,
    `§7BUILD: §f${R.roleList(st, CONFIG, "build").map((e) => e.n).join(", ") || "-"}`,
    "",
    "§8Read-only. DEV gives the DEV title; it never grants admin rights.",
  ].join("\n");
  await showForm(player, new ActionFormData().title("§b§lDev panel").body(body).button("§0OK"));
}

/**
 * /dev add <player> [dev|mod] | /dev role <player> <dev|mod> | /dev remove <player> | /dev list
 * Admins only (checked server-side). V2.12: `add` without a role asks DEV or MODERATOR.
 */
export function devCommand(player, action, name, role = undefined) {
  if (!action) return devPanel(player);
  if (!isAdminPlayer(player)) return msg(player, "§cOnly admins can manage staff.");
  if (action === "list") {
    const l = R.staffList(roleState(), CONFIG);
    return msg(player, `${tsaListLine(liveTsa())}\n` + (l.length ? `§bSTAFF (${l.length}): §f${l.map((e) => `${e.n} ${e.role === "dev" ? "§b[DEV]" : "§3[MODERATOR]"}${e.fixed ? " §8(config)" : ""}§f`).join("§7, §f")}` : "§7No staff yet. §8/dev add <player> dev|mod")); // V2.13: + TEMP SUBSTITUTE ADMIN line
  }
  if (typeof name !== "string" || !name.trim()) return msg(player, `§cUsage: /dev ${action} <player>${action === "remove" ? "" : " dev|mod"}`);
  const who = name.trim();
  const want = role === "mod" || role === "moderator" ? "mod" : role === "dev" ? "dev" : "";
  if (action === "add" || action === "role") {
    if (!want) return pickStaffRole(player, who);
    const r = changeStaffRole(player, who, want);
    return msg(player, r.ok ? `§a${r.text}` : `§c${r.text}`);
  }
  // remove: whichever staff role they have
  const cur = R.staffRoleOf(roleState(), CONFIG, who);
  if (!cur) return msg(player, `§c${who} is not DEV or MODERATOR.`);
  const r = changeRole(player, "remove", cur, who);
  msg(player, r.ok ? `§a${r.text}` : `§c${r.text}`);
}

/** V2.12: the admin picks DEV or MODERATOR for `name` (form). */
async function pickStaffRole(admin, name) {
  const cur = R.staffRoleOf(roleState(), CONFIG, name);
  const f = new ActionFormData()
    .title(`§lStaff role: ${name}`)
    .body(`§7Now: ${cur ? R.ROLE_LABEL[cur] : "§8no staff role"}\n\n§bDEV§7: DEV panel (diagnostics, dev utilities), build tools, Custom Kit Lab.\n§3MODERATOR§7: moderator panel (recover stuck players, send to lobby), build tools, Custom Kit Lab.\n§8Neither gets ADMIN: no approving / publishing kits, no Elo or data tools, no Death Note.`)
    .button("§bDEV", "textures/items/diamond")
    .button("§3MODERATOR", "textures/items/iron_sword")
    .button("§0Cancel");
  const res = await showForm(admin, f);
  if (!res || res.canceled || res.selection === undefined || res.selection > 1 || !isAdminPlayer(admin)) return;
  const r = changeStaffRole(admin, name, res.selection === 0 ? "dev" : "mod");
  msg(admin, r.ok ? `§a${r.text}` : `§c${r.text}`);
}

/** Admin Panel > Roles & construction. `guard` re-checks admin after every form. */
export async function rolesMenu(admin, guard = () => true) {
  if (!isAdminPlayer(admin) || !guard()) return;
  const st = roleState();
  const devs = R.roleList(st, CONFIG, "dev");
  const mods = R.roleList(st, CONFIG, "mod");
  const builders = R.roleList(st, CONFIG, "build");
  const form = new ActionFormData()
    .title("§lRoles & construction")
    .body("§7ADMIN is set in config.js only (never in game).\n§bDEV§7 (developer): titles §d§lCREATIVE MIND§r§7 + DEV, DEV panel, build tools - no admin rights. §aBUILD§7: build in construction zones + Build Panel.\n§8Changes apply at once and are saved in the world.")
    .button(`§0Developers §8(${devs.length})\n§8CREATIVE MIND - add / remove / change`, "textures/items/diamond")
    .button(`§0Moderators §8(${mods.length})\n§8MODERATOR - add / remove / change`, "textures/items/iron_sword")
    .button(`§0Builders §8(${builders.length})\n§8Add / remove BUILD`, "textures/items/brick")
    .button(`§0Construction zones §8(${zones().length})\n§8Add here / remove`, "textures/items/map_filled")
    .button("§0Back");
  const res = await showForm(admin, form);
  if (!res || res.canceled || res.selection === undefined || !guard()) return;
  if (res.selection === 0) return roleListMenu(admin, "dev", guard);
  if (res.selection === 1) return roleListMenu(admin, "mod", guard);
  if (res.selection === 2) return roleListMenu(admin, "build", guard);
  if (res.selection === 3) return zonesMenu(admin, guard);
  return "back";
}

async function roleListMenu(admin, role, guard) {
  const list = R.roleList(roleState(), CONFIG, role);
  const label = R.ROLE_LABEL[role] ?? role.toUpperCase();
  const form = new ActionFormData().title(`§l${label}`).body(`§7${list.length} player(s). §8(config) entries can't be removed in game.`);
  form.button(`§0Add ${label}...\n§8Online player or a typed name`, "textures/ui/color_plus");
  for (const e of list) form.button(`§0${e.n}${e.fixed ? " §8(config)" : ""}\n§8${e.fixed ? "fixed" : `added by ${e.by} - tap to remove`}`);
  form.button("§0Back");
  const res = await showForm(admin, form);
  if (!res || res.canceled || res.selection === undefined || !guard()) return;
  if (res.selection === 0) {
    const online = world.getAllPlayers().map((p) => p.name);
    const m = new ModalFormData().title(`§lAdd ${label}`).dropdown("Online player", ["(type a name below)", ...online]).textField("...or a name (online or offline)", "Steve");
    const r = await showForm(admin, m);
    if (!r || r.canceled || !guard()) return;
    const pick = Number(r.formValues?.[0] ?? 0);
    const typed = String(r.formValues?.[1] ?? "").trim();
    const name = typed || (pick > 0 ? online[pick - 1] : "");
    const out = changeRole(admin, "add", role, name);
    msg(admin, out.ok ? `§a${out.text}` : `§c${out.text}`);
    return roleListMenu(admin, role, guard);
  }
  const e = list[res.selection - 1];
  if (!e) return rolesMenu(admin, guard);
  if (e.fixed) {
    msg(admin, `§7${e.n} has ${label} from config.js.`);
    return roleListMenu(admin, role, guard);
  }
  const staff = R.STAFF_ROLES.includes(role);
  const other = role === "dev" ? "mod" : "dev";
  const cf = new ActionFormData().title(`§l${e.n}`).body(`§f${e.n} §7has ${label}. Removing or changing it never touches their Elo, stats, quests or cosmetics.`).button("§4Remove");
  if (staff) cf.button(`§0Change to ${R.ROLE_LABEL[other]}`);
  cf.button("§0Cancel");
  const ok = await showForm(admin, cf);
  if (!ok || ok.canceled || ok.selection === undefined || !guard()) return roleListMenu(admin, role, guard);
  if (staff && ok.selection === 1) {
    const ch = changeStaffRole(admin, e.n, other);
    msg(admin, ch.ok ? `§a${ch.text}` : `§c${ch.text}`);
    return roleListMenu(admin, role, guard);
  }
  if (ok.selection !== 0) return roleListMenu(admin, role, guard);
  const out = changeRole(admin, "remove", role, e.n);
  msg(admin, out.ok ? `§a${out.text}` : `§c${out.text}`);
  return roleListMenu(admin, role, guard);
}

async function zonesMenu(admin, guard) {
  const list = zones();
  const form = new ActionFormData().title("§lConstruction zones").body("§7Builders can only build inside these. A zone can never touch the lobby, the annex, the AFK garden or an arena.");
  form.button("§0Add a zone here...\n§8Centred on you", "textures/ui/color_plus");
  for (const z of list) form.button(`§0${z.name}${z.fixed ? " §8(config)" : ""}\n§8${z.min.x},${z.min.z} -> ${z.max.x},${z.max.z}${z.fixed ? "" : " - tap to remove"}`);
  form.button("§0Back");
  const res = await showForm(admin, form);
  if (!res || res.canceled || res.selection === undefined || !guard()) return;
  if (res.selection === 0) {
    const sizes = [32, 64, 96, 128];
    const m = new ModalFormData().title("§lNew construction zone").textField("Name", "Build site").dropdown("Size", sizes.map((n) => `${n} x ${n}`), { defaultValueIndex: 1 });
    const r = await showForm(admin, m);
    if (!r || r.canceled || !guard()) return;
    const why = addZone(admin, String(r.formValues?.[0] ?? "").replace(/§./g, "").trim().slice(0, 32), admin.location, sizes[Number(r.formValues?.[1] ?? 1)] / 2);
    msg(admin, why ? `§c${why}` : "§aConstruction zone added.");
    return zonesMenu(admin, guard);
  }
  const z = list[res.selection - 1];
  if (!z) return rolesMenu(admin, guard);
  if (z.fixed) {
    msg(admin, "§7This zone comes from config.js.");
    return zonesMenu(admin, guard);
  }
  const ok = await showForm(admin, new ActionFormData().title("§lRemove zone?").body(`§f${z.name}§7: builders can no longer build there. Blocks already built stay.`).button("§4Remove").button("§0Cancel"));
  if (!ok || ok.canceled || ok.selection !== 0 || !guard()) return zonesMenu(admin, guard);
  const why = removeZone(admin, z.id);
  msg(admin, why ? `§c${why}` : "§aZone removed.");
  return zonesMenu(admin, guard);
}


