import { planTurn, type Level, type Profile, type TurnPlan } from "./ai";
import { SCENARIOS, exchange, fireOn, twoTurns, type Scenario } from "./aiScenarios";
import { BRAWLER } from "./baselines";
import { observe } from "./observe";

/*
 * Shared by aiTactics*.test.ts (Phase 8a split the file so its two longest
 * tests run in parallel with the rest; nothing was dropped).
 *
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

export const scenario = (id: string): Scenario => SCENARIOS.find((s) => s.id === id)!;
export const LEVELS: Level[] = [5, 10];
export const SEEDS = [11, 12, 13, 14, 15, 16];

export interface Tally {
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

export function tally(id: string, prof: Profile, seeds = SEEDS, rollouts = true): Tally {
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
