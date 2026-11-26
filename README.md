# Tier PvP for Minecraft Education

A Java-style **PvP tier server** (in the style of MCTiers) packaged as an add-on for **Minecraft Education 26.32**. It runs on the Bedrock 1.26.3x engine.

- Elo-based tiers from **HT1 to LT5**, plus **Unranked**. Your tier is shown above your head and in chat.
- A live **leaderboard at spawn** that updates on every kill.
- **FFA** and **Duels**. Duels use private arenas with random matchmaking, or you can challenge someone with `/duel <player>`.
- **20 popular Java/practice kits**, **3 maps** (plus a sumo platform), and a Java-faithful **attribute swapping** emulation.
- Uses **only stable Script APIs**: `@minecraft/server` 2.6.0 and `@minecraft/server-ui` 2.0.0. It needs **no experiments**, no Beta APIs and no `graphics.pbr`.

![Colosseum](docs/maps/colosseum.png) ![Forest Ruins](docs/maps/forest.png) ![Nether Citadel](docs/maps/citadel.png)

_Top-down renders of the three maps, generated straight from the build code by `tools/preview-maps.mjs`._

---

## Install

1. Get `TierPVP.mcaddon`. Either:
   - download it from a release, or
   - run `npm install && npm run build` and take it from `dist/`.
2. Double-click the file. Minecraft Education imports the behavior pack and the resource pack.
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
| `/setup [force]` *(admin)* | Build or rebuild the lobby and arenas |
| `/setelo <player> <elo>` *(admin)* | Set a player's Elo |
| `/resetstats <player>` *(admin)* | Reset a profile |
| `/admin` *(admin)* | Toggle the admin tag (build mode in the lobby) |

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

Kills by void, fall, lava, crystals or arrows are credited to your last attacker within 15 s. Combat-logging counts as a death.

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

## Maps and world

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
- **Attribute swapping is an emulation.** It works for melee hits. Java's quirks with crits/sweeps and swap timing tied to client FPS are approximated by the 1-tick window.
- **Not tested in-game yet.** These checks only run in Node, without the game:
  - type-checking against the official 2.6.0 typings,
  - the static validator,
  - 28 unit and simulation tests, including a full module-load smoke test and a voxel simulation of every map.

## Development

```bash
npm install
npm run check      # validate + typecheck + tests + build
npm run build      # -> dist/TierPVP.mcaddon, dist/*.mcpack
node --import ./tests/register.mjs tools/preview-maps.mjs   # re-render docs/maps
```

All tuning lives in `packs/TierPVP_BP/scripts/config.js` (Elo, anti-farm, swap window, duel settings, world layout). See [`docs/DESIGN.md`](docs/DESIGN.md) for the research and the reasoning behind the numbers.
