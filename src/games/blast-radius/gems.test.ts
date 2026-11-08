import { describe, expect, it } from "vitest";
import { DEPOSITS, EXPOSE, GEM_TOTAL, airDistance, exposed, gemLedger, settleGems, type Gem } from "./gems";
import { applyEdit, finishEdit, finishTurn, fire, newMatch, restore, saveOf, type Match } from "./logic";
import { makeRng } from "./rng";
import { RULES_3, RULES_4 } from "./rules";
import { runShot, startShot } from "./shot";
import { placeTank, type PlayerId } from "./tanks";
import { AIR, PRESETS, ROCK, SOIL, addCircle, carveCircle, createTerrain, generateBattlefield, surfaceY, type Terrain } from "./terrain";
import { SCATTER } from "./weapons";

const sum = (gems: readonly Gem[]) => gems.reduce((s, g) => s + g.value, 0);

function ground(top = 400): Terrain {
  const t = createTerrain();
  t.cells.fill(SOIL, top * t.w);
  return t;
}

function gem(id: number, x: number, y: number, value = 1): Gem {
  return { id, deposit: 0, kind: "shard", x, y, value, side: null, revealed: false, taken: null };
}

/** Every gem accounted for: collected by a player, lost, or still in the ground; purses match. */
function reconciles(m: Match): void {
  const l = gemLedger(m.gems);
  expect(l.total).toBe(GEM_TOTAL);
  expect(l.players[0] + l.players[1] + l.lost + l.remaining).toBe(GEM_TOTAL);
  expect(m.purse).toEqual(l.players);
}

describe("gem deposits", { timeout: 30_000 }, () => { // each test generates hundreds of maps
  it("every map holds the same fixed value, in the same deposits", () => {
    expect(GEM_TOTAL).toBe(76);
    for (const p of PRESETS) {
      for (let seed = 1; seed <= 25; seed++) {
        const m = newMatch(seed, p, RULES_4);
        expect(sum(m.gems), `${p} ${seed}`).toBe(GEM_TOTAL);
        for (const kind of ["shard", "pocket", "vein", "geode"] as const) {
          const of = m.gems.filter((g) => g.kind === kind);
          expect(of.every((g) => g.value === DEPOSITS[kind].value)).toBe(true);
        }
      }
    }
  });

  it("is fair: both sides get the same value, the same visible at the start, mirrored", () => {
    for (const p of PRESETS) {
      for (let seed = 1; seed <= 40; seed++) {
        const m = newMatch(seed, p, RULES_4);
        const side = (s: PlayerId) => m.gems.filter((g) => g.side === s);
        expect(sum(side(0))).toBe(sum(side(1)));
        expect(sum(side(0).filter((g) => g.revealed)), `${p} ${seed} visible`).toBe(sum(side(1).filter((g) => g.revealed)));
        // Mirrored columns, deposit by deposit.
        const xs = (s: PlayerId) => side(s).map((g) => (s === 0 ? g.x : m.terrain.w - g.x)).sort((a, b) => a - b);
        expect(xs(1)).toEqual(xs(0));
        // The contested geode sits in the middle.
        expect(m.gems.filter((g) => g.side === null).every((g) => Math.abs(g.x - m.terrain.w / 2) <= 8)).toBe(true);
      }
    }
  });

  it("deposits keep their distance from the spawns on nearly every map", () => {
    let near = 0;
    let all = 0;
    for (const p of PRESETS) {
      for (let seed = 1; seed <= 50; seed++) {
        const m = newMatch(seed, p, RULES_4);
        all++;
        if (m.gems.some((g) => m.tanks.some((t) => Math.abs(g.x - t.x) < 50))) near++;
      }
    }
    expect(near / all).toBeLessThan(0.03);
  });

  it("only exposed gems show; the rest are well buried; none near a spawn; all inside the ground", () => {
    for (const p of PRESETS) {
      for (let seed = 1; seed <= 20; seed++) {
        const m = newMatch(seed, p, RULES_4);
        for (const g of m.gems) {
          expect(g.revealed).toBe(exposed(m.terrain, g.x, g.y));
          expect(m.terrain.cells[g.y * m.terrain.w + g.x]).not.toBe(AIR);
          // 50+ columns from a tank where the map allows (nearly always); never on the spawn's own pad.
          for (const t of m.tanks) expect(Math.abs(g.x - t.x), `${p} ${seed}`).toBeGreaterThan(45);
          if (g.kind === "pocket" || g.kind === "vein") expect(airDistance(m.terrain, g.x, g.y, EXPOSE + 1)).toBeGreaterThan(EXPOSE);
        }
      }
    }
  });

  it("every gem sits on a whole cell, and two shards of each field show from the start, on every map", () => {
    // Rolling 31 and mountains 153 are cramped maps that fall back to the last-resort placement, which once
    // gave fractional columns (gems in no cell, never shown, never collectable).
    const maps = PRESETS.flatMap((p) => Array.from({ length: 30 }, (_, i) => [p, i + 1] as const));
    for (const [p, seed] of [...maps, ["rolling", 31], ["mountains", 153]] as const) {
      {
        const m = newMatch(seed, p, RULES_4);
        expect(m.gems.every((g) => Number.isInteger(g.x) && Number.isInteger(g.y)), `${p} ${seed}`).toBe(true);
        expect(m.gems.filter((g) => g.kind === "shard" && g.revealed), `${p} ${seed}`).toHaveLength(8);
      }
    }
  });

  it("veins sit in rock; the ground's shape and the spawns are as without gems; the same seed, the same gems", () => {
    for (const p of PRESETS) {
      const plain = generateBattlefield(77, p, undefined, undefined, { rock: true, outcrops: true });
      const m = newMatch(77, p, RULES_4);
      for (let x = 0; x < m.terrain.w; x++) expect(surfaceY(m.terrain, x)).toBe(surfaceY(plain.terrain, x));
      for (let i = 0; i < m.terrain.cells.length; i++) {
        if (m.terrain.cells[i] !== plain.terrain.cells[i]) {
          expect(plain.terrain.cells[i]).toBe(SOIL); // gems only ever turn soil into rock
          expect(m.terrain.cells[i]).toBe(ROCK);
        }
      }
      for (const g of m.gems.filter((g) => g.kind === "vein")) expect(m.terrain.cells[g.y * m.terrain.w + g.x]).toBe(ROCK);
      expect(newMatch(77, p, RULES_4).gems).toEqual(m.gems);
      expect(newMatch(78, p, RULES_4).gems).not.toEqual(m.gems);
    }
  });

  it("older rules have no gems and their ground is untouched", () => {
    const m3 = newMatch(31, "rolling", RULES_3);
    expect(m3.gems).toEqual([]);
    const plain = generateBattlefield(31, "rolling", undefined, undefined, { rock: true, outcrops: true });
    expect(m3.terrain.cells.every((c, i) => c === plain.terrain.cells[i])).toBe(true);
  });
});

