import { shopItems } from "./armory";
import { describe, expect, it } from "vitest";
import { MAX_SETUP_SLOPE, emplacementProblem, nearestEmplacement, repositionTank, territory, type DeployOrders } from "./deploy";
import { defaultSpot } from "./fortify";
import { gemLedger } from "./gems";
import { buyProblem, commitDeployment, deployer, draftDeployment, endedOnTime, finishTurn, fire, isSavedMatch, newMatch, restore, saveOf, type Match } from "./logic";
import { RULES_5, RULES_6, fortIn } from "./rules";
import { REINFORCED, SOIL, createTerrain } from "./terrain";
import { runShot } from "./shot";

const ZONE = RULES_6.deployment!;
const price = (id: "earthwork" | "wall" | "bunker") => fortIn(RULES_6, id)!.price;
const reconciles = (m: Match) => [0, 1].every((p) => m.purse[p] + m.spent[p] === gemLedger(m.gems).players[p] + m.granted[p] + m.allowance[p]);
const count = (cells: Uint8Array, v: number) => cells.reduce((n, c) => n + (c === v ? 1 : 0), 0);

/** Stay at the spawn and buy nothing. */
const stay = (m: Match, p: 0 | 1): DeployOrders => ({ x: m.tanks[p].x, actions: [] });
/** A bunker round the tank at its spawn. */
const bunkered = (m: Match, p: 0 | 1): DeployOrders => ({ x: m.tanks[p].x, actions: [{ kind: "buy", item: "bunker" }, { kind: "build", item: "bunker", x: m.tanks[p].x }] });

describe("territories and emplacements", () => {
  it("gives each player their outer 40%, mirrored, with the spawns inside", () => {
    const m = newMatch(3, "flats", RULES_6);
    const [a, b] = territory(ZONE, 1200, 0);
    const [c, d] = territory(ZONE, 1200, 1);
    expect([a, b]).toEqual([48, 480]);
    expect([c, d]).toEqual([1199 - 480, 1199 - 48]);
    expect(m.tanks[0].x).toBeGreaterThanOrEqual(a);
    expect(m.tanks[0].x).toBeLessThanOrEqual(b);
    expect(m.tanks[1].x).toBeGreaterThanOrEqual(c);
    expect(m.tanks[1].x).toBeLessThanOrEqual(d);
  });

  it("refuses the other player's territory, no-man's-land, and ground too steep", () => {
    const t = createTerrain();
    t.cells.fill(SOIL, 400 * t.w);
    expect(emplacementProblem(t, ZONE, 0, 300)).toBeNull();
    expect(emplacementProblem(t, ZONE, 0, 600)).toBe("Set up inside your own territory.");
    expect(emplacementProblem(t, ZONE, 1, 300)).toBe("Set up inside your own territory.");
    expect(emplacementProblem(t, ZONE, 0, 300.5)).toBe("Set up inside your own territory.");
    // A 45-degree slope.
    for (let x = 200; x < 260; x++) for (let y = 400 - (x - 200); y < 400; y++) t.cells[y * t.w + x] = SOIL;
    expect(Math.atan(1)).toBeGreaterThan(MAX_SETUP_SLOPE);
    expect(emplacementProblem(t, ZONE, 0, 230)).toBe("Too steep to set up there.");
    expect(nearestEmplacement(t, ZONE, 0, 230)).not.toBeNull();
    expect(emplacementProblem(t, ZONE, 0, nearestEmplacement(t, ZONE, 0, 230)!)).toBeNull();
  });

  it("finds somewhere to set up on every preset, for both players", () => {
    for (const preset of ["rolling", "flats", "mountains", "valley", "cliffs", "badlands"] as const) {
      for (let seed = 1; seed <= 6; seed++) {
        const m = newMatch(seed, preset, RULES_6);
        for (const p of [0, 1] as const) expect(emplacementProblem(m.terrain, ZONE, p, m.tanks[p].x), `${preset} ${seed} P${p + 1}`).toBeNull();
      }
    }
  });
});

