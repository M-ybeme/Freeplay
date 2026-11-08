import { describe, expect, it } from "vitest";
import { makeRng } from "./rng";
import { GRAVITY, advance, blastDamage, damageTaken, flightStep, launchSpeed, makeShell, runShot, startShot, stepShot, type ShotSim } from "./shot";
import { DT, TANK_H, TANK_W, placeTank, type PlayerId, type Tank } from "./tanks";
import { DIRT, WORLD_H, cloneTerrain, createTerrain, generateBattlefield, surfaceY, type Terrain } from "./terrain";
import { STANDARD_SHELL } from "./weapons";

function flat(top = 400): Terrain {
  const t = createTerrain();
  t.cells.fill(DIRT, top * t.w);
  return t;
}

function fingerprint(t: Terrain): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < t.cells.length; i++) h = Math.imul(h ^ t.cells[i], 0x01000193);
  return h >>> 0;
}

function two(t: Terrain, a: number, b: number): Tank[] {
  return [placeTank(t, 0, a), placeTank(t, 1, b)];
}

/** Where a shell would first touch something, without changing anything. */
function landing(sim: ShotSim): { x: number; y: number; kind: string } {
  const shell = { ...sim.shells[0] };
  for (let i = 0; i < 10000; i++) {
    const hit = flightStep(shell, sim.terrain, sim.tanks, sim.windAccel);
    if (hit) return hit;
  }
  throw new Error("never landed");
}

describe("flight", () => {
  it("flies a gravity arc: range close to v²/g on open flat ground", () => {
    const t = flat(400);
    const tanks = two(t, 100, 1150);
    const sim = startShot(t, tanks, 0, { angle: 45, power: 60 }, 0);
    const v = launchSpeed(60);
    const hit = landing(sim);
    // Launched a little above the ground, so it carries slightly past v²/g.
    const range = hit.x - sim.shells[0].x;
    expect(range).toBeGreaterThan((v * v) / GRAVITY);
    expect(range).toBeLessThan((v * v) / GRAVITY + 40);
    expect(hit.kind).toBe("ground");
  });

  it("mirrors exactly: the same shot to the left lands the same distance away", () => {
    const t = flat(400);
    const tanks = two(t, 600, 1190);
    const right = landing(startShot(t, tanks, 0, { angle: 40, power: 50 }, 0));
    const left = landing(startShot(t, tanks, 0, { angle: 140, power: 50 }, 0));
    expect(right.x - 600).toBeCloseTo(600 - left.x, 6);
  });

  it("is pushed by the wind, more by stronger wind", () => {
    const t = flat(400);
    const tanks = two(t, 300, 1190);
    const at = (wind: number) => landing(startShot(t, tanks, 0, { angle: 60, power: 55 }, wind)).x;
    expect(at(4)).toBeGreaterThan(at(0));
    expect(at(10)).toBeGreaterThan(at(4));
    expect(at(-6)).toBeLessThan(at(0));
  });

  it("stops at a wall one cell thick, however fast it's going", () => {
    const t = flat(500);
    for (let y = 0; y < 500; y++) t.cells[y * t.w + 400] = DIRT;
    const tanks = two(t, 200, 1100);
    const hit = landing(startShot(t, tanks, 0, { angle: 10, power: 100 }, 0));
    expect(hit.kind).toBe("ground");
    expect(Math.floor(hit.x)).toBe(400);
  });

  it("is gone once it's well past the side of the field", () => {
    const t = flat(500);
    const tanks = two(t, 1100, 1180);
    const sim = runShot(startShot(t, tanks, 0, { angle: 20, power: 100 }, 0));
    expect(sim.events.map((e) => e.kind)).toEqual(["launch", "leave"]);
    expect(fingerprint(t)).toBe(fingerprint(flat(500)));
  });

  it("gives up on a shell that never comes back down", () => {
    const t = flat(500);
    const tanks = two(t, 300, 900);
    const rocket = { ...STANDARD_SHELL, maxSpeed: 20000 };
    const sim = runShot(startShot(t, tanks, 0, { angle: 90, power: 100 }, 0, rocket));
    expect(sim.events.map((e) => e.kind)).toEqual(["launch", "fizzle"]);
  });
});

