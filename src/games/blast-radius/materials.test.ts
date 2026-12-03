import { describe, expect, it } from "vitest";
import { newMatch, restore, saveOf, isSavedMatch, fire, finishTurn, applyEdit, finishEdit, type Match } from "./logic";
import { CLASSIC_RULES, RULES_2, type Rules } from "./rules";
import { coverFor, runShot, startShot, type ShotSim } from "./shot";
import { placeTank, type PlayerId, type Tank } from "./tanks";
import {
  AIR,
  PRESETS,
  REINFORCED,
  ROCK,
  SOIL,
  carveBlast,
  carveCircle,
  cellAt,
  cloneTerrain,
  coverBetween,
  createTerrain,
  generateBattlefield,
  paintEllipse,
  surfaceY,
  type Terrain,
} from "./terrain";
import { STANDARD_SHELL } from "./weapons";

const RESIST = RULES_2.blast!.resist;
const SHIELD = RULES_2.blast!.shield;

/** Soil from row `top` down. */
function ground(top = 400): Terrain {
  const t = createTerrain();
  t.cells.fill(SOIL, top * t.w);
  return t;
}

function fillRect(t: Terrain, x0: number, y0: number, x1: number, y1: number, m: number): void {
  for (let y = y0; y < y1; y++) t.cells.fill(m, y * t.w + x0, y * t.w + x1);
}

function count(t: Terrain, m: number, x0 = 0, y0 = 0, x1 = t.w, y1 = t.h): number {
  let n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (t.cells[y * t.w + x] === m) n++;
  return n;
}

/** Same cells? (A plain loop: deep-equal on 720,000 cells is far too slow.) */
function sameCells(a: Terrain, b: Terrain): boolean {
  if (a.cells.length !== b.cells.length) return false;
  for (let i = 0; i < a.cells.length; i++) if (a.cells[i] !== b.cells[i]) return false;
  return true;
}

/** Cells that changed from solid to air between two terrains. */
function removed(before: Terrain, after: Terrain): number {
  let n = 0;
  for (let i = 0; i < before.cells.length; i++) if (before.cells[i] !== AIR && after.cells[i] === AIR) n++;
  return n;
}

/**
 * A shell placed by hand (no aiming), so a test can put a blast exactly
 * where it wants: it flies from (x, y) with velocity (vx, vy), no wind.
 */
function shellAt(t: Terrain, tanks: Tank[], x: number, y: number, vx: number, vy: number, rules: Rules = RULES_2): ShotSim {
  const sim = startShot(t, tanks, 0, { angle: 90, power: 1 }, 0, STANDARD_SHELL, rules);
  sim.shells = [{ x, y, vx, vy, owner: 0, armed: true }];
  return runShot(sim);
}

const blastDealt = (sim: ShotSim, id: PlayerId) => sim.events.filter((e) => e.kind === "damage" && e.id === id && e.cause === "blast").reduce((s, e) => s + (e as { amount: number }).amount, 0);

/** Player 1 far away on the left; player 2, the target, at x = 600 on ground at row 400. */
function targetSetup(t: Terrain): Tank[] {
  return [placeTank(t, 0, 100), placeTank(t, 1, 600)];
}

