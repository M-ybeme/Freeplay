import { describe, it } from "vitest";
import { LEVELS, planTurn, profile, profile6a, simpleDeployment, type Level, type Profile } from "./ai";
import { aiBot, aiBot6a, executePlan, finishPlan, playMatch, type Bot, type MatchResult, type TurnRecord } from "./aiMatch";
import { intent } from "./aiEconomy";
import { SCENARIOS as TACTICS, exchange, fireOn, twoTurns } from "./aiScenarios";
import { BRAWLER, IDLE, RANDOM, TURTLE } from "./baselines";
import { applyEdit, commitDeployment, finishEdit, newMatch, restore, saveOf, type Match } from "./logic";
import { observe } from "./observe";
import { rulesFor } from "./rules";
import { runShot, damageTaken } from "./shot";
import { PRESETS, REINFORCED, type Preset } from "./terrain";

/*
 * Measurements of the computer player for review (Phases 6a and 6b). Slow (several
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
    const done = executePlan(copy, plan);
    const { sim } = done;
    runShot(sim);
    const d = damageTaken(sim);
    finishPlan(copy, done);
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


const STEADY = { windError: 0, angleNoise: 0, powerNoise: 0, pickNoise: 0 };
const TACTIC_SEEDS = Array.from({ length: 24 }, (_, i) => 200 + i);

interface Seat {
  turns: TurnRecord[];
  wins: number;
  losses: number;
  draws: number;
}

/** Matches of a against b over 6 maps x 3 seeds x both seats, with a's turns kept. */
function seat(a: Bot, b: Bot): Seat {
  const s: Seat = { turns: [], wins: 0, losses: 0, draws: 0 };
  for (const preset of PRESETS) {
    for (const [i, seed] of SEEDS.slice(0, 3).entries()) {
      for (const flip of [false, true]) {
        const r = playMatch({ seed, preset, bots: flip ? [b, a] : [a, b], botSeed: i * 2 + (flip ? 1 : 0) });
        const ia = flip ? 1 : 0;
        if (r.match.winner === "draw") s.draws += 1;
        else if (r.match.winner === ia) s.wins += 1;
        else s.losses += 1;
        s.turns.push(...r.turns.filter((t) => t.player === ia));
      }
    }
  }
  return s;
}

function seatRow(label: string, s: Seat): string {
  const t = s.turns;
  const tac = t.filter((x) => x.plan.tactical);
  const direct = t.filter((x) => !x.plan.tactical);
  const changed = t.filter((x) => x.plan.changed);
  const ms = (xs: TurnRecord[]) => (xs.length ? `${f1(avg(xs.map((x) => x.ms)))} (max ${f1(Math.max(...xs.map((x) => x.ms)))})` : "-");
  const exp = (xs: TurnRecord[]) => (xs.length ? `${f1(avg(xs.map((x) => x.plan.expected?.dealt ?? 0)))}/${f1(avg(xs.map((x) => x.dealt)))}` : "-");
  return [
    label.padEnd(22),
    `${s.wins}-${s.losses}-${s.draws}`.padEnd(8),
    `dmg/turn ${f1(avg(t.map((x) => x.dealt))).padStart(4)}`,
    `tactical ${pct(tac.length, t.length).padStart(4)}`,
    `changed ${changed.length}/${tac.length}`,
    `plan ms direct ${ms(direct)} tactical ${ms(tac)}`,
    `expected/real dmg direct ${exp(direct)} tactical ${exp(tac)} changed ${exp(changed)}`,
  ].join("  ");
}

