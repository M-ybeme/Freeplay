import { enemySide } from "./fortify";
import { MAX_FLIGHT, WIND_ACCEL, flightStep, makeShell, type Aim, type Impact } from "./shot";
import { DT, type PlayerId, type Tank } from "./tanks";
import type { Terrain } from "./terrain";
import type { Weapon } from "./weapons";

/*
 * The computer player's aim solver (Phase 6). It finds an aim by trying
 * aims: each try flies one shell with the game's own flightStep, over the
 * visible ground, in the wind the computer believes in, until it first
 * touches something. Nothing is changed (no blast, no crater), which makes
 * a try 10-60 times cheaper than playing the whole shot; the planner plays
 * whole shots only for its few best aims.
 *
 * A search is a coarse grid of angle x power on the side facing the
 * target, then a pattern search (halving steps down to one degree and one
 * point of power) from the best few grid points that are far enough apart
 * in angle to be different arcs (a flat shot and a lob). The number of
 * tries is a fixed budget, so the same budget always finds the same aim on
 * any device. Tries already made are remembered, and only new ones count.
 */

/** Lowest power tried (shots weaker than this land at the tank's feet). */
export const MIN_SOLVE_POWER = 15;
/** Angles kept off the horizontal and the vertical. */
const ANGLE_MARGIN = 3;
/** Grid points used as starting points must be at least this far apart in angle. */
const ARC_GAP = 12;
/** A search yields to its caller after this many tries, so a slow phone keeps drawing. */
export const TRIES_PER_YIELD = 6;

/** Where a shell from `shooter` first touches something, or null if it never came down. */
export function traceShot(terrain: Terrain, tanks: readonly Tank[], shooter: PlayerId, aim: Aim, weapon: Weapon, wind: number): Impact | null {
  const tank = tanks.find((t) => t.id === shooter)!;
  const shell = makeShell(tank, aim, weapon);
  const accel = wind * WIND_ACCEL * weapon.windScale;
  const steps = Math.ceil(MAX_FLIGHT / DT);
  for (let i = 0; i < steps; i++) {
    const hit = flightStep(shell, terrain, tanks, accel);
    if (hit) return hit;
  }
  return null;
}

/** How bad an impact is for what the shot is meant to do: 0 is perfect. */
export type Objective = (impact: Impact | null) => number;

export interface Solution {
  aim: Aim;
  cost: number;
  impact: Impact | null;
}

export interface SolveResult {
  /** The best aim found from each starting arc, best first (at most `arcs`). */
  solutions: Solution[];
  /** Tries made (each one a flown shell). */
  tries: number;
}

export interface SolveRequest {
  terrain: Terrain;
  tanks: readonly Tank[];
  shooter: PlayerId;
  weapon: Weapon;
  /** The wind the shooter believes in. */
  wind: number;
  objective: Objective;
  /** Most tries to make. */
  budget: number;
  /** How many different arcs to refine. */
  arcs: number;
  /** Which way to shoot: towards the enemy unless given. */
  side?: 1 | -1;
  /**
   * Tries already flown on this same ground with this weapon and wind,
   * shared between searches for different targets (Phase 6b): only new
   * tries count against the budget. Filled in as the search goes.
   */
  cache?: TraceCache;
  /** Tries for the coarse grid (default 55% of the budget). Searches sharing a cache should share this too, so their grids coincide. */
  grid?: number;
  /** Start the pattern search from these aims instead of a grid (a follow-up search from aims that worked before). */
  starts?: readonly Aim[];
}

/** Where each aim tried so far came down, by aim. */
export type TraceCache = Map<number, Impact | null>;

const key = (a: Aim) => a.angle * 1000 + a.power;

