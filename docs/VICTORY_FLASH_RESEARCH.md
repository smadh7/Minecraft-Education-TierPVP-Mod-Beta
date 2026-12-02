# Victory Flash: research report and V2.10 design

Target: **Minecraft Education 26.32**. Stable APIs only: `@minecraft/server` 2.6.0 and `@minecraft/server-ui` 2.0.0. No experiments, no browser, nothing that only works in Bedrock.

Edu 26.32 runs on the Bedrock 26.30 engine: server 1.26.32, protocol 1002, "adds Bedrock 26.0–26.30 features" (minecraft.wiki, *Minecraft Education 26.32*). Edu 26.33 (28 Oct 2026) is a bug-fix release, so everything below should apply to it too.

**How evidence is labelled:**

| Label | Meaning |
|---|---|
| **A** | Confirmed for Edu 26.32: a stable API in the module version we ship, or an engine feature present in the 26.30 engine Edu is built on, with no Edu exclusion. |
| **B** | Should work by the evidence, but **needs an in-game test in Education**. |
| **C** | Not supported. |
| **D** | Bedrock-only, experimental, or not confirmed for Edu at all. |

**Caveat that covers this whole report:** none of the in-game claims here have been tested in Minecraft Education by me. Automated tests run against a simulated engine. Earlier release notes saying flashes "work" do not prove anything in-game either; they describe simulated runs.

---

## 0. The current system (V2.9.2) and why it feels underwhelming

**What exists:**
- `flash.js` runtime. After a legit kill, the killer has a 3 s window and presses SNEAK to start.
- 9 flashes, each 54–90 ticks.
- Free-camera shots with easing (`camera.setCamera("minecraft:free", …)`) and `camera.fade` colour fades.
- Staged teleports of the killer and the actor, one per tick, wall-checked.
- Limb animations through `Entity.playAnimation` with resource-pack animations (`flashanims.js`).
- World particles and sounds, a per-player fog backdrop (`skyframe.js`, uses `/fog`), and action-bar subtitles.
- A bottom-screen prompt drawn by a resource-pack HUD element that is keyed by a title marker (`§j§f§p`).
- Cleanup on every exit path: end, death, leave, timeout, restart sweep and join cleanup.

**Why it feels flat:**

1. **Everything happens *in the world*.** Particles are small at camera distance, the camera can't shake (`Camera.addShake` arrived in later modules, **not** in our 2.6.0), and FOV punches are risky (`setFov` has no documented reset in 2.6.0).
2. **Nothing happens *on the screen*.** There are no impact frames, colour cuts or graphic design, and the HUD (hotbar, hearts, crosshair) stays on top of the "cinematic".
3. **There is no framing.** There are no letterbox bars, so it reads as "the camera moved" rather than "a cutscene is playing".
4. **There is no way out.** A player who has seen it 50 times has to sit through 4.5 s every time.

**Limits that come from the game, not from the add-on:**
- Scripts cannot draw on the screen directly.
- Scripts cannot read a player's skin, so there is no real silhouette of the actual player.
- There is no render-to-texture.
- No custom UI screen can be opened over gameplay without pausing input (forms).
- There is no camera shake or post-processing in 2.6.0.

---

## 1. What Education 26.32 supports (A / B)

