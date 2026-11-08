import { describe, expect, it } from "vitest";
import { firstWind, finishTurn, fire, isSavedMatch, newMatch, nextWind, restore, saveOf, windWalk, type Match } from "./logic";
import { RULES_2, RULES_3, weaponIn } from "./rules";
import { GRAVITY, MAX_WIND, WIND_ACCEL, flightStep, makeShell, runShot, startShot, type Shell, type ShotSim } from "./shot";
import { placeTank, type PlayerId, type Tank } from "./tanks";
import { AIR, PRESETS, REINFORCED, ROCK, SOIL, createTerrain, generateBattlefield, surfaceY, type Terrain } from "./terrain";
import { BASIC_WEAPONS, MORTAR, SCATTER, SCATTER_FRAGMENT, SPIKE, type Weapon } from "./weapons";

function ground(top = 400): Terrain {
  const t = createTerrain();
  t.cells.fill(SOIL, top * t.w);
  return t;
}

function fillRect(t: Terrain, x0: number, y0: number, x1: number, y1: number, m: number): void {
  for (let y = y0; y < y1; y++) t.cells.fill(m, y * t.w + x0, y * t.w + x1);
}

function shoot(t: Terrain, tanks: Tank[], aim: { angle: number; power: number }, wind: number, w: Weapon): ShotSim {
  return runShot(startShot(t, tanks, 0, aim, wind, w, RULES_3));
}

/** A projectile placed by hand. */
function dropped(t: Terrain, tanks: Tank[], w: Weapon, shell: Partial<Shell> & { x: number; y: number; vx: number; vy: number }): ShotSim {
  const sim = startShot(t, tanks, 0, { angle: 90, power: 1 }, 0, w, RULES_3);
  sim.shells = [{ owner: 0, armed: true, ...shell }];
  return runShot(sim);
}

const bursts = (sim: ShotSim) => sim.events.filter((e) => e.kind === "explode") as { x: number; y: number; frag?: number; direct: PlayerId | null }[];
const dealt = (sim: ShotSim, id: PlayerId) => sim.events.reduce((s, e) => s + (e.kind === "damage" && e.id === id ? e.amount : 0), 0);

describe("the evolving wind", () => {
  it("starts light and moves at most two points a turn, within the limits", () => {
    for (let seed = 1; seed <= 300; seed++) {
      let w = firstWind(seed);
      expect(Math.abs(w)).toBeLessThanOrEqual(4);
      for (let n = 1; n <= 60; n++) {
        const next = nextWind(seed, n, w);
        expect(Math.abs(next - w)).toBeLessThanOrEqual(2);
        expect(Math.abs(next)).toBeLessThanOrEqual(MAX_WIND);
        w = next;
      }
    }
  });

  it("is the same for the same seed, and differs between seeds", () => {
    const a = Array.from({ length: 40 }, (_, n) => windWalk(9, n));
    expect(Array.from({ length: 40 }, (_, n) => windWalk(9, n))).toEqual(a);
    expect(Array.from({ length: 40 }, (_, n) => windWalk(10, n))).not.toEqual(a);
  });

  it("mostly stays put or moves one point, and leans back towards calm", () => {
    const steps = [0, 0, 0];
    let strong = 0;
    let total = 0;
    for (let seed = 1; seed <= 400; seed++) {
      let w = firstWind(seed);
      for (let n = 1; n <= 80; n++) {
        const next = nextWind(seed, n, w);
        steps[Math.abs(next - w)]++;
        w = next;
        if (Math.abs(w) >= 8) strong++;
        total++;
      }
    }
    expect(steps[0] + steps[1]).toBeGreaterThan(steps[2] * 4);
    expect(strong / total).toBeLessThan(0.15); // gales are rare
    expect(strong).toBeGreaterThan(0); // but they happen
  });

  it("a rules 3 match follows it turn by turn", () => {
    const m = newMatch(44, "flats", RULES_3);
    const winds = [m.wind];
    for (let i = 0; i < 6 && m.winner === null; i++) {
      finishTurn(m, runShot(fire(m, { angle: m.turn === 0 ? 60 : 120, power: 30 })));
      winds.push(m.wind);
    }
    expect(winds).toEqual(winds.map((_, n) => windWalk(44, n)));
  });
});

