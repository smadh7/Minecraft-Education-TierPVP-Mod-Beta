# Tier PvP v2.5.0 "Map expansion + Water Clutch"

**Install:** download **`TierPVP-v2.5.0.mcaddon`** and double-click it. Minecraft Education imports both packs. Then open your existing world.
- The separate `TierPVP_BP` / `TierPVP_RP` `.mcpack` files, `CHANGELOG.md` and `MIGRATION.md` are attached too.
- No Node, no unzipping, no experiments. Stable Script API only (`@minecraft/server` 2.6.0, `server-ui` 2.0.0).
- On the first start the add-on builds the new **Annex** next to the lobby (about a minute; admins see the progress). Players can keep playing meanwhile.

**Your data is safe.** The first start writes a **`pre_v2_5` backup** of every profile, then only **adds** the new field for annex secrets. Water Clutch and parkour data appear the first time someone plays. Elo, tiers, kills, playtime, quests, titles, flashes, companions, variants and layouts are untouched, and the migration is idempotent. Older releases (v1.0.0 to v2.4.1) are still available unchanged.

## The Annex (new lobby area)
Walk through either of the **two new gates** in the lobby's south wall. The lobby itself isn't rebuilt.
- **Hall of Fame:** Water Clutch Top 10, server records and parkour records.
- **Water Clutch arena:** two sealed glass towers with 4 lanes each, an NPC, a rules board and a live board.
- **Stands** for spectators, plus the **Sky Deck**, a viewing platform 16 blocks up, reached by a lift pad.
- **Training tower** (never rated).
- **Cosmetic showcase:** every title, the companion on a pedestal, the 8 Victory Flashes as small particle wisps, and a COSMETICS NPC.
- **Parkour:** Easy, Medium and Hard routes with checkpoints, timers and records. Hard ends on the Sky Deck.
- **South garden** with paths, benches and lanterns, and **three secrets**. Find them all for the **Explorer** title.

## WATER CLUTCH (new game mode)
1. Click the **WATER CLUTCH** NPC or type **`/wc`**. It starts with 2–4 players, waiting up to 10 s for more. Two matches can run at once.
2. Everyone gets their own lane, **40 blocks** up, all at the same height. Your **inventory is cleared** and you get **exactly one water bucket**. You're frozen during a big 5-second countdown.
3. **DROP!** All platforms vanish in the same tick. Place your water on the pad and land in it.
4. **Clean landing: +5. Miss: −20.** This is a separate Water Clutch rating (starts at 1000), with wins, losses, success rate and streaks.
5. Everyone sees the results with each player's ±rating. You're sent back with your lobby hotbar, and a **Queue again** button pops up.

**Fair play:**
- Leaving before the drop is never rated.
- Leaving after the drop counts as a miss.
- Admin cancels, timeouts and errors are never rated.
- Each player gets exactly one result per match, paid exactly once.
- Nobody takes damage on the towers.

**Training:** `/wctrain` or the WC TRAINING NPC. Heights 8 / 16 / 24 / 32 / 40, automatic re-drops, feedback after every drop. It **never changes your rating**.

**Clutch Master** title for 25 rated clean landings. Admins can switch Water Clutch off in `/admin` → Game modes.

**New commands:** `/wc [join|leave|train]`, `/wctrain [height]`, `/parkour [quit|times]`.

## How a landing is judged (limitations)
- **There's no "water placed" event** in the stable API, so the add-on judges what it can see:
  - **Success:** feet on the pad, in water, and no fall damage for 6 ticks.
  - **Miss:** a fall-damage event, or a dry landing. Damage itself is cancelled, so nobody dies.
- **Water can only be placed in your own lane, and only after the drop.**
- **Freezing** uses the movement + jump permissions plus a position check. Looking around is still possible, the same for everyone.
- **Matches aren't saved.** If the server stops mid-drop, nobody is rated, and on the next start players are back at spawn with the lobby hotbar and every lane is reset.
- **Two matches at once at most** (4 players each). More players wait in the queue.
- **Parkour timing** is sampled every 4 ticks (±0.2 s).

## Testing: what was and wasn't done
- **Automated (Node), all passing:**
  - **276 tests**: the 237 from V2.4.1 plus 39 new.
  - **Annex geometry:** walkable from both gates, sealed and identical lanes, no holes, no escapes, reachable secrets, possible parkour jumps.
  - **Water Clutch logic:** matchmaking, simultaneous release, first verdict wins, pays once, void rules, landing judge, +5 / −20 / floor, leaderboard order.
  - **Data:** migration (V2.4.1 → V2.5 and V2.3 → V2.5) and export / import.
  - **Runtime simulations** of the real modules on a simulated engine: a full match (inventory cleared, one bucket, frozen, release, verdicts, ratings, lobby hotbar and Adventure mode back), disconnects before and after the drop, `/spawn` and admin cancel, a match whose script keeps failing, training, the safety net, 8 players in two matches, the lift, secrets and a full parkour run.
- **Static checks:** typecheck against the official 2.6.0 typings, plus the validator. The validator checks every block, item, particle, sound and texture id, and that imports use only stable modules.
- **In-game testing: none.** V2.5 has **not** been run in Minecraft yet. The simulations don't model real physics, water flow or fall damage.

### Please test in multiplayer
1. Two or more players queue: everyone gets the same height, one bucket, an empty inventory, and is frozen until **DROP!**
2. The platforms really vanish at the same time. Nobody can move, jump or place water early.
3. A clean water landing gives **+5**. A missed bucket or a late placement gives **−20**. Nobody dies.
4. A water landing that still takes fall damage (water placed too late) is judged a miss.
5. Disconnect or `/spawn` during the countdown: not rated. Disconnect mid-drop: −20. Rejoin: back at spawn with the lobby hotbar, able to move.
6. After each match: lobby hotbar back, Adventure mode, no bucket left, water cleared from the lanes, the Queue again button works.
7. Two matches at once (5+ players), and an admin turning Water Clutch off mid-drop.
8. Training at every height, the compass, feather and dye items, and the automatic re-drop.
9. The gates, the Sky Deck lift, all three parkour routes (checkpoints, fall-back, times), the secrets, and that nobody can get out of the annex or onto the tower roofs.
10. Server performance with several players in the annex (boards, wisps, lift particles).
