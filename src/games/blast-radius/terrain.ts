import { deriveSeed, makeRng, range, type Rng } from "./rng";

/*
 * The battlefield is a grid of cells, one byte each: 0 is open air, any
 * other value is a solid material. A grid rather than a height per column
 * so craters can undercut, tunnels can run under hills and overhangs stay
 * up. Nothing here settles or collapses on its own: a hole keeps exactly
 * the shape it was cut in. Only tanks fall (see tanks.ts).
 *
 * Coordinates are in cells with y pointing down, like the screen. Above
 * the top edge is open sky, the left and right edges are open (things
 * can leave the field) and below the bottom row is bedrock.
 */

export const WORLD_W = 1200;
export const WORLD_H = 600;

/** Materials. Only dirt for now; weapons that add terrain can bring others. */
export const AIR = 0;
export const DIRT = 1;

export interface Terrain {
  readonly w: number;
  readonly h: number;
  readonly cells: Uint8Array;
}

/** A changed area, in cells: x0/y0 inclusive, x1/y1 exclusive. */
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function createTerrain(w = WORLD_W, h = WORLD_H): Terrain {
  return { w, h, cells: new Uint8Array(w * h) };
}

export function cloneTerrain(t: Terrain): Terrain {
  return { w: t.w, h: t.h, cells: t.cells.slice() };
}

export function cellAt(t: Terrain, x: number, y: number): number {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  if (cy >= t.h) return DIRT; // bedrock
  if (cx < 0 || cx >= t.w || cy < 0) return AIR;
  return t.cells[cy * t.w + cx];
}

export function isSolid(t: Terrain, x: number, y: number): boolean {
  return cellAt(t, x, y) !== AIR;
}

/** First solid row at or below `fromY` in a column (the bedrock row `h` if none). */
export function surfaceY(t: Terrain, x: number, fromY = 0): number {
  const cx = Math.floor(x);
  if (cx < 0 || cx >= t.w) return t.h;
  for (let y = Math.max(0, Math.floor(fromY)); y < t.h; y++) {
    if (t.cells[y * t.w + cx] !== AIR) return y;
  }
  return t.h;
}

export function unionRect(a: Rect | null, b: Rect | null): Rect | null {
  if (!a) return b;
  if (!b) return a;
  return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
}

function clipRect(t: Terrain, x0: number, y0: number, x1: number, y1: number): Rect | null {
  const r = { x0: Math.max(0, Math.floor(x0)), y0: Math.max(0, Math.floor(y0)), x1: Math.min(t.w, Math.ceil(x1)), y1: Math.min(t.h, Math.ceil(y1)) };
  return r.x0 < r.x1 && r.y0 < r.y1 ? r : null;
}

/**
 * Writes `material` into every cell whose centre lies inside the ellipse.
 * With `onlyAir`, existing ground is left alone (for adding dirt).
 * Returns the area that changed, or null if nothing did.
 */
export function paintEllipse(t: Terrain, cx: number, cy: number, rx: number, ry: number, material: number, onlyAir = false): Rect | null {
  const box = clipRect(t, cx - rx, cy - ry, cx + rx + 1, cy + ry + 1);
  if (!box || rx <= 0 || ry <= 0) return null;
  let changed: Rect | null = null;
  for (let y = box.y0; y < box.y1; y++) {
    const dy = (y + 0.5 - cy) / ry;
    if (dy * dy > 1) continue;
    const half = rx * Math.sqrt(1 - dy * dy);
    const xa = Math.max(box.x0, Math.ceil(cx - half - 0.5));
    const xb = Math.min(box.x1 - 1, Math.floor(cx + half - 0.5));
    const row = y * t.w;
    for (let x = xa; x <= xb; x++) {
      const i = row + x;
      if (t.cells[i] === material || (onlyAir && t.cells[i] !== AIR)) continue;
      t.cells[i] = material;
      changed = changed ? { x0: Math.min(changed.x0, x), y0: changed.y0, x1: Math.max(changed.x1, x + 1), y1: y + 1 } : { x0: x, y0: y, x1: x + 1, y1: y + 1 };
    }
  }
  return changed;
}

