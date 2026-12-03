# Performance notes (V2.13.0, V2.12.0, V2.11.0, V2.10.0, V2.9.2 and V2.9.1 addenda, then V2.9.0)

## V2.13.0
- **No extra API traffic.** At 20 players over 120 s of mixed play, V2.12.0 (`git archive v2.12.0`) and V2.13.0 make identical calls per second: getComponent 245.6, getItem 100.5, world.setDynamicProperty 0.7. Both run the same 52 repeating timers. Script time is 0.083 vs 0.078 ms per tick (mock engine, noise).
- **Soaks with events**, 6 simulated minutes at 1 / 2 / 5 / 10 / 15 / 20 players: 0 script errors, 0 invariant violations.
- **TEMP SUBSTITUTE ADMIN:** no timers. One record read when needed, a one-time binding on join.
- **Victory Flash polish:** 33 extra frame images (RP +0.47 MB). The same single title per frame change, no new timers. Title updates per flash went from 14–21 to 15–23 (a gap that is filled exactly costs no update).
- **Quest Elo:** paid inside the existing quest feed and the join check, in the same profile save, with no extra writes.

## V2.12.0
- **No extra API traffic.** At 20 players over 120 s of mixed play, V2.11.0 (`git archive v2.11.0`) and V2.12.0 make identical calls per second: getComponent 245.6, getEquipment 214, getItem 100.5, getAllPlayers 76.6, spawnParticle 10, world.setDynamicProperty 0.7. Script time is 0.073 vs 0.077 ms per tick (mock engine, noise).
- **Soaks with events**, 6 simulated minutes at 1 / 2 / 5 / 10 / 15 / 20 players: 0 script errors, 0 invariant violations.
- **No new repeating timers:**
  - The ADMIN Death Note removes copies held by non-admins through `world.afterEvents.playerInventoryItemChange`, filtered to `tierpvp:deathnote` (`includeItems`), plus one check 40 ticks after a player's first spawn. **No inventory polling.** A 20-tick inventory sweep was tried first and broke the lobby-purge budget (`getItem` ≤ 700 per minute), so it was replaced.
  - Death Note scenes and the DEATH NOTE event use one-shot timeouts and the existing event tick.
  - Custom Kits read their world property only when a menu opens or a kit is given.
  - The softlock recovery runs once per respawn; the watchdog keeps its V2.9 interval.
- Death tracking (`deathtrack.js`) is a small map pruned on every death (at most one entry per player).

## V2.11.0
- **No extra API traffic.** At 20 players over 120 s of mixed play, V2.10.0 (`git archive v2.10.0`) and V2.11.0 make identical calls per second: getComponent 245.6, getEquipment 214, getAllPlayers 76.6, spawnParticle 10, world.setDynamicProperty 0.7. Script time is 0.08 vs 0.077 ms per tick (mock engine, noise).
- **Soaks with events**, 6 simulated minutes at 1 / 2 / 5 / 10 / 15 / 20 players: 0 script errors, 0 invariant violations, 0 softlock recoveries.
- **New repeating work:** only the HEAVY SACRIFICE sampler (every 10 ticks). It returns at once when no pact holder is online, and touches only pact holders fighting with the Spear kit.
- **Flash particles:**
  - at most 10 rubble emitters per COLLAPSE;
  - 2 black-hole layers every 4 ticks;
  - crimson impact once per viewer, FULL only.
- **No per-tick property writes:** Flash Elo dues are kept in memory.

## V2.10.0 (same harness; simulated engine, not Minecraft)

- **No new timer or loop.** Overlay frames are timed steps of the flash that is already playing: about 15–22 `setTitle` calls per viewer per flash, 2 `setHudVisibility` calls and 2 small world-property writes (the HUD journal). Leftover overlays are checked by the existing 100-tick flash housekeeping, which only looks at players who had an overlay.
- **No extra cost outside flashes.** At 20 players over 120 s of mixed play, V2.9.2 and V2.10.0 make identical API calls per second (getComponent 245.6, getAllPlayers 76.6, world.setDynamicProperty 0.7).
- **Soaks with events:** 2 / 10 / 20 players over 10 simulated minutes and 20 players over 20 minutes had 0 script errors and 0 violations. The 20-player run had 2 `join-input` recoveries, the same count V2.9.2 shows with the same seed.
- **Resource pack:** 11 textures (512×288, about 46 KB on disk, at most about 7 MB of GPU memory while visible) and about 18 extra HUD controls that are hidden unless a flash plays.


