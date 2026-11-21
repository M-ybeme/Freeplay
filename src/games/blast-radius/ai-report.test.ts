import { describe, it } from "vitest";
import { LEVELS, planTurn, profile, simpleDeployment, type Level, type Profile } from "./ai";
import { aiBot, executePlan, playMatch, type Bot, type MatchResult } from "./aiMatch";
import { BRAWLER, IDLE, RANDOM, TURTLE } from "./baselines";
import { applyEdit, commitDeployment, finishEdit, finishTurn, newMatch, restore, saveOf, type Match } from "./logic";
import { observe } from "./observe";
import { rulesFor } from "./rules";
import { runShot, damageTaken } from "./shot";
import { PRESETS, REINFORCED, type Preset } from "./terrain";

/*
 * Measurements of the computer player for review (Phase 6a). Slow (several
 * minutes), so it only runs when asked:
 *
 *   VITE_AI_REPORT=1 npx vitest run src/games/blast-radius/ai-report.test.ts --reporter=verbose --silent=false
 *
 * Everything is seeded: the numbers repeat exactly (planning times aside).
 */

const SEEDS = [101, 202, 303, 404, 505, 606];
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "-");
const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const f1 = (x: number) => x.toFixed(1);

function out(title: string, rows: string[]): void {
  console.log(`\n## ${title}\n${rows.join("\n")}`);
}

/** Shots against a target that never fights back, on every kind of map. */
function versusIdle(bot: Bot) {
  const turns = [];
  let kills = 0;
  let matches = 0;
  for (const preset of PRESETS) {
    for (const [i, seed] of SEEDS.entries()) {
      const r = playMatch({ seed, preset, bots: [bot, IDLE], botSeed: i + 1 });
      matches += 1;
      if (r.match.winner === 0) kills += 1;
      turns.push(...r.turns.filter((t) => t.player === 0).map((t, k) => ({ ...t, k })));
    }
  }
  return { turns, kills, matches };
}

function accuracyRow(label: string, bot: Bot): string {
  const { turns, matches } = versusIdle(bot);
  const hits = turns.filter((t) => t.dealt > 0).length;
  const near = turns.filter((t) => (t.plan.candidates.find((c) => c.score !== null)?.miss ?? 999) <= 3).length;
  return [
    label.padEnd(22),
    `hit ${pct(hits, turns.length).padStart(4)}`,
    `dmg/shot ${f1(avg(turns.map((t) => t.dealt))).padStart(5)}`,
    `self/shot ${f1(avg(turns.map((t) => t.taken)))}`,
    `shots/kill ${f1(turns.length / matches).padStart(4)}`,
    `solved<=3 ${pct(near, turns.length).padStart(4)}`,
    `tries ${Math.round(avg(turns.map((t) => t.plan.tries))).toString().padStart(4)}`,
    `full ${f1(avg(turns.map((t) => t.plan.shots)))}`,
    `plan ${f1(avg(turns.map((t) => t.ms)))}ms (max ${f1(Math.max(...turns.map((t) => t.ms)))})`,
  ].join("  ");
}

/** A rules-9 match past round 0 with these deployments. */
function setUp(seed: number, preset: Preset, bots: [Bot, Bot], startGems?: number): Match {
  const m = newMatch(seed, preset, undefined, startGems === undefined ? {} : { startGems });
  for (const p of [0, 1] as const) {
    const why = commitDeployment(m, bots[p].deploy(observe(m, p), 1));
    if (why) commitDeployment(m, simpleDeployment(observe(m, p)));
  }
  return m;
}

function encase(m: Match, id: 0 | 1): void {
  const t = m.tanks[id];
  const sim = applyEdit(m, { kind: "dirt", x: Math.round(t.x), y: Math.round(t.y - 6), r: 36, material: REINFORCED });
  if (sim) runShot(sim);
  finishEdit(m);
}

interface Scenario {
  name: string;
  make(seed: number): Match;
  wind?: number;
}

