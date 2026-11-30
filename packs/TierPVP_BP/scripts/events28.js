// =============================================================================
//  V2.8 events: RED VS BLUE, AMERICAN SHENANIGANS, WAR, CHAOS, HUSS EM,
//  RED LIGHT GREEN LIGHT, ZOMBIE APOCALYPSE and the admin-only ELO RAIN.
//
//  They plug into the V2.3 event framework (events.js): one event at a time,
//  FFA arena only, announced first, every event item / name line stripped by
//  the common safety net, entities tagged + persisted so a restart removes
//  them. The rules (teams, phases, drops...) are pure and unit tested in
//  eventlogic.js. Rewards are paid once per event (ev.rewarded) and only to
//  players still in the event arena; nothing here ever touches per-kit stats.
//
//  The factory receives events.js' helpers (no circular imports).
// =============================================================================
import * as L from "./eventlogic.js";

/**
 * @param {any} api events.js helpers
 * @returns {Record<string, any>} event kinds
 */
export function makeV28Kinds(api) {
  const { E, rand, ticksOf, particle, cparticle, playAt, arenaPlayers, eventItem, giveItem, removeEffects, groundY, persist, eliminate, shout, endEvent, title, sound, actionbar, msg, playerById, isValid, session, setTagLine, updateNameTag, profileOf, adjustElo, grantUnlocks, save, dim, now, teleport, EVENT_TAG, reEffect, isEventItem, pickSpecial } = api;

  const inArena = (ev, p) => !!p && isValid(p) && session(p).arenaId === ev.arenaId && session(p).mode === "ffa";
  const effect = (p, id, ticks, amp = 0, particles = true) => {
    try {
      p.addEffect(id, Math.max(1, ticks), { amplifier: amp, showParticles: particles });
    } catch {}
  };
  const left = (ev, t = now()) => Math.max(0, Math.ceil((ev.end - t) / 20));
  const hasEventItem = (p) => {
    try {
      const inv = p.getComponent("minecraft:inventory")?.container;
      if (!inv) return false;
      for (let i = 0; i < inv.size; i++) if (isEventItem(inv.getItem(i))) return true;
    } catch {}
    return false;
  };
  /** Pay `amount` Elo to each id once per event under `key`. */
  const pay = (ev, key, ids, amount, note) => {
    if (ev.rewarded[key] || !(amount > 0)) return [];
    ev.rewarded[key] = true;
    const paid = [];
    for (const id of ids) {
      const p = playerById(id);
      if (!inArena(ev, p)) continue;
      const r = adjustElo(p.id, p.name, amount, note);
      if (r?.applied) paid.push(p.name);
    }
    return paid;
  };

  // ---------------------------------------------------------------------------
  //  Teams (RED VS BLUE, WAR)
  // ---------------------------------------------------------------------------
  const RGB = { red: [1, 0.15, 0.15], blue: [0.2, 0.45, 1] };
  function teamsStart(ev, players, labels) {
    ev.data.teams = L.splitTeams(players.map((p) => ({ id: p.id, elo: profileOf(p)?.elo ?? 0 })));
    ev.data.score = { red: 0, blue: 0 };
    ev.data.labels = labels;
    for (const p of players) tagTeam(ev, p);
  }
  function tagTeam(ev, p) {
    const t = L.teamOf(ev.data.teams, p.id);
    if (!t) return;
    const general = ev.data.generals?.[t] === p.id;
    setTagLine(p.id, general ? ev.data.labels[`${t}General`] : ev.data.labels[t]);
    updateNameTag(p);
  }
  function teamsLate(ev) {
    for (const p of arenaPlayers(ev)) {
      if (L.teamOf(ev.data.teams, p.id)) continue;
      const side = L.smallerTeam(ev.data.teams);
      ev.data.teams[side].push(p.id);
      ev.participants.add(p.id);
      tagTeam(ev, p);
      title(p, side === "red" ? "§c§lRED TEAM" : "§9§lBLUE TEAM", "§7You joined the smaller side", 0, 40, 10);
    }
  }
  function teamsDrop(ev, id) {
    ev.data.teams.red = ev.data.teams.red.filter((x) => x !== id);
    ev.data.teams.blue = ev.data.teams.blue.filter((x) => x !== id);
  }
  const teamPresent = (ev, side) => ev.data.teams[side].filter((id) => inArena(ev, playerById(id)));
  function teamsMarkers(ev, t) {
    if (t % 10 !== 0) return;
    for (const p of arenaPlayers(ev)) {
      const side = L.teamOf(ev.data.teams, p.id);
      if (side) cparticle("minecraft:colored_flame_particle", { x: p.location.x, y: p.location.y + 2.25, z: p.location.z }, RGB[side]);
    }
  }
  function teamsHud(ev, t, extra = "") {
    if (t % 20 !== 0) return;
    for (const p of arenaPlayers(ev)) actionbar(p, `§c§lRED §r§f${ev.data.score.red} §8- §f${ev.data.score.blue} §9§lBLUE §r§8| §7${left(ev, t)}s${extra}`);
  }
  function teamsNoFriendlyFire(ev, victim, attacker) {
    if (attacker && attacker.id !== victim.id && L.sameTeam(ev.data.teams, attacker.id, victim.id)) return false;
    return undefined;
  }
  function teamsKill(ev, victim, killer) {
    if (!killer || killer.id === victim.id) return;
    const side = L.teamOf(ev.data.teams, killer.id);
    if (side && side !== L.teamOf(ev.data.teams, victim.id)) ev.data.score[side]++;
  }
  function teamsFinish(ev, winner, reward, label) {
    if (!winner) {
      shout(ev, `§6§l${label}: §r§7a draw §f${ev.data.score.red}-${ev.data.score.blue}§7 - no reward.`);
      return;
    }
    const name = winner === "red" ? "§c§lRED" : "§9§lBLUE";
    const paid = pay(ev, "team", ev.data.teams[winner], reward, `§6${label} WIN`);
    shout(ev, `§6§l${label}: ${name} §r§6wins §f${ev.data.score.red}-${ev.data.score.blue}§6! §7+${reward} Elo for ${paid.length ? paid.join(", ") : "nobody (no placed winner left in the arena)"}.`);
    for (const id of ev.data.teams[winner]) {
      const p = playerById(id);
      if (inArena(ev, p)) {
        title(p, "§6§lVICTORY", `§7${label}`, 0, 50, 10);
        sound(p, "random.levelup", 1);
      }
    }
  }

  const redBlue = {
    start(ev, players) {
      ev.end = ev.start + ticksOf(E.red_blue.seconds);
      teamsStart(ev, players, { red: "§c§l[RED]", blue: "§9§l[BLUE]" });
      for (const p of players) {
        const side = L.teamOf(ev.data.teams, p.id);
        title(p, side === "red" ? "§c§lRED TEAM" : "§9§lBLUE TEAM", "§7No friendly fire - most kills wins", 0, 50, 10);
        sound(p, "raid.horn", 1, 0.6);
      }
      shout(ev, `§c§lRED §r§7VS §9§lBLUE§r§7: two balanced teams for ${E.red_blue.seconds}s, no friendly fire. The team with more kills wins §a+${E.red_blue.winReward} Elo§7 each.`);
    },
    tick(ev, t) {
      if (t % 20 === 0) teamsLate(ev);
      teamsMarkers(ev, t);
      teamsHud(ev, t);
      if (t - ev.start > 100 && t % 20 === 0) {
        const r = teamPresent(ev, "red").length;
        const b = teamPresent(ev, "blue").length;
        if (!r || !b) {
          ev.data.winner = r ? "red" : b ? "blue" : undefined;
          endEvent("team-empty");
        }
      }
    },
    beforeHurt(ev, hurt, victim, attacker) {
      return teamsNoFriendlyFire(ev, victim, attacker);
    },
    onKill(ev, victim, killer) {
      teamsKill(ev, victim, killer);
    },
    exit(ev, id) {
      teamsDrop(ev, id);
    },
    end(ev, reason) {
      if (reason === "admin" || reason === "failed" || reason === "watchdog") return;
      teamsFinish(ev, ev.data.winner ?? L.teamWinner(ev.data.score), E.red_blue.winReward, "RED VS BLUE");
    },
  };

  // ---------------------------------------------------------------------------
  //  WAR
  // ---------------------------------------------------------------------------
  const GENERAL_EFFECTS = ["strength", "resistance"];
  function crown(ev, side) {
    const pool = teamPresent(ev, side);
    const id = L.pickOne(pool, rand);
    ev.data.generals[side] = id;
    const p = id ? playerById(id) : undefined;
    if (!p) return undefined;
    for (const fx of GENERAL_EFFECTS) effect(p, fx, ev.end - now(), 0);
    tagTeam(ev, p);
    title(p, "§6§lYOU ARE THE GENERAL", "§7Strength I + Resistance I - stay alive!", 0, 50, 10);
    return p;
  }
  const war = {
    start(ev, players) {
      if (players.length < 2) return false;
      ev.end = ev.start + ticksOf(E.war.seconds);
      ev.data.generals = {};
      teamsStart(ev, players, { red: "§c[RED ARMY]", blue: "§9[BLUE ARMY]", redGeneral: "§c§l[RED GENERAL]", blueGeneral: "§9§l[BLUE GENERAL]" });
      const r = crown(ev, "red");
      const b = crown(ev, "blue");
      for (const p of players) {
        sound(p, "raid.horn", 1, 0.5);
        if (p.id !== r?.id && p.id !== b?.id) title(p, "§4§lWAR", `§7Protect your General, kill theirs`, 0, 50, 10);
      }
      shout(ev, `§4§lWAR: §r§7two armies, each with a §6General§7 (${r?.name ?? "?"} vs ${b?.name ?? "?"}). Kill the enemy General to win at once (§a+${E.war.winReward} Elo§7 each, §a+${E.war.generalBonus}§7 for the slayer). Otherwise most kills after ${E.war.seconds}s.`);
    },
    tick(ev, t) {
      if (t % 20 === 0) teamsLate(ev);
      teamsMarkers(ev, t);
      teamsHud(ev, t, " §8| §6Generals alive");
      if (t % 10 === 0) {
        for (const side of ["red", "blue"]) {
          const g = playerById(ev.data.generals[side] ?? "");
          if (g) particle("minecraft:totem_particle", { x: g.location.x, y: g.location.y + 2.4, z: g.location.z });
        }
      }
    },
    beforeHurt(ev, hurt, victim, attacker) {
      return teamsNoFriendlyFire(ev, victim, attacker);
    },
    ownsEffect(ev, p, effectId) {
      return GENERAL_EFFECTS.includes(effectId) && (ev.data.generals?.red === p.id || ev.data.generals?.blue === p.id);
    },
    regrant(ev, p) {
      if (ev.data.generals?.red === p.id || ev.data.generals?.blue === p.id) for (const fx of GENERAL_EFFECTS) reEffect(p, ev, fx, 0);
    },
    onKill(ev, victim, killer) {
      teamsKill(ev, victim, killer);
      const side = ev.data.generals.red === victim.id ? "red" : ev.data.generals.blue === victim.id ? "blue" : undefined;
      if (!side || ev.data.winner) return;
      const other = side === "red" ? "blue" : "red";
      ev.data.winner = other;
      if (killer && killer.id !== victim.id && L.teamOf(ev.data.teams, killer.id) === other && !ev.rewarded.slayer) {
        ev.rewarded.slayer = true;
        adjustElo(killer.id, killer.name, E.war.generalBonus, "§6GENERAL SLAIN");
      }
      removeEffects(victim, GENERAL_EFFECTS);
      shout(ev, `§4§lWAR: §r§fthe ${side === "red" ? "§cRED" : "§9BLUE"} General §ffell${killer && killer.id !== victim.id ? ` to §e${killer.name}` : ""}!`);
      endEvent("general");
    },
    exit(ev, id) {
      const side = ev.data.generals.red === id ? "red" : ev.data.generals.blue === id ? "blue" : undefined;
      teamsDrop(ev, id);
      const p = playerById(id);
      if (p) removeEffects(p, GENERAL_EFFECTS);
      if (!side || ev.data.winner) return;
      if (crown(ev, side)) shout(ev, `§6A new ${side === "red" ? "§cRED" : "§9BLUE"} §6General takes command.`);
      else {
        ev.data.winner = side === "red" ? "blue" : "red";
        endEvent("army-empty");
      }
    },
    end(ev, reason) {
      for (const side of ["red", "blue"]) {
        const g = playerById(ev.data.generals?.[side] ?? "");
        if (g) removeEffects(g, GENERAL_EFFECTS);
      }
      if (reason === "admin" || reason === "failed" || reason === "watchdog") return;
      teamsFinish(ev, ev.data.winner ?? L.teamWinner(ev.data.score), E.war.winReward, "WAR");
    },
  };

  // ---------------------------------------------------------------------------
  //  AMERICAN SHENANIGANS
  // ---------------------------------------------------------------------------
  const USA = [
    [0.85, 0.1, 0.15],
    [1, 1, 1],
    [0.15, 0.3, 0.95],
  ];
  const AMERICAN_EFFECTS = ["jump_boost", "speed"];
  function freedom(ev, p) {
    ev.participants.add(p.id);
    const t = ev.end - now();
    effect(p, "jump_boost", t, 1);
    effect(p, "speed", t, 0);
    if (!hasEventItem(p)) giveItem(p, eventItem("minecraft:feather", 1, "§9§lEAGLE DASH", ["§7Use: dash where you look.", "§7Cooldown 4s."]));
  }
  const american = {
    start(ev, players) {
      ev.end = ev.start + ticksOf(E.american.seconds);
      ev.data.cd = {};
      for (const p of players) {
        freedom(ev, p);
        title(p, "§c§lAMERICAN §f§lSHENANI§9§lGANS", "§7Jump Boost, Speed, an Eagle Dash - and fireworks", 0, 50, 10);
        sound(p, "firework.launch", 1);
      }
      shout(ev, `§c§lAMERICAN §f§lSHENANI§9§lGANS§r§7: fireworks, Jump Boost II, Speed and an §9Eagle Dash§7 feather for ${E.american.seconds}s. Kills give §a${E.american.killScale}x§7 Elo.`);
    },
    tick(ev, t) {
      if (t % 20 === 0) for (const p of arenaPlayers(ev)) if (!hasEventItem(p) || !p.getEffect?.("speed")) freedom(ev, p);
      if (t % 30 === 0) {
        const c = ev.arena.center;
        const r = ev.arena.radius * 0.8;
        const at = { x: c.x + (rand() * 2 - 1) * r, y: ev.arena.floorY + 9 + rand() * 6, z: c.z + (rand() * 2 - 1) * r };
        const col = USA[Math.floor(rand() * 3)];
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * Math.PI * 2;
          cparticle("minecraft:colored_flame_particle", { x: at.x + Math.cos(a) * 2.2, y: at.y + Math.sin(a * 2) * 0.6, z: at.z + Math.sin(a) * 2.2 }, col);
        }
        particle("minecraft:sparkler_emitter", at);
        playAt(rand() < 0.5 ? "firework.blast" : "firework.large_blast", at, 3, 0.8 + rand() * 0.4);
        if (rand() < 0.5) playAt("firework.twinkle", at, 2, 1);
      }
      if (t % 20 === 0) for (const p of arenaPlayers(ev)) actionbar(p, `§c§lAMERICAN §f§lSHENANI§9§lGANS §r§8| §7${left(ev, t)}s §8| §7kills ${E.american.killScale}x Elo`);
    },
    regrant(ev, p) {
      for (const fx of AMERICAN_EFFECTS) reEffect(p, ev, fx, fx === "jump_boost" ? 1 : 0);
    },
    itemUse(ev, p, item) {
      if (item?.typeId !== "minecraft:feather" || !inArena(ev, p)) return;
      const t = now();
      if (t - (ev.data.cd[p.id] ?? -1e9) < E.american.dashCooldownTicks) {
        actionbar(p, `§7Eagle Dash ready in §f${Math.ceil((E.american.dashCooldownTicks - (t - ev.data.cd[p.id])) / 20)}s`);
        return;
      }
      ev.data.cd[p.id] = t;
      try {
        const v = p.getViewDirection();
        const d = Math.hypot(v.x, v.z) || 1;
        p.applyKnockback({ x: (v.x / d) * E.american.dashPower, z: (v.z / d) * E.american.dashPower }, E.american.dashLift);
      } catch {}
      for (const col of USA) cparticle("minecraft:colored_flame_particle", { x: p.location.x, y: p.location.y + 0.5, z: p.location.z }, col);
      sound(p, "firework.launch", 1.2);
    },
    exit(ev, id) {
      // left the arena (lobby / death / logout): the event buffs go with it
      const p = playerById(id);
      if (p) removeEffects(p, AMERICAN_EFFECTS);
    },
    end(ev) {
      for (const id of ev.participants) {
        const p = playerById(id);
        if (p) removeEffects(p, AMERICAN_EFFECTS);
      }
    },
  };

  // ---------------------------------------------------------------------------
  //  CHAOS
  // ---------------------------------------------------------------------------
  const CHAOS_TEXT = {
    lowgrav: ["§bLOW GRAVITY", "§7Slow Falling + Jump Boost"],
    speed: ["§eHYPERSPEED", "§7Speed III"],
    launch: ["§dLIFT OFF", "§7Everyone floats up"],
    shuffle: ["§5SHUFFLE", "§7Positions swapped"],
    darkness: ["§8LIGHTS OUT", "§7Darkness"],
    blast: ["§cSHOCKWAVE", "§7Blown away from the centre"],
    heal: ["§aBREATHER", "§7Regeneration II"],
    slowmo: ["§9SLOW MOTION", "§7Slowness III"],
    nausea: ["§2SEASICK", "§7Nausea"],
  };
  function applyChaos(ev, mod) {
    const players = arenaPlayers(ev);
    const T = Math.min(E.chaos.everyTicks - 10, 120);
    for (const p of players) {
      const [main, sub] = CHAOS_TEXT[mod];
      title(p, `§l${main}`, sub, 0, 30, 8);
      sound(p, "note.pling", 0.6);
    }
    if (mod === "shuffle") {
      const pairs = L.shufflePairs(
        players.map((p) => p.id),
        rand,
      );
      for (const [a, b] of pairs) {
        const pa = playerById(a);
        const pb = playerById(b);
        if (!pa || !pb) continue;
        const la = { ...pa.location };
        const lb = { ...pb.location };
        teleport(pa, lb);
        teleport(pb, la);
        particle("minecraft:end_chest", la);
        particle("minecraft:end_chest", lb);
      }
      return;
    }
    if (mod === "blast") {
      const c = ev.arena.center;
      particle("minecraft:wind_explosion_emitter", { x: c.x, y: ev.arena.floorY + 1.5, z: c.z });
      playAt("random.explode", c, 2, 1.2);
      for (const p of players) {
        const d = L.flatDir(c, p.location);
        try {
          p.applyKnockback({ x: d.x * 2.4, z: d.z * 2.4 }, 0.6);
        } catch {}
      }
      return;
    }
    for (const p of players) {
      if (mod === "lowgrav") {
        effect(p, "slow_falling", T);
        effect(p, "jump_boost", T, 2);
      } else if (mod === "speed") effect(p, "speed", T, 2);
      else if (mod === "launch") effect(p, "levitation", 25, 3);
      else if (mod === "darkness") effect(p, "darkness", T);
      else if (mod === "heal") effect(p, "regeneration", 80, 1);
      else if (mod === "slowmo") effect(p, "slowness", T, 2);
      else if (mod === "nausea") effect(p, "nausea", T);
    }
  }
  const chaos = {
    start(ev, players) {
      ev.end = ev.start + ticksOf(E.chaos.seconds);
      ev.data.seq = L.chaosSequence(rand, Math.ceil(ticksOf(E.chaos.seconds) / E.chaos.everyTicks));
      for (const p of players) {
        title(p, "§5§lCHAOS", `§7A new modifier every ${Math.round(E.chaos.everyTicks / 20)}s`, 0, 40, 10);
        sound(p, "mob.wither.spawn", 1.4, 0.6);
      }
      shout(ev, `§5§lCHAOS: §r§7for ${E.chaos.seconds}s a random modifier hits the whole arena every ${Math.round(E.chaos.everyTicks / 20)}s.`);
    },
    tick(ev, t) {
      // Timestamp-based (not "% everyTicks === 0") so it can't be skipped by the loop period.
      if (t < (ev.data.nextMod ?? ev.start + 40)) return;
      ev.data.nextMod = t + E.chaos.everyTicks;
      const i = (ev.data.modIndex = (ev.data.modIndex ?? -1) + 1);
      const mod = ev.data.seq[i];
      if (mod) applyChaos(ev, mod);
    },
    exit(ev, id) {
      const p = playerById(id);
      if (p) removeEffects(p, L.CHAOS_EFFECTS);
    },
    end(ev) {
      for (const id of ev.participants) {
        const p = playerById(id);
        if (p) removeEffects(p, L.CHAOS_EFFECTS);
      }
      for (const p of arenaPlayers(ev)) removeEffects(p, L.CHAOS_EFFECTS);
    },
  };

  // ---------------------------------------------------------------------------
  //  HUSS EM (hot potato)
  // ---------------------------------------------------------------------------
  function hussTag(ev, p, on) {
    setTagLine(p.id, on ? "§6§l[HUSS]" : undefined);
    updateNameTag(p);
  }
  function hussPass(ev, to) {
    const from = playerById(ev.special ?? "");
    if (from) hussTag(ev, from, false);
    ev.special = to.id;
    ev.specialName = to.name;
    ev.data.lastPass = now();
    hussTag(ev, to, true);
    title(to, "§6§lHUSSED!", "§7Hit someone to pass it on!", 0, 30, 6);
    sound(to, "note.bass", 0.6);
    if (from) actionbar(from, `§aPassed to §f${to.name}`);
  }
  const huss = {
    start(ev, players) {
      const h = pickSpecial(ev, players);
      if (!h || players.length < 2) return false;
      ev.end = ev.start + ticksOf(E.huss.seconds);
      ev.data.lastPass = now();
      hussTag(ev, h, true);
      for (const p of players) {
        title(p, "§6§lHUSS EM", p.id === h.id ? "§fYou have it - hit someone to pass it!" : `§f${h.name} §7has it - don't get hit!`, 0, 50, 10);
        sound(p, "block.bell.hit", 1);
      }
      shout(ev, `§6§lHUSS EM: §r§f${h.name} §7holds the hot potato. Hit someone to pass it on. Whoever holds it after ${E.huss.seconds}s gets blown up (no Elo lost); everyone else gets §a+${E.huss.surviveReward} Elo§7.`);
    },
    tick(ev, t) {
      const h = playerById(ev.special ?? "");
      if (h && t % 4 === 0) particle("minecraft:basic_flame_particle", { x: h.location.x, y: h.location.y + 2.3, z: h.location.z });
      const l = left(ev, t);
      if (t % 20 === 0) for (const p of arenaPlayers(ev)) actionbar(p, `§6§lHUSS EM §r§8| §f${ev.specialName ?? "?"} §7has it §8| §c${l}s`);
      if (t % 20 === 0 && l <= 5 && h) sound(h, "note.pling", 2 - l * 0.2);
      // The fuse ends half a second before the event so the blast is still an event death.
      if (!ev.data.exploded && t >= ev.end - 10 && h && inArena(ev, h)) {
        ev.data.exploded = true;
        particle("minecraft:huge_explosion_emitter", h.location);
        playAt("random.explode", h.location, 2, 0.9);
        shout(ev, `§6§lHUSS EM: §r§f${h.name} §7got hussed!`);
        hussTag(ev, h, false);
        ev.data.loser = h.id;
        eliminate(ev, h, "huss");
      }
    },
    afterHurt(ev, victim, attacker) {
      if (!attacker || !victim || victim.typeId !== "minecraft:player" || ev.data.exploded) return;
      if (!inArena(ev, victim) || !inArena(ev, attacker)) return;
      if (L.hussPasses(ev.special, victim.id, attacker.id, ev.data.lastPass ?? 0, now(), E.huss.passCooldownTicks)) hussPass(ev, victim);
    },
    exit(ev, id) {
      if (id !== ev.special || ev.data.exploded) return;
      const next = L.pickOne(
        arenaPlayers(ev).filter((p) => p.id !== id),
        rand,
      );
      if (next) {
        shout(ev, `§6The holder left - §f${next.name} §6has it now!`);
        hussPass(ev, next);
      } else endEvent("special-left");
    },
    end(ev, reason) {
      const h = playerById(ev.special ?? "");
      if (h) hussTag(ev, h, false);
      if (reason !== "time" || !ev.data.exploded) return;
      const survivors = arenaPlayers(ev)
        .filter((p) => ev.participants.has(p.id) && p.id !== ev.data.loser)
        .map((p) => p.id);
      const paid = pay(ev, "survive", survivors, E.huss.surviveReward, "§6HUSS EM");
      if (paid.length) shout(ev, `§6§lHUSS EM: §r§7survivors §a+${E.huss.surviveReward} Elo§7: ${paid.join(", ")}`);
    },
  };

  // ---------------------------------------------------------------------------
  //  RED LIGHT GREEN LIGHT
  // ---------------------------------------------------------------------------
  const rlgl = {
    start(ev, players) {
      ev.end = ev.start + ticksOf(E.rlgl.seconds);
      ev.data.phases = L.rlglPhases(rand, ev.end - ev.start, E.rlgl);
      ev.data.out = {};
      ev.data.late = {};
      ev.data.anchor = {};
      ev.data.light = "";
      shout(ev, `§a§lRED LIGHT §c§lGREEN LIGHT§r§7: PvP is off. Move during a §cRED LIGHT§7 and you are out (no Elo lost). Survivors after ${E.rlgl.seconds}s get §a+${E.rlgl.surviveReward} Elo§7.`);
    },
    tick(ev, t) {
      const ph = L.lightAt(ev.data.phases, t - ev.start);
      if (ph.light !== ev.data.light) {
        ev.data.light = ph.light;
        ev.data.redAt = t;
        ev.data.anchor = {};
        ev.data.anchored = false;
        for (const p of arenaPlayers(ev)) {
          if (ph.light === "green") {
            title(p, "§a§lGREEN LIGHT", "§7Move!", 0, 20, 4);
            sound(p, "note.harp", 1.4);
          } else {
            title(p, "§c§lRED LIGHT", "§7Freeze!", 0, 20, 4);
            sound(p, "note.bass", 0.5);
          }
        }
      }
      if (t % 20 === 0) {
        for (const p of arenaPlayers(ev)) {
          if (!ev.participants.has(p.id)) {
            ev.participants.add(p.id);
            ev.data.late[p.id] = true;
            msg(p, "§7RED LIGHT GREEN LIGHT is running - you joined late, so you can't win it this time.");
          }
          actionbar(p, `${ev.data.light === "green" ? "§a§lGREEN" : "§c§lRED"} §r§8| §7${left(ev, t)}s ${ev.data.out[p.id] ? "§8| §cOUT" : ev.data.late[p.id] ? "§8| §7late" : "§8| §astill in"}`);
        }
      }
      if (ev.data.light !== "red") return;
      const since = t - ev.data.redAt;
      if (since < E.rlgl.graceTicks) return;
      if (!ev.data.anchored) {
        // The grace period is over: freeze positions now (robust to any loop period).
        ev.data.anchored = true;
        for (const p of arenaPlayers(ev)) if (!ev.data.out[p.id] && !ev.data.late[p.id]) ev.data.anchor[p.id] = { ...p.location };
        return;
      }
      for (const p of arenaPlayers(ev)) {
        const a = ev.data.anchor[p.id];
        if (!a || ev.data.out[p.id]) continue;
        if (!L.rlglMoved(a, p.location, E.rlgl.tolerance)) continue;
        ev.data.out[p.id] = true;
        delete ev.data.anchor[p.id];
        particle("minecraft:critical_hit_emitter", p.location);
        playAt("mob.irongolem.hit", p.location, 1.5, 0.7);
        shout(ev, `§c§lRED LIGHT: §r§f${p.name} §7moved - out!`);
        eliminate(ev, p, "rlgl");
      }
    },
    beforeHurt(ev, hurt, victim, attacker) {
      if (attacker && attacker.id !== victim.id) return false; // PvP off
      return undefined;
    },
    exit(ev, id) {
      delete ev.data.anchor[id];
    },
    end(ev, reason) {
      if (reason !== "time") return;
      const survivors = arenaPlayers(ev)
        .filter((p) => ev.participants.has(p.id) && !ev.data.out[p.id] && !ev.data.late[p.id])
        .map((p) => p.id);
      const paid = pay(ev, "survive", survivors, E.rlgl.surviveReward, "§aGREEN LIGHT");
      shout(ev, `§a§lRED LIGHT GREEN LIGHT: §r§7${paid.length ? `survivors §a+${E.rlgl.surviveReward} Elo§7: ${paid.join(", ")}` : "nobody made it!"}`);
    },
  };

  // ---------------------------------------------------------------------------
  //  ZOMBIE APOCALYPSE
  // ---------------------------------------------------------------------------
  const ZOMBIE = "minecraft:zombie";
  function eventZombies() {
    try {
      return dim().getEntities({ tags: [EVENT_TAG], type: ZOMBIE });
    } catch {
      return [];
    }
  }
  function spawnWave(ev) {
    const n = L.zombieWave(eventZombies().length, E.zombies.cap, E.zombies.perWave);
    const a = ev.arena;
    let made = 0;
    for (let i = 0; i < n * 4 && made < n; i++) {
      const ang = rand() * Math.PI * 2;
      const r = a.radius * (0.55 + rand() * 0.3);
      const x = Math.floor(a.center.x + Math.cos(ang) * r);
      const z = Math.floor(a.center.z + Math.sin(ang) * r);
      const y = groundY(x, z, a.floorY + 8, a.floorY - 3);
      if (y === undefined) continue; // void (The End) / unloaded
      let e;
      try {
        e = dim().spawnEntity(ZOMBIE, { x: x + 0.5, y, z: z + 0.5 }, { spawnEvent: "minecraft:as_adult" });
      } catch {
        try {
          e = dim().spawnEntity(ZOMBIE, { x: x + 0.5, y, z: z + 0.5 });
        } catch {}
      }
      if (!e) continue;
      try {
        e.addTag(EVENT_TAG);
        e.addEffect("fire_resistance", 20 * 600, { amplifier: 0, showParticles: false }); // arenas are at permanent noon
        e.nameTag = "§2Event Zombie";
      } catch {}
      particle("minecraft:knockback_roar_particle", { x: x + 0.5, y: y + 1, z: z + 0.5 });
      made++;
    }
    if (made) for (const p of arenaPlayers(ev)) sound(p, "mob.zombie.say", 0.8);
    return made;
  }
  const zombies = {
    start(ev, players) {
      ev.end = ev.start + ticksOf(E.zombies.seconds);
      ev.data.kills = {};
      persist({ mobs: true }); // restart / reload: the zombies are removed
      for (const p of players) {
        title(p, "§2§lZOMBIE APOCALYPSE", "§7Survive the waves - top slayer wins", 0, 50, 10);
        sound(p, "mob.zombie.unfect", 0.8);
      }
      spawnWave(ev);
      shout(ev, `§2§lZOMBIE APOCALYPSE: §r§7waves of zombies for ${E.zombies.seconds}s. Dying to a zombie costs no Elo. The top zombie slayer gets §a+${E.zombies.topReward} Elo§7.`);
    },
    tick(ev, t) {
      if (t >= (ev.data.nextWave ?? ev.start + E.zombies.everyTicks)) {
        ev.data.nextWave = t + E.zombies.everyTicks;
        spawnWave(ev);
      }
      if (t % 20 === 0) {
        const alive = eventZombies().length;
        for (const p of arenaPlayers(ev)) actionbar(p, `§2§lZOMBIES §r§f${alive} §7alive §8| §7your kills §f${ev.data.kills[p.id]?.n ?? 0} §8| §7${left(ev, t)}s`);
      }
    },
    entityDie(ev, dead, source) {
      let tagged = false;
      try {
        tagged = dead?.typeId === ZOMBIE && dead.hasTag(EVENT_TAG);
      } catch {}
      if (!tagged) return;
      let p = source?.damagingEntity;
      try {
        if (p && p.typeId !== "minecraft:player") p = undefined;
      } catch {
        p = undefined;
      }
      if (!p || !inArena(ev, p)) return;
      const k = (ev.data.kills[p.id] ??= { name: p.name, n: 0 });
      k.n++;
      sound(p, "random.orb", 1.2);
    },
    end(ev, reason) {
      if (reason === "admin" || reason === "failed" || reason === "watchdog") return;
      const rows = Object.entries(ev.data.kills ?? {}).sort((a, b) => b[1].n - a[1].n);
      if (!rows.length) return shout(ev, "§2§lZOMBIE APOCALYPSE: §r§7over - nobody killed a zombie.");
      const [topId, top] = rows[0];
      const paid = pay(ev, "top", [topId], E.zombies.topReward, "§2TOP SLAYER");
      shout(ev, `§2§lZOMBIE APOCALYPSE: §r§7top slayer §f${top.name} §7(${top.n} zombies)${paid.length ? ` §a+${E.zombies.topReward} Elo` : ""}. ${rows
        .slice(1, 3)
        .map(([, r]) => `§7${r.name} ${r.n}`)
        .join(" §8| ")}`);
    },
  };

  // ---------------------------------------------------------------------------
  //  ELO RAIN (admin only)
  // ---------------------------------------------------------------------------
  function dropSpot(ev) {
    const a = ev.arena;
    for (let i = 0; i < 12; i++) {
      const x = Math.floor(a.center.x + (rand() * 2 - 1) * a.radius * 0.75);
      const z = Math.floor(a.center.z + (rand() * 2 - 1) * a.radius * 0.75);
      const y = groundY(x, z, a.floorY + 8, a.floorY - 3);
      if (y !== undefined) return { x: x + 0.5, y, z: z + 0.5 };
    }
    return undefined;
  }
  function placeDrop(ev, amount) {
    const pos = dropSpot(ev);
    if (!pos) return false;
    ev.data.active.push({ pos, amount, until: now() + E.elo_rain.dropLifeTicks });
    playAt("random.orb", pos, 2, 0.6);
    return true;
  }
  const eloRain = {
    start(ev, players) {
      const c = E.elo_rain;
      ev.end = ev.start + ticksOf(c.seconds);
      ev.data.pool = L.clampPool(ev.data.opts?.pool ?? c.pool, c);
      ev.data.queue = L.rainDrops(ev.data.pool, c.drops);
      ev.data.active = [];
      ev.data.paid = 0;
      ev.data.caught = {};
      ev.data.every = Math.max(4, Math.floor((ev.end - ev.start - 60) / Math.max(1, ev.data.queue.length)));
      for (const p of players) {
        title(p, "§a§lIT'S RAINING ELO", `§f${ev.data.pool} Elo §7falls from the sky - grab it!`, 0, 50, 10);
        sound(p, "beacon.power", 1.2);
      }
      shout(ev, `§a§lELO RAIN: §r§f${ev.data.pool} Elo §7rains on this arena in §f${ev.data.queue.length}§7 drops over ${c.seconds}s. Walk into a glowing drop to collect it. Most collected = §a§lRAINING ELO§r§7 title.`);
    },
    tick(ev, t) {
      const c = E.elo_rain;
      if (ev.data.queue.length && t >= (ev.data.nextDrop ?? ev.start)) {
        ev.data.nextDrop = t + ev.data.every;
        const amount = ev.data.queue.shift();
        if (!placeDrop(ev, amount)) ev.data.queue.push(amount);
      }
      if (t % 2 !== 0) return;
      const players = arenaPlayers(ev);
      for (const d of [...ev.data.active]) {
        // falling sparkle column + a glow on the ground
        // V2.8.1 (performance): the column sparkles every 4 ticks (was 2) -
        // up to 20 uncaught drops x 10/s was ~270 particles/s on weak devices.
        const h = ((t / 4) % 8) * 0.6;
        if (t % 4 === 0) particle("minecraft:villager_happy", { x: d.pos.x, y: d.pos.y + 5 - h, z: d.pos.z });
        if (t % 12 === 0) particle("minecraft:totem_particle", { x: d.pos.x, y: d.pos.y + 0.4, z: d.pos.z });
        const taker = players.find((p) => Math.hypot(p.location.x - d.pos.x, p.location.z - d.pos.z) <= c.pickupRadius && Math.abs(p.location.y - d.pos.y) <= 2.5);
        if (taker) {
          ev.data.active.splice(ev.data.active.indexOf(d), 1); // taken BEFORE paying: one drop is paid once
          const r = adjustElo(taker.id, taker.name, d.amount, "§aELO RAIN");
          if (!r?.placed) {
            ev.data.active.push(d); // unplaced players can't collect (no Elo yet) - the drop stays
            if (!ev.data.warned?.[taker.id]) {
              (ev.data.warned ??= {})[taker.id] = true;
              msg(taker, "§7Finish your placement matches to collect Elo drops.");
            }
            continue;
          }
          ev.data.paid += r.applied;
          const cc = (ev.data.caught[taker.id] ??= { name: taker.name, n: 0 });
          cc.n += d.amount;
          title(taker, `§a+${d.amount} Elo`, "§7ELO RAIN", 0, 15, 5);
          sound(taker, "random.levelup", 1.4);
          continue;
        }
        if (t >= d.until) {
          // not caught in time: it lands somewhere else (same amount - the pool is never exceeded)
          ev.data.active.splice(ev.data.active.indexOf(d), 1);
          if (!placeDrop(ev, d.amount)) ev.data.queue.push(d.amount);
        }
      }
      if (t % 20 === 0) for (const p of players) actionbar(p, `§a§lELO RAIN §r§8| §7left in the sky §f${ev.data.pool - ev.data.paid} §8| §7you §a+${ev.data.caught[p.id]?.n ?? 0} §8| §7${left(ev, t)}s`);
    },
    end(ev) {
      const rows = Object.entries(ev.data.caught ?? {}).sort((a, b) => b[1].n - a[1].n);
      shout(ev, `§a§lELO RAIN §r§7is over: §f${ev.data.paid ?? 0}§7 of §f${ev.data.pool ?? 0}§7 Elo collected.${rows.length ? ` ${rows
        .slice(0, 3)
        .map(([, r], i) => `§e#${i + 1} §f${r.name} §a+${r.n}`)
        .join(" §8| ")}` : ""}`);
      if (!rows.length || ev.rewarded.rainTitle) return;
      ev.rewarded.rainTitle = true;
      const [topId] = rows[0];
      const p = playerById(topId);
      const prof = p ? profileOf(p) : undefined;
      if (!prof) return;
      const got = grantUnlocks(prof, { titles: ["raining_elo"] }).titles;
      if (got.length) {
        save(prof);
        msg(p, "§a§lNEW TITLE: RAINING ELO §r§7(most Elo caught in an ELO RAIN)");
      }
    },
  };

  return { red_blue: redBlue, american, war, chaos, huss, rlgl, zombies, elo_rain: eloRain };
}
