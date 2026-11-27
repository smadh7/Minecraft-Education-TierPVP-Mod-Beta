// V2.3 portable save transfer: codec, parts, books, validation, import plan,
// and an end-to-end import into a (mocked) destination world through the
// real data.js / transferui.js code. Each test file runs in its own process,
// so the storage below is the destination world for this whole file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { world } from "@minecraft/server";

const store = new Map();
world.getDynamicPropertyIds = () => [...store.keys()];
world.getDynamicProperty = (k) => store.get(k);
world.setDynamicProperty = (k, v) => (v === undefined ? store.delete(k) : store.set(k, v));

// ---- destination world (B) --------------------------------------------------
// "-4294967295" is the first player of MANY worlds: here it is Builder, who
// must NOT be merged with world A's "-4294967295" (MADHUP).
const B = {
  "tpvp:p:-4294967295": { id: "-4294967295", name: "Builder", elo: 1210, peak: 1300, kills: 40, deaths: 30, wins: 3, losses: 2, games: 75, streak: 1, bestStreak: 6, kits: { sword: { e: 1200, k: 40, d: 30, w: 3, l: 2, g: 75 } }, settings: { hints: true, hud: false }, schema: 2, placed: true, seenV22: true },
  "tpvp:p:-55": { id: "-55", name: "Steve", elo: 750, peak: 750, kills: 0, deaths: 0, wins: 0, losses: 0, games: 0, streak: 0, bestStreak: 0, kits: {}, settings: { hints: true, hud: true }, schema: 2, placed: false },
  "tpvp:p:-66": { id: "-66", name: "Alex", elo: 1500, peak: 1520, kills: 200, deaths: 100, wins: 20, losses: 10, games: 330, streak: 0, bestStreak: 9, kits: {}, settings: { hints: false, hud: true }, schema: 2, placed: true, bestRank: 6 },
};
for (const [k, v] of Object.entries(B)) store.set(k, JSON.stringify(v));
store.set("tpvp:t:-66", 5000);
store.set("tpvp:settings", JSON.stringify({ ffaEnabled: false, duelsEnabled: true, practiceEnabled: true, practiceDifficulty: "hard", practiceDamagePct: 100, practiceHealthPct: 100, boxingHits: 30 }));
store.set("tpvp:arenas", "MAP-CONFIG-OF-B"); // map config: must never be touched

// ---- source world (A), exactly as V2.2.1 stores profiles --------------------
const A_PROFILES = [
  { id: "-4294967295", name: "MADHUP", elo: 2140, peak: 2200, kills: 900, deaths: 300, wins: 120, losses: 40, games: 1360, streak: 4, bestStreak: 31, kits: { sword: { e: 2100, k: 500, d: 150, w: 60, l: 20, g: 730 }, crystal: { e: 2250, k: 400, d: 150, w: 60, l: 20, g: 630 } }, settings: { hints: false, hud: true, animal: "wolf" }, combatLogs: 1, clTimes: [1700000000000], practice: { w: 30, l: 3, boss: 5, best: { hard: 12.5 } }, bestRank: 10, schema: 2, placed: true, seenV21: true, seenV22: true },
  { id: "-8589934591", name: "Steve", elo: 1320, peak: 1400, kills: 150, deaths: 120, wins: 10, losses: 12, games: 292, streak: 0, bestStreak: 7, kits: { sword: { e: 1300, k: 150, d: 120, w: 10, l: 12, g: 292 } }, settings: { hints: true, hud: true }, schema: 2, placed: true },
  { id: "-12884901887", name: "Alex", elo: 1700, peak: 1750, kills: 400, deaths: 150, wins: 40, losses: 15, games: 605, streak: 2, bestStreak: 12, kits: {}, settings: { hints: true, hud: true }, schema: 2, placed: true },
  // V2.0-era profile (no schema / placed): migrated on import
  { id: "-17179869183", name: "OldTimer", elo: 1100, peak: 1180, kills: 50, deaths: 60, wins: 2, losses: 5, games: 117, streak: 0, bestStreak: 4, kits: { uhc: { e: 1080, k: 50, d: 60, w: 2, l: 5, g: 117 } }, settings: { hints: true } },
];
const A_PLAYTIME = { "-4294967295": 360000, "-8589934591": 7200, "-12884901887": 3000, "-17179869183": 600 };
const A_SETTINGS = { ffaEnabled: true, duelsEnabled: true, practiceEnabled: false, practiceDifficulty: "normal", practiceDamagePct: 80, practiceHealthPct: 120, boxingHits: 50, eventsEnabled: true };

