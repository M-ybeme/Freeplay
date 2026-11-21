import { describe, expect, it } from "vitest";
import { holdingText, shopItems } from "./armory";
import { heldIn } from "./deploy";
import { gemLedger } from "./gems";
import { InvalidSaveError, buy, buyProblem, chooseWeapon, commitDeployment, draftDeployment, finishTurn, fire, grant, isSavedMatch, newMatch, restore, saveOf, weaponProblem, type Match } from "./logic";
import { CURRENT_RULES, RULES_5, RULES_6, RULES_7, RULES_8, RULES_9, weaponIn } from "./rules";
import { runShot, startShot } from "./shot";
import { placeTank } from "./tanks";
import { AIR, REINFORCED, ROCK, SOIL, createTerrain } from "./terrain";
import { BREACHER, DIRT_BOMB, HEAVY_MORTAR, MORTAR, SPIKE } from "./weapons";

const HM = "heavy-mortar" as const;
const PRICE = RULES_7.armory![0].price;
const HOLD = RULES_7.armory![0].hold;
const reconciles = (m: Match) => [0, 1].every((p) => m.purse[p] + m.spent[p] === gemLedger(m.gems).players[p] + m.granted[p] + m.allowance[p]);

/** A rules 7 match past deployment, both staying put, with gems to spend. */
function battle(seed = 5, gems = 20): Match {
  const m = newMatch(seed, "flats", RULES_7);
  expect(commitDeployment(m, { x: m.tanks[0].x, actions: [] })).toBeNull();
  expect(commitDeployment(m, { x: m.tanks[1].x, actions: [] })).toBeNull();
  grant(m, 0, gems);
  grant(m, 1, gems);
  return m;
}

/** The current player fires straight up (lands on themselves harmlessly enough for these tests) with a weapon. */
const shoot = (m: Match, weapon?: string) => finishTurn(m, runShot(fire(m, { angle: 90, power: 10 }, weapon)));

describe("the armory (rules 7)", () => {
  it("sells the Heavy Mortar after the fortifications", () => {
    expect(shopItems(RULES_7).map((i) => i.id)).toEqual(["earthwork", "wall", "bunker", HM]);
    expect(weaponIn(RULES_7, HM)).toBe(HEAVY_MORTAR);
    // The basic weapons stay unlimited: the arsenal itself is unchanged.
    expect(RULES_7.arsenal).toBe(RULES_6.arsenal);
  });

  it("leaves older rules without one", () => {
    for (const r of [RULES_5, RULES_6]) {
      expect(r.armory).toBeNull();
      expect(weaponIn(r, HM)).toBeUndefined();
      expect(shopItems(r).some((i) => i.kind === "ammo")).toBe(false);
    }
  });

  it("caps a premium weapon's direct damage at the Mortar's", () => {
    for (const a of RULES_7.armory!) {
      expect(a.weapon.directDamage).toBeLessThanOrEqual(MORTAR.directDamage);
      expect(a.weapon.directDamage).toBeLessThanOrEqual(30);
      expect(a.weapon.damage).toBeLessThanOrEqual(MORTAR.damage);
    }
  });

  it("describes holdings in words", () => {
    const items = shopItems(RULES_7);
    const stock = { earthwork: 0, wall: 1, bunker: 0 };
    expect(holdingText(items, stock, {})).toBe("a wall");
    expect(holdingText(items, stock, { [HM]: 2 })).toBe("a wall and 2 heavy mortars");
    expect(holdingText(items, { earthwork: 0, wall: 0, bunker: 0 }, { [HM]: 1 })).toBe("a heavy mortar");
  });
});

