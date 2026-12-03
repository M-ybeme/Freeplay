import { shopItems, type AmmoId, type ShopId } from "./armory";
import { solveSteps, traceShot, type Solution, type TraceCache } from "./ballistics";
import { applyOrders, nearestEmplacement, type DeployOrders } from "./deploy";
import { applyBuild, defaultSpot, enemySide, planBuild, type FortId } from "./fortify";
import { settleGems } from "./gems";
import { worldOf, type Observation, type World } from "./observe";
import { weaponIn } from "./rules";
import { fallDamageBelow, pointObjective, protection, sideOfUs, strikeObjective, tacticalTargets, type Target, type TargetKind } from "./tactics";
import { deriveSeed, makeRng, type Rng } from "./rng";
import { blastDamage, coverFor, startShot, stepShot, type Aim, type Impact, type ShotSim } from "./shot";
import { distanceToTank, MAX_FALL_DAMAGE, type PlayerId } from "./tanks";
import type { Weapon } from "./weapons";

/*
 * The computer player (Phase 6a: finding and making sensible attacks;
 * Phase 6b: tactics, below).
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
 * Phase 6b adds tactics (planTacticalSteps), only when the position calls
 * for them. It always starts with 6a's direct attack on the tank, scored
 * by what it can expect: the damage its shaky hand can count on, its
 * chance of a kill, and a premium round's worth if it fires one. If the
 * enemy is in the open and that attack works, that's the plan. Only when
 * something public says a direct attack isn't the whole story (the enemy
 * is under real cover, the best direct shot does little, the enemy stands
 * on a thin crust over a hollow, or it holds a round that cuts cover) does
 * it also aim at the cover round the tank and the ground under it
 * (tactics.ts), and think through its own next shot and the enemy's reply
 * for its best few candidates (the reply only as a risk of being killed).
 * Cutting cover earns nothing by itself; it
 * counts only through the next shot it makes possible, and an alternative
 * to the direct attack must beat it clearly (TACTIC_MARGIN), not by a
 * guess's worth. How much of that a level does is separate from how well
 * it aims.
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
  /** Phase 6b tactics; false plays exactly as Phase 6a did (kept to compare against). */
  tactics: boolean;
  /** Aim tries per weapon (its grid, under tactics). */
  tries: number;
  /** Different arcs refined per weapon. */
  arcs: number;
  /** Whole shots played out to compare candidates, across all weapons (the direct attack). */
  fullShots: number;
  /** Tactics: more whole shots, when the position calls for tactics (other targets, more arcs). */
  tacticalShots: number;
  /** Tactics: only think tactically when the position calls for it (see tacticalReasons). False: always. */
  gate: boolean;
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
  /** Tactics: how many cover directions it looks along (tactics.ts COVER_RAYS). */
  rays: number;
  /** Tactics: whether it thinks of blasting the ground from under the enemy. */
  undermine: boolean;
  /** Tactics: tries refining each target, for each of the two weapons whose grids came nearest it. */
  targetTries: number;
  /** Tactics: how many of its best candidates it thinks a turn further for (its next shot). 0: this shot alone. */
  followUps: number;
  /** Tactics: whether it also thinks through the enemy's reply to those candidates. */
  replies: boolean;
  /** Tactics: tries for each of those follow-up or reply searches. */
  probeTries: number;
  /** Economy (Phase 6d): whether gems count in its sums at all: what a shot mines, what a round or structure costs in gems it could have kept. */
  economy: boolean;
  /** Economy: how many visible gem deposits it thinks of aiming at (0: it only mines by accident). */
  mineTargets: number;
  /** Economy: whether it thinks of buying a premium round to fire this turn. */
  buyAmmo: boolean;
  /** Economy: how many kinds of fortification it thinks of building (0: it never builds). */
  buildOptions: number;
  /** Round 0 (Phase 6e): how many places in its territory it compares for setting up (0: it sets up where it stands and keeps its gems). */
  deploySpots: number;
  /** Round 0: whether it thinks of spending its starting gems (structures, rounds) rather than keeping them all. */
  deployKits: boolean;
}

/** The numbers for a level. Every one moves smoothly from 1 to 10; aiming (wind, hand) and tactics (what it thinks of) are separate sets. */
export function profile(level: Level): Profile {
  const weak = (10 - level) / 9; // 1 at level 1, 0 at level 10
  return {
    tactics: true,
    // Search and aim: as in 6a.
    tries: Math.round(140 - 90 * weak), // 50 .. 140
    arcs: level >= 7 ? 3 : level >= 3 ? 2 : 1,
    windError: 0.45 * weak,
    // Hand noise eases off more evenly than 6a's weak ** 1.5, which left levels 9 and 10 nearly the same player (Phase 6f,
    // 72 matches: L10 v L9 49% with 1.5, 58% with 1.2; every adjacent pair then 55% or more).
    angleNoise: 0.35 + 1.6 * weak ** 1.2,
    powerNoise: 0.4 + 2.2 * weak ** 1.2,
    pickNoise: 8 * weak,
    steadiness: 8,
    // What it thinks of. Every level uses every basic weapon and any premium round it holds.
    weapons: level <= 2 ? "basic" : "all",
    // The direct attack plays out as many shots as 6a; tactics, when called for, up to 8 more.
    fullShots: Math.round(12 - 9 * weak), // 3 .. 12
    tacticalShots: Math.round(8 - 7 * weak), // 1 .. 8
    gate: true,
    rays: [1, 1, 2, 2, 3, 3, 4, 4, 5, 5][level - 1],
    undermine: level >= 3,
    targetTries: Math.round(30 - 18 * weak), // 12 .. 30
    followUps: [0, 0, 1, 2, 2, 3, 3, 4, 4, 5][level - 1],
    replies: level >= 7,
    probeTries: Math.round(36 - 12 * weak), // 24 .. 36
    // The economy: levels 1-2 just attack; 3-4 see simple mining and buying; from 5 it also weighs building against attacking, and looks at more options as it goes up.
    economy: level >= 3,
    mineTargets: [0, 0, 1, 1, 2, 2, 3, 3, 4, 4][level - 1],
    buyAmmo: level >= 3,
    buildOptions: [0, 0, 0, 0, 1, 1, 2, 2, 3, 3][level - 1],
    // Round 0: levels 1-2 set up where they stand; from 3 it compares places, from 4 what to spend its gems on.
    deploySpots: [0, 0, 3, 3, 4, 4, 5, 5, 6, 6][level - 1],
    deployKits: level >= 4,
  };
}

