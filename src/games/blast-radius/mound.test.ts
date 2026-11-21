import { describe, expect, it } from "vitest";
import { gemLedger } from "./gems";
import { commitDeployment, describeShot, finishTurn, fire, newMatch } from "./logic";
import { CLEAR, moundHeight, raiseMound } from "./mound";
import { RULES_9 } from "./rules";
import { runShot, startShot, type ShotSim } from "./shot";
import { BARREL_LEN, muzzle, placeTank, tankContains, turretPivot, type Tank } from "./tanks";
import { AIR, REINFORCED, ROCK, SOIL, cloneTerrain, createTerrain, generateBattlefield, type Terrain } from "./terrain";
import { DIRT_BOMB, MORTAR } from "./weapons";

const M = DIRT_BOMB.mound!;

/** Flat soil from row `top` down. */
function flat(top = 400): Terrain {
  const t = createTerrain();
  for (let y = top; y < t.h; y++) t.cells.fill(SOIL, y * t.w, (y + 1) * t.w);
  return t;
}

/** Everything a mound may do to the ground: open air to soil, nothing else; each new cell rests on solid ground. */
function checkMound(before: Terrain, after: Terrain, tanks: readonly Tank[]): number {
  let added = 0;
  for (let i = 0; i < after.cells.length; i++) {
    if (before.cells[i] === after.cells[i]) continue;
    expect(before.cells[i]).toBe(AIR);
    expect(after.cells[i]).toBe(SOIL);
    added++;
    const x = i % after.w;
    const y = Math.floor(i / after.w);
    // Settled: solid directly below (or the field's floor).
    if (y + 1 < after.h) expect(after.cells[i + after.w]).not.toBe(AIR);
    for (const tank of tanks) {
      expect(tankContains(tank, x + 0.5, y + 0.5, 2)).toBe(false);
      const p = turretPivot(tank);
      expect(Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y)).toBeGreaterThanOrEqual(CLEAR);
    }
  }
  return added;
}

/** A Dirt Bomb dropped straight down at column x from just above the ground (or a given height). */
function drop(t: Terrain, tanks: Tank[], x: number, y = 100): ShotSim {
  const sim = startShot(t, tanks, 0, { angle: 90, power: 1 }, 0, DIRT_BOMB, RULES_9);
  sim.shells = [{ owner: 0, armed: true, x, y, vx: 0, vy: 50 }];
  return runShot(sim);
}

