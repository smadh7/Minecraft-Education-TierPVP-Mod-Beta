# Tier PvP v2.7.0 "Massive Content Expansion & Gameplay Overhaul"

**Install:** download **`TierPVP-v2.7.0.mcaddon`** and double-click it. Minecraft Education imports both packs. Then open your existing world.
- Use both packs.
- The separate `TierPVP_BP` / `TierPVP_RP` `.mcpack` files, `CHANGELOG.md` and `MIGRATION.md` are attached too.
- No Node, no unzipping, no experiments. Stable Script API only (`@minecraft/server` 2.6.0, `server-ui` 2.0.0).
- No world rebuild.

**Your data is safe.** The first start writes a **`pre_v2_7` backup** of every profile, then stamps the data version (27 → 28). The new killstreak records and trails / celebrations are only written the first time they are needed. Elo, kit Elo, the Water Clutch rating, tiers, kills, playtime, quests, titles, flashes, companions, variants, layouts and secrets are untouched. This was tested end to end on a V2.6-shaped world. Older releases (v1.0.0 to v2.6.0) are still available unchanged.

## 5 new kits, each with a perk
| Kit | Perk |
|---|---|
| **Assassin**: chainmail, a Sharpness IV blade, invisibility | **Backstab:** a melee hit from behind deals +1 heart (once every 2 s) |
| **Paladin**: diamond, shield, healing splashes, Resistance + Slowness | **Valor:** a legit kill gives Absorption I for 8 s |
| **Berserker**: light iron, a brutal axe, no shield | **Bloodlust:** at 40% health or less, getting hit gives Strength I for 5 s |
| **Tidecaller**: Loyalty tridents, Depth Strider, water | **Undertow:** trident hits slow the target for 1.5 s |
| **Ranger**: Piercing and Multishot crossbows, tipped arrows | **Fleet Foot:** ranged hits give you Speed I for 3 s |

Perks are small on purpose, and they only work in fights. The kit menu marks the new kits **NEW** and shows each perk before you pick.

## Killstreaks
- These are **legit FFA kills in one life**. Farmed, unrated and self kills never count, and the same player counts once every 90 s.
- **Milestones** at 3, 5, 10, 15, 20, 25 and 30, then every 5. From 5 on, the whole server hears about it. From 10 on you also get a burst and your celebration.
- Ending somebody's 5+ streak is announced too.
- Your profile shows your best streak, your milestones and your recent streaks.

## 13 new quests, now with difficulty
- **Warpath:** Warm Up, Streak Starter, Comeback, Rampage.
- **Mastery:** Kit Explorer, Sharpshooter, Flawless Victory (win a duel without taking a single hit).
- **Wanderer:** Free Runner, Splashdown, Sky Walker.
- **Legends:** New Blood, Boss Hunter and **Legend of the Arena**, the hardest quest in the game.

## 17 new titles
- **From quests:** Hot Streak, Versatile, Pioneer, Sharpshooter, Flawless, Rampage, Comeback, Free Runner, Sky Walker, Boss Hunter, Arena Legend.
- **Achievements:** Warlord (a 20 streak), Godlike (a 30 streak), Kit Master and Streak Hunter.
- **Secrets:** two hidden ones.

## Trails and celebrations
- **Trails** follow your steps in the lobby and the AFK garden. **Petal** is free for everyone. Melody, Spark, Splash, Ember and Soul come from quests.
- **Celebrations** play when you win a duel and on big killstreaks: Confetti, Thunderclap, Tidal Burst, Firestorm and Starfall.
- Equip them in book → Cosmetics → **Trails & Celebrations**. They are purely cosmetic.

## Fixes
- **Animal kit:** a pet that transforms (a cured zombie villager, a mob struck by lightning) stays yours, and it's cleaned up with your other pets.
- **Layout editor:** tipped arrows show as arrows.
- **Streak call-outs** no longer count farmed kills.

## Not tested in game yet
V2.7 is checked in Node only: typecheck, the validator and 343 automated tests. Perk feel, trident cleanup, tipped arrow colours, the transformed-pet pairing and the particle counts still need an in-game check on Education 26.32. See `docs/KITS_V2.7.md`.