describe("buying ammunition mid-battle", () => {
  it("costs gems but not the turn, and the rounds are public", () => {
    const m = battle();
    const before = { turn: m.turn, turnNumber: m.turnNumber, purse: m.purse[0] };
    expect(buy(m, HM)).toBe(true);
    expect(m.turn).toBe(before.turn);
    expect(m.turnNumber).toBe(before.turnNumber);
    expect(m.purse[0]).toBe(before.purse - PRICE);
    expect(m.spent[0]).toBe(PRICE);
    expect(m.ammo[0][HM]).toBe(1);
    expect(m.ammo[1][HM] ?? 0).toBe(0);
    expect(m.log.at(-1)).toEqual({ kind: "buy", item: HM });
    expect(reconciles(m)).toBe(true);
  });

  it(`holds ${HOLD} at most`, () => {
    const m = battle();
    for (let i = 0; i < HOLD; i++) expect(buy(m, HM)).toBe(true);
    expect(buyProblem(m, HM)).toBe(`You can hold ${HOLD} at a time: fire one first.`);
    expect(buy(m, HM)).toBe(false);
    expect(m.ammo[0][HM]).toBe(HOLD);
    expect(m.spent[0]).toBe(HOLD * PRICE);
  });

  it("needs the gems", () => {
    const m = newMatch(5, "flats", RULES_7, { startGems: 0 });
    commitDeployment(m, { x: m.tanks[0].x, actions: [] });
    commitDeployment(m, { x: m.tanks[1].x, actions: [] });
    expect(m.purse[0]).toBe(0);
    expect(buyProblem(m, HM)).toBe(`Not enough gems: a heavy mortar costs ${PRICE} and you have 0.`);
    expect(buy(m, HM)).toBe(false);
    grant(m, 0, PRICE);
    expect(buyProblem(m, HM)).toBeNull();
  });

  it("isn't for sale under rules 6", () => {
    const m = newMatch(5, "flats", RULES_6);
    commitDeployment(m, { x: m.tanks[0].x, actions: [] });
    commitDeployment(m, { x: m.tanks[1].x, actions: [] });
    grant(m, 0, 20);
    expect(buyProblem(m, HM as never)).toBe("There's no shop in this match.");
  });
});

describe("firing premium rounds", () => {
  it("can't choose or fire one without a round", () => {
    const m = battle();
    expect(weaponProblem(m, HM)).toBe("You have no Heavy Mortar rounds: buy one first.");
    chooseWeapon(m, HM);
    expect(m.weapons[0]).not.toBe(HM);
    // Firing it anyway falls back to the first basic weapon rather than firing for free.
    shoot(m, HM);
    expect(m.log.at(-1)).toMatchObject({ kind: "shot", weapon: RULES_7.arsenal[0].id });
    expect(m.ammo[0][HM] ?? 0).toBe(0);
  });

  it("uses a round per shot, uses the turn, and goes back to the Mortar with the last one gone", () => {
    const m = battle();
    buy(m, HM);
    buy(m, HM);
    chooseWeapon(m, HM);
    expect(m.weapons[0]).toBe(HM);
    shoot(m);
    expect(m.log.at(-1)).toMatchObject({ kind: "shot", weapon: HM });
    expect(m.ammo[0][HM]).toBe(1);
    expect(m.turn).toBe(1);
    expect(m.weapons[0]).toBe(HM); // one left: still chosen
    shoot(m); // player 2
    shoot(m, HM);
    expect(m.ammo[0][HM]).toBe(0);
    expect(m.weapons[0]).toBe(RULES_7.arsenal[0].id);
    // Holding none again, they can buy again.
    expect(buyProblem(m, HM, 0)).toBeNull();
  });

  it("each player's rounds are their own", () => {
    const m = battle();
    buy(m, HM);
    shoot(m, "spike");
    expect(weaponProblem(m, HM)).not.toBeNull(); // player 2 holds none
    expect(weaponProblem(m, HM, 0)).toBeNull();
  });
});

