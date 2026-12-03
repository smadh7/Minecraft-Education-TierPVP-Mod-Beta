# Tier PvP for Minecraft Education

A Java-style **PvP tier server** (in the style of MCTiers) packaged as an add-on for **Minecraft Education 26.32**. It runs on the Bedrock 1.26.3x engine.

- Elo-based tiers from **LT5 up to HT1**, and since V2.8 **GT2 / GT1** on top, plus **Unranked**. Your tier is shown above your head and in chat.
- A live **leaderboard at spawn** that updates on every kill.
- **FFA** and **Duels**. Duels use private arenas with random matchmaking, or you can challenge someone with `/duel <player>`.
- **26 kits** (20 popular Java/practice kits, 5 V2.7 kits with passive perks and the V2.8 **CART PVP** kit), in a **Main Kits / Extra Kits** menu. **7 maps** (plus a sumo platform), and a Java-faithful **attribute swapping** emulation.
- **V2:**
  - a network-style **hub lobby** with separate FFA, Duels and Practice wings, clickable NPCs, a leaderboard hall and info boards;
  - **Practice vs AI**, including a Netherite Boss with totems (never affects Elo);
  - **combat-log** penalties;
  - an **/admin panel**;
  - a **playtime** tracker;
  - **rank-up effects**.
