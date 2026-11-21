import { shopItems, type ShopId } from "./armory";
import { solveSteps, traceShot, type Objective, type Solution } from "./ballistics";
import { applyOrders, nearestEmplacement, type DeployOrders } from "./deploy";
import { worldOf, type Observation } from "./observe";
import { weaponIn } from "./rules";
import { deriveSeed, makeRng, type Rng } from "./rng";
import { blastDamage, startShot, stepShot, type Aim, type Impact, type ShotSim } from "./shot";
import { distanceToTank, type PlayerId } from "./tanks";
import type { Weapon } from "./weapons";

/*
 * The computer player (Phase 6a: finding and making sensible attacks).
 *
 * It sees only an Observation (observe.ts): what a person at the screen
 * sees. Each turn it
 *   1. reads the wind, more or less well;
 *   2. for each weapon it would consider, searches aims with the solver
 *      (ballistics.ts) for different arcs that come down on the enemy;
 *   3. plays its best few aims out in full on a copy of the visible field
 *      (the game's own shot code: blasts, cover, boring, crumbling, falls)
 *      and scores what they'd do;
 *   4. picks one, and its hand shakes a little as it fires.
 * Strength comes from a level, 1-10, as in Pool: every number moves
 * smoothly from 1 to 10. In 6a the levels differ in how widely they search,
 * which weapons they think of, how well they read the wind and how steady
 * their aim is; tactics, the economy and deployment come in later phases.
 *
 * Deterministic: the same Observation, profile and seed always give the
 * same plan. Work is counted in tries and whole shots, never in time, so a
 * slow phone decides exactly what a fast one does; planTurnSliced spreads
 * that same work over frames.
 *
 * A plan is only ever a list of the moves a person could make (buys, then
 * a shot); the match carries it out through its usual functions, so it is
 * logged and saved like a person's turn.
 */