describe("every weapon flies under gravity and wind", () => {
  it("none flies straight, none ignores the wind; light ones drift more", () => {
    const t = createTerrain();
    const tanks = [placeTank(ground(), 0, 100), placeTank(ground(), 1, 1100)];
    const drift: Record<string, number> = {};
    for (const w of [MORTAR, SPIKE, SCATTER, SCATTER_FRAGMENT]) {
      const path = (wind: number) => {
        const s = makeShell(tanks[0], { angle: 30, power: 60 }, { ...w, maxSpeed: w.maxSpeed || 650 });
        const vy0 = s.vy;
        for (let i = 0; i < 120; i++) flightStep(s, t, [], wind * WIND_ACCEL * w.windScale);
        return { x: s.x, vy: s.vy, vy0 };
      };
      const calm = path(0);
      expect(calm.vy - calm.vy0).toBeCloseTo(GRAVITY, 0); // one second of the same gravity for all
      drift[w.id] = path(10).x - calm.x;
      expect(drift[w.id]).toBeGreaterThan(0);
    }
    expect(drift.spike).toBeLessThan(drift.mortar);
    expect(drift.mortar).toBeLessThan(drift["scatter-fragment"]);
  });

  it("the Spike reaches far with a low, quick flight; the Mortar has to lob", () => {
    const maxRange = (w: Weapon, angle: number) => (w.maxSpeed ** 2 * Math.sin((2 * angle * Math.PI) / 180)) / GRAVITY;
    expect(maxRange(SPIKE, 15)).toBeGreaterThan(1000);
    expect(maxRange(MORTAR, 15)).toBeLessThan(700);
    expect(maxRange(MORTAR, 45)).toBeGreaterThan(1150); // still crosses the field
  });
});

describe("Spike: boring", () => {
  it("bores into the ground before bursting, further in soil than in rock, further in rock than in armour", () => {
    const depth: Record<number, number> = {};
    for (const m of [SOIL, ROCK, REINFORCED]) {
      const t = createTerrain();
      fillRect(t, 0, 300, t.w, t.h, m);
      const tanks = [placeTank(t, 0, 100), placeTank(t, 1, 1100)];
      const sim = dropped(t, tanks, SPIKE, { x: 600, y: 200, vx: 0, vy: 400 });
      depth[m] = bursts(sim)[0].y - 300;
      expect(sim.events.some((e) => e.kind === "bore")).toBe(true);
      expect(t.cells[305 * t.w + 600]).toBe(AIR); // the tunnel it left
    }
    expect(depth[SOIL]).toBeGreaterThan(depth[ROCK]);
    expect(depth[ROCK]).toBeGreaterThan(depth[REINFORCED]);
    expect(depth[REINFORCED]).toBeGreaterThan(2);
  });

  it("goes through a thin wall and flies on, slowed; strikes a tank right behind it directly", () => {
    const t = ground();
    const tanks = [placeTank(t, 0, 100), placeTank(t, 1, 850)];
    fillRect(t, 800, 300, 804, 400, REINFORCED); // 4 cells of armour
    const sim = dropped(t, tanks, SPIKE, { x: 700, y: 385, vx: 700, vy: 0 });
    expect(bursts(sim)[0].direct).toBe(1);
    expect(dealt(sim, 1)).toBeGreaterThanOrEqual(SPIKE.directDamage);
    // A thick wall stops it.
    const t2 = ground();
    const tanks2 = [placeTank(t2, 0, 100), placeTank(t2, 1, 850)];
    fillRect(t2, 790, 300, 815, 400, REINFORCED);
    const sim2 = dropped(t2, tanks2, SPIKE, { x: 700, y: 385, vx: 700, vy: 0 });
    expect(bursts(sim2)[0].direct).toBeNull();
    expect(bursts(sim2)[0].x).toBeLessThan(815);
  });

  it("measures its path on the ground as it was: the tunnel is cut afterwards", () => {
    // Boring straight down through soil: the burst depth matches the bore budget exactly (no cell is paid for twice or skipped).
    const t = createTerrain();
    fillRect(t, 0, 300, t.w, t.h, SOIL);
    const tanks = [placeTank(t, 0, 100), placeTank(t, 1, 1100)];
    const sim = dropped(t, tanks, SPIKE, { x: 600.5, y: 299.9, vx: 0, vy: 300 });
    const b = bursts(sim)[0];
    expect(b.y - 300).toBeGreaterThan(SPIKE.bore! - 2);
    expect(b.y - 300).toBeLessThan(SPIKE.bore! + 2);
  });
});

