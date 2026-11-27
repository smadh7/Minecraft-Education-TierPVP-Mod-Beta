# Tier PvP v2.4.0 "Quests, Victory Flashes & Kit Control"

**Install:** download **`TierPVP-v2.4.0.mcaddon`** and double-click it. Minecraft Education imports both packs. Then open your existing world.
- The separate `TierPVP_BP` / `TierPVP_RP` `.mcpack` files, `CHANGELOG.md` and `MIGRATION.md` are attached too.
- No Node, no unzipping, no experiments. Stable Script API only (`@minecraft/server` 2.6.0, `server-ui` 2.0.0).

**Your data is safe.** Before anything changes, the first start writes a **`pre_v2_4` backup** of every profile. The migration only **adds** new fields (Mace variant, kit layouts, quests, titles, flashes, secret progress). It never changes Elo, tiers, kills, playtime or anything else, and it is idempotent: running it twice changes nothing. Everything from V2.3 is still there, including the 8 FFA events, `/export` / `/import` (V2.3 export codes still import), the Trapper restore and the v2.2.1 lava fix.

## New in the lobby: the book → **V2.4 menu**
Every page has a **Back** button. The pages are:
- **Quests**: available, locked, active and done quests, with objectives and live progress.
- **Titles** and **Victory Flashes**: view, preview and equip.
- **Mace Variant**.
- **Kit Layouts**.
- **Help & Settings**: quest tracker on/off, and "watch Victory Flashes".

## Mace kit: 3 variants, enchanted diamond armour
All variants have enchanted **diamond** armour and the same maces, enchantments and abilities. You pick the variant when you choose Mace, can change it in the lobby, and it is saved and restored after every death and refill.
- **PERMA ELY:** the elytra never breaks. No rockets, no time limit.
- **FIREWORKS:** 64 rockets and a full-durability elytra.
  - Flight drains it so the whole bar lasts **about 25 seconds** of gliding. This is calculated (432 durability over 25 s ≈ 17.2 per second), not a blind 4× multiplier.
  - A legit kill restores it. Farmed kills don't.
- **NO ELY:** no elytra and no rockets.

## Kit layout editor
Per kit (and per Mace variant):
- **Drag and drop:** your kit appears in your inventory (it can't be dropped). Arrange it like a chest. It **autosaves every 2 s**. Finish by sneaking twice or with `/layout done`.
- **Menu:** pick an item, then its slot (the two swap).

**RESTORE DEFAULTS** is one button. Two items can never share a slot. The layout is applied on every kit give and every kill refill. Event items, armour and the offhand are never moved.

## Gameplay fixes
- **Potion effects survive kill refills** with their **exact remaining time**: no refresh, no stacking, no extension. Event effects (Murderer's Strength, Sniper's Jump Boost) are handled by the event, never copied.
- **The bucket bug is fixed at its cause.** This was the "water/lava shows for one tick, then vanishes and the bucket comes back" problem.
  - Admins who joined a fight from the lobby were left in Adventure mode, where Bedrock refuses liquid placement. They now get the fight's game mode.
  - The bucket check now judges every cell Bedrock may fill (replaceable plants, waterloggable blocks, the clicked face).
  - Fresh placements are protected from the Trapper repair loop.
  - **Cleanup is not disabled:** placed liquids are still tracked per owner and removed by the normal cleanup.
- **Trapper: sand and netherrack.** Sand falls, and the journal follows it to where it lands. It is removed on death, disconnect, combat log, forfeit, leaving and restart. Another living Trapper's blocks are never touched. The v2.2.1 lava fix and FLOOR IS LAVA are unchanged.

## Quests
- Commands: `/quest`, `/quest start <id>`, `/quest progress`, `/quest cancel`.
- One active quest at a time. Progress is kept when you switch, die, disconnect, change kit or the server restarts.
- A **small tracker** sits top-right, away from the stats bar. You can turn it off.
- **Anti-exploit:**
  - Only rated kills count (no farmed kills).
  - The same victim counts at most once every 2 minutes.
  - Duels only count when finished by the fight, never by a forfeit or disconnect.
  - Every reward is granted **exactly once**, even through imports.
- **Questlines (original content, inspired by the brief; no copied scenes, lines or likenesses):**
  - **THE ONE WHO LEFT IT ALL BEHIND** (speed and precision): *Shed the Weight*, *No Wasted Motion*, *The Contract*. Rewards: the title **Hired Killer** and the flashes **Blitz**, **Clash** and **Domain**.
  - **CLOCKED OUT:** *Clock In*, *Structural Weak Point*, *Overtime*. Rewards: the flashes **Ratio Technique**, **Collapse** and the hardest one, **Four Black Flashes** (four timed impacts, each different), plus the title **Overtime**.
  - **REDACTED:** a secret. There may be some coloured buttons hidden in the lobby…
  - Starter quests: **First Blood**, **Duelist** and **Sparring Partner**.

## Titles
Titles are equippable and earned from quests and achievements (**Centurion**: 100 kills, **Gladiator**: 25 wins, **Unstoppable**: a 10-kill streak; existing players get them on their next join). They show above heads (on a small line above the tier, so it never clashes with it), in profiles, in the lobby and on the leaderboards.
- **Dynamic titles:** **Champion / Contender / Challenger** (Elo #1/#2/#3) and **Veteran** (most playtime).
- They update automatically about every 10 s. Ties use the same order as the leaderboard, and a title is lost together with the position.

## Victory Flashes (purely cosmetic)
- **Trigger:** after a legit kill in FFA or Duels, press **SNEAK within 2 s**.
- **Why not B?** The stable API only reports Jump and Sneak, so a specific controller button can't be read. Sneak is the honest stand-in.
- **What it does:** a short camera cinematic (2.5–4 s) plays for the **killer and the victim**. Nearby players see the particles and hear the sounds without losing their camera.
- **Fairness:** both players are untouchable and can't attack while it plays, so it is never an advantage. Only one flash runs per arena at a time, and repeat triggers are ignored.
- **Safety:** movement, camera and items are always restored, including on death, disconnect and a server restart mid-flash.
- **8 flashes:** Spark (free), Blitz, Clash, Domain, Ratio Technique, Collapse, Four Black Flashes and **OOH A BUTTON** (comedic and non-graphic: a no-no gesture, then confetti).
- **Previews** play in the lobby.

## Honest limits
- **Nothing in V2.4 has been tested in-game or with real players.** Everything was checked in Node with simulated APIs: **204 automated tests** (38 new), typecheck against the official 2.6.0 typings, and the validator. Please try it on a copy of your world first.
- **Victory Flash limitations:**
  - Actors are moved by teleports. There are no custom animations, and the victim's skin can't be copied by scripts.
  - Victims who turned flashes off, left, or practice bots are replaced by a plain mannequin.
- **The quest tracker's top-right position** comes from a resource-pack UI override. JSON UI is not an official API and is being phased out, so on some clients it may appear as a normal title instead. It still works there and is still hideable.
- **The drag-and-drop editor** shows potions as plain potion items; the real kit potions are given in-game.
- **Export is still a code, not a file** (unchanged from V2.3).

Full details: [CHANGELOG.md](https://github.com/smadh7/Minecraft-Education-TierPVP-Mod-Beta/blob/v2.4.0/docs/CHANGELOG.md) · [MIGRATION.md](https://github.com/smadh7/Minecraft-Education-TierPVP-Mod-Beta/blob/v2.4.0/docs/MIGRATION.md)
