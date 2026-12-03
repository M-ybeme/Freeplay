import { describe, expect, it } from "vitest";
import aiSource from "./ai.ts?raw";
import ballisticsSource from "./ballistics.ts?raw";
import baselinesSource from "./baselines.ts?raw";
import observeSource from "./observe.ts?raw";
import { fallbackAim, planTurn, planTurnSliced, profile, simpleDeployment, strikeObjective, type Level } from "./ai";
import { aiBot, executePlan, finishPlan, playMatch, type Bot, type MatchResult } from "./aiMatch";
import { solve } from "./ballistics";
import { IDLE, TURTLE } from "./baselines";
import { applyEdit, commitDeployment, finishEdit, finishTurn, newMatch, nextWind, restore, saveOf, type Match } from "./logic";
import { observe } from "./observe";
import { rulesFor } from "./rules";
import { runShot } from "./shot";
import { PRESETS, REINFORCED, type Preset } from "./terrain";

/*
 * The computer player, Phase 6a: it sees only what a person sees, finds
 * aims, never stalls, never makes a move the match refuses, and decides the
 * same way every time. The measurements for the review are in
 * ai-report.test.ts (run on demand).
 */

/** A rules-9 match past round 0, both tanks set up where they stand. */
function deployed(seed: number, preset: Preset): Match {
  const m = newMatch(seed, preset);
  commitDeployment(m, simpleDeployment(observe(m, 0)));
  commitDeployment(m, simpleDeployment(observe(m, 1)));
  return m;
}

/** Plays `n` turns of a match with these bots. */
function playTurns(m: Match, bots: [Bot, Bot], n: number, botSeed = 5): void {
  for (let i = 0; i < n && m.winner === null; i++) {
    const plan = bots[m.turn].turn(observe(m, m.turn), botSeed * 1000 + m.turnNumber);
    const done = executePlan(m, plan);
    runShot(done.sim);
    finishPlan(m, done);
  }
}

/** Everything a replay must reproduce. */
function sameEnd(a: Match, b: Match): void {
  expect(b.winner).toBe(a.winner);
  expect(b.turnNumber).toBe(a.turnNumber);
  expect(b.tanks).toEqual(a.tanks);
  expect(b.purse).toEqual(a.purse);
  expect(b.gems).toEqual(a.gems);
  expect(b.terrain.cells.every((c, i) => c === a.terrain.cells[i])).toBe(true);
}

/** Encases a tank in reinforced ground (a development edit, so it's logged and replays). */
function encase(m: Match, id: 0 | 1): void {
  const t = m.tanks[id];
  const sim = applyEdit(m, { kind: "dirt", x: Math.round(t.x), y: Math.round(t.y - 6), r: 36, material: REINFORCED });
  if (sim) runShot(sim);
  finishEdit(m);
}

describe("observe: only what a person at the screen can see", () => {
  it("leaves out the seed, the log, buried gems and round 0 orders, and copies the rest", () => {
    const m = deployed(31, "rolling");
    playTurns(m, [aiBot(6), aiBot(6)], 6);
    const obs = observe(m, 0);
    for (const k of ["seed", "choice", "log", "deploy", "winner", "granted", "allowance", "spent", "setup"]) expect(obs).not.toHaveProperty(k);
    expect(m.gems.some((g) => !g.revealed)).toBe(true);
    expect(obs.gems.every((g) => g.revealed && g.taken === null)).toBe(true);
    // A copy: changing it changes nothing in the match.
    obs.terrain.cells.fill(0);
    obs.tanks[0].health = 1;
    obs.purse[0] = 999;
    expect(m.terrain.cells.some((c) => c !== 0)).toBe(true);
    expect(m.tanks[0].health).not.toBe(1);
    expect(m.purse[0]).not.toBe(999);
  });
});