describe("collecting and revealing", () => {
  it("a blast that stops short uncovers a gem without taking it; a later shot, by either player, takes it once", () => {
    const t = ground();
    const gems = [gem(0, 600, 430, 3)];
    expect(settleGems(gems, t, 0)).toMatchObject({ value: 0, taken: [], revealed: [] });
    carveCircle(t, 600, 400, 27); // stops 3 cells above it
    const a = settleGems(gems, t, 0);
    expect(a.value).toBe(0);
    expect(a.revealed).toHaveLength(1);
    expect(gems[0]).toMatchObject({ revealed: true, taken: null });
    carveCircle(t, 600, 420, 15);
    const b = settleGems(gems, t, 1);
    expect(b.value).toBe(3);
    expect(gems[0].taken).toBe(1);
    // Gone for good: more blasts, or rebuilding the ground, never bring it back.
    carveCircle(t, 600, 430, 20);
    expect(settleGems(gems, t, 0).value).toBe(0);
    addCircle(t, 600, 430, 30);
    expect(settleGems(gems, t, 0)).toMatchObject({ value: 0, taken: [], revealed: [] });
    expect(gemLedger(gems).players).toEqual([0, 3]);
  });

  it("a revealed gem stays revealed when ground is built over it", () => {
    const t = ground();
    const gems = [gem(0, 600, 404)];
    settleGems(gems, t, 0);
    expect(gems[0].revealed).toBe(true);
    addCircle(t, 600, 380, 40);
    settleGems(gems, t, 0);
    expect(gems[0].revealed).toBe(true);
  });

  it("a Scatter fan pays each gem once, however many fragments burst over it", () => {
    const t = ground();
    const tanks = [placeTank(t, 0, 100), placeTank(t, 1, 1100)];
    const gems = Array.from({ length: 30 }, (_, i) => gem(i, 520 + i * 6, 404 + (i % 4) * 3, 1 + (i % 3)));
    const sim = startShot(t, tanks, 0, { angle: 90, power: 1 }, 0, SCATTER, RULES_4);
    sim.shells = [{ x: 600, y: 300, vx: 0, vy: -1, owner: 0, armed: true }];
    runShot(sim);
    expect(sim.events.filter((e) => e.kind === "explode").length).toBe(5);
    const m = settleGems(gems, t, 0);
    expect(new Set(m.taken.map((g) => g.id)).size).toBe(m.taken.length);
    expect(m.value).toBe(sum(m.taken));
    expect(m.value).toBeGreaterThan(0);
    const l = gemLedger(gems);
    expect(l.players[0] + l.remaining).toBe(sum(gems));
    expect(settleGems(gems, t, 1).value).toBe(0); // nothing left to pay twice
  });

  it("the development tools' edits destroy gems for nobody", () => {
    const m = newMatch(3, "flats", RULES_4);
    const g = m.gems.find((x) => x.kind === "shard")!;
    const sim = applyEdit(m, { kind: "crater", x: g.x, y: g.y, r: 6 });
    if (sim) runShot(sim);
    finishEdit(m);
    expect(g.taken).toBe("lost");
    expect(m.purse).toEqual([0, 0]);
    reconciles(m);
  });
});

describe("conservation and replays", () => {
  it("generated = collected + lost + remaining after every shot of many matches, and saves replay to the same gems", () => {
    for (let n = 0; n < 12; n++) {
      const preset = PRESETS[n % PRESETS.length];
      const m = newMatch(500 + n, preset, RULES_4);
      const rng = makeRng(900 + n);
      const weapons = ["mortar", "spike", "scatter"];
      for (let i = 0; i < 24 && m.winner === null; i++) {
        const right = m.turn === 0;
        const a = 20 + Math.floor(rng() * 60);
        const before = m.purse.slice();
        const mining = finishTurn(m, runShot(fire(m, { angle: right ? a : 180 - a, power: 35 + Math.floor(rng() * 60) }, weapons[Math.floor(rng() * 3)])));
        const shooter = m.winner === null ? (m.turn === 0 ? 1 : 0) : (m.log.length - 1) % 2;
        expect(m.purse[shooter] - before[shooter]).toBe(mining!.value);
        expect(m.purse[1 - shooter]).toBe(before[1 - shooter]);
        reconciles(m);
      }
      const back = restore(JSON.parse(JSON.stringify(saveOf(m))));
      expect(back.gems).toEqual(m.gems);
      expect(back.purse).toEqual(m.purse);
      expect(back.lastShots).toEqual(m.lastShots);
    }
  });
});
