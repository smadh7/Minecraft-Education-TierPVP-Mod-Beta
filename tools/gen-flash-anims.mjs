// Writes packs/TierPVP_RP/animations/flash.animation.json from the single
// source of truth packs/TierPVP_BP/scripts/flashanims.js (V2.6).
// Usage: node tools/gen-flash-anims.mjs        (write)
//        node tools/gen-flash-anims.mjs --check (exit 1 if out of date)
import { readFileSync, writeFileSync } from "node:fs";
import { animationFile } from "../packs/TierPVP_BP/scripts/flashanims.js";

const out = new URL("../packs/TierPVP_RP/animations/flash.animation.json", import.meta.url);
// Keyframe vectors on one line (readable diffs).
const text = JSON.stringify(animationFile(), null, 2).replace(/\[\s+(-?[\d.]+),\s+(-?[\d.]+),\s+(-?[\d.]+)\s+\]/g, "[$1, $2, $3]") + "\n";
if (process.argv.includes("--check")) {
  let cur = "";
  try {
    cur = readFileSync(out, "utf8");
  } catch {}
  if (cur !== text) {
    console.error("flash.animation.json is out of date: run node tools/gen-flash-anims.mjs");
    process.exit(1);
  }
  console.log("flash.animation.json up to date");
} else {
  writeFileSync(out, text);
  console.log(`wrote ${out.pathname}`);
}
