# Tier PvP v2.7.1 "Save-data hotfix"

**Install:** download **`TierPVP-v2.7.1.mcaddon`** and double-click it, then open your existing world.
- Use both packs. It has the same pack UUIDs as before; remove older versions if the world still lists them.
- After opening the world, type **`/datacheck`** as the admin. It shows whether the saved data was read, which backups exist and whether anything was blocked, moved or restored.
- Stable Script API only (`@minecraft/server` 2.6.0, `server-ui` 2.0.0). No world rebuild. **No new features:** every V2.7.0 feature is unchanged.

## What was wrong
Some players' data did not show up after updating to V2.7.0.

**The migration was not the cause:** worlds saved by the real V2.3.0, V2.6.0 and V2.7.0 code keep every value in V2.7.0 and V2.7.1 (simulated engine).

**The cause is a flaw in how profiles were loaded** (present since V2.1, and in V2.7.0):
1. The data was marked as loaded *before* it was read.
2. Any player not found in memory got a brand-new 750-Elo profile that was **saved over** their real one.

So a single failed read when the world opened was enough to wipe the profiles of everyone who joined in that session. This is reproduced by `tools/reproduce-v270-loss.mjs`. A player whose **player id changed** also got a new empty profile, while their real one stayed unused.

Which of these happened in your world can only be seen in the game: **`/datacheck`** tells you.

## What V2.7.1 does
- **Backup first:** `pre_v2_7_1` is an exact copy of every profile plus every playtime, taken before anything is written.
- **Never overwrites a profile:**
  - if the data can't be read, nothing is saved, the read is retried, and the admin is told;
  - stored profiles are always used, never replaced;
  - an empty profile can never be saved over one with progress;
  - outdated copies are refused;
  - failed saves are retried; online players are saved every 60 s and on disconnect.
- **Recovers what it can:**
  - empty profiles get their progress back from the automatic backups (`pre_v2_7`, `pre_v2_6`, …), but admin resets are never undone;
  - a profile whose player id changed is moved to the new id (unique name only; a copy is kept);
  - unreadable values are kept as backups.
- **`/datacheck [player]`** (admin, read-only) shows: storage readable, backups, saves, and for one player: profile found, data version, migrated, last save, missing fields.
- **Export as `.txt`:** Minecraft Education's scripting has no file API, so a real download is not possible. The export help now explains how to save the copy boxes in Notepad. Old codes still import.

## Testing: please read
- **Checked:** typecheck, the validator and **371 automated tests**. 28 of them are new save-data tests that run the complete add-on in a simulated world that persists between sessions:
  - upgrades from V2.3.0, V2.6.0 and V2.7.0;
  - reloads, two players, disconnect / rejoin;
  - failed reads and writes, damaged data, changed ids and backup recovery.
- **Not checked:** V2.7.1 has **not been run inside Minecraft Education**, in single player or multiplayer. The checklist is in `MIGRATION.md` → "What still needs testing".

Full details: `CHANGELOG.md` and `MIGRATION.md` (attached). Older releases (v1.0.0 to v2.7.0) are still available unchanged.