/** Phase 6a's numbers for a level (no tactics), kept so 6b can be measured against it on identical matches. */
export function profile6a(level: Level): Profile {
  const weak = (10 - level) / 9;
  return {
    tactics: false,
    tries: Math.round(140 - 90 * weak),
    arcs: level >= 7 ? 3 : level >= 3 ? 2 : 1,
    fullShots: Math.round(12 - 9 * weak),
    tacticalShots: 0,
    gate: false,
    weapons: level <= 2 ? "first" : level <= 5 ? "basic" : "all",
    windError: 0.45 * weak,
    angleNoise: 0.35 + 1.6 * weak ** 1.5,
    powerNoise: 0.4 + 2.2 * weak ** 1.5,
    pickNoise: 8 * weak,
    steadiness: 8,
    rays: 0,
    undermine: false,
    targetTries: 0,
    followUps: 0,
    replies: false,
    probeTries: 0,
    economy: false,
    mineTargets: 0,
    buyAmmo: false,
    buildOptions: 0,
    deploySpots: 0,
    deployKits: false,
  };
}

/** What a shot would do, played out on a copy of the visible field. */
export interface Outcome {
  /** Damage to the enemy and to itself. */
  dealt: number;
  taken: number;
  /** Of `dealt`, what the enemy took from falling (the ground blasted from under it). */
  fall: number;
  kill: boolean;
  suicide: boolean;
  /** Value of the visible gems it would collect (buried ones it can't know about). */
  mined?: number;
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
  /** Tactics: for a shot that would kill, the chance its shaky hand still kills (1 for a steady hand). */
  killChance?: number;
  score: number | null;
  /** Tactics: what it aimed at, and the kind of aim. */
  target?: string;
  kind?: TargetKind;
  /** Tactics: how much the shot cut the cover round the enemy (see tactics.ts protection). Reported only: it earns no score. */
  progress?: number;
  /** Tactics: the score of this shot alone, before thinking a turn ahead. */
  immediate?: number;
  /** Tactics: its best next shot after this one (damage, plus a kill's worth), if it thought that far. */
  followUp?: number | null;
  /** Tactics: the enemy's best reply after this shot (damage to it), if it thought that far. */
  reply?: number | null;
  /** Tactics: what firing a premium round costs (its price in gems, valued). */
  ammoCost?: number;
  /** Economy: the round bought this turn to fire this shot. */
  buy?: ShopId;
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
  /** Tactics: what the chosen shot aimed at. */
  target?: string;
  kind?: TargetKind;
  /** Tactics: whether it thought tactically this turn, and why (empty: the direct attack was the whole story). */
  tactical?: boolean;
  reasons?: TacticalReason[];
  /** Tactics: the best direct attack's score, for reports (what the tactics had to beat). */
  directBest?: number | null;
  /** Tactics: true if it thought tactically and that changed the shot from the best direct attack on what it does now. */
  changed?: boolean;
  /**
   * Economy: build this instead of firing (after `buys`, which then holds it
   * if it had to be bought). `action` is then the shot it decided against.
   */
  build?: { item: FortId; x: number; score: number; prevented: number };
  /** Economy: what a gem was worth to it this turn, in points of damage. */
  gemWorth?: number;
  /** Economy: how building was weighed this turn, or why it wasn't (for reports). */
  buildCheck?: string;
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

export { strikeObjective };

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

/**
 * Rough damage to the enemy where a shell first comes down: enough to
 * compare near misses. 6a ignores cover; tactics (`cover`, when the enemy
 * is under cover) counts the ground between the blast and the tank as the
 * game does (shot.ts coverFor), so a near miss on a tank down a hole or in
 * a bunker is seen to do little.
 */
function roughDamage(impact: Impact | null, weapon: Weapon, obs: Observation, cover = false): number {
  if (!impact || impact.kind === "leave") return 0;
  const enemy = enemyOf(obs);
  if (impact.kind === "tank") return impact.id === enemy ? weapon.directDamage : 0;
  const w = weapon.split ? weapon.split.fragment : weapon;
  const tank = obs.tanks[enemy];
  return blastDamage(distanceToTank(tank, impact.x, impact.y) + (cover ? coverFor(obs.terrain, tank, impact.x, impact.y, obs.rules) : 0), w);
}

/**
 * How much of an aim's damage survives this player's own shake: the rough
 * damage of aims shaken as it would shake them (angle, power, and the wind
 * misread by as much as it still might) over that of the aim itself.
 * Flight-only tries, so cheap; deterministic for a given rng.
 */
export function reliability(
  obs: Observation,
  prof: Profile,
  weapon: Weapon,
  aim: Aim,
  wind: number,
  rng: Rng,
  /** Tactics: damage past `cap` (the enemy's health) counts for nothing, and, if `cover`, so does the ground in the way. 6a leaves it out. */
  tactics: { cap: number; cover: boolean } | null = null,
): { value: number; tries: number; killChance: number } {
  const cap = tactics?.cap ?? Infinity;
  const cover = tactics?.cover ?? false;
  const n = prof.steadiness;
  const windSpread = Math.abs(obs.wind) * prof.windError * WIND_LEARNING ** shotsFired(obs);
  if (n <= 0 || (prof.angleNoise <= 0.05 && prof.powerNoise <= 0.05 && windSpread <= 0.05)) return { value: 1, tries: 0, killChance: 1 };
  const centre = Math.min(cap, roughDamage(traceShot(obs.terrain, obs.tanks, obs.me, aim, weapon, wind), weapon, obs, cover));
  if (centre <= 0) return { value: 1, tries: 1, killChance: 1 };
  let sum = 0;
  let asGood = 0;
  for (let i = 0; i < n; i++) {
    const shaken: Aim = {
      angle: Math.max(0, Math.min(180, Math.round(aim.angle + gauss(rng) * prof.angleNoise))),
      power: Math.max(1, Math.min(100, Math.round(aim.power + gauss(rng) * prof.powerNoise))),
    };
    const d = Math.min(cap, roughDamage(traceShot(obs.terrain, obs.tanks, obs.me, shaken, weapon, wind + windSpread * (rng() * 2 - 1)), weapon, obs, cover));
    sum += d;
    // As good as the aim itself (for a killing aim: a kill too, when the rough damage alone reaches the enemy's health).
    if (d >= centre) asGood += 1;
  }
  return { value: Math.min(1, sum / n / centre), tries: n + 1, killChance: asGood / n };
}

/**
 * The aim as its hand fires it. The shake has its own random stream (and the
 * loose pick another), apart from the planning's, so two planners that choose
 * the same aim with the same seed fire exactly the same shot: comparisons
 * between them are paired.
 */
export function shaken(aim: Aim, prof: Profile, seed: number): Aim {
  const hand = makeRng(deriveSeed(seed, 78));
  return {
    angle: Math.max(0, Math.min(180, Math.round(aim.angle + gauss(hand) * prof.angleNoise))),
    power: Math.max(1, Math.min(100, Math.round(aim.power + gauss(hand) * prof.powerNoise))),
  };
}

/** A whole shot on a copy of the visible field, in steps; returns what it did. */
function* playOut(obs: Observation, weapon: Weapon, aim: Aim, wind: number): Generator<void, Outcome> {
  return (yield* playOutWorld(obs, weapon, aim, wind)).outcome;
}

/** The same, also returning the field as the shot left it. */
function* playOutWorld(obs: Observation, weapon: Weapon, aim: Aim, wind: number): Generator<void, { outcome: Outcome; world: World }> {
  const w = worldOf(obs);
  const sim: ShotSim = startShot(w.terrain, w.tanks, obs.me, aim, wind, weapon, obs.rules);
  let n = 0;
  let events = 0;
  while (sim.phase !== "done" && n < 20000) {
    stepShot(sim);
    // Also straight after a step that blew something up: that step (carving, crumbling) is the costly one, so it ends a slice.
    if (++n % STEPS_PER_YIELD === 0 || sim.events.length !== events) {
      events = sim.events.length;
      yield;
    }
  }
  const enemy = enemyOf(obs);
  let dealt = 0;
  let taken = 0;
  let fall = 0;
  for (const e of sim.events) {
    if (e.kind !== "damage") continue;
    if (e.id === enemy) {
      dealt += e.amount;
      if (e.cause === "fall") fall += e.amount;
    } else taken += e.amount;
  }
  // The visible gems the shot would take, as the match itself settles them (crumbled ground loses its gems).
  const mined = obs.rules.gems && w.gems.length ? settleGems(w.gems, w.terrain, obs.me, sim.crumbled).value : 0;
  return { outcome: { dealt, taken, fall, kill: w.tanks[enemy].health <= 0, suicide: w.tanks[obs.me].health <= 0, mined }, world: w };
}

/** A plain shot at the enemy that needs no search: always legal (the first basic weapon is always held). */
export function fallbackAim(obs: Observation): Aim {
  const me = obs.tanks[obs.me];
  const enemy = obs.tanks[enemyOf(obs)];
  return { angle: enemy.x >= me.x ? 45 : 135, power: 70 };
}

/** The plan, as steps: it yields often (see TRIES_PER_YIELD, STEPS_PER_YIELD) and returns the plan. */
export function* planTurnSteps(obs: Observation, prof: Profile, seed: number, ctl: PlanControl = { stop: false }): Generator<void, TurnPlan> {
  if (prof.tactics) return yield* planTacticalSteps(obs, prof, seed, ctl);
  return yield* planStrikeSteps(obs, prof, seed, ctl);
}

/** Phase 6a: the best attack on the tank itself. */
function* planStrikeSteps(obs: Observation, prof: Profile, seed: number, ctl: PlanControl): Generator<void, TurnPlan> {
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
    const pickRng = makeRng(deriveSeed(seed, 79));
    for (const c of pool) {
      const g = c.score! / prof.pickNoise - Math.log(-Math.log(Math.max(pickRng(), 1e-12)));
      if (g > top) {
        top = g;
        pick = c;
      }
    }
  }
  const fired = shaken(pick.aim, prof, seed);
  return { buys: [], action: { kind: "shot", weapon: pick.weapon, aim: fired }, intended: pick.aim, fallback: false, expected: pick.outcome, wind, tries, shots, candidates };
}