describe("hitting tanks", () => {
  it("scores a direct hit on a tank in the way", () => {
    const t = flat(400);
    const tanks = two(t, 300, 420);
    const sim = runShot(startShot(t, tanks, 0, { angle: 3, power: 100 }, 0));
    const explode = sim.events.find((e) => e.kind === "explode")!;
    expect(explode).toMatchObject({ direct: 1 });
    const hits = sim.events.filter((e) => e.kind === "damage" && e.id === 1);
    expect(hits[0]).toMatchObject({ cause: "direct", amount: STANDARD_SHELL.directDamage });
    // The crater it leaves drops the tank a little: the rest is fall damage.
    expect(hits.slice(1).every((e) => e.kind === "damage" && e.cause === "fall")).toBe(true);
    expect(tanks[1].health).toBe(100 - damageTaken(sim)[1]);
    expect(damageTaken(sim)[1]).toBeGreaterThanOrEqual(STANDARD_SHELL.directDamage);
  });

  it("hits what's drawn: just over the hull's top edge misses, just under it hits", () => {
    const t = flat(400);
    const tanks = two(t, 200, 700);
    const target = tanks[1];
    // A shell travelling level, skimming the top of the target's box.
    const skim = (y: number) => {
      const shell = { x: 600, y, vx: 400, vy: 0, owner: 0 as PlayerId, armed: true };
      for (let i = 0; i < 60; i++) {
        shell.vy = 0;
        const hit = flightStep(shell, t, tanks, -0);
        if (hit) return hit.kind;
      }
      return "none";
    };
    expect(skim(target.y - TANK_H - 3)).toBe("none");
    expect(skim(target.y - TANK_H + 1)).toBe("tank");
    expect(TANK_W).toBeGreaterThan(20);
  });

  it("never hits its own tank on the way out, even fired flat", () => {
    const t = flat(400);
    const tanks = two(t, 300, 1100);
    // (Straight up comes back down on it: that's the next test.)
    for (const angle of [0, 5, 30, 60, 120, 150, 175, 180]) {
      const tt = cloneTerrain(t);
      const tk = two(tt, 300, 1100);
      const sim = runShot(startShot(tt, tk, 0, { angle, power: 40 }, 0));
      const ex = sim.events.find((e) => e.kind === "explode");
      expect(ex && ex.kind === "explode" ? ex.direct : null).not.toBe(0);
    }
    void tanks;
  });

  it("can hit its own tank on the way down", () => {
    const t = flat(400);
    const tanks = two(t, 300, 1100);
    const sim = runShot(startShot(t, tanks, 0, { angle: 90, power: 50 }, 0));
    expect(sim.events.find((e) => e.kind === "explode")).toMatchObject({ direct: 0 });
    expect(sim.events.find((e) => e.kind === "damage")).toMatchObject({ id: 0, cause: "direct", amount: STANDARD_SHELL.directDamage });
    expect(tanks[0].health).toBe(100 - damageTaken(sim)[0]);
  });

  it("blows up at the muzzle when the barrel is against a wall, and the blast hurts the shooter", () => {
    const t = flat(400);
    const tanks = two(t, 300, 1100);
    // A wall rising just right of the tank, taller than the turret.
    for (let y = 300; y < 400; y++) t.cells.fill(DIRT, y * t.w + 318, y * t.w + 340);
    const sim = runShot(startShot(t, tanks, 0, { angle: 10, power: 80 }, 0));
    const ex = sim.events.find((e) => e.kind === "explode");
    expect(ex).toBeDefined();
    expect(damageTaken(sim)[0]).toBeGreaterThan(20);
  });
});

