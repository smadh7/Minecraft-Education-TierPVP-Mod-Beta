# Upgrading to V2.13.1

**Short version:** install `TierPVP-v2.13.1.mcaddon` (both packs) over V2.13.0 or any older version, then open the same world. **Nothing is migrated and no data changes:** this is a bug fix in how the kit elytra is handed out (see the CHANGELOG). Everything below about V2.13.0 still applies when coming from V2.12 or older.

**Rolling back:** install V2.13.0 again; nothing in the world data depends on V2.13.1.

# Upgrading to V2.13.0

**Short version:** install `TierPVP-v2.13.0.mcaddon` (both packs) over V2.12.0 or any older version, then open the same world. The pack UUIDs are the same. **Nothing is migrated:** `dataVersion` stays 28, and no profile is rewritten on load.

## What happens on the first start
1. **TEMP SUBSTITUTE ADMIN:** if a profile named `CHIANG_O` exists (exactly one, not an unlinked import), the role is bound to that player's id and stored in `tpvp:tsa`. Otherwise it binds when CHIANG_O first joins.
2. **Quests:** nothing changes for quests already completed. They are already claimed, so no Elo is handed out on update. Quests completed from now on pay their Elo once.
3. Nothing else changes on disk.

## New data (only written when used)
- `tpvp:tsa` (world): `{v, name, id, on, by, at}` plus any unknown fields, which are kept. A damaged value is copied to `tpvp:bak:damaged:tpvp:tsa` and never overwritten.
- `quests.elo`: `{questKey: amount}`, rewards already paid.
- `quests.eloDue`: `{questKey: amount}`, rewards earned during placement and waiting.

Both quest ledgers are carried by `/export` / `/import`, only for claimed quests and only with amounts up to 40. A merge keeps every paid key.

## Settings (`config.js`)
- `tempAdmin: { name: "CHIANG_O", enabled: true }`: the default holder. After the first binding, the stored record (ADMIN-managed) decides.
- Quest rewards: `questlogic.js` `QUEST_ELO` (cap `QUEST_ELO_MAX` = 40).

## Rolling back
Install V2.12.0 again. V2.12 ignores `tpvp:tsa`, `quests.elo` and `quests.eloDue` (CHIANG_O has no role there). Elo already paid by quests stays in the rating.

# Upgrading to V2.12.0

**Short version:** install `TierPVP-v2.12.0.mcaddon` (both packs) over V2.11.0 or any older version, then open the same world. The pack UUIDs are the same. **Nothing is migrated:** `dataVersion` stays 28, and no profile is rewritten on load.

## What happens on the first start
1. **Ice Boat:** `iceboat.trackVersion` 2 → 3. The islands are rebuilt once in the background with rounded MEDIUM and HARD turns. Route, gates and record properties are unchanged, so every time is kept.
2. **AFK garden:** `afkVersion` 2 adds the Piccolo mountain. Only the AFK garden is rebuilt.
3. **Staff roles:** the stored `tpvp:roles` record gains a `mod` list the first time a moderator is added. Existing `dev` and `build` entries load unchanged, and unknown fields are written back as they were.
4. **Kits:** Combo and Spear get their new loadouts the next time anyone receives them. Saved layouts are slot-based and keep working.
5. **Players who already reached LT2** get JESUS on their next join or kill.

## New data (only written when used)
- `settings.vowAsk`: `{ "<kitId>": false }` when a player picks "don't ask again" on the vow step. It is carried by `/export` / `/import` and merged on import.
- `cos.capes` / `cos.cape`: unlocked and equipped capes. Carried by `/export` / `/import`.
- `tpvp:ck:<id>`: one world property per Custom Kit (proposal, status, creator, history). If one can't be read, it is never written over; a damaged one is copied to a backup.
- `tpvp:dnlog`: the ADMIN Death Note log (last 60 entries).

## Settings (`config.js`)
- `deathNote` (ADMIN item: enabled, default damage 20, range 1–40).
- `events.death_note`: 90 s, holder Elo ×0.3, −2 Elo per death, note damage 14 (`events.weights.death_note` = 1).
- `events.nuke.eloLossMin` / `eloLossMax` = 30 / 30: ELO NUKE costs exactly 30 (was a 50–100 roll).
- `roles.mod`: always-MODERATOR names from config (admins add more with `/dev add NAME mod`).
- `DUP_TICKS` 100 and `RESPAWN_LIMIT_TICKS` 200 are constants in `deathtrack.js`.

