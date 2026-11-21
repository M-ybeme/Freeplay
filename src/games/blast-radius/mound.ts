import { BARREL_LEN, tankContains, turretPivot, type Tank } from "./tanks";
import { AIR, SOIL, type Rect, type Terrain } from "./terrain";

/*
 * Mounds (rules 9+, the Dirt Bomb): a shell that lands and leaves a
 * mound of soil instead of a crater. The mound is worked out column by
 * column, so it is settled the moment it appears: in each column the soil
 * lands on the first ground below it and piles up from there, one
 * unbroken run resting on solid ground. It never floats, never leaves a
 * gap under itself and never pushes anything aside.
 *
 * It only ever turns open air into soil. Ground already there, rock,
 * reinforced structures and gems (which sit in solid cells) are left
 * exactly as they were; a gem already collected stays collected. Soil
 * that would land on a tank slides off it: that column gets nothing.
 *
 * And it never buries a tank. Nothing is put inside a tank's box or
 * within CLEAR cells of its turret, and since each column's soil piles up
 * from below and stops at the first cell it may not fill, nothing ever
 * covers that space from above either: every tank keeps open air at its
 * muzzle and a shaft of sky over its turret. Soil can bank against a hull
 * and fill the ground round a tank, which is cover, but a tank can always
 * fire out and always be fired at from above.
 */

/** Cells round a tank's turret pivot a mound never fills: the barrel's length and a little more. */
export const CLEAR = BARREL_LEN + 3;
/** Cells round a tank's box a mound never fills. */
const PAD = 2;

export interface Mound {
  /** How far the mound reaches either side of where the shell landed. */
  radius: number;
  /** How high it piles up in the middle; it tapers to nothing at `radius`. */
  height: number;
}

function blocked(tanks: readonly Tank[], x: number, y: number): boolean {
  const cx = x + 0.5;
  const cy = y + 0.5;
  for (const tank of tanks) {
    if (tankContains(tank, cx, cy, PAD)) return true;
    const p = turretPivot(tank);
    if ((cx - p.x) ** 2 + (cy - p.y) ** 2 < CLEAR * CLEAR) return true;
  }
  return false;
}

/** How high the mound stands `dx` columns from its middle. */
export function moundHeight(d: Mound, dx: number): number {
  const k = dx / d.radius;
  return Math.max(0, Math.round(d.height * (1 - k * k)));
}

/**
 * Lays a mound of soil where a shell landed at (x, y). Returns what changed and how many cells were filled.
 *
 * Each column within the radius gets its share, starting level with the impact. Where that is open air the
 * soil falls to the first solid ground below (so a shell that lands under a ledge fills the space under the
 * ledge, never the top of it). Where it's inside the ground (the column rises above the impact) the soil
 * climbs to the surface, but no higher than the mound's height: it can't heap up on top of a cliff beside
 * the impact. If the soil would come down on a tank, it slides off.
 */
export function raiseMound(t: Terrain, tanks: readonly Tank[], x: number, y: number, d: Mound): { changed: Rect | null; cells: number } {
  const x0 = Math.max(0, Math.ceil(x - d.radius));
  const x1 = Math.min(t.w - 1, Math.floor(x + d.radius));
  const start = Math.max(0, Math.min(t.h - 1, Math.floor(y)));
  let cells = 0;
  let minX = t.w;
  let maxX = -1;
  let minY = t.h;
  let maxY = -1;
  for (let cx = x0; cx <= x1; cx++) {
    const h = moundHeight(d, cx + 0.5 - x);
    if (h <= 0) continue;
    // Find the ground this column's soil lands on: `land` is its top row (t.h is the bedrock under the field).
    let land: number;
    let s = start;
    if (t.cells[s * t.w + cx] !== AIR) {
      let climbed = 0;
      while (s > 0 && t.cells[(s - 1) * t.w + cx] !== AIR && climbed < d.height) {
        s--;
        climbed++;
      }
      if (s === 0 || t.cells[(s - 1) * t.w + cx] !== AIR) continue; // a face too high to climb
      land = s;
    } else {
      let onTank = blocked(tanks, cx, s);
      while (!onTank && s + 1 < t.h && t.cells[(s + 1) * t.w + cx] === AIR) {
        s++;
        onTank = blocked(tanks, cx, s);
      }
      if (onTank) continue; // it comes down on a tank (or into the space kept clear round one) and slides off
      land = s + 1;
    }
    // Pile it up from the ground, stopping at the first cell it can't fill.
    let filled = 0;
    for (let k = 1; k <= h; k++) {
      const cy = land - k;
      if (cy < 0 || t.cells[cy * t.w + cx] !== AIR || blocked(tanks, cx, cy)) break;
      t.cells[cy * t.w + cx] = SOIL;
      filled++;
    }
    if (filled > 0) {
      cells += filled;
      minX = Math.min(minX, cx);
      maxX = Math.max(maxX, cx);
      minY = Math.min(minY, land - filled);
      maxY = Math.max(maxY, land - 1);
    }
  }
  return { changed: cells > 0 ? { x0: minX, y0: minY, x1: maxX + 1, y1: maxY + 1 } : null, cells };
}