const T = await import("../packs/TierPVP_BP/scripts/transfer.js");
const data = await import("../packs/TierPVP_BP/scripts/data.js");
const pt = await import("../packs/TierPVP_BP/scripts/playtime.js");
const ui = await import("../packs/TierPVP_BP/scripts/transferui.js");
const { CONFIG, ADDON_VERSION } = await import("../packs/TierPVP_BP/scripts/config.js");
const { settings } = await import("../packs/TierPVP_BP/scripts/settings.js");
const { migrateProfile, applyV22Defaults } = await import("../packs/TierPVP_BP/scripts/migrate.js");

const ENV = { migrate: (r) => { const p = migrateProfile(r, CONFIG.elo).profile; applyV22Defaults(p); return p; }, eloCfg: CONFIG.elo };
const exportA = (extra = {}) => T.buildExport({ profiles: A_PROFILES, playtime: A_PLAYTIME, settings: A_SETTINGS, id: "a1b2c", app: ADDON_VERSION, schema: 2, label: "World A", by: "MADHUP", at: "2026-11-26T10:00:00.000Z", ...extra });

// -----------------------------------------------------------------------------
test("LZ codec: exact round trip (unicode, empty, large, fuzz) using only URL-safe letters", () => {
  const samples = ["", "a", "héllo §6colour ✓ 日本語 🙂", JSON.stringify(A_PROFILES), "x".repeat(100000)];
  for (let i = 0; i < 150; i++) samples.push(Array.from({ length: (i * 37) % 700 }, (_, j) => String.fromCharCode((i * 7919 + j * 104729) % 0xd7ff)).join(""));
  for (const s of samples) {
    const c = T.lzCompress(s);
    assert.match(c, /^[A-Za-z0-9_-]*$/);
    assert.equal(T.lzDecompress(c), s);
  }
  assert.equal(T.lzDecompress("not valid!"), null);
});

test("parts: each part fits its box, checksummed, accepted in any order / with junk around", () => {
  const { payload, parts } = T.encodeExport(exportA(), 100);
  assert.ok(parts.length > 3);
  for (const p of parts) assert.ok(p.length <= 100, `part too long: ${p.length}`);
  const shuffled = [...parts].reverse();
  const text = `Copied from chat:\n${shuffled.slice(0, 3).join("\n\n")}   ${shuffled.slice(3).join("")} trailing words`;
  const { parts: found, bad } = T.parseParts(text);
  assert.equal(bad, 0);
  const st = T.addToStage(undefined, found).stage;
  assert.deepEqual(T.missingParts(st), []);
  assert.equal(T.assemble(st), payload);
});

test("parts: a cut-off or mistyped part is rejected by its checksum and reported missing", () => {
  const { parts } = T.encodeExport(exportA(), 100);
  const broken = parts[2].slice(0, -1) + (parts[2].endsWith("A") ? "B" : "A");
  const cut = parts[4].slice(0, 60);
  const r = T.parseParts([...parts.filter((_, i) => i !== 2 && i !== 4), broken, cut].join(" "));
  assert.equal(r.bad, 2);
  const st = T.addToStage(undefined, r.parts).stage;
  assert.deepEqual(T.missingParts(st), [3, 5]);
  assert.equal(T.assemble(st), undefined);
});

test("stage: duplicates are counted, parts of another export are kept apart", () => {
  const a = T.encodeExport(exportA(), 100).parts;
  const b = T.encodeExport(exportA({ id: "zzzzz" }), 100).parts;
  let r = T.addToStage(undefined, T.parseParts(a.slice(0, 5).join(" ")).parts);
  assert.equal(r.added, 5);
  r = T.addToStage(r.stage, T.parseParts(a.slice(3, 7).join(" ")).parts);
  assert.equal(r.added, 2);
  assert.equal(r.dup, 2);
  r = T.addToStage(r.stage, T.parseParts(b[0]).parts);
  assert.deepEqual(r.other, [`zzzzz/${b.length}`]);
  assert.equal(r.stage?.id, "a1b2c");
});

