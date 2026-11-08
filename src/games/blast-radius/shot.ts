import { CLASSIC_RULES, type Rules } from "./rules";
import { DT, checkSupport, distanceToTank, muzzle, nearestPointOnTank, stepTanks, tankContains, type PlayerId, type Tank } from "./tanks";
import { carveBlast, carveCircle, coverBetween, isSolid, unionRect, type Rect, type Terrain } from "./terrain";
import { STANDARD_SHELL, type Weapon } from "./weapons";

/*
 * One shot, from launch until everything it set off has stopped: the
 * shell's flight, the explosion and its damage, the hole it leaves, and
 * any tank that then falls (with fall damage). The turn only moves on
 * once a shot is `done`.
 *
 * It advances in fixed steps of DT. The screen plays those same steps in
 * real time; tests and (later) the computer player run them all at once.
 * Frame rate never changes an outcome: `advance` turns any frame time
 * into whole steps and carries the remainder.
 */

/** Downward acceleration on shells, cells/s². */
export const GRAVITY = 300;
/** Sideways acceleration per point of wind strength, cells/s². */
export const WIND_ACCEL = 5;
/** Wind strength runs from -MAX_WIND (blowing left) to MAX_WIND (right). */
export const MAX_WIND = 10;
/** Shells this far past either side are gone. */
export const LEAVE_MARGIN = 60;
/** A shell still in the air after this long fizzles (a guard; normal shots land in 1-5s). */
export const MAX_FLIGHT = 20;
/** Shells hit a tank when they pass within this many cells of its box. */
export const SHELL_RADIUS = 1.5;

export interface Aim {
  /** Degrees: 0 points right, 90 straight up, 180 left. */
  angle: number;
  /** 1-100. */
  power: number;
}

export interface Shell {
  x: number;
  y: number;
  vx: number;
  vy: number;
  owner: PlayerId;
  /** False until the shell has cleared its own tank, so it can't hit it on the way out. */
  armed: boolean;
}

export const DAMAGE_CAUSES = ["direct", "blast", "fall"] as const;
export type DamageCause = (typeof DAMAGE_CAUSES)[number];

export type ShotEvent =
  | { t: number; kind: "launch"; x: number; y: number }
  | { t: number; kind: "explode"; x: number; y: number; radius: number; direct: PlayerId | null }
  | { t: number; kind: "damage"; id: PlayerId; amount: number; cause: DamageCause }
  | { t: number; kind: "land"; id: PlayerId; distance: number }
  | { t: number; kind: "leave"; x: number; y: number }
  | { t: number; kind: "fizzle" }
  | { t: number; kind: "destroyed"; id: PlayerId };

export interface ShotSim {
  terrain: Terrain;
  tanks: Tank[];
  weapon: Weapon;
  /** The rules the match is played with: how blasts treat materials. */
  rules: Rules;
  /** Wind as an acceleration, cells/s². */
  windAccel: number;
  shell: Shell | null;
  time: number;
  phase: "flight" | "settle" | "done";
  events: ShotEvent[];
  /** Terrain changed since the renderer last took it. */
  dirty: Rect | null;
  /** Health at launch, to report who was destroyed by this shot. */
  startHealth: number[];
}

export type Impact = { kind: "ground"; x: number; y: number } | { kind: "tank"; id: PlayerId; x: number; y: number } | { kind: "leave"; x: number; y: number };

export function launchSpeed(power: number, weapon: Weapon = STANDARD_SHELL): number {
  return (weapon.maxSpeed * Math.max(1, Math.min(100, power))) / 100;
}

export function makeShell(tank: Tank, aim: Aim, weapon: Weapon = STANDARD_SHELL): Shell {
  const m = muzzle(tank, aim.angle);
  const a = (aim.angle * Math.PI) / 180;
  const v = launchSpeed(aim.power, weapon);
  return { x: m.x, y: m.y, vx: Math.cos(a) * v, vy: -Math.sin(a) * v, owner: tank.id, armed: false };
}

/**
 * Moves a shell one step under gravity and wind and reports the first
 * thing it touches. The path between steps is checked every half cell,
 * so a fast shell can't skip through thin ground or a tank. Everything
 * that flies uses this, so gameplay, tests and the computer agree.
 */
export function flightStep(shell: Shell, terrain: Terrain, tanks: readonly Tank[], windAccel: number, dt = DT): Impact | null {
  shell.vx += windAccel * dt;
  shell.vy += GRAVITY * dt;
  const x0 = shell.x;
  const y0 = shell.y;
  const x1 = x0 + shell.vx * dt;
  const y1 = y0 + shell.vy * dt;
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2));
  for (let i = 1; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    const y = y0 + ((y1 - y0) * i) / n;
    if (x < -LEAVE_MARGIN || x > terrain.w + LEAVE_MARGIN) return { kind: "leave", x, y };
    for (const tank of tanks) {
      if (tank.id === shell.owner && !shell.armed) continue;
      if (tankContains(tank, x, y, SHELL_RADIUS)) return { kind: "tank", id: tank.id, x, y };
    }
    if (isSolid(terrain, x, y)) return { kind: "ground", x, y };
    if (!shell.armed) {
      const own = tanks.find((t) => t.id === shell.owner);
      if (!own || !tankContains(own, x, y, SHELL_RADIUS + 1)) shell.armed = true;
    }
  }
  shell.x = x1;
  shell.y = y1;
  return null;
}

