# Tier PvP v2.4.1 "Polish from real multiplayer testing"

**Install:** download **`TierPVP-v2.4.1.mcaddon`** and double-click it. Minecraft Education imports both packs. Then open your existing world.
- The separate `TierPVP_BP` / `TierPVP_RP` `.mcpack` files, `CHANGELOG.md` and `MIGRATION.md` are attached too.
- No Node, no unzipping, no experiments. Stable Script API only (`@minecraft/server` 2.6.0, `server-ui` 2.0.0).

**Your data is safe.** The first start writes a **`pre_v2_4_1` backup** of every profile, then only **adds** the new fields (Spear variant, companions). Elo, tiers, kills, playtime, Mace variants and layouts, quests and flashes are untouched, and the migration is idempotent. Older releases (v1.0.0 to v2.4.0) are still available unchanged.

The **Mace kit** and **water/lava bucket placement and reset**, both confirmed working in real testing, were left alone.

## Titles
- **ADMIN** is now a normal title in the Titles menu for admins only: equip, unequip or switch it. Nobody else can see, unlock, import or fake it, and admin permissions don't depend on it.
- **No more automatic suffixes:** `[TIER] Name` with your title on a second line, or `[ADMIN] [TIER] Name` when ADMIN is equipped.
- **FORMER GOD** (new, permanent): reach the Elo Top 3 once (with 10+ games and 5+ players on the board) and keep it forever. The live #1, #2 and #3 titles still disappear when you lose the spot.
- **Veteran** is now a clear achievement: 10 hours of total playtime.

## Kit editor
- **Reliable main editor:** book → Kit Layouts → kit → item → slot → **Confirm**. It swaps automatically and saves instantly.
- **Drag & drop** is still there as an option. It saves after every change and tracks each item, so nothing can be lost or duplicated.
- **Separate layouts for each variant:** Mace PERMA ELY / FIREWORKS / NO ELY and Spear PERMA ELY / FIREWORKS / NO ELY. RESTORE DEFAULTS works per variant.

## Spear variants (new)
- **PERMA ELY:** an elytra with no limit.
- **FIREWORKS:** an elytra and 64 rockets, about 25 s of gliding. A legit kill restores it.
- **NO ELY:** the classic Spear kit, and the default.

You pick the variant when choosing Spear and can change it in the book (Kit Variants). It's saved and comes back after every death and refill. Spear keeps its own weapons and enchantments and never gets the mace.

## Victory Flashes
- **"VICTORY FLASH AVAILABLE / SNEAK TO ACTIVATE"** appears at the **bottom of the screen** with a countdown. You now have **3 seconds**. The trigger is still **Sneak** (the B button is not supported).
- **The killer now moves** in every flash: dashes, glides, hops and poses. They are put back exactly where they stood afterwards.
- **The victim reacts:** steps back, dodges, staggers, gets knocked away or launched, spins and vanishes.
- **New effects for all 8 flashes:** coloured particles, impacts, trails and sounds. Each flash is different, and the particle count is capped so there's no lag.
- **OOH A BUTTON:** the killer walks over and presses it, the victim panics, then a big **multi-colour confetti** explosion goes off in every direction.
- **Fix:** a player who disconnected while being the victim of a flash could not be hit after rejoining until the world restarted.

## Events
- **Cosmic transformation:** energy gathers, you **rise** into the air while turning, power builds up, then a final burst. You get control back right after, as before.
- **Supernova black hole:** a dark sphere, two rotating purple rings and an inward spiral that grows, pulses and collapses. It is now also shown when the Supernova misses and flies out of the arena (visual only there). Damage, pull and range are **unchanged**.

## Cosmetics (new book page)
**Titles**, **Victory Flashes** and **Companions** are on one page, showing what you have equipped, what's unlocked and what is locked (with the requirement).
- **TOJI WORM:** an original little worm that follows you around the lobby, the reward for finishing *THE ONE WHO LEFT IT ALL BEHIND* (players who already finished it get it on join). Cosmetic only, lobby and AFK garden only.

## Honest notes
- **Not tested in Minecraft yet:** this release is checked only by the typecheck, the validator and 237 automated tests with simulated APIs. Please report anything that looks wrong in game.
- The bottom prompt and the quest tracker use a resource-pack UI override. If a client ignores it, the prompt appears as a normal title, and a short action-bar line is shown as well.
- Flash and Cosmic movement is done with staged teleports (there are no custom player animations in the stable API). TOJI WORM is moved by script (no AI), and only in the lobby.
