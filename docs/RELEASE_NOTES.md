# Tier PvP v2.10.0 "Victory Flash: cinematic overhaul + SKIP"

**Install:** download **`TierPVP-v2.10.0.mcaddon`** and double-click it, then open your existing world. The pack UUIDs are the same as before.
- **Install BOTH packs.** The resource pack now holds the screen-effect frames.
- **There is no data migration and nothing is reset.** Every V2.9.2 feature, stat, unlock and setting is kept.
- Stable Script API only (`@minecraft/server` 2.6.0, `server-ui` 2.0.0).

## New
- **Victory Flash screen effects:**
  - full-screen anime-style frames: a diagonal wipe, impact frames, a neon-strip sweep, a silhouette of the defeated player, geometric shards and a VICTORY finish, with letterbox bars;
  - the frames are synced to each flash's hits;
  - the HUD is hidden while it plays and always comes back.
- **SKIP:** press **JUMP or SNEAK** (or type `/tpvp:skip`) while a flash plays. It only skips **your** view: the other player keeps watching, and the kill, rewards and Elo are unchanged. Cutscenes can never be skipped.
- **Screen effects setting** (Flash menu): FULL / SOFT (no impact frames) / OFF (camera only). No strobing at any setting.

Simulation tests only. **Not tested in Minecraft Education yet.** See [VICTORY_FLASH_RESEARCH.md](https://github.com/smadh7/Minecraft-Education-TierPVP-Mod-Beta/blob/v2.10.0/docs/VICTORY_FLASH_RESEARCH.md) (what Education supports, and the in-game test list) and [CHANGELOG.md](https://github.com/smadh7/Minecraft-Education-TierPVP-Mod-Beta/blob/v2.10.0/docs/CHANGELOG.md).