/* ---------- Phase 6b: tactics ---------- */

/** What a kill is worth on top of its damage; finishing now (before any reply) adds the second. */
export const KILL_VALUE = 60;
export const KILL_NOW = 40;
/** Weight of the next turn against this one: the wind will have moved and the enemy gets a turn first. */
export const NEXT_TURN = 0.6;
/** ...and less again if the enemy can patch an opening (holds a Dirt Bomb or a structure, or can buy one). */
export const PATCH_RISK = 0.75;
/** What a premium round is worth unfired, per gem of its price (no economy yet: Phase 6d values gems properly). */
export const AMMO_VALUE_PER_GEM = 3;
/**
 * Leaving itself open to a killing reply it wasn't open to before. The
 * enemy's reply counts only this way: a short probe's guess at how hard the
 * enemy could hit back was too rough to compare shots by (measured: a
 * reply it guessed at 34 after one shot and 0 after another came to about
 * 40 after both), but whether a reply could finish it is worth knowing.
 */
export const DEATH_RISK = 80;
/**
 * How much better than the best direct attack an alternative must score
 * to be chosen. The look ahead is an estimate (one short search for each
 * next shot or reply); without a margin, whichever alternative's estimate
 * came out luckiest would win over a direct attack that's at least as good.
 */
export const TACTIC_MARGIN = 8;

/** Cover (tactics.ts protection) from which it's worth thinking past a direct attack. Open ground and hills stay under about 12; a wall or bunker is 17-60. */
export const COVER_GATE = 15;
/** A direct attack that would do less than this as aimed (and not kill) is a reason to look for something better. */
export const WEAK_DIRECT = 20;
/** Fall damage a blast through the crust under the enemy could add, from which that's worth a look. */
export const FALL_GATE = 10;

