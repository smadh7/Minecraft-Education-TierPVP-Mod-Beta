# Tier PvP v2.8.0 "Vows, Carts & Chaos"

**Install:** download **`TierPVP-v2.8.0.mcaddon`** and double-click it, then open your existing world.
- Use both packs. The pack UUIDs are the same as before; remove older versions if the world still lists them.
- **Nothing is reset.** A `pre_v2_8` backup of every profile and playtime is written before anything changes. As the admin, type **`/datacheck`** to see it.
- The 3 new maps are built automatically on the first start. Nothing else is rebuilt.
- Stable Script API only (`@minecraft/server` 2.6.0, `server-ui` 2.0.0). No experiments.

## Fixed
- **Water Clutch:** the water no longer vanishes, and a good landing is a SUCCESS. The cause was the locked clutch bucket.
- **Offhand** changes in kit layouts are saved and applied (new layout slot 36).
- **Spawn protection** lasts at least **5 s** in FFA, duels, Sumo, Practice and events. There is no damage either way while it lasts.
- **Softlocks:** one owned lock system with expiry times, a watchdog, and an admin Softlock check (`/unstuck [player]`).
- **Tier ladder:** LT5 < … < LT1 < HT5 < … < HT1, plus the new **GT2** (2250) and **GT1** (2500). Nobody moves; only the labels change.
- **NethOP** is rebalanced. The new **OG NETHERITE** event hands out the original kit:
  - no normal Elo or stats; it has its own tally;
  - everyone gets their exact inventory back at the end.
- **Cosmic** rework: 30 hearts and the STARFALL BLADE, with fairer abilities.
- **BUILD** role (Creative only inside construction zones) and **DEV** role.

## New
- **8 events:** RED VS BLUE, WAR, AMERICAN SHENANIGANS, CHAOS, HUSS EM, RED LIGHT GREEN LIGHT, ZOMBIE APOCALYPSE, and the admin-only **ELO RAIN** (choose a 10–500 Elo pool; the top catcher gets the RAINING ELO title).
- **3 maps:** THE SIFT, OCEAN ISLAND and THE END DIMENSION.
- **CART PVP kit:** TNT minecarts on rails, with kill credit to whoever set the cart off. The kit menu is now split into **Main Kits** and **Extra Kits**.
- **Bow damage ×2.5.**
- **Attribute swap:** a visual effect, and **0.5 Elo per valid swap** (with anti-farm limits, at most 15 Elo an hour).
- **Pets:** NANAMI'S CLEAVER, TUNG TUNG TUNG SAHUR, COSMIC SHARD and VOW SPIRIT.
- **Victory Flash overhaul** and the new **TRAIN CHOKE** flash, with framed cutscene cameras.
- **Lobby:**
  - the **BRAINROT** corner;
  - the **TRUMP vs NETANYAHU** corner (temporary paired companions);
  - the **KING OF VOWS** NPC with **Binding Vows**.

Full details: [CHANGELOG.md](https://github.com/smadh7/Minecraft-Education-TierPVP-Mod-Beta/blob/v2.8.0/docs/CHANGELOG.md) · Upgrade notes and known limits: [MIGRATION.md](https://github.com/smadh7/Minecraft-Education-TierPVP-Mod-Beta/blob/v2.8.0/docs/MIGRATION.md)

## Testing: please read
- **Checked:** typecheck, the validator and **485 automated tests**. The tests run the real scripts on a simulated engine, covering:
  - all 17 events back to back, with cleanup;
  - logouts during events;
  - every kit in every mode it allows;
  - upgrades from worlds saved by the real V2.3.0, V2.6.0 and V2.7.0 code.
- **Not tested in Minecraft Education yet.** Simulation is not the game. Please check:
  - pets;
  - bow damage;
  - swap particles;
  - the OG NETHERITE restore;
  - flashes and TRAIN CHOKE;
  - the `/fog` backdrop;
  - CART PVP on rails;
  - the two-step kit menu;
  - the 3 new maps;
  - each new event: team tags, Eagle Dash, CHAOS shuffle, the HUSS blast, RED LIGHT detection, zombies, ELO RAIN pickup.
