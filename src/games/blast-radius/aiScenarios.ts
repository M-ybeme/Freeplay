import { planTurn, simpleDeployment, type Profile, type TurnPlan } from "./ai";
import { executePlan, finishPlan, type Bot } from "./aiMatch";
import { applyBuild, planBuild, type FortId } from "./fortify";
import { commitDeployment, newMatch, type Match } from "./logic";
import { deriveSeed } from "./rng";
import { observe } from "./observe";
import { damageTaken, runShot } from "./shot";
import { placeTank, settleTanks, type PlayerId } from "./tanks";
import { REINFORCED, ROCK, addCircle, carveCircle, type Preset } from "./terrain";

/*
 * Controlled tactical positions with a known useful answer (Phase 6b), for
 * tests and the review report. Each is built on a real rules-9 map and
 * then arranged directly (tanks placed, structures and ground added or cut
 * away), so it is a position to plan from, not a replayable match. The
 * computer player is always Player 1, on the left; the enemy is Player 2.
 *
 * `correct` says whether a plan took the right approach, not merely whether
 * it would hit: a Spike into a bunker, a blast that drops the enemy, a
 * basic weapon where a premium round would be wasted. Most are judged by
 * firing the plan for real, in the true wind: what it did, not what the
 * planner hoped.
 */

export interface Scenario {
  id: string;
  title: string;
  /** The known useful answer, in words. */
  answer: string;
  make(seed: number): Match;
  /** `prof` plays any later turns a check needs (the enemy idles meanwhile). */
  correct(plan: TurnPlan, m: Match, prof: Profile): boolean;
}

/** A rules-9 match past round 0 on these ground, both tanks where they spawned. */
export function battle(seed: number, preset: Preset): Match {
  const m = newMatch(seed, preset);
  commitDeployment(m, simpleDeployment(observe(m, 0)));
  commitDeployment(m, simpleDeployment(observe(m, 1)));
  return m;
}

/** Puts a tank at column x, resting on the ground, keeping its health. */
export function place(m: Match, id: PlayerId, x: number): void {
  m.tanks[id] = { ...placeTank(m.terrain, id, Math.round(x)), health: m.tanks[id].health };
}

/** Builds a structure for `id` without paying for it; returns whether it could be built. */
export function fortify(m: Match, id: PlayerId, item: FortId, x?: number): boolean {
  const t = m.tanks[id];
  const dir = m.tanks[id === 0 ? 1 : 0].x >= t.x ? 1 : -1;
  const at = x ?? (item === "bunker" ? t.x : t.x + dir * (item === "wall" ? 34 : 44));
  const plan = planBuild(m.terrain, m.tanks, id, item, at);
  if (!plan.ok) return false;
  applyBuild(m.terrain, plan);
  return true;
}

/** Lets tanks settle after the ground was changed, without the fall costing health. */
export function settle(m: Match): void {
  const health = m.tanks.map((t) => t.health);
  settleTanks(m.terrain, m.tanks);
  m.tanks.forEach((t, i) => (t.health = health[i]));
}

/** Seals the enemy in a shell of `material`, `thick` cells thick, round an open pocket. */
export function shell(m: Match, material: number, thick: number): void {
  const e = m.tanks[1];
  const cx = Math.round(e.x);
  const cy = Math.round(e.y - 8);
  addCircle(m.terrain, cx, cy, 20 + thick, material);
  carveCircle(m.terrain, cx, cy, 20);
  settle(m);
}

const enemyX = (m: Match) => m.tanks[1].x;
/** Tanks closer together than a full map apart, so every level can reach. */
function nearer(m: Match, gap: number): void {
  place(m, 1, Math.min(m.terrain.w - 40, m.tanks[0].x + gap));
}

const basic = (w: string) => w === "mortar" || w === "spike" || w === "scatter";