describe("hidden information can't reach a decision", () => {
  /** The same match with everything hidden changed: another seed (so other winds to come) and the buried gems moved, revalued and added to. */
  function hiddenChanged(m: Match): Match {
    const b = restore(saveOf(m));
    b.seed = m.seed + 7777;
    let id = 10000;
    for (const g of b.gems) {
      if (g.revealed) continue;
      g.x = (g.x * 7 + 131) % b.terrain.w;
      g.y = Math.min(b.terrain.h - 2, g.y + 20);
      g.value *= 3;
    }
    for (let i = 0; i < 12; i++) b.gems.push({ id: id++, deposit: 99, kind: "pocket", x: 100 + i * 80, y: 520, value: 9, side: null, revealed: false, taken: null });
    return b;
  }

  it("two matches alike in all a player can see get identical observations and plans, at every level", () => {
    for (const [seed, preset] of [
      [12, "rolling"],
      [44, "mountains"],
      [97, "badlands"],
    ] as const) {
      const a = deployed(seed, preset);
      playTurns(a, [aiBot(7), aiBot(4)], 5);
      const b = hiddenChanged(a);
      // The hidden part really is different: the winds to come differ, and so do the buried gems.
      const winds = (mm: Match) => [1, 2, 3, 4, 5, 6].map((k) => nextWind(mm.seed, mm.turnNumber + k, mm.wind));
      expect(winds(b)).not.toEqual(winds(a));
      expect(b.gems).not.toEqual(a.gems);
      for (const p of [0, 1] as const) {
        expect(observe(b, p)).toEqual(observe(a, p));
        for (const level of [1, 5, 10] as Level[]) expect(planTurn(observe(b, p), profile(level), 99)).toEqual(planTurn(observe(a, p), profile(level), 99));
      }
    }
  }, 60000);

  it("a whole match plays shot for shot the same whatever is buried", () => {
    const run = (rewrite: boolean): MatchResult =>
      playMatch({
        seed: 2024,
        preset: "valley",
        bots: [aiBot(8), aiBot(3)],
        botSeed: 3,
        prepare: (m) => {
          if (!rewrite) return;
          for (const g of m.gems) if (!g.revealed) g.value = 0;
          m.gems = m.gems.filter((g, i) => g.revealed || i % 2 === 0);
        },
      });
    const a = run(false);
    const b = run(true);
    // Different gems were found and collected...
    expect(b.match.gems).not.toEqual(a.match.gems);
    // ...but every move was the same.
    expect(b.match.log).toEqual(a.match.log);
  });

  it("Player 2 deploys the same whatever Player 1 committed", () => {
    const a = newMatch(55, "flats");
    const b = newMatch(55, "flats");
    commitDeployment(a, simpleDeployment(observe(a, 0)));
    expect(commitDeployment(b, TURTLE.deploy(observe(b, 0), 1))).toBeNull();
    expect(b.log[0]).not.toEqual(a.log[0]);
    expect(observe(b, 1)).toEqual(observe(a, 1));
    expect(simpleDeployment(observe(b, 1))).toEqual(simpleDeployment(observe(a, 1)));
  });

  it("the planner's code never reaches for the match, the seed, buried gems or the winds to come", () => {
    // Each planner module takes an Observation; none may import what could rebuild hidden state.
    for (const src of [aiSource, ballisticsSource, baselinesSource]) {
      expect(src).not.toMatch(/from "\.\/logic"/);
      expect(src).not.toMatch(/\b(generateBattlefield|addGems|newMatch|restore|nextWind|windWalk|windFor|firstWind)\b/);
      expect(src).not.toMatch(/\.seed\b/);
    }
    // observe.ts reads the match but only for types from logic.ts.
    expect(observeSource).toMatch(/import type \{[^}]*\} from "\.\/logic"/);
    expect(observeSource).not.toMatch(/import \{[^}]*\} from "\.\/logic"/);
  });
});