export type Level = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
export const LEVELS: readonly Level[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/** Which weapons a planner thinks of: the first basic weapon only, every basic weapon, or those plus the premium rounds it holds. */
export type WeaponScope = "first" | "basic" | "all";

/**
 * How a computer player plays. `profile(level)` gives the numbers for a
 * level; any of them can be overridden (later: Practice Mode settings and
 * the fixed test opponents in baselines.ts).
 */
export interface Profile {
  /** Aim tries per weapon. */
  tries: number;
  /** Different arcs refined per weapon. */
  arcs: number;
  /** Whole shots played out to compare candidates, across all weapons. */
  fullShots: number;
  weapons: WeaponScope;
  /** How badly it may misread the wind at first, as a fraction of it; it reads it better with each shot it fires (see believedWind). */
  windError: number;
  /** Standard deviation of the aim as fired, in degrees and points of power. */
  angleNoise: number;
  powerNoise: number;
  /**
   * Aims tried around each candidate, shaken as its own hand and eye would
   * shake them, to judge how forgiving the shot is (see `reliability`).
   */
  steadiness: number;
  /**
   * How loosely it picks among good candidates, in points of score:
   * 0 always takes the best. It only ever picks among candidates that score
   * at least half the best, so a loose pick is a lesser good shot, never a
   * silly one.
   */
  pickNoise: number;
}

/** The numbers for a level. Every one moves smoothly from 1 to 10. */
export function profile(level: Level): Profile {
  const weak = (10 - level) / 9; // 1 at level 1, 0 at level 10
  return {
    tries: Math.round(140 - 90 * weak), // 50 .. 140
    arcs: level >= 7 ? 3 : level >= 3 ? 2 : 1,
    fullShots: Math.round(12 - 9 * weak), // 3 .. 12
    weapons: level <= 2 ? "first" : level <= 5 ? "basic" : "all",
    windError: 0.45 * weak,
    angleNoise: 0.35 + 1.6 * weak ** 1.5,
    powerNoise: 0.4 + 2.2 * weak ** 1.5,
    pickNoise: 8 * weak,
    steadiness: 8,
  };
}

/** What a shot would do, played out on a copy of the visible field. */
export interface Outcome {
  /** Damage to the enemy and to itself. */
  dealt: number;
  taken: number;
  kill: boolean;
  suicide: boolean;
}

export interface Candidate {
  weapon: string;
  aim: Aim;
  /** The solver's miss distance for this aim (cells; 0 is on the tank). */
  miss: number;
  outcome: Outcome | null;
  /**
   * 0-1: how much of the shot's damage it can count on with its own shaky
   * hand and imperfect read of the wind (1 for a steady hand). A Spike's
   * small blast punishes a near miss far more than a Mortar's.
   */
  reliability: number;
  score: number | null;
}

export interface TurnPlan {
  /** Bought first, in order (none in 6a). */
  buys: ShopId[];
  /** Then the turn's action. */
  action: { kind: "shot"; weapon: string; aim: Aim };
  /** The aim it meant before its hand shook. */
  intended: Aim;
  /** True if no search result was usable and it fell back on a plain shot at the enemy. */
  fallback: boolean;
  /** What it expected the chosen shot to do (null for a fallback). */
  expected: Outcome | null;
  /** The wind it believed in. */
  wind: number;
  /** Work done: aim tries and whole shots played out. */
  tries: number;
  shots: number;
  /** Every candidate it considered, best first (for tests and reports). */
  candidates: Candidate[];
}

/** Stops a plan early (keeping the best so far); only the sliced runner's time guard sets it. */
export interface PlanControl {
  stop: boolean;
}

/** Simulated seconds of a whole shot between yields. */
const STEPS_PER_YIELD = 120;

/**
 * Score of an outcome: the damage it can count on (see Candidate.reliability),
 * and much more against harming itself. A miss's distance only breaks ties.
 */
export function scoreOutcome(o: Outcome, miss: number, reliability = 1): number {
  return reliability * (o.dealt + (o.kill ? 60 : 0)) - 1.6 * o.taken - (o.suicide ? 250 : 0) - 0.02 * Math.min(miss, 500);
}

function enemyOf(obs: Observation): PlayerId {
  return obs.me === 0 ? 1 : 0;
}

/** How far an impact is from hitting the enemy: 0 on the tank; flying off or hitting itself is far worse than any miss. */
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

/** Weapons this planner considers now: those with damage, that it may fire. */
export function weaponsFor(obs: Observation, scope: WeaponScope): Weapon[] {
  const basic = obs.rules.arsenal;
  const list: Weapon[] = scope === "first" ? [basic[0]] : [...basic];
  if (scope === "all" && obs.rules.armory) {
    for (const a of obs.rules.armory) if ((obs.ammo[obs.me][a.id] ?? 0) > 0) list.push(a.weapon);
  }
  // A Dirt Bomb does no damage: never an attack.
  return list.filter((w) => !w.mound && (w.damage > 0 || (w.split?.fragment.damage ?? 0) > 0));
}

/** How much of its first misreading of the wind is left after each of its own shots: it gets its eye in. */
export const WIND_LEARNING = 0.7;

/** Shots `player` has fired so far (Player 1 fires on even turns). */
export function shotsFired(obs: Observation): number {
  return obs.me === 0 ? Math.ceil(obs.turnNumber / 2) : Math.floor(obs.turnNumber / 2);
}

/** The wind as this player reads it: misjudged by up to `error` of its strength, less with each shot it has fired. */
export function believedWind(obs: Observation, error: number, rng: Rng): number {
  return obs.wind * (1 + error * WIND_LEARNING ** shotsFired(obs) * (rng() * 2 - 1));
}

function gauss(rng: Rng): number {
  const u = Math.max(rng(), 1e-9);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

/** Rough damage to the enemy where a shell first comes down (no cover): enough to compare near misses. */
function roughDamage(impact: Impact | null, weapon: Weapon, obs: Observation): number {
  if (!impact || impact.kind === "leave") return 0;
  const enemy = enemyOf(obs);
  if (impact.kind === "tank") return impact.id === enemy ? weapon.directDamage : 0;
  const w = weapon.split ? weapon.split.fragment : weapon;
  return blastDamage(distanceToTank(obs.tanks[enemy], impact.x, impact.y), w);
}

/**
 * How much of an aim's damage survives this player's own shake: the rough
 * damage of aims shaken as it would shake them (angle, power, and the wind
 * misread by as much as it still might) over that of the aim itself.
 * Flight-only tries, so cheap; deterministic for a given rng.
 */
export function reliability(obs: Observation, prof: Profile, weapon: Weapon, aim: Aim, wind: number, rng: Rng): { value: number; tries: number } {
  const n = prof.steadiness;
  const windSpread = Math.abs(obs.wind) * prof.windError * WIND_LEARNING ** shotsFired(obs);
  if (n <= 0 || (prof.angleNoise <= 0.05 && prof.powerNoise <= 0.05 && windSpread <= 0.05)) return { value: 1, tries: 0 };
  const centre = roughDamage(traceShot(obs.terrain, obs.tanks, obs.me, aim, weapon, wind), weapon, obs);
  if (centre <= 0) return { value: 1, tries: 1 };
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const shaken: Aim = {
      angle: Math.max(0, Math.min(180, Math.round(aim.angle + gauss(rng) * prof.angleNoise))),
      power: Math.max(1, Math.min(100, Math.round(aim.power + gauss(rng) * prof.powerNoise))),
    };
    sum += roughDamage(traceShot(obs.terrain, obs.tanks, obs.me, shaken, weapon, wind + windSpread * (rng() * 2 - 1)), weapon, obs);
  }
  return { value: Math.min(1, sum / n / centre), tries: n + 1 };
}

/** A whole shot on a copy of the visible field, in steps; returns what it did. */
function* playOut(obs: Observation, weapon: Weapon, aim: Aim, wind: number): Generator<void, Outcome> {
  const w = worldOf(obs);
  const sim: ShotSim = startShot(w.terrain, w.tanks, obs.me, aim, wind, weapon, obs.rules);
  let n = 0;
  while (sim.phase !== "done" && n < 20000) {
    stepShot(sim);
    if (++n % STEPS_PER_YIELD === 0) yield;
  }
  const enemy = enemyOf(obs);
  let dealt = 0;
  let taken = 0;
  for (const e of sim.events) {
    if (e.kind !== "damage") continue;
    if (e.id === enemy) dealt += e.amount;
    else taken += e.amount;
  }
  return { dealt, taken, kill: w.tanks[enemy].health <= 0, suicide: w.tanks[obs.me].health <= 0 };
}

/** A plain shot at the enemy that needs no search: always legal (the first basic weapon is always held). */
export function fallbackAim(obs: Observation): Aim {
  const me = obs.tanks[obs.me];
  const enemy = obs.tanks[enemyOf(obs)];
  return { angle: enemy.x >= me.x ? 45 : 135, power: 70 };
}

/** The plan, as steps: it yields often (see TRIES_PER_YIELD, STEPS_PER_YIELD) and returns the plan. */
export function* planTurnSteps(obs: Observation, prof: Profile, seed: number, ctl: PlanControl = { stop: false }): Generator<void, TurnPlan> {
  const rng = makeRng(deriveSeed(seed, 77));
  const wind = believedWind(obs, prof.windError, rng);
  const weapons = weaponsFor(obs, prof.weapons);
  const objective = strikeObjective(obs);
  let tries = 0;
  let shots = 0;

  // 1-2. Aims for each weapon.
  const found: { weapon: Weapon; sol: Solution }[][] = [];
  for (const weapon of weapons) {
    if (ctl.stop) break;
    const r = yield* solveSteps({ terrain: obs.terrain, tanks: obs.tanks, shooter: obs.me, weapon, wind, objective, budget: prof.tries, arcs: prof.arcs });
    tries += r.tries;
    found.push(r.solutions.filter((s) => s.cost < 3000).map((sol) => ({ weapon, sol })));
  }

  // 3. Play the best out in full: each weapon's best arc first, then the next arcs, closest first within a round.
  const order: { weapon: Weapon; sol: Solution }[] = [];
  for (let round = 0; found.some((f) => f.length > round); round++) {
    order.push(...found.flatMap((f) => (f[round] ? [f[round]] : [])).sort((a, b) => a.sol.cost - b.sol.cost));
  }
  const candidates: Candidate[] = [];
  for (const { weapon, sol } of order) {
    if (shots >= prof.fullShots || ctl.stop) {
      candidates.push({ weapon: weapon.id, aim: sol.aim, miss: sol.cost, outcome: null, reliability: 1, score: null });
      continue;
    }
    const outcome = yield* playOut(obs, weapon, sol.aim, wind);
    shots += 1;
    const rel = outcome.dealt > 0 ? reliability(obs, prof, weapon, sol.aim, wind, rng) : { value: 1, tries: 0 };
    tries += rel.tries;
    yield;
    candidates.push({ weapon: weapon.id, aim: sol.aim, miss: sol.cost, outcome, reliability: rel.value, score: scoreOutcome(outcome, sol.cost, rel.value) });
  }
  candidates.sort((a, b) => (b.score ?? -Infinity) - (a.score ?? -Infinity));

  const scored = candidates.filter((c) => c.score !== null);
  if (scored.length === 0) {
    // Nothing usable: a plain shot with the first basic weapon (an unscored search result, if any, beats a guess).
    const first = obs.rules.arsenal[0].id;
    const near = candidates.find((c) => c.weapon === first);
    const aim = near ? near.aim : fallbackAim(obs);
    return { buys: [], action: { kind: "shot", weapon: first, aim }, intended: aim, fallback: true, expected: null, wind, tries, shots, candidates };
  }

  // 4. Pick: the best, or (looser hands) another good one.
  const best = scored[0].score!;
  const floor = best > 0 ? best / 2 : best;
  const pool = scored.filter((c) => c.score! >= floor);
  let pick = pool[0];
  if (prof.pickNoise > 0 && pool.length > 1) {
    let top = -Infinity;
    for (const c of pool) {
      const g = c.score! / prof.pickNoise - Math.log(-Math.log(Math.max(rng(), 1e-12)));
      if (g > top) {
        top = g;
        pick = c;
      }
    }
  }
  const fired: Aim = {
    angle: Math.max(0, Math.min(180, Math.round(pick.aim.angle + gauss(rng) * prof.angleNoise))),
    power: Math.max(1, Math.min(100, Math.round(pick.aim.power + gauss(rng) * prof.powerNoise))),
  };
  return { buys: [], action: { kind: "shot", weapon: pick.weapon, aim: fired }, intended: pick.aim, fallback: false, expected: pick.outcome, wind, tries, shots, candidates };
}

/** The whole plan at once (tests, reports, the headless match runner). */
export function planTurn(obs: Observation, prof: Profile, seed: number): TurnPlan {
  const g = planTurnSteps(obs, prof, seed);
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
}

export interface SlicedStats {
  /** Wall time from start to plan, and the main-thread time actually used. */
  wallMs: number;
  busyMs: number;
  slices: number;
  longestSliceMs: number;
  /** True if the time guard cut the plan short (it then holds the best found so far). */
  cutShort: boolean;
}

export interface SliceOptions {
  /** Main-thread time per slice before giving the browser a turn. */
  sliceMs?: number;
  /** A guard: past this, finish with the best so far. Never reached by normal plans (see the Phase 6a measurements). */
  limitMs?: number;
  now?: () => number;
  /** How to give the browser a turn (a 0 ms timeout by default). */
  pause?: () => Promise<void>;
}

/**
 * Gives the browser a turn to draw and handle input. A message to ourselves
 * rather than a 0 ms timeout: browsers hold repeated timeouts back to 4 ms
 * each, which made a sliced plan take nearly twice its working time.
 */
export function yieldToBrowser(): Promise<void> {
  if (typeof MessageChannel === "undefined") return new Promise((resolve) => setTimeout(resolve, 0));
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => {
      ch.port1.close();
      resolve();
    };
    ch.port2.postMessage(null);
  });
}

