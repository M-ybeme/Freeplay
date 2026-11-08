import { describe, expect, it } from "vitest";
import {
  DEFAULT_AIMS,
  applyEdit,
  clampAim,
  describeShot,
  finishEdit,
  finishTurn,
  fire,
  isSavedMatch,
  newMatch,
  restore,
  saveOf,
  windFor,
  winnerOf,
  type Match,
} from "./logic";
import { MAX_WIND, runShot, startShot } from "./shot";
import { placeTank } from "./tanks";
import { DIRT, createTerrain, surfaceY, type Terrain } from "./terrain";

function fingerprint(t: Terrain): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < t.cells.length; i++) h = Math.imul(h ^ t.cells[i], 0x01000193);
  return h >>> 0;
}

/** A match on hand-made flat ground with the tanks where a test wants them. */
function flatMatch(a = 300, b = 900): Match {
  const m = newMatch(1, "flats");
  const t = createTerrain();
  t.cells.fill(DIRT, 400 * t.w);
  m.terrain = t;
  m.tanks = [placeTank(t, 0, a), placeTank(t, 1, b)];
  m.wind = 0;
  return m;
}

function shoot(m: Match, angle: number, power: number) {
  const sim = runShot(fire(m, { angle, power }));
  finishTurn(m);
  return sim;
}

describe("turns", () => {
  it("starts with Player 1, full health and default aims", () => {
    const m = newMatch(5);
    expect(m.turn).toBe(0);
    expect(m.turnNumber).toBe(0);
    expect(m.tanks.map((t) => t.health)).toEqual([100, 100]);
    expect(m.aims).toEqual(DEFAULT_AIMS);
    expect(m.winner).toBeNull();
  });

  it("passes the turn after a shot has fully played out, and changes the wind", () => {
    const m = newMatch(5);
    const winds = [m.wind];
    shoot(m, 60, 40);
    expect(m.turn).toBe(1);
    expect(m.turnNumber).toBe(1);
    winds.push(m.wind);
    shoot(m, 120, 40);
    expect(m.turn).toBe(0);
    expect(m.wind).toBe(windFor(5, 2));
    expect(winds).toEqual([windFor(5, 0), windFor(5, 1)]);
  });

  it("remembers each player's last aim", () => {
    const m = newMatch(5);
    shoot(m, 61, 47);
    shoot(m, 118, 52);
    expect(m.aims).toEqual([
      { angle: 61, power: 47 },
      { angle: 118, power: 52 },
    ]);
  });

  it("keeps aims in range and whole", () => {
    expect(clampAim({ angle: -20, power: 0 })).toEqual({ angle: 0, power: 1 });
    expect(clampAim({ angle: 200.4, power: 140 })).toEqual({ angle: 180, power: 100 });
    expect(clampAim({ angle: 44.6, power: 50.5 })).toEqual({ angle: 45, power: 51 });
  });

  it("makes wind that's reproducible, sometimes calm, both ways, never past the limit", () => {
    const w = Array.from({ length: 2000 }, (_, i) => windFor(9, i));
    expect(w).toEqual(Array.from({ length: 2000 }, (_, i) => windFor(9, i)));
    expect(Math.max(...w.map(Math.abs))).toBeLessThanOrEqual(MAX_WIND);
    const calm = w.filter((x) => x === 0).length / w.length;
    expect(calm).toBeGreaterThan(0.08);
    expect(calm).toBeLessThan(0.25);
    expect(w.filter((x) => x < 0).length).toBeGreaterThan(700);
    expect(w.filter((x) => x > 0).length).toBeGreaterThan(700);
    expect(w.filter((x) => Math.abs(x) >= 8).length).toBeGreaterThan(50);
  });
});

