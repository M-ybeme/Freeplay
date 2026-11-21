import { describe, expect, it } from "vitest";
import { planTurn, profile, profile6a, type Level, type Profile, type TurnPlan } from "./ai";
import { SCENARIOS, exchange, fireOn, twoTurns, type Scenario } from "./aiScenarios";
import { BRAWLER } from "./baselines";
import { observe } from "./observe";

/*
 * Phase 6b against Phase 6a on controlled positions (aiScenarios.ts), at
 * levels 5 and 10. Paired: for each seed both planners plan the same
 * position, and their hands shake from the same seeded stream, so when they
 * choose the same aim they fire exactly the same shot. Everything is judged
 * by firing for real (the true wind, the game's own shot code), and over
 * two turns, either undisturbed or with the enemy (the Brawler: perfect
 * aim) firing back in between.
 *
 * It doesn't ask 6b to win everything. It asks that in ordinary positions
 * it does just what 6a does (and at 6a's cost: it doesn't think tactically
 * at all), that where it does think tactically it's never worse once the
 * enemy fights back, and that it's measurably better where that matters.
 */

const scenario = (id: string): Scenario => SCENARIOS.find((s) => s.id === id)!;
const LEVELS: Level[] = [5, 10];
const SEEDS = [11, 12, 13, 14, 15, 16];

interface Tally {
  plans: TurnPlan[];
  /** This turn, fired for real. */
  dealt: number;
  kills: number;
  falls: number;
  /** Two turns, the enemy idle. */
  quiet: number;
  /** Two turns, the enemy replying: damage dealt minus taken. */
  net: number;
  premium: number;
}

function tally(id: string, prof: Profile, seeds = SEEDS, rollouts = true): Tally {
  const sc = scenario(id);
  const t: Tally = { plans: [], dealt: 0, kills: 0, falls: 0, quiet: 0, net: 0, premium: 0 };
  for (const seed of seeds) {
    const plan = planTurn(observe(sc.make(seed), 0), prof, seed);
    t.plans.push(plan);
    const f = fireOn(sc.make(seed), plan);
    t.dealt += f.dealt;
    if (f.kill) t.kills += 1;
    if (f.fall > 0) t.falls += 1;
    if (plan.action.weapon === "heavy-mortar" || plan.action.weapon === "breacher") t.premium += 1;
    if (rollouts) {
      t.quiet += twoTurns(sc.make(seed), plan, prof, seed);
      t.net += exchange(sc.make(seed), plan, prof, BRAWLER, seed).net;
    }
  }
  return t;
}

describe("Phase 6b tactics, paired against 6a", () => {
  for (const level of LEVELS) {
    it(`L${level}: ordinary positions take the direct path and do what 6a does`, () => {
      for (const id of ["exposed", "finish", "wind", "close"]) {
        const a = tally(id, profile6a(level), SEEDS.slice(0, 4), false);
        const b = tally(id, profile(level), SEEDS.slice(0, 4), false);
        expect(b.plans.every((p) => !p.tactical && p.reasons!.length === 0), id).toBe(true);
        expect(b.dealt, id).toBeGreaterThanOrEqual(a.dealt);
        expect(b.kills, id).toBeGreaterThanOrEqual(a.kills);
      }
    }, 120_000);

    it(`L${level}: positions that call for tactics are recognised, for the right reason`, () => {
      const expected: [string, string][] = [
        ["bunker", "cover"],
        ["ledge", "hollow"],
        ["breacher", "cutter"],
        ["prep", "cover"],
      ];
      for (const [id, reason] of expected) {
        const plan = planTurn(observe(scenario(id).make(11), 0), profile(level), 11);
        expect(plan.tactical, id).toBe(true);
        expect(plan.reasons, id).toContain(reason);
      }
    }, 120_000);
  }

  for (const level of LEVELS) {
    it(`L${level}: where it thinks tactically (thin crust, bunker, sealed shells), no worse than 6a overall once the enemy replies`, () => {
      // Summed over the four positions: single positions swing with a single shot's luck (see the report for each).
      let a = 0;
      let b = 0;
      for (const id of ["ledge", "bunker", "breacher", "prep"]) {
        const ta = tally(id, profile6a(level));
        const tb = tally(id, profile(level));
        expect(tb.plans.every((p) => p.tactical), id).toBe(true);
        a += ta.net;
        b += tb.net;
      }
      expect(b).toBeGreaterThanOrEqual(a);
    }, 600_000);
  }

  it("L10: a thin crust over a hollow: the fall is found as often as 6a finds it", () => {
    const a = tally("ledge", profile6a(10), SEEDS, false);
    const b = tally("ledge", profile(10), SEEDS, false);
    expect(b.falls).toBeGreaterThanOrEqual(a.falls);
  }, 300_000);

  it("L10: sealed in reinforced ground with Breachers held: measurably better than 6a, without wasting them", () => {
    const a = tally("breacher", profile6a(10));
    const b = tally("breacher", profile(10));
    expect(b.premium).toBeLessThanOrEqual(a.premium);
    expect(b.net).toBeGreaterThan(a.net);
  }, 300_000);

  it("L10: premium rounds are kept when a basic round kills", () => {
    const seeds = [...SEEDS, 17, 18, 19, 20, 21, 22];
    const a = tally("conserve", profile6a(10), seeds, false);
    const b = tally("conserve", profile(10), seeds, false);
    expect(b.premium).toBe(0);
    expect(b.kills).toBeGreaterThanOrEqual(a.kills);
  }, 300_000);

  it("L5: a premium round is spent only when it buys kills a basic round wouldn't", () => {
    // Paired: the same positions with and without the Heavy Mortars held.
    const seeds = Array.from({ length: 24 }, (_, i) => 100 + i);
    const sc = scenario("conserve");
    let kills = 0;
    let basicKills = 0;
    let spent = 0;
    for (const seed of seeds) {
      const plan = planTurn(observe(sc.make(seed), 0), profile(5), seed);
      if (plan.action.weapon === "heavy-mortar") spent += 1;
      if (fireOn(sc.make(seed), plan).kill) kills += 1;
      const bare = () => {
        const m = sc.make(seed);
        m.ammo[0] = {};
        return m;
      };
      if (fireOn(bare(), planTurn(observe(bare(), 0), profile(5), seed)).kill) basicKills += 1;
    }
    expect(spent).toBeLessThan(seeds.length);
    expect(kills).toBeGreaterThan(basicKills);
  }, 300_000);

  it("L10: strong wind at long range: as good as 6a", () => {
    const a = tally("wind", profile6a(10), SEEDS, true);
    const b = tally("wind", profile(10), SEEDS, true);
    expect(b.dealt).toBeGreaterThanOrEqual(a.dealt);
    expect(b.net).toBeGreaterThanOrEqual(a.net);
  }, 300_000);

  it("thinking tactically everywhere (no gate) is no better on ordinary positions, only slower", () => {
    const gated = tally("exposed", profile(10), SEEDS.slice(0, 4), false);
    const always = tally("exposed", { ...profile(10), gate: false }, SEEDS.slice(0, 4), false);
    expect(gated.dealt).toBeGreaterThanOrEqual(always.dealt);
    const work = (t: Tally) => t.plans.reduce((s, p) => s + p.tries + 50 * p.shots, 0);
    expect(work(gated)).toBeLessThan(work(always));
  }, 120_000);
});
