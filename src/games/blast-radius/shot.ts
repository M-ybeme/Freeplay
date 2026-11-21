import { raiseMound } from "./mound";
import { CLASSIC_RULES, type Rules } from "./rules";
import { DT, checkSupport, distanceToTank, muzzle, nearestPointOnTank, stepTanks, tankContains, type PlayerId, type Tank } from "./tanks";
import { AIR, carveBlast, carveCapsule, carveCircle, cellAt, collapseLoose, coverBetween, isSolid, unionRect, type Rect, type Terrain } from "./terrain";
import { STANDARD_SHELL, type Weapon } from "./weapons";

/*
 * One shot, from launch until everything it set off has stopped: every
 * projectile's flight (a Scatter shell becomes five fragments, a Spike
 * bores into the ground), each explosion and its damage, the holes they
 * leave, and any tank that then falls (with fall damage). The turn only
 * moves on once a shot is `done`: every projectile gone, every tank still.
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
/** Radius of the tunnel a boring projectile leaves behind it. */
export const BORE_RADIUS = 2;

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
  /** What it is; the shot's weapon if not given. */
  weapon?: Weapon;
  /** Wind on it as an acceleration, cells/s²; the shot's if not given. */
  windAccel?: number;
  /** Its place in a Scatter fan (0 = leftmost), for fragments. */
  frag?: number;
  /** While boring through ground: path cost left, and where the tunnel began. */
  bore?: { left: number; fromX: number; fromY: number };
}

export const DAMAGE_CAUSES = ["direct", "blast", "fall"] as const;
export type DamageCause = (typeof DAMAGE_CAUSES)[number];

export type ShotEvent =
  | { t: number; kind: "launch"; x: number; y: number }
  | { t: number; kind: "explode"; x: number; y: number; radius: number; direct: PlayerId | null; frag?: number }
  | { t: number; kind: "split"; x: number; y: number; count: number }
  | { t: number; kind: "bore"; x0: number; y0: number; x1: number; y1: number }
  | { t: number; kind: "damage"; id: PlayerId; amount: number; cause: DamageCause }
  | { t: number; kind: "land"; id: PlayerId; distance: number }
  | { t: number; kind: "leave"; x: number; y: number }
  | { t: number; kind: "fizzle" }
  /** A Dirt Bomb's mound (rules 9+): how many cells of soil it laid, and where it landed. */
  | { t: number; kind: "mound"; x: number; y: number; cells: number }
  /** Ground cut off from the floor crumbled away (rules 5+): how many cells, and roughly where. */
  | { t: number; kind: "collapse"; cells: number; x: number; y: number }
  | { t: number; kind: "destroyed"; id: PlayerId };

export interface ShotSim {
  terrain: Terrain;
  tanks: Tank[];
  weapon: Weapon;
  /** The rules the match is played with: how blasts treat materials. */
  rules: Rules;
  /** Wind strength (-MAX_WIND to MAX_WIND) and, for the shot's weapon, as an acceleration, cells/s². */
  wind: number;
  windAccel: number;
  /** Everything still in flight (or boring), in a fixed order. */
  shells: Shell[];
  time: number;
  phase: "flight" | "settle" | "done";
  events: ShotEvent[];
  /** Terrain changed since the renderer last took it. */
  dirty: Rect | null;
  /** Health at launch, to report who was destroyed by this shot. */
  startHealth: number[];
  /** Cells that crumbled for want of support (rules 5+): gems in them fall away, lost, rather than being collected. */
  crumbled: Set<number>;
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
    wind,
    windAccel: wind * WIND_ACCEL * weapon.windScale,
    shells: [shell],
    time: 0,
    phase: "flight",
    events: [{ t: 0, kind: "launch", x: shell.x, y: shell.y }],
    dirty: null,
    startHealth: tanks.map((t) => t.health),
    crumbled: new Set(),
  };
}