describe("the Dirt Bomb's mound", () => {
  it("is 16 high in the middle and tapers to nothing 26 either side", () => {
    expect(moundHeight(M, 0)).toBe(16);
    expect(moundHeight(M, 13)).toBe(12);
    expect(moundHeight(M, 26)).toBe(0);
    const t = flat();
    const before = cloneTerrain(t);
    const r = raiseMound(t, [], 600, 400, M);
    expect(checkMound(before, t, [])).toBe(r.cells);
    // On flat ground it's a hump: about 2/3 of 52 x 16.
    expect(r.cells).toBeGreaterThan(500);
    expect(r.cells).toBeLessThan(600);
    expect(t.cells[(400 - 16) * t.w + 600]).toBe(SOIL);
    expect(t.cells[(400 - 17) * t.w + 600]).toBe(AIR);
    expect(t.cells[399 * t.w + 574]).toBe(SOIL); // 25.5 out: 1 high
    expect(t.cells[399 * t.w + 573]).toBe(AIR);
    expect(r.changed).toEqual({ x0: 574, y0: 384, x1: 626, y1: 400 });
  });

  it("is the same every time: the same ground and landing give the same cells", () => {
    const b = generateBattlefield(77, "rolling", undefined, undefined, { rock: true, outcrops: true, settle: true });
    const a1 = cloneTerrain(b.terrain);
    const a2 = cloneTerrain(b.terrain);
    raiseMound(a1, [], 431.37, 300.8, M);
    raiseMound(a2, [], 431.37, 300.8, M);
    expect(a1.cells).toEqual(a2.cells);
  });

  it("only fills open air: rock, reinforced ground and soil already there are untouched", () => {
    const t = flat();
    for (let y = 380; y < 400; y++) for (let x = 590; x < 596; x++) t.cells[y * t.w + x] = REINFORCED; // a wall
    for (let y = 395; y < 400; y++) for (let x = 610; x < 630; x++) t.cells[y * t.w + x] = ROCK; // a boulder
    const before = cloneTerrain(t);
    const r = raiseMound(t, [], 600, 380, M);
    expect(checkMound(before, t, [])).toBe(r.cells);
    // The wall gets soil piled on top of it and banked against it, never replaced.
    for (let y = 380; y < 400; y++) for (let x = 590; x < 596; x++) expect(t.cells[y * t.w + x]).toBe(REINFORCED);
    expect(t.cells[379 * t.w + 592]).toBe(SOIL);
  });

  it("piles up under an overhang only as far as the ceiling, and never floats", () => {
    const t = flat();
    for (let y = 390; y < 393; y++) for (let x = 560; x < 640; x++) t.cells[y * t.w + x] = ROCK; // a ledge, 7 cells of air under it
    const before = cloneTerrain(t);
    const r = raiseMound(t, [], 600, 399, M); // landed in the gap under the ledge
    checkMound(before, t, []);
    expect(r.cells).toBeGreaterThan(0);
    // The gap fills to the ledge; nothing above the ledge (the soil started under it).
    for (let x = 575; x < 626; x++) for (let y = 300; y < 390; y++) expect(t.cells[y * t.w + x]).toBe(AIR);
  });

  it("won't heap up on top of a cliff beside where it lands, but falls down one", () => {
    const t = flat();
    for (let y = 300; y < 400; y++) for (let x = 610; x < 700; x++) t.cells[y * t.w + x] = SOIL; // a cliff 100 high, from x 610
    const before = cloneTerrain(t);
    raiseMound(t, [], 600, 400, M); // landed at its foot
    checkMound(before, t, []);
    for (let x = 610; x < 700; x++) expect(t.cells[299 * t.w + x]).toBe(AIR); // nothing on the cliff top
    expect(t.cells[399 * t.w + 600]).toBe(SOIL);
    // Landed on the cliff's edge: the soil on the far side falls to the ground below.
    const t2 = flat();
    for (let y = 300; y < 400; y++) for (let x = 610; x < 700; x++) t2.cells[y * t2.w + x] = SOIL;
    const before2 = cloneTerrain(t2);
    raiseMound(t2, [], 612, 300, M);
    checkMound(before2, t2, []);
    expect(t2.cells[299 * t2.w + 612]).toBe(SOIL);
    expect(t2.cells[399 * t2.w + 600]).toBe(SOIL);
  });

  it("stays inside the field at its edges and on the bedrock", () => {
    for (const x of [0, 3, 1196, 1199.9]) {
      const t = flat();
      const before = cloneTerrain(t);
      raiseMound(t, [], x, 400, M);
      checkMound(before, t, []);
    }
    const t = createTerrain(); // no ground at all: it lands on the bedrock under the field
    const r = raiseMound(t, [], 600, t.h, M);
    expect(r.cells).toBeGreaterThan(500);
    expect(t.cells[(t.h - 1) * t.w + 600]).toBe(SOIL);
  });

  it("never buries a tank: its box, its muzzle and the sky over its turret stay open", () => {
    const t = flat();
    const tanks = [placeTank(t, 0, 600), placeTank(t, 1, 900)];
    for (let i = 0; i < 6; i++) {
      const before = cloneTerrain(t);
      drop(t, tanks, 600 + (i % 3) * 8 - 8); // six mounds on top of it
      checkMound(before, t, tanks);
    }
    const me = tanks[0];
    expect(me.health).toBe(100);
    for (let a = 0; a <= 180; a += 5) {
      const m = muzzle(me, a);
      expect(t.cells[Math.floor(m.y) * t.w + Math.floor(m.x)]).toBe(AIR);
    }
    // A shaft of open sky over the turret.
    const p = turretPivot(me);
    for (let y = 0; y < p.y; y++) expect(t.cells[y * t.w + Math.round(p.x)]).toBe(AIR);
    // The ground round it is raised: soil banked against the hull and well above it beyond the clear space.
    expect(t.cells[395 * t.w + 600 - 17]).toBe(SOIL);
    let top = 400;
    while (t.cells[(top - 1) * t.w + 578] !== AIR) top--;
    expect(400 - top).toBeGreaterThan(20);
    // It can still fire out of the hollow: a steep Mortar shot climbs clear and lands far off.
    const shot = runShot(startShot(t, tanks, 0, { angle: 70, power: 70 }, 0, MORTAR, RULES_9));
    const burst = shot.events.find((e) => e.kind === "explode")!;
    expect(Math.abs(burst.x - me.x)).toBeGreaterThan(150);
    expect(tanks[0].health).toBe(100);
  });

  it("slides off a tank it lands on, and never hurts it", () => {
    const t = flat();
    const tanks = [placeTank(t, 0, 300), placeTank(t, 1, 900)];
    const before = cloneTerrain(t);
    const sim = drop(t, tanks, 900, 360); // straight onto P2's turret
    checkMound(before, t, tanks);
    expect(sim.events.find((e) => e.kind === "explode")).toMatchObject({ direct: 1, radius: 0 });
    expect(sim.events.some((e) => e.kind === "damage")).toBe(false);
    expect(tanks[1].health).toBe(100);
    expect(sim.events.find((e) => e.kind === "mound")).toMatchObject({ cells: expect.any(Number) });
    expect(describeShot(sim, 0)).toBe("The Dirt Bomb raised a mound of soil.");
    // Nothing over the tank's own columns.
    for (let x = 900 - 14; x <= 900 + 14; x++) for (let y = 0; y < 388; y++) expect(t.cells[y * t.w + x]).toBe(AIR);
  });

  it("keeps every rule on real maps, wherever it lands (caves, slopes, by tanks)", () => {
    let mounds = 0;
    for (const [seed, preset] of [[3, "rolling"], [8, "mountains"], [21, "cliffs"], [34, "valley"]] as const) {
      const b = generateBattlefield(seed, preset, undefined, undefined, { rock: true, outcrops: true, settle: true });
      const t = b.terrain;
      const tanks = b.spawns.map((x, i) => placeTank(t, i as 0 | 1, x));
      for (let k = 0; k < 60; k++) {
        // Spots all over: in the air, inside the ground, beside each tank.
        const x = k % 3 === 0 ? tanks[k % 2].x + ((k * 7) % 40) - 20 : (k * 97.3 + seed * 13) % t.w;
        const y = (k * 53.1 + seed * 29) % t.h;
        const before = cloneTerrain(t);
        const r = raiseMound(t, tanks, x, y, M);
        expect(checkMound(before, t, tanks)).toBe(r.cells);
        if (r.cells) mounds++;
      }
    }
    expect(mounds).toBeGreaterThan(150);
  });
});