test("books: <= 256 chars per page, <= 50 pages, whole parts per book, any book order", () => {
  const many = [];
  for (let i = 0; i < 300; i++) many.push({ ...A_PROFILES[i % 4], id: `-${1000 + i}`, name: `Player_${i}`, elo: 750 + ((i * 37) % 1500) });
  const exp = T.buildExport({ profiles: many, playtime: {}, settings: A_SETTINGS, id: "b00k5", app: ADDON_VERSION, schema: 2 });
  const { payload, parts } = T.encodeExport(exp, T.BOOK_PART_LEN);
  const books = T.partsToBooks(parts);
  assert.ok(books.length >= 1);
  for (const pages of books) {
    assert.ok(pages.length <= 50);
    for (const pg of pages) assert.ok(pg.length <= 256);
  }
  let stage;
  for (const pages of [...books].reverse()) {
    const r = T.parseParts(T.bookText([pages]));
    assert.equal(r.bad, 0, "a book must only hold whole parts");
    stage = T.addToStage(stage, r.parts).stage;
  }
  assert.equal(T.assemble(stage), payload);
});

test("paper lore route: 20 lines x 50 chars round trip", () => {
  const { parts } = T.encodeExport(exportA(), T.PAPER_PART_LEN);
  for (const p of parts) {
    const lore = T.partToLore(p);
    assert.ok(lore.length <= 20 && lore.every((l) => l.length <= 50));
    assert.equal(T.loreToText(lore), p);
  }
});

test("export is read-only: inputs are never modified", () => {
  const frozen = structuredClone(A_PROFILES);
  const deepFreeze = (o) => (Object.values(o).forEach((v) => v && typeof v === "object" && deepFreeze(v)), Object.freeze(o));
  deepFreeze(frozen);
  const exp = T.buildExport({ profiles: frozen, playtime: Object.freeze({ ...A_PLAYTIME }), settings: Object.freeze({ ...A_SETTINGS }), id: "r0r0r", app: "x", schema: 2 });
  exp.profiles[0].elo = 1;
  assert.equal(frozen[0].elo, 2140);
});

test("export carries format version, add-on version, date, checksum and everything needed", () => {
  const exp = exportA();
  assert.equal(exp.f, T.TRANSFER_FORMAT);
  assert.equal(exp.v, T.TRANSFER_VERSION);
  assert.equal(exp.app, ADDON_VERSION);
  assert.equal(exp.at, "2026-11-26T10:00:00.000Z");
  assert.equal(typeof exp.sum, "number");
  assert.equal(exp.profiles.length, 4);
  assert.deepEqual(exp.profiles[0].kits, A_PROFILES[0].kits); // per-kit Elo
  assert.equal(exp.playtime["-4294967295"], 360000);
  assert.equal(exp.settings.boxingHits, 50);
});

test("validation: corrupt profiles are rejected one by one, the rest imports", () => {
  const bad = [
    ...A_PROFILES,
    { id: "-1", name: "Hacker", elo: "9999" },
    { id: "-2", name: "Neg", elo: 1000, kills: -5 },
    { id: "-3", name: "Huge", elo: 1e9 },
    { id: "bad id!", name: "X", elo: 1000 },
    { id: "-4", elo: 1000 },
    null,
    "string",
  ];
  const exp = T.buildExport({ profiles: bad, playtime: A_PLAYTIME, settings: A_SETTINGS, id: "c0rr7", app: "x", schema: 2 });
  const v = T.validateExport(exp, ENV);
  assert.equal(v.ok, true);
  assert.equal(v.export.profiles.length, 4);
  assert.equal(v.invalid, 7);
  // old schema profile was migrated (placed, schema 2) and kept all stats
  const old = v.export.profiles.find((p) => p.name === "OldTimer");
  assert.equal(old.schema, 2);
  assert.equal(old.placed, true);
  assert.equal(old.kills, 50);
  assert.equal(old.kits.uhc.e, 1080);
});

test("validation: wrong checksum, newer format, foreign data are refused", () => {
  const exp = exportA();
  assert.equal(T.validateExport({ ...exp, profiles: exp.profiles.slice(1) }, ENV).ok, false);
  const newer = T.validateExport({ ...exp, v: T.TRANSFER_VERSION + 1 }, ENV);
  assert.equal(newer.ok, false);
  assert.match(newer.errors[0], /newer TierPvP/);
  assert.equal(T.validateExport({ hello: 1 }, ENV).ok, false);
  assert.equal(T.decodePayload("garbage%%").ok, false);
});