## Rolling back
Install V2.11.0 again. V2.11 ignores `settings.vowAsk`, `cos.capes`, the `mod` role list, `tpvp:ck:*` and `tpvp:dnlog`; the data stays on disk for a later upgrade. Moderators have no role in V2.11. Its Ice Boat `trackVersion` 2 rebuilds the V2.11 turns, and the records stay. Remove any `tierpvp:deathnote` items first, because V2.11 has no definition for them.

# Upgrading to V2.11.0

**Short version:** install `TierPVP-v2.11.0.mcaddon` (both packs) over V2.10.0 or any older version, then open the same world. The pack UUIDs are the same. **Nothing is migrated:** `dataVersion` stays 28, and no profile is rewritten on load.

## What happens on the first start
1. **Ice Boat:** `iceboat.trackVersion` 1 → 2. The EASY, MEDIUM and HARD islands are rebuilt once, in the background, with the wider turns. Route, gates, start / finish and the record properties (`tpvp:iceboatpb`, `tpvp:iceboatpb_easy`, `tpvp:iceboatpb_hard`) are unchanged, so every time is kept.
2. **Binding Vows:** a bound vow whose saved progress already reaches its new (lower) goal is kept the next time the player joins or opens the vow menu. Kept vows are never removed; unknown ids are kept aside as `legacy_*`.
3. **Spear kit:** the next Spear kit anyone receives has the Netherite Spear. Saved layouts are slot-based and keep working.
4. Nothing else changes on disk.

## New profile fields (only written when used)
- `vows.pact`: `"heavy_sacrifice"` or `""` (absent = no pact).
- `rk`: the FFA repeat-kill window, `[[victimId, ms], …]`. It holds at most the last 60 s of kills and is pruned on every kill.
- `settings.flashSkip`: `false` only when a player turns ALLOW SKIPPING VICTORY FLASHES off. Absent = allowed (the V2.10 behaviour).

All three are carried by `/export` / `/import`.

## Settings (`config.js`)
- `antiFarm.pairWindowMs` = 60000 and `antiFarm.pairFullKills` = 2 (FFA repeat kills).
- `iceboat.trackVersion` = 2. Per-track corner widening is in `iceboatlogic.js` `CORNER_WIDEN`.

## Rolling back
Install V2.10.0 again. V2.10 ignores `vows.pact`, `rk` and `settings.flashSkip`. Its Ice Boat `trackVersion` 1 rebuilds the narrower tracks, and the records stay.

# Upgrading to V2.10.0

**Short version:** install `TierPVP-v2.10.0.mcaddon` (both packs) over V2.9.2 or any older version, then open the same world. The pack UUIDs are the same. **Nothing is migrated:** `dataVersion` stays at 28. The only new profile field is the optional `settings.flashFx` ("soft" / "off"; absent = full), which export and import carry over. There is one new world property, `tpvp:flashhud`: a short list of players whose HUD a running flash hid. It is empty when no flash is playing. From V2.9.1 or older, the steps below still run once. Rolling back to V2.9.2 is safe: V2.9.2 ignores `settings.flashFx` and `tpvp:flashhud`.

# Upgrading to V2.9.2

**Short version:** install `TierPVP-v2.9.2.mcaddon` over V2.9.1 or any older version, then open the same world. The pack UUIDs are the same. **Nothing is migrated:** `dataVersion` stays at 28, no profile field is added and no backup label is added. A damaged shared value (roles, Ice Boat board, admin log, OG totals) is copied to `tpvp:bak:damaged:<key>` the first time it is read. From V2.9.0 or older, the V2.9.1 steps below still run once. Rolling back to V2.9.1 is safe: the data is identical, and V2.9.1 ignores the `bak:damaged` copies.

## Upgrading to V2.9.1

**Short version:** install `TierPVP-v2.9.1.mcaddon` over V2.9.0 or any older version, then open the same world. The pack UUIDs are the same. **Nothing is reset and nothing is migrated:** `dataVersion` stays at 28. The only new profile field is the optional `seenV291` (the one-time welcome note), which export and import carry over. No new backup is written; the older backups stay as they are. (From V2.8.0 or older, the steps below still run once.)

