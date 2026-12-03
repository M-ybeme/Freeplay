import { planTurn, profile, profile6a, type Level, type Profile, type TurnPlan } from "./ai";
import { planDeployment } from "./deployAi";
import type { DeployOrders } from "./deploy";
import { build, buy, buyProblem, commitDeployment, deployer, finishBuild, finishTurn, fire, newMatch, weaponProblem, type Match, type MatchSetup, type PresetChoice } from "./logic";
import { observe, type Observation } from "./observe";
import { deriveSeed } from "./rng";
import { CURRENT_RULES, type Rules } from "./rules";
import { damageTaken, runShot, type ShotSim } from "./shot";
import type { PlayerId } from "./tanks";

/*
 * Carrying out a computer player's plan, and whole computer-versus-computer
 * matches (Phase 6). A plan is a list of a person's moves; this makes them
 * with the match's own functions, each one checked the way a person's is,
 * so it is logged, saved and replayed like any other turn. Anything the
 * match refuses is skipped, and a refused weapon falls back to the first
 * basic weapon, which can always be fired: a turn always ends with a shot.
 */

/** A player run by code: how it deploys and how it plays a turn, from what it can see. */
export interface Bot {
  name: string;
  deploy(obs: Observation, seed: number): DeployOrders;
  turn(obs: Observation, seed: number): TurnPlan;
}

/** The computer player at a level (or with its numbers overridden). */
export function aiBot(level: Level, override: Partial<Profile> = {}, name = `Level ${level}`): Bot {
  const prof = { ...profile(level), ...override };
  return { name, deploy: (obs) => planDeployment(obs, prof).orders, turn: (obs, seed) => planTurn(obs, prof, seed) };
}

/** The Phase 6a computer player at a level (no tactics), for comparing against. */
export function aiBot6a(level: Level, override: Partial<Profile> = {}): Bot {
  return aiBot(level, { ...profile6a(level), ...override }, `6a L${level}`);
}

export interface Executed {
  sim: ShotSim;
  /** Set when the turn was a build (the sim is its settling): finish it with finishBuild, not finishTurn. */
  built?: string;
  /** Moves the match refused (none, for a planner working from the true public view). */
  refused: string[];
}

/** Makes a plan's moves on the match for the player whose turn it is; returns the shot, started. */
export function executePlan(match: Match, plan: TurnPlan): Executed {
  const refused: string[] = [];
  for (const item of plan.buys) {
    const why = buyProblem(match, item);
    if (why) refused.push(`buy ${item}: ${why}`);
    else buy(match, item);
  }
  if (plan.build) {
    const sim = build(match, plan.build.item, plan.build.x);
    if (sim) return { sim, refused, built: plan.build.item };
    refused.push(`build ${plan.build.item}: it couldn't be built there`);
  }
  const why = weaponProblem(match, plan.action.weapon);
  if (why) refused.push(`weapon ${plan.action.weapon}: ${why}`);
  return { sim: fire(match, plan.action.aim, why ? match.rules.arsenal[0].id : plan.action.weapon), refused };
}

/** Ends the turn an executed plan started, once its sim has run. */
export function finishPlan(match: Match, done: Executed): void {
  if (done.built) finishBuild(match);
  else finishTurn(match, done.sim);
}

export interface TurnRecord {
  player: PlayerId;
  turnNumber: number;
  /** The real wind the shot flew in. */
  wind: number;
  plan: TurnPlan;
  /** What the shot really did, to the enemy and to the shooter. */
  dealt: number;
  taken: number;
  refused: string[];
  /** Planning time on this machine. */
  ms: number;
}

export interface MatchResult {
  match: Match;
  turns: TurnRecord[];
  /** True if the match was stopped at `maxTurns` without a result (only possible without a turn limit). */
  capped: boolean;
  /** Deployments the match refused (each then retried with orders to stay put). */
  deployRefusals: string[];
}

export interface MatchOptions {
  seed: number;
  preset?: PresetChoice;
  rules?: Rules;
  setup?: MatchSetup;
  bots: [Bot, Bot];
  /** Seeds the bots' own randomness; never the match's seed. */
  botSeed?: number;
  /** A guard for rules without a turn limit. */
  maxTurns?: number;
  /** Changes the match once deployment is over, before the first shot (tests: development edits, which are logged). */
  prepare?: (match: Match) => void;
}

/** Plays a whole match between two bots. */
export function playMatch(opts: MatchOptions): MatchResult {
  const match = newMatch(opts.seed, opts.preset ?? "random", opts.rules ?? CURRENT_RULES, opts.setup ?? {});
  const botSeed = opts.botSeed ?? 1;
  const maxTurns = opts.maxTurns ?? 300;
  const turns: TurnRecord[] = [];
  const deployRefusals: string[] = [];
  while (match.deploy && match.winner === null) {
    const p = deployer(match)!;
    const orders = opts.bots[p].deploy(observe(match, p), deriveSeed(botSeed, 100 + p));
    const why = commitDeployment(match, orders);
    if (why) {
      deployRefusals.push(`Player ${p + 1}: ${why}`);
      const again = commitDeployment(match, { x: Math.round(match.tanks[p].x), actions: [] });
      if (again) throw new Error(`Player ${p + 1} can't deploy at all: ${again}`);
    }
  }
  opts.prepare?.(match);
  while (match.winner === null && match.turnNumber < maxTurns) {
    const p = match.turn;
    const t0 = performance.now();
    const plan = opts.bots[p].turn(observe(match, p), deriveSeed(botSeed, 1000 + match.turnNumber));
    const ms = performance.now() - t0;
    const turnNumber = match.turnNumber;
    const wind = match.wind;
    const done = executePlan(match, plan);
    const { sim, refused } = done;
    runShot(sim);
    const dmg = damageTaken(sim);
    finishPlan(match, done);
    turns.push({ player: p, turnNumber, wind, plan, dealt: dmg[p === 0 ? 1 : 0], taken: dmg[p], refused, ms });
  }
  return { match, turns, capped: match.winner === null, deployRefusals };
}
