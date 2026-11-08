import { deriveSeed, makeRng, range, type Rng } from "./rng";
import type { PlayerId } from "./tanks";
import { AIR, ROCK, SOIL, surfaceY, type Battlefield, type Terrain } from "./terrain";

/*
 * Gems (rules 4+). The ground holds a fixed set of gems, each a single
 * point with a fixed value, grouped in deposits. A gem is collected when a
 * blast (or a boring Spike) removes the cell it sits in, by whoever fired
 * that shot; it's then gone for good. A gem is revealed when open air
 * comes within EXPOSE cells of it: some start that close to the surface
 * and are visible from the first turn, the rest are hidden until digging
 * gets near. A blast that stops short of a gem can uncover it without
 * collecting it, leaving it for either player to take on a later turn.
 *
 * What a shot is worth in gems is the sum of the gems it removes, never
 * the amount of ground: the values are set when the map is made and add
 * up to the same total on every map. Nothing here makes one weapon better
 * at it; how much each weapon collects follows from how its crater is
 * shaped (see weapons.ts):
 *
 * - shard fields: lone 1-gem shards a few cells down, spread out along
 *   the surface, about a Scatter fan wide;
 * - pockets: a tight cluster of 2-gem nodes in soil, deeper than a small
 *   crater reaches, the size of a Mortar crater;
 * - veins: a line of 3-gem nodes set in rock, deep down: what the Spike
 *   bores towards;
 * - one geode in the middle of the field, contested: a column of 3-gem
 *   nodes, the top one showing, the rest going down into rock.
 *
 * Each side gets the same deposits, mirrored across the middle of the
 * field (the same layout and depth below the local surface), from the
 * map's own random stream. Gems are kept well clear of both spawns,
 * except on the rare map too cramped for it, where they go as far from
 * them as the half allows.
 */

/** A gem shows once open air is within this many cells of it. */
export const EXPOSE = 5;
/** No deposit within this many columns of either spawn. */
const SPAWN_CLEAR = 50;
/** Buried deposits start at least this far from open air. */
const BURIED = EXPOSE + 3;
/** Gems are at least this far apart. */
const MIN_GAP = 7;

export type GemKind = "shard" | "pocket" | "vein" | "geode";

export interface Gem {
  id: number;
  /** Which deposit it belongs to (deposits are numbered from 0). */
  deposit: number;
  kind: GemKind;
  /** The cell it sits in. */
  x: number;
  y: number;
  value: number;
  /** The half of the field its deposit was made for, or null for the contested geode. */
  side: PlayerId | null;
  /** Seen by the players (never un-seen, even if the ground is built over it again). */
  revealed: boolean;
  /** Who collected it; "lost" if its ground went some other way than a shot blasting it (crumbling unsupported, or the development tools). */
  taken: PlayerId | "lost" | null;
}

/** Value of each kind of deposit, per gem and in total. Every map has the same. */
export const DEPOSITS = {
  shard: { gems: 5, value: 1 },
  pocket: { gems: 5, value: 2 },
  vein: { gems: 4, value: 3 },
  geode: { gems: 4, value: 3 },
} as const;
/** Deposits per side (the geode is one, in the middle). */
const PER_SIDE: readonly GemKind[] = ["shard", "shard", "pocket", "vein"];

/** The total value of every gem on a map (rules 4): 2 x (5 + 5 + 10 + 12) + 12 = 76. */
export const GEM_TOTAL = 2 * PER_SIDE.reduce((s, k) => s + DEPOSITS[k].gems * DEPOSITS[k].value, 0) + DEPOSITS.geode.gems * DEPOSITS.geode.value;