## What happens on the first start
1. **Lobby revision 5:** only the NW corner box (the KING OF VOWS shrine) is rebuilt in place. The NPC keeps its spot, and its quests, vows and unlocks are untouched. From lobby revision 2 or 3 the older patch boxes run first; only a revision-1 lobby is rebuilt completely.
2. **Maps:**
   - **THE SIFT** (`thesift`) is new: its FFA arena (1000, 1200) and duel row (z 800) are built once in batches.
   - **Ocean Island** has map revision 2, so its arenas are rebuilt once at the larger size.
   - The copper map keeps the id `sift`, so it is **not** rebuilt; only its display name changed to COPPER DIMENSION. Saved map choices, leaderboards and teleports still work.
3. **Ice Boat:** MEDIUM is the original track, with the same `tpvp:iceboat` / `tpvp:iceboatpb` properties, so every record stays. EASY and HARD are built one after another in the background and keep their own state and boards (`tpvp:iceboat_easy`, `tpvp:iceboatpb_easy`, `..._hard`).
4. **Roles:** the stored roles keep their format (`{v:1, dev:[], build:[]}`). No developer is added automatically; an admin uses `/dev add <player>`.

## Settings (`config.js`)
- `world.mapRadius`: per-map radius overrides (Ocean 56 / 30, THE SIFT 48 / 28).
- `world.duelRows.thesift` = 800, `world.ffaOrigins.thesift` = (1000, 1200).
- `lobby.lobbyVersion` = 5.
- `events.chaos`: the phase table lives in `chaoslogic.js` (`CHAOS_PHASES`). To keep CHAOS out of the random rotation, set its weight to 0.

## Rolling back
Install V2.9.0 again. Player data is identical in both versions; V2.9.0 ignores `seenV291` and the EASY / HARD properties. THE SIFT's blocks stay at their far-away coordinates but are not listed. Ocean Island stays at its larger size until it is rebuilt, and the shrine stays until the lobby is rebuilt.

## In-game checklist
See the end of the V2.9.1 entry in [CHANGELOG.md](CHANGELOG.md).

# Upgrading to V2.9.0

**Short version:** install `TierPVP-v2.9.0.mcaddon` over V2.8.0 or any older version. The pack UUIDs are the same; remove older packs if the world still lists them. Then open the same world. **Nothing is reset and nothing is migrated**: `dataVersion` stays at 28, and no profile field is added or changed. That is why no new backup is written; the `pre_v2_8` and older backups stay as they are. (From V2.7.1 or older, the V2.8.0 steps below still run once.)

## What happens on the first start
1. The usual setup runs. Nothing in the lobby, arenas, annex or maps is rebuilt.
2. The **ICE BOAT RACING** NPC appears next to the lobby spawn. It is an entity only, so the lobby blocks don't change.
3. Once the setup is idle, the **Ice Boat track** is built once in the background at x −1500, y 140, z 0:
   - 8 sections through the normal build queue (one small ticking area at a time);
   - the admins get "The track is ready";
   - the world property `tpvp:iceboat` remembers it, so it is not built again unless `iceboat.trackVersion` is raised.
   - If a section didn't load, use Admin → Ice Boat Racing → Rebuild.
4. Ice Boat best times go to a new world property, `tpvp:iceboatpb`. It is separate from profiles, so a bad entry can never touch Elo or stats.

## Settings (`config.js`)
- `iceboat.enabled` (true): set to false to switch the attraction off: the NPC stays, but its menu says Ice Boat Racing is turned off, and nothing is built.
- `iceboat.autoBuild` (true): set to false to build the track only from the admin panel, or on the first click.
- `iceboat.center`, `iceboat.laps` (2), `iceboat.gridSlots` (8), `iceboat.trackVersion` (1).

## Rolling back
Install V2.8.0 again. The V2.9 world properties (`tpvp:iceboat`, `tpvp:iceboatpb`) are ignored by V2.8.0. The track stays far away at x −1500 and doesn't affect anything. Player data is identical in both versions.