const SCENARIOS: Scenario[] = [
  { name: "open flats, calm", make: (s) => setUp(s, "flats", [IDLE, IDLE]), wind: 0 },
  { name: "flats, wind 9 against", make: (s) => setUp(s, "flats", [IDLE, IDLE]), wind: -9 },
  { name: "flats, wind 9 behind", make: (s) => setUp(s, "flats", [IDLE, IDLE]), wind: 9 },
  { name: "mountains", make: (s) => setUp(s, "mountains", [IDLE, IDLE]) },
  { name: "cliffs", make: (s) => setUp(s, "cliffs", [IDLE, IDLE]) },
  { name: "valley", make: (s) => setUp(s, "valley", [IDLE, IDLE]) },
  { name: "enemy behind a wall", make: (s) => setUp(s, "rolling", [IDLE, TURTLE], 4) },
  { name: "enemy in a bunker", make: (s) => setUp(s, "rolling", [IDLE, TURTLE], 8) },
  { name: "own wall in front", make: (s) => setUp(s, "rolling", [TURTLE, IDLE], 4) },
  { name: "own bunker", make: (s) => setUp(s, "rolling", [TURTLE, IDLE], 8) },
  {
    name: "enemy sealed in",
    make: (s) => {
      const m = setUp(s, "rolling", [IDLE, IDLE]);
      encase(m, 1);
      return m;
    },
  },
];

/** One turn of Player 1 in a scenario: what the plan expected, and what the shot really did. */
function scenarioRow(sc: Scenario, label: string, prof: Profile): string {
  const misses: number[] = [];
  const expected: number[] = [];
  const real: number[] = [];
  const self: number[] = [];
  const weapons = new Map<string, number>();
  let fallbacks = 0;
  for (const seed of SEEDS) {
    const m = sc.make(seed);
    if (sc.wind !== undefined) m.wind = sc.wind;
    const plan = planTurn(observe(m, 0), prof, seed);
    if (plan.fallback) fallbacks += 1;
    misses.push(plan.candidates.find((c) => c.score !== null)?.miss ?? 999);
    expected.push(plan.expected?.dealt ?? 0);
    weapons.set(plan.action.weapon, (weapons.get(plan.action.weapon) ?? 0) + 1);
    const copy = restore(saveOf(m));
    copy.wind = m.wind;
    const { sim } = executePlan(copy, plan);
    runShot(sim);
    const d = damageTaken(sim);
    finishTurn(copy, sim);
    real.push(d[1]);
    self.push(d[0]);
  }
  const ws = [...weapons].map(([w, n]) => `${w}×${n}`).join(" ");
  return `${sc.name.padEnd(22)} ${label.padEnd(9)} best miss ${f1(avg(misses.map((x) => Math.min(x, 999)))).padStart(5)}  expected ${f1(avg(expected)).padStart(4)}  real ${f1(avg(real)).padStart(4)}  self ${f1(avg(self))}  fallbacks ${fallbacks}  ${ws}`;
}

