import type { Objective } from "./ballistics";
import type { Observation } from "./observe";
import type { Rules } from "./rules";
import type { Impact } from "./shot";
import { distanceToTank, FALL_DAMAGE_PER_CELL, MAX_FALL_DAMAGE, SAFE_FALL, TANK_H, TANK_W, type PlayerId, type Tank } from "./tanks";
import { AIR, cellAt, surfaceY, type Terrain } from "./terrain";

/*
 * What the computer player aims at besides the enemy tank (Phase 6b), and
 * how it judges the ground round it. All of it is read off the visible
 * field: the same thing a person looks at when they decide to knock the
 * roof off a bunker, cut the wall in front of it or blast the ground from
 * under a tank.
 *
 *  - Strike: the tank itself.
 *  - Breach: the outside of the cover nearest the tank in a few directions
 *    (its roof, the face towards us, the slopes between), so a shot can
 *    cut it now and leave an opening for the next one.
 *  - Undermine: the ground beside the tank, so a blast can take its
 *    footing away (a fall does damage, and a fallen tank lies exposed).
 *
 * `protection` measures how much ground shields the tank from blasts
 * landing round it, so cutting cover counts as progress even when it does
 * no damage yet.
 */

export type TargetKind = "strike" | "breach" | "undermine" | "mine";

export interface Target {
  kind: TargetKind;
  /** For reports: "strike", "roof", "front", "front 45°", "under left"... */
  label: string;
  objective: Objective;
  /** The point aimed at (null for the strike: the whole tank). */
  point: { x: number; y: number } | null;
}

const enemyOf = (obs: Observation): PlayerId => (obs.me === 0 ? 1 : 0);

/** Which way we are from the enemy: 1 if we're to its right. */
function towardUs(obs: Observation): 1 | -1 {
  return obs.tanks[obs.me].x >= obs.tanks[enemyOf(obs)].x ? 1 : -1;
}

/** The middle of a tank's turret, where cover is measured from. */
export function coreOf(tank: Tank): { x: number; y: number } {
  return { x: tank.x, y: tank.y - TANK_H / 2 };
}

/** How far from hitting the enemy an impact is: 0 on the tank. */
export function strikeObjective(obs: Observation): Objective {
  const enemy = obs.tanks[enemyOf(obs)];
  const me = obs.me;
  return (impact: Impact | null) => {
    if (!impact) return 5000;
    if (impact.kind === "tank") return impact.id === me ? 4000 : 0;
    if (impact.kind === "leave") return 3000 + Math.abs(impact.x - enemy.x);
    return distanceToTank(enemy, impact.x, impact.y);
  };
}

/** How far from a point an impact is; flying off or hitting itself is far worse than any miss. */
export function pointObjective(me: PlayerId, p: { x: number; y: number }): Objective {
  return (impact: Impact | null) => {
    if (!impact) return 5000;
    if (impact.kind === "tank" && impact.id === me) return 4000;
    if (impact.kind === "leave") return 3000 + Math.abs(impact.x - p.x);
    return Math.hypot(impact.x - p.x, impact.y - p.y);
  };
}

/** Cover directions, in order of how often they matter: straight up (the roof), level towards us (the face), then between and beyond. Degrees above level, towards us. */
export const COVER_RAYS: readonly { angle: number; label: string }[] = [
  { angle: 90, label: "roof" },
  { angle: 0, label: "front" },
  { angle: 45, label: "front 45°" },
  { angle: 20, label: "front 20°" },
  { angle: 135, label: "back 45°" },
];

/** Cover further than this from the tank isn't its cover. */
const COVER_REACH = 40;
/** Cover thicker than this along a ray is ground, not a structure to cut. */
const COVER_DEPTH = 24;

/**
 * The outer face of the cover over the enemy along a direction: march out
 * from its turret to the first solid cell (within COVER_REACH), then on
 * through the solid to its far side. Null if there's none, or it goes on
 * too deep to be cover rather than hillside.
 */
export function coverFace(t: Terrain, from: { x: number; y: number }, angle: number, side: 1 | -1): { x: number; y: number } | null {
  const a = (angle * Math.PI) / 180;
  const dx = side * Math.cos(a);
  const dy = -Math.sin(a);
  let first = -1;
  for (let d = 2; d <= COVER_REACH + COVER_DEPTH; d++) {
    const x = from.x + dx * d;
    const y = from.y + dy * d;
    if (x < 0 || x >= t.w || y < 0 || y >= t.h) return null;
    const solid = cellAt(t, x, y) !== AIR;
    if (first < 0) {
      if (solid) {
        if (d > COVER_REACH) return null;
        first = d;
      }
    } else if (!solid) {
      // Out the far side: the last solid cell is the face.
      const back = d - 1;
      return { x: from.x + dx * back, y: from.y + dy * back };
    } else if (d - first > COVER_DEPTH) return null;
  }
  return null;
}