## V2.9.2 (same harness; simulated engine, not Minecraft)

- **No change in API call volume.** At 20 players over 120 s of mixed play, V2.9.1 (`git archive v2.9.1`) and V2.9.2 make identical calls per second (getComponent 245.6, getAllPlayers 76.6, world.setDynamicProperty 0.7). Script ms per tick (0.35 vs 0.26) is within run-to-run noise.
- **No new timers or loops.** The shutdown save is a one-time event. The read retry for an unreadable profile runs only on a lookup, at most once per 40 ticks for that player. The safe reads of roles, Ice Boat boards and OG totals replace existing reads one for one and are cached as before.
- **Soaks with events, 20 simulated minutes each:** 1 / 2 / 5 / 10 / 15 / 20 players had 0 script errors and 0 invariant violations. The single 20-player `join-input` softlock recovery is the same pre-existing case as on V2.9.0 and V2.9.1.
- **The expensive systems are unchanged:** the per-tick combat loop (`combat.js`, left untouched before the show), the softlock watchdog and the companion loop (both scale with players), CHAOS phases with particle-heavy events, and the one-time map builds.


## V2.9.1 (same harness and method as below; simulated engine, not Minecraft)

- **No regression in API call volume.** At 20 players over 120 s of mixed play, V2.9.0 (`git archive v2.9.0`) and V2.9.1 make the same calls per second: getComponent 245.6, getEquipment 214, getItem 100.5, hasTag 72.8, spawnParticle 10. getAllPlayers is 75.8 → 76.6. Script ms per tick is within run-to-run noise (V2.9.0 0.076–0.124, V2.9.1 0.09–0.157 across runs).
- **CHAOS** adds no timer: the orchestrator runs inside the existing 2-tick event loop. Because it now runs real events, it costs what the events in the current phase cost.
  - The heaviest phase is the one with ELO RAIN (10 players, first 120 s): spawnParticle 19.1/s and getDimension 27.4/s, against 17.4/s and 25.5/s for ELO RAIN alone. Averaged over the whole run, spawnParticle is 6.9/s.
  - Clashing events never overlap, so no two particle-heavy events share a phase.
- **CHAOS lava** places at most 4 layer fills, then drains one layer per second (4 fills). The normal event places 7 fills and drains once.
- **Maps:** THE SIFT (about 8,600 FFA and 3,800 duel operations) and the larger Ocean Island (about 1,400 FFA operations) are built once in batches through the build queue. The ocean liquid sweep never iterates below the arena floor, so the sea is never scanned or deleted.
- **Ice Boat:** EASY and HARD are built one after another (one ticking area at a time). Racing costs are unchanged.
- **Shrine:** a one-time in-place patch of one corner box, with no entities and no particle emitters.
- **Soaks with events, 30 simulated minutes each:** 1 / 2 / 5 / 10 / 15 / 20 players had 0 script errors and 0 invariant violations. The one softlock recovery at 20 players (`join-input`, after a rejoin while frozen) happens identically on V2.9.0 with the same seed.


## V2.9.0

**How this was measured.** The complete add-on (`main.js` and every module) runs in Node against a simulated engine (`tests/harness/engine.mjs` with entity simulation), driven by scripted players:

- `node tools/profile.mjs <players> <seconds> mixed|ffa|lobby|event:<kind> [scriptsDir] [--sites]`: API call counts and script time per timer.
- `node tools/soak.mjs <players> <minutes> <seed> [scriptsDir] [--events]`: chaos soak with invariant checks.

V2.8.0 (`git archive v2.8.0`) and V2.9.0 were measured with the same harness, seeds and scenarios.

**What this can and can't tell you:**
- **API call counts are reliable.** Every scoreboard write, slot read, property write, entity query and spawn is counted exactly.
- **Script milliseconds are only relative.** They come from Node with mock objects; real Bedrock API calls cost far more than the mocks. Small ms differences (±30 %) between runs are noise.
- **Not measurable here:** rendering (particles on screen), block updates and lighting, network traffic to clients, chunk loading, and entity AI/physics. Those need an in-game check: watch the server TPS or the frame rate with 10+ players, before and after.

## Biggest drains found (V2.8.0)

Ranked by API traffic and script time at 20 players.

