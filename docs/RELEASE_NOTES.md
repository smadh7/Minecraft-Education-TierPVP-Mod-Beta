# Tier PvP v2.0.0

**Install:** download **`TierPVP-v2.0.0.mcaddon`** and double-click it. Minecraft Education imports both packs. No Node, no unzipping, no renaming.
- The separate `TierPVP_BP` / `TierPVP_RP` `.mcpack` files are attached too.
- The same files are also in the repo under `releases/v2.0.0/`.

## New in v2.0.0
- **Network-style hub lobby:**
  - separate FFA, Duels and Practice wings;
  - a Leaderboard Hall with podium;
  - Top Elo, Top Kills and Most Playtime boards;
  - kit, rank and rules boards;
  - clickable NPCs and ambient effects.
- **Practice vs AI:**
  - Netherite Boss (totems, heals, ground slam);
  - Sword, Axe, Archer and Pot bots;
  - 4 difficulties, kit and gear choice;
  - private pits; never affects Elo.
- **Combat logging:**
  - leaving in combat counts as a defeat;
  - the opponent gets 0.6× (logger at low HP) down to 0.3× (logger healthy);
  - repeat loggers pay more;
  - in FFA the logger's inventory drops once.
- **/admin panel** for MADHUP (checked on the server), with a rainbow ADMIN title. It covers players, Elo/tier edits, resets, modes, practice AI, teleport, rebuild and stats.
- **Playtime tracker:**
  - `/playtime [name]`;
  - a leaderboard at spawn;
  - never reset by Elo or stat resets.
- **Rank effects:**
  - an Elo change toast after every fight;
  - rank-up announcements;
  - a one-time "title unlocked" camera shot.
- **Kit icons fixed.** UHC and Spear showed the purple/black missing texture. A validator now checks every icon path.
- **Attribute swapping:** full write-up in `docs/ATTRIBUTE_SWAPPING.md`. Behaviour is unchanged. Two optional fidelity settings were added, off by default.

V1 (v1.0.0) files remain available under `releases/v1.0.0/` as a backup.

> V2 has been type-checked, validated and unit-tested, but not yet tested in-game or in multiplayer.
