import { describe, expect, it } from "vitest";
import { planTurn, profile, type Level, type TurnPlan } from "./ai";
import { ECONOMY, intent } from "./aiEconomy";
import { fireOn } from "./aiScenarios";
import { observe } from "./observe";

/*
 * Phase 6d: what the computer does with its turn in the controlled economic
 * positions (aiEconomy.ts). Each is planned from an Observation and judged
 * by firing for real. Nothing here rewards using a mechanic for its own
 * sake: where the sensible answer is to attack, it should attack.
 */

const SEEDS = [11, 12, 13, 14];
const cache = new Map<string, TurnPlan>();
function plans(id: string, level: Level): TurnPlan[] {
  const sc = ECONOMY.find((e) => e.id === id)!;
  return SEEDS.map((seed) => {
    const k = `${id}:${level}:${seed}`;
    if (!cache.has(k)) cache.set(k, planTurn(observe(sc.make(seed), 0), profile(level), seed));
    return cache.get(k)!;
  });
}
const intents = (id: string, level: Level) => plans(id, level).map(intent);
const count = (xs: string[], x: string) => xs.filter((y) => y === x).length;

describe("Phase 6d economy positions", () => {
  it("an exposed enemy: it attacks, gems showing or not", () => {
    for (const level of [5, 10] as Level[]) expect(intents("attack", level), `L${level}`).toEqual(["attack", "attack", "attack", "attack"]);
  }, 300_000);

  it("an enemy sealed in thick reinforced ground: it mines where a deposit is in reach (L3 up), never below L3", () => {
    for (const level of [5, 7, 10] as Level[]) expect(count(intents("mine", level), "mine"), `L${level}`).toBeGreaterThanOrEqual(3);
    for (const level of [1, 2] as Level[]) expect(intents("mine", level)).not.toContain("mine");
    // What a mining shot takes, fired for real.
    const sc = ECONOMY.find((e) => e.id === "mine")!;
    let taken = 0;
    plans("mine", 10).forEach((p, i) => {
      const m = sc.make(SEEDS[i]);
      const before = m.purse[0];
      fireOn(m, p);
      if (intent(p) === "mine") taken += m.purse[0] - before;
    });
    expect(taken).toBeGreaterThan(0);
  }, 300_000);

  it("sealed in reinforced ground with gems: the stronger levels sometimes buy a round to open it, the weak never", () => {
    for (const level of [7, 10] as Level[]) expect(plans("premium", level).some((p) => p.buys.length > 0), `L${level}`).toBe(true);
    for (const level of [1, 2] as Level[]) expect(plans("premium", level).every((p) => p.buys.length === 0), `L${level}`).toBe(true);
  }, 300_000);

  it("an exposed enemy, rich: it buys nothing", () => {
    for (const level of [3, 5, 7, 10] as Level[]) expect(plans("waste", level).every((p) => p.buys.length === 0 && !p.build), `L${level}`).toBe(true);
  }, 300_000);

  it("low on health in the open against a bunkered enemy: it weighs building, finds no structure stops the reply, and attacks", () => {
    for (const level of [5, 10] as Level[]) {
      for (const p of plans("cover", level)) {
        expect(p.buildCheck, `L${level}`).toMatch(/bunker ->/);
        expect(p.build, `L${level}`).toBeUndefined();
      }
    }
  }, 300_000);

  it("low on health but the enemy nearly dead: it never builds, and the stronger levels finish it", () => {
    for (const level of [3, 5, 7, 10] as Level[]) expect(plans("nocover", level).every((p) => !p.build), `L${level}`).toBe(true);
    const sc = ECONOMY.find((e) => e.id === "nocover")!;
    for (const level of [7, 10] as Level[]) {
      plans("nocover", level).forEach((p, i) => expect(fireOn(sc.make(SEEDS[i]), p).kill, `L${level} seed ${SEEDS[i]}`).toBe(true));
    }
  }, 300_000);

  it("an ordinary exchange with a few gems: it attacks and keeps them", () => {
    for (const level of [3, 5, 7, 10] as Level[]) expect(intents("save", level), `L${level}`).toEqual(["attack", "attack", "attack", "attack"]);
  }, 300_000);

  it("the enemy nearly dead with rich gems showing: it goes for the kill, not the gems", () => {
    const sc = ECONOMY.find((e) => e.id === "kill")!;
    for (const level of [5, 7, 10] as Level[]) expect(intents("kill", level), `L${level}`).not.toContain("mine");
    for (const level of [7, 10] as Level[]) {
      plans("kill", level).forEach((p, i) => expect(fireOn(sc.make(SEEDS[i]), p).kill, `L${level} seed ${SEEDS[i]}`).toBe(true));
    }
  }, 300_000);

  it("no gems, no rounds, the enemy behind a wall: it fights with the basic weapons", () => {
    for (const level of [3, 5, 7, 10] as Level[]) {
      for (const p of plans("broke", level)) {
        expect(p.buys, `L${level}`).toEqual([]);
        expect(["mortar", "spike", "scatter"], `L${level}`).toContain(p.action.weapon);
        expect(p.fallback, `L${level}`).toBe(false);
      }
    }
  }, 300_000);

  it("is deterministic: the same position, level and seed plan the same turn", () => {
    for (const id of ["mine", "premium"]) {
      const sc = ECONOMY.find((e) => e.id === id)!;
      const a = planTurn(observe(sc.make(12), 0), profile(10), 12);
      const b = planTurn(observe(sc.make(12), 0), profile(10), 12);
      expect(b.action).toEqual(a.action);
      expect(b.buys).toEqual(a.buys);
      expect(b.build).toEqual(a.build);
    }
  }, 300_000);
});