## In-game checklist
- [ ] "The track is ready" appears. Fly to −1500 140 0 and look at the island.
- [ ] NPC → RACE!: you sit in a boat on the grid, and the clock starts at the arch.
- [ ] 2 laps: the times and personal best are saved; the leaderboard and the NPC board show the record.
- [ ] Fall off or leave the boat: after ~1.5 s you get a new boat at the last checkpoint.
- [ ] Red dye, `/spawn`, a disconnect and dying all return you to the lobby with your lobby items, and no boat is left behind.
- [ ] Spectate from the grandstand.
- [ ] A duel `/spawn` during "preparing arena..." leaves both players in the lobby.
- [ ] The HUD, podiums and sidebar update; the server TPS with 10+ players.

# Upgrading to V2.8.0

**Short version:** install `TierPVP-v2.8.0.mcaddon` over V2.7.1 or any older version. The pack UUIDs are the same and the version is 2.8.0; remove older packs if the world still lists them. Install both packs and open the same world. **Nothing is reset.** Then type **`/datacheck`** as the admin: it should list the new `pre_v2_8` backup.

The only build work is the 3 new maps, which are built automatically (see below). Nothing else needs a rebuild.

## What happens on the first start
1. **Backup first: `pre_v2_8`.**
   - Every profile is copied exactly as stored (the raw text), and every playtime value goes to `pre_v2_8_playtime`.
   - This is the same method as V2.7.1. It runs once per world, before V2.8 writes anything, and the backup is listed in `/admin` → Backups.
   - If it can't be written, the bulk migration is skipped and the admin is told. Profiles are then only written when they change in play.
   - Older backups (`pre_v2_7_1`, `pre_v2_7`, …) are never touched.
2. **All the V2.7.1 save-data guards stay:**
   - temporary profiles until the data is really read;
   - `save()` refuses outdated copies and empty profiles over progress.
