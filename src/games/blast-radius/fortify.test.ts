import { describe, expect, it } from "vitest";
import { BUNKER, FORTIFICATIONS, REACH, applyBuild, defaultSpot, planBuild, startSpot, type FortId } from "./fortify";
import { build, buildPlanFor, buy, buyProblem, endedOnTime, finishBuild, finishTurn, fire, grant, isSavedMatch, newMatch, restore, saveOf, turnsLeft, type Match } from "./logic";
import { RULES_4, RULES_5, fortIn, type Rules } from "./rules";
import { runShot, startShot } from "./shot";
import { placeTank, tankContains, turretPivot, type Tank } from "./tanks";
import { AIR, REINFORCED, SOIL, carveBlast, collapseLoose, createTerrain, type Terrain } from "./terrain";
import { gemLedger, settleGems, type Gem } from "./gems";

/** Flat soil from row 400 down, tanks where a test wants them. */
function flat(a = 300, b = 620): { t: Terrain; tanks: Tank[] } {
  const t = createTerrain();
  t.cells.fill(SOIL, 400 * t.w);
  return { t, tanks: [placeTank(t, 0, a), placeTank(t, 1, b)] };
}

/** A rules 5 match on that ground, calm, with no gems in it. */
function flatMatch(a = 300, b = 620, rules: Rules = RULES_5): Match {
  const m = newMatch(1, "flats", rules);
  const { t, tanks } = flat(a, b);
  m.terrain = t;
  m.tanks = tanks;
  m.wind = 0;
  m.gems = [];
  return m;
}

const price = (id: FortId) => fortIn(RULES_5, id)!.price;
const count = (t: Terrain, material: number, x0 = 0, x1 = t.w, y0 = 0, y1 = t.h) => {
  let n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (t.cells[y * t.w + x] === material) n++;
  return n;
};
const reconciles = (m: Match) => [0, 1].every((p) => m.purse[p] + m.spent[p] === gemLedger(m.gems).players[p] + m.granted[p]);

describe("placing fortifications", () => {
  it("builds each one at its default spot on flat ground, burying no tank", () => {
    const { t, tanks } = flat();
    for (const f of FORTIFICATIONS) {
      const plan = planBuild(t, tanks, 0, f.id, defaultSpot(tanks, 0, f.id));
      expect(plan.ok, `${f.id}: ${plan.reason}`).toBe(true);
      expect(plan.material).toBe(f.material);
      for (const i of plan.cells) {
        if (t.cells[i] !== AIR) continue;
        const y = (i / t.w) | 0;
        const x = i - y * t.w;
        for (const k of tanks) expect(tankContains(k, x + 0.5, y + 0.5)).toBe(false);
      }
    }
  });

  it("puts walls and earthworks between the tank and the enemy, whichever side the enemy is", () => {
    const { tanks } = flat(300, 620);
    expect(defaultSpot(tanks, 0, "wall")).toBeGreaterThan(300);
    expect(defaultSpot(tanks, 1, "earthwork")).toBeLessThan(620);
    expect(defaultSpot(tanks, 0, "bunker")).toBe(300);
  });

  it("refuses a spot out of reach, but still shows where it would go", () => {
    const { t, tanks } = flat();
    const plan = planBuild(t, tanks, 0, "wall", 300 + REACH + 2);
    expect(plan.ok).toBe(false);
    expect(plan.reason).toBe("Too far from your tank: build within reach of it.");
    expect(plan.cells.length).toBeGreaterThan(0);
    expect(planBuild(t, tanks, 0, "wall", 300 + REACH).ok).toBe(true);
  });

  it("refuses to bury either tank", () => {
    const { t, tanks } = flat(300, 380);
    expect(planBuild(t, tanks, 0, "earthwork", 300).reason).toBe("That would bury your own tank.");
    expect(planBuild(t, tanks, 0, "wall", 380).reason).toBe("That would bury the other tank.");
  });

  it("refuses the edge of the field and uneven ground", () => {
    const { t, tanks } = flat(20, 620);
    expect(planBuild(t, tanks, 0, "bunker", 20).reason).toMatch(/edge of the field/);
    expect(planBuild(t, tanks, 0, "wall", 2).reason).toMatch(/edge of the field/);
    // A 40-high step where the wall would stand.
    const s = flat();
    for (let y = 360; y < 400; y++) for (let x = 340; x < t.w; x++) s.t.cells[y * s.t.w + x] = SOIL;
    expect(planBuild(s.t, s.tanks, 0, "wall", 340).reason).toBe("The ground there is too uneven to build on.");
  });

  it("starts a wall or earthwork at the nearest buildable spot towards the enemy, without touching the ground", () => {
    const s = flat();
    // A 30-high step right where the earthwork would go by default (44 in front), so it's too uneven there.
    for (let y = 370; y < 400; y++) for (let x = 344; x < s.t.w; x++) s.t.cells[y * s.t.w + x] = SOIL;
    const before = s.t.cells.slice();
    const ideal = defaultSpot(s.tanks, 0, "earthwork");
    expect(planBuild(s.t, s.tanks, 0, "earthwork", ideal).ok).toBe(false);
    const x = startSpot(s.t, s.tanks, 0, "earthwork");
    expect(x).not.toBe(ideal);
    expect(x).toBeGreaterThan(300); // still between the tank and the enemy
    expect(planBuild(s.t, s.tanks, 0, "earthwork", x).ok).toBe(true);
    expect(s.t.cells).toEqual(before);
    // Where there's nowhere legal within reach, it stays at the default and the plan says why.
    const cramped = flat(300, 340);
    expect(startSpot(cramped.t, cramped.tanks, 0, "earthwork")).toBe(defaultSpot(cramped.tanks, 0, "earthwork"));
  });

  it("needs the tank resting on the ground", () => {
    const { t, tanks } = flat();
    tanks[0].falling = true;
    expect(planBuild(t, tanks, 0, "wall", 334).reason).toBe("Your tank has to be resting on the ground.");
  });

  it("gives the bunker a reinforced arch, an open firing port towards the enemy and a reinforced floor", () => {
    const { t, tanks } = flat();
    applyBuild(t, planBuild(t, tanks, 0, "bunker", 300));
    const p = turretPivot(tanks[0]);
    const at = (deg: number, r: number) => {
      const a = (deg * Math.PI) / 180;
      return t.cells[Math.floor(p.y - Math.sin(a) * r) * t.w + Math.floor(p.x + Math.cos(a) * r)];
    };
    const mid = (BUNKER.inner + BUNKER.outer) / 2;
    expect(at(90, mid)).toBe(REINFORCED); // roof
    expect(at(180 - 43, mid)).toBe(REINFORCED); // the back, away from the enemy
    expect(at((BUNKER.portLow + BUNKER.portHigh) / 2, mid)).toBe(AIR); // the port
    expect(at(8, mid)).toBe(REINFORCED); // below the port
    // The floor: under the tank, down to FOOT below it.
    expect(t.cells[(Math.round(tanks[0].y) + BUNKER.foot - 1) * t.w + 300]).toBe(REINFORCED);
    expect(t.cells[(Math.round(tanks[0].y) + BUNKER.foot) * t.w + 300]).toBe(SOIL);
  });
});