| Technique | Class | Evidence / note |
|---|---|---|
| Free camera with eased positions (`setCamera` "minecraft:free", `easeOptions`) | **A** (API) / B (look) | Stable in 2.6.0 typings; already used since V2.4. |
| Camera colour fades (`camera.fade` with in / hold / out + RGB) | **A** / B | Stable 2.6.0. |
| `camera.clear()` restore | **A** | Stable 2.6.0. |
| Spline camera paths (`camera.playAnimation`, CatmullRom / Linear) | **A** (API) / B | In the 2.6.0 typings; not needed for V2.10. |
| Player / entity animations via `Entity.playAnimation` with RP animations | **A** (API) / B (look) | Used since V2.6, with one warning if refused. |
| Hide / restore HUD parts (`ScreenDisplay.setHudVisibility(Hide/Reset, HudElement[])`) | **A** (API) / B | Stable 2.6.0. V2.10 hides hotbar, hearts, hunger, armour, crosshair, effects, tooltips, item text, paper doll, XP bar, air and horse health. It **keeps TouchControls**, because touch players need JUMP / SNEAK to skip. |
| Titles / action bar (`setTitle`, `setActionBar`) | **A** | Stable. |
| **Resource-pack JSON UI edits to the HUD** (`hud_screen.json` modifications, image / label controls, `#hud_title_text_string` bindings) | **B** | The in-game HUD is still JSON UI in the 26.30 engine: Mojang's bedrock-samples **v1.26.30.5** ships `hud_screen.json` with `root_panel` and `hud_title_text` / `#hud_title_text_string`. Ore UI replaced menus (play, settings, death and sleep screens), and those **cannot** be modded. Edu has the same Ore UI screens (minecraft.wiki, *Ore UI*). The add-on's quest tracker and flash prompt already depend on this technique; it still needs a confirmed in-game check. |
| Full-screen image controls (`size: ["100%","100%"]`) with alpha | **B** | Standard JSON UI; same dependency as the row above. |
| Animated UI images (`anim_type`: `flip_book`, `uv`, `offset`, `size`, `alpha`, `color`, `wait`) | **B** | Present in the vanilla 26.30 UI files (34 `flip_book`, 42 `offset`, 54 `alpha` animations). Start timing can't be reset per event, so V2.10 drives frames from the script instead (deterministic). |
| `world.afterEvents.playerButtonInput` (Jump / Sneak, Pressed) | **A** (API) / B | Stable 2.x. The Bedrock 1.21.50 notes say the input APIs are "*readable even if the player's input is disabled with input permissions*". That matters because the flash freezes movement. Already used for the SNEAK trigger. |
| `player.inputInfo.lastInputModeUsed` (keyboard / gamepad / touch hint) | **A** | Stable 2.6.0. |
| Input permissions (`setPermissionCategory`) | **A** | Stable; owned holds in `inputlock.js` since V2.8. |
| Custom slash commands (`/tpvp:skip`) | **A** / B | Same registry as every other `/tpvp:` command. |
| Particles / sounds by vanilla id | **A** | Checked against vanilla lists by `tools/validate.mjs`. |
| `/fog` push / remove per player | **B** | Used since V2.8. |

## 2. What is impossible or unreliable (C / D)

| Technique | Class | Why |
|---|---|---|
| Running HTML / CSS / JS in-game, or a browser overlay | **C** | The game has no web view for add-ons. Ore UI's web tech is internal and hard-coded. |
| Modifying Ore UI screens | **C** | Hard-coded; resource packs cannot change them. |
| Showing the *actual* defeated player (skin) in a texture | **C** | Scripts can't read skins, and there is no render-to-texture. V2.10 uses a generic blocky silhouette. |
| Post-processing (blur, chromatic aberration, screen distortion) | **C** | Not exposed to add-ons. |
| `Camera.addShake` / `stopShaking` | **D** | Only in later stable modules (2.9.0, Bedrock 26.40). **Not** in 2.6.0, so not used. |
| `camera.setFov` zoom punches | **D / B** | In the typings, but there is no documented reset, so a skip or abort could leave a zoomed FOV. **Not used.** |
| Server forms as an in-cinematic SKIP button | **C (for this use)** | Forms take focus and open as a menu over the scene. The "custom form via `#title_text` routing" trick is Bedrock JSON UI (D for Edu) and is still a modal screen. |
| A clickable custom HUD button | **C** | JSON UI can draw a HUD button, but the Script API can't receive its press. |
| Script-triggered JSON UI animation restarts | **D** | No stable way to fire a UI animation event from scripts. Frames are switched by script instead. |
| Hundreds of particles or entities for a "screen" effect | rejected | Expensive, invisible at distance, and it fakes a screen effect. Not done. |
| Experimental camera / UI APIs | **D** | Banned by the project rules. |

## 3. Can the HTML/CSS look be recreated?

**Not as HTML.** The *look* can be recreated as pre-rendered frames:

1. **Design prototype.** `docs/flash-fx-prototype.html` shows the look and timing in a browser using the real timeline module. It is a design tool only.
2. **Conversion.** `tools/gen-flash-fx.py` (Pillow, deterministic) bakes the frames into `packs/TierPVP_RP/textures/tpvp_fx/*.png`:
   - diagonal wipe in and out;
   - impact frame (black / white / red speed lines, with the centre kept clear);
   - three neon-strip sweep frames (yellow, hot pink, purple, cyan, red, white);
   - silhouette frame (black blocky player with a white rim on neon diagonals);
   - two geometric shard frames;
   - finish frame (neon corners, victory-pose silhouette and "VICTORY");
   - letterbox bars.

   All frames side by side: [flash-fx-preview.png](flash-fx-preview.png) (`--preview`).

   Each frame is 512×288 with flat colours, 1–12 KB each and about 46 KB in total.
