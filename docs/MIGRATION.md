# Upgrading to V2.7: what happens to player data

**Short version:** install `TierPVP-v2.7.0.mcaddon` over v2.6.0 (or older). It uses the same pack UUIDs, version 2.7.0; remove older packs if the world still lists them. Install both packs and keep using the same world. **Nothing is reset.**

1. **Backup first.** On the first start, before any profile is touched, every profile is written to the backup **`pre_v2_7`** (`/admin` → Backups). It is written once, only if some profile still has pre-V2.7 data. Worlds coming from older versions get their earlier backup (`pre_v2_6` / `pre_v2_5` / …) with the same contents instead.
2. **Migration** (`dataVersion` 27 → **28**). **Nothing is invented.** The two new blocks are written the first time they are needed:

   | Field | Default | What it is |
   |---|---|---|
   | `feats` | *(not written until the first legit FFA kill / flawless duel)* | `{best, ms, recent, kits, flawless, slain}`: killstreak records and feats |
   | `fx` | *(not written until the first trail / celebration is unlocked or equipped)* | `{trail, trails, celebration, celebrations}` |

   - A damaged `feats` / `fx` value is kept as `legacy_feats` / `legacy_fx`, never silently dropped.
   - Elo, per-kit Elo, the Water Clutch rating and record, parkour times, tiers, kills, deaths, wins, streaks, playtime, quests, titles, flashes, companions, Mace / Spear variants, layouts, secrets and settings are **not changed** (tested end to end on a V2.6-shaped world).
   - **Idempotent:** running it again changes nothing. A V2.3-era profile goes through every step in one load (tested).
3. **World:** no rebuild. The lobby, the annex and the arenas are untouched. The old 20 kit ids are unchanged; the 5 new kits start at the normal starting kit Elo.
4. **Killstreaks start from zero.** There is no history of legit streaks to rebuild. The old Elo `bestStreak` is kept as it was, and it still drives the *Unstoppable* title.
5. **Going back to v2.6.0 is safe:** it ignores the higher `dataVersion` and the unknown `feats` / `fx` blocks. A profile's rating in the 5 new kits is kept but not shown.

**Export / import:**
- V2.7 exports carry `feats` and `fx`.
- Imported killstreak records are capped by the imported kills and duel wins.
- The 17 V2.7 titles are never copied; they are re-earned from quests and achievements on the next join.
- V2.6, V2.5, V2.4.x and V2.3 exports still import.

# Upgrading to V2.6: what happens to player data

**Short version:** install `TierPVP-v2.6.0.mcaddon` over v2.5.0 (or older). It uses the same pack UUIDs, version 2.6.0; remove older packs if the world still lists them. **Install both packs:** the resource pack holds the new flash animations. Keep using the same world. **Nothing is reset.**

1. **Backup first.** On the first start, before any profile is touched, every profile is written to the backup **`pre_v2_6`** (`/admin` → Backups). It is written once, only if some profile still has pre-V2.6 data. Worlds coming from older versions get their earlier backup (`pre_v2_5` / `pre_v2_4_1` / `pre_v2_4`) with the same contents instead.
2. **Migration** (`dataVersion` 26 → **27**). **No fields are added or changed.** Only the version number is stamped, so a later version can tell which profiles were backed up. The stamp never lowers a newer one.
   - Elo, per-kit Elo, the Water Clutch rating and record, parkour times, tiers, kills, deaths, wins, streaks, playtime, quests, titles, flashes, companions, Mace / Spear variants, layouts, secrets and settings are **not changed**. This is tested end to end on a V2.5-shaped world.
   - **Idempotent:** running it again changes nothing. A V2.3-era profile goes through every step in one load (tested).
3. **World:** no rebuild. The lobby, the annex and the arenas are untouched. Kit ids are unchanged.
4. **Going back to v2.5.0 is safe:** it ignores the higher `dataVersion`, and the profiles are the same otherwise. The flash animations simply aren't used.