describe("Scatter: splitting", () => {
  it("splits at the top of its arc into five, every time the same way", () => {
    const run = () => {
      const t = ground(500);
      const tanks = [placeTank(t, 0, 150), placeTank(t, 1, 1100)];
      return shoot(t, tanks, { angle: 55, power: 70 }, 3, SCATTER);
    };
    const a = run();
    const split = a.events.filter((e) => e.kind === "split");
    expect(split).toHaveLength(1);
    expect(bursts(a)).toHaveLength(5);
    expect(bursts(a).map((e) => e.frag).sort()).toEqual([0, 1, 2, 3, 4]);
    // Deterministic: the same shot, the same fan.
    expect(run().events).toEqual(a.events);
    // At the top of the arc: the carrier had stopped rising there.
    const t = ground(500);
    const s = makeShell(placeTank(t, 0, 150), { angle: 55, power: 70 }, SCATTER);
    let top = { x: s.x, y: s.y };
    for (let i = 0; i < 2000 && s.vy <= 0; i++) {
      flightStep(s, t, [], 3 * WIND_ACCEL);
      top = { x: s.x, y: s.y };
    }
    const sp = split[0] as { x: number; y: number };
    expect(Math.abs(sp.x - top.x)).toBeLessThan(1e-9);
    expect(Math.abs(sp.y - top.y)).toBeLessThan(1e-9);
  });

  it("fans across its path: the middle fragment follows the shell's own course, the others land either side", () => {
    const t = ground(500);
    const tanks = [placeTank(t, 0, 150), placeTank(t, 1, 1190)];
    const sim = shoot(t, tanks, { angle: 50, power: 65 }, 0, SCATTER);
    const xs = bursts(sim)
      .sort((p, q) => (p.frag ?? 0) - (q.frag ?? 0))
      .map((e) => e.x);
    // In calm air, the middle fragment lands where an unsplit shell on the same course would.
    const t2 = ground(500);
    const plain = shoot(t2, [placeTank(t2, 0, 150), placeTank(t2, 1, 1190)], { angle: 50, power: 65 }, 0, { ...SCATTER, split: undefined });
    expect(Math.abs(xs[2] - bursts(plain)[0].x)).toBeLessThan(1);
    // The fan lands in order, one side long and the other short.
    const sorted = [...xs].sort((p, q) => p - q);
    expect(xs.join()).toBe(sorted.join() === xs.join() ? xs.join() : [...sorted].reverse().join());
    expect(sorted[4] - sorted[0]).toBeGreaterThan(60);
  });

  it("a flat shot can't stack all five on one tank", () => {
    const t = ground();
    const tanks = [placeTank(t, 0, 300), placeTank(t, 1, 850)];
    let worst = 0;
    for (let power = 80; power <= 100; power++) {
      for (const angle of [6, 8, 10, 12]) {
        const tc = { w: t.w, h: t.h, cells: t.cells.slice() };
        const k = tanks.map((x) => ({ ...x }));
        worst = Math.max(worst, dealt(shoot(tc, k, { angle, power }, 0, SCATTER), 1));
      }
    }
    expect(worst).toBeLessThan(40);
  });

  it("hitting something before the top of its arc bursts it there as one fragment", () => {
    const t = ground();
    const tanks = [placeTank(t, 0, 100), placeTank(t, 1, 1100)];
    fillRect(t, 160, 300, 170, 400, SOIL); // a wall right in front, hit while still rising
    const sim = shoot(t, tanks, { angle: 40, power: 80 }, 0, SCATTER);
    expect(sim.events.some((e) => e.kind === "split")).toBe(false);
    expect(bursts(sim)).toHaveLength(1);
    expect((sim.events.find((e) => e.kind === "explode") as { radius: number }).radius).toBe(SCATTER_FRAGMENT.crater);
  });

  it("every fragment, blast and fall is finished before the shot is", () => {
    const t = ground();
    const tanks = [placeTank(t, 0, 300), placeTank(t, 1, 850)];
    const sim = shoot(t, tanks, { angle: 45, power: 72 }, 0, SCATTER);
    expect(sim.phase).toBe("done");
    expect(sim.shells).toHaveLength(0);
    expect(tanks.every((k) => !k.falling)).toBe(true);
    expect(bursts(sim).length + sim.events.filter((e) => e.kind === "leave").length).toBe(5);
  });
});

