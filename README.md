# Tier PvP for Minecraft Education

A Java-style **PvP tier server** (in the style of MCTiers) packaged as an add-on for **Minecraft Education 26.32**. It runs on the Bedrock 1.26.3x engine.

- Elo-based tiers from **HT1 to LT5**, plus **Unranked**. Your tier is shown above your head and in chat.
- A live **leaderboard at spawn** that updates on every kill.
- **FFA** and **Duels**. Duels use private arenas with random matchmaking, or you can challenge someone with `/duel <player>`.
- **20 popular Java/practice kits**, **3 maps** (plus a sumo platform), and a Java-faithful **attribute swapping** emulation.
- **V2:**
  - a network-style **hub lobby** with separate FFA, Duels and Practice wings, clickable NPCs, a leaderboard hall and info boards;
  - **Practice vs AI**, including a Netherite Boss with totems (never affects Elo);
  - **combat-log** penalties;
  - an **/admin panel**;
  - a **playtime** tracker;
  - **rank-up effects**.
- Uses **only stable Script APIs**: `@minecraft/server` 2.6.0 and `@minecraft/server-ui` 2.0.0. It needs **no experiments**, no Beta APIs and no `graphics.pbr`.

![Colosseum](docs/maps/colosseum.png) ![Forest Ruins](docs/maps/forest.png) ![Nether Citadel](docs/maps/citadel.png)

_Top-down renders of the three maps, generated straight from the build code by `tools/preview-maps.mjs`._

---

## Install (no Node / NPM needed)

Ready-made files are in the [`releases/`](releases/) folder of this repo. When the release workflow can run, they are also attached to each [GitHub Release](../../releases).

| File | What it is |
|---|---|
| [`TierPVP-v2.0.0.mcaddon`](releases/v2.0.0/TierPVP-v2.0.0.mcaddon) | **Use this.** Both packs in one file |
| [`TierPVP_BP-v2.0.0.mcpack`](releases/v2.0.0/TierPVP_BP-v2.0.0.mcpack) | Behavior pack only |
| [`TierPVP_RP-v2.0.0.mcpack`](releases/v2.0.0/TierPVP_RP-v2.0.0.mcpack) | Resource pack only (needed by the BP) |
| [`releases/v1.0.0/`](releases/v1.0.0/) | The previous version (V1), kept as a backup |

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
| Red dye | Leave the queue |
| Book | Help, and the toggle for swap hints |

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
| `/playtime [player]` | Total time played (hours and minutes) |
| `/admin` | **Admin panel.** Only for the admin username (`MADHUP`); checked on the server. For other operators it toggles build mode, as in V1 |
| `/setup [force]` *(admin)* | Build or rebuild the lobby and arenas |
| `/setelo <player> <elo>` *(admin)* | Set a player's Elo |
| `/resetstats <player>` *(admin)* | Reset a profile |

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
| Anti-farm (FFA) | Repeat kills on the same player within 10 min give 100% → 75% → 50% → 25% → 0% |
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
| HT1 | 2200+ | Combat Grandmaster |
| LT1 | 2000 | Combat Master |
| HT2 | 1850 | Combat Ace |
| LT2 | 1700 | Combat Elite |
| HT3 | 1575 | Combat Specialist |
| LT3 | 1450 | Combat Veteran |
| HT4 | 1350 | Combat Cadet |
| LT4 | 1250 | Combat Fighter |
| HT5 | 1175 | Combat Novice |
| LT5 | 1100 | Combat Rookie |
| — | < 1100 | **Unranked** |

The titles follow MCTiers' title names.
- Your tier and title appear **above your head** (name tag), on the **spawn leaderboard**, in kill and duel messages, in rank-up announcements and in `/c` chat.
- Each kit also keeps its own Elo and leaderboard (`/leaderboard <kit>`), like per-gamemode tiers on MCTiers.

## Kits

