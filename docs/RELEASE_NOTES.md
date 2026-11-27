# Tier PvP v2.3.0 "Portable Save Transfers & Minigame Events"

**Install:** download **`TierPVP-v2.3.0.mcaddon`** and double-click it. Minecraft Education imports both packs. Then open your existing world.
- The separate `TierPVP_BP` / `TierPVP_RP` `.mcpack` files, `CHANGELOG.md` and `MIGRATION.md` are attached too.
- No Node, no unzipping, no experiments. Stable Script API only (`@minecraft/server` 2.6.0, `server-ui` 2.0.0).

**Your data is safe.** Nothing is reset or migrated: profiles, kits, maps, leaderboards, the HUD and the v2.2.1 Trapper lava fix are unchanged. The only new storage is the event on/off setting (on by default), the import ledger, and a crash-recovery record while an event runs.

## New: `/export` and `/import` (MADHUP only)
Move **all TierPvP data** to a completely separate world: every profile (Elo, per-kit Elo, tiers, kills, deaths, wins, streaks, practice stats), playtime and the server settings, with a format version, export date and checksum.

**There is no downloadable file, and that is honest:** the stable Script API on Education 26.32 cannot read or write files. So `/export` turns the data into a compressed, checksummed **code**, delivered your choice of way:
- **Book & Quills** (best): about 4 books for 500 players. Put them in a chest and use a **Structure Block → Export** to get a real `.mcstructure` file you can carry to the other world (Structure Block export depends on your device and was not tested by us).
- **Copy boxes:** 100-character parts (the game's text box limit), paste them in any order, over several sessions.
- **Content log** (Creator settings) as a text file.

`/import` reads books or paper in your inventory or a chest within 6 blocks, or pasted parts:
- It rejects damaged parts or profiles, checksum errors, and exports from a newer TierPvP version.
- It shows a **preview** (new / filled / same / conflict per player) and asks for **confirmation**.
- It makes a **backup** first, and the import can be **undone**.
- It **never silently overwrites**: players who played in both worlds keep their local data unless you pick *replace* or *higher Elo wins*.
- It is **repeat-safe**: importing the same export twice changes nothing, and playtime is never added twice.
- Players the destination world has never seen are restored and linked by name when they first join.
- Map config is never touched. Server settings are only imported if you tick the box.

## New: FFA minigame events (every 5–10 minutes)
They are announced with a short warning, run one at a time in the busiest FFA arena, and **never in Duels or Practice**. Toggle, force or stop them with **`/event`** or *Admin panel → Events*.
- **NUKE:** reach the bunker within 10 s or be eliminated. The last damager gets 0.3× Elo.
- **ELO NUKE:** a bigger bunker. Anyone caught outside loses 50–100 Elo, never below 0.
- **MURDERER:** Strength V for 20 s. Their kills give 0.4×.
- **SNIPER:** a one-shot bow that breaks raised shields, plus Jump Boost V, for 30 s. Their kills give 0.35×.
- **FLOOR IS LAVA:** 5 wind charges each. The lava rises one block every 2.5 s and deals 2 hearts per second, then drains completely. Living Trappers' lava is kept.
- **WARDEN "BOBBY":** 20 s at the arena centre. The killing blow gets +30 Elo, once.
- **BOUNTY:** a $ mark over one player. Hitting them steals it, and the holder at the end gets +20 Elo, once.
- **COSMIC TRANSFORMATION:** a cutscene, then 20 s of an original violet star-armour look with four powers: Mass Sink, Orbital Sword, God Counter and Supernova (a black hole that only pulls players in that arena).
  - The Cosmic player gets +2 for finishing and no kill Elo during it.
  - The killstealer gets 0.3× plus Slowness II, and the top damage dealer gets 0.6×.
  - Their inventory, armour and effects are given back afterwards.

**Fairness:**
- Event items are marked and locked, and removed at the end, on death, leaving, logging out, respawning and after a restart.
- A kit refill after a kill gives the Sniper's bow and the Murderer's power back.
- Each reward is paid at most once.
- Bunkers, lava, mobs and projectiles are cleaned up, also after a crash or restart.

## Tested
- **166 automated tests** (52 new), plus typecheck and the validator:
  - The full export → import → repeat → first-join path runs through the real code on a simulated world.
  - Also covered: corrupt data, every bunker orientation (sealed except the door and always reachable), every Elo rule and the Elo floor.
- **Nothing in V2.3 has been tested in-game or with real players yet.** Automated tests are not multiplayer testing. Please try it on a copy of your world first and report anything odd. See *Limitations* in the README.

Full details: [CHANGELOG.md](https://github.com/smadh7/Minecraft-Education-TierPVP-Mod-Beta/blob/v2.3.0/docs/CHANGELOG.md) · [MIGRATION.md](https://github.com/smadh7/Minecraft-Education-TierPVP-Mod-Beta/blob/v2.3.0/docs/MIGRATION.md)
