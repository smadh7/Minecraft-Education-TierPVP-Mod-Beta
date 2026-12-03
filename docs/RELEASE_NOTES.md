# Tier PvP v2.13.0 "Temp Substitute Admin, Quest Elo & Victory Flash Polish"

**Install:** download **`TierPVP-v2.13.0.mcaddon`** and double-click it, then open your existing world. The pack UUIDs are the same as before.
- **Install BOTH packs.**
- **No data migration and nothing is reset.** Every stat, Elo, tier, quest, title, vow, cosmetic, role and setting is kept.
- Stable Script API only (`@minecraft/server` 2.6.0, `server-ui` 2.0.0).

## New
- **TEMP SUBSTITUTE ADMIN (CHIANG_O):** a limited helper role, **not** an admin. The `/tsa` panel lets him:
  - recover stuck, frozen or softlocked players (input, camera, HUD, broken match state);
  - send players safely to the lobby (no Elo change);
  - rebuild the world with the existing safe reset.

  He **cannot** reset or edit Elo, manage roles, kits or Custom Kits, use the Death Note, change settings, run events or open `/admin`. Every action is checked in its handler. The role is tied to his player id, persists across restarts, and the ADMIN can revoke, re-bind or reassign it in `/admin`.
- **Quests reward Elo:** every quest now gives a one-time Elo reward, from 2 (CAPED AURA) to 40 (Legend of the Arena), 286 for all 25.
  - No quest pays more than half of the Elo its required fights already give, so quests never beat playing.
  - Each reward is paid once, after real completion. It is safe against re-completion, rejoining, restarts, interrupted saves and imports.
  - Quests finished before V2.13 give nothing (no free Elo on update).
  - Rewards earned during placement are paid once you are placed.
  - Shown in the quest book, `/quest` and the completion message.
- **Victory Flash polish:** 33 new in-between frames (pose-interpolated silhouettes with motion trails between the key frames) and no more one-tick flicker. Each finish card gets its own accent slash. No flash got longer; FULL / SOFT / OFF, SKIP, unskippable cutscenes and Flash Elo are unchanged.

Simulation tests only (719 tests, soak runs from 1 to 20 players). **Not tested in Minecraft Education yet.** See the in-game checklist in [CHANGELOG.md](https://github.com/smadh7/Minecraft-Education-TierPVP-Mod-Beta/blob/v2.13.0/docs/CHANGELOG.md).