describe("deployment", () => {
  it("starts with the rules' gems, Player 1 to deploy, and nothing else allowed meanwhile", () => {
    const m = newMatch(3, "flats", RULES_6);
    expect(m.purse).toEqual([ZONE.startGems, ZONE.startGems]);
    expect(m.allowance).toEqual([ZONE.startGems, ZONE.startGems]);
    expect(deployer(m)).toBe(0);
    expect(buyProblem(m, "wall")).toBe("Deployment isn't over yet.");
    expect(reconciles(m)).toBe(true);
    expect(newMatch(3, "flats", RULES_5).deploy).toBeNull();
    expect(newMatch(3, "flats", RULES_5).purse).toEqual([0, 0]);
  });

  it("drafts on a private copy: the match doesn't change while a player decides", () => {
    const m = newMatch(3, "flats", RULES_6);
    const before = m.terrain.cells.slice();
    const { camp, problem } = draftDeployment(m, 0, bunkered(m, 0));
    expect(problem).toBeNull();
    expect(count(camp.terrain.cells, REINFORCED)).toBeGreaterThan(count(before, REINFORCED) + 500);
    expect(camp.purse[0]).toBe(ZONE.startGems - price("bunker"));
    expect(m.terrain.cells).toEqual(before);
    expect(m.purse[0]).toBe(ZONE.startGems);
  });

  it("keeps Player 1's orders hidden from Player 2 until both have committed, then reveals both at once", () => {
    const m = newMatch(3, "flats", RULES_6);
    const spawn = m.tanks.map((t) => t.x);
    const before = m.terrain.cells.slice();
    const p1: DeployOrders = { ...bunkered(m, 0), x: spawn[0] + 20 };
    p1.actions = [{ kind: "buy", item: "bunker" }, { kind: "build", item: "bunker", x: spawn[0] + 20 }];
    expect(commitDeployment(m, p1)).toBeNull();
    // Player 2's turn: the field, Player 1's tank and Player 1's purse are as they were.
    expect(deployer(m)).toBe(1);
    expect(m.terrain.cells).toEqual(before);
    expect(m.tanks[0].x).toBe(spawn[0]);
    expect(m.purse[0]).toBe(ZONE.startGems);
    const p2view = draftDeployment(m, 1, stay(m, 1)).camp;
    expect(p2view.terrain.cells).toEqual(before);
    expect(p2view.tanks[0].x).toBe(spawn[0]);
    // Player 2 commits: both are carried out, and the battle starts with Player 1.
    const p2: DeployOrders = { x: spawn[1], actions: [{ kind: "buy", item: "wall" }, { kind: "build", item: "wall", x: defaultSpot(m.tanks, 1, "wall") }, { kind: "buy", item: "earthwork" }] };
    expect(commitDeployment(m, p2)).toBeNull();
    expect(m.deploy).toBeNull();
    expect(m.turn).toBe(0);
    expect(m.turnNumber).toBe(0);
    expect(m.tanks[0].x).toBe(spawn[0] + 20);
    expect(m.purse).toEqual([ZONE.startGems - price("bunker"), ZONE.startGems - price("wall") - price("earthwork")]);
    expect(m.stock[1].earthwork).toBe(1); // held into the battle
    expect(count(m.terrain.cells, REINFORCED)).toBeGreaterThan(count(before, REINFORCED) + 500);
    expect(reconciles(m)).toBe(true);
    expect(commitDeployment(m, stay(m, 0))).toBe("Deployment is over.");
  }, 30_000); // ~2 s alone; over 5 s when the whole suite runs in parallel

  it("lets a player go in without buying anything, keeping their gems for the battle", () => {
    const m = newMatch(31, "rolling", RULES_6);
    expect(commitDeployment(m, stay(m, 0))).toBeNull();
    expect(commitDeployment(m, stay(m, 1))).toBeNull();
    expect(m.purse).toEqual([ZONE.startGems, ZONE.startGems]);
    expect(buyProblem(m, "wall")).toBeNull();
  });

  it("refuses orders it can't carry out, saying why, and logs nothing", () => {
    const m = newMatch(3, "flats", RULES_6);
    const x = m.tanks[0].x;
    const bad: [DeployOrders, string][] = [
      [{ x: 700, actions: [] }, "Set up inside your own territory."],
      [{ x, actions: [{ kind: "build", item: "wall", x: x + 34 }] }, "Buy a wall first."],
      [{ x, actions: [{ kind: "buy", item: "bunker" }, { kind: "buy", item: "wall" }] }, `Not enough gems: a wall costs ${price("wall")} and you have ${ZONE.startGems - price("bunker")}.`],
      [{ x: 470, actions: [{ kind: "buy", item: "wall" }, { kind: "build", item: "wall", x: 479 }] }, "Build inside your own territory."],
    ];
    for (const [orders, reason] of bad) expect(commitDeployment(m, orders)).toBe(reason);
    expect(m.log).toEqual([]);
    expect(deployer(m)).toBe(0);
  });

  it("can start players with other amounts (a match setting, saved with it)", () => {
    const m = newMatch(3, "flats", RULES_6, { startGems: 20 });
    expect(m.purse).toEqual([20, 20]);
    const saved = JSON.parse(JSON.stringify(saveOf(m)));
    expect(saved.setup).toEqual({ startGems: 20 });
    expect(restore(saved).purse).toEqual([20, 20]);
    expect("setup" in saveOf(newMatch(3, "flats", RULES_6))).toBe(false);
  });
});

