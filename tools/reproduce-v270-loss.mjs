// =============================================================================
//  Shows the V2.7.0 data-loss path next to V2.7.1 (simulation, see
//  tests/harness). Same world (tests/fixtures/world-v2.7.0.json), same
//  session: the first profile lookup happens while the stored data cannot
//  be read, then reads work again and a second player joins.
//    node tools/reproduce-v270-loss.mjs [tag=v2.7.0]
//  Needs the git tag locally (git fetch --tags).
// =============================================================================
import { execSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, copyFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const tag = process.argv[2] ?? "v2.7.0";
const session = path.join(root, "tests/harness/session.mjs");
const fixture = path.join(root, "tests/fixtures/world-v2.7.0.json");
const steps = [{ join: ["-4294967295", "HostStudent"] }, { tick: 30 }, { failReads: false }, { tick: 150 }, { join: ["-8589934591", "GuestStudent"] }, { tick: 200 }, { leave: "-8589934591" }, { leave: "-4294967295" }, { tick: 5 }];

function run(scripts, label) {
  const dir = mkdtempSync(path.join(tmpdir(), "tpvp-repro-"));
  const world = path.join(dir, "world.json");
  copyFileSync(fixture, world);
  const scen = path.join(dir, "s.json");
  writeFileSync(scen, JSON.stringify({ failReadsAtStart: true, steps }));
  const r = spawnSync(process.execPath, [session, scripts, scen], { env: { ...process.env, TPVP_WORLD: world }, encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr);
  const before = JSON.parse(readFileSync(fixture, "utf8"));
  const after = JSON.parse(readFileSync(world, "utf8"));
  console.log(`\n== ${label}`);
  for (const k of Object.keys(before).filter((k) => k.startsWith("tpvp:p:"))) {
    const a = JSON.parse(before[k]);
    const b = JSON.parse(after[k]);
    console.log(`${a.name.padEnd(15)} Elo ${a.elo} -> ${b.elo}   kills ${a.kills} -> ${b.kills}   kit ratings ${Object.keys(a.kits).length} -> ${Object.keys(b.kits).length}   titles ${a.cos.titles.length} -> ${b.cos.titles.length}`);
  }
}

const dir = mkdtempSync(path.join(tmpdir(), `tpvp-${tag}-`));
execSync(`git archive ${tag} packs | tar -x -C "${dir}"`, { cwd: root });
run(path.join(dir, "packs/TierPVP_BP/scripts"), `${tag} (released code)`);
run(path.join(root, "packs/TierPVP_BP/scripts"), "working tree (V2.7.1)");