describe("winning", () => {
  it("ends the match when a tank is destroyed, without passing the turn", () => {
    const m = flatMatch(300, 420);
    m.tanks[1].health = 20;
    const sim = shoot(m, 3, 100);
    expect(m.winner).toBe(0);
    expect(m.turn).toBe(0);
    expect(describeShot(sim, 0)).toMatch(/Player 2 destroyed!/);
  });

  it("can be lost by your own shot", () => {
    const m = flatMatch(300, 900);
    m.tanks[0].health = 30;
    const sim = shoot(m, 90, 50); // straight up, straight back down
    expect(m.winner).toBe(1);
    expect(describeShot(sim, 0)).toMatch(/Player 1 \(self\): direct hit/);
  });

  it("is a draw when both are destroyed by the same shot", () => {
    const m = flatMatch(560, 640);
    m.tanks[0].health = 5;
    m.tanks[1].health = 5;
    const sim = startShot(m.terrain, m.tanks, 0, { angle: 45, power: 10 }, 0);
    sim.shell = { x: 600, y: 380, vx: 0, vy: 100, owner: 0, armed: true };
    runShot(sim);
    finishTurn(m);
    expect(m.winner).toBe("draw");
    expect(describeShot(sim, 0)).toMatch(/Player 1 and Player 2 destroyed!/);
  });

  it("reports only who's left", () => {
    const t = [placeTank(createTerrain(), 0, 100), placeTank(createTerrain(), 1, 900)];
    expect(winnerOf(t)).toBeNull();
    t[0].health = 0;
    expect(winnerOf(t)).toBe(1);
    t[1].health = 0;
    expect(winnerOf(t)).toBe("draw");
  });

  it("can be played to the end: a full match finishes with a winner", () => {
    // Two players trading the same rough aims until one falls (or both).
    const m = newMatch(2024, "rolling");
    for (let i = 0; i < 400 && m.winner === null; i++) {
      const facing = m.turn === 0 ? 1 : -1;
      const other = m.tanks[1 - m.turn];
      const me = m.tanks[m.turn];
      // A crude aimer: 45 degrees, power from distance, nudged by the wind.
      const d = Math.abs(other.x - me.x);
      const power = Math.min(100, Math.sqrt((d * 300) / 650 ** 2) * 100 + ((i * 7) % 11) - 5 - facing * m.wind * 0.6);
      shoot(m, m.turn === 0 ? 45 : 135, power);
    }
    expect(m.winner).not.toBeNull();
    expect(m.log.length).toBeGreaterThan(1);
  });
});

describe("messages", () => {
  it("says when a shot misses or leaves the field", () => {
    const m = flatMatch(300, 1100);
    expect(describeShot(runShot(fire(m, { angle: 45, power: 40 })), 0)).toBe("Missed.");
    const n = flatMatch(1150, 1190);
    n.turn = 0;
    expect(describeShot(runShot(fire(n, { angle: 30, power: 100 })), 0)).toBe("The shell flew off the field.");
  });

  it("splits damage by cause", () => {
    const m = flatMatch(300, 420);
    const sim = shoot(m, 3, 100);
    expect(describeShot(sim, 0)).toMatch(/^Player 2: direct hit, 60/);
  });
});

describe("development edits", () => {
  it("change the ground and drop tanks, but never pass the turn", () => {
    const m = newMatch(3);
    const x = m.tanks[0].x;
    const sim = applyEdit(m, { kind: "crater", x, y: surfaceY(m.terrain, x) + 40, r: 60 })!;
    runShot(sim);
    finishEdit(m);
    expect(m.turn).toBe(0);
    expect(m.turnNumber).toBe(0);
    expect(m.tanks[0].y).toBeGreaterThan(surfaceY(newMatch(3).terrain, x));
  });

  it("are ignored when they change nothing", () => {
    const m = newMatch(3);
    expect(applyEdit(m, { kind: "crater", x: 600, y: 5, r: 20 })).toBeNull();
    expect(m.log).toEqual([]);
  });
});

describe("saving", () => {
  it("restores a match exactly by replaying its shots and edits", () => {
    const m = newMatch(4242, "cliffs");
    shoot(m, 50, 60);
    runShot(applyEdit(m, { kind: "tunnel", x0: 500, y0: 420, x1: 700, y1: 430, r: 9 })!);
    finishEdit(m);
    shoot(m, 130, 70);
    shoot(m, 40, 85);
    runShot(applyEdit(m, { kind: "dirt", x: 600, y: 200, r: 28 })!);
    finishEdit(m);
    const saved = JSON.parse(JSON.stringify(saveOf(m)));
    expect(isSavedMatch(saved)).toBe(true);
    const r = restore(saved);
    expect(fingerprint(r.terrain)).toBe(fingerprint(m.terrain));
    expect(r.tanks).toEqual(m.tanks);
    expect([r.turn, r.turnNumber, r.wind, r.winner]).toEqual([m.turn, m.turnNumber, m.wind, m.winner]);
    expect(r.aims).toEqual(m.aims);
  });

  it("rejects anything that isn't a saved match", () => {
    for (const bad of [null, 1, {}, { version: 2, seed: 1, choice: "random", log: [] }, { version: 1, seed: 1.5, choice: "random", log: [] }, { version: 1, seed: 1, choice: "moon", log: [] }, { version: 1, seed: 1, choice: "random", log: [{ kind: "shot", angle: "x", power: 1 }] }, { version: 1, seed: 1, choice: "random", log: [{ kind: "edit", edit: { kind: "nuke" } }] }]) {
      expect(isSavedMatch(bad)).toBe(false);
    }
  });
});
