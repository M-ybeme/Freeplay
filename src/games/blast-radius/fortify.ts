import { tankContains, turretPivot, type PlayerId, type Tank } from "./tanks";
import { AIR, REINFORCED, SOIL, surfaceY, unionRect, type Rect, type Terrain } from "./terrain";

/*
 * Fortifications (rules 5+). Building one writes ground into the field:
 * soil for an earthwork, reinforced ground for a wall or a bunker. Nothing
 * about them is special after that: blasts cut them by the materials'
 * resistance, they shield what's behind them by the materials' cover, and
 * once cut off from the ground below they crumble like any loose ground
 * (terrain.ts collapseLoose). Construction fills open air, and a bunker
 * also turns the ground under it into a reinforced floor; it never moves
 * the ground, a tank or a gem.
 *
 * Placement is one number, the column of the structure's middle, kept
 * within reach of the builder's tank; a bunker always goes round the tank
 * itself. planBuild says whether a placement is allowed, and if not, why.
 */

export type FortId = "earthwork" | "wall" | "bunker";

export interface Fortification {
  id: FortId;
  name: string;
  blurb: string;
  /** Price in gems. */
  price: number;
  /** How many a player can hold unbuilt at once. */
  hold: number;
  material: number;
}

/** How far from the builder's tank (column of its middle to the tank's) a placed structure's middle can go. */
export const REACH = 90;
/** Earthwork: a soil bank 36 wide, 16 high in the middle. */
const BANK = { half: 18, top: 8, height: 16, edge: 3, uneven: 26 };
/** Wall: a reinforced slab 6 wide, 26 high. */
const WALL = { half: 3, height: 26, uneven: 18 };
/** Bunker: a reinforced arch 8 thick round the turret (22 to 30 from it), open to the enemy between 28 and 58 degrees up. */
export const BUNKER = { inner: 22, outer: 30, portLow: 28, portHigh: 58, uneven: 24, foot: 6 };
/** No structure comes closer than this to any tank. */
const TANK_PAD = 2;

export interface BuildPlan {
  ok: boolean;
  /** Why not, for the player ("" when ok). */
  reason: string;
  /** The open cells it would fill (indices into the terrain), for building or for showing where it would go. */
  cells: number[];
  material: number;
}

/** Which way the enemy is from `player`'s tank: 1 to the right, -1 to the left. */
export function enemySide(tanks: readonly Tank[], player: PlayerId): 1 | -1 {
  const me = tanks.find((t) => t.id === player)!;
  const them = tanks.find((t) => t.id !== player);
  return !them || them.x >= me.x ? 1 : -1;
}

/** Where a structure starts out: in front of the tank, towards the enemy (the bunker: on the tank). */
export function defaultSpot(tanks: readonly Tank[], player: PlayerId, item: FortId): number {
  const me = tanks.find((t) => t.id === player)!;
  if (item === "bunker") return Math.round(me.x);
  return Math.round(me.x + enemySide(tanks, player) * (item === "wall" ? 34 : 44));
}

/** Highest and lowest ground surface over columns x0..x1. */
function groundSpan(t: Terrain, x0: number, x1: number): { top: number; bottom: number } {
  let top = t.h;
  let bottom = 0;
  for (let x = x0; x <= x1; x++) {
    const s = surfaceY(t, x);
    top = Math.min(top, s);
    bottom = Math.max(bottom, s);
  }
  return { top, bottom };
}

/** Fills each column from `top(x)` down to the ground (only open cells); returns the cells. */
function columns(t: Terrain, x0: number, x1: number, top: (x: number) => number): number[] {
  const out: number[] = [];
  for (let x = x0; x <= x1; x++) {
    const ground = surfaceY(t, x);
    for (let y = Math.max(0, Math.ceil(top(x))); y < ground; y++) if (t.cells[y * t.w + x] === AIR) out.push(y * t.w + x);
  }
  return out;
}

const no = (reason: string, cells: number[] = [], material = SOIL): BuildPlan => ({ ok: false, reason, cells, material });

/**
 * Whether `player` could build `item` with its middle at column `x`, and
 * the cells it would fill. Only the ground and tanks matter here; whether
 * it's their turn and whether they hold one is the match's business.
 */
