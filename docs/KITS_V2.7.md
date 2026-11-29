# V2.7 kits, perks, killstreaks, quests and cosmetics

This is the design reference for everything V2.7 added. Numbers come from `CONFIG.v27` in `config.js`. Admins can tune them there without touching any other code.

## New kits (5)

All five are normal FFA / duel / practice kits with their own per-kit Elo. They follow the same rules as every other kit:
- at least 18 items, wind charges included;
- diamond armour is always enchanted, Netherite is never used;
- each kit has a role, a description and an icon.

The old 20 kit ids are unchanged, and the new kits are listed after them. In the kit menu they are marked **NEW**. When you pick one, a detail page shows its perk first.

Every new kit has **one passive perk**. Perks only work for the player using that kit, and only in FFA, duels and Practice (never in the lobby, the AFK garden or Water Clutch). They are deliberately small: none adds more than 1 heart of damage, and none lasts longer than 8 seconds. A perk never shortens or weakens an effect the target already has. A perk never overwrites an effect that a running FFA event owns.

| Kit | Role | Main gear | Perk |
|---|---|---|---|
| `assassin` Assassin | Shadow Striker | Chainmail Prot II, Sharpness IV iron sword, Invisibility potions, Speed I, Swiftness II splashes | **Backstab:** a melee hit from behind (at least 110° off the victim's facing) deals **+1 heart**, at most once every 2 s. Arrows never backstab. |
| `paladin` Paladin | Holy Guardian | Diamond Prot II, shield, iron sword + axe, 6 Healing splashes, Resistance I + Slowness I | **Valor:** a legit kill (anti-farm factor > 0) gives **Absorption I for 8 s**, applied after the kill refill. |
| `berserker` Berserker | Bloodrager | Iron Prot I with a spare set, Sharpness III diamond axe, no shield | **Bloodlust:** a hit that leaves you at **40% health or less** gives **Strength I for 5 s**. Further hits while you are low refresh it, at most every 2 s. |
| `tidecaller` Tidecaller | Storm Thrower | Diamond Prot II (Respiration, Depth Strider III), two Loyalty tridents, 2 water buckets, turtle helmet | **Undertow:** a trident hit (thrown or melee) gives the target **Slowness I for 1.5 s**. |
| `ranger` Ranger | Crossbow Skirmisher | Iron Projectile Protection II, Quick Charge + Piercing and Multishot crossbows, tipped arrows (Slowness, Weakness) | **Fleet Foot:** a ranged hit (arrow or trident) gives you **Speed I for 3 s**. |

**Tidecaller tridents.** A thrown trident never outlives its owner's life:
- tridents are removed before a kill refill, so a Loyalty trident can't come back as a second copy;
- they are removed when the owner leaves the arena;
- a sweep every 15 s removes arena tridents whose owner is no longer a fighting Tidecaller.

A Drowned's trident (Animal kit) is never touched.

**Ranger tipped arrows.** They are given like potions (`/replaceitem`, arrow aux = potion aux + 1). The layout editor now shows them as arrows. V2.6 showed every item with aux data as a potion.

## Killstreaks

A **killstreak** counts **legit FFA kills in one life**:
- a farmed kill (anti-farm factor 0), an unrated kill, a combat log, a self kill, a practice bot or a duel never counts;
- the same victim counts at most once every 90 s;
- the same kill reported twice counts once.

The live counter lives in session memory only. It ends on death, leaving the arena (lobby, map switch, AFK), disconnecting or a server restart.

**Milestones:** 3, 5, 10, 15, 20, 25 and 30, then every 5 kills (35, 40 and so on all count as "30+").
- 3 is told to the killer only. From 5 on, the milestone goes to the whole server as one chat line.
- From 10 on, the milestone also gets a particle burst (capped at 12 particles) and the killer's equipped celebration.
- A small "KILLSTREAK n" actionbar note appears 1.5 s later, so it never covers the Elo toast.
- Ending somebody's streak of 5 or more is announced with the killer's name. A 5+ streak that ends with no credited killer (void, lava) is announced without one.

This **replaces** the old V2.x streak call-outs in `ranking.js`, which also counted farmed kills. The Elo `streak` / `bestStreak` counters and all Elo maths are unchanged. `streaks.js` never calls into `ranking.js` or `elo.js`.

**Profile records** (`profile.feats`, written on first use):
- `best`: best legit killstreak.
- `ms`: how many times each milestone was reached.
- `recent`: the last 5 ended streaks of 3 or more, with the kit used.
- `kits`: kit ids with at least one legit kill.
- `flawless`: duels won without taking any damage.
- `slain`: 10+ streaks this player ended.

The profile page shows the best streak, the milestone total and the recent streaks.

## Quests (13 new, 4 new lines)

Every quest now shows a difficulty: Easy, Medium, Hard or Legendary.

| Line | Quest | Difficulty | Objective | Reward |
|---|---|---|---|---|
| Warpath | Warm Up | Easy | 3 legit FFA kills | Celebration *Confetti* |
| Warpath | Streak Starter | Easy | a 3 killstreak | Title *Hot Streak* |
| Warpath | Comeback (needs Streak Starter) | Hard | 3 kills at 25% health or less | Title *Comeback*, celebration *Thunderclap* |
| Warpath | Rampage (needs Streak Starter) | Hard | a 10 killstreak | Title *Rampage*, trail *Ember*, celebration *Firestorm* |
| Mastery | Kit Explorer | Medium | legit kills with 5 different kits | Title *Versatile* |
| Mastery | Sharpshooter | Medium | 5 kills holding a bow, crossbow or trident | Title *Sharpshooter*, trail *Spark* |
| Mastery | Flawless Victory (needs Kit Explorer) | Hard | 2 duel wins (kill, knock-off or boxing hits) without taking damage | Title *Flawless*, celebration *Tidal Burst* |
| Wanderer | Free Runner | Easy | finish any parkour route | Title *Free Runner*, trail *Melody* |
| Wanderer | Splashdown | Medium | 3 rated Water Clutch landings | Trail *Splash* |
| Wanderer | Sky Walker (needs Free Runner) | Hard | finish the Hard parkour route | Title *Sky Walker* |
| Legends | New Blood | Easy | 3 kills with a V2.7 kit | Title *Pioneer* |
| Legends | Boss Hunter | Medium | beat the Netherite Boss in Practice 3 times | Title *Boss Hunter* |
| Legends | Legend of the Arena (needs Rampage + Flawless Victory) | Legendary | a 15 killstreak, 10 duel wins by kill and kills with 8 different kits | Title *Arena Legend*, trail *Soul*, celebration *Starfall* |

The same anti-farm rules apply as for every other quest: only kills with an anti-farm factor above 0 count, plus the per-victim cooldown. Water Clutch training never counts.

## Titles (17 new)

- **From quests (11):** Hot Streak, Versatile, Pioneer, Sharpshooter, Flawless, Rampage, Comeback, Free Runner, Sky Walker, Boss Hunter, Arena Legend.
- **Achievements (4):**
  - **Warlord:** a 20 killstreak.
  - **Godlike:** a 30 killstreak.
  - **Kit Master:** 5+ rated games in 12 different kits.
  - **Streak Hunter:** 25 killstreak milestones.
- **Secret (2):** Giant Slayer and Full Arsenal. Their conditions are hidden in game: end somebody's 10+ killstreak with a legit kill, and get a legit kill with every V2.7 kit.

All 17 are marked **earned**. An import never copies them: they come back from this world's completed quests and achievements on the next join.

## Trails and celebrations

They are purely cosmetic: no stats, no effects. Equip them in book → Cosmetics → **Trails & Celebrations**.

- **Trails** leave one particle behind you as you move, every 8 ticks, in the **lobby and the AFK garden only**, never in a fight.
  - *Petal* is free for everyone.
  - The others come from quests: *Melody*, *Spark*, *Splash*, *Ember* and *Soul*.
- **Celebrations** play a short burst (at most 10 particles) and a sound when you win a duel by finishing the fight, and on killstreak milestones of 10 or more. They are skipped while a Victory Flash is playing.
  - *Confetti*, *Thunderclap*, *Tidal Burst*, *Firestorm* and *Starfall*, all from quests.

Every particle and sound id is checked against the vanilla lists by `tools/validate.mjs`.

## Bug fixes in V2.7

- **Transformed pets keep their owner.** In Bedrock, a pet that transforms (a zombie villager cured into a villager, a mob struck by lightning) becomes a new entity with no owner.
  - V2.6 swept it as a stray, or left it in the arena forever if its new type wasn't an Animal-kit mob.
  - Now the removed pet and the `Transformed` spawn are paired by time (5 ticks) and place (3 blocks), in either order. The new mob is adopted by the same owner, or removed if that owner is no longer fighting in that arena.
- **Tipped arrows in the layout editor** show as arrows, not potions.
- **Streak call-outs** no longer count farmed kills (see Killstreaks).

## Not tested in game

Like V2.6, V2.7 is checked only in Node: typecheck, the validator and the automated tests. These need an in-game check on Education 26.32:
- Backstab angles feel right in real fights.
- `entityHurt` damage changes apply to players and to practice bots.
- Loyalty tridents and their cleanup behave as described.
- Tipped arrows show the right potion.
- The transformed-pet pairing works (whether `entityRemove` fires for a transforming mob).
- Trails and celebrations look good at the chosen particle counts.
