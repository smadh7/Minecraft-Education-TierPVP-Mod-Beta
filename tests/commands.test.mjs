// Runs registerCommands() against a fake CustomCommandRegistry that enforces the
// engine's registration rules, so a bad definition can't silently break /commands.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerCommands } from "../packs/TierPVP_BP/scripts/commands.js";

test("custom commands satisfy the engine's registration rules", () => {
  const enums = new Map();
  const cmds = [];
  const reg = {
    registerEnum(name, values) {
      assert.match(name, /^tpvp:[a-z_]+$/);
      assert.ok(values.length > 0 && values.every((v) => /^[a-z0-9_]+$/.test(v)), `enum ${name} values`);
      enums.set(name, values);
    },
    registerCommand(def, cb) {
      assert.match(def.name, /^tpvp:[a-z]+$/, "namespaced lowercase name");
      assert.equal(typeof cb, "function");
      assert.ok(def.description?.length > 0);
      const m = def.mandatoryParameters ?? [];
      const o = def.optionalParameters ?? [];
      assert.ok(m.length + o.length <= 8, `${def.name}: too many params`);
      for (const p of [...m, ...o]) {
        if (p.type === "Enum" || String(p.type).toLowerCase().includes("enum")) assert.ok(enums.has(p.name), `${def.name}: enum param ${p.name} not registered`);
      }
      assert.equal(def.cheatsRequired, false, `${def.name} must work without cheats`);
      cmds.push(def.name);
    },
  };
  registerCommands(reg);
  for (const c of ["c", "duel", "accept", "deny", "queue", "leave", "ffa", "spawn", "stats", "leaderboard", "tiers", "setup"]) assert.ok(cmds.includes(`tpvp:${c}`), `missing /${c}`);
  assert.equal(new Set(cmds).size, cmds.length, "duplicate command");
});

test("tiered chat strips colour codes and joins words", async () => {
  const { formatChat } = await import("../packs/TierPVP_BP/scripts/commands.js");
  assert.equal(formatChat(["gg", "well", undefined, "played"]), "gg well played");
  assert.equal(formatChat(["§4fake", "§l[HT1]"]), "fake [HT1]");
  assert.equal(formatChat([""]), "");
  assert.equal(formatChat(["x".repeat(500)]).length, 200);
});