describe("blast resistance", () => {
  it("in soil, a blast is exactly the classic round crater", () => {
    for (const [x, y, r] of [
      [600, 400, 30],
      [300.3, 455.7, 22],
      [10, 590, 40],
      [900.5, 420.25, 55],
    ]) {
      const a = ground();
      const b = ground();
      expect(carveBlast(a, x, y, r, RESIST)).toEqual(carveCircle(b, x, y, r));
      expect(sameCells(a, b)).toBe(true);
    }
  });

  it("rock shrinks the crater, reinforced ground shrinks it more", () => {
    const sizes: Record<number, number> = {};
    for (const m of [SOIL, ROCK, REINFORCED]) {
      const t = createTerrain();
      fillRect(t, 0, 400, t.w, t.h, m);
      const before = cloneTerrain(t);
      carveBlast(t, 600, 400.5, 30, RESIST);
      sizes[m] = removed(before, t);
    }
    expect(sizes[ROCK]).toBeLessThan(sizes[SOIL] * 0.25);
    expect(sizes[REINFORCED]).toBeLessThan(sizes[ROCK] * 0.5);
    expect(sizes[REINFORCED]).toBeGreaterThan(0);
  });

  it("hard ground shields the soil behind it from being dug out", () => {
    const open = ground();
    const walled = ground();
    fillRect(walled, 606, 360, 612, 400, ROCK); // a rock wall standing on the ground, right of the blast
    carveBlast(open, 600, 395, 30, RESIST);
    carveBlast(walled, 600, 395, 30, RESIST);
    // Soil beyond the wall and above ground level: none of it in the open case either (it's air); compare the ground
    // under and behind the wall instead.
    const behindOpen = count(open, AIR, 612, 400, 640, 430);
    const behindWalled = count(walled, AIR, 612, 400, 640, 430);
    expect(behindWalled).toBeLessThan(behindOpen);
    // The near side is dug out just the same.
    expect(count(walled, AIR, 570, 400, 600, 430)).toBe(count(open, AIR, 570, 400, 600, 430));
  });

  it("works out every cell against the ground as it was before the blast", () => {
    // Thin, alternating layers: if removing a cell changed the cost of a later one, the result would depend on visiting order.
    const t = ground(300);
    for (let y = 300; y < 360; y += 4) fillRect(t, 520, y, 680, y + 2, y % 8 === 0 ? ROCK : REINFORCED);
    const pristine = cloneTerrain(t);
    carveBlast(t, 600.3, 330.6, 34, RESIST);
    // Independent reference: the same rule, evaluated cell by cell on an untouched copy.
    for (let y = 290; y < 370; y++) {
      for (let x = 560; x < 640; x++) {
        const was = pristine.cells[y * t.w + x];
        if (was === AIR) continue;
        const tx = x + 0.5;
        const ty = y + 0.5;
        const d = Math.hypot(tx - 600.3, ty - 330.6);
        let cost = d;
        const n = Math.max(1, Math.ceil(d * 2));
        for (let i = 0; i < n; i++) {
          const k = (i + 0.5) / n;
          const m = cellAt(pristine, 600.3 + (tx - 600.3) * k, 330.6 + (ty - 330.6) * k);
          if (m !== AIR) cost += (d / n) * RESIST[m];
        }
        const expected = d <= 34 && cost <= 34 ? AIR : was;
        expect(t.cells[y * t.w + x], `cell ${x},${y}`).toBe(expected);
      }
    }
  });

  it("classic rules ignore materials: round craters even in rock", () => {
    const a = createTerrain();
    fillRect(a, 0, 400, a.w, a.h, ROCK);
    const b = cloneTerrain(a);
    const tanks = [placeTank(a, 0, 100), placeTank(a, 1, 1100)];
    shellAt(a, tanks, 600, 300, 0, 0, CLASSIC_RULES);
    carveCircle(b, 600, 400.5, 30);
    expect(removed(cloneTerrain(b), a)).toBe(0);
    expect(count(a, AIR)).toBeGreaterThan(count(createTerrain(), AIR) - a.w * 400); // sanity: something was carved
  });
});