export interface TargetOptions {
  /** How many of COVER_RAYS to look along. */
  rays: number;
  /** Also aim at the ground beside the tank. */
  undermine: boolean;
}

/** What to aim at this turn. */
export function tacticalTargets(obs: Observation, opts: TargetOptions): Target[] {
  const enemy = obs.tanks[enemyOf(obs)];
  const out: Target[] = [{ kind: "strike", label: "strike", objective: strikeObjective(obs), point: null }];
  const add = (kind: TargetKind, label: string, p: { x: number; y: number } | null) => {
    if (!p) return;
    // Two targets this close are the same target.
    if (out.some((o) => o.point && Math.hypot(o.point.x - p.x, o.point.y - p.y) < 8)) return;
    out.push({ kind, label, objective: pointObjective(obs.me, p), point: p });
  };
  const side = towardUs(obs);
  const core = coreOf(enemy);
  for (const ray of COVER_RAYS.slice(0, opts.rays)) add("breach", ray.label, coverFace(obs.terrain, core, ray.angle, side));
  if (opts.undermine) {
    for (const [s, label] of [
      [side, "under near"],
      [-side, "under far"],
    ] as const) {
      const x = Math.round(enemy.x + s * (TANK_W / 2 + 8));
      if (x < 0 || x >= obs.terrain.w) continue;
      const y = surfaceY(obs.terrain, x, enemy.y - 3 * TANK_H);
      if (y < obs.terrain.h) add("undermine", label, { x, y });
    }
  }
  return out;
}

/** Directions protection is measured along: level towards us, round over the top, to above-behind. */
const SHIELD_RAYS = [0, 30, 60, 90, 120];
const SHIELD_LENGTH = 40;

/**
 * How well the ground shields a tank from blasts round it: the mean, over
 * a few directions from its turret (towards `side` and over the top), of
 * the cover a blast 40 cells away would have to pass through (each
 * material's `shield` per cell, as damage sees it). 0 in the open; a bunker
 * is around 20-40. Classic rules have no cover: always 0.
 */
export function protection(t: Terrain, rules: Rules, tank: Tank, side: 1 | -1): number {
  if (!rules.blast) return 0;
  const shield = rules.blast.shield;
  const c = coreOf(tank);
  let sum = 0;
  for (const angle of SHIELD_RAYS) {
    const a = (angle * Math.PI) / 180;
    const dx = side * Math.cos(a);
    const dy = -Math.sin(a);
    let cover = 0;
    for (let d = 1; d <= SHIELD_LENGTH; d++) {
      const m = cellAt(t, c.x + dx * d, c.y + dy * d);
      if (m !== AIR) cover += shield[m] ?? 0;
    }
    sum += cover;
  }
  return sum / SHIELD_RAYS.length;
}

/** The side of `obs.me` as seen from its enemy (for `protection`). */
export function sideOfUs(obs: Observation): 1 | -1 {
  return towardUs(obs);
}

/** Ground under a tank thinner than this, over a hollow, is a crust a blast can break. */
const CRUST = 16;

/**
 * The fall damage a tank would take if the ground under its middle gave
 * way: a crust at most CRUST cells thick over a hollow, as anyone can see
 * it. 0 on solid ground. (How the fall would really go is for a played-out
 * shot to say; this only tells the planner there may be something there.)
 */
export function fallDamageBelow(t: Terrain, tank: Tank): number {
  const x = Math.round(tank.x);
  let y = surfaceY(t, x, tank.y - 2);
  let crust = 0;
  while (y < t.h && cellAt(t, x, y) !== AIR) {
    y++;
    if (++crust > CRUST) return 0;
  }
  let hollow = 0;
  while (y < t.h && cellAt(t, x, y) === AIR) {
    y++;
    hollow++;
  }
  if (y >= t.h) return 0;
  return Math.min(MAX_FALL_DAMAGE, Math.max(0, Math.round((hollow - SAFE_FALL) * FALL_DAMAGE_PER_CELL)));
}
