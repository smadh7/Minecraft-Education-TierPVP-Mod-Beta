# Attribute swapping in Tier PvP

This page explains how Tier PvP copies Java Edition's **attribute swapping** on
Minecraft Education / Bedrock. It covers what the code does now, how close it is
to Java, and what can't be copied exactly. It also lists possible accuracy
improvements and says which ones are switched on.

> **Short version:** in Java, if you switch hotbar slot and attack in the same
> tick, the hit uses the old item's **damage and charge** but the new item's
> **enchantments and behaviour**. Bedrock doesn't do this on its own. Tier PvP
> watches your hotbar every tick. When a hit lands inside the swap window, it
> changes the hit's damage so the result matches Java. **V2.1:** the swap window
> is the same tick or up to **2 ticks** later (≤ 100 ms; it was 1 tick in V1/V2).
> A slot-spam guard stops hotbar mashing from earning a bonus.

Code: [`scripts/combat.js`](../packs/TierPVP_BP/scripts/combat.js) handles
detection and applying the damage change. [`scripts/swapmath.js`](../packs/TierPVP_BP/scripts/swapmath.js)
holds the pure math, which is unit-tested in `tests/swap.test.mjs`. The settings
are in `CONFIG.attributeSwap` in [`scripts/config.js`](../packs/TierPVP_BP/scripts/config.js).

---

## 1. What Java actually does

1. The Java client sends two packets in the same tick: *"selected hotbar slot changed"*,
   then *"attack entity"*.
2. The server handles both before its next player tick. The attack is
   calculated straight away:
   * **Attack damage** and **attack speed** come from the player's *attribute
     modifiers*. Those modifiers are only refreshed for the new item on the
     **next player tick**, so the hit still uses the **old ("from") item's
     damage** and its **attack-strength charge**.
   * **Enchantments and item behaviour** are read from the item that is in the
     hand right now, the **"to" item**. That covers Sharpness, Breach, Density,
     Wind Burst, Fire Aspect, Knockback, the mace smash, and an axe disabling a
     shield.
3. On the next tick the server notices the main-hand item changed. It resets the
   attack-strength timer and applies the new item's modifiers.

The attack-strength (cooldown) multiplier is `0.2 + 0.8 × c²`, where
`c = ticksSinceReset / (20 / attackSpeed)`, capped at 1. The timer resets when
you **swing** and when the **main-hand item changes**.

Common swaps this allows:

| Swap | What you get |
|---|---|
| Sword → Axe | Sword damage at sword charge (0.65 s), plus the axe's shield-disable |
| Sword → Breach mace | Sword damage, plus the armour-ignoring Breach effect |
| Axe → Density/Wind Burst mace | Axe damage, plus the mace smash and its enchantments |
| Anything → Fire Aspect / Knockback item | Old damage, plus the new item's enchantment |
| Spear lunge swaps | Spear charge damage, plus the other item's enchantments |

## 2. What Bedrock does by default

Bedrock has **no attack cooldown**, and every hit uses whatever is in your hand
when the hit is processed. Base damage, enchantments and behaviour all come from
that one item. A swap-hit on Bedrock is simply a normal hit with the "to" item.
For example, sword → axe deals axe damage, and sword → mace deals mace damage.

## 3. How Tier PvP emulates it

### 3.1 Detecting the slot switch

Two things record what each player holds (`observeHeld` in `combat.js`):

* a `system.runInterval(..., 1)` check that runs **every tick** for every player
  who isn't in the lobby, and
* the stable `playerHotbarSelectedSlotChange` after-event, as a backup.

The swap record (`session.swap`) stores:

| Field | Meaning |
|---|---|
| `slot`, `item` | slot and item currently held |
| `heldSince` | tick when this item was selected |
| `swapTick` | tick of the last hotbar slot change |
| `swapFrom` | item held *before* that change |
| `swapFromHeld` | how many ticks the "from" item had been held, i.e. its charge time |
| `consumedSwap` | the `swapTick` already used by a swap-hit, so one swap counts once |

If the **same slot** gets a **different item** (you ate your last gapple or threw
your last potion), that is **not** a swap. Like Java, the charge timer just
resets.

### 3.2 Detecting the attack

The correction runs in `world.beforeEvents.entityHurt`. This is the only stable
place where the damage can still be changed (`ev.damage` is writable), and it
only counts melee damage (`entityAttack` with no projectile). In `swapDelta`
there are two cases:

1. **Same-tick swap:** the live `selectedSlotIndex` differs from the recorded
   slot. This means the switch packet arrived *before* the attack in this tick
   and the per-tick check hasn't seen it yet. This is the exact Java case.
2. **Within the window:** the last recorded swap was at most `windowTicks` ago
   and hasn't been used yet.

### 3.3 The swap window (V2.1: 2 ticks + slot-spam guard)

`CONFIG.attributeSwap.windowTicks = 2` means the hit must land **in the same tick
as the switch, or at most 2 ticks (100 ms) after it**.

| Version | Window | Notes |
|---|---|---|
| V1 / V2 | 0–1 tick (≤ 50 ms) | Same as Java for players with perfect packet timing |
| **V2.1** | **0–2 ticks (≤ 100 ms)** | Widened modestly after playtester feedback |

Why it changed: Bedrock clients send input on their own timing, and on Education
networks (school Wi-Fi, LAN hosts) the switch packet and the attack packet often
arrive one or two ticks apart, even when the player pressed them together.
Playtesters asked for a slightly more forgiving window, because swaps that felt simultaneous often did not count.
Two ticks absorbs that jitter. It is still far too short to switch and then
click "at leisure": a human double-input takes 100 ms or less only if it is one
intentional motion.

What did **not** change:
* the damage math (section 3.4): same charge curve, same cooldowns, same penalty;
* **one hit per switch**: a switch is consumed by the first hit inside the window;
* changing the item in the same slot (eating, throwing a pot) is never a swap.

**Slot-spam guard (new).** A wider window could be abused by mashing number keys
or the scroll wheel while attacking, hoping a switch lands inside the window by
luck. Every hotbar change is timestamped. If a hit comes after **more than 2 slot
changes within the last 6 ticks** (`spamMaxSwitches = 2`, `spamWindowTicks = 6`),
the hit gets **no swap bonus**. A *negative* correction (swapping too early or
to a weaker item) still applies, so spamming is never better than not swapping.
A normal "switch → hit → switch back" is 1 change before the hit, plus the
switch back afterwards, so it is never flagged.

Tuning (in `CONFIG.attributeSwap`): set `windowTicks` back to `1` for the V2
timing. Raise `spamMaxSwitches` if legitimate players get flagged.

### 3.4 Damage and charge math

Bedrock has already applied the "to" item's full base damage, enchantments,
Strength effect and crit. Tier PvP only corrects the **base damage part**:

```
fromDamage = BASE_DAMAGE[from] × (0.2 + 0.8 × c²)
c          = clamp(swapFromHeld / CHARGE_TICKS[from], 0, 1)
delta      = fromDamage − BASE_DAMAGE[to]
ev.damage  = max(0, ev.damage + delta)
```

* `BASE_DAMAGE` uses **Bedrock's** base damage table. Bedrock's
  numbers are slightly different from Java's (diamond sword 8 vs 7), and the
  correction has to fit in with Bedrock's own damage pipeline.
* `CHARGE_TICKS` uses Java's cooldowns. Sword 13 ticks (1.6 speed). Axe
  20/23/25 ticks (diamond+netherite+gold / iron / wood+stone+copper). Pickaxe 17.
  Shovel 20. Trident 19. Mace 34. Spear 20. Fist and other items 5.
* With `penalty: true` (the Java-accurate default), swapping to a **weaker**
  item, or swapping before the first item is charged, deals **less** damage,
  just like Java. This is what stops the technique from being free.
* Each swap can only power **one** hit (`consumedSwap`).

**Worked example.** You hold a diamond sword for 15 ticks (fully charged),
switch to a Breach IV mace, and hit in the same tick.

Bedrock calculates a mace hit: base 6 + Breach behaviour (+ smash if falling).
The correction adds `8 × 1.0 − 6 = +2`, so the hit uses **sword damage (8)** with
**mace Breach** on top. That matches Java.

If you had only held the sword for 5 ticks, the charge factor is
`0.2 + 0.8 × (5/13)² ≈ 0.32`. The correction is `8 × 0.32 − 6 ≈ −3.4`, so the
hit is much weaker. That also matches Java.

### 3.5 How enchantments and abilities interact