/** Offsets of a deposit's gems from its anchor, and where the anchor is (cells below the local surface). */
interface Layout {
  /**
   * Where each gem goes. Normally dx, dy from the anchor. With `fromAir`,
   * dx is a column offset and dy how far the gem sits from the nearest open
   * air: it goes down its column until it is that far. Under 4 it shows
   * from the start (it lands less than a cell further, so within EXPOSE);
   * 7 or more it's hidden. Nothing in between, so mirrored sides always
   * match, however the slopes differ.
   */
  gems: { dx: number; dy: number }[];
  fromAir?: boolean;
  /** How far the deposit reaches either side of its anchor, for spacing. */
  half: number;
  /**
   * Rock around it: an ellipse centred on the middle of its gems (moved down by dy), or none. With
   * `toSurface`, the ellipse instead runs from just above the surface to 10 cells below the lowest gem.
   */
  casing?: { dy: number; rx: number; ry: number; toSurface?: boolean };
}

function layout(kind: GemKind, rng: Rng): Layout {
  if (kind === "shard") {
    // A row of shards following the surface: two of the five showing, the rest not.
    const gap = range(rng, 22, 30);
    const shown = Math.floor(rng() * 5);
    const also = (shown + 1 + Math.floor(rng() * 4)) % 5;
    return { gems: Array.from({ length: 5 }, (_, i) => ({ dx: Math.round((i - 2) * gap), dy: i === shown || i === also ? range(rng, 2, 3.9) : range(rng, 7, 10.5) })), fromAir: true, half: 2 * gap + 6 };
  }
  if (kind === "pocket") {
    const turn = range(rng, 0, Math.PI / 2);
    const gems = [{ dx: 0, dy: 0 }];
    for (let k = 0; k < 4; k++) {
      const a = turn + (k * Math.PI) / 2;
      gems.push({ dx: Math.round(Math.cos(a) * 9), dy: Math.round(Math.sin(a) * 7) });
    }
    return { gems, half: 12 };
  }
  if (kind === "vein") {
    // A seam running down, a little off vertical, from its anchor (the top gem), inside a spine of rock that
    // rises to the surface: rock all the way from the first strike, where a Mortar's crater shrinks most.
    const lean = range(rng, -0.35, 0.35);
    const gems = Array.from({ length: 4 }, (_, i) => ({ dx: Math.round(i * 9 * Math.sin(lean)), dy: Math.round(i * 9 * Math.cos(lean)) }));
    return { gems, half: 18, casing: { dy: 0, rx: 15, ry: 0, toSurface: true } };
  }
  // The geode: the top gem showing, three below it in rock. Symmetric about its middle column.
  return { gems: [{ dx: 0, dy: 3 }, { dx: -7, dy: 10 }, { dx: 7, dy: 10 }, { dx: 0, dy: 18 }], fromAir: true, half: 12, casing: { dy: 5, rx: 14, ry: 12 } };
}

/** Distance from cell (x, y) to the nearest open-air cell, looking up to `max` away (Infinity if none). Off the top and sides of the field counts as air. */
export function airDistance(t: Terrain, x: number, y: number, max: number): number {
  let best = Infinity;
  const r = Math.ceil(max);
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const d2 = dx * dx + dy * dy;
      if (d2 > max * max || d2 >= best * best) continue;
      const cx = x + dx;
      const cy = y + dy;
      if (cy >= t.h) continue; // bedrock
      if (cy < 0 || cx < 0 || cx >= t.w || t.cells[cy * t.w + cx] === AIR) best = Math.sqrt(d2);
    }
  }
  return best;
}

/** Is there open air within EXPOSE cells of (x, y)? */
export function exposed(t: Terrain, x: number, y: number): boolean {
  return airDistance(t, x, y, EXPOSE) <= EXPOSE;
}

/**
 * Lays the gems in a battlefield (rules 4). Only ever turns soil into rock
 * (around veins and the geode), so the ground's shape is unchanged. Its
 * own random stream: the rest of the map is the same with or without gems.
 */