/**
 * The same plan spread over frames: it works for up to `sliceMs`, then lets
 * the browser draw. Slicing never changes the plan; only the time guard
 * can, and normal plans finish long before it.
 */
export async function planTurnSliced(obs: Observation, prof: Profile, seed: number, opts: SliceOptions = {}): Promise<{ plan: TurnPlan; stats: SlicedStats }> {
  const sliceMs = opts.sliceMs ?? 6;
  const limitMs = opts.limitMs ?? 5000;
  const now = opts.now ?? (() => performance.now());
  const pause = opts.pause ?? yieldToBrowser;
  const ctl: PlanControl = { stop: false };
  const g = planTurnSteps(obs, prof, seed, ctl);
  const t0 = now();
  const stats: SlicedStats = { wallMs: 0, busyMs: 0, slices: 0, longestSliceMs: 0, cutShort: false };
  for (;;) {
    const s = now();
    let r = g.next();
    while (!r.done && now() - s < sliceMs) r = g.next();
    const used = now() - s;
    stats.slices += 1;
    stats.busyMs += used;
    stats.longestSliceMs = Math.max(stats.longestSliceMs, used);
    if (r.done) {
      stats.wallMs = now() - t0;
      return { plan: r.value, stats };
    }
    if (!ctl.stop && now() - t0 > limitMs) {
      ctl.stop = true;
      stats.cutShort = true;
    }
    await pause();
  }
}

