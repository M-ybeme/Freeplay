import { describe, expect, it } from "vitest";
import {
  AIR,
  DIRT,
  MAX_SPAWN_RISE,
  PRESETS,
  SPAWN_HALF,
  WORLD_H,
  WORLD_W,
  addCircle,
  carveCapsule,
  carveCircle,
  cloneTerrain,
  createTerrain,
  firstHit,
  generateBattlefield,
  isSolid,
  surfaceY,
  type Terrain,
} from "./terrain";

/** FNV-1a over the cells: a cheap fingerprint for comparing whole maps. */
function fingerprint(t: Terrain): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < t.cells.length; i++) h = Math.imul(h ^ t.cells[i], 0x01000193);
  return h >>> 0;
}

function surfaces(t: Terrain): number[] {
  return Array.from({ length: t.w }, (_, x) => surfaceY(t, x));
}

/** Indices of every cell that differs between two maps. */
function diff(a: Terrain, b: Terrain): number[] {
  const out: number[] = [];
  for (let i = 0; i < a.cells.length; i++) if (a.cells[i] !== b.cells[i]) out.push(i);
  return out;
}

/** A flat test field: ground from row `top` down. */
function flat(top = 300): Terrain {
  const t = createTerrain();
  t.cells.fill(DIRT, top * t.w);
  return t;
}

describe("generation", () => {
  it("rebuilds the same battlefield from the same seed", () => {
    for (const preset of [...PRESETS, "random" as const]) {
      const a = generateBattlefield(1234, preset);
      const b = generateBattlefield(1234, preset);
      expect(fingerprint(a.terrain)).toBe(fingerprint(b.terrain));
      expect(a.spawns).toEqual(b.spawns);
      expect(a.preset).toBe(b.preset);
    }
  });

  it("makes a different battlefield from a different seed", () => {
    for (const preset of PRESETS) {
      expect(fingerprint(generateBattlefield(1, preset).terrain)).not.toBe(fingerprint(generateBattlefield(2, preset).terrain));
    }
  });

  it("picks every preset when asked for a random one", () => {
    const seen = new Set(Array.from({ length: 200 }, (_, s) => generateBattlefield(s).preset));
    expect([...seen].sort()).toEqual([...PRESETS].sort());
  });

  it("always leaves sky above the ground and ground above the floor", () => {
    for (const preset of PRESETS) {
      for (let seed = 0; seed < 40; seed++) {
        const ys = surfaces(generateBattlefield(seed, preset).terrain);
        expect(Math.min(...ys)).toBeGreaterThanOrEqual(Math.floor(WORLD_H * 0.22) - 1);
        expect(Math.max(...ys)).toBeLessThan(WORLD_H);
      }
    }
  });

  it("gives each preset its own character", () => {
    const stats = (preset: (typeof PRESETS)[number]) => {
      let relief = 0;
      let jag = 0;
      let cliffs = 0;
      let dip = 0;
      let overhangs = 0;
      const n = 30;
      for (let seed = 0; seed < n; seed++) {
        const t = generateBattlefield(seed, preset).terrain;
        const ys = surfaces(t);
        relief += Math.max(...ys) - Math.min(...ys);
        for (let x = 1; x < ys.length; x++) {
          jag += Math.abs(ys[x] - ys[x - 1]);
          if (Math.abs(ys[x] - ys[x - 1]) >= 30) cliffs++;
        }
        const mid = ys.slice(400, 800);
        dip += Math.max(...mid) - (ys[150] + ys[1050]) / 2;
        // An overhang: air under ground in some column.
        for (let x = 0; x < t.w; x += 3) {
          for (let y = surfaceY(t, x); y < t.h; y++) {
            if (!isSolid(t, x, y)) {
              overhangs++;
              break;
            }
          }
        }
      }
      return { relief: relief / n, jag: jag / n, cliffs: cliffs / n, dip: dip / n, overhangs: overhangs / n };
    };
    const s = Object.fromEntries(PRESETS.map((p) => [p, stats(p)])) as Record<(typeof PRESETS)[number], ReturnType<typeof stats>>;
    // Flats is the flattest by far; mountains has the most height range.
    for (const p of PRESETS) if (p !== "flats") expect(s.flats.relief).toBeLessThan(s[p].relief / 2);
    for (const p of PRESETS) if (p !== "mountains" && p !== "valley") expect(s.mountains.relief).toBeGreaterThan(s[p].relief);
    // Cliffs has sheer faces and overhangs; nothing else does much.
    expect(s.cliffs.cliffs).toBeGreaterThan(3);
    expect(s.cliffs.overhangs).toBeGreaterThan(5);
    for (const p of ["rolling", "flats", "valley"] as const) expect(s[p].cliffs).toBeLessThan(0.5);
    // Valley is low in the middle, high at the sides.
    expect(s.valley.dip).toBeGreaterThan(120);
    // Badlands is the most broken ground (cliff steps aside).
    for (const p of ["rolling", "flats", "mountains", "valley"] as const) expect(s.badlands.jag).toBeGreaterThan(s[p].jag);
  });
});