describe("saving a deployment", () => {
  it("resumes mid-deployment with Player 1's orders still kept apart", () => {
    const m = newMatch(3, "flats", RULES_6);
    commitDeployment(m, bunkered(m, 0));
    const back = restore(JSON.parse(JSON.stringify(saveOf(m))));
    expect(deployer(back)).toBe(1);
    expect(back.terrain.cells).toEqual(newMatch(3, "flats", RULES_6).terrain.cells);
    expect(back.deploy!.orders[0]).toEqual(bunkered(m, 0));
  });

  it("replays both deployments and the battle exactly", () => {
    const m = newMatch(1234, "mountains", RULES_6);
    commitDeployment(m, bunkered(m, 0));
    commitDeployment(m, { x: m.tanks[1].x - 30, actions: [{ kind: "buy", item: "earthwork" }, { kind: "build", item: "earthwork", x: m.tanks[1].x - 30 - 44 }] });
    const back = restore(JSON.parse(JSON.stringify(saveOf(m))));
    expect(back.terrain.cells).toEqual(m.terrain.cells);
    expect(back.tanks).toEqual(m.tanks);
    expect(back.purse).toEqual(m.purse);
    expect(back.stock).toEqual(m.stock);
    expect(back.deploy).toBeNull();
    expect(reconciles(back)).toBe(true);
  });

  it("rejects saves whose deployment is out of order or under rules without one", () => {
    const d = (player: number) => ({ kind: "deploy", player, x: 200, actions: [] });
    const shot = { kind: "shot", angle: 45, power: 50, weapon: "mortar" };
    const save = (rules: number, log: unknown[], extra = {}) => ({ version: 2, rules, seed: 3, choice: "flats", log, ...extra });
    expect(isSavedMatch(save(6, [d(0), d(1), shot]))).toBe(true);
    expect(isSavedMatch(save(6, [d(0)]))).toBe(true);
    expect(isSavedMatch(save(6, []))).toBe(true);
    expect(isSavedMatch(save(6, [shot]))).toBe(false);
    expect(isSavedMatch(save(6, [d(0), shot]))).toBe(false);
    expect(isSavedMatch(save(6, [d(1), d(0)]))).toBe(false);
    expect(isSavedMatch(save(6, [d(0), d(1), d(0)]))).toBe(false);
    expect(isSavedMatch(save(5, [d(0), d(1)]))).toBe(false);
    expect(isSavedMatch(save(6, [], { setup: { startGems: -1 } }))).toBe(false);
    expect(isSavedMatch(save(5, [], { setup: { startGems: 5 } }))).toBe(false);
  });
});

