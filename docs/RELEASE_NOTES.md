# Tier PvP v2.9.1 "Emergency patches, map expansions & gameplay overhaul"

**Install:** download **`TierPVP-v2.9.1.mcaddon`** and double-click it, then open your existing world.
- Use both packs. The pack UUIDs are the same as before; remove older versions if the world still lists them.
- **Nothing is reset, and there is no data migration.** Profiles, Elo, tiers, stats, unlocks, layouts, variants, cosmetics, quests, Water Clutch and Ice Boat records, roles and backups are untouched.
- Stable Script API only (`@minecraft/server` 2.6.0, `server-ui` 2.0.0). No experiments.
- **Before a show:** open the world once and let the background builds finish: THE SIFT, the bigger Ocean Island, the KING OF VOWS shrine and the EASY / HARD ice tracks. The admin gets a message as each one finishes.

## Fixed
- **Water Clutch:** the placed water no longer vanishes. The empty bucket used to scoop it back up, which gave false FAILs. Landings are judged reliably, and each result is awarded once.
- **`/tpvp:effect`** (alias `/eff`) works with player names and selectors, even with TierPvP name tags (vanilla `/effect` matched the full "[LT4] Name" tag). Admin only.

## New and changed
- **THE SIFT:** a new, large map inspired by the look of the new Sift dimension: pink meadows, a blue-stone Carapace, glowing ichor ponds, an echo canyon and its own teal fog. The old copper map is now called **COPPER DIMENSION** (same map, same arenas).
- **Ocean Island** is much bigger: an archipelago with beaches, cliffs, a lighthouse, bridges, a sea arch and a shipwreck.
- **CHAOS** now runs **every event**, in 11 coordinated phases. Events that clash never run together. Inside CHAOS, ELO RAIN pays 5 Elo in total, and Floor is Lava rises only half way, holds 3 s and drains, with no lava damage.
- **KING OF VOWS:** a dark red shrine around the unchanged NPC and vows.
- **Ice Boat:** **EASY**, **MEDIUM** (the original track, with all old records) and **HARD**, each with its own route, checkpoints, personal bests and board.
- **DEV role:** the **CREATIVE MIND** title and a DEV panel, with no admin powers. Admins manage it with `/dev add|remove|list`.

**Not tested in Minecraft Education yet.** The checklist is in [CHANGELOG.md](https://github.com/smadh7/Minecraft-Education-TierPVP-Mod-Beta/blob/v2.9.1/docs/CHANGELOG.md).