export function planBuild(t: Terrain, tanks: readonly Tank[], player: PlayerId, item: FortId, x: number): BuildPlan {
  const me = tanks.find((k) => k.id === player)!;
  const material = item === "earthwork" ? SOIL : REINFORCED;
  if (me.health <= 0 || me.falling) return no("Your tank has to be resting on the ground.", [], material);
  x = Math.round(x);
  let cells: number[];
  let x0: number;
  let x1: number;
  let uneven: number;
  if (item === "bunker") {
    const p = turretPivot(me);
    const cx = p.x;
    const cy = p.y;
    const dir = enemySide(tanks, player);
    x0 = Math.floor(cx - BUNKER.outer);
    x1 = Math.ceil(cx + BUNKER.outer) - 1;
    uneven = BUNKER.uneven;
    if (x0 < 0 || x1 >= t.w) return no("Too close to the edge of the field for a bunker.", [], material);
    cells = [];
    // The floor: whatever is under the bunker, down to FOOT below the tank, turned to reinforced ground. It ties
    // the legs into one piece, so a blast inside can't cut the bunker loose; digging out what's beneath it can.
    const floor = Math.round(me.y) + BUNKER.foot;
    for (let xx = x0; xx <= x1; xx++) {
      const ground = surfaceY(t, xx);
      for (let y = Math.max(ground, Math.round(me.y)); y < Math.min(t.h, floor); y++) if (t.cells[y * t.w + xx] !== REINFORCED) cells.push(y * t.w + xx);
    }
    for (let xx = x0; xx <= x1; xx++) {
      const ground = surfaceY(t, xx);
      const dx = xx + 0.5 - cx;
      for (let y = Math.max(0, Math.floor(cy - BUNKER.outer)); y < ground; y++) {
        const dy = y + 0.5 - cy;
        const r = Math.hypot(dx, dy);
        // The arch over the turret, and below the turret's height straight legs down to the ground.
        const inArch = dy <= 0 ? r >= BUNKER.inner && r <= BUNKER.outer : Math.abs(dx) >= BUNKER.inner && Math.abs(dx) <= BUNKER.outer;
        if (!inArch) continue;
        const up = (Math.atan2(-dy, dx * dir) * 180) / Math.PI;
        if (dy <= 0 && up >= BUNKER.portLow && up <= BUNKER.portHigh) continue; // the firing port
        if (t.cells[y * t.w + xx] === AIR) cells.push(y * t.w + xx);
      }
    }
  } else {
    const s = item === "wall" ? WALL : BANK;
    x0 = x - s.half;
    x1 = x + s.half - 1;
    uneven = s.uneven;
    if (x0 < 2 || x1 > t.w - 3) return no("Too close to the edge of the field.", [], material);
    const { top } = groundSpan(t, x0, x1);
    if (top >= t.h) return no("Nothing solid to build on there.", [], material);
    cells =
      item === "wall"
        ? columns(t, x0, x1, () => top - WALL.height)
        : columns(t, x0, x1, (xx) => {
            const d = Math.abs(xx + 0.5 - x);
            const h = d <= BANK.top ? BANK.height : BANK.height - ((BANK.height - BANK.edge) * (d - BANK.top)) / (BANK.half - BANK.top);
            return top - h;
          });
    // Out of reach still shows where it would have gone, so the player can see how far off it is.
    if (Math.abs(x - me.x) > REACH) return no("Too far from your tank: build within reach of it.", cells, material);
  }
  const { top, bottom } = groundSpan(t, x0, x1);
  if (bottom >= t.h) return no("Nothing solid to build on there.", cells, material);
  if (bottom - top > uneven) return no("The ground there is too uneven to build on.", cells, material);
  for (const i of cells) {
    if (t.cells[i] !== AIR) continue; // ground already there (a bunker's floor) buries nothing new
    const y = (i / t.w) | 0;
    const xx = i - y * t.w;
    for (const k of tanks) {
      if (k.health > 0 && tankContains(k, xx + 0.5, y + 0.5, TANK_PAD)) return no(k.id === player ? "That would bury your own tank." : "That would bury the other tank.", cells, material);
    }
  }
  if (cells.length === 0) return no("There's no room to build there.", cells, material);
  return { ok: true, reason: "", cells, material };
}

/**
 * Where the placement starts when a player picks a wall or an earthwork:
 * the default spot if it's buildable there, otherwise the nearest spot
 * that is, still between the two tanks (cover behind you, or behind the
 * enemy, is no use). If there's none within reach, the default spot, whose plan says
 * why not. It only chooses where to start; the player can move it, and
 * nothing about the ground is changed to make a spot legal.
 */
export function startSpot(t: Terrain, tanks: readonly Tank[], player: PlayerId, item: FortId): number {
  const ideal = defaultSpot(tanks, player, item);
  if (item === "bunker" || planBuild(t, tanks, player, item, ideal).ok) return ideal;
  const me = tanks.find((k) => k.id === player)!;
  const them = tanks.find((k) => k.id !== player);
  const dir = enemySide(tanks, player);
  const between = (x: number) => (x - me.x) * dir > 0 && (!them || (them.x - x) * dir > 0);
  const ok = (x: number) => between(x) && Math.abs(x - me.x) <= REACH && planBuild(t, tanks, player, item, x).ok;
  for (let d = 1; d <= 2 * REACH; d++) {
    if (ok(ideal + d * dir)) return ideal + d * dir;
    if (ok(ideal - d * dir)) return ideal - d * dir;
  }
  return ideal;
}

/** Writes a plan into the ground. Returns the area that changed. */
export function applyBuild(t: Terrain, plan: BuildPlan): Rect | null {
  let changed: Rect | null = null;
  for (const i of plan.cells) {
    if (t.cells[i] === plan.material) continue;
    t.cells[i] = plan.material;
    const y = (i / t.w) | 0;
    const x = i - y * t.w;
    changed = unionRect(changed, { x0: x, y0: y, x1: x + 1, y1: y + 1 });
  }
  return changed;
}

/** The shop of rules 5: prices and holding limits (see the Phase 5d measurements in the changelog). */
export const FORTIFICATIONS: readonly Fortification[] = Object.freeze([
  Object.freeze({ id: "earthwork", name: "Earthwork", blurb: "Soil bank. Cheap; a Mortar digs it away.", price: 2, hold: 2, material: SOIL }),
  Object.freeze({ id: "wall", name: "Wall", blurb: "Reinforced slab: blocks one side.", price: 4, hold: 2, material: REINFORCED }),
  Object.freeze({ id: "bunker", name: "Bunker", blurb: "Reinforced arch round your tank, with a firing port.", price: 8, hold: 1, material: REINFORCED }),
] as Fortification[]);