describe("cover", () => {
  /** A wall left of the target tank, 6 cells thick, and a shell flying into its face. */
  function wallShot(m: number) {
    const t = ground();
    fillRect(t, 570, 340, 576, 400, m);
    const tanks = targetSetup(t);
    const before = cloneTerrain(t);
    const sim = shellAt(t, tanks, 540, 380, 300, 0);
    const explode = sim.events.find((e) => e.kind === "explode") as { x: number; y: number };
    return { t, before, tanks, sim, explode, damage: blastDealt(sim, 1) };
  }

  it("a wall between a blast and a tank takes damage off, more for harder walls", () => {
    // The same blast with nothing in the way (a shell stopping at the same point on its own).
    const t = ground();
    const tanks = targetSetup(t);
    fillRect(t, 570, 340, 571, 400, SOIL); // a sliver one cell thin to stop the shell where the wall's face is: no cover
    const bare = blastDealt(shellAt(t, tanks, 540, 380, 300, 0), 1);
    const soil = wallShot(SOIL).damage;
    const rock = wallShot(ROCK).damage;
    const steel = wallShot(REINFORCED).damage;
    expect(bare).toBeGreaterThan(10);
    expect(soil).toBeLessThan(bare);
    expect(rock).toBeLessThan(soil);
    expect(steel).toBeLessThanOrEqual(rock);
    expect(steel).toBe(0);
  });

  it("cover is measured on the ground before the blast, and the next blast sees what the first left", () => {
    const first = wallShot(REINFORCED);
    // Cover that the same blast would have had through the wall as the blast left it:
    const after = coverFor(first.t, first.tanks[1], first.explode.x, first.explode.y, RULES_2);
    const before = coverFor(first.before, first.tanks[1], first.explode.x, first.explode.y, RULES_2);
    expect(after).toBeLessThan(before); // the blast did eat into the wall...
    expect(first.damage).toBe(0); // ...but its own damage used the full wall.
    // A second shell along the same line flies into the hole and bursts against what's left of the wall.
    const second = shellAt(first.t, first.tanks, 540, 380, 300, 0);
    const e2 = second.events.find((e) => e.kind === "explode") as { x: number };
    expect(e2.x).toBeGreaterThan(first.explode.x);
    expect(blastDealt(second, 1)).toBeGreaterThan(0);
  });

  it("a bunker shields the tank inside until it's broken open", () => {
    const shots: Record<number, number> = {};
    const firstHit: Record<number, number> = {};
    for (const m of [SOIL, ROCK, REINFORCED]) {
      const t = ground();
      const tanks = targetSetup(t); // placed first, on the floor of what becomes the bunker
      paintEllipse(t, 600, 400, 27, 24, m);
      // Hollow the inside above the ground; the floor stays soil.
      for (let y = 376; y < 400; y++) for (let x = 576; x < 625; x++) if (((x + 0.5 - 600) / 21) ** 2 + ((y + 0.5 - 400) / 18) ** 2 <= 1) t.cells[y * t.w + x] = AIR;
      fillRect(t, 570, 400, 630, 401, SOIL);
      // Shells straight down onto the roof until one gets through for real (20+ damage in one go).
      let n = 0;
      let dealt = 0;
      while (dealt < 20 && n < 40) {
        n++;
        const h = tanks[1].health;
        shellAt(t, tanks, 600, 250, 0, 0);
        dealt = h - tanks[1].health;
        if (n === 1) firstHit[m] = dealt;
        if (tanks[1].health <= 0) break;
      }
      shots[m] = n;
    }
    // One shell on an open tank top would deal its direct damage; inside a bunker the first one deals little or none.
    expect(firstHit[REINFORCED]).toBeLessThan(10);
    expect(firstHit[REINFORCED]).toBeLessThan(firstHit[ROCK]);
    expect(firstHit[ROCK]).toBeLessThan(firstHit[SOIL]);
    expect(shots[REINFORCED]).toBeGreaterThanOrEqual(shots[ROCK]);
    expect(shots[ROCK]).toBeGreaterThanOrEqual(shots[SOIL]);
    expect(shots[REINFORCED]).toBeLessThan(40); // never a permanent shelter
  });

  it("the half cell the shell burst in isn't cover; open air isn't either", () => {
    const t = ground();
    expect(coverBetween(t, 600, 400.2, 600, 380, SHIELD)).toBe(0); // from just inside the surface, straight up
    expect(coverBetween(t, 600, 300, 700, 300, SHIELD)).toBe(0);
    expect(coverBetween(t, 600, 410, 600, 430, SHIELD)).toBeCloseTo(19.5, 1); // 20 cells of soil, minus the first half cell
  });
});

