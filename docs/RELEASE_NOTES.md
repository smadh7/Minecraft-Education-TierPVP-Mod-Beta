# Tier PvP v2.9.0 "Stability & Ice Boat"

**Install:** download **`TierPVP-v2.9.0.mcaddon`** and double-click it, then open your existing world.
- Use both packs. The pack UUIDs are the same as before; remove older versions if the world still lists them.
- **Nothing is reset, and there is no data migration.** Profiles, Elo, tiers, stats, layouts, variants, Water Clutch ratings, playtime, roles and backups are untouched.
- Stable Script API only (`@minecraft/server` 2.6.0, `server-ui` 2.0.0). No experiments.
- **Before a show:** open the world once and wait for the admin message **"[Ice Boat] The track is ready."** The track is built once in the background, in about a minute.

## Fixed
- **Duels:** `/spawn`, a forfeit or a softlock recovery during "preparing arena..." no longer puts both players into an untracked duel (they were stuck until the 60 s watchdog).
- **Practice** refuses build mode up front, instead of after reserving a pit.
- **Softlock "Spectator" repair** never gives Survival on the ice track.
- **Audited, with new tests:** Water Clutch settlement and cleanup (no double ratings, scoped cleanup, disconnect, cancel), tier order, offhand layouts, spawn protection, Cosmic, OG NETHERITE and softlocks.

## Faster (no gameplay change)
- **Scoreboard writes:** about 9× fewer (42.7 → 4.7 per second at 20 players).
- **Lobby inventory scans:** 4× fewer.
- **Idle NPC property writes:** none, down from 26 per minute.
- **ELO RAIN particles:** halved.

Details: [docs/PERF.md](https://github.com/smadh7/Minecraft-Education-TierPVP-Mod-Beta/blob/v2.9.0/docs/PERF.md).

## New: Ice Boat Racing
- Talk to the **ICE BOAT RACING** racer next to the lobby spawn, or type **`/iceboat`**.
- **The track:** a frozen circuit on a floating winter island far from every arena, with a blue-ice boost bridge, a mountain tunnel, an underwater glass tube, a hairpin, a chicane, a start/finish arch and a grandstand.
- **The race:** 2-lap time trials with in-order checkpoints, so shortcuts don't count.
- **Times:** personal bests and a top-10 board.
- **Isolated:** no PvP, no kits, no Elo or stats; only lobby → race → lobby.
- Leave with the red dye or `/spawn`. The feather takes you back to the last checkpoint.
- **Admins:** `/admin` → **Ice Boat Racing** (rebuild the track, send racers home). Turn it off with `iceboat.enabled = false` in `config.js`.

## Not tested in Minecraft Education yet
Everything here is checked in Node only: typecheck, the validator, 512 automated tests on a simulated engine, and multi-player soaks with 2–20 players, including all 17 events and Ice Boat.

Please check in game:
- the Ice Boat track build, boat seating and steering, the timing, respawn after a fall, and leaving;
- a `/spawn` during duel preparation;
- that the lobby HUD, podiums and sidebar still update;
- the server TPS with 10+ players.