describe("the aim solver", () => {
  it("in calm air, finds an aim onto an open, still target almost every time", () => {
    let near = 0;
    let n = 0;
    for (const preset of PRESETS) {
      for (const seed of [3, 17, 29, 41, 53, 67]) {
        const obs = observe(deployed(seed, preset), 0);
        obs.wind = 0;
        const r = solve({ terrain: obs.terrain, tanks: obs.tanks, shooter: 0, weapon: obs.rules.arsenal[0], wind: 0, objective: strikeObjective(obs), budget: 140, arcs: 3 });
        expect(r.tries).toBeLessThanOrEqual(140);
        n += 1;
        if (r.solutions[0].cost <= 3) near += 1;
      }
    }
    expect(near / n).toBeGreaterThanOrEqual(0.95);
  });

  it("allows for a strong wind either way", () => {
    for (const wind of [-10, 10]) {
      for (const seed of [8, 9]) {
        const obs = observe(deployed(seed, "flats"), 0);
        obs.wind = wind;
        const r = solve({ terrain: obs.terrain, tanks: obs.tanks, shooter: 0, weapon: obs.rules.arsenal[0], wind, objective: strikeObjective(obs), budget: 140, arcs: 3 });
        expect(r.solutions[0].cost).toBeLessThanOrEqual(3);
      }
    }
  });
});

describe("plans", () => {
  it("are the same every time for the same view and seed, sliced or not", async () => {
    const m = deployed(71, "cliffs");
    playTurns(m, [aiBot(5), aiBot(5)], 3);
    const obs = observe(m, m.turn);
    const whole = planTurn(obs, profile(9), 4);
    expect(planTurn(obs, profile(9), 4)).toEqual(whole);
    // A fake clock that runs 1 ms per look: many short slices.
    let t = 0;
    const { plan, stats } = await planTurnSliced(obs, profile(9), 4, { sliceMs: 3, now: () => t++, pause: () => Promise.resolve() });
    expect(plan).toEqual(whole);
    expect(stats.slices).toBeGreaterThan(10);
    expect(stats.cutShort).toBe(false);
  });

  it("cut short by the time guard, still give a legal shot", async () => {
    const obs = observe(deployed(5, "mountains"), 0);
    let t = 0;
    const { plan, stats } = await planTurnSliced(obs, profile(10), 1, { sliceMs: 1, limitMs: 4, now: () => t++, pause: () => Promise.resolve() });
    expect(stats.cutShort).toBe(true);
    expect(obs.rules.arsenal.some((w) => w.id === plan.action.weapon)).toBe(true);
  });

  it("fall back on a plain shot with the first basic weapon when the search finds nothing", () => {
    const m = deployed(6, "rolling");
    const plan = planTurn(observe(m, 0), { ...profile(5), tries: 0, targetTries: 0, buildOptions: 0 }, 1);
    expect(plan.fallback).toBe(true);
    expect(plan.action).toEqual({ kind: "shot", weapon: m.rules.arsenal[0].id, aim: fallbackAim(observe(m, 0)) });
    const { sim, refused } = executePlan(m, plan);
    expect(refused).toEqual([]);
    runShot(sim);
    finishTurn(m, sim);
    expect(m.log.at(-1)).toMatchObject({ kind: "shot", weapon: m.rules.arsenal[0].id });
  });

  it("count on less from a small blast with a shaky hand, and on all of it with a steady one", () => {
    let spikeLess = 0;
    for (const seed of [21, 22, 23, 24, 25, 26]) {
      const obs = observe(deployed(seed, "flats"), 0);
      // Enough whole shots that both weapons get played out (the property is the estimate, not the budget).
      const shaky = planTurn(obs, { ...profile(4), fullShots: 20 }, 3).candidates.filter((c) => c.outcome && c.outcome.dealt > 0);
      const rel = (w: string) => Math.max(0, ...shaky.filter((c) => c.weapon === w).map((c) => c.reliability));
      if (rel("spike") < rel("mortar")) spikeLess += 1;
      const steady = planTurn(obs, { ...profile(10), angleNoise: 0, powerNoise: 0, windError: 0 }, 3);
      expect(steady.candidates.every((c) => c.reliability === 1)).toBe(true);
    }
    // Most of the time, not always: which shots get played out moves with the hand (6f's hand curve: 4 of 6 at L4, 6 at L3).
    expect(spikeLess).toBeGreaterThanOrEqual(4);
  });

  it("only fire premium rounds they hold, and never the Dirt Bomb as an attack", () => {
    const m = deployed(19, "flats");
    m.ammo[0] = { "heavy-mortar": 1, "dirt-bomb": 2 };
    const plan = planTurn(observe(m, 0), profile(10), 2);
    const weapons = new Set(plan.candidates.map((c) => c.weapon));
    expect(weapons.has("heavy-mortar")).toBe(true);
    expect(weapons.has("breacher")).toBe(false);
    expect(weapons.has("dirt-bomb")).toBe(false);
  });
});

