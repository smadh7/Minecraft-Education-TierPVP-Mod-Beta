# Tier PvP v2.6.0 "Ultimate Full Polish Update"

**Install:** download **`TierPVP-v2.6.0.mcaddon`** and double-click it. Minecraft Education imports both packs. Then open your existing world.
- **Use both packs.** The resource pack now holds the Victory Flash animations.
- The separate `TierPVP_BP` / `TierPVP_RP` `.mcpack` files, `CHANGELOG.md` and `MIGRATION.md` are attached too.
- No Node, no unzipping, no experiments. Stable Script API only (`@minecraft/server` 2.6.0, `server-ui` 2.0.0).
- No world rebuild. The first start takes no longer than usual.

**Your data is safe.** The first start writes a **`pre_v2_6` backup** of every profile. After that, V2.6 adds **no** fields: it only stamps the data version (26 → 27). Elo, kit Elo, the Water Clutch rating, tiers, kills, playtime, quests, titles, flashes, companions, variants, layouts and secrets are untouched. This was tested end to end on a V2.5-shaped world. Older releases (v1.0.0 to v2.5.0) are still available unchanged.

## Victory Flashes, now with real movement
- **Limb animations:** the killer and the victim swing, slash, stagger and fall with real arm, leg, head and body animations, not only teleports.
  - Each of the 8 flashes has its own moves and its own finale (point up, flourish, bow, proud pose, crossed arms, roll, flex, cheer).
  - Every hit lands on the exact tick the victim reacts.
- **Cleaner ending:** the same short fade to black on every flash. Everyone is put back under the black, and the camera is handed back 3 ticks later, still under it. You no longer see the jump back.
- **No more cut cinematics:** V2.5 reset the camera a second time a second later, which could cut a rank-up cinematic or an event camera. That is gone, and a flash never touches the camera of someone in a rank-up cinematic.
- **Leaving mid-flash:** if the victim joins FFA or a duel, or walks away during someone's flash, they are let go. V2.5 kept pulling them back and then sent them to the lobby.

## Animal kit: fully fixed
- **Zombie villager eggs** now give you a real pet. In V2.5 that mob was ownerless, so it could hurt you and was never cleaned up.
- **Two eggs back to back** both hatch as your pets.
- **The 3-mob cap** counts eggs still hatching (no 4th mob).
- **Side by side:** two players hatching the same mob each get their own.
- **Pets go for your opponent** when they spawn, and again whenever a hit is refused. In Practice they go for your bot.
- **Your own pet** can't be hit by you, so it never turns on you. Enemies can still hit it.
- **A spawn egg used on a mob** (an uncapped baby with no owner) is refused in fights.
- **Cleanup** finds pets lost after a `/reload`, plus jockey chickens and stray mobs in arenas. Lobby mobs are never touched.
- **Your own witch** can't splash you.
- **Kill refills** only top your eggs up to the cap, so eggs no longer pile up while your pets are alive.

## Crystal kit
- **Crystal and anchor kills count.** A kill made only with explosions now credits:
  - **Crystal:** the player who hit the crystal, otherwise the player who placed it. When one crystal sets off another, the credit carries over.
  - **Anchor:** the player who clicked it while it was charged.
- There is no credit for blowing yourself up, and kills in a different arena still don't count.
- **Practice:** a crystal or anchor blast now marks your pit for a rebuild, so the next player doesn't get your crater.

## Full kit audit
All 20 kits plus Trapper and Animal were checked: contents, effects, rules, refills and the fights they're used in. Only the problems above were found. There are **no balance changes**, and kit ids are unchanged. The report is in `docs/KIT_AUDIT_V2.6.md`.

## Testing: what was and wasn't done
- **Automated (Node), all passing:**
  - **318 tests**: the 276 from V2.5 plus 42 new.
  - **Flashes:** animation data, the resource pack staying in sync, a strike landing on every reaction, the ending, and the full runtime on a simulated tick queue (animations in order, reset, camera release, an engine that refuses animations, a victim leaving).
  - **Animal kit:** one test per bug, plus the refill cap, running the real handlers on a simulated engine.
  - **Crystal and anchor credit:** pure rules and the real combat handlers, including no self-credit and arena rules.
  - **Migration:** V2.5 → V2.6 end to end through the real data code.
- **Static checks:** typecheck against the official 2.6.0 typings, plus the validator.
- **In-game testing: none.** V2.6 has **not** been run in Minecraft yet.

### Please test in game
1. **Every flash** (Cosmetics → preview, then real kills): limbs move, the hits line up, the finale plays and the bodies return to normal. Look for a stuck pose afterwards. If the limbs don't move at all, check that the V2.6 resource pack is active and send the content log (a one-time warning appears if the server refused the animation).
2. **Flash ending:** a smooth fade, the camera back to normal, no jump visible. A rank-up during a flash still plays its full cinematic.
3. **Victim leaving:** during someone's flash, the victim joins FFA or a duel. They should stay there.
4. **Animal kit:** zombie villager pets, two quick eggs, the cap with eggs in the air, pets going for the enemy, hitting your own pet, an egg used on a mob, your own witch, and egg counts after a kill.
5. **Crystal kit:** a kill made only with crystals, a chain of crystals, and an anchor kill. Check the kill feed and Elo, plus a crystal blast in a Practice pit.
6. Updating a V2.5 world: everything kept, and `pre_v2_6` listed in `/admin` → Backups.

### Known limits
- **Flash limbs** use the stable `Entity.playAnimation`. Players get them through the resource pack. A client without the V2.6 resource pack shows no limb movement, and the flash still plays.
- **Pet targeting:** there is no stable "set target" API, so pets are steered through vanilla retaliation.
- A pet that **transforms** (zombie → drowned, skeleton → stray) loses its owner and is removed as a stray.
- **Explosion credit** relies on the engine reporting a crystal as the damaging entity and an anchor as a block explosion. That matches the API typings but hasn't been checked in-game.