**Export / import:** unchanged from V2.5. V2.6 exports carry `dataVersion` 27, and V2.5, V2.4.x and V2.3 exports still import.

# Upgrading to V2.5: what happens to player data

**Short version:** install `TierPVP-v2.5.0.mcaddon` over v2.4.1 (or older). It uses the same pack UUIDs, version 2.5.0; remove older packs if the world still lists them. Keep using the same world. **Nothing is reset.**

1. **Backup first.** On the first start, before any profile is touched, every profile is written to the backup **`pre_v2_5`** (`/admin` → Backups). It is written once, only if some profile still has pre-V2.5 data. Worlds coming from older versions get their earlier backup (`pre_v2_4_1` / `pre_v2_4`) with the same contents instead.
2. **Versioned, additive migration** (`dataVersion` 25 → **26**). It only adds what is missing:

   | Field | Default | What it is |
   |---|---|---|
   | `secret.eggs` | `[]` | annex secrets found (`vault`, `nest`, `library`) |
   | `clutch` | *(not written until the player plays Water Clutch)* | `{rating, peak, wins, losses, streak, bestStreak, train:{a, s, best}}`. Rating starts at 1000 |
   | `pk` | *(not written until the player finishes a parkour route)* | best times in ticks, `{e, m, h}` |

   - Elo, per-kit Elo, tiers, kills, deaths, wins, streaks, playtime, quests, titles, flashes, companions, Mace / Spear variants, layouts and settings are **not changed** (tested).
   - A damaged `clutch` / `pk` value is kept as `legacy_clutch` / `legacy_pk`, never silently dropped.
   - **Idempotent:** running it again changes nothing (tested). A V2.3-era profile goes through every step in one load (tested).
3. **Server settings:** new `clutchEnabled` (missing = on). Admins can switch Water Clutch off in `/admin` → Game modes.
4. **World:**
   - The **annex** is built once, south of the lobby (z +51 … +111 from the lobby centre, the same height). Nothing in the existing lobby is cleared for it.
   - The lobby gets **two gates** in its south wall, patched in place (lobby revision 3 → 4, only the gate boxes are rewritten). Until the annex is built, the gate doors stay closed with barriers.
   - The state key `tpvp:arenas` gets an extra field `xv` (annex version). There are no new storage keys for profiles.
   - Water Clutch matches are **not saved**. After a restart, every lane is reset and nobody is rated for a drop that was interrupted.