describe("digging", () => {
  it("rock slows a dig down; every shell still gets somewhere", () => {
    const depthAfter = (m: number) => {
      const t = createTerrain();
      fillRect(t, 0, 300, t.w, t.h, SOIL);
      fillRect(t, 0, 330, t.w, t.h, m); // soil over a layer of `m`
      const tanks = [placeTank(t, 0, 100), placeTank(t, 1, 1100)];
      const depths: number[] = [];
      for (let i = 0; i < 6; i++) {
        shellAt(t, tanks, 600, 100, 0, 0);
        depths.push(surfaceY(t, 600));
      }
      return depths;
    };
    const soil = depthAfter(SOIL);
    const rock = depthAfter(ROCK);
    const steel = depthAfter(REINFORCED);
    // Each shell goes deeper than the last, in every material.
    for (const d of [soil, rock, steel]) for (let i = 1; i < d.length; i++) expect(d[i]).toBeGreaterThan(d[i - 1]);
    expect(rock[5]).toBeLessThan(soil[5]);
    expect(steel[5]).toBeLessThan(rock[5]);
  });
});

describe("rock in the battlefield", () => {
  it("is added only under the new rules, without changing the shape of the ground or the spawns", () => {
    for (const p of PRESETS) {
      const plain = generateBattlefield(77, p);
      const rocky = generateBattlefield(77, p, undefined, undefined, { rock: true });
      expect(count(plain.terrain, ROCK)).toBe(0);
      expect(rocky.spawns).toEqual(plain.spawns);
      for (let i = 0; i < plain.terrain.cells.length; i++) if ((plain.terrain.cells[i] === AIR) !== (rocky.terrain.cells[i] === AIR)) throw new Error(`${p}: shape differs at ${i}`);
    }
  });

  it("is the same every time for a seed", () => {
    const a = generateBattlefield(5, "mountains", undefined, undefined, { rock: true });
    const b = generateBattlefield(5, "mountains", undefined, undefined, { rock: true });
    expect(sameCells(a.terrain, b.terrain)).toBe(true);
  });

  it("leaves soil under and around both spawns", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const b = generateBattlefield(seed, "random", undefined, undefined, { rock: true });
      for (const s of b.spawns) {
        const top = surfaceY(b.terrain, s);
        expect(count(b.terrain, ROCK, s - 20, top, s + 21, top + 25), `seed ${seed} spawn ${s}`).toBe(0);
      }
    }
  });

  it("is a minority of the ground, mostly deep, and rockier on mountains than flats", () => {
    const share = (p: (typeof PRESETS)[number]) => {
      let rock = 0;
      let solid = 0;
      let shallowRock = 0;
      let shallow = 0;
      for (let seed = 1; seed <= 8; seed++) {
        const t = generateBattlefield(seed, p, undefined, undefined, { rock: true }).terrain;
        for (let x = 0; x < t.w; x++) {
          const top = surfaceY(t, x);
          for (let y = top; y < t.h; y++) {
            const m = t.cells[y * t.w + x];
            if (m === AIR) continue;
            solid++;
            if (m === ROCK) rock++;
            if (y - top < 15) {
              shallow++;
              if (m === ROCK) shallowRock++;
            }
          }
        }
      }
      return { all: rock / solid, shallow: shallowRock / shallow };
    };
    const s = Object.fromEntries(PRESETS.map((p) => [p, share(p)]));
    for (const p of PRESETS) {
      expect(s[p].all, p).toBeGreaterThan(0.05);
      expect(s[p].all, p).toBeLessThan(0.5);
      expect(s[p].shallow, p).toBeLessThan(s[p].all);
    }
    expect(s.mountains.all).toBeGreaterThan(s.flats.all);
  });
});