describe("explosions", () => {
  it("does full blast damage at the centre, none at the edge, in between linearly", () => {
    expect(blastDamage(0)).toBe(STANDARD_SHELL.damage);
    expect(blastDamage(STANDARD_SHELL.blastRadius)).toBe(0);
    expect(blastDamage(STANDARD_SHELL.blastRadius / 2)).toBe(Math.round(STANDARD_SHELL.damage / 2));
    expect(blastDamage(999)).toBe(0);
  });

  it("damages a tank near a miss, measured to its nearest edge", () => {
    const t = flat(400);
    const tanks = two(t, 200, 700);
    const shell = { x: 700 + TANK_W / 2 + 20, y: 380, vx: 0, vy: 200, owner: 0 as PlayerId, armed: true };
    const sim = startShot(t, tanks, 0, { angle: 45, power: 10 }, 0);
    sim.shells = [shell];
    runShot(sim);
    // The blast is about 20 cells from the hull's edge.
    const d = damageTaken(sim)[1];
    expect(d).toBeGreaterThan(blastDamage(24));
    expect(d).toBeLessThanOrEqual(blastDamage(18));
  });

  it("finishes every fall before the shot is done, and records fall damage", () => {
    const t = flat(300);
    // A deep shaft under where the shell will land next to the target.
    const tanks = two(t, 200, 700);
    for (let y = 300; y < 420; y++) t.cells.fill(0, y * t.w + 680, y * t.w + 720);
    for (let y = 300; y < 305; y++) t.cells.fill(DIRT, y * t.w + 680, y * t.w + 720); // a thin lid the tank rests on
    const sim = startShot(t, tanks, 0, { angle: 45, power: 10 }, 0);
    sim.shells = [{ x: 712, y: 280, vx: 0, vy: 50, owner: 0, armed: true }];
    let sawFalling = false;
    while (sim.phase !== "done") {
      stepShot(sim);
      if (sim.phase === "settle" && tanks[1].falling) sawFalling = true;
    }
    expect(sawFalling).toBe(true);
    expect(tanks[1].falling).toBe(false);
    const kinds = sim.events.map((e) => (e.kind === "damage" ? `damage:${e.cause}` : e.kind));
    expect(kinds.indexOf("explode")).toBeLessThan(kinds.indexOf("land"));
    expect(kinds).toContain("damage:fall");
  });

  it("can destroy both tanks at once", () => {
    const t = flat(400);
    const tanks = two(t, 560, 640);
    tanks[0].health = 10;
    tanks[1].health = 10;
    const sim = startShot(t, tanks, 0, { angle: 45, power: 10 }, 0);
    sim.shells = [{ x: 600, y: 380, vx: 0, vy: 100, owner: 0, armed: true }];
    runShot(sim);
    expect(sim.events.filter((e) => e.kind === "destroyed").map((e) => (e as { id: number }).id).sort()).toEqual([0, 1]);
    expect(tanks.every((k) => k.health === 0)).toBe(true);
  });
});

describe("determinism", () => {
  /** Plays a shot to the end with frames of the given lengths, like the screen does. */
  function playAt(frames: () => number, seed: number, angle: number, power: number, wind: number) {
    const b = generateBattlefield(seed);
    const tanks = b.spawns.map((x, i) => placeTank(b.terrain, i as PlayerId, x));
    const sim = startShot(b.terrain, tanks, 0, { angle, power }, wind);
    let carry = 0;
    let guard = 0;
    while (sim.phase !== "done" && guard++ < 100000) carry = advance(sim, carry, frames());
    return { events: JSON.stringify(sim.events), tanks: JSON.stringify(tanks), ground: fingerprint(b.terrain), time: sim.time };
  }

  it("gives identical results at any frame rate", () => {
    const shots = [
      [3, 55, 62, 0],
      [8, 40, 75, 6],
      [21, 70, 48, -9],
      [34, 30, 90, 3],
      [55, 60, 100, 10],
      [89, 85, 35, 0],
    ] as const;
    for (const [seed, angle, power, wind] of shots) {
      const jitter = makeRng(seed);
      const runs = [
        playAt(() => 1 / 30, seed, angle, power, wind),
        playAt(() => 1 / 60, seed, angle, power, wind),
        playAt(() => 1 / 144, seed, angle, power, wind),
        playAt(() => 0.001 + jitter() * 0.05, seed, angle, power, wind),
        playAt(() => DT, seed, angle, power, wind),
      ];
      for (const r of runs.slice(1)) expect(r).toEqual(runs[0]);
    }
  });

  it("matches running the shot all at once (what tests and the computer use)", () => {
    const b = generateBattlefield(77);
    const tanks = b.spawns.map((x, i) => placeTank(b.terrain, i as PlayerId, x));
    const sim = runShot(startShot(b.terrain, tanks, 0, { angle: 50, power: 70 }, 4));
    const live = (() => {
      const c = generateBattlefield(77);
      const k = c.spawns.map((x, i) => placeTank(c.terrain, i as PlayerId, x));
      const s = startShot(c.terrain, k, 0, { angle: 50, power: 70 }, 4);
      let carry = 0;
      while (s.phase !== "done") carry = advance(s, carry, 1 / 60);
      return { events: s.events, ground: fingerprint(c.terrain) };
    })();
    expect(live.events).toEqual(sim.events);
    expect(live.ground).toBe(fingerprint(b.terrain));
  });

  it("launches from the barrel's tip, for both players", () => {
    const t = flat(400);
    const tanks = two(t, 300, 900);
    const s0 = makeShell(tanks[0], { angle: 45, power: 50 });
    const s1 = makeShell(tanks[1], { angle: 135, power: 50 });
    expect(s0.x - 300).toBeCloseTo(900 - s1.x, 6);
    expect(s0.y).toBeCloseTo(s1.y, 6);
    expect(s0.y).toBeLessThan(400 - TANK_H / 2);
    expect(surfaceY(t, 300)).toBe(400);
    expect(WORLD_H).toBe(600);
  });
});