describe("the Dirt Bomb and gems (rules 9)", () => {
  /** A rules 9 match past deployment, both staying put. */
  function battle(seed: number) {
    const m = newMatch(seed, "rolling", RULES_9);
    commitDeployment(m, { x: m.tanks[0].x, actions: [{ kind: "buy", item: "dirt-bomb" }, { kind: "buy", item: "dirt-bomb" }] });
    commitDeployment(m, { x: m.tanks[1].x, actions: [] });
    return m;
  }

  it("buries revealed gems again without collecting, losing or copying any", () => {
    const m = battle(4);
    const shown = m.gems.filter((g) => g.revealed && g.taken === null);
    expect(shown.length).toBeGreaterThan(0);
    const g = shown[0];
    const ledger = gemLedger(m.gems);
    const sim = fire(m, { angle: 90, power: 1 }, "dirt-bomb");
    sim.shells = [{ owner: 0, armed: true, x: g.x + 0.5, y: g.y - 30, vx: 0, vy: 50 }];
    const mining = finishTurn(m, runShot(sim));
    expect(mining?.value ?? 0).toBe(0);
    expect(gemLedger(m.gems)).toEqual(ledger);
    expect(g.taken).toBeNull();
    expect(g.revealed).toBe(true); // seen once, never un-seen
    expect(m.terrain.cells[(g.y - 6) * m.terrain.w + g.x]).not.toBe(AIR); // deeper under now
  });

  it("never brings back a gem that was collected: filling its hole doesn't put it back in the ground", () => {
    const m = battle(4);
    // P1 digs a gem out with a Mortar dropped on it, then P2's turn, then P1 fills the hole.
    const g = m.gems.find((x) => x.revealed && x.taken === null)!;
    const dig = fire(m, { angle: 90, power: 1 }, "mortar");
    dig.shells = [{ owner: 0, armed: true, x: g.x + 0.5, y: g.y - 20, vx: 0, vy: 60 }];
    finishTurn(m, runShot(dig));
    expect(g.taken).toBe(0);
    finishTurn(m, runShot(fire(m, { angle: 120, power: 5 })));
    const ledger = gemLedger(m.gems);
    const hole = cloneTerrain(m.terrain);
    const fill = fire(m, { angle: 90, power: 1 }, "dirt-bomb");
    fill.shells = [{ owner: 0, armed: true, x: g.x + 0.5, y: g.y - 40, vx: 0, vy: 60 }];
    finishTurn(m, runShot(fill));
    let refilled = 0;
    for (let y = g.y - 40; y < g.y + 40; y++) if (hole.cells[y * hole.w + g.x] === AIR && m.terrain.cells[y * hole.w + g.x] === SOIL) refilled++;
    expect(refilled).toBeGreaterThan(5); // the hole it came out of is partly ground again
    expect(g.taken).toBe(0);
    expect(gemLedger(m.gems)).toEqual(ledger);
  });
});

describe("the Dirt Bomb's numbers", () => {
  it("does no damage of any kind and cuts nothing", () => {
    expect(DIRT_BOMB).toMatchObject({ crater: 0, blastRadius: 0, damage: 0, directDamage: 0, maxSpeed: 650, windScale: 1, mound: { radius: 26, height: 16 } });
    expect(CLEAR).toBe(BARREL_LEN + 3);
  });
});