| Effect | Comes from | Why it's right |
|---|---|---|
| Base damage | **from** item (corrected) | Java uses the old attribute modifier |
| Charge / cooldown | **from** item (how long it was held) | Java's attack-strength timer hasn't reset yet |
| Sharpness / Smite / Bane | **to** item (Bedrock applies it) | Java reads enchantments from the item in hand |
| Breach / Density / Wind Burst | **to** item (Bedrock applies it) | Item behaviour comes from the item in hand |
| Mace smash bonus | **to** item | same |
| Axe shield-disable | **to** item (Bedrock behaviour) | same |
| Fire Aspect / Knockback | **to** item | same |
| Strength / Weakness | both sides cancel out | the effect is on the player, not the item |
| Crits | Bedrock's crit on the final damage; the correction itself isn't multiplied (see 5.2) | |

## 4. How close this is to Java

**Exactly the same as Java:**
* which properties come from which item (damage and charge from "from";
  enchantments and behaviour from "to")
* the charge curve `0.2 + 0.8c²` and Java's per-weapon cooldowns
* the penalty for swapping too early or to a weaker item
* one hit per swap
* changing the item in the same slot is not a swap

**Close, but not exact:**
* **The swap window.** Java means the same server tick. Tier PvP V2.1 allows the
  same tick or up to 2 ticks later, to make up for Bedrock packet timing. A
  slot-spam guard stops this from being abused (see 3.3).
* **Damage numbers.** These use Bedrock's base damage and armour formula. In
  Java's Bedrock-equivalent terms a sword → mace swap is right, but the absolute
  numbers are Bedrock's.

## 5. Remaining limits

1. **Misses can't be detected.** Java resets the charge timer on *every* swing,
   even one that hits nothing. The stable Bedrock API has no "arm swing" event,
   only hits (`entityHurt`, `entityHitEntity`). Swinging at air before a swap
   therefore doesn't reduce the charge.
2. **Crits aren't scaled.** Java multiplies the swapped base damage by 1.5 on a
   crit. Tier PvP adds the correction after Bedrock has already applied its
   crit, so the correction isn't multiplied.
3. **Enchantment scaling by charge.** In Java, Sharpness-style bonus damage is
   multiplied by the charge factor (linearly). Bedrock always adds the full
   bonus. This only matters when you swap *before* the "from" item is charged.
4. **Strength isn't charge-scaled.** Java's Strength is part of the attack-damage
   attribute, so an uncharged hit also weakens Strength's bonus. On Bedrock,
   Strength is always applied in full.
5. **Bedrock's normal hits have no cooldown.** Tier PvP does not add a cooldown
   to ordinary hits. That would change every fight, not just swaps, and Bedrock
   players aren't used to it. The cooldown only matters as the "from" charge
   when you swap.
6. **Server ticks only.** Everything is measured in 20 TPS server ticks. If
   Education's host lags, the window in real time gets longer. The same is true
   of Java.

## 6. Accuracy improvements looked at in V2

The V2 brief said to improve accuracy **without changing difficulty or timing**,
and **not to replace** the working V1 code. So the default behaviour is exactly
V1. The improvements below are **optional settings, off by default**:

| Setting (`CONFIG.attributeSwap`) | What it does | Effect on difficulty | Default |
|---|---|---|---|
| `resetChargeOnAttack` | The "from" charge counts from whichever is later: when the item was selected, or the last landed hit. This copies Java's reset on swing for hits (misses still can't be detected) | **Harder** for spam swap-hits. Fully charged single swaps don't change | `false` |
| `scaleDeltaOnCrit` | Multiplies the correction by 1.5 on a falling crit (falling, not on the ground, not in water, not sprinting) | Slightly **stronger** crit swaps, like Java | `false` |

Ideas that were rejected:
* **Making the window 0 ticks.** This would be harder than Java on Bedrock's
  network (see 3.3).
* **Re-implementing enchantment and Breach maths in script.** Bedrock already
  applies the "to" item's enchantments correctly. Copying them in script would
  count them twice and could drift from vanilla.
* **A global attack cooldown.** This would change every fight (see 5.5).

How to turn a setting on: edit `scripts/config.js` inside the behaviour pack (or
in this repo, then run `npm run build`). Set the value to `true`, then reload the
world. Run `/reload` if cheats are on.

## 7. Practice bots

Hits on practice bots use the same correction (`applySwap` in `combat.js`), so
you can practise swaps against the AI. Practice never changes Elo.

## 8. Testing

* `tests/swap.test.mjs` tests the charge curve, cooldown lookup, sword → mace,
  axe → sword, the penalties and the window maths.
* In game, turn on **Swap hints** (Help & Settings book). The action bar then
  shows `Attribute swap sword > mace +2.0` whenever a swap is applied.