describe("balance guards", () => {
  it("an unprotected tank takes 3-4 direct hits from any basic weapon (before falls)", () => {
    for (const w of BASIC_WEAPONS) {
      const hit = w.split ? w.split.fragment.directDamage * 3 : w.directDamage; // a good Scatter shot lands about three fragments
      const hits = Math.ceil(100 / hit);
      expect(hits, w.id).toBeGreaterThanOrEqual(3);
      expect(hits, w.id).toBeLessThanOrEqual(4);
    }
  });

  it("no basic shot can deal more than 60 at once, even with every fragment on target", () => {
    for (const w of BASIC_WEAPONS) {
      const all = w.split ? w.split.count * Math.max(w.split.fragment.directDamage, w.split.fragment.damage) : Math.max(w.directDamage, w.damage);
      expect(all, w.id).toBeLessThanOrEqual(60);
    }
  });

  it("the Spike digs deepest in rock and armour, the Mortar moves the most soil, Scatter digs shallowest", () => {
    const dig = (w: Weapon, m: number) => {
      const t = createTerrain();
      fillRect(t, 0, 300, t.w, t.h, m);
      const tanks = [placeTank(t, 0, 100), placeTank(t, 1, 1100)];
      const before = t.cells.slice();
      dropped(t, tanks, w, w.split ? { x: 600, y: 100, vx: 0, vy: -1 } : { x: 600, y: 200, vx: 0, vy: 250 });
      let removed = 0;
      for (let i = 0; i < before.length; i++) if (before[i] && !t.cells[i]) removed++;
      let deepest = 0;
      for (let x = 540; x < 660; x++) deepest = Math.max(deepest, surfaceY(t, x) - 300);
      return { removed, deepest };
    };
    for (const m of [ROCK, REINFORCED]) {
      expect(dig(SPIKE, m).deepest).toBeGreaterThan(dig(MORTAR, m).deepest);
      expect(dig(SPIKE, m).deepest).toBeGreaterThan(dig(SCATTER, m).deepest);
    }
    expect(dig(MORTAR, SOIL).removed).toBeGreaterThan(dig(SCATTER, SOIL).removed);
    expect(dig(SCATTER, SOIL).removed).toBeGreaterThan(dig(SPIKE, SOIL).removed);
    expect(dig(SCATTER, SOIL).deepest).toBeLessThan(dig(MORTAR, SOIL).deepest);
  });
});

