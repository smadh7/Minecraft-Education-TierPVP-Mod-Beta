# Design notes & research

This document records the research behind Tier PvP and the reasoning behind every tunable number. All of these values live in `packs/TierPVP_BP/scripts/config.js`.

## 1. Platform: Minecraft Education 26.32

- Education 26.32 shipped in mid-2026 on the Bedrock **1.26.3x** engine, so it includes the Bedrock 26.0–26.30 features (mace, spears, wind charges and so on).
- The Script API on that engine supports stable `@minecraft/server` up to 2.8.x.
- We target **2.6.0**. That's the first stable version with `world.beforeEvents.entityHurt` and its writable `damage`, which attribute swapping needs. Pinning to 2.6.0 also leaves headroom for older Education builds.
- `@minecraft/server-ui` **2.0.0** is the newest *stable* UI module. 2.1.0 was only ever an RC.
- Education doesn't show the experiments page in a usable way, so **anything Beta is off-limits**. That rules out:
  - `chatSend`, so no chat rewriting,
  - `@minecraft/server-net`,
  - custom components v1 beta.
- The add-on relies only on these stable features:
  - `CustomCommandRegistry` for `/duel` and the other slash commands (≥ 2.3).
  - `playerHotbarSelectedSlotChange` and the per-tick `selectedSlotIndex` (≥ 2.3).
  - `beforeEvents.entityHurt` (2.6) for the damage correction.
  - `InputPermissions` to freeze players during the duel countdown.
  - `Dimension.fillBlocks` plus `system.runJob` to build the maps without lag spikes.
  - `TickingAreaManager` to keep spawn and active arenas loaded.
  - Scoreboards and dynamic properties for persistent data.
- The packs have no `graphics.pbr` and no custom textures. The only resource-pack content is the invisible hologram entity used for the floating leaderboards.

## 2. MCTiers model

MCTiers (mctiers.gg) ranks players per gamemode from **HT1 (best) down to LT5**. HT means High Tier and LT means Low Tier. The modes are Vanilla/Crystal, UHC, Pot, NethOP, SMP, Sword, Axe and Mace.

- Each tier is worth points (HT1 60, LT1 45, HT2 30, LT2 20, HT3 10, LT3 6, HT4 4, LT4 3, HT5 2, LT5 1).
- Overall titles are Combat Grandmaster, Master, Ace, Specialist, Cadet, Novice and Rookie.
- Real MCTiers is tested by humans. On a server, the equivalent has to be *automatic*, so we map Elo bands onto the same ladder.

| Tier | Min Elo (V2.1) | Gap | V2 min |
|---|---|---|---|
| LT5 | 900 | +150 above the 750 placement start | 1100 |
| HT5 | 975 | 75 | 1175 |
| LT4 | 1050 | 75 | 1250 |
| HT4 | 1150 | 100 | 1350 |
| LT3 | 1250 | 100 | 1450 |
| HT3 | 1375 | 125 | 1575 |
| LT2 | 1500 | 125 | 1700 |
| HT2 | 1650 | 150 | 1850 |
| LT1 | 1800 | 150 | 2000 |
| HT1 | 2000 | 200 | 2200 |

V2.1 subtracts exactly 200 from every V2 threshold. The order and gaps are unchanged, there are no overlaps or holes, and no stored Elo changes. Every player's tier stays the same or goes up.
New players are in placement until their first 10 kills. During placement their rating is frozen and opponents get half the swing; after it they start at 750.

The bands widen toward the top on purpose. Elo is zero-sum, apart from the mild loss factor below. Reaching 2000+ therefore takes consistently beating strong opponents, which keeps HT1 rare, much like on MCTiers.

We extended MCTiers' 7 titles to 10 (one per tier), adding **Elite**, **Veteran** and **Fighter** in between.

## 3. Elo

Formula: `E = 1/(1+10^((Rb−Ra)/400))` and `Δ = K × (1 − E) × modeMultiplier × antiFarm`.

- **K = 32**, the common ranked-practice default (EloRanks, practice cores). It is **40 for the first 10 fights**, so new players are placed quickly.
- **Mode multipliers are FFA 0.7× and Duel 1.2×, as requested.** FFA kills are noisier (third parties, low-HP steals), so they move rating less. Duels are a fair 1v1.
- **Loss factor 0.8.** The loser drops 80% of what the winner gained. You asked for deaths to cost "not too much, but enough to balance tiers", and 0.8 does that:
  - At 1.0 the system is pure zero-sum. On a small school server the ladder then stalls around 1000 and almost nobody is ever ranked.
  - At 0.5 a player farming FFA climbs even with a 1:1 K/D.
  - At 0.8, a 1:1 K/D still drifts slightly upward, but only slowly. Equal-skill FFA gives about +11/−9.
- **Clamp of 1–60 per fight.** A win is never worth 0 (unless anti-farm applies), and a single upset can't skip a whole tier.
- **Anti-farm.** Repeat kills on the same victim within 10 minutes earn 100%, then 75%, 50%, 25% and finally 0%. Duel rematches start decaying from the 4th within 30 minutes, counting the pair in either order. This stops friends from boosting each other.
- **Kill credit.** Indirect deaths are credited to the last attacker within 15 s: void, fall, lava, crystals, arrows and logging out in combat. Deaths with no attacker cost nothing.

Unit tests (`tests/elo-tiers.test.mjs`) lock these properties in:
- duels outweigh FFA,
- a loss is less than a win but still meaningful,
- upsets are worth more than stomps,
- the floor holds,
- reaching LT5 takes **5 duel wins or 8 FFA kills** against even opponents.