describe.runIf(import.meta.env.VITE_AI_REPORT)("Phase 6a report", () => {
  it("accuracy and damage by level", () => {
    out(
      "Level vs a still target (6 maps x 6 seeds, until it dies)",
      LEVELS.map((l) => accuracyRow(`L${l}`, aiBot(l))),
    );
    out(
      "Same, with no wind misreading and a steady hand (search only)",
      LEVELS.map((l) => accuracyRow(`L${l} exact`, aiBot(l, { windError: 0, angleNoise: 0, powerNoise: 0, pickNoise: 0 }))),
    );
    out(
      "Search budget alone: Mortar only, exact hand, 1-3 arcs",
      [10, 20, 40, 80, 140, 280].map((tries) => accuracyRow(`tries ${tries}`, aiBot(10, { tries, weapons: "first", windError: 0, angleNoise: 0, powerNoise: 0, pickNoise: 0 }))),
    );
  }, 1_800_000);

  it("missed shots and wind", () => {
    const rows: string[] = [];
    for (const l of [2, 4, 6, 8] as Level[]) {
      const { turns } = versusIdle(aiBot(l));
      const byShot = [0, 1, 2, 3].map((k) => turns.filter((t) => (k < 3 ? t.k === k : t.k >= 3)));
      const byWind = [
        [0, 3],
        [4, 6],
        [7, 10],
      ].map(([a, b]) => turns.filter((t) => Math.abs(t.wind) >= a && Math.abs(t.wind) <= b));
      const hit = (ts: typeof turns) => `${pct(ts.filter((t) => t.dealt > 0).length, ts.length)} (${ts.length})`;
      rows.push(`L${l}: hit by own shot 1st ${hit(byShot[0])}, 2nd ${hit(byShot[1])}, 3rd ${hit(byShot[2])}, 4th+ ${hit(byShot[3])};  by |wind| 0-3 ${hit(byWind[0])}, 4-6 ${hit(byWind[1])}, 7-10 ${hit(byWind[2])}`);
    }
    out("Hit rate as a match goes on, and by wind", rows);
  }, 1_800_000);

  it("terrain and fortifications that challenge the solver", () => {
    const rows: string[] = [];
    for (const sc of SCENARIOS) {
      for (const l of [1, 5, 10] as Level[]) rows.push(scenarioRow(sc, `L${l}`, profile(l)));
      rows.push(scenarioRow(sc, "L10 exact", { ...profile(10), windError: 0, angleNoise: 0, powerNoise: 0, pickNoise: 0 }));
    }
    out("One turn in each situation (6 seeds; best miss in cells, damage to the enemy)", rows);
  }, 1_800_000);

  it("whole matches", () => {
    const pairs: [Bot, Bot][] = [
      [aiBot(1), aiBot(10)],
      [aiBot(3), aiBot(7)],
      [aiBot(5), aiBot(6)],
      [aiBot(5), aiBot(5)],
      [aiBot(10), aiBot(10)],
      [aiBot(10), BRAWLER],
      [aiBot(5), BRAWLER],
      [aiBot(10), TURTLE],
      [aiBot(5), TURTLE],
      [aiBot(1), RANDOM],
      [aiBot(10), RANDOM],
    ];
    const rows: string[] = [];
    const summary = { matches: 0, unfinished: 0, refusals: 0, deployRefusals: 0, fallbacks: 0, replayFailures: 0, onTime: 0, turns: 0, maxMs: 0 };
    const tally = (r: MatchResult) => {
      summary.matches += 1;
      if (r.match.winner === null) summary.unfinished += 1;
      summary.refusals += r.turns.flatMap((t) => t.refused).length;
      summary.deployRefusals += r.deployRefusals.length;
      summary.fallbacks += r.turns.filter((t) => t.plan.fallback).length;
      summary.turns += r.turns.length;
      summary.maxMs = Math.max(summary.maxMs, ...r.turns.map((t) => t.ms));
      if (r.match.tanks.every((t) => t.health > 0)) summary.onTime += 1;
      const again = restore(saveOf(r.match));
      const same = again.winner === r.match.winner && JSON.stringify(again.tanks) === JSON.stringify(r.match.tanks) && again.terrain.cells.every((c, i) => c === r.match.terrain.cells[i]);
      if (!same) summary.replayFailures += 1;
    };
    for (const [a, b] of pairs) {
      let aw = 0;
      let bw = 0;
      let draws = 0;
      const lengths: number[] = [];
      const selfA: number[] = [];
      const selfB: number[] = [];
      for (const preset of PRESETS) {
        for (const [i, seed] of SEEDS.slice(0, 3).entries()) {
          // Both seats, so moving first favours no one.
          for (const flip of [false, true]) {
            const r = playMatch({ seed, preset, bots: flip ? [b, a] : [a, b], botSeed: i * 2 + (flip ? 1 : 0) });
            tally(r);
            const ia = flip ? 1 : 0;
            if (r.match.winner === "draw") draws += 1;
            else if (r.match.winner === ia) aw += 1;
            else bw += 1;
            lengths.push(r.match.turnNumber);
            selfA.push(r.turns.filter((t) => t.player === ia).reduce((s, t) => s + t.taken, 0));
            selfB.push(r.turns.filter((t) => t.player !== ia).reduce((s, t) => s + t.taken, 0));
          }
        }
      }
      rows.push(`${a.name.padEnd(9)} v ${b.name.padEnd(9)}  ${aw}-${bw}-${draws} (of ${aw + bw + draws})  turns ${f1(avg(lengths))}  self-damage/match ${f1(avg(selfA))} v ${f1(avg(selfB))}`);
    }
    for (const id of [1, 3, 5] as const) {
      for (const preset of ["rolling", "mountains"] as const) {
        const r = playMatch({ seed: 77, preset, rules: rulesFor(id), bots: [aiBot(4), aiBot(8)], botSeed: id });
        tally(r);
        rows.push(`rules ${id} ${preset}: L4 v L8 winner ${r.match.winner === null ? "none" : r.match.winner === "draw" ? "draw" : `P${r.match.winner + 1}`} in ${r.match.turnNumber} turns`);
      }
    }
    rows.push(
      `Total: ${summary.matches} matches, ${summary.turns} turns. Unfinished ${summary.unfinished}, refused moves ${summary.refusals}, refused deployments ${summary.deployRefusals}, fallback shots ${summary.fallbacks}, replay mismatches ${summary.replayFailures}, decided on the turn limit ${summary.onTime}. Slowest plan ${f1(summary.maxMs)}ms.`,
    );
    out("Whole matches (6 maps x 3 seeds x both seats; wins-losses-draws)", rows);
  }, 3_600_000);
});