describe("whole matches", () => {
  /** Every match must end, make no refused move, and replay from its save to the same end. */
  function check(r: MatchResult): void {
    expect(r.capped).toBe(false);
    expect(r.match.winner).not.toBeNull();
    expect(r.deployRefusals).toEqual([]);
    expect(r.turns.flatMap((t) => t.refused)).toEqual([]);
    sameEnd(r.match, restore(saveOf(r.match)));
  }

  it("computer against computer, on every kind of map, end and replay", () => {
    PRESETS.forEach((preset, i) => check(playMatch({ seed: 400 + i, preset, bots: [aiBot(((i * 3) % 10) + 1 as Level), aiBot(((i * 7 + 4) % 10) + 1 as Level)], botSeed: i })));
  }, 60_000); // six whole matches, each with two planned deployments (Phase 6e): over 5 s

  it("under older rules too: classic, three weapons, the shop without deployment", () => {
    for (const id of [1, 3, 5] as const) check(playMatch({ seed: 90 + id, preset: "rolling", rules: rulesFor(id), bots: [aiBot(6), aiBot(6)], botSeed: id }));
  });

  it("against a bunkered opponent", () => {
    check(playMatch({ seed: 812, preset: "flats", bots: [aiBot(8), TURTLE], botSeed: 2 }));
  });

  it("with no useful attack (the enemy sealed in reinforced ground), it still shoots every turn, never hurts itself, and breaks in once the seal wears thin", () => {
    // The sealed tank can only hurt itself whatever it fires, and its own blasts wear the seal down from inside.
    const r = playMatch({ seed: 300, preset: "rolling", bots: [aiBot(7), IDLE], botSeed: 4, prepare: (m) => encase(m, 1) });
    check(r);
    const mine = r.turns.filter((t) => t.player === 0);
    expect(mine.every((t) => t.taken === 0 && t.plan.expected?.taken === 0)).toBe(true);
    // At first nothing it can fire gets through. (From Phase 6d it fires a premium round to dig at the seal, bought then
    // or, from 6e, in round 0: here a Heavy Mortar bought in round 0 is through on the second shot; before 6d, basic
    // shells took four turns.)
    expect(mine[0].dealt === 0 && mine[0].plan.expected?.dealt === 0).toBe(true);
    expect(mine.some((t) => !["mortar", "spike", "scatter"].includes(t.plan.action.weapon))).toBe(true);
    expect(r.match.winner).toBe(0);
  });

  it("sealed in itself, every shot hurts it, so it takes the least harmful, and the match still ends", () => {
    const r = playMatch({ seed: 301, preset: "flats", bots: [aiBot(7), IDLE], botSeed: 4, prepare: (m) => encase(m, 0) });
    check(r);
    for (const t of r.turns.filter((t) => t.player === 0)) {
      // Among the basic weapons, the least harmful. A premium round that would hurt it a point less isn't worth spending
      // (Phase 6d: a round costs its price in gems; measured here, a Breacher saving 1 health was rightly kept).
      const scored = t.plan.candidates.filter((c) => c.outcome && !c.ammoCost);
      const least = Math.min(...scored.map((c) => c.outcome!.taken));
      expect(t.plan.expected!.taken).toBeLessThanOrEqual(least);
    }
  });
});