describe.runIf(import.meta.env.VITE_AI_REPORT)("Phase 6b report", () => {
  it("tactical scenarios, paired against 6a", () => {
    const rows: string[] = [];
    const worse: string[] = [];
    for (const level of [5, 10] as Level[]) {
      const profs: [string, Profile][] = [
        ["6a", profile6a(level)],
        ["6b", profile(level)],
        ["always tactical", { ...profile(level), gate: false }],
      ];
      if (level === 10) profs.push(["6a steady", { ...profile6a(10), ...STEADY }], ["6b steady", { ...profile(10), ...STEADY }]);
      for (const sc of TACTICS) {
        const cells: string[] = [];
        const nets: number[] = [];
        for (const [name, prof] of profs) {
          let ok = 0;
          let tac = 0;
          let changed = 0;
          let now = 0;
          let quiet = 0;
          let net = 0;
          let expected = 0;
          const ms: number[] = [];
          for (const seed of TACTIC_SEEDS) {
            const t0 = performance.now();
            const plan = planTurn(observe(sc.make(seed), 0), prof, seed);
            ms.push(performance.now() - t0);
            if (plan.tactical) tac += 1;
            if (plan.changed) changed += 1;
            expected += plan.expected?.dealt ?? 0;
            if (sc.correct(plan, sc.make(seed), prof)) ok += 1;
            now += fireOn(sc.make(seed), plan).dealt;
            quiet += twoTurns(sc.make(seed), plan, prof, seed);
            net += exchange(sc.make(seed), plan, prof, BRAWLER, seed).net;
          }
          nets.push(net);
          const n = TACTIC_SEEDS.length;
          cells.push(`${name}: ok ${ok} tac ${tac} chg ${changed} exp/real ${f1(expected / n)}/${f1(now / n)} quiet2 ${f1(quiet / n)} net ${f1(net / n)} ${f1(avg(ms))}ms`);
        }
        rows.push(`L${level} ${sc.id.padEnd(9)} ${cells.join(" | ")}`);
        if (nets[1] < nets[0]) worse.push(`L${level} ${sc.id}: net ${f1(nets[1] / TACTIC_SEEDS.length)} v 6a ${f1(nets[0] / TACTIC_SEEDS.length)} per position`);
      }
    }
    out("One turn in each position (24 seeds, paired; per position: correct answers, tactical turns, shots changed by tactics, expected/real damage now, two quiet turns, net over two turns with the Brawler replying, planning time)", rows);
    out("Positions where 6b's net is below 6a's", worse.length ? worse : ["none"]);
  }, 3_600_000);

  it("baselines and head to head, with the tactical path's share and cost", () => {
    const rows: string[] = [];
    for (const base of [TURTLE, BRAWLER]) {
      for (const level of [5, 10] as Level[]) {
        rows.push(seatRow(`6a L${level} v ${base.name}`, seat(aiBot6a(level), base)));
        rows.push(seatRow(`6b L${level} v ${base.name}`, seat(aiBot(level), base)));
      }
      rows.push(seatRow(`6a L10 steady v ${base.name}`, seat(aiBot6a(10, STEADY), base)));
      rows.push(seatRow(`6b L10 steady v ${base.name}`, seat(aiBot(10, STEADY), base)));
    }
    rows.push(seatRow("6b L10 v 6a L10", seat(aiBot(10), aiBot6a(10))));
    rows.push(seatRow("6b L5 v 6a L5", seat(aiBot(5), aiBot6a(5))));
    out("Whole matches, identical seeds (6 maps x 3 seeds x both seats; wins-losses-draws; expected/real damage per turn)", rows);
  }, 3_600_000);

  it("a match, turn by turn", () => {
    const r = playMatch({ seed: 303, preset: "rolling", bots: [aiBot(10), TURTLE], botSeed: 3 });
    const lost = [0, 0];
    const rows = r.turns.map((t) => {
      lost[t.player === 0 ? 1 : 0] += t.dealt;
      lost[t.player] += t.taken;
      const who = t.player === 0 ? "L10   " : "Turtle";
      const p = t.plan;
      const c = p.candidates.find((x) => x.aim === p.intended && x.weapon === p.action.weapon);
      const why = p.tactical ? ` [tactical: ${p.reasons!.join(", ")}${p.changed ? "; changed the shot" : ""}]` : "";
      const plan = t.player === 0 ? `${p.action.weapon}/${p.target ?? "-"} expects ${p.expected?.dealt ?? 0}${c?.followUp != null ? ` then ${c.followUp}` : ""}${why}` : p.action.weapon;
      return `T${String(t.turnNumber).padStart(2)} ${who} wind ${String(t.wind).padStart(3)}  ${plan.padEnd(60)} dealt ${t.dealt} took ${t.taken}  damage so far L10 ${lost[0]}, Turtle ${lost[1]}`;
    });
    rows.push(`Winner: ${r.match.winner === null ? "none" : r.match.winner === "draw" ? "draw" : r.match.winner === 0 ? "L10" : "Turtle"}`);
    out("L10 against the Turtle, rolling hills, seed 303", rows);
  }, 600_000);
});