/** A sim with nothing in flight: ground already changed, tanks settling (the debug tools use this). */
export function startSettle(terrain: Terrain, tanks: Tank[], rules: Rules = CLASSIC_RULES): ShotSim {
  checkSupport(terrain, tanks);
  return { terrain, tanks, weapon: STANDARD_SHELL, rules, wind: 0, windAccel: 0, shells: [], time: 0, phase: "settle", events: [], dirty: null, startHealth: tanks.map((t) => t.health), crumbled: new Set() };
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

/** Hard ground's resistance as a weapon with `pierce` feels it. */
function felt(resist: readonly number[], pierce = 0): readonly number[] {
  return pierce > 0 ? resist.map((r) => r * (1 - pierce)) : resist;
}

function explode(sim: ShotSim, x: number, y: number, direct: PlayerId | null, w: Weapon = sim.weapon, frag?: number): void {
  const blast = sim.rules.blast;
  sim.events.push(frag === undefined ? { t: sim.time, kind: "explode", x, y, radius: w.crater, direct } : { t: sim.time, kind: "explode", x, y, radius: w.crater, direct, frag });
  if (w.mound) {
    // No blast at all: no damage, nothing cut, so nothing can crumble. Soil only fills open air (mound.ts).
    const raised = raiseMound(sim.terrain, sim.tanks, x, y, w.mound);
    sim.dirty = unionRect(sim.dirty, raised.changed);
    sim.events.push({ t: sim.time, kind: "mound", x, y, cells: raised.cells });
  } else if (!blast) {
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
    cut(sim, carveBlast(sim.terrain, x, y, w.crater, felt(blast.resist, w.pierce)));
  }
  checkSupport(sim.terrain, sim.tanks);
}

/** Ground a blast or a bore has just cut away; under rules with support, whatever that cut loose crumbles. */
function cut(sim: ShotSim, changed: Rect | null): void {
  sim.dirty = unionRect(sim.dirty, changed);
  if (!sim.rules.collapse || !changed) return;
  const fell = collapseLoose(sim.terrain, changed, undefined, sim.crumbled);
  if (fell.cells === 0) return;
  sim.dirty = unionRect(sim.dirty, fell.changed);
  const r = fell.changed!;
  sim.events.push({ t: sim.time, kind: "collapse", cells: fell.cells, x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 });
}

/** One step for one projectile: what's still flying afterwards (none, itself, or its fragments). */
function stepProjectile(sim: ShotSim, shell: Shell): Shell[] {
  const w = shell.weapon ?? sim.weapon;
  if (shell.bore) return boreStep(sim, shell, w);
  const vy0 = shell.vy;
  const hit = flightStep(shell, sim.terrain, sim.tanks, shell.windAccel ?? sim.windAccel);
  if (hit) {
    if (hit.kind === "leave") {
      sim.events.push({ t: sim.time, kind: "leave", x: hit.x, y: hit.y });
      return [];
    }
    if (hit.kind === "ground" && w.bore) {
      shell.x = hit.x;
      shell.y = hit.y;
      shell.bore = { left: w.bore, fromX: hit.x, fromY: hit.y };
      return [shell];
    }
    explode(sim, hit.x, hit.y, hit.kind === "tank" ? hit.id : null, w, shell.frag);
    return [];
  }
  // At the top of its arc (it stops rising), a Scatter shell splits.
  if (w.split && vy0 <= 0 && shell.vy > 0) return split(sim, shell, w.split);
  return [shell];
}

/** A Scatter shell becomes a fan of fragments where it is (see Weapon.split). */
function split(sim: ShotSim, shell: Shell, s: NonNullable<Weapon["split"]>): Shell[] {
  sim.events.push({ t: sim.time, kind: "split", x: shell.x, y: shell.y, count: s.count });
  // Across the path: at right angles to the way the shell is going.
  const speed = Math.hypot(shell.vx, shell.vy) || 1;
  const nx = -shell.vy / speed;
  const ny = shell.vx / speed;
  const out: Shell[] = [];
  for (let k = 0; k < s.count; k++) {
    const kick = (k - (s.count - 1) / 2) * s.spread;
    out.push({
      x: shell.x,
      y: shell.y,
      vx: shell.vx + kick * nx,
      vy: shell.vy + kick * ny,
      owner: shell.owner,
      armed: true,
      weapon: s.fragment,
      windAccel: sim.wind * WIND_ACCEL * s.fragment.windScale,
      frag: k,
    });
  }
  return out;
}

/**
 * A step of boring through the ground: it keeps moving (gravity, but no
 * wind underground), paying each cell's cost from what it has left, and
 * bursts when that runs out, at the field's floor, or on reaching a tank.
 * If it comes out into the open it flies on, its speed cut in proportion
 * to what it spent. Its path is measured on the ground as it was; the
 * tunnel is cut once the bore is over.
 */
function boreStep(sim: ShotSim, shell: Shell, w: Weapon): Shell[] {
  const bore = shell.bore!;
  const t = sim.terrain;
  const resist = felt(sim.rules.blast?.resist ?? [], w.pierce);
  shell.vy += GRAVITY * DT;
  const x0 = shell.x;
  const y0 = shell.y;
  const x1 = x0 + shell.vx * DT;
  const y1 = y0 + shell.vy * DT;
  const len = Math.hypot(x1 - x0, y1 - y0);
  const n = Math.max(1, Math.ceil(len * 2));
  const cutTunnel = (x: number, y: number) => {
    sim.events.push({ t: sim.time, kind: "bore", x0: bore.fromX, y0: bore.fromY, x1: x, y1: y });
    cut(sim, carveCapsule(t, bore.fromX, bore.fromY, x, y, BORE_RADIUS));
  };
  for (let i = 1; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    const y = y0 + ((y1 - y0) * i) / n;
    if (x < -LEAVE_MARGIN || x > t.w + LEAVE_MARGIN) {
      cutTunnel(x, y);
      sim.events.push({ t: sim.time, kind: "leave", x, y });
      return [];
    }
    for (const tank of sim.tanks) {
      if (tank.id === shell.owner && !shell.armed) continue;
      if (tankContains(tank, x, y, SHELL_RADIUS)) {
        cutTunnel(x, y);
        explode(sim, x, y, tank.id, w, shell.frag);
        return [];
      }
    }
    if (y >= t.h) {
      cutTunnel(x, t.h - 0.5);
      explode(sim, x, t.h - 0.5, null, w, shell.frag);
      return [];
    }
    const m = cellAt(t, x, y);
    if (m === AIR) {
      // Through: out into the open, slowed.
      cutTunnel(x, y);
      const k = Math.max(0, bore.left) / w.bore!;
      shell.vx *= k;
      shell.vy *= k;
      shell.x = x;
      shell.y = y;
      shell.bore = undefined;
      return [shell];
    }
    bore.left -= (len / n) * (1 + (resist[m] ?? 0));
    if (bore.left <= 0) {
      cutTunnel(x, y);
      explode(sim, x, y, null, w, shell.frag);
      return [];
    }
  }
  shell.x = x1;
  shell.y = y1;
  return [shell];
}

/** One fixed step. */
export function stepShot(sim: ShotSim): void {
  if (sim.phase === "done") return;
  sim.time += DT;
  if (sim.phase === "flight") {
    // Each projectile in turn, in a fixed order; a blast changes the ground
    // for the ones after it in the same step. Fragments take their
    // carrier's place in the order.
    const next: Shell[] = [];
    for (const shell of sim.shells) for (const s of stepProjectile(sim, shell)) next.push(s);
    sim.shells = next;
    if (sim.shells.length === 0) sim.phase = "settle";
    else if (sim.time >= MAX_FLIGHT) {
      sim.shells = [];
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