test("plan: matched by NAME (ids differ per world); never merges different players with the same id", () => {
  const v = T.validateExport(exportA(), ENV);
  const dest = { profiles: Object.values(B), playtime: { "-66": 5000 } };
  const plan = T.planImport(v.export, dest, { policy: "skip", eloCfg: CONFIG.elo });
  const by = Object.fromEntries(plan.items.map((i) => [i.incoming.name, i]));
  assert.equal(by.MADHUP.action, "new");
  assert.notEqual(by.MADHUP.targetId, "-4294967295", "Builder owns that id in this world");
  assert.match(by.MADHUP.targetId, /^imp-a1b2c-/);
  assert.equal(by.Steve.action, "fill"); // known here, never played
  assert.equal(by.Steve.targetId, "-55");
  assert.equal(by.Alex.action, "keep"); // played in both worlds: kept by default
  assert.equal(by.OldTimer.action, "new");
  assert.equal(by.Alex.playtimeTo, 5000, "playtime is never lowered");
  assert.equal(by.MADHUP.playtimeTo, 360000);
});

test("plan: conflict policies replace / higher; existing id, name and once-only flags are kept", () => {
  const v = T.validateExport(exportA(), ENV);
  const dest = { profiles: Object.values(B), playtime: {} };
  const rep = T.planImport(v.export, dest, { policy: "replace", eloCfg: CONFIG.elo });
  const alex = rep.items.find((i) => i.incoming.name === "Alex");
  assert.equal(alex.action, "replace");
  const w = T.profileToWrite(alex, "a1b2c", "t");
  assert.equal(w.id, "-66");
  assert.equal(w.elo, 1700);
  assert.equal(w.bestRank, 6);
  const hi = T.planImport(v.export, { profiles: [{ ...B["tpvp:p:-66"], elo: 1800 }], playtime: {} }, { policy: "higher", eloCfg: CONFIG.elo });
  assert.equal(hi.items.find((i) => i.incoming.name === "Alex").action, "keep");
});

test("settings: only known server settings with valid values are imported", () => {
  assert.deepEqual(T.cleanSettings({ ffaEnabled: false, evil: "x", practiceDamagePct: -1, practiceDifficulty: "§cbad", boxingHits: 30 }), { ffaEnabled: false, boxingHits: 30 });
});

test("size: realistic profiles compress to well under 200 characters each", () => {
  const many = [];
  for (let i = 0; i < 500; i++) many.push({ ...structuredClone(A_PROFILES[i % 4]), id: `-${4294967295 * (i + 1)}`, name: `Player${i}`, elo: 750 + ((i * 37) % 1500), kills: (i * 13) % 900 });
  const exp = T.buildExport({ profiles: many, playtime: Object.fromEntries(many.map((p, i) => [p.id, i * 60])), settings: A_SETTINGS, id: "s1z3s", app: ADDON_VERSION, schema: 2 });
  const { payload } = T.encodeExport(exp, 100);
  const perProfile = payload.length / many.length;
  assert.ok(perProfile < 200, `${perProfile.toFixed(0)} chars per profile`);
  const books = T.partsToBooks(T.makeParts(payload, exp.id, T.BOOK_PART_LEN));
  console.log(`# size: 500 profiles -> ${payload.length} chars (${perProfile.toFixed(0)}/profile), ${books.length} book(s), ${T.makeParts(payload, exp.id, 100).length} copy boxes`);
});

// -----------------------------------------------------------------------------
//  End to end in the destination world (real data.js / transferui.js)
// -----------------------------------------------------------------------------
const snapshotProfiles = () => Object.fromEntries([...store].filter(([k]) => k.startsWith("tpvp:p:")).map(([k, v]) => [k, JSON.parse(v)]));

test("collectExport (the /export code) does not change world storage", () => {
  // V2.4: loading the profiles runs the one-time, additive V2.4 migration
  // (world load, not the export) - load first, then check the export itself.
  data.allProfiles();
  const before = new Map(store);
  const exp = ui.collectExport("MADHUP", "B");
  assert.equal(exp.profiles.length, 3);
  assert.equal(exp.playtime["-66"], 5000);
  for (const [k, v] of before) if (!k.startsWith("tpvp:bak:pre_v2_2")) assert.equal(store.get(k), v, `${k} changed`);
});