/** Why a position calls for tactics. */
export type TacticalReason = "cover" | "weak direct" | "hollow" | "cutter";

/**
 * What in the position calls for thinking past a direct attack, from what
 * anyone can see: cover round the enemy, a direct attack that does little
 * (which is also when setting up the next turn can pay), a thin crust over
 * a hollow under the enemy, or a premium round that cuts hard ground with
 * cover round the enemy for it to cut. Empty: the direct attack is the
 * whole story. Deterministic: no search, no randomness.
 */
export function tacticalReasons(obs: Observation, cover: number, direct: Candidate[]): TacticalReason[] {
  const reasons: TacticalReason[] = [];
  if (cover >= COVER_GATE) reasons.push("cover");
  // What the best direct attack does as aimed (the position's doing, not the hand's): a kill is never weak.
  const best = Math.max(0, ...direct.map((c) => (c.outcome!.kill ? Infinity : c.outcome!.dealt)));
  if (best < WEAK_DIRECT) reasons.push("weak direct");
  if (fallDamageBelow(obs.terrain, obs.tanks[enemyOf(obs)]) >= FALL_GATE) reasons.push("hollow");
  const cutter = obs.rules.armory?.some((a) => a.weapon.pierce && (obs.ammo[obs.me][a.id] ?? 0) > 0) ?? false;
  if (cutter && cover >= COVER_GATE / 2) reasons.push("cutter");
  return reasons;
}

/** The observation with the field as a shot left it (and, for the enemy's reply, seen from the other side). */
export function withWorld(obs: Observation, world: World, me = obs.me): Observation {
  return { ...obs, me, terrain: world.terrain, tanks: world.tanks, gems: world.gems };
}

/**
 * What firing a premium round costs beyond the turn: what keeping it is
 * worth. 6b's AMMO_VALUE_PER_GEM a gem of its price; with the economy, that
 * shrinks as the match runs out (a round still held at the end is worth
 * nothing, so the last few turns fire what's left). Buying a round to fire
 * at once is charged the same, so a purchase has to pay for itself clearly.
 */
function ammoCost(obs: Observation, weapon: Weapon, prof: Profile): number {
  const ammo = obs.rules.armory?.find((a) => a.id === weapon.id);
  if (!ammo) return 0;
  return AMMO_VALUE_PER_GEM * ammo.price * (prof.economy ? timeLeft(obs) : 1);
}

/* ---------- Phase 6d: the economy ---------- */

/** Own turns left from which gems and held rounds start to lose their worth. */
export const GEM_HORIZON = 8;

/** 1 with plenty of the match left, falling to 0 on its own last turn (nothing bought then can be used). */
export function timeLeft(obs: Observation): number {
  if (obs.turnsLeft === null) return 1;
  const mine = Math.ceil(obs.turnsLeft / 2) - 1;
  return Math.max(0, Math.min(1, mine / GEM_HORIZON));
}

/**
 * What one gem in hand is worth, in points of damage (the scale every
 * option is scored on). Gems don't buy damage: the Heavy Mortar's blast is
 * smaller than the Mortar's (it digs), and the Breacher's smaller still
 * (it cuts). They buy answers to particular positions (a round that cuts
 * cover, a structure to hide behind), which often never come up. So a gem
 * is worth little, GEM_POINTS: a 3-gem vein node about 4-5 damage. A first
 * try at 3 points a gem had it trading real damage for gems it then
 * rarely needed (measured on the tactical positions: same weapons as 6b,
 * a tenth less damage over two turns). It's worth less late in the match,
 * and half once it holds more than it has any use for.
 */
export const GEM_POINTS = 1.5;
/** Gems held from which more are worth half as much (a bunker and two premium rounds). */
export const RICH = 16;

export function gemWorth(obs: Observation): number {
  if (!obs.rules.shop) return 0;
  return GEM_POINTS * timeLeft(obs) * (obs.purse[obs.me] >= RICH ? 0.5 : 1);
}

/** Damage the enemy's best reply must be able to do before building is worth a look. */
export const BUILD_GATE = 15;
/** Turns a structure is reckoned to keep off the damage it prevents (the enemy can dig through it, or round it). */
export const BUILD_TURNS = 1.5;
/** Gems within this many cells of each other are one deposit to aim at. */
const DEPOSIT = 14;

/** The best few visible deposits to aim at: the richest gem of each, with the deposit's whole value. */
export function gemTargets(obs: Observation, n: number): { point: { x: number; y: number }; value: number }[] {
  const gems = [...obs.gems].sort((a, b) => b.value - a.value || a.x - b.x);
  const out: { point: { x: number; y: number }; value: number }[] = [];
  for (const g of gems) {
    if (out.some((o) => Math.hypot(o.point.x - g.x, o.point.y - g.y) < DEPOSIT)) continue;
    const value = gems.filter((h) => Math.hypot(h.x - g.x, h.y - g.y) < DEPOSIT).reduce((s, h) => s + h.value, 0);
    out.push({ point: { x: g.x, y: g.y }, value });
  }
  return out.sort((a, b) => b.value - a.value).slice(0, n);
}

/** Premium rounds it could buy and fire this turn: damaging, affordable, not already held, under the holding limit. */
function roundsToBuy(obs: Observation): { id: AmmoId; weapon: Weapon; price: number }[] {
  const me = obs.me;
  // Holding a damaging round already, it fires that before buying another (measured: a Heavy Mortar bought on top of
  // held Breachers lost damage over two turns on the sealed-shell position).
  if ((obs.rules.armory ?? []).some((a) => !a.weapon.mound && (obs.ammo[me][a.id] ?? 0) > 0)) return [];
  return (obs.rules.armory ?? [])
    .filter((a) => !a.weapon.mound && (obs.ammo[me][a.id] ?? 0) === 0 && a.hold > 0 && obs.purse[me] >= a.price)
    .map((a) => ({ id: a.id, weapon: a.weapon, price: a.price }));
}