3. **In game.** `hud_screen.json` gets one generated element, `tpvp_flash_fx`. Every image control shows when the current title contains its token. The script sends one title per frame change, with no per-tick loop.

**What is recreated:**
- neon strips;
- impact frames;
- diagonal cuts;
- geometric shapes;
- the silhouette (generic);
- the finishing pose;
- colour accents;
- letterbox;
- SFX sync, because frames are placed on each flash's own strike ticks.

**What is not recreated:**
- smooth 60 fps CSS motion (frames step every 2 ticks = 10 fps, by design and also gentler);
- the real character's silhouette;
- zoom / shake post-effects.

## 4. Best implementation (what V2.10 ships)

- **`scripts/flashfx.js`** (pure, no engine imports): frame table, per-flash impact cues, storyboard generator, title encoding, intensity, skip label and the HUD element generator. Tests compare `hud_screen.json` against it.
- **`scripts/flash.js`:**
  - on start, each viewer's HUD parts are hidden (journaled in `tpvp:flashhud`, so a restart or reconnect puts them back);
  - about 15–22 timed title updates per flash;
  - `endFx()` in `resetPlayer()` clears the overlay and restores the HUD on every exit path;
  - the existing 100-tick housekeeping clears any overlay that outlived its flash (it only looks at players who had one).
- **Title tokens** (invisible colour codes):

  | Token | Meaning |
  |---|---|
  | `§j§f§u` | Overlay marker; also hidden from the vanilla centre title. |
  | `§j§f§u§<code>` | Frame. |
  | `§j§u§b` | Bars. |
  | `§j§u§s` | SKIP label; the visible label text follows `§r`. |

- **Intensity** (Flash menu → "Screen effects"; `settings.flashFx`, absent = FULL, no migration):

  | Setting | Effect |
  |---|---|
  | FULL | Everything. |
  | SOFT | Letterbox, semi-transparent neon strips and finish only. No impact, silhouette or shard frames. |
  | OFF | No overlay and no HUD change: the classic V2.9 camera flash plus the SKIP label. |

  The setting is per viewer. It is carried by export / import.
- **Photosensitivity.**
  - At most 3 high-contrast frames in any 1-second window (WCAG 2.3.1 "three flashes"), enforced by a test for all 9 flashes.
  - No full-white frames.
  - Every frame lasts at least 2 ticks.
- **Fallback.** If a client ignores the resource-pack HUD, the action-bar subtitles still play, and the title would appear as a plain centre title (the same fallback as the V2.4.1 prompt).

## 4b. V2.11: an art set per flash

**What changed.** V2.10 drew the same neon strips, silhouette and impact frame for every flash. V2.11 renders an **own set per flash** (68 frames plus SOFT variants; `tools/gen-flash-fx.py`):
- its own palette and background;
- silhouette poses that act out the flash's real choreography from `flashscript.js`;
- its own impact style and finish.

