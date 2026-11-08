import { describe, expect, it } from "vitest";
import { windFor } from "./logic";
import { WIND_ACCEL, blastDamage, flightStep, makeShell } from "./shot";
import { distanceToTank, placeTank, type PlayerId } from "./tanks";
import { PRESETS, generateBattlefield } from "./terrain";
import { STANDARD_SHELL } from "./weapons";

/*
 * Map fairness with real shells: from each spawn there must be some aim
 * that seriously hurts the other player. Not an easy shot, not the same
 * odds for both, just a real chance. (A wider survey of 150 maps found
 * 0.1-3.6% of all aims deal 20+ damage; Mountains and Cliffs are hardest.)
 */

/** Searches aims from `me` and returns the first one dealing at least `min` damage to the other tank. */
function findShot(seed: number, preset: (typeof PRESETS)[number], me: PlayerId, wind: number, min: number) {
  const b = generateBattlefield(seed, preset);
  const tanks = b.spawns.map((x, i) => placeTank(b.terrain, i as PlayerId, x));
  const target = tanks[1 - me];
  for (let angle = 1; angle < 180; angle += 2) {
    for (let power = 4; power <= 100; power += 3) {
      const shell = makeShell(tanks[me], { angle, power });
      let hit = null;
      for (let i = 0; i < 2400 && !hit; i++) hit = flightStep(shell, b.terrain, tanks, wind * WIND_ACCEL);
      if (!hit || hit.kind === "leave") continue;
      const dmg = hit.kind === "tank" && hit.id === target.id ? STANDARD_SHELL.directDamage : blastDamage(distanceToTank(target, hit.x, hit.y));
      if (dmg >= min) return { angle, power, dmg };
    }
  }
  return null;
}

describe("every preset gives both players a real shot", () => {
  for (const preset of PRESETS) {
    it(`${preset}: both players can deal 20+ from the start, calm or windy`, () => {
      for (const seed of [700, 701, 702]) {
        for (const me of [0, 1] as const) {
          expect(findShot(seed, preset, me, 0, 20), `seed ${seed}, player ${me + 1}, calm`).not.toBeNull();
          expect(findShot(seed, preset, me, windFor(seed, 0), 20), `seed ${seed}, player ${me + 1}, wind`).not.toBeNull();
        }
      }
    });
  }
});
