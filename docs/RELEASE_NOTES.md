# Tier PvP v2.12.0 "Staff, Custom Kits and the Death Note"

**Install:** download **`TierPVP-v2.12.0.mcaddon`** and double-click it, then open your existing world. The pack UUIDs are the same as before.
- **Install BOTH packs** (the resource pack holds the new flash art, the cape and the Death Note icon).
- **No data migration and nothing is reset.** Every stat, unlock, setting, vow, pact, staff record and Ice Boat time is kept. The Ice Boat islands rebuild once in the background (rounded turns; records kept).
- Stable Script API only (`@minecraft/server` 2.6.0, `server-ui` 2.0.0).

## New
- **Staff roles:** `/dev add NAME` (choose DEV or MODERATOR), `/dev add NAME mod`, `/dev role`, `/dev remove`, `/dev list`.
  - DEV: build and dev tools.
  - MODERATOR: the `/mod` panel (recover stuck players, staff list, build).
  - Both can propose kits. **Neither gets admin powers.**
- **Custom Kits:**
  - staff design kits in `/kitlab` (armour, items, enchantments, amounts, abilities, notes), with strict validation;
  - the ADMIN inbox reviews, edits, approves + publishes, denies with feedback, disables or removes;
  - published kits appear in FFA under **Custom Kits** (unrated);
  - kit codes export / import, and an import always becomes a new pending proposal.
- **ADMIN Death Note** (`/give @s tierpvp:deathnote`), fictional:
  - pick a player, then damage, then cause, then review and Confirm;
  - 30+ native damage causes plus 5 styled ones (heart, cartoon car, lightning, anvil, confetti);
  - some causes play a short, victim-only, non-graphic scene first;
  - ADMIN only: any other player loses the item, and its deaths are unrated.
- **DEATH NOTE event** (90 s): one random holder gets a one-use note (7 hearts of damage to another player).
  - Every death costs 2 Elo, and the holder's kills earn 0.3× Elo.
  - Normal Elo returns at the end.
- **Spear kit buff:** Protection IV/IV/III/III, Feather Falling IV, Sharpness IV spear and sword.
- **Binding Vow step:** picking the Spear lets you read and accept its pact, use the kit without a vow (optionally "don't ask again"), or go back. Nothing is forced or replaced.
- **Victory Flashes:** a pacing pass on all flashes (TRAIN CHOKE keeps the real train), plus new **JESUS** (LT2, victim-view) and **CAPE AURA**, the **CAPE** cosmetic and the Piccolo spot.

## Fixed
- **Softlocks (root cause):** respawn only teleported you, so a freeze, flash, camera or HUD state from the previous life could survive. Respawn, the watchdog, `/tpvp:recover` and the admin **FULL RECOVERY** now run one complete recovery. Each death is handled exactly once (no double Elo).
- **Combo kit:** quietly toned down (mixed Protection IV/III, 4 enchanted apples, absorption can't make you unkillable).
- **ELO Nuke:** exactly 30 Elo outside the bunker.
- **Ice Boat:** the problem turns on MEDIUM and HARD are rounded using the real track geometry.
- **Save data:** export / import now carries capes and the new vow setting.

Simulation tests only (700+ tests, soak runs from 1 to 20 players). **Not tested in Minecraft Education yet.** See the in-game checklist in [CHANGELOG.md](https://github.com/smadh7/Minecraft-Education-TierPVP-Mod-Beta/blob/v2.12.0/docs/CHANGELOG.md).
