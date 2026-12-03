import { describe, expect, it } from "vitest";
import { PlanAborted, planTurn, planTurnSliced, profile, simpleDeployment } from "./ai";
import { executePlan, finishPlan } from "./aiMatch";
import { commitDeployment, deployer, isSavedMatch, newMatch, restore, saveOf, type Match } from "./logic";
import { observe } from "./observe";
import { deriveSeed } from "./rng";
import { runShot } from "./shot";

/*
 * Solo play (Phase 6c): the save says Player 2 is the computer, and only
 * for solo matches; a reload carries on against it, and replans the same
 * turn the same way (the hook seeds each plan from the match seed and the
 * turn number).
 */

/** A solo match a few turns in, both sides played by the computer the way the hook plays Player 2. */
function soloMatch(turns: number): Match {
  const m = newMatch(4242, "rolling");
  m.opponent = { player: 1, level: 3 };
  while (m.deploy) commitDeployment(m, simpleDeployment(observe(m, deployer(m)!)));
  for (let i = 0; i < turns && m.winner === null; i++) {
    const plan = planTurn(observe(m, m.turn), profile(3), deriveSeed(m.seed, 9000 + m.turnNumber));
    const done = executePlan(m, plan);
    runShot(done.sim);
    finishPlan(m, done);
  }
  return m;
}

describe("solo saves", () => {
  it("a 2-player save has no opponent field: existing saves keep their exact shape", () => {
    const m = newMatch(7, "flats");
    expect(Object.keys(saveOf(m))).not.toContain("opponent");
  });

  it("a solo match reloads mid-match against the same computer, exactly where it was", () => {
    const m = soloMatch(5);
    const saved = JSON.parse(JSON.stringify(saveOf(m)));
    expect(saved.opponent).toEqual({ player: 1, level: 3 });
    expect(isSavedMatch(saved)).toBe(true);
    const back = restore(saved);
    expect(back.opponent).toEqual({ player: 1, level: 3 });
    expect(back.turn).toBe(m.turn);
    expect(back.turnNumber).toBe(m.turnNumber);
    expect(back.tanks.map((t) => t.health)).toEqual(m.tanks.map((t) => t.health));
    expect(back.purse).toEqual(m.purse);
    expect(saveOf(back)).toEqual(saveOf(m));
  });

  it("a reload mid-deployment (Player 1 in, the computer not yet) resumes with the computer to deploy", () => {
    const m = newMatch(99, "mountains");
    m.opponent = { player: 1, level: 5 };
    expect(commitDeployment(m, simpleDeployment(observe(m, 0)))).toBeNull();
    const back = restore(JSON.parse(JSON.stringify(saveOf(m))));
    expect(back.deploy).not.toBeNull();
    expect(deployer(back)).toBe(1);
    expect(back.opponent?.player).toBe(1);
  });

  it("the computer's plan for a turn is the same after a reload", () => {
    const m = soloMatch(4);
    const back = restore(JSON.parse(JSON.stringify(saveOf(m))));
    const seed = deriveSeed(m.seed, 9000 + m.turnNumber);
    const a = planTurn(observe(m, m.turn), profile(3), seed);
    const b = planTurn(observe(back, back.turn), profile(3), seed);
    expect(b.action).toEqual(a.action);
    expect(b.buys).toEqual(a.buys);
  });

  it("a save with a malformed opponent is refused", () => {
    const saved = saveOf(soloMatch(1)) as unknown as Record<string, unknown>;
    for (const opponent of [{ player: 0, level: 3 }, { player: 1, level: 11 }, { player: 1, level: 2.5 }, { player: 1 }, "computer", null]) {
      expect(isSavedMatch({ ...saved, opponent }), JSON.stringify(opponent)).toBe(false);
    }
  });
});

describe("sliced planning", () => {
  it("gives up when told the match has gone", async () => {
    const m = soloMatch(0);
    let slices = 0;
    const run = planTurnSliced(observe(m, m.turn), profile(10), 1, { sliceMs: 0, pause: async () => void (slices += 1), aborted: () => slices >= 2 });
    await expect(run).rejects.toBeInstanceOf(PlanAborted);
  });

  it("gives the same plan as planning in one go when not aborted", async () => {
    const m = soloMatch(2);
    const obs = observe(m, m.turn);
    const { plan } = await planTurnSliced(obs, profile(4), 77, { pause: async () => {}, aborted: () => false });
    expect(plan.action).toEqual(planTurn(observe(m, m.turn), profile(4), 77).action);
  });
});