| Kit | Modes | Notes |
|---|---|---|
| Sword | FFA, Duel | Diamond gear and sword, nothing else |
| Axe | FFA, Duel | Shield + axe + sword; the axe disables shields |
| UHC | FFA, Duel | Golden Heads, lava, water, cobwebs, rod, blocks |
| Pot | FFA, Duel | Splash Healing II, Strength, Speed, pearls |
| NethOP | FFA, Duel | Netherite pot, totems, XP bottles |
| SMP | FFA, Duel | Netherite, shield, axe, totems, webs |
| Crystal | FFA, Duel | Crystals, anchors, glowstone, obsidian, totems |
| Mace | FFA, Duel | Density and Breach maces, wind charges |
| NoDebuff | FFA, Duel | Classic practice kit, insta-heal pots |
| Debuff | FFA, Duel | NoDebuff plus poison and slowness |
| BuildUHC | FFA, Duel | Building, lava, rod; placed blocks decay in FFA |
| Gapple | FFA, Duel | Prot IV and golden apples |
| Combo | FFA, Duel | Prot IV, spare armour and god apples, built for long combos |
| Sumo | Duel only | Knock your opponent off the platform |
| Boxing | Duel only | First to 100 hits wins; no damage |
| Archer | FFA, Duel | Leather armour, Infinity bow |
| Soup | FFA, Duel | Stews heal 3.5 hearts instantly |
| Diamond SMP | FFA, Duel | SMP without netherite |
| Spear | FFA, Duel | Lunge spear and sword |
| Classic | FFA, Duel | Iron gear, bow, rod |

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
- **Players:** list players with their Elo, tier and playtime. Open a player to set their Elo or tier, set their playtime, reset their stats, send them to the lobby, or teleport to them.
- **Leaderboards:** Elo, kills and playtime.
- **Game modes:** turn FFA, Duels and Practice on or off.
- **Practice AI:** set the default difficulty, scale bot damage and health, spawn a free opponent, or clear the free opponents.
- **Teleport:** send yourself or everyone to the lobby, or teleport to a player.
- **Rebuild arenas:** run a full `/setup force`.
- **Server stats:** players online, active games, tier spread, storage used and uptime.
- **Build mode:** toggle it.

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
- If a melee hit lands **within 1 tick of a hotbar switch**, the damage is corrected to `(from-item base damage × its charge) − to-item base damage`. Bedrock still applies the to-item's enchantments, Breach, Density smash and shield disable natively.
- The timing is as strict as Java's: 1 tick of tolerance covers Bedrock's packet timing.
  - Swapping late does nothing.
  - Spamming swaps gives uncharged, weak hits.
  - Swapping from a non-weapon and hitting instantly deals *less*, just like Java.
- Each swap applies to one hit only. Changing the item inside the same slot doesn't count.
- An optional action-bar hint (on by default; toggle it with the book) tells you when a swap landed.

The full explanation is in [`docs/ATTRIBUTE_SWAPPING.md`](docs/ATTRIBUTE_SWAPPING.md). It covers detection, the 1-tick window, the maths, how enchantments interact, how close this is to Java, the remaining limits, and the optional fidelity settings.

## Maps and world

**The spawn hub (V2)** is a 93×93 network-style lobby:
- **Spawn plaza:** a beacon monument and fountain ring.
- **North:** the **Leaderboard Hall**, with a podium for the top 3, Top Elo, Top Kills and Most Playtime boards.
- **East:** the **FFA wing**, with a board per map showing live player counts.
- **West:** the **Duels wing**, with live duel and queue counts and the kit boards.
- **South:** the **Practice wing**, with the AI info board, difficulty list and Boss Slayers board.
- **Corners:** tier-ladder pillars (NE), a rules board (NW), and cherry gardens (SE/SW).

The edge has battlement walls and corner towers. There are also lamp posts and ambient particles. Clickable **NPCs** at each wing open the matching menu: tap or interact with them, or punch them. Effects only run while someone is in the lobby, and the boards are refreshed on a throttle, so it stays light on performance.

- **Colosseum**: an open sandstone arena with pillars for cover.
- **Forest Ruins**: hills, trees and crumbling ruins.
- **Nether Citadel**: a blackstone courtyard around a nether-brick keep, with obsidian for crystal PvP.
- **Sumo Platform**: a small round platform over the void (duels only).

FFA maps are shared. Every duel gets a **private copy** of its map, and the copy is rebuilt after each duel.

In FFA:
- placed blocks disappear after 20 s,
- liquids, fire and webs are cleaned up,
- explosions only break player-placed blocks.

The lobby and maps are protected from breaking.

## Limitations (honest notes)

- **Normal chat can't show tiers.** Rewriting chat messages requires the Beta-only `chatSend` event, and Minecraft Education doesn't expose the Beta APIs toggle. Tiers show in name tags, leaderboards and system messages, and in chat when players use `/c`.
- **Attribute swapping is an emulation.** It works for melee hits. See [`docs/ATTRIBUTE_SWAPPING.md`](docs/ATTRIBUTE_SWAPPING.md) §5 for the remaining limits: whiffs can't be detected, and there is no crit scaling or enchantment charge scaling.
- **Practice opponents are mobs, not players** (see above).
- **NPCs** are custom entities that use the vanilla Steve/Alex/zombie skins. Custom skins would need texture files.
- **Admin "glow"** is an animated rainbow name plus particles. Bedrock has no glowing outline effect for players without experiments.
- **V2 has not been tested in-game.** V1 was confirmed working in Education 26.32. The V2 additions (lobby, practice, combat log, admin, playtime, effects) are only checked in Node, without the game:
  - type-checking against the official 2.6.0 typings,
  - the static validator: blocks, items, textures, sounds and imports,
  - 35 unit and simulation tests, including a full module-load smoke test and a voxel simulation of every map.

  Multiplayer behaviour such as combat logging and admin permissions has **not** been tested with real players yet.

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
