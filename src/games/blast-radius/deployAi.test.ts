import { describe, expect, it } from "vitest";
import { ordersProblem, profile, simpleDeployment, type Level } from "./ai";
import { planDeployment, planDeploymentSliced, type DeployPlan } from "./deployAi";
import { commitDeployment, newMatch } from "./logic";
import { observe } from "./observe";
import { PRESETS } from "./terrain";

/*
 * Phase 6e: the computer's round 0. Its orders always pass the match's own
 * checks; it varies what it buys with the ground; it keeps its gems when
 * nothing pays; levels 1-2 still just set up where they stand.
 */

const SEEDS = [101, 202];

/** Both seats' plans on every map: Player 1 on the untouched field, Player 2 after Player 1 has committed (in private). */
function allPlans(level: Level): DeployPlan[] {
  const out: DeployPlan[] = [];
  for (const preset of PRESETS) {
    for (const seed of SEEDS) {
      const m = newMatch(seed, preset);
      const a = planDeployment(observe(m, 0), profile(level));
      expect(ordersProblem(observe(m, 0), a.orders), `${preset} ${seed} P1`).toBeNull();
      expect(commitDeployment(m, a.orders), `${preset} ${seed} P1`).toBeNull();
      const b = planDeployment(observe(m, 1), profile(level));
      expect(ordersProblem(observe(m, 1), b.orders), `${preset} ${seed} P2`).toBeNull();
      expect(commitDeployment(m, b.orders), `${preset} ${seed} P2`).toBeNull();
      expect(m.deploy, `${preset} ${seed}: both committed, revealed`).toBeNull();
      out.push(a, b);
    }
  }
  return out;
}

describe("Phase 6e deployment", () => {
  const plans = new Map<Level, DeployPlan[]>();
  const at = (level: Level) => {
    if (!plans.has(level)) plans.set(level, allPlans(level));
    return plans.get(level)!;
  };

  it("levels 1-2 set up where they stand and keep their gems, as before", () => {
    for (const level of [1, 2] as Level[]) {
      for (const preset of PRESETS) {
        const m = newMatch(101, preset);
        expect(planDeployment(observe(m, 0), profile(level)).orders).toEqual(simpleDeployment(observe(m, 0)));
      }
    }
  });

  it("its orders pass the match's checks every time, on every map, from either seat", () => {
    for (const level of [3, 5, 10] as Level[]) expect(at(level).length).toBe(PRESETS.length * SEEDS.length * 2);
  }, 300_000);

  it("level 3 compares places but spends nothing", () => {
    expect(at(3).every((p) => p.orders.actions.length === 0)).toBe(true);
  }, 300_000);

  it("what it buys varies with the ground: no one kit in more than 60% of setups, and it keeps its gems in some", () => {
    const all = [...at(5), ...at(10)];
    const counts = new Map<string, number>();
    for (const p of all) counts.set(p.kit, (counts.get(p.kit) ?? 0) + 1);
    for (const [kit, n] of counts) expect(n / all.length, kit).toBeLessThanOrEqual(0.6);
    expect(counts.get("keep") ?? 0).toBeGreaterThan(0);
    expect(counts.size).toBeGreaterThanOrEqual(3);
  }, 300_000);

  it("is deterministic, and planning in slices gives the same orders", async () => {
    const m = newMatch(303, "mountains");
    const a = planDeployment(observe(m, 0), profile(8));
    const b = planDeployment(observe(m, 0), profile(8));
    expect(b.orders).toEqual(a.orders);
    const { plan } = await planDeploymentSliced(observe(m, 0), profile(8), { pause: () => Promise.resolve() });
    expect(plan.orders).toEqual(a.orders);
  }, 120_000);
});
