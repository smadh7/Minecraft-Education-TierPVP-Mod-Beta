# Kit audit - V2.6

Every kit was read end to end for V2.6: contents, effects, rules, the code
paths that apply and refill it, and the fights it is used in. This report
lists what was checked, what was wrong, what was fixed and what is still
open.

**How the fixes are verified.** Every fix has a regression test that runs
the add-on's own handlers against a **simulated** engine: fake players and
mobs, plus recorded event subscriptions (`tests/v26-animals.test.mjs`,
`tests/v26-kits.test.mjs`, `tests/v26-flash.test.mjs`). The tests prove the
rules and the wiring. They do **not** prove vanilla behaviour such as mob AI
or which damage source the engine reports. Items marked *in-game check* still
need someone to try them in Minecraft Education.

Kit ids did not change: no stats, Elo or layouts move.

## Summary

| Area | Result |
|---|---|
| Animal kit (`animal`) | 9 bugs fixed (A1-A9), plus the refill egg cap (bug 10) |
| Crystal (`crystal`) | Explosion kills now credit the player (C1) |
| Practice pits | A crystal or anchor blast now marks the pit for a rebuild |
| Kill flashes | Limb animations, a victim who leaves is let go, cleaner camera hand-back |
| Other 19 kits + Trapper | Read and checked: no bugs found, no balance changes |

## Every kit

| Kit | Checked | Result |
|---|---|---|
| `sword` | Diamond, pearls, gapples, wind charges, snowballs; SAT | OK |
| `axe` | Shield offhand (Unbreaking III); crossbow and bow with arrows | OK |
| `uhc` | Build/water rules; lava and water buckets; no SAT | OK. Hunger is part of UHC, and the kit carries steak |
| `pot` | Healing splash and drink potions; no SAT | OK. The kit carries golden carrots |
| `nethop` | Netherite, totems, XP bottles; SAT | OK |
| `smp` | Netherite, shield, totem offhand, cobwebs, cobblestone | OK |
| `crystal` | End crystals, obsidian, anchors, glowstone, totems | **C1 fixed** (see below) |
| `mace` | Mace variants, elytra time limit, fireworks | OK. The variants are unchanged |
| `nodebuff` | Healing potions only; no SAT | OK. The kit carries steak |
| `debuff` | Healing plus debuff splashes; no SAT | OK. The kit carries steak |
| `builduhc` | Building, buckets, golden apples; no SAT | OK. The kit carries steak and golden carrots |
| `gapple` | 64 golden apples, spare armour sets | OK |
| `combo` | Enchanted golden apples, Speed; no code-level rules | OK. Bedrock has no attack cooldown, so fast hits need no extra rule |
| `sumo` | No damage, Resistance 255, first to 2 | OK |
| `boxing` | No damage, 30/50 hits, 9-tick hit cooldown | OK |
| `archer` | Leather armour, bow, crossbow, Speed | OK |
| `soup` | Stew heals 7; Speed | OK |
| `diasmp` | Diamond version of SMP with a totem offhand | OK |
| `spear` | Spear variants and layouts; shield offhand | OK. The variants are unchanged |
| `classic` | Iron gear, flint and steel, rod and bow; no SAT | OK. The kit carries bread and steak |
| `trapper` | Dig depth, block journal, blueprint repair, buckets, pistons | OK. No change |
| `animal` | Eggs, adoption, cap, targeting, cleanup, witch | **A1-A9 and bug 10 fixed** (see below) |

**Saturation.** UHC, Pot, NoDebuff, Debuff, BuildUHC and Classic give no
Saturation. This is intended: food management is part of those modes, and
each of those kits carries food. They were left as they are.

**Kill refills.** `loadout.js` `effectsToKeep` carries potion effects over a
kill refill with their exact time and level. It skips effects the kit gives
out again, absorption (which would be a free heal) and one-shot effects. No
change was needed.

**Leaving Practice** goes through `sendToLobby`, the same as every other exit.

## Animals (`animal`)

