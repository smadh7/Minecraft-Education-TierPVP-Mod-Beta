// =============================================================================
//  Regenerates tests/fixtures/world-<tag>.json: a "world" (its dynamic
//  properties) saved by the REAL code of an older release. Each release's
//  complete add-on (git archive <tag>) is loaded in tests/harness, players
//  join, get realistic progress through that release's own getProfile/save,
//  play for a while and leave; then the world is closed.
//    node tools/make-persistence-fixtures.mjs            (all tags below)
//  Needs the git tags locally (git fetch --tags).
// =============================================================================
import { execSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, copyFileSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const session = path.join(root, "tests/harness/session.mjs");
const outDir = path.join(root, "tests/fixtures");
mkdirSync(outDir, { recursive: true });

export const HOST = ["-4294967295", "HostStudent"];
export const GUEST = ["-8589934591", "GuestStudent"];
export const OFFLINE = ["-12884901887", "OfflineStudent"];

const core = {
  elo: 1234, peak: 1300, kills: 87, deaths: 40, wins: 22, losses: 9, games: 31, streak: 3, bestStreak: 11, combatLogs: 1, bestRank: 6,
  "kits.sword": { e: 1100, k: 30, d: 10, w: 8, l: 2, g: 10 },
  "kits.mace": { e: 980, k: 12, d: 9, w: 3, l: 4, g: 7 },
  "kits.trapper": { e: 1010, k: 5, d: 2, w: 1, l: 0, g: 3 },
  practice: { w: 5, l: 2, boss: 1, best: { sword: 1200 } },
  "settings.animal": "wolf", "settings.hints": false,
};
const v24 = {
  mace: "noely", spear: "fireworks",
  cos: { title: "unstoppable", flash: "button", titles: ["unstoppable", "button_man", "hired_killer"], flashes: ["button"], companion: "", companions: [] },
  quests: { active: "duelist", prog: { duelist: { w: 2 } }, done: ["first_blood"], claimed: ["first_blood"], started: { duelist: 1700000000000 } },
  layouts: { sword: { 0: 1, 1: 0 }, "mace:noely": { 2: 8 } },
  secret: { buttons: ["red", "green"] },
};
const v25 = {
  "secret.eggs": ["vault"],
  clutch: { rating: 1040, peak: 1065, wins: 12, losses: 3, streak: 2, bestStreak: 6, train: { a: 40, s: 31, best: 24 } },
  pk: { e: 900, m: 1500 },
};
const v27 = {
  feats: { best: 12, ms: { 3: 4, 5: 2, 10: 1 }, recent: [{ n: 12, kit: "sword", at: 1700000000000 }], kits: ["sword", "axe"], flawless: 1, slain: 0 },
  fx: { trail: "ember", trails: ["ember"], celebration: "firestorm", celebrations: ["firestorm"] },
};
const guest = { elo: 905, kills: 12, deaths: 15, games: 6, wins: 2, losses: 4, "kits.axe": { e: 905, k: 12, d: 15, w: 2, l: 4, g: 6 } };
const offline = { elo: 1500, peak: 1520, kills: 300, deaths: 120, games: 90, wins: 60, losses: 30, "kits.nethpot": { e: 1500, k: 200, d: 80, w: 60, l: 30, g: 90 } };

const TAGS = {
  "v2.3.0": { host: { ...core } },
  "v2.6.0": { host: { ...core, ...v24, ...v25 } },
  "v2.7.0": { host: { ...core, ...v24, ...v25, ...v27 } },
};

export function scenarioFor(tag) {
  const t = TAGS[tag];
  return {
    steps: [
      { tick: 30 },
      { join: OFFLINE },
      { tick: 40 },
      { mutate: { id: OFFLINE[0], set: offline } },
      { call: { module: "playtime.js", fn: "setPlaytime", args: [OFFLINE[0], 90000] } },
      { leave: OFFLINE[0] },
      { join: HOST },
      { join: GUEST },
      { tick: 100 },
      { mutate: { id: HOST[0], set: t.host } },
      { mutate: { id: GUEST[0], set: guest } },
      { call: { module: "playtime.js", fn: "setPlaytime", args: [HOST[0], 36000] } },
      { call: { module: "playtime.js", fn: "setPlaytime", args: [GUEST[0], 5400] } },
      { tick: 1300 },
      { leave: GUEST[0] },
      { leave: HOST[0] },
      { tick: 5 },
    ],
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  for (const tag of Object.keys(TAGS)) {
    const dir = mkdtempSync(path.join(tmpdir(), `tpvp-${tag}-`));
    execSync(`git archive ${tag} packs | tar -x -C "${dir}"`, { cwd: root });
    const world = path.join(dir, "world.json");
    const scen = path.join(dir, "scenario.json");
    writeFileSync(scen, JSON.stringify(scenarioFor(tag)));
    const r = spawnSync(process.execPath, [session, path.join(dir, "packs/TierPVP_BP/scripts"), scen], { env: { ...process.env, TPVP_WORLD: world }, encoding: "utf8" });
    if (r.status !== 0) throw new Error(`${tag}: ${r.stderr}`);
    copyFileSync(world, path.join(outDir, `world-${tag}.json`));
    rmSync(dir, { recursive: true, force: true });
    console.log(`fixture world-${tag}.json written`);
  }
}