5. **Going back to v2.4.1 is safe:** it ignores `clutch`, `pk`, `secret.eggs`, `clutchEnabled` and `xv`, and the profiles keep them. The annex blocks stay in the world, but v2.4.1 rebuilds the lobby once (it doesn't know revision 4), which closes the gates. Updating to V2.5 again re-opens them with the small in-place patch.

**Export / import:** V2.5 exports carry the Water Clutch stats, training record, parkour times and secrets, and V2.4.x and V2.3 exports still import (their players simply have no Water Clutch data).
- The **rated block** (rating, peak, wins, losses, streaks) is never mixed. The import policy (skip / replace / higher) picks one side as a whole. A side with no rated attempts always loses to one with attempts.
- The training record and parkour times keep the best of both. Secrets are unioned.
- Importing the same export again writes nothing. **Undo** restores the `before_import` backup.

# Upgrading to V2.4.1: what happens to player data

**Short version:** install `TierPVP-v2.4.1.mcaddon` over v2.4.0 (or older). It uses the same pack UUIDs, version 2.4.1; remove older packs if the world still lists them. Keep using the same world. **Nothing is reset.**

1. **Backup first.** On the first start, before any profile is touched, every profile is written to the backup **`pre_v2_4_1`** (`/admin` → Backups). It is written once, only if some profile still has V2.4.0 data (`dataVersion` 24). Worlds coming straight from V2.3 get the `pre_v2_4` backup instead.
2. **Versioned, additive migration** (`dataVersion` 24 → **25**). It only adds what is missing:

   | Field | Default | What it is |
   |---|---|---|
   | `cos.companion`, `cos.companions` | `""`, `[]` | equipped companion and unlocked ones (TOJI WORM) |
   | `spear` | *(not written until the player picks)* | Spear variant (`perma` / `fireworks` / `noely`; missing = **NO ELY**, the old kit) |
   | `layouts["spear:<variant>"]` | *(only when edited)* | Spear layouts, one per variant, next to the existing `mace:<variant>` ones |

   - Elo, per-kit Elo, tiers, kills, deaths, wins, streaks, playtime, the Mace variant, all layouts, quests, titles, flashes, secret progress and settings are **not changed** (tested).
   - A damaged `spear` value is kept as `legacy_spear`, never silently dropped.
   - **Idempotent:** running it again changes nothing (tested).
3. **Titles:**
   - **ADMIN** is never stored. It is available to the configured admin names only.
   - **FORMER GOD** is granted to current Top 3 holders who qualify, on the next leaderboard refresh.
   - **Veteran** is now a permanent playtime achievement (10 h): granted on join or on the playtime check if you qualify. If you had it equipped, it stays valid.
4. **TOJI WORM** is granted on join to everyone who already finished THE ONE WHO LEFT IT ALL BEHIND. It is unlocked, not equipped automatically.
5. **Going back to v2.4.0 is safe:** it ignores `spear`, the companions and the `spear:*` layouts. The profiles keep them.

**Export / import:** V2.4.1 exports carry the Spear variant and companions, and V2.4.0 and V2.3 exports still import. Unlocks are merged, and the destination's own choices win (equipped title, flash and companion, Mace and Spear variant, layouts). The ADMIN title is never imported.

# Upgrading to V2.4: what happens to player data

**Short version:** install `TierPVP-v2.4.0.mcaddon` over v2.3.0 or v2.2.x. It uses the same pack UUIDs, version 2.4.0; remove older packs if the world still lists them. Keep using the same world. **Nothing is reset.**

1. **Backup first.** On the first start, before any profile is touched, every profile is written to the backup **`pre_v2_4`** (restorable from `/admin` → Backups like the earlier ones). It is written once, only if some profile still needs the V2.4 fields.
2. **Versioned, additive migration** (`dataVersion: 24`). Each profile gets these fields only where missing:

   | Field | Default | What it is |
   |---|---|---|
   | `cos` | `{title:"", flash:"", titles:[], flashes:[]}` | equipped title / Victory Flash and unlocked ones |
   | `quests` | `{active:"", prog:{}, done:[], claimed:[], started:{}}` | quest progress, completions, rewards already granted |
   | `layouts` | `{}` | kit layouts, key `"<kit>"` or `"mace:<variant>"` → `{defaultSlot: slot}` |
   | `secret` | `{buttons:[]}` | secret-quest progress |
   | `mace` | *(not written until the player picks)* | Mace variant (`perma` / `fireworks` / `noely`; missing = PERMA ELY) |
   | `settings.questHud`, `settings.watchFlashes` | missing = on | quest tracker; whether you appear in your killer's flash |

   - Elo, per-kit Elo, tiers, kills, deaths, wins, streaks, practice stats, playtime, preferences, maps and the server settings are **not changed**.
   - A field with a damaged type is kept as `legacy_<name>` and replaced by its default, never silently dropped.
   - **Idempotent:** running it again changes nothing (tested).
3. **Rewards repair on join.** Achievement titles (Centurion, Gladiator, Unstoppable) are granted from existing stats on the next join. A quest marked done whose reward is missing gets it once. The `claimed` list makes sure nothing is ever granted twice.
4. **New world keys:**
   - `tpvp:flashtmp`: only while a Victory Flash with a temporary block runs, so a restart can remove it.
   - `tpvp:buttons`: the secret lobby buttons' positions, so they are cleaned up and moved.
5. **Going back to v2.3.0 is safe:** it ignores the new fields and keys. Profiles keep them for when you update again.

## Export / import with V2.4

- **V2.4 exports** carry the new fields. **V2.3 exports still import**, and their players get the V2.4 defaults.
- Unknown quest, title or flash ids, broken layouts and the dynamic titles (#1 Champion, Veteran…) are dropped on import. Dynamic titles always follow *this* world's leaderboard.
- **Never a silent overwrite.** For a player who already exists here, imported **unlocks are merged** (union of titles, flashes, completed quests and secret progress; quest progress takes the higher value). The destination's own choices always win: equipped title and flash, Mace variant, layouts and active quest.
  - This also happens when their stats are identical or kept. The preview shows "unlocks merged" for them.
- **Repeat-safe:** importing the same export again writes nothing.
- **Undo** puts back the `before_import` backup, which also reverts unlock merges.

# Upgrading to V2.3: what happens to player data

**Short version:** install `TierPVP-v2.3.0.mcaddon` over v2.2.x (same pack
UUIDs, version 2.3.0; remove the older packs if the world still lists them)
and keep using the same world. **No migration runs and nothing is reset.**

- Profiles (`tpvp:p:*`), playtime (`tpvp:t:*`), arenas, Trapper state and
  backups are read exactly as v2.2.1 wrote them.
- New, all optional (older data without them loads fine):
  - `eventsEnabled` in the server settings (missing = on).
  - `seenV23` on a profile (the one-time "what's new" line).
  - `imp` on profiles restored by `/import` (links them by name on first join).
  - `tpvp:imports` (import ledger, for undo) and `tpvp:imp:stage` (an import
    in progress, so parts can be added over several sessions).
  - `tpvp:event` / `tpvp:event:frozen`: only while an event runs. If the
    world closes mid-event, the next start removes the bunker, the lava and
    the Warden and unfreezes the Cosmic player.
  - `tpvp:bak:before_import*`: the backup made before every import.
- Going back to v2.2.1 is safe: it ignores the new keys.

## Moving data to a different world (`/export`, `/import`)

1. In the **old** world, as MADHUP: `/export`. Exporting never changes the
   world. Choose **Give me Book & Quills** (about 4 books per 500 players;
   bigger data simply gives more books).
2. Get the books to the other world:
   - **Same device / shared world:** carry them in your inventory.
   - **Different device:** put the books in a chest, place a **Structure
     Block** (Export mode), box only the chest and press **Export**. That
     saves a `.mcstructure` file. In the new world: Structure Block, Load
     mode, **Import** that file, Load. *(Whether Education offers the Export
     button depends on the device; this route was not tested by us.)*
   - **Copy & paste:** the *copy boxes* route shows 100-character parts.
     Paste them in `/import -> Paste code`, in any order, over several
     sessions. Or paste many parts into Book & Quill pages.
3. In the **new** world, as MADHUP, hold the books or stand within 6 blocks
   of the chest: `/import`. Check the preview, pick how conflicts are handled
   (**keep this world's data** is the default), tick the confirmation.
4. Undo: `/import` -> **Undo last import** restores the backup made just
   before it (and the old server settings if they were imported).

**Sizes and limits (measured in the tests):**
- About 87 characters per player after compression.
- 500 players: 44 KB of code, 4 books or 575 copy boxes.
- A Book & Quill holds 50 pages of 256 characters, and copy boxes hold 100
  characters (a game limit).
- Every part has its own checksum. A cut-off or mistyped part is rejected and
  listed as missing, never imported damaged.

**How players are matched:**
- By **name**, because player ids differ between worlds.
- Someone the new world has never seen gets their profile now, and it
  attaches to them when they join.
- A player who played in both worlds is a *conflict*: kept, replaced, or
  higher Elo wins, as you chose.
- Playtime always becomes the larger of the two values, never the sum, so
  repeating an import cannot inflate it.

# Upgrading to V2.2: what happens to player data

**Short version:** install V2.2 over V2.1 (or V2) and keep using the same
world. Nothing is reset. Elo, per-kit ratings, kills, deaths, wins, losses,
streaks, tiers, placement, practice record, settings and playtime all carry
over unchanged. Before V2.2 changes anything it saves a full copy of every
profile inside the world (`pre_v2_2`).

## Updating from v2.2.0 to v2.2.1 (Trapper lava fix)

- Download `TierPVP-v2.2.1.mcaddon` and double-click it, then open the same
  world (same pack UUIDs, version 2.2.1; remove the 2.2.0 packs if the world
  still lists them).
- **Nothing in storage changes**: no new backup, no profile changes, no lobby
  or arena rebuild. Player data is never reset.
- The saved Trapper state (`tpvp:trapj:*`) is read as before. `tpvp:trapj:zr`
  gains an optional `l` list (liquid cleanups waiting for their chunks to
  load); v2.2.0 data without it loads fine. Trapper lives that were open when
  the world closed are cleaned up (liquids + repair) on the next start.
- Coming from v2.1.0 or older: follow the V2.2 steps below with the 2.2.1 file;
  everything there applies unchanged.

## How to update

1. Download `TierPVP-v2.2.0.mcaddon` from the release and double-click it.
2. Open the **same world**. The packs keep their UUIDs (version 2.2.0), so
   Minecraft Education upgrades them in place. If the world still lists the
   2.1.0 packs, remove them and add 2.2.0 under *Behavior Packs* and
   *Resource Packs* (the resource pack is needed: it moves the stats bar).
   No experiments are needed.
3. Join the world. On the first start V2.2:
   - writes the backup `pre_v2_2` (once per world; the profiles exactly as
     V2.1 stored them);
   - adds `settings.hud = true` (stats bar on) to profiles that don't have it
     yet. Nothing else in a profile is touched;
   - **updates the spawn lobby in place** (`lobbyVersion` 2 → 3). Only the
     changed parts are re-placed: the leaderboard, FFA, kits and rules
     boards (lowered) and the podium stage, about 1,800 blocks, with no
     full clear, so the floor stays solid and nobody standing in the lobby
     falls. Checked offline: applying the update to a V2.1 lobby gives exactly
     the new lobby, block for block (564 blocks differ; 0 mismatches). If the
     update can't run, it falls back to the normal full lobby rebuild.
     Arenas and the AFK garden are **not** rebuilt. Holograms and NPCs are
     entities and move to their new places by themselves; the podium
     mannequins are spawned afterwards.
4. The content log shows lines like:
   - `[TierPvP] backed up N player profiles before the V2.2 update`
   - `[TierPvP] updated N profile(s) to schema 2 + V2.2 defaults (all stats kept)`

## What V2.2 changes in storage

| Key | Change |
|---|---|
| `tpvp:p:<playerId>` | Adds `settings.hud` (boolean) if missing, and `seenV22` after the one-time welcome note. A player who turns the bar off keeps that choice; later starts never reset it. **No field is deleted, renamed or lowered.** Schema stays 2 |
| `tpvp:t:<playerId>` (playtime) | **Never touched** |
| `tpvp:bak:pre_v2_2:*` | **New** backup, written once |
| `tpvp:adminlog` | **New**: the last 50 admin Elo edits / resets (who, whom, before → after) |
| `tpvp:trapj:zr` | **New**: Trapper repair areas + queued repairs (so a restart finishes them) |
| `tpvp:arenas` | Lobby version 3 is recorded after the one-time lobby update |

The V2.2 step (`applyV22Defaults` in `scripts/migrate.js`) is **idempotent**:
a second run changes nothing (unit-tested), and it also runs on profiles
restored from a backup. Restoring `pre_v2_2` from */admin → Data & barriers*
gives back the exact V2.1 data (the current data is saved as
`before_restore` first).

## Tested

- `tests/migration-e2e.test.mjs`: V2-shaped storage → load → every value kept,
  `settings` only gains `hud: true`, a `hints: false` choice is kept,
  `pre_v2_2` equals the stored JSON, playtime untouched.
- `tests/v22.test.mjs`: idempotency of the V2.2 defaults; an "off" choice is
  never reset.
- **Not tested** in a real Minecraft Education 26.32 world with real player
  data. Before updating a busy server, *Export World* as an extra backup.

---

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
