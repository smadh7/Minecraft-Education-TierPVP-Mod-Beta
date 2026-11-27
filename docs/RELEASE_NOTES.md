# Tier PvP v2.1.0 "Playtest Overhaul"

**Install:** download **`TierPVP-v2.1.0.mcaddon`** and double-click it. Minecraft Education imports both packs. Then open your existing world.
- The separate `TierPVP_BP` / `TierPVP_RP` `.mcpack` files are attached too.
- `CHANGELOG.md` and `MIGRATION.md` are attached as well.
- No Node, no unzipping, no experiments.

**Your data is safe.** Elo, per-kit ratings, K/D, W/L, streaks, tiers, practice record and playtime all carry over.
- A full backup (`pre_v2_1`) is saved inside the world before anything is migrated.
- Nobody drops a tier: the whole ladder moved *down* by 200, so LT5 now starts at 900.
- Details: [MIGRATION.md](https://github.com/smadh7/Minecraft-Education-TierPVP-Mod-Beta/blob/v2.1.0/docs/MIGRATION.md).

## Highlights
- **Pearl / void bug fixed.** Every arena is now a sealed, verified barrier box. Holes are detected and patched after every rebuild. Admins: */admin → Data & barriers → Verify*.
- **Sumo works:** falling off loses the round. Best of 3, correct Elo, paid exactly once.
- **Boxing:** first to **50** hits (admins can choose 30 or 50), with a live hit counter. Every punch counts once.
- **Kits redesigned:**
  - each kit has its own role;
  - netherite armour is never enchanted, diamond armour is always enchanted;
  - every kit has wind charges;
  - the **Mace kit has an Elytra** with about 20 s of flight, restored only by a legit kill.
- **New: Animal Kits** — pick from 13 mobs (wolf, zombie, skeleton, pillager, witch and more). **New: Trapper** — build, dig and wire traps; the arena heals itself when you die or leave.
- **`/afk`:** a protected garden to idle in.
- **Lowfire:** the burning overlay covers much less of the screen.
- **Water buckets** work in kits that include them, only inside your arena.
- **Attribute swapping:**
  - the window was widened modestly, to 2 ticks;
  - a new slot-spam guard was added;
  - [details](https://github.com/smadh7/Minecraft-Education-TierPVP-Mod-Beta/blob/v2.1.0/docs/ATTRIBUTE_SWAPPING.md).

Full list: [CHANGELOG.md](https://github.com/smadh7/Minecraft-Education-TierPVP-Mod-Beta/blob/v2.1.0/docs/CHANGELOG.md).

## Testing status (honest)
- **Automated checks pass:** 69 tests, the type check and pack validation. They cover barrier flood-fill for every map, end-to-end V2 → V2.1 data migration, kit rules, Sumo/Boxing rounds, the elytra budget, the swap spam guard and the Lowfire textures.
- **Not yet verified in-game:**
  - V2.1 has **not** been played in Minecraft Education 26.32 with real players. Please report anything odd.
  - In particular, these depend on live engine behaviour:
    - Animal-kit mob targeting;
    - Trapper redstone builds;
    - bucket placement edge cases;
    - Lowfire's look on your device.
- **Multiplayer:** not verified with multiple real Education players.

## Known limitations
- Hostile Animal-kit mobs pick their own targets (the stable API can't aim them). They may walk toward you, but they can never hurt you.
- Lowfire lowers the fire *texture*, so fire blocks and burning mobs also look lower. This is cosmetic only; fire works exactly as before.
- Trapper pistons and observers are given only in Duels and Practice. Those arenas are rebuilt, so moved blocks can't leave permanent damage.