| # | Where | What | Kind | Severity |
|---|---|---|---|---|
| 1 | `data.js` scoreboard sync + `lobby.js` health line | Every objective rewritten for every player every second, changed or not: **42.7 setScore/s** at 20 players | network + script | **High** (each write is a packet to every client) |
| 2 | `lobby.js` 1 s loop: fight-item purge | 41 slot reads per lobby player **every second**: **2160 getItem per minute** for 1 player, 360/s at 20 | script | **High** |
| 3 | `events28.js` ELO RAIN | **138.8 particles/s** while running | rendering + network | **Medium** (one event, admin-only) |
| 4 | `lobby.js` refreshNpcs | `tpvp:action` written to every NPC on every refresh: **26 entity property writes per minute** with no change | script + save size | Medium |
| 5 | `lobby.js` podiums + sidebar | Podium names and the sidebar rebuilt and resent when nothing changed | network | Medium |
| 6 | `combat.js:444` (per tick) | Held-item and attribute-swap observation, 0.39 ms/run worst case at 20 players | script | Moderate; left alone (it drives combat logic, so changing it is risky) |
| 7 | `softlock.js` watchdog (1 s), `companion.js:153` (2 ticks), `main.js:205` | Per-player scans | script | Low to moderate; left alone |

## What changed (no gameplay change)

1. **Scoreboard cache** (`setScoreCached` / `forgetScores`): a value is only sent when it differs from the last value sent. Rejoins and objective resets clear the cache.
2. **Lobby health line** uses the same cache.
3. **Podiums** are only rewritten when their name or skin changes.
4. **Sidebar** is skipped when its content signature is unchanged.
5. **ELO RAIN** uses half the particles per drop (the drops look the same, just less dense).
6. **NPC action property** is only written when it differs.
7. **Lobby fight-item purge** is throttled:
   - every second for the first 15 s after arriving in the lobby or the AFK garden (when a late hand-back can happen);
   - then every 4 s, staggered per player.
   - The delayed checks at 3, 20 and 60 ticks after `sendToLobby` are unchanged.

## Results (simulated engine, 60 s mixed play)

| Metric | V2.8.0 | V2.9.0 |
|---|---|---|
| setScore, 1 player, 30 s | 64 | 7 |
| setScore per second, 1 / 5 / 10 / 20 players | 2.1 / 10.7 / 21.3 / 42.7 | 0.2 / 1.2 / 2.3 / 4.7 |
| purge getItem, 1 lobby player, per minute | 2160 | 540 |
| getItem per second, 20 players (`--sites`) | 360 | 111 |
| NPC setDynamicProperty per minute (idle) | 26 | 0 |
| ELO RAIN particles per second | 138.8 | ~69 |
| script ms/tick, 20 players `--sites` | 1.083 | 0.889 |
| Lava bucket left in a lobby inventory: removed after (early / after 15 s / after a return) | 20 / 20 / 15 ticks | 20 / 60 / 20 ticks |

The last row is the one trade-off: after 15 s in the lobby, a stray fight item can stay up to 3 s longer (it is still locked out of use by the lobby rules).

**Ice Boat cost when nobody races:**
- the 2-tick loop returns at once: 0.000 ms/run;
- the 1 s loop is about 0.005 ms/run at 20 players;
- no entity queries.

While racing, each racer adds one position sample every 2 ticks and an action-bar update every 10 ticks. Stray boats are swept every 5 s only while someone races.

## Soaks (0 script errors, 0 invariant violations)

- 15 players × 10 min with all 17 events
- 20 players × 12 min
- 5 players × 8 min
- the `npm test` soaks: 2 / 5 / 10 / 15 / 20 players

The soaks include random Ice Boat joins and leaves, plus deaths, `/spawn`, disconnects and rejoins while racing.

## Remaining concerns

- `combat.js:444` runs every tick for every non-lobby player. It is the largest per-tick script cost; it was left unchanged on purpose before the show.
- The softlock watchdog and the companion follow loop scale with player count. Both are cheap per player, but they are not throttled further.
- Particle-heavy cosmetics (flashes, trails, events) are rendering cost that the harness can't measure.
- The Ice Boat track build is a one-time background job: 8 sections, about 13,600 fills and 185,000 blocks. It runs after the normal world setup is idle; let it finish before players arrive (the admins get "The track is ready").
