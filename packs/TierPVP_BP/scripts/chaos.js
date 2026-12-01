// =============================================================================
//  V2.9.1 CHAOS orchestrator.
//
//  CHAOS runs EVERY other event of the registry (chaoslogic.CHAOS_PHASES) in
//  timed phases. Each kind runs as a CHILD event: its own kind / data /
//  special / death flags / rewards / end time, the arena, bounds and players
//  of CHAOS. The real event implementations are reused unchanged - the
//  orchestrator only
//    - starts the children of a phase and clamps their end time,
//    - fans the engine hooks (hurt, death, item use, projectiles, arena exit)
//      out to the live children,
//    - ends a child that ends itself (warden dead, special left, ...) without
//      ending CHAOS (events.js `finish`),
//    - cleans up between phases (event items, name-tag lines, event mobs),
//    - and ends every child, whatever happens, when CHAOS ends (admin stop,
//      watchdog, restart cleanup via the persisted state).
//  No new timers: everything runs from the event loop's tick.
// =============================================================================
import * as CL from "./chaoslogic.js";

/**
 * @param {any} api  helpers from events.js
 */
export function makeChaos(api) {
  const { KINDS, E, ticksOf, shout, title, sound, actionbar, playerById, stripEventItems, setTagLine, updateNameTag, removeEventEntities, readPersisted, arenaPlayers, mapOfArena } = api;

  const kidsOf = (ev) => /** @type {any[]} */ (ev.data.kids ?? (ev.data.kids = []));

  function report(ev, line) {
    shout(ev, `§5§lCHAOS §r§8| §7${line}`);
  }

  /** End one child (its own `end`, rewards paid once by the kind itself). Idempotent. */
  function endChild(ev, kid, reason) {
    if (kid.data.chaosEnded) return;
    kid.data.chaosEnded = true;
    try {
      KINDS[kid.kind].end?.(kid, reason);
    } catch (e) {
      console.warn(`[TierPvP] CHAOS ${kid.kind} end: ${e}`);
    }
    const kids = kidsOf(ev);
    const i = kids.indexOf(kid);
    if (i >= 0) kids.splice(i, 1);
    for (const id of kid.participants) ev.participants.add(id);
    if (reason !== "failed") ev.data.done.push(kid.kind);
  }

  /** Between phases: nothing of the finished phase survives into the next one. */
  function phaseCleanup(ev) {
    for (const p of arenaPlayers(ev)) ev.participants.add(p.id);
    for (const id of ev.participants) {
      const p = playerById(id);
      if (!p) continue;
      stripEventItems(p);
      setTagLine(p.id, undefined);
      updateNameTag(p);
    }
    removeEventEntities();
  }

  function startPhase(ev, i, t) {
    const ph = ev.data.plan[i];
    ev.data.phaseIdx = i;
    ev.data.mode = "phase";
    const players = arenaPlayers(ev);
    for (const p of players) ev.participants.add(p.id);
    for (const p of players) {
      title(p, `${ph.color}§l${ph.name}`, `§7CHAOS ${i + 1}/${ev.data.plan.length} - ${ph.line}`, 0, 50, 10);
      sound(p, "mob.wither.spawn", 0.8, 0.8);
    }
    report(ev, `§fPhase ${i + 1}/${ev.data.plan.length}: ${ph.color}§l${ph.name}§r §7- ${ph.kinds.map((k) => api.name(k)).join(" + ")}`);
    for (const k of ph.skipped) report(ev, `§8${api.name(k)} skipped: this map opts out of it.`);
    for (const kind of ph.kinds) {
      if (CL.NEEDS_TWO.includes(kind) && players.length < 2) {
        report(ev, `§8${api.name(kind)} skipped: needs 2+ players.`);
        ev.data.skipped.push(kind);
        continue;
      }
      if ((kind === "nuke" || kind === "elo_nuke") && readPersisted()?.bunker) {
        // The last bunker could not be restored yet (unloaded chunk): never snapshot over it.
        report(ev, `§8${api.name(kind)} skipped: the last bunker is still being restored.`);
        ev.data.skipped.push(kind);
        continue;
      }
      /** @type {any} */
      const kid = {
        id: api.seq(),
        kind,
        arenaId: ev.arenaId,
        arena: ev.arena,
        bounds: ev.bounds,
        start: t,
        end: t + 20,
        participants: new Set(players.map((p) => p.id)),
        deathFlags: {},
        damage: {},
        rewarded: {},
        data: { opts: kind === "elo_rain" ? { chaosPool: CL.CHAOS_RAIN_POOL } : undefined, chaosParent: ev.id, chaosLava: kind === "lava" },
      };
      kidsOf(ev).push(kid);
      let ok = false;
      try {
        ok = KINDS[kind].start(kid, players) !== false;
      } catch (e) {
        console.warn(`[TierPvP] CHAOS ${kind} start failed: ${e}`);
      }
      if (!ok) {
        endChild(ev, kid, "failed");
        report(ev, `§8${api.name(kind)} could not start here - skipped.`);
        ev.data.skipped.push(kind);
        continue;
      }
      if (kid.data.chaosEnded) continue; // ended itself during start
      kid.data.chaosHardEnd = CL.phaseEnd(t, ph.seconds);
      if (ph.seconds) kid.end = Math.min(kid.end, kid.data.chaosHardEnd);
    }
  }

  function nextPhaseOrFinish(ev, t) {
    const i = ev.data.phaseIdx + 1;
    if (i >= ev.data.plan.length) {
      ev.data.mode = "over";
      ev.end = t;
      return;
    }
    ev.data.mode = "gap";
    ev.data.nextAt = t + CL.CHAOS_GAP_TICKS;
  }

  /** Fan a hook out to the live children (copy: a hook may end its child). */
  function each(ev, f) {
    for (const kid of [...kidsOf(ev)]) {
      if (kid.data.chaosEnded) continue;
      try {
        f(kid, KINDS[kid.kind]);
      } catch (e) {
        console.warn(`[TierPvP] CHAOS ${kid.kind} hook: ${e}`);
      }
    }
  }

  return {
    endChild,
    start(ev, players) {
      const plan = CL.chaosPlan(mapOfArena(ev.arena)?.noEvents).filter((p) => p.kinds.length || p.skipped.length);
      const bad = CL.planProblems(CL.CHAOS_PHASES, Object.keys(KINDS));
      if (bad.length) console.warn(`[TierPvP] CHAOS plan problems: ${bad.join("; ")}`);
      ev.data.plan = plan;
      ev.data.kids = [];
      ev.data.done = [];
      ev.data.skipped = [];
      ev.data.phaseIdx = -1;
      ev.data.mode = "gap";
      ev.data.nextAt = ev.start + CL.CHAOS_GAP_TICKS;
      // Upper bound only (the run ends when the last phase is over), always under the watchdog.
      ev.end = ev.start + Math.min(CL.planTicks(plan), ticksOf((E.maxEventSeconds ?? 600) - 5));
      for (const p of players) {
        title(p, "§5§lCHAOS", `§7Every event, one after another - ${plan.length} phases`, 0, 50, 10);
        sound(p, "mob.wither.spawn", 1.4, 0.6);
      }
      shout(ev, `§5§lCHAOS: §r§7every event in §f${plan.length} §7phases (about ${Math.round(CL.planTicks(plan) / 1200)} min max). Events that clash never run together. ELO RAIN pays 5 Elo in total; the lava only rises half way and does no damage.`);
    },
    tick(ev, t) {
      if (ev.data.mode === "over") return;
      if (ev.data.mode === "gap") {
        if (t < ev.data.nextAt) return;
        const i = ev.data.phaseIdx + 1;
        if (i >= ev.data.plan.length) return nextPhaseOrFinish(ev, t);
        startPhase(ev, i, t);
        if (!kidsOf(ev).length) {
          phaseCleanup(ev);
          nextPhaseOrFinish(ev, t);
        }
        return;
      }
      for (const kid of [...kidsOf(ev)]) {
        if (kid.data.chaosEnded) continue;
        try {
          KINDS[kid.kind].tick?.(kid, t);
        } catch (e) {
          console.warn(`[TierPvP] CHAOS ${kid.kind} tick: ${e}`);
        }
        if (!kid.data.chaosEnded && (t >= kid.end || t >= kid.data.chaosHardEnd)) endChild(ev, kid, "time");
      }
      if (kidsOf(ev).length) {
        const left = Math.max(...kidsOf(ev).map((k) => Math.min(k.end, k.data.chaosHardEnd))) - t;
        if (left > 0 && left % 100 < 2) for (const p of arenaPlayers(ev)) actionbar(p, `§5CHAOS §7phase ${ev.data.phaseIdx + 1}/${ev.data.plan.length} §8| §f${Math.ceil(left / 20)}s`);
        return;
      }
      phaseCleanup(ev);
      nextPhaseOrFinish(ev, t);
    },
    end(ev, reason) {
      // Admin stop / watchdog / last phase: every live child ends with the same reason.
      for (const kid of [...kidsOf(ev)]) endChild(ev, kid, reason);
      phaseCleanup(ev);
      ev.data.mode = "over";
      const done = [...new Set(ev.data.done)];
      if (reason !== "failed") report(ev, `§7over - §f${done.length} §7events ran${ev.data.skipped.length ? `, §8skipped: ${ev.data.skipped.map((k) => api.name(k)).join(", ")}` : ""}§7.`);
    },
    beforeHurt(ev, hurt, victim, attacker, cause) {
      let cancel = false;
      each(ev, (kid, k) => {
        if (k.beforeHurt && k.beforeHurt(kid, hurt, victim, attacker, cause) === false) cancel = true;
      });
      if (cancel) return false;
    },
    afterHurt(ev, victim, attacker, damage, src) {
      each(ev, (kid, k) => k.afterHurt?.(kid, victim, attacker, damage, src));
    },
    entityDie(ev, dead, src) {
      each(ev, (kid, k) => k.entityDie?.(kid, dead, src));
    },
    itemUse(ev, p, item) {
      each(ev, (kid, k) => k.itemUse?.(kid, p, item));
    },
    projectileHit(ev, projectile, source, loc, hit) {
      each(ev, (kid, k) => k.projectileHit?.(kid, projectile, source, loc, hit));
    },
    exit(ev, id, reason) {
      each(ev, (kid, k) => {
        k.exit?.(kid, id, reason);
        kid.participants.delete(id);
      });
    },
  };
}