describe("buying and building in a match", () => {
  it("has no shop before rules 5", () => {
    const m = flatMatch(300, 620, RULES_4);
    expect(buyProblem(m, "wall")).toBe("There's no shop in this match.");
    expect(buy(m, "wall")).toBe(false);
  });

  it("explains a purchase the player can't afford", () => {
    const m = flatMatch();
    grant(m, 0, price("wall") - 1);
    expect(buyProblem(m, "wall")).toBe(`Not enough gems: a wall costs ${price("wall")} and you have ${price("wall") - 1}.`);
    expect(buy(m, "wall")).toBe(false);
    expect(m.purse[0]).toBe(price("wall") - 1);
  });

  it("buying spends gems, keeps the turn, and is limited by how many can be held", () => {
    const m = flatMatch();
    grant(m, 0, 60);
    expect(buy(m, "bunker")).toBe(true);
    expect(m.turn).toBe(0);
    expect(m.turnNumber).toBe(0);
    expect(m.purse[0]).toBe(60 - price("bunker"));
    expect(m.spent[0]).toBe(price("bunker"));
    expect(m.stock[0].bunker).toBe(1);
    expect(buyProblem(m, "bunker")).toBe("You already hold a bunker: build it first.");
    expect(buy(m, "wall") && buy(m, "wall")).toBe(true);
    expect(buyProblem(m, "wall")).toBe("You can hold 2 at a time: build one first.");
    expect(reconciles(m)).toBe(true);
  });

  it("building needs one bought first, uses the turn, and writes it into the ground", () => {
    const m = flatMatch();
    expect(buildPlanFor(m, "wall", 334).reason).toBe("Buy a wall first.");
    expect(build(m, "wall", 334)).toBeNull();
    grant(m, 0, 20);
    buy(m, "wall");
    const before = count(m.terrain, REINFORCED);
    const sim = build(m, "wall", 334);
    expect(sim).not.toBeNull();
    runShot(sim!);
    finishBuild(m);
    expect(count(m.terrain, REINFORCED) - before).toBeGreaterThan(100);
    expect(m.stock[0].wall).toBe(0);
    expect(m.turn).toBe(1); // building was the turn's action: no shot this turn
    expect(m.turnNumber).toBe(1);
    expect(m.log.map((e) => e.kind)).toEqual(["grant", "buy", "build"]);
  });

  it("what a player holds stays theirs: the other player can't build it", () => {
    const m = flatMatch();
    grant(m, 0, 20);
    buy(m, "earthwork");
    finishTurn(m, runShot(fire(m, { angle: 170, power: 10 })));
    expect(m.turn).toBe(1);
    expect(buildPlanFor(m, "earthwork", defaultSpot(m.tanks, 1, "earthwork")).reason).toBe("Buy an earthwork first.");
    expect(m.stock[0].earthwork).toBe(1); // still Player 1's, for their next turn
  });

  it("accounts for every gem across purchases, builds and a save and restore", () => {
    const m = newMatch(3, "flats", RULES_5);
    grant(m, 0, 25);
    buy(m, "bunker");
    const sim = build(m, "bunker", defaultSpot(m.tanks, 0, "bunker"));
    runShot(sim!);
    finishBuild(m);
    finishTurn(m, runShot(fire(m, { angle: 120, power: 60 }, "mortar")));
    buy(m, "earthwork");
    finishTurn(m, runShot(fire(m, { angle: 60, power: 55 }, "scatter")));
    expect(reconciles(m)).toBe(true);
    const saved = JSON.parse(JSON.stringify(saveOf(m)));
    expect(isSavedMatch(saved)).toBe(true);
    const back = restore(saved);
    expect(back.terrain.cells).toEqual(m.terrain.cells);
    expect(back.purse).toEqual(m.purse);
    expect(back.spent).toEqual(m.spent);
    expect(back.granted).toEqual(m.granted);
    expect(back.stock).toEqual(m.stock);
    expect(back.tanks).toEqual(m.tanks);
    expect(back.turnNumber).toBe(m.turnNumber);
    expect(reconciles(back)).toBe(true);
  });

  it("rejects saves with purchases the rules don't allow", () => {
    const base = { version: 2, seed: 3, choice: "flats" };
    expect(isSavedMatch({ ...base, rules: 5, log: [{ kind: "buy", item: "bunker" }] })).toBe(true);
    expect(isSavedMatch({ ...base, rules: 4, log: [{ kind: "buy", item: "bunker" }] })).toBe(false);
    expect(isSavedMatch({ ...base, rules: 5, log: [{ kind: "buy", item: "moat" }] })).toBe(false);
    expect(isSavedMatch({ ...base, rules: 5, log: [{ kind: "build", item: "wall" }] })).toBe(false);
    expect(isSavedMatch({ ...base, rules: 5, log: [{ kind: "grant", player: 0, amount: -3 }] })).toBe(false);
  });
});

