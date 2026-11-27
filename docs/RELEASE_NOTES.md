# Tier PvP v2.2.1 "Trapper lava fix"

**Install:** download **`TierPVP-v2.2.1.mcaddon`** and double-click it. Minecraft Education imports both packs. Then open your existing world.
- The separate `TierPVP_BP` / `TierPVP_RP` `.mcpack` files, `CHANGELOG.md` and `MIGRATION.md` are attached too.
- No Node, no unzipping, no experiments. Stable Script API only (`@minecraft/server` 2.6.0, `server-ui` 2.0.0).

**Your data is safe.** Nothing is reset and nothing in storage changes: no new backup, no profile changes, no lobby or arena rebuild. Coming from v2.1.0 or older, everything from v2.2.0 (including the `pre_v2_2` backup) still applies.

## Fixed: a Trapper's lava stayed in the arena after they died
- **Exact bucket tracking.** The cell that *really* became lava / water / powder snow is journaled, not a guess. Before, on some plants, waterloggable blocks or faces the guess was wrong: that lava survived the Trapper's death, and in FFA the sweeper could even remove a living Trapper's lava.
- **Immediate cleanup in every mode: FFA, Duels and Practice.** When a Trapper dies, disconnects, combat-logs, forfeits, uses `/spawn`, leaves or switches FFA arena, their lava (source *and* flowing lava), water and powder snow are removed at once.
- **Other Trappers are safe.** A *living* Trapper's lava, its flow, their water and their blocks stay until their own life ends. The map's own water (ponds) is never touched.
- **Practice:** the Trapper's area is also repaired between rounds, not only when you leave.
- If the area isn't loaded, the cleanup is saved in the world and runs as soon as it is (also after a restart).

## Tested
- 114 automated tests (22 new). The new ones drive the real Trapper code against a simulated world: every mode × every exit, the original bug, two Trappers next to each other, a shared cell, the map's pond and unloaded chunks.
- Not yet tested in-game with real players. Please report anything odd.

Full details: [CHANGELOG.md](https://github.com/smadh7/Minecraft-Education-TierPVP-Mod-Beta/blob/v2.2.1/docs/CHANGELOG.md) · [MIGRATION.md](https://github.com/smadh7/Minecraft-Education-TierPVP-Mod-Beta/blob/v2.2.1/docs/MIGRATION.md)
