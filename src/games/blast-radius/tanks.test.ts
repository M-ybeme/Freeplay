import { describe, expect, it } from "vitest";
import { DIRT, WORLD_H, carveCapsule, carveCircle, createTerrain, generateBattlefield, type Terrain } from "./terrain";
import { FALL_DAMAGE_PER_CELL, MAX_FALL_DAMAGE, MAX_TILT, SAFE_FALL, checkSupport, placeTank, settleTanks, stepTanks } from "./tanks";

function flat(top = 300): Terrain {
  const t = createTerrain();
  t.cells.fill(DIRT, top * t.w);
  return t;
}

describe("placing", () => {
  it("sits level on each spawn pad", () => {
    for (let seed = 0; seed < 200; seed++) {
      const b = generateBattlefield(seed);
      for (const [i, x] of b.spawns.entries()) {
        const tank = placeTank(b.terrain, i as 0 | 1, x);
        expect(tank.tilt).toBe(0);
        expect(tank.falling).toBe(false);
        expect(checkSupport(b.terrain, [tank])).toBe(false);
      }
    }
  });

  it("tilts to match a slope, right side down is positive, within limits", () => {
    const t = createTerrain();
    for (let x = 0; x < t.w; x++) for (let y = 300 + Math.round((x - 600) * 0.3); y < t.h; y++) t.cells[y * t.w + x] = DIRT;
    const tank = placeTank(t, 0, 600);
    expect(tank.tilt).toBeGreaterThan(0.2);
    expect(tank.tilt).toBeLessThanOrEqual(MAX_TILT);
  });
});

describe("falling", () => {
  it("stays put while ground remains under its middle", () => {
    const t = flat(300);
    const tank = placeTank(t, 0, 600);
    // A hole under one corner only.
    carveCircle(t, 611, 300, 6);
    expect(settleTanks(t, [tank])).toEqual([]);
    expect(tank.y).toBe(300);
  });

  it("falls into a crater and takes damage only beyond a safe drop", () => {
    const t = flat(300);
    const small = placeTank(t, 0, 300);
    const big = placeTank(t, 1, 900);
    carveCircle(t, 300, 300, 11); // a shallow drop
    carveCircle(t, 900, 330, 70); // a deep one
    const landings = settleTanks(t, [small, big]);
    expect(landings).toHaveLength(2);
    const [a, b] = [landings.find((l) => l.id === 0)!, landings.find((l) => l.id === 1)!];
    expect(a.distance).toBeLessThanOrEqual(SAFE_FALL);
    expect(a.damage).toBe(0);
    expect(small.health).toBe(100);
    expect(b.distance).toBeGreaterThan(SAFE_FALL);
    expect(b.damage).toBe(Math.min(MAX_FALL_DAMAGE, Math.round((b.distance - SAFE_FALL) * FALL_DAMAGE_PER_CELL)));
    expect(big.health).toBe(100 - b.damage);
    // It rests on the crater's floor.
    expect(big.y).toBeGreaterThan(380);
  });

  it("stays on a tunnel's roof, and drops to its floor when the roof goes", () => {
    const t = flat(300);
    const tank = placeTank(t, 0, 600);
    carveCapsule(t, 500, 340, 700, 340, 10);
    expect(settleTanks(t, [tank])).toEqual([]);
    expect(tank.y).toBe(300);
    // Blow the roof away: the tank drops into the tunnel and lands on its floor, which keeps its shape.
    carveCircle(t, 600, 305, 28);
    settleTanks(t, [tank]);
    expect(tank.y).toBeGreaterThanOrEqual(345);
    expect(tank.y).toBeLessThanOrEqual(351);
  });

  it("lands on a ledge one cell thick however fast it's falling", () => {
    const t = createTerrain();
    t.cells.fill(DIRT, 100 * t.w, 100 * t.w + t.w); // a one-cell shelf at the top
    t.cells.fill(DIRT, 590 * t.w + 500, 590 * t.w + 700); // a one-cell ledge near the bottom
    const tank = placeTank(t, 0, 600);
    expect(tank.y).toBe(100);
    t.cells.fill(0, 100 * t.w, 100 * t.w + t.w);
    settleTanks(t, [tank]);
    expect(tank.y).toBe(590);
  });

  it("stops on bedrock when the ground is gone all the way down", () => {
    const t = flat(300);
    const tank = placeTank(t, 0, 600);
    for (let y = 300; y < WORLD_H; y++) t.cells.fill(0, y * t.w + 570, y * t.w + 630);
    const [landing] = settleTanks(t, [tank]);
    expect(tank.y).toBe(WORLD_H);
    expect(landing.damage).toBe(MAX_FALL_DAMAGE);
  });

  it("plays out identically every time", () => {
    const run = () => {
      const b = generateBattlefield(42, "cliffs");
      const tanks = b.spawns.map((x, i) => placeTank(b.terrain, i as 0 | 1, x));
      carveCircle(b.terrain, b.spawns[0], surfaceY0(b.terrain, b.spawns[0]) + 20, 45);
      const steps: number[] = [];
      checkSupport(b.terrain, tanks);
      while (tanks.some((k) => k.falling)) {
        stepTanks(b.terrain, tanks);
        steps.push(tanks[0].y);
      }
      return { steps, tanks };
    };
    expect(run()).toEqual(run());
  });
});

function surfaceY0(t: Terrain, x: number): number {
  for (let y = 0; y < t.h; y++) if (t.cells[y * t.w + x]) return y;
  return t.h;
}