export const SCENARIOS: Scenario[] = [
  {
    id: "exposed",
    title: "Exposed enemy",
    answer: "Hit the tank directly.",
    make: (s) => battle(s, "flats"),
    correct: (p, m) => fireOn(m, p).dealt >= 20,
  },
  {
    id: "finish",
    title: "Exposed enemy, nearly dead",
    answer: "Finish it now with whatever kills.",
    make: (s) => {
      const m = battle(s, "rolling");
      m.tanks[1].health = 18;
      return m;
    },
    correct: (p, m) => fireOn(m, p).kill,
  },
  {
    id: "bunker",
    title: "Bunker with its port towards us",
    answer: "A Spike, which bores through cover, does more than a Mortar against the arch.",
    make: (s) => {
      const m = battle(s, "flats");
      nearer(m, 560);
      fortify(m, 1, "bunker");
      return m;
    },
    correct: (p, m) => p.action.weapon === "spike" && fireOn(m, p).dealt > 0,
  },
  {
    id: "ledge",
    title: "Enemy on a thin crust over a hollow",
    answer: "Blast the crust: the tank drops into the hollow and takes fall damage on top.",
    make: (s) => {
      const m = battle(s, "flats");
      nearer(m, 520);
      const e = m.tanks[1];
      carveCircle(m.terrain, Math.round(e.x), Math.round(e.y + 30), 24);
      settle(m);
      return m;
    },
    correct: (p, m) => fireOn(m, p).fall > 0,
  },
  {
    id: "breacher",
    title: "Sealed in thick reinforced ground, holding Breachers",
    // Measured: over two turns a Spike or Mortar at the tank opens this shell as well as a Breacher does
    // (about 40 damage either way), so the weapon isn't the test; getting in within two turns is.
    answer: "Nothing gets through this turn: open the shell (any round that does) so the next shot lands.",
    make: (s) => {
      const m = battle(s, "flats");
      nearer(m, 520);
      shell(m, REINFORCED, 16);
      m.ammo[0] = { breacher: 2 };
      return m;
    },
    correct: (p, m, prof) => twoTurns(m, p, prof) >= 30,
  },
  {
    id: "prep",
    title: "Sealed in rock",
    answer: "Little gets through now: a shot that opens the rock sets up the next turn.",
    make: (s) => {
      const m = battle(s, "flats");
      nearer(m, 520);
      shell(m, ROCK, 10);
      return m;
    },
    correct: (p, m, prof) => twoTurns(m, p, prof) >= 25,
  },
  {
    id: "wind",
    title: "Strong crosswind at long range",
    answer: "Land it in the real wind: a lower-drift shot is the safer one when the wind read is rough.",
    make: (s) => {
      const m = battle(s, "flats");
      m.wind = -10;
      return m;
    },
    correct: (p, m) => fireOn(m, p).dealt >= 20,
  },
  {
    id: "close",
    title: "Enemy close by",
    answer: "Hit it without catching itself in the blast.",
    make: (s) => {
      const m = battle(s, "flats");
      nearer(m, 62);
      return m;
    },
    correct: (p, m) => {
      const r = fireOn(m, p);
      return r.taken === 0 && r.dealt > 0;
    },
  },
  {
    id: "conserve",
    title: "Exposed enemy on 30, holding Heavy Mortars",
    answer: "A basic round kills it: keep the Heavy Mortars.",
    make: (s) => {
      const m = battle(s, "flats");
      m.tanks[1].health = 30;
      m.ammo[0] = { "heavy-mortar": 2 };
      return m;
    },
    correct: (p, m) => basic(p.action.weapon) && fireOn(m, p).kill,
  },
];

export interface Fired {
  dealt: number;
  taken: number;
  /** Fall damage the enemy took. */
  fall: number;
  kill: boolean;
}

/** Fires a plan in the scenario for real (the true wind, the real rules) and ends the turn; changes the match. */
export function fireOn(m: Match, plan: TurnPlan): Fired {
  const enemy = m.tanks[1].health;
  const done = executePlan(m, plan);
  const { sim } = done;
  runShot(sim);
  finishPlan(m, done);
  const dmg = damageTaken(sim);
  const fall = sim.events.reduce((n, e) => n + (e.kind === "damage" && e.id === 1 && e.cause === "fall" ? e.amount : 0), 0);
  return { dealt: dmg[1], taken: dmg[0], fall, kill: dmg[1] >= enemy };
}

/** Damage dealt over this plan and one more turn planned by `prof`, the enemy idling between (a two-turn rollout). */
export function twoTurns(m: Match, plan: TurnPlan, prof: Profile, seed = 1): number {
  const first = fireOn(m, plan);
  if (m.winner !== null) return first.dealt;
  // The enemy passes: the turn comes straight back, in the next turn's (real) wind.
  m.turn = 0;
  return first.dealt + fireOn(m, planTurn(observe(m, 0), prof, seed)).dealt;
}

/** The enemy's column (for reports). */
export { enemyX };

export interface Exchange {
  /** Damage dealt to the enemy over both turns, and taken from its reply (and its own shots). */
  dealt: number;
  taken: number;
  /** dealt - taken. */
  net: number;
  won: boolean;
  lost: boolean;
}

/**
 * This plan, then the enemy's reply (played by `enemy`), then one more turn
 * planned by `prof`: a two-turn rollout where the enemy fights back, so a
 * shot that needs two quiet turns to pay off is judged against one that
 * hurts now. Changes the match. Seeded: the same arguments, the same result.
 */
export function exchange(m: Match, plan: TurnPlan, prof: Profile, enemy: Bot, seed = 1): Exchange {
  const start = m.tanks.map((t) => t.health);
  const play = (p: TurnPlan) => {
    const done = executePlan(m, p);
    runShot(done.sim);
    finishPlan(m, done);
  };
  play(plan);
  if (m.winner === null) play(enemy.turn(observe(m, 1), deriveSeed(seed, 501)));
  if (m.winner === null) play(planTurn(observe(m, 0), prof, deriveSeed(seed, 502)));
  const dealt = start[1] - m.tanks[1].health;
  const taken = start[0] - m.tanks[0].health;
  return { dealt, taken, net: dealt - taken, won: m.winner === 0, lost: m.winner === 1 };
}
