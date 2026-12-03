# Tier PvP v2.13.1 "Elytra Fix"

**Install:** download **`TierPVP-v2.13.1.mcaddon`** and double-click it, then open your existing world. The pack UUIDs are the same; **install BOTH packs**. No data migration, nothing is reset. This includes everything from V2.13.0 (TEMP SUBSTITUTE ADMIN, quest Elo, Victory Flash polish).

## Fixed
- **Kit elytra late / not equipping** (Mace and Spear, PERMA ELY and FIREWORKS): the elytra sometimes appeared late, or could not be put on until you ate, changed slot or moved an item.
  - **Cause:** the elytra was written in the same tick as the whole kit hand-out (inventory wipe, `/clear`, game-mode switch, potion commands, teleport). The client didn't pick up that slot until its next inventory resync.
  - **Fix:** the elytra is now handed out one tick (50 ms) later as its own change, together with the chestplate it swaps with. It is done once, never duplicated, never over another item, and cancelled by death, rejoining or a kit switch.
  - Kit layouts, armour, refills, inventory saving and Elo are unchanged.

Simulation tests only (726 tests). **Not tested in Minecraft Education yet.** Please run the in-game check in [CHANGELOG.md](https://github.com/smadh7/Minecraft-Education-TierPVP-Mod-Beta/blob/v2.13.1/docs/CHANGELOG.md).
