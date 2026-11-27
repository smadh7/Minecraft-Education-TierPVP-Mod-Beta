# Upgrading from V2 (or V1) to V2.1: what happens to player data

**Short version:** install V2.1 over V2 and keep using the same world. Nobody
loses anything. Elo, per-kit ratings, kills, deaths, wins, losses, streaks,
practice record, combat-log history, settings and playtime all carry over.
Before V2.1 changes anything, it saves a full copy of every profile inside the
world.

## 1. How to update

1. Download `TierPVP-v2.1.0.mcaddon` from the release and double-click it.
2. Open the **same world** you used with V2. The behaviour and resource packs
   keep their UUIDs, so Minecraft Education upgrades them in place.
   - If the world still lists the old 2.0.0 packs, remove them and add 2.1.0
     under *Behavior Packs* and *Resource Packs*.
   - Keep the world settings exactly as before. V2.1 needs **no experiments**.
3. Join the world. On the first start the add-on:
   - writes the safety backup `pre_v2_1` (once);
   - migrates profiles (see section 3);
   - **rebuilds the arenas** with the new sealed barrier boxes. This takes
     about a minute, and joining games is paused while it runs;
   - builds the new AFK garden;
   - **does not rebuild the lobby.**
4. The content log shows lines like:
   - `[TierPvP] backed up N player profiles before the V2.1 migration`
   - `[TierPvP] migrated N profile(s) to schema 2 (all stats kept)`

## 2. Where data lives (unchanged from V2)

All data is stored in world dynamic properties, inside the world file. Updating
packs never touches them.

| Key | Contents | Touched by V2.1? |
|---|---|---|
| `tpvp:p:<playerId>` | Profile JSON: Elo, peak, kills, deaths, wins, losses, games, streaks, per-kit ratings, settings, practice record, combat logs, celebrated titles | Fields are **added** only (section 3) |
| `tpvp:t:<playerId>` | Playtime in seconds | **Never** |
| `tpvp:settings` | Admin settings | `boxingHits` is added (default 50) |
| `tpvp:arenas` | Which arenas are built | The arena build version is bumped, so arenas rebuild |
| `tpvp:bak:<label>:<n>` / `:meta` | **New:** profile backups | Written by V2.1 |
| `tpvp:trapj:<n>` | **New:** Trapper restore journal | Written by V2.1 |

## 3. The migration, exactly

Code: [`scripts/migrate.js`](../packs/TierPVP_BP/scripts/migrate.js) (pure
function, unit-tested) and `loadAll()` in
[`scripts/data.js`](../packs/TierPVP_BP/scripts/data.js).

1. Every stored profile is read. A profile that can't be parsed is **left
   untouched**, and its raw text is also copied to `tpvp:bak:unreadable:<id>`.
2. If any profile still needs migrating and no `pre_v2_1` backup exists yet,
   all profiles are copied **as they are** into the `pre_v2_1` backup.
3. Each profile without `schema: 2` gets these fields:
   - `schema: 2` and `migratedFrom: "v2"`;
   - `placed: true` for anyone who ever played anything (kills, deaths, games,
     wins, losses, combat logs or any per-kit games);
   - `placed: false` only for **untouched default profiles**: players who joined
     V2 but never played a single rated fight, so they still have exactly the
     V2 default of 1000 Elo and zero everything. Their rating is moved to the
     new 750 start (their old value is kept in `legacyStartElo`), and they do
     placement like any new player. They had no progress to lose.
4. **No existing field is deleted, renamed or lowered.** Stored Elo numbers are
   not changed (apart from point 3's untouched defaults).
5. The migration is **idempotent**. Profiles that already have `schema: 2` are
   skipped, so restarting the server, reloading scripts or running V2.1 again
   changes nothing.

### Tiers: why nobody is demoted

V2.1 moves the whole ladder down by exactly 200 Elo:

| Tier | V2 min | V2.1 min |
|---|---|---|
| HT1 | 2200 | 2000 |
| LT1 | 2000 | 1800 |
| HT2 | 1850 | 1650 |
| LT2 | 1700 | 1500 |
| HT3 | 1575 | 1375 |
| LT3 | 1450 | 1250 |
| HT4 | 1350 | 1150 |
| LT4 | 1250 | 1050 |
| HT5 | 1175 | 975 |
| LT5 | 1100 | **900** |

Stored Elo is unchanged and every threshold went *down*, so every player's tier
**stays the same or goes up**. A unit test checks every Elo from 0 to 3000.
Leaderboards, overhead titles, chat badges and rank-up effects all use the same
`tierOf(profile)` function, so they always agree.
Players promoted by the new ladder show their new tier immediately (title,
chat badge, leaderboards). There is no separate celebration for the migration;
the normal rank-up effects play at their next rated tier change.

### New players

New players start in **placement**:
- They show as **Unranked** until their first **10 kills**.
- Their rating stays frozen at **750** during placement.
- Established opponents get only half the Elo swing against them.

## 4. Backups and restore

- **Automatic:** `pre_v2_1` is written once, before the migration.
- **Manual:** `/admin` → *Data & barriers* → *Back up now*.
- **Restore:** `/admin` → *Data & barriers* → *Restore a backup...*
  - Before restoring, the current data is saved as `before_restore`, so a
    restore can be undone.
  - Restored profiles go through the same migration again.
  - **Playtime is never part of a backup or a restore.**

## 5. What is rebuilt (and what isn't)

| | Rebuilt by V2.1? | Why |
|---|---|---|
| FFA, duel, sumo and practice arenas | **Yes**, once | New sealed barrier boxes (the pearl/void fix) and visual polish |
| AFK garden | Built once (new) | `/afk` |
| Lobby | **No** | Unchanged |
| Player data | **Never** | See above |

## 6. How this was tested

- `tests/migration-e2e.test.mjs`:
  - loads a copy of V2-shaped world storage through the real `data.js`, with a
    veteran, a casual player, a never-played joiner, a corrupted entry and a
    playtime key;
  - checks that every field is kept, the right players are placed, the tiers
    only go up, playtime and corrupted data are untouched, the backup equals the
    original V2 JSON, a restore brings back the V2 values, and `before_restore`
    is written.
- `tests/v21.test.mjs`: unit tests for idempotency, the untouched-default rule,
  no input mutation, and backup chunking (every profile kept, size limit
  respected).
- **Not tested:** a real Minecraft Education 26.32 world containing real V2
  player data. Before updating a busy server, copy the world folder (Education:
  *Export World*) as an extra backup.