describe("rules and saves", () => {
  it("rules 2 matches have rock and save as version 2 with their rules", () => {
    const m = newMatch(12, "rolling", RULES_2);
    expect(m.rules).toBe(RULES_2);
    expect(count(m.terrain, ROCK)).toBeGreaterThan(0);
    const s = saveOf(m);
    expect(s).toMatchObject({ version: 2, rules: 2 });
    expect(isSavedMatch(JSON.parse(JSON.stringify(s)))).toBe(true);
  });

  it("an old save stays on the classic rules, and keeps saving as version 1", () => {
    const m = restore({ version: 1, seed: 31, choice: "rolling", log: [{ kind: "shot", angle: 50, power: 70 }] });
    expect(m.rules).toBe(CLASSIC_RULES);
    expect(count(m.terrain, ROCK)).toBe(0);
    expect(saveOf(m).version).toBe(1);
  });

  it("rejects unknown rules and edits with unknown materials", () => {
    expect(isSavedMatch({ version: 2, seed: 1, choice: "random", log: [] })).toBe(false);
    expect(isSavedMatch({ version: 2, rules: 10, seed: 1, choice: "random", log: [] })).toBe(false);
    expect(isSavedMatch({ version: 2, rules: 2, seed: 1, choice: "random", log: [{ kind: "edit", edit: { kind: "dirt", x: 1, y: 1, r: 5, material: 7 } }] })).toBe(false);
    expect(isSavedMatch({ version: 2, rules: 2, seed: 1, choice: "random", log: [{ kind: "edit", edit: { kind: "dirt", x: 1, y: 1, r: 5, material: REINFORCED } }] })).toBe(true);
  });

  it("a match under the new rules replays exactly as it was played", () => {
    const live: Match = newMatch(808, "cliffs", RULES_2);
    const play = (angle: number, power: number) => finishTurn(live, runShot(fire(live, { angle, power })));
    play(50, 78);
    const s = applyEdit(live, { kind: "dirt", x: 640, y: 250, r: 12, material: REINFORCED });
    if (s) runShot(s);
    finishEdit(live);
    play(128, 80);
    play(45, 85);
    play(140, 70);
    const back = restore(JSON.parse(JSON.stringify(saveOf(live))));
    expect(sameCells(back.terrain, live.terrain)).toBe(true);
    expect(back.tanks).toEqual(live.tanks);
    expect([back.turn, back.turnNumber, back.wind, back.winner]).toEqual([live.turn, live.turnNumber, live.wind, live.winner]);
    expect(back.lastShots).toEqual(live.lastShots);
  });
});

describe("speed", () => {
  it("a blast in the hardest ground stays fast", () => {
    // Worst cases: a large crater where every ray runs through hard, mixed ground.
    const t = createTerrain();
    for (let y = 200; y < t.h; y++) for (let x = 0; x < t.w; x++) t.cells[y * t.w + x] = (x >> 3) % 3 === 0 ? REINFORCED : (y >> 2) % 2 ? ROCK : SOIL;
    const cases: [number, number][] = [
      [30, 40],
      [55, 20],
    ];
    for (const [r, reps] of cases) {
      // Best of three passes on fresh copies (Phase 8a): one pass slowed by a busy machine doesn't fail it.
      let per = Infinity;
      for (let pass = 0; pass < 3; pass++) {
        const g = { ...t, cells: t.cells.slice() };
        const start = performance.now();
        for (let i = 0; i < reps; i++) carveBlast(g, 100 + i * 25.3, 300 + (i % 5) * 9.7, r, RESIST);
        per = Math.min(per, (performance.now() - start) / reps);
      }
      console.log(`carveBlast r=${r} in mixed hard ground: ${per.toFixed(2)} ms per blast`);
      expect(per).toBeLessThan(r <= 30 ? 8 : 25);
    }
  });
});