describe("rules 3 matches", () => {
  it("each player keeps a weapon; shots log it and replay exactly", () => {
    const live: Match = newMatch(808, "cliffs", RULES_3);
    expect(live.weapons).toEqual(["mortar", "mortar"]);
    const plan: [string, number, number][] = [
      ["spike", 30, 70],
      ["scatter", 130, 75],
      ["mortar", 50, 80],
      ["spike", 150, 60],
      ["scatter", 45, 85],
      ["mortar", 128, 78],
    ];
    for (const [w, angle, power] of plan) {
      if (live.winner !== null) break;
      finishTurn(live, runShot(fire(live, { angle, power }, w)));
    }
    const saved = JSON.parse(JSON.stringify(saveOf(live)));
    expect(saved.version).toBe(2);
    expect(saved.rules).toBe(3);
    expect(saved.log.map((e: { weapon: string }) => e.weapon)).toEqual(plan.slice(0, saved.log.length).map((p) => p[0]));
    expect(isSavedMatch(saved)).toBe(true);
    const back = restore(saved);
    let same = true;
    for (let i = 0; i < live.terrain.cells.length && same; i++) same = back.terrain.cells[i] === live.terrain.cells[i];
    expect(same).toBe(true);
    expect(back.tanks).toEqual(live.tanks);
    expect([back.wind, back.turn, back.turnNumber, back.weapons]).toEqual([live.wind, live.turn, live.turnNumber, live.weapons]);
    expect(back.lastShots).toEqual(live.lastShots);
  });

  it("the last shot notes its weapon, the wind it flew in and where each part burst", () => {
    const m = newMatch(5, "flats", RULES_3);
    const wind = m.wind;
    finishTurn(m, runShot(fire(m, { angle: 50, power: 70 }, "scatter")));
    const last = m.lastShots[0]!;
    expect(last.weapon).toBe("scatter");
    expect(last.wind).toBe(wind);
    expect(last.split).toBeDefined();
    expect(last.bursts!.length).toBeGreaterThanOrEqual(1);
  });

  it("rejects weapons the rules don't have; older rules keep their logs unchanged", () => {
    expect(isSavedMatch({ version: 2, rules: 3, seed: 1, choice: "random", log: [{ kind: "shot", angle: 45, power: 50, weapon: "nuke" }] })).toBe(false);
    expect(isSavedMatch({ version: 2, rules: 2, seed: 1, choice: "random", log: [{ kind: "shot", angle: 45, power: 50, weapon: "spike" }] })).toBe(false);
    expect(isSavedMatch({ version: 2, rules: 3, seed: 1, choice: "random", log: [{ kind: "shot", angle: 45, power: 50, weapon: "spike" }] })).toBe(true);
    const old = newMatch(3, "flats", RULES_2);
    fire(old, { angle: 45, power: 50 }, "spike");
    expect(old.log[0]).toEqual({ kind: "shot", angle: 45, power: 50 });
    expect(weaponIn(RULES_2, "spike")).toBeUndefined();
  });

  it("outcrops: rock near the surface, mirrored, clear of the spawns, without changing the ground's shape", () => {
    for (const p of PRESETS) {
      const plain = generateBattlefield(21, p, undefined, undefined, { rock: true });
      const rich = generateBattlefield(21, p, undefined, undefined, { rock: true, outcrops: true });
      let near = 0;
      for (let x = 0; x < plain.terrain.w; x++) {
        const top = surfaceY(rich.terrain, x);
        if (top !== surfaceY(plain.terrain, x)) throw new Error(`${p}: shape changed at ${x}`);
        for (let y = top; y < top + 10 && y < rich.terrain.h; y++) if (rich.terrain.cells[y * rich.terrain.w + x] === ROCK) near++;
      }
      expect(near, p).toBeGreaterThan(0);
      for (const s of rich.spawns) {
        const top = surfaceY(rich.terrain, s);
        for (let x = s - 20; x <= s + 20; x++) for (let y = top; y < top + 25; y++) expect(rich.terrain.cells[y * rich.terrain.w + x], `${p} spawn ${s}`).not.toBe(ROCK);
      }
    }
  });
});
