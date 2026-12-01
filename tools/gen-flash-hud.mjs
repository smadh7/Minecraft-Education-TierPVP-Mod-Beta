// V2.10: writes the Victory Flash screen-effect HUD element into
// packs/TierPVP_RP/ui/hud_screen.json from scripts/flashfx.js (the single
// source of the title tokens). Idempotent:  node tools/gen-flash-hud.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { hudFxElement, FX_MARK } from "../packs/TierPVP_BP/scripts/flashfx.js";

const file = new URL("../packs/TierPVP_RP/ui/hud_screen.json", import.meta.url);
export function buildHud(ui) {
  const out = structuredClone(ui);
  out.tpvp_flash_fx = hudFxElement();
  // The vanilla centre title never shows an overlay title.
  const b = out.hud_title_text.bindings[1];
  const check = `((#hud_title_text_string - '${FX_MARK}') = #hud_title_text_string)`;
  if (!b.source_property_name.includes(FX_MARK)) b.source_property_name = `(${b.source_property_name} and ${check})`;
  const ins = out.root_panel.modifications.find((m) => m.operation === "insert_back" && m.array_name === "controls");
  if (!ins.value.some((v) => "tpvp_flash_fx@hud.tpvp_flash_fx" in v)) ins.value.push({ "tpvp_flash_fx@hud.tpvp_flash_fx": {} });
  return out;
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const ui = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify(buildHud(ui), null, 2) + "\n");
  console.log("hud_screen.json: tpvp_flash_fx written");
}