/**
 * Why these round 0 orders couldn't all be carried out from what this
 * player can see, or null if they could: the same check the match makes
 * (deploy.ts applyOrders), on a scratch copy of the visible field.
 */
export function ordersProblem(obs: Observation, orders: DeployOrders): string | null {
  if (!obs.rules.deployment) return "There's no deployment in this match.";
  const w = worldOf(obs);
  const camp = {
    terrain: w.terrain,
    tanks: w.tanks,
    purse: [obs.purse[0], obs.purse[1]] as [number, number],
    spent: [0, 0] as [number, number],
    stock: [{ ...obs.stock[0] }, { ...obs.stock[1] }] as Observation["stock"],
    ammo: [{ ...obs.ammo[0] }, { ...obs.ammo[1] }] as Observation["ammo"],
  };
  return applyOrders(camp, obs.rules.deployment, shopItems(obs.rules), obs.me, orders)?.reason ?? null;
}

/** Round 0 for 6a: set up where the tank stands (or the nearest place it can), build nothing, keep the gems. */
export function simpleDeployment(obs: Observation): DeployOrders {
  const me = obs.tanks[obs.me];
  const x = Math.round(me.x);
  const at = obs.rules.deployment ? nearestEmplacement(obs.terrain, obs.rules.deployment, obs.me, x) : null;
  return { x: at ?? x, actions: [] };
}

/** A weapon in these rules by id (for reports). */
export function weaponNamed(obs: Observation, id: string): Weapon | undefined {
  return weaponIn(obs.rules, id);
}