/** Starts a shot from `shooter`. Mutates `terrain` and `tanks` as it plays. */
export function startShot(terrain: Terrain, tanks: Tank[], shooter: PlayerId, aim: Aim, wind: number, weapon: Weapon = STANDARD_SHELL, rules: Rules = CLASSIC_RULES): ShotSim {
  const tank = tanks.find((t) => t.id === shooter)!;
  const shell = makeShell(tank, aim, weapon);
  return {
    terrain,
    tanks,
    weapon,
    rules,
    windAccel: wind * WIND_ACCEL * weapon.windScale,
    shell,
    time: 0,
    phase: "flight",
    events: [{ t: 0, kind: "launch", x: shell.x, y: shell.y }],
    dirty: null,
    startHealth: tanks.map((t) => t.health),
  };
}

/** A sim with nothing in flight: ground already changed, tanks settling (the debug tools use this). */
export function startSettle(terrain: Terrain, tanks: Tank[], rules: Rules = CLASSIC_RULES): ShotSim {
  checkSupport(terrain, tanks);
  return { terrain, tanks, weapon: STANDARD_SHELL, rules, windAccel: 0, shell: null, time: 0, phase: "settle", events: [], dirty: null, startHealth: tanks.map((t) => t.health) };
}

function hurt(sim: ShotSim, tank: Tank, amount: number, cause: DamageCause): void {
  if (amount <= 0 || tank.health <= 0) return;
  const dealt = Math.min(tank.health, amount);
  tank.health -= dealt;
  sim.events.push({ t: sim.time, kind: "damage", id: tank.id, amount: dealt, cause });
}

/** Blast damage at a distance from the nearest part of a tank: full at the centre, none at the edge. */
export function blastDamage(distance: number, weapon: Weapon = STANDARD_SHELL): number {
  if (distance >= weapon.blastRadius) return 0;
  return Math.round(weapon.damage * (1 - distance / weapon.blastRadius));
}

/**
 * Cover between a blast and a tank: what the blast must pass through to
 * reach the tank's nearest point, as extra distance (see coverBetween).
 */
export function coverFor(terrain: Terrain, tank: Tank, x: number, y: number, rules: Rules): number {
  if (!rules.blast) return 0;
  const p = nearestPointOnTank(tank, x, y);
  return coverBetween(terrain, x, y, p.x, p.y, rules.blast.shield);
}

function explode(sim: ShotSim, x: number, y: number, direct: PlayerId | null): void {
  const w = sim.weapon;
  const blast = sim.rules.blast;
  sim.events.push({ t: sim.time, kind: "explode", x, y, radius: w.crater, direct });
  if (!blast) {
    // Classic rules: round crater, no cover (frozen; see rules.ts).
    sim.dirty = unionRect(sim.dirty, carveCircle(sim.terrain, x, y, w.crater));
    for (const tank of sim.tanks) {
      if (tank.id === direct) hurt(sim, tank, w.directDamage, "direct");
      else hurt(sim, tank, blastDamage(distanceToTank(tank, x, y), w), "blast");
    }
  } else {
    // Damage first: cover is the ground as it stood when the blast went
    // off, not the hole the blast is about to make in it.
    for (const tank of sim.tanks) {
      if (tank.id === direct) hurt(sim, tank, w.directDamage, "direct");
      else hurt(sim, tank, blastDamage(distanceToTank(tank, x, y) + coverFor(sim.terrain, tank, x, y, sim.rules), w), "blast");
    }
    sim.dirty = unionRect(sim.dirty, carveBlast(sim.terrain, x, y, w.crater, blast.resist));
  }
  checkSupport(sim.terrain, sim.tanks);
}

/** One fixed step. */
export function stepShot(sim: ShotSim): void {
  if (sim.phase === "done") return;
  sim.time += DT;
  if (sim.phase === "flight" && sim.shell) {
    const hit = flightStep(sim.shell, sim.terrain, sim.tanks, sim.windAccel);
    if (hit) {
      sim.shell = null;
      sim.phase = "settle";
      if (hit.kind === "leave") sim.events.push({ t: sim.time, kind: "leave", x: hit.x, y: hit.y });
      else explode(sim, hit.x, hit.y, hit.kind === "tank" ? hit.id : null);
    } else if (sim.time >= MAX_FLIGHT) {
      sim.shell = null;
      sim.phase = "settle";
      sim.events.push({ t: sim.time, kind: "fizzle" });
    }
    return;
  }
  for (const landing of stepTanks(sim.terrain, sim.tanks)) {
    // stepTanks applied the fall damage already; record it as events.
    sim.events.push({ t: sim.time, kind: "land", id: landing.id, distance: landing.distance });
    if (landing.damage > 0) sim.events.push({ t: sim.time, kind: "damage", id: landing.id, amount: landing.damage, cause: "fall" });
  }
  if (sim.tanks.every((t) => !t.falling)) {
    sim.phase = "done";
    for (const tank of sim.tanks) if (tank.health <= 0 && sim.startHealth[tank.id] > 0) sim.events.push({ t: sim.time, kind: "destroyed", id: tank.id });
  }
}

/** Plays whole steps for a frame of `frameDt` seconds; returns the leftover time to carry. */
export function advance(sim: ShotSim, carry: number, frameDt: number): number {
  let acc = carry + frameDt;
  while (acc >= DT && sim.phase !== "done") {
    stepShot(sim);
    acc -= DT;
  }
  return sim.phase === "done" ? 0 : acc;
}

/** Runs a shot to the end at once. The step cap is a guard; real shots finish far sooner. */
export function runShot(sim: ShotSim): ShotSim {
  for (let i = 0; i < 20000 && sim.phase !== "done"; i++) stepShot(sim);
  return sim;
}

/** Total damage each player took in a shot. */
export function damageTaken(sim: ShotSim): number[] {
  const out = sim.tanks.map(() => 0);
  for (const e of sim.events) if (e.kind === "damage") out[e.id] += e.amount;
  return out;
}