- **V2.3:** `/export` + `/import` between worlds and 8 FFA minigame events.
- **V2.4:** **quests** and questlines, equippable **titles** (including live #1/#2/#3 and Veteran), cosmetic **Victory Flashes**, 3 **Mace variants**, a **kit layout editor**, potion effects that survive kill refills, Trapper sand + netherrack and a real fix for the bucket bug.
- **V2.4.1:** an ADMIN title for admins only, FORMER GOD, no automatic title suffixes, a reliable select-and-confirm kit editor, separate layouts per variant, **Spear variants**, Victory Flashes with killer movement and victim reactions plus a bottom-screen prompt, a staged Cosmic rise, a new black hole look, a **Cosmetics** page and the **TOJI WORM** companion.
- **V2.5:** the **Annex**, a new park behind two gates in the lobby's south wall: **WATER CLUTCH** (one water bucket, one drop, its own rating: **+5** clean landing / **−20** miss), a never-rated **training tower** with 5 heights, **3 parkour routes** (Easy / Medium / Hard) with records, spectator **stands** and an elevated **Sky Deck**, a **cosmetic showcase**, a Hall of Fame and three secrets.
- **V2.6 (polish):** Victory Flashes with real **limb animations** (strikes land on the victim's reaction, a finale per flash) and a cleaner camera hand-back; the **Animal kit** fully fixed (adoption, the cap, targeting, cleanup, own witch, refill eggs); **crystal and anchor kills** now credit the player who set them off; a full [kit audit](docs/KIT_AUDIT_V2.6.md).
- **V2.13.1 ("Elytra Fix"):** the Mace / Spear kit elytra arrives reliably. It is handed out one tick after the kit as its own change (with the chestplate it swaps with), so it no longer needs eating or moving an item to show up or equip. Never duplicated, never over another item. No data changes.
- **V2.13.0 ("Temp Substitute Admin, Quest Elo"):** **TEMP SUBSTITUTE ADMIN** (CHIANG_O, `/tsa`): a limited, identity-bound helper role that may only recover stuck players, send players to the lobby and rebuild the world. No Elo, roles, kits, Death Note, events or settings. **Quests reward Elo** (one-time, 2–40 per quest, 286 total, never more than half of the Elo the required fights give; paid exactly once; nothing retroactive). **Victory Flash polish:** 33 in-between frames, no one-tick flicker, the same lengths and rules. No data migration.
- **V2.12.0 ("Staff, Custom Kits and the Death Note"):** **softlocks** fixed at the root (every respawn runs one complete recovery; each death is handled once). **Staff roles** DEV and MODERATOR (`/dev add NAME [dev|mod]`, `/dev role`, `/mod`), neither with admin powers. **Custom Kits:** staff design kits in `/kitlab`, and the ADMIN reviews, approves + publishes or denies them in the `/admin` inbox; kit codes for sharing and backup; published kits are FFA-only and unrated. **ADMIN Death Note** (`/give @s tierpvp:deathnote`, fictional, ADMIN only) and the **DEATH NOTE event** (one-use note; −2 Elo per death, 0.3× holder Elo). **Spear** buff with a **Binding Vow step** on kit choice; quiet **Combo** nerf; **ELO Nuke** = 30; new **JESUS** and **CAPE AURA** flashes, the CAPE cosmetic; rounded Ice Boat turns. No data migration.
- **V2.11.0 ("Victory Flash: every flash its own art, real Water Clutch fix"):** each of the 9 Victory Flashes gets its own palette, background, silhouette choreography, impact frames and finish (TRAIN CHOKE shows the **real in-game train**, COLLAPSE throws block rubble, the COSMIC black hole has layered depth). A short non-gore dark-red impact marks the victim's spot (FULL only). **Flash Elo:** watch a flash for 1 s and keep the full gain; skip it on an eligible kill and lose 1 or 2 of that kill's gain. **ALLOW SKIPPING VICTORY FLASHES** is a per-player setting. **Repeat kills:** the 3rd+ kill of the same player within 60 s gives 0 Elo. **Water Clutch:** the real cause is found and fixed (the sea-lantern aim mark refused the bucket). **Binding Vows** are easier with a detail page before you accept, plus the new **HEAVY SACRIFICE** pact for the Spear kit; the Spear kit's main spear is now **Netherite**. **Express Line:** 10 duel wins + a kill with the Mace or Axe kit. **Ice Boat:** every turn is wider. No data migration.
- **V2.10.0 ("Victory Flash: cinematic overhaul + SKIP"):** Victory Flashes get full-screen anime-style frames (wipe, impact frames, a neon-strip sweep, a silhouette, geometric shards, a VICTORY finish, letterbox bars) from the resource pack, the HUD hides while one plays, and a **Screen effects** setting (FULL / SOFT / OFF) is added. **SKIP** with JUMP / SNEAK or `/tpvp:skip` skips only your own view; cutscenes can never be skipped. No data migration. What Education supports and the in-game test list are in [docs/VICTORY_FLASH_RESEARCH.md](docs/VICTORY_FLASH_RESEARCH.md).
- **V2.9.2 ("Show preparation: save-data safety"):** no new features and no data migration. DEV / BUILD roles, Ice Boat best times, OG NETHERITE totals, the admin log, build zones and server settings are never written over a value that could not be read (damaged values are backed up first). Ice Boat times follow a player whose id changed. An unreadable profile is read again during the session. Everyone's progress is written once more when the world closes. See [docs/CHANGELOG.md](docs/CHANGELOG.md).
- **V2.9.1 ("Emergency patches, map expansions & gameplay overhaul"):**
  - **Water Clutch:** the water no longer vanishes after you place it (the empty bucket could scoop it back up), landings are judged reliably, and the result is given exactly once.
  - **Maps:** the copper map is now called **COPPER DIMENSION** (same map, same arenas); a new **THE SIFT** inspired by the look of the new Sift dimension (pink meadows, a blue-stone Carapace, glowing ichor ponds, an echo canyon); **Ocean Island** is much bigger (an archipelago with a lighthouse, bridges, a sea arch and a shipwreck).
  - **CHAOS** now runs **every event**, one coordinated phase after another (see [Minigame events](#minigame-events-v23)).
  - **Lobby:** the KING OF VOWS area is now a dark red **shrine** (pillars, tiered roof, bone gate, Binding Vows circle). The NPC and the vows are unchanged.
  - **Ice Boat:** **EASY**, **MEDIUM** (the original track; old records are kept there) and **HARD**, each with its own route, checkpoints, personal bests and board.
  - **Roles and commands:** the **DEV** role with the **CREATIVE MIND** title (`/dev add|remove|list`, admins only, no admin powers) and a working **`/tpvp:effect`** for players with tier name tags.
- **V2.9 ("Stability & Ice Boat"):**
  - **Fixes:** a duel `/spawn` during "preparing arena..." no longer creates an untracked duel; practice refuses build mode up front. Water Clutch, offhand, spawn protection, tiers, Cosmic, OG NETHERITE and softlocks were audited, with new tests.
  - **Performance:** about 9× fewer scoreboard writes, 4× fewer lobby inventory scans, no idle NPC property writes, half the ELO RAIN particles. See [docs/PERF.md](docs/PERF.md).
  - **Ice Boat Racing:** an isolated time-trial track on a winter island (boost bridge, tunnel, underwater tube, grandstand), with personal bests and a leaderboard. It never touches Elo or stats. See [Ice Boat Racing](#ice-boat-racing-v29).
- **V2.8 ("Vows, Carts & Chaos"):**
  - **Fixes:** Water Clutch water, offhand layouts, **5 s spawn protection everywhere** (no hits either way), softlocks (watchdog + admin `/unstuck`), the tier ladder order (+ GT2 / GT1), the NethOP balance, the Cosmic rework.
  - **BUILD / DEV roles** and the **OG NETHERITE** event.
  - **8 new events** (RED VS BLUE, WAR, AMERICAN SHENANIGANS, CHAOS, HUSS EM, RED LIGHT GREEN LIGHT, ZOMBIE APOCALYPSE, admin-only ELO RAIN).
  - **3 new maps** (THE SIFT, OCEAN ISLAND, THE END DIMENSION) and the **CART PVP** kit.
  - **Combat:** bow damage ×2.5 and 0.5 Elo per valid attribute swap.
  - **Cosmetics:** new pets (NANAMI'S CLEAVER, TUNG TUNG TUNG SAHUR, …), the Victory Flash overhaul and **TRAIN CHOKE**.
  - **Lobby:** the BRAINROT and TRUMP vs NETANYAHU corners, the **KING OF VOWS** with Binding Vows.
  - See [docs/CHANGELOG.md](docs/CHANGELOG.md).
- **V2.7.1 (save-data hotfix):** fixes profiles being replaced by fresh 750-Elo ones (a load flaw present since V2.1), recovers profiles after a player-id change and from the automatic backups, `pre_v2_7_1` backup, `/datacheck` admin diagnostics. No new features.
- **V2.7 (content):** **5 new kits with passive perks** (Assassin, Paladin, Berserker, Tidecaller, Ranger); real **killstreaks** (legit FFA kills only) with milestones and records; **13 quests** in 4 new lines with difficulty levels; **17 titles**; lobby **trails** and win **celebrations**; transformed Animal-kit pets keep their owner. See [docs/KITS_V2.7.md](docs/KITS_V2.7.md).
- Uses **only stable Script APIs**: `@minecraft/server` 2.6.0 and `@minecraft/server-ui` 2.0.0. It needs **no experiments**, no Beta APIs and no `graphics.pbr`.

![Colosseum](docs/maps/colosseum.png) ![Forest Ruins](docs/maps/forest.png) ![Nether Citadel](docs/maps/citadel.png)

_Top-down renders of the three maps, generated straight from the build code by `tools/preview-maps.mjs`._

---

## Install (no Node / NPM needed)

Ready-made files are in the [`releases/`](releases/) folder of this repo. When the release workflow can run, they are also attached to each [GitHub Release](../../releases).

| File | What it is |
|---|---|
| [`TierPVP-v2.13.1.mcaddon`](releases/v2.13.1/TierPVP-v2.13.1.mcaddon) | **Use this.** Both packs in one file |
| [`TierPVP_BP-v2.13.1.mcpack`](releases/v2.13.1/TierPVP_BP-v2.13.1.mcpack) | Behavior pack only |
| [`TierPVP_RP-v2.13.1.mcpack`](releases/v2.13.1/TierPVP_RP-v2.13.1.mcpack) | Resource pack only (needed by the BP; it moves the stats bar to the top and the quest tracker to the top right, holds the flash animations since V2.6 and the flash screen-effect frames since V2.10) |
| [`releases/v2.9.2/`](releases/v2.9.2/), [`releases/v2.9.1/`](releases/v2.9.1/), [`releases/v2.9.0/`](releases/v2.9.0/), [`releases/v2.8.0/`](releases/v2.8.0/), [`releases/v2.7.1/`](releases/v2.7.1/), [`releases/v2.7.0/`](releases/v2.7.0/), [`releases/v2.6.0/`](releases/v2.6.0/), [`releases/v2.5.0/`](releases/v2.5.0/), [`releases/v2.4.1/`](releases/v2.4.1/), [`releases/v2.4.0/`](releases/v2.4.0/), [`releases/v2.3.0/`](releases/v2.3.0/), [`releases/v2.2.1/`](releases/v2.2.1/), [`releases/v2.2.0/`](releases/v2.2.0/), [`releases/v2.1.0/`](releases/v2.1.0/), [`releases/v2.0.0/`](releases/v2.0.0/), [`releases/v1.0.0/`](releases/v1.0.0/) | Previous versions, kept as backups |

**Updating from any version (V2.7.1 save-data hotfix)?** Install the v2.7.1 `.mcaddon` and open the same world, then type `/datacheck` as the admin. A `pre_v2_7_1` backup (exact copy of every profile + playtime) is written before anything else; a profile is never replaced by an empty one, and empty profiles get their progress back from the automatic backups. See [docs/MIGRATION.md](docs/MIGRATION.md) → V2.7.1. **Updating from v2.6.0?** Install the v2.7.1 `.mcaddon` and open the same world. A `pre_v2_7` backup is written first; V2.7 only stamps the data version and writes the new killstreak records / trails the first time they are needed, so every stat, Elo and Water Clutch rating is untouched. **Updating from v2.5.0?** Install the v2.7.1 `.mcaddon` (both packs: the resource pack has the new flash animations) and open the same world. A `pre_v2_6` backup is written first; V2.6 adds **no** profile fields, it only stamps the data version, so every stat, Elo and Water Clutch rating is untouched. **Updating from v2.4.x?** Install the `.mcaddon` and open the same world. A `pre_v2_5` backup is written first; V2.5 only *adds* annex secrets (and Water Clutch / parkour data the first time someone plays). Elo and every other stat are untouched. The annex is built next to the lobby on the first start (about a minute). **Updating from v2.3.0 or v2.2.x?** Install the `.mcaddon` and open the same world. A `pre_v2_4` backup is written first, then the new V2.4 fields (quests, titles, flashes, layouts, Mace variant) are only *added*; nothing is reset. **Updating from V2.1 (or V2)?** Install the `.mcaddon` and open the same world. All player data is kept, and a backup (`pre_v2_2`) is written first. See [docs/MIGRATION.md](docs/MIGRATION.md) and [docs/CHANGELOG.md](docs/CHANGELOG.md).

1. Open the file on GitHub and click **Download raw file** (the ⤓ button).
   - The file is already a proper `.mcaddon` / `.mcpack`. Don't unzip or rename it.
2. Double-click the downloaded file. Minecraft Education imports the behavior pack and the resource pack.
   - If double-clicking doesn't work, open Minecraft Education first, then open the file again.
   - Updating from V1? The V2 packs have version 2.0.0, so Minecraft keeps them apart. In the world settings, remove the old V1 packs and activate V2. Your Elo, stats and maps are kept, and the lobby rebuilds itself once.
3. Create a world. A **Flat** world (or any world) works; everything is built high in the sky (around y 140–160), well away from the terrain.
4. In **Add-Ons / Behavior Packs**, activate **Tier PvP**. Its resource pack is activated automatically.
   - You do **not** need to enable any experiments.
5. Start the world. On first load the add-on builds these automatically, in about a minute:
   - the spawn lobby and leaderboards,
   - the three FFA maps,
   - 20 private duel arenas.

   Admins see progress messages in chat.

The host (or anyone with operator permission or the `tpvp_admin` tag) is an admin. Admins can run `/setup force` to rebuild everything.

## How to play

At spawn you get a few menu items. Use them like any item (right-click, or long-press on touch screens):

| Item | Action |
|---|---|
| Diamond sword | **Duels**: ranked queue, challenge a player, see requests |
| Iron axe | **FFA**: pick a map and a kit |
| Compass | Rejoin your last FFA |
| Netherite sword | **Practice vs AI** |
| Nether star | Profile, per-kit stats, leaderboards |
| Spyglass | Show / hide your **stats bar** (rank, Elo, K/D, W/L, playtime at the top of the screen). Saved per player |
| Red dye | Leave the queue |
| Book | **V2.4 menu**: Quests, Titles, Victory Flashes, Mace Variant, Kit Layouts, Help & Settings (every page has Back) |
| Cherry sapling | **AFK garden** (`/afk`). Inside, the clock takes you back |

### Commands

All commands also work with the `tpvp:` prefix, for example `/tpvp:duel`.

| Command | Description |
|---|---|
| `/duel <player> [kit] [map]` | Challenge someone. With no kit, a kit/map picker opens |
| `/accept [player]`, `/deny [player]` | Answer a challenge |
| `/queue [kit]` | Ranked matchmaking against a random opponent near your Elo |
| `/leave` | Leave the queue |
| `/ffa [map] [kit]` | Join Free For All |
| `/spawn`, `/hub` | Back to spawn. Forfeits an active duel; blocked for 15 s after combat in FFA |
| `/stats [player]` | Profile: Elo, tier, K/D, streaks, per-kit Elo |
| `/leaderboard [kit]` | Top 10, overall or per kit |
| `/tiers` | The tier ladder and how far you are from the next tier |
| `/c <message>` | Chat with your tier tag: `[HT3] Steve: gg` |
| `/practice` | Practice against AI opponents (never changes Elo) |
| `/iceboat` | **V2.9.** Ice Boat Racing menu: race, spectate, leaderboard (never changes Elo) |
| `/playtime [player]` | Total time played (hours and minutes) |
| `/afk` | Go to the protected AFK garden, or leave it. Not allowed in combat or while in a game |
| `/hud` | Show / hide your stats bar (saved for you) |
| `/admin` | **Admin panel.** Only for the admin username (`MADHUP`); checked on the server. For other operators it toggles build mode, as in V1 |
| `/setup [force]` *(admin)* | Build or rebuild the lobby and arenas |
| `/setelo <player> <elo>` *(MADHUP)* | Set a player's overall Elo (0–5000). **Works for offline players** (saved data). Shows a confirmation first |
| `/addelo <player> <amount>` *(MADHUP)* | Add to a player's Elo; a negative amount subtracts. Offline players too. Confirmation first |
| `/resetstats <player>` *(MADHUP)* | Reset a profile (playtime kept). Offline players too. Confirmation first |
| `/export [label]` *(MADHUP)* | **V2.3.** Export all TierPvP data as a portable code (books / copy boxes / content log). Never changes the world. See [Moving data between worlds](#moving-data-between-worlds-v23) |
| `/datacheck [player]` *(MADHUP)* | **V2.7.1.** Read-only save-data check: storage readable, backups, saves (ok / failed / retrying / blocked), unreadable / moved / restored profiles, and for one player: profile found, data version, migrated, last save, missing fields |
| `/import` *(MADHUP)* | **V2.3.** Import an export from another world: preview, conflict choice, confirmation, backup first, undo |
| `/event` *(MADHUP)* | **V2.3.** Minigame events: on / off, start any event now, stop the current one |
| `/quest` | **V2.4.** Quest Book. `/quest start <id>`, `/quest progress`, `/quest cancel`, `/quest list`, `/quest hud` (tracker on / off) |
| `/layout [edit\|done]` | **V2.4.** Kit layout editor (lobby only). `done` saves and ends drag-and-drop editing |
| `/wc [join\|leave\|train]` | **V2.5.** Water Clutch: join / leave the queue, or open training. With no argument: leaves the queue if you're in it, otherwise opens the Water Clutch menu |
| `/wctrain [height]` | **V2.5.** Water Clutch training tower (8, 16, 24, 32 or 40 blocks). Never changes your rating |
| `/parkour [quit\|times]` | **V2.5.** Stop the current parkour run, or show your best times. With no argument: the parkour menu |
| `/unstuck [player]` *(admin)* | **V2.8.** Softlock check: diagnose and recover a stuck player (input locks, camera, game mode, session). Never changes Elo |
| `/build` *(BUILD role)* | **V2.8.** Build Panel: switch build mode on / off (Creative, but only inside construction zones set by the admin) |
| `/dev [add\|remove\|list] [player]` | **V2.8.** DEV panel. Only admins can add, remove or list developers. **V2.9.1:** developers get the **CREATIVE MIND** title, diagnostics, self utilities and the Build Panel, but no admin powers |
| `/dev add NAME [dev\|mod]`, `/dev role NAME dev\|mod` | **V2.12.** Add a DEV or MODERATOR (a menu asks when no role is given) or change the role. `/dev list` shows roles. Admins only |
| `/tsa` | **V2.13.** TEMP SUBSTITUTE ADMIN panel (CHIANG_O; identity-bound): recover stuck players, send players to the lobby, rebuild the world. Nothing else |
| `/mod` | **V2.12.** Moderator panel: recover stuck players (no Elo change), staff list, build tools, Kit Lab. No admin powers |
| `/kitlab` | **V2.12.** Custom Kit Lab for DEV, MODERATOR and the ADMIN: create, edit, export / import kit codes. Only the ADMIN approves and publishes |
| `/tpvp:effect <player\|@a\|@p\|@r\|@s> <effect\|clear> [seconds] [amplifier] [hideParticles]` *(admin)* | **V2.9.1.** Alias `/eff`. Works with TierPvP name tags (vanilla `/effect` matches the full name tag, so `[LT4] Steve` failed). Exact name, then a unique start of a name; clear errors for unknown effects, offline or ambiguous names |

Names with spaces need quotes: `/setelo "Some Name" 1200`. A partial name works; if several players match, a list opens.

## Ranking

Rating uses the standard Elo expected-score formula (`E = 1 / (1 + 10^((Rb − Ra) / 400))`), with the K-factor and multipliers below.

| | Value |
|---|---|
| Starting Elo | **1000** (Unranked) |
| K-factor | 40 for your first 10 rated fights, then 32 |
| FFA kill | **×0.7** |
| Duel win | **×1.2** |
| Death / loss | **80%** of what the winner gains, so deaths hurt but the ladder stays climbable |
| Per-fight change | at least 1, at most 60 |
| Anti-farm (FFA) | **V2.11:** per killer–victim pair, in a rolling 60 s window: the 1st and 2nd kill give full Elo, the 3rd and later give 0 (the kill still counts as a kill). Other pairs, high Elo and small servers are never limited. Duels keep their 30 min rule |
| Anti-farm (Duels) | The 4th+ rematch of the same pair within 30 min is reduced |

Beating someone above you is worth a lot. Beating someone far below you is worth little.

With even opponents:
- an FFA kill is about **+11 / −9**,
- a duel is about **+19 / −15**.

A new player reaches LT5 in roughly **5 duel wins** or about **8 FFA kills** (this is unit-tested).

Kills by void, fall, lava, crystals or arrows are credited to your last attacker within 15 s. Combat-logging counts as a defeat (see below).

### Elo toast and rank-ups

- After every rated fight, the action bar shows the change and the before/after Elo, with a sound, for example `▲ +19 Elo (1180 → 1199)`.
- Ranking up shows a title card, plays a sound, makes a particle ring, and announces it to the server.
- The **first time** you ever reach a tier, you get a short "title unlocked" camera shot.
  - It plays in the lobby after the fight, never mid-fight.
  - Movement is locked for about 5 s, then everything is restored.
  - It plays **once per tier per player**: never again on rejoin, and not after dropping a tier and climbing back. This is tracked in the profile as `bestRank`.

### Tiers

| Tier | Elo | Title |
|---|---|---|
| GT1 **(new)** | 2500+ | Combat Immortal |
| GT2 **(new)** | 2250 | Combat Legend |
| HT1 | 2000 | Combat Grandmaster |
| HT2 | 1800 | Combat Master |
| HT3 | 1650 | Combat Ace |
| HT4 | 1500 | Combat Elite |
| HT5 | 1375 | Combat Specialist |
| LT1 | 1250 | Combat Veteran |
| LT2 | 1150 | Combat Cadet |
| LT3 | 1050 | Combat Fighter |
| LT4 | 975 | Combat Novice |
| LT5 | 900 | Combat Rookie |
| — | < 900 | **Unranked** |

**V2.8** fixed the ladder order to **LT5 < LT4 < LT3 < LT2 < LT1 < HT5 < HT4 < HT3 < HT2 < HT1** and added **GT2** and **GT1** on top. Every rank kept its Elo threshold and only got a new label, so nobody moved up or down; each player sees their old → new label once.
V2.1 moved every threshold down by exactly 200 Elo (LT5 now starts at 900), so nobody dropped a tier.
New players are in **placement** until their first 10 kills: their tier shows as Unranked and their rating then starts at **750**.

The titles follow MCTiers' title names.
- Your tier and title appear **above your head** (name tag), on the **spawn leaderboard**, in kill and duel messages, in rank-up announcements and in `/c` chat.
- Each kit also keeps its own Elo and leaderboard (`/leaderboard <kit>`), like per-gamemode tiers on MCTiers.

## Kits

Kits were redesigned in V2.1. Each kit has its own role and loadout, and every kit has wind charges.
**Netherite armour is never enchanted. Diamond armour is always enchanted**, except on the Animal kits, which use plain diamond on purpose.
**V2.8:** the kit menu first asks **Main Kits** (the tier kits) or **Extra Kits** (everything else: the V2.7 perk kits, Sumo / Boxing / NoDebuff-style kits, Trapper, Animal Kits and CART PVP), then shows the kit list. Each button shows the kit's role and an equipment preview.

| Kit | Modes | Role | Highlights |
|---|---|---|---|
| Sword | FFA, Duel | Duelist | Diamond P2, Sharpness II sword, snowballs, regen and speed |
| Axe | FFA, Duel | Shield Breaker | Shield, axe, sword, crossbow and bow |
| UHC | FFA, Duel | Survivalist | Golden Heads, lava, water, cobwebs, rod, blocks |
| Pot | FFA, Duel | Potion Master | Diamond P4, a full inventory of Healing II, Strength II, Speed II |
| NethOP | FFA, Duel | Netherite Brawler | Plain netherite. **V2.8 rebalance:** Sharpness IV / Fire Aspect I sword, Strength I, 2 totems, 12 gapples, 14 Healing II, 8 pearls (the original kit lives on in the OG NETHERITE event) |
| SMP | FFA, Duel | SMP Veteran | Plain netherite, axe, shield, webs, totems, 3 stacks of wind charges |
| Crystal | FFA, Duel | Crystal Demolitionist | Crystals, anchors, glowstone, obsidian, 10+ totems |
| Mace | FFA, Duel | Sky Striker | Density and Breach maces, **Elytra (about 20 s of flight)**, 3 stacks of wind charges |
| NoDebuff | FFA, Duel | Pot Classic | Prot II, insta-heal II pots, Fire Aspect |
| Debuff | FFA, Duel | Debuffer | NoDebuff plus poison, slowness and weakness splashes |
| BuildUHC | FFA, Duel | Builder | Blocks, lava, water, rod, bow |
| Gapple | FFA, Duel | Tank | Prot IV, 64 gapples, two spare armour sets |
| Combo | FFA, Duel | Combo Artist | God apples, spare armour, Speed |
| Sumo | Duel only | Pusher | No weapons. Best of 3: fall off and you lose the round |
| Boxing | Duel only | Boxer | First to **50** hits wins (admins can choose 30 or 50). No damage |
| Archer | FFA, Duel | Marksman | Power III Infinity bow, quick-charge crossbow, leaping |
| Soup | FFA, Duel | Soup Refiller | Stews heal 3.5 hearts instantly |
| Diamond SMP | FFA, Duel | Diamond Survivor | SMP with enchanted diamond, 3 stacks of wind charges |
| Spear | FFA, Duel | Lancer | Netherite lunge spear (V2.11; Diamond under HEAVY SACRIFICE) + a spare diamond spear, sword, shield, 3 stacks of wind charges |
| Classic | FFA, Duel | Old-School | Iron gear, rod, bow, flint and steel |
| Assassin **(V2.7)** | FFA, Duel | Shadow Striker | Chainmail P2, Sharpness IV sword, invisibility. Perk **Backstab**: +1 heart from behind |
| Paladin **(V2.7)** | FFA, Duel | Holy Guardian | Diamond P2, shield, healing splashes, Resistance + Slowness. Perk **Valor**: Absorption after a kill |
| Berserker **(V2.7)** | FFA, Duel | Bloodrager | Iron P1, Sharpness III diamond axe, no shield. Perk **Bloodlust**: Strength at low health |
| Tidecaller **(V2.7)** | FFA, Duel | Storm Thrower | Loyalty tridents, Depth Strider, water. Perk **Undertow**: trident hits slow |
| Ranger **(V2.7)** | FFA, Duel | Crossbow Skirmisher | Piercing / Multishot crossbows, tipped arrows. Perk **Fleet Foot**: Speed after a ranged hit |
| **Trapper** | FFA, Duel, Practice | Trap Engineer | Blocks, pickaxe, redstone, repeaters, comparators, buttons, levers, target blocks, redstone blocks, **pistons, sticky pistons and observers** (every mode since V2.2), tripwires, pressure plates, dispensers, webs, lava, water, powder snow. |
| **Animal Kits** | FFA, Duel, Practice | Beast Tamer | Plain diamond armour, diamond sword, and spawn eggs of one mob you pick |
| **CART PVP (V2.8)** | FFA, Duel | Rail Demolitionist | TNT minecarts, rails, activator rails, redstone torches, a Flame bow, Blast Protection III diamond. The kill goes to whoever last hit or Flame-lit the cart, otherwise to the player who placed it. Carts are removed after 60 s or when nobody is within 24 blocks |

**Mace elytra:** the elytra comes with exactly 21 durability. Vanilla elytras use 1 durability per second of gliding and stop at 1, so that is about 20 s of flight.
The script also counts your gliding time and only ever *lowers* durability, so repairs, Mending and swapping elytras can't extend it.
A fresh elytra comes only from a new life or a legitimate FFA kill. A farmed kill (anti-farm factor 0) refills the kit but not the flight time.

**Trapper:** you can place blocks and mine the map inside your own arena, down to 1 block below the floor.
Every change is recorded in a journal, and the arena is restored when your life there ends: death, `/spawn`, disconnect, combat log, or map/kit switch.
The journal is saved in the world, so a crash or restart restores the blocks on the next start. Two Trappers in one arena never undo each other's live traps.
**Blueprint repair (V2.2):** pistons, observers and lava + water (cobblestone/obsidian) change blocks without a player event, so in FFA (never rebuilt) the area around everything a Trapper touched is compared with the map's own build plan when their life ends, and every block that differs is put back, spread over a few ticks. Duel arenas are rebuilt from the plan after every match; practice pits are repaired between rounds (V2.2.1) and rebuilt when you leave.
**Lava cleanup (V2.2.1), every mode:** the moment a Trapper's life ends (death, disconnect, combat log, forfeit, /spawn, leaving, switching FFA arena), their lava, water and powder snow are removed: the sources *and* the flowing lava, in FFA, Duels and Practice. Buckets are tracked exactly (the cell that really got the liquid is journaled, not a guess). The cleanup is owner-aware: another **living** Trapper's lava, water and blocks are kept until *their* life ends, and the map's own water (ponds) is never touched. If the area isn't loaded, the cleanup waits (saved in the world) and runs as soon as it is.
Not in the kit on purpose: slime / honey blocks (flying machines could carry blocks out of the repair area) and TNT (explosions).
Kit items never survive into the lobby: everything that isn't a lobby item (e.g. the lava bucket) is removed after a death, `/spawn`, forfeit, disconnect/combat log or restart, re-checked a few ticks later and then every second.
Limit: 600 changed blocks per life.

**Animal Kits:** pick from Wolf (tamed to you), Zombie, Husk, Drowned, Zombie Villager, Skeleton, Stray, Bogged, Parched, Pillager, Witch, Silverfish and Endermite. You get 2 eggs per life, with at most 3 mobs alive at once.
- Your own mobs can never hurt you, and their kills count as yours.
- Bosses and overpowered, exploding, flying or splitting mobs are excluded.
- Limitation: hostile mobs choose their own target (the stable API can't aim them), so they may walk toward you. They just can't damage you.
- Mobs are removed when your life ends.

**Water and lava buckets:** these work only with kits that include them, and only inside your own arena. They never work in the lobby or the AFK garden.
The sealed barrier box is liquid-tight. In FFA, liquid sources are cleared after 20 s, and flowing water dries up by itself. Duel and practice arenas are rebuilt.

## Practice vs AI

Use `/practice`, the netherite-sword item, or the Practice NPC. Then pick:
- an opponent,
- a difficulty (Easy / Normal / Hard / Nightmare),
- your kit,
- the opponent's gear (default / iron / diamond / netherite).

You get a **private training pit**. The opponent respawns after every round, and so do you. **Practice never changes Elo, tiers, kills or deaths.** It keeps its own record (wins, losses, boss kills, best times), shown on the Boss Slayers board.

| Opponent | Style |
|---|---|
| **Netherite Boss** | Full Prot II netherite and a Sharpness III netherite sword. 40–100 HP. 0–3 totem pops, with totem particles and sound. Golden-apple heals. Telegraphed ground slam on Hard/Nightmare. Enrages at low HP |
| Sword Duelist | Strafes, jump-crits and W-taps |
| Axe Brute | Heavy hits, tanky |
| Archer | Keeps distance and shoots |
| Pot Healer | Heals with splash potions |

Difficulty sets the damage per hit, attack speed, movement speed, strafing, crit and W-tap chance, the number of heals and totems, pearl-style gap closing, and knockback resistance. Admins can also scale bot damage and health server-wide.

> **Honest note:** the opponents are **custom mobs** (zombie/humanoid AI) with a scripted "PvP brain" layered on top: strafing, crits, heals, totems, slam and pearls. Minecraft Education has no API for real player bots (`SimulatedPlayer` only exists in the GameTest framework). They are good sparring partners, but they don't play like humans.

## Spawn protection (V2.8)

After every spawn into a fight you are protected for **5 seconds**: in FFA (every respawn), in duels (the 5 s countdown), between Sumo rounds (a 5 s pause), in Practice (5 s countdown) and when an event moves you.
- While protected, **nobody can damage you and you can't attack**. The action bar shows the seconds left.
- The protection ends by itself. Attacking doesn't end it early; you simply can't hit yet.
- Falling into the void still kills.

## Combat logging

If you **leave the server while in combat**, it counts as a **combat-log defeat**. In combat means hit by a player in the last 15 s in FFA, or during a live duel.

| | FFA | Duel |
|---|---|---|
| Opponent | Credited with the win: **0.6×** a normal win if you had very low HP, down to **0.3×** if you were healthy (linear in between) | Wins the duel with the same scaling |
| You | Lose at least what a normal death costs; **+25 % per repeat log** within an hour (max 2×) | same |
| Your inventory | Drops where you stood, **once**. It despawns after 45 s | (private arena, which is rebuilt, so no drop) |

How it works and how abuse is prevented:
- Health and inventory are snapshotted in `beforeEvents.playerLeave`, while the player can still be read.
- The result is settled in the after event, with a once-guard per player.
- Normal anti-farm still applies to the winner, so two friends can't farm each other with logs.
- Your combat-log history survives `/resetstats`.

## Admin panel (`/admin`)

Only the username **MADHUP** has access. This is set in `CONFIG.admin.names`, and `allowOperators` is off. **Every action re-checks the permission on the server.** The admin gets an animated **rainbow ADMIN title** above their head and in chat, separate from their tier, plus a soft sparkle in the lobby.

The panel can:
- **Players:** list players with their Elo, tier and playtime, or search any saved player by name (online or offline). Open a player to edit their Elo or tier, set their playtime, reset their stats, send them to the lobby, or teleport to them.
- **Edit Elo (V2.2):** search a username (offline players work: profiles are saved in the world), choose overall Elo or one kit's Elo, then **set an exact value** or **add / subtract** an amount. Input is validated (whole numbers, 0–5000) and a confirmation shows *before → after* and the tier change before anything is saved. Leaderboards, podium, name tag and tier update immediately. The last edits are listed under *Data & barriers*.
- **Leaderboards:** Elo, kills and playtime.
- **Game modes:** turn FFA, Duels and Practice on or off.
- **Practice AI:** set the default difficulty, scale bot damage and health, spawn a free opponent, or clear the free opponents.
- **Teleport:** send yourself or everyone to the lobby, or teleport to a player.
- **Rebuild arenas:** run a full `/setup force`.
- **Server stats:** players online, active games, tier spread, storage used and uptime.
- **Build mode:** toggle it.
- **Data & barriers (V2.1):** see the backups (`pre_v2_1`, `pre_v2_2`, manual, `before_restore`) and recent admin Elo edits, **back up now**, **restore a backup** (the current data is saved first, and playtime is never touched), and **verify arena barriers** (finds and patches holes without a rebuild).
- **Boxing hits:** in Game modes, choose 30 or 50 hits to win (default 50).
- **Events (V2.3):** switch FFA minigame events on or off, start any event now, or stop the current one (same as `/event`).
- **Data & barriers -> Export / Import (V2.3):** same as `/export` and `/import`.

## Minigame events (V2.3)

Every **5–10 minutes** (random) one event starts in the **busiest FFA arena**, if at least 2 players are there. It is announced 5 seconds before it starts. Events never run in Duels or Practice, only one runs at a time, and the same event never comes twice in a row. Only players in the arena when it starts take part; event items never leave the event.

| Event | What happens | Elo |
|---|---|---|
| **NUKE** | A bunker appears (door facing the centre, short corridor, always reachable). 10 s to get inside; guarding the door or knocking people away is allowed. Everyone outside is eliminated | Last damager gets **0.3×** a normal kill |
| **ELO NUKE** | Same, bigger bunker | Everyone caught outside loses **30 Elo** (V2.12; once per event, never below 0); no kill Elo |
| **MURDERER** | One player gets Strength V for 20 s | Their kills give **0.4×** |
| **SNIPER** | One player gets a one-shot bow (breaks raised shields) and Jump Boost V for 30 s. Removed at the end | Their kills give **0.35×** |
| **FLOOR IS LAVA** | Everyone gets 5 wind charges; lava rises one block every 2.5 s and deals 2 hearts per second. Fully drained at the end (living Trappers' lava stays) | normal |
| **WARDEN "BOBBY"** | A Warden spawns at the centre for 20 s, then digs away | Killing blow **+30** (once) |
| **BOUNTY** | One player gets a `$ BOUNTY` mark; whoever hits them steals it | Holder after 30 s **+20** (once) |
| **COSMIC TRANSFORMATION** | One player ascends (cutscene), then 20 s in original violet star-armour with 4 powers: **Mass Sink** (thrown, heavy knockback), **Orbital Sword** (one use, 6 hearts, launch), **God Counter** (3 s, attackers flung away), **Supernova** (ends the mode, black hole that only pulls players in this arena; a direct hit eliminates). Their own kit, armour and effects come back afterwards | Cosmic player **+2** for finishing, no kill Elo meanwhile. Whoever kills them: **0.3×** + Slowness II (killsteal), the top damage dealer **0.6×**; if that's the same player, 0.6× |

**V2.8 events** (17 in total; ELO RAIN is admin-only and never random). Turn any event off by setting its weight to 0 in `config.js`.

| Event | What happens | Elo |
|---|---|---|
| **OG NETHERITE** | 60 s: everyone in the arena (late joiners too) gets the original V2.7.1 NethOP. At the end everyone gets back exactly the inventory they had, also after a death or reconnect | None. Its own tally; normal stats untouched |
| **RED VS BLUE** | 90 s, two teams balanced by Elo, no friendly fire, most team kills wins. Late joiners join the smaller team | Winning team **+3** each |
| **WAR** | 120 s, two armies, each with a General (Strength I + Resistance I). Kill the enemy General to win at once | Winners **+4**, General slayer **+5** |
| **AMERICAN SHENANIGANS** | 45 s, fireworks, Jump Boost II + Speed, an Eagle Dash feather (4 s cooldown) | Kills **1.25×** |
| **CHAOS** | **V2.9.1:** every other event, in 11 phases (about 6 min, never more than 8.6): OPENING BARRAGE (Murderer + American + ELO RAIN), TEAM CLASH (Red vs Blue + Bobby), MANHUNT (Bounty + Zombies), WARZONE (War), INFERNO (Floor is Lava + Huss Em), SHARPSHOOTER (Sniper), FALLOUT (Nuke), FREEZE (Red Light Green Light), THROWBACK (OG Netherite), ASCENSION (Cosmic), FINALE (Elo Nuke). Events that clash never share a phase. Inside CHAOS the lava rises only half way, holds 3 s and drains, with no lava damage | Each event's own rewards, paid once. ELO RAIN pays **5 Elo in total**. One event rule rates each kill (scales never stack) |
| **HUSS EM** | 30 s hot potato: hit someone to pass it. The holder is blown up at the end | No Elo lost; survivors **+2** |
| **RED LIGHT GREEN LIGHT** | 45 s, PvP off; moving during a red light (after a short grace period) knocks you out | No Elo lost; survivors **+3** |
| **ZOMBIE APOCALYPSE** | 60 s of zombie waves (4 every 8 s, at most 16) | Zombie deaths cost nothing; top slayer **+5** |
| **ELO RAIN** | Admin → Events → ELO RAIN, pick a pool of 10–500 Elo. For 30 s glowing drops land in the arena; walk into one to collect it | Never more than the pool; the top catcher gets the **RAINING ELO** title |

Event Elo uses the normal rules: no event Elo during placement, a floor of 0, and anti-farm applies. Every reward is paid at most once. On a crash or restart mid-event, the next start removes the bunker, lava, Warden and projectiles and unfreezes the Cosmic player.

## Quests, titles and Victory Flashes (V2.4)

Open the **book** in the lobby (or `/quest`).

**Quests.** One quest is active at a time. Progress is saved in your profile and survives death, disconnects, kit changes, restarts and updates. A small tracker in the **top right** shows it; turn it off with `/quest hud`.

| Line | Quests | Rewards |
|---|---|---|
| Starter | First Blood (1 kill), Duelist (3 duels won by kill), Sparring Partner (5 practice wins) | titles Rookie, Duelist, Sparring Partner |
| **THE ONE WHO LEFT IT ALL BEHIND** | Shed the Weight (3 kills each within 8 s of the last), No Wasted Motion (8 FFA kills above 50% health), The Contract (a 5-kill FFA life + 3 duels won by kill) | flashes Afterimage Blitz, Severing Clash, Domain Breaker + title **Hired Killer** |
| **CLOCKED OUT** | Clock In (15 kills), Structural Weak Point (6 axe / mace kills), Overtime (a chain of 4 kills each within 15 s + a 7-kill life) | flashes RATIO TECHNIQUE, COLLAPSE, **FOUR BLACK FLASHES** + title Overtime |
| REDACTED | REDACTED | REDACTED |

**Anti-exploit:**
- Only rated kills count (farmed or repeat-opponent kills with no Elo don't).
- The same victim counts once per 2 minutes.
- Duels count only when won by finishing the fight.
- Every reward is granted exactly once.

The questlines are original content inspired by the brief: no copied scenes, dialogue, models or likenesses.

**Titles** (book → Cosmetics → Titles) come from quests and achievements: Centurion (100 kills), Gladiator (25 wins), Unstoppable (a 10-kill streak), **Veteran (10 h total playtime)** and **FORMER GOD**. FORMER GOD is a permanent unlock for reaching the Elo Top 3 once, with 10+ games and a board of 5+ players.
- **Live titles:** #1 Champion, #2 Contender and #3 Challenger update every ~10 s and are lost together with the position.
- **ADMIN:** a title that only the configured admins can see, equip, switch and unequip. It is cosmetic and has nothing to do with admin permissions.
- **One title at a time:** the overhead tag is `[TIER] Name` with the title on a second line, or `[ADMIN] [TIER] Name` when ADMIN is equipped. Nothing is added automatically.

**Victory Flashes (cosmetic only).**
- **How to trigger:** after a legit kill in FFA or Duels, **"VICTORY FLASH AVAILABLE / SNEAK TO ACTIVATE"** appears at the bottom of the screen with a countdown. **Sneak within 3 seconds.** The stable API can only read Jump and Sneak, so a specific controller button such as B can't be used.
- **What happens:** a 2.7–4.4 s cinematic plays for you and your victim. You dash, glide, hop and pose around your victim, who reacts by stepping back, dodging, staggering, getting knocked away or launched, and vanishing. Afterwards you're put back exactly where you stood. Nearby players see the effects but keep their own camera.
- **Fairness:** both of you are untouchable and can't attack meanwhile. One flash runs per arena at a time.
- **Safety:** camera, movement and items always come back, even after death, a disconnect or a restart.
- **Settings:** preview any flash from the lobby. Turn off "watch Victory Flashes" to be replaced by a mannequin in other people's flashes.
- **Own art per flash (V2.11):** every flash has its own palette, background, silhouette actions that follow its real choreography, impact frames and finish. TRAIN CHOKE stops its overlay when the train arrives so you watch the **real in-game train**. COLLAPSE throws block rubble particles; the COSMIC black hole uses layered particles (a dark core and a rotating accretion disc - layered 2D, not a true 3D model). FULL also shows a brief dark-red impact (non-gore, gone in about a second) where the victim stood.
- **Flash Elo (V2.11):** on an eligible (rated, non-farmed) kill, watching the flash for at least 1 s keeps the full Elo gain (skipping afterwards is fine). If no flash is watched, 1 or 2 points (a fair 50/50) are taken off **that kill's gain** - never an extra loss, never below 0, the victim is never affected.
- **ALLOW SKIPPING VICTORY FLASHES (V2.11):** a per-player setting in the Flash menu (on by default). On: SKIP works after about 1 s and only for your own view. Off: you always watch the whole flash (JUMP, SNEAK and `/tpvp:skip` do nothing). Cutscenes can never be skipped either way.
- **Screen effects (V2.10):** full-screen anime-style frames from the resource pack: a wipe, impact frames, neon strips, a silhouette, shards, a VICTORY finish and letterbox bars. The HUD hides while a flash plays. The Flash menu's **Screen effects** setting chooses FULL, SOFT (no impact frames) or OFF (camera only). Nothing strobes.
- **SKIP (V2.10):** press **JUMP or SNEAK** (Space / Shift, controller, touch buttons) after the first half-second, or type `/tpvp:skip`. It skips only **your** view: the other player keeps watching, and the kill, rewards and Elo are unchanged. Cutscenes (the rank-up scene, Cosmic) can't be skipped.

**Cosmetics page (V2.4.1):** the book has Quests, **Cosmetics** (Titles, Victory Flashes, Companions), Kit Variants, Kit Layouts and Help & Settings, with Back on every page. Locked items show their requirement.

**TOJI WORM (V2.4.1):** an original cosmetic worm companion, the reward for finishing THE ONE WHO LEFT IT ALL BEHIND. Equip it in Cosmetics → Companions. It follows you in the lobby and AFK garden only, never in fights or during flashes, and can't be hit.

## Binding Vows (V2.8, easier in V2.11)

Talk to the **KING OF VOWS** (lobby NW shrine). Pick a vow to **read its page first**: exact effect, benefits, drawbacks, requirements, reward, whether it is permanent or conditional, and restrictions. Nothing is bound until you press **Accept**; Back or closing the page binds nothing. One vow at a time; a kept vow is yours forever.

| Vow | Goal (V2.11) | Breaks / resets |
|---|---|---|
| Last Breath | 2 legit kills at 40% health or less (was 3 at 30%) | dying resets the count to 0 (no longer breaks the vow) |
| Single Blade | 5 legit sword kills (was 8) | a legit kill with another weapon breaks it |
| Restraint | 2 duels won by finishing the fight (was 3) | losing a finished duel breaks it |

Rewards: the first kept vow gives the title **Vow Keeper**; all three give **BOUND BY VOWS** and the **VOW SPIRIT** companion. Progress made before V2.11 is kept, and a bound vow that already reaches its new goal is kept the next time you join or open the menu. Vows never change Elo.

**HEAVY SACRIFICE (pact, V2.11, Spear kit only).** A permanent trade-off in its own slot (it never blocks a vow): your Netherite Spear becomes a **Diamond Spear with Sharpness one level lower** (III → II, Lunge and Unbreaking unchanged) and your **hunger drains 2.5× slower** while you fight with the Spear kit. It applies to every Spear variant and your own layout, stays after death, refills and restarts, never stacks, and you can renounce it at any time in the same menu (the Netherite Spear comes back on your next kit). Note: the Spear kit also has permanent Saturation, so in a normal fight your food bar already stays full; the slower drain matters wherever that Saturation is not active.

## Mace / Spear variants and kit layouts (V2.4, V2.4.1)

**Mace** has enchanted diamond armour and the same maces in every variant. **Spear** (V2.4.1) keeps its own spears and enchantments and never gets a mace. You pick the variant when choosing the kit, and can change it any time in the book → Kit Variants:
- **PERMA ELY:** the elytra never breaks.
- **FIREWORKS:** 64 rockets, and the elytra lasts about 25 s of gliding. A legit kill restores it.
- **NO ELY:** no elytra. This is the default for Spear and the exact pre-V2.4.1 Spear kit.

**Kit layouts** (book → Kit Layouts, or `/layout`):
- **Main editor:** kit → (variant) → item → slot → **Confirm**. If the slot is taken, the two items swap. It saves instantly.
- **Drag and drop (optional):** your kit appears in your inventory. Arrange it and it saves after every change. Sneak twice or `/layout done` to finish.

RESTORE DEFAULTS resets one kit, or one variant. Every variant of Mace and Spear has its own layout. Layouts are used on every kit give and kill refill. Event items, armour and the offhand never move.

**Potion effects you drank survive kill refills** with their exact remaining time; they are never refreshed or extended.

## The Annex and WATER CLUTCH (V2.5)

Walk through either of the **two new gates** in the lobby's south wall (between the Practice wing and the cherry gardens). The annex is its own building, so the lobby itself is unchanged apart from the gates.

| Area | Where | What it's for |
|---|---|---|
| **Hall of Fame** | north wall, facing you as you enter | Water Clutch Top 10, parkour records, server records |
| **Water Clutch arena** | centre | Towers A and B (4 lanes each), the WATER CLUTCH NPC, a rules board and a live board |
| **Stands + Sky Deck** | in front of the towers | Spectator rows (slab steps), and an elevated deck 16 blocks up (lodestone lift pad on the west side) |
| **Training tower** | west | 4 lanes, pick a height, endless drops, never rated |
| **Cosmetic showcase** | north-west pavilion | Every title, the companion on a pedestal, the 8 Victory Flashes as particle wisps, and a COSMETICS NPC |
| **Parkour garden** | east | Easy, Medium and Hard routes with checkpoints and timers. Hard ends on the Sky Deck bridge |
| **South garden** | south | Trees, benches, paths, and somewhere a few **secrets** (find all three for the *Explorer* title) |

### Water Clutch rules
1. Click the **WATER CLUTCH** NPC or type `/wc`. With 2+ players queued it waits up to 10 s for more (max 4, one per lane), then starts. Two matches can run at once (towers A and B).
2. Everyone is teleported onto their own lane's start platform, **40 blocks** above the pad, all at the same height. Your **inventory is cleared** and you get **exactly one water bucket**. You're in Survival and **frozen** (movement and jump) during a 5-second countdown, and the bucket is refused until the drop.
3. **DROP!** Every platform of the tower is removed in the **same tick**, and everyone is unfrozen together.
4. Place the water on the pad (only inside your own lane, only below the start) and **land in it**. Success = down on the pad, in water, and no fall damage for 6 ticks.
5. Results go to everyone, with the rating change: **clean landing +5**, **miss −20**. The rating is separate from Elo, has a floor of 0, and tracks wins, losses, success rate and streaks. After ~3.5 s everyone returns to the arena floor with the lobby hotbar in Adventure mode, and a **Queue again** prompt opens.

**Fairness rules:**
- Leaving **before** the drop (`/spawn`, disconnect) is never rated.
- Leaving **after** the drop counts as a miss, so the −20 can't be dodged.
- An admin cancel, a server stop or "no landing within 10 s" voids the attempt: no rating.
- Each player gets one result per match (the first verdict wins), and a match pays out exactly once.
- Damage is cancelled on the towers, so nobody dies.

**Training** (`/wctrain` or the WC TRAINING NPC) uses the same lanes: pick a height (8–40), and you're dropped again automatically 1.5 s after each landing. The compass changes the height, the feather drops you again, and the red dye leaves. Your training record (attempts, successes, best height) is kept, but **training never touches the rating**.

**Clutch Master** title: 25 rated clean landings.

## Ice Boat Racing (V2.9)

**V2.9.1:** three difficulties, picked in the menu: **EASY** (a wide, gentle island track), **MEDIUM** (the original track below; every record set before V2.9.1 stays here) and **HARD** (tight, technical, 2 laps). Each difficulty has its own island, route, checkpoints, personal bests and board. A time only counts for the track it was driven on.

An attraction that is separate from PvP. Click the **ICE BOAT RACING** racer next to the lobby spawn, or type `/iceboat`.

- **The track:** a frozen circuit (about 750 blocks per lap) on a floating winter island at x −1500, far from every arena. It has:
  - a packed-ice road with walls the whole way round, long straights, a hairpin and a chicane with kerbs;
  - a **blue-ice boost bridge** over a frozen lake;
  - a **tunnel** through a snowy mountain and an **underwater glass tube** through an aquarium;
  - a start/finish arch and a **grandstand**.
- **Racing:** a time trial, with any number of players on the track at once.
  - Each racer gets their own boat on the grid, and the clock starts at the line. A run is 2 laps.
  - The checkpoints must be passed in order (shortcuts never count), and the action bar shows the lap, the time, the checkpoint and your best.
- **Items:** compass = menu, feather = back to the last checkpoint, red dye = leave. A fall or a lost boat gives you a new boat at the last checkpoint.
- **Times:** personal bests (run and lap) and a top-10 board, shown in the menu and on the NPC board. They are stored separately from profiles.
- **Isolation:**
  - no damage either way, no kits, no Elo, stats, quests or tiers;
  - only reachable from the lobby, and every other game refuses while you race;
  - every exit (leave, `/spawn`, death, disconnect, admin, softlock recovery) removes your boat and returns you to the lobby with your lobby items.
- **Admins:** `/admin` → **Ice Boat Racing** (rebuild the track, send racers home). The track is built once in the background on the first start. `config.js` → `iceboat` (`enabled`, `autoBuild`, `laps`, …).

## Moving data between worlds (V2.3)

*V2.4: exports also carry quests, titles, flashes, layouts and the Mace variant. V2.3 exports still import. For players who already exist, imported unlocks are merged and never overwrite local choices. Details in [`docs/MIGRATION.md`](docs/MIGRATION.md).*

`/export` and `/import` (MADHUP only) move **all TierPvP data**: every profile with its Elo, per-kit Elo, tiers, kills, deaths, wins and streaks, plus practice stats, preferences, playtime and the server settings. Exports carry a format version, the export date and a checksum.

**Honest note: there is no download button.** The stable Script API in Education 26.32 can't read or write files. Instead the export is a compressed, checksummed code (about 87 characters per player):
- **Book & Quills** (best): about 4 books for 500 players. To carry them to another device, put them in a chest and use a **Structure Block -> Export** to get a `.mcstructure` file; in the new world, Structure Block -> Load -> Import. *(This depends on the Structure Block's Export button on your device. Not tested by us.)*
- **Copy boxes:** 100 characters each (a game limit), pasted back in any order and over several sessions.
- **Content log:** writes the code to the content log `.txt` (Creator settings).

`/import` reads books in your inventory or a chest within 6 blocks, or pasted parts. It:
- rejects damaged parts or profiles and newer formats,
- shows a preview and lets you choose how conflicts are handled (default: keep this world's data),
- asks for confirmation and saves a backup first,
- can be undone from the same menu.

Players are matched **by name**, because ids differ between worlds. Players the new world has never seen are restored and attached when they first join. Importing the same export again changes nothing, and playtime is never added twice. Map config is never touched; server settings only when you tick the box. Details: [`docs/MIGRATION.md`](docs/MIGRATION.md).

## Playtime

- Every second online is counted and saved to the world, so it survives restarts.
- Playtime is stored separately from the Elo profile. Elo resets, tier resets and `/resetstats` never touch it.
- See it with `/playtime` or `/playtime <name>`, in your profile, on the **Most Playtime** board at spawn, and in the admin panel.

## Attribute swapping

Bedrock doesn't have Java's attribute-swap quirk, so the add-on emulates it. On Java:

- If you switch hotbar slot and attack **in the same game tick** (about 50 ms), the hit uses the **attack damage and cooldown charge of the item you came from**, but the **enchantments and abilities of the item you switched to**.
- Typical uses: sword → Breach mace, axe → sword, axe (shield disable) → mace.

The add-on reproduces this:

- It tracks which item you've been holding and for how long. Charge follows Java's attack speeds and `0.2 + 0.8·c²` curve (sword 0.65 s, axe 1 s, mace 1.7 s).
- If a melee hit lands **within 2 ticks (≤ 100 ms) of a hotbar switch**, the damage is corrected to `(from-item base damage × its charge) − to-item base damage`. Bedrock still applies the to-item's enchantments, Breach, Density smash and shield disable natively.
- **V2.1 widened the window modestly**, from 1 to 2 ticks, after playtester feedback. It is still a tight, deliberate input.
  - Swapping late does nothing.
  - **Slot-spam guard:** more than 2 hotbar changes within 6 ticks gives no swap bonus (penalties still apply).
  - Spamming swaps gives uncharged, weak hits.
  - Swapping from a non-weapon and hitting instantly deals *less*, just like Java.
- Each swap applies to one hit only. Changing the item inside the same slot doesn't count.
- An optional action-bar hint (on by default; toggle it with the book) tells you when a swap landed.

The full explanation is in [`docs/ATTRIBUTE_SWAPPING.md`](docs/ATTRIBUTE_SWAPPING.md). It covers detection, the 2-tick window and spam guard, the maths, how enchantments interact, how close this is to Java, the remaining limits, and the optional fidelity settings.

## Maps and world

**The Annex (V2.5)** is a 93×61 park south of the lobby, behind two gates in its south wall. It has its own walls with an invisible barrier above them, sealed glass towers, and lit paths. See [The Annex and WATER CLUTCH](#the-annex-and-water-clutch-v25).

**The spawn hub (V2)** is a 93×93 network-style lobby:
- **Spawn plaza:** a beacon monument and fountain ring.
- **North:** the **Leaderboard Hall**, with Top Elo, Top Kills and Most Playtime boards at eye level, and a podium where **mannequins of the current top 3** stand (Steve/Alex skin per player, gold / iron / copper armour; names update live; click one to see that player's profile).
- **East:** the **FFA wing**, with a board per map showing live player counts.
- **West:** the **Duels wing**, with live duel and queue counts and the kit boards.
- **South:** the **Practice wing**, with the AI info board, difficulty list and Boss Slayers board.
- **Corners:** tier-ladder pillars (NE), the **KING OF VOWS shrine** with the rules board (NW, V2.9.1: a dark red shrine with crimson pillars, a tiered roof, a bone gate and the Binding Vows circle), and cherry gardens (SE/SW).

The edge has battlement walls and corner towers. There are also lamp posts and ambient particles. Clickable **NPCs** at each wing open the matching menu: tap or interact with them, or punch them. Effects only run while someone is in the lobby, and the boards are refreshed on a throttle, so it stays light on performance.

- **Colosseum**: an open sandstone arena with pillars for cover.
- **Forest Ruins**: hills, trees and crumbling ruins.
- **Nether Citadel**: a blackstone courtyard around a nether-brick keep, with obsidian for crystal PvP.
- **Copper Dimension (V2.8, renamed in V2.9.1; it was called "The Sift")**: three stacked copper sieve floors. Drop through the holes, climb the scaffolding towers. Same map id and arenas, so saved choices still work.
- **THE SIFT (V2.9.1)**: a large original map inspired by the *look* of the Sift dimension (no Dungeons assets or gameplay). It has a central plaza with cross and ring paths, a pink **Meadow** with white weeping trees (NW), a blue-stone **Carapace** with sand-topped walls (NE), glowing **Ichor Ponds** (SW), an **Echo Den** canyon with sculk (SE), rim cliffs and a rift gate. It has its own teal fog.
- **Ocean Island (V2.8, enlarged in V2.9.1)**: a big palm island with beaches and cliffs, plus lighthouse, fishing-hut and watchtower isles joined by bridges, a sandbar, a sea arch and a sunken shipwreck, in a deeper sea. The sea is part of the map and is never swept; FLOOR IS LAVA doesn't run here.
- **The End Dimension (V2.8)**: a floating end-stone island over the void with obsidian spikes and an End fog (built in the overworld).
- **Sumo Platform**: a small round platform over the void (duels only).

**AFK garden (V2.1):** a small cherry garden with a pond and lanterns, away from all arenas. Nobody can attack there.

**Barriers (V2.1):** every arena sits inside a sealed, 2-block-thick barrier box: walls, corners, ceiling, and a floor 12 blocks under the arena. It is verified and patched after every build, so ender pearls can't escape into the void.

FFA maps are shared. Every duel gets a **private copy** of its map, and the copy is rebuilt after each duel.

In FFA:
- placed blocks disappear after 20 s,
- liquids (including water from buckets), fire and webs are cleaned up,
- explosions only break player-placed blocks.

The lobby and maps are protected from breaking.

## Limitations (honest notes)

- **Normal chat can't show tiers.** Rewriting chat messages requires the Beta-only `chatSend` event, and Minecraft Education doesn't expose the Beta APIs toggle. Tiers show in name tags, leaderboards and system messages, and in chat when players use `/c`.
- **Attribute swapping is an emulation.** It works for melee hits. See [`docs/ATTRIBUTE_SWAPPING.md`](docs/ATTRIBUTE_SWAPPING.md) §5 for the remaining limits: whiffs can't be detected, and there is no crit scaling or enchantment charge scaling.
- **Practice opponents are mobs, not players** (see above).
- **NPCs** are custom entities that use the vanilla Steve/Alex/zombie skins. Custom skins would need texture files.
- **Admin "glow"** is an animated rainbow name plus particles. Bedrock has no glowing outline effect for players without experiments.
- **Lowfire** lowers the fire textures by 7 pixels. Fire blocks and burning mobs look lower too, because the stable API has no way to change only the first-person overlay. It is cosmetic only.
- **Animal-kit hostile mobs** choose their own targets. The stable API can't aim them, but they can never hurt their owner.
- **Stats bar position** comes from a resource-pack UI file (`ui/hud_screen.json`) that only moves the vanilla action bar to the top. The Script API has no way to place text, and UI files are not an official API, so a future client update could ignore it; then the bar shows in the old spot, but it still pauses while menus are open and right after you change hotbar slot, so it doesn't sit on top of the item name.
- **Hologram text size can't be changed** (name tags have a fixed size). V2.2 makes boards readable by placing the text at eye level, close to the boards, instead.
- **Export is a code, not a file** (see above). Very large servers mean more books or boxes. The Structure Block file route depends on the device and wasn't tested.
- **Event limits:**
  - "Any arrow from the sniper is lethal": the game can't tell which bow fired an arrow.
  - Lava, fire and Warden behaviour follow vanilla rules apart from the replaced lava damage.
  - The Warden picks its own targets.
  - The bunker, lava and black hole only work in loaded chunks (FFA arenas with players in them always are).
- **V2.4 limits:**
  - **Victory Flashes:** actors are moved by teleports, with no custom animations. Scripts can't copy a player's skin, so absent or opted-out victims and practice bots are shown as a plain mannequin. Only the killer's and victim's cameras are taken over.
  - **Trigger:** the flash uses Sneak. The stable API can't read the B button.
  - **Quest tracker:** its top-right position is a resource-pack UI override (JSON UI is unofficial and being phased out). On a client that ignores it, the tracker shows as a normal title instead.
  - **Layout editor:** drag and drop shows potions as plain potion items.
- **V2.4.1 limits:**
  - **Flash and Cosmic movement** uses staged teleports (one per tick) with no custom player animations. A wall stops a move early (`tryTeleport` with `checkForBlocks`), and the Cosmic rise stops at a ceiling.
  - **Bottom flash prompt:** a resource-pack UI override, like the quest tracker. A client that ignores it shows the prompt as a normal title, and a short action-bar line is also shown.
  - **TOJI WORM** is moved by script every 2 ticks (no AI pathfinding) and only exists in the lobby and AFK garden. It may lag a step behind on a busy server.
  - **Black hole miss outside the arena** is shown as a short visual only, with no pull, because the rules only allow pulls inside the arena.
- **V2.5 limits:**
  - **Water placement isn't an event** in the stable API, so a landing is judged from what the player reports: feet down at the pad, `isInWater`, and no fall-damage event for 6 ticks. A fall-damage event is the miss signal. A dry landing on the pad is the backup signal.
  - **Freezing** uses input permissions (movement + jump) plus a position check every 5 ticks. A player's look direction isn't locked, and that's fair because it's the same for everyone.
  - **Two matches at once** (towers A and B, 4 players each). A third group waits in the queue.
  - **Sessions aren't saved:** if the server stops mid-drop, nobody is rated, and on the next start everyone is put back at spawn with the lobby hotbar.
  - **Parkour timing** is sampled every 4 ticks (±0.2 s).
- **V2.6 limits:**
  - **Flash limb animations** use the stable `Entity.playAnimation` with a resource-pack animation file. They have **not been seen in-game yet** on Education 26.32. If the server refuses the call, the flash still plays as in V2.5 (teleport staging) and logs one warning. A client without the V2.6 resource pack simply shows no limb movement.
  - **Pet targeting:** the stable API can't set a mob's target, so pets are steered by vanilla retaliation. (V2.6: a pet that transformed lost its owner; fixed in V2.7.)
  - **Explosion credit** assumes the engine reports a crystal as the damaging entity and an anchor as a block explosion (checked against the typings, not in-game).
- **V2.7 limits:**
  - **Backstab** changes the damage in `beforeEvents.entityHurt` (stable `damage` field). "Behind" uses the victim's view direction at the moment of the hit; a fast turn can make a borderline hit count either way.
  - **Transformed pets** are paired with the removed pet by time (5 ticks) and place (3 blocks). This relies on `entityRemove` firing for the transforming mob; if it doesn't, the new mob is swept as a stray like in V2.6.
  - **Killstreaks** are session memory: a server restart ends every live streak (the records on the profile are kept).
  - **Trails** sample positions every 8 ticks, so they are a dotted line, not a continuous one.
- **V2.9 limits:**
  - **Ice Boat** is a time trial: racers share the track but don't start together. There is no countdown race, and boats can bump each other.
  - Boats are vanilla `minecraft:boat` entities. Seating uses the stable `rideable.addRider`, with `/ride` as a fallback. A player who leaves the boat gets a new one after 1.5 s.
  - The track is flat (Bedrock boats can't climb blocks); the "elevated" feel comes from the island 20 blocks below.
  - Lap timing samples positions every 2 ticks and interpolates the crossing moment.
  - The performance numbers come from a simulated engine. API call counts are exact, but rendering, network and block-update costs can't be measured outside the game.
- **V2.8 limits:**
  - **OG NETHERITE:** the inventory snapshots are kept in memory. They survive a death or a reconnect, but not a server restart during the event.
  - **Bow ×2.5:** an arrow is matched to the bow in the shooter's main hand.
  - **Swap Elo:** the half-Elo bank is kept in memory.
  - **Cutscene "sky":** there is no per-player skybox; the backdrop is `/fog` plus camera framing.
  - **TRAIN CHOKE:** train cars may stutter.
  - **The End map** is in the overworld with an End fog.
  - **Cart kills:** these assume the engine reports the TNT minecart as the damaging entity.
  - **Event teams** use name-tag lines and coloured particles (no real scoreboard teams).
  - **RED LIGHT GREEN LIGHT** checks horizontal movement only.
  - **ELO RAIN** drops are particle markers, not items. Players in placement can't collect Elo.
- **V2.9 is not tested in-game.** It is checked only in Node: typecheck, the validator, 512 automated tests on a simulated engine (including an Ice Boat runtime simulation and the duel-preparation repro), and soaks with 2–20 players that include all 17 events and Ice Boat. See the in-game checklist in [docs/MIGRATION.md](docs/MIGRATION.md).
- **V2.8 is not tested in-game.** It is checked only in Node: typecheck, the validator and 485 automated tests on a simulated engine. These include all 17 events back to back with cleanup, logouts during events, every kit in every mode, and upgrades from real V2.3.0 / V2.6.0 / V2.7.0 worlds. See the in-game checklist in [docs/MIGRATION.md](docs/MIGRATION.md).
- **V2.7.1 is not tested in-game** (single player or multiplayer). It is checked only in Node: typecheck, the validator and 371 automated tests, including 15 persistence tests that run the complete add-on in a simulated world that persists between sessions (upgrades from the real V2.3.0 / V2.6.0 / V2.7.0 code, reloads, two players, disconnects, failed reads / writes, damaged data, id changes, backup recovery). See [docs/MIGRATION.md](docs/MIGRATION.md) for the in-game checklist.
- **V2.7 is not tested in-game.** It is checked only in Node: typecheck, the validator (including every trail / celebration particle and sound id) and 343 automated tests. See [docs/KITS_V2.7.md](docs/KITS_V2.7.md) for what still needs an in-game check.
- **V2.6 is not tested in-game.** It is checked only in Node: typecheck, the validator and 318 automated tests, including the Animal kit, crystal / anchor credit and every flash run on a simulated engine. See [docs/KIT_AUDIT_V2.6.md](docs/KIT_AUDIT_V2.6.md) for what still needs an in-game check.
- **V2.5 is not tested in-game.** It is checked only in Node: typecheck, the validator (every block, item, particle and texture id) and 276 automated tests. The geometry tests simulate the whole annex: walkability, sealed lanes, parkour jump distances and no escapes. The runtime tests run full Water Clutch matches, disconnects, cancels, training, lifts, secrets and a parkour run on a simulated engine. **Multiplayer testing is still needed:** see the list in the release notes.
- **V2.4.0 was played in real Education multiplayer by the owner.** The Mace kit and bucket placement and reset were confirmed working there, and the issues reported are what V2.4.1 fixes. **V2.4.1 itself has not been tested in-game.** It is checked only in Node: typecheck, the validator (including every particle and sound id) and 237 automated tests with simulated APIs. These include flashes that run on a simulated tick queue (killer moves, victim reactions, coloured particles, the prompt, cleanup and putting the killer back), title permissions, per-variant layouts, Spear variants and the 24 → 25 migration.
- **V2.1 was tried by the owner on a copy of a world. V2.2, v2.2.1 and V2.3 have not been tested in-game.** V2.4 is checked only in Node: typecheck, the validator and 204 automated tests with simulated APIs, including flashes interrupted by disconnect, death or restart, simultaneous flashes, a kit change mid-quest, reward exploits, cross-world import of V2.4 data and falling Trapper sand. V1 was confirmed working in Education 26.32. V2.3 (transfers and all 8 events) is only checked in Node, without the game:
  - type-checking against the official 2.6.0 typings,
  - the static validator: blocks, items, kits, textures and imports,
  - 166 unit and simulation tests, including the full export -> import -> repeat -> first-join path on a simulated world, every bunker orientation and every event Elo rule, plus a module-load smoke test, a barrier flood-fill of every map, end-to-end data migration, the board / podium positions against the real lobby build, and the blueprint repair against the real FFA maps.

  Multiplayer behaviour has **not** been tested with real players yet: duels, combat logging, Trapper restore, admin permissions, and every V2.3 event and import.

## Development

```bash
npm install
npm run check      # validate + typecheck + tests + build
npm run build      # -> dist/TierPVP.mcaddon, dist/*.mcpack
npm run release    # checks + versioned copies in releases/v<version>/ (commit them)
node tools/gen-entities.mjs   # regenerate bot / NPC entity files after editing practicedefs.js
node --import ./tests/register.mjs tools/preview-maps.mjs   # re-render docs/maps
```

All tuning lives in `packs/TierPVP_BP/scripts/config.js` (Elo, anti-farm, swap window, duel settings, world layout). See [`docs/DESIGN.md`](docs/DESIGN.md) for the research and the reasoning behind the numbers.