describe("moving the tank after building (round 0)", () => {
  const SHOP = shopItems(RULES_6);
  it("moves freely with a wall standing elsewhere, re-checking the wall at each step", () => {
    const m = newMatch(3, "flats", RULES_6);
    const x = m.tanks[0].x;
    const wallAt = defaultSpot(m.tanks, 0, "wall");
    const orders: DeployOrders = { x, actions: [{ kind: "buy", item: "wall" }, { kind: "build", item: "wall", x: wallAt }] };
    const back = repositionTank(m, ZONE, SHOP, 0, orders, -20);
    expect(back).toEqual({ x: x - 20, reason: null });
    expect(draftDeployment(m, 0, { ...orders, x: back.x }).problem).toBeNull();
  });

  it("goes on past its own wall to the first column where everything still holds, never into it", () => {
    const m = newMatch(3, "flats", RULES_6);
    const x = m.tanks[0].x;
    const wallAt = defaultSpot(m.tanks, 0, "wall");
    let o: DeployOrders = { x, actions: [{ kind: "buy", item: "wall" }, { kind: "build", item: "wall", x: wallAt }] };
    const seen: number[] = [];
    for (let i = 0; i < 40; i++) {
      const to = repositionTank(m, ZONE, SHOP, 0, o, 2);
      expect(to.reason).toBeNull();
      o = { ...o, x: to.x };
      seen.push(to.x);
      expect(draftDeployment(m, 0, o).problem).toBeNull();
    }
    expect(seen[seen.length - 1]).toBeGreaterThan(wallAt); // it got past
    expect(seen.some((s, i) => i > 0 && s - seen[i - 1] > 2)).toBe(true); // by jumping the wall, not through it
  });

  it("is held in place by a bunker until the bunker is undone", () => {
    const m = newMatch(3, "flats", RULES_6);
    const o = bunkered(m, 0);
    expect(repositionTank(m, ZONE, SHOP, 0, o, 10)).toEqual({ x: o.x, reason: "Your bunker holds your tank in place: undo it to move." });
    expect(repositionTank(m, ZONE, SHOP, 0, { ...o, actions: o.actions.slice(0, 1) }, 10).x).toBe(o.x + 10);
  });

  it("refuses a bunker order that isn't at the tank (a save can't move it)", () => {
    const m = newMatch(3, "flats", RULES_6);
    const x = m.tanks[0].x;
    expect(commitDeployment(m, { x, actions: [{ kind: "buy", item: "bunker" }, { kind: "build", item: "bunker", x: x + 30 }] })).toBe("A bunker is built round your tank.");
  });
});

describe("no match can stall (rules 6)", () => {
  it("ends by the turn limit even if neither player ever has a useful shot", () => {
    const m = newMatch(7, "cliffs", RULES_6);
    commitDeployment(m, stay(m, 0));
    commitDeployment(m, bunkered(m, 1));
    let shots = 0;
    while (m.winner === null && shots < 200) {
      // Straight up and away: never hits anything (the only thing a player is never refused is a shot).
      finishTurn(m, runShot(fire(m, { angle: m.turn === 0 ? 179 : 1, power: 100 })));
      shots++;
    }
    // Concluded, and no later than the turn limit: here on health (Player 2 keeps hitting its own bunker).
    expect(m.winner).not.toBeNull();
    expect(shots).toBe(RULES_6.turnLimit);
    expect(endedOnTime(m)).toBe(true);
    expect(m.winner).toBe(0);
  });
});
