# Changelog

## v2.1.0 "Playtest Overhaul"

### Critical fixes
- **Barrier gaps (pearls into the void).**
  - Root causes:
    - open arena bottoms;
    - round floors with gaps at the corners;
    - padding gaps between sections;
    - silent holes where `fillBlocks` skipped unloaded chunks (`ignoreChunkBoundErrors`).
  - Every arena, plus the AFK garden, is now a **sealed 2-block-thick barrier box**. It covers the walls, corners, edges, ceiling and a floor 12 blocks below the arena, made of overlapping slabs.
  - Barriers are placed **last**.
  - After every build and rebuild, each barrier position is checked and any hole is patched, with up to 4 attempts that reload the region in between. An arena that can't be verified is not opened.
  - A flood-fill unit test proves there is no air path out of any map or variant.
  - New admin button: *Verify arena barriers*.
- **Sumo deaths.**
  - Falling 2 blocks below the platform loses the round. This is registered directly, because sumo players take no damage and the old kill was blocked.
  - The match is best of 3. Both players are teleported back, frozen, re-kitted and the next round starts.
  - The winner gets duel Elo exactly once. A per-round lock and a `rewarded` flag prevent double results.
- **Boxing (punch mode).**
  - First to **50** hits by default; admins can choose 30 or 50.
  - Only landed melee punches count; wind charges and projectiles don't. Each punch counts once (9-tick per-attacker dedupe).
  - Both players see a live `Hits: x / 50 | Them: y` counter.

### Kits
- All 20 kits were redesigned. Each has its own role and loadout, and they are no longer copies of each other.
  - Inspiration: Ash Blast's Bedrock PvP maps (Elytra Mace, Spear, NethPot one-click kits) and Java practice networks. Ideas were adapted, not copied.
- **Netherite armour is never enchanted; diamond armour is always enchanted.** `tools/validate.mjs` and the tests enforce this.
- **Every kit has wind charges.** Mace, Spear, SMP and Diamond SMP carry 3 or more stacks.
- Every normal kit fills at least half of the inventory with useful items. Sumo and Boxing are the exception: their rules forbid weapons and healing.
- **Mace kit: Elytra.**
  - About 20 s of flight: it comes with 21 durability, and vanilla elytras use 1 per second.
  - A script backup counts gliding time and only ever *lowers* durability, so repairs and swapping can't extend it.
  - It is restored only by a new life or a legitimate FFA kill. Farmed kills don't count.
- **New: Animal Kits** (their own page).
  - Plain diamond armour, a diamond sword, wind charges and 2 spawn eggs of one mob you choose, from 13 non-boss, non-overpowered mobs that exist in 26.32.
  - Wolves are tamed to you. Your mobs never hurt you and their kills count as yours.
  - At most 3 mobs alive at once. They are removed when your life ends.
- **New: Trapper** (its own page).
  - Blocks, pickaxe, redstone, levers, pressure plates, tripwire hooks, dispensers, trapdoors, scaffolding, webs, powder snow, lava and water.
  - Pistons and observers are given in Duels and Practice only, because those arenas are rebuilt.
  - Trappers can mine the map in their own arena, down to 1 block below the floor.
  - Every change is recorded in a journal and restored when the Trapper's life ends: death, `/spawn`, disconnect, combat log, or map/kit switch.
  - The journal is saved in the world, so a crash or restart restores the blocks on the next start.
  - Two Trappers never undo each other's live traps. Limit: 600 blocks per life.
- **Kit menu.**
  - A Normal Kits page, plus *Animal Kits »* and *Trapper »* pages.
  - Every button shows the kit's role and an equipment preview.
  - The Trapper page shows the full item list.

### Tiers and placement
- **LT5 now starts at 900.** The whole ladder moved down 200 with the same order and gaps, so nobody was demoted.
- New players start in placement: Unranked until their first 10 kills, then rated from 750.

### New features
- **`/afk`** (and a cherry-sapling lobby item): a small, protected cherry garden with a pond, benches and lanterns.
  - Nobody can attack or be attacked there.
  - It can't be used in combat, in a game, or while a duel is starting.
  - Leave with `/afk`, `/spawn` or the clock item.
- **Lowfire** (resource pack): the fire textures are moved 7 of 16 pixels down, so burning covers much less of the screen.
  - Same size, frames and animation. No PBR and no mechanics change.
  - Side effect: fire blocks and burning mobs also look lower.
- **Water buckets** work where the kit allows them, only inside your own arena, and never in the lobby or the AFK garden.
  - The barrier box is liquid-tight.
  - FFA sweeps liquid sources (flowing water dries up by itself). Duel and practice arenas are rebuilt.

### Combat
- **Attribute-swap window widened modestly,** from 1 to 2 ticks (≤ 100 ms).
  - A new **slot-spam guard**: more than 2 hotbar changes in 6 ticks means no swap bonus.
  - The damage math and "one hit per switch" are unchanged.
  - See [ATTRIBUTE_SWAPPING.md](ATTRIBUTE_SWAPPING.md).

### Maps
- Every arena is rebuilt once inside its sealed box.
- Solid ground reaches all the way to the barrier, so there are no ledges to pearl past.
- Decoration:
  - Colosseum: gardens, lanterns and solid stands;
  - Forest Ruins: wildflowers;
  - Nether Citadel: soul lanterns;
  - Sumo: a froglight underside.
- The lobby is not rebuilt.

### Data
- Profiles are migrated **additively and idempotently**. A `pre_v2_1` backup is written first.
- Admins can back up and restore under *Data & barriers*.
- Unreadable profiles are preserved.
- See [MIGRATION.md](MIGRATION.md).

### Tests
- 69 automated tests (run on every release build). New ones cover:
  - kit rules;
  - Sumo and Boxing rounds and double-reward guards;
  - the elytra budget;
  - the swap spam guard;
  - AFK rules;
  - Lowfire textures;
  - barrier flood-fill for every map;
  - end-to-end V2 → V2.1 migration.
- The end-to-end migration test caught a real bug before release: a recursive `tierOf`.

## v2.0.0
Hub lobby, Practice vs AI, combat logging, `/admin`, playtime, rank effects, icon fix, attribute-swap documentation, and release builds through GitHub Actions.

## v1.0.0
MCTiers-style Elo tier add-on: FFA, duels, 20 kits, tiers HT1–LT5.