export function addGems(b: Battlefield): Gem[] {
  const t = b.terrain;
  const rng = makeRng(deriveSeed(b.seed, 7003));
  const gems: Gem[] = [];
  const mid = Math.floor(t.w / 2);
  const taken: [number, number, boolean][] = []; // left-half column spans already used, and whether deep (pocket or vein)
  let deposit = 0;

  /** Lowest row a gem may sit in. */
  const floor = t.h - 2;
  /** Where each gem of a deposit anchored at column ax, `depth` below its surface, would go. */
  const spots = (ax: number, depth: number, lay: Layout) =>
    lay.gems.map((g) => {
      const x = Math.min(t.w - 1, Math.max(0, ax + g.dx));
      if (!lay.fromAir) return { x, y: Math.min(floor, surfaceY(t, ax) + depth + g.dy) };
      let y = surfaceY(t, x);
      while (y < floor && airDistance(t, x, y, g.dy + 1) < g.dy) y++;
      return { x, y };
    });

  const place = (kind: GemKind, side: PlayerId | null, ax: number, depth: number, lay: Layout) => {
    const at = spots(ax, depth, lay);
    if (lay.casing) {
      const { dy, rx, toSurface } = lay.casing;
      const cx = at.reduce((s, p) => s + p.x, 0) / at.length;
      let cy = at.reduce((s, p) => s + p.y, 0) / at.length + dy;
      let ry = lay.casing.ry;
      if (toSurface) {
        const top = surfaceY(t, Math.round(cx)) - 2;
        const bottom = Math.max(...at.map((p) => p.y)) + 10;
        cy = (top + bottom) / 2;
        ry = (bottom - top) / 2;
      }
      for (let y = Math.max(0, Math.floor(cy - ry)); y <= Math.min(t.h - 1, Math.ceil(cy + ry)); y++) {
        for (let x = Math.max(0, Math.floor(cx - rx)); x <= Math.min(t.w - 1, Math.ceil(cx + rx)); x++) {
          const ex = (x + 0.5 - cx) / rx;
          const ey = (y + 0.5 - cy) / ry;
          if (ex * ex + ey * ey > 1) continue;
          if (t.cells[y * t.w + x] === SOIL) t.cells[y * t.w + x] = ROCK;
        }
      }
    }
    for (const p of at) gems.push({ id: gems.length, deposit, kind, x: p.x, y: p.y, value: DEPOSITS[kind].value, side, revealed: false, taken: null });
    deposit++;
  };

  /**
   * The shallowest depth from `base` (up to 40 more) at which every gem of
   * the deposit, on both sides, is at least `clear` from open air; -1 if none.
   * Anchored deposits only; fromAir ones find their own depth.
   */
  const depthFor = (x: number, base: number, lay: Layout, clear: number) => {
    if (lay.fromAir) return base;
    const mirrored = { ...lay, gems: lay.gems.map((g) => ({ dx: -g.dx, dy: g.dy })) };
    for (let d = base; d <= base + 40; d++) {
      const ok = [spots(x, d, lay), spots(t.w - x, d, mirrored)].every((side) => side.every((p) => airDistance(t, p.x, p.y, clear) > clear));
      if (ok) return d;
    }
    return -1;
  };

  // Each side's deposits: placed on the left half, then mirrored onto the right with the same draws.
  const lo = 30;
  const hi = mid - 40;
  for (const kind of PER_SIDE) {
    const lay = layout(kind, rng);
    const base = kind === "shard" ? 0 : kind === "pocket" ? Math.round(range(rng, 17, 27)) : Math.round(range(rng, 14, 18));
    // Somewhere clear of both spawns, buried on both sides (pockets and veins go deeper if the slope needs
    // it), and apart from the other deposits; on a cramped map the spacing goes first. Never the spawns.
    const clearOfSpawns = (x: number) => [x, t.w - x].every((cx) => b.spawns.every((s) => Math.abs(cx - s) > SPAWN_CLEAR + lay.half));
    // Apart from every deposit placed so far; when the map is too cramped for that, a pocket and a vein still never share
    // columns (stacked, they would make one jackpot cluster), while a shallow shard field may pass over a deep deposit.
    const deep = kind === "pocket" || kind === "vein";
    const apart = (x: number, all: boolean) => taken.every(([a, z, d]) => (!all && !(deep && d)) || x + lay.half + MIN_GAP < a || x - lay.half - MIN_GAP > z);
    let ax = -1;
    let depth = base;
    for (let strict = 1; strict >= 0 && ax < 0; strict--) {
      for (let tries = 0; tries < 40 && ax < 0; tries++) {
        const x = Math.round(range(rng, lo + lay.half, hi - lay.half));
        if (!clearOfSpawns(x) || !apart(x, strict === 1)) continue;
        const d = depthFor(x, base, lay, BURIED);
        if (d >= 0) [ax, depth] = [x, d];
      }
    }
    if (ax < 0) {
      // Last resort: the column furthest from both spawns (keeping a pocket and a vein apart if at all possible),
      // deep enough to be in solid ground.
      let far = -Infinity;
      for (let x = Math.ceil(lo + lay.half); x <= hi - lay.half; x++) { // whole columns (half may be fractional)
        const d = Math.min(...[x, t.w - x].flatMap((cx) => b.spawns.map((s) => Math.abs(cx - s)))) - (apart(x, false) ? 0 : 10_000);
        if (d > far) [far, ax] = [d, x];
      }
      depth = Math.max(base, depthFor(ax, base, lay, 1));
    }
    taken.push([ax - lay.half, ax + lay.half, deep]);
    place(kind, 0, ax, depth, lay);
    place(kind, 1, t.w - ax, depth, { ...lay, gems: lay.gems.map((g) => ({ dx: -g.dx, dy: g.dy })) });
  }
  // The geode, in the middle; its layout is symmetric.
  place("geode", null, mid, 0, layout("geode", rng));

  for (const g of gems) g.revealed = exposed(t, g.x, g.y);
  return gems;
}