/** A round crater. */
export function carveCircle(t: Terrain, cx: number, cy: number, r: number): Rect | null {
  return paintEllipse(t, cx, cy, r, r, AIR);
}

/** A round lump of new ground; existing ground is untouched. */
export function addCircle(t: Terrain, cx: number, cy: number, r: number, material = DIRT): Rect | null {
  return paintEllipse(t, cx, cy, r, r, material, true);
}

/** A tunnel: every cell within `r` of the segment from (x0, y0) to (x1, y1). */
export function carveCapsule(t: Terrain, x0: number, y0: number, x1: number, y1: number, r: number): Rect | null {
  const box = clipRect(t, Math.min(x0, x1) - r, Math.min(y0, y1) - r, Math.max(x0, x1) + r + 1, Math.max(y0, y1) + r + 1);
  if (!box) return null;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy;
  let changed: Rect | null = null;
  for (let y = box.y0; y < box.y1; y++) {
    const row = y * t.w;
    for (let x = box.x0; x < box.x1; x++) {
      const i = row + x;
      if (t.cells[i] === AIR) continue;
      const px = x + 0.5 - x0;
      const py = y + 0.5 - y0;
      const k = len2 === 0 ? 0 : Math.min(1, Math.max(0, (px * dx + py * dy) / len2));
      const ex = px - k * dx;
      const ey = py - k * dy;
      if (ex * ex + ey * ey > r * r) continue;
      t.cells[i] = AIR;
      changed = unionRect(changed, { x0: x, y0: y, x1: x + 1, y1: y + 1 });
    }
  }
  return changed;
}

export interface Hit {
  x: number;
  y: number;
  /** How far along the segment, 0 to 1. */
  t: number;
}

/**
 * The first solid point on a segment, sampled every half cell so nothing
 * moving between two points can pass through a wall one cell thick.
 * Projectiles will test each step's movement with this.
 */
export function firstHit(t: Terrain, x0: number, y0: number, x1: number, y1: number): Hit | null {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const n = Math.max(1, Math.ceil(len * 2));
  for (let i = 0; i <= n; i++) {
    const k = i / n;
    const x = x0 + (x1 - x0) * k;
    const y = y0 + (y1 - y0) * k;
    if (isSolid(t, x, y)) return { x, y, t: k };
  }
  return null;
}

/* ---------- Generation ---------- */

export const PRESETS = ["rolling", "flats", "mountains", "valley", "cliffs", "badlands"] as const;
export type Preset = (typeof PRESETS)[number];

export const PRESET_INFO: Record<Preset, { name: string; blurb: string }> = {
  rolling: { name: "Rolling", blurb: "Gentle hills" },
  flats: { name: "Flats", blurb: "Open ground, nowhere to hide" },
  mountains: { name: "Mountains", blurb: "Tall peaks between you" },
  valley: { name: "Valley", blurb: "High ground either side of a deep valley" },
  cliffs: { name: "Cliffs", blurb: "Terraces, sheer drops and overhangs" },
  badlands: { name: "Badlands", blurb: "Broken, jagged ground" },
};

/** Smooth 1-D value noise in [-1, 1] with features about `wavelength` cells apart. */
function noise(rng: Rng, wavelength: number, w = WORLD_W): (x: number) => number {
  const n = Math.ceil(w / wavelength) + 3;
  const values = Array.from({ length: n }, () => rng() * 2 - 1);
  const offset = rng() * wavelength;
  return (x) => {
    const p = (x + offset) / wavelength;
    const i = Math.floor(p);
    const s = (1 - Math.cos((p - i) * Math.PI)) / 2;
    return values[i] + (values[i + 1] - values[i]) * s;
  };
}

/** Ground can't rise above this share of the height, so there's always sky to lob through. */
const MAX_ELEVATION = 0.78;
const MIN_ELEVATION = 0.08;