3. **Still data version 28.** No field is removed or renamed. The new profile data is only written on first use:
   - the vow state;
   - pet unlocks (players who already finished CLOCKED OUT get NANAMI'S CLEAVER on their next join);
   - the one-time tier notice marker.

   The swap Elo bank and the anti-farm counters live in memory only.
4. **New world properties:**
   - `tpvp:roles` (BUILD / DEV);
   - `tpvp:buildzones`;
   - `tpvp:evstats` (OG NETHERITE tally, separate from profiles);
   - `tpvp:duovotes` (lobby corner).

## Things that look different (on purpose)
- **Tier labels:** the ranks are relabelled to LT5 < … < LT1 < HT5 < … < HT1, and **GT2 (2250)** and **GT1 (2500)** are new. The thresholds are unchanged, so nobody's Elo or rank number moves; only the label does. Everyone sees their old and new label once.
- **NethOP is weaker** (see the CHANGELOG). The original V2.7.1 NethOP only exists inside the OG NETHERITE event.
- **Kit menu:** first Main Kits or Extra Kits, then the kit.
- **Spawn protection is 5 s, and you can't attack while protected.**
- **Maps:** the 3 new FFA arenas and their duel copies are built automatically on the first start. Admins see "Building FFA map …" in chat, and an FFA map that is still being built says so. Existing arenas and the lobby are **not** rebuilt: the GT tiers appear on the ladder hologram, not as pillars.
- **Bow arrows do 2.5× damage.**

## Settings you may want to check (`config.js`)
- `admin.build`: player names that get the BUILD role. The DEV role is managed in game with `/dev`.
- `events.weights`: set an event's weight to 0 to switch it off. ELO RAIN is always 0 (admin only).
- `events.elo_rain`: pool limits (10–500, default 100) and number of drops.
- `attributeSwap.elo`: the 0.5 Elo per swap and its anti-farm limits.

## Rolling back
Install V2.7.1 again. It uses the same data version (28) and keeps unknown top-level fields. This was not tested with V2.8 data: V2.8-only content such as the Cart kit stats, vows and pets is simply not shown, and it may be dropped if V2.7.1 rewrites that block. If you also want the data from before the update, use `/admin` → Backups → **Before V2.8 update**. The current data is backed up first as `before_restore`.

## Known limits (honest notes)
- **OG NETHERITE:** the restore snapshots live in memory. They survive a death or a reconnect, but **not a server restart** during the event. A player who is outside the arena when the event ends keeps their lobby state.
- **Bow ×2.5:** an arrow is matched to the bow in the shooter's main hand.
- **Swap Elo bank:** in memory, so half an Elo not yet paid is lost on a restart.
- **Sky framing:** there is no per-player skybox, so the backdrop is `/fog` plus camera framing.
- **TRAIN CHOKE:** the train cars may stutter.
- **The End map** is in the overworld with an End fog (the add-on runs in one dimension).
- **CART PVP:** carts are credited as described in the CHANGELOG. The Cart bow has no Power.
- **New events:**
  - teams are shown with name-tag lines and coloured particles (no real scoreboard teams);
  - RED LIGHT GREEN LIGHT checks horizontal movement only, after a grace period;
  - ELO RAIN drops are particle markers, not items;
  - players still in placement can't collect ELO RAIN Elo;
  - late joiners can't win RED LIGHT GREEN LIGHT.

## In-game checklist (not done yet)
1. Open an upgraded world and run `/datacheck`. The profiles should be loaded and `pre_v2_8` listed.
2. Check that the Water Clutch water stays and a landing is rated SUCCESS.
3. Save an offhand layout, rejoin, and check it is applied.
4. Check the 5 s spawn protection in FFA, duels, Sumo and Practice.
5. Run each new event once from `/admin` → Events, including ELO RAIN with a small pool.
6. Play CART PVP on rails.
7. Visit the 3 new maps.
8. Check the corners, the KING OF VOWS, the pets and TRAIN CHOKE.
9. As the BUILD player, check that build mode only works inside a construction zone.

---

# Upgrading to V2.7.1 (save-data hotfix): what happens to player data

**Short version:** install `TierPVP-v2.7.1.mcaddon` over v2.7.0 (or any older version). It uses the same pack UUIDs, version 2.7.1; remove older packs if the world still lists them. Install both packs and open the same world. **Nothing is reset.** Then type **`/datacheck`** (as the admin) and read the result.

## 1. What happens on the first start
1. **Backup first: `pre_v2_7_1`.**
   - Every profile is copied **exactly as stored** (the raw text, not re-encoded), and every playtime value goes to `pre_v2_7_1_playtime`.
   - This happens before anything is written, once per world. The backup is listed in `/admin` → Backups.
   - If it cannot be written, the bulk migration is skipped and the admin is told. Profiles are then only written when they change in play, and the backup is tried again on the next start.
2. **Load.** The saved data counts as loaded only when it was really read. If reading fails:
   - nothing is written;
   - players get a temporary profile that is never saved;
   - the read is retried every few seconds, and the admin sees a red `[TierPvP data]` message.
3. **Migration.** The same steps as V2.7.0, and still `dataVersion` 28. A V2.3-era profile goes through every step in one load.
   - **Damaged values are kept, never dropped:**
     - a whole profile that cannot be read is kept as `bak:unreadable:<id>`;
     - a damaged field is kept as `legacy_<field>`, or `legacy_cos_titles`, `legacy_mace` and so on.
   - Unknown fields are kept as they are.
   - Idempotent: 5 reloads in a row change nothing (tested).
4. **Repair of earlier losses** (`CONFIG.data.recoverFromBackups`).
   - Applies to a saved profile that is **empty** (no stats, no unlocks) while one of the automatic backups (`pre_v2_7`, `pre_v2_6`, …, `pre_v2_2`, `manual`, …) still has progress for that player.
   - That progress is put back, newest backup first. Unlocks earned since are kept. The profile gets `recovered: {from, at}`, and the admin is told.
   - Players an admin reset are skipped: those in the admin log, and anyone with the new `resetAt` marker.
   - **Limit:** progress that never reached any backup cannot be recovered by the add-on.
5. **Player id changed** (`CONFIG.data.recoverByName`).
   - Applies when a player joins with an id that has no profile, while exactly **one** saved profile has their name and that profile's owner is not online.
   - That profile and its playtime are moved to the new id. A copy is kept as `bak:idchange:<old id>`, and no duplicate is left.
   - With two or more matches, nothing is moved and the admin is told.
   - **Assumption:** two *different* students with exactly the same display name, where one is genuinely new, would be treated as the same player. Set `recoverByName: false` in `config.js` if that can happen in your class.

## 2. Root cause: what was proven
**Method:** V2.6.0 and V2.7.0 were compared line by line (`git diff v2.6.0 v2.7.0`), then the complete add-on of each release was run in a simulated engine (`tests/harness`). The simulated world's dynamic properties persist between processes, so closing and reopening the world is real.

- **The V2.6 → V2.7 changes do not lose data.**
  - The storage keys are unchanged (`tpvp:p:<player id>`, playtime `tpvp:t:<player id>`), and so is the namespace.
  - The pack UUIDs are unchanged since V2.0.
  - Nothing reads storage at import time, so there is no early-execution read.
  - The new `feats` / `fx` blocks are only written on first use.
  - Worlds saved by the **real** V2.3.0, V2.6.0 and V2.7.0 code load with every value intact (`tests/fixtures`, made by `tools/make-persistence-fixtures.mjs`).
- **The data-loss path (in every version since V2.1, including V2.7.0):** `loadAll()` set `loaded = true` **before** reading, and `getProfile()` saved a fresh blank for any id that was not in memory, without checking storage.

  So a single failed or incomplete read at the first profile lookup left the in-memory list empty for the whole session, and each player who joined got a **750-Elo blank written over** their real profile.
  - V2.4+ makes the first lookup within the first ticks after scripts start, for players who are already online. V2.3 made it 5 ticks after a join.
  - `node tools/reproduce-v270-loss.mjs` shows it on the V2.7.0 world fixture:

    | | V2.7.0 / V2.6.0 code | V2.7.1 |
    |---|---|---|
    | HostStudent | Elo 1234 → **750**, kills 87 → **0**, 3 kit ratings → **0**, 4 titles → **0** | unchanged |
    | GuestStudent | Elo 905 → **750**, kills 12 → **0** | unchanged |
    | OfflineStudent (did not join) | unchanged | unchanged |
- **Related paths, also fixed:**
  - playtime cached `0` after a failed read and saved it over the real total;
  - a stored value that was not a profile object was replaced by a blank without a copy;
  - a changed player id gave the player a new blank profile, while their real one stayed under the old id (hidden, not destroyed);
  - a damaged `id` field made saves go to another key (a duplicate);
  - a menu holding an old copy of a profile could save it over a newer one.
- **Not proven:** which of these happened in a particular world. Engine read failures and player-id changes cannot be produced outside Minecraft. **`/datacheck` in the affected world tells you:**
  - `Storage readable: no` (or earlier data notes) → read failure;
  - `Moved to a new player id` → id change;
  - `Restored from a backup` → blanks had been written earlier;
  - `new players` larger than expected → profiles created new.

## 3. Tested migration paths (simulation, not in the game)
| From | To | Result |
|---|---|---|
| V2.3.0 world (real V2.3.0 code) | V2.7.1 | every value kept, `pre_v2_7_1` = exact copy, playtime unchanged |
| V2.6.0 world (real V2.6.0 code) | V2.7.1 | same |
| V2.7.0 world (real V2.7.0 code) | V2.7.1 | same, including killstreak records, trails, cosmetics, quests, layouts, variants and Water Clutch |
| V2.7.1 | V2.7.1 (×5 reloads) | no drift; backups written once |
| V2.7.0 world with an empty (overwritten) profile + backup | V2.7.1 | progress restored from the backup |
| V2.7.0 world, storage unreadable at first lookup | V2.7.1 | nothing overwritten; loads after the retry |

**Going back to v2.7.0** is possible: the data shape is the same. But v2.7.0 still has the data-loss path, so don't.

## 4. What still needs testing inside Minecraft Education
Nothing in V2.7.1 has run in the game. The checks are typecheck, the validator and 371 automated tests on a simulated engine. Please check:

1. **Single player, existing world:** open the world, then run `/datacheck` → `Storage readable: yes`, `pre_v2_7_1` listed, your profile `found: yes`, `missing fields: none`. Your Elo, kits, titles and playtime should look as before.
2. **Reload:** play a duel or an FFA kill (your Elo changes), leave the world, open it again, and check that the change is still there.
3. **Multiplayer (host + at least one guest):** both players keep their own stats. The guest leaves and rejoins and keeps their progress. Run `/datacheck <guest name>`.
4. **Data notes:** red `[TierPvP data]` messages, or a `Recent data notes` list in `/datacheck`, mean something was blocked, moved or restored. Keep a screenshot.
5. **Content log** (Settings → Creator → Content log): look for `[TierPvP] DATA:` lines.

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