export interface Mining {
  /** Gems collected by this shot (or lost to an edit). */
  taken: Gem[];
  /** Gems newly uncovered but still in the ground. */
  revealed: Gem[];
  /** Total value collected. */
  value: number;
  /** Gems that fell away with unsupported ground (rules 5+): lost to both players. */
  lost: Gem[];
}

/**
 * After a shot or an edit has finished: gems whose cell is now open air
 * go to `by`, and buried gems with air now near them are revealed. Each
 * gem can be collected once only; one that's already gone stays gone
 * whatever happens to the ground after.
 */
export function settleGems(gems: Gem[], t: Terrain, by: PlayerId | "lost", crumbled?: ReadonlySet<number>): Mining {
  const out: Mining = { taken: [], revealed: [], value: 0, lost: [] };
  for (const g of gems) {
    if (g.taken !== null) continue;
    if (crumbled?.has(g.y * t.w + g.x)) {
      // Its ground crumbled away: nobody's blast reached it, so nobody collects it.
      g.taken = "lost";
      g.revealed = true;
      out.lost.push(g);
    } else if (t.cells[g.y * t.w + g.x] === AIR) {
      g.taken = by;
      g.revealed = true;
      out.taken.push(g);
      if (by !== "lost") out.value += g.value;
    } else if (!g.revealed && exposed(t, g.x, g.y)) {
      g.revealed = true;
      out.revealed.push(g);
    }
  }
  return out;
}

/** What each player holds, what was lost, and what is still in the ground. They always add up to the total. */
export function gemLedger(gems: readonly Gem[]): { players: [number, number]; lost: number; remaining: number; total: number } {
  const out = { players: [0, 0] as [number, number], lost: 0, remaining: 0, total: 0 };
  for (const g of gems) {
    out.total += g.value;
    if (g.taken === null) out.remaining += g.value;
    else if (g.taken === "lost") out.lost += g.value;
    else out.players[g.taken] += g.value;
  }
  return out;
}