describe("the turn limit (rules 5+)", () => {
  const harmless = (m: Match) => finishTurn(m, runShot(fire(m, { angle: m.turn === 0 ? 178 : 2, power: 100 }))); // straight off the field

  it("ends the match on the last turn, the healthier tank winning", () => {
    const m = flatMatch(300, 900);
    m.turnNumber = RULES_5.turnLimit! - 1;
    m.tanks[0].health = 70;
    m.tanks[1].health = 40;
    expect(turnsLeft(m)).toBe(1);
    harmless(m);
    expect(m.winner).toBe(0);
    expect(endedOnTime(m)).toBe(true);
  });

  it("is a draw on equal health, and doesn't exist before rules 5", () => {
    const m = flatMatch(300, 900);
    m.turnNumber = RULES_5.turnLimit! - 1;
    harmless(m);
    expect(m.winner).toBe("draw");
    const old = flatMatch(300, 900, RULES_4);
    old.turnNumber = 500;
    harmless(old);
    expect(old.winner).toBeNull();
    expect(turnsLeft(old)).toBeNull();
  });
});

describe("ground with nothing under it", () => {
  it("never starts a match: rules 5 fields are settled when generated", () => {
    // Cliffs seeds whose carving leaves a slab floating (found by scanning seeds 1-40).
    for (const seed of [13, 19, 20, 30]) {
      const t = newMatch(seed, "cliffs", RULES_5).terrain;
      expect(collapseLoose(t, { x0: 1, y0: 1, x1: t.w - 1, y1: t.h - 1 }).cells, `cliffs ${seed}`).toBe(0);
      const old = newMatch(seed, "cliffs", RULES_4).terrain;
      expect(collapseLoose(old, { x0: 1, y0: 1, x1: old.w - 1, y1: old.h - 1 }).cells).toBeGreaterThan(0); // history unchanged
    }
  });

  it("takes its gems with it: lost to both players, collected by nobody", () => {
    const t = createTerrain();
    t.cells.fill(SOIL, 400 * t.w);
    const gems: Gem[] = [
      { id: 0, deposit: 0, kind: "pocket", x: 500, y: 450, value: 2, side: null, revealed: false, taken: null },
      { id: 1, deposit: 1, kind: "shard", x: 600, y: 450, value: 1, side: null, revealed: true, taken: null },
    ];
    // Both cells are now open; only the first went because its ground crumbled.
    t.cells[450 * t.w + 500] = AIR;
    t.cells[450 * t.w + 600] = AIR;
    const m = settleGems(gems, t, 0, new Set([450 * t.w + 500]));
    expect(m.value).toBe(1);
    expect(m.lost.map((g) => g.id)).toEqual([0]);
    expect(gems.map((g) => g.taken)).toEqual(["lost", 0]);
    expect(gemLedger(gems).lost).toBe(2);
  });

  it("crumbles once cut off from the floor of the field, and stays when anything still holds it", () => {
    const t = createTerrain();
    t.cells.fill(SOIL, 500 * t.w);
    // A reinforced slab on a soil pillar.
    for (let y = 400; y < 410; y++) for (let x = 500; x < 560; x++) t.cells[y * t.w + x] = REINFORCED;
    for (let y = 410; y < 500; y++) for (let x = 525; x < 535; x++) t.cells[y * t.w + x] = SOIL;
    expect(collapseLoose(t, { x0: 520, y0: 440, x1: 540, y1: 450 }).cells).toBe(0);
    for (let y = 440; y < 450; y++) for (let x = 525; x < 535; x++) t.cells[y * t.w + x] = AIR;
    const fell = collapseLoose(t, { x0: 520, y0: 440, x1: 540, y1: 450 });
    expect(fell.cells).toBe(60 * 10 + 10 * 30);
    expect(count(t, REINFORCED)).toBe(0);
  });

  it("a soil earthwork is cut far more by a Mortar than a reinforced bunker is", () => {
    const mortar = RULES_5.arsenal.find((w) => w.id === "mortar")!;
    const share = (item: FortId) => {
      const { t, tanks } = flat();
      const plan = planBuild(t, tanks, 0, item, defaultSpot(tanks, 0, item));
      applyBuild(t, plan);
      const ys = plan.cells.map((i) => (i / t.w) | 0);
      const xs = plan.cells.map((i) => i % t.w);
      const top = Math.min(...ys);
      const mid = Math.round(xs.reduce((a, b) => a + b, 0) / xs.length);
      carveBlast(t, mid + 0.5, top - 0.5, mortar.crater, RULES_5.blast!.resist);
      return plan.cells.filter((i) => t.cells[i] === AIR).length / plan.cells.length;
    };
    expect(share("earthwork")).toBeGreaterThan(0.5);
    expect(share("bunker")).toBeLessThan(0.25);
  });
});