describe("spawns", () => {
  const fields = [
    ...Array.from({ length: 1000 }, (_, seed) => generateBattlefield(seed)),
    ...PRESETS.flatMap((p) => Array.from({ length: 50 }, (_, seed) => generateBattlefield(5000 + seed, p))),
  ];

  it("puts the players 40-86% of the field apart, one each side", () => {
    for (const b of fields) {
      const [l, r] = b.spawns;
      expect(l).toBeLessThan(WORLD_W / 2);
      expect(r).toBeGreaterThan(WORLD_W / 2);
      expect(r - l).toBeGreaterThanOrEqual(WORLD_W * 0.4 - 2);
      expect(r - l).toBeLessThanOrEqual(WORLD_W * 0.86 + 2);
    }
  });

  it("never starts one player far above the other", () => {
    for (const b of fields) {
      const rise = Math.abs(surfaceY(b.terrain, b.spawns[0]) - surfaceY(b.terrain, b.spawns[1]));
      expect(rise).toBeLessThanOrEqual(MAX_SPAWN_RISE * WORLD_H);
    }
  });

  it("levels a flat pad under each spawn with open sky above", () => {
    for (const b of fields) {
      for (const x of b.spawns) {
        const y = surfaceY(b.terrain, x);
        for (let dx = -SPAWN_HALF; dx < SPAWN_HALF; dx++) {
          expect(surfaceY(b.terrain, x + dx)).toBe(y);
          // Solid for a good depth: not a thin ledge over a cave.
          expect(surfaceY(b.terrain, x + dx, y)).toBe(y);
          expect(isSolid(b.terrain, x + dx, y + 20)).toBe(true);
        }
      }
    }
  });

  it("doesn't force anything between the players: some maps are open", () => {
    // On a flat map the ground between the spawns is barely higher than either.
    const open = PRESETS.length && Array.from({ length: 50 }, (_, s) => generateBattlefield(s, "flats")).filter((b) => {
      const ys = surfaces(b.terrain).slice(b.spawns[0], b.spawns[1]);
      return Math.min(...ys) > Math.min(surfaceY(b.terrain, b.spawns[0]), surfaceY(b.terrain, b.spawns[1])) - 20;
    });
    expect(open.length).toBeGreaterThan(25);
  });
});