describe("ammunition in round 0", () => {
  it("can be bought in deployment, privately, and arrives at the reveal", () => {
    const m = newMatch(9, "flats", RULES_7);
    const start = m.purse[0];
    const orders = { x: m.tanks[0].x, actions: [{ kind: "buy" as const, item: HM }, { kind: "buy" as const, item: HM }] };
    const draft = draftDeployment(m, 0, orders);
    expect(draft.problem).toBeNull();
    expect(heldIn(draft.camp, 0, shopItems(RULES_7)[3])).toBe(2);
    expect(draft.camp.purse[0]).toBe(start - 2 * PRICE);
    expect(commitDeployment(m, orders)).toBeNull();
    // Committed but not revealed: the shared match shows nothing yet.
    expect(m.ammo[0][HM] ?? 0).toBe(0);
    expect(m.purse[0]).toBe(start);
    expect(commitDeployment(m, { x: m.tanks[1].x, actions: [] })).toBeNull();
    expect(m.deploy).toBeNull();
    expect(m.ammo[0][HM]).toBe(2);
    expect(m.purse[0]).toBe(start - 2 * PRICE);
    expect(reconciles(m)).toBe(true);
  });

  it(`refuses more than ${HOLD} or more than the purse`, () => {
    const m = newMatch(9, "flats", RULES_7);
    const three = { x: m.tanks[0].x, actions: [0, 1, 2].map(() => ({ kind: "buy" as const, item: HM })) };
    expect(draftDeployment(m, 0, three).problem).toEqual({ at: 2, reason: `You can hold ${HOLD} at a time: fire one first.` });
    const poor = newMatch(9, "flats", RULES_7, { startGems: PRICE - 1 });
    expect(draftDeployment(poor, 0, { x: poor.tanks[0].x, actions: [{ kind: "buy", item: HM }] }).problem?.reason).toMatch(/^Not enough gems/);
  });

  it("can't build ammunition", () => {
    const m = newMatch(9, "flats", RULES_7);
    const orders = { x: m.tanks[0].x, actions: [{ kind: "buy", item: HM }, { kind: "build", item: HM, x: m.tanks[0].x }] } as never;
    expect(draftDeployment(m, 0, orders).problem).not.toBeNull();
  });
});