/** The search, as steps: it yields every TRIES_PER_YIELD tries and returns its result. */
export function* solveSteps(req: SolveRequest): Generator<void, SolveResult> {
  const side = req.side ?? enemySide(req.tanks, req.shooter);
  const [lo, hi] = side === 1 ? [ANGLE_MARGIN, 90 - ANGLE_MARGIN] : [90 + ANGLE_MARGIN, 180 - ANGLE_MARGIN];
  const seen = new Map<number, Solution>();
  const cache = req.cache;
  let tries = 0;
  let sinceYield = 0;
  // Flies one aim (or recalls it); null once the budget is spent.
  const tryAim = function* (aim: Aim): Generator<void, Solution | null> {
    const a: Aim = { angle: Math.max(lo, Math.min(hi, Math.round(aim.angle))), power: Math.max(MIN_SOLVE_POWER, Math.min(100, Math.round(aim.power))) };
    const known = seen.get(key(a));
    if (known) return known;
    if (cache?.has(key(a))) {
      const impact = cache.get(key(a))!;
      const s: Solution = { aim: a, cost: req.objective(impact), impact };
      seen.set(key(a), s);
      return s;
    }
    if (tries >= req.budget) return null;
    tries += 1;
    const impact = traceShot(req.terrain, req.tanks, req.shooter, a, req.weapon, req.wind);
    cache?.set(key(a), impact);
    const s: Solution = { aim: a, cost: req.objective(impact), impact };
    seen.set(key(a), s);
    if (++sinceYield >= TRIES_PER_YIELD) {
      sinceYield = 0;
      yield;
    }
    return s;
  };

  // The grid: about 55% of the budget, a little more angles than powers.
  const coarse = Math.max(4, Math.floor(req.grid ?? req.budget * 0.55));
  const nA = Math.max(2, Math.round(Math.sqrt(coarse * 1.5)));
  const nP = Math.max(2, Math.floor(coarse / nA));
  const angleStep = (hi - lo) / (nA - 1);
  const powerStep = (100 - MIN_SOLVE_POWER) / (nP - 1);
  const starts: Solution[] = [];
  if (req.starts) {
    // From given aims: no grid.
    for (const aim of req.starts) {
      const s = yield* tryAim(aim);
      if (s && starts.length < Math.max(1, req.arcs)) starts.push(s);
    }
    if (starts.length === 0) return { solutions: [], tries };
  } else {
    const grid: Solution[] = [];
    for (let i = 0; i < nA; i++) {
      for (let j = 0; j < nP; j++) {
        const s = yield* tryAim({ angle: lo + i * angleStep, power: MIN_SOLVE_POWER + j * powerStep });
        if (s) grid.push(s);
      }
    }
    if (grid.length === 0) return { solutions: [], tries };

    // Starting points: the best grid points, each a different arc.
    const ranked = grid.slice().sort((a, b) => a.cost - b.cost || a.aim.angle - b.aim.angle || a.aim.power - b.aim.power);
    for (const s of ranked) {
      if (starts.length >= req.arcs) break;
      if (starts.every((o) => Math.abs(o.aim.angle - s.aim.angle) >= ARC_GAP)) starts.push(s);
    }
  }

  // Pattern search from each, sharing what's left of the budget.
  const out: Solution[] = [];
  for (let k = 0; k < starts.length; k++) {
    const share = Math.floor((req.budget - tries) / (starts.length - k));
    const stop = tries + share;
    let best = starts[k];
    let sa = req.starts ? 2 : Math.max(1, Math.round(angleStep / 2));
    let sp = req.starts ? 2 : Math.max(1, Math.round(powerStep / 2));
    while (best.cost > 0 && tries < stop) {
      let moved = false;
      for (const [da, dp] of [
        [sa, 0],
        [-sa, 0],
        [0, sp],
        [0, -sp],
      ]) {
        if (tries >= stop) break;
        const s = yield* tryAim({ angle: best.aim.angle + da, power: best.aim.power + dp });
        if (s && s.cost < best.cost) {
          best = s;
          moved = true;
        }
      }
      if (!moved) {
        if (sa === 1 && sp === 1) break;
        sa = Math.max(1, Math.floor(sa / 2));
        sp = Math.max(1, Math.floor(sp / 2));
      }
    }
    out.push(best);
  }
  out.sort((a, b) => a.cost - b.cost);
  return { solutions: out, tries };
}

/** The search run to the end at once. */
export function solve(req: SolveRequest): SolveResult {
  const g = solveSteps(req);
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
}
