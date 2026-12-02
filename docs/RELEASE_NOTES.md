# Tier PvP v2.11.0 "Victory Flash: every flash its own art, real Water Clutch fix"

**Install:** download **`TierPVP-v2.11.0.mcaddon`** and double-click it, then open your existing world. The pack UUIDs are the same as before.
- **Install BOTH packs** (the resource pack holds the new flash art and particles).
- **No data migration and nothing is reset.** Every stat, unlock, setting, vow and record is kept. The Ice Boat islands rebuild once in the background (wider turns; records kept).
- Stable Script API only (`@minecraft/server` 2.6.0, `server-ui` 2.0.0).

## New
- **Victory Flashes:** each of the 9 flashes gets its own palette, background, silhouette choreography, manga impact frames and finish.
  - **TRAIN CHOKE:** builds up with a choke silhouette, then shows the **real in-game train**.
  - **COLLAPSE:** throws block rubble.
  - **COSMIC:** the black hole has a dark core and a rotating disc (layered 2D).
  - **Dark-red impact:** a short, non-gore splat marks the victim's spot (FULL only).
  - FULL / SOFT / OFF still work everywhere, and nothing strobes.
- **Flash Elo:** on an eligible kill, watch the flash for 1 s and keep the full gain. If no flash is watched, 1 or 2 points (50/50) come off that kill's gain. It is never an extra loss and never affects the victim.
- **ALLOW SKIPPING VICTORY FLASHES:** a per-player setting (Flash menu). When it is off, the whole flash plays and JUMP, SNEAK and `/tpvp:skip` are blocked. Cutscenes can never be skipped.
- **Repeat kills:** the 3rd and later kill of the **same** player within 60 s gives 0 Elo. Nothing else is capped.
- **Binding Vows:**
  - easier goals;
  - a detail page before you accept (viewing never binds);
  - new **HEAVY SACRIFICE** pact for the Spear kit: Diamond Spear with Sharpness -1, and hunger drains 2.5× slower.
- **Spear kit:** the main spear is now **Netherite**.
- **Express Line:** 10 duel wins + one kill with the **Mace or Axe kit**.
- **Ice Boat:** every turn is wider (no corner cutting, every checkpoint still counts).

## Fixed
- **Water Clutch (root cause):** every pad's centre block is a **sea lantern**, and the bucket code treated it as a waterloggable block. Clicking it (look straight down from the start) made the add-on **refuse the bucket**: dry landing, -20. Full blocks are no longer misread, and one valid cell in your own lane is enough.
- **Server settings:** a damaged stored value is backed up instead of being overwritten with defaults.

Simulation tests only (630+ tests, soak runs from 1 to 20 players). **Not tested in Minecraft Education yet.** See the in-game checklist in [CHANGELOG.md](https://github.com/smadh7/Minecraft-Education-TierPVP-Mod-Beta/blob/v2.11.0/docs/CHANGELOG.md).
