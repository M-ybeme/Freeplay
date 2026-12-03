import { describe, expect, it } from "vitest";
import { aiBot, playMatch } from "./aiMatch";
import { PRESETS } from "./terrain";

/*
 * Phase 6f: the ends of the difficulty curve, cheaply (the full curve is in
 * ai-report.test.ts, "Phase 6f report": every level against the one below
 * and two below, 72 matches each). Level 10 beats level 1 nearly always;
 * level 1 is weak, not broken: it always fires a planned shot and never
 * destroys itself.
 */

describe("Phase 6f difficulty curve, its ends", () => {
  it("level 10 beats level 1 on every map from either seat, and level 1 plays a real game", () => {
    let wins = 0;
    let n = 0;
    for (const preset of PRESETS) {
      for (const seat of [0, 1] as const) {
        const bots = seat === 0 ? ([aiBot(10), aiBot(1)] as const) : ([aiBot(1), aiBot(10)] as const);
        const r = playMatch({ seed: 101, preset, bots: [bots[0], bots[1]], botSeed: 1 });
        n += 1;
        if (r.match.winner === seat) wins += 1;
        const weak = r.turns.filter((t) => t.player !== seat);
        expect(weak.length, preset).toBeGreaterThan(0);
        expect(weak.every((t) => !t.plan.fallback && t.refused.length === 0), preset).toBe(true);
        expect(weak.reduce((s, t) => s + t.taken, 0), preset).toBeLessThan(100);
      }
    }
    expect(wins).toBeGreaterThanOrEqual(n - 1);
  }, 300_000);
});