/** Elevation (0 = bottom, 1 = top) of the ground across the field for one preset. */
function elevation(preset: Preset, rng: Rng, w: number): (x: number) => number {
  switch (preset) {
    case "flats": {
      const a = noise(rng, 260, w);
      const b = noise(rng, 70, w);
      const base = range(rng, 0.24, 0.34);
      return (x) => base + 0.025 * a(x) + 0.01 * b(x);
    }
    case "rolling": {
      const a = noise(rng, 380, w);
      const b = noise(rng, 130, w);
      const c = noise(rng, 40, w);
      return (x) => 0.36 + 0.13 * a(x) + 0.05 * b(x) + 0.012 * c(x);
    }
    case "mountains": {
      const ridge = noise(rng, 300, w);
      const b = noise(rng, 110, w);
      const c = noise(rng, 30, w);
      return (x) => 0.2 + 0.4 * Math.pow(1 - Math.abs(ridge(x)), 1.6) + 0.08 * b(x) + 0.015 * c(x);
    }
    case "valley": {
      const centre = range(rng, 0.4, 0.6) * w;
      const width = range(rng, 0.13, 0.22) * w;
      const depth = range(rng, 0.32, 0.44);
      const a = noise(rng, 200, w);
      const b = noise(rng, 45, w);
      return (x) => 0.62 - depth * Math.exp(-(((x - centre) / width) ** 2)) + 0.06 * a(x) + 0.015 * b(x);
    }
    case "cliffs": {
      const a = noise(rng, 320, w);
      const a2 = noise(rng, 140, w);
      const b = noise(rng, 60, w);
      const c = noise(rng, 25, w);
      const step = range(rng, 0.07, 0.1);
      return (x) => {
        const base = 0.36 + 0.26 * a(x) + 0.09 * a2(x);
        return Math.floor(base / step) * step + 0.012 * b(x) + 0.005 * c(x) + 0.04;
      };
    }
    case "badlands": {
      const a = noise(rng, 160, w);
      const b = noise(rng, 55, w);
      const c = noise(rng, 22, w);
      return (x) => 0.34 + 0.09 * a(x) + 0.07 * b(x) + 0.035 * c(x);
    }
  }
}

/** Overhangs: hollow out the foot of a few tall cliff faces. */
function undercutCliffs(t: Terrain, rng: Rng): void {
  const faces: { x: number; dir: -1 | 1; low: number; high: number }[] = [];
  for (let x = 40; x < t.w - 40; x++) {
    const a = surfaceY(t, x - 1);
    const b = surfaceY(t, x);
    if (Math.abs(a - b) >= 30) faces.push(a > b ? { x, dir: 1, low: a, high: b } : { x: x - 1, dir: -1, low: b, high: a });
  }
  const count = Math.min(faces.length, 1 + Math.floor(rng() * 2));
  for (let i = 0; i < count; i++) {
    const f = faces.splice(Math.floor(rng() * faces.length), 1)[0];
    const drop = f.low - f.high;
    const ry = Math.min(22, (drop - 10) * 0.5);
    if (ry < 8) continue;
    const rx = range(rng, 24, 40);
    // Centred inside the high side, at the foot of the face, leaving a roof.
    paintEllipse(t, f.x + f.dir * rx * 0.55, f.low - ry * 0.8, rx, ry, AIR);
  }
}

/* ---------- Spawns ---------- */

/** Half the tank's width, in cells; tanks.ts owns the full shape. */
export const SPAWN_HALF = 14;
/** The flat pad levelled under each spawn reaches this far either side of the tank's centre. */
const PAD = SPAWN_HALF + 4;
const BLEND = 10;
/** Spawn zones as shares of the width, so tanks start 40-86% of the field apart. */
const LEFT_ZONE: [number, number] = [0.07, 0.3];
/** Spawns this much higher than the other are rejected (as a share of the height). */
export const MAX_SPAWN_RISE = 0.3;
const MAX_ATTEMPTS = 12;

/**
 * True if this column's ground is one solid run for a good depth below its
 * surface: a tank there has open sky above and isn't perched on an overhang.
 */
function columnOpenSky(t: Terrain, x: number): boolean {
  const top = surfaceY(t, x);
  for (let y = top; y < Math.min(t.h, top + 40); y++) if (!isSolid(t, x, y)) return false;
  return true;
}