describe.runIf(import.meta.env.VITE_AI_REPORT)("Phase 6d report", () => {
  /** Whole matches for `bot` against `opp`, every map, two seeds, both seats: what it did with its turns. */
  function economy(bot: Bot, opp: Bot, examples: string[], tag: string): string {
    const kinds: Record<string, number> = { attack: 0, premium: 0, "buy+fire": 0, mine: 0, build: 0 };
    let turns = 0;
    let mined = 0;
    let collected = 0;
    let spentAmmo = 0;
    let spentForts = 0;
    let bought = 0;
    let firedPremium = 0;
    let heldEnd = 0;
    let dealt = 0;
    let self = 0;
    let w = 0;
    let l = 0;
    let d = 0;
    const lengths: number[] = [];
    const ms: number[] = [];
    for (const preset of PRESETS) {
      for (const [i, seed] of [101, 202].entries()) {
        for (const seatOf of [0, 1] as const) {
          const r = playMatch({ seed, preset, bots: seatOf === 0 ? [bot, opp] : [opp, bot], botSeed: i + 1 });
          const rules = r.match.rules;
          const priceOf = (id: string) => (rules.armory ?? []).find((a) => a.id === id)?.price ?? (rules.shop ?? []).find((f) => f.id === id)?.price ?? 0;
          lengths.push(r.match.turnNumber);
          if (r.match.winner === seatOf) w += 1;
          else if (r.match.winner === "draw" || r.match.winner === null) d += 1;
          else l += 1;
          heldEnd += r.match.purse[seatOf];
          collected += r.match.gems.filter((g) => g.taken === seatOf).reduce((a, g) => a + g.value, 0);
          for (const t of r.turns) {
            if (t.player !== seatOf) continue;
            turns += 1;
            ms.push(t.ms);
            dealt += t.dealt;
            self += t.taken;
            const k = intent(t.plan);
            kinds[k] += 1;
            for (const b of t.plan.buys) {
              if ((rules.armory ?? []).some((a) => a.id === b)) {
                spentAmmo += priceOf(b);
                bought += 1;
              } else spentForts += priceOf(b);
            }
            if (!["mortar", "spike", "scatter"].includes(t.plan.action.weapon) && !t.plan.build) firedPremium += 1;
            if (k === "mine") mined += t.plan.expected?.mined ?? 0;
            if (k !== "attack" && k !== "premium" && examples.filter((e) => e.startsWith(`${tag} `)).length < 3) {
              examples.push(`${tag} ${preset} seed ${seed} T${t.turnNumber}: ${k}${t.plan.buys.length ? ` (${t.plan.buys.join(", ")})` : ""}${t.plan.build ? ` ${t.plan.build.item}, keeps off ${t.plan.build.prevented}` : ""}; fired ${t.plan.action.weapon}, dealt ${t.dealt}${k === "mine" ? `, expected ${t.plan.expected?.mined ?? 0} gems` : ""}${t.plan.buildCheck ? ` [${t.plan.buildCheck}]` : ""}`);
            }
          }
        }
      }
    }
    const share = (k: string) => pct(kinds[k], turns);
    return (
      `${tag}: ${w}-${l}-${d}; turns ${turns} (attack ${share("attack")}, held premium ${share("premium")}, buy+fire ${share("buy+fire")}, mine ${share("mine")}, build ${share("build")}); ` +
      `gems collected ${collected} (mining shots expected ${mined}), spent ammo ${spentAmmo} / forts ${spentForts}, held at end ${f1(heldEnd / lengths.length)}/match; rounds bought ${bought}, premium fired ${firedPremium}; ` +
      `dealt ${f1(dealt / turns)} self-damage ${f1(self / turns)} per turn; length avg ${f1(avg(lengths))} (min ${Math.min(...lengths)}, max ${Math.max(...lengths)}); plan ms avg ${f1(avg(ms))} max ${Math.round(Math.max(...ms))}`
    );
  }

  it("the economy in whole matches: each level against itself without it, and both against the Turtle", () => {
    const examples: string[] = [];
    const mirror: string[] = [];
    const turtle: string[] = [];
    for (const level of [2, 4, 6, 8, 10] as Level[]) {
      const plain = aiBot(level, { economy: false }, `Level ${level} no economy`);
      mirror.push(economy(aiBot(level), plain, examples, `L${level} v no-econ`));
      turtle.push(economy(aiBot(level), TURTLE, examples, `L${level} v Turtle`));
      turtle.push(economy(plain, TURTLE, [], `L${level} no-econ v Turtle`));
    }
    out("Phase 6d: economy v the same level without it (6 maps x 2 seeds x both seats; W-L-D for the first named)", mirror);
    out("Phase 6d: with and without the economy against the Turtle", turtle);
    out("Examples", examples);
  }, 3_600_000);
});