/*
 * Two ways to beat a bunker, found by search (scratchpad br5d-demo.mjs) on
 * this flat scene, wind 0: Player 1 in a bunker at 300, Player 2 at 620.
 */
describe("defeating a bunker", () => {
  const scene = (rules: Rules) => {
    const { t, tanks } = flat();
    applyBuild(t, planBuild(t, tanks, 0, "bunker", 300));
    const arch = count(t, REINFORCED, 260, 340, 300, 420);
    const fire = (weapon: string, angle: number, power: number) =>
      runShot(startShot(t, tanks, 1, { angle, power }, 0, rules.arsenal.find((w) => w.id === weapon)!, rules));
    return { t, tanks, arch, fire };
  };

  it("by penetration: three exact Spikes through the port destroy the tank inside", () => {
    const s = scene(RULES_5);
    const hp = [0, 1, 2].map(() => (s.fire("spike", 166, 52), s.tanks[0].health));
    expect(hp).toEqual([60, 20, 0]);
    expect(count(s.t, REINFORCED, 260, 340, 300, 420)).toBeGreaterThan(s.arch * 0.85); // the bunker itself mostly stands
  });

  it("by undermining: three Mortars dig out the ground beneath it and the whole bunker falls", () => {
    const s = scene(RULES_5);
    s.fire("mortar", 102, 74);
    s.fire("mortar", 152, 49);
    expect(s.tanks[0].health).toBe(100); // nothing has touched the tank yet
    const last = s.fire("mortar", 166, 61);
    expect(last.events.some((e) => e.kind === "collapse" && e.cells > 500)).toBe(true);
    expect(last.crumbled.size).toBeGreaterThan(500);
    expect(count(s.t, REINFORCED, 260, 340, 300, 420)).toBe(0);
    expect(s.tanks[0].health).toBeLessThan(100);
  });

  it("without the support rule (rules 4) the same Mortars leave it hanging in the air", () => {
    const s = scene(RULES_4);
    s.fire("mortar", 102, 74);
    s.fire("mortar", 152, 49);
    const last = s.fire("mortar", 166, 61);
    expect(last.events.some((e) => e.kind === "collapse")).toBe(false);
    expect(count(s.t, REINFORCED, 260, 340, 300, 420)).toBeGreaterThan(s.arch * 0.5);
  });
});
