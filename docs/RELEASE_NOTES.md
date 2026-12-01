# Tier PvP v2.9.2 "Show preparation: save-data safety"

**Install:** download **`TierPVP-v2.9.2.mcaddon`** and double-click it, then open your existing world. The pack UUIDs are the same as before.
- **There is no data migration and nothing is reset.** This is a safety patch, not a feature update. Everything from V2.9.1 is unchanged.
- Stable Script API only (`@minecraft/server` 2.6.0, `server-ui` 2.0.0).

## Fixed (save data)
- **DEV / BUILD roles:** granting a role while the saved list could not be read used to erase every stored DEV and BUILD entry. The change is now refused until the list can be read.
- **Ice Boat best times, OG NETHERITE totals, admin log, build zones, server settings:** these are never written over a value that could not be read. Damaged values are copied to `tpvp:bak:damaged:<key>` first.
- **Player id change** (world copied or re-hosted): Ice Boat times and OG NETHERITE totals now move with the player's profile.
- **A profile that could not be read** is now read again a moment later, instead of staying unsaved for the whole session.
- **World closing:** everyone's latest profile and playtime are written once more when the world shuts down.

Simulation tests only (the V2.9.0 and V2.9.1 worlds were written by the real older releases). **Not tested in Minecraft Education yet.** See [CHANGELOG.md](https://github.com/smadh7/Minecraft-Education-TierPVP-Mod-Beta/blob/v2.9.2/docs/CHANGELOG.md).