describe.runIf(import.meta.env.VITE_AI_REPORT)("Phase 6e report", () => {
  it("round 0: the full deployment against setting up where it stands, at the same battle level", () => {
    const rows: string[] = [];
    for (const level of [5, 10] as Level[]) {
      const full = aiBot(level);
      const simple = aiBot(level, { deploySpots: 0 }, "simple");
      let w = 0;
      let l = 0;
      let d = 0;
      let margin = 0;
      const kits: Record<string, number> = {};
      for (const preset of PRESETS) {
        for (const [i, seed] of [101, 202, 303].entries()) {
          for (const seat of [0, 1] as const) {
            const r = playMatch({ seed, preset, bots: seat === 0 ? [full, simple] : [simple, full], botSeed: i + 1 });
            const win = r.match.winner;
            if (win === seat) w += 1;
            else if (win === "draw" || win === null) d += 1;
            else l += 1;
            margin += r.match.tanks.find((t) => t.id === seat)!.health - r.match.tanks.find((t) => t.id !== seat)!.health;
            const dep = r.match.log.find((e) => e.kind === "deploy" && e.player === seat);
            const k = dep && dep.kind === "deploy" ? dep.actions.filter((a) => a.kind === "buy").map((a) => a.item).join("+") || "keep" : "?";
            kits[k] = (kits[k] ?? 0) + 1;
          }
        }
      }
      rows.push(`L${level}: full v simple ${w}-${l}-${d}, health margin ${margin}; kits ${Object.entries(kits).map(([k, n]) => `${k} ${n}`).join(", ")}`);
    }
    out("Phase 6e: deployment, 6 maps x 3 seeds x both seats (W-L-D for the full deployment)", rows);
  }, 3_600_000);
});

describe.runIf(import.meta.env.VITE_AI_REPORT)("Phase 6f report", () => {
  /** `a` against `b` on every map, three seeds, both seats: a's wins, losses, draws, and per-match sanity for a. */
  function ladder(a: Bot, b: Bot) {
    let w = 0;
    let l = 0;
    let d = 0;
    let selfKills = 0;
    let selfDamage = 0;
    let turns = 0;
    let fallbacks = 0;
    const lengths: number[] = [];
    for (const preset of PRESETS) {
      for (const [i, seed] of [101, 202, 303, 404, 505, 606].entries()) {
        for (const seat of [0, 1] as const) {
          const r = playMatch({ seed, preset, bots: seat === 0 ? [a, b] : [b, a], botSeed: i + 1 });
          const win = r.match.winner;
          if (win === seat) w += 1;
          else if (win === "draw" || win === null) d += 1;
          else l += 1;
          lengths.push(r.match.turnNumber);
          for (const t of r.turns) {
            if (t.player !== seat) continue;
            turns += 1;
            selfDamage += t.taken;
            if (t.plan.fallback) fallbacks += 1;
          }
          if (win !== seat && r.match.tanks.find((t) => t.id === seat)!.health <= 0 && r.turns.at(-1)?.player === seat) selfKills += 1;
        }
      }
    }
    return { w, l, d, n: w + l + d, selfKills, selfDamage, turns, fallbacks, len: avg(lengths) };
  }
  const row = (name: string, r: ReturnType<typeof ladder>) =>
    `${name}: ${r.w}-${r.l}-${r.d} (${pct(r.w, r.n)}); self-kills ${r.selfKills}, self-damage ${f1(r.selfDamage / Math.max(1, r.turns))}/turn, fallback shots ${r.fallbacks}/${r.turns}; length ${f1(r.len)}`;

  it("the difficulty curve: each level against the one below, L10 against L1, and the archetypes", () => {
    const rows: string[] = [];
    for (let level = 2; level <= 10; level++) rows.push(row(`L${level} v L${level - 1}`, ladder(aiBot(level as Level), aiBot((level - 1) as Level))));
    // Adjacent levels differ little, and these short matches swing ~8% on any small change (measured: L5 comparing 3
    // places at deployment instead of 4 moved L5 v L4 from 44% to 53%). Two levels apart shows the curve.
    for (let level = 3; level <= 10; level++) rows.push(row(`L${level} v L${level - 2}`, ladder(aiBot(level as Level), aiBot((level - 2) as Level))));
    rows.push(row("L10 v L1", ladder(aiBot(10), aiBot(1))));
    rows.push(row("L5 v L1", ladder(aiBot(5), aiBot(1))));
    for (const base of [TURTLE, BRAWLER, RANDOM]) for (const level of [1, 5, 10] as Level[]) rows.push(row(`L${level} v ${base.name}`, ladder(aiBot(level), base)));
    out("Phase 6f: difficulty curve (6 maps x 6 seeds x both seats; W-L-D for the first named)", rows);
  }, 3_600_000);
});