describe("destruction keeps its shape", () => {
  it("carves exactly a disc and touches nothing else", () => {
    const before = flat(300);
    const after = cloneTerrain(before);
    const rect = carveCircle(after, 600, 300, 30)!;
    const changed = diff(before, after);
    // Half the disc is underground; its area is about half of pi r².
    expect(changed.length).toBeGreaterThan(Math.PI * 900 * 0.5 * 0.95);
    expect(changed.length).toBeLessThan(Math.PI * 900 * 0.5 * 1.05);
    for (const i of changed) {
      const x = i % WORLD_W;
      const y = Math.floor(i / WORLD_W);
      expect(Math.hypot(x + 0.5 - 600, y + 0.5 - 300)).toBeLessThanOrEqual(30);
      expect(after.cells[i]).toBe(AIR);
      expect(x >= rect.x0 && x < rect.x1 && y >= rect.y0 && y < rect.y1).toBe(true);
    }
  });

  it("reports nothing changed for a blast in open air", () => {
    expect(carveCircle(flat(300), 600, 100, 30)).toBeNull();
  });

  it("keeps an undercut crater's overhang in place", () => {
    const t = flat(300);
    carveCircle(t, 600, 340, 30);
    // The disc reaches up to row 310, so the roof from row 300 to 309 is unsupported but stays.
    for (let y = 300; y < 310; y++) expect(isSolid(t, 600, y)).toBe(true);
    expect(isSolid(t, 600, 320)).toBe(false);
  });

  it("cuts a tunnel that keeps its roof and floor", () => {
    const t = flat(200);
    const before = cloneTerrain(t);
    carveCapsule(t, 400, 300, 800, 330, 8);
    // Inside the bore is open the whole way.
    expect(firstHit(t, 400, 300, 800, 330)).toBeNull();
    // Roof and floor intact at the middle.
    expect(isSolid(t, 600, 315 - 12)).toBe(true);
    expect(isSolid(t, 600, 315 + 12)).toBe(true);
    // The surface above is untouched.
    for (let x = 380; x < 820; x++) expect(surfaceY(t, x)).toBe(200);
    for (const i of diff(before, t)) {
      const x = i % WORLD_W;
      const y = Math.floor(i / WORLD_W);
      expect(y).toBeGreaterThanOrEqual(300 - 9);
      expect(y).toBeLessThanOrEqual(330 + 9);
      expect(x).toBeGreaterThanOrEqual(400 - 9);
      expect(x).toBeLessThanOrEqual(800 + 9);
    }
  });

  it("adds ground only where there was air", () => {
    const t = flat(300);
    carveCircle(t, 600, 300, 20);
    const rect = addCircle(t, 600, 290, 25)!;
    expect(rect).not.toBeNull();
    expect(isSolid(t, 600, 270)).toBe(true);
    expect(isSolid(t, 600, 300)).toBe(true);
    // A blob entirely inside existing ground changes nothing.
    expect(addCircle(t, 600, 500, 20)).toBeNull();
  });

  it("clips at the field's edges", () => {
    const t = flat(300);
    expect(carveCircle(t, 0, 590, 40)).not.toBeNull();
    expect(isSolid(t, 0, 590)).toBe(false);
    expect(carveCircle(t, -500, 300, 40)).toBeNull();
  });
});

describe("collision geometry", () => {
  it("can't pass through a wall one cell thick, however far it moves in a step", () => {
    const t = createTerrain();
    for (let y = 0; y < WORLD_H; y++) t.cells[y * WORLD_W + 600] = DIRT;
    const hit = firstHit(t, 100, 100, 1100, 120)!;
    expect(Math.floor(hit.x)).toBe(600);
  });

  it("treats the sides and the sky as open and the bottom as bedrock", () => {
    const t = createTerrain();
    expect(firstHit(t, 10, 100, -50, 100)).toBeNull();
    expect(firstHit(t, 600, 10, 600, -200)).toBeNull();
    const floor = firstHit(t, 600, 590, 600, 700)!;
    expect(floor.y).toBeGreaterThanOrEqual(WORLD_H);
    expect(floor.y).toBeLessThan(WORLD_H + 1);
  });

  it("hits the near side of a slope, not a point inside it", () => {
    const t = flat(300);
    const hit = firstHit(t, 600, 0, 600, 599)!;
    expect(hit.y).toBeGreaterThanOrEqual(300);
    expect(hit.y).toBeLessThan(300.6);
  });
});

describe("speed", () => {
  it("generates a battlefield and carves craters quickly", () => {
    // Best of three (Phase 8a): a busy machine (the full suite runs 15 workers) slows one pass, not all three.
    let gen = Infinity;
    let carve = Infinity;
    for (let pass = 0; pass < 3; pass++) {
      const t0 = performance.now();
      for (let s = 0; s < 30; s++) generateBattlefield(s);
      gen = Math.min(gen, (performance.now() - t0) / 30);
      const t = generateBattlefield(7).terrain;
      const t1 = performance.now();
      for (let i = 0; i < 200; i++) carveCircle(t, 100 + i * 5, 350, 55);
      carve = Math.min(carve, (performance.now() - t1) / 200);
    }
    // Generous ceilings for slow CI machines; typical numbers are far lower.
    expect(gen).toBeLessThan(60);
    expect(carve).toBeLessThan(3);
  });
});
