import { describe, expect, it } from "vitest";
import { profile, profile6a, type Level } from "./ai";
import { tally } from "./aiTactics.shared";

/* Split from aiTactics.test.ts (Phase 8a) so this long test runs beside the others. */
const level: Level = 10;

describe("Phase 6b tactics, paired against 6a", () => {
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
});