## 4. Attribute swapping

**Java behaviour.**
- Attack damage and the attack-cooldown charge come from the item's attributes, which are recalculated when the selected slot changes.
- Within a single tick, the client sends the slot change and the attack packet. The server processes the attack using the **old item's attributes**, but the **new item's enchantments and on-hit behaviour**.
- Players exploit this in several ways:
  - **Sword → mace:** sword damage plus Breach, or plus the Density smash.
  - **Axe → sword:** axe damage with Sharpness/Fire Aspect.
  - **Stun slam:** the axe disables the shield, then a swap to the mace lands the hit.
  - **Spear-lunge swaps.**
- It requires the swap and the hit inside the same 50 ms tick, which makes it hard but learnable.

**Bedrock behaviour.** The hit uses the held item's attack damage at the time of the hit, and there is no attack cooldown. So we compute the difference ourselves:

1. Every tick, `observeHeld` records each player's selected slot and item, and how long they've held it.
2. When the slot changes, we store `{fromItem, fromHeldTicks, swapTick}`. Changing the *item* in the same slot (eating, a refill) resets the hold timer but is not a swap.
3. In `beforeEvents.entityHurt`, for a melee hit by a player:
   - If the player's live `selectedSlotIndex` differs from the tracked one, the swap happened this very tick. Event ordering is not guaranteed, so we detect this directly.
   - The hit counts if it is within `windowTicks` (2 since V2.1; 1 in V2) of the swap, unless the slot-spam guard tripped (more than `spamMaxSwitches` = 2 changes within `spamWindowTicks` = 6).
   - We apply `ev.damage += baseDamage(from) × (0.2 + 0.8c²) − baseDamage(to)`, where `c = min(1, heldTicks / cooldownTicks(from))`. This is Java's exact charge curve.
   - Each swap is consumed by its first hit.
4. Enchantments, Breach armour penetration, the Density smash bonus and shield disabling all still come from the *to* item, because Bedrock applies them natively. That matches Java's split.

**Why a 2-tick window (V2.1)?**
- V2 used 1 tick to match Java exactly. Bedrock's client sends input on the network tick and there is server-side jitter, so a 0-tick window would be *harder* than Java.
- Playtesters found 1 tick too punishing on Bedrock latency, so V2.1 widens it **modestly** to 2 ticks (≤ 100 ms). It is still a deliberate, same-moment input.
- Spamming the hotbar to always be "inside" a window is blocked by the slot-spam guard. See ATTRIBUTE_SWAPPING.md §3.3.

**The other balancing rules mirror Java's own:**
- Spamming swaps gives uncharged (20%) damage.
- Swapping from a pearl or food to a sword and hitting instantly deals the pearl's damage of 1 (`penalty: true`).

`tests/swap.test.mjs` covers the charge curve, the Java cooldowns, the window and the penalty.

## 5. Kits

The 20 kits were chosen by cross-referencing:
- MCTiers gamemodes: Crystal, UHC, Pot, NethOP, SMP, Sword, Axe, Mace.
- Common practice-server kits: NoDebuff, Debuff, BuildUHC, Gapple, Combo, Sumo, Boxing, Archer, Soup, Classic.
- Newer additions: Diamond SMP and Spear, from 1.21.11/26.x.

Server-specific behaviour that vanilla Bedrock doesn't provide is scripted:
- **Soup:** instant +7 HP per stew.
- **Golden Heads:** Regen II for 9 s plus Absorption.
- **Boxing:** first to 50 hits by default (admin option: 30 or 50), no damage. Only landed melee punches count, with a 9-tick per-attacker dedupe.
- **Sumo:** best of 3. Falling 2 blocks below the platform loses the round. This is registered directly, not through a death, because sumo players take no damage. Both players are reset, and Elo is paid once.
- **Combo:** Prot IV with a spare armour set, god apples and Speed.

Potions are given through command aux data, because the potion component is read-only in the stable API.

## 6. World layout & building

Everything is generated by script, so no `.mcstructure` files are needed. That keeps the pack tiny and editable.

| Area | Location | Size |
|---|---|---|
| Lobby | (0, 150, 0) | radius 24 |
| FFA maps | x = 1000, z = 0 / 200 / 400 | radius 32 |
| Duel copies | x ≥ 2000 | 5 per map, plus 5 sumo platforms |

- Builds are split into fills of at most 32,768 blocks and run in a `runJob` generator, with temporary ticking areas so the chunks are loaded.
- A duel copy is rebuilt after each use, and only then returned to the pool.
- `tests/maps.test.mjs` voxel-simulates every build and checks four things:
  - each spawn has a solid floor and 2 blocks of headroom,
  - every arena has a barrier ceiling,
  - nothing overlaps,
  - every fill respects the size limit.

## 7. Sources

- minecraft.wiki: *Minecraft Education 26.32* (release and engine version).
- Microsoft Learn: Script API reference for `@minecraft/server` 2.x (custom commands, entityHurt before-event, TickingAreaManager); wiki.bedrock.dev (versioning, Beta APIs requirement).
- mctiers.gg: tier ladder, points and titles.
- Attribute swapping explainers (community guides, r/MinecraftPvP threads): same-tick mechanics, sword→mace / axe→mace stun slam.
- Practice server kit lists (builtbybit practice cores, server listings, r/OxPvP) and Modrinth *EloRanks* (Elo defaults, matchmaking range growth).