/** The flattest open spot in a zone, with a little randomness so maps differ. */
function chooseSpawn(t: Terrain, rng: Rng, zone: [number, number]): number {
  let best = Math.round((zone[0] + zone[1]) * 0.5 * t.w);
  let bestScore = Infinity;
  for (let x = Math.round(zone[0] * t.w); x <= Math.round(zone[1] * t.w); x += 2) {
    let lo = Infinity;
    let hi = -Infinity;
    let blocked = false;
    for (let dx = -PAD; dx <= PAD; dx++) {
      if (!columnOpenSky(t, x + dx)) blocked = true;
      const y = surfaceY(t, x + dx);
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
    const score = (blocked ? 1000 : 0) + (hi - lo) + rng() * 4;
    if (score < bestScore) {
      bestScore = score;
      best = x;
    }
  }
  return best;
}

/** Levels the ground under a spawn to a flat pad, blended into its surroundings. Returns the pad's surface row. */
function levelPad(t: Terrain, x: number): number {
  const ys: number[] = [];
  for (let dx = -PAD; dx <= PAD; dx++) ys.push(surfaceY(t, x + dx));
  ys.sort((a, b) => a - b);
  const target = ys[Math.floor(ys.length / 2)];
  for (let dx = -PAD - BLEND; dx <= PAD + BLEND; dx++) {
    const cx = x + dx;
    if (cx < 0 || cx >= t.w) continue;
    const old = surfaceY(t, cx);
    const k = Math.abs(dx) <= PAD ? 1 : 1 - (Math.abs(dx) - PAD) / (BLEND + 1);
    const y = Math.round(old + (target - old) * k);
    for (let r = Math.min(old, y); r < Math.max(old, y); r++) t.cells[r * t.w + cx] = y < old ? DIRT : AIR;
  }
  return target;
}

export interface Battlefield {
  seed: number;
  preset: Preset;
  terrain: Terrain;
  /** Centre column of each player's spawn (left, right). */
  spawns: [number, number];
  /** Which try produced it (0 = first); kept for debugging. */
  attempt: number;
}

function build(seed: number, preset: Preset, w: number, h: number): Battlefield {
  const rng = makeRng(seed);
  const t = createTerrain(w, h);
  const e = elevation(preset, rng, w);
  for (let x = 0; x < w; x++) {
    const top = Math.round(h * (1 - Math.min(MAX_ELEVATION, Math.max(MIN_ELEVATION, e(x)))));
    for (let y = top; y < h; y++) t.cells[y * w + x] = DIRT;
  }
  if (preset === "cliffs") undercutCliffs(t, rng);
  const left = chooseSpawn(t, rng, LEFT_ZONE);
  const right = chooseSpawn(t, rng, [1 - LEFT_ZONE[1], 1 - LEFT_ZONE[0]]);
  levelPad(t, left);
  levelPad(t, right);
  return { seed, preset, terrain: t, spawns: [left, right], attempt: 0 };
}

function spawnRise(b: Battlefield): number {
  return Math.abs(surfaceY(b.terrain, b.spawns[0]) - surfaceY(b.terrain, b.spawns[1])) / b.terrain.h;
}

/**
 * A battlefield from a seed. "random" picks the preset from the seed too.
 * If one player would start far higher than the other, the map is rebuilt
 * from a derived seed (still reproducible); after a dozen tries the most
 * even one is used. Nothing else is required: open, flat maps are fine.
 */
export function generateBattlefield(seed: number, preset: Preset | "random" = "random", w = WORLD_W, h = WORLD_H): Battlefield {
  const chosen = preset === "random" ? PRESETS[Math.floor(makeRng(deriveSeed(seed, 99))() * PRESETS.length)] : preset;
  let best: Battlefield | null = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const b = build(attempt === 0 ? seed : deriveSeed(seed, attempt), chosen, w, h);
    b.seed = seed;
    b.attempt = attempt;
    if (spawnRise(b) <= MAX_SPAWN_RISE) return b;
    if (!best || spawnRise(b) < spawnRise(best)) best = b;
  }
  return best!;
}