/** Fortifications it could build this turn, dearest first: held, or affordable to buy now. */
function fortsToBuild(obs: Observation, n: number): { id: FortId; price: number; held: boolean }[] {
  const me = obs.me;
  return (obs.rules.shop ?? [])
    .map((f) => ({ id: f.id, price: f.price, held: obs.stock[me][f.id] > 0, hold: f.hold }))
    .filter((f) => f.held || (obs.purse[me] >= f.price && obs.stock[me][f.id] < f.hold))
    .sort((a, b) => b.price - a.price)
    .slice(0, n)
    .map(({ id, price, held }) => ({ id, price, held }));
}

/** Whether the enemy could patch an opening next turn: it holds a Dirt Bomb or a structure, or has gems to buy one. */
function enemyCanPatch(obs: Observation): boolean {
  const e = obs.me === 0 ? 1 : 0;
  const stock = obs.stock[e];
  if ((obs.ammo[e]["dirt-bomb"] ?? 0) > 0 || stock.earthwork + stock.wall > 0) return true;
  const cheapest = Math.min(...(obs.rules.shop ?? []).map((f) => f.price), ...(obs.rules.armory ?? []).filter((a) => a.weapon.mound).map((a) => a.price));
  return Number.isFinite(cheapest) && obs.purse[e] >= cheapest;
}

/** Basic weapons a follow-up or reply would use: the first two (Mortar and Spike), which every player always holds. */
function probeWeapons(obs: Observation): Weapon[] {
  return obs.rules.arsenal.slice(0, 2).filter((w) => !w.mound && w.damage > 0);
}

export interface Probe {
  /** Damage of the best shot found (plus a kill's worth). */
  value: number;
  /** Aims that worked, per weapon id, to start the next search from. */
  aims: Map<string, Aim[]>;
  tries: number;
  shots: number;
}

/**
 * The best shot `obs.me` could fire at its enemy on this field: a short
 * search per probe weapon (from aims that worked before, if given, else a
 * small grid), then the closest played out in full. Exact aim: it's an
 * estimate of what's possible, not a plan.
 */
export function* probeBest(obs: Observation, wind: number, budget: number, starts: Map<string, Aim[]> | null): Generator<void, Probe> {
  const objective = strikeObjective(obs);
  let tries = 0;
  let best: { weapon: Weapon; sol: Solution } | null = null;
  const aims = new Map<string, Aim[]>();
  for (const weapon of probeWeapons(obs)) {
    const from = starts?.get(weapon.id);
    const r = yield* solveSteps({ terrain: obs.terrain, tanks: obs.tanks, shooter: obs.me, weapon, wind, objective, budget, arcs: 2, ...(from && from.length ? { starts: from } : {}) });
    tries += r.tries;
    aims.set(weapon.id, r.solutions.map((s) => s.aim));
    const top = r.solutions[0];
    if (top && top.cost < 3000 && (!best || top.cost < best.sol.cost)) best = { weapon, sol: top };
  }
  if (!best) return { value: 0, aims, tries, shots: 0 };
  const { outcome } = yield* playOutWorld(obs, best.weapon, best.sol.aim, wind);
  return { value: outcome.dealt + (outcome.kill ? KILL_VALUE : 0), aims, tries, shots: 1 };
}

interface Option {
  weapon: Weapon;
  target: Target;
  sol: Solution;
  /** Economy: a round bought this turn to fire it. */
  buy?: AmmoId;
}

