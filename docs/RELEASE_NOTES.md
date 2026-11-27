# Tier PvP v2.2.0 "Playtest Feedback & Improvements"

**Install:** download **`TierPVP-v2.2.0.mcaddon`** and double-click it. Minecraft Education imports both packs. Then open your existing world.
- The separate `TierPVP_BP` / `TierPVP_RP` `.mcpack` files are attached too. Keep the resource pack on: it moves the stats bar to the top.
- `CHANGELOG.md` and `MIGRATION.md` are attached as well.
- No Node, no unzipping, no experiments. Stable Script API only (`@minecraft/server` 2.6.0, `server-ui` 2.0.0), no `graphics.pbr`.

**Your data is safe.** Nothing is reset. Elo, per-kit ratings, K/D, W/L, streaks, tiers, placement, practice record and playtime all carry over.
- A full backup (`pre_v2_2`) is saved inside the world before anything changes.
- The only profile change is a new "stats bar on" setting. It is added, never overwritten.
- The lobby is updated **in place**: only the boards and the podium change, with no full rebuild. Arenas are not rebuilt.
- Details: [MIGRATION.md](https://github.com/smadh7/Minecraft-Education-TierPVP-Mod-Beta/blob/v2.2.0/docs/MIGRATION.md).

## Highlights
- **Admin Elo editing, offline too (MADHUP only).** Use */admin → Edit Elo* or a player's page:
  - search a username;
  - choose overall or one kit's Elo;
  - set an exact value, or add / subtract an amount.
  - Input is validated (0–5000). A confirmation shows *before → after* and the tier change, and leaderboards update instantly.
  - Commands: `/setelo`, the new `/addelo` and `/resetstats` now work for offline players and confirm first.
- **Podium mannequins.** The current top 3 stand on the #1/#2/#3 podium:
  - Steve/Alex skin, gold / iron / copper armour;
  - live names and Elo;
  - click one to see that player's profile.
- **Readable leaderboards.** Every board was lowered to eye level (lowest line about 2.5 blocks up instead of 9–14) and moved closer to its backdrop. The backdrops were lowered too.
- **Stats bar at the top** of the screen, away from the sword's *Duels (use)* label and the hotbar.
  - It hides while menus are open.
  - Turn it on/off with the **spyglass** (slot 7), `/hud` or *Help & Settings*. Your choice is remembered.
- **Trapper lava-bucket bug fixed.** Lobby and AFK inventories may only hold lobby items. Kit items are removed after every death, `/spawn`, forfeit, disconnect, combat log and restart, then re-checked every second.
- **Trapper redstone:** sticky pistons, pistons and observers now work in **FFA** too. Comparators, buttons, target blocks and redstone blocks were added.
  - When a Trapper's life ends, FFA maps are repaired block for block from the map's own build plan. This includes piston-moved blocks and lava/water cobblestone.

Full list: [CHANGELOG.md](https://github.com/smadh7/Minecraft-Education-TierPVP-Mod-Beta/blob/v2.2.0/docs/CHANGELOG.md).

## Testing status (honest)
- **Automated checks pass:** 92 tests, the type check and pack validation. They check:
  - Elo edit search, validation and maths;
  - podium and board positions against the real lobby build;
  - the in-place lobby update (same result as the full V2.2 lobby, block for block);
  - the blueprint repair against the real FFA maps;
  - the lobby inventory guard;
  - the HUD rules;
  - end-to-end data migration.
- **Not verified in-game:** V2.2 has **not** been played in Minecraft Education 26.32. In particular, these depend on live engine behaviour:
  - the stats-bar position (resource-pack UI file);
  - podium mannequin skins and armour;
  - piston / observer traps and the repair afterwards;
  - whether the lava bucket really stays gone.
  Please report anything odd.
- **Multiplayer:** not verified with multiple real Education players.

## Known limitations
- **Stats bar position** uses a resource-pack UI file. The Script API can't place text, and UI files are not an official API, so a client could ignore it. In that case the bar stays in the old spot, but it still pauses during menus and hotbar switches.
- **Hologram text size** can't be changed (name tags have a fixed size), so boards were made readable by moving them.
- **Slime / honey blocks and TNT** are not in the Trapper kit. Piston flying machines can carry blocks across the whole arena, beyond any bounded repair area, and TNT explodes.
- **Podium skins** are the built-in Steve / Alex. Players' real skins can't be read by any stable API.
- FFA repairs need the map's chunks loaded. If nobody is near an FFA map, the repair waits and runs when the map loads again.