| # | Bug in V2.5 | Fix |
|---|---|---|
| A1 | The zombie villager egg spawns `minecraft:zombie_villager_v2`. V2.5 matched the exact id and never adopted that mob, which left it ownerless: it could hurt its owner and was never removed. | Each egg now maps to every entity id it really spawns (`animallogic.js` `eggEntityTypes`). |
| A2 | Only one egg could be waiting to hatch per player, so a fast second egg overwrote the first and that mob was never adopted. | A list of eggs waiting to hatch. |
| A3 | Eggs still hatching did not count against the 3-mob cap, so a 4th mob was possible. | The cap counts mobs alive plus eggs hatching. |
| A4 | When two owners hatched the same mob side by side, either could get the other's mob. | The closest waiting egg wins. Wrong type, too late or too far never matches. |
| A5 | Pets idled, or went for whoever vanilla picked. | Pets are pointed at a real opponent when they spawn and every time a hit is refused (owner, spawn protection, countdown, other arena). In Practice that is the owner's own bot. |
| A6 | Hitting your own pet turned it against you. | The owner's hits on their own pet are refused. Enemies can still hit it. |
| A7 | A spawn egg used **on** a mob spawned a baby with no owner and no cap. | Refused in fights. Creative builders outside fights still may. |
| A8 | Pets lost by `/reload`, jockey chickens and mobs left by older versions stayed in arenas. | The cleanup finds them and sweeps stray arena mobs, never lobby mobs. A just-hatched mob is not swept before it is adopted. |
| A9 | The owner's own witch could splash them with harmful potions. | Those potions skip the owner and still work on enemies. |
| 10 | A kill refill handed out 2 fresh eggs even with pets alive, so eggs piled up. | A refill only gives the eggs still allowed by the cap (`eggRefill`). |

*In-game check:* whether a provoked mob really switches target. There is no
stable API to set a mob's target, so the add-on relies on vanilla
retaliation.

**Practice picker:** Animal and Trapper stay in it. Pets target only your own
bot, and a Trapper's pit is marked dirty and rebuilt.

**Still open:** a pet that transforms becomes a new entity, so it loses its
owner tag. The transformations that can happen in a fight are zombie to
drowned (in water), husk to zombie and skeleton to stray (powder snow). All
three end up as kit mob types, so the A8 sweep removes the new mob as a stray,
but it is not re-adopted as a pet. Curing a zombie villager would leave a
plain villager, which the sweep does not cover. That is rare, because someone
has to use a golden apple on the mob while it has Weakness. The villager is
harmless, but nothing handles this case yet.

## Crystal (`crystal`) - C1

In V2.5 a kill made only with crystals or anchors credited no one, unless
the victim had also been hit with a sword: the engine reports a crystal
explosion as damage from the crystal entity, and an anchor explosion as
damage from no one. `blastcredit.js` now keeps a short record of who placed,
hit or detonated what:

- **Crystal:** the player who last hit it gets the credit, otherwise the
  player who placed it. When one crystal sets off another, the credit carries
  over.
- **Anchor:** the player who clicked a charged anchor (with anything but
  glowstone) within 12 blocks in the last 4 ticks gets the credit.
- You never get credit for hurting yourself, and the same-arena rules still
  apply.

*In-game check:* that the engine reports the crystal as `damagingEntity` and
anchor blasts as `blockExplosion` on Education 26.32.

**Practice pits:** a pit is rebuilt only when it is marked dirty. A crystal
set on obsidian or bedrock that came with the map placed no block, so its
blast left a crater for the next player. Blasts in a practice pit now mark it
dirty. FFA maps still lose only player-placed blocks, and duel arenas are
rebuilt after every match.

## Kill flashes

- **Limbs:** the killer and the actor play real arm, leg, head and body
  animations (resource pack `animations/flash.animation.json`, generated from
  `flashanims.js`). Every strike's contact frame lands on the victim's
  reaction, and each flash has its own finale. If the engine refuses an
  animation, the scene still plays and warns once.
- **Victim release:** a victim who joins FFA or a duel, or moves more than
  12 blocks away mid-flash, is let go. V2.5 kept teleporting them back and
  then sent them to the lobby.
- **Camera:** one standard end fade (hold 0.25 s). Players are put back under
  the black, and the camera is released 3 ticks later, still under it. The
  extra camera clear 20 ticks later is gone, because it could cut the rank-up
  cinematic or an event camera. A player in a rank-up cinematic is never
  cleared by a flash.

*In-game check:* the limb animations are untested on Education 26.32.
`Entity.playAnimation` on players is a stable API, but no one has seen it run
in this add-on yet.