/** Phase 6b: the direct attack, and tactics when the position calls for them. See the header comment. */
function* planTacticalSteps(obs: Observation, prof: Profile, seed: number, ctl: PlanControl): Generator<void, TurnPlan> {
  const rng = makeRng(deriveSeed(seed, 77));
  const wind = believedWind(obs, prof.windError, rng);
  const weapons = weaponsFor(obs, prof.weapons);
  const enemyId: PlayerId = obs.me === 0 ? 1 : 0;
  const enemyHealth = obs.tanks[enemyId].health;
  const side = sideOfUs(obs);
  const strikeTarget: Target = { kind: "strike", label: "strike", objective: strikeObjective(obs), point: null };
  const before = protection(obs.terrain, obs.rules, obs.tanks[enemyId], side);
  // Only under real cover (or over a hollow) does it count the ground between a near miss and the tank: in the open, the
  // only ground there is the surface the shell came down on, which the rough estimate would wrongly count (measured:
  // counting it everywhere cost a quarter of L5's damage in the open, and counting it under cover added a third).
  const covered = before >= COVER_GATE || fallDamageBelow(obs.terrain, obs.tanks[enemyId]) >= FALL_GATE;
  let tries = 0;
  let shots = 0;

  // 1. Aims at the tank: per weapon, a grid kept (a cache of where each aim came down) for any other targets later.
  const grid = Math.floor(prof.tries * 0.55);
  const caches = new Map<string, TraceCache>();
  const strike: Option[][] = [];
  for (const weapon of weapons) {
    if (ctl.stop) break;
    const cache: TraceCache = new Map();
    caches.set(weapon.id, cache);
    const r = yield* solveSteps({ terrain: obs.terrain, tanks: obs.tanks, shooter: obs.me, weapon, wind, objective: strikeTarget.objective, budget: prof.tries, grid, arcs: prof.arcs, cache });
    tries += r.tries;
    strike.push(r.solutions.filter((s) => s.cost < 3000).map((sol) => ({ weapon, target: strikeTarget, sol })));
  }
  const strikeOrder: Option[] = [];
  for (let round = 0; strike.some((f) => f.length > round); round++) {
    strikeOrder.push(...strike.flatMap((f) => (f[round] ? [f[round]] : [])).sort((a, b) => a.sol.cost - b.sol.cost));
  }

  // Playing a shot out and scoring it on what it can expect now: the damage its hand can count on, its chance of a kill, a premium round's worth.
  const candidates: Candidate[] = [];
  const worlds = new Map<Candidate, World>();
  // What a gem is worth this turn (nothing to a planner without the economy).
  const worth = prof.economy ? gemWorth(obs) : 0;
  function* evaluate({ weapon, target, sol, buy }: Option): Generator<void, void> {
    const { outcome, world } = yield* playOutWorld(obs, weapon, sol.aim, wind);
    shots += 1;
    const rel = outcome.dealt > 0 ? reliability(obs, prof, weapon, sol.aim, wind, rng, { cap: enemyHealth, cover: covered }) : { value: 1, tries: 0, killChance: 1 };
    tries += rel.tries;
    yield;
    const killChance = outcome.kill ? rel.killChance : 0;
    const cost = ammoCost(obs, weapon, prof);
    // Gems count only for a shot aimed at them (a mining shot, which then competes with the attacks on what it does now).
    // Counting the gems an attack happens to take as well cost damage: it tipped the choice between near-equal attacks
    // towards the gem-taking one (measured, L5, 24 seeds a position: the thin crust 559 -> 476 net over two turns, the
    // sealed shells 527 -> 473), giving up attack for gems, which is what it shouldn't do.
    const gems = target.kind === "mine" ? worth * (outcome.mined ?? 0) : 0;
    const immediate = rel.value * outcome.dealt + killChance * (KILL_VALUE + KILL_NOW) - 1.6 * outcome.taken - (outcome.suicide ? 250 : 0) - cost + gems - 0.02 * Math.min(sol.cost, 500);
    const progress = before - protection(world.terrain, obs.rules, world.tanks[enemyId], side);
    const c: Candidate = {
      weapon: weapon.id,
      aim: sol.aim,
      miss: sol.cost,
      outcome,
      reliability: rel.value,
      killChance,
      score: immediate,
      immediate,
      progress,
      ammoCost: cost,
      followUp: null,
      reply: null,
      target: target.label,
      kind: target.kind,
      ...(buy ? { buy } : {}),
    };
    candidates.push(c);
    worlds.set(c, world);
  }
  const unplayed = (o: Option): Candidate => ({ weapon: o.weapon.id, aim: o.sol.aim, miss: o.sol.cost, outcome: null, reliability: 1, score: null, target: o.target.label, kind: o.target.kind });

  // 2. The direct attack: as many whole shots as 6a.
  let next = 0;
  for (; next < strikeOrder.length && shots < prof.fullShots && !ctl.stop; next++) yield* evaluate(strikeOrder[next]);
  const direct = candidates.filter((c) => c.score !== null);
  const directBest = direct.length ? Math.max(...direct.map((c) => c.score!)) : null;

  // 3. Does the position call for more?
  const thinks = prof.rays > 0 || prof.undermine || prof.followUps > 0;
  const reasons = thinks ? tacticalReasons(obs, before, direct) : [];
  const tactical = thinks && (!prof.gate || reasons.length > 0);
  if (tactical && !ctl.stop) {
    // Other targets: refined for the two weapons whose grids came nearest.
    const targets = tacticalTargets(obs, { rays: prof.rays, undermine: prof.undermine }).slice(1);
    const aimed: Option[][] = [];
    for (const target of targets) {
      if (ctl.stop) break;
      const near = weapons
        .filter((w) => caches.has(w.id))
        .map((w) => ({ w, d: Math.min(...[...caches.get(w.id)!.values()].map((imp) => target.objective(imp))) }))
        .sort((a, b) => a.d - b.d)
        .slice(0, 2);
      const options: Option[] = [];
      for (const { w } of near) {
        const r = yield* solveSteps({ terrain: obs.terrain, tanks: obs.tanks, shooter: obs.me, weapon: w, wind, objective: target.objective, budget: prof.targetTries, grid, arcs: 1, cache: caches.get(w.id) });
        tries += r.tries;
        // Only aims that come down at the target (within a small blast of it).
        for (const sol of r.solutions) if (sol.cost <= 10) options.push({ weapon: w, target, sol });
      }
      aimed.push(options.sort((a, b) => a.sol.cost - b.sol.cost));
    }
    // More whole shots: the other targets in turn, and the direct attack's further arcs.
    const otherOrder: Option[] = [];
    for (let round = 0; aimed.some((f) => f.length > round); round++) otherOrder.push(...aimed.flatMap((f) => (f[round] ? [f[round]] : [])));
    const seen = new Set(candidates.map((c) => `${c.weapon}:${c.aim.angle}:${c.aim.power}`));
    const more: Option[] = [];
    for (let i = 0; next + i < strikeOrder.length || i < otherOrder.length; i++) {
      for (const o of [otherOrder[i], strikeOrder[next + i]]) {
        if (!o) continue;
        const k = `${o.weapon.id}:${o.sol.aim.angle}:${o.sol.aim.power}`;
        if (seen.has(k)) continue;
        seen.add(k);
        more.push(o);
      }
    }
    const limit = shots + prof.tacticalShots;
    for (const o of more) {
      if (shots >= limit || ctl.stop) candidates.push(unplayed(o));
      else yield* evaluate(o);
    }
  } else {
    for (; next < strikeOrder.length; next++) candidates.push(unplayed(strikeOrder[next]));
  }

  // 3b. The economy: shots at visible gems, and premium rounds it could buy to fire now. Each is just another shot, scored
  // like the rest (a mining shot by the gems it takes at what they're worth now, a bought round less its price); neither
  // is looked at unless it could possibly beat the best direct attack.
  const economic: Candidate[] = [];
  const bestNow = directBest ?? -Infinity;
  if (prof.economy && !ctl.stop) {
    const before = candidates.length;
    if (prof.mineTargets > 0 && prof.targetTries > 0 && worth > 0 && obs.rules.gems) {
      for (const g of gemTargets(obs, prof.mineTargets)) {
        // At best it takes the whole deposit and does no damage: not worth a look if that can't beat the attack.
        if (worth * g.value <= bestNow + TACTIC_MARGIN) continue;
        if (ctl.stop) break;
        const target: Target = { kind: "mine", label: "mine", objective: pointObjective(obs.me, g.point), point: g.point };
        for (const w of probeWeapons(obs)) {
          const r = yield* solveSteps({ terrain: obs.terrain, tanks: obs.tanks, shooter: obs.me, weapon: w, wind, objective: target.objective, budget: prof.targetTries, grid, arcs: 1, cache: caches.get(w.id) });
          tries += r.tries;
          // Deposits lie under the surface, so the nearest a shell can come down is the ground above: anything within its
          // crater is played out, and what it actually takes is what counts (a 6-pixel gate here rejected every buried gem).
          const sol = r.solutions[0];
          if (sol && sol.cost <= w.crater) yield* evaluate({ weapon: w, target, sol });
        }
      }
    }
    // A round worth buying has a purpose this turn: cover a basic shell can't get through, or a kill no basic shot makes.
    // Not a hollow or a weak attack alone: a basic shell breaks a thin crust as well (measured, L5, the thin crust over a
    // hollow, 6 seeds: buying there cost 37 net over two turns against not buying).
    const killsNow = direct.some((c) => c.outcome!.kill);
    if (prof.buyAmmo && prof.tries > 0 && worth > 0) {
      for (const a of roundsToBuy(obs)) {
        const most = Math.max(a.weapon.directDamage, a.weapon.damage, a.weapon.split ? a.weapon.split.fragment.damage * a.weapon.split.count : 0);
        const purpose = reasons.includes("cover") || (!killsNow && enemyHealth <= most);
        if (!purpose || ctl.stop) continue;
        const r = yield* solveSteps({ terrain: obs.terrain, tanks: obs.tanks, shooter: obs.me, weapon: a.weapon, wind, objective: strikeTarget.objective, budget: Math.round(prof.tries * 0.6), arcs: Math.min(2, prof.arcs) });
        tries += r.tries;
        for (const sol of r.solutions.slice(0, 2)) if (sol.cost < 3000) yield* evaluate({ weapon: a.weapon, target: strikeTarget, sol, buy: a.id });
      }
    }
    economic.push(...candidates.slice(before));
  }

  // 4. A turn further for the best few: its own next shot, and (stronger levels) the enemy's reply first.
  const scored = candidates.filter((c) => c.score !== null).sort((a, b) => b.score! - a.score!);
  if (tactical && prof.followUps > 0 && scored.length > 0 && !ctl.stop) {
    const pick: Candidate[] = scored.slice(0, prof.followUps);
    // The best direct attack and a shot that sets something up both get thought through, not just the biggest bangs.
    const bestStrike = scored.find((c) => c.kind === "strike");
    if (bestStrike && !pick.includes(bestStrike)) pick[pick.length - 1] = bestStrike;
    const setup = scored.find((c) => c.kind !== "strike" && !pick.includes(c));
    if (setup && pick.length >= 2) {
      const slot = pick.length - 1 - (pick[pick.length - 1] === bestStrike ? 1 : 0);
      if (pick[slot] !== bestStrike) pick[slot] = setup;
    }
    // The best mining shot and the best bought round are thought through too (on top), so they compete on equal terms.
    for (const kind of ["mine", "buy"] as const) {
      const e = scored.find((c) => economic.includes(c) && (kind === "buy" ? c.buy !== undefined : c.kind === "mine"));
      if (e && !pick.includes(e)) pick.push(e);
    }
    const patch = enemyCanPatch(obs) ? PATCH_RISK : 1;
    // The enemy's best reply as things stand, to compare against.
    let replyNow: Probe | null = null;
    // A reply can only matter if it could kill: never while it has more health than the probe's weapons could take in one shot, with a fall.
    const replyBound = Math.max(0, ...probeWeapons(obs).map((w) => Math.max(w.directDamage, w.damage))) + MAX_FALL_DAMAGE;
    if (prof.replies && obs.tanks[obs.me].health <= replyBound) {
      replyNow = yield* probeBest(withWorld(obs, worldOf(obs), enemyId), obs.wind, prof.probeTries * 2, null);
      tries += replyNow.tries;
      shots += replyNow.shots;
    }
    const myStarts = new Map<string, Aim[]>();
    for (const f of strike) for (const o of f) myStarts.set(o.weapon.id, [...(myStarts.get(o.weapon.id) ?? []), o.sol.aim]);
    const myHealth = obs.tanks[obs.me].health;
    for (const c of pick) {
      if (ctl.stop) break;
      const world = worlds.get(c)!;
      if (c.outcome!.kill) {
        // Its next shot only matters if this one fails to kill.
        c.followUp = 0;
        continue;
      }
      let future = 0;
      if (prof.replies && replyNow) {
        const r = yield* probeBest(withWorld(obs, world, enemyId), obs.wind, prof.probeTries, replyNow.aims);
        tries += r.tries;
        shots += r.shots;
        c.reply = r.value;
        const lethal = (v: number) => (v >= myHealth ? 1 : 0);
        future -= DEATH_RISK * (lethal(r.value) - lethal(replyNow.value));
      }
      const f = yield* probeBest(withWorld(obs, world), wind, prof.probeTries, myStarts);
      tries += f.tries;
      shots += f.shots;
      c.followUp = f.value;
      future += NEXT_TURN * patch * f.value;
      c.score = c.immediate! + future;
    }
    // Only candidates thought through compete once any were: the rest scored lower on this shot alone.
    for (const c of scored) if (!pick.includes(c)) c.score = null;
  }
  // The default is the best direct attack on what it does now (what the direct path alone would fire). Anything else,
  // another weapon or arc chosen for its next turn as much as a shot at the cover, has to be clearly better: the look
  // ahead is a guess, and a guess that came out lucky shouldn't overrule a shot that works.
  const standard = candidates.filter((c) => c.kind === "strike" && c.immediate !== undefined).sort((a, b) => b.immediate! - a.immediate!)[0];
  // A bought round faces the same margin (spending can't be undone). A mining shot doesn't: what it takes is measured
  // like a shot's damage, played out, not guessed (with it, a sealed-off enemy never made it mine at all).
  for (const c of candidates) if (c.score !== null && c !== standard && (tactical || economic.includes(c)) && c.kind !== "mine") c.score -= TACTIC_MARGIN;

  candidates.sort((a, b) => (b.score ?? -Infinity) - (a.score ?? -Infinity));
  const final = candidates.filter((c) => c.score !== null);
  const extra: Pick<TurnPlan, "tactical" | "reasons" | "directBest" | "changed" | "gemWorth" | "buildCheck"> = { tactical, reasons, directBest, changed: false, gemWorth: worth };

  // 4b. Building instead of firing (Phase 6d). Only worth a look when it stands in the open, can't finish the enemy this
  // turn, and has (or can buy) something to build. What a structure is worth is the damage it keeps off: the enemy's best
  // reply now against its best reply with it built (a lethal reply counts its kill too), over a turn or two, less what the
  // structure costs in gems. It has to beat the best attack by the margin, since it gives that attack up.
  let building: TurnPlan["build"] | undefined;
  let buildCheck = "";
  const mySide = enemySide(obs.tanks, obs.me);
  const killNow = final.some((c) => c.outcome?.kill && (c.killChance ?? 0) >= 0.5);
  const myCover = protection(obs.terrain, obs.rules, obs.tanks[obs.me], mySide);
  if (prof.buildOptions === 0 || worth <= 0) buildCheck = "off";
  else if (killNow) buildCheck = "can kill now";
  else if (myCover >= COVER_GATE) buildCheck = `covered ${Math.round(myCover)}`;
  if (!buildCheck && !ctl.stop) {
    const forts = fortsToBuild(obs, prof.buildOptions);
    if (!forts.length) buildCheck = "nothing to build";
    else {
      const replyNow = yield* probeBest(withWorld(obs, worldOf(obs), enemyId), obs.wind, prof.probeTries * 2, null);
      tries += replyNow.tries;
      shots += replyNow.shots;
      buildCheck = `reply ${replyNow.value}`;
      if (replyNow.value >= BUILD_GATE) {
        for (const f of forts) {
          if (ctl.stop) break;
          const x = defaultSpot(obs.tanks, obs.me, f.id);
          const plan = planBuild(obs.terrain, obs.tanks, obs.me, f.id, x);
          if (!plan.ok) {
            buildCheck += `; ${f.id} refused`;
            continue;
          }
          const world = worldOf(obs);
          applyBuild(world.terrain, plan);
          const r = yield* probeBest(withWorld(obs, world, enemyId), obs.wind, prof.probeTries, replyNow.aims);
          tries += r.tries;
          shots += r.shots;
          const prevented = replyNow.value - r.value;
          const score = BUILD_TURNS * prevented - worth * f.price;
          buildCheck += `; ${f.id} -> ${r.value} (${Math.round(score)})`;
          if (!building || score > building.score) building = { item: f.id, x, score, prevented };
        }
      }
    }
  }
  const bestShot = final.length ? final[0].score! : -Infinity;
  if (building) buildCheck += `; best shot ${Math.round(bestShot)}`;
  extra.buildCheck = buildCheck;
  if (building && building.score > bestShot + TACTIC_MARGIN) {
    const fallbackShot = final[0] ?? null;
    const aim = fallbackShot ? fallbackShot.aim : fallbackAim(obs);
    return {
      buys: obs.stock[obs.me][building.item] > 0 ? [] : [building.item],
      action: { kind: "shot", weapon: fallbackShot ? fallbackShot.weapon : obs.rules.arsenal[0].id, aim },
      intended: aim,
      fallback: false,
      expected: null,
      wind,
      tries,
      shots,
      candidates,
      target: "build",
      ...extra,
      build: building,
    };
  }

  if (final.length === 0) {
    const first = obs.rules.arsenal[0].id;
    const near = candidates.find((c) => c.weapon === first && c.kind === "strike");
    const aim = near ? near.aim : fallbackAim(obs);
    return { buys: [], action: { kind: "shot", weapon: first, aim }, intended: aim, fallback: true, expected: null, wind, tries, shots, candidates, target: "strike", kind: "strike", ...extra };
  }

  // 5. Pick: the best, or (looser hands) another good one.
  const best = final[0].score!;
  const floor = best > 0 ? best / 2 : best;
  const pool = final.filter((c) => c.score! >= floor);
  let chosen = pool[0];
  if (prof.pickNoise > 0 && pool.length > 1) {
    let top = -Infinity;
    const pickRng = makeRng(deriveSeed(seed, 79));
    for (const c of pool) {
      const g = c.score! / prof.pickNoise - Math.log(-Math.log(Math.max(pickRng(), 1e-12)));
      if (g > top) {
        top = g;
        chosen = c;
      }
    }
  }
  const fired = shaken(chosen.aim, prof, seed);
  // Whether thinking further changed the shot: it isn't the one the direct attack's best guess (best now) would be.
  extra.changed = tactical && chosen !== standard;
  return {
    buys: chosen.buy ? [chosen.buy] : [],
    action: { kind: "shot", weapon: chosen.weapon, aim: fired },
    intended: chosen.aim,
    fallback: false,
    expected: chosen.outcome,
    wind,
    tries,
    shots,
    candidates,
    target: chosen.target,
    kind: chosen.kind,
    ...extra,
  };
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
  /** Checked between slices: when it says so, planning stops and the promise rejects with PlanAborted (the match moved on). */
  aborted?: () => boolean;
}

/** A sliced plan given up because the match it was for is gone (a new match, the page left). */
export class PlanAborted extends Error {
  constructor() {
    super("Planning aborted");
    this.name = "PlanAborted";
  }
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
  const ctl: PlanControl = { stop: false };
  const { value, stats } = await runSliced(planTurnSteps(obs, prof, seed, ctl), ctl, opts);
  return { plan: value, stats };
}

/** Runs any stepped plan (a turn, a deployment) spread over frames: see planTurnSliced. */
export async function runSliced<T>(g: Generator<void, T>, ctl: PlanControl, opts: SliceOptions = {}): Promise<{ value: T; stats: SlicedStats }> {
  const sliceMs = opts.sliceMs ?? 6;
  const limitMs = opts.limitMs ?? 5000;
  const now = opts.now ?? (() => performance.now());
  const pause = opts.pause ?? yieldToBrowser;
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
      return { value: r.value, stats };
    }
    if (!ctl.stop && now() - t0 > limitMs) {
      ctl.stop = true;
      stats.cutShort = true;
    }
    await pause();
    if (opts.aborted?.()) throw new PlanAborted();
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
