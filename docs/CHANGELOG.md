# Changelog

## v2.13.1 "Elytra Fix"

A focused bug fix on top of V2.13.0. **No data migration** (`dataVersion` stays 28) and no player data, setting, layout, armour, Elo or feature changes. Stable Script API only.

### Fixed: kit elytra late / not equipping until the player ate or moved an item
**Symptom:** after joining FFA, a duel or practice with an elytra kit, the elytra sometimes appeared late. Sometimes it could not be put on until the player ate, changed hotbar slot or moved an item.

**Which kits:** only the **Mace** and **Spear** kits have elytras, in their PERMA ELY and FIREWORKS variants. NO ELY and every other kit have none, and Custom Kits forbid elytras. The elytra sits in the hotbar (Mace slot 4, Spear slot 7, or the player's own layout slot) and is put on by *using* it, which swaps it with the diamond chestplate.

**Cause (from the code; the real client could not be tested):**
- The elytra was written in the same tick as the whole kit hand-out:
  - the script inventory wipe (`clearAll` plus every armour slot) and the `/clear @s` command;
  - the Adventure → Survival switch when coming from the lobby;
  - about 20 slot writes mixed with `/replaceitem` potion commands, and a new chestplate;
  - when joining FFA or a duel, a long teleport right after.
- On the server the elytra was always in its slot at once; every simulated test showed it. No other code moves, removes or replaces the elytra (checked: kit rules, layouts, the lobby purge, the cosmetic cape, events, protection, item-use handlers).
- The reported fixes (eating, switching slot, moving an item) are exactly the actions that make the client resync its inventory. So the client was not getting or applying that slot change in the hand-out tick.
- The elytra is the one kit item that is useless until the client agrees on **two** slots: the hotbar slot and the chest it swaps with. That is why it was the item people noticed.

**Fix (`kitapply.js` only):**
- The kit is still given in full at once, except the elytra. The elytra is built at the same moment (same name, lore and durability) and written **one tick later (50 ms)** as its own inventory change, after the wipe, the game-mode switch and the teleport.
- In that same tick the kit chestplate is written once more (the identical stack), so both halves of the swap reach the client together.
- **One call per hand-out:** no repeating timer, no per-tick refresh, no commands.

**Safety:**
- **Cancelled** when anything wiped or re-gave the inventory in between (a per-player hand-out token bumped by every reset), the player left or is dying, or the mode or kit changed.
- **Never a duplicate:** skipped when the player already carries or wears an elytra.
- **Never overwrites an item:** the kit slot only when it is empty, otherwise the first free slot. A full inventory gets nothing (logged).
- **Unchanged:** kit layouts (including the player's own layout slot), armour, the offhand, kill refills, the FIREWORKS / PERMA durability rules, inventory saving, the layout editor, Elo.

**Covers:** kit selection (FFA, duels and every duel round, practice), kill refills, death and respawn, kit switching, rejoining, and events that give a kit back.

**Tests:** new file `v2131-elytra` with 7 tests:
- every elytra kit × variant × mode (12 cases): one elytra in its slot after the tick, nothing else changed, the chestplate re-sent;
- death and respawn cancel it;
- switching kits inside the tick;
- rejoin;
- no duplicate, no overwrite, full inventory;
- a moved layout slot and normal moves afterwards;
- a source check (one `system.run`, no loop, no command).

These are **simulated** tests; they prove the server-side logic, not what the Minecraft client shows.

**In-game check (Education 26.32 / 26.33), please:**
1. From the lobby, join Mace FFA (PERMA ELY): the elytra is in slot 4 right away, and using it swaps it with the chestplate.
2. Repeat with Mace FIREWORKS, Spear PERMA ELY and Spear FIREWORKS (slot 7), in a duel and in practice.
3. Get a kill while wearing the elytra (refill), die and rejoin FFA, switch kit, leave and rejoin the world. Each time there is exactly one elytra, it can be used without eating or moving anything, and nothing else is missing.

## v2.13.0 "Temp Substitute Admin, Quest Elo & Victory Flash Polish"

Built for Minecraft Education 26.32 (also 26.33). Stable Script API only (`@minecraft/server` 2.6.0, `server-ui` 2.0.0). **No data migration**: `dataVersion` stays 28, and new fields are only written when used. Every stat, Elo, tier, quest, title, vow, cosmetic, role, setting and record is kept.

### 1. TEMP SUBSTITUTE ADMIN (CHIANG_O): a limited recovery role
CHIANG_O gets the title **TEMP SUBSTITUTE ADMIN**. It is **not** an admin role.

**He can (and only this):**
- recover stuck, frozen or softlocked players: input, camera, HUD, a broken match state, or a death that never respawned. This uses the same central recovery as the ADMIN and never changes Elo or stats.
- send a player safely to the lobby (the duel ends without a winner, no Elo change);
- rebuild the world with the existing safe reset (rebuild the lobby and every arena; players are sent home first; player data is never touched);
- use the troubleshooting tools: the softlock check and diagnosis, the recovery log, `/tpvp:unstuck`, `/tpvp:recover <player>`.

All of this is in **`/tsa`** (or `/tpvp:tsa`).

**He cannot:** reset, edit or set Elo (`/setelo`, `/addelo`, `/resetstats`, Edit Elo, Set tier, Reset stats), import / export / restore data, manage ADMIN / DEV / MOD / BUILD roles, manage kits or approve Custom Kits, use or get the ADMIN Death Note, change server settings or game modes, run events, open `/admin`, or change his own role.

**How it is enforced:**
- The ADMIN checks (`admin.canAdmin`, `roles.isAdminPlayer`) are unchanged and never include this role, so every existing ADMIN handler keeps refusing him.
- His three actions check `mayTsa(player, action)` **inside the handler** (also after every form and at the rebuild confirmation), not only by hiding buttons.

**Identity:**
- The role is stored in the world (`tpvp:tsa`) and tied to the player's **world id**, not just the name. At the first start it binds to CHIANG_O's existing profile, or to CHIANG_O's first join if he has none.
- After that, another player using the name `CHIANG_O` gets nothing.
- The role survives deaths, rejoins and restarts.
- A damaged record is backed up and never overwritten; the role stays off until it is fixed.

**ADMIN control:** `/admin` > **TEMP SUBSTITUTE ADMIN**: revoke, re-enable, re-bind (the next join with the name binds), or give it to another player. The ADMIN's own permissions are unchanged.

**Display:** the role title in the Titles menu (only for the bound player), `/dev list`, the moderator staff list, the `/admin` entry, the `/tsa` panel and a join notice.

### 2. Quests reward Elo
**Audit:**
- 25 quests, all **one-time**. There are no daily, weekly or repeatable quests in the code, so none were invented.
- The reward ledger is ready for repeat cycles (one reward per cycle key, `id@cycle`), and this is tested with a synthetic repeatable quest.

**Reward values (one-time, Elo added to your overall rating):**

| Quest | Elo | Quest | Elo | Quest | Elo |
|---|---|---|---|---|---|
| First Blood | 5 | Clock In (nanami_1) | 10 | Kit Explorer | 10 |
| Duelist | 5 | Structural Weak Point (nanami_2) | 15 | Sharpshooter | 10 |
| Sparring Partner | 3 | Overtime (nanami_3) | 25 | Flawless Victory | 15 |
| Shed the Weight (toji_1) | 10 | Express Line | 20 | CAPED AURA | 2 |
| No Wasted Motion (toji_2) | 15 | Warm Up | 5 | Free Runner | 3 |
| The Contract (toji_3) | 25 | Streak Starter | 5 | Splashdown | 5 |
| New Blood | 5 | Comeback | 15 | Sky Walker | 10 |
| Boss Hunter | 5 | Rampage | 20 | Legend of the Arena | 40 |
| BUTTON LOVER (secret) | 3 | | | | |

**Total for all 25: 286 Elo**, earned over hundreds of rated fights.

**Reasoning:**
- An even FFA kill is worth about 11 Elo (K 32 × 0.7) and an even duel win about 19.
- **No quest pays more than half of the Elo that the PvP it requires already gives**, so quests are never a faster way to gain Elo than playing. A test enforces this rule for every quest.
- Difficulty caps: easy ≤ 5, medium ≤ 10, hard ≤ 20, legendary 40.
- Comeback (3 kills) and Flawless (2 duel wins) are hard but short, so they pay 15.
- Non-PvP quests (practice, parkour, AFK, buttons, Water Clutch) pay 2–10 because they need no rated play.

**Duplicate prevention:**
- The reward is earned with the quest's **first claim**, in the same profile write as `claimed`, so a reward and its record can never be saved apart.
  - If the world stops before that save, both are lost and the quest completes (and pays) once later.
  - If it stops after the save, it is paid and recorded, and nothing pays again.
- Each reward has a ledger key (`quests.elo`). A key that was already paid is never paid again: not by repeated events, re-completion, menus, `repairRewards`, rejoining, dying or restarting.
- **No free Elo on update:** quests completed before V2.13 are already claimed, so they pay nothing (the quest book shows "completed before quest Elo existed").
- Imports and reward repairs never pay Elo.

**Placement:** during placement your Elo is frozen, so the reward waits in `quests.eloDue` and is paid once you are placed.

**Leaderboards and tiers:** after a payment the name tag, Elo toast ("quest reward"), tier change, leaderboards and peak are updated.

**Display:** the quest book list and detail page (with received / waiting / once), `/quest` list, and the "QUEST COMPLETE … +N Elo" message.

**Export / import:**
- Both ledgers are carried, but only for claimed quests and only with sane amounts.
- A merge keeps every paid key from either side, so nothing is paid twice.

### Victory Flash polish (after the first V2.13.0 upload; same version, assets replaced)
**What a "frame" is here:** Minecraft can't play video. A Victory Flash is the real 3D scene (camera, actors, particles, the real TRAIN) with full-screen pre-rendered resource-pack images cut in through the title HUD. "More frames" therefore means more pre-rendered images and a tighter storyboard. The 3D scene itself is unchanged.
- **In-between frames: 33 new, 117 frame images in total** (previously 84).
  - Each sits in a short gap between two key frames of the same flash. The silhouettes start where the previous key frame left them, and their pose is **interpolated** toward the next key pose (same palette, rim, size and place), with a short ghost trail for motion.
  - Silhouette continuity: SPARK's dash into the hit; BLITZ's afterimages converging; CLASH's blade draw, eye focus, edge glint, cut and topple; COLLAPSE's plunge; CAPE AURA's leap and landing on the head; the JESUS slipper swing on twos.
  - Effect-only in-betweens: DOMAIN's hairline cracks before the shatter; RATIO's ticks closing on 7:3 and the taut line; BLACK FLASH's fist wind-up with black lightning before strikes 2–4; the dust, smoke, streamer and embers settles after impacts.
- **No more 1-tick flicker:** where a frame ended one tick before the next (SPARK, BLITZ, DOMAIN, TRAIN CHOKE's build-up), the key frame is now held a tick longer instead of flashing back to the world for 1/20 s.
- **Finish cards:** each has a slanted accent slash in that flash's own colours under the title.
- **Unchanged:**
  - every flash length (none got longer), every hit tick, BLACK FLASH's four strikes (13/29/45/61), the TRAIN window (no overlay over the real train);
  - JESUS stays victim-POV only, including its in-betweens;
  - the photosensitivity budget (new frames are dim and never count as flashes; ≤3 flashes/s, measured by the stats fixture);
  - FULL / SOFT / OFF (SOFT shows the in-betweens at 40–50%, OFF shows none), preferences, SKIP grace and skip behaviour, unskippable cutscenes, Flash Elo, and the HUD / camera / input restore after finishing, skipping, death, disconnect or interruption (`flash.js` is untouched).
  - Existing token codes are unchanged; the new frames were appended.
- **Cost:** no new timers and no per-tick loop. Title updates per flash went from 14–21 to 15–23; a gap that is filled exactly costs no extra update. RP textures +0.47 MB (PNG).
- **Not possible with stable APIs** (so not faked): true video-like animation, camera shake (needs `@minecraft/server` 2.9+), reading player skins (the silhouettes are generic), or a motion-blur pass on the real 3D view.

### 3. Save-data and permission safety
- New world property `tpvp:tsa`: written only by the ADMIN or on the one-time binding, with unknown fields kept. A damaged value is backed up (`tpvp:bak:damaged:tpvp:tsa`) and never overwritten.
- New optional profile fields `quests.elo` and `quests.eloDue` are only written when a reward is earned. Existing profiles load unchanged, and unknown fields are kept (tested with a representative V2.12 profile: vows, pact, capes, `vowAsk`, quests and an unknown field).
- Role changes go through the owner-only `manageTsa`. Binding happens once, and a bound record never re-binds by itself.

### Tests and performance
- New file **`v213-tsa-quests`** with 15 tests (13 TSA / quest Elo, 1 flash polish, 1 full export/import round trip):
  - TSA rules and identity (impostor with the same name);
  - every Elo reset / edit route against CHIANG_O: the commands `/setelo`, `/addelo`, `/resetstats`, `/import`, `/export`, `/event`, `/admin`; the handlers `confirmEloEdit`, `confirmReset`, `adminPanel`, `eventsMenu`, `importMenu`, `exportMenu`, called directly even with a scripted confirmation;
  - no roles, kits, Custom Kit approval, Death Note or TSA management;
  - allowed actions (recover, lobby, rebuild prompt), revoke and re-enable;
  - quest reward values and the balance rule;
  - completion, duplicates, old completions, placement, rejoin / restart / interrupted saves, repeat cycles;
  - runtime payment with a tier change and the leaderboard;
  - export / import ledgers.
- **Performance:** at 20 players over 120 s of mixed play, V2.12.0 and V2.13.0 make **identical** API calls per second (getComponent 245.6, getItem 100.5, world.setDynamicProperty 0.7) and run the same 52 repeating timers. The new features add no timers.
- Soak with events, 6 simulated minutes at 1 / 2 / 5 / 10 / 15 / 20 players: 0 script errors, 0 invariant violations.

### Known limitations
- Everything is verified only in the simulated engine. **Nothing here proves real Minecraft behaviour.**
- **Identity binding:** if CHIANG_O has no profile yet, the first player who joins with that exact name is bound. In Education, names come from school accounts. The ADMIN can re-bind at any time.
- If the world owner makes CHIANG_O a **world operator**, Minecraft's own operator rights (and the older operator-only `/setup` and build-mode toggle) apply. That is outside this role, so don't make him an operator.
- Quest Elo is one-time per quest; there are no repeatable quests yet.

### In-game test checklist (Education 26.32 / 26.33, two players + CHIANG_O)
1. CHIANG_O joins and sees the TEMP SUBSTITUTE ADMIN notice. `/tsa` opens. `/admin`, `/setelo`, `/addelo`, `/resetstats`, `/import`, `/event` and `/dev add` all refuse him.
2. Freeze a player (for example during a duel countdown). CHIANG_O: `/tsa` > Recover a player > FULL RECOVERY. The player can move, with camera and HUD normal, and Elo is unchanged.
3. CHIANG_O: `/tsa` > Send a player to the lobby during a duel. The duel ends without a winner and nobody's Elo changes.
4. CHIANG_O: `/tsa` > Rebuild the world > Rebuild. The maps rebuild and every profile is intact.
5. ADMIN: `/admin` > TEMP SUBSTITUTE ADMIN > Revoke. `/tsa` now refuses him; Re-enable restores it. Restart the world: still active.
6. A player completes First Blood: "+5 Elo" in chat, the Elo toast, and the quest book shows "(received)". Kill again: no second reward. Rejoin and restart: no extra Elo.
7. A new player (in placement) completes a quest: the reward shows "waiting" and is paid once after 10 kills.
8. An old player with quests done before V2.13: no Elo appears on join.
9. Export a profile with a paid quest, import it into another world, and complete nothing: no Elo is added.

## v2.12.0 "Staff, Custom Kits and the Death Note"

Built for Minecraft Education 26.32 (also 26.33). Stable Script API only (`@minecraft/server` 2.6.0, `server-ui` 2.0.0). **No data migration**: `dataVersion` stays 28, and new fields are only written when used. Every stat, unlock, setting, vow, pact, staff record and Ice Boat time is kept.

### 1. Softlocks (critical)
- **Root cause:** after a death, V2.11 only teleported the player home. A freeze, flash state, camera override, hidden HUD or stale match reference from the life that just ended could survive the respawn, leaving a player alive but unable to move or play.
- **One central recovery** (`recovery.js` `recoverPlayer`) is now used by the respawn path, the watchdog, the admin tools and `/tpvp:recover`. It releases only TierPvP's own input locks (never a teacher's), clears flash / camera / HUD / stale state, and never touches Elo, stats or progress. A live exclusive cutscene keeps playing.
- **Idempotent deaths** (`deathtrack.js`): each death is handled exactly once (duplicate death events within 100 ticks are ignored), so Elo is never paid twice. A same-tick mutual FFA kill gives each killer their kill once; a duel double KO is a draw.
- **Watchdog:** two new checks, RESPAWN_STUCK (no respawn within 200 ticks) and FLASH_STATE_STUCK, recover automatically and are logged.
- **Admin:** `/admin` > Softlock check > a player > **FULL RECOVERY** (also `/tpvp:recover <player>`) makes the player playable again, not just teleported.

### 2. Victory Flash quality
- A pacing pass gives every flash a clear build-up, impact and conclusion: the anticipation and follow-through frames are held longer, while the hit ticks are unchanged.
- **TRAIN CHOKE** is re-paced from 90 to 112 ticks, with the **real 3D train** unchanged.
- FULL / SOFT / OFF, the photosensitivity limits (≤ 3 onsets per second, flash frames 2–4 ticks, bright pixels ≤ 25 %), HUD restore and the skip rules are unchanged and tested. Cutscenes stay unskippable.
- **JESUS** (new, 100 ticks): plays in the victim's first-person view only. It unlocks at tier LT2 or higher, retroactively for players who already reached it.
- **CAPE AURA** (new, 90 ticks), plus the **CAPE** cosmetic (`tpvp:cape`, kept on death), the **CAPED AURA** and the Piccolo spot. Quests that grant capes say so, and self-tracking quests show **AUTO**.

### 3. Combo kit (silent nerf)
- Armour is now helmet + boots Protection IV and chestplate + leggings Protection III, with **4 Enchanted Golden Apples**.
- **Anti-sustain:** after 3 hits within 10 s that only remove absorption, the next hit reaches real health, leaving the target in the red (never below 1 health from this rule). The kit keeps its identity and its combos.

### 4. Spear kit buff + Binding Vow step on kit choice
- **Spear:**
  - armour: helmet + chest Protection IV, legs + boots Protection III; boots add **Feather Falling IV** (lunges and falls hurt less);
  - Netherite Spear: **Sharpness IV** with Lunge III; Diamond Sword: Sharpness IV.
  - This takes protection from 12 to 14 levels. It stays below the strongest melee kits: DiaSMP and Mace have 16 protection levels, Sharpness V and totems.
- **HEAVY SACRIFICE** now gives legs + boots Protection IV (full Protection IV), a Diamond Spear with Sharpness III, and 2.5× slower hunger.
- **Vow step:** picking a kit that has a kit pact (today only the Spear) opens a page where you can:
  - read the pact's benefits and drawbacks;
  - accept it (only with the Accept button on its page);
  - use the kit without a vow, or use it and **don't ask again** for that kit (re-enable in KING OF VOWS);
  - go **Back** to the kit list.
- Nothing is forced, an active vow or pact is never replaced or stacked, and progress is kept. A future pact with a `kit` gets the step automatically. Export / import keeps the "don't ask" choice.

### 5. Staff roles: DEV and MODERATOR
- `/dev add <player> [dev|mod]`: without a role, the admin picks DEV or MODERATOR in a menu.
- `/dev role <player> <dev|mod>` changes the role. `/dev remove <player>` removes either role, and `/dev list` shows the roles.
- `/admin` > Roles has Developers / Moderators / Builders, with **Change to …** on each entry. One staff role per player.
- **DEV:** DEV panel (diagnostics, utilities), build tools, Custom Kit Lab.
- **MODERATOR:** `/mod` panel with:
  - recover a stuck player (the same central recovery, no Elo);
  - staff list;
  - build tools;
  - Custom Kit Lab.
- **Neither gets ADMIN:** no approving or publishing kits, no Elo or data tools, no roles, no Death Note. Permissions are re-checked on the server after every form.
- Existing DEV and BUILD records load unchanged. Unknown fields in the stored role record are kept on every save.

### 6. Custom Kits
- **Kit Lab** (`/kitlab`, DEV panel, `/mod`, `/admin`) is for DEV, MODERATOR and the ADMIN. You set:
  - name, description, playstyle and balance notes;
  - armour (material, one protection type and level, Unbreaking, Feather Falling);
  - up to 27 item stacks with amounts and enchantments;
  - up to 4 abilities (whitelisted permanent effects).
- **Strict validation:** a whitelist of 34 vanilla items with per-item enchantment caps and exclusive groups, whole-kit caps (e.g. 64 golden apples, 8 enchanted), and netherite armour never enchanted (house rule). Admin items, command / structure blocks, TNT, crystals, lava, elytra, totems and any non-vanilla id are always rejected.
- **ADMIN inbox** (`/admin` > Custom Kits, with a NEW count and a join notice): view the full kit and history, edit, **approve + publish**, **deny with feedback**, disable, enable, remove. Nothing is playable before the ADMIN approves it.
- **Staff edits always return a kit to PENDING:** a denied kit can be fixed and resubmitted, and staff can't change a published kit. ADMIN edits keep the status.
- **Kit codes** (`TPK1-…-checksum`) carry the configuration and schema version only, never a status or creator:
  - importing always creates a **new pending** proposal by the importer;
  - damaged, tampered, oversized, unknown-version or unsafe codes are rejected with a reason;
  - any kit can be exported for backup.
- **Storage:** one world property per kit (`tpvp:ck:<id>`), so there is no shared index to lose. A kit that can't be read is never written over; a damaged one is backed up and skipped. A new kit always gets a new id.
- **Players:** published kits appear under **Custom Kits** in the FFA kit menu. They are **FFA only and unrated**: no Elo or stats, combat logs included. A disabled kit can't be joined but still refills players already using it.

### 7. ADMIN Death Note (`tierpvp:deathnote`)
- A fictional ADMIN tool. Get it with `/give @s tierpvp:deathnote` or `/admin` > Death Note.
- **Book flow:** pick an online player, then a damage amount (or lethal), then a cause, then review and **Confirm** or Cancel. Nothing happens on selection alone.
- **Causes:** every stable-API damage cause except four (selfDestruct, none, charging, entityExplosion), applied with `applyDamage` so armour and resistance rules apply as normal. Five **styled** causes are documented approximations: a real damage type plus harmless effects (Heartbreak Finale, Cartoon Car Impact, Stylised Lightning, Anvil From the Sky, Confetti Cannon).
- **Victim-only scenes** (Heartbreak, Car, Storm): titles, sounds and one slow dark fade, with no camera override and no hidden HUD. Movement is held by the owner-based input registry with a hard expiry and **always released before the damage**. If the target leaves, dies or enters another cutscene, the scene stops and nothing is applied. Nobody else's screen is touched.
- **Targets** must be online, alive and in FFA or practice. Lobby, duels (ranked results can't be forced), Victory Flashes, cutscenes and a target with another entry in progress are excluded. Damage is applied exactly once.
- **Security:** ADMIN only, re-checked after every form and at Confirm. A copy held by DEV, MOD or anyone else is removed as soon as it enters their inventory (event-driven, no polling) or when they try to use it. Commands, kits and kit codes can't grant it.
- Deaths from it are **unrated** (no attacker; no Elo or stats for anyone). Every action is logged to its own key, `tpvp:dnlog`, never the Elo edit log.

### 8. DEATH NOTE event
- **Holder:** one fair random holder in the FFA arena (recent holders go last) gets a **one-use event note**: a plain book with the event lore, with no admin powers.
- **Using it:** pick another player in the arena (never yourself) and confirm. They take 7 hearts of magic damage from the holder, and the note is gone.
- **Elo while it runs (90 s):** the holder's kills earn **0.3×** normal Elo, and **every death in the arena costs exactly 2 Elo**, with or without a killer. Anti-farm still applies (a zeroed repeat kill costs nothing), and placement freezes Elo as usual.
- **Visibility:** everyone sees who holds it (chat announcement with the rules, soul particles above the holder, a countdown action bar with the holder's name).
- **One note per event:** if the holder dies or leaves without using it, the note crumbles and is never handed on.
- Normal Elo returns the moment the event ends. The note is stripped at the end, on arena exit and on rejoin.
- It is in the random rotation and admin-startable, and stands alone (not a CHAOS phase).

### 9. Balance review
- **Changed:** Combo (silent nerf, section 3), Spear (buff, section 4), HEAVY SACRIFICE (adjusted with the buff).
- **Reviewed, unchanged:**
  - Crystal (64 gapples, 11 totems) and Gapple (64 gapples): their identity;
  - Ranger and Cart: specialised projectile / blast protection by design;
  - netherite kits: unenchanted armour by house rule;
  - the 3 vows: cosmetic goals with mild, proportionate drawbacks;
  - ELO Nuke: exactly 30.
- **New systems** can't move Elo unfairly: custom kits are unrated, Death Note deaths are unrated, and the event's rules are capped and end with the event.
- A **balance regression guard** test now pins every kit's armour / weapon enchant levels, golden apples, enchanted apples, totems and pearls, so future changes must be deliberate.

### 10. Other fixes
- **Ice Boat:** rounded problem turns on MEDIUM and HARD from the real track geometry (fillets at the corners, road half-widths 5.5 / 3.5 / 2.5). Gates and checkpoints are unchanged. `trackVersion` 3 rebuilds the islands once in the background; records are kept.
- **ELO Nuke:** outside the bunker costs exactly **30** Elo. No other Elo system changed.
- **Save data:** export / import now copies capes. Every new setting (`vowAsk`) is copied on import and merge. Data audit tests were added.

### Tests and performance
- **700+ tests.** New files:
  - `v212-softlock`, `v212-combo-nuke`, `v212-flash`, `v212-cape`, `v212-iceboat`, `v212-data`;
  - **`v212-spear-roles`** (Spear, vow step, roles, Custom Kits, codes, balance guard);
  - **`v212-deathnote`**;
  - DEATH NOTE event cases in `v28-events`.
- `tools/validate.mjs` also checks the Custom Kit whitelist against vanilla data.
- At 20 players over 120 s of mixed play, V2.11.0 and V2.12.0 make **identical** API calls per second (getComponent 245.6, getItem 100.5, getAllPlayers 76.6, world.setDynamicProperty 0.7). The new features add no repeating timers.
- Soak with events, 6 simulated minutes at 1 / 2 / 5 / 10 / 15 / 20 players: 0 script errors, 0 invariant violations.

### Known limitations
- Everything above is verified only in the simulated engine. **Nothing here proves real Minecraft behaviour.**
- **Custom kits:**
  - FFA only and unrated (no duels, no per-kit rating);
  - abilities are limited to whitelisted permanent effects (no custom mechanics);
  - at most 40 kits;
  - long kit codes must be copied from a text field, which some devices make awkward.
- **Death Note:**
  - "car" and the other styled causes are approximations (Minecraft has no such damage types);
  - scenes use titles and a fade, not a camera cutscene;
  - spawn protection or resistance can block or reduce the damage, and the admin is told the result.
- The event note is a plain book (no custom item art).
- JESUS and the cape flashes use generic silhouettes (scripts can't read skins).

### In-game test checklist (Education 26.32 / 26.33, two or three players)
1. **Softlock:** die in FFA during and right after a Victory Flash, and in a duel countdown. You respawn able to move, with the HUD and camera normal. `/admin` > Softlock check > the player > FULL RECOVERY (or `/tpvp:recover NAME`) on a frozen player makes them playable.
2. **Flashes:** TRAIN CHOKE shows the real train; JESUS plays only on the victim's screen; CAPE AURA works. Check FULL / SOFT / OFF; nothing strobes; the HUD returns.
3. **Combo:** 4 enchanted apples. After 3 absorption-only hits, the next hit leaves the target in the red, not dead.
4. **Spear:** Protection IV/IV/III/III, Feather Falling IV boots, Sharpness IV spear and sword.
5. **Vow step:** pick the Spear. Back returns to the list; Use gives the kit with no vow; Accept on the pact page gives the Diamond Spear with Sharpness III and Protection IV legs + boots; "don't ask again" skips the step; KING OF VOWS turns it back on. Die, respawn and rejoin: the pact stays.
6. **Roles:**
   - `/dev add NAME` shows the DEV / MODERATOR menu; `/dev add NAME mod` works directly; `/dev role NAME dev` switches; `/dev list` shows roles; `/dev remove NAME`.
   - A moderator gets `/mod` but not `/admin`.
7. **Custom Kits:**
   - as DEV or MOD: create a kit in `/kitlab` and submit it; it is not in the FFA menu;
   - as ADMIN: open the inbox and deny with feedback; the creator edits and resubmits; approve; the kit appears under Custom Kits; a kill with it changes no Elo;
   - export a code and import it: a new PENDING proposal;
   - paste a broken code: rejected.
8. **Death Note:**
   - as ADMIN, `/give @s tierpvp:deathnote` and use it;
   - lobby / duel players are not listed; Cancel at review does nothing; Confirm applies the damage once;
   - Heartbreak: only the victim sees the heart scene and can move again before the damage;
   - give the item to a non-admin: it disappears.
9. **DEATH NOTE event:** start it from `/admin` > Events.
   - One holder is announced. Using the note lists no self; confirm damages one player and the note disappears.
   - Deaths cost 2 Elo; the holder's kills give about 0.3×.
   - After the end, normal Elo returns.
10. **Ice Boat:** after the rebuild (v3/3), MEDIUM and HARD turns are rounded, every checkpoint counts, and records are kept.
11. **ELO Nuke:** outside the bunker costs exactly 30.
12. **Data:** export a profile with a pact, "don't ask again", capes and flash settings; import it into another world; everything is there. Restart the world: staff roles and custom kits are kept.

## v2.11.0 "Victory Flash: every flash its own art, real Water Clutch fix"

Built for Minecraft Education 26.32 (also 26.33). Stable Script API only (`@minecraft/server` 2.6.0, `server-ui` 2.0.0). **No data migration**: `dataVersion` stays 28, and new fields are only written when used.

### 1. Victory Flash overhaul (main focus)
**Audit first.** All 9 flashes were audited before any change: IDs, script sequence, entities, camera, sounds, hit ticks, environment and cleanup. V2.10 used one shared set of neon frames (yellow / pink strips, one silhouette, one impact) for all of them. **V2.11 replaces that with an art set per flash**, made by `tools/gen-flash-fx.py`: 68 frames plus their SOFT variants, with contact sheet `docs/flash-fx-preview.png`.

| Flash | Palette | What the frames act out (synced to the script's hit ticks) |
|---|---|---|
| SPARK (54 t) | navy / gold / amber | charge crackle -> ready -> hit -> speed lines -> launch -> burst -> finish |
| BLITZ (70 t) | crimson / violet / ink | three afterimage dashes -> slash storm -> hit -> launch -> finish |
| CLASH (72 t) | teal / moss / abyss | aura -> stance -> eye glint -> sever line -> split -> hit -> finish |
| DOMAIN (80 t) | void / magenta / violet | dome builds in 3 stages -> shatter -> shards -> hit -> finish |
| RATIO (72 t) | hazard yellow / ink / paper | 7:3 measuring lines -> weak-point mark -> crit -> split -> finish |
| COLLAPSE (68 t) | dust / rock / ember | rise -> dive -> hit -> cracks spread -> victim buried under falling slabs -> finish |
| FOUR BLACK FLASH (88 t) | red / black | four separate black-flash hits, each with its own spark frame -> finish |
| TRAIN CHOKE (90 t) | steel / sodium orange / night | grab -> lift -> hold -> glare (anticipation), **real train**, slam -> finish |
| BUTTON (84 t) | pink / candy / mint | reveal -> press -> panic -> confetti -> party -> finish |

- **TRAIN CHOKE:** a stylised choke silhouette with a moving background, sodium-light glow and a heavy anticipation build (ticks 6–21). From tick 22 to 62 **no overlay is drawn**, so the **real in-game train** (unchanged entity, movement, look and timing) fills the screen. The overlay returns only for the slam (64) and the finish (74). It is enforced by `TRAIN_WINDOW` and tested.
- **COLLAPSE:** cracks spread across the screen and the silhouette is buried by falling slabs. In the world, at most **10 `tpvp:rubble` particle emitters** per flash throw block-textured debris. They are particles, not entities, so the map is never changed.
- **COSMIC black hole** (event cutscene, still unskippable): a dark core particle (`tpvp:bh_core`) plus a rotating accretion disc (`tpvp:bh_disc`), layered in front of and behind the core, with purple and blue energy. 2 layers every 4 ticks. **This is layered 2D (billboard particles), not a true 3D model**; it reads as depth from most angles.
- **Impact frames:** a different manga-style impact for each flash (crackle burst, slash X, sever line, glass shatter, ratio crit, crack web, black-flash spark, slam, confetti pop).
- **Silhouettes:** scripted frames (one pre-rendered pose per beat, using a pose table: crouch, dash, slash, grab, lifted, choked, launch, fall, win…). Sprite sheets or flipbooks would need a JSON-UI animation the script can't time; the title-channel frame switch keeps every pose on the exact hit tick. The HTML prototype remains a design tool only.
- **Dark-red impact at the victim's spot:** a short crimson splat on the ground plus a chest-height burst (`tpvp:crimson_splat`, `tpvp:crimson_burst`), plus a victim-only crimson vignette. It is non-gore, lasts about a second and is particles only: no blocks, no entities, nothing for arena resets to clean, and only the flash's own viewers see it. FULL only.
- **Photosensitivity:**
  - at most 3 flash onsets per second, at least 5 ticks apart;
  - flash frames last 2–4 ticks, with bright pixels ≤ 25 %;
  - full-screen frames that are bright (luminance ≥ 0.35) or red (≥ 3 % saturated red) count as flashes.

  All of this is measured from the real PNGs (`tests/fixtures/flash-fx-stats.json`) for every storyboard.
- **FULL / SOFT / OFF** are kept for every flash:
  - SOFT drops every hit and wipe frame and uses toned-down scene / finish variants (no aggressive impacts, no high contrast);
  - OFF is camera only.

  The preference, export / import and the HUD restore journal are unchanged.

### 2. Flash Elo
- On an eligible kill (rated, not farmed, gain > 0), the **full gain is applied at once**, as before. A flash that starts and is **watched for at least 1 s (20 ticks)** keeps it; skipping later is fine.
- If no flash is watched on that kill, **1 or 2 points** (a genuine 50/50) are taken off **that kill's gain**:
  - the deduction is capped at the gain, so it is never an extra loss;
  - it also comes off the kit rating and the peak only as far as that kill raised them;
  - the victim is never touched.

  The cases that deduct are: no flash equipped, the flash window expired, the killer left or died, or the killer ended it within 1 s.
- **Never** for farmed, unrated or 0-gain kills. A server-side block (a cutscene, an event) or the victim leaving keeps the full gain. Several kills in one window are settled together, and each is settled exactly once (`settleDues`).
- **Restart gap (known limitation):** the pending dues are in memory. A server stop inside the few seconds between the kill and the settlement keeps the full gain (it is never a double deduction). Persisting them would mean a world-property write on every kill, which the performance rules exclude.
- Tested: 5 flow tests, plus the 50/50 split measured over 200 000 picks (share of 1s within 0.5 ± 0.006) and a seeded 10 000-kill run (mean ≈ 1.5).

### 3. ALLOW SKIPPING VICTORY FLASHES
- The SKIP option is now a per-player preference, **ALLOW SKIPPING VICTORY FLASHES** (Flash menu, on by default). No migration is needed: it is stored as `settings.flashSkip` in the profile, and "not set" (every existing player) means **on**, which is exactly V2.10's behaviour.
- **On:** SKIP is available after about 1 s and affects only your own view.
- **Off:** you always watch the whole flash. JUMP, SNEAK and `/tpvp:skip` are all blocked, with a message that explains why.
- The setting is saved, survives reconnects, is carried by export / import, and is separate from FULL / SOFT / OFF. Cutscenes (exclusive, rank-up, Cosmic) stay unskippable through the allow-list in `cutscenepolicy.js`.

### 4. Repeat kills (FFA anti-farm, 11A)
- Per killer–victim pair, in a rolling **60 s** window: kills 1–2 give full Elo, and the 3rd and later give **0** (the kill still counts). The message says "repeat kill: 3rd on the same player within 60 s - no Elo".
- There is no global cap: high Elo and low population never block a legitimate kill, and other pairs are unaffected.
- The window is stored in the killer's profile (`rk`, wall-clock ms), so reconnecting, changing dimension or restarting can't reset it. Duels keep their 30-minute rule.
- Tested:
  - A kills B ×3;
  - A kills B ×2, waits for the window to pass, kills again;
  - A kills B, then C;
  - a 3-player rotation.

### 5. Water Clutch - the real root cause
- **Cause:** every lane's landing pad has a **sea lantern** aim mark in its middle. That is exactly the block a player clicks after starting in the lane centre and looking straight down. The bucket helper's "waterloggable block" regex `/lantern/` also matched `sea_lantern`, so the clicked pad block itself (at pad level, below the lane) became a candidate water cell.
  - `clutchBucketVerdict` required **every** candidate to be inside the lane, above the pad. It answered "Only inside your own lane." and **cancelled the bucket use**.
  - The player hit the pad dry: SPLAT, -20.
  - Aiming at the concrete around the lantern worked, which is why the bug looked random and survived the V2.8 / V2.9.1 fixes. Those fixes were real, but they addressed other failure paths.
  - The V2.4–V2.10 tests clicked an empty simulated pad, never the real blocks. The new repro builds the actual pad (concrete + sea lantern) and **failed on V2.10 code** before the fix.
- **Fix, in two layers:**
  1. Full blocks are no longer treated as waterloggable or replaceable (`sea_lantern`, `*_coral_block`, `dried_kelp_block`, `chain_command_block`, `flower_pot`).
  2. The verdict needs **one** candidate inside the lane and refuses only a cell inside **another** lane. The script fallback (`confirmClutchWater`) still fills only air inside the player's own lane.
- **Unchanged:** +5 / -20, exactly one payout, cleanup, no arena damage, concurrent towers, separate training, disconnect rules.
- **Ruled out during the investigation** (each checked in code):
  - fall damage is filtered by cause (`EntityDamageCause.fall` only);
  - `padTop` = pad block + 1 is correct;
  - the platform removal, input release and bucket audit all run in the release tick;
  - liquid sweeps and Adventure mode are not involved;
  - the empty-bucket guard (V2.9.1) still stops scooping.

### 6. Binding Vows
- **Easier, still meaningful:**
  - Last Breath is 2 kills at ≤ 40 % health (was 3 at ≤ 30 %), and dying now **resets its count** instead of breaking it;
  - Single Blade is 5 sword kills (was 8);
  - Restraint is 2 duel wins (was 3).

  Progress is kept, kept vows are never reset, and a bound vow already at its new goal is kept on the next join or menu open (`settleVow`). Chat and action bar show `n/goal` with a bar after every step.
- **Read before you accept:** list -> **detail page** (exact effect, benefits, drawbacks, requirements, reward, permanent or conditional, restrictions) -> **Accept** or **Back**. Viewing never binds; `bindVow` and `acceptPact` are each reachable only from Accept, and this is tested.
- **HEAVY SACRIFICE** (new pact, Spear kit only; its own `vows.pact` slot, so it never blocks a vow):
  - **Spear:** in `applyKit`, each Netherite Spear becomes a **Diamond Spear with Sharpness exactly one level lower**. It is built from the kit definition every time, so death, refill and respawn never stack it. Slots stay the same, so every variant and custom layout works.
  - **Hunger 2.5× slower:** `minecraft:player.exhaustion` is sampled every 10 ticks, only for online pact holders who are fighting with the Spear kit (an empty set returns at once), and only 1/2.5 of the exhaustion added since the last sample is kept. Vanilla drains 1 saturation / food point per 4.0 exhaustion, so food drains 2.5× slower (simulated ratio 2.3–2.7).
  - **Honest note:** the Spear kit has always had permanent Saturation, which refills food anyway. In a normal fight the slower drain is therefore barely visible; it matters wherever that Saturation is not active.
  - It survives restarts and export / import (the pact is exported and merged). Renouncing it has no cooldown.
- Save safety: unknown vow / pact ids (damage or a newer version) are kept aside as `legacy_*`, never silently dropped.

### 7. Spear kit default
- Slot 0 is now a **Netherite Spear** (Lunge III, Sharpness III, Unbreaking III) for everyone; the spare in slot 15 stays a Diamond Spear.
- Variants (NO ELY / PERMA / FIREWORKS) and layouts use slots, so they pick the change up automatically. Nobody who doesn't hold the pact is downgraded.

### 8. Quests
- **Express Line:** "Win 10 Duels" is unchanged. The second objective is now **"Get a kill using either the Mace kit or Axe kit"**:
  - eligible kills only (the quest gate drops farmed and unrated kills);
  - either kit counts;
  - it saves immediately, and existing completions are preserved.

  The old streak progress (a different key) doesn't carry over, so nobody gets it for free. No other quest changed.

### 9. Ice Boat: wider turns (11B)
- Each waypoint gets extra road half-width from its **real turn angle**, fading to 0 along the road. The route, gate positions, start / finish, straights, decorations, record keys and board keys are unchanged.
  - Corners are up to +2 (EASY) or +3.5 (MEDIUM / HARD) blocks wider on each side.
  - The road gained +424 / +1009 / +1359 cells on EASY / MEDIUM / HARD.
- **Safety:**
  - a corner is automatically widened less wherever it would come within wallHalf + 2 of a non-adjacent part of the loop;
  - the wall ring uses the neighbourhood maximum, so no road cell is ever open to the void;
  - each gate is at least as wide as the road at its middle (per-gate widths).
- Validated on the real generated map:
  - **every gate is a cut of the road graph** (flood fill: no local bypass), so no corner cutting or checkpoint skipping is possible;
  - no road cell touches a non-adjacent segment;
  - edge-of-road lines count every gate.
- `trackVersion` is now 2, so each island is rebuilt once in the background. Previews: `docs/maps/iceboat-{easy,medium,hard}.png` (orange = new road), made by `tools/preview-iceboat.mjs`.

### 10. Save-data audit
- Re-checked against the V2.9.2 rules:
  - profiles: the stand-in is never saved and is re-read;
  - roles / build zones, Ice Boat boards and OG NETHERITE totals use `readJsonProp`;
  - the admin log refuses to write over an unreadable value;
  - migrations are additive, backed up and idempotent;
  - progress is saved on shutdown.
- **Fixed:**
  - **server settings:** a damaged stored value was replaced by defaults with no backup on the next admin change. It is now copied to `tpvp:bak:damaged:tpvp:settings` first, and if that copy fails it is never written;
  - the lobby vote counter has the same guard;
  - vow records keep unknown ids.

### Tests and performance
- **630+ tests.** New files:
  - `v211-flash`, `v211-elo`, `v211-vows`, `v211-clutch`, `v211-iceboat`, `v211-data`;
  - V2.11 cases in `v210-flash`;
  - Water Clutch real-pad repros in `v28-clutch`.
- Soak with events, 6 simulated minutes at **1 / 2 / 5 / 10 / 15 / 20 players**: 0 script errors, 0 invariant violations.
- At 20 players over 120 s of mixed play, V2.10.0 and V2.11.0 make **identical** API calls per second (getComponent 245.6, getAllPlayers 76.6, world.setDynamicProperty 0.7, spawnParticle 10). The only new repeating work is the HEAVY SACRIFICE sampler (every 10 ticks, and it returns at once without an online pact holder).

### Known limitations
- Everything above is verified only in the simulated engine. **Nothing here proves real Minecraft behaviour.**
- The black hole is layered 2D particles.
- Silhouettes are generic (scripts can't read skins).
- Flash Elo dues are not kept across a restart (full gain kept).
- HEAVY SACRIFICE's hunger effect is mostly hidden by the Spear kit's Saturation.
- The Water Clutch fix addresses the cause that could be reproduced from the code. If a landing still fails in Education, the chat message players see ("Only inside your own lane." / none) tells which path is involved.

### In-game test checklist (Education 26.32 / 26.33, two players)
1. **Water Clutch:** start a match, look straight down, click the **sea lantern** with the bucket. Expected: water appears, CLUTCH +5 once. Repeat aiming at the concrete, at a lane wall, and in training at 8 / 24 / 40 blocks. Try another player's lane (must be refused).
2. **TRAIN CHOKE:** from the anticipation frames to the train arrival, the overlay must vanish and the **real train** must be visible for the whole pass; then the slam and finish.
3. Each of the 9 flashes on FULL, SOFT and OFF:
   - its own colours on FULL;
   - no hit frames on SOFT;
   - camera only on OFF;
   - the HUD comes back every time;
   - COLLAPSE shows rubble;
   - a dark-red splat appears briefly where the victim stood (FULL only, gone in about 1 s).
4. **Cosmic event:** the black hole shows a dark core with a rotating disc; the cutscene can't be skipped.
5. **Flash Elo:** an eligible kill with a flash watched ≥ 1 s keeps the full gain. Skip in under 1 s (with skipping allowed): the gain is 1–2 lower. No flash equipped: the gain is 1–2 lower. A farmed kill: no change.
6. **ALLOW SKIPPING VICTORY FLASHES OFF:** JUMP, SNEAK and `/tpvp:skip` do nothing. ON: skip works after about 1 s, only for you. The setting survives a rejoin and export / import.
7. **Repeat kills:** kill the same player 3× within 60 s; the 3rd gives 0 Elo with the message. Kill a different player: full Elo.
8. **Binding Vows:** open a vow and press Back (nothing bound). Accept, then check the progress messages. Accept HEAVY SACRIFICE, take the Spear kit: Diamond Spear, Sharpness II. Die and refill: still Sharpness II (not I). Renounce: Netherite again.
9. **Spear kit** without the pact: Netherite Spear, Sharpness III, in every variant and a custom layout.
10. **Express Line:** a kill with the Mace or Axe kit completes the second objective.
11. **Ice Boat:** after the background rebuild (`/iceboat` status shows v2/2), drive every hairpin on HARD and MEDIUM: wider, walls intact, every checkpoint counts, lap times recorded.
12. **Data:** export a profile with a vow, the pact and flash settings, import it into another world, and check that everything is there.

## v2.10.0 "Victory Flash: cinematic overhaul + SKIP"

The Victory Flash gets real **screen effects** and a **per-player SKIP**. Research came first: see [VICTORY_FLASH_RESEARCH.md](VICTORY_FLASH_RESEARCH.md) for what Minecraft Education 26.32 supports (A/B/C/D), the storyboard and the in-game test list. **There is no data migration** (`dataVersion` stays at 28); the only new field is the optional `settings.flashFx`. **This has not been tested in Minecraft Education.** Every result below comes from the simulated engine.

### Screen effects (resource pack + stable APIs)
- Minecraft can't run HTML/CSS. The "anime edit" look is therefore pre-rendered into 11 small textures (`textures/tpvp_fx/`, made by `tools/gen-flash-fx.py`). The resource-pack HUD (`hud_screen.json`, new element `tpvp_flash_fx`) shows them **full screen**, switched by invisible title tokens (the same technique as the V2.4.1 prompt).
- The frames are:
  - a diagonal wipe in;
  - an impact frame;
  - a sweep of neon strips (yellow, hot pink, purple, cyan, red, white);
  - a black silhouette of the defeated player (a generic blocky shape, because scripts can't read skins);
  - a second impact;
  - geometric shards;
  - a finish frame with a victory pose and VICTORY;
  - letterbox bars throughout.
- The frames land on each flash's own strike ticks. About 15–22 title updates per flash, with no per-tick loop.
- The HUD (hotbar, hearts, hunger, armour, crosshair, effects…) is hidden while a flash plays and restored on every exit path. Touch controls are never hidden.
- A per-player journal (`tpvp:flashhud`) puts the HUD back after a restart or disconnect mid-flash.
- **Intensity setting** (Flash menu → Screen effects):

  | Setting | Effect |
  |---|---|
  | FULL | Default. |
  | SOFT | Strips and finish only, no impact or silhouette frames. |
  | OFF | Camera only, no overlay and no HUD change. |

  It is per viewer and carried by export / import.
- **No strobing:** at most 3 high-contrast frames in any second (tested for all 9 flashes), no full-white frames, and every frame lasts at least 2 ticks.

### SKIP
- A **SKIP** label at the bottom: "SPACE or SHIFT – SKIP", "Tap JUMP or SNEAK – SKIP" or "JUMP or SNEAK – SKIP", depending on the input in use. **JUMP or SNEAK** skips (keyboard, controller, touch), and **`/tpvp:skip`** works too.
- It is accepted after 0.5 s, so the SNEAK press that started the flash never skips it.
- It skips **only the presser's viewing**:
  - **Killer skips:** they are put back on their spot, free and hittable at once; the victim keeps watching.
  - **Victim skips:** they are sent home at once, and a stand-in finishes the scene for the killer.
  - **Both skip, or the only viewer skips:** the flash ends cleanly.
- Kill, rewards, Elo, killstreaks and quests are never touched (all settled before the flash).
- **Cutscenes are never skippable.** `cutscenepolicy.js` allows only `victory_flash`; the rank-up scene, the Cosmic scene and future **exclusive cutscenes** are non-skippable by design. A press during the rank-up or Cosmic scene is ignored, and `rankfx.js` / `events.js` are unchanged.
- A killer who skipped and then dies or leaves no longer ends the victim's viewing.

### Tests and tools
- `tests/v210-flash.test.mjs` (19 tests) covers:
  - the storyboard, the photosensitivity budget, the title tokens, and `hud_screen.json` against its generator;
  - the textures, the policy, and none / killer / victim / both skipping;
  - the grace period, disconnect, death, join mid-flash and a restart journal;
  - two arenas at once, the next activity, a cutscene that can't be skipped, intensity, preview and settings.
- `tools/gen-flash-hud.mjs` regenerates the HUD element. `tools/validate.mjs` now also checks resource-pack UI textures.
- `docs/flash-fx-prototype.html` is a browser **design prototype** of the frames and timing; it is not something the game runs.

### Still needs in-game testing
- The full list is in [VICTORY_FLASH_RESEARCH.md](VICTORY_FLASH_RESEARCH.md) §8. Most important:
  - that the resource-pack HUD overlay shows in Education;
  - that JUMP / SNEAK are reported while the flash has movement frozen;
  - that the touch JUMP / SNEAK buttons are usable during a flash;
  - that the HUD always comes back.

## v2.9.2 "Show preparation: save-data safety"

A safety patch before the show. **It is not a feature update. There is no data migration** (`dataVersion` stays at 28, and no profile field is added). Every V2.9.1 feature and every stored value is kept. **This has not been tested in Minecraft Education.** All results below come from the simulated engine in `tests/harness`.

### Save data (P0)
The profile layer itself (V2.7.1+: no blank over a failed read, raw copies of unreadable values, refused outdated or empty saves, retried failed writes) was re-audited and is unchanged except for the two points marked *profiles*. The bugs were in the **stores next to the profiles**, which did not follow the same rules:
- **DEV / BUILD roles could be erased (reproduced):** if `tpvp:roles` could not be read when an admin granted a role, the grant was applied to an empty list and saved, which wiped every stored DEV and BUILD entry. Now the change is refused ("nothing changed") until the list can be read. A damaged value is copied to `tpvp:bak:damaged:tpvp:roles` before anything replaces it.
- **Ice Boat best times (all 3 boards):** a failed read became an empty board, and the next finished run wrote it over every record. Now an unreadable board is never cached or saved, and a damaged one is backed up first (`tpvp:bak:damaged:<key>`).
- **OG NETHERITE totals** (`tpvp:evstats`) and the **admin edit log** (`tpvp:adminlog`): these are no longer rewritten over a value that could not be read. The admin log matters because backup recovery uses it to respect admin resets. If that log cannot be read, backup recovery waits for the next start.
- **Build zones and server settings:** these are no longer written over a failed read.
- **Player id changed** (world copied or re-hosted): the profile was already moved by name (only when the name is unambiguous). Now the player's Ice Boat best times on all 3 tracks and their OG NETHERITE totals move with it instead of being stranded under the old id.
- *Profiles:* if a single profile key failed to read, that player stayed a never-saved stand-in for the **whole session**. It is now read again after the normal retry delay (40 ticks). It is still never saved while unreadable and never treated as a new player.
- *Profiles:* when the world closes (`system.beforeEvents.shutdown`, stable API), the live profile of everyone seen this session, every failed save and the unsaved playtime are written once more. Before, a change still waiting for the 60 s autosave could be lost if no leave event ran.
- New `safestore.js`: one safe-read helper for these shared JSON properties, with unit tests.

### Tests
- `tests/v292-data.test.mjs` (23 tests) covers the 15 lifecycle scenarios: new player, Elo and kills, leave, rejoin, restart, several new players, simultaneous progress, disconnect during an event, disconnect during a failing save, a save that keeps failing, a retried save, an unreadable profile, a corrupted or partial profile, and V2.8.0 / V2.9.0 / V2.9.1 worlds. It also covers backups and recovery, and each fix above.
- New fixtures `tests/fixtures/world-v2.8.0.json`, `world-v2.9.0.json` and `world-v2.9.1.json` were written by the **real** older releases (with Binding Vows, the offhand slot, pets, Ice Boat boards and roles).
- Against V2.9.1 code, the 15 baseline scenarios already pass. The 7 fix tests fail, which confirms each bug was real.

### Audit (P1) and performance (P2)
- P1: no new gameplay bug was found that needed a code change. The suspected CHAOS gap (kill regrant and effect ownership) was checked: both already go through every CHAOS child phase.
- Performance: API calls per second at 20 players over 120 s of mixed play are identical to V2.9.1. There are no new timers; shutdown is an event, not a loop. The combat loop is unchanged. See PERF.md.

### Still needs in-game testing
- That `system.beforeEvents.shutdown` fires and saves when the host closes the world in Minecraft Education.
- A real storage read failure. These can only be simulated; a real failure is rare and cannot be forced.
- A world copied to another device (player id change), checking that Ice Boat times follow.
- Everything on the V2.9.1 checklist.

## v2.9.1 "Emergency patches, map expansions & gameplay overhaul"

Patches and content before a live playthrough. **Every V2.9.0 feature and every stored player value is kept. There is no data migration** (`dataVersion` stays at 28; the only new profile field is the optional welcome flag `seenV291`). Upgrade notes: [MIGRATION.md](MIGRATION.md), section "V2.9.1". **This has not been tested in Minecraft Education yet.** The in-game checklist is at the end of this entry.

### Water Clutch (bug fix)
- **The water vanished after it was placed, and good landings were rated FAIL.**
  - *Root cause:* after the water was placed, slot 0 held an empty bucket that nothing guarded. Holding use, a double tap or the pickup reflex scooped the water back up, so the player landed on a dry pad. The judge also failed a landing on a single dry tick.
  - *Fix:* using an empty bucket in a clutch lane is cancelled in `itemUse` (clutch.js) and in `playerInteractWithBlock` (protection.js). The water stays until the match or lane cleanup. `judgeLanding` keeps a landing that has started.
  - A result is still awarded once, failures still count, cleanup only runs after the result and never touches another lane, and training stays independent.
  - *Proof:* 21 Water Clutch tests; 4 of them fail on V2.9.0.

### Maps
- **COPPER DIMENSION:** the copper map called "The Sift" since V2.8 is renamed. It is the same map, with the same id (`sift`), arenas and duel row, and it is not rebuilt. Saved map choices, leaderboards and teleports keep working.
- **THE SIFT (new):** a large, original map inspired by the *look* of the Sift dimension (no Minecraft Dungeons assets, gameplay, dialogue or music). It is built only from vanilla blocks:
  - a central plaza with cross and ring paths;
  - the **Meadow** (NW): pink grass, white trees with weeping foliage and pink and blue glowing plants;
  - the **Carapace** (NE): blue-stone walls topped with sand;
  - the **Ichor Ponds** (SW): multicoloured glowing pools in calcite and bone;
  - the **Echo Den** canyon (SE), with sculk traces;
  - rim cliffs, a rift gate, and its own teal fog (`tpvp:map_sift`).
  - Few entities or particles. FFA arena at (1000, 1200), radius 48; duel row z 800, radius 28. It is built in batches through the normal build queue.
- **Ocean Island (much bigger, map revision 2):** radius 32 → 56 (duel copies 21 → 30), with a 6-deep sea.
  - A big main island with beaches and cliffs, plus lighthouse, fishing-hut and watchtower isles joined by bridges.
  - A sandbar, a sea arch and the shipwreck; the island keeps its palms and lagoon.
  - The arena boundaries and barrier box grew with it, so nobody can escape, and FFA origins (200 apart) and duel copies (100 apart) never overlap.
  - The liquid sweep never goes below the arena floor, so the sea and the map blocks are never deleted. The rebuild runs once, in batches.

### CHAOS (rebuilt)
- **CHAOS now runs every other event in the registry** instead of random modifiers. A dedicated orchestrator (`chaos.js`, rules in `chaoslogic.js`) runs the real event implementations as child events, in 11 phases:
  1. OPENING BARRAGE: Murderer + American Shenanigans + ELO RAIN
  2. TEAM CLASH: Red vs Blue + Warden Bobby
  3. MANHUNT: Bounty + Zombie Apocalypse
  4. WARZONE: War
  5. INFERNO: Floor is Lava + Huss Em
  6. SHARPSHOOTER: Sniper
  7. FALLOUT: Nuke
  8. FREEZE: Red Light Green Light
  9. THROWBACK: OG Netherite
  10. ASCENSION: Cosmic Player
  11. FINALE: Elo Nuke
- **Coordinated equivalents for conflicts** (nothing is dropped silently; `planProblems` checks the table):
  - one name-tag line per player, so the team, Murderer, Sniper, Bounty, Huss and Cosmic events never share a phase;
  - the inventory owners (OG Netherite's loan kit, Cosmic's kit swap) each run alone, so inventory snapshots never nest;
  - Red Light Green Light turns PvP off, so it runs alone;
  - lava never meets a bunker (Nuke, Elo Nuke) or the mobs (Bobby, zombies);
  - the two bunkers are separate phases, and a bunker never starts while the last one is still waiting to be restored;
  - a map that opts out of an event (Ocean Island: no lava) skips it with a message.
- **Rules inside CHAOS:**
  - **ELO RAIN pays 5 Elo in total.**
  - **Floor is Lava rises to half height** (4 of 7 layers), holds 3 s, then drains layer by layer. There is no lava damage, and the box is persisted for crash cleanup. The normal event is unchanged.
- **Safety:**
  - Exactly one event rule rates each kill (`mergeKill`), so scales never stack. Each child pays its own reward once.
  - An event that ends itself (Bobby slain, a special player gone, an army empty) ends only its phase, not CHAOS.
  - Every phase has a hard end, and the whole run is at most 513 s, under the 600 s watchdog.
  - Between phases, event items, name-tag lines and event mobs are removed. An admin stop or the watchdog ends every child with its normal cleanup.
  - CHAOS never contains CHAOS, and it uses no new timers (it runs in the event loop).
- The admin event menu shows the current CHAOS phase and its events. The old `CHAOS_MODS` / `chaosSequence` are removed.

### KING OF VOWS shrine (lobby revision 5)
- The NW lobby corner is now a **dark red shrine** inspired by the general look of a "malevolent shrine" (original build, no copyrighted assets):
  - a blackstone court with a red nether-brick border;
  - crimson pillars, dark oak walls with red glass, and a tiered roof with red eaves, shroomlight and bone horns;
  - a bone "mouth" entrance and a red gate;
  - the **Binding Vows** circle (a crying-obsidian seal and 4 vow stones), with lamp posts.
- The NPC stands exactly where it was. Its quests, vows, categories, kit choices, buffs and nerfs, and unlocks are unchanged. The rules board is kept; the bookshelves are gone.
- It is patched in place: only the shrine box is rebuilt from lobby revisions 2, 3 and 4.

### Ice Boat difficulties
- **EASY**, **MEDIUM** and **HARD** are three separate routes, each on its own island, with its own timing, checkpoints, personal bests and board.
  - **MEDIUM** is the original track and keeps the original world properties, so every existing record stays exactly where it was. There is no migration.
  - **EASY** is at (−1500, 140, −320); **HARD** is at (−1500, 140, 320) with 33 checkpoints. Both are 2 laps.
- The entrance opens a difficulty menu. A racer is bound to one track per run, so a time can never be submitted to another difficulty.
- The new tracks are built automatically, one after another.

### Developer role
- **DEV** now has the **CREATIVE MIND** title, a DEV panel (diagnostics, self utilities) and the Build Panel tools inside construction zones. It has **no admin powers**.
- Only admins can use `/dev add|remove|list`. No username was assumed: the role starts empty, so an admin has to add the developer.

### `/tpvp:effect` (fix)
- *Root cause:* vanilla `/effect` matches the full name tag, and TierPvP name tags are "[LT4] Name" plus a title, so player names failed.
- *Fix:* **`/tpvp:effect`** (alias `/eff`): `<player|@a|@p|@r|@s> <effect|clear> [seconds=30] [amplifier=0] [hideParticles]`.
  - Names match exactly first, then by a unique start of a name. Ambiguous names list the matches, and offline names are reported.
  - Unknown effects, durations and amplifiers get clear errors. `@e` is refused, and the command is admin-only.

### Performance
- The V2.9.0 optimisations are kept. Engine API call volume at 20 players (60–120 s mixed play, simulated engine) is identical to V2.9.0.
- The new systems:
  - CHAOS adds no timer;
  - map generation runs in batches through the build queue;
  - the ocean sweep skips everything below the floor;
  - THE SIFT uses few particles and entities.
- See [PERF.md](PERF.md).

### Tests
- **545 automated tests, all passing**, plus `tsc` and `npm run validate`.
- New tests cover CHAOS (rules, a full simulated run, an admin stop in every phase, the kill rule), Water Clutch, Ice Boat difficulties, the maps, the shrine, roles and `/tpvp:effect`.
- Soaks at 1 / 2 / 5 / 10 / 15 / 20 players with events (30 simulated minutes each) had 0 script errors and 0 invariant violations. **These are simulations, not Minecraft Education tests.**

### Needs in-game testing (Minecraft Education)
- **Water Clutch:** place the water, hold use and double tap; the water must stay, a landing gives +5, a miss −20, and training still works.
- **Maps:** THE SIFT and the new Ocean Island build fully (FFA and Duels), look right, and nobody can escape. Copper Dimension still works under its new name, and the fog changes in THE SIFT.
- **CHAOS:** a full run with 2+ players:
  - every phase starts;
  - the lava rises 4 layers, holds and drains;
  - the bunkers are restored;
  - the OG kit and the Cosmic kit come back;
  - ELO RAIN pays 5 Elo;
  - an admin stop mid-phase cleans up.
- **Shrine:** it looks right, the NPC is clickable, and the vows work.
- **Ice Boat:** all three tracks build, the times stay separate, and the MEDIUM records are still there.
- **Roles and commands:** `/dev add`, the CREATIVE MIND title, the DEV panel, and `/tpvp:effect` with "[LT4] Name" players.
- **Performance:** the server TPS with 10+ players during CHAOS.

## v2.9.0 "Stability & Ice Boat"

A stability and performance update before a live show, plus one isolated attraction: **Ice Boat Racing**. There are no combat, kit, Elo or progression changes. **Every V2.8.0 feature and every stored player value is kept, with no data migration** (`dataVersion` is unchanged, so no new backup is needed). Upgrade notes: [MIGRATION.md](MIGRATION.md), section "V2.9.0". **This has not been tested in Minecraft Education yet.** The in-game checklist is at the end of this entry.

(The request called this update "V2.8.0", but V2.8.0 was already published, so it ships as **2.9.0**. V2.8.0 and every older release are unchanged.)

### Bug fixes
- **Duels: `/spawn`, a forfeit or a softlock recovery during "preparing arena..." started a duel nobody could see.**
  - *Root cause:* `startDuel` awaited the arena rebuild and then started the duel without checking whether the duel had ended in the meantime. Both players were teleported into an untracked duel and stayed stuck until the 60 s watchdog freed them.
  - *Fix:* after the rebuild, the duel is only started if it is still `preparing` and both players are still in the lobby and linked to it. Otherwise the arena is released.
  - *Proof:* the `duel-prep` scenario reproduces it on V2.8.0 and passes on 2.9.0.
- **Practice from build mode (hardening):** build mode was only refused *after* a practice pit had been reserved, by the post-reserve "left the lobby" check. It is now refused up front, like FFA.
- **Softlock repair "Spectator":** it restored Survival for every non-lobby mode. It now restores Adventure in the new Ice Boat mode, so nobody can break the track.

### Audits (no new bug found; new tests added)
- **Water Clutch:**
  - Settlement is guarded once per match (`m.rewarded`, `pl.paid`, a cancel check).
  - Ratings: a countdown leave is unrated, a leave after the drop is a miss, an admin or external exit is void, and a cancel pays nothing.
  - Lane resets and liquid sweeps are scoped to the lane.
  - The V2.8.0 vanishing-water fix (`confirmClutchWater`) holds, and the 1 s safety loop returns orphaned players.
  - 5 new tests: a countdown disconnect is unrated; everyone leaving cancels the match; disconnect + /spawn + death for one faller = exactly one miss; an admin cancel mid-drop rates nobody; one trainee's reset never touches another's water.
- **Tier order, offhand layouts, spawn protection, Cosmic, OG NETHERITE and softlocks:** the existing V2.8 test files were re-run and pass. The tier strings are consistent everywhere.

### Performance (simulated engine; see [PERF.md](PERF.md))
- Scoreboard values are only sent when they change: **42.7 → 4.7 writes/s** at 20 players.
- The lobby health line uses the same cache. Podiums and the sidebar are only rewritten on change.
- The lobby fight-item purge runs every second for 15 s after arriving, then every 4 s: **2160 → 540 slot reads per minute** per lobby player.
- NPC action properties are only written on change: **26 → 0 writes per minute**.
- ELO RAIN uses half the particles (**138.8 → ~69/s**).

### Ice Boat Racing (new, isolated)
- **Entrance:** a racer NPC (**ICE BOAT RACING**) next to the lobby spawn, opposite the GUIDE, with a record board above it. Also available as **`/iceboat`**.
  - The menu explains the track and offers **RACE!**, **Spectate** and **Leaderboard**, plus your best times.
- **Track:** a frozen circuit on a floating winter island at x −1500, far from every PvP build (the BUILD plot ends at x −501).
  - Layout: an 8-wide packed-ice road, long straights, a hairpin and a chicane with red and white kerbs, wide sweepers, and a **blue-ice boost bridge** on pillars over a frozen lake.
  - Scenery: a **tunnel** through a snowy mountain, an **underwater glass tube** through an aquarium, a start/finish arch, a **grandstand** for spectators, and spruce trees and ice spikes on the island 20 blocks below.
  - Size: one lap is about 750 blocks.
- **Racing:** a time trial on a shared track (any number of racers at once).
  - Each racer gets their own boat on the grid, and the clock starts at the line. A run is 2 laps, and the gates must be passed in order, so shortcuts and infield cuts never count.
  - The action bar shows the lap, the time, the checkpoint and your personal best.
  - Personal bests (run and lap) and a top-10 leaderboard are stored in their own world property (`tpvp:iceboatpb`), **never in profiles, Elo, stats, tiers or quests**.
- **Safety:**
  - Ice Boat is a separate session mode, only reachable from the lobby, and FFA, duels, practice, Water Clutch, AFK, BUILD and layouts all refuse while you race. Events only use the FFA arenas.
  - No damage either way while racing.
  - The inventory holds only 3 locked race items (menu, back to checkpoint, leave); the lobby items come back on leaving.
  - Nobody can board another racer's boat. A broken or lost boat, or a fall, gives you a new boat at the last checkpoint.
  - Every exit removes the boat: the leave item, `/spawn`, an admin, a death, a disconnect, a softlock recovery or a track rebuild. A 1 s loop repairs a racer without a mode and a mode without a racer, and stray boats are swept.
- **Build:** a one-time background build in 8 sections (about 13,600 fills) through the normal build queue, after the world setup is idle.
  - Admin panel → **Ice Boat Racing**: rebuild the track, or send every racer home.
  - `config.iceboat`: `enabled`, `autoBuild`, `center`, `trackVersion`, `laps`.

### Tools and tests
- `tools/profile.mjs` (API counts and time per timer), `tools/soak.mjs` (multi-player chaos soak with invariants; it now includes Ice Boat), and `tests/harness/scenarios.mjs`.
- **512 automated tests, all passing:** 13 new Ice Boat tests (rules, track geometry, runtime simulation), the V2.9 scenario and soak tests, and the Water Clutch additions.

### Needs in-game testing (Minecraft Education)
- **Ice Boat:**
  - the track build finishes (the admin message "The track is ready");
  - the boat spawns and seats you (`rideable.addRider`, with the `/ride` fallback);
  - steering on packed ice and blue ice, and the tunnel and tube headroom;
  - the timing feels right, falls and dismounts respawn you, and the leave item, `/spawn` and a disconnect clean up;
  - spectating from the grandstand.
- **Duels:** a `/spawn` while "preparing arena..." leaves both players in the lobby.
- **Lobby:** HUD values, podiums and the sidebar still update when values change; a fight item in the lobby is still removed.
- **Performance:** the server TPS and frame rate with 10+ players, compared with V2.8.0.

## v2.8.0 "Vows, Carts & Chaos"

Bug fixes from V2.7.1 play, a new tier ladder, roles, eight new events, three new maps, the CART PVP kit, new pets, flashes and lobby corners. **Every V2.7.1 feature and every stored player value is kept.** Upgrade notes: [MIGRATION.md](MIGRATION.md), section "V2.8.0". **None of this has been tested in Minecraft Education yet.** The in-game checklist is at the end of this entry.

### Bug fixes
- **Water Clutch water vanished, and a good landing counted as a FAIL.**
  - *Root cause:* the clutch bucket was the only item-locked bucket (`lockMode` slot + `keepOnDeath`). The server refused the use and rolled the water back.
  - *Fix:* it is now a plain stack, like the kit buckets that work. The script also confirms the placement on the server side: if the engine refused it, the script places the water and empties the bucket. The landing check uses the block the player is in.
  - Rating unchanged: start 1000, +5 for a clean landing, −20 for a miss.
- **Offhand changes in kit layouts were lost.**
  - *Root cause:* the drag-and-drop editor never read the offhand slot when saving, and `applyKit` always put the kit's own offhand item back.
  - *Fix:* the offhand is now layout slot **36**. Old layouts (slots 0–35) are unchanged. Layouts apply on every give, refill and respawn, Mace and Spear variants keep separate offhand layouts, and export/import accepts slot 36.
- **Spawn protection is now at least 5 s everywhere** (FFA, duels, Sumo rounds, Practice and events).
  - Before: 3 s, FFA only, and attacking ended it.
  - Now there is no damage either way: a protected player can't be hit and can't attack. The protection ends by itself. A void fall still kills.
  - The duel countdown and the Practice countdown are 5 s, and Sumo pauses for 5 s between rounds.
- **Softlocks** (players stuck frozen or unable to move).
  - *Root cause:* five systems toggled the same movement permission without knowing about each other.
  - *Fix:* an owned input-lock registry with hard expiry times, and cleanup on join that keeps teacher freezes.
  - A per-player watchdog (1 s) recovers stuck players and logs it. Admins get **Softlock check** in the panel and **`/unstuck [player]`** (it never changes Elo).
  - No event can run longer than 600 s.
- **Tier ladder order fixed:** LT5 < LT4 < LT3 < LT2 < LT1 < HT5 < HT4 < HT3 < HT2 < HT1, plus two new tiers on top: **GT2** at 2250 Elo (Combat Legend) and **GT1** at 2500 Elo (Combat Immortal).
  - Each rank is relabelled; the thresholds are unchanged, so **nobody moves up or down**.
  - Each player sees a one-time notice with their old and new label.
- **NethOP rebalanced:** Sharpness IV / Fire Aspect I, Strength I, 2 totems, 12 golden apples, 14 Healing II and 8 pearls. Still plain netherite, and the kit id is unchanged.
- **OG NETHERITE event (60 s):** everyone in the arena, late joiners included, gets the **exact V2.7.1 NethOP** as a loan kit.
  - Kills **never** change normal Elo, kills, deaths, streaks or per-kit stats. The event keeps its own tally (`tpvp:evstats`), and combat logs during it are unrated.
  - At the end, each player gets back **exactly** the inventory they had when the event started, used-up items included. This also works after a death or a reconnect.
- **Cosmic rework:**
  - 30 hearts, netherite star armour and the **STARFALL BLADE**;
  - the Orbital blade can be dodged;
  - God Counter's cooldown starts after its window ends;
  - spawn protection is respected and cooldowns no longer fizzle;
  - a clean reset on death, kit switch or stop.
- **BUILD and DEV roles:**
  - **BUILD** (`CONFIG.admin.build`): build mode is Creative, but **only inside construction zones**. The zone has a fence, and Creative is re-checked every 10 ticks. Griefing items (TNT, lava, spawn eggs, projectiles…) are disabled in build mode. Builders have no admin, Elo or data powers.
  - **DEV**: the exclusive DEV title. Admins manage it with `/dev add|remove|list`.
  - ADMIN is still set in `config.js` only.

### Combat
- **Bow damage ×2.5** (arrows shot from a bow).
- **Attribute swap:** a visual effect on every valid swap, and **0.5 Elo per valid swap**.
  - Elo is a whole number, so the halves are banked and paid as +1 for every 2 valid swaps.
  - Rated FFA and duels only, against real players.
  - Anti-farm limits: 1 s between swaps, 4 per victim per minute, 12 per victim per hour, 30 per hour (at most 15 Elo).

### Kits: Main Kits / Extra Kits, CART PVP
- The kit menu is now two steps: **Main Kits** (the tier kits) and **Extra Kits** (everything else: V2.7 perk kits, Practice-style kits, Trapper, Animal, Cart).
- **CART PVP** (new, FFA and duels):
  - gear: TNT minecarts, rails, activator rails, redstone torches, a Flame bow, and diamond armour with Blast Protection III;
  - **kill credit:** the last player to hit the cart or set it alight with Flame, otherwise the player who placed it. An activator rail credits the placer;
  - placed carts are removed after 60 s, or when nobody is within 24 blocks.

### Events: 9 → 17
All the new events use the same framework as before: FFA only, one at a time, announced first, and every reward is paid at most once (only to players still in the arena). The first three below were already listed above; the next seven are new random events, and ELO RAIN can only be started by an admin.

| Event | Length | What happens | Reward |
|---|---|---|---|
| **OG NETHERITE** | 60 s | Everyone gets the original V2.7.1 NethOP (see Bug fixes) | No Elo; own tally |
| **RED VS BLUE** | 90 s | Two balanced teams (snake draft by Elo). No friendly fire; team kills scored. Ends early if a team is empty. Late joiners go to the smaller team | Winning team **+3** each |
| **WAR** | 120 s | Two armies, each with a **General** (Strength I + Resistance I). Killing the enemy General wins at once. A General who leaves is replaced | Winners **+4**, General slayer **+5** |
| **AMERICAN SHENANIGANS** | 45 s | Fireworks, Jump Boost II + Speed, and an **Eagle Dash** feather (4 s cooldown) | Kills give **1.25×** Elo |
| **CHAOS** | 48 s | A random modifier every 8 s (9 modifiers, never the same one twice in a row) | — |
| **HUSS EM** | 30 s | Hot potato: a hit from the holder passes it on. Whoever holds it at the end is blown up (no Elo lost) | Survivors **+2** |
| **RED LIGHT GREEN LIGHT** | 45 s | PvP off. Moving on red (after a short grace period) = out, no Elo lost | Survivors **+3** |
| **ZOMBIE APOCALYPSE** | 60 s | Zombie waves every 8 s (4 per wave, at most 16). Dying to a zombie costs no Elo | Top slayer **+5** |
| **ELO RAIN** (admin only) | 30 s | Admin → Events → ELO RAIN → choose the pool (10–500, default 100). Glowing drops fall around the arena; walk into one to collect it. Never pays more than the pool | Elo from drops; top catcher gets the **RAINING ELO** title |

- Event buffs (Speed, Jump Boost, General buffs) are removed when you leave the arena. A kit's own permanent effect (for example permanent Speed) is given back.
- Fix: the event loop runs every 2 ticks. A check like "every second" could be skipped for a whole event if the loop started on an odd tick. The tick is now rounded to an even number, and the new waves, drops and modifiers use time stamps instead.

### Maps: 3 → 6
- **THE SIFT:** three stacked sieve floors (copper grates). You drop through the holes and climb back up the scaffolding towers. This is an interpretation of the name; it is documented in `maps.js`.
- **OCEAN ISLAND:** a palm island in a 4-deep lagoon, with islets and a sunken shipwreck.
  - The sea water is part of the map and is never swept.
  - A player block or bucket in the lagoon turns back into **water**, not air, when it decays.
  - FLOOR IS LAVA is never run here (lava and sea water would make stone).
- **THE END DIMENSION:** a floating end-stone island over the void, with obsidian spikes, purpur bridges and a dark-violet End fog. It is built in the overworld.
- The new duel rows sit at z 500 / 600 / 700, so there are no overlaps with the old arenas.

### Cosmetics, lobby and quests
- **Pets:** **NANAMI'S CLEAVER** (a floating, cloth-wrapped cleaver, not a suit and tie: quest line CLOCKED OUT; players who already finished it get it on their next join), **TUNG TUNG TUNG SAHUR**, **COSMIC SHARD** and **VOW SPIRIT**.
- **Victory Flash overhaul:**
  - smooth Catmull-Rom limb motion with a wrist/hand bone, plus anticipation and follow-through;
  - new flash **TRAIN CHOKE** (Omni-Man reference), unlocked by the new quest **EXPRESS LINE**;
  - cutscene "sky framing": a per-player fog backdrop and framed cameras.
- **BRAINROT corner** (SW garden): a rotating billboard of five original absurd-creature pictures. Watch them all to earn the **BRAINROT** title, then knock on the log statue 3 times for the Tung Tung Tung Sahur pet.
- **TRUMP vs NETANYAHU corner** (SE garden): two statues. Tap one and both follow you for a while as a temporary pair (lobby only, never stored), with a vote counter.
- **KING OF VOWS** NPC (NW garden) and **Binding Vows**:
  - you bind one of 3 vows; its rule is watched on every legit kill, death and duel;
  - breaking a vow means you can't bind again for 10 minutes;
  - keeping a vow unlocks titles (Vow Keeper, BOUND BY VOWS) and the VOW SPIRIT pet;
  - vows never give Elo.

### Data
- **New `pre_v2_8` backup:** an exact copy of every profile (raw text) plus every playtime value. It is written once per world **before** V2.8 writes anything, and it is listed in `/admin` → Backups and `/datacheck`. If it can't be written, the bulk migration is skipped, like in V2.7.1.
- Still data version 28. No profile field was removed. The new blocks (vows, pets, swap bank) are only written on first use.
- New world properties: `tpvp:roles`, `tpvp:buildzones`, `tpvp:evstats` and `tpvp:duovotes`.

### Tests: 485, all passing (simulated engine, not the game)
- New V2.8 test files cover the clutch, offhand, spawn protection, softlocks, tiers, netherite/OG, roles, Cosmic, pets/corners/vows, flashes, kits/Cart, maps and **events**.
- The event tests include:
  - all 17 kinds back to back, both stopped by an admin and ending normally, with no leftover tag lines, event items, mobs or pending cleanup;
  - a WAR General and a HUSS holder logging out;
  - every kit applying in every mode it allows.
- The persistence tests now also check the `pre_v2_8` backup against worlds saved by the real V2.3.0, V2.6.0 and V2.7.0 code.

### Needs in-game testing (Minecraft Education)
- Pets, bow damage and arrow marking, swap particles, the OG NETHERITE restore, flashes and TRAIN CHOKE, `/fog` in Education, CART PVP (whether carts are reported as the damaging entity, and how they behave on rails), the two-step kit menu, the new maps.
- All 8 new events:
  - team tags;
  - Eagle Dash knockback;
  - CHAOS teleport shuffle;
  - the HUSS blast;
  - RED LIGHT movement detection;
  - zombie spawning and fire resistance;
  - ELO RAIN pickup.


## v2.7.1 "Save-data hotfix"

Emergency fix for player data that did not show up (or was replaced by a fresh 750-Elo profile) after updating to V2.7.0. **No new features; every V2.7.0 feature is unchanged.** Details and evidence: [MIGRATION.md](MIGRATION.md) → "V2.7.1".

### Root cause (what was proven, and how)
- **The V2.7.0 migration itself does not lose data.** Worlds saved by the *real* V2.3.0, V2.6.0 and V2.7.0 code (complete add-on, simulated engine) load in V2.7.0 and V2.7.1 with every stored value intact.
- **The data-loss path is in `data.js`, and it has been there since V2.1:**
  1. `loadAll()` marked the data as *loaded before reading it*.
  2. `getProfile()` created **and saved** a blank profile for any player id that was not in memory, without checking storage.

  So if the first profile lookup of a session happened while the saved data could not be read, the in-memory list stayed empty for the whole session, and every player who joined got a 750-Elo blank **written over** their real profile. Reproduced with `node tools/reproduce-v270-loss.mjs`: V2.7.0 turns Elo 1234 / 87 kills / 3 kit ratings / 4 titles into 750 / 0 / 0 / 0; V2.6.0 does the same; V2.7.1 keeps everything.
- **Same pattern in other places:** playtime cached 0 after a failed read and then saved it over the real total. A stored value that was not a profile object was replaced by a blank without a copy. A player whose **player id changed** got a new blank profile, while the real one stayed unused under the old id.
- **Not provable outside Minecraft:** which of these hit a particular world. Engine read failures and player-id changes cannot be reproduced in Node. Use `/datacheck` in the affected world: it shows whether storage was readable, which profiles were created new, moved or restored, and which saves failed.

### Fixes
- **Data counts as loaded only after a successful read.** Until then, players get a temporary profile that is **never saved**. The read is retried every few seconds (at most every 2 s), and the admin is told in chat.
- **`getProfile()` checks storage before creating anything.** A stored profile is always used and migrated, never replaced. A new profile is only created when nothing is stored for that player.
- **`save()` refuses** temporary profiles, outdated copies (a menu that was open while the profile was replaced) and an empty profile over a stored one with progress. A failed save is kept and retried every 5 s. Every online player is also saved every 60 s and on disconnect.
- **Unreadable or damaged values** are copied to `bak:unreadable:<id>` (verified) before anything replaces them. Damaged fields (`kits`, `settings`, numbers, `cos` / `quests` / `secret` sub-fields, `mace`) are kept as `legacy_*`. They used to be dropped, or to crash menus.
- **Player id changed:** if exactly one saved profile has the same name and its owner is not online, it is moved to the new id, along with its playtime. A copy is kept as `bak:idchange:<old id>`, and no duplicate is left. With two or more matches nothing is guessed, and the admin is told.
- **Repair of earlier losses:** an *empty* saved profile whose player still has progress in one of the automatic backups gets it back on load (newest backup first). Unlocks earned since are kept. Players reset by an admin are skipped (admin log, plus the new `resetAt` marker).
- **Playtime:** an unreadable value is never overwritten or deleted. It is retried, and a non-number value is copied to a backup first.
- **The storage key decides ownership.** A damaged `id` field no longer makes saves go to another key (which created duplicates).

### Data
- **`pre_v2_7_1` backup:** every profile exactly as stored (raw text), plus every playtime value (`pre_v2_7_1_playtime`). It is written once per world, **before** V2.7.1 changes anything, and listed in `/admin` → Backups. If it cannot be written, the bulk migration is skipped: profiles are only written when they change in play. The backup is tried again on the next start.
- No new data version (still 28) and no profile fields removed. New optional markers: `resetAt`, `recovered`, `prevIds`.

### Admin
- **`/datacheck [player]`** (admin only, read-only) shows:
  - storage readable or not, profiles on disk / loaded / updated / new;
  - which backups exist, and save counts (ok / failed / retrying / blocked);
  - unreadable profiles, and profiles that were moved or restored;
  - for one player: profile found, on disk, data version, migrated this start, last save and missing fields.
  
  No ids or stats are shown beyond names.

### Export as .txt (investigated)
- The stable Script API available in Minecraft Education (`@minecraft/server` 2.6.0, `server-ui` 2.0.0) has **no file or download API**; `@minecraft/server-net` / `server-admin` are Bedrock Dedicated Server only. **A real `.txt` download is not possible**, and no unsupported API was used.
- Instead, the export help now says how to keep a code: paste every copy box into Notepad (one per line) and save it as `.txt`. Codes and books from V2.3 to V2.7.0 still import unchanged.

### Tests (371, all passing)
- `tests/persistence.test.mjs` (new, 15 tests):
  - Runs the **complete add-on** with a world that persists between processes, so one process is one game session.
  - Covers the V2.3.0 / V2.6.0 / V2.7.0 → V2.7.1 upgrades (every stored value compared, backup checked for an exact copy), and 5 repeated reloads (no drift).
  - Covers create / change Elo / leave / reload, two players in one session, and disconnect + rejoin.
  - Covers the reproduced read-failure case, write failures, damaged and unreadable values, a changed player id (unique name and ambiguous name), backup recovery, and an admin reset not being undone.
- `tests/v271.test.mjs` (new, 13 tests): the guards in `data.js` / `playtime.js`, diagnostics, and a fully played profile staying under the 32 767-character property limit.
- **Not tested in Minecraft Education.** There was no single-player or multiplayer test in the game: see MIGRATION.md for what to check.

## v2.7.0 "Massive Content Expansion & Gameplay Overhaul"

New kits with passive perks, real killstreaks, 13 quests, 17 titles, lobby trails and win celebrations. Everything from V2.6 is kept, and the Elo maths is unchanged. Full design reference: [KITS_V2.7.md](KITS_V2.7.md).

### Data
- Migration step `dataVersion` 27 → **28**. A **`pre_v2_7`** backup of every profile is written first (once per world, listed in `/admin` → Backups).
- New profile blocks, both written on first use (absent = nothing yet):
  - `feats`: killstreak records, kits with a legit kill, flawless duel wins, ended 10+ streaks;
  - `fx`: unlocked and equipped trails and celebrations.
  
  A value with a damaged type is kept as `legacy_feats` / `legacy_fx`.
- Elo, per-kit Elo, the Water Clutch rating, tiers, kills, playtime, quests, titles, flashes, companions, variants, layouts and secrets are unchanged (tested end to end through `data.js`).
- `/admin` reset keeps trails and celebrations (they are unlocks). Killstreak records are stats and are reset.
- **Export / import:**
  - `feats` and `fx` are carried. Imported killstreak records are capped by the imported kills and duel wins.
  - Merges keep the best of both and union the unlocks. The destination's equipped trail and celebration win.
  - The 17 V2.7 titles are never copied: they are re-earned from quests and achievements in the destination world.
  - V2.6 and older exports still import, and importing again writes nothing.

### Kits (20 → 25)
- **Assassin** (Backstab), **Paladin** (Valor), **Berserker** (Bloodlust), **Tidecaller** (Undertow), **Ranger** (Fleet Foot). Each has one small passive perk that only works in FFA, duels and Practice.
- The kit menu marks them **NEW** and shows the perk before you pick.
- Old kit ids are unchanged.
- Tidecaller tridents are cleaned up on refill, arena exit and by a 15 s sweep, so there are no duplicate Loyalty tridents and none left lying around.
- Perks never shorten an effect the target already has, and never overwrite an effect owned by an FFA event.

### Killstreaks
- These are legit FFA kills in one life. Farmed, unrated and self kills, combat logs, bots and duels never count, and the same victim counts once per 90 s.
- Milestones at 3 / 5 / 10 / 15 / 20 / 25 / 30, then every 5. They are announced from 5 and get a capped burst plus your celebration from 10.
- "X ended Y's n killstreak" is announced from 5.
- Records are kept on the profile and shown on the profile page.
- The old `ranking.js` streak call-outs, which counted farmed kills, are replaced. The Elo `streak` / `bestStreak` counters are unchanged.

### Quests and titles
- 13 quests in 4 new lines: Warpath, Mastery, Wanderer and Legends. Every quest now shows a difficulty, up to **Legend of the Arena** (Legendary).
- New objective types: killstreak, kit variety, flawless duel win, rated Water Clutch landing, parkour route, Netherite Boss win, and kills at low health.
- Quest details now list companion, trail and celebration rewards.
- 17 titles: 11 from quests, 4 achievements (Warlord, Godlike, Kit Master, Streak Hunter) and 2 secrets.

### Cosmetics
- **Trails:** Petal (free), Melody, Spark, Splash, Ember and Soul. They show in the lobby and AFK garden only.
- **Celebrations:** Confetti, Thunderclap, Tidal Burst, Firestorm and Starfall. They play on duel wins by kill and 10+ killstreaks, and are skipped during a Victory Flash.
- New menu: book → Cosmetics → **Trails & Celebrations**.

### Fixes
- **Transformed pets keep their owner.** A cured zombie villager or a mob struck by lightning is adopted by the same owner, or removed if that owner left. V2.6 swept it as a stray or left it in the arena.
- **Tipped arrows** show as arrows in the layout editor.

### Other
- **Tests:** 343 automated tests (V2.6: 318). New: `v27`.
- The validator checks the trail and celebration particle and sound ids, and expects 25 kits.

## v2.6.0 "Ultimate Full Polish Update"

Polish and bug fixes. No new modes and no balance changes. Everything from V2.5 is kept. Full details are in [KIT_AUDIT_V2.6.md](KIT_AUDIT_V2.6.md).

### Data
- Migration step `dataVersion` 26 → **27**. It adds **no** fields: only the version is stamped. A **`pre_v2_6`** backup of every profile is written first (once per world, listed in `/admin` → Backups).
- Elo, per-kit Elo, Water Clutch rating, tiers, kills, playtime, quests, titles, flashes, companions, variants, layouts and secrets are unchanged (tested end to end through `data.js`).
- Kit ids are unchanged.

### Victory Flashes
- **Limb animations.** The killer and the actor play real head, body, arm and leg animations, from a new resource-pack file (`animations/flash.animation.json`, generated from `flashanims.js` by `tools/gen-flash-anims.mjs`). All 8 flashes have their own moves and finale. Every strike's contact frame lands on the victim's reaction.
- The bodies are reset to rest at the end. If the server refuses an animation, the flash still plays (one warning in the log).
- **Ending:** one standard fade on every flash (hold 0.25 s). Everyone is put back under the black, and the camera is released 3 ticks later, still under it.
- The V2.5 backup camera reset 20 ticks later is **removed**, because it could cut a rank-up cinematic or an event camera. A flash never clears the camera of a player in a rank-up cinematic.
- **Victim release:** a victim who joins FFA or a duel, or moves more than 12 blocks away during a flash, is let go. V2.5 kept teleporting them back and then sent them to the lobby.

### Animal kit
- **A1** The zombie villager egg (`zombie_villager_v2`) is now adopted. V2.5 left it ownerless, so it could hurt its owner and was never removed.
- **A2** A fast second egg no longer overwrites the first one hatching.
- **A3** The 3-mob cap counts eggs still hatching.
- **A4** When two owners hatch the same mob side by side, each gets their own.
- **A5** Pets are pointed at a real opponent when they spawn and when a hit is refused. In Practice that is your own bot.
- **A6** You can't hit your own pet, so it can't turn on you. Enemies can still hit it.
- **A7** A spawn egg used on a mob (an ownerless, uncapped baby) is refused in fights.
- **A8** The cleanup finds pets lost by `/reload`, jockey chickens and stray arena mobs, never lobby mobs.
- **A9** Your own witch's potions skip you.
- **Refill eggs:** a kill refill only gives the eggs still allowed by the cap, so eggs no longer pile up while pets are alive.

### Crystal kit and explosions
- **Kill credit for explosions.** A kill made only with crystals or anchors credits the player who set it off: the last player to hit the crystal, otherwise the one who placed it. When one crystal sets off another, the credit carries over. For an anchor, it is the player who clicked it while charged (`blastcredit.js`). There is no credit for hurting yourself, and the same-arena rules still apply.
- **Practice pits:** a crystal or anchor blast marks the pit for a rebuild, so the next player no longer gets a crater.

### Other
- Both pack names show the right version (they still said v2.4.0).
- **Tests:** 318 automated tests (V2.5: 276). New: `v26-flash`, `v26-animals`, `v26-kits` and `v26-migration`.

## v2.5.0 "Map expansion + Water Clutch"

A new lobby area (the **Annex**) and a new rated game mode, **WATER CLUTCH**. Everything from V2.4.1 is kept. The existing lobby isn't rebuilt: it only gets two gates in its south wall, patched in place.

### Data
- Migration step `dataVersion` 25 → **26** (additive, idempotent). A **`pre_v2_5`** backup of every profile is written first (once per world, listed in `/admin` → Backups).
- New field `secret.eggs` (annex secrets found, default `[]`).
- `clutch` (Water Clutch stats) and `pk` (parkour best times) are **not invented**. They are written the first time a player plays, so "absent" means "never played". A damaged value is kept as `legacy_clutch` / `legacy_pk`.
- Elo, per-kit Elo, tiers, kills, deaths, playtime, quests, titles, flashes, companions, variants and layouts are unchanged (tested).
- New server setting `clutchEnabled` (missing = on).
- **Export / import:**
  - Exports carry the Water Clutch block, training record, parkour bests and secrets. V2.4.x and V2.3 exports still import.
  - The **rated** Water Clutch block (rating, peak, wins, losses, streaks) is chosen **as a whole** by the import policy (skip / replace / higher rating), so ratings and records are never mixed between worlds. A side with no rated attempts always loses to one with attempts.
  - The training record and parkour times keep the best of both. Secrets are unioned.
  - Importing the same export again writes nothing.

### The Annex (lobby expansion)
- A 93×61 park **south of the lobby**, through **two new gates** in its south wall (x −20 and x +20). It is a separate build unit: a lobby rebuild never touches it, and an annex rebuild never touches the lobby. It's built once on the first start of V2.5, with progress shown to admins, and `/setup force` rebuilds it as well.
- **Areas:**
  - **Hall of Fame** (north wall): Water Clutch Top 10, server records (highest WC rating, longest clutch streak, most clutches, most training clutches) and parkour records.
  - **Water Clutch arena** (centre): Towers **A** and **B**, each a sealed glass shaft with 4 lanes (5×5, 40 blocks), the **WATER CLUTCH** NPC, a rules board and a live board showing who is dropping and the queue.
  - **Stands** (slab rows) and the **Sky Deck**, a viewing platform 16 blocks up over the stands. A lodestone **lift pad** takes you up after a short stand (with a cooldown), and a second one brings you back down. The deck rail has an invisible barrier above it.
  - **Training tower** (west): 4 lanes and the **WC TRAINING** NPC.
  - **Cosmetic showcase** (north-west pavilion): every title with its colour and requirement, the companion on a pedestal, the 8 Victory Flashes shown as small particle wisps (only while someone is nearby), and a **COSMETICS** NPC that opens the book page.
  - **Parkour garden** (east): **Easy**, **Medium** and **Hard** routes with checkpoints, a timer on the action bar and personal bests. The Hard route ends on the Sky Deck bridge (and taking the shortcut from the deck gives no time). The **PARKOUR** NPC shows the routes and records.
  - **South garden:** trees, benches, lanterns and paths, plus **three secrets** (find them all for the new **Explorer** title).
- Lit paths with glowing guide lines from both gates to the arena, landmark signs at each gate, and a wall with an invisible barrier above it all around. The tests check that there are no holes in the floor, no way out, no unreachable area, every parkour jump is possible, and every teleport spot is standable.
- The annex is still the lobby: no damage, no PvP, lobby hotbar, `/spawn` and `/afk` work as normal.

### WATER CLUTCH (new game mode)
- **Queue:** the WATER CLUTCH NPC or `/wc`. With 2 or more players it waits up to 10 s for more (max 4), then starts at once when full. Two matches can run at once (towers A and B); a third group waits.
- **Start:**
  - Every player gets their own lane, on a start platform exactly **40 blocks** above the pad. All lanes are identical.
  - The inventory is cleared and you get **exactly one water bucket**. Survival mode, full health, no effects.
  - Movement and jump are **frozen** and the position is held during a **big 5-second countdown** with instructions and sounds. The bucket is refused until the drop.
- **DROP!** Every platform of the tower is removed in the same tick, and everyone is released together.
- **Water:** only inside your own lane, only below the start height.
- **Verdicts:**
  - **Success** = down on the pad, in water, and no fall damage for 6 ticks.
  - A fall-damage event or a dry landing is a **miss**.
  - Damage is cancelled on the towers, so nobody dies.
- **Rating** (separate from Elo): **+5** for a clean landing, **−20** for a miss, starting at 1000, floor 0. It also tracks peak, wins, losses, attempts, success rate and streaks.
- **Results:**
  - A green "CLUTCH!" or red "SPLAT" title with distinct sounds and particles.
  - A results list to everyone in the match, with each player's ±rating, plus an end summary.
  - About 3.5 s later everyone is back on the arena floor in Adventure mode with the lobby hotbar, and a **Queue again** prompt opens.
- **Fairness and safety:**
  - Leaving **before** the drop (`/spawn`, disconnect) is never rated, and the match goes on for the others.
  - Leaving **after** the drop counts as a miss, so −20 can't be dodged by logging out.
  - An admin cancel, disabling the mode, a park rebuild or "no landing within 10 s" voids the attempt: nobody is rated.
  - A match whose script tick keeps failing (20 errors in a row, 1 s) is aborted the same way: not rated, everyone sent back.
  - One verdict per player (the first one wins), and a match pays out exactly once.
  - A once-a-second safety net returns anyone left in Water Clutch mode without a drop, or teleported out of the park by something else, with their lobby hotbar and the right game mode.
  - After a restart, every lane is reset (no stale water, platforms back) and players join at spawn as normal.
- **Leaderboard and profile:** WC Top 10 in the Hall of Fame, the live board at the towers, the Water Clutch line on `/stats` and the profile page.
- **Clutch Master** title: 25 rated clean landings.
- **Admin:** `/admin` → Game modes → Water Clutch on / off. Turning it off cancels running matches with no rating.

### Training
- `/wctrain [height]` or the WC TRAINING NPC. Heights 8, 16, 24, 32 and 40 blocks.
- After each landing you're dropped again automatically (1.5 s).
- Feedback after every drop: CLUTCH! / SPLAT! with the reason (no water, too late / missed the pad), "new best!", and your training successes, success rate and best height on the action bar.
- Hotbar: bucket, **compass** (change height), **feather** (drop again now), **red dye** (leave).
- Training records attempts, successes and best height, and **never** changes the rating. After 5 drops in a row without using the bucket, training ends and you're returned to the floor.

### Commands
- `/wc [join | leave | train]`, `/wctrain [height]`, `/parkour [quit | times]`.
- The help pages, the lobby menu and the profile include the new modes.

### Fixes found while testing V2.5
- Training: a trainee moved out of the park by something else mid-drop now also gets their lane cleared (it was only marked free, so stale water could stay for the next trainee).
- Water Clutch: a match or training drop whose tick keeps throwing is now ended after 1 s instead of being retried forever (players could have stayed stuck on a tower).

### Testing
- 276 automated tests (237 from V2.4.1, all still passing, plus 39 new):
  - geometry of the whole annex (walkability from both gates, sealed lanes, identical lanes, no holes, no escapes, reachable secrets, parkour difficulty and jump distances),
  - the pure Water Clutch logic (matchmaking, simultaneous release, first verdict wins, pays once, void rules, landing judge, rating, leaderboard order),
  - parkour and secrets logic,
  - V2.4.1 → V2.5 and V2.3 → V2.5 migration, plus export / import,
  - **runtime simulations** of the real modules on a simulated engine: a full match, disconnects before and after the drop, `/spawn` and admin cancel, a match whose tick keeps failing, disabled mode, training, the safety net, two matches with 8 players at once, the lift, secrets and a full parkour run.
- The validator now also checks every block, item, particle, sound and texture id of the annex and Water Clutch.
- **Not tested in Minecraft yet** (see the release notes for the multiplayer test list).

## v2.4.1 "Polish from real multiplayer testing"

Fixes and polish after the first real Minecraft Education multiplayer session on V2.4.0. The confirmed-working Mace kit, water/lava bucket placement and the liquid reset on death were left untouched.

### Data
- Migration step `dataVersion` 24 → **25** (additive, idempotent). A **`pre_v2_4_1`** backup of every profile is written first (once per world, listed in `/admin` → Backups). V2.3-shaped data still gets the `pre_v2_4` backup.
- New fields: `cos.companion` / `cos.companions` (always added), and `spear` (written only once a player picks a Spear variant). A damaged `spear` value is kept as `legacy_spear`.
- Spear layouts use the existing `layouts` map with keys `spear:<variant>`. FORMER GOD is a normal title unlock. ADMIN is never stored.
- Elo, kills, deaths, playtime, tiers, Mace variants and layouts, quests and flashes are unchanged (tested).
- Export/import carries the Spear variant and companions. Unlocks are merged and local choices win. The ADMIN title is never imported, and a non-admin can never equip it from an import.

### Titles
- **ADMIN** is a selectable title in the Titles menu for recognised admins only. They can equip, unequip and switch it like any other title. It is never listed for anyone else, never stored, and can't be forged with an edited profile or an import. Admin **permissions are unchanged** and don't depend on the title.
- **No automatic suffixes.** The overhead tag is `[TIER] Name` with the equipped title on its own second line. With ADMIN equipped it is one line: `[ADMIN] [TIER] Name` (rainbow). The admin glow only shows when ADMIN is equipped.
- **FORMER GOD** (new, permanent): unlocked the first time you hold a Top 3 Elo spot. It needs at least 10 games and a board of at least 5 players, so 3 players can't all become gods. Existing Top 3 holders get it on the next leaderboard refresh.
- The live **#1 Champion / #2 Contender / #3 Challenger** titles still follow the position and stop showing when it is lost.
- **Veteran** is now a permanent playtime achievement (10 h total) instead of a "most playtime" leaderboard title. If you already had it equipped, it stays valid.
- The Titles menu lists role, live, unlocked and locked titles, each with its state and requirement.

### Kit editor and layouts
- **Select → slot → confirm** editor (book → Kit Layouts → kit → item → slot → Confirm). It swaps when the slot is taken and saves instantly, so it's the reliable main path.
- **Drag & drop** is optional now. It saves after every inventory change (instead of every 40 ticks), and each stack is followed by a hidden lore tag, with a fallback to the item id near its last slot. Items can't be lost or duplicated.
- **Per-variant layouts:** Mace PERMA ELY / FIREWORKS / NO ELY and Spear PERMA ELY / FIREWORKS / NO ELY each have their own layout and their own RESTORE DEFAULTS.

### Spear variants (new)
- **PERMA ELY** (elytra, no rockets, no limit), **FIREWORKS** (elytra + 64 rockets, ~25 s of gliding, a legit kill restores it) and **NO ELY** (the exact pre-V2.4.1 Spear kit and the default).
- You pick the variant when you choose Spear. It can be changed in the book (Kit Variants), is saved per player and comes back after death, refill and restart. It shares the Mace variant code. Spear never gets a mace, and its spears, enchantments and abilities are unchanged.

### Victory Flashes
- **Bottom-screen prompt:** "VICTORY FLASH AVAILABLE / SNEAK TO ACTIVATE (2.4s)" above the hotbar, counting down. It disappears on activation or expiry and never shows for farmed kills. The window is now **3 s** (was 2 s). The trigger is still Sneak only.
- **Killer movement:** the killer now dashes, glides, hops and poses in stages (one teleport per tick, `tryTeleport` with `checkForBlocks`, so never into walls). They are put back on the **exact** spot and rotation afterwards.
- **Victim reactions:** turns to face the killer, steps back, dodges, staggers, gets knocked away or launched, lands, spins, shakes its head and vanishes. Directions always point away from the killer.
- **VFX for all 8:** coloured particles via Molang `variable.color`, impact sounds, dash trails, camera shake and transitions. Each flash is distinct. There is a per-flash and per-tick particle budget (tested) and every id is checked against the vanilla lists.
- **OOH A BUTTON:** the killer walks to the button and presses it. The victim shakes its head, steps back and dodges, then three multi-colour **confetti bursts** go off in every direction, with toast, chicken-plop and bell sounds. The victim spins, then vanishes.
- **Fix:** a victim who disconnected during a flash stayed marked as "in a flash" until the world restarted, which made them unhittable after rejoining. That flag is now released.

### Cosmic transformation
- The transformation is staged: energy gathers inward, the player **rises** about 2.2 blocks while slowly turning (staged `tryTeleport`; a ceiling just stops the rise), hovers while rings tighten, then there's a final coloured burst and a white flash.
- Control is restored at power start, as before (plus exit, end and restart recovery). The abilities and rules are unchanged.

### Black hole (Supernova)
- New look: a dark sphere shell, two tilted rings rotating in opposite directions (purple), spiral arms falling **inward**, and it grows, pulses and collapses. That's at most 44 particles per frame, drawn every 2 ticks (the shell every 4).
- A miss that flies out of the arena now shows a 1.5 s visual-only collapse at its final spot, with no pull or damage there (the rules are unchanged). Hits and misses inside the arena open the real hole as before.
- Damage, pull, radius and duration are unchanged (`radius 10, pull 0.7, coreDamage 2`).

### Cosmetics
- New **Cosmetics** page in the book: Titles, Victory Flashes and Companions, each with equipped, unlocked and locked status plus requirements. The book now shows Quests, Cosmetics, Kit Variants (Mace + Spear), Kit Layouts and Help & Settings, with Back everywhere.
- **TOJI WORM** (new, cosmetic): an original little worm companion (own model, texture and wiggle animation), unlocked by finishing THE ONE WHO LEFT IT ALL BEHIND. Existing finishers get it on join. It follows you in the lobby and AFK garden only, and is removed in fights, during flashes, on leave and after restarts. It can't be hit and blocks nothing.

### Tooling and tests
- `tools/validate.mjs` checks every particle and sound id (flash scripts and literal ids in all scripts) against the vanilla lists in `tools/vanilla-particles.txt` and `tools/vanilla-sounds.txt`.
- New `tests/v241.test.mjs`. Flashes run on a simulated tick queue, so killer moves, reactions, particles and the cleanup really execute in the test.

## v2.4.0 "Quests, Victory Flashes & Kit Control"

### Data (first priority)
- Versioned, additive, idempotent migration (`dataVersion: 24`) with a `pre_v2_4` backup first. New profile fields: `cos`, `quests`, `layouts`, `secret`, `mace`, plus `settings.questHud` and `settings.watchFlashes`. Damaged fields are kept as `legacy_*`. See MIGRATION.md.
- `restoreBackup` and `importProfile` also apply the V2.4 defaults, so restoring a V2.3-era backup gives complete profiles.
- Export/import:
  - The new fields are exported, and V2.3 exports still import.
  - Imports are cleaned: unknown ids and dynamic titles are dropped, and layouts are validated (slots 0–35, no duplicate targets).
  - Unlocks are merged for existing players, while local choices win.
  - Repeat imports write nothing, and Undo reverts the merges.

### Mace kit
- Enchanted diamond armour on every variant. Same maces, enchantments and abilities.
- Variants:
  - **PERMA ELY:** the elytra is repaired before it can break, with no rockets and no "20s" label.
  - **FIREWORKS:** 64 rockets and a full elytra. The drain is calculated so the whole bar lasts 25 s of gliding (`(432-1)/25 ≈ 17.2`/s, vanilla 1/s plus script). A legit kill restores it; farmed kills don't.
  - **NO ELY.**
- You choose the variant when picking Mace. It can be changed in the lobby, is stored per player and is restored after death, reset and every refill.

### Kits
- **Layout editor** per kit and per Mace variant:
  - Inventory drag and drop: items are locked to the inventory, autosave every 40 ticks, finish by double-sneaking, `/layout done`, `/spawn` or joining a game. It times out after 5 min.
  - Or a pick-item → pick-slot menu.
  - RESTORE DEFAULTS. No duplicate slots. Applied on every give and refill. Event items, armour and the offhand are never moved, and the fight-item purge skips the editor.
- **Potion effects survive kill refills** with their exact remaining time. Duplicates are not stacked, and instant effects and kit-owned effects are not copied. Event-owned effects (Murderer Strength, Sniper Jump Boost) are excluded and stay the event's job.
- **Trapper:** sand and netherrack added. Falling sand is journalled at its landing cell (`trackFallingBlock`), so cleanup on death, disconnect, combat log, forfeit, leave and restart removes it where it landed. Another living Trapper's cells are never touched, and the v2.2.1 lava fix is unchanged.

### Bucket bug (root cause)
- Admins entering a fight from the lobby stayed in Adventure mode, so Bedrock rejected the liquid and returned the bucket. `shouldSetGameMode` now switches them to the fight's game mode; only admins in Creative are left alone.
- `bucketCandidates` judges every cell Bedrock may fill (replaceable plants in place, waterloggable blocks for water only, the clicked face).
- A short "fresh placement" guard stops the Trapper repair loop from reverting new placements.
- Players are told why a denied bucket was denied. Liquid cleanup is **not** disabled: placements are still tracked per owner.

### Quests
- 10 quests in 4 lines: starter, THE ONE WHO LEFT IT ALL BEHIND, CLOCKED OUT, and the secret REDACTED (BUTTON LOVER).
- **Interface:** the lobby Quest Book (available, locked, active, done, with objectives and progress); `/quest`, `/quest start <id>`, `/quest progress`, `/quest cancel`; and a top-right tracker (RP UI override, best effort) that can be turned off.
- **Anti-exploit:**
  - Only rated kills count, and the same victim counts at most once per 120 s.
  - Duels count only when finished by kill, knock-off or boxing hits.
  - Rewards are granted exactly once (`claimed`), including through imports.
- **Persistence:** progress is stored in the profile and survives death, disconnect, restart, kit change and updates.

### Titles and cosmetics
- Quest and achievement titles. Dynamic **#1 Champion / #2 Contender / #3 Challenger** (Elo) and **Veteran** (playtime), refreshed every 10 s with leaderboard tie order and lost with the position.
- Titles show on a line above the tier tag, in profiles, in the lobby and on the boards.
- **Victory Flashes:**
  - **Trigger:** sneak within 2 s of a legit kill in FFA or Duels.
  - **Cinematic:** a camera sequence for killer and victim; nearby players see the world effects.
  - **Fairness:** one flash per arena, and both players are untouchable and unable to attack. There is a hard timeout.
  - **Recovery:** a journal plus startup sweep and join cleanup.
  - **Flashes (8):** Final Spark (free), Afterimage Blitz, Severing Clash, Domain Breaker, RATIO TECHNIQUE, COLLAPSE, FOUR BLACK FLASHES and OOH A BUTTON. All are original.
- **Secret lobby buttons** (red, green, blue) are placed at random free spots in different lobby areas and journalled. Pressing all three completes BUTTON LOVER, rewarding the title BUTTON MAN and the flash OOH A BUTTON.

### Menus
- The lobby book opens the **V2.4 hub**: Quests, Titles, Victory Flashes, Mace Variant, Kit Layouts and Help & Settings. Every page has Back. The profile shows title, quests and flash.

### Unchanged
- Everything from V2.3.0, including the 8 events, export/import, Trapper restore, the lava fix, Elo, tiers, leaderboards, podiums, HUD, NPCs, bots and admin tools.

### Tests
- 204 automated tests (38 new: `tests/v24.test.mjs`, `tests/v24-transfer.test.mjs`, plus 2 sand cases in `tests/v221.test.mjs`). Typecheck and validator clean. All are simulated with stubbed APIs; none are in-game.

## v2.3.0 "Portable Save Transfers & Minigame Events"

### New: `/export` and `/import` (MADHUP only, re-checked on every step)
- **Export** contents: every profile (Elo, per-kit Elo, tier data, kills,
  deaths, wins, losses, streaks, placement, practice record, preferences),
  playtime and the server settings.
  - Also stores the format version, the add-on version, the date, a label and
    a checksum.
  - Exporting never writes to the world.
- **The format is a code, not a file.** The stable Script API has no file
  access, and server-net / server-admin are BDS / beta only. The pipeline is
  JSON -> LZ compression (URL-safe) -> parts `TP1.<id>.<i>.<n>.<crc32>.<data>`.
  Parts go into Book & Quills, 100-character copy boxes or the content log.
  The Structure Block can turn a chest of books into a real `.mcstructure` file.
- **Import:**
  - Reads books, paper or pasted parts, in any order and over several sessions.
  - Validates every part and every profile. Damaged profiles are skipped and
    listed; a newer export format is refused.
  - Runs old-schema profiles through the same migration as world data.
  - Shows a preview, takes the conflict policy, asks for confirmation, writes
    the `before_import` backup, then writes. Undo is available.
- **Safety:**
  - Players are matched by name, never by id (ids collide between worlds).
  - Unknown players are restored under a temporary id and linked on first join.
  - Repeating the same import is a no-op: same data, and playtime is the max
    of the two values, never the sum.
  - Map config is never touched, and settings are imported only when asked.

### New: FFA minigame events
- **Scheduling:**
  - A random gap of 5–10 minutes, one event at a time, a 5 s announcement.
  - Runs in the busiest FFA arena with at least 2 players.
  - Never in Duels or Practice, and never the same event twice in a row.
  - Only players in the arena at the start take part.
  - Admin control: `/event` and *Admin panel -> Events* (on/off, start any
    event, stop).
- **NUKE / ELO NUKE:**
  - An obsidian bunker (5×5, or 7×7 with a 3-wide door) with a 4-block corridor
    facing the centre. It is always reachable, and the entrance can be guarded
    or blocked by players.
  - Players outside after 10 s are eliminated; totems are removed first.
  - NUKE: the last damager gets 0.3×. ELO NUKE: unrated, minus 50–100 Elo,
    never below 0.
  - The site is snapshotted with a structure and restored afterwards, also
    after a restart. Blocks and buckets inside the bunker area are refused.
- **MURDERER:** Strength V for 20 s; kills give 0.4× (winner and loser).
- **SNIPER:**
  - A bow (Power V, Infinity) for 30 s; any arrow from the sniper is lethal.
  - A raised shield is broken instead, and blocks the shot.
  - Jump Boost V; kills give 0.35×.
- **FLOOR IS LAVA:**
  - 5 wind charges each. Lava fills air from the floor up, one layer every 50
    ticks, up to 7 layers.
  - Vanilla lava and fire damage is replaced with a steady 2 hearts per second.
  - Lava is drained in slabs at the end, and live Trappers' lava is re-placed.
  - The Trapper liquid cleanup and the FFA sweeper wait until the event has
    drained the arena.
- **WARDEN "BOBBY":**
  - A 150-HP Warden at the centre for 20 s. The killing blow, or the last
    hitter within 5 s, gets +30 Elo once. Drops are removed.
  - It is removed at the end and after a restart.
- **BOUNTY:**
  - A `$ BOUNTY` name-tag line and a red marker for one player.
  - A hit passes the bounty on (1 s cooldown). The holder at the end gets +20,
    once; it is lost if they die or leave.
- **COSMIC TRANSFORMATION:**
  - The inventory, armour and effects are snapshotted.
  - A 3.5 s cutscene: frozen movement, a free orbit camera with a fade, and
    particles, light and sound for everyone nearby.
  - Then 20 s in dyed violet "star-woven" armour (an original design).
  - Powers:
    - **Mass Sink:** thrown, damage plus heavy knockback, 3 s cooldown.
    - **Orbital Sword:** one use, 6 hearts plus a launch.
    - **God Counter:** a 3 s window in which attackers are flung away.
    - **Supernova:** ends the mode. A direct hit eliminates the target, and a
      black hole forms even on a miss, pulling only players in that arena,
      clamped inside its walls.
  - Elo: the Cosmic player gets +2 for finishing and no kill Elo during it.
    The killstealer gets 0.3× plus Slowness II for 10 s, and the top damage
    dealer gets 0.6× (via a bonus win with no stats change and anti-farm
    applied). All paid once.
- **Leak protection:**
  - Event items carry an event lore line and are locked in the inventory.
  - They are stripped at the end and on arena exit, death, leaving, respawn
    and after a reload.
  - The kit refill after a kill hands event items and powers back.
  - Event Elo goes through the normal rules: the placement period gives no
    event Elo, the floor is 0, and anti-farm applies.

### Other
- A one-time "what's new" message on join.
- validate.mjs also checks every event item id and the bunker block ids.
- 166 tests in total: 20 for transfers and 32 for events.

## v2.2.1 "Trapper lava fix"

### Fixed: a Trapper's lava stayed in the arena after they died
- **Exact bucket tracking.** The bucket event can only *guess* where the
  liquid lands; on plants the guess doesn't know (dry grass and similar),
  waterloggable blocks or odd faces, the real lava cell was never journaled.
  It then survived the Trapper's death, and in FFA the sweeper could even
  remove a *living* Trapper's lava. Now the clicked block and its neighbours
  are checked right after the placement and the cell that really became lava
  / water / powder snow is journaled. If the Trapper's life already ended in
  that moment, the liquid is undone straight away.
- **Immediate liquid cleanup in every mode.** When a Trapper's life ends, all
  lava, water and powder snow around everything they touched is removed at
  once: sources *and* flowing lava, so nothing slowly drips on. This runs in
  **FFA, Duels and Practice** for every way a life can end: death,
  disconnect, combat log, forfeit, `/spawn`, leaving, switching FFA arena.
  (Duel arenas are still also rebuilt after the match.)
- **Owner-aware.** Another *living* Trapper's lava (exact cell), the lava
  flowing from it, their water and their blocks are kept until their own life
  ends. If both Trappers changed the same cell, the dead one's lava there is
  removed and the cell stays the living one's. The map's own water (ponds) is
  never removed.
- **Practice:** between rounds (same pit) the Trapper's area now also gets
  the blueprint repair, not only when you leave practice.
- If the area isn't loaded the cleanup is queued, saved in the world and run
  as soon as it is (also after a restart).
- 22 new tests (`tests/v221.test.mjs`) drive the real Trapper code against a
  simulated world: every mode × every exit, the original wrong-guess bug, two
  Trappers side by side, a shared cell, the map's pond and unloaded chunks.
  114 tests in total.

## v2.2.0 "Playtest Feedback & Improvements"

### Admin: edit any player's Elo, online or offline (MADHUP only)
- New */admin → Edit Elo* button, and *Edit Elo* on every player page.
  - Search by username: exact name, the start of it, or part of it. If
    several saved players match, a list opens (online ones marked). Offline
    players work because profiles are saved in the world.
  - Choose the **overall** Elo or one **kit's** Elo, then **set an exact
    value**, **add** or **subtract**.
  - Input is validated: whole numbers only, exact values 0–5000, results are
    kept within 0–5000 (the confirmation says when that happens).
  - A **confirmation** shows player, online/offline, *before → after* and the
    tier change. Nothing is saved before *Apply*. The value is re-read at
    confirm time, so an Elo change during the form isn't lost.
  - Leaderboards, sidebar, podium mannequins, the name tag and tier update
    **immediately**. An online target is told about the change.
  - The last 50 edits are kept (`tpvp:adminlog`) and the newest are shown under
    *Data & barriers*.
- Commands: `/setelo <player> <elo>` and `/resetstats <player>` now work for
  **offline** players and ask for confirmation; new `/addelo <player> <amount>`
  (negative subtracts). All three are **MADHUP only**, checked in the script,
  and no longer need operator permission. Before, they were operator-only and
  online-only.
- *Reset stats* (panel and command) also works offline and is logged.

### Leaderboard hall: podium mannequins
- The #1 / #2 / #3 podium now has **mannequins of the current top 3**. They use
  the same stable custom NPC entity as the menu NPCs: immune, they can't move
  or be pushed, and they have no AI apart from looking at players.
  - Skin: built-in Steve or Alex, picked from the player's name, so the same
    player always looks the same.
  - Armour per place: gold (#1), iron (#2), copper (#3), with a different
    sword each and particles above their heads.
  - The name tag shows rank, tier badge, name and Elo. It updates with the
    leaderboard (every kill, admin edits, every 30 s). An empty place shows
    `???`.
  - Click (or punch) one to open that player's profile.
- The podium got a stage: a trim, lanterns and floor lights.

### Readable leaderboards and boards
- Name-tag text has a fixed size (no API can scale it), so readability comes
  from placement. Every board was checked and moved so its **lowest line is
  just above head height (2.4–3.8 blocks)** and its top ends by about 6.5
  blocks, instead of 9–14 blocks up:
  - Top Elo, Top Kills, Most Playtime: lowered and moved 2 blocks closer to
    their backdrops;
  - FFA info, kits 1/2, rules, tier ladder (it used to float above the
    pillars), Boss Slayers, Difficulties, practice info, welcome sign and gate
    signs (now hang under the arch).
- The black backdrops were lowered to match: hall boards end at 8 instead of
  12–13; the FFA, kits and rules boards were shortened as well.
- The lobby is updated **in place** (revision 3): only the boards and podium
  are re-placed, so there is no full rebuild and nobody falls.

### Stats bar moved to the top, with a toggle
- The lobby stats line (tier | Elo | K/D | W/L | playtime) used the action bar
  just above the hotbar, on top of the held item's name, e.g. the sword's
  *Duels (use)*. The resource pack now moves the action bar to the **top
  centre** (`ui/hud_screen.json`, which only changes its anchor and offset).
- Extra safety (and the fallback if a client ignores the UI file): the line
  pauses while any menu is open, for 2.5 s after a hotbar slot change (when the
  item name pops up), and while another notice is showing.
- **Toggle:** the new **spyglass** in lobby slot 7, `/hud`, or *Help &
  Settings → Stats HUD*. It is saved per player (`settings.hud`, default on).

### Trapper: lava buckets (and other kit items) no longer survive
- Every death, `/spawn`, forfeit, disconnect and combat-log path already
  cleared the inventory, but Bedrock can hand items back a few ticks after a
  respawn. One confirmed gap: a player joining while the lobby was still
  building (first start, or a lobby update after a restart) wasn't cleaned
  until the build finished.
- Now:
  - **Lobby inventory guard:** players in the lobby or the AFK garden may only
    hold lobby items. Anything else (lava/water/powder-snow buckets, empty
    buckets, cobblestone, pistons, weapons...) is removed at 3, 20 and 60
    ticks after arriving (including the cursor slot, via `/clear`) and then
    checked every second.
  - Joining while the lobby builds cleans the inventory immediately.
  - Admins in Creative build mode are left alone.

### Trapper redstone: pistons, sticky pistons and observers everywhere
- **Why they were missing:** V2.1 gave pistons, sticky pistons and observers
  only in Duels and Practice. Pistons move blocks without any player
  break/place event, so the restore journal couldn't see the moved blocks, and
  FFA maps are never rebuilt. Nothing in the protection code blocked them; the
  kit simply didn't include them in FFA.
- **Fix: blueprint repair.** Every arena is generated from a deterministic
  build plan, so the original block at any position can be recomputed. When a
  Trapper's life ends in FFA, the area around everything they touched is
  compared with the plan and every block that differs is put back. The area is
  padded by 8 blocks, or 27 if they fired a piston (a 12-block push plus the
  head, chained once). The work is spread over ticks (`system.runJob`).
  - This also repairs lava + water cobblestone/obsidian and anything moved by
    pistons.
  - Positions another live Trapper is keeping, and their whole area, are
    skipped; they are repaired when that Trapper's life ends.
  - Repair areas and queued repairs are saved, so a restart finishes them.
  - Duel and practice arenas are still rebuilt from the plan after the match.
- The kit now has sticky pistons ×4, pistons ×4 and observers ×4 in **every
  mode**, plus comparators ×2, stone buttons ×4, target blocks ×2 and redstone
  blocks ×2 (repeaters, torches, levers, pressure plates, tripwire hooks,
  dispensers and trapdoors were already there).
- Deliberately **not** included:
  - slime and honey blocks: piston flying machines can carry blocks across
    the whole arena, outside any bounded repair area;
  - TNT: explosions.

### Data
- New one-time backup `pre_v2_2`. The only profile change is the additive,
  idempotent `settings.hud` default. Playtime is untouched. See
  [MIGRATION.md](MIGRATION.md).

### Tests
- 92 automated tests (was 69). New `tests/v22.test.mjs` covers:
  - Elo search, validation and maths;
  - command permission checks;
  - podium placement against the real lobby build;
  - every board's height, and that no board sits inside a block;
  - the in-place lobby update;
  - HUD rules and the RP UI file;
  - the lobby inventory guard;
  - Trapper kit contents;
  - the blueprint against the real FFA maps.

## v2.1.0 "Playtest Overhaul"

### Critical fixes
- **Barrier gaps (pearls into the void).**
  - Root causes:
    - open arena bottoms;
    - round floors with gaps at the corners;
    - padding gaps between sections;
    - silent holes where `fillBlocks` skipped unloaded chunks (`ignoreChunkBoundErrors`).
  - Every arena, plus the AFK garden, is now a **sealed 2-block-thick barrier box**. It covers the walls, corners, edges, ceiling and a floor 12 blocks below the arena, made of overlapping slabs.
  - Barriers are placed **last**.
  - After every build and rebuild, each barrier position is checked and any hole is patched, with up to 4 attempts that reload the region in between. An arena that can't be verified is not opened.
  - A flood-fill unit test proves there is no air path out of any map or variant.
  - New admin button: *Verify arena barriers*.
- **Sumo deaths.**
  - Falling 2 blocks below the platform loses the round. This is registered directly, because sumo players take no damage and the old kill was blocked.
  - The match is best of 3. Both players are teleported back, frozen, re-kitted and the next round starts.
  - The winner gets duel Elo exactly once. A per-round lock and a `rewarded` flag prevent double results.
- **Boxing (punch mode).**
  - First to **50** hits by default; admins can choose 30 or 50.
  - Only landed melee punches count; wind charges and projectiles don't. Each punch counts once (9-tick per-attacker dedupe).
  - Both players see a live `Hits: x / 50 | Them: y` counter.

### Kits
- All 20 kits were redesigned. Each has its own role and loadout, and they are no longer copies of each other.
  - Inspiration: Ash Blast's Bedrock PvP maps (Elytra Mace, Spear, NethPot one-click kits) and Java practice networks. Ideas were adapted, not copied.
- **Netherite armour is never enchanted; diamond armour is always enchanted.** `tools/validate.mjs` and the tests enforce this.
- **Every kit has wind charges.** Mace, Spear, SMP and Diamond SMP carry 3 or more stacks.
- Every normal kit fills at least half of the inventory with useful items. Sumo and Boxing are the exception: their rules forbid weapons and healing.
- **Mace kit: Elytra.**
  - About 20 s of flight: it comes with 21 durability, and vanilla elytras use 1 per second.
  - A script backup counts gliding time and only ever *lowers* durability, so repairs and swapping can't extend it.
  - It is restored only by a new life or a legitimate FFA kill. Farmed kills don't count.
- **New: Animal Kits** (their own page).
  - Plain diamond armour, a diamond sword, wind charges and 2 spawn eggs of one mob you choose, from 13 non-boss, non-overpowered mobs that exist in 26.32.
  - Wolves are tamed to you. Your mobs never hurt you and their kills count as yours.
  - At most 3 mobs alive at once. They are removed when your life ends.
- **New: Trapper** (its own page).
  - Blocks, pickaxe, redstone, levers, pressure plates, tripwire hooks, dispensers, trapdoors, scaffolding, webs, powder snow, lava and water.
  - Pistons and observers are given in Duels and Practice only, because those arenas are rebuilt.
  - Trappers can mine the map in their own arena, down to 1 block below the floor.
  - Every change is recorded in a journal and restored when the Trapper's life ends: death, `/spawn`, disconnect, combat log, or map/kit switch.
  - The journal is saved in the world, so a crash or restart restores the blocks on the next start.
  - Two Trappers never undo each other's live traps. Limit: 600 blocks per life.
- **Kit menu.**
  - A Normal Kits page, plus *Animal Kits »* and *Trapper »* pages.
  - Every button shows the kit's role and an equipment preview.
  - The Trapper page shows the full item list.

### Tiers and placement
- **LT5 now starts at 900.** The whole ladder moved down 200 with the same order and gaps, so nobody was demoted.
- New players start in placement: Unranked until their first 10 kills, then rated from 750.

### New features
- **`/afk`** (and a cherry-sapling lobby item): a small, protected cherry garden with a pond, benches and lanterns.
  - Nobody can attack or be attacked there.
  - It can't be used in combat, in a game, or while a duel is starting.
  - Leave with `/afk`, `/spawn` or the clock item.
- **Lowfire** (resource pack): the fire textures are moved 7 of 16 pixels down, so burning covers much less of the screen.
  - Same size, frames and animation. No PBR and no mechanics change.
  - Side effect: fire blocks and burning mobs also look lower.
- **Water buckets** work where the kit allows them, only inside your own arena, and never in the lobby or the AFK garden.
  - The barrier box is liquid-tight.
  - FFA sweeps liquid sources (flowing water dries up by itself). Duel and practice arenas are rebuilt.

### Combat
- **Attribute-swap window widened modestly,** from 1 to 2 ticks (≤ 100 ms).
  - A new **slot-spam guard**: more than 2 hotbar changes in 6 ticks means no swap bonus.
  - The damage math and "one hit per switch" are unchanged.
  - See [ATTRIBUTE_SWAPPING.md](ATTRIBUTE_SWAPPING.md).

### Maps
- Every arena is rebuilt once inside its sealed box.
- Solid ground reaches all the way to the barrier, so there are no ledges to pearl past.
- Decoration:
  - Colosseum: gardens, lanterns and solid stands;
  - Forest Ruins: wildflowers;
  - Nether Citadel: soul lanterns;
  - Sumo: a froglight underside.
- The lobby is not rebuilt.

### Data
- Profiles are migrated **additively and idempotently**. A `pre_v2_1` backup is written first.
- Admins can back up and restore under *Data & barriers*.
- Unreadable profiles are preserved.
- See [MIGRATION.md](MIGRATION.md).

### Tests
- 69 automated tests (run on every release build). New ones cover:
  - kit rules;
  - Sumo and Boxing rounds and double-reward guards;
  - the elytra budget;
  - the swap spam guard;
  - AFK rules;
  - Lowfire textures;
  - barrier flood-fill for every map;
  - end-to-end V2 → V2.1 migration.
- The end-to-end migration test caught a real bug before release: a recursive `tierOf`.

## v2.0.0
Hub lobby, Practice vs AI, combat logging, `/admin`, playtime, rank effects, icon fix, attribute-swap documentation, and release builds through GitHub Actions.

## v1.0.0
MCTiers-style Elo tier add-on: FFA, duels, 20 kits, tiers HT1–LT5.