The palette table and the frame list are in [CHANGELOG.md](CHANGELOG.md#v2110-victory-flash-every-flash-its-own-art-real-water-clutch-fix). Several frames are transparent overlays (speed lines, cracks, vignettes), so the real scene stays visible underneath.

**Silhouette system, evaluated:**

| Option | Verdict |
|---|---|
| Sprite sheet / flipbook (JSON UI `uv` animation) | Rejected. It runs on the client's clock; the script can't start, stop or sync it to a hit tick. It would drift under lag. |
| Scripted frames (one PNG per pose, switched through the title channel) | **Chosen.** Every pose lands on the exact server tick of its hit. Cost: one title update per pose, about 8–12 per flash. |
| Entities / custom models | Rejected. Extra entities per flash, and skins can't be read. |
| HTML/CSS | Prototype only (`docs/flash-fx-prototype.html`); Minecraft can't run it. |

**TRAIN CHOKE and the real train.** `TRAIN_WINDOW` = ticks 22–62: no overlay frame may be drawn while the scripted train passes, which a test enforces. The overlay only frames the build-up (grab, lift, hold, glare) and the slam / finish afterwards. The train itself is the unchanged in-game train.

**Particles (resource pack, `tpvp:` namespace):**
- `rubble`: COLLAPSE, at most 10 emitters.
- `bh_core` and `bh_disc`: the COSMIC black hole, 2 layers every 4 ticks.
- `crimson_splat` and `crimson_burst`: the dark-red impact, FULL only, per viewer.

The black hole is **layered 2D billboards**, not a 3D model. Depth comes from a dark core with disc layers in front of and behind it, and from the disc's rotation.

**Photosensitivity (V2.11 rules, measured from the PNGs):**
- at most 3 flash onsets per second, at least 5 ticks apart;
- flash frames last 2–4 ticks;
- near-white pixels ≤ 25 %;
- a full-screen frame that is bright (luminance ≥ 0.35) or red (≥ 3 % saturated red) counts as a flash;
- SOFT drops every hit and wipe frame.

**Skipping** is now a per-player permission, ALLOW SKIPPING VICTORY FLASHES (`settings.flashSkip`, absent = allowed). The skip grace is about 1 s (`SKIP_GRACE` 20 ticks). A view of at least 20 ticks (`WATCHED_TICKS`) counts as "watched" for Flash Elo.

**Additional in-game checks for V2.11:**
- the TRAIN CHOKE overlay is gone for the whole train pass;
- `tpvp:` particles render in Education;
- COLLAPSE rubble is visible;
- the black-hole disc rotates;
- the crimson splat fades within about 1 s;
- with skipping off, JUMP / SNEAK do nothing.

## 5. Storyboard

T = flash length. Times are in ticks; this example is spark, 54 t. Every flash uses its own cue ticks (`FX_CUES`).

| Ticks | Frame | Purpose |
|---|---|---|
| 1–4 | cut_a → cut_b (diagonal wipe, neon edge) | Transition in. Letterbox from tick 1 on. |
| 10 | (SKIP label appears) | Grace over. |
| hit (24) | impact | First contact. Lands on the flash's strike sound. |
| +2 … +7 | neon_a → neon_b → neon_c | Neon sweep across the screen. |
| gap | silhouette (≤ 8 t) | Black silhouette of the defeated player on neon diagonals. |
| big (38) | impact | Finishing blow. |
| +2 … +6 | shard_a → shard_b | Geometric break-away. |
| T−18 … T−4 | finish | Neon corners, victory pose, "VICTORY". |
| T−4 | standard end fade (black) | Unchanged from V2.6. |
| T−2 | overlay cleared, HUD restored on reset | Smooth return. |

The storyboard is short (whole flash ≤ 4.5 s), has no strobing, and never has two frames closer than 2 ticks.

## 6. How SKIP works

- **Input:** **JUMP or SNEAK**. That is Space or Shift on keyboard, the controller's jump / sneak buttons, and the touch JUMP / SNEAK buttons (touch controls are never hidden). There is also a typed fallback, **`/tpvp:skip`**.
- **Label:** the bottom of the screen (inside the lower letterbox bar) shows "SPACE or SHIFT – SKIP", "Tap JUMP or SNEAK – SKIP" or "JUMP or SNEAK – SKIP", chosen from `inputInfo.lastInputModeUsed`.
- **Grace:** 10 ticks (0.5 s) after the start. The SNEAK press that started the flash, or a jump held from the fight, never skips it. The label only appears once a skip is accepted.
- **Who it affects:** only the presser.
  - **Killer skips:** short black fade, back to their exact spot (if the scene moved them), input released, camera released under the fade, overlay cleared, HUD back. They are no longer "in a flash", so they can fight or be hit again at once. The scene is never moved again for them. **The victim keeps watching** to the normal end.
  - **Victim skips:** released and sent home at once (the normal end behaviour, early). A mannequin stand-in takes their place, so **the killer keeps watching** (no stand-in if the actor had already vanished).
  - **Both skip, or the only viewer skips:** the flash ends at once through the normal `restore()` (props, button, stand-in, flags).
- **Never touched:** kill, rewards, Elo, killstreaks and quests (all settled before the flash starts), and the other participant.
- **Never a cutscene:**
  - `cutscenepolicy.isSkippable()` is an allow-list with one entry (`victory_flash`).
  - The rank-up and Cosmic scenes, and any future **exclusive cutscenes**, are not skippable by design.
  - A press while the player is in the rank-up scene (`inCutscene`) or holds a Cosmic input lock is ignored.
  - `rankfx.js` and `events.js` are unchanged; tests check they never import the skip code.
- **Never stuck:**
  - The label is part of the overlay title, so every overlay clear removes it: end, skip, death, leave, arena exit, timeout and join cleanup.
  - The 100-tick housekeeping removes any leftover.
- **Flashes disabled:** a victim who turned off "Watch flashes" is never a viewer, so nothing changes for them.

## 7. Multiplayer and compatibility risks

| Risk | Handling |
|---|---|
| Title channel shared with the quest tracker / flash prompt | The quest tracker already waits while a player is flash-busy; `titleBusyUntil` is set too. Markers are distinct (`§j§t§q`, `§j§f§p`, `§j§f§u`). |
| Other packs that edit `hud_screen.json` | Only `modifications` (`insert_back`) plus our own named elements; the vanilla title gets one more hide condition. A pack that *replaces* `hud_title_text` bindings could show the title text as a centre title (cosmetic). |
| HUD left hidden | Journaled per player in `tpvp:flashhud` (cleared on restore); join cleanup and the startup sweep reset it. Only the elements we hid are reset (`Reset` with our list, not `resetHudElementsVisibility`). |
| Camera softlock | Unchanged V2.6 rules: release under the fade; never while another flash or a rank-up scene owns the camera. |
| Two arenas at once | Runs are independent; a skip only touches the run the presser is in. Tested. |
| Killer skips, then dies or leaves | The victim's viewing continues (guarded); before V2.10 a killer death always ended the flash. |
| Victim disconnects | Unchanged V2.4.1 behaviour: the flash ends cleanly. |
| Performance | No new interval. About 15–22 title packets per viewer per flash, 2 HUD calls, 2 small world-property writes, and 11 small textures (about 7 MB of GPU memory at most while visible). |
| Save data | No migration and no data-version change. A new optional `settings.flashFx` field; old profiles behave as FULL. Flash unlocks and other settings are untouched. |

## 8. In-game test list (Minecraft Education 26.32 / 26.33)

These need a real Education client; the simulation can't confirm them.

1. Resource pack HUD: during a flash preview (lobby → Flash menu → Preview), check:
   - letterbox bars, then the wipe, impact, neon sweep, silhouette, shards and finish frames appear full-screen;
   - no big centre title text appears;
   - the frames line up with the hits.
2. The HUD hides (hotbar, hearts, crosshair) and **comes back** after:
   - the end;
   - a skip;
   - a death mid-flash;
   - a disconnect and rejoin;
   - a world restart mid-flash.
3. The SKIP label appears at the bottom after about 0.5 s and is readable on a small window or tablet.
4. **Keyboard:** Space skips and Shift skips. The Shift press that *starts* a flash does not skip it.
5. **Controller:** jump and sneak skip.
6. **Touch (iPad / Chromebook touch):** the JUMP / SNEAK buttons are visible during the flash and skip. If not, `/tpvp:skip` works.
7. **Killer skips** (two players, FFA): the killer is back on their spot and can move and fight; the victim still sees the scene to the end and is sent home.
8. **Victim skips:** the victim is sent home at once; the killer sees a stand-in finish the scene.
9. **Both skip:** the flash ends; no stand-in, train car or button is left.
10. Skipping during the rank-up title scene or the Cosmic event scene does nothing.
11. Intensity SOFT / OFF behave as described; the setting survives a rejoin and an export / import.
12. Photosensitivity sanity check on a large screen: nothing strobes.
13. Two arenas flashing at the same time; FFA, Duels and Practice; flash cooldowns, kill rewards, Elo, killstreaks and quests are unchanged.
14. Another resource pack that modifies the HUD loaded together with TierPvP still shows the stats bar, quest tracker, prompt and overlay.

## Sources

- Minecraft Education changelog (edusupport.minecraft.net, article 360047556451): 26.32 released 5 Aug 2026; 26.33 bug-fix release 28 Oct 2026.
- minecraft.wiki, *Minecraft Education 26.32*: built on Bedrock 26.0–26.30, protocol 1002.
- Mojang/bedrock-samples tag **v1.26.30.5** (`resource_pack/ui/hud_screen.json`, `server_form.json`, `ui_common.json`): HUD still JSON UI; `root_panel`, `hud_title_text`, `#hud_title_text_string`; UI animation types.
- minecraft.wiki, *Ore UI*: Ore UI screens are hard-coded and can't be changed by resource packs. Edu uses Ore UI for some screens (new world, death, sleep).
- wiki.bedrock.dev, *Intro to JSON UI*: JSON UI is being deprecated in favour of Ore UI (a long-term risk for every HUD mod, this one included).
- minecraft.wiki, *Bedrock Edition 1.21.50 / development versions*: input APIs (`playerButtonInput`, `InputButton`) are readable while input permissions are disabled.
- `@minecraft/server` 2.6.0 typings (`node_modules/@minecraft/server/index.d.ts`): Camera, ScreenDisplay (`setHudVisibility`), HudElement, InputInfo; no `addShake`.
- jaylydev Script API docs (latest): `Camera.addShake` only in later modules (2.9.0 / 26.40).