describe("saves with ammunition", () => {
  it("replay to the same rounds held, gems and ground", () => {
    const m = newMatch(11, "rolling", RULES_7);
    commitDeployment(m, { x: m.tanks[0].x, actions: [{ kind: "buy", item: HM }] });
    commitDeployment(m, { x: m.tanks[1].x, actions: [{ kind: "buy", item: HM }, { kind: "buy", item: HM }] });
    finishTurn(m, runShot(fire(m, { angle: 60, power: 70 }, HM)));
    finishTurn(m, runShot(fire(m, { angle: 120, power: 70 }, HM)));
    buy(m, HM);
    finishTurn(m, runShot(fire(m, { angle: 58, power: 72 }, HM)));
    const save = JSON.parse(JSON.stringify(saveOf(m)));
    expect(isSavedMatch(save)).toBe(true);
    const r = restore(save);
    expect(r.ammo).toEqual(m.ammo);
    expect(r.purse).toEqual(m.purse);
    expect(r.spent).toEqual(m.spent);
    expect(r.weapons).toEqual(m.weapons);
    expect(r.turnNumber).toBe(m.turnNumber);
    expect(r.terrain.cells).toEqual(m.terrain.cells);
  });

  it("refuses premium items under rules that don't sell them", () => {
    const base = { version: 2, rules: 6, seed: 1, choice: "flats" };
    const deploys = [
      { kind: "deploy", player: 0, x: 200, actions: [] },
      { kind: "deploy", player: 1, x: 1000, actions: [] },
    ];
    expect(isSavedMatch({ ...base, log: [...deploys, { kind: "buy", item: HM }] })).toBe(false);
    expect(isSavedMatch({ ...base, log: [...deploys, { kind: "shot", angle: 45, power: 50, weapon: HM }] })).toBe(false);
    expect(isSavedMatch({ ...base, log: [{ kind: "deploy", player: 0, x: 200, actions: [{ kind: "buy", item: HM }] }, deploys[1]] })).toBe(false);
    expect(isSavedMatch({ ...base, rules: 7, log: [...deploys, { kind: "buy", item: HM }] })).toBe(true);
  });

  describe("rejects a rules 7 history that couldn't have happened", () => {
    /** A rules 7 save: both stay put in round 0 (with these purchases), then `rest`. */
    const save = (rest: unknown[], p0: unknown[] = [], startGems?: number) => {
      const m = newMatch(11, "flats", RULES_7);
      return {
        version: 2,
        rules: 7,
        seed: 11,
        choice: "flats",
        ...(startGems === undefined ? {} : { setup: { startGems } }),
        log: [{ kind: "deploy", player: 0, x: m.tanks[0].x, actions: p0 }, { kind: "deploy", player: 1, x: m.tanks[1].x, actions: [] }, ...rest],
      };
    };
    const shot = (weapon: string) => ({ kind: "shot", angle: 60, power: 70, weapon });
    const buyHM = { kind: "buy", item: HM };
    const rejects = (v: ReturnType<typeof save>, at: number, reason: RegExp) => {
      expect(isSavedMatch(v)).toBe(true); // well-formed...
      let err: unknown = null;
      try {
        restore(v as never);
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(InvalidSaveError); // ...but impossible
      expect((err as InvalidSaveError).at).toBe(at);
      expect((err as Error).message).toMatch(reason);
    };

    it("a valid one restores", () => {
      expect(restore(save([buyHM, shot(HM), shot("mortar")]) as never).turnNumber).toBe(2);
    });
    it("a premium round fired that was never bought", () => rejects(save([shot(HM)]), 2, /no Heavy Mortar rounds/));
    it("a premium round fired twice after buying one", () => rejects(save([buyHM, shot(HM), shot("mortar"), shot(HM)]), 5, /no Heavy Mortar rounds/));
    it("the other player's rounds fired", () => rejects(save([shot("mortar"), shot(HM)], [{ kind: "buy", item: HM }]), 3, /no Heavy Mortar rounds/));
    it("buying past the hold limit", () => rejects(save([buyHM, buyHM, buyHM]), 4, /hold 2 at a time/));
    it("buying without the gems", () => rejects(save([buyHM], [], 0), 2, /Not enough gems/));
    it("a round 0 purchase past the hold limit", () => rejects(save([], [buyHM, buyHM, buyHM]), 0, /hold 2 at a time/));
    it("a round 0 purchase without the gems", () => rejects(save([], [buyHM], 1), 0, /Not enough gems/));
    it("building a fortification never bought", () => rejects(save([{ kind: "build", item: "wall", x: 300 }]), 2, /Buy a wall first/));
    it("anything after the match ended", () => {
      // Play a real match to its end (shells dropped on their own tanks), then add one more shot.
      const m = newMatch(11, "flats", RULES_7);
      commitDeployment(m, { x: m.tanks[0].x, actions: [] });
      commitDeployment(m, { x: m.tanks[1].x, actions: [] });
      for (let i = 0; i < 200 && m.winner === null; i++) shoot(m, "mortar");
      expect(m.winner).not.toBeNull();
      const done = saveOf(m);
      expect(restore(done).winner).toBe(m.winner);
      rejects({ ...done, log: [...done.log, shot("mortar")] } as never, done.log.length, /already over/);
    });

    it("and the game starts afresh instead of resuming part-way", () => {
      // useBlastRadius treats anything restore throws as no save at all.
      expect(() => restore(save([shot(HM)]) as never)).toThrow(InvalidSaveError);
    });
  });

  it("still replays impossible entries in rules 6 saves the way it always has", () => {
    const m = newMatch(11, "flats", RULES_6);
    const log = [
      { kind: "deploy", player: 0, x: m.tanks[0].x, actions: [] },
      { kind: "deploy", player: 1, x: m.tanks[1].x, actions: [] },
      { kind: "build", item: "wall", x: 300 }, // never bought: skipped
      { kind: "shot", angle: 60, power: 70, weapon: "mortar" },
    ];
    const r = restore({ version: 2, rules: 6, seed: 11, choice: "flats", log } as never);
    expect(r.turnNumber).toBe(1);
  });
});

/* ---------- Rules 8 (Phase 5f-2): the Breacher ---------- */

const BR = "breacher" as const;
const BR_PRICE = RULES_8.armory![1].price;

/** A rules 8 match past deployment, both staying put, with gems to spend. */
function battle8(gems = 30): Match {
  const m = newMatch(5, "flats", RULES_8);
  commitDeployment(m, { x: m.tanks[0].x, actions: [] });
  commitDeployment(m, { x: m.tanks[1].x, actions: [] });
  grant(m, 0, gems);
  grant(m, 1, gems);
  return m;
}

describe("the Breacher (rules 8)", () => {
  it("is rules 7 plus the Breacher, 4 gems, held two at a time", () => {
    expect(shopItems(RULES_8).map((i) => i.id)).toEqual(["earthwork", "wall", "bunker", HM, BR]);
    expect(RULES_8.armory![1]).toMatchObject({ id: BR, price: 4, hold: 2, weapon: BREACHER });
    expect(RULES_8.armory![0]).toBe(RULES_7.armory![0]); // the Heavy Mortar unchanged
    expect(RULES_8.arsenal).toBe(RULES_7.arsenal);
    expect(weaponIn(RULES_8, BR)).toBe(BREACHER);
  });

  it("leaves rules 7 exactly as it was", () => {
    expect(RULES_7.armory!.map((a) => a.id)).toEqual([HM]);
    expect(weaponIn(RULES_7, BR)).toBeUndefined();
    const deploys = [
      { kind: "deploy", player: 0, x: 200, actions: [] },
      { kind: "deploy", player: 1, x: 1000, actions: [] },
    ];
    expect(isSavedMatch({ version: 2, rules: 7, seed: 1, choice: "flats", log: [...deploys, { kind: "buy", item: BR }] })).toBe(false);
    expect(isSavedMatch({ version: 2, rules: 7, seed: 1, choice: "flats", log: [...deploys, { kind: "shot", angle: 45, power: 50, weapon: BR }] })).toBe(false);
    expect(isSavedMatch({ version: 2, rules: 8, seed: 1, choice: "flats", log: [...deploys, { kind: "buy", item: BR }] })).toBe(true);
  });

  it("ignores hardness entirely, and hurts less than a Mortar", () => {
    expect(BREACHER.pierce).toBe(1);
    expect(BREACHER.bore).toBeUndefined();
    expect(BREACHER.directDamage).toBeLessThan(MORTAR.directDamage);
    expect(BREACHER.damage).toBeLessThan(MORTAR.damage);
  });

  it("cuts reinforced ground and rock exactly as it cuts soil; a Spike's burst and a Mortar's are held back by them", () => {
    const removed = (material: number, w: typeof BREACHER) => {
      const t = createTerrain();
      for (let y = 300; y < t.h; y++) t.cells.fill(material, y * t.w, (y + 1) * t.w);
      const tanks = [placeTank(t, 0, 100), placeTank(t, 1, 1100)];
      const sim = startShot(t, tanks, 0, { angle: 90, power: 1 }, 0, w, RULES_8);
      sim.shells = [{ owner: 0, armed: true, x: 600, y: 250, vx: 0, vy: 300 }] as never;
      runShot(sim);
      let n = 0;
      for (let y = 300; y < t.h; y++) for (let x = 500; x < 700; x++) if (t.cells[y * t.w + x] === AIR) n++;
      return n;
    };
    const soil = removed(SOIL, BREACHER);
    expect(soil).toBeGreaterThan(400);
    expect(removed(ROCK, BREACHER)).toBe(soil);
    expect(removed(REINFORCED, BREACHER)).toBe(soil);
    expect(removed(REINFORCED, SPIKE)).toBeLessThan(soil / 3);
    expect(removed(REINFORCED, MORTAR)).toBeLessThan(soil / 3);
  });

  it("is bought, held and fired separately from the Heavy Mortar", () => {
    const m = battle8();
    expect(buy(m, BR)).toBe(true);
    expect(buy(m, BR)).toBe(true);
    expect(buyProblem(m, BR)).toBe("You can hold 2 at a time: fire one first.");
    expect(buy(m, HM)).toBe(true); // a different round: its own limit
    expect(m.ammo[0]).toEqual({ [HM]: 1, [BR]: 2 });
    expect(m.spent[0]).toBe(2 * BR_PRICE + PRICE);
    expect(m.turn).toBe(0); // buying never uses the turn
    shoot(m, BR);
    expect(m.log.at(-1)).toMatchObject({ kind: "shot", weapon: BR });
    expect(m.ammo[0]).toEqual({ [HM]: 1, [BR]: 1 });
    shoot(m, "spike");
    shoot(m, BR);
    expect(m.ammo[0][BR]).toBe(0);
    expect(m.weapons[0]).toBe(RULES_8.arsenal[0].id);
    expect(weaponProblem(m, BR, 0)).toBe("You have no Breacher rounds: buy one first.");
    expect(weaponProblem(m, HM, 0)).toBeNull();
    expect(reconciles(m)).toBe(true);
  });

  it("needs 4 gems", () => {
    const m = newMatch(5, "flats", RULES_8, { startGems: BR_PRICE - 1 });
    expect(draftDeployment(m, 0, { x: m.tanks[0].x, actions: [{ kind: "buy", item: BR }] }).problem?.reason).toBe(`Not enough gems: a breacher costs ${BR_PRICE} and you have ${BR_PRICE - 1}.`);
    expect(draftDeployment(m, 0, { x: m.tanks[0].x, actions: [{ kind: "buy", item: HM }] }).problem).toBeNull();
  });

  it("can be bought in round 0 alongside a Heavy Mortar, privately", () => {
    const m = newMatch(9, "flats", RULES_8, { startGems: 20 });
    const orders = { x: m.tanks[0].x, actions: [{ kind: "buy" as const, item: BR }, { kind: "buy" as const, item: BR }, { kind: "buy" as const, item: HM }] };
    expect(commitDeployment(m, orders)).toBeNull();
    expect(m.ammo[0]).toEqual({});
    expect(commitDeployment(m, { x: m.tanks[1].x, actions: [] })).toBeNull();
    expect(m.ammo[0]).toEqual({ [BR]: 2, [HM]: 1 });
    expect(m.purse[0]).toBe(20 - 2 * BR_PRICE - PRICE);
  });

  it("replays exactly, and a Breacher round never bought rejects the save", () => {
    const m = newMatch(11, "rolling", RULES_8);
    commitDeployment(m, { x: m.tanks[0].x, actions: [{ kind: "buy", item: BR }] });
    commitDeployment(m, { x: m.tanks[1].x, actions: [{ kind: "buy", item: HM }] });
    finishTurn(m, runShot(fire(m, { angle: 60, power: 70 }, BR)));
    finishTurn(m, runShot(fire(m, { angle: 120, power: 70 }, HM)));
    buy(m, BR);
    finishTurn(m, runShot(fire(m, { angle: 58, power: 72 }, BR)));
    const save = JSON.parse(JSON.stringify(saveOf(m)));
    expect(isSavedMatch(save)).toBe(true);
    const r = restore(save);
    expect(r.ammo).toEqual(m.ammo);
    expect(r.purse).toEqual(m.purse);
    expect(r.terrain.cells).toEqual(m.terrain.cells);
    expect(r.tanks).toEqual(m.tanks);
    const bad = { ...save, log: [...save.log, { kind: "shot", angle: 120, power: 70, weapon: BR }] };
    expect(isSavedMatch(bad)).toBe(true);
    expect(() => restore(bad)).toThrow(InvalidSaveError);
    const overHold = { ...save, log: [...save.log.slice(0, 2), { kind: "buy", item: BR }, { kind: "buy", item: BR }] };
    expect(() => restore(overHold)).toThrow(/hold 2 at a time/);
  });
});

/* ---------- Rules 9 (Phase 5f-3): the Dirt Bomb ---------- */

const DB = "dirt-bomb" as const;

describe("the Dirt Bomb (rules 9)", () => {
  it("is what new matches use: rules 8 plus the Dirt Bomb, 2 gems, held two at a time", () => {
    expect(CURRENT_RULES).toBe(RULES_9);
    expect(shopItems(RULES_9).map((i) => i.id)).toEqual(["earthwork", "wall", "bunker", HM, BR, DB]);
    expect(RULES_9.armory![2]).toMatchObject({ id: DB, price: 2, hold: 2, weapon: DIRT_BOMB });
    expect(RULES_9.armory!.slice(0, 2)).toEqual(RULES_8.armory); // the Heavy Mortar and Breacher unchanged
    expect(RULES_9.arsenal).toBe(RULES_8.arsenal);
    expect(RULES_9.shop).toBe(RULES_8.shop);
    expect(weaponIn(RULES_9, DB)).toBe(DIRT_BOMB);
  });

  it("leaves rules 8 exactly as it was", () => {
    expect(RULES_8.armory!.map((a) => a.id)).toEqual([HM, BR]);
    expect(weaponIn(RULES_8, DB)).toBeUndefined();
    const deploys = [
      { kind: "deploy", player: 0, x: 200, actions: [] },
      { kind: "deploy", player: 1, x: 1000, actions: [] },
    ];
    expect(isSavedMatch({ version: 2, rules: 8, seed: 1, choice: "flats", log: [...deploys, { kind: "buy", item: DB }] })).toBe(false);
    expect(isSavedMatch({ version: 2, rules: 8, seed: 1, choice: "flats", log: [...deploys, { kind: "shot", angle: 45, power: 50, weapon: DB }] })).toBe(false);
    expect(isSavedMatch({ version: 2, rules: 9, seed: 1, choice: "flats", log: [...deploys, { kind: "buy", item: DB }] })).toBe(true);
  });

  it("is bought, held and fired like any round, and its shot never hurts anyone", () => {
    const m = newMatch(5, "flats", RULES_9);
    commitDeployment(m, { x: m.tanks[0].x, actions: [] });
    commitDeployment(m, { x: m.tanks[1].x, actions: [] });
    grant(m, 0, 10);
    expect(buy(m, DB)).toBe(true);
    expect(buy(m, DB)).toBe(true);
    expect(buyProblem(m, DB)).toBe("You can hold 2 at a time: fire one first.");
    expect(m.turn).toBe(0);
    const cells = m.terrain.cells.slice();
    const health = m.tanks.map((t) => t.health);
    // Aimed at the other tank: a direct hit or near it, nobody is hurt and only soil is added.
    const sim = runShot(fire(m, { angle: 45, power: 70 }, DB));
    finishTurn(m, sim);
    expect(sim.events.some((e) => e.kind === "damage")).toBe(false);
    expect(m.tanks.map((t) => t.health)).toEqual(health);
    let added = 0;
    for (let i = 0; i < cells.length; i++) if (cells[i] !== m.terrain.cells[i]) {
      expect(cells[i]).toBe(0);
      added++;
    }
    expect(added).toBeGreaterThan(100);
    expect(m.ammo[0][DB]).toBe(1);
    expect(m.log.at(-1)).toMatchObject({ kind: "shot", weapon: DB });
    expect(reconciles(m)).toBe(true);
  });

  it("can be bought in round 0 with an earthwork on 8 gems, privately", () => {
    const m = newMatch(9, "flats", RULES_9);
    const x = m.tanks[0].x;
    const orders = { x, actions: [{ kind: "buy" as const, item: "earthwork" as const }, { kind: "build" as const, item: "earthwork" as const, x: x + 44 }, { kind: "buy" as const, item: DB }, { kind: "buy" as const, item: DB }] };
    expect(commitDeployment(m, orders)).toBeNull();
    expect(m.ammo[0]).toEqual({});
    expect(commitDeployment(m, { x: m.tanks[1].x, actions: [] })).toBeNull();
    expect(m.ammo[0]).toEqual({ [DB]: 2 });
    expect(m.purse[0]).toBe(8 - 2 - 2 * 2);
  });

  it("replays exactly, and a Dirt Bomb never bought rejects the save", () => {
    const m = newMatch(11, "rolling", RULES_9);
    commitDeployment(m, { x: m.tanks[0].x, actions: [{ kind: "buy", item: DB }, { kind: "buy", item: DB }] });
    commitDeployment(m, { x: m.tanks[1].x, actions: [{ kind: "buy", item: DB }] });
    finishTurn(m, runShot(fire(m, { angle: 60, power: 70 }, DB)));
    finishTurn(m, runShot(fire(m, { angle: 120, power: 70 }, DB)));
    finishTurn(m, runShot(fire(m, { angle: 58, power: 72 }, "mortar")));
    finishTurn(m, runShot(fire(m, { angle: 118, power: 74 }, "mortar")));
    finishTurn(m, runShot(fire(m, { angle: 62, power: 69 }, DB)));
    const save = JSON.parse(JSON.stringify(saveOf(m)));
    expect(isSavedMatch(save)).toBe(true);
    const r = restore(save);
    expect(r.terrain.cells).toEqual(m.terrain.cells);
    expect(r.tanks).toEqual(m.tanks);
    expect(r.gems).toEqual(m.gems);
    expect(r.ammo).toEqual(m.ammo);
    expect(r.ammo[0][DB]).toBe(0);
    const bad = { ...save, log: [...save.log, { kind: "shot", angle: 120, power: 70, weapon: DB }] }; // P2 has none left
    expect(() => restore(bad)).toThrow(InvalidSaveError);
  });
});