test("import end to end: code -> preview -> apply; backup first; map config + other settings untouched", () => {
  const { parts } = T.encodeExport(exportA(), 100);
  const { groups, bad } = ui.groupParts([parts.join("\n")], undefined);
  assert.equal(bad, 0);
  assert.equal(groups.length, 1);
  const v = ui.readGroup(groups[0]);
  assert.equal(v.ok, true);
  const dest = { profiles: data.allProfiles(), playtime: Object.fromEntries(data.allProfiles().map((p) => [p.id, pt.storedPlaytime(p.id)])) };
  const plan = T.planImport(v.export, dest, { policy: "skip", eloCfg: CONFIG.elo });
  const res = ui.applyImport("MADHUP", v.export, plan, false);
  assert.equal(res.written, 3); // MADHUP + OldTimer new, Steve filled; Alex kept
  assert.ok(data.backupExists("before_import"));
  assert.equal(data.readBackup("before_import").length, 3);
  const builder = data.getProfile("-4294967295");
  assert.equal(builder.name, "Builder");
  assert.equal(builder.elo, 1210, "a different player with the same id is untouched");
  const alex = data.getProfile("-66");
  assert.equal(alex.elo, 1500, "conflict kept (default policy)");
  const steve = data.getProfile("-55");
  assert.equal(steve.elo, 1320);
  assert.equal(steve.name, "Steve");
  const mad = data.findProfileByName("MADHUP");
  assert.equal(mad.elo, 2140);
  assert.equal(mad.kits.crystal.e, 2250);
  assert.equal(mad.imp.link, true);
  assert.equal(pt.storedPlaytime(mad.id), 360000);
  assert.equal(store.get("tpvp:arenas"), "MAP-CONFIG-OF-B");
  assert.equal(settings().ffaEnabled, false, "server settings only imported on request");
  assert.equal(ui.importLedger().length, 1);
});

test("import is repeat-safe: importing the same export again changes nothing", () => {
  const before = snapshotProfiles();
  const ptBefore = pt.storedPlaytime(data.findProfileByName("MADHUP").id);
  const v = ui.readGroup(ui.groupParts([T.encodeExport(exportA(), 100).parts.join(" ")], undefined).groups[0]);
  const dest = { profiles: data.allProfiles(), playtime: Object.fromEntries(data.allProfiles().map((p) => [p.id, pt.storedPlaytime(p.id)])) };
  const plan = T.planImport(v.export, dest, { policy: "skip", eloCfg: CONFIG.elo });
  assert.equal(plan.counts.new, 0);
  assert.equal(plan.counts.same, 3);
  assert.equal(plan.counts.keep, 1);
  const res = ui.applyImport("MADHUP", v.export, plan, false);
  assert.equal(res.written, 0);
  assert.deepEqual(snapshotProfiles(), before);
  assert.equal(pt.storedPlaytime(data.findProfileByName("MADHUP").id), ptBefore);
});

test("an imported player is linked by name when they first join this world (stats + playtime move)", () => {
  const oldId = data.findProfileByName("MADHUP").id;
  const p = data.getProfile("-777000", "MADHUP");
  assert.equal(p.id, "-777000");
  assert.equal(p.elo, 2140);
  assert.equal(p.kills, 900);
  assert.equal(p.imp.link, false);
  assert.equal(store.has(`tpvp:p:${oldId}`), false);
  assert.ok(store.has("tpvp:p:-777000"));
  assert.equal(pt.storedPlaytime("-777000"), 360000);
  assert.equal(store.has(`tpvp:t:${oldId}`), false);
  // a second join does not create anything new
  assert.equal(data.getProfile("-777000", "MADHUP"), p);
  assert.equal(data.allProfiles().filter((q) => q.name === "MADHUP").length, 1);
});

test("import with server settings: imported values win, unknown keys are ignored", () => {
  const v = T.validateExport(exportA({ id: "s3tt5" }), ENV);
  const plan = T.planImport(v.export, { profiles: data.allProfiles(), playtime: {} }, { policy: "skip", eloCfg: CONFIG.elo });
  ui.applyImport("MADHUP", v.export, plan, true);
  assert.equal(settings().ffaEnabled, true);
  assert.equal(settings().boxingHits, 50);
  assert.equal(store.get("tpvp:arenas"), "MAP-CONFIG-OF-B");
  const ledger = ui.importLedger();
  assert.equal(ledger.at(-1).settingsBefore.ffaEnabled, false, "old settings kept for undo");
});

test("commands: /export and /import are MADHUP-only and registered", () => {
  const src = readFileSync(new URL("../packs/TierPVP_BP/scripts/commands.js", import.meta.url), "utf8");
  for (const c of ["export", "import", "event"]) assert.match(src, new RegExp(`def\\("${c}"[\\s\\S]{0,400}?canAdmin\\(player\\)`), `/${c} must check canAdmin`);
  const tui = readFileSync(new URL("../packs/TierPVP_BP/scripts/transferui.js", import.meta.url), "utf8");
  // every UI step re-checks the permission
  assert.ok((tui.match(/guard\(player\)/g) ?? []).length >= 10);
  assert.match(tui, /writeBackup\("before_import"\)[\s\S]*importProfile/);
});
